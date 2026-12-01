# Punkt i eksporten – plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kummer, pumpestasjoner og andre målte punkt kommer med i SOSI og den andre eksporten for innmålte rør, med type fra kodetabellen.

**Architecture:** Typen ligger i kodetabellen (`k.punkttype`), foreslått av `Ror.punkttype`. `RorEksport.punktobjekter` gir punktene, og hvert format skriver dem.

**Tech Stack:** vanilla JS, node-prøver.

**Spec:** `docs/superpowers/specs/2026-12-01-ror-punkter-eksport-design.md`

## Global Constraints

- Syntetiske data. Innmålte tall skrives som de er (mm, fila sin sone).
- KOF-kode ≤ 8 tegn, KOF-navn ≤ 10 tegn.

## Review Focus

- Punkt slått av, skjult kode eller «Ikke i eksporten» – skal ikke med.
- Anlegg med bare punkt og ingen rør – SOSI skal skrives, ikke kaste.
- Samlefil med flere anlegg – unike KOF-navn og SOSI-id-er.
- Punkt med nytt navn («Gi navn») – følger typen til den nye koden.
- Gamle prosjekt uten `punkttype` – forslaget gjelder.

---

### Task 1: Type i `ror.js`, kodetabell og prosjektfil
- [ ] Prøver for `Ror.punkttype` og `koderFra` (punkttype satt), prosjektform renser.
- [ ] `PUNKTTYPER`, `punkttype`, nye punktord; `koderFra` setter `punkttype`; kolonne i `kodetabellHtml`/`lesKodetabell`; `prosjektform.js`.

### Task 2: Eksporten
- [ ] Prøver: SOSI/KOF/LandXML/DXF/GeoJSON med punkt; utelatte; bare punkt.
- [ ] `punktobjekter` og skrivingen i hvert format i `roreksport.js`.

### Task 3: Nettleserprøve og kjøring
- [ ] `rorPunktEksport` i `nettlesertest.js`; `npm test` og nettleserprøven.
