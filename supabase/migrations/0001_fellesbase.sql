-- Fellesbasen: innlogging og prosjekter delt mellom alle med tilgang.
--
-- I NAVET, VED SIDEN AV ADMINBORDET. Alt står i skjemaet hm_grunnlag, som
-- brøytingen står i `broyting`: navet har sin egen public.prosjekter
-- (prosjektlista fra SmartDok), og innloggingen (auth.users) er felles med
-- adminbordet og de andre appene. En konto i navet slipper ikke inn her uten
-- en rad i hm_grunnlag.brukere – den legger adminbordet inn.
--
-- Klienten får aldri skrive til tabellene selv: alt går gjennom
-- lagre_prosjekt og slett_prosjekt, som sjekker tilgang og versjon i samme
-- steg.
--
-- Kjøres i SQL-editoren i navet. Kan kjøres flere ganger. Etterpå må
-- hm_grunnlag stå i «Exposed schemas» (Project Settings → Data API).

create schema if not exists hm_grunnlag;

-- Bare innloggede kommer inn i skjemaet; anon og alle andre holdes ute.
revoke all on schema hm_grunnlag from public, anon;
grant usage on schema hm_grunnlag to authenticated, service_role;

-- ── Tabeller ───────────────────────────────────────────────────
create table if not exists hm_grunnlag.brukere (
  bruker_id uuid primary key references auth.users on delete cascade,
  epost text,
  rolle text not null default 'bruker',
  opprettet timestamptz not null default now()
);

create table if not exists hm_grunnlag.prosjekter (
  id uuid primary key default gen_random_uuid(),
  navn text not null check (length(btrim(navn)) between 1 and 200),
  data jsonb not null,
  versjon integer not null default 1,
  innholdsnokkel text,
  endret timestamptz not null default now(),
  endret_av text,
  slettet timestamptz,
  slettet_av text
);

-- Slettede prosjekter ligger igjen, men navnet er ledig. Et nytt prosjekt med
-- samme navn fortsetter versjonstellingen (se lagre_prosjekt).
create unique index if not exists prosjekter_levende_navn on hm_grunnlag.prosjekter (navn) where slettet is null;

alter table hm_grunnlag.brukere enable row level security;
alter table hm_grunnlag.prosjekter enable row level security;

-- Ingen arvede rettigheter: gi tilbake bare det som trengs.
revoke all on hm_grunnlag.brukere, hm_grunnlag.prosjekter from public, anon, authenticated;
grant all on hm_grunnlag.brukere, hm_grunnlag.prosjekter to service_role;

-- ── Tilgang ────────────────────────────────────────────────────
create or replace function hm_grunnlag.har_tilgang() returns boolean
language sql stable security definer set search_path = hm_grunnlag as $$
  select exists (select 1 from hm_grunnlag.brukere where bruker_id = auth.uid())
$$;

revoke all on function hm_grunnlag.har_tilgang() from public, anon;
grant execute on function hm_grunnlag.har_tilgang() to authenticated;

grant select on hm_grunnlag.prosjekter to authenticated;
drop policy if exists "tilgang leser prosjekter" on hm_grunnlag.prosjekter;
create policy "tilgang leser prosjekter" on hm_grunnlag.prosjekter
  for select to authenticated using (hm_grunnlag.har_tilgang());

grant select on hm_grunnlag.brukere to authenticated;
drop policy if exists "egen rad i brukere" on hm_grunnlag.brukere;
create policy "egen rad i brukere" on hm_grunnlag.brukere
  for select to authenticated using (bruker_id = auth.uid());

-- ── Hvem som skriver ───────────────────────────────────────────
-- Navnet som havner i endret_av og slettet_av. Kommer aldri fra klientens data.
create or replace function hm_grunnlag.bruker_epost() returns text
language sql stable security definer set search_path = hm_grunnlag as $$
  select coalesce(
    (select epost from hm_grunnlag.brukere where bruker_id = auth.uid()),
    auth.jwt() ->> 'email'
  )
$$;

-- Brukes bare inne i lagre_prosjekt og slett_prosjekt (security definer, som eier).
revoke all on function hm_grunnlag.bruker_epost() from public, anon, authenticated;

-- Svaret når noen andre har vært der først. Alle felt kan være null.
create or replace function hm_grunnlag.prosjekt_konflikt(p_levende hm_grunnlag.prosjekter, p_slettet hm_grunnlag.prosjekter)
returns jsonb
language sql immutable set search_path = hm_grunnlag as $$
  select jsonb_build_object('ok', false, 'konflikt', jsonb_build_object(
    'versjon',    coalesce(p_levende.versjon, p_slettet.versjon),
    'endret',     coalesce(p_levende.endret, p_slettet.endret),
    'endret_av',  coalesce(p_levende.endret_av, p_slettet.endret_av),
    'slettet',    p_slettet.slettet,
    'slettet_av', p_slettet.slettet_av))
$$;

revoke all on function hm_grunnlag.prosjekt_konflikt(hm_grunnlag.prosjekter, hm_grunnlag.prosjekter) from public, anon, authenticated;

