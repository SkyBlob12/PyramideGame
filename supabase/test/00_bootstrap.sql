-- =============================================================================
-- Bootstrap pour valider les migrations sur un Postgres nu (Docker).
-- Recrée le strict minimum de l'environnement Supabase : les rôles et
-- `auth.uid()`. N'est JAMAIS appliqué sur le projet Supabase réel.
-- =============================================================================

create schema if not exists auth;

-- `auth.uid()` lit normalement le JWT. Ici on la pilote par un GUC de session,
-- ce qui permet à un script de test de « devenir » n'importe quel joueur.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

-- Supabase gère cette publication automatiquement ; sur un Postgres nu il faut
-- la créer pour que `alter publication ... add table` passe.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;
