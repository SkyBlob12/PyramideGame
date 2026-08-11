-- =============================================================================
-- Partie complète jouée de bout en bout, contre le moteur (0005 et 0006).
-- Se lance après 00_bootstrap et les migrations. Voir 01_flow.sql pour le
-- protocole exact.
-- =============================================================================

-- --- Mise en place : 3 joueurs, partie lancée --------------------------------

select become('aaaaaaaa-0000-0000-0000-000000000001');
select create_game('Alice') as m \gset g_
select (:'g_m'::jsonb ->> 'gameId') as gid, (:'g_m'::jsonb ->> 'code') as gcode \gset
select (:'g_m'::jsonb ->> 'playerId') as pid_a \gset

select become('aaaaaaaa-0000-0000-0000-000000000002');
select join_game(:'gcode', 'Bob') as m \gset b_
select (:'b_m'::jsonb ->> 'playerId') as pid_b \gset

select become('aaaaaaaa-0000-0000-0000-000000000003');
select join_game(:'gcode', 'Chloé') as m \gset c_
select (:'c_m'::jsonb ->> 'playerId') as pid_c \gset

select become('aaaaaaaa-0000-0000-0000-000000000001');
select start_game(:'gid'::uuid);

-- --- Phase 1 : contrôles d'accès ---------------------------------------------

-- Bob n'est pas le joueur actif.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('aaaaaaaa-0000-0000-0000-000000000002');
  begin
    perform submit_guess(v_game, 'red');
    raise exception 'ECHEC : un joueur a répondu hors de son tour';
  exception when sqlstate '55000' then
    null;  -- attendu
  end;
end;
$$;

-- Une réponse hors menu est refusée.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  begin
    perform submit_guess(v_game, 'higher');   -- étape 1 attend red/black
    raise exception 'ECHEC : une réponse hors menu a été acceptée';
  exception when sqlstate '22023' then
    null;  -- attendu
  end;
end;
$$;

-- --- Phase 1 : la distribution complète --------------------------------------
-- Chaque joueur répond à ses 4 questions. Quand il a juste, il doit désigner
-- quelqu'un avant que le tour n'avance : c'est ce que ce bloc vérifie aussi.

do $$
declare
  v_game    uuid;
  v_players uuid[];
  v_me      uuid;
  v_uid     text;
  v_step    int;
  v_answer  text;
  v_result  jsonb;
  v_target  uuid;
  v_guard   int := 0;
  v_order   int[] := array[]::int[];
  v_i       int;
begin
  select id into v_game from games order by created_at desc limit 1;
  select array_agg(id order by seat) into v_players from players where game_id = v_game;

  loop
    v_guard := v_guard + 1;
    exit when v_guard > 200;

    select current_player_id, current_deal_step into v_me, v_step
    from games where id = v_game;
    exit when v_me is null;   -- la distribution est terminée

    select user_id into v_uid from players where id = v_me;
    perform become(v_uid::text);

    v_order := v_order || v_step;

    v_answer := case v_step
      when 1 then 'red'
      when 2 then 'higher'
      when 3 then 'inside'
      when 4 then 'spades'
    end;

    v_result := submit_guess(v_game, v_answer);

    if (v_result ->> 'correct')::boolean then
      -- Tant que la victime n'est pas désignée, impossible d'enchaîner.
      begin
        perform submit_guess(v_game, v_answer);
        raise exception 'ECHEC : on a pu rejouer avec des gorgées en attente';
      exception when sqlstate '55000' then
        null;
      end;

      -- Se désigner soi-même est refusé.
      begin
        perform assign_sips(v_game, v_me);
        raise exception 'ECHEC : un joueur a pu se donner ses propres gorgées';
      exception when sqlstate '22023' then
        null;
      end;

      select id into v_target from players
      where game_id = v_game and id <> v_me order by seat limit 1;
      perform assign_sips(v_game, v_target);
    end if;
  end loop;

  -- La distribution tourne carte par carte : la suite des numéros de carte
  -- observés doit être croissante au sens large (1,1,1,2,2,2,3,3,3,4,4,4).
  -- L'ancien comportement produisait 1,2,3,4,1,2,3,4,... donc une chute.
  perform assert(
    array_length(v_order, 1) = 12,
    'les 12 devinettes ont bien été jouées'
  );
  for v_i in 2 .. array_length(v_order, 1) loop
    perform assert(
      v_order[v_i] >= v_order[v_i - 1],
      format('tour de table par carte rompu au coup %s : %s après %s',
             v_i, v_order[v_i], v_order[v_i - 1])
    );
  end loop;
  perform assert(
    v_order[1] = 1 and v_order[array_length(v_order, 1)] = 4,
    'la distribution va de la carte 1 à la carte 4'
  );
