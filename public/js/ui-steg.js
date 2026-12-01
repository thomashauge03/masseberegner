/**
 * Stegene – HM Grunnlag sitt skall rundt verktøyene som finnes.
 *
 * HVORFOR STEG. Verktøylinja hadde vokst til tjue knapper på én rad, og en som
 * var ny visste ikke hvor man begynner. Hver anleggstype får derfor en fast
 * rekkefølge – for rør fra filer: Hent → Rett opp → Grøft → Rapport – og
 * stegpanelet viser bare knappene til steget man står på.
 *
 * STEGENE ER IKKE EN TVANGSTRØYE. Alle steg kan trykkes når som helst, og et
 * stegbytte endrer aldri noe i prosjektet: det bytter hvilke knapper som
 * vises, hvilken fane som er framme og om profilskuffen er åpen. Det som endrer
 * høyder, ligger fortsatt på knappene.
 *
 * KNAPPENE ER DE SAMME. Ingen knapp er flyttet inn i JS eller fått ny id: hver
 * har bare et `data-steg="…"`-merke i index.html, og CSS skjuler dem som ikke
 * hører til aktivt steg. Reglene i `App.visAnleggsvelger()` for hva som finnes
 * for hvilken type, står over stegene – `.skjult` vinner alltid.
 *
 * Denne fila har to deler: dataen og reglene (som prøves i node, se
 * test/stegprove.js), og skjermdelen (som bare kjører i nettleseren).
 */
