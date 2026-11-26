# Tegning som underlag – arbeidsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Legge en PDF-tegning som et halvgjennomsiktig lag over kartet og plassere den på tre måter: A omtrent og dra, B to punkter, C automatisk.

**Architecture:** Regnestykkene ligger i rene moduler uten DOM, og de prøves i Node:
- projeksjon: `geo.js`
- plassering og tegningshode: `tegning.js`
- matching: `tegningmatch.js`
- tolking av kartdata: `tegningkart.js`

Det som trenger nettleser, ligger for seg:
- pdf.js-innlasting og tegning: `tegningpdf.js`
- Leaflet-laget: `tegninglag.js`
- lagring av PDF-bytene: `tegningslager.js`
- panelet: `ui-tegning.js`

Nettleserprøven dekker de modulene. Prosjektet (`App.P.tegninger`) har bare metadata. PDF-bytene ligger i en egen IndexedDB-database, så autolagringens `JSON.stringify(P)` ikke drar med seg megabyte.

**Tech Stack:** Vanilla JS (globale moduler + `module.exports` for Node), Leaflet 1.9.4, pdf.js 3.11.174 (UMD fra unpkg, lastes først når en tegning åpnes), IndexedDB, Web Worker, NVDB API les v4, Overpass, Geonorge eiendom/kommuneinfo.

**Spec:** `docs/superpowers/specs/2026-11-25-tegning-underlag-design.md`

## Global Constraints

- Tegningen endrer aldri høyder, masser eller noe annet i beregningen.
- Kundetegninger havner aldri i git, i prøver eller hos tredjepart. Prøvene bruker syntetiske PDF-er og kartdata laget i testen. C sender bare en bbox.
- Ingen nye npm-avhengigheter. Node-prøvene kjøres med `node`.
- Arbeid i en worktree. Commit lokalt. **Aldri push** (push til `main` publiserer).
- Lerretet for en tegning er høyst **4096 px** på lengste side.
- Standard gjennomsiktighet er **60 %**. Glidebryteren går fra 0 til 100 %.
- Skalaadvarselen i B kommer når skalaen avviker mer enn **2 %**. Teksten skal være nøyaktig: `Punktene gir 1:${m}, tegningen sier 1:${M} – sjekk punktene`.
- Søkeområdet i C er eiendommens utstrekning (eller stedsnavnpunktet) + **300 m**, høyst **2 × 2 km**. Midten av kartutsnittet teller aldri som omtrentlig plassering.
- C prøver vridning i området rundt gjeldende vridning, **±1°**. Er tegningen ikke vridd for hånd, prøves også 90°, 180° og 270°.
- Merkelappene skal hete: knapp «Tegning…», moduser «A – Omtrent, så dra», «B – To punkter», «C – Automatisk», kvalitet «God» / «Usikker» / «Fant ikke».
- NTM sone N: TM med lat₀ 58°, lon₀ N + 0,5°, k₀ 1, x₀ 100 000, y₀ 1 000 000.
- NVDB-kall må ha `X-Client: massekalk`. Svarene fra NVDB gir WKT i rekkefølgen «lat lon» når `srid=4326`.

## Review Focus

1. **PDF uten målestokk eller koordinatsystem i tegningshodet.** A sier fra og anbefaler B eller C. Ingenting krasjer, og tegningen legges i UTM-sonen kartet viser. (Task 2 og 7)
2. **Fila er ikke en PDF, eller er passordbeskyttet.** Det kommer en klar melding, og ingenting lagres i prosjektet. (Task 7)
3. **NVDB eller Overpass svarer ikke i C.** C viser «Fant ikke – kartdataene svarte ikke», og tegningen blir liggende der den lå. (Task 9)
4. **Prosjekt åpnet der PDF-bytene mangler** (annen maskin eller reservelager). Panelet ber om fila og kjenner den igjen på navn og størrelse. Feil fil gir en advarsel. (Task 5 og 7)
5. **Flersidig PDF.** Man velger side, og siden huskes. (Task 7)

---

### Task 1: Transversal Mercator med parametre, og NTM

**Files:**
- Modify: `public/js/geo.js`
- Create: `test/tegningprove.js`
- Modify: `package.json` (legg `&& node test/tegningprove.js` til `test`)

**Interfaces:**
- Produces:
  - `Geo.tmParam(sys) -> {lon0, lat0, k0, x0, y0}`. `sys` er `{type:'UTM'|'NTM', sone:number}`.
  - `Geo.tilPlan(lat, lon, sys) -> {x, y}` (x = øst).
  - `Geo.fraPlan(x, y, sys) -> {lat, lon}`.
  - `tilUtm` og `fraUtm` beholder signatur og resultat (de blir tynne innpakninger).

