-- Fellesbasen: innlogging og prosjekter delt mellom alle med tilgang.
--
-- Tilgang er en rad i brukere (administrasjonen legger dem inn). Klienten får
-- aldri skrive til tabellene selv: alt går gjennom lagre_prosjekt og
-- slett_prosjekt, som sjekker tilgang og versjon i samme steg.

-- ── Tabeller ───────────────────────────────────────────────────
create table public.brukere (
  bruker_id uuid primary key references auth.users on delete cascade,
  epost text,
  rolle text not null default 'bruker',
  opprettet timestamptz not null default now()
);

create table public.prosjekter (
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
create unique index prosjekter_levende_navn on public.prosjekter (navn) where slettet is null;

alter table public.brukere enable row level security;
alter table public.prosjekter enable row level security;

-- Supabase gir anon og authenticated alt nytt i public. Ta det bort, og gi
-- tilbake bare det som trengs.
revoke all on public.brukere, public.prosjekter from anon, authenticated;

-- ── Tilgang ────────────────────────────────────────────────────
create function public.har_tilgang() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.brukere where bruker_id = auth.uid())
$$;

revoke all on function public.har_tilgang() from public, anon;
grant execute on function public.har_tilgang() to authenticated;

grant select on public.prosjekter to authenticated;
create policy "tilgang leser prosjekter" on public.prosjekter
  for select to authenticated using (public.har_tilgang());

grant select on public.brukere to authenticated;
create policy "egen rad i brukere" on public.brukere
  for select to authenticated using (bruker_id = auth.uid());

-- ── Hvem som skriver ───────────────────────────────────────────
-- Navnet som havner i endret_av og slettet_av. Kommer aldri fra klientens data.
create function public.bruker_epost() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select epost from public.brukere where bruker_id = auth.uid()),
    auth.jwt() ->> 'email'
  )
$$;

-- Brukes bare inne i lagre_prosjekt og slett_prosjekt (security definer, som eier).
revoke all on function public.bruker_epost() from public, anon, authenticated;

-- Svaret når noen andre har vært der først. Alle felt kan være null.
create function public.prosjekt_konflikt(p_levende public.prosjekter, p_slettet public.prosjekter)
returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('ok', false, 'konflikt', jsonb_build_object(
    'versjon',    coalesce(p_levende.versjon, p_slettet.versjon),
    'endret',     coalesce(p_levende.endret, p_slettet.endret),
    'endret_av',  coalesce(p_levende.endret_av, p_slettet.endret_av),
    'slettet',    p_slettet.slettet,
    'slettet_av', p_slettet.slettet_av))
$$;

revoke all on function public.prosjekt_konflikt(public.prosjekter, public.prosjekter) from public, anon, authenticated;

-- ── Lagre ──────────────────────────────────────────────────────
create function public.lagre_prosjekt(
  p_navn text, p_data jsonb, p_forventet_versjon integer, p_innholdsnokkel text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  levende public.prosjekter;
  slettet public.prosjekter;
  ny public.prosjekter;
  hvem text;
begin
  if not public.har_tilgang() then
    raise exception 'Krever tilgang' using errcode = '42501';
  end if;
  hvem := public.bruker_epost();

  select * into levende from public.prosjekter p where p.navn = p_navn and p.slettet is null for update;

  if p_forventet_versjon is null then
    if levende.id is not null then
      return public.prosjekt_konflikt(levende, null);
    end if;
    begin
      -- Versjonen teller videre fra det høyeste noen rad med navnet har hatt,
      -- også slettede. Ellers kunne en som åpnet v1 før sletting og gjenoppretting
      -- lagre rett over det nye prosjektet. 1 bare for et navn som er helt nytt.
      insert into public.prosjekter (navn, data, versjon, innholdsnokkel, endret, endret_av)
      values (p_navn, p_data,
              coalesce((select max(p.versjon) from public.prosjekter p where p.navn = p_navn), 0) + 1,
              p_innholdsnokkel, now(), hvem)
      returning * into ny;
    exception when unique_violation then
      -- Noen la inn samme navn i samme øyeblikk
      select * into levende from public.prosjekter p where p.navn = p_navn and p.slettet is null;
      return public.prosjekt_konflikt(levende, null);
    end;
    return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
  end if;

  if levende.id is not null then
    if levende.versjon <> p_forventet_versjon then
      return public.prosjekt_konflikt(levende, null);
    end if;
    update public.prosjekter p
       set data = p_data, versjon = p.versjon + 1, endret = now(), endret_av = hvem, innholdsnokkel = p_innholdsnokkel
     where p.id = levende.id
    returning * into ny;
    return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
  end if;

  -- Ingen levende rad: er den slettet, skal brukeren få vite av hvem
  select * into slettet from public.prosjekter p where p.navn = p_navn and p.slettet is not null
   order by p.slettet desc limit 1;
  return public.prosjekt_konflikt(null, slettet);
end $$;

revoke all on function public.lagre_prosjekt(text, jsonb, integer, text) from public, anon;
grant execute on function public.lagre_prosjekt(text, jsonb, integer, text) to authenticated;

-- ── Slett ──────────────────────────────────────────────────────
create function public.slett_prosjekt(p_navn text, p_forventet_versjon integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  levende public.prosjekter;
  slettet public.prosjekter;
  ny public.prosjekter;
  hvem text;
begin
  if not public.har_tilgang() then
    raise exception 'Krever tilgang' using errcode = '42501';
  end if;
  hvem := public.bruker_epost();

  select * into levende from public.prosjekter p where p.navn = p_navn and p.slettet is null for update;

  if levende.id is null then
    select * into slettet from public.prosjekter p where p.navn = p_navn and p.slettet is not null
     order by p.slettet desc limit 1;
    return public.prosjekt_konflikt(null, slettet);
  end if;

  if p_forventet_versjon is null or levende.versjon <> p_forventet_versjon then
    return public.prosjekt_konflikt(levende, null);
  end if;

  update public.prosjekter p set slettet = now(), slettet_av = hvem
   where p.id = levende.id
  returning * into ny;
  return jsonb_build_object('ok', true, 'versjon', ny.versjon, 'endret', ny.endret, 'endret_av', ny.endret_av);
end $$;

revoke all on function public.slett_prosjekt(text, integer) from public, anon;
grant execute on function public.slett_prosjekt(text, integer) to authenticated;

-- ── Tegninger ──────────────────────────────────────────────────
-- Finnes bøtta fra før (laget for hånd), gjøres den privat: tegningene er kundedata.
insert into storage.buckets (id, name, public) values ('tegninger', 'tegninger', false)
on conflict (id) do update set public = false;

create policy "tilgang leser tegninger" on storage.objects
  for select to authenticated using (bucket_id = 'tegninger' and public.har_tilgang());

create policy "tilgang legger inn tegninger" on storage.objects
  for insert to authenticated with check (bucket_id = 'tegninger' and public.har_tilgang());
