# HM Grunnlag – byggeplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gi appen navnet HM Grunnlag, et enhetlig mørkt HM-uttrykk og et steg-for-steg-skall rundt verktøyene som finnes, som virker på PC, iPad og mobil – uten å endre hva noen knapp gjør.

**Architecture:** Alle knapper beholder id, tekst og handler. En ny modul `StegUI` (`public/js/ui-steg.js`) holder stegene per anleggstype som data, bygger steglinja i toppen og setter `data-steg-aktiv` på `.rute`; CSS skjuler verktøy med `data-steg` som ikke hører til aktivt steg. Verktøylinja (`.kartverktoy`) flyttes som én blokk inn i et nytt `<aside class="stegpanel">` inne i `.kartpanel`, så `.rute`-rutenettet og alle `stor-*`/`uten-side`-variantene står urørt. Skjermstørrelsen settes som `html[data-skjerm="pc|nettbrett|mobil"]` fra JS (samme mønster som `data-peker`), så prøvene kan tvinge fram hver størrelse.

**Tech Stack:** Vanilla JS uten byggesteg, Leaflet 1.9.4 (unpkg), CSS i `public/css/app.css`, prøver i `test/*.js` (node) og `public/js/nettlesertest.js` (nettleser).

**Spec:** `docs/superpowers/specs/2026-12-01-hm-grunnlag-design.md`

## Global Constraints

- Norsk kode og norske kommentarer, i samme forklarende stil som resten av fila (store bokstaver for regelen, så hvorfor).
- Ingen knapp får ny id, mister handleren sin eller forsvinner uten plass i et steg eller i «alltid».
- Ingenting som endrer høyder skjer ved stegbytte. Stegbytte gjør bare: viser andre verktøy, `App.visFane(...)`, åpner/lukker skuffen, og `Kart.settModus('rediger')`.
- 44 px: alt synlig under `html[data-peker="grov"]` er ≥ 43,5 px høyt og bredt.
- Lagringsnøkler og tekniske id-er med `massekalk` beholdes: `localStorage` `massekalk.*`, `NOKKEL_LAGER`, `X-Client: massekalk`, `OBJEKTKATALOG = 'Massekalk 1.0'`, `<Application name="Massekalk">`, `<PlanFeatures name="Massekalk">`, KOF-hodet, CSV-hodet `# Massekalk`. Innholdet i eksporterte filer endres ikke.
- Ingen kundedata i commits, prøver eller skjermbilder.
- `index.html`, `ui-ror.js` og `ror.js` redigeres også av en annen økt: kjør `git log --oneline main -5` før hver task som rører dem, og `git rebase main` før en etappe avsluttes.
- Push gjøres ikke. Brukeren ber om push selv.

## Review Focus

1. **Et anlegg byttes midt i et steg** (veg → rør via anleggsvelgeren): steglinja skal vise rørstegene, og aktivt steg skal være det rør-anlegget sist sto på – aldri et veg-steg-id som ikke finnes for rør. Pinnes i Task 4 (`steg`-gruppa: «bytte anlegg gir gyldig steg»).
2. **Et verktøy er aktivt (f.eks. ✂ Bryt) og brukeren bytter steg**: verktøyet slås av (`Kart.modus === 'rediger'`), og ingen tilstand henger igjen. Pinnes i Task 4.
3. **Makin-anlegg**: `verktoyRorImport` er skjult og `verktoyRorMakin` vist i steg «Hent» – steget får aldri null synlige verktøy. Pinnes i Task 4 («hvert steg har minst ett synlig verktøy eller en snarvei»).
4. **Ubestemt prosjekt / «Sett ut punkt»**: steglinja skjult før valg, ett steg «Punkter» når det står stikkpunkt. Pinnes i Task 4.
5. **Mobil med åpen dialog eller menypanel**: `#dialog`, `.menypanel`, `#kartlagpanel`, `#tegningpanel` ligger over mobilbaren og kan lukkes med en 44 px knapp. Pinnes i Task 6.

---

## Etappe 1 – designretning og rebrand

### Task 1: Felles skjemastil og mørke nedtrekk

Hvorfor: «lette hvite dragdown bokser» kommer av at `:root` ikke har `color-scheme`, så nettleseren tegner nedtrekkslistene, rullefeltene og avkrysningsboksene lyse. I tillegg er bare `.felt select` og `.minivalg` stilt; nedtrekk bygd i `ui-*.js` uten de klassene får nettleserens standard.