end;
$$;

select assert(
  (select phase from games where id = :'gid'::uuid) = 'playing',
  'la distribution terminée bascule en phase de jeu'
);
select assert(
  (select count(*) from cards
    where game_id = :'gid'::uuid and location = 'hand') = 12,
  'les 3 joueurs ont leurs 4 cartes'
);
select assert(
  (select count(*) from guesses where game_id = :'gid'::uuid) = 12,
  'les 12 devinettes sont enregistrées'
);
select assert(
  (select count(*) from cards
    where game_id = :'gid'::uuid and location = 'pyramid') = 15,
  'la pyramide est construite automatiquement'
);
select assert(
  (select coalesce(sum(amount), 0) from sip_events where game_id = :'gid'::uuid) =
  (select coalesce(sum(sips), 0) from guesses where game_id = :'gid'::uuid),
  'chaque devinette a produit exactement ses gorgées, ni plus ni moins'
);
select assert(
  (select sum(sips_taken) from players where game_id = :'gid'::uuid) =
  (select coalesce(sum(amount), 0) from sip_events where game_id = :'gid'::uuid),
  'les compteurs des joueurs suivent le registre des gorgées'
);

-- --- Phase 3 : retournements --------------------------------------------------

-- Seul l'hôte retourne.
do $$
declare v_game uuid;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('aaaaaaaa-0000-0000-0000-000000000002');
  begin
    perform flip_next_pyramid_card(v_game);
    raise exception 'ECHEC : un non-hôte a retourné une carte';
  exception when insufficient_privilege then
    null;  -- attendu
  end;
end;
$$;

select become('aaaaaaaa-0000-0000-0000-000000000001');
select flip_next_pyramid_card(:'gid'::uuid);

select assert(
  (select count(*) from cards
    where game_id = :'gid'::uuid and location = 'pyramid' and is_face_up) = 1,
  'la première carte de la base est retournée'
);
select assert(
  (select current_row from games where id = :'gid'::uuid) = 1
  and (select current_col from games where id = :'gid'::uuid) = 1,
  'le curseur démarre en bas à gauche'
);

-- --- Bluff démasqué -----------------------------------------------------------
-- Bob annonce avec une carte qui ne correspond pas. Chloé l'accuse.

do $$
declare
  v_game     uuid;
  v_bob      uuid;
  v_chloe    uuid;
  v_pyramid  cards%rowtype;
  v_wrong    uuid;
  v_claim    uuid;
  v_result   jsonb;
  v_before   int;
begin
  select id into v_game from games order by created_at desc limit 1;
  select id into v_bob   from players where game_id = v_game and nickname = 'Bob';
  select id into v_chloe from players where game_id = v_game and nickname = 'Chloé';

  select * into v_pyramid from cards
  where game_id = v_game and location = 'pyramid' and pyramid_row = 1 and pyramid_col = 1;

  -- Une carte de Bob qui ne vaut PAS celle de la pyramide : c'est un bluff.
  select id into v_wrong from cards
  where game_id = v_game and owner_id = v_bob and location = 'hand'
    and rank <> v_pyramid.rank
  limit 1;

  if v_wrong is null then
    raise notice 'Bob a la valeur en main, scénario de bluff sauté';
    return;
  end if;

  perform become('aaaaaaaa-0000-0000-0000-000000000002');
  v_claim := create_claim(v_game, v_chloe, v_wrong);

  -- Seule la cible peut répondre.
  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  begin
    perform respond_claim(v_claim, true);
    raise exception 'ECHEC : un tiers a répondu à une annonce';
  exception when insufficient_privilege then
    null;
  end;

  select sips_taken into v_before from players where id = v_bob;

  perform become('aaaaaaaa-0000-0000-0000-000000000003');
  v_result := respond_claim(v_claim, true);

  perform assert((v_result ->> 'isBluff')::boolean, 'le bluff est démasqué');
  perform assert((v_result ->> 'loserId')::uuid = v_bob, 'le bluffeur est désigné perdant');
  perform assert((v_result ->> 'sips')::int = 2, 'il boit le double (etage 1)');
  perform assert(
    (select sips_taken from players where id = v_bob) = v_before + 2,
    'le compteur du bluffeur a bougé de 2'
  );
  perform assert(
    (select location from cards where id = v_wrong) = 'discard',
    'la carte révélée part à la défausse'
  );
  perform assert(
    (select is_face_up from cards where id = v_wrong),
    'la carte révélée reste face visible'
  );

  -- Répondre deux fois est refusé.
  begin
    perform respond_claim(v_claim, false);
    raise exception 'ECHEC : une annonce a été réglée deux fois';
  exception when sqlstate '55000' then
    null;
  end;