- [ ] **Step 1: Skriv prøvene i `test/tegningprove.js`.** Bruk samme `sjekk`/`paastand`-stil som `selftest.js`.
  - `Geo.tilPlan(58, 7.5, {type:'NTM', sone:7})` gir `x = 100000 ± 0.001` og `y = 1000000 ± 0.001`.
  - Rundtur NTM 7 for et oppdiktet punkt (59.0, 7.6): breddegrad og lengdegrad tilbake innenfor 1e-9.
  - `Geo.tilPlan(59.0, 7.6, {type:'UTM', sone:32})` er lik `Geo.tilUtm(59.0, 7.6, 32)` innenfor 1e-6 m.
  - Meridiankonvergens: vinkelen mellom NTM-nord og UTM32-nord i (59.0, 7.6) er ≈ 1,286° (0,1° · sin 59° + 1,4° · sin 59°), og NTM-nord mot sann nord er mellom 0,05° og 0,15° (regn den ut fra to punkter 100 m fra hverandre langs NTM-y).
  - Prosessen avslutter med kode 1 hvis noen prøve feiler.
- [ ] **Step 2: Kjør** `node test/tegningprove.js`. Forventet: FEIL, `Geo.tilPlan is not a function`.
- [ ] **Step 3: Implementer.** Legg rutinene i `geo.js` (Krüger-rekkene `tilUtm`/`fraUtm`) bak `tmParam`. Ved lat₀ ≠ 0 trekkes meridianbuen til lat₀ fra y.
- [ ] **Step 4: Kjør** `node test/tegningprove.js && node test/selftest.js`. Forventet: alt ok.
- [ ] **Step 5: Commit** `Geo: transversal Mercator med parametre, og NTM-sonene`.

### Task 2: Tegningshode og plassering (`tegning.js`)

**Files:**
- Create: `public/js/tegning.js`
- Test: `test/tegningprove.js`

**Interfaces:**
- Consumes: `Geo.tilPlan`, `Geo.fraPlan`, `Geo.sone` (Task 1).
- Produces:
  - `Tegning.lesHode(tekster: string[]) -> {malestokk:number|null, sys:{type,sone}|null, gnr:number|null, bnr:number|null, kommune:string|null, stedsnavn:string[]}`.
  - `Tegning.PT = 0.0254 / 72` (meter per PDF-punkt på arket).
  - `Plassering = {sys, uc, vc, e0, n0, s, theta, vridd:boolean}`:
    - (uc, vc): arkets midtpunkt i viewport-punkter (u mot høyre, v nedover)
    - (e0, n0): midtpunktet i planet
    - s: meter per punkt
    - theta: radianer mot klokka, der 0 betyr at arkets «opp» er rutenettets nord
    - vridd: sant når brukeren har vridd for hånd
  - `Tegning.planFraArk(pl, u, v) -> {e, n}` og `Tegning.arkFraPlan(pl, e, n) -> {u, v}`.
  - `Tegning.nyPlassering(sys, malestokk, bredde, hoyde, e0, n0) -> Plassering` med theta 0.
  - `Tegning.fraToPunkt(pl, a1, a2, p1, p2, malestokk:number|null) -> {pl:Plassering, advarsel:string|null}`:
    - a1, a2 er arkpunkter `{u, v}`, og p1, p2 er planpunkter `{e, n}` i `pl.sys`.
    - Beholder `sys`, `uc` og `vc`.
    - Gir advarsel bare når `malestokk` er kjent.
  - `Tegning.flytt(pl, de, dn)`, `Tegning.vri(pl, dTheta)` (setter `vridd: true`) og `Tegning.hjorner(pl, bredde, hoyde) -> [{lat,lon}×4]` (øverst venstre, øverst høyre, nederst høyre, nederst venstre).

- [ ] **Step 1: Skriv prøvene.**
  - **Bikube-strengen** `#Bikubeegenskaper;Oppdrag=1;Målestokk=1:200;Koordinatsystem=NTM sone 7;Hoydereferanse=NN2000#`:
    - gir `malestokk 200` og `sys {type:'NTM', sone:7}`
    - gir det samme når «å» er byttet med `�` (bruk en regex som tåler ødelagte tegn: `/M.{1,3}lestokk=1:(\d+)/`).
  - **Løs tekst** `['Målestokk', '1:500', 'Koordinatsystem', 'EUREF89 UTM sone 32', 'Gnr / Bnr', '12 /345', 'Oppdragsgiver', 'Eksempel kommune', 'Eksempelveien']`:
    - gir 500, `{type:'UTM', sone:32}`, gnr 12, bnr 345 og kommune `'Eksempel'`
    - `stedsnavn` inneholder `'Eksempelveien'` (ord som slutter på `veien|vegen|gata|gate|vei|veg`).
  - `lesHode([])` gir bare `null` og en tom liste.
  - `planFraArk(arkFraPlan(x)) ≈ x` innenfor 1e-6 for theta 0,4.
  - `nyPlassering(NTM7, 200, 3370, 2384, 1000, 2000)`: hjørnet (0, 0) ligger 3370/2 · PT · 200 m vest og 2384/2 · PT · 200 m nord for (1000, 2000).
  - **`fraToPunkt` på kjent fasit** (s for 1:200, theta 0,01, flyttet): gir samme s og theta innenfor 1e-9, uten advarsel.
  - **Med s for 1:207** og `malestokk` 200 kommer advarselen nøyaktig `Punktene gir 1:207, tegningen sier 1:200 – sjekk punktene`.
  - **Med 1:203** (1,5 %) kommer det ingen advarsel.