**Files:**
- Modify: `public/css/app.css` (`:root` ~linje 15–155, lys modus ~220 og ~1275, ny blokk «skjemaelementer» etter `.felt`-reglene ~linje 855)
- Test: `public/js/nettlesertest.js` (ny gruppe `utseende`, legges inn i `proever`-lista rett etter `panelhoder`)

**Interfaces:**
- Produces: CSS-tokens `--radius: 0`, `--kant-b: 2px`, `--skygge-hard: 3px 3px 0 0 #000`, `--felt-h: 32px` (fin peker) / 44 px (grov), og klassen `.skjema` er IKKE nødvendig – reglene gjelder elementene direkte med lav spesifisitet (`:where(select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea)`), så eksisterende `.felt`/`.minivalg`-regler fortsatt vinner der de finnes.

- [ ] **Step 1: Skriv prøvegruppa `utseende`**

```js
async utseende() {
  const rot = getComputedStyle(document.documentElement);
  const lys = matchMedia('(prefers-color-scheme: light)').matches;
  this.sjekk('nettleseren får vite fargeskjemaet', rot.colorScheme.includes(lys ? 'light' : 'dark'), rot.colorScheme);
  const hvit = /^rgb\(255, 255, 255\)$/;
  const lyse = [], runde = [];
  for (const e of document.querySelectorAll('select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, button')) {
    if (!e.offsetParent) continue;
    const s = getComputedStyle(e);
    if (!lys && hvit.test(s.backgroundColor)) lyse.push(e.id || e.className);
    if (parseFloat(s.borderTopLeftRadius) > 0 && !e.closest('.leaflet-control, .hjelpknapp')) runde.push(e.id || e.className);
  }
  this.sjekk('ingen hvite felt i mørk modus', lyse.length === 0, lyse.slice(0, 5).join(', ') || 'ingen');
  this.sjekk('ingen runde hjørner', runde.length === 0, runde.slice(0, 5).join(', ') || 'ingen');
  const s = document.createElement('select'); s.innerHTML = '<option>a</option>';
  document.querySelector('.sidepanel').appendChild(s);
  const st = getComputedStyle(s);
  this.sjekk('et nytt nedtrekk uten klasse får HM-stilen', st.borderTopWidth === '2px' && !hvit.test(st.backgroundColor), st.borderTopWidth + ' ' + st.backgroundColor);
  s.remove();
}
```

- [ ] **Step 2: Kjør `Nettlesertest.kjor(['utseende'])`** – ventet: «nettleseren får vite fargeskjemaet» og «et nytt nedtrekk uten klasse …» feiler.

- [ ] **Step 3: CSS** – `color-scheme: dark` i `:root`, `color-scheme: light` i begge lys-modus-blokkene; tokens over; grunnregel for skjemaelementer (bakgrunn `var(--flate-opp)`, `border: var(--kant-b) solid var(--kant)`, `color: var(--blekk)`, `border-radius: var(--radius)`, `font: inherit`); `select` med `appearance: none` og en ▾-pil som SVG-bakgrunn i `var(--blekk-svak)` (høyre padding 26 px); `:focus-visible` beholdes; `accent-color: var(--hm-raud)` for alle avkrysninger/radio/range. Fjern dupliserte farge-/kantregler i `.felt input, .felt select`, `.minivalg`, `.tomtekanter`, `.plassrad`, `.srrad`, `.kantboks` som nå bare gjentar grunnregelen – behold det som er spesielt (bredder, tekstjustering).

- [ ] **Step 4: Kjør `Nettlesertest.kjor(['utseende','panelhoder','grensesnittbredder'])`** – ventet: 0 feil.

- [ ] **Step 5: Commit** `git add public/css/app.css public/js/nettlesertest.js && git commit -m "Utseende: mørke nedtrekk og felt overalt, ett sett med former"`

### Task 2: Navnet HM Grunnlag

