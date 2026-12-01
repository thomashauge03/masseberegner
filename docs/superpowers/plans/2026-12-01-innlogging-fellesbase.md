# Innlogging og felles prosjektbase – implementasjonsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HM Grunnlag får innlogging og en felles Supabase-base for prosjektene, styrt fra adminbordet, med lokal kopi for bruk uten nett og «varsle og velg» ved samtidig lagring.

**Architecture:** Appen snakker rett med Supabase (supabase-js fra CDN). All skriving går gjennom to databasefunksjoner som sjekker tilgang og versjon i én transaksjon; RLS stenger resten. I nettleseren legges et nytt lag, `Fellesprosjekter`, bak dagens `Lager`-grensesnitt: det holder en lokal kopi i en ny IndexedDB (`massekalk-felles`) og sender til basen. Uten miljøvariablene kjører appen i lokal modus, nøyaktig som i dag.

**Tech Stack:** Vanilla JS uten byggesteg, supabase-js 2.112.3 (UMD fra jsDelivr), Postgres/Supabase (RLS, `security definer`-funksjoner, Storage), Node 24 for prøvene, Postgres 17 i Docker for SQL-prøvene.

**Spec:** `docs/superpowers/specs/2026-12-01-innlogging-fellesbase-design.md`

## Global Constraints

- Alt arbeid i worktreen `C:\Users\thoma\massekalk\.claude\worktrees\fellesbase`, gren `fellesbase`. Ikke push.
- Norsk kode, norske kommentarer, ingen byggesteg, ingen npm-avhengigheter.
- Ingen nøkler, Supabase-adresser eller kundedata i commits. Prøvedata er oppdiktet (`ola@hm.no`, «Prøvevegen»).
- Nøklene `massekalk.*`, `massekalk:prosjekt:*` og databasene `massekalk` / `massekalk-tegninger` endres ikke. Nye nøkler begynner med `massekalk.fellesbase.`; ny database heter `massekalk-felles`.
- Uten `HMG_SUPABASE_URL` og `HMG_SUPABASE_ANON_KEY` er appen i lokal modus og oppfører seg som i dag; alle eksisterende prøver i `Nettlesertest.kjor()` skal være grønne uendret.
- `index.html`, `ror.js` og `ui-ror.js` kan endres av en annen økt: i `index.html` legges bare `<script>`-linjer til; alt annet DOM lages fra JS.
- Ingen endring stille skriver over innmålt arbeid: konflikt gir alltid et valg.
- Et kall som feiler (nett, tidsavbrudd), er aldri et «nei» til tilgang.

## Review Focus

1. **Autolagring under konflikt** – autolagringen fyrer hvert 2. sekund; mens en konfliktdialog står oppe, skal den ikke sende igjen eller åpne en ny dialog. (Task 6: `autolagre stopper mens konflikten er åpen`.)
2. **Navnebytte på et sendt prosjekt** – `prosjektnavn` endres på et prosjekt som finnes i basen; det gamle navnet skal ikke bli liggende som et levende prosjekt ved siden av, og et navn som er i bruk, skal fortsatt spørres om. (Task 4: `navnebytte sletter det gamle navnet i basen`.)
3. **Uten nett ved oppstart med tidligere innlogging** – `/api/konfig` og CDN svarer ikke; appen skal åpne på den lokale kopien, ikke vise innloggingssiden. (Task 5: `uten nett og sist bruker kjent åpner lokalt`.)
4. **Tegning lagt til et prosjekt som alt er sendt** – PDF-en skal komme med ved neste sending, og en tegning som alt ligger i bøtta, skal ikke stoppe sendingen. (Task 4: `tegning som finnes fra før er ikke en feil`.)
5. **Import av en samlefil i felles modus** – prosjektene skal sendes og få løpenummer mot navn i basen, ikke bare mot den lokale kopien. (Task 4: `import får løpenummer mot basens navn`.)

---

## Filkart

| Fil | Ansvar |
|---|---|
| `supabase/migrations/0001_fellesbase.sql` | tabellene `brukere`, `prosjekter`, `har_tilgang()`, `lagre_prosjekt`, `slett_prosjekt`, RLS, bøtta `tegninger` |
| `supabase/test/stub.sql`, `supabase/test/fellesbase.test.sql`, `supabase/test/kjor.js` | SQL-prøvene mot Postgres i Docker (`npm run test:sql`) |
| `api/konfig.js` (+ rute i `server.js`) | svarer konfig fra miljøet, eller `{fellesbase:false}` |
| `public/js/fellessynk.js` | rene hjelpere: innholdsnøkkel, ledig navn, opplastingsplan, flett av liste, tolking av feil |
| `public/js/fellesprosjekter.js` | `lagFellesprosjekter(...)` (Lager-grensesnittet mot buffer + base) og `Fellesbuffer` (IndexedDB `massekalk-felles`) |
| `public/js/fellesbase.js` | tynn adapter rundt supabase-js: konfig, innlogging, tilgang, RPC, Storage |
| `public/js/lager.js` | ruter til `Lager.felles` når den er satt; dagens kode uendret ellers |
| `public/js/ui-innlogging.js` | innloggingssiden, brukerknappen, konfliktdialogen, «ikke sendt»-merket, første opplasting, fjernet tilgang |
| `public/js/app.js` | oppstart venter på innlogging; `lagre`/`autolagre`/`apneDialog` viser konflikt og «sendt av» |
| `public/css/app.css` | stil for innloggingssiden, brukerknappen og merkene |
| `public/js/nettlesertest.js` | `FalskFellesbase` og prøvene `fellesLokalModus`, `fellesInnlogging`, `fellesKonflikt`, `fellesOpplasting` |
| `test/konfigprove.js`, `test/fellessynkprove.js`, `test/fellesprosjekterprove.js` | Node-prøvene, lagt til i `npm test` |
| `docs/FELLESBASE.md` | oppsettet: Supabase-prosjekt, migrasjon, miljøvariabler, adminbordet |

