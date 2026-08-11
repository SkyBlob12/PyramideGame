-- =============================================================================
-- La Pyramide : deck & règles côté serveur
-- =============================================================================
-- Miroir SQL de `lib/cards.ts`. Le serveur fait autorité : c'est ici que le
-- paquet est mélangé, et ici que la validité d'une devinette est tranchée.
-- Toute modification d'une règle doit être répercutée dans les deux fichiers.
-- =============================================================================

-- --- Constantes de règles ----------------------------------------------------

create or replace function pyramid_size(p_base_size int)
returns int language sql immutable as $$
  select (p_base_size * (p_base_size + 1)) / 2;
$$;

create or replace function max_players(p_base_size int)
returns int language sql immutable as $$
  select (52 - pyramid_size(p_base_size)) / 4;   -- division entière
$$;

-- Gorgées en jeu à l'étape n de la Phase 1 (carte 1 -> 1 gorgée, ... carte 4 -> 4).
create or replace function sips_for_step(p_step int)
returns int language sql immutable as $$
  select p_step;
$$;

create or replace function card_color(p_suit card_suit)
returns text language sql immutable as $$
  select case when p_suit in ('hearts', 'diamonds') then 'red' else 'black' end;
$$;

-- --- Évaluation d'une devinette (Phase 1) ------------------------------------
-- Miroir exact de `evaluateGuess()`. `p_prev_ranks` est la main déjà constituée,
-- dans l'ordre de distribution.

create or replace function evaluate_guess(
  p_step        int,
  p_value       text,
  p_rank        smallint,
  p_suit        card_suit,
  p_prev_ranks  smallint[],
  p_tie_loses   boolean
) returns boolean
language plpgsql immutable as $$
declare
  v_first  smallint;
  v_second smallint;
  v_low    smallint;
  v_high   smallint;
begin
  case p_step
    when 1 then
      return p_value = card_color(p_suit);

    when 2 then
      v_first := p_prev_ranks[1];
      if v_first is null then
        raise exception 'Étape 2 : 1 carte déjà en main attendue.';
      end if;
      if p_rank = v_first then
        return not p_tie_loses;                      -- égalité
      end if;
      return p_value = case when p_rank > v_first then 'higher' else 'lower' end;

    when 3 then
      v_first  := p_prev_ranks[1];
      v_second := p_prev_ranks[2];
      if v_first is null or v_second is null then
        raise exception 'Étape 3 : 2 cartes déjà en main attendues.';
      end if;
      v_low  := least(v_first, v_second);
      v_high := greatest(v_first, v_second);
      if p_rank = v_low or p_rank = v_high then
        return not p_tie_loses;                      -- borne touchée = égalité
      end if;
      return p_value = case
        when p_rank > v_low and p_rank < v_high then 'inside'
        else 'outside'
      end;

    when 4 then
      return p_value = p_suit::text;

    else
      raise exception 'Étape de distribution invalide : %', p_step;
  end case;
end;
$$;

-- --- Mélange et création du paquet -------------------------------------------
-- 52 lignes en une seule instruction : le trigger `cards_bump_ins` ne produit
-- donc qu'un seul incrément de state_version.

create or replace function create_shuffled_deck(p_game_id uuid)
returns void
language sql as $$
  insert into cards (game_id, rank, suit, deck_index)
  select
    p_game_id,
    r.rank::smallint,
    s.suit,
    (row_number() over (order by random()) - 1)::int
  from generate_series(2, 14) as r(rank)
  cross join unnest(enum_range(null::card_suit)) as s(suit);
$$;

-- --- Démarrage de la partie (host) -------------------------------------------

create or replace function start_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game        games%rowtype;
  v_me          uuid := current_player(p_game_id);
  v_count       int;
  v_base_size   int;
  v_first_seat  uuid;