**Files:**
- Modify: `public/index.html` (`<title>`, `.merke .navn`), `public/js/ui-rapport.js` (linje ~831, 836, 840, 1142, 1294), `public/js/ui-rorplan.js` (~836), `public/js/rorkart.js` (~1026, 1067), `public/js/stikkutsnitt.js` (~195, 229), `public/js/ui-makin.js` (~397, 421, 457 – synlig tekst), `public/js/makin.js` (meldingen «feil i Massekalk»), `public/js/app.js:2` (filkommentaren), `public/css/app.css:1-12` (filkommentaren)
- Test: `public/js/nettlesertest.js` (~13077 «Tegnet i Massekalk», ny sjekk i `utseende`), `test/makinprove.js:533`

**Regel:** tekst som brukeren LESER i appen, rapporten eller en PDF blir «HM Grunnlag». Alt i Global Constraints-lista over står. Prosjektnavn i prøvene («Massekalk prøve …») er bare testdata og står.

- [ ] **Step 1: Oppdater prøvene først** – `nettlesertest.js`: `/Tegnet i HM Grunnlag/`; i `utseende`: `this.sjekk('fanen heter HM Grunnlag', document.title.startsWith('HM Grunnlag'), document.title)` og `this.sjekk('merket sier Grunnlag', document.querySelector('.merke .navn').textContent.trim() === 'Grunnlag')`. `test/makinprove.js:533`: `/feil i HM Grunnlag/`.
- [ ] **Step 2: Kjør `node test/makinprove.js`** – ventet: FAIL på «400 er alltid …».
- [ ] **Step 3: Bytt tekstene** etter regelen. `<title>` = «HM Grunnlag – Hauge Maskin», `.merke .navn` = «Grunnlag», `alt` på logoen står.
- [ ] **Step 4: Kontroll** – `grep -rn "Massekalk" public/js public/index.html public/css | grep -v nettlesertest` viser bare linjene i Global Constraints-lista og kommentarer som forklarer historikk. `npm test` grønn; `Nettlesertest.kjor(['utseende','rapport','planRapport','makinHenting'])` 0 feil.
- [ ] **Step 5: Commit** `"Navn: HM Grunnlag – det appen viser og skriver ut, ikke filformatene"`

### Etappeslutt 1
- [ ] `git log --oneline main -5`, `git rebase main`, `npm test`, full `Nettlesertest.kjor()` i 1440×900 (oppskrift i minnet «nettlesertest-oppskrift»). Ventet: 0 feil. Skjermbilde av topp og sidepanel i mørk og lys modus til brukeren.

---

## Etappe 2 – stegskallet, verktøylinje og paneler

### Task 3: `StegUI` – stegene som data

**Files:**
- Create: `public/js/ui-steg.js`
- Create: `test/stegprove.js`; Modify: `package.json` (`&& node test/stegprove.js` sist i `test`)

**Interfaces:**
- Produces (global `StegUI`, og `module.exports = StegUI` bak `typeof module`-vakt):
  - `StegUI.STEG: { [type]: Array<{ id: string, navn: string, hjelp: string, fane?: string, panel?: 'profil'|'tverr'|'tomt'|'ror'|'tin', snarveier?: string[] }> }` for typene `veg`, `tomt`, `ror`, `rorplan`, `rorskisse`, `tin`, `punkt` – innhold nøyaktig som tabellen i specen. `snarveier` er id-er til knapper utenfor stegpanelet (`knappRapport`, `knappPdf`) som steget viser en stor kopi-knapp for.
  - `StegUI.typeAv(tilstand: { ubestemt: boolean, punkt: boolean, anlegg: {type, ror?} | null }): string | null` – `null` når ubestemt uten punkt; `'punkt'` når ubestemt med punkt; ellers `tomt`/`tin`/`veg`, og for `ror`: `rorskisse` når `ror.plan.skisse`, `rorplan` når `ror.plan`, ellers `ror` (Makin er `ror`).
  - `StegUI.startsteg(type: string, harInnhold: boolean): string` – første steg, eller steg nr. 2 når `harInnhold`.
  - `StegUI.gyldig(type: string, stegId: string | undefined): string` – `stegId` om det finnes for typen, ellers `startsteg(type, false)`.