### Felles datatyper (brukes av flere oppgaver)

```js
// Rad i basen slik lista gir den (uten data):
// { navn, versjon, endret, endret_av, innholdsnokkel }
// Svar fra lagre/slett:
// { ok: true, versjon, endret, endret_av }
// { ok: false, konflikt: { versjon|null, endret|null, endret_av|null, slettet|null, slettet_av|null } }
// Rad i Fellesbuffer:
// { nokkel: bruker + '\u0000' + navn, bruker, navn, endret, data,
//   versjon: number|null,      // basens versjon endringene bygger på
//   sendt: boolean,
//   konflikt: object|null,      // siste konfliktsvar, til den er løst
//   gammeltNavn: string|null }  // navnet i basen før et navnebytte som ikke er sendt
```

---

### Task 1: Databasen og SQL-prøvene

**Files:**
- Create: `supabase/migrations/0001_fellesbase.sql`
- Create: `supabase/test/stub.sql`, `supabase/test/fellesbase.test.sql`, `supabase/test/kjor.js`
- Modify: `package.json` (nytt skript `test:sql`)

**Interfaces:**
- Produces (SQL, kalles fra Task 5):
  - `public.har_tilgang() returns boolean` – `exists (select 1 from brukere where bruker_id = auth.uid())`.
  - `public.lagre_prosjekt(p_navn text, p_data jsonb, p_forventet_versjon integer, p_innholdsnokkel text) returns jsonb`
  - `public.slett_prosjekt(p_navn text, p_forventet_versjon integer) returns jsonb`
  - Tabell `public.prosjekter (id uuid pk default gen_random_uuid(), navn text not null check (length(btrim(navn)) between 1 and 200), data jsonb not null, versjon integer not null default 1, innholdsnokkel text, endret timestamptz not null default now(), endret_av text, slettet timestamptz, slettet_av text)` med `create unique index prosjekter_levende_navn on prosjekter (navn) where slettet is null`.
  - Tabell `public.brukere (bruker_id uuid primary key references auth.users on delete cascade, epost text, rolle text not null default 'bruker', opprettet timestamptz not null default now())`.
  - Bøtte `tegninger` (privat), policyer på `storage.objects` for select/insert når `bucket_id = 'tegninger' and har_tilgang()`.

- [ ] **Step 1: Skriv stubben og prøvene**

`supabase/test/stub.sql`: kopier formen fra adminbordets `supabase/test/auth-stub.sql` (rollene `anon`, `authenticated`, `service_role`; `auth.users (id, email)`; `auth.uid()`, `auth.jwt()` fra `request.jwt.claim.sub` / `request.jwt.claims`; default privileges som Supabase), og legg til `storage.buckets (id text pk, name text, public boolean)` og `storage.objects (id uuid pk default gen_random_uuid(), bucket_id text, name text, owner uuid)` med RLS slått på.

`supabase/test/fellesbase.test.sql` (hver påstand som `do $$ begin ... if not <sant> then raise exception '<navn>'; end if; end $$;`, kjørt som `set role authenticated` med `set_config('request.jwt.claim.sub', …)`):
- `uten rad i brukere ser man ingen prosjekter` – Per (i `auth.users`, ikke i `brukere`) får 0 rader fra `select * from prosjekter` etter at Ola har lagret ett.
- `uten rad i brukere avvises lagre_prosjekt` – kallet kaster med `sqlstate '42501'`.
- `anon får ikke kalle funksjonene` – `set role anon`, kallet kaster `42501`.
- `nytt prosjekt får versjon 1` – Ola: `lagre_prosjekt('Prøvevegen', '{"a":1}', null, 'n1')` → `ok = true`, `versjon = 1`, `endret_av = 'ola@hm.no'`.
- `riktig versjon gir versjon 2` – `lagre_prosjekt('Prøvevegen', '{"a":2}', 1, 'n2')` → `versjon = 2`.
- `gammel versjon er konflikt og skriver ingenting` – Kari: `lagre_prosjekt('Prøvevegen', '{"a":3}', 1, 'n3')` → `ok = false`, `konflikt->>'versjon' = '2'`, `konflikt->>'endret_av' = 'ola@hm.no'`; `data->>'a'` er fortsatt `2`.
- `nytt med et navn i bruk er konflikt` – `lagre_prosjekt('Prøvevegen', …, null, …)` → `ok = false`, `konflikt->>'versjon' = '2'`.
- `endret_av kan ikke forfalskes` – data med `"endret_av":"kari"` lagret av Ola gir kolonnen `endret_av = 'ola@hm.no'`.
- `direkte insert, update og delete er stengt` – alle tre kaster `42501` for `authenticated`.
- `slett er myk og frigjør navnet` – `slett_prosjekt('Prøvevegen', 2)` → `ok = true`; raden finnes med `slettet is not null`, `slettet_av = 'ola@hm.no'`; `select` med `slettet is null` gir 0.
- `lagre mot slettet er konflikt med slettet_av` – `lagre_prosjekt('Prøvevegen', …, 2, …)` → `ok = false`, `konflikt->>'slettet_av' = 'ola@hm.no'`.
- `nytt med slettet navn gjenoppretter som nytt` – `lagre_prosjekt('Prøvevegen', …, null, …)` → `ok = true`, `versjon = 1`.
- `slett med gammel versjon er konflikt` – `slett_prosjekt` med feil versjon → `ok = false`.
- `tegninger: bare med tilgang` – insert i `storage.objects (bucket_id 'tegninger')` lykkes for Ola og kaster for Per.

