-- =============================================================================
-- La Pyramide : moteur de jeu
-- =============================================================================
-- Phase 1 (devinettes), Phase 3 (retournements, annonces, bluff) et les
-- transitions entre les deux. Aucune de ces décisions n'est prise par le
-- client : il envoie une intention, le serveur tranche et renvoie l'issue.
-- =============================================================================

-- Une bonne réponse en Phase 1 donne des gorgées à distribuer. Le joueur doit
-- désigner sa victime avant que le tour n'avance : on retient l'offre ici.
alter table games
  add column if not exists pending_gift_sips     smallint,
  add column if not exists pending_gift_guess_id uuid references guesses(id) on delete set null;

-- =============================================================================
-- Phase 1 : distribution
-- =============================================================================

-- Fait avancer le tour : carte suivante, joueur suivant, ou bascule en Phase 2.
create or replace function advance_deal(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game games%rowtype;
  v_seat smallint;
  v_next uuid;
begin
  select * into v_game from games where id = p_game_id;

  if v_game.current_deal_step < 4 then
    update games set current_deal_step = v_game.current_deal_step + 1
    where id = p_game_id;
    return;
  end if;

  select seat into v_seat from players where id = v_game.current_player_id;

  -- Un joueur parti en cours de distribution est simplement sauté.
  select id into v_next
  from players
  where game_id = p_game_id and left_at is null and seat > v_seat
  order by seat
  limit 1;

  if v_next is null then
    -- Tout le monde a ses 4 cartes : la pyramide se construit et le jeu commence.
    perform build_pyramid(p_game_id);
  else
    update games set current_player_id = v_next, current_deal_step = 1
    where id = p_game_id;
  end if;
end;
$$;

-- Réponse à une devinette. Tire la carte, tranche, applique les gorgées.
create or replace function submit_guess(p_game_id uuid, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me       uuid := current_player(p_game_id);
  v_game     games%rowtype;
  v_step     int;
  v_prev     smallint[];
  v_card     cards%rowtype;
  v_correct  boolean;
  v_sips     int;
  v_guess_id uuid;
  v_kind     guess_kind;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_me is null then
    raise exception 'Tu ne fais pas partie de cette partie.' using errcode = '42501';
  end if;
  if v_game.phase <> 'dealing' then
    raise exception 'Ce n''est pas la phase de distribution.' using errcode = '55000';
  end if;
  if v_game.current_player_id <> v_me then
    raise exception 'Ce n''est pas ton tour.' using errcode = '55000';
  end if;
  if v_game.pending_gift_sips is not null then
    raise exception 'Désigne d''abord qui boit.' using errcode = '55000';
  end if;

  v_step := v_game.current_deal_step;
  v_kind := (case v_step
    when 1 then 'color'
    when 2 then 'higher_lower'
    when 3 then 'inside_outside'
    when 4 then 'suit'
  end)::guess_kind;

  -- Le client ne peut pas inventer une réponse hors du menu de l'étape.
  if not (
    (v_step = 1 and p_value in ('red', 'black')) or
    (v_step = 2 and p_value in ('higher', 'lower')) or
    (v_step = 3 and p_value in ('inside', 'outside')) or
    (v_step = 4 and p_value in ('spades', 'hearts', 'diamonds', 'clubs'))
  ) then
    raise exception 'Réponse « % » impossible à l''étape %.', p_value, v_step
      using errcode = '22023';
  end if;

  select array_agg(rank order by hand_slot) into v_prev
  from cards
  where game_id = p_game_id and owner_id = v_me
    and location = 'hand' and hand_slot < v_step;

  v_card := draw_to_hand(p_game_id, v_me, v_step);
  v_sips := sips_for_step(v_step);

  v_correct := evaluate_guess(
    v_step, p_value, v_card.rank, v_card.suit,
    coalesce(v_prev, array[]::smallint[]),
    coalesce((v_game.settings ->> 'tie_loses')::boolean, true)
  );

  insert into guesses (game_id, player_id, card_id, step, kind, value, is_correct, sips)
  values (p_game_id, v_me, v_card.id, v_step, v_kind, p_value, v_correct, v_sips)
  returning id into v_guess_id;

  if v_correct then
    -- Le tour n'avance pas : il faut d'abord désigner qui boit.
    update games set
      pending_gift_sips     = v_sips,
      pending_gift_guess_id = v_guess_id
    where id = p_game_id;
  else
    insert into sip_events (game_id, player_id, amount, reason, guess_id)
    values (p_game_id, v_me, v_sips, 'wrong_guess', v_guess_id);

    perform advance_deal(p_game_id);
  end if;

  return jsonb_build_object(
    'correct', v_correct,
    'sips',    v_sips,
    'card',    card_json(v_card)
  );
end;
$$;

-- Le joueur qui a vu juste désigne sa victime.
create or replace function assign_sips(p_game_id uuid, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid := current_player(p_game_id);
  v_game games%rowtype;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_game.current_player_id is distinct from v_me then
    raise exception 'Ce n''est pas ton tour.' using errcode = '55000';
  end if;
  if v_game.pending_gift_sips is null then
    raise exception 'Aucune gorgée à distribuer.' using errcode = '55000';
  end if;
  if p_target_id = v_me then
    raise exception 'Choisis quelqu''un d''autre.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from players
    where id = p_target_id and game_id = p_game_id and left_at is null
  ) then
    raise exception 'Ce joueur n''est pas dans la partie.' using errcode = 'P0002';
  end if;

  insert into sip_events (game_id, player_id, from_id, amount, reason, guess_id)
  values (p_game_id, p_target_id, v_me, v_game.pending_gift_sips,
          'given_by_guess', v_game.pending_gift_guess_id);

  update games set pending_gift_sips = null, pending_gift_guess_id = null
  where id = p_game_id;

  perform advance_deal(p_game_id);
end;
$$;

-- =============================================================================
-- Phase 3 : pyramide, annonces, bluff
-- =============================================================================

-- Une annonce laissée sans réponse vaut acceptation : sinon un joueur qui ferme
-- l'app bloquerait la partie pour tout le monde.
create or replace function expire_pending_claims(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim claims%rowtype;
begin
  for v_claim in
    select * from claims
    where game_id = p_game_id and status = 'pending' and expires_at < now()
    for update
  loop
    insert into sip_events (game_id, player_id, from_id, amount, reason, claim_id)
    values (p_game_id, v_claim.target_id, v_claim.claimer_id, v_claim.sips,
            'claim_accepted', v_claim.id);

    update claims set status = 'accepted', responded_at = now(), resolved_at = now()
    where id = v_claim.id;
  end loop;
end;
$$;

-- L'hôte retourne la carte suivante, de la base vers le sommet.
create or replace function flip_next_pyramid_card(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    uuid := current_player(p_game_id);
  v_game  games%rowtype;
  v_base  int;
  v_row   int;
  v_col   int;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_game.host_player_id is distinct from v_me then
    raise exception 'Seul l''hôte retourne les cartes.' using errcode = '42501';
  end if;
  if v_game.phase <> 'playing' then
    raise exception 'La partie n''est pas en cours.' using errcode = '55000';
  end if;

  perform expire_pending_claims(p_game_id);

  if exists (select 1 from claims where game_id = p_game_id and status = 'pending') then
    raise exception 'Une annonce attend encore une réponse.' using errcode = '55000';
  end if;

  v_base := (v_game.settings ->> 'base_size')::int;

  if v_game.current_row is null then
    v_row := 1;
    v_col := 1;
  elsif v_game.current_col < v_base - v_game.current_row + 1 then
    v_row := v_game.current_row;
    v_col := v_game.current_col + 1;
  elsif v_game.current_row < v_base then
    v_row := v_game.current_row + 1;
    v_col := 1;
  else
    update games set phase = 'finished', ended_at = now() where id = p_game_id;
    return;
  end if;

  update cards set is_face_up = true, updated_at = now()
  where game_id = p_game_id and location = 'pyramid'
    and pyramid_row = v_row and pyramid_col = v_col;

  update games set current_row = v_row, current_col = v_col where id = p_game_id;
end;
$$;

-- « J'ai cette carte », ou le bluff. Le serveur ne vérifie rien ici : c'est tout
-- l'intérêt du jeu. La carte désignée ne sera révélée qu'en cas d'accusation.
create or replace function create_claim(
  p_game_id      uuid,
  p_target_id    uuid,
  p_hand_card_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := current_player(p_game_id);
  v_game    games%rowtype;
  v_pyramid cards%rowtype;
  v_claim   uuid;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_me is null then
    raise exception 'Tu ne fais pas partie de cette partie.' using errcode = '42501';
  end if;
  if v_game.phase <> 'playing' then
    raise exception 'La partie n''est pas en cours.' using errcode = '55000';
  end if;
  if v_game.current_row is null then
    raise exception 'Aucune carte n''est encore retournée.' using errcode = '55000';
  end if;
  if p_target_id = v_me then
    raise exception 'Choisis quelqu''un d''autre.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from players
    where id = p_target_id and game_id = p_game_id and left_at is null
  ) then
    raise exception 'Ce joueur n''est pas dans la partie.' using errcode = 'P0002';
  end if;

  -- La carte annoncée doit être une des siennes, encore en main.
  if not exists (
    select 1 from cards
    where id = p_hand_card_id and game_id = p_game_id
      and owner_id = v_me and location = 'hand'
  ) then
    raise exception 'Cette carte n''est pas dans ta main.' using errcode = '22023';
  end if;

  select * into v_pyramid
  from cards
  where game_id = p_game_id and location = 'pyramid'
    and pyramid_row = v_game.current_row and pyramid_col = v_game.current_col;

  -- Une seule annonce en cours par joueur et par carte de pyramide.
  if exists (
    select 1 from claims
    where pyramid_card_id = v_pyramid.id and claimer_id = v_me
      and status in ('pending', 'challenged')
  ) then
    raise exception 'Tu as déjà une annonce en cours sur cette carte.' using errcode = '55000';
  end if;

  insert into claims (
    game_id, pyramid_card_id, claimer_id, target_id, sips, expires_at, revealed_card_id
  )
  values (
    p_game_id, v_pyramid.id, v_me, p_target_id, v_game.current_row,
    now() + make_interval(secs => coalesce((v_game.settings ->> 'challenge_secs')::int, 30)),
    p_hand_card_id
  )
  returning id into v_claim;

  return v_claim;
end;
$$;

-- La cible boit, ou accuse. L'accusation est résolue dans la foulée : le
-- serveur connaît déjà la carte, inutile de demander au bluffeur de coopérer.
create or replace function respond_claim(p_claim_id uuid, p_challenge boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim    claims%rowtype;
  v_me       uuid;
  v_pyramid  cards%rowtype;
  v_revealed cards%rowtype;
  v_bluff    boolean;
  v_loser    uuid;
  v_winner   uuid;
  v_penalty  int;
begin
  select * into v_claim from claims where id = p_claim_id for update;
  if not found then
    raise exception 'Annonce introuvable.' using errcode = 'P0002';
  end if;

  v_me := current_player(v_claim.game_id);

  if v_claim.target_id <> v_me then
    raise exception 'Cette annonce ne te vise pas.' using errcode = '42501';
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'Cette annonce est déjà réglée.' using errcode = '55000';
  end if;

  if not p_challenge then
    insert into sip_events (game_id, player_id, from_id, amount, reason, claim_id)
    values (v_claim.game_id, v_claim.target_id, v_claim.claimer_id, v_claim.sips,
            'claim_accepted', v_claim.id);

    update claims set status = 'accepted', responded_at = now(), resolved_at = now()
    where id = p_claim_id;

    return jsonb_build_object('challenged', false, 'sips', v_claim.sips);
  end if;

  select * into v_pyramid  from cards where id = v_claim.pyramid_card_id;
  select * into v_revealed from cards where id = v_claim.revealed_card_id;

  v_bluff   := v_revealed.rank <> v_pyramid.rank;
  v_loser   := case when v_bluff then v_claim.claimer_id else v_claim.target_id end;
  v_winner  := case when v_bluff then v_claim.target_id else v_claim.claimer_id end;
  v_penalty := v_claim.sips * 2;

  insert into sip_events (game_id, player_id, from_id, amount, reason, claim_id)
  values (v_claim.game_id, v_loser, v_winner, v_penalty,
          -- Le CASE produit du text : sans cast explicite, Postgres refuse
          -- l'affectation à la colonne enum.
          (case when v_bluff then 'bluff_caught' else 'bad_challenge' end)::sip_reason,
          v_claim.id);

  -- La carte révélée est défaussée, face visible : elle ne resservira pas.
  update cards set
    location   = 'discard',
    is_face_up = true,
    owner_id   = null,
    hand_slot  = null,
    updated_at = now()
  where id = v_revealed.id;

  update claims set
    status       = 'resolved',
    is_bluff     = v_bluff,
    loser_id     = v_loser,
    penalty_sips = v_penalty,
    responded_at = now(),
    resolved_at  = now()
  where id = p_claim_id;

  return jsonb_build_object(
    'challenged', true,
    'isBluff',    v_bluff,
    'loserId',    v_loser,
    'sips',       v_penalty
  );
end;
$$;

-- =============================================================================
-- Permissions
-- =============================================================================

revoke execute on function advance_deal(uuid)          from public;
revoke execute on function expire_pending_claims(uuid) from public;

grant execute on function submit_guess(uuid, text)             to authenticated;
grant execute on function assign_sips(uuid, uuid)              to authenticated;
grant execute on function flip_next_pyramid_card(uuid)         to authenticated;
grant execute on function create_claim(uuid, uuid, uuid)       to authenticated;
grant execute on function respond_claim(uuid, boolean)         to authenticated;
