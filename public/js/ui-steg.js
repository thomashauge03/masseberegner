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
      { id: 'groft', navn: 'Grøft', fane: 'ror', panel: 'ror', groft: true,
        snarveier: ['kall:GroftUI.slaAv', 'kall:GroftUI.slaPaa'], navnUten: 'Grøft av',
        hjelp: 'Se grøfta i profilen under kartet. Klikk to punkt for egne mål på en strekning. Trenger du bare ledningsnettet, slå av grøfta.',
        hjelpUten: 'Grøfta er slått av – bare ledningsnettet regnes: rørene, lengdene og overdekningen. Slå den på når du trenger grøft og masser.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag oversiktskart, utsnitt til stikning, rapport eller filer til maskinen.' }
    ],
    rorplan: [
      { id: 'trase', navn: 'Tegn trase', fane: 'ror',
        hjelp: 'Klikk punktene langs traseen. Dobbeltklikk eller Enter avslutter, Esc avbryter.' },
      { id: 'kummer', navn: 'Kummer og fall', fane: 'ror',
        hjelp: 'Klikk på en trase for å sette en kum, eller snu fallretningen.' },
      { id: 'groft', navn: 'Grøft', fane: 'ror', panel: 'ror', groft: true,
        snarveier: ['kall:GroftUI.slaAv', 'kall:GroftUI.slaPaa'], navnUten: 'Grøft av',
        hjelp: 'Se grøfta i profilen under kartet. Klikk to punkt for egne mål på en strekning. Trenger du bare ledningsnettet, slå av grøfta.',
        hjelpUten: 'Grøfta er slått av – bare ledningsnettet regnes: rørene, lengdene og overdekningen. Slå den på når du trenger grøft og masser.' },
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
        snarveier: ['klikk:tinVisTabell', 'klikk:tinVis3d'],
        hjelp: 'Se punktene i tabellen under kartet, eller terrenget i 3D før og etter.' },
      { id: 'rapport', navn: 'Rapport', fane: 'eksport',
        snarveier: ['klikk:knappRapport', 'klikk:knappPdf', 'fane:eksport'],
        hjelp: 'Lag rapporten eller hent ut filer.' }
    ],
    punkt: [
      { id: 'punkter', navn: 'Punkter',
        snarveier: ['klikk:verktoyStikk', 'klikk:verktoyStikkSkriv'],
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

  /**
   * Stegene anlegget har. GRØFT-STEGET STÅR OGSÅ NÅR GRØFTA ER AV: det var
   * der brukeren lette etter knappen som slår den av, og det er der knappen
   * som slår den på igjen, må stå. Steget heter da «Grøft av» – se navnFor.
   */
  liste(type, anlegg) {   // eslint-disable-line no-unused-vars
    return this.STEG[type] || [];
  },

  _utenGroft(anlegg) { return !!(anlegg && anlegg.ror && anlegg.ror.utenGroft); },

  /** Navnet i steglinja – «Grøft av» når grøfta er slått av for anlegget. */
  navnFor(steg, anlegg) {
    if (!steg) return '';
    return steg.groft && steg.navnUten && this._utenGroft(anlegg) ? steg.navnUten : steg.navn;
  },

  /** Hjelpelinja – sier fra når grøfta er slått av. */
  hjelpFor(steg, anlegg) {
    if (!steg) return '';
    return steg.groft && steg.hjelpUten && this._utenGroft(anlegg) ? steg.hjelpUten : steg.hjelp;
  },

  /** Steget man starter i: det første, eller det andre når anlegget har innhold. */
  startsteg(type, harInnhold, anlegg) {
    const s = this.liste(type, anlegg);
    if (!s.length) return null;
    return (harInnhold && s[1] ? s[1] : s[0]).id;
  },

  /** `id` om steget finnes for anlegget – ellers det første. Et veg-steg blir aldri stående på et rør. */
  gyldig(type, id, anlegg) {
    const s = this.liste(type, anlegg);
    return s.some(x => x.id === id) ? id : this.startsteg(type, false, anlegg);
  },

  /* ══ Skjermdelen – bare i nettleseren ═══════════════════════════════ */

  /* HVILKET STEG MAN STÅR PÅ, HUSKES PER ANLEGG – OG BARE I MINNET.
     Står man i Masser på vegen og går over til rørene, skal man komme
     tilbake til Masser. Men det er ikke en del av prosjektet: det lagres ikke
     i fila, og et åpnet prosjekt starter der det er naturlig. */
  _aktivt: {},
  _besokt: {},
  _type: null,
  _app: null,

  /** Har anlegget noe i seg – en linje, en tomt, rør eller punkter? Da starter man på steg nr. 2. */
  /* ET NYTT ELLER ÅPNET PROSJEKT GLEMMER STEGENE. Det første anlegget i hvert
     nytt prosjekt får samme id, så uten dette åpnet en ny, tom veg på steget
     det forrige prosjektet sto på. Kalles fra App.tomPaneler() – Ny og Åpne –
     og ikke når Angre bytter ut prosjektet: da skal man bli stående. */
  nullstill() {
    this._aktivt = {};
    this._besokt = {};
  },

  _harInnhold(a) {
    if (!a) return false;
    return (a.ip && a.ip.length > 0)
      || !!(a.tomt && a.tomt.punkter && a.tomt.punkter.length)
      || !!(a.tin && a.tin.punkter && a.tin.punkter.length)
      || !!(a.ror && a.ror.punkter && a.ror.punkter.length)
      || !!(a.ror && a.ror.plan && a.ror.plan.traseer && a.ror.plan.traseer.length);
  },

  _tilstand(app) {
    const P = app.P || {};
    const punkt = (typeof Kart !== 'undefined' && Kart.modus === 'settPunkt')
      || !!(P.stikkpunkter && P.stikkpunkter.length);
    return { ubestemt: !!P.ubestemt, punkt, anlegg: app.anlegg ? app.anlegg() : null };
  },

  _anleggId(app) { const a = app.anlegg && app.anlegg(); return a ? a.id : '–'; },

  /** Steget man står på nå, eller null når det ikke er noen steg. */
  aktivt() {
    if (!this._app || !this._type) return null;
    return this._aktivt[this._anleggId(this._app)] || null;
  },

  /** Stegdataen for steget man står på. */
  _steg() {
    const id = this.aktivt();
    return this.liste(this._type, this._app && this._app.anlegg()).find(s => s.id === id) || null;
  },

  /**
   * Tegner steglinja og stegpanelet på nytt for anlegget som er valgt.
   * Kalles fra App.visAnleggsvelger(), altså hver gang anlegget eller typen
   * kan ha endret seg. Den bytter ALDRI fane eller verktøy – det gjør bare
   * tilSteg(), når brukeren trykker.
   */
  oppdater(app) {
    if (typeof document === 'undefined') return;
    this._app = app;
    const rute = document.querySelector('.rute');
    const linje = document.getElementById('steglinje');
    if (!rute || !linje) return;
    const t = this._tilstand(app);
    const type = this.typeAv(t);
    this._type = type;
    if (!type) {
      /* FØRSTEVALGET ER DET ENESTE VALGET. Stegpanelet viser bare raden som
         alltid står, og «Hva skal du regne på?» ligger over kartet. */
      linje.classList.add('skjult');
      rute.dataset.stegType = '';
      rute.dataset.stegAktiv = 'ingen';
      this._fyllPanel(null);
      return;
    }
    const aId = this._anleggId(app);
    const forrige = this._aktivt[aId];
    const steg = forrige ? this.gyldig(type, forrige, t.anlegg) : this.startsteg(type, this._harInnhold(t.anlegg), t.anlegg);
    this._aktivt[aId] = steg;
    const besokt = this._besokt[aId] || (this._besokt[aId] = new Set());
    besokt.add(steg);

    rute.dataset.stegType = type;
    rute.dataset.stegAktiv = steg;
    linje.classList.remove('skjult');
    const liste = this.liste(type, t.anlegg);
    linje.innerHTML = '';
    liste.forEach((s, i) => {
      const k = document.createElement('button');
      k.type = 'button';
      k.className = 'stegknapp' + (besokt.has(s.id) && s.id !== steg ? ' besokt' : '');
      k.dataset.stegId = s.id;
      k.title = this.hjelpFor(s, t.anlegg);
      if (s.id === steg) k.setAttribute('aria-current', 'step');
      const nr = document.createElement('span');
      nr.className = 'stegnr';
      nr.textContent = besokt.has(s.id) && s.id !== steg ? '✓' : String(i + 1);
      const navn = document.createElement('span');
      navn.className = 'stegnavn';
      navn.textContent = this.navnFor(s, t.anlegg);
      k.append(nr, navn);
      k.onclick = () => this.tilSteg(s.id);
      linje.appendChild(k);
    });
    this._fyllPanel(liste.find(s => s.id === steg), liste, t.anlegg);
    // tverrprofilen finnes bare for en veg – byttes anlegget, går telefonen til profilen
    if (rute.dataset.mobilvis === 'tverr' && type !== 'veg') this.mobilVis('tverr');
  },

  /** Hjelpelinja, snarveiene og «Neste» i stegpanelet. */
  _fyllPanel(steg, liste, anlegg) {
    const hjelp = document.getElementById('steghjelp');
    const snar = document.getElementById('stegsnarveier');
    const neste = document.getElementById('stegNeste');
    /* FØR TYPEN ER VALGT, står panelet ikke tomt: det peker på valget over
       kartet, så en ny bruker ser hvor man begynner. */
    if (hjelp) hjelp.textContent = steg ? this.hjelpFor(steg, anlegg)
      : 'Velg hva du skal regne på over kartet – så kommer stegene her, ett om gangen.';
    if (hjelp) hjelp.classList.remove('skjult');
    if (snar) {
      snar.innerHTML = '';
      for (const s of (steg && steg.snarveier) || []) {
        const b = this._snarvei(s);
        if (b) snar.appendChild(b);
      }
    }
    if (neste) {
      const i = steg && liste ? liste.indexOf(steg) : -1;
      const n = i >= 0 ? liste[i + 1] : null;
      neste.classList.toggle('skjult', !n);
      if (n) {
        neste.textContent = 'Neste: ' + this.navnFor(n, anlegg) + ' →';
        neste.onclick = () => this.tilSteg(n.id);
      }
    }
  },

  /* SNARVEIENE ER IKKE NYE KNAPPER MED NY KODE. De trykker på knappen som
     finnes (`klikk:`), tar fram fanen (`fane:`) eller kaller funksjonen som
     finnes (`kall:`). Finnes ikke målet for denne typen, vises ingen snarvei. */
  _snarvei(spec) {
    const [art, mal] = spec.split(':');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'knapp stegsnarvei';
    if (art === 'klikk') {
      const k = document.getElementById(mal);
      if (!k || k.classList.contains('skjult')) return null;
      b.textContent = ({ knappRapport: '📄 Rapport', knappPdf: '📄 PDF',
        tinVisTabell: '▦ Punkttabellen', tinVis3d: '⛰ Terrenget i 3D', knappKontroller: '✓ Sjekk mot Kartverket' })[mal] || k.textContent.trim();
      b.title = k.title || '';
      b.dataset.for = mal;
      b.onclick = () => k.click();
    } else if (art === 'fane') {
      const f = document.querySelector(`.fane[data-fane="${mal}"]`);
      if (!f || f.classList.contains('skjult')) return null;
      b.textContent = f.textContent.trim() + ' ›';
      b.title = 'Vis fanen «' + f.textContent.trim() + '» i sidepanelet';
      b.dataset.fane = mal;
      b.onclick = () => { if (this._app) this._app.visFane(mal); this._visSide(); };
    } else if (art === 'kall') {
      /* Modulene er `const` på toppnivå og står derfor ikke på `window` –
         hver funksjon en snarvei kan kalle, står her med navnet sitt. */
      /* Det tredje leddet sier når snarveien vises: grøfteknappene står bare
         én om gangen – av når grøfta regnes, på når den er slått av. */
      const anl = this._app && this._app.anlegg ? this._app.anlegg() : null;
      const uten = this._utenGroft(anl);
      const harGroft = typeof GroftUI !== 'undefined' && GroftUI.settAv;
      const KALL = {
        'TinUI.velgFil': ['📂 Hent punkter fra fil', () => typeof TinUI !== 'undefined' && TinUI.velgFil(), true],
        'GroftUI.slaAv': ['⊘ Slå av grøft', () => GroftUI.settAv(true), harGroft && !uten,
          'Bare ledningsnettet: rørene, lengdene og overdekningen – ingen grøft og ingen gravemasser. Målene blir liggende.'],
        'GroftUI.slaPaa': ['⊓ Slå på grøft', () => GroftUI.settAv(false), harGroft && uten,
          'Regn grøft og masser for rørene igjen']
      };
      const k = KALL[mal];
      if (!k || !k[2]) return null;
      b.textContent = k[0];
      if (k[3]) b.title = k[3];
      b.onclick = k[1];
    } else return null;
    return b;
  },

  /** Et fanevalg skal synes: står sidepanelet skjult, kommer det fram. */
  _visSide() {
    const rute = document.querySelector('.rute');
    if (!rute) return;
    if (this.skjerm() !== 'pc') { this.mobilVis('side'); return; }
    const smal = window.matchMedia && window.matchMedia('(max-width: 1000px)').matches;
    if (smal ? !rute.classList.contains('med-side') : rute.classList.contains('uten-side')) {
      const k = document.getElementById('knappSidepanel');
      if (k) k.click();
    }
  },

  /**
   * Brukeren trykker på et steg. Dette er alt et stegbytte gjør: verktøyet
   * som er i bruk slås av (som Esc), fanen til steget tas fram, profilskuffen
   * åpnes når steget har et panel – og panelet tegnes på nytt. Ingenting i
   * prosjektet endres.
   */
  tilSteg(id) {
    const app = this._app || (typeof App !== 'undefined' ? App : null);
    if (!app) return;
    this._app = app;
    if (!this._type) this._type = this.typeAv(this._tilstand(app));
    if (!this._type) return;
    const anl = app.anlegg ? app.anlegg() : null;
    const steg = this.gyldig(this._type, id, anl);
    const aId = this._anleggId(app);
    if (typeof Kart !== 'undefined' && Kart.modus !== 'rediger') Kart.settModus('rediger');
    /* Utsnitt til stikning har sin egen tilstand – dra-i-kartet av og et
       rektangel som ventes på – og slås av med sin egen avbryt, som Esc gjør. */
    if (typeof StikkutsnittUI !== 'undefined' && StikkutsnittUI._aktiv) StikkutsnittUI.avbryt();
    this._aktivt[aId] = steg;
    (this._besokt[aId] || (this._besokt[aId] = new Set())).add(steg);
    const s = this.liste(this._type, anl).find(x => x.id === steg);
    if (s && s.fane) {
      const f = document.querySelector(`.fane[data-fane="${s.fane}"]`);
      if (f && !f.classList.contains('skjult')) app.visFane(s.fane);
    }
    if (s && s.panel) this._apnePanel(s.panel, s.id);
    this.oppdater(app);
  },

  /** Et steg som handler om en profil, åpner skuffen – på nettbrett og telefon tar det fram profilen. */
  _apnePanel(panel, stegId) {
    if (this.skjerm() === 'pc') { this.skuff(true); return; }
    /* På nettbrett og telefon er profilen en egen flate, og da er kartet
       borte. Et steg som har egne kartverktøy (Grøft: klikk to punkt), blir
       stående i kartet – profilen er ett trykk unna i mobilbaren. */
    const kartverktoy = stegId && [...document.querySelectorAll('.stegverktoy [data-steg]')]
      .some(e => !e.classList.contains('skjult') && e.dataset.steg.split(/\s+/).includes(stegId));
    if (!kartverktoy) this.mobilVis(panel === 'tverr' ? 'tverr' : 'profil');
  },

  /* ── Skjermen: pc, nettbrett eller telefon ──────────────
     Settes som `html[data-skjerm]` fra vindusbredden, på samme måte som
     `data-peker`: regelen henger på et attributt og ikke på en media-spørring,
     så prøvene kan tvinge fram hvert skjermbilde uten å endre vinduet. */
  _tvunget: null,

  skjerm() {
    if (this._tvunget) return this._tvunget;
    const b = typeof window !== 'undefined' ? window.innerWidth : 1440;
    return b >= 1000 ? 'pc' : b >= 700 ? 'nettbrett' : 'mobil';
  },

  /** For prøvene: tving fram et skjermbilde, eller `null` for å gå tilbake til vindusbredden. */
  tvingSkjerm(navn) { this._tvunget = navn || null; this._settSkjerm(); },

  _settSkjerm() {
    if (typeof document === 'undefined') return;
    const s = this.skjerm();
    const html = document.documentElement;
    const rute = document.querySelector('.rute');
    if (rute && !rute.dataset.mobilvis) rute.dataset.mobilvis = 'kart';
    if (html.dataset.skjerm === s) return;
    html.dataset.skjerm = s;
    /* LAGRE PÅ TELEFONEN. Toppen har plass til logo, prosjektnavn, anlegg og
       ☰ – ikke mer. Lagre flyttes inn først i menyen, og tilbake igjen på en
       større skjerm. Det er samme knapp; den bare står et annet sted. */
    const lagre = document.getElementById('knappLagre');
    const meny = document.getElementById('toppmeny');
    const rad = document.querySelector('.topp .knapperad');
    if (lagre && meny && rad) {
      if (s === 'mobil') meny.insertBefore(lagre, meny.firstChild);
      else rad.insertBefore(lagre, rad.firstChild);
    }
    this.plasserBruker();
    window.dispatchEvent(new Event('resize'));
  },

  /* 👤 PÅ TELEFONEN. Innlogget står ☁ og 👤 i toppen ved siden av ☰ – på
     390 px er det én knapp for mye, og toppen brøt over to rader. Der
     ligger 👤 i ☰ rett under Lagre, med e-posten; på en større skjerm foran
     ☰ igjen. Kalles også når knappen lages (Innlogging._lagBrukerknapp). */
  plasserBruker() {
    if (typeof document === 'undefined') return;
    const b = document.getElementById('knappBruker');
    const meny = document.getElementById('toppmeny');
    const menyknapp = document.getElementById('knappMeny');
    if (!b || !meny || !menyknapp) return;
    if (this.skjerm() === 'mobil') {
      const lagre = document.getElementById('knappLagre');
      if (lagre && lagre.parentNode === meny) lagre.insertAdjacentElement('afterend', b);
      else meny.insertBefore(b, meny.firstChild);
    } else {
      menyknapp.insertAdjacentElement('beforebegin', b);
    }
  },

  /** Nettbrett og telefon: én flate om gangen – kart, profil, tverrprofil eller tall. */
  mobilVis(navn) {
    const rute = document.querySelector('.rute');
    if (!rute) return;
    const tverrFinnes = !rute.classList.contains('tomtemodus') && !rute.classList.contains('rormodus')
      && !rute.classList.contains('tinmodus');
    if (navn === 'tverr' && !tverrFinnes) navn = 'profil';
    const var_ = rute.dataset.mobilvis;
    rute.dataset.mobilvis = navn;
    for (const k of document.querySelectorAll('#mobilbar [data-vis]')) {
      k.setAttribute('aria-pressed', k.dataset.vis === navn ? 'true' : 'false');
    }
    if (var_ !== navn) window.dispatchEvent(new Event('resize'));
  },

  _kobleMobil() {
    const bar = document.getElementById('mobilbar');
    if (bar && !bar._koblet) {
      bar._koblet = true;
      for (const k of bar.querySelectorAll('[data-vis]')) k.addEventListener('click', () => this.mobilVis(k.dataset.vis));
    }
    /* Grepet øverst i bunnskuffen på telefonen: trykk for å felle stegets
       knapper sammen til hjelpelinja, og trykk igjen for å få dem fram. */
    const panel = document.querySelector('.stegpanel');
    if (panel && !panel.querySelector('.steggrep')) {
      const g = document.createElement('button');
      g.type = 'button';
      g.className = 'steggrep';
      g.setAttribute('aria-expanded', 'true');
      g.title = 'Fell sammen eller vis knappene for steget';
      g.innerHTML = '<span aria-hidden="true"></span>';
      g.onclick = () => {
        const inn = panel.classList.toggle('sammenfelt');
        g.setAttribute('aria-expanded', inn ? 'false' : 'true');
      };
      panel.insertBefore(g, panel.firstChild);
    }
    window.addEventListener('resize', () => this._settSkjerm());
    this._settSkjerm();
  },

  /* PROFILENE LIGGER I EN SKUFF UNDER KARTET.
     Lukket er bare panelhodene igjen – med knappene i dem – og kartet får
     plassen. Det er brukeren som lukker den; et steg kan bare åpne den.
     ⤢ (stor visning) virker som før, også med lukket skuff. */
  skuff(apen) {
    const rute = document.querySelector('.rute');
    if (!rute) return;
    const var_ = !rute.classList.contains('skuff-lukket');
    rute.classList.toggle('skuff-lukket', !apen);
    for (const k of document.querySelectorAll('.skuffknapp')) {
      k.setAttribute('aria-expanded', apen ? 'true' : 'false');
      k.textContent = apen ? '▾' : '▴';
      k.title = apen ? 'Fell sammen profilene – gi kartet plassen' : 'Vis profilene igjen';
    }
    // lerretene måler seg selv på nytt når vinduet sier fra
    if (var_ !== !!apen && typeof window !== 'undefined') window.dispatchEvent(new Event('resize'));
  },

  _lagSkuffknapper() {
    for (const hode of document.querySelectorAll('.profilpanel > .panelhode, .tverrpanel > .panelhode, '
      + '.tomtpanel > .panelhode, .rorpanel > .panelhode, .tinpanel > .panelhode')) {
      if (hode.querySelector('.skuffknapp')) continue;
      const k = document.createElement('button');
      k.type = 'button';
      k.className = 'skuffknapp';
      k.setAttribute('aria-expanded', 'true');
      k.textContent = '▾';
      k.title = 'Fell sammen profilene – gi kartet plassen';
      k.onclick = () => this.skuff(document.querySelector('.rute').classList.contains('skuff-lukket'));
      hode.insertBefore(k, hode.firstChild);
    }
  },

  /** Under prøvene: vis alle knappene, uansett steg. Prøvene som ikke handler om stegene, klikker i alt. */
  visAlle(paa) {
    const rute = document.querySelector('.rute');
    if (rute) rute.classList.toggle('alle-steg', !!paa);
  },

  /* ☰-MENYEN. Samme oppførsel som Vis-menyene i 3D: legger seg under knappen
     (eller over, når det ikke er plass), lukkes ved klikk utenfor og ved Esc –
     og her også når man har valgt noe i den. */
  _kobleMeny() {
    const knapp = document.getElementById('knappMeny');
    const panel = document.getElementById('toppmeny');
    if (!knapp || !panel || knapp._koblet) return;
    knapp._koblet = true;
    const plasser = () => {
      const k = knapp.getBoundingClientRect();
      panel.style.left = '0px'; panel.style.top = '0px';
      const b = panel.offsetWidth;
      panel.style.top = (k.bottom + 5) + 'px';
      panel.style.left = Math.max(8, Math.min(k.right - b, window.innerWidth - b - 8)) + 'px';
    };
    const sett = pa => {
      panel.classList.toggle('skjult', !pa);
      knapp.setAttribute('aria-expanded', pa ? 'true' : 'false');
      if (pa) plasser();
    };
    knapp.addEventListener('click', e => { e.stopPropagation(); sett(panel.classList.contains('skjult')); });
    panel.addEventListener('click', e => { if (e.target.closest('button')) sett(false); });
    document.addEventListener('click', e => {
      if (!panel.classList.contains('skjult') && !panel.contains(e.target) && e.target !== knapp) sett(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') sett(false); });
    window.addEventListener('resize', () => { if (!panel.classList.contains('skjult')) plasser(); });
  },

  init() {
    this._kobleMeny();
    this._lagSkuffknapper();
    this._kobleMobil();
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => StegUI.init());
  else StegUI.init();
}

if (typeof module !== 'undefined') module.exports = StegUI;