- [ ] **Step 2: Skriv `supabase/test/kjor.js`**

CommonJS-versjon av adminbordets `supabase/test/kjor.mjs`: start `postgres:17` i Docker med navn `hmg-sqltest-<pid>`, vent på «PostgreSQL init process complete» + `pg_isready`, kjør `stub.sql`, så migrasjonene sortert, så `*.test.sql`, skriv `ok  <fil>`, stopp beholderen i `finally` og på SIGINT/SIGTERM/SIGHUP/SIGBREAK. Legg `"test:sql": "node supabase/test/kjor.js"` i `package.json` (ikke i `test`).

- [ ] **Step 3: Kjør for å se at den feiler**

Run: `npm run test:sql`
Expected: feiler fordi `supabase/migrations/0001_fellesbase.sql` mangler eller funksjonene ikke finnes.

- [ ] **Step 4: Skriv migrasjonen**

Alt i én fil, i denne rekkefølgen: tabellene; `alter table … enable row level security`; `revoke all on brukere, prosjekter from anon, authenticated`; `grant select on prosjekter to authenticated`; policy `"tilgang leser prosjekter" for select to authenticated using (har_tilgang())`; policy `"egen rad i brukere" for select to authenticated using (bruker_id = auth.uid())` med `grant select on brukere to authenticated`; funksjonene `security definer set search_path = public`, `revoke all … from public, anon`, `grant execute … to authenticated`. Hver funksjon begynner med `if not public.har_tilgang() then raise exception 'Krever tilgang' using errcode = '42501'; end if;`. `endret_av`/`slettet_av` hentes fra `brukere.epost` for `auth.uid()` (faller tilbake til `auth.jwt()->>'email'`). Levende rad leses `for update`. Konfliktreglene:

```
lagre_prosjekt:
  levende := rad med navn og slettet is null (for update)
  hvis p_forventet_versjon is null:
     levende finnes  → konflikt(levende)
     ellers           → insert, versjon 1
  ellers:
     levende finnes og versjon = p_forventet → update data, versjon+1, endret=now(), endret_av, innholdsnokkel
     levende finnes og versjon ≠            → konflikt(levende)
     ingen levende: siste slettede med navnet finnes → konflikt(slettet: slettet, slettet_av, versjon)
                    ellers                            → konflikt(alle felt null)
slett_prosjekt: samme oppslag; riktig versjon → slettet=now(), slettet_av; ellers konflikt.
```

Bøtta: `insert into storage.buckets (id, name, public) values ('tegninger','tegninger',false) on conflict do nothing;` og policyene `"tilgang leser tegninger"` (select) og `"tilgang legger inn tegninger"` (insert) på `storage.objects`.

- [ ] **Step 5: Kjør til grønt**

Run: `npm run test:sql`
Expected: `ok  fellesbase.test.sql`, kode 0.

- [ ] **Step 6: Commit**

```bash
git add supabase package.json
git commit -m "Fellesbase: tabeller, tilgang og versjonssjekk i databasen, med SQL-prøver"
```

---

### Task 2: `api/konfig`

**Files:**
- Create: `api/konfig.js`, `test/konfigprove.js`
- Modify: `server.js` (rute `'/api/konfig'`), `package.json` (`test` får `&& node test/konfigprove.js`)

**Interfaces:**
- Produces: `GET /api/konfig` → `200 {fellesbase:true, supabaseUrl, anonNokkel}` når både `HMG_SUPABASE_URL` og `HMG_SUPABASE_ANON_KEY` er satt og URL-en begynner med `https://`; ellers `200 {fellesbase:false}`. Alltid `Cache-Control: no-store`. `module.exports.lagHandler(env)` for prøven.

- [ ] **Step 1: Skriv prøven** – `test/konfigprove.js` i stilen til `test/makinprove.js` (`paastand`, falsk `res` som tar opp `writeHead`/`end`):
  - `uten miljø: fellesbase false` – `lagHandler({})` svarer `{fellesbase:false}`.
  - `med miljø: url og nøkkel` – `lagHandler({HMG_SUPABASE_URL:'https://oppdiktet.supabase.co', HMG_SUPABASE_ANON_KEY:'oppdiktet-anon'})` svarer `fellesbase:true` og de to verdiene.
  - `bare den ene: fellesbase false`.
  - `http-adresse avvises` – `HMG_SUPABASE_URL:'http://…'` gir `fellesbase:false`.
  - `ingen mellomlagring` – `Cache-Control` er `no-store` i alle svarene.
