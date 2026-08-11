-- =============================================================================
-- La Pyramide : RLS & permissions
-- =============================================================================
-- Modèle de sécurité :
--   * Le client n'écrit JAMAIS en direct. Toutes les mutations passent par des
--     RPC `security definer` (étape 4/5) qui valident les règles du jeu.
--   * `cards` est totalement inaccessible au client : c'est le deck. La lecture
--     se fait via get_game_state() qui redacte rank/suit des cartes non visibles.
--   * Le reste (games, players, guesses, claims, sip_events) est lisible par les
--     membres de la partie : ce sont des informations publiques à la table.
-- =============================================================================

-- Auth anonyme Supabase : chaque appareil obtient un auth.uid() stable.
-- (à activer dans Dashboard > Authentication > Providers > Anonymous)

-- --- Helper : suis-je membre de cette partie ? --------------------------------
-- `security definer` pour court-circuiter la RLS de `players` et éviter la
-- récursion infinie dans les policies.
create or replace function is_member(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from players
    where game_id = p_game_id
      and user_id = auth.uid()
      and left_at is null
  );
$$;

create or replace function current_player(p_game_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from players
  where game_id = p_game_id and user_id = auth.uid() and left_at is null;
$$;

-- --- Activation RLS -----------------------------------------------------------

alter table games      enable row level security;
alter table players    enable row level security;
alter table cards      enable row level security;
alter table guesses    enable row level security;
alter table claims     enable row level security;
alter table sip_events enable row level security;

-- --- Policies de LECTURE ------------------------------------------------------

create policy games_select_members on games
  for select to authenticated
  using (is_member(id));

create policy players_select_members on players
  for select to authenticated
  using (is_member(game_id));

create policy guesses_select_members on guesses
  for select to authenticated
  using (is_member(game_id));

create policy claims_select_members on claims
  for select to authenticated
  using (is_member(game_id));

create policy sip_events_select_members on sip_events
  for select to authenticated
  using (is_member(game_id));

-- `cards` : aucune policy => aucune ligne visible, même pour un membre.
-- Volontaire : un SELECT direct exposerait le deck entier.

-- --- Permissions : lecture seule, écriture via RPC uniquement -----------------

revoke all on games, players, cards, guesses, claims, sip_events
  from anon, authenticated;

grant select on games, players, guesses, claims, sip_events to authenticated;
-- `cards` : pas même un grant select.

-- =============================================================================
-- Surface RPC prévue (implémentée à l'étape 4/5) : toutes en `security definer`
-- =============================================================================
--   create_game(p_nickname text)                  -> game + player du host
--   join_game(p_code text, p_nickname text)       -> game + player
--   leave_game(p_game_id uuid)
--   start_game(p_game_id uuid)                    -- host: mélange le deck (52 lignes)
--
--   Phase 1
--   submit_guess(p_game_id uuid, p_value text)    -- déduit kind depuis current_deal_step
--
--   Phase 2/3
--   flip_next_pyramid_card(p_game_id uuid)        -- host
--   create_claim(p_game_id uuid, p_target uuid)   -- "j'ai cette carte / je bluffe"
--   respond_claim(p_claim_id uuid, p_challenge boolean)
--   resolve_claim(p_claim_id uuid, p_card_id uuid) -- le claimer révèle sa carte
--
--   Lecture
--   get_game_state(p_game_id uuid) -> jsonb       -- snapshot REDACTÉ pour auth.uid()
-- =============================================================================
