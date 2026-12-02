# Innlogging og felles prosjektbase – design

> **Endret 2026-12-02: i navet, ikke et eget prosjekt.** Brukeren valgte å
> legge fellesbasen i adminbordets Supabase-prosjekt (navet), i skjemaet
> `hm_grunnlag`, slik brøytingen bor i `broyting`. Innloggingen er da felles
> med Hauge Maskin-appen, og det trengs ikke noe nytt prosjekt. Tabellene og
> funksjonene står i `hm_grunnlag` (navet har sin egen `public.prosjekter`),
> tegningene i bøtta `hm-grunnlag-tegninger`, og utlogging er `scope: 'local'`
> så den ikke logger ut av de andre appene. Der dokumentet under sier «eget
> Supabase-prosjekt», gjelder dette i stedet. Oppsettet står i
> `docs/FELLESBASE.md`.

## Hvorfor

I dag ligger hvert prosjekt i nettleseren på den maskinen det ble laget på
(IndexedDB, reserve i localStorage). Skal en kollega jobbe videre, må
prosjektet eksporteres til fil og sendes. Brukeren vil at folk i Hauge Maskin
skal logge inn og dele prosjektene: alt ligger i én felles, lukket database,
og hvem som slipper inn, styres fra adminbordet.

## Det brukeren har bestemt

- **Tilgangen styres fra det eksisterende adminbordet**
  (`hauge-maskin-adminbord`), ikke fra et nytt panel i HM Grunnlag.
  HM Grunnlag blir ett system til i adminbordets register.
- **Alle ser alt.** Alle med tilgang ser og kan endre alle prosjektene.
- **Varsle og velg ved samtidig endring.** Har noen andre lagret prosjektet
  etter at du åpnet det, blir du ikke skrevet over og skriver ikke over: du
  får beskjed om hvem og når, og velger mellom å hente deres versjon og å
  lagre din som kopi.
- **Last opp alt.** Første gang man logger inn på en maskin, lastes de lokale
  prosjektene opp av seg selv.
- **Byggemåte A:** appen snakker rett med Supabase (supabase-js i
  nettleseren), og tilgangsreglene i databasen (RLS) er vernet. Ingen egen
  servermellomvei for prosjektdata.

## Mål

- Innlogging med e-post og passord før appen vises, når fellesbasen er satt opp.
- Prosjektlista viser fellesbasens prosjekter. Åpne, lagre, autolagre, slette,
  importere og eksportere virker som i dag, men mot fellesbasen.
- Tegningenes PDF-er deles også (Supabase Storage).
- Appen virker uten nett i felt: lokal kopi, og det som er gjort, sendes når
  nettet er tilbake.
- Den som ikke står i brukertabellen, kommer ikke til noe data – heller ikke
  med en gyldig Supabase-konto.
- «Sist lagret av Kari kl. 10:42» synlig, så man vet hvem som har vært inne.

## Ikke-mål

- Live samarbeid (se hverandres endringer mens man jobber).
- Låsing av prosjekter.
- Deling per prosjekt, eiere, roller utover «har tilgang». En «bare lese»-rolle
  kan legges til senere.
- Eget adminpanel i HM Grunnlag.
- Felles innlogging på tvers av appene («Logg inn med Hauge Maskin»). Den er
  planlagt i adminbordet (INNLOGGINGSPORTAL.md) for fire andre apper;
  HM Grunnlag kobles på når den finnes. Designet skal ikke stå i veien for det.
- Kobling til adminbordets felles prosjektliste (prosjektnummer fra SmartDok).
  Kan komme senere.

## Anti-mål (dette ville vært et nederlag selv om det virket)

- Innmålt arbeid som forsvinner i det stille – ved samtidig lagring, ved
  opplasting eller ved synk etter en tur uten nett.
- Folk låst ute i felt fordi nettet er borte eller innloggingen har gått ut.
- Nøkler, prosjektadresser eller kundedata i repoet (det er offentlig, og push
  til main publiserer).
- Prosjektene folk har lagret lokalt i dag, forsvinner. Nøklene `massekalk.*`,
  `massekalk:prosjekt:*` og databasene `massekalk` / `massekalk-tegninger`
  byttes ikke.
- Appen slutter å virke for den som ikke har fellesbase satt opp (lokal
  utvikling, prøvene).

## Rammer

- Vanilla JS uten byggesteg, biblioteker fra CDN (som Leaflet fra unpkg),
  norsk kode og kommentarer.