- [ ] **Step 2: Kjør.** Forventet: FEIL, `Tegning` er ikke definert.
- [ ] **Step 3: Implementer `tegning.js`** med `if (typeof module !== 'undefined') module.exports = Tegning;` som i `geo.js`. `fraToPunkt`: regn arkpunktene om til meter med y opp (`x' = (u−uc)`, `y' = −(v−vc)`). Da gir s- og theta-forskjellen mellom arkvektoren og planvektoren den nye plasseringen. (e0, n0) løses slik at a1 treffer p1.
- [ ] **Step 4: Kjør** `node test/tegningprove.js`. Forventet: alt ok.
- [ ] **Step 5: Commit** `Tegning: tegningshode og plassering (A/B-regning)`.

### Task 3: Matcheren (`tegningmatch.js`)

**Files:**
- Create: `public/js/tegningmatch.js`
- Create: `public/js/tegningmatch-worker.js`
- Test: `test/tegningprove.js`

**Interfaces:**
- Produces:
  - `Rutenett = {x0, y0, celle, b, h, data:Float32Array}`: celle (i, j) dekker planpunktet (x0 + i·celle, y0 + j·celle).
  - `TegningMatch.tegnLinjer(linjer:[[{e,n}…]], bbox:{minE,minN,maxE,maxN}, celle) -> Rutenett`: 1 på streken og 0 ellers, rasterisert med Bresenham.
  - `TegningMatch.avstandskart(rutenett) -> Rutenett`: avstand i meter til nærmeste 1-celle. Eksakt EDT etter Felzenszwalb–Huttenlocher, kvadratrot til slutt.
  - `TegningMatch.sok({punkter:[{x,y}], avstand:Rutenett, senter:{e,n}, radius:number, theta0:number, fireVeier:boolean}) -> {e, n, theta, beste, nestBeste, kvalitet:'God'|'Usikker'|'Fant ikke'}`:
    - `punkter` er tegningens strekpunkter i meter i forhold til arkets midtpunkt (y opp, ikke vridd).
    - Treffet (e, n, theta) er en plassering av arkets midtpunkt. Theta har samme betydning som `Plassering.theta`: radianer mot klokka, og et punkt (x, y) havner i (e + x·cosθ − y·sinθ, n + x·sinθ + y·cosθ).
  - `TegningMatch.KVALITET = {god: 1.0, usikker: 2.5, skille: 1.5, minPunkter: 200, klipp: 5}`. Dette er startverdier som kalibreres i Step 4.
  - Worker-protokollen: `postMessage({punkter, linjer, bbox, senter, radius, theta0, fireVeier})` gir `{svar}` eller `{feil}`. Workeren lager selv avstandskart med 0,5 m og 4 m celler.

Søkealgoritmen, i tre trinn:
1. **Grovt:** celle = max(4, ceil(sidekant/200)) m, høyst 300 punkter trukket jevnt. Vinkel theta0 ± 1° i steg på 0,25°, og hvis `fireVeier` også de samme stegene rundt +90°, +180° og +270°. Flytting over hele kvadratet senter ± radius i steg på én celle.
2. **Middels:** de 5 beste treffene som ligger mer enn 15 m fra hverandre. Hvert finsøkes med 1 m celle innenfor ±8 m, med vinkelsteg 0,05°.
3. **Fint:** det beste derfra søkes med 0,5 m celle i steg på 0,25 m innenfor ±2 m.

Poengene er snittet av `min(avstand, klipp)` over punktene, og lavt er godt.
- `nestBeste` er det beste av de andre kandidatene i middels-trinnet.
- Kvaliteten er «God» når `beste ≤ god` og `nestBeste ≥ skille·beste`.
- Den er «Usikker» når `beste ≤ usikker`, ellers «Fant ikke».
- Det blir alltid «Fant ikke» når det er færre enn `minPunkter` punkter.

