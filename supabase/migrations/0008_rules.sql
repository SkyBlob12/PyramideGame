-- =============================================================================
-- La Pyramide : barème des gorgées et pénalité de consultation
-- =============================================================================
-- Deux règles nouvelles :
--
--   1. Le barème des étages devient un réglage de partie.
--        `row`    : 1, 2, 3, 4, 5   (le numéro de l'étage)
--        `double` : 1, 2, 4, 8, 16  (doublement à chaque étage)
--
--   2. Si l'option « consulter ses cartes » est active, regarder sa main coûte
--      les gorgées de l'étage en cours, et toute la table en est informée.
-- =============================================================================

-- Nouvelle origine de gorgées. `add value` est autorisé dans une transaction
-- tant que la valeur n'est pas utilisée dans la même : ici elle n'apparaît que
-- dans des corps de fonction, évalués plus tard.
alter type sip_reason add value if not exists 'peeked';

-- Le barème `double` monte à 16 gorgées à l'étage 5, et le double en cas de
-- bluff démasqué. L'ancienne borne à 5 aurait fait échouer l'annonce.
alter table claims drop constraint if exists claims_sips_check;
alter table claims add constraint claims_sips_check check (sips between 1 and 32);

-- Barème par défaut des nouvelles parties.
alter table games alter column settings set default jsonb_build_object(
  'base_size',       5,
  'peek_allowed',    true,
  'tie_loses',       true,
  'challenge_secs',  30,
  'sips_scale',      'row'
);

-- Les parties déjà créées n'ont pas la clé : on la pose explicitement.
update games
set settings = settings || jsonb_build_object('sips_scale', 'row')
where settings ->> 'sips_scale' is null;

-- --- Barème --------------------------------------------------------------------

create or replace function sips_for_row(p_row int, p_scale text default 'row')
returns int language sql immutable as $$
  select case
    when p_scale = 'double' then (2 ^ (p_row - 1))::int
    else p_row
  end;
$$;

create or replace function game_sips_for_row(p_game_id uuid, p_row int)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select sips_for_row(p_row, coalesce(settings ->> 'sips_scale', 'row'))
  from games where id = p_game_id;
$$;

-- --- Annonces : le barème s'applique -------------------------------------------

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
  v_sips    int;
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

  if exists (
    select 1 from claims
    where pyramid_card_id = v_pyramid.id and claimer_id = v_me
      and status in ('pending', 'challenged')
  ) then
    raise exception 'Tu as déjà une annonce en cours sur cette carte.' using errcode = '55000';
  end if;

  v_sips := sips_for_row(
    v_game.current_row,
    coalesce(v_game.settings ->> 'sips_scale', 'row')
  );

  insert into claims (
    game_id, pyramid_card_id, claimer_id, target_id, sips, expires_at, revealed_card_id
  )
  values (
    p_game_id, v_pyramid.id, v_me, p_target_id, v_sips,
    now() + make_interval(secs => coalesce((v_game.settings ->> 'challenge_secs')::int, 30)),
    p_hand_card_id
  )
  returning id into v_claim;

  return v_claim;
end;
$$;

-- --- Consultation de sa main ----------------------------------------------------

-- Regarder ses cartes se paie, et ne se fait pas discrètement : l'évènement est
-- inscrit au registre, donc visible de toute la table au prochain snapshot.
create or replace function peek_hand(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid := current_player(p_game_id);
  v_game games%rowtype;
  v_sips int;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_me is null then
    raise exception 'Tu ne fais pas partie de cette partie.' using errcode = '42501';
  end if;
  if not coalesce((v_game.settings ->> 'peek_allowed')::boolean, true) then
    raise exception 'Mémoire pure : interdit de regarder.' using errcode = '55000';
  end if;
  if v_game.phase <> 'playing' then
    raise exception 'On ne consulte sa main que pendant le jeu.' using errcode = '55000';
  end if;

  -- Avant le premier retournement, on facture au tarif de la base.
  v_sips := sips_for_row(
    coalesce(v_game.current_row, 1),
    coalesce(v_game.settings ->> 'sips_scale', 'row')
  );

  insert into sip_events (game_id, player_id, amount, reason)
  values (p_game_id, v_me, v_sips, 'peeked');

  return jsonb_build_object('sips', v_sips);
end;
$$;

-- --- Réglages de partie ---------------------------------------------------------

-- Modifiables par l'hôte, dans le salon uniquement : changer le barème en cours
-- de partie rendrait les annonces déjà faites incohérentes.
create or replace function update_game_settings(p_game_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    uuid := current_player(p_game_id);
  v_game  games%rowtype;
  v_patch jsonb := '{}'::jsonb;
begin
  select * into v_game from games where id = p_game_id for update;

  if v_game.host_player_id is distinct from v_me then
    raise exception 'Seul l''hôte change les règles.' using errcode = '42501';
  end if;
  if v_game.phase <> 'lobby' then
    raise exception 'Les règles se figent au lancement.' using errcode = '55000';
  end if;

  -- Liste blanche : tout le reste est ignoré, y compris `base_size`, dont
  -- dépend le nombre de joueurs déjà présents.
  if p_patch ? 'peek_allowed' then
    v_patch := v_patch || jsonb_build_object(
      'peek_allowed', (p_patch ->> 'peek_allowed')::boolean);
  end if;

  if p_patch ? 'tie_loses' then
    v_patch := v_patch || jsonb_build_object(
      'tie_loses', (p_patch ->> 'tie_loses')::boolean);
  end if;

  if p_patch ? 'sips_scale' then
    if (p_patch ->> 'sips_scale') not in ('row', 'double') then
      raise exception 'Barème inconnu : %.', p_patch ->> 'sips_scale'
        using errcode = '22023';
    end if;
    v_patch := v_patch || jsonb_build_object('sips_scale', p_patch ->> 'sips_scale');
  end if;

  if v_patch = '{}'::jsonb then
    return;
  end if;

  update games set settings = settings || v_patch where id = p_game_id;
end;
$$;

-- --- Permissions ----------------------------------------------------------------

revoke execute on function game_sips_for_row(uuid, int) from public;

grant execute on function peek_hand(uuid)                    to authenticated;
grant execute on function update_game_settings(uuid, jsonb)  to authenticated;
grant execute on function create_claim(uuid, uuid, uuid)     to authenticated;