- Vercel: serverless-funksjoner i `api/`, ca. 4,5 MB grense per kall – derfor
  går prosjektdata og PDF-er rett til Supabase, ikke gjennom `api/`.
- Adminbordet oppretter brukere i andre systemers Supabase-prosjekt
  (`auth.admin.createUser`, med `email_confirm: true`) og skriver rollen inn i
  systemets egen tabell via `tilgangsoppsett` (en rad i databasen, ingen kode
  per app). Det oppretter ikke tabellen; den må HM Grunnlag ha selv.
- Supabase-prosjektet opprettes av brukeren (det koster penger og trenger
  kontoen deres). Alt i dette repoet må virke og kunne prøves uten det.

## Tilnærminger

1. **A – appen rett mot Supabase (valgt).** supabase-js fra CDN tar seg av
   innlogging og fornying. En databasefunksjon lagrer og sjekker versjon i én
   transaksjon, så to lagringer ikke kan krysse hverandre. RLS stenger alt for
   den som ikke står i brukertabellen. Lite ny kode, ingen hemmelig nøkkel i
   nettleseren, store PDF-er går rett til Storage. Det som må være riktig, er
   RLS – den er det eneste vernet, derfor egne SQL-prøver.
2. **B – via egen serverkode i `api/`.** All logikk på ett sted og lett å prøve
   med `npm test`, men Vercels grense på ca. 4,5 MB per kall stenger for store
   prosjekter og PDF-er, og innloggingen må likevel gå via Supabase. Forkastet.
3. **Annen database / egen innlogging.** Adminbordet styrer bare brukere i
   Supabase. Forkastet.

## Designet

### Oppsett og «lokal modus»

- `api/konfig.js` svarer `{ supabaseUrl, anonNokkel }` fra miljøvariablene
  `HMG_SUPABASE_URL` og `HMG_SUPABASE_ANON_KEY` på Vercel. Mangler de, svarer
  den `{ fellesbase: false }`.
- Uten fellesbase kjører appen nøyaktig som i dag («lokal modus»): ingen
  innlogging, bare IndexedDB. Slik virker lokal utvikling, `npm test` og
  nettleserprøven uten et ekte Supabase-prosjekt, og koden kan pushes før
  databasen finnes.
- Prosjektadressen og anon-nøkkelen står dermed aldri i repoet. (Anon-nøkkelen
  er laget for å være offentlig, men regelen i dette repoet er ingen nøkler i
  commits.)
- supabase-js v2 lastes fra CDN med låst versjon, bare når fellesbasen er på.

### Databasen (`supabase/migrations/0001_fellesbase.sql` i dette repoet)

- `brukere (bruker_id uuid primærnøkkel references auth.users on delete
  cascade, epost text, rolle text not null default 'bruker', opprettet
  timestamptz)`. Adminbordet skriver hit, med `bruker_nokkel = 'auth_id'` i
  `tilgangsoppsett`. Da oppretter adminbordets «gi tilgang» både
  innloggingen (`sikreAuthBruker`, med midlertidig passord og bekreftet
  e-post) og raden i ett steg – med `epost` som nøkkel ville det bare skrevet
  raden, og ingen kunne logget inn (`src/lib/tilgang.ts` ca. linje 441).
  `epost` er bare til visning.
- `har_tilgang()` – `security definer`, sann når `auth.uid()` står i
  `brukere`. Fjernes raden, er tilgangen borte.
- `prosjekter (id uuid, navn text unik blant de ikke-slettede, data jsonb,
  versjon integer, endret timestamptz, endret_av text, slettet timestamptz,
  slettet_av text)`. Navnet er nøkkelen appen bruker i dag, og blir det her
  også.
- RLS: lesing når `har_tilgang()`. Ingen direkte skriving; all skriving går
  gjennom funksjoner som selv sjekker `har_tilgang()` (de er `security
  definer` og går rundt RLS, så sjekken må stå i hver av dem):
  - `lagre_prosjekt(navn, data, forventet_versjon)` – `forventet_versjon` null
    betyr «nytt prosjekt». Stemmer ikke versjonen (eller navnet finnes alt når
    det skulle være nytt), lagres ingenting, og svaret er en konflikt med
    gjeldende versjon, `endret` og `endret_av`. Ellers økes versjonen, og
    `endret_av` settes fra innloggingen – ikke fra det appen sender.
  - `slett_prosjekt(navn, forventet_versjon)` – setter `slettet`, sletter ikke
    raden (se «Mine valg»).
  - `gi_nytt_navn(...)` hvis navnebytte trenger det (byggerens valg om det løses
    som lagre-nytt + slett-gammelt).
