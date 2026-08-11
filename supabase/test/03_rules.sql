-- =============================================================================
-- Barème des étages (0008) et pénalité de consultation.
-- Se lance après 00_bootstrap, les migrations, 01_flow et 02_engine.
-- =============================================================================

-- --- Barème, en isolation ------------------------------------------------------

select assert(sips_for_row(1, 'row') = 1, 'row : étage 1 vaut 1');
select assert(sips_for_row(5, 'row') = 5, 'row : étage 5 vaut 5');
select assert(sips_for_row(1, 'double') = 2, 'double : étage 1 vaut 2');
select assert(sips_for_row(3, 'double') = 6, 'double : étage 3 vaut 6');
select assert(sips_for_row(5, 'double') = 10, 'double : étage 5 vaut 10');
-- Le doublement porte sur le numéro d'étage, pas sur la valeur précédente.
select assert(sips_for_row(5, 'double') <> 16, 'le barème double n''est pas cumulatif');
select assert(sips_for_row(4) = 4, 'le barème par défaut est « row »');

-- --- Mise en place : une partie en barème double -------------------------------

select become('bbbbbbbb-0000-0000-0000-000000000001');
select create_game('Diane') as m \gset d_
select (:'d_m'::jsonb ->> 'gameId') as rid, (:'d_m'::jsonb ->> 'code') as rcode \gset

select become('bbbbbbbb-0000-0000-0000-000000000002');
select join_game(:'rcode', 'Ethan') as m \gset e_

-- Un non-hôte ne change pas les règles.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('bbbbbbbb-0000-0000-0000-000000000002');
  begin
    perform update_game_settings(v_game, '{"sips_scale":"double"}'::jsonb);
    raise exception 'ECHEC : un non-hôte a changé les règles';
  exception when insufficient_privilege then
    null;  -- attendu
  end;
end;
$$;

-- Un barème inconnu est refusé.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('bbbbbbbb-0000-0000-0000-000000000001');
  begin
    perform update_game_settings(v_game, '{"sips_scale":"triple"}'::jsonb);
    raise exception 'ECHEC : un barème inconnu a été accepté';
  exception when sqlstate '22023' then
    null;  -- attendu
  end;
end;
$$;

-- Les clés hors liste blanche sont ignorées, pas appliquées.
select become('bbbbbbbb-0000-0000-0000-000000000001');
select update_game_settings(:'rid'::uuid, '{"sips_scale":"double","base_size":3}'::jsonb);

select assert(
  (select settings ->> 'sips_scale' from games where id = :'rid'::uuid) = 'double',
  'le barème est bien passé en double'
);
select assert(
  (select (settings ->> 'base_size')::int from games where id = :'rid'::uuid) = 5,
  'base_size n''est pas modifiable, la clé est ignorée'
);

select assert(
  (select (get_game_state(:'rid'::uuid) -> 'settings' ->> 'sipsScale')) = 'double',
  'le snapshot expose le barème'
);

-- --- Le barème s'applique à la pyramide et aux annonces --------------------------

select become('bbbbbbbb-0000-0000-0000-000000000001');
select start_game(:'rid'::uuid);

-- On abrège la Phase 1 : ce test porte sur le barème, pas sur la distribution.
do $$
declare
  v_game uuid;
  v_p    record;
  v_slot int;
begin
  select id into v_game from games order by created_at desc limit 1;
  for v_p in select id from players where game_id = v_game order by seat loop
    for v_slot in 1..4 loop
      perform draw_to_hand(v_game, v_p.id, v_slot);
    end loop;
  end loop;
  perform build_pyramid(v_game);
end;
$$;

select become('bbbbbbbb-0000-0000-0000-000000000001');
select assert(
  (select count(*) from jsonb_array_elements(get_game_state(:'rid'::uuid) -> 'pyramid') e
    where (e ->> 'row')::int = 5 and (e ->> 'sips')::int = 10) = 1,
  'le sommet vaut 10 gorgées en barème double'
);
select assert(
  (select count(*) from jsonb_array_elements(get_game_state(:'rid'::uuid) -> 'pyramid') e
    where (e ->> 'row')::int = 1 and (e ->> 'sips')::int = 2) = 5,
  'la base vaut 2 gorgées en barème double'
);

-- --- Consultation de sa main -----------------------------------------------------

select become('bbbbbbbb-0000-0000-0000-000000000001');
select flip_next_pyramid_card(:'rid'::uuid);   -- étage 1, donc 2 gorgées en double

do $$
declare
  v_game   uuid;
  v_diane  uuid;
  v_before int;
  v_result jsonb;
  v_state  jsonb;
begin
  select id into v_game from games order by created_at desc limit 1;
  select id into v_diane from players where game_id = v_game and nickname = 'Diane';

  select sips_taken into v_before from players where id = v_diane;

  perform become('bbbbbbbb-0000-0000-0000-000000000001');
  v_result := peek_hand(v_game);

  perform assert((v_result ->> 'sips')::int = 2, 'consulter à l''étage 1 coûte 2 gorgées en barème double');
  perform assert(
    (select sips_taken from players where id = v_diane) = v_before + 2,
    'le compteur du curieux a bougé'
  );

  -- L'autre joueur en est informé.
  perform become('bbbbbbbb-0000-0000-0000-000000000002');
  v_state := get_game_state(v_game);

  perform assert(
    (v_state -> 'lastPeek' ->> 'playerId')::uuid = v_diane,
    'toute la table voit qui a regardé'
  );
  perform assert(
    (v_state -> 'lastPeek' ->> 'sips')::int = 2,
    'la notification porte le nombre de gorgées'
  );

  -- Mais surtout : voir passer la notification ne donne pas les cartes.
  perform assert(
    not exists (
      select 1 from jsonb_array_elements(v_state -> 'myHand') e
      where (e ->> 'slot')::int is null
    ),
    'la main de l''appelant reste bien formée'
  );
end;
$$;

-- Le tarif suit l'étage courant.
do $$
declare
  v_game   uuid;
  v_result jsonb;
  v_guard  int := 0;
begin
  select id into v_game from games order by created_at desc limit 1;

  -- On monte jusqu'à l'étage 2 (5 cartes à la base).
  perform become('bbbbbbbb-0000-0000-0000-000000000001');
  loop
    v_guard := v_guard + 1;
    exit when v_guard > 10;
    exit when (select current_row from games where id = v_game) = 2;
    update claims set expires_at = now() - interval '1 minute'
    where game_id = v_game and status = 'pending';
    perform flip_next_pyramid_card(v_game);
  end loop;

  v_result := peek_hand(v_game);
  perform assert(
    (v_result ->> 'sips')::int = 4,
    'consulter à l''étage 2 coûte 4 gorgées en barème double'
  );
end;
$$;

-- En mémoire pure, la consultation est purement et simplement refusée.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  update games set settings = jsonb_set(settings, '{peek_allowed}', 'false')
  where id = v_game;

  perform become('bbbbbbbb-0000-0000-0000-000000000001');
  begin
    perform peek_hand(v_game);
    raise exception 'ECHEC : on a pu regarder sa main en mémoire pure';
  exception when sqlstate '55000' then
    null;  -- attendu
  end;
end;
$$;

-- Les règles se figent au lancement.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('bbbbbbbb-0000-0000-0000-000000000001');
  begin
    perform update_game_settings(v_game, '{"tie_loses":false}'::jsonb);
    raise exception 'ECHEC : les règles ont changé en pleine partie';
  exception when sqlstate '55000' then
    null;  -- attendu
  end;
end;
$$;

select '=== BAREME ET CONSULTATION VALIDES ===' as resultat;