- [ ] **Step 2: Kjør og se feil** – `node test/konfigprove.js` → feiler (`Cannot find module '../api/konfig.js'`).
- [ ] **Step 3: Skriv `api/konfig.js`** (`module.exports = lagHandler(process.env)`, `module.exports.lagHandler = lagHandler`) og legg ruten i `server.js`s `RUTER`.
- [ ] **Step 4: Kjør til grønt** – `node test/konfigprove.js` → bare `ok`, kode 0.
- [ ] **Step 5: Commit** – `git add api/konfig.js server.js test/konfigprove.js package.json && git commit -m "Fellesbase: api/konfig gir oppsettet fra miljøet, lokal modus uten"`

---

### Task 3: Rene hjelpere (`fellessynk.js`)

**Files:**
- Create: `public/js/fellessynk.js`, `test/fellessynkprove.js`
- Modify: `package.json` (`test` får `&& node test/fellessynkprove.js`)

**Interfaces:**
- Produces `Fellessynk` (global i nettleseren, `module.exports` i Node):
  - `async innholdsnokkel(data: object): string` – SHA-256 (hex, `globalThis.crypto.subtle`) av kanonisk JSON (nøkler sortert rekursivt) av `data` **uten** feltene `navn` og `_tegningsfiler`.
  - `ledigNavn(grunn: string, finnes: (navn) => boolean): string` – `grunn` om ledig, ellers `grunn (2)`, `grunn (3)` … (grunnen trimmes, som `Lager.importer`).
  - `planleggOpplasting(lokale: {navn, nokkel}[], fjern: {navn, innholdsnokkel}[]): {navn, handling: 'hopp'|'ny'|'kopi', nyttNavn}[]` – lik nøkkel på et hvilket som helst navn i basen → `hopp`; navnet ledig → `ny` med `nyttNavn = navn`; ellers `kopi` med `ledigNavn` mot basens navn **og** navnene planen alt har delt ut.
  - `flettListe(fjern: radIBasen[], buffer: bufferrad[], bruker: string): {navn, endret, endretAv, ikkeSendt: boolean, konflikt: boolean, storrelse}[]` – basens rader + denne brukerens usendte bufferrader (usendt vinner på samme navn); andre brukeres rader tas ikke med; sortert nyest først som `Lager.liste`.
  - `tolkFeil(e): 'nett'|'tilgang'|'innlogging'|'annet'` – `TypeError`/`fetch`-feil, `AbortError` og status 0/5xx → `nett`; `42501` eller «Krever tilgang» → `tilgang`; status 401 / `invalid JWT` / `refresh_token` → `innlogging`.

- [ ] **Step 1: Skriv prøven** – `test/fellessynkprove.js`:
  - `samme innhold, ulik nøkkelrekkefølge gir samme nøkkel` – `{a:1,b:{c:2,d:3}}` og `{b:{d:3,c:2},a:1}`.
  - `navnet teller ikke` – `{navn:'A',x:1}` og `{navn:'B',x:1}` gir samme nøkkel.
  - `ulikt innhold gir ulik nøkkel`.
  - `ledigNavn gir (2) og så (3)` – med `Vegen` og `Vegen (2)` i bruk → `Vegen (3)`; `' Vegen '` → `Vegen (3)`.
  - `opplasting: likt innhold hoppes over` – lokal `{navn:'Demo', nokkel:'k1'}` mot basen `{navn:'Ydestad demo', innholdsnokkel:'k1'}` → `hopp`.
  - `opplasting: samme navn, annet innhold blir (2)`.
  - `opplasting: to lokale med samme kollisjon får (2) og (3)`.
  - `flett: usendt rad vinner over basens` og merkes `ikkeSendt: true`.
  - `flett: en annen brukers usendte rad vises ikke`.
  - `tolkFeil: TypeError er nett`, `42501 er tilgang`, `401 er innlogging`, `500 er nett`.
- [ ] **Step 2: Kjør og se feil** – `node test/fellessynkprove.js` → `Cannot find module`.
- [ ] **Step 3: Skriv `public/js/fellessynk.js`** (avslutt med `if (typeof module !== 'undefined') module.exports = Fellessynk;` som `tegningslager.js`).
- [ ] **Step 4: Kjør til grønt.**
- [ ] **Step 5: Commit** – `git commit -m "Fellesbase: hjelpere for innholdsnøkkel, ledig navn, opplasting og flett"`

---

### Task 4: `Fellesprosjekter` – Lager-grensesnittet mot buffer og base

**Files:**
- Create: `public/js/fellesprosjekter.js`, `test/fellesprosjekterprove.js`
- Modify: `package.json` (`test` får `&& node test/fellesprosjekterprove.js`)

**Interfaces:**
- Consumes: `Fellessynk` (Task 3); basegrensesnittet under (Task 5 lager den ekte, prøvene en falsk).
- Basegrensesnitt (`base`):
  `liste(): Promise<radIBasen[]>`, `hent(navn): Promise<{data, versjon, endret, endret_av}|null>`, `lagre(navn, data, forventetVersjon, innholdsnokkel): Promise<lagresvar>`, `slett(navn, forventetVersjon): Promise<lagresvar>`, `lastOppTegning(id, bytes): Promise<void>` (finnes-fra-før er ikke en feil), `hentTegning(id): Promise<Uint8Array|null>`. Nettfeil kastes som de er; `Fellessynk.tolkFeil` skiller dem.