- Storage-bøtte `tegninger`, privat. Objektnavn = tegningens id. Lese og skrive
  når `har_tilgang()`.

### Innlogging

- Når fellesbasen er på og det ikke finnes en gyldig økt: en innloggingsside
  i HM Grunnlag-stilen (e-post, passord, «Logg inn»). Ingen registrering og
  ingen «glemt passord» i appen – passord settes fra adminbordet.
- Etter innlogging: kall `har_tilgang()`. Nei → «Du har ikke tilgang til
  HM Grunnlag. Kontakt den som styrer adminbordet.» og logg ut. **Et kall som
  feiler, er ikke et nei:** vis «Prøv igjen», ikke avvisning.
- **Uten nett og med en tidligere økt** (også utløpt): appen fortsetter på den
  lokale kopien med et tydelig merke «Uten nett – jobber lokalt». Sendes når
  nettet og økten er tilbake. «Uten nett» betyr det samme som i dag: fanen som
  er åpen, eller en side nettleseren selv har i hurtiglageret. Ingen
  service worker eller nedlastbar app nå (appen har ingen i dag).
- **Flere brukere på samme maskin:** hver lokal rad merkes med hvem som
  lagret den (`felles.bruker` = bruker-id). Usendte endringer sendes bare
  under den samme brukerens innlogging – aldri under en annens, så
  `endret_av` alltid er riktig. Den andre ser fellesbasens versjon.
- Hvem som er innlogget, og «Logg ut», står i menyen. Utlogging spør først om
  det ligger noe som ikke er sendt; den lokale kopien blir liggende.
- **Tilgangen fjernet** (`har_tilgang()` svarer et klart nei, med nett):
  ligger det usendte endringer, tilbys de som eksportfil først. Deretter
  fjernes de lokale kopiene av fellesprosjektene fra maskinen, og brukeren
  logges ut. Uten nett merkes ikke dette før nettet er tilbake; det godtas.

### Lagring, lokal kopi og synk

- `Lager` beholder grensesnittet (`liste`, `hent`, `lagre`, `slett`,
  `importer`, `eksporter…`), så app.js og prøvene endres lite. Under ligger to
  lag: den lokale (dagens IndexedDB-kode, uendret nøkkel) og fellesbasen.
- Hver lokale rad får et lite felt `felles: { versjon, sendt }` ved siden av
  dagens `navn/endret/data`.
- **Lagre / autolagre:** skriv lokalt som i dag, og send så til fellesbasen med
  versjonen prosjektet ble åpnet med. Lyktes det: ny versjon lokalt, `sendt`.
  Uten nett: `sendt: false`, og merket «Ikke sendt til fellesbasen ennå».
  Sendes på nytt ved `online`, ved oppstart og med jevne mellomrom.
- **Konflikt** (versjonen stemmer ikke): ingenting skrives over. Dialog:
  «Kari lagret «Vegen» kl. 10:42 etter at du åpnet den.» med
  **Hent hennes versjon** (din blir lagt til side lokalt som
  «Vegen (din kopi)» før den byttes) og **Lagre min som kopi**
  («Vegen (2)»). Autolagringen stopper til valget er tatt; den åpner aldri
  dialogen i stedet for brukeren uten å stoppe.
- **Liste:** fellesbasens prosjekter når nettet er der, flettet med lokale
  rader som ikke er sendt. Uten nett: den lokale kopien, merket.
- **Åpne:** er fellesbasens versjon nyere enn den lokale og den lokale ikke har
  usendte endringer, hentes fellesbasens. Har begge endret seg, er det en
  konflikt som over.
- **Slette:** i fellesbasen (myk sletting) og lokalt.
- **Endret et prosjekt noen andre har slettet:** samme «varsle og velg»:
  «Kari slettet «Vegen» kl. 10:42.» med **Gjenopprett med mine endringer**
  og **Lagre min som kopi**. `lagre_prosjekt` mot en slettet rad svarer
  derfor konflikt med `slettet`/`slettet_av`, ikke stille gjenoppretting.
  Er et slettet prosjekt allerede sendt og uendret lokalt, forsvinner det fra
  lista og den lokale kopien fjernes.
- **Tegninger:** PDF-bytene lastes opp til `tegninger/<id>` når prosjektet
  sendes, og hentes ned ved åpning når de mangler lokalt. Tegningslageret
  (`massekalk-tegninger`) er fortsatt den lokale kopien.