- [ ] **Step 1: Skriv prøvene.** Lag en syntetisk by i koden: 12 rektangulære hus med ulik størrelse og plassering, og 3 knekkede veglinjer innenfor 400 × 400 m.
  - Tegningspunktene er de samme strekene, punktet tett (0,5 m). Flytt dem 40 m øst og 25 m sør og vri dem 0,4° rundt midten.
  - `sok` med senteret flyttet 40 m, radius 300 og theta0 0: fasiten treffes innenfor 0,5 m og 0,05°, med kvalitet «God».
  - Samme tegning **rotert 90°** med `fireVeier: true` gir treff innenfor 0,5 m.
  - Tilfeldige punkter (seed fast) gir «Fant ikke».
  - **Et rutenett av identiske hus med 30 m mellomrom** og en tegning med bare ett av dem gir «Usikker» eller «Fant ikke», aldri «God».
  - `avstandskart` av én 1-celle midt i 11 × 11 gir 5·√2·celle i hjørnet innenfor 1e-6.
  - Søket over 400 m tar under 10 s i Node. Skriv tiden.
- [ ] **Step 2: Kjør.** Forventet: FEIL, `TegningMatch` er ikke definert.
- [ ] **Step 3: Implementer `tegningmatch.js`** (globalt + `module.exports`) og `tegningmatch-worker.js`. Workeren gjør `importScripts('tegningmatch.js')` og kaller `tegnLinjer` → `avstandskart` → `sok`.
- [ ] **Step 4: Kjør prøvene.** Justerer du `KVALITET` for å få dem grønne, skriv i en kommentar ved konstanten hvilke prøver som bestemte verdien.
- [ ] **Step 5: Commit** `Tegning: matcher for automatisk plassering`.

### Task 4: Åpne kartdata (`tegningkart.js`)

**Files:**
- Create: `public/js/tegningkart.js`
- Test: `test/tegningprove.js`

**Interfaces:**
- Consumes: `Geo.tilPlan` (Task 1).
- Produces:
  - **Rene funksjoner** som prøves i Node:
    - `TegningKart.lesNvdb(json) -> [[{lat,lon}…]]`: WKT `LINESTRING Z (lat lon h, …)`, høyden droppes.
    - `TegningKart.lesOverpass(json) -> [[{lat,lon}…]]`: `elements[].geometry`, med ringen lukket.
    - `TegningKart.lesEiendom(json) -> {minLat,minLon,maxLat,maxLon}|null`: bbox over alle `features[].geometry.coordinates` i (lon, lat).
    - `TegningKart.sokeomrade(bbox|{lat,lon}, sys) -> {senter:{e,n}, radius}`: + 300 m, radius høyst 1000.
  - **Nettfunksjoner** (bare i nettleser):
    - `hentKommunenummer(navn) -> string|null`: `ws.geonorge.no/kommuneinfo/v1/sok?knavn=`.
    - `hentEiendom(knr, gnr, bnr) -> bbox|null`: `ws.geonorge.no/eiendom/v1/geokoding?kommunenummer=&gardsnummer=&bruksnummer=&omrade=true&utkoordsys=4326`.
    - `hentVeger(bboxGrader) -> linjer`: NVDB `vegnett/api/v4/veglenkesekvenser/segmentert?kartutsnitt=minLon,minLat,maxLon,maxLat&srid=4326&antall=1000`. Følger `metadata.neste.href` til `returnert < sidestørrelse`.
    - `hentBygninger(bboxGrader) -> linjer`: POST til `https://overpass-api.de/api/interpreter`, `[out:json][timeout:25];way["building"](s,w,n,e);out geom;`.
    - Alle nettfunksjonene har en grense på 20 s (`AbortController`). De kaster en `Error` med en norsk melding.

Det er sjekket 2026-11-25 at alle tjenestene svarer med CORS fra en nettleser. NVDB krever `X-Client`, som er tillatt i forhåndssjekken (preflight). Det trengs ingen `api/`-mellomledd.

- [ ] **Step 1: Skriv prøvene** med små håndlagde JSON-svar inne i prøvefila (ingen ekte data):
  - En NVDB-WKT med 3 punkter gir én linje der første punkt er `{lat: 58.1, lon: 7.9}`.
  - Overpass-ringen lukkes.
  - En eiendom med to teiger gir én bbox som dekker begge.
  - `sokeomrade` av en bbox på 100 × 100 m gir radius 350. En bbox på 3 × 3 km gir radius 1000.
- [ ] **Step 2: Kjør.** Forventet: FEIL.
- [ ] **Step 3: Implementer.**
- [ ] **Step 4: Kjør.** Forventet: ok.
- [ ] **Step 5: Commit** `Tegning: hente eiendom, veger og bygninger til automatisk plassering`.

### Task 5: Lagring av PDF-bytene, og eksport

