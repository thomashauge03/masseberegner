# Tegning som underlag i kartet – design

Dato: 2026-11-25

## Hvorfor

Når vi måler masser, vil vi ha den prosjekterte tegningen liggende over kartet
som en **siktepinne**: man skal kunne se hvor muren, plassen eller grøfta skal
ligge, og hvor man har tenkt å måle. Tegningene kommer stort sett som **PDF**
fra rådgiverne (landskapsplan, VA-plan, situasjonsplan), ikke som DWG/DXF.
Tegningen er bare en skisse. Den skal aldri brukes som tall.

## Hva en slik PDF faktisk inneholder

Undersøkt på en ekte landskapsplan fra AutoCAD 2025 (A0, 1:200). Selve fila
ligger ikke i repoet, fordi repoet er offentlig.

- **Vektor, ikke bilde.** Over 100 000 streker og bare noen få innfelte bilder.
  Tegningen blir skarp uansett hvor langt man zoomer inn.
- **Ingen georeferanse.** `/VP` har bare en `/Measure /Subtype /RL` (en vanlig
  målestav), ikke `/GEO`. Tegningen har heller ikke rutenett eller
  koordinattekst.
- **Tegningshodet står som tekst**, også maskinlesbart i en egen streng:
  `#Bikubeegenskaper;…;Målestokk=1:200;Koordinatsystem=NTM sone 7;Hoydereferanse=NN2000;Arkformat=A0#`.
  Feltene *Gnr / Bnr*, *Oppdragsgiver* («… kommune») og vegnavn står også som
  vanlig tekst.
- **Nordpil.** I denne tegningen peker nord rett opp etter at `/Rotate 270` er
  tatt med.
- **Lag (OCG).** Grunnkartet ligger på egne lag med FKB-navn, for eksempel
  `…_NTM07|K--DI---05010--Bygning`, `…|K--DI---051--Veglenke`,
  `…|K--DI---07018--Vegdekkekant` og `…|K--DI---Høydekurve`. Ramme,
  tittelfelt og tegnforklaring ligger på lag som heter `AV_Ramme`,
  `AV_Tittelfelt…` og `AV_Tegnforklaring…`. Navnene varierer mellom
  rådgivere, men FKB-kodene (`05010`, `051` osv.) og ordene «Bygning» og
  «Veglenke» går igjen.

**Rutenettet vris.** Tegningen er i NTM sone 7 (midtmeridian 7,5°), mens kartet
er i Web Mercator. På Sørlandet (ca. 7,97° Ø, 58,27° N) er meridiankonvergensen
ca. (7,97 − 7,5)·sin 58,27° ≈ **0,4°**. Over 200 m blir det 1,4 m feil i
kanten hvis tegningen bare legges rett. Vridningen kan regnes ut nøyaktig når
koordinatsystemet er kjent.

## Mål

- En knapp **«Tegning…»** ved kartlagene, tilgjengelig i alle moduser. Den
  åpner et panel der man velger en PDF og eventuelt hvilken side.
- Tegningen vises som et lag over kartet, med **glidebryter for
  gjennomsiktighet** og **av/på**.
- Brukeren velger mellom **tre måter å plassere tegningen på**. Det var
  brukerens valg 2026-11-25 at alle tre skal finnes:
  - **A – Omtrent, så dra.** Programmet leser målestokk og koordinatsystem fra
    tegningshodet og regner ut størrelse og vridning. Det legger tegningen
    omtrent riktig ut fra gnr/bnr eller stedsnavn. Brukeren drar den på plass.
  - **B – To punkter.** Brukeren klikker to punkter på tegningen og de samme to
    punktene i kartet. Tegningen legger seg der, med flytting, vridning og
    skalering.
  - **C – Automatisk.** Programmet sammenligner tegningens egne
    grunnkartlag (bygninger og veglenker) med åpne kartdata. Det legger
    tegningen der den passer best og sier hvor godt den passer.
- Etter A eller C kan brukeren alltid finjustere med B, og alltid dra.
- Plasseringen **lagres med prosjektet**, så tegningen ligger på samme sted
  neste gang.

## Ikke-mål

- Tegningen **endrer aldri høyder, masser eller noe annet i beregningen**.
  Den er et bilde å se på (jf. regelen om at alt som endrer høyder skal ligge
  på knapper).
