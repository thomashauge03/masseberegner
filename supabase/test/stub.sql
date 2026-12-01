-- Det Supabase har som migrasjonene regner med, i minste mulige form.
-- Kjøres før migrasjonene av supabase/test/kjor.js. Aldri mot et ekte prosjekt.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text
);

-- Hvem som er innlogget, styrt av testen med set_config.
create function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase gir disse rollene tilgang til alt nytt i public av seg selv. Det
-- er derfor migrasjonen må TA tilgangen fra anon og authenticated – og
-- prøven skal se at den gjør det.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Lagring: bøtter og objekter, med radnivåsikkerhet på. Rollene får lov til å
-- prøve (som i Supabase), og det er policyene som avgjør.
create schema storage;

create table storage.buckets (
  id text primary key,
  name text,
  public boolean
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  owner uuid
);

alter table storage.objects enable row level security;

grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.buckets, storage.objects to authenticated, service_role;

-- Bøtta finnes fra før og er OFFENTLIG (laget for hånd i Studio, eller en
-- tidligere kjøring): migrasjonen skal gjøre den privat, ikke la den stå.
insert into storage.buckets (id, name, public) values ('tegninger', 'tegninger', true);
