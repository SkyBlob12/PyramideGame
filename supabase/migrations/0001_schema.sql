-- =============================================================================
-- La Pyramide : Schéma de base
-- =============================================================================
-- Principes :
--   1. Le serveur est autoritaire : le deck est mélangé en SQL, jamais côté client.
--   2. La table `cards` n'est JAMAIS lue directement par un client (cf. 0002).
--      Tout passe par des RPC qui redactent selon le joueur qui appelle.
--   3. Toute mutation incrémente `games.state_version` -> un seul canal Realtime
--      suffit pour que chaque client redemande son snapshot personnalisé.
-- =============================================================================

create extension if not exists "pgcrypto";

-- --- Types --------------------------------------------------------------------

create type game_phase as enum (
  'lobby',     -- salon d'attente
  'dealing',   -- Phase 1 : distribution / mini-jeux de devinettes
  'building',  -- Phase 2 : construction de la pyramide (transition animée)
  'playing',   -- Phase 3 : révélation des cartes + bluff
  'finished'
);

create type card_suit as enum ('hearts', 'diamonds', 'clubs', 'spades');

create type card_location as enum ('deck', 'hand', 'pyramid', 'discard');

-- Les 4 étapes de la Phase 1, dans l'ordre.
create type guess_kind as enum (
  'color',            -- carte 1 : rouge ou noir
  'higher_lower',     -- carte 2 : plus ou moins que la 1ère
  'inside_outside',   -- carte 3 : entre les deux premières ou en dehors
  'suit'              -- carte 4 : le signe exact
);

create type claim_status as enum (
  'pending',    -- la cible n'a pas encore répondu
  'accepted',   -- la cible a bu
  'challenged', -- "Tu mens !" : en attente de la révélation
  'resolved'    -- terminé (is_bluff dit qui a bu)
);

-- Origine d'une gorgée, pour le récap de fin de partie.
create type sip_reason as enum (
  'wrong_guess',      -- Phase 1 : mauvaise réponse
  'given_by_guess',   -- Phase 1 : gorgées distribuées après une bonne réponse
  'claim_accepted',   -- Phase 3 : accepté sans contestation
  'bluff_caught',     -- Phase 3 : bluffeur démasqué (double)
  'bad_challenge'     -- Phase 3 : accusateur dans le tort (double)
);

-- --- Parties -----------------------------------------------------------------

create table games (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  phase            game_phase not null default 'lobby',

  -- Incrémenté par trigger à chaque mutation. C'est LE signal Realtime.
  state_version    bigint not null default 0,

  host_player_id   uuid,  -- FK ajoutée après `players` (dépendance circulaire)

  -- Phase 1 : de qui est-ce le tour, et à quelle carte (1..4) il en est.
  current_player_id uuid,
  current_deal_step smallint check (current_deal_step between 1 and 4),

  -- Phase 3 : prochaine carte de la pyramide à retourner.
  -- Convention : row 1 = BASE (5 cartes, 1 gorgée) ... row 5 = SOMMET (1 carte, 5 gorgées).
  current_row      smallint check (current_row between 1 and 5),
  current_col      smallint check (current_col between 1 and 5),

  settings         jsonb not null default jsonb_build_object(
    'base_size',       5,      -- taille de la base -> 5+4+3+2+1 = 15 cartes
    'peek_allowed',    true,   -- mode assisté : le joueur peut revoir ses cartes
    'tie_loses',       true,   -- Phase 1 : égalité = le joueur boit
    'challenge_secs',  30      -- délai avant auto-acceptation d'une accusation
  ),

  created_at       timestamptz not null default now(),
  started_at       timestamptz,
  ended_at         timestamptz,
  updated_at       timestamptz not null default now()
);