- Ingen lesing av høydetall, koter eller streker fra tegningen til data i
  denne omgangen.
- Ingen DWG/DXF.
- Ingen visning i 3D-visningen.

## Anti-mål (feil selv om det virker)

- At C legger tegningen et sted **uten å si fra** at den er usikker. En feil
  plassering som ser riktig ut er verre enn ingen plassering.
- At kundens tegning havner i git, i en test eller på en tjeneste utenfor
  nettleseren. Repoet er offentlig, og push til `main` publiserer.
- At tegningen gjør kartet tregt å dra og zoome.

## Avgrensninger

- PDF-en leses og tegnes **i nettleseren**. Selve fila sendes aldri til
  serveren eller til tredjepart. C sender bare et utsnitt (bbox) i forespørsler
  om åpne kartdata.
- Prøvene bruker en **syntetisk PDF** som lages i testen, aldri en ekte
  tegning.
- Leaflet 1.9.4 fra unpkg, som i dag. `L.imageOverlay` kan ikke vri bilder.

## Måter vi vurderte

Det handlet om hvordan tegningen skal plasseres. Brukeren ville ha **alle
tre**, valgbare:

| | Hva brukeren gjør | Fordel | Ulempe |
|---|---|---|---|
| A | Drar én gang | Raskt, virker selv om automatikken bommer | Må dras for hver tegning |
| B | Fire klikk | Enkelt å lage, retter skala og vridning | Mest klikking |
| C | Ingenting | Raskest når det treffer | Mest arbeid å lage, kan bomme på nye felt og tomter med få hus |

Brukeren ønsket først at programmet skulle «kjenne igjen hvor i kommunen» det
er, så C er den brukeren egentlig så for seg. A og B er sikkerhetsnettet.

## Hvordan

### Lese og tegne PDF-en

- **pdf.js** (Mozilla) fra CDN, på samme måte som Leaflet. Det tegner
  vektorinnholdet til et lerret og kan slå lag (OCG) av og på.
  `PdfImport` i `public/js/pdfimport.js` leser kurver til lengdeprofiler og er
  ikke laget for å tegne hele sider. Det får stå som det er.
- **Lag som skjules når tegningen vises:** lag som begynner på `AV_` eller
  heter noe med *Ramme/Tittelfelt/Tegnforklaring/Revisjon*. Ellers ligger
  tegnforklaringen og tittelfeltet midt i kartet. *(Min avgjørelse.)*
- **Tegnes én gang** til et lerret med **høyst 4096 px på lengste side**. Et
  A0-ark i 1:200 er ca. 238 m, og 4096 px gir da ca. 6 cm per piksel. Det
  holder godt for en skisse og ligger under grensen på ca. 16,7 MP som iPad og
  iPhone har for lerreter. Med flere tegninger blir det ca. 50 MB per tegning.
  Det som vises i kartet er dette bildet. Kartet tegner altså ikke PDF-en på
  nytt når man drar. *(Min avgjørelse, for anti-målet om fart og for at det
  skal virke på nettbrett ute.)*
- **Ingen lagliste for brukeren** i denne omgangen. Bare regelen over skjuler
  lag automatisk. *(Min avgjørelse.)*

### Lese tegningshodet

- Først `#Bikubeegenskaper;…#`-strengen, deretter vanlig tekst. Felt som
  trengs: målestokk (`1:200`), arkformat, koordinatsystem (`NTM sone N`,
  `NTM7`, `UTM sone 32/33/35`, `EUREF89 UTM32`, `UTM 32N`, `UTM zone 33`;
  «sone/zone» og N bak er valgfrie, og bare UTM 32/33/35 og NTM 5–30 godtas),
  gnr/bnr og kommune (alle ordene med stor forbokstav foran «kommune», så
  «Nordre Eksempel kommune» gir «Nordre Eksempel»; kommunenummeret krever et eksakt
  navn i kommuneinfo, ellers brukes ikke eiendommen).
- Mangler målestokk eller koordinatsystem, kan ikke A regne ut størrelse og
  vridning. Da sier panelet fra og anbefaler B (C trenger begge).

### Koordinater

- Plasseringen er en **likedannethet** fra tegningens punkter (PDF-enheter, 1/72
  tomme) til kartets koordinater: flytting, vridning og én skala.