- Buffergrensesnitt (`buffer`): `alle(): Promise<bufferrad[]>`, `hent(nokkel)`, `put(rad)`, `slett(nokkel)`. `Fellesbuffer` (IndexedDB `massekalk-felles`, versjon 1, butikk `prosjekter`, `keyPath: 'nokkel'`) implementerer det; prøven bruker et `Map`.
- Produces: `lagFellesprosjekter({ base, buffer, bruker: {id, epost}, tegningslager }): Fellesprosjekter` med
  - Lager-grensesnittet: `liste()`, `hent(navn)` (gir `data`), `lagre(navn, data, { gammeltNavn } = {})` → `{navn, endret, data, ikkeSendt?: true, konflikt?: konfliktobjekt}`, `slett(navn)`.
  - `synk(): Promise<{sendt: number, igjen: number, konflikter: string[]}>` – sender denne brukerens usendte rader uten åpen konflikt.
  - `ikkeSendt(): Promise<number>` – denne brukerens usendte.
  - `hentFraBasen(navn): Promise<data|null>` – henter basens versjon, legger den i bufferet som sendt og nullstiller konflikten.
  - `lagreSomNy(navn, data): Promise<lagresvar & {navn}>` – lagrer under `Fellessynk.ledigNavn(navn, …)` mot basen + buffer, `forventetVersjon = null`.
  - `glemKonflikt(navn)`.
  - `fjernLokaleKopier(): Promise<void>` – sletter alle bufferrader for denne brukeren.
  - `lastOppAlle(lokale: {navn, data}[], framdrift?: (i, n) => void): Promise<{lastetOpp: string[], fantes: string[], kopier: {fra, til}[], feil: string[]}>`.
  - `Fellesbuffer` som egen global.

Regler (fra spec):
- `lagre`: skriv bufferraden (`sendt:false`, `versjon` uendret = basen den bygger på, `gammeltNavn` hvis navnet er byttet) **før** basen kalles; så `base.lagre(navn, data, rad.versjon, nøkkel)`. `ok` → `versjon`, `sendt:true`, og er `gammeltNavn` satt: `base.slett(gammeltNavn, gammelVersjon)` og fjern den gamle bufferraden. `konflikt` → lagre `konflikt` på raden, svar med `konflikt`. Nettfeil → svar `ikkeSendt:true`. `tilgang`/`innlogging` kastes videre.
- `hent(navn)`: bufferrad med `sendt:false` → den. Ellers prøv basen: nyere `versjon` enn bufferet → legg i bufferet og gi den; nettfeil → bufferet; ingen av delene → `null`. Etter vellykket henting: for hver `data.tegninger[].id` som `tegningslager.hent(id)` gir `null` for → `base.hentTegning(id)` → `tegningslager.lagre`.
- Før `base.lagre`: for hver tegning-id i `data.tegninger` som ikke er lastet opp i denne økta → `tegningslager.hent(id)` → `base.lastOppTegning(id, bytes)`; nettfeil gjør raden usendt.
- `slett(navn)`: `base.slett(navn, rad.versjon)` og fjern bufferraden; nettfeil → kast (sletting uten nett er ikke støttet; meldingen sier det).
- `liste()`: `Fellessynk.flettListe(await base.liste(), await buffer.alle(), bruker.id)`; nettfeil → flett med tom basliste og bare bufferet. Bufferrader som er `sendt:true` og ikke lenger finnes i basens liste, slettes fra bufferet (prosjektet er slettet av en annen).

- [ ] **Step 1: Skriv prøven** – `test/fellesprosjekterprove.js` med en `FalskBase` i minnet som etterligner SQL-reglene fra Task 1 (versjon, konflikt, myk sletting, `endret_av = bruker.epost`) og kan settes til `nede = true` (kaster `TypeError('Failed to fetch')`), et `Map`-buffer og et `Map`-tegningslager:
  - `lagre nytt gir versjon 1 og sendt`.
  - `uten nett: lagret i bufferet, ikkeSendt` – og `ikkeSendt()` er 1.
  - `synk sender når nettet er tilbake` – `synk()` → `sendt: 1`, basen har versjon 1.
  - `konflikt skriver ikke over` – Kari lagrer versjon 2 i basen mens Ola sitt buffer bygger på 1; Olas `lagre` → `konflikt.endret_av === 'kari@hm.no'`, basens data er Karis.
  - `synk hopper over rader med åpen konflikt`.
  - `hentFraBasen løser konflikten` – bufferet har Karis data, `sendt: true`, `konflikt: null`.
  - `lagreSomNy gir (2)` når navnet finnes.
  - `lagre mot slettet prosjekt gir konflikt med slettet_av`.
  - `navnebytte sletter det gamle navnet i basen` – lagre `Vegen` sendt, så `lagre('Vegen 2', data, {gammeltNavn:'Vegen'})` → basen har bare `Vegen 2` levende, bufferet har ikke `Vegen`.
  - `en annen brukers usendte rad sendes ikke` – buffer med rad for `kari` usendt; `synk()` som Ola → `sendt: 0`, basen urørt.
  - `liste uten nett viser bufferet`.
  - `slettet av en annen forsvinner fra lista og bufferet`.
  - `hent laster ned tegning som mangler lokalt`.
  - `tegning som finnes fra før er ikke en feil` – `lastOppTegning` i falsk base kaster `{statusCode:'409'}` første gang for en kjent id; lagringen er likevel `sendt`.
  - `import får løpenummer mot basens navn` – `lastOppAlle` med `{navn:'Vegen'}` når basen har en annen `Vegen` → `kopier: [{fra:'Vegen', til:'Vegen (2)'}]`.
  - `lastOppAlle hopper over likt innhold` og `framdrift` kalles `n` ganger.
  - `tilgang fjernet kastes, ikke ikkeSendt` – base kaster `{code:'42501'}` → `lagre` avviser.