- [ ] **Step 1: Skriv `test/stegprove.js`** (samme `paastand`-stil som `test/makinprove.js`):
  - hver type i `STEG` har ≥ 1 steg, unike `id`-er, og siste steg har `id === 'rapport'` (unntatt `punkt`, som har ett steg `punkter`);
  - `ror` har id-ene `['hent','rett','groft','rapport']`, `rorplan` `['trase','kummer','groft','rapport']`, `rorskisse` `['trase','rapport']`, `veg` `['linje','hoyder','mal','masser','rapport']`, `tomt` `['tomt','hoyder','masser','rapport']`, `tin` `['hent','terreng','rapport']`;
  - `typeAv({ubestemt:true,punkt:false,anlegg:{type:'veg'}}) === null`, `…punkt:true… === 'punkt'`, `{type:'ror',ror:{plan:{skisse:true}}}` → `'rorskisse'`, `{type:'ror',ror:{makin:{}}}` → `'ror'`;
  - `startsteg('ror', true) === 'rett'`, `startsteg('veg', false) === 'linje'`;
  - `gyldig('ror', 'hoyder') === 'hent'`, `gyldig('veg', 'hoyder') === 'hoyder'`;
  - hver `data-steg`-verdi i `public/index.html` (les fila med `fs`, regex `data-steg="([^"]+)"`, del på mellomrom) er `alltid` eller et steg-id som finnes for minst én type.
- [ ] **Step 2: Kjør `node test/stegprove.js`** – ventet: FAIL (modulen finnes ikke).
- [ ] **Step 3: Skriv `ui-steg.js` med dataen og de tre funksjonene.** Hjelpetekstene er én setning hver, skrevet for en som er ny (f.eks. `rett`: «Klikk der rørene ikke skal henge sammen, og koble endene som hører sammen.»).
- [ ] **Step 4: Kjør `node test/stegprove.js`** – ventet: PASS, unntatt `data-steg`-sjekken som passerer trivielt (ingen merker ennå).
- [ ] **Step 5: Commit** `"Steg: stegene for hver anleggstype som data"`

### Task 4: Stegpanelet, steglinja og ☰-menyen

**Files:**
- Modify: `public/index.html` – (a) i `.topp`: nytt `<nav id="steglinje" class="steglinje" aria-label="Steg"></nav>` etter `.modusbytte`; `.knapperad` med `knappNy`, `knappApne`, `knappRapport`, `knappPdf` flyttes inn i nytt `<div id="toppmeny" class="menypanel toppmeny skjult">` bak `<button id="knappMeny" class="knapp menyknapp" aria-expanded="false" aria-controls="toppmeny">☰</button>`; `knappLagre` og `knappSidepanel` står framme. (b) i `.kartpanel`: `<aside class="stegpanel">` foran `.kartflate`, med `<div id="steghjelp" class="steghjelp"></div>`, `.kartverktoy`-blokken (flyttet uendret, ~linje 645–703), `<div id="stegsnarveier" class="stegsnarveier"></div>`, `<div class="stegneste"><button id="stegNeste" class="knapp primaer"></button></div>`. (c) `data-steg` på hver knapp i `.kartverktoy` etter specen (flere verdier mellomromsdelt, f.eks. `verktoyGroftStrekning` = `groft`, `verktoyTrase` = `trase`, `verktoyFlytt` = `alltid`, `verktoyPlass` = `linje tomt`, `verktoySondering` = `mal masser`, `verktoyRorKart`/`verktoyUtsnitt` = `rapport`, `visTomtefargerBoks` = `hoyder masser`, `verktoyMaal`/`verktoyMaalTom`/`verktoyStikk*`/`knappAngre`/`knappGjorOm` = `alltid`). `<script src="js/ui-steg.js">` foran `app.js`.
- Modify: `public/js/ui-steg.js` – DOM-delen.
- Modify: `public/js/app.js` – `visAnleggsvelger()` siste linje før `const knapp = …`: `if (typeof StegUI !== 'undefined') StegUI.oppdater(this);`; koble `knappMeny` i oppsettet ved `knappSidepanel` (~linje 8570) med samme åpne/lukke-mønster som `anleggsknapp` (klikk utenfor og Escape lukker).
- Modify: `public/css/app.css` – ny blokk «stegskallet».
- Test: `public/js/nettlesertest.js` – ny gruppe `steg` (etter `panelhoder`), oppdatert `panelhoder`, og `kjor()` slår på `StegUI.visAlle(true)` før hver gruppe unntatt `steg`/`utseende`/`mobilbilde` og av etterpå.

