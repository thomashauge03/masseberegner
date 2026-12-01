# Kummer, pumpestasjoner og andre punkt i eksporten – design

## Hvorfor

SOSI-fila fra et innmålt røranlegg skal deles videre (kommune, byggherre).
I dag har den bare ledningene: kummer, ventiler, hydranter og det andre
sjåførene har målt som punkt, faller ut av SOSI, KOF, LandXML, DXF og
GeoJSON. Pumpestasjon kjennes ikke igjen. Eksporten må bli riktig.

## Mål

- Hver punktkode har en **type i eksporten**: Kum, Pumpestasjon, Ventil,
  Hydrant, Anboring, Muffe/skjøt, Bend, Grenrør/kryss, Endelokk/propp,
  Sluk/sandfang, Overgang – eller «Ikke i eksporten».
- Typen foreslås av koden (`Ror.punkttype`) og kan rettes i kodetabellen
  (kolonne «I eksporten»). En kode programmet ikke kjenner, er «Ikke i
  eksporten» til brukeren velger – fastmerker og kontrollpunkt havner ikke i
  fila ved en feil.
- SOSI: ett `.PUNKT` per punkt, `..OBJTYPE <Type>`, `..NAVN <kode>`, `..NØH`
  med de målte tallene i mm og fila sin sone. Ingenting regnet eller antatt.
- KOF (navn `P<nr>`, kode ≤ 8 tegn som `KUM`, `PUMPEST`), LandXML
  (`<CgPoints name="Punkt">`), DXF (punkt + tekst på lag per type) og GeoJSON
  (`Point` med type og kode) får punktene også.
- Pumpestasjon («pumpestasjon», «PST», «pumpekum», «pumpehus»), sluk og
  sandfang tegnes som punkt.

## Ikke-mål

- SOSI Ledning / kommunens VA-norm (trenger mottakerens krav; kun
  objekttype-tabellen må endres da).
- Sette ut pumpestasjoner for hånd. Tegnede anlegg endres ikke.

## Tilnærminger

1. **Typekolonne i kodetabellen, forslag fra koden (valgt).** Brukeren har
   siste ord, i tråd med «knapper, ikke automatikk».
2. Typen bare fra koden. Avvist: feil kode fra sjåføren gir feil fil uten
   noe å rette.
3. Type per punkt. Avvist: «Gi navn» dekker enkeltpunkt.

## Slik virker det

- `Ror.punkttype(kode)` → nøkkel eller `''`; `Ror.PUNKTTYPER` = nøkkel →
  { navn (i tabellen), objtype (SOSI/LandXML/GeoJSON), kof (≤ 8) }.
- Kodetabellen: `k.punkttype` (nøkkel eller `''`). Mangler feltet (gamle
  prosjekt), gjelder forslaget. Prosjektfila renser ukjente nøkler.
- `RorEksport.punktobjekter(app, res)`: for et innmålt anlegg (ikke plan,
  ikke skisse) punktene i `res.bygg.objekter` med en type – med x/y i
  regnesonen og o/n slik de står i fila.
- «Ingen rør å skrive» bare når det verken er rør eller punkt.

## Prøver

`test/roreksportprove.js`: punkttype-forslag, kodetabell-overstyring, SOSI
med `.PUNKT`/OBJTYPE/NAVN/NØH i mm, KOF/LandXML/DXF/GeoJSON har punktene,
«Ikke i eksporten» utelates, prosjektfila renser. Nettleserprøve: importer
syntetisk fil med kum og pumpestasjon, sett type i kodetabellen, ta ut SOSI.
