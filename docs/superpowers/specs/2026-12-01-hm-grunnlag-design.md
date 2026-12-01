# HM Grunnlag – nytt skall, steg for steg

Dato: 2026-12-01
Gjelder: grensesnittet i `public/` (`index.html`, `css/app.css`, `js/ui-*.js`, `js/app.js` der de bygger knapper og paneler)

## Hvorfor

Appen begynte som en masseberegner («Massekalk»), men dekker nå veg, tomt, rør (fra filer, fra Makin, tegnede og skisse), røroversikt, grøfter, stikkrenner, triangulering, 3D, rapport/PDF/eksport og tegning som underlag. Brukeren sier det slik:

- «Alt er kronglete, det føles ikke som en klar plan, ofte er ting inni hverandre – spaghetti.»
- Knapper og paneler er statiske, nedtrekkslistene ser ut som lette hvite bokser, og plassen brukes dårlig.
- Det er ikke brukervennlig for en som er ny.
- Navnet dekker ikke lenger hva appen er.
- De henter ofte rørfiler, så hver side og funksjon må tenkes gjennom.

Appen brukes av maskinførere og sjåfører i felt, ofte på iPad, også på mobil.

## Mål

1. **Nytt navn: HM Grunnlag.** HM-logoen (`public/bilde/hm-logo.png`) beholdes uendret; «Grunnlag» står ved siden av som appnavn.
2. **Steg for steg (layout A fra skissene).** Hver anleggstype får en fast rekkefølge av steg i en steglinje øverst. Et venstrepanel viser bare verktøyene til steget du står på, med store knapper, gruppenavn og én hjelpelinje om hva du gjør nå.
3. **Fritt å gå tilbake.** Stegene er ikke en tvangstrøye: alle steg kan trykkes når som helst, ingenting låses, ingenting regnes om eller slettes av at man bytter steg. «Neste: …» er bare et forslag. Et steg man har vært innom, får ✓ (= besøkt, ikke godkjent).
4. **Enhetlig utseende.** Alle `select`, `input`, faner, knapper og dialoger i samme mørke HM-stil (2 px kanter, firkantede hjørner, harde skygger, Barlow Condensed på titler). Ingen lyse standardbokser fra nettleseren.
5. **Responsivt.** PC, iPad liggende/stående og mobil. På mobil får kartet hele flaten, stegverktøyene ligger i en skuff nederst, profilene i en skuff som dras opp.
6. Alle funksjoner virker som før. `npm test` og `Nettlesertest.kjor()` er grønne.

## Ikke-mål

- Ingen endring i beregninger, filformater, eksport, lagring eller hva knappene gjør.
- Ingen ny funksjonalitet utover stegskallet.
- HTML-en bygges ikke om fra bunnen (det var alternativ 2, valgt bort).
- Repo-navn, Vercel-adresse og `package.json`-navn endres ikke (brukerens sak).

## Anti-mål (feil selv om det «virker»)

- En knapp mister koden sin, får ny id eller forsvinner uten å ha fått en plass i et steg.
- Noe som endrer høyder skjer automatisk ved stegbytte. Alt som endrer høyder ligger fortsatt på knapper.
- Lagrede prosjekter forsvinner fordi en lagringsnøkkel ble omdøpt.
- Stegene låser brukeren: man må fullføre et steg før man kommer videre.
- Kundedata (ekte navn, as-built-data) i commits, prøver eller skjermbilder.

## Rammer

- Vanilla JS uten byggesteg, Leaflet 1.9.4 fra unpkg, norsk kode og norske kommentarer.
- 44 px-flater med finger. Regelen henger på `html[data-peker="grov"]` og må fortsatt holde for alt som er synlig.
- Repoet er offentlig, push til main publiserer (Vercel). Brukeren ber selv om push.
- En annen økt jobber i `ui-ror.js`, `ror.js` og `index.html`. Sjekk `git log main` før hver etappe og rebase på main før merge. Hold endringene i `index.html` samlet og små.
- Lagringsnøkler med `massekalk` i navnet (`localStorage` `massekalk.*`, nøkler i `lager.js`, `tegningslager.js`, `makin.js`) **beholdes**. Bare tekst brukeren ser, endres.

