# Fellesbase for HM Grunnlag – oppsett

Uten oppsettet under kjører appen lokalt, akkurat som før. Med oppsettet får den innlogging og en delt base, slik at flere ser de samme prosjektene.

Fellesbasen bor i **navet** – Supabase-prosjektet til adminbordet (`hauge-maskin-adminbord`) – i et eget skjema, `hm_grunnlag`, slik brøytingen bor i `broyting`. Det gir:

- **Samme innlogging som Hauge Maskin-appen.** `auth.users` er felles for appene i navet, så de fleste har konto og passord alt. Tilgang til HM Grunnlag er en rad i `hm_grunnlag.brukere`, som adminbordet legger inn.
- **Ingen kollisjon med navet.** Navet har sin egen `public.prosjekter` (prosjektlista fra SmartDok). HM Grunnlag står ikke i `public`, og tegningene ligger i en egen bøtte, `hm-grunnlag-tegninger`.
- **Utlogging bare her.** Appen logger ut med `scope: 'local'`, så du blir ikke logget ut av Hauge Maskin-appen eller adminbordet.

Bruk plassholdere som `<navet-ref>` i notater. Ekte adresser og nøkler skal aldri i repoet.

## 1. Kjør migrasjonen i navet

Åpne SQL-editoren i navet og kjør hele `supabase/migrations/0001_fellesbase.sql`. Den lager skjemaet `hm_grunnlag` med tabellene `brukere` og `prosjekter`, funksjonene `har_tilgang`, `lagre_prosjekt` og `slett_prosjekt`, og den private bøtta `hm-grunnlag-tegninger`. Den rører ikke noe annet i navet, og kan kjøres flere ganger.

## 2. Slipp skjemaet fram i API-et

Under Project Settings → Data API → «Exposed schemas»: legg til `hm_grunnlag` (ved siden av `public`, `broyting` og det som står der fra før). Uten det svarer API-et at skjemaet ikke finnes, og ingen kommer inn.

## 3. Sett opp systemet i adminbordet

Kjør `supabase/migrations/0033_hm_grunnlag.sql` fra adminbordets repo i SQL-editoren i navet. Den legger HM Grunnlag inn i `systemer` (med navets prosjekt og konto, hentet fra adminbordets egen rad, og `db_skjema = 'hm_grunnlag'`), tilgangen i `tilgangsoppsett` (`hm_grunnlag.brukere`, nøklet på auth-id) og rollen `bruker` i `system_roller`. Den stopper med en beskjed hvis steg 1 ikke er gjort.

## 4. Sett miljøvariablene på Vercel

Legg inn disse i Vercel-prosjektet til HM Grunnlag, for både Production og Preview:

- `HMG_SUPABASE_URL` = `https://<navet-ref>.supabase.co`
- `HMG_SUPABASE_ANON_KEY` = navets offentlige anon-nøkkel (publishable key) – den samme som Hauge Maskin-appen bruker

Rull ut på nytt (redeploy). `api/konfig.js` leser variablene og gir dem til appen. Mangler en av dem, går appen i lokal modus. Den hemmelige service-nøkkelen skal aldri brukes her: `api/konfig.js` nekter å sende ut en nøkkel som begynner med `sb_secret_` eller er en `service_role`-JWT, og appen går da i lokal modus (det står i serverloggen).

Nettleseren laster supabase-js 2.112.3 fra jsDelivr med SRI (integritetssjekk), så versjonen er låst.

## 5. Gi tilgang

Gi tilgang fra adminbordet (Brukere → HM Grunnlag). Har personen konto i navet fra før, logger den inn med samme e-post og passord som i Hauge Maskin-appen. Appen har ikke noe sted å bytte passord: det gjøres der det gjøres for de andre appene.

## 6. Logg inn

Åpne appen og logg inn. De lokale prosjektene lastes opp til fellesbasen ved første innlogging på maskinen (én gang per maskin, uansett hvem som logger inn).

## Hente tilbake et slettet prosjekt

Sletting i appen er en myk sletting: raden blir stående med `slettet` satt. Finn raden i SQL-editoren:

```sql
select id, navn, versjon, slettet, slettet_av
from hm_grunnlag.prosjekter
where slettet is not null
order by slettet desc;
```

Gjenopprett den – bare når navnet er ledig. Setningen under passer på det selv, og endrer ingenting (0 rader) hvis et levende prosjekt alt har navnet:

```sql
update hm_grunnlag.prosjekter p set slettet = null, slettet_av = null
where p.id = '<prosjekt-id>'
  and not exists (select 1 from hm_grunnlag.prosjekter q where q.navn = p.navn and q.slettet is null);
```

Uten `not exists`-delen stopper den unike indeksen oppdateringen når navnet er i bruk. Husk også at et navn som er laget på nytt etter sletting, fortsetter versjonsnummeret til det slettede prosjektet. Gjenopprettingen må derfor ikke gjøres etter at noen har laget prosjektet på nytt under det navnet.
