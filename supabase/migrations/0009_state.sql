-- =============================================================================
-- La Pyramide : snapshot d'état, version barème et consultation
-- =============================================================================
-- Remplace `get_game_state` de 0006 pour exposer ce que 0008 a introduit :
-- le barème des étages, les gorgées réelles de chaque étage, et la dernière
-- consultation de main.
--
-- La règle de redaction ne change pas : une carte que l'appelant n'a pas le
-- droit de voir sort SANS son champ `card`.
-- =============================================================================

create or replace function get_game_state(p_game_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_me    uuid := current_player(p_game_id);
  v_game  games%rowtype;
  v_peek  boolean;
  v_scale text;
  v_dealt int;
begin
  if v_me is null then
    raise exception 'Tu ne fais pas partie de cette partie.' using errcode = '42501';
  end if;

  select * into v_game from games where id = p_game_id;
  v_peek  := coalesce((v_game.settings ->> 'peek_allowed')::boolean, true);
  v_scale := coalesce(v_game.settings ->> 'sips_scale', 'row');
  v_dealt := coalesce(v_game.current_deal_step, 1) - 1;

  return jsonb_build_object(
    'id',              v_game.id,
    'code',            v_game.code,
    'phase',           v_game.phase,
    'stateVersion',    v_game.state_version,
    'hostPlayerId',    v_game.host_player_id,
    'myPlayerId',      v_me,
    'currentPlayerId', v_game.current_player_id,
    'currentDealStep', v_game.current_deal_step,
    'currentSlot', case
      when v_game.current_row is null then null
      else jsonb_build_object('row', v_game.current_row, 'col', v_game.current_col)
    end,

    'pendingGift', case
      when v_game.pending_gift_sips is null then null
      else jsonb_build_object('sips', v_game.pending_gift_sips)
    end,

    'settings', jsonb_build_object(
      'baseSize',      (v_game.settings ->> 'base_size')::int,
      'peekAllowed',   v_peek,
      'tieLoses',      (v_game.settings ->> 'tie_loses')::boolean,
      'challengeSecs', (v_game.settings ->> 'challenge_secs')::int,
      'sipsScale',     v_scale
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

    -- `sips` suit désormais le barème choisi, pas le numéro d'étage.
    'pyramid', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',     c.id,
               'row',    c.pyramid_row,
               'col',    c.pyramid_col,
               'sips',   sips_for_row(c.pyramid_row, v_scale),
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
               'expiresAt',     cl.expires_at
             ) order by cl.created_at)
      from claims cl
      join cards pc on pc.id = cl.pyramid_card_id
      where cl.game_id = p_game_id and cl.status = 'pending'
    ), '[]'::jsonb),

    'lastClaim', (
      select jsonb_build_object(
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
             || case when cl.status = 'resolved'
                     then jsonb_build_object('revealedCard', card_json(rc))
                     else '{}'::jsonb end
      from claims cl
      join cards pc on pc.id = cl.pyramid_card_id
      left join cards rc on rc.id = cl.revealed_card_id
      where cl.game_id = p_game_id and cl.resolved_at is not null
      order by cl.resolved_at desc
      limit 1
    ),

    -- Dernière consultation de main. Le client compare `at` à l'heure courante
    -- pour n'afficher la notification que quelques secondes.
    'lastPeek', (
      select jsonb_build_object(
        'playerId', s.player_id,
        'sips',     s.amount,
        'at',       s.created_at
      )
      from sip_events s
      where s.game_id = p_game_id and s.reason = 'peeked'
      order by s.created_at desc
      limit 1
    ),

    'deckRemaining', (
      select count(*) from cards
      where game_id = p_game_id and location = 'deck'
    )
  );
end;
$$;

grant execute on function get_game_state(uuid) to authenticated;