## Tilnærminger som ble vurdert

| | Hva | Fordel | Ulempe |
|---|---|---|---|
| **1 Nytt skall rundt eksisterende knapper (valgt)** | Knappene beholder id, tekst og handler. Hver får `data-steg`. Ny `ui-steg.js` lager steglinja og filtrerer. Verktøylinja flyttes som én blokk inn i et venstrepanel. Resten er CSS. | Minst risiko, minst kollisjon med den andre økta, færrest prøver må endres | HTML-en under blir ikke vesentlig renere |
| 2 Bygge HTML-en på nytt | Ny struktur for alle paneler | Renest kode | Stor diff i fil som redigeres parallelt, fare for at knapper mister kode, mange prøver må skrives om |
| (Layout B kart først / C dagens ryddet) | Vurdert som layout, ikke byggemåte | B gir mest plass, C minst risiko | B har ingen rekkefølge for nye brukere, C løser ikke «kronglete» |

Brukeren valgte layout A med fri navigering, og byggemåte 1.

## Stegene per anleggstype (godkjent av brukeren)

Typene kommer fra `App.erTomt() / erRor() / erPlan() / erSkisse() / erTin()` og `anlegg().ror.makin`. Synlighetsreglene i `App.visAnleggsvelger()` (hvilke knapper som finnes for hvilken type) **beholdes**; steget er et ekstra filter oppå: en knapp vises når den ikke er `skjult` OG hører til aktivt steg (eller til «alltid»).

### Rør fra filer / fra Makin (`ror && !plan`)
1. **Hent** – `verktoyRorImport` / `verktoyRorMakin`, fanen Koder (`rorkoder`). Ny fil kan hentes fra hvilket som helst steg (se «Alltid»).
2. **Rett opp** – `verktoyRorBryt`, `verktoyRorKoble`, `verktoyRorNavn`, `verktoyRorEndre`, `verktoyRorRett`, `verktoyRorPunkt`, `verktoyRorAv`, `verktoyRorObjekt`. Fanen Rør.
3. **Grøft** – `verktoyGroftStrekning`, `verktoyGroftSammen`; rørpanelet (profil/3D) i skuffen.
4. **Rapport** – `verktoyRorKart`, `verktoyUtsnitt`, fanen Eksport, Rapport/PDF.

### Tegnede rør (`plan && !skisse`)
1. **Tegn trase** – `verktoyTrase`, `verktoyTraseFil`
2. **Kummer og fall** – `verktoyKum`, `verktoySnu`
3. **Grøft** – som over
4. **Rapport** – som over

### Rørskisse (`skisse`)
1. **Tegn** – `verktoyTrase`, `verktoyTraseFil`
2. **Rapport** – `verktoyRorKart`, `verktoyUtsnitt`, Eksport

### Veg
1. **Tegn linje** – `verktoyTegn`, `verktoyFlytt` (Rediger), `verktoyPlass`, `verktoyStikkrenne`. Fanen Linje.
2. **Høyder** – lengdeprofilpanelet med `knappRettOpp`, `knappGjorLovlig`, `knappForeslaProfil`, `knappBalanser`, `knappOptimaliser`, `knappUtenSprengning`; fanen Høyder (inkl. PDF-høyder), `knappKontroller`.
3. **Vegmal og grunn** – fanene Vegmal og Grunnforhold, `verktoySondering` (Fjellpunkt).
4. **Masser** – fanen Masser, tverrprofil og 3D.
5. **Rapport** – fanen Eksport, Rapport, PDF.