**Interfaces:**
- Consumes: Task 3 (`STEG`, `typeAv`, `startsteg`, `gyldig`); `App.visFane(navn)`, `App.anlegg()`, `App.P`, `Kart.settModus('rediger')`, `Kart.modus`, `Kart.stikkpunkter()`.
- Produces:
  - `StegUI.oppdater(app): void` – regner type, bygger steglinja (knapper `.stegknapp[data-steg-id]`, `aria-current="step"` på aktivt, `.besokt` med ✓), setter `.rute[data-steg-type]` og `.rute[data-steg-aktiv]`, fyller `#steghjelp`, `#stegsnarveier` og `#stegNeste` («Neste: {navn} →», skjult på siste steg). Skjuler `#steglinje` når type er `null`.
  - `StegUI.tilSteg(id: string): void` – `Kart.settModus('rediger')` hvis `Kart.modus !== 'rediger'`, lagrer id i `StegUI._aktivt[anleggId]`, merker steget besøkt, `App.visFane(steg.fane)` hvis satt, åpner panelet hvis satt (Task 5), kaller `oppdater`.
  - `StegUI.aktivt(): string | null`, `StegUI.visAlle(paa: boolean): void` (klassen `.alle-steg` på `.rute`).
- CSS-regelen: `.rute[data-steg-aktiv]:not(.alle-steg) .stegpanel [data-steg]:not([data-steg~="alltid"])` skjules, og vises igjen med én regel per steg-id: `.rute[data-steg-aktiv="rett"] .stegpanel [data-steg~="rett"] { display: revert-layer }` (eller tilsvarende) – `.skjult` (`!important`) vinner fortsatt, så `visAnleggsvelger`-reglene står over stegene.
- Layout pc: `.kartpanel` blir `display: flex; flex-direction: row`; `.stegpanel` `flex: 0 0 220px` (`200px` under 1200 px), loddrett: hjelp øverst, stegets verktøy som store knapper i full bredde, «alltid»-verktøyene i en fast rad nederst skilt med en tynn strek, `#stegNeste` helt nederst; `.kartflate` `flex: 1`. Steglinja: Barlow Condensed, nummer i firkant, rød 3 px understrek på aktivt steg.

- [ ] **Step 1: Skriv prøvegruppa `steg`** med disse sjekkene (bruk en ny veg, et `ror`-anlegg fra prøvefila som `rorImport` bruker, et Makin-anlegg som i `makinLaas`, og et nytt ubestemt prosjekt):
  - «steglinja er skjult før man har valgt» (`#steglinje.offsetParent === null` i ubestemt prosjekt uten punkt);
  - «Sett ut punkt gir ett steg» (sett et stikkpunkt → `.stegknapp`-ene har id-ene `['punkter']`);
  - «vegen har fem steg» med id-ene i rekkefølge;
  - «hvert steg har minst ett synlig verktøy eller en snarvei» – for hver type og hvert steg: `StegUI.tilSteg(id)`, tell synlige `.stegpanel [data-steg]:not([data-steg~=alltid])` + `#stegsnarveier button` ≥ 1;
  - «✂ Bryt vises bare i Rett opp» (`verktoyRorBryt.offsetParent` er satt i `rett`, null i `groft`);
  - «stegbytte slår av verktøyet» (`verktoyRorBryt.click()`, `StegUI.tilSteg('groft')`, `Kart.modus === 'rediger'`);
  - «stegbytte endrer ingen høyder» (JSON av `App.anlegg()` før og etter `tilSteg` gjennom alle steg er lik);
  - «bytte anlegg gir gyldig steg» (veg i `masser` → bytt til rør → `StegUI.aktivt()` er et rør-steg; tilbake til vegen → `masser`);
  - «et besøkt steg får hake» og «alle steg kan trykkes» (klikk siste steg fra første – ingen `disabled`);
  - «Makin-anlegget henter med Makin-knappen» (i `hent`: `verktoyRorMakin` synlig, `verktoyRorImport` ikke);
  - «☰ åpner og lukker menyen, og Rapport ligger der» (`knappMeny.click()` → `#toppmeny` synlig og inneholder `#knappRapport`; Escape lukker);
  - «44 px i hvert steg» – med `data-peker="grov"`, for hvert veg- og rør-steg: alle synlige `button, input, select` i `.stegpanel` og `.topp` ≥ 43,5 px (samme måling som `panelhoder`).
