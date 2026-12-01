# Gi navn til en del av en ledning – design

## Hvorfor

Sjåfører har målt inn deler av vannledninger med feil navn (kode), og noen
ganger med samme navn som en annen ledning. Da trekkes de to som én, eller
en bit havner i feil ledning. Brukeren må kunne ta en del av en ledning og
gi den riktig navn, så den regnes, vises og eksporteres som riktig ledning.

## Mål

- Klippe ledningen med «✂ Bryt» som i dag, og så gi biten et annet navn.
- Navnet er **koden** – det rørene trekkes etter, og det kodetabellen gir
  type, dimensjon og farge for. Velges en kode som finnes, blir biten en del
  av den ledningen. Skrives et nytt navn, blir den en egen ledning – slik
  skilles to ledninger som fikk samme navn.
- Navnet er en retting: det målte navnet står, det tåler «Hent fra Makin»,
  slå sammen røranlegg, angre og «Tilbakestill rettinger».
- Alt som leser koden (kart, Koder-fanen, lengder, grøft, avvik, rapport,
  PDF, SOSI/KOF/LandXML-eksport) ser det nye navnet uten egne endringer.

## Ikke-mål

- Ikke endre koden på hele koder (det gjør kodetabellen og «Slå sammen»).
- Ingen høyder eller plasseringer endres.
- Ingen automatiske koblinger eller brudd når et navn settes.

## Tilnærminger

1. **Klipp med Bryt, klikk på biten, gi navn (valgt av brukeren).** Gjenbruker
   verktøyet sjåførene/brukeren kjenner; biten er det som står mellom
   bruddene. Ett nytt verktøy: «🏷 Gi navn».
2. Klikk første og siste punkt, alt imellom velges. Avvist: ny måte å velge
   på, og feil der streken er trukket mellom to ledninger med samme navn.
3. Ramme rundt punktene. Avvist: unøyaktig i grøfter med flere rør.

## Slik virker det

- **Data:** `ror.retting.navn = { punktId: nyKode }`. `Ror.brukRetting`
  setter `p.kode` til det nye navnet og legger det målte i `p.maaltKode`
  (som `innmaalt` for flyttede punkt). `Ror.innmalt(p)` gir det målte
  navnet tilbake. Settes navnet til det målte, fjernes rettingen.
- **Verktøyet «🏷 Gi navn»** (`verktoyRorNavn`, modus `rorNavn`): klikk på en
  rørstrek → hele biten (linja fra `byggLinjer`) velges og markeres; klikk
  på et enslig punkt eller et punktobjekt → det ene punktet. En liten
  dialog viser «N punkt, L m av «gammel kode»», et tekstfelt med liste over
  kodene som finnes, og knappene «Gi navn», «Tilbake til målt navn» (når
  noen av punktene har fått nytt navn) og «Avbryt».
- **Kodetabellen:** en ny kode får en rad. Gir tolkningen av det nye navnet
  et rør (system eller dimensjon), brukes den; ellers arves raden fra den
  gamle koden (rør, dimensjon, farge, med).
- **Linjer fra fila** (Leica/Xsite): en linje deles der navnet skifter; biter
  med målt navn får koden de har i dag (den flest punkt har), biter med nytt
  navn får det nye.
- **Brudd** mellom to punkt som nå har ulike koder, telles ikke som «brudd
  uten treff».
- **Makin / bytte punkt:** `rensRetting` tar bort navn på punkt som er borte;
  `byttPunkter` sammenligner med det målte navnet. `slaSammenAnlegg` tar
  navnene med (med nye id-er der id-er kolliderer). Lagring og åpning
  (`prosjektform.js`) godtar og renser `retting.navn`.
- **Fanen:** «Retting»-linja teller «nytt navn: N punkt», og
  «Tilbakestill rettinger» tar dem også.

## Prøver

- `test/rorprove.js` (eller egen `test/rornavnprove.js`): navn på en bit
  deler ledningen; ny kode gir egen ledning; kode som finnes slår biten inn;
  `innmalt` gir målt navn; Makin-bytte beholder navnet og fjerner det for
  borte punkt; fil-linjer deles; slå sammen anlegg tar navnene med;
  lagring/åpning beholder dem; eksport bruker nytt navn.
- `public/js/nettlesertest.js`: bryt en syntetisk ledning to steder, gi
  biten et nytt navn med verktøyet, se at Koder-fanen og listen over rør
  viser to ledninger, og at «Tilbake til målt navn» gjør den hel igjen.

## Overlatt til byggeren

Plassering av knappen i verktøyraden, nøyaktig tekst i dialogen, og om
markeringen av biten tegnes som en tykkere strek eller med punktene uthevet.