end;
$$;

-- --- Accusation à tort ---------------------------------------------------------
-- Alice annonce avec une carte qui correspond vraiment. Bob l'accuse et paie.

select become('aaaaaaaa-0000-0000-0000-000000000001');
select flip_next_pyramid_card(:'gid'::uuid);

do $$
declare
  v_game    uuid;
  v_alice   uuid;
  v_bob     uuid;
  v_pyramid cards%rowtype;
  v_right   uuid;
  v_swap    uuid;
  v_slot    smallint;
  v_loc     card_location;
  v_owner   uuid;
  v_hslot   smallint;
  v_prow    smallint;
  v_pcol    smallint;
  v_faceup  boolean;
  v_claim   uuid;
  v_result  jsonb;
  v_before  int;
begin
  select id into v_game  from games order by created_at desc limit 1;
  select id into v_alice from players where game_id = v_game and nickname = 'Alice';
  select id into v_bob   from players where game_id = v_game and nickname = 'Bob';

  select * into v_pyramid from cards
  where game_id = v_game and location = 'pyramid' and is_face_up
  order by pyramid_row desc, pyramid_col desc limit 1;

  -- On force une correspondance : Alice a réellement la valeur retournée.
  -- Alice doit vraiment avoir la valeur retournée. On ne réécrit surtout pas le
  -- rang d'une carte : les 52 cartes sont uniques par (rang, couleur) et la
  -- contrainte sauterait. On échange donc les POSITIONS de deux cartes.

  -- Cas facile : elle a déjà la valeur en main.
  select id into v_right
  from cards
  where game_id = v_game and owner_id = v_alice and location = 'hand'
    and rank = v_pyramid.rank
  limit 1;

  if v_right is null then
    -- Sinon on prend n'importe laquelle des 3 autres cartes de même valeur,
    -- où qu'elle soit, et on l'échange avec une carte d'Alice. Il en existe
    -- toujours 3, donc ce chemin ne peut pas échouer.
    select id, location, owner_id, hand_slot, pyramid_row, pyramid_col, is_face_up
    into v_right, v_loc, v_owner, v_hslot, v_prow, v_pcol, v_faceup
    from cards
    where game_id = v_game and rank = v_pyramid.rank and id <> v_pyramid.id
    limit 1;

    select id, hand_slot into v_swap, v_slot
    from cards
    where game_id = v_game and owner_id = v_alice and location = 'hand'
    limit 1;

    -- Trois temps : vider la place d'Alice, y poser la carte cible, puis
    -- renvoyer la carte d'Alice à l'ancienne place de la cible. Les index
    -- uniques (owner, slot) et (game, row, col) sont immédiats, donc l'ordre
    -- compte.
    update cards set location = 'deck', owner_id = null, hand_slot = null,
                     pyramid_row = null, pyramid_col = null,
                     is_face_up = false, seen_by_owner = false
    where id = v_swap;

    update cards set location = 'hand', owner_id = v_alice, hand_slot = v_slot,
                     pyramid_row = null, pyramid_col = null,
                     is_face_up = false, seen_by_owner = true
    where id = v_right;

    update cards set location = v_loc, owner_id = v_owner, hand_slot = v_hslot,
                     pyramid_row = v_prow, pyramid_col = v_pcol,
                     is_face_up = v_faceup
    where id = v_swap;
  end if;

  perform assert(v_right is not null, 'le scénario d''accusation à tort a bien pu être monté');

  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  v_claim := create_claim(v_game, v_bob, v_right);

  select sips_taken into v_before from players where id = v_bob;

  perform become('aaaaaaaa-0000-0000-0000-000000000002');
  v_result := respond_claim(v_claim, true);

  perform assert(not (v_result ->> 'isBluff')::boolean, 'Alice disait vrai');
  perform assert((v_result ->> 'loserId')::uuid = v_bob, 'l''accusateur est perdant');
  perform assert(
    (select sips_taken from players where id = v_bob) = v_before + (v_result ->> 'sips')::int,
    'l''accusateur a bu le double'
  );
end;
$$;

-- --- Annonce acceptée sans contestation ---------------------------------------

do $$
declare
  v_game   uuid;
  v_chloe  uuid;
  v_alice  uuid;
  v_card   uuid;
  v_claim  uuid;
  v_before int;
  v_sips   int;