- [ ] **Step 2: Kjør `Nettlesertest.kjor(['steg'])`** – ventet: feiler (ingen steglinje).
- [ ] **Step 3: Gjør markup-endringene i `index.html`.** Kjør `git log --oneline main -5` først; har den andre økta endret `.kartverktoy`, rebase før flyttingen.
- [ ] **Step 4: DOM-delen av `StegUI`, koblingen i `app.js`, CSS-blokken.**
- [ ] **Step 5: Oppdater `panelhoder`**: `'og verktøyene ligger på kartflaten'` blir `'og verktøyene ligger i stegpanelet ved kartet'` med `!!document.querySelector('.kartpanel .stegpanel .kartverktoy')`. Legg inn `visAlle`-håndteringen i `kjor()`.
- [ ] **Step 6: Kjør `node test/stegprove.js` og `Nettlesertest.kjor(['steg','panelhoder','grensesnittbredder','paneler','rorArbeidsbilde','makinLaas','planNyttAnlegg','flereAnlegg'])`** – ventet: 0 feil. Feiler en eldre sjekk fordi en knapp nå står i menyen eller stegpanelet, rettes sjekken bevisst og årsaken skrives i commit-meldingen.
- [ ] **Step 7: Commit** `"Steg: steglinje, stegpanel og ☰-meny – samme knapper, ett steg om gangen"`

### Task 5: Skuffen og fanene følger steget

**Files:**
- Modify: `public/js/ui-steg.js`, `public/css/app.css`
- Test: `public/js/nettlesertest.js` (`steg`-gruppa)

**Interfaces:**
- Consumes: `.rute`-klassene `stor-kart`/`stor-profil`/`stor-tverr`/`stor-tomt`/`stor-ror`/`stor-tin` som ⤢ setter i dag.
- Produces: `StegUI.skuff(apen: boolean): void` – klassen `.skuff-lukket` på `.rute`; når den står, krymper radene for profilpanelene til panelhodets høyde (`grid-template-rows` for hver modus får `auto` i stedet for `minmax(…)`), og innholdet i panelene skjules – panelhodene med knappene står. En ny knapp `#knappSkuff` (▾/▴, `aria-expanded`) i hvert panelhode for profil-, tomt-, rør- og tinpanelet, først i hodet.

- [ ] **Step 1: Sjekker i `steg`**: «Høyder åpner skuffen» (`tilSteg('linje')`, `skuff(false)`, `tilSteg('hoyder')` → ikke `.skuff-lukket`, og `App`s aktive fane er `hoyder`); «et annet steg lar skuffen være» (`skuff(false)`, `tilSteg('rapport')` → fortsatt lukket); «lukket skuff gir kartet plassen» (kartflatens høyde øker med minst 100 px når skuffen lukkes i 1440×900); «panelhodet er fortsatt én rad» (gjenbruk målingen fra `panelhoder` med lukket skuff); «⤢ virker med lukket skuff» (`stor-profil` viser profilen med innhold).
- [ ] **Step 2: Kjør** – ventet: feil.
- [ ] **Step 3: Implementer.** Steg med `panel` kaller `skuff(true)`; andre steg rører den ikke.
- [ ] **Step 4: Kjør `Nettlesertest.kjor(['steg','panelhoder','paneler','tverrprofil','tomt','rorProfil','triangulering'])`** – 0 feil.
- [ ] **Step 5: Commit** `"Steg: profilene ligger i en skuff som steget kan åpne"`

### Etappeslutt 2
- [ ] Rebase på main, `npm test`, full `Nettlesertest.kjor()` (0 feil), skjermbilder i 1440×900 av veg, tomt, rør (fra fil) og tegnede rør – ett per steg – til brukeren.

---

## Etappe 3 – nettbrett og mobil

### Task 6: `data-skjerm` og mobiloppsettet

**Files:**
- Modify: `public/js/ui-steg.js` (skjermvakta), `public/index.html` (mobilbaren `<nav id="mobilbar" class="mobilbar">` sist i `<main class="rute">`, knapper `data-vis="kart|profil|tverr|side"` med ikon over kort tekst: Kart, Profil, Tverr, Tall), `public/css/app.css` (erstatt `@media (max-width: 1000px)`- og `900px`-blokkene for `.rute`/`.topp` med regler på `html[data-skjerm=…]`; behold `med-side`-oppførselen for ◧)
- Test: `public/js/nettlesertest.js` (ny gruppe `mobilbilde`)

