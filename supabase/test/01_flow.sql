-- =============================================================================
-- Tests fonctionnels des RPC, sur Postgres nu (voir 00_bootstrap.sql).
--   docker exec pyramide-pg psql -v ON_ERROR_STOP=1 -U postgres -d pyramide \
--     -f /sql/test/00_bootstrap.sql -f /sql/migrations/000*.sql -f /sql/test/01_flow.sql
--
-- Chaque assertion échoue bruyamment : le script s'arrête à la première.
-- =============================================================================

create or replace function assert(p_cond boolean, p_msg text)
returns void language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'ECHEC : %', p_msg;
  end if;
end;
$$;

create or replace function become(p_uid text)
returns void language sql as $$
  select set_config('test.uid', p_uid, false)::void;
$$;

\set uid_a '11111111-1111-1111-1111-111111111111'
\set uid_b '22222222-2222-2222-2222-222222222222'
\set uid_c '33333333-3333-3333-3333-333333333333'
\set uid_x '99999999-9999-9999-9999-999999999999'

-- --- Salon -------------------------------------------------------------------

select become(:'uid_a');
select create_game('Clément') as m \gset host_
\set game_id `echo ''`
select (:'host_m'::jsonb ->> 'gameId') as game_id, (:'host_m'::jsonb ->> 'code') as code \gset

select assert(length(:'code') = 6, 'le code de salon fait 6 caractères');

select become(:'uid_b');
select join_game(:'code', 'Léa') as m \gset b_
select become(:'uid_c');
select join_game(:'code', 'Malik') as m \gset c_

select assert(
  (select count(*) from players where game_id = :'game_id'::uuid) = 3,
  '3 joueurs dans le salon'
);

-- Idempotence : rejoindre deux fois ne crée pas un second siège.
select become(:'uid_b');
select join_game(:'code', 'Léa') as m \gset b2_
select assert(
  (:'b_m'::jsonb ->> 'playerId') = (:'b2_m'::jsonb ->> 'playerId'),
  'rejoindre deux fois rend le même joueur'
);
select assert(
  (select count(*) from players where game_id = :'game_id'::uuid) = 3,
  'rejoindre deux fois ne crée pas de siège en trop'
);

-- Pseudo déjà pris.
do $$
declare v_code text;
begin
  select code into v_code from games limit 1;
  perform become('44444444-4444-4444-4444-444444444444');
  begin
    perform join_game(v_code, 'léa');
    raise exception 'ECHEC : un pseudo dupliqué aurait dû être refusé';
  exception when unique_violation then
    null;  -- attendu
  end;
end;
$$;

-- Code inexistant.
do $$
begin
  perform become('44444444-4444-4444-4444-444444444444');
  begin
    perform join_game('ZZZZZZ', 'Fantôme');
    raise exception 'ECHEC : un code inconnu aurait dû être refusé';
  exception when no_data_found then
    null;  -- attendu
  end;
end;
$$;

-- --- Démarrage ---------------------------------------------------------------

-- Un non-hôte ne peut pas lancer.
do $$
declare v_game uuid;
begin
  select id into v_game from games limit 1;
  perform become('22222222-2222-2222-2222-222222222222');
  begin
    perform start_game(v_game);
    raise exception 'ECHEC : un non-hôte a pu lancer la partie';
  exception when raise_exception then
    if position('hôte' in sqlerrm) = 0 then raise; end if;
  end;
end;
$$;

select become(:'uid_a');
select start_game(:'game_id'::uuid);

select assert(
  (select count(*) from cards where game_id = :'game_id'::uuid) = 52,
  'le paquet fait 52 cartes'
);
select assert(
  (select count(distinct (rank, suit)) from cards where game_id = :'game_id'::uuid) = 52,
  'les 52 cartes sont distinctes'
);
select assert(
  (select count(distinct deck_index) from cards where game_id = :'game_id'::uuid) = 52,
  'les positions de mélange sont uniques'
);
select assert(
  (select phase from games where id = :'game_id'::uuid) = 'dealing',
  'la partie passe en distribution'
);
select assert(
  (select p.seat from players p
    join games g on g.current_player_id = p.id
   where g.id = :'game_id'::uuid) = 0,
  'le premier tour revient au siège 0'
);