- [ ] **Step 2: Kjør og se feil.**
- [ ] **Step 3: Skriv `public/js/fellesprosjekter.js`** (`lagFellesprosjekter` + `Fellesbuffer`; Node-eksport `{ lagFellesprosjekter }`). `Fellesbuffer` bruker samme mønster som `Tegningslager._kjor` (åpne, transaksjon, lukk) og en tidsgrense på 8000 ms som `Lager.TIDSGRENSE`.
- [ ] **Step 4: Kjør til grønt.**
- [ ] **Step 5: Commit** – `git commit -m "Fellesbase: Fellesprosjekter – lokal kopi, sending, konflikt og opplasting"`

---

### Task 5: Supabase-adapteren og `Lager`-rutingen

**Files:**
- Create: `public/js/fellesbase.js`
- Modify: `public/js/lager.js` (ruting), `public/index.html` (tre `<script>`-linjer etter `js/lager.js`: `fellessynk.js`, `fellesprosjekter.js`, `fellesbase.js`)
- Test: `public/js/nettlesertest.js` (ny prøve `fellesLokalModus`, lagt i `proever`-lista etter `'lagring'`)

**Interfaces:**
- Consumes: `/api/konfig` (Task 2), SQL-funksjonene (Task 1), basegrensesnittet (Task 4).
- Produces `Fellesbase`:
  - `CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.3/dist/umd/supabase.js'` med `integrity` (SRI sha384, regnet ut fra fila på CDN-en ved bygging) og `crossorigin="anonymous"`; lastes dynamisk bare når konfig sier `fellesbase:true`.
  - `async start(): Promise<'lokal'|'utlogget'|'innlogget'|'uten-nett'>` – henter `/api/konfig` (lagrer svaret i `localStorage['massekalk.fellesbase.konfig']`; feiler hentingen, brukes den lagrede); `fellesbase:false` → `'lokal'`. Laster biblioteket; feiler det og `massekalk.fellesbase.sistebruker` finnes → `'uten-nett'`. `getSession()` med økt → `'innlogget'`; uten økt, men sist bruker kjent og nettet nede → `'uten-nett'`; ellers `'utlogget'`.
  - `async loggInn(epost, passord): Promise<void>` – `signInWithPassword`; lagrer `{id, epost}` i `massekalk.fellesbase.sistebruker`. Kaster med norsk melding («Feil e-post eller passord», «Fikk ikke kontakt – sjekk nettet»).
  - `async loggUt()`, `bruker(): {id, epost}|null` (fra økta, ellers sist bruker).
  - `async harTilgang(): Promise<boolean>` – `rpc('har_tilgang')`; et svar `false` er nei; en feil kastes (er aldri nei).
  - Basegrensesnittet fra Task 4: `liste` (`from('prosjekter').select('navn,versjon,endret,endret_av,innholdsnokkel').is('slettet', null)`), `hent`, `lagre` / `slett` (`rpc('lagre_prosjekt' | 'slett_prosjekt')`), `lastOppTegning` (`storage.from('tegninger').upload(id, bytes, {contentType:'application/pdf', upsert:false})`, 409/«Duplicate» = ok), `hentTegning`.
- `Lager`: nytt felt `felles: null`. `liste`, `hent`, `lagre`, `slett` blir `return this.felles ? this.felles.X(...) : this._X(...)`, der `_liste`, `_hent`, `_lagre`, `_slett` er dagens kropper uendret. `saFrø()` returnerer `this.liste()` uten å så når `this.felles` er satt. `eksporter`, `eksporterAlle`, `importer` er uendret (de går gjennom `this.hent/lagre/liste`).

- [ ] **Step 1: Skriv nettleserprøven `fellesLokalModus`**:
  - `uten konfig er Lager.felles null` etter oppstart (lokal server uten miljø).
  - `Fellesbase.start() svarer lokal`.
  - `ingen innloggingsside i lokal modus` – `document.getElementById('innlogging')` er `null` eller skjult.
  - `Lager._hent og Lager.hent gir det samme i lokal modus` for et lagret prøveprosjekt.
- [ ] **Step 2: Kjør den og se feil** – med serveren fra worktreen (se minnet nettlesertest-oppskrift, egen port) og `Nettlesertest.kjor(['fellesLokalModus'])` → feiler (`Fellesbase is not defined`).
- [ ] **Step 3: Skriv `fellesbase.js`, rutingen i `lager.js` og script-linjene.** Regn ut SRI med `curl -s <CDN> | openssl dgst -sha384 -binary | openssl base64 -A`.
- [ ] **Step 4: Kjør `Nettlesertest.kjor(['fellesLokalModus','lagring','autolagring','overskriving','tegningLager'])` og `npm test`** – alt grønt.
- [ ] **Step 5: Commit** – `git commit -m "Fellesbase: Supabase-adapter og Lager som ruter til fellesbasen når den er på"`

---

### Task 6: Innlogging, konflikt og merker i appen

**Files:**
- Create: `public/js/ui-innlogging.js`
- Modify: `public/js/app.js` (`start` før `Lager.saFrø()`; `lagre`, `autolagre`, `apneDialog`, `apne`), `public/css/app.css`, `public/index.html` (én `<script>`-linje for `ui-innlogging.js` før `app.js`)
- Test: `public/js/nettlesertest.js` – `FalskFellesbase` og prøvene `fellesInnlogging`, `fellesKonflikt`, `fellesOpplasting`