begin
  select * into v_game from games where id = p_game_id for update;
  if not found then
    raise exception 'Partie introuvable.';
  end if;
  if v_game.host_player_id is distinct from v_me then
    raise exception 'Seul l''hôte peut lancer la partie.';
  end if;
  if v_game.phase <> 'lobby' then
    raise exception 'La partie a déjà commencé.';
  end if;

  v_base_size := (v_game.settings ->> 'base_size')::int;

  select count(*) into v_count
  from players where game_id = p_game_id and left_at is null;

  if v_count < 2 then
    raise exception 'Il faut au moins 2 joueurs.';
  end if;
  if v_count > max_players(v_base_size) then
    raise exception '% joueurs : maximum % avec une base de %.',
      v_count, max_players(v_base_size), v_base_size;
  end if;

  perform create_shuffled_deck(p_game_id);

  -- Les sièges sont renumérotés proprement à partir de 0 : un joueur ayant
  -- quitté le lobby laisserait sinon un trou dans l'ordre du tour.
  with ordered as (
    select id, (row_number() over (order by seat) - 1)::smallint as new_seat
    from players where game_id = p_game_id and left_at is null
  )
  update players p set seat = o.new_seat
  from ordered o where p.id = o.id and p.seat is distinct from o.new_seat;

  select id into v_first_seat
  from players
  where game_id = p_game_id and left_at is null
  order by seat limit 1;

  update games set
    phase             = 'dealing',
    current_player_id = v_first_seat,
    current_deal_step = 1,
    started_at        = now()
  where id = p_game_id;
end;
$$;

-- --- Phase 2 : construction de la pyramide -----------------------------------
-- Consomme les `pyramid_size(base)` premières cartes encore dans le talon,
-- dans l'ordre de mélange, et les pose de la base vers le sommet.

create or replace function build_pyramid(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base_size int;
  v_needed    int;
  v_available int;
begin
  select (settings ->> 'base_size')::int into v_base_size
  from games where id = p_game_id;

  v_needed := pyramid_size(v_base_size);

  select count(*) into v_available
  from cards where game_id = p_game_id and location = 'deck';

  if v_available < v_needed then
    raise exception 'Talon insuffisant : % cartes pour une pyramide de %.',
      v_available, v_needed;
  end if;

  with slots as (
    -- row 1 = base, row v_base_size = sommet ; `ord` suit l'ordre de révélation.
    select
      g.lvl::smallint as p_row,
      c.pos::smallint as p_col,
      (row_number() over (order by g.lvl, c.pos) - 1)::int as ord
    from generate_series(1, v_base_size) as g(lvl)
    cross join lateral generate_series(1, v_base_size - g.lvl + 1) as c(pos)
  ),
  picked as (
    select id, (row_number() over (order by deck_index) - 1)::int as ord
    from (
      select id, deck_index
      from cards
      where game_id = p_game_id and location = 'deck'
      order by deck_index
      limit v_needed
    ) top_of_deck
  )
  update cards c set
    location    = 'pyramid',
    owner_id    = null,
    hand_slot   = null,
    pyramid_row = s.p_row,
    pyramid_col = s.p_col,
    is_face_up  = false,
    updated_at  = now()
  from picked p
  join slots s on s.ord = p.ord
  where c.id = p.id;

  update games set
    phase             = 'playing',
    current_player_id = null,
    current_deal_step = null,
    current_row       = null,   -- aucune carte encore retournée
    current_col       = null
  where id = p_game_id;
end;
$$;

-- --- Tirage d'une carte du talon (Phase 1) -----------------------------------
-- Sort la première carte du talon et la place dans la main du joueur.
-- Renvoie la carte : l'appelant (submit_guess, étape 5) est le seul à la voir.

create or replace function draw_to_hand(
  p_game_id   uuid,
  p_player_id uuid,
  p_slot      int
) returns cards
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card cards%rowtype;
begin
  select * into v_card
  from cards
  where game_id = p_game_id and location = 'deck'
  order by deck_index
  limit 1
  for update skip locked;

  if not found then
    raise exception 'Talon vide.';
  end if;

  update cards set
    location      = 'hand',
    owner_id      = p_player_id,
    hand_slot     = p_slot::smallint,
    seen_by_owner = true,   -- le joueur voit sa carte au moment de la distribution
    updated_at    = now()
  where id = v_card.id
  returning * into v_card;

  return v_card;
end;
$$;

-- Ces fonctions ne sont appelables que par les autres RPC, jamais par le client.
-- Le revoke porte sur `public` : Postgres accorde EXECUTE à PUBLIC par défaut, et
-- `anon` / `authenticated` en héritent. Révoquer sur ces deux rôles seulement
-- laisserait la fonction appelable.
revoke execute on function create_shuffled_deck(uuid)         from public;
revoke execute on function build_pyramid(uuid)                from public;
revoke execute on function draw_to_hand(uuid, uuid, int)      from public;