- **Import av fil:** som i dag, og prosjektene sendes så til fellesbasen med
  løpenummer ved navnekollisjon.

### Første innlogging på en maskin: last opp alt

- Etter første vellykkede innlogging lastes alle lokale prosjekter opp av seg
  selv, med en fremdriftslinje og en oppsummering til slutt («12 lastet opp,
  3 fantes fra før, 1 lastet opp som «Vegen (2)»»).
- Likt innhold (samme `data`, sammenlignet som normalisert JSON / hash) som et
  prosjekt i fellesbasen → hoppes over. Samme navn, annet innhold → løpenummer
  som i importen.
- De lokale prosjektene blir liggende som sikkerhetskopi; ingenting slettes
  lokalt. At opplastingen er gjort, huskes per maskin i en ny
  `massekalk.*`-nøkkel (`massekalk.fellesbase.opplastet`): neste bruker på
  samme maskin laster ikke opp de samme prosjektene igjen.
- Demoprosjektet (`saFrø`) sås fortsatt bare i et tomt lokalt lager, og bare i
  lokal modus – i fellesbasen er det ikke nødvendig, og likt innhold hindrer
  dubletter.

### Adminbordet (et annet repo – gjøres der, ikke her)

- Ny rad i `systemer` for HM Grunnlag, rolle `bruker` i `system_roller`, og et
  `tilgangsoppsett` som peker på tabellen `brukere`, brukerkolonne
  `bruker_id`, `bruker_nokkel = 'auth_id'`, rollekolonne `rolle`.
- Brukere opprettes med `email_confirm: true` (regelen fra
  INNLOGGINGSPORTAL.md, så felles innlogging senere kobler til samme konto).
- Dette repoet leverer en kort oppskrift (`docs/FELLESBASE.md`): opprett
  Supabase-prosjektet, kjør migrasjonen, sett miljøvariablene på Vercel,
  registrer systemet i adminbordet, legg inn første bruker.

## Prøver

- `npm test`: synklogikken (konflikt, usendt, opplasting med likt innhold og
  løpenummer, flett av liste) som rene funksjoner mot en falsk fellesbase i
  minnet.
- SQL-prøver mot Postgres i Docker (Docker finnes på maskinen; adminbordet har
  et forbilde i `supabase/test/kjor.mjs`): uten rad i `brukere` ser man
  ingenting og får ikke skrevet; `lagre_prosjekt` avviser feil versjon;
  `endret_av` kan ikke forfalskes; myk sletting. Kjøres som eget skript (ikke
  del av `npm test`, som skal gå uten Docker).
- `Nettlesertest.kjor()`: alt som i dag i lokal modus, pluss en runde med en
  falsk fellesbase lagt inn i nettleseren: innloggingssiden, konfliktdialogen,
  «Ikke sendt»-merket, opplasting ved første innlogging.

## Mine valg (kan rettes)

- **Myk sletting** i fellesbasen: når alle kan slette alt, skal et feiltrykk
  kunne rettes (fra Supabase / senere adminbordet). Ingen gjenopprettingsknapp
  i appen i første omgang.
- **Navnet er nøkkelen**, som i dag, i stedet for en ny id i appen.
- **Ingen «glemt passord»** i appen; adminbordet setter passord.
- **Miljøvariabler i stedet for konfig i repoet**, og lokal modus når de
  mangler.
- **Bare én rolle (`bruker`)** nå.
- **Brukertabellen nøklet på innloggingens id** (`auth_id`), så adminbordet
  oppretter innlogging og tilgang i ett steg. Supabase-prosjektet må derfor
  ligge i en Supabase-konto adminbordet har token for.
- **Uten nett = som i dag** (åpen fane / nettleserens hurtiglager), ingen
  service worker.
- **Flere brukere på én maskin:** usendt arbeid sendes bare under den som
  gjorde det.
- **Fjernet tilgang:** usendt arbeid tilbys som fil, så fjernes de lokale
  kopiene.
- **Endring mot slettet prosjekt** er en konflikt med valg, ikke stille
  gjenoppretting.

## Overlatt til den som bygger

- Hvordan synkkøen og «sendt»-merket ser ut i detalj, innenfor StegUI og
  HM Grunnlag-stilen.
- Om navnebytte løses med egen funksjon eller som lagre + slett.
- Hvilket CDN og hvilken låst supabase-js-versjon.
- Hvor ofte usendte endringer prøves på nytt.