**Files:**
- Create: `public/js/tegningslager.js`
- Modify: `public/js/lager.js` (`eksporter`, `eksporterAlle`, `importer`)
- Modify: `public/js/app.js` (`nyttProsjekt`: `tegninger: []`; `moderniserProsjekt`: `P.tegninger ||= []`)
- Modify: `public/index.html` (skriptene før `lager.js` sine brukere: `tegning.js`, `tegningmatch.js`, `tegningkart.js`, `tegningslager.js`)
- Test: `public/js/nettlesertest.js` (ny prøve `tegningLager`, lagt i `proever`-lista etter `kartlag`)

**Interfaces:**
- Produces:
  - `Tegningslager` bruker IndexedDB `massekalk-tegninger`, versjon 1, med store `filer` (nøkkel `id`). Funksjoner:
    - `lagre(id, bytes:Uint8Array)`
    - `hent(id) -> Uint8Array|null`
    - `slett(id)`
    - `tilgjengelig() -> boolean`
  - `Tegningslager.leggVed(prosjekt) -> prosjektkopi` med `_tegningsfiler: {id: base64}`.
  - `Tegningslager.taUt(prosjekt)` lagrer `_tegningsfiler` og fjerner feltet fra objektet.
  - `P.tegninger[]` har formen `{id, navn, storrelse, side, synlig, opasitet, skjulteLag:string[], bredde, hoyde, plassering:Plassering|null, malestokk, kvalitet:string|null}`. `bredde` og `hoyde` er i viewport-punkter. `id` er en tilfeldig streng.

- [ ] **Step 1: Skriv nettleserprøven `tegningLager`.**
  - Lagre 1000 tilfeldige byte under en id, hent dem og sammenlign byte for byte.
  - `leggVed` på et prosjekt med én tegning gir `_tegningsfiler[id]` som dekodes til de samme bytene.
  - `taUt` på kopien gjør at `hent(id)` gir de samme bytene etter `slett`.
  - Rydd opp etter deg.
- [ ] **Step 2: Kjør i nettleseren** (oppskrift i minnet «Nettlesertest-oppskrift», egen port fra worktreen): `await Nettlesertest.kjor(['tegningLager'])`. Forventet: feil, `Tegningslager` er ikke definert.
- [ ] **Step 3: Implementer.**
  - Når `Lager.eksporter` og `eksporterAlle` finner et prosjekt med tegninger, går det gjennom `leggVed`.
  - `importer` kaller `taUt` før `lagre`.
  - Mangler IndexedDB, lagres bare metadata. Task 7 ber da om fila.
- [ ] **Step 4: Kjør** `tegningLager` og `lagring` og `autolagring`, og `npm test`. Forventet: 0 feil.
- [ ] **Step 5: Commit** `Tegning: lagring av tegningsfilene og med i prosjekteksporten`.

### Task 6: Lese og tegne PDF-en (`tegningpdf.js`)

**Files:**
- Create: `public/js/tegningpdf.js`
- Modify: `public/index.html`
- Test: `test/tegningprove.js` (lagregelen), `public/js/nettlesertest.js` (prøve `tegningPdf`, og hjelperen `lagTestPdf`)

**Interfaces:**
- Produces:
  - `TegningPdf.LAG_SKJUL = /^AV_|Ramme|Tittelfelt|Tegnforklaring|Revisjon/i` og `TegningPdf.LAG_GRUNNKART = /05010|\bBygning\b|051--Veglenke|Veglenke/i`.
  - `TegningPdf.velgLag(navn:string[]) -> {skjul:string[], grunnkart:string[]}`: `Bygningslinje` og `Takkant` er med i `grunnkart` bare når ingen navn treffer `05010|--Bygning$`.
  - `TegningPdf.last() -> Promise`: legger inn `https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js` én gang og setter `workerSrc` til `…/pdf.worker.min.js`.
  - `TegningPdf.apne(bytes) -> {doc, sider:number}`: sender `bytes.slice()`, fordi pdf.js tar bufferen. Kaster `Error('Fila er ikke en PDF')` eller `Error('PDF-en er passordbeskyttet')`.
  - `TegningPdf.lagnavn(doc) -> string[]`.
  - `TegningPdf.tekster(doc, side) -> string[]`.
  - `TegningPdf.tegn(doc, side, {skjul:string[], bare:string[]|null, maksPx:4096, mPerPx:number|null}) -> {lerret, bredde, hoyde, skala}`:
    - `bredde` og `hoyde` er i viewport-punkter. `skala` er piksler per punkt.
    - Med `bare` vises bare de lagene.
    - Med `mPerPx` gjelder fast skala, men aldri over `maksPx`.
  - `TegningPdf.strekpunkter(lerret, skala, pl) -> [{x,y}]`: mørke piksler (luminans < 128, alfa > 0), regnet om til meter i forhold til arkets midtpunkt med y opp (bruker `pl.s`).
  - Hjelperen i prøvene: `Nettlesertest.lagTestPdf({sider:[{bredde, hoyde, lag:[{navn, linjer:[[[u,v]…]]}], tekst:[string]}]}) -> Uint8Array`:
    - ukomprimert PDF 1.5 med `/OCProperties`
    - hvert lag som `/OC /ocN BDC … EMC`
    - teksten i Helvetica.

