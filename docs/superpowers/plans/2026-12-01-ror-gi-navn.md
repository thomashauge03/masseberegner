# Gi navn til en del av en ledning – plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Brukeren klipper en ledning med «✂ Bryt», klikker på biten med «🏷 Gi navn» og gir den en annen kode, som regnes, vises og eksporteres.

**Architecture:** Ny retting `ror.retting.navn = { punktId: kode }`. `Ror.brukRetting` setter `p.kode` og husker det målte i `p.maaltKode`, så alt som leser `p.kode` følger med. UI-verktøyet i `ui-ror.js` finner biten med `Ror.byggLinjer` og setter rettingen.

**Tech Stack:** vanilla JS, Leaflet, node-prøver uten rammeverk.

**Spec:** `docs/superpowers/specs/2026-12-01-ror-gi-navn-design.md`

## Global Constraints

- Bare syntetiske data i prøver og commits.
- Ingen høyder eller plasseringer endres; ingen automatiske brudd/koblinger.
- Norsk kode og kommentarer, som resten av filene.

## Review Focus

- Navn satt på et punkt i en linje fra fila (Leica/Xsite) – linja må deles.
- Navn satt tilbake til det målte – rettingen skal forsvinne, ikke stå som `{id: samme}`.
- Makin-henting der punktet har fått ny kode i Makin – det målte navnet skal sammenlignes, rettingen stå.
- Slå sammen anlegg der id-er kolliderer – navnet følger den nye id-en.
- Gammel prosjektfil uten `retting.navn`, og fil med søppel i `navn`.

---

### Task 1: Navn-rettingen i `ror.js` og `prosjektform.js`

**Files:** Modify `public/js/ror.js` (`nyRetting`, `brukRetting`, `innmalt`, `byggLinjer`, `byttPunkter`, `rensRetting`, `slaSammenAnlegg`, ny `giNavn`), `public/js/prosjektform.js` (rensing ved åpning). Test: ny `test/rornavnprove.js`, lagt til i `npm test`.

**Produces:** `Ror.giNavn(ror, ider: string[], kode: string|null) -> number` (antall punkt endret; `null`/målt navn tar rettingen bort; legger ny kode i `ror.koder`, arver fra gammel kode når tolkningen ikke gir rør). `p.maaltKode` på punkt med nytt navn.

- [ ] Prøver: ledning a–j, brudd c–d og g–h, `giNavn([d,e,f,g],'vann 110 B')` → tre linjer, midterste kode 'vann 110 B'; `innmalt(p).kode` målt; navn tilbake → én linje og `retting.navn` tom; fil-linje deles; `byttPunkter`/`rensRetting`; `slaSammenAnlegg`; `bruddUtenTreff` 0; prosjektform beholder `navn`.
- [ ] Kjør `node test/rornavnprove.js` – FEIL.
- [ ] Implementer.
- [ ] Kjør `npm test` – alt ok.

### Task 2: Verktøyet «🏷 Gi navn»

**Files:** `public/index.html` (knapp `verktoyRorNavn` ved `verktoyRorBryt`), `public/js/ui-ror.js` (modus `rorNavn`, dialog), steder som viser/skjuler rørknappene og retting-tellingen i fanen, `public/js/nettlesertest.js` (ny prøve).

**Consumes:** `Ror.giNavn`.

- [ ] Nettleserprøve: syntetisk anlegg, bryt to steder, klikk biten i modus `rorNavn`, skriv nytt navn → fanen viser to koder; «Tilbake til målt navn» → én.
- [ ] Implementer knapp, modus, dialog (tekstfelt + datalist over kodene, «Gi navn», «Tilbake til målt navn», «Avbryt»), markering av valgt bit, telling i «Retting» og «Tilbakestill».
- [ ] Kjør nettleserprøven i 1440×900 – ok.