const StegUI = {

  /* ── Stegene for hver type ──────────────────────────────
     `fane`: fanen i sidepanelet steget tar fram. `panel`: profilpanelet steget
     åpner skuffen for. `snarveier`: store knapper i stegpanelet for det som
     ellers står et annet sted – `klikk:<id>` trykker på en knapp som finnes,
     `fane:<navn>` tar fram en fane, `kall:<Objekt>.<metode>` kaller en
     funksjon som finnes (filvelgeren for en triangulering har ingen knapp). */
  STEG: {
    veg: [
      { id: 'linje', navn: 'Tegn linje', fane: 'linje',
        hjelp: 'Klikk i kartet for å legge inn knekkpunkt langs vegen. Dobbeltklikk avslutter. Dra et punkt for å flytte det.' },
      { id: 'hoyder', navn: 'Høyder', fane: 'hoyder', panel: 'profil',
        snarveier: ['fane:hoyder', 'klikk:knappKontroller'],
        hjelp: 'Sett høydene i lengdeprofilen under kartet – dra punktene, eller bruk knappene i profilen.' },
      { id: 'mal', navn: 'Vegmal og grunn', fane: 'mal',
        snarveier: ['fane:mal', 'fane:grunn'],
        hjelp: 'Velg vegklasse og bredder, og legg inn hvor det er fjell. Fjellpunkt settes med et klikk i kartet.' },
      { id: 'masser', navn: 'Masser', fane: 'masser', panel: 'tverr',
        snarveier: ['fane:masser'],
        hjelp: 'Se massene og bla gjennom tverrprofilene. Ingenting her endrer høydene.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag rapporten eller PDF-en, eller hent ut stikningsdata og filer til maskinen.' }
    ],
    tomt: [
      { id: 'tomt', navn: 'Tegn tomt',
        hjelp: 'Klikk rundt tomta i kartet. Dobbeltklikk lukker den. Dra et hjørne for å flytte det.' },
      { id: 'hoyder', navn: 'Høyder', fane: 'tomthoyde', panel: 'tomt',
        snarveier: ['fane:tomthoyde'],
        hjelp: 'Sett høyden på tomta i panelet under kartet – skriv en kote, eller la appen foreslå.' },
      { id: 'masser', navn: 'Mal og masser', fane: 'tomtemal', panel: 'tomt',
        snarveier: ['fane:tomtemal', 'fane:masser'],
        hjelp: 'Velg skråninger og utskifting, og se hva som må graves og fylles.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag rapporten eller PDF-en, eller hent ut filer til maskinen.' }
    ],
    ror: [
      { id: 'hent', navn: 'Hent', fane: 'rorkoder',
        snarveier: ['fane:rorkoder'],
        hjelp: 'Hent de innmålte rørene fra filer eller fra Makin. Du kan hente flere filer når som helst.' },
      { id: 'rett', navn: 'Rett opp', fane: 'ror',
        hjelp: 'Klikk der rørene ikke skal henge sammen, og koble endene som hører sammen.' },
      { id: 'groft', navn: 'Grøft', fane: 'ror', panel: 'ror',
        hjelp: 'Se grøfta i profilen under kartet. Klikk to punkt for egne mål på en strekning.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag oversiktskart, utsnitt til stikning, rapport eller filer til maskinen.' }
    ],
    rorplan: [
      { id: 'trase', navn: 'Tegn trase', fane: 'ror',
        hjelp: 'Klikk punktene langs traseen. Dobbeltklikk eller Enter avslutter, Esc avbryter.' },
      { id: 'kummer', navn: 'Kummer og fall', fane: 'ror',
        hjelp: 'Klikk på en trase for å sette en kum, eller snu fallretningen.' },
      { id: 'groft', navn: 'Grøft', fane: 'ror', panel: 'ror',
        hjelp: 'Se grøfta i profilen under kartet. Klikk to punkt for egne mål på en strekning.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag oversiktskart, rapport eller filer til maskinen.' }
    ],
    rorskisse: [
      { id: 'trase', navn: 'Tegn', fane: 'ror',
        hjelp: 'Klikk punktene langs røret. Dobbeltklikk eller Enter avslutter, Esc avbryter.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag oversiktskart, rapport eller filer.' }
    ],
    tin: [
      { id: 'hent', navn: 'Hent punkter',
        snarveier: ['kall:TinUI.velgFil'],
        hjelp: 'Hent de innmålte terrengpunktene fra en LandXML-, KOF- eller SOSI-fil.' },
      { id: 'terreng', navn: 'Se terrenget', panel: 'tin',
        hjelp: 'Se punktene i tabellen under kartet, eller terrenget i 3D før og etter.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag rapporten eller hent ut filer.' }
    ],
    punkt: [
      { id: 'punkter', navn: 'Punkter',
        hjelp: 'Klikk i kartet der du vil ha et punkt, eller skriv inn nord, øst og høyde. Trykk på et punkt for å kopiere det.' }
    ]
  },

  /**
   * Hvilken stegrekke et anlegg følger.
   * @param {{ubestemt: boolean, punkt: boolean, anlegg: ?{type: string, ror?: object}}} t
   * @returns {?string} 'veg' | 'tomt' | 'ror' | 'rorplan' | 'rorskisse' | 'tin' | 'punkt' | null
   */
  typeAv(t) {
    /* ET UBESTEMT PROSJEKT HAR INGEN STEG. Der står «Hva skal du regne på?»
       over kartet, og det er det eneste valget. Har man satt punkt uten å
       velge, er det et punktprosjekt – se App.visAnleggsvalg. */
    if (t.ubestemt) return t.punkt ? 'punkt' : null;
    const a = t.anlegg;
    if (!a) return null;
    if (a.type === 'tomt' || a.type === 'tin') return a.type;
    if (a.type === 'ror') {
      const plan = a.ror && a.ror.plan;
      return plan ? (plan.skisse ? 'rorskisse' : 'rorplan') : 'ror';
    }
    return 'veg';
  },

  /** Steget man starter i: det første, eller det andre når anlegget har innhold. */
  startsteg(type, harInnhold) {
    const s = this.STEG[type] || [];
    if (!s.length) return null;
    return (harInnhold && s[1] ? s[1] : s[0]).id;
  },

  /** `id` om steget finnes for typen – ellers det første. Et veg-steg blir aldri stående på et rør. */
  gyldig(type, id) {
    const s = this.STEG[type] || [];
    return s.some(x => x.id === id) ? id : this.startsteg(type, false);
  }
};

if (typeof module !== 'undefined') module.exports = StegUI;
