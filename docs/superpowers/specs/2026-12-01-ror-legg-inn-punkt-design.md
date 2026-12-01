# Legg inn kum, pumpestasjon og andre punkt for hånd – design

## Hvorfor

Kummer og pumpestasjoner kom bare inn i et innmålt anlegg gjennom
innmålingen. Er en ikke målt, kunne den ikke legges inn – og da mangler den
i SOSI-fila som deles videre.

## Mål

- Knappen «◉ Legg inn punkt» (modus `rorObjekt`) i et innmålt anlegg: klikk
  der punktet står, velg type (Kum, Pumpestasjon, Ventil …) og kode, og
  skriv høyden.
- Høyden foreslås fra terrenget (DTM1) der det er hentet, ellers må den
  skrives. Den står i feltet før punktet legges inn – ingenting settes uten
  at brukeren ser det.
- Punktet er en retting (`retting.nye`, uten `paaStrekk`) som punktene
  «Endre rør» setter inn: det er merket «lagt til, ikke målt», tåler «Hent
  fra Makin» og slå sammen anlegg, tas bort av «Tilbakestill rettinger», og
  kan flyttes, få ny høyde eller slettes med «Endre punkt».
- En ny kode får rad i kodetabellen som punkt med typen som ble valgt. En kode
  som finnes, beholder sin type (valget følger koden). En ledningskode kan
  ikke brukes – da ville punktet blitt en del av røret.

## Eksporten

Et punkt som er lagt til, er med, men sier at det ikke er målt:
SOSI `..MERKNAD "Lagt til, ikke innmålt"`, KOF-hodet «P3 = kum (Kum) – lagt
til, ikke målt», LandXML `desc="Kum – lagt til, ikke målt"`, DXF-teksten
«kum (lagt til)», GeoJSON `lagt_til: true`. Svaret etter eksporten sier hvor
mange som er lagt til.

## Ikke-mål

Tegnede anlegg (de har «Kum»). Å feste punktet til en ledning.

## Tilnærming

Gjenbruke `retting.nye` – alt det andre (Makin, lagring, angre, Endre
punkt) virker da som før. Avvist: et eget felt for punktobjekter, som måtte
fått all den håndteringen på nytt.
