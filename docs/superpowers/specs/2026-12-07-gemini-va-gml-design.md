# Rør til Gemini VA – GML etter Norsk Vann AsBuilt 2.2

Godkjent av brukeren 2026-12-07 («Yes, go ahead»).

## Hvorfor

Kommunen bruker Gemini VA og klarer ikke å lese SOSI-fila programmet lager.
Den har bare `..OBJTYPE Rørledning`, koden som navn og programmets egne ord
for type, dimensjon og materiale – ingen av feltene eller kodene Gemini VA
kjenner. Brukeren har ikke noen eksempelfil fra kommunen.

Volues egen innmålingsinstruks (v3.1, s. 27) sier at Gemini VA tar imot
`.gmi` (Gemini sitt eget format) og GML etter Norsk Vanns «Ledningsdata
AsBuilt – dataleveranse 4, versjon 2.2». SOSI står ikke på lista. `.gmi` er
ikke beskrevet offentlig. GML-formatet har et offentlig XSD-skjema på
Geonorge, og hver fil kan prøves mot det. Derfor GML.

## Mål

- En egen knapp «Til Gemini VA (GML)» i Eksport-fanen for et innmålt
  røranlegg. SOSI-eksporten er uendret.
- Fila følger `Norskvann-Asbuilt/2.2/Asbuilt.xsd` til punkt og prikke:
  GML 3.2.1, UTF-8, EUREF89 UTM 32/33/35 + NN2000 (EPSG 5972/5973/5975),
  `gml:FeatureCollection` med `gml:featureMember`.
- Ledninger blir `VA_Vannledning`, `VA_Avløpsledning` eller
  `VA_Overvannsledning` etter bruken brukeren har valgt. Kummer blir `VA_Kum`.
- Hvert objekt får en GUID som lagres i prosjektet, så en ny leveranse
  oppdaterer de samme objektene i Gemini VA.
- Testene prøver fila mot skjemaet.

## Ikke-mål

- `.gmi`, og LAGS-GML-fila Volue ber om i tillegg (polygon for kummer som
  ikke er runde, skråfoto).
- Ventiler, hydranter, pumpestasjoner og annet utstyr. De står i svaret som
  «ikke med i Gemini-fila».
- Tegnede anlegg (plan) og skisser – bare innmålte anlegg.

## Anti-mål

- Ingen verdier gjettes inn i fila. Programmet kan foreslå i skjemaet
  (ytre diameter fra dimensjonen, bruk fra systemet), men bare det brukeren
  har lagret, skrives ut.
- Ingen høyder endres. Koordinatene skrives slik de ble målt, i fila sin
  sone (som SOSI i dag), og høydereferansen er det brukeren sier ble målt.
- En fil som mangler påkrevd innhold, skrives ikke. Svaret sier hva som
  mangler og hvor.

## Utforming

**Lagring:** `a.ror.gemini = { prosjekt: {...}, ledning: { [kode]: {...} },
kum: { [kode]: {...} }, guid: { [objektnøkkel]: guid } }`.
Kodetabellen røres ikke – den er bred nok fra før.

**Dialogen «Til Gemini VA»** (åpnes fra knappen) har tre deler:

1. Prosjekt: prosjektnavn, anleggsår, datafangstdato, eiertype (+ navn),
   status, målemetode, målemetode høyde, nøyaktighet (cm), stedfestingsforhold.
2. Ledningskodene (én rad per kode som er ledning og med): bruk
   (vann/spillvann/fellesavløp/overvann), materiale (Norsk Vanns liste),
   ytre og indre diameter (mm i skjemaet, meter i fila), trykkforhold
   (selvfall/trykk), trykklasse (vann), høydereferanse, ledningsform,
   funksjon, NOBB-nummer eller «ukjent».
3. Kumkodene (punktkoder med type Kum): kumtype, kumform, bredde (mm),
   konstruksjon, konstruksjonsmateriale, stige (ja/nei), kumbruk (vann,
   spillvann, overvann, felles), høydereferanse.

«Lagre» lagrer det som står. «Lag fila» lagrer og eksporterer, eller lister
det som mangler.

**Modulen** `public/js/geminigml.js` (ren, uten DOM): `mangler(app, res)`
og `gml(app, res)`; kodelistene som konstanter.

## Hva er overlatt til den som bygger

Rekkefølgen på elementene følger skjemaet (alfabetisk, slik ShapeChange
skrev det). Testen prøver fila mot XSD-en med `xmllint` når den finnes, og
gjør ellers egne sjekker av rekkefølge og påkrevde felt.