**Interfaces:**
- Consumes: `Fellesbase` (Task 5), `lagFellesprosjekter`, `Fellesbuffer` (Task 4).
- Produces `Innlogging`:
  - `async start(app, fellesbase = Fellesbase): Promise<void>` – `'lokal'` → ingenting. `'utlogget'` → vis innloggingssiden og vent til innlogget. Så `harTilgang()`: `false` → `fjernetTilgang()`; feil → behold sist kjente og vis «Fikk ikke sjekket tilgangen – prøver igjen» (prøv på nytt ved `online` og hvert 60. sekund). Sett `Lager.felles = lagFellesprosjekter({base: fellesbase, buffer: Fellesbuffer, bruker, tegningslager: Tegningslager})`. Første gang for denne brukeren på maskinen (`massekalk.fellesbase.opplastet.<brukerId>` mangler): `lastOppAlle` med alle prosjektene fra `Lager._liste()`/`Lager._hent()`, med fremdrift og oppsummeringen fra spec («12 lastet opp, 3 fantes fra før, 1 lastet opp som «Vegen (2)»»); nøkkelen settes bare når ingen feilet. Start synk ved `online` og hvert 60. sekund; lag brukerknappen.
  - `visInnlogging(): Promise<void>` – side `#innlogging` laget i JS over alt annet: HM-merke, «Logg inn i HM Grunnlag», e-post, passord, «Logg inn», feltet for feilmelding. Ingen registrering, ingen «glemt passord»; teksten under: «Passord og tilgang får du fra den som styrer adminbordet.»
  - `async konflikt(navn, konflikt): Promise<'hent'|'kopi'|'gjenopprett'|null>` – dialog i samme form som `App.bekreft`: endret → «{endret_av} lagret «{navn}» kl. {hh:mm} etter at du åpnet det.» med **Hent deres versjon** / **Lagre min som kopi**; slettet → «{slettet_av} slettet «{navn}» kl. {hh:mm}.» med **Gjenopprett med mine endringer** / **Lagre min som kopi**. Lukket → `null`.
  - `async fjernetTilgang()` – har brukeren usendte rader: «Du har ikke lenger tilgang til HM Grunnlag. Du har endringer som ikke er sendt – last dem ned som fil først.» → `Lager.lastNed` av en samlefil i samme form som `eksporterAlle`; så `fjernLokaleKopier()`, `loggUt()`, vis innloggingssiden med «Du har ikke tilgang til HM Grunnlag. Kontakt den som styrer adminbordet.»
  - `oppdaterMerke()` – `#knappLagre` får klassen `ikke-sendt` og tittelen «Lagret på maskinen – ikke sendt til fellesbasen ennå» når `ikkeSendt() > 0`; ved `'uten-nett'` står «Uten nett – jobber lokalt» i brukerknappen.
  - Brukerknapp `#knappBruker` lagt inn etter `#knappPdf` fra JS: viser e-posten; panel med «Innlogget som …», antall ikke sendt, «Logg ut» (spør først hvis noe ikke er sendt; den lokale kopien blir liggende).
- `App`-endringer:
  - `lagre()` / `autolagre()`: er `rad.konflikt` satt → `await this.losKonflikt(navn, rad.konflikt)`. `rad.ikkeSendt` → status «Lagret «X» på maskinen – sendes til fellesbasen når nettet er tilbake».
  - `losKonflikt(navn, k)`: setter `this._konfliktApen = navn` mens dialogen står; `'hent'` → `Lager.felles.lagreSomNy(navn + ' (din kopi)', this.P)`, så `hentFraBasen(navn)` og åpne den uten ulagret-spørsmålet; `'kopi'` → `lagreSomNy(navn, this.P)`, sett `P.navn`, `_aapnetSom`, `_lagretSom` til kopien; `'gjenopprett'` → `glemKonflikt(navn)` og `lagreSomNy(navn, this.P)` (navnet er ledig etter myk sletting); `null` → status «Ikke lagret – «X» er endret av en annen. Trykk Lagre for å velge.» Til slutt `_konfliktApen = null`.
  - `autolagre()` returnerer tidlig når `this._konfliktApen` er satt.
  - Kaster `Lager.lagre`/`liste`/`hent` en feil som `Fellessynk.tolkFeil` kaller `'tilgang'` → `Innlogging.fjernetTilgang()`; `'innlogging'` (økta utløpt med nett) → innloggingssiden igjen, prosjektet blir stående og lagres når man er inne. (Prøver: `tilgang fjernet midt i økta`, `utløpt økt viser innloggingen og beholder prosjektet` i `fellesInnlogging`.)
  - `autolagre()`/`lagre()` sender `{gammeltNavn: this._aapnetSom}` når navnet er byttet.
  - `apneDialog()`: under hvert navn i felles modus «{endret} · {endretAv}», og «Ikke sendt» som merke; notisen nederst blir «Prosjektene ligger i fellesbasen. Alle med tilgang ser dem.» i felles modus.
  - `start()`: `await Innlogging.start(this)` før `Lager.saFrø()`.