-- --- Distribution ------------------------------------------------------------
-- On simule la Phase 1 en appelant directement `draw_to_hand` (l'orchestration
-- par `submit_guess` arrive à l'étape 5).

do $$
declare
  v_game uuid;
  v_p    record;
  v_slot int;
begin
  select id into v_game from games limit 1;
  for v_p in select id from players where game_id = v_game order by seat loop
    for v_slot in 1..4 loop
      perform draw_to_hand(v_game, v_p.id, v_slot);
    end loop;
  end loop;
end;
$$;

select assert(
  (select count(*) from cards where game_id = :'game_id'::uuid and location = 'hand') = 12,
  '3 joueurs x 4 cartes en main'
);
select assert(
  (select count(*) from cards where game_id = :'game_id'::uuid and location = 'deck') = 40,
  'le talon retombe à 40 cartes'
);

-- --- Snapshot et redaction ---------------------------------------------------

select become(:'uid_a');
select get_game_state(:'game_id'::uuid) as s \gset a_

select assert(jsonb_array_length(:'a_s'::jsonb -> 'players') = 3, 'le snapshot liste 3 joueurs');
select assert(jsonb_array_length(:'a_s'::jsonb -> 'myHand') = 4, 'ma main compte 4 cartes');
select assert((:'a_s'::jsonb ->> 'deckRemaining')::int = 40, 'le talon annoncé vaut 40');
select assert(
  (:'a_s'::jsonb -> 'myHand' -> 0 -> 'card') is not null,
  'en mode assisté je vois mes propres cartes'
);

-- Un non-membre ne peut pas lire l'état.
do $$
declare v_game uuid;
begin
  select id into v_game from games limit 1;
  perform become('99999999-9999-9999-9999-999999999999');
  begin
    perform get_game_state(v_game);
    raise exception 'ECHEC : un non-membre a pu lire la partie';
  exception when insufficient_privilege then
    null;  -- attendu
  end;
end;
$$;

-- Mémoire pure : les valeurs disparaissent du snapshot.
update games set settings = jsonb_set(settings, '{peek_allowed}', 'false')
where id = :'game_id'::uuid;

select become(:'uid_a');
select get_game_state(:'game_id'::uuid) as s \gset nopeek_
select assert(
  (:'nopeek_s'::jsonb -> 'myHand' -> 0 -> 'card') is null,
  'en mémoire pure la valeur de ma carte ne quitte pas le serveur'
);
select assert(
  jsonb_array_length(:'nopeek_s'::jsonb -> 'myHand') = 4,
  'en mémoire pure les emplacements restent visibles'
);

update games set settings = jsonb_set(settings, '{peek_allowed}', 'true')
where id = :'game_id'::uuid;

-- --- Pyramide ----------------------------------------------------------------

select build_pyramid(:'game_id'::uuid);

select assert(
  (select count(*) from cards where game_id = :'game_id'::uuid and location = 'pyramid') = 15,
  'la pyramide compte 15 cartes'
);
select assert(
  (select count(*) from cards
    where game_id = :'game_id'::uuid and location = 'pyramid' and pyramid_row = 1) = 5,
  'la base compte 5 cartes'
);
select assert(
  (select count(*) from cards
    where game_id = :'game_id'::uuid and location = 'pyramid' and pyramid_row = 5) = 1,
  'le sommet compte 1 carte'
);
select assert(
  (select count(*) from cards where game_id = :'game_id'::uuid and location = 'deck') = 25,
  'il reste 25 cartes au talon'
);
select assert(
  (select phase from games where id = :'game_id'::uuid) = 'playing',
  'la partie passe en jeu'
);

select become(:'uid_b');
select get_game_state(:'game_id'::uuid) as s \gset py_

select assert(
  jsonb_array_length(:'py_s'::jsonb -> 'pyramid') = 15,
  'le snapshot expose les 15 emplacements'
);
select assert(
  not exists (
    select 1 from jsonb_array_elements(:'py_s'::jsonb -> 'pyramid') e
    where e -> 'card' is not null
  ),
  'aucune carte de pyramide face cachée ne transite'
);
select assert(
  (select count(*) from jsonb_array_elements(:'py_s'::jsonb -> 'pyramid') e
    where (e ->> 'sips')::int = (e ->> 'row')::int) = 15,
  'les gorgées valent le numéro d''étage'
);

-- On retourne la première carte de la base.
update cards set is_face_up = true
where game_id = :'game_id'::uuid and pyramid_row = 1 and pyramid_col = 1;
update games set current_row = 1, current_col = 1 where id = :'game_id'::uuid;

select become(:'uid_b');
select get_game_state(:'game_id'::uuid) as s \gset flip_
select assert(
  (select count(*) from jsonb_array_elements(:'flip_s'::jsonb -> 'pyramid') e
    where e -> 'card' is not null) = 1,
  'seule la carte retournée expose sa valeur'
);
select assert(
  (:'flip_s'::jsonb -> 'currentSlot' ->> 'row')::int = 1,
  'le curseur de pyramide est renvoyé'
);

-- --- RLS : ce que voit vraiment un client ------------------------------------

set role authenticated;
select become(:'uid_a');

-- `cards` n'est pas seulement filtrée par RLS : le GRANT SELECT est absent,
-- donc la requête est rejetée avant même l'évaluation des policies.
do $$
declare v_n int;
begin
  begin
    select count(*) into v_n from cards;
    raise exception 'ECHEC : un client a pu interroger la table cards (% lignes)', v_n;
  exception when insufficient_privilege then
    null;  -- attendu
  end;
end;
$$;

select assert(
  (select count(*) from games) = 1,
  'un client authentifié voit sa partie'
);
select assert(
  (select count(*) from players) = 3,
  'un client authentifié voit les joueurs de sa partie'
);

-- Les fonctions internes ne sont pas appelables depuis le client.
do $$
begin
  begin
    perform build_pyramid('00000000-0000-0000-0000-000000000000');
    raise exception 'ECHEC : build_pyramid est appelable par le client';
  exception when insufficient_privilege then
    null;  -- attendu
  end;
end;
$$;

reset role;

select '=== TOUS LES TESTS SQL SONT PASSES ===' as resultat;