-- Code de salon : 6 caractères, alphabet sans I/O/0/1 (ambigus à l'oral).
create or replace function generate_game_code() returns text
language plpgsql as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
begin
  loop
    candidate := '';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (
      select 1 from games
      where code = candidate and phase <> 'finished'
    );
  end loop;
  return candidate;
end;
$$;

-- Un code n'est réutilisable qu'une fois la partie terminée.
create unique index games_active_code_idx on games (code) where phase <> 'finished';

-- --- Joueurs ------------------------------------------------------------------

create table players (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references games(id) on delete cascade,
  user_id      uuid not null,             -- auth.uid() (auth anonyme Supabase)
  nickname     text not null check (char_length(trim(nickname)) between 2 and 16),
  seat         smallint not null,         -- ordre de jeu (0-indexé)
  is_host      boolean not null default false,

  is_connected boolean not null default true,
  last_seen_at timestamptz not null default now(),

  -- Dénormalisation de `sip_events` pour l'affichage temps réel (maintenu par trigger).
  sips_taken   integer not null default 0,
  sips_given   integer not null default 0,

  joined_at    timestamptz not null default now(),
  left_at      timestamptz,

  unique (game_id, user_id),
  unique (game_id, seat)
);

create unique index players_unique_nickname_idx
  on players (game_id, lower(trim(nickname)));

create index players_game_idx on players (game_id);

alter table games
  add constraint games_host_fk
    foreign key (host_player_id) references players(id) on delete set null,
  add constraint games_current_player_fk
    foreign key (current_player_id) references players(id) on delete set null;

-- --- Cartes -------------------------------------------------------------------
-- 52 lignes par partie, créées au démarrage. C'est l'état complet du jeu.
-- 15 cartes pour la pyramide + 4 par joueur => 9 joueurs max (51 cartes).

create table cards (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references games(id) on delete cascade,

  rank         smallint not null check (rank between 2 and 14),  -- 11=J 12=Q 13=K 14=As
  suit         card_suit not null,
  deck_index   integer not null check (deck_index between 0 and 51), -- ordre après mélange

  location     card_location not null default 'deck',

  -- location = 'hand'
  owner_id     uuid references players(id) on delete cascade,
  hand_slot    smallint check (hand_slot between 1 and 4),

  -- location = 'pyramid'  (row 1 = base, row 5 = sommet)
  pyramid_row  smallint check (pyramid_row between 1 and 5),
  pyramid_col  smallint check (pyramid_col between 1 and 5),

  -- Révélée à TOUTE la table (carte de pyramide retournée, ou bluff démasqué).
  is_face_up   boolean not null default false,
  -- Vue par son propriétaire pendant la Phase 1 : conditionne le "peek".
  seen_by_owner boolean not null default false,

  updated_at   timestamptz not null default now(),

  unique (game_id, rank, suit),
  unique (game_id, deck_index),

  -- Cohérence entre `location` et les colonnes de position.
  constraint cards_location_shape check (
    case location
      when 'deck'    then owner_id is null and hand_slot is null
                          and pyramid_row is null and pyramid_col is null
      when 'hand'    then owner_id is not null and hand_slot is not null
                          and pyramid_row is null and pyramid_col is null
      when 'pyramid' then owner_id is null and hand_slot is null
                          and pyramid_row is not null and pyramid_col is not null
      when 'discard' then true
    end
  ),
  -- Une rangée de la pyramide contient (6 - row) cartes.
  constraint cards_pyramid_bounds check (
    pyramid_row is null or pyramid_col <= 6 - pyramid_row
  )
);

create unique index cards_hand_slot_idx
  on cards (owner_id, hand_slot) where location = 'hand';

create unique index cards_pyramid_slot_idx
  on cards (game_id, pyramid_row, pyramid_col) where location = 'pyramid';

create index cards_game_location_idx on cards (game_id, location);

-- --- Phase 1 : historique des devinettes --------------------------------------
-- Sert au replay live pour les spectateurs et au récap de fin.

create table guesses (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references games(id) on delete cascade,
  player_id   uuid not null references players(id) on delete cascade,
  card_id     uuid not null references cards(id) on delete cascade,

  step        smallint not null check (step between 1 and 4),
  kind        guess_kind not null,
  -- 'red'|'black' | 'higher'|'lower' | 'inside'|'outside' | 'hearts'|'diamonds'|'clubs'|'spades'
  value       text not null,

  is_correct  boolean not null,
  sips        smallint not null,          -- gorgées en jeu (= step)
  created_at  timestamptz not null default now(),

  unique (player_id, step)
);

create index guesses_game_idx on guesses (game_id, created_at);

-- --- Phase 3 : annonces & bluff -----------------------------------------------

create table claims (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references games(id) on delete cascade,

  pyramid_card_id  uuid not null references cards(id) on delete cascade,
  claimer_id       uuid not null references players(id) on delete cascade,
  target_id        uuid not null references players(id) on delete cascade,

  sips             smallint not null check (sips between 1 and 5), -- = étage
  status           claim_status not null default 'pending',

  -- Renseignés à la résolution d'un "Tu mens !".
  revealed_card_id uuid references cards(id) on delete set null,
  is_bluff         boolean,
  loser_id         uuid references players(id) on delete set null,
  penalty_sips     smallint,               -- = sips * 2

  created_at       timestamptz not null default now(),
  responded_at     timestamptz,
  resolved_at      timestamptz,
  expires_at       timestamptz not null default now() + interval '30 seconds',

  constraint claims_no_self_target check (claimer_id <> target_id)
);

create index claims_game_status_idx on claims (game_id, status);
create index claims_target_pending_idx on claims (target_id) where status = 'pending';

-- --- Registre des gorgées (source de vérité du scoreboard) --------------------

create table sip_events (
  id         uuid primary key default gen_random_uuid(),
  game_id    uuid not null references games(id) on delete cascade,
  player_id  uuid not null references players(id) on delete cascade,   -- qui boit
  from_id    uuid references players(id) on delete set null,           -- qui a distribué
  amount     smallint not null check (amount > 0),
  reason     sip_reason not null,
  guess_id   uuid references guesses(id) on delete set null,
  claim_id   uuid references claims(id) on delete set null,
  created_at timestamptz not null default now()
);

create index sip_events_game_idx on sip_events (game_id, created_at);

-- =============================================================================
-- Triggers
-- =============================================================================

-- 1) Compteurs dénormalisés sur `players`.
create or replace function apply_sip_event() returns trigger
language plpgsql as $$
begin
  update players set sips_taken = sips_taken + new.amount where id = new.player_id;
  if new.from_id is not null then
    update players set sips_given = sips_given + new.amount where id = new.from_id;
  end if;
  return new;
