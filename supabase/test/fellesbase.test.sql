-- Tilgang og versjonssjekk i fellesbasen, mot en ekte Postgres. `npm run test:sql`.
-- Alle navn og adresser her er funnet på.

-- ── Folk ───────────────────────────────────────────────────────
-- Per finnes som innlogget bruker, men er ikke lagt inn i brukere.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ola@hm.no'),
  ('00000000-0000-0000-0000-00000000000b', 'kari@hm.no'),
  ('00000000-0000-0000-0000-00000000000c', 'per@hm.no');

insert into hm_grunnlag.brukere (bruker_id, epost) values
  ('00000000-0000-0000-0000-00000000000a', 'ola@hm.no'),
  ('00000000-0000-0000-0000-00000000000b', 'kari@hm.no');

-- Bøtta kommer fra migrasjonen – privat, også når den fantes og var offentlig (se stub.sql)
do $$ begin
  if not exists (select 1 from storage.buckets where id = 'hm-grunnlag-tegninger' and not public) then
    raise exception 'bøtta hm-grunnlag-tegninger finnes ikke, eller er ikke privat';
  end if;
end $$;

-- I NAVET: det som var der fra før, røres ikke (se stub.sql)
do $$ begin
  if not exists (select 1 from storage.buckets where id = 'tegninger' and public) then
    raise exception 'en annen apps bøtte «tegninger» ble endret';
  end if;
  if (select count(*) from public.prosjekter) <> 1 then
    raise exception 'navets public.prosjekter ble endret';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'prosjekter' and column_name = 'data') then
    raise exception 'navets public.prosjekter fikk kolonnene til HM Grunnlag';
  end if;
  if exists (select 1 from information_schema.routines
             where routine_schema = 'public' and routine_name in ('har_tilgang', 'lagre_prosjekt', 'slett_prosjekt', 'bruker_epost')) then
    raise exception 'funksjoner havnet i public';
  end if;
end $$;

-- bruker_epost brukes bare inne i lagre_prosjekt og slett_prosjekt (security definer)
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  begin
    perform hm_grunnlag.bruker_epost();
    raise exception 'authenticated får ikke kalle bruker_epost direkte';
  exception when sqlstate '42501' then null;
  end;
end $$;
reset role;

-- ── Ola lagrer det første ──────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

do $$ declare r jsonb; begin
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":1}', null, 'n1');
  if not ((r->>'ok')::boolean and (r->>'versjon')::int = 1 and r->>'endret_av' = 'ola@hm.no') then
    raise exception 'nytt prosjekt får versjon 1: %', r;
  end if;
end $$;

-- ── Per er ikke i brukere ──────────────────────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);

do $$ begin
  if (select count(*) from hm_grunnlag.prosjekter) <> 0 then
    raise exception 'uten rad i brukere ser man ingen prosjekter';
  end if;
  if hm_grunnlag.har_tilgang() then
    raise exception 'har_tilgang er sann for Per';
  end if;
end $$;

do $$ begin
  begin
    perform hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":9}', 1, 'n9');
    raise exception 'uten rad i brukere avvises lagre_prosjekt';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform hm_grunnlag.slett_prosjekt('Prøvevegen', 1);
    raise exception 'uten rad i brukere avvises slett_prosjekt';
  exception when sqlstate '42501' then null;
  end;
end $$;

-- Per får heller ikke legge noe i tegninger
do $$ begin
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('hm-grunnlag-tegninger', 'per/plan.pdf', '00000000-0000-0000-0000-00000000000c');
    raise exception 'tegninger: Per slapp inn';
  exception when sqlstate '42501' then null;
  end;
end $$;