begin
  select id into v_game  from games order by created_at desc limit 1;
  select id into v_chloe from players where game_id = v_game and nickname = 'Chloé';
  select id into v_alice from players where game_id = v_game and nickname = 'Alice';

  select id into v_card from cards
  where game_id = v_game and owner_id = v_chloe and location = 'hand' limit 1;

  perform become('aaaaaaaa-0000-0000-0000-000000000003');
  v_claim := create_claim(v_game, v_alice, v_card);

  select sips into v_sips from claims where id = v_claim;
  select sips_taken into v_before from players where id = v_alice;

  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  perform respond_claim(v_claim, false);

  perform assert(
    (select sips_taken from players where id = v_alice) = v_before + v_sips,
    'la cible qui accepte boit les gorgées annoncées'
  );
  perform assert(
    (select status from claims where id = v_claim) = 'accepted',
    'l''annonce acceptée est close'
  );
  perform assert(
    (select location from cards where id = v_card) = 'hand',
    'sans accusation, la carte misée reste secrète en main'
  );
end;
$$;

-- Une annonce en attente bloque le retournement suivant.
do $$
declare
  v_game  uuid;
  v_chloe uuid;
  v_alice uuid;
  v_card  uuid;
  v_claim uuid;
begin
  select id into v_game  from games order by created_at desc limit 1;
  select id into v_chloe from players where game_id = v_game and nickname = 'Chloé';
  select id into v_alice from players where game_id = v_game and nickname = 'Alice';
  select id into v_card  from cards
  where game_id = v_game and owner_id = v_chloe and location = 'hand' limit 1;

  perform become('aaaaaaaa-0000-0000-0000-000000000003');
  v_claim := create_claim(v_game, v_alice, v_card);

  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  begin
    perform flip_next_pyramid_card(v_game);
    raise exception 'ECHEC : on a retourné une carte avec une annonce en attente';
  exception when sqlstate '55000' then
    null;
  end;

  -- Une annonce expirée, elle, ne bloque pas : elle vaut acceptation.
  update claims set expires_at = now() - interval '1 minute' where id = v_claim;
  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  perform flip_next_pyramid_card(v_game);

  perform assert(
    (select status from claims where id = v_claim) = 'accepted',
    'une annonce expirée vaut acceptation'
  );
end;
$$;

-- --- Redaction pendant une annonce --------------------------------------------

do $$
declare
  v_game  uuid;
  v_bob   uuid;
  v_alice uuid;
  v_card  uuid;
  v_state jsonb;
begin
  select id into v_game  from games order by created_at desc limit 1;
  select id into v_bob   from players where game_id = v_game and nickname = 'Bob';
  select id into v_alice from players where game_id = v_game and nickname = 'Alice';
  select id into v_card  from cards
  where game_id = v_game and owner_id = v_bob and location = 'hand' limit 1;

  perform become('aaaaaaaa-0000-0000-0000-000000000002');
  perform create_claim(v_game, v_alice, v_card);

  -- La cible voit l'annonce mais surtout PAS la carte misée.
  perform become('aaaaaaaa-0000-0000-0000-000000000001');
  v_state := get_game_state(v_game);

  perform assert(
    jsonb_array_length(v_state -> 'claims') = 1,
    'la cible voit l''annonce en cours'
  );
  perform assert(
    (v_state -> 'claims' -> 0 -> 'revealedCard') is null,
    'la carte misée ne transite pas avant l''accusation'
  );
  perform assert(
    (v_state -> 'claims' -> 0 -> 'pyramidCard') is not null,
    'la carte de pyramide, elle, est publique'
  );
end;
$$;

-- --- Fin de partie -------------------------------------------------------------
-- On retourne tout ce qui reste. La partie doit se terminer d'elle-même.

do $$
declare
  v_game  uuid;
  v_guard int := 0;
begin
  select id into v_game from games order by created_at desc limit 1;
  perform become('aaaaaaaa-0000-0000-0000-000000000001');

  loop
    v_guard := v_guard + 1;
    exit when v_guard > 40;
    exit when (select phase from games where id = v_game) = 'finished';

    update claims set expires_at = now() - interval '1 minute'
    where game_id = v_game and status = 'pending';

    perform flip_next_pyramid_card(v_game);
  end loop;
end;
$$;

select assert(
  (select phase from games where id = :'gid'::uuid) = 'finished',
  'la partie se termine quand la pyramide est épuisée'
);
select assert(
  (select count(*) from cards
    where game_id = :'gid'::uuid and location = 'pyramid' and not is_face_up) = 0,
  'toutes les cartes de la pyramide ont été retournées'
);
select assert(
  (select ended_at from games where id = :'gid'::uuid) is not null,
  'la fin de partie est horodatée'
);

-- Le registre des gorgées reste cohérent avec les compteurs, après tout ça.
select assert(
  (select sum(sips_taken) from players where game_id = :'gid'::uuid) =
  (select sum(amount) from sip_events where game_id = :'gid'::uuid),
  'le total bu correspond au registre'
);

select '=== PARTIE COMPLETE JOUEE, MOTEUR VALIDE ===' as resultat;