-- ── Lagre ──────────────────────────────────────────────────────
create or replace function hm_grunnlag.lagre_prosjekt(
  p_navn text, p_data jsonb, p_forventet_versjon integer, p_innholdsnokkel text
) returns jsonb
language plpgsql security definer set search_path = hm_grunnlag as $$
declare
  levende hm_grunnlag.prosjekter;
  slettet hm_grunnlag.prosjekter;
  ny hm_grunnlag.prosjekter;
  hvem text;
begin
  if not hm_grunnlag.har_tilgang() then
    raise exception 'Krever tilgang' using errcode = '42501';
  end if;
  hvem := hm_grunnlag.bruker_epost();

  select * into levende from hm_grunnlag.prosjekter p where p.navn = p_navn and p.slettet is null for update;

  if p_forventet_versjon is null then
    if levende.id is not null then
      return hm_grunnlag.prosjekt_konflikt(levende, null);
    end if;
    begin
      -- Versjonen teller videre fra det høyeste noen rad med navnet har hatt,
      -- også slettede. Ellers kunne en som åpnet v1 før sletting og gjenoppretting
      -- lagre rett over det nye prosjektet. 1 bare for et navn som er helt nytt.
      insert into hm_grunnlag.prosjekter (navn, data, versjon, innholdsnokkel, endret, endret_av)
      values (p_navn, p_data,
              coalesce((select max(p.versjon) from hm_grunnlag.prosjekter p where p.navn = p_navn), 0) + 1,
              p_innholdsnokkel, now(), hvem)
      returning * into ny;
    exception when unique_violation then
      -- Noen la inn samme navn i samme øyeblikk
      select * into levende from hm_grunnlag.prosjekter p where p.navn = p_navn and p.slettet is null;
      return hm_grunnlag.prosjekt_konflikt(levende, null);
    end;
    return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
  end if;

  if levende.id is not null then
    if levende.versjon <> p_forventet_versjon then
      return hm_grunnlag.prosjekt_konflikt(levende, null);
    end if;
    update hm_grunnlag.prosjekter p
       set data = p_data, versjon = p.versjon + 1, endret = now(), endret_av = hvem, innholdsnokkel = p_innholdsnokkel
     where p.id = levende.id
    returning * into ny;
    return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
  end if;

  -- Ingen levende rad: er den slettet, skal brukeren få vite av hvem
  select * into slettet from hm_grunnlag.prosjekter p where p.navn = p_navn and p.slettet is not null
   order by p.slettet desc limit 1;
  return hm_grunnlag.prosjekt_konflikt(null, slettet);
end $$;

revoke all on function hm_grunnlag.lagre_prosjekt(text, jsonb, integer, text) from public, anon;
grant execute on function hm_grunnlag.lagre_prosjekt(text, jsonb, integer, text) to authenticated;

-- ── Slett ──────────────────────────────────────────────────────
create or replace function hm_grunnlag.slett_prosjekt(p_navn text, p_forventet_versjon integer) returns jsonb
language plpgsql security definer set search_path = hm_grunnlag as $$
declare
  levende hm_grunnlag.prosjekter;
  slettet hm_grunnlag.prosjekter;
  ny hm_grunnlag.prosjekter;
  hvem text;
begin
  if not hm_grunnlag.har_tilgang() then
    raise exception 'Krever tilgang' using errcode = '42501';
  end if;
  hvem := hm_grunnlag.bruker_epost();

  select * into levende from hm_grunnlag.prosjekter p where p.navn = p_navn and p.slettet is null for update;

  if levende.id is null then
    select * into slettet from hm_grunnlag.prosjekter p where p.navn = p_navn and p.slettet is not null
     order by p.slettet desc limit 1;
    return hm_grunnlag.prosjekt_konflikt(null, slettet);
  end if;

  if p_forventet_versjon is null or levende.versjon <> p_forventet_versjon then
    return hm_grunnlag.prosjekt_konflikt(levende, null);
  end if;

  update hm_grunnlag.prosjekter p set slettet = now(), slettet_av = hvem
   where p.id = levende.id
  returning * into ny;
  return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
end $$;

revoke all on function hm_grunnlag.slett_prosjekt(text, integer) from public, anon;
grant execute on function hm_grunnlag.slett_prosjekt(text, integer) to authenticated;

-- ── Tegninger ──────────────────────────────────────────────────
-- En egen, privat bøtte: tegningene er kundedata, og navnet «tegninger» kan
-- være en annen apps bøtte i navet – den røres ikke. Finnes denne fra før
-- (laget for hånd), gjøres den privat.
insert into storage.buckets (id, name, public) values ('hm-grunnlag-tegninger', 'hm-grunnlag-tegninger', false)
on conflict (id) do update set public = false;

drop policy if exists "hm_grunnlag leser tegninger" on storage.objects;
create policy "hm_grunnlag leser tegninger" on storage.objects
  for select to authenticated using (bucket_id = 'hm-grunnlag-tegninger' and hm_grunnlag.har_tilgang());

drop policy if exists "hm_grunnlag legger inn tegninger" on storage.objects;
create policy "hm_grunnlag legger inn tegninger" on storage.objects
  for insert to authenticated with check (bucket_id = 'hm-grunnlag-tegninger' and hm_grunnlag.har_tilgang());