### Tomt
1. **Tegn tomt** – `verktoyTomt`, `verktoyFlytt`, `verktoyPlass`
2. **Høyder** – tomtpanelet: `tm_kote`, `tm_foreslaKote`, `tm_balanser`, `tm_utenSprengning`; fanen `tomthoyde`
3. **Mal og masser** – fanen `tomtemal`, `tm_utskiftingDybde`, `verktoySondering`, tverrprofil/3D, fanen Masser
4. **Rapport** – Eksport, Rapport, PDF

### Triangulering (`tin`)
1. **Hent punkter** – filvalg (TinUI)
2. **Se terrenget** – tinpanelet (Punkter, 3D Før/Endring/Etter)
3. **Rapport** – Eksport, Rapport, PDF

### Alltid tilgjengelig (fast stripe nederst i venstrepanelet / i «Mer» på mobil)
`verktoyMaal`, `verktoyMaalTom`, `verktoyStikk`, `verktoyStikkSkriv`, `verktoyStikkFlate`, kartlag (`kartlagpanel`), tegning som underlag (`tegningpanel`), søk (`sokefelt`), `knappAngre`, `knappGjorOm`, Lagre, fanen Forklaring.

### Paneler og faner per steg
- Hvert steg har en «hovedfane» i sidepanelet (over). Stegbytte velger den fanen, men alle fanene for typen er fortsatt trykkbare – brukeren kan åpne hvilken fane som helst.
- Profilpanelene (lengde, tverr, tomt, rør, tin) flyttes ikke ut av DOM. De ligger i et nedre område («skuff») som kan felles sammen og dras større. Stegene «Høyder»/«Grøft»/«Masser»/«Se terrenget» åpner skuffen med riktig panel; andre steg lar den stå slik brukeren satte den.

## Hvordan det bygges

### Etappe 1 – designretning og rebrand
- `app.css`: samle fargene/avstandene i tokens som finnes (`--hm-*`, `--flate*`, `--kant*`); legg til felles stil for `select`, `input[type=number|text]`, `textarea`, faner, dialoger, listebokser og `.minivalg` så alle følger mørk/lys modus. Lys modus beholdes.
- Navnet: «HM Grunnlag» i `<title>`, `.merke .navn`, rapport/PDF-topp og -bunn, og der eksporterte filnavn eller tekster sier «Massekalk» til brukeren (f.eks. «Tegnet i Massekalk» → «Tegnet i HM Grunnlag»). Lagringsnøkler og `makin.js` sin klient-id beholdes.
- Prøver som sjekker den gamle teksten, oppdateres bevisst.

### Etappe 2 – stegskallet, verktøylinje og paneler
- **Ny `public/js/ui-steg.js`** (eget objekt `StegUI`): definerer stegene per type som data (tabellen over), bygger steglinja i toppen, holder `aktivtSteg` per anlegg (i minnet; lagres gjerne i prosjektets UI-tilstand, men ikke i beregningsdata), og setter `data-steg-aktiv` på `.rute`. Hvilke knapper som vises per steg styres av `data-steg="…"` på knappene + CSS, ikke ved å flytte knapper rundt i JS.
- Kalles fra `App.visAnleggsvelger()` (én linje) så stegene følger anleggsbytte.
- **`index.html`**: `.kartverktoy`-blokken (linje ~645–702) flyttes som én blokk inn i et nytt `<aside class="stegpanel">` til venstre for kartet; knappene får `data-steg`. Ellers små endringer.
- **Hjelpelinja** per steg: én kort tekst i steg-dataen. Når et verktøy er aktivt, viser statuslinja som i dag.
- Ingen automatikk: stegbytte bytter bare hva som vises og hvilken fane/skuff som er åpen. Aktivt kartverktøy avsluttes som om brukeren trykket Esc.
- Prøven `kartet har ikke panelhode` / `verktøyene ligger på kartflaten` endres bevisst til å sjekke `.stegpanel .kartverktoy`. Prøver som klikker knapper i et annet steg enn det aktive: en hjelper `this.tilSteg('…')` i Nettlesertest, eller `StegUI.visAlle` under prøven der synlighet ikke er det som prøves. 44 px-prøven måler bare synlige flater og skal holde for hvert steg; den utvides til å gå gjennom alle stegene for én type.