- [ ] **Step 1: Skriv prøvene.**
  - Node: `velgLag` på navnene fra spesifikasjonen (`…|K--DI---05010--Bygning`, `…|K--DI---051--Veglenke`, `AV_Ramme`, `AV_Tittelfelt_Kontroll`, `…|20--GNL_ Bygg`):
    - skjuler de to `AV_`-lagene
    - gir de to K--DI-lagene som grunnkart
    - tar ikke med `20--GNL_ Bygg`.
  - Nettleser `tegningPdf`: en testside på 2 sider og 1190 × 842 pt med lagene `X|K--DI---05010--Bygning` (et kvadrat) og `AV_Ramme` (en ramme) og teksten `Målestokk=1:200`:
    - `lagnavn` gir begge, og `tekster` inneholder målestokken.
    - `tegn` med `skjul: ['AV_Ramme']` gir ingen mørke piksler langs kanten, men har kvadratet.
    - Lengste side ≤ 4096.
    - `apne(new Uint8Array([1,2,3]))` kaster `Fila er ikke en PDF`.
- [ ] **Step 2: Kjør begge.** Forventet: FEIL.
- [ ] **Step 3: Implementer.** Lag synlighet med `doc.getOptionalContentConfig()` og `setVisibility(id, …)`, og send den inn som `optionalContentConfigPromise` til `page.render`.
- [ ] **Step 4: Kjør begge.** Forventet: ok.
- [ ] **Step 5: Commit** `Tegning: lese og tegne PDF-en med lag`.

### Task 7: Laget i kartet, panelet og A – Omtrent, så dra

**Files:**
- Create: `public/js/tegninglag.js`, `public/js/ui-tegning.js`
- Modify: `public/index.html` (seksjonen «Tegninger» i `#kartlagpanel` med knappen `#tegningknapp` «Tegning…» og `<input type="file" id="tegningFil" accept=".pdf" hidden>`; panelet `#tegningpanel`; skriptene etter `ui-kart.js`)
- Modify: `public/js/app.js` (`TegningUI.init(this)` etter `Kart.init`; `TegningUI.vis(P)` når et prosjekt åpnes)
- Modify: `public/css/app.css`
- Test: `public/js/nettlesertest.js` (prøve `tegningA`)

**Interfaces:**
- Consumes: Task 2, 4, 5 og 6.
- Produces:
  - `L.TegningLag = L.Layer.extend(…)`:
    - `new L.TegningLag(lerret, hjorner:[{lat,lon}×4], {opasitet})`
    - `.settHjorner(h)`, `.settOpasitet(o)`, `.dragbar(på:boolean, vedFlytt:(dLat,dLon)=>void)`
    - Egen pane `tegning` med zIndex 350 og `pointer-events: none` når laget ikke kan dras.
  - `TegningUI.tegninger` er `Map(id → {meta, lag, doc})`. Funksjoner:
    - `apneFil(fil)`
    - `plasserOmtrent(id)`
    - `slett(id)`
    - `settModus(id, 'A'|'B'|'C')`
    - `vis(P)`

`TegningLag` plasserer et `<img>` (fra `lerret.toDataURL`) med transform-origin 0 0 og `matrix(a,b,c,d,e,f)`. Matrisen regnes ut fra layer-punktene til hjørnene (øverst venstre, øverst høyre, nederst venstre):
- `a = (p1.x − p0.x)/w`, `b = (p1.y − p0.y)/w`
- `c = (p3.x − p0.x)/h`, `d = (p3.y − p0.y)/h`
- `e = p0.x`, `f = p0.y`

Matrisen oppdateres på `zoomend viewreset moveend`. Laget skjules mens zoomen animeres.

**Flyt når en fil åpnes:**
1. Les bytene og kall `apne`. Har PDF-en mer enn én side, vises en sidevelger.
2. Kall `lesHode(tekster)`.
3. Kall `tegn` med `skjul = velgLag().skjul`.
4. Lagre bytene i `Tegningslager` og metadata i `App.P.tegninger`.
5. Kjør `plasserOmtrent`.

