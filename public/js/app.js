'use strict';
/** HM Grunnlag – binder sammen kart, profiler og beregning. */

/* Signalet en lang jobb kaster med når anlegget er byttet under den.
   Et eget objekt, ikke en Error: det er ikke en feil at brukeren gikk videre,
   og en Error i konsollen hadde sett ut som om noe gikk i stykker. Se
   `App._jobbpause()`. */
const AVBRUTT = { avbrutt: true };

const App = {
  P: null,
  sone: 32,
  linje: null,
  vprofil: null,
  _terreng: null,
  /* TERRENGET FÅR DET INNMÅLTE MED SEG, UANSETT HVOR DET LAGES.
     `this.terreng = new Terreng(...)` står i vegen, tomta og rørene. Gikk et
     nytt terreng ut uten overlaget, regnet tomta plutselig mot DTM1 igjen –
     helt stille, med knappen «Bruk som terreng» fortsatt på. Prøvenes falske
     terreng (vanlige objekter) slipper gjennom urørt. */
  get terreng() { return this._terreng; },
  set terreng(t) {
    this._terreng = t;
    if (t && typeof Terreng !== 'undefined' && t instanceof Terreng) t.overlag = this.tinOverlag();
  },
  terrengProfil: null,
  fjellmodell: null,
  resultat: null,
  tverrStasjon: 0,
  _tidsavbrudd: null,
  _terrengnokkel: '',

  /* ---------------- angre og gjør om ----------------
     Hele prosjektet tas vare pa som tekst før hver endring som er verdt a
     kunne angre. Det er grovt, men et prosjekt er noen fa kilobyte, og det
     som betyr noe er at man kommer helt tilbake - ikke bare halvveis.

     Tidligere angret knappen ved a fjerne siste knekkpunkt. Det er ikke a
     angre: hadde du nettopp flyttet et punkt eller endret en radius, slettet
     «Angre» et helt annet punkt i stedet for a ta tilbake det du gjorde. */
  historikk: { bakover: [], framover: [], grense: 60 },
  _merke: null,                     // det siste merket, til `slippMerke`

  /**
   * Tar vare pa tilstanden slik den er akkurat na, før den endres.
   * @param {string} hva kort beskrivelse, vises i knappens hjelpetekst
   */
  merk(hva) {
    if (!this.P) return;
    /* PROGRAMMETS EGNE RUNDER GJENNOM ANLEGGENE ER IKKE NOE Å ANGRE.
       Samleeksporten og «full detalj» hopper til hvert anlegg og tilbake igjen.
       Hvert hopp går gjennom `byttAnlegg`, som merker – og `P.aktivt` er med i
       strengen, så hvert hopp ble en ny post. Med tre naboanlegg er det fire
       poster, og linje under tømmer «Gjør om» helt. Etterpå måtte man trykke
       Angre fire ganger for å komme til det man SELV gjorde sist, og de fire
       første angret bare hvilket anlegg som var oppe. Med grensen på 60 skyves
       ekte redigeringer ut av bunnen i tillegg.
       Brukeren står i det anlegget han sto i da runden er ferdig; det er ikke
       en endring, og skal ikke se ut som en. */
    if (this._ikkeMerk) return;
    const tekst = this._bilde();
    /* LIKT DET SOM ALT LIGGER ØVERST, ER INGEN NY POST. Her ble det
       sammenlignet med `_sist` – og etter et angre er `_sist` tilstanden man
       angret TIL. Den første endringen etterpå ble da aldri merket: et
       malfelt, en fjellstrekning, hva som helst – og neste angre hoppet to
       steg tilbake, forbi det man nettopp hadde angret til. */
    const h = this.historikk;
    const topp = h.bakover[h.bakover.length - 1];
    if (topp && topp.tekst === tekst) return;       // ingenting har endret seg siden forrige merke
    const post = { tekst, hva: hva || 'endring' };
    h.bakover.push(post);
    /* Det merket tar fra resten av historikken – den eldste posten når lista
       er full, og «Gjør om» (ny gren: det som lå foran gjelder ikke lenger) –
       huskes til `slippMerke`, som legger det tilbake. */
    this._merke = {
      post,
      skjovet: h.bakover.length > h.grense ? h.bakover.shift() : null,
      framover: h.framover.splice(0)
    };
    this.visAngreknapper();
    this.planleggAutolagring();
  },

  /**
   * Tar bort det siste merket når ingenting ble endret likevel. En knapp som
   * ga seg etter å ha merket, la ellers en angrepost som ikke angret noe.
   * OG DET MERKET TOK, KOMMER TILBAKE. Her ble bare posten tatt bort: med
   * full liste var den eldste posten skjøvet ut for godt – «Lås» uten å
   * endre noe kostet ett steg bakerst – og «Gjør om» var tømt av en knapp
   * som ikke gjorde noe.
   */
  slippMerke() {
    const h = this.historikk, b = h.bakover, m = this._merke;
    if (!b.length || b[b.length - 1].tekst !== this._bilde()) return;
    const post = b.pop();
    if (m && m.post === post) {
      if (m.skjovet) b.unshift(m.skjovet);
      if (!h.framover.length) h.framover.push(...m.framover);
    }
    this._merke = null;
    this.visAngreknapper();
  },

  tomHistorikk() {
    this.historikk.bakover.length = 0;
    this.historikk.framover.length = 0;
    this._merke = null;
    this.visAngreknapper();
  },

  /**
   * Tilstanden slik angrelista tar vare på den – uten navnet.
   *
   * NAVNET ER IKKE MED. Det endres ikke med et merke og angres ikke (se
   * `_tilbakeTil`). Var det med, ble en post som bare skilte seg i navnet –
   * etter et navnebytte – ikke hoppet over som tom, og Angre så ut til å ikke
   * gjøre noe.
   */
  _bilde() {
    return JSON.stringify(Object.assign({}, this.P, { navn: null }));
  },

  async _tilbakeTil(steg, fra, til) {
    if (!fra.length) return false;
    const na = this._bilde();
    /* EN ANGREPOST SOM IKKE ENDRER NOE, HOPPES OVER. En knapp som merket og så
       ga seg, la igjen en post der tilstanden var den samme som nå – og Angre
       gjorde tilsynelatende ingenting. */
    while (fra.length > 1 && fra[fra.length - 1].tekst === na) fra.pop();
    const forrige = fra.pop();
    til.push({ tekst: na, hva: forrige.hva });
    /* NAVNET ANGRES IKKE. Det endres ikke med et merke, og slettet man det åpne
       prosjektet, bar angrepostene det gamle navnet: to sekunder etter Ctrl+Z
       skrev autolagringen prosjektet man nettopp hadde slettet, tilbake. */
    const navn = this.P.navn;
    const forP = this.P;
    this.P = JSON.parse(forrige.tekst);
    this.P.navn = navn;
    /* HELLER IKKE ID-ENE SOM ER LEVERT TIL GEMINI. Angret man forbi «Lag
       fila», fikk de samme rørene nye ID-er i neste fil, og kommunen fikk
       dem to ganger. Se GeminiGml.beholdGuid. */
    if (typeof GeminiGml !== 'undefined') GeminiGml.beholdGuid(forP, this.P);
    this.visAnleggsvelger();          // angre kan ha byttet hvilket anlegg som er oppe
    /* og om prosjektet er bestemt: angres en rørimport i et nytt prosjekt, er
       det ubestemt igjen, og uten førstevalget sto man uten vei videre */
    this.visAnleggsvalg();
    this.byggLinje();
    this.vprofil = new Vertikalprofil(this.vipForLinja());
    this.malTilSkjema();
    Kart.tegn();
    TegningUI.vis(this.P);            // tegningene følger angrepunktet; det som alt er lest, gjenbrukes
    this.visSonderinger();
    this.visLinjetabell();
    this.visHoydetabell();
    if (this.erTomt()) this.oppdaterTomtefelt();
    await this.oppdater();
    this.visAngreknapper();
    this.status(steg + ' «' + forrige.hva + '»');
    return true;
  },

  async angre() {
    if (!this.historikk.bakover.length) { this.status('Ingenting å angre'); return; }
    await this._tilbakeTil('Angret', this.historikk.bakover, this.historikk.framover);
  },

  async gjorOm() {
    if (!this.historikk.framover.length) { this.status('Ingenting å gjøre om'); return; }
    await this._tilbakeTil('Gjorde om', this.historikk.framover, this.historikk.bakover);
  },

  visAngreknapper() {
    const sett = (id, liste, ord) => {
      const k = document.getElementById(id);
      if (!k) return;
      k.disabled = !liste.length;
      k.title = liste.length ? ord + ' «' + liste[liste.length - 1].hva + '»' : 'Ingenting å ' + ord.toLowerCase();
    };
    sett('knappAngre', this.historikk.bakover, 'Angre');
    sett('knappGjorOm', this.historikk.framover, 'Gjør om');
  },

  nyttProsjekt() {
    return {
      navn: 'Nytt prosjekt',
      versjon: 2,
      aktivt: 'a1',
      /* INGENTING ER VALGT ENNÅ.
         Et nytt prosjekt startet som en VEG, uten at noen hadde sagt det. Skulle
         man lage en tomt, måtte man først oppdage at man sto i feil bilde. Det
         første anlegget finnes fortsatt – aksessorene `P.ip` og `P.tomt` må
         peke på noe – men flagget sier at typen ikke er bestemt, og da spør
         programmet i stedet for å gjette. Flagget forsvinner i det øyeblikket
         man velger, tegner, eller åpner en fil. */
      ubestemt: true,
      anlegg: [this.nyttAnlegg('veg', 'Veg', 'a1')],
      standardRadius: 30,
      faktorer: Object.assign({}, StandardFaktorer),
      fjell: { modus: 'dybde', standarddybde: 0.5, standardkote: null, rekkevidde: 60, strekninger: [], punkter: [], soner: [] },
      tverrfall: [],            // egne fall per profil, satt i tverrprofilet
      profilAvstand: 5,
      bakkekorreksjon: true,
      tegninger: []             // PDF-tegninger som underlag – bare opplysningene; bytene ligger i Tegningslager
    };
  },

  /* ---------------- anlegg ---------------- *
   *
   * Et prosjekt er en beholder med anlegg. Hvert anlegg er enten en veg eller
   * en tomt, og har sin egen mal. Det er dét som gjør at innstillingene ikke
   * blir uoversiktlige: det finnes ingen felles mal a bli forvirret av -
   * endrer man skjæringshelningen pa tomta, skjer ingenting med vegen.
   *
   * Fjellmodellen, faktorene og terrengdataene er felles. Fjellet ligger under
   * begge, og en sondering tatt pa tomta sier noe om vegen tretti meter unna;
   * to modeller ville gitt to forskjellige svar pa samme spørsmal.
   *
   * Massene holdes atskilt - hvert anlegg far sin egen oppstilling. Se
   * TOMTEMODUS-INNSTILLINGER.md.
   */

  nyttAnlegg(type, navn, id) {
    // et tegnet røranlegg ('rorplan') er et røranlegg med en plan – se RorPlan; en rørskisse er en plan uten høyder
    const ror = type === 'ror' || type === 'rorplan' || type === 'rorskisse';
    const a = {
      id: id || this._nyId(),
      type: type === 'tomt' ? 'tomt' : ror ? 'ror' : type === 'tin' ? 'tin' : 'veg',
      navn: navn || (type === 'tomt' ? 'Tomt' : type === 'rorplan' ? 'Planlagte rør' : type === 'rorskisse' ? 'Rørskisse'
        : ror ? 'Rør' : type === 'tin' ? 'Innmålt terreng' : 'Veg')
    };
    if (a.type === 'tin') {
      // punktene kommer fra en fil – se TinUI.leggInn. Vegmalen av samme grunn som i prosjektform.
      a.tin = Triangulering.nyTin();
      a.mal = Object.assign({}, StandardMal);
      a.ip = [];
      a.vip = [];
    } else if (a.type === 'tomt') {
      a.tomt = nyTomt();
      a.mal = Object.assign({}, StandardTomtemal);
      /* En tomt har ingen senterlinje, men den far tomme lister likevel.
         Alternativet var a la `P.ip` og `P.vip` vaere undefined pa en tomt, og
         da faller alt som gar gjennom dem - tegningen av kartet, lengde-
         profilen, øyeblikksbildet til Angre. Det er over to hundre oppslag, og
         ingen av dem har noen grunn til a vite hva slags anlegg de star i.
         Tomme lister er det samme som en veg uten knekkpunkt: ingenting a
         tegne, ingenting a regne, ingen feilmelding. */
      a.ip = [];
      a.vip = [];
    } else if (a.type === 'ror') {
      a.ror = Ror.nyRor();
      a.ror.groft = Groft.nyGroft();
      a.mal = Object.assign({}, Ror.StandardRormal, { groft: Object.assign({}, Groft.StandardGroftmal) });
      /* Et tegnet anlegg har en plan; et innmålt har punktene fra fila. */
      if (type === 'rorplan' || type === 'rorskisse') { a.ror.plan = RorPlan.nyPlan(); a.mal.plan = RorPlan.nyPlanmal(); }
      if (type === 'rorskisse') a.ror.plan.skisse = true;
      // tomme lister av samme grunn som for tomta over
      a.ip = [];
      a.vip = [];
    } else {
      a.ip = [];
      a.vip = [];
      a.mal = Object.assign({}, StandardMal);
    }
    // tverrfallet er nøklet på stasjon og hører derfor til dette anlegget
    a.tverrfall = [];
    /* Snuplassene og stikkrennene likeså. De ble bare satt av `klargjor` når
       et prosjekt ble åpnet – en veg lagt til med «+ Veg» hadde ingen liste,
       og verktøyet kastet på første klikk til prosjektet ble åpnet på nytt. */
    a.plasser = [];
    a.stikkrenner = [];
    return a;
  },

  /** En ny anleggs-id – den samme kilden for et nytt anlegg og en kopi. */
  _nyId() {
    return 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
  },

  /**
   * «Lag en kopi»: et vanlig anlegg med alt det originalen har – punktene,
   * rettingene, kodetabellen og grøftene – men uten Makin-koblingen.
   *
   * PUNKTENE I ET MAKIN-ANLEGG ER LÅST. De byttes bare ut av en ny henting, så
   * massekalk alltid er likt Makin. Vil brukeren legge til en annen fil eller
   * ha et øyeblikksbilde som ikke flytter seg, er det kopien som får det. Den
   * merkes med `kopiAv`, og så lenge den finnes telles ikke originalen med
   * (se `telles`) – ellers sto de samme rørene to ganger i rapporten.
   *
   * Kopien legges rett etter originalen og blir aktiv. Byttet er en del av
   * kopieringen: ett angresteg, ikke to.
   *
   * @returns {?object} kopien, eller null om anlegget ikke finnes
   */
  kopierAnlegg(id) {
    const a = this.P.anlegg.find(x => x.id === id);
    if (!a) return null;
    this.merk('kopi av anlegg');
    const k = JSON.parse(JSON.stringify(a));
    k.id = this._nyId();
    k.navn = RorUI._ledigNavn((a.navn || 'Rør') + ' (kopi)');
    if (k.ror) {
      delete k.ror.makin;
      k.ror.kopiAv = a.id;
    }
    this.P.anlegg.splice(this.P.anlegg.indexOf(a) + 1, 0, k);
    this._ikkeMerk = true;
    try { this.byttAnlegg(k.id); } finally { this._ikkeMerk = false; }
    this.status(`«${k.navn}» er et vanlig røranlegg – filer kan legges til der. `
      + `Så lenge kopien finnes, telles ikke «${a.navn || 'Rør'}» med i beregningene.`);
    return k;
  },

  /**
   * Om et anlegg skal telles med der innmålte rør legges sammen: rapporten,
   * avviket mot innmålt, kryssingskontrollen, oversiktskartet og stikningen.
   *
   * ET MAKIN-ANLEGG MED EN KOPI TELLES IKKE. Kopien har de samme punktene (og
   * kanskje flere), og med begge med sto hvert rør der to ganger – to like
   * kryss i kontrollen, dobbel lengde i rapporten. Originalen vises fortsatt,
   * dempet, og kan hentes på nytt. Lages flere kopier, er det brukerens sak å
   * slette dem hen ikke vil ha med.
   */
  telles(a) {
    if (!a || a.type !== 'ror' || !a.ror || !a.ror.makin) return true;
    return !this.kopienAv(a);
  },

  /**
   * Anlegget som telles i stedet for et Makin-anlegg: en kopi av det
   * (`kopiAv`), eller anlegget det er slått sammen inn i (`sammenAv`) – se
   * `slaSammenRor`. Null når det ikke finnes noe.
   */
  kopienAv(a) {
    if (!a) return null;
    return this.P.anlegg.find(x => x !== a && x.type === 'ror' && x.ror
      && (x.ror.kopiAv === a.id || (Array.isArray(x.ror.sammenAv) && x.ror.sammenAv.includes(a.id)))) || null;
  },

  /**
   * «Slå sammen røranleggene»: alle de innmålte røranleggene blir ett, så
   * verktøyene virker på alle rørene på en gang – se Ror.slaSammenAnlegg.
   *
   * Anlegget som er oppe, tar imot de andre (et Makin-anlegg kan ikke ta imot
   * noe – da det første som kan, eller et nytt). De andre slettes, med ett
   * unntak: ET MAKIN-ANLEGG BLIR STÅENDE. Punktene der byttes bare ut av en ny
   * henting, og koblingen til Makin skal ikke forsvinne fordi man slo sammen.
   * Det telles ikke lenger (se `telles`), som etter «Lag en kopi», og kan
   * hentes på nytt og slås sammen igjen. Tegnede rør er ikke med. Ett
   * angresteg.
   *
   * @returns {?object} anlegget alt nå står i, eller null når det er for få
   */
  slaSammenRor() {
    const innmalt = a => a && a.type === 'ror' && a.ror && !a.ror.plan;
    const liste = this.P.anlegg.filter(a => innmalt(a) && this.telles(a));
    if (liste.length < 2) { this.status('Det er bare ett innmålt røranlegg – ingenting å slå sammen'); return null; }
    const laast = a => !!a.ror.makin;
    const aktivt = this.anlegg();
    let maal = liste.includes(aktivt) && !laast(aktivt) ? aktivt : liste.find(a => !laast(a)) || null;
    this.merk('slo sammen røranleggene');
    const rekke = maal ? [maal].concat(liste.filter(a => a !== maal)) : liste;
    const sone = (maal || liste[0]).ror.sone;
    const sam = Ror.slaSammenAnlegg(rekke.map(a => a.ror), sone);
    if (!maal) {
      maal = this.nyttAnlegg('ror', RorUI._ledigNavn('Rør'));
      maal.mal = JSON.parse(JSON.stringify(liste[0].mal || maal.mal));
      this.P.anlegg.splice(this.P.anlegg.indexOf(liste[0]), 0, maal);
    }
    // Makin-anleggene som nå telles her – også dem de sammenslåtte anleggene sto for
    const sammenAv = new Set(maal.ror.sammenAv || []);
    if (maal.ror.kopiAv) sammenAv.add(maal.ror.kopiAv);
    for (const a of liste) {
      if (a === maal) continue;
      if (laast(a)) sammenAv.add(a.id);
      if (a.ror.kopiAv) sammenAv.add(a.ror.kopiAv);
      for (const id of a.ror.sammenAv || []) sammenAv.add(id);
    }
    const gammel = maal.ror;
    maal.ror = sam.ror;
    if (gammel.kopiAv) maal.ror.kopiAv = gammel.kopiAv;
    sammenAv.delete(maal.ror.kopiAv);
    if (sammenAv.size) maal.ror.sammenAv = [...sammenAv];
    const borte = liste.filter(a => a !== maal && !laast(a));
    const staar = liste.filter(a => a !== maal && laast(a));
    this.P.anlegg = this.P.anlegg.filter(a => !borte.includes(a));
    for (const a of borte) if (this._ferdigflater) this._ferdigflater.delete(a.id);
    RorUI.valgt = null;
    RorUI._kobleFra = null;
    this._ikkeMerk = true;
    try { this.byttAnlegg(maal.id); } finally { this._ikkeMerk = false; }
    this.status(`${liste.length} røranlegg er slått sammen til «${maal.navn || 'Rør'}»: ${sam.punkter} punkt`
      + (sam.felles ? `, ${sam.felles} sto i flere av dem og er tatt med én gang` : '')
      + (sam.omdopt ? `, ${sam.omdopt} hadde samme navn som et annet punkt og fikk « (2)» bak` : '')
      + (staar.length ? ` · ${staar.map(a => `«${a.navn || 'Rør'}»`).join(', ')} kommer fra Makin og blir stående, `
        + 'men telles ikke – det kan hentes på nytt' : ''));
    return maal;
  },

  /**
   * Gjør et prosjekt klart til bruk: pakker inn gamle filer, og setter opp
   * `ip`, `vip`, `mal` og `tomt` som vinduer inn i det aktive anlegget.
   *
   * De fire feltene slas opp over to hundre steder i programmet. A skrive om
   * alle sammen ville vaert bade stort og risikabelt, og det er unødvendig:
   * med aksessorer lander bade `P.ip.push(…)` og `P.vip = […]` riktig sted,
   * uten at et eneste oppslag ma røres.
   *
   * `enumerable: false` er nøkkelen. Feltene finnes for koden, men ikke for
   * lagringen - hverken JSON.stringify eller structuredClone tar dem med. Da
   * inneholder fila bare `anlegg`, ikke to sett av samme data som kan komme i
   * utakt.
   *
   * Merk: alt som gar gjennom Object.keys(P), for-in, Object.assign({}, P)
   * eller spredning ville mistet feltene. Programmet gjør ikke noe av det
   * noe sted, men det er verdt a huske om det endrer seg.
   */
  klargjorProsjekt(P) {
    if (!P) return P;
    /* DE FERDIGE FLATENE HØRER TIL ETT PROSJEKT.
       Åpner man et annet, ville de gamle blitt liggende som terreng under et
       anlegg de ikke har noe med å gjøre – og de er høydemodeller i UTM, så
       ingenting ville sagt fra. De regnes billig opp igjen. */
    this._ferdigflater = null;
    // sonen hører til geometrien i DETTE prosjektet – se `_settSone`
    this._soneSatt = false;
    /* Det innmålte terrenget likeså – og det sitter inne i selve terrenget.
       Angre og åpne kommer begge hit, så her byttes overlaget ut. */
    this._tinflater = null;
    if (this._terreng && typeof Terreng !== 'undefined' && this._terreng instanceof Terreng) {
      this._terreng.overlag = this.tinOverlag(P);
    }
    /* ET PROSJEKT MED GEOMETRI ER IKKE «UBESTEMT».
       Flagget slettes med `delete` når man velger type, så det står ikke i den
       lagrede fila – og åpningen bygger prosjektet som
       `Object.assign(nyttProsjekt(), fila)`, der standardverdien `true` da
       kommer tilbake. Et ferdig tegnet prosjekt kom altså opp med «Hva skal du
       regne på?», og ett klikk der byttet ut hele det aktive anlegget: målt en
       tomt med 5 852 m³ skjæring som ble null, uten en angrepost.
       Prøven står her og ikke i `apne`, fordi det er den samme fella for
       import, for angre, og for hver annen vei et prosjekt kan komme inn. Et
       HELT NYTT prosjekt har ingen geometri og forblir ubestemt – det er
       nettopp da spørsmålet er på sin plass. */
    if (Array.isArray(P.anlegg) && P.anlegg.some(a => this._harGeometri(a))) {
      delete P.ubestemt;
    }
    if (typeof Tegner3d !== 'undefined') {
      Tegner3d._fulle = null;
      Tegner3d._fulleUtelatt = null;
      /* ET NYTT PROSJEKT ER ET NYTT SPØRSMÅL.
         `_andreRortAvBruker` husker at brukeren selv slo «alle anlegg» av, og
         da skal automatikken holde seg unna – men bare i DET prosjektet. Sto
         flagget igjen, ville en enslig veg han skrudde laget av på i går
         gjort at neste prosjekt med seks anlegg åpnet uten naboer, og
         ingenting sa hvorfor. Se Tegner3d._autoAndre. */
      Tegner3d._andreRortAvBruker = false;
      if (typeof Veg3d !== 'undefined') Veg3d.glemBakgrunn();
      if (typeof Tomt3d !== 'undefined') Tomt3d.glemBakgrunn();
    }
    /* SELVE FORMEN LIGGER I `prosjektform.js`, OG DET ER IKKE KOSMETIKK.
       Alt nedenfor var ren databehandling midt i en UI-fil, og app.js kan ikke
       lastes utenfor en nettleser. Derfor kunne ingen node-prøve nå den – og
       `test/anleggsprove.js` løste det ved å SKRIVE AV logikken øverst i seg
       selv. Kopien var to felt på etterskudd, og med hele aksessor-mekanismen
       revet ut herfra meldte prøven fortsatt «24 ok». Nå finnes logikken ett
       sted, og prøven laster den. */
    return Prosjektform.klargjor(P);
  },

  /** @deprecated Ligger i `prosjektform.js`. Beholdt så eldre kall virker. */
  moderniserMal(mal) { return Prosjektform.moderniserMal(mal); },


  /** Anlegget som er oppe i skjermen. */
  anlegg() { return this.P && this.P.anlegg ? this.P.anlegg.find(a => a.id === this.P.aktivt) || this.P.anlegg[0] : null; },

  /** Er det en tomt vi jobber med na? */
  erTomt() { const a = this.anlegg(); return !!a && a.type === 'tomt'; },

  /** Er det rør vi jobber med nå? */
  erRor() { const a = this.anlegg(); return !!a && a.type === 'ror'; },

  /** Er det et tegnet røranlegg vi jobber med nå? */
  erPlan() { const a = this.anlegg(); return !!a && a.type === 'ror' && !!(a.ror && a.ror.plan); },

  /** Er det en rørskisse – streker med type, uten høyder og grøft? Se RorPlan.bygg. */
  erSkisse() { return this.erPlan() && !!this.anlegg().ror.plan.skisse; },

  /** Er det et innmålt terreng (Triangulering) vi ser på nå? */
  erTin() { const a = this.anlegg(); return !!a && a.type === 'tin'; },

  /**
   * Om anlegget har masser som skal summeres – en veg eller en tomt.
   * Rør har grøftemasser for seg; et innmålt terreng er bakken, ikke et
   * inngrep, og skal verken stå i prosjektsummen eller bli en «ferdig flate».
   */
  erMasseanlegg(a) { return !!a && a.type !== 'ror' && a.type !== 'tin'; },

  /**
   * Har anlegget noe tegnet eller importert – en veg, en tomt, innmålte eller
   * tegnede rør? Kjøres på fila FØR den er ryddet (se `klargjorProsjekt`), så
   * hver liste prøves med Array.isArray: `plan.traseer.length` kastet for en
   * plan som var {}, true eller tekst, og åpningen veltet med tomme paneler.
   */
  _harGeometri(a) {
    const n = v => (Array.isArray(v) ? v.length : 0);
    return !!a && !!(n(a.ip) || (a.tomt && n(a.tomt.punkter))
      || (a.ror && n(a.ror.punkter)) || (a.ror && a.ror.plan && n(a.ror.plan.traseer))
      || (a.tin && n(a.tin.punkter)));
  },

  /* ================================================================
     ET FERDIG ANLEGG ER DET NYE TERRENGET

     Legger man en tomt i prosjektet, er den ikke lenger en tegning oppå en li
     – den ER bakken der. Graver man siden en veg over den, er det planum man
     graver fra, ikke lia som lå der før. Ellers teller den samme kubikken to
     ganger: én gang når tomta ble planert, én gang til når vegen ble gravd
     gjennom det samme.

     Terrenget som beregningene får, er derfor ikke lenger bare Kartverkets
     høydemodell. Det er høydemodellen ENDRET av de andre anleggene: der et
     annet anlegg har en ferdig flate, er det den som gjelder.

     REGELEN ER «ALLE DE ANDRE», og den er valgt fordi det er slik en plass
     ser ut: det du prosjekterer nå, går inn i et anlegg som er planlagt
     ferdig. Prisen er at to anlegg som ligger OPPÅ hverandre ser hverandre
     begge veier, og da er det ikke entydig hvem som kom først. Det sies det
     fra om – se `overlappendeAnlegg`.
     ================================================================ */

  /**
   * Den ferdige flaten til et anlegg, som en høydemodell i UTM.
   *
   * Gitteret et anlegg tegnes av er ikke et rutenett man kan slå opp i: vegens
   * noder følger senterlinjen og ligger tett på tvers og glissent på langs.
   * Her rasteriseres flaten inn i et jevnt rutenett i stedet – hver firkant i
   * gitteret fylles inn med interpolert høyde – og da er oppslaget ett
   * regnestykke, uansett hvilken form anlegget har.
   *
   * `zEtter` er landskapet slik det BLIR: ferdig flate der det bygges,
   * skråningene der de lander, dagens mark utenfor. Utenfor gitteret svarer
   * den NaN, og da faller oppslaget tilbake på høydemodellen.
   */
  ferdigflateAv(g, rute) {
    if (!g || !g.wx || !g.finnes) return null;
    const z = g.zEtter || g.zP || g.zT;
    if (!z) return null;
    /* BARE DER ANLEGGET FAKTISK HAR ENDRET BAKKEN.
       Gitteret har en kontekstring rundt inngrepet, og der ER `zEtter` bare
       terrenget om igjen. Tok man med ringen, byttet man ut Kartverkets
       høydemodell med en 1 m-rasterisering av seg selv over hele ringen – og
       det er ikke det samme tallet. Målt på en veg som ikke rører noen av
       nabotomtene: skjæringen «endret seg» fra 623 til 626 m³ av ingenting
       annet enn den omprøvingen.
       `harGrav` er inngrepets fotavtrykk – jordarbeidsflaten med skråningene.
       Utenfor den faller oppslaget gjennom til den ekte modellen. */
    const endra = g.harGrav || g.harVeg;
    if (!endra) return null;
    const n = g.nb * g.nh;
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    for (let k = 0; k < n; k++) {
      if (!g.finnes[k] || !endra[k]) continue;
      if (g.wx[k] < minX) minX = g.wx[k];
      if (g.wx[k] > maksX) maksX = g.wx[k];
      if (g.wy[k] < minY) minY = g.wy[k];
      if (g.wy[k] > maksY) maksY = g.wy[k];
    }
    if (!Number.isFinite(minX)) return null;
    const r = rute || 1;
    const nb = Math.max(2, Math.ceil((maksX - minX) / r) + 1);
    const nh = Math.max(2, Math.ceil((maksY - minY) / r) + 1);
    if (nb * nh > 4e6) return null;
    const ut = new Float32Array(nb * nh);
    const har = new Uint8Array(nb * nh);

    /* Hver firkant i gitteret males inn i rutenettet, ikke bare hjørnene. Med
       bare hjørnene ville vegen fått hull hver femte meter – det er
       profilavstanden – og et hull i det nye terrenget leses som «her er det
       ikke gjort noe», altså feil masse. */
    const trekant = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
      const iL = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / r));
      const iH = Math.min(nb - 1, Math.ceil((Math.max(ax, bx, cx) - minX) / r));
      const jL = Math.max(0, Math.floor((Math.min(ay, by, cy) - minY) / r));
      const jH = Math.min(nh - 1, Math.ceil((Math.max(ay, by, cy) - minY) / r));
      const omr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(omr) < 1e-12) return;
      const inv = 1 / omr;
      for (let j = jL; j <= jH; j++) {
        const py = minY + j * r;
        for (let i = iL; i <= iH; i++) {
          const px = minX + i * r;
          const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * inv;
          const w1 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv;
          const w2 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv;
          if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
          ut[j * nb + i] = az * w1 + bz * w2 + cz * w0;
          har[j * nb + i] = 1;
        }
      }
    };
    for (let j = 0; j < g.nh - 1; j++) {
      for (let i = 0; i < g.nb - 1; i++) {
        const k00 = j * g.nb + i, k10 = k00 + 1, k01 = k00 + g.nb, k11 = k01 + 1;
        if (!g.finnes[k00] || !g.finnes[k10] || !g.finnes[k01] || !g.finnes[k11]) continue;
        if (!endra[k00] || !endra[k10] || !endra[k01] || !endra[k11]) continue;
        if (g.celleSperre && g.celleSperre[k00]) continue;
        if (!Number.isFinite(z[k00]) || !Number.isFinite(z[k10])
          || !Number.isFinite(z[k01]) || !Number.isFinite(z[k11])) continue;
        trekant(g.wx[k00], g.wy[k00], z[k00], g.wx[k10], g.wy[k10], z[k10],
          g.wx[k11], g.wy[k11], z[k11]);
        trekant(g.wx[k00], g.wy[k00], z[k00], g.wx[k11], g.wy[k11], z[k11],
          g.wx[k01], g.wy[k01], z[k01]);
      }
    }
    let dekt = 0;
    for (let k = 0; k < har.length; k++) if (har[k]) dekt++;
    if (!dekt) return null;
    return {
      minX, minY, rute: r, nb, nh, z: ut, har, dekt,
      maksX: minX + (nb - 1) * r, maksY: minY + (nh - 1) * r,
      /** Høyden her, eller NaN utenfor. */
      ved(x, y) {
        const i = Math.round((x - this.minX) / this.rute);
        const j = Math.round((y - this.minY) / this.rute);
        if (i < 0 || j < 0 || i >= this.nb || j >= this.nh) return NaN;
        const k = j * this.nb + i;
        return this.har[k] ? this.z[k] : NaN;
      }
    };
  },

  /**
   * Høydemodellen slik de ANDRE anleggene har endret den.
   *
   * Beregningene rører terrenget gjennom én eneste metode – `z(x, y)` – og det
   * er hele grunnen til at dette lar seg gjøre uten å skrive dem om. Her
   * legges de ferdige flatene oppå, og resten faller gjennom til Kartverkets
   * modell.
   *
   * Finnes ingen ferdige flater, returneres terrenget selv. Da er det ingen
   * ekstra kostnad, og ingen tall endrer seg.
   */
  /**
   * En flate som ikke lenger står for anlegget slik det er NÅ, er ikke terreng.
   *
   * `_ferdigflater` var nøklet på anleggs-id alene, uten noe som sa hvilken
   * utgave av anlegget flaten var laget av. Søsterbufferen `Tegner3d._fulle`
   * bærer en nøkkel og blir prøvd mot den; denne gjorde det ikke. To måter det
   * gikk galt på, begge med feil TALL som utslag og ingenting som sa fra:
   *
   *  – Redigering. Bygg full detalj, hev så profilen på det ene anlegget.
   *    Vanlig redigering muterer `P.anlegg[…]` og går aldri gjennom setteren
   *    på `P`, så flaten blir liggende. De andre anleggene fortsetter å grave
   *    fra det gamle nivået – og merknaden nedenfor bekrefter uttrykkelig at
   *    de er «regnet mot terrenget slik X gjør det ferdig».
   *  – Sletting. `slettAnlegg` tar anlegget ut av `P.anlegg`, men flaten sto
   *    igjen. Anlegget fantes ikke lenger noe sted i bildet, og likevel gravde
   *    de andre fra planumet dets. `naboMerknad` tidde om det, fordi den slår
   *    navnet opp i `P.anlegg` og går ut når lista er tom.
   *
   * Nøkkelen er `_fullnokkel`, som dekker litt mer enn flaten avhenger av
   * (`faktorer` endrer ingen høyde). Det er riktig feilretning: da faller
   * oppslaget tilbake til rå mark fra Kartverket, i stedet for å svare med et
   * nivå som ikke gjelder lenger.
   */
  _ryddFerdigflater() {
    const f = this._ferdigflater;
    if (!f || !f.size) return f;
    const T = (typeof Tegner3d !== 'undefined') ? Tegner3d : null;
    for (const [id, flate] of [...f]) {
      const a = this.P.anlegg.find(x => x.id === id);
      if (!a || !flate || (T && flate.nokkel && flate.nokkel !== T._fullnokkel(a))) {
        f.delete(id);
      }
    }
    return f;
  },

  /**
   * Den ferdige flaten til en TOMT, regnet uten å gå veien om 3D.
   *
   * DETTE MÅ IKKE HENGE PÅ HVILKE PANELER MAN HAR ÅPNET.
   * `_ferdigflater` ble bare fylt fra 3D-modellen, av «alle anlegg»-laget. Da
   * regnet tomt 2 fra den bakken som lå der FØR tomt 1 ble gravd – med mindre
   * man tilfeldigvis hadde vært innom 3D først. Målt på to tomter som dekker
   * hverandre til halvparten: 7 176 m³ skjæring på tomt 2 enten tomt 1 fantes
   * eller ikke, altså den samme massen talt to ganger. Og verre enn tallet:
   * svaret var avhengig av hva man hadde klikket på.
   *
   * Flaten bygges nå av tomtas eget rutenett, som beregningen uansett lager.
   *
   * REGNET MOT RÅ BAKKE, ikke mot prosjektterrenget. Ellers ville A spurt om B
   * som spør om A. Naboens ferdige flate er dessuten en egenskap ved naboen,
   * ikke ved rekkefølgen de tilfeldigvis ble regnet i.
   */
  ferdigflateForTomt(a) {
    if (!a || a.type !== 'tomt' || !a.tomt || (a.tomt.punkter || []).length < 3) return null;
    const grunn = this.terreng;
    if (!grunn) return null;
    let r;
    try {
      r = Tomtmasser.beregnTomtemasser({
        tomt: { punkter: this.tomtIUtm(a.tomt), kanter: a.tomt.kanter,
          nivaa: this.tomtenivaaIUtm(a.tomt) },
        mal: a.mal, terreng: grunn, fjell: this.fjellmodellIUtm(),
        grense: a.tomt.omrissBetyr === 'yttergrense' ? this.tomtIUtm(a.tomt) : null,
        rutestorrelse: Math.max(1, a.mal.rutestorrelse || 1), bakkefaktor: this.bakkefaktor()
      });
    } catch (e) { return null; }
    const celler = (r && r.rutenett) || [];
    if (!celler.length) return null;

    const rute = Math.max(1, a.mal.rutestorrelse || 1);
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    for (const c of celler) {
      if (!Number.isFinite(c.zFerdig)) continue;
      if (c.x < minX) minX = c.x; if (c.x > maksX) maksX = c.x;
      if (c.y < minY) minY = c.y; if (c.y > maksY) maksY = c.y;
    }
    if (!Number.isFinite(minX)) return null;
    const nb = Math.max(2, Math.round((maksX - minX) / rute) + 1);
    const nh = Math.max(2, Math.round((maksY - minY) / rute) + 1);
    if (nb * nh > 4e6) return null;
    const z = new Float32Array(nb * nh);
    const har = new Uint8Array(nb * nh);
    for (const c of celler) {
      if (!Number.isFinite(c.zFerdig)) continue;
      const i = Math.round((c.x - minX) / rute), j = Math.round((c.y - minY) / rute);
      if (i < 0 || j < 0 || i >= nb || j >= nh) continue;
      z[j * nb + i] = c.zFerdig; har[j * nb + i] = 1;
    }
    return {
      minX, maksX, minY, maksY,
      /* Nærmeste rute, ikke interpolert: rutenettet ER oppløsningen beregningen
         har. En interpolasjon her ville funnet på høyder mellom celler som
         beregningen selv ikke kjenner. */
      ved(x, y) {
        const i = Math.round((x - this.minX) / rute), j = Math.round((y - this.minY) / rute);
        if (i < 0 || j < 0 || i >= nb || j >= nh) return NaN;
        const k = j * nb + i;
        return har[k] ? z[k] : NaN;
      }
    };
  },

  /**
   * Den ferdige flaten til en VEG, regnet uten å gå veien om 3D.
   *
   * Samme sak som `ferdigflateForTomt`, og av samme grunn: en veg som er ferdig
   * bygd er det TERRENGET nabotomta skal grave fra. Uten dette gravde tomta ved
   * siden av fra lia som lå der før vegen, og den samme kubikken sto på begge
   * regnestykkene – med mindre man tilfeldigvis hadde åpnet 3D først.
   *
   * Gitteret bygges av profilene: én rad per profil, og på tvers fra
   * skråningsfot til skråningsfot. Høyden er vegoverflaten inne på vegen og
   * jordarbeidsflaten utenfor – det er den flaten man står på etterpå.
   * Rasteriseringen gjør `ferdigflateAv`, som allerede finnes og er prøvd.
   */
  ferdigflateForVeg(a) {
    if (!a || a.type === 'tomt' || !this.terreng) return null;
    if (!Array.isArray(a.ip) || a.ip.length < 2
      || !Array.isArray(a.vip) || a.vip.length < 2) return null;
    let res, linje;
    try {
      /* Egen linje for naboen, ikke `this.linje` – den tilhører det ANLEGGET
         som står oppe. Sonen er prosjektets, se `byggLinje`. */
      linje = new Linjeforing(a.ip.map(q => {
        const u = Geo.tilUtm(q.lat, q.lon, this.sone);
        return { x: u.x, y: u.y, r: q.r || 0 };
      }));
      if (!linje || !(linje.lengde > 0)) return null;
      res = beregnMasser({
        linje, profil: new Vertikalprofil(vipTilLengde(a.vip, linje.lengde)),
        terreng: this.terreng,             // rå bakke – se `ferdigflateForTomt`
        mal: a.mal, fjell: this.fjellmodellIUtm(), faktorer: this.P.faktorer,
        tverrfallOverstyring: a.tverrfall, plasser: a.plasser,
        profilAvstand: this.P.profilAvstand, bakkefaktor: this.bakkefaktor()
      });
    } catch (e) { return null; }
    if (!res || !res.profiler || res.profiler.length < 2) return null;

    /* TVERS: foten på hver side, vegkantene, og jevnt imellom. Knekkpunktene
       må være noder, ellers blir skråningsfoten sagtannet – og fotavtrykket er
       det nabotomta faktisk skal grave fra. */
    const KOL = 25;
    const rader = res.profiler;
    const nb = KOL, nh = rader.length;
    const n = nb * nh;
    if (n > 4e6) return null;
    const wx = new Float64Array(n), wy = new Float64Array(n);
    const z = new Float32Array(n);
    const finnes = new Uint8Array(n), harGrav = new Uint8Array(n);
    for (let j = 0; j < nh; j++) {
      const pr = rader[j];
      const geo = pr.geometri || (res.geometriFor ? res.geometriFor(pr.s).geometri : null);
      if (!geo || !geo.jord || geo.jord.length < 2) continue;
      const hbV = pr.halvbreddeVenstre != null ? pr.halvbreddeVenstre : pr.halvbredde;
      const hbH = pr.halvbreddeHoyre != null ? pr.halvbreddeHoyre : pr.halvbredde;
      const tV = pr.fotVenstre, tH = pr.fotHoyre;
      const hoyde = (liste, t) => {
        if (!liste || !liste.length) return NaN;
        if (t <= liste[0][0]) return liste[0][1];
        if (t >= liste[liste.length - 1][0]) return liste[liste.length - 1][1];
        for (let i = 0; i < liste.length - 1; i++) {
          if (t >= liste[i][0] && t <= liste[i + 1][0]) {
            const d = liste[i + 1][0] - liste[i][0];
            if (d < 1e-9) return liste[i][1];
            return liste[i][1] + (t - liste[i][0]) / d * (liste[i + 1][1] - liste[i][1]);
          }
        }
        return NaN;
      };
      /* KOLONNENE UTENFOR VEGEN LEGGES PÅ PROFILETS EGNE KNEKKPUNKT.
         Her sto seks jevne steg fra vegkanten ut til foten. Jordarbeidsflaten
         har knekk der skulderen slutter, der grøftas innerskråning treffer
         bunnen, og der bunnen slutter – og et jevnt steg skjærer hjørnene av
         dem. Målt mot 3D-modellens eget gitter: 0,363 m avvik langs HELE vegen
         ved skulderkanten, og 0,229 m ved grøfta.

         `sider[side].knekk` er den samme lista masser.js marsjerte ut, med t
         målt utover fra senterlinjen. De tre første etter vegkanten er nettopp
         skulderen og grøfta; resten av kolonnene fordeles utover til foten,
         der flaten uansett er rett. */
      const ute = {};
      for (const side of [-1, 1]) {
        const kant = side < 0 ? hbV : hbH;
        const fot = side < 0 ? -tV : tH;
        const kn = (pr.sider && pr.sider[side] && pr.sider[side].knekk) || [];
        const rad = [kant];
        for (const q of kn) {
          if (rad.length >= 4) break;
          if (q.t > rad[rad.length - 1] + 1e-6 && q.t < fot - 1e-6) rad.push(q.t);
        }
        while (rad.length < 6) {
          const sist = rad[rad.length - 1];
          rad.push(sist + (fot - sist) / (7 - rad.length));
        }
        rad.push(fot);
        ute[side] = rad;
      }
      for (let i = 0; i < nb; i++) {
        const k = j * nb + i;
        /* Fast kolonneskjema: 0 = venstre fot, 6 og 18 = vegkantene,
           24 = høyre fot. Da blir fot og vegkant sammenhengende kanter. */
        let t;
        if (i <= 6) t = -ute[-1][6 - i];
        else if (i >= 18) t = ute[1][i - 18];
        else t = -hbV + (hbV + hbH) * ((i - 6) / 12);
        const p = linje.punktMedAvvik(pr.s, t);
        wx[k] = p.x; wy[k] = p.y;
        // vegoverflaten inne på vegen, jordarbeidsflaten utenfor
        const zz = (t >= -hbV && t <= hbH && geo.veg && geo.veg.length > 1)
          ? hoyde(geo.veg, t) : hoyde(geo.jord, t);
        if (!Number.isFinite(zz)) continue;
        z[k] = zz; finnes[k] = 1; harGrav[k] = 1;
      }
    }
    return this.ferdigflateAv({ wx, wy, zEtter: z, finnes, harGrav, nb, nh }, 1);
  },

  /**
   * Anleggene som er BYGGET FØR dette – de eneste som har rørt bakken ennå.
   *
   * Rekkefølgen er den anleggene står i på lista. Det er den samme rekkefølgen
   * man ser i anleggsvelgeren, og den man kan endre.
   */
  _bygdFoer(id) {
    const liste = (this.P && Array.isArray(this.P.anlegg)) ? this.P.anlegg : [];
    const meg = id != null ? id : (this.P && this.P.aktivt);
    const i = liste.findIndex(a => a.id === meg);
    return i <= 0 ? [] : liste.slice(0, i);
  },

  /**
   * Ferdige flater fra anleggene som er bygget FØR dette.
   *
   * HER STO «ALLE DE ANDRE», OG DET ER IKKE EN REKKEFØLGE – DET ER EN SIRKEL.
   * A ble regnet mot en verden der B var ferdig, og B mot en verden der A var
   * ferdig. Der de overlapper trakk begge fra for den samme utgravingen, og da
   * er det ingen som graver den. Kubikken ble ikke talt to ganger, den forsvant.
   *
   * Målt på to tomter med 15 × 30 m felles felt, A på kote 97 og B på kote 95:
   *
   *     Tomt A alene           2 329 m³ skjæring
   *     Tomt A med B ved siden 1 440        – 890 fordi «B har alt gravd det»
   *     Tomt B alene           5 005
   *     Tomt B med A ved siden 4 366        – 639 fordi «A har alt gravd det»
   *
   *     slik det ble summert   5 805 m³
   *     bygger du A og så B    6 695 m³
   *     bygger du B og så A    6 445 m³
   *
   * 640–890 m³ skjæring manglet i prisgrunnlaget, og hvilken av de to riktige
   * summene som gjelder er ikke et regnestykke – det er et valg om hva man
   * graver først. Derfor ser hvert anlegg nå bare dem som står FORAN det på
   * lista: det første møter rå mark, det andre møter det første ferdig. Den
   * felles massen hører til den som tar den først, og rekkefølgen er noe man
   * bestemmer i stedet for noe som forsvinner.
   *
   * Selve FLATEN til en nabo er fremdeles regnet mot rå bakke – se
   * `ferdigflateForTomt`. Et ferdig planum ligger der det er prosjektert
   * uansett hva som lå under. Det som avhenger av rekkefølgen, er hvor mye
   * masse som må flyttes for å komme dit, og det er nettopp det som rettes her.
   */
  _naboflater() {
    const bufret = this._ryddFerdigflater() || new Map();
    const f = new Map();
    if (!this.P || !Array.isArray(this.P.anlegg)) return f;
    const T = (typeof Tegner3d !== 'undefined') ? Tegner3d : null;
    for (const a of this._bygdFoer()) {
      /* rør er ingen flate – de er under bakken og endrer ikke terrenget for
         noen. Et innmålt terreng ER bakken, og ligger i selve terrenget (se
         `tinOverlag`), ikke som en ferdig flate oppå. */
      if (!this.erMasseanlegg(a)) continue;
      /* Bygges ÉN gang per tilstand. `prosjektterreng` kalles inne i
         massebalansens halveringssøk – uten hurtiglageret ville hele naboen
         blitt regnet om for hver eneste prøvekote. */
      if (bufret.has(a.id)) { f.set(a.id, bufret.get(a.id)); continue; }
      const flate = a.type === 'tomt' ? this.ferdigflateForTomt(a) : this.ferdigflateForVeg(a);
      if (!flate) continue;
      if (T && T._fullnokkel) flate.nokkel = T._fullnokkel(a);
      if (!this._ferdigflater) this._ferdigflater = new Map();
      this._ferdigflater.set(a.id, flate);
      f.set(a.id, flate);
    }
    return f;
  },

  /**
   * Hvor mye av tomta de som bygges FØR denne allerede har tatt.
   *
   * Tomta regnes mot terrenget slik anleggene foran den på lista gjør det
   * ferdig – det er derfor den samme kubikken ikke blir talt to ganger. Men da
   * forsvinner den også ut av synet: tallet blir bare mindre, uten at noe sier
   * hvor mye eller hvorfor. Her regnes tomta ÉN gang til mot rå bakke, og
   * forskjellen er nettopp den massen de foran tar. Målt på to tomter som
   * dekker hverandre til halvparten: 7 176 m³ alene, 3 904 med naboen –
   * 3 272 m³ som før ble talt to ganger.
   *
   * MERK HVA TALLET BETYR ETTER AT REKKEFØLGEN BLE INNFØRT: det er ikke lenger
   * «det naboen tar uansett», men «det den foran meg tar fordi den bygges
   * først». Snur man rekkefølgen, flytter massen seg til det andre anlegget.
   * Den er ikke borte fra prosjektet, den står bare et annet sted – se
   * `_naboflater`.
   *
   * Regnes bare når en nabo faktisk overlapper. Ellers er svaret null, og en
   * hel ekstra beregning for å komme fram til det ville vært sløsing.
   */
  /**
   * Hvor mye av VEGEN de som bygges før den allerede har tatt.
   *
   * Samme sak som `naboOverlapp` gjør for en tomt, og av samme grunn: uten den
   * blir fradraget usynlig. En veg som går gjennom en ferdig tomt får et
   * mindre tall, og ingenting sier hvorfor.
   *
   * Regnes bare når en flate foran faktisk overlapper vegens fotavtrykk.
   * Ellers er svaret null, og en hel ekstra beregning for å komme fram til det
   * ville vært sløsing – vegen er det dyreste anlegget å regne om igjen.
   */
  vegOverlapp() {
    if (!this.resultat || !this.resultat.sum || !this.linje) return null;
    const flater = [];
    for (const [id, f] of (this._naboflater() || new Map())) {
      if (id === this.P.aktivt || !f) continue;
      flater.push(f);
    }
    if (!flater.length) return null;
    /* Fotavtrykket til vegen, med skråningene: senterlinja utvidet med det
       videste utslaget noe profil har. Grovt, men det trengs bare til å avgjøre
       OM det er verdt å regne en gang til. */
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    let vidde = 10;
    for (const pr of (this.resultat.profiler || [])) {
      vidde = Math.max(vidde, Math.abs(pr.fotVenstre || 0), Math.abs(pr.fotHoyre || 0),
        (pr.halvbredde || 0) + 5);
    }
    const steg = Math.max(1, this.linje.lengde / 200);
    for (let s = 0; s <= this.linje.lengde; s += steg) {
      const q = this.linje.punktVed(s);
      if (!q) continue;
      if (q.x - vidde < minX) minX = q.x - vidde;
      if (q.x + vidde > maksX) maksX = q.x + vidde;
      if (q.y - vidde < minY) minY = q.y - vidde;
      if (q.y + vidde > maksY) maksY = q.y + vidde;
    }
    if (!Number.isFinite(minX)) return null;
    const roerer = flater.some(f => !(f.minX > maksX || f.maksX < minX
      || f.minY > maksY || f.maksY < minY));
    if (!roerer) return null;
    let raa;
    try {
      raa = beregnMasser({
        linje: this.linje, profil: this.vprofil, terreng: this.terreng,
        mal: this.P.mal, fjell: this.fjellmodell, faktorer: this.P.faktorer,
        tverrfallOverstyring: this.P.tverrfall, plasser: this.P.plasser,
        profilAvstand: this.P.profilAvstand, bakkefaktor: this.bakkefaktor()
      });
    } catch (e) { return null; }
    const n = this.resultat.sum;
    if (!raa || !raa.sum) return null;
    const d = felt => Math.max(0, (raa.sum[felt] || 0) - (n[felt] || 0));
    const ut = {
      skjaering: d('skjaering'), fylling: d('fylling'), rensk: d('rensk'),
      matjord: 0, skjaeringFjell: d('skjaeringFjell')
    };
    ut.noe = (ut.skjaering + ut.fylling + ut.rensk) > 0.5;
    return ut;
  },

  /**
   * Grovt rektangel rundt det anlegget som er oppe, skråningene medregnet.
   *
   * Brukes bare til å avgjøre OM en nabo kan ha rørt noe – aldri til å regne
   * med. Svarer `null` når det ikke går an å si, og da slipper alle naboer
   * gjennom: et forbehold for mye er bedre enn ett for lite.
   */
  _mittOmraade() {
    const a = this.anlegg();
    if (!a) return null;
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    const ta = (x, y, m) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x - m < minX) minX = x - m; if (x + m > maksX) maksX = x + m;
      if (y - m < minY) minY = y - m; if (y + m > maksY) maksY = y + m;
    };
    if (a.type === 'tomt') {
      const p = this.tomtIUtm(a.tomt);
      if (!p || p.length < 3) return null;
      /* Skråningene går utenfor omrisset. Søkebredden er taket for hvor langt,
         så den er den trygge marginen her. */
      const m = Math.max(10, this.P.mal.maksSokebredde || 45);
      for (const q of p) ta(q.x, q.y, m);
    } else {
      if (!this.linje || !(this.linje.lengde > 0)) return null;
      let vidde = 10;
      for (const pr of ((this.resultat && this.resultat.profiler) || [])) {
        vidde = Math.max(vidde, Math.abs(pr.fotVenstre || 0), Math.abs(pr.fotHoyre || 0),
          (pr.halvbredde || 0) + 5);
      }
      const steg = Math.max(1, this.linje.lengde / 200);
      for (let s = 0; s <= this.linje.lengde; s += steg) {
        const q = this.linje.punktVed(s);
        if (q) ta(q.x, q.y, vidde);
      }
    }
    return Number.isFinite(minX) ? { minX, maksX, minY, maksY } : null;
  },

  naboOverlapp(polygon, t) {
    if (!polygon || polygon.length < 3) return null;
    const flater = [];
    for (const [id, f] of (this._naboflater() || new Map())) {
      if (id === this.P.aktivt || !f) continue;
      flater.push(f);
    }
    if (!flater.length) return null;
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    for (const q of polygon) {
      if (q.x < minX) minX = q.x; if (q.x > maksX) maksX = q.x;
      if (q.y < minY) minY = q.y; if (q.y > maksY) maksY = q.y;
    }
    const roerer = flater.some(f => !(f.minX > maksX || f.maksX < minX
      || f.minY > maksY || f.maksY < minY));
    if (!roerer) return null;
    let raa;
    try {
      raa = Tomtmasser.beregnTomtemasser({
        tomt: { punkter: polygon, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
        mal: this.P.mal, terreng: this.terreng, fjell: this.fjellmodellIUtm(),
        grense: t.omrissBetyr === 'yttergrense' ? this.tomtIUtm(t) : null,
        rutestorrelse: Math.max(1, this.P.mal.rutestorrelse), bakkefaktor: this.bakkefaktor()
      });
    } catch (e) { return null; }
    const n = this.resultat && this.resultat.sum;
    if (!n || !raa || !raa.sum) return null;
    const d = (felt) => Math.max(0, (raa.sum[felt] || 0) - (n[felt] || 0));
    const ut = {
      skjaering: d('skjaering'), fylling: d('fylling'), rensk: d('rensk'),
      matjord: d('matjord'), skjaeringFjell: d('skjaeringFjell')
    };
    ut.noe = (ut.skjaering + ut.fylling + ut.rensk) > 0.5;
    return ut;
  },

  prosjektterreng() {
    const grunn = this.terreng;
    if (!grunn) return grunn;
    const flater = [];
    for (const [id, f] of (this._naboflater() || new Map())) {
      if (id === this.P.aktivt || !f) continue;
      flater.push(f);
    }
    if (!flater.length) return grunn;
    return {
      _grunn: grunn, _flater: flater,
      sone: grunn.sone, res: grunn.res, mangler: grunn.mangler,
      z(x, y) {
        for (let i = 0; i < this._flater.length; i++) {
          const zz = this._flater[i].ved(x, y);
          if (Number.isFinite(zz)) return zz;
        }
        return this._grunn.z(x, y);
      },
      dekning(...a) { return this._grunn.dekning.apply(this._grunn, a); },
      lastOmraade(...a) { return this._grunn.lastOmraade.apply(this._grunn, a); },
      // masse kjørt på siden DTM1 – se Terreng.kjortPaa og matjorda i tomtmasser
      kjortPaa(x, y) { return this._grunn.kjortPaa ? this._grunn.kjortPaa(x, y) : 0; }
    };
  },

  /* ================================================================
     INNMÅLT TERRENG (TRIANGULERING)

     Kartverkets DTM1 er bakken slik den var da området sist ble skannet. Er
     det fylt eller gravd siden, regner tomta på terreng som ikke finnes. Et
     innmålt terreng er punktene fra i dag, triangulert – og når brukeren slår
     på «Bruk som terreng», er det bakken innenfor ytterkanten av punktene.
     Utenfor står DTM1 som før.

     Flaten legges i selve terrenget (`Terreng.overlag`), ikke i
     `prosjektterreng`: den er rå bakke, og alt som leser rå bakke – naboenes
     ferdige flater, profilene, 3D – skal se den. Se `Terreng.z`.
     ================================================================ */

  /** Trekantflaten til et innmålt terreng, bygget én gang per tilstand. */
  tinFlate(a) {
    if (!a || !a.tin || !Array.isArray(a.tin.punkter) || a.tin.punkter.length < 3) return null;
    const t = a.tin, P = t.punkter;
    const nokkel = [P.length, P[0].e, P[0].n, P[P.length - 1].e, P[P.length - 1].z,
      (t.utelatt || []).join(','), t.makskant, t.sone, (t.med || []).join(','), (t.uten || []).join(',')].join('|');
    if (!this._tinflater) this._tinflater = new Map();
    const b = this._tinflater.get(a.id);
    if (b && b.nokkel === nokkel) return b.flate;
    const flate = Triangulering.lagFlate(P, { utelatt: t.utelatt, makskant: t.makskant, med: t.med, uten: t.uten });
    this._tinflater.set(a.id, { nokkel, flate });
    return flate;
  },

  /**
   * Flatene som er bakken nå: de innmålte terrengene der «Bruk som terreng»
   * er på, som oppslag i prosjektets sone. Ligger punktene i en annen sone,
   * regnes hvert oppslag om – sjelden, og bare innenfor rammen.
   */
  tinOverlag(P = this.P) {
    const ut = [];
    if (!P || !Array.isArray(P.anlegg)) return ut;
    for (const a of P.anlegg) {
      if (!a || a.type !== 'tin' || !a.tin || a.tin.bruk !== true) continue;
      const f = this.tinFlate(a);
      if (!f || !f.boks) continue;
      const fra = this.sone, til = a.tin.sone || this.sone;
      if (fra === til) {
        ut.push({ ved: (x, y) => Triangulering.hoyde(f, x, y) });
      } else {
        ut.push({ ved: (x, y) => { const g = Geo.fraUtm(x, y, fra), u = Geo.tilUtm(g.lat, g.lon, til); return Triangulering.hoyde(f, u.x, u.y); } });
      }
    }
    return ut;
  },

  /**
   * Den samme tomta regnet mot vanlig kart (DTM1), uten det innmålte terrenget.
   *
   * Forskjellen er det punktene endrer i prisgrunnlaget: masse som er spart
   * fordi det alt er fylt, eller som kommer i tillegg. Uten den er det godkjente
   * terrenget et tall som bare er annerledes – ingen ser hvor mye det betyr.
   * Overlaget tas av mens det regnes og settes tilbake; fjellmodellen følger
   * med (se `tinTillegg`). Null når det ikke finnes noe innmålt terreng i bruk,
   * eller når det ikke rører tomta.
   */
  tinMotKart(polygon, t) {
    const terr = this._terreng;
    if (!terr || !terr.overlag || !terr.overlag.length || !this.resultat || !this.resultat.sum) return null;
    const lagret = terr.overlag;
    let raa;
    try {
      terr.overlag = [];
      raa = Tomtmasser.beregnTomtemasser({
        tomt: { punkter: polygon, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
        mal: this.P.mal, faktorer: this.P.faktorer,
        terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm(),
        grense: t.omrissBetyr === 'yttergrense' ? this.tomtIUtm(t) : null,
        rutestorrelse: this.P.mal.rutestorrelse, bakkefaktor: this.bakkefaktor()
      });
    } catch (e) { return null; } finally { terr.overlag = lagret; }
    if (!raa || !raa.sum) return null;
    const n = this.resultat.sum;
    const noe = ['skjaering', 'fylling', 'matjord', 'skjaeringFjell', 'rensk', 'utskifting']
      .some(f => Math.abs((n[f] || 0) - (raa.sum[f] || 0)) > 0.5);
    return noe ? { sum: raa.sum, balanse: this.tomtebalanse(raa.sum) } : null;
  },

  /**
   * Hvor mye bakken ligger over DTM1 – til fjellmodellen, så berget måles
   * fra den gamle bakken og ikke fra toppen av en fylling (se
   * Fjellmodell.tillegg). Null når ingen innmålt flate er i bruk.
   */
  tinTillegg() {
    const t = this._terreng;
    if (!t || !t.kjortPaa || !t.overlag || !t.overlag.length) return null;
    return (x, y) => t.kjortPaa(x, y);
  },

  /**
   * Noe ved et innmålt terreng er endret: punktene, et utelatt punkt,
   * kantlengden eller knappen. Overlaget byttes, og alt som har bygget på
   * den gamle bakken glemmes – naboflatene og 3D-bakgrunnene.
   */
  tinEndret(regn = true) {
    if (this._terreng && this._terreng instanceof Terreng) this._terreng.overlag = this.tinOverlag();
    this._ferdigflater = null;
    if (typeof Tegner3d !== 'undefined') { Tegner3d._fulle = null; Tegner3d._fulleUtelatt = null; }
    if (typeof Veg3d !== 'undefined') { Veg3d.glemBakgrunn(); Veg3d._traerFor = null; Veg3d._gitterFor = null; }
    if (typeof Tomt3d !== 'undefined') { Tomt3d.glemBakgrunn(); Tomt3d._traerFor = null; Tomt3d._gitterFor = null; }
    if (typeof Tin3d !== 'undefined') Tin3d.glem();
    if (regn) this.planlegg(30);
  },

  /**
   * Regner det innmålte terrenget mot DTM1: hvor mye som er fylt eller
   * gravd siden Kartverket skannet. Sammenligningen er alltid mot DTM1 –
   * ellers ville flaten blitt målt mot seg selv i det øyeblikket den ble
   * brukt som terreng.
   */
  async beregnTin() {
    if (!this.erTin()) return null;
    const runde = this._tinRunde = (this._tinRunde || 0) + 1;
    const a = this.anlegg(), t = a.tin;
    const vis = () => {
      Kart.tegn();
      if (typeof TinUI !== 'undefined') TinUI.vis();
      if (typeof Tin3d !== 'undefined' && Tin3d.aktiv) Tin3d.tegn();
      this.visNokkeltal();
      this.visProsjektmasser();
    };
    const f = this.tinFlate(a);
    if (!f || !f.tri.length) { this.resultat = null; vis(); return null; }
    if (!this._soneSatt && t.sone) { this.sone = t.sone; this._soneSatt = true; }
    if (!this.terreng || this.terreng.sone !== this.sone || this.terreng.res !== 1) {
      this.terreng = new Terreng(this.sone, 1);
      this._terrengnokkel = '';
    }
    /* Rammen rundt punktene i prosjektets sone. Et par meter klaring, så
       oppslagene langs kanten har alle fire DTM-rutene. */
    const tilProsjekt = (t.sone && t.sone !== this.sone)
      ? p => { const g = Geo.fraUtm(p.e, p.n, t.sone), u = Geo.tilUtm(g.lat, g.lon, this.sone); return { x: u.x, y: u.y }; }
      : p => ({ x: p.e, y: p.n });
    /* Hylsteret rundt alle punktene, ikke ytterkanten: et klikk som legger
       til en trekant skal ikke trenge en ny runde mot Kartverket, og en flate
       med øyer har mer enn én kant. */
    const omriss = f.hylster.map(i => tilProsjekt(f.punkter[i]));
    const nokkel = 'tin#' + this.sone + '#' + omriss.map(q => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join('|');
    const anleggFoer = this.P.aktivt;
    if (nokkel !== this._terrengnokkel) {
      await this.medHenteboks('Henter terrengdata fra Kartverket',
        fram => this.terreng.lastOmraade(omriss, 15, fram));
      if (this.P.aktivt !== anleggFoer || runde !== this._tinRunde) return null;
      this._terrengnokkel = nokkel;
      if (this.terreng.mangler.size) {
        this.status(`⚠ Fikk ikke ${this.terreng.mangler.size} terrengfliser – deler av flaten mangler DTM1`);
      }
    }
    const dtm = (t.sone && t.sone !== this.sone)
      ? (e, n) => { const g = Geo.fraUtm(e, n, t.sone), u = Geo.tilUtm(g.lat, g.lon, this.sone); return this.terreng.zDtm(u.x, u.y); }
      : (e, n) => this.terreng.zDtm(e, n);
    const sum = Triangulering.regnMot(f, dtm);
    const punkter = t.punkter.map(p => ({ navn: p.navn, e: p.e, n: p.n, z: p.z, dtm: dtm(p.e, p.n),
      ute: (t.utelatt || []).includes(p.navn) }));
    this.resultat = { type: 'tin', flate: f, sum: null, tin: sum, punkter,
      mistenkelige: Triangulering.mistenkelige(t.punkter.filter(p => !(t.utelatt || []).includes(p.navn))),
      sone: this.sone, dtm };
    this.merkResultat();
    vis();
    return this.resultat;
  },

  /**
   * Merknaden om at tallene ikke lenger står mot rå bakke.
   *
   * DETTE MÅ STÅ. Skjæringen på vegen gikk fra 623 til 985 m³ i det tomta ved
   * siden av ble regnet ferdig – ikke fordi noen rørte vegen, men fordi bakken
   * den graver fra er en annen nå. Et tall som endrer seg med tre hundre kubikk
   * uten et ord er den slags som blir oppdaget på plassen.
   */
  naboMerknad(res) {
    if (!res || !Array.isArray(res.merknader)) return;
    /* MERKNADEN MÅ NAVNGI DE SAMME ANLEGGENE SOM REGNESTYKKET BRUKTE.
       Her sto `_ryddFerdigflater()`, altså hurtiglageret. Det holder på flater
       fra anlegg man har vært innom før, også dem som står BAK dette på lista
       og derfor ikke er med i beregningen i det hele tatt. Merknaden ville da
       fortelle at tallene sto mot et anlegg de ikke sto mot. `_naboflater()`
       er lista over dem som faktisk ble brukt – se `_bygdFoer`. */
    /* OG BARE DE SOM FAKTISK RØRER DETTE ANLEGGET.
       Merknaden sa «Regnet mot terrenget slik Tomt A gjør det ferdig» om hver
       eneste forgjenger, uansett hvor den lå. Målt på to tomter med en veg
       imellom: Tomt A sluttet 4,75 m fra vegkanten, vegens tall var IDENTISKE
       med og uten henne – 767 m³ begge veier – og merknaden sto der likevel.

       Et forbehold på tall ingenting har rørt er ikke en opplysning, det er
       støy. Og verre: den lærer folk å lese forbehold som pynt, slik at den
       dagen naboen FAKTISK tok 514 m³, står den samme setningen der og blir
       lest like fort forbi. Nå må flaten overlappe det dette anlegget dekker. */
    const f = this._naboflater() || new Map();
    const mitt = this._mittOmraade();
    const navn = [];
    for (const [id, fl] of f) {
      const a = this.P.anlegg.find(x => x.id === id);
      if (!a) continue;
      if (mitt && fl && (fl.minX > mitt.maksX || fl.maksX < mitt.minX
        || fl.minY > mitt.maksY || fl.maksY < mitt.minY)) continue;
      navn.push(a.navn || a.type);
    }
    /* «UBYGGELIG» HENGER IKKE PÅ REKKEFØLGEN – DEN KOMMER LENGER NEDE.
       Her sto `return` når det ikke fantes noen naboflate å regne mot. Det gikk
       bra så lenge regelen var «alle de andre», for da fantes det alltid en så
       snart det var to anlegg. Med rekkefølgen har det FØRSTE anlegget ingen
       foran seg – og da forsvant også varselet om at to anlegg ligger oppå
       hverandre, som handler om at det ikke lar seg bygge og ikke om hvem som
       graver fra hvem. Derfor: bare selve merknaden om hva tallene står mot
       henger på `navn`, resten av rutinen kjører uansett. */
    if (navn.length) this._naboTekst(res, navn);
    this._tinMerknad(res, mitt);
    this._ubyggeligMerknad(res);
  },

  /**
   * HVILKEN BAKKE TALLENE STÅR MOT, NÅR DET FINNES ET INNMÅLT TERRENG HER.
   *
   * Knappen «Bruk som terreng» sitter i et annet anlegg. Sto den av, regnet
   * tomta mot DTM1 – fyllinga som er kjørt på siden fantes ikke – og ingenting
   * i tomtebildet sa fra. Sto den på, var tallene noe annet enn kartet over
   * Kartverkets terreng får en til å tro. Begge deler skal stå her, men bare
   * når punktene faktisk ligger der anlegget er (samme regel som naboene).
   */
  _tinMerknad(res, mitt) {
    if (!res || !Array.isArray(res.merknader) || !this.P || !Array.isArray(this.P.anlegg)) return;
    for (const a of this.P.anlegg) {
      if (a.type !== 'tin' || a.id === this.P.aktivt) continue;
      const f = this.tinFlate(a);
      if (!f || !f.kant.length) continue;
      const fra = a.tin.sone || this.sone;
      let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
      for (const i of f.kant) {
        let x = f.punkter[i].e, y = f.punkter[i].n;
        if (fra !== this.sone) { const g = Geo.fraUtm(x, y, fra), u = Geo.tilUtm(g.lat, g.lon, this.sone); x = u.x; y = u.y; }
        minX = Math.min(minX, x); maksX = Math.max(maksX, x); minY = Math.min(minY, y); maksY = Math.max(maksY, y);
      }
      if (mitt && (minX > mitt.maksX || maksX < mitt.minX || minY > mitt.maksY || maksY < mitt.minY)) continue;
      const navn = '«' + (a.navn || 'Innmålt terreng') + '»';
      res.merknader.push({ type: 'innmalt',
        tekst: a.tin.bruk
          ? `Regnet mot det innmålte terrenget ${navn} der punktene ligger, og mot Kartverkets DTM1 utenfor. `
            + 'Masse som er kjørt på eller gravd bort siden DTM1 ble skannet, er dermed med – berget måles fra den gamle bakken.'
          : `${navn} er målt inn her, men ikke godkjent som terreng. Tallene står mot Kartverkets DTM1, slik marka var `
            + 'da den ble skannet. Trykk «Godkjenn og bruk som terreng» i det anlegget for å regne mot terrenget i dag.' });
    }
  },

  /** Merknaden om hva tallene står mot – bare når noe faktisk står foran. */
  _naboTekst(res, navn) {
    /* MED TALL, IKKE BARE ET FORBEHOLD.
       «Regnet mot naboens ferdige flate» sier at tallet er noe annet enn man
       tror, men ikke hvor mye. Overlappen er den massen naboen tar – den som
       ellers ville stått på begge regnestykkene. */
    const tok = res.naboTok;
    const kubikk = v => Rapport.tall(v, 0) + ' m³';
    res.merknader.push({ type: 'naboanlegg',
      tekst: 'Regnet mot terrenget slik ' + navn.join(' og ') + ' gjør det ferdig – '
        + 'ikke mot dagens mark. ' + (navn.length === 1 ? 'Det anlegget står' : 'De anleggene står')
        + ' foran dette i listen og bygges først, så der '
        + (navn.length === 1 ? 'det' : 'de') + ' har planert eller fylt, er det den nye '
        + 'flaten det graves fra. Endrer du rekkefølgen, endrer tallene seg.'
        + (tok && tok.noe
          ? ' Overlapping: ' + [
            tok.skjaering > 0.5 ? kubikk(tok.skjaering) + ' skjæring' : null,
            tok.fylling > 0.5 ? kubikk(tok.fylling) + ' fylling' : null,
            tok.rensk > 0.5 ? kubikk(tok.rensk) + ' rensk' : null
          ].filter(Boolean).join(', ')
            + ' er tatt av det som bygges før, og står derfor ikke i tallene her. '
            + 'Massen er ikke borte – den ligger på det anlegget som tar den først.'
          : '') });
  },

  /**
   * TO ANLEGG PÅ SAMME BAKKE ER ENTEN ET MØTE ELLER EN BEGRAVELSE.
   *
   * «De dekker den samme bakken» er sant og nesten ubrukelig – det sier ikke
   * om de møtes pent i en kant eller om det ene er borte inne i det andre.
   * Med høydeforskjellen målt blir det ett spørsmål man kan svare på, og det
   * er den forskjellen som avgjør om anlegget lar seg bygge.
   *
   * Dette gjelder UAVHENGIG av rekkefølgen anleggene regnes i: at det ene
   * ligger åtte meter nede i det andre er like sant om man bygger det først
   * eller sist. Derfor står den for seg, utenfor merknaden om hva tallene er
   * regnet mot – se `naboMerknad`.
   */
  _ubyggeligMerknad(res) {
    if (!res || !Array.isArray(res.merknader)) return;
    const HALV_METER = 0.5;
    for (const o of this.overlappendeAnlegg()) {
      const dyp = Math.abs(o.verst);
      if (dyp < HALV_METER) {
        res.merknader.push({ type: 'naboanlegg',
          tekst: o.a + ' og ' + o.b + ' møtes på den samme bakken (' + o.ruter
            + ' ruter, høydeforskjell under en halv meter). Det går opp – men '
            + 'kontroller at overgangen mellom dem blir slik dere vil ha den.' });
        continue;
      }
      /* Den som ligger UNDERST er den som blir borte. */
      const under = o.verst < 0 ? o.a : o.b;
      const over = o.verst < 0 ? o.b : o.a;
      res.merknader.push({ type: 'ubyggelig',
        tekst: under + ' ligger ' + dyp.toFixed(1).replace('.', ',') + ' m UNDER ferdig nivå på '
          + over + ' der de møtes (' + o.ruter + ' ruter). Slik det står nå, blir '
          + under + ' begravd i ' + over + ' – det lar seg ikke bygge. '
          + 'Tre veier ut: hev ' + under + ', senk ' + over + ', eller flytt det '
          + 'ene til side for det andre.' });
    }
  },

  /**
   * Anlegg som dekker den samme bakken.
   *
   * Med regelen «alle de andre» ser to anlegg som ligger oppå hverandre
   * hverandre begge veier, og da er det ikke entydig hvem som var der først.
   * Tallene blir ikke gale av det, men de blir avhengige av hvilken rekkefølge
   * de sist ble regnet i – og det er nettopp den slags som må sies fra om, ikke
   * skjules.
   */
  overlappendeAnlegg() {
    const f = [...(this._ryddFerdigflater() || new Map())];
    const ut = [];
    for (let i = 0; i < f.length; i++) {
      for (let j = i + 1; j < f.length; j++) {
        const a = f[i][1], b = f[j][1];
        if (!a || !b) continue;
        if (a.minX > b.maksX || b.minX > a.maksX
          || a.minY > b.maksY || b.minY > a.maksY) continue;
        // randboksene møtes – tell hvor mange ruter som faktisk er dekket av begge
        let felles = 0;
        const x0 = Math.max(a.minX, b.minX), x1 = Math.min(a.maksX, b.maksX);
        const y0 = Math.max(a.minY, b.minY), y1 = Math.min(a.maksY, b.maksY);
        for (let y = y0; y <= y1; y += 2) {
          for (let x = x0; x <= x1; x += 2) {
            if (Number.isFinite(a.ved(x, y)) && Number.isFinite(b.ved(x, y))) felles++;
          }
        }
        if (felles > 4) {
          const navn = id => {
            const q = this.P.anlegg.find(z => z.id === id);
            return q ? (q.navn || q.type) : id;
          };
          /* HVOR MYE, OG HVEM AV DEM ER UNDERST.
             «De dekker samme bakken» er sant og nesten ubrukelig. Det man
             trenger å vite er om det ene ligger BEGRAVD i det andre, og med
             hvor mye – for det er forskjellen mellom to anlegg som møtes i en
             kant og en veg som forsvinner under en fylling. */
          let sumD = 0, antD = 0, verst = 0;
          for (let y = y0; y <= y1; y += 2) {
            for (let x = x0; x <= x1; x += 2) {
              const za = a.ved(x, y), zb = b.ved(x, y);
              if (!Number.isFinite(za) || !Number.isFinite(zb)) continue;
              const d = za - zb;
              sumD += d; antD++;
              if (Math.abs(d) > Math.abs(verst)) verst = d;
            }
          }
          const middel = antD ? sumD / antD : 0;
          ut.push({ a: navn(f[i][0]), b: navn(f[j][0]), ruter: felles,
            /* Positivt: A ligger OVER B. Negativt: A er begravd i B. */
            middel, verst, aId: f[i][0], bId: f[j][0] });
        }
      }
    }
    return ut;
  },

  /**
   * Skal eksporten gjelde hele prosjektet?
   *
   * MED ETT ANLEGG FINNES IKKE VALGET. «Alle i prosjektet» og «dette anlegget»
   * er da den samme filen, og en bryter som ikke gjør noe er verre enn ingen –
   * den får brukeren til å lete etter en forskjell som ikke er der. Derfor
   * svarer denne alltid nei så lenge prosjektet har ett anlegg, uansett hva
   * bryteren sto på sist.
   */
  alleAnlegg() {
    return this._eksportomfang === 'alle' && !!this.P && this.P.anlegg.length > 1;
  },

  settEksportomfang(omfang) {
    this._eksportomfang = omfang === 'alle' ? 'alle' : 'dette';
    this.visEksportomfang();
    this.malTilSkjema();                    // knappetekster og notis følger valget
  },

  /** Viser bryteren når den betyr noe, og skjuler den når den ikke gjør det. */
  visEksportomfang() {
    const boks = document.getElementById('eksportomfang');
    if (!boks) return;
    const flere = !!this.P && this.P.anlegg.length > 1;
    boks.classList.toggle('skjult', !flere);
    const na = this.alleAnlegg() ? 'alle' : 'dette';
    for (const b of boks.querySelectorAll('[data-omfang]')) {
      const pa = b.dataset.omfang === na;
      b.classList.toggle('aktiv', pa);
      b.setAttribute('aria-pressed', pa ? 'true' : 'false');
    }
  },

  /** Bytter hvilket anlegg som er oppe. */
  byttAnlegg(id) {
    if (!this.P.anlegg.some(a => a.id === id)) return;
    this.merk('bytt anlegg');
    this.P.aktivt = id;
    /* Terrengnøkkelen henger pa geometrien til det forrige anlegget. Uten a
       nullstille den ville programmet trodd at terrenget allerede var lastet
       for et helt annet sted pa kartet. */
    this._terrengnokkel = '';
    this.resultat = null;
    /* 3D-KAMERAET PEKER PÅ DET FORRIGE ANLEGGET.
       Dreiepunktet, zoomen og øyeposisjonen ble satt for anlegget man kom fra.
       Uten dette sto de igjen: ovenfra fikk man et tomt bilde man måtte trykke
       ↺ på, og på bakken pekte gåposisjonen inn i et anlegg som ikke er der
       lenger, så `_bakkePos` ga null og kameraet falt stille tilbake til
       oversikten med skala 1.
       Med «Alle anlegg» på er det verre enn tomt: det forrige anlegget tegnes
       fortsatt, i blått, nøyaktig der kameraet peker – mens det nye ligger
       utenfor kanten. Man ser da et helt troverdig bilde av feil anlegg. */
    for (const vis of [typeof Veg3d !== 'undefined' ? Veg3d : null,
      typeof Tomt3d !== 'undefined' ? Tomt3d : null, typeof Ror3d !== 'undefined' ? Ror3d : null]) {
      if (!vis) continue;
      if (vis.modus === 'bakken') vis.settModus('oversikt', true);
      vis.senter = null; vis.fokus = null;
      vis.panX = 0; vis.panY = 0;
      vis._skalaSatt = false;
      vis.glemBakgrunn();              // bakgrunnen er et annet sett nå
    }
    if (this.erTomt()) Kart.settModus(this.P.tomt.punkter.length ? 'rediger' : 'tegnTomt');
    else Kart.settModus('rediger');
    this.visAnleggsvelger();
    this.visAnleggsvalg();
    this.malTilSkjema();
    this.tegnAlt();
    if (this.erTomt()) this.tomtEndret();
    else this.planlegg(60);
  },

  /** Legger til et anlegg og gar rett til det. */
  leggTilAnlegg(type) {
    this.merk('nytt anlegg');
    const brukt = this.P.anlegg.filter(a => a.type === type).length;
    const a = this.nyttAnlegg(type, (type === 'tomt' ? 'Tomt ' : 'Veg ') + (brukt + 1));
    this.P.anlegg.push(a);
    this.byttAnlegg(a.id);
    this.status(type === 'tomt'
      ? 'Ny tomt. Klikk rundt den i kartet, dobbeltklikk for å lukke.'
      : 'Ny veg. Velg «Tegn senterlinje» og klikk i kartet.');
  },

  /**
   * Et nytt tegnet røranlegg, rett i «Ny trase». Byttet er en del av det å
   * legge til – én angrepost, ikke to.
   */
  leggTilPlan(type = 'rorplan') {
    this.merk('nytt anlegg');
    const a = this.nyttAnlegg(type, RorUI._ledigNavn(type === 'rorskisse' ? 'Rørskisse' : 'Planlagte rør'));
    this.P.anlegg.push(a);
    this._ikkeMerk = true;
    try { this.byttAnlegg(a.id); } finally { this._ikkeMerk = false; }
    Kart.settModus('tegnTrase');
  },

  /**
   * Bytter mellom vegbildet og tomtebildet.
   *
   * Her sto det en anleggsvelger nede i kartverktøylinja, og resten av skjermen
   * ble staende som den var med noen knapper skjult. Det ble rotete: lengde-
   * profil og tverrprofil hører til en senterlinje som ikke finnes pa en tomt,
   * og de sto igjen halvtomme. Na er det to arbeidsbilder, og valget mellom dem
   * ligger øverst der man ser det.
   */
  async settModus(type) {
    if (!this.P) return;
    let a = this.P.anlegg.find(x => x.type === type && x.id === this.P.aktivt)
      || this.P.anlegg.find(x => x.type === type);
    if (!a) { this.leggTilAnlegg(type); return; }
    if (a.id !== this.P.aktivt) this.byttAnlegg(a.id);
    else this.visAnleggsvelger();
    if (type === 'tomt') await this.beregnTomt();
  },

  /** Viser riktig arbeidsbilde for det anlegget som er oppe. */
  /**
   * «Hva skal du lage?» – spørsmålet et nytt prosjekt stiller i stedet for å
   * gjette.
   *
   * Boksen ligger oppå kartet, ikke i en dialog: valget handler om hva som skal
   * tegnes DER, og en dialog midt på skjermen ville skjult stedet man nettopp
   * fant fram til. Den forsvinner ved første valg og kommer aldri igjen for det
   * prosjektet.
   */
  visAnleggsvalg() {
    // et punkt i et ubestemt prosjekt gjør det til et punktprosjekt – med ett steg
    if (typeof StegUI !== 'undefined' && this.P) StegUI.oppdater(this);
    const boks = document.getElementById('velganlegg');
    if (!boks) return;
    /* Stikkpunkt er ikke et anlegg – de står i hvert anlegg – så å sette
       punkt avgjør ikke hva prosjektet er. Spørsmålet holdes unna mens man
       setter punkt og så lenge det står punkt i kartet, men prosjektet er
       fortsatt ubestemt: tegner man en veg eller en tomt etterpå, blir det
       det ene anlegget, ikke et nummer to ved siden av et tomt et. */
    const punkt = typeof Kart !== 'undefined' && (Kart.modus === 'settPunkt' || Kart.stikkpunkter().length > 0);
    const spor = !!(this.P && this.P.ubestemt) && !punkt;
    boks.classList.toggle('skjult', !spor);
    this.visSkyliste(spor);
    if (!spor || boks._koblet) return;
    boks._koblet = true;
    for (const k of boks.querySelectorAll('[data-velg]')) {
      k.onclick = () => this.velgAnleggstype(k.dataset.velg);
    }
  },

  /**
   * I SKYEN, PÅ STARTSIDEN: de fem sist lagrede prosjektene i skyen under
   * «Hva skal du regne på?», med hvem som lagret og når. Ofte skal man
   * videre i en kollegas prosjekt, ikke starte et nytt – da står det her.
   * Bare når du er innlogget; lista hentes når startsiden vises.
   */
  async visSkyliste(vis) {
    const el = document.getElementById('skyliste');
    if (!el) return;
    const tur = this._skyTur = (this._skyTur || 0) + 1;
    if (!vis || !Lager.felles) { el.classList.add('skjult'); el.innerHTML = ''; return; }
    let liste;
    try { liste = await Lager.liste(); }
    catch (e) { liste = null; }
    // startsiden kan ha gått bort, eller en nyere henting kan ha startet, mens vi ventet
    if (tur !== this._skyTur || !Lager.felles || !this.P || !this.P.ubestemt) return;
    if (!liste || !liste.length) { el.classList.add('skjult'); el.innerHTML = ''; return; }
    const siste = liste.slice().sort((a, b) => String(b.endret).localeCompare(String(a.endret))).slice(0, 5);
    const tid = p => { const d = new Date(p.endret); return isNaN(d) ? '' : d.toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' }); };
    // «Alle …» står i tittelraden: lista kan måtte rulle når kartet er lavt, og den skal synes uansett
    el.innerHTML = `<div class="skytittelrad"><span class="skytittel">☁ Fortsett i et prosjekt i skyen</span>
        <button class="knapp skyalle" data-sky-alle>Alle prosjekter i skyen${liste.length > 5 ? ` (${liste.length})` : ''}…</button></div>
      ${siste.map(p => `<button class="skyrad" data-sky="${escapeAttr(p.navn)}">
          <span class="skynavn">${escapeHtml(p.navn)}</span>
          <small>${escapeHtml(tid(p))}${p.endretAv ? ' · ' + escapeHtml(p.endretAv) : ''}${p.ikkeSendt ? ' · ikke sendt' : ''}</small>
        </button>`).join('')}`;
    for (const k of el.querySelectorAll('[data-sky]')) k.onclick = () => this.apne(k.dataset.sky);
    el.querySelector('[data-sky-alle]').onclick = () => this.apneDialog();
    el.classList.remove('skjult');
  },

  /** Førstevalget: gjør det ene anlegget prosjektet har til det man ba om. */
  velgAnleggstype(type) {
    if (!this.P || !this.P.ubestemt) return;
    /* Rør tegnes ikke – de hentes fra en fil. Valget åpner filvelgeren, og
       prosjektet blir bestemt først når importen er gjort (se RorUI.leggInn).
       Avbryter man, står spørsmålet der fortsatt. */
    if (type === 'ror') { RorUI.velgFil({}); return; }
    // samme for Makin: prosjektet blir bestemt når hentingen er lagt inn (MakinUI._leggInn)
    if (type === 'makin') { MakinUI.nyttAnlegg(); return; }
    // og for et innmålt terreng: bestemt når punktene er lagt inn (TinUI.leggInn)
    if (type === 'tin') { TinUI.velgFil(); return; }
    // bare punkt: prosjektet forblir ubestemt – se visAnleggsvalg
    if (type === 'punkt') { Kart.settModus('settPunkt'); return; }
    delete this.P.ubestemt;
    const a = this.anlegg();
    /* MEN BARE HVIS DET FAKTISK ER TOMT.
       Antagelsen under – «ingenting er tegnet ennå» – holdt så lenge flagget
       bare kunne stå på et helt ferskt prosjekt. Overlevde det en åpning, sto
       det på et prosjekt fullt av geometri, og da slettet dette klikket
       arbeidet. `velgAnleggstype` kaller ikke `merk()`, så det var ikke engang
       en angrepost: neste endring skjøv tapet inn i historikken og lot
       autolagringen skrive over fila. Selve flagget er rettet i `apne`; denne
       vakten står fordi et datatap ikke skal henge på ett enkelt sted. */
    const harNoe = this._harGeometri(a);
    if (a && a.type !== type && !harNoe) {
      /* Anlegget er tomt – ingenting er tegnet ennå – så det byttes ut i stedet
         for å konverteres. En konvertering ville måttet flytte felt som ikke
         finnes, og etterlatt en tomt med en vegmal. */
      const nytt = this.nyttAnlegg(type, type === 'tomt' ? 'Tomt' : type === 'rorplan' ? 'Planlagte rør'
        : type === 'rorskisse' ? 'Rørskisse' : 'Veg', a.id);
      this.P.anlegg[this.P.anlegg.indexOf(a)] = nytt;
      this.P.aktivt = nytt.id;
    } else if (a && a.type !== type && harNoe) {
      /* Har man tegnet noe, og likevel ber om en annen type, er svaret et NYTT
         anlegg – ikke at det gamle forsvinner. Resten av metoden kjøres
         etterpå som vanlig: den viser riktig skjema og setter kartmodus for
         den typen man nettopp ba om. */
      if (type === 'rorplan' || type === 'rorskisse') this.leggTilPlan(type); else this.leggTilAnlegg(type);
    }
    this.visAnleggsvalg();
    this.visAnleggsvelger();
    this.malTilSkjema();
    const trase = type === 'rorplan' || type === 'rorskisse';
    Kart.settModus(type === 'tomt' ? 'tegnTomt' : trase ? 'tegnTrase' : 'tegn');
    this.tegnAlt();
    this.status(type === 'tomt' ? 'Klikk rundt tomta i kartet. Dobbeltklikk for å lukke den.'
      : trase ? 'Klikk punktene langs traseen. Dobbeltklikk eller Enter avslutter.'
        : 'Klikk i kartet for å legge inn knekkpunkt. Dobbeltklikk for å avslutte.');
  },

  /** Merket foran et anlegg i lista – samme tegn som den gamle bryteren brukte. Rør er ⌀. */
  anleggsmerke(a) { return a && a.type === 'tomt' ? '⬟' : a && a.type === 'ror' ? '⌀' : a && a.type === 'tin' ? '△' : '▬'; },

  /**
   * Anleggslista: hvert anlegg i prosjektet, med en vei inn til hvert av dem.
   *
   * Modellen har alltid holdt en liste. Bryteren kunne bare si «veg» eller
   * «tomt», og den hoppet til det FØRSTE anlegget av den typen – så en veg nummer
   * to, eller en tomt nummer tre, lå i fila uten en eneste vei inn. Man kunne
   * lage dem, de ble lagret, de ble åpnet igjen, og de kunne ikke nås.
   *
   * Hver rad kan byttes til, gis nytt navn og slettes. Navnet er ikke pynt: med
   * fire anlegg i et prosjekt er «Tomt 2» og «Tomt 3» to like ansikter, mens
   * «Lager» og «Snuplass» er to steder.
   */
  visAnleggsvelger() {
    if (!this.P) return;
    const tomt = this.erTomt(), ror = this.erRor(), tin = this.erTin();
    const rute = document.querySelector('.rute');
    rute.classList.toggle('tomtemodus', tomt);
    rute.classList.toggle('rormodus', ror);
    rute.classList.toggle('tinmodus', tin);
    const m = (id, pa) => { const e = document.getElementById(id); if (e) e.classList.toggle('aktiv', pa); };
    m('modusVeg', !tomt && !ror && !tin);
    m('modusTomt', tomt);
    const bytt = (id, vis) => { const e = document.getElementById(id); if (e) e.classList.toggle('skjult', !vis); };
    bytt('verktoyTegn', !tomt && !ror && !tin);
    bytt('verktoyTomt', tomt);
    /* Fjellpunkt og snuplass hører til vegen og tomta. I rørbildet tegnes de
       ikke, og en knapp som legger inn noe man ikke ser, er verre enn ingen.
       Det samme gjelder et innmålt terreng: der er punktene det eneste. */
    bytt('verktoySondering', !ror && !tin);
    bytt('verktoyPlass', !ror && !tin);
    // en stikkrenne går under en veg – en tomt har ingen
    bytt('verktoyStikkrenne', !ror && !tomt && !tin);
    /* Et tegnet anlegg har ingen fil å importere eller punkt å rette – det har
       traseene og kummene. Grøfteverktøyene gjelder begge. */
    const plan = this.erPlan();
    // en rørskisse har bare strekene – ingen grøft, ingen kummer, ingen fallretning
    const skisse = this.erSkisse();
    for (const id of ['verktoyRorAv', 'verktoyRorBryt', 'verktoyRorNavn', 'verktoyRorObjekt', 'verktoyRorKoble', 'verktoyRorEndre', 'verktoyRorStikk', 'verktoyRorPunkt', 'verktoyRorRett']) bytt(id, ror && !plan);
    /* «Hent fra Makin» henter på nytt – det finnes bare noe å hente på et
       anlegg som er koblet. Der er punktene låst, og «Importer rør» skal ikke
       synes: en fil inn i et Makin-anlegg ville blitt borte ved neste henting. */
    const aktivt = this.anlegg();
    const makin = !!(aktivt && aktivt.ror && aktivt.ror.makin);
    bytt('verktoyRorImport', ror && !plan && !makin);
    bytt('verktoyRorMakin', ror && !plan && makin);
    // grøfteverktøyene: ikke for en skisse, og ikke når grøfta er slått av
    const utenGroft = !!(this.anlegg() && this.anlegg().ror && this.anlegg().ror.utenGroft);
    for (const id of ['verktoyGroftStrekning', 'verktoyGroftSammen']) bytt(id, ror && !skisse && !utenGroft);
    for (const id of ['verktoyTrase', 'verktoyTraseFil']) bytt(id, plan);
    for (const id of ['verktoyKum', 'verktoySnu']) bytt(id, plan && !skisse);
    // oversiktskartet: for innmålte og tegnede rør – det tegner alle røranleggene
    bytt('verktoyRorKart', ror);
    // et utsnitt av rørene til stikning – stikkpunkt, kummer og innmålte punkt med koordinater
    bytt('verktoyUtsnitt', ror);
    if (tomt) { this.tomtTilSkjema(); this.visTomtemasser(); }
    if (ror && typeof RorUI !== 'undefined') RorUI.vis();
    if (tin && typeof TinUI !== 'undefined') TinUI.vis();
    // stegene følger anlegget – se StegUI. Reglene over står over stegene.
    if (typeof StegUI !== 'undefined') StegUI.oppdater(this);

    const knapp = document.getElementById('anleggsknapp');
    const panel = document.getElementById('anleggspanel');
    if (!knapp || !panel) return;
    const na = this.anlegg();
    knapp.textContent = this.anleggsmerke(na) + ' ' + ((na && na.navn) || '?')
      + (this.P.anlegg.length > 1 ? '  (' + this.P.anlegg.length + ')' : '') + ' ▾';
    knapp.title = this.P.anlegg.length > 1
      ? this.P.anlegg.length + ' anlegg i prosjektet – bytt, legg til, gi nytt navn'
      : 'Anleggene i prosjektet – bytt, legg til, gi nytt navn';

    const esc = s => String(s).replace(/[&<>"]/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    panel.innerHTML = '<div class="kartlagtittel">Anlegg i prosjektet</div>'
      + '<div class="listeboks anleggsliste">'
      /* NUMMERET ER BYGGEREKKEFØLGEN, IKKE PYNT.
         Anlegg nr. 1 graver i rå mark; nr. 2 graver mot det nr. 1 har gjort
         ferdig – se `_bygdFoer`. Den felles massen hører til den som tar den
         først, så rekkefølgen avgjør hvilket anlegg som betaler for hva.
         Derfor står tallet foran navnet, og derfor er pilene her: uten dem
         lovet merknaden «Endrer du rekkefølgen, endrer tallene seg» en knapp
         som ikke fantes. */
      + this.P.anlegg.map((a, i) => `<div class="rad${a.id === this.P.aktivt ? ' aktiv' : ''}">`
        + `<span class="anleggsnr" title="Bygges som nummer ${i + 1}">${i + 1}</span>`
        + `<button class="minilenke anleggsnavn" data-bytt="${a.id}" title="Bytt til dette anlegget">`
        + this.anleggsmerke(a) + ' ' + esc(a.navn || a.type) + '</button>'
        + `<button data-opp="${a.id}" title="Bygg dette tidligere"${i === 0 ? ' disabled' : ''}>↑</button>`
        + `<button data-ned="${a.id}" title="Bygg dette senere"${i === this.P.anlegg.length - 1 ? ' disabled' : ''}>↓</button>`
        + `<button data-navn="${a.id}" title="Gi nytt navn">✎</button>`
        + `<button data-slett="${a.id}" title="Slett dette anlegget">×</button>`
        + '</div>').join('')
      + '</div>'
      + (this.P.anlegg.length > 1
        ? '<p class="notis">Nummeret er rekkefølgen de bygges i. Det første møter rå '
          + 'mark, det neste møter det forrige ferdig – så der to anlegg overlapper, '
          + 'hører massen til det som graver den først.</p>'
        : '')
      + '<div class="kartlagtittel">Legg til</div>'
      + '<div class="kartknapper">'
      + '<button class="kartknapp" data-nytt="veg">▬ Ny veg</button>'
      + '<button class="kartknapp" data-nytt="tomt">⬟ Ny tomt</button>'
      + '<button class="kartknapp" data-nyttror="1" title="Velg én eller flere filer – hold Ctrl eller Shift for å merke flere">⌀ Nye rør (fra filer)</button>'
      + '<button class="kartknapp" data-nyttmakin="1" title="Koble til et prosjekt i Makin 3D og hent innmålingene derfra">⌀ Rør fra Makin</button>'
      + '<button class="kartknapp" data-nyttplan="1">⌀ Planlagte rør (tegn)</button>'
      + '<button class="kartknapp" data-nyttplan="rorskisse" title="Bare streker med rørtype – ingen høyder, ingen grøft">✎ Rørskisse (tegn)</button>'
      + '<button class="kartknapp" data-nytttin="1" title="Innmålte terrengpunkter (LandXML, KOF eller SOSI) som terreng i stedet for Kartverkets">△ Triangulering (fra fil)</button>'
      + '</div>';
    for (const b of panel.querySelectorAll('[data-bytt]')) {
      b.onclick = () => { this.byttAnlegg(b.dataset.bytt); this._lukkAnleggspanel(); };
    }
    for (const b of panel.querySelectorAll('[data-nytt]')) {
      b.onclick = () => { this.leggTilAnlegg(b.dataset.nytt); this._lukkAnleggspanel(); };
    }
    for (const b of panel.querySelectorAll('[data-nyttror]')) {
      b.onclick = () => { this._lukkAnleggspanel(); RorUI.velgFil({ nytt: true }); };
    }
    for (const b of panel.querySelectorAll('[data-nyttmakin]')) {
      b.onclick = () => { this._lukkAnleggspanel(); MakinUI.nyttAnlegg(); };
    }
    for (const b of panel.querySelectorAll('[data-nytttin]')) {
      b.onclick = () => { this._lukkAnleggspanel(); TinUI.velgFil(); };
    }
    for (const b of panel.querySelectorAll('[data-nyttplan]')) {
      /* Står førstevalget oppe, er det ene anlegget tomt: det byttes ut, som
         rørimporten gjør, i stedet for å bli liggende foran det nye. */
      b.onclick = () => {
        this._lukkAnleggspanel();
        const type = b.dataset.nyttplan === 'rorskisse' ? 'rorskisse' : 'rorplan';
        if (this.P.ubestemt) this.velgAnleggstype(type); else this.leggTilPlan(type);
      };
    }
    for (const b of panel.querySelectorAll('[data-navn]')) {
      b.onclick = () => this.dopAnlegg(b.dataset.navn);
    }
    for (const b of panel.querySelectorAll('[data-slett]')) {
      b.onclick = () => this.slettAnlegg(b.dataset.slett);
    }
    for (const b of panel.querySelectorAll('[data-opp]')) {
      b.onclick = () => this.flyttAnlegg(b.dataset.opp, -1);
    }
    for (const b of panel.querySelectorAll('[data-ned]')) {
      b.onclick = () => this.flyttAnlegg(b.dataset.ned, 1);
    }
    /* ANTALLET ANLEGG HAR NETTOPP ENDRET SEG – OG DET ER «ALLE ANLEGG»-KNAPPEN
       SITT ENESTE SPØRSMÅL.
       Den skjuler seg under to anlegg, teller dem i sin egen tekst, og lar
       Tegner3d._autoAndre slå laget på når det blir flere. Likevel ble den
       bare tegnet om når 3D-ruta ble slått av eller på (ui-veg3d.js,
       ui-tomt3d.js) og fra eksportpanelet. Sto man ALT i 3D og la til anlegg
       nummer to, kom naboen aldri til syne, og knappen ble stående og si «(0)»
       til man byttet visning fram og tilbake. */
    if (typeof Tegner3d !== 'undefined' && Tegner3d.visAndreknapp) Tegner3d.visAndreknapp();
  },

  /**
   * Flytter et anlegg i BYGGEREKKEFØLGEN.
   *
   * Rekkefølgen er ikke en sortering av en liste – den er regnestykket. Hvert
   * anlegg graver mot dem som står foran det (`_bygdFoer`), så et anlegg som
   * flyttes opp møter rå mark der det før møtte naboen ferdig. Målt på to
   * tomter med 15 × 30 m felles: 6 695 m³ den ene veien, 6 445 den andre.
   *
   * Derfor må ALLE tallene kastes, ikke bare det aktive anleggets: naboflatene
   * er hurtiglagret per anlegg, og de lagrede summene bærer et stempel på
   * forutsetningene de ble regnet under. Uten dette ville lista vist en ny
   * rekkefølge over gamle tall, og summen sett like ferdig ut som før.
   */
  flyttAnlegg(id, retning) {
    if (!this.P || !Array.isArray(this.P.anlegg)) return;
    const i = this.P.anlegg.findIndex(a => a.id === id);
    const j = i + retning;
    if (i < 0 || j < 0 || j >= this.P.anlegg.length) return;
    this.merk('endret byggerekkefølge');
    const a = this.P.anlegg[i];
    this.P.anlegg[i] = this.P.anlegg[j];
    this.P.anlegg[j] = a;
    /* Alle anlegg fra og med den laveste av de to har fått nye naboer foran
       seg. Enklere og tryggere å kaste alt enn å resonnere om hvem: et tall
       som står igjen fra en annen rekkefølge ser like riktig ut som ett som
       stemmer. */
    this._ferdigflater = null;
    for (const x of this.P.anlegg) {
      Object.defineProperty(x, '_forutsetning',
        { value: null, writable: true, enumerable: false, configurable: true });
    }
    this.visAnleggsvelger();
    this.tegnAlt();
    if (this.erTomt()) this.tomtEndret(); else this.planlegg(30);
    this.status(`«${a.navn || a.type}» bygges nå som nummer ${j + 1} – tallene regnes om`);
  },

  _lukkAnleggspanel() {
    const panel = document.getElementById('anleggspanel');
    const knapp = document.getElementById('anleggsknapp');
    if (panel) panel.classList.add('skjult');
    if (knapp) knapp.setAttribute('aria-expanded', 'false');
  },

  /** Gir et anlegg nytt navn. «Lager» og «Snuplass» er to steder; «Tomt 2» og «Tomt 3» er ikke det. */
  dopAnlegg(id) {
    const a = this.P.anlegg.find(x => x.id === id);
    if (!a) return;
    const nytt = window.prompt('Navn på anlegget', a.navn || '');
    if (nytt == null) return;
    const rent = String(nytt).trim().slice(0, 40);
    if (!rent) return;
    /* TO ANLEGG KAN IKKE HETE DET SAMME.
       Navnet er identiteten i merknadene, i kartet og på lappen i 3D. Med to
       anlegg som het «Tomt» sa programmet «Tomt og Tomt møtes på den samme
       bakken» – en setning ingen kan handle på – og lappene i modellen pekte
       på hvert sitt volum med samme tekst. Her legges det på et tall i stedet
       for å nekte: den som skriver navnet vil ha DET navnet, og et program som
       stopper deg er verre enn ett som teller. */
    let endelig = rent;
    if (this.P.anlegg.some(x => x !== a && (x.navn || x.type) === endelig)) {
      let n = 2;
      while (this.P.anlegg.some(x => x !== a && (x.navn || x.type) === rent + ' ' + n)) n++;
      endelig = rent + ' ' + n;
    }
    this.merk('nytt anleggsnavn');
    a.navn = endelig;
    this.visAnleggsvelger();
    this.tegnAlt();
    this.status(endelig === rent
      ? 'Anlegget heter nå «' + endelig + '»'
      : 'Anlegget heter nå «' + endelig + '» – «' + rent + '» var opptatt');
  },

  /**
   * Sletter et anlegg.
   *
   * Det siste kan ikke slettes: et prosjekt uten anlegg har ingen aktiv, og
   * aksessorene `P.ip` / `P.tomt` ville pekt på undefined – da kaster alt som
   * tegner, uten et ord om hvorfor.
   */
  async slettAnlegg(id) {
    const a = this.P.anlegg.find(x => x.id === id);
    if (!a) return;
    if (this.P.anlegg.length < 2) { this.status('Prosjektet må ha minst ett anlegg'); return; }
    /* Rørene MÅ med her. Uten dem ble et røranlegg med fire hundre innmålte
       punkt slettet uten et spørsmål – det så tomt ut for en sjekk som bare
       kjente knekkpunkt og tomtehjørner. De tegnede rørene likeså: derfor den
       samme prøven som alle andre steder, ikke en egen liste her. */
    if (this._harGeometri(a) && this.bekreft) {
      const ja = await this.bekreft('Slette «' + (a.navn || a.type) + '»? '
        + 'Alt som er tegnet på det blir borte – men du kan angre etterpå.', 'Slett');
      if (!ja) return;
    }
    this.merk('slettet anlegg');
    const i = this.P.anlegg.indexOf(a);
    this.P.anlegg.splice(i, 1);
    /* Et slettet anlegg er ikke terreng lenger. `_ryddFerdigflater` fanger det
       også, men den kjøres først ved neste beregning – og i mellomtiden ville
       et bilde og en merknad kunne bygge på et anlegg som ikke finnes. */
    if (this._ferdigflater) this._ferdigflater.delete(id);
    if (typeof Tegner3d !== 'undefined' && Tegner3d._fulle) Tegner3d._fulle.delete(id);
    // et slettet innmålt terreng er ikke bakken lenger
    if (a.type === 'tin') this.tinEndret(false);
    /* Var det aktive som ble slettet, må noe annet bli aktivt FØR noe tegnes –
       ellers slår aksessorene opp i et anlegg som ikke finnes. */
    if (this.P.aktivt === id) {
      this.P.aktivt = this.P.anlegg[Math.max(0, i - 1)].id;
      this._terrengnokkel = '';
      this.resultat = null;
      /* SAMME OPPRYDDING SOM ET BYTTE.
         Her sto bare `aktivt`. Skjemaet med malen sto da igjen med det SLETTEDE
         anleggets verdier, og første endring i et hvilket som helst malfelt
         skrev hele det gamle skjemaet inn i det nye anleggets mal – en tomt
         kunne arve vegens skråninger uten at noe sa fra. */
      this.malTilSkjema();
      Kart.settModus(this.erTomt() && !this.P.tomt.punkter.length ? 'tegnTomt' : 'rediger');
    }
    this.visAnleggsvelger();
    this.tegnAlt();
    if (this.erTomt()) this.tomtEndret(); else this.planlegg(60);
    this.status('Slettet «' + (a.navn || a.type) + '»');
  },

  /* ---------------- tomtas skjema ---------------- */

  tomtTilSkjema() {
    if (!this.erTomt()) return;
    const t = this.P.tomt, n = t.nivaa, mal = this.P.mal;
    const sett = (id, v) => { const e = document.getElementById(id); if (e && document.activeElement !== e) e.value = v; };
    /* Bare `tm_kote` finnes i verktøylinja. Fall, fallretning, nivåmodus og
       rutestørrelse ble flyttet til Høyde-fanen, men oppslagene ble stående
       her og traff `null` hver eneste gang. */
    sett('tm_kote', n.kote == null ? '' : n.kote.toFixed(2));
    this.visKanttabell();
    this.visSnittvelger();
  },

  /**
   * Leser den ferdige koten fra verktøylinja under snittet.
   *
   * FIRE FELT SOM IKKE FANTES, OG ETT AV DEM ØDELA DATA.
   * Denne leste `tm_nivaamodus`, `tm_fall`, `tm_fallretning` og
   * `tm_rutestorrelse` – ingen av dem finnes i DOM-en. Tre av oppslagene falt
   * bare tilbake på sin egen verdi og var harmløse. Det fjerde var det ikke:
   *
   *     n.fall = Math.max(0, tall('tm_fall', (n.fall || 0.02) * 100)) / 100;
   *
   * `n.fall || 0.02` gjør 0 om til 0,02. Satte man fallet til null i
   * Høyde-fanen og deretter rørte koten i verktøylinja, kom det stille tilbake
   * som 2 %. Feltet i skjemaet viste fortsatt 0.
   */
  skjemaTilTomt() {
    if (!this.erTomt()) return;
    const t = this.P.tomt, n = t.nivaa;
    const koteFelt = document.getElementById('tm_kote');
    if (koteFelt) {
      const k = parseFloat(koteFelt.value);
      n.kote = Number.isFinite(k) ? k : null;
    }
  },

  /**
   * Foreslår en kote ut fra terrenget.
   *
   * Middelhøyden over tomta er utgangspunktet: da blir det omtrent like mye a
   * grave som a fylle, og massene har en sjanse til a ga opp. Overbygningen
   * legges pa toppen, sa den foreslatte koten er der man kjører - ikke der
   * jordarbeidet slutter.
   */
  foreslaKote() {
    if (!this.erTomt()) return null;
    const p = this.tomtIUtm();
    if (p.length < 3 || !this.terreng) return null;
    let sum = 0, n = 0;
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    for (const q of p) {
      minX = Math.min(minX, q.x); maksX = Math.max(maksX, q.x);
      minY = Math.min(minY, q.y); maksY = Math.max(maksY, q.y);
    }
    const terr = this.prosjektterreng();
    for (let y = minY; y <= maksY; y += 1) {
      for (let x = minX; x <= maksX; x += 1) {
        if (!Tomtmasser.innenforPolygon(p, x, y)) continue;
        const z = terr.z(x, y);
        if (Number.isFinite(z)) { sum += z; n++; }
      }
    }
    if (!n) return null;
    const mal = this.P.mal;
    const ob = (mal.slitelagTykkelse || 0) + (mal.baerelagTykkelse || 0)
      + (mal.forsterkningslag || 0) + (mal.frostsikring || 0) + (mal.avrettingslag || 0);
    return +(sum / n + ob).toFixed(2);
  },

  /**
   * Finner nivået som gir størst ferdig flate innenfor yttergrensa.
   *
   * Dette er den omvendte oppgaven, og den har ikke samme svar som
   * middelhøyden. Nar omrisset er yttergrensen, er det ikke massebalansen som
   * bestemmer - det er hvor mye skraningene tar. Legger man nivaet høyt, tar
   * fyllinga pa nedsida mye plass; legger man det lavt, tar skjæringa pa
   * oppsida mye. Et sted imellom er tapet minst, og det er sjelden middelet.
   *
   * Uten dette matte brukeren gjette pa koten og se den ferdige flaten krympe
   * uten a vite hvilken vei den skulle. Med det trenger man ikke mur i det hele
   * tatt pa mange tomter - man trenger bare riktig høyde.
   */
  finnNivaaForGrense() {
    if (!this.erTomt()) return null;
    const t = this.P.tomt;
    const p = this.tomtIUtm(t);
    if (p.length < 3 || !this.terreng) return null;
    const T = this.terrengOverTomta();
    if (!T) return null;
    const ob = this.overbygningstykkelse();
    const fjell = this.fjellmodellIUtm();

    const arealVed = kote => {
      const inn = Tomtmasser.innerflate({
        tomt: { punkter: p, kanter: t.kanter, nivaa: Object.assign({}, this.tomtenivaaIUtm(t), { kote }) },
        mal: this.P.mal, terreng: this.prosjektterreng(), fjell
      });
      if (!inn.punkter) return { areal: 0, mangler: Infinity };
      const verst = (inn.mangler || []).reduce((m, x) => Math.max(m, x.mangler), 0);
      return { areal: Tomt.areal(inn.punkter), mangler: verst };
    };

    /* Grovsøk først. Arealet er ikke monotont i koten - det stiger til et punkt
       og faller igjen - sa halvering duger ikke. Tjue steg over hele
       terrengspennet finner toppen, og sa finpusses den. */
    let beste = null;
    const fra = T.lav + ob - 1, til = T.hoy + ob + 1;
    const steg = (til - fra) / 20;
    for (let k = fra; k <= til + 1e-9; k += steg) {
      const v = arealVed(k);
      if (!beste || v.areal > beste.areal) beste = { kote: k, ...v };
    }
    if (!beste || beste.areal <= 0) return null;
    for (const fin of [steg / 3, steg / 9, steg / 27]) {
      for (const d of [-fin, fin]) {
        const k = beste.kote + d;
        if (k < fra || k > til) continue;
        const v = arealVed(k);
        if (v.areal > beste.areal) beste = { kote: k, ...v };
      }
    }
    return { kote: +beste.kote.toFixed(2), areal: beste.areal, mangler: beste.mangler };
  },

  /**
   * Finner koten der skjæring og fylling gar opp mot hverandre.
   *
   * Halveringssøk pa balansen. Den er strengt voksende i koten - løfter man
   * nivaet, blir det mindre skjæring og mer fylling, alltid - sa halvering
   * treffer. Det er det samme grepet «Massebalanse» gjør pa vegen.
   */
  /**
   * Koten som gir minst sprengning.
   *
   * På en veg er svaret en hel profil; på en tomt er det ETT tall – den ferdige
   * koten – og da finnes svaret ved å prøve. Fjellvolumet er ikke en pen
   * funksjon av koten: den faller mens man hever seg opp av fjellet, og flater
   * ut når man er over det. Halvering ville forutsatt at den krysser null én
   * gang. Et grovt sveip og en finpuss rundt beste treff forutsetter ingenting,
   * og førti prøver på en tomt tar under et sekund.
   *
   * DET ER IKKE BARE FJELLET SOM TELLER. Hever man tomta høyt nok, slipper man
   * alt fjell – og får en fylling som må kjøres inn. Derfor prises innkjørt
   * masse med, lavt nok til at fjellet fortsatt bestemmer, høyt nok til at
   * svaret ikke blir en tomt som svever ti meter over bakken.
   */
  async sprengfriTomt() {
    if (!this.erTomt()) return;
    const t = this.P.tomt;
    if (!t.punkter.length) { this.status('Tegn tomta først'); return; }
    const start = t.nivaa.kote != null ? t.nivaa.kote : this.foreslaKote();
    if (start == null) { this.status('Sett en kote først'); return; }
    this.merk('unngå sprengning på tomta');
    this.framdrift(true, 'Leter etter koten som slipper sprengning…', 0.1);
    await pause();
    const gammel = t.nivaa.kote;
    const kost = kote => {
      t.nivaa.kote = kote;
      let punkter = this.tomtIUtm(t);
      if (t.omrissBetyr === 'yttergrense') {
        const inn = Tomtmasser.innerflate({
          tomt: { punkter, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
          mal: this.P.mal, terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm()
        });
        if (!inn.punkter) return Infinity;      // ingen plass til skråningene
        punkter = inn.punkter;
      }
      const r = Tomtmasser.beregnTomtemasser({
        tomt: { punkter, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
        mal: this.P.mal, terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm(),
        grense: t.omrissBetyr === 'yttergrense' ? this.tomtIUtm(t) : null,
        rutestorrelse: Math.max(1, this.P.mal.rutestorrelse), bakkefaktor: this.bakkefaktor()
      });
      const s = r.sum || {}, b = r.balanse || {};
      /* Nøyaktig de samme vektene som vegen bruker – se kostnad() i
         optimaliser. Å unngå sprengning skal bety det samme på en tomt som på
         en veg; to sett vekter for det samme ordet er to forskjellige knapper
         med samme navn.
         Særlig `manglerTotalt`: uten den vekten hevet tomta seg til den slapp
         alt fjell og trengte 32 504 m³ innkjørt masse mot 8 524 – målt, og en
         handel ingen ville gjort. */
      return (s.skjaeringFjell || 0) * 60
        + (s.skjaeringLosmasse || 0) * 0.6
        + (s.fylling || 0) * 0.8
        + (b.manglerTotalt || 0) * 8;
    };
    let beste = start, besteK = Infinity;
    // grovt sveip på en halvmeter over tjue meter, så finpuss på fem centimeter
    for (let d = -10; d <= 10; d += 0.5) {
      const k = kost(start + d);
      if (k < besteK) { besteK = k; beste = start + d; }
      if (Math.round((d + 10) * 2) % 8 === 0) {
        this.framdrift(true, 'Leter etter koten som slipper sprengning…', 0.1 + 0.6 * (d + 10) / 20);
        await pause();
      }
    }
    for (let d = -0.5; d <= 0.5; d += 0.05) {
      const k = kost(beste + d);
      if (k < besteK) { besteK = k; beste = beste + d; }
    }
    t.nivaa.kote = +beste.toFixed(2);
    this.framdrift(false);
    this.tomtTilSkjema();
    await this.beregnTomt();
    const s = this.resultat && this.resultat.sum;
    if (!s) { this.status('Fant ingen kote som lot seg regne'); t.nivaa.kote = gammel; return; }
    const fjell = s.skjaeringFjell || 0;
    this.status(fjell < 1
      ? `Kote ${t.nivaa.kote.toFixed(2)} slipper sprengning helt`
      : `Kote ${t.nivaa.kote.toFixed(2)} gir minst sprengning – ${Rapport.tall(fjell)} m³ står igjen`);
  },

  async balanserTomt() {
    if (!this.erTomt()) return;
    const t = this.P.tomt;
    if (!t.punkter.length) return;
    const start = t.nivaa.kote != null ? t.nivaa.kote : this.foreslaKote();
    if (start == null) { this.status('Sett en kote først'); return; }
    this.merk('massebalanse på tomta');
    this.framdrift(true, 'Finner koten som gir massebalanse…', 0.1);
    await pause();
    const maal = kote => {
      t.nivaa.kote = kote;
      /* Er omrisset yttergrensen, ma den ferdige flaten regnes om for hver
         prøvekote - den krymper nar nivaet flyttes lenger fra terrenget, fordi
         skraningene tar mer plass. Her balanserte den arealet man hadde TEGNET,
         som ikke er det som skal bygges, og landet derfor pa feil kote. */
      let punkter = this.tomtIUtm(t);
      if (t.omrissBetyr === 'yttergrense') {
        const inn = Tomtmasser.innerflate({
          tomt: { punkter, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
          mal: this.P.mal, terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm()
        });
        if (!inn.punkter) return -Infinity;    // ingen plass: for høyt lagt
        punkter = inn.punkter;
      }
      const r = Tomtmasser.beregnTomtemasser({
        tomt: { punkter, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
        mal: this.P.mal, terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm(),
        // samme grense som beregningen bruker, ellers balanserer den mot andre tall
        grense: t.omrissBetyr === 'yttergrense' ? this.tomtIUtm(t) : null,
        rutestorrelse: Math.max(1, this.P.mal.rutestorrelse), bakkefaktor: this.bakkefaktor()
      });
      return this.tomtebalanse(r.sum).balanse;
    };
    /* Balansen SYNKER nar koten heves: løfter man nivaet, blir det mindre a
       grave og mer a fylle. Her sto halveringen motsatt vei, og da løp den rett
       til bunnen av søkeomradet i stedet for a nærme seg null - 71 000 m³ i
       avvik, meldt som om den hadde funnet balanse.

       Derfor sjekkes ogsa at roten i det hele tatt ligger mellom endene før
       halveringen starter. Ligger den ikke det, finnes det ingen kote som gir
       balanse innenfor det man kan grave, og da er det bedre a si det enn a
       levere endepunktet som om det var svaret. */
    let lav = start - 30, hoy = start + 30;
    const bLav = maal(lav), bHoy = maal(hoy);
    if (!(bLav > 0 && bHoy < 0)) {
      t.nivaa.kote = start;
      this.framdrift(false);
      this.tomtTilSkjema();
      await this.beregnTomt();
      this.status(bLav <= 0
        ? 'Fant ingen kote som gir balanse – det blir fylling uansett hvor lavt tomta legges'
        : 'Fant ingen kote som gir balanse – det blir skjæring uansett hvor høyt tomta legges');
      return;
    }
    for (let i = 0; i < 24; i++) {
      const midt = (lav + hoy) / 2;
      if (maal(midt) > 0) lav = midt; else hoy = midt;
      this.framdrift(true, 'Finner koten som gir massebalanse…', 0.1 + 0.85 * i / 24);
      if (i % 4 === 0) await pause();
    }
    t.nivaa.kote = +((lav + hoy) / 2).toFixed(2);
    this.framdrift(false);
    this.tomtTilSkjema();
    await this.beregnTomt();
    const b = this.resultat && this.resultat.balanse;
    this.status(b
      ? `Kote ${t.nivaa.kote.toFixed(2)} gir balanse – ${Math.abs(b.balanse).toFixed(0)} m³ i avvik`
      : `Kote ${t.nivaa.kote.toFixed(2)}`);
  },

  /**
   * Massene for tomta, i sidepanelet.
   *
   * Bygd av de samme byggeklossene som vegens sammendrag - sumkort, sumrad og
   * verdi - sa skrift, avstander og farger blir identiske. Her sto det en egen
   * tabell med egen stil, og da sa tomta ut som et annet program.
   */
  /** Knappen «Masseutskifting» i tomtepanelet viser det malen sier. */
  visUtskiftingKnapp() {
    const k = document.getElementById('tm_utskifting');
    if (!k || !this.erTomt()) return;
    const pa = !!this.P.mal.utskifting;
    k.classList.toggle('aktiv', pa);
    k.setAttribute('aria-pressed', pa ? 'true' : 'false');
    k.textContent = pa ? '✓ Masseutskifting' : 'Masseutskifting av';
    /* Dybden fra Tomtemal kan være et tall listen ikke har – da legges det
       til, ellers ville listen vist «ned til fjell» for en tomt som stopper
       på 0,8 m. */
    const valg = document.getElementById('tm_utskiftingDybde');
    if (!valg) return;
    const d = Math.max(0, +this.P.mal.utskiftingDybde || 0);
    let o = [...valg.options].find(x => Math.abs(+x.value - d) < 1e-9);
    if (!o) {
      o = new Option(`${Rapport.tall(d, 2)} m ned`, String(d));
      valg.add(o);
    }
    valg.value = o.value;
    valg.disabled = !pa;
  },

  visTomtemasser() {
    const boks = document.getElementById('massesammendrag');
    if (!boks || !this.erTomt()) return;
    // malen kan være endret i Tomtemal, angret eller byttet med anlegget
    this.visUtskiftingKnapp();
    /* TALLENE FOR TOMTA MÅ OGSÅ TELLE MED I PROSJEKTSUMMEN.
       Her sto ingen ting: topplinja ble bare oppdatert fra vegens beregning, så
       en tomt kunne være ferdig regnet mens summen fortsatt sa «1 av 2». Målt:
       prosjektsum() svarte 31 165 m³ mens topplinja sto på 9 340. */
    this.huskAnleggstall();
    this.visNokkeltal();
    this.visProsjektmasser();
    Tomteprofil.tegn();
    Tomt3d.tegn();
    Kart.tegnTomtefarger();
    /* Malene i kartet tegnes ogsa her, ikke bare fra Kart.tegn(). Kart.tegn()
       kjører før beregningen er ferdig, sa etiketten viste forrige tilstand -
       "sett et ferdig niva" etter at nivaet var satt, og gammel kanttype etter
       at den var byttet. */
    Kart.tegnTomtemal();
    Kart.tegnSkraningslinje();
    const t = this.tomtetall();
    if (!t || t.hjorner < 3) {
      boks.innerHTML = '<span class="tomtekst">Tegn tomta i kartet – klikk rundt den, '
        + 'dobbeltklikk eller Enter for å lukke.</span>';
      return;
    }
    const tall = (v, d = 0) => Rapport.tall(v, d);
    const rad = (navn, verdi, klasse, tittel) =>
      `<div class="sumrad${klasse ? ' ' + klasse : ''}"${tittel ? ` title="${escapeHtml(tittel)}"` : ''}>`
      + `<span>${navn}</span><span class="verdi">${verdi}</span></div>`;

    const r = this.resultat;
    const merk = (r && r.merknader ? r.merknader : []).concat(t.merknader || [])
      .filter(m => m.type !== 'ubyggelig');
    /* GÅR DET IKKE, SKAL DET STÅ ØVERST OG ALENE.
       Her lå meldingen om at tomta ikke lot seg bygge som én linje blant fire
       andre merknader, over et helt vanlig massesammendrag. En ferdig kote på
       300 der terrenget ligger 210 ga «162 366 m³ fylling» i store tall og en
       merknad om fyllingshøyde nede i lista. Tallet ser ut som et svar, og et
       tall som ser ut som et svar blir brukt som et svar. */
    let ut = '';
    if (r && r.ubyggelig) {
      ut += '<div class="varselboks stoppboks"><b class="merke-varsel">⛔ Dette lar seg ikke bygge</b>'
        + `<div>${escapeHtml(r.ubyggelig.tekst)}</div></div>`;
    }
    ut += merk.length
      ? `<div class="varselboks"><b>${merk.length} merknad${merk.length === 1 ? '' : 'er'}</b>`
        + merk.slice(0, 20).map(m => `<div>${escapeHtml(m.tekst)}</div>`).join('') + '</div>'
      : '';

    /* Malene først. Det er dem man leser mens man tegner, og kantlengdene er
       det man kontrollerer mot en situasjonsplan. */
    const p = this.tomtIUtm();
    const kanter = Tomt.kanter(p);
    const bf = this.bakkefaktor();
    ut += '<div class="sumkort"><h4>Mål</h4>';
    ut += rad('Areal', tall(t.areal) + ' m²');
    ut += rad('Omkrets', tall(t.omkrets, 1) + ' m');
    ut += rad('Hjørner', String(t.hjorner));
    ut += '<div class="strek"></div>';
    kanter.forEach(k => {
      const grader = ((90 - k.retning * 180 / Math.PI) % 360 + 360) % 360;
      ut += rad(`Side ${k.nr + 1}`, `${tall(k.lengde * bf, 1)} m <small>${tall(grader, 0)}°</small>`);
    });
    ut += '</div>';

    if (!r || !r.sum) {
      ut += '<div class="sumkort"><h4>Masser</h4>'
        + '<span class="tomtekst">Sett et ferdig nivå under «Høyde» for å få massene.</span></div>';
      boks.innerHTML = ut;
      return;
    }
    /* Massene holdes tilbake når det ikke lar seg bygge. De beskriver ingenting
       som kan settes ut, og et massesammendrag ved siden av en stoppmelding
       leses som om det gjaldt likevel. Knappen henter dem fram for den som
       vil se hva regnestykket faktisk ga. */
    if (r.ubyggelig && !this._visUbyggeligeTall) {
      ut += '<div class="sumkort"><h4>Masser</h4>'
        + '<span class="tomtekst">Ikke vist – de gjelder en flate som ikke kan bygges. '
        + 'Flytt den ferdige koten nærmere terrenget, så kommer de fram.</span>'
        + '<div class="knappekolonne"><button class="knapp bred" id="visLikevel">'
        + 'Vis tallene likevel</button></div></div>';
      boks.innerHTML = ut;
      const knapp = boks.querySelector('#visLikevel');
      if (knapp) knapp.onclick = () => { this._visUbyggeligeTall = true; this.visTomtemasser(); };
      return;
    }
    const s = r.sum, b = r.balanse;

    ut += '<div class="sumkort"><h4>Nøkkeltall</h4>';
    ut += rad('Dypeste skjæring', tall(r.dypesteSkjaering, 2) + ' m');
    ut += rad('Høyeste fylling', tall(r.hoyesteFylling, 2) + ' m');
    if (r.hoyesteVegg > 0.05) ut += rad('Høyeste bergvegg', tall(r.hoyesteVegg, 2) + ' m');
    ut += rad('Beregnet flate', tall(r.arealMedSkraning) + ' m² <small>med skråninger</small>');
    ut += '</div>';

    ut += '<div class="sumkort"><h4>Masser – prosjektert fast volum (p.f.m³)</h4>';
    if (s.matjord > 0.5) ut += rad('Matjord som tas av', tall(s.matjord) + ' m³',
      null, 'Skrapes av før arbeidet starter. Mellomlagres ofte på tomta og legges tilbake på skråningene.');
    if (s.rensk > 0.5) ut += rad('Rensk mot fjell', tall(s.rensk) + ' m³');
    ut += '<div class="strek"></div>';
    ut += rad('<span class="merke-skjaering">Skjæring totalt</span>',
      `<span class="merke-skjaering">${tall(s.skjaering)} m³</span>`, 'stor');
    ut += rad('&nbsp;&nbsp;– løsmasse', tall(s.skjaeringLosmasse) + ' m³');
    ut += rad('<span class="merke-fjell">&nbsp;&nbsp;– fjell (sprengning)</span>',
      `<span class="merke-fjell">${tall(s.skjaeringFjell)} m³</span>`);
    if (s.overberg > 0.5) {
      ut += rad('&nbsp;&nbsp;– overberg', tall(s.overberg) + ' m³', null,
        'Fjell som sprenges utenfor prosjektert kontur. Egen post: R761 prosess 22.1 gir '
        + 'ikke tillegg for overberg, så det hører ikke hjemme i sprengningsvolumet.');
    }
    ut += '<div class="strek"></div>';
    ut += rad('<span class="merke-fylling">Fylling</span>',
      `<span class="merke-fylling">${tall(s.fylling)} m³</span>`, 'stor');
    ut += '</div>';

    /* HVA DET INNMÅLTE TERRENGET BETYR I KUBIKK.
       Tallene over står mot punktene. Her står den samme tomta mot vanlig kart
       (DTM1), og forskjellen sier rett ut hva som er spart og hva som kommer i
       tillegg – se `tinMotKart`. */
    if (r.motKart) {
      const k = r.motKart.sum, bk = r.motKart.balanse;
      const forskjell = (navn, naa, kart, tittel) => {
        const d = (naa || 0) - (kart || 0);
        if (Math.abs(d) < 0.5 && Math.abs(kart || 0) < 0.5) return '';
        const tekst = Math.abs(d) < 0.5 ? 'likt'
          : d < 0 ? `<span class="merke-fylling">spart ${tall(-d)} m³</span>` : `<span class="merke-skjaering">${tall(d)} m³ ekstra</span>`;
        return rad(navn, `${tekst} <small>kart ${tall(kart || 0)} → ${tall(naa || 0)}</small>`, null, tittel);
      };
      ut += '<div class="sumkort"><h4>Innmålt terreng mot vanlig kart</h4>';
      ut += forskjell('Skjæring', s.skjaering, k.skjaering);
      ut += forskjell('&nbsp;&nbsp;– fjell (sprengning)', s.skjaeringFjell, k.skjaeringFjell);
      ut += forskjell('Fylling', s.fylling, k.fylling);
      ut += forskjell('Matjord som tas av', s.matjord, k.matjord);
      ut += forskjell('Rensk mot fjell', s.rensk, k.rensk);
      if (b && bk) {
        ut += '<div class="strek"></div>';
        ut += forskjell('Må kjøres inn', b.manglerTotalt, bk.manglerTotalt,
          'Fyllingsmangel pluss overbygningen – det som må kjøpes og kjøres inn.');
        ut += forskjell('Til deponi', b.tilDeponi, bk.tilDeponi);
      }
      ut += '<p class="notis">«Kart» er den samme tomta regnet mot Kartverkets DTM1, slik marka var da den ble '
        + 'skannet. «Spart» er mindre enn mot kartet, «ekstra» er mer.</p>';
      ut += '</div>';
    }

    /* Muren er to poster folk glemmer nar de bytter skraning med mur:
       grøfta under den og den drenerende bakfyllinga bak. Begge ma kjøres. */
    if (r.murLengde > 0.5) {
      ut += '<div class="sumkort"><h4>Støttemur</h4>';
      ut += rad('Lengde', tall(r.murLengde, 1) + ' m');
      ut += rad('Høyeste punkt', tall(r.murHoyde, 2) + ' m');
      if (s.murFundament > 0.05) ut += rad('Fundamentgrøft', tall(s.murFundament, 1) + ' m³', null,
        `${this.P.mal.fundamentDybde} m dyp og ${this.P.mal.fundamentBredde} m bred under muren.`);
      if (s.murBakfylling > 0.05) ut += rad('Drenerende bakfylling', tall(s.murBakfylling, 1) + ' m³', null,
        `${this.P.mal.bakfylling} m tykt lag bak muren. Kjøpes – det må være drenerende masse.`);
      ut += '</div>';
    }

    const lag = s.slitelag + s.baerelag + s.forsterkningslag + s.frostsikring + s.avrettingslag;
    if (lag > 0.5) {
      const m = this.P.mal;
      ut += '<div class="sumkort"><h4>Byggeklart – lag som skal inn</h4>';
      const lagrad = (navn, v, tykk) => v > 0.005
        ? rad(navn + (tykk ? ` <small>${tall(tykk, 2)} m</small>` : ''), tall(v) + ' m³') : '';
      ut += lagrad('Frostsikring', s.frostsikring, m.frostsikring);
      ut += lagrad('Forsterkningslag', s.forsterkningslag, m.forsterkningslag);
      ut += lagrad('Bærelag', s.baerelag, m.baerelagTykkelse);
      ut += lagrad('Avretting', s.avrettingslag, m.avrettingslag);
      ut += lagrad('Slitelag', s.slitelag, m.slitelagTykkelse);
      ut += '<div class="strek"></div>';
      ut += rad('Sum overbygning', tall(lag) + ' m³', 'stor');
      ut += '</div>';
    }

    if (b) {
      ut += '<div class="sumkort"><h4>Massebalanse</h4>';
      ut += rad(`Sprengt fjell, løst <small>× ${this.P.faktorer.sprengningsfaktor}</small>`,
        tall(b.fjellSprengtLos) + ' p.a.m³', null,
        'Hva den faste kubikken blir til på et lass. Brukes til transport, ikke til balansen.');
      ut += rad('Tilgjengelig til fylling', tall(b.tilgjengelig) + ' m³', null,
        'Sprengstein × ' + this.P.faktorer.fjellIFylling + ' pluss brukbar løsmasse. '
        + 'Fjell teller med en annen faktor her enn på lasset – 1,30 er hva den fyller '
        + 'ferdig utlagt og komprimert.');
      ut += rad('Fyllingsbehov', tall(b.fyllingBehov) + ' m³');
      ut += '<div class="strek"></div>';
      ut += rad(b.balanse >= 0 ? 'Masseoverskudd' : 'Massemangel',
        tall(Math.abs(b.balanse)) + ' m³', 'stor');
      if (b.manglerTotalt > 0.5) ut += rad('Må kjøres inn', tall(b.manglerTotalt) + ' m³', null,
        'Fyllingsmangel pluss hele overbygningen. Overbygningen kjøpes – den er knust '
        + 'masse med krav til kornkurve, og finnes ikke i en skogsli.');
      if (b.tilDeponi > 0.5) ut += rad('Til deponi', tall(b.tilDeponi) + ' m³', null,
        'Matjord, rensk og den løsmassen som ikke er god nok å fylle med.');
      ut += '</div>';
    }
    boks.innerHTML = ut;
  },

  /**
   * Kantene, én rad hver.
   *
   * Skrivematen for helningen skifter med kanttypen, og det er med vilje: en
   * bergvegg skrives 10:1 (ti opp, én ut), en jordskraning 1:1,5 (én opp,
   * halvannen ut). Blandes de, blir volumet fullstendig feil. Tallet som lagres
   * er alltid det samme - vannrett utlegg per meter høyde - men det brukeren
   * leser skal se ut som i normen.
   */
  /** Fyller velgeren for hvor snittet legges - med én linje per kant. */
  visSnittvelger() {
    const v = document.getElementById('tp_retning');
    if (!v || !this.erTomt()) return;
    const p = this.tomtIUtm();
    const valgt = v.value || Tomteprofil.retning;
    let ut = '<option value="fall">Snitt langs fallet</option>'
      + '<option value="tvers">Snitt på tvers</option>';
    if (p.length >= 3) {
      // samme tabell som kartet bruker - to kopier ville drevet fra hverandre
      const kort = Tomt.Kantkort;
      const t = this.P.tomt;
      /* Nummeret ma vaere k.nr, ikke plassen i lista.
         Tomt.kanter() hopper over kanter uten lengde - to hjørner pa samme sted
         - mens motoren slar opp i kanter[] etter PUNKTnummer. Med én dublett i
         omrisset traff valget derfor feil side: man satte sprengt vegg pa den
         ene kanten og fikk den pa en annen, uten at noe sa fra. */
      Tomt.kanter(p).forEach(k => {
        const type = ((t.kanter && t.kanter[k.nr]) || {}).type || 'skraning';
        ut += `<option value="kant${k.nr}">Side ${k.nr + 1} – ${kort[type] || type}</option>`;
      });
    }
    v.innerHTML = ut;
    v.value = valgt;
    if (!v.value) { v.value = 'fall'; Tomteprofil.retning = 'fall'; }
  },

  visKanttabell() {
    const boks = document.getElementById('tomtKanter');
    if (!boks || !this.erTomt()) return;
    const t = this.P.tomt;
    const p = this.tomtIUtm(t);
    if (p.length < 3) { boks.innerHTML = ''; return; }
    const kanter = Tomt.kanter(p);
    const mal = this.P.mal;
    const bf = this.bakkefaktor();

    let ut = '<table><tr><th>Kant</th><th>Lengde</th><th>Behandling</th><th>Helning</th></tr>';
    /* k.nr, ikke plassen i lista - se visSnittvelger. Med to hjørner pa samme
       sted hopper Tomt.kanter() over kanten mellom dem, mens motoren teller
       alle, og da havner behandlingen pa feil side av tomta. */
    kanter.forEach(k => {
      const i = k.nr;
      const kant = (t.kanter && t.kanter[i]) || {};
      const type = kant.type || 'skraning';
      const valg = Object.entries(Tomt.Kanttyper).map(([v, n]) =>
        `<option value="${v}"${v === type ? ' selected' : ''}>${n}</option>`).join('');
      let helning = '';
      if (type === 'fjellvegg') {
        const h = kant.veggHelning != null ? kant.veggHelning : mal.veggHelning;
        helning = h < 1e-6 ? 'loddrett' : `${Rapport.tall(1 / h, h < 0.15 ? 0 : 1)}:1`;
      } else if (type === 'skraning') {
        const h = kant.skjaeringLosmasse != null ? kant.skjaeringLosmasse : mal.skjaeringLosmasse;
        helning = `1:${Rapport.tall(h, 1)}`;
      } else if (type === 'mur') {
        helning = `≤ ${mal.maksMurHoyde} m`;
      } else {
        helning = '–';
      }
      ut += `<tr><td>${i + 1}</td><td class="mal">${(k.lengde * bf).toFixed(1)} m</td>`
        + `<td><select data-kant="${i}">${valg}</select></td>`
        + `<td class="mal">${helning}</td></tr>`;
    });
    ut += '</table>';
    ut += '<p class="notis" style="font-size:11px;margin-top:8px">Bergvegg skrives 10:1 '
      + '(ti opp, én ut). Jordskråning skrives 1:1,5 (én opp, halvannen ut). '
      + 'Standardverdiene følger N200.</p>';
    boks.innerHTML = ut;

    for (const v of boks.querySelectorAll('select[data-kant]')) {
      v.onchange = () => {
        const i = +v.dataset.kant;
        this.merk('kantbehandling');
        if (!Array.isArray(t.kanter)) t.kanter = [];
        t.kanter[i] = Object.assign({}, t.kanter[i], { type: v.value });
        this.visKanttabell();
        this.visSnittvelger();
        this.beregnTomt();
      };
    }
  },

  /** Nøkkeltallene for tomta i statuslinjen mens man tegner. */
  oppdaterTomtefelt() {
    if (!this.erTomt()) return;
    const t = this.tomtetall();
    if (!t) return;
    if (t.hjorner < 3) {
      this.status(`Tomt: ${t.hjorner} hjørne${t.hjorner === 1 ? '' : 'r'} – minst tre trengs`);
      return;
    }
    const feil = t.merknader.length ? ' · ⚠ ' + t.merknader[0].tekst : '';
    this.status(`Tomt: ${t.areal.toFixed(0)} m² · omkrets ${t.omkrets.toFixed(1)} m · ${t.hjorner} hjørner${feil}`);
  },


  /**
   * Eldre prosjektfiler hadde grøftedybden malt fra vegkanten og
   * breddeutvidelsen som tillegg. Normalen maler fra planum og oppgir
   * total bredde, sa gamle filer regnes om ved apning.
   */
  moderniserProsjekt(P) {
    this.moderniserMal(P.mal);
    /* Tverrfallslista er flyttet til anlegget – se klargjorProsjekt. Her sto en
       linje som opprettet den på prosjektet igjen, og siden aksessoren har
       samme navn, skrev den rett inn i det aktive anlegget ved hver åpning. */
    if (!Array.isArray(P.tegninger)) P.tegninger = [];
    return P;
  },

  /** Samme omregning for én vegmal. Kalles ogsa per anlegg fra klargjøringen. */

  /**
   * Grov peker: finger eller hanske i stedet for mus.
   *
   * STYRT AV ET ATTRIBUTT, IKKE AV EN MEDIA-SPØRRING.
   * `@media (pointer: coarse)` kan ikke slås på fra en prøve, og kan ikke
   * overstyres av den som sitter med en berøringsskjerm og en mus. Målt på et
   * nettbrett: 45 av 48 synlige betjeningsflater var under 44 px, og de tre
   * coarse-reglene som fantes traff nøyaktig én av dem. Nå setter dette
   * attributtet, og CSS-en henger på det.
   */
  settPekertype() {
    const grov = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    document.documentElement.setAttribute('data-peker', grov ? 'grov' : 'fin');
  },

  /**
   * Etiketten i et `.felt` hører til feltet ved siden av den. Uten en kobling
   * leser en skjermleser bare «redigeringsfelt, tall» – trettini felt i malen
   * og alle i tomtepanelet sto slik. Feltene i index.html har `for`; de som
   * lages i koden, kobles her når de dukker opp.
   */
  kobleEtiketter(rot = document) {
    for (const felt of rot.querySelectorAll('.felt')) {
      const etikett = felt.querySelector(':scope > label');
      const kontroll = felt.querySelector(':scope > input, :scope > select, :scope > textarea');
      if (!etikett || !kontroll) continue;
      if ((kontroll.labels && kontroll.labels.length) || kontroll.getAttribute('aria-label')) continue;
      /* Et felt uten id får en. Her fikk det bare et aria-label: skjermleseren
         leste det, men et klikk på etiketten satte ikke markøren i feltet. */
      if (!kontroll.id) kontroll.id = 'felt-' + (++this._etikettNr);
      etikett.htmlFor = kontroll.id;
    }
  },
  _etikettNr: 0,

  async start() {
    this.settPekertype();
    this.kobleEtiketter();
    // nye felt kobles når de kommer – samlet, så en tabell som tegnes om ikke koster noe
    if (typeof MutationObserver !== 'undefined') {
      let venter = null;
      new MutationObserver(() => {
        if (venter) return;
        venter = setTimeout(() => { venter = null; this.kobleEtiketter(); }, 150);
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (window.matchMedia) {
      const q = window.matchMedia('(pointer: coarse)');
      // et nettbrett med tastatur bytter pekertype midt i økten
      if (q.addEventListener) q.addEventListener('change', () => this.settPekertype());
    }
    /* Prosjektet settes fra fem forskjellige steder - nytt prosjekt, apning,
       import, angre og nettlesertesten. Klargjøringen ma skje hver eneste
       gang, ellers star koden med et prosjekt uten vinduene inn i anlegget,
       og `P.mal` er plutselig undefined.

       Fem kall er fem steder a glemme det. I stedet gar tilordningen gjennom
       én port: `P` er en egenskap med en setter, og den klargjør. Da spiller
       det ingen rolle hvor prosjektet kommer fra. */
    Object.defineProperty(this, 'P', {
      configurable: true,
      get() { return this._P; },
      set(v) { this._P = v ? this.klargjorProsjekt(v) : v; }
    });

    this.P = this.nyttProsjekt();
    Kart.init(this);
    TegningUI.init(this);
    Lengdeprofil.init(this);
    Tverrprofil.init(this);
    Tomteprofil.init(this);
    Tomt3d.init(this);
    Veg3d.init(this);
    Rapport.init(this);
    Pdfrapport.init(this);
    PdfUI.init(this);
    RorUI.init(this);
    MakinUI.init(this);
    TinUI.init(this);
    GroftUI.init(this);
    RorPlanUI.init(this);
    RorkartUI.init(this);
    GeminiUI.init(this);
    StikkutsnittUI.init(this);
    Rorprofil.init(this);
    Ror3d.init(this);
    this.koblingerUI();
    this.visAnleggsvelger();
    this.visAnleggsvalg();
    this.malTilSkjema();
    this.tegnAlt();
    this.status(this.P && this.P.ubestemt ? 'Klar. Velg om du skal regne på en veg eller en tomt.'
      : 'Klar. Velg «Tegn senterlinje» og klikk i kartet.');
    /* Den felles basen: innlogging og første opplasting FØR såingen, så
       demoen aldri legges i et lokalt lager når prosjektene er felles.
       Uten oppsett går den rett tilbake (lokal modus). */
    await Innlogging.start(this);
    try {
      const liste = await Lager.saFrø();
      if (liste.length) this.status(Innlogging.oppsummering || `Klar. ${liste.length} lagrede prosjekt – trykk «Åpne».`);
    } catch (e) { /* uten lager virker programmet fortsatt, bare uten lagring */ }
    // tegningsbyte etter slettede tegninger og prosjekt (se TegningUI.ryddLager)
    TegningUI.ryddLager().catch(() => { /* neste gang */ });
  },

  status(t) {
    document.getElementById('statuslinje').textContent = t;
    this._sisteStatus = t;
    this._statusNr = (this._statusNr || 0) + 1;
  },

  /**
   * En beskjed som SES – i kartet, der man klikket, i noen sekunder – og i
   * statuslinja som før.
   *
   * Statuslinja er tynn og klipper lange tekster med «…». Til verktøyene i
   * kartet var den det eneste svaret: klikket man feil, sto forklaringen der
   * øverst, avkuttet, og det så ut som om ingenting skjedde.
   */
  varsle(t, knapp) {
    this.status(t);
    this._varselNr = (this._varselNr || 0) + 1;
    const e = document.getElementById('kartvarsel');
    if (!e) return;
    e.textContent = t;
    // en knapp (eller flere) som gjør det beskjeden foreslår – «Bytt til …»
    for (const k of [].concat(knapp || [])) {
      if (!k || !k.tekst || typeof k.gjor !== 'function') continue;
      const b = document.createElement('button');
      b.className = 'knapp liten';
      b.textContent = k.tekst;
      b.onclick = () => { e.classList.add('skjult'); k.gjor(); };
      e.appendChild(document.createTextNode(' '));
      e.appendChild(b);
    }
    e.classList.remove('skjult');
    clearTimeout(this._varselTid);
    // med en knapp står den lenger – den skal rekke å bli trykket på
    this._varselTid = setTimeout(() => e.classList.add('skjult'), knapp ? 12000 : Math.min(9000, 3000 + 40 * t.length));
  },

  /**
   * De fire tallene som avgjør, alltid synlige i topplinja.
   *
   * De sto i Masser-fanen, som er 36 % synlig uten å rulle og krever et
   * fanebytte for å nå. Det er hele poenget med programmet – det skal ikke
   * ligge bak et klikk.
   */
  /**
   * Tar vare på tallene for anlegget som nettopp ble regnet.
   *
   * Uten dette finnes bare ETT resultat om gangen, og bytter man anlegg, er de
   * forrige tallene borte. Med flere anlegg i samme prosjekt er nettopp summen
   * av dem spørsmålet – hva koster HELE jobben – og den kan ikke regnes av ett
   * tall om gangen. Feltene er små (to objekter med tall), så det koster
   * ingenting å la dem ligge på anlegget de hører til.
   */
  /**
   * Stempler resultatet med hvilket anlegg det ble regnet for.
   *
   * Ikke tellbart: `resultat` går ikke i prosjektfila, men det går gjennom
   * eksportene, og et felt som dukker opp i en GeoJSON fordi det ble lagt på
   * for en helt annen grunn er den slags overraskelse ingen leter etter.
   */
  merkResultat() {
    if (!this.resultat || !this.P) return;
    Object.defineProperty(this.resultat, '_anlegg',
      { value: this.P.aktivt, writable: true, enumerable: false, configurable: true });
  },

  huskAnleggstall() {
    const a = this.anlegg();
    if (!a) return;
    const r = this.resultat;
    /* IKKE TELLBARE FELT.
       `_sum` og `_balanse` er en mellomlagring, ikke prosjektdata. Var de
       vanlige felt, ville de havnet i prosjektfila og i hvert eneste
       angre-øyeblikksbilde – en fil som vokser med tall som uansett regnes på
       nytt ved åpning, og en angrehistorikk der to tilstander er «forskjellige»
       fordi et bufret tall endret seg.
       `forutsetning` er stempelet: hvilke prosjektinnstillinger tallene ble
       regnet under. Endrer man en faktor eller fjellmodellen, regnes bare det
       AKTIVE anlegget om – de andre beholder tallene sine, og summen ville
       blandet nye og gamle forutsetninger uten å si fra. */
    const sett = (navn, verdi) =>
      Object.defineProperty(a, navn, { value: verdi, writable: true, enumerable: false, configurable: true });
    if (!r || !r.sum) { sett('_sum', null); sett('_balanse', null); return; }
    /* ET RESULTAT HØRER TIL ANLEGGET DET BLE REGNET FOR.
       Vaktene i `oppdater()` og `beregnTomt()` stopper den kjente veien inn –
       et anleggsbytte midt i en terrengnedlasting. Dette er bakstopperen for
       alle de andre: kommer det hit et resultat som ble regnet for et annet
       anlegg, skrives det ikke. Å hoppe over lagringen koster at summen sier
       «uregnet» til neste beregning; å skrive den koster at et anlegg står med
       et fremmed tall som ser helt rimelig ut. */
    if (r._anlegg && r._anlegg !== a.id) return;
    sett('_sum', Object.assign({}, r.sum));
    sett('_balanse', Object.assign({}, r.balanse || {}));
    /* DEN DELTE MASSEN HØRER TIL ANLEGGET SOM SLAPP Å TA DEN.
       `naboTok` er hvor mye de som bygges FØR dette allerede har gravd bort –
       se `naboOverlapp`. Den lagres her sammen med tallene, slik at prosjektets
       samlede tall kan vise den uten å regne hvert anlegg om igjen. Uten den
       er fradraget usynlig: summen blir bare mindre, og ingenting sier hvorfor. */
    sett('_naboTok', r.naboTok ? Object.assign({}, r.naboTok) : null);
    sett('_forutsetning', this.forutsetningsnokkel());
  },

  /**
   * Stempel på hva som var felles for prosjektet da tallene ble regnet.
   *
   * Faktorene, fjellmodellen og bakkekorreksjonen ligger på PROSJEKTET, men en
   * endring der regner bare om det anlegget som er oppe. Uten et stempel ville
   * summen stille blandet et nyregnet anlegg med to som fortsatt sto på gamle
   * faktorer – og ingen ting på skjermen ville røpet det.
   */
  forutsetningsnokkel() {
    const f = this.P.faktorer || {};
    const fj = this.P.fjell || {};
    /* Bakken er en forutsetning: slås et innmålt terreng på eller av, er de
       andre anleggenes lagrede tall regnet mot en annen mark. */
    const tin = (this.P.anlegg || []).filter(a => a.type === 'tin' && a.tin && a.tin.bruk)
      .map(a => [a.id, a.tin.punkter.length, (a.tin.utelatt || []).join(','), a.tin.makskant]
        // klikkede trekanter bare når det finnes noen, så eldre lagrede tall står seg
        .concat((a.tin.med || []).length || (a.tin.uten || []).length ? [(a.tin.med || []).join(','), (a.tin.uten || []).join(',')] : []));
    // fjellkoten bare når den er satt, så eldre lagrede tall står seg
    const aktiv = this.aktivFjellkote();
    const kote = aktiv !== null ? [['kote', aktiv]] : [];
    return JSON.stringify([f, fj.standarddybde, (fj.punkter || []).length,
      (fj.strekninger || []).length, !!this.P.bakkekorreksjon].concat(tin.length ? [tin] : [], kote));
  },

  /**
   * Summen for HELE prosjektet – alle anlegg lagt sammen.
   *
   * Bare de feltene begge anleggstyper har, og som betyr det samme i begge:
   * skjæring, fylling, sprengning, og det som må kjøres inn eller bort. En veg
   * med overskudd og en tomt med underskudd på samme prosjekt er nøyaktig det
   * man vil se – da kjører man massen tvers over gårdsplassen i stedet for å
   * betale for både bortkjøring og innkjøring.
   *
   * `uregnet` er ikke pynt: et anlegg som ikke er besøkt ennå har ingen tall,
   * og en sum som stilltiende hopper over det ville vært for lav. Da er det
   * bedre å si hvor mange som mangler.
   */
  /**
   * @param {string[]} [bare] Bare disse anleggene. Utelatt = alle.
   *
   * SUMMEN MÅ DEKKE NØYAKTIG DE RADENE SOM STÅR OVER DEN.
   * Rapporten går gjennom anleggene og skriver en rad for hvert som lot seg
   * regne; de som ikke gjorde det får en linje som sier hvorfor. Sumraden ble
   * likevel hentet fra `prosjektsum()` uten argument, som teller alt som har
   * et lagret `_sum` – også de som nettopp ble meldt som ikke regnet, for
   * tallene deres er ferdig regnet og lagret før vaktene slår inn.
   * Målt: en veg med 2 000 m³ fylling og en ubyggelig tomt med 61 740 ga
   * «Sum · 1 anlegg» og 63 740 m³, og en innkjøringspost på 61 740 m³ som ikke
   * fantes i noen rad. Etiketten og tallet kunne ikke stemme samtidig, og
   * tallet står på forsiden av PDF-en.
   */
  prosjektsum(bare) {
    if (!this.P || !Array.isArray(this.P.anlegg)) return null;
    const naa = this.forutsetningsnokkel();
    const med = bare ? new Set(bare) : null;
    const ut = { skjaering: 0, fylling: 0, skjaeringFjell: 0,
      manglerTotalt: 0, slitelagKjopes: 0, tilDeponi: 0, balanse: 0, antall: 0, uregnet: 0, gamle: 0,
      /* DELT MARK: det de som bygges FØR har gravd bort, og som dette anlegget
         derfor slipper. Massen er verken borte eller talt to ganger – den
         ligger på det anlegget som tar den først. Uten linja er fradraget
         usynlig: summen blir bare mindre enn hvert anlegg for seg, og
         ingenting sier hvorfor. `rader` bærer hvert anlegg for seg, i den
         rekkefølgen de bygges. */
      delt: { skjaering: 0, fylling: 0, rensk: 0 }, deltNoe: false, rader: [] };
    let nr = 0;
    for (const a of this.P.anlegg) {
      nr++;
      /* Grøftemassene til rør er en annen sort enn skjæring og fylling, og hører
         ikke hjemme i denne summen – de står i rørets egen rad i rapporten. Rør
         skal heller ikke meldes som uregnet her. Et innmålt terreng har ingen
         masser å summere – det er bakken de andre regnes mot. */
      if (!this.erMasseanlegg(a)) continue;
      if (med && !med.has(a.id)) continue;
      const erAktivt = a.id === this.P.aktivt && this.resultat && this.resultat.sum;
      const s = erAktivt ? this.resultat.sum : a._sum;
      const b = erAktivt ? (this.resultat.balanse || {}) : (a._balanse || {});
      const tok = erAktivt ? this.resultat.naboTok : a._naboTok;
      if (!s) {
        ut.uregnet++;
        ut.rader.push({ nr, id: a.id, navn: a.navn || a.type, type: a.type,
          aktivt: a.id === this.P.aktivt, status: 'uregnet' });
        continue;
      }
      /* Regnet under andre forutsetninger enn de som gjelder nå? Da teller det
         ikke med – en for lav sum er verre enn en sum som sier at den mangler
         noe, for den ser like ferdig ut som en riktig. */
      if (!erAktivt && a._forutsetning !== naa) {
        ut.gamle++;
        ut.rader.push({ nr, id: a.id, navn: a.navn || a.type, type: a.type,
          aktivt: a.id === this.P.aktivt, status: 'gamle' });
        continue;
      }
      ut.antall++;
      if (tok && tok.noe) {
        ut.deltNoe = true;
        ut.delt.skjaering += tok.skjaering || 0;
        ut.delt.fylling += tok.fylling || 0;
        ut.delt.rensk += tok.rensk || 0;
      }
      ut.rader.push({ nr, id: a.id, navn: a.navn || a.type, type: a.type,
        aktivt: a.id === this.P.aktivt, status: 'ok',
        skjaering: s.skjaering || 0, fylling: s.fylling || 0,
        skjaeringFjell: s.skjaeringFjell || 0,
        delt: tok && tok.noe ? (tok.skjaering || 0) + (tok.fylling || 0) : 0 });
      ut.skjaering += s.skjaering || 0;
      ut.fylling += s.fylling || 0;
      ut.skjaeringFjell += s.skjaeringFjell || 0;
      ut.manglerTotalt += b.manglerTotalt || 0;
      // knust grus lages ikke av skjæringen – den kjøpes, og står for seg (se masser.js)
      ut.slitelagKjopes += b.slitelagKjopes || 0;
      ut.tilDeponi += b.tilDeponi || 0;
      /* `balanse` er den FAKTORVEKTEDE differansen, og den er det samme tallet
         for veg og tomt. `skjaering - fylling` er det ikke: to kubikk fjell
         svulmer til tre i fyllingen, og et rått mellomlegg ville sagt at det
         går opp når det ikke gjør det.
         `rensk` og `manglerTotalt` summeres IKKE videre til skjermen: tomta
         deler avdekkingen i matjord og rensk der vegen har én post, og tomtas
         `manglerTotalt` inkluderer overbygningen som må kjøpes mens vegens ikke
         gjør det. Å legge sammen to tall som heter det samme og betyr noe
         forskjellig er den slags sum som ser riktig ut. */
      ut.balanse += (b.balanse || 0);
    }
    return ut;
  },

  /**
   * HELE PROSJEKTET, MED DEN DELTE MASSEN SYNLIG.
   *
   * Med to anlegg som overlapper er summen mindre enn anleggene hver for seg,
   * og det er riktig – den felles marka skal graves én gang. Men uten en linje
   * som sier det, er fradraget usynlig: tallet blir bare mindre, og den som
   * skal gi en pris ser ikke hvorfor.
   *
   * Tre linjer det går an å lese i én slurk:
   *     Hvert anlegg for seg
   *     Delt mark – tatt av den som bygger først
   *     Prosjektet slik det bygges
   *
   * Radene over står i BYGGEREKKEFØLGE, med nummeret foran, fordi det er
   * rekkefølgen som avgjør hvem som tar den delte massen – se `flyttAnlegg`.
   */
  visProsjektmasser() {
    const e = document.getElementById('prosjektmasser');
    if (!e) return;
    if (!this.P || !Array.isArray(this.P.anlegg)
      || this.P.anlegg.filter(a => this.erMasseanlegg(a)).length < 2) {
      e.innerHTML = ''; return;
    }
    const p = this.prosjektsum();
    if (!p) { e.innerHTML = ''; return; }
    const t = (v, d = 0) => Rapport.tall(v, d);
    const esc = s => String(s).replace(/[&<>"]/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rad = (navn, verdi, klasse, tittel) =>
      `<div class="sumrad${klasse ? ' ' + klasse : ''}"${tittel ? ` title="${esc(tittel)}"` : ''}>`
      + `<span>${navn}</span><span class="verdi">${verdi}</span></div>`;

    let ut = '<h3>Hele prosjektet</h3>';
    ut += '<div class="prosjekthode"><span></span>'
      + '<span class="ptall">skjæring</span><span class="ptall">fylling</span>'
      + '<span class="pdelt">delt</span></div>';
    ut += '<div class="prosjektrader">';
    for (const r of p.rader) {
      const merke = this.anleggsmerke(r);
      if (r.status !== 'ok') {
        ut += `<div class="prosjektrad${r.aktivt ? ' aktiv' : ''}">`
          + `<span class="anleggsnr">${r.nr}</span>`
          + `<span class="pnavn">${merke} ${esc(r.navn)}</span>`
          + `<span class="pstatus">${r.status === 'uregnet' ? 'ikke regnet ennå'
            : 'regnet under andre forutsetninger'}</span></div>`;
        continue;
      }
      ut += `<div class="prosjektrad${r.aktivt ? ' aktiv' : ''}">`
        + `<span class="anleggsnr" title="Bygges som nummer ${r.nr}">${r.nr}</span>`
        + `<span class="pnavn">${merke} ${esc(r.navn)}</span>`
        + `<span class="ptall" title="Skjæring">${t(r.skjaering)}</span>`
        + `<span class="ptall" title="Fylling">${t(r.fylling)}</span>`
        + (r.delt > 0.5
          ? `<span class="pdelt" title="Tatt av et anlegg som bygges før dette">−${t(r.delt)}</span>`
          : '<span class="pdelt"></span>')
        + '</div>';
    }
    ut += '</div>';

    /* DE TRE LINJENE. «Hvert anlegg for seg» er det som gjør den delte massen
       synlig – uten den er fradraget et tall uten et tall å trekkes fra. */
    const deltSum = (p.delt.skjaering || 0) + (p.delt.fylling || 0);
    if (p.deltNoe && deltSum > 0.5) {
      ut += rad('Hvert anlegg for seg', t(p.skjaering + p.fylling + deltSum) + ' m³', '',
        'Summen hvis hvert anlegg hadde blitt gravd fra rå mark, uten å ta hensyn til de andre');
      ut += rad('Delt mark – tatt av den som bygger først', '− ' + t(deltSum) + ' m³', 'delt',
        'Massen er verken borte eller talt to ganger. Den ligger på det anlegget '
        + 'som graver den først – bytt rekkefølge, og den flytter seg.');
      ut += rad('Prosjektet slik det bygges', t(p.skjaering + p.fylling) + ' m³', 'sumrad-sum');
    } else {
      ut += rad('Prosjektet i alt', t(p.skjaering + p.fylling) + ' m³', 'sumrad-sum');
    }
    if (p.uregnet || p.gamle) {
      ut += `<p class="notis">${p.uregnet + p.gamle} av ${this.P.anlegg.length} anlegg `
        + 'er ikke med i summen. Bytt til dem så de blir regnet.</p>';
    }
    e.innerHTML = ut;
  },

  visNokkeltal() {
    const e = document.getElementById('nokkeltal');
    if (!e) return;
    /* I rørbildet er det rørene som er tallene. Grøftemassene står i Rør-fanen
       og i rapporten, der forbeholdene står ved siden av dem. */
    if (this.erRor()) {
      const r = this.resultat;
      if (!r || r.type !== 'ror') { e.className = 'nokkeltal tom'; e.innerHTML = ''; return; }
      const s = Ror.sammendrag(r);
      const m = v => (Number.isFinite(v) ? Rapport.tall(v, 2) : '–');
      this._skrivNokkeltal(e, [
        ['Rør', Rapport.tall(s.lengde), 'm', false],
        ['Antall', String(s.antall), 'rør', false],
        ['Minste overdekning', m(s.minOd), 'm', s.minOd < 0],
        ['Største overdekning', m(s.maksOd), 'm', false]
      ]);
      return;
    }
    // et innmålt terreng: hvor mye som er fylt eller gravd siden DTM1
    if (this.erTin()) {
      const r = this.resultat;
      if (!r || r.type !== 'tin') { e.className = 'nokkeltal tom'; e.innerHTML = ''; return; }
      const s = r.tin;
      this._skrivNokkeltal(e, [
        ['Innmålt areal', Rapport.tall(s.areal), 'm²', false],
        ['Over DTM1', Rapport.tall(s.fyll), 'm³', false],
        ['Under DTM1', Rapport.tall(s.skjæring), 'm³', false],
        ['Netto', Rapport.tall(s.netto), 'm³', false]
      ]);
      return;
    }
    const r = this.resultat;
    const flere = this.P && Array.isArray(this.P.anlegg)
      && this.P.anlegg.filter(a => this.erMasseanlegg(a)).length > 1;
    const t = v => Rapport.tall(v);
    if (!flere) {
      if (!r || !r.sum) { e.className = 'nokkeltal tom'; e.innerHTML = ''; return; }
      const b = r.balanse || {};
      const mangler = b.manglerTotalt > 1;
      this._skrivNokkeltal(e, [
        ['Skjæring', t(r.sum.skjaering), 'm³', false],
        ['Fylling', t(r.sum.fylling), 'm³', false],
        /* Differansen er det eneste tallet som får farge, og bare når det
           MANGLER masse – da må noe kjøres inn, og det koster. */
        [mangler ? 'Må inn' : 'Overskudd',
          t(mangler ? b.manglerTotalt : Math.abs(b.balanse || 0)), 'm³', mangler],
        ['Sprengning', t(r.sum.skjaeringFjell), 'm³', false]
      ]);
      return;
    }
    /* MED FLERE ANLEGG ER TOPPLINJA HELE JOBBEN.
       Sidepanelet viser det man arbeider med; topplinja svarer på det
       spørsmålet man stiller når man skal gi en pris: hva koster dette
       prosjektet? Ett anlegg om gangen er da feil tall, uansett hvilket. */
    const p = this.prosjektsum();
    if (!p || !p.antall) { e.className = 'nokkeltal tom'; e.innerHTML = ''; return; }
    /* «OVERSKUDD» MÅ BETY DET SAMME MED ETT OG MED FLERE ANLEGG.
       Her sto `skjaering - fylling` – et rått mellomlegg – mens ett anlegg viste
       den faktorvektede massebalansen. To kubikk fjell svulmer til tre i
       fyllingen, så de to tallene er ikke i nærheten av hverandre, og å legge
       til et tomt anlegg endret plutselig det som sto der uten at noe i
       prosjektet var endret. Nå er det samme regnestykke, lagt sammen. */
    const mangler = p.manglerTotalt > 1;
    const utenfor = p.uregnet + p.gamle;
    this._skrivNokkeltal(e, [
      ['Skjæring', t(p.skjaering), 'm³', false],
      ['Fylling', t(p.fylling), 'm³', false],
      [mangler ? 'Må inn' : 'Overskudd', t(mangler ? p.manglerTotalt : Math.abs(p.balanse)), 'm³', mangler],
      ['Sprengning', t(p.skjaeringFjell), 'm³', false],
      ['Hele prosjektet', utenfor ? (p.antall + ' av ' + (p.antall + utenfor)) : (p.antall + ' anlegg'),
        '', !!utenfor]
    ]);
  },

  _skrivNokkeltal(e, poster) {
    e.className = 'nokkeltal';
    e.innerHTML = poster.map(([navn, verdi, enhet, roed]) =>
      `<span class="post"><span class="merke">${escapeHtml(navn)}</span>`
      + `<span class="verdi${roed ? ' mangler' : ''}">${escapeHtml(verdi)}`
      + (enhet ? `<small>${enhet}</small>` : '') + '</span></span>'
    ).join('');
  },

  /**
   * Ja/nei-boks i programmets egen stil.
   *
   * Nettleserens confirm() blir blokkert i noen sammenhenger, og da forsvant
   * handlingen uten at brukeren fikk vite hvorfor. Denne gjør det samme, men
   * er alltid synlig.
   */
  bekreft(tekst, jaTekst = 'Ja') {
    return new Promise(løs => {
      const boks = document.getElementById('dialog');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      document.getElementById('dialogtittel').textContent = 'Bekreft';
      innhold.innerHTML = `<p class="notis" style="font-size:13px">${escapeHtml(tekst)}</p>
        <div class="knapperad" style="justify-content:flex-end">
          <button class="knapp" id="bekreftNei">Avbryt</button>
          <button class="knapp primaer" id="bekreftJa">${escapeHtml(jaTekst)}</button>
        </div>`;

      let avgjort = false;
      const lukk = svar => {
        if (avgjort) return;
        avgjort = true;
        boks.classList.add('skjult');
        document.removeEventListener('keydown', taste);
        lukkeknapp.onclick = gammelLukk;
        løs(svar);
      };
      const taste = e => {
        // Enter i et skrivefelt hører til feltet, ikke til dialogen
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.key === 'Escape') lukk(false);
        if (e.key === 'Enter') lukk(true);
      };
      /* Lukkeknappen i dialoghodet ma ogsa svare. Uten dette ble løftet
         staende uløst og tastelytteren hengende igjen - og et tilfeldig
         Enter langt senere kunne fullføre en sletting brukeren hadde
         avbrutt. */
      const gammelLukk = lukkeknapp.onclick;
      lukkeknapp.onclick = () => lukk(false);

      innhold.querySelector('#bekreftJa').onclick = () => lukk(true);
      innhold.querySelector('#bekreftNei').onclick = () => lukk(false);
      document.addEventListener('keydown', taste);
      boks.classList.remove('skjult');
      innhold.querySelector('#bekreftJa').focus();
    });
  },

  /**
   * Tømmer alle panelene. Brukes nar et prosjekt legges bort.
   *
   * Alt som hører til det forrige prosjektet ma bort her. Sto for eksempel
   * angre-listen for sidelengs flytting igjen, kunne et klikk pa «Angre»
   * skrive forrige prosjekts koordinater inn i det nye.
   */
  tomPaneler() {
    this.resultat = null;
    this.terrengProfil = null;
    this.vprofil = null;
    this.linje = null;
    this._terrengnokkel = '';
    this.tverrStasjon = 0;
    // stegene hører til prosjektet som var oppe – se StegUI.nullstill
    if (typeof StegUI !== 'undefined') StegUI.nullstill();
    this.flyttingsliste = [];
    this._ipForFlytting = null;
    this.skogdekke = null;
    this._dom = null;
    Rapport.visSammendrag(null);
    Tverrprofil.vis(null);
    Kart.lag.venstreFot.setLatLngs([]);
    Kart.lag.hoyreFot.setLatLngs([]);
    Kart.lag.vegkant.clearLayers();
    Kart.lag.stasjoner.clearLayers();
    Kart.lag.markorPos.clearLayers();
    this.byggLinje();          // før tabellen tegnes, ellers viser den gammel lengde
    this.visHoydetabell();
    this.visLinjetabell();
    Lengdeprofil.tegn();
    for (const f of ['tp_venstre', 'tp_senter', 'tp_hoyre']) {
      const e = document.getElementById(f);
      if (e) { e.value = ''; e.classList.remove('overstyrt'); }
    }
    document.getElementById('tverrEtikett').textContent = '–';
  },

  framdrift(vis, tekst, andel) {
    const boks = document.getElementById('framdrift');
    /* Nar en operasjon kaller en annen, tok den indre over stolpen som om den
       var alene om den. To ting gikk galt under Rett opp, som varer et titalls
       sekunder:

       1. Den indre skrev sin egen andel rett i stolpen, sa linja gikk til
          hundre, hoppet tilbake til null og begynte pa nytt - to ganger.
       2. Verre: nar sidelengs flytting førte linjen utenfor de nedlastede
          flisene, hentet den terreng, og terrenghenteren avsluttet med
          `framdrift(false)`. Da forsvant hele boksen, og de siste fire
          sekundene av Rett opp gikk uten et eneste tegn pa skjermen.

       Nummer to er det som ble meldt som at knappen "laster i evigheten": det
       sto ingenting der, sa det sa ut som om ingenting skjedde.

       Derfor: et vindu sier hvilken del av stolpen en indre operasjon far rade
       over, den far ikke lukke boksen sa lenge noen utenfor eier den, og
       stolpen kan ikke ga bakover innenfor samme visning. */
    if (!vis && this._framdriftEier > 0) return;   // en indre operasjon lukker ikke boksen
    const varSkjult = boks.classList.contains('skjult');
    boks.classList.toggle('skjult', !vis);
    if (!vis) { this._framdriftGulv = 0; return; }
    if (varSkjult) this._framdriftGulv = 0;
    if (tekst) document.getElementById('framdriftTekst').textContent = tekst;
    const [fra, til] = this._framdriftVindu || [0, 1];
    const a = Math.max(this._framdriftGulv || 0,
      fra + (til - fra) * Math.max(0, Math.min(1, andel || 0)));
    this._framdriftGulv = a;
    document.getElementById('framdriftStolpe').style.width = Math.round(a * 100) + '%';
  },

  /**
   * En henting fra Kartverket med framdriftsboksen oppe.
   *
   * Boksen dekker hele skjermen. Blir den stående fordi noe kastet underveis,
   * er programmet låst til man laster på nytt – derfor ryddes den i finally.
   * Men bare av den som åpnet den: sto den åpen fra før, eier en større
   * operasjon den (se `framdrift`).
   *
   * OG DEN SOM ÅPNER DEN IGJEN, EIER DEN. To hentinger kan gå samtidig – en
   * retting mens terrenget lastes, et anleggsbytte midt i. Ble den første
   * ferdig først, lukket den boksen; framdriften til den andre åpnet den
   * igjen, og den andre lukket den ikke, fordi den hadde funnet den åpen.
   * Hver av de fire henterne hadde sin egen kopi av den regelen.
   *
   * @param {string} tekst  hva som hentes, uten «…»
   * @param {(fram: (f: number, tot: number) => void) => Promise} hent
   * @param {number} [start] der stolpen begynner
   */
  async medHenteboks(tekst, hent, start = 0) {
    const boks = document.getElementById('framdrift');
    let eier = boks.classList.contains('skjult');
    this.framdrift(true, tekst + '…', start);
    try {
      return await hent((f, tot) => {
        if (boks.classList.contains('skjult')) eier = true;
        this.framdrift(true, `${tekst}… ${f}/${tot}`, tot ? f / tot : 1);
      });
    } finally {
      if (eier) this.framdrift(false);
    }
  },

  /** Kjører et arbeid som far rade over stolpen fra `fra` til `til`. */
  async iFramdriftVindu(fra, til, arbeid) {
    const forrige = this._framdriftVindu;
    const [f0, t0] = forrige || [0, 1];
    this._framdriftVindu = [f0 + (t0 - f0) * fra, f0 + (t0 - f0) * til];
    this._framdriftEier = (this._framdriftEier || 0) + 1;
    try { return await arbeid(); }
    finally { this._framdriftVindu = forrige; this._framdriftEier--; }
  },

  /* ---------------- geometri ---------------- */

  byggLinje() {
    const P = this.P;
    /* Senterlinja bestemmer fortsatt ubetinget, som før – flagget sier bare
       fra at sonen ER utledet, så en tomt i samme prosjekt ikke overstyrer
       den. Se `_settSone`. */
    if (P.ip.length) { this.sone = Geo.sone(P.ip[0].lon); this._soneSatt = true; }
    const ip = P.ip.map(p => {
      const u = Geo.tilUtm(p.lat, p.lon, this.sone);
      return { x: u.x, y: u.y, r: p.r || 0 };
    });
    this.linje = new Linjeforing(ip);
    /* Linja tilhører anlegget den ble bygd for. Se vakten i `beregn()`. */
    this._linjeAnlegg = this.P.aktivt;
    return this.linje;
  },

  bakkefaktor() {
    if (!this.P.bakkekorreksjon) return 1;
    /* EN TOMT HAR INGEN SENTERLINJE, OG DEN SKAL IKKE LÅNE VEGENS.
       Her sto bare vegveien. På en tomt betydde det ett av to, og begge var
       gale: fantes det ingen veglinje i prosjektet, ble faktoren 1 og
       bakkekorreksjonen falt stille bort – på et anlegg der avkrysningen var
       på. Fantes det en veglinje, ble faktoren regnet på VEGENS midtpunkt og
       VEGENS middelhøyde, og brukt på tomtas volumer, som kan ligge en
       kilometer og hundre høydemeter unna.
       Målt: samme tomt ga 903 m³ med en veglinje i prosjektet og 904 m³ uten.
       Nå regnes den der tomta faktisk ligger. */
    if (this.erTomt()) {
      const p = this.tomtIUtm();
      if (p.length < 3) return 1;
      const tp = Tomtmasser.tyngdepunktAv(p);
      const T = this.terrengOverTomta();
      return Geo.bakkefaktor(tp.x, tp.y, this.sone, T ? T.middel : 0);
    }
    /* Rørene ligger der de ligger – faktoren regnes midt i punktene, på
       middelhøyden deres. Rørlengden i rapporten er da lengden på bakken,
       som vegens er. */
    if (this.erRor()) {
      const r = this.P.ror;
      if (!r || !r.punkter.length) return 1;
      const tilXY = Ror.lagTilXY(r.sone, this.sone);
      let sx = 0, sy = 0, sz = 0;
      for (const p of r.punkter) { const q = tilXY(p); sx += q.x; sy += q.y; sz += p.z; }
      const n = r.punkter.length;
      return Geo.bakkefaktor(sx / n, sy / n, this.sone, sz / n);
    }
    if (!this.linje || !this.linje.lengde) return 1;
    const p = this.linje.punktVed(this.linje.lengde / 2);
    let h = 0;
    if (this.terrengProfil && this.terrengProfil.z.length) {
      const gyldige = this.terrengProfil.z.filter(isFinite);
      if (gyldige.length) h = gyldige.reduce((a, b) => a + b, 0) / gyldige.length;
    }
    return Geo.bakkefaktor(p.x, p.y, this.sone, h);
  },

  korridorbredde() { return (this.P.mal.maksSokebredde || 45) + 12; },

  async lastTerreng() {
    if (!this.linje || this.linje.lengde <= 0) return;
    const res = this.linje.lengde > 4000 ? 2 : 1;
    if (!this.terreng || this.terreng.sone !== this.sone || this.terreng.res !== res) {
      this.terreng = new Terreng(this.sone, res);
      this._terrengnokkel = '';             // den gjaldt det gamle terrenget – se beregnRor
    }
    const nokkel = this.P.ip.map(p => `${p.lat.toFixed(6)},${p.lon.toFixed(6)},${p.r}`).join('|') + '#' + this.korridorbredde();
    if (nokkel === this._terrengnokkel) return;
    /* Boksen ryddes av den som åpnet den – se `medHenteboks`. Sto den åpen fra
       før, er det en større operasjon som eier den: sidelengs flytting under
       Rett opp førte linjen utenfor de nedlastede flisene og hentet mer
       terreng, og da forsvant boksen midt i - de siste fire sekundene gikk
       uten et tegn pa skjermen. */
    await this.medHenteboks('Henter terrengdata fra Kartverket',
      fram => this.terreng.lastKorridor(this.linje, this.korridorbredde(), fram));
    this._terrengnokkel = nokkel;
    if (this.terreng.mangler.size) {
      this.status(`⚠ Fikk ikke ${this.terreng.mangler.size} av ${this.terreng.fliser.size + this.terreng.mangler.size} terrengfliser – deler av traseen mangler data`);
    } else {
      this.status(`Terreng lastet (${this.terreng.fliser.size} fliser, ${this.terreng.minneMb()} MB)`);
    }
  },

  hentTerrengProfil() {
    this.terrengProfil = this.terrengLangs(this.linje);
  },

  /** Terrenget langs en linje – den tegnede, eller en optimaliseringen prøver. */
  terrengLangs(linje, steg = Math.max(0.5, Math.min(2, this.P.profilAvstand / 2))) {
    const terr = this.prosjektterreng();
    const s = [], z = [];
    for (let d = 0; d <= linje.lengde + 1e-9; d += steg) {
      const dd = Math.min(d, linje.lengde);
      const p = linje.punktVed(dd);
      s.push(dd); z.push(terr.z(p.x, p.y));
      if (dd >= linje.lengde) break;
    }
    return { s, z };
  },

  /**
   * Høydene slik vegen regnes – klippet til eller forlenget til linjas lengde,
   * som en kopi. `P.vip` er brukerens, og den røres ikke av en omregning: se
   * `vipTilLengde`.
   */
  vipForLinja(vip = this.P.vip) {
    return this.linje && this.linje.lengde > 0 ? vipTilLengde(vip, this.linje.lengde) : vip;
  },

  /** Om knekkpunktet ligger på linja – til og med en halv centimeter bak slutten, se `VIP_SLUTTMARGIN`. */
  paaLinja(v) {
    return !this.linje || !(this.linje.lengde > 0) || v.s <= this.linje.lengde + VIP_SLUTTMARGIN;
  },

  /**
   * Det en knapp kan flytte: ulåste høyder på linja. Punktene bak slutten
   * brukes ikke (se høydetabellen), og en knapp som retter vegen skal ikke
   * endre dem. Her ble de flyttet av «Rett opp» og «Optimaliser», og
   * «Massebalanse» søkte i vei når det eneste ulåste punktet lå bak slutten.
   */
  flyttbar(v) {
    return !v.laast && this.paaLinja(v);
  },

  /**
   * Knekkpunktene «Rett opp» arbeider med: de på linja – de samme objektene
   * som i `P.vip`, så det som rettes, rettes der – og en låst kopi av det
   * første bak slutten. Den gir stigningen og kurven inn mot slutten slik
   * beregningen har dem (se `vipTilLengde`), men flyttes ikke.
   *
   * Her ble hele `P.vip` rettet. Da så rettingen en annen profil enn
   * rapporten: rapporten meldte et brudd ved slutten som rettingen ikke
   * fant, og rettingen flyttet høyder bak slutten som ikke ble brukt.
   */
  vipIArbeid() {
    const V = this.P.vip.filter(v => v && Number.isFinite(v.s) && Number.isFinite(v.z))
      .sort((a, b) => a.s - b.s);
    if (!this.linje || !(this.linje.lengde > 0)) return V;
    const inne = V.filter(v => this.paaLinja(v));
    let bak = V.find(v => !this.paaLinja(v));
    // to punkt på samme profilnummer bak slutten: det siste gjelder, som i beregningen
    if (bak) bak = V.filter(v => Math.abs(v.s - bak.s) <= 1e-6).pop();
    if (bak && inne.length) inne.push(Object.assign({}, bak, { laast: true }));
    return inne;
  },

  /**
   * Forslaget fra terrenget, uten å legge det inn. `ekstra` er høyder som skal
   * bli liggende i tillegg til de låste.
   *
   * Forslaget dekker linja. LÅSTE HØYDER UTENFOR DEN – bak slutten – kom ikke
   * med, og «Foreslå profil» slettet dem; de er brukerens og blir stående.
   */
  profilforslag(ekstra = []) {
    if (!this.terrengProfil) return [];
    const vipAvstand = parseFloat(document.getElementById('vipAvstand').value) || 40;
    const k = parseFloat(document.getElementById('kVerdi').value);
    const maksBrukt = this.P.mal.stigningIKurve.reduce((a, r) => Math.max(a, r[1], r[2]), 0);
    const forslag = foreslaProfil(this.terrengProfil.s, this.terrengProfil.z, {
      vipAvstand, maksStigning: maksBrukt, k: isFinite(k) ? k : 1,
      // krappe kurver har strengere stigningskrav
      maksStigningFor: (sA, sB, g, gFor, gEtter) => this.tillattStigning(sA, sB, g, gFor, gEtter),
      // hold profilen innenfor det som lar seg bygge
      maksOverTerreng: this.P.mal.maksFyllingshoyde > 0 ? this.P.mal.maksFyllingshoyde : null,
      maksUnderTerreng: this.P.mal.maksSkjaeringsdybde > 0 ? this.P.mal.maksSkjaeringsdybde : null,
      // høyder brukeren har bestemt blir liggende
      laste: this.lasteHoyder().concat(ekstra)
    });
    if (forslag.length < 2) return forslag;
    for (const v of this.P.vip) {
      if (!v.laast || forslag.some(f => Math.abs(f.s - v.s) < 1e-3)) continue;
      forslag.push(Object.assign({}, v));
    }
    return forslag.sort((a, b) => a.s - b.s);
  },

  /** K-verdien i feltet over høydetabellen – den et nytt, ulåst knekkpunkt får. */
  kFraFeltet() {
    const k = parseFloat((document.getElementById('kVerdi') || {}).value);
    return Number.isFinite(k) && k > 0 ? k : 1;
  },

  /** Legger forslaget inn. Gir false og lar profilen være når det ikke ble noe forslag. */
  lagProfilforslag(ekstra = []) {
    const forslag = this.profilforslag(ekstra);
    if (forslag.length < 2) return false;
    this.P.vip = forslag;
    return true;
  },

  /**
   * Et forslag av seg selv – bare når det ikke finnes høyder å miste.
   *
   * En nytegnet veg har ingen profil, og da er forslaget fra terrenget det
   * første den får. Her ble det også laget når profilen hadde ETT punkt – og
   * et ulåst punkt forsvant i forslaget. Nå blir det liggende, med sin høyde.
   * Har profilen to punkt eller flere, lages det aldri noe forslag uten at
   * man trykker på «Foreslå profil».
   *
   * OG BLIR DET IKKE NOE FORSLAG, STÅR PUNKTET. Uten terreng ga forslaget en
   * tom liste, den ble lagt inn, og punktet var borte – også et låst. Et punkt
   * bak linjeslutt kom heller ikke med. Nå legges forslaget inn bare når det
   * er et forslag, og punktet er med i det slik det var.
   */
  forslagForTomProfil() {
    const V = this.P.vip;
    if (V.length >= 2) return;
    const ett = V.length === 1 ? Object.assign({}, V[0]) : null;
    const forslag = this.profilforslag(ett && !ett.laast ? [{ s: ett.s, z: ett.z, k: ett.k }] : []);
    if (forslag.length < 2) {
      if (ett) this.status('Fikk ikke laget et profilforslag fra terrenget – høyden din står som den er');
      return;
    }
    if (ett) {
      const igjen = forslag.find(v => Math.abs(v.s - ett.s) < 1e-3);
      // med sin høyde og sitt profilnummer – og låst bare om det var det
      if (igjen) Object.assign(igjen, { s: ett.s, z: ett.z, laast: !!ett.laast });
      else { forslag.push(ett); forslag.sort((a, b) => a.s - b.s); }
    }
    this.P.vip = forslag;
  },

  /* ---------------- hovedløkke ---------------- */

  planlegg(forsinkelse = 260) {
    clearTimeout(this._tidsavbrudd);
    this._tidsavbrudd = setTimeout(() => this.oppdater(), forsinkelse);
  },

  async oppdater() {
    /* ÉN PORT INN, OG DEN MÅ KJENNE BEGGE ARBEIDSFORMENE.
       Alle veier til en ny beregning går gjennom her – angre, gjør om, åpne,
       bytte anlegg. For en tomt er `P.ip` tom, så vakten under slo inn,
       `resultat` ble satt til null, og `Rapport.visSammendrag(null)` skrev
       vegteksten «Tegn en senterlinje i kartet for å komme i gang» over
       massepanelet. På et anlegg med fire hjørner og lagret kote.
       Angret man en kotebytte på en tomt, ble koten riktig tilbakestilt – og
       alle tallene forsvant. */
    if (this.erTomt()) { await this.beregnTomt(); return; }
    if (this.erRor()) { await this.beregnRor(); return; }
    if (this.erTin()) { await this.beregnTin(); return; }
    this.byggLinje();
    Kart.tegn();
    if (!this.linje || this.linje.lengde <= 1) {
      this.resultat = null; Rapport.visSammendrag(null); Lengdeprofil.tegn(); Tverrprofil.vis(null);
      this.visLinjetabell();
      /* Topplinja skal ikke arve tallene til anlegget man kom fra. Uten dette
         sto «Rør 464 m · 4 rør» igjen over en veg som ikke var tegnet ennå. */
      this.visNokkeltal();
      return;
    }
    /* EN BEREGNING SOM ER UNDERVEIS TILHØRER ANLEGGET DEN BLE STARTET FOR.
       `lastTerreng` er et nettkall som kan ta sekunder. Byttet man anlegg mens
       det pågikk, kom vegberegningen tilbake etterpå og gikk rett gjennom –
       med vegens linje og vegens profil – og `huskAnleggstall()` stemplet
       tallene på det anlegget som var aktivt DA, altså tomta.
       Målt: en tomt på 1 013 m² sto med 12 626 m³ skjæring og 23 551 m³
       fylling. Tallene så helt rimelige ut, de gikk inn i prosjektsummen, i
       rapporten og i PDF-en, og ingenting på skjermen røpet hvor de kom fra.
       Et bytte gjør denne beregningen foreldet, og en foreldet beregning skal
       kastes – ikke skrives et sted. */
    const anleggFoer = this.P.aktivt;
    await this.lastTerreng();
    if (this.P.aktivt !== anleggFoer) return;
    this.hentTerrengProfil();
    /* Profilen klippes og forlenges i beregningen, på en kopi – se
       `vipForLinja`. Her sto `justerProfilTilLengde`, som slettet høydene bak
       linjeslutt, også de låste, hver gang linja ble kortere. */
    this.forslagForTomProfil();
    this.beregn();
  },

  /**
   * Fjellmodellen med sonderingene regnet om til UTM.
   *
   * Sonderingene lagres som {lat, lon, dybde}, men Fjellmodell regner avstand i
   * UTM og leser p.x og p.y. Gir man den punktene urørt, blir avstanden
   * `Math.hypot(undefined - x, …)` = NaN, `NaN <= rekkevidde` er usant, og hvert
   * eneste punkt hoppes STILLE over. Modellen faller tilbake pa standarddybden,
   * og alt ser normalt ut - tallene er rimelige, det kommer ingen merknad, og
   * sonderingene man har gatt ut og tatt har ingen virkning.
   *
   * Det var nøyaktig dette som skjedde i tomtemodus: vegen konverterte, tomta
   * gjorde det ikke. Na gar begge samme vei inn.
   */
  fjellmodellIUtm() {
    const f = this.P.fjell || {};
    return new Fjellmodell({
      standarddybde: f.standarddybde,
      standardkote: this.aktivFjellkote(),
      terrengZ: this.dtmHoyde(),
      rekkevidde: f.rekkevidde,
      strekninger: f.strekninger,
      soner: f.soner,
      tillegg: this.tinTillegg(),
      punkter: (f.punkter || []).map(p => {
        const u = Geo.tilUtm(p.lat, p.lon, this.sone);
        return { x: u.x, y: u.y, dybde: p.dybde, kote: p.kote };
      })
    });
  },

  /**
   * Bakken i DTM1 (uten innmålt terreng), som fjellkotene regnes om til dybde
   * mot. Dybdene måles fra DTM1, og `tinTillegg` flytter dem opp der det er
   * fylt siden – en kote må derfor regnes mot samme bakke. Null uten terreng.
   */
  dtmHoyde() {
    const t = this.terreng;
    if (!t) return null;
    return (x, y) => (typeof t.zDtm === 'function' ? t.zDtm(x, y) : t.z(x, y));
  },

  /**
   * Dybden til en fjellkote der punktet står, mot DTM1. Null når terrenget
   * ikke er lastet der. Brukes når en kote skrives inn, så dybden som står i
   * lista og fila stemmer med det modellen regner.
   */
  dybdeForKote(lat, lon, kote) {
    const z = this.dtmHoyde();
    if (!z || !Number.isFinite(kote)) return null;
    const u = Geo.tilUtm(lat, lon, this.sone);
    const h = z(u.x, u.y);
    return Number.isFinite(h) ? Math.max(0, +(h - kote).toFixed(2)) : null;
  },

  beregn() {
    if (!this.linje || !this.terreng || this.P.vip.length < 2) return;
    /* EN VEGBEREGNING TILHØRER VEGEN DEN BLE STARTET FOR.
       «Rett opp» og optimaliseringen er lange, asynkrone rutiner: de kaller
       `beregn()` flere ganger, med `await pause()` imellom så skjermen får
       tegne seg. Byttet man anlegg i et av de mellomrommene, kom neste
       `beregn()` likevel – med den GAMLE vegens linje og profil – og
       `huskAnleggstall()` skrev tallene på anlegget som var aktivt da.
       Målt: en tomt på 1 013 m² med 923 m³ skjæring sto etterpå med 12 626 m³,
       hentet fra vegen. Tallet gikk rett inn i prosjektsummen, rapporten og
       PDF-en, og ingenting på skjermen røpet hvor det kom fra.
       `this.linje` vet hvem den er bygd for, og det er det eneste spørsmålet
       som må stilles – da er hver eneste inngang dekket, også de som skrives
       senere. */
    if (this._linjeAnlegg && this._linjeAnlegg !== this.P.aktivt) return;
    this.vprofil = new Vertikalprofil(this.vipForLinja());
    this.fjellmodell = this.fjellmodellIUtm();
    const t0 = performance.now();
    this.resultat = beregnMasser({
      linje: this.linje, profil: this.vprofil, terreng: this.prosjektterreng(),
      mal: this.P.mal, fjell: this.fjellmodell, faktorer: this.P.faktorer,
      tverrfallOverstyring: this.P.tverrfall,
      plasser: this.P.plasser,
      profilAvstand: this.P.profilAvstand, bakkefaktor: this.bakkefaktor()
    });
    // den som er brukt – motoren klemmer en urimelig verdi, og da skal skjermen si det samme
    this.resultat.mal.profilAvstand = this.resultat.profilAvstand;
    this.merkResultat();
    this.regnStikkrenner(this.resultat);
    /* VEGEN SKAL OGSÅ VISE HVA DEN SLIPPER Å GRAVE.
       `naboTok` ble bare regnet for TOMTER, så en veg som gikk gjennom en
       ferdig tomt sto med tomt «delt»-felt på kortet «Hele prosjektet» – selv
       om den hadde fått et fradrag. Målt på to tomter med en veg imellom, der
       vegen går gjennom den første: vegens skjæring faller fra 767 til 253 m³
       og fyllingen stiger fra 736 til 802. 514 m³ som ikke sto noe sted.

       Dette er nettopp tilfellet «to tomter med en veg imellom», og det er den
       vanligste måten et prosjekt her ser ut på. */
    this.resultat.naboTok = this.vegOverlapp();
    this.naboMerknad(this.resultat);
    /* USIKKERHETEN VENTER TIL SKJERMEN ER TEGNET.
       Den kjørte hele beregningen TRE ganger til – én med fjellet der det står,
       én en halvmeter høyere og én en halvmeter dypere – midt i den omregningen
       som skjer etter hver eneste endring. Målt på en veg med 210 profiler:
       hele oppdateringen tok 1 968 ms, og 1 233 av dem var disse tre. Selve
       massene tok 412.
       Den første av de tre regnet dessuten ut nøyaktig det som nettopp var
       regnet, og kastet det. Nå gjenbrukes det, og de to andre kjøres når
       skjermen er tegnet ferdig. Tallet i boksen kommer et øyeblikk etter
       resten – og det er riktig prioritering: han venter på kurven, ikke på
       et spenn i en boks. */
    this.resultat.usikkerhet = this._usikkerhetFor === this.resultat ? this.resultat.usikkerhet : null;
    this.planleggUsikkerhet();
    const tid = performance.now() - t0;

    Rapport.visSammendrag(this.resultat);
    this.huskAnleggstall();
    this.visNokkeltal();
    this.visProsjektmasser();
    Kart.tegnResultat(this.resultat);
    // lengden og høydene til stikkrennene står i lista – de er regnet nå
    this.stikkrennerTilSkjema(true);
    Lengdeprofil.tegn();
    this.settTverrStasjon(this.tverrStasjon);
    this.visLinjetabell();
    this.visHoydetabell();
    this.status(`Beregnet ${this.resultat.profiler.length} profiler på ${tid.toFixed(0)} ms`);
    /* Alt som er verdt a regne pa er verdt a ta vare pa. Beregningen kjøres
       etter hver endring, sa dette fanger ogsa det som ikke gar om `merk`. */
    this.visLagretMerke();
    this.planleggAutolagring();
  },

  /**
   * Stikkrennene i vegen som nettopp er regnet: hver av sitt eget snitt
   * (`res.snittVed`), med vegens stigning der og terrenget der endene ligger
   * (se Stikkrenner.beregn). Merknadene går i vegens liste, med rennas navn
   * foran.
   *
   * SNITTET STÅR UTENFOR MASSENE. Som egen stasjon i beregningen endret en
   * renne fyllingen – og hver beregning av den samme vegen måtte da ha den
   * samme stasjonen med, ellers sammenlignet de ulike oppdelinger (fradraget
   * fra naboene, usikkerheten i fjellet).
   *
   * `nr` er nummeret i id-en (`sr3` → 3): det står i KOF-navnet (SR3I/SR3U),
   * og det endres ikke når en annen renne slettes.
   */
  regnStikkrenner(res) {
    if (!res || !res.snittVed || !this.linje) return;
    const terreng = this.prosjektterreng();
    res.stikkrenner = (this.P.stikkrenner || []).map((r, i) => {
      let svar, snitt = null;
      try {
        snitt = res.snittVed(r.s);
        // `snitt`: en skjev renne krysser foten et stykke fram eller tilbake langs vegen
        svar = Stikkrenner.beregn(r, snitt, res.mal, { stigning: this.vprofil ? this.vprofil.stigning(r.s) : 0,
          lengde: this.linje.lengde, terreng: terreng ? (x, y) => terreng.z(x, y) : undefined, snitt: s => res.snittVed(s) });
      } catch (e) { svar = { id: r.id, feil: 'kunne ikke regnes – ' + e.message }; }
      const nr = +(/^sr(\d+)$/.exec(r.id || '') || [])[1] || i + 1;
      Object.defineProperty(svar, 'snitt', { value: svar.feil ? null : snitt, enumerable: false });
      return Object.assign(svar, { nr, navn: r.navn || `Stikkrenne ${nr}`, s: r.s });
    });
    for (const sv of res.stikkrenner) {
      const merk = tekst => res.merknader.push({ s: sv.s, type: 'stikkrenne', tekst: `${sv.navn}: ${tekst}` });
      if (sv.feil) merk(sv.feil);
      else for (const m of sv.merknader) merk(m.tekst);
    }
  },

  /**
   * Største stigning veiklassen tillater pa strekket mellom to profilnummer.
   *
   * Den krappeste kurven pa strekket bestemmer, sa radien males flere steder
   * og ikke bare i endene - ellers ville en kurve midt pa strekket blitt
   * oversett. Fortegnet pa stigningen avgjør om det er lassretningen eller
   * returretningen som gjelder.
   */
  tillattStigning(sA, sB, stigning, stigningFor, stigningEtter) {
    const mal = this.P.mal;
    if (!this.linje) return 1;
    let minste = Infinity, rett = true;
    /* PUNKTENE LIGGER TETTERE ENN UTFLATINGEN. Her var det ni punkt uansett
       hvor langt strekket var: på 400 m ett hvert 50. – og en kurve med sin
       utflating på 30–40 m kunne ligge imellom uten å bli sett. Rettingen
       meldte seg ferdig med stigning over kravet nettopp der. Hvert punkt ser
       ± utflatingen rundt seg (`effektivRadius`), så med punktene så tett
       overlapper vinduene. Korte strekk er som før. */
    const utflating = mal.utflatingForKurve != null ? mal.utflatingForKurve : (mal.utvidelseOvergang || 0);
    const steg = Math.max(1, Math.min(Math.abs(sB - sA) / 8, utflating > 0 ? utflating : 5));
    for (let s = Math.min(sA, sB); s <= Math.max(sA, sB) + 1e-9; s += steg) {
      // effektiv radius tar med utflatingen foran og etter kurven
      const r = effektivRadius(this.linje, mal, s);
      if (isFinite(r)) rett = false;
      const g = maksStigningFraRadius(mal, r, stigning, mal.lassretning);
      if (g < minste) minste = g;
    }
    if (!isFinite(minste)) return 1;
    /* NORMALENS UNNTAK FOR KORTE RETTSTREKK – det samme som kontrollen
       bruker (stigningskrav i masser.js). Et strekk på inntil 60 m, helt på
       rettstrekk, kan gå brattere – men bare når det står alene: er naboen
       også over kravet, er det bratte stykket lengre enn strekket. */
    const ks = mal.kortStrekk;
    const tillegg = typeof kortStrekkTillegg === 'function' ? kortStrekkTillegg(mal, stigning) : 0;
    /* Lengden som teller, er den som ligger på vegen: et strekk som går forbi
       linjeslutt, er bare så langt som stykket fram til den (se vipTilLengde).
       Her ble hele strekket målt, og rettingen hevet et punkt kontrollen godtok. */
    const lengdePaaVegen = Math.min(Math.max(sA, sB), this.linje.lengde) - Math.max(Math.min(sA, sB), 0);
    if (tillegg > 0 && rett && lengdePaaVegen <= ((ks && ks.lengde) || 60) + 1e-6) {
      const innenfor = (g, s) => g == null || Math.abs(g) <= maksStigningFraRadius(mal,
        effektivRadius(this.linje, mal, s), g, mal.lassretning) + 1e-6;
      if (innenfor(stigningFor, Math.min(sA, sB)) && innenfor(stigningEtter, Math.max(sA, sB))) minste += tillegg;
    }
    return minste;
  },

  /**
   * Flytter et knekkpunkt sidelengs, pa tvers av veien der det ligger.
   * Retningen tas fra nabopunktene, sa forskyvningen blir vinkelrett pa
   * linjen og ikke pa nord-akse.
   */
  flyttIpSidelengs(ipUtm, i, avstand) {
    const n = ipUtm.length;
    const foran = ipUtm[Math.max(0, i - 1)];
    const bak = ipUtm[Math.min(n - 1, i + 1)];
    const dx = bak.x - foran.x, dy = bak.y - foran.y;
    const l = Math.hypot(dx, dy) || 1;
    // høyre normal
    return { x: ipUtm[i].x + (dy / l) * avstand, y: ipUtm[i].y - (dx / l) * avstand, r: ipUtm[i].r };
  },

  ipTilUtm() {
    return this.P.ip.map(p => {
      const u = Geo.tilUtm(p.lat, p.lon, this.sone);
      return { x: u.x, y: u.y, r: p.r || 0 };
    });
  },

  /**
   * Hvor mye tallene flytter seg nar forutsetningene endres.
   *
   * Terrenghøydene er malt, men dybden til fjell er anslatt - og det er den
   * som avgjør hvor mye som ma sprenges. Her regnes sprengningsvolumet om
   * igjen med fjellet en halvmeter høyere og en halvmeter lavere, sa man ser
   * hva anslaget faktisk betyr i kubikk. Terrengmodellens egen unøyaktighet
   * regnes pa samme mate ved a heve og senke hele terrenget 0,1 m.
   */
  /**
   * Regner usikkerheten når skjermen er ledig, ikke midt i omregningen.
   *
   * Debounces: drar man i et knekkpunkt kommer det ti omregninger på et sekund,
   * og da skal de to ekstra kjøringene skje ÉN gang, etter den siste.
   */
  planleggUsikkerhet() {
    clearTimeout(this._usikkerhetTid);
    const res = this.resultat;
    const kjor = () => {
      if (this.resultat !== res) return;          // en nyere beregning har overtatt
      const u = this.regnUsikkerhet();
      if (this.resultat !== res) return;
      res.usikkerhet = u;
      this._usikkerhetFor = res;
      Rapport.visSammendrag(res);
    };
    /* requestIdleCallback finnes ikke i alle nettlesere, og en tidtaker på 0
       ville kjørt før nettleseren rakk å tegne. 120 ms er nok til at kurven
       står på skjermen, og kort nok til at ingen rekker å lete etter tallet. */
    this._usikkerhetTid = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(kjor, { timeout: 600 });
      else kjor();
    }, 120);
  },

  regnUsikkerhet() {
    if (!this.linje || !this.terreng || !this.vprofil) return null;
    // dypere fjell er en lavere kote
    const kote = (k, tillegg) => (Number.isFinite(k) ? k - tillegg : undefined);
    const lagFjell = tillegg => new Fjellmodell({
      standarddybde: Math.max(0, this.P.fjell.standarddybde + tillegg),
      standardkote: kote(this.aktivFjellkote(), tillegg),
      terrengZ: this.dtmHoyde(),
      rekkevidde: this.P.fjell.rekkevidde,
      strekninger: (this.P.fjell.strekninger || []).map(s => ({ fra: s.fra, til: s.til, dybde: Math.max(0, s.dybde + tillegg) })),
      tillegg: this.tinTillegg(),
      punkter: this.P.fjell.punkter.map(p => {
        const u = Geo.tilUtm(p.lat, p.lon, this.sone);
        return { x: u.x, y: u.y, dybde: Math.max(0, p.dybde + tillegg), kote: kote(p.kote, tillegg) };
      })
    });
    /* Samme oppløsning som hovedberegningen. Med grovere innstillinger her
       ble «Sprengning nå» i usikkerhetsboksen et litt annet tall enn
       sprengningen i sammendraget for samme prosjekt, og da er det ikke til
       a stole pa noen av dem. */
    const kjor = fjell => beregnMasser({
      linje: this.linje, profil: this.vprofil, terreng: this.prosjektterreng(),
      mal: this.P.mal, fjell, faktorer: this.P.faktorer,
      tverrfallOverstyring: this.P.tverrfall,
      plasser: this.P.plasser,
      profilAvstand: this.P.profilAvstand,
      bakkefaktor: this.bakkefaktor()
    });
    try {
      /* Grunnkjøringen ER hovedberegningen – samme linje, samme profil, samme
         fjellmodell. Å kjøre den om igjen kostet 412 ms per omregning for et
         tall vi allerede hadde. */
      const grunn = (this.resultat && this.resultat.sum) ? this.resultat.sum : kjor(lagFjell(0)).sum;
      const grunnere = kjor(lagFjell(-0.5)).sum;   // fjellet ligger høyere
      const dypere = kjor(lagFjell(+0.5)).sum;
      /* Fjell grunnere enn en halvmeter kan ikke flyttes en halvmeter opp – det
         stopper i terrenget (`Math.max(0, …)` over). Da er «0,5 m grunnere» ikke
         det som er regnet, og teksten må si det. */
      const f = this.P.fjell;
      const begrenset = [f.standarddybde, ...(f.strekninger || []).map(s => s.dybde), ...f.punkter.map(p => p.dybde)]
        .some(d => Number.isFinite(d) && d < 0.5);
      return {
        fjellNa: grunn.skjaeringFjell,
        fjellGrunnere: grunnere.skjaeringFjell,
        fjellDypere: dypere.skjaeringFjell,
        spenn: Math.abs(grunnere.skjaeringFjell - dypere.skjaeringFjell),
        skjaeringTotalt: grunn.skjaering,
        begrenset
      };
    } catch (e) { return null; }
  },

  /**
   * Måler skogdekket langs traseen.
   *
   * Terrengmodellen er laget av laserpulser som ma na helt ned til bakken.
   * Under tett skog slipper fa av dem gjennom, og da er terrenghøyden
   * interpolert mellom spredte treff i stedet for malt. Overflatemodellen tar
   * med trærne, sa forskjellen mellom de to er vegetasjonshøyden - og den er
   * det beste malet vi har pa hvor godt laseren har naadd ned akkurat her.
   */
  async sjekkSkogdekke() {
    if (!this.linje || this.linje.lengde <= 0 || !this.terreng) return null;
    if (!this._dom || this._dom.sone !== this.sone) {
      this._dom = new Terreng(this.sone, this.terreng.res, 'dom');
    }
    await this.medHenteboks('Henter overflatemodellen',
      fram => this._dom.lastKorridor(this.linje, this.korridorbredde(), fram), 0.2);

    let sum = 0, n = 0, over2 = 0, over5 = 0, maks = 0;
    const terr = this.prosjektterreng();
    const bredde = (this.P.mal.vegbredde || 4.5) / 2 + 8;
    for (let s = 0; s <= this.linje.lengde; s += 2) {
      for (let t = -bredde; t <= bredde; t += 2) {
        const p = this.linje.punktMedAvvik(s, t);
        const bakke = terr.z(p.x, p.y);
        const topp = this._dom.z(p.x, p.y);
        if (!isFinite(bakke) || !isFinite(topp)) continue;
        const h = topp - bakke;
        if (h < -1) continue;
        sum += h; n++;
        if (h > 2) over2++;
        if (h > 5) over5++;
        if (h > maks) maks = h;
      }
    }
    if (!n) return null;
    this.skogdekke = {
      snitt: sum / n,
      andelOver2: over2 / n,
      andelOver5: over5 / n,
      maks, punkt: n
    };
    if (this.resultat) Rapport.visSammendrag(this.resultat);
    return this.skogdekke;
  },

  /** Rask beregning brukt av optimaliseringen. */
  beregnRaskt(vipListe, linje) {
    const vp = new Vertikalprofil(vipTilLengde(vipListe, (linje || this.linje).lengde));
    return beregnMasser({
      // et profil i hvert knekkpunkt – der knekker vegen, og der står gjerne den høyeste fyllingen
      ekstraStasjoner: vp.vip.map(v => v.s),
      linje: linje || this.linje, profil: vp, terreng: this.prosjektterreng(),
      mal: this.P.mal, fjell: this.fjellmodell, faktorer: this.P.faktorer,
      tverrfallOverstyring: this.P.tverrfall,
      plasser: this.P.plasser,
      /* Grovere enn den endelige beregningen. Optimaliseringen sammenligner
         alternativer mot hverandre, og da holder det at feilen er den samme
         i alle - den forsvinner i sammenligningen. Den endelige beregningen
         kjøres uansett med full oppløsning etterpa.

         Profilavstanden vokser med lengden, sa antall profiler holder seg
         under ca. 250 uansett hvor lang veien er. Uten det var arbeidet
         kvadratisk i lengden: hvert knekkpunkt prøves atte ganger, og hver
         prøve regnet hele veien om igjen. Prøvd pa 1, 3 og 5 km mot fasit i
         full oppløsning: forskjellen mellom 15, 25 og 40 m er 0-5 % og gar
         begge veier - det er støy i et humpete søkelandskap, ikke en
         systematisk forverring. Under 3 km endrer dette ingenting. */
      profilAvstand: Math.max(this.P.profilAvstand, 15, (linje || this.linje).lengde / 250),
      integrasjonssteg: 0.5,
      raskt: true,
      bakkefaktor: this.bakkefaktor()
    });
  },

  settTverrStasjon(s) {
    if (!this.resultat) { this.tverrStasjon = s; return; }
    let best = this.resultat.profiler[0], bestD = Infinity;
    for (const p of this.resultat.profiler) {
      const d = Math.abs(p.s - s);
      if (d < bestD) { bestD = d; best = p; }
    }
    /* En stikkrenne har sitt eget snitt, utenfor profilene – se regnStikkrenner.
       Det vises når stasjonen er rennas, ikke et profil som ligger like ved:
       med renna 4 mm fra profil 45 kom man aldri til profil 45 med ◀ ▶. */
    const renne = (this.resultat.stikkrenner || []).find(x => x.snitt && Math.abs(x.s - s) < 0.01 && Math.abs(x.s - s) < bestD);
    if (renne) best = renne.snitt;
    this.tverrStasjon = best.s;
    Tverrprofil.vis(best);
    this.visPunkthoyder(best);
    Veg3d.stasjonEndret();
    Kart.visStasjon(best.s);
    /* Her sto en if/else der begge greinene gjorde det samme. Parameteren
       *behold* styrte altsa ingenting - den ble sendt inn fra ett sted og
       hadde ingen virkning noen vei. */
    Lengdeprofil.tegn();
  },

  linjeEndret() { this.planlegg(120); },

  /**
   * Tomta er endret - tegn den om og fortell hva den er blitt.
   *
   * Regner ikke masser enda. Første etappe er a fa tomta inn og synlig; volumet
   * kommer nar kantbehandlingen er pa plass. Arealet og omkretsen males
   * likevel med en gang, for det er de tallene man leser mens man tegner for a
   * se om man har truffet det man mente.
   */
  tomtEndret() {
    Kart.tegn();
    this.oppdaterTomtefelt();
    this.visKanttabell();
    this.visLagretMerke();
    this.planleggAutolagring();
    clearTimeout(this._tomteberegning);
    this._tomteberegning = setTimeout(() => this.beregnTomt(), 150);
  },

  /**
   * UTM-sonen settes av GEOMETRIEN, én gang per prosjekt.
   *
   * `App.sone` sto på 32 som startverdi, og prøven som skulle utlede den var
   * `if (!this.sone)` – som aldri kunne være sann. For en veg gjorde det
   * ingenting: `byggLinje` setter sonen ubetinget. Men et rent TOMTEPROSJEKT
   * gikk aldri innom den, så alt nord for lengdegrad 12 ble regnet i sone 32.
   *
   * Målt på en tomt i Alta (69,97 N / 23,27 Ø): sone 32 gir x = 1 041 246,
   * altså seks hundre kilometer utenfor sonen. Kartverket svarer ingenting
   * der, hver rute blir NaN, og skjæring og fylling blir null – med
   * «N ruter mangler terrengdata» som eneste varsel. Kommer man forbi det,
   * måles arealet i strukket UTM: 68 706 m² i sone 32 mot 68 250 i sone 35,
   * 0,67 % for stort, uten et ord.
   *
   * Startverdien 32 kan ikke bare byttes til null – sonen leses seksti steder,
   * og et manglende tall der ville forplantet seg overalt. Flagget sier i
   * stedet om den er UTLEDET, som er det prøven egentlig spurte om.
   */
  _settSone(lon) {
    if (this._soneSatt || !Number.isFinite(lon)) return this.sone;
    this.sone = Geo.sone(lon);
    this._soneSatt = true;
    return this.sone;
  },

  /** Tomta i UTM, sa areal og lengder males i meter og ikke i grader. */
  tomtIUtm(t) {
    const tt = t || (this.erTomt() ? this.P.tomt : null);
    if (!tt || !tt.punkter.length) return [];
    this._settSone(tt.punkter[0].lon);
    return tt.punkter.map(p => {
      const u = Geo.tilUtm(p.lat, p.lon, this.sone);
      return { x: u.x, y: u.y };
    });
  },

  /**
   * Laster terreng for tomta og regner massene.
   *
   * Egen vei inn, ikke `beregn()`. Vegberegningen henger pa en senterlinje som
   * ikke finnes her, og a lage en attrapp av en linje for a komme gjennom
   * ville vaert verre enn a skrive de tjue linjene som faktisk trengs.
   */
  async beregnTomt() {
    if (!this.erTomt()) return null;
    const t = this.P.tomt;
    const p = this.tomtIUtm(t);
    if (p.length < 3) { this.resultat = null; this.visTomtemasser(); this.visNokkeltal(); return null; }

    /* Marginen ma dekke sa langt skråningen faktisk kan komme til a ga, ikke
       bare søkebredden. Skråningen søker nå til den lander, men den kan ikke
       lande i terreng som ikke er lastet ned - da stopper den pa datakanten,
       og det ser ut som om den lander der. Det er nøyaktig den samme løgnen
       som søkebredden fortalte før.

       Forrige beregning vet best hvor langt det ble: rekkevidden derfra brukes
       som utgangspunkt, med god klaring, sa marka rekker lenger enn skråningen
       neste gang. Første gang finnes den ikke, og da duger søkebredden. */
    const forrigeRekke = this.resultat && this.resultat.rekkevidde || 0;
    const marg = Math.min(160, Math.max(10, this.P.mal.maksSokebredde || 45,
      Math.ceil(forrigeRekke * 1.35) + 10));
    const res = 1;
    if (!this.terreng || this.terreng.sone !== this.sone || this.terreng.res !== res) {
      this.terreng = new Terreng(this.sone, res);
      this._terrengnokkel = '';             // den gjaldt det gamle terrenget – se beregnRor
    }
    const nokkel = p.map(q => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join('|') + '#' + marg;
    /* Samme grunn som i `oppdater()`: nedlastingen under er et nettkall, og
       byttet man anlegg mens den pågikk, ville denne tomta blitt regnet ferdig
       og stemplet på et helt annet anlegg. */
    const anleggFoer = this.P.aktivt;
    if (nokkel !== this._terrengnokkel) {
      await this.medHenteboks('Henter terrengdata fra Kartverket',
        fram => this.terreng.lastOmraade(p, marg, fram));
      if (this.P.aktivt !== anleggFoer) return null;
      this._terrengnokkel = nokkel;
      if (this.terreng.mangler.size) {
        this.status(`⚠ Fikk ikke ${this.terreng.mangler.size} terrengfliser – deler av tomta mangler data`);
      }
    }

    const t0 = performance.now();
    /* Tegnet man yttergrensen, er det ikke den flaten som skal planeres - den
       er ytterkanten av inngrepet. Den ferdige flaten regnes innover, sa bunnen
       av skraningen havner nøyaktig pa grensa. */
    let bruktPolygon = p;
    this._innerflate = null;
    this._tomtMangler = [];
    if (t.omrissBetyr === 'yttergrense') {
      const inn = Tomtmasser.innerflate({
        tomt: { punkter: p, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
        mal: this.P.mal, terreng: this.prosjektterreng(), fjell: this.fjellmodellIUtm()
      });
      if (inn.punkter) {
        bruktPolygon = inn.punkter;
        this._innerflate = inn.punkter;
        this._tomtMangler = inn.mangler || [];
      } else {
        /* Si HVA som ikke gar opp, ikke bare at det ikke gar.
           Pa en tomt med fjorten meters fall trenger skraningene titalls meter,
           og da er svaret nesten alltid det samme: sett mur eller sprengt vegg
           pa de sidene der det ikke er plass. En mur tar en sjettedel av
           bredden til en jordskraning - det er nettopp derfor man bygger den. */
        const T = this.terrengOverTomta();
        const bredt = Math.sqrt(Tomt.areal(p));
        const detalj = T
          ? `Terrenget faller ${(T.hoy - T.lav).toFixed(1)} m over tomta, og den er `
            + `omtrent ${bredt.toFixed(0)} m tvers over. `
          : '';
        const rad = 'Sett mur eller sprengt vegg på de sidene der det ikke er plass – '
          + 'en mur tar omtrent en sjettedel av bredden til en jordskråning. '
          + 'Eller legg nivået nærmere terrenget.';
        this.resultat = { sum: {}, merknader: [{ type: 'tomt',
          tekst: 'Skråningene tar hele arealet innenfor grensa. ' + detalj + rad }], areal: 0 };
        this.merkResultat();
        this._innerflate = null;
        this.visTomtemasser();
        this.huskAnleggstall();
        this.visNokkeltal();
    this.visProsjektmasser();
        this.status('⚠ Ikke plass til skråningene innenfor grensa – prøv mur eller sprengt vegg på de bratteste sidene');
        return this.resultat;
      }
    }
    /* «Vis likevel» gjelder ett svar, ikke for alltid. Setter man en ny kote,
       skal stoppmeldingen komme igjen – ellers får man aldri se den andre
       gangen man skriver feil. */
    this._visUbyggeligeTall = false;
    this.resultat = Tomtmasser.beregnTomtemasser({
      tomt: { punkter: bruktPolygon, kanter: t.kanter, nivaa: this.tomtenivaaIUtm(t) },
      mal: this.P.mal,
      faktorer: this.P.faktorer,
      terreng: this.prosjektterreng(),
      fjell: this.fjellmodellIUtm(),
      /* Er omrisset yttergrensen, er det en grense i ordets egentlige forstand:
         ingenting regnes utenfor den. Uten dette talte rapporten masser pa
         naboens eiendom - masser kartet ikke engang tegnet. */
      grense: t.omrissBetyr === 'yttergrense' ? p : null,
      rutestorrelse: this.P.mal.rutestorrelse,
      bakkefaktor: this.bakkefaktor()
    });
    /* STOPPET SKRANINGEN PA DATAKANTEN, HENT MER MARK OG REGN PA NYTT.
       Skraningen søker nå til den lander, men den kan bare lande i terreng som
       er lastet ned. Sluttet dataene før bakken kom, stanset den der - og det
       ser ut akkurat som en landing, med et volum som er kuttet like vilkarlig
       som søkebredden gjorde det før.
       Én ny runde med romsligere margin er nok i praksis: da er marka strukket
       til det skraningen bad om, med klaring. */
    if (!this._utvidetRunde && this.resultat.skraningsfot
      && this.resultat.skraningsfot.some(f => f.manglerData)) {
      this._utvidetRunde = true;
      try {
        this._terrengnokkel = null;          // tving ny nedlasting
        return await this.beregnTomt();
      } finally { this._utvidetRunde = false; }
    }
    this.resultat.balanse = this.tomtebalanse(this.resultat.sum);
    this.resultat.naboTok = this.naboOverlapp(bruktPolygon, t);
    this.resultat.motKart = this.tinMotKart(bruktPolygon, t);
    this.merkResultat();
    this.naboMerknad(this.resultat);
    /* Sider der skraningen ikke far plass innenfor grensa.
       Her ble hele beregningen nektet med «ingen flate igjen». Na vises det som
       gar, og det sies HVILKEN side som er problemet og hvor mange meter som
       mangler - for det er den ene opplysningen man trenger for a vite hvor
       muren skal sta. */
    if (this._tomtMangler && this._tomtMangler.length) {
      const verst = this._tomtMangler.slice().sort((a, b) => b.mangler - a.mangler);
      const topp = verst.slice(0, 3)
        .map(m => `side ${m.kant + 1} (${m.mangler.toFixed(0)} m for lite plass)`).join(', ');
      /* Hva som SKJEDDE med de sidene, står i merknaden fra beregningen: der
         står den helningen de faktisk måtte legges i. Her sto det at skråningen
         var «kuttet i grensa» og at tallene manglet noe – to påstander som
         begge var blitt usanne da skråningen begynte å bratte seg opp i stedet
         for å bli kappet. To merknader som motsier hverandre er verre enn én. */
      this.resultat.merknader.push({ type: 'grense',
        tekst: `Den ferdige flaten er krympet så mye grensa tillater på ${topp}`
          + (verst.length > 3 ? ` og ${verst.length - 3} side(r) til` : '')
          + '. Vil du ha større flate, må nivået nærmere terrenget – eller '
          + 'grensa utvides.' });
    }
    this.visTomtemasser();
    this.tomthoydeTilSkjema();
    this.status(`Tomta regnet på ${Math.round(performance.now() - t0)} ms`);
    return this.resultat;
  },

  /** Rørene bygd av dataene, i regnesonen – én vei inn for kart, fane og beregning. */
  byggRor() {
    const r = this.P.ror;
    if (r.plan) return this.byggPlan(this.anlegg());
    return Ror.byggLinjer(r, this.P.mal, Ror.lagTilXY(r.sone, this.sone));
  },

  /**
   * Et tegnet anlegg som linjer i regnesonen – se RorPlan.bygg. Høydene kommer
   * fra terrenget som er hentet; før det er hentet, har rørene ingen høyder,
   * men tegnes likevel (`utenHoyde`).
   */
  byggPlan(a) {
    const r = a.ror;
    const terr = this.terreng && this.terreng.sone === this.sone ? this.terreng : null;
    return RorPlan.bygg({
      plan: r.plan, koder: r.koder, mal: a.mal.plan,
      tilSone: (lat, lon) => { const u = Geo.tilUtm(lat, lon, r.sone); return { o: u.x, n: u.y }; },
      tilXY: Ror.lagTilXY(r.sone, this.sone),
      terrengZ: terr ? (x, y) => terr.z(x, y) : () => NaN,
      innmalt: (anlegg, punkt) => this._innmaltTopp(anlegg, punkt)
    });
  },

  /** Topp rør i et innmålt punkt i et annet anlegg nå – eller null om det er borte. */
  _innmaltTopp(anleggId, punktId) {
    const a = this.P.anlegg.find(x => x.id === anleggId);
    const p = a && a.type === 'ror' && a.ror && !a.ror.plan ? a.ror.punkter.find(x => x.id === punktId) : null;
    return p ? p.z : null;
  },

  /**
   * Rørene i de andre røranleggene, i regnesonen – til kryssingskontrollen.
   * `bygde` er linjene som alt er bygd i denne beregningen, per anlegg – de
   * innmålte bygges da bare én gang, også når avviket mot innmålt er på.
   */
  _andreRor(bygde = new Map()) {
    const ut = [];
    for (const a of this.P.anlegg) {
      if (a.type !== 'ror' || a.id === this.P.aktivt || !a.ror) continue;
      // et Makin-anlegg med en kopi: kopien krysses i stedet – se `telles`
      if (!this.telles(a)) continue;
      const linjer = bygde.get(a.id)
        || (a.ror.plan ? this.byggPlan(a) : Ror.byggLinjer(a.ror, a.mal, Ror.lagTilXY(a.ror.sone, this.sone))).linjer;
      for (const l of linjer) {
        const k = a.ror.koder[l.kode] || Ror.tolkKode(l.kode);
        if (!(k.dim > 0)) continue;
        ut.push({ id: a.id + '/' + l.id, kode: l.kode, D: k.dim / 1000, xy: l.xy, topp: l.punkter.map(p => p.z), navn: a.navn });
      }
    }
    return ut;
  },

  /**
   * De innmålte røranleggene i prosjektet, med rørene i regnesonen – til
   * avviket mot innmålt (RorAvvik). Rørene er de samme som kartet viser:
   * rettingene gjelder, og et punkt som er slått av, er ikke med. Et
   * Makin-anlegg med en kopi er ikke med – kopien er (se `telles`).
   */
  _innmalteRor() {
    const ut = [];
    for (const a of this.P.anlegg) {
      if (a.type !== 'ror' || !a.ror || a.ror.plan || !a.ror.punkter.length) continue;
      if (!this.telles(a)) continue;
      const b = Ror.byggLinjer(a.ror, a.mal, Ror.lagTilXY(a.ror.sone, this.sone));
      ut.push({ anlegg: a.id, navn: a.navn || 'Rør', koder: a.ror.koder, linjer: b.linjer });
    }
    return ut;
  },

  /**
   * De andre tegnede anleggene som ligger nær dette – med rørene sine, også de
   * uten høyder ennå. Terrenget deres hentes sammen med det aktive: høydene
   * deres kommer av terrenget, og kryssingskontrollen (`_andreRor`) bygger dem
   * med det som er lastet. Her manglet det, og et tegnet anlegg ved siden av
   * fikk ingen linjer – et kryss med det ble aldri sett.
   *
   * NÆR er at rammen rundt traseene deres – med den største sideavstanden et
   * rør kan ha – når innenfor terrengbeltet rundt rammen til rørene her. Det er
   * ramme mot ramme, ikke belte mot belte: et langt anlegg ved siden av får
   * alle korridorene sine hentet. Et anlegg et annet sted i prosjektet kan
   * ikke krysse, og det bygges ikke engang.
   */
  _andrePlanerNaer(traser, halv) {
    if (!traser.length) return [];
    const boks = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    const ta = (b, q) => {
      b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x); b.y0 = Math.min(b.y0, q.y); b.y1 = Math.max(b.y1, q.y);
    };
    for (const l of traser) for (const q of l.xy) ta(boks, q);
    const marg = halv + RorPlan.GRENSER.side[1];
    const ut = [];
    for (const a of this.P.anlegg) {
      if (a.type !== 'ror' || a.id === this.P.aktivt || !a.ror || !a.ror.plan || !a.ror.plan.traseer.length) continue;
      // en skisse har ingen høyder, og trenger ikke terrenget
      if (a.ror.plan.skisse) continue;
      const hans = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      for (const t of a.ror.plan.traseer) for (const p of t.punkter) ta(hans, Geo.tilUtm(p.lat, p.lon, this.sone));
      if (hans.x0 > boks.x1 + marg || boks.x0 > hans.x1 + marg || hans.y0 > boks.y1 + marg || boks.y0 > hans.y1 + marg) continue;
      const b = this.byggPlan(a);
      ut.push({ anlegg: a, linjer: b.linjer.concat(b.utenHoyde || []) });
    }
    return ut;
  },

  /**
   * Regnesonen for et røranlegg.
   *
   * Har prosjektet en veg eller en tomt, er det den som bestemmer – med sin
   * egen lengdegrad. Her ble rørenes brukt, og åpnet man et blandet prosjekt
   * med røret oppe og feil sone på røret, sto regnesonen igjen etter at
   * sonen var rettet.
   *
   * Er rørene alene, følger sonen dem. `_settSone` setter den bare én gang:
   * ble fila lest i feil sone, sto regnesonen igjen etter rettingen –
   * punktene ved Ydestad lest i sone 33 ligger på 13° Ø, og alt ble regnet
   * videre i sone 33, uten terreng langs et eneste rør.
   */
  _settRorsone(r) {
    for (const a of this.P.anlegg) {
      if (a.type === 'ror') continue;
      const p = (a.ip && a.ip[0]) || (a.tomt && a.tomt.punkter && a.tomt.punkter[0]);
      if (p) { this._settSone(p.lon); return; }
    }
    // et tegnet anlegg har ingen innmålte punkt – det første tracepunktet bestemmer
    const forste = r.plan && r.plan.traseer[0] ? r.plan.traseer[0].punkter[0] : null;
    const lon = forste ? forste.lon : r.punkter[0] ? Ror.tilLatLon(r.punkter[0], r.sone)[1] : NaN;
    if (Number.isFinite(lon)) { this.sone = Geo.sone(lon); this._soneSatt = true; }
  },

  /**
   * Bygger rørene, laster terrenget langs dem og regner profilene.
   *
   * Egen vei inn, som `beregnTomt`: vegberegningen henger på en senterlinje
   * som ikke finnes her. Linjene lagres ikke – de regnes av punktene, kodene
   * og rettingene hver gang, så de aldri kan komme i utakt med dataene.
   */
  async beregnRor() {
    if (!this.erRor()) return null;
    /* Hver beregning får et nummer, før noe annet. En retting mens terrenget
       lastes starter en ny før den forrige er ferdig, og kom den eldste
       tilbake sist, skrev den sine linjer over de nye – rettingen forsvant
       fra skjermen. */
    const runde = this._rorRunde = (this._rorRunde || 0) + 1;
    const r = this.P.ror;
    const vis = () => {
      Kart.tegn();
      if (typeof RorUI !== 'undefined') RorUI.vis();
      if (typeof Rorprofil !== 'undefined') Rorprofil.tegn();
      if (typeof Ror3d !== 'undefined' && Ror3d.aktiv) Ror3d.tegn();
      this.visNokkeltal();
      this.visProsjektmasser();
    };
    if (!r || (!r.punkter.length && !(r.plan && r.plan.traseer.length))) { this.resultat = null; vis(); return null; }
    this._settRorsone(r);
    let bygg = this.byggRor();
    /* EN RØRSKISSE har ingen høyder og ingen grøft – det er hele poenget med
       den. Ingen terreng hentes og ingenting regnes: streken er resultatet.
       `linjer` er tom med vilje, så alt som regner med høyder (profiler,
       grøft, stikning) ikke finner noe; streken står i `skisse`. */
    if (r.plan && r.plan.skisse) {
      this.resultat = { type: 'ror', bygg, linjer: [], skisse: bygg.utenHoyde, profiler: new Map(), sone: this.sone,
        bakkefaktor: this.bakkefaktor(), merknader: [], groft: null, plan: true, kummer: [], kontroll: [], avvik: null };
      this.merkResultat();
      vis();
      return this.resultat;
    }
    if (!this.terreng || this.terreng.sone !== this.sone || this.terreng.res !== 1) {
      this.terreng = new Terreng(this.sone, 1);
      /* Nøkkelen sier hva som er lastet inn i det GAMLE terrenget. Sto den
         igjen, kunne et sonebytte fram og tilbake – angre, gjør om – gi et
         tomt terreng med en nøkkel som sa at alt var lastet: hvert rør fikk
         «terrengdata mangler» og ukjent overdekning. */
      this._terrengnokkel = '';
    }
    /* Halvbredden er 3D-konteksten: terrenget rundt rørene i modellen skal
       finnes uten en ny nedlasting når man slår på 3D. */
    const halv = Math.max(10, (typeof Ror3d !== 'undefined' && Ror3d.kontekst) || 40);
    /* Rørene uten høyder er med i korridoren: et tegnet anlegg har ingen
       høyder før terrenget er hentet, og uten dem ville ingenting blitt hentet.
       Nøkkelen for et tegnet anlegg er traseene – linjene endrer seg med
       terrenget (mellompunktene), og da ville samme terreng blitt bedt om igjen. */
    const egne = bygg.linjer.concat(bygg.utenHoyde || []);
    // de andre tegnede anleggene i nærheten får terrenget sitt med – se _andrePlanerNaer
    const andre = r.plan ? this._andrePlanerNaer(egne, halv) : [];
    const traser = egne.concat(andre.flatMap(x => x.linjer));
    /* Kodene som er slått av, er med i nøkkelen: et rør som var skjult mens
       terrenget ble hentet, fikk ellers aldri korridoren sin når det ble slått
       på igjen – nøkkelen var den samme. */
    const tegnet = p => JSON.stringify(p.plan.traseer) + JSON.stringify(p.plan.ror.map(x => [x.id, x.side]))
      + JSON.stringify(Object.keys(p.koder).filter(k => p.koder[k].vis === false));
    const nokkel = 'ror#' + this.sone + '#' + halv + '#' + (r.plan
      ? tegnet(r) + andre.map(x => '#' + x.anlegg.id + tegnet(x.anlegg.ror)).join('')
      : bygg.linjer.map(l => l.id + ':' + l.punkter.length + ':' + l.lengde.toFixed(2)).join('|'));
    const anleggFoer = this.P.aktivt;
    if (nokkel !== this._terrengnokkel && traser.length) {
      await this.medHenteboks('Henter terrengdata fra Kartverket',
        fram => this.terreng.lastKorridorer(traser.map(l => Ror.korridor(l.xy)), halv, fram));
      /* Samme vakt som i `oppdater()`: byttet man anlegg mens nedlastingen
         gikk, hører ikke dette svaret hjemme noe sted. Det gjør det heller
         ikke når en nyere beregning er startet, eller når anlegget er byttet
         ut under samme id: angres en import i et nytt prosjekt, står den tomme
         vegen der igjen med rørenes id. */
      if (this.P.aktivt !== anleggFoer || runde !== this._rorRunde || this.P.ror !== r) return null;
      this._terrengnokkel = nokkel;
      if (this.terreng.mangler.size) {
        this.status(`⚠ Fikk ikke ${this.terreng.mangler.size} terrengfliser – deler av rørene mangler terreng`);
      }
    }
    /* KARTVERKETS TERRENG, IKKE PROSJEKTTERRENGET.
       `prosjektterreng()` svarer med en ferdig veg eller tomt der den finnes.
       Overdekningen skal måles mot marka slik den er skannet – det er det
       brukeren valgte, og en veg som bare er tegnet, ligger ikke over røret. */
    const terrengZ = (x, y) => this.terreng.z(x, y);
    // høydene til et tegnet anlegg kommer fra terrenget – nå som det er hentet, bygges det på nytt
    if (r.plan) bygg = this.byggRor();
    const profiler = new Map();
    for (const l of bygg.linjer) {
      const k = r.koder[l.kode] || Ror.tolkKode(l.kode);
      profiler.set(l.id, Ror.profil(l, terrengZ, k.dim));
    }
    /* GRØFTA – av de samme linjene, i regnesonen. Regnes bare på nytt når noe
       den bygger på er endret: punktene (id, høyde og plass), kodene,
       grøftemalen, justeringene, sonderingene, terrenget, faktorene eller
       bakkefaktoren.
       TERRENGET ER DET SOM FAKTISK ER LASTET, ikke det som ble bedt om:
       `_terrengnokkel` sier hvilket belte som ble bestilt, og var det hull i
       første omgang, fikk en senere nedlasting som fylte dem samme nøkkel.
       Grøfta beholdt hullene og merknaden mens profilene viste terrenget. */
    const fm = this.fjellmodellIUtm();
    const bakkefaktor = this.bakkefaktor();
    const lastet = this.terreng ? [this.terreng.fliser.size, this.terreng.mangler.size] : null;
    const kummer = (bygg.kummer || []).map(k => ({ id: k.id, x: k.x, y: k.y, bunnlop: k.bunnlop, diameter: k.diameter, eier: k.ror }));
    const groftNokkel = JSON.stringify([bygg.linjer.map(l => [l.id, l.punkter.map(p => [p.id, p.z]), l.xy]), r.koder,
      this.P.mal.groft, r.groft, fm.punkter, fm.rekkevidde, this._terrengnokkel, lastet, this.sone, this.P.faktorer,
      // bare kummene i planmalen: knappen og toleransene for avviket skal ikke regne grøfta på nytt
      bakkefaktor, kummer, r.plan ? this.P.mal.plan.kum : null]);
    /* «REGN GRØFT» AV: bare ledningsnettet. Grøfta regnes ikke i det hele
       tatt – alt som leser `resultat.groft`, tåler at den mangler, slik det
       gjør for en rørskisse. */
    if (r.utenGroft) {
      this._groftResultat = null;
      this._groftNokkel = null;
    } else if (groftNokkel !== this._groftNokkel || !this._groftResultat) {
      this._groftResultat = Groft.beregn({
        linjer: bygg.linjer, koder: r.koder, mal: this.P.mal.groft, justering: r.groft,
        terrengZ, fjellSondert: (x, y) => fm.sondert(x, y), faktorer: this.P.faktorer, bakkefaktor,
        kummer, kumArbeidsrom: r.plan ? this.P.mal.plan.kum.arbeidsrom : undefined
      });
      this._groftNokkel = groftNokkel;
    }
    /* AVVIKET MOT INNMÅLT – bare når knappen er på. Det leser planen og de
       innmålte rørene og endrer ingen av dem. */
    const av = r.plan && this.P.mal.plan.avvik;
    // de innmålte bygges én gang – til avviket og til kryssingskontrollen under
    const innmalte = r.plan ? this._innmalteRor() : [];
    const avvik = av && av.vis ? RorAvvik.sammenlign({ plan: bygg.linjer, planKoder: r.koder,
      innmalt: innmalte, toleranse: av, bakkefaktor }) : null;
    this.resultat = {
      type: 'ror', bygg, linjer: bygg.linjer, profiler, sone: this.sone,
      bakkefaktor,
      /* Et tegnet anlegg har kontrollene i stedet for importens merknader –
         enslige punkt og rettinger finnes ikke der. */
      merknader: r.plan
        ? bygg.merknader.concat(RorPlan.kontroller({ bygg, koder: r.koder, mal: this.P.mal.plan, terrengZ,
          andre: this._andreRor(new Map(innmalte.map(x => [x.anlegg, x.linjer]))) }),
        RorPlan.fjell(this._groftResultat, bygg), avvik ? avvik.merknader : [])
        : Ror.merknader(bygg, profiler, this.P.mal.maksAvstand),
      groft: this._groftResultat,
      plan: !!r.plan, kummer: bygg.kummer || [], kontroll: bygg.kontroll || [], avvik
    };
    this.merkResultat();
    vis();
    return this.resultat;
  },

  /** Nivået med sluk-punktet gjort om til UTM. */
  tomtenivaaIUtm(t) {
    const n = Object.assign({}, t.nivaa);
    if (n.punkt && n.punkt.lat != null) {
      const u = Geo.tilUtm(n.punkt.lat, n.punkt.lon, this.sone);
      n.punkt = { x: u.x, y: u.y };
    }
    return n;
  },

  /**
   * Massebalansen for en tomt.
   *
   * Samme regnestykke og samme faktorer som vegen - det er egenskaper ved
   * massen, ikke ved geometrien. Sprengstein er sprengstein.
   */
  tomtebalanse(s) {
    const f = this.P.faktorer;
    const fjellFast = s.skjaeringFjell;
    const losFast = s.skjaeringLosmasse;
    const fyllingBehov = s.fylling;
    /* Bare bærelaget og forsterkningslaget kan bygges av egen sprengstein.
       Slitelag, avretting og frostsikring har krav til kornkurve og renhet som
       en tilfeldig salve ikke oppfyller - de kjøpes uansett. */
    const kanByggesSelv = s.baerelag + s.forsterkningslag;
    const maaKjopes = s.slitelag + s.avrettingslag + s.frostsikring;
    const overbygningBehov = kanByggesSelv + maaKjopes;

    const fraFjell = fjellFast * f.fjellIFylling;
    const brukbarLos = losFast * f.brukbarLosmasse * f.losmasseIFylling;
    const tilgjengelig = fraFjell + brukbarLos;

    /* Løsmassen brukes først i fyllingen, sa gar det som er igjen av fjell til
       bærelaget - samme rekkefølge som vegen. Her kjøpte tomta HELE
       overbygningen inn, ogsa nar den hadde sprengstein til overs: samme masse
       ble kjørt bort som overskudd og kjøpt tilbake som bærelag. Vegen har gjort
       det riktig hele tiden, og to moduser som priser samme masse ulikt er en
       feil uansett hvilken av dem som har rett. */
    const fyllFraLos = Math.min(brukbarLos, fyllingBehov);
    const fyllFraFjell = Math.min(fraFjell, fyllingBehov - fyllFraLos);
    const fjellIgjen = fraFjell - fyllFraFjell;
    const baerelagFraFjell = Math.min(fjellIgjen, kanByggesSelv);

    const manglerFylling = Math.max(0, fyllingBehov - fyllFraLos - fyllFraFjell);
    const manglerBaerelag = Math.max(0, kanByggesSelv - baerelagFraFjell);
    return {
      fjellFast, losFast, fyllingBehov, overbygningBehov, kanByggesSelv, maaKjopes,
      fjellSprengtLos: fjellFast * f.sprengningsfaktor,
      fraFjell, brukbarLos, tilgjengelig,
      balanse: tilgjengelig - fyllingBehov,
      fyllFraLos, fyllFraFjell, baerelagFraFjell,
      manglerFylling, manglerBaerelag,
      overskuddFjell: Math.max(0, fjellIgjen - baerelagFraFjell),
      overskuddLos: Math.max(0, brukbarLos - fyllFraLos),
      /* Matjord og rensk gar til deponi sammen med den løsmassen som ikke er
         god nok a fylle med. Merk at rensken na er TRUKKET UT av
         skjaeringLosmasse i regnemotoren - før la den bade der og her, og de
         samme kubikkene ble talt to ganger. */
      tilDeponi: s.matjord + s.rensk + losFast * (1 - f.brukbarLosmasse),
      manglerTotalt: manglerFylling + manglerBaerelag + maaKjopes
    };
  },

  /** Nøkkeltallene for tomta, slik de vises mens man tegner. */
  tomtetall() {
    if (!this.erTomt()) return null;
    const t = this.P.tomt;
    const p = this.tomtIUtm(t);
    if (p.length < 3) return { hjorner: t.punkter.length, areal: 0, omkrets: 0, merknader: [] };
    /* Bakkefaktoren er en lengdefaktor. Et areal skalerer med kvadratet av den
       - to lengder ganges sammen. Bruker man den rett pa arealet, blir feilen
       dobbelt sa stor som den skulle vaert, og den er stille: 850 m² mot
       850,3 m² ser like rimelig ut. */
    const bf = this.bakkefaktor();
    return {
      hjorner: t.punkter.length,
      areal: Tomt.areal(p) * bf * bf,
      omkrets: Tomt.omkrets(p) * bf,
      kanter: Tomt.kanter(p).length,
      merknader: Tomt.sjekkTomt(t, p)
    };
  },
  grunnEndret() { Kart.tegn(); this.visSonderinger(); this.planlegg(60); },
  profilEndret(underDrag) {
    this.vprofil = new Vertikalprofil(this.vipForLinja());
    Lengdeprofil.tegn();
    if (!underDrag) this.planlegg(30);
  },

  /* ---------------- retting ---------------- */

  /**
   * Høydene som ligger naer et brudd profilen kan rette.
   *
   * Brukes nar alt er last: da er det disse som ma slippes løs for at
   * rettingen skal ha noe a arbeide med, og resten kan bli staende.
   */
  hoyderVedBrudd(marg = 60) {
    if (!this.resultat) return [];
    /* HELE STREKKET, ikke bare den verste profilen.
       Merknadene er slått sammen for lesbarhet, og en gruppert merknad har bare
       ÉN stasjon – den verste. Leste opplåsingen bare den, krympet vinduet fra
       81 profiler til ett punkt, og «lås opp høyder ved brudd» fikk ingenting å
       arbeide med på nøyaktig den vegen som trengte det mest. */
    const steder = [];
    for (const m of this.resultat.merknader) {
      if (this.BRUDDTYPER[m.type] !== 'profil') continue;
      if (Array.isArray(m.stasjoner) && m.stasjoner.length) steder.push(...m.stasjoner);
      else if (isFinite(m.s)) steder.push(m.s);
    }
    if (!steder.length) return [];
    // bak linjeslutt flyttes ingenting – der er det ingen grunn til å låse opp
    return this.P.vip.filter(v => this.paaLinja(v) && steder.some(s => Math.abs(v.s - s) <= marg));
  },

  /**
   * Bruddtypene, og hva som skal til for a fa dem bort.
   *
   * «profil» betyr at rettingen kan løse det ved a flytte høyder eller sette
   * K. «linje» betyr at det ma gjøres noe med linjen i planet, og det er
   * ikke rettingen sin jobb - den flytter ikke veien brukeren har tegnet.
   * «annet» er ting som verken profil eller linje kan gjøre noe med.
   */
  BRUDDTYPER: {
    stigning: 'profil', fylling: 'profil', skjaering: 'profil',
    utslag: 'profil', vertikalkurve: 'profil', geometri: 'profil',
    kurvatur: 'linje', linje: 'linje',
    /* «avvik» er opplysninger, ikke brudd: den bygde kurven ble mindre enn den
       du ba om. Det er lovlig så lenge den er over minstekravet, og det står
       her for at man skal vite at vegen ikke er helt den som ble tegnet. */
    avvik: 'annet',
    /* «utskifting» er ogsa en opplysning: fjellet ligger dypere enn grensen for
       masseutskifting, sa noe løsmasse blir liggende igjen under vegkroppen. Det
       er ikke noe rettingen kan gjøre noe med - a flytte høyder endrer ikke hvor
       fjellet ligger - og star her for a si det, ikke for a bli jaget. */
    utskifting: 'annet',
    data: 'annet', inngang: 'annet', avkortet: 'annet'
  },

  /**
   * Teller brudd pa kravene, sa man ser hva en retting faktisk gjorde.
   *
   * Tallene tas fra merknadene i beregningen, ikke fra et eget overslag her.
   * Med to steder som malte hver sin sak kunne rettingen melde «0 brudd»
   * mens rapporten ved siden av viste tjue - og da er ingen av dem til a
   * stole pa. Nar dette sier null, er merknadslisten tom.
   */
  /**
   * Hvorfor rettingen ikke kom lenger – med tall, ikke med gjetninger.
   *
   * Brukeren fikk «Prøv å slakke et krav, låse opp flere høyder, eller endre
   * linjen i planet»: tre forslag og null opplysninger. På en veg med 81
   * merknader som alle sier det samme, er det ikke til å komme videre på.
   *
   * Her står tallene som faktisk avgjør: hvor mye linja måtte flyttet seg,
   * hvor det stoppet, og hva grensen måtte vært for at linja slik den ligger
   * skulle holdt. Det siste er det viktigste: er største fylling 23,2 m mot en
   * grense på 4, er ikke dette en profil som kan rettes – det er en grense som
   * ikke passer til terrenget, eller en linje som må legges om i planet.
   */
  hvorforIkke() {
    const res = this.resultat, mal = this.P.mal;
    if (!res || !res.profiler) return 'Prøv å slakke et krav eller endre linjen i planet.';
    let maksF = 0, maksS = 0, sF = 0, sS = 0;
    for (const p of res.profiler) {
      if (p.maksFylling > maksF) { maksF = p.maksFylling; sF = p.s; }
      if (p.maksSkjaering > maksS) { maksS = p.maksSkjaering; sS = p.s; }
    }
    const t = (v, d = 1) => Rapport.tall(v, d);
    const deler = [];
    if (mal.maksFyllingshoyde > 0 && maksF > mal.maksFyllingshoyde) {
      deler.push(`Største fylling er ${t(maksF)} m ved prof ${t(sF, 0)} – grensen er `
        + `${t(mal.maksFyllingshoyde)} m`);
    }
    if (mal.maksSkjaeringsdybde > 0 && maksS > mal.maksSkjaeringsdybde) {
      deler.push(`største skjæring ${t(maksS)} m ved prof ${t(sS, 0)} mot grensen `
        + `${t(mal.maksSkjaeringsdybde)} m`);
    }
    if (!deler.length) return 'Prøv å slakke et krav, låse opp flere høyder, eller endre linjen i planet.';
    let ut = deler.join(', ') + '. ';
    const sp = this._sperret;
    if (sp && sp.antall) {
      ut += `Linja ble holdt igjen ${t(sp.verst)} m ved prof ${t(sp.s, 0)}`
        + (this.lasteHoyder().length ? ' av stigningskravet eller en låst høyde' : ' av stigningskravet')
        + '. ';
    }
    /* Det ene tallet som alltid er sant: hva grensen måtte vært. Er avstanden
       til den mange ganger grensen, er det ikke profilen som er problemet. */
    const krevd = Math.max(maksF, 0);
    if (mal.maksFyllingshoyde > 0 && krevd > mal.maksFyllingshoyde * 2) {
      ut += `Terrenget her tåler ikke ${t(mal.maksFyllingshoyde)} m: linja slik den ligger `
        + `trenger ${t(krevd)} m. Legg om linja i planet, eller sett grensen deretter.`;
    } else {
      ut += 'Slakk et krav, lås opp flere høyder, eller legg om linja i planet.';
    }
    return ut;
  },

  tellBrudd(res) {
    const r = res || this.resultat;
    if (!r || !Array.isArray(r.merknader)) return null;
    const ut = { profil: 0, linje: 0, annet: 0, totalt: 0, per: {} };
    for (const m of r.merknader) {
      /* EN GRUPPERT MERKNAD TELLER DET DEN DEKKER.
         Her sto en regex som leste antallet ut av merknadens EGEN TEKST –
         `/^(\d+) (vertikalkurver|profiler) til/` – og la til én. To feil i én
         linje: alternativet «profiler til» finnes ikke i noen tekst, og +1
         telte oppsummeringslinjen som et brudd i tillegg til de den oppsummerte.
         Verre: så snart merknadene ble slått sammen, ville 81 brudd kollapset
         til 1, og rettingen ville sluttet å prioritere nettopp den vegen som
         trengte det mest. Nå står tallet i et felt. */
      const flere = /^(\d+) vertikalkurver til/.exec(m.tekst || '');
      const antall = m.antall || (flere ? parseInt(flere[1], 10) : 1);
      const gruppe = this.BRUDDTYPER[m.type] || 'annet';
      ut[gruppe] += antall;
      ut.per[m.type] = (ut.per[m.type] || 0) + antall;
    }
    ut.totalt = ut.profil + ut.linje;      // «annet» er ikke noe rettingen kan løse
    return ut;
  },

  /**
   * Retter opp et prosjekt som bryter kravene, og leter samtidig etter den
   * billigste løsningen.
   *
   * "Foreslå profil" lager en helt ny linje fra terrenget. Pa et prosjekt som
   * alt er tegnet ferdig er det for grovt - der vil man beholde linjen, fa
   * bort bruddene, og sa fa ned sprengningen og fyllingen sa langt det gar.
   *
   * Rettingen kommer først. Optimaliseringen leter lokalt, og fra en profil
   * som bryter kravene med 8 % ville den brukt kreftene pa a klatre ut av
   * bruddene i stedet for a finne noe billigere.
   */
  /* Hva et nytt brudd må kjøpe av fjell for at det skal være verdt det. Samme
     tall som BRUDDPRIS lenger nede, og det er ikke tilfeldig: et brudd skal
     veie like mye enten sveipet eller portvakten vurderer det. */
  BRUDDPRIS_SPRENG: 150,

  /**
   * En pause som også passer på at jobben fortsatt gjelder.
   *
   * «Rett opp» og optimaliseringen er lange rutiner med `await pause()` mellom
   * hvert steg, så skjermen får tegne seg. `P.vip`, `P.ip` og `P.mal` er
   * AKSESSORER til det aktive anlegget – de peker et annet sted i det øyeblikket
   * man bytter. Byttet man i et av de mellomrommene, skrev rutinen resten av
   * arbeidet sitt inn i det NYE anlegget.
   *
   * Målt: en veg med 21 høydepunkter ble rettet opp mens brukeren la til en
   * tomt. Tomta sto etterpå med vegens 21 høydepunkter i sin egen `vip` – og
   * de ble lagret i prosjektfila. En tomt bruker ikke `vip`, så ingenting så
   * galt ut; dataene lå der bare og ventet på å bli lest av noe.
   *
   * Rutinene skriver den lokalt over den globale `pause`, og da er hvert
   * eneste eksisterende `await pause()` blitt et sjekkpunkt uten at en linje
   * inne i logikken er rørt.
   */
  _jobbpause() {
    const id = this.P.aktivt;
    const app = this;
    return async function () {
      await pause();
      if (app.P.aktivt !== id) throw AVBRUTT;
    };
  },

  /**
   * Taket og gulvet senterlinja må holde seg mellom, REGNET AV SNITTENE.
   *
   * DETTE ER GRUNNEN TIL AT «RETT OPP» IKKE KLARTE Å FJERNE BRUDDENE.
   * Rettingen håndhevet `v.z - terreng(v.s)` – høyden over terrenget PÅ
   * SENTERLINJA, og bare i knekkpunktene, som standard hver 40. meter.
   * Merknaden måler noe helt annet: `pr.maksFylling`, den største loddrette
   * avstanden mellom jordarbeidsflaten og terrenget HVOR SOM HELST i
   * tverrsnittet, ut til søkebredden, på hvert eneste beregningsprofil.
   * På en tverrfallende li er de to tallene ikke i nærheten av hverandre:
   * senterlinja kan ligge i dagen mens ytterkanten av en fem meter bred veg
   * står tjue meter over bakken. Knappen jaget altså ett tall til det var
   * innenfor, mens listen talte et annet – og svarte «fant ingen bedre
   * profil, 81 brudd står som før».
   *
   * Rettelsen er å måle det man faktisk håndhever. Senker man vegen én
   * meter, synker HELE jordarbeidsflaten én meter, og største fylling
   * synker like mye – til første orden eksakt. Overskuddet er derfor
   * nøyaktig så mange meter linja må ned:
   *     tak(s) = dagens kote − (målt fylling − grensen)
   * og speilvendt for skjæring.
   *
   * Hvert profil hører til det NÆRMESTE knekkpunktet, og knekkpunktet får
   * det verste kravet blant sine. Uten det ville et brudd midt mellom to
   * knekkpunkt ikke hatt noen å be om å flytte seg.
   */
  grenserFraSnitt(res, liste) {
    const mal = this.P.mal;
    if (!res || !res.profiler || !res.profiler.length) return null;
    const tak = new Map(), gulv = new Map();
    /* Nærmeste knekkpunkt PÅ LINJA – den låste kopien av punktet bak slutten
       tar ikke profilene ved slutten med seg, så de ble aldri rettet. */
    const paa = liste.filter(v => this.paaLinja(v));
    const naermeste = s => {
      let best = paa[0], bd = Infinity;
      for (const v of paa) {
        const d = Math.abs(v.s - s);
        if (d < bd) { bd = d; best = v; }
      }
      return best;
    };
    /* OVERSKUDDET ER EN AVSTAND, IKKE EN KOTE.
       Første forsøk regnet taket som `profilens kote − overskudd`. Men
       profilen ligger et stykke fra knekkpunktet, og med ti prosent stigning
       og tjue meter imellom er de to kotene to meter fra hverandre – taket
       ble altså gitt til feil høyde. Overskuddet i METER er derimot det
       samme uansett hvor man står: skal fyllingen ned 7,6 m, skal
       knekkpunktet ned 7,6 m fra SIN egen kote. */
    let n = 0;
    const ned = new Map(), opp = new Map();
    for (const pr of res.profiler) {
      const v = naermeste(pr.s);
      if (!v || v.laast) continue;
      if (mal.maksFyllingshoyde > 0 && pr.maksFylling > mal.maksFyllingshoyde) {
        const d = pr.maksFylling - mal.maksFyllingshoyde;
        if (d > (ned.get(v.s) || 0)) ned.set(v.s, d);
        n++;
      }
      if (mal.maksSkjaeringsdybde > 0 && pr.maksSkjaering > mal.maksSkjaeringsdybde) {
        const d = pr.maksSkjaering - mal.maksSkjaeringsdybde;
        if (d > (opp.get(v.s) || 0)) opp.set(v.s, d);
        n++;
      }
    }
    for (const v of liste) {
      if (!Number.isFinite(v.z)) continue;
      if (ned.has(v.s)) tak.set(v.s, v.z - ned.get(v.s));
      if (opp.has(v.s)) gulv.set(v.s, v.z + opp.get(v.s));
    }
    if (!n) return null;
    return {
      takVed: s => (tak.has(s) ? tak.get(s) : Infinity),
      gulvVed: s => (gulv.has(s) ? gulv.get(s) : -Infinity)
    };
  },

  async rettOpp(modus) {
    try {
      return await this._rettOpp(modus);
    } catch (e) {
      if (e !== AVBRUTT) throw e;
      this.status('Rettingen ble avbrutt – du byttet anlegg mens den pågikk');
      this.framdrift(false);
      this._planretting = null;
      return null;
    }
  },

  async _rettOpp(modus) {
    const pause = this._jobbpause();
    /* VAKTEN FØR MERKET. Her ble angremerket tatt først, og en knapp som ikke
       hadde noe å gjøre, la likevel en post i angrelista – et trykk på Angre
       som ikke angret noe. */
    if (!this.vprofil || this.P.vip.length < 2 || !this.terrengProfil || !this.resultat) {
      this.status('Ingen profil å rette ennå.');
      return;
    }
    this.merk(modus === 'inngrep' ? 'minst inngrep'
      : modus === 'sprengning' ? 'unngå sprengning' : 'rett opp');
    /* PLANET RYDDES FØRST – VEGEN SKAL VÆRE LOVLIG, IKKE BLI DET NÅR NOEN
       HUSKER Å TRYKKE PÅ EN KNAPP.
       Bare det som IKKE flytter vegen gjøres her: radier som ber om mer plass
       enn strekket har, settes til det som faktisk får plass. Målt flytter
       linjen seg under en centimeter. Alt som virkelig flytter den – å fjerne
       et knekkpunkt – ligger i «Gjør lovlig» og spør fortsatt først. */
    this.sikreLovligPlan();
    /* Er alt last, er det ingenting a flytte - og da gjorde knappen ingenting,
       med én linje i statuslinjen som er lett a overse. Er det brudd a rette,
       er det bedre a tilby seg a lase opp nøyaktig de høydene som star i
       veien, og la resten sta. Høyder bak linjeslutt flyttes ikke av
       rettingen (se `flyttbar`), så det er de på linja som teller. */
    const paaLinja = this.P.vip.filter(v => this.paaLinja(v));
    if (paaLinja.length && paaLinja.every(v => v.laast)) {
      const brudd = this.tellBrudd();
      if (!brudd || brudd.profil === 0) {
        this.status('Alle høyder er låst, og det er ingen brudd å rette.');
        this.slippMerke();          // planryddingen kan ha endret noe; ellers ingen tom angrepost
        return;
      }
      const rammet = this.hoyderVedBrudd();
      if (!rammet.length) {
        this.status(`Alle høyder er låst. ${brudd.profil} brudd står igjen – `
          + 'lås opp noen høyder for at profilen skal kunne rettes.');
        this.slippMerke();
        return;
      }
      const ja = await this.bekreft(
        `Alle høyder er låst, så det er ingenting å flytte. Vil du at ${rammet.length} `
        + `høyde${rammet.length === 1 ? '' : 'r'} ved bruddene låses opp, så de kan rettes? `
        + 'De andre blir stående.', 'Lås opp og rett');
      if (!ja) { this.status('Rettingen ble avbrutt – høydene står som de var'); this.slippMerke(); return; }
      this.merk('lås opp høyder ved brudd');
      for (const v of rammet) v.laast = false;
      this.visHoydetabell();
    }

    const bruddFor = this.tellBrudd();
    /* Bade profilen og linjen slik de sto, sa knappen kan legge dem tilbake om
       den ikke fant noe bedre.

       Linjen ma vaere med: er `sideforskyvning` satt, flytter optimaliseringen
       ogsa senterlinjen sidelengs. Uten den i bildet la knappen tilbake
       høydene, men beholdt en linje som var flyttet - en helt annen veg enn
       den man startet med, og med darligere tall enn begge. Malt pa en ekte
       trase: statuslinjen sa «beholdt profilen», mens merknadene gikk fra 63
       til 73. */
    const vipFor = this.P.vip.map(v => Object.assign({}, v));
    const ipFor = this.P.ip.map(p => Object.assign({}, p));
    const volumFor = {
      fjell: this.resultat.sum.skjaeringFjell,
      skjaering: this.resultat.sum.skjaering,
      fylling: this.resultat.sum.fylling,
      rensk: this.resultat.sum.rensk,
      // det som ma kjøres inn eller bort er ogsa masse man betaler for
      maaInn: this.resultat.balanse.manglerTotalt,
      tilDeponi: this.resultat.balanse.tilDeponi
    };

    this.framdrift(true, modus === 'inngrep' ? 'Legger veien tettest mulig på terrenget…'
      : modus === 'sprengning' ? 'Leter etter en veg som slipper sprengning…' : 'Retter profilen…', 0.15);
    // de låste høydene vertikalrettingen ikke kom forbi – hver én gang, over alle rundene
    const laasteIVeien = new Set();
    try {
      await pause();
      const mal = this.P.mal;
      // `let`: optimaliseringen kan flytte linja sidelengs og hente nytt terreng – se sluttrettingen
      let terrengVed = lagTerrengoppslag(this.terrengProfil.s, this.terrengProfil.z);

      const rettEnGang = () => {
        /* Profilen slik beregningen ser den, og bare det som er på linja
           flyttes – se `vipIArbeid`. Objektene er de samme som i P.vip. */
        const arbeid = this.vipIArbeid();
        /* Målt snitt om det finnes, terrenghøyde om det ikke gjør det. */
        const maalt = this.grenserFraSnitt(sisteGrove || this.resultat, arbeid);
        rettProfil(arbeid, Object.assign({
          maksStigningFor: (sA, sB, g, gFor, gEtter) => this.tillattStigning(sA, sB, g, gFor, gEtter),
          // et mellomrom kortere enn profilavstanden ser ikke kontrollen – det skiller ikke to bratte strekk
          naboGjennom: this.P.profilAvstand || 5,
          maksOverTerreng: mal.maksFyllingshoyde > 0 ? mal.maksFyllingshoyde : null,
          maksUnderTerreng: mal.maksSkjaeringsdybde > 0 ? mal.maksSkjaeringsdybde : null,
          terrengVed
        }, maalt || {}));
        if (arbeid.sperret && arbeid.sperret.antall) this._sperret = arbeid.sperret;
        /* Vertikalgeometrien ma rettes for seg. rettProfil flytter høyder,
           men rører aldri K - og et knekkpunkt med K=0 far ingen kurve i det
           hele tatt. Uten dette sto alle vertikalkurvebruddene igjen etter
           en retting som ellers tok bort alt annet. */
        const v = rettVertikalgeometri(arbeid, {
          minVertikalLavbrekk: mal.minVertikalLavbrekk,
          minVertikalHoybrekk: mal.minVertikalHoybrekk
        });
        for (const s of (v.lasteSteder || [])) laasteIVeien.add(s);
      };

      /* De to rettingene drar i hver sin retning: a slake ut et vertikalbrudd
         flytter en høyde, og det kan bryte stigningskravet et hakk unna. Derfor
         gjentas de til det ikke er flere brudd igjen som lar seg løse - eller
         til det slutter a bli bedre. */
      /* Rettelykken trenger bare a vite om det ble faerre brudd, ikke det
         endelige regnestykket. Med full beregning hver runde tok knappen 11,8
         sekunder pa en veg med 172 profiler - atte runder a halvannet sekund -
         og det ser ut som om den har hengt seg. Den grove beregningen svarer
         pa det samme spørsmalet pa en brøkdel av tiden; den nøyaktige kjøres
         en gang, til slutt. */
      /* Det siste grove regnestykket, tatt vare på: det er DER de målte
         fyllings- og skjæringshøydene kommer fra som rettingen skal arbeide mot
         neste runde. Uten det ville taket vært regnet av tilstanden før første
         skritt, én gang, og alle åtte rundene ville jaget det samme utdaterte
         tallet. */
      let sisteGrove = null;
      const bruddRaskt = () => {
        try {
          const r = this.beregnRaskt(this.P.vip);
          sisteGrove = r;
          let n = 0;
          /* DEN RÅ LISTA, ikke den sammenslåtte. Merknadene er slått sammen
             for at et menneske skal kunne lese dem – nittini linjer ble fire.
             Målte rettelykken på den, ville den sett fire brudd der det står
             nittini, og gitt seg med det samme fordi tallet knapt beveget seg. */
          for (const m of (r.brudd || r.merknader)) if (this.BRUDDTYPER[m.type] === 'profil') n++;
          return n;
        } catch (e) { return Infinity; }
      };
      const frist = performance.now() + 25000;
      let forrige = Infinity;
      for (let runde = 0; runde < 8; runde++) {
        if (performance.now() > frist) break;
        rettEnGang();
        this.vprofil = new Vertikalprofil(this.vipForLinja());
        const na = bruddRaskt();
        this.framdrift(true, `Retter profilen… ${na} brudd igjen`, 0.15 + 0.35 * (runde + 1) / 8);
        if (na === 0) break;
        if (na >= forrige) break;                 // ikke lenger fremgang
        forrige = na;
        await pause();
      }
      this.beregn();
      /* Å KOMME OPP AV FJELLET ER ET NIVÅSPØRSMÅL, IKKE ET KNEKKPUNKTSPØRSMÅL.
         Optimaliseringen under er et lokalt søk: den flytter ett knekkpunkt om
         gangen og beholder det som ble billigere. Å heve HELE profilen fire
         meter er en samordnet bevegelse den aldri finner, fordi hvert enkelt
         skritt gjør fyllingen verre før noe blir bedre.
         Målt på en trasé med 2 384 m³ fjell: et sveip over høyden fant at fire
         meter opp tar fjellet til 113 m³, mens knappen uten sveipet leverte
         «profilen du hadde var allerede best».
         Sveipet er tolv grove beregninger – under et halvt sekund – og det
         gjøres bare når man har bedt om å slippe sprengning. */
      if (modus === 'sprengning') {
        this.framdrift(true, 'Prøver å legge vegen over fjellet…', 0.45);
        await pause();
        /* «Rett opp» flytter bare høyder på linja (se `flyttbar`) – også i dette
           sveipet. Her ble et punkt bak slutten løftet med resten. */
        const start = this.P.vip.map(v => Object.assign({}, v, { _flytt: this.flyttbar(v) }));
        const kostVed = d => {
          const liste = start.map(v => Object.assign({}, v, { z: v._flytt ? v.z + d : v.z }));
          try {
            const r = this.beregnRaskt(liste);
            const s = r.sum, b = r.balanse;
            let n = 0;
            for (const m of (r.brudd || r.merknader)) if (this.BRUDDTYPER[m.type] === 'profil') n++;
            // nøyaktig samme vekter som selve søket – se kostnad() i optimaliser
            return { k: s.skjaeringFjell * 60 + s.skjaeringLosmasse * 0.6
              + (b.manglerTotalt || 0) * 8
              + Math.abs(b.balanse) * 1.2 + s.rensk * 2 + s.fylling * 0.8, n, fjell: s.skjaeringFjell };
          } catch (e) { return { k: Infinity, n: Infinity, fjell: Infinity }; }
        };
        /* Er alle høyder låst, er det ingen profil å flytte – da er sveipet
           bortkastet arbeid og et løfte man ikke kan holde. */
        if (start.some(v => v._flytt)) {
          const naa = kostVed(0);
          let beste = 0, besteK = naa.k;
          for (let d = -6; d <= 10; d += 1) {
            if (d === 0) continue;
            const m = kostVed(d);
            /* Samme kurs som portvakten til slutt: et nytt brudd må kjøpe minst
               BRUDDPRIS kubikk fjell. Ellers ville sveipet levert et resultat
               portvakten uansett kaster, og knappen hadde brukt tiden sin på
               ingenting. */
            if (m.n > naa.n && (naa.fjell - m.fjell) / (m.n - naa.n) < this.BRUDDPRIS_SPRENG) continue;
            if (m.k < besteK) { besteK = m.k; beste = d; }
          }
          if (beste !== 0) {
            for (const v of this.P.vip) if (this.flyttbar(v)) v.z += beste;
            this.vprofil = new Vertikalprofil(this.vipForLinja());
            rettEnGang();                 // stigning og krav skal fortsatt holde
            this.vprofil = new Vertikalprofil(this.vipForLinja());
            this.beregn();
          }
        }
      }
      this.framdrift(true, 'Finjusterer for minst mulig masse…', 0.5);
      await pause();
      await this.iFramdriftVindu(0.5, 0.95, () => this.optimaliser(true, modus));

      /* Optimaliseringen leter etter billigere høyder, og kan i den jakten
         havne pa noe som bryter et krav igjen. Da rettes det en siste gang -
         reglene skal holde nar brukeren slipper knappen. */
      /* Det som følger er tre fulle beregninger pa rad, over et sekund hver pa
         en lang veg. Uten teksten sto det «flytter linjen sidelengs» i fire
         sekunder etter at flyttingen var ferdig - stolpen sto stille, og det
         sa ut som om den hadde satt seg fast. */
      this.framdrift(true, 'Kontrollerer at kravene holder…', 0.96);
      await pause();
      if (this.tellBrudd().profil > 0) {
        /* MED TERRENGET SOM LIGGER DER VEGEN LIGGER NÅ. Optimaliseringen kan
           ha flyttet linja sidelengs og hentet nytt terreng. Her ble
           terrengprofilen fra før flyttingen brukt, og grensene fra den siste
           grove beregningen FØR optimaliseringen – sluttrettingen flyttet
           høyder mot en bakke og et snitt som ikke lenger var der. */
        terrengVed = lagTerrengoppslag(this.terrengProfil.s, this.terrengProfil.z);
        sisteGrove = null;
        rettEnGang();
        this.vprofil = new Vertikalprofil(this.vipForLinja());
        this.beregn();
      }
      this.framdrift(true, 'Sammenligner med profilen du hadde…', 0.98);
      await pause();

      /* Knappen skal aldri levere noe darligere enn det den fikk.
         Rettingen tvinger profilen mot kravene, og optimaliseringen etterpa
         er et lokalt søk som ikke lover noe. La veien høyt og tørt uten et
         eneste brudd, kunne den ende med a bli dratt ned i fjellet:
         22 m³ sprengning ble til 432, med null brudd bade før og etter.

         Derfor sammenlignes svaret med utgangspunktet, i den rekkefølgen
         dette faktisk koster: først antall brudd, sa sprengning, sa det som
         ellers ma flyttes. Er utgangspunktet bedre, er utgangspunktet svaret. */
      /* Er svaret bedre enn det vi fikk?

         Alt males i én sum, sa det ikke finnes en vei rundt. Volumene males
         pa det som faktisk koster: sprengning er dyrest, deretter hver kubikk
         som ma kjøres inn eller bort. Fyllingsvolumet alene er ikke et mal -
         en veg pa tre meters fylling har null sprengning, men ti tusen kubikk
         som ma kjøres inn.

         Og et brudd har en pris. Ikke uendelig: her sto det at faerre brudd
         alltid vant, og da kunne knappen bruke 8 700 ekstra kubikk sprengning
         pa a fjerne 54 stigningsmerknader - malt pa en ekte trase. For en
         skogsbilveg er det feil handel; da er det bedre a beholde bruddene og
         heller slake ut en kurve. Prisen er satt sa et brudd svarer til
         omtrent hundre og femti kubikk masse: nok til at knappen retter der
         det er billig, og ikke der det er dyrt. */
      const BRUDDPRIS = 150;
      const etterAlt = this.tellBrudd();
      /* PORTVAKTEN MÅ MÅLE DET SAMME SOM KNAPPEN LETTE ETTER.
         Her sto ÉN vekt – fjell ganger tre – uansett hvilken knapp som ble
         trykt. «Unngå sprengning» kunne altså finne en profil helt uten fjell,
         og bli rullet tilbake av en portvakt som syntes den kostet for mye i
         løsmasse. Målt: fjellet sto på 8 586 m³ både før og etter, og
         statuslinja sa «fant ingen bedre profil» – knappen gjorde ingenting,
         hver eneste gang.
         Vektene er de samme som i selve søket, ellers leter man etter én ting
         og godkjenner en annen. */
      const vektFjell = modus === 'sprengning' ? 60 : 3;
      const vektLos = modus === 'sprengning' ? 0.6 : 1;
      const bedreFor = (() => {
        if (!bruddFor || !etterAlt) return false;
        /* HVA ET NYTT BRUDD MÅ KJØPE.
           Med fjellet vektet tjue ganger går regnestykket opp for nesten hva
           som helst, og målt på en ekte trasé kjøpte knappen 929 m³ mindre
           sprengning for 24 NYE stigningsbrudd – 39 kubikk per brudd. Det er
           ikke å unngå sprengning, det er å bli ulovlig.
           Et absolutt forbud mot nye brudd var like galt: målt på en annen
           trasé kunne 2 271 m³ fjell spares for 6 nye brudd – 379 kubikk per
           brudd – og da satt man igjen med en knapp som aldri gjorde noe på
           nøyaktig de vegene den var laget for.
           Regelen er derfor en KURS: et nytt brudd må kjøpe minst like mye fjell
           som et brudd er verdt ellers i programmet. Begge de målte tilfellene
           faller på riktig side av den. */
        if (modus === 'sprengning' && etterAlt.profil > bruddFor.profil) {
          const spart = volumFor.fjell - this.resultat.sum.skjaeringFjell;
          const nye = etterAlt.profil - bruddFor.profil;
          if (spart / nye < BRUDDPRIS) return true;
        }
        const s = this.resultat.sum, b = this.resultat.balanse;
        const na = s.skjaeringFjell * vektFjell + s.skjaeringLosmasse * vektLos
          + b.manglerTotalt * 1.5 + b.tilDeponi + etterAlt.profil * BRUDDPRIS;
        const før = volumFor.fjell * vektFjell + (volumFor.skjaering - volumFor.fjell) * vektLos
          + volumFor.maaInn * 1.5 + volumFor.tilDeponi + bruddFor.profil * BRUDDPRIS;
        /* Behold det man hadde hvis det nye ikke er minst en prosent bedre.
           Uten denne terskelen drev tallene av garde nar man trykket flere
           ganger - optimaliseringen er et lokalt søk som alltid finner en litt
           annen vei, og sprengningen gikk fra 520 til 543 bare av et trykk til. */
        return na > før * 0.99 - 1;
      })();
      if (bedreFor) {
        this.P.vip = vipFor.map(v => Object.assign({}, v));
        this.P.ip = ipFor.map(p => Object.assign({}, p));
        this.flyttingsliste = [];
        this._ipForFlytting = null;
        this.framdrift(true, 'Legger tilbake profilen du hadde…', 0.99);
        await pause();
        this.byggLinje();
        this.vprofil = new Vertikalprofil(this.vipForLinja());
        this.beregn();
        this.framdrift(false);
        /* Rullebakken legger tilbake høydene, men IKKE planryddingen: den
           gjorde vegen lovlig, og det er ikke noe å angre. Derfor må den òg
           nevnes her – ellers ser det ut som knappen ikke gjorde noe. */
        /* SI HVA SOM STÅR I VEIEN, IKKE BARE AT NOE GJØR DET.
           «Prøv å slakke et krav, låse opp flere høyder, eller endre linjen»
           er tre gjetninger og null opplysninger – og med åttien merknader som
           alle sier det samme, er det ikke til å komme videre på.
           Nå står tallet: hvor mange meter linja måtte ned eller opp for å nå
           kravet, og hvor. Klarte rettingen ikke å flytte den så langt, er det
           stigningskravet eller en låst høyde som holder igjen, og da er det
           DET som må gi etter – ikke enda et forsøk på den samme knappen. */
        this.status(this.forran(bruddFor.profil > 0
          ? `Fant ingen bedre profil – ${bruddFor.profil} brudd står som før. `
            + this.hvorforIkke()
          : 'Profilen du hadde var allerede best – den er beholdt som den var.'));
        return;
      }
    } catch (e) {
      this.status('Rettingen feilet: ' + e.message);
      return;
    } finally {
      this.framdrift(false);
    }

    const bruddEtter = this.tellBrudd();
    const igjen = bruddEtter ? bruddEtter.totalt : 0;
    const s = this.resultat.sum;
    const tall = v => Math.round(Math.abs(v)).toLocaleString('nb-NO');
    const endring = (fra, til) => (fra - til > 0 ? '−' : '+') + tall(fra - til);

    const deler = [];
    const planord = this.planmerknad();
    this._planretting = null;
    if (planord) deler.push(planord);
    if (bruddFor.totalt > igjen && igjen > 0) deler.push(`rettet ${bruddFor.totalt - igjen} brudd`);
    /* Ble det FLERE, skal det stå. Her sto bare «N brudd står igjen», og det
       ble lest som om de var der fra før – målt gikk 11 av 30 trykk fra
       færre til flere brudd uten at noe sa det. */
    else if (igjen > bruddFor.totalt) deler.push(`${igjen - bruddFor.totalt} nye brudd – det var ${bruddFor.totalt} før`);
    /* Rettingen kan sette ned en K brukeren har satt, for at naboen skal få
       plass til kurven sin. Det flytter ingen høyde, men det er en endring av
       noe brukeren valgte – og den ble ikke nevnt. */
    const senketK = this.P.vip.filter(v => {
      const f = vipFor.find(x => Math.abs(x.s - v.s) < 1e-6);
      return f && v.k < f.k - 1e-9;
    }).length;
    if (senketK) deler.push(`satte ned K i ${senketK} knekkpunkt så naboene fikk plass til kurven`);
    if (modus === 'inngrep') {
      const flyttetFor = volumFor.skjaering + volumFor.fylling;
      const flyttetNa = s.skjaering + s.fylling;
      if (Math.abs(flyttetFor - flyttetNa) > 5) deler.push(`flyttet masse ${endring(flyttetFor, flyttetNa)} m³`);
      if (Math.abs(volumFor.rensk - s.rensk) > 5) deler.push(`fotavtrykk ${endring(volumFor.rensk, s.rensk)} m³`);
    } else {
      if (Math.abs(volumFor.fjell - s.skjaeringFjell) > 5) deler.push(`sprengning ${endring(volumFor.fjell, s.skjaeringFjell)} m³`);
      if (Math.abs(volumFor.fylling - s.fylling) > 5) deler.push(`fylling ${endring(volumFor.fylling, s.fylling)} m³`);
      /* Masse som ma kjøres inn er ogsa penger. Uten den i meldingen sa det ut
         som en darlig handel a bytte 500 m³ sprengning mot 9 500 m³ mindre
         innkjørt fylling - som er en svaert god handel. */
      const b = this.resultat.balanse;
      if (Math.abs(volumFor.maaInn - b.manglerTotalt) > 5) {
        deler.push(`må kjøres inn ${endring(volumFor.maaInn, b.manglerTotalt)} m³`);
      }
    }
    /* Star det noe igjen, skal det sta nøyaktig hva og hvorfor rettingen ikke
       kunne ta det. «3 brudd står igjen» uten mer er ubrukelig - da vet man
       ikke om man skal endre linjen, lase opp en høyde eller slakke et krav. */
    if (bruddEtter && bruddEtter.profil > 0) {
      const verste = Object.entries(bruddEtter.per)
        .filter(([t]) => this.BRUDDTYPER[t] === 'profil')
        .sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} ${t}`).join(', ');
      deler.push(`${bruddEtter.profil} brudd står igjen (${verste})`
        + (laasteIVeien.size ? ` – ${laasteIVeien.size} av dem sitter fast i låste høyder` : ''));

      /* Star det stigningsbrudd igjen, er det ett av tre som binder: laste
         høyder, kravet i en kurve, eller terrenget selv. Uten a si hvilket
         star brukeren igjen med «det virket ikke». */
      const stign = this.resultat.merknader.filter(m => m.type === 'stigning');
      if (stign.length) {
        const laasteNaer = this.P.vip.filter(v => v.laast
          && stign.some(m => Math.abs(v.s - m.s) <= 60)).length;
        const iKurve = stign.filter(m => /radius/.test(m.tekst)).length;
        if (laasteNaer) {
          deler.push(`${laasteNaer} låste høyder ligger ved stigningsbruddene – `
            + 'lås dem opp, så kan profilen flyttes der');
        } else if (iKurve > stign.length / 2) {
          deler.push('det er kurvene som setter grensen – en slakkere radius '
            + 'tillater brattere veg (se merknadene for hvilken)');
        } else {
          deler.push('terrenget er for bratt for veiklassen på disse strekkene – '
            + 'her må linjen legges om i planet, eller veiklassen endres');
        }
      }
    }
    if (bruddEtter && bruddEtter.linje > 0) {
      const hva = Object.entries(bruddEtter.per)
        .filter(([t]) => this.BRUDDTYPER[t] === 'linje')
        .map(([t, n]) => `${n} ${t}`).join(', ');
      deler.push(`${hva} må løses i planet – rettingen flytter ikke linjen du har tegnet`);
    }
    if (bruddEtter && bruddEtter.per.data) {
      deler.push(`${bruddEtter.per.data} profiler mangler terrengdata`);
    }
    const tittel = modus === 'inngrep' ? 'Minst inngrep'
      : modus === 'sprengning' ? 'Unngå sprengning' : 'Rettet opp';
    const alt = bruddFor.totalt > 0 && igjen === 0 ? `alle ${bruddFor.totalt} brudd er borte` : null;
    if (alt) deler.unshift(alt);
    this.status(deler.length ? tittel + ': ' + deler.join(' · ') : 'Fant ingenting å rette.');
    this._planretting = null;
  },

  /**
   * Én setning om hva planryddingen gjorde, til å sette foran en oppsummering.
   *
   * Den MÅ stå. Programmet skriver om et tall brukeren selv har tastet inn –
   * radien i et knekkpunkt – og en stille endring av inndata er det verste et
   * beregningsprogram kan gjøre. At vegen ikke flytter seg, gjør endringen
   * ufarlig, ikke usynlig.
   */
  /** Setter planmerknaden foran en melding, og tømmer den så den ikke gjentas. */
  forran(tekst) {
    const m = this.planmerknad();
    this._planretting = null;
    return m ? m + '. ' + tekst : tekst;
  },

  planmerknad() {
    const r = this._planretting;
    if (!r || !r.endret) return '';
    const hva = [];
    if (r.loftet) hva.push(`${r.loftet} ${r.loftet === 1 ? 'radius' : 'radier'} løftet til minstekravet`);
    if (r.slakket) hva.push(`${r.slakket} ${r.slakket === 1 ? 'naboradius' : 'naboradier'} slakket`);
    return `${r.loest} for ${r.loest === 1 ? 'trang kurve' : 'trange kurver'} rettet – `
      + hva.join(' og ')
      + (r.avvik < 0.005 ? ' (vegen flyttet seg ikke)' : ` (vegen flyttet seg ${r.avvik.toFixed(2)} m)`);
  },

  /**
   * Hvor mange EKTE brudd har linjen i planet?
   *
   * SKILLET SOM MANGLET.
   * Her ble to helt ulike ting talt sammen: kurver under minstekravet, som er
   * et brudd på normalen, og advarselen «radien er for stor for strekket -
   * kurven er kortet inn», som ikke er det. Normaler for landbruksveier setter
   * en NEDRE grense for radius; ingen kilde krever at den bygde radien er lik
   * den tegnede. Programmet regner alt fra før på den bygde radien -
   * breddeutvidelse, maks stigning og massene leser alle `linje.radiusVed(s)`.
   * En kurve på 22 m på veiklasse K2, der kravet er 20, er en fullt lovlig
   * kurve. At man ba om 30 er et avvik fra tegningen, ikke et lovbrudd.
   *
   * Feilklassifiseringen var grunnen til at «Gjør lovlig» ga opp: på en
   * sikksakk ble sju innkortede kurver talt som sju brudd, og det eneste
   * verktøyet knappen hadde - å fjerne et knekkpunkt - flyttet linjen 30 m og
   * ble forkastet av avviksgrensen. Da sto den igjen uten et eneste lovlig
   * trekk, og meldte «fant ingen lovlig linje».
   *
   * En skarp knekk teller derimot: da er det ingen kurve i det hele tatt, og
   * radius null er under ethvert minstekrav.
   */
  ulovligeIPlanet(l, minR) {
    if (!minR) return 0;
    let n = 0;
    const talt = new Set();
    for (const k of (l.kurver || [])) {
      if (k.r < minR - 1e-6) { n++; talt.add(k.ip); }
    }
    /* SKARPE HJØRNER TELLER OGSÅ.
       Et innvendig knekkpunkt uten kurve gir ingen post i `kurver`, så en
       kontroll som bare ser på kurver ser det aldri – og radius null er under
       ethvert minstekrav. Her ble bare den ene varianten fanget: den der
       brukeren HADDE bedt om en kurve og den kollapset. Tegner man et hjørne
       med radius null, sto det ingen steder. */
    if (typeof l.skarpeHjorner === 'function') {
      for (const h of l.skarpeHjorner()) {
        if (Math.abs(h.avboy) * 180 / Math.PI < 1) continue;
        n++;
      }
    }
    return n;
  },

  /** Kurver som ble kortet inn: et avvik fra tegningen, ikke et brudd. */
  innkortede(l) {
    return (l.advarsler || []).filter(a => /kortet inn/.test(a.tekst || '')).length;
  },

  /**
   * Setter hver radius til den som faktisk får plass.
   *
   * Dette er den billigste rettingen som finnes, og den manglet helt. Når en
   * kurve blir «kortet inn», har linjeføringen ALLEREDE regnet ut hvilken
   * radius som får plass. Skriver man den tilbake inn i knekkpunktet, blir
   * vegen bit for bit den samme - målt største avvik langs linjen er under en
   * centimeter - men programmet slutter å be om noe det ikke kan levere, og
   * tabellen viser den radien som faktisk bygges.
   *
   * ALDRI UNDER MINSTEKRAVET. Får ikke minstekravet plass, er det et ekte
   * problem som må løses ved å fjerne eller flytte et knekkpunkt, og da lar vi
   * radien stå som den er så det problemet fortsatt er synlig.
   *
   * Nedskaleringen henger sammen: setter man én radius ned, får naboen mer
   * plass. Derfor kjøres det noen runder til det står stille.
   *
   * @returns {{liste, endret:number, avvik:number}} ny liste, hvor mange
   *   knekkpunkt som ble rettet, og hvor langt linjen flyttet seg
   */
  tilpassRadier(liste, minR) {
    let na = liste.map(p => Object.assign({}, p));
    for (let runde = 0; runde < 4; runde++) {
      const l = new Linjeforing(na);
      /* INDEKSEN MÅ KOMME FRA LINJEFØRINGEN, IKKE FRA `kurver[].ip`.
         Den peker inn i den sammenslåtte lista, ikke i den vi holder på med.
         Ligger to knekkpunkt oppå hverandre – ett dobbeltklikk i kartet holder
         – ville vi skrevet radien inn i feil punkt. */
      const oppnadd = l.oppnaddeRadier(na.length);
      let noe = false;
      for (let i = 0; i < na.length; i++) {
        const r = oppnadd[i];
        const bedt = na[i].r || 0;
        if (r == null || !(bedt > 0) || !(r > 0)) continue;
        if (r >= bedt - 1e-6) continue;                // fikk plass som bestilt
        if (minR && r < minR - 1e-6) continue;         // ekte brudd: la det stå synlig
        /* Litt margin ned. Nedskaleringen i linjeforing.js bruker 0,999 av
           strekket, og regner man den oppnådde radien rett tilbake, treffer
           flyttallet grensen på nytt og advarselen kommer igjen.
           IKKE avrund til en pen desimal: avrunding til 0,1 m flytter linjen
           knappe fem millimeter, og fem millimeter er fem mer enn null. */
        const ny = Math.max(minR || 0, r * 0.999);
        if (ny >= bedt - 1e-6) continue;
        na[i] = Object.assign({}, na[i], { r: ny });
        noe = true;
      }
      if (!noe) break;
    }
    let endret = 0;
    for (let i = 0; i < liste.length; i++) if (Math.abs((na[i].r || 0) - (liste[i].r || 0)) > 1e-6) endret++;
    return { liste: na, endret, avvik: endret ? this.linjeavvik(liste, na) : 0 };
  },

  /**
   * Løfter radier som er BEDT om under minstekravet, opp til kravet.
   *
   * Dette er den andre halvdelen av bildet. `slakkNaboradier` hjelper når
   * naboen spiser opp plassen; her er problemet enklere og vanligere: brukeren
   * har skrevet 12 m i et knekkpunkt på en veiklasse der kravet er 20, og det
   * er rikelig plass til 20. Da er 20 den minste endringen som gjør vegen
   * lovlig – og den flytter linjen under en meter.
   *
   * At linjen flytter seg i det hele tatt er grunnen til at det er en grense
   * her: går flyttingen over `maksFlytting`, er det ikke lenger en opprydding,
   * og da skal noen spørres først.
   */
  loftTilKrav(liste, minR, maksFlytting = 1) {
    if (!minR) return { liste, endret: 0, avvik: 0 };
    let na = liste.map(p => Object.assign({}, p));
    let endret = 0;
    for (let runde = 0; runde < 4; runde++) {
      const l = new Linjeforing(na);
      const opp = l.oppnaddeRadier(na.length);
      let noe = false;
      for (let i = 1; i < na.length - 1; i++) {
        if (opp[i] == null || opp[i] >= minR - 1e-6) continue;
        if ((na[i].r || 0) >= minR - 1e-6) continue;    // plassen mangler, ikke tallet
        const forsok = na.map((p, j) => j === i ? Object.assign({}, p, { r: minR }) : p);
        const lf = new Linjeforing(forsok);
        const o2 = lf.oppnaddeRadier(forsok.length);
        if (!(o2[i] > opp[i] + 1e-6)) continue;         // fikk ikke plass likevel
        if (this.linjeavvik(liste, forsok) > maksFlytting) continue;
        na = forsok; noe = true;
      }
      if (!noe) break;
    }
    for (let i = 0; i < liste.length; i++) if (Math.abs((na[i].r || 0) - (liste[i].r || 0)) > 1e-6) endret++;
    return { liste: na, endret, avvik: endret ? this.linjeavvik(liste, na) : 0 };
  },

  /**
   * Prøver å fjerne EKTE brudd ved å slakke naboradiene.
   *
   * En kurve havner under minstekravet fordi naboen spiser opp strekket mellom
   * dem. Setter man naboens radius ned, frigjøres tangentbudsjett, og kurven
   * som var for trang vokser over kravet. Målt: i 158 av 180 tilfeller med
   * ekte underradius holdt det å senke ÉN radius, og linjen flyttet seg under
   * ti centimeter.
   *
   * Dette er den eneste rettingen som både løser et ekte brudd og lar vegen
   * ligge. Alt annet – å fjerne et knekkpunkt, å flytte det – flytter vegen
   * brukeren har tegnet, og hører hjemme bak et spørsmål.
   */
  slakkNaboradier(liste, minR, maksFlytting = 0.5) {
    if (!minR) return { liste, endret: 0, avvik: 0 };
    let na = liste.map(p => Object.assign({}, p));
    let endret = 0;
    for (let runde = 0; runde < 6; runde++) {
      const l = new Linjeforing(na);
      const oppnadd = l.oppnaddeRadier(na.length);
      // det trangeste bruddet først – det er som regel det som binder
      let verst = -1, verstR = Infinity;
      for (let i = 0; i < na.length; i++) {
        const r = oppnadd[i];
        if (r == null || r >= minR - 1e-6) continue;
        if (r < verstR) { verstR = r; verst = i; }
      }
      if (verst < 0) break;
      let best = null;
      for (const nabo of [verst - 1, verst + 1]) {
        if (nabo < 1 || nabo > na.length - 2) continue;
        const start = na[nabo].r || 0;
        if (!(start > 0)) continue;
        for (const del of [0.75, 0.5, 0.35, 0.2]) {
          const forsok = na.map((p, j) => j === nabo ? Object.assign({}, p, { r: start * del }) : p);
          const lf = new Linjeforing(forsok);
          const opp = lf.oppnaddeRadier(forsok.length);
          // ble det trange punktet bedre, uten at naboen selv falt under kravet?
          if (!(opp[verst] > verstR + 1e-6)) continue;
          if (opp[nabo] != null && opp[nabo] < minR - 1e-6) continue;
          const flyttet = this.linjeavvik(liste, forsok);
          if (flyttet > maksFlytting) continue;
          if (!best || opp[verst] > best.oppnadd) best = { forsok, oppnadd: opp[verst] };
          if (opp[verst] >= minR) break;
        }
        if (best && best.oppnadd >= minR) break;
      }
      if (!best) break;
      na = best.forsok;
      endret++;
    }
    return { liste: na, endret, avvik: endret ? this.linjeavvik(liste, na) : 0 };
  },

  /**
   * Hvor langt flytter linjen seg mellom to knekkpunktlister?
   *
   * Males mot LINJEN, ikke mot knekkpunktene. Kurvene kutter hjørnene, så en
   * linje ligger alt titalls meter fra sine egne knekkpunkt i en hårnål -
   * males det mot punktene, ser selv den uforandrede linjen ut til å ha
   * flyttet seg ti meter.
   */
  linjeavvik(a, b, antall = 160) {
    const punkter = liste => {
      const l = new Linjeforing(liste);
      const ut = [];
      const steg = l.lengde / antall;
      for (let i = 0; i <= antall; i++) {
        const p = l.punktVed(Math.min(i * steg, l.lengde));
        ut.push(p.x, p.y);
      }
      return ut;
    };
    const A = punkter(a), B = punkter(b);
    let verst = 0;
    for (let i = 0; i < A.length; i += 2) {
      const px = A[i], py = A[i + 1];
      let naermest = Infinity;
      for (let j = 0; j + 3 < B.length; j += 2) {
        const ax = B[j], ay = B[j + 1], bx = B[j + 2], by = B[j + 3];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 1e-12 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = t < 0 ? 0 : (t > 1 ? 1 : t);
        const qx = ax + t * dx - px, qy = ay + t * dy - py;
        const d2 = qx * qx + qy * qy;
        if (d2 < naermest) naermest = d2;
      }
      if (naermest < Infinity) verst = Math.max(verst, Math.sqrt(naermest));
    }
    return verst;
  },

  /**
   * Rydder opp i planet uten å flytte vegen, og gjør det stille.
   *
   * Dette kalles fra hver operasjon som rører linjen eller profilen, fordi
   * vegen skal VÆRE lovlig - ikke bli det når noen husker å trykke på en
   * knapp. Det som gjøres her flytter ikke vegen målbart, og trenger derfor
   * ingen bekreftelse. Alt som faktisk flytter den ligger i `gjorLovlig`, og
   * spør fortsatt først.
   *
   * @returns {{endret:number, avvik:number, igjen:number}|null}
   */
  sikreLovligPlan() {
    if (!this.linje || !this.P.ip || this.P.ip.length < 3) return null;
    const minR = (this.P.mal || {}).minRadius || 0;
    /* RØR IKKE EN LINJE SOM ALLEREDE ER LOVLIG.
       Her lå det først en generell omskriving av alle radier til det som fikk
       plass. Den var teknisk ufarlig – vegen flyttet seg tre millimeter – men
       den skrev likevel om et tall brukeren selv hadde tastet inn, i en linje
       det ikke var noe galt med. Det man ba om, og det som ble bygd, er to
       forskjellige opplysninger, og begge har krav på å stå. Tabellen viser
       dem side om side i stedet. */
    const foerU = this.ulovligeIPlanet(this.linje, minR);
    /* IKKE nullstill notatet her. «Rett opp» kaller «Optimaliser» inne i seg,
       og det andre kallet finner ingenting å gjøre – ryddet det da notatet,
       forsvant meldingen om det første kallet før noen fikk lest den.
       Notatet tømmes der det blir brukt, i forran(). */
    if (!foerU) return { endret: 0, avvik: 0, igjen: 0 };

    /* To billige verktøy, i denne rekkefølgen: løft en radius som er bedt om
       under kravet, og slakk en nabo som spiser opp plassen. Begge lar vegen
       ligge omtrent der den ligger. Alt som virkelig flytter den – å fjerne et
       knekkpunkt – ligger i «Gjør lovlig» og spør fortsatt først. */
    const foer = this.ipTilUtm();
    const a = this.loftTilKrav(foer, minR);
    const b = this.slakkNaboradier(a.liste, minR);
    const endret = a.endret + b.endret;
    if (!endret) return { endret: 0, avvik: 0, igjen: foerU };
    this.P.ip = b.liste.map(p => {
      const g = Geo.fraUtm(p.x, p.y, this.sone);
      return { lat: g.lat, lon: g.lon, r: p.r };
    });
    this.byggLinje();
    const igjen = this.ulovligeIPlanet(this.linje, minR);
    const avvik = this.linjeavvik(foer, b.liste);
    this._planretting = { endret, avvik, loest: foerU - igjen, loftet: a.endret, slakket: b.endret };
    return { endret, avvik, igjen };
  },

  /**
   * Gjør linjen lovlig i planet, sa naer det tegnede som mulig.
   *
   * «Rett opp» flytter høyder. Men star knekkpunktene for tett, er det ikke
   * høydene som er problemet: da far ikke kurvene plass, og linjeføringen ma
   * korte dem inn - en radius pa 30 m kan ende pa fire. Og en firemetersving
   * tillater bare 12 % stigning etter normalen, uansett hvor mye man flytter
   * pa profilen. Malt pa en ekte trase med 40 knekkpunkt pa 850 m: fjorten
   * kurver innkortet, fem under minstekravet, minste radius 3,9 m.
   *
   * REKKEFØLGEN ER BILLIGST FØRST.
   *   1. Sett radiene til det som får plass. Vegen flytter seg ikke.
   *   2. Fjern knekkpunkt som står i veien. Vegen FLYTTER seg – og det spørs
   *      det om først.
   * Her sto bare steg 2, og derfor ga knappen opp i det vanligste tilfellet av
   * alle: en linje der alt som feilte var at den bestilte radien var for stor.
   *
   * @param {number} [maksAvvik] hvor langt linjen far flytte seg, i meter
   */
  async gjorLovlig(maksAvvik = 8) {
    if (!this.linje || this.P.ip.length < 3) {
      this.status('Tegn en senterlinje først.');
      return;
    }
    const mal = this.P.mal;
    const minR = mal.minRadius || 0;

    const ulovlige = (l) => this.ulovligeIPlanet(l, minR);
    /* Hvor langt flytter linjen seg?

       Males mot den opprinnelige LINJEN, ikke mot knekkpunktene. Kurvene
       kutter hjørnene, sa en linje ligger alt titalls meter fra sine egne
       knekkpunkt i en hairnal - males det mot punktene, ser selv den
       uforandrede linjen ut til a ha flyttet seg ti meter.

       Malingen ma vaere billig. Søket prøver hvert knekkpunkt i hver runde, og
       med `projiser` - som gar gjennom hele elementlisten for hvert punkt -
       tok en enkelt maling 34 ms. Ganger noen og tretti kandidater ganger noen
       og tretti runder ble det nesten et minutt, og knappen sto og malte.
       Her legges begge linjene ut som punktrekker en gang, og avstanden males
       punkt mot linjestykke. Samme svar, under et halvt millisekund. */
    const somPunkter = (l, antall = 120) => {
      const ut = [];
      const steg = l.lengde / antall;
      for (let i = 0; i <= antall; i++) {
        const p = l.punktVed(Math.min(i * steg, l.lengde));
        ut.push(p.x, p.y);
      }
      return ut;
    };
    let foerPunkter = null;
    const avvikFra = (l) => {
      if (!foerPunkter) foerPunkter = somPunkter(forLinje, 120);
      const b = somPunkter(l, 120);
      let verst = 0;
      for (let i = 0; i < foerPunkter.length; i += 2) {
        const px = foerPunkter[i], py = foerPunkter[i + 1];
        let naermest = Infinity;
        for (let j = 0; j + 3 < b.length; j += 2) {
          const ax = b[j], ay = b[j + 1], bx = b[j + 2], by = b[j + 3];
          const dx = bx - ax, dy = by - ay;
          const len2 = dx * dx + dy * dy;
          let t = len2 > 1e-12 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
          t = t < 0 ? 0 : (t > 1 ? 1 : t);
          const qx = ax + t * dx - px, qy = ay + t * dy - py;
          const d2 = qx * qx + qy * qy;
          if (d2 < naermest) naermest = d2;
        }
        if (naermest < Infinity) verst = Math.max(verst, Math.sqrt(naermest));
      }
      return verst;
    };

    /* STEG 1: SLAKK NABORADIENE.
       En kurve havner under minstekravet fordi naboen spiser opp strekket
       mellom dem. Å sette naboens radius ned frigjør plass, og den trange
       kurven vokser over kravet – uten at vegen flytter seg mer enn noen
       centimeter. Dette manglet helt: knappen kunne bare FJERNE knekkpunkt, og
       det flytter linjen titalls meter i en sikksakk, så avviksgrensen kastet
       hvert eneste forsøk og knappen ga opp uten å ha prøvd noe som virker. */
    const foerAlt = this.ipTilUtm();
    const innkortetFoer = this.innkortede(new Linjeforing(foerAlt));
    const loftet = this.loftTilKrav(foerAlt, minR, Math.min(1, maksAvvik));
    const slakket = this.slakkNaboradier(loftet.liste, minR, Math.min(1, maksAvvik));
    const tilpasset = {
      liste: slakket.liste,
      endret: loftet.endret + slakket.endret,
      avvik: (loftet.endret + slakket.endret) ? this.linjeavvik(foerAlt, slakket.liste) : 0,
      loftet: loftet.endret, slakket: slakket.endret
    };
    if (tilpasset.endret) {
      this.merk('slakk naboradier');
      this.P.ip = tilpasset.liste.map(p => {
        const g = Geo.fraUtm(p.x, p.y, this.sone);
        return { lat: g.lat, lon: g.lon, r: p.r };
      });
      this.byggLinje();
    }

    const opprinnelig = this.ipTilUtm();
    let na = opprinnelig.map(p => Object.assign({}, p));
    const forLinje = new Linjeforing(opprinnelig);
    const forUlovlige = ulovlige(forLinje);
    const tilpassetTekst = tilpasset.endret
      ? [tilpasset.loftet ? `${tilpasset.loftet} ${tilpasset.loftet === 1 ? 'radius' : 'radier'} løftet til minstekravet` : '',
         tilpasset.slakket ? `${tilpasset.slakket} ${tilpasset.slakket === 1 ? 'naboradius' : 'naboradier'} slakket` : '']
        .filter(Boolean).join(' og ')
        + ` (vegen flyttet seg ${tilpasset.avvik < 0.005 ? 'ikke' : tilpasset.avvik.toFixed(2) + ' m'})`
      : '';
    if (!forUlovlige) {
      if (tilpasset.endret) {
        await this.oppdater();
        this.status('Linjen er lovlig i planet: ' + tilpassetTekst
          + '. Bruk «Rett opp» for høydene.');
      } else {
        /* Kurver som ble kortet inn er IKKE et lovbrudd – normalen setter en
           nedre grense for radius, ingen krever at den bygde radien er lik den
           tegnede. Men det skal stå, for vegen er ikke den som ble tegnet. */
        this.status('Linjen er lovlig i planet'
          + (innkortetFoer
            ? ` – men ${innkortetFoer} ${innkortetFoer === 1 ? 'kurve' : 'kurver'} fikk ikke `
              + 'plass til radien du ba om, og ble bygd mindre. Se radiene i Linje-fanen'
            : '')
          + '. Bruk «Rett opp» for høydene.');
      }
      return;
    }

    this.framdrift(true, 'Finner nærmeste lovlige linje…', 0.1);
    let fjernet = 0, hevet = 0, verstAvvik = 0;
    try {
      await pause();
      /* Hva et forslag koster. Lovlighet er ikke nok: fjerner man knekkpunkt
         uten a se pa massene, flytter linjen seg inn i en annen li og
         sprengningen kan mangedobles - malt pa en ekte trase gikk den fra
         6 161 til 14 737 kubikk for a rette opp planet. Da er ikke veien
         bedre, bare lovlig. */
      const massekost = (liste) => {
        try {
          const r = this.beregnRaskt(this.P.vip, new Linjeforing(liste));
          const s = r.sum, b = r.balanse;
          return s.skjaeringFjell * 3 + s.skjaeringLosmasse
            + b.manglerTotalt * 1.5 + b.tilDeponi;
        } catch (e) { return Infinity; }
      };
      const ULOVLIGPRIS = 400;      // hva ett problem i planet er verdt i masse
      let besteTilstand = { liste: na, poeng: ulovlige(forLinje) * ULOVLIGPRIS + massekost(na), fjernet: 0 };
      let lovligste = null;   // den som kom lengst i a gjøre planet lovlig, uansett masse

      /* 1) Fjern knekkpunkt til kurvene far plass. Endepunktene star: de er
            der veien begynner og slutter. Massen males en gang per runde, pa
            det forslaget som ser best ut geometrisk - a male hvert forsøk
            ville kostet hundrevis av beregninger. */
      /* Hardt tidsbudsjett. Massemalingen er den dyre delen - den kaller hele
         beregningen - og pa en lang veg med mange knekkpunkt kan søket ellers
         bli staende. Bedre a levere det beste man fant pa tjue sekunder enn a
         la brukeren se pa en framdriftsboks. */
      const frist = performance.now() + 20000;
      let gikkTomtForTid = false;

      for (let runde = 0; runde < opprinnelig.length; runde++) {
        if (performance.now() > frist) { gikkTomtForTid = true; break; }
        const l = new Linjeforing(na);
        if (!ulovlige(l)) break;
        let beste = null;
        for (let i = 1; i < na.length - 1; i++) {
          const forsok = na.filter((_, j) => j !== i);
          if (forsok.length < 2) continue;
          const lf = new Linjeforing(forsok);
          if (lf.lengde <= 1) continue;
          const u = ulovlige(lf);
          const a = avvikFra(lf);
          if (a > maksAvvik) continue;
          // færrest ulovlige først, sa minst avvik fra det tegnede
          if (!beste || u < beste.u || (u === beste.u && a < beste.a)) beste = { i, u, a, forsok };
        }
        if (!beste) break;                       // ingenting mer a fjerne innenfor avviket
        na = beste.forsok;
        fjernet++;
        verstAvvik = beste.a;

        if (!lovligste || beste.u < lovligste.u) lovligste = { liste: na, u: beste.u, fjernet, avvik: beste.a };
        const poeng = beste.u * ULOVLIGPRIS + massekost(na);
        if (poeng < besteTilstand.poeng) besteTilstand = { liste: na, poeng, fjernet, avvik: beste.a };

        this.framdrift(true, 'Finner nærmeste lovlige linje…', 0.1 + 0.6 * runde / opprinnelig.length);
        if (runde % 2 === 0) await pause();
      }

      /* Behold den tilstanden som kom best ut samlet - ikke bare den siste.
         Greedy-søket kan gaa forbi det beste punktet og fortsette a fjerne. */
      na = besteTilstand.liste;
      fjernet = besteTilstand.fjernet;

      /* Kom den beste ut som «gjør ingenting», har vi likevel sett alternativer
         underveis. Da er svaret ikke «fant ingen lovlig linje» - det er at de
         lovlige koster mer masse enn de er verdt. Det er en avveining
         brukeren skal ta, ikke programmet. */
      if (fjernet === 0 && lovligste && lovligste.u < ulovlige(forLinje)) {
        const naKost = massekost(opprinnelig);
        const daKost = massekost(lovligste.liste);
        const ja = await this.bekreft(
          `Linjen kan bli lovligere ved å fjerne ${lovligste.fjernet} knekkpunkt: `
          + `${ulovlige(forLinje) - lovligste.u} av ${ulovlige(forLinje)} problemer i planet forsvinner, `
          + `og den flytter seg inntil ${lovligste.avvik.toFixed(1)} m. `
          + `Men det koster masse: regnestykket går fra ${Math.round(naKost).toLocaleString('nb-NO')} `
          + `til ${Math.round(daKost).toLocaleString('nb-NO')} i vektet volum. Vil du det likevel?`,
          'Gjør lovlig likevel');
        if (ja) { na = lovligste.liste; fjernet = lovligste.fjernet; verstAvvik = lovligste.avvik; }
        else {
          this.framdrift(false);
          this.status('Linjen står som du tegnet den. '
            + 'Færre knekkpunkt i svingene, eller lavere minsteradius i vegmalen, gir en billigere lovlig linje.');
          return;
        }
      }

      /* 2) Løft radiene opp mot kravet, og mot det som ble bedt om.
            Etter at punkt er fjernet er det ofte rom for mer.

            PORTEN VAR FOR TRANG. Her sto `ulovlige(lf) === 0`, altså: ta
            endringen bare hvis den gjør HELE linjen lovlig i ett jafs. Da kunne
            steget bare noensinne fikse det aller siste bruddet. En linje med
            tre kurver på 12 m mot et krav på 20 sto helt fast: å løfte én av
            dem til 20 lot de to andre stå, porten avviste, og alle tre ble
            liggende - enda fasiten var triviell og linjen ville flyttet seg
            26 cm. Nå tas et forsøk når det gjør linjen BEDRE og ikke flytter
            den for langt. */
      const ønsket = this.P.standardRadius || 30;
      let uNa = ulovlige(new Linjeforing(na));
      for (let i = 1; i < na.length - 1 && performance.now() < frist + 5000; i++) {
        const start = na[i].r;
        const kandidater = [ønsket, ønsket * 0.75, minR, ønsket * 0.5, Math.max(minR, 10)]
          .filter(r => r > start + 1e-9)
          .sort((a, b) => b - a);
        for (const r of kandidater) {
          const forsok = na.map((p, j) => j === i ? Object.assign({}, p, { r }) : p);
          const lf = new Linjeforing(forsok);
          const u = ulovlige(lf);
          if (u <= uNa && avvikFra(lf) <= maksAvvik) {
            // like bra teller bare når vi kommer nærmere det som ble bedt om
            if (u === uNa && !(r <= ønsket + 1e-9)) continue;
            na = forsok; uNa = u; hevet++; break;
          }
        }
      }

      /* 3) Og sett dem ned igjen der de fortsatt ber om mer enn det er plass
            til. Løftet over kan ha bestilt en radius som ikke får plass, og da
            står vi igjen med den samme innkortingen vi begynte med. */
      const ned = this.tilpassRadier(na, minR);
      if (ned.endret) na = ned.liste;

      const etterLinje = new Linjeforing(na);
      const etterUlovlige = ulovlige(etterLinje);
      verstAvvik = avvikFra(etterLinje);

      if (etterUlovlige >= forUlovlige) {
        this.framdrift(false);
        /* Si HVA som binder, ikke bare at det ikke gikk. Meldingen sto før som
           «fant ingen lovlig linje innenfor 8 m» også når programmet aldri
           hadde prøvd noe annet enn å fjerne punkt. */
        const trange = forLinje.kurver.filter(k => minR && k.r < minR - 1e-6)
          .map(k => k.ip + 1);
        /* Et skarpt hjørne er ikke «en kurve under minstekravet» – det er
           ingen kurve i det hele tatt, og rådet er et annet. */
        const skarpe = (typeof forLinje.skarpeHjorner === 'function'
          ? forLinje.skarpeHjorner().filter(h => Math.abs(h.avboy) * 180 / Math.PI >= 1)
          : []).map(h => h.kilde + 1);
        if (tilpasset.endret) await this.oppdater();
        const hva = [];
        if (trange.length) {
          hva.push(`${trange.length} ${trange.length === 1 ? 'kurve' : 'kurver'} under minstekravet på `
            + `${minR} m (knekkpunkt ${trange.slice(0, 6).join(', ')}${trange.length > 6 ? ' m.fl.' : ''})`);
        }
        if (skarpe.length) {
          hva.push(`${skarpe.length} ${skarpe.length === 1 ? 'skarpt hjørne uten kurve' : 'skarpe hjørner uten kurve'} `
            + `(knekkpunkt ${skarpe.slice(0, 6).join(', ')}${skarpe.length > 6 ? ' m.fl.' : ''}) – sett en radius `
            + 'der, eller flytt punktet');
        }
        this.status((tilpassetTekst ? tilpassetTekst + '. ' : '')
          + (hva.join(', ') || `${forUlovlige} problemer i planet`)
          + `. Det lar seg ikke rette uten å flytte linjen mer enn ${maksAvvik} m. `
          + 'Flytt eller fjern et av knekkpunktene i kartet, eller velg en veiklasse med lavere minsteradius.');
        return;
      }

      const ja = await this.bekreft(
        `Linjen kan gjøres lovlig ved å fjerne ${fjernet} knekkpunkt`
        + (hevet ? ` og sette opp radien i ${hevet}` : '')
        + `. Den flytter seg da inntil ${verstAvvik.toFixed(1)} m fra der du tegnet den, `
        + `og ${forUlovlige - etterUlovlige} av ${forUlovlige} problemer i planet forsvinner. `
        + 'Vil du det?', 'Gjør lovlig');
      if (!ja) { this.framdrift(false); this.status('Linjen står som du tegnet den'); return; }

      this.merk('gjør linjen lovlig');
      this.P.ip = na.map(p => {
        const g = Geo.fraUtm(p.x, p.y, this.sone);
        return { lat: g.lat, lon: g.lon, r: p.r };
      });
      this._terrengnokkel = '';
      this.byggLinje();
      await this.oppdater();
    } catch (e) {
      this.status('Klarte ikke gjøre linjen lovlig: ' + e.message);
      return;
    } finally {
      this.framdrift(false);
    }

    // og sa høydene, sa hele veien er lovlig og ikke bare planet
    await this.rettOpp();
    const igjen = this.tellBrudd();
    const gjort = [];
    if (tilpasset.endret) gjort.push(tilpassetTekst);
    if (fjernet) gjort.push(`${fjernet} knekkpunkt fjernet`);
    if (hevet) gjort.push(`radien satt opp i ${hevet}`);
    /* SI HVA SLAGS BRUDD SOM STÅR IGJEN.
       «146 brudd står igjen» rett etter at planet er gjort lovlig leses som at
       knappen ikke virket. Nesten alle er som regel høydebrudd, som er en helt
       annen sak – og den eneste som hører hjemme i denne meldingen er de som
       fortsatt ligger i planet. */
    const iPlanet = igjen ? igjen.linje : 0;
    const iProfilen = igjen ? igjen.profil : 0;
    this.status('Linjen er gjort lovlig: ' + (gjort.join(', ') || 'ingen endring')
      + `, inntil ${verstAvvik.toFixed(1)} m fra den tegnede. `
      + (iPlanet ? `${iPlanet} står igjen i planet. ` : 'Ingenting står igjen i planet. ')
      + (iProfilen ? `${iProfilen} høydebrudd igjen – de rettes med «Rett opp».` : ''));
  },

  /**
   * Hvor mye linjen svinger til sammen, i grader.
   *
   * En rett veg har null. Hver sving legger til graden sin, sa en linje som
   * gar fram og tilbake far et høyt tall selv om hver enkelt sving er liten.
   * Brukes til a hindre at sidelengs flytting kjøper noen kubikk masse for en
   * veg i sikksakk - den er dyrere a bygge og verre a kjøre.
   */
  samletAvboyning(linje) {
    let sum = 0;
    for (const k of ((linje || this.linje || {}).kurver || [])) sum += Math.abs(k.avbøy);
    return sum * 180 / Math.PI;
  },

  /* ---------------- optimalisering ---------------- */

  /**
   * Flytter hele profilen loddrett, saa mange meter man ber om.
   *
   * «Massebalanse» finner høyden der minst må kjøres inn og ut. Men noen
   * ganger vet man selv hva man vil ha - vegen skal en halvmeter opp, av
   * grunner programmet ikke kjenner - og da er det tallet som skal gjelde, ikke
   * et regnestykke.
   *
   * LÅSTE HØYDER BLIR LIGGENDE, som i «Massebalanse», «Foreslå profil» og
   * «Optimaliser». En låst høyde er som regel en tilknytning til noe som
   * allerede finnes; flyttet man den, ville vegen ikke lenger møtt det den
   * skal møte. Er ALLE låst, sies det fra - ellers ville knappen sett ut som
   * den virket mens ingenting skjedde. Høyder bak linjeslutt flyttes med:
   * det er hele profilen som flyttes.
   */
  flyttProfil(d) {
    if (!isFinite(d) || Math.abs(d) < 1e-9) {
      this.status('Sett hvor mange meter profilen skal flyttes først');
      return;
    }
    if (!this.P.vip || !this.P.vip.length) {
      this.status('Legg inn høyder først');
      return;
    }
    // hele profilen flyttes, men er bare punkt bak slutten ulåst, er det ingen veg å flytte
    if (!this.P.vip.some(v => this.flyttbar(v))) {
      this.status('Alle høyder på linja er låst – lås opp noen for å kunne flytte profilen');
      return;
    }
    this.merk(d > 0 ? 'hev profilen' : 'senk profilen');
    let flyttet = 0, laste = 0;
    for (const v of this.P.vip) {
      if (v.laast) { laste++; continue; }
      v.z += d;
      flyttet++;
    }
    this.profilEndret(false);
    this.visHoydetabell();
    const retning = d > 0 ? 'hevet' : 'senket';
    this.status(`${flyttet} høyder ${retning} ${Math.abs(d).toFixed(2)} m`
      + (laste ? ` – ${laste} låste ble liggende` : ''));
  },

  /**
   * Hvor mye som må kjøres – ut av anlegget og inn til det – med en profil.
   * Målet for «Massebalanse»: se `balanser`.
   */
  kjoringFor(b) {
    return { ut: b.utAvAnlegget, inn: b.manglerTotalt, sum: b.utAvAnlegget + b.manglerTotalt };
  },

  /**
   * «Massebalanse»: flytter de ulåste høydene loddrett dit minst må kjøres.
   *
   * MÅLET ER MINST MULIG KJØRING, UT OG INN. Her ble det søkt etter høyden der
   * fyllingen går opp med det som graves – uten bærelaget. Målt på demoen sto
   * 3 485 m³ bærelag igjen å kjøre inn der knappen sa «i balanse»; 0,5 m
   * lenger ned måtte ingenting kjøres inn. Bærelaget kan bare bygges av
   * sprengstein, så en balanse med det finnes ikke alltid – i ren løsmasse må
   * det kjøpes uansett. Det som alltid finnes, er høyden der minst må kjøres.
   * Søket går grovt over ±8 m og fint rundt det beste; er flere like gode,
   * vinner den som flytter profilen minst.
   */
  async balanser() {
    if (!this.terreng || !this.linje) return;
    /* Profilen flyttes som en helhet – også høyder bak linjeslutt, så
       stigningen inn mot slutten blir som før. Men er det bare de som er
       ulåste, flytter søket ingenting på linja. */
    if (!this.P.vip.some(v => this.flyttbar(v))) {
      this.status('Alle høyder på linja er låst – lås opp noen for å kunne balansere massene');
      return;
    }
    /* UTEN TERRENG ER DET INGENTING Å BALANSERE. Her ble balansen null for
       hver høyde, søket endte på −8 m, alle ulåste høyder ble flyttet åtte
       meter ned – og statuslinja sa «Massene er i balanse». */
    if (!this.terrengProfil || !this.terrengProfil.z.some(Number.isFinite)) {
      this.status('Fant ikke terreng langs linja – massebalansen kan ikke regnes. Ingen høyder er flyttet.');
      return;
    }
    this.merk('balanser massene');
    /* PLANET RYDDES FØRST – VEGEN SKAL VÆRE LOVLIG, IKKE BLI DET NÅR NOEN
       HUSKER Å TRYKKE PÅ EN KNAPP.
       Bare det som IKKE flytter vegen gjøres her: radier som ber om mer plass
       enn strekket har, settes til det som faktisk får plass. Målt flytter
       linjen seg under en centimeter. Alt som virkelig flytter den – å fjerne
       et knekkpunkt – ligger i «Gjør lovlig» og spør fortsatt først. */
    this.sikreLovligPlan();
    this.framdrift(true, 'Finner høyden der minst må kjøres…', 0.05);
    try {
      await pause();
      const grunn = this.P.vip.map(v => ({ s: v.s, z: v.z, k: v.k, laast: v.laast }));
      // Laste høyder blir liggende; bare de andre løftes eller senkes
      const flytt = (liste, d) => liste.map(v => ({ s: v.s, z: v.laast ? v.z : v.z + d, k: v.k }));
      const kjoring = d => this.kjoringFor(this.beregnRaskt(flytt(grunn, d)).balanse).sum;
      const bedre = (v, d, bv, bd) => v < bv - 1e-6 || (Math.abs(v - bv) <= 1e-6 && Math.abs(d) < Math.abs(bd));
      let beste = 0, bv = kjoring(0), lav = bv, hoy = bv;
      for (let i = 0, d = -8; d <= 8 + 1e-9; i++, d += 0.5) {
        const v = kjoring(d);
        lav = Math.min(lav, v); hoy = Math.max(hoy, v);
        if (bedre(v, d, bv, beste)) { bv = v; beste = d; }
        this.framdrift(true, 'Finner høyden der minst må kjøres…', 0.05 + 0.6 * i / 33);
        if (i % 6 === 0) await pause();
      }
      /* Flytter profilen ingenting, er det noe galt med grunnlaget – ikke
         noe å balansere. Da røres ikke høydene. */
      if (hoy - lav < 0.5) {
        this.status('Massene endrer seg ikke når profilen flyttes – sjekk at terrenget er lastet. Ingen høyder er flyttet.');
        this.slippMerke();
        return;
      }
      // fint rundt det beste: gyllent snitt på en halv meter til hver side, innenfor ±8 m
      const phi = (Math.sqrt(5) - 1) / 2;
      let a = Math.max(-8, beste - 0.5), b = Math.min(8, beste + 0.5);
      let c = b - phi * (b - a), e = a + phi * (b - a), fc = kjoring(c), fe = kjoring(e);
      for (let i = 0; i < 20; i++) {
        if (fc < fe) { b = e; e = c; fe = fc; c = b - phi * (b - a); fc = kjoring(c); }
        else { a = c; c = e; fc = fe; e = a + phi * (b - a); fe = kjoring(e); }
        this.framdrift(true, 'Finner høyden der minst må kjøres…', 0.65 + 0.35 * i / 20);
        if (i % 6 === 0) await pause();
      }
      const fin = (a + b) / 2, vf = kjoring(fin);
      const d = bedre(vf, fin, bv, beste) ? fin : beste;
      this.P.vip.forEach(v => { if (!v.laast) v.z += d; });
      this.beregn();
      const k = this.kjoringFor(this.resultat.balanse), m3 = v => Math.round(v).toLocaleString('nb-NO');
      const flyttet = `Profilen er flyttet ${d > 0 ? '+' : ''}${d.toFixed(2)} m`;
      /* «Massene er i balanse» kunne aldri stå: avtakingen gir alltid noe ut av
         anlegget. Det som kan sies, er at ingenting må kjøres inn. */
      this.status(this.forran((k.inn < 1
        ? `${flyttet} – ingenting må kjøres inn, ${m3(k.ut)} m³ må ut av anlegget.`
        : `${flyttet} – der må minst kjøres: ${m3(k.inn)} m³ inn og ${m3(k.ut)} m³ ut av anlegget.`)
          + (Math.abs(d) >= 8 - 1e-9 ? ' Det beste lå ved grensen på åtte meter.' : '')));
    } catch (e) {
      this.status('Massebalanseringen feilet: ' + e.message);
    } finally {
      this.framdrift(false);
    }
  },

  async optimaliser(stille, modus) {
    /* Kalles både fra knappen og fra `rettOpp`. Den ytre har alt sin vakt, men
       et kast må uansett ha et sted å lande når knappen er inngangen. */
    try {
      return await this._optimaliser(stille, modus);
    } catch (e) {
      if (e !== AVBRUTT) throw e;
      this.status('Optimaliseringen ble avbrutt – du byttet anlegg mens den pågikk');
      this.framdrift(false);
      return null;
    }
  },

  async _optimaliser(stille, modus) {
    const pause = this._jobbpause();
    if (!this.terreng || !this.linje) return;
    // vaktene før merket – en knapp uten noe å gjøre skal ikke legge en tom angrepost
    if (this.P.vip.length < 2) return;
    // høyder bak linjeslutt flyttes ikke – se `flyttbar`
    if (!this.P.vip.some(v => this.flyttbar(v))) {
      if (!stille) this.status('Alle høyder på linja er låst – lås opp noen for å kunne optimalisere');
      return;
    }
    // «Rett opp» kaller hit selv og har alt tatt sitt merke - ikke to for en handling
    if (!stille) this.merk(modus === 'inngrep' ? 'minst inngrep'
      : modus === 'sprengning' ? 'unngå sprengning' : 'optimaliser');
    /* PLANET RYDDES FØRST – VEGEN SKAL VÆRE LOVLIG, IKKE BLI DET NÅR NOEN
       HUSKER Å TRYKKE PÅ EN KNAPP.
       Bare det som IKKE flytter vegen gjøres her: radier som ber om mer plass
       enn strekket har, settes til det som faktisk får plass. Målt flytter
       linjen seg under en centimeter. Alt som virkelig flytter den – å fjerne
       et knekkpunkt – ligger i «Gjør lovlig» og spør fortsatt først. */
    this.sikreLovligPlan();
    /* Søket regner på et grovt rutenett. Det som kommer ut, kontrolleres på
       rapportens profiler før det godtas – se slutten. «Rett opp» har sin
       egen portvakt og kaller hit stille. */
    if (!stille) this.beregn();      // utgangspunktet regnes nå – resultatet kan være eldre enn profilen
    const forSok = stille ? null : {
      brudd: this.tellBrudd(),
      vip: this.P.vip.map(v => Object.assign({}, v)),
      ip: this.P.ip.map(p => Object.assign({}, p))
    };

    const V = this.P.vip;
    const maksTillatt = this.P.mal.stigningIKurve.reduce((a, r) => Math.max(a, r[1], r[2]), 0);

    const mal = this.P.mal;
    const inngrep = modus === 'inngrep';
    const sprengfri = modus === 'sprengning';
    // terrenget langs hver linje sidesøket prøver – én avlesning per kandidat
    const terrengKandidat = new WeakMap();
    const kostnad = (liste, linje) => {
      const r = this.beregnRaskt(liste, linje);
      const s = r.sum, b = r.balanse;
      const vpKost = new Vertikalprofil(vipTilLengde(liste, (linje || this.linje).lengde));

      /* To ulike malestokker, fordi de ikke er samme sak:

         BILLIGST tar hensyn til hva postene koster. Sprengning er dyrest, sa
         den godtar gjerne mer fylling for a slippe a sprenge.

         MINST INNGREP bryr seg ikke om hva noe koster - den teller alt som
         blir flyttet likt, og vekter fotavtrykket og avstanden til terrenget
         tungt. Da blir det ikke gravd eller fylt mer enn nødvendig, selv om
         regnestykket kunne blitt billigere av a gjøre mer. */
      /* UNNGÅ SPRENGNING er den tredje målestokken, og den er ikke «billigst»
         med en høyere vekt på fjell. Den er et annet spørsmål:
         «hva blir denne vegen hvis vi nekter å ta fram boreriggen?»

         Fjellet veier tjue ganger mer enn i det billigste regnestykket. Det er
         ikke en pris, det er en rangering: alt annet – å grave dypere i
         løsmasse, å fylle mer, å kjøre inn – skal velges før en kubikk fjell.
         Løsmassen veier samtidig MINDRE enn ellers (0,6 mot 1). Det er «grave
         vegen under» i tall: står valget mellom å legge seg over fjellet med
         fylling eller å grave seg ned gjennom løsmassen ved siden av, skal den
         grave.

         Ikke en absolutt regel. Et forbud mot å røre fjell gir ingen veg i det
         hele tatt i terreng der fjellet ligger i dagen – den ville enten
         klatret over med en umulig stigning eller bygget en fylling ingen
         skulle betalt for. Med en vekt lar den heller ti kubikk fjell stå igjen
         der alternativet er tusen kubikk innkjørt masse, og merknadene forteller
         hvor mye som ble igjen. */
      let k = inngrep
        ? (s.skjaering + s.fylling) * 1
        + s.rensk * 6
        + Math.abs(b.balanse) * 0.3
        : sprengfri
          ? s.skjaeringFjell * 60
          + s.skjaeringLosmasse * 0.6
          /* INNKJØRT MASSE MÅ KOSTE NOE. Uten dette leddet fant knappen gjerne
             en veg som slapp 3 462 m³ sprengning ved å kjøre inn 16 624 m³ –
             målt, og en handel ingen ville gjort: sprengningen er dyr, men
             fem ganger så mye innkjørt masse er dyrere. Vekten er satt så
             fjellet fortsatt bestemmer (60 mot 8), men slik at den heller
             graver seg ned gjennom løsmassen enn å bygge seg opp på kjøpt
             stein når begge deler er mulig. */
          + (b.manglerTotalt || 0) * 8
          + Math.abs(b.balanse) * 1.2
          + s.rensk * 2
          + s.fylling * 0.8
          : s.skjaeringFjell * 3
          + s.skjaeringLosmasse * 1
          + Math.abs(b.balanse) * 1.6
          + s.rensk * 2
          + s.fylling * 0.5;

      /* Følg terrenget. Dette er arealet mellom veglinjen og bakken i
         lengdeprofilen - jo mindre, jo tettere ligger veien pa terrenget.
         Volumleddene over drar i samme retning, men de kan gi like svar for
         en veg som ligger rolig oppa bakken og en som svinger over og under
         den. Dette leddet skiller dem, og det er den rolige man vil ha.
         TERRENGET LANGS KANDIDATEN. Her ble det lest langs linja slik den lå,
         også når sidesøket prøvde en linje flere meter unna – leddet sto da
         stille, og flyttingen ble avgjort uten det. Terrenget langs en ny
         linje leses én gang per kandidat, med fem meters steg. */
      const tp = linje && linje !== this.linje
        ? (terrengKandidat.get(linje) || terrengKandidat.set(linje, this.terrengLangs(linje, 5)).get(linje))
        : this.terrengProfil;
      if (tp) {
        // hvert femte punkt holder til a male et areal
        const hopp = Math.max(1, Math.round(5 / Math.max(0.5, tp.s[1] - tp.s[0])));
        let avvik = 0;
        for (let i = hopp; i < tp.s.length; i += hopp) {
          if (!isFinite(tp.z[i]) || !isFinite(tp.z[i - hopp])) continue;
          const dA = Math.abs(vpKost.hoyde(tp.s[i - hopp]) - tp.z[i - hopp]);
          const dB = Math.abs(vpKost.hoyde(tp.s[i]) - tp.z[i]);
          avvik += (dA + dB) / 2 * (tp.s[i] - tp.s[i - hopp]);
        }
        /* «Følg terrenget»-leddet veier lite når man unngår sprengning: det
           som teller er å komme UNDER fjellet, og den vegen ligger nødvendigvis
           lenger fra bakken enn en som følger den. Med full vekt her ville de to
           leddene dratt mot hverandre, og fjellet vunnet bare halvveis. */
        k += avvik * (inngrep ? 120 : sprengfri ? 10 : 30);
      }

      /* Kravene fra veiklassen og grensene for hva som lar seg bygge legges
         inn som svaert dyre brudd. Uten dette ville optimaliseringen valgt
         den løsningen som er billigst pa papiret - gjerne en 20 % bakke i en
         30-meterskurve, eller en fylling som stikker 40 m ut. */
      for (const m of (r.brudd || r.merknader)) {
        if (m.type === 'kurvatur') k += 200000;
        /* Vertikalkurvene hadde ingen straff. «Rett opp» retter dem, og sa
           kjører optimaliseringen etterpa og star fritt til a lage dem pa
           nytt - den merket dem ikke som noe a unnga. */
        if (m.type === 'vertikalkurve') k += 60000;
      }
      /* Bruddene telles per profil, men optimaliseringen regner med grovere
         profilavstand enn rapporten - femten meter mot fem. Da ser den bare en
         tredjedel sa mange brudd, og straffen ble tilsvarende for liten:
         malt pa en prøvevei sa rapporten 46 skjæringsbrudd der
         optimaliseringen sa 15.

         Løsningen er ikke a regne finere - det ville tredoblet arbeidet - men
         a male straffen per meter veg i stedet for per profil. Da veier et
         brudd like tungt uansett hvor tett profilene star, og
         volumleddene over er allerede uavhengige av oppløsningen.
         HVERT PROFIL VEIER DET STYKKET DET STÅR FOR – halvveis til naboen på
         hver side. Rutenettet er ikke jevnt lenger: det har et profil i hvert
         knekkpunkt også, og da var avstanden mellom de to første et tilfeldig
         tall. */
      const st = r.profiler.map(p => p.s);
      const vekt = st.map((s, i) => ((i + 1 < st.length ? st[i + 1] : s) - (i > 0 ? st[i - 1] : s)) / 2);
      /* Kravet males mot den effektive radien, slik det gjøres overalt
         ellers: normalen sier at stigningen skal flates ut ogsa pa
         innkjøringen til en knapp kurve. Med `pr.radius` siktet
         optimaliseringen mot en slakkere regel enn den rapporten handhever,
         og kunne lande pa en løsning som straks ble meldt som brudd.
         Det er samme regel som kontrollen – også unntaket for korte
         rettstrekk – og det er KANDIDATENS linje: med `this.linje` målte
         sidesøket kravet langs linja slik den lå før flyttingen. */
      const krav = stigningskrav(linje || this.linje, mal, vpKost, r.profiler.map(p => p.s));
      for (let ip = 0; ip < r.profiler.length; ip++) {
        const pr = r.profiler[ip];
        const perMeter = vekt[ip];
        const g = krav[ip].stigning;
        const tillatt = krav[ip].maks;
        if (Math.abs(g) > tillatt) k += (Math.abs(g) - tillatt) * 80000 * perMeter;

        if (mal.maksFyllingshoyde > 0 && pr.maksFylling > mal.maksFyllingshoyde) {
          k += (pr.maksFylling - mal.maksFyllingshoyde) * 600 * perMeter;
        }
        if (mal.maksSkjaeringsdybde > 0 && pr.maksSkjaering > mal.maksSkjaeringsdybde) {
          k += (pr.maksSkjaering - mal.maksSkjaeringsdybde) * 600 * perMeter;
        }
        if (mal.maksUtslag > 0) {
          // til den hele foten – se utslagFor
          const utslag = utslagFor(pr);
          if (utslag > mal.maksUtslag) k += (utslag - mal.maksUtslag) * 400 * perMeter;
        }
        if (pr.advarsel) k += 10000 * perMeter;   // skraningen fant ikke terrenget
      }
      return k;
    };

    this.framdrift(true, 'Optimaliserer lengdeprofilen…', 0);
    try {
    await pause();
    let best = V.map(v => ({ s: v.s, z: v.z, k: v.k, laast: v.laast }));
    let bestK = kostnad(best);
    let steg = 1.5;
    const runder = 4;
    /* Tidsbudsjett. Søket er proporsjonalt med antall knekkpunkt ganger antall
       runder, og pa en lang veg med tette høyder kan det bli langt. Bedre a
       levere det beste man fant enn a la brukeren se pa en framdriftsboks. */
    const oFrist = performance.now() + 30000;
    for (let runde = 0; runde < runder; runde++) {
      if (performance.now() > oFrist) break;
      for (let i = 0; i < best.length; i++) {
        if (!this.flyttbar(best[i])) continue;   // bestemt, eller bak linjeslutt
        for (const d of [steg, -steg]) {
          const forsok = best.map((v, j) => ({ s: v.s, z: v.z + (j === i ? d : 0), k: v.k, laast: v.laast }));
          const kk = kostnad(forsok);
          if (kk < bestK - 1e-6) { best = forsok; bestK = kk; }
        }
        // profilsøket eier første del av stolpen, sidelengs flytting resten
        this.framdrift(true, 'Optimaliserer lengdeprofilen…', 0.6 * (runde + i / best.length) / runder);
        if (i % 4 === 0) await pause();
      }
      steg /= 2;
    }
    /* Sidelengs flytting av linjen.
       Pa en sidebratt li ligger det ofte mye a spare pa a flytte veien noen
       meter inn i skraningen i stedet for a bygge en høy fylling ut. Hvert
       knekkpunkt prøves flyttet pa tvers, og linjen bygges pa nytt sa
       kurvene fortsatt blir riktige. */
    const maksSide = this.P.mal.sideforskyvning || 0;
    let flyttet = 0;
    if (maksSide > 0 && this.P.ip.length >= 2) {
      const start = this.ipTilUtm();
      let beste = start.map(p => Object.assign({}, p));
      let besteK = kostnad(best, new Linjeforing(beste))
        + this.samletAvboyning(new Linjeforing(beste)) * 40;
      let sideSteg = Math.min(maksSide, 1.5);

      for (let runde = 0; runde < 3; runde++) {
        if (performance.now() > oFrist + 15000) break;
        for (let i = 0; i < beste.length; i++) {
          for (const d of [sideSteg, -sideSteg]) {
            const forsok = beste.map(p => Object.assign({}, p));
            const flytta = this.flyttIpSidelengs(beste, i, d);
            // hold oss innenfor det brukeren har tillatt, malt fra der punktet la
            const samlet = Math.hypot(flytta.x - start[i].x, flytta.y - start[i].y);
            if (samlet > maksSide + 1e-6) continue;
            forsok[i] = flytta;
            const linje2 = new Linjeforing(forsok);
            if (linje2.lengde <= 1) continue;
            /* En veg som svinger fram og tilbake er ikke en bedre veg, selv om
               den treffer litt billigere terreng. Uten dette leddet kunne
               sidelengs flytting kjøpe noen kubikk for en linje i sikksakk -
               den er dyrere a bygge, verre a kjøre, og ikke det noen ba om.
               Malt som samlet avbøyning: en rett veg har null, og hver sving
               legger til graden sin. */
            const kk = kostnad(best, linje2) + this.samletAvboyning(linje2) * 40;
            if (kk < besteK - 1e-6) { beste = forsok; besteK = kk; }
          }
          this.framdrift(true, 'Prøver å flytte linjen sidelengs…', 0.6 + 0.4 * (runde + i / beste.length) / 3);
          if (i % 3 === 0) await pause();
        }
        sideSteg /= 2;
      }
      /* Senterlinjen flyttes for alvor - knekkpunktene i kartet far nye
         koordinater, sa linjen ligger fortsatt midt i veien. Den gamle
         plasseringen tas vare pa, slik at flyttingen kan angres. */
      const forrige = this.P.ip.map(p => ({ lat: p.lat, lon: p.lon, r: p.r }));
      this.flyttingsliste = [];
      for (let i = 0; i < beste.length; i++) {
        const d = Math.hypot(beste[i].x - start[i].x, beste[i].y - start[i].y);
        if (d > 0.01) {
          flyttet++;
          const g = Geo.fraUtm(beste[i].x, beste[i].y, this.sone);
          this.P.ip[i].lat = g.lat; this.P.ip[i].lon = g.lon;
          this.flyttingsliste.push({ nr: i + 1, meter: d });
        }
      }
      if (flyttet) this._ipForFlytting = forrige;
      this._terrengnokkel = '';       // korridoren ma lastes for den nye linjen
      this.byggLinje();
    }

    this.P.vip = best;
    if (flyttet) {
      await this.lastTerreng();
      this.hentTerrengProfil();
      Kart.tegn();
    }
    this.beregn();
    /* KONTROLL PÅ RAPPORTENS PROFILER. Søket så femten meter mellom
       profilene, og en fylling over grensen midt imellom kostet ingenting – i
       22 av 25 prøvde prosjekt lå et slikt brudd helt mellom søkets profiler.
       Gir resultatet flere brudd i rapporten enn det vi startet med, er det
       ikke bedre, og profilen man hadde blir stående. */
    const etterSok = forSok ? this.tellBrudd() : null;
    if (forSok && forSok.brudd && etterSok && etterSok.profil > forSok.brudd.profil) {
      const nye = etterSok.profil - forSok.brudd.profil;
      this.P.vip = forSok.vip;
      if (flyttet) {
        this.P.ip = forSok.ip;
        this.flyttingsliste = [];
        this._ipForFlytting = null;
        this._terrengnokkel = '';
        this.byggLinje();
        await this.lastTerreng();
        this.hentTerrengProfil();
        Kart.tegn();
      }
      this.vprofil = new Vertikalprofil(this.vipForLinja());
      this.beregn();
      this.slippMerke();
      this.status(`Optimaliseringen ga ${nye} brudd mer i rapporten enn du hadde – `
        + 'profilen du hadde er beholdt');
      return;
    }
    if (!stille && (flyttet || this.planmerknad())) {
      this.status(this.forran(flyttet
        ? `Optimalisert – ${flyttet} knekkpunkt flyttet sidelengs`
        : 'Optimaliseringen fant ingen bedre plassering av knekkpunktene'));
    }
    } catch (e) {
      if (!stille) this.status('Optimaliseringen feilet: ' + e.message);
      else throw e;
    } finally {
      this.framdrift(false);
    }
  },

  /** Setter senterlinjen tilbake dit den la før optimaliseringen flyttet den. */
  /**
   * Setter sidelengs flytting tilbake.
   *
   * Her sto det `this.P.ip = <bildet fra før flyttingen>`. Det byttet ut hele
   * punktlisten, sa alt du hadde gjort etterpa - lagt inn en sving, slettet et
   * punkt, endret en radius - forsvant med det samme. Og fordi handlingen ikke
   * gikk om historikken, kunne den ikke angres.
   *
   * Na settes bare de punktene tilbake som faktisk ble flyttet, og bare de som
   * fortsatt star der de sto. Har listen endret seg sa mye at punktene ikke
   * lar seg kjenne igjen, sies det ifra i stedet for a rydde vekk arbeid.
   */
  async angreFlytting() {
    if (!this._ipForFlytting) return;
    const før = this._ipForFlytting;

    if (this.P.ip.length !== før.length) {
      this.status('Linjen har fått eller mistet knekkpunkt siden flyttingen – '
        + 'sett dem tilbake for hånd, eller bruk Angre');
      return;
    }

    this.merk('angre sidelengs flytting');
    let satt = 0;
    for (const f of (this.flyttingsliste || [])) {
      const i = f.nr - 1;
      if (i < 0 || i >= this.P.ip.length || !før[i]) continue;
      this.P.ip[i].lat = før[i].lat;
      this.P.ip[i].lon = før[i].lon;
      satt++;
    }
    this._ipForFlytting = null;
    this.flyttingsliste = [];
    this._terrengnokkel = '';
    await this.oppdater();
    this.status(satt
      ? `${satt} knekkpunkt satt tilbake dit du tegnet dem`
      : 'Fant ingen flyttede punkt å sette tilbake');
  },

  /* ---------------- kontroll mot Kartverket ---------------- */

  async kontrollerHoyder() {
    const boks = document.getElementById('kontrollsvar');
    if (!this.linje || !this.terreng) { boks.textContent = 'Ingen linje å kontrollere.'; return; }
    boks.textContent = 'Spør Kartverket …';
    const punkter = [];
    const n = 40;
    for (let i = 0; i < n; i++) {
      const s = this.linje.lengde * (i + 0.5) / n;
      const t = (i % 7 - 3) * 4;
      const p = this.linje.punktMedAvvik(s, t);
      punkter.push([+p.x.toFixed(3), +p.y.toFixed(3)]);
    }
    try {
      const bolker = [];
      for (let i = 0; i < punkter.length; i += 40) bolker.push(punkter.slice(i, i + 40));
      const svar = [];
      for (const b of bolker) {
        const r = await fetch(`api/punkt?sr=${Geo.epsg(this.sone)}&punkter=${encodeURIComponent(JSON.stringify(b))}`);
        const d = await r.json();
        svar.push(...(d.punkter || []));
      }
      let maks = 0, sum = 0, m = 0, kilder = new Set();
      svar.forEach((p, i) => {
        if (p.z == null) return;
        // modellen mot Kartverket – et innmålt terreng skal ikke måles mot dem
        const z = this.terreng.zDtm ? this.terreng.zDtm(punkter[i][0], punkter[i][1]) : this.terreng.z(punkter[i][0], punkter[i][1]);
        if (!isFinite(z)) return;
        const d = Math.abs(z - p.z);
        maks = Math.max(maks, d); sum += d; m++;
        if (p.datakilde) kilder.add(p.datakilde);
      });
      boks.innerHTML = m
        ? `<div class="rad"><span>Kontrollpunkt</span><span>${m} stk</span></div>
           <div class="rad"><span>Gjennomsnittlig avvik</span><span>${(sum / m).toFixed(3)} m</span></div>
           <div class="rad"><span>Største avvik</span><span>${maks.toFixed(3)} m</span></div>
           <div class="rad"><span>Datakilde</span><span>${[...kilder].join(', ') || '–'}</span></div>
           <div style="margin-top:6px">Avviket kommer av at API-et oppgir høyden med to desimaler. Modellen i programmet er den samme.</div>`
        : 'Fikk ingen høyder tilbake.';
    } catch (e) {
      boks.textContent = 'Kontrollen feilet: ' + e.message;
    }
  },

  /* ---------------- skjema ---------------- */

  malTilSkjema() {
    const m = this.P.mal, f = this.P.faktorer, g = this.P.fjell;
    const sett = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    this.visMalfane();
    /* Skjemaet er vegmalen. En tomt har sine egne felt, og a la vegskjemaet
       lese en tomtemal ville fylt hvert felt med undefined - og verre: neste
       gang noen rørte et felt, ville skjemaet skrevet vegverdier inn i tomtas
       mal. Faktorene og grunnforholdene er felles og settes fortsatt. */
    if (this.erTomt() || this.erRor()) { this.grunnTilSkjema(f, g); return; }
    sett('m_vegbredde', m.vegbredde);
    sett('m_tverrfall', (m.tverrfall * 100).toFixed(1));
    sett('m_tverrfallType', m.tverrfallType);
    sett('m_slitelagTykkelse', m.slitelagTykkelse);
    sett('m_slitelagBredde', m.slitelagBredde);
    sett('m_dekke', m.dekke === 'asfalt' ? 'asfalt' : 'grus');
    sett('m_baerelagTykkelse', m.baerelagTykkelse);
    sett('m_grofteDybdePlanum', m.grofteDybdePlanum);
    sett('m_grofteBunn', m.grofteBunn);
    sett('m_grofteInnerHelning', m.grofteInnerHelning);
    sett('m_skjaeringLosmasse', m.skjaeringLosmasse);
    sett('m_skjaeringFjell', m.skjaeringFjell);
    sett('m_fylling', m.fylling);
    sett('m_renskDybde', m.renskDybde);
    sett('m_maksUtskifting', m.maksUtskifting);
    sett('m_utskiftingUtenfor', m.utskiftingUtenfor);
    sett('m_utskiftingHelning', m.utskiftingHelning);
    sett('m_overbygningHelning', m.overbygningHelning);
    /* `.checked`, ikke `.value` – en avkryssingsboks leser ikke `value`, og
       feltet ville stått uavkrysset uansett hva malen sa. */
    {
      const e = document.getElementById('m_utskifting');
      if (e) e.checked = !!m.utskifting;
    }
    sett('m_renskUtenfor', m.renskUtenfor);
    sett('m_utvidelseOvergang', m.utvidelseOvergang);
    /* MÅLENE EN NY SNUPLASS FÅR. De sto i StandardMal og hadde grenser i
       MALGRENSER, men ingen kunne stille dem: eneste leser er ui-kart.js, som
       henter dem fra prosjektets mal når en plass settes ut. Et forvalg man
       ikke kan endre er like ubrukelig som et felt som ikke gjør noe. */
    sett('m_plassLengde', m.plassLengde);
    sett('m_plassBredde', m.plassBredde);
    sett('m_plassRadius', m.plassRadius);
    sett('m_plassOvergangsradius', m.plassOvergangsradius);
    // stikkrennene: forvalget for en ny og kravene – se stikkrenner.js
    sett('m_stikkrenneDim', m.stikkrenneDim);
    sett('m_stikkrenneFall', m.stikkrenneFall);
    sett('m_stikkrenneOverdekning', m.stikkrenneOverdekning);
    sett('m_stikkrenneTillegg', m.stikkrenneTillegg);
    sett('m_veiklasse', m.veiklasse || 'egen');
    sett('m_lassretning', String(m.lassretning || -1));
    this.visVeiklasse();
    this.visKravtabell();
    sett('m_maksFyllingshoyde', m.maksFyllingshoyde);
    sett('m_maksSkjaeringsdybde', m.maksSkjaeringsdybde);
    sett('m_maksUtslag', m.maksUtslag);
    sett('m_beregningsbredde', m.beregningsbredde);
    sett('m_sideforskyvning', m.sideforskyvning || 0);
    sett('m_profilAvstand', this.P.profilAvstand);
    sett('m_maksSokebredde', m.maksSokebredde);
    document.getElementById('m_bakkekorreksjon').checked = !!this.P.bakkekorreksjon;
    this.grunnTilSkjema(f, g);
  },

  /** Faktorene og grunnforholdene er felles for alle anlegg i prosjektet. */
  grunnTilSkjema(f, g) {
    const sett = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    sett('f_sprengningsfaktor', f.sprengningsfaktor);
    sett('f_fjellIFylling', f.fjellIFylling);
    sett('f_losmasseIFylling', f.losmasseIFylling);
    sett('f_brukbarLosmasse', f.brukbarLosmasse);
    sett('g_standarddybde', g.standarddybde);
    sett('g_standardkote', Number.isFinite(g.standardkote) ? g.standardkote : '');
    sett('g_fjellmodus', g.modus === 'kote' ? 'kote' : 'dybde');
    this.visFjellmodus();
    sett('g_rekkevidde', g.rekkevidde);
    this.visStrekninger();
    this.visSonderinger();
    /* Merkene i kartet følger grunnforholdene. En tomt tegnes ellers uten
       Kart.tegn() når den åpnes, og da kom ikke fjellpunktene fram før noe ble
       endret. I rør tegnes de ikke. */
    if (typeof Kart !== 'undefined' && Kart.kart && !this.erRor() && !this.erTin()) Kart.tegnFjellpunkter();
    this.plasserTilSkjema();
    this.stikkrennerTilSkjema();
  },

  /**
   * Fanene i sidepanelet skifter med modus.
   *
   * Vegen har Masser, Høyder, Vegmal, Grunnforhold og Linje. En tomt har ingen
   * høyder langs en stasjonering og ingen linje, sa de to fanene ville staat
   * tomme - og en fane som ikke gjør noe er verre enn ingen fane, for man tror
   * den er i stykker. I stedet far tomta sin egen malfane.
   */
  visMalfane() {
    const tomt = this.erTomt(), ror = this.erRor(), tin = this.erTin();
    const vis = (velger, pa) => {
      const e = document.querySelector(velger);
      if (e) e.classList.toggle('skjult', !pa);
    };
    /* ET INNMÅLT TERRENG HAR BARE MASSER-FANEN: tallene mot DTM1 og knappene
       (se TinUI.vis). Vegmalen, grunnforholdene og eksporten gjelder inngrep,
       og det er ikke noe inngrep her. */
    /* RØRENE HAR SINE MASSER I RØR-FANEN OG INGEN VEGMAL Å FYLLE UT. Fanene
       for det ville stått tomme, og en tom fane ser ut som en som er i
       stykker. De får Rør og Koder i stedet; Forklaring er felles – og fra
       etappe 3b Eksport, med rørenes egne filer. */
    vis('.fane[data-fane="masser"]', !ror);
    vis('.fane[data-fane="grunn"]', !ror && !tin);
    vis('.fane[data-fane="eksport"]', !tin);
    vis('.fane[data-fane="hoyder"]', !tomt && !ror && !tin);
    vis('.fane[data-fane="linje"]', !tomt && !ror && !tin);
    vis('.fane[data-fane="mal"]', !tomt && !ror && !tin);
    vis('.fane[data-fane="tomtemal"]', tomt);
    vis('.fane[data-fane="tomthoyde"]', tomt);
    vis('.fane[data-fane="ror"]', ror);
    vis('.fane[data-fane="rorkoder"]', ror);
    vis('#visTomtefargerBoks', tomt);
    /* KNAPPETEKSTEN MÅ SI HVA KNAPPEN FAKTISK LEVERER.
       En knapp som heter «Masseoppsett per profil» og leverer et sammendrag
       uten en eneste profil, er verre enn ingen knapp. Og «Linjeføring og
       profil (LandXML)» leverer flater for en tomt, ikke en linjeføring. */
    const tekst = (id, s) => { const e = document.getElementById(id); if (e) e.textContent = s; };
    /* GJELDER EKSPORTEN HELE PROSJEKTET, KAN IKKE KNAPPEN HETE «TOMTEFLATE».
       Filen inneholder da både veger og tomter, og «Tegning av tomta (DXF)»
       på en fil med to veger i er en beskrivelse som er direkte gal – man tror
       vegene mangler.
       Men «Alle anlegg» kan heller ikke stå alene: da begynte fire av åtte
       knapper med de samme to ordene og skilte seg bare på formatet i
       parentes. Det man leter etter i en knapperad er HVA man får, ikke
       hvilket format det tilfeldigvis kommer i. Innholdsordet står derfor
       først, og «alle» henger på som det tillegget det er. */
    const alle = this.alleAnlegg();
    const navn = (vegtekst, tomtetekst, alletekst, rortekst) =>
      alle ? alletekst : (tomt ? tomtetekst : ror ? rortekst : vegtekst);
    tekst('knappEksportKof', navn('Stikningsdata (KOF)', 'Hjørner og utslag (KOF)',
      'Stikningsdata, alle (KOF)', 'Stikningspunkt for rørene (KOF)'));
    tekst('knappEksportIcon', navn('Stikningsdata til iCON', 'Hjørner og utslag til iCON',
      'Stikningsdata, alle, til iCON', 'Stikningspunkt for rørene til iCON'));
    tekst('knappEksportMakin', navn('Stikningsdata til Makin-maskinen', 'Hjørner og utslag til Makin-maskinen',
      'Stikningsdata, alle, til Makin-maskinen', 'Stikningspunkt for rørene til Makin-maskinen'));
    tekst('knappEksportLandxml', navn('Linjeføring og profil (LandXML)', 'Flater og utslag (LandXML)',
      'Linjer og flater, alle (LandXML)', 'Rørene som 3D-linjer (LandXML)'));
    tekst('knappEksportSosi', navn('Kartdata (SOSI)', 'Tomteflate (SOSI)',
      'Kartdata, alle (SOSI)', 'Rørene som kartdata (SOSI)'));
    {
      const k = document.getElementById('knappEksportSosi');
      if (k) k.title = 'Vårt eget kartformat – ikke TT-formatet. Til kommunen (Gemini VA): «Til Gemini VA (.gmi / SOSI – TT-format)»';
    }
    tekst('knappEksportDxf', navn('Tegning (DXF)', 'Tegning av tomta (DXF)',
      'Tegning, alle (DXF)', 'Tegning av rørene (DXF)'));
    tekst('knappEksportStikning', navn('Stikningsdata (CSV)', 'Stikningspunkt (CSV)',
      'Stikningsdata, alle (CSV)', 'Stikningsliste for rørene (CSV)'));
    tekst('knappEksportMasser', navn('Masseoppsett per profil (CSV)', 'Massesammendrag (CSV)',
      'Masseoppsett, alle (CSV)', 'Grøftemasser per kode (CSV)'));
    tekst('knappEksportGeojson', navn('Linje og fotavtrykk (GeoJSON)', 'Tomt, grense og utslag (GeoJSON)',
      'Kartobjekter, alle (GeoJSON)', 'Rørene og kummene (GeoJSON)'));
    tekst('knappEksportRutenett', alle ? 'Rutenett, alle tomter (CSV)' : 'Rutenett per celle (CSV)');
    /* Rutenettet finnes bare for en tomt. Gjelder eksporten HELE prosjektet, er
       spørsmålet om det finnes en tomt i det – ikke om man tilfeldigvis står i
       en. Uten dette var knappen borte så lenge man sto i vegen, og de to
       tomtene i samme prosjekt kunne ikke hentes ut i det hele tatt. */
    vis('#knappEksportRutenett', this.alleAnlegg()
      ? this.P.anlegg.some(a => a.type === 'tomt') : tomt);
    // oversiktskartet tegner alle røranleggene, så det er der når prosjektet har ett
    vis('#knappEksportRorkart', this.P.anlegg.some(a => a.type === 'ror'));
    /* Gemini VA-fila er for ett innmålt røranlegg – det man står i. Den finnes
       ikke for hele prosjektet: hvert anlegg har sine egne innstillinger. Men
       knappen står også under «Alle i prosjektet» når prosjektet har et
       innmålt røranlegg – ellers lette man etter TT-formatet der og fant bare
       «Kartdata, alle (SOSI)», som er vårt eget kartformat. Der sier den at den
       gjelder ett anlegg, og et klikk går over til «Dette anlegget». */
    const innmaltRor = a => a && a.type === 'ror' && !!a.ror && !a.ror.plan;
    vis('#knappEksportGemini', alle ? this.P.anlegg.some(innmaltRor) : ror && !!this.P.ror && !this.P.ror.plan);
    tekst('knappEksportGemini', alle ? 'Til Gemini VA (.gmi / SOSI – TT-format), ett anlegg'
      : 'Til Gemini VA (.gmi / SOSI – TT-format)');
    /* RAPPORTKNAPPEN LIGGER I TOPPLINJA, BRYTEREN INNE I EKSPORTFANEN.
       En knapp som gjør to forskjellige ting etter en innstilling man ikke ser
       derfra, er en knapp man ikke kan stole på. Derfor sier den selv hva den
       kommer til å lage. */
    tekst('knappRapport', this.alleAnlegg() ? 'Rapport · alle' : 'Rapport');
    tekst('knappPdf', this.alleAnlegg() ? 'PDF · alle' : 'PDF');
    // «Alle anlegg» i 3D-verktøylinja: framme bare når det finnes andre å vise
    if (typeof Tegner3d !== 'undefined') Tegner3d.visAndreknapp();
    this.visEksportomfang();
    const notis = document.getElementById('eksportnotis');
    if (notis) {
      notis.textContent = this.alleAnlegg()
        ? 'Alle anleggene havner i én fil per format, med hvert sitt navn på punktene, '
        + 'flatene og lagene. Programmet må innom hvert anlegg for å regne det ut, så '
        + 'dette tar noen sekunder. Ta en prøveimport av én fil før dere baserer en jobb på dem.'
        : tomt
          ? 'Filene inneholder den ferdige flaten, tomtegrensa, skråningsutslaget og murene. '
          + 'Der skråningen ikke landet, blir utslagslinja delt opp og merket – den lukkes '
          + 'aldri over et sted som ikke er regnet. Ta en prøveimport av én fil før dere '
          + 'baserer en jobb på dem.'
          : ror
            ? 'Hvert rør kommer med tre høyder som egne lag: bunn innvendig (bunnløpet), topp rør og '
            + 'gravebunn – den som setter opp maskina, velger. Kummene kommer med bunnløp og lokk. '
            + 'Stikningspunktene er hvert knekkpunkt, hver 10. meter og enden. Ta en prøveimport av '
            + 'én fil før dere baserer en jobb på dem.'
            : 'Formatene er skrevet etter spesifikasjonene, men er ikke prøvd mot hvert enkelt '
            + 'mottakersystem. Ta en prøveimport av én fil før dere baserer en jobb på dem.';
    }
    for (const [navn, tekst, etter] of [['tomthoyde', 'Høyde', 'masser'], ['tomtemal', 'Tomtemal', 'tomthoyde']]) {
      if (document.querySelector('.fane[data-fane="' + navn + '"]')) continue;
      const rad = document.querySelector('.faner');
      const foran = document.querySelector('.fane[data-fane="' + etter + '"]');
      if (!rad || !foran) continue;
      const k = document.createElement('button');
      k.className = 'fane'; k.dataset.fane = navn; k.textContent = tekst;
      k.onclick = () => this.visFane(navn);
      rad.insertBefore(k, foran.nextSibling);
      k.classList.toggle('skjult', !tomt);
    }
    /* Her lå et annet oppsett av den SAMME Tomtemal-fanen, vernet av
       `if (!knapp)`. Løkka over setter alltid inn begge fanene, så knappen
       fantes alltid når spørsmålet ble stilt, og blokka kunne aldri kjøre.
       De to var dessuten uenige om hvor fanen skulle stå: løkka setter den
       etter Høyde, den døde blokka etter Vegmal. */

    /* Star man pa en fane som nettopp ble skjult, ma man flyttes - ellers blir
       sidepanelet tomt uten at noe forklarer hvorfor. */
    const aktiv = document.querySelector('.fane.aktiv');
    if (aktiv && aktiv.classList.contains('skjult')) this.visFane(ror ? 'ror' : 'masser');
    if (tomt) { this.tomthoydeTilSkjema(); this.tomtemalTilSkjema(); }
    /* Snarveiene i stegpanelet peker på fanene – nå som fanene for typen er
       vist, tegnes stegpanelet på nytt. Kallet i visAnleggsvelger kom før. */
    if (typeof StegUI !== 'undefined') StegUI.oppdater(this);
  },

  /** Bytter fane i sidepanelet. */
  visFane(navn) {
    if (navn === 'forklaring') Forklaring.vis(this);
    for (const f of document.querySelectorAll('.fane')) f.classList.toggle('aktiv', f.dataset.fane === navn);
    for (const d of document.querySelectorAll('.faneinnhold')) d.classList.toggle('aktiv', d.id === 'fane-' + navn);
  },

  /** Terrenget over tomta: laveste, middel og høyeste. */
  terrengOverTomta() {
    const p = this.tomtIUtm();
    if (p.length < 3 || !this.terreng) return null;
    let minX = Infinity, maksX = -Infinity, minY = Infinity, maksY = -Infinity;
    for (const q of p) {
      minX = Math.min(minX, q.x); maksX = Math.max(maksX, q.x);
      minY = Math.min(minY, q.y); maksY = Math.max(maksY, q.y);
    }
    let sum = 0, n = 0, lav = Infinity, hoy = -Infinity;
    for (let y = minY; y <= maksY; y += 1) {
      for (let x = minX; x <= maksX; x += 1) {
        if (!Tomtmasser.innenforPolygon(p, x, y)) continue;
        const z = this.terreng.z(x, y);
        if (!Number.isFinite(z)) continue;
        sum += z; n++; lav = Math.min(lav, z); hoy = Math.max(hoy, z);
      }
    }
    return n ? { lav, hoy, middel: sum / n, antall: n } : null;
  },

  /** Overbygningens tykkelse - avstanden fra ferdig nivå ned til planum. */
  overbygningstykkelse() {
    const m = this.P.mal;
    return (m.slitelagTykkelse || 0) + (m.baerelagTykkelse || 0)
      + (m.forsterkningslag || 0) + (m.frostsikring || 0) + (m.avrettingslag || 0);
  },

  /**
   * Høyden pa tomta - ett sted, med det man trenger for a velge den.
   *
   * Feltet la før inneklemt i verktøylinja nede, mellom fall, retning og
   * rutestørrelse. Da er det et tall man skriver i blinde. Her star terrenget
   * ved siden av: laveste, middel og høyeste punkt pa tomta, med en knapp for
   * hver. Da ser man hva man velger mellom, og hva valget koster - dypeste
   * skjæring, høyeste fylling og balansen star rett under.
   */
  tomthoydeTilSkjema() {
    const boks = document.getElementById('tomthoydeSkjema');
    if (!boks || !this.erTomt()) return;
    const t = this.P.tomt, n = t.nivaa;
    const har = t.punkter.length >= 3;
    if (!har) {
      boks.innerHTML = '<p class="notis">Tegn tomta i kartet først – klikk rundt den, '
        + 'dobbeltklikk eller Enter for å lukke.</p>';
      return;
    }
    const T = this.terrengOverTomta();
    const ob = this.overbygningstykkelse();
    const tall = (v, d = 2) => (Number.isFinite(v)
      ? v.toLocaleString('nb-NO', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
    const r = this.resultat;

    /* ARBEIDSTYPEN MÅ KUNNE VELGES.
       Begge rapportene leser den og skriver den i overskriften, men ingenting
       satte den noen gang – så PDF-en sa alltid «Tomt» og HTML-en alltid
       «Planering» om samme tomt. */
    let ut = '<h3>Hva slags jobb</h3>';
    ut += '<div class="felt"><label>Arbeidstype</label><select id="th_arbeidstype">'
      + Object.entries(Tomt.Arbeidstyper).map(([n1, a]) =>
        `<option value="${n1}"${(t.arbeidstype || 'planering') === n1 ? ' selected' : ''}>${escapeHtml(a.navn)}</option>`).join('')
      + '</select><span class="enhet"></span></div>';
    ut += `<p class="notis">${escapeHtml((Tomt.Arbeidstyper[t.arbeidstype || 'planering']
      || Tomt.Arbeidstyper.planering).beskrivelse)} Valget står i rapporten og i PDF-en; `
      + 'det endrer ikke hvordan volumet regnes.</p>';

    ut += '<h3>Ferdig nivå</h3>';
    ut += '<div class="hoydevalg">'
      + `<input type="number" id="th_kote" step="0.05" value="${n.kote == null ? '' : n.kote.toFixed(2)}">`
      + '<span class="enhet">moh.</span></div>';
    ut += '<div class="knapperad hoydeverktoy">'
      + '<button class="knapp" id="th_foresla">Foreslå</button>'
      + '<button class="knapp" id="th_balanser">Massebalanse</button></div>';
    if (ob > 0.005) {
      ut += `<p class="notis">Planum ligger ${tall(ob)} m under dette – `
        + 'skråningene starter der, ikke i overflaten.</p>';
    }

    if (T) {
      ut += '<h3>Terrenget på tomta</h3><table class="noekkel">';
      ut += `<tr><td>Laveste</td><td>${tall(T.lav)} moh.</td>`
        + `<td><button class="knapp liten" data-legg="${(T.lav + ob).toFixed(2)}">Legg her</button></td></tr>`;
      ut += `<tr><td>Middel</td><td>${tall(T.middel)} moh.</td>`
        + `<td><button class="knapp liten" data-legg="${(T.middel + ob).toFixed(2)}">Legg her</button></td></tr>`;
      ut += `<tr><td>Høyeste</td><td>${tall(T.hoy)} moh.</td>`
        + `<td><button class="knapp liten" data-legg="${(T.hoy + ob).toFixed(2)}">Legg her</button></td></tr>`;
      ut += `<tr><td>Fall over tomta</td><td>${tall(T.hoy - T.lav, 1)} m</td><td></td></tr>`;
      ut += '</table>';
      ut += '<p class="notis">Knappene legger <b>planum</b> på terrenget, så '
        + 'overbygningen kommer oppå. Legger du på middelhøyden, blir det omtrent '
        + 'like mye å grave som å fylle.</p>';
    }

    ut += '<h3>Form</h3>';
    /* Valgene bygges av Tomt.Nivaamoduser, som nå bare inneholder det motoren
       faktisk kan. Sto de hardkodet her, kunne de to komme i utakt igjen – og
       en modus i lista som ikke finnes i beregningen gir en helt flat flate
       uten at noe sier fra. */
    ut += '<div class="felt"><label>Nivået</label><select id="th_modus">'
      + Object.entries(Tomt.Nivaamoduser).map(([v, navn]) =>
        `<option value="${v}"${n.modus === v ? ' selected' : ''}>${escapeHtml(navn)}</option>`).join('')
      + '</select><span class="enhet"></span></div>';
    if (n.modus === 'sluk') {
      const satt = n.punkt && (Number.isFinite(n.punkt.lat) || Number.isFinite(n.punkt.x));
      const f = (n.fall || 0) * 100;
      ut += `<div class="felt"><label>Fall mot sluket</label>`
        + `<input type="number" id="th_fall" step="0.5" min="0" max="15" value="${f.toFixed(1)}">`
        + '<span class="enhet">%</span></div>';
      ut += '<div class="knapperad hoydeverktoy"><button class="knapp" id="th_settSluk">'
        + (satt ? 'Flytt sluket' : 'Sett sluket i kartet') + '</button></div>';
      ut += satt
        ? '<p class="notis">Flaten faller jevnt mot sluket. Punktet står i kartet – '
          + 'trykk på knappen for å flytte det.</p>'
        : '<p class="notis">⚠ Sluket er ikke satt ennå, så flaten er regnet flat. '
          + 'Trykk på knappen og klikk der sluket skal stå.</p>';
    }
    if (n.modus === 'fall') {
      const f = (n.fall || 0) * 100;
      const somForhold = f > 0.001 ? '1:' + Math.round(100 / f) : 'flatt';
      ut += `<div class="felt"><label>Fall</label>`
        + `<input type="number" id="th_fall" step="0.5" min="0" max="15" value="${f.toFixed(1)}">`
        + `<span class="enhet">% · ${somForhold}</span></div>`;
      ut += `<div class="felt"><label>Retning</label>`
        + `<input type="number" id="th_retning" step="5" min="0" max="359" value="${Math.round(n.fallretning || 0)}">`
        + `<span class="enhet">° · ${this._himmelretning(n.fallretning || 0)}</span></div>`;
      ut += '<p class="notis">Retningen er dit vannet renner. Minstefall for at '
        + 'vann skal renne av er 1:100 på tett dekke og 1:50 på grus.</p>';
      if (f > 0.001 && f < (this.P.mal.minstefall || 0) * 100 - 1e-9) {
        ut += '<p class="notis">⚠ Under minstefallet – det blir stående vann.</p>';
      }
    }

    ut += '<div class="felt"><label>Rutenett</label>'
      + `<input type="number" id="th_rutenett" step="0.25" min="0.25" max="5" value="${this.P.mal.rutestorrelse}">`
      + '<span class="enhet">m</span></div>';

    if (r && r.sum) {
      ut += '<h3>Hva høyden koster</h3><table class="noekkel">';
      ut += `<tr><td>Dypeste skjæring</td><td>${tall(r.dypesteSkjaering)} m</td></tr>`;
      ut += `<tr><td>Høyeste fylling</td><td>${tall(r.hoyesteFylling)} m</td></tr>`;
      if (r.hoyesteVegg > 0.05) ut += `<tr><td>Høyeste bergvegg</td><td>${tall(r.hoyesteVegg)} m</td></tr>`;
      if (r.balanse) {
        const b = r.balanse;
        ut += `<tr><td>${b.balanse >= 0 ? 'Masseoverskudd' : 'Massemangel'}</td>`
          + `<td>${tall(Math.abs(b.balanse), 0)} m³</td></tr>`;
      }
      ut += '</table>';
    }
    boks.innerHTML = ut;

    const kote = document.getElementById('th_kote');
    const settKote = async v => {
      if (!Number.isFinite(v)) return;
      this.merk('satte ferdig nivå');
      t.nivaa.kote = +v.toFixed(2);
      this.tomtTilSkjema();
      await this.beregnTomt();
    };
    kote.onchange = () => settKote(parseFloat(kote.value));
    /* Forslaget ma vite hvilken oppgave det løser.
       Er omrisset selve tomta, er middelhøyden riktig: da blir det omtrent like
       mye a grave som a fylle. Er omrisset yttergrensen, er det en helt annen
       oppgave - da er det ikke balansen som teller, men hvor mye skraningene
       tar, og svaret er sjelden middelet. Ett forslag for begge ville vaert
       feil i det ene tilfellet. */
    document.getElementById('th_foresla').onclick = async () => {
      if (t.omrissBetyr === 'yttergrense') {
        this.framdrift(true, 'Finner nivået som gir størst tomt…', 0.2);
        await pause();
        const b = this.finnNivaaForGrense();
        this.framdrift(false);
        if (!b) { this.status('Fant ingen terrengdata over tomta'); return; }
        await settKote(b.kote);
        this.status(b.mangler > 0.2
          ? `Kote ${b.kote.toFixed(2)} gir størst tomt – ${Math.round(b.areal)} m². `
            + `Skråningene mangler fortsatt ${b.mangler.toFixed(1)} m på den verste sida; `
            + 'sett mur eller sprengt vegg der om du vil ha hele arealet.'
          : `Kote ${b.kote.toFixed(2)} gir ${Math.round(b.areal)} m² – skråningene får plass innenfor grensa`);
        return;
      }
      const k = this.foreslaKote();
      if (k == null) { this.status('Fant ingen terrengdata over tomta'); return; }
      await settKote(k);
      this.status(`Foreslo kote ${k.toFixed(2)} – middelhøyden i terrenget pluss overbygningen`);
    };
    document.getElementById('th_balanser').onclick = () => this.balanserTomt();
    for (const b of boks.querySelectorAll('button[data-legg]')) {
      b.onclick = () => settKote(parseFloat(b.dataset.legg));
    }
    const modus = document.getElementById('th_modus');
    modus.onchange = async () => {
      this.merk('endret form på nivået');
      t.nivaa.modus = modus.value;
      this.tomtTilSkjema();
      await this.beregnTomt();
    };
    const knytt = (id, les) => {
      const e = document.getElementById(id);
      if (!e) return;
      e.onchange = async () => {
        const v = parseFloat(e.value);
        if (!Number.isFinite(v)) return;
        this.merk('endret ferdig nivå');
        les(v);
        this.tomtTilSkjema();
        await this.beregnTomt();
      };
    };
    const sluk = document.getElementById('th_settSluk');
    if (sluk) sluk.onclick = () => Kart.settModus('settSluk');
    const arb = document.getElementById('th_arbeidstype');
    if (arb) arb.onchange = () => {
      this.merk('endret arbeidstype');
      t.arbeidstype = arb.value;
      this.tomthoydeTilSkjema();
    };
    knytt('th_fall', v => { t.nivaa.fall = Math.max(0, v) / 100; });
    knytt('th_retning', v => { t.nivaa.fallretning = ((v % 360) + 360) % 360; });
    knytt('th_rutenett', v => { this.P.mal.rutestorrelse = Math.max(0.25, Math.min(5, v)); });
  },

  _himmelretning(grader) {
    const n = ['nord', 'nordøst', 'øst', 'sørøst', 'sør', 'sørvest', 'vest', 'nordvest'];
    return n[Math.round((((grader % 360) + 360) % 360) / 45) % 8];
  },

  /**
   * Tomtemalen som skjema.
   *
   * Bygges av kode i stedet for a staa i HTML-en, fordi skrivematen for
   * helningen skifter med hva feltet gjelder: en bergvegg skrives 10:1 (ti opp,
   * én ut), en jordskraning 1:1,5 (én opp, halvannen ut). Normene bruker
   * motsatt logikk for berg og løsmasse, og blander man dem, blir volumet
   * fullstendig feil. Tallet som lagres er alltid vannrett utlegg per meter
   * høyde; det som vises, følger normen for det aktuelle feltet.
   */
  tomtemalTilSkjema() {
    const boks = document.getElementById('tomtemalSkjema');
    if (!boks || !this.erTomt()) return;
    const m = this.P.mal;
    const t = this.P.tomt;
    const F = [
      ['h3', 'Skråninger'],
      ['los', 'skjaeringLosmasse', 'Skjæring i løsmasse', 0.1, 5, 0.1],
      ['los', 'skjaeringFjell', 'Skjæring i fjell', 0, 5, 0.05],
      ['los', 'fylling', 'Fyllingsskråning', 0.1, 5, 0.1],
      ['h3', 'Sprengt vegg'],
      ['berg', 'veggHelning', 'Vegghelning', 0, 2, 0.05],
      ['los', 'losmasseOverFjell', 'Løsmasse over veggen', 0.5, 5, 0.1],
      ['m', 'maksVeggHoyde', 'Maks vegghøyde før berme', 0, 30, 0.5],
      /* «Bermebredde» sto her. Feltet ble vist, endret og lagret – og lest av
         ingenting: skråningsflaten har to helninger og ingen hylle. Et tall man
         kan skru på uten at noe skjer, er verre enn intet felt. Merknaden om at
         det bør legges inn en berme sier nå at den må prosjekteres for hånd. */
      ['m', 'overberg', 'Overberg (egen post)', 0, 2, 0.05],
      ['h3', 'Lag under ferdig nivå'],
      ['m', 'matjordDybde', 'Matjord som tas av', 0, 1, 0.05],
      ['bryter', 'utskifting', 'Masseutskifting ned til fjell'],
      ['m', 'utskiftingDybde', 'Skift ut bare ned til (0 = fjell)', 0, 15, 0.1],
      ['m', 'maksUtskifting', 'Stopp utskiftingen på', 0, 15, 0.5],
      ['m', 'utskiftingUtenfor', 'Trauet går forbi tomtekanten', 0, 10, 0.25],
      ['los', 'utskiftingHelning', 'Helning på trauveggen', 0, 5, 0.1],
      ['m', 'renskDybde', 'Rensk mot fjell (utenfor tomta)', 0, 1, 0.05],
      ['m', 'frostsikring', 'Frostsikring', 0, 2, 0.05],
      /* PROGRAMMET SLÅR IKKE OPP FROSTDYBDEN, OG SIER DET.
         Metoden står i N200: finn dimensjonerende frostmengde F10 for stedet og
         les frostfri dybde av kurven der. Selve kurven har jeg ikke lest, og et
         tall som SER presist ut er verre enn ingen tall i et program som regner
         pris på jobber. Derfor: teksten forklarer hvor tallet hentes, og
         brukeren setter det selv. Står det 0 på telefarlig grunn, sier
         beregningen fra – se merknaden `frost` i tomtmasser.js. */
      ['notis', 'Frostsikringen slås ikke opp av programmet. Tykkelsen finner du '
        + 'ved å slå opp dimensjonerende frostmengde <b>F10</b> for stedet og lese '
        + 'frostfri dybde i <b>N200 kapittel 52</b>. Frostsikring kreves når '
        + 'undergrunnen er telefarlig i klasse T3–T4, og klassen avgjøres av '
        + 'kornkurven – ikke av navnet på løsmassen. Står dette på 0 der grunnen '
        + 'kan være telefarlig, kommer det en merknad i masseoppsettet.'],
      ['m', 'forsterkningslag', 'Forsterkningslag', 0, 2, 0.05],
      ['m', 'baerelagTykkelse', 'Bærelag', 0, 1, 0.05],
      ['m', 'avrettingslag', 'Avretting', 0, 0.5, 0.01],
      ['m', 'slitelagTykkelse', 'Slitelag', 0, 0.5, 0.01],
      ['los', 'overbygningHelning', 'Helning på kanten av lagene', 0, 5, 0.1],
      ['h3', 'Grenser'],
      ['m', 'maksSkjaeringsdybde', 'Maks skjæringsdybde', 0, 30, 0.5],
      ['m', 'maksFyllingshoyde', 'Maks fyllingshøyde', 0, 30, 0.5],
      ['m', 'maksUtslag', 'Maks utslag fra kant', 0, 60, 1],
      ['m', 'maksSokebredde', 'Søkebredde for skråninger', 5, 200, 5],
      ['m', 'minAvstandTilBerg', 'Minst avstand til fast berg', 0, 3, 0.05]
    ];
    let ut = '<div class="knapperad"><button class="knapp" id="tm_standard" '
      + 'title="Setter alle innstillingene under tilbake til det programmet leverer">'
      + '↺ Tilbakestill til standard</button></div>';
    ut += '<h3>Grunnlag</h3>';
    ut += '<div class="felt"><label>Løsmassetype</label><select id="tm_jordart">'
      + Object.entries(Tomt.Losmassetyper).map(([n, v]) =>
        `<option value="${n}"${m.losmassetype === n ? ' selected' : ''}>${v.navn}</option>`).join('')
      + '</select><span class="enhet"></span></div>';
    ut += '<p class="notis">Velger du jordart, settes skjæring og fylling etter '
      + 'N200 tabell 242.1 og 252.1. Tallene under kan overstyres etterpå.</p>';
    ut += '<div class="felt"><label>Omrisset du tegner</label><select id="tm_omriss">'
      + `<option value="planum"${t.omrissBetyr !== 'yttergrense' ? ' selected' : ''}>Er selve tomta – skråningene kommer utenpå</option>`
      + `<option value="yttergrense"${t.omrissBetyr === 'yttergrense' ? ' selected' : ''}>Er yttergrensen – ingenting utenfor</option>`
      + '</select><span class="enhet"></span></div>';
    ut += '<p class="notis">Vet du hvor tomtegrensen går, tegner du den og velger '
      + '<b>yttergrensen</b>. Da regnes den ferdige flaten innover, så bunnen av '
      + 'skråningen havner nøyaktig på grensa.</p>';
    for (const rad of F) {
      if (rad[0] === 'h3') { ut += `<h3>${rad[1]}</h3>`; continue; }
      if (rad[0] === 'notis') { ut += `<p class="notis">${rad[1]}</p>`; continue; }
      /* Av/på hører ikke i et tallfelt. Ble masseutskiftingen skrudd av med
         «0», var det ikke til å se forskjell på «ikke skift ut» og «skift ut
         helt ned, uten grense» – to motsatte svar med samme tall. */
      if (rad[0] === 'bryter') {
        ut += `<div class="felt"><label>${rad[2]}</label>`
          + `<input type="checkbox" data-tmbryter="${rad[1]}"${m[rad[1]] ? ' checked' : ''}>`
          + '<span class="enhet"></span></div>';
        continue;
      }
      const [slag, felt, navn, min, maks, steg] = rad;
      const v = m[felt];
      let hint = '';
      /* KOMMA, IKKE PUNKTUM. Feltet ved siden av viser «2,5» fordi nettleseren
         skriver tall på norsk; hintet skrev «1:2.5» fordi toFixed alltid skriver
         engelsk. To desimaltegn på samme rad, tre centimeter fra hverandre. */
      if (slag === 'berg') hint = v > 1e-6 ? `${Rapport.tall(1 / v, v < 0.15 ? 0 : 1)}:1` : 'loddrett';
      else if (slag === 'los') hint = v > 1e-6 ? `1:${Rapport.tall(+v, 1)}` : 'loddrett';
      else hint = 'm';
      ut += `<div class="felt"><label>${navn}</label>`
        + `<input type="number" data-tm="${felt}" value="${v}" min="${min}" max="${maks}" step="${steg}">`
        + `<span class="enhet">${hint}</span></div>`;
    }
    ut += '<p class="notis">Skråningstallet er vannrett utlegg per meter høyde. '
      + 'Bergvegg vises som 10:1 (ti opp, én ut), jordskråning som 1:1,5 '
      + '(én opp, halvannen ut) – slik normene skriver dem. Standardverdiene '
      + 'følger N200 og R761.</p>';
    boks.innerHTML = ut;
    for (const inp of boks.querySelectorAll('input[data-tm]')) {
      inp.onchange = () => {
        const felt = inp.dataset.tm;
        const v = parseFloat(inp.value);
        if (!Number.isFinite(v)) { inp.value = m[felt]; return; }
        this.merk('endret tomtemal');
        m[felt] = Math.max(+inp.min, Math.min(+inp.max, v));
        this.tomtemalTilSkjema();
        this.beregnTomt();
      };
    }
    for (const inp of boks.querySelectorAll('input[data-tmbryter]')) {
      inp.onchange = () => {
        this.merk('endret tomtemal');
        m[inp.dataset.tmbryter] = inp.checked;
        this.tomtemalTilSkjema();
        this.beregnTomt();
      };
    }
    const jord = document.getElementById('tm_jordart');
    jord.onchange = () => {
      const v = Tomt.Losmassetyper[jord.value];
      if (!v) return;
      this.merk('valgte løsmassetype');
      m.losmassetype = jord.value;
      m.skjaeringLosmasse = v.skjaering;
      m.fylling = v.fylling;
      m.losmasseOverFjell = Math.max(v.skjaering, 2.0);
      this.tomtemalTilSkjema();
      this.beregnTomt();
      this.status(`${v.navn}: skjæring 1:${v.skjaering}, fylling 1:${v.fylling} (N200)`);
    };
    const omr = document.getElementById('tm_omriss');
    omr.onchange = async () => {
      this.merk('endret hva omrisset betyr');
      t.omrissBetyr = omr.value;
      this.tomtemalTilSkjema();
      await this.beregnTomt();
      /* Bytter man til yttergrense, er koten som sto der svaret pa en annen
         oppgave - den var funnet for at omrisset var selve tomta. Da krymper
         den ferdige flaten uten at brukeren vet hvilken vei den skal justeres.
         Derfor finnes det nye nivaet med en gang, sa modusen virker av seg
         selv i stedet for a kreve at man gjetter. */
      if (t.omrissBetyr !== 'yttergrense' || t.nivaa.kote == null) return;
      this.framdrift(true, 'Finner nivået som gir størst tomt…', 0.2);
      await pause();
      const b = this.finnNivaaForGrense();
      this.framdrift(false);
      if (!b) return;
      const foer = this.resultat && this.resultat.areal ? this.resultat.areal : 0;
      if (b.areal <= foer * 1.02) {
        this.status(`Nivået du hadde gir allerede omtrent den største tomta (${Math.round(foer)} m²)`);
        return;
      }
      this.merk('fant nivået som gir størst tomt');
      t.nivaa.kote = b.kote;
      this.tomtTilSkjema();
      await this.beregnTomt();
      this.status(`Flyttet nivået til kote ${b.kote.toFixed(2)} – det gir ${Math.round(b.areal)} m² `
        + `mot ${Math.round(foer)} m². `
        + (b.mangler > 0.2
          ? `Verste sida mangler fortsatt ${b.mangler.toFixed(1)} m; mur eller sprengt vegg der gir hele arealet.`
          : 'Skråningene får plass innenfor grensa.'));
    };
    document.getElementById('tm_standard').onclick = async () => {
      const ja = await this.bekreft(
        'Sette alle tomteinnstillingene tilbake til standard? '
        + 'Skråninger, sprengt vegg, lag og grenser blir som programmet leverer dem. '
        + 'Tomta du har tegnet og det ferdige nivået blir stående.',
        'Tilbakestill');
      if (!ja) return;
      this.merk('tilbakestilte tomtemalen');
      /* Bare malen. Geometrien og nivaet er noe brukeren har lagt inn, og de
         hører ikke til «standardinnstillinger» - a kaste dem her ville vaert en
         overraskelse man ikke kan angre pa uten a tegne alt om igjen. */
      Object.assign(m, StandardTomtemal);
      this.tomtemalTilSkjema();
      await this.beregnTomt();
      this.status('Tomteinnstillingene er tilbake til standard');
    };
  },

  skjemaTilMal() {
    /* Vegskjemaet skal aldri skrive inn i rørmalen. Feltene er skjult i
       rørbildet, men en change-hendelse som kommer etter et anleggsbytte
       ville ellers lagt vegbredde og grøftedybde inn i røret. */
    if (this.erRor()) return;
    const m = this.P.mal, f = this.P.faktorer, g = this.P.fjell;
    /* Et tomt eller ugyldig felt ma ikke skrive NaN inn i malen. Det ga
       stille nullvolum: `while (t < NaN)` kjører aldri, og skjæringen ble 0
       uten at noe sa ifra at grunnlaget var ødelagt. Verdien som sto der fra
       før beholdes i stedet, og feltet settes tilbake til den. */
    /* `reserve` er verdien som gjaldt, I FELTETS ENHET, for felt der den ikke
       står rett i malen. Tverrfallet står i prosent i feltet og som brøk i
       malen: et tomt felt fikk reserven 0,05 – og den ble delt på hundre igjen,
       til 0,05 %. Profilavstanden står ikke i malen i det hele tatt, så et
       tomt felt fant ingen reserve og ble 1 m. */
    const tall = (id, reserve) => {
      const felt = document.getElementById(id);
      const v = parseFloat(felt.value);
      if (isFinite(v)) return v;
      const gammel = reserve !== undefined ? reserve
        : m[id.replace(/^m_/, '')] ?? f[id.replace(/^f_/, '')] ?? g[id.replace(/^g_/, '')];
      // tolv sifre: 7 % er 0,07 · 100 = 7,000000000000001 i flyttall, og det sto i feltet
      if (isFinite(gammel)) { const r = +Number(gammel).toPrecision(12); felt.value = r; return r; }
      felt.value = 0;
      return 0;
    };
    /* Star en tomt oppe, peker `m` pa tomtas mal - og vegskjemaet ville da
       skrevet vegbredde, tverrfall og grøftedybde rett inn i den. Tomta ville
       fatt et dusin felt den ikke har bruk for, og de som heter det samme i
       begge maler ville blitt overskrevet med vegens verdi uten at noe sa fra.
       Faktorene og grunnforholdene er felles og leses fortsatt. */
    if (this.erTomt()) {
      f.sprengningsfaktor = tall('f_sprengningsfaktor');
      f.fjellIFylling = tall('f_fjellIFylling');
      f.losmasseIFylling = tall('f_losmasseIFylling');
      f.brukbarLosmasse = tall('f_brukbarLosmasse');
      g.standarddybde = tall('g_standarddybde');
      g.standardkote = this.skjemaKote();
      g.modus = this.skjemaFjellmodus();
      g.rekkevidde = tall('g_rekkevidde');
      return;
    }
    m.vegbredde = tall('m_vegbredde');
    m.tverrfall = tall('m_tverrfall', m.tverrfall * 100) / 100;
    m.tverrfallType = document.getElementById('m_tverrfallType').value;
    m.slitelagTykkelse = tall('m_slitelagTykkelse');
    m.slitelagBredde = tall('m_slitelagBredde');
    m.dekke = document.getElementById('m_dekke').value === 'asfalt' ? 'asfalt' : 'grus';
    m.baerelagTykkelse = tall('m_baerelagTykkelse');
    m.grofteDybdePlanum = tall('m_grofteDybdePlanum');
    m.grofteBunn = tall('m_grofteBunn');
    m.grofteInnerHelning = tall('m_grofteInnerHelning');
    m.skjaeringLosmasse = tall('m_skjaeringLosmasse');
    m.skjaeringFjell = tall('m_skjaeringFjell');
    m.fylling = tall('m_fylling');
    m.renskDybde = tall('m_renskDybde');
    m.maksUtskifting = tall('m_maksUtskifting');
    m.utskiftingUtenfor = tall('m_utskiftingUtenfor');
    m.utskiftingHelning = tall('m_utskiftingHelning');
    m.overbygningHelning = tall('m_overbygningHelning');
    {
      const e = document.getElementById('m_utskifting');
      if (e) m.utskifting = e.checked;
    }
    m.renskUtenfor = tall('m_renskUtenfor');
    m.utvidelseOvergang = tall('m_utvidelseOvergang');
    m.plassLengde = tall('m_plassLengde');
    m.plassBredde = tall('m_plassBredde');
    m.plassRadius = tall('m_plassRadius');
    m.plassOvergangsradius = tall('m_plassOvergangsradius');
    m.stikkrenneDim = tall('m_stikkrenneDim');
    m.stikkrenneFall = tall('m_stikkrenneFall');
    m.stikkrenneOverdekning = tall('m_stikkrenneOverdekning');
    m.stikkrenneTillegg = tall('m_stikkrenneTillegg');
    m.maksSokebredde = tall('m_maksSokebredde');
    m.maksFyllingshoyde = tall('m_maksFyllingshoyde');
    m.maksSkjaeringsdybde = tall('m_maksSkjaeringsdybde');
    m.maksUtslag = tall('m_maksUtslag');
    m.beregningsbredde = tall('m_beregningsbredde');
    m.sideforskyvning = tall('m_sideforskyvning');
    m.lassretning = parseInt(document.getElementById('m_lassretning').value, 10) || -1;
    this.P.profilAvstand = Math.max(1, tall('m_profilAvstand', this.P.profilAvstand));
    this.P.bakkekorreksjon = document.getElementById('m_bakkekorreksjon').checked;
    f.sprengningsfaktor = tall('f_sprengningsfaktor');
    f.fjellIFylling = tall('f_fjellIFylling');
    f.losmasseIFylling = tall('f_losmasseIFylling');
    f.brukbarLosmasse = tall('f_brukbarLosmasse');
    g.standarddybde = tall('g_standarddybde');
    g.standardkote = this.skjemaKote();
    g.modus = this.skjemaFjellmodus();
    g.rekkevidde = tall('g_rekkevidde');
  },

  /**
   * Fjellet i bakgrunnen: «dybde» under terrenget eller en fast «kote». Begge
   * verdiene lagres, så man kan bytte fram og tilbake uten å miste den andre.
   */
  skjemaFjellmodus() {
    const felt = document.getElementById('g_fjellmodus');
    const v = felt ? felt.value : this.P.fjell.modus;
    return v === 'kote' ? 'kote' : 'dybde';
  },

  /** Koten som gjelder nå, eller null når fjellet følger dybden. */
  aktivFjellkote() {
    const f = this.P && this.P.fjell;
    return f && f.modus === 'kote' && Number.isFinite(f.standardkote) ? f.standardkote : null;
  },

  /** Viser feltet for valget som gjelder, og skjuler det andre. */
  visFjellmodus() {
    const kote = (document.getElementById('g_fjellmodus') || {}).value === 'kote';
    const d = document.getElementById('g_rad_dybde'), k = document.getElementById('g_rad_kote');
    if (d) d.classList.toggle('skjult', kote);
    if (k) k.classList.toggle('skjult', !kote);
  },

  /**
   * Fjellkoten fra Grunnforhold. Et tomt felt blir null, ikke 0: kote 0 er
   * havnivå, og det ville gjort hver meter over havet til løsmasse.
   */
  skjemaKote() {
    const felt = document.getElementById('g_standardkote');
    if (!felt) return Number.isFinite(this.P.fjell.standardkote) ? this.P.fjell.standardkote : null;
    const tekst = String(felt.value).trim().replace(',', '.');
    if (tekst === '') return null;
    const v = parseFloat(tekst);
    if (Number.isFinite(v)) return v;
    const gammel = this.P.fjell.standardkote;
    felt.value = Number.isFinite(gammel) ? gammel : '';
    return Number.isFinite(gammel) ? gammel : null;
  },

  visStrekninger() {
    const tb = document.querySelector('#strekningTabell tbody');
    tb.innerHTML = '';
    this.P.fjell.strekninger.forEach((st, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input type="number" value="${st.fra}"></td>
                      <td><input type="number" value="${st.til}"></td>
                      <td><input type="number" step="0.1" value="${st.dybde}"></td>
                      <td><button title="Slett">×</button></td>`;
      const [a, b, c] = tr.querySelectorAll('input');
      /* Hver endring kan angres, og et tomt eller ugyldig felt beholder det som
         sto der. Her ble det `|| 0`: en tømt fjelldybde var fjell i dagen på
         hele strekningen. */
      const felt = (inp, nokkel) => {
        inp.onchange = () => {
          const v = parseFloat(inp.value);
          if (!Number.isFinite(v)) { inp.value = st[nokkel]; return; }
          this.merk('endret en fjellstrekning');
          st[nokkel] = v;
          this.grunnEndret();
        };
      };
      felt(a, 'fra'); felt(b, 'til'); felt(c, 'dybde');
      tr.querySelector('button').onclick = () => {
        const j = this.P.fjell.strekninger.indexOf(st);
        if (j < 0) return;
        this.merk('slettet en fjellstrekning');
        this.P.fjell.strekninger.splice(j, 1); this.visStrekninger(); this.grunnEndret();
      };
      tb.appendChild(tr);
    });
  },

  /**
   * Vis fram snuplasslista, uansett hvor gjemt den er.
   *
   * Man setter ut en snuplass ved å klikke i KARTET, og så ligger tallene som
   * styrer den bak et sidepanel som kan være lukket, en fane man må velge, og
   * fire skjermer med rulling. Målt i et 578 px bredt vindu: panelet sto på
   * `display: none`, og med det åpent lå lista 1 389 px ned i et felt på 322 px
   * – 53 % av veien gjennom Mal-fanen, forbi fem overskrifter og 34 felt.
   *
   * En innstilling man ikke finner, finnes ikke. Derfor føres man dit når man
   * har satt ut en plass: panelet åpnes, fanen velges, lista rulles fram, og
   * navnefeltet får markøren så man kan skrive med én gang.
   *
   * Stikkrennene er satt ut på samme måte og har lista si i samme fane: `o`
   * sier hvilken liste, rad og navnefelt.
   */
  visPlassliste(nr, o = {}) {
    const { liste = 'plassliste', rad: radvelger = '.plassrad', navn: navnvelger = '.plassnavn' } = o;
    const boks = document.getElementById(liste);
    if (!boks) return;
    /* Sidepanelet er skjult med en klasse på ruten, og hvilken klasse det er
       avhenger av vindusbredden – se `knappSidepanel`. Samme regel her, ellers
       åpnes det ikke på smale skjermer, som er nettopp der det er lukket. */
    const rute = document.querySelector('.rute');
    const panel = document.querySelector('.panel.sidepanel');
    if (rute && panel && getComputedStyle(panel).display === 'none') {
      const smal = window.matchMedia('(max-width: 1000px)').matches;
      rute.classList.toggle(smal ? 'med-side' : 'uten-side');
      if (Kart.kart) setTimeout(() => Kart.kart.invalidateSize(), 60);
    }
    this.visFane(this.erTomt() ? 'tomtemal' : 'mal');
    /* Etter fanebyttet har boksen først fått en høyde på neste bilde. Rulles
       det før det, ruller man i et felt som ennå er null høyt.

       ÉN RULLING ER IKKE NOK, OG DET ER MÅLT.
       Panelet åpnes ved å bytte en klasse på ruten. Bredden endrer seg, kartet
       får `invalidateSize` 60 ms senere, og beregningen som starter i samme
       klikk skriver nye tall inn i panelet. Hver av dem flytter innholdet etter
       at rullingen er gjort, og da står raden et annet sted enn der den ble
       satt. Utslaget var ikke at den bommet litt: feltet klemmer scrollTop til
       null når innholdet kortes ned, og raden lå 1 634 px nede i et vindu på
       1 000. Det skjedde ikke hver gang – prøven var grønn i én kjøring og rød
       i den neste, som er den verste formen.

       Derfor rettes rullingen opp igjen når layouten har satt seg, men BARE
       hvis raden faktisk har havnet utenfor. Ellers ville en rulling brukeren
       selv har gjort i mellomtiden blitt overstyrt. */
    const settRad = () => (nr != null ? boks.querySelectorAll(radvelger)[nr] : null);
    /* SETT RULLEPOSISJONEN SELV – IKKE BE OM Å BLI RULLET TIL.
       `scrollIntoView` gjorde INGENTING på det første kallet. Sporet er
       entydig: `scrollTop` sto på 0 gjennom hele det første sekundet, mens
       raden lå på y 1 699 i et vindu på 1 000. Andre og tredje gang virket den.
       Forskjellen er at panelet måtte ÅPNES først, og da er ikke feltet ferdig
       lagt ut i det bildet kallet skjer.

       Her regnes målet ut på feltet som faktisk ruller, og `scrollTop` settes
       rett. Det er ikke avhengig av at layouten har satt seg – bare av at
       raden har en høyde – og det kan gjentas til den står der den skal. */
    const rull = () => {
      const rad = settRad();
      const mal = rad || boks;
      const felt = mal && mal.closest ? mal.closest('.faneinnhold') : null;
      if (!felt || !mal.getBoundingClientRect) return false;
      const rb = mal.getBoundingClientRect();
      if (!(rb.height > 0)) return false;
      const fb = felt.getBoundingClientRect();
      const mot = (rb.top - fb.top) + felt.scrollTop - (felt.clientHeight - rb.height) / 2;
      const maks = Math.max(0, felt.scrollHeight - felt.clientHeight);
      felt.scrollTop = Math.max(0, Math.min(mot, maks));
      /* Svaret er om raden NÅ står på skjermen – ikke om vi forsøkte. */
      const etter = mal.getBoundingClientRect();
      return etter.height > 0 && etter.top >= 0 && etter.bottom <= window.innerHeight + 1;
    };
    /* PRØV TIL DEN FAKTISK STÅR DER, MED EN GRENSE.
       Ett forsøk holdt ikke, og faste tidspunkt holdt heller ikke: målt i full
       kjøring sto `scrollTop` på null gjennom hele det første sekundet, mens
       raden lå på y 1 699 i et vindu på 1 000 – og i neste kjøring gikk det
       bra. Grunnen er at panelet ÅPNES i samme klikk: feltet er ikke rullbart
       ennå (`scrollHeight` er lik `clientHeight`), så et mål regnet der blir
       klemt til null. Når layouten har satt seg, er tidspunktet ikke til å
       forutsi – kartet får `invalidateSize` etter 60 ms, og beregningen skriver
       nye tall inn i panelet når den er ferdig.

       Derfor: prøv på nytt til raden står på skjermen, inntil ett sekund. Det
       stopper i det den står der, så det koster ingenting når alt er som det
       skal. En prøve som er grønn i én kjøring og rød i den neste er verre enn
       en som alltid feiler – den blir avfeid som støy. */
    let forsok = 0;
    const proev = () => {
      if (rull() || forsok++ > 16) return;
      setTimeout(proev, 60);
    };
    /* IKKE BARE `requestAnimationFrame`. Den fyrer ikke når fanen ligger i
       bakgrunnen, og da ble raden aldri rullet fram – og en prøve som venter
       på den ble stående. `setTimeout` går uansett, så runden startes begge
       veier og stopper i det raden står der den skal. */
    proev();
    requestAnimationFrame(() => {
      proev();
      const rad = settRad();
      const navn = rad && rad.querySelector(navnvelger);
      if (navn) { navn.focus(); navn.select(); }
    });
    setTimeout(() => {
      const rad = settRad();
      const navn = rad && rad.querySelector(navnvelger);
      if (navn && document.activeElement !== navn) { navn.focus(); navn.select(); }
    }, 60);
  },

  /**
   * Stikkrennene som er satt ut, med det som er regnet for hver: lengden,
   * bunnen i innløp og utløp, overdekningen og ⚠ for en merknad.
   *
   * Bunnen i innløp og utløp er tom til den låses: tom er «regnet av vegen og
   * terrenget», et tall er brukerens, og det står (se Stikkrenner).
   *
   * `bareSvar`: etter en beregning skrives bare det som er regnet, inn i radene
   * som står. Ble lista bygd på nytt, mistet et felt man skrev i, markøren
   * midt i et tall – beregningen kan komme av noe helt annet.
   */
  stikkrennerTilSkjema(bareSvar) {
    const boks = document.getElementById('stikkrenneliste');
    if (!boks) return;
    const liste = this.P && this.P.stikkrenner;
    if (!Array.isArray(liste) || !liste.length) {
      boks.innerHTML = '<span class="tomtekst">Ingen satt ut. Velg «⊖ Stikkrenne» i kartet og klikk der den skal krysse vegen.</span>';
      return;
    }
    /* Slås opp når det trengs, ikke når raden ble bygd: radene står gjennom
       beregningene (se bareSvar), og en låsing etterpå ville ellers lest
       resultatet fra før renna var regnet – og ikke funnet den. */
    const regnet = r => {
      const res = this.resultat && this.resultat._anlegg === this.P.aktivt ? this.resultat : null;
      return res && res.stikkrenner ? res.stikkrenner.find(x => x.id === r.id) : null;
    };
    const t = (v, d) => Rapport.tall(v, d);
    const svarFor = sv => ({
      tekst: !sv ? '' : sv.feil ? `⚠ ${sv.feil}`
        : `SR${sv.nr} · ${t(sv.lengde, 1)} m · ${t(sv.bunnInn, 2)} → ${t(sv.bunnUt, 2)} · fall ${t(sv.fall, 1)} ‰ · dekning ${t(sv.overdekning, 2)} m`
          + (sv.merknader.length ? ' ⚠' : ''),
      tittel: sv && !sv.feil && sv.merknader.length ? sv.merknader.map(m => m.tekst).join('\n') : ''
    });
    const rader = [...boks.querySelectorAll('.srrad')];
    if (bareSvar && rader.length === liste.length && rader.every((rad, i) => rad.dataset.id === liste[i].id)) {
      rader.forEach((rad, i) => {
        const { tekst, tittel } = svarFor(regnet(liste[i])), e = rad.querySelector('.srsvar');
        e.textContent = tekst;
        if (tittel) e.title = tittel; else e.removeAttribute('title');
      });
      return;
    }
    boks.innerHTML = '';
    liste.forEach((r, i) => {
      const rad = document.createElement('div');
      rad.className = 'rad srrad';
      rad.dataset.id = r.id;
      const innlop = r.innlop === 'venstre' || r.innlop === 'hoyre' ? r.innlop : 'auto';
      const valgt = v => (innlop === v ? ' selected' : '');
      // med en låst høyde står siden – «auto» kunne snudd den, og høyden fulgt med til den andre enden
      const hoydeLaast = Number.isFinite(r.bunnInn) || Number.isFinite(r.bunnUt);
      const { tekst: svar, tittel } = svarFor(regnet(r));
      const tall = v => (typeof v === 'number' && Number.isFinite(v) ? v : '');
      rad.innerHTML = `<input type="text" class="srnavn" value="${escapeAttr(r.navn || 'Stikkrenne')}" spellcheck="false" aria-label="Navn">
        <label>prof</label><input type="number" step="1" class="srs" value="${tall(r.s)}">
        <label>Ø</label><input type="number" step="100" min="100" class="srdim" value="${tall(r.dim)}">
        <label>vinkel</label><input type="number" step="5" min="-60" max="60" class="srvinkel" value="${tall(r.vinkel) || 0}" title="Skjevhet mot vegen i grader – 0 er rett på tvers">
        <select class="srinnlop" title="${hoydeLaast ? 'Siden vannet kommer fra – står fast så lenge en høyde er låst'
          : 'Siden vannet kommer fra – auto er siden som ligger høyest'}">
          <option value="auto"${valgt('auto')}${hoydeLaast ? ' disabled' : ''}>innløp auto</option>
          <option value="venstre"${valgt('venstre')}>innløp venstre</option>
          <option value="hoyre"${valgt('hoyre')}>innløp høyre</option></select>
        <label>fall</label><input type="number" step="1" min="0" class="srfall" value="${tall(r.fall)}">
        <label>bunn inn</label><input type="number" step="0.01" class="srinn" value="${tall(r.bunnInn)}" placeholder="regnes" title="Tomt: regnet av vegen og terrenget. Et tall låser det.">
        <label>ut</label><input type="number" step="0.01" class="srut" value="${tall(r.bunnUt)}" placeholder="regnes" title="Tomt: regnet av vegen og terrenget. Et tall låser det.">
        <small class="srsvar"${tittel ? ` title="${escapeAttr(tittel)}"` : ''}>${escapeHtml(svar)}</small>
        <button class="srsnitt minilenke" title="Vis renna i tverrsnittet">snitt</button>
        <button class="srslett" title="Slett">×</button>`;
      const endret = () => { this.stikkrennerTilSkjema(); this.planlegg(30); };
      const navn = rad.querySelector('.srnavn');
      navn.onchange = () => { this.merk('endret stikkrenne'); r.navn = navn.value; endret(); };
      /* Et ugyldig tall skriver ikke NaN inn i renna – det som sto, står. Under
         grensen er en skrivefeil; over klemmes det, som i malen. Vinkelen
         klemmes begge veier: −70° er like mye et ønske om en skjev renne som 70°. */
      const felt = (velger, nokkel, lav, hoy, klemLav) => {
        const e = rad.querySelector(velger);
        e.onchange = () => {
          const v = parseFloat(String(e.value).replace(',', '.'));
          if (!Number.isFinite(v) || (v < lav && !klemLav)) { e.value = tall(r[nokkel]); return; }
          this.merk('endret stikkrenne');
          r[nokkel] = Math.min(hoy, Math.max(lav, v));
          endret();
        };
      };
      felt('.srs', 's', 0, Infinity);
      felt('.srdim', 'dim', 100, 3000);
      felt('.srvinkel', 'vinkel', -60, 60, true);
      felt('.srfall', 'fall', 0, 500);
      /* Bunnen: tomt låser opp, et tall låser. De låste høydene er innløpets og
         utløpets – og står «innløp auto», kunne siden snu seg når vegen
         endret seg, og høyden flyttet seg til den andre enden. Låses en høyde,
         låses siden med, i det samme angresteget. Er renna ikke regnet, er
         siden ukjent: da må den velges først – ellers ble høyden låst og
         siden sto på auto, uten et ord. */
      for (const [velger, nokkel] of [['.srinn', 'bunnInn'], ['.srut', 'bunnUt']]) {
        const e = rad.querySelector(velger);
        e.onchange = () => {
          const tekst = String(e.value).trim();
          const v = parseFloat(tekst.replace(',', '.'));
          if (tekst && !Number.isFinite(v)) { e.value = tall(r[nokkel]); return; }
          if (tekst) {
            const sv = regnet(r);
            const side = r.innlop === 'venstre' || r.innlop === 'hoyre' ? r.innlop : (sv && !sv.feil ? sv.innlop : null);
            if (!side) {
              e.value = tall(r[nokkel]);
              this.status('Velg innløp venstre eller høyre først – renna er ikke regnet, og en låst høyde må vite hvilken ende den hører til');
              return;
            }
            this.merk('låste bunnen i en stikkrenne');
            r[nokkel] = Math.round(v * 1000) / 1000;
            r.innlop = side;
          } else {
            this.merk('låste opp bunnen i en stikkrenne');
            delete r[nokkel];
          }
          endret();
        };
      }
      rad.querySelector('.srsnitt').onclick = () => this.settTverrStasjon(r.s);
      const sel = rad.querySelector('.srinnlop');
      sel.onchange = () => { this.merk('endret stikkrenne'); r.innlop = sel.value; endret(); };
      rad.querySelector('.srslett').onclick = () => {
        const j = this.P.stikkrenner.indexOf(r);
        if (j < 0) return;
        this.merk('slettet stikkrenne');
        this.P.stikkrenner.splice(j, 1);
        endret();
      };
      boks.appendChild(rad);
    });
  },

  /**
   * Snuplassene og møteplassene som er satt ut.
   *
   * Lista er anleggets egen – to veger i samme prosjekt har hver sine, og en
   * stasjon på den ene er et helt annet sted i terrenget enn på den andre.
   */
  plasserTilSkjema() {
    const boks = document.getElementById('plassliste');
    if (!boks) return;
    const liste = this.P && this.P.plasser;
    if (!Array.isArray(liste) || !liste.length) {
      boks.innerHTML = '<span class="tomtekst">Ingen satt ut. '
        + 'Velg «⬒ Snuplass» i kartet og klikk der den skal stå.</span>';
      return;
    }
    boks.innerHTML = '';
    liste.forEach((p, i) => {
      const rad = document.createElement('div');
      rad.className = 'rad plassrad';
      /* Bredden er TILLEGGET til vegbredden, ikke totalbredden. Sto totalen
         her, måtte brukeren trekke fra vegbredden i hodet for å skjønne hva
         som skjer når vegbredden endres – og et felt man må regne om er et
         felt man skriver feil i. Totalen vises ved siden av, som opplysning. */
      const side = p.side === 'venstre' || p.side === 'hoyre' ? p.side : 'sentrum';
      const form = p.form === 'sirkel' ? 'sirkel'
        : (p.form === 'rektangel' ? 'rektangel' : 'oval');
      const valgt = (a, b) => a === b ? ' selected' : '';
      /* RADIUS OG LENGDE/BREDDE KAN IKKE STÅ FRAMME SAMTIDIG.
         De beskriver den samme kurven, og to felt som kan settes i motstrid
         har ikke ett riktig svar – bare to. Formvalget avgjør hvilket sett som
         lever, i grensesnittet akkurat som i motoren: er formen «sirkel», er
         det radius og overgangsradius som vises, og lengde og bredde leses
         ikke av noen. Se `sirkelPlass` i masser.js. */
      const erSirkel = form === 'sirkel';
      const R1 = p.radius != null ? p.radius
        : (this.P.mal.plassRadius != null ? this.P.mal.plassRadius : 13);
      const R2 = p.overgangsradius != null ? p.overgangsradius
        : (this.P.mal.plassOvergangsradius != null ? this.P.mal.plassOvergangsradius : 15);
      /* Totalen er opplysning, ikke noe man skriver i. For sirkelen er den
         2 · radius; for de andre vegbredden pluss tillegget. */
      const total = erSirkel ? 2 * R1 : (this.P.mal.vegbredde || 0) + (p.bredde || 0);
      const maal = erSirkel
        ? `<label>radius</label><input type="number" step="0.5" min="3" class="plassr" value="${R1}">
           <label>overgang</label><input type="number" step="0.5" min="0" class="plassor" value="${R2}">`
        : `<label>lengde</label><input type="number" step="1" min="1" class="plassl" value="${p.lengde}">
           <label>bredere</label><input type="number" step="0.5" min="0.5" class="plassb" value="${p.bredde}">`;
      rad.innerHTML = `<input type="text" class="plassnavn" value="${escapeHtml(p.navn || 'Snuplass')}" spellcheck="false">
        <label>prof</label><input type="number" step="1" class="plasss" value="${p.s}">
        ${maal}
        <select class="plassside" title="Hvilken side vegen utvides til">
          <option value="sentrum"${valgt(side, 'sentrum')}>midt på</option>
          <option value="venstre"${valgt(side, 'venstre')}>venstre</option>
          <option value="hoyre"${valgt(side, 'hoyre')}>høyre</option></select>
        <select class="plassform" title="Sirkel er en snuplass med radius. Oval buler ut og inn igjen. Rett er en møteplass med innkjøring i hver ende.">
          <option value="sirkel"${valgt(form, 'sirkel')}>sirkel</option>
          <option value="oval"${valgt(form, 'oval')}>oval</option>
          <option value="rektangel"${valgt(form, 'rektangel')}>rett</option></select>
        <small class="plasstotal">= ${Rapport.tall(total, 1)} m veg</small>
        <button title="Slett">×</button>`;
      const velg = (velger, felt) => {
        const e = rad.querySelector(velger);
        e.onchange = () => {
          this.merk('endret snuplass');
          p[felt] = e.value;
          /* VELGER MAN SIRKEL, MÅ RADIEN FINNES.
             `sirkelPlass` svarer null på en plass uten radius, og da faller
             den tilbake til ovalen sin – valget i nedtrekket ville ikke gjort
             noe som helst. Verdiene hentes fra malen, som er der forvalget
             for en ny snuplass står. */
          if (felt === 'form' && e.value === 'sirkel') {
            if (!(p.radius > 0)) {
              p.radius = this.P.mal.plassRadius != null ? this.P.mal.plassRadius : 13;
            }
            if (!(p.overgangsradius >= 0)) {
              p.overgangsradius = this.P.mal.plassOvergangsradius != null
                ? this.P.mal.plassOvergangsradius : 15;
            }
          }
          this.plasserTilSkjema();
          this.planlegg(30);
        };
      };
      velg('.plassside', 'side');
      velg('.plassform', 'form');
      const navn = rad.querySelector('.plassnavn');
      const [fs, fl, fb] = [rad.querySelector('.plasss'),
        rad.querySelector('.plassl'), rad.querySelector('.plassb')];
      const [fr, fo] = [rad.querySelector('.plassr'), rad.querySelector('.plassor')];
      navn.onchange = () => { this.merk('endret snuplass'); p.navn = navn.value; };
      /* Et tomt eller ugyldig felt må ikke skrive NaN inn i plassen. Da ville
         `isFinite(p.s)` slått den av i stillhet, og snuplassen forsvunnet fra
         regnestykket uten at noe sa fra. Verdien som sto der beholdes. */
      const tall = (felt, navn2, minste, standard) => {
        const v = parseFloat(felt.value);
        if (!isFinite(v) || v < minste) {
          felt.value = p[navn2] != null ? p[navn2] : standard;
          return;
        }
        this.merk('endret snuplass');
        p[navn2] = v;
        this.plasserTilSkjema();
        this.planlegg(30);
      };
      fs.onchange = () => tall(fs, 's', 0);
      if (fl) fl.onchange = () => tall(fl, 'lengde', 0.5);
      if (fb) fb.onchange = () => tall(fb, 'bredde', 0.1);
      /* Radien har et GULV som betyr noe: en sirkel som er smalere enn vegen
         er ingen snuplass, og `sirkelPlass` svarer null på den. Uten gulvet
         her ville plassen falt tilbake til ovalen sin uten at noe sa fra. */
      if (fr) fr.onchange = () => tall(fr, 'radius',
        (this.P.mal.vegbredde || 0) / 2 + 0.25, R1);
      if (fo) fo.onchange = () => tall(fo, 'overgangsradius', 0, R2);
      rad.querySelector('button').onclick = () => {
        this.merk('slettet snuplass');
        this.P.plasser.splice(i, 1);
        this.plasserTilSkjema();
        this.planlegg(30);
      };
      boks.appendChild(rad);
    });
  },

  visSonderinger() {
    const boks = document.getElementById('sonderingListe');
    const p = this.P.fjell.punkter;
    if (!p.length) { boks.innerHTML = '<span class="tomtekst">Ingen registrert. Velg «Fjellpunkt» og klikk i kartet.</span>'; return; }
    boks.innerHTML = p.map((o, i) => {
      let prof = '';
      if (this.linje && this.linje.lengde > 0) {
        const u = Geo.tilUtm(o.lat, o.lon, this.sone);
        const pr = this.linje.projiser(u.x, u.y);
        prof = `prof ${pr.s.toFixed(0)}, avvik ${pr.avvik.toFixed(1)} m`;
      }
      /* Et punkt med kote viser koten først – det er den brukeren skrev inn –
         og dybden den gir her, mot DTM1. */
      const dybde = Number.isFinite(o.dybde) ? `${o.dybde.toFixed(1)} m` : '–';
      const tekst = Number.isFinite(o.kote) ? `kote ${o.kote.toFixed(2)} &nbsp;<small>(${dybde} ned)</small>` : dybde;
      return `<div class="rad"><span>${tekst} &nbsp;<small>${prof}</small></span><button data-i="${i}">×</button></div>`;
    }).join('');
    boks.querySelectorAll('button').forEach(b => {
      b.onclick = () => { this.P.fjell.punkter.splice(+b.dataset.i, 1); this.grunnEndret(); };
    });
  },

  /* ---------------- veiklasse ---------------- */

  fyllVeiklassevalg() {
    const v = document.getElementById('m_veiklasse');
    if (!v || v.options.length) return;
    for (const [n, k] of Object.entries(Veiklasser)) {
      const o = document.createElement('option');
      o.value = n; o.textContent = k.navn;
      o.title = k.navn;
      v.appendChild(o);
    }
    /* «Klasse 4 – Sommerbilvei for tømmerbil med henger» er 306 px tekst i et
       panel på 320 med luft på begge sider. Navnene er ikke våre å korte ned –
       de står slik i Normaler for landbruksveier, og de samme strengene havner i
       rapporten og i PDF-en. Nettleseren klipper derfor halen på den lukkede
       ruta (nedtrekkslista viser hele), og hele navnet ligger i tittelen. */
    const settTittel = () => {
      const k = Veiklasser[v.value];
      v.title = k ? k.navn : '';
    };
    v.addEventListener('change', settTittel);
    settTittel();
  },

  visVeiklasse() {
    const boks = document.getElementById('veiklasseinfo');
    if (!boks) return;
    const k = Veiklasser[this.P.mal.veiklasse] || Veiklasser.egen;
    /* HVA SOM IKKE ER REGNET MED, STÅR HER. K1 har ingen kurveutvidelse og
       ingen dosering, K7 mangler stigningsvilkåret for ensidig fall, og over
       135° dreining leses bredden av en figur i normalen som ikke er lagt inn.
       Uten et ord om det så det ut som om reglene var med. */
    const ikkeMed = (k.ikkeMed || []).slice();
    if ((k.breddeIKurve || []).length) ikkeMed.push('breddekravet i kurver som dreier mer enn 135° – 135°-verdien brukes');
    boks.innerHTML = `<p>${k.beskrivelse}</p>`
      + (k.kilde ? `<p class="kilde">${k.kilde}</p>` : '')
      + (k.usikker ? `<p class="merke-varsel">Kontroller kravene mot gjeldende vegnormal.</p>` : '')
      + (ikkeMed.length ? `<p class="kilde">Ikke regnet med: ${ikkeMed.join('; ')}.</p>` : '')
      + (k.fri ? '' : `<div class="klassetall">
           <span>Min. bredde <b>${k.vegbredde} m</b></span>
           <span>Min. radius <b>${k.minRadius} m</b></span>
           <span>Maks stigning <b>${Math.round(k.maksStigningLass * 100)} / ${Math.round(k.maksStigningRetur * 100)} %</b></span>
         </div>`);
  },

  visKravtabell() {
    const tb = document.querySelector('#kravTabell tbody');
    if (!tb) return;
    const m = this.P.mal;
    const bredde = m.breddeIKurve || [];
    const stign = m.stigningIKurve || [];
    tb.innerHTML = stign.map(rad => {
      const til = rad[0];
      const b = bredde.find(r => til >= r[0] && til <= r[1]);
      const merke = til > 1e8 ? '> 60 m' : `≤ ${til} m`;
      return `<tr><td>${merke}</td>
        <td>${b ? (b[2] === b[3] ? b[2].toFixed(1) : b[2].toFixed(1) + '–' + b[3].toFixed(1)) + ' m' : '–'}</td>
        <td>${(rad[1] * 100).toFixed(0)} %</td>
        <td>${(rad[2] * 100).toFixed(0)} %</td></tr>`;
    }).join('');
  },

  velgVeiklasse(navn) {
    this.merk('veiklasse');
    this.P.mal = malFraVeiklasse(navn, this.P.mal);
    this.P.mal.veiklasse = navn;
    this.malTilSkjema();
    this.planlegg(30);
    // en bredde brukeren har satt selv, og som klassen ikke krever mer enn, gjelder – det sies
    const k = Veiklasser[navn];
    const bestilt = this.P.mal.vegbreddeBestilt;
    if (k && !k.fri && Number.isFinite(bestilt) && bestilt > k.vegbredde) {
      this.status(`Vegbredden er ${String(bestilt).replace('.', ',')} m som du satte – klassen krever minst `
        + `${String(k.vegbredde).replace('.', ',')} m`);
    }
  },

  /* ---------------- punkthøyder i tverrprofilet ---------------- */

  /**
   * Fallet som gjelder i et profilnummer, enten fra malen eller overstyrt.
   *
   * Krumningen ma vaere med: i kurver under 60 m radius doserer normalen
   * ensidig, og da har den ene sida motsatt fortegn. Uten krumningen ville
   * vegkanthøydene i alle krappe kurver blitt feil - bade i feltene over
   * tverrprofilet, i stikningstabellen og i alt som eksporteres.
   */
  fallVed(s) {
    const kr = this.linje && this.linje.lengde > 0 ? this.linje.punktVed(s).krumning : 0;
    return tverrfallVed(this.P.mal, this.P.tverrfall, s, kr);
  },

  visPunkthoyder(pr) {
    const v = document.getElementById('tp_venstre');
    const c = document.getElementById('tp_senter');
    const h = document.getElementById('tp_hoyre');
    if (!v || !pr) return;
    const fall = this.fallVed(pr.s);
    v.value = (pr.vegnivaa - fall.venstre * (pr.halvbreddeVenstre != null ? pr.halvbreddeVenstre : pr.halvbredde)).toFixed(3);
    c.value = pr.vegnivaa.toFixed(3);
    h.value = (pr.vegnivaa - fall.hoyre * (pr.halvbreddeHoyre != null ? pr.halvbreddeHoyre : pr.halvbredde)).toFixed(3);
    const egen = (this.P.tverrfall || []).some(t => Math.abs(t.s - pr.s) < 1e-6);
    v.classList.toggle('overstyrt', egen);
    h.classList.toggle('overstyrt', egen);
  },

  /**
   * Skriver inn en høyde i et punkt i tverrsnittet.
   *
   * Senterlinjen styrer lengdeprofilen, mens vegkantene styrer tverrfallet
   * pa den sida. Slik kan et oppmalt tverrsnitt legges rett inn: mal de tre
   * punktene i felt, skriv dem inn, og malen retter seg etter dem.
   */
  settPunkthoyde(hvor, verdi) {
    /* Snittet som står: et profil, eller en stikkrennes eget. I rennas snitt
       ble et tall skrevet i feltene borte uten et ord – det var ikke et profil. */
    const her = p => p && Math.abs(p.s - this.tverrStasjon) < 1e-6;
    const pr = this.resultat && (this.resultat.profiler.find(her)
      || (this.resultat.stikkrenner || []).map(x => x.snitt).find(her));
    if (!pr || !isFinite(verdi)) return;
    this.merk(hvor === 'senter' ? 'høyde i senterlinja' : 'høyde på vegkanten');

    if (hvor === 'senter') {
      const finnes = this.P.vip.find(v => Math.abs(v.s - pr.s) < 1e-6);
      // en låst høyde treffes nøyaktig – uten vertikalkurve, som et nytt punkt
      if (finnes) { finnes.z = verdi; finnes.laast = true; finnes.k = 0; }
      else this.P.vip.push({ s: pr.s, z: verdi, k: 0, laast: true });
      this.P.vip.sort((a, b) => a.s - b.s);
      this.profilEndret(false);
      this.visHoydetabell();
      return;
    }

    const fall = this.fallVed(pr.s);
    const nytt = { s: pr.s, venstre: fall.venstre, hoyre: fall.hoyre };
    /* Sidens EGEN halvbredde: vegen er ikke like brei til begge sider når en
       snuplass er lagt ut til den ene, og et fall regnet mot feil bredde gir
       feil kanthøyde tilbake. */
    const hbSide = hvor === 'venstre'
      ? (pr.halvbreddeVenstre != null ? pr.halvbreddeVenstre : pr.halvbredde)
      : (pr.halvbreddeHoyre != null ? pr.halvbreddeHoyre : pr.halvbredde);
    const helning = (pr.vegnivaa - verdi) / hbSide;
    if (hvor === 'venstre') nytt.venstre = helning; else nytt.hoyre = helning;

    const i = this.P.tverrfall.findIndex(t => Math.abs(t.s - pr.s) < 1e-6);
    if (i >= 0) this.P.tverrfall[i] = nytt; else this.P.tverrfall.push(nytt);
    this.P.tverrfall.sort((a, b) => a.s - b.s);
    this.beregn();
  },

  nullstillPunkthoyder() {
    const s = this.tverrStasjon;
    const i = this.P.tverrfall.findIndex(t => Math.abs(t.s - s) < 1e-6);
    const j = this.P.vip.findIndex(v => Math.abs(v.s - s) < 1e-6);
    const fjernHoyde = j >= 0 && this.P.vip.length > 2;
    // ingenting å sette tilbake – og ingen tom angrepost
    if (i < 0 && !fjernHoyde) { this.status('Punkthøydene her følger alt malen'); return; }
    this.merk('punkthøydene tilbake til malen');
    if (i >= 0) this.P.tverrfall.splice(i, 1);
    if (fjernHoyde) this.P.vip.splice(j, 1);
    this.profilEndret(false);
    this.beregn();
  },

  /* ---------------- høydetabell ---------------- */

  /** Høyder brukeren har last - de skal ligge i ro. */
  lasteHoyder() {
    return this.P.vip.filter(v => v.laast).map(v => ({ s: v.s, z: v.z, k: v.k }));
  },

  terrengHoyde(s) {
    if (!this.terrengProfil) return NaN;
    const { s: ss, z: zz } = this.terrengProfil;
    if (!ss.length) return NaN;
    if (s <= ss[0]) return zz[0];
    if (s >= ss[ss.length - 1]) return zz[zz.length - 1];
    let lo = 0, hi = ss.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] < s) lo = m; else hi = m; }
    const f = (s - ss[lo]) / (ss[hi] - ss[lo] || 1);
    return zz[lo] + f * (zz[hi] - zz[lo]);
  },

  visHoydetabell() {
    const tb = document.querySelector('#hoydeTabell tbody');
    if (!tb) return;
    tb.innerHTML = '';
    const V = this.P.vip;
    // det første bak slutten gir stigningen inn mot slutten – se vipTilLengde
    const forsteBak = V.reduce((m, v) => (!this.paaLinja(v) && v.s < m ? v.s : m), Infinity);
    V.forEach(v => {
      const zt = this.terrengHoyde(v.s);
      const diff = zt - v.z;                     // positiv = skjæring
      const tr = document.createElement('tr');
      if (v.laast) tr.className = 'laast';
      /* BAK LINJESLUTT: punktet står i profilen, men vegen slutter før det.
         Det slettes ikke – blir linja lengre igjen, er det med. Et endepunkt
         med profilnummeret rundet til centimeter er på slutten, ikke bak. */
      if (!this.paaLinja(v)) {
        tr.classList.add('bakslutt');
        tr.title = v.s === forsteBak
          ? 'Bak linjeslutt – gir bare stigningen inn mot slutten, som om linja fortsatte'
          : 'Bak linjeslutt – brukes ikke før linja er lengre igjen';
      }
      // høyden har tre desimaler: med steg 0,01 rundet et piltrykk den – og låste punktet
      tr.innerHTML =
        `<td><input type="number" step="1" value="${+v.s.toFixed(2)}" aria-label="Profil"></td>
         <td><input type="number" step="0.001" value="${+v.z.toFixed(3)}" aria-label="Høyde"></td>
         <td>${isFinite(zt) ? zt.toFixed(2) : '–'}</td>
         <td class="${diff >= 0 ? 'diff-skjaering' : 'diff-fylling'}">${isFinite(diff) ? (diff >= 0 ? '+' : '') + diff.toFixed(2) : '–'}</td>
         <td><input type="checkbox" ${v.laast ? 'checked' : ''}></td>
         <td><button title="Slett">×</button></td>`;
      const [fS, fZ] = tr.querySelectorAll('input[type=number]');
      const laas = tr.querySelector('input[type=checkbox]');
      /* Hver endring i tabellen kan angres – her kunne ingen av dem det. */
      /* Et felt som ikke er et tall, endrer ingenting – og legger ingen
         angrepost; feltet får tallet tilbake. */
      fS.onchange = () => {
        const ny = parseFloat(fS.value);
        if (!isFinite(ny)) { this.visHoydetabell(); return; }
        this.merk('flyttet en høyde');
        v.s = Math.max(0, Math.min(this.linje ? this.linje.lengde : ny, ny));
        this.P.vip.sort((a, b) => a.s - b.s);
        this.profilEndret(false); this.visHoydetabell();
      };
      fZ.onchange = () => {
        const ny = parseFloat(fZ.value);
        if (!isFinite(ny)) { this.visHoydetabell(); return; }
        this.merk('endret en høyde');
        v.z = ny; v.laast = true; v.k = 0;
        this.profilEndret(false); this.visHoydetabell();
      };
      laas.onchange = () => {
        this.merk(laas.checked ? 'låste en høyde' : 'låste opp en høyde');
        v.laast = laas.checked;
        // Last punkt skal treffes eksakt, og da kan det ikke ha vertikalkurve
        if (v.laast) v.k = 0;
        // låst opp: K fra feltet igjen, se «Lås ingen»
        else if (!(v.k > 0)) v.k = this.kFraFeltet();
        this.profilEndret(false);
        this.visHoydetabell();
      };
      tr.querySelector('button').onclick = () => {
        // slått opp på punktet, ikke radnummeret – tabellen kan være tegnet før en endring
        const i = this.P.vip.indexOf(v);
        if (i < 0) return;
        this.merk('slettet en høyde');
        this.P.vip.splice(i, 1); this.profilEndret(false); this.visHoydetabell();
      };
      tb.appendChild(tr);
    });

    const laste = V.filter(v => v.laast).length;
    const info = document.getElementById('hoydeinfo');
    if (info) {
      info.innerHTML = this.vprofil && V.length > 1
        ? `<div class="rad"><span>Punkt i profilen</span><span>${V.length}, ${laste} låst</span></div>
           <div class="rad"><span>Største stigning</span><span>${(this.vprofil.maksStigning(this.linje ? this.linje.lengde : undefined) * 100).toFixed(1)} %</span></div>
           <div class="rad"><span>Vertikalkurver</span><span>${this.vprofil.kurver.length}</span></div>`
        : '';
    }
    const topp = document.getElementById('hoydeToppinfo');
    if (topp) {
      topp.textContent = this.linje && this.linje.lengde > 0
        ? `Veglengde ${(this.linje.lengde * this.bakkefaktor()).toFixed(1)} m · profil 0 – ${this.linje.lengde.toFixed(0)}`
        : 'Tegn en senterlinje først';
    }
  },

  /**
   * Legger inn en høyde pa et valgt profilnummer.
   * Uten oppgitt høyde brukes den prosjekterte linjen der den ligger na,
   * sa man kan sette ned punkter langs veien og justere dem etterpa.
   */
  leggTilHoyde(s, z) {
    if (!this.linje || this.linje.lengde <= 0) return;
    const ss = Math.max(0, Math.min(this.linje.lengde, s));
    const hoyde = isFinite(z) ? z
      : (this.vprofil && this.P.vip.length > 1 ? this.vprofil.hoyde(ss) : this.terrengHoyde(ss));
    if (!isFinite(hoyde)) return;

    /* En last høyde er et punkt veien skal gjennom, ikke et knekkpunkt for
       tangentene. En vertikalkurve ville dratt linjen forbi punktet med
       A·L/8, sa den far K = 0 og treffes eksakt. */
    this.merk('la inn en høyde');
    const finnes = this.P.vip.find(v => Math.abs(v.s - ss) < 0.05);
    if (finnes) { finnes.z = +hoyde.toFixed(3); finnes.laast = true; finnes.k = 0; }
    else this.P.vip.push({ s: +ss.toFixed(2), z: +hoyde.toFixed(3), k: 0, laast: true });
    this.P.vip.sort((a, b) => a.s - b.s);
    this.profilEndret(false);
    this.visHoydetabell();
    this.settTverrStasjon(ss);
    this.status(`Høyde ${hoyde.toFixed(2)} lagt inn i profil ${ss.toFixed(0)}`);
  },

  /** Fyller tabellen med jevn avstand, med terrenghøyde der det ikke finnes noe fra før. */
  fyllHoyder(steg) {
    if (!this.linje || this.linje.lengde <= 0) return;
    const k = document.getElementById('h_retteLinjer').checked ? 0 : (parseFloat(document.getElementById('kVerdi').value) || 1);
    const gammel = this.vprofil;
    /* ALLE LÅSTE BLIR LIGGENDE. Her ble bare den første låste høyden innenfor
       et halvt steg tatt med – lå to tettere enn det, forsvant den andre uten
       et ord, og en låst høyde midt mellom to steg kunne komme med to ganger.
       Låste høyder er innmålte eller bestemte; de fylles rundt, ikke over. */
    const laste = this.P.vip.filter(v => v.laast);
    const ny = laste.slice();
    let utenHoyde = 0;
    for (let s = 0; s <= this.linje.lengde + 1e-6; s += steg) {
      const ss = Math.min(s, this.linje.lengde);
      if (laste.some(v => Math.abs(v.s - ss) < steg / 2)) { if (ss >= this.linje.lengde) break; continue; }
      const z = gammel && this.P.vip.length > 1 ? gammel.hoyde(ss) : this.terrengHoyde(ss);
      /* Uten høyde ble punktet lagt inn pa kote 0 - havflaten, midt i en veg
         som ligger pa to hundre. Da er det bedre a la vaere: profilen gar rett
         mellom knekkpunktene den har, og det er et ærligere svar enn et tall
         som ser ut som en mailing. */
      if (!isFinite(z)) { utenHoyde++; if (ss >= this.linje.lengde) break; continue; }
      ny.push({ s: +ss.toFixed(2), z: +z.toFixed(3), k, laast: false });
      if (ss >= this.linje.lengde) break;
    }
    const slutt = +this.linje.lengde.toFixed(2);
    if (!ny.some(v => Math.abs(v.s - slutt) < 1e-6)) {
      const z = gammel ? gammel.hoyde(slutt) : this.terrengHoyde(slutt);
      if (isFinite(z)) ny.push({ s: slutt, z: +z.toFixed(3), k, laast: false });
      else utenHoyde++;
    }
    if (ny.length < 2) {
      this.status('Fant ingen høyder å fylle inn – terrengmodellen mangler data her');
      return;
    }
    this.merk('fyll inn høyder');
    this.P.vip = ny.sort((a, b) => a.s - b.s);
    this.profilEndret(false);
    this.visHoydetabell();
    this.status(`${ny.length - laste.length} høyder fylt inn`
      + (laste.length ? `, ${laste.length} låste ligger der de lå` : '')
      + (utenHoyde ? `. ${utenHoyde} punkt ble hoppet over – terrengmodellen mangler data der.` : ''));
  },

  limInnHoyder() {
    const felt = document.getElementById('h_lim');
    const rader = lesHoydetabell(felt.value);
    if (!rader.length) { alert('Fant ingen profilnummer og høyder i teksten.'); return; }
    const L = this.linje ? this.linje.lengde : Infinity;
    /* HØYDENE BRUKEREN LIMER INN, LEGGES INN SOM DE ER. Her ble de bak
       linjeslutt kastet og de rett bak flyttet inn på slutten – og lå alle
       bak, ble hele tabellen tømt. En høyde bak slutten står i tabellen som
       «bak», og er med når linja blir lengre (se vipTilLengde). */
    const bak = rader.filter(r => r.s > L + VIP_SLUTTMARGIN).length;
    this.merk('limte inn høyder');
    // Innlimte høyder er punkt veien skal gjennom, sa de far ingen vertikalkurve
    this.P.vip = rader.map(r => ({ s: +r.s.toFixed(2), z: r.z, k: 0, laast: true }));
    this.beregn();
    this.visHoydetabell();
    felt.value = '';
    this.status(`La inn ${rader.length} låste høyder`
      + (bak ? ` – ${bak} ligger bak linjeslutt på ${L.toFixed(0)} m og brukes ikke før linja er lengre` : ''));
  },

  visLinjetabell() {
    const tb = document.querySelector('#ipTabell tbody');
    tb.innerHTML = '';
    /* DEN BYGDE RADIEN VED SIDEN AV DEN BESTILTE.
       Her sto bare det man hadde tastet inn. Får ikke kurven plass mellom
       naboene, bygges den mindre – og alt programmet regner på bruker den
       bygde radien. Tabellen viste da et tall som ikke fantes i vegen. */
    const bygd = this.linje && this.linje.oppnaddeRadier
      ? this.linje.oppnaddeRadier(this.P.ip.length) : [];
    const minR = (this.P.mal || {}).minRadius || 0;
    this.P.ip.forEach((pt, i) => {
      const u = Geo.tilUtm(pt.lat, pt.lon, this.sone);
      const b = bygd[i];
      let merke = '';
      if (b != null && pt.r > 0 && b < pt.r - 0.05) {
        const forLiten = minR && b < minR - 1e-6;
        merke = `<span class="bygdradius${forLiten ? ' brudd' : ''}" title="${forLiten
          ? `Bygd radius er under minstekravet på ${minR} m`
          : 'Radien du ba om fikk ikke plass – dette er kurven som faktisk bygges'}">→ ${b.toFixed(1)}</span>`;
      }
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${i + 1}</td><td>${u.y.toFixed(1)}</td><td>${u.x.toFixed(1)}</td>
                      <td><input type="number" step="5" value="${pt.r || 0}">${merke}</td>
                      <td><button title="Slett">×</button></td>`;
      /* merk() manglet på begge: en radius man skrev feil, eller et knekkpunkt
         man slettet ved et uhell, kunne ikke angres. */
      /* Et tomt eller ugyldig felt er ikke radius 0 – det gjorde svingen til et
         skarpt hjørne. Radien som sto, blir stående. 0 skrevet inn er 0. */
      tr.querySelector('input').onchange = e => {
        const ny = parseFloat(e.target.value);
        if (!Number.isFinite(ny) || ny < 0) { e.target.value = pt.r || 0; return; }
        this.merk('endret radius');
        pt.r = ny;
        this.linjeEndret();
      };
      /* SLÅTT OPP PÅ PUNKTET, IKKE RADNUMMERET. Tabellen tegnes om først når
         linja er bygd på nytt (120 ms etter), så et dobbeltklikk traff samme
         rad to ganger – og slettet to knekkpunkt, det andre et annet enn det
         man pekte på. */
      tr.querySelector('button').onclick = () => {
        const j = this.P.ip.indexOf(pt);
        if (j < 0) return;
        this.merk('slettet knekkpunkt');
        this.P.ip.splice(j, 1);
        tr.remove();
        this.linjeEndret();
      };
      tb.appendChild(tr);
    });
    const info = document.getElementById('linjeinfo');
    if (this.linje && this.linje.lengde > 0) {
      const k = this.linje.kurver.map(c =>
        `<div class="rad"><span>BC ${c.sBC.toFixed(0)} – EC ${c.sEC.toFixed(0)}</span><span>R = ${c.r.toFixed(1)} m${c.tegn > 0 ? ' venstre' : ' høyre'}</span></div>`
      ).join('');
      const flytting = (this.flyttingsliste && this.flyttingsliste.length)
        ? `<div class="rad"><span><b>Senterlinjen er flyttet sidelengs</b></span>
             <span><button class="minilenke" id="angreFlytting">Angre</button></span></div>`
        + this.flyttingsliste.map(f =>
          `<div class="rad"><span>&nbsp;&nbsp;Knekkpunkt ${f.nr}</span><span>${f.meter.toFixed(2)} m</span></div>`).join('')
        : '';
      info.innerHTML = flytting
        + `<div class="rad"><span>Lengde i kartplanet</span><span>${this.linje.lengde.toFixed(2)} m</span></div>`
        + `<div class="rad"><span>Lengde på bakken</span><span>${(this.linje.lengde * this.bakkefaktor()).toFixed(2)} m</span></div>`
        + `<div class="rad"><span>Sone</span><span>EUREF89 UTM${this.sone}</span></div>`
        + (k || '<div class="rad"><span>Ingen kurver lagt inn</span><span></span></div>')
        + this.linje.advarsler.map(a => `<div class="rad merke-varsel"><span>${a.tekst}</span><span></span></div>`).join('');
      const angre = info.querySelector('#angreFlytting');
      if (angre) angre.onclick = () => this.angreFlytting();
    } else info.innerHTML = '';
  },

  /* ---------------- lagring ---------------- */

  async lagre() {
    const navn = document.getElementById('prosjektnavn').value.trim() || 'Uten navn';
    this._konfliktLukket = null;   // Lagre er stedet der en lukket konflikt velges

    /* Skriver man et navn som alt er i bruk av et ANNET prosjekt, er det som
       regel ikke meningen a slette det. Uten dette spørsmalet forsvant det
       gamle prosjektet i det øyeblikket noen skrev navnet - og med
       autolagringen kunne det skje uten at noen trykket pa noe.

       Det er bare navnebyttet som spørres om. A lagre prosjektet under det
       navnet det alt har, er nettopp det man vil. */
    if (navn !== this._aapnetSom) {
      let finnes = null, lesefeil = null;
      try { finnes = await Lager.hent(navn); } catch (e) { lesefeil = e; }
      // fellesbasen: tilgangen fjernet eller økta ute – det tar innloggingen seg av
      if (lesefeil && Innlogging.vedFeil(lesefeil)) return;
      /* Fikk lageret ikke lest, vet vi ikke om navnet er i bruk. Her ble det
         lagret som om det ikke var det – rett over et prosjekt med samme navn. */
      if (lesefeil) {
        const ja = await this.bekreft(`Fikk ikke sjekket om «${navn}» finnes fra før (${lesefeil.message}). `
          + 'Lagre likevel – og kanskje skrive over et prosjekt med samme navn?', 'Lagre likevel');
        if (!ja) { this.status('Lagringen ble avbrutt – lageret svarte ikke'); return; }
      } else if (finnes) {
        const ja = await this.bekreft(
          `Det finnes allerede et prosjekt som heter «${navn}». Skrive over det?`,
          'Skriv over');
        if (!ja) { this.status('Lagringen ble avbrutt – velg et annet navn'); return; }
      }
    }

    this.P.navn = navn;
    const bilde = this._lagringsbilde();
    try {
      const rad = await Lager.lagre(navn, bilde.data, this._navnebytte(navn));
      // en annen har endret eller slettet det: ingenting er skrevet over, brukeren velger
      if (rad && rad.konflikt) { await this.losKonflikt(navn, rad.konflikt); return; }
      this._lagretSom = bilde.tekst;
      this._aapnetSom = navn;
      this.visLagretMerke();
      Innlogging.vedLagret(rad);
      this.status(rad && rad.reserve
        ? `Lagret «${navn}» – men bare i nettleserens reservelager. Ta en eksport til fil.`
        : rad && rad.ikkeSendt
          ? `Lagret «${navn}» på maskinen – sendes til fellesbasen når nettet er tilbake`
          : 'Lagret «' + navn + '»');
    } catch (e) {
      if (this._lagretLokaltForInnlogging(navn, e, bilde.tekst)) return;
      this.status('Kunne ikke lagre: ' + e.message);
    }
  },

  /**
   * Prosjektet slik det lagres, låst FØR lagringen går: teksten blir
   * `_lagretSom` når lagringen er ferdig, og kopien er det som skrives.
   * Her ble `_lagretSom` tatt ETTER svaret fra fellesbasen – endringer gjort
   * mens lagringen var på nettet, ble regnet som lagret og aldri skrevet.
   */
  _lagringsbilde() {
    const tekst = JSON.stringify(this.P);
    let data;
    try { data = structuredClone(this.P); } catch (e) { data = JSON.parse(tekst); }
    return { tekst, data };
  },

  /** `{gammeltNavn}` når prosjektet har fått nytt navn – i fellesbasen er det et navnebytte. */
  _navnebytte(navn) {
    return this._aapnetSom && this._aapnetSom !== navn ? { gammeltNavn: this._aapnetSom } : undefined;
  },

  /**
   * Fellesbasen sa «tilgang» eller «innlogging». Raden ligger på maskinen
   * (den skrives før den sendes), så prosjektet regnes som lagret der – og
   * sendes når man er logget inn igjen. Gir `true` når feilen er tatt hånd om.
   * `lagret` er teksten fra `_lagringsbilde()` tatt før lagringen gikk.
   */
  _lagretLokaltForInnlogging(navn, e, lagret) {
    if (!Innlogging.vedFeil(e)) return false;
    if (Fellessynk.tolkFeil(e) === 'innlogging') {
      this._lagretSom = lagret;
      this._aapnetSom = navn;
      this.visLagretMerke();
    }
    return true;
  },

  /**
   * Konflikt i fellesbasen: noen andre har lagret eller slettet prosjektet
   * etter at det ble åpnet. Ingenting er skrevet over; brukeren velger.
   * Autolagringen står så lenge dialogen er oppe (`_konfliktApen`).
   */
  async losKonflikt(navn, k) {
    /* Én dialog om gangen. To lagringer som var på vei samtidig, får samme
       konflikt; den andre skal ikke legge en ny dialog over den første (den
       første ville da aldri blitt svart). Valget i den åpne gjelder begge. */
    if (this._konfliktApen) return;
    this._konfliktApen = navn;
    this._konfliktLukket = null;
    const felt = document.getElementById('prosjektnavn');
    /* Det som lagres som kopi, låses når valget er tatt (`_lagringsbilde`). En endring
       mens kopien sendes, er fortsatt ulagret etterpå. */
    const bliKopi = (svar, bilde) => {
      this.P.navn = svar.navn;
      felt.value = svar.navn;
      this._aapnetSom = svar.navn;
      const lagret = JSON.parse(bilde.tekst);
      lagret.navn = svar.navn;
      this._lagretSom = JSON.stringify(lagret);
      this.visLagretMerke();
    };
    try {
      const valg = await Innlogging.konflikt(navn, k);
      const f = Lager.felles;
      const bilde = this._lagringsbilde();
      if (valg === 'hent') {
        // min versjon legges til side først, så hentes deres
        const kopi = await f.lagreSomNy(navn + ' (din kopi)', bilde.data);
        await f.hentFraBasen(navn);
        this._lagretSom = JSON.stringify(this.P);   // ingenting ulagret: det ligger i kopien
        await this.apne(navn);
        this.status(`Hentet ${k.endret_av || 'den andres'} versjon av «${navn}». Din ligger som «${kopi.navn}».`);
      } else if (valg === 'kopi') {
        const svar = await f.lagreSomNy(navn, bilde.data);
        // originalen er deres, ikke en usendt konflikt. Uten nett: den hentes ved neste åpning.
        try { await f.hentFraBasen(navn); } catch (e) { if (Fellessynk.tolkFeil(e) !== 'nett') throw e; }
        bliKopi(svar, bilde);
        this.status(`Lagret som «${svar.navn}» – «${navn}» er den andres versjon`);
      } else if (valg === 'gjenopprett') {
        await f.glemKonflikt(navn);
        const svar = await f.lagreSomNy(navn, bilde.data);   // navnet er ledig etter myk sletting
        bliKopi(svar, bilde);
        this.status(`Gjenopprettet «${svar.navn}» med dine endringer`);
      } else {
        // autolagringen tar ikke dialogen opp igjen etter hver endring – det gjør Lagre
        this._konfliktLukket = navn;
        this.status(`Ikke lagret – «${navn}» er endret av en annen. Trykk Lagre for å velge.`);
      }
    } catch (e) {
      if (!Innlogging.vedFeil(e)) this.status('Kunne ikke lagre: ' + ((e && e.message) || e));
    } finally {
      this._konfliktApen = null;
      Innlogging.oppdaterMerke();
    }
  },
  _konfliktApen: null,
  _konfliktLukket: null,     // navnet der konfliktdialogen ble lukket uten valg

  /* ---------------- lagres av seg selv ----------------
     En prosjektfil holder det som ble lagret. Den kan ikke holde det man
     glemte a lagre - og det var lett a glemme: bade «Apne» og «Ny» byttet
     prosjekt uten a spørre, sa alt siden forrige lagring var borte. Det sa
     ut som om fila ikke tok vare pa punktene.

     Na lagres det av seg selv et par sekunder etter siste endring, sa lenge
     prosjektet har fatt et navn. Og skulle noe likevel ikke vaere lagret,
     blir man spurt før det byttes. */

  _lagretSom: '',
  _aapnetSom: null,          // navnet prosjektet ligger lagret under
  _autolagring: null,
  /* Teller opp mens noe annet enn brukeren rører prosjektet - nettlesertesten
     legger inn punkt og fjerner dem igjen, og de skal ikke bli lagret
     underveis. Uten dette skrev testen sine egne endringer inn i prosjektet
     den lante. */
  autolagringPause: 0,

  /** Har prosjektet noe i det hele tatt – en veglinje, en tomt, innmålte rør eller en tegning? */
  harInnhold() {
    if (!this.P) return false;
    /* En tegning er innhold: et prosjekt med bare tegninger i ble ellers aldri
       autolagret, og man ble ikke spurt før det ble byttet bort. */
    if ((this.P.tegninger || []).length) return true;
    if (!this.P.anlegg) return false;
    /* Uten rørene her ble et prosjekt med bare rør aldri autolagret: det så
       tomt ut, og alt man hadde importert og rettet ventet på en lagring som
       ikke kom. */
    return this.P.anlegg.some(a => this._harGeometri(a));
  },

  harUlagret() {
    if (!this.P) return false;
    /* Her sto det `P.ip.length > 0`. En tomt har ingen knekkpunkt, sa et
       prosjekt med bare en tomt i meldte at det ikke var noe a lagre - og ble
       aldri autolagret. Alt man hadde tegnet la da og ventet pa en lagring som
       ikke kom. */
    if (!this._lagretSom) return this.harInnhold();
    return JSON.stringify(this.P) !== this._lagretSom;
  },

  planleggAutolagring() {
    clearTimeout(this._autolagring);
    /* Star lagringen pa vent, skal det ikke planlegges noe heller. Ellers
       overlever tidtakeren pausen og fyrer etterpa - med den tilstanden som
       tilfeldigvis star da. Nettlesertesten laner prosjektet og legger det
       tilbake, men en tidtaker fra midt i testen rakk a lagre mellomtilstanden
       etterpa, og demoen endret seg uten at noen hadde rørt den. */
    if (this.autolagringPause > 0) return;
    this._autolagring = setTimeout(() => this.autolagre(), 2000);
  },

  /* Én autolagring om gangen: en ny som kommer mens den forrige sender, venter
     på den i stedet for å sende det samme ved siden av. Er noe endret mens den
     forrige sendte, lagres det én gang til når den er ferdig – ellers ventet
     endringen på neste tastetrykk, og på dårlig nett kunne det bli lenge. */
  autolagre() {
    if (this._autolagrer) {
      if (!this._autolagreIgjen) {
        const forrige = this._autolagrer;
        const igjen = forrige.then(() => {}, () => {}).then(() => {
          if (this._autolagreIgjen === igjen) this._autolagreIgjen = null;
          return this.harUlagret() ? this.autolagre() : undefined;
        });
        this._autolagreIgjen = igjen;
      }
      return this._autolagreIgjen;
    }
    const p = this._autolagre();
    this._autolagrer = p;
    const ferdig = () => { if (this._autolagrer === p) this._autolagrer = null; };
    p.then(ferdig, ferdig);
    return p;
  },
  _autolagrer: null,
  _autolagreIgjen: null,

  async _autolagre() {
    if (this.autolagringPause > 0) return;
    // en konflikt venter på brukerens valg – da lagres det ikke ved siden av
    if (this._konfliktApen) return;
    if (!this.P || !this.harUlagret()) return;
    /* NAVNET ER PROSJEKTETS, IKKE FELTETS. Her ble feltet lest – også midt i
       skrivingen: «Veg Ydes» ble et eget prosjekt to sekunder etter siste
       tastetrykk. Prosjektet får navnet når feltet er ferdig (change). */
    const navn = String(this.P.navn || '').trim();
    // et prosjekt uten navn har brukeren ikke bestemt seg for enna
    if (!navn || navn === 'Nytt prosjekt') return;
    // konfliktdialogen ble lukket uten valg: venter på Lagre, ikke på neste endring
    if (this._konfliktLukket === navn) return;
    /* Her sto `!(this.P.ip || []).length`. En tomt har ingen knekkpunkt, så
       P.ip er alltid tom og autolagringen returnerte alltid tidlig – på en tomt
       lagret den bokstavelig talt aldri. `harUlagret()` hadde nøyaktig samme
       feil og ble rettet, men denne linja ble ikke med, så «ulagret»-merket på
       Lagre-knappen slo av og på som normalt. Det så trygt ut. Trykte man ikke
       Lagre selv, var tomta borte ved neste omlasting. */
    if (!this.harInnhold()) return;

    /* Autolagringen skal aldri skrive over noe annet enn seg selv. Skriver
       brukeren et navn som alt er i bruk, ma det gaa om Lagre-knappen, der det
       blir spurt. Ellers kunne et prosjekt forsvinne uten at noen trykket pa
       noe i det hele tatt. */
    if (navn !== this._aapnetSom) {
      let finnes = null;
      // fikk lageret ikke lest, vet vi ikke om navnet er i bruk – da lagres det ikke av seg selv
      try { finnes = await Lager.hent(navn); } catch (e) {
        if (Innlogging.vedFeil(e)) return;
        this.status(`Lagret ikke automatisk – fikk ikke sjekket om «${navn}» finnes fra før (${e.message})`);
        return;
      }
      if (finnes) {
        this.status(`«${navn}» finnes fra før – trykk Lagre for å skrive over`);
        return;
      }
    }

    this.P.navn = navn;
    const bilde = this._lagringsbilde();
    try {
      const rad = await Lager.lagre(navn, bilde.data, this._navnebytte(navn));
      if (rad && rad.konflikt) { await this.losKonflikt(navn, rad.konflikt); return; }
      this._lagretSom = bilde.tekst;
      this._aapnetSom = navn;
      this.visLagretMerke();
      Innlogging.vedLagret(rad);
      if (rad && rad.reserve) {
        this.status('Databasen tok ikke imot – lagret i reservelageret. Ta en eksport til fil.');
      } else if (rad && rad.ikkeSendt) {
        this.status(`Lagret «${navn}» på maskinen – sendes til fellesbasen når nettet er tilbake`);
      }
    } catch (e) {
      if (this._lagretLokaltForInnlogging(navn, e, bilde.tekst)) return;
      this.status('Klarte ikke lagre automatisk: ' + e.message);
    }
  },

  visLagretMerke() {
    const k = document.getElementById('knappLagre');
    if (!k) return;
    const ulagret = this.harUlagret();
    k.classList.toggle('ulagret', ulagret);
    k.title = ulagret ? 'Det er endringer som ikke er lagret' : 'Alt er lagret';
    // på telefonen ligger Lagre inne i ☰ – da er det ☰ som må vise prikken
    const meny = document.getElementById('knappMeny');
    if (meny) meny.classList.toggle('harulagret', ulagret);
    if (Lager.felles) Innlogging.merkeSnart();   // «ikke sendt» står ved siden av (telles når det er stille)
    else { const s = document.getElementById('knappSky'); if (s) s.classList.add('skjult'); }   // ☁ bare innlogget
  },

  async apneDialog() {
    let liste;
    try { liste = await Lager.liste(); }
    catch (e) {
      if (!Innlogging.vedFeil(e)) this.status('Fikk ikke hentet prosjektlista: ' + ((e && e.message) || e));
      return;
    }
    const felles = !!Lager.felles;
    // uten nett er lista den lokale kopien på maskinen (også det som alt er sendt)
    const utenNett = felles && (!!liste.utenNett || liste.some(p => p.utenNett));
    /* I fellesbasen: hvem som lagret sist. En rad som ikke er sendt, har bare
       bruker-id-en på maskinen – den får merket i stedet. */
    const under = p => {
      const tid = new Date(p.endret).toLocaleString('nb-NO');
      if (!felles) return tid;
      if (p.ikkeSendt) return `${tid} <span class="ikkesendt-merke">Ikke sendt</span>`;
      if (p.utenNett) return `${tid} <span class="ikkesendt-merke">Uten nett – lokal kopi</span>`;
      return p.endretAv ? `${tid} · ${escapeHtml(p.endretAv)}` : tid;
    };
    const innhold = document.getElementById('dialoginnhold');
    document.getElementById('dialogtittel').textContent = felles ? 'Prosjekter i skyen' : 'Prosjekter';
    innhold.innerHTML = `
      <div class="dialogverktoy">
        <button class="knapp" id="dlgImport">Importer fil…</button>
        <button class="knapp" id="dlgEksportAlle">Eksporter alle</button>
        <input type="file" id="dlgFil" accept=".json" hidden multiple>
      </div>
      ${liste.length
        ? liste.map(p => `<div class="rad">
            <span data-navn="${escapeAttr(p.navn)}">${escapeHtml(p.navn)}<br><small style="color:#97a5b6">${under(p)}</small></span>
            <button class="knapp" data-eksport="${escapeAttr(p.navn)}">Eksporter</button>
            <button class="knapp" data-slett="${escapeAttr(p.navn)}">Slett</button>
          </div>`).join('')
        : '<p class="tomtekst">Ingen lagrede prosjekter ennå.</p>'}
      <p class="notis" style="margin-top:12px">${utenNett
        ? 'Uten nett – lista viser kopiene på denne maskinen. Det andre har lagret siden, kommer når nettet er tilbake.'
        : felles
        ? 'Prosjektene ligger i fellesbasen. Alle med tilgang ser dem.'
        : `Prosjektene ligger i nettleseren på denne maskinen.
      Eksporter en fil for å ta med prosjektet til en annen maskin eller ta sikkerhetskopi.`}</p>`;

    innhold.querySelectorAll('[data-navn]').forEach(el => { el.onclick = () => this.apne(el.dataset.navn); });
    // hentingen kan feile (se Lager.hent) – da sies det, ikke bare ingenting
    innhold.querySelectorAll('[data-eksport]').forEach(el => {
      el.onclick = async () => {
        try { await Lager.eksporter(el.dataset.eksport); }
        catch (e) { this.status(`Klarte ikke hente «${el.dataset.eksport}» – det er ikke eksportert: ${e.message}`); }
      };
    });
    innhold.querySelectorAll('[data-slett]').forEach(el => {
      el.onclick = async () => {
        const navn = el.dataset.slett;
        document.getElementById('dialog').classList.add('skjult');
        if (!await this.bekreft(`Slette prosjektet «${navn}»? Dette kan ikke angres.`, 'Slett')) {
          return this.apneDialog();
        }
        // i fellesbasen kan slettingen svikte (uten nett, endret av en annen) – det sies
        try { await Lager.slett(navn); }
        catch (e) {
          if (!Innlogging.vedFeil(e)) this.status(`Slettet ikke «${navn}»: ${(e && e.message) || e}`);
          return;
        }
        /* DET ÅPNE PROSJEKTET: navnet og lagret-tilstanden må bort med det.
           Her ble de stående, og neste autolagring la prosjektet inn igjen –
           to sekunder etter «Dette kan ikke angres». Det som står oppe, blir
           stående, uten navn; det lagres ikke før det får et. */
        if (navn === this._aapnetSom || navn === this.P.navn) {
          this._aapnetSom = null;
          this._konfliktLukket = null;
          this._lagretSom = '';
          this.P.navn = 'Nytt prosjekt';
          document.getElementById('prosjektnavn').value = this.P.navn;
          this.visLagretMerke();
          this.status(`«${navn}» er slettet. Det som står oppe, er ikke lagret – gi det et navn for å lagre det.`);
        }
        this.apneDialog();
      };
    });
    const fil = innhold.querySelector('#dlgFil');
    innhold.querySelector('#dlgImport').onclick = () => fil.click();
    innhold.querySelector('#dlgEksportAlle').onclick = async () => {
      let svar;
      // med mange tegninger kan fila bli for stor for minnet (nettbrett) – det skal sies, ikke svelges
      try { svar = await Lager.eksporterAlle(); }
      catch (e) { this.status('Klarte ikke eksportere alle prosjektene: ' + ((e && e.message) || e)); return; }
      const { antall, mangler } = svar;
      if (!antall && mangler.length) {
        this.status(`Ingen av de ${mangler.length} prosjektene lot seg hente – det er ikke laget noen fil`);
        return;
      }
      this.status(`Eksporterte ${antall} prosjekt`
        + (mangler.length ? ` – ${mangler.length} lot seg ikke hente og er ikke med: ${mangler.join(', ')}` : ''));
    };
    fil.onchange = async () => {
      const lagt = [], feil = [];
      for (const f of fil.files) {
        try {
          const svar = await Lager.importer(f);
          lagt.push(...svar);
          for (const m of (svar.feil || [])) feil.push(`${f.name} – ${m}`);
        } catch (e) { feil.push(`${f.name}: ${e.message}`); }
      }
      // det som ble lagt inn, står i lista – også når noe annet feilet
      if (lagt.length) await this.apneDialog();
      if (feil.length) {
        alert((lagt.length ? `Importerte ${lagt.join(', ')}.\n\n` : '') + 'Dette ble ikke lagt inn:\n' + feil.join('\n'));
      } else if (lagt.length) this.status(`Importerte ${lagt.join(', ')}`);
    };
    document.getElementById('dialog').classList.remove('skjult');
  },

  async apne(navn) {
    /* Autolagringen venter mens prosjektet hentes og det spørres. Den rakk
       ellers å skrive endringene som skulle forkastes – også mens fila ble
       lest, før spørsmålet kom – og de var tilbake ved neste omlasting.
       Blir prosjektet stående, fortsetter den. */
    clearTimeout(this._autolagring);
    const fortsett = () => { if (this.harUlagret()) this.planleggAutolagring(); };
    let d;
    try {
      d = await Lager.hent(navn);
    } catch (e) {
      if (Innlogging.vedFeil(e)) { fortsett(); return; }
      this.status('Klarte ikke åpne «' + navn + '»: ' + e.message);
      fortsett();
      return;
    }
    if (!d) { this.status('Fant ikke prosjektet «' + navn + '»'); fortsett(); return; }

    /* Star det igjen noe ulagret, ma det bli lagret eller uttrykkelig
       forkastet. Uten dette forsvant alt siden forrige lagring i det
       øyeblikket man apnet et annet prosjekt.

       Bare nar det er brukeren som apner. Er det programmet selv - som under
       nettlesertesten - er det ingen a spørre, og spørsmalet ble staende og
       vente pa et klikk som aldri kom. */
    if (this.autolagringPause === 0 && this.harUlagret()) {
      if (navn === this._aapnetSom) {
        /* DET SAMME PROSJEKTET: å åpne det er å gå tilbake til det som er
           lagret. Her ble det ikke spurt i det hele tatt – vakten gjaldt bare
           et annet navn – og den lagrede versjonen ble lagt over endringene,
           høydene også. Nå spørres det, og et nei lar alt stå.
           Det er navnet det ligger lagret under som avgjør – et nytt prosjekt
           som bare heter det samme, er et annet prosjekt. */
        const ja = await this.bekreft(
          `«${navn}» har endringer som ikke er lagret. Gå tilbake til det som er lagret, og forkaste dem?`,
          'Forkast endringene');
        if (!ja) { fortsett(); return; }
      } else {
        await this.autolagre();
        if (this.harUlagret()) {
          const ja = await this.bekreft(
            `«${this.P.navn}» har endringer som ikke er lagret. Åpne «${navn}» likevel?`,
            'Åpne uten å lagre');
          if (!ja) { fortsett(); return; }
        }
      }
    }
    this.tomPaneler();       // alt fra forrige prosjekt ma bort først
    /* Setteren pa `P` klargjør prosjektet: pakker inn gamle filer som ett
       veganlegg og setter opp vinduene inn i det aktive anlegget. Den fyller
       ogsa ut malen med standardverdier per anlegg - en vegmal for en veg, en
       tomtemal for en tomt. Derfor skal malen ikke slas sammen her; en tomt
       ville da fatt vegens felt tredd nedover seg. */
    this.P = this.moderniserProsjekt(Object.assign(this.nyttProsjekt(), d));
    /* «UBESTEMT» SKAL IKKE OVERLEVE EN ÅPNING.
       Flagget slettes med `delete` når man velger type, så det finnes ikke i
       den lagrede fila – og `Object.assign(nyttProsjekt(), d)` legger da inn
       standardverdien `true` igjen. Prosjektet kom altså opp som «ubestemt»
       selv om det var fullt av tegnet geometri, og da viser programmet boksen
       «Hva skal du regne på?». Trykker man der, bytter `velgAnleggstype` ut
       hele det aktive anlegget – målt: en tomt med 5 852 m³ skjæring ble til
       null på ett klikk. Kommentaren ved standardverdien sier uttrykkelig at
       flagget skal forsvinne når man åpner en fil; her er det. */
    delete this.P.ubestemt;
    /* OG BOKSEN MÅ TEGNES PÅ NYTT. Setteren over viste den mens prosjektet
       ennå sto som ubestemt, og den skjules bare når den tegnes. Et prosjekt
       uten noe tegnet ennå kom ellers opp med «Ny tomt», «Ny veg», «Velg fra
       fil» og skylista hengende over seg, selv om prosjektet var åpent. */
    this.visAnleggsvalg();
    this.P.faktorer = Object.assign({}, StandardFaktorer, d.faktorer || {});
    this.P.fjell = Object.assign({ modus: 'dybde', standarddybde: 0.5, standardkote: null, rekkevidde: 60, strekninger: [], punkter: [], soner: [] }, d.fjell || {});
    if (!Number.isFinite(this.P.fjell.standardkote)) this.P.fjell.standardkote = null;
    if (this.P.fjell.modus !== 'kote') this.P.fjell.modus = 'dybde';
    document.getElementById('prosjektnavn').value = this.P.navn;
    document.getElementById('dialog').classList.add('skjult');
    this.visAnleggsvelger();
    this._terrengnokkel = '';
    this._lagretSom = JSON.stringify(this.P);   // nettopp hentet - alt er lagret
    this._aapnetSom = this.P.navn;              // navnet det ligger lagret under
    this._konfliktLukket = null;                // åpnet på nytt: autolagringen går igjen
    this.visLagretMerke();
    /* Tegningene leses fra Tegningslager og legges i kartet. Ikke ventet på:
       prosjektet står klart, og tegningene kommer når de er lest
       (`TegningUI.klar`). */
    TegningUI.vis(this.P);
    // historikken hører til ett prosjekt - Angre skal ikke føre deg til det forrige
    this.tomHistorikk();
    /* Tegningsbyte som ingen prosjekt bruker lenger, ryddes nå (angrelista er
       tom). Ikke ventet på, og den sletter ingenting når den er i tvil. */
    TegningUI.ryddLager().catch(() => { /* neste gang */ });
    this.malTilSkjema();
    await this.oppdater();
    if (this.erRor()) { if (Kart.zoomTilRor) Kart.zoomTilRor(); } else Kart.zoomTilLinje();
    /* Sies ETTER oppdateringen, sa meldingen ikke blir overskrevet av
       statuslinjene beregningen legger ut underveis. */
    if (this.P.utskiftingErNy) {
      this.status('Dette prosjektet er lagret før masseutskiftingen fantes. '
        + 'Nå graves alt under vegkroppen ned til fjell – kubikken er høyere enn '
        + 'den var. Skru av «Masseutskifting ned til fjell» i malen for de gamle tallene.');
    }
    /* Makin-anleggene hentes på nytt når prosjektet åpnes (brukerens ønske).
       Ikke ventet på: prosjektet står klart med det som var lagret, og
       hentingen legger seg inn når Makin har svart. */
    MakinUI.vedApning();
  },

  /* Tomt3d.tegn() returnerer sjølv med ein gong når panelet er skjult, så
     den kostar ingenting når nokon ikkje ser på 3D. */
  tegnAlt() {
    Kart.tegn(); Lengdeprofil.tegn(); Tverrprofil.tegn(); Tomteprofil.tegn(); Tomt3d.tegn(); Veg3d.tegn();
    if (typeof Rorprofil !== 'undefined') Rorprofil.tegn();
    if (typeof Ror3d !== 'undefined') Ror3d.tegn();
  },

  /**
   * Et tomt, nytt prosjekt i stedet for det som står oppe – uten å spørre.
   * Den som kaller, har tatt vare på det som sto (Ny spør først; et bytte av
   * bruker i fellesbasen har lagret det under den forrige brukeren).
   */
  startNytt() {
    /* Vegmalen tas med til neste veg. Star en tomt oppe, peker `P.mal` pa
       tomtemalen, og den ville blitt tredd nedover den nye vegen. */
    const vegen = this.P && this.P.anlegg && this.P.anlegg.find(a => a.type === 'veg');
    const mal = Object.assign({}, vegen ? vegen.mal : StandardMal);
    clearTimeout(this._autolagring);
    this.P = this.nyttProsjekt();
    this.P.anlegg[0].mal = mal;
    this.tomPaneler();
    this.tomHistorikk();
    this._lagretSom = '';
    this._aapnetSom = null;             // et nytt prosjekt eier ingen navn enna
    this._konfliktLukket = null;
    Kart.tegn();
    TegningUI.vis(this.P);              // tegningene fra det forrige prosjektet ut av kartet
    document.getElementById('prosjektnavn').value = this.P.navn;
    this.malTilSkjema();
    this.visLagretMerke();
  },

  /* ---------------- knapper og felt ---------------- */

  koblingerUI() {
    const id = x => document.getElementById(x);

    id('prosjektnavn').onchange = e => { this.P.navn = e.target.value; };
    id('knappLagre').onclick = () => this.lagre();
    id('knappApne').onclick = () => this.apneDialog();
    id('dialogLukk').onclick = () => id('dialog').classList.add('skjult');
    id('knappNy').onclick = async () => {
      /* VENTENDE AUTOLAGRING KJØRES FØRST, som når et annet prosjekt åpnes.
         Her ble tidtakeren stående: det man hadde gjort de siste to
         sekundene, ble aldri lagret – eller lagret etterpå, over det nye. */
      clearTimeout(this._autolagring);
      if (this.autolagringPause === 0 && this.harUlagret()) await this.autolagre();
      /* Her sto det `P.ip.length`. Et prosjekt med bare en tomt i ble derfor
         kastet uten a spørre - man trykket «Ny» og tomta var borte. */
      if (this.harInnhold()) {
        const ja = await this.bekreft(
          'Starte på et nytt prosjekt? Det du har tegnet nå forsvinner hvis det ikke er lagret.',
          'Nytt prosjekt');
        if (!ja) return;
      }
      this.startNytt();
      id('prosjektnavn').select();
      // Uten dette blir man staende i redigeringsmodus og far ikke satt et
      // eneste punkt, uten at noe forteller hvorfor.
      Kart.settModus('tegn');
      this.status('Nytt prosjekt – klikk i kartet for å tegne senterlinjen. Dobbeltklikk for å avslutte.');
    };
    id('knappRapport').onclick = () => this.alleAnlegg()
      ? Rapport.apneProsjektrapport() : Rapport.apneRapport();
    id('knappPdf').onclick = () => this.alleAnlegg()
      ? Pdfrapport.lagProsjekt() : Pdfrapport.lag();

    /* «Foreslå profil» kunne ikke angres – og uten terreng la den en tom
       profil inn. Nå merkes det bare når det er et forslag å legge inn. */
    id('knappForeslaProfil').onclick = () => {
      const forslag = this.profilforslag();
      if (forslag.length < 2) {
        this.status('Fant ikke terreng langs linja – det ble ikke noe forslag, og høydene står som de var');
        return;
      }
      this.merk('foreslo profil');
      this.P.vip = forslag;
      this.beregn(); this.visHoydetabell();
    };
    id('knappRettOpp').onclick = () => this.rettOpp();
    id('knappGjorLovlig').onclick = () => this.gjorLovlig();
    id('knappBalanser').onclick = () => this.balanser();
    if (id('h_flyttOpp')) {
      /* Tallet leses som et POSITIVT antall meter, og knappen bestemmer
         retningen. Skrev man -0,5 og trykket «Senk», ville vegen gått opp. */
      const meter = () => Math.abs(parseFloat(id('h_flyttTall').value));
      id('h_flyttOpp').onclick = () => this.flyttProfil(meter());
      id('h_flyttNed').onclick = () => this.flyttProfil(-meter());
    }
    id('knappOptimaliser').onclick = () => this.optimaliser();
    if (id('knappUtenSprengning')) id('knappUtenSprengning').onclick = () => this.rettOpp('sprengning');
    if (id('tm_utenSprengning')) id('tm_utenSprengning').onclick = () => this.sprengfriTomt();
    /* MASSEUTSKIFTING AV OG PÅ, DER MAN REGNER. Bryteren sto bare i Tomtemal,
       mellom tjue tallfelt, og ble ikke funnet når grunnen var god nok –
       for eksempel på en fylling som er kjørt på og komprimert. Knappen er den
       samme innstillingen (`mal.utskifting`), og skjemaet følger med. */
    if (id('tm_utskifting')) id('tm_utskifting').onclick = () => {
      if (!this.erTomt()) return;
      this.merk('masseutskifting ' + (this.P.mal.utskifting ? 'av' : 'på'));
      this.P.mal.utskifting = !this.P.mal.utskifting;
      this.tomtemalTilSkjema();
      this.visUtskiftingKnapp();
      this.tomtEndret();
      this.status(this.P.mal.utskifting
        ? 'Masseutskifting på: løsmassen under tomta graves ut ned til fjell og fylles igjen.'
        : 'Masseutskifting av: tomta bygges på grunnen som ligger der.');
    };
    /* HVOR LANGT NED. Ikke alle tomter skal renskes til fjell – er den delvis
       byggeklar, holder det å skifte ut den øverste meteren. Samme innstilling
       som `utskiftingDybde` i Tomtemal. */
    if (id('tm_utskiftingDybde')) id('tm_utskiftingDybde').onchange = (e) => {
      if (!this.erTomt()) return;
      const d = Math.max(0, parseFloat(e.target.value) || 0);
      this.merk('utskiftingsdybde');
      this.P.mal.utskiftingDybde = d;
      this.tomtemalTilSkjema();
      this.visUtskiftingKnapp();
      this.tomtEndret();
      this.status(d > 0
        ? `Masseutskifting ${Rapport.tall(d, 1)} m ned – ikke ned til fjell. Det som ligger under, blir liggende.`
        : 'Masseutskifting ned til fjell.');
    };
    /* K settes pa knekkpunktene som far bestemme seg selv - ikke pa de laste.
       En last høyde har K=0 nettopp fordi veglinjen skal ga nøyaktig gjennom
       den, slik det ogsa star i teksten over høydetabellen. Med K=2 pa et last
       punkt bøyer kurven av fra høyden brukeren har bestemt, og avviket blir
       A·L/8 - fort en halv meter. */
    id('kVerdi').onchange = e => {
      const k = parseFloat(e.target.value);
      if (!isFinite(k)) return;
      this.merk('K-verdi');
      let laste = 0;
      this.P.vip.forEach(v => { if (v.laast) laste++; else v.k = k; });
      this.profilEndret(false);
      if (laste) this.status(`${laste} låste høyder beholder K=0 – veglinjen går nøyaktig gjennom dem`);
    };

    // Alle malfeltene
    document.querySelectorAll('#fane-mal input, #fane-mal select, #fane-grunn input, #fane-grunn select').forEach(el => {
      if (el.closest('.minitabell')) return;
      el.addEventListener('change', () => {
        /* Malen kan angres – her kunne den ikke det. Veiklassen har sin egen
           (velgVeiklasse), og to angreposter for ett valg er én for mye. */
        if (el.id !== 'm_veiklasse') this.merk('endret malen');
        this.skjemaTilMal();
        if (el.id === 'g_fjellmodus' || el.id === 'g_standardkote') {
          this.visFjellmodus();
          this.visSonderinger();
          const k = this.aktivFjellkote();
          if (el.id === 'g_fjellmodus' && this.P.fjell.modus === 'kote' && k === null) {
            this.status('Skriv inn koten fjellet ligger på – til da gjelder dybden.');
          } else if (k !== null) {
            this.status(`Fjellet ligger på kote ${Rapport.tall(k, 2)}: alt over er løsmasse, alt under er fjell.`);
          } else {
            this.status(`Fjellet ligger ${Rapport.tall(this.P.fjell.standarddybde, 2)} m under terrenget der ingen fjellpunkter gjelder.`);
          }
        }
        // bredden brukeren skrev, gjelder når en veiklasse som krever mindre velges – se malFraVeiklasse
        if (el.id === 'm_vegbredde' && !this.erRor() && !this.erTomt()
            && Number.isFinite(this.P.mal.vegbredde)) this.P.mal.vegbreddeBestilt = this.P.mal.vegbredde;
        this._terrengnokkel = ''; this.planlegg(50);
      });
    });
    id('knappNullstillMal').onclick = () => {
      this.merk('nullstilte malen');
      this.P.mal = Object.assign({}, StandardMal);
      this.P.faktorer = Object.assign({}, StandardFaktorer);
      this.malTilSkjema(); this.planlegg(30);
    };
    // Veiklasse
    this.fyllVeiklassevalg();
    id('m_veiklasse').onchange = e => this.velgVeiklasse(e.target.value);

    // Punkthøyder i tverrprofilet
    for (const [felt, hvor] of [['tp_venstre', 'venstre'], ['tp_senter', 'senter'], ['tp_hoyre', 'hoyre']]) {
      id(felt).onchange = e => this.settPunkthoyde(hvor, parseFloat(e.target.value));
    }
    id('tp_nullstill').onclick = () => this.nullstillPunkthoyder();

    // Høydetabellen
    id('h_fyll').onclick = () => this.fyllHoyder(Math.max(1, parseFloat(id('h_steg').value) || 5));
    /* «Lås alle» gir K = 0, som låsing i tabellen gjør: teksten over tabellen
       lover at veglinja går nøyaktig gjennom en låst høyde, og med en kurve i
       punktet gikk den A·L/8 forbi. Begge knappene kan angres, og vegen regnes
       på nytt – her ble bare lengdeprofilen tegnet om. */
    id('h_laasAlle').onclick = () => {
      this.merk('låste alle høydene');
      this.P.vip.forEach(v => { v.laast = true; v.k = 0; });
      this.profilEndret(false); this.visHoydetabell();
      this.status('Alle høydene er låst – veglinja går nøyaktig gjennom dem, uten vertikalkurver');
    };
    /* En høyde som låses opp, får K-verdien fra feltet igjen. Låsen satte
       K = 0, og her ble den stående: etter «Lås alle» og «Lås ingen» hadde
       ingen knekkpunkt kurve, og hvert brudd ble meldt som en knekk. */
    id('h_laasIngen').onclick = () => {
      this.merk('låste opp alle høydene');
      const k = this.kFraFeltet();
      this.P.vip.forEach(v => {
        if (v.laast && !(v.k > 0)) v.k = k;
        v.laast = false;
      });
      this.profilEndret(false); this.visHoydetabell();
    };
    id('h_limInn').onclick = () => this.limInnHoyder();
    id('h_tomTabell').onclick = async () => {
      if (!await this.bekreft('Fjerne alle innlagte høyder og lage nytt forslag fra terrenget?', 'Tøm tabellen')) return;
      this.merk('tømte høydetabellen');
      this.P.vip = [];
      if (this.terrengProfil) this.lagProfilforslag();
      this.beregn(); this.visHoydetabell();
    };
    const nyHoyde = () => {
      const sFelt = id('h_nyS'), zFelt = id('h_nyZ');
      const s = sFelt.value === '' ? (this.tverrStasjon || 0) : parseFloat(sFelt.value);
      this.leggTilHoyde(s, parseFloat(zFelt.value));
      sFelt.value = ''; zFelt.value = '';
      sFelt.focus();
    };
    id('h_nyRad').onclick = nyHoyde;
    for (const f of ['h_nyS', 'h_nyZ']) {
      id(f).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nyHoyde(); } });
    }
    id('h_retteLinjer').onchange = e => {
      const k = e.target.checked ? 0 : (parseFloat(id('kVerdi').value) || 1);
      this.merk(e.target.checked ? 'rette linjer mellom høydene' : 'vertikalkurver på');
      // laste høyder star med K=0 - de skal treffes nøyaktig
      this.P.vip.forEach(v => { if (!v.laast) v.k = k; });
      this.profilEndret(false); this.visHoydetabell();
    };

    id('knappNyStrekning').onclick = () => {
      this.merk('ny fjellstrekning');
      const L = this.linje ? this.linje.lengde : 100;
      this.P.fjell.strekninger.push({ fra: 0, til: Math.round(L), dybde: this.P.fjell.standarddybde });
      this.visStrekninger(); this.grunnEndret();
    };

    /* «Gjelder: dette anlegget / alle i prosjektet» styrer HVER eksportknapp.
       Alternativet var et eget sett samleknapper ved siden av – fjorten knapper
       der sju holder, og to kolonner som er like helt til man leser dem. */
    for (const b of document.querySelectorAll('#eksportomfang [data-omfang]')) {
      b.onclick = () => this.settEksportomfang(b.dataset.omfang);
    }
    for (const [knapp, format] of [['knappEksportKof', 'kof'], ['knappEksportIcon', 'icon'], ['knappEksportMakin', 'makin'],['knappEksportLandxml', 'landxml'],
    ['knappEksportSosi', 'sosi'], ['knappEksportDxf', 'dxf']]) {
      id(knapp).onclick = () => this.alleAnlegg()
        ? Rapport.eksporterAlle(format) : Rapport.eksporter(format);
    }
    id('knappEksportStikning').onclick = () => this.alleAnlegg()
      ? Rapport.eksporterCsvAlle('stikning') : Rapport.eksportStikning();
    id('knappEksportMasser').onclick = () => this.alleAnlegg()
      ? Rapport.eksporterCsvAlle('masser') : Rapport.eksportMasser();
    id('knappEksportGeojson').onclick = () => this.alleAnlegg()
      ? Rapport.eksporterAlle('geojson') : Rapport.eksportGeojson();
    id('knappEksportRutenett').onclick = () => this.alleAnlegg()
      ? Rapport.eksporterCsvAlle('rutenett') : Rapport.eksportRutenett();
    id('knappEksportRorkart').onclick = () => RorkartUI.apne();
    id('knappEksportGemini').onclick = async () => {
      if (this.alleAnlegg()) {
        // fila er for ett innmålt røranlegg: det man står i, eller det eneste
        const innmalt = this.P.anlegg.filter(a => a.type === 'ror' && a.ror && !a.ror.plan);
        const aktivt = innmalt.find(a => a.id === this.P.aktivt);
        if (!aktivt && innmalt.length !== 1) {
          Rapport.eksportsvar('Til Gemini VA lages for ett innmålt røranlegg – velg det i anleggslista, så «Dette anlegget».', true);
          return;
        }
        this.settEksportomfang('dette');
        if (!aktivt) {
          this.byttAnlegg(innmalt[0].id);
          // utregningen av det nye anlegget går for seg selv; skjemaet trenger den
          for (let i = 0; i < 100 && !this.resultat; i++) await new Promise(r => setTimeout(r, 100));
        }
      }
      GeminiUI.apne();
    };
    id('verktoyRorKart').onclick = () => RorkartUI.apne();
    id('knappKontroller').onclick = () => this.kontrollerHoyder();

    /* Stor visning. Panelene tegner seg sjøl pa nytt via ResizeObserver,
       men Leaflet ma fa beskjed eksplisitt. */
    const rute = document.querySelector('.rute');
    /**
     * @param {string} navn hvilket panel som skal fylle arbeidsflaten
     * @param {boolean} [tvang] true = slå PÅ uansett, false = slå AV uansett.
     *   Uten den veksler den, som knappen alltid har gjort.
     */
    const settStor = (navn, tvang) => {
      const alt = ['kart', 'profil', 'tverr', 'tomt', 'ror', 'tin'];
      const alleredePa = rute.classList.contains('stor-' + navn);
      const skalPa = tvang === undefined ? !alleredePa : !!tvang;
      alt.forEach(n2 => rute.classList.remove('stor-' + n2));
      if (skalPa) rute.classList.add('stor-' + navn);
      document.querySelectorAll('.utvidknapp').forEach(b => {
        const pa = skalPa && b.dataset.utvid === navn;
        b.classList.toggle('aktiv', pa);
        b.textContent = pa ? '⤡' : '⤢';
      });
      setTimeout(() => {
        if (Kart.kart) Kart.kart.invalidateSize();
        Lengdeprofil.tegn(); Tverrprofil.tegn(); Tomteprofil.tegn(); Tomt3d.tegn(); Veg3d.tegn();
        if (typeof Rorprofil !== 'undefined') Rorprofil.tegn(); if (typeof Ror3d !== 'undefined') Ror3d.tegn();
      }, 60);
    };
    this.settStor = settStor;
    document.querySelectorAll('.utvidknapp').forEach(b => {
      /* Trykker man selv på ⤢ mens 3D står på, er det brukerens valg – da skal
         det ikke rulles tilbake når 3D slås av. */
      b.onclick = () => { this._storAv3d = null; settStor(b.dataset.utvid); };
    });

    /**
     * HELE SKJERMEN, IKKE BARE HELE ARBEIDSFLATEN.
     *
     * ⤢ skjuler de andre panelene; ⛶ tar bort verktøylinjene, sidepanelet og
     * nettleserens eget hode i tillegg. På en bærbar på 1366×768 er det rundt
     * 240 px – en tredjedel av høyden. I bakkemodus er det forskjellen på å se
     * seg om og å kikke gjennom en glugge.
     *
     * Panelet, ikke lerretet, går i fullskjerm: verktøylinja må bli med, ellers
     * finnes det ingen knapper å styre bildet med mens man er der inne.
     */
    const fullskjerm = knapp => {
      const navn = knapp.dataset.fullskjerm;
      const panel = knapp.closest('.panel');
      if (!panel) return;
      if (document.fullscreenElement === panel) { document.exitFullscreen(); return; }
      /* Panelet må ha plass FØR det blåses opp: er det 172 px høyt i oppsettet,
         beholder det de 172 pikslene som en stripe midt på en svart skjerm. */
      settStor(navn, true);
      this._storAv3d = null;
      const be = panel.requestFullscreen || panel.webkitRequestFullscreen;
      if (!be) { this.status('Nettleseren tillater ikke fullskjerm her'); return; }
      be.call(panel).catch(() => this.status('Fullskjerm ble avvist av nettleseren'));
    };
    document.querySelectorAll('.fullskjermknapp').forEach(b => { b.onclick = () => fullskjerm(b); });
    /* Esc og F11 går ut av fullskjerm UTENOM knappen. Da må knappen slippe seg
       selv, og lerretene måles på nytt – de leser CSS-pikslene sine. */
    document.addEventListener('fullscreenchange', () => {
      const pa = document.fullscreenElement;
      document.querySelectorAll('.fullskjermknapp').forEach(b => {
        const min = pa && b.closest('.panel') === pa;
        b.classList.toggle('aktiv', !!min);
        b.setAttribute('aria-pressed', min ? 'true' : 'false');
        b.textContent = min ? '⛶' : '⛶';
      });
      setTimeout(() => {
        if (Kart.kart) Kart.kart.invalidateSize();
        Lengdeprofil.tegn(); Tverrprofil.tegn(); Tomteprofil.tegn();
        Tomt3d._skalaSatt = false; Veg3d._skalaSatt = false;
        if (typeof Ror3d !== 'undefined') Ror3d._skalaSatt = false;
        Tomt3d.tegn(); Veg3d.tegn();
        if (typeof Rorprofil !== 'undefined') Rorprofil.tegn(); if (typeof Ror3d !== 'undefined') Ror3d.tegn();
      }, 80);
    });

    /**
     * 3D SKAL HA HELE ARBEIDSFLATEN.
     *
     * Målt: tverrpanelet er 172 px høyt i det vanlige oppsettet, så 3D-lerretet
     * ble 878×132 px. Det er et frimerke å utforske en veg i – og modellen er
     * nettopp det man åpner for å få OVERSIKT. Snittet ved siden av leses fint
     * på 132 px; modellen gjør det ikke.
     *
     * Nå fyller panelet arbeidsflaten når 3D slås på, og legger seg tilbake når
     * det slås av. Har brukeren selv rørt ⤢ i mellomtiden, står det som han
     * satte det – programmet skal ikke overprøve et valg han har tatt.
     */
    this.stort3d = (navn, pa) => {
      if (pa) {
        if (rute.classList.contains('stor-' + navn)) return;   // alt stort
        this._storAv3d = navn;
        settStor(navn, true);
      } else if (this._storAv3d === navn) {
        this._storAv3d = null;
        settStor(navn, false);
      }
    };
    /* SAMME KNAPP, TO BETYDNINGER – FORDI DET ER TO SITUASJONER.
       På en bred skjerm står sidepanelet ved siden av, og knappen skjuler det.
       Under 1000 px har det ikke plass ved siden av i det hele tatt: der er det
       borte som standard, og knappen henter det fram OPPÅ. Uten skillet måtte
       et 900 px vindu gi 400 px – 44 % – til sidepanelet, og de tre panelene
       delte på resten. Målt falt tegneflaten fra 82 % til 55 %, og
       verktøylinjene brøt over tre rader igjen. */
    id('knappSidepanel').onclick = () => {
      const smal = window.matchMedia('(max-width: 1000px)').matches;
      rute.classList.toggle(smal ? 'med-side' : 'uten-side');
      setTimeout(() => {
        if (Kart.kart) Kart.kart.invalidateSize();
        Lengdeprofil.tegn(); Tverrprofil.tegn(); Tomteprofil.tegn(); Tomt3d.tegn(); Veg3d.tegn();
        if (typeof Rorprofil !== 'undefined') Rorprofil.tegn(); if (typeof Ror3d !== 'undefined') Ror3d.tegn();
      }, 60);
    };
    this._nullstillVisning = () => {
      ['kart', 'profil', 'tverr', 'tomt', 'ror'].forEach(n => rute.classList.remove('stor-' + n));
      document.querySelectorAll('.utvidknapp').forEach(b => { b.classList.remove('aktiv'); b.textContent = '⤢'; });
      setTimeout(() => {
        if (Kart.kart) Kart.kart.invalidateSize(); Lengdeprofil.tegn(); Tverrprofil.tegn(); Tomteprofil.tegn(); Tomt3d.tegn(); Veg3d.tegn();
        if (typeof Rorprofil !== 'undefined') Rorprofil.tegn(); if (typeof Ror3d !== 'undefined') Ror3d.tegn();
      }, 60);
    };

    /* FANEKLIKK SKAL GÅ GJENNOM visFane(), IKKE FORBI DEN.
       Her sto en egen kopi som bare byttet aktiv-klasse. Den gjorde alt
       visFane() gjør, bortsett fra den ene linja som fyller innholdet:
       `if (navn === 'forklaring') Forklaring.vis(this)`. Løkka kjører ved
       oppstart på alle de statiske faneknappene, så Forklaring-knappen fikk
       aldri visFane – og hele ui-forklaring.js, 235 linjer med tegnforklaring,
       har aldri vært vist for en bruker. To kopier av samme jobb der bare den
       ene blir vedlikeholdt. */
    document.querySelectorAll('.fane').forEach(f => {
      f.onclick = () => this.visFane(f.dataset.fane);
    });

    /* Snitt eller 3D i tomtepanelet. Ingenting som finnes blir dårligere:
       snittet står igjen uendret bak knappen, og 3D-en bygger ingenting før
       noen faktisk trykker på den. */
    const id2 = i => document.getElementById(i);
    if (id2('tomtVisSnitt')) id2('tomtVisSnitt').onclick = () => Tomt3d.aktiver(false);
    /* «Se ovenfra» er en av de tre kameramåtene, ikke bare en av/på-bryter:
       står man i modellen og trykker på den, skal man opp og se hele tomta.
       Uten dette var aktiver(true) et null-kall når 3D alt var på, og knappen
       gjorde ingenting mens den så trykket ut. */
    if (id2('tomtVis3d')) id2('tomtVis3d').onclick = () => {
      Tomt3d.aktiver(true);
      Tomt3d.settModus('oversikt');
      if (Tomt3d.paaModus) Tomt3d.paaModus('oversikt');
    };
    for (const [felt, boks] of [['terreng', 't3_terreng'], ['grav', 't3_grav'],
      ['fjell', 't3_fjell'], ['overbygning', 't3_overbygning'],
      ['rutenett', 't3_rutenett'], ['grenser', 't3_grenser'],
      ['arealdekke', 't3_arealdekke'], ['traer', 't3_traer'], ['skygger', 't3_skygger'],
      ['himmel', 't3_himmel'], ['ekte', 't3_ekte']]) {
      const e = id2(boks);
      if (e) e.onclick = () => {
        Tomt3d.lag[felt] = !Tomt3d.lag[felt];
        e.classList.toggle('aktiv', Tomt3d.lag[felt]);
        Tomt3d.tegn();
      };
    }
    if (id2('t3_overdriv')) id2('t3_overdriv').onchange = e => {
      Tomt3d.overdriv = parseFloat(e.target.value) || 1;
      Tomt3d.tegn();
    };
    if (id2('t3_kontekst')) id2('t3_kontekst').onchange = e => {
      Tomt3d.kontekst = parseFloat(e.target.value) || 0;
      Tomt3d._gitterFor = null;          // ringen endrer selve gitteret
      Tomt3d._skalaSatt = false;         // og hvor mye som skal få plass
      Tomt3d.tegn();
    };
    /* «Fyldig» bytter hele lesemåten, ikke bare en farge: paletten bygges om
       med løftet bunn, og terrenget flyttes ut av veien der det graves. Derfor
       må paletten glemmes – den er bufret på tema. */
    /* «Før» viser terrenget uten inngrepet. Mellomrom kikker mens man holder;
       knappen låser det på for den som vil sammenligne i ro. */
    /* «På bakken» bytter kameramodell: fra å se modellen ovenfra til å stå i
       den. Bare vegen har en skinne å stå på; tomta kommer etter. */
    /* TRE MÅTER Å SE ANLEGGET PÅ, SOM TRE KNAPPER SOM SLÅR HVERANDRE AV.
       «Se ovenfra» er hele modellen på avstand. «Gå» er et menneske på
       anlegget. «Fly» er kameraet fritt i lufta. Det er tre kameraer, ikke ett
       med to brytere, og da skal de se ut som tre valg – ikke som en knapp som
       bytter tekst mellom «På bakken» og «Se ovenfra» avhengig av en tilstand
       man ikke ser. */
    for (const [pre, visId, lerretId, vis] of [
      ['v3', 'vegVis3d', 'veg3dover', () => Veg3d],
      ['t3', 'tomtVis3d', 'tomt3dover', () => Tomt3d]]) {
      const kGaa = id2(pre + '_bakken'), kFly = id2(pre + '_fly'), kOpp = id2(visId);
      if (!kGaa || !kFly) continue;
      const v = vis();
      const vis3 = () => {
        const paaGaa = v.aktiv && v.modus === 'bakken' && v.ferd === 'gaa';
        const paaFly = v.aktiv && v.modus === 'bakken' && v.ferd === 'fly';
        for (const [k, pa] of [[kGaa, paaGaa], [kFly, paaFly]]) {
          k.classList.toggle('aktiv', pa);
          k.setAttribute('aria-pressed', pa ? 'true' : 'false');
        }
        // «Se ovenfra» er på når 3D er på og man ikke står i modellen
        if (kOpp) kOpp.classList.toggle('aktiv', v.aktiv && v.modus !== 'bakken');
      };
      /* Knappene leser tilstanden ut av visningen, ikke ut av sitt eget klikk:
         ↺, Esc og G går også mellom modusene, og da må knappene følge etter. */
      v.paaModus = () => vis3();
      v.paaFerd = () => vis3();
      const inn = ferd => {
        /* Knappene står ved siden av Snitt og «Se ovenfra», og skal virke
           derfra selv om 3D-en ikke er slått på ennå – ellers er de knapper som
           ikke gjør noe, og det er verre enn knapper som er gjemt. */
        if (!v.aktiv) id2(visId).click();
        v.settFerd(ferd);
        v.settModus('bakken');
        vis3();
        const o = document.getElementById(lerretId);
        if (o) o.focus();          // tastene skal virke uten et klikk til
      };
      kGaa.onclick = () => (v.modus === 'bakken' && v.ferd === 'gaa'
        ? v.settModus('oversikt') : inn('gaa'));
      kFly.onclick = () => (v.modus === 'bakken' && v.ferd === 'fly'
        ? v.settModus('oversikt') : inn('fly'));
      vis3();
    }
    /* Fartsvelgeren og tastene + og − er den SAMME innstillingen.
       Skruen står i menyen fordi den er en innstilling; tastene finnes fordi man
       ikke vil åpne en meny midt i en kjøretur. Da må de holde hverandre
       oppdatert, ellers viser menyen 1× mens man farer av sted i 8×. */
    for (const [id3, vis] of [['v3_fart', () => Veg3d], ['t3_fart', () => Tomt3d]]) {
      const e = id2(id3);
      if (!e) continue;
      const v = vis();
      v.paaFart = f => {
        // nærmeste trinn i lista, så skruen alltid peker på noe som finnes
        let best = e.options[0];
        for (const o of e.options) {
          if (Math.abs(+o.value - f) < Math.abs(+best.value - f)) best = o;
        }
        e.value = best.value;
      };
      e.onchange = () => { v.fartsfaktor = +e.value; v.tegn(); };
    }
    /* FØR · MASSER · ETTER – tre bilder av samme sted, ett av gangen.
       Her sto «Før» som en løs av/på-knapp. Legger man «Etter» ved siden av som
       en til, kan begge stå trykket inn samtidig, og da må koden bestemme hvem
       som vinner – en tilstand som ikke er noe bilde. Med tre knapper som leser
       den samme strengen finnes ikke den tilstanden.
       Knappene leser tilstanden ut av visningen og eier den ikke selv: mellomrom
       kikker på «før» uten å røre en knapp, og da må knappene følge etter. */
    for (const [pre, vis] of [['t3', () => Tomt3d], ['v3', () => Veg3d]]) {
      const knapper = [['foer', 'foer'], ['vanlig', 'vanlig'], ['etter', 'etter']]
        .map(([suff, verdi]) => [id2(pre + '_' + suff), verdi])
        .filter(([e]) => e);
      if (!knapper.length) continue;
      const v = vis();
      const oppdater = () => {
        for (const [e, verdi] of knapper) {
          const pa = v.visning === verdi;
          e.classList.toggle('aktiv', pa);
          e.setAttribute('aria-pressed', pa ? 'true' : 'false');
        }
      };
      v.paaVisning = oppdater;
      for (const [e, verdi] of knapper) {
        e.onclick = () => { v.settVisning(verdi); };
      }
      oppdater();
    }
    for (const [id3, vis] of [['t3_fyldig', () => Tomt3d], ['v3_fyldig', () => Veg3d]]) {
      const e = id2(id3);
      if (!e) continue;
      e.onclick = () => {
        const v = vis();
        v.fyldig = !v.fyldig;
        e.classList.toggle('aktiv', v.fyldig);
        v.glemFarger();
        v.tegn();
      };
    }
    /* «Vis»-menyene i de to 3D-visningene. Samme oppførsel som lagvelgeren på
       kartet: lukker seg ved klikk utenfor og ved Escape, men IKKE når man
       skrur på et lag – der skrur folk gjerne på to ting etter hverandre. */
    for (const m of ['t3', 'v3']) {
      const knapp = id2(m + '_meny'), panel = id2(m + '_menypanel');
      if (!knapp || !panel) continue;
      /**
       * Menyen legger seg under knappen – eller OVER den, når det ikke er
       * plass under. Panelet den hører til er 172 px høyt og menyen 167; uten
       * dette hang den 32 px under vindusbunnen og ble klippet bort.
       */
      const plasser = () => {
        const k = knapp.getBoundingClientRect();
        panel.style.left = '0px'; panel.style.top = '0px';   // mål den fritt først
        const h = panel.offsetHeight, b = panel.offsetWidth;
        const under = window.innerHeight - k.bottom - 8;
        const over = k.top - 8;
        // opp når det er trangere under enn over, og det faktisk hjelper
        const opp = under < h && over > under;
        panel.style.top = (opp ? Math.max(8, k.top - 5 - h) : k.bottom + 5) + 'px';
        panel.style.left = Math.max(8, Math.min(k.left, window.innerWidth - b - 8)) + 'px';
        panel.style.maxHeight = Math.max(120, (opp ? over : under)) + 'px';
      };
      const sett = pa => {
        panel.classList.toggle('skjult', !pa);
        knapp.setAttribute('aria-expanded', pa ? 'true' : 'false');
        if (pa) plasser();
      };
      window.addEventListener('resize', () => { if (!panel.classList.contains('skjult')) plasser(); });
      knapp.onclick = e => { e.stopPropagation(); sett(panel.classList.contains('skjult')); };
      document.addEventListener('click', e => {
        if (!panel.classList.contains('skjult') && !panel.contains(e.target) && e.target !== knapp) sett(false);
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') sett(false); });
      /* MENYEN MÅ LUKKE SEG NÅR MAN GÅR NED PÅ BAKKEN.
         Den er `position: fixed` med z-index 900 mot lerretets 2, og lå derfor
         oppå øvre hjørne av nøyaktig det bildet man nettopp gikk ned i. Verre:
         lukkeregelen hopper over klikk som treffer noe INNI panelet, og
         «På bakken» lå inni panelet – så den lukket seg aldri av seg selv.
         Da klikket man et sted for å bli kvitt den, fokus havnet på BODY, og
         W A S D var døde. Knappen er flyttet ut, men menyen kan fortsatt stå
         åpen fra et lagvalg, og da skal den vike. */
      const visning = m === 'v3' ? Veg3d : Tomt3d;
      const gammelModus = visning.paaModus;
      visning.paaModus = mm => {
        if (mm === 'bakken') sett(false);
        if (gammelModus) gammelModus(mm);
      };
    }

    if (id2('t3_nullstill')) id2('t3_nullstill').onclick = () => Tomt3d.nullstill();

    /* Det samme for vegen, i tverrprofil-panelet. */
    if (id2('vegVisSnitt')) id2('vegVisSnitt').onclick = () => Veg3d.aktiver(false);
    // «Se ovenfra» tar deg OPP, også fra bakken – se tomtVis3d over
    if (id2('vegVis3d')) id2('vegVis3d').onclick = () => {
      Veg3d.aktiver(true);
      Veg3d.settModus('oversikt');
      if (Veg3d.paaModus) Veg3d.paaModus('oversikt');
    };
    for (const [felt, boks] of [['terreng', 'v3_terreng'], ['grav', 'v3_grav'],
      ['vegbane', 'v3_vegbane'], ['fjell', 'v3_fjell'],
      ['rutenett', 'v3_rutenett'], ['grenser', 'v3_grenser'],
      ['arealdekke', 'v3_arealdekke'], ['traer', 'v3_traer'], ['skygger', 'v3_skygger'],
      ['himmel', 'v3_himmel'], ['ekte', 'v3_ekte']]) {
      const e = id2(boks);
      if (e) e.onclick = () => {
        Veg3d.lag[felt] = !Veg3d.lag[felt];
        e.classList.toggle('aktiv', Veg3d.lag[felt]);
        Veg3d.tegn();
      };
    }
    /* «Alle anlegg» går gjennom Tegner3d, ikke gjennom lagsløyfa over: den
       skal slå inn i BEGGE visningene og oppdatere begge knappene, så
       utsikten er den samme når man bytter mellom vegen og tomta. */
    for (const boks of ['v3_andre', 't3_andre']) {
      const e = id2(boks);
      if (e) e.onclick = () => Tegner3d.settVisAndre(!(Veg3d.lag && Veg3d.lag.andre));
    }
    if (id2('v3_overdriv')) id2('v3_overdriv').onchange = e => {
      Veg3d.overdriv = parseFloat(e.target.value) || 1;
      Veg3d.tegn();
    };
    for (const [id3, felt] of [['v3_vindu', 'vindu'], ['v3_kontekst', 'kontekst']]) {
      const e = id2(id3);
      if (e) e.onchange = () => {
        Veg3d[felt] = parseFloat(e.value) || 0;
        Veg3d._gitterFor = null;           // begge endrer selve gitteret
        Veg3d._skalaSatt = false;
        Veg3d.tegn();
      };
    }
    if (id2('v3_nullstill')) id2('v3_nullstill').onclick = () => Veg3d.nullstill();

    document.addEventListener('keydown', e => {
      // Ctrl+S skal virke ogsa rett etter at man har skrevet prosjektnavnet
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); this.lagre(); return; }
      /* Angre og gjør om ma ogsa virke rett etter at man har skrevet i et felt -
         det er som regel akkurat da man vil ha tilbake det som sto der. */
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) this.gjorOm(); else this.angre();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); this.gjorOm(); return; }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      // Enter lukker tomta man holder pa a tegne - samme som dobbeltklikk
      if (e.key === 'Enter' && Kart.modus === 'tegnTomt') { e.preventDefault(); Kart.avsluttTomt(); return; }
      /* «Ny trase»: Enter avslutter, tilbaketasten tar bort det siste punktet.
         Esc går ut av verktøyet under, og da forkastes traseen. */
      if (Kart.modus === 'tegnTrase' && e.key === 'Enter') { e.preventDefault(); RorPlanUI.avsluttTrase(); return; }
      if (Kart.modus === 'tegnTrase' && e.key === 'Backspace') { e.preventDefault(); RorPlanUI.angreSiste(); return; }
      if (e.key === 'Delete' && this.erPlan() && RorPlanUI.valgtHer()) { e.preventDefault(); RorPlanUI.slettValgt(); return; }
      /* Esc midt i en målestrek avslutter STREKEN, ikke verktøyet – man måler
         gjerne tre ting etter hverandre, og å måtte finne knappen igjen mellom
         hver er nok til at man lar være. Andre Esc går ut av verktøyet. */
      if (e.key === 'Escape' && Kart.modus === 'maal' && Kart._maalNa && Kart._maalNa.length) {
        e.preventDefault(); Kart._avsluttMaal(); return;
      }
      // «Endre rør» med et rør valgt: første Esc velger det bort, andre går ut av verktøyet
      if (e.key === 'Escape' && Kart.modus === 'rorEndre' && RorUI._leggTil) {
        e.preventDefault(); RorUI.velgBortLeggTil(); return;
      }
      if (e.key === 'Escape') { Kart.settModus('rediger'); if (this._nullstillVisning) this._nullstillVisning(); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const steg = e.key === 'ArrowRight' ? 1 : -1;
        /* I rørbildet blar pilene mellom rørene, som ◀ ▶ over profilen. De gikk
           til tverrprofilen, som leste rørenes profiler som en liste og kastet
           en TypeError ved hvert trykk. */
        if (this.erRor()) RorUI.blaa(steg);
        else Tverrprofil.flytt(steg);
      }
    });
  }
};

function escapeAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }
/* Prosjektnavn kan komme fra en fil en kollega har sendt, og ma derfor
   behandles som tekst - ikke som markup. */
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/**
 * Slipper til tegningen mellom tunge runder.
 *
 * setTimeout ville vaert det opplagte, men nettleseren struper den til ett
 * sekund i faner som ligger i bakgrunnen. Bytter man fane midt i en
 * optimalisering, ville de femti smapausene blitt til nesten et minutt med
 * venting. En melding til seg selv over en MessageChannel blir ikke strupet.
 */
const _pausekanal = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const _pausekø = [];
if (_pausekanal) {
  _pausekanal.port1.onmessage = () => { const f = _pausekø.shift(); if (f) f(); };
}
function pause() {
  if (!_pausekanal) return new Promise(r => setTimeout(r, 0));
  return new Promise(r => { _pausekø.push(r); _pausekanal.port2.postMessage(0); });
}

window.addEventListener('DOMContentLoaded', () => App.start());