### Etappe 3 – nettbrett og mobil
- **PC / iPad liggende (≥ 1000 px):** steglinje i toppen, venstrepanel ~220 px, kart, sidepanel til høyre (kan felles inn med ◧ som i dag), skuff nederst.
- **iPad stående (700–1000 px):** venstrepanel blir smalere (ikon + kort tekst), sidepanel blir en skuff fra høyre over kartet.
- **Mobil (< 700 px):** topp med logo, prosjektnavn og ☰ (Ny, Åpne, Lagre, Rapport, PDF, anlegg). Steglinje som nummererte brikker med bare aktivt stegs navn. Kartet fyller flaten. Stegverktøyene i en bunnskuff (2 kolonner, 44 px+). Profiler og sidepanel som fullskjerms skuffer.
- Sjekkes i 1440×900, 1024×768, 768×1024 og 375×812.

### Prøving etter hver etappe
`npm test` og full `Nettlesertest.kjor()` i 1440×900 (oppskrift i minnet «nettlesertest-oppskrift»: egen port fra worktree, rAF-overstyring, polle i ≤ 35 s). Sist kjent: 2008 ok, 0 feil. Etappe 3 i tillegg skjermbilder i de fire størrelsene.

## Avklaringer etter gjennomlesing (mine valg – brukeren kan rette dem)

1. **Stegene filtrerer bare venstrepanelet** (verktøyene som i dag ligger i `.kartverktoy`). Knapper inne i profilpanelene (`knappRettOpp` … `knappUtenSprengning`, `vipAvstand`, `kVerdi`, `tm_*`) og i fanene (`knappKontroller`, eksportknappene, `h_*`) får **ikke** `data-steg` og står alltid der de står i sitt panel. Steget bestemmer bare hvilket panel/hvilken fane som åpnes. Da ser et panel aldri halvtomt ut, uansett steg.
2. **En kontroll uten `data-steg` er alltid synlig** (styrt av `visAnleggsvelger` som før). `verktoyFlytt` (Rediger, standardverktøyet) merkes `alltid` og står i den faste stripa – det er også verktøyet man faller tilbake til når et steg byttes. `visTomtefargerBoks` står i Tomt-stegene «Høyder» og «Mal og masser».
3. **Skuffen beholder dagens stablede rutenett.** Lengde- og tverrprofil står fortsatt over hverandre for veg, og `stor-*` / `uten-side`-variantene og ⤢ virker som i dag. Skuffen kan felles sammen til bare panelhodene. På mobil blir skuffen fullskjerm med ett panel om gangen og faner mellom dem.
4. **Toppen på mobil:** `statuslinje` er alltid synlig (en tynn linje over bunnskuffen), fordi det er der verktøyene sier hva du skal gjøre. `nokkeltal` skjules under 820 px som i dag, og tallene finnes i Masser-fanen.
5. **Før typen er valgt** (`P.ubestemt`): steglinja er skjult, og «Hva skal du regne på?»-boksen er det eneste valget, som i dag. Et prosjekt som bare er «Sett ut punkt», får ett steg, **Punkter**, med stikkverktøyene.
6. **Aktivt steg lagres bare i minnet**, per anlegg-id. Ingen endring i prosjektfila. Ved åpning av et anlegg med innhold starter man på steget etter Hent/Tegn, ellers på steg 1.

## Overlatt til den som bygger

- Nøyaktig piksel- og typografiskala, ikonvalg (behold dagens tegn/emoji der de finnes), animasjon av skuffer (respekter `prefers-reduced-motion`).
- Om aktivt steg huskes mellom økter (anbefalt: per anlegg i UI-tilstanden, aldri i beregningsdata).
- Detaljer i hvordan dialoger og `kartlagpanel`/`tegningpanel` plasseres på mobil, så lenge de blir fullskjerms/skuffer og 44 px holder.