**Interfaces:**
- Produces: `StegUI.skjerm(): 'pc'|'nettbrett'|'mobil'` (≥ 1000 / 700–999 / < 700 px, regnet fra `innerWidth`), satt som `document.documentElement.dataset.skjerm` ved last og `resize`; prøvene kan overstyre med `StegUI.tvingSkjerm(navn | null)`. `StegUI.mobilVis(navn: 'kart'|'profil'|'tverr'|'side')` setter `.rute[data-mobilvis]`.
- Oppførsel:
  - **nettbrett**: steglinja i toppen; `.stegpanel` 180 px med ikon og kort tekst; sidepanelet er skuffen fra høyre via ◧ (dagens `med-side`); `.rute` viser én flate om gangen etter `data-mobilvis`, mobilbaren nederst. «Tverr» vises bare for veg.
  - **mobil**: topp = logo, prosjektnavn, `anleggsknapp`, ☰ (Lagre flyttes inn i `#toppmeny` sammen med de andre – klonet ikke, flyttet med `appendChild` av `StegUI` når skjermen er `mobil`, og tilbake ellers); steglinja som en egen rad med nummerbrikker, bare aktivt steg med navn; `#statuslinje` som tynn linje over bunnskuffen; `.stegpanel` blir en bunnskuff over kartet (`position: absolute`, 2 kolonner, maks 45 % av høyden, dras/trykkes opp og ned med et grep øverst); `#kartlagpanel`, `#tegningpanel`, `.menypanel` og dialogen fullskjerm med 44 px lukkeknapp.
- Steg med `panel` kaller `mobilVis(panel)` i nettbrett/mobil i stedet for `skuff(true)`.

- [ ] **Step 1: Skriv `mobilbilde`** – for `nettbrett` og `mobil` (via `tvingSkjerm`): «kartet fyller flaten» (kartflatens høyde ≥ 60 % av `innerHeight` i `mobilVis('kart')`); «én flate om gangen» (bare ett av kart/profil/tverr/side har `offsetParent` utenom mobilbaren); «mobilbaren har en knapp per flate og Tverr bare for veg»; «ingenting stikker ut til siden» (`document.documentElement.scrollWidth <= innerWidth`); «toppen er én rad på mobil» (`.topp` høyde ≤ 52 px uten steglinja); «44 px på mobil» (samme måling som `steg`, for alle synlige flater i hvert rørsteg); «Lagre ligger i menyen på mobil og tilbake på pc»; «en åpen dialog ligger over mobilbaren og kan lukkes» (åpne `RorUI`-dialogen eller «Skriv inn punkt», `#dialogLukk` er ≥ 44 px og over `#mobilbar` i z-rekkefølge med `elementFromPoint`). Til slutt `tvingSkjerm(null)`.
- [ ] **Step 2: Kjør `Nettlesertest.kjor(['mobilbilde'])`** – ventet: feil.
- [ ] **Step 3: Implementer** skjermvakta, mobilbaren og CSS-reglene.
- [ ] **Step 4: Kjør `Nettlesertest.kjor(['mobilbilde','steg','panelhoder','grensesnittbredder','paneler'])`** – 0 feil.
- [ ] **Step 5: Se på det med egne øyne** – i nettleserruta med `resize_window` 1024×768, 768×1024 og 375×812 (og 1440×900): veg, tomt og rør, hvert steg; ta skjermbilder. Rett det som ser trangt eller rotete ut.
- [ ] **Step 6: Commit** `"Skjerm: nettbrett og mobil – kartet får plassen, én flate om gangen"`

### Etappeslutt 3 og ferdig
- [ ] Rebase på main, `npm test`, full `Nettlesertest.kjor()` i 1440×900 – 0 feil (sist kjent 2008 ok før arbeidet; nye grupper kommer i tillegg).
- [ ] Skjermbilder i de fire størrelsene til brukeren, med en kort liste over hva som er flyttet og hva som er uendret.
- [ ] Gjennomgang av hele greina (superpowers:requesting-code-review) før brukeren spørres om merge/push.
