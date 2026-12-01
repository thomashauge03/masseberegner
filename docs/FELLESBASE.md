# Fellesbase for HM Grunnlag – oppsett

Uten oppsettet under kjører appen lokalt, akkurat som før. Med oppsettet får den innlogging og en delt base (Supabase), slik at flere ser de samme prosjektene.

Bruk plassholdere som `<prosjekt-ref>` i notater. Ekte adresser og nøkler skal aldri i repoet.

## 1. Opprett Supabase-prosjektet

Opprett et nytt prosjekt i en Supabase-konto som adminbordet (`hauge-maskin-adminbord`) har token for. Noter prosjektets URL (`https://<prosjekt-ref>.supabase.co`) og den offentlige anon-nøkkelen (publishable key). Den hemmelige service-nøkkelen skal ikke brukes i appen.

## 2. Kjør migrasjonen

Åpne SQL-editoren i Supabase og kjør hele `supabase/migrations/0001_fellesbase.sql`. Den lager tabellene `brukere` og `prosjekter`, funksjonene `har_tilgang`, `lagre_prosjekt` og `slett_prosjekt`, og den private lagringsbøtta `tegninger`.

## 3. Sett miljøvariablene på Vercel

Legg inn disse i Vercel-prosjektet, for både Production og Preview:

- `HMG_SUPABASE_URL` = `https://<prosjekt-ref>.supabase.co`
- `HMG_SUPABASE_ANON_KEY` = anon-nøkkelen fra steg 1

Rull ut på nytt (redeploy). `api/konfig.js` leser variablene og gir dem til appen. Mangler en av dem, går appen i lokal modus.

Nettleseren laster supabase-js 2.112.3 fra jsDelivr med SRI (integritetssjekk), så versjonen er låst.

## 4. Sett opp systemet i adminbordet

I adminbordet:

- Legg systemet `hm-grunnlag` inn i registeret (`systemer`).
- Legg til rollen `bruker` i `system_roller`, med etikett «Bruker» og som standardrolle.
- Legg til `tilgangsoppsett` for systemet:
  - tabell: `brukere`
  - brukerkolonne: `bruker_id`
  - `bruker_nokkel = 'auth_id'`
  - rollekolonne: `rolle`

## 5. Gi første person tilgang

Gi tilgang fra adminbordet. Det lager innloggingen i Supabase med et midlertidig passord og bekreftet e-post, og skriver raden i `brukere`. Personen får passordet og bytter det etter første innlogging.

## 6. Logg inn

Åpne appen og logg inn. De lokale prosjektene lastes opp til fellesbasen ved første innlogging.

## Hente tilbake et slettet prosjekt

Sletting i appen er en myk sletting: raden blir stående med `slettet` satt. Finn raden i SQL-editoren:

```sql
select id, navn, versjon, slettet, slettet_av
from prosjekter
where slettet is not null
order by slettet desc;
```

Gjenopprett den:

```sql
update prosjekter set slettet = null, slettet_av = null where id = '<prosjekt-id>';
```

Gjør dette bare når navnet er ledig, det vil si at det ikke finnes et levende prosjekt med samme navn. Ellers stopper den unike indeksen oppdateringen. Husk også at et navn som er laget på nytt etter sletting, fortsetter versjonsnummeret til det slettede prosjektet. Gjenopprettingen må derfor ikke gjøres etter at noen har laget prosjektet på nytt under det navnet.