**`plasserOmtrent`:**
- Uten `malestokk` eller `sys` sier panelet «Tegningen mangler målestokk eller koordinatsystem – bruk B eller C». Tegningen legges da i UTM-sonen kartet viser, i en størrelse som dekker en tredjedel av kartutsnittet.
- Ellers prøves eiendommen (gnr/bnr + kommunenummer), deretter `stedsnavn` gjennom `/api/sok`, og til slutt kartets midte. Når kommunen er kjent, brukes bare treff i den kommunen (feltet `kommune` i svaret). Ellers brukes et treff bare hvis alle treffene ligger innenfor 2 km av hverandre. Kilden lagres i `meta.omtrentFra = 'eiendom'|'stedsnavn'|'kart'|'dratt'`.

**Dra og vri:**
- I modus A kan laget dras. Hver flytting oppdaterer `plassering` med `Tegning.flytt` og setter `omtrentFra = 'dratt'`.
- Knappene «⟲ 90°» og «⟳ 90°» bruker `Tegning.vri`.
- Et rundt håndtak øverst på tegningen vrir fritt.

**Panelet:** én linje per tegning med navn, av/på, glidebryter (60 % fra start), knappene «A – Omtrent, så dra», «B – To punkter» og «C – Automatisk», «Slett» og kvalitetsmerket.

**Når et prosjekt åpnes** uten bytene i `Tegningslager`, viser linjen «Velg fila på nytt (navn, størrelse)». Velges en fil med annet navn eller annen størrelse, spør panelet «Dette ser ut som en annen fil. Bruke den likevel?».

Endringer i tegningene merker prosjektet som endret, slik andre endringer gjør. Det skjer gjennom `App`-ens vanlige endringsmerke, så autolagringen tar dem.

- [ ] **Step 1: Skriv nettleserprøven `tegningA`.** Bruk en test-PDF med `Koordinatsystem=NTM sone 7`, `Målestokk=1:200` og uten gnr/bnr og stedsnavn.
  - Etter `apneFil` finnes én linje i `#tegningpanel`, og `P.tegninger[0].plassering.s` er 200·PT innenfor 1e-9.
  - `omtrentFra === 'kart'`, og bildets midtpunkt i kartet ligger innenfor 1 m av kartets midte.
  - Et simulert drag på 100 px flytter `e0`/`n0` med 100 px × (meter per px) innenfor 5 %, og `omtrentFra === 'dratt'`.
  - «⟳ 90°» endrer theta med −π/2.
  - Glidebryteren til 30 % gir `img.style.opacity === '0.3'`.
  - Lagre, åpne prosjektet på nytt: hjørnene er like innenfor 1e-9 grader.
  - Slett bytene i `Tegningslager` og åpne på nytt: linjen ber om fila.
  - Prøven med en PDF uten tegningshode: meldingen om manglende målestokk vises.
  - Prøven med en fil som ikke er PDF: «Fila er ikke en PDF» vises, og `P.tegninger` er uendret.
  - Prøven med 2 sider: sidevelgeren vises, side 2 velges og lagres.
- [ ] **Step 2: Kjør** `await Nettlesertest.kjor(['tegningA'])`. Forventet: FEIL.
- [ ] **Step 3: Implementer** `tegninglag.js`, `ui-tegning.js`, HTML og CSS. Stilen følger `.kartlagpanel`.
- [ ] **Step 4: Kjør** `tegningA`, `kartlag`, `lagring` og `paneler`. Forventet: 0 feil. Ta et skjermbilde av en tegning over kartet.
- [ ] **Step 5: Commit** `Tegning: tegningen som lag i kartet, og A – Omtrent, så dra`.

### Task 8: B – To punkter

**Files:**
- Modify: `public/js/ui-tegning.js`, `public/css/app.css`
- Test: `public/js/nettlesertest.js` (prøve `tegningB`)

**Interfaces:**
- Consumes: `Tegning.fraToPunkt` (Task 2), `TegningUI` (Task 7).
- Produces: `TegningUI.toPunkt(id)`. Det starter klikkingen: arkpunkt 1, arkpunkt 2, kartpunkt 1, kartpunkt 2. Esc avbryter, og den gamle plasseringen står.

Arkpunktene klikkes i et forstørret vindu (`#tegningLupe`), der tegningens lerret vises med zoom med musehjulet. Hvert klikk gir et nummerert merke. Kartpunktene klikkes i kartet og regnes til planet med `Geo.tilPlan(…, pl.sys)`. Gir `fraToPunkt` en advarsel, vises teksten i panelet og plasseringen brukes likevel.

- [ ] **Step 1: Skriv prøven `tegningB`.**
  - Med tegningen plassert av A, flytt to kjente arkpunkter 20 m og vri 0,4°. Klikk de fire punktene programmatisk med `TegningUI._klikkArk(u,v)` og `_klikkKart(latlng)`.
  - Plasseringen treffer fasiten innenfor 0,05 m og 0,01°.
  - Med kartpunkter som gir 1:207 vises advarselsteksten nøyaktig.
  - Esc midt i klikkingen lar plasseringen være uendret.