end;
$$;

create trigger sip_events_apply
  after insert on sip_events
  for each row execute function apply_sip_event();

-- 2) Bump de `state_version` : le signal Realtime unique.
--    Trigger de niveau STATEMENT (avec tables de transition) pour qu'une
--    insertion de 52 cartes ne produise qu'un seul UPDATE.
create or replace function bump_game_state() returns trigger
language plpgsql as $$
begin
  update games g
     set state_version = g.state_version + 1,
         updated_at    = now()
   where g.id in (select distinct game_id from changed);
  return null;
end;
$$;

-- NB : une table de transition n'est autorisée que sur un trigger à événement
-- unique -> un trigger par (table, événement).
create trigger cards_bump_ins after insert on cards
  referencing new table as changed for each statement execute function bump_game_state();
create trigger cards_bump_upd after update on cards
  referencing new table as changed for each statement execute function bump_game_state();
create trigger cards_bump_del after delete on cards
  referencing old table as changed for each statement execute function bump_game_state();

create trigger players_bump_ins after insert on players
  referencing new table as changed for each statement execute function bump_game_state();
create trigger players_bump_upd after update on players
  referencing new table as changed for each statement execute function bump_game_state();
create trigger players_bump_del after delete on players
  referencing old table as changed for each statement execute function bump_game_state();

create trigger guesses_bump_ins after insert on guesses
  referencing new table as changed for each statement execute function bump_game_state();

create trigger claims_bump_ins after insert on claims
  referencing new table as changed for each statement execute function bump_game_state();
create trigger claims_bump_upd after update on claims
  referencing new table as changed for each statement execute function bump_game_state();

create trigger sip_events_bump_ins after insert on sip_events
  referencing new table as changed for each statement execute function bump_game_state();

-- =============================================================================
-- Realtime : les clients ne s'abonnent qu'à `games` (filtre id=eq.<game_id>).
-- Un changement de `state_version` déclenche un appel à get_game_state().
-- =============================================================================

alter publication supabase_realtime add table games;