- [ ] **Step 1: Skriv `FalskFellesbase` og prøvene** i `nettlesertest.js`. `FalskFellesbase` har samme regler som `FalskBase` i Task 4 (kopier, ikke del – prøvefilene er separate), pluss `start()`, `loggInn`, `loggUt`, `bruker`, `harTilgang` styrt av felter (`tilgang = true|false|'feil'`, `nede`). Hver prøve setter `Lager.felles`, `Fellesbuffer` (bytt til `Map`-buffer) og `localStorage`-nøklene tilbake slik de var, og fjerner `#innlogging`/`#knappBruker` etterpå.
  - `fellesInnlogging`:
    - `utlogget viser innloggingssiden` med e-post- og passordfelt.
    - `feil passord gir melding og står` – teksten «Feil e-post eller passord».
    - `riktig passord lukker siden og setter Lager.felles`.
    - `uten tilgang: tydelig beskjed, ingen prosjekter` – `tilgang = false`.
    - `et tilgangskall som feiler er ikke et nei` – `tilgang = 'feil'` → siden lukkes ikke med avvisning; `Lager.felles` er satt fra sist kjente.
    - `uten nett og sist bruker kjent åpner lokalt` – `start()` gir `'uten-nett'`, ingen innloggingsside, brukerknappen sier «Uten nett – jobber lokalt».
    - `brukerknappen viser e-posten`, og `logg ut spør når noe ikke er sendt`.
    - `fjernet tilgang tilbyr nedlasting og fjerner kopiene` – med én usendt rad; `Lager.lastNed` byttet med en opptaker → kalt én gang; bufferet tomt etterpå.
  - `fellesKonflikt`:
    - `lagre ved konflikt viser dialogen` med «kari@hm.no lagret».
    - `Hent deres versjon gir Karis data og min som (din kopi)`.
    - `Lagre min som kopi gir (2) og P.navn følger`.
    - `slettet av en annen: Gjenopprett med mine endringer`.
    - `autolagre stopper mens konflikten er åpen` – med dialogen oppe: `App.autolagre()` to ganger → falsk base har fått ett `lagre`-kall, ikke tre.
    - `uten nett: Lagre-knappen får ikke-sendt-merket` og `synk etter online fjerner det`.
    - `prosjektlista viser «sist lagret av»`.
  - `fellesOpplasting`:
    - `første innlogging laster opp de lokale prosjektene` – to prøveprosjekt i `Lager._lagre`, ett med likt innhold i falsk base → oppsummeringen sier «1 lastet opp, 1 fantes fra før».
    - `de lokale prosjektene blir liggende` – `Lager._hent` gir dem fortsatt.
    - `andre innlogging laster ikke opp på nytt`.
    - `demoen sås ikke i felles modus`.
- [ ] **Step 2: Kjør og se feil** – `Nettlesertest.kjor(['fellesInnlogging','fellesKonflikt','fellesOpplasting'])` → feiler (`Innlogging is not defined`).
- [ ] **Step 3: Skriv `ui-innlogging.js`, app.js-endringene og stilen.** Stil i HM-uttrykket fra `app.css` (`--hm-raud`, 2 px kanter, harde skygger, ingen runde hjørner), 44 px trykkflater (prøven `panelhoder` sjekker det), virker i 375 px bredde.
- [ ] **Step 4: Kjør prøvene til grønt**, så `npm test`.
- [ ] **Step 5: Commit** – `git commit -m "Fellesbase: innlogging, konflikt med valg, ikke-sendt-merke og første opplasting"`

---

### Task 7: Oppskriften og hele runden

**Files:**
- Create: `docs/FELLESBASE.md`

- [ ] **Step 1: Skriv `docs/FELLESBASE.md`** – kort, i rekkefølge: (1) opprett Supabase-prosjektet i en konto adminbordet har token for; (2) kjør `supabase/migrations/0001_fellesbase.sql` i SQL-editoren; (3) sett `HMG_SUPABASE_URL` og `HMG_SUPABASE_ANON_KEY` på Vercel (Production + Preview) og rull ut; (4) i adminbordet: system `hm-grunnlag` i registeret, rolle `bruker` (etikett «Bruker», standard), `tilgangsoppsett` med tabell `brukere`, brukerkolonne `bruker_id`, `bruker_nokkel = 'auth_id'`, rollekolonne `rolle`; (5) gi første person tilgang fra adminbordet (lager innlogging med midlertidig passord og bekreftet e-post); (6) logg inn – de lokale prosjektene lastes opp. Pluss: slik henter man tilbake et slettet prosjekt (`update prosjekter set slettet = null, slettet_av = null where id = …`, bare når navnet er ledig). Ingen ekte adresser eller nøkler.
- [ ] **Step 2: `npm test`** – Expected: alle prøvefilene skriver bare `ok`, kode 0.
- [ ] **Step 3: `npm run test:sql`** – Expected: `ok  fellesbase.test.sql`.
- [ ] **Step 4: Hele nettleserprøven** – `Nettlesertest.kjor()` i 1440×900 etter oppskriften i minnet (egen port, overstyrt `requestAnimationFrame`, bakgrunnskjøring og polling). Expected: `feil: 0` (forrige fulle runde på main: 2169 ok, 0 feil, pluss de nye).
- [ ] **Step 5: Søk etter kundedata og nøkler** i alt som ikke er pushet: `git diff main --stat` og `git log main..fellesbase -p | grep -iE "supabase\.co|eyJ|sb_publishable|sb_secret"` → bare `oppdiktet.supabase.co` i prøven.
- [ ] **Step 6: Commit** – `git commit -m "Fellesbase: oppskrift for oppsettet"`