- **Lagres i tegningens eget koordinatsystem** (for eksempel NTM 7) når det
  er kjent, ellers i UTM-sonen prosjektet bruker. NTM er transversal Mercator
  med k = 1, x₀ = 100 000 og y₀ = 1 000 000, breddegrad i origo 58°, og
  midtmeridian (sone + 0,5)°. `geo.js` har bare UTM i dag. Den
  transversale Mercator-koden der må få parametre for midtmeridian, k₀, x₀
  og y₀, så den kan brukes til begge.
- Vridningen mot kartet kommer av seg selv ved at tegningens fire hjørner
  regnes om til lengde/bredde.

### Vise tegningen i kartet

- Et eget Leaflet-lag (`TegningLag`) som legger bildet i en egen pane og
  plasserer det med en CSS-`matrix()` beregnet fra de fire hjørnene i
  skjermpiksler. Det oppdateres ved zoom og flytting. Et vridd bilde er
  nesten et parallellogram i dette utsnittet, så en affin matrise holder.
- `pointer-events: none`, unntatt mens man drar eller klikker punkter.
- Glidebryter 0–100 % gjennomsiktighet, standard 60 %. Av/på.
- **Flere tegninger:** hver får egen linje i panelet med av/på,
  gjennomsiktighet, plassering og slett. *(Min avgjørelse, fordi man ofte har
  både landskapsplan og VA-plan.)*

### A – Omtrent, så dra

1. Størrelse ut fra målestokk. Vridningen kommer fra koordinatsystemet.
2. Omtrentlig plassering, i denne rekkefølgen:
   - **gnr/bnr og kommune** mot Kartverkets eiendomstjeneste
     (`ws.geonorge.no/eiendom/v1/geokoding` eller adressetjenesten med
     `gardsnummer`/`bruksnummer`). Tegningens midtpunkt legges på eiendommen.
   - Ellers **stedsnavn/vegnavn** fra tegningen gjennom `api/sok.js`.
   - Ellers midt i det kartutsnittet som vises nå.
3. Brukeren trykker A og drar tegningen med musa eller fingeren. Størrelsen
   ligger fast. A slås ikke på av seg selv når fila åpnes, og slås av når et
   verktøy i kartet velges (`Kart.settModus`), så klikkene går til verktøyet.
4. **Vri for hånd:** knapper for å snu 90° og et vrihåndtak for fri vridning.
   De trengs for tegninger som er lagt skrått på arket, så nord ikke peker
   rett opp. Programmet leser ikke nordpila. *(Min avgjørelse.)*

### B – To punkter

- Brukeren klikker punkt 1 og punkt 2 på tegningen, deretter de samme i
  kartet. Tegningen vises i et eget forstørret vindu mens man klikker på den,
  så man kan treffe et hushjørne.
- Regner ut flytting, vridning og skala. **Skalaen sammenlignes med
  tegningshodet:** avviker den mer enn 2 %, vises det som en advarsel («Punktene
  gir 1:207, tegningen sier 1:200 – sjekk punktene»). Plasseringen brukes
  likevel.
- B kan også brukes som finjustering etter A eller C.

### C – Automatisk

1. **Finne grunnkartlagene i PDF-en:** OCG-er der navnet inneholder `05010`,
   `Bygning`, `051--Veglenke` eller `Veglenke`. Brukes `Bygningslinje` eller
   `Takkant`, er det greit, men `Bygning` foretrekkes. Finnes ingen slike lag,
   sier C fra og foreslår A.
2. **Tegne bare de lagene** til et svart-hvitt lerret i fast målestokk, for
   eksempel 0,5 m per piksel ut fra tegningshodet.
3. **Hente åpne kartdata** rundt den omtrentlige plasseringen. Søkeområdet er
   eiendommens utstrekning (eller stedsnavnets punkt) pluss 300 m, og aldri
   større enn 2 × 2 km. Har brukeren dratt tegningen selv, brukes den
   plasseringen. **Midten av kartutsnittet teller ikke** som omtrentlig
   plassering. Da sier C fra og ber brukeren dra tegningen omtrent på plass
   først. *(Min avgjørelse, for anti-målet om feil plassering som ser riktig
   ut.)* Kartdataene som hentes:
   - veglenker fra **NVDB API les v4** (`nvdbapiles.atlas.vegvesen.no`, åpner
     for CORS)
   - bygninger fra **OpenStreetMap (Overpass)**, `way["building"]` i bbox.

   Begge tegnes til et lerret i samme målestokk.
