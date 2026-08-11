-- =============================================================================
-- La Pyramide : RPC de salon et snapshot d'état
-- =============================================================================
-- Seule surface exposée au client, avec `start_game` (0003).
-- Toutes ces fonctions sont `security definer` : elles écrivent dans des tables
-- sur lesquelles le client n'a aucun droit direct.
-- =============================================================================

-- Sérialisation d'une carte. Isolée pour que la forme reste identique partout.
create or replace function card_json(c cards)
returns jsonb
language sql immutable as $$
  select jsonb_build_object('rank', c.rank, 'suit', c.suit);
$$;

-- --- Création d'une partie ---------------------------------------------------

create or replace function create_game(p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_game_id   uuid;
  v_player_id uuid;
  v_code      text;
begin
  if v_uid is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  if char_length(trim(p_nickname)) < 2 then
    raise exception 'Pseudo trop court.' using errcode = '22023';
  end if;

  v_code := generate_game_code();

  insert into games (code) values (v_code) returning id into v_game_id;

  insert into players (game_id, user_id, nickname, seat, is_host)
  values (v_game_id, v_uid, trim(p_nickname), 0, true)
  returning id into v_player_id;

  update games set host_player_id = v_player_id where id = v_game_id;

  return jsonb_build_object('gameId', v_game_id, 'code', v_code, 'playerId', v_player_id);
end;
$$;

-- --- Rejoindre une partie ----------------------------------------------------
-- Idempotent : un joueur déjà inscrit récupère son siège au lieu d'en créer un
-- second. C'est ce qui rend la reconnexion (app tuée, réseau coupé) triviale.

create or replace function join_game(p_code text, p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_game      games%rowtype;
  v_player_id uuid;
  v_seat      smallint;
  v_count     int;
begin
  if v_uid is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;

  select * into v_game
  from games
  where code = upper(trim(p_code)) and phase <> 'finished'
  for update;

  if not found then
    raise exception 'Aucune partie avec ce code.' using errcode = 'P0002';
  end if;

  -- Déjà membre : on renvoie le siège existant, et on réactive un départ.
  select id into v_player_id
  from players where game_id = v_game.id and user_id = v_uid;

  if found then
    update players set left_at = null, last_seen_at = now() where id = v_player_id;
    return jsonb_build_object('gameId', v_game.id, 'code', v_game.code, 'playerId', v_player_id);
  end if;

  if v_game.phase <> 'lobby' then
    raise exception 'La partie a déjà commencé.' using errcode = '55000';
  end if;

  select count(*) into v_count
  from players where game_id = v_game.id and left_at is null;

  if v_count >= max_players((v_game.settings ->> 'base_size')::int) then
    raise exception 'Le salon est complet.' using errcode = '53100';
  end if;

  if exists (
    select 1 from players
    where game_id = v_game.id and lower(trim(nickname)) = lower(trim(p_nickname))
  ) then
    raise exception 'Ce pseudo est déjà pris.' using errcode = '23505';
  end if;

  select coalesce(max(seat) + 1, 0) into v_seat
  from players where game_id = v_game.id;

  insert into players (game_id, user_id, nickname, seat)
  values (v_game.id, v_uid, trim(p_nickname), v_seat)
  returning id into v_player_id;

  return jsonb_build_object('gameId', v_game.id, 'code', v_game.code, 'playerId', v_player_id);
end;
$$;

-- --- Quitter -----------------------------------------------------------------
-- Départ logique : on garde la ligne pour l'historique des gorgées. Si l'hôte
-- part, la main passe au joueur suivant plutôt que de bloquer la partie.

create or replace function leave_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me       uuid := current_player(p_game_id);
  v_was_host boolean;
  v_next     uuid;
begin
  if v_me is null then
    return;
  end if;

  select is_host into v_was_host from players where id = v_me;

  update players set left_at = now(), is_connected = false, is_host = false
  where id = v_me;

  if v_was_host then
    select id into v_next
    from players
    where game_id = p_game_id and left_at is null
    order by seat
    limit 1;

    if v_next is null then
      update games set phase = 'finished', ended_at = now() where id = p_game_id;
    else
      update players set is_host = true where id = v_next;
      update games set host_player_id = v_next where id = p_game_id;
    end if;
  end if;
end;
$$;

-- --- Snapshot d'état ---------------------------------------------------------
-- LE point de lecture unique du client. Renvoie exactement `GameState`
-- (lib/types.ts), redacté pour `auth.uid()`.
--
-- Règle de redaction : une carte que l'appelant n'a pas le droit de voir sort
-- SANS son champ `card`. On ne renvoie jamais rank/suit accompagnés d'un
-- booléen de visibilité, sinon la valeur transite quand même sur le réseau.

create or replace function get_game_state(p_game_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_me       uuid := current_player(p_game_id);
  v_game     games%rowtype;
  v_peek     boolean;
  v_dealt    int;
begin
  if v_me is null then
    raise exception 'Tu ne fais pas partie de cette partie.' using errcode = '42501';
  end if;

  select * into v_game from games where id = p_game_id;
  v_peek  := coalesce((v_game.settings ->> 'peek_allowed')::boolean, true);
  -- Cartes déjà retournées du joueur en cours de distribution.
  v_dealt := coalesce(v_game.current_deal_step, 1) - 1;

  return jsonb_build_object(
    'id',            v_game.id,
    'code',          v_game.code,
    'phase',         v_game.phase,
    'stateVersion',  v_game.state_version,
    'hostPlayerId',  v_game.host_player_id,
    'myPlayerId',    v_me,
    'currentPlayerId',  v_game.current_player_id,
    'currentDealStep',  v_game.current_deal_step,
    'currentSlot', case
      when v_game.current_row is null then null
      else jsonb_build_object('row', v_game.current_row, 'col', v_game.current_col)
    end,

    'settings', jsonb_build_object(
      'baseSize',      (v_game.settings ->> 'base_size')::int,
      'peekAllowed',   v_peek,
      'tieLoses',      (v_game.settings ->> 'tie_loses')::boolean,
      'challengeSecs', (v_game.settings ->> 'challenge_secs')::int
    ),

    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',          p.id,
        'nickname',    p.nickname,
        'seat',        p.seat,
        'isHost',      p.is_host,
        'isConnected', p.is_connected,
        'sipsTaken',   p.sips_taken,
        'sipsGiven',   p.sips_given
      ) order by p.seat)
      from players p
      where p.game_id = p_game_id and p.left_at is null
    ), '[]'::jsonb),

    -- Ma main. La valeur n'est jointe qu'en mode assisté : en mémoire pure, le
    -- client ne reçoit que des emplacements vides.
    'myHand', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slot', c.hand_slot)
             || case
                  when v_peek and c.seen_by_owner then jsonb_build_object('card', card_json(c))
                  else '{}'::jsonb
                end
             order by c.hand_slot)
      from cards c
      where c.game_id = p_game_id and c.location = 'hand' and c.owner_id = v_me
    ), '[]'::jsonb),

    -- Les cartes déjà tombées du joueur actif : publiques pendant son tour.
    'currentPlayerCards', coalesce((
      select jsonb_agg(jsonb_build_object('slot', c.hand_slot, 'card', card_json(c))
             order by c.hand_slot)
      from cards c
      where c.game_id = p_game_id
        and c.location = 'hand'
        and c.owner_id = v_game.current_player_id
        and c.hand_slot <= v_dealt
        and v_game.phase = 'dealing'
    ), '[]'::jsonb),

    'lastGuess', (
      select jsonb_build_object(
        'id',        g.id,
        'playerId',  g.player_id,
        'step',      g.step,
        'kind',      g.kind,
        'value',     g.value,
        'isCorrect', g.is_correct,
        'sips',      g.sips,
        'card',      card_json(c)
      )
      from guesses g
      join cards c on c.id = g.card_id
      where g.game_id = p_game_id
      order by g.created_at desc
      limit 1
    ),

    'pyramid', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',     c.id,
               'row',    c.pyramid_row,
               'col',    c.pyramid_col,
               'sips',   c.pyramid_row,
               'faceUp', c.is_face_up
             )
             || case when c.is_face_up then jsonb_build_object('card', card_json(c))
                     else '{}'::jsonb end
             order by c.pyramid_row, c.pyramid_col)
      from cards c
      where c.game_id = p_game_id and c.location = 'pyramid'
    ), '[]'::jsonb),

    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',            cl.id,
               'pyramidCardId', cl.pyramid_card_id,
               'pyramidCard',   card_json(pc),
               'claimerId',     cl.claimer_id,
               'targetId',      cl.target_id,
               'sips',          cl.sips,
               'status',        cl.status,
               'expiresAt',     cl.expires_at,
               'isBluff',       cl.is_bluff,
               'loserId',       cl.loser_id,
               'penaltySips',   cl.penalty_sips
             )
             -- La carte du bluffeur n'apparaît qu'une fois la manche résolue.
             || case when cl.revealed_card_id is not null and cl.status = 'resolved'
                     then jsonb_build_object('revealedCard', card_json(rc))
                     else '{}'::jsonb end
             order by cl.created_at)
      from claims cl
      join cards pc on pc.id = cl.pyramid_card_id
      left join cards rc on rc.id = cl.revealed_card_id
      where cl.game_id = p_game_id
        and cl.status in ('pending', 'challenged')
    ), '[]'::jsonb),

    'deckRemaining', (
      select count(*) from cards
      where game_id = p_game_id and location = 'deck'
    )
  );
end;
$$;

-- --- Heartbeat ---------------------------------------------------------------
-- Complément à Realtime Presence : Presence donne l'état live sans écrire en
-- base, ce champ ne sert qu'aux joueurs jamais vus par le canal (app relancée).

create or replace function touch_presence(p_game_id uuid, p_connected boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update players
  set is_connected = p_connected,
      last_seen_at = now()
  where id = current_player(p_game_id)
    -- Pas d'écriture si rien ne change : sinon le trigger bump state_version
    -- à chaque battement et tous les clients refetchent pour rien.
    and is_connected is distinct from p_connected;
end;
$$;

-- --- Permissions -------------------------------------------------------------

revoke execute on function card_json(cards) from public;

grant execute on function create_game(text)             to authenticated;
grant execute on function join_game(text, text)         to authenticated;
grant execute on function leave_game(uuid)              to authenticated;
grant execute on function get_game_state(uuid)          to authenticated;
grant execute on function touch_presence(uuid, boolean) to authenticated;
grant execute on function start_game(uuid)              to authenticated;