-- ── Anon ───────────────────────────────────────────────────────
reset role;
set role anon;
do $$ begin
  begin
    perform hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":9}', 1, 'n9');
    raise exception 'anon får ikke kalle funksjonene: lagre_prosjekt';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform hm_grunnlag.slett_prosjekt('Prøvevegen', 1);
    raise exception 'anon får ikke kalle funksjonene: slett_prosjekt';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform hm_grunnlag.har_tilgang();
    raise exception 'anon får ikke kalle funksjonene: har_tilgang';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform count(*) from hm_grunnlag.prosjekter;
    raise exception 'anon får ikke lese prosjekter';
  exception when sqlstate '42501' then null;
  end;
end $$;
reset role;

-- ── Ola og Kari ────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

do $$ declare r jsonb; begin
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":2}', 1, 'n2');
  if not ((r->>'ok')::boolean and (r->>'versjon')::int = 2) then
    raise exception 'riktig versjon gir versjon 2: %', r;
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);

do $$ declare r jsonb; begin
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":3}', 1, 'n3');
  if not (not (r->>'ok')::boolean and r->'konflikt'->>'versjon' = '2' and r->'konflikt'->>'endret_av' = 'ola@hm.no') then
    raise exception 'gammel versjon er konflikt: %', r;
  end if;
  if (select data->>'a' from hm_grunnlag.prosjekter where navn = 'Prøvevegen') <> '2' then
    raise exception 'gammel versjon er konflikt og skriver ingenting';
  end if;
  if (select innholdsnokkel from hm_grunnlag.prosjekter where navn = 'Prøvevegen') <> 'n2' then
    raise exception 'konflikten rørte innholdsnøkkelen';
  end if;

  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":4}', null, 'n4');
  if not (not (r->>'ok')::boolean and r->'konflikt'->>'versjon' = '2') then
    raise exception 'nytt med et navn i bruk er konflikt: %', r;
  end if;
end $$;

-- ── Forfalsking og direkte skriving ────────────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

do $$ declare r jsonb; begin
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":5,"endret_av":"kari"}', 2, 'n5');
  if not (r->>'ok')::boolean then raise exception 'lagring feilet: %', r; end if;
  if (select endret_av from hm_grunnlag.prosjekter where navn = 'Prøvevegen') <> 'ola@hm.no' then
    raise exception 'endret_av kan ikke forfalskes';
  end if;
  if (select versjon from hm_grunnlag.prosjekter where navn = 'Prøvevegen') <> 3 then
    raise exception 'versjon skulle vært 3';
  end if;
end $$;

do $$ begin
  begin
    insert into hm_grunnlag.prosjekter (navn, data) values ('Snik', '{}');
    raise exception 'direkte insert er åpen';
  exception when sqlstate '42501' then null;
  end;
  begin
    update hm_grunnlag.prosjekter set data = '{}';
    raise exception 'direkte update er åpen';
  exception when sqlstate '42501' then null;
  end;
  begin
    delete from hm_grunnlag.prosjekter;
    raise exception 'direkte delete er åpen';
  exception when sqlstate '42501' then null;
  end;
  begin
    insert into hm_grunnlag.brukere (bruker_id, epost) values ('00000000-0000-0000-0000-00000000000c', 'per@hm.no');
    raise exception 'direkte insert i brukere er åpen';
  exception when sqlstate '42501' then null;
  end;
end $$;

-- Ola ser bare sin egen rad i brukere
do $$ begin
  if (select count(*) from hm_grunnlag.brukere) <> 1 then
    raise exception 'egen rad i brukere: Ola ser flere enn seg selv';
  end if;
end $$;

