# Rør til Gemini VA (GML) – plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** En «Til Gemini VA (GML)»-eksport for innmålte røranlegg som følger Norsk Vann AsBuilt 2.2 og prøves mot skjemaet.

**Architecture:** Ren modul `public/js/geminigml.js` (kodelister, `mangler`, `gml`, `sikreGuid`), en dialog `public/js/ui-gemini.js` som lagrer i `a.ror.gemini`, og en knapp i Eksport-fanen. Testene prøver fila mot `test/skjema/Asbuilt-2.2.xsd` med en liten XSD-sjekker i Node.

**Tech Stack:** Vanilla JS uten byggesteg, Node-prøver uten avhengigheter, xmllint (Git for Windows) for full skjemaprøve under utvikling.

**Spec:** `docs/superpowers/specs/2026-12-07-gemini-va-gml-design.md`

## Global Constraints

- Navnerom `http://skjema.geonorge.no/SOSI/produktspesifikasjon/Norskvann-Asbuilt/2.2`, prefiks `app`; GML 3.2.1; UTF-8.
- srsName `http://www.opengis.net/def/crs/EPSG/0/5972|5973|5975` (UTM 32/33/35 + NN2000), `srsDimension="3"`; koordinater «øst nord høyde» slik de ble målt, i fila sin sone.
- Diametre og bredde i meter i fila; mm i dialogen.
- Bare lagrede verdier skrives. Mangler noe påkrevd: ingen fil, svaret lister hva.
- Ingen kundedata i repoet: alle prøvedata er oppdiktet.

## Review Focus

1. Elementrekkefølgen i hver objekttype – skjemaet er en `sequence`, feil rekkefølge avvises.
2. En kode uten innstillinger, eller en kum-kode uten kum-innstillinger: må stå i manglerlista, ikke gi en halv fil.
3. Tegn som må escapes i navn (`<`, `&`, `"`) – prosjektnavn og NOBB-felt.
4. Anlegg i UTM 33 der fila var i 32: koordinatene skal stå i fila sin sone og srsName følge den.
5. To eksporter etter hverandre: samme GUID for samme ledning og kum.

---

### Task 1: Skjemaet og XSD-sjekkeren

**Files:** Create `test/skjema/Asbuilt-2.2.xsd` (kopi fra Geonorge), `test/xsdsjekk.js`.

**Produces:** `sjekkMotXsd(xmlTekst, xsdTekst) → string[]` (tom liste = gyldig). Sjekker for elementer i `app`-navnerommet: at typen finnes, påkrevde barn (`minOccurs`), rekkefølgen i `sequence`, kodelister (enumerasjon eller `other: \w{2,}`), heltall/desimaltall/dato. GML-geometri sjekkes for `srsName`, `srsDimension` og antall tall.

- [ ] Skriv `test/geminiprove.js` del 1: sjekkeren avviser en fil med feil rekkefølge og en uten `identifikasjon`, og godtar en håndskrevet gyldig `VA_Vannledning`.
- [ ] Kjør `node test/geminiprove.js` – FEIL (sjekkeren finnes ikke).
- [ ] Skriv `test/xsdsjekk.js` til prøven går.

### Task 2: Modulen geminigml.js

**Files:** Create `public/js/geminigml.js`; Modify `test/geminiprove.js`, `package.json` (test-scriptet).

**Interfaces:**
- `GeminiGml.KODER` – kodelistene (bruk, materiale, høydereferanse, trykkforhold, trykklasse, ledningsform, funksjon, status, eiertype, målemetode, stedfestingsforhold, kumtype, kumform, kumkonstruksjon, konstruksjonsmateriale).
- `GeminiGml.innstillinger(app) → {prosjekt, ledning, kum, guid}` (tomme objekter når ingenting er lagret).
- `GeminiGml.mangler(app, res) → string[]`
- `GeminiGml.sikreGuid(app, res) → number` (antall nye; lagrer i `a.ror.gemini.guid`, nøkkel `l:<linje-id>` / `p:<punkt-id>`).
- `GeminiGml.gml(app, res) → string` (kaster med manglerlista når noe mangler).
- `GeminiGml.utenfor(app, res) → string[]` (punkt som ikke er kum og derfor ikke med).

- [ ] Prøver i `geminiprove.js` med et oppdiktet innmålt anlegg (vann, spillvann, overvann, to kummer, en ventil): uten innstillinger lister `mangler` prosjektfeltene og hver kode; med alt lagret er fila gyldig mot skjemaet; vann → `VA_Vannledning` med trykklasse, spillvann → `VA_Avløpsledning` med bruk `spillvann`; koordinatene står med tre desimaler slik de ble målt; diameter 110 mm → `0.11`; to eksporter gir samme GUID; ventilen står i `utenfor`; `<&"` i prosjektnavnet escapes.
- [ ] Kjør – FEIL.
- [ ] Skriv modulen til prøvene går. Legg `node test/geminiprove.js` i `npm test`.

### Task 3: Dialogen og knappen

**Files:** Create `public/js/ui-gemini.js`; Modify `public/index.html` (knapp `knappEksportGemini` etter SOSI, script-tag), `public/js/app.js` (koble knappen, vis bare for innmålt rør), `public/js/nettlesertest.js` (gruppe `geminiDialog`).

- [ ] Nettleserprøve: knappen synes for et innmålt røranlegg og ikke for veg; dialogen viser prosjekt, ledningskoder og kumkoder; «Lag fila» uten innstillinger gir manglerlista og ingen nedlasting; utfylt og lagret gir en `.gml` som er gyldig etter `xsdsjekk`-reglene (sjekket i prøven via `GeminiGml.mangler` tom og filinnholdet); innstillingene ligger i prosjektet etter lagring og angre.
- [ ] Bygg dialogen (forslag i skjemaet: ytre diameter = dimensjonen, bruk fra systemet; lagres først når brukeren trykker).

### Task 4: Full skjemaprøve og hele runden

- [ ] Lag en fil fra prøvefiksturen og prøv den med `xmllint --schema` mot det offisielle skjemaet (GML-skjemaene hentet til en mappe utenfor repoet).
- [ ] `npm test` og hele nettleserrunden grønn.
- [ ] Minne: ny fil om Gemini-eksporten.