- [ ] **Step 2: Kjør.** Forventet: FEIL.
- [ ] **Step 3: Implementer.**
- [ ] **Step 4: Kjør** `tegningA` og `tegningB`. Forventet: 0 feil.
- [ ] **Step 5: Commit** `Tegning: B – To punkter`.

### Task 9: C – Automatisk

**Files:**
- Modify: `public/js/ui-tegning.js`
- Test: `public/js/nettlesertest.js` (prøve `tegningC`)

**Interfaces:**
- Consumes: Task 3 (workeren), 4, 6 og 7.
- Produces: `TegningUI.automatisk(id) -> Promise<{kvalitet}>`. Den kan få kartdata sprøytet inn i prøvene: `TegningUI._kartdata = async (bboxGrader) => ({veger, bygninger})`. Er den null, brukes `TegningKart`.

**Flyt:**
1. Krev en omtrentlig plassering: `omtrentFra` er `'eiendom'`, `'stedsnavn'` eller `'dratt'`. Er den `'kart'` eller mangler, vises «Dra tegningen omtrent på plass først, så finner C resten» og ingenting mer skjer.
2. Uten `sys`: vis «Tegningen mangler koordinatsystem – bruk A eller B».
3. Finn `grunnkart` med `velgLag(lagnavn)`. Er den tom, vis «Tegningen har ingen lag med bygninger eller veger – bruk A eller B».
4. Kall `tegn` med `bare = grunnkart` og `mPerPx = 0.5`, deretter `strekpunkter`.
5. Søkeområdet regnes ut:
   - for `'eiendom'`: med `sokeomrade` av eiendommens bbox
   - ellers: rundt nåværende `e0`/`n0` med radius 300.
6. Hent veger og bygninger. Feiler begge, vis «Fant ikke – kartdataene svarte ikke». Feiler én, fortsett med den andre.
7. Gjør om alt til plankoordinater og send det til workeren med `theta0 = pl.theta` og `fireVeier = !pl.vridd`.
8. Vis en framdriftslinje: «Leter …». Knappen er låst mens søket går.
9. Svaret:
   - «God»: plasseringen settes, og merket «God» vises.
   - «Usikker»: plasseringen settes, og panelet viser «Usikker – sjekk at tegningen ligger riktig, eller finjuster med B».
   - «Fant ikke»: plasseringen står, og merket «Fant ikke» vises.

   `meta.kvalitet` lagres.

- [ ] **Step 1: Skriv prøven `tegningC`.**
  - Bruk en test-PDF med `X|K--DI---05010--Bygning` (12 hus) og `X|K--DI---051--Veglenke` (3 veger), tegnet fra kjente plankoordinater i NTM 7, og `Målestokk=1:200` og `NTM sone 7`.
  - `_kartdata` gir de samme husene og vegene i grader.
  - Dra tegningen 40 m bort og kjør `automatisk`: kvaliteten er «God», og midtpunktet treffer fasiten innenfor 0,5 m.
  - Med `omtrentFra = 'kart'` vises dra-meldingen, og plasseringen er uendret.
  - Med en `_kartdata` som kaster for begge vises «Fant ikke – kartdataene svarte ikke», og plasseringen er uendret.
  - En PDF uten grunnkartlag gir meldingen om manglende lag.
- [ ] **Step 2: Kjør.** Forventet: FEIL.
- [ ] **Step 3: Implementer.**
- [ ] **Step 4: Kjør** `tegningA`, `tegningB`, `tegningC` og så hele runden (`?test=1`), og `npm test`. Forventet: 0 feil. Ta et skjermbilde av «God» over kartet.
- [ ] **Step 5: Commit** `Tegning: C – Automatisk`.

### Task 10: Prøv på en ekte tegning, lokalt

**Files:** ingen endringer i repoet.

- [ ] **Step 1:** Åpne appen lokalt og last inn brukerens landskapsplan fra `Downloads`. Den skal aldri kopieres inn i repoet. Kjør A, så C. Skriv ned kvaliteten og hvor godt bygningene i tegningen ligger over kartet (mål avviket på to hushjørner med kartets målestokk).
- [ ] **Step 2:** Ligger C mer enn 1 m feil eller sier «Fant ikke» på denne tegningen: juster `KVALITET` eller lagregelen. Legg til et syntetisk tilfelle i Task 3-prøvene som gjenskaper årsaken. Commit som `Tegning: kalibrert mot ekte tegning`, uten tegningsdata.
- [ ] **Step 3:** Ta et skjermbilde til brukeren.