-- ── Myk sletting ───────────────────────────────────────────────
do $$ declare r jsonb; begin
  r := hm_grunnlag.slett_prosjekt('Prøvevegen', 99);
  if (r->>'ok')::boolean then raise exception 'slett med gammel versjon er konflikt: %', r; end if;
  if r->'konflikt'->>'versjon' <> '3' then raise exception 'slettekonflikt mangler versjon: %', r; end if;

  r := hm_grunnlag.slett_prosjekt('Prøvevegen', 3);
  if not (r->>'ok')::boolean then raise exception 'slett er myk: %', r; end if;
  if not exists (
    select 1 from hm_grunnlag.prosjekter
    where navn = 'Prøvevegen' and slettet is not null and slettet_av = 'ola@hm.no'
  ) then
    raise exception 'slett er myk: raden mangler slettet/slettet_av';
  end if;
  if (select count(*) from hm_grunnlag.prosjekter where navn = 'Prøvevegen' and slettet is null) <> 0 then
    raise exception 'slett frigjør navnet';
  end if;

  r := hm_grunnlag.slett_prosjekt('Prøvevegen', 3);
  if (r->>'ok')::boolean or r->'konflikt'->>'slettet_av' <> 'ola@hm.no' then
    raise exception 'sletting av noe slettet er konflikt: %', r;
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);

do $$ declare r jsonb; begin
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":6}', 3, 'n6');
  if not (not (r->>'ok')::boolean and r->'konflikt'->>'slettet_av' = 'ola@hm.no' and r->'konflikt'->>'slettet' is not null) then
    raise exception 'lagre mot slettet er konflikt med slettet_av: %', r;
  end if;

  r := hm_grunnlag.lagre_prosjekt('Ukjent', '{}', 1, 'x');
  if (r->>'ok')::boolean or r->'konflikt'->>'versjon' is not null or r->'konflikt'->>'slettet' is not null then
    raise exception 'lagre mot ukjent navn er konflikt uten felt: %', r;
  end if;

  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":7}', null, 'n7');
  -- Den slettede raden sto på 3, så den nye fortsetter på 4
  if not ((r->>'ok')::boolean and (r->>'versjon')::int = 4 and r->>'endret_av' = 'kari@hm.no') then
    raise exception 'nytt med slettet navn gjenoppretter som nytt: %', r;
  end if;

  -- Ola åpnet v1 før sletting og gjenoppretting: det treffer ikke det nye
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":8}', 1, 'n8');
  if (r->>'ok')::boolean or r->'konflikt'->>'versjon' <> '4' then
    raise exception 'gammel versjon etter gjenoppretting er konflikt: %', r;
  end if;
  r := hm_grunnlag.lagre_prosjekt('Prøvevegen', '{"a":8}', 3, 'n8');
  if (r->>'ok')::boolean then
    raise exception 'gammel versjon etter gjenoppretting er konflikt (3): %', r;
  end if;
  if (select data->>'a' from hm_grunnlag.prosjekter where navn = 'Prøvevegen' and slettet is null) <> '7' then
    raise exception 'gammel versjon etter gjenoppretting skrev likevel';
  end if;
  if (select count(*) from hm_grunnlag.prosjekter where navn = 'Prøvevegen') <> 2 then
    raise exception 'den slettede raden skulle blitt liggende';
  end if;

  r := hm_grunnlag.slett_prosjekt('Prøvevegen', 5);
  if (r->>'ok')::boolean then raise exception 'slett med gammel versjon er konflikt (2): %', r; end if;
end $$;

-- ── Tegninger ──────────────────────────────────────────────────
do $$ begin
  insert into storage.objects (bucket_id, name, owner)
  values ('hm-grunnlag-tegninger', 'kari/plan.pdf', '00000000-0000-0000-0000-00000000000b');
  if (select count(*) from storage.objects where bucket_id = 'hm-grunnlag-tegninger') <> 1 then
    raise exception 'tegninger: Kari ser ikke det hun la inn';
  end if;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('annet', 'kari/x.pdf', '00000000-0000-0000-0000-00000000000b');
    raise exception 'tegninger: andre bøtter skal ikke åpnes';
  exception when sqlstate '42501' then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
do $$ begin
  if (select count(*) from storage.objects) <> 0 then
    raise exception 'tegninger: Per ser filer';
  end if;
end $$;
reset role;
