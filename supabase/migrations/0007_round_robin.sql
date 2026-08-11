-- =============================================================================
-- La Pyramide : ordre de distribution en Phase 1
-- =============================================================================
-- Correction de règle. La distribution se fait carte par carte, à tour de rôle :
-- tout le monde répond à la carte 1, puis tout le monde à la carte 2, etc.
--
--   avant : A1 A2 A3 A4  B1 B2 B3 B4  C1 C2 C3 C4
--   après : A1 B1 C1  A2 B2 C2  A3 B3 C3  A4 B4 C4
--
-- Seul `advance_deal` change. `submit_guess` reste juste : il tire toujours la
-- carte à l'emplacement `current_deal_step` du joueur actif, et compare aux
-- cartes que CE joueur a déjà (`hand_slot < step`), pas à celles des autres.
-- =============================================================================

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

  select seat into v_seat from players where id = v_game.current_player_id;

  -- Le joueur suivant répond à LA MÊME carte. Un joueur parti est sauté.
  select id into v_next
  from players
  where game_id = p_game_id and left_at is null and seat > v_seat
  order by seat
  limit 1;

  if v_next is not null then
    update games set current_player_id = v_next where id = p_game_id;
    return;
  end if;

  -- Le tour de table est bouclé : on passe à la carte suivante, en repartant
  -- du premier siège.
  if v_game.current_deal_step >= 4 then
    perform build_pyramid(p_game_id);
    return;
  end if;

  select id into v_next
  from players
  where game_id = p_game_id and left_at is null
  order by seat
  limit 1;

  update games set
    current_player_id = v_next,
    current_deal_step = v_game.current_deal_step + 1
  where id = p_game_id;
end;
$$;

revoke execute on function advance_deal(uuid) from public;