4. **Søke etter beste treff:** avstandskart (distance transform) av
   kartdataene. Prøv vridning i området rundt den utregnede (±1° i steg på
   0,1°) og flytting over hele søkeområdet. Gi poeng etter gjennomsnittlig
   avstand fra tegningens strekpiksler til nærmeste kartstrek. Vridningen
   tar utgangspunkt i den som gjelder nå. Er tegningen ikke vridd for hånd,
   prøves i tillegg de fire 90°-stillingene. Skrå ark som ikke er vridd
   omtrent riktig, finner C ikke. Dette gjøres
   grovt først og fint etterpå, og i en Web Worker så siden ikke fryser.
5. **Si hvor godt det passer:** vis «God / Usikker / Fant ikke» ut fra poeng og
   hvor mye bedre beste treff er enn nest beste. Ved *Usikker* blir tegningen
   lagt, men panelet ber brukeren sjekke og eventuelt bruke B. Ved *Fant ikke*
   blir tegningen liggende etter A.
6. Mangler koordinatsystem i tegningshodet, eller mangler omtrentlig
   plassering, sier C fra i stedet for å lete i hele kommunen.

### Lagring

- Med prosjektet (`Lager`, IndexedDB): selve PDF-en (byte), side, hvilke lag som er
  skjult, plasseringen (hjørnene i tegningens koordinatsystem), gjennomsiktighet og
  av/på.
- I reservelageret (localStorage, ca. 5 MB grense) lagres **bare
  plasseringen**. Ved åpning ber panelet om å få fila på nytt og kjenner den
  igjen på filnavn og størrelse.
- Prosjekteksport (`Lager.eksporter`) tar med PDF-en, så en kollega får
  tegningen på plass. *(Min avgjørelse.)* «Eksporter alle» legger hver PDF
  én gang øverst i samlefila (`_tegningsfiler`), og fila bygges av biter.
- Slett tar tegningen ut av prosjektet, men bytene blir liggende, så Angre
  får PDF-en tilbake. Bytene som ingen lagret prosjekt, prosjektet som står
  oppe eller angrelista bruker, ryddes når programmet starter og når et
  prosjekt åpnes – aldri når prosjektlisten ikke lot seg lese.
- Bare ett bilde per tegning holdes mens siden er oppe (en blob-url, brukt av
  både kartlaget og lupa i B). PDF-dokumentet og bildet gis tilbake når
  tegningen tas ut av kartet.

## Overlatt til den som bygger

- Nøyaktig hvilken pdf.js-versjon og om worker-fila lastes fra CDN.
- Hvordan pane-et og CSS-transformen holdes i takt ved zoom-animasjon.
- Terskler for God/Usikker/Fant ikke i C. Disse kalibreres på syntetiske
  tegninger der fasiten er kjent.
- Om eiendomsoppslaget går direkte fra nettleseren eller gjennom en ny
  `api/`-funksjon som `api/sok.js` (CORS avgjør).
- Plass og ordlyd i panelet, i samme stil som kartlagspanelet i dag.

## Prøver

- Enhetsprøver: tolking av tegningshodet (Bikube-streng og vanlig tekst),
  NTM ↔ grader mot kjente punkter, topunkts-likedannethet, og
  skalaadvarselen.
- **Ingen nye npm-avhengigheter.** Node-prøvene tester matcheren på
  ferdigtegnede pikselrutenett: kjent fasit, forskjøvet 40 m og vridd 0,4°.
  Treffet skal være innenfor 0,5 m.
- C hele veien gjennom i nettleserprøven: en syntetisk PDF laget i testen,
  med et `Bygning`-lag og et `Veglenke`-lag tegnet fra kjente koordinater.
  Den matches mot de samme dataene, servert lokalt i stedet for fra
  NVDB/OSM.
- Nettleserprøven (`nettlesertest.js`): last den syntetiske PDF-en, plasser
  med A, B og C, lagre, last inn igjen og se at tegningen ligger på samme sted.
