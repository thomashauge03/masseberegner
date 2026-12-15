'use strict';
/**
 * Gjennomgang av hele programmet i nettleseren.
 *
 * Selvtesten i test/selftest.js dekker regnestykkene, men den kjører uten
 * nettleser og ser hverken knapper, lagring eller tegning. Denne gar gjennom
 * det som bare finnes her: at prosjekter lagres og hentes, at hver knapp gjør
 * det den skal, at rapporten blir til, og at panelene kommer tilbake til
 * normal etter a ha vaert store.
 *
 * Køres ved a apne programmet med ?test=1 bakerst i adressen.
 * Testen lager sitt eget prosjekt og rydder opp etter seg.
 */

const Nettlesertest = {
  ok: 0, feil: 0, hopp: 0, linjer: [],

  sjekk(navn, sant, detalj) {
    if (sant) { this.ok++; this.linjer.push({ ok: true, navn }); }
    else { this.feil++; this.linjer.push({ ok: false, navn, detalj }); }
    return sant;
  },

  /**
   * ET HOPP ER IKKE ET BESTÅTT.
   *
   * Fem prøver begynte med `this.sjekk('… – hopper over', true)`: et grønt hakk
   * for å ha prøvd ingenting, og deretter `return`. De vokter hele
   * prøvefunksjoner – autolagring, overskriving, tverrsnittavlesning,
   * pdfrapport og linjeredigering. Slår vakten inn, står det «853 ok» på
   * skjermen mens fem seksjoner aldri kjørte, og ingenting skiller de to.
   *
   * Det er den samme feilen som en prøve som ikke kan feile, bare på et nivå
   * over: tallet lover dekning det ikke har. Hopp telles nå for seg og står i
   * rapporten, så et hopp må ses og forklares i stedet for å gå i ett med
   * resten.
   */
  hoppOver(navn, grunn) {
    this.hopp++;
    this.linjer.push({ ok: true, hopp: true, navn: '⤼ HOPPET OVER: ' + navn, detalj: grunn });
    return false;
  },
  naer(navn, faktisk, ventet, slingring) {
    const d = Math.abs(faktisk - ventet);
    return this.sjekk(navn + ` (${faktisk} ≈ ${ventet})`, d <= slingring, `avvik ${d}`);
  },
  vent(ms) { return new Promise(r => setTimeout(r, ms)); },

  /**
   * Er pikselen en MASSEFARGE – skjæringsrødt eller fyllingsgrønt?
   *
   * Ikke «alt rødt og alt grønt». Skjermkortet tegner «Før» og «Etter» med
   * ekte materialer, og der er gresset grønt og jorda brun med vilje. Kulørene
   * i massebildet har sin egen signatur: skjæringen (216, 30, 40) er rød med
   * like mye grønt som blått, fyllingen (52, 160, 90) grønn med mer blått enn
   * rødt. Gress er gulgrønt (mindre blått enn rødt), jord er brun (mer grønt
   * enn blått). Vann ville vært blågrønt, men prøvene kjører uten arealdekke.
   */
  massefarge(r, g, b) {
    if (r > g + 22 && r > b + 22 && Math.abs(g - b) < 20) return true;   // skjæring
    return g > r + 16 && b > r + 8;                                       // fylling
  },

  /**
   * Kjører en prøve med en frist. Blir den ikke ferdig, kastes det – en prøve
   * som henger skal melde fra, ikke bli stille.
   *
   * FRISTEN SKAL FANGE EN PRØVE SOM ALDRI BLIR FERDIG, IKKE EN SOM ER TREG.
   * Her sto 60 sekunder, og det var en gjetning. Målt over en hel kjøring er
   * `flereAnlegg` den tyngste med 11,6 s, og de tre neste ligger på 4,2, 3,5 og
   * 2,9 – langt under. Men `flereAnlegg` bygger full 3D-detalj for tre anlegg,
   * og hver av dem venter inntil 20 sekunder på et resultat som kanskje ikke
   * kommer (`Rapport.ventPaaResultat` i ui-3d.js). Tre slike på rad er 60
   * sekunder av ren, lovlig venting, og da felte vakthunden en prøve som ikke
   * hadde gjort noe galt – og stoppet resten av suiten med den.
   *
   * 120 sekunder er over det dobbelte av det verste lovlige tilfellet, og
   * fortsatt langt under «aldri». Det er den grensen som gjør forskjell på treg
   * og hengende.
   */
  medFrist(gjor, ms = 120000) {
    let tid;
    const frist = new Promise((_, avvis) => {
      tid = setTimeout(() => {
        const e = new Error(`ble aldri ferdig – over ${Math.round(ms / 1000)} sekunder`);
        e.hengte = true;
        avvis(e);
      }, ms);
    });
    return Promise.race([Promise.resolve().then(gjor), frist])
      .finally(() => clearTimeout(tid));
  },

  /* Prosjektfila lagrer anlegg, ikke løse felt. Leser man fila rett - som
     provene under gjør nar de kontrollerer at lagringen faktisk skrev noe -
     ma man ga veien om anlegget. */
  vegenI(fil) {
    if (!fil) return { ip: [], vip: [], mal: {} };
    if (Array.isArray(fil.anlegg)) return fil.anlegg.find(a => a.type === 'veg') || fil.anlegg[0];
    return fil;                      // fil fra før tomtemodus
  },

  /** Venter til beregningen har landet, i stedet for a gjette pa en tid. */
  async ventPaBeregning(tid = 15000) {
    const start = Date.now();
    while (Date.now() - start < tid) {
      await this.vent(120);
      if (App.resultat && App.terreng && !App.terreng.mangler.size) return true;
    }
    return !!App.resultat;
  },

  async kjor(bare) {
    const t0 = performance.now();
    this.ok = 0; this.feil = 0; this.hopp = 0; this.linjer = [];
    const feilILoggen = [];
    const gammelFeil = window.onerror;
    window.onerror = (m) => { feilILoggen.push(String(m)); };
    /* window.onerror ALENE ER IKKE NOK.
       App.start() er async. Et kast inne i Kart.init blir derfor en avvist
       promise, ikke en onerror – og testen meldte «ingen feil i konsollen» selv
       med et helt dødt kart. Det er nettopp den feilen som er lettest å lage
       når man rører bakgrunnslagene, og den som er vanskeligst å se. */
    const paaAvvist = e => feilILoggen.push('ufanget avvisning: '
      + String((e && e.reason && e.reason.message) || (e && e.reason) || e));
    window.addEventListener('unhandledrejection', paaAvvist);
    /* OG console.error. Programmet fanger sine egne feil og skriver dem dit –
       en eksport som feilet, en rapport som ikke ble laget – og ingen av dem
       er en onerror. En prøve som venter en slik feil, sier det med
       `forventFeil`; alle andre er feil. */
    this._forventet = [];
    const gammelConsoleFeil = console.error;
    console.error = (...deler) => {
      const tekst = deler.map(d => (d && d.message) ? d.message : String(d)).join(' ');
      if (!this._forventet.some(r => r.test(tekst))) feilILoggen.push('console.error: ' + tekst);
      gammelConsoleFeil.apply(console, deler);
    };

    /* Testen laner prosjektet som star apent, legger inn punkt og fjerner dem
       igjen. Med autolagring pa ble de mellomtilstandene skrevet inn i
       prosjektet - demoen endte 921 m lang med 755 000 kubikk fylling. Derfor
       settes lagringen pa vent, og prosjektet legges tilbake slik det var. */
    App.autolagringPause++;
    clearTimeout(App._autolagring);   // en tidtaker fra før pausen skal ikke fyre midt i testen
    /* SAMME GRUNN, SAMME GREP, FOR DEN AUTOMATISKE 3D-SCENEN.
       `Tegner3d._planleggFullDetalj` setter en tidtaker hver gang «Alle
       anlegg»-knappen tegnes om, og når den fyrer bytter den aktivt anlegg
       for hver eneste nabo. Midt i en prøve er det nøyaktig like ødeleggende
       som autolagringen over – og verre å finne, for den slår til halvannet
       sekund ETTER at prøven som utløste den er ferdig.
       `autoAndre` slås av av en annen grunn: den er synkron og harmløs i seg
       selv, men den ville gjort flere av prøvene under til vakuum. `tomt3d`
       bygger to anlegg og hviler på at naboen IKKE tegnes; med automatikken
       på ville den målt et annet bilde enn den tror. Prøvene som skal måle
       selve automatikken, slår den på selv – se `automatiskeNaboer`. */
    /* AREALDEKKET HENTES OVER NETT, OG DET HAR INGEN PLASS I EN PRØVE.
       Laget står PÅ i programmet, men hver 3D-prøve ville da lagt ut en
       forespørsel til NIBIO og ventet på den – tregt, og avhengig av at
       noen andre sitt anlegg svarer. Prøven som måler selve arealdekket
       slår den på for seg, se `arealdekkePaaModellen`. */
    const foerAuto = { andre: Tegner3d.autoAndre, full: Tegner3d.autoFull,
      arealVeg: Veg3d.lag.arealdekke, arealTomt: Tomt3d.lag.arealdekke };
    Tegner3d.autoAndre = false;
    Tegner3d.autoFull = false;
    Veg3d.lag.arealdekke = false;
    Tomt3d.lag.arealdekke = false;
    clearTimeout(Tegner3d._fullTimer);
    Tegner3d._fullTimer = null;
    const foerProsjekt = App.P ? JSON.stringify(App.P) : null;
    const foerNavn = App.P ? App.P.navn : null;
    /* Lagringstilstanden og angrelista er også brukerens. Prøvene lot
       `_aapnetSom` stå tom og `_lagretSom` som '' – da nektet autolagringen
       det ekte prosjektet etterpå («finnes fra før») – og «Gjør om» hentet en
       prøveveg. */
    const foerLagring = {
      aapnetSom: App._aapnetSom, lagretSom: App._lagretSom,
      bakover: App.historikk.bakover.slice(), framover: App.historikk.framover.slice()
    };

    /* HVER PRØVE STÅR FOR SEG, OG INGEN FÅR LOV TIL Å BLI HENGENDE.
       To ting sto galt her før:

       1. Alle prøvene lå i ett try. Kastet den tiende, ble de tjue etter den
          aldri kjørt – og rapporten sa «alt ok» om det lille som rakk å kjøre.
          Nå får hver prøve sin egen fangst, så et kast koster én rød linje og
          ikke resten av gjennomgangen.

       2. Ingenting stoppet en prøve som aldri ble ferdig. Autolagringsprøven
          kunne bli stående på et «Skrive over det?» som ventet på et klikk som
          aldri kom, og da kom det ingen rapport i det hele tatt – bare en side
          som så ferdig ut. En prøve som henger er en feil, og skal meldes som
          en feil. Da stopper vi også resten: den hengende prøven kjører videre
          i bakgrunnen og ville rotet i prosjektet under dem som kom etter. */
    /* `bare` er for den som jobber med én ting: `Nettlesertest.kjor(['rorKart'])`
       kjører de prøvene med samme oppsett og opprydding som hele runden. */
    const proever = Array.isArray(bare) && bare.length ? bare : ['hoppTellesForSeg', 'modulene', 'lagring', 'fellesLokalModus', 'fellesInnlogging', 'fellesKonflikt', 'fellesOpplasting', 'fellesUtenNett', 'fellesLagringUnderveis', 'fellesBrukerbytte', 'skyen', 'apningSkjulerStartvalg', 'fellesbufferTelling', 'tegneLinje', 'profilverktoy', 'hoyder',
      'veiklasser', 'tverrprofil', 'grenser', 'eksport', 'linjeredigering',
      'autolagring', 'overskriving', 'tverrsnittAvlesning', 'pdfrapport',
      'pdfavlesning', 'pdfLerret', 'rapport', 'paneler', 'flereAnlegg', 'tverrsnittEnsidig',
      'snuplassBlirSynlig', 'stikkrenner', 'naboOverlapping', 'anleggsrekkefolge', 'anleggsmerking', 'prosjektmasserOgRekkefolge', 'vegMellomToTomter',
      'automatiskeNaboer', 'skisseSkraaninger', 'arealdekkePaaModellen',
      'grensesnittbredder', 'panelhoder', 'utseende', 'steg', 'mobilbilde',
      'tomt', 'tomteksport', 'tomterydding', 'tomtsnittOverbygning',
      'gl3d', 'tomt3d', 'veg3d', 'gpuSammeBilde', 'gpuGlatt', 'gpuReserve', 'gpuLysOgLuft', 'gpuMaterialer', 'kartlag', 'tegningLager', 'tegningPdf', 'tegningA', 'tegningB', 'tegningC',
      'rorArbeidsbilde', 'rorBeregning', 'utenGroft', 'rorImport', 'makinHenting', 'makinLaas', 'triangulering', 'rorSone', 'rorKart', 'rorAndreFullt', 'rorFane', 'rorRetting', 'rorSlaSammen', 'rorEndre', 'rorPunkt', 'rorRett', 'rorStikk', 'rorNavn', 'rorPunktEksport', 'geminiDialog', 'rorLeggInn',
      'rorProfil', 'rorProfilKart', 'ror3d', 'rorRapport', 'rorPdf', 'rorForklaring',
      'groftBeregning', 'groftFane', 'groftKoder', 'groftVerktoy', 'groftKnutepunkt', 'groftProfil', 'groft3d',
      'groftRapport', 'groftAvstiving',
      'planBeregning', 'planNyttAnlegg', 'planTegnTrase', 'planRediger', 'planFane', 'planProfil', 'planRapport',
      'planForklaring', 'planEksport', 'planEksportSoner', 'planAvvik', 'planTerrengAndre', 'planTrykk', 'kummer3d', 'planTraseFil', 'planTraseFilKobling', 'planLeggHoyder', 'rorOversiktskart',
      'vegProfilLengde', 'vegLinjeslutt', 'vegStigningIKurve', 'vegKnapper', 'vegSluttretting', 'lagringOgAngre', 'angreposter', 'grensesnittVeg', 'vegRegler', 'vegRettelser',
      'lovlighet', 'framdrift', 'gamleFilerOgUtskifting', 'opprydding'];
    for (const navn of proever) {
      /* Det en prøve venter i konsollen, gjelder den – ikke de som kommer
         etter. Her sto lista hele runden, og en ventet feil ble godtatt i
         alle prøvene bak. */
      this._forventet = [];
      /* ALLE KNAPPENE FRAMME, UNNTATT DER STEGENE PRØVES.
         Prøvene for rør, veg og tomt er skrevet før stegene og trykker på
         knapper uten å velge steg først – og de prøver det knappene GJØR, ikke
         hvor de står. Under dem viser stegpanelet alt. Gruppene som handler om
         stegene og skjermbildet, ser stegpanelet slik brukeren ser det. */
      if (typeof StegUI !== 'undefined') StegUI.visAlle(!['steg', 'utseende', 'mobilbilde'].includes(navn));
      try {
        await this.medFrist(() => this[navn]());
      } catch (e) {
        this.sjekk(`prøven «${navn}» kom seg gjennom uten å kaste`, false,
          e.message + (e.hengte ? '' : ' — ' + (e.stack || '').split('\n')[1]));
        if (e.hengte) break;
      }
    }
    if (typeof StegUI !== 'undefined') StegUI.visAlle(false);

    window.onerror = gammelFeil;
    window.removeEventListener('unhandledrejection', paaAvvist);
    console.error = gammelConsoleFeil;
    /* Automatikken legges tilbake slik den sto, og en tidtaker en prøve
       rakk å sette skal ikke overleve prøvegjennomgangen. */
    clearTimeout(Tegner3d._fullTimer);
    Tegner3d._fullTimer = null;
    Tegner3d.autoAndre = foerAuto.andre;
    Tegner3d.autoFull = foerAuto.full;
    Veg3d.lag.arealdekke = foerAuto.arealVeg;
    Tomt3d.lag.arealdekke = foerAuto.arealTomt;

    /* Legg prosjektet tilbake slik det sto, ogsa i lageret dersom det var
       lagret der fra før. Testen skal ikke etterlate seg spor i noe brukeren
       har jobbet med. */
    if (foerProsjekt) {
      const naa = JSON.stringify(App.P);
      if (naa !== foerProsjekt) {
        App.P = JSON.parse(foerProsjekt);
        App.byggLinje();
        App.vprofil = new Vertikalprofil(App.P.vip);
        try {
          if (foerNavn && await Lager.hent(foerNavn)) await Lager.lagre(foerNavn, App.P);
        } catch (e) { /* lageret sier fra selv */ }
        App._lagretSom = foerProsjekt;
        try { await App.oppdater(); } catch (e) { /* tegningen kommer uansett */ }
      } else App._lagretSom = foerLagring.lagretSom;
      /* Arbeidsbildet ma følge prosjektet tilbake. Uten dette sto skjermen
         igjen i tomtemodus etter at et veganlegg var lagt tilbake: lengde-
         profilen var skjult og kartet klemt sammen, og det sa ut som om
         testen hadde ødelagt noe.
         OGSÅ NÅR PROSJEKTET ER URØRT. En prøve kan legge prosjektet tilbake
         selv og likevel la bildet stå i tomtemodus – i hele runden retter den
         neste prøven opp i det, men kjøres `tomt` alene (`kjor(['tomt'])`),
         er det ingen neste. */
      App.visAnleggsvelger();
      /* Tegningene i kartet følger prosjektet tilbake – en prøvetegning skal
         ikke bli liggende over brukerens kart. */
      if (typeof TegningUI !== 'undefined') {
        try { await TegningUI.vis(App.P); } catch (e) { /* tegnes ved neste åpning */ }
      }
      this.sjekk('prosjektet står igjen slik det var før testen',
        JSON.stringify(App.P) === foerProsjekt);
    }
    App._aapnetSom = foerLagring.aapnetSom;
    App.historikk.bakover = foerLagring.bakover;
    App.historikk.framover = foerLagring.framover;
    App.visAngreknapper();
    App.autolagringPause--;

    /* Til slutt: arbeidsbildet skal vere heilt. Ein test som legg att appen i
       tomtemodus med kartet klemt til femti piksler har ikkje rydda opp. */
    this.sjekk('arbeidsbildet står igjen som det skal',
      document.getElementById('lengdeprofil').clientWidth > 100
      || App.erTomt(),
      'lengdeprofil ' + document.getElementById('lengdeprofil').clientWidth + ' px, erTomt ' + App.erTomt());
    this.sjekk('ingen feil i konsollen underveis', feilILoggen.length === 0, feilILoggen.join(' | '));
    return this.rapporter(Math.round(performance.now() - t0));
  },

  /* ---------------- 1. modulene ---------------- */
  /**
   * ET HOPP TELLES IKKE SOM ET BESTÅTT.
   *
   * Fem prøver begynte med et grønt hakk for å ha prøvd ingenting – se
   * `hoppOver`. Prøven her passer på at mekanismen som skiller de to faktisk
   * gjør det: et hopp skal øke `hopp`, ikke `ok`, og det skal stå i rapporten.
   * Uten denne kunne noen skrive `this.sjekk('hopper over', true)` igjen i
   * morgen, og ingenting ville sagt fra.
   */
  async hoppTellesForSeg() {
    const foer = { ok: this.ok, feil: this.feil, hopp: this.hopp, n: this.linjer.length };
    this.hoppOver('en prøve som ikke kunne kjøre', 'grunnen står her');
    const etter = { ok: this.ok, feil: this.feil, hopp: this.hopp, n: this.linjer.length };
    /* Rydd bort prøvehoppet igjen – det skal ikke stå i rapporten som om noe
       ekte ble hoppet over. Tellingen sjekkes på tallene over. */
    this.linjer.pop();
    this.hopp = foer.hopp;

    this.sjekk('et hopp teller ikke som bestått', etter.ok === foer.ok,
      `ok gikk fra ${foer.ok} til ${etter.ok}`);
    this.sjekk('  og heller ikke som feil', etter.feil === foer.feil);
    this.sjekk('  men det blir talt for seg', etter.hopp === foer.hopp + 1,
      `hopp gikk fra ${foer.hopp} til ${etter.hopp}`);
    this.sjekk('  og det står en linje om det, med grunn',
      etter.n === foer.n + 1);
    this.sjekk('  og rapporten bærer tallet videre',
      Object.prototype.hasOwnProperty.call(this.rapporterProve(), 'hopp'));
  },

  /** En feil prøven selv fremkaller, og som ikke skal telle som en feil i konsollen. */
  forventFeil(mønster) { (this._forventet || (this._forventet = [])).push(mønster); },

  /** Bare formen på rapporten – uten å tegne noe på skjermen. */
  rapporterProve() {
    return { ok: this.ok, feil: this.feil, hopp: this.hopp, tid: 0, feilende: [], hoppa: [] };
  },

  async modulene() {
    /* En modul som mangler, skal gi en rød linje – ikke kaste. `eval(n)` på et
       navn som ikke finnes, er en ReferenceError, og da stoppet prøven ved
       den første som manglet, uten å si hvilken. */
    const finnes = n => {
      if (typeof window[n] !== 'undefined') return true;
      try { return typeof eval(n) !== 'undefined'; } catch (e) { return false; }
    };
    for (const n of ['Geo', 'Linjeforing', 'Vertikalprofil', 'Terreng', 'Fjellmodell',
      'beregnMasser', 'Veiklasser', 'Lager', 'Farger', 'PdfImport', 'Kart', 'Lengdeprofil',
      'Tverrprofil', 'Rapport', 'App', 'delPlass', 'stigningskrav', 'Rorkart', 'RorkartUI']) {
      this.sjekk('modulen ' + n + ' er lastet', finnes(n));
    }
    this.sjekk('nettleseren kan pakke ut PDF', typeof DecompressionStream !== 'undefined');
    this.sjekk('fargene kommer fra stilarket', /^#|rgb/.test(Farger.skjaering));
  },

  /* ---------------- 2b. felles base av: alt som før ---------------- */
  async fellesLokalModus() {
    this.sjekk('uten konfig er Lager.felles null', Lager.felles === null);
    let svar = null, feil = '';
    try { svar = await Fellesbase.start(); } catch (e) { feil = e.message; }
    this.sjekk('Fellesbase.start() svarer lokal', svar === 'lokal', feil || String(svar));
    const side = document.getElementById('innlogging');
    this.sjekk('ingen innloggingsside i lokal modus', !side || side.hidden || getComputedStyle(side).display === 'none');
    const navn = '__test_felles_' + Date.now();
    const data = { navn, anlegg: [], ip: [] };
    await Lager.lagre(navn, data);
    const a = await Lager._hent(navn), b = await Lager.hent(navn);
    this.sjekk('Lager._hent og Lager.hent gir det samme i lokal modus',
      !!a && JSON.stringify(a) === JSON.stringify(b));
    await Lager.slett(navn);
  },

  /* ---------------- 2c. felles base på, med en falsk base i nettleseren ---------------- */

  /**
   * En falsk fellesbase i minnet. Samme regler som lagre_prosjekt /
   * slett_prosjekt (en kopi av FalskBase i test/fellesprosjekterprove.js –
   * prøvefilene står hver for seg), pluss innloggingen: `start`, `loggInn`,
   * `loggUt`, `bruker` og `harTilgang`. Styres med feltene `tilgang`
   * (true | false | 'feil'), `nede` (uten nett) og `utlopt` (økta er gått ut).
   * `lager` deles av flere visninger, så «Kari» kan lagre i den samme basen
   * som appen ser. Alt her er oppdiktet.
   */
  lagFalskFellesbase(lager, brukere) {
    const klon = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
    const levende = navn => lager.rader.find(r => r.navn === navn && !r.slettet) || null;
    const sistSlettet = navn => lager.rader
      .filter(r => r.navn === navn && r.slettet)
      .sort((a, c) => String(c.slettet).localeCompare(String(a.slettet)))[0] || null;
    const konflikt = (lev, slettet) => {
      const r = lev || slettet || {};
      return { ok: false, konflikt: {
        versjon: r.versjon != null ? r.versjon : null,
        endret: r.endret || null,
        endret_av: r.endret_av || null,
        slettet: slettet ? slettet.slettet : null,
        slettet_av: slettet ? slettet.slettet_av : null
      } };
    };
    const svarOk = r => ({ ok: true, versjon: r.versjon, endret: r.endret, endret_av: r.endret_av });
    const na = () => new Date(Date.UTC(2026, 11, 1, 9, 42, 0) + (++lager.klokke) * 1000).toISOString();

    const b = {
      nede: false, tilgang: true, utlopt: false,
      innlogget: null, sist: null, forLagre: null,
      _sjekk() {
        if (b.nede) throw new TypeError('Failed to fetch');
        if (b.utlopt) throw Object.assign(new Error('JWT expired'), { status: 401, code: 'PGRST301' });
        if (b.tilgang === false) throw { code: '42501', message: 'Krever tilgang' };
      },
      _epost() { const u = b.bruker(); return u ? u.epost : null; },
      async start() {
        if (b.innlogget) return 'innlogget';
        if (b.sist && b.nede) return 'uten-nett';
        return 'utlogget';
      },
      async loggInn(epost, passord) {
        if (b.nede) throw new Error('Fikk ikke kontakt – sjekk nettet');
        const u = brukere[epost];
        if (!u || u.passord !== passord) throw new Error('Feil e-post eller passord');
        b.innlogget = { id: u.id, epost };
        b.sist = b.innlogget;
        b.utlopt = false;
      },
      async loggUt() { b.innlogget = null; b.sist = null; },
      bruker() { return b.innlogget || b.sist || null; },
      async harTilgang() {
        if (b.nede) throw new TypeError('Failed to fetch');
        if (b.tilgang === 'feil') throw Object.assign(new Error('Tidsavbrudd'), { status: 504 });
        return b.tilgang === true;
      },
      async liste() {
        b._sjekk();
        return lager.rader.filter(r => !r.slettet).map(r => ({
          navn: r.navn, versjon: r.versjon, endret: r.endret, endret_av: r.endret_av, innholdsnokkel: r.innholdsnokkel
        }));
      },
      async hent(navn) {
        b._sjekk();
        lager.kall.push({ hva: 'hent', navn });
        const r = levende(navn);
        return r ? { data: klon(r.data), versjon: r.versjon, endret: r.endret, endret_av: r.endret_av } : null;
      },
      async lagre(navn, data, forventet, nokkel) {
        b._sjekk();
        const epost = b._epost();
        lager.kall.push({ hva: 'lagre', epost, navn, forventet });
        if (b.forLagre) await b.forLagre();      // en prøve holder svaret igjen
        const lev = levende(navn);
        if (forventet == null) {
          if (lev) return konflikt(lev, null);
          const tidligere = lager.rader.filter(r => r.navn === navn).map(r => r.versjon);
          const ny = {
            navn, data: klon(data), versjon: tidligere.length ? Math.max(...tidligere) + 1 : 1,
            innholdsnokkel: nokkel, endret: na(), endret_av: epost, slettet: null, slettet_av: null
          };
          lager.rader.push(ny);
          return svarOk(ny);
        }
        if (lev) {
          if (lev.versjon !== forventet) return konflikt(lev, null);
          Object.assign(lev, { data: klon(data), versjon: lev.versjon + 1, endret: na(), endret_av: epost, innholdsnokkel: nokkel });
          return svarOk(lev);
        }
        return konflikt(null, sistSlettet(navn));
      },
      async slett(navn, forventet) {
        b._sjekk();
        lager.kall.push({ hva: 'slett', epost: b._epost(), navn, forventet });
        const lev = levende(navn);
        if (!lev) return konflikt(null, sistSlettet(navn));
        if (forventet == null || lev.versjon !== forventet) return konflikt(lev, null);
        Object.assign(lev, { slettet: na(), slettet_av: b._epost() });
        return svarOk(lev);
      },
      async lastOppTegning(id, bytes) {
        b._sjekk();
        if (lager.tegninger.has(id)) throw { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' };
        lager.tegninger.set(id, new Uint8Array(bytes));
      },
      async hentTegning(id) {
        b._sjekk();
        const t = lager.tegninger.get(id);
        return t ? new Uint8Array(t) : null;
      }
    };
    return b;
  },

  /**
   * SOM EN TELEFON PÅ 390 PX. `StegUI.tvingSkjerm('mobil')` alene gir
   * telefonbildet i et vindu som fortsatt er 1440 px bredt – da bryter
   * toppen aldri, og en prøve av «én rad» sier ingenting. Her blir siden
   * også 390 px smal, og pekeren en finger. `tilbake()` legger alt som det var.
   */
  async somTelefon() {
    const html = document.documentElement;
    const peker = html.getAttribute('data-peker');
    const bredde = document.body.style.width;
    document.body.style.width = '390px';
    html.setAttribute('data-peker', 'grov');
    StegUI.tvingSkjerm('mobil');
    await this.vent(80);
    const synlig = e => !!e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null);
    // toppen: logoen, prosjektnavnet, ☁ og ☰ skal stå på samme rad
    const topper = () => ['.topp .merke', '#prosjektnavn', '#knappSky', '#knappMeny']
      .map(s => document.querySelector(s)).filter(synlig)
      .map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    return {
      enRad: () => { const t = topper(); return t.length >= 3 && Math.max(...t) - Math.min(...t) <= 12; },
      beskriv: () => 'midtlinjer ' + topper().join(', '),
      bred: () => document.body.scrollWidth <= 391,
      tilbake: async () => {
        StegUI.tvingSkjerm(null);
        document.body.style.width = bredde;
        html.setAttribute('data-peker', peker || 'fin');
        await this.vent(60);
      }
    };
  },

  /** Venter til `f()` er sann, høyst `ms`. */
  async ventTil(f, ms = 4000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { if (f()) return true; } catch (e) { /* ikke ennå */ }
      await this.vent(25);
    }
    try { return !!f(); } catch (e) { return false; }
  },

  /** Knappen med akkurat denne teksten under `rot`. */
  knappMedTekst(rot, tekst) {
    return [...(rot || document).querySelectorAll('button')].find(k => k.textContent.trim() === tekst) || null;
  },

  dialogTekst() {
    const d = document.getElementById('dialog');
    return d && !d.classList.contains('skjult') ? document.getElementById('dialoginnhold').textContent : '';
  },

  /** Logger inn gjennom skjemaet på innloggingssiden. */
  fyllInnlogging(epost, passord) {
    const side = document.getElementById('innlogging');
    side.querySelector('input[type=email]').value = epost;
    side.querySelector('input[type=password]').value = passord;
    this.knappMedTekst(side, 'Logg inn').click();
  },

  /**
   * Kjører `gjor` med en falsk fellesbase koblet inn, og legger ALT tilbake
   * etterpå: `Lager.felles`, bufferet (byttet til et Map), nøklene i
   * localStorage, det åpne prosjektet og det prøven byttet ut. Brukerens ekte
   * prosjekter røres ikke – den lokale lista prøven ser, er bare prøvens egne.
   */
  async medFellesbase(gjor) {
    const klon = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
    const lager = { rader: [], tegninger: new Map(), kall: [], klokke: 0 };
    const OLA = { id: 'prove-ola', epost: 'ola@hm.no', passord: 'riktig-passord' };
    const KARI = { id: 'prove-kari', epost: 'kari@hm.no', passord: 'karis-passord' };
    const brukere = { [OLA.epost]: OLA, [KARI.epost]: KARI };
    const base = this.lagFalskFellesbase(lager, brukere);
    const kari = this.lagFalskFellesbase(lager, brukere);
    kari.innlogget = { id: KARI.id, epost: KARI.epost };

    const m = new Map();
    const foerBuffer = { alle: Fellesbuffer.alle, hent: Fellesbuffer.hent, put: Fellesbuffer.put, slett: Fellesbuffer.slett,
      antallUsendt: Fellesbuffer.antallUsendt };
    Object.assign(Fellesbuffer, {
      async alle() { return [...m.values()].map(klon); },
      async hent(n) { return m.has(n) ? klon(m.get(n)) : null; },
      async put(r) { m.set(r.nokkel, klon(r)); },
      async slett(n) { m.delete(n); },
      async antallUsendt(bruker) { return [...m.values()].filter(r => r.bruker === bruker && !r.sendt).length; }
    });
    const nokler = ['massekalk.fellesbase.opplastet'].concat([OLA, KARI].map(u => 'massekalk.fellesbase.opplastet.' + u.id));
    const foerNokler = nokler.map(k => localStorage.getItem(k));
    const felt = document.getElementById('prosjektnavn');
    const foer = {
      felles: Lager.felles, P: App.P ? JSON.stringify(App.P) : null,
      aapnetSom: App._aapnetSom, lagretSom: App._lagretSom, felt: felt.value,
      bekreft: App.bekreft, apne: App.apne, lastNed: Lager.lastNed, liste: Lager._liste,
      eksporterAlle: Lager.eksporterAlle, konflikt: Innlogging.konflikt, pause: App.autolagringPause
    };
    let apnet = false;
    App.apne = function (...a) { apnet = true; return foer.apne.apply(this, a); };
    const prefiks = '__prove_felles_' + Date.now() + '_';
    // den lokale lista er bare prøvens egne prosjekter – brukerens lastes aldri opp
    Lager._liste = async function () {
      return (await foer.liste.call(Lager)).filter(p => String(p.navn).startsWith(prefiks));
    };
    const ctx = {
      lager, base, kari, OLA, KARI, m, prefiks,
      levende: navn => lager.rader.find(r => r.navn === navn && !r.slettet) || null,
      lagreKall: () => lager.kall.filter(k => k.hva === 'lagre').length,
      /** Et lite prøveprosjekt som det åpne prosjektet. */
      settProsjekt: navn => {
        App.P = App.nyttProsjekt();
        App.P.navn = navn;
        App.P.ip = [{ lat: 58.2958, lon: 7.2098, r: 0 }, { lat: 58.2971, lon: 7.2129, r: 30 }];
        felt.value = navn;
        App._aapnetSom = null;
        App._lagretSom = '';
      }
    };
    try {
      await gjor(ctx);
    } finally {
      // resten av oppryddingen skal skje også når innloggingen mangler eller kaster
      try { Innlogging.stopp(); } catch (e) { /* prøven har alt meldt fra */ }
      document.getElementById('dialog').classList.add('skjult');
      App._konfliktApen = null;
      Lager.felles = foer.felles;
      Object.assign(Fellesbuffer, foerBuffer);
      nokler.forEach((k, i) => {
        if (foerNokler[i] == null) localStorage.removeItem(k); else localStorage.setItem(k, foerNokler[i]);
      });
      App._autolagreIgjen = null;
      App.bekreft = foer.bekreft;
      App.apne = foer.apne;
      Lager.lastNed = foer.lastNed;
      Lager._liste = foer.liste;
      Lager.eksporterAlle = foer.eksporterAlle;
      Innlogging.konflikt = foer.konflikt;
      App.autolagringPause = foer.pause;
      for (const p of await foer.liste.call(Lager)) {
        if (String(p.navn).startsWith(prefiks)) await Lager._slett(p.navn);
      }
      if (foer.P && JSON.stringify(App.P) !== foer.P) {
        App.P = JSON.parse(foer.P);
        App.byggLinje();
        App.vprofil = new Vertikalprofil(App.P.vip);
        if (apnet) {
          App.visAnleggsvelger();
          try { await App.oppdater(); } catch (e) { /* tegnes ved neste endring */ }
        }
      }
      App._aapnetSom = foer.aapnetSom;
      App._lagretSom = foer.lagretSom;
      felt.value = foer.felt;
      App.visLagretMerke();
    }
  },

  /**
   * ☁ SKYEN: en knapp framme i toppen når du er innlogget, som sier om alt er
   * sendt, og åpner prosjektene i skyen. På startsiden («Hva skal du regne
   * på?») står de fem siste, så man går rett inn i en kollegas prosjekt.
   */
  async skyen() {
    const synlig = e => !!e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null);
    const id = x => document.getElementById(x);
    const sky = () => id('knappSky');
    await this.medFellesbase(async ({ base, kari, OLA, prefiks }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      this.sjekk('lokalt: ingen ☁-knapp', !synlig(sky()));

      // Kari har lagret seks prosjekter, ett om gangen
      for (let i = 1; i <= 6; i++) {
        const n = prefiks + 'sky' + i;
        const d = Object.assign(App.nyttProsjekt(), { navn: n });
        await kari.lagre(n, d, null, 'n' + i);
      }
      App.P = App.nyttProsjekt();          // et nytt, ubestemt prosjekt: startsiden står
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      await this.ventTil(() => synlig(sky()) && /✓/.test(sky().textContent));

      this.sjekk('innlogget: ☁-knappen står framme i toppen',
        synlig(sky()) && !id('toppmeny').contains(sky()) && sky().parentNode === id('knappMeny').parentNode);
      this.sjekk('  og sier at alt er i skyen', /Skyen/.test(sky().textContent) && /✓/.test(sky().textContent), sky().textContent);

      // startsiden: de fem siste i skyen, nyeste først
      const rader = () => [...document.querySelectorAll('#skyliste [data-sky]')];
      await this.ventTil(() => rader().length === 5);
      const navn = rader().map(r => r.dataset.sky);
      this.sjekk('startsiden viser de fem siste i skyen', rader().length === 5 && synlig(id('skyliste')), navn.join(', '));
      this.sjekk('  nyeste først', navn[0] === prefiks + 'sky6' && navn[4] === prefiks + 'sky2', navn.join(', '));
      this.sjekk('  med hvem som lagret', /kari@hm\.no/.test(rader()[0].textContent), rader()[0].textContent);
      const alle = id('skyliste').querySelector('[data-sky-alle]');
      this.sjekk('  og «Alle prosjekter i skyen»', !!alle && synlig(alle));

      // ☁ åpner lista, med tittel som sier hvor de ligger
      sky().click();
      await this.ventTil(() => !id('dialog').classList.contains('skjult'));
      this.sjekk('☁ åpner «Prosjekter i skyen»', id('dialogtittel').textContent === 'Prosjekter i skyen'
        && this.dialogTekst().includes(prefiks + 'sky1'), id('dialogtittel').textContent);
      id('dialog').classList.add('skjult');

      // ikke sendt: lagret på maskinen uten nett
      base.nede = true;
      await Lager.felles.lagre(prefiks + 'usendt', { navn: prefiks + 'usendt', anlegg: [] });
      base.nede = false;
      await Innlogging.oppdaterMerke();
      this.sjekk('☁ sier hvor mange som ikke er sendt', /1 ikke sendt/.test(sky().textContent), sky().textContent);
      Innlogging.utenNett = true;
      await Innlogging.oppdaterMerke();
      this.sjekk('  og «Uten nett» uten nett', /Uten nett/.test(sky().textContent), sky().textContent);
      Innlogging.utenNett = false;
      await Innlogging.oppdaterMerke();

      // et klikk på startsiden åpner prosjektet
      App.P = App.nyttProsjekt();
      App.visAnleggsvalg();
      await this.ventTil(() => rader().length === 5);
      rader()[0].click();
      await this.ventTil(() => App._aapnetSom === prefiks + 'sky6');
      this.sjekk('et klikk på startsiden åpner prosjektet', App._aapnetSom === prefiks + 'sky6', String(App._aapnetSom));

      // telefonen på 390 px: ☁ er et ikon på 44 px, og toppen er én rad – også med et langt anleggsnavn
      App.P = App.nyttProsjekt();
      App.anlegg().navn = 'Fv 42 Moi – gang- og sykkelveg langs fylkesvegen';
      App.visAnleggsvelger();
      App.visAnleggsvalg();
      const tlf = await this.somTelefon();
      const sb = sky().getBoundingClientRect();
      this.sjekk('telefon: ☁ er et ikon på 44 px', synlig(sky()) && sb.width >= 43.5 && sb.width <= 60 && sb.height >= 43.5,
        Math.round(sb.width) + '×' + Math.round(sb.height));
      this.sjekk('  og toppen er én rad på 390 px', tlf.enRad(), tlf.beskriv());
      this.sjekk('  og ingenting stikker ut til siden', tlf.bred(), String(document.body.scrollWidth));
      // startboksen ligger over kartets knapper og kildetekst, ikke under
      const vb = id('velganlegg').getBoundingClientRect();
      const midt = document.elementFromPoint(vb.left + vb.width - 30, vb.top + 30);
      this.sjekk('  og startboksen ligger øverst', synlig(id('velganlegg')) && id('velganlegg').contains(midt),
        midt ? (midt.id || midt.className) : 'ingenting');
      const kf = document.querySelector('.kartflate').getBoundingClientRect();
      this.sjekk('  og innenfor kartet, ikke oppå toppen', vb.top >= kf.top - 1 && vb.bottom <= kf.bottom + 1,
        Math.round(vb.top) + '–' + Math.round(vb.bottom) + ' i ' + Math.round(kf.top) + '–' + Math.round(kf.bottom));
      await tlf.tilbake();

      // utlogget igjen: knappen og lista er borte
      Innlogging.stopp();
      Lager.felles = null;
      App.visLagretMerke();
      App.P = App.nyttProsjekt();
      App.visAnleggsvalg();
      await this.vent(40);
      this.sjekk('lokalt igjen: ☁ og skylista er borte', !synlig(sky()) && !synlig(id('skyliste')));
    });
  },

  async fellesInnlogging() {
    await this.medFellesbase(async ({ base, OLA, m, lager, levende, settProsjekt, prefiks }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      const side = () => document.getElementById('innlogging');

      /* -- utlogget: siden kommer, feil passord står, riktig passord slipper inn -- */
      let ferdig = false;
      const start = Innlogging.start(App, base).then(() => { ferdig = true; });
      await this.ventTil(() => side());
      this.sjekk('utlogget viser innloggingssiden', !!side());
      this.sjekk('  med e-post- og passordfelt',
        !!side() && !!side().querySelector('input[type=email]') && !!side().querySelector('input[type=password]'));
      const tekst = side() ? side().textContent : '';
      this.sjekk('  med «Logg inn i HM Grunnlag» og hvor passordet kommer fra',
        tekst.includes('Logg inn i HM Grunnlag') && tekst.includes('Samme e-post og passord som i Hauge Maskin-appen.')
        && tekst.includes('Tilgang får du fra den som styrer adminbordet.'), tekst);
      this.sjekk('  og uten registrering og «glemt passord»', !/registrer|glemt/i.test(tekst));
      this.sjekk('  og den ligger over alt annet', !!side() && Number(getComputedStyle(side()).zIndex) > 4000);

      this.fyllInnlogging(OLA.epost, 'feil');
      await this.ventTil(() => side() && side().textContent.includes('Feil e-post eller passord'));
      this.sjekk('feil passord gir melding og står',
        !!side() && side().textContent.includes('Feil e-post eller passord') && !ferdig && Lager.felles === null);

      this.fyllInnlogging(OLA.epost, OLA.passord);
      await this.ventTil(() => ferdig);
      this.sjekk('riktig passord lukker siden og setter Lager.felles', ferdig && !side() && !!Lager.felles);
      await start;

      const knapp = () => document.getElementById('knappBruker');
      this.sjekk('brukerknappen viser e-posten', !!knapp() && knapp().textContent.trim() === OLA.epost,
        knapp() ? knapp().textContent : 'ingen knapp');
      /* BRUKERKNAPPEN STÅR FRAMME I TOPPEN, foran ☰ – ikke inne i menyen,
         der PDF ligger nå. På telefonen er det ikke plass: der ligger den i
         ☰ med e-posten, som Lagre, og toppen holder én rad. */
      const synlig = e => !!e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null);
      this.sjekk('  og står framme i toppen, foran ☰',
        !!knapp() && knapp().nextElementSibling === document.getElementById('knappMeny') && synlig(knapp())
        && !document.getElementById('toppmeny').contains(knapp()));
      const tlf = await this.somTelefon();
      this.sjekk('  på telefonen ligger den i ☰, med e-posten',
        document.getElementById('toppmeny').contains(knapp()) && knapp().textContent.trim() === OLA.epost, knapp().textContent);
      this.sjekk('  og toppen er én rad på 390 px', tlf.enRad(), tlf.beskriv());
      this.sjekk('  og ingenting stikker ut til siden', tlf.bred(), String(document.body.scrollWidth));
      await tlf.tilbake();
      this.sjekk('  tilbake på PC står den foran ☰ igjen',
        knapp().nextElementSibling === document.getElementById('knappMeny') && synlig(knapp()));

      /* -- logg ut spør når noe ikke er sendt -- */
      base.nede = true;
      await Lager.felles.lagre(prefiks + 'usendt', { navn: prefiks + 'usendt', anlegg: [] });
      base.nede = false;
      knapp().click();
      const panel = () => document.getElementById('brukerpanel');
      await this.ventTil(() => panel() && !panel().classList.contains('skjult'));
      this.sjekk('brukerpanelet sier hvem som er innlogget',
        !!panel() && panel().textContent.includes('Innlogget som ' + OLA.epost));
      this.sjekk('  og hvor mye som ikke er sendt', !!panel() && /1 .*ikke sendt/i.test(panel().textContent),
        panel() ? panel().textContent : '');
      this.knappMedTekst(panel(), 'Logg ut').click();
      await this.ventTil(() => /ikke sendt/i.test(this.dialogTekst()));
      this.sjekk('logg ut spør når noe ikke er sendt', /ikke sendt/i.test(this.dialogTekst()), this.dialogTekst());
      document.getElementById('bekreftNei').click();
      await this.vent(50);
      this.sjekk('  og et nei lar deg være innlogget', !!Lager.felles && !!base.innlogget && !side());

      /* -- fjernet tilgang midt i økta: tilbyr nedlasting og fjerner kopiene -- */
      const nedlastet = [];
      Lager.lastNed = (navn, innhold) => nedlastet.push({ navn, innhold });
      const navn = prefiks + 'tilgang';
      settProsjekt(navn);
      App._aapnetSom = navn;              // navnet er prosjektets: rett til lagringen
      base.tilgang = false;
      const lagring = App.lagre();
      const pauseFoer = App.autolagringPause;
      await this.ventTil(() => this.dialogTekst().includes('ikke lenger tilgang'));
      this.sjekk('tilgang fjernet midt i økta: beskjed om usendte endringer',
        this.dialogTekst().includes('Du har ikke lenger tilgang til HM Grunnlag. Du har endringer som ikke er sendt – last dem ned som fil først.'),
        this.dialogTekst());
      // en endring i det åpne prosjektet som ikke er lagret ennå, skal også med i fila
      App.P._prove = 'siste endring';
      const lastNed = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Last ned fila');
      if (lastNed) lastNed.click();
      // R13: kopiene fjernes først når brukeren sier at fila er lagret
      await this.ventTil(() => this.dialogTekst().includes('Fikk du lagret fila?'));
      this.sjekk('  og spør om fila ble lagret før noe fjernes',
        this.dialogTekst().includes('Fikk du lagret fila?') && !side()
        && [...m.values()].some(r => r.bruker === OLA.id && !r.sendt),
        this.dialogTekst());
      const ja = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Ja, den er lagret');
      this.sjekk('  med «Ja, den er lagret» og «Nei»',
        !!ja && !!this.knappMedTekst(document.getElementById('dialoginnhold'), 'Nei'));
      if (ja) ja.click();
      await this.ventTil(() => side() && side().textContent.includes('Du har ikke tilgang'));
      await lagring;
      this.sjekk('fjernet tilgang tilbyr nedlasting og fjerner kopiene etter et ja',
        nedlastet.length === 1 && [...m.values()].filter(r => r.bruker === OLA.id).length === 0,
        nedlastet.length + ' nedlastinger, ' + m.size + ' rader igjen');
      const fil = nedlastet.length ? JSON.parse([].concat(nedlastet[0].innhold).join('')) : null;
      this.sjekk('  fila er en samlefil med de usendte prosjektene',
        !!fil && fil.massekalk === 1 && Array.isArray(fil.prosjekter)
        && fil.prosjekter.some(p => p.navn === navn) && fil.prosjekter.some(p => p.navn === prefiks + 'usendt'),
        fil ? fil.prosjekter.map(p => p.navn).join(', ') : 'ingen fil');
      this.sjekk('  og det åpne prosjektets ulagrede endring er med',
        !!fil && fil.prosjekter.filter(p => p.navn === navn).length === 1
        && fil.prosjekter.find(p => p.navn === navn)._prove === 'siste endring',
        fil ? JSON.stringify(fil.prosjekter.map(p => p.navn + ':' + p._prove)) : 'ingen fil');
      this.sjekk('  og innloggingssiden sier hvorfor',
        !!side() && side().textContent.includes('Du har ikke tilgang til HM Grunnlag. Kontakt den som styrer adminbordet.'));
      this.sjekk('  og brukeren er logget ut', !base.innlogget && Lager.felles === null);
      // autolagringen står til neste innlogging – ellers skrev den i det lokale lageret
      this.sjekk('  og autolagringen står til man er inne igjen', App.autolagringPause === pauseFoer + 1,
        pauseFoer + ' → ' + App.autolagringPause);
      App.autolagringPause--;
      try { await App.autolagre(); } finally { App.autolagringPause++; }
      this.sjekk('  og ingenting havner i det lokale lageret', !(await Lager._hent(navn)));
      Innlogging.stopp();
      this.sjekk('  og pausen slippes igjen', App.autolagringPause === pauseFoer, String(App.autolagringPause));

      /* -- fila kunne ikke lages: det usendte blir liggende -- */
      const foerEksport = Lager.eksporterAlle;
      base.tilgang = true;
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      await Lager.felles.lagre(prefiks + 'sendt før', { navn: prefiks + 'sendt før', anlegg: [] });
      base.nede = true;
      await Lager.felles.lagre(prefiks + 'reddet', { navn: prefiks + 'reddet', anlegg: [] });
      base.nede = false;
      base.tilgang = false;
      Lager.eksporterAlle = async () => { throw new Error('for lite minne'); };
      // det åpne prosjektet har en endring som bare finnes i minnet
      const apentNavn = prefiks + 'apent';
      settProsjekt(apentNavn);
      App._aapnetSom = apentNavn;
      App.P._prove = 'bare i minnet';
      const fjerning = Innlogging.fjernetTilgang();
      await this.ventTil(() => this.dialogTekst().includes('ikke lenger tilgang'));
      const ln2 = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Last ned fila');
      if (ln2) ln2.click();
      await fjerning;
      await this.ventTil(() => side());
      this.sjekk('fila feilet: de usendte radene blir liggende',
        [...m.values()].some(r => r.bruker === OLA.id && r.navn === prefiks + 'reddet' && !r.sendt), m.size + ' rader');
      this.sjekk('  og det sendte fjernes', ![...m.values()].some(r => r.navn === prefiks + 'sendt før'));
      this.sjekk('  og det spørres ikke om fila (den finnes ikke)', !this.dialogTekst().includes('Fikk du lagret fila?'));
      this.sjekk('  og innloggingssiden sier det',
        !!side() && side().textContent.includes('ligger fortsatt på maskinen'), side() ? side().textContent : '');
      const apenRad = [...m.values()].find(r => r.bruker === OLA.id && r.navn === apentNavn);
      this.sjekk('  og det åpne prosjektets endring er skrevet til maskinen som ikke sendt',
        !!apenRad && !apenRad.sendt && apenRad.data && apenRad.data._prove === 'bare i minnet',
        apenRad ? JSON.stringify({ sendt: apenRad.sendt, prove: apenRad.data && apenRad.data._prove }) : 'ingen rad');
      Innlogging.stopp();
      m.clear();
      Lager.eksporterAlle = foerEksport;

      /* -- R13: «Nei» (eller lukket) på «Fikk du lagret fila?»: det usendte blir liggende -- */
      for (const svar of ['Nei', 'Lukk']) {
        base.tilgang = true;
        base.innlogget = { id: OLA.id, epost: OLA.epost };
        await Innlogging.start(App, base);
        const usendtNavn = prefiks + 'nei usendt ' + svar, sendtNavn = prefiks + 'nei sendt ' + svar;
        await Lager.felles.lagre(sendtNavn, { navn: sendtNavn, anlegg: [] });
        base.nede = true;
        await Lager.felles.lagre(usendtNavn, { navn: usendtNavn, anlegg: [] });
        base.nede = false;
        const apentNei = prefiks + 'nei apent ' + svar;
        settProsjekt(apentNei);
        App._aapnetSom = apentNei;
        App.P._prove = 'bare i minnet';
        nedlastet.length = 0;
        base.tilgang = false;
        const f = Innlogging.fjernetTilgang();
        await this.ventTil(() => this.dialogTekst().includes('ikke lenger tilgang'));
        const ln = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Last ned fila');
        if (ln) ln.click();
        await this.ventTil(() => this.dialogTekst().includes('Fikk du lagret fila?'));
        if (svar === 'Nei') {
          const nei = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Nei');
          if (nei) nei.click();
        } else document.getElementById('dialogLukk').click();
        await f;
        await this.ventTil(() => side());
        const mine = [...m.values()].filter(r => r.bruker === OLA.id);
        this.sjekk(`«${svar}» på spørsmålet om fila: det usendte blir liggende, det sendte fjernes`,
          nedlastet.length === 1 && mine.some(r => r.navn === usendtNavn && !r.sendt) && !mine.some(r => r.navn === sendtNavn),
          mine.map(r => r.navn + (r.sendt ? ' (sendt)' : '')).join(', '));
        this.sjekk('  og det åpne prosjektet er skrevet til maskinen',
          mine.some(r => r.navn === apentNei && !r.sendt && r.data && r.data._prove === 'bare i minnet'));
        this.sjekk('  og innloggingssiden sier det', !!side() && side().textContent.includes('ligger fortsatt på maskinen'),
          side() ? side().textContent : '');
        Innlogging.stopp();
        m.clear();
      }

      /* -- uten tilgang fra start: tydelig beskjed, ingen prosjekter -- */
      lager.rader.push({ navn: prefiks + 'hemmelig', data: { navn: 'x', anlegg: [] }, versjon: 1,
        endret: new Date().toISOString(), endret_av: 'kari@hm.no', slettet: null });
      base.tilgang = false;
      Innlogging.start(App, base);
      await this.ventTil(() => side());
      this.fyllInnlogging(OLA.epost, OLA.passord);
      await this.ventTil(() => side() && side().textContent.includes('Du har ikke tilgang'));
      this.sjekk('uten tilgang: tydelig beskjed, ingen prosjekter',
        !!side() && side().textContent.includes('Du har ikke tilgang til HM Grunnlag. Kontakt den som styrer adminbordet.')
        && Lager.felles === null && !base.innlogget);
      Innlogging.stopp();

      /* -- et tilgangskall som feiler er ikke et nei -- */
      base.tilgang = 'feil';
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      base.sist = base.innlogget;
      await Innlogging.start(App, base);
      this.sjekk('et tilgangskall som feiler er ikke et nei',
        !side() && !!Lager.felles && !!base.innlogget, side() ? side().textContent : '');
      this.sjekk('  og det sies at det prøves igjen',
        String(App._sisteStatus).includes('Fikk ikke sjekket tilgangen – prøver igjen'), App._sisteStatus);
      Innlogging.stopp();
      Lager.felles = null;

      /* -- uten nett og sist bruker kjent: åpner lokalt -- */
      base.tilgang = true;
      base.innlogget = null;
      base.sist = { id: OLA.id, epost: OLA.epost };
      base.nede = true;
      await Innlogging.start(App, base);
      this.sjekk('uten nett og sist bruker kjent åpner lokalt', !side() && !!Lager.felles);
      this.sjekk('  og brukerknappen sier «Uten nett – jobber lokalt»',
        !!knapp() && knapp().textContent.trim() === 'Uten nett – jobber lokalt', knapp() ? knapp().textContent : 'ingen knapp');
      // det som lagres i felten, sendes når nettet og økta er tilbake
      const nFelt = prefiks + 'felten';
      await Lager.felles.lagre(nFelt, { navn: nFelt, anlegg: [] });
      base.nede = false;
      base.innlogget = { id: OLA.id, epost: OLA.epost };   // økta lå i nettleseren
      window.dispatchEvent(new Event('online'));
      await this.ventTil(() => levende(nFelt) && knapp() && knapp().textContent.trim() === OLA.epost);
      this.sjekk('  og når nettet er tilbake, sendes det og knappen viser e-posten',
        !!levende(nFelt) && !!knapp() && knapp().textContent.trim() === OLA.epost && Innlogging.tilstand === 'innlogget',
        (knapp() ? knapp().textContent : 'ingen knapp') + ' / ' + Innlogging.tilstand);
      Innlogging.stopp();
      Lager.felles = null;
      base.nede = false;

      /* -- utløpt økt: innloggingen kommer, prosjektet blir stående og sendes etterpå -- */
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const n2 = prefiks + 'utlopt';
      settProsjekt(n2);
      App._aapnetSom = n2;
      const foerP = JSON.stringify(App.P);
      base.utlopt = true;
      await App.lagre();
      await this.ventTil(() => side());
      this.sjekk('utløpt økt viser innloggingen og beholder prosjektet',
        !!side() && App.P.navn === n2 && JSON.stringify(App.P) === foerP);
      this.fyllInnlogging(OLA.epost, OLA.passord);
      await this.ventTil(() => !side() && levende(n2));
      this.sjekk('  og prosjektet sendes når man er inne igjen', !side() && !!levende(n2));
    });
  },

  async fellesKonflikt() {
    await this.medFellesbase(async ({ base, kari, OLA, lagreKall, levende, settProsjekt, prefiks }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const spurt = [];
      App.bekreft = tekst => { spurt.push(tekst); return Promise.resolve(false); };
      const nokkel = d => Fellessynk.innholdsnokkel(d);

      /** Ola lagrer, Kari lagrer over, Ola lagrer igjen: konflikt. Gir løftet til Olas lagring. */
      const lagKonflikt = async (navn, slett) => {
        settProsjekt(navn);
        await App.lagre();
        const v = levende(navn).versjon;
        if (slett) await kari.slett(navn, v);
        else {
          const hennes = Object.assign(JSON.parse(JSON.stringify(App.P)), { _prove: 'kari' });
          await kari.lagre(navn, hennes, v, await nokkel(hennes));
        }
        App.P._prove = 'ola';
        return App.lagre();
      };

      /* -- endret av en annen: Hent deres versjon -- */
      const n1 = prefiks + 'vegen';
      const kallFoer = lagreKall();
      const l1 = lagKonflikt(n1);
      await this.ventTil(() => this.dialogTekst().includes('lagret'));
      this.sjekk('lagre ved konflikt viser dialogen',
        this.dialogTekst().includes(`kari@hm.no lagret «${n1}» kl. `) && this.dialogTekst().includes('etter at du åpnet det.'),
        this.dialogTekst());
      this.sjekk('  med Hent deres versjon og Lagre min som kopi',
        !!this.knappMedTekst(document.getElementById('dialoginnhold'), 'Hent deres versjon')
        && !!this.knappMedTekst(document.getElementById('dialoginnhold'), 'Lagre min som kopi'));
      // et tilfeldig Enter skal ikke velge noe om andres arbeid
      this.sjekk('  og fokus står på Lukk, ikke på et valg', document.activeElement === document.getElementById('dialogLukk'),
        document.activeElement ? document.activeElement.textContent : 'ingen');

      // autolagringen står mens valget ikke er tatt
      const kallMedDialog = lagreKall();
      App.P._prove = 'ola igjen';
      App.autolagringPause--;
      try { await App.autolagre(); await App.autolagre(); } finally { App.autolagringPause++; }
      this.sjekk('autolagre stopper mens konflikten er åpen',
        lagreKall() === kallMedDialog && kallMedDialog - kallFoer === 3,
        `${kallMedDialog - kallFoer} kall før dialogen, ${lagreKall() - kallMedDialog} mens den sto`);
      App.P._prove = 'ola';

      /* Pausen løftes: med den på spør `apne` aldri, og prøven under ville
         vært grønn uansett. Det ulagrede ligger i kopien – da skal det ikke spørres. */
      App.autolagringPause--;
      try {
        this.knappMedTekst(document.getElementById('dialoginnhold'), 'Hent deres versjon').click();
        await l1;
      } finally {
        App.autolagringPause++;
        clearTimeout(App._autolagring);
      }
      const kopi = levende(n1 + ' (din kopi)');
      this.sjekk('Hent deres versjon gir Karis data og min som (din kopi)',
        App.P._prove === 'kari' && App.P.navn === n1 && !!kopi && kopi.data._prove === 'ola',
        `åpent: ${App.P._prove}, kopi: ${kopi ? kopi.data._prove : 'ingen'}`);
      this.sjekk('  åpnet uten ulagret-spørsmålet', spurt.length === 0 && App._aapnetSom === n1, spurt.join(' | '));
      this.sjekk('  og ingenting står igjen usendt', (await Lager.felles.ikkeSendt()) === 0);

      /* -- Lagre min som kopi -- */
      const n2 = prefiks + 'tomta';
      const l2 = lagKonflikt(n2);
      await this.ventTil(() => this.dialogTekst().includes('lagret'));
      this.knappMedTekst(document.getElementById('dialoginnhold'), 'Lagre min som kopi').click();
      await l2;
      this.sjekk('Lagre min som kopi gir (2) og P.navn følger',
        App.P.navn === n2 + ' (2)' && App._aapnetSom === n2 + ' (2)'
        && document.getElementById('prosjektnavn').value === n2 + ' (2)'
        && !!levende(n2 + ' (2)') && levende(n2 + ' (2)').data._prove === 'ola'
        && levende(n2).data._prove === 'kari',
        App.P.navn);
      this.sjekk('  og originalen står ikke igjen som usendt konflikt', (await Lager.felles.ikkeSendt()) === 0);

      /* -- lukket dialog: ikke lagret, og det sies -- */
      const n3 = prefiks + 'lukket';
      const l3 = lagKonflikt(n3);
      await this.ventTil(() => this.dialogTekst().includes('lagret'));
      document.getElementById('dialogLukk').click();
      await l3;
      this.sjekk('lukket konfliktdialog lagrer ingenting og sier fra',
        String(App._sisteStatus).includes(`Ikke lagret – «${n3}» er endret av en annen. Trykk Lagre for å velge.`)
        && levende(n3).data._prove === 'kari' && App._konfliktApen === null, App._sisteStatus);
      // «Trykk Lagre for å velge»: autolagringen tar ikke opp dialogen igjen etter neste endring
      const kallLukket = lagreKall();
      App.P._prove = 'ola etter lukking';
      App.autolagringPause--;
      try { await App.autolagre(); } finally { App.autolagringPause++; }
      this.sjekk('lukket konflikt: autolagringen sender ikke og spør ikke igjen',
        lagreKall() === kallLukket && !this.dialogTekst(), `${lagreKall() - kallLukket} kall, dialog: ${this.dialogTekst()}`);
      const l3b = App.lagre();
      await this.ventTil(() => this.dialogTekst().includes('lagret'));
      this.sjekk('  men Lagre viser dialogen igjen', this.dialogTekst().includes(`lagret «${n3}»`), this.dialogTekst());
      document.getElementById('dialogLukk').click();
      await l3b;
      await Lager.felles.hentFraBasen(n3);   // konflikten ryddes, så merket under måler bare det som skjer der
      // åpnet på nytt (for å se den andres versjon): da lagres det av seg selv igjen
      await App.apne(n3);
      App.P._prove = 'ola etter ny åpning';
      const kallApnet = lagreKall();
      App.autolagringPause--;
      try { await App.autolagre(); } finally { App.autolagringPause++; }
      this.sjekk('  og åpnes prosjektet på nytt, lagrer autolagringen igjen',
        lagreKall() === kallApnet + 1 && levende(n3).data._prove === 'ola etter ny åpning',
        `${lagreKall() - kallApnet} kall`);

      /* -- to lagringer på vei samtidig: én dialog -- */
      const n7 = prefiks + 'samtidig';
      settProsjekt(n7);
      await App.lagre();
      {
        const hennes = Object.assign(JSON.parse(JSON.stringify(App.P)), { _prove: 'kari' });
        await kari.lagre(n7, hennes, levende(n7).versjon, await nokkel(hennes));
      }
      App.P._prove = 'ola samtidig';
      let dialoger = 0;
      const ekteKonflikt = Innlogging.konflikt;
      Innlogging.konflikt = function (...a) { dialoger++; return ekteKonflikt.apply(this, a); };
      let slipp;
      base.forLagre = () => new Promise(r => { slipp = r; });
      App.autolagringPause--;
      try {
        const a1 = App.autolagre(), a2 = App.autolagre(), a3 = App.lagre();
        await this.ventTil(() => slipp);
        base.forLagre = null;
        slipp();
        await this.ventTil(() => this.dialogTekst().includes('lagret'));
        await this.vent(150);                      // de andre svarene rekker fram
        this.sjekk('to lagringer på vei samtidig gir én konfliktdialog', dialoger === 1, dialoger + ' dialoger');
        document.getElementById('dialogLukk').click();
        await Promise.all([a1, a2, a3]);
        this.sjekk('  og ingen står igjen og venter', dialoger === 1 && !this.dialogTekst() && App._konfliktApen === null,
          dialoger + ' dialoger');
      } finally {
        App.autolagringPause++;
        base.forLagre = null;
        Innlogging.konflikt = ekteKonflikt;
      }
      await Lager.felles.hentFraBasen(n7);

      /* -- slettet av en annen: Gjenopprett med mine endringer -- */
      const n4 = prefiks + 'slettet';
      const l4 = lagKonflikt(n4, true);
      await this.ventTil(() => this.dialogTekst().includes('slettet'));
      this.sjekk('slettet av en annen gir egen tekst',
        this.dialogTekst().includes(`kari@hm.no slettet «${n4}» kl. `), this.dialogTekst());
      const gjenopprett = this.knappMedTekst(document.getElementById('dialoginnhold'), 'Gjenopprett med mine endringer');
      if (gjenopprett) gjenopprett.click(); else document.getElementById('dialogLukk').click();
      await l4;
      this.sjekk('slettet av en annen: Gjenopprett med mine endringer',
        !!gjenopprett && !!levende(n4) && levende(n4).data._prove === 'ola' && App.P.navn === n4);

      /* -- uten nett: ikke-sendt-merket, og synk når nettet er tilbake -- */
      const n5 = prefiks + 'feltet';
      settProsjekt(n5);
      base.nede = true;
      await App.lagre();
      this.sjekk('uten nett: lagret på maskinen og sagt fra',
        String(App._sisteStatus).includes(`Lagret «${n5}» på maskinen – sendes til fellesbasen når nettet er tilbake`), App._sisteStatus);
      const lagreknapp = document.getElementById('knappLagre');
      await this.ventTil(() => lagreknapp.classList.contains('ikke-sendt'));
      this.sjekk('uten nett: Lagre-knappen får ikke-sendt-merket',
        lagreknapp.classList.contains('ikke-sendt')
        && lagreknapp.title === 'Lagret på maskinen – ikke sendt til fellesbasen ennå', lagreknapp.title);
      base.nede = false;
      window.dispatchEvent(new Event('online'));
      await this.ventTil(() => !lagreknapp.classList.contains('ikke-sendt') && levende(n5));
      this.sjekk('synk etter online fjerner det', !lagreknapp.classList.contains('ikke-sendt') && !!levende(n5));

      /* -- prosjektlista: hvem som lagret sist, og «Ikke sendt» for det som ikke er sendt -- */
      const n6 = prefiks + 'usendt';
      base.nede = true;
      await Lager.felles.lagre(n6, { navn: n6, anlegg: [] });
      base.nede = false;
      await App.apneDialog();
      const rad = navn => {
        const el = document.querySelector(`#dialoginnhold [data-navn="${CSS.escape(navn)}"]`);
        return el ? el.textContent : '';
      };
      this.sjekk('prosjektlista viser «sist lagret av»', rad(n1).includes('· kari@hm.no'), rad(n1));
      this.sjekk('  og «Ikke sendt» i stedet for hvem, på det som ikke er sendt',
        rad(n6).includes('Ikke sendt') && !rad(n6).includes(OLA.id), rad(n6));
      this.sjekk('  og notisen sier at prosjektene er felles',
        this.dialogTekst().includes('Prosjektene ligger i fellesbasen. Alle med tilgang ser dem.'));
      document.getElementById('dialog').classList.add('skjult');

      /* -- synk: en sletting sies som sletting, ikke som «endret» -- */
      const n8 = prefiks + 'slettet i synk';
      await Lager.felles.lagre(n8, { navn: n8, anlegg: [] });
      await kari.slett(n8, levende(n8).versjon);
      base.nede = true;
      await Lager.felles.lagre(n8, { navn: n8, anlegg: [], _prove: 'ola' });
      base.nede = false;
      await Lager.felles.synk();               // konflikten står på raden
      await Innlogging.synk();
      this.sjekk('synk: slettet av en annen sies som slettet, med hvem',
        String(App._sisteStatus).includes(`«${n8}» er slettet av kari@hm.no`) && !String(App._sisteStatus).includes('endret av'),
        App._sisteStatus);
    });
  },

  async fellesOpplasting() {
    await this.medFellesbase(async ({ base, lager, OLA, KARI, prefiks, levende, lagreKall }) => {
      const a = { navn: prefiks + 'a', anlegg: [{ type: 'veg', ip: [] }], _prove: 'a' };
      const b = { navn: prefiks + 'b', anlegg: [{ type: 'veg', ip: [] }], _prove: 'b' };
      await Lager._lagre(a.navn, a);
      await Lager._lagre(b.navn, b);
      // b finnes alt i basen, med det samme innholdet, under et annet navn
      lager.rader.push({ navn: prefiks + 'b fra kari', data: JSON.parse(JSON.stringify(b)), versjon: 1,
        innholdsnokkel: await Fellessynk.innholdsnokkel(b), endret: new Date().toISOString(),
        endret_av: 'kari@hm.no', slettet: null });
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      this.sjekk('første innlogging laster opp de lokale prosjektene',
        !!levende(a.navn) && !levende(b.navn)
        && String(Innlogging.oppsummering).includes('1 lastet opp, 1 fantes fra før'),
        Innlogging.oppsummering);
      this.sjekk('  og det huskes for maskinen, ikke per bruker',
        localStorage.getItem('massekalk.fellesbase.opplastet') != null
        && localStorage.getItem('massekalk.fellesbase.opplastet.' + OLA.id) == null);
      this.sjekk('de lokale prosjektene blir liggende',
        !!(await Lager._hent(a.navn)) && !!(await Lager._hent(b.navn)));

      Innlogging.stopp();
      Lager.felles = null;
      const foer = lagreKall();
      await Innlogging.start(App, base);
      this.sjekk('andre innlogging laster ikke opp på nytt', lagreKall() === foer, (lagreKall() - foer) + ' nye kall');
      // en annen bruker på samme maskin: de lokale prosjektene er alt lastet opp
      Innlogging.stopp();
      Lager.felles = null;
      base.innlogget = { id: KARI.id, epost: KARI.epost };
      await Innlogging.start(App, base);
      this.sjekk('  heller ikke for en annen bruker på samme maskin', lagreKall() === foer && Innlogging.bruker.id === KARI.id,
        (lagreKall() - foer) + ' nye kall');
      Innlogging.stopp();
      Lager.felles = null;
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);

      /* Tegningsoppryddingen i felles modus: en tegning som bare et lokalt
         prosjekt (sikkerhetskopien) bruker, skal ikke slettes. */
      if (typeof TegningUI !== 'undefined' && Tegningslager.tilgjengelig()) {
        const tid = prefiks + 'tegning';
        const lokal = prefiks + 'med tegning';
        await Tegningslager.lagre(tid, new Uint8Array([37, 80, 68, 70, 45]));
        await Lager._lagre(lokal, { navn: lokal, anlegg: [{ type: 'veg', ip: [] }], tegninger: [{ id: tid }] });
        try {
          const henteKall = () => lager.kall.filter(k => k.hva === 'hent').length;
          const hentFoer = henteKall();
          const ryddet = await TegningUI.ryddLager({ minAlder: 0, kun: [tid] });
          this.sjekk('ryddLager i felles modus lar tegningen til et lokalt prosjekt stå',
            ryddet.length === 0 && !!(await Tegningslager.hent(tid)), 'ryddet: ' + ryddet.join(', '));
          this.sjekk('  og henter ingenting fra fellesbasen', henteKall() === hentFoer,
            (henteKall() - hentFoer) + ' hent-kall');
          // og i bufferet: en usendt rad som bruker den, holder den også
          await Lager._slett(lokal);
          await Fellesbuffer.put({ nokkel: 'annen-bruker\u0000x', bruker: 'annen-bruker', navn: 'x', endret: '1',
            data: { navn: 'x', anlegg: [], tegninger: [{ id: tid }] }, versjon: null, sendt: false });
          const ryddet2 = await TegningUI.ryddLager({ minAlder: 0, kun: [tid] });
          this.sjekk('  heller ikke når bare en usendt rad (også en annens) bruker den',
            ryddet2.length === 0 && !!(await Tegningslager.hent(tid)), 'ryddet: ' + ryddet2.join(', '));
          await Fellesbuffer.slett('annen-bruker\u0000x');
          const ryddet3 = await TegningUI.ryddLager({ minAlder: 0, kun: [tid] });
          this.sjekk('  men ingen som bruker den: da ryddes den', ryddet3.length === 1, 'ryddet: ' + ryddet3.join(', '));
        } finally {
          await Tegningslager.slett(tid);
        }
      }

      let saadd = 0;
      const ekte = Lager._lagre;
      Lager._lagre = function (...x) { saadd++; return ekte.apply(this, x); };
      try { await Lager.saFrø(); } finally { Lager._lagre = ekte; }
      this.sjekk('demoen sås ikke i felles modus', saadd === 0 && !levende('Ydestad demo'));

      // R1: importen teller mot basens navn
      const fil = new File([JSON.stringify({ navn: a.navn, anlegg: [{ type: 'veg', ip: [] }], _prove: 'import' })],
        'p.json', { type: 'application/json' });
      const lagt = await Lager.importer(fil);
      this.sjekk('import i felles modus gir (2) mot basens navn',
        lagt.length === 1 && lagt[0] === a.navn + ' (2)' && !!levende(a.navn + ' (2)')
        && levende(a.navn + ' (2)').data._prove === 'import', lagt.join(', '));
    });
  },

  /** Uten nett: gårsdagens prosjekter (alt sendt) står i lista og kan åpnes. */
  async fellesUtenNett() {
    await this.medFellesbase(async ({ base, OLA, prefiks, levende, settProsjekt }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const navn = prefiks + 'i går';
      settProsjekt(navn);
      App.P._prove = 'sendt i går';
      await App.lagre();
      this.sjekk('uten nett: prosjektet er sendt først', !!levende(navn) && (await Lager.felles.ikkeSendt()) === 0);
      settProsjekt(prefiks + 'noe annet');
      App._lagretSom = JSON.stringify(App.P);     // ingenting ulagret: åpningen spør ikke
      base.nede = true;
      try {
        await App.apneDialog();
        const el = document.querySelector(`#dialoginnhold [data-navn="${CSS.escape(navn)}"]`);
        this.sjekk('uten nett: det sendte prosjektet står i lista', !!el, this.dialogTekst());
        this.sjekk('  merket som lokal kopi uten nett', !!el && el.textContent.includes('Uten nett – lokal kopi'),
          el ? el.textContent : '');
        this.sjekk('  og notisen sier at lista er kopiene på maskinen',
          this.dialogTekst().includes('Uten nett – lista viser kopiene på denne maskinen.'), this.dialogTekst());
        if (el) el.click();
        await this.ventTil(() => App.P.navn === navn && App.P._prove === 'sendt i går');
        this.sjekk('  og det kan åpnes', App.P.navn === navn && App.P._prove === 'sendt i går', App.P.navn);
      } finally {
        base.nede = false;
        document.getElementById('dialog').classList.add('skjult');
      }
    });
  },

  /**
   * En endring som gjøres mens en lagring henger på nettet, er ikke lagret når
   * lagringen kommer fram – og den lagres neste gang. Og en autolagring som
   * fyrer mens den forrige sender, lagrer endringen når den er ferdig.
   */
  async fellesLagringUnderveis() {
    await this.medFellesbase(async ({ base, OLA, m, prefiks, levende, settProsjekt }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const navn = prefiks + 'underveis';
      settProsjekt(navn);
      App._aapnetSom = navn;
      let slipp = null;
      const hold = () => { slipp = null; base.forLagre = () => new Promise(r => { slipp = r; }); };
      const slippHold = () => { base.forLagre = null; if (slipp) slipp(); };
      App.autolagringPause--;
      try {
        // autolagringen
        App.P._prove = 'før';
        hold();
        const a1 = App.autolagre();
        await this.ventTil(() => slipp);
        App.P._prove = 'under lagringen';
        slippHold();
        await a1;
        clearTimeout(App._autolagring);
        const rad = m.get(OLA.id + '\u0000' + navn);
        this.sjekk('endring under en autolagring som henger: fortsatt ulagret etterpå',
          App.harUlagret() && levende(navn) && levende(navn).data._prove === 'før', `harUlagret=${App.harUlagret()}`);
        this.sjekk('  og den lokale kopien har det som ble lagret, ikke endringen',
          !!rad && rad.data._prove === 'før', rad ? rad.data._prove : 'ingen rad');
        await App.autolagre();
        this.sjekk('  og neste autolagring lagrer endringen',
          !App.harUlagret() && levende(navn).data._prove === 'under lagringen', levende(navn).data._prove);

        // Lagre-knappen
        App.P._prove = 'lagre før';
        hold();
        const l1 = App.lagre();
        await this.ventTil(() => slipp);
        App.P._prove = 'lagre under';
        slippHold();
        await l1;
        clearTimeout(App._autolagring);
        this.sjekk('endring under Lagre som henger: fortsatt ulagret etterpå',
          App.harUlagret() && levende(navn).data._prove === 'lagre før', `harUlagret=${App.harUlagret()}`);
        await App.autolagre();
        this.sjekk('  og neste autolagring lagrer den', !App.harUlagret() && levende(navn).data._prove === 'lagre under');

        // en autolagring som kommer mens den forrige sender, lagrer når den er ferdig
        App.P._prove = 'første';
        hold();
        const b1 = App.autolagre();
        await this.ventTil(() => slipp);
        App.P._prove = 'andre';
        const b2 = App.autolagre();
        slippHold();
        await Promise.all([b1, b2]);
        clearTimeout(App._autolagring);
        this.sjekk('autolagring mens en annen sender: endringen lagres når den første er ferdig',
          !App.harUlagret() && levende(navn).data._prove === 'andre', levende(navn).data._prove);
      } finally {
        App.autolagringPause++;
        base.forLagre = null;
        if (slipp) slipp();
        clearTimeout(App._autolagring);
      }
    });
  },

  /**
   * En annen bruker logger inn på samme maskin: det forrige brukerens åpne
   * prosjekt blir ikke med, og hans rader sendes aldri med den nye økta.
   */
  async fellesBrukerbytte() {
    await this.medFellesbase(async ({ base, OLA, KARI, m, lager, prefiks, settProsjekt }) => {
      localStorage.setItem('massekalk.fellesbase.opplastet', '1');
      const side = () => document.getElementById('innlogging');
      App.bekreft = () => Promise.resolve(true);
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);

      /* -- Ola endrer uten nett og logger ut, Kari logger inn -- */
      const navn = prefiks + 'olas';
      settProsjekt(navn);
      App.P._prove = 'ola';
      base.nede = true;
      App.autolagringPause--;
      try { await Innlogging.loggUt(); } finally { App.autolagringPause++; }
      await this.ventTil(() => side());
      base.nede = false;
      this.fyllInnlogging(KARI.epost, KARI.passord);
      await this.ventTil(() => !side() && Innlogging.bruker && Innlogging.bruker.id === KARI.id);
      await Innlogging.klar;
      App.autolagringPause--;
      try { await App.autolagre(); } finally { App.autolagringPause++; }
      clearTimeout(App._autolagring);
      this.sjekk('ny bruker: det forriges prosjekt står ikke åpent',
        App.P.navn !== navn && !App.harInnhold() && App._aapnetSom === null, `${App.P.navn} / ${App._aapnetSom}`);
      this.sjekk('  og Kari har ikke lagret noe under Olas navn',
        !lager.rader.some(r => r.navn === navn) && !lager.kall.some(k => k.hva === 'lagre' && k.epost === KARI.epost),
        JSON.stringify(lager.kall.filter(k => k.epost === KARI.epost)));
      const olas = m.get(OLA.id + '\u0000' + navn);
      this.sjekk('  og Olas endring ligger på maskinen under Ola, ikke sendt',
        !!olas && olas.bruker === OLA.id && !olas.sendt && olas.data._prove === 'ola',
        olas ? JSON.stringify({ sendt: olas.sendt, prove: olas.data._prove }) : 'ingen rad');
      Innlogging.stopp();
      Lager.felles = null;
      m.clear();

      /* -- Olas økt går ut med noe usendt, Kari logger inn: Olas rader sendes ikke med Karis økt -- */
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const usendt = prefiks + 'olas usendte';
      base.nede = true;
      await Lager.felles.lagre(usendt, { navn: usendt, anlegg: [] });
      base.nede = false;
      settProsjekt(prefiks + 'olas åpne');
      App.P._prove = 'olas åpne';
      base.utlopt = true;
      Innlogging.vedFeil(Object.assign(new Error('JWT expired'), { status: 401, code: 'PGRST301' }));
      await this.ventTil(() => side());
      const ekteTilgang = base.harTilgang;
      let slipp = null;
      base.harTilgang = async () => { await new Promise(r => { slipp = r; }); return ekteTilgang(); };
      try {
        this.fyllInnlogging(KARI.epost, KARI.passord);
        await this.ventTil(() => slipp);
        await Innlogging._paNett();          // minuttet går mens tilgangen sjekkes
      } finally {
        base.harTilgang = ekteTilgang;
        if (slipp) slipp();
      }
      await Innlogging.klar;
      this.sjekk('utløpt økt, ny bruker: Olas rader sendes ikke med Karis økt',
        !lager.kall.some(k => k.hva === 'lagre' && k.epost === KARI.epost) && !lager.rader.some(r => r.navn === usendt),
        JSON.stringify(lager.kall.filter(k => k.epost === KARI.epost)));
      const igjen = m.get(OLA.id + '\u0000' + usendt);
      this.sjekk('  og de ligger fortsatt under Ola', !!igjen && !igjen.sendt);
      const apent = m.get(OLA.id + '\u0000' + prefiks + 'olas åpne');
      this.sjekk('  og Olas åpne prosjekt er lagret under Ola og lukket',
        !!apent && !apent.sendt && apent.data._prove === 'olas åpne' && App.P._prove !== 'olas åpne' && !App.harInnhold(),
        apent ? 'rad finnes' : 'ingen rad');
      Innlogging.stopp();
      Lager.felles = null;
      m.clear();

      /* -- samme bruker logger inn igjen etter utløpt økt: prosjektet står (som før) -- */
      base.innlogget = { id: OLA.id, epost: OLA.epost };
      await Innlogging.start(App, base);
      const egen = prefiks + 'olas egen';
      settProsjekt(egen);
      App.P._prove = 'står';
      base.utlopt = true;
      Innlogging.vedFeil(Object.assign(new Error('JWT expired'), { status: 401, code: 'PGRST301' }));
      await this.ventTil(() => side());
      this.fyllInnlogging(OLA.epost, OLA.passord);
      await this.ventTil(() => !side());
      await Innlogging.klar;
      this.sjekk('samme bruker igjen: prosjektet står åpent', App.P.navn === egen && App.P._prove === 'står');
    });
  },

  /** «Ikke sendt»-tallet telles i IndexedDB uten å lese prosjektene. Prøvens egne rader, ryddes etterpå. */
  async fellesbufferTelling() {
    if (typeof indexedDB === 'undefined' || typeof Fellesbuffer.antallUsendt !== 'function') {
      this.sjekk('Fellesbuffer.antallUsendt finnes', false);
      return;
    }
    const bruker = '__prove_telling_' + Date.now();
    const rad = (navn, sendt) => ({ nokkel: bruker + '\u0000' + navn, bruker, navn, endret: '1', data: { navn, stor: 'x'.repeat(1000) },
      versjon: sendt ? 1 : null, sendt, konflikt: null, gammeltNavn: null });
    const rader = [rad('a', false), rad('b', false), rad('c', true)];
    try {
      for (const r of rader) await Fellesbuffer.put(r);
      this.sjekk('to usendte og én sendt gir 2', (await Fellesbuffer.antallUsendt(bruker)) === 2);
      await Fellesbuffer.put(Object.assign(rad('a', true)));
      this.sjekk('  og når den ene blir sendt, 1', (await Fellesbuffer.antallUsendt(bruker)) === 1);
      this.sjekk('  og en annen bruker teller 0', (await Fellesbuffer.antallUsendt(bruker + 'x')) === 0);
      const hentet = await Fellesbuffer.hent(bruker + '\u0000b');
      this.sjekk('  og raden kommer tilbake som den ble lagt inn', !!hentet && hentet.data.stor.length === 1000 && hentet.sendt === false);
      const fp = lagFellesprosjekter({ base: {}, buffer: Fellesbuffer, bruker: { id: bruker } });
      this.sjekk('  og Fellesprosjekter.ikkeSendt bruker tellingen', (await fp.ikkeSendt()) === 1);
    } finally {
      for (const r of rader) { try { await Fellesbuffer.slett(r.nokkel); } catch (e) { /* ryddes neste gang */ } }
    }
  },

  /* ---------------- 2. lagring ---------------- */
  async lagring() {
    const navn = '__test_' + Date.now();
    App.P = App.nyttProsjekt();
    App.P.navn = navn;
    App.P.ip = [{ lat: 58.2958, lon: 7.2098, r: 0 }, { lat: 58.2971, lon: 7.2129, r: 30 }];
    await Lager.lagre(navn, App.P);
    const liste = await Lager.liste();
    this.sjekk('prosjektet kom inn i listen', liste.some(p => p.navn === navn));

    /* Knekkpunktene ligger i anlegget i fila, ikke pa toppniva. `P.ip` er et
       vindu inn i det aktive anlegget, og det vinduet er ikke-tellbart - sa det
       blir hverken lagret eller lest tilbake. Leser man fila rett, ma man ga
       veien om anlegget. */
    const hentet = await Lager.hent(navn);
    const vegen = hentet && hentet.anlegg && hentet.anlegg.find(a => a.type === 'veg');
    this.sjekk('fila lagrer anlegg, ikke løse felt',
      !!vegen && !Object.prototype.hasOwnProperty.call(hentet, 'ip'),
      hentet ? Object.keys(hentet).join(',') : 'ingen fil');
    this.sjekk('hentet prosjekt har samme knekkpunkt',
      !!vegen && vegen.ip.length === 2 && Math.abs(vegen.ip[1].r - 30) < 1e-9);

    const fil = new File([JSON.stringify(hentet)], 't.json', { type: 'application/json' });
    const lagt = await Lager.importer(fil);
    this.sjekk('import gir nytt navn ved kollisjon', lagt.length === 1 && lagt[0] !== navn);
    for (const n of lagt) await Lager.slett(n);

    /* ================================================================
       «UBESTEMT» SKAL IKKE OVERLEVE EN ÅPNING

       Flagget slettes med `delete` når man velger anleggstype, så det finnes
       ikke i den lagrede fila – og åpningen bygger prosjektet som
       `Object.assign(nyttProsjekt(), fila)`, der standardverdien `true` da
       kommer tilbake. Et prosjekt fullt av tegnet geometri kom altså opp som
       «ubestemt», programmet viste «Hva skal du regne på?», og ett klikk der
       byttet ut hele det aktive anlegget. Målt: en tomt med 5 852 m³ skjæring
       ble null. `velgAnleggstype` kaller ikke `merk()`, så det var ikke engang
       en angrepost.
       ================================================================ */
    {
      const foerP = JSON.stringify(App.P);
      const n2 = navn + '_ub';
      App.P = App.nyttProsjekt();
      App.P.navn = n2;
      App.velgAnleggstype('veg');
      App.P.ip = [{ lat: 58.2958, lon: 7.2098, r: 0 }, { lat: 58.2971, lon: 7.2129, r: 30 }];
      await Lager.lagre(n2, App.P);
      const raa = await Lager.hent(n2);
      this.sjekk('  fila bærer ikke «ubestemt» – flagget slettes når man velger',
        !raa.ubestemt, 'ubestemt=' + raa.ubestemt);
      /* Nøyaktig slik `apne` bygger det – TILORDNINGEN er poenget, for det er
         setteren på `P` som kaller `klargjorProsjekt`. Er flagget sant her,
         viser programmet «Hva skal du regne på?» over et ferdig tegnet
         prosjekt. */
      App.P = App.moderniserProsjekt(Object.assign(App.nyttProsjekt(), raa));
      this.sjekk('  og et åpnet prosjekt er ikke «ubestemt»',
        !App.P.ubestemt, 'ubestemt=' + App.P.ubestemt);
      /* Men et HELT NYTT prosjekt skal fortsatt spørre – det er da spørsmålet
         hører hjemme. Uten denne ville «slett flagget alltid» vært grønt. */
      App.P = App.nyttProsjekt();
      this.sjekk('    mens et helt nytt prosjekt fortsatt spør om typen',
        App.P.ubestemt === true, 'ubestemt=' + App.P.ubestemt);

      /* Og vakten i velgAnleggstype: har anlegget geometri, skal det ALDRI
         byttes ut – uansett hva flagget sier. */
      App.P = App.nyttProsjekt();
      App.P.ubestemt = true;
      App.P.ip = [{ lat: 58.2958, lon: 7.2098, r: 0 }, { lat: 58.2971, lon: 7.2129, r: 30 }];
      const foerId = App.anlegg().id, foerAnt = App.P.anlegg.length;
      App.velgAnleggstype('tomt');
      const staar = App.P.anlegg.find(a => a.id === foerId);
      this.sjekk('  et anlegg med geometri overlever et trykk på feil type',
        !!staar && staar.ip && staar.ip.length === 2,
        staar ? (staar.ip || []).length + ' knekkpunkt igjen' : 'ANLEGGET ER BORTE');
      this.sjekk('    og man får et nytt anlegg i stedet',
        App.P.anlegg.length === foerAnt + 1,
        foerAnt + ' → ' + App.P.anlegg.length);
      await Lager.slett(n2);
      App.P = JSON.parse(foerP);
    }

    /* ================================================================
       EN SLETTET RESERVEKOPI SKAL OGSÅ BORT

       `lagre` faller tilbake på localStorage når databasen ikke tar imot – det
       er den blandingstilstanden den er skrevet for. Men `slett` hadde
       `removeItem` bare i `catch`, og å slette en nøkkel som ikke finnes i
       databasen er en VELLYKKET transaksjon. `catch` kjørte aldri,
       reservekopien ble liggende, og prosjektet dukket opp i lista igjen etter
       «Dette kan ikke angres». Klikket man på raden, sto det «Fant ikke
       prosjektet» – en spøkelsesrad man ikke ble kvitt uansett hvor mange
       ganger man trykket Slett.
       ================================================================ */
    {
      const n3 = navn + '_res';
      const rad = { navn: n3, endret: new Date().toISOString(),
        data: { navn: n3, anlegg: [] } };
      // legg en reservekopi rett i localStorage, slik `lagre` gjør ved full kvote
      localStorage.setItem(Lager.NOKKEL + n3, JSON.stringify(rad));
      const foer = (await Lager.liste()).some(p => p.navn === n3);
      this.sjekk('  en reservekopi i localStorage vises i lista',
        foer, foer ? 'står der' : 'kom ikke med');
      await Lager.slett(n3);
      const etter = (await Lager.liste()).some(p => p.navn === n3);
      this.sjekk('    og «Slett» blir kvitt den – ingen spøkelsesrad',
        !etter, etter ? 'STÅR IGJEN i lista' : 'borte');
      this.sjekk('    og reservekopien er faktisk fjernet',
        !localStorage.getItem(Lager.NOKKEL + n3));
      localStorage.removeItem(Lager.NOKKEL + n3);
    }

    await Lager.slett(navn);
    this.sjekk('slettet prosjekt er borte', !(await Lager.hent(navn)));
    this._testnavn = navn;
  },

  /* ---------------- 3. tegne linje ---------------- */
  async tegneLinje() {
    App.P = App.nyttProsjekt();
    App.P.navn = this._testnavn;
    Kart.settModus('tegn');
    this.sjekk('tegnemodus slar seg pa', Kart.modus === 'tegn');
    for (const [lat, lng] of [[58.2958, 7.2098], [58.2964, 7.2114], [58.2971, 7.2129]]) {
      Kart.klikk({ latlng: { lat, lng } });
    }
    this.sjekk('tre knekkpunkt lagt inn', App.P.ip.length === 3);
    await App.oppdater();
    await this.ventPaBeregning();

    this.sjekk('linjeføringen ble bygd', App.linje && App.linje.lengde > 50);
    this.sjekk('terrengfliser ble hentet', App.terreng && App.terreng.fliser.size > 0);
    this.sjekk('ingen fliser manglet', App.terreng.mangler.size === 0, App.terreng.mangler.size + ' manglet');
    this.sjekk('terrengprofil langs linjen', App.terrengProfil && App.terrengProfil.z.some(isFinite));
    this.sjekk('masser ble regnet', App.resultat && isFinite(App.resultat.sum.skjaering));
    this.sjekk('alle massepostene er tall',
      Object.values(App.resultat.sum).every(v => isFinite(v) && v >= 0));
    this.sjekk('kartet tegnet senterlinjen', Kart.lag.linje.getLatLngs().length > 10);
    this.sjekk('fotavtrykket ble tegnet', Kart.lag.venstreFot.getLatLngs().length > 2);
  },

  /* ---------------- 4. profilverktøyene ---------------- */
  async profilverktoy() {
    const brudd = () => { const b = App.tellBrudd(); return b ? b.totalt : 0; };

    App.lagProfilforslag(); App.beregn();
    this.sjekk('«Foreslå profil» gir en profil', App.P.vip.length >= 2);
    this.sjekk('forslaget gir gyldige høyder', App.P.vip.every(v => isFinite(v.z)));

    /* «Massebalanse» skal finne høyden der minst må kjøres, ut og inn – med
       bærelaget. Prøven her sto på `balanse.balanse`, som var målet knappen
       hadde – og den kunne aldri bli rød, for knappen gjorde jo det. Nå
       sammenlignes kjøringen med utgangspunktet og med en profil en halv meter
       opp og ned fra der knappen landet. */
    const kjoring = () => App.kjoringFor(App.resultat.balanse).sum;
    const forKjoring = kjoring();
    await App.balanser();
    const etter = kjoring();
    const ved = d => App.kjoringFor(App.beregnRaskt(App.P.vip.map(v => ({ s: v.s, z: v.laast ? v.z : v.z + d, k: v.k }))).balanse).sum;
    const raskt = App.kjoringFor(App.beregnRaskt(App.P.vip).balanse).sum;
    this.sjekk('«Massebalanse» kjører ikke mer enn før', etter <= forKjoring + 1, `${Math.round(forKjoring)} → ${Math.round(etter)}`);
    this.sjekk('og en halv meter opp eller ned blir det ikke mindre kjøring', ved(0.5) >= raskt - 1 && ved(-0.5) >= raskt - 1,
      `${Math.round(ved(-0.5))} / ${Math.round(raskt)} / ${Math.round(ved(0.5))}`);

    /* Saboter profilen, og kjør begge modusene fra nøyaktig samme
       utgangspunkt. Sammenligner man dem etter hverandre, starter den andre
       fra den førstes svar, og da maler man noe annet enn forskjellen
       mellom modusene. */
    const sabotert = App.P.vip.map((v, i) => ({ s: v.s, z: v.z + (i % 2 ? 7 : -7), k: 1, laast: false }));
    const fra = () => { App.P.vip = sabotert.map(v => ({ ...v })); App.profilEndret(false); App.beregn(); };
    const na = () => ({
      brudd: brudd(), fjell: App.resultat.sum.skjaeringFjell,
      rensk: App.resultat.sum.rensk,
      flyttet: App.resultat.sum.skjaering + App.resultat.sum.fylling
    });

    fra();
    const for_ = na();
    this.sjekk('sabotert profil gir brudd', for_.brudd > 0);

    await App.rettOpp();
    const billigst = na();
    this.sjekk('«Rett opp» fjerner brudd', billigst.brudd < for_.brudd, `${for_.brudd} → ${billigst.brudd}`);
    this.sjekk('«Rett opp» flytter mindre masse', billigst.flyttet < for_.flyttet);

    fra();
    await App.rettOpp('inngrep');
    const inngrep = na();

    /* Begge modusene er lokale søk. Pa et terreng der de to malestokkene
       peker samme vei, lander de nesten pa hverandre, og da sier en streng
       sammenligning mer om støyen enn om modusene. Det som ma holde er at
       ingen av dem gjør det verre enn utgangspunktet, og at hver av dem er
       minst like god som den andre pa sitt eget felt innenfor et par prosent. */
    const slingring = (a, b) => a <= b * 1.03 + 1;
    this.sjekk('«Minst inngrep» gir ikke større fotavtrykk enn «Billigst»',
      slingring(inngrep.rensk, billigst.rensk),
      `inngrep ${Math.round(inngrep.rensk)} mot billigst ${Math.round(billigst.rensk)}`);
    this.sjekk('«Billigst» gir ikke mer sprengning enn «Minst inngrep»',
      slingring(billigst.fjell, inngrep.fjell),
      `billigst ${Math.round(billigst.fjell)} mot inngrep ${Math.round(inngrep.fjell)}`);
    this.sjekk('«Minst inngrep» flytter mindre masse enn utgangspunktet',
      inngrep.flyttet < for_.flyttet, `${Math.round(for_.flyttet)} → ${Math.round(inngrep.flyttet)}`);
    this.sjekk('«Minst inngrep» krymper fotavtrykket',
      inngrep.rensk <= for_.rensk + 1, `${Math.round(for_.rensk)} → ${Math.round(inngrep.rensk)}`);
    this.sjekk('begge modusene gir gyldige tall og færre brudd',
      isFinite(inngrep.fjell) && isFinite(billigst.fjell) && inngrep.brudd <= for_.brudd);


    /* «Optimaliser» skal ikke gjøre det verre. Her sto bare at den kjørte
       uten å kaste – den kunne levert hva som helst. */
    const forOpt = { brudd: brudd(), laste: JSON.stringify(App.P.vip.filter(v => v.laast)) };
    await App.optimaliser();
    this.sjekk('«Optimaliser» gir ikke flere brudd enn før, og rører ikke de låste',
      !!App.resultat && brudd() <= forOpt.brudd && JSON.stringify(App.P.vip.filter(v => v.laast)) === forOpt.laste,
      `${forOpt.brudd} → ${brudd()}`);
  },

  /* ---------------- 5. høyder ---------------- */
  async hoyder() {
    const L = App.linje.lengde;
    App.leggTilHoyde(Math.round(L / 2), 200);
    const p = App.P.vip.find(v => Math.abs(v.s - Math.round(L / 2)) < 0.01);
    this.sjekk('høyde lagt inn på valgt profilnummer', !!p && p.laast);
    this.naer('veglinjen treffer den låste høyden', App.vprofil.hoyde(Math.round(L / 2)), 200, 1e-6);

    const linjer = [];
    for (let s = 0; s <= L; s += 25) linjer.push(`${s.toFixed(0)} ${(150 + s * 0.05).toFixed(2)}`);
    document.getElementById('h_lim').value = linjer.join('\n');
    App.limInnHoyder();
    this.sjekk('innlimt tabell ble lagt inn', App.P.vip.length >= linjer.length - 1);
    this.sjekk('alle innlimte er låst', App.P.vip.every(v => v.laast));
    let verst = 0;
    for (const v of App.P.vip) verst = Math.max(verst, Math.abs(App.vprofil.hoyde(v.s) - v.z));
    this.naer('profilen følger den innlimte tabellen', verst, 0, 1e-6);

    this.sjekk('balansering nekter når alt er låst',
      (await App.balanser(), document.getElementById('statuslinje').textContent.includes('låst')));

    App.fyllHoyder(20);
    this.sjekk('«Fyll hver N m» lager rader', App.P.vip.length > 2);
    this.sjekk('høydetabellen vises', document.querySelectorAll('#hoydeTabell tbody tr').length === App.P.vip.length);

    document.getElementById('h_laasIngen').click();
    this.sjekk('«Lås ingen» låser opp', App.P.vip.every(v => !v.laast));
  },

  /* ---------------- 6. veiklasser ---------------- */
  async veiklasser() {
    for (const navn of Object.keys(Veiklasser)) {
      const k = Veiklasser[navn];
      this.sjekk(`klasse ${navn} har navn og beskrivelse`, !!k.navn && !!k.beskrivelse);
      if (k.fri) continue;
      App.velgVeiklasse(navn);
      await this.vent(60);
      const m = App.P.mal;
      this.sjekk(`klasse ${navn} setter en gyldig mal`,
        isFinite(m.vegbredde) && m.vegbredde > 0 && Array.isArray(m.stigningIKurve) && m.stigningIKurve.length > 0);
      this.sjekk(`klasse ${navn} gir stigningskrav mellom 1 og 40 %`,
        m.stigningIKurve.every(r => r[1] > 0.01 && r[1] < 0.4 && r[2] > 0.01 && r[2] < 0.4));
      this.sjekk(`klasse ${navn}: lassretning er strengest`,
        m.stigningIKurve.every(r => r[1] <= r[2] + 1e-9));
      this.sjekk(`klasse ${navn}: kravet blir slakkere med større radius`,
        m.stigningIKurve.every((r, i) => i === 0 || r[1] >= m.stigningIKurve[i - 1][1] - 1e-9));
    }
    App.velgVeiklasse('k5');
    await this.vent(200);
    this.sjekk('klasse 5 er satt tilbake', App.P.mal.veiklasse === 'k5');
  },

  /* ---------------- 7. tverrprofil ---------------- */
  async tverrprofil() {
    App.beregn();
    const midt = App.resultat.profiler[Math.floor(App.resultat.profiler.length / 2)];
    App.settTverrStasjon(midt.s);
    this.sjekk('tverrprofilet viser valgt profil', Tverrprofil.profil === midt);
    this.sjekk('tverrsnittet har geometri', midt.geometri.terreng.length > 10);
    this.sjekk('etiketten viser profilnummeret',
      document.getElementById('tverrEtikett').textContent.includes(midt.s.toFixed(1)));

    const vk = +document.getElementById('tp_venstre').value;
    this.sjekk('punkthøydene er fylt ut', isFinite(vk));
    App.settPunkthoyde('venstre', vk - 0.25);
    await this.vent(300);
    this.naer('venstre vegkant traff den nye høyden',
      +document.getElementById('tp_venstre').value, vk - 0.25, 0.01);
    App.nullstillPunkthoyder();
    await this.vent(200);

    Tverrprofil.flytt(1);
    this.sjekk('«neste profil» flytter seg', App.tverrStasjon !== midt.s);
  },

  /* ---------------- 8. grenser ---------------- */
  async grenser() {
    const fritt = App.resultat.sum.skjaering;
    /* «IKKE MER» ER INGEN PÅSTAND NÅR DET BARE KAN BLI MINDRE.
       Her sto `beregningsbredde = 3` og `skjaering <= fritt + 1e-6`. En
       avkorting kan aldri gi mer masse, så påstanden er sann uansett om
       avkortingen virker i det hele tatt – også om `beregningsbredde` blir
       ignorert fullstendig.

       Og tallet bet ikke engang: grensa er halvbredde pluss bredden, altså
       5,25 m med 3, og det er bredere enn inngrepet. Målt på en veg i
       skjæring: 8 523 m³ fritt, 8 523 med grensa på 3 – null forskjell.
       Med 0,5 blir grensa 2,75 m, knapt utenfor kjørebanen, og da MÅ den
       bite så lenge det graves utenfor vegkanten i det hele tatt: målt
       5 075 m³, altså 40 % mindre. */
    this.sjekk('det er skjæring å avkorte i det hele tatt', fritt > 1,
      fritt.toFixed(0) + ' m³');
    App.P.mal.beregningsbredde = 0.5;
    App.beregn();
    const avkortet = App.resultat.sum.skjaering;
    this.sjekk('avkortet beregning gir MINDRE masse, ikke bare «ikke mer»',
      avkortet < fritt * 0.95,
      avkortet.toFixed(0) + ' m³ mot ' + fritt.toFixed(0) + ' m³ fritt');
    App.P.mal.beregningsbredde = 0;
    App.beregn();
    this.naer('uten grense er vi tilbake', App.resultat.sum.skjaering, fritt, 1);

    const u = App.regnUsikkerhet();
    this.sjekk('usikkerheten regnes ut', u && isFinite(u.spenn) && u.spenn >= 0);
    this.sjekk('grunnere fjell gir mer sprengning', !u || u.fjellGrunnere >= u.fjellDypere);

    const skog = await App.sjekkSkogdekke();
    this.sjekk('skogdekket måles', skog && isFinite(skog.snitt) && skog.snitt >= 0);
    this.sjekk('vegetasjonshøyden er troverdig', !skog || (skog.maks >= 0 && skog.maks < 60));
  },

  /* ---------------- 9. eksport ---------------- */
  async eksport() {
    const ut = {};
    const orig = Rapport.lastNed;
    Rapport.lastNed = (navn, innhold) => { ut[navn] = innhold; };
    Rapport.eksportStikning(); Rapport.eksportMasser(); Rapport.eksportGeojson();
    Rapport.lastNed = orig;

    const navn = Object.keys(ut);
    this.sjekk('tre filer ble laget', navn.length === 3, navn.join(', '));
    const stikning = ut[navn.find(n => n.includes('stikning'))];
    this.sjekk('stikningsdata har rader', stikning.split('\r\n').length > 5);
    /* KOMMA, IKKE PUNKTUM.
       Semikolon som skilletegn og punktum som desimaltegn gjør at norsk Excel
       leser tallene som tekst - og felt med to desimaler der heltallsdelen er
       1-31 blir DATOER. 3.05 m³ ble til 3. mai. Denne testen sementerte
       punktum, så rettingen ville sett ut som en regresjon. */
    this.sjekk('stikningsdata har koordinater', /\d{6},\d{3};\d{6},\d{3}/.test(stikning));
    this.sjekk('stikningsdata bruker komma som desimaltegn', !/;\d+\.\d/.test(stikning));
    this.sjekk('ingen tomme tall i stikningsdata',
      !/NaN/.test(stikning) && !stikning.split('\r\n').filter(l => !l.startsWith('#') && l).slice(1)
        .some(l => /;;/.test(l)));

    const masser = ut[navn.find(n => n.includes('masser'))];
    this.sjekk('masseoppsettet har rader', masser.split('\r\n').length > 5);
    this.sjekk('ingen NaN i masseoppsettet', !/NaN/.test(masser));

    const geo = JSON.parse(ut[navn.find(n => n.endsWith('.geojson'))]);
    this.sjekk('geojson har senterlinje og fotavtrykk', geo.features.length >= 2);
    this.sjekk('koordinatene er lengde- og breddegrad',
      geo.features[0].geometry.coordinates.every(c => c[0] > 4 && c[0] < 32 && c[1] > 57 && c[1] < 72));
  },

  /* ---------------- 10. rapport ---------------- */
  /* ---------------- a sette inn punkt, og a angre ---------------- */
  async linjeredigering() {
    const app = App;
    if (!app.linje || app.P.ip.length < 2) {
      this.hoppOver('linjeredigering', 'ingen linje å redigere');
      return;
    }

    /* Har man glemt en sving, ma punktet inn mellom de to knekkpunktene
       strekket ligger mellom. Legges det til pa slutten gar linjen tilbake
       dit den kom fra. */
    // merket vi startet pa, sa opprydningen bare tar tilbake det denne prøven gjorde
    const merkeVedStart = app.historikk.bakover.length;
    const forIp = app.P.ip.length, forLengde = app.linje.lengde;
    const p = app.linje.punktVed(app.linje.lengde * 0.4);
    const ll = Geo.fraUtm(p.x, p.y, app.sone);
    const plass = Kart.settInnPunkt({ lat: ll.lat, lng: ll.lon }, 40);
    await this.vent(250);
    this.sjekk('klikk på linja setter inn et knekkpunkt', app.P.ip.length === forIp + 1,
      `${forIp} → ${app.P.ip.length}`);
    this.sjekk('punktet havner mellom naboene, ikke på slutten',
      plass > 0 && plass < app.P.ip.length - 1, `plass ${plass}`);
    this.sjekk('linjen beholder lengden når punktet legges på den',
      Math.abs(app.linje.lengde - forLengde) < 2,
      `${forLengde.toFixed(1)} → ${app.linje.lengde.toFixed(1)}`);

    const langt = Kart.settInnPunkt({ lat: ll.lat + 0.03, lng: ll.lon + 0.03 }, 40);
    this.sjekk('et klikk langt fra linja setter ikke inn noe', langt === -1);


    /* Angre skal ta tilbake det du gjorde - ikke fjerne siste punkt.
       Med det gamle oppsettet slettet «Angre» et helt annet punkt hvis du
       nettopp hadde endret en radius. */
    const forRadius = app.P.ip[1].r;
    app.merk('prøve: radius');
    app.P.ip[1].r = (forRadius || 0) + 37;
    app.linjeEndret();
    await this.vent(250);

    await app.angre();
    this.sjekk('angre tar tilbake radiusendringen', app.P.ip[1].r === forRadius,
      `${app.P.ip[1].r} mot ${forRadius}`);
    await app.gjorOm();
    this.sjekk('gjør om setter den tilbake igjen', app.P.ip[1].r === (forRadius || 0) + 37);
    await app.angre();
    await app.angre();
    this.sjekk('angre nummer to tar bort det innsatte punktet',
      app.P.ip.length === forIp, `${app.P.ip.length} mot ${forIp}`);

    this.sjekk('knappene følger med på hva som er mulig',
      document.getElementById('knappGjorOm').disabled === false);

    // rydd opp: bare tilbake til der denne prøven startet, ikke lenger
    while (app.historikk.bakover.length > merkeVedStart) await app.angre();
    this.sjekk('alt er tilbake der prøven startet', app.P.ip.length === forIp
      && Math.abs(app.linje.lengde - forLengde) < 2,
      `${app.P.ip.length} punkt mot ${forIp}, ${app.linje.lengde.toFixed(1)} m mot ${forLengde.toFixed(1)}`);

    /* Mens man tegner skal punktet alltid pa enden. Her lot innsettingen seg
       utløse av et vanlig tegneklikk, og fulgte man en veg som svinger tilbake
       mot seg selv, havnet neste punkt midt i rekken - linjen gikk i sikksakk
       uten at noen hadde bedt om det. */
    const gammelModus = Kart.modus;
    const merkeForTegn = app.historikk.bakover.length;
    Kart.settModus('tegn');
    const forTegn = app.P.ip.length;
    const nye = [];
    for (const f of [0.3, 0.55, 0.32, 0.8]) {      // 0,32 ligger like ved 0,30
      const q = app.linje.punktVed(app.linje.lengde * f);
      const l2 = Geo.fraUtm(q.x, q.y, app.sone);
      nye.push({ lat: l2.lat + 0.00002, lng: l2.lon + 0.00002 });
    }
    for (const punkt of nye) Kart.klikk({ latlng: punkt });
    const feilPlass = nye.findIndex((punkt, i) => {
      const q = app.P.ip[forTegn + i];
      return !q || Math.abs(q.lat - punkt.lat) > 1e-9 || Math.abs(q.lon - punkt.lng) > 1e-9;
    });
    this.sjekk('tegning legger punktene bakerst, alltid', feilPlass === -1,
      feilPlass === -1 ? `${forTegn} → ${app.P.ip.length}`
        : `punkt ${feilPlass + 1} havnet ikke bakerst (${forTegn} → ${app.P.ip.length})`);

    const forLinjeklikk = app.P.ip.length;
    Kart.lag.linje.fire('click', { latlng: L.latLng(ll.lat, ll.lon), originalEvent: new MouseEvent('click') });
    this.sjekk('klikk på linja setter ikke inn noe mens man tegner',
      app.P.ip.length === forLinjeklikk);

    /* Rydd bort punktene direkte. A angre seg tilbake gar ikke: `merk` hopper
       over et merke nar ingenting har endret seg, sa antall merker er ikke
       det samme som antall klikk. */
    Kart.settModus(gammelModus);
    app.P.ip.length = forTegn;
    app.historikk.bakover.length = merkeForTegn;
    app.historikk.framover.length = 0;
    app.linjeEndret();
    await this.vent(250);
    this.sjekk('tegneprøven ryddet opp etter seg', app.P.ip.length === forTegn,
      `${app.P.ip.length} mot ${forTegn}`);
  },

  /* ---------------- lagres av seg selv ----------------
     En prosjektfil holder det som ble lagret - den kan ikke holde det man
     glemte a lagre. Og det var lett a glemme: bade «Apne» og «Ny» byttet
     prosjekt uten a spørre. */
  async autolagring() {
    if (!App.P || App.P.ip.length < 2) { this.hoppOver('autolagring', 'ikke noe prosjekt å lagre'); return; }

    /* Prøven star pa egne ben: den lagrer det som ligger der na under et eget
       navn, sa den ikke henger pa hva de foregaende prøvene gjorde. */
    const navn = 'Massekalk prøve autolagring';
    const gammeltNavn = App.P.navn;
    const felt = document.getElementById('prosjektnavn');
    const gammeltFelt = felt.value;

    /* EN PRØVE SKAL ALDRI KUNNE BLI STÅENDE OG VENTE PÅ ET SVAR.
       `App.lagre()` spør «Skrive over det?» når navnet finnes fra før, og det
       spørsmålet er en dialog som venter på et klikk. Ble prøveprosjektet
       liggende igjen – og det ble det hver gang en kjøring ble avbrutt – sto
       hele suiten bom fast der ved neste kjøring: ingen feilmelding, ingen
       rapport, bare en test som aldri ble ferdig. Det er verre enn en rød
       prøve, for det ser ut som om ingenting er galt.

       Derfor to ting: dialogen svares av prøven selv, og prosjektet ryddes
       bort i `finally` – også når noe kaster underveis. */
    const gammelBekreft = App.bekreft;
    const forRadius = App.P.ip[1].r;
    App.bekreft = () => Promise.resolve(true);
    try {
      await this.autolagringInnmat(navn, forRadius);
    } finally {
      App.bekreft = gammelBekreft;
      App.P.ip[1].r = forRadius;
      App.P.navn = gammeltNavn;
      felt.value = gammeltFelt;
      try { await Lager.slett(navn); } catch (e) { /* da far det staa */ }
      App._lagretSom = JSON.stringify(App.P);
      App.linjeEndret();
    }
    this.sjekk('testprosjektet er ryddet bort', !(await Lager.hent(navn)));
  },

  /** Selve innmaten i autolagringsprøven – skilt ut så opprydningen over
      alltid kjører, uansett hva som skjer her inne. */
  async autolagringInnmat(navn, forRadius) {
    const felt = document.getElementById('prosjektnavn');
    felt.value = navn;
    await App.lagre();
    this.sjekk('rett etter lagring er alt lagret', !App.harUlagret());

    App.merk('prøve: autolagring');
    App.P.ip[1].r = (forRadius || 0) + 15;
    App.linjeEndret();
    await this.vent(300);
    this.sjekk('en endring blir merket som ulagret', App.harUlagret());
    this.sjekk('og lagreknappen sier fra',
      document.getElementById('knappLagre').classList.contains('ulagret'));

    /* Prøven ma slippe pausen som resten av testen kjører med - det er jo
       nettopp autolagringen som skal kontrolleres her. */
    App.autolagringPause--;
    await App.autolagre();
    App.autolagringPause++;
    this.sjekk('autolagringen tar den', !App.harUlagret());

    const lagra = await Lager.hent(navn);
    this.sjekk('og lageret har den nye verdien', !!lagra && this.vegenI(lagra).ip[1].r === (forRadius || 0) + 15,
      lagra ? String(this.vegenI(lagra).ip[1].r) : 'fant ikke prosjektet');

    /* Et prosjekt som ikke har fatt navn skal ikke lagres av seg selv - da
       ville listen fylles opp av halvferdige forsøk. */
    felt.value = 'Nytt prosjekt';
    App.P.ip[1].r = (forRadius || 0) + 16;
    App.autolagringPause--;
    await App.autolagre();
    App.autolagringPause++;
    this.sjekk('et prosjekt uten navn lagres ikke av seg selv',
      !(await Lager.hent('Nytt prosjekt')));
  },

  /* ---------------- ingenting skal skrives over i stillhet ---------------- */
  async overskriving() {
    if (!App.P || !App.P.ip.length) { this.hoppOver('overskriving', 'ikke noe prosjekt'); return; }
    const annet = 'Massekalk prøve annet';
    const gammeltFelt = document.getElementById('prosjektnavn').value;
    const gammeltAapnet = App._aapnetSom;
    /* Samme grunn som i autolagringsprøven: prosjektet ma bort selv om noe
       kaster underveis, og `App.bekreft` ma tilbake. Sto den igjen som «svar
       alltid nei», sa resten av suiten stille sluttet a lagre. */
    const bekreftVedStart = App.bekreft;
    try {

    await Lager.lagre(annet, { navn: annet, ip: [{ lat: 58, lon: 7, r: 0 }, { lat: 58.001, lon: 7.001, r: 0 }], vip: [] });

    /* Autolagringen skal aldri skrive over noe annet enn seg selv. Uten dette
       kunne et prosjekt forsvinne uten at noen trykket pa noe. */
    document.getElementById('prosjektnavn').value = annet;
    App.merk('prøve: overskriving');
    App.P.ip[0].r = (App.P.ip[0].r || 0) + 1;
    App.autolagringPause--;
    await App.autolagre();
    App.autolagringPause++;
    const etterAuto = await Lager.hent(annet);
    this.sjekk('autolagringen skriver ikke over et annet prosjekt',
      !!etterAuto && this.vegenI(etterAuto).ip.length === 2 && this.vegenI(etterAuto).ip[0].lat === 58);

    // og Lagre-knappen skal spørre først
    let spurt = false;
    const gammelBekreft = App.bekreft;
    App.bekreft = async (t) => { spurt = /finnes allerede/i.test(t); return false; };
    await App.lagre();
    App.bekreft = gammelBekreft;
    const etterNei = await Lager.hent(annet);
    this.sjekk('Lagre spør før den skriver over', spurt);
    this.sjekk('og lar det være når svaret er nei',
      !!etterNei && this.vegenI(etterNei).ip[0].lat === 58);

    /* Demoprosjektet skal ikke kunne skrive over noe som alt finnes. */
    const førSaaing = await Lager.hent(annet);
    await Lager.saFrø();
    const etterSaaing = await Lager.hent(annet);
    this.sjekk('såing av demoprosjektet rører ikke det som finnes',
      JSON.stringify(førSaaing) === JSON.stringify(etterSaaing));

    } finally {
      App.bekreft = bekreftVedStart;
      App.P.ip[0].r = (App.P.ip[0].r || 1) - 1;
      document.getElementById('prosjektnavn').value = gammeltFelt;
      App.P.navn = gammeltFelt;
      App._aapnetSom = gammeltAapnet;
      try { await Lager.slett(annet); } catch (e) { /* da far det staa */ }
    }
    this.sjekk('prøveprosjektet er ryddet bort', !(await Lager.hent(annet)));
  },

  /* ---------------- avlesning i tverrsnittet ----------------
     Helningen skal leses av der pekeren star. Malen sier hva den skal vaere
     pa vegen og i skraningen, sa avlesningen kan prøves mot den. */
  async tverrsnittAvlesning() {
    const pr = Tverrprofil.profil;
    if (!pr || !pr.geometri) { this.hoppOver('tverrsnittavlesning', 'ingen tverrsnitt å lese av'); return; }
    const g = pr.geometri, mal = App.P.mal;

    const paaVegen = Tverrprofil._helning(g.jord, pr.halvbredde * 0.5);
    this.sjekk('helningen på vegen er tverrfallet fra malen',
      paaVegen != null && Math.abs(Math.abs(paaVegen) - mal.tverrfall) < 5e-3,
      `${paaVegen} mot ${mal.tverrfall}`);

    // ytterst i snittet skal skraningen kjennes igjen fra malen
    const ytterst = Tverrprofil._helning(g.jord, pr.fotHoyre * 0.99);
    const venta = [1 / mal.skjaeringLosmasse, 1 / mal.skjaeringFjell, 1 / mal.fylling];
    this.sjekk('helningen ytterst er en av skråningene i malen',
      ytterst != null && venta.some(v => Math.abs(Math.abs(ytterst) - v) < 0.25),
      `${ytterst}`);

    /* Punktene i geometrien kan ligge oppa hverandre. Ga avlesningen rett pa
       naboene, ga hver avlesning nær kanten ingen helning i det hele tatt. */
    let tomme = 0, prov = 0;
    for (let t = pr.fotVenstre; t <= pr.fotHoyre; t += (pr.fotHoyre - pr.fotVenstre) / 40) {
      prov++;
      if (Tverrprofil._helning(g.jord, t) == null) tomme++;
    }
    this.sjekk('helningen kan leses av overalt i snittet', tomme === 0, `${tomme} av ${prov} tomme`);

    this.sjekk('forholdstallet skrives som en skråning',
      Tverrprofil._somForhold(1 / 1.5) === '1:1,5' && Tverrprofil._somForhold(0) === 'flatt',
      Tverrprofil._somForhold(1 / 1.5));

    // og selve tegningen skal ikke kaste nar pekeren star et sted
    const B = Tverrprofil.lerret.clientWidth, H = Tverrprofil.lerret.clientHeight;
    let kastet = null;
    for (const f of [0.2, 0.5, 0.9]) {
      Tverrprofil.peker = { x: B * f, y: H * 0.5 };
      try { Tverrprofil.tegn(); } catch (e) { kastet = e.message; }
    }
    Tverrprofil.peker = null;
    Tverrprofil.tegn();
    this.sjekk('avlesningen tegnes uten å kaste', !kastet, kastet || '');
  },

  /* ---------------- PDF-rapporten ----------------
     Fila skrives for hand, sa den ma kontrolleres som en fil og ikke bare
     som et objekt: krysstabellen ma peke pa de objektene den sier, og hver
     /Length ma stemme med det som faktisk star mellom stream og endstream.
     Bommer en av delene apner ingen leser fila. */
  async pdfrapport() {
    if (!App.resultat) { this.hoppOver('pdfrapport', 'ingen beregning å lage PDF av'); return; }
    const bytes = await Pdfrapport.lag(false);
    this.sjekk('PDF-en ble laget', !!bytes && bytes.length > 2000, bytes ? bytes.length + ' byte' : 'ingen');
    if (!bytes) return;

    const tekst = new TextDecoder('latin1').decode(bytes);
    this.sjekk('fila starter som en PDF', tekst.startsWith('%PDF-1.'));
    this.sjekk('og slutter der den skal', tekst.trimEnd().endsWith('%%EOF'));

    const sider = (tekst.match(/\/Type \/Page[^s]/g) || []).length;
    this.sjekk('rapporten har flere sider', sider >= 2, `${sider} sider`);
    this.sjekk('tegningene er med', (tekst.match(/\/Subtype \/Image/g) || []).length >= 3,
      `${(tekst.match(/\/Subtype \/Image/g) || []).length} bilder`);

    // krysstabellen: hver oppføring skal peke pa «N 0 obj»
    const xref = +/startxref\s+(\d+)/.exec(tekst)[1];
    const hode = /^xref\s*\n0 (\d+)\s*\n/.exec(tekst.slice(xref));
    this.sjekk('krysstabellen står der tilhengeren sier', !!hode);
    if (hode) {
      const antall = +hode[1];
      const rader = tekst.slice(xref + hode[0].length).split('\n');
      let gale = 0;
      for (let i = 1; i < antall; i++) {
        const m = /^(\d{10}) \d{5} n/.exec(rader[i]);
        if (!m || !new RegExp('^' + i + ' 0 obj').test(tekst.slice(+m[1], +m[1] + 20))) gale++;
      }
      this.sjekk('alle objektene ligger der krysstabellen sier', gale === 0,
        `${gale} av ${antall - 1} feil`);
    }

    // /Length mot det som faktisk star i strømmen
    let idx = 0, sjekka = 0, gale = 0;
    while (true) {
      const st = tekst.indexOf('stream', idx);
      if (st === -1) break;
      if (tekst.slice(st - 3, st) === 'end') { idx = st + 6; continue; }
      let start = st + 6;
      if (bytes[start] === 0x0d) start++;
      if (bytes[start] === 0x0a) start++;
      const e = tekst.indexOf('endstream', start);
      if (e === -1) break;
      idx = e + 9;
      const L = /\/Length (\d+)/.exec(tekst.slice(Math.max(0, st - 300), st));
      if (L) { sjekka++; if (Math.abs((e - start) - +L[1]) > 2) gale++; }
    }
    this.sjekk('hver strøm er så lang som den sier', gale === 0 && sjekka >= 3,
      `${sjekka} strømmer, ${gale} feil`);

    /* Programmets egen PDF-leser brukes til a apne rapporten det selv skrev.
       Klarer den det, er strømmene virkelig gyldige - ikke bare riktige i
       tellingen. */
    const strommer = await PdfImport.lesStrommer(bytes);
    const alt = strommer.join('\n');
    this.sjekk('vår egen PDF-leser åpner rapporten', strommer.length >= 2,
      `${strommer.length} strømmer`);
    this.sjekk('overskriftene står i fila',
      alt.includes('SAMMENDRAG') && alt.includes('MASSEBALANSE'));
    /* HVA SLAGS DOKUMENT DETTE ER, SKAL STÅ ÉN GANG.
       Ordet sto i 15 pt fet på hver eneste side – dobbelt så stort som
       prosjektnavnet, som er det eneste som skiller denne rapporten fra alle
       andre. Nå står det som en liten etikett på første side, og prosjektet er
       tittelen. Prøven holder begge deler: at det står, og at det ikke gjentas. */
    {
      const sperret = 'M A S S E B E R E G N I N G';
      const antall = (alt.match(/M A S S E B E R E G N I N G/g) || []).length;
      this.sjekk('dokumenttypen står, og bare på første side', antall === 1,
        antall + ' forekomster');
      this.sjekk('mens prosjektnavnet står på hver side',
        (alt.match(/__test_pdf|Nytt prosjekt|Demo/g) || []).length >= 1
        || alt.includes(App.P.navn.slice(0, 6)));
      void sperret;
    }
    this.sjekk('stikningsdataene er med', alt.includes('STIKNINGSDATA'));
    this.sjekk('norske bokstaver er kodet som WinAnsi', /\\346|\\370|\\345|\\306|\\330|\\305/.test(alt));

    // bredden pa en tekst ma vaere kjent, ellers kan ingenting høyrestilles
    const P = new PdfSkriver();
    this.sjekk('bokstavbredder gir fornuftige mål',
      P.bredteAv('1 234,567', 9) > 30 && P.bredteAv('1 234,567', 9) < 60
      && P.bredteAv('W', 9, true) > P.bredteAv('i', 9, true),
      P.bredteAv('1 234,567', 9).toFixed(1) + ' pt');
    this.sjekk('parenteser i teksten blir unnsluppet',
      P._pdfstreng('Rensk (0,2 m)').includes('\\(') && P._pdfstreng('Rensk (0,2 m)').includes('\\)'));
  },

  /* ---------------- avlesning av PDF ----------------
     Strømmene i en PDF slutter der `/Length` sier, ikke der `endstream` star.
     Mellom dem ligger det et linjeskift eller to, og `DecompressionStream`
     kaster pa alt som følger etter at zlib-strømmen er slutt. De to bytene
     var nok til at ingen innholdsstrøm i noen ekte PDF noen gang pakket ut -
     avlesningen fant null kurver, uten a si ifra om hvorfor. Her bygges en
     liten PDF med akkurat den fellen i. */
  async pdfavlesning() {
    if (typeof CompressionStream === 'undefined') {
      this.sjekk('nettleseren kan pakke – hopper over PDF-prøven', true);
      return;
    }
    const innhold = '1 0 0 1 0 0 cm 100 100 m 200 150 l 300 120 l S';
    const pakk = async (tekst) => {
      const str = new Blob([tekst]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Uint8Array(await new Response(str).arrayBuffer());
    };
    const komprimert = await pakk(innhold);

    const bit = s => new TextEncoder().encode(s);
    const sett = (...deler) => {
      const n = deler.reduce((a, d) => a + d.length, 0);
      const ut = new Uint8Array(n);
      let i = 0; for (const d of deler) { ut.set(d, i); i += d.length; }
      return ut;
    };
    // linjeskiftet før «endstream» er fella: det er ikke en del av strømmen
    const pdf = sett(
      bit('%PDF-1.7\n4 0 obj <</Filter/FlateDecode/Length ' + komprimert.length + '>>\nstream\r\n'),
      komprimert,
      bit('\r\nendstream\nendobj\n%%EOF\n')
    );

    const strommer = await PdfImport.lesStrommer(pdf);
    this.sjekk('strømmen i en PDF pakkes ut', strommer.length === 1,
      `fant ${strommer.length}`);
    this.sjekk('innholdet kom helt fram',
      strommer.length === 1 && strommer[0].includes('200 150 l'));

    const baner = strommer.flatMap(s => PdfImport.tolkBaner(s));
    this.sjekk('kurven i strømmen blir tolket', baner.length === 1 && baner[0].length === 3,
      `${baner.length} baner`);

    // en lengre, stigende kurve skal bli plukket ut som kandidat
    let lang = '1 0 0 1 0 0 cm 0 0 m';
    for (let i = 1; i <= 40; i++) lang += ` ${i * 5} ${20 + 10 * Math.sin(i / 4)} l`;
    lang += ' S';
    const langStrom = sett(
      bit('%PDF-1.7\n5 0 obj <</Filter/FlateDecode/Length '),
      bit(String((await pakk(lang)).length)),
      bit('>>\nstream\r\n'), await pakk(lang), bit('\r\nendstream\n%%EOF\n')
    );
    const kand = PdfImport.kandidater(
      (await PdfImport.lesStrommer(langStrom)).flatMap(s => PdfImport.tolkBaner(s)));
    this.sjekk('en lang kurve som gar framover blir kandidat', kand.length === 1,
      `${kand.length} kandidater`);
  },

  async rapport() {
    let html = '';
    const origOpen = window.open;
    window.open = () => ({ document: { write: h => html = h, close() { } } });
    Rapport.apneRapport();
    window.open = origOpen;

    this.sjekk('rapporten ble laget', html.length > 5000);
    this.sjekk('rapporten har lengdeprofil', /Lengdeprofil<\/h2>\s*<img/.test(html));
    this.sjekk('rapporten har tverrsnitt', html.includes('Tverrsnitt') && (html.match(/<img/g) || []).length >= 3);
    this.sjekk('rapporten har stikningsdata', html.includes('Stikningsdata'));
    // desimalkomma, som resten av rapporten – her sto punktum i én tabell og komma i den neste
    this.sjekk('rapporten har koordinater, med desimalkomma', /\d{7},\d{3}/.test(html) && !/\d{7}\.\d{3}/.test(html));
    this.sjekk('rapporten har massetabell', html.includes('Masser per'));
    // bildene er base64, og der dukker "NaN" opp som ren tilfeldighet
    const utenBilder = html.replace(/data:image\/[a-z]+;base64,[^"']+/g, '');
    this.sjekk('ingen NaN eller undefined i rapporten', !/NaN|undefined/.test(utenBilder));
    this.sjekk('utskriftstemaet er ryddet bort', !document.documentElement.hasAttribute('data-utskrift'));
    this.sjekk('lerretene på skjermen er intakte',
      document.getElementById('lengdeprofil').clientWidth > 100
      && document.getElementById('tverrprofil').clientHeight > 20);

    /* ================================================================
       VEGRAPPORTEN SKAL HA MODELLEN, IKKE BARE PROFILER.

       Her sto lengdeprofil og tverrsnitt. De svarer på «hvor høyt ligger
       linja» og «hvordan ser ett snitt ut» – men ikke på det man åpner 3D-en
       for: hvor bredt inngrepet blir, og hvordan skråningene legger seg.
       Tomterapporten har hatt modellbilder hele tiden; vegrapporten hadde
       ingen.
       ================================================================ */
    const foer = { skala: Veg3d.skala, vindu: Veg3d.vindu, aktiv: Veg3d.aktiv,
      lag: JSON.stringify(Veg3d.lag), fyldig: Veg3d.fyldig, modus: Veg3d.modus };
    const teg = Rapport.lagTegninger(App.resultat, 2);
    this.sjekk('vegrapporten har et bilde av modellen',
      typeof teg.modell === 'string' && /^data:image\//.test(teg.modell),
      teg.modell ? 'lengde ' + teg.modell.length : 'mangler');
    if (teg.modell) {
      /* Et tomt lerret er òg en data-URL. Bildet må ha noe PÅ seg. */
      const b = await new Promise(los => {
        const i = new Image(); i.onload = () => los(i); i.onerror = () => los(null);
        i.src = teg.modell;
      });
      let andel = 0;
      if (b) {
        const c = document.createElement('canvas');
        c.width = b.width; c.height = b.height;
        const g2 = c.getContext('2d'); g2.drawImage(b, 0, 0);
        const d = g2.getImageData(0, 0, c.width, c.height).data;
        const bak = [d[0], d[1], d[2]];
        let ulik = 0, n = 0;
        for (let i = 0; i < d.length; i += 4 * 11) {
          n++;
          if (d[i] !== bak[0] || d[i + 1] !== bak[1] || d[i + 2] !== bak[2]) ulik++;
        }
        andel = 100 * ulik / Math.max(1, n);
      }
      this.sjekk('  og bildet har innhold, ikke et tomt lerret', andel > 1.5,
        andel.toFixed(1) + ' % av pikslene skiller seg fra bakgrunnen');
    }
    /* SKJERMEN SKAL STÅ IGJEN SLIK DEN STO.
       Rapporten tegner på egne lerret og skrur av naboanlegg, vindu og
       fyldig underveis. Uten tilbakestillingen krympet modellen på skjermen
       rundt 40 % for hver PDF man laget – se Rapport._modell3d. */
    this.sjekk('  og skjermmodellen står igjen slik den sto',
      Veg3d.skala === foer.skala && Veg3d.vindu === foer.vindu
      && Veg3d.aktiv === foer.aktiv && JSON.stringify(Veg3d.lag) === foer.lag
      && Veg3d.fyldig === foer.fyldig && Veg3d.modus === foer.modus,
      'skala ' + Veg3d.skala + '/' + foer.skala + ', vindu ' + Veg3d.vindu
      + '/' + foer.vindu + ', modus ' + Veg3d.modus + '/' + foer.modus);

    /* KNAPPEHENVISNINGEN HØRER IKKE HJEMME PÅ ET PAPIR.
       «Alle anlegg viser dem her» peker på en knapp i verktøylinja. I en
       rapport til kunden finnes ingen knapp, og teksten leses som en
       opplysning om anlegget. Prøven måler hva `_merkBakgrunn` faktisk
       maler, ikke bare at et flagg er satt. */
    {
      /* HINTET TELLER ANLEGG, OG DENNE GRUPPA HAR ETT.
         Første utgave hoppet derfor over – og en prøve som hopper over er
         ingen prøve. Lista utvides med en attrapp mens målingen står på;
         hintet leser bare `P.anlegg.length`, ingenting annet ved den. */
      const foerListe = App.P.anlegg;
      if (App.P.anlegg.length < 2) {
        App.P.anlegg = foerListe.concat([{ id: '__hint', type: 'veg', navn: 'Attrapp',
          ip: [], vip: [], tverrfall: [], plasser: [], mal: {} }]);
      }
      const gammel = App.P.anlegg.length;
      const malt = [];
      const k = { font: '', textAlign: '', textBaseline: '', fillStyle: '',
        globalAlpha: 1, measureText: () => ({ width: 10 }), fillRect() { },
        fillText(s) { malt.push(String(s)); }, save() { }, restore() { },
        beginPath() { }, moveTo() { }, lineTo() { }, stroke() { }, fill() { },
        setLineDash() { }, arc() { }, closePath() { }, strokeRect() { },
        drawImage() { }, clearRect() { }, translate() { }, rotate() { }, scale() { } };
      /* `_merkBakgrunn(k, kam, b, h)` – kameraet brukes bare i grenen som
         merker naboanlegg, og den er ikke i bruk her: `_andreNa` er tom når
         laget er av, og da er det nettopp hintet som males. */
      const proev = () => {
        malt.length = 0;
        try { Veg3d._merkBakgrunn(k, null, 900, 600); } catch (e) { malt.push('KASTET: ' + e.message); }
        return malt.join(' | ');
      };
      if (gammel > 1 && typeof Veg3d._merkBakgrunn === 'function') {
        const foerAndre = Veg3d.lag.andre;
        Veg3d.lag.andre = false;
        document.documentElement.removeAttribute('data-utskrift');
        const paaSkjerm = proev();
        document.documentElement.setAttribute('data-utskrift', '1');
        const paaPapir = proev();
        document.documentElement.removeAttribute('data-utskrift');
        Veg3d.lag.andre = foerAndre;
        this.sjekk('hintet om «Alle anlegg» står på skjermen',
          /Alle anlegg/.test(paaSkjerm), paaSkjerm || 'ingenting malt');
        this.sjekk('  men ALDRI i en rapport', !/Alle anlegg/.test(paaPapir),
          paaPapir || 'ingenting malt');
      } else {
        this.hoppOver('hintet om «Alle anlegg» står på skjermen', 'ingen _merkBakgrunn');
      }
      App.P.anlegg = foerListe;
    }
  },

  /* ---------------- 11. panelene ---------------- */
  /**
   * PANELHODET SKAL IKKE ETE PANELET.
   *
   * Målt før dette ble rettet, på 1280 px: kartpanelet var 184 px høyt og
   * hodet tok 102 av dem – 55 %. Selve kartet satt igjen med 82 px. Alle tre
   * verktøylinjene brøt over tre rader, fordi hver eneste kontroll sto framme
   * hele tiden: tretten på kartet, syv på profilen, seks på tverrsnittet.
   *
   * Prøven er en TAKHØYDE, ikke en pikselfasit. Den sier ikke hvordan hodet
   * skal se ut – den sier at det ikke får lov til å spise tegningen. En ny
   * knapp som bryter linja vil slå ut her, og det er hele poenget.
   */
  /**
   * Teksten skal få plass i ruta si.
   *
   * Dette er den feilen ingen melder fra om, fordi den ikke ser ut som en feil –
   * den ser ut som om programmet er slik. To funn i sidepanelet:
   *
   * · Sju faner var 401 px innhold i et panel på 320, med `flex-wrap: nowrap`
   *   og `overflow: visible`. EKSPORT og FORKLARING ble tegnet UTENFOR panelet.
   *   Ingen rullefelt, ingen antydning – to faner fantes bare ikke.
   * · Fem nedtrekk var smalere enn sitt eget lengste valg. Verst: «Er selve
   *   tomta – skråningene kommer utenpå», 306 px tekst i en rute på 78, som ble
   *   vist som «Er selve to▾».
   *
   * Prøven måler BREDDER, ikke utseende. Den sier ikke hvordan panelet skal se
   * ut; den sier at det som står der skal være mulig å lese, og at det man kan
   * trykke på skal være mulig å treffe.
   */
  /* ---------------- automatisk scene ----------------
   *
   * «tenker den skal slås på automatisk ettersom det kommer flere tomter
   * eller veger eller begge», og «ja full detalj også automatisk».
   *
   * DEN FARLIGE FEILEN HER ER IKKE AT DEN GLEMMER Å SLÅ PÅ. Den er at den
   * slår på igjen etter at brukeren har slått av. `settVisAndre` kaller
   * `visAndreknapp()`, og det er `visAndreknapp()` som spør automatikken –
   * så et påslag lagt naivt der ville opphevet brukerens eget av-klikk i
   * samme kall, og knappen ville spratt tilbake mens han så på. Prøven på
   * «spretter den ikke tilbake» er hele grunnen til at resten står her.
   *
   * Hele gruppa slår automatikken PÅ selv: `kjor()` holder den av for alle
   * de andre prøvene, se begrunnelsen der.
   */
  async automatiskeNaboer() {
    const app = App;
    const foerP = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const foerAuto = { andre: Tegner3d.autoAndre, full: Tegner3d.autoFull };
    const foerRort = Tegner3d._andreRortAvBruker;
    const foerAktiv = { veg: Veg3d.aktiv, tomt: Tomt3d.aktiv };
    const foerLag = { veg: Veg3d.lag.andre, tomt: Tomt3d.lag.andre };
    const foerModus = (typeof Kart !== 'undefined') ? Kart.modus : null;
    const foerFulle = Tegner3d._fulle;
    try {
      const x0 = 430000, y0 = 6460000;
      Terreng.prototype.z = function (x, y) { return 100 - (y - y0) * 0.08; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (dx, dy) => {
        const q = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      const rute = (xa, xb) => [[xa, 0], [xb, 0], [xb, 60], [xa, 60]].map(([a, b]) => pkt(a, b));
      const lagTomt = (id, navn, xa, xb, kote) => ({ id, type: 'tomt', navn, ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), { punkter: rute(xa, xb), kanter: [],
          nivaa: { modus: 'flat', kote } }) });
      const lagVeg = (id, x) => ({ id, type: 'veg', navn: 'Vegen', tverrfall: [], plasser: [],
        mal: Object.assign({}, StandardMal),
        ip: [Object.assign(pkt(x, -10), { r: 0 }), Object.assign(pkt(x, 70), { r: 0 })],
        vip: [{ s: 0, z: 97, k: 0 }, { s: 80, z: 97, k: 0 }] });

      Tegner3d.autoAndre = true;
      Tegner3d.autoFull = false;            // fristen prøves for seg lenger nede
      Veg3d.aktiv = true; Tomt3d.aktiv = false;
      if (typeof Kart !== 'undefined') Kart.modus = 'rediger';

      /* 1. ETT ANLEGG: det finnes ingen andre, og da skal ingenting skje. */
      app.P.anlegg = [lagVeg('v1', 50)];
      app.P.aktivt = 'v1';
      app.klargjorProsjekt(app.P);
      Veg3d.lag.andre = false; Tomt3d.lag.andre = false;
      Tegner3d.visAndreknapp();
      this.sjekk('ett anlegg: «alle anlegg» blir stående av',
        Veg3d.lag.andre === false, 'andre=' + Veg3d.lag.andre);

      /* 2. ANLEGG NUMMER TO slår den på – og i BEGGE visningene, for det er
            scenen det gjelder, ikke det ene bildet man står i. */
      app.P.anlegg = [lagVeg('v1', 50), lagTomt('t1', 'Tomt 1', 80, 140, 96)];
      Tegner3d.visAndreknapp();
      this.sjekk('anlegg nummer to slår «alle anlegg» på av seg selv',
        Veg3d.lag.andre === true, 'andre=' + Veg3d.lag.andre);
      this.sjekk('  og den slår inn i tomtevisningen òg',
        Tomt3d.lag.andre === true, 'tomt=' + Tomt3d.lag.andre);

      /* 3. OG SÅ DEN SOM ER HELE POENGET. */
      Tegner3d.settVisAndre(false);
      Tegner3d.visAndreknapp();
      Tegner3d.visAndreknapp();
      this.sjekk('slår brukeren den av, spretter den ikke tilbake',
        Veg3d.lag.andre === false, 'andre=' + Veg3d.lag.andre);
      this.sjekk('  fordi valget hans er merket',
        Tegner3d._andreRortAvBruker === true, String(Tegner3d._andreRortAvBruker));

      /* 4. ET NYTT PROSJEKT ER ET NYTT SPØRSMÅL. */
      app.P.anlegg = [lagVeg('v1', 50), lagTomt('t1', 'Tomt 1', 80, 140, 96)];
      app.P.aktivt = 'v1';
      Veg3d.lag.andre = false; Tomt3d.lag.andre = false;
      app.klargjorProsjekt(app.P);
      Tegner3d.visAndreknapp();
      this.sjekk('men et nytt prosjekt stiller spørsmålet på nytt',
        Veg3d.lag.andre === true, 'andre=' + Veg3d.lag.andre);

      /* 5. FULL DETALJ: fristen settes bare når det er noe å se. */
      Tegner3d.autoFull = true;
      clearTimeout(Tegner3d._fullTimer); Tegner3d._fullTimer = null;
      Tegner3d.visAndreknapp();
      this.sjekk('full detalj får en frist når laget er på',
        !!Tegner3d._fullTimer, 'ingen tidtaker satt');

      clearTimeout(Tegner3d._fullTimer); Tegner3d._fullTimer = null;
      Tegner3d.settVisAndre(false);
      this.sjekk('  men ingen frist når laget er av',
        !Tegner3d._fullTimer, 'tidtaker satt likevel');
      clearTimeout(Tegner3d._fullTimer); Tegner3d._fullTimer = null;

      /* 6. PORTENE FØR DEN FAKTISK BYGGER.
            `byggFulleAnlegg` bytter aktivt anlegg for hver nabo. Skjer det
            mens brukeren tegner en senterlinje, er arbeidet hans borte. */
      Tegner3d.settVisAndre(true, true);
      Tegner3d._fulle = null;
      app._ferdigflater = null; app._terrengnokkel = '';
      app.byggLinje(); app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();

      this.sjekk('  og den vet at en nabo mangler modell',
        Veg3d._trengerFulleAnlegg() === true, 'trenger ingenting');

      if (typeof Kart !== 'undefined') Kart.modus = 'tegn';
      await Veg3d._kjorFullDetalj();
      this.sjekk('full detalj rører ikke anlegget mens man tegner',
        !Tegner3d._fulle || Tegner3d._fulle.size === 0,
        Tegner3d._fulle ? Tegner3d._fulle.size + ' bygd likevel' : 'ingen');

      /* 7. OG SÅ BYGGER DEN, NÅR ALT ER I ORDEN. */
      if (typeof Kart !== 'undefined') Kart.modus = 'rediger';
      await Veg3d._kjorFullDetalj();
      this.sjekk('full detalj bygges av seg selv når alt er i orden',
        !!(Tegner3d._fulle && Tegner3d._fulle.size > 0),
        Tegner3d._fulle ? Tegner3d._fulle.size + ' anlegg' : 'ingen bygd');

      /* 8. OG DA ER DET IKKE MER Å GJØRE.
            Dette er porten som gjør automatikken billig i det lange løp: uten
            den ville hver eneste `visAndreknapp` dratt i gang en full runde. */
      this.sjekk('  og etterpå melder den at ingenting mangler',
        Veg3d._trengerFulleAnlegg() === false, 'sier fortsatt at noe mangler');
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd;
      Terreng.prototype.lastOmraade = gl;
      clearTimeout(Tegner3d._fullTimer); Tegner3d._fullTimer = null;
      Tegner3d.autoAndre = foerAuto.andre; Tegner3d.autoFull = foerAuto.full;
      Tegner3d._andreRortAvBruker = foerRort;
      Tegner3d._fulle = foerFulle;
      Tegner3d._fulleUtelatt = null;
      Veg3d.aktiv = foerAktiv.veg; Tomt3d.aktiv = foerAktiv.tomt;
      Veg3d.lag.andre = foerLag.veg; Tomt3d.lag.andre = foerLag.tomt;
      Veg3d.glemBakgrunn(); Tomt3d.glemBakgrunn();
      if (typeof Kart !== 'undefined' && foerModus !== null) Kart.modus = foerModus;
      app.P = JSON.parse(foerP);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      Tegner3d._andreRortAvBruker = foerRort;
      /* HELE VELGEREN, IKKE BARE «ALLE ANLEGG»-KNAPPEN.
         Her sto `Tegner3d.visAndreknapp()` alene, og da ble anleggsvelgeren
         stående med etiketten fra prøveprosjektet: «▬ Vegen  (2) ▾» over et
         prosjekt som igjen hadde ett anlegg. Neste gruppe er
         `grensesnittbredder`, som måler nettopp knappebredder, og den meldte
         94 px tekst i en knapp på 89. Feilen var i oppryddingen her, ikke i
         grensesnittet – den slags er den vanskeligste å lete etter.
         `visAnleggsvelger` tegner knappen om OG kaller `visAndreknapp` selv. */
      app.visAnleggsvelger();
    }
  },

  /* ---------------- skissen skal ikke sveve ----------------
   *
   * Et naboanlegg som ikke er bygd i full detalj tegnes som en SKISSE.
   * Vegskissen var bare kjørebanen – fem punkt tvers over – og ingenting
   * som bandt den til bakken. En naboveg hang da i lufta så mange meter
   * over eller under terrenget som den tilfeldigvis lå, og det ser ikke ut
   * som en skisse; det ser ut som en feil.
   *
   * Prøven måler GEOMETRIEN, ikke bildet: at foten av skråningen lander på
   * terrenget, og at skissen faller tilbake til kjørebanen alene når det
   * ikke finnes terreng å lande på.
   */
  async skisseSkraaninger() {
    const app = App;
    const foerP = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const foerTerreng = app.terreng;
    try {
      const x0 = 430000, y0 = 6460000;
      /* HELT FLATT TERRENG, MED VILJE. Da er utslaget et tall man kan regne
         ut for hånd, og prøven måler koden – ikke terrengmodellen.
         `app.terreng` settes DIREKTE. `_bakgrunnVeg` spør nettopp den, og på
         en fersk side finnes den ikke før noe er regnet – første utgaven av
         prøven stubbet bare `Terreng.prototype` og målte derfor en skisse
         uten skråninger i det hele tatt. */
      Terreng.prototype.z = function () { return 100; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      app.terreng = { z: () => 100, dekning: () => 1 };
      const pkt = (dx, dy) => {
        const q = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      const mal = Object.assign({}, StandardMal);
      const anl = { id: 'skisse', type: 'veg', navn: 'Nabovegen', tverrfall: [], plasser: [],
        mal,
        ip: [Object.assign(pkt(0, 0), { r: 0 }), Object.assign(pkt(0, 200), { r: 0 })],
        vip: [{ s: 0, z: 106, k: 0 }, { s: 200, z: 106, k: 0 }] };

      const hb = Math.max(0.5, mal.vegbredde / 2);
      const zKant = 106 - hb * mal.tverrfall;
      const ventaL = Math.min(mal.maksUtslag, (zKant - 100) * mal.fylling);

      const g = Veg3d._bakgrunnVeg.call(Veg3d, anl);
      this.sjekk('skissen av en naboveg lar seg bygge', !!g, g ? '' : 'ingen geometri');
      if (!g) return;

      const rad = (gg) => {
        const j = Math.floor(gg.nh / 2), ut = [];
        for (let i = 0; i < gg.nb; i++) {
          const k = j * gg.nb + i;
          if (gg.finnes[k]) ut.push({ x: gg.wx[k], y: gg.wy[k], z: gg.z[k] });
        }
        return ut;
      };
      const r = rad(g);
      const bredde = Math.hypot(r[r.length - 1].x - r[0].x, r[r.length - 1].y - r[0].y);

      this.sjekk('  og den er bredere enn kjørebanen – skråningene er med',
        bredde > mal.vegbredde + 1,
        bredde.toFixed(1) + ' m mot ' + mal.vegbredde + ' m kjørebane');
      this.naer('  og like bred som kjørebane pluss to utslag',
        bredde, mal.vegbredde + 2 * ventaL, 0.6);
      /* DEN ENE PÅSTANDEN SOM FANGER AT SKRÅNINGEN PEKER FEIL VEI.
         En skisse som stakk ut i full vegbanehøyde ville passert bredden
         over – og fortsatt svevd. */
      this.naer('  og foten av skråningen lander på terrenget',
        Math.min(r[0].z, r[r.length - 1].z), 100, 0.05);
      this.sjekk('  og toppen ligger fortsatt på vegen',
        Math.max(...r.map(q => q.z)) > 105.5,
        'høyeste punkt ' + Math.max(...r.map(q => q.z)).toFixed(2));

      /* UTEN TERRENG SKAL DEN VÆRE SOM FØR, IKKE KASTE.
         Terrenget for et anlegg man ikke arbeider med trenger ikke være
         lastet. Da er utslaget null, og skissen er kjørebanen alene. */
      const nullTerreng = { z: () => NaN, dekning: () => 0 };
      const foer2 = app.terreng;
      app.terreng = nullTerreng;
      let g2 = null;
      try { g2 = Veg3d._bakgrunnVeg.call(Veg3d, anl); } finally { app.terreng = foer2; }
      this.sjekk('uten terreng lar skissen seg fortsatt bygge', !!g2,
        g2 ? '' : 'kastet eller ga ingenting');
      if (g2) {
        const r2 = rad(g2);
        const b2 = Math.hypot(r2[r2.length - 1].x - r2[0].x, r2[r2.length - 1].y - r2[0].y);
        this.naer('  og er da kjørebanen alene', b2, mal.vegbredde, 0.1);
      }

      /* ================================================================
         OG TOMTESKISSEN SKAL HELLER IKKE SVEVE.
         Den ferdige flaten ble tegnet som en plate over omrisset og
         ingenting mer. Ligger tomta i fylling, henger platen i lufta.
         Tomta legges på kote 106 over et terreng på 100, så utslaget er
         seks meter ganger fyllingshelningen – et tall å regne på for hånd.
         ================================================================ */
      const tMal = Object.assign({}, Tomt.StandardTomtemal);
      const bredde0 = 60;
      const tAnl = { id: 'tskisse', type: 'tomt', navn: 'Nabotomta', ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: tMal,
        tomt: Object.assign(Tomt.nyTomt(), {
          punkter: [[0, 0], [bredde0, 0], [bredde0, 50], [0, 50]].map(([u, v]) => pkt(u, v)),
          kanter: [], nivaa: { modus: 'flat', kote: 106 } }) };
      const ventaT = Math.min(tMal.maksUtslag, (106 - 100) * tMal.fylling);
      const spennX = (gg) => {
        let lo = Infinity, hi = -Infinity, lav = Infinity, ant = 0;
        for (let k = 0; k < gg.nb * gg.nh; k++) {
          if (!gg.finnes[k]) continue;
          ant++;
          if (gg.wx[k] < lo) lo = gg.wx[k];
          if (gg.wx[k] > hi) hi = gg.wx[k];
          if (gg.z[k] < lav) lav = gg.z[k];
        }
        return { bredde: hi - lo, lav, ant };
      };
      const tg = Tomt3d._bakgrunnTomt.call(Tomt3d, tAnl);
      this.sjekk('skissen av en nabotomt lar seg bygge', !!tg, tg ? '' : 'ingen geometri');
      if (tg) {
        const sT = spennX(tg);
        this.naer('  og flaten når et utslag ut på hver side',
          sT.bredde, bredde0 + 2 * ventaT, 1.6);
        this.naer('  og foten av skråningen lander på terrenget', sT.lav, 100, 0.2);
        /* NODETALLET SKAL IKKE VOKSE AV DETTE. Tomteskissene er alt det
           tyngste i bakgrunnen; ruta regnes av den utvidede boksen nettopp
           for at taket på 120×120 skal stå. */
        this.sjekk('  uten at skissen blir dyrere enn før',
          tg.nb <= 122 && tg.nh <= 122, tg.nb + '×' + tg.nh + ' noder');

        const foer3 = app.terreng;
        app.terreng = nullTerreng;
        let tg2 = null;
        try { tg2 = Tomt3d._bakgrunnTomt.call(Tomt3d, tAnl); } finally { app.terreng = foer3; }
        this.sjekk('uten terreng lar tomteskissen seg fortsatt bygge', !!tg2,
          tg2 ? '' : 'kastet eller ga ingenting');
        if (tg2) {
          this.naer('  og er da den ferdige flaten alene',
            spennX(tg2).bredde, bredde0, 1.2);
        }
      }
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd;
      Terreng.prototype.lastOmraade = gl;
      app.terreng = foerTerreng;
      app.P = JSON.parse(foerP);
      app.klargjorProsjekt(app.P);
      app.resultat = null;
      app._ferdigflater = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /* ---------------- arealdekket på modellen ----------------
   *
   * Skog, vann, dyrka mark og eksisterende veg males på den urørte bakken.
   * Kilden er AR5 fra NIBIO – se arealdekke.js.
   *
   * PRØVEN GÅR ALDRI PÅ NETT. Selve oppslaget mot NIBIO er prøvd for hånd
   * mot uavhengig fasit (elleve punkt, alle rett), men en prøve som henger
   * på at noen andre sin tjeneste svarer, er ikke en prøve på KODEN vår –
   * den er en prøve på nettet. Her settes kartet inn for hånd.
   *
   * DEN FARLIGE FEILEN ER FARGEVALGET. Massefargene eier to akser: rødt er
   * skjæring, grønt er fylling. En skogsgrønn utenfor det nøytrale båndet
   * ville blitt lest som fylling – av øyet, og av prøven «før viser bare
   * terreng». Det er den første påstanden her.
   */
  async arealdekkePaaModellen() {
    const foerKart = Tegner3d._arealkart;
    const foerLag = { veg: Veg3d.lag.arealdekke, tomt: Tomt3d.lag.arealdekke };
    const foerLys = Veg3d._lys;
    try {
      /* ── 1. Ingen arealfarge får se ut som en massefarge ──────────────
         Nøyaktig samme prøve som `farger()` i veg3d-gruppa bruker på
         bildet: rødt er r > g+22 og r > b+22, grønt er g > r+16. */
      const koder = Object.keys(Farger.AREALFARGE).map(Number);
      const verstRaud = [], verstGron = [];
      for (const k of koder) {
        const [r, g, b] = Farger.arealRgb(k);
        if (r > g + 22 && r > b + 22) verstRaud.push(k + ' ' + Arealdekke.navn(k));
        if (g > r + 16) verstGron.push(k + ' ' + Arealdekke.navn(k) + ' (g-r=' + (g - r) + ')');
      }
      this.sjekk('ingen arealfarge leses som skjæring', !verstRaud.length,
        verstRaud.join(', ') || (koder.length + ' klasser prøvd'));
      this.sjekk('  og ingen leses som fylling', !verstGron.length,
        verstGron.join(', ') || (koder.length + ' klasser prøvd'));
      this.sjekk('  og det er faktisk klasser å prøve', koder.length >= 8,
        koder.length + ' klasser');

      /* ── 2. Kodene skiller seg fra hverandre ──────────────────────────
         En tabell der skog og vann endte på samme farge ville passert
         prøven over, og vært like ubrukelig som ingen farger. */
      const ulike = new Set(koder.map(k => Farger.arealRgb(k).join(',')));
      this.sjekk('  og skog, vann, dyrka mark og veg er ulike farger',
        ulike.size >= 5, ulike.size + ' ulike av ' + koder.length + ' koder');

      /* ── 3. Ukjent kode faller tilbake på jorda, ikke på svart ────────
         0 betyr «utenfor kartet». Det skal se ut som bakke, ikke som en ny
         opplysning. */
      this.naer('  og en ukjent kode gir jordfargen',
        Farger.arealRgb(0).join('') === Farger.terrengFlateRgb.join('') ? 1 : 0, 1, 0.01);

      /* ── 4. Terrenglaget bruker kartet når det finnes ─────────────────
         Lyset stubbes til 1, så fargen som kommer ut ER grunnfargen og
         ikke en dempet utgave av den. */
      const g = { nb: 2, nh: 2,
        wx: new Float64Array([0, 1, 0, 1]), wy: new Float64Array([0, 0, 1, 1]),
        finnes: new Uint8Array([1, 1, 1, 1]), zT: new Float32Array([0, 0, 0, 0]) };
      Veg3d._lys = () => 1;
      const lesFarge = (fn) => {
        const v = fn(0, 1, 2, 3, g.zT);
        return [v & 255, (v >> 8) & 255, (v >> 16) & 255];
      };
      Tegner3d._arealkart = { kodeVed: () => 30 };          // skog overalt
      Veg3d.lag.arealdekke = true;
      const skog = lesFarge(Veg3d._arealfarge.call(Veg3d, g));
      this.naer('terrenget males med arealdekket der det finnes',
        skog.join(',') === Farger.arealRgb(30).join(',') ? 1 : 0, 1, 0.01);
      this.sjekk('  og det er IKKE jordfargen',
        skog.join(',') !== Farger.terrengFlateRgb.join(','),
        skog.join(',') + ' mot jord ' + Farger.terrengFlateRgb.join(','));

      Tegner3d._arealkart = { kodeVed: () => 81 };          // vann overalt
      const vann = lesFarge(Veg3d._arealfarge.call(Veg3d, g));
      this.sjekk('  og vann blir noe annet enn skog',
        vann.join(',') !== skog.join(','), 'vann ' + vann + ', skog ' + skog);

      /* ── 5. Uten kart står bakken som før ─────────────────────────────
         Et manglende arealkart er ingen feil – det er et område uten AR5. */
      Tegner3d._arealkart = null;
      const utan = lesFarge(Veg3d._arealfarge.call(Veg3d, g));
      this.naer('uten arealkart står terrenget i jordfargen',
        utan.join(',') === Farger.terrengFlateRgb.join(',') ? 1 : 0, 1, 0.01);
    } finally {
      Veg3d._lys = foerLys;
      Tegner3d._arealkart = foerKart;
      Veg3d.lag.arealdekke = foerLag.veg;
      Tomt3d.lag.arealdekke = foerLag.tomt;
    }
  },

  async grensesnittbredder() {
    /* Bredden en tekst VILLE tatt, målt med samme skrift, utenfor layouten. */
    const bredde = (tekst, mal) => {
      const st = getComputedStyle(mal);
      const sp = document.createElement('span');
      sp.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:pre';
      sp.style.fontSize = st.fontSize;
      sp.style.fontFamily = st.fontFamily;
      sp.style.fontWeight = st.fontWeight;
      sp.style.letterSpacing = st.letterSpacing;
      sp.style.textTransform = st.textTransform;
      sp.textContent = tekst;
      document.body.appendChild(sp);
      const b = sp.getBoundingClientRect().width;
      sp.remove();
      return b;
    };

    const faner = [...document.querySelectorAll('.fane')].filter(f => !f.classList.contains('skjult'));
    const rad = document.querySelector('.faner');
    const rr = rad.getBoundingClientRect();
    let utafor = 0;
    for (const f of faner) {
      const r = f.getBoundingClientRect();
      if (r.right > rr.right + 1 || r.left < rr.left - 1 || r.bottom > rr.bottom + 1) utafor++;
    }
    this.sjekk('alle fanene ligger innenfor panelet – ingen er tegnet utenfor',
      utafor === 0, utafor + ' av ' + faner.length + ' utenfor');
    /* Og de skal være til å TREFFE, ikke bare til stede: en fane som er klemt
       ned i tolv piksler er like utilgjengelig som en som ligger utenfor. */
    const smal = faner.filter(f => f.getBoundingClientRect().width < 34);
    this.sjekk('og ingen er klemt ned til en strek', smal.length === 0,
      smal.map(f => f.dataset.fane).join(', '));

    /* Hvert nedtrekk skal kunne vise sitt eget lengste valg. */
    const trange = [];
    for (const f of faner) {
      f.click();
      await this.vent(180);
      for (const e of document.querySelectorAll('.faneinnhold select')) {
        if (!e.offsetParent) continue;
        let treng = 0;
        for (const o of e.options) treng = Math.max(treng, bredde(o.textContent, e));
        // 34 px er pila og innvendig luft; nettleseren tegner den utenfor teksten
        const plass = e.getBoundingClientRect().width - 34;
        if (treng > plass + 2) {
          trange.push((e.id || f.dataset.fane) + ' ' + Math.round(plass) + ' < ' + Math.round(treng));
        }
      }
    }
    /* VEIKLASSENE ER UNNTAKET, og det er et bevisst unntak.
       «Klasse 4 – Sommerbilvei for tømmerbil med henger» er lengre enn et panel
       på 320 px uansett hva man gjør med layouten, og navnet er ikke vårt å
       korte ned – det står slik i Normaler for landbruksveier, og den samme
       strengen havner i rapporten og i PDF-en. Der er halen klippet, lista viser
       hele navnet, og hele navnet ligger i tittelen. Prøven krever DET. */
    const ekte = trange.filter(t => !t.startsWith('m_veiklasse'));
    this.sjekk('hvert nedtrekk kan vise sitt eget lengste valg',
      ekte.length === 0, ekte.join(' | '));
    const vk = document.getElementById('m_veiklasse');
    if (vk) {
      this.sjekk('veiklassen er for lang for panelet, og bærer da hele navnet i tittelen',
        !!vk.title && vk.title.length > 12, '«' + (vk.title || '') + '»');
    }

    /* Ingen knapp eller etikett skal ha tekst som renner over sin egen rute. */
    const renner = [];
    for (const f of faner) {
      f.click();
      await this.vent(160);
      for (const e of document.querySelectorAll('.faneinnhold button, .faneinnhold label, .faneinnhold .enhet')) {
        if (!e.offsetParent) continue;
        const st = getComputedStyle(e);
        if (st.overflowX === 'auto' || st.overflowX === 'scroll') continue;
        if (e.scrollWidth > e.clientWidth + 2) {
          renner.push(e.textContent.trim().slice(0, 26) + ' ' + e.clientWidth + '<' + e.scrollWidth);
        }
      }
    }
    this.sjekk('ingen knapp eller etikett renner over ruta si', renner.length === 0,
      renner.slice(0, 4).join(' | '));

    /* DESIMALTEGNET SKAL VÆRE DET SAMME PÅ SAMME RAD.
       Feltet viste «2,5» fordi nettleseren skriver tall på norsk; hintet ved
       siden av viste «1:2.5» fordi toFixed alltid skriver engelsk. To
       desimaltegn tre centimeter fra hverandre, på samme linje. */
    const punktum = [...document.querySelectorAll('.faneinnhold .enhet')]
      .filter(e => e.offsetParent && /\d\.\d/.test(e.textContent))
      .map(e => e.textContent.trim());
    this.sjekk('hintene skriver desimaltall med komma, som feltene ved siden av',
      punktum.length === 0, punktum.slice(0, 4).join(' | '));
  },

  /**
   * FLERE ANLEGG I SAMME PROSJEKT.
   *
   * Modellen har alltid holdt en liste – men bryteren kunne bare si «veg» eller
   * «tomt», og den hoppet til det FØRSTE anlegget av den typen. Et anlegg
   * nummer to lå i fila uten en eneste vei inn: man kunne lage det, det ble
   * lagret, det ble åpnet igjen, og det kunne ikke nås.
   *
   * Prøven måler de fire tingene som gjør flere anlegg brukbare i det hele
   * tatt: at hvert av dem kan nås, at de andre er å SE, at de ikke stjeler
   * klikkene fra det man arbeider med, og at tallene i topplinja er summen av
   * dem og ikke ett av dem.
   */
  /**
   * To tomter på samme bakke skal ikke telle den samme kubikken to ganger.
   *
   * Tomt 2 regnes mot terrenget slik tomt 1 gjør det ferdig. Mekanismen fantes,
   * men `_ferdigflater` ble BARE fylt fra 3D-modellens «alle anlegg»-lag – så
   * naboen talt bare hvis man tilfeldigvis hadde åpnet 3D først. Målt før
   * rettingen: 7 176 m³ skjæring på tomt 2 enten naboen fantes eller ikke.
   * Verre enn tallet: svaret var avhengig av hvilke paneler man hadde klikket.
   */
  /**
   * Tverrsnittet skal tegne den vegen som er REGNET, ikke en symmetrisk en.
   *
   * Med en ensidig snuplass er vegen ikke lik bred til begge sider. Breddemålet
   * over vegen ble likevel streket symmetrisk om senterlinja: 3 m for langt
   * inne på den ene sida og 3 m ut i lufta på den andre, mens TALLET over
   * streken var riktig. Et mål som peker på feil sted er verre enn intet mål.
   *
   * Prøven leser av hva som FAKTISK blir tegnet – den fanger `moveTo`/`lineTo`
   * på lerretet – i stedet for å stole på at koden ser riktig ut.
   */
  async tverrsnittEnsidig() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      Terreng.prototype.z = function () { return 100; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (x, y) => {
        const q = Geo.fraUtm(430000 + x, 6460000 + y, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      app.P.anlegg = [{ id: 'v1', type: 'veg', navn: 'V', tverrfall: [],
        plasser: [{ s: 100, lengde: 20, bredde: 6, side: 'hoyre',
          form: 'rektangel', innkjoring: 0 }],
        mal: Object.assign({}, StandardMal, { utskifting: false }),
        ip: [Object.assign(pkt(0, 0), { r: 0 }), Object.assign(pkt(200, 0), { r: 0 })],
        vip: [{ s: 0, z: 100, k: 0 }, { s: 200, z: 100, k: 0 }] }];
      app.P.aktivt = 'v1';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      app.byggLinje();
      app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();

      const pr = app.resultat.profiler.find(p => Math.abs(p.s - 100) < 3);
      this.sjekk('vegen er ensidig utvidet i det hele tatt',
        pr && pr.halvbreddeHoyre > pr.halvbreddeVenstre + 5,
        pr ? `${pr.halvbreddeVenstre.toFixed(2)} / ${pr.halvbreddeHoyre.toFixed(2)}` : 'ingen profil');
      if (!pr) return;

      /* Fang det som tegnes. `_kart` gir omregningen fra meter til piksler. */
      const c = document.getElementById('tverrprofil').getContext('2d');
      const gmlMove = c.moveTo.bind(c), gmlLine = c.lineTo.bind(c), gmlFill = c.fillText.bind(c);
      const strek = [], tekst = [];
      let siste = null;
      c.moveTo = function (x, y) { siste = [x, y]; return gmlMove(x, y); };
      c.lineTo = function (x, y) { if (siste) strek.push([siste, [x, y]]); siste = [x, y]; return gmlLine(x, y); };
      c.fillText = function (t, x, y) { tekst.push({ t, x }); return gmlFill(t, x, y); };
      let kastet = null;
      try { Tverrprofil.vis(pr); Tverrprofil.tegn(); }
      catch (e) { kastet = e.message; }
      finally { c.moveTo = gmlMove; c.lineTo = gmlLine; c.fillText = gmlFill; }

      /* AT DET IKKE KASTER ER EN PÅSTAND, ikke en forutsetning. Omdøpingen av
         `tU` til `tUv`/`tUh` lot tre bruksteder stå igjen, og tverrsnittet
         kastet «tU is not defined» ved hvert eneste forsøk på å tegne. */
      this.sjekk('tverrsnittet tegner uten å kaste', !kastet, kastet || '');
      if (kastet) return;

      const k = Tverrprofil._kart;
      const iMeter = px => (px - k.px(0)) / (k.px(1) - k.px(0));
      const vegY = k.py(pr.vegnivaa) - 3;
      /* Breddemålet er den vannrette streken tre piksler over vegoverflaten.
         Den er ett enkelt strekk fra kant til kant; vegoverflaten selv tegnes
         som mange korte biter, så den lengste er målet. */
      const vannrette = strek
        .filter(([a, b]) => Math.abs(a[1] - vegY) < 0.6 && Math.abs(b[1] - vegY) < 0.6)
        .map(([a, b]) => ({ fra: iMeter(a[0]), til: iMeter(b[0]) }))
        .sort((a, b) => Math.abs(b.til - b.fra) - Math.abs(a.til - a.fra));
      const maal = vannrette[0];
      this.sjekk('breddemålet er tegnet', !!maal);
      if (maal) {
        this.naer('  og starter på den venstre vegkanten', maal.fra, -pr.halvbreddeVenstre, 0.05);
        this.naer('  og slutter på den høyre', maal.til, pr.halvbreddeHoyre, 0.05);
      }
      const etikett = tekst.find(q => / m$/.test(q.t) && /^\d/.test(q.t));
      this.sjekk('  og tallet over står der', !!etikett, etikett ? etikett.t : 'ingen');
      if (etikett) {
        this.naer('  og sier den samme bredden som streken',
          parseFloat(etikett.t), pr.halvbreddeVenstre + pr.halvbreddeHoyre, 0.02);
        this.naer('  og står midt over den, ikke over senterlinja',
          iMeter(etikett.x), (pr.halvbreddeHoyre - pr.halvbreddeVenstre) / 2, 0.05);
      }
    } catch (e) {
      this.sjekk('det ensidige tverrsnittet kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /**
   * En innstilling man ikke finner, finnes ikke.
   *
   * Man setter ut en snuplass ved å klikke i KARTET, og så lå tallene som
   * styrer den bak et sidepanel som kunne være lukket, en fane man måtte velge,
   * og fire skjermer med rulling. Målt i et 578 px bredt vindu: panelet sto på
   * `display: none`, og med det åpent lå lista 1 389 px ned i et felt på 322 px
   * – 53 % av veien gjennom Mal-fanen, forbi fem overskrifter og 34 felt.
   *
   * Prøven gjør det brukeren gjør – ett klikk på vegen – og krever at lista
   * står framme etterpå.
   */
  async snuplassBlirSynlig() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const ruteEl = document.querySelector('.rute');
    const ruteKlasse = ruteEl ? ruteEl.className : null;
    try {
      Terreng.prototype.z = function () { return 100; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (x, y) => {
        const q = Geo.fraUtm(430000 + x, 6460000 + y, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      app.P.anlegg = [{ id: 'v1', type: 'veg', navn: 'V', tverrfall: [], plasser: [],
        mal: Object.assign({}, StandardMal),
        ip: [Object.assign(pkt(0, 0), { r: 0 }), Object.assign(pkt(200, 0), { r: 0 })],
        vip: [{ s: 0, z: 100, k: 0 }, { s: 200, z: 100, k: 0 }] }];
      app.P.aktivt = 'v1';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      app.byggLinje();
      app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();

      /* Start fra det VERSTE utgangspunktet: panelet lukket og en annen fane
         framme. Det er slik man faktisk sitter når man tegner i kartet. */
      const panel = document.querySelector('.panel.sidepanel');
      if (panel && getComputedStyle(panel).display !== 'none' && ruteEl) {
        const smal = window.matchMedia('(max-width: 1000px)').matches;
        ruteEl.classList.toggle(smal ? 'med-side' : 'uten-side');
      }
      app.visFane('masser');
      await this.vent(120);
      this.sjekk('utgangspunktet er et lukket panel og en annen fane',
        !panel || getComputedStyle(panel).display === 'none',
        panel ? getComputedStyle(panel).display : 'intet panel');

      // ett klikk på vegen, slik brukeren gjør det
      Kart.settModus('plass');
      const midt = app.linje.punktVed(app.linje.lengde / 2);
      const ll = Geo.fraUtm(midt.x, midt.y, app.sone);
      Kart.klikk({ latlng: { lat: ll.lat, lng: ll.lon } });
      /* `visPlassliste` prøver på nytt inntil ett sekund til raden står på
         skjermen – panelet åpnes i samme klikk, og feltet er ikke rullbart før
         layouten har satt seg. Prøven må vente den runden ut, ellers måler den
         en tilstand programmet selv er i ferd med å rette. */
      await this.vent(1300);

      this.sjekk('snuplassen ble lagt inn', (app.P.plasser || []).length === 1,
        (app.P.plasser || []).length + ' i lista');
      this.sjekk('  og sidepanelet åpnet seg',
        !!panel && getComputedStyle(panel).display !== 'none');
      this.sjekk('  og malfanen kom fram',
        (document.querySelector('.faneinnhold.aktiv') || {}).id === 'fane-mal',
        (document.querySelector('.faneinnhold.aktiv') || {}).id || 'ingen');
      const rad = document.querySelector('#plassliste .plassrad');
      this.sjekk('  og raden er tegnet', !!rad);
      if (rad) {
        const r = rad.getBoundingClientRect();
        this.sjekk('  og den står INNENFOR skjermen, ikke tusen piksler ned',
          r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1,
          `y ${Math.round(r.top)}–${Math.round(r.bottom)} av ${window.innerHeight}`);
        this.sjekk('  og markøren står i navnefeltet, klar til å skrive',
          document.activeElement === rad.querySelector('.plassnavn'),
          document.activeElement ? document.activeElement.className : 'ingen');
      }

      /* FORVALGET MÅ VÆRE NOE MAN KAN STILLE.
         `plassLengde` og `plassBredde` sto i StandardMal og hadde grenser i
         MALGRENSER, men det fantes ikke ett felt for dem noe sted – og motoren
         leser dem aldri, så klemmingen i `beregnMasser` traff en kopi ingen
         spør. Eneste leser er ui-kart.js, som hentet dem uklemt. */
      /* RADIEN SKAL VÆRE ET TALL MAN KAN STILLE PÅ – og de to settene kan
         ikke stå framme samtidig. «Hvor er det man stiller på snuplass altså
         radien» var spørsmålet, og svaret var at den ikke fantes: ovalen er en
         halv ellipse i breddetillegget, så krumningen falt ut av lengde og
         bredde. Her kreves det at formvalget faktisk bytter parametersett, i
         grensesnittet som i motoren. */
      {
        const p0 = app.P.plasser[0];
        const felt = () => [...document.querySelectorAll('#plassliste .plassrad input')]
          .map(x => x.className);
        this.sjekk('en plass starter med lengde og bredde',
          felt().includes('plassl') && felt().includes('plassb'), felt().join(', '));
        const velger = document.querySelector('#plassliste .plassform');
        this.sjekk('  og formvalget tilbyr sirkel',
          !!velger && [...velger.options].some(o => o.value === 'sirkel'),
          velger ? [...velger.options].map(o => o.value).join(', ') : 'ingen velger');
        if (velger) {
          velger.value = 'sirkel';
          velger.dispatchEvent(new Event('change', { bubbles: true }));
          await this.vent(250);
          this.sjekk('  og velger man sirkel, byttes feltene ut med radius',
            felt().includes('plassr') && felt().includes('plassor')
            && !felt().includes('plassl') && !felt().includes('plassb'),
            felt().join(', '));
          /* Valget må gjøre noe. `sirkelPlass` svarer null på en plass uten
             radius, og da faller den tilbake til ovalen – nedtrekket ville
             ikke endret en eneste kubikk. */
          this.sjekk('    og radien er fylt inn, ikke tom',
            p0.radius > 0 && p0.overgangsradius >= 0,
            `radius ${p0.radius}, overgang ${p0.overgangsradius}`);
        }
      }

      const fL = document.getElementById('m_plassLengde');
      const fB = document.getElementById('m_plassBredde');
      this.sjekk('  målene for en ny snuplass har egne felt', !!fL && !!fB,
        (fL ? '' : 'mangler lengde ') + (fB ? '' : 'mangler bredde'));
      if (fL && fB) {
        app.P.plasser.length = 0;
        fL.value = '34'; fB.value = '7';
        fL.dispatchEvent(new Event('change', { bubbles: true }));
        fB.dispatchEvent(new Event('change', { bubbles: true }));
        await this.vent(250);
        Kart.settModus('plass');
        Kart.klikk({ latlng: { lat: ll.lat, lng: ll.lon } });
        await this.vent(500);
        const p = (app.P.plasser || [])[0];
        this.sjekk('    og en ny plass får dem', !!p && p.lengde === 34 && p.bredde === 7,
          p ? `${p.lengde} × ${p.bredde}` : 'ingen plass');

        /* ET TOMT FORVALG MÅ IKKE GI EN PLASS SOM FORSVINNER. Uten gulvet ble
           lengden NaN, og `plassUtvidelse` filtrerer den bort i stillhet –
           snuplassen man nettopp satte ut fantes verken i tall eller tegning. */
        app.P.plasser.length = 0;
        app.P.mal.plassLengde = NaN; app.P.mal.plassBredde = 0;
        Kart.settModus('plass');
        Kart.klikk({ latlng: { lat: ll.lat, lng: ll.lon } });
        await this.vent(500);
        const q = (app.P.plasser || [])[0];
        this.sjekk('    og et tomt forvalg gir likevel en plass som finnes',
          !!q && Number.isFinite(q.lengde) && q.lengde > 0
          && Number.isFinite(q.bredde) && q.bredde > 0,
          q ? `${q.lengde} × ${q.bredde}` : 'ingen plass');
      }
    } catch (e) {
      this.sjekk('snuplass-synligheten kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      if (ruteEl && ruteKlasse != null) ruteEl.className = ruteKlasse;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /**
   * Stikkrenner: et klikk på vegen setter en renne, lista viser det som er
   * regnet, en låst bunn står og kan angres, merknaden kommer, og rapporten
   * og KOF-en har den. Vegen ligger 1,5 m over flatt terreng: fot til fot pluss
   * tillegget er 9,80 m, som i test/stikkrenneprove.js.
   */
  async stikkrenner() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    // klikket åpner sidepanelet og malfanen (se visPlassliste) – det legges tilbake
    const ruteEl = document.querySelector('.rute'), ruteKlasse = ruteEl ? ruteEl.className : null;
    try {
      Terreng.prototype.z = function () { return 100; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (x, y) => {
        const q = Geo.fraUtm(430000 + x, 6460000 + y, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      app.P.anlegg = [{ id: 'v1', type: 'veg', navn: 'V', tverrfall: [], plasser: [],
        mal: Object.assign({}, StandardMal),
        ip: [Object.assign(pkt(0, 0), { r: 0 }), Object.assign(pkt(200, 0), { r: 0 })],
        vip: [{ s: 0, z: 101.5, k: 0 }, { s: 200, z: 101.5, k: 0 }] }];
      app.P.aktivt = 'v1';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      app.visAnleggsvelger();
      app.byggLinje();
      app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();
      this.sjekk('verktøyet står framme for en veg', !document.getElementById('verktoyStikkrenne').classList.contains('skjult'));
      this.sjekk('lista er et vindu inn i anlegget', Array.isArray(app.P.stikkrenner) && app.P.stikkrenner === app.anlegg().stikkrenner);

      // ett klikk litt ved siden av vegen, midt på
      const sumFoer = JSON.stringify(app.resultat.sum);
      Kart.settModus('stikkrenne');
      const midt = app.linje.punktVed(100.3);
      const ll = Geo.fraUtm(midt.x, midt.y + 3, app.sone);
      const poster = app.historikk.bakover.length;
      Kart.klikk({ latlng: { lat: ll.lat, lng: ll.lon } });
      this.sjekk('et klikk setter en renne i nærmeste profil, med forvalgene', app.P.stikkrenner.length === 1
        && Math.abs(app.P.stikkrenner[0].s - 100.3) < 0.05 && app.P.stikkrenner[0].dim === 600 && app.P.stikkrenner[0].fall === 10,
        JSON.stringify(app.P.stikkrenner));
      this.sjekk('  som ett angresteg', app.historikk.bakover.length === poster + 1);
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      const sv = () => (app.resultat.stikkrenner || [])[0];
      this.naer('lengden fot til fot pluss tillegget', sv() ? sv().lengde : NaN, 9.80, 0.01);
      this.sjekk('renna har sitt eget snitt, og massene er de samme', !!sv() && !!sv().snitt && Math.abs(sv().snitt.s - app.P.stikkrenner[0].s) < 1e-6
        && JSON.stringify(app.resultat.sum) === sumFoer && !app.resultat.stasjoner.some(s => Math.abs(s - app.P.stikkrenner[0].s) < 1e-6));
      this.sjekk('merknaden om utløpet kommer i vegens liste', app.resultat.merknader.some(m => m.type === 'stikkrenne'
        && /utløpet/.test(m.tekst)), app.resultat.merknader.map(m => m.tekst).join(' | '));
      const rad = document.querySelector('#stikkrenneliste .srrad');
      this.sjekk('lista viser det som er regnet', !!rad && /9,8 m/.test(rad.querySelector('.srsvar').textContent),
        rad ? rad.querySelector('.srsvar').textContent : 'ingen rad');
      // en beregning skriver bare tallene inn – feltet man står i, beholder markøren
      const navnFelt = rad.querySelector('.srnavn');
      navnFelt.focus();
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      this.sjekk('en ny beregning tar ikke markøren fra lista', navnFelt.isConnected && document.activeElement === navnFelt,
        document.activeElement ? document.activeElement.className : 'ingen');
      // bunnen i innløpet låses i lista, og står – og siden låses med, så høyden ikke kan flytte seg til den andre enden
      const inn = rad.querySelector('.srinn');
      inn.value = '99.5';
      inn.dispatchEvent(new Event('change', { bubbles: true }));
      this.sjekk('en bunn skrevet i lista er låst, med siden', app.P.stikkrenner[0].bunnInn === 99.5 && app.P.stikkrenner[0].innlop === 'venstre',
        JSON.stringify(app.P.stikkrenner[0]));
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      this.sjekk('  og den står i det som er regnet', sv() && sv().bunnInn === 99.5 && sv().laastInn);
      const valgAuto = () => document.querySelector('#stikkrenneliste .srrad .srinnlop option[value="auto"]');
      this.sjekk('  og «auto» kan ikke velges så lenge en høyde er låst', !!valgAuto() && valgAuto().disabled);
      await app.angre();
      this.sjekk('  angre låser den opp igjen, og siden er auto igjen', app.P.stikkrenner[0] && app.P.stikkrenner[0].bunnInn === undefined
        && app.P.stikkrenner[0].innlop === 'auto', JSON.stringify(app.P.stikkrenner));
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      this.sjekk('  og da kan «auto» velges igjen', !!valgAuto() && !valgAuto().disabled);
      /* UTEN ET SVAR ER SIDEN UKJENT. Da låses ingenting før siden er valgt –
         her ble høyden låst og siden sto på auto, uten et ord. */
      const lagret = app.resultat, poster2 = app.historikk.bakover.length;
      const inn2 = document.querySelector('#stikkrenneliste .srrad .srinn');
      app.resultat = null;
      try {
        inn2.value = '99.4';
        inn2.dispatchEvent(new Event('change', { bubbles: true }));
      } finally { app.resultat = lagret; }
      this.sjekk('  en renne som ikke er regnet: høyden låses ikke før siden er valgt, og det sies', app.P.stikkrenner[0].bunnInn === undefined
        && inn2.value === '' && app.historikk.bakover.length === poster2
        && /Velg innløp/.test(document.getElementById('statuslinje').textContent), document.getElementById('statuslinje').textContent);
      // rapporten og KOF-en
      const html = Rapport.stikkrenneHtml(app.resultat);
      this.sjekk('rapporten har tabellen', /<h2>Stikkrenner<\/h2>/.test(html) && /Stikkrenne 1/.test(html));
      const kof = Eksport.kof(app, app.resultat);
      this.sjekk('KOF-en har innløpet og utløpet', /SR1I\s+STIKKINN/.test(kof) && /SR1U\s+STIKKUT/.test(kof));
      const dxf = Eksport.dxf(app, app.resultat);
      this.sjekk('DXF-en har laget', /\nSTIKKRENNE\r?\n/.test(dxf));
      // tverrsnittet i profilet til renna tegnes uten feil
      app.settTverrStasjon(app.P.stikkrenner[0].s);
      this.sjekk('tverrsnittet står i profilet til renna', Tverrprofil.profil && Math.abs(Tverrprofil.profil.s - app.P.stikkrenner[0].s) < 1e-6);
      this.sjekk('  og etiketten sier at det er rennas snitt', /snittet til SR1/.test(document.getElementById('tverrEtikett').textContent),
        document.getElementById('tverrEtikett').textContent);
      /* ◀ ▶ FRA RENNAS SNITT går til profilene ved siden av. Snittet står mellom
         to profiler, og oppslaget falt tilbake til det første: ▶ gikk til
         starten av vegen. Skyveren sto der den sto. */
      const sR = app.P.stikkrenner[0].s, profiler = app.resultat.profiler;
      const etter = profiler.find(p => p.s > sR).s, foer = profiler.filter(p => p.s < sR).pop().s;
      const naermest = profiler.reduce((b, p, j) => (Math.abs(p.s - sR) < Math.abs(profiler[b].s - sR) ? j : b), 0);
      this.sjekk('  skyveren står ved det nærmeste profilet', +document.getElementById('tverrSkyver').value === naermest,
        document.getElementById('tverrSkyver').value + ' mot ' + naermest);
      Tverrprofil.flytt(1);
      const tilEtter = app.tverrStasjon;
      app.settTverrStasjon(sR);
      Tverrprofil.flytt(-1);
      this.sjekk('▶ og ◀ fra rennas snitt går til profilene ved siden av', Math.abs(tilEtter - etter) < 1e-6 && Math.abs(app.tverrStasjon - foer) < 1e-6,
        `${tilEtter} og ${app.tverrStasjon}, ventet ${etter} og ${foer}`);
      /* EN HØYDE SKREVET I RENNAS SNITT gjelder der. Den ble borte uten et ord:
         snittet var ikke et profil. */
      app.settTverrStasjon(sR);
      const vkR = +document.getElementById('tp_venstre').value;
      app.settPunkthoyde('venstre', vkR - 0.25);
      this.sjekk('en høyde i feltene under rennas snitt gjelder der', app.P.tverrfall.some(t => Math.abs(t.s - sR) < 1e-6)
        && Math.abs(+document.getElementById('tp_venstre').value - (vkR - 0.25)) < 0.01, document.getElementById('tp_venstre').value);
      await app.angre();
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      /* ET PROFIL 4 MM FRA EN RENNE er profilet – renna tok det, og ◀ ▶ kom
         aldri fram til profil 45. Rennas eget snitt står i rennas stasjon. */
      app.P.stikkrenner[0].s = etter + 0.004;
      clearTimeout(app._tidsavbrudd);
      await app.oppdater();
      app.settTverrStasjon(etter);
      const varProfil = Tverrprofil.profil && Math.abs(Tverrprofil.profil.s - etter) < 1e-9;
      app.settTverrStasjon(etter + 0.004);
      this.sjekk('et profil like ved en renne er profilet; rennas stasjon er rennas', varProfil
        && Tverrprofil.profil && Math.abs(Tverrprofil.profil.s - (etter + 0.004)) < 1e-9);
      // slett i lista
      document.querySelector('#stikkrenneliste .srrad .srslett').click();
      this.sjekk('× i lista sletter renna', app.P.stikkrenner.length === 0);
      // og nummeret brukes ikke om igjen: den slettede kan stå i en stikkingsfil som er ute
      Kart.settModus('stikkrenne');
      Kart.klikk({ latlng: { lat: ll.lat, lng: ll.lon } });
      clearTimeout(app._tidsavbrudd);
      this.sjekk('  en ny renne får ikke nummeret til den som ble slettet', app.P.stikkrenner.length === 1 && app.P.stikkrenner[0].id === 'sr2',
        JSON.stringify(app.P.stikkrenner));
      /* EN VEG LAGT TIL MED «+ VEG» har lista si fra start. Den ble bare satt
         når et prosjekt ble åpnet, og verktøyet kastet på første klikk. */
      app.leggTilAnlegg('veg');
      app.P.ip.push(Object.assign(pkt(0, 50), { r: 0 }), Object.assign(pkt(200, 50), { r: 0 }));
      app.P.vip.push({ s: 0, z: 101.5, k: 0 }, { s: 200, z: 101.5, k: 0 });
      app.byggLinje();
      Kart.settModus('stikkrenne');
      const m2 = app.linje.punktVed(60), ll2 = Geo.fraUtm(m2.x, m2.y, app.sone);
      Kart.klikk({ latlng: { lat: ll2.lat, lng: ll2.lon } });
      clearTimeout(app._tidsavbrudd);
      this.sjekk('en veg lagt til med «+ Veg»: verktøyet setter en renne', Array.isArray(app.P.stikkrenner) && app.P.stikkrenner.length === 1
        && app.P.stikkrenner === app.anlegg().stikkrenner && app.anlegg().id !== 'v1');
    } catch (e) {
      this.sjekk('stikkrenneprøven kom seg gjennom', false, e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      if (ruteEl && ruteKlasse != null) ruteEl.className = ruteKlasse;
      if (Kart.modus !== 'rediger') Kart.settModus('rediger');
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  async naboOverlapping() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      Terreng.prototype.z = function () { return 100; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const firkant = (x0, b, l) => [[0, 0], [b, 0], [b, l], [0, l]].map(([dx, dy]) => {
        const ll = Geo.fraUtm(430000 + x0 + dx, 6460000 + dy, app.sone);
        return { lat: ll.lat, lon: ll.lon };
      });
      const lagTomt = (id, navn, x0) => ({ id, type: 'tomt', navn, ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), { punkter: firkant(x0, 40, 40),
          kanter: [], nivaa: { modus: 'flat', kote: 96 } }) });
      const kjor = async (medNabo) => {
        app.P.anlegg = medNabo ? [lagTomt('t1', 'Tomt A', 0), lagTomt('t2', 'Tomt B', 20)]
          : [lagTomt('t2', 'Tomt B', 20)];
        app.P.aktivt = 't2';
        app.klargjorProsjekt(app.P);
        app._ferdigflater = null;
        app._terrengnokkel = '';
        await app.beregnTomt();
        return app.resultat;
      };
      const med = await kjor(true);
      const utan = await kjor(false);
      this.sjekk('to tomter alene gir noe å grave', utan && utan.sum.skjaering > 1000,
        utan ? utan.sum.skjaering.toFixed(0) + ' m³' : 'ingen');
      this.sjekk('naboen tar en vesentlig del av skjæringen',
        med && utan && med.sum.skjaering < utan.sum.skjaering * 0.8,
        med && utan ? `${med.sum.skjaering.toFixed(0)} mot ${utan.sum.skjaering.toFixed(0)} m³` : '');

      /* OG DET MÅ SKJE UTEN AT 3D HAR VÆRT ÅPNET. Det var nettopp det som var
         galt: flaten ble bygget som en bivirkning av å tegne. */
      this.sjekk('  uten at 3D-modellen har vært åpnet',
        med && med.sum.skjaering < utan.sum.skjaering - 500);

      /* Overlappen skal TALLFESTES, ikke bare trekkes fra i stillhet. */
      const tok = med && med.naboTok;
      this.sjekk('overlappingen er oppgitt som eget tall', !!(tok && tok.noe));
      if (tok) {
        this.naer('og den er nøyaktig det naboen tar',
          tok.skjaering, utan.sum.skjaering - med.sum.skjaering, 1);
      }
      this.sjekk('  og den står i merknaden',
        (med.merknader || []).some(m => /Overlapping:/.test(m.tekst || '')));

      /* Uten nabo skal det verken regnes en ekstra gang eller meldes noe. */
      this.sjekk('en tomt uten nabo melder ingen overlapping', !utan.naboTok);

      /* OG EN VEG ER OGSÅ TERRENG NÅR DEN ER FERDIG.
         En veg som har gravd seg ned gjennom tomta har allerede tatt massen
         der. Uten dette gravde tomta fra lia som lå der før vegen, og den
         samme kubikken sto på begge. Vegen hadde ingen flatebygger i det hele
         tatt før – bare tomter hadde det. */
      const pkt = (x, y) => {
        const q = Geo.fraUtm(430000 + x, 6460000 + y, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      const vegen = { id: 'v1', type: 'veg', navn: 'Vegen', tverrfall: [], plasser: [],
        mal: Object.assign({}, StandardMal, { utskifting: false }),
        ip: [Object.assign(pkt(-30, 20), { r: 0 }), Object.assign(pkt(70, 20), { r: 0 })],
        vip: [{ s: 0, z: 94, k: 0 }, { s: 100, z: 94, k: 0 }] };
      const tomta = { id: 't1', type: 'tomt', navn: 'Tomta', ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), {
          punkter: [[0, 0], [40, 0], [40, 40], [0, 40]].map(([x, y]) => pkt(x, y)),
          kanter: [], nivaa: { modus: 'flat', kote: 97 } }) };
      const medVeg = async (ta) => {
        app.P.anlegg = ta ? [vegen, tomta] : [tomta];
        app.P.aktivt = 't1';
        app.klargjorProsjekt(app.P);
        app._ferdigflater = null;
        app._terrengnokkel = '';
        await app.beregnTomt();
        return app.resultat;
      };
      const mv = await medVeg(true), uv = await medVeg(false);
      this.sjekk('en ferdig VEG er også terreng for tomta ved siden av',
        mv && uv && mv.sum.skjaering < uv.sum.skjaering - 500,
        mv && uv ? `${mv.sum.skjaering.toFixed(0)} mot ${uv.sum.skjaering.toFixed(0)} m³` : '');
      /* Vegen har gravd seg NED, så tomta over den må fylle – bakken der er
         lavere enn den var. Det er den andre halvparten av det samme. */
      this.sjekk('  og der vegen har gravd, må tomta fylle',
        mv && uv && mv.sum.fylling > uv.sum.fylling + 100,
        mv && uv ? `${uv.sum.fylling.toFixed(0)} → ${mv.sum.fylling.toFixed(0)} m³` : '');
      this.sjekk('  og overlappingen mot vegen er tallfestet',
        !!(mv && mv.naboTok && mv.naboTok.noe));

      /* VEGFLATEN MÅ VÆRE LIKE GOD SOM 3D-MODELLENS EGEN.
         Flaten bygges av 25 kolonner, 3D-modellen av 71. Det er grovere, og
         spørsmålet er om det betyr noe for tomta som graver fra den.

         Kolonnene utenfor vegen ligger på profilets EGNE knekkpunkt – skulderen
         og grøfta – ikke på jevne steg. Med jevne steg ble hjørnene skåret av:
         målt 0,363 m avvik langs hele vegen ved skulderkanten og 0,229 m ved
         grøfta. Med knekkpunktene er verste avvik 0,012 m, og et rent
         fyllingsprofil er eksakt.

         Prøven sammenligner de to flatene punkt for punkt. Faller noen tilbake
         til jevne steg, slår det ut her. */
      app.P.anlegg = [vegen]; app.P.aktivt = 'v1';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null; app._terrengnokkel = '';
      app.byggLinje(); app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();
      app.P.aktivt = 'x';                    // så vegen regnes som NABO
      const minFlate = app.ferdigflateForVeg(vegen);
      app.P.aktivt = 'v1';
      Veg3d.aktiver(true);
      await this.vent(500);
      const g3 = Veg3d._gitter(1);
      const treDFlate = g3 ? app.ferdigflateAv(g3, 1) : null;
      Veg3d.aktiver(false);
      this.sjekk('begge vegflatene lot seg bygge', !!(minFlate && treDFlate));
      if (minFlate && treDFlate) {
        let n = 0, verst = 0, baareEin = 0;
        const x0 = Math.min(minFlate.minX, treDFlate.minX);
        const x1 = Math.max(minFlate.maksX, treDFlate.maksX);
        const y0 = Math.min(minFlate.minY, treDFlate.minY);
        const y1 = Math.max(minFlate.maksY, treDFlate.maksY);
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x <= x1; x += 1) {
            const a = minFlate.ved(x, y), b = treDFlate.ved(x, y);
            const ha = Number.isFinite(a), hb2 = Number.isFinite(b);
            if (ha && hb2) { n++; verst = Math.max(verst, Math.abs(a - b)); }
            else if (ha || hb2) baareEin++;
          }
        }
        this.sjekk('det ble sammenlignet noe i det hele tatt', n > 500, n + ' ruter');
        this.sjekk('vegflaten treffer 3D-modellens innen en centimeter',
          verst < 0.02, 'verst ' + verst.toFixed(4) + ' m');
        /* Og fotavtrykket må dekke det samme – en flate som stopper for tidlig
           lar nabotomta grave fra rå mark der vegen faktisk ligger. */
        this.sjekk('  og dekker det samme fotavtrykket',
          baareEin < n * 0.02, baareEin + ' ruter bare i den ene av ' + n);
      }
    } catch (e) {
      this.sjekk('nabo-overlappingen kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /**
   * REKKEFØLGE ER ET VALG – IKKE NOE SOM FORSVINNER.
   *
   * Naboflatene sto på «alle de andre», og det er ikke en rekkefølge, det er en
   * sirkel: A ble regnet mot en verden der B var ferdig, og B mot en verden der
   * A var ferdig. Der de overlapper trakk begge fra for den samme utgravingen –
   * og da er det ingen som graver den. Målt på to tomter med 15 × 30 m felles:
   *
   *     summert slik det sto      5 805 m³ skjæring
   *     bygger du A og så B       6 695 m³
   *     bygger du B og så A       6 445 m³
   *
   * 640–890 m³ manglet i prisgrunnlaget, og de to riktige svarene var borte
   * begge to. Prøven her er skrevet så den ikke KAN gå hvis sirkelen kommer
   * tilbake: den krever at det første anlegget koster nøyaktig det samme som
   * det gjør helt alene, og at de to rekkefølgene gir ULIKE summer.
   *
   * Fasiten er ikke et tall skrevet av her. Den regnes i prøven ved å sette opp
   * hver tomt alene i sitt eget prosjekt – altså med en annen vei gjennom koden
   * enn den som prøves.
   */
  async anleggsrekkefolge() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      const x0 = 430000, y0 = 6460000;
      // skrått terreng, ellers er det ingenting å grave og prøven måler intet
      Terreng.prototype.z = function (x, y) { return 100 - (y - y0) * 0.12; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };

      const rute = (xa, xb) => [[xa, 0], [xb, 0], [xb, 30], [xa, 30]].map(([dx, dy]) => {
        const ll = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: ll.lat, lon: ll.lon };
      });
      const lagTomt = (id, navn, xa, xb, kote) => ({ id, type: 'tomt', navn, ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), { punkter: rute(xa, xb), kanter: [],
          nivaa: { modus: 'flat', kote } }) });
      // A og B deler feltet x 25–40. Ulike koter, ellers merkes rekkefølgen ikke.
      const A = () => lagTomt('tA', 'Tomt A', 0, 40, 97);
      const B = () => lagTomt('tB', 'Tomt B', 25, 65, 95);

      const regn = async (anlegg, aktivt) => {
        app.P.anlegg = anlegg;
        app.P.aktivt = aktivt;
        app.klargjorProsjekt(app.P);
        app._ferdigflater = null;
        app._terrengnokkel = '';
        await app.beregnTomt();
        const s = app.resultat && app.resultat.sum;
        return s ? s.skjaering : null;
      };

      // fasit: det hver tomt koster HELT ALENE er det den koster som den første
      const aAlene = await regn([A()], 'tA');
      const bAlene = await regn([B()], 'tB');
      this.sjekk('begge tomtene har noe å grave i det hele tatt',
        aAlene > 500 && bAlene > 500,
        `A ${(aAlene || 0).toFixed(0)}, B ${(bAlene || 0).toFixed(0)} m³`);
      if (!(aAlene > 500 && bAlene > 500)) return;

      const aFoerst = { a: await regn([A(), B()], 'tA'), b: await regn([A(), B()], 'tB') };
      const bFoerst = { b: await regn([B(), A()], 'tB'), a: await regn([B(), A()], 'tA') };

      /* Den som står først møter rå mark. DETTE ER PRØVENS KJERNE: med den
         gamle sirkelen så A naboen sin også når den var først, og tallet var
         889 m³ for lavt. */
      this.naer('den første i lista møter rå mark, ikke naboen sin',
        aFoerst.a, aAlene, 1);
      this.naer('  og det gjelder uansett hvem som står først',
        bFoerst.b, bAlene, 1);

      // den andre møter den første ferdig, og skal da ha MINDRE igjen å grave
      this.sjekk('den andre møter den første ferdig',
        aFoerst.b < bAlene - 100,
        `${(aFoerst.b || 0).toFixed(0)} mot ${(bAlene || 0).toFixed(0)} m³ alene`);
      this.sjekk('  og motsatt vei',
        bFoerst.a < aAlene - 100,
        `${(bFoerst.a || 0).toFixed(0)} mot ${(aAlene || 0).toFixed(0)} m³ alene`);

      /* To rekkefølger, to svar. Med sirkelen var de to summene NØYAKTIG like,
         fordi ingen av dem var en rekkefølge i det hele tatt. */
      const sumA = aFoerst.a + aFoerst.b, sumB = bFoerst.a + bFoerst.b;
      this.sjekk('rekkefølgen endrer summen – den er et valg man tar',
        Math.abs(sumA - sumB) > 50,
        `${sumA.toFixed(0)} mot ${sumB.toFixed(0)} m³`);

      /* Og ingen kubikk får forsvinne: uansett rekkefølge må summen være minst
         så stor som den dyreste tomta alene. Sirkelen ga 5 805 m³ der den
         billigste riktige rekkefølgen ga 6 445. */
      const dyrast = Math.max(aAlene, bAlene);
      this.sjekk('ingen kubikk forsvinner mellom to anlegg',
        Math.min(sumA, sumB) >= dyrast - 1,
        `minste sum ${Math.min(sumA, sumB).toFixed(0)} mot ${dyrast.toFixed(0)} m³ for den dyreste alene`);
    } catch (e) {
      this.sjekk('rekkefølgeprøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /**
   * REKKEFØLGEN SKAL KUNNE STYRES, OG DEN DELTE MASSEN SKAL SYNES.
   *
   * Regnestykket brukte rekkefølgen allerede, og merknaden lovet at «endrer du
   * rekkefølgen, endrer tallene seg» – men det fantes ingen knapp, og summen
   * sa ikke med ett ord at noe var trukket fra. Med to overlappende tomter blir
   * prosjektsummen mindre enn anleggene hver for seg, og det er riktig: den
   * felles marka graves én gang. Uten en linje som sier det, er fradraget
   * usynlig.
   *
   * Prøven krever begge deler: at pilene faktisk flytter massen fra det ene
   * anlegget til det andre, og at kortet viser tre linjer som går opp.
   */
  /**
   * TO TOMTER MED EN VEG IMELLOM.
   *
   * Det er slik et prosjekt her ser ut: to tomter og en veg som går gjennom
   * eller mellom dem. Prøven bygger nettopp det og krever at kjeden henger
   * sammen – at alle tre regnes, at rekkefølgen gjelder, og at vegen får
   * FRADRAGET SITT VIST.
   *
   * To hull ble funnet da dette ble målt første gang:
   *
   *  · `naboTok` ble bare regnet for TOMTER. En veg som gikk gjennom en ferdig
   *    tomt sto med tomt «delt»-felt på kortet «Hele prosjektet» – selv om den
   *    hadde fått et fradrag. Målt: vegens skjæring falt fra 767 til 253 m³ og
   *    fyllingen steg fra 736 til 802. 515 m³ som ikke sto noe sted.
   *
   *  · Merknaden «Regnet mot terrenget slik Tomt A gjør det ferdig» kom om
   *    hver eneste forgjenger, uansett hvor den lå. Målt med Tomt A 4,75 m fra
   *    vegkanten: vegens tall var IDENTISKE med og uten henne – 767 m³ begge
   *    veier – og forbeholdet sto der likevel.
   */
  async vegMellomToTomter() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      const x0 = 430000, y0 = 6460000;
      Terreng.prototype.z = function (x, y) { return 100 - (y - y0) * 0.10; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (dx, dy) => {
        const q = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      const rute = (xa, xb) => [[xa, 0], [xb, 0], [xb, 60], [xa, 60]].map(([a, b]) => pkt(a, b));
      const lagTomt = (id, navn, xa, xb, kote) => ({ id, type: 'tomt', navn, ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), { punkter: rute(xa, xb), kanter: [],
          nivaa: { modus: 'flat', kote } }) });
      const lagVeg = (x) => ({ id: 'vM', type: 'veg', navn: 'Vegen', tverrfall: [], plasser: [],
        mal: Object.assign({}, StandardMal),
        ip: [Object.assign(pkt(x, -10), { r: 0 }), Object.assign(pkt(x, 70), { r: 0 })],
        vip: [{ s: 0, z: 97, k: 0 }, { s: 80, z: 97, k: 0 }] });

      const regnAlle = async () => {
        for (const a of app.P.anlegg) {
          app.P.aktivt = a.id;
          app._ferdigflater = null;
          app._terrengnokkel = '';
          if (a.type === 'tomt') { app.tomtEndret(); await app.beregnTomt(); }
          else { app.byggLinje(); app.vprofil = new Vertikalprofil(app.P.vip); await app.oppdater(); }
          await this.vent(150);
        }
        app.visProsjektmasser();
        return app.prosjektsum();
      };

      /* Vegen gjennom Tomt A, og Tomt B på den andre siden. */
      app.P.anlegg = [lagTomt('tA', 'Tomt A', 0, 55, 96), lagVeg(50),
        lagTomt('tB', 'Tomt B', 45, 100, 94)];
      app.P.aktivt = 'tA';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      const p = await regnAlle();

      this.sjekk('to tomter og en veg blir alle tre regnet',
        p && p.antall === 3,
        p ? `${p.antall} regnet, ${p.uregnet} uregnet, ${p.gamle} gamle` : 'ingen sum');
      if (!p || p.antall !== 3) return;
      this.sjekk('  og de står i byggerekkefølge med typen sin',
        p.rader[0].navn === 'Tomt A' && p.rader[1].navn === 'Vegen'
        && p.rader[1].type === 'veg' && p.rader[2].navn === 'Tomt B',
        p.rader.map(r => r.nr + ' ' + r.navn).join(', '));

      /* DET SOM MANGLET: vegens eget fradrag. */
      const vegRad = p.rader[1];
      this.sjekk('vegen som går gjennom en ferdig tomt får fradraget sitt vist',
        vegRad.delt > 100,
        `${vegRad.delt.toFixed(0)} m³ delt`);
      this.sjekk('  og begge tomtene er med i den delte massen',
        (p.delt.skjaering + p.delt.fylling) > vegRad.delt,
        `${(p.delt.skjaering + p.delt.fylling).toFixed(0)} m³ i alt mot `
        + `${vegRad.delt.toFixed(0)} for vegen`);

      /* Og fradraget skal svare til noe ekte: vegen regnet ALENE må koste mer. */
      const alle = app.P.anlegg.slice();
      app.P.anlegg = [alle[1]];
      app.P.aktivt = 'vM';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      app.byggLinje();
      app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();
      await this.vent(150);
      const vegAlene = app.resultat.sum.skjaering;
      app.P.anlegg = alle;
      app.klargjorProsjekt(app.P);
      this.sjekk('  og vegen alene koster mer enn vegen etter tomta',
        vegAlene > vegRad.skjaering + 100,
        `${vegAlene.toFixed(0)} alene mot ${vegRad.skjaering.toFixed(0)} som nr. 2`);

      /* EN NABO SOM IKKE RØRER NOE SKAL IKKE GI ET FORBEHOLD.
         Vegen flyttes 400 m unna begge tomtene. Da er tallene de samme som
         alene, og da skal det ikke stå at de er regnet mot noen. */
      app.P.anlegg = [alle[0], lagVeg(400), alle[2]];
      app.P.aktivt = 'vM';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      app.byggLinje();
      app.vprofil = new Vertikalprofil(app.P.vip);
      await app.oppdater();
      await this.vent(150);
      const unna = app.resultat;
      this.naer('en veg 400 m unna koster det samme som alene',
        unna.sum.skjaering, vegAlene, 1);
      this.sjekk('  og da står det ingen merknad om at den er regnet mot naboen',
        !(unna.merknader || []).some(m => m.type === 'naboanlegg'),
        (unna.merknader || []).filter(m => m.type === 'naboanlegg')
          .map(m => m.tekst.slice(0, 60)).join(' | '));
      this.sjekk('  og ingenting er trukket fra',
        !(unna.naboTok && unna.naboTok.noe),
        unna.naboTok ? JSON.stringify(unna.naboTok) : 'null');
    } catch (e) {
      this.sjekk('veg-mellom-tomter-prøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
      app.visProsjektmasser();
    }
  },

  async prosjektmasserOgRekkefolge() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      const x0 = 430000, y0 = 6460000;
      Terreng.prototype.z = function (x, y) { return 100 - (y - y0) * 0.12; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const rute = (xa, xb) => [[xa, 0], [xb, 0], [xb, 30], [xa, 30]].map(([dx, dy]) => {
        const q = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: q.lat, lon: q.lon };
      });
      const lagTomt = (id, navn, xa, xb, kote) => ({ id, type: 'tomt', navn, ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal, { utskifting: false }),
        tomt: Object.assign(Tomt.nyTomt(), { punkter: rute(xa, xb), kanter: [],
          nivaa: { modus: 'flat', kote } }) });
      app.P.anlegg = [lagTomt('pA', 'Tomt A', 0, 40, 97), lagTomt('pB', 'Tomt B', 25, 65, 95)];
      app.P.aktivt = 'pA';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      const regnAlle = async () => {
        for (const a of app.P.anlegg) {
          app.P.aktivt = a.id;
          app._ferdigflater = null;
          await app.beregnTomt();
          await this.vent(120);
        }
        app.visProsjektmasser();
        return app.prosjektsum();
      };

      const p1 = await regnAlle();
      this.sjekk('begge anleggene er med i prosjektsummen', p1 && p1.antall === 2,
        p1 ? `${p1.antall} regnet, ${p1.uregnet} uregnet, ${p1.gamle} gamle` : 'ingen sum');
      if (!p1 || p1.antall !== 2) return;

      this.sjekk('radene står i byggerekkefølge, med nummer',
        p1.rader.length === 2 && p1.rader[0].nr === 1 && p1.rader[1].nr === 2
        && p1.rader[0].navn === 'Tomt A',
        p1.rader.map(r => r.nr + ' ' + r.navn).join(', '));

      /* Den FØRSTE møter rå mark og deler ingenting. Den andre møter den
         første ferdig, og der ligger fradraget. */
      this.sjekk('den første deler ingenting – den graver i rå mark',
        !(p1.rader[0].delt > 0.5), p1.rader[0].delt + ' m³');
      this.sjekk('  og den andre har et fradrag å vise for seg',
        p1.rader[1].delt > 50, p1.rader[1].delt.toFixed(0) + ' m³');

      /* DE TRE LINJENE MÅ GÅ OPP – MOT HVERANDRE, IKKE MOT SEG SELV.
         Her sto en identitet og ikke en prøve: `hvert` ble bygget som
         skjæring + fylling + deltSum, og påstanden regnet så `hvert - deltSum`
         mot skjæring + fylling. Det er A + D − D = A, og det holder for enhver
         D – også D = 0. Verre: den så aldri på kortet i det hele tatt, så
         `visProsjektmasser` kunne skrevet tre vilkårlige tall på de tre
         linjene uten at noe her merket det. Nå prøves de tre tingene som
         faktisk kan være gale:
           · fradragslinja er summen av fradragene i radene over den
           · bunnlinja er summen av de samme radene
           · DE TRE TALLENE PÅ KORTET går opp mot hverandre, og er de samme
             tallene som `prosjektsum()` kom fram til
         Oppsettet er to tomter med 15 × 30 m felles felt, kote 97 og 95; den
         andre slipper noen hundre kubikk, så en linje som skriver feil tall
         bommer med hundrevis – langt utenfor slingringen. Kortet runder til
         hele kubikk, så tre avrundinger kan bære 1,5 m³; 2 gir litt luft. */
      const deltSum = (p1.delt.skjaering || 0) + (p1.delt.fylling || 0);
      const hvert = p1.skjaering + p1.fylling + deltSum;
      const radDelt = p1.rader.reduce((s, r) => s + (r.delt || 0), 0);
      const radSum = p1.rader.reduce((s, r) =>
        s + (r.skjaering || 0) + (r.fylling || 0), 0);
      this.sjekk('fradraget er et virkelig tall, ikke null', deltSum > 50,
        deltSum.toFixed(1) + ' m³');
      this.naer('fradragslinja er fradragene i radene over den',
        deltSum, radDelt, 0.5);
      this.naer('prosjektsummen er nøyaktig de radene som står over den',
        p1.skjaering + p1.fylling, radSum, 0.5);

      /* TALLENE LESES FRA KORTET. De to kortpåstandene lenger nede ser bare på
         overskriftene – «Hele prosjektet», «Delt mark», «bygger først» – og de
         står like grønne om tallene ved siden av er tatt ut av lufta. Skriver
         `visProsjektmasser` noe annet enn regnestykket på en av de tre
         linjene, er det her det melder seg. */
      const kubikk = el => {
        const v = el.querySelector('.verdi');
        return parseFloat(String(v ? v.textContent : '')
          .replace(/[^0-9,.\-−]/g, '').replace('−', '-').replace(',', '.'));
      };
      const sumrader = [...document.querySelectorAll('#prosjektmasser .sumrad')];
      const finnLinje = navn =>
        sumrader.find(d => (d.textContent || '').indexOf(navn) >= 0);
      const lHvert = finnLinje('Hvert anlegg for seg');
      const lDelt = finnLinje('Delt mark');
      const lBygges = finnLinje('Prosjektet slik det bygges');
      this.sjekk('kortet har alle de tre linjene', !!(lHvert && lDelt && lBygges),
        sumrader.map(d => d.textContent).join(' | ') || 'ingen sumrader');
      if (lHvert && lDelt && lBygges) {
        const vHvert = kubikk(lHvert);
        const vDelt = Math.abs(kubikk(lDelt));
        const vBygges = kubikk(lBygges);
        this.naer('  øverste linje er hvert anlegg gravd fra rå mark',
          vHvert, hvert, 1);
        this.naer('  fradragslinja er den delte marka', vDelt, deltSum, 1);
        this.naer('  nederste linje er prosjektet slik det bygges',
          vBygges, p1.skjaering + p1.fylling, 1);
        this.naer('hvert anlegg for seg minus delt mark er prosjektet',
          vHvert - vDelt, vBygges, 2);
        this.sjekk('  og fradraget gjør en forskjell – linjene er ikke like',
          vHvert - vBygges > 50,
          `${vHvert} øverst mot ${vBygges} nederst, m³`);
      }

      const kort = document.getElementById('prosjektmasser');
      const tekst = kort ? (kort.innerText || '') : '';
      this.sjekk('kortet «Hele prosjektet» står på Masser-fanen',
        /Hele prosjektet/i.test(tekst), tekst.slice(0, 60));
      this.sjekk('  og sier at massen er tatt av den som bygger først',
        /Delt mark/i.test(tekst) && /bygger først/i.test(tekst), tekst.slice(0, 200));

      /* PILENE MÅ FLYTTE MASSEN, IKKE BARE RADENE. Dette er kjernen: bytter
         man rekkefølge, skal fradraget havne på det andre anlegget. */
      const deltFoer = p1.rader[1].delt;
      app.flyttAnlegg('pB', -1);
      /* TALLENE MÅ KASTES I DET REKKEFØLGEN ENDRES – ikke først når noe
         tilfeldigvis regnes om igjen.

         Dette måtte skjerpes: den første utgaven av prøven regnet alle anlegg
         på nytt rett etter flyttingen, og da gikk den like fint med en
         `flyttAnlegg` som bare byttet om to rader og lot de gamle tallene stå.
         Den kunne altså ikke feile for det den fantes for. Nå leses summen FØR
         noe regnes om: minst ett anlegg må da være merket som regnet under
         andre forutsetninger, ellers står lista med en ny rekkefølge over tall
         fra den gamle – og de ser like ferdige ut. */
      const mellom = app.prosjektsum();
      this.sjekk('  og tallene merkes som utdaterte med én gang',
        mellom && (mellom.gamle > 0 || mellom.uregnet > 0),
        mellom ? `${mellom.antall} regnet, ${mellom.gamle} gamle, ${mellom.uregnet} uregnet`
          : 'ingen sum');
      await this.vent(120);
      const p2 = await regnAlle();
      this.sjekk('pilen flytter anlegget i byggerekkefølgen',
        p2 && p2.rader[0].navn === 'Tomt B' && p2.rader[0].nr === 1,
        p2 ? p2.rader.map(r => r.nr + ' ' + r.navn).join(', ') : 'ingen sum');
      if (!p2 || p2.antall !== 2) return;
      this.sjekk('  og fradraget flytter seg med den',
        !(p2.rader[0].delt > 0.5) && p2.rader[1].delt > 50,
        `${p2.rader[0].navn} ${p2.rader[0].delt.toFixed(0)}, `
        + `${p2.rader[1].navn} ${p2.rader[1].delt.toFixed(0)} m³`);
      const deltEtter = p2.rader[1].delt;
      this.sjekk('  og det er et ANNET tall – rekkefølgen er et valg',
        Math.abs(deltEtter - deltFoer) > 20,
        `${deltFoer.toFixed(0)} mot ${deltEtter.toFixed(0)} m³`);

      /* Med ett anlegg skal kortet være borte. En overskrift over en tom tabell
         er verre enn ingen overskrift. */
      app.P.anlegg = [app.P.anlegg[0]];
      app.P.aktivt = app.P.anlegg[0].id;
      app.klargjorProsjekt(app.P);
      app.visProsjektmasser();
      this.sjekk('med ett anlegg er kortet borte',
        !document.getElementById('prosjektmasser').innerHTML.trim());
    } catch (e) {
      this.sjekk('prosjektmasseprøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
      app.visProsjektmasser();
    }
  },

  /**
   * «NÅR VI HAR 2 TOMTER MÅ D SYNES BEDRE.»
   *
   * I 3D ble bare NABOENE merket med navn. Med to tomter i bildet sto det
   * altså ett navn på skjermen, og det navnet pekte på det man IKKE holdt på
   * med – mens anleggsvelgeren samtidig sa «Tomt 2». For å lese bildet måtte
   * man kunne regelen «lappen er ikke min».
   *
   * Prøven bruker et stub-kamera. Den prøver AVGJØRELSEN – blir lappen tegnet,
   * og hva står det på den – ikke projeksjonsmatematikken, som er den samme
   * som naboenes lapper og dekket av dem.
   */
  async anleggsmerking() {
    const T = (typeof Tegner3d !== 'undefined') ? Tegner3d : null;
    this.sjekk('3D-tegneren finnes', !!T && typeof T._merkMitt === 'function');
    if (!T || typeof T._merkMitt !== 'function') return;
    const foer = App.P.anlegg.slice();
    const foerRb = T._sisteRb, foerRh = T._sisteRh;
    try {
      const lerret = document.createElement('canvas');
      lerret.width = 800; lerret.height = 600;
      const k = lerret.getContext('2d');
      const fanga = [];
      const gt = k.fillText.bind(k);
      k.fillText = function (t, x, y) { fanga.push(String(t)); return gt(t, x, y); };
      const kam = { naer: 0.001, punkt: () => ({ px: 400, py: 300, w: 10 }) };
      const g = { midtX: 0, midtY: 0, hoy: 100 };
      T._sisteRb = 800; T._sisteRh = 600;

      /* Med ETT anlegg er lappen bare støy midt i bildet. */
      T._merkMitt(k, g, kam, 800, 600);
      this.sjekk('med ett anlegg står det ingen lapp i veien', fanga.length === 0,
        fanga.join(', '));

      App.P.anlegg = foer.slice();
      App.P.anlegg.push({ id: '__merke2', type: 'tomt', navn: 'Nedre tomt',
        ip: [], vip: [], tverrfall: [], plasser: [], mal: {}, tomt: { punkter: [] } });
      fanga.length = 0;
      T._merkMitt(k, g, kam, 800, 600);
      const mitt = App.anlegg();
      this.sjekk('med to anlegg får det man arbeider med sin egen lapp',
        fanga.length === 1, fanga.join(', ') || 'ingen lapp');
      this.sjekk('  og den bærer navnet på anlegget man står i',
        fanga.some(t => t.indexOf(mitt.navn || mitt.type) >= 0),
        `«${fanga.join(', ')}» mot «${mitt.navn || mitt.type}»`);
      this.sjekk('  og samme merke som anleggsvelgeren bruker',
        fanga.some(t => t.indexOf(App.anleggsmerke(mitt)) === 0),
        App.anleggsmerke(mitt) + ' — ' + fanga.join(', '));
    } catch (e) {
      this.sjekk('anleggsmerkingen kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      App.P.anlegg = foer;
      T._sisteRb = foerRb; T._sisteRh = foerRh;
    }
  },

  async flereAnlegg() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    /* SLETTING SPØR FØRST, og spørsmålet er en dialog som venter på et klikk.
       I en prøve kommer det klikket aldri, og hele suiten ble stående. Her
       svares det ja med én gang; at dialogen finnes og virker er en annen sak,
       og den er prøvd der dialogen selv prøves. */
    const gammelBekreft = App.bekreft;
    App.bekreft = () => Promise.resolve(true);
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_flere';
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320, dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 100 + (x - s0.x) * 0.05; };
      App._terrengnokkel = null;

      /* Ett veganlegg, som prosjektet starter med. */
      App.P.ip = [{ lat: lat0, lon: lon0, r: 0 }, { lat: lat0 + dLat(300), lon: lon0 + dLon(90), r: 0 }];
      App.byggLinje();
      await App.beregn();
      await this.vent(150);
      this.sjekk('prosjektet starter med ett anlegg', App.P.anlegg.length === 1,
        App.P.anlegg.length + '');

      /* HVERT ANLEGG MÅ KUNNE NÅS. */
      App.leggTilAnlegg('tomt');
      await this.vent(200);
      App.P.tomt.punkter = [[0, 500], [50, 500], [50, 560], [0, 560]]
        .map(([x, y]) => ({ lat: lat0 + dLat(y), lon: lon0 + dLon(x) }));
      /* Tomta må ha en ferdig kote, ellers finnes den ikke som modell – og da
         prøver samleeksporten under noe helt annet enn den skal. */
      App.P.tomt.nivaa = { modus: 'flat', kote: 101, fall: 0, fallretning: 0, punkt: null };
      App.tomtEndret();
      await App.beregnTomt();
      await this.vent(200);
      App.leggTilAnlegg('veg');
      await this.vent(200);
      // veg nummer to må ha geometri, ellers har den ingenting å tegne som bakgrunn
      App.P.ip = [{ lat: lat0 + dLat(60), lon: lon0 + dLon(220), r: 0 },
        { lat: lat0 + dLat(320), lon: lon0 + dLon(300), r: 0 }];
      App.byggLinje();
      this.sjekk('flere anlegg kan legges til', App.P.anlegg.length === 3,
        App.P.anlegg.map(a => a.type).join(','));

      const knapp = document.getElementById('anleggsknapp');
      const panel = document.getElementById('anleggspanel');
      this.sjekk('det finnes en knapp som viser hvilket anlegg man er i', !!knapp);
      this.sjekk('og et panel med anleggene i', !!panel);
      if (knapp && panel) {
        this.sjekk('knappen navngir det aktive anlegget',
          knapp.textContent.indexOf(App.anlegg().navn) >= 0, knapp.textContent.trim());
        const rader = panel.querySelectorAll('[data-bytt]');
        this.sjekk('hvert anlegg har sin egen rad – ingen er uten vei inn',
          rader.length === App.P.anlegg.length, rader.length + ' rader mot ' + App.P.anlegg.length + ' anlegg');
        /* Det som var umulig før: å komme til anlegg nummer to av samme type. */
        const vegene = App.P.anlegg.filter(a => a.type === 'veg');
        this.sjekk('  og det finnes to veger å skille mellom', vegene.length === 2);
        if (vegene.length === 2) {
          App.byttAnlegg(vegene[1].id);
          await this.vent(250);
          this.sjekk('man kommer til veg NUMMER TO – det gikk ikke før',
            App.P.aktivt === vegene[1].id, App.anlegg().navn);
        }
      }

      /* NAVN: «Tomt 2» og «Tomt 3» er to like ansikter. */
      const tomta = App.P.anlegg.find(a => a.type === 'tomt');
      App.merk('prøve');
      tomta.navn = 'Lagerplass';
      App.visAnleggsvelger();
      this.sjekk('anlegg kan hete noe annet enn typen sin',
        panel && panel.textContent.indexOf('Lagerplass') >= 0);

      /* DE ANDRE SKAL VÆRE Å SE – det er hele grunnen til at de er samlet. */
      App.byttAnlegg(App.P.anlegg[0].id);
      await this.vent(400);
      let former = 0, merker = 0;
      if (Kart.lag.andre) Kart.lag.andre.eachLayer(l => {
        if (l instanceof L.Path) former++; else merker++;
      });
      this.sjekk('de andre anleggene tegnes på kartet', former >= 2,
        former + ' former, ' + merker + ' navnemerker');
      this.sjekk('  og de bærer navnet sitt', merker >= 2, merker + '');

      /* OG DE SKAL IKKE STJELE KLIKKENE.
         Bakgrunnen lå i vanlig overlayPane og ble lagt sist i SVG-en på nytt
         ved hver opptegning. Da lå en dempet bakgrunnstomt ØVERST: et klikk på
         den aktive senterlinja traff tomteflaten, og «sett inn knekkpunkt» var
         dødt overalt der bakgrunnen dekket. */
      const rute = Kart.kart.getPane('andreAnlegg');
      this.sjekk('bakgrunnen har sin egen rute i kartet', !!rute);
      if (rute) {
        const bak = parseInt(rute.style.zIndex, 10);
        const over = parseInt(getComputedStyle(Kart.kart.getPane('overlayPane')).zIndex, 10) || 400;
        this.sjekk('  og den ligger UNDER det man arbeider med', bak < over,
          'bakgrunn ' + bak + ' mot arbeid ' + over);
      }

      /* TALLENE I TOPPLINJA ER HELE JOBBEN. */
      const sum = App.prosjektsum();
      this.sjekk('prosjektsummen finnes', !!sum);
      if (sum) {
        let egne = 0;
        for (const a of App.P.anlegg) if (a._sum) egne += a._sum.skjaering || 0;
        this.naer('summen er anleggene lagt sammen, ikke ett av dem',
          sum.skjaering, egne, Math.max(1, egne * 0.001));
        this.sjekk('  og den sier hvor mange som er regnet',
          sum.antall + sum.uregnet + sum.gamle === App.P.anlegg.length,
          sum.antall + ' regnet, ' + sum.uregnet + ' uregnet, ' + sum.gamle + ' gamle');

        /* SUMMEN MÅ DEKKE NØYAKTIG DE RADENE SOM STÅR OVER DEN.
           Rapporten skriver en rad per anlegg som lot seg regne, og en linje
           for hvert som ikke gjorde det. Sumraden ble likevel hentet uten
           filter, altså over ALT som har et lagret `_sum` – også de som
           nettopp ble meldt som ikke regnet, for tallene deres er ferdig
           regnet og lagret før vaktene slår inn. Målt: en veg med 2 000 m³
           fylling og en ubyggelig tomt med 61 740 ga «Sum · 1 anlegg» og
           63 740 m³, pluss en innkjøringspost på 61 740 m³ som ikke fantes i
           noen rad. Etiketten og tallet kunne ikke stemme samtidig, og tallet
           står på forsiden av PDF-en. */
        const medSum = App.P.anlegg.filter(a => a._sum);
        if (medSum.length > 1) {
          const ett = App.prosjektsum([medSum[0].id]);
          this.sjekk('  prosjektsummen kan begrenses til bestemte anlegg',
            !!ett && ett.antall === 1,
            ett ? ett.antall + ' anlegg i summen' : 'ingen sum');
          this.naer('    og da er tallet nøyaktig det ene anlegget',
            ett.skjaering, medSum[0]._sum.skjaering || 0,
            Math.max(1, (medSum[0]._sum.skjaering || 0) * 0.001));
          /* Og summen av delene må være summen av helheten – ellers er
             filteret i seg selv en ny feilkilde. */
          let deler = 0;
          for (const a of medSum) {
            const s2 = App.prosjektsum([a.id]);
            deler += s2 ? s2.skjaering : 0;
          }
          const alle = App.prosjektsum(medSum.map(a => a.id));
          this.naer('    og delene lagt sammen er det samme som alle på én gang',
            deler, alle.skjaering, Math.max(1, alle.skjaering * 0.001));
        }
      }

      /* TVERRFALLET HØRER TIL VEGEN, IKKE TIL PROSJEKTET.
         Lista er nøklet på stasjon. Lå den på prosjektet, delte to veger den,
         og et tverrfall i profil 120 på den ene slo inn i profil 120 på den
         andre – et helt annet sted i terrenget. */
      const v1 = App.P.anlegg.filter(a => a.type === 'veg')[0];
      const v2 = App.P.anlegg.filter(a => a.type === 'veg')[1];
      App.byttAnlegg(v1.id);
      await this.vent(200);
      App.P.tverrfall = [{ s: 120, venstre: 0.05, hoyre: 0.05 }];
      App.byttAnlegg(v2.id);
      await this.vent(200);
      this.sjekk('tverrfall lagt inn på én veg gjelder ikke den andre',
        (App.P.tverrfall || []).length === 0, (App.P.tverrfall || []).length + ' oppføringer');
      App.byttAnlegg(v1.id);
      await this.vent(200);
      this.sjekk('  men står der man la det', (App.P.tverrfall || []).length === 1);

      /* ================================================================
         EN VEGBEREGNING TILHØRER VEGEN DEN BLE STARTET FOR.

         «Rett opp» og optimaliseringen er lange, asynkrone rutiner som kaller
         `beregn()` flere ganger med `await pause()` imellom. Byttet man anlegg
         i et av de mellomrommene, kom neste `beregn()` likevel – med den gamle
         vegens linje – og `huskAnleggstall()` skrev tallene på anlegget som var
         aktivt da. Målt før rettingen: en tomt på 1 013 m² med 923 m³ skjæring
         sto etterpå med 12 626 m³, hentet fra vegen. Tallet gikk rett inn i
         prosjektsummen, rapporten og PDF-en.

         Prøven gjør nøyaktig det: regner vegen ferdig, bytter til tomta, og
         kaller `beregn()` én gang til slik den forsinkede rutinen ville gjort.
         ================================================================ */
      {
        const veg1 = App.P.anlegg.find(x => x.type === 'veg');
        const tomt1 = App.P.anlegg.find(x => x.type === 'tomt');
        App.byttAnlegg(veg1.id);
        await this.vent(300);

        /* Vakten i `beregn()`: en vegberegning som kommer for sent skal ikke
           skrive tallene sine noe sted. */
        const vegTall = App.resultat && App.resultat.sum ? App.resultat.sum.skjaering : null;
        const vegLinje = App.linje, vegProfil = App.vprofil;
        App.byttAnlegg(tomt1.id);
        await this.vent(400);
        const sumFoer = tomt1._sum ? tomt1._sum.skjaering : null;
        /* Etternøleren hadde både linja, profilen og høydene til vegen med seg –
           det er nettopp derfor den kom seg forbi vaktene i første linje. */
        App.linje = vegLinje; App.vprofil = vegProfil;
        const tomtVip = tomt1.vip;
        tomt1.vip = veg1.vip.slice();
        App.beregn();
        tomt1.vip = tomtVip;
        const sumEtter = tomt1._sum ? tomt1._sum.skjaering : null;
        this.sjekk('en vegberegning som blir ferdig etter et anleggsbytte '
          + 'skriver ikke tallene sine på tomta',
        sumEtter === sumFoer, 'før ' + sumFoer + ', etter ' + sumEtter
          + ' (vegen har ' + (vegTall == null ? '–' : Math.round(vegTall)) + ')');

        /* Vakten i `_jobbpause()`: en lang rutine skal slutte å skrive i det
           hele tatt. `P.vip` er en aksessor til det AKTIVE anlegget, så
           «rett opp» skrev vegens høydeprofil rett inn i tomta – og den ble
           lagret i prosjektfila. Målt før rettingen: 0 punkt ble til 21. */
        App.byttAnlegg(veg1.id);
        await this.vent(300);
        const nyTomt = App.nyttAnlegg('tomt', '__vipprove');
        App.P.anlegg.push(nyTomt);
        const jobb = App.rettOpp();          // med vilje ikke ventet på
        await this.vent(30);
        App.byttAnlegg(nyTomt.id);
        await jobb;
        await this.vent(300);
        this.sjekk('«rett opp» skriver ikke vegens høyder inn i tomta '
          + 'man byttet til underveis',
        nyTomt.vip.length === 0, nyTomt.vip.length + ' punkt havnet der');
        App.P.anlegg.splice(App.P.anlegg.indexOf(nyTomt), 1);
        App.byttAnlegg(veg1.id);
        await this.vent(250);
      }

      /* ================================================================
         ALLE ANLEGGENE I SAMME 3D-BILDE

         Bryteren tegner naboanleggene som ferdige flater, bygd av lagret data
         alene. Det som må stemme er ikke at det kommer noe blått på skjermen,
         men at scenen er RIKTIG: at kameraet dekker det som er lagt til, at
         museoppslaget ikke svarer med tall fra et anlegg som ikke er regnet,
         at et anlegg som ikke kan tegnes blir sagt fra om, og at ingenting av
         dette lekker inn i en rapport som går til kunden.
         ================================================================ */
      {
        const veg1 = App.P.anlegg.filter(x => x.type === 'veg')[0];
        const tomt1 = App.P.anlegg.find(x => x.type === 'tomt');
        App.byttAnlegg(veg1.id);
        await this.vent(300);
        const foerOmfang = Veg3d.lag.andre;
        /* AKTIV-FLAGGET MÅ LEGGES TILBAKE.
           Første utgave satte `Veg3d.aktiv = true` for å få tegne, og glemte
           det. Etterpå trodde programmet at 3D-bildet sto framme mens panelet
           viste snittet – «Alle anlegg»-knappen ble stående i verktøylinja i
           tillegg til alle snittverktøyene, og panelhode-prøven lenger ned
           meldte 69 px og 35 % av panelet. Feilen var i prøven, ikke i
           programmet, og det er den slags som er vanskeligst å lete etter. */
        const foerVegAktiv = Veg3d.aktiv, foerTomtAktiv = Tomt3d.aktiv;
        Veg3d.aktiv = true;
        try {
          /* NAVNET STO EN GANG «av som forvalg – ingen naboanlegg i scenen».
             Det er ikke forvalget lenger: med mer enn ett anlegg slår
             programmet laget på selv (Tegner3d._autoAndre). Prøven måler
             fortsatt noe den skal – at brukerens AV virkelig tømmer scenen –
             men den kan ikke lenger hete det den het. En grønn prøve som
             dokumenterer det motsatte av hva programmet gjør, er verre enn
             en rød. Forvalget selv er prøvd i `automatiskeNaboer`. */
          Tegner3d.settVisAndre(false);
          const av = Veg3d._bakgrunnsgitre();
          this.sjekk('3D: slår man «alle anlegg» av, er scenen tom for naboer',
            av.length === 0, av.length + ' gitre');

          Tegner3d.settVisAndre(true);
          this.sjekk('  bryteren slår inn i BEGGE visningene, ikke bare den man står i',
            Veg3d.lag.andre === true && Tomt3d.lag.andre === true,
            'veg ' + Veg3d.lag.andre + ', tomt ' + Tomt3d.lag.andre);

          /* BRYTEREN MÅ VÆRE TIL Å FINNE.
             Den lå først blant lagbryterne bak «Vis ▾», og en funksjon man
             ikke vet finnes er like nyttig som en som ikke finnes – det var
             nøyaktig tilbakemeldingen: «kan fortsatt ikke se alle de
             forskjellige tomtene og vegene». Nå står den i verktøylinja, og
             bare når det finnes andre anlegg å vise. */
          {
            const kn = document.getElementById('v3_andre');
            this.sjekk('  «Alle anlegg» står i verktøylinja, ikke i en lukket meny',
              !!kn && !kn.closest('.menypanel'),
              kn ? (kn.closest('.menypanel') ? 'ligger i menypanelet' : 'i verktøylinja') : 'finnes ikke');
            if (kn) {
              Tegner3d.visAndreknapp();
              this.sjekk('    og den er framme når prosjektet har flere anlegg',
                !kn.classList.contains('skjult'), kn.className);
              /* Med ett anlegg finnes det ingen andre å vise, og en knapp som
                 ikke kan gjøre noe er verre enn ingen knapp. */
              const alle = App.P.anlegg;
              App.P.anlegg = [alle[0]];
              Tegner3d.visAndreknapp();
              this.sjekk('    og borte med bare ett anlegg', kn.classList.contains('skjult'),
                kn.className);
              App.P.anlegg = alle;
              /* OG BORTE I SNITTMODUS.
                 Sto den framme der òg, kom den i tillegg til alle
                 snittverktøyene og brøt verktøylinja til to rader – målt gikk
                 panelhodet fra 39 til 69 px og tok 35 % av panelet. Samme
                 regel som resten av 3D-verktøya følger. */
              const foerAktiv = Veg3d.aktiv;
              Veg3d.aktiv = false;
              Tegner3d.visAndreknapp();
              this.sjekk('    og borte når 3D-bildet ikke vises',
                kn.classList.contains('skjult'), kn.className);
              Veg3d.aktiv = foerAktiv;
              Tegner3d.visAndreknapp();
            }
          }

          const paa = Veg3d._bakgrunnsgitre();
          const andre = App.P.anlegg.filter(a => a.id !== App.P.aktivt);
          this.sjekk('  hvert av de andre anleggene er enten tegnet eller meldt utelatt',
            paa.length + (paa.utelatt || []).length === andre.length,
            paa.length + ' tegnet + ' + (paa.utelatt || []).length + ' meldt mot '
            + andre.length + ' andre anlegg');
          this.sjekk('  det aktive anlegget er ALDRI med i bakgrunnen',
            !paa.some(g => g.id === App.P.aktivt));

          /* AVSTANDEN MÅ DEKKE HELE SCENEN.
             `w = dist + dk`, og for et punkt D meter foran dreiepunktet er
             `dk ≈ -D`. Er D større enn `dist`, blir w negativ og punktet
             klippet bort. Med `dist` regnet av det AKTIVE gitteret alene
             forsvinner et naboanlegg som ligger lenger unna enn naboen er
             stor – og det forsvinner stille. */

          /* ET ANLEGG SOM IKKE KAN TEGNES SKAL DET SIES FRA OM.
             De to vanligste tilstandene til et halvferdig anlegg er nettopp
             de to som ikke lar seg tegne. */
          const nyVeg = App.nyttAnlegg('veg', '__uten_profil');
          nyVeg.ip = [{ lat: lat0 + dLat(700), lon: lon0 + dLon(10), r: 0 },
            { lat: lat0 + dLat(760), lon: lon0 + dLon(40), r: 0 }];
          App.P.anlegg.push(nyVeg);
          Veg3d._andreNokkel = null;
          const medUferdig = Veg3d._bakgrunnsgitre();
          this.sjekk('  en veg uten høydeprofil forsvinner ikke stille',
            (medUferdig.utelatt || []).some(s => s.indexOf('__uten_profil') === 0),
            JSON.stringify(medUferdig.utelatt || []));
          this.sjekk('    og de andre tegnes fortsatt',
            medUferdig.length === paa.length, medUferdig.length + ' mot ' + paa.length);
          App.P.anlegg.splice(App.P.anlegg.indexOf(nyVeg), 1);

          /* ER OMRISSET YTTERGRENSA, ER DET TEGNEDE POLYGONET IKKE TOMTA.
             Den ferdige flaten ligger innenfor, rykket inn med hele
             skråningsbredden – og innrykket krever terreng som ikke er lastet
             for et anlegg man ikke arbeider med. Å fylle ytterkanten på ferdig
             kote ville tegnet en plattform som er for stor. */
          if (tomt1 && tomt1.tomt) {
            const foerO = tomt1.tomt.omrissBetyr;
            tomt1.tomt.omrissBetyr = 'yttergrense';
            Veg3d._andreNokkel = null;
            const yg = Veg3d._bakgrunnsgitre();
            this.sjekk('  en yttergrense-tomt tegnes ikke som om omrisset var flaten',
              !yg.some(g => g.id === tomt1.id)
              && (yg.utelatt || []).some(s => s.indexOf('yttergrense') > 0),
              JSON.stringify(yg.utelatt || []));
            tomt1.tomt.omrissBetyr = foerO;
            Veg3d._andreNokkel = null;
          }

          /* INNRAMMINGEN MÅ ALDRI KOLLAPSE.
             Et punkt bak øyet gir `px = cx + F·rx/w` i milliardklassen med
             snudd fortegn. Ett slikt punkt forgifter randboksen, `skala` går
             mot null, og modellen blir en prikk – låst av `_skalaSatt`. */
          const gg = Veg3d._gitter(1);
          if (gg) {
            const t = Veg3d._tilpassSkala(800, 600, gg, Veg3d._bakgrunnsgitre());
            this.sjekk('  innrammingen gir en brukbar skala med naboanlegg i scenen',
              Number.isFinite(t.skala) && t.skala > 1e-4 && t.skala < 1e6,
              'skala ' + t.skala);
            this.sjekk('    og en forskyvning som er et tall',
              Number.isFinite(t.panX) && Number.isFinite(t.panY),
              t.panX + ', ' + t.panY);
          }

          /* «ALLE ANLEGG» ER EN SKJERMBRYTER OG SKAL ALDRI FØLGE MED I RAPPORTEN.
             Naboanleggene tegnes som ferdige flater UTEN skråninger og UTEN
             masser – de svarer på hvor ting ligger, ikke på hva de koster. I en
             rapport som går til kunden ville de stått i samme bilde som
             beregnede masser, uten noe som skiller dem: en flate som ser regnet
             ut og ikke er det.

             PRØVEN MÅ STÅ HER, IKKE I TOMTEGRUPPA. Første utgave lå der, og der
             finnes det bare ETT anlegg – `_bakgrunnsgitre` gir da tom liste
             uansett, og prøven passerte med vakten fjernet. En prøve som ikke
             kan feile er ikke en prøve. */
          if (tomt1 && tomt1.tomt && Number.isFinite(tomt1.tomt.nivaa.kote)) {
            App.byttAnlegg(tomt1.id);
            await this.vent(400);
            await App.beregnTomt();
            await this.vent(200);
            Tomt3d.aktiv = true;
            Tegner3d.settVisAndre(true);
            const bakgrunn = Tomt3d._bakgrunnsgitre();
            const blaa = async url => {
              if (!url) return null;
              const im = new Image();
              await new Promise(ok => { im.onload = ok; im.onerror = ok; im.src = url; });
              if (!im.width) return null;
              const c2 = document.createElement('canvas');
              c2.width = im.width; c2.height = im.height;
              const k2 = c2.getContext('2d');
              k2.drawImage(im, 0, 0);
              const d2 = k2.getImageData(0, 0, c2.width, c2.height).data;
              let b2 = 0, n2 = 0;
              for (let i = 0; i < d2.length; i += 4 * 5) {
                n2++;
                const r = d2[i], g2 = d2[i + 1], bb = d2[i + 2];
                if (bb > r + 18 && bb > g2 + 8 && bb > 60) b2++;
              }
              return b2 / n2;
            };
            this.sjekk('  det FINNES naboanlegg å lekke – ellers prøver den ingenting',
              bakgrunn.length > 0, bakgrunn.length + ' gitre');

            /* KAMERAAVSTANDEN MÅ DEKKE HELE SCENEN — prøvd HERFRA.
               `w = dist + dk`, og `dist` er 1,6 ganger scenens diagonal. Er den
               regnet av det AKTIVE anlegget alene, er den for kort så snart
               naboen er større enn en selv: en liten tomt med en lang veg ved
               siden av er nettopp det tilfellet, og det er det vanligste.
               Nodene bak nærplanet klippes bort, og vegen forsvinner stille.

               Prøven må stå her og ikke i vegen: fra vegen er tomtene små og
               nære, og da holder den korte avstanden også med feilen inne.
               Første utgave sto der, og passerte med vakten fjernet. */
            /* BETINGELSEN MÅ KONSTRUERES, ELLERS PRØVER DEN INGENTING.
               Prøvescenen har naboene tett på, og da holder den korte
               avstanden også med feilen inne – prøven passerte i to omganger
               med vakten fjernet. Her legges det derfor inn en tomt langt
               unna, slik en snuplass i den andre enden av en skogsbilveg
               ville ligget. Under er det målt at scenen faktisk KREVER den
               lange avstanden, før det måles at kameraet gir den. */
            const fjern = App.nyttAnlegg('tomt', '__langt_unna');
            fjern.tomt.punkter = [[900, 900], [960, 900], [960, 960], [900, 960]]
              .map(([x, y]) => ({ lat: lat0 + dLat(y), lon: lon0 + dLon(x) }));
            fjern.tomt.nivaa = { modus: 'flat', kote: 145, fall: 0, fallretning: 0, punkt: null };
            App.P.anlegg.push(fjern);
            Tomt3d._andreNokkel = null;
            const medFjern = Tomt3d._bakgrunnsgitre();
            const gT = Tomt3d._gitter(1);
            if (gT && medFjern.length) {
              const kort = Math.max(60, (gT.diagonal || 0) * 1.6);
              let lengst = 0;
              for (const bg of medFjern) {
                for (let kk = 0; kk < bg.nb * bg.nh; kk++) {
                  if (!bg.finnes[kk]) continue;
                  lengst = Math.max(lengst,
                    Math.hypot(bg.wx[kk] - gT.midtX, bg.wy[kk] - gT.midtY));
                }
              }
              this.sjekk('  scenen krever virkelig en lengre kameraavstand enn '
                + 'anlegget selv – ellers måler prøven under ingenting',
              lengst > kort, 'fjerneste node ' + Math.round(lengst)
                + ' m unna, egen avstand ville vært ' + Math.round(kort) + ' m');

              /* DREININGEN MÅ PRØVES RUNDT.
                 `dk = -(ry·cos p + z·sin p)`, og `ry` skifter fortegn med
                 blikkretningen: et naboanlegg som ligger BAK dreiepunktet får
                 w større enn avstanden, mens det samme anlegget foran får w
                 mindre. Med bare én yaw traff prøven den snille siden og
                 passerte i to omganger med feilen inne. Invarianten gjelder
                 uansett hvor man har dreid seg, og da må den prøves slik. */
              Tomt3d._sceneDiagonal = Tomt3d._scenediagonal(gT, medFjern);
              const foerYaw = Tomt3d.yaw, foerPitch = Tomt3d.pitch;
              let bak = 0, alle = 0, verst = Infinity, verstYaw = null;
              for (const yaw of [0, 45, 90, 135, 180, 225, 270, 315]) {
                Tomt3d.yaw = yaw;
                const kam = Tomt3d._kamera(900, 700, gT, 1, 0, 0);
                const naerT = kam.naer || 1e-6;
                for (const bg of medFjern) {
                  for (let kk = 0; kk < bg.nb * bg.nh; kk++) {
                    if (!bg.finnes[kk]) continue;
                    alle++;
                    const hz = Tomt3d._bakgrunnHoyde(bg);
                    const q = kam.punkt(bg.wx[kk], bg.wy[kk], hz[kk]);
                    if (!(q.w > naerT)) bak++;
                    if (q.w < verst) { verst = q.w; verstYaw = yaw; }
                  }
                }
              }
              Tomt3d.yaw = foerYaw; Tomt3d.pitch = foerPitch;
              this.sjekk('  kameraet rekker ut til hele scenen – ingen node i et '
                + 'naboanlegg havner bak øyet, uansett dreining',
              alle > 0 && bak === 0,
              bak + ' av ' + alle + ' noder bak nærplanet, minste dybde '
                + (Number.isFinite(verst) ? verst.toFixed(0) : '–') + ' m ved yaw ' + verstYaw);
            }
            App.P.anlegg.splice(App.P.anlegg.indexOf(fjern), 1);
            Tomt3d._andreNokkel = null;
            if (App.resultat && App.resultat.rutenett && App.resultat.rutenett.length) {
              const teg = Rapport.lagTomtetegninger(App.resultat);
              const pst = [await blaa(teg.plan), await blaa(teg.perspektiv)]
                .filter(v => v != null);
              this.sjekk('  rapportbildene har ingen naboanlegg i seg, selv med bryteren på',
                pst.length > 0 && pst.every(v => v < 0.002),
                pst.map(v => (v * 100).toFixed(2) + ' %').join(', '));
              this.sjekk('    og bryteren står fortsatt på etterpå – rapporten låner, den tar ikke',
                Tomt3d.lag.andre === true);
            }
            Tomt3d.aktiv = foerTomtAktiv;    // ikke «false» – tilbake til det den var
            App.byttAnlegg(veg1.id);
            await this.vent(300);
          }
          /* ================================================================
             FULL DETALJ: naboanlegget regnet ut, ikke skissert.

             Skissen svarer på «hvor ligger de»; den fulle svarer på «hva skjer
             der». Det som må stemme er at den fulle faktisk BLIR brukt når den
             finnes, at den overlever byttet den ble bygd under, og at
             byggingen ikke koster brukeren noe han ikke ba om – hverken
             kameraet han står i eller angrehistorikken sin.
             ================================================================ */
          {
            const tomtA = App.P.anlegg.find(x => x.type === 'tomt'
              && x.tomt && x.tomt.nivaa && Number.isFinite(x.tomt.nivaa.kote));
            if (tomtA) {
              App.tomHistorikk();
              const angreFoer = App.historikk.bakover.length;
              const aktivFoer = App.P.aktivt;
              /* KAMERAPRØVEN MÅ STÅ PÅ BAKKEN.
                 `byttAnlegg` rører ikke yaw, og bytter bare modus når man ER i
                 bakkemodus – så en prøve tatt fra oversikten passerer også med
                 gjenopprettingen fjernet. Den som vil se naboene i full detalj
                 står ofte nede i modellen, og det er nettopp han som ble kastet
                 opp i oversikten uten dreiepunktet sitt. */
              Veg3d.settModus('bakken', true);
              await this.vent(200);
              const kamFoer = { modus: Veg3d.modus, senter: Veg3d.senter,
                kamYaw: Veg3d.kamYaw, panX: Veg3d.panX };
              Veg3d.panX = 37;                       // noe byttAnlegg ville nullet
              await Tegner3d.byggFulleAnlegg();
              await this.vent(300);

              this.sjekk('  full detalj kommer tilbake til anlegget man sto i',
                App.P.aktivt === aktivFoer, App.anlegg().navn);
              /* Programmets egen runde er ikke noe å angre. Uten vakten i
                 App.merk ble hvert hopp en post, og «Gjør om» ble tømt. */
              this.sjekk('  og legger ingenting i angrehistorikken',
                App.historikk.bakover.length === angreFoer,
                angreFoer + ' → ' + App.historikk.bakover.length);
              this.sjekk('  og lar kameraet stå der det sto – også på bakken',
                Veg3d.modus === kamFoer.modus && Veg3d.panX === 37,
                Veg3d.modus + ' (var ' + kamFoer.modus + ') · panX ' + Veg3d.panX);
              Veg3d.settModus('oversikt', true);
              Veg3d.panX = kamFoer.panX;
              await this.vent(150);

              Veg3d._andreNokkel = null;
              const medFull = Veg3d._bakgrunnsgitre();
              const fulle = medFull.filter(x => x.full);
              this.sjekk('  det finnes fullt regnede naboanlegg i scenen',
                fulle.length > 0, fulle.length + ' av ' + medFull.length);

              if (fulle.length) {
                const f = fulle[0];
                /* Et fullt gitter har INGEN `z` – det har zT, zP og zEtter.
                   Innrammingen leste `bg.z[kk]` og kastet på undefined, midt i
                   byggingen, så knappen så ut til å ødelegge noe. Kastet kom
                   før `_skalaSatt = true`, så hver senere opptegning kastet òg:
                   3D-bildet var dødt til sida ble lastet om. */
                this.sjekk('    og de har ingen egen z – innrammingen må tåle det',
                  f.z === undefined && !!f.zT, 'z=' + typeof f.z + ' zT=' + typeof f.zT);
                const gA = Veg3d._gitter(1);
                let kastet = null;
                try {
                  const t = Veg3d._tilpassSkala(800, 600, gA, medFull);
                  if (!Number.isFinite(t.skala) || !(t.skala > 0)) kastet = 'skala ' + t.skala;
                } catch (e) { kastet = e.message; }
                this.sjekk('    innrammingen tåler et fullt gitter', kastet === null,
                  kastet || 'ok');

                /* FØR/ETTER GJELDER ALLE. Naboen må bytte flate den òg – ellers
                   står to ulike svar i samme bilde uten at noe sier at de er
                   ulike. */
                const eier = f.eier;
                const vF = eier.visning;
                eier.visning = 'foer'; const tF = eier._flateHoyde(f);
                eier.visning = 'etter'; const tE = eier._flateHoyde(f);
                eier.visning = vF;
                let ulike = 0, talte = 0;
                for (let k2 = 0; k2 < f.nb * f.nh; k2++) {
                  if (!f.finnes[k2]) continue;
                  talte++;
                  if (Math.abs(tF[k2] - tE[k2]) > 0.05) ulike++;
                }
                this.sjekk('    og «før» og «etter» gir naboen to ULIKE flater',
                  talte > 0 && ulike > talte * 0.1, ulike + ' av ' + talte + ' noder');

                /* ÉN FARGESKALA FOR HELE BILDET. Er den per anlegg, betyr samme
                   rødtone to ulike dybder i samme bilde. */
                const felles = Veg3d._felleskala(gA, medFull);
                this.sjekk('    fargeskalaen dekker det dypeste i HELE scenen',
                  felles >= gA.maksAvvik - 1e-9 && felles >= f.maksAvvik - 1e-9,
                  'felles ' + (felles || 0).toFixed(2) + ', eget ' + gA.maksAvvik.toFixed(2)
                  + ', nabo ' + (f.maksAvvik || 0).toFixed(2));

                /* BUFERNØKKELEN MÅ DEKKE DET DEN FULLE AVHENGER AV.
                   En skisse avhenger av geometri og kote. En full avhenger av
                   hele malen òg – endrer man skråningshelningen på naboen, er
                   det bufra gitteret feil, mens lista fortsatt sier ● . */
                const anl = App.P.anlegg.find(x => x.id === f.id);
                if (anl && anl.mal) {
                  const n1 = Tegner3d._fullnokkel.call(Veg3d, anl);
                  const gml = anl.mal.skjaeringLosmasse;
                  anl.mal.skjaeringLosmasse = (gml || 1) + 0.37;
                  const n2 = Tegner3d._fullnokkel.call(Veg3d, anl);
                  anl.mal.skjaeringLosmasse = gml;
                  this.sjekk('    og nøkkelen merker en endret skråningshelning',
                    n1 !== n2);
                }

                /* ================================================================
                   SKJERMBOKSEN: raskere, og NØYAKTIG det samme bildet.

                   Et gjennomsiktig lag tømte og blandet over hele lerretet, én
                   gang per lag. Boksen skal kutte det arbeidet – men en boks som
                   er for liten lar piksler stå igjen fra forrige lag, og det er
                   akkurat den slags feil som ser ut som «litt rart i kanten» og
                   aldri blir funnet. Derfor prøves grensen selv, ikke bare at
                   det gikk fortere.
                   ================================================================ */
                {
                  const kamB = Veg3d._kamera(900, 700, gA, 1, 0, 0);
                  const naerB = kamB.naer || 1e-6;
                  let utafor = 0, prov = 0, bokser = 0, dekning = 0;
                  for (const bg of [gA, f]) {
                    const hz = Veg3d._bakgrunnHoyde(bg) || bg.zT || bg.z;
                    if (!hz) continue;
                    const b = Tegner3d._skjermboks(bg, hz, kamB, 900, 700);
                    bokser++;
                    dekning += (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) / (900 * 700);
                    for (let kk = 0; kk < bg.nb * bg.nh; kk++) {
                      if (!bg.finnes[kk] || !Number.isFinite(hz[kk])) continue;
                      const q = kamB.punkt(bg.wx[kk], bg.wy[kk], hz[kk]);
                      if (!(q.w > naerB)) continue;
                      if (q.px < -1 || q.px > 901 || q.py < -1 || q.py > 701) continue;
                      prov++;
                      const x = Math.max(0, Math.min(899, q.px));
                      const y = Math.max(0, Math.min(699, q.py));
                      if (x < b.x0 - 1 || x > b.x1 + 1 || y < b.y0 - 1 || y > b.y1 + 1) utafor++;
                    }
                  }
                  this.sjekk('  skjermboksen rommer hver eneste node i gitteret',
                    prov > 0 && utafor === 0,
                    utafor + ' av ' + prov + ' noder utenfor boksen');

                  /* DEN AVGJØRENDE PRØVEN: bildet skal være det SAMME.
                     En optimalisering som endrer én piksel er ikke en
                     optimalisering, den er en feil man ikke har oppdaget
                     ennå. Her tegnes scenen to ganger – én gang med boksen og
                     én gang med boksen slått av, altså nøyaktig slik koden var
                     før – og de to bildene sammenlignes byte for byte. */
                  /* LERRETET MÅ FAKTISK VÆRE SYNLIG.
                     `<canvas id="veg3d" class="skjult">` gir `display: none`, og
                     da returnerer `tegn()` med én gang på `offsetParent === null`.
                     Her sto prøven bak en `if` på nettopp det, uten `else` – så
                     den hoppet stille over, sto som en linje i lista som aldri
                     ble kjørt, og ville vært grønn med hele optimaliseringen
                     revet ut. `Veg3d.aktiv = true` er bare et JS-flagg; det er
                     `aktiver()` som tar bort klassen. */
                  {
                    /* Bare klassen, ikke `aktiver()`. `aktiver` bytter hele
                       arbeidsflaten (`App.stort3d`), skjuler tverrprofilen og
                       rører modus – og panelene kom ikke tilbake som de var,
                       slik `panelhoder` sa fra om. Å ta bort `skjult` gir
                       lerretet 878 × 158 px og rører ingenting annet. */
                    const c9 = Veg3d.lerret;
                    const skjult9 = c9 && c9.classList.contains('skjult');
                    if (skjult9) c9.classList.remove('skjult');
                    await this.vent(80);
                    const synlig = !!(c9 && c9.offsetParent !== null && c9.clientWidth > 20);
                    this.sjekk('    veglerretet er synlig, så prøven under kan kjøre',
                      synlig, c9 ? (c9.offsetParent === null ? 'skjult' : c9.width + ' px') : 'intet lerret');
                    if (synlig) {
                      /* `_skjermboks` er en innsparing i prosessorens
                         blanding; skjermkortet bruker den ikke. */
                      const gpu9 = Tegner3d.brukGpu;
                      Tegner3d.brukGpu = false;
                      const kk9 = c9.getContext('2d');
                      const orgB = Tegner3d._skjermboks;
                      let ulikt = -1, tot = 0;
                      try {
                        Veg3d.tegn();
                        const a9 = kk9.getImageData(0, 0, c9.width, c9.height).data;
                        Tegner3d._skjermboks = (g9, h9, kam9, rb9, rh9) =>
                          ({ x0: 0, y0: 0, x1: rb9 - 1, y1: rh9 - 1 });
                        Veg3d.tegn();
                        const d9 = kk9.getImageData(0, 0, c9.width, c9.height).data;
                        ulikt = 0; tot = a9.length / 4;
                        for (let i = 0; i < a9.length; i += 4) {
                          if (a9[i] !== d9[i] || a9[i + 1] !== d9[i + 1]
                            || a9[i + 2] !== d9[i + 2]) ulikt++;
                        }
                      } finally { Tegner3d._skjermboks = orgB; Tegner3d.brukGpu = gpu9; Veg3d.tegn(); }
                      this.sjekk('    og gir NØYAKTIG samme bilde som uten den',
                        ulikt === 0, ulikt + ' av ' + tot + ' piksler ulike');
                      /* Og bildet må ha noe i seg. Et tomt lerret er også
                         «nøyaktig likt», og da beviser prøven ingenting. */
                      const b9 = kk9.getImageData(0, 0, c9.width, c9.height).data;
                      let malt = 0;
                      for (let i = 0; i < b9.length; i += 4 * 5) {
                        if (b9[i] !== b9[0] || b9[i + 1] !== b9[1] || b9[i + 2] !== b9[2]) malt++;
                      }
                      this.sjekk('      og bildet er ikke tomt – ellers beviser likheten intet',
                        malt > 200, malt + ' piksler skiller seg fra bakgrunnen');
                    }
                    if (skjult9) c9.classList.add('skjult');
                    await this.vent(60);
                  }
                  this.sjekk('    og den er MINDRE enn lerretet – ellers sparer den ingenting',
                    bokser > 0 && dekning / bokser < 0.95,
                    ((dekning / Math.max(1, bokser)) * 100).toFixed(0) + ' % av lerretet i snitt');

                  /* Tømmingen skal treffe boksen og bare boksen. Går den for
                     langt, sletter den et lag som alt er blandet inn. */
                  /* Skrapebufferne bor på VISNINGEN, ikke på Tegner3d – `this`
                     inne i `tegn()` er Veg3d eller Tomt3d – og de finnes
                     først etter at panelet har tegnet en gang. Prøven kaller
                     derfor `_toemBoks` med sitt EGET par buffer: det er den
                     samme koden, og den avhenger ikke av hvilket panel som
                     tilfeldigvis står åpent. Sto det `Tegner3d._lag2` her,
                     var de undefined, og hele prøven hoppet stille over. */
                  const rbT = 40, rhT = 30;
                  const l2 = new Uint32Array(rbT * rhT);
                  const d2 = new Float32Array(rbT * rhT);
                  const merke = 0xdeadbeef | 0;
                  for (let i = 0; i < rbT * rhT; i++) { l2[i] = merke; d2[i] = -7; }
                  const boksT = { x0: 5, y0: 4, x1: 12, y1: 9 };
                  Tegner3d._toemBoks.call({ _lag2: l2, _dyp2: d2 }, boksT, rbT);
                  let inneFeil = 0, utaFeil = 0;
                  for (let y = 0; y < rhT; y++) {
                    for (let x = 0; x < rbT; x++) {
                      const i = y * rbT + x;
                      const inne = x >= boksT.x0 && x <= boksT.x1
                        && y >= boksT.y0 && y <= boksT.y1;
                      if (inne) { if (l2[i] !== 0 || d2[i] !== Infinity) inneFeil++; }
                      else if (l2[i] !== (merke >>> 0) || d2[i] !== -7) utaFeil++;
                    }
                  }
                  this.sjekk('  tømmingen nullstiller hele boksen',
                    inneFeil === 0, inneFeil + ' av 48 piksler igjen');
                  this.sjekk('    og rører ikke én piksel utenfor den',
                    utaFeil === 0, utaFeil + ' piksler slettet for mye');
                }

                /* ================================================================
                   DEMPINGEN: naboen skal sees, ikke forveksles.

                   Metningen svekkes og lyset senkes med en FAKTOR – se
                   `_dempet`. Kravene er de som ble brutt av de to tidligere
                   utgavene: hver eneste flate programmet faktisk tegner må bli
                   synlig annerledes (metning alene gjorde ingenting på
                   vegbanen og bærelaget, som er grå fra før), og forholdet
                   mellom lys og skygge må stå urørt (et ledd som TREKKER FRA
                   klemte spennet 0,55–1,00 ned og tok bort formen).
                   ================================================================ */
                {
                  const kanal = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
                  const lag = v => (255 << 24) | (v[2] << 16) | (v[1] << 8) | v[0];
                  const gjennom = p => kanal(Tegner3d._dempet(() => lag(p))(0, 0, 0, 0, 0));

                  /* HVER FLATE MÅ BLI SYNLIG ANNERLEDES. Dette er hele
                     hensikten, og det er nettopp her metning alene sviktet:
                     `--data-slitelag` og `--data-baerelag` har metning 0,10 og
                     0,06, og endret seg med fire nivåer av 255 – altså ikke i
                     det hele tatt. Og det er de to som er selve leveransen. */
                  const flater = ['data-skjaering-flate', 'data-fylling-flate',
                    'data-fjell', 'data-slitelag', 'data-baerelag'];
                  let svakest = 999, svakestNavn = '';
                  for (const navn of flater) {
                    const p = Farger.rgb(navn);
                    if (!p) continue;
                    const q = gjennom([p[0], p[1], p[2]]);
                    let d = 0;
                    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(p[c] - q[c]));
                    if (d < svakest) { svakest = d; svakestNavn = navn; }
                  }
                  this.sjekk('  dempingen endrer HVER flate programmet tegner, synlig',
                    svakest >= 8, 'svakest ' + svakestNavn + ': ' + svakest + ' av 255');

                  /* FORHOLDET MELLOM LYS OG SKYGGE SKAL STÅ. `_lys` holder med
                     vilje 0,55–1,00 fordi et videre spenn gjør at man ser
                     fargen, men ikke formen. En faktor rører ikke det
                     forholdet; et fratrekk klemmer det sammen. */
                  let verstSpenn = 0;
                  for (const p of [[255, 40, 30], [60, 140, 60], [160, 163, 170]]) {
                    const luma = q => 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2];
                    const lys = gjennom(p.map(v => Math.min(255, v)));
                    const skygge = gjennom(p.map(v => Math.min(255, v * 0.55)));
                    const foerR = luma(p.map(v => v * 0.55)) / luma(p);
                    const etterR = luma(skygge) / Math.max(1e-9, luma(lys));
                    verstSpenn = Math.max(verstSpenn, Math.abs(foerR - etterR));
                  }
                  this.sjekk('    og forholdet lys/skygge står urørt – formen blir',
                    verstSpenn < 0.02, 'verst ' + verstSpenn.toFixed(4));

                  const ut = gjennom([255, 40, 30]);
                  this.sjekk('    kuløren står – rødt er fortsatt rødt',
                    ut[0] > ut[1] && ut[0] > ut[2], ut.join(', '));
                  /* TERSKELEN MÅ FELLE «DEMPINGA AV».
                     Her sto 185. Spennet er nøyaktig 225 · LYSDEMPING · METNING
                     = 180 · METNING, så METNING kunne settes til 1,00 – altså
                     hele metningsdempingen av – og prøven var fortsatt grønn.
                     117 er 0,65 av spennet, den grensa `_dempet` selv sier var
                     for slakk til å skille anleggene. */
                  const spenn = ut[0] - Math.min(ut[1], ut[2]);
                  this.sjekk('    men svakere – ellers ser man ingen forskjell',
                    spenn < 117, 'spenn ' + spenn + ' av 225, må under 117');
                  /* Og det må være METNINGEN som gjør det. Uten dette kunne
                     lysdempingen alene bære prøven, og metningsleddet være
                     dødt – akkurat det som gjorde at vegbanen og bærelaget
                     ikke ble dempet i det hele tatt i forrige utgave. */
                  const bareLys = [255, 40, 30].map(v => Math.round(v * Tegner3d.LYSDEMPING));
                  const lysSpenn = bareLys[0] - Math.min(bareLys[1], bareLys[2]);
                  this.sjekk('    og det er METNINGEN som gjør det, ikke bare lyset',
                    lysSpenn - spenn >= 60,
                    'metningens bidrag ' + (lysSpenn - spenn) + ' av ' + lysSpenn);
                  /* En gråtone skal bli grå igjen, ikke få en kulør: en dempet
                     bakke med et fargestikk leses som et annet materiale. */
                  const gq = gjennom([142, 142, 142]);
                  this.sjekk('    og en gråtone er fortsatt grå, bare mørkere',
                    gq[0] === gq[1] && gq[1] === gq[2] && gq[0] < 142,
                    gq.slice(0, 3).join(', '));

                  let overflod = 0, gjennomsiktig = 0;
                  for (const p of [[255, 255, 255], [0, 0, 0], [255, 0, 0], [0, 255, 0],
                    [0, 0, 255], [128, 200, 17]]) {
                    const q = gjennom(p);
                    for (let c = 0; c < 3; c++) if (q[c] < 0 || q[c] > 255) overflod++;
                    if (q[3] !== 255) gjennomsiktig++;
                  }
                  this.sjekk('    ingen kanal renner over 0–255',
                    overflod === 0, overflod + ' avvik');
                  this.sjekk('    og alfakanalen står på 255 – svak, ikke gjennomsiktig',
                    gjennomsiktig === 0);
                  /* «Tegn ingenting» må komme uendret gjennom. Dempet man 0 til
                     en gråtone, fikk hver node uten flate en firkant. */
                  this.sjekk('    og «ingen farge» blir fortsatt ingen farge',
                    Tegner3d._dempet(() => 0)(0, 0, 0, 0, 0) === 0);

                  /* I «etter» er modellen ÉN flate: bakke der ingen har gjort
                     noe, arbeid der noen har. Bakken er felles med naboen og
                     MÅ stå urørt – ellers er sømmen tilbake. */
                  const bygd = new Uint8Array([0, 1]);
                  const raa = lag([200, 60, 50]);
                  const dd = Tegner3d._dempetDer(() => raa, bygd);
                  this.sjekk('    i etter-visningen står den felles bakken helt urørt',
                    dd(0, 0, 0, 0, 0) === raa, 'urørt der ingen har gravd');
                  this.sjekk('    mens arbeidet ved siden av dempes',
                    dd(1, 0, 0, 0, 0) !== raa);
                }

                /* ================================================================
                   I «FØR» HAR INGEN GJORT NOE ENNÅ

                   Hele modellen er dagens terreng, og `_flateHoyde` returnerer
                   nettopp `g.zT` – samme tabell, samme referanse. Sto
                   helflate-grenen foran `erTerreng`-grenen, ble naboens
                   fotavtrykk malt en femtedel mørkere enn den identiske bakken
                   rundt: en ren skyggekant langs ei linje som ikke finnes i
                   landskapet, i det ene bildet der ingenting er bygd.
                   ================================================================ */
                {
                  const eier9 = f.eier;
                  const vFoer = eier9.visning;
                  eier9.visning = 'foer';
                  const flate9 = eier9._flateHoyde(f);
                  eier9.visning = vFoer;
                  this.sjekk('  i «før» ER helflaten terrenget selv',
                    flate9 === f.zT, flate9 === f.zT ? 'samme tabell' : 'en annen tabell');
                  /* Å REGNE VALGET UT PÅ NYTT HER VAR INGEN PRØVE.
                     Her sto en ordrett kopi av ternæren i `_tegnFulltAnlegg`,
                     og så ble kopien spurt om hva den valgte: `'ingen' ===
                     'ingen'`. Snudde man rekkefølgen i produksjonskoden –
                     nettopp feilen avsnittet over advarer mot – sto prøven
                     grønn, for kopien her var jo ikke snudd.
                     Nå kjøres `_tegnFulltAnlegg` for alvor, på en tegner med
                     `_raster` byttet ut, og fargefunksjonen den FAKTISK sender
                     inn blir avhørt node for node. Fasiten for «udempet»
                     regnes ikke ut her: den er den samme koden kjørt en gang
                     til med METNING = 1 og LYSDEMPING = 1, som gjør `_dempet`
                     til en ren identitet – `((gr + (r - gr)·1)·1 + 0,5) | 0`
                     er `r` for et heltall. Er de to kjøringene like i en node,
                     slapp den urørt gjennom. */
                  const bygd9 = f.harGrav || f.harVeg || f.harFerdig || null;
                  const tabE9 = f.zEtter || f.zP;
                  /* Fargen regnes av alle fire hjørnene i cella – se `_lys` –
                     så en node uten fire gyldige naboer kan ikke prøves. */
                  const helCelle9 = (tab, k) => Number.isFinite(tab[k])
                    && Number.isFinite(tab[k + 1]) && Number.isFinite(tab[k + f.nb])
                    && Number.isFinite(tab[k + f.nb + 1]);
                  const brukbar9 = k => (k % f.nb) < f.nb - 1 && k < f.nb * (f.nh - 1)
                    && f.finnes[k] && f.finnes[k + 1] && f.finnes[k + f.nb]
                    && f.finnes[k + f.nb + 1]
                    && helCelle9(f.zT, k) && helCelle9(tabE9, k);
                  const bygde9 = [], urorte9 = [];
                  for (let k = 0; k < f.nb * f.nh; k++) {
                    if (bygde9.length >= 40 && urorte9.length >= 40) break;
                    if (!brukbar9(k)) continue;
                    const liste = (bygd9 && bygd9[k]) ? bygde9 : urorte9;
                    if (liste.length < 40) liste.push(k);
                  }
                  this.sjekk('    og naboen har både rørt og urørt bakke å prøve på',
                    bygde9.length > 0 && urorte9.length > 0,
                    bygde9.length + ' rørte, ' + urorte9.length + ' urørte noder');

                  const kjoer9 = (vis, metning, lysdemping) => {
                    const fanget = [];
                    const st = Object.create(Tegner3d);
                    st.visning = vis;
                    st.fyldig = eier9.fyldig;
                    st.lag = Object.assign({}, eier9.lag);
                    st.METNING = metning;
                    st.LYSDEMPING = lysdemping;
                    st._raster = (gg, hoyde, farge) => fanget.push({ hoyde, farge });
                    /* kam = null: `_lys` hopper da over baksideprøven, og
                       ingenting annet i helflate-grenen rører kameraet.
                       Blandingen er 0, så `_skjermboks` og lerretbufferne
                       nås aldri – bare `_raster`, og den er vår. */
                    try { st._tegnFulltAnlegg(f, 8, 8, null, null, null); }
                    catch (e) { return { feil: 'kastet: ' + e.message }; }
                    return fanget.length === 1 ? fanget[0]
                      : { feil: fanget.length + ' lag, ventet 1' };
                  };
                  /* Største kanalavvik mellom ekte demping og identitetsdemping.
                     0 betyr at fargefunksjonen ikke dempet disse nodene. En
                     tekst tilbake betyr at kjøringen ikke gikk, og feller
                     begge påstandene under. */
                  const avvik9 = (vis, noder) => {
                    const a = kjoer9(vis, Tegner3d.METNING, Tegner3d.LYSDEMPING);
                    const b = kjoer9(vis, 1, 1);
                    if (a.feil || b.feil) return a.feil || b.feil;
                    let verst = 0;
                    for (const k of noder) {
                      const q1 = a.farge(k, k + 1, k + f.nb, k + f.nb + 1, a.hoyde);
                      const q2 = b.farge(k, k + 1, k + f.nb, k + f.nb + 1, b.hoyde);
                      for (let c = 0; c <= 16; c += 8) {
                        verst = Math.max(verst,
                          Math.abs(((q1 >> c) & 255) - ((q2 >> c) & 255)));
                      }
                    }
                    return verst;
                  };
                  const foerRort9 = avvik9('foer', bygde9);
                  const foerUrort9 = avvik9('foer', urorte9);
                  this.sjekk('    så «før» dempes ikke i det hele tatt',
                    foerRort9 === 0 && foerUrort9 === 0,
                    'fotavtrykket ' + foerRort9 + ', bakken rundt ' + foerUrort9
                    + ' av 255 – begge må være 0');
                  /* POSITIV KONTROLL. Uten den kunne påstanden over stå grønn
                     fordi MÅLINGEN ikke virker – da kom 0 ut uansett hva
                     produksjonskoden gjorde. I «etter» er flaten noe annet enn
                     `zT`, og der SKAL `_dempetDer` slå til: fotavtrykket
                     dempes, den felles bakken ikke. Med terrengflaten #8e8e97
                     i mørkt tema og lyset bundet til 0,55–1,00 er avviket 15
                     til 28 av 255 (22–40 i lyst tema), så 8 er en grense ingen
                     avrunding kan snuble i. */
                  const etterRort9 = avvik9('etter', bygde9);
                  const etterUrort9 = avvik9('etter', urorte9);
                  this.sjekk('    mens «etter» demper fotavtrykket – og bare det',
                    etterRort9 >= 8 && etterUrort9 === 0,
                    'fotavtrykket ' + etterRort9 + ', bakken rundt ' + etterUrort9
                    + ' av 255');
                }

                /* NABOEN SKAL IKKE VÆRE GROVERE ENN HAN VILLE VÆRT SELV.
                   Et veggitter har ingen `rute` – det er en korridor med
                   kolonner på tvers – så prøven gjelder tomter, og målet er
                   anleggets EGEN rutestørrelse. Sto naboen på det dobbelte,
                   ble cellene hans trappetrinn langs hver skråningskant mens
                   ens eget lå glatt ved siden av, og to oppløsninger i samme
                   bilde leses ikke som «den ene er grovere», men som at noe er
                   galt med den ene. */
                if (f.type === 'tomt' && Number.isFinite(f.rute)) {
                  const anlF = App.P.anlegg.find(x => x.id === f.id);
                  const egen = Math.max(0.05, (anlF && anlF.mal && anlF.mal.rutestorrelse) || 1);
                  this.sjekk('  naboanlegget regnes like fint som det ville gjort selv',
                    f.rute <= egen + 1e-9,
                    'nabo ' + f.rute + ' m, egen rutestørrelse ' + egen + ' m');
                }

                /* ================================================================
                   DEKNINGSMASKEN: mellomlagret, men ikke fastlåst.

                   Masken deler den felles bakken mellom anleggene, og
                   dekningen VOKSER mens scenen tegnes – hvert anlegg får bare
                   det de foregående ikke tok. Lagret man `dekning`-objektet
                   selv, ville det stått fullt utvokst ved neste bilde, og det
                   første naboanlegget hadde ikke tegnet terreng i det hele
                   tatt. Derfor: regn to ganger og krev nøyaktig samme svar.
                   ================================================================ */
                {
                  Tegner3d._maskeBuffer = null;
                  const m1 = Tegner3d._terrengmasker(gA, medFull);
                  const bufra = Tegner3d._terrengmasker(gA, medFull);
                  Tegner3d._maskeBuffer = null;
                  const m2 = Tegner3d._terrengmasker(gA, medFull);

                  this.sjekk('  dekningsmasken deler bakken mellom anleggene',
                    m1.size > 0, m1.size + ' masker');
                  this.sjekk('    og den mellomlagres – samme svar uten å regne om',
                    bufra === m1);

                  let ulike = 0, noder = 0, dekt = 0, iAktiv = 0;
                  /* Ligger naboen langt unna, er det RIKTIG at masken ikke tar
                     noe – de deler ingen bakke. Prøven må derfor bare gjelde
                     de nodene som faktisk ligger inne i det aktive gitterets
                     omriss; det er der de to ellers ville tegnet hver sin
                     flate i samme høyde. */
                  let aX0 = Infinity, aX1 = -Infinity, aY0 = Infinity, aY1 = -Infinity;
                  for (let i = 0; i < gA.nb * gA.nh; i++) {
                    if (!gA.finnes[i]) continue;
                    if (gA.wx[i] < aX0) aX0 = gA.wx[i];
                    if (gA.wx[i] > aX1) aX1 = gA.wx[i];
                    if (gA.wy[i] < aY0) aY0 = gA.wy[i];
                    if (gA.wy[i] > aY1) aY1 = gA.wy[i];
                  }
                  for (const [bg, a1] of m1) {
                    const b1 = m2.get(bg);
                    if (!b1 || b1.length !== a1.length) { ulike += 1e6; continue; }
                    for (let i = 0; i < a1.length; i++) {
                      noder++;
                      if (a1[i] !== b1[i]) ulike++;
                      if (!bg.finnes[i]) continue;
                      const inne = bg.wx[i] >= aX0 && bg.wx[i] <= aX1
                        && bg.wy[i] >= aY0 && bg.wy[i] <= aY1;
                      if (inne) { iAktiv++; if (!a1[i]) dekt++; }
                    }
                  }
                  this.sjekk('    og en ny runde gir NØYAKTIG samme deling',
                    noder > 0 && ulike === 0, ulike + ' av ' + noder + ' noder ulike');
                  /* Tar masken ingenting der de FAKTISK deler bakke, gjør den
                     ingen nytte: da tegner to anlegg den samme bakken, og
                     kamuflasjemønsteret er tilbake. */
                  this.sjekk('    og den tar bakken fra naboen der de deler den',
                    iAktiv === 0 || dekt > 0,
                    dekt + ' av ' + iAktiv + ' noder inne i det aktive omrisset');

                  /* Bytter gitteret, må masken bygges på nytt. Uten det ville
                     man sett forrige anleggs deling tegnet over sitt eget. */
                  const falskt = Object.assign({}, gA);
                  const m3 = Tegner3d._terrengmasker(falskt, medFull);
                  this.sjekk('    men et nytt gitter gir en ny maske',
                    m3 !== m1);
                  Tegner3d._maskeBuffer = null;

                  /* MASKEN MÅ TA HØYDE FOR FIREHJØRNESREGELEN.
                     `_raster` tegner en celle bare når alle fire hjørnene har
                     `krev`. Er masken ikke utvidet med én node, begynner naboen
                     en hel nabocelle for langt ute, og det står en utegnet
                     stripe langs hele sømmen – fire og en halv meter der
                     naboens kontekstkolonner er fem. */
                  {
                    /* MÅLET ER DEN TAPTE RANDEN, ikke et forhold.
                       Første utgave av denne prøven målte «hele celler delt på
                       noder med krev», og den var 99,4 % både med og uten
                       utvidelsen – begge tallene vokser sammen, så prøven kunne
                       ikke feile. Det som faktisk skiller er hvor mange noder
                       som HAR krev men ikke er hjørne i en eneste tegnbar
                       celle: det er nøyaktig randen som blir stående utegnet.
                       Målt på brukerens prosjekt: 3 med utvidelsen, 34 uten. */
                    /* MÅLET ER TEGNBARE CELLER, ikke noder.
                       Første forsøk telte «noder med krev som ikke er hjørne i
                       noen hel celle», og det var null begge veier – en randnode
                       er hjørne i FIRE celler, og én hel celle lenger ute redder
                       den. Det som faktisk blir borte er selve cellen over
                       sømmen, så det er cellene som må telles. */
                    const tegnbare = m => {
                      let celler = 0, medKrev = 0;
                      for (const [bg, mk] of m) {
                        for (let j = 0; j < bg.nh - 1; j++) {
                          for (let i = 0; i < bg.nb - 1; i++) {
                            const k = j * bg.nb + i;
                            if (!bg.finnes[k] || !bg.finnes[k + 1]
                              || !bg.finnes[k + bg.nb] || !bg.finnes[k + bg.nb + 1]) continue;
                            if (mk[k] && mk[k + 1] && mk[k + bg.nb] && mk[k + bg.nb + 1]) celler++;
                          }
                        }
                        for (let k = 0; k < bg.nb * bg.nh; k++) {
                          if (bg.finnes[k] && mk[k]) medKrev++;
                        }
                      }
                      return { celler, medKrev };
                    };
                    /* SØMMEN MÅ KONSTRUERES, ellers prøver vi ingenting.
                       I dette prøveprosjektet ligger anleggene fra hverandre, så
                       masken tar ingenting og begge tallene blir null – og en
                       prøve som sammenligner null med null kan ikke feile. Her
                       bygges derfor et nabogitter med GROVE celler som dekker
                       nøyaktig den samme bakken som det aktive: det er da
                       firehjørnesregelen spiser en hel nabocelle, og det er den
                       stripa utvidelsen finnes for. */
                    let nX0 = Infinity, nX1 = -Infinity, nY0 = Infinity, nY1 = -Infinity;
                    for (let i = 0; i < gA.nb * gA.nh; i++) {
                      if (!gA.finnes[i]) continue;
                      if (gA.wx[i] < nX0) nX0 = gA.wx[i];
                      if (gA.wx[i] > nX1) nX1 = gA.wx[i];
                      if (gA.wy[i] < nY0) nY0 = gA.wy[i];
                      if (gA.wy[i] > nY1) nY1 = gA.wy[i];
                    }
                    const grov = 5;                      // som en vegs kontekstkolonner
                    const gnb = Math.max(4, Math.round((nX1 - nX0) / grov) + 6);
                    const gnh = Math.max(4, Math.round((nY1 - nY0) / grov) + 6);
                    const nabo = { nb: gnb, nh: gnh, full: true, eier: gA.eier || Veg3d,
                      wx: new Float64Array(gnb * gnh), wy: new Float64Array(gnb * gnh),
                      finnes: new Uint8Array(gnb * gnh) };
                    for (let j = 0; j < gnh; j++) {
                      for (let i = 0; i < gnb; i++) {
                        const k = j * gnb + i;
                        nabo.wx[k] = nX0 - 2 * grov + i * grov;
                        nabo.wy[k] = nY0 - 2 * grov + j * grov;
                        nabo.finnes[k] = 1;
                      }
                    }
                    const scene = [nabo];
                    Tegner3d._maskeBuffer = null;
                    const med = tegnbare(Tegner3d._terrengmasker(gA, scene));
                    /* Den gamle oppførselen bygd opp her, så prøven pinner
                       nøyaktig hva utvidelsen er verdt – ingen magisk terskel. */
                    Tegner3d._maskeBuffer = null;
                    const dek = Tegner3d._dekningsprove(gA, scene);
                    const utan = new Map();
                    if (dek) {
                      for (const bg of scene) {
                        const n2 = bg.nb * bg.nh, krev = new Uint8Array(n2);
                        for (let k = 0; k < n2; k++) {
                          if (!bg.finnes[k]) continue;
                          krev[k] = dek.prov(bg.wx[k], bg.wy[k]) ? 0 : 1;
                        }
                        utan.set(bg, krev);
                        dek.leggTil(bg);
                      }
                    }
                    const u = tegnbare(utan);
                    this.sjekk('  sømmen har noe å prøve på – naboen er faktisk maskert',
                      u.medKrev > 0 && u.medKrev < gnb * gnh,
                      u.medKrev + ' av ' + (gnb * gnh) + ' noder står igjen til naboen');
                    this.sjekk('    og masken er utvidet, så sømmen ikke blir stående utegnet',
                      med.celler > u.celler,
                      med.celler + ' tegnbare celler med utvidelsen, ' + u.celler
                      + ' uten – differansen er stripa langs sømmen');
                    Tegner3d._maskeBuffer = null;
                  }

                  /* BUFERNØKKELEN MÅ MERKE AT NABOEN ER UTDATERT.
                     Nøkkelen inneholdt bare geometri. Endret man fjelldybden,
                     traff bufferet, og ferskhetsprøven lenger nede ble aldri
                     kjørt: eget anlegg med nytt fjell, naboen med det gamle, i
                     samme bilde – mens lista merket naboen ○ «skisse». */
                  {
                    Veg3d.glemBakgrunn();
                    const foerListe = Veg3d._bakgrunnsgitre();
                    const foerFulle = foerListe.filter(x => x.full).length;
                    const gml = App.P.fjell ? App.P.fjell.standarddybde : undefined;
                    if (App.P.fjell && foerFulle > 0) {
                      App.P.fjell.standarddybde = (gml || 0.5) + 2.5;
                      const etterListe = Veg3d._bakgrunnsgitre();   // UTEN glemBakgrunn
                      const etterFulle = etterListe.filter(x => x.full).length;
                      App.P.fjell.standarddybde = gml;
                      Veg3d.glemBakgrunn();
                      this.sjekk('  et endret fjell gjør nabogitteret utdatert, også i bufferet',
                        etterFulle < foerFulle,
                        foerFulle + ' fulle før, ' + etterFulle + ' etter');
                    }
                  }

                  /* ET STORT ANLEGG SKAL FÅ EN GROVERE MASKE, IKKE INGEN.
                     Rutenettet spenner over hele scenen og celletallet er
                     kvadratisk i oppløsningen, så en to kilometers veg sprengte
                     taket på fire millioner ved 0,5 m. Sto det en `return null`
                     der, forsvant HELE delingen på nettopp de store anleggene –
                     hvert naboanlegg tegnet terrenget sitt om igjen, og
                     ingenting sa fra. */
                  {
                    const langt = { nb: 2, nh: 2, wx: new Float64Array([0, 4000, 0, 4000]),
                      wy: new Float64Array([0, 0, 4000, 4000]),
                      finnes: new Uint8Array([1, 1, 1, 1]) };
                    const d = Tegner3d._dekningsprove(langt, []);
                    this.sjekk('  en scene på fire kilometer får fortsatt en maske',
                      !!d && typeof d.prov === 'function', d ? 'bygd' : 'INGEN');
                    /* «SVARER TRUE ELLER FALSE» ER INGEN PÅSTAND.
                       Her sto `d.prov(...) === false || d.prov(...) === true`,
                       og det er sant for enhver funksjon som gir en boolsk
                       verdi. En maske som var blitt tusen ganger grovere ville
                       fortsatt svart, og prøven ville fortsatt vært grønn.

                       Det som betyr noe er OPPLØSNINGEN: masken skal skille
                       dekt fra udekt på en finere skala enn hele scenen. Her
                       er bare venstre halvdel av en fire kilometers scene
                       dekt, og grensa måles hundre meter på hver side av
                       midten. Målt med rett kode: dekt til 1900, udekt fra
                       2100. En maske med to kilometers ruter kan ikke svare
                       riktig på begge. */
                    const halv = { nb: 3, nh: 2,
                      wx: new Float64Array([0, 2000, 4000, 0, 2000, 4000]),
                      wy: new Float64Array([0, 0, 0, 4000, 4000, 4000]),
                      finnes: new Uint8Array([1, 1, 0, 1, 1, 0]) };
                    const dh = Tegner3d._dekningsprove(halv, []);
                    this.sjekk('    og en halvdekt scene får også en maske', !!dh,
                      dh ? 'bygd' : 'INGEN');
                    if (dh) {
                      this.sjekk('    og den kjenner igjen den dekte halvdelen',
                        dh.prov(1900, 2000) === true, 'x=1900 meldt udekt');
                      this.sjekk('    og den udekte – masken er ikke grovere enn scenen',
                        dh.prov(2100, 2000) === false, 'x=2100 meldt dekt');
                      this.sjekk('    og utenfor scenen er ingenting dekt',
                        dh.prov(-500, 2000) === false && dh.prov(4500, 2000) === false,
                        'svarte dekt utenfor');
                    }
                  }

                  /* FELLESSKALAEN MÅ LEGGES TILBAKE SELV OM NOE KASTER.
                     `maksAvvik` settes på de MELLOMLAGREDE nabogitrene, som
                     lever videre mellom bildene. Uten `finally` bar de naboens
                     skala for alltid, og et anlegg som senere ble det aktive
                     fikk fargeskalaen til noe helt annet. */
                  {
                    /* KASTET MÅ FAKTISK HA SKJEDD.
                       Sto prøven med skjult lerret, returnerte `tegn()` før den
                       nådde `_tegnBakgrunn`, `kastet` ble usann – og påstanden
                       var likevel grønn, fordi `kastet` bare gikk inn i
                       meldingsteksten. Da var prøven grønn også med hele
                       `try`/`finally` revet ut. Nå er kastet en del av kravet. */
                    const c8 = Veg3d.lerret;                 // bare klassen – se over
                    const skjult8 = c8 && c8.classList.contains('skjult');
                    if (skjult8) c8.classList.remove('skjult');
                    await this.vent(80);
                    const foerAvvik = medFull.filter(x => x.full).map(x => [x, x.maksAvvik]);
                    const org = Tegner3d._tegnBakgrunn;
                    Tegner3d._tegnBakgrunn = () => { throw new Error('prøvekast'); };
                    let kastet = false;
                    try { Veg3d.tegn(); } catch (e) { kastet = true; }
                    finally { Tegner3d._tegnBakgrunn = org; }
                    const staar = foerAvvik.every(([x, m]) => x.maksAvvik === m);
                    this.sjekk('  et kast under tegningen lar ikke naboens fargeskala bli stående',
                      kastet && foerAvvik.length > 0 && staar,
                      (kastet ? 'kastet, ' : 'KASTET IKKE, ') + foerAvvik.length + ' gitre: '
                      + foerAvvik.map(([x, m]) => (x.maksAvvik === m ? 'ok' : 'STÅR IGJEN')).join(', '));
                    Veg3d.tegn();
                    if (skjult8) c8.classList.add('skjult');
                    await this.vent(60);
                  }
                }
              }

              /* ================================================================
                 ET FERDIG ANLEGG ER DET NYE TERRENGET

                 Legger man en tomt i prosjektet, er den bakken der. Graver man
                 siden en veg over den, er det planum man graver fra – ellers
                 telles den samme kubikken to ganger. Målt på brukerens eget
                 prosjekt: vegens skjæring gikk fra 623 til 985 m³ da nabotomta
                 ble regnet ferdig.
                 ================================================================ */
              {
                /* REKKEFØLGEN BESTEMMER HVEM SOM ER TERRENG FOR HVEM.
                   Et anlegg graver fra dem som står FORAN det på lista – se
                   `App._naboflater`. Bolken her prøver nettopp at naboflatene
                   virker, og må derfor stå i et anlegg som HAR noen foran seg.
                   Sto prøven i det FØRSTE anlegget, ville svaret vært rå mark –
                   og det er riktig svar, det er bare ikke det som prøves her. */
                /* Bare peke, ikke regne om. Her sto `byttAnlegg` + `ventPaa-
                   Resultat(20000)`, og i full kjøring kostet den ventingen tjue
                   sekunder som dyttet hele prøven forbi fristen på seksti – den
                   ble avbrutt av vaktbikkja, og resten av suiten falt bort med
                   den. Bolken under leser `_ferdigflater` og `prosjektterreng`,
                   og begge ser på `P.aktivt` der og da. */
                if (App.P.anlegg.length > 1 && !App._bygdFoer().length) {
                  App.P.aktivt = App.P.anlegg[App.P.anlegg.length - 1].id;
                }
                const f = App._ferdigflater;
                this.sjekk('  hvert regnet anlegg gir en ferdig flate til de andre',
                  !!f && f.size > 0, f ? f.size + ' flater' : 'ingen');
                this.sjekk('  og prøven står i et anlegg som har noen foran seg',
                  App.P.anlegg.length < 2 || App._bygdFoer().length > 0,
                  App._bygdFoer().map(a => a.navn || a.type).join(', ') || 'ingen foran');

                /* ================================================================
                   EN FLATE SOM IKKE GJELDER LENGER ER IKKE TERRENG

                   Dette er den farligste feilen i hele nabomaskineriet, fordi
                   utslaget er et TALL og ingenting sier fra. Flatene var nøklet
                   på anleggs-id alene, uten noe som sa hvilken utgave de var
                   laget av – så et anlegg man hadde redigert, eller SLETTET,
                   fortsatte å være bakken de andre gravde fra.
                   ================================================================ */
                if (f && f.size > 1) {
                  /* Flaten må høre til et anlegg som står FORAN det aktive –
                     bare de er terreng for det. Plukket prøven en hvilken som
                     helst flate fra hurtiglageret, kunne den treffe et anlegg
                     som står bak, og da er «flaten overstyrer bakken» usant
                     uten at noe er galt. */
                  /* OG DEN PLUKKES ETTER LISTA, IKKE ETTER HURTIGLAGERET.
                     Her sto den første nøkkelen i `f` som sto foran. Et Map går
                     i den rekkefølgen flatene ble lagt inn, og det avhenger av
                     hva som tilfeldigvis ble regnet om når. Målt, tre kjøringer
                     etter hverandre i samme fane: Lagerplass, Veg, Veg 2 den
                     første gangen, Veg, Lagerplass, Veg 2 de to neste. Prøven
                     redigerte da en tomt den ene gangen og en veg den andre, og
                     påstanden om den nye høyden under, som bare gjelder en
                     tomt, ble prøvd bare av og til. Nå tas tomta foran det
                     aktive når det finnes en, fordi den også gir et tall å
                     måle – ellers den første. */
                  const foran = App._bygdFoer().filter(a => f.has(a.id));
                  const anlA = foran.find(a => a.type === 'tomt') || foran[0];
                  const idA = anlA && anlA.id;
                  const flA = f.get(idA);
                  this.sjekk('  hver ferdig flate bærer nøkkelen til anlegget den kom fra',
                    !!(flA && flA.nokkel), flA ? (flA.nokkel ? 'har nøkkel' : 'INGEN NØKKEL') : '–');
                  if (anlA && flA && flA.nokkel) {
                    const midtX = (flA.minX + flA.maksX) / 2, midtY = (flA.minY + flA.maksY) / 2;
                    const foerZ = App.prosjektterreng().z(midtX, midtY);
                    this.sjekk('    og flaten overstyrer bakken mens den gjelder',
                      Number.isFinite(foerZ), 'z = ' + (foerZ || 0).toFixed(2));

                    /* Rediger anlegget slik brukeren gjør det: rett på
                       `P.anlegg[…]`. Det går aldri gjennom P-setteren, så
                       ingenting annet river bufferet. */
                    const nokkelFoer = flA.nokkel;
                    let angre = null;
                    if (anlA.tomt && anlA.tomt.nivaa && Number.isFinite(anlA.tomt.nivaa.kote)) {
                      angre = anlA.tomt.nivaa.kote;
                      anlA.tomt.nivaa.kote = angre + 3.7;
                    } else if (anlA.mal) {
                      angre = anlA.mal.skjaeringLosmasse;
                      anlA.mal.skjaeringLosmasse = (angre || 1) + 0.53;
                    }
                    const etterZ = App.prosjektterreng().z(midtX, midtY);
                    /* ET REDIGERT ANLEGG SKAL ALDRI VÆRE FORELDET TERRENG.
                       Kravet var at flaten skulle FORSVINNE når naboen ble
                       redigert. Det var riktig så lenge flaten bare kunne
                       bygges av 3D-modellen: da var «borte» det eneste
                       alternativet til «feil». Nå bygger beregningen den selv –
                       se `ferdigflateForTomt` – så den kan være à jour i
                       stedet, og det er et bedre svar enn å være borte.

                       Kravet er derfor det det hele tiden handlet om: flaten
                       skal ikke ligge igjen med den GAMLE høyden. En tomt
                       bygges om og følger den nye koten; en veg har ingen slik
                       bygger ennå og faller tilbake til rå mark. Begge er
                       riktige; det tredje – å bli stående på det gamle – er
                       det som ikke går an. */
                    const erTomt9 = anlA.type === 'tomt';
                    if (erTomt9) {
                      this.naer('    et REDIGERT naboanlegg følger den nye høyden',
                        etterZ - foerZ, 3.7, 0.25);
                    }
                    /* KRAVET ER AT FLATEN IKKE ER DEN GAMLE – ikke at høyden
                       flyttet seg et halvt metertall.

                       Her sto to grener: en tomt skulle følge den nye koten, en
                       VEG skulle forsvinne, «fordi en veg ikke har noen slik
                       bygger ennå». Det stemmer ikke lenger – `ferdigflateForVeg`
                       finnes, og vegen bygges om som tomta. Og den felles
                       påstanden krevde at høyden flyttet seg over en halv meter,
                       som er feil mål på en veg: redigeringen her endrer
                       skråningshelningen, og midt på vegens egen flate ligger
                       nivået fast på lengdeprofilen uansett hva skråningen gjør.
                       Målt: 102,43 → 102,45. Flaten VAR bygget om; prøven så
                       etter feil bevis og kalte det en feil.

                       Beviset er nøkkelen: står flaten igjen, må den bære
                       nøkkelen til anlegget slik det er NÅ. Da fanges nettopp
                       den feilen dette handler om – en flate fra før
                       redigeringen som fortsatt brukes som terreng – og den
                       fanges for begge anleggstyper og for enhver redigering,
                       stor eller liten. */
                    const naa9 = App._ferdigflater.get(idA);
                    this.sjekk('      og den står ALDRI igjen med den gamle høyden',
                      !naa9 || (naa9.nokkel && naa9.nokkel !== nokkelFoer
                        && naa9.nokkel === Tegner3d._fullnokkel(anlA)),
                      !naa9 ? 'falt tilbake til rå mark'
                        : (naa9.nokkel === nokkelFoer ? 'GAMMEL flate står igjen'
                          : 'bygget om, men nøkkelen stemmer ikke med anlegget'));
                    /* Merknaden skal si det som gjelder NÅ. Er naboen fortsatt
                       terreng, skal den nevnes; er den falt bort, skal den ikke. */
                    /* SPØR FRA ET ANLEGG SOM RØRER NABOEN, OG HOLD SVARET MOT DET
                       MERKNADEN SELV GÅR ETTER.
                       Her sto `nevnt9 === App._ferdigflater.has(idA)`, spurt fra
                       det anlegget bolken peker på. Det var to ulike spørsmål:
                       merknaden nevner bare naboer som står i `_naboflater()` OG
                       rører det aktive anleggets `_mittOmraade()`, mens
                       hurtiglageret bare sier at en flate finnes. Og det aktive
                       er pekt på uten å regnes om – se over – så fotavtrykket ble
                       målt med linja og profilene til vegen man kom fra. Målt i
                       meter fra prøvens nullpunkt: [-10, -10, 108, 308], Vegs
                       eget. Veg rørte det, Lagerplass gjorde det ikke, og den
                       som tilfeldigvis lå først i hurtiglageret, avgjorde om
                       prøven ble rød.

                       Å regne om er ikke nok. Med sin egen linje rører Veg 2 ingen
                       av dem foran seg (fotavtrykk [212, 44, 319, 321]), merknaden
                       tier om begge, og prøven ville blitt grønn uten å ha prøvd
                       noe. Derfor spørres det fra en prøvetomt som dekker naboens
                       flate og står sist i lista. En tomts fotavtrykk er omrisset
                       selv, ikke noe som må regnes først, så det er det samme hver
                       gang – og naboen rører den, så svaret kan bli begge deler. */
                    const ser9 = App.nyttAnlegg('tomt', '__ser_naboen');
                    ser9.tomt.punkter = [[flA.minX, flA.minY], [flA.maksX, flA.minY],
                      [flA.maksX, flA.maksY], [flA.minX, flA.maksY]]
                      .map(([x, y]) => { const g = Geo.fraUtm(x, y, App.sone); return { lat: g.lat, lon: g.lon }; });
                    const aktivt9 = App.P.aktivt;
                    const res9 = { merknader: [], sum: {} };
                    let brukt9 = new Map(), mitt9 = null;
                    App.P.anlegg.push(ser9);
                    App.P.aktivt = ser9.id;
                    try {
                      App.naboMerknad(res9);
                      brukt9 = App._naboflater();
                      mitt9 = App._mittOmraade();
                    } finally {
                      App.P.aktivt = aktivt9;
                      App.P.anlegg.splice(App.P.anlegg.indexOf(ser9), 1);
                    }
                    // samme prøve som i `naboMerknad`: randboksen mot fotavtrykket
                    const roerer9 = fl => !!fl && (!mitt9 || !(fl.minX > mitt9.maksX
                      || fl.maksX < mitt9.minX || fl.minY > mitt9.maksY || fl.maksY < mitt9.minY));
                    this.sjekk('      og prøvetomta rører naboen – ellers prøver merknaden ingenting',
                      !!mitt9 && roerer9(flA), mitt9 ? 'rører ikke' : 'fikk intet fotavtrykk');
                    const nevnt9 = res9.merknader.some(q => q.type === 'naboanlegg'
                      && q.tekst.indexOf(anlA.navn || anlA.type) >= 0);
                    const gjelder9 = brukt9.has(idA) && roerer9(brukt9.get(idA));
                    this.sjekk('      og merknaden sier det som gjelder nå',
                      nevnt9 === gjelder9,
                      (nevnt9 ? 'nevner naboen' : 'nevner den ikke') + ', men den '
                      + (brukt9.has(idA) ? (gjelder9 ? 'er terreng og rører' : 'er terreng, rører ikke')
                        : 'er falt bort'));
                    // legg tilbake
                    if (anlA.tomt && anlA.tomt.nivaa && angre != null) anlA.tomt.nivaa.kote = angre;
                    else if (anlA.mal && angre != null) anlA.mal.skjaeringLosmasse = angre;
                    App._ferdigflater.set(idA, flA);
                    flA.nokkel = nokkelFoer;
                  }

                  /* ================================================================
                     TVERRSNITTSVINDUET SKAL IKKE KORTE NED TERRENGET

                     `v3_vindu` viser et utsnitt av vegen rundt tverrsnittet man
                     står i. Det er en VISNING. Men flaten som legges inn som
                     terreng for de andre anleggene ble bygd av det samme
                     gitteret, så med vinduet på ble bare den strekningen
                     registrert som ferdig bygd. Målt: flaten falt fra 50 × 104 m
                     til 28 × 28 m. En nabotomt utenfor utsnittet regnet da mot
                     rå mark – mens merknaden sa at den var regnet mot vegens
                     ferdige nivå.
                     ================================================================ */
                  {
                    const e6 = App.erTomt() ? Tomt3d : Veg3d;
                    const foerV6 = e6.vindu;
                    const areal = fl => (fl ? (fl.maksX - fl.minX) * (fl.maksY - fl.minY) : 0);
                    /* KALLER PROGRAMMETS EGEN FORHOLDSREGEL, IKKE EN KOPI.
                       Her sto fire linjer med kommentaren «nøyaktig samme
                       forholdsregel som byggFulleAnlegg tar». En kopi kan
                       ikke gå i stykker sammen med originalen: mutasjonsprøve
                       viste at å slå forholdsregelen AV i `byggFulleAnlegg`
                       ikke ga én eneste rød prøve, fordi prøven målte sin
                       egen kopi. Den er nå ett navn – `Tegner3d._utenVindu` –
                       og prøven kaller det samme som programmet. */
                    const bygg = () => Tegner3d._utenVindu(e6, () => {
                      const g6 = e6._gitter(1);
                      return g6 ? App.ferdigflateAv(g6, 1) : null;
                    });
                    const utanVindu = (() => {
                      e6.vindu = 0; e6._gitterFor = null;
                      const g6 = e6._gitter(1);
                      return g6 ? App.ferdigflateAv(g6, 1) : null;
                    })();
                    e6.vindu = 30; e6._gitterFor = null;
                    const medVindu = bygg();
                    /* Og hva det ville blitt UTEN forholdsregelen – det pinner
                       hva rettingen er verdt, uten noen magisk terskel. */
                    const utan = (() => {
                      const g6 = e6._gitter(1);
                      return g6 ? App.ferdigflateAv(g6, 1) : null;
                    })();
                    e6.vindu = foerV6; e6._gitterFor = null;
                    /* «ELLER SÅ ER DET INGENTING Å MÅLE» ER EN LUKE UT.
                       Begge påstandene sto med `areal(utanVindu) === 0 ||`
                       foran seg. Ble oppsettet aldri til en flate, var de
                       grønne uten å ha målt noe – og nettopp da ville heller
                       ikke mutasjonen blitt fanget. At det FINNES en flate er
                       en egen påstand, ikke et forbehold på de andre. */
                    this.sjekk('  det finnes en ferdigflate å måle vinduet mot',
                      areal(utanVindu) > 0, Math.round(areal(utanVindu)) + ' m²');
                    this.sjekk('  tverrsnittsvinduet korter ikke ned det de andre regner mot',
                      areal(medVindu) > areal(utanVindu) * 0.9,
                      Math.round(areal(medVindu)) + ' m² med vindu på, '
                      + Math.round(areal(utanVindu)) + ' m² uten');
                    this.sjekk('    og uten forholdsregelen ville den blitt kortet ned',
                      areal(utan) < areal(utanVindu) * 0.9,
                      Math.round(areal(utan)) + ' m² – det er feilen som var der');
                  }

                  /* Og et SLETTET anlegg – der finnes ikke engang et navn å
                     melde med, så merknaden tidde og tallet sto. */
                  {
                    const idB = [...App._ferdigflater.keys()].find(k => k !== App.P.aktivt);
                    const anlB = App.P.anlegg.find(x => x.id === idB);
                    if (anlB) {
                      const iB = App.P.anlegg.indexOf(anlB);
                      App.P.anlegg.splice(iB, 1);
                      const staarIgjen = App.prosjektterreng();
                      this.sjekk('  et SLETTET anlegg slutter å være terreng',
                        !App._ryddFerdigflater().has(idB),
                        App._ferdigflater.has(idB) ? 'graver fortsatt fra det' : 'borte');
                      this.sjekk('    og terrenget faller tilbake til rå mark',
                        staarIgjen === App.terreng || !App._ferdigflater.has(idB));
                      App.P.anlegg.splice(iB, 0, anlB);
                    }
                  }
                }

                if (f && f.size) {
                  const terr = App.prosjektterreng();
                  this.sjekk('    og terrenget beregningen får er ENDRET av dem',
                    terr !== App.terreng, terr === App.terreng ? 'rått' : 'endret');

                  /* Flaten skal bare overstyre der anlegget FAKTISK har endret
                     bakken. Tok den med kontekstringen, byttet man ut
                     høydemodellen med en rasterisering av seg selv, og tallene
                     «endret seg» av ingenting annet enn omprøvingen. */
                  let inne = 0, utanfor = 0;
                  for (const [, fl] of f) {
                    const midtX = (fl.minX + fl.maksX) / 2, midtY = (fl.minY + fl.maksY) / 2;
                    if (Number.isFinite(fl.ved(midtX, midtY))) inne++;
                    if (!Number.isFinite(fl.ved(fl.minX - 60, fl.minY - 60))) utanfor++;
                  }
                  this.sjekk('    flaten svarer inne i inngrepet',
                    inne > 0, inne + ' av ' + f.size);
                  this.sjekk('    og faller gjennom til høydemodellen utenfor',
                    utanfor === f.size, utanfor + ' av ' + f.size);

                  /* Utenfor alle flatene MÅ svaret være nøyaktig det samme som
                     før – ellers har vi flyttet terreng vi ikke skulle røre. */
                  const gA2 = Tomt3d._gitter(1) || Veg3d._gitter(1);
                  let like = 0, ulike = 0;
                  if (gA2) {
                    for (let k2 = 0; k2 < gA2.nb * gA2.nh; k2 += 37) {
                      if (!gA2.finnes[k2]) continue;
                      const x = gA2.wx[k2], y = gA2.wy[k2];
                      let dekt = false;
                      for (const [id, fl] of f) {
                        if (id === App.P.aktivt) continue;
                        if (Number.isFinite(fl.ved(x, y))) { dekt = true; break; }
                      }
                      if (dekt) continue;
                      const a1 = App.terreng.z(x, y), b1 = terr.z(x, y);
                      if (a1 === b1 || (!Number.isFinite(a1) && !Number.isFinite(b1))) like++;
                      else ulike++;
                    }
                  }
                  this.sjekk('    og rører ikke ett eneste punkt utenfor inngrepene',
                    ulike === 0, ulike + ' avvik av ' + (like + ulike) + ' prøvde');
                }

                /* MERKNADEN MÅ STÅ. Et tall som endrer seg med tre hundre
                   kubikk uten et ord er den slags som oppdages på plassen. */
                /* SPØR FRA EN PRØVETOMT, IKKE FRA DET ANLEGGET BOLKEN PEKER PÅ.
                   Her sto at merknaden ble hentet fra `naboMerknad` selv, og at
                   det holdt `App.resultat`, som er fra et annet anlegg, utenfor.
                   Det gjorde det ikke. `naboMerknad` nevner bare naboer som
                   rører det aktive anleggets `_mittOmraade()`, og for en veg
                   leser den `App.linje` og `App.resultat.profiler` – som
                   fortsatt hører til Veg, den som sist ble regnet, for Veg 2 er
                   pekt på uten å regnes om, se over. Målt i meter fra prøvens
                   nullpunkt: fotavtrykket var [-10, -10, 108, 308], Vegs eget.
                   Veg rørte det og ble nevnt, og begge prøvene sto grønne på en
                   linje som ikke var Veg 2 sin.

                   Å regne om er heller ikke svaret. Med sin egen linje rører
                   Veg 2 ingen av dem foran seg – [212, 44, 319, 321] mot Vegs
                   flate [-5, -2, 103, 299] og Lagerplass' [14, 499, 64, 559] –
                   og da tier merknaden, og begge prøvene blir røde uten at noe
                   er galt. Derfor spørres det fra en tomt som dekker den første
                   naboflaten og står sist på lista, med alle de andre foran
                   seg. En tomts fotavtrykk er omrisset pluss søkebredden, ikke
                   noe som må regnes først: [-50, -47, 148, 344]. Den rører Veg,
                   men verken Lagerplass eller Veg 2 ([217, 53, 314, 315]), så
                   «og ingen andre» blir prøvd også. */
                if (App._bygdFoer().length) {
                  /* `_naboflater()` går i listerekkefølge, ikke i hurtiglagerets,
                     så det er den samme naboen som dekkes hver gang. */
                  const flN3 = [...App._naboflater().values()][0];
                  const res3 = { merknader: [], sum: {} };
                  let brukt3 = new Map(), mitt3 = null, foran3 = [];
                  if (flN3) {
                    const ser3 = App.nyttAnlegg('tomt', '__ser_dem_foran');
                    ser3.tomt.punkter = [[flN3.minX, flN3.minY], [flN3.maksX, flN3.minY],
                      [flN3.maksX, flN3.maksY], [flN3.minX, flN3.maksY]]
                      .map(([x, y]) => { const g = Geo.fraUtm(x, y, App.sone); return { lat: g.lat, lon: g.lon }; });
                    const aktivt3 = App.P.aktivt;
                    App.P.anlegg.push(ser3);
                    App.P.aktivt = ser3.id;
                    try {
                      App.naboMerknad(res3);
                      brukt3 = App._naboflater();
                      mitt3 = App._mittOmraade();
                      foran3 = App._bygdFoer();
                    } finally {
                      App.P.aktivt = aktivt3;
                      App.P.anlegg.splice(App.P.anlegg.indexOf(ser3), 1);
                    }
                  }
                  // samme prøve som i `naboMerknad`: randboksen mot fotavtrykket
                  const roerer3 = fl => !!fl && (!mitt3 || !(fl.minX > mitt3.maksX
                    || fl.maksX < mitt3.minX || fl.minY > mitt3.maksY || fl.maksY < mitt3.minY));
                  const navn3 = a => a.navn || a.type;
                  const liste3 = xs => xs.map(navn3).join(', ') || 'ingen';
                  const ventet3 = foran3.filter(a => brukt3.has(a.id) && roerer3(brukt3.get(a.id)));
                  this.sjekk('  og prøvetomta rører minst ett anlegg foran seg – ellers prøver merknaden ingenting',
                    !!mitt3 && ventet3.length > 0,
                    !flN3 ? 'ingen naboflate å dekke' : mitt3 ? 'rører ingen' : 'fikk intet fotavtrykk');
                  /* Merknaden om hva tallene står mot – ikke den om to anlegg som
                     møtes på samme bakke. Den er også 'naboanlegg' og navngir
                     begge, enten de rører prøvetomta eller ikke. */
                  const merknad3 = res3.merknader.find(q => q.type === 'naboanlegg'
                    && q.tekst.startsWith('Regnet mot terrenget'));
                  this.sjekk('  og det står i merknadene at tallene er regnet mot naboene',
                    !!merknad3, JSON.stringify(res3.merknader.map(q => q.type)));
                  /* Lengste navn først, og strøket ut når det er funnet: «Veg»
                     står inne i «Veg 2» og ville ellers telt som nevnt der det
                     bare er Veg 2 som er det. */
                  let rest3 = merknad3 ? merknad3.tekst : '';
                  const nevnt3 = new Set();
                  for (const a of [...foran3].sort((p, q) => navn3(q).length - navn3(p).length)) {
                    if (!rest3.includes(navn3(a))) continue;
                    nevnt3.add(a);
                    rest3 = rest3.split(navn3(a)).join('');
                  }
                  this.sjekk('    og den navngir hvem som bygges først',
                    foran3.every(a => nevnt3.has(a) === ventet3.includes(a)),
                    'nevner ' + liste3(foran3.filter(a => nevnt3.has(a)))
                    + ', mens de som rører prøvetomta, er ' + liste3(ventet3));
                }

                /* TO ANLEGG PÅ SAMME BAKKE ER ENTEN ET MØTE ELLER EN BEGRAVELSE.
                   «De dekker den samme bakken» sier ikke om de møtes pent i en
                   kant eller om det ene er borte inne i det andre – og det er
                   den forskjellen som avgjør om det lar seg bygge. Målt på
                   brukerens eget prosjekt: vegen lå 8,0 m under ferdig nivå på
                   nabotomta. En nybegynner skal ikke måtte se det selv. */
                {
                  const f = App._ferdigflater;
                  if (f && f.size > 1) {
                    /* Konstruer tilfellet: legg en flate rett over en annen,
                       åtte meter høyere. Da MÅ det meldes som ubyggelig. */
                    const par = [...f];
                    const under = par[0][1];
                    const kopi = {
                      minX: under.minX, minY: under.minY, rute: under.rute,
                      nb: under.nb, nh: under.nh, har: under.har, dekt: under.dekt,
                      maksX: under.maksX, maksY: under.maksY,
                      z: Float32Array.from(under.z, v => v + 8),
                      ved: under.ved
                    };
                    const gml = new Map(f);
                    const annen = par.find(q => q[0] !== par[0][0]);
                    f.set(annen[0], kopi);
                    const o = App.overlappendeAnlegg();
                    const dyp = o.length ? Math.abs(o[0].verst) : 0;
                    this.sjekk('  en flate åtte meter over en annen meldes med '
                      + 'høydeforskjellen, ikke bare som «samme bakke»',
                    o.length > 0 && dyp > 7 && dyp < 9, o.length + ' par, verst '
                      + (o.length ? o[0].verst.toFixed(1) : '–') + ' m');
                    const res2 = { merknader: [], sum: {} };
                    App.naboMerknad(res2);
                    this.sjekk('    og det står som UBYGGELIG, ikke som en opplysning',
                      res2.merknader.some(q => q.type === 'ubyggelig'),
                      JSON.stringify(res2.merknader.map(q => q.type)));
                    this.sjekk('    og merknaden sier hva man gjør med det',
                      res2.merknader.some(q => /hev |senk |flytt /.test(q.tekst)));
                    App._ferdigflater = gml;
                  }
                }
              }

              /* VELGE BORT ER IKKE DET SAMME SOM «LOT SEG IKKE TEGNE». */
              const bort = medFull[0];
              if (bort) {
                Tegner3d.settAnleggAv(bort.id, true);
                Veg3d._andreNokkel = null;
                const utan = Veg3d._bakgrunnsgitre();
                this.sjekk('  et anlegg man har valgt bort forsvinner fra scenen',
                  !utan.some(x => x.id === bort.id), utan.map(x => x.navn).join(', '));
                this.sjekk('    og meldes IKKE som «ikke tegnet» – det var jo et valg',
                  !(utan.utelatt || []).some(s => s.indexOf(bort.navn) === 0),
                  JSON.stringify(utan.utelatt || []));
                Tegner3d.settAnleggAv(bort.id, false);
                Veg3d._andreNokkel = null;
                const attende = Veg3d._bakgrunnsgitre();
                this.sjekk('    og kommer tilbake når man velger det inn igjen',
                  attende.some(x => x.id === bort.id));
              }
            }
          }
        } finally {
          Tegner3d.settVisAndre(foerOmfang);
          Veg3d.aktiv = foerVegAktiv; Tomt3d.aktiv = foerTomtAktiv;
          Veg3d._andreNokkel = null;
          Tomt3d._andreNokkel = null;
          Tegner3d._fulle = null;
          Tegner3d._andreAv = null;
          Tegner3d.visAndreknapp();
        }
      }

      /* ================================================================
         SAMLEEKSPORT: alle anleggene i én fil.

         Det som må stemme er ikke at filen blir skrevet – det gjør den
         alltid – men at HVERT anlegg står i den, og at de kan skilles fra
         hverandre etterpå. En samlefil der veg nummer to har overskrevet
         veg nummer én ser ut som en fil med én veg, og det er umulig å se
         forskjell på den og en fil som bare skulle hatt én.
         ================================================================ */
      App.byttAnlegg(v1.id);
      await this.vent(250);
      const forrigeOmfang = App._eksportomfang;
      const gammelNed = Rapport.lastNed;
      const skrevet = {};
      Rapport.lastNed = (n, i) => { skrevet[n] = String(i); };
      try {
        App.settEksportomfang('alle');
        this.sjekk('omfangsbryteren slår inn når prosjektet har flere anlegg',
          App.alleAnlegg() === true);

        await Rapport.eksporterAlle('kof');
        const kof = skrevet[Object.keys(skrevet).find(k => /\.KOF$/.test(k))] || '';
        const pkt = kof.split('\r\n').filter(r => r.startsWith(' 05'));
        const navn = pkt.map(r => r.slice(4, 14).trim());
        this.sjekk('KOF: samlefilen har punkt fra flere anlegg', pkt.length > 0,
          pkt.length + ' punkt');
        this.sjekk('  og ingen to punkt har samme navn – ellers overskriver de hverandre',
          new Set(navn).size === navn.length,
          navn.length - new Set(navn).size + ' navnekollisjoner');
        this.sjekk('  og hvert anlegg har sitt eget merke i punktnavnet',
          new Set(navn.map(n => n[0])).size >= 2,
          [...new Set(navn.map(n => n[0]))].join(''));
        this.sjekk('  og hodet sier hvilket merke som er hvilket anlegg',
          /-05 MERK: [A-Z] = /.test(kof));

        await Rapport.eksporterAlle('landxml');
        const xml = skrevet[Object.keys(skrevet).find(k => /\.xml$/.test(k))] || '';
        const dok = new DOMParser().parseFromString(xml, 'application/xml');
        this.sjekk('LandXML: samlefilen er velformet', !dok.querySelector('parsererror'));
        const modellnavn = [...dok.getElementsByTagName('Alignment')]
          .concat([...dok.getElementsByTagName('Surface')]).map(e => e.getAttribute('name'));
        this.sjekk('  og har flere modeller i seg', modellnavn.length >= 2,
          modellnavn.length + ': ' + modellnavn.join(', '));
        this.sjekk('  med hvert sitt navn – to like navn er én modell for mottakeren',
          new Set(modellnavn).size === modellnavn.length, modellnavn.join(', '));
        this.sjekk('  og ETT koordinatsystem for hele filen',
          dok.getElementsByTagName('CoordinateSystem').length === 1);

        await Rapport.eksporterAlle('sosi');
        const sos = (skrevet[Object.keys(skrevet).find(k => /\.sos$/.test(k))] || '').split('\r\n');
        const nr = sos.filter(r => /^\.(KURVE|FLATE|PUNKT)\s+\d+:/.test(r))
          .map(r => +r.match(/\s(\d+):/)[1]);
        this.sjekk('SOSI: objektnummeret er unikt i HELE filen, ikke per anlegg',
          nr.length > 1 && new Set(nr).size === nr.length,
          nr.length + ' objekt, ' + new Set(nr).size + ' unike');
        this.sjekk('  og hodet har ett .HODE og filen én .SLUTT',
          sos.filter(r => r === '.HODE').length === 1
          && sos.filter(r => r === '.SLUTT').length === 1);

        await Rapport.eksporterAlle('dxf');
        const dxf = (skrevet[Object.keys(skrevet).find(k => /\.dxf$/.test(k))] || '').split('\r\n');
        this.sjekk('DXF: samlefilen har én SECTION og én EOF',
          dxf.filter(r => r === 'SECTION').length === 1 && dxf.filter(r => r === 'EOF').length === 1);
        const lagnavn = new Set();
        for (let i = 0; i < dxf.length - 1; i++) {
          if (dxf[i] === '8' && /^[A-Z]/.test(dxf[i + 1])) lagnavn.add(dxf[i + 1]);
        }
        this.sjekk('  og lagene bærer anleggets navn, så tegneren kan skille dem',
          [...lagnavn].some(l => l.includes('_')), [...lagnavn].slice(0, 4).join(', '));
        this.sjekk('  og ingen lagnavn har tegn R12 ikke godtar',
          [...lagnavn].every(l => /^[A-Z0-9_]+$/.test(l)),
          [...lagnavn].filter(l => !/^[A-Z0-9_]+$/.test(l)).join(', '));

        await Rapport.eksporterAlle('geojson');
        const geo = JSON.parse(skrevet[Object.keys(skrevet).find(k => /\.geojson$/.test(k))] || '{}');
        const merket = (geo.features || []).filter(f => f.properties && f.properties.anlegg);
        this.sjekk('GeoJSON: hvert objekt vet hvilket anlegg det hører til',
          merket.length === (geo.features || []).length && merket.length > 0,
          merket.length + ' av ' + (geo.features || []).length);
        this.sjekk('  og flere anlegg er representert',
          new Set(merket.map(f => f.properties.anlegg)).size >= 2);

        await Rapport.eksporterCsvAlle('stikning');
        const csv = (skrevet[Object.keys(skrevet).find(k => /_alle_stikning\.csv$/.test(k))] || '')
          .split('\r\n');
        const blokker = csv.filter(r => r.startsWith('# ANLEGG:'));
        this.sjekk('CSV: ett avsnitt per anlegg, hvert med sin egen overskrift',
          blokker.length >= 2, blokker.length + ' avsnitt');

        /* ET ANLEGG SOM IKKE KOM MED SKAL SIES FRA OM.
           Rutenettet finnes bare for en tomt. En fil med to av tre anlegg som
           melder «3 av 3» er verre enn en som feiler: den ser komplett ut. */
        await Rapport.eksporterCsvAlle('rutenett');
        const melding = document.getElementById('eksportsvar').textContent;
        this.sjekk('det sies fra når et anlegg ikke kom med i samlefilen',
          /Ikke med/.test(melding) && /av \d+ anlegg/.test(melding), melding.trim().slice(0, 120));

        /* MED ETT ANLEGG FINNES IKKE VALGET. */
        App.settEksportomfang('dette');
        this.sjekk('bryteren kan settes tilbake', App.alleAnlegg() === false);
      } finally {
        Rapport.lastNed = gammelNed;
        App._eksportomfang = forrigeOmfang;
      }

      /* TO ANLEGG MED SAMME ID ER ETT ANLEGG SOM IKKE FINNES. */
      App.P.anlegg[1].id = App.P.anlegg[0].id;
      App.klargjorProsjekt(App.P);
      const ider = new Set(App.P.anlegg.map(a => a.id));
      this.sjekk('like id-er skilles ved åpning – ellers er ett anlegg uoppnåelig',
        ider.size === App.P.anlegg.length, ider.size + ' av ' + App.P.anlegg.length);

      /* SLETTING: det siste kan ikke slettes, og skjemaet skal ikke henge igjen. */
      const antallFoer = App.P.anlegg.length;
      await App.slettAnlegg(App.P.anlegg[App.P.anlegg.length - 1].id);
      await this.vent(300);
      this.sjekk('et anlegg kan slettes', App.P.anlegg.length === antallFoer - 1,
        App.P.anlegg.length + '');
      while (App.P.anlegg.length > 1) {
        await App.slettAnlegg(App.P.anlegg[App.P.anlegg.length - 1].id);
        await this.vent(120);
      }
      await App.slettAnlegg(App.P.anlegg[0].id);
      await this.vent(150);
      this.sjekk('men det siste kan ikke – et prosjekt uten anlegg har ingen aktiv',
        App.P.anlegg.length === 1);
    } catch (e) {
      this.sjekk('flere-anlegg-prøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      App.bekreft = gammelBekreft;
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
      App._terrengnokkel = null;
      App.visAnleggsvelger();
    }
  },

  /**
   * En fil som er eldre enn masseutskiftingen skal regne som alt annet - og si det.
   *
   * Et prosjekt lagret før utskiftingen fins har ingen `utskifting`-nøkkel.
   * Lot man den bli borte, ville gamle og nye prosjekter i samme program regnet
   * to forskjellige svar pa samme terreng, og ingen av dem ville vaert til a
   * stole pa. Sa standardverdien blir staende - men kubikken ENDRER seg, og pa
   * et tilbud som er sendt er ikke det noe man skal finne ut av selv.
   */
  async gamleFilerOgUtskifting() {
    const klar = (mal) => {
      const P = { navn: 'p', ip: [], vip: [], mal };
      App.klargjorProsjekt(P);
      return P;
    };
    /* GAMMEL FIL: nøkkelen mangler. Standardverdien skal bli staende, og det
       skal settes et flagg apningen kan melde fra pa. */
    const g = klar({ renskDybde: 0.2, vegbredde: 4.5 });
    this.sjekk('en fil uten utskifting-nøkkel får den nye modellen',
      g.anlegg[0].mal.utskifting === true, String(g.anlegg[0].mal.utskifting));
    this.sjekk('  og den blir meldt, ikke skjult', g.utskiftingErNy === true,
      String(g.utskiftingErNy));

    /* NY FIL: et valg som er tatt, skal overleve en apning. Ble det overskrevet
       av standardverdien, kunne man ikke skru utskiftingen av i det hele tatt -
       den kom tilbake neste gang fila ble apnet. */
    const n = klar({ renskDybde: 0.2, utskifting: false, maksUtskifting: 2 });
    this.sjekk('et lagret «av» overlever åpningen',
      n.anlegg[0].mal.utskifting === false, String(n.anlegg[0].mal.utskifting));
    this.sjekk('  og grensen som ble lagret også', n.anlegg[0].mal.maksUtskifting === 2,
      String(n.anlegg[0].mal.maksUtskifting));
    this.sjekk('  og da meldes ingenting', n.utskiftingErNy === false,
      String(n.utskiftingErNy));
    this.sjekk('heller ikke når den er lagret PÅ',
      klar({ utskifting: true }).utskiftingErNy === false);

    /* Klargjøringen kjøres to ganger av en import, en prøve, eller hva som helst
       som vil forsikre seg. Andre runde ma gi det samme som første. */
    App.klargjorProsjekt(n);
    this.sjekk('to klargjøringer gir samme svar som én',
      n.anlegg[0].mal.utskifting === false && n.utskiftingErNy === false);

    /* OGSÅ EN TOMT. Den har sin egen mal og sin egen fletting, sa vegens prøve
       sier ingenting om den.

       INGEN `mal` PÅ TOPPNIVÅ HER. Her sto `{ navn, ip, vip, mal: null,
       anlegg: [tomta] }`, og `eier('mal')` er sann ogsa for verdien `null` – sa
       klargjøringen kjente igjen «gammel form», kastet anleggslisten og bygde
       ETT VEGANLEGG av prosjektet. Proven malte da vegmalen, fant `utskifting`
       der, og var grønn uten a ha vaert i naerheten av en tomtemal. */
    const t = { navn: 'p', anlegg: [{ id: 'a1', type: 'tomt',
      mal: { renskDybde: 0.2 }, tomt: { punkter: [], kanter: [] } }], aktivt: 'a1' };
    App.klargjorProsjekt(t);
    this.sjekk('prøven måler faktisk en tomt', t.anlegg.length === 1
      && t.anlegg[0].type === 'tomt', JSON.stringify(t.anlegg.map(a => a.type)));
    this.sjekk('  og en gammel tomt får den nye modellen også',
      t.anlegg[0].mal.utskifting === true && t.anlegg[0].mal.maksUtskifting > 0,
      JSON.stringify({ u: t.anlegg[0].mal.utskifting, m: t.anlegg[0].mal.maksUtskifting }));
    this.sjekk('  og tomtemalen er en TOMTEMAL, ikke vegens',
      'matjordDybde' in t.anlegg[0].mal && !('vegbredde' in t.anlegg[0].mal),
      JSON.stringify({ matjord: 'matjordDybde' in t.anlegg[0].mal,
        vegbredde: 'vegbredde' in t.anlegg[0].mal }));
    this.sjekk('  og tomta melder fra den også', t.utskiftingErNy === true,
      String(t.utskiftingErNy));

    /* FLAGGET HØRER TIL ÅPNINGEN, IKKE TIL FILA.
       Ble det lagret, ville det kommet tilbake neste gang - og `eier('mal')`-
       sjekken i klargjøringen viser hva et uventet felt pa prosjektet kan
       koste. Det skal ikke vaere med i `JSON.stringify`. */
    this.sjekk('flagget blir ikke lagret i fila',
      !('utskiftingErNy' in JSON.parse(JSON.stringify(g))) && g.utskiftingErNy === true,
      JSON.stringify(Object.keys(JSON.parse(JSON.stringify(g)))));
  },

  /* ÉTT UTTRYKK, OGSÅ I DET NETTLESEREN TEGNER SELV.
     Brukeren meldte «lette hvite dragdown bokser». Årsaken var ikke én regel,
     men at nettleseren aldri fikk vite at sida er mørk: uten `color-scheme`
     tegner den nedtrekkslistene, rullefeltene og avkrysningene lyse, og et
     nedtrekk bygd i JS uten `.felt` eller `.minivalg` fikk ingen stil i det
     hele tatt. */
  async utseende() {
    const rot = getComputedStyle(document.documentElement);
    const lys = matchMedia('(prefers-color-scheme: light)').matches;
    this.sjekk('nettleseren får vite fargeskjemaet', (rot.colorScheme || '').includes(lys ? 'light' : 'dark'),
      rot.colorScheme || '(ingen)');
    const hvit = /^rgb\(255, 255, 255\)$/;
    const lyse = [], runde = [];
    for (const e of document.querySelectorAll('select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, button')) {
      if (!e.offsetParent) continue;
      if (e.closest('.leaflet-control, .testresultat')) continue;
      const s = getComputedStyle(e);
      if (!lys && hvit.test(s.backgroundColor)) lyse.push(e.id || e.className || e.tagName);
      if (parseFloat(s.borderTopLeftRadius) > 0) runde.push(e.id || e.className || e.tagName);
    }
    this.sjekk('ingen hvite felt i mørk modus', lyse.length === 0, lyse.slice(0, 5).join(', ') || 'ingen');
    this.sjekk('ingen runde hjørner', runde.length === 0, runde.slice(0, 5).join(', ') || 'ingen');
    const s = document.createElement('select');
    s.innerHTML = '<option>a</option>';
    document.querySelector('.sidepanel').appendChild(s);
    const st = getComputedStyle(s);
    this.sjekk('et nytt nedtrekk uten klasse får HM-stilen',
      parseFloat(st.borderTopWidth) >= 1.5 && !hvit.test(st.backgroundColor) && st.borderTopLeftRadius === '0px',
      st.borderTopWidth + ' ' + st.backgroundColor + ' ' + st.borderTopLeftRadius);
    s.remove();

    /* NAVNET ER HM GRUNNLAG. «Massekalk» sa masseberegning, og appen er nå
       veg, tomt, rør, grøft, stikning og 3D. Logoen er HM; ordet ved siden
       av er appens navn. Lagringsnøklene heter fortsatt massekalk.* – de er
       ikke et navn, de er adressen til prosjektene folk har lagret. */
    this.sjekk('fanen heter HM Grunnlag', document.title.startsWith('HM Grunnlag'), document.title);
    const merke = document.querySelector('.merke .navn');
    this.sjekk('merket sier Grunnlag', !!merke && merke.textContent.trim() === 'Grunnlag', merke && merke.textContent);
  },

  /* STEG FOR STEG – OG FRITT Å GÅ TILBAKE.
     Brukeren valgte stegene fordi alt føltes kronglete og en ny ikke visste
     hvor man begynner, men sa samtidig: «det må være en metode for å gå
     tilbake og endre underveis, for ofte er vi ikke helt sikre». Derfor prøves
     begge deler: at hvert steg viser sine knapper og bare dem, og at et
     stegbytte aldri låser noe eller endrer noe i prosjektet. */
  async steg() {
    const foer = JSON.stringify(App.P);
    // `offsetParent` er null for alt som er `position: fixed` – som ☰-menyen
    const synlig = e => !!e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null);
    const id = x => document.getElementById(x);
    const knapper = () => [...document.querySelectorAll('#steglinje .stegknapp')];
    const stegIder = () => knapper().map(k => k.dataset.stegId);
    const ny = (type, navn) => {
      App.P = App.nyttProsjekt();
      const a = App.nyttAnlegg(type, navn, App.P.anlegg[0].id);
      App.P.anlegg[0] = a; App.P.aktivt = a.id; delete App.P.ubestemt;
      App.visAnleggsvelger(); App.visAnleggsvalg();
      return a;
    };
    try {
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg();
      await this.vent(60);
      this.sjekk('steglinja er skjult før man har valgt', !synlig(id('steglinje')));
      // stegpanelet står ikke tomt: det sier hvor man begynner
      this.sjekk('    og stegpanelet sier hvor man begynner',
        synlig(id('steghjelp')) && /velg/i.test(id('steghjelp').textContent), id('steghjelp').textContent);
      App.P.stikkpunkter = [{ id: 's1', lat: 58.14, lon: 7.07 }];
      App.visAnleggsvelger(); App.visAnleggsvalg();
      await this.vent(60);
      this.sjekk('Sett ut punkt gir ett steg', JSON.stringify(stegIder()) === '["punkter"]', stegIder().join(','));
      this.sjekk('    og det viser Sett punkt', synlig(id('verktoyStikk')));

      ny('veg', 'Prøveveg');
      await this.vent(60);
      this.sjekk('steglinja vises for en veg', synlig(id('steglinje')));
      this.sjekk('vegen har fem steg', JSON.stringify(stegIder()) === '["linje","hoyder","mal","masser","rapport"]', stegIder().join(','));
      this.sjekk('en ny veg starter i Tegn linje', StegUI.aktivt() === 'linje', StegUI.aktivt());
      this.sjekk('aktivt steg er merket for skjermleseren',
        (knapper().find(k => k.getAttribute('aria-current') === 'step') || {}).dataset?.stegId === 'linje');
      this.sjekk('hjelpelinja sier hva man gjør', (id('steghjelp').textContent || '').length > 20, id('steghjelp').textContent);
      this.sjekk('Tegn senterlinje vises i Tegn linje', synlig(id('verktoyTegn')));
      this.sjekk('Rediger, Mål og Angre står alltid', synlig(id('verktoyFlytt')) && synlig(id('verktoyMaal')) && synlig(id('knappAngre')));
      this.sjekk('«Neste» foreslår Høyder', synlig(id('stegNeste')) && /Høyder/.test(id('stegNeste').textContent), id('stegNeste').textContent);
      const sisteKnapp = knapper()[knapper().length - 1];
      this.sjekk('alle steg kan trykkes', knapper().every(k => !k.disabled));
      sisteKnapp.click();
      await this.vent(60);
      this.sjekk('man kan hoppe rett til Rapport', StegUI.aktivt() === 'rapport', StegUI.aktivt());
      this.sjekk('Tegn senterlinje er borte i Rapport', !synlig(id('verktoyTegn')));
      this.sjekk('Rapport har store knapper for rapport og PDF',
        [...id('stegsnarveier').querySelectorAll('button')].some(b => /Rapport/.test(b.textContent))
        && [...id('stegsnarveier').querySelectorAll('button')].some(b => /PDF/.test(b.textContent)));
      this.sjekk('«Neste» er borte på siste steg', !synlig(id('stegNeste')));
      this.sjekk('et besøkt steg får hake', knapper()[0].classList.contains('besokt'));
      knapper()[0].click();
      await this.vent(40);
      this.sjekk('og man kommer tilbake', StegUI.aktivt() === 'linje');

      /* ET NYTT PROSJEKT STARTER PÅ NYTT. Det første anlegget i hvert nytt
         prosjekt får samme id, og steget ble husket per id – så en ny, tom veg
         åpnet på Rapport, med haker fra prosjektet før. */
      StegUI.tilSteg('rapport');
      const sammeId = App.anlegg().id;
      App.P = App.nyttProsjekt();
      App.tomPaneler();
      const ny2 = App.nyttAnlegg('veg', 'Ny veg', sammeId);
      App.P.anlegg[0] = ny2; App.P.aktivt = ny2.id; delete App.P.ubestemt;
      App.visAnleggsvelger(); App.visAnleggsvalg();
      await this.vent(40);
      this.sjekk('et nytt prosjekt starter i første steg', StegUI.aktivt() === 'linje', StegUI.aktivt());
      this.sjekk('    uten haker fra prosjektet før', !knapper().some(k => k.classList.contains('besokt')));

      /* HVERT STEG MÅ HA NOE Å TRYKKE PÅ. Et steg som bare viser «alltid»-
         raden, er et steg man ikke skjønner hva er til. */
      const tomme = [], trange = [];
      const maal = document.createElement('canvas').getContext('2d');
      const alleSteg = async (type) => {
        for (const s of StegUI.STEG[StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: App.anlegg() })]) {
          StegUI.tilSteg(s.id);
          await this.vent(20);
          const eget = [...document.querySelectorAll('.stegpanel [data-steg]')]
            .filter(e => synlig(e) && e.dataset.steg.split(/\s+/).includes(s.id)).length;
          const snarK = [...id('stegsnarveier').querySelectorAll('button')].filter(synlig);
          const snar = snarK.length;
          if (eget + snar === 0) tomme.push(type + '/' + s.id);
          // ingen knapp i stegpanelet skal være smalere enn teksten sin – samme måling som i `panelhoder`
          for (const e of [...snarK, ...document.querySelectorAll('.stegpanel .verktoyknapp')].filter(synlig)) {
            const st = getComputedStyle(e);
            maal.font = st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
            const plass = e.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)
              - parseFloat(st.borderLeftWidth) - parseFloat(st.borderRightWidth);
            if (maal.measureText(e.textContent.trim()).width > plass + 1) trange.push(type + '/' + s.id + ': ' + e.textContent.trim().slice(0, 20));
          }
        }
      };
      await alleSteg('veg');

      /* STEGBYTTE ENDRER INGENTING. Det er regelen om knapper, ikke
         automatikk: ingen høyde, ingen linje, ingen masse flytter seg fordi
         man ser på et annet steg. */
      const a = App.anlegg();
      a.ip.push({ lat: 58.1412, lon: 7.0705 }, { lat: 58.1420, lon: 7.0720 });
      const anleggFoer = JSON.stringify(a);
      for (const s of StegUI.STEG.veg) { StegUI.tilSteg(s.id); await this.vent(20); }
      this.sjekk('stegbytte endrer ingenting i anlegget', JSON.stringify(App.anlegg()) === anleggFoer);
      StegUI.tilSteg('masser');

      // et røranlegg ved siden av vegen
      const r = App.nyttAnlegg('ror', 'Prøverør');
      App.P.anlegg.push(r);
      App.byttAnlegg(r.id);
      await this.vent(80);
      this.sjekk('rør fra fil har fire steg', JSON.stringify(stegIder()) === '["hent","rett","groft","rapport"]', stegIder().join(','));
      /* SNARVEIENE BYGGES ETTER FANENE. Et anleggsbytte tegnet stegpanelet
         før fanene for den nye typen var vist, og snarveien til en fane som
         ennå var skjult, ble borte. Prøven ser på panelet slik anleggsbyttet
         lot det stå – uten et tilSteg etterpå, som ville tegnet det på nytt. */
      this.sjekk('Hent har snarvei til Koder rett etter anleggsbyttet',
        !!id('stegsnarveier').querySelector('[data-fane="rorkoder"]'), id('stegsnarveier').textContent);
      this.sjekk('bytte anlegg gir gyldig steg', StegUI.STEG.ror.some(s => s.id === StegUI.aktivt()), StegUI.aktivt());
      StegUI.tilSteg('hent');
      await this.vent(30);
      this.sjekk('Importer rør vises i Hent', synlig(id('verktoyRorImport')));
      StegUI.tilSteg('rett');
      await this.vent(30);
      this.sjekk('✂ Bryt vises i Rett opp', synlig(id('verktoyRorBryt')));
      id('verktoyRorBryt').click();
      await this.vent(30);
      const modusFoer = Kart.modus;
      StegUI.tilSteg('groft');
      await this.vent(30);
      this.sjekk('✂ Bryt er borte i Grøft', !synlig(id('verktoyRorBryt')));
      this.sjekk('stegbytte slår av verktøyet', modusFoer !== 'rediger' && Kart.modus === 'rediger', modusFoer + ' → ' + Kart.modus);
      this.sjekk('Grøft på strekning vises i Grøft', synlig(id('verktoyGroftStrekning')));
      /* UTSNITT TIL STIKNING HAR SIN EGEN TILSTAND. Det slår av dra-i-kartet
         og venter på et rektangel; et stegbytte satte bare `Kart.modus`, så
         verktøyet sto på med knappen skjult, og kartet lot seg ikke flytte. */
      StegUI.tilSteg('rapport');
      await this.vent(30);
      id('verktoyUtsnitt').click();
      await this.vent(30);
      const utsnittPaa = StikkutsnittUI._aktiv === true;
      StegUI.tilSteg('rett');
      await this.vent(30);
      this.sjekk('stegbytte slår av Utsnitt til stikning', utsnittPaa && !StikkutsnittUI._aktiv && Kart.kart.dragging.enabled(),
        utsnittPaa + ' → ' + StikkutsnittUI._aktiv);
      await alleSteg('ror');
      App.byttAnlegg(App.P.anlegg[0].id);
      await this.vent(80);
      this.sjekk('tilbake på vegen står man der man var', StegUI.aktivt() === 'masser', StegUI.aktivt());

      // Makin: punktene er låst, og det er Makin-knappen som henter
      const m = App.nyttAnlegg('ror', 'Prøve-Makin');
      m.ror.makin = { prosjekt: 'prove' };
      App.P.anlegg.push(m);
      App.byttAnlegg(m.id);
      StegUI.tilSteg('hent');
      await this.vent(60);
      this.sjekk('Makin-anlegget henter med Makin-knappen', synlig(id('verktoyRorMakin')) && !synlig(id('verktoyRorImport')));

      for (const [type, navn] of [['rorplan', 'Prøveplan'], ['rorskisse', 'Prøveskisse'], ['tomt', 'Prøvetomt'], ['tin', 'Prøveterreng']]) {
        const x = App.nyttAnlegg(type, navn);
        App.P.anlegg.push(x);
        App.byttAnlegg(x.id);
        await this.vent(60);
        await alleSteg(type);
      }
      this.sjekk('hvert steg har minst ett synlig verktøy eller en snarvei', tomme.length === 0, tomme.join(', ') || 'alle har');
      this.sjekk('ingen knapp i stegpanelet er smalere enn teksten', trange.length === 0, trange.slice(0, 4).join(', ') || 'alle har plass');

      // ☰-menyen
      id('knappMeny').click();
      await this.vent(40);
      this.sjekk('☰ åpner menyen, og Rapport ligger der', synlig(id('toppmeny')) && id('toppmeny').contains(id('knappRapport')));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await this.vent(40);
      this.sjekk('Escape lukker menyen', !synlig(id('toppmeny')));

      /* 44 PX I HVERT STEG. Samme måling som i `panelhoder`, men for hvert
         steg, siden hvert steg viser andre knapper. */
      const fForer = document.documentElement.getAttribute('data-peker');
      document.documentElement.setAttribute('data-peker', 'grov');
      const smaa = [];
      try {
        for (const anl of [App.P.anlegg[0], r]) {
          App.byttAnlegg(anl.id);
          await this.vent(60);
          for (const s of StegUI.STEG[StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: anl })]) {
            StegUI.tilSteg(s.id);
            await this.vent(30);
            for (const e of document.querySelectorAll('.stegpanel button, .stegpanel input, .stegpanel select, .stegpanel label, .topp button, .topp input')) {
              if (!synlig(e)) continue;
              if (e.tagName === 'INPUT' && e.type === 'checkbox') continue;
              const b = e.getBoundingClientRect();
              if (b.width < 2 || b.height < 2) continue;
              if (b.height < 43.5 || b.width < 43.5) smaa.push(s.id + ':' + (e.id || e.className) + ' ' + Math.round(b.width) + '×' + Math.round(b.height));
            }
          }
        }
      } finally {
        document.documentElement.setAttribute('data-peker', fForer || 'fin');
      }
      this.sjekk('44 px i hvert steg', smaa.length === 0, smaa.slice(0, 5).join(', ') || 'alle er store nok');

      /* PROFILENE LIGGER I EN SKUFF. Den kan felles sammen når man jobber i
         kartet, og steget som handler om profilen åpner den. Et steg som ikke
         gjør det, lar skuffen være slik brukeren satte den. */
      App.byttAnlegg(App.P.anlegg[0].id);
      await this.vent(60);
      const rute = document.querySelector('.rute');
      const kartH = () => document.querySelector('.kartflate').getBoundingClientRect().height;
      StegUI.tilSteg('linje');
      StegUI.skuff(true);
      await this.vent(80);
      const aapen = kartH();
      StegUI.skuff(false);
      await this.vent(80);
      this.sjekk('skuffen kan lukkes', rute.classList.contains('skuff-lukket'));
      this.sjekk('lukket skuff gir kartet plassen', kartH() - aapen >= 100, Math.round(aapen) + ' → ' + Math.round(kartH()) + ' px');
      const hode = document.querySelector('.profilpanel .panelhode');
      this.sjekk('panelhodet står med lukket skuff, på én rad',
        synlig(hode) && hode.getBoundingClientRect().height <= 48, hode && Math.round(hode.getBoundingClientRect().height) + ' px');
      const knapp = document.querySelector('.profilpanel .skuffknapp');
      this.sjekk('hodet har en knapp som åpner skuffen', synlig(knapp) && knapp.getAttribute('aria-expanded') === 'false');
      StegUI.tilSteg('rapport');
      await this.vent(40);
      this.sjekk('et steg uten profil lar skuffen være', rute.classList.contains('skuff-lukket'));
      StegUI.tilSteg('hoyder');
      await this.vent(80);
      this.sjekk('Høyder åpner skuffen', !rute.classList.contains('skuff-lukket'));
      this.sjekk('    og tar fram Høyder-fanen', !!document.querySelector('.fane.aktiv[data-fane="hoyder"]'));
      StegUI.skuff(false);
      document.querySelector('.profilpanel [data-utvid="profil"]').click();
      await this.vent(80);
      this.sjekk('⤢ viser profilen også med lukket skuff',
        synlig(document.querySelector('.profilpanel .panelinnhold, .profilpanel canvas, .profilpanel svg')));
      document.querySelector('.profilpanel [data-utvid="profil"]').click();
      await this.vent(40);
      knapp.click();
      await this.vent(60);
      this.sjekk('knappen i hodet åpner skuffen igjen', !rute.classList.contains('skuff-lukket') && knapp.getAttribute('aria-expanded') === 'true');
    } finally {
      if (typeof StegUI !== 'undefined' && StegUI.skuff) StegUI.skuff(true);
      await this._rorTilbake(foer);
    }
  },

  /* NETTBRETT OG MOBIL. Skjermbildet styres av `html[data-skjerm]`, som
     StegUI setter fra vindusbredden – på samme måte som `data-peker` – så det
     kan tvinges fram her uten å endre vinduet. På en telefon skal kartet ha
     flaten, én ting vises om gangen, og ingenting skal stikke ut til siden. */
  async mobilbilde() {
    const foer = JSON.stringify(App.P);
    const synlig = e => !!e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null);
    const id = x => document.getElementById(x);
    const rute = document.querySelector('.rute');
    const flater = { kart: '.kartpanel', profil: '.profilpanel, .tomtpanel, .rorpanel, .tinpanel', tverr: '.tverrpanel', side: '.sidepanel' };
    const viste = () => Object.keys(flater).filter(n => [...document.querySelectorAll(flater[n])].some(synlig));
    const pekerFoer = document.documentElement.getAttribute('data-peker');
    try {
      App.P = App.nyttProsjekt();
      const v = App.nyttAnlegg('veg', 'Prøveveg', App.P.anlegg[0].id);
      App.P.anlegg[0] = v; App.P.aktivt = v.id; delete App.P.ubestemt;
      const r = App.nyttAnlegg('ror', 'Prøverør');
      App.P.anlegg.push(r);
      App.visAnleggsvelger(); App.visAnleggsvalg();
      for (const skjerm of ['nettbrett', 'mobil']) {
        StegUI.tvingSkjerm(skjerm);
        App.byttAnlegg(v.id);
        StegUI.mobilVis('kart');
        await this.vent(120);
        this.sjekk(skjerm + ': skjermen er satt', document.documentElement.dataset.skjerm === skjerm);
        const kh = document.querySelector('.kartflate').getBoundingClientRect().height;
        this.sjekk(skjerm + ': kartet fyller flaten', kh >= 0.6 * innerHeight - 160, Math.round(kh) + ' av ' + innerHeight + ' px');
        this.sjekk(skjerm + ': én flate om gangen', JSON.stringify(viste()) === '["kart"]', viste().join(','));
        this.sjekk(skjerm + ': mobilbaren vises', synlig(id('mobilbar')));
        const knapper = [...id('mobilbar').querySelectorAll('button')].filter(synlig).map(b => b.dataset.vis);
        this.sjekk(skjerm + ': vegen har Kart, Profil, Tverr og Tall', JSON.stringify(knapper) === '["kart","profil","tverr","side"]', knapper.join(','));
        for (const n of ['profil', 'tverr', 'side']) {
          id('mobilbar').querySelector(`[data-vis="${n}"]`).click();
          await this.vent(60);
          this.sjekk(`${skjerm}: ${n} vises alene`, JSON.stringify(viste()) === JSON.stringify([n]), viste().join(','));
        }
        StegUI.mobilVis('kart');
        App.byttAnlegg(r.id);
        await this.vent(80);
        const rk = [...id('mobilbar').querySelectorAll('button')].filter(synlig).map(b => b.dataset.vis);
        this.sjekk(skjerm + ': rørene har ikke Tverr', JSON.stringify(rk) === '["kart","profil","side"]', rk.join(','));
        StegUI.tilSteg('groft');
        await this.vent(60);
        // Grøft har egne kartverktøy (klikk to punkt) – da blir man stående i kartet
        this.sjekk(skjerm + ': Grøft blir stående i kartet', JSON.stringify(viste()) === '["kart"]', viste().join(','));
        App.byttAnlegg(v.id);
        StegUI.tilSteg('hoyder');
        await this.vent(60);
        this.sjekk(skjerm + ': Høyder viser lengdeprofilen', JSON.stringify(viste()) === '["profil"]', viste().join(','));
        App.byttAnlegg(r.id);
        StegUI.mobilVis('kart');
        StegUI.tilSteg('rett');
        await this.vent(60);
        this.sjekk(skjerm + ': ingenting stikker ut til siden', document.documentElement.scrollWidth <= innerWidth + 1,
          document.documentElement.scrollWidth + ' > ' + innerWidth);
        this.sjekk(skjerm + ': stegets knapper er framme', synlig(id('verktoyRorBryt')));
        this.sjekk(skjerm + ': statuslinja står', synlig(id('statuslinje')));

        // 44 px for alt som synes, i hvert rørsteg
        document.documentElement.setAttribute('data-peker', 'grov');
        const smaa = [];
        for (const s of StegUI.STEG.ror) {
          StegUI.tilSteg(s.id);
          StegUI.mobilVis('kart');
          await this.vent(40);
          for (const e of document.querySelectorAll('.topp button, .topp input, .stegpanel button, .alltidverktoy button, #mobilbar button')) {
            if (!synlig(e)) continue;
            const b = e.getBoundingClientRect();
            if (b.width < 2 || b.height < 2) continue;
            if (b.height < 43.5 || b.width < 43.5) smaa.push(s.id + ':' + (e.id || e.className) + ' ' + Math.round(b.width) + '×' + Math.round(b.height));
          }
        }
        document.documentElement.setAttribute('data-peker', pekerFoer || 'fin');
        this.sjekk(skjerm + ': 44 px for alt som synes', smaa.length === 0, smaa.slice(0, 5).join(', ') || 'alle er store nok');
      }

      // bare telefonen
      StegUI.tvingSkjerm('mobil');
      await this.vent(60);
      const topp = document.querySelector('.topp');
      const linje = id('steglinje');
      const uten = topp.getBoundingClientRect().height - (synlig(linje) ? linje.getBoundingClientRect().height : 0);
      this.sjekk('mobil: toppen er én rad pluss stegene', uten <= 64, Math.round(uten) + ' px');
      this.sjekk('mobil: Lagre ligger i menyen', id('toppmeny').contains(id('knappLagre')));
      // Lagre ligger skjult i ☰ – da må ☰ si fra om noe ikke er lagret
      const prikk = () => { const c = getComputedStyle(id('knappMeny'), '::after').content; return c !== 'none' && c !== 'normal' && c !== ''; };
      const harUlagret = App.harUlagret;
      try {
        App.harUlagret = () => true;
        App.visLagretMerke();
        this.sjekk('mobil: ☰ viser prikken når noe ikke er lagret', prikk());
        App.harUlagret = () => false;
        App.visLagretMerke();
        this.sjekk('    og ikke når alt er lagret', !prikk());
        App.harUlagret = () => true;
        App.visLagretMerke();
        StegUI.tvingSkjerm('pc');
        await this.vent(40);
        // på PC står Lagre selv framme med sin prikk
        this.sjekk('pc: ☰ har ingen prikk', !prikk());
        StegUI.tvingSkjerm('mobil');
        await this.vent(40);
      } finally {
        App.harUlagret = harUlagret;
        App.visLagretMerke();
      }
      this.sjekk('mobil: bare aktivt steg har navn',
        [...linje.querySelectorAll('.stegknapp')].filter(k => synlig(k.querySelector('.stegnavn'))).length === 1);
      this.sjekk('mobil: stegpanelet ligger over kartet, nede',
        getComputedStyle(document.querySelector('.stegpanel')).position === 'absolute');
      // kartets kildetekst skal stå – men ikke oppå knappene i skuffen
      const kilde = document.querySelector('.leaflet-control-attribution');
      const sp = document.querySelector('.stegpanel').getBoundingClientRect();
      const kr = kilde ? kilde.getBoundingClientRect() : null;
      this.sjekk('mobil: kartets kildetekst ligger ikke oppå skuffen',
        !!kr && synlig(kilde) && (kr.bottom <= sp.top || kr.top >= sp.bottom), kr && Math.round(kr.top) + '–' + Math.round(kr.bottom) + ' mot ' + Math.round(sp.top));
      /* MENYER OG KARTPANELER LIGGER ØVERST. Raden med det som alltid trengs,
         lå oppå lagvalget, og bunnskuffen lå oppå menyene – et trykk på den
         nederste raden i en meny traff skuffen. Hvert hjørne av panelet skal
         være panelet selv. */
      const overst = (el) => {
        const b = el.getBoundingClientRect();
        return [[b.left + 6, b.top + 6], [b.right - 6, b.top + 6], [b.left + 6, b.bottom - 6], [b.right - 6, b.bottom - 6]]
          .filter(([x, y]) => y < innerHeight && x < innerWidth)
          .every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      };
      id('kartlagknapp').click();
      await this.vent(60);
      // midt i raden med det som alltid trengs – der den og lagvalget overlapper
      const al = document.querySelector('.alltidverktoy').getBoundingClientRect();
      const kp = id('kartlagpanel').getBoundingClientRect();
      const ky = al.top + al.height / 2, kx = kp.left + kp.width / 2;
      const iRaden = ky > kp.top && ky < kp.bottom;
      this.sjekk('mobil: lagvalget ligger over raden med verktøy', synlig(id('kartlagpanel')) && overst(id('kartlagpanel'))
        && (!iRaden || id('kartlagpanel').contains(document.elementFromPoint(kx, ky))), iRaden ? 'overlapper' : 'overlapper ikke');
      id('kartlagknapp').click();
      await this.vent(40);
      id('knappMeny').click();
      await this.vent(60);
      // på en lav telefon når menyen ned i bunnskuffen – legg den der
      const tm = id('toppmeny');
      tm.style.top = (innerHeight - tm.offsetHeight - 80) + 'px';
      this.sjekk('mobil: ☰-menyen ligger over bunnskuffen', synlig(tm) && overst(tm));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await this.vent(40);
      id('verktoyStikkSkriv').click();
      await this.vent(120);
      const lukk = id('dialogLukk');
      document.documentElement.setAttribute('data-peker', 'grov');
      await this.vent(40);
      const lr = lukk.getBoundingClientRect();
      const over = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
      this.sjekk('mobil: en dialog ligger over alt og kan lukkes', synlig(lukk) && lr.height >= 43.5 && lukk.contains(over),
        Math.round(lr.width) + '×' + Math.round(lr.height));
      document.documentElement.setAttribute('data-peker', pekerFoer || 'fin');
      lukk.click();
      await this.vent(60);

      StegUI.tvingSkjerm('pc');
      await this.vent(60);
      this.sjekk('pc: Lagre er tilbake i toppen', !id('toppmeny').contains(id('knappLagre')) && synlig(id('knappLagre')));
      this.sjekk('pc: mobilbaren er borte', !synlig(id('mobilbar')));
      this.sjekk('pc: kart og profiler står sammen igjen', viste().includes('kart') && viste().includes('profil'), viste().join(','));
    } finally {
      document.documentElement.setAttribute('data-peker', pekerFoer || 'fin');
      if (typeof StegUI !== 'undefined' && StegUI.tvingSkjerm) StegUI.tvingSkjerm(null);
      if (rute) rute.dataset.mobilvis = 'kart';
      const d = document.getElementById('dialog');
      if (d && !d.classList.contains('skjult')) document.getElementById('dialogLukk').click();
      await this._rorTilbake(foer);
    }
  },

  async panelhoder() {
    /* KARTET SKAL IKKE HA HODE I DET HELE TATT.
       Et panelhode er en 40 px stripe over hele bredden som ikke viser noe.
       Over et kart er den unødvendig – det som dekkes kan panoreres fram. En
       graf har ingen slik reserve, og beholder sitt hode.
       Verktøyene lå en stund PÅ kartet; med HM Grunnlag står de i stegpanelet
       ved siden av, ett steg om gangen (se `steg`). */
    this.sjekk('kartet har ikke panelhode',
      !document.querySelector('.kartpanel .panelhode'));
    this.sjekk('stegets verktøy står i stegpanelet, det som alltid trengs på kartet',
      !!document.querySelector('.kartpanel .stegpanel .kartverktoy')
      && !!document.getElementById('verktoyTegn')
      && !document.querySelector('.kartflate .stegverktoy')
      && !!document.querySelector('.kartflate .alltidverktoy #verktoyFlytt'));

    const paneler = [...document.querySelectorAll('.panel')]
      .filter(p => p.offsetParent && p.querySelector('.panelhode'));
    this.sjekk('de andre panelene har hoder å måle', paneler.length >= 2, paneler.length + ' paneler');

    for (const p of paneler) {
      const navn = (p.className.match(/(\w+)panel/) || [])[1] || '?';
      const h = p.querySelector('.panelhode').getBoundingClientRect().height;
      const hele = p.getBoundingClientRect().height;
      /* 44 px er én rad med god klaring. To rader er 68, og det er der det
         begynner å koste tegneflate. */
      this.sjekk(navn + '-hodet er én rad', h <= 48, Math.round(h) + ' px');
      this.sjekk('og tar under en tredel av ' + navn + '-panelet',
        h / hele < 0.34, Math.round(100 * h / hele) + ' %');
    }

    /* INGEN KNAPP SKAL MISTE TEKSTEN SIN.
       Det var det brukeren meldte. En knapp der teksten er bredere enn boksen
       får enten to linjer eller et avkuttet ord, og begge deler ser ut som en
       feil. */
    {
      const maal = document.createElement('canvas').getContext('2d');
      const trange = [];
      for (const e of document.querySelectorAll('.verktoyknapp, .kartknapp, .knapp, .modusknapp')) {
        if (!e.offsetParent) continue;
        const tekst = (e.textContent || '').trim();
        if (!tekst) continue;
        const st = getComputedStyle(e);
        maal.font = st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
        const r = e.getBoundingClientRect();
        const plass = r.width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)
          - parseFloat(st.borderLeftWidth) - parseFloat(st.borderRightWidth);
        if (maal.measureText(tekst).width > plass + 1) {
          trange.push(tekst.slice(0, 18) + ' (' + Math.round(maal.measureText(tekst).width)
            + ' > ' + Math.round(plass) + ')');
        }
      }
      this.sjekk('ingen knapp er smalere enn teksten sin', trange.length === 0,
        trange.slice(0, 4).join(', ') || 'alle har plass');
    }

    /* FELTBILDET: 44 PIKSLER.
       Målt på et nettbrett før dette: 45 av 48 synlige betjeningsflater var
       under 44 px – verktøyknappene 25 px høye, tallfeltene 23, ⤢ 20×18,
       skyveren 16. En finger treffer 8–10 mm. De tre `pointer: coarse`-reglene
       som fantes traff nøyaktig én av de 45.
       Regelen henger på `data-peker` og ikke på en media-spørring nettopp
       fordi den skal kunne prøves her. */
    {
      const foer = document.documentElement.getAttribute('data-peker');
      document.documentElement.setAttribute('data-peker', 'grov');
      await this.vent(120);
      const smaa = [];
      const velg = 'button, input, select, label.kartbrikke, .fane';
      let alle = 0;
      for (const e of document.querySelectorAll(velg)) {
        if (!e.offsetParent) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        alle++;
        if (r.height < 43.5 || r.width < 43.5) {
          smaa.push((e.id || e.className.toString().split(' ')[0]) + ' '
            + Math.round(r.width) + '×' + Math.round(r.height));
        }
      }
      this.sjekk('prøven fant noe å måle', alle >= 20, alle + ' flater');
      this.sjekk('hver betjeningsflate er minst 44 px med finger',
        smaa.length === 0, smaa.slice(0, 5).join(', ') || 'alle er store nok');
      document.documentElement.setAttribute('data-peker', foer || 'fin');
      await this.vent(80);
    }

    /* MAN MÅ KOMME TILBAKE FRA 3D.
       3D-lerretene er `inset: 0`, og de målte fra HELE tverrpanelet –
       panelhodet inkludert. Med 3D på lå de derfor oppå «Snitt»-knappen, og
       veien tilbake til tverrsnittet var ikke klikkbar. Man kunne slå på 3D og
       ikke komme ut igjen. */
    {
      const paa = document.getElementById('vegVis3d');
      const av = document.getElementById('vegVisSnitt');
      if (paa && av && paa.offsetParent) {
        paa.click();
        await this.vent(200);
        const r = av.getBoundingClientRect();
        const truffet = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        this.sjekk('«Snitt»-knappen er klikkbar mens 3D står på',
          truffet === av || av.contains(truffet),
          truffet ? (truffet.id || truffet.tagName) : 'ingenting');
        av.click();
        await this.vent(150);
        this.sjekk('og snittet kommer tilbake',
          !document.getElementById('tverrprofil').classList.contains('skjult'));
      }
    }

    /* AVLESNINGEN SKAL VÆRE LESELIG.
       Den sto i verktøylinja og fikk 240 px av de 465 den trenger – 52 % av
       tallet man blar for å lese var usynlig, og på et nettbrett i portrett
       var 96 % borte. */
    {
      const e = document.getElementById('tverrEtikett');
      this.sjekk('avlesningen ligger ved tegningen, ikke i verktøylinja',
        !!e && !e.closest('.verktoy') && !!e.closest('.tverrinnhold'));
      if (e && e.offsetParent) {
        this.sjekk('og har plass til hele teksten',
          e.scrollWidth <= e.clientWidth + 2,
          e.clientWidth + ' av ' + e.scrollWidth + ' px');
      }
    }

    /* Lagvelgeren på kartet: åtte kontroller som før lå i hodet. */
    {
      const knapp = document.getElementById('kartlagknapp');
      const panel = document.getElementById('kartlagpanel');
      this.sjekk('lagvelgeren ligger på kartet', !!knapp && !!panel
        && document.querySelector('.kartflate').contains(knapp));
      if (knapp && panel) {
        this.sjekk('og er lukket til man ber om den', panel.classList.contains('skjult'));
        knapp.click();
        await this.vent(80);
        this.sjekk('den åpner seg', !panel.classList.contains('skjult'));
        this.sjekk('med alle bakgrunnene og overleggene i seg',
          panel.querySelectorAll('.kartknapp').length >= 3
          && panel.querySelectorAll('.kartbrikke').length >= 3);
        document.body.click();
        await this.vent(80);
        this.sjekk('og lukker seg ved klikk utenfor', panel.classList.contains('skjult'));
      }
    }
  },

  async paneler() {
    const storrelse = () => ({
      kart: document.getElementById('kart').clientHeight,
      profil: document.getElementById('lengdeprofil').clientHeight,
      tverr: document.getElementById('tverrprofil').clientHeight,
      side: document.querySelector('.sidepanel').clientWidth
    });
    const normal = storrelse();
    for (const p of ['kart', 'profil', 'tverr']) {
      document.querySelector(`[data-utvid="${p}"]`).click();
      await this.vent(220);
      const stor = storrelse();
      this.sjekk(`${p} blir stort`, stor[p] > normal[p] * 1.4, `${normal[p]} → ${stor[p]}`);
      document.querySelector(`[data-utvid="${p}"]`).click();
      await this.vent(220);
    }
    const tilbake = storrelse();
    this.sjekk('panelene kommer tilbake til normal',
      ['kart', 'profil', 'tverr', 'side'].every(k => Math.abs(tilbake[k] - normal[k]) < 6),
      JSON.stringify({ normal, tilbake }));

    document.getElementById('knappSidepanel').click();
    await this.vent(220);
    this.sjekk('sidepanelet kan skjules', document.querySelector('.sidepanel').clientWidth === 0);
    document.getElementById('knappSidepanel').click();
    await this.vent(220);
    this.sjekk('og komme tilbake', document.querySelector('.sidepanel').clientWidth > 100);

    for (const f of document.querySelectorAll('.fane')) {
      f.click();
      this.sjekk('fanen ' + f.dataset.fane + ' åpner seg',
        document.getElementById('fane-' + f.dataset.fane).classList.contains('aktiv'));
    }
    document.querySelector('.fane').click();
  },

  /* ---------------- 11b. tomtemodus ---------------- */
  /* ---------------- 14. eksport og rapport i tomtemodus ---------------- */
  /**
   * Sju eksportknapper og to rapportknapper slapp et TOMTEresultat rett inn i
   * kode som forutsetter res.profiler. Utfallet var tre uklassede TypeError-er,
   * tre knapper som gjorde bokstavelig talt ingenting, og – verst – en
   * LandXML-fil på 811 tegn med veglinja fra et tomt veganlegg. En fil som ser
   * ferdig ut er verre enn ingen fil.
   */
  async tomteksport() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const gammelNed = Rapport.lastNed, gammelOpen = window.open;
    const filer = {};
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_eksport';
      App.leggTilAnlegg('tomt');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320;
      const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.tomt.punkter = [[0, 0], [40, 0], [40, 30], [0, 30]]
        .map(([dx, dy]) => ({ lat: lat0 + dLat(dy), lon: lon0 + dLon(dx) }));
      App.P.tomt.kanter = [{ type: 'mur' }, {}, { type: 'fjellvegg' }, {}];
      App.P.tomt.omrissBetyr = 'planum';
      App.P.tomt.nivaa = { modus: 'flat', kote: 206 };

      // terreng som skråner, så både skjæring og fylling finnes
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 207 + (x - s0.x) * 0.06 + (y - s0.y) * 0.04; };
      App._terrengnokkel = null;
      await App.beregnTomt();
      this.sjekk('tomta ble regnet', !!App.resultat && App.resultat.celler > 100);

      Rapport.lastNed = (navn, innhold) => { filer[navn] = String(innhold); };
      const hent = del => filer[Object.keys(filer).find(n => n.includes(del))];

      for (const kall of [() => Rapport.eksporter('kof'), () => Rapport.eksporter('landxml'),
        () => Rapport.eksporter('sosi'), () => Rapport.eksporter('dxf'),
        () => Rapport.eksportStikning(), () => Rapport.eksportMasser(),
        () => Rapport.eksportGeojson(), () => Rapport.eksportRutenett()]) {
        let feil = null;
        try { kall(); } catch (e) { feil = e.message; }
        this.sjekk('eksporten kastet ikke', !feil, feil || '');
      }
      this.sjekk('alle åtte filene ble laget', Object.keys(filer).length === 8,
        Object.keys(filer).join(', '));
      for (const [navn, innhold] of Object.entries(filer)) {
        this.sjekk(`${navn.split('_').pop()} har verken NaN eller undefined`,
          !/NaN|undefined/.test(innhold),
          (innhold.match(/.{0,40}(NaN|undefined).{0,20}/) || [''])[0]);
      }

      const kof = hent('.KOF');
      this.sjekk('KOF har 01-blokka med koordinatsystemet', /^ 01 /m.test(kof));
      this.sjekk('KOF gir ikke to punkt samme navn', (() => {
        const n = kof.split('\r\n').filter(l => l.startsWith(' 05')).map(l => l.slice(4, 14).trim());
        return n.length > 8 && new Set(n).size === n.length;
      })());
      this.sjekk('KOF har både ferdig nivå og planum',
        /FERDIG/.test(kof) && /PLANUM/.test(kof));

      const xml = hent('.xml');
      /* ALDRI <Alignment> for en tomt. Her ble veglinja fra det tomme
         veganlegget skrevet ut - en velformet fil som åpnet uten innsigelser og
         inneholdt null meter av det brukeren regnet på. */
      this.sjekk('LandXML for tomt har flater', /<Surface /.test(xml));
      this.sjekk('LandXML for tomt har INGEN linjeføring', !/<Alignment/.test(xml));
      this.sjekk('LandXML-flatene har trekanter', (xml.match(/<F>/g) || []).length > 100);

      const sos = hent('.sos');
      this.sjekk('SOSI for tomt har en flate', /^\.FLATE/m.test(sos));
      this.sjekk('SOSI er på nivå 4, som .FLATE krever', /SOSI-NIVÅ 4/.test(sos));
      this.sjekk('SOSI deklarerer objektkatalogen', /\.\.OBJEKTKATALOG/.test(sos));
      this.sjekk('SOSI-området står i meter, ikke centimeter', (() => {
        const m = /MIN-NØ (\d+) (\d+)/.exec(sos);
        return m && +m[1] > 6000000 && +m[1] < 8000000;
      })(), (/MIN-NØ .*/.exec(sos) || [''])[0]);
      // i en samlefil med innmålte rør står alt i millimeter: tomtas koordinater er de samme, ganget med ti
      {
        const tall = d => d.rader.filter(l => /^-?\d+ -?\d+ -?\d+$/.test(l)).map(l => l.split(' ').map(Number));
        const cm = tall(Eksport.sosiDelerTomt(App, App.resultat, 1, null)), mm = tall(Eksport.sosiDelerTomt(App, App.resultat, 1, null, 0.001));
        this.sjekk('SOSI for tomt i millimeter: de samme koordinatene, ganget med ti', cm.length > 4 && mm.length === cm.length
          && mm.every((k, i) => k.every((v, j) => Math.abs(v - cm[i][j] * 10) <= 5)), JSON.stringify([cm[0], mm[0]]));
      }

      const dxf = hent('.dxf');
      this.sjekk('DXF har den ferdige flaten', dxf.includes('FERDIG_NIVAA'));
      this.sjekk('DXF har en 2D-kontur som kan skraveres', dxf.includes('FERDIG_NIVAA_2D'));
      this.sjekk('DXF er et helt par-oppsett',
        dxf.split('\r\n').filter(l => l !== '').length % 2 === 0);

      /* ================================================================
         DXF-GEOMETRIEN MÅ VÆRE DEN SAMME SOM I DE ANDRE FILENE

         To feil lå her, begge usynlige i plan og begge fatale for den som
         bruker fila til noe: tomtegrensa sto på kote 0, og med to murkanter
         fikk hver mur alle murene tegnet inn i seg.
         ================================================================ */
      {
        /* Grensa lå på hardkodet z = 0 mens de samme punktene fikk ekte
           planumskote i KOF, SOSI og LandXML. Usynlig ovenfra – men snapper
           man mot laget, eller lager en flate av det, drar geometrien nitti
           meter ned til havflaten.

           TOMTEGRENSE skrives bare når omrisset ER yttergrensa; fikstureringen
           over bruker `planum`, og da finnes laget ikke. Prøven må stille om
           først – ellers leter den etter noe som ikke er der og går grønn på
           at den ikke fant noe. */
        const foerBetyr = App.P.tomt.omrissBetyr;
        App.P.tomt.omrissBetyr = 'yttergrense';
        App._terrengnokkel = null;
        await App.beregnTomt();
        Rapport.eksporter('dxf');   // samme filnavn, saa den blir overskrive
        const dg = hent('.dxf');
        const l = dg.split('\r\n');
        const grense = [];
        for (let i = 0; i < l.length - 1; i++) {
          if (l[i].trim() !== '8' || l[i + 1].trim() !== 'TOMTEGRENSE') continue;
          for (let j = i + 2; j < l.length - 1; j += 2) {
            if (l[j].trim() === '0' && l[j + 1].trim() === 'SEQEND') break;
            if (l[j].trim() === '30') grense.push(Number(l[j + 1]));
          }
          break;
        }
        this.sjekk('DXF: tomtegrensa finnes når omrisset er yttergrensa',
          grense.length > 2, grense.length + ' vertekser');
        this.sjekk('  og den har koter, ikke kote 0',
          grense.length > 0 && grense.every(z => Math.abs(z) > 1),
          grense.length ? 'z = ' + grense.slice(0, 3).map(z => z.toFixed(3)).join(', ') : '–');
        /* Og den skal ligge på PLANUM, som LandXML sier – ikke på ferdig nivå
           og ikke på terrenget. */
        const ob = (App.P.mal.slitelagTykkelse || 0) + (App.P.mal.baerelagTykkelse || 0)
          + (App.P.mal.forsterkningslag || 0) + (App.P.mal.avrettingslag || 0)
          + (App.P.mal.frostsikring || 0);
        const planum = App.P.tomt.nivaa.kote - ob;
        this.sjekk('    og ligger på planum, som i LandXML',
          grense.length > 0 && Math.abs(grense[0] - planum) < 0.01,
          grense.length ? grense[0].toFixed(3) + ' mot ' + planum.toFixed(3) : '–');
        App.P.tomt.omrissBetyr = foerBetyr;
        App._terrengnokkel = null;
        await App.beregnTomt();
      }

      const geo = JSON.parse(hent('.geojson'));
      this.sjekk('GeoJSON har den ferdige flaten',
        geo.features.some(f => f.properties.type === 'ferdig_flate'));
      this.sjekk('GeoJSON oppgir høydereferansen',
        geo.features.filter(f => f.properties.z_ferdig != null)
          .every(f => f.properties.hoydereferanse === 'NN2000'));

      const csv = hent('stikning');
      this.sjekk('stikningsdata for tomt bruker komma som desimaltegn',
        /;\d+,\d/.test(csv) && !/;\d+\.\d/.test(csv));
      this.sjekk('massesammendraget kom, ikke masseoppsett per profil',
        !!hent('massesammendrag'));

      /* Rapportene kastet begge: HTML på res.intervaller, PDF på res.mal. */
      let html = null;
      window.open = () => ({ document: { write: h => html = h, close() { } } });
      let feilHtml = null;
      try { Rapport.apneRapport(); } catch (e) { feilHtml = e.message; }
      this.sjekk('HTML-rapporten kastet ikke i tomtemodus', !feilHtml, feilHtml || '');
      this.sjekk('rapporten handler om tomta', !!html && /Areal/.test(html) && /Massebalanse/.test(html));
      this.sjekk('rapporten inneholder ikke vegtall',
        !!html && !/Veglengde/.test(html) && !/Tverrsnitt/.test(html));
      this.sjekk('ingen NaN i tomterapporten', !!html && !/NaN|undefined/.test(html));

      const bytes = await Pdfrapport.lag(false);
      this.sjekk('PDF-rapporten ble til i tomtemodus', !!bytes && bytes.length > 2000,
        bytes ? bytes.length + ' byte' : 'null');

      /* En eksport som ikke kan gi riktig innhold skal NEKTE med en synlig
         begrunnelse - aldri en fil som ser ferdig ut. */
      /* ================================================================
         TO MURER AV SAMME SLAG

         Fikstureringen over har én `mur` og én `fjellvegg`, og da virker
         M/B-filteret ved et uhell: det er én av hver. Feilen slår først ut
         med TO kanter av samme type – og det er da hver mur fikk alle murene
         tegnet inn i seg, med et sprang tvers over tomta imellom.
         ================================================================ */
      {
        App.P.tomt.kanter = [{ type: 'mur' }, {}, { type: 'mur' }, {}];
        App._terrengnokkel = null;
        await App.beregnTomt();
        Rapport.eksporter('dxf');   // samme filnavn, saa den blir overskrive
        const d2 = hent('.dxf');
        const l = d2.split('\r\n');
        /* Plukk hver POLYLINE på MUR-laget og tell verteksene i den. */
        const murer = [];
        for (let i = 0; i < l.length - 1; i++) {
          if (l[i].trim() !== '0' || l[i + 1].trim() !== 'POLYLINE') continue;
          let lag = null;
          for (let j = i; j < l.length - 1 && j < i + 40; j += 2) {
            if (l[j].trim() === '8') { lag = l[j + 1].trim(); break; }
          }
          if (!/MUR$/.test(lag || '')) continue;
          let n = 0, lengd = 0, forrige = null;
          for (let j = i + 2; j < l.length - 1; j += 2) {
            if (l[j].trim() === '0' && l[j + 1].trim() === 'SEQEND') break;
            if (l[j].trim() === '10') {
              const x = Number(l[j + 1]), y = Number(l[j + 3]);
              if (forrige) lengd += Math.hypot(x - forrige[0], y - forrige[1]);
              forrige = [x, y]; n++;
            }
          }
          murer.push({ n, lengd });
        }
        this.sjekk('DXF: to murkanter gir fire polylinjer, ikke fire kopier av begge',
          murer.length === 4, murer.length + ' polylinjer på MUR-laget');
        const verst = murer.reduce((m, x) => Math.max(m, x.lengd), 0);
        /* Kantene er 40 og 40 m lange. En linje som inneholder begge murene
           måler 140 m, fordi den i tillegg hopper 60 m tvers over tomta. */
        this.sjekk('  og ingen av dem hopper tvers over tomta',
          murer.length > 0 && verst < 60,
          'lengste murlinje ' + verst.toFixed(2) + ' m');
        const flest = murer.reduce((m, x) => Math.max(m, x.n), 0);
        this.sjekk('  og ingen av dem har med den andre murens punkter',
          murer.length > 0 && flest <= 25, 'flest vertekser ' + flest);
        App.P.tomt.kanter = [{ type: 'mur' }, {}, { type: 'fjellvegg' }, {}];
        App._terrengnokkel = null;
        await App.beregnTomt();
      }

      /* ================================================================
         NEKTELSEN MÅ TELLES PÅ NEDLASTINGENE, IKKE PÅ FILNAVNENE

         `filer` har filnavnet som nøkkel, og KOF-navnet er det samme hver
         gang: Lager.filnavn('__test_eksport') + '.KOF'. Ble eksporten kjørt
         om igjen, overskrev den nøkkelen sin i stedet for å legge til en ny,
         så Object.keys(filer).length sto på 8 enten vakta nektet eller skrev
         hele fila på nytt. Påstanden kunne ikke bli rød. Nå telles KALLENE
         til Rapport.lastNed – da fanges også en fil som bare overskriver.

         Og så den nektelsen som faktisk KAN skrive en fil: et resultat som
         ER ferdig regnet, men beskriver noe som ikke lar seg bygge. Der
         nekter ingen filskriver – kofTomt kaster bare når det ikke finnes
         ett eneste 05-punkt, og her finnes det over åtte (se «KOF gir ikke
         to punkt samme navn» over). Den skriver hvert punkt ut, og det er
         nøyaktig fila som «ser ferdig ut»: den åpner i instrumentet uten en
         eneste innsigelse. Vakta i kanEksportere er det eneste som stopper
         den, og ingen prøve har målt den før nå.
         ================================================================ */
      const ferdigRes = App.resultat;
      let nedKall = 0;
      Rapport.lastNed = (navn, innhold) => { nedKall++; filer[navn] = String(innhold); };

      App.resultat = null;
      const foerAntall = Object.keys(filer).length;
      Rapport.eksporter('kof');
      this.sjekk('uten beregning blir det ingen fil',
        nedKall === 0 && Object.keys(filer).length === foerAntall,
        nedKall + ' nedlastinger, ' + Object.keys(filer).length + ' filer');
      this.sjekk('og brukeren får vite hvorfor',
        /Ingen beregning/.test(document.getElementById('eksportsvar').textContent));

      /* Ferdig regnet, men ubyggelig: tallene beskriver ikke noe som kan
         settes ut, og da skal det ikke komme en stikningsfil av dem. */
      App.resultat = ferdigRes;
      App.resultat.ubyggelig = { sider: [1], del: 40,
        tekst: 'Dette lar seg ikke bygge. Skråningen finner ikke bakken.' };
      nedKall = 0;
      Rapport.eksporter('kof');
      this.sjekk('ubyggelig tomt gir heller ingen fil – og den ville blitt skrevet',
        nedKall === 0, nedKall + ' nedlastinger');
      this.sjekk('  og begrunnelsen er den ubyggelige, ikke «Eksporterte …»',
        /lar seg ikke bygge/.test(document.getElementById('eksportsvar').textContent),
        document.getElementById('eksportsvar').textContent.slice(0, 70));
      delete App.resultat.ubyggelig;
    } catch (e) {
      this.sjekk('tomteksporten kom seg gjennom', false, e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      Rapport.lastNed = gammelNed; window.open = gammelOpen;
      App._terrengnokkel = null;
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
    }
  },

  /* ---------------- 15. det som bare gikk galt i tomtemodus ---------------- */
  /**
   * Hele denne testpakka kjørte i vegmodus, og det er nettopp derfor tre feil
   * fikk stå: autolagringen som aldri lagret en tomt, angre som tømte
   * massepanelet, og et fall satt til null som kom tilbake som 2 %.
   */
  async tomterydding() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const gammelLagre = Lager.lagre;
    const felt = document.getElementById('prosjektnavn');
    const gammeltFelt = felt.value;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_tomterydding';
      App.leggTilAnlegg('tomt');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320;
      const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.tomt.punkter = [[0, 0], [40, 0], [40, 30], [0, 30]]
        .map(([x, y]) => ({ lat: lat0 + dLat(y), lon: lon0 + dLon(x) }));
      App.P.tomt.nivaa = { modus: 'flat', kote: 100 };

      /* AUTOLAGRINGEN VAR AV PÅ TOMTER.
         Vakten spurte etter knekkpunkt, og en tomt har ingen – så den
         returnerte alltid tidlig. «Ulagret»-merket på Lagreknappen slo av og på
         som normalt, så det så trygt ut. Trykte man ikke Lagre selv, var alt
         borte ved neste omlasting. */
      this.sjekk('en tomt teller som innhold', App.harInnhold());
      this.sjekk('og som ulagret arbeid', App.harUlagret());
      let lagret = 0;
      Lager.lagre = async (n, d) => { lagret++; return { navn: n, endret: '', data: d }; };
      felt.value = '__test_tomterydding';
      App._aapnetSom = '__test_tomterydding';
      App._lagretSom = null;
      App.autolagringPause--;
      await App.autolagre();
      App.autolagringPause++;
      Lager.lagre = gammelLagre;
      this.sjekk('autolagringen lagrer en tomt', lagret === 1, lagret + ' lagringer');

      /* ET FALL SATT TIL NULL BLE STILLE SKREVET OM TIL 2 %.
         `n.fall || 0.02` i en lesning av et felt som ikke fantes. */
      App.P.tomt.nivaa = { modus: 'fall', kote: 100, fall: 0, fallretning: 90 };
      App.skjemaTilTomt();
      this.sjekk('et fall satt til null blir stående på null',
        App.P.tomt.nivaa.fall === 0, String(App.P.tomt.nivaa.fall));
      this.sjekk('og fallretningen blir ikke rørt',
        App.P.tomt.nivaa.fallretning === 90, String(App.P.tomt.nivaa.fallretning));

      /* ANGRE REGNET ALDRI TOMTA OM.
         Begge veier endte i oppdater(), som er vegveien: for en tomt er P.ip
         tom, resultat ble satt til null, og massepanelet fikk vegteksten
         «Tegn en senterlinje i kartet for å komme i gang» – på et anlegg med
         fire hjørner og lagret kote. */
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = () => 99;
      App.P.tomt.nivaa = { modus: 'flat', kote: 100 };
      App._terrengnokkel = null;
      await App.beregnTomt();
      const foerAngre = App.resultat && App.resultat.sum.fylling;
      this.sjekk('tomta er regnet før vi angrer', foerAngre > 0, String(foerAngre));
      App.merk('prøve: endret kote');
      App.P.tomt.nivaa.kote = 104;
      await App.beregnTomt();
      await App.angre();
      this.sjekk('angre setter koten tilbake', App.P.tomt.nivaa.kote === 100,
        String(App.P.tomt.nivaa.kote));
      this.sjekk('og regner tomta om i stedet for å tømme panelet',
        !!App.resultat && Math.abs(App.resultat.sum.fylling - foerAngre) < 1,
        App.resultat ? App.resultat.sum.fylling.toFixed(2) + ' mot ' + foerAngre : 'resultat er null');
      this.sjekk('massepanelet viser tomta, ikke vegteksten',
        !/Tegn en senterlinje/.test(document.getElementById('massesammendrag').textContent));

      /* SLUKET VAR FERDIG REGNET, MEN KUNNE IKKE VELGES.
         Beregningen, HTML-rapporten og PDF-en hadde alle sin sluk-gren, men
         ingenting skrev noen gang `nivaa.punkt`, og modusen sto ikke i
         velgeren. En grusplass med sluk måtte legges som «flat». */
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = () => 100;
      App.P.tomt.nivaa = { modus: 'flat', kote: 100 };
      App._terrengnokkel = null;
      await App.beregnTomt();
      const flatVolum = App.resultat.sum.fylling;
      App.visFane('tomthoyde');
      const velger = document.getElementById('th_modus');
      this.sjekk('velgeren tilbyr bare modusene motoren kan',
        [...velger.options].map(o => o.value).join(',') === Object.keys(Tomt.Nivaamoduser).join(','),
        [...velger.options].map(o => o.value).join(','));
      App.P.tomt.nivaa = { modus: 'sluk', kote: 100, fall: 0.03, punkt: null };
      App.tomthoydeTilSkjema();
      this.sjekk('et sluk som ikke er satt sier fra',
        /ikke satt/.test(document.getElementById('fane-tomthoyde').textContent));
      const slukknapp = document.getElementById('th_settSluk');
      this.sjekk('og det finnes en knapp for å sette det', !!slukknapp);
      slukknapp.onclick();
      this.sjekk('knappen setter kartet i sluk-modus', Kart.modus === 'settSluk', Kart.modus);
      Kart.klikk({ latlng: { lat: lat0 + dLat(15), lng: lon0 + dLon(20) } });
      await this.vent(400);
      this.sjekk('kartklikket setter sluket', !!App.P.tomt.nivaa.punkt
        && Number.isFinite(App.P.tomt.nivaa.punkt.lat));
      this.sjekk('og slipper kartet tilbake til rediger', Kart.modus === 'rediger', Kart.modus);
      this.sjekk('sluket endrer volumet – modusen virker',
        Math.abs(App.resultat.sum.fylling - flatVolum) > 1,
        App.resultat.sum.fylling.toFixed(1) + ' mot ' + flatVolum.toFixed(1));

      /* En modus motoren ikke kjenner ga en helt flat flate uten et ord om det.
         Lista lovet ni former, motoren kunne tre. */
      App.P.tomt.nivaa = { modus: 'takfall', kote: 100 };
      App._terrengnokkel = null;
      await App.beregnTomt();
      this.sjekk('en ukjent nivåmodus blir meldt, ikke stilltiende flat',
        (App.resultat.merknader || []).some(m => m.type === 'nivaa'));

      /* BAKKEFAKTOREN BLE HENTET FRA VEGENS MIDTPUNKT.
         `bakkefaktor()` leste `this.linje` – veglinja. På en tomt betydde det
         ett av to, og begge var gale: uten veglinje i prosjektet ble faktoren
         1 og korreksjonen falt stille bort, med veglinje ble den regnet der
         VEGEN ligger og brukt på tomta. Samme tomt ga 903 m³ med en veglinje i
         prosjektet og 904 m³ uten. */
      const utenVeg = App.bakkefaktor();
      App.P.anlegg[0].ip = [
        { lat: lat0 + dLat(4000), lon: lon0 + dLon(4000), r: 0 },
        { lat: lat0 + dLat(4300), lon: lon0 + dLon(4300), r: 0 }
      ];
      App.byggLinje();
      const medVeg = App.bakkefaktor();
      this.sjekk('bakkefaktoren for tomta er ikke 1 når korreksjonen er på',
        Math.abs(utenVeg - 1) > 1e-9, String(utenVeg));
      this.sjekk('og den endrer seg ikke av at prosjektet har en veg et annet sted',
        Math.abs(medVeg - utenVeg) < 1e-12, medVeg + ' mot ' + utenVeg);
      App.P.anlegg[0].ip = [];
      App.byggLinje();

      /* FORKLARING-FANEN BLE ALDRI FYLT.
         En egen kopi av faneklikket manglet linja som kaller Forklaring.vis(),
         så 235 linjer tegnforklaring hadde aldri vært vist for en bruker. */
      document.querySelector('.fane[data-fane="forklaring"]').click();
      const boks = document.getElementById('fane-forklaring');
      this.sjekk('Forklaring-fanen blir fylt når man klikker på den',
        !!boks && boks.textContent.trim().length > 500,
        boks ? boks.textContent.trim().length + ' tegn' : 'fant ikke fanen');
      document.querySelector('.fane[data-fane="masser"]').click();
    } catch (e) {
      this.sjekk('tomteryddingen kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      Lager.lagre = gammelLagre;
      felt.value = gammeltFelt;
      try { await Lager.slett('__test_tomterydding'); } catch (e) { /* fantes ikke */ }
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
      App._terrengnokkel = null;
      App._lagretSom = null;
    }
  },

  /* ---------------- 16. tomta i tre dimensjoner ---------------- */
  /**
   * 3D-visningen er en ekstrafunksjon: snittet og kartet skal være uendret.
   * Den farligste feilen her er ikke at det ser stygt ut – det ser man – men at
   * fortegnet i projeksjonen er snudd. Da ser modellen helt troverdig ut, den
   * viser bare skjæring der det er fylling.
   */
  /**
   * DEN HVITE STREKEN SKAL IKKE FLY.
   *
   * Brukeren sa det slik: «se her på tomt føler streken flyr over». Ferdig
   * nivå-streken lå over toppen av det som var farget, med et svart gap under
   * seg. Målt på en flat tomt kote 97 med standardmalen: toppen av den grønne
   * fyllingen på y = 189, den hvite streken på y = 178 – elleve piksler, som er
   * nøyaktig de 0,55 m overbygning som ingenting tegnet.
   *
   * Prøven leser av LERRETET, ikke koden: den fanger fyllbanene, skjærer dem
   * med en loddrett linje midt inne på tomta, og regner pikslene tilbake til
   * meter med snittets egen skala. Fasiten er `zN` og `zJord` fra snittet, som
   * kommer en annen vei enn tegningen gjør.
   */
  async tomtsnittOverbygning() {
    const app = App;
    const foer = JSON.stringify(app.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const c = document.getElementById('tomtprofil').getContext('2d');
    const gB = c.beginPath.bind(c), gM = c.moveTo.bind(c), gL = c.lineTo.bind(c);
    const gS = c.stroke.bind(c), gF = c.fill.bind(c), gT = c.fillText.bind(c);
    try {
      const x0 = 430000, y0 = 6460000;
      Terreng.prototype.z = function (x, y) { return 100 - (y - y0) * 0.18; };
      Terreng.prototype.dekning = function () { return 1; };
      Terreng.prototype.lastOmraade = async function () { return true; };
      const pkt = (dx, dy) => {
        const q = Geo.fraUtm(x0 + dx, y0 + dy, app.sone);
        return { lat: q.lat, lon: q.lon };
      };
      app.P.anlegg = [{ id: 'tsnitt', type: 'tomt', navn: 'Tomta', ip: [], vip: [],
        tverrfall: [], plasser: [],
        mal: Object.assign({}, Tomt.StandardTomtemal),
        tomt: Object.assign(Tomt.nyTomt(), {
          punkter: [[0, 0], [40, 0], [40, 30], [0, 30]].map(([a, b]) => pkt(a, b)),
          kanter: [], nivaa: { modus: 'flat', kote: 97 } }) }];
      app.P.aktivt = 'tsnitt';
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app._terrengnokkel = '';
      /* ARBEIDSBILDET MÅ FAKTISK STÅ I TOMTEMODUS.
         Uten dette er lerretet skjult, `clientWidth` er null, og `tegn()`
         maler ingenting – prøven ville da målt et tomt lerret og meldt at
         båndet manglet, uansett hvor riktig koden var. Derfor står det en
         påstand om selve lerretet under, før noe annet måles. */
      app.visAnleggsvelger();
      await app.beregnTomt();
      await this.vent(200);
      this.sjekk('tomtsnittet har et lerret å tegne på',
        c.canvas.clientWidth > 50 && c.canvas.clientHeight > 40,
        `${c.canvas.clientWidth} × ${c.canvas.clientHeight} px`);
      if (!(c.canvas.clientWidth > 50 && c.canvas.clientHeight > 40)) return;

      /* Fang det som males. `bane()` i tomtsnittet starter fyllbaner med
         `lineTo` rett etter `beginPath()` – uten moveTo – så moveTo/lineTo
         alene blander fyll og strek. Derfor hookes beginPath også. */
      let bane = [], fylt = [], strekt = [], tekst = [];
      const mal = () => {
        c.beginPath = function () { bane = []; return gB(); };
        c.moveTo = function (x, y) { bane.push([x, y]); return gM(x, y); };
        c.lineTo = function (x, y) { bane.push([x, y]); return gL(x, y); };
        c.fill = function () { if (bane.length > 2) fylt.push({ farge: c.fillStyle, p: bane.slice() }); return gF(); };
        c.stroke = function () { if (bane.length > 1) strekt.push({ farge: c.strokeStyle, p: bane.slice() }); return gS(); };
        c.fillText = function (t, x, y) { tekst.push(String(t)); return gT(t, x, y); };
      };
      const av = () => { c.beginPath = gB; c.moveTo = gM; c.lineTo = gL; c.fill = gF; c.stroke = gS; c.fillText = gT; };
      const tegnOgMaal = () => {
        bane = []; fylt = []; strekt = []; tekst = [];
        mal();
        let kastet = null;
        try { Tomteprofil.tegn(); } catch (e) { kastet = e.message; } finally { av(); }
        return kastet;
      };

      const kastet = tegnOgMaal();
      this.sjekk('tomtsnittet tegner uten å kaste', !kastet, kastet || '');
      if (kastet) return;

      const s = Tomteprofil.snitt();
      const omr = Tomteprofil._omrade(s, c.canvas.clientWidth, c.canvas.clientHeight);
      const inne = s.punkt.filter(q => q.inne && q.zN != null && q.zJord != null);
      this.sjekk('tomta finnes i snittet', inne.length > 4, inne.length + ' punkt');
      this.sjekk('  og den har en overbygning å tegne', s.ob > 0.2, s.ob + ' m');
      if (!(inne.length > 4 && s.ob > 0.2)) return;

      /* ================================================================
         HØYDEN OG BREDDEN MÅ HENGE SAMMEN.

         X fylte hele bredden og Y hele høyden, hver for seg. Målt på en
         tomt på 80 × 60 m i et panel på 645 × 260: 4,84 piksler per meter
         vannrett mot 29,15 loddrett – seks gangers overdrivelse. En
         fyllingsskråning på 1:2 er 26,6 grader og ble tegnet som 71,6.
         Tilbakemeldingen var «ser alt for bratt ut», og tallene var riktige
         hele veien – det var bildet som løy.

         Prøven måler FORHOLDET mellom de to målestokkene, ikke hver for
         seg. Et tak på to er ikke det samme som ingen overdrivelse: en tomt
         er flat og brei, og i ren målestokk blir snittet noen få piksler
         høyt. Men seks er det ikke, og det som overdrives skal stå skrevet
         på tegningen.
         ================================================================ */
      {
        /* PRØVEN MÅ KJØRES PÅ DET SNITTET SOM FAKTISK VAR GALT.
           Her sto den samme målingen på tomta i denne prøven – 40 × 30 m.
           Den havner under to ganger helt av seg selv, også med den gamle
           koden, så prøven var grønn i begge tilfeller. Mutasjonsprøven
           avslørte det: bare selvmotsigelsen under ble rød.
           Den meldte feilen gjaldt en BREI OG FLAT tomt. Snittet bygges
           derfor for hånd, med de målene som ble rapportert, så tallet
           verken avhenger av panelstørrelsen eller av terrenget i scenen
           over. Med uavhengige målestokker gir dette over fem ganger. */
        const punkt = [];
        for (let d = 0; d <= 120; d += 1) {
          const z = 96 + 7.5 * (d / 120);
          punkt.push({ d, zT: z, zF: null, zN: z, zJord: z, zTrau: null });
        }
        const flat = Tomteprofil._omrade({ punkt }, 645, 260);
        const fsx = flat.bredde / (flat.d1 - flat.d0);
        const fsy = flat.hoyde / (flat.maksZ - flat.minZ);
        this.sjekk('en brei, flat tomt overdrives ikke mer enn to ganger',
          fsy <= fsx * 2 + 1e-6, 'x ' + fsx.toFixed(2) + ' px/m, y '
          + fsy.toFixed(2) + ' px/m – ' + (fsy / fsx).toFixed(1) + '×');
        /* Men taket skal heller ikke bli en fast sammenklemming: er det
           plass til to ganger, skal den bruke dem. */
        this.sjekk('  og bruker den høyden taket gir den',
          fsy > fsx * 1.5, (fsy / fsx).toFixed(2) + '× – klemt sammen');

        const sx = omr.bredde / (omr.d1 - omr.d0);
        const sy = omr.hoyde / (omr.maksZ - omr.minZ);
        this.sjekk('  og _omrade melder den samme overdrivelsen som den tegner',
          Math.abs(omr.overdriv - sy / sx) < 1e-6,
          'melder ' + String(omr.overdriv) + ', tegner ' + (sy / sx).toFixed(2));
      }

      /* Skjær alle bånd-flatene med en loddrett linje midt inne på tomta. */
      const kryss = (f, x) => {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < f.p.length; i++) {
          const a = f.p[i], b = f.p[(i + 1) % f.p.length];
          if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) {
            const y = a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]);
            if (y < lo) lo = y; if (y > hi) hi = y;
          }
        }
        return lo < hi ? { lo, hi } : null;
      };
      const erBand = f => f.farge === Farger.baerelag || f.farge === Farger.slitelag;
      const bandVed = x => {
        const d = fylt.filter(erBand).map(f => kryss(f, x)).filter(Boolean);
        return d.length ? { topp: Math.min(...d.map(q => q.lo)), bunn: Math.max(...d.map(q => q.hi)) } : null;
      };

      const q = inne[Math.floor(inne.length / 2)];
      const b = bandVed(omr.X(q.d));
      this.sjekk('overbygningen er tegnet som en kropp, ikke som luft', !!b,
        b ? '' : 'ingen flate i bærelags- eller slitelagsfargen');
      if (b) {
        /* DEN SOM FEILET FØR: toppen lå på planum, 0,55 m under den hvite. */
        this.naer('  og fargen når helt opp til den hvite streken',
          omr.zVed(b.topp), q.zN, 0.02);
        this.naer('  og bunnen står på planum', omr.zVed(b.bunn), q.zJord, 0.02);
        this.naer('  så kroppen er nøyaktig overbygningen tjukk',
          omr.zVed(b.topp) - omr.zVed(b.bunn), s.ob, 0.01);
      }

      /* INGEN OVERBYGNING DER DET IKKE BYGGES. Et bånd skrevet som
         `zJord … zJord + ob` ville fulgt skråningen hele veien utover – zJord
         er én sammenhengende strek, planum inne og skråning utenfor – og malt
         dekke oppå masse som er bokført som fylling. */
      const ute = s.punkt.filter(p2 => !p2.inne && p2.zJord != null);
      const langtUte = ute[Math.max(0, ute.length - 2)];
      if (langtUte) {
        this.sjekk('  og ingen overbygning der det ikke bygges',
          !bandVed(omr.X(langtUte.d)),
          'bånd ved d = ' + langtUte.d.toFixed(1));
      }

      /* FØLGER MALEN, IKKE ET FAST TALL. Den eneste påstanden som fanger at
         noen kopierer vegens todelte `slitelag + bærelag` i stedet for tomtas
         femdelte sum – to tall som begge «ser riktige ut». */
      const tjukn1 = b ? omr.zVed(b.topp) - omr.zVed(b.bunn) : 0;
      const ob1 = s.ob;
      app.P.mal.frostsikring = (app.P.mal.frostsikring || 0) + 0.65;
      await app.beregnTomt();
      await this.vent(150);
      tegnOgMaal();
      const s2 = Tomteprofil.snitt();
      const omr2 = Tomteprofil._omrade(s2, c.canvas.clientWidth, c.canvas.clientHeight);
      const inne2 = s2.punkt.filter(p2 => p2.inne && p2.zN != null);
      const q2 = inne2[Math.floor(inne2.length / 2)];
      const b2 = q2 ? bandVed(omr2.X(q2.d)) : null;
      if (b && b2) {
        this.naer('  og kroppen følger malen, ikke et fast tall',
          (omr2.zVed(b2.topp) - omr2.zVed(b2.bunn)) - tjukn1, s2.ob - ob1, 0.02);
      } else {
        this.sjekk('  og kroppen følger malen, ikke et fast tall', false,
          'fant ikke båndet etter at malen ble endret');
      }

      /* Tegnforklaringen skal vise det som faktisk er på lerretet. */
      const alt = tekst.join(' | ');
      this.sjekk('tegnforklaringen nevner overbygningen', /Overbygning/.test(alt), alt);
      this.sjekk('  og de to største flatene, skjæring og fylling',
        /Skjæring/.test(alt) && /Fylling/.test(alt), alt);

      /* Terrenget er streken man orienterer seg etter – den skal ikke bli
         liggende under planum og ferdig nivå der de møtes. */
      const lange = strekt.filter(t => t.p.length > 3);
      this.sjekk('terrenget tegnes sist, så det aldri blir dekket',
        lange.length > 0 && lange[lange.length - 1].farge === Farger.terreng,
        lange.map(t => t.farge).join(', '));

      /* TO ANLEGG KAN IKKE HETE DET SAMME.
         Navnet er identiteten i merknadene, i kartet og på lappen i 3D. Med to
         som het «Tomt» sa programmet «Tomt og Tomt møtes på den samme bakken»
         – en setning ingen kan handle på. */
      {
        const gmlPrompt = window.prompt;
        const gmlNavn = app.P.anlegg[0].navn;
        const nabo = { id: 'tnabo', type: 'tomt', navn: 'Naboen', ip: [], vip: [],
          tverrfall: [], plasser: [], mal: Object.assign({}, Tomt.StandardTomtemal),
          tomt: Object.assign(Tomt.nyTomt(), { punkter: [], kanter: [],
            nivaa: { modus: 'flat', kote: 97 } }) };
        app.P.anlegg.push(nabo);
        try {
          window.prompt = () => 'Naboen';
          app.dopAnlegg('tsnitt');
          this.sjekk('to anlegg kan ikke hete det samme',
            app.P.anlegg[0].navn !== nabo.navn,
            `${app.P.anlegg[0].navn} mot ${nabo.navn}`);
          this.sjekk('  og det nye navnet er til å kjenne igjen',
            /^Naboen/.test(app.P.anlegg[0].navn), app.P.anlegg[0].navn);
        } finally {
          window.prompt = gmlPrompt;
          app.P.anlegg = app.P.anlegg.filter(x => x.id !== 'tnabo');
          app.P.anlegg[0].navn = gmlNavn;
        }
      }

      /* EN GROP SKAL IKKE SE UT SOM EN OPPFYLLING.
         Slås masseutskifting på, males hele tomta grønn, fordi cellefeltet `d`
         måles fra bunnen i trauet. Målt på en 40 × 30 m tomt, flat mark, fjell
         3 m nede: 4 585 m³ gravd ut, og skjermen sa 0 m³ skjæring og 4 454 m³
         fylling. Vegen fikk den blå markeringen; tomta fikk den aldri. */
      app.P.mal.frostsikring = 0;                 // tilbake til standardmalen
      app.P.mal.utskifting = true;
      app.P.fjell.standarddybde = 3;
      app._terrengnokkel = '';
      await app.beregnTomt();
      await this.vent(200);
      tegnOgMaal();
      const s3 = Tomteprofil.snitt();
      const omr3 = Tomteprofil._omrade(s3, c.canvas.clientWidth, c.canvas.clientHeight);
      const dype = s3.punkt.filter(p2 => p2.inne && p2.utskift > 1 && p2.zTrau != null);
      this.sjekk('tomta har et trau å vise', dype.length > 3,
        dype.length + ' punkt med utskifting');
      if (dype.length > 3) {
        const q3 = dype[Math.floor(dype.length / 2)];
        const x3 = omr3.X(q3.d);
        const blaa = fylt.filter(f => f.farge === Farger.utskiftingFlate)
          .map(f => kryss(f, x3)).filter(Boolean);
        this.sjekk('masseutskiftingen er merket, ikke usynlig', blaa.length > 0,
          blaa.length ? '' : 'ingen flate i utskiftingsfargen');
        if (blaa.length) {
          this.naer('  og bunnen ligger på trauet beregningen gravde',
            omr3.zVed(Math.max(...blaa.map(b => b.hi))), q3.zTrau, 0.03);
          this.naer('  og toppen på den avdekkede bakken',
            omr3.zVed(Math.min(...blaa.map(b => b.lo))), q3.zTrau + q3.utskift, 0.03);
        }
        this.sjekk('  og tegnforklaringen sier hva den blå flaten er',
          tekst.some(t => /Masseutskifting/.test(t)), tekst.join(' | '));
      }

      /* ================================================================
         OVERBYGNINGEN SLUTTER IKKE I EN LODDRETT VEGG.

         «trodde det overbygninga skulle ha skråkant den og» – og det stemte.
         `zN` settes bare der `inne` er sann, så kroppen ble et rektangel med
         loddrett ende i tomtegrensa, med en bar planumshylle stikkende ut
         under seg.

         MÅ PRØVES I FYLLING. I skjæring står det en nær loddrett vegg i
         kanten (målt 1:0,2), og da finnes det ingen hylle å trappe ut på –
         kilen skal da IKKE tegnes, og en prøve i skjæring ville vært grønn
         uansett hva koden gjorde. Tomta heves derfor godt over terrenget.
         ================================================================ */
      app.P.tomt.nivaa.kote = 108;
      await app.beregnTomt();
      await this.vent(200);
      const s4 = Tomteprofil.snitt();
      const mal4 = app.P.mal;
      const helning4 = mal4.overbygningHelning === undefined
        ? (mal4.fylling || 0) : mal4.overbygningHelning;
      const skulder4 = s4.ob * helning4;
      const kile = s4.punkt.filter(q => !q.inne && q.zOb != null && q.zJord != null
        && q.zOb > q.zJord);
      this.sjekk('overbygningen trapper ut i en skulder, ikke en loddrett vegg',
        kile.length > 0, kile.length + ' punkt i kilen, skulder '
        + skulder4.toFixed(2) + ' m');
      if (kile.length) {
        /* Kilen skal ikke stikke lenger ut enn skulderen motoren alt har
           bokført. Én rutebredde slingringsmonn, for snittet er punktprøvd. */
        const kant = s4.punkt.filter(q => q.inne && q.zN != null);
        const dInn = [Math.min(...kant.map(q => q.d)), Math.max(...kant.map(q => q.d))];
        const verst = Math.max(...kile.map(q =>
          Math.min(Math.abs(q.d - dInn[0]), Math.abs(q.d - dInn[1]))));
        const steg = Math.abs(s4.punkt[1].d - s4.punkt[0].d);
        this.sjekk('  og ikke lenger ut enn skulderen motoren bokfører',
          verst <= skulder4 + steg + 1e-6,
          verst.toFixed(2) + ' m ut, skulder ' + skulder4.toFixed(2) + ' m');
        /* Og den skal TYNNES utover. Uten dette ville en kile som stakk ut i
           full tykkelse – altså den gamle loddrette veggen, bare flyttet –
           passert prøven over. */
        const tjukkest = Math.max(...kile.map(q => q.zOb - q.zJord));
        this.sjekk('  og kilen er tynnere enn kroppen inne på tomta',
          tjukkest < s4.ob - 1e-6,
          'tykkest i kilen ' + tjukkest.toFixed(3) + ' m mot ' + s4.ob + ' m');
      }
    } catch (e) {
      this.sjekk('overbygningsprøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      c.beginPath = gB; c.moveTo = gM; c.lineTo = gL; c.fill = gF; c.stroke = gS; c.fillText = gT;
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      app.P = JSON.parse(foer);
      app.klargjorProsjekt(app.P);
      app._ferdigflater = null;
      app.resultat = null;
      app._terrengnokkel = null;
      app.visAnleggsvelger();
    }
  },

  /* ---------------- skjermkortet ---------------- */
  async gl3d() {
    if (typeof Gl3d === 'undefined') { this.sjekk('gl3d.js er lastet', false); return; }
    if (!Gl3d.klar()) { this.hoppOver('skjermkortet', 'WebGL2 finnes ikke i denne nettleseren'); return; }
    const nb = 20, nh = 10, n = nb * nh;
    const g = { nb, nh, wx: new Float64Array(n), wy: new Float64Array(n), finnes: new Uint8Array(n).fill(1),
      midtX: 500009.5, midtY: 6600004.5, maksAvvik: 1 };
    const z = new Float32Array(n);
    for (let j = 0; j < nh; j++) for (let i = 0; i < nb; i++) {
      const k = j * nb + i; g.wx[k] = 500000 + i; g.wy[k] = 6600000 + j; z[k] = 100;
    }
    const rodt = (255 << 24) | 255;
    const lag = { hoyde: z, farge: () => rodt };
    Gl3d.nyttBilde(g);
    const foer = Gl3d.bygget;
    const m = Gl3d.mesh(g, lag, 1, 'prøve');
    const m2 = Gl3d.mesh(g, lag, 1, 'prøve');
    this.sjekk('meshen bygges én gang per nøkkel', m === m2 && Gl3d.bygget === foer + 1,
      (Gl3d.bygget - foer) + ' bygg');
    this.sjekk('og har to trekanter per celle', m && m.n === (nb - 1) * (nh - 1) * 6, m && m.n);
    // rett ovenfra: yaw 0, pitch 90 → rx = x, sy = -y (nord opp), w = D - z
    const rb = 200, rh = 100;
    const R = { rb, rh, bak: [0, 0, 0], horisont: null, fjern: 50000,
      kam: { ox: g.midtX, oy: g.midtY, oz: 100, ov: 1, ca: 1, sa: 0, cp: 0, sp: 1,
        D: 100, F: 100 * 9.5, cx: rb / 2, cy: rh / 2, naer: 1, oye: null },
      liste: [{ m, modus: 'opak', blanding: 0, id: true }] };
    Gl3d.tegn(R);
    const l = document.createElement('canvas'); l.width = rb; l.height = rh;
    const k2 = l.getContext('2d'); k2.drawImage(Gl3d.lerret, 0, 0);
    const px = k2.getImageData(rb / 2, rh / 2, 1, 1).data;
    this.sjekk('bildet midt i er rødt, lyst ovenfra', px[0] > 200 && px[1] < 40 && px[2] < 40, [...px].join(','));
    const id = Gl3d.lesId(R);
    const midt = id && id[(rh / 2) * rb + rb / 2];
    this.sjekk('id-bufferet gir cella midt i', midt >= 0 && midt < n && g.finnes[midt],
      String(midt));
    const hjorne = id && id[0];
    this.sjekk('og −1 utenfor flaten', hjorne === -1, String(hjorne));
    const d = Gl3d.dybdeOppslag(R);
    const w = d && d(rb / 2, rh / 2);
    this.naer('dybden midt i er avstanden til flaten', Math.round((w || 0) * 10) / 10, 100, 0.05);
    this.sjekk('og uendelig utenfor', d && d(0, 0) === Infinity);
  },

  async tomt3d() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_3d';
      App.leggTilAnlegg('tomt');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320;
      const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.tomt.punkter = [[0, 0], [40, 0], [40, 30], [0, 30]]
        .map(([x, y]) => ({ lat: lat0 + dLat(y), lon: lon0 + dLon(x) }));
      /* Koten legges midt i terrengspennet, så det blir ekte fylling i vest og
         ekte skjæring i øst. Ligger den i den ene enden, er det ene tilfellet
         bare noen centimeter dypt – og da måler fortegnsprøven under på en
         forskjell som er mindre enn en piksel. */
      App.P.tomt.nivaa = { modus: 'flat', kote: 102.4 };
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      // skrånende terreng: 100 moh i vest, 104,8 i øst
      Terreng.prototype.z = function (x, y) { return 100 + (x - s0.x) * 0.12; };
      App._terrengnokkel = null;
      await App.beregnTomt();
      this.sjekk('tomta er regnet før 3D prøves', !!App.resultat && App.resultat.celler > 100);

      /* zFjell må ligge i rutenettet. Uten den kan fjelloverflaten bare tegnes
         der berget tilfeldigvis stikker opp i graveflaten – `fjell` og
         `fjellDel` er begge klemt til null under planum. */
      this.sjekk('rutenettet bærer fjellkoten',
        App.resultat.rutenett.every(c => Number.isFinite(c.zFjell)));

      /* Ingenting skal bygges før noen trykker 3D. */
      Tomt3d.aktiver(false);
      Tomt3d._gitterFor = null;
      Tomt3d.tegn();
      this.sjekk('3D bygger ingenting når den er av', !Tomt3d._sisteGitter);

      document.querySelector('[data-utvid="tomt"]').click();
      await this.vent(250);
      Tomt3d.aktiver(true);
      Tomt3d._skalaSatt = false;
      Tomt3d.tegn();
      await this.vent(120);
      this.sjekk('3D-lerretet er synlig', !document.getElementById('tomt3d').classList.contains('skjult'));
      this.sjekk('snittet er skjult mens 3D står på',
        document.getElementById('tomtprofil').classList.contains('skjult'));

      const g = Tomt3d._sisteGitter;
      this.sjekk('gitteret ble bygd', !!g && g.nb > 3 && g.nh > 3, g ? g.nb + '×' + g.nh : 'ingen');

      /* 6.1 FORTEGNET I PROJEKSJONEN – den eneste feilen som ikke synes.
         Der det er skjæring, ligger terrenget OVER planum, og skal derfor
         havne HØYERE på skjermen (mindre y). Snus fortegnet på dybden eller på
         skjermaksen, ser modellen like troverdig ut med skjæring og fylling
         byttet om. */
      const kam = Tomt3d._sisteKam;
      /* Cellene må ha en høydeforskjell som er verdt å måle. På et punkt der
         skjæringen er to centimeter, er forskjellen på skjermen en tidels
         piksel – og der kan perspektivet, som skyver punkt under midten
         utover, snu fortegnet helt lovlig. */
      let kSkjaering = -1, kFylling = -1;
      for (let i = 0; i < g.d.length; i++) {
        if (!g.finnes[i] || !g.inne[i]) continue;
        if (g.d[i] > 1 && (kSkjaering < 0 || g.d[i] > g.d[kSkjaering])) kSkjaering = i;
        if (g.d[i] < -1 && (kFylling < 0 || g.d[i] < g.d[kFylling])) kFylling = i;
      }
      this.sjekk('prøven har både en ekte skjæring og en ekte fylling å måle på',
        kSkjaering >= 0 && kFylling >= 0);
      const punktI = (k, z) => {
        const i = k % g.nb, j = (k / g.nb) | 0;
        return kam.punkt(g.minX + i * g.rute, g.minY + j * g.rute, z[k]);
      };
      const sT = punktI(kSkjaering, g.zT), sP = punktI(kSkjaering, g.zP);
      this.sjekk('i skjæring tegnes terrenget over planum',
        g.d[kSkjaering] > 1 && sT.py < sP.py - 0.5,
        `d=${g.d[kSkjaering].toFixed(2)} terreng y=${sT.py.toFixed(1)} planum y=${sP.py.toFixed(1)}`);
      const fT = punktI(kFylling, g.zT), fP = punktI(kFylling, g.zP);
      this.sjekk('i fylling tegnes terrenget under planum',
        g.d[kFylling] < -1 && fT.py > fP.py + 0.5,
        `d=${g.d[kFylling].toFixed(2)} terreng y=${fT.py.toFixed(1)} planum y=${fP.py.toFixed(1)}`);

      /* 6.2 Dybdebufferet feil vei: da forsvinner alt bak gravflaten. */
      const c = document.getElementById('tomt3d');
      const dekning = () => {
        const k = c.getContext('2d');
        const b = k.getImageData(0, 0, c.width, c.height).data;
        const bak = [b[0], b[1], b[2]];
        let u = 0, n = 0;
        for (let i = 0; i < b.length; i += 4 * 3) {
          n++;
          if (b[i] !== bak[0] || b[i + 1] !== bak[1] || b[i + 2] !== bak[2]) u++;
        }
        return u / n;
      };
      this.sjekk('modellen dekker en reell del av lerretet', dekning() > 0.04,
        (dekning() * 100).toFixed(1) + ' %');

      /* 6.3 Ragget rutenett: skråningsfoten slutter der den møter terrenget, så
         hull i gitteret er normalt – men ingen tall skal bli NaN av det. */
      let nanT = 0;
      for (let i = 0; i < g.zT.length; i++) if (g.finnes[i] && !Number.isFinite(g.zT[i])) nanT++;
      this.sjekk('ingen NaN i høydene', nanT === 0, nanT + ' celler');

      /* 6.4 Desimeringen skal ta MAKS av avviket, ikke middelet – ellers
         forsvinner en dyp grøft når man zoomer ut. */
      Tomt3d._gitterFor = null;
      const fint = Tomt3d._gitter(1);
      Tomt3d._gitterFor = null;
      const grovt = Tomt3d._gitter(2);
      const maks = gg => { let m = 0; for (let i = 0; i < gg.d.length; i++) if (gg.finnes[i]) m = Math.max(m, Math.abs(gg.d[i])); return m; };
      this.naer('desimeringen beholder det største avviket', maks(grovt), maks(fint), 1e-6);
      Tomt3d._gitterFor = null;

      /* LYSET MÅ VÆRE UENDRET PÅ ET KVADRATISK RUTENETT.
         Lysformelen ble skrevet om fra «ett steg per akse» til flatenormalen
         fra kryssproduktet av de to ekte kantene, for at den samme tegneren
         skal kunne brukes på en veg – der tverrsteget er 0,33 m mens steget
         langs vegen er 5 m. På tomtas kvadratiske rutenett skal de to gi
         nøyaktig samme tall. Uten denne prøven endrer tomtas skyggelegging seg
         umerkelig, og ingen ser hvilken versjon som var riktig. */
      {
        const gammel = (z00, z10, z01, rute) => {
          const dx = (z10 - z00) / rute, dy = (z01 - z00) / rute;
          const len = Math.sqrt(dx * dx + dy * dy + 1);
          const l = (-dx * -0.4 + -dy * 0.4 + 0.82) / len;
          return 0.55 + 0.45 * Math.max(0, Math.min(1, l));
        };
        let verst = 0;
        const prov = { wx: new Float32Array(4), wy: new Float32Array(4) };
        for (let a = -3; a <= 3; a += 0.5) {
          for (let bb = -3; bb <= 3; bb += 0.5) {
            const r = g.rute;
            prov.wx[0] = 0; prov.wy[0] = 0;
            prov.wx[1] = r; prov.wy[1] = 0;
            prov.wx[2] = 0; prov.wy[2] = r;
            const z = new Float32Array([100, 100 + a, 100 + bb, 0]);
            verst = Math.max(verst, Math.abs(
              Tomt3d._lys(prov, 0, 1, 2, z) - gammel(100, 100 + a, 100 + bb, r)));
          }
        }
        this.sjekk('lyset er uendret på et kvadratisk rutenett', verst < 1e-6,
          'største avvik ' + verst.toExponential(1));
      }

      /* NODEKOORDINATENE MÅ TÅLE UTM.
         Verdensposisjonen ble lagt i gitteret for at den samme tegneren skulle
         tjene både tomt og veg. Ligger den i en Float32Array, er en nordkoordinat
         på 6 460 000 kvantisert til en halv meter – naboceller på et 1 m-rutenett
         faller sammen, og lyset regner kryssproduktet av kanter som ikke finnes.
         Feilen synes ikke: flaten blir bare litt urolig i skyggeleggingen. */
      {
        let verst = 0, kollapsa = 0;
        for (let j = 0; j < g.nh; j++) {
          for (let i = 0; i < g.nb; i++) {
            const k = j * g.nb + i;
            verst = Math.max(verst,
              Math.abs(g.wx[k] - (g.minX + i * g.rute)),
              Math.abs(g.wy[k] - (g.minY + j * g.rute)));
            if (i && g.wx[k] === g.wx[k - 1]) kollapsa++;
          }
        }
        this.sjekk('nodekoordinatene er eksakte i UTM', verst < 1e-6,
          'største avvik ' + verst.toExponential(1) + ' m');
        this.sjekk('ingen naboceller har falt sammen', kollapsa === 0, kollapsa + ' celler');
      }

      /* Fyldig gjelder tomta òg – og de to visningene må ha HVER SIN
         innstilling. Ligger flagget på prototypen, slår man den på for tomta og
         får den på vegen samtidig. */
      {
        /* Prøven skal måle at feltene er UAVHENGIGE, ikke hva de tilfeldigvis
           sto på da den startet. Ligger flagget på prototypen, slår man den på
           for tomta og får den på vegen samtidig. */
        Tomt3d.fyldig = false; Veg3d.fyldig = false;
        /* RETTET. Påstanden sto på hasOwnProperty – rett ETTER at prøven selv
           hadde skrevet `Tomt3d.fyldig = false; Veg3d.fyldig = false;`. En
           tilordning til et arvet datafelt LAGER egenskapen på mottakeren, så
           påstanden var sann fordi prøven nettopp hadde gjort den sann.
           Den blir stående, for den fanger ett tilfelle de andre ikke gjør:
           skrives `fyldig` om til en aksessor på Tegner3d, treffer
           tilordningen setteren og ingen egen egenskap oppstår. Men det
           påstanden HETER – at de to har hver sin innstilling – måles først av
           de to under, som leser verdien TILBAKE og prøver BEGGE retninger.
           Før sto bare den ene: tomt → veg, og uten å lese av at tomta faktisk
           ble true. Feltet ligger på Tegner3d-prototypen (ui-3d.js, `fyldig:
           false`); det er tilordningen som skal skygge det per visning. */
        this.sjekk('tomta og vegen har hver sin fyldig-innstilling',
          Object.prototype.hasOwnProperty.call(Tomt3d, 'fyldig')
          && Object.prototype.hasOwnProperty.call(Veg3d, 'fyldig'));
        /* Vegen først, så tomta står igjen med den verdien resten av blokka
           trenger. Er flagget delt – ett felt begge skriver til – står tomta
           på true her, og «veg true, tomt false» kan ikke bli sant. */
        Veg3d.fyldig = true;
        this.sjekk('å slå den på for vegen rører ikke tomta',
          Veg3d.fyldig === true && Tomt3d.fyldig === false,
          'tomt ' + Tomt3d.fyldig + ' · veg ' + Veg3d.fyldig);
        Veg3d.fyldig = false;
        Tomt3d.fyldig = true;
        this.sjekk('å slå den på for tomta rører ikke vegen',
          Tomt3d.fyldig === true && Veg3d.fyldig === false,
          'tomt ' + Tomt3d.fyldig + ' · veg ' + Veg3d.fyldig);
        Tomt3d.glemFarger();
        const pf = Tomt3d._palett();
        Tomt3d.fyldig = false; Tomt3d.glemFarger();
      Tomt3d.visFoer = false;
        const pl = Tomt3d._palett();
        this.sjekk('paletten bygges om når fyldig slås på', pf !== pl);
        /* Bunnen av skalaen – der avviket er null – skal være LANGT sterkere i
           fyldig. Det er nettopp den enden som gjør at en grunn skjæring ikke
           kan skilles fra en grunn fylling i den vanlige visningen. */
        const bunn = t => [t[0], t[1], t[2]];
        const skille = t => Math.abs(bunn(t.skjaering)[0] - bunn(t.fylling)[0]);
        this.sjekk('og bunnen av skalaen skiller mye tydeligere',
          skille(pf) > skille(pl) * 3,
          Math.round(skille(pl)) + ' → ' + Math.round(skille(pf)));
      }

      /* TOMTERAPPORTEN SKAL HA BILDER.
         Den hadde ingen: åtte tabeller etter hverandre på én side, alle med
         samme vekt. Vegrapporten har lengdeprofil og tverrsnitt; tomta hadde
         tall og bare tall, og den som fikk PDF-en tilsendt måtte lese hele for
         å finne ut hva saken gjaldt. */
      {
        const teg = Rapport.lagTomtetegninger(App.resultat);
        this.sjekk('tomterapporten har et bilde av tomta ovenfra', !!teg.plan);
        this.sjekk('og ett sett fra siden', !!teg.perspektiv);
        this.sjekk('og snittet', !!teg.snitt);


        /* SNITTET MALER INGEN BUNN SELV.
           På skjermen kommer bakgrunnen fra CSS-en på lerretet, og `tegn()`
           nøyer seg med clearRect. På et lerret som ikke står i siden er
           «tømt» det samme som gjennomsiktig – og bildet kom ut helt svart i
           PDF-en. Prøven måler hjørnepikselen. */
        if (teg.snitt) {
          const img = new Image();
          await new Promise(ok => { img.onload = ok; img.onerror = ok; img.src = teg.snitt; });
          const c = document.createElement('canvas');
          c.width = img.width; c.height = img.height;
          const k = c.getContext('2d');
          k.drawImage(img, 0, 0);
          const px = k.getImageData(4, 4, 1, 1).data;
          this.sjekk('snittet har lys bunn, ikke svart',
            px[0] > 200 && px[1] > 200 && px[2] > 200 && px[3] === 255,
            '[' + px[0] + ',' + px[1] + ',' + px[2] + ',' + px[3] + ']');
        }

        /* Og alt skal stå som før etterpå. Tegningene lages ved å låne
           3D-visningen: bytte lerret, vinkel, kontekstring og fyldig. Blir noe
           av det stående igjen, har brukeren plutselig en annen visning på
           skjermen etter å ha laget en PDF. */
        this.sjekk('3D-visningen står som før etterpå',
          Tomt3d.lerret === document.getElementById('tomt3d')
          && Tomt3d.over === document.getElementById('tomt3dover')
          && Tomt3d.kontekst === 40 && Tomt3d.fyldig === false && Tomt3d.lag.rutenett === false,
          'kontekst ' + Tomt3d.kontekst + ' · fyldig ' + Tomt3d.fyldig);
        this.sjekk('og utskriftspaletten er slått av igjen',
          !document.documentElement.hasAttribute('data-utskrift'));
      }

      /* 6.5 Fargene kommer fra stilarket, også som tall. */
      const rgb = Farger.skjaeringFlateRgb;
      this.sjekk('fargene finnes som tre tall', Array.isArray(rgb) && rgb.length === 3
        && rgb.every(v => Number.isFinite(v)), JSON.stringify(rgb));
      const pal1 = Tomt3d._palett();
      Farger.glem(); Tomt3d.glemFarger();
      const pal2 = Tomt3d._palett();
      this.sjekk('paletten bygges på nytt ved temabytte', pal1 !== pal2);

      /* 6.7 Overdrivningsmerket MÅ brennes inn i bildet. Et 3×-bilde uten
         merking i et tilbud lurer kunden, ikke oss. */
      Tomt3d.overdriv = 2;
      Tomt3d.tegn();
      this.sjekk('overdrivning blir merket i bildet', Tomt3d._merketBrent === true);
      Tomt3d.overdriv = 1;
      Tomt3d.tegn();
      this.sjekk('og merket forsvinner ved 1×', Tomt3d._merketBrent === false);

      /* 6.8 Kostnad – en røykprøve mot en katastrofal regresjon, ikke en benk. */
      const t0 = performance.now();
      Tomt3d.tegn();
      const tid = performance.now() - t0;
      this.sjekk('tegningen er rask nok', tid < 400, tid.toFixed(0) + ' ms');

      /* 6.9 SPERREN MOT AT 3D-EN BEGYNNER Å REGNE SITT EGET.
         Høydene 3D-koden bruker skal komme fra det samme rutenettet volumet er
         regnet på. En modell som viser noe annet enn tallene ved siden av er
         verre enn ingen modell. */
      Tomt3d._gitterFor = null;
      const g1 = Tomt3d._gitter(1);
      const rute = App.P.mal.rutestorrelse || 1;
      let avvik = 0, prov = 0;
      for (const cel of App.resultat.rutenett) {
        if (prov++ % 7) continue;
        const i = Math.round((cel.x - g1.minX) / rute), j = Math.round((cel.y - g1.minY) / rute);
        const k = j * g1.nb + i;
        if (i < 0 || j < 0 || i >= g1.nb || j >= g1.nh || !g1.finnes[k]) continue;
        avvik = Math.max(avvik, Math.abs(g1.zP[k] - cel.zPlanum), Math.abs(g1.zT[k] - cel.zT));
      }
      this.sjekk('3D bruker nøyaktig de høydene volumet er regnet på',
        avvik < 1e-4, 'største avvik ' + avvik.toExponential(1) + ' m');

      /* 6.7 PÅ BAKKEN – OGSÅ PÅ TOMTA.
         Vegen har en SKINNE: stasjon langs senterlinja og avstand ut fra den,
         og det er den som gjør at man ikke kan bli borte. En tomt har ingen
         slik retning – den er en flate – så øyet er to UTM-koordinater, og
         «fram» er dit man SER.
         Prøven måler at man står på bakken og ikke i den, at man går dit man
         ser og ikke et annet sted, og at man ikke kan gå ut av modellen. */
      {
        Tomt3d.settModus('oversikt');
        Tomt3d.nullstill();
        await this.vent(200);
        Tomt3d.settModus('bakken');
        await this.vent(300);
        this.sjekk('tomta kan gås i', Tomt3d.modus === 'bakken', Tomt3d.modus);
        const gb = Tomt3d._sisteGitter;
        const kamb = Tomt3d._sisteKam;
        this.sjekk('  og kameraet er et ekte perspektivkamera med en posisjon',
          !!(kamb && kamb.oye));
        this.sjekk('  ikke oversiktskameraet i forkledning',
          !!(kamb && kamb.naer > 0), kamb ? 'nærplan ' + kamb.naer : 'ingen kamera');

        /* ØYET STÅR PÅ GULVET, IKKE I DET. */
        const oyeb = Tomt3d._bakkePos(gb);
        this.sjekk('øyet finnes', !!oyeb);
        if (oyeb) {
          this.naer('og står nøyaktig kamH over gulvet',
            oyeb.z - Tomt3d._gulv(gb, Tomt3d.kamX, Tomt3d.kamY), Tomt3d.kamH, 0.001);
        }

        /* MAN LANDER PÅ TOMTA, IKKE I SKOGEN VED SIDEN AV.
           Gitteret har en ring kontekstterreng rundt seg, så gitterets
           midtpunkt er ikke tomtas midtpunkt. */
        const midt = Tomt3d._tomtemidte(gb);
        this.sjekk('tomta har en midte å regne av', !!midt);
        if (midt) {
          const innafor = Tomt3d.kamX >= midt.minX - 2 && Tomt3d.kamX <= midt.maksX + 2
            && Tomt3d.kamY >= midt.minY - 2 && Tomt3d.kamY <= midt.maksY + 2;
          this.sjekk('man lander PÅ tomta', innafor,
            Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0) + ' i '
            + midt.minX.toFixed(0) + '–' + midt.maksX.toFixed(0));
          /* Og i ENDEN av den, ikke midt på: da ligger hele flata foran. */
          const langs = Math.max(midt.maksX - midt.minX, midt.maksY - midt.minY);
          const tilMidt = Math.hypot(midt.x - Tomt3d.kamX, midt.y - Tomt3d.kamY);
          this.sjekk('  i enden av den, så hele flata ligger foran',
            tilMidt > langs * 0.25, tilMidt.toFixed(0) + ' m fra midten av ' + langs.toFixed(0));

          /* OG MAN SER PÅ DEN. Midtpunktet skal treffe midten av skjermen. */
          const qm = kamb.punkt(midt.x, midt.y, Tomt3d._gulv(gb, midt.x, midt.y));
          this.sjekk('  og ser rett på den', Math.abs(qm.px - kamb.cx) < 12,
            Math.abs(qm.px - kamb.cx).toFixed(1) + ' px fra midten');
          this.sjekk('  som ligger foran kameraet, ikke bak', qm.w > 0, 'dybde ' + qm.w.toFixed(0));

          /* GÅINGEN ER I BLIKKETS RAMME. W skal nærme deg det du ser på. */
          const gaaT = (t, dt) => {
            Tomt3d._taster = new Set(t); Tomt3d._bakkeSteg(dt); Tomt3d._taster = new Set();
          };
          Tomt3d.kamH = 2; Tomt3d.fartsfaktor = 1;
          const foerAvst = Math.hypot(midt.x - Tomt3d.kamX, midt.y - Tomt3d.kamY);
          gaaT(['w'], 1);
          const etterAvst = Math.hypot(midt.x - Tomt3d.kamX, midt.y - Tomt3d.kamY);
          this.sjekk('W går mot det man ser på', etterAvst < foerAvst - 3,
            foerAvst.toFixed(1) + ' → ' + etterAvst.toFixed(1) + ' m');

          /* D skal gå TIL HØYRE FOR BLIKKET, ikke mot øst. Er fortegnet snudd
             eller aksene byttet, ser bildet like troverdig ut. */
          const xf = Tomt3d.kamX, yf = Tomt3d.kamY;
          const ang = Tomt3d.kamYaw * Math.PI / 180;
          gaaT(['d'], 1);
          const dFram = (Tomt3d.kamX - xf) * Math.sin(ang) - (Tomt3d.kamY - yf) * Math.cos(ang);
          const dSide = (Tomt3d.kamX - xf) * Math.cos(ang) + (Tomt3d.kamY - yf) * Math.sin(ang);
          this.sjekk('D går rett til høyre for blikket', dSide > 3 && Math.abs(dFram) < 0.05,
            dSide.toFixed(2) + ' m til høyre, ' + dFram.toFixed(2) + ' m fram);');

          /* MAN KAN IKKE GÅ UT AV MODELLEN.
             Utenfor gitteret gir _gulv NaN, _bakkePos null, og bildet faller
             stille tilbake til oversiktskameraet uten et ord. */
          for (let i = 0; i < 60; i++) gaaT(['w', 'shift'], 1);
          this.sjekk('man kan ikke løpe ut av modellen', !!Tomt3d._bakkePos(gb),
            Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0));
          this.sjekk('  fordi posisjonen klemmes til gitteret',
            Tomt3d.kamX >= gb.minX && Tomt3d.kamX <= gb.minX + (gb.nb - 1) * gb.rute
            && Tomt3d.kamY >= gb.minY && Tomt3d.kamY <= gb.minY + (gb.nh - 1) * gb.rute);
        }

        /* HUD-en skriver koordinat, ikke profilnummer – tomta har ingen veg. */
        const hud = Tomt3d._bakkeHud ? Tomt3d._bakkeHud() : [];
        this.sjekk('bakke-teksten på tomta er koordinater, ikke «Profil 0»',
          hud.length === 1 && /^N /.test(hud[0]) && !/Profil/.test(hud[0]),
          hud.join(' | '));

        /* Esc og ↺ er veien hjem, og hjem er TOMTAS synsvinkel – ikke vegens. */
        Tomt3d._bakkeTast({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
        await this.vent(200);
        this.sjekk('Esc tar deg opp igjen', Tomt3d.modus === 'oversikt');
        this.naer('og hjem er tomtas synsvinkel, ikke vegens 32°',
          Tomt3d.pitch, Tomt3d.pitchHjem, 0.001);
        Tomt3d.settModus('bakken');
        await this.vent(200);
        Tomt3d.nullstill();
        await this.vent(250);
        this.sjekk('↺ er også veien hjem fra bakken – fra BASEN, ikke fra hver visning',
          Tomt3d.modus === 'oversikt');
        Tomt3d.kamH = 2; Tomt3d.fartsfaktor = 1;
        await this.vent(120);
      }

      /* 6.8 GÅ PÅ TOMTA, ELLER FLY OVER DEN.
         Går man, er tomtegrensa veggen. Det gjør at man ikke kan rote seg bort,
         og at det man ser er det som faktisk blir stående på flata.
         Fella er å STOPPE mot veggen i stedet for å SKLI langs den: går man
         skrått inn i en kant og hele skrittet forkastes, står man bom fast selv
         om den ene komponenten var lovlig – og det kjennes som om tastene
         henger. */
      {
        const gaaT = (t, dt) => {
          Tomt3d._taster = new Set(t); Tomt3d._bakkeSteg(dt); Tomt3d._taster = new Set();
        };
        Tomt3d.settFerd('gaa');
        Tomt3d.settModus('oversikt');
        await this.vent(150);
        Tomt3d.settModus('bakken');
        await this.vent(350);
        const gT = Tomt3d._sisteGitter;
        const paaT = () => Tomt3d._kanStaa(gT, Tomt3d.kamX, Tomt3d.kamY, true);
        this.sjekk('man går som standard', Tomt3d.ferd === 'gaa');
        this.naer('og øyet står i en menneskehøyde', Tomt3d.kamH, 1.7, 0.001);
        this.sjekk('og man står PÅ tomta', paaT(),
          Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0));

        for (let i = 0; i < 40; i++) gaaT(['w', 'shift'], 1);
        this.sjekk('førti sekunders løping rett fram fører deg ikke ut av tomta', paaT(),
          Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0));

        /* SKRÅTT INN I ET HJØRNE: man skal komme seg videre langs kanten. */
        Tomt3d.kamYaw = 45;
        const f1 = { x: Tomt3d.kamX, y: Tomt3d.kamY };
        for (let i = 0; i < 30; i++) gaaT(['w', 'shift'], 1);
        const flyttet = Math.hypot(Tomt3d.kamX - f1.x, Tomt3d.kamY - f1.y);
        this.sjekk('og man setter seg ikke fast i et hjørne – man glir langs kanten',
          flyttet > 10, flyttet.toFixed(1) + ' m');
        this.sjekk('  fortsatt på tomta', paaT());

        /* FLY: ut over kanten, og opp. */
        Tomt3d.settFerd('fly');
        for (let i = 0; i < 25; i++) gaaT(['w', 'shift'], 1);
        this.sjekk('flyr man, kommer man ut over tomtegrensa', !paaT(),
          Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0));
        gaaT(['e'], 2);
        this.sjekk('og man kan heve seg', Tomt3d.kamH > 5, Tomt3d.kamH.toFixed(1) + ' m');

        Tomt3d.settFerd('gaa');
        this.naer('lander man, står øyet i menneskehøyde igjen', Tomt3d.kamH, 1.7, 0.001);
        this.sjekk('  og man er hentet inn på tomta igjen', paaT(),
          Tomt3d.kamX.toFixed(0) + ',' + Tomt3d.kamY.toFixed(0));

        Tomt3d.settModus('oversikt');
        Tomt3d.nullstill();
        await this.vent(200);
      }

      /* 6.6 Ingenting som fantes ble dårligere. */
      Tomt3d.aktiver(false);
      await this.vent(120);
      this.sjekk('snittet kommer tilbake',
        !document.getElementById('tomtprofil').classList.contains('skjult'));
      this.sjekk('og 3D-lerretene er skjult',
        document.getElementById('tomt3d').classList.contains('skjult')
        && document.getElementById('tomt3dover').classList.contains('skjult'));
      Tomteprofil.tegn();
      const p = document.getElementById('tomtprofil');
      this.sjekk('snittet tegner fortsatt', p.width > 20 && p.height > 20,
        p.width + '×' + p.height);
      document.querySelector('[data-utvid="tomt"]').click();
      await this.vent(200);
    } catch (e) {
      this.sjekk('3D-prøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      Tomt3d.aktiver(false);
      Tomt3d.overdriv = 1;
      Tomt3d.fyldig = false; Tomt3d.glemFarger();
      Tomt3d._gitterFor = null;
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
      App._terrengnokkel = null;
    }
  },

  /* ---------------- 17. vegen i tre dimensjoner ---------------- */
  /**
   * Vegmodellen deler tegner med tomta, men har to feil tomta ikke kan få.
   *
   * Den ene: gitteret er ikke i UTM. Den ene aksen er stasjon langs
   * senterlinja, den andre avstand ut fra den, så nodene må svinge med kurven.
   * Skriver noen `minX + i * rute` her – formelen tomta bruker – blir modellen
   * en rett stripe i stedet for vegens trasé. Koden kompilerer, bildet ser like
   * pent ut, og man ser på en annen veg.
   *
   * Den andre: desimering. Hopper man over annenhver stasjon for å spare tid,
   * endrer volumet modellen omslutter seg titalls prosent – og heller ikke det
   * synes. Derfor måles volumet mot masser.js her, ikke bare formen.
   */
  async veg3d() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_veg3d';
      /* Prøven over jobbet i tomtebildet, og der finnes verken lengdeprofil
         eller tverrsnitt. Uten dette står de panelene igjen med null høyde, og
         3D-lerretet får aldri en størrelse å tegne i. */
      await App.settModus('veg');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320;
      const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      /* En SVING, ikke et rett strekk. På en rett veg er en stripe og en trasé
         det samme, og prøven under ville ikke merket forskjell. */
      App.P.ip = [
        { lat: lat0, lon: lon0, r: 0 },
        { lat: lat0 + dLat(120), lon: lon0 + dLon(90), r: 60 },
        { lat: lat0 + dLat(260), lon: lon0 + dLon(40), r: 0 }
      ];
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      // ei li som faller mot øst: gir ekte skjæring på den ene sida og fylling på den andre
      Terreng.prototype.z = function (x, y) { return 100 + (y - s0.y) * 0.06 - (x - s0.x) * 0.09; };
      App._terrengnokkel = null;
      await App.oppdater();
      this.sjekk('vegen er regnet før 3D prøves',
        !!App.resultat && App.resultat.profiler.length > 20,
        App.resultat ? App.resultat.profiler.length + ' profil' : 'ingen');

      /* Ingenting skal bygges før noen trykker 3D. */
      Veg3d.aktiver(false);
      Veg3d._gitterFor = null;
      Veg3d.tegn();
      this.sjekk('vegens 3D bygger ingenting når den er av', !Veg3d._sisteGitter);

      App.settTverrStasjon(App.resultat.lengde / 2);
      document.querySelector('[data-utvid="tverr"]').click();
      await this.vent(250);
      Veg3d.aktiver(true);
      Veg3d._skalaSatt = false;
      Veg3d.tegn();
      await this.vent(120);
      this.sjekk('vegens 3D-lerret er synlig',
        !document.getElementById('veg3d').classList.contains('skjult'));
      this.sjekk('tverrsnittet er skjult mens 3D står på',
        document.getElementById('tverrprofil').classList.contains('skjult'));

      const g = Veg3d._sisteGitter;
      this.sjekk('vegens gitter ble bygd', !!g && g.nb > 10 && g.nh > 5,
        g ? g.nb + '×' + g.nh : 'ingen');

      /* 17.1 NODENE MÅ LIGGE PÅ TRASEEN, IKKE PÅ EN RETT STRIPE.
         Hver node slås opp mot linjas eget `punktMedAvvik`. Er den regnet ut
         med en rett-linje-formel, spriker de to med meter i svingen. */
      {
        let verst = 0;
        for (let j = 0; j < g.nh; j += 3) {
          for (let i = g.kn; i < g.nb - g.kn; i += 5) {
            const k = j * g.nb + i;
            if (!g.finnes[k]) continue;
            const p = App.linje.punktMedAvvik(g.s[j], g.tAkse[k]);
            if (!p || !Number.isFinite(p.x)) continue;
            verst = Math.max(verst, Math.hypot(g.wx[k] - p.x, g.wy[k] - p.y));
          }
        }
        this.sjekk('nodene ligger på senterlinja, ikke på en rett stripe',
          verst < 1e-3, 'største avvik ' + verst.toExponential(1) + ' m');
      }

      /* 17.2 Radene skal ALDRI desimeres: én rad per profil i vinduet. */
      {
        const i = App.resultat.profiler.filter(
          p => p.s >= g.fra - 1e-6 && p.s <= g.til + 1e-6).length;
        this.sjekk('hver profil i vinduet har sin egen rad', g.nh === i,
          g.nh + ' rader mot ' + i + ' profiler');
        Veg3d._gitterFor = null;
        const grovt = Veg3d._gitter(4);        // steget skal ikke bite på vegen
        this.sjekk('desimeringssteget endrer ikke radene', grovt.nh === g.nh,
          grovt.nh + ' mot ' + g.nh);
        Veg3d._gitterFor = null;
      }

      /* 17.3 VOLUMET MODELLEN OMSLUTTER MOT masser.js.
         Trapesregelen tvers over hver rad, mot profilens eget areal. Spriker de
         to, viser bildet et annet inngrep enn tallene ved siden av.

         KRAVET ER RELATIVT, IKKE ABSOLUTT.
         Modellen har 63 kolonner per profil, mens jordarbeidsflaten fra
         masser.js kan ha mange hundre knekkpunkt – på en ekte skogsbilveg med
         R=10 m er 600 målt. Da KAN ikke 63 punkter gjengi polygonet eksakt, og
         et absolutt krav ville enten vært for slakt på et smalt profil eller
         umulig på et bredt. Målt på et virkelig prosjekt (Ydestad, 782 m, 158
         profiler) er snittavviket 0,016 m² og det verste 1,36 % – på nettopp
         det profilet med 600 knekkpunkt. Kravet under er satt over det, og
         under alt som ville vært en ekte feil i oppslaget. */
      {
        let verst = 0, verstS = 0, malte = 0, verstPst = 0;
        for (let j = 0; j < g.nh; j++) {
          const pr = App.resultat.profiler.find(p => Math.abs(p.s - g.s[j]) < 1e-9);
          if (!pr || !pr.areal) continue;
          let aS = 0, aF = 0;
          for (let i = g.kn; i < g.nb - g.kn - 1; i++) {
            const a = j * g.nb + i, b = a + 1;
            if (!g.harGrav[a] || !g.harGrav[b]) continue;
            const w = g.tAkse[b] - g.tAkse[a];
            if (!(w > 0)) continue;
            const d1 = g.zT[a] - g.zP[a], d2 = g.zT[b] - g.zP[b];
            if (d1 >= 0 && d2 >= 0) aS += (d1 + d2) / 2 * w;
            else if (d1 <= 0 && d2 <= 0) aF += (-d1 - d2) / 2 * w;
            else {
              // cella skifter fortegn: del den der, ellers blandes skjæring og fylling
              const f = d1 / (d1 - d2), w1 = w * f, w2 = w - w1;
              if (d1 > 0) { aS += d1 / 2 * w1; aF += -d2 / 2 * w2; }
              else { aF += -d1 / 2 * w1; aS += d2 / 2 * w2; }
            }
          }
          malte++;
          const av = Math.abs(aS - pr.areal.skjaering) + Math.abs(aF - pr.areal.fylling);
          const heile = pr.areal.skjaering + pr.areal.fylling;
          if (av > verst) { verst = av; verstS = pr.s; }
          if (heile > 1) verstPst = Math.max(verstPst, 100 * av / heile);
        }
        this.sjekk('det ble målt på noe i det hele tatt', malte > 5, malte + ' profiler');
        this.sjekk('modellen omslutter masser.js sine areal',
          verstPst < 2.5, 'verste profil ' + verstPst.toFixed(2) + ' % ('
          + verst.toFixed(3) + ' m² ved prof ' + verstS + ')');
      }

      /* 17.4 Fotavtrykket er selve leveransen: modellens bredeste inngrep skal
         være profilens eget inngrep, ikke en tilfeldig ytterkolonne.

         INNGREPET ER IKKE BARE SKRÅNINGEN. Her sto foten alene som fasit. Med
         masseutskifting har trauet skrå vegg og går forbi foten – målt med
         fjellet to meter nede står foten på 5,02 m mens trauet slutter på 7,50.
         Det er GRAVD der ute, så det hører med i fotavtrykket; det er ikke en
         tilfeldig ytterkolonne. Fasiten er derfor det ytterste av de to. */
      {
        let modell = 0, fasit = 0;
        for (let j = 0; j < g.nh; j++) {
          let tmin = Infinity, tmaks = -Infinity;
          for (let i = 0; i < g.nb; i++) {
            const k = j * g.nb + i;
            if (!g.finnes[k] || !g.harGrav[k]) continue;
            tmin = Math.min(tmin, g.tAkse[k]); tmaks = Math.max(tmaks, g.tAkse[k]);
          }
          if (tmaks > tmin) modell = Math.max(modell, tmaks - tmin);
          const pr = App.resultat.profiler.find(p => Math.abs(p.s - g.s[j]) < 1e-9);
          if (pr) {
            /* PER SIDE, som modellen selv. Her sto det symmetriske makstallet
               brukt paa BEGGE sider, og fasiten ble da bredere enn inngrepet
               faktisk er naar trauet er ulikt breitt til hoegre og venstre. */
            const tUv = pr.utskiftingHalvbreddeVenstre != null
              ? pr.utskiftingHalvbreddeVenstre : (pr.utskiftingHalvbredde || 0);
            const tUh = pr.utskiftingHalvbreddeHoyre != null
              ? pr.utskiftingHalvbreddeHoyre : (pr.utskiftingHalvbredde || 0);
            fasit = Math.max(fasit,
              Math.max(pr.fotHoyre, tUh) - Math.min(pr.fotVenstre, -tUv));
          }
        }
        this.naer('bredeste inngrep i modellen er profilens eget inngrep', modell, fasit, 0.02);
      }

      /* 17.5 Velger man et vindu, skal det FØLGE snittet – ellers viser de to
         hvert sitt sted. Og velger man hele vegen, skal gitteret IKKE bygges om
         for hvert dratt i skyveren: det hakker, og det er ingenting å vinne. */
      {
        Veg3d.vindu = 100;
        Veg3d._gitterFor = null;
        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.tegn();
        await this.vent(80);
        const fraFoer = Veg3d._sisteGitter.fra;
        App.settTverrStasjon(Math.min(App.resultat.lengde - 5, App.resultat.lengde * 0.8));
        Veg3d.stasjonEndret();
        await this.vent(80);
        const g2 = Veg3d._sisteGitter;
        this.sjekk('vinduet flytter seg med snittet', !!g2 && g2.fra > fraFoer + 1,
          g2 ? fraFoer.toFixed(0) + ' → ' + g2.fra.toFixed(0) + ' m' : 'ingen gitter');

        Veg3d.vindu = 0;
        Veg3d._gitterFor = null;
        Veg3d.tegn();
        await this.vent(80);
        const helt = Veg3d._sisteGitter;
        App.settTverrStasjon(App.resultat.lengde * 0.2);
        Veg3d.stasjonEndret();
        await this.vent(80);
        this.sjekk('hele vegen bygges ikke om når snittet flytter seg',
          Veg3d._sisteGitter === helt);
        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.stasjonEndret();
        await this.vent(80);
      }

      /* 17.6 Ingen NaN, og noe faktisk tegnet. */
      {
        const gg = Veg3d._sisteGitter;
        let nan = 0;
        for (let i = 0; i < gg.zT.length; i++) {
          if (gg.finnes[i] && (!Number.isFinite(gg.zT[i]) || !Number.isFinite(gg.zP[i]))) nan++;
        }
        this.sjekk('ingen NaN i vegens høyder', nan === 0, nan + ' celler');
        const c = document.getElementById('veg3d');
        const k = c.getContext('2d');
        const b = k.getImageData(0, 0, c.width, c.height).data;
        const bak = [b[0], b[1], b[2]];
        let u = 0, n = 0;
        for (let i = 0; i < b.length; i += 4 * 3) {
          n++;
          if (b[i] !== bak[0] || b[i + 1] !== bak[1] || b[i + 2] !== bak[2]) u++;
        }
        this.sjekk('vegmodellen dekker en reell del av lerretet', u / n > 0.02,
          (100 * u / n).toFixed(1) + ' %');
      }

      /* 17.7 Kontekstringen: uten den slutter modellen i skråningsfoten, og man
         ser ikke om vegen går i ei li eller over en rygg. Kolonnene i ringen har
         terreng, men ingen prosjektert flate. */
      {
        const gg = Veg3d._sisteGitter;
        this.sjekk('det er lagt kontekstkolonner på hver side', gg.kn > 0, gg.kn + ' per side');
        let ringMedGrav = 0, ringMedTerreng = 0;
        for (let j = 0; j < gg.nh; j++) {
          for (const i of [0, gg.nb - 1]) {
            const k = j * gg.nb + i;
            if (!gg.finnes[k]) continue;
            if (gg.harGrav[k]) ringMedGrav++;
            if (Number.isFinite(gg.zT[k])) ringMedTerreng++;
          }
        }
        this.sjekk('ringen er rent terreng, uten prosjektert flate', ringMedGrav === 0,
          ringMedGrav + ' celler');
        this.sjekk('og ringen har terrenghøyder', ringMedTerreng > 5, ringMedTerreng + ' celler');
        Veg3d.kontekst = 0;
        Veg3d._gitterFor = null;
        const utan = Veg3d._gitter(1);
        this.sjekk('«uten terreng rundt» gir ingen ring', utan.kn === 0, utan.kn + ' kolonner');
        Veg3d.kontekst = 30;
        Veg3d._gitterFor = null;
      }

      /* 17.8 NAVIGERINGEN.
         Modellen var i orden lenge før den var til å bruke: man kunne snu og
         zoome, men ikke flytte seg. Zoomet man inn på en fylling, var eneste
         vei til den neste å zoome helt ut igjen. Prøvene under holder de fire
         grepene i live. */
      {
        const o = document.getElementById('veg3dover');
        const rr = () => o.getBoundingClientRect();
        const mus = (type, x, y, opt) => o.dispatchEvent(new MouseEvent(type, Object.assign(
          { bubbles: true, cancelable: true, clientX: rr().left + x, clientY: rr().top + y, button: 0 }, opt || {})));
        const opp = (x, y, opt) => window.dispatchEvent(new MouseEvent('mouseup', Object.assign(
          { bubbles: true, cancelable: true, clientX: rr().left + x, clientY: rr().top + y, button: 0 }, opt || {})));

        // venstre dra snur, og bare det
        const y0 = Veg3d.yaw, px0 = Veg3d.panX || 0;
        mus('mousedown', 200, 200); mus('mousemove', 260, 220); opp(260, 220);
        await this.vent(160);
        this.sjekk('venstre dragning snur modellen', Math.abs(Veg3d.yaw - y0) > 5,
          y0.toFixed(0) + ' → ' + Veg3d.yaw.toFixed(0));
        this.sjekk('og flytter den ikke', Math.abs((Veg3d.panX || 0) - px0) < 1e-9);

        // høyre dra flytter, og bare det
        const y1 = Veg3d.yaw, px1 = Veg3d.panX || 0, py1 = Veg3d.panY || 0;
        mus('mousedown', 200, 200, { button: 2 }); mus('mousemove', 245, 230, { button: 2 }); opp(245, 230, { button: 2 });
        await this.vent(160);
        this.naer('høyre dragning flytter like langt som musa', (Veg3d.panX || 0) - px1, 45, 0.01);
        this.naer('også loddrett', (Veg3d.panY || 0) - py1, 30, 0.01);
        this.sjekk('og snur den ikke', Math.abs(Veg3d.yaw - y1) < 1e-9);

        // shift+dra flytter òg – for den som bare har én knapp
        const px2 = Veg3d.panX || 0;
        mus('mousedown', 200, 200, { shiftKey: true }); mus('mousemove', 180, 200, { shiftKey: true }); opp(180, 200, { shiftKey: true });
        await this.vent(160);
        this.naer('shift og dra flytter også', (Veg3d.panX || 0) - px2, -20, 0.01);

        Veg3d.nullstill();
        await this.vent(160);
        const gg = Veg3d._sisteGitter;

        /* Et klikk velger stedet. Uten dette ser man en fylling i modellen uten
           å kunne komme til den. */
        /* MIDT I MODELLEN, IKKE PÅ KANTEN.
           Første treff i en skanning ovenfra-og-ned er alltid ytterkanten, og
           fire zoomsteg der tar punktet utenfor. Punktet i midten av treffene
           er det prøven egentlig vil måle på. */
        /* STASJONEN SETTES FØR SKANNINGEN, IKKE ETTER.
           Her sto skanningen først og `settTverrStasjon(0)` etterpå. Men å
           flytte stasjonen flytter DREIEPUNKTET – se `stasjonEndret` – og
           dermed kameraet, så klikket landet på koordinater som ikke lenger
           pekte på det man hadde funnet. Målt: skanningen fant rad 30 (stasjon
           150), klikket traff rad 18 (stasjon 90).
           Prøven var avhengig av at kameraet tilfeldigvis ikke flyttet seg. Nå
           står det stille når punktet velges. */
        App.settTverrStasjon(0);
        await this.vent(160);
        const alle = [];
        for (let y = 20; y < o.clientHeight - 20; y += 7) {
          for (let x = 20; x < o.clientWidth - 20; x += 7) {
            const t = Veg3d._slaOpp({ x, y }, o);
            if (t && t.k >= 0) alle.push({ x, y, k: t.k });
          }
        }
        /* IKKE PÅ EN RADGRENSE. Et syntetisk klikk får `clientX/Y` rundet til
           hele piksler, mens lerretet nå står på en brøkdel av en piksel
           (2 px kanter × 1,25 skalering). Lå midten av treffene rett på grensa
           mellom to rader, traff klikket naboraden. Velg det nærmeste treffet
           fra midten der alle naboene en piksel unna er samme rad. */
        const rad = (x, y) => { const t = Veg3d._slaOpp({ x, y }, o); return t && t.k >= 0 ? (t.k / gg.nb) | 0 : -1; };
        const stoedig = p => [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].every(([dx, dy]) => rad(p.x + dx, p.y + dy) === rad(p.x, p.y));
        const midt = (alle.length / 2) | 0;
        let treff = null;
        for (let d = 0; d < alle.length && !treff; d++) {
          for (const i of [midt + d, midt - d]) if (!treff && alle[i] && stoedig(alle[i])) treff = alle[i];
        }
        this.sjekk('det finnes noe å klikke på i modellen', !!treff);
        if (treff) {
          mus('mousedown', treff.x, treff.y); opp(treff.x, treff.y);
          await this.vent(160);
          const j = (treff.k / gg.nb) | 0;
          /* SNITTET STÅR PÅ ET PROFIL. `settTverrStasjon` runder til nærmeste
             profil, og gitteret har rader mellom profilene. Prøven ventet raden
             selv, og traff bare så lenge midten av treffene tilfeldigvis var en
             profilrad – med et lerret av en annen størrelse ble 195 til 190. */
          const ventet = App.resultat.profiler.reduce((b, p) => (Math.abs(p.s - gg.s[j]) < Math.abs(b.s - gg.s[j]) ? p : b)).s;
          this.naer('klikk i modellen flytter snittet dit', App.tverrStasjon, ventet, 0.01);
        }

        /* PILTASTEN SKAL GÅ ETT HAKK, IKKE TO.
           App-en har sin egen piltasthåndtering på document. Uten
           stopPropagation kjørte begge, og hvert trykk ble to profiler – og
           shift-spranget på ti ble elleve. */
        const steg = App.resultat.profilsteg || 5;
        App.settTverrStasjon(gg.s[(gg.nh / 2) | 0]);
        await this.vent(80);
        const sA = App.tverrStasjon;
        o.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await this.vent(120);
        this.naer('piltast går nøyaktig ett profil', App.tverrStasjon - sA, steg, 0.01);
        const sB = App.tverrStasjon;
        o.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, shiftKey: true }));
        await this.vent(120);
        this.naer('og shift går nøyaktig ti', App.tverrStasjon - sB, 10 * steg, 0.01);

        /* HJULET SKAL ZOOME MOT MARKØREN.
           Regnes forskyvningen fra feil nullpunkt, SIGER bildet bortover for
           hvert hakk – man zoomer inn på noe og ender et helt annet sted.
           Prøven zoomer inn fire hakk og krever at samme node står under
           markøren etterpå. */
        if (treff) {
          const rz = rr();
          const foer = Veg3d._slaOpp({ x: treff.x, y: treff.y }, o);
          for (let i = 0; i < 4; i++) {
            o.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100,
              clientX: rz.left + treff.x, clientY: rz.top + treff.y }));
            await this.vent(60);
          }
          /* Hjulet tegnes nå av skjermkortet, og det skarpe bildet kommer når
             hjulet har stått i 150 ms. Leses oppslaget før, kan det svare fra
             bildet FØR zoomen – og da besto prøven uten å ha prøvd noe. */
          await this.vent(250);
          const etter = Veg3d._slaOpp({ x: treff.x, y: treff.y }, o);
          /* Kravet er at markøren blir stående PÅ SAMME STED, ikke på nøyaktig
             samme node. Står punktet på grensen mellom to celler, avgjør en
             brøkdels piksel hvilken av dem oppslaget treffer, og et krav om
             eksakt likhet ville falt tilfeldig. Feilen prøven finnes for –
             forskyvningen regnet fra feil nullpunkt – sendte markøren titalls
             celler unna, som regel helt ut i bakgrunnen. */
          /* MÅLT I METER, IKKE I CELLER.
             Cellene på tvers av vegen er en tredels meter brede, så nitten
             celler er seks meter – men de er også bare et par piksler på
             skjermen, og et par piksler er ikke det prøven er til for. Feilen
             den finnes for – forskyvningen regnet fra feil nullpunkt – flyttet
             markøren titalls meter, som regel helt ut i bakgrunnen. */
          const gg3 = Veg3d._sisteGitter;
          const meter = (etter && etter.k >= 0 && foer && foer.k >= 0)
            ? Math.hypot(gg3.wx[etter.k] - gg3.wx[foer.k], gg3.wy[etter.k] - gg3.wy[foer.k])
            : Infinity;
          this.sjekk('hjulet zoomer mot markøren, ikke mot midten',
            meter <= 8,
            Number.isFinite(meter) ? meter.toFixed(1) + ' m unna' : 'markøren havnet i bakgrunnen');
          Veg3d.nullstill();
          await this.vent(120);
        }
      }

      /* 17.9 «Hele vegen» er utgangspunktet, ikke et vindu på hundre meter. */
      {
        /* FORVALGET MÅ LESES DER DET STÅR, IKKE AV FELTET PRØVEN SELV HAR SATT.
           Her sto `Veg3d.vindu === 0` alene. Men 17.5, 189 linjer over, setter
           nettopp det feltet til 0 for å måle at hele vegen ikke bygges om for
           hvert dratt i skyveren – så påstanden leste sitt eget oppsett og sto
           grønn uansett hva ui-veg3d.js har som forvalg. Feilen prøven finnes
           for er den som står beskrevet over `vindu:` i ui-veg3d.js: der sto det
           100 – hundre meter til hver side – og da ser man ikke hvor på
           STREKKET det svulmer ut. Den endringen merket prøven ikke.

           Et overskrevet forvalg er ikke til å hente ut av objektet igjen, så
           tallet leses fra kilden – den samme fila nettleseren lastet – og måles
           på tre ting: at det er 0, at velgeren viser samme tall som sitt eget
           forvalgte alternativ (ellers viser modellen noe annet enn menyen sier
           idet programmet åpnes), og at et gitter bygd med det tallet faktisk
           får med hver eneste profil. Går kilden ikke an å lese, er prøven RØD:
           da kan den ikke måle, og skal ikke melde grønt. */
        const velger = document.getElementById('v3_vindu');
        const forvalgt = velger && velger.querySelector('option[selected]');
        const kilde = document.querySelector('script[src*="ui-veg3d"]');
        let standard = NaN, kildefeil = '';
        if (!kilde) kildefeil = 'fant ingen script-tagg for ui-veg3d.js';
        else {
          try {
            const tekst = await (await fetch(kilde.src)).text();
            const m = tekst.match(/^\s*vindu:\s*(-?[\d.]+)\s*,/m);
            if (m) standard = parseFloat(m[1]);
            else kildefeil = 'fant ingen «vindu:» i ' + kilde.src;
          } catch (e) { kildefeil = 'kom ikke til ' + kilde.src + ': ' + e.message; }
        }
        this.sjekk('hele vegen er forvalget i ui-veg3d.js', standard === 0,
          kildefeil || '±' + standard + ' m');
        this.sjekk('og velgeren står på det samme',
          !!velger && parseFloat(velger.value) === standard,
          (velger ? velger.value : 'ingen velger') + ' mot forvalget ' + standard);
        this.sjekk('og velgerens eget forvalgte alternativ er det samme',
          !!forvalgt && parseFloat(forvalgt.value) === standard,
          (forvalgt ? forvalgt.value : 'ingen option[selected]') + ' mot ' + standard);
        /* Og tallet skal BETY hele vegen: et gitter bygd med forvalget får med
           hver profil. Med 100 dekker det bare strekket rundt snittet.
           `_gitter` rører ikke `_sisteGitter` – bare bufferet – så resten av
           17.9 måler fortsatt på det bildet som står på skjermen. */
        const foerVindu = Veg3d.vindu;
        if (Number.isFinite(standard)) Veg3d.vindu = standard;
        Veg3d._gitterFor = null;
        const gStd = Veg3d._gitter(1);
        this.sjekk('og forvalget gir et gitter med alle profilene',
          !!gStd && gStd.nh === App.resultat.profiler.length,
          gStd ? gStd.nh + ' av ' + App.resultat.profiler.length : 'ingen gitter');
        Veg3d.vindu = foerVindu;
        Veg3d._gitterFor = null;
        /* Den gamle påstanden blir stående, men med det navnet den faktisk
           måler: 17.8 dreier, klikker, zoomer og nullstiller mellom 17.5 og
           her, og ingen av de grepene har lov til å skru vinduet på igjen. */
        this.sjekk('og ingenting i navigeringen skrudde vinduet på igjen',
          Veg3d.vindu === 0, '±' + Veg3d.vindu + ' m');
        const gg = Veg3d._sisteGitter;
        this.sjekk('alle profilene er med', gg.nh === App.resultat.profiler.length,
          gg.nh + ' av ' + App.resultat.profiler.length);

        /* Dreiningen skal MÅLES. En lang veg lagt på tvers av en høy, smal rute
           må krympe til en tråd; prøven krever at utgangsstillingen ikke er
           dårligere enn det andre valget. */
        /* Rammen settes ÉN gang, når 3D slås på. Prøven over har endret både
           vindu og kontekstring siden da, altså selve gitteret – så den må be
           om en ny innramming før den måler, ellers måler den en dreining som
           ble valgt for et annet gitter. */
        Veg3d.nullstill();
        await this.vent(150);
        const gg2 = Veg3d._sisteGitter;
        const c2 = document.getElementById('veg3d');
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const yaw0 = Veg3d.yaw;
        const skalaVed = v => {
          const f = Veg3d.yaw; Veg3d.yaw = v;
          const t = Veg3d._tilpassSkala(c2.clientWidth * dpr, c2.clientHeight * dpr, gg2);
          Veg3d.yaw = f; return t.skala;
        };
        /* Innenfor fem prosent, ikke eksakt.
           Rammen settes i det øyeblikket 3D slås på; lerretet kan ha endret seg
           noen piksler siden da, og når modellen er omtrent like bred som den er
           lang står de to valgene så nær hverandre at et par piksler snur dem.
           Feilen prøven finnes for er en HELT annen størrelsesorden: en to
           kilometer lang veg lagt på tvers av en høy, smal rute blir en tråd,
           og forholdet er da tre til ti ganger – ikke to prosent. */
        const valgt = skalaVed(yaw0), andre = skalaVed(yaw0 + 90);
        this.sjekk('utgangsstillingen er den som gjør modellen størst',
          valgt >= andre * 0.95,
          'valgt ' + valgt.toFixed(3) + ' mot ' + andre.toFixed(3));
      }

      /* 17.11 FYLDIG: MASSEN MALT HELT.
         Standardvisningen legger terrenget halvgjennomsiktig over graveflaten.
         Da blir en grunn skjæring og en grunn fylling nesten samme grå – man
         ser at det er gjort noe, men ikke hva. Prøven måler den faktiske
         fargen på skjermen, ikke at et flagg er satt: det er bildet som er
         leveransen her. */
      {
        /* HELE VEGEN, RAMMET INN, FØR DET MÅLES.
           Prøvene over flytter snittet, klikker i modellen (som nå setter
           dreiepunktet) og skrur på vindu og kontekstring. Måles fargen fra det
           utsnittet, kan man ende på et strekk som bare har skjæring – målt
           1 750 skjæringspiksler og NULL fyllingspiksler – og da sammenligner
           prøven en farge mot ingenting. */
        Veg3d.vindu = 0;
        Veg3d.kontekst = 30;
        Veg3d._gitterFor = null;
        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.nullstill();
        await this.vent(300);
        const c3 = document.getElementById('veg3d');
        const snittfarge = () => {
          const kk = c3.getContext('2d');
          const b = kk.getImageData(0, 0, c3.width, c3.height).data;
          const id = Veg3d._id, gg = Veg3d._sisteGitter;
          const gr = { skjaering: [0, 0, 0, 0], fylling: [0, 0, 0, 0] };
          for (let p = 0; p < id.length; p++) {
            const k2 = id[p];
            if (k2 < 0 || !gg.harGrav[k2] || gg.harVeg[k2]) continue;
            const v = gr[gg.d[k2] >= 0 ? 'skjaering' : 'fylling'];
            v[0] += b[p * 4]; v[1] += b[p * 4 + 1]; v[2] += b[p * 4 + 2]; v[3]++;
          }
          const snitt = v => v[3] ? [v[0] / v[3], v[1] / v[3], v[2] / v[3]] : null;
          return { skj: snitt(gr.skjaering), fyl: snitt(gr.fylling),
            nSkj: gr.skjaering[3], nFyl: gr.fylling[3] };
        };
        const avstand = (a, b2) => (a && b2)
          ? Math.hypot(a[0] - b2[0], a[1] - b2[1], a[2] - b2[2]) : 0;

        Veg3d.fyldig = false; Veg3d.glemFarger(); Veg3d.tegn();
        await this.vent(200);
        const lett = snittfarge();
        Veg3d.fyldig = true; Veg3d.glemFarger(); Veg3d.tegn();
        await this.vent(200);
        const fyldig = snittfarge();

        this.sjekk('prøven fant både skjæring og fylling på skjermen',
          !!(lett.skj && lett.fyl && fyldig.skj && fyldig.fyl),
          `lett ${lett.nSkj}/${lett.nFyl} · fyldig ${fyldig.nSkj}/${fyldig.nFyl} piksler`);
        if (lett.skj && lett.fyl && fyldig.skj && fyldig.fyl) {
          /* Kravet er at de to blir LETTERE Å SKILLE. Et absolutt fargekrav
             ville låst fargevalget i stilarket; dette måler nettopp det
             innstillingen er til for. */
          this.sjekk('fyldig skiller skjæring og fylling tydeligere',
            avstand(fyldig.skj, fyldig.fyl) > avstand(lett.skj, lett.fyl) * 1.5,
            'avstand ' + avstand(lett.skj, lett.fyl).toFixed(0)
            + ' → ' + avstand(fyldig.skj, fyldig.fyl).toFixed(0));
          this.sjekk('og skjæringen blir tydelig rød',
            fyldig.skj[0] > fyldig.skj[1] + 60 && fyldig.skj[0] > fyldig.skj[2] + 60,
            '[' + fyldig.skj.map(v => Math.round(v)).join(',') + ']');
          this.sjekk('mens fyllingen blir tydelig grønn',
            fyldig.fyl[1] > fyldig.fyl[0] + 40 && fyldig.fyl[1] > fyldig.fyl[2] + 25,
            '[' + fyldig.fyl.map(v => Math.round(v)).join(',') + ']');
        }

        /* Terrenget må ut av veien der det graves – ellers hjelper ingen
           farge, fordi sløret ligger oppå uansett. */
        const lagF = Veg3d._lagliste(Veg3d._sisteGitter, Veg3d._palett());
        const terrF = lagF.find(l => l.hoyde === Veg3d._sisteGitter.zT);
        this.sjekk('terrenget tegnes ugjennomsiktig utenfor inngrepet i fyldig',
          !!terrF && !(terrF.blanding > 0) && terrF.krev === Veg3d._sisteGitter.utenGrav);
        Veg3d.fyldig = false; Veg3d.glemFarger();
        const lagL = Veg3d._lagliste(Veg3d._sisteGitter, Veg3d._palett());
        const terrL = lagL.find(l => l.hoyde === Veg3d._sisteGitter.zT);
        this.sjekk('og halvgjennomsiktig over alt i den vanlige visningen',
          !!terrL && terrL.blanding > 0 && !terrL.krev);

        /* utenGrav må være det eksakte speilbildet. Er den bare «nesten»,
           faller en stripe celler ut av begge lag og modellen får hull. */
        const gg2 = Veg3d._sisteGitter;
        let feil = 0;
        for (let i = 0; i < gg2.finnes.length; i++) {
          if (!gg2.finnes[i]) continue;
          if (!!gg2.utenGrav[i] === !!gg2.harGrav[i]) feil++;
        }
        this.sjekk('terrengringen er det eksakte speilbildet av inngrepet',
          feil === 0, feil + ' celler i begge eller ingen');

        Veg3d.tegn();
        await this.vent(120);
      }

      /* 17.12 «FØR»: TERRENGET UTEN INNGREPET.
         Man ser hva som blir gjort ved å se det som lå der før ved siden av.
         Med bare «etter» er det umulig å vite om den grønne vingen ligger i ei
         li eller på et jorde. Prøven måler BILDET – at fargene forsvinner – og
         ikke bare at et flagg er satt: det er bildet som er leveransen. */
      {
        const c4 = document.getElementById('veg3d');
        const farger = () => {
          const kk = c4.getContext('2d');
          const b = kk.getImageData(0, 0, c4.width, c4.height).data;
          const bak = [b[0], b[1], b[2]];
          let kulor = 0, n = 0;
          for (let i = 0; i < b.length; i += 4 * 5) {
            const r = b[i], g2 = b[i + 1], bl = b[i + 2];
            if (r === bak[0] && g2 === bak[1] && bl === bak[2]) continue;
            n++;
            if (this.massefarge(r, g2, bl)) kulor++;
          }
          return { n, del: n ? kulor / n : 0 };
        };
        Veg3d.visFoer = false; Veg3d.tegn();
        await this.vent(180);
        const etter = farger();
        this.sjekk('det er noe å se i «etter»', etter.n > 500 && etter.del > 0.01,
          Math.round(100 * etter.del) + ' % farget');

        Veg3d.visFoer = true; Veg3d.tegn();
        await this.vent(180);
        const foer = farger();
        this.sjekk('«før» viser bare terreng – ingen skjæring eller fylling',
          foer.del === 0, Math.round(100 * foer.del) + ' % farget');
        this.sjekk('men terrenget står der fortsatt', foer.n > etter.n * 0.5,
          foer.n + ' mot ' + etter.n + ' piksler');
        /* FLAGGET VAR SATT FIRE LINJER OVER – DET VISSTE VI FRA FØR.
           Her sto `Veg3d.visFoer === true`, og det er nettopp det prøven
           selv skrev rett ovenfor. Påstanden het «det står i BILDET», og
           da må den lese bildet. Teksten males med `fillText` på
           overlegget (ui-3d.js), så den fanges der den faktisk skjer. */
        {
          const ov = Veg3d.over.getContext('2d');
          const gFT = ov.fillText;
          const malt = [];
          ov.fillText = function (s, ...r) { malt.push(String(s)); return gFT.apply(this, [s, ...r]); };
          try { Veg3d.tegn(); await this.vent(120); } finally { ov.fillText = gFT; }
          this.sjekk('og det står i bildet HVILKEN av de to man ser på',
            malt.some(t => /^FØR\b/.test(t)),
            malt.length ? malt.slice(0, 3).join(' | ') : 'ingen tekst malt');
        }

        Veg3d.visFoer = false; Veg3d.tegn();
        await this.vent(180);
        this.naer('og tilbake til «etter» gir samme bilde som før', farger().del, etter.del, 0.01);

        /* Mellomrom kikker: hold nede for før, slipp for etter. Å veksle er den
           eneste måten å SE forskjellen – to bilder ved siden av hverandre må
           man sammenligne, ett som blinker ser man. */
        const o4 = document.getElementById('veg3dover');
        o4.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
        await this.vent(150);
        this.sjekk('mellomrom kikker på terrenget', Veg3d.visFoer === true);
        o4.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true, cancelable: true }));
        await this.vent(150);
        this.sjekk('og slipper man, er inngrepet tilbake', Veg3d.visFoer === false);
      }

      /* 17.13 DREIEPUNKTET LIGGER I DET MAN SER PÅ.
         Modellen dreide om midten av HELE gitteret. På en to kilometer lang veg
         ligger den midten hundrevis av meter fra det man jobber med, og da er
         dreiing en slynge: motivet flyktet 91 piksler under musa på åtte
         dreininger, og man mistet det man så på.
         Med dreiepunktet I motivet er tallet algebraisk null – i fokuspunktet
         er X=Y=Z=0, altså px=cx og py=cy, uansett yaw, pitch, skala og
         overdrivning. Prøven måler det på skjermen, ikke i formelen. */
      {
        const o5 = document.getElementById('veg3dover');
        const c5 = document.getElementById('veg3d');
        const rr5 = () => o5.getBoundingClientRect();
        const mus5 = (t, x, y) => o5.dispatchEvent(new MouseEvent(t,
          { bubbles: true, cancelable: true, clientX: rr5().left + x, clientY: rr5().top + y, button: 0 }));
        const opp5 = (x, y) => window.dispatchEvent(new MouseEvent('mouseup',
          { bubbles: true, cancelable: true, clientX: rr5().left + x, clientY: rr5().top + y, button: 0 }));
        /* Rasterpiksel → skjermpiksel går via lerretets FAKTISKE rasterstørrelse,
           ikke via dpr: under dragning tegnes det i 60 % skala, og en omregning
           med dpr alene måler da noe annet enn den ser ut som. */
        const skjerm = k => {
          const g5 = Veg3d._sisteGitter, kam = Veg3d._sisteKam;
          const h5 = g5.harGrav[k] ? g5.zP[k] : g5.zT[k];
          const q = kam.punkt(g5.wx[k], g5.wy[k], h5);
          return { x: q.px * c5.clientWidth / Veg3d._sisteRb, y: q.py * c5.clientHeight / Veg3d._sisteRh };
        };

        Veg3d.nullstill();
        await this.vent(200);
        const treff5 = [];
        for (let y = 25; y < o5.clientHeight - 25; y += 9) {
          for (let x = 25; x < o5.clientWidth - 25; x += 9) {
            const t = Veg3d._slaOpp({ x, y }, o5);
            if (t && t.k >= 0) treff5.push(t.k);
          }
        }
        this.sjekk('det er en node å dreie om', treff5.length > 10, treff5.length + ' treff');
        if (treff5.length > 10) {
          const node = treff5[(treff5.length / 2) | 0];
          const dreiAtte = async () => {
            const start = skjerm(node);
            let verst = 0;
            for (let i = 0; i < 8; i++) {
              mus5('mousedown', 200, 200);
              mus5('mousemove', 200 + 45 * ((i % 3) - 1), 200 + 30 * (((i + 1) % 3) - 1));
              opp5(200, 200);
              await this.vent(170);
              const na = skjerm(node);
              verst = Math.max(verst, Math.hypot(na.x - start.x, na.y - start.y));
            }
            return verst;
          };

          Veg3d.nullstill(); await this.vent(200);
          const utenFokus = await dreiAtte();
          this.sjekk('uten dreiepunkt flykter motivet – slik det gjorde før',
            utenFokus > 10, Math.round(utenFokus) + ' px');

          Veg3d.nullstill(); await this.vent(200);
          Veg3d.settFokus(node, Veg3d._sisteGitter); Veg3d.tegn();
          await this.vent(150);
          const medFokus = await dreiAtte();
          this.sjekk('med dreiepunkt står det man ser på helt stille',
            medFokus <= 2, medFokus.toFixed(2) + ' px etter åtte dreininger');

          /* Låsen skal holde for ALT, ikke bare for dreining. */
          const foer = skjerm(node);
          Veg3d.skala *= 3; Veg3d.overdriv = 3; Veg3d.tegn();
          await this.vent(150);
          const etter = skjerm(node);
          this.naer('og gjennom zoom og overdrivning også',
            Math.hypot(etter.x - foer.x, etter.y - foer.y), 0, 2);
          Veg3d.overdriv = 1;

          /* Et klikk skal SETTE dreiepunktet – uten at bildet rikker seg. */
          Veg3d.nullstill(); await this.vent(200);
          let mal = null;
          for (let y = 40; y < o5.clientHeight - 40 && !mal; y += 11) {
            for (let x = 40; x < o5.clientWidth - 40; x += 11) {
              const t = Veg3d._slaOpp({ x, y }, o5);
              if (t && t.k >= 0) { mal = { x, y, k: t.k }; break; }
            }
          }
          if (mal) {
            const foerKlikk = skjerm(mal.k);
            mus5('mousedown', mal.x, mal.y); opp5(mal.x, mal.y);
            await this.vent(200);
            const etterKlikk = skjerm(mal.k);
            this.sjekk('et klikk setter dreiepunktet', !!Veg3d.fokus);
            this.naer('og bildet står stille mens det skjer',
              Math.hypot(etterKlikk.x - foerKlikk.x, etterKlikk.y - foerKlikk.y), 0, 2);
          }
        }
        /* Legg alt tilbake slik neste prøve finner det. Denne prøven skrur på
           både zoom, overdrivning og dreiepunkt, og en modell som står igjen
           utenfor lerretet får den neste til å måle på en tom flate. */
        Veg3d.overdriv = 1;
        Veg3d.fokus = null;
        Veg3d.panX = 0; Veg3d.panY = 0;
        Veg3d._skalaSatt = false;
        Veg3d.nullstill();
        await this.vent(300);
      }

      /* 17.14 PÅ BAKKEN: KAMERAET STÅR I MODELLEN, IKKE OVER DEN.
         En modell som dreier om en akse er et utstillingsobjekt. Den som skal
         vurdere en linje vil se den slik den blir sett – fra førerhuset. Her
         måles fire ting, og alle fire var feil i første forsøk:
           · gulvet er den FERDIGE flaten (i en skjæring lå kameraet 29 m for
             høyt fordi det tok det høyeste av terreng og gravflate),
           · kameraet går i METER PER SEKUND, ikke i hakk per tastetrykk,
           · det går JEVNT (snittets profilrutenett dro det i rykk på 2,2 og 2,8
             m annenhver gang),
           · og man ser LANGS vegen, ikke på tvers av den. */
      {
        const o6 = document.getElementById('veg3dover');
        const c6 = document.getElementById('veg3d');
        Veg3d.nullstill();
        await this.vent(250);
        const L6 = App.resultat.lengde;
        App.settTverrStasjon(L6 / 2);
        await this.vent(150);

        Veg3d.settModus('bakken');
        await this.vent(300);
        this.sjekk('«På bakken» setter kameraet i modellen', Veg3d.modus === 'bakken');
        this.sjekk('og knappen viser at man står der',
          document.getElementById('v3_bakken').getAttribute('aria-pressed') === 'true');

        const g6 = Veg3d._sisteGitter, kam6 = Veg3d._sisteKam;
        this.sjekk('kameraet har et øye – et punkt, ikke en retning', !!(kam6 && kam6.oye));

        /* GULVET ER DEN FERDIGE FLATEN.
           Står man på en veg i skjæring, står man PÅ VEGEN. Prøven finner en
           node der terrenget ligger merkbart over gravflaten og krever at gulvet
           følger gravflaten. Med `Math.max(zT, zP)` – som sto her – svevde man
           over skjæringen og så ingenting av den. */
        /* Den DYPESTE skjæringen på hele strekket, uansett hvor i profilen den
           ligger. Første utgave lette bare på senterlinja og bare dypere enn
           halvannen meter – og fant ingenting på prøvevegen, så hele kravet ble
           hoppet over uten et ord. En prøve som stilltiende forsvinner er verre
           enn ingen prøve: mutasjonen som satte det gamle maksimumet tilbake
           gikk rett gjennom med 502 av 502. */
        let dyp = null;
        for (let j = 0; j < g6.nh; j++) {
          for (let i = 0; i < g6.nb; i++) {
            const k = j * g6.nb + i;
            if (!g6.finnes[k] || !g6.harGrav[k]) continue;
            const kutt = g6.zT[k] - g6.zP[k];
            if (kutt > 0.5 && (!dyp || kutt > dyp.kutt)) {
              dyp = { s: g6.s[j], t: g6.tAkse[k], zP: g6.zP[k], zT: g6.zT[k], kutt };
            }
          }
        }
        this.sjekk('prøvevegen har en skjæring å måle gulvet i', !!dyp,
          dyp ? dyp.kutt.toFixed(1) + ' m på det dypeste' : 'fant ingen');
        if (dyp) {
          this.naer('gulvet i en skjæring er vegen, ikke det urørte terrenget',
            Veg3d._gulv(g6, dyp.s, dyp.t), dyp.zP, 0.3);
        }

        App.settTverrStasjon(L6 / 2);
        await this.vent(150);
        Veg3d.seFramover();
        Veg3d.tegn();
        await this.vent(220);
        const oye6 = Veg3d._bakkePos(Veg3d._sisteGitter);
        this.naer('øyet står kamH over gulvet – hverken i den eller over den',
          oye6.z - Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS, Veg3d.kamT), Veg3d.kamH, 0.01);

        /* SER MAN LANGS VEGEN? Et punkt på senterlinja rett fram skal ligge midt
           på skjermen, uansett hvor langt fram det er. Er yaw en halv grad feil,
           ser man ut i skogen. */
        const kam7 = Veg3d._sisteKam;
        for (const d of [3, 20, 50, 150]) {
          const pd = App.linje.punktVed(Veg3d.kamS + d);
          if (!pd) continue;
          const q = kam7.punkt(pd.x, pd.y, Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS + d, 0));
          this.sjekk('  ' + d + ' m fram ligger foran kameraet, ikke bak', q.w > 0,
            'dybde ' + q.w.toFixed(0) + ' m');
        }
        /* MÅLT TETT INNTIL, ikke langt fram. Blikket følger TANGENTEN, så i en
           kurve skal senterlinja 150 m fram ligge ut til siden – det er riktig,
           og en prøve som krevde midten der målte kurvaturen og ikke kameraet
           (den slo ut med 205 px på en R=120-kurve). Tre meter fram er derimot
           midten uansett kurve, og en yaw som er snudd, speilvendt eller 90
           grader feil flytter det punktet flere hundre piksler. */
        const pn7 = App.linje.punktVed(Veg3d.kamS + 3);
        const qn7 = kam7.punkt(pn7.x, pn7.y, Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS + 3, 0));
        this.sjekk('man ser LANGS vegen – senterlinja rett foran treffer midten',
          Math.abs(qn7.px - kam7.cx) < 30, Math.abs(qn7.px - kam7.cx).toFixed(1) + ' px unna midten');
        /* Tretti piksler er tre grader, altså sju centimeter sideveis på tre
           meter – det er kurven, ikke siktet. Prøven skal fange en yaw som er
           snudd, speilvendt eller lagt på feil akse, og alle tre bommer med
           titalls grader. En strammere grense ville bare målt radien. */
        const bak6 = App.linje.punktVed(Math.max(0, Veg3d.kamS - 50));
        this.sjekk('og det som er bak, er bak',
          kam7.punkt(bak6.x, bak6.y, Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS - 50, 0)).w < 0);

        /* FART I METER PER SEKUND.
           `_bakkeSteg(dt)` er hele bevegelsen; løkka over den gir bare `dt`.
           Prøven kaller den med kjent `dt`, så den måler farten og ikke
           nettleserens repetasjonsrate eller maskinens bildefrekvens. */
        const gaa6 = (taster, dt) => {
          Veg3d._taster = new Set(taster);
          Veg3d._bakkeSteg(dt);
          Veg3d._taster = new Set();
        };
        Veg3d.kamT = 0;
        Veg3d.kamH = 2;
        Veg3d.fartsfaktor = 1;
        /* FARTSPRØVENE GJELDER FLYGING. Regelen «farten følger øyehøyden» er en
           flyregel: går man, står høyden i 1,7 m og regelen har ingenting å
           følge. Og går man, stopper man mot vegkanten etter tre meter, så en
           sidelengs måling ville målt veggen og ikke farten. */
        Veg3d.settFerd('fly');
        Veg3d.kamH = 2;
        /* Prøven måler ETT skritt og bruker det som målestokk for de andre. Sto
           tallet 2,2 skrevet inn her, ville prøven brutt hver gang noen justerte
           grunnfarten – og det som faktisk skal holde er FORHOLDENE: bakover er
           like langt som framover, Shift ganger med 3,5, et halvt sekund er
           halvparten, og på skrå er man ikke raskere enn rett fram.
           Selve grunnfarten har bare ett krav, og det er et brukskrav: et
           menneskelig napp på tasten skal SYNES. */
        let f6 = Veg3d.kamS; gaa6(['w'], 1);
        const enhet6 = Veg3d.kamS - f6;
        this.sjekk('et napp på W flytter deg langt nok til at man ser det',
          enhet6 >= 4 && enhet6 <= 9, enhet6.toFixed(2) + ' m i sekundet på gangfart');
        f6 = Veg3d.kamS; gaa6(['s'], 1);
        this.naer('S går like langt bakover', Veg3d.kamS - f6, -enhet6, 0.05);
        f6 = Veg3d.kamS; gaa6(['w', 'shift'], 1);
        this.naer('Shift løper', Veg3d.kamS - f6, enhet6 * 3.5, 0.05);
        f6 = Veg3d.kamS; gaa6(['w'], 0.5);
        this.naer('et halvt sekund er halvparten – farten er per SEKUND',
          Veg3d.kamS - f6, enhet6 / 2, 0.05);

        /* To taster samtidig skal gi ETT skritt på skrå, ikke to skritt etter
           hverandre – ellers går man raskere på skrå enn rett fram. */
        f6 = Veg3d.kamS;
        const t6 = Veg3d.kamT;
        gaa6(['w', 'd'], 1);
        this.naer('W og D samtidig går på skrå, ikke fortere',
          Math.hypot(Veg3d.kamS - f6, Veg3d.kamT - t6), enhet6, 0.06);
        Veg3d.kamT = 0;

        /* FARTSFAKTOREN ER DEN VARIGE INNSTILLINGEN.
           Grunnfarten følger øyehøyden, men på en veg som er to kilometer lang
           er gangfart tolv minutter fra ende til ende. Shift løper, men den må
           holdes; faktoren står til man endrer den. */
        Veg3d.settFart(4);
        f6 = Veg3d.kamS; gaa6(['w'], 1);
        this.naer('fartsfaktoren ganger farten', Veg3d.kamS - f6, enhet6 * 4, 0.1);
        Veg3d.settFart(1000);
        this.sjekk('men den kan ikke skrus opp til noe man ikke kan styre',
          Veg3d.fartsfaktor <= 16, Veg3d.fartsfaktor + '×');
        Veg3d.settFart(0.0001);
        this.sjekk('og ikke ned til stillstand heller', Veg3d.fartsfaktor >= 0.25,
          Veg3d.fartsfaktor + '×');
        /* + og − gjør det samme som velgeren, og velgeren skal vise det. */
        Veg3d.settFart(1);
        Veg3d._bakkeTast({ key: '+', preventDefault() {}, stopPropagation() {} });
        this.sjekk('«+» skrur farten opp', Veg3d.fartsfaktor > 1.3, Veg3d.fartsfaktor.toFixed(2) + '×');
        const velger6 = document.getElementById('v3_fart');
        if (velger6) {
          this.sjekk('og velgeren følger med, så den aldri lyver om farten',
            Math.abs(+velger6.value - Veg3d.fartsfaktor) <= Veg3d.fartsfaktor,
            'velger ' + velger6.value + ' mot ' + Veg3d.fartsfaktor.toFixed(2));
        }
        Veg3d._bakkeTast({ key: '-', preventDefault() {}, stopPropagation() {} });
        this.naer('og «−» tilbake igjen', Veg3d.fartsfaktor, 1, 0.02);
        Veg3d.fartsfaktor = 1;

        /* JEVNT. Snittet hopper i profiler; kameraet skal ikke. Målt før dette:
           2,20 og 2,80 m annenhver gang, fordi omtegningen av tverrprofilen
           leste stasjonen tilbake og dro kameraet mot rutenettet. */
        /* JAMNE SKRITT ER ET GÅ-KRAV. Flyr man, står høyden stille som en KOTE
           mens terrenget ruller under, så farten – som følger høyden over
           bakken – endrer seg av seg selv. Det er riktig flyging, og feil sted
           å måle om profilrutenettet drar i kameraet. */
        Veg3d.settFerd('gaa');
        App.settTverrStasjon(L6 / 2);
        Veg3d.kamH = 2;
        const skritt = [];
        for (let i = 0; i < 8; i++) { const a6 = Veg3d.kamS; gaa6(['w'], 1); skritt.push(Veg3d.kamS - a6); }
        const spenn = Math.max(...skritt) - Math.min(...skritt);
        this.sjekk('åtte skritt er åtte like skritt – profilrutenettet drar ikke i kameraet',
          spenn < 0.02, 'spenn ' + spenn.toFixed(3) + ' m');

        /* FARTEN FØLGER HØYDEN – NÅR MAN FLYR. Én kontroll for en fylling på
           tretti meter og en veg på to kilometer. Går man, står høyden i 1,7 m,
           og da har regelen ingenting å følge; det er derfor den hører hjemme
           her og ikke i gåprøvene over. */
        Veg3d.settFerd('fly');
        Veg3d.kamH = 60;
        f6 = Veg3d.kamS; gaa6(['w'], 1);
        this.sjekk('hever man seg, går man fortere – uten en eneste innstilling',
          (Veg3d.kamS - f6) > enhet6 * 8, (Veg3d.kamS - f6).toFixed(0) + ' m/s på 60 m høyde mot '
            + enhet6.toFixed(1) + ' på bakken');
        Veg3d.kamH = 2;

        const h6 = Veg3d.kamH; gaa6(['e'], 1);
        this.sjekk('E hever øyet', Veg3d.kamH > h6 * 2, h6.toFixed(1) + ' → ' + Veg3d.kamH.toFixed(1) + ' m');
        gaa6(['q'], 4);
        this.sjekk('Q senker det igjen, men aldri ned i bakken', Veg3d.kamH >= 1.59,
          Veg3d.kamH.toFixed(2) + ' m over bakken');

        /* SKYVEREN ER OGSÅ EN KAMERAKONTROLL. Flytter noen andre stasjonen –
           skyveren, ◀ ▶, et klikk i kartet – skal kameraet dit. */
        App.settTverrStasjon(L6 * 0.75);
        await this.vent(120);
        this.naer('flytter man snittet, følger kameraet med',
          Veg3d.kamS, App.tverrStasjon, 0.01);

        /* Tastene skal legges NED, ikke utføres. Det er løkka som går. */
        Veg3d._taster = new Set();
        o6.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
        this.sjekk('en tast som holdes nede blir liggende nede', Veg3d._taster.has('w'));
        o6.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true, cancelable: true }));
        this.sjekk('og slippes når den slippes', !Veg3d._taster.has('w'));
        o6.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        this.sjekk('piltastene gjør det samme som WASD', Veg3d._taster.has('arrowup'));
        Veg3d._taster = new Set();

        /* Bildet må ikke rakne mens man går. Nærplanet klipper i kamerarommet;
           gjøres det etter divisjonen, smører trekanter seg over hele skjermen
           og dekningen hopper. */
        const dekning6 = () => {
          const kk = c6.getContext('2d');
          const b = kk.getImageData(0, 0, c6.width, c6.height).data;
          const bg = [b[0], b[1], b[2]];
          let n = 0, tot = 0;
          for (let i = 0; i < b.length; i += 4 * 5) {
            tot++;
            if (Math.abs(b[i] - bg[0]) + Math.abs(b[i + 1] - bg[1]) + Math.abs(b[i + 2] - bg[2]) > 8) n++;
          }
          return 100 * n / tot;
        };
        App.settTverrStasjon(L6 / 2);
        Veg3d.seFramover();
        Veg3d.tegn();
        await this.vent(200);
        const rad6 = [];
        for (let i = 0; i < 6; i++) {
          gaa6(['w'], 1.2);
          Veg3d.tegn();
          await this.vent(140);
          rad6.push(dekning6());
        }
        let hopp = 0;
        for (let i = 1; i < rad6.length; i++) hopp = Math.max(hopp, Math.abs(rad6[i] - rad6[i - 1]));
        this.sjekk('bildet holder seg mens man går – nærplanet smører ikke',
          hopp < 12 && rad6.every(v => v > 15),
          'største sprang ' + hopp.toFixed(1) + ' prosentpoeng');

        /* Esc og ↺ er begge veien hjem, og knappen skal slippe seg selv. */
        o6.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await this.vent(250);
        this.sjekk('Esc tar deg opp igjen', Veg3d.modus === 'oversikt');
        this.sjekk('og knappen slipper seg selv',
          document.getElementById('v3_bakken').getAttribute('aria-pressed') === 'false');
        Veg3d.settModus('bakken');
        await this.vent(200);
        Veg3d.nullstill();
        await this.vent(250);
        this.sjekk('↺ er også veien hjem fra bakken', Veg3d.modus === 'oversikt');
        this.sjekk('  og knappen fulgte med dit også',
          document.getElementById('v3_bakken').getAttribute('aria-pressed') === 'false');

        Veg3d.kamT = 0;
        Veg3d.kamH = 2;
        App.settTverrStasjon(L6 / 2);
        await this.vent(200);
      }

      /* 17.15 «ETTER»: LANDSKAPET SLIK DET BLIR.
         «Før» viser det som ligger der i dag. «Etter» viser det som står igjen
         når alt er ferdig – og det er bildet man legger i et tilbud.
         Den store fellen er å bygge den på `zP`. zP er jordarbeidsflaten, ikke
         ferdig nivå: under vegbanen ligger den bærelag pluss slitelag lavere,
         med standardmalen 0,70 m. En «etter»-visning på zP viser en veg som
         ligger sytti centimeter for lavt, og det ser helt troverdig ut. */
      {
        const c7 = document.getElementById('veg3d');
        Veg3d.settModus('oversikt');
        Veg3d.nullstill();
        await this.vent(280);
        const g7 = Veg3d._sisteGitter;
        this.sjekk('gitteret bærer en ferdig flate', !!(g7 && g7.zEtter));
        if (g7 && g7.zEtter) {
          /* FERDIG NIVÅ ER zVeg DER VEGBANEN FINNES, jordarbeidsflaten ellers.
             Masken må sjekkes for hånd: zVeg er en Float32Array som står på 0
             der vegbanen ikke er fylt, og uten sjekken faller halve modellen
             til kote 0. */
          let avvik = 0, medVeg = 0, storsteOb = 0, nuller = 0;
          for (let k = 0; k < g7.nb * g7.nh; k++) {
            if (!g7.finnes[k]) continue;
            const skal = g7.harVeg[k] ? g7.zVeg[k] : g7.zP[k];
            if (Math.abs(g7.zEtter[k] - skal) > 1e-6) avvik++;
            if (g7.harVeg[k]) { medVeg++; storsteOb = Math.max(storsteOb, g7.zVeg[k] - g7.zP[k]); }
            if (g7.zEtter[k] === 0) nuller++;
          }
          this.sjekk('ferdig flate er vegbanen der den finnes, jordarbeid ellers',
            avvik === 0, avvik + ' noder feil');
          this.sjekk('  og vegbanen ligger OVER planum – ikke på det', storsteOb > 0.3,
            'overbygning ' + storsteOb.toFixed(2) + ' m');
          this.sjekk('ingen node falt til kote 0 – masken ble sjekket', nuller === 0,
            nuller + ' noder på null');
          this.sjekk('  (og det var vegbane å måle på)', medVeg > 50, medVeg + ' noder');
        }

        /* BILDET, ikke bare flagget. «Etter» skal være landskapet: ingen rød
           skjæring, ingen grønn fylling, én sammenhengende flate. */
        const farger7 = () => {
          const kk = c7.getContext('2d');
          const b = kk.getImageData(0, 0, c7.width, c7.height).data;
          const bak = [b[0], b[1], b[2]];
          let kulor = 0, n = 0;
          for (let i = 0; i < b.length; i += 4 * 5) {
            const r = b[i], g2 = b[i + 1], bl = b[i + 2];
            if (r === bak[0] && g2 === bak[1] && bl === bak[2]) continue;
            n++;
            if (this.massefarge(r, g2, bl)) kulor++;
          }
          return { n, del: n ? kulor / n : 0 };
        };
        Veg3d.settVisning('vanlig'); await this.vent(200);
        const vanlig7 = farger7();
        Veg3d.settVisning('etter'); await this.vent(220);
        const etter7 = farger7();
        this.sjekk('«etter» har ingen massefarger – det er et landskap, ikke et regnskap',
          etter7.del === 0, Math.round(100 * etter7.del) + ' % farget');
        this.sjekk('men modellen står der fortsatt', etter7.n > vanlig7.n * 0.7,
          etter7.n + ' mot ' + vanlig7.n + ' piksler');
        this.sjekk('  (og arbeidsbildet HAR massefarger å miste)', vanlig7.del > 0.01,
          Math.round(100 * vanlig7.del) + ' %');

        /* TRE BILDER, ETT AV GANGEN. To boolske flagg kunne stått på samtidig. */
        const trykt = () => ['foer', 'vanlig', 'etter']
          .filter(x => document.getElementById('v3_' + x)
            && document.getElementById('v3_' + x).getAttribute('aria-pressed') === 'true');
        this.sjekk('nøyaktig én knapp er trykket inn', trykt().length === 1, trykt().join(','));
        this.sjekk('  og det er den som viser det man ser', trykt()[0] === 'etter');
        Veg3d.settVisning('foer'); await this.vent(200);
        this.sjekk('bytter man bilde, slipper den forrige knappen seg selv',
          trykt().length === 1 && trykt()[0] === 'foer', trykt().join(','));

        /* GULVET FØLGER FLATEN MAN SER. Sto det fast på planum, gikk man sytti
           centimeter nede i asfalten i «etter» og under bakken i «før». */
        App.settTverrStasjon(App.resultat.lengde / 2);
        await this.vent(150);
        /* MÅLT DER DET ER NOE Å MÅLE. Første utgave sto på midtstasjonen og
           krevde at «før» lå merkbart over planum. På prøvevegen ligger den
           stasjonen tilfeldigvis i dagen – åtte centimeter skilte – og prøven
           feilet på en tilfeldighet i stedet for på en feil. Her letes det opp
           en stasjon med minst en meter skjæring på senterlinja. */
        const gg7 = Veg3d._sisteGitter;
        let dypS = null;
        for (let j = 0; j < gg7.nh && !dypS; j++) {
          const k = j * gg7.nb + gg7.kn + Veg3d.SENTER;
          if (gg7.finnes[k] && gg7.harGrav[k] && gg7.zT[k] - gg7.zP[k] > 1) dypS = gg7.s[j];
        }
        this.sjekk('prøvevegen har en skjæring på senterlinja å stå i', dypS != null);
        if (dypS != null) App.settTverrStasjon(dypS);
        await this.vent(150);
        const gulv7 = v => { Veg3d.settVisning(v); return Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS, 0); };
        const gV = gulv7('vanlig'), gE = gulv7('etter'), gF = gulv7('foer');
        this.sjekk('i «etter» står man PÅ ferdig veg, ikke nede i den',
          gE > gV + 0.3, 'ferdig ' + gE.toFixed(2) + ' mot planum ' + gV.toFixed(2));
        this.sjekk('og i «før» står man på dagens mark, over skjæringen',
          gF > gV + 0.5, 'terreng ' + gF.toFixed(2) + ' mot planum ' + gV.toFixed(2));
        Veg3d.settVisning('vanlig');
        await this.vent(200);

        /* Mellomrom kikker fortsatt – og skal legge deg tilbake der du var,
           ikke i arbeidsbildet. Med en boolsk hukommelse var det umulig. */
        const o7 = document.getElementById('veg3dover');
        Veg3d.settVisning('etter'); await this.vent(150);
        o7.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
        await this.vent(150);
        this.sjekk('mellomrom kikker på «før» også fra «etter»', Veg3d.visning === 'foer');
        o7.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true, cancelable: true }));
        await this.vent(150);
        this.sjekk('og slipper man, er man tilbake i «etter» – ikke i arbeidsbildet',
          Veg3d.visning === 'etter', Veg3d.visning);
        Veg3d.settVisning('vanlig');
        await this.vent(150);
      }

      /* 17.16 VEIEN INN I BAKKEMODUS, OG TASTENE ETTERPÅ.
         Brukeren spurte «hvordan kommer man inn i modusen?» og meldte at W A S D
         ikke virket. Begge deler var sant, og prøvene over kunne ikke fange
         noen av dem: de kalte _bakkeSteg direkte og sendte tastene rett på
         lerretet, altså hoppet de over både veien inn og fokuset. */
      {
        const kb7 = document.getElementById('v3_bakken');
        this.sjekk('«På bakken» står framme, ikke bak et menyklikk',
          !!(kb7 && kb7.offsetParent), kb7 ? 'synlig' : 'finnes ikke');
        this.sjekk('  og den står sammen med Snitt og 3D – den er den tredje måten å se på',
          !!(kb7 && kb7.closest('.visvalg')));
        const meny7 = document.getElementById('v3_menypanel');
        this.sjekk('  og altså ikke inne i «Vis»-menyen', !(meny7 && meny7.contains(kb7)));

        Veg3d.settModus('oversikt');
        await this.vent(200);
        /* Menyen er position:fixed over lerretet. Står den åpen når man går ned
           på bakken, dekker den bildet man nettopp gikk ned i – og fordi
           lukkeregelen hopper over klikk INNI panelet, ble den stående. */
        document.getElementById('v3_meny').click();
        await this.vent(180);
        this.sjekk('menyen kan åpnes', !meny7.classList.contains('skjult'));
        kb7.click();
        await this.vent(500);
        this.sjekk('ett klikk tar deg ned på bakken', Veg3d.modus === 'bakken', Veg3d.modus);
        this.sjekk('  og menyen viker – den lå oppå bildet',
          meny7.classList.contains('skjult'));
        this.sjekk('  og lerretet har fokus, så tastene virker uten et klikk til',
          document.activeElement === document.getElementById('veg3dover'),
          document.activeElement.id || document.activeElement.tagName);

        /* TASTENE MÅ VIRKE OGSÅ NÅR FOKUS HAR SKLIDD BORT.
           Målt: etter et klikk i 3D-bildet sto activeElement på BODY, fordi
           dragningen kaller preventDefault og det avlyser fokusering. Da var
           W A S D døde uten at noe forklarte hvorfor. */
        document.activeElement.blur();
        this.sjekk('fokus kan gli bort til BODY', document.activeElement === document.body);
        Veg3d._taster = new Set();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
        this.sjekk('men tasten fanges likevel – vinduet lytter mens man står på bakken',
          Veg3d._taster.has('w'), [...Veg3d._taster].join(','));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true, cancelable: true }));
        this.sjekk('  og slippes når den slippes', !Veg3d._taster.has('w'));

        /* Men den som skriver et tall skal få skrive det. */
        const felt7 = document.querySelector('.faneinnhold.aktiv input[type=number]')
          || document.querySelector('input[type=number]');
        felt7 && felt7.focus();
        if (felt7 && document.activeElement === felt7) {
          Veg3d._taster = new Set();
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
          this.sjekk('skriver man i et felt, går tasten dit og ikke til kameraet',
            !Veg3d._taster.has('w'));
          felt7.blur();
        }

        /* Et klikk i bildet skal GI lerretet fokus, ikke ta det. */
        Veg3d._taster = new Set();
        document.body.focus();
        document.activeElement.blur();
        const ov7 = document.getElementById('veg3dover');
        const rr7 = ov7.getBoundingClientRect();
        ov7.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true,
          clientX: rr7.left + rr7.width / 2, clientY: rr7.top + rr7.height / 2, button: 0 }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true,
          clientX: rr7.left + rr7.width / 2, clientY: rr7.top + rr7.height / 2, button: 0 }));
        await this.vent(200);
        this.sjekk('et klikk i bildet gir lerretet fokus', document.activeElement === ov7,
          document.activeElement.id || document.activeElement.tagName);

        Veg3d.settModus('oversikt');
        await this.vent(250);
        this.sjekk('og ute av bakkemodus lar vinduet tastene være i fred',
          (() => { Veg3d._taster = new Set();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
            return !Veg3d._taster.has('w'); })());
        Veg3d.nullstill();
        await this.vent(200);
      }

      /* 17.17 FULLSKJERM.
         ⤢ gir panelet arbeidsflaten; ⛶ gir det hele skjermen. Prøven kan ikke
         BE om fullskjerm – nettleseren krever en ekte brukerbevegelse, og en
         syntetisk hendelse blir avvist. Den måler derfor det den kan: at
         knappen finnes begge steder, at den peker på et panel, og at
         omvisningen etter en fullskjermendring faktisk måler lerretene på
         nytt. Uten det siste ble modellen stående innrammet for den gamle
         størrelsen, som en frimerkestor tegning midt på en svart skjerm. */
      {
        const knapper7 = [...document.querySelectorAll('.fullskjermknapp')];
        this.sjekk('begge panelene har en fullskjermknapp', knapper7.length >= 2,
          knapper7.length + ' knapper');
        this.sjekk('  og hver av dem peker på et panel',
          knapper7.every(b => !!b.closest('.panel')));
        this.sjekk('  med navnet på panelet den fyller',
          knapper7.every(b => !!b.dataset.fullskjerm),
          knapper7.map(b => b.dataset.fullskjerm).join(','));
        /* Etter en fullskjermendring må innrammingen gjøres om. Flagget er det
           som styrer det, og prøven krever at hendelsen setter det. */
        /* FLAGGET ETTERPÅ ER FEIL STED Å SE.
           Her sto `_skalaSatt === false || ...`, og `||` gjorde halve kravet
           valgfritt. Men å bytte til `&&` er like galt, og det tok én rød
           kjøring å forstå: handleren setter BEGGE til false (app.js:6775)
           og tegner så begge (6776) – og `tegn()` setter flagget tilbake til
           true på den som faktisk RAMMES INN. Målt «veg true, tomt false»
           betyr altså at vegen ble rammet inn og at tomta ligger skjult og
           aldri ble tegnet. Begge deler er riktig.

           Det som skal måles er at nullstillingen SKJER, for begge. Derfor
           fanges skrivingene mens hendelsen går, ikke tilstanden etterpå. */
        const skriv = { veg: [], tomt: [] };
        const spion = (obj, boks) => {
          let v = obj._skalaSatt;
          Object.defineProperty(obj, '_skalaSatt', {
            configurable: true,
            get() { return v; },
            set(n) { boks.push(n); v = n; }
          });
          return () => { delete obj._skalaSatt; obj._skalaSatt = v; };
        };
        const avV = spion(Veg3d, skriv.veg), avT = spion(Tomt3d, skriv.tomt);
        try {
          Veg3d._skalaSatt = true; Tomt3d._skalaSatt = true;
          skriv.veg.length = 0; skriv.tomt.length = 0;
          document.dispatchEvent(new Event('fullscreenchange'));
          await this.vent(300);
        } finally { avV(); avT(); }
        this.sjekk('en fullskjermendring nullstiller innrammingen i BEGGE modellene',
          skriv.veg.includes(false) && skriv.tomt.includes(false),
          'veg [' + skriv.veg.join(',') + '], tomt [' + skriv.tomt.join(',') + ']');
        await this.vent(150);
      }

      /* 17.18 STREKENE I OVERLEGGET MÅ KLIPPES MOT ØYET.
         Fotlinje, vegkant, senterlinje og snittmerke ble tegnet ved å projisere
         hver node og trekke en strek mellom dem – uten å spørre om noden lå
         FORAN øyet. Sett ovenfra er det riktig; der er hele modellen foran.
         Står man i den, ligger halve vegen bak ryggen, og et punkt bak øyet får
         negativ dybde: px = cx + F·rx/w speiler det over til motsatt side av
         skjermen. Polylinja trakk da en strek fra et ekte punkt til et
         speilbilde, og bildet ble en vifte av streker ut fra midten – over
         himmelen, gjennom terrenget, tvers over alt.
         Prøven måler BILDET: hvor mange piksler overlegget dekker, og hvor mye
         det tallet svinger når man snur seg rundt. */
      {
        const ov8 = document.getElementById('veg3dover');
        const dekning8 = () => {
          const kk = ov8.getContext('2d');
          const b = kk.getImageData(0, 0, ov8.width, ov8.height).data;
          let n = 0, tot = 0;
          for (let i = 3; i < b.length; i += 4 * 3) { tot++; if (b[i] > 40) n++; }
          return 100 * n / tot;
        };
        Veg3d.settModus('oversikt');
        Veg3d.nullstill();
        await this.vent(250);
        const oppe8 = dekning8();
        this.sjekk('strekene finnes i oversikten', oppe8 > 0.2 && oppe8 < 12,
          oppe8.toFixed(2) + ' % av ruta');

        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.settModus('bakken');
        await this.vent(400);
        const rundt = [];
        for (const yaw of [0, 90, 180, 270]) {
          Veg3d.kamYaw = yaw; Veg3d.tegn();
          await this.vent(220);
          rundt.push(dekning8());
        }
        const verst8 = Math.max(...rundt), minst8 = Math.min(...rundt);
        this.sjekk('strekene dekker en liten del av bildet også på bakken',
          verst8 < 3.5, 'verst ' + verst8.toFixed(2) + ' % av ruta');
        this.sjekk('  og tallet svinger ikke når man snur seg – ingen vifte',
          verst8 - minst8 < 1.2,
          rundt.map(v => v.toFixed(2)).join(' / ') + ' %');

        /* Og det var noe å bomme på: den naive utgaven, uten klipping, måles
           her ved siden av. Uten den kunne prøven over passert på en modell
           uten streker i det hele tatt. */
        const ekte8 = Veg3d._verdensstrek;
        Veg3d._verdensstrek = function (k, punkter) {
          const kam = this._strekKam;
          if (!kam || !this._sisteRb) return;
          const b = this._strekB, h = this._strekH, rb = this._sisteRb, rh = this._sisteRh;
          k.beginPath();
          let teg = false;
          for (const q of punkter) {
            if (!q) { teg = false; continue; }
            const pr = kam.punkt(q.x, q.y, q.z);
            const sc = { x: pr.px * b / rb, y: pr.py * h / rh };
            if (teg) k.lineTo(sc.x, sc.y); else { k.moveTo(sc.x, sc.y); teg = true; }
          }
          k.stroke();
        };
        /* SAMME RETNINGER I BEGGE MÅLINGENE.
           Her sto [0, 180] mot de fire over, og en maks over to retninger mot
           en maks over fire er ikke den samme målingen – skjevheten går rett
           imot påstanden. Utslaget var en prøve som sviktet av og til: målt
           2,74 % uten klipping mot kravet 1,66 · 1,8 = 2,99, altså rødt i én
           kjøring og grønt i den neste. Det er verre enn en prøve som alltid
           feiler, for den blir avfeid som støy. */
        const naive = [];
        for (const yaw of [0, 90, 180, 270]) {
          Veg3d.kamYaw = yaw; Veg3d.tegn();
          await this.vent(220);
          naive.push(dekning8());
        }
        Veg3d._verdensstrek = ekte8;
        this.sjekk('uten klipping smører strekene seg utover – slik de gjorde',
          Math.max(...naive) > verst8 * 1.8,
          'uten ' + Math.max(...naive).toFixed(2) + ' % mot med ' + verst8.toFixed(2) + ' %');

        Veg3d.settModus('oversikt');
        Veg3d.nullstill();
        await this.vent(250);
      }

      /* 17.19 W GÅR DIT MAN SER, OGSÅ PÅ VEGEN – MEN SKINNA BEHOLDES.
         Her ble «fram» lagt rett på stasjonen. Snudde man seg nitti grader for å
         se på en fylling fra siden og trykket W, gled man SIDELENGS langs vegen:
         man så én vei og gikk en annen. Nå dreies de to tallene med vinkelen
         mellom blikket og vegen – posisjonen er fortsatt stasjon og avvik, så
         snittet ved siden av følger med og man kan ikke bli borte. */
      {
        const gaa9 = (t, dt) => {
          Veg3d._taster = new Set(t); Veg3d._bakkeSteg(dt); Veg3d._taster = new Set();
        };
        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.settModus('bakken');
        await this.vent(300);
        Veg3d.kamH = 2; Veg3d.fartsfaktor = 1; Veg3d.kamT = 0;
        Veg3d.seFramover();
        await this.vent(120);

        const s9 = Veg3d.kamS, t9 = Veg3d.kamT;
        gaa9(['w'], 1);
        const langs9 = Veg3d.kamS - s9, tvers9 = Veg3d.kamT - t9;
        this.sjekk('ser man langs vegen, går W langs vegen',
          langs9 > 3 && Math.abs(tvers9) < 0.2,
          langs9.toFixed(2) + ' m langs, ' + tvers9.toFixed(2) + ' m ut');

        /* Snu nitti grader og gå: nå skal man gå UT fra vegen, ikke langs den. */
        Veg3d.kamS = s9; Veg3d.kamT = 0;
        Veg3d.kamYaw += 90;
        const s10 = Veg3d.kamS, t10 = Veg3d.kamT;
        gaa9(['w'], 1);
        const langs10 = Veg3d.kamS - s10, tvers10 = Veg3d.kamT - t10;
        /* Forholdet, ikke det absolutte tallet: vegen svinger, så blikket peker
           aldri NØYAKTIG nitti grader på tangenten ved den nye stasjonen. Målt
           her ble det 0,34 m langs mot 4,49 m ut – syv prosent, altså rett vei.
           Den gamle utgaven ville gitt det motsatte: alt langs, ingenting ut. */
        /* Går man, er vegkanten veggen – rundt 2,8 m ut. Kravet må ligge under
           den, ellers måler prøven veggen og ikke retningen. */
        this.sjekk('snur man seg, går W dit man ser – ut fra vegen',
          Math.abs(tvers10) > 1.5 && Math.abs(langs10) < Math.abs(tvers10) * 0.2,
          langs10.toFixed(2) + ' m langs, ' + tvers10.toFixed(2) + ' m ut');
        this.sjekk('  men man er fortsatt PÅ strekket – skinna er ikke borte',
          Veg3d.kamS >= 0 && Veg3d.kamS <= App.resultat.lengde
          && Number.isFinite(Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS, Veg3d.kamT)));

        /* BLIKKET SVINGER MED VEGEN. Uten det holder man kompassretningen mens
           vegen dreier bort under, og W flytter deg kortere og kortere. */
        Veg3d.kamT = 0;
        Veg3d.seFramover();
        const yawFoer = Veg3d.kamYaw;
        const skritt9 = [];
        for (let i = 0; i < 8; i++) { const f = Veg3d.kamS; gaa9(['w'], 1); skritt9.push(Veg3d.kamS - f); }
        const spenn9 = Math.max(...skritt9) - Math.min(...skritt9);
        this.sjekk('åtte skritt er like lange også i en kurve – blikket svinger med vegen',
          spenn9 < 0.02, 'spenn ' + spenn9.toFixed(3) + ' m');
        this.sjekk('  og blikket dreide faktisk', Math.abs(Veg3d.kamYaw - yawFoer) > 0.5,
          (Veg3d.kamYaw - yawFoer).toFixed(1) + '° over ' + skritt9.length + ' skritt');

        Veg3d.settFerd('gaa');
        Veg3d.settModus('oversikt');
        Veg3d.kamT = 0; Veg3d.kamH = 2;
        Veg3d.nullstill();
        await this.vent(250);
      }

      /* 17.20 MODELLEN SKAL IKKE VÆRE ET SPEILBILDE AV KARTET.
         Dette lå i kameraet fra første dag og var usynlig: en terrengflate ser
         like troverdig ut speilvendt. Rotasjonen var venstrehendt – skjermens
         høyreakse var (cos a, sin a) der den skulle vært (−cos a, −sin a) – så
         modellen viste øst til høyre men NORD NEDOVER. Sett rett ovenfra var
         den et speilbilde av kartet, og på bakken lå høyre side av vegen til
         venstre i bildet.
         For et masseberegningsprogram er det ikke en skjønnhetsfeil: «fyllinga
         ligger på venstre side oppover» er da feil side, og det er den setningen
         som havner i et tilbud.
         Prøven binder bildet til KARTET, ikke til formelen: øst skal være til
         høyre og nord oppover når man ser rett ned, og høyre side av vegen skal
         ligge til høyre når man står på den og ser framover. */
      {
        Veg3d.settModus('oversikt');
        Veg3d.nullstill();
        await this.vent(250);
        const gS = Veg3d._sisteGitter;
        this.sjekk('det finnes et gitter å måle på', !!gS);
        if (gS) {
          /* NESTEN RETT NED: da skal bildet være kartet. */
          Veg3d.yaw = 0; Veg3d.pitch = 89;
          Veg3d.fokus = null; Veg3d.panX = 0; Veg3d.panY = 0;
          Veg3d._skalaSatt = false;
          Veg3d.tegn();
          await this.vent(300);
          const kS = Veg3d._sisteKam;
          const midt = { x: gS.midtX, y: gS.midtY, z: (gS.lav + gS.hoy) / 2 };
          const q0 = kS.punkt(midt.x, midt.y, midt.z);
          const qOst = kS.punkt(midt.x + 100, midt.y, midt.z);
          const qNord = kS.punkt(midt.x, midt.y + 100, midt.z);
          this.sjekk('sett rett ned ligger ØST til høyre, som i kartet',
            qOst.px - q0.px > 20, Math.round(qOst.px - q0.px) + ' px');
          this.sjekk('og NORD oppover, som i kartet',
            q0.py - qNord.py > 20, Math.round(q0.py - qNord.py) + ' px');
          /* Nordpila peker samme vei som nord faktisk går. Uten dette kunne
             begge være snudd, og de to feilene ville skjult hverandre. */
          const aP = -Veg3d.yaw * Math.PI / 180;
          this.sjekk('  og nordpila peker samme vei som nord faktisk går',
            Math.sign(-Math.cos(aP)) === Math.sign(qNord.py - q0.py) || Math.abs(qNord.py - q0.py) < 1,
            'pil ' + (-Math.cos(aP)).toFixed(2) + ' mot bilde ' + Math.sign(qNord.py - q0.py));
          Veg3d.pitch = Veg3d.pitchHjem;
        }

        /* PÅ BAKKEN: høyre side av vegen skal ligge til høyre i bildet. */
        App.settTverrStasjon(App.resultat.lengde / 2);
        Veg3d.settModus('bakken');
        await this.vent(350);
        Veg3d.kamT = 0;
        Veg3d.seFramover();
        Veg3d.tegn();
        await this.vent(250);
        const kB = Veg3d._sisteKam, gB = Veg3d._sisteGitter;
        const sB = Veg3d.kamS;
        const zB = Veg3d._gulv(gB, sB + 40, 0);
        const hoyre = App.linje.punktMedAvvik(sB + 40, 8);
        const venstre = App.linje.punktMedAvvik(sB + 40, -8);
        const senter = App.linje.punktVed(sB + 40);
        const qH = kB.punkt(hoyre.x, hoyre.y, zB);
        const qV = kB.punkt(venstre.x, venstre.y, zB);
        const qM = kB.punkt(senter.x, senter.y, zB);
        this.sjekk('det man går mot ligger FORAN kameraet', qM.w > 0, 'dybde ' + qM.w.toFixed(0) + ' m');
        /* MÅLT MOT SENTERLINJA, IKKE MOT SKJERMENS MIDTE.
           I en kurve ligger senterlinja 40 m framme ute til siden – det er
           riktig, blikket følger tangenten – og en prøve som krevde midten
           målte da radien og ikke hendigheten. Forholdet mellom de tre punktene
           er derimot det samme uansett kurve: høyre kant til høyre for
           senterlinja, venstre kant til venstre. Det er nettopp det speilingen
           snudde. */
        this.sjekk('HØYRE side av vegen ligger til HØYRE for senterlinja i bildet',
          qH.px > qM.px + 2, 'høyre px ' + qH.px.toFixed(0) + ' mot senter ' + qM.px.toFixed(0));
        this.sjekk('og venstre side til venstre for den',
          qV.px < qM.px - 2, 'venstre px ' + qV.px.toFixed(0) + ' mot senter ' + qM.px.toFixed(0));
        this.sjekk('  og de to ligger på hver sin side, ikke oppå hverandre',
          qH.px - qV.px > 10, (qH.px - qV.px).toFixed(0) + ' px mellom kantene');
        const bakM = App.linje.punktVed(Math.max(0, sB - 40));
        this.sjekk('og det man har gått forbi ligger bak',
          kB.punkt(bakM.x, bakM.y, Veg3d._gulv(gB, sB - 40, 0)).w < 0);

        Veg3d.settModus('oversikt');
        Veg3d.nullstill();
        await this.vent(250);
      }

      /* 17.21 GÅ ELLER FLY – to måter å være i modellen på.
         Å blande dem var det gamle: man gikk «på bakken», men kunne heve seg
         til fire tusen meter og vandre ut i skogen. Da er verken det ene eller
         det andre til å stole på.
         GÅ er et menneske på anlegget: øyet i 1,7 m, føttene på vegen. Det er
         den som svarer på «hvor høyt rager fyllinga over meg?», og svaret er
         bare verdt noe hvis øyehøyden faktisk er en øyehøyde.
         FLY er kameraet uten bånd, for «hvor bredt blir inngrepet?». */
      {
        const gaaF = (t, dt) => {
          Veg3d._taster = new Set(t); Veg3d._bakkeSteg(dt); Veg3d._taster = new Set();
        };
        App.settTverrStasjon(App.resultat.lengde / 2);
        /* «SOM STANDARD» ER IKKE DET PRØVEN SELV HAR SATT.
           Her sto `Veg3d.settFerd('gaa')` to linjer over `Veg3d.ferd === 'gaa'`.
           Påstanden het «som standard», men den leste sin egen setting: sto det
           `ferd: 'fly'` i ui-3d.js, var den like grønn. Standarden bor på
           prototypen – `ferd: 'gaa'` i Tegner3d – og dit skriver ingen:
           `settFerd` legger feltet på VISNINGEN, ikke på prototypen. Derfor
           leses standarden der den bor, og visningens eget felt slettes før
           modusbyttet, så det er standarden `settModus` faktisk leser. Og så
           måles det den BETYR: en visning som aldri har valgt ferd lander med
           øyet i 1,7 m, ikke i flyhøyden 2,0 m. */
        Veg3d.settFerd('gaa');          // rydder kamZ og henter kamT inn på vegen
        this.sjekk('standarden i visningen er å gå, ikke å fly',
          Tegner3d.ferd === 'gaa', String(Tegner3d.ferd));
        delete Veg3d.ferd;              // vekk med settingen – nå gjelder standarden
        Veg3d.settModus('bakken');
        await this.vent(350);
        this.sjekk('man går som standard – ikke svever', Veg3d.ferd === 'gaa', Veg3d.ferd);
        this.naer('og øyet står i en menneskehøyde', Veg3d.kamH, 1.7, 0.001);
        this.sjekk('  og standarden valgte gåhøyden, ikke flyhøyden 2,0 m',
          Math.abs(Veg3d.kamH - Tegner3d.OYEHOYDE) < 1e-9 && Tegner3d.OYEHOYDE !== 2.0,
          Veg3d.kamH + ' m mot øyehøyde ' + Tegner3d.OYEHOYDE + ' m');

        /* PÅ VEGEN, IKKE VED SIDEN AV DEN. */
        const grG = Veg3d._sidegrense(App.resultat);
        this.sjekk('gågrensa er vegkanten, ikke skråningsfoten',
          grG.hoy > 1 && grG.hoy < 8, '±' + grG.hoy.toFixed(1) + ' m');
        Veg3d.kamT = 0;
        Veg3d.kamYaw += 90;                       // se rett ut fra vegen
        for (let i = 0; i < 25; i++) gaaF(['w', 'shift'], 1);
        /* HVER RETNING MOT SIN EGEN GRENSE.
           Her sto `Math.abs(kamT) <= grG.hoy` for BEGGE retninger. Det holdt så
           lenge vegen var like brei til begge sider, men gågrensa følger nå
           vegkanten per side – en snuplass kan ligge ut til den ene. Med
           høyre-grensa brukt mot venstre retning måler prøven noe annet enn den
           sier, og den ville sluppet gjennom en grense som var 3,25 m for vid
           til venstre. */
        this.sjekk('går man rett ut fra vegen, stopper man ved kanten',
          Veg3d.kamT >= grG.lav - 0.01 && Veg3d.kamT <= grG.hoy + 0.01,
          `t = ${Veg3d.kamT.toFixed(2)} m, grense ${grG.lav.toFixed(2)} … ${grG.hoy.toFixed(2)}`);
        this.sjekk('  og man er fortsatt på vegen',
          Number.isFinite(Veg3d._gulv(Veg3d._sisteGitter, Veg3d.kamS, Veg3d.kamT)));

        /* GRENSA MÅ VITE HVILKEN SIDE SNUPLASSEN LIGGER PÅ.
           Den leste gjennomsnittet av de to halvbreddene, og da ble den
           speilet: målt med en 5,5 m snuplass til høyre lå grensa på ±5,75 der
           vegkanten er −2,50 og +8,00. Man ble sluppet 3,25 m ut på skråningen
           på den smale sida – utenfor hele inngrepet – og stoppet 2,25 m FØR
           snuplassen på den breie, så den var utilgjengelig til fots.
           Å flytte den samme plassen fra høyre til venstre endret ikke grensa
           med en eneste meter. */
        {
          const pr9 = App.resultat && App.resultat.profiler
            && App.resultat.profiler[Math.floor(App.resultat.profiler.length / 2)];
          if (pr9 && pr9.halvbreddeVenstre != null) {
            /* Profilet må ligge på `kamS` – `_sidegrense` finner det med
               `Math.abs(q.s - kamS) < _profilsteg`, og bommer den, faller den
               tilbake på 2,5 m og prøven måler ingenting. */
            const falsk = (v, h) => Veg3d._sidegrense({
              profiler: [Object.assign({}, pr9, { s: Veg3d.kamS,
                halvbredde: (v + h) / 2,
                halvbreddeVenstre: v, halvbreddeHoyre: h })]
            });
            const hoyre = falsk(2.5, 8.0), venstre = falsk(8.0, 2.5);
            this.naer('gågrensa følger høyre vegkant når plassen ligger der',
              hoyre.hoy, 8.5, 0.01);
            this.naer('  og venstre kant står der den skal', hoyre.lav, -3.0, 0.01);
            this.sjekk('  og speilvendt plass gir speilvendt grense',
              Math.abs(venstre.lav + hoyre.hoy) < 0.01
              && Math.abs(venstre.hoy - (-hoyre.lav)) < 0.01,
              `${venstre.lav.toFixed(2)} … ${venstre.hoy.toFixed(2)}`);
          }
        }

        /* Q og E hever ikke når man går – de LETTER. Å heve seg i det stille
           med føttene på bakken ville gjort øyehøyden til en løgn. */
        const hG = Veg3d.kamH;
        gaaF(['e'], 1);
        this.sjekk('E letter i stedet for å heve i det stille', Veg3d.ferd === 'fly');
        /* Selve byttet flytter ikke øyet: man letter FRA der man står. Ville
           det hoppet til en annen høyde i samme trykk, ville man mistet det man
           så på i det øyeblikket man ba om å komme høyere. */
        this.naer('  og man letter fra der man sto', Veg3d.kamH, hG, 0.001);
        gaaF(['e'], 1);
        this.sjekk('  neste trykk hever', Veg3d.kamH > hG * 1.5,
          hG.toFixed(2) + ' → ' + Veg3d.kamH.toFixed(2) + ' m');

        /* FLY: nå er det fotavtrykket som er grensa, og høyden er fri. */
        const grF = Veg3d._sidegrense(App.resultat);
        this.sjekk('flygrensa er videre enn gågrensa', grF.hoy > grG.hoy + 3,
          '±' + grF.hoy.toFixed(1) + ' mot ±' + grG.hoy.toFixed(1) + ' m');
        for (let i = 0; i < 25; i++) gaaF(['w', 'shift'], 1);
        this.sjekk('flyr man, kommer man ut forbi vegkanten',
          Math.abs(Veg3d.kamT) > grG.hoy + 1, 'avvik ' + Veg3d.kamT.toFixed(1) + ' m');
        gaaF(['e'], 2);
        this.sjekk('og man kan heve seg', Veg3d.kamH > 5, Veg3d.kamH.toFixed(1) + ' m');

        /* LANDINGEN MÅ HENTE DEG INN. Fløy man ut over fotlinja og landet, ville
           man stått utenfor en grense som sa at man ikke kunne komme dit. */
        Veg3d.settFerd('gaa');
        this.naer('lander man, står øyet i menneskehøyde igjen', Veg3d.kamH, 1.7, 0.001);
        this.sjekk('  og man er hentet inn på vegen',
          Math.abs(Veg3d.kamT) <= grG.hoy + 0.01, 'avvik ' + Veg3d.kamT.toFixed(2) + ' m');

        /* G er den samme bryteren som velgeren i menyen. */
        Veg3d._bakkeTast({ key: 'g', preventDefault() {}, stopPropagation() {} });
        this.sjekk('G letter', Veg3d.ferd === 'fly');
        const knFly = document.getElementById('v3_fly');
        const knGaa = document.getElementById('v3_bakken');
        this.sjekk('  og «Fly»-knappen viser at man flyr',
          knFly && knFly.getAttribute('aria-pressed') === 'true',
          knFly ? knFly.getAttribute('aria-pressed') : 'finnes ikke');
        this.sjekk('  mens «Gå» slipper seg selv – de tre er ett valg, ikke tre brytere',
          knGaa && knGaa.getAttribute('aria-pressed') === 'false');
        Veg3d._bakkeTast({ key: 'g', preventDefault() {}, stopPropagation() {} });
        this.sjekk('og G lander igjen', Veg3d.ferd === 'gaa');

        Veg3d.settModus('oversikt');
        Veg3d.kamT = 0;
        Veg3d.nullstill();
        await this.vent(250);
      }

      /* 17.10 Kostnad – røykprøve mot en katastrofal regresjon. */
      {
        Veg3d.tegn();
        const t0 = performance.now();
        Veg3d.tegn();
        const tid = performance.now() - t0;
        this.sjekk('vegmodellen tegner raskt nok', tid < 400, tid.toFixed(0) + ' ms');
      }

      /* 17.9 Ingenting som fantes ble dårligere. */
      Veg3d.aktiver(false);
      await this.vent(120);
      this.sjekk('tverrsnittet kommer tilbake',
        !document.getElementById('tverrprofil').classList.contains('skjult'));
      this.sjekk('og vegens 3D-lerret er skjult',
        document.getElementById('veg3d').classList.contains('skjult')
        && document.getElementById('veg3dover').classList.contains('skjult'));
      Tverrprofil.tegn();
      const tp = document.getElementById('tverrprofil');
      this.sjekk('tverrsnittet tegner fortsatt', tp.width > 20 && tp.height > 20,
        tp.width + '×' + tp.height);
      document.querySelector('[data-utvid="tverr"]').click();
      await this.vent(200);
    } catch (e) {
      this.sjekk('vegens 3D-prøve kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      Veg3d.aktiver(false);
      Veg3d.overdriv = 1;
      Veg3d.kontekst = 30;
      Veg3d.vindu = 0;
      Veg3d.fyldig = false; Veg3d.glemFarger();
      Veg3d.visFoer = false;
      Veg3d.fokus = null;
      Veg3d.panX = 0; Veg3d.panY = 0;
      Veg3d._gitterFor = null;
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
      App._terrengnokkel = null;
    }
  },

  /* ---------------- skjermkortet og prosessoren gir samme bilde ---------------- */
  async gpuSammeBilde() {
    if (typeof Gl3d === 'undefined' || !Gl3d.klar()) {
      this.hoppOver('samme bilde på begge tegnerne', 'WebGL2 finnes ikke'); return;
    }
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const foerGpu = Tegner3d.brukGpu;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_gpu';
      await App.settModus('veg');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320, dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.ip = [{ lat: lat0, lon: lon0, r: 0 },
        { lat: lat0 + dLat(120), lon: lon0 + dLon(90), r: 60 },
        { lat: lat0 + dLat(260), lon: lon0 + dLon(40), r: 0 }];
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 100 + (y - s0.y) * 0.06 - (x - s0.x) * 0.09; };
      App._terrengnokkel = null;
      await App.oppdater();
      App.settTverrStasjon(App.resultat.lengde / 2);
      Veg3d.aktiver(true);
      Veg3d.nullstill();
      await this.vent(200);

      /* Cellene under hver piksel, fra begge. Kravet er 97 % av pikslene der
         minst én av dem fant noe: kantene mellom to flater kan falle på hver
         sin side av en piksel, men et kamera eller en projeksjon som er
         forskjøvet, gir langt under det. */
      const sammenlign = (navn) => {
        Tegner3d.brukGpu = false; Veg3d.tegn();
        const a = Int32Array.from(Veg3d._id);
        Tegner3d.brukGpu = null; Veg3d.tegn();
        const b = Veg3d._id;
        let begge = 0, like = 0;
        for (let i = 0; i < a.length; i++) {
          if (a[i] < 0 && b[i] < 0) continue;
          begge++;
          if (a[i] === b[i]) like++;
        }
        this.sjekk(navn + ': skjermkortet tegnet bildet', !!Veg3d._gpuRamme);
        this.sjekk(navn + ': samme celle under ' + Math.round(100 * like / Math.max(1, begge)) + ' % av pikslene',
          begge > 1000 && like / begge >= 0.97, like + ' av ' + begge);
      };
      sammenlign('vegen ovenfra');
      Veg3d.fyldig = true; Veg3d.glemFarger();
      sammenlign('vegen ovenfra, fyldig');
      Veg3d.fyldig = false; Veg3d.glemFarger();
      Veg3d.settVisning('etter');
      sammenlign('vegen ovenfra, «etter»');
      Veg3d.settVisning('vanlig');
      /* Himmel og dis bare når man står i modellen – se Gl3d._HIMMEL_FS. */
      Tegner3d.brukGpu = null; Veg3d.tegn();
      this.sjekk('ovenfra er det ingen himmel og ingen dis',
        !!Veg3d._gpuRamme && Veg3d._gpuRamme.himmel === false && !Veg3d._gpuRamme.take);
      Veg3d.settModus('bakken');
      await this.vent(100);
      Tegner3d.brukGpu = null; Veg3d.tegn();
      this.sjekk('på bakken er det det', !!Veg3d._gpuRamme && Veg3d._gpuRamme.himmel === true
        && Veg3d._gpuRamme.take > 0);

      /* BRYTERNE FOR GRAFIKKEN: knappen i «Vis ▾» slår av, bildet følger. */
      const brytere = [['himmel', 'Himmel'], ['skygger', 'Skygger'], ['ekte', 'Ekte flater'], ['traer', 'Trær']];
      const klikk = (prefiks, felt) => {
        const e = document.getElementById(prefiks + felt);
        if (e) e.click();
        return e;
      };
      for (const [felt, navn] of brytere) {
        const e = klikk('v3_', felt);
        this.sjekk('knappen «' + navn + '» finnes og slår det av', !!e && Veg3d.lag[felt] === false
          && !e.classList.contains('aktiv'), e ? String(Veg3d.lag[felt]) : 'mangler');
      }
      Tegner3d.brukGpu = null; Veg3d.tegn();
      this.sjekk('uten «Himmel» er det verken himmel eller dis på bakken',
        !!Veg3d._gpuRamme && Veg3d._gpuRamme.himmel === false && !Veg3d._gpuRamme.take);
      this.sjekk('uten «Skygger» er det ingen skygger', !!Veg3d._gpuRamme && Veg3d._gpuRamme.skygger === false);
      Veg3d.settVisning('etter'); Veg3d.tegn();
      this.sjekk('uten «Ekte flater» er «Etter» grått som før', !!Veg3d._gpuRamme && Veg3d._gpuRamme.virkelig === false);
      Veg3d.settVisning('vanlig');
      for (const [felt] of brytere) klikk('v3_', felt);
      this.sjekk('og et nytt trykk slår alt på igjen', brytere.every(([felt]) => Veg3d.lag[felt] === true));
      for (const [felt, navn] of brytere) {
        const e = klikk('t3_', felt);
        this.sjekk('tomta har også «' + navn + '»', !!e && Tomt3d.lag[felt] === false);
        klikk('t3_', felt);
      }
      sammenlign('vegen fra bakken');

      /* Avlesningen midt i bildet svarer det samme på begge. */
      const o = document.getElementById('veg3dover');
      const p = { x: o.clientWidth / 2, y: o.clientHeight * 0.7 };
      Tegner3d.brukGpu = false; Veg3d.tegn();
      const ka = Veg3d._slaOpp(p, o);
      Tegner3d.brukGpu = null; Veg3d.tegn();
      const kb = Veg3d._slaOpp(p, o);
      this.sjekk('avlesningen under markøren er den samme cella', ka && kb && ka.k === kb.k,
        (ka && ka.k) + ' / ' + (kb && kb.k));
      /* DYBDEN STREKENE GJEMMER SEG BAK.
         Ikke mot prosessoren: den blander w rett over skjermen, og over en
         fem meter lang celle like ved øyet gir det 4,5 m helt nederst i
         bildet – der bakken er nærmest. Skjermkortet blander perspektivriktig.
         Kravet er derfor det fysiske: dybden ligger mellom hjørnene til cella
         under pikselen, og den minker nedover skjermen. */
      Tegner3d.brukGpu = null; Veg3d.tegn();
      const db = Veg3d._dybdeOppslag();
      const gB = Veg3d._sisteGitter, kamB = Veg3d._sisteKam, HB = Veg3d._flateHoyde(gB);
      const rbB = Veg3d._sisteRb, rhB = Veg3d._sisteRh;
      let innenfor = 0, prover = 0, forrigeW = Infinity, minker = true;
      for (const f of [0.6, 0.7, 0.8, 0.9]) {
        const ix = rbB >> 1, iy = (rhB * f) | 0;
        const k = Veg3d._id[iy * rbB + ix];
        const w = db && db(ix, iy);
        if (!(k >= 0) || !Number.isFinite(w)) continue;
        prover++;
        const ws = [k, k + 1, k + gB.nb, k + gB.nb + 1]
          .map(j => kamB.punkt(gB.wx[j], gB.wy[j], HB[j]).w);
        if (w >= Math.min(...ws) * 0.9 - 0.3 && w <= Math.max(...ws) * 1.1 + 0.3) innenfor++;
        if (!(w < forrigeW)) minker = false;
        forrigeW = w;
      }
      this.sjekk('dybden på bakken ligger mellom hjørnene i cella under', prover >= 3 && innenfor === prover,
        innenfor + ' av ' + prover);
      this.sjekk('og minker nedover skjermen', prover >= 3 && minker);
      Veg3d.settModus('oversikt');
      Veg3d.aktiver(false);
    } finally {
      Tegner3d.brukGpu = foerGpu;
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      App.P = JSON.parse(foer);
      App._terrengnokkel = null;
      await App.oppdater();
    }
  },

  /* ---------------- glatt: ingen ombygging, ingen nedskalering ---------------- */
  async gpuGlatt() {
    if (typeof Gl3d === 'undefined' || !Gl3d.klar()) {
      this.hoppOver('glatt på skjermkortet', 'WebGL2 finnes ikke'); return;
    }
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    // prøven gjelder skjermkortet, også når runden ellers kjører på prosessoren
    const foerGpu = Tegner3d.brukGpu;
    Tegner3d.brukGpu = null;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_glatt';
      await App.settModus('veg');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320, dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.ip = [{ lat: lat0, lon: lon0, r: 0 },
        { lat: lat0 + dLat(400), lon: lon0 + dLon(300), r: 120 },
        { lat: lat0 + dLat(900), lon: lon0 + dLon(150), r: 0 }];
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 100 + 4 * Math.sin((x - s0.x) / 37) + (y - s0.y) * 0.05; };
      App._terrengnokkel = null;
      await App.oppdater();
      App.settTverrStasjon(App.resultat.lengde / 2);
      Veg3d.aktiver(true);
      Veg3d.nullstill();
      await this.vent(300);
      const c = Veg3d.lerret, o = document.getElementById('veg3dover');
      const rr = () => o.getBoundingClientRect();
      const mus = (type, x, y, opt) => o.dispatchEvent(new MouseEvent(type, Object.assign(
        { bubbles: true, cancelable: true, clientX: rr().left + x, clientY: rr().top + y, button: 0 }, opt || {})));
      const fullB = Math.round(c.clientWidth * Math.min(2, window.devicePixelRatio || 1));

      /* DRA, ZOOM, DREI: ingenting bygges, og bildet krymper aldri. */
      const bygd0 = Gl3d.bygget;
      const tider = [];
      let minsteB = Infinity;
      mus('mousedown', 200, 150);
      for (let i = 0; i < 60; i++) {
        mus('mousemove', 200 + i * 3, 150 + (i % 10));
        Veg3d.tegn();                         // ett bilde per hendelse, målt
        tider.push(Veg3d._sisteTegnetid);
        minsteB = Math.min(minsteB, c.width);
      }
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      for (let i = 0; i < 10; i++) {
        o.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: i < 5 ? -100 : 100,
          clientX: rr().left + 300, clientY: rr().top + 150 }));
        await this.vent(20);
      }
      await this.vent(100);
      this.sjekk('ingen mesh bygges mens man drar, zoomer og dreier', Gl3d.bygget === bygd0,
        (Gl3d.bygget - bygd0) + ' bygg');
      this.sjekk('og lerretet står i full oppløsning hele tiden', minsteB === fullB, minsteB + ' mot ' + fullB);
      tider.sort((a, b) => a - b);
      const median = tider[tider.length >> 1];
      this.sjekk('median bildetid under dragning ≤ 16 ms (' + median.toFixed(1) + ' ms)', median <= 16);

      /* GÅ: samme krav. */
      Veg3d.settModus('bakken');
      await this.vent(100);
      const bygd1 = Gl3d.bygget;
      const gtider = [];
      /* Som `_bakkeLop`: `_farer` står på mens man går, og hvert bilde er sin
         egen oppgave. I en tett løkke rekker skjermkortet aldri å si fra at
         dybden er lest ut, og hvert bilde ville ventet på den. */
      Veg3d._farer = true;
      for (let i = 0; i < 60; i++) {
        Veg3d._taster.add('w');
        Veg3d._bakkeSteg(1 / 60);
        Veg3d.tegn();
        gtider.push(Veg3d._sisteTegnetid);
        await this.vent(16);
      }
      Veg3d._farer = false;
      Veg3d._taster.clear();
      gtider.sort((a, b) => a - b);
      const gmedian = gtider[gtider.length >> 1];
      this.sjekk('ingen mesh bygges mens man går', Gl3d.bygget === bygd1, (Gl3d.bygget - bygd1) + ' bygg');
      this.sjekk('median bildetid når man går ≤ 16 ms (' + gmedian.toFixed(1) + ' ms)', gmedian <= 16);
      Veg3d.settModus('oversikt');

      /* FØRSTE BILDE: fra av til tegnet, med tomt meshlager. */
      Veg3d.aktiver(false);
      Gl3d._glemAlt(true);
      const t0 = performance.now();
      Veg3d.aktiver(true);
      Veg3d.tegn();
      const forste = performance.now() - t0;
      this.sjekk('første bilde etter at 3D slås på ≤ 300 ms (' + forste.toFixed(0) + ' ms)', forste <= 300);

      /* INGEN HOPP: har man flyttet kameraet selv, rammes det ikke inn på nytt
         når settet av anlegg endrer seg. */
      Veg3d.nullstill();
      await this.vent(100);
      mus('mousedown', 200, 150, { button: 2 }); mus('mousemove', 260, 170, { button: 2 });
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await this.vent(100);
      /* Settet endres ved å legge til et rør – det tegnes ikke her, men det
         endrer nøkkelen i `_bakgrunnsgitre`, og det er den som rammet inn.
         Prøven teller innrammingene, og kontrollen viser at den ville telt
         én uten flagget. */
      this.sjekk('kameraet er merket som flyttet etter en dragning', Veg3d._kameraRort === true);
      let rammet = 0;
      Veg3d._tilpassSkala = function (...a) { rammet++; return Tegner3d._tilpassSkala.apply(this, a); };
      try {
        Veg3d.lag.andre = true;
        Veg3d.tegn();
        rammet = 0;
        App.P.anlegg.push({ id: '__glatt_ror1', type: 'ror', navn: 'prøverør' });
        Veg3d.tegn();
        this.sjekk('flyttet man kameraet selv, rammes det ikke inn når anleggene endrer seg',
          rammet === 0, rammet + ' innramminger');
        Veg3d._kameraRort = false;
        rammet = 0;
        App.P.anlegg.push({ id: '__glatt_ror2', type: 'ror', navn: 'prøverør 2' });
        Veg3d.tegn();
        this.sjekk('  (uten flagget rammes det inn, så prøven måler noe)', rammet > 0, rammet + ' innramminger');
      } finally {
        delete Veg3d._tilpassSkala;
        App.P.anlegg = App.P.anlegg.filter(a => !/^__glatt_ror/.test(a.id));
        Veg3d.lag.andre = false;
      }
      Veg3d.aktiver(false);
    } finally {
      Tegner3d.brukGpu = foerGpu;
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      App.P = JSON.parse(foer);
      App._terrengnokkel = null;
      await App.oppdater();
    }
  },

  /* ---------------- reserve og rapportbilder ---------------- */
  async gpuReserve() {
    if (typeof Gl3d === 'undefined' || !Gl3d.klar()) {
      this.hoppOver('reserven når skjermkortet forsvinner', 'WebGL2 finnes ikke'); return;
    }
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    // prøven gjelder skjermkortet, også når runden ellers kjører på prosessoren
    const foerGpu = Tegner3d.brukGpu;
    Tegner3d.brukGpu = null;
    try {
      App.P = App.nyttProsjekt();
      App.P.navn = '__test_reserve';
      await App.settModus('veg');
      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320, dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      App.P.ip = [{ lat: lat0, lon: lon0, r: 0 },
        { lat: lat0 + dLat(120), lon: lon0 + dLon(90), r: 60 },
        { lat: lat0 + dLat(260), lon: lon0 + dLon(40), r: 0 }];
      const s0 = Geo.tilUtm(lat0, lon0, App.sone);
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 100 + (y - s0.y) * 0.06 - (x - s0.x) * 0.09; };
      App._terrengnokkel = null;
      await App.oppdater();

      /* RAPPORTBILDENE: fra skjermkortet, og bare ett WebGL-lerret til sammen. */
      const lerreter0 = Gl3d.lerreter;
      const bilder = [];
      for (let i = 0; i < 3; i++) bilder.push(Rapport.lagTegninger(App.resultat));
      const url = bilder[0] && bilder[0].modell;
      this.sjekk('tre rapporter laget uten et eneste nytt WebGL-lerret', Gl3d.lerreter === lerreter0,
        (Gl3d.lerreter - lerreter0) + ' nye');
      this.sjekk('og rapporten har en 3D-tegning', typeof url === 'string' && /^data:image\/png/.test(url));
      /* ... og den kom fra skjermkortet, med noe i: tegnet på et lerret og
         målt. Over 1,5 % av pikslene skal skille seg fra bakgrunnen, samme
         krav som rapportprøven stiller. */
      if (typeof url === 'string') {
        const bilde = new Image();
        await new Promise(r => { bilde.onload = r; bilde.onerror = r; bilde.src = url; });
        const l = document.createElement('canvas'); l.width = bilde.width; l.height = bilde.height;
        const k = l.getContext('2d'); k.drawImage(bilde, 0, 0);
        const d = k.getImageData(0, 0, l.width, l.height).data;
        let malt = 0, tot = 0;
        for (let i = 0; i < d.length; i += 4 * 9) {
          tot++;
          if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 12) malt++;
        }
        this.sjekk('og 3D-tegningen i rapporten har innhold', malt / tot > 0.015,
          (100 * malt / tot).toFixed(1) + ' %');
      }

      /* MISTET KONTEKST: prosessoren tar over, uten et kast. */
      Veg3d.aktiver(true);
      Veg3d.nullstill();
      await this.vent(150);
      const ext = Gl3d.gl.getExtension('WEBGL_lose_context');
      if (!ext) { this.hoppOver('mistet kontekst', 'WEBGL_lose_context finnes ikke'); return; }
      ext.loseContext();
      await this.vent(100);
      this.sjekk('skjermkortet er meldt borte', Gl3d.tapt === true);
      let kast = null;
      try { Veg3d.tegn(); } catch (e) { kast = e.message; }
      this.sjekk('og bildet tegnes av prosessoren uten feil', !kast && !Veg3d._gpuRamme, kast || '');
      const kk = Veg3d.lerret.getContext('2d');
      const b = kk.getImageData(0, 0, Veg3d.lerret.width, Veg3d.lerret.height).data;
      let malt = 0;
      for (let i = 0; i < b.length; i += 4 * 7) if (b[i] !== b[0] || b[i + 1] !== b[1] || b[i + 2] !== b[2]) malt++;
      this.sjekk('og bildet har noe i seg', malt > 200, malt + ' piksler');
      ext.restoreContext();
      await this.vent(300);
      this.sjekk('skjermkortet er tilbake', Gl3d.tapt === false && Gl3d.klar());
      Veg3d.tegn();
      this.sjekk('og tegner igjen', !!Veg3d._gpuRamme);
      Veg3d.aktiver(false);
    } finally {
      Tegner3d.brukGpu = foerGpu;
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      App.P = JSON.parse(foer);
      App._terrengnokkel = null;
      await App.oppdater();
    }
  },

  /* ---------------- lys og luft ---------------- */
  async gpuLysOgLuft() {
    if (typeof Gl3d === 'undefined' || !Gl3d.klar()) { this.hoppOver('lys og luft', 'WebGL2 finnes ikke'); return; }
    const rodt = (255 << 24) | (40 << 16) | (40 << 8) | 220;
    const lagGitter = (nb, nh, steg, z) => {
      const n = nb * nh, g = { nb, nh, wx: new Float64Array(n), wy: new Float64Array(n),
        finnes: new Uint8Array(n).fill(1), midtX: 500000, midtY: 6600000, maksAvvik: 1 };
      const h = new Float32Array(n);
      for (let j = 0; j < nh; j++) for (let i = 0; i < nb; i++) {
        const k = j * nb + i;
        g.wx[k] = 500000 + (i - (nb - 1) / 2) * steg; g.wy[k] = 6600000 + (j - (nh - 1) / 2) * steg;
        h[k] = z(i, j);
      }
      return { g, lag: { hoyde: h, farge: () => rodt } };
    };
    const px = (R, x, y) => {
      Gl3d.tegn(R);
      const l = document.createElement('canvas'); l.width = R.rb; l.height = R.rh;
      const k = l.getContext('2d'); k.drawImage(Gl3d.lerret, 0, 0);
      return k.getImageData(x, y, 1, 1).data;
    };

    /* SKYGGE: en søyle på 30 m midt på en flate. Sola står i nordvest, så
       skyggen faller mot sørøst. Kamera rett ned: x mot høyre, nord opp. */
    const { g, lag } = lagGitter(41, 41, 1, (i, j) => (Math.abs(i - 20) <= 1 && Math.abs(j - 20) <= 1) ? 130 : 100);
    Gl3d.nyttBilde(g);
    const m = Gl3d.mesh(g, lag, 1, 'lys-søyle');
    const rb = 400, rh = 400;
    const R = { rb, rh, bak: [0, 0, 0], horisont: null, fjern: 50000, himmel: false, take: 0,
      kam: { ox: g.midtX, oy: g.midtY, oz: 100, ov: 1, ca: 1, sa: 0, cp: 0, sp: 1,
        D: 100, F: 800, cx: rb / 2, cy: rh / 2, naer: 1, oye: null },
      liste: [{ m, modus: 'opak', blanding: 0, id: true }] };
    const ved = (x, y) => [rb / 2 + 8 * x, rh / 2 - 8 * y];
    const sum = p => p[0] + p[1] + p[2];
    const skygge = px(R, ...ved(8, -8)), sol = px(R, ...ved(-8, 8)), side = px(R, ...ved(8, 8));
    this.sjekk('bakken bak søyla ligger i skygge', sum(skygge) < sum(sol) * 0.8,
      sum(skygge) + ' mot ' + sum(sol));
    this.sjekk('  og bakken ved siden av gjør det ikke', Math.abs(sum(side) - sum(sol)) <= 6,
      sum(side) + ' mot ' + sum(sol));
    this.sjekk('  og skyggen er aldri mørkere enn 0,55 av fargen', skygge[0] >= Math.floor(220 * 0.55) - 2,
      String(skygge[0]));
    R.skygger = false;
    const uten = px(R, ...ved(8, -8));
    this.sjekk('  (uten skygger er den like lys som solsiden, så prøven måler noe)',
      Math.abs(sum(uten) - sum(sol)) <= 6, sum(uten) + ' mot ' + sum(sol));

    /* HIMMEL OG DIS: en flate på 2 km mot nord, øyet 1,7 m over den. */
    const s2 = lagGitter(41, 201, 10, () => 100);
    Gl3d.nyttBilde(s2.g);
    const m2 = Gl3d.mesh(s2.g, s2.lag, 1, 'lys-slette');
    const E = { x: s2.g.midtX, y: s2.g.midtY - 990, z: 101.7 };
    const p = 5 * Math.PI / 180;             // ser fem grader ned
    /* Disen tar på 100 m her: tre piksler under horisonten er bare ~200 m
       unna med øyet 1,7 m over flaten, og prøven skal se at den virker. */
    const R2 = { rb, rh, bak: [0, 0, 0], horisont: null, fjern: 50000, himmel: true, take: 100,
      kam: { ox: E.x, oy: E.y, oz: E.z, ov: 1, ca: 1, sa: 0, cp: Math.cos(p), sp: Math.sin(p),
        D: 0, F: (rh / 2) / Math.tan(30 * Math.PI / 180), cx: rb / 2, cy: rh / 2, naer: 0.35, oye: E },
      liste: [{ m: m2, modus: 'opak', blanding: 0, id: true }] };
    const topp = px(R2, rb / 2, 3);
    this.sjekk('himmelen øverst er blå', topp[2] > topp[0] + 20, [...topp].join(','));
    const horisontY = Math.round(rh / 2 - R2.kam.F * Math.tan(p));
    const nedeHimmel = px(R2, rb / 2, Math.max(4, horisontY - 6));
    this.sjekk('  og lysere ved horisonten enn oppe', sum(nedeHimmel) > sum(topp), sum(nedeHimmel) + ' mot ' + sum(topp));
    const HOR = [204, 219, 235];
    const avst = q => Math.hypot(q[0] - HOR[0], q[1] - HOR[1], q[2] - HOR[2]);
    const naer = px(R2, rb / 2, rh - 3), fjern = px(R2, rb / 2, horisontY + 3);
    this.sjekk('fjernt terreng er nærmere disen enn nært', avst(fjern) < avst(naer) * 0.5,
      Math.round(avst(fjern)) + ' mot ' + Math.round(avst(naer)));
    R2.take = 0; R2.himmel = false;
    const fjernUten = px(R2, rb / 2, horisontY + 3);
    this.sjekk('  (uten dis er det ikke det)', avst(fjernUten) > avst(fjern) * 2,
      Math.round(avst(fjernUten)) + ' mot ' + Math.round(avst(fjern)));

    /* SKYGGEKARTET BYGGES IKKE PÅ NYTT NÅR BARE KAMERAET FLYTTER SEG. */
    R.skygger = true;
    px(R, 0, 0);
    const foer = Gl3d.skyggekartBygd;
    for (let i = 0; i < 5; i++) { R.kam.ca = Math.cos(i / 5); R.kam.sa = Math.sin(i / 5); Gl3d.tegn(R); }
    this.sjekk('skyggekartet står når bare kameraet endres', Gl3d.skyggekartBygd === foer,
      (Gl3d.skyggekartBygd - foer) + ' bygg');
  },

  /* ---------------- materialer og trær ---------------- */
  async gpuMaterialer() {
    if (typeof Gl3d === 'undefined' || !Gl3d.klar()) { this.hoppOver('materialer og trær', 'WebGL2 finnes ikke'); return; }
    const foerGpu = Tegner3d.brukGpu;
    const foerKart = Tegner3d._arealkart, foerNokkel = Tegner3d._arealnokkel;
    Tegner3d.brukGpu = null;
    try {
      const lagGitter = (nb, nh) => {
        const n = nb * nh, g = { nb, nh, wx: new Float64Array(n), wy: new Float64Array(n),
          finnes: new Uint8Array(n).fill(1), midtX: 500000, midtY: 6600000, maksAvvik: 1 };
        g.z = new Float32Array(n).fill(100);
        g.zT = g.z;
        for (let j = 0; j < nh; j++) for (let i = 0; i < nb; i++) {
          const k = j * nb + i;
          g.wx[k] = 500000 + i - (nb - 1) / 2; g.wy[k] = 6600000 + j - (nh - 1) / 2;
        }
        return g;
      };
      const rb = 300, rh = 300, D = 100, F = 500;          // 5 px per meter på bakken
      const kam = g => ({ ox: g.midtX, oy: g.midtY, oz: 100, ov: 1, ca: 1, sa: 0, cp: 0, sp: 1,
        D, F, cx: rb / 2, cy: rh / 2, naer: 1, oye: null });
      const px = (R, x, y) => {
        Gl3d.tegn(R);
        const l = document.createElement('canvas'); l.width = R.rb; l.height = R.rh;
        const k = l.getContext('2d'); k.drawImage(Gl3d.lerret, 0, 0);
        return k.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      };
      const ramme = (g, liste, virkelig) => ({ rb, rh, bak: [0, 0, 0], horisont: null, fjern: 50000,
        himmel: false, take: 0, virkelig, skygger: false, kam: kam(g), liste });
      const opak = m => ({ m, modus: 'opak', blanding: 0, id: true });
      const sum = p => p[0] + p[1] + p[2];

      /* MATERIALENE: tre soner langs x – gress, grus og vann. */
      const g = lagGitter(61, 61);
      const graa = (255 << 24) | (150 << 16) | (150 << 8) | 150;
      const sone = k => { const i = k % 61; return i < 20 ? 1 : i < 40 ? 6 : 4; };
      Gl3d.nyttBilde(g);
      const mS = Gl3d.mesh(g, { hoyde: g.z, farge: () => graa, materiale: sone }, 1, 'prove-soner');
      const R = ramme(g, [opak(mS)], true);
      const gress = px(R, rb / 2 - 100, rh / 2), grus = px(R, rb / 2, rh / 2), vann = px(R, rb / 2 + 100, rh / 2);
      this.sjekk('«virkelig»: vann er blått', vann[2] > vann[0] + 20, [...vann].join(','));
      this.sjekk('  gress er grønt', gress[1] > gress[0] + 12 && gress[1] > gress[2] + 25, [...gress].join(','));
      this.sjekk('  grus er lysere enn gress og ikke grønt', sum(grus) > sum(gress) + 40 && grus[1] - grus[0] < 15,
        [...grus].join(','));
      R.virkelig = false;
      const vanlig = px(R, rb / 2 - 100, rh / 2);
      this.sjekk('i massebildet beholder flaten sin egen farge (grå er grå)',
        Math.abs(vanlig[0] - vanlig[1]) < 10 && Math.abs(vanlig[1] - vanlig[2]) < 10, [...vanlig].join(','));

      /* MASSEN BEHOLDER KULØREN, også i «virkelig». */
      const rodt = (255 << 24) | (40 << 16) | (40 << 8) | 210;
      const mM = Gl3d.mesh(g, { hoyde: g.z, farge: () => rodt, materiale: () => 20 }, 1, 'prove-masse');
      const mI = Gl3d.mesh(g, { hoyde: g.z, farge: () => rodt }, 1, 'prove-ingen');
      const masse = px(ramme(g, [opak(mM)], true), rb / 2, rh / 2);
      const ingen = px(ramme(g, [opak(mI)], true), rb / 2, rh / 2);
      this.sjekk('massen er fortsatt rød', masse[0] > masse[1] + 60 && masse[0] > masse[2] + 60, [...masse].join(','));
      this.sjekk('  og nesten som uten materiale (bare lysstyrken varierer)',
        Math.hypot(masse[0] - ingen[0], masse[1] - ingen[1], masse[2] - ingen[2]) < 40,
        [...masse].join(',') + ' mot ' + [...ingen].join(','));

      /* TRÆRNE: bare skog, en gravflate på 20 × 20 m midt i. */
      Tegner3d._arealkart = { kodeVed: () => 30, koder: new Set([30]) };
      Tegner3d._arealnokkel = 'prove-skog';
      const g2 = lagGitter(81, 81);
      g2.harGrav = new Uint8Array(81 * 81);
      for (let j = 30; j <= 50; j++) for (let i = 30; i <= 50; i++) g2.harGrav[j * 81 + i] = 1;
      const v = Object.create(Tegner3d);
      v.lag = { arealdekke: true }; v.visning = 'vanlig';
      const t = v._traer(g2);
      const n = t ? t.data.length / 8 : 0;
      let inne = 0;
      for (let i = 0; i < n; i++) {
        const dx = t.data[i * 8] - g2.midtX, dy = t.data[i * 8 + 1] - g2.midtY;
        if (Math.abs(dx) < 12.5 && Math.abs(dy) < 12.5) inne++;
      }
      this.sjekk('skogen får trær (ett per ca. 30 m²)', n > 120 && n < 260, n + ' trær');
      this.sjekk('  men ingen på gravflata eller nærmere enn 3 m', inne === 0, inne + ' for nær');
      v.visning = 'foer'; v._traerFor = null;
      const tf = v._traer(g2);
      let inneFoer = 0;
      for (let i = 0; tf && i < tf.data.length / 8; i++) {
        if (Math.abs(tf.data[i * 8] - g2.midtX) < 9 && Math.abs(tf.data[i * 8 + 1] - g2.midtY) < 9) inneFoer++;
      }
      this.sjekk('  i «Før» står skogen også der det skal graves', inneFoer > 3, inneFoer + ' trær');
      v.lag.arealdekke = false; v._traerFor = null;
      this.sjekk('  og uten arealdekket er det ingen trær', !v._traer(g2));
      v.lag.arealdekke = true; v.lag.traer = false; v._traerFor = null;
      this.sjekk('  og med «Trær» slått av er det heller ingen', !v._traer(g2));
      v.lag.traer = true; v._traerFor = null;

      /* ASFALT: mørk og nøytral, og vegbanen får den i «Etter» når malen sier det. */
      const gA = lagGitter(5, 5);
      gA.harVeg = new Uint8Array(25).fill(1);
      const vA = Object.create(Tegner3d);
      vA.lag = {}; vA.visning = 'etter';
      gA.dekke = 'asfalt';
      this.sjekk('vegbanen er asfalt i «Etter» når malen sier asfalt', vA._flateMateriale(gA)(12) === 5);
      gA.dekke = 'grus';
      this.sjekk('  og grus når den sier grus', vA._flateMateriale(gA)(12) === 6);
      Gl3d.nyttBilde(g);
      const mA = Gl3d.mesh(g, { hoyde: g.z, farge: () => graa, materiale: () => 5 }, 1, 'prove-asfalt');
      const asf = px(ramme(g, [opak(mA)], true), rb / 2, rh / 2);
      this.sjekk('asfalt er mørk og nøytral', sum(asf) < sum(grus) * 0.6
        && Math.max(asf[0], asf[1], asf[2]) - Math.min(asf[0], asf[1], asf[2]) < 14, [...asf].join(','));

      /* TEGNET: én gang per nøkkel, og grønt der treet står. */
      Gl3d.nyttBilde(g2);
      const b0 = Gl3d.bygget;
      const tm = Gl3d.traer(t.nokkel, t.data), tm2 = Gl3d.traer(t.nokkel, t.data);
      this.sjekk('trærne bygges én gang per nøkkel', !!tm && tm === tm2 && Gl3d.bygget === b0 + 1,
        (Gl3d.bygget - b0) + ' bygg');
      const mB = Gl3d.mesh(g2, { hoyde: g2.z, farge: () => graa }, 1, 'prove-skogbunn');
      const Rt = ramme(g2, [opak(mB), { m: tm, modus: 'opak', blanding: 0, id: false, traer: true }], false);
      // et tre som står i bildet (±30 m), ikke bare det første i lista
      let ti = 0;
      for (let i = 0; i < n; i++) {
        const dx = Math.abs(t.data[i * 8] - g2.midtX), dy = Math.abs(t.data[i * 8 + 1] - g2.midtY);
        if (Math.max(dx, dy) > 14 && Math.max(dx, dy) < 24) { ti = i; break; }
      }
      const x0 = t.data[ti * 8], y0 = t.data[ti * 8 + 1], h0 = t.data[ti * 8 + 3];
      const w = D - 0.6 * h0;
      const tre = px(Rt, rb / 2 + F * (x0 - g2.midtX) / w, rh / 2 - F * (y0 - g2.midtY) / w);
      this.sjekk('et tre sett ovenfra er grønt', tre[1] > tre[0] + 8 && tre[1] > tre[2] + 8, [...tre].join(','));
      /* Id-passet ser ikke trærne: avlesningen svarer om bakken. */
      const id = Gl3d.lesId(Rt);
      const kIdx = Math.round(rh / 2 - F * (y0 - g2.midtY) / D) * rb + Math.round(rb / 2 + F * (x0 - g2.midtX) / D);
      this.sjekk('avlesningen under et tre svarer om bakken', id && id[kIdx] >= 0, id && String(id[kIdx]));
    } finally {
      Tegner3d.brukGpu = foerGpu;
      Tegner3d._arealkart = foerKart; Tegner3d._arealnokkel = foerNokkel;
    }
  },

  /* ---------------- 19. lovlighet i planet ---------------- */
  /**
   * «Gjør lovlig» ga opp etter 13 ms på en linje det ikke var noe galt med.
   *
   * Årsaken var en feilklassifisering: advarselen «radien er for stor for
   * strekket – kurven er kortet inn» ble talt som et lovbrudd. Normaler for
   * landbruksveier setter en NEDRE grense for radius; ingen kilde krever at den
   * bygde radien er lik den tegnede, og alt programmet regner på – bredde-
   * utvidelse, maks stigning, masser – bruker allerede den bygde. Knappen jaktet
   * altså på fantomer, med det ene verktøyet den hadde: å fjerne et knekkpunkt.
   * I en sikksakk flytter det linjen 30 m, avviksgrensen kastet hvert forsøk,
   * og meldingen ble «fant ingen lovlig linje innenfor 8 m».
   */
  async lovlighet() {
    const foer = JSON.stringify(App.P);
    const gz = Terreng.prototype.z, gd = Terreng.prototype.dekning, gl = Terreng.prototype.lastOmraade;
    const gammelBekreft = App.bekreft;
    try {
      Terreng.prototype.lastOmraade = async function () { };
      Terreng.prototype.dekning = () => 1;
      Terreng.prototype.z = function (x, y) { return 100; };
      App.bekreft = async () => true;

      const lat0 = 58.2958, lon0 = 7.2098;
      const dLat = m => m / 111320;
      const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
      const lag = async (pkt, r, minR) => {
        App.P = App.nyttProsjekt();
        App.P.navn = '__test_lovlig';
        App.klargjorProsjekt(App.P);
        await App.settModus('veg');
        App.P.ip = pkt.map(([x, y]) => ({ lat: lat0 + dLat(y), lon: lon0 + dLon(x), r }));
        App.P.mal.minRadius = minR;
        App._terrengnokkel = null;
        App.byggLinje();
        await App.oppdater();
      };
      const ulovlige = () => App.ulovligeIPlanet(App.linje, App.P.mal.minRadius || 0);

      /* 19.1 EN INNKORTET KURVE ER IKKE ET LOVBRUDD.
         Sikksakk der hver eneste kurve blir kortet inn, men alle ligger godt
         over minstekravet. Dette er tilfellet knappen ga opp på. */
      const sikksakk = [];
      for (let i = 0; i < 10; i++) sikksakk.push([i * 25, (i % 2) * 12]);
      await lag(sikksakk, 30, 20);
      const minste = Math.min(...App.linje.kurver.map(k => k.r));
      this.sjekk('prøven har kurver som er kortet inn', App.innkortede(App.linje) >= 5,
        App.innkortede(App.linje) + ' innkortede');
      this.sjekk('og alle ligger over minstekravet', minste >= 20 - 1e-6, minste.toFixed(2) + ' m');
      this.sjekk('en innkortet kurve teller ikke som brudd i planet', ulovlige() === 0,
        ulovlige() + ' talt');
      const b1 = App.tellBrudd();
      this.sjekk('og ikke som «linje»-brudd i rapporten heller', b1.linje === 0,
        b1.linje + ' linjebrudd');
      this.sjekk('men den STÅR der, som opplysning',
        App.resultat.merknader.some(m => m.type === 'avvik' && /kortet inn/.test(m.tekst)));

      const foerUtm = App.ipTilUtm();
      const foerIp = App.P.ip.length;
      await App.gjorLovlig();
      await this.vent(80);
      this.naer('«Gjør lovlig» rører ikke en linje som er lovlig',
        App.linjeavvik(foerUtm, App.ipTilUtm()), 0, 1e-6);
      this.sjekk('og fjerner ingen knekkpunkt', App.P.ip.length === foerIp);
      this.sjekk('men sier fra at kurvene ble bygd mindre enn bestilt',
        /bygd mindre|fikk ikke plass/.test(document.getElementById('statuslinje').textContent),
        document.getElementById('statuslinje').textContent.slice(0, 80));

      /* 19.2 Den bygde radien skal STÅ I TABELLEN ved siden av den bestilte.
         Her sto bare det man hadde tastet inn – et tall som ikke fantes i vegen. */
      App.visLinjetabell();
      const merker = [...document.querySelectorAll('#ipTabell .bygdradius')];
      this.sjekk('linjetabellen viser den radien som faktisk bygges',
        merker.length >= 5, merker.length + ' merker');

      /* 19.3 ET EKTE BRUDD: radius under minstekravet. */
      const romslig = [[0, 0], [200, 60], [420, 0], [640, 80], [860, 20]];
      await lag(romslig, 12, 20);
      this.sjekk('prøven har ekte brudd i planet', ulovlige() === 3, ulovlige() + ' brudd');
      const f2 = App.ipTilUtm();
      await App.gjorLovlig();
      await this.vent(80);
      this.sjekk('«Gjør lovlig» retter dem', ulovlige() === 0, ulovlige() + ' igjen');
      this.sjekk('og linjen flytter seg nesten ikke',
        App.linjeavvik(f2, App.ipTilUtm()) < 1,
        App.linjeavvik(f2, App.ipTilUtm()).toFixed(3) + ' m');
      this.sjekk('uten å fjerne et eneste knekkpunkt', App.P.ip.length === romslig.length);

      /* 19.4 LOVLIGHETEN ER BYGD INN I DE ANDRE KNAPPENE.
         Vegen skal VÆRE lovlig, ikke bli det når noen husker å trykke på en
         knapp. Bare det som ikke flytter vegen merkbart gjøres uten å spørre. */
      for (const [navn, kall] of [
        ['Rett opp', () => App.rettOpp()],
        ['Massebalanse', () => App.balanser()],
        ['Optimaliser', () => App.optimaliser()]
      ]) {
        await lag(romslig, 12, 20);
        this.sjekk(navn + ': prøven starter ulovlig', ulovlige() === 3);
        const f3 = App.ipTilUtm();
        await kall();
        await this.vent(120);
        this.sjekk(navn + ' rydder planet på veien', ulovlige() === 0, ulovlige() + ' igjen');
        this.sjekk('og den sier hva den gjorde',
          /trange kurver|løftet til minstekravet|slakket/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent.slice(0, 70));
        this.sjekk('uten å flytte vegen mer enn en meter',
          App.linjeavvik(f3, App.ipTilUtm()) < 1,
          App.linjeavvik(f3, App.ipTilUtm()).toFixed(3) + ' m');
      }

      /* 19.5 ET SKARPT HJØRNE ER OGSÅ ET BRUDD.
         Et innvendig knekkpunkt uten kurve gir ingen post i `kurver`, og
         `radiusVed` svarer Infinity på rettstrekket gjennom det. En kontroll
         som bare ser på kurver, ser det aldri. */
      await lag([[0, 0], [80, 0], [80, 80]], 0, 20);
      this.sjekk('et skarpt hjørne telles som brudd i planet', ulovlige() === 1,
        ulovlige() + ' talt');
      this.sjekk('og meldes med sitt eget navn',
        App.resultat.merknader.some(m => m.type === 'kurvatur' && /skarpt hjørne/.test(m.tekst)),
        (App.resultat.merknader.find(m => m.type === 'kurvatur') || {}).tekst || 'ingen');
      await App.gjorLovlig();
      await this.vent(80);
      this.sjekk('og rådet handler om hjørnet, ikke om en kurve som ikke finnes',
        /skarpt hjørne/.test(document.getElementById('statuslinje').textContent),
        document.getElementById('statuslinje').textContent.slice(0, 90));

      /* 19.6 En lovlig linje skal si at den er lovlig, og ikke røres. */
      await lag([[0, 0], [220, 60], [460, 0], [700, 80], [900, 20]], 40, 20);
      this.sjekk('en romslig linje er lovlig', ulovlige() === 0);
      const f4 = JSON.stringify(App.P.ip);
      await App.gjorLovlig();
      await this.vent(80);
      this.sjekk('og blir stående helt urørt', JSON.stringify(App.P.ip) === f4);

      /* 19.7 Radiusfeltet og «×» i tabellen må kunne angres. Uten `merk()`
         var en feiltastet radius eller et slettet knekkpunkt borte for godt. */
      App.visLinjetabell();
      const rad = document.querySelector('#ipTabell tbody tr:nth-child(2)');
      const felt = rad.querySelector('input');
      const foerR = App.P.ip[1].r;
      felt.value = '77';
      felt.onchange({ target: felt });
      await this.vent(120);
      this.naer('radiusfeltet virker', App.P.ip[1].r, 77, 1e-9);
      App.angre();
      await this.vent(150);
      this.naer('og lar seg angre', App.P.ip[1].r, foerR, 1e-9);
    } catch (e) {
      this.sjekk('lovlighetsprøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      Terreng.prototype.z = gz; Terreng.prototype.dekning = gd; Terreng.prototype.lastOmraade = gl;
      App.bekreft = gammelBekreft;
      App.P = JSON.parse(foer);
      App.klargjorProsjekt(App.P);
      App.resultat = null;
      App._terrengnokkel = null;
      App._planretting = null;
    }
  },

  /* ---------------- 18. bakgrunnskart og overlegg ---------------- */
  /**
   * Bakgrunnslagene hadde null dekning før dette, og feilen de kunne få er av
   * den verste sorten: bytteren fjernet det gamle laget FØR den slo opp det
   * nye, så et valg uten et lag bak seg etterlot kartet uten bakgrunn OG med en
   * ugyldig gjeldende nøkkel – hvorpå også NESTE bytte kastet. Ingen vei
   * tilbake uten å laste siden på nytt.
   *
   * Den andre fella er stillere: flyfototjenesten svarer HTTP 200 med en grå
   * «Map data not yet available»-rute fra zoom 19 og oppover i distrikts-Norge.
   * Leaflet ser ingen feil. Uten maxNativeZoom ville man zoomet inn for å
   * plassere et hjørne og fått grå skjerm med tegningen svevende oppå.
   */
  async kartlag() {
    const startBakgrunn = Kart.gjeldendeBakgrunn;
    const startValg = (() => { try { return localStorage.getItem('massekalk.kartvalg'); } catch (e) { return null; } })();
    try {
      /* 18.1 HVER KNAPP HAR ET LAG, OG HVERT LAG HAR EN KNAPP.
         Begge veier. Én vei ville sluppet gjennom nettopp det tilfellet som
         ødelegger kartet permanent. */
      const knapper = [...document.querySelectorAll('#bakgrunnsvalg .kartknapp')];
      this.sjekk('bakgrunnsknappene ble bygd', knapper.length >= 3, knapper.length + ' knapper');
      const navn = knapper.map(k => k.dataset.bakgrunn);
      this.sjekk('hver knapp peker på et lag som finnes',
        navn.every(n => !!Kart.bakgrunner[n]),
        navn.filter(n => !Kart.bakgrunner[n]).join(', ') || 'alle');
      const nokler = Object.keys(Kart.bakgrunner);
      this.sjekk('og hvert lag har sin knapp',
        nokler.every(n => navn.includes(n)),
        nokler.filter(n => !navn.includes(n)).join(', ') || 'alle');

      /* 18.2 Rundtur gjennom alle, og TILBAKE igjen – det er det andre byttet
         som avslører en ødelagt tilstand. */
      for (const n of navn.concat([navn[0]])) {
        Kart.settBakgrunn(n);
        await this.vent(30);
        const pa = nokler.filter(k => Kart.kart.hasLayer(Kart.bakgrunner[k]));
        this.sjekk('bytte til «' + n + '» gir nøyaktig ett bakgrunnslag',
          Kart.gjeldendeBakgrunn === n && pa.length === 1 && pa[0] === n,
          'gjeldende ' + Kart.gjeldendeBakgrunn + ', på kartet: ' + (pa.join(', ') || 'ingen'));
      }

      /* 18.3 Et ukjent navn skal ikke gjøre noe som helst. */
      const foer = Kart.gjeldendeBakgrunn;
      Kart.settBakgrunn('finnesikke');
      await this.vent(30);
      this.sjekk('ukjent bakgrunn lar kartet stå som det står',
        Kart.gjeldendeBakgrunn === foer && Kart.kart.hasLayer(Kart.bakgrunner[foer]),
        'gjeldende ' + Kart.gjeldendeBakgrunn);

      /* 18.4 GRENSEN MOT DE GRÅ FLISENE. */
      const f = Kart.bakgrunner.flyfoto;
      this.sjekk('flyfotoet finnes som lag', !!f);
      if (f) {
        this.sjekk('flyfotoet stopper på siste ekte zoomnivå',
          f.options.maxNativeZoom === 18,
          'maxNativeZoom ' + f.options.maxNativeZoom);
        this.sjekk('men lar Leaflet strekke lenger inn',
          f.options.maxZoom >= 21, 'maxZoom ' + f.options.maxZoom);
        /* NÆRMERE ENN ZOOM 21. Et rør måles på centimeteren, og på 21 er en
           skjermpiksel fire–fem centimeter her til lands. Kartet går til 23
           (omkring én centimeter), og ALLE lagene må gå like langt – et lag
           med lavere maxZoom slutter å hente fliser og blir borte akkurat
           der man har zoomet inn for å se nøye. */
        const maks = Kart.kart.getMaxZoom();
        this.sjekk('kartet går til zoom 23', maks >= 23, 'maks ' + maks);
        const alle = Object.entries(Kart.bakgrunner).concat(Object.entries(Kart.overlegg));
        const korte = alle.filter(([, l]) => !(l.options.maxZoom >= maks)).map(([n, l]) => n + ' ' + l.options.maxZoom);
        this.sjekk('og hvert bakgrunns- og overleggslag går like langt', korte.length === 0, korte.join(', ') || 'alle');
        const skygge = Kart.overlegg.skygge;
        this.sjekk('skyggen hentes ikke finere enn laserdataene (zoom 20)',
          skygge && skygge.options.maxNativeZoom === 20, 'maxNativeZoom ' + (skygge && skygge.options.maxNativeZoom));
        this.sjekk('og attribusjonen står i laget',
          /Esri/.test(f.options.attribution || ''), f.options.attribution || 'ingen');

        Kart.settBakgrunn('flyfoto');
        await this.vent(60);
        const gammelZoom = Kart.kart.getZoom();
        Kart.kart.setZoom(20);
        await this.vent(400);
        const forDypt = [...document.querySelectorAll('.leaflet-tile-pane img')]
          .filter(i => /arcgisonline/.test(i.src) && /\/(19|20|21)\/\d+\/\d+/.test(i.src));
        this.sjekk('ingen flis hentes fra de grå nivåene', forDypt.length === 0,
          forDypt.length + ' fliser · f.eks. ' + (forDypt[0] ? forDypt[0].src.slice(-30) : '–'));
        Kart.kart.setZoom(gammelZoom);
        await this.vent(120);

        /* 18.5 Tegningen må kunne ses mot et mørkt foto. Den svarte haloen
           forsvinner mot skog og asfalt akkurat som linjen selv gjør. */
        this.sjekk('haloen under linjen blir lys på flyfoto',
          Kart.lag.linjeSkygge.options.color === '#ffffff',
          Kart.lag.linjeSkygge.options.color);
        this.sjekk('og tomtefyllet blir tynnere',
          Kart.lag.tomt.options.fillOpacity <= 0.12,
          String(Kart.lag.tomt.options.fillOpacity));
        Kart.settBakgrunn('topo');
        await this.vent(60);
        this.sjekk('begge deler kommer tilbake på topokartet',
          Kart.lag.linjeSkygge.options.color === '#0b0b0c'
          && Kart.lag.tomt.options.fillOpacity > 0.12,
          Kart.lag.linjeSkygge.options.color + ' / ' + Kart.lag.tomt.options.fillOpacity);
      }

      /* 18.6 FLISENE SKAL ALDRI NÅ ET CANVAS.
         Betingelsen for å bruke flyfotoet er at bildet blir stående på skjermen.
         `crossOrigin` er nettopp bryteren som avgjør om et canvas i det hele
         tatt KAN lese pikslene – står den på, kan noen senere legge fotoet i en
         PDF uten å merke at det skjer. */
      if (f) {
        this.sjekk('flyfotoet kan ikke leses av et canvas',
          typeof f.options.crossOrigin !== 'string', String(f.options.crossOrigin));
        this.sjekk('mens Kartverkets fliser kan det',
          Kart.bakgrunner.topo.options.crossOrigin === 'anonymous',
          String(Kart.bakgrunner.topo.options.crossOrigin));
        this.sjekk('og rapporten rører ikke kartet i det hele tatt',
          !/\bKart\./.test(String(Rapport.lagTegninger)));
      }

      /* 18.7 Overleggene: brikke og lag skal følges at. */
      const brikker = [...document.querySelectorAll('#overleggsvalg .kartbrikke')];
      this.sjekk('overleggsbrikkene ble bygd', brikker.length >= 3, brikker.length + ' brikker');
      this.sjekk('hver brikke peker på et lag som finnes',
        brikker.every(b => !!Kart.overlegg[b.dataset.overlegg]));
      Kart.settOverlegg('matrikkel', true);
      await this.vent(30);
      this.sjekk('eiendomsgrensene kan slås på', Kart.kart.hasLayer(Kart.overlegg.matrikkel));
      Kart.settOverlegg('matrikkel', false);
      await this.vent(30);
      this.sjekk('og av igjen', !Kart.kart.hasLayer(Kart.overlegg.matrikkel));

      /* 18.8 Rekkefølgen i flisruta. Med fire overlegg holder ikke ett
         bringToBack: vegnavnene havner under skyggen etter et bakgrunnsbytte. */
      Kart.settBakgrunn('flyfoto');
      await this.vent(40);
      for (const n of ['skygge', 'losmasse', 'matrikkel', 'vegnavn']) Kart.settOverlegg(n, true);
      Kart.settBakgrunn('topo');
      Kart.settBakgrunn('flyfoto');
      await this.vent(60);
      const z = n => Kart.overlegg[n].options.zIndex;
      this.sjekk('lagene ligger i fast rekkefølge',
        Kart.bakgrunner.flyfoto.options.zIndex < z('skygge')
        && z('skygge') < z('losmasse') && z('losmasse') < z('matrikkel')
        && z('matrikkel') < z('vegnavn'),
        [Kart.bakgrunner.flyfoto.options.zIndex, z('skygge'), z('losmasse'), z('matrikkel'), z('vegnavn')].join(' < '));

      /* 18.9 SKYGGEN GÅR AV NÅR FOTOET KOMMER.
         Tjenesten strekker kontrasten per flis. Over et topokart merkes det
         ikke; over et foto ser man rutene som lysere og mørkere firkanter, og
         det ser ut som en feil i programmet. Men slår brukeren den på igjen
         mens fotoet står, er det hans valg – og da skal den bli stående. */
      Kart.settBakgrunn('topo');
      await this.vent(40);
      const boksSkygge = document.getElementById('vis_skygge');
      boksSkygge.checked = true; boksSkygge.onchange();
      await this.vent(30);
      this.sjekk('terrengskyggen står på over kartet', Kart.kart.hasLayer(Kart.overlegg.skygge));
      this.naer('med full styrke', Kart.overlegg.skygge.options.opacity, 0.45, 1e-9);

      Kart.settBakgrunn('flyfoto');
      await this.vent(40);
      this.sjekk('og går av av seg selv når fotoet kommer',
        !Kart.kart.hasLayer(Kart.overlegg.skygge) && !boksSkygge.checked);
      this.naer('men er dempet om noen tar den fram', Kart.overlegg.skygge.options.opacity, 0.25, 1e-9);

      Kart.settBakgrunn('topo');
      await this.vent(40);
      this.sjekk('den kommer tilbake når kartet gjør det',
        Kart.kart.hasLayer(Kart.overlegg.skygge) && boksSkygge.checked);

      // tar brukeren den fram selv på fotoet, skal den bli stående
      Kart.settBakgrunn('flyfoto');
      await this.vent(30);
      boksSkygge.checked = true; boksSkygge.onchange();
      await this.vent(30);
      Kart.settBakgrunn('graatone');
      Kart.settBakgrunn('flyfoto');
      await this.vent(40);
      this.sjekk('brukerens eget valg overstyrer, og blir stående',
        Kart.kart.hasLayer(Kart.overlegg.skygge) && boksSkygge.checked);

      /* 18.10 Valget huskes, og søppel i lageret velter ingenting. */
      Kart.settBakgrunn('graatone');
      Kart.lagreValg();
      this.sjekk('valget blir lagret', Kart.lagreteValg().bakgrunn === 'graatone',
        Kart.lagreteValg().bakgrunn);
      localStorage.setItem('massekalk.kartvalg', '{ikke json');
      this.sjekk('ødelagt lagret valg faller tilbake til topokartet',
        Kart.lagreteValg().bakgrunn === 'topo');
      localStorage.setItem('massekalk.kartvalg', JSON.stringify({ v: 1, bakgrunn: 'finnesikke' }));
      this.sjekk('og et lag som ikke finnes lenger gjør det samme',
        Kart.lagreteValg().bakgrunn === 'topo');
    } catch (e) {
      this.sjekk('kartlagsprøven kom seg gjennom', false,
        e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      try {
        if (startValg == null) localStorage.removeItem('massekalk.kartvalg');
        else localStorage.setItem('massekalk.kartvalg', startValg);
      } catch (e) { /* privat modus */ }
      Kart._paaFoto = null; Kart._avAvOss = null;
      for (const v of KARTLAG.overlegg) {
        const i = document.getElementById('vis_' + v.navn);
        if (i) i.checked = !!v.standard;
        Kart.settOverlegg(v.navn, !!v.standard, true);
      }
      Kart.settBakgrunn(startBakgrunn || 'topo');
    }
  },

  /** Tegningene: PDF-bytene bor i en egen database og følger med i eksporten. */
  async tegningLager() {
    const id = 'prove-' + Math.random().toString(36).slice(2);
    const ekte = { liste: Lager.liste, lastNed: Lager.lastNed, eksporterAlle: Lager.eksporterAlle };
    const prosjekter = [];
    try {
      this.sjekk('Tegningslager finnes', typeof Tegningslager !== 'undefined');
      this.sjekk('IndexedDB er tilgjengelig', Tegningslager.tilgjengelig());
      const bytes = new Uint8Array(1000);
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      const likt = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

      await Tegningslager.lagre(id, bytes);
      this.sjekk('1000 byte kommer tilbake byte for byte', likt(await Tegningslager.hent(id), bytes));
      this.sjekk('en ukjent id gir null', (await Tegningslager.hent(id + '-finnes-ikke')) === null);

      const prosjekt = { navn: 'x', tegninger: [{ id, navn: 'a.pdf' }] };
      const med = await Tegningslager.leggVed(prosjekt);
      this.sjekk('leggVed gir base64 for tegningen', typeof (med._tegningsfiler || {})[id] === 'string');
      this.sjekk('leggVed rører ikke originalen', !('_tegningsfiler' in prosjekt));
      const dek = med._tegningsfiler && med._tegningsfiler[id]
        ? Uint8Array.from(atob(med._tegningsfiler[id]), c => c.charCodeAt(0)) : null;
      this.sjekk('base64 dekodes til de samme bytene', likt(dek, bytes));

      await Tegningslager.slett(id);
      this.sjekk('slett fjerner fila', (await Tegningslager.hent(id)) === null);

      const kopi = JSON.parse(JSON.stringify(med));
      await Tegningslager.taUt(kopi);
      this.sjekk('taUt fjerner feltet fra prosjektet', !('_tegningsfiler' in kopi));
      this.sjekk('taUt legger bytene tilbake i lageret', likt(await Tegningslager.hent(id), bytes));

      /* EKSPORTER ALLE: hver PDF én gang, øverst i fila. To lagrede prosjekt
         deler tegningen (som en importert kopi gjør); lista og nedlastingen er
         byttet ut, så bare prøveprosjektene er med og ingen fil lastes ned. */
      const ts = Date.now(), nA = '__test_eksport_a_' + ts, nB = '__test_eksport_b_' + ts;
      prosjekter.push(nA, nB);
      const pr = n => ({ navn: n, ip: [], tegninger: [{ id, navn: 'a.pdf' }] });
      await Lager.lagre(nA, pr(nA));
      await Lager.lagre(nB, pr(nB));
      let biter = null;
      Lager.liste = async () => [{ navn: nA }, { navn: nB }];
      Lager.lastNed = (n, innhold) => { biter = innhold; };
      const svar = await Lager.eksporterAlle();
      Lager.liste = ekte.liste; Lager.lastNed = ekte.lastNed;
      const tekst = Array.isArray(biter) ? biter.join('') : String(biter);
      let fila = null;
      try { fila = JSON.parse(tekst); } catch (e) { fila = null; }
      const b64 = Tegningslager._tilBase64(bytes);
      this.sjekk('eksporter alle: to prosjekt, fila bygd av biter og lesbar som JSON',
        svar.antall === 2 && Array.isArray(biter) && !!fila && fila.prosjekter.length === 2, svar.antall + ' / ' + typeof biter);
      this.sjekk('eksporter alle: PDF-en ligger én gang, øverst i fila', !!fila && Object.keys(fila._tegningsfiler || {}).join() === id
        && tekst.split(b64).length === 2 && fila.prosjekter.every(p => !('_tegningsfiler' in p)),
        fila && Object.keys(fila._tegningsfiler || {}).length + ' filer, ' + (tekst.split(b64).length - 1) + ' kopier');

      // importen: tegningen fra toppen av samlefila legges i lageret igjen
      await Tegningslager.slett(id);
      await Lager.slett(nA); await Lager.slett(nB);
      const lagt = await Lager.importer(new File([tekst], 'alle.json', { type: 'application/json' }));
      prosjekter.push(...lagt);
      this.sjekk('importen tar begge prosjektene fra samlefila', lagt.length === 2 && !(lagt.feil || []).length, JSON.stringify(lagt));
      this.sjekk('og legger PDF-en fra toppen av fila i lageret', likt(await Tegningslager.hent(id), bytes));
      const inn = lagt[0] ? await Lager.hent(lagt[0]) : null;
      this.sjekk('og prosjektet har ikke bytene i seg', !!inn && !('_tegningsfiler' in inn) && (inn.tegninger || [])[0].id === id);

      // feiler eksporten (for stor for minnet), sies det i statuslinja
      await App.apneDialog();
      Lager.eksporterAlle = async () => { throw new Error('tomt for minne'); };
      const knapp = document.getElementById('dlgEksportAlle');
      if (knapp) knapp.click();
      await this.vent(50);
      Lager.eksporterAlle = ekte.eksporterAlle;
      document.getElementById('dialog').classList.add('skjult');
      this.sjekk('en eksport som feiler, sies i statuslinja',
        String(App._sisteStatus || '').includes('Klarte ikke eksportere alle prosjektene: tomt for minne'), App._sisteStatus);
    } catch (e) {
      this.sjekk('tegningsprøven kom seg gjennom', false, e.message);
    } finally {
      Object.assign(Lager, ekte);
      try { await Tegningslager.slett(id); } catch (e) { /* ryddet fra før */ }
      for (const n of prosjekter) { try { await Lager.slett(n); } catch (e) { /* ryddet fra før */ } }
    }
  },

  /**
   * Samler id-ene en prøve lagrer i Tegningslager, så `rydd()` kan slette dem
   * etterpå. Ellers ble prøvenes PDF-er liggende i brukerens egen database.
   */
  _fangTegningsider() {
    const ider = new Set(), ekte = Tegningslager.lagre;
    Tegningslager.lagre = function (id, bytes) { ider.add(String(id)); return ekte.call(this, id, bytes); };
    return {
      ider,
      async rydd() {
        if (Tegningslager.lagre !== ekte) Tegningslager.lagre = ekte;
        for (const id of ider) { try { await Tegningslager.slett(id); } catch (e) { /* ryddet fra før */ } }
      }
    };
  },

  /**
   * Bygger en ukomprimert PDF 1.5 til prøvene. `sider`: [{bredde, hoyde,
   * lag:[{navn, linjer:[[[u,v],…]], tykkelse?}], tekst:[string]}]. u,v er
   * viewport-punkter (v nedover); de gjøres om til PDF-rom (y oppover) her.
   * Hvert lag ligger som `/OC /ocN BDC … EMC`; teksten er Helvetica (WinAnsi).
   */
  lagTestPdf(spes) {
    const sider = spes.sider;
    const lag = [];                        // alle lag på tvers av sider, med globalt nr
    const objekter = [];                   // objekter[i] = innholdet til objekt i+1
    const nytt = innhold => { objekter.push(innhold); return objekter.length; };
    const tall = v => String(Math.round(v * 1000) / 1000);
    const esc = s => s.replace(/[\\()]/g, m => '\\' + m);

    const katalog = nytt(null), sideliste = nytt(null), font = nytt(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const sideObj = [];
    for (const s of sider) {
      const eier = {};
      let strøm = '';
      for (const l of (s.lag || [])) {
        let nr = lag.findIndex(x => x.navn === l.navn);
        if (nr < 0) { lag.push({ navn: l.navn, obj: nytt('<< /Type /OCG /Name (' + esc(l.navn) + ') >>') }); nr = lag.length - 1; }
        eier['oc' + nr] = lag[nr].obj;
        strøm += '/OC /oc' + nr + ' BDC\n' + tall(l.tykkelse || 2) + ' w\n';
        for (const linje of l.linjer || []) {
          strøm += linje.map((p, i) => tall(p[0]) + ' ' + tall(s.hoyde - p[1]) + (i ? ' l' : ' m')).join('\n') + '\nS\n';
        }
        strøm += 'EMC\n';
      }
      (s.tekst || []).forEach((t, i) => {
        strøm += 'BT /F1 12 Tf 20 ' + tall(20 + i * 16) + ' Td (' + esc(t) + ') Tj ET\n';
      });
      const innh = nytt(null);
      objekter[innh - 1] = '<< /Length ' + strøm.length + ' >>\nstream\n' + strøm + 'endstream';
      const props = Object.keys(eier).map(k => '/' + k + ' ' + eier[k] + ' 0 R').join(' ');
      sideObj.push(nytt('<< /Type /Page /Parent ' + sideliste + ' 0 R /MediaBox [0 0 ' + tall(s.bredde) + ' ' + tall(s.hoyde) +
        '] /Contents ' + innh + ' 0 R /Resources << /Font << /F1 ' + font + ' 0 R >> /Properties << ' + props + ' >> >> >>'));
    }
    objekter[sideliste - 1] = '<< /Type /Pages /Count ' + sideObj.length + ' /Kids [' + sideObj.map(n => n + ' 0 R').join(' ') + '] >>';
    const ref = lag.map(l => l.obj + ' 0 R').join(' ');
    objekter[katalog - 1] = '<< /Type /Catalog /Pages ' + sideliste + ' 0 R /OCProperties << /OCGs [' + ref +
      '] /D << /Order [' + ref + '] /ON [' + ref + '] >> >> >>';

    // Alt er ASCII/latin1, så ett tegn = ett byte og forskyvningene stemmer
    let ut = '%PDF-1.5\n';
    const forskyvning = [];
    objekter.forEach((o, i) => { forskyvning.push(ut.length); ut += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    const xref = ut.length;
    ut += 'xref\n0 ' + (objekter.length + 1) + '\n0000000000 65535 f \n' +
      forskyvning.map(f => String(f).padStart(10, '0') + ' 00000 n \n').join('') +
      'trailer\n<< /Size ' + (objekter.length + 1) + ' /Root ' + katalog + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    const bytes = new Uint8Array(ut.length);
    for (let i = 0; i < ut.length; i++) bytes[i] = ut.charCodeAt(i) & 255;
    return bytes;
  },

  /** Lese og tegne PDF-en: lag, tekst, skjulte lag og feilmeldinger. */
  async tegningPdf() {
    try {
      this.sjekk('TegningPdf finnes', typeof TegningPdf !== 'undefined');
      const B = 1190, H = 842;
      const bytes = this.lagTestPdf({ sider: [
        { bredde: B, hoyde: H, tekst: ['Målestokk=1:200'], lag: [
          { navn: 'X|K--DI---05010--Bygning', tykkelse: 4, linjer: [[[500, 350], [700, 350], [700, 500], [500, 500], [500, 350]]] },
          { navn: 'AV_Ramme', tykkelse: 4, linjer: [[[2, 2], [B - 2, 2], [B - 2, H - 2], [2, H - 2], [2, 2]]] }
        ] },
        { bredde: B, hoyde: H, tekst: ['Side to'], lag: [] }
      ] });
      const { doc, sider } = await TegningPdf.apne(bytes);
      this.sjekk('PDF-en har 2 sider', sider === 2, sider);
      const lag = await TegningPdf.lagnavn(doc);
      this.sjekk('lagnavn gir begge lagene', lag.includes('X|K--DI---05010--Bygning') && lag.includes('AV_Ramme'), JSON.stringify(lag));
      const tekster = await TegningPdf.tekster(doc, 1);
      this.sjekk('teksten inneholder målestokken', tekster.some(t => /M.{1,3}lestokk=1:(\d+)/.test(t)), JSON.stringify(tekster));
      const v = TegningPdf.velgLag(lag);
      this.sjekk('velgLag skjuler AV_Ramme', v.skjul.join() === 'AV_Ramme', JSON.stringify(v));

      const t = await TegningPdf.tegn(doc, 1, { skjul: ['AV_Ramme'], bare: null, maksPx: 4096, mPerPx: null });
      this.sjekk('lengste side ≤ 4096', Math.max(t.lerret.width, t.lerret.height) <= 4096, t.lerret.width + '×' + t.lerret.height);
      this.sjekk('bredde og høyde er punktene', Math.abs(t.bredde - B) < 1 && Math.abs(t.hoyde - H) < 1, t.bredde + '×' + t.hoyde);
      const pl = { uc: B / 2, vc: H / 2, s: 1 };
      const p = TegningPdf.strekpunkter(t.lerret, t.skala, pl);
      const kant = p.filter(q => Math.abs(q.x) > B / 2 - 10 || Math.abs(q.y) > H / 2 - 10).length;
      this.sjekk('ingen mørke piksler langs kanten når rammen er skjult', kant === 0, kant);
      const midt = p.filter(q => q.x > -100 && q.x < 100 && q.y > -160 && q.y < 0).length;
      this.sjekk('kvadratet er med', p.length > 0 && midt > 0, p.length);
      const kv = p.filter(q => q.x > -150 && q.x < 150 && q.y > -200 && q.y < 100);   // uten teksten nede til venstre
      const xs = kv.map(q => q.x), ys = kv.map(q => q.y);
      this.sjekk('kvadratets midte regnes om til meter, y opp',
        Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 5) < 2 && Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - (421 - 425)) < 2,
        Math.min(...xs) + '..' + Math.max(...xs) + ' / ' + Math.min(...ys) + '..' + Math.max(...ys));

      const m = await TegningPdf.tegn(doc, 1, { skjul: [], bare: null, maksPx: 4096, mPerPx: null });
      const pm = TegningPdf.strekpunkter(m.lerret, m.skala, pl);
      this.sjekk('med rammen synlig finnes mørke piksler langs kanten',
        pm.some(q => Math.abs(q.x) > B / 2 - 10 || Math.abs(q.y) > H / 2 - 10));
      const b = await TegningPdf.tegn(doc, 1, { skjul: [], bare: ['AV_Ramme'], maksPx: 4096, mPerPx: null });
      const pb = TegningPdf.strekpunkter(b.lerret, b.skala, pl);
      this.sjekk('bare: kvadratet er borte når bare rammen vises', !pb.some(q => Math.abs(q.x) < 100 && Math.abs(q.y) < 100));
      for (const l of [t, m, b]) l.lerret.width = l.lerret.height = 0;
      TegningPdf.slipp(doc);                      // workeren til dokumentet gis tilbake

      let melding = null;
      try { await TegningPdf.apne(new Uint8Array([1, 2, 3])); } catch (e) { melding = e.message; }
      this.sjekk('ikke-PDF gir «Fila er ikke en PDF»', melding === 'Fila er ikke en PDF', melding);
    } catch (e) {
      this.sjekk('PDF-prøven kom seg gjennom', false, e.message);
    }
  },

  /**
   * Tegningen som lag i kartet, panelet og A – Omtrent, så dra.
   * Bare oppdiktede tegninger; ingen nett utover PDF-leseren (eiendom og
   * stedsnavn er byttet ut med noe som kaster, og blir ikke spurt).
   */
  async tegningA() {
    const foer = JSON.stringify(App.P);
    const kart = Kart.kart, utsnitt = { c: kart.getCenter(), z: kart.getZoom() }, modusFoer = Kart.modus;
    const navn = '__test_tegning_' + Date.now();
    const PT = 0.0254 / 72, B = 1190, H = 842;
    const nett = { knr: TegningKart.hentKommunenummer, eiendom: TegningKart.hentEiendom, sok: TegningUI && TegningUI._sok };
    let nettkall = 0;
    const ingenNett = async () => { nettkall++; throw new Error('ingen nett i prøven'); };
    const lagPdf = (tekst, sider = 1) => this.lagTestPdf({ sider: Array.from({ length: sider }, (_, i) => ({
      bredde: B, hoyde: H, tekst: i ? ['Side to'] : tekst,
      lag: [{ navn: 'C-Ledning', tykkelse: 3, linjer: [[[200, 200], [990, 200], [990, 640], [200, 640], [200, 200]], [[200, 200], [990, 640]]] }]
    })) });
    const fil = (bytes, n) => new File([bytes], n, { type: 'application/pdf' });
    const panel = () => document.getElementById('tegningpanel');
    const tekst = () => (panel() ? panel().textContent : '');
    const nyttProsjekt = async () => { App.P = App.nyttProsjekt(); App.P.navn = navn; await TegningUI.vis(App.P); };
    const fang = this._fangTegningsider();
    const ekteVis = App.visLagretMerke, ekteSlipp = TegningPdf.slipp;
    try {
      this.sjekk('TegningUI og L.TegningLag finnes', typeof TegningUI !== 'undefined' && typeof L.TegningLag === 'function');
      const knapp = document.getElementById('tegningknapp');
      this.sjekk('knappen «Tegning…» står i lagvelgeren', !!knapp && knapp.textContent.trim() === 'Tegning…'
        && !!knapp.closest('#kartlagpanel') && !!document.getElementById('tegningFil'));
      TegningKart.hentKommunenummer = ingenNett; TegningKart.hentEiendom = ingenNett; TegningUI._sok = ingenNett;

      await nyttProsjekt();
      kart.setView([59.0, 7.6], 17, { animate: false });
      await TegningUI.apneFil(fil(lagPdf(['Koordinatsystem=NTM sone 7', 'Målestokk=1:200']), 'prove-a.pdf'));
      const t = App.P.tegninger[0];
      this.sjekk('én tegning i prosjektet etter apneFil', App.P.tegninger.length === 1, App.P.tegninger.length);
      if (!t || !t.plassering) throw new Error('tegningen ble ikke plassert');
      this.sjekk('én linje i #tegningpanel', panel().querySelectorAll('.tegningrad').length === 1);
      this.sjekk('s = 200·PT', Math.abs(t.plassering.s - 200 * PT) < 1e-9, t.plassering.s);
      this.sjekk('systemet er NTM sone 7', t.plassering.sys.type === 'NTM' && t.plassering.sys.sone === 7, JSON.stringify(t.plassering.sys));
      this.sjekk('omtrentFra = kart', t.omtrentFra === 'kart', t.omtrentFra);
      this.sjekk('ingen nettkall for en tegning uten eiendom og stedsnavn', nettkall === 0, nettkall);
      this.sjekk('glidebryteren starter på 60 %', t.opasitet === 0.6 && panel().querySelector('input[type=range]').value === '60');

      const e = TegningUI.tegninger.get(t.id);
      const sys = t.plassering.sys;
      const iPlan = h => { const p = h.map(c => Geo.tilPlan(c.lat, c.lon, sys));
        return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length }; };
      const m = kart.getCenter(), pm = Geo.tilPlan(m.lat, m.lng, sys), pb = iPlan(e.lag._hjorner);
      this.sjekk('bildets midte ligger innenfor 1 m av kartets midte', Math.hypot(pb.x - pm.x, pb.y - pm.y) < 1,
        Math.hypot(pb.x - pm.x, pb.y - pm.y).toFixed(3) + ' m');
      // knapper, ikke automatikk: A er av til brukeren trykker A
      this.sjekk('A slås ikke på av seg selv når fila åpnes', e.modus === null && !e.lag._img.classList.contains('dragbar')
        && kart.getPane('tegning').style.pointerEvents === 'none', e.modus);
      this.sjekk('et prosjekt med bare en tegning har innhold (autolagres, og det spørres før det byttes)', App.harInnhold() === true);
      this.sjekk('ett bilde per tegning: en blob-url i laget, og lerretet er gitt tilbake',
        !!e.bilde && /^blob:/.test(e.bilde.url) && e.lag._img.getAttribute('src') === e.bilde.url && !('lerret' in e),
        e.bilde && String(e.bilde.url).slice(0, 12));

      // panelet kan lukkes og åpnes igjen; tegningen blir liggende
      {
        const lukk = panel().querySelector('.tegninglukk');
        const vis = document.getElementById('tegningvis');
        this.sjekk('panelet har en lukkeknapp, og «Vis tegningene» er skjult mens det er åpent',
          !!lukk && !panel().classList.contains('skjult') && !!vis && vis.hidden);
        TegningUI.settModus(t.id, 'A');
        lukk.click();
        this.sjekk('× lukker panelet, men tegningen ligger i kartet', panel().classList.contains('skjult')
          && kart.hasLayer(e.lag) && App.P.tegninger.length === 1);
        this.sjekk('× slår av A, så musa går til kartet', e.modus === null && kart.getPane('tegning').style.pointerEvents === 'none', e.modus);
        this.sjekk('«Vis tegningene (1)» står i lagvelgeren', !vis.hidden && vis.textContent === 'Vis tegningene (1)'
          && !!vis.closest('#kartlagpanel'), vis.textContent);
        vis.click();
        this.sjekk('«Vis tegningene» åpner panelet igjen', !panel().classList.contains('skjult') && vis.hidden);
      }
      TegningUI.settModus(t.id, 'A');

      // dra 100 px mot høyre
      const img = e.lag._img;
      const rute = kart.getContainer().getBoundingClientRect();
      const x0 = rute.left + rute.width / 2, y0 = rute.top + rute.height / 2;
      const c = kart.getSize().divideBy(2);
      const l0 = kart.containerPointToLatLng(c), l1 = kart.containerPointToLatLng(c.add([100, 0]));
      const q0 = Geo.tilPlan(l0.lat, l0.lng, sys), q1 = Geo.tilPlan(l1.lat, l1.lng, sys);
      const fx = q1.x - q0.x, fy = q1.y - q0.y, f = Math.hypot(fx, fy);
      const pl0 = Object.assign({}, t.plassering);
      const peker = (type, mal, x, y) => mal.dispatchEvent(new PointerEvent(type,
        { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true }));
      // «ulagret» og autolagringen regnes ut én gang når draget er slutt, ikke for hver bevegelse
      let lagretKall = 0, underveis = -1;
      App.visLagretMerke = function () { lagretKall++; return ekteVis.apply(this, arguments); };
      peker('pointerdown', img, x0, y0);
      for (let i = 1; i <= 4; i++) peker('pointermove', document, x0 + 25 * i, y0);
      underveis = lagretKall;
      peker('pointerup', document, x0 + 100, y0);
      App.visLagretMerke = ekteVis;
      this.sjekk('et drag lagrer én gang, når det slippes (ikke for hver bevegelse)', underveis === 0 && lagretKall === 1,
        underveis + ' underveis, ' + lagretKall + ' i alt');
      // som i nettleseren: klikket kommer etter slippet, til det pekeren var fanget av
      img.dispatchEvent(new MouseEvent('click', { clientX: x0 + 100, clientY: y0, button: 0, detail: 1, bubbles: true, cancelable: true }));
      const de = App.P.tegninger[0].plassering.e0 - pl0.e0, dn = App.P.tegninger[0].plassering.n0 - pl0.n0;
      this.sjekk('et drag på 100 px flytter e0/n0 med 100 px × meter per px (5 %)',
        Math.abs(de - fx) <= 0.05 * f && Math.abs(dn - fy) <= 0.05 * f,
        `de ${de.toFixed(3)} dn ${dn.toFixed(3)}, ventet ${fx.toFixed(3)} / ${fy.toFixed(3)}`);
      this.sjekk('omtrentFra = dratt etter draget', App.P.tegninger[0].omtrentFra === 'dratt', App.P.tegninger[0].omtrentFra);

      const rad = () => panel().querySelector(`.tegningrad[data-id="${t.id}"]`);
      const theta0 = App.P.tegninger[0].plassering.theta;
      const vri = Array.from(rad().querySelectorAll('button')).find(b => b.textContent.trim() === '⟳ 90°');
      this.sjekk('knappene «⟲ 90°» og «⟳ 90°» finnes', !!vri && Array.from(rad().querySelectorAll('button')).some(b => b.textContent.trim() === '⟲ 90°'));
      if (vri) vri.click();
      this.sjekk('«⟳ 90°» endrer theta med −π/2', Math.abs(App.P.tegninger[0].plassering.theta - theta0 + Math.PI / 2) < 1e-9,
        App.P.tegninger[0].plassering.theta);
      this.sjekk('modusknappene har riktige navn', ['A – Omtrent, så dra', 'B – To punkter', 'C – Automatisk', 'Slett']
        .every(n => Array.from(rad().querySelectorAll('button')).some(b => b.textContent.trim() === n)));

      const glider = rad().querySelector('input[type=range]');
      glider.value = '30';
      glider.dispatchEvent(new Event('input', { bubbles: true }));
      glider.dispatchEvent(new Event('change', { bubbles: true }));
      this.sjekk('glidebryteren til 30 % gir opacity 0.3', TegningUI.tegninger.get(t.id).lag._img.style.opacity === '0.3',
        TegningUI.tegninger.get(t.id).lag._img.style.opacity);

      // lagre og åpne på nytt
      const hjFoer = TegningUI.tegninger.get(t.id).lag._hjorner.map(p => ({ lat: p.lat, lon: p.lon }));
      await Lager.lagre(navn, App.P);
      await nyttProsjekt();
      this.sjekk('et nytt prosjekt tar tegningen bort fra kartet', TegningUI.tegninger.size === 0
        && !document.querySelector('.leaflet-tegning-pane img'));
      await App.apne(navn);
      await TegningUI.klar;
      const e2 = TegningUI.tegninger.get(t.id);
      this.sjekk('etter åpning ligger tegningen i kartet igjen', !!(e2 && e2.lag && e2.lag._map));
      const avvik = e2 && e2.lag ? Math.max(...e2.lag._hjorner.map((p, i) => Math.max(Math.abs(p.lat - hjFoer[i].lat), Math.abs(p.lon - hjFoer[i].lon)))) : Infinity;
      this.sjekk('hjørnene er like etter lagre og åpne (1e-9 grader)', avvik < 1e-9, avvik);
      this.sjekk('gjennomsiktigheten huskes', !!(e2 && e2.lag) && e2.lag._img.style.opacity === '0.3');

      // bytene borte: linja ber om fila
      await Tegningslager.slett(t.id);
      await nyttProsjekt();
      await App.apne(navn);
      await TegningUI.klar;
      this.sjekk('uten bytene ber linja om fila', /Velg fila på nytt \(prove-a\.pdf, /.test(tekst()), tekst());

      /* SLETT, SÅ ANGRE: bytene blir liggende, så Angre får tegningen tilbake
         med PDF-en. Det tegningen holdt mens siden var oppe (PDF-dokumentet med
         sin worker, og bildet), gis tilbake. */
      await Tegningslager.lagre(t.id, lagPdf(['Koordinatsystem=NTM sone 7', 'Målestokk=1:200']));
      await nyttProsjekt();
      await App.apne(navn);
      await TegningUI.klar;
      const ef = TegningUI.tegninger.get(t.id);
      this.sjekk('kontroll: tegningen er lest igjen', !!(ef && ef.bilde && ef.doc && ef.lag));
      const urlF = ef && ef.bilde && ef.bilde.url, docF = ef && ef.doc, slippet = [];
      TegningPdf.slipp = d => { slippet.push(d); return ekteSlipp(d); };
      await TegningUI.slett(t.id);
      TegningPdf.slipp = ekteSlipp;
      this.sjekk('Slett tar tegningen ut av prosjektet', App.P.tegninger.length === 0 && !panel().querySelector('.tegningrad'));
      this.sjekk('Slett gir PDF-dokumentet (workeren) tilbake', !!docF && slippet.includes(docF), slippet.length);
      const urlBorte = await (async () => { try { await fetch(urlF); return false; } catch (err) { return true; } })();
      this.sjekk('og bildet: blob-url-en er gitt tilbake', !!urlF && urlBorte, urlF);
      this.sjekk('Slett sletter ikke bytene', !!(await Tegningslager.hent(t.id)));
      await App.angre();
      await TegningUI.klar;
      const ea = TegningUI.tegninger.get(t.id);
      this.sjekk('Slett, så Angre: tegningen er tilbake i kartet med PDF-en', App.P.tegninger.length === 1 && !!(ea && ea.bilde && ea.lag && ea.lag._map)
        && !ea.mangler && !/Velg fila på nytt/.test(tekst()), tekst());

      /* OPPRYDDINGEN: bytene som ingen bruker, tas – de som et lagret prosjekt
         eller prosjektet som står oppe bruker, står. `kun` holder den til
         prøvens egne id-er; brukerens filer vurderes ikke. */
      const nyId = () => 'prove-rydd-' + Math.random().toString(36).slice(2);
      const loes = nyId(), lagret = nyId(), oppe = nyId(), fersk = nyId();
      for (const x of [loes, lagret, oppe, fersk]) await Tegningslager.lagre(x, lagPdf(['x']));
      await Lager.lagre(navn + '_kopi', { navn: navn + '_kopi', ip: [], tegninger: [{ id: lagret, navn: 'x.pdf' }] });
      App.P.tegninger.push({ id: oppe, navn: 'x.pdf' });
      const finnes = async x => !!(await Tegningslager.hent(x));
      const ryddet = await TegningUI.ryddLager({ minAlder: 0, kun: [loes, lagret, oppe] });
      this.sjekk('oppryddingen tar bytene ingen bruker', ryddet.join() === loes && !(await finnes(loes)), JSON.stringify(ryddet));
      this.sjekk('og lar bytene et lagret prosjekt bruker stå', await finnes(lagret));
      this.sjekk('og bytene prosjektet som står oppe bruker', await finnes(oppe));
      App.P.tegninger = App.P.tegninger.filter(x => x.id !== oppe);
      this.sjekk('ferske bytene står (en annen fane kan ha dem i et ulagret prosjekt)',
        (await TegningUI.ryddLager({ kun: [fersk] })).length === 0 && await finnes(fersk));
      // usikker: ingenting slettes
      const ekteListe = Lager.liste, ekteHent = Lager.hent;
      try {
        Lager.liste = async () => { throw new Error('lageret svarer ikke'); };
        const r1 = await TegningUI.ryddLager({ minAlder: 0, kun: [fersk] });
        Lager.liste = async () => { Lager._dbSvarte = false; return []; };
        const r2 = await TegningUI.ryddLager({ minAlder: 0, kun: [fersk] });
        Lager.liste = async () => { Lager._dbSvarte = true; return [{ navn: navn + '_kopi' }]; };
        Lager.hent = async () => null;
        const r3 = await TegningUI.ryddLager({ minAlder: 0, kun: [fersk] });
        this.sjekk('når prosjektlisten ikke kan leses, slettes ingenting', r1.length === 0 && r2.length === 0 && r3.length === 0
          && await finnes(fersk), [r1.length, r2.length, r3.length].join());
      } finally { Lager.liste = ekteListe; Lager.hent = ekteHent; }
      await Lager.slett(navn + '_kopi');

      /* LØP: fila er en gammel foreldreløs da kandidatene listes, men legges inn
         på nytt (fersk tidsstempel) mens prosjektlisten leses. Den nye fila skal stå. */
      const lop = nyId();
      fang.ider.add(lop);
      const gamleBytes = lagPdf(['gammel']), nyeBytes = lagPdf(['ny', 'innlagt']);
      await Tegningslager._kjor('readwrite', b => b.put({ id: lop, bytes: new Uint8Array(gamleBytes), lagret: Date.now() - 5000 }));
      let inne = null, slippListe = null;
      const venterListe = new Promise(r => { inne = r; });
      const port = new Promise(r => { slippListe = r; });
      try {
        Lager.liste = async () => { inne(); await port; return ekteListe.call(Lager); };
        const rydding = TegningUI.ryddLager({ minAlder: 1000, kun: [lop] });
        await venterListe;
        await Tegningslager.lagre(lop, nyeBytes);   // legges inn på nytt midt i oppryddingen
        slippListe();
        const r = await rydding;
        const na = await Tegningslager.hent(lop);
        this.sjekk('en fil som legges inn på nytt mens oppryddingen venter, slettes ikke',
          r.length === 0 && !!na && na.length === nyeBytes.length, JSON.stringify(r) + ' ' + (na && na.length));
      } finally { slippListe && slippListe(); Lager.liste = ekteListe; }
      // samme tidsstempel som kandidatlista: slettes, og ikke hvis den er blitt ferskere
      const gl = Date.now() - 5000;
      await Tegningslager._kjor('readwrite', b => b.put({ id: lop, bytes: new Uint8Array(gamleBytes), lagret: gl }));
      this.sjekk('slettHvisUendret: et annet tidsstempel enn det som ble sett, lar fila stå',
        !(await Tegningslager.slettHvisUendret(lop, gl - 1, Date.now() - 1000)) && await finnes(lop));
      this.sjekk('og uendret og gammel fil slettes',
        (await Tegningslager.slettHvisUendret(lop, gl, Date.now() - 1000)) && !(await finnes(lop)));

      // uten tegningshode
      await nyttProsjekt();
      await TegningUI.apneFil(fil(lagPdf(['Situasjonsplan']), 'uten-hode.pdf'));
      this.sjekk('uten målestokk sier panelet fra, og peker på B (C trenger dem også)',
        tekst().includes('Tegningen mangler målestokk eller koordinatsystem – bruk B') && !tekst().includes('bruk B eller C'), tekst());
      const u = App.P.tegninger[0];
      this.sjekk('og tegningen legges i UTM-sonen kartet viser', !!(u && u.plassering) && u.plassering.sys.type === 'UTM'
        && u.plassering.sys.sone === Geo.sone(kart.getCenter().lng), u && JSON.stringify(u.plassering && u.plassering.sys));

      // ikke en PDF
      const foerT = JSON.stringify(App.P.tegninger);
      await TegningUI.apneFil(new File([new Uint8Array([1, 2, 3, 4])], 'ikke.pdf'));
      this.sjekk('en fil som ikke er PDF gir «Fila er ikke en PDF»', tekst().includes('Fila er ikke en PDF'), tekst());
      this.sjekk('og P.tegninger er uendret', JSON.stringify(App.P.tegninger) === foerT);

      // to sider: velg side 2
      const venter = TegningUI.apneFil(fil(lagPdf(['Koordinatsystem=NTM sone 7', 'Målestokk=1:200'], 2), 'to-sider.pdf'));
      let velger = null;
      for (let i = 0; i < 100 && !velger; i++) { await this.vent(50); velger = panel().querySelector('.tegningsidevelger'); }
      this.sjekk('sidevelgeren vises for en PDF med 2 sider', !!velger);
      const side2 = velger && velger.querySelector('[data-side="2"]');
      if (side2) side2.click();
      await venter;
      const s2 = App.P.tegninger[App.P.tegninger.length - 1];
      this.sjekk('side 2 velges og lagres', App.P.tegninger.length === 2 && s2.side === 2 && s2.navn === 'to-sider.pdf'
        && !!(await Tegningslager.hent(s2.id)), s2 && s2.side);

      /* MED EN VEG I KARTET OG «TEGN SENTERLINJE» PÅ.
         Vegens SVG ligger i overlayPane (z 400), over tegningen (z 350), og et
         klikk som slippes utenfor håndtaket går til kartet – der det ble et
         punkt på senterlinja. Hendelsene sendes her dit nettleseren ville sendt
         dem: til elementet under pekeren, og klikket til nærmeste felles forelder. */
      await nyttProsjekt();
      App.velgAnleggstype('veg');
      kart.setView([59.0, 7.6], 17, { animate: false });
      const k0 = kart.getCenter();
      // vegen går tvers gjennom midten av tegningen, og streken er klikkbar
      App.P.ip = [{ lat: k0.lat, lon: k0.lng - 0.004, r: 0 }, { lat: k0.lat, lon: k0.lng + 0.004, r: 0 }];
      App.byggLinje();
      Kart.tegn();
      Kart.settModus('tegn');
      await TegningUI.apneFil(fil(lagPdf(['Koordinatsystem=NTM sone 7', 'Målestokk=1:200']), 'med-veg.pdf'));
      const v = App.P.tegninger[App.P.tegninger.length - 1], ev = TegningUI.tegninger.get(v.id);
      TegningUI.settModus(v.id, 'A');
      const midt = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      const under = p => document.elementFromPoint(p.x, p.y);
      const navnPaa = el => el ? (el.tagName + '.' + (el.getAttribute('class') || '')) : 'ingenting';
      this.sjekk('vegen er tegnet som SVG i kartet', !!kart.getPane('overlayPane').querySelector('svg path'));
      const pi = midt(ev.lag._img), ph = midt(ev.lag._handtak);
      this.sjekk('med en veg i kartet treffer musa tegningen i A', under(pi) === ev.lag._img, navnPaa(under(pi)));
      this.sjekk('og håndtaket', under(ph) === ev.lag._handtak, navnPaa(under(ph)));
      const slipp = (x0, y0, x1, y1) => {
        const ned = under({ x: x0, y: y0 }) || document;
        peker('pointerdown', ned, x0, y0);
        for (let i = 1; i <= 4; i++) {
          const x = x0 + (x1 - x0) * i / 4, y = y0 + (y1 - y0) * i / 4;
          peker('pointermove', under({ x, y }) || document, x, y);
        }
        const opp = under({ x: x1, y: y1 }) || document.body;
        peker('pointerup', opp, x1, y1);
        let felles = ned.nodeType === 1 ? ned : document.body;
        while (felles && !felles.contains(opp)) felles = felles.parentElement;
        (felles || document.body).dispatchEvent(new MouseEvent('click',
          { clientX: x1, clientY: y1, button: 0, detail: 1, bubbles: true, cancelable: true }));
      };
      const ipFoer = App.P.ip.length, th0 = v.plassering.theta;
      slipp(ph.x, ph.y, ph.x + 120, ph.y + 70);
      await this.vent(350);
      const v1 = App.P.tegninger.find(x => x.id === v.id);
      this.sjekk('håndtaket vrir tegningen', Math.abs(v1.plassering.theta - th0) > 0.05, v1.plassering.theta - th0);
      this.sjekk('og slippet legger ikke et punkt på senterlinja', App.P.ip.length === ipFoer, ipFoer + ' → ' + App.P.ip.length);
      const e00 = v1.plassering.e0, pi2 = midt(ev.lag._img);
      slipp(pi2.x, pi2.y, pi2.x + 80, pi2.y + 40);
      await this.vent(350);
      const v2 = App.P.tegninger.find(x => x.id === v.id);
      this.sjekk('å dra bildet flytter tegningen', Math.abs(v2.plassering.e0 - e00) > 1, v2.plassering.e0 - e00);
      this.sjekk('og legger ikke et punkt på senterlinja', App.P.ip.length === ipFoer, ipFoer + ' → ' + App.P.ip.length);
      TegningUI.settModus(v.id, null);
      this.sjekk('utenfor A går musa gjennom tegningen til kartet', under(pi) !== ev.lag._img, navnPaa(under(pi)));

      /* ET VERKTØY I KARTET SLÅR AV A. Står A på og man velger «Tegn
         senterlinje», skal klikket over tegningen bli et punkt – ikke gå til
         tegningen som ligger over kartet. */
      TegningUI.settModus(v.id, 'A');
      const vegY = (() => { const q = kart.latLngToContainerPoint(k0), r = kart.getContainer().getBoundingClientRect(); return r.top + q.y; })();
      const mi = midt(ev.lag._img);
      const pA = [[0, -50], [0, 50], [-60, -50], [60, 50], [60, -50], [-60, 50], [0, -90], [0, 90]]
        .map(([dx, dy]) => ({ x: mi.x + dx, y: mi.y + dy }))
        .find(p => under(p) === ev.lag._img && Math.abs(p.y - vegY) > 20);
      this.sjekk('kontroll: i A fanger tegningen musa', !!pA, pA ? '' : 'fant ikke et punkt på tegningen utenfor vegen');
      Kart.settModus('tegn');
      const ruta = kart.getPane('tegning');
      this.sjekk('å velge «Tegn senterlinje» slår av A', ev.modus === null && !ev.lag._img.classList.contains('dragbar')
        && ruta.style.pointerEvents === 'none' && String(ruta.style.zIndex) === '350',
        ev.modus + ', ' + ruta.style.pointerEvents + ', z ' + ruta.style.zIndex);
      if (pA) {
        const ipA = App.P.ip.length, mal = under(pA) || kart.getContainer();
        this.sjekk('og tegningen fanger ikke musa lenger', mal !== ev.lag._img, navnPaa(mal));
        mal.dispatchEvent(new MouseEvent('click', { clientX: pA.x, clientY: pA.y, button: 0, detail: 1, bubbles: true, cancelable: true }));
        await this.vent(350);
        this.sjekk('og et kartklikk over tegningen legger et punkt på senterlinja', App.P.ip.length === ipA + 1, ipA + ' → ' + App.P.ip.length);
      }
    } catch (e) {
      this.sjekk('tegningsprøven A kom seg gjennom', false, e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      App.visLagretMerke = ekteVis; TegningPdf.slipp = ekteSlipp;
      TegningKart.hentKommunenummer = nett.knr; TegningKart.hentEiendom = nett.eiendom;
      if (typeof TegningUI !== 'undefined') TegningUI._sok = nett.sok;
      try {
        for (const t of (App.P.tegninger || [])) await Tegningslager.slett(t.id);
        await Lager.slett(navn); await Lager.slett(navn + '_kopi');
      } catch (e) { /* ryddet fra før */ }
      await fang.rydd();
      App.P = JSON.parse(foer);
      // `App.apne` skrev prøvenavnet i feltet; det er brukerens prosjekt som står oppe igjen
      document.getElementById('prosjektnavn').value = App.P.navn;
      if (typeof TegningUI !== 'undefined') try { await TegningUI.vis(App.P); } catch (e) { /* tegnes ved neste åpning */ }
      Kart.settModus(modusFoer);
      App.byggLinje();
      Kart.tegn();
      kart.setView(utsnitt.c, utsnitt.z, { animate: false });
    }
  },

  /**
   * B – To punkter. Arkpunktene og kartpunktene klikkes programmatisk
   * (`_klikkArk`, `_klikkKart`), og noen ganger med ekte hendelser: kartklikk
   * på kartet, trykk med berøringspeker i lupa, Esc på dokumentet.
   */
  async tegningB() {
    const foer = JSON.stringify(App.P);
    const kart = Kart.kart, utsnitt = { c: kart.getCenter(), z: kart.getZoom() }, modusFoer = Kart.modus;
    const navn = '__test_tegning_b_' + Date.now();
    const PT = 0.0254 / 72, B = 1190, H = 842, GRAD = Math.PI / 180;
    const nett = { knr: TegningKart.hentKommunenummer, eiendom: TegningKart.hentEiendom, sok: TegningUI && TegningUI._sok };
    const ingenNett = async () => { throw new Error('ingen nett i prøven'); };
    const fil = (bytes, n) => new File([bytes], n, { type: 'application/pdf' });
    const panel = () => document.getElementById('tegningpanel');
    const tekst = () => (panel() ? panel().textContent : '');
    const nyttProsjekt = async () => { App.P = App.nyttProsjekt(); App.P.navn = navn; await TegningUI.vis(App.P); };
    const ll = (sys, p) => { const g = Geo.fraPlan(p.e, p.n, sys); return { lat: g.lat, lng: g.lon }; };
    const fang = this._fangTegningsider();
    try {
      TegningKart.hentKommunenummer = ingenNett; TegningKart.hentEiendom = ingenNett; TegningUI._sok = ingenNett;
      await nyttProsjekt();
      kart.setView([59.0, 7.6], 17, { animate: false });
      const pdf = this.lagTestPdf({ sider: [{ bredde: B, hoyde: H, tekst: ['Koordinatsystem=NTM sone 7', 'Målestokk=1:200'],
        lag: [{ navn: 'C-Ledning', tykkelse: 3, linjer: [[[200, 200], [990, 200], [990, 640], [200, 640], [200, 200]]] }] }] });
      await TegningUI.apneFil(fil(pdf, 'prove-b.pdf'));
      const t = () => App.P.tegninger[0];
      if (!t() || !t().plassering) throw new Error('tegningen ble ikke plassert');
      const id = t().id, sys = t().plassering.sys;
      this.sjekk('TegningUI.toPunkt finnes', typeof TegningUI.toPunkt === 'function');
      const start = JSON.stringify(t().plassering);
      const a1 = { u: 300, v: 200 }, a2 = { u: 900, v: 600 };

      // fasit: plassert 20 m bort og vridd 0,4°
      const fasit = Object.assign({}, t().plassering,
        { e0: t().plassering.e0 + 14, n0: t().plassering.n0 + 14.14, theta: t().plassering.theta + 0.4 * GRAD });
      const q1 = ll(sys, Tegning.planFraArk(fasit, a1.u, a1.v)), q2 = ll(sys, Tegning.planFraArk(fasit, a2.u, a2.v));
      TegningUI.settModus(id, 'B');
      this.sjekk('B åpner lupa #tegningLupe', !!document.getElementById('tegningLupe'));
      this.sjekk('panelet ber om arkpunkt 1', /punkt 1 på tegningen/i.test(tekst()), tekst());
      this.sjekk('et kartklikk før arkpunktene er tatt telles ikke', TegningUI._klikkKart(q1) === false);
      TegningUI._klikkArk(a1.u, a1.v);
      TegningUI._klikkArk(a2.u, a2.v);
      this.sjekk('to merker i lupa', document.querySelectorAll('#tegningLupe .tegningmerke').length === 2,
        document.querySelectorAll('#tegningLupe .tegningmerke').length);
      this.sjekk('panelet ber om kartpunkt 1', /punkt 1 i kartet/i.test(tekst()), tekst());
      TegningUI._klikkKart(q1);
      this.sjekk('et merke i kartet etter kartpunkt 1', document.querySelectorAll('.leaflet-marker-pane .tegningmerke').length === 1);
      TegningUI._klikkKart(q2);
      const p = t().plassering;
      this.sjekk('plasseringen treffer fasiten i e0 (0,05 m)', Math.abs(p.e0 - fasit.e0) <= 0.05, p.e0 - fasit.e0);
      this.sjekk('og i n0 (0,05 m)', Math.abs(p.n0 - fasit.n0) <= 0.05, p.n0 - fasit.n0);
      this.sjekk('og i theta (0,01°)', Math.abs(p.theta - fasit.theta) <= 0.01 * GRAD, (p.theta - fasit.theta) / GRAD);
      this.sjekk('og skalaen', Math.abs(p.s / fasit.s - 1) < 1e-6, p.s / fasit.s);
      this.sjekk('systemet beholdes', JSON.stringify(p.sys) === JSON.stringify(sys));
      this.sjekk('lupa og kartmerkene er borte etterpå', !document.getElementById('tegningLupe')
        && !document.querySelector('.leaflet-marker-pane .tegningmerke') && TegningUI._b === null);
      this.sjekk('ingen advarsel ved riktig skala', !/sjekk punktene/.test(tekst()), tekst());
      this.sjekk('laget ligger der den nye plasseringen sier', (() => {
        const e = TegningUI.tegninger.get(id), h = Tegning.hjorner(p, B, H);
        return Math.abs(e.lag._hjorner[0].lat - h[0].lat) < 1e-9 && Math.abs(e.lag._hjorner[2].lon - h[2].lon) < 1e-9;
      })());
      this.sjekk('kilden er to punkter', t().omtrentFra === 'punkter' && /to punkter/.test(tekst()), t().omtrentFra);

      // 1:207 gir advarselen, og plasseringen brukes likevel
      const skalert = Object.assign({}, fasit, { s: PT * 207 });
      const b1 = ll(sys, Tegning.planFraArk(skalert, a1.u, a1.v)), b2 = ll(sys, Tegning.planFraArk(skalert, a2.u, a2.v));
      TegningUI.settModus(id, 'B');
      TegningUI._klikkArk(a1.u, a1.v); TegningUI._klikkArk(a2.u, a2.v); TegningUI._klikkKart(b1); TegningUI._klikkKart(b2);
      this.sjekk('1:207 gir advarselsteksten nøyaktig',
        tekst().includes('Punktene gir 1:207, tegningen sier 1:200 – sjekk punktene'), tekst());
      this.sjekk('og plasseringen brukes likevel', Math.abs(t().plassering.s / skalert.s - 1) < 1e-6, t().plassering.s / skalert.s);

      // Esc midt i klikkingen
      const f2 = JSON.stringify(t().plassering);
      TegningUI.settModus(id, 'B');
      TegningUI._klikkArk(a1.u, a1.v); TegningUI._klikkArk(a2.u, a2.v); TegningUI._klikkKart(q1);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      this.sjekk('Esc lar plasseringen stå', JSON.stringify(t().plassering) === f2);
      this.sjekk('og tar bort lupa, kartmerkene og tilstanden', !document.getElementById('tegningLupe')
        && !document.querySelector('.leaflet-marker-pane .tegningmerke') && TegningUI._b === null);
      this.sjekk('og modusknappen slippes opp', TegningUI.tegninger.get(id).modus === null);
      this.sjekk('et kartklikk etter Esc telles ikke', TegningUI._klikkKart(q2) === false && JSON.stringify(t().plassering) === f2);

      // for tette punkter
      TegningUI.settModus(id, 'B');
      TegningUI._klikkArk(a1.u, a1.v); TegningUI._klikkArk(a1.u + 1, a1.v); TegningUI._klikkKart(q1); TegningUI._klikkKart(q2);
      this.sjekk('to arkpunkter under 1 mm fra hverandre gir «for tett»',
        tekst().includes('Punktene ligger for tett – velg to punkter langt fra hverandre'), tekst());
      this.sjekk('og den gamle plasseringen står', JSON.stringify(t().plassering) === f2);
      TegningUI.settModus(id, 'B');
      TegningUI._klikkArk(a1.u, a1.v); TegningUI._klikkArk(a2.u, a2.v); TegningUI._klikkKart(q1); TegningUI._klikkKart({ lat: q1.lat, lng: q1.lng });
      this.sjekk('to like kartpunkter gir «for tett»', tekst().includes('Punktene ligger for tett') && JSON.stringify(t().plassering) === f2, tekst());

      // trykk med berøring i lupa
      TegningUI.settModus(id, 'B');
      const vindu = document.querySelector('#tegningLupe .tegningLupevindu');
      const vr = vindu.getBoundingClientRect(), vx = vr.left + vr.width / 2, vy = vr.top + vr.height / 2;
      const tr = (type, x, y) => vindu.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true,
        clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
      tr('pointerdown', vx, vy); tr('pointerup', vx, vy);
      this.sjekk('et trykk med berøringspeker i lupa gir arkpunkt 1', !!TegningUI._b && TegningUI._b.a.length === 1,
        TegningUI._b && TegningUI._b.a.length);
      const sv = TegningUI._b && TegningUI._b.a[0];
      this.sjekk('og det ligger midt i lupa (±1 arkpunkt ved sentrum)', !!sv && Math.abs(sv.u - B / 2) <= (B / vr.width) * 2 + 1
        && Math.abs(sv.v - H / 2) <= (H / vr.height) * 2 + 1, sv && (sv.u + ',' + sv.v));
      // zoom med hjulet skal gi flere piksler per arkpunkt
      const k0 = TegningUI._b.vis.k;
      vindu.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, clientX: vx, clientY: vy, bubbles: true, cancelable: true }));
      this.sjekk('hjulet zoomer lupa inn', TegningUI._b.vis.k > k0, k0 + ' → ' + TegningUI._b.vis.k);
      TegningUI.settModus(id, null);
      this.sjekk('å slå av modusen midt i klikkingen rydder', !document.getElementById('tegningLupe') && TegningUI._b === null);

      /* TEGN SENTERLINJE PÅ, OG FIRE KLIKK FOR B. Kartklikkene i B skal aldri
         nå andre verktøy – tegningen endrer ikke beregningen. */
      App.velgAnleggstype('veg');
      App.P.ip = [{ lat: 59.0, lon: 7.59, r: 0 }, { lat: 59.0, lon: 7.61, r: 0 }];
      App.byggLinje(); Kart.tegn();
      Kart.settModus('tegn');
      const tomt = () => { const r = kart.getContainer().getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.3 }; };
      const klikkPa = (x, y, paKart) => {
        const mal = (!paKart && document.elementFromPoint(x, y)) || kart.getContainer();
        mal.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, button: 0, detail: 1, bubbles: true, cancelable: true }));
      };
      const ip0 = App.P.ip.length;
      klikkPa(tomt().x, tomt().y, true);
      await this.vent(350);
      this.sjekk('kontroll: et vanlig kartklikk i «tegn» legger et punkt', App.P.ip.length === ip0 + 1, ip0 + ' → ' + App.P.ip.length);
      App.P.ip = App.P.ip.slice(0, ip0);
      const ipFoer = App.P.ip.length, f3 = JSON.stringify(t().plassering);
      TegningUI.settModus(id, 'B');
      TegningUI._klikkArk(a1.u, a1.v);
      TegningUI._klikkArk(a2.u, a2.v);
      const pek = c => { const q = kart.latLngToContainerPoint([c.lat, c.lng]), r = kart.getContainer().getBoundingClientRect();
        return { x: r.left + q.x, y: r.top + q.y }; };
      // kartpunktene klikkes med ekte klikk på kartet, og kartet er det som tar imot dem
      const c = kart.getCenter();
      const s1 = { lat: c.lat, lng: c.lng - 0.0003 }, s2 = { lat: c.lat + 0.0003, lng: c.lng + 0.0003 };
      for (const s of [s1, s2]) { const q = pek(s); klikkPa(q.x, q.y, true); await this.vent(30); }
      await this.vent(350);
      this.sjekk('fire klikk for B lar senterlinja stå uendret', App.P.ip.length === ipFoer, ipFoer + ' → ' + App.P.ip.length);
      this.sjekk('men kartklikkene telte: plasseringen er byttet', JSON.stringify(t().plassering) !== f3);
      this.sjekk('og senterlinja virker igjen etterpå', await (async () => {
        const n = App.P.ip.length; klikkPa(tomt().x, tomt().y, true); await this.vent(350); const ok = App.P.ip.length === n + 1;
        App.P.ip = App.P.ip.slice(0, n); return ok; })());
      // Esc gir kartklikkene tilbake til verktøyet
      TegningUI.settModus(id, 'B');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      this.sjekk('Kart-modusen er «tegn» også etter Esc i B', Kart.modus === 'tegn', Kart.modus);
      const n2 = App.P.ip.length;
      klikkPa(tomt().x, tomt().y, true);
      await this.vent(350);
      this.sjekk('og etter Esc går klikkene til verktøyet igjen', App.P.ip.length === n2 + 1, n2 + ' → ' + App.P.ip.length);
    } catch (e) {
      this.sjekk('tegningsprøven B kom seg gjennom', false, e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      TegningKart.hentKommunenummer = nett.knr; TegningKart.hentEiendom = nett.eiendom;
      if (typeof TegningUI !== 'undefined') { TegningUI._sok = nett.sok; try { TegningUI.settModus((App.P.tegninger[0] || {}).id, null); } catch (e) { /* ingen */ } }
      try {
        for (const t of (App.P.tegninger || [])) await Tegningslager.slett(t.id);
        await Lager.slett(navn);
      } catch (e) { /* ryddet fra før */ }
      await fang.rydd();
      App.P = JSON.parse(foer);
      document.getElementById('prosjektnavn').value = App.P.navn;
      if (typeof TegningUI !== 'undefined') try { await TegningUI.vis(App.P); } catch (e) { /* tegnes ved neste åpning */ }
      Kart.settModus(modusFoer);
      App.byggLinje();
      Kart.tegn();
      kart.setView(utsnitt.c, utsnitt.z, { animate: false });
    }
  },

  /**
   * C – Automatisk: grunnkartlagene i tegningen (bygninger og veger) matches
   * mot kartdata. En oppdiktet by (12 hus, 3 veger) i NTM sone 7; kartdataene
   * sprøytes inn med `TegningUI._kartdata`, og TegningKart-hentingen er byttet
   * ut med noe som kaster – prøven bruker aldri nett utover PDF-leseren.
   */
  async tegningC() {
    const foer = JSON.stringify(App.P);
    const kart = Kart.kart, utsnitt = { c: kart.getCenter(), z: kart.getZoom() }, modusFoer = Kart.modus;
    const navn = '__test_tegning_c_' + Date.now();
    const B = 2384, H = 1684, GRAD = Math.PI / 180;          // A1 liggende; 1:200 gir 168 × 119 m
    const nett = { knr: TegningKart.hentKommunenummer, eiendom: TegningKart.hentEiendom, veger: TegningKart.hentVeger,
      bygninger: TegningKart.hentBygninger, sok: TegningUI && TegningUI._sok, kartdata: TegningUI && TegningUI._kartdata,
      nyWorker: TegningUI && TegningUI._nyWorker };
    const ingenNett = async () => { throw new Error('ingen nett i prøven'); };
    const fil = (bytes, n) => new File([bytes], n, { type: 'application/pdf' });
    const panel = () => document.getElementById('tegningpanel');
    const tekst = () => (panel() ? panel().textContent : '');
    const nyttProsjekt = async () => { App.P = App.nyttProsjekt(); App.P.navn = navn; await TegningUI.vis(App.P); };
    const hode = ['Koordinatsystem=NTM sone 7', 'Målestokk=1:200'];
    const sys = Tegning.lesHode(hode).sys;
    const midt = Geo.tilPlan(59.0, 7.6, sys);
    const fasit = Tegning.nyPlassering(sys, 200, B, H, midt.x, midt.y);

    // Byen i meter fra fasitens midtpunkt (x øst, y nord)
    let fro = 20261125;
    const rnd = () => { fro = (fro * 1103515245 + 12345) % 2147483648; return fro / 2147483648; };
    const hus = [], veger = [];
    for (let i = 0; i < 12; i++) {
      const cx = -60 + (i % 4) * 38 + rnd() * 8, cy = -38 + Math.floor(i / 4) * 34 + rnd() * 8;
      const b = 8 + rnd() * 8, h = 6 + rnd() * 6, v = (rnd() - 0.5) * 0.6, c = Math.cos(v), s = Math.sin(v);
      hus.push([[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, h / 2], [-b / 2, h / 2], [-b / 2, -h / 2]]
        .map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c })));
    }
    veger.push([[-80, -17], [-20, -15], [30, -19], [80, -13]].map(([x, y]) => ({ x, y })));
    veger.push([[-22, -55], [-19, 0], [-25, 55]].map(([x, y]) => ({ x, y })));
    veger.push([[40, 55], [52, 22], [72, 8], [84, 2]].map(([x, y]) => ({ x, y })));
    const iArk = l => l.map(p => { const a = Tegning.arkFraPlan(fasit, midt.x + p.x, midt.y + p.y); return [a.u, a.v]; });
    const iGrader = l => l.map(p => { const g = Geo.fraPlan(midt.x + p.x, midt.y + p.y, sys); return { lat: g.lat, lon: g.lon }; });
    const kartdata = { veger: veger.map(iGrader), bygninger: hus.map(iGrader) };
    const spurt = [];
    const gi = async bg => { spurt.push(bg); return { veger: kartdata.veger, bygninger: kartdata.bygninger }; };
    const pdfBy = this.lagTestPdf({ sider: [{ bredde: B, hoyde: H, tekst: hode, lag: [
      { navn: 'X|K--DI---05010--Bygning', linjer: hus.map(iArk) },
      { navn: 'X|K--DI---051--Veglenke', linjer: veger.map(iArk) },
      { navn: 'C-Ledning', linjer: [[[300, 300], [2000, 1400]]] }       // ikke grunnkart, skal ikke være med
    ] }] });
    const t = () => App.P.tegninger[0];
    const avFasit = () => Math.hypot(t().plassering.e0 - fasit.e0, t().plassering.n0 - fasit.n0);
    // flytter tegningen som et drag i A (de, dn i meter)
    const dra = (de, dn) => {
      const pl = t().plassering, c = Geo.fraPlan(pl.e0, pl.n0, pl.sys), q = Geo.fraPlan(pl.e0 + de, pl.n0 + dn, pl.sys);
      TegningUI._flytt(t().id, q.lat - c.lat, q.lon - c.lon, true);
    };
    const cKnapp = () => Array.from(panel().querySelectorAll('button')).find(b => b.textContent === 'C – Automatisk');
    const falsk = svar => () => ({ onmessage: null, onerror: null, avsluttet: false,
      postMessage(d) { setTimeout(() => svar(this, d), 0); }, terminate() { this.avsluttet = true; } });
    const fang = this._fangTegningsider();
    try {
      TegningKart.hentKommunenummer = ingenNett; TegningKart.hentEiendom = ingenNett; TegningUI._sok = ingenNett;
      TegningKart.hentVeger = ingenNett; TegningKart.hentBygninger = ingenNett;
      this.sjekk('TegningUI.automatisk finnes', typeof TegningUI.automatisk === 'function');
      await nyttProsjekt();
      kart.setView([59.0, 7.6], 17, { animate: false });
      await TegningUI.apneFil(fil(pdfBy, 'prove-c.pdf'));
      if (!t() || !t().plassering) throw new Error('tegningen ble ikke plassert');
      const id = t().id;
      t().plassering = Object.assign({}, fasit);
      TegningUI._tegnLag(id);
      TegningUI._kartdata = gi;

      // midten av kartet er ingen omtrentlig plassering
      this.sjekk('kilden er midten av kartet', t().omtrentFra === 'kart', t().omtrentFra);
      const p0 = JSON.stringify(t().plassering);
      const r0 = await TegningUI.automatisk(id);
      this.sjekk('omtrentFra = kart gir dra-meldingen', tekst().includes('Dra tegningen omtrent på plass først, så finner C resten'), tekst());
      this.sjekk('og plasseringen er uendret', JSON.stringify(t().plassering) === p0);
      this.sjekk('og ingen kartdata blir hentet', spurt.length === 0 && r0 && r0.kvalitet == null, spurt.length);

      // dratt 40 m bort: C finner fasiten
      dra(28.28, -28.28);
      this.sjekk('tegningen er dratt 40 m bort', Math.abs(avFasit() - 40) < 0.1 && t().omtrentFra === 'dratt',
        avFasit().toFixed(2) + ' m, ' + t().omtrentFra);
      const t0 = performance.now();
      const lop = TegningUI.automatisk(id);
      this.sjekk('knappen C er låst mens søket går', !!cKnapp() && cKnapp().disabled);
      this.sjekk('framdriftslinja «Leter …» vises', tekst().includes('Leter …') && !!panel().querySelector('progress'), tekst());
      const r2 = await TegningUI.automatisk(id);
      this.sjekk('C en gang til mens søket går, starter ikke et nytt søk', r2 && r2.kvalitet == null);
      const r = await lop;
      const tid = ((performance.now() - t0) / 1000).toFixed(1);
      const p = t().plassering;
      this.sjekk('C gir «God»', r.kvalitet === 'God' && t().kvalitet === 'God', r.kvalitet + ' / ' + t().kvalitet + ' (' + tid + ' s)');
      this.sjekk('midtpunktet treffer fasiten innenfor 0,5 m', avFasit() <= 0.5, avFasit().toFixed(3) + ' m');
      /* Punktene kommer fra et lerret på 0,5 m per piksel. På et ark som er
         168 m bredt flytter ±0,2° strekene mindre enn rasteret skiller, så
         vridningen kan lande ≈ 0,12° unna (0,18 m ute ved kanten av arket).
         Det er oppløsningen, ikke en feil i matcheren.
         Grensen her er derfor 0,25°, ikke Node-prøvens 0,05°. */
      this.sjekk('og vridningen innenfor 0,25°', Math.abs(p.theta - fasit.theta) <= 0.25 * GRAD, (p.theta / GRAD).toFixed(3) + '°');
      this.sjekk('skalaen og systemet står', p.s === fasit.s && JSON.stringify(p.sys) === JSON.stringify(sys));
      this.sjekk('merket «God» vises', !!panel().querySelector('.tegningkvalitet.god'), tekst());
      this.sjekk('knappen C er åpen igjen, og workeren er borte', !!cKnapp() && !cKnapp().disabled && TegningUI._c === null);
      this.sjekk('laget ligger der den nye plasseringen sier', (() => {
        const e = TegningUI.tegninger.get(id), h = Tegning.hjorner(p, B, H);
        return Math.abs(e.lag._hjorner[0].lat - h[0].lat) < 1e-9 && Math.abs(e.lag._hjorner[2].lon - h[2].lon) < 1e-9;
      })());
      const bg = spurt[0] || {};
      this.sjekk('kartdataene blir spurt med en bbox i grader, og ikke noe mer', spurt.length === 1
        && Object.keys(bg).sort().join() === 'maxLat,maxLon,minLat,minLon' && Object.values(bg).every(x => typeof x === 'number'),
        JSON.stringify(bg));
      const hj = [Geo.tilPlan(bg.minLat, bg.minLon, sys), Geo.tilPlan(bg.maxLat, bg.maxLon, sys)];
      this.sjekk('bboxen dekker fasiten og er høyst 2 × 2 km', hj[0].x < fasit.e0 && hj[1].x > fasit.e0 && hj[0].y < fasit.n0
        && hj[1].y > fasit.n0 && hj[1].x - hj[0].x <= 2010 && hj[1].y - hj[0].y <= 2010,
        Math.round(hj[1].x - hj[0].x) + ' × ' + Math.round(hj[1].y - hj[0].y) + ' m');
      await App.angre();
      await TegningUI.klar;
      this.sjekk('angre legger tegningen tilbake der den var dratt, uten merke', Math.abs(avFasit() - 40) < 0.1 && !t().kvalitet,
        avFasit().toFixed(2) + ' m, ' + t().kvalitet);

      // å dra etterpå tar bort merket; kartdata som ikke svarer
      dra(-30, 20);
      this.sjekk('å dra tar bort merket', !t().kvalitet && !panel().querySelector('.tegningkvalitet'), t().kvalitet);
      const p3 = JSON.stringify(t().plassering);
      TegningUI._kartdata = async () => { throw new Error('nede'); };
      const r3 = await TegningUI.automatisk(id);
      this.sjekk('kartdata som kaster gir «Fant ikke – kartdataene svarte ikke»',
        tekst().includes('Fant ikke – kartdataene svarte ikke') && r3.kvalitet == null, tekst());
      this.sjekk('og plasseringen er uendret', JSON.stringify(t().plassering) === p3);
      this.sjekk('og knappen C er åpen igjen', !!cKnapp() && !cKnapp().disabled && TegningUI._c === null);

      /* Bare én kilde svarer (TegningKart-grenen, uten nett). Da tegnes bare
         tegningens lag av samme slag til punkter; ellers teller hver strek fra
         de andre lagene som en bom, og et riktig treff ender som «Fant ikke». */
      TegningUI._kartdata = null;
      TegningKart.hentBygninger = async () => kartdata.bygninger;
      const r4 = await TegningUI.automatisk(id);
      this.sjekk('når vegene feiler, brukes bygningene og gir «God»', r4.kvalitet === 'God' && avFasit() <= 0.5,
        r4.kvalitet + ', ' + avFasit().toFixed(3) + ' m');
      TegningKart.hentBygninger = ingenNett;
      dra(25, -20);
      TegningKart.hentVeger = async () => kartdata.veger;
      const r5 = await TegningUI.automatisk(id);
      this.sjekk('når bygningene feiler, brukes vegene og gir «God»', r5.kvalitet === 'God' && avFasit() <= 0.5,
        r5.kvalitet + ', ' + avFasit().toFixed(3) + ' m');
      TegningKart.hentVeger = ingenNett;
      TegningUI._kartdata = gi;

      // svarene fra workeren: Usikker, Fant ikke og feil (en falsk worker)
      dra(4, 3);
      const pU = Object.assign({}, t().plassering);
      TegningUI._nyWorker = falsk(w => w.onmessage({ data: { svar:
        { e: pU.e0 + 3, n: pU.n0 - 2, theta: pU.theta, beste: 1.8, nestBeste: 2, kvalitet: 'Usikker' } } }));
      const rU = await TegningUI.automatisk(id);
      this.sjekk('«Usikker» setter plasseringen', rU.kvalitet === 'Usikker' && t().kvalitet === 'Usikker'
        && Math.abs(t().plassering.e0 - pU.e0 - 3) < 1e-9 && Math.abs(t().plassering.n0 - pU.n0 + 2) < 1e-9, rU.kvalitet);
      this.sjekk('og ber brukeren sjekke', tekst().includes('Usikker – sjekk at tegningen ligger riktig, eller finjuster med B')
        && !!panel().querySelector('.tegningkvalitet.usikker'), tekst());
      dra(5, 5);
      const pF = JSON.stringify(t().plassering);
      TegningUI._nyWorker = falsk(w => w.onmessage({ data: { svar: { e: 1, n: 2, theta: 0, beste: 4, nestBeste: 4, kvalitet: 'Fant ikke' } } }));
      const rF = await TegningUI.automatisk(id);
      this.sjekk('«Fant ikke» lar plasseringen stå', rF.kvalitet === 'Fant ikke' && JSON.stringify(t().plassering) === pF);
      this.sjekk('og merket «Fant ikke» vises', t().kvalitet === 'Fant ikke' && !!panel().querySelector('.tegningkvalitet.fantikke'), tekst());
      let fw = null;
      TegningUI._nyWorker = falsk(w => { fw = w; w.onerror({ message: 'krasj', preventDefault() {} }); });
      const rE = await TegningUI.automatisk(id);
      this.sjekk('en worker som feiler gir «Fant ikke – …»', /Fant ikke – /.test(tekst()) && rE.kvalitet == null, tekst());
      this.sjekk('og plasseringen står, og workeren er avsluttet', JSON.stringify(t().plassering) === pF && !!fw && fw.avsluttet
        && TegningUI._c === null);
      TegningUI._nyWorker = falsk(w => w.onmessage({ data: { feil: 'tomt minne' } }));
      await TegningUI.automatisk(id);
      this.sjekk('en feilmelding fra workeren gir «Fant ikke – …»', tekst().includes('Fant ikke – søket feilet (tomt minne)')
        && JSON.stringify(t().plassering) === pF, tekst());

      // å åpne prosjektet på nytt og å slette tegningen avslutter et søk som går
      let ventende = null;
      TegningUI._nyWorker = () => (ventende = { onmessage: null, onerror: null, avsluttet: false, postMessage() {}, terminate() { this.avsluttet = true; } });
      const lopV = TegningUI.automatisk(id);
      for (let i = 0; i < 200 && !ventende; i++) await this.vent(20);
      await TegningUI.vis(App.P);
      const rV = await lopV;
      this.sjekk('å åpne et prosjekt mens C leter, avslutter workeren', !!ventende && ventende.avsluttet && rV.kvalitet == null
        && TegningUI._c === null && JSON.stringify(t().plassering) === pF);
      ventende = null;
      const lopS = TegningUI.automatisk(id);
      for (let i = 0; i < 200 && !ventende; i++) await this.vent(20);
      await TegningUI.slett(id);
      const rS = await lopS;
      this.sjekk('å slette tegningen mens C leter, avslutter workeren', !!ventende && ventende.avsluttet && rS.kvalitet == null
        && TegningUI._c === null);
      TegningUI._nyWorker = nett.nyWorker;

      /* En tegning slik FKB kommer ut av AutoCAD: bygningslaget (05010) har bare
         et lite merke midt i hvert hus, omrisset ligger på takkanten (05014), og
         bygningslinjene er vegger inne i husene. I tillegg har tegningen en lang
         privat veg som ikke finnes i kartdataene. Med bygningslaget alene og vegene
         blandet inn bommet C; takkanten og husene først gir «God». */
      await nyttProsjekt();
      const merker = hus.map(h => { const x = (h[0].x + h[2].x) / 2, y = (h[0].y + h[2].y) / 2;
        return [{ x: x - 0.4, y }, { x: x + 0.4, y }]; });
      const vegger = hus.map(h => [{ x: (h[0].x + h[1].x) / 2, y: (h[0].y + h[1].y) / 2 }, { x: (h[2].x + h[3].x) / 2, y: (h[2].y + h[3].y) / 2 }]);
      const privat = [[-78, 52], [-55, 30], [-48, 4], [-60, -30], [-45, -50], [-5, -54], [30, -40], [62, -50]].map(([x, y]) => ({ x, y }));
      await TegningUI.apneFil(fil(this.lagTestPdf({ sider: [{ bredde: B, hoyde: H, tekst: hode, lag: [
        { navn: 'X|K--DI---05010--Bygning', linjer: merker.map(iArk) },
        { navn: 'X|K--DI---05014--Takkant', linjer: hus.map(iArk) },
        { navn: 'X|K--DI---05080--Bygningslinje', linjer: vegger.map(iArk) },
        { navn: 'X|K--DI---051--Veglenke', linjer: veger.concat([privat]).map(iArk) }
      ] }] }), 'fkb.pdf'));
      t().plassering = Object.assign({}, fasit);
      TegningUI._tegnLag(t().id);
      dra(21, -14);
      TegningUI._kartdata = gi;
      const rK = await TegningUI.automatisk(t().id);
      this.sjekk('FKB-tegning (takkant, privat veg): C gir «God» på fasiten', rK.kvalitet === 'God' && avFasit() <= 0.5,
        rK.kvalitet + ', ' + avFasit().toFixed(3) + ' m');
      await Tegningslager.slett(t().id);       // prosjektet byttes straks; bytene skal ikke bli liggende

      // uten koordinatsystem i tegningshodet
      await nyttProsjekt();
      await TegningUI.apneFil(fil(this.lagTestPdf({ sider: [{ bredde: B, hoyde: H, tekst: ['Målestokk=1:200'],
        lag: [{ navn: 'X|K--DI---05010--Bygning', linjer: hus.map(iArk) }] }] }), 'uten-sys.pdf'));
      dra(10, 0);
      const pS = JSON.stringify(t().plassering), nSpurt = spurt.length;
      await TegningUI.automatisk(t().id);
      this.sjekk('uten koordinatsystem: meldingen sier det', tekst().includes('Tegningen mangler koordinatsystem – bruk A eller B'), tekst());
      this.sjekk('og plasseringen står', JSON.stringify(t().plassering) === pS && spurt.length === nSpurt);

      // uten lag med bygninger eller veger
      await nyttProsjekt();
      await TegningUI.apneFil(fil(this.lagTestPdf({ sider: [{ bredde: B, hoyde: H, tekst: hode,
        lag: [{ navn: 'C-Ledning', linjer: hus.map(iArk) }] }] }), 'uten-grunnkart.pdf'));
      dra(10, 0);
      const pL = JSON.stringify(t().plassering);
      const rL = await TegningUI.automatisk(t().id);
      this.sjekk('uten grunnkartlag: meldingen om manglende lag',
        tekst().includes('Tegningen har ingen lag med bygninger eller veger – bruk A eller B') && rL.kvalitet == null, tekst());
      this.sjekk('og plasseringen står, uten at kartdata hentes', JSON.stringify(t().plassering) === pL && spurt.length === nSpurt);
      this.sjekk('og knappen C er åpen igjen', !!cKnapp() && !cKnapp().disabled && TegningUI._c === null);
    } catch (e) {
      this.sjekk('tegningsprøven C kom seg gjennom', false, e.message + ' — ' + (e.stack || '').split('\n')[1]);
    } finally {
      TegningKart.hentKommunenummer = nett.knr; TegningKart.hentEiendom = nett.eiendom;
      TegningKart.hentVeger = nett.veger; TegningKart.hentBygninger = nett.bygninger;
      if (typeof TegningUI !== 'undefined') {
        if (TegningUI._cAvbryt) TegningUI._cAvbryt();
        TegningUI._sok = nett.sok; TegningUI._kartdata = nett.kartdata || null; TegningUI._nyWorker = nett.nyWorker;
      }
      try {
        for (const x of (App.P.tegninger || [])) await Tegningslager.slett(x.id);
        await Lager.slett(navn);
      } catch (e) { /* ryddet fra før */ }
      await fang.rydd();
      App.P = JSON.parse(foer);
      document.getElementById('prosjektnavn').value = App.P.navn;
      if (typeof TegningUI !== 'undefined') try { await TegningUI.vis(App.P); } catch (e) { /* tegnes ved neste åpning */ }
      Kart.settModus(modusFoer);
      App.byggLinje();
      Kart.tegn();
      kart.setView(utsnitt.c, utsnitt.z, { animate: false });
    }
  },

  async tomt() {
    const foer = JSON.stringify(App.P);

    /* ================================================================
       SONEN FØLGER GEOMETRIEN, IKKE EN STARTVERDI

       `App.sone` sto på 32, og prøven som skulle utlede den var
       `if (!this.sone)` – som aldri kunne være sann. En VEG gikk klar, for
       `byggLinje` setter sonen ubetinget. Et rent TOMTEPROSJEKT gjorde det
       ikke: alt nord for lengdegrad 12 ble regnet i sone 32.

       Målt på en tomt i Alta: x = 1 041 246 i sone 32, seks hundre kilometer
       utenfor. Kartverket svarer ingenting der, hver rute blir NaN, og
       skjæringen blir null m³. Kommer man forbi det, er arealet 68 706 m²
       mot 68 250 – 0,67 % for stort, uten et ord.
       ================================================================ */
    {
      const soneFoer = App.sone, satt = App._soneSatt;
      const rundt = (la, lo) => ({ punkter: [
        { lat: la, lon: lo }, { lat: la, lon: lo + 0.004 },
        { lat: la - 0.004, lon: lo + 0.004 }, { lat: la - 0.004, lon: lo }] });
      for (const [navn, la, lo, vent] of [
        ['Kristiansand', 58.15, 8.00, 32],
        ['Mo i Rana', 66.31, 14.14, 33],
        ['Alta', 69.97, 23.27, 35]]) {
        App._soneSatt = false;                     // som et nyåpnet prosjekt
        App.sone = 32;                             // startverdien
        const u = App.tomtIUtm(rundt(la, lo));
        this.sjekk('  en tomt i ' + navn + ' regnes i sone ' + vent,
          App.sone === vent, 'sone ' + App.sone
          + ', x = ' + (u[0] ? u[0].x.toFixed(0) : '–'));
        /* Og koordinaten må ligge innenfor sonen. Utenfor 0–1 000 000 er den
           strukket så mye at både areal og terrengoppslag er ubrukelige. */
        this.sjekk('    og koordinaten ligger innenfor sonen',
          !!u[0] && u[0].x > 0 && u[0].x < 1e6, u[0] ? u[0].x.toFixed(0) : '–');
      }
      /* Men en senterlinje skal fortsatt bestemme – ellers ville en tomt i et
         vegprosjekt kunne dra hele prosjektet over i en annen sone. */
      App._soneSatt = false; App.sone = 32;
      App._settSone(23.27);
      const etterTomt = App.sone;
      App._settSone(8.00);
      this.sjekk('  og sonen står fast når den først er utledet',
        App.sone === etterTomt, 'ble ' + App.sone + ', var ' + etterTomt);
      App.sone = soneFoer; App._soneSatt = satt;
    }

    App.P = App.nyttProsjekt();
    App.P.navn = '__test_tomt';
    this.sjekk('nytt prosjekt har ett veganlegg',
      App.P.anlegg.length === 1 && App.P.anlegg[0].type === 'veg');
    this.sjekk('P.ip er fortsatt en liste', Array.isArray(App.P.ip));

    App.leggTilAnlegg('tomt');
    this.sjekk('tomta ble lagt til', App.P.anlegg.length === 2 && App.erTomt());
    this.sjekk('tomta har sin egen mal',
      App.P.mal.veggHelning === 0.1 && App.P.mal.vegbredde === undefined);
    /* En tomt har ingen senterlinje, men ma likevel ha tomme lister - ellers
       faller alt som gar gjennom P.ip og P.vip, og det er over to hundre
       oppslag som ikke har noen grunn til a vite hva slags anlegg de star i. */
    this.sjekk('tomta har tomme lister, ikke undefined',
      Array.isArray(App.P.ip) && Array.isArray(App.P.vip));
    this.sjekk('vegmalen er urørt', App.P.anlegg[0].mal.vegbredde === StandardMal.vegbredde);
    this.sjekk('«Tegn tomt» kom fram',
      !document.getElementById('verktoyTomt').classList.contains('skjult'));
    this.sjekk('«Tegn senterlinje» ble borte',
      document.getElementById('verktoyTegn').classList.contains('skjult'));

    /* Tegn et rektangel pa 60 x 40 m. Fasiten kan regnes i hodet: 2400 m² og
       200 m omkrets. En prøve uten fasit fanger bare at noe skjer, ikke at det
       som skjer er riktig. */
    const lat0 = 58.2958, lon0 = 7.2098;
    const dLat = m => m / 111320;
    const dLon = m => m / (111320 * Math.cos(lat0 * Math.PI / 180));
    Kart.settModus('tegnTomt');
    for (const [dx, dy] of [[0, 0], [60, 0], [60, 40], [0, 40]]) {
      Kart.klikk({ latlng: { lat: lat0 + dLat(dy), lng: lon0 + dLon(dx) } });
    }
    this.sjekk('fire hjørner lagt inn', App.P.tomt.punkter.length === 4);
    Kart.avsluttTomt();
    this.sjekk('tegningen ble avsluttet', Kart.modus === 'rediger');

    const t = App.tomtetall();
    this.naer('arealet stemmer', Math.round(t.areal), 2400, 30);
    this.naer('omkretsen stemmer', +t.omkrets.toFixed(1), 200, 3);
    this.sjekk('ingen merknader på et rent rektangel', t.merknader.length === 0,
      JSON.stringify(t.merknader));
    this.sjekk('polygonet ble tegnet', Kart.lag.tomt.getLatLngs()[0].length === 4);
    this.sjekk('hjørnene kan dras', Kart.lag.tomtHjorner.getLayers().length === 4);
    /* Pilene går til tverrprofilen, og en tomt har ingen liste med profiler.
       Hvert trykk kastet en TypeError. */
    {
      await App.oppdater();
      let kastet = null;
      const fang = e => { kastet = e.message; e.preventDefault(); };
      window.addEventListener('error', fang);
      try {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await this.vent(50);
      } finally { window.removeEventListener('error', fang); }
      this.sjekk('piltastene kaster ingen feil i tomtebildet', !kastet, kastet);
    }

    /* Et polygon som krysser seg selv har ikke ett entydig areal -
       skolisseformelen gir differansen mellom løkkene, ikke summen. Da blir
       volumet feil uten at noe ser galt ut. */
    const lovlig = App.P.tomt.punkter.map(p => ({ lat: p.lat, lon: p.lon }));
    const bytt = App.P.tomt.punkter[1];
    App.P.tomt.punkter[1] = App.P.tomt.punkter[2];
    App.P.tomt.punkter[2] = bytt;
    this.sjekk('selvkryssende tomt blir meldt',
      App.tomtetall().merknader.some(m => /krysser/.test(m.tekst)));
    App.P.tomt.punkter = lovlig;
    this.sjekk('og merknaden går bort igjen', App.tomtetall().merknader.length === 0);

    // lagring: tomta skal overleve en tur innom lageret
    await Lager.lagre('__test_tomt', App.P);
    const fil = await Lager.hent('__test_tomt');
    this.sjekk('fila lagrer begge anleggene', !!fil && fil.anlegg.length === 2);
    this.sjekk('fila har ingen løse felt på toppnivå',
      !!fil && !Object.prototype.hasOwnProperty.call(fil, 'mal')
      && !Object.prototype.hasOwnProperty.call(fil, 'ip'));
    const lagretTomt = fil && fil.anlegg.find(a => a.type === 'tomt');
    this.sjekk('tomta lagret med fire hjørner',
      !!lagretTomt && lagretTomt.tomt.punkter.length === 4);
    this.sjekk('tomta fikk ikke vegens felt', !!lagretTomt && lagretTomt.mal.vegbredde === undefined);

    // bytte tilbake til vegen skal ikke røre tomta
    App.byttAnlegg(App.P.anlegg[0].id);
    this.sjekk('tilbake på vegen', !App.erTomt() && App.P.mal.vegbredde === StandardMal.vegbredde);
    this.sjekk('tomta ligger der fortsatt', App.P.anlegg[1].tomt.punkter.length === 4);
    this.sjekk('tomtelaget ble tømt på vegen', Kart.lag.tomt.getLatLngs()[0].length === 0);

    /* En fil fra før tomtemodus skal apne uendret. Blir den lest som et
       prosjekt uten anlegg, star innholdet igjen pa toppniva og blir borte -
       uten et eneste tegn pa at noe er galt. */
    const gammel = {
      navn: '__test_gammel',
      ip: [{ lat: 58.29, lon: 7.20, r: 30 }, { lat: 58.30, lon: 7.21, r: 30 }],
      vip: [{ s: 0, z: 100, k: 1 }, { s: 50, z: 105, k: 1 }],
      mal: { vegbredde: 4.0 }, faktorer: { sprengningsfaktor: 1.6 },
      fjell: { standarddybde: 1.2 }, profilAvstand: 5
    };
    const pakket = App.klargjorProsjekt(JSON.parse(JSON.stringify(gammel)));
    this.sjekk('gammel fil blir ett veganlegg',
      pakket.anlegg.length === 1 && pakket.anlegg[0].type === 'veg');
    this.sjekk('knekkpunktene overlevde innpakkingen', pakket.ip.length === 2);
    this.sjekk('høydene overlevde innpakkingen', pakket.vip.length === 2);
    this.sjekk('vegbredden overlevde innpakkingen', pakket.mal.vegbredde === 4.0);

    /* Yttergrense skal virke UTEN at man setter mur.
       Koten som passer nar omrisset er selve tomta, er svaret pa en annen
       oppgave enn den som passer nar omrisset er yttergrensen: da er det ikke
       massebalansen som teller, men hvor mye skraningene tar. Legger man nivaet
       høyt, tar fyllinga pa nedsida mye plass; legger man det lavt, tar
       skjæringa pa oppsida mye. Programmet ma finne det selv - ellers ma
       brukeren gjette, og se den ferdige flaten krympe uten a vite hvilken vei
       den skal justeres. */
    App.P = App.nyttProsjekt();
    App.P.navn = '__test_grense';
    App.leggTilAnlegg('tomt');
    const lat1 = 58.2950, lon1 = 7.2085;
    const dL = m => m / 111320;
    const dO = m => m / (111320 * Math.cos(lat1 * Math.PI / 180));
    Kart.settModus('tegnTomt');
    for (const [dx, dy] of [[0, 0], [34, 6], [46, 20], [44, 38], [30, 46], [12, 44], [2, 30], [-2, 14]]) {
      Kart.klikk({ latlng: { lat: lat1 + dL(dy), lng: lon1 + dO(dx) } });
    }
    Kart.avsluttTomt();
    await this.vent(600);
    await App.beregnTomt();
    const koteMiddel = App.foreslaKote();
    if (koteMiddel != null) {
      App.P.tomt.nivaa.kote = koteMiddel;
      App.P.tomt.omrissBetyr = 'yttergrense';
      await App.beregnTomt();
      const utenSok = App.resultat.areal || 0;
      const b = App.finnNivaaForGrense();
      this.sjekk('finner et nivå for yttergrensa', !!b && Number.isFinite(b.kote),
        b ? String(b.kote) : 'ingen');
      if (b) {
        this.sjekk('og det gir minst like stor tomt som middelhøyden',
          b.areal >= utenSok - 1, `${utenSok.toFixed(0)} → ${b.areal.toFixed(0)} m²`);
        App.P.tomt.nivaa.kote = b.kote;
        await App.beregnTomt();
        this.sjekk('den ferdige flaten finnes uten at noen mur er satt',
          !!App._innerflate && (App.P.tomt.kanter || []).every(k => !k || !k.type || k.type === 'skraning'));
        this.sjekk('og massene er regnet på den',
          App.resultat && Number.isFinite(App.resultat.sum.skjaering));
      }
    }

    await Lager.slett('__test_tomt');
    App.P = JSON.parse(foer);
    App.byggLinje();
  },

  /* ---------------- 12. framdriftsvisningen ---------------- */
  async framdrift() {
    const boks = document.getElementById('framdrift');
    const stolpe = document.getElementById('framdriftStolpe');
    const skjult = () => boks.classList.contains('skjult');
    const pst = () => parseInt(stolpe.style.width) || 0;

    App.framdrift(false);
    this.sjekk('boksen er borte når ingenting går', skjult());

    // en enkel operasjon eier hele stolpen
    App.framdrift(true, 'prøve', 0.4);
    this.sjekk('boksen kommer fram', !skjult());
    this.sjekk('og stolpen står der den skal', pst() === 40);

    /* Stolpen skal ikke ga bakover innenfor samme visning. En indre operasjon
       som meldte sin egen andel fikk linja til a hoppe tilbake til null. */
    App.framdrift(true, 'prøve', 0.1);
    this.sjekk('stolpen går ikke bakover', pst() === 40);

    /* Og en indre operasjon far ikke lukke boksen. Terrenghentingen inne i
       Rett opp gjorde nettopp det: boksen forsvant, og resten av operasjonen
       gikk uten et eneste tegn pa skjermen. */
    let saaSkjult = false, saaTilbake = 0, forrige = 0;
    await App.iFramdriftVindu(0.5, 0.95, async () => {
      forrige = pst();
      for (const a of [0, 0.5, 1]) {
        App.framdrift(true, 'indre', a);
        if (skjult()) saaSkjult = true;
        if (pst() < forrige - 1) saaTilbake++;
        forrige = pst();
      }
      App.framdrift(false);                        // slik terrenghentingen gjorde
      if (skjult()) saaSkjult = true;
    });
    this.sjekk('en indre operasjon skjuler ikke boksen', !saaSkjult);
    this.sjekk('og den kan ikke dra stolpen bakover', saaTilbake === 0);
    this.sjekk('den indre holder seg innenfor vinduet sitt', pst() <= 95);
    this.sjekk('og kommer helt opp til toppen av det', pst() === 95);

    /* Terrenghenting som star for seg selv skal fortsatt rydde etter seg. */
    App.framdrift(false);
    this.sjekk('boksen lar seg lukke utenfra', skjult());
    App.framdrift(true, 'ny operasjon', 0.05);
    this.sjekk('en ny visning starter forfra', pst() === 5);
    App.framdrift(false);

    /* TO HENTINGER OVER HVERANDRE. Den første åpnet boksen og lukket den da
       den ble ferdig. Den andre fant boksen åpen og eide den ikke – men
       framdriften dens åpnet den igjen, og ingen lukket den. Boksen dekker
       hele skjermen: programmet var låst til siden ble lastet på nytt. */
    {
      let slippA, slippB, framB;
      const a = App.medHenteboks('Henter A', () => new Promise(los => { slippA = los; }));
      const b = App.medHenteboks('Henter B', fram => { framB = fram; return new Promise(los => { slippB = los; }); });
      slippA(); await a;
      this.sjekk('den første lukker boksen den åpnet', skjult());
      framB(1, 2);
      this.sjekk('den andre viser at den fortsatt henter', !skjult());
      slippB(); await b;
      this.sjekk('og lukker boksen når den er ferdig', skjult());
    }
    /* Og den som fant boksen åpen og aldri trengte å åpne den igjen, lar den
       stå for eieren å lukke. */
    {
      App.framdrift(true, 'en større operasjon', 0.3);
      await App.medHenteboks('Henter inni', fram => { fram(1, 1); return Promise.resolve(); });
      this.sjekk('en henting inni noe større lar boksen stå', !skjult());
      App.framdrift(false);
    }
  },

  /* ---------------- rør ---------------- */

  /** Rørmodus er et eget arbeidsbilde, som tomtemodus. */
  async rorArbeidsbilde() {
    const foer = JSON.stringify(App.P);
    try {
      const a = App.nyttAnlegg('ror', 'Prøverør');
      App.P.anlegg.push(a);
      /* Fra Masser-fanen, som ikke finnes i rørbildet – det er DEN overgangen
         som skal flytte brukeren til Rør. Står Forklaring oppe, blir man
         stående der, og det er riktig: den finnes i begge bildene. */
      App.visFane('masser');
      App.byttAnlegg(a.id);
      await this.vent(150);
      const rute = document.querySelector('.rute');
      const vises = sel => getComputedStyle(document.querySelector(sel)).display !== 'none';
      const fane = navn => document.querySelector(`.fane[data-fane="${navn}"]`);
      this.sjekk('rørmodus er på', rute.classList.contains('rormodus'));
      this.sjekk('og ikke tomtemodus', !rute.classList.contains('tomtemodus'));
      this.sjekk('rørpanelet vises', vises('.rorpanel'));
      this.sjekk('lengdeprofilen og tverrprofilen er borte', !vises('.profilpanel') && !vises('.tverrpanel'));
      this.sjekk('Rør- og Koder-fanen vises', !fane('ror').classList.contains('skjult')
        && !fane('rorkoder').classList.contains('skjult'));
      this.sjekk('vegfanene er skjult', ['masser', 'hoyder', 'mal', 'grunn', 'linje']
        .every(n => fane(n).classList.contains('skjult')));
      // Eksport er felles fra etappe 3b – rørene har sine egne filer der
      this.sjekk('men Eksport-fanen vises', !fane('eksport').classList.contains('skjult'));
      this.sjekk('man står i Rør-fanen', fane('ror').classList.contains('aktiv'));
      this.sjekk('Tegn senterlinje og Fjellpunkt er skjult',
        document.getElementById('verktoyTegn').classList.contains('skjult')
        && document.getElementById('verktoySondering').classList.contains('skjult'));
      this.sjekk('rørknappene vises', ['verktoyRorImport', 'verktoyRorAv', 'verktoyRorBryt', 'verktoyRorKoble']
        .every(id => !document.getElementById(id).classList.contains('skjult')));
      this.sjekk('anleggsknappen viser ⌀', document.getElementById('anleggsknapp').textContent.startsWith('⌀'));
      App.byttAnlegg(App.P.anlegg[0].id);
      await this.vent(150);
      this.sjekk('tilbake i vegbildet', !rute.classList.contains('rormodus') && vises('.profilpanel'));
      this.sjekk('Rør-fanen er skjult igjen', fane('ror').classList.contains('skjult'));
      this.sjekk('rørknappene er skjult igjen', document.getElementById('verktoyRorImport').classList.contains('skjult'));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /* «REGN GRØFT» AV – BARE LEDNINGSNETTET.
     Brukeren: «ikke alltid trenger grøft, men kan ta av grøft bare for å få
     ledningsnettet», og «den regner ikke grøft om ikke». Av er av: grøfta
     regnes ikke, tegnes ikke og står ikke i stegene – men rørene, lengdene og
     overdekningen står, og grøftejusteringene ligger klare til den slås på. */
  async utenGroft() {
    const foer = JSON.stringify(App.P);
    const id = x => document.getElementById(x);
    try {
      const a = App.nyttAnlegg('ror', 'Ledningsnett');
      const les = Ror.lesLandXML(this._rorXml());
      a.ror.punkter = les.punkter;
      a.ror.koder = Ror.koderFra(les.punkter);
      a.ror.groft.strekninger.push({ fra: les.punkter[0].id, til: les.punkter[3].id, fjell: 0.5 });
      App.P.anlegg.push(a);
      // et prosjekt med et røranlegg er bestemt – kjøres gruppa alene, står det ellers som ubestemt, uten steg
      delete App.P.ubestemt;
      App.byttAnlegg(a.id);
      await this.ventPaBeregning(30000);
      this.sjekk('med grøft regnes grøfta', !!(App.resultat && App.resultat.groft));
      App.visFane('ror');
      await this.vent(60);
      this.sjekk('Rør-fanen har knappen som slår grøfta av', !!id('groftAv') && id('groftAv').offsetParent !== null);
      /* I GRØFT-STEGET. Det var der brukeren lette etter knappen. */
      StegUI.tilSteg('groft');
      await this.vent(60);
      const snar = tekst => [...id('stegsnarveier').querySelectorAll('button')].find(b => b.textContent.includes(tekst));
      const av = snar('Slå av grøft');
      this.sjekk('Grøft-steget har knappen som slår grøfta av', !!av && av.offsetParent !== null,
        id('stegsnarveier').textContent);
      this.sjekk('    og ikke den som slår den på', !snar('Slå på grøft'));
      let kall = 0;
      const ekte = Groft.beregn;
      Groft.beregn = function () { kall++; return ekte.apply(this, arguments); };
      try {
        av.click();
        await this.ventPaBeregning(30000);
        await this.vent(60);
        this.sjekk('knappen slår grøfta av for anlegget', a.ror.utenGroft === true);
        this.sjekk('grøfta regnes ikke', kall === 0 && App.resultat.groft == null, kall + ' kall');
        this.sjekk('rørene og overdekningen står', App.resultat.linjer.length === 4
          && App.resultat.linjer.every(l => App.resultat.profiler.has(l.id)), String(App.resultat.linjer.length));
        let kanter = 0;
        Kart.lag.ror.eachLayer(l => { if (l.options && l.options.dashArray === '4 3') kanter++; });
        this.sjekk('ingen grøftekant på kartet', kanter === 0, kanter + ' kanter');
        const gKnapp = [...document.querySelectorAll('#steglinje .stegknapp')].find(k => k.dataset.stegId === 'groft');
        this.sjekk('Grøft-steget står, og heter «Grøft av»', !!gKnapp && /Grøft av/.test(gKnapp.textContent), gKnapp && gKnapp.textContent);
        this.sjekk('man står fortsatt i Grøft-steget', StegUI.aktivt() === 'groft', StegUI.aktivt());
        this.sjekk('hjelpelinja sier at grøfta er av', /slått av/i.test(id('steghjelp').textContent), id('steghjelp').textContent);
        this.sjekk('Grøft-steget har nå knappen som slår den på', !!snar('Slå på grøft') && !snar('Slå av grøft'),
          id('stegsnarveier').textContent);
        this.sjekk('Grøft på strekning og Felles grøft er borte', id('verktoyGroftStrekning').classList.contains('skjult')
          && id('verktoyGroftSammen').classList.contains('skjult'));
        this.sjekk('grøftejusteringene blir liggende', a.ror.groft.strekninger.length === 1);
        const paa = id('groftPaa');
        this.sjekk('Rør-fanen sier at grøfta er av, med en knapp som slår den på',
          !!paa && paa.offsetParent !== null && /slått av/i.test(paa.closest('.groftav') ? paa.closest('.groftav').textContent : ''));
        this.forventFeil(/Grøfta er slått av/);
        id('knappEksportMasser').click();
        await this.vent(80);
        this.sjekk('grøftemasse-eksporten sier at grøfta er av', /slått av/i.test(id('statuslinje').textContent),
          id('statuslinje').textContent);
        // Angre tar den tilbake – det er en knapp, og den kan angres
        await App.angre();
        await this.ventPaBeregning(30000);
        // Angre bytter ut hele prosjektet – `a` er det gamle objektet, så det er App.anlegg() som teller
        this.sjekk('Angre slår grøfta på igjen', !App.anlegg().ror.utenGroft);
        await App.gjorOm();
        await this.ventPaBeregning(30000);
        this.sjekk('Gjør om slår den av igjen', App.anlegg().ror.utenGroft === true);
        StegUI.tilSteg('groft');
        await this.vent(40);
        kall = 0;
        snar('Slå på grøft').click();
        await this.ventPaBeregning(30000);
        this.sjekk('slått på igjen regnes grøfta', !App.anlegg().ror.utenGroft && kall > 0 && !!App.resultat.groft, kall + ' kall');
        const gK = [...document.querySelectorAll('#steglinje .stegknapp')].find(k => k.dataset.stegId === 'groft');
        this.sjekk('    og steget heter Grøft igjen', !!gK && !/Grøft av/.test(gK.textContent) && /Grøft/.test(gK.textContent));
        this.sjekk('    og grøfteverktøyene er tilbake', !id('verktoyGroftStrekning').classList.contains('skjult'));
      } finally {
        Groft.beregn = ekte;
      }
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Et røranlegg regnes: linjer, terreng og profiler. */
  async rorBeregning() {
    const foer = JSON.stringify(App.P);
    try {
      const a = App.nyttAnlegg('ror', 'Beregning');
      const les = Ror.lesLandXML(this._rorXml());
      a.ror.punkter = les.punkter;
      a.ror.koder = Ror.koderFra(les.punkter);
      App.P.anlegg.push(a);
      App.byttAnlegg(a.id);
      await this.ventPaBeregning(30000);
      const r = App.resultat;
      this.sjekk('resultatet er et rørresultat', r && r.type === 'ror');
      this.sjekk('fire rør', r && r.linjer.length === 4, r && String(r.linjer.length));
      this.sjekk('en profil per rør', r && r.linjer.every(l => r.profiler.has(l.id)));
      const pr = r && r.profiler.get(r.linjer[0].id);
      this.sjekk('terrenget fantes langs røret', pr && Number.isFinite(pr.minOverdekning), pr && String(pr.minOverdekning));
      this.sjekk('resultatet hører til røranlegget', r && r._anlegg === a.id);
      this.sjekk('bakkefaktoren er nær 1', r && Math.abs(r.bakkefaktor - 1) < 0.002, r && String(r.bakkefaktor));
      this.sjekk('nøkkeltallene viser rør', /Rør/.test(document.getElementById('nokkeltal').textContent));
      /* TO BEREGNINGER OVER HVERANDRE. En retting mens terrenget lastes gir en
         ny beregning før den forrige er ferdig. Kom den eldste tilbake sist,
         skrev den sine linjer over de nye – rettingen var borte fra skjermen. */
      {
        const ekte = Terreng.prototype.lastKorridorer;
        let slipp;
        const sperre = new Promise(los => { slipp = los; });
        let kall = 0;
        Terreng.prototype.lastKorridorer = async function (...arg) {
          if (++kall === 1) await sperre;
          return ekte.apply(this, arg);
        };
        try {
          App._terrengnokkel = '';
          const eldste = App.beregnRor();
          const bort = a.ror.punkter.find(p => p.kode === '90PE').id;
          a.ror.retting.av.push(bort);
          await App.beregnRor();
          slipp();
          await eldste;
          const r2 = App.resultat;
          this.sjekk('den eldste beregningen skriver ikke over den nyeste',
            r2 && r2.linjer.every(l => !l.punkter.some(p => p.id === bort)), bort);
        } finally {
          Terreng.prototype.lastKorridorer = ekte;
          slipp();
        }
      }
      /* OMVENDT REKKEFØLGE: den eldste blir ferdig først. Den åpnet boksen og
         lukket den; framdriften til den nyeste åpnet den igjen, og den nyeste
         lukket den ikke, fordi den hadde funnet den åpen. */
      {
        const ekte = Terreng.prototype.lastKorridorer;
        let slipp;
        const sperre = new Promise(los => { slipp = los; });
        let kall = 0;
        Terreng.prototype.lastKorridorer = async function (linjer, halv, fram) {
          if (++kall === 2) { await sperre; if (fram) fram(1, 2); }
          return ekte.apply(this, arguments);
        };
        try {
          App.framdrift(false);
          App._terrengnokkel = '';
          const eldste = App.beregnRor();
          a.ror.retting.av.pop();
          const nyeste = App.beregnRor();
          await eldste;
          slipp();
          await nyeste;
          this.sjekk('framdriftsboksen blir ikke stående etter to beregninger over hverandre',
            document.getElementById('framdrift').classList.contains('skjult'));
        } finally {
          Terreng.prototype.lastKorridorer = ekte;
          slipp();
          App.framdrift(false);
        }
      }
      /* ANLEGGET BYTTET UT UNDER SAMME ID. Angres en import i et nytt prosjekt,
         står den tomme vegen der igjen med rørenes id, og en beregning som
         fortsatt hentet terreng skrev rørresultatet på vegen. */
      {
        const ekte = Terreng.prototype.lastKorridorer;
        let slipp;
        const sperre = new Promise(los => { slipp = los; });
        Terreng.prototype.lastKorridorer = async function () { await sperre; return ekte.apply(this, arguments); };
        const plass = App.P.anlegg.indexOf(a);
        try {
          App._terrengnokkel = '';
          const foerRes = App.resultat;
          const underveis = App.beregnRor();
          App.P.anlegg[plass] = App.nyttAnlegg('veg', 'Veg', a.id);
          slipp();
          await underveis;
          this.sjekk('en beregning for et anlegg som er byttet ut, skrives ikke', App.resultat === foerRes);
        } finally {
          Terreng.prototype.lastKorridorer = ekte;
          slipp();
          App.P.anlegg[plass] = a;
        }
      }
      /* Et anlegg UTEN data skal ikke arve topplinja fra det forrige. Målt:
         etter et bytte fra rør til en tom veg sto «Rør 464 m · 4 rør» igjen. */
      const tomt = App.P.anlegg.find(x => x.type !== 'ror' && !(x.ip && x.ip.length));
      if (tomt) {
        App.byttAnlegg(tomt.id);
        await this.vent(400);
        this.sjekk('rørtallene forsvinner når et anlegg uten data står oppe',
          !/Rør/.test(document.getElementById('nokkeltal').textContent),
          document.getElementById('nokkeltal').textContent);
      }
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Importen: fra tekst til anlegg, ny import av samme fil, og en fil som ikke er LandXML. */
  async rorImport() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
      /* «Ny» setter kartet i tegnemodus. Ble det stående etter importen, la
         neste klikk i kartet et vegpunkt i røranlegget. */
      Kart.settModus('tegn');
      const ok = await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove_2026-09-01T10_00_00.000Z.xml', {},
        { sone: 32, maal: 'nytt' });
      this.sjekk('importen gikk gjennom', ok === true);
      this.sjekk('kartet står ikke i tegnemodus etter importen', Kart.modus === 'rediger', Kart.modus);
      Kart.modus = 'tegn';                 // som om noe annet satte den
      Kart.klikk({ latlng: L.latLng(62.0, 6.0) });
      this.sjekk('et klikk i tegnemodus legger ikke vegpunkt i røranlegget',
        App.erRor() && App.anlegg().ip.length === 0, String(App.anlegg().ip.length));
      this.sjekk('og tegnemodusen slås av', Kart.modus === 'rediger', Kart.modus);
      this.sjekk('det tomme anlegget ble byttet ut med rør',
        App.P.anlegg.length === 1 && App.P.anlegg[0].type === 'ror', App.P.anlegg.map(a => a.type).join(','));
      this.sjekk('navnet kommer fra filnavnet', App.anlegg().navn === 'Prove', App.anlegg().navn);
      this.sjekk('prosjektet er ikke ubestemt lenger', !App.P.ubestemt);
      this.sjekk('førstevalget er borte', document.getElementById('velganlegg').classList.contains('skjult'));
      /* Angres importen, er prosjektet ubestemt igjen, og da må førstevalget
         komme tilbake – ellers står man i et prosjekt uten vei videre. */
      await App.angre();
      this.sjekk('angre importen gir førstevalget tilbake', App.P.ubestemt === true
        && !document.getElementById('velganlegg').classList.contains('skjult'));
      await App.gjorOm();
      this.sjekk('og gjør om tar det bort igjen', !App.P.ubestemt && App.erRor()
        && document.getElementById('velganlegg').classList.contains('skjult'));
      this.sjekk('alle 50 punktene ble med', App.P.ror.punkter.length === 50, String(App.P.ror.punkter.length));
      this.sjekk('kodene fikk tolkning og farge', App.P.ror.koder['90PE'] && App.P.ror.koder['90PE'].form === 'linje'
        && App.P.ror.koder['90PE MUFFE'].farge === 'punkt');
      this.sjekk('kilden er notert', App.P.ror.kilder.length === 1 && App.P.ror.kilder[0].program === 'Xsite Manage');
      this.sjekk('autolagringen ser innholdet', App.harInnhold());
      const ok2 = await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove_2026-09-02.xml', {},
        { sone: 32, maal: 'leggTil' });
      this.sjekk('samme fil lagt til en gang til gir ingen doble punkt', ok2 && App.P.ror.punkter.length === 50);
      this.sjekk('og begge filene står som kilde', App.P.ror.kilder.length === 2);
      /* Et punkt målt uten fix kan stå som 0 0 0. Det stoppet hele fila. */
      const medGlipp = this._rorXml().replace('</CgPoints>',
        '<CgPoint name="glipp" surveyOrder="99" code="90PE">0 0 0</CgPoint>\n</CgPoints>');
      const ok4 = await RorUI.importerTekst(medGlipp, 'asbuilts_Prove_2026-09-03.xml', {}, { sone: 32, maal: 'leggTil' });
      this.sjekk('ett punkt utenfor UTM stopper ikke fila', ok4 === true && App.P.ror.punkter.length === 50
        && !App.P.ror.punkter.some(p => p.id === 'glipp'), String(App.P.ror.punkter.length));
      const linje = document.getElementById('statuslinje').textContent;
      this.sjekk('og brukeren får vite at det ble hoppet over', /1 punkt utenfor UTM/.test(linje), linje);
      /* EN FIL I EN ANNEN SONE, LAGT TIL ET ANLEGG. Sonen til hele anlegget ble
         byttet til den nye filas, og alle de gamle punktene flyttet seg flere
         hundre kilometer. Det nye punktet ligger 20 m øst for det første. */
      const forste = App.P.ror.punkter.find(p => p.id === 'prove-1');
      const forsteFoer = { n: forste.n, o: forste.o };
      const [la, lo] = Ror.tilLatLon({ n: forste.n, o: forste.o + 20 }, 32);
      const i33 = Geo.tilUtm(la, lo, 33);
      const fil33 = this._rorXml().replace('</CgPoints>',
        `<CgPoint name="ny-33" surveyOrder="98" code="90PE">${i33.y.toFixed(3)} ${i33.x.toFixed(3)} 19.000</CgPoint>\n</CgPoints>`)
        .replace(/<CgPoint name="prove-\d+"[^>]*>[^<]*<\/CgPoint>\n?/g, '');
      const ok5 = await RorUI.importerTekst(fil33, 'asbuilts_Prove_sone33.xml', {}, { sone: 33, maal: 'leggTil' });
      const ny = App.P.ror.punkter.find(p => p.id === 'ny-33');
      this.sjekk('anlegget beholder sin sone', ok5 === true && App.P.ror.sone === 32, String(App.P.ror.sone));
      this.sjekk('de gamle punktene står der de sto', forste.n === forsteFoer.n && forste.o === forsteFoer.o);
      this.sjekk('det nye punktet er regnet om til anleggets sone',
        !!ny && Math.abs(ny.o - (forsteFoer.o + 20)) < 0.002 && Math.abs(ny.n - forsteFoer.n) < 0.002,
        ny ? `${(ny.o - forsteFoer.o).toFixed(3)} m øst, ${(ny.n - forsteFoer.n).toFixed(3)} m nord` : 'mangler');
      /* Punktene står da ikke lenger slik de var i fila, og det skal stå et
         sted – ellers sa rapporten at fila var i UTM 32. */
      const kilde33 = App.P.ror.kilder[App.P.ror.kilder.length - 1];
      this.sjekk('kilden noterer omregningen', !!kilde33.regnetOm && kilde33.regnetOm.fra === 33
        && kilde33.regnetOm.til === 32, JSON.stringify(kilde33));
      this.sjekk('og rørfanen viser den', /regnet om fra UTM 33 til UTM 32/.test(document.getElementById('rorInnhold').textContent));
      /* «Nye rør (fra fil)» i anleggslista foreslo å legge punktene inn i
         røranlegget som sto oppe, og et nytt anlegg arvet alle kodene til det
         gamle – med null punkt hver. */
      const antallFoer = App.P.anlegg.length;
      const bare32 = this._rorXml().replace(/<CgPoint [^>]*code="(?!32PE")[^"]*"[^>]*>[^<]*<\/CgPoint>\n?/g, '');
      const venter = RorUI.importerTekst(bare32, 'asbuilts_Stikk.xml', { nytt: true });
      await this.vent(100);
      const nyttValg = document.querySelector('input[name="rorMaal"][value="nytt"]');
      this.sjekk('«Nye rør» foreslår et nytt anlegg', !!nyttValg && nyttValg.checked);
      const tabell = [...document.querySelectorAll('#dialoginnhold tr[data-kode]')].map(tr => tr.dataset.kode);
      this.sjekk('kodetabellen viser bare kodene i fila', tabell.join(',') === '32PE', tabell.join(','));
      document.getElementById('rorImporter').click();
      const ok6 = await venter;
      this.sjekk('og får det', ok6 === true && App.P.anlegg.length === antallFoer + 1 && App.erRor(),
        App.P.anlegg.map(x => x.type).join(','));
      this.sjekk('det nye anlegget har bare kodene i sin egen fil',
        Object.keys(App.P.ror.koder).join(',') === '32PE', Object.keys(App.P.ror.koder).join(','));
      const anleggFoer = App.P.anlegg.length;
      const ok3 = await RorUI.importerTekst('<html></html>', 'feil.xml', {}, { sone: 32, maal: 'nytt' });
      this.sjekk('en fil som ikke er LandXML avvises og rører ingenting',
        ok3 === false && App.P.anlegg.length === anleggFoer);
      this.sjekk('og brukeren får vite hvorfor', /verken LandXML, SOSI eller KOF/.test(document.getElementById('dialoginnhold').textContent));
      document.getElementById('dialog').classList.add('skjult');
      const farge = Farger.ror('vann');
      this.sjekk('fargene finnes i stilarket', !!farge && farge !== '#888', farge);
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Hent fra Makin»: koblingen, hentingen og hentingen på nytt.
   *
   * Makin kalles aldri: `MakinUI.klient` byttes ut med en falsk klient som
   * svarer det prøven legger i køen – oppdiktede SOSI-filer ved Ydestad, der
   * demoen ligger. Hver henting gjør anlegget likt Makin: punktene byttes ut,
   * men arbeidet oppå dem (rettinger, kodetabellen) blir liggende, og en
   * retting på et punkt som er borte, faller bort og telles.
   */
  async makinHenting() {
    const foer = JSON.stringify(App.P);
    const ekteKlient = MakinUI.klient;
    const lagret = '__test_makin_' + Date.now();
    const PROSJEKT = '123e4567-e89b-12d3-a456-426614174000';
    const ANNET = '123e4567-e89b-12d3-a456-426614174999';
    const M1 = '0a1b2c3d-1111-4222-8333-444455556666', M2 = '0a1b2c3d-2222-4222-8333-444455556666';
    const NOKKEL = 'oppdiktet-nokkel-proeve';
    const kø = [];            // det neste hentEksport svarer: filer, eller en feil som kastes
    const bestilt = [];       // det hentEksport ble bedt om
    let ingenKoder = false;   // Makin gir en tom kodeliste
    const falsk = {
      _nokkel: NOKKEL,
      nokkel() { return this._nokkel; },
      /* Samme sjekk av tegnene som den ekte klienten (den kaster), men lagret her. */
      lagreNokkel(k) { if (!Makin.lag({ lager: {} }).lagreNokkel(k)) return false; this._nokkel = k.trim(); return true; },
      glemNokkel() { this._nokkel = null; },
      /* Listene har også oppføringer proxyen ville avvist med 400 (ikke en
         uuid, en kode over 100 tegn, en kode med et kontrolltegn): de skal
         aldri bli en avkrysningsboks. */
      async kall(hva) {
        if (hva === 'organisasjoner') return [{ id: 7, name: 'Oppdiktet Graving AS' }];
        if (hva === 'prosjekter') return [{ id: 1, uuid: ANNET, name: 'Et annet felt' }, { id: 2, uuid: PROSJEKT, name: 'Prøvefelt Makin' },
          { id: 3, uuid: '42', name: 'Rart prosjekt' }];
        if (hva === 'maskiner') return [{ systemUuid: M1, systemName: 'Gravemaskin 1', recordCount: 10 },
          { systemUuid: M2, systemName: 'Gravemaskin 2', recordCount: 2 }, { systemUuid: 'ikke-en-uuid', systemName: 'Rar maskin', recordCount: 1 }];
        if (hva === 'koder') return ingenKoder ? [] : [{ codeName: '110 PE', recordCount: 8, firstLogged: '2026-10-01T08:00:00Z', lastLogged: '2026-10-02T08:00:00Z' },
          { codeName: 'vann 63', recordCount: 4, firstLogged: '2026-10-01T08:00:00Z', lastLogged: '2026-10-02T08:00:00Z' },
          { codeName: 'x'.repeat(101), recordCount: 1 }, { codeName: 'rar\u0007kode', recordCount: 1 }];
        throw new Error('ukjent kall i prøven: ' + hva);
      },
      async hentEksport(valg, framdrift) {
        bestilt.push(JSON.parse(JSON.stringify(valg)));
        if (framdrift) framdrift('Ber Makin lage fila …');
        const svar = kø.shift();
        if (!svar) throw new Error('prøven hadde ikke noe svar i køen');
        if (svar instanceof Error) throw svar;
        return { filer: svar };
      }
    };
    /* Henting 1: 8 punkt 110 PE og 4 vann 63. Henting 2: mk-12 er slettet i
       Makin, mk-2 er rettet (5 cm høyere), og mk-13 er nytt. */
    const sett = andre => {
      const p = [];
      for (let i = 0; i < 8; i++) p.push({ id: 'mk-' + (i + 1), kode: '110 PE', x: i * 10, y: 0, z: 20 - i * 0.1 + (andre && i === 1 ? 0.05 : 0) });
      for (let i = 0; i < 4; i++) p.push({ id: 'mk-' + (i + 9), kode: 'vann 63', x: i * 10, y: 1.5, z: 19.5 });
      if (andre) { p.splice(11, 1); p.push({ id: 'mk-13', kode: '110 PE', x: 80, y: 0, z: 19.2 }); }
      return p;
    };
    const dialog = () => document.getElementById('dialoginnhold');
    const apen = () => !document.getElementById('dialog').classList.contains('skjult');
    const venteTil = async (f, ms = 3000) => {
      const t = Date.now();
      while (!f() && Date.now() - t < ms) await this.vent(20);
      return f();
    };
    const linje = () => document.getElementById('statuslinje').textContent;
    const synlig = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('skjult'); };
    try {
      MakinUI.klient = falsk;
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
      this.sjekk('knappen «Hent fra Makin» finnes i kartverktøyene', !!document.getElementById('verktoyRorMakin'));
      this.sjekk('og anleggspanelet har «⌀ Rør fra Makin»', !!document.querySelector('#anleggspanel [data-nyttmakin]'));
      this.sjekk('kartknappen synes ikke i et prosjekt uten Makin-anlegg', !synlig('verktoyRorMakin'));

      /* ---- koblingen: dialogen, og et nytt anlegg ---- */
      kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(false)) }]);
      /* Gjennom førstevalget «Hva skal du regne på?», slik et nytt prosjekt
         begynner – knappen der manglet, og Makin var bare å finne i anleggslista. */
      const forste = document.querySelector('#velganlegg [data-velg="makin"]');
      this.sjekk('førstevalget har «☁ Rør fra Makin»', !!forste && synlig('velganlegg'));
      let ny;
      const ekteNytt = MakinUI.nyttAnlegg;
      MakinUI.nyttAnlegg = function () { return (ny = ekteNytt.apply(this, arguments)); };
      try { forste.click(); } finally { MakinUI.nyttAnlegg = ekteNytt; }
      this.sjekk('og knappen der starter koblingen', !!ny);
      await venteTil(() => apen() && dialog().querySelector('#makinProsjekt option[value="' + PROSJEKT + '"]'));
      this.sjekk('koblingsdialogen åpner seg med prosjektene', apen() && !!dialog().querySelector('#makinProsjekt'));
      this.sjekk('organisasjonen hoppes over når det bare er én', !dialog().querySelector('#makinOrg'));
      this.sjekk('«Hent» er sperret før et prosjekt er valgt', document.getElementById('makinHent').disabled);
      this.sjekk('dialogen har en vei til å bytte og glemme nøkkelen',
        !!dialog().querySelector('#makinByttNokkel') && !!dialog().querySelector('#makinGlemNokkel'));
      const velger = dialog().querySelector('#makinProsjekt');
      velger.value = PROSJEKT;
      velger.dispatchEvent(new Event('change'));
      await venteTil(() => dialog().querySelectorAll('input[data-makinkode]').length === 2);
      const maskiner = [...dialog().querySelectorAll('input[data-system]')];
      const koder = [...dialog().querySelectorAll('input[data-makinkode]')];
      this.sjekk('maskinene står med navn og antall, alle på', maskiner.length === 2 && maskiner.every(x => x.checked)
        && /Gravemaskin 1/.test(dialog().textContent) && /\b10\b/.test(dialog().textContent), String(maskiner.length));
      this.sjekk('kodene står med navn, alle på', koder.length === 2 && koder.every(x => x.checked) && /vann 63/.test(dialog().textContent));
      this.sjekk('det proxyen ville avvist, står ikke i dialogen (rar uuid, for lang kode, kontrolltegn)',
        !/Rar maskin|Rart prosjekt|rar.kode|xxxxxxxxxx/.test(dialog().textContent)
        && !dialog().querySelector('#makinProsjekt option[value="42"]'), String(maskiner.length + koder.length));
      for (const x of maskiner) { x.checked = false; x.dispatchEvent(new Event('change')); }
      this.sjekk('uten maskiner kan ingenting hentes', document.getElementById('makinHent').disabled);
      for (const x of maskiner) { x.checked = true; x.dispatchEvent(new Event('change')); }
      this.sjekk('og med dem kan det', !document.getElementById('makinHent').disabled);
      document.getElementById('makinHent').click();
      const ok1 = await ny;
      this.sjekk('hentingen gikk gjennom', ok1 === true, String(ok1));
      this.sjekk('alle avkrysset sendes som «alle» (null) – aldri en tom liste',
        bestilt[0] && bestilt[0].orgId === 7 && bestilt[0].prosjektId === PROSJEKT && bestilt[0].systemer === null && bestilt[0].koder === null,
        JSON.stringify(bestilt[0]));
      const a = App.anlegg();
      this.sjekk('det tomme anlegget ble byttet ut med Makin-anlegget', App.P.anlegg.length === 1 && App.erRor() && !App.P.ubestemt,
        App.P.anlegg.map(x => x.type).join(','));
      this.sjekk('og førstevalget er borte', !synlig('velganlegg'));
      this.sjekk('anlegget heter som prosjektet i Makin', a.navn === 'Prøvefelt Makin', a.navn);
      const m = a.ror.makin;
      this.sjekk('anlegget har koblingen', !!m && m.orgId === 7 && m.prosjektId === PROSJEKT && m.prosjektnavn === 'Prøvefelt Makin'
        && m.systemer === null && m.koder === null && m.antall === 12 && !isNaN(Date.parse(m.sistHentet)), JSON.stringify(m));
      this.sjekk('og alle 12 punktene', a.ror.punkter.length === 12, String(a.ror.punkter.length));
      this.sjekk('sonen kommer fra fila', a.ror.sone === 32, String(a.ror.sone));
      this.sjekk('kilden er Makin', a.ror.kilder.length === 1 && a.ror.kilder[0].fil === 'Makin: Prøvefelt Makin'
        && a.ror.kilder[0].program === 'Makin 3D' && a.ror.kilder[0].antall === 12, JSON.stringify(a.ror.kilder));
      this.sjekk('kodene fikk forslag', !!a.ror.koder['110 PE'] && !!a.ror.koder['vann 63']);
      this.sjekk('nøkkelen ligger ikke i prosjektet', !JSON.stringify(App.P).includes(NOKKEL));
      this.sjekk('kartknappen synes på Makin-anlegget', synlig('verktoyRorMakin'));
      App.visFane('ror');
      this.sjekk('rørfanen sier at anlegget er hentet fra Makin', /Hentet fra Makin/.test(document.getElementById('rorInnhold').textContent)
        && /Prøvefelt Makin/.test(document.getElementById('rorInnhold').textContent));

      /* ---- brukerens arbeid oppå punktene, og en ny henting ---- */
      App.merk('prøve: retting');
      a.ror.retting.av = ['mk-12', 'mk-3'];
      const farge = a.ror.koder['110 PE'].farge === 'p5' ? 'p4' : 'p5';
      a.ror.koder['110 PE'].farge = farge;
      /* To filer med samme navn (eksporten ble delt i to tidsbolker), og mk-6
         står i begge – på grensen mellom bolkene. */
      const andre = sett(true);
      kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(andre.slice(0, 6)) },
        { navn: 'eksport.sos', tekst: this._makinSosi(andre.slice(5)) }]);
      const sistFoer = m.sistHentet;
      await this.vent(5);
      const ok2 = await MakinUI.hent(App.anlegg());
      const b = App.anlegg();
      const ider = b.ror.punkter.map(p => p.id).sort().join(',');
      this.sjekk('henting nr. 2 gikk gjennom', ok2 === true, String(ok2));
      this.sjekk('hentingen bruker valgene fra koblingen', bestilt[1] && bestilt[1].prosjektId === PROSJEKT && bestilt[1].orgId === 7,
        JSON.stringify(bestilt[1]));
      this.sjekk('punktene er byttet: mk-12 er borte, mk-13 er kommet, ingen doble', b.ror.punkter.length === 12
        && !ider.includes('mk-12') && ider.includes('mk-13'), ider);
      this.sjekk('det rettede punktet har de nye tallene', Math.abs(b.ror.punkter.find(p => p.id === 'mk-2').z - 19.95) < 1e-6);
      this.sjekk('rettingen på punktet som er borte, falt bort – den andre står', JSON.stringify(b.ror.retting.av) === '["mk-3"]',
        JSON.stringify(b.ror.retting.av));
      this.sjekk('kodefargen brukeren satte, står', b.ror.koder['110 PE'].farge === farge, b.ror.koder['110 PE'].farge);
      this.sjekk('kilden er erstattet, ikke lagt til', b.ror.kilder.length === 1 && b.ror.kilder[0].antall === 12, JSON.stringify(b.ror.kilder));
      this.sjekk('koblingen har ny tid og nytt antall', b.ror.makin.antall === 12 && b.ror.makin.sistHentet !== sistFoer,
        JSON.stringify(b.ror.makin));
      this.sjekk('statuslinja sier hva som skjedde', /^12 punkt fra Makin · 1 nye, 1 borte, 1 endret · 1 retting(er)? falt bort/.test(linje()), linje());

      /* ---- én henting er ett angresteg ---- */
      await App.angre();
      const tilbake = App.anlegg().ror.punkter.map(p => p.id);
      this.sjekk('angre gir punktene fra henting 1 tilbake', tilbake.includes('mk-12') && !tilbake.includes('mk-13')
        && App.anlegg().ror.retting.av.includes('mk-12'), tilbake.join(','));
      await App.gjorOm();
      this.sjekk('og gjør om tar henting 2 inn igjen', App.anlegg().ror.punkter.some(p => p.id === 'mk-13'));

      /* ---- feil: ingenting i prosjektet endres ---- */
      {
        const bilde = JSON.stringify(App.P), poster = App.historikk.bakover.length;
        kø.push(new Makin.MakinFeil('Fikk ikke kontakt med Makin. Sjekk nettet og prøv igjen.', 'nett'));
        const ok = await MakinUI.hent(App.anlegg());
        this.sjekk('en nettfeil lar prosjektet stå byte-likt', ok === false && JSON.stringify(App.P) === bilde
          && App.historikk.bakover.length === poster);
        this.sjekk('og statuslinja sier hvorfor', /Fikk ikke kontakt med Makin/.test(linje()), linje());
        kø.push([{ navn: 'tom.sos', tekst: this._makinSosi([]) }]);
        const tom = await MakinUI.hent(App.anlegg());
        this.sjekk('et svar uten punkter lar prosjektet stå byte-likt', tom === false && JSON.stringify(App.P) === bilde
          && App.historikk.bakover.length === poster, linje());
        this.sjekk('og statuslinja sier at ingenting i anlegget er tømt',
          linje() === '⚠ Makin sendte ingen innmålte punkt for de valgte maskinene og kodene – ingenting i anlegget er tømt eller endret',
          linje());
        kø.push(new Makin.MakinFeil('Makin avviste nøkkelen. Legg inn nøkkelen på nytt.', 'nokkel'));
        const avvist = MakinUI.hent(App.anlegg());
        await venteTil(() => apen() && dialog().querySelector('#makinNokkel'));
        this.sjekk('en avvist nøkkel gir nøkkeldialogen', apen() && !!dialog().querySelector('#makinNokkel')
          && dialog().querySelector('#makinNokkel').type === 'password');
        this.sjekk('og statuslinja sier at Makin ikke godtok den', /Makin godtok ikke nøkkelen/.test(linje()), linje());
        this.sjekk('«Husk på denne maskinen» står på', !!dialog().querySelector('#makinHusk') && dialog().querySelector('#makinHusk').checked);
        /* Et nytt trykk på «Hent» mens nøkkeldialogen står oppe, la en ny dialog
           over den første – og den førstes løfte ble aldri innfridd. */
        const feltet = dialog().querySelector('#makinNokkel');
        const iKo = kø.length, bestiltFoer = bestilt.length;
        const andre = await Promise.race([MakinUI.hent(App.anlegg()), this.vent(1000).then(() => 'hang')]);
        this.sjekk('et nytt «Hent» mens nøkkeldialogen er oppe, gjør ingenting', andre === false && bestilt.length === bestiltFoer
          && kø.length === iKo && /Makin henter allerede/.test(linje()), `${andre} · ${linje()}`);
        this.sjekk('  og det er fortsatt den samme dialogen', apen() && dialog().querySelector('#makinNokkel') === feltet);
        document.getElementById('makinNokkelAvbryt').click();
        const ok3 = await Promise.race([avvist, this.vent(2000).then(() => 'hang')]);
        this.sjekk('avbrutt: prosjektet står byte-likt', ok3 === false && JSON.stringify(App.P) === bilde && !apen(), String(ok3));
        this.sjekk('  og en ny henting kan startes igjen etterpå', MakinUI._holder === false);
      }

      /* ---- en tom tidsbolk stopper ikke hentingen ----
         En stor eksport hentes i bolker, og en bolk uten innmålinger (en
         ferie) kommer som en SOSI med bare hodet. */
      {
        kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi([]) }, { navn: 'eksport.sos', tekst: this._makinSosi(sett(true)) }]);
        const ok = await MakinUI.hent(App.anlegg());
        this.sjekk('en tom bolk ved siden av en med punkter: hentingen går gjennom', ok === true
          && App.anlegg().ror.punkter.length === 12, linje());
        this.sjekk('  og statuslinja teller punktene', /^12 punkt fra Makin · 0 nye, 0 borte, 0 endret/.test(linje()), linje());
        this.sjekk('  og sier at én fil var uten punkt', /· hoppet over: 1 fil uten punkt/.test(linje()), linje());
      }

      /* ---- det lesingen hoppet over, står i statuslinja ----
         Et navn som står to ganger, og en .KURVE (bare punkt leses fra SOSI):
         samme ordlyd som «Hoppet over» i importdialogen. */
      {
        const p = sett(true);
        const sosi = this._makinSosi([...p, Object.assign({}, p[0])])
          .replace(/\.SLUTT$/, ['.KURVE 99:', '..OBJTYPE 110 PE', '..NØH', '0 0 0', '1000 1000 0', '.SLUTT'].join('\r\n'));
        kø.push([{ navn: 'eksport.sos', tekst: sosi }]);
        const ok = await MakinUI.hent(App.anlegg());
        this.sjekk('en fil med et dobbelt navn og en linje hentes', ok === true && App.anlegg().ror.punkter.length === 12, linje());
        this.sjekk('  statuslinja sier at det doble navnet og linja ble hoppet over',
          /· hoppet over: .*1 doble/.test(linje()) && /hoppet over: .*1 linje eller flate \(bare punkt leses fra SOSI\)/.test(linje()), linje());
      }

      /* ---- «Rør fra Makin» på et prosjekt som alt er koblet ---- */
      {
        const antall = App.P.anlegg.length;
        kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(true)) }]);
        const igjen = MakinUI.nyttAnlegg();
        await venteTil(() => apen() && dialog().querySelector('#makinProsjekt option[value="' + PROSJEKT + '"]'));
        const v = dialog().querySelector('#makinProsjekt');
        v.value = PROSJEKT;
        v.dispatchEvent(new Event('change'));
        await venteTil(() => dialog().querySelectorAll('input[data-makinkode]').length === 2);
        document.getElementById('makinHent').click();
        const ok = await igjen;
        this.sjekk('samme Makin-prosjekt gir ikke et anlegg til', ok === true && App.P.anlegg.length === antall,
          `${antall} → ${App.P.anlegg.length}`);
        this.sjekk('  og statuslinja sier hvor punktene havnet',
          /· hentet inn i «Prøvefelt Makin», som alt var koblet til prosjektet$/.test(linje()), linje());
      }

      /* ---- det samme, når anlegget har en kopi: da er det kopien som telles ----
         Og Makin gir ingen koder: da finnes ingen kodebokser, og «Hent» skal
         likevel kunne trykkes (alle koder, null). */
      {
        const original = App.anlegg();
        const kopi = App.nyttAnlegg('ror', 'Prøvefelt Makin (kopi)');
        kopi.ror.kopiAv = original.id;
        App.P.anlegg.push(kopi);
        const antall = App.P.anlegg.length;
        ingenKoder = true;
        try {
          kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(true)) }]);
          const igjen = MakinUI.nyttAnlegg();
          await venteTil(() => apen() && dialog().querySelector('#makinProsjekt option[value="' + PROSJEKT + '"]'));
          const v = dialog().querySelector('#makinProsjekt');
          v.value = PROSJEKT;
          v.dispatchEvent(new Event('change'));
          await venteTil(() => dialog().querySelectorAll('input[data-system]').length === 2);
          this.sjekk('uten koder fra Makin er det ingen kodebokser', dialog().querySelectorAll('input[data-makinkode]').length === 0
            && /Ingen koder er logget/.test(dialog().textContent));
          this.sjekk('  men «Hent punktene» kan trykkes', !document.getElementById('makinHent').disabled);
          document.getElementById('makinHent').click();
          const ok = await Promise.race([igjen, this.vent(3000).then(() => 'hang')]);
          this.sjekk('  og hentingen går, med alle koder (null)', ok === true && bestilt[bestilt.length - 1].koder === null,
            `${ok} · ${JSON.stringify(bestilt[bestilt.length - 1])}`);
          this.sjekk('anlegget med en kopi får punktene, og ingen nytt anlegg', App.P.anlegg.length === antall
            && App.P.aktivt === original.id, `${antall} → ${App.P.anlegg.length}`);
          this.sjekk('  og statuslinja sier at kopien telles i stedet',
            /som alt var koblet til prosjektet · telles ikke, kopien «Prøvefelt Makin \(kopi\)» gjør$/.test(linje()), linje());
        } finally {
          ingenKoder = false;
          App.P.anlegg.splice(App.P.anlegg.indexOf(kopi), 1);
          if (App.P.aktivt !== original.id) App.byttAnlegg(original.id);
        }
      }

      /* ---- bytt nøkkel fra rørfanen ---- */
      {
        App.visFane('ror');
        const lenke = document.getElementById('makinFaneBytt');
        this.sjekk('rørfanen har «Bytt nøkkel»', !!lenke);
        if (lenke) {
          lenke.click();
          await venteTil(() => apen() && dialog().querySelector('#makinNokkel'));
          const felt = dialog().querySelector('#makinNokkel');
          /* et usynlig mellomrom fra kopieringen: fetch ville kastet ved hvert
             kall, og det så ut som at nettet var nede */
          felt.value = 'oppdiktet-rar-nokkel​';
          document.getElementById('makinNokkelOk').click();
          const melding = dialog().querySelector('#makinNokkelMelding');
          this.sjekk('en nøkkel med et usynlig tegn avvises i dialogen, med en forklaring', apen() && !!melding && !melding.hidden
            && /tegn/.test(melding.textContent) && falsk._nokkel === NOKKEL, melding && melding.textContent);
          this.sjekk('  og feltet er tømt, så den limes inn på nytt', felt.value === '');
          felt.value = '  oppdiktet-ny-nokkel  ';
          document.getElementById('makinNokkelOk').click();
          await venteTil(() => !apen());
          this.sjekk('den nye nøkkelen lagres (trimmet)', falsk._nokkel === 'oppdiktet-ny-nokkel', String(falsk._nokkel));
          this.sjekk('og står ikke igjen i feltet', felt.value === '');
          this.sjekk('og havner ikke i prosjektet', !JSON.stringify(App.P).includes('oppdiktet-ny-nokkel'));
        }
        const glem = document.getElementById('makinFaneGlem');
        this.sjekk('rørfanen har «Glem nøkkelen»', !!glem);
        if (glem) { glem.click(); this.sjekk('og den glemmer den', falsk._nokkel === null); }
        falsk._nokkel = NOKKEL;
      }

      /* ---- et anlegg i sone 33 får punktene fra en fil i sone 32 regnet om ---- */
      {
        const c = App.nyttAnlegg('ror', 'Sone 33');
        c.ror.sone = 33;
        c.ror.makin = { orgId: 7, prosjektId: PROSJEKT, prosjektnavn: 'Prøvefelt Makin', systemer: [M1], koder: null, sistHentet: null, antall: 0 };
        App.P.anlegg.push(c);
        App.byttAnlegg(c.id);
        kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(false), 32) }]);
        const ok = await MakinUI.hent(App.anlegg());
        const d = App.anlegg();
        this.sjekk('valgte maskiner sendes som liste', JSON.stringify(bestilt[bestilt.length - 1].systemer) === JSON.stringify([M1]),
          JSON.stringify(bestilt[bestilt.length - 1]));
        const o32 = Geo.tilUtm(58.1412, 7.0705, 32);
        const [la, lo] = Ror.tilLatLon({ n: o32.y, o: o32.x }, 32);
        const i33 = Geo.tilUtm(la, lo, 33);
        const p1 = d.ror.punkter.find(p => p.id === 'mk-1');
        this.sjekk('anlegget beholder sone 33', ok === true && d.ror.sone === 33, String(d.ror.sone));
        this.sjekk('punktene er regnet om fra 32 til 33', !!p1 && Math.abs(p1.o - i33.x) < 0.002 && Math.abs(p1.n - i33.y) < 0.002,
          p1 ? `${(p1.o - i33.x).toFixed(3)} / ${(p1.n - i33.y).toFixed(3)}` : 'mangler');
        this.sjekk('kilden noterer omregningen', !!d.ror.kilder[0].regnetOm && d.ror.kilder[0].regnetOm.fra === 32
          && d.ror.kilder[0].regnetOm.til === 33, JSON.stringify(d.ror.kilder[0]));
      }

      /* ---- knappen synes bare på Makin-anlegget ---- */
      {
        const makinId = App.P.aktivt;
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Vanlig.xml', {}, { sone: 32, maal: 'nytt' });
        this.sjekk('kartknappen synes ikke på et vanlig røranlegg', App.erRor() && !App.anlegg().ror.makin && !synlig('verktoyRorMakin'));
        App.byttAnlegg(makinId);
        this.sjekk('men på Makin-anlegget', synlig('verktoyRorMakin'));
      }

      /* ---- koblingen overlever lagring og åpning ---- */
      {
        const fasit = JSON.stringify(App.anlegg().ror.makin);
        const id = App.P.aktivt;
        await Lager.lagre(lagret, App.P);
        const raa = await Lager.hent(lagret);
        this.sjekk('fila har ingen nøkkel', !JSON.stringify(raa).includes(NOKKEL));
        App.P = App.moderniserProsjekt(Object.assign(App.nyttProsjekt(), raa));
        const e = App.P.anlegg.find(x => x.id === id);
        this.sjekk('ror.makin overlever lagring og åpning', !!e && JSON.stringify(e.ror.makin) === fasit,
          e ? JSON.stringify(e.ror.makin) : 'anlegget mangler');
      }

      /* ---- når prosjektet åpnes, hentes Makin-anlegget på nytt av seg selv ----
         (brukerens ønske 2026-10-19). Likt Makin: prosjektet røres ikke. Nytt i
         Makin: punktene byttes, ett angresteg. Uten nøkkel: bare en linje. */
      {
        App.P = App.nyttProsjekt();
        App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
        const b = App.nyttAnlegg('ror', 'Åpnes på nytt');
        b.ror.makin = { orgId: 7, prosjektId: PROSJEKT, prosjektnavn: 'Prøvefelt Makin', systemer: null, koder: null, sistHentet: null, antall: 0 };
        App.P.anlegg.push(b);
        App.byttAnlegg(b.id);
        kø.length = 0;
        kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(false)) }]);
        await MakinUI.hent(App.anlegg());
        App.P.navn = lagret;
        await Lager.lagre(lagret, App.P);
        const apne = async svar => {
          const n = bestilt.length;
          if (svar) kø.push(svar);
          await App.apne(lagret);
          if (svar) await venteTil(() => bestilt.length > n && !MakinUI._holder && /Makin|likt/.test(linje()), 4000);
          return bestilt.length - n;
        };

        const n1 = await apne([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(false)) }]);
        this.sjekk('åpning henter Makin-anlegget på nytt', n1 === 1, String(n1));
        this.sjekk('  likt Makin: statuslinja sier det', /er likt Makin \(12 punkt\)/.test(linje()), linje());
        this.sjekk('  og prosjektet er urørt – ingenting ulagret, ingen angrepost',
          !App.harUlagret() && App.historikk.bakover.length === 0, App.historikk.bakover.length + ' poster');

        const n2 = await apne([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(true)) }]);
        const c = App.P.anlegg.find(x => x.ror && x.ror.makin);
        this.sjekk('nytt i Makin: punktene byttes ved åpning', n2 === 1 && !!c && c.ror.punkter.some(p => p.id === 'mk-13')
          && !c.ror.punkter.some(p => p.id === 'mk-12'), c ? c.ror.punkter.map(p => p.id).join(',') : 'mangler');
        this.sjekk('  statuslinja sier at det ble hentet', /hentet på nytt: 12 punkt fra Makin · 1 nye, 1 borte, 1 endret/.test(linje()), linje());
        this.sjekk('  og det er ett angresteg', App.historikk.bakover.length === 1, String(App.historikk.bakover.length));

        falsk._nokkel = null;
        const n3 = await apne(null);
        await this.vent(50);
        this.sjekk('uten nøkkel hentes ingenting ved åpning', n3 === 0, String(n3));
        this.sjekk('  ingen dialog, bare en linje', !apen() && /legg inn nøkkelen/.test(linje()), linje());
        falsk._nokkel = NOKKEL;

        kø.push(Object.assign(new Error('Makin svarte ikke'), { art: 'nett' }));
        await App.apne(lagret);
        const foerFeil = JSON.stringify(App.P);
        await venteTil(() => /ikke hentet på nytt/.test(linje()), 4000);
        this.sjekk('en feil ved åpning gir en linje og lar prosjektet stå', !apen() && /ikke hentet på nytt: Makin svarte ikke/.test(linje())
          && JSON.stringify(App.P) === foerFeil, linje());
      }
    } finally {
      MakinUI.klient = ekteKlient;
      document.getElementById('dialog').classList.add('skjult');
      try { await Lager.slett(lagret); } catch (e) { /* da får det stå */ }
      await this._rorTilbake(foer);
    }
  },

  /**
   * Låsen på Makin-anlegget, kopien og dobbelttellingen.
   *
   * Bare punktsettet er låst: ingen fil kan legges inn i Makin-anlegget – ikke
   * fra importdialogen, «Importer nyere fil» eller en fil sluppet på kartet.
   * «Lag en kopi» gir et vanlig anlegg som kan få filer, og som en ny henting
   * ikke rører. Finnes kopien, telles originalen ikke med i avviket,
   * kryssingen og rapportene – ellers sto de samme rørene der to ganger.
   * Rettingene er fortsatt lov på Makin-anlegget.
   */
  async makinLaas() {
    const foer = JSON.stringify(App.P);
    const ekteKlient = MakinUI.klient;
    const PROSJEKT = '123e4567-e89b-12d3-a456-426614174000';
    const kø = [];
    const falsk = {
      nokkel: () => 'oppdiktet-nokkel-proeve',
      lagreNokkel: () => true,
      glemNokkel() {},
      async kall(hva) { throw new Error('ukjent kall i prøven: ' + hva); },
      async hentEksport() {
        const svar = kø.shift();
        if (!svar) throw new Error('prøven hadde ikke noe svar i køen');
        return { filer: svar };
      }
    };
    // samme punkt som i makinHenting: henting 2 har mistet mk-12 og fått mk-13
    const sett = andre => {
      const p = [];
      for (let i = 0; i < 8; i++) p.push({ id: 'mk-' + (i + 1), kode: '110 PE', x: i * 10, y: 0, z: 20 - i * 0.1 + (andre && i === 1 ? 0.05 : 0) });
      for (let i = 0; i < 4; i++) p.push({ id: 'mk-' + (i + 9), kode: 'vann 63', x: i * 10, y: 1.5, z: 19.5 });
      if (andre) { p.splice(11, 1); p.push({ id: 'mk-13', kode: '110 PE', x: 80, y: 0, z: 19.2 }); }
      return p;
    };
    const apen = () => !document.getElementById('dialog').classList.contains('skjult');
    const venteTil = async (f, ms = 3000) => {
      const t = Date.now();
      while (!f() && Date.now() - t < ms) await this.vent(20);
      return f();
    };
    const synlig = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('skjult'); };
    const maal = () => [...document.querySelectorAll('#dialoginnhold input[name="rorMaal"]')];
    const finn = id => App.P.anlegg.find(x => x.id === id);
    const fane = () => document.getElementById('rorInnhold');
    // forslagene om samme rør kommer like etter en import med dialog – «Senere» lukker uten å røre noe
    const senere = async () => {
      await this.vent(50);
      const s = document.getElementById('rorSporSenere');
      if (s && apen()) s.click();
    };
    try {
      MakinUI.klient = falsk;
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();

      /* ---- et vanlig røranlegg og et Makin-anlegg ---- */
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Vanlig.xml', {}, { sone: 32, maal: 'nytt' });
      const vanligId = App.P.aktivt;
      const m = App.nyttAnlegg('ror', 'Prøvefelt Makin');
      const mId = m.id;
      m.ror.sone = 32;
      m.ror.makin = { orgId: 7, prosjektId: PROSJEKT, prosjektnavn: 'Prøvefelt Makin', systemer: null, koder: null, sistHentet: null, antall: 0 };
      App.P.anlegg.push(m);
      App.byttAnlegg(mId);
      kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(false)) }]);
      const ok1 = await MakinUI.hent(m);
      this.sjekk('Makin-anlegget er hentet', ok1 === true && App.P.aktivt === mId && finn(mId).ror.punkter.length === 12,
        String(finn(mId).ror.punkter.length));

      /* ---- knappene på Makin-anlegget ---- */
      App.visFane('ror');
      this.sjekk('rørfanen viser «Hentet fra Makin <tid> · <prosjektnavn>»',
        /Hentet fra Makin [\s\S]*· Prøvefelt Makin/.test(fane().textContent));
      const kopiknapp = () => fane().querySelector('#makinFaneKopi');
      this.sjekk('og knappene «Lag en kopi» og «Bytt nøkkel»', !!kopiknapp() && /Lag en kopi/.test(kopiknapp().textContent)
        && !!fane().querySelector('#makinFaneBytt'));
      this.sjekk('«Importer nyere fil» finnes ikke på Makin-anlegget', !fane().querySelector('#rorImportNy'));
      this.sjekk('kartknappen «Importer rør» er skjult, «Hent fra Makin» vises', !synlig('verktoyRorImport') && synlig('verktoyRorMakin'));
      this.sjekk('rettingsknappene vises som før', ['verktoyRorAv', 'verktoyRorBryt', 'verktoyRorKoble', 'verktoyRorEndre'].every(synlig));

      /* ---- importdialogen: Makin-anlegget er ikke et mål ---- */
      {
        const venter = RorUI.importerTekst(this._rorXml(), 'asbuilts_Ny.xml', {});
        await venteTil(() => apen() && maal().length > 0);
        const verdier = maal().map(x => x.value).join(',');
        this.sjekk('importdialogen har bare det vanlige anlegget som mål', verdier === 'anlegg:' + vanligId + ',nytt', verdier);
        this.sjekk('og «Nytt røranlegg» er valgt', maal().some(x => x.value === 'nytt' && x.checked));
        const avbryt = document.getElementById('rorAvbryt');
        if (avbryt) avbryt.click(); else document.getElementById('dialog').classList.add('skjult');
        await Promise.race([venter, this.vent(500)]);
      }

      /* ---- leggInn: «legg til» og «anlegg:<id>» på Makin-anlegget gir et nytt ---- */
      {
        const antall = App.P.anlegg.length, punkt = finn(mId).ror.punkter.length;
        const ok = await RorUI.importerTekst(this._rorXml(), 'asbuilts_LeggTil.xml', {}, { sone: 32, maal: 'leggTil' });
        this.sjekk('«legg til» mens Makin-anlegget er oppe gir et nytt anlegg', ok === true && App.P.anlegg.length === antall + 1
          && finn(mId).ror.punkter.length === punkt && App.P.aktivt !== mId && !App.anlegg().ror.makin,
          `${antall} → ${App.P.anlegg.length}, ${finn(mId).ror.punkter.length} punkt`);
        App.byttAnlegg(vanligId);
        const ok2 = await RorUI.importerTekst(this._rorXml(), 'asbuilts_Maal.xml', {}, { sone: 32, maal: 'anlegg:' + mId });
        this.sjekk('«anlegg:<id>» på Makin-anlegget gir også et nytt', ok2 === true && App.P.anlegg.length === antall + 2
          && finn(mId).ror.punkter.length === punkt, `${antall} → ${App.P.anlegg.length}, ${finn(mId).ror.punkter.length} punkt`);
      }

      /* ---- dra og slipp mens Makin-anlegget er oppe ---- */
      {
        App.byttAnlegg(mId);
        const antall = App.P.anlegg.length, punkt = finn(mId).ror.punkter.length;
        const dt = new DataTransfer();
        dt.items.add(new File([this._rorXml()], 'asbuilts_Sluppet.xml', { type: 'text/xml' }));
        document.querySelector('.kartflate').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
        await venteTil(() => apen() && maal().length > 0);
        this.sjekk('en fil sluppet på kartet åpner dialogen med «Nytt røranlegg» valgt',
          maal().some(x => x.value === 'nytt' && x.checked) && !maal().some(x => x.value === 'leggTil' || x.value === 'anlegg:' + mId),
          maal().map(x => x.value + (x.checked ? '*' : '')).join(','));
        const importer = document.getElementById('rorImporter');
        if (importer) importer.click();
        await venteTil(() => App.P.anlegg.length === antall + 1);
        await senere();
        this.sjekk('og gir et nytt anlegg – Makin-anlegget har like mange punkt som før',
          App.P.anlegg.length === antall + 1 && finn(mId).ror.punkter.length === punkt,
          `${antall} → ${App.P.anlegg.length}, ${finn(mId).ror.punkter.length} punkt`);
      }

      /* ---- «Lag en kopi» ---- */
      let kId = null;
      {
        App.byttAnlegg(mId);
        App.visFane('ror');
        const antall = App.P.anlegg.length, poster = App.historikk.bakover.length;
        const punktFoer = JSON.stringify(finn(mId).ror.punkter);
        if (kopiknapp()) kopiknapp().click();
        const k = App.anlegg();
        kId = k.id;
        this.sjekk('«Lag en kopi» gir et nytt, aktivt anlegg', App.P.anlegg.length === antall + 1 && kId !== mId,
          `${antall} → ${App.P.anlegg.length}`);
        this.sjekk('  rett etter originalen', App.P.anlegg.indexOf(k) === App.P.anlegg.findIndex(x => x.id === mId) + 1);
        this.sjekk('  uten Makin-koblingen, med kopiAv', !!k.ror && !k.ror.makin && k.ror.kopiAv === mId, JSON.stringify(k.ror && k.ror.kopiAv));
        this.sjekk('  med navnet «… (kopi)» og de samme punktene', k.navn === 'Prøvefelt Makin (kopi)'
          && JSON.stringify(k.ror.punkter) === punktFoer, k.navn);
        /* Angrelista holder høyst `grense` steg: sent i en full kjøring er den full, og da
           er «ett steg til» det samme som at lengden står på grensa. */
        this.sjekk('  i ett angresteg', App.historikk.bakover.length === Math.min(poster + 1, App.historikk.grense),
          `${poster} → ${App.historikk.bakover.length}`);
        this.sjekk('kopien har «Importer rør» og «Importer nyere fil», ikke «Hent fra Makin»',
          synlig('verktoyRorImport') && !synlig('verktoyRorMakin') && !!fane().querySelector('#rorImportNy'));
        await App.angre();
        this.sjekk('angre tar kopien bort', App.P.anlegg.length === antall && !finn(kId) && App.P.aktivt === mId);
        await App.gjorOm();
        this.sjekk('og gjør om gir den tilbake', !!finn(kId) && App.P.aktivt === kId);
        const n = finn(kId) ? finn(kId).ror.punkter.length : 0;
        const ok = await RorUI.importerTekst(this._rorXml(), 'asbuilts_Kopi.xml', {}, { sone: 32, maal: 'leggTil' });
        this.sjekk('en fil kan legges til i kopien', ok === true && App.P.aktivt === kId && finn(kId).ror.punkter.length === n + 50
          && App.P.anlegg.length === antall + 1, `${n} → ${finn(kId) && finn(kId).ror.punkter.length}`);
      }

      /* ---- en ny henting rører originalen, ikke kopien ---- */
      {
        const kopi = JSON.stringify(finn(kId).ror);
        kø.push([{ navn: 'eksport.sos', tekst: this._makinSosi(sett(true)) }]);
        const ok = await MakinUI.hent(finn(mId));
        const ider = finn(mId).ror.punkter.map(p => p.id);
        this.sjekk('en ny henting endrer originalen', ok === true && ider.includes('mk-13') && !ider.includes('mk-12'), ider.join(','));
        this.sjekk('men ikke kopien', JSON.stringify(finn(kId).ror) === kopi);
      }

      /* ---- dobbelttellingen ---- */
      {
        const ider = () => App._innmalteRor().map(x => x.anlegg);
        const telles = id => typeof App.telles === 'function' && App.telles(finn(id));
        this.sjekk('_innmalteRor har kopien og ikke originalen', ider().includes(kId) && !ider().includes(mId) && ider().includes(vanligId),
          ider().join(','));
        this.sjekk('App.telles sier det samme', telles(kId) && !telles(mId) && telles(vanligId));
        App.byttAnlegg(mId);
        App.visFane('ror');
        this.sjekk('rørfanen på originalen sier at kopien telles i stedet', /telles ikke/.test(fane().textContent));
        App.byttAnlegg(kId);
        const opasitet = [];
        // rørstrekene, ikke den mørke kanten under – se Kart.tegnAnnetRor
        Kart.lag.andre.eachLayer(l => { if (l instanceof L.Polyline && l.options.className === 'annetror') opasitet.push(l.options.opacity); });
        this.sjekk('kartet viser originalen dempet, det vanlige anlegget fullt',
          opasitet.some(o => o <= 0.3) && opasitet.some(o => o >= 0.8),
          [...new Set(opasitet)].join(','));
        const i = App.P.anlegg.findIndex(x => x.id === kId);
        const [ut] = App.P.anlegg.splice(i, 1);
        this.sjekk('uten kopien har _innmalteRor originalen', ider().includes(mId) && telles(mId), ider().join(','));
        App.P.anlegg.splice(i, 0, ut);
      }

      /* ---- rettingene er lov på Makin-anlegget ---- */
      {
        App.byttAnlegg(mId);
        const r = finn(mId).ror;
        const p = r.punkter.find(x => x.id === 'mk-4');
        const [lat, lon] = Ror.tilLatLon(p, r.sone);
        Kart.settModus('rorAv');
        Kart.kart.setView([lat, lon], 19);
        RorUI.kartklikk('rorAv', L.latLng(lat, lon));
        this.sjekk('«rør av» virker på Makin-anlegget', finn(mId).ror.retting.av.includes('mk-4'), JSON.stringify(finn(mId).ror.retting.av));
        Kart.settModus('rediger');
      }
    } finally {
      MakinUI.klient = ekteKlient;
      document.getElementById('dialog').classList.add('skjult');
      await this._rorTilbake(foer);
    }
  },

  /**
   * En oppdiktet SOSI-fil i samme form som Makin' Excavator skriver: ett
   * .PUNKT per innmåling, navnet i ..NAME og koden i ..OBJTYPE, tallene i
   * millimeter. `punkter` er {id, kode, x, y, z} i meter fra et punkt ved
   * Ydestad, i `sone`.
   */
  _makinSosi(punkter, sone = 32) {
    const o = Geo.tilUtm(58.1412, 7.0705, sone);
    const mm = v => Math.round(v * 1000);
    const rader = ['.HODE', '..TEGNSETT UTF-8', '..TRANSPAR', `...KOORDSYS ${sone - 10}`, '...ORIGO-NØ 0 0', '...ENHET 0.001',
      '..SOSI-VERSJON 5.0', '..DATO 20261001'];
    punkter.forEach((p, i) => rader.push(`.PUNKT ${i + 1}:`, `..NAME ${p.id}`, `..OBJTYPE ${p.kode}`,
      '..CreateTime "2026-10-01 10:00:00"', '..NØH', `${mm(o.y + p.y)} ${mm(o.x + p.x)} ${mm(p.z)}`));
    rader.push('.SLUTT');
    return rader.join('\r\n');
  },

  /**
   * Sonen rørene regnes i, følger fila når prosjektet bare har rør.
   *
   * Sonen settes én gang per prosjekt. Ble fila lest i feil sone ved
   * importen, sto regnesonen igjen etter at sonen ble rettet i rørfanen:
   * punktene ved Ydestad lest i sone 33 ligger på 13° Ø, og alt ble regnet
   * i sone 33 videre.
   */
  async rorSone() {
    const foer = JSON.stringify(App.P);
    const soneFoer = App.sone, satt = App._soneSatt;
    const ekte = Terreng.prototype.lastKorridorer;
    try {
      App.P = App.nyttProsjekt();
      App._soneSatt = false;
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 33, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      this.sjekk('feil sone i fila gir feil regnesone', App.sone === 33, String(App.sone));
      App.visFane('ror');
      const valg = document.getElementById('rorSoneFane');
      valg.value = '32';
      valg.dispatchEvent(new Event('change'));
      /* Selve beregningen, ikke en ventetid: rett etter byttet står det gamle
         resultatet i sone 33 der ennå, og det er det en ventetid kan se. */
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      this.sjekk('rettes sonen i rørfanen, følger regnesonen med', App.sone === 32, String(App.sone));
      const r = App.resultat;
      this.sjekk('og resultatet er regnet i den', r && r.type === 'ror' && r.sone === 32, r && String(r.sone));
      const pr = r && r.profiler.get(r.linjer[0].id);
      this.sjekk('og terrenget finnes langs røret', pr && Number.isFinite(pr.minOverdekning),
        pr && String(pr.minOverdekning));

      /* FRAM OG TILBAKE MIDT I EN NEDLASTING. Tilbake til 33 lager et nytt
         terreng og begynner å hente; fram til 32 før den er ferdig lager enda et
         nytt, tomt terreng – og nøkkelen fra første runde i 32 sa at alt var
         lastet. Hvert rør fikk «terrengdata mangler». */
      let slipp;
      const sperre = new Promise(los => { slipp = los; });
      let kall = 0;
      Terreng.prototype.lastKorridorer = async function () {
        if (++kall === 1) await sperre;
        return ekte.apply(this, arguments);
      };
      App.P.ror.sone = 33;
      const tilbake = App.beregnRor();
      App.P.ror.sone = 32;
      await App.beregnRor();
      slipp();
      await tilbake;
      Terreng.prototype.lastKorridorer = ekte;
      const r2 = App.resultat;
      const pr2 = r2 && r2.profiler.get(r2.linjer[0].id);
      this.sjekk('fram og tilbake mellom sonene gir fortsatt terreng', pr2 && Number.isFinite(pr2.minOverdekning),
        pr2 && String(pr2.minOverdekning));

      /* Har prosjektet en veg, er det vegen som bestemmer – også når prosjektet
         åpnes med røret oppe, før vegen er regnet. */
      const veg = App.nyttAnlegg('veg', 'Veg i sone 32');
      veg.ip = [{ lat: 58.14, lon: 7.07, r: 0 }, { lat: 58.141, lon: 7.072, r: 0 }];
      App.P.anlegg.push(veg);
      App._soneSatt = false;
      App.P.ror.sone = 33;
      await App.beregnRor();
      this.sjekk('med en veg i prosjektet er det vegen som bestemmer sonen', App.sone === 32, String(App.sone));
      /* SOSI HAR TALLENE FRA FILA, OG FILA SIN SONE. Regnesonen er vegens
         (32), fila er i 33: linjene står i 32, men SOSI-fila skal ha det som kom
         inn. Hver rad i millimeter skal finnes som et punkt i fila. */
      {
        const xml = this._rorXml();
        const meter = s => { const neg = s[0] === '-', t = (neg ? s.slice(1) : s).padStart(4, '0'); return (neg ? '-' : '') + t.slice(0, -3) + '.' + t.slice(-3); };
        const iFila = rad => xml.includes('>' + rad.split(' ').map(meter).join(' ') + '</CgPoint>');
        const noh = sos => {
          const r = sos.split('\r\n'), ut = [];
          r.forEach((x, i) => { if (x === '..NØH') for (let j = i + 1; j < r.length && /^-?\d+ -?\d+ -?\d+$/.test(r[j]); j++) ut.push(r[j]); });
          return ut;
        };
        const sos = RorEksport.sosi(App, App.resultat), rader = noh(sos);
        this.sjekk('SOSI: tallene fra fila og fila sin sone – ikke regnesonen', rader.length > 20 && rader.every(iFila)
          && sos.includes('...KOORDSYS 23'), rader.filter(r => !iFila(r)).slice(0, 2).concat(sos.split('\r\n').filter(r => /KOORDSYS/.test(r))).join(' | '));
        /* Samlefila står også i fila sin sone når man står i røranlegget. Rundgangen er bare dette
           anlegget og to andre som ikke står i den – vegen (32) og et innmålt fra en fil i 32 – så
           vegen ikke må regnes; de to skal stå utenfor, og svaret si hvorfor. */
        const ekteGjennom = Rapport.gjennomAlleAnlegg, ekteNed = Rapport.lastNed, filer = [];
        Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold }); };
        const andre = [
          [{ erTomt: () => false, erRor: () => false, sone: 32, P: {} }, {}, { navn: 'Vegen', type: 'veg' }],
          [{ erTomt: () => false, erRor: () => true, sone: 33, P: { ror: { sone: 32, punkter: [{ o: 1, n: 1, z: 1 }], plan: null } } },
            { plan: false }, { navn: 'Et annet innmålt', type: 'ror' }]];
        Rapport.gjennomAlleAnlegg = async hent => {
          const a = App.P.anlegg.find(x => x.id === App.P.aktivt), tatt = [], hoppet = [];
          for (const [a2, res, anl] of [[App, App.resultat, a]].concat(andre)) {
            try { tatt.push({ anlegg: anl, bit: await hent(a2, res, anl, tatt.length) }); } catch (e) { hoppet.push({ anlegg: anl, grunn: e.message }); }
          }
          return { tatt, hoppet };
        };
        try { await Rapport.eksporterAlle('sosi'); } finally { Rapport.gjennomAlleAnlegg = ekteGjennom; Rapport.lastNed = ekteNed; }
        const samle = filer.length ? filer[0].innhold : '', raderS = noh(samle), svarS = document.getElementById('eksportsvar').textContent;
        this.sjekk('  og samlefila – i fila sin sone, med tallene fra fila', samle.includes('...KOORDSYS 23') && raderS.length === rader.length
          && raderS.every(iFila), filer.length ? samle.split('\r\n').filter(r => /KOORDSYS|^!/.test(r)).join(' | ') : svarS);
        this.sjekk('  og det som står i en annen sone, står utenfor – med hvorfor', svarS.includes('Vegen (annen UTM-sone (32) enn fila (33))')
          && svarS.includes('Et annet innmålt (innmålingen er i UTM 32, fila i UTM 33 – eksporter anlegget for seg)'), svarS);
      }
      /* Og rørfanen viser de samme lengdene som rapporten, også når fila er i en
         annen sone enn regnesonen. Fanen bygde linjene i filas sone: 0,1 m
         forskjell på 200 m her. */
      const l = App.resultat.linjer.find(x => x.kode === '90PE' && x.lengde > 150);
      const knapp = l && document.querySelector(`#rorInnhold [data-linje="${CSS.escape(l.id)}"]`);
      const ventet = l && Rapport.tall(l.lengde * (App.resultat.bakkefaktor || 1), 1) + ' m';
      this.sjekk('rørfanen viser lengden fra beregningen', !!knapp && knapp.textContent.includes(ventet),
        knapp ? knapp.textContent + ' / ' + ventet : 'mangler');
    } finally {
      Terreng.prototype.lastKorridorer = ekte;
      await this._rorTilbake(foer);
      App.sone = soneFoer; App._soneSatt = satt;
    }
  },

  /** Rørene i kartet: én strek per rør, objektene, og rørene som bakgrunn for en veg. */
  async rorKart() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const streker = [], merker = [];
      Kart.lag.ror.eachLayer(l => {
        if (l instanceof L.Polyline && l.options.interactive !== false) streker.push(l);
        if (l instanceof L.Marker) merker.push(l);
      });
      this.sjekk('én strek per rør', streker.length === 4, String(streker.length));
      this.sjekk('muffen står i kartet', merker.length === 1, String(merker.length));
      const tips = String(streker[0] && streker[0].getTooltip() && streker[0].getTooltip().getContent());
      this.sjekk('verktøytipset har koden som tekst', /90PE|180 PE|32PE/.test(tips), tips);
      this.sjekk('og overdekningen', /overdekning/.test(tips), tips);
      this.sjekk('kartet viser rørene', !!streker[0] && Kart.kart.getBounds().intersects(streker[0].getBounds()));
      const v = App.nyttAnlegg('veg', 'Veg');
      App.P.anlegg.push(v);
      App.byttAnlegg(v.id);
      await this.vent(150);
      let bak = 0;
      Kart.lag.andre.eachLayer(l => { if (l instanceof L.Polyline) bak++; });
      this.sjekk('rørene tegnes dempet bak vegen', bak >= 4, String(bak));
      let igjen = 0;
      Kart.lag.ror.eachLayer(() => igjen++);
      this.sjekk('rørlaget er tomt når vegen står oppe', igjen === 0, String(igjen));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * TO RØRANLEGG SAMTIDIG: det som ikke er oppe, tegnes fullt – fargen etter
   * koden, tykkelsen etter dimensjonen og punktobjektene – ikke som en grå
   * strek. Et klikk på det i Rediger bytter dit. Et Makin-anlegg med en kopi
   * tegnes svakt og uten objekter, så kopien oppå er den man ser.
   */
  async rorAndreFullt() {
    const foer = JSON.stringify(App.P);
    const foerModus = Kart.modus;
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const forste = App.P.aktivt;
      const andre = App.kopierAnlegg(forste);
      await this.ventPaBeregning(30000);
      this.sjekk('to røranlegg, det andre er oppe', !!andre && App.P.aktivt === andre.id
        && App.P.anlegg.filter(a => a.type === 'ror').length === 2, String(App.P.aktivt));
      const samle = () => {
        const streker = [], merker = [];
        Kart.lag.andre.eachLayer(l => {
          if (l instanceof L.Polyline && l.options.className === 'annetror') streker.push(l);
          if (l instanceof L.Marker && l.options.pane === 'andreAnlegg') merker.push(l);
        });
        return { streker, merker };
      };
      let { streker, merker } = samle();
      this.sjekk('det første anlegget tegnes med én strek per rør', streker.length === 4, String(streker.length));
      const farger = new Set(streker.map(l => l.options.color));
      this.sjekk('  i fargene etter koden, ikke grått', !farger.has(Farger.blekkSvak) && farger.size >= 2, [...farger].join(', '));
      this.sjekk('  med tykkelse etter dimensjonen', new Set(streker.map(l => l.options.weight)).size >= 2,
        streker.map(l => l.options.weight).join(', '));
      this.sjekk('  og muffen står i kartet', merker.length === 1, String(merker.length));
      const tips = String(streker[0] && streker[0].getTooltip() && streker[0].getTooltip().getContent());
      this.sjekk('verktøytipset sier hvilket anlegg røret hører til', tips.includes(escapeHtml(App.P.anlegg[0].navn || 'Rør')), tips);
      this.sjekk('  under det aktive, i sin egen rute', streker.every(l => l.options.pane === 'andreAnlegg'));
      let aktive = 0;
      Kart.lag.ror.eachLayer(l => { if (l instanceof L.Polyline && l.options.rorId) aktive++; });
      this.sjekk('det aktive tegnes som før', aktive === 4, String(aktive));

      // utenfor Rediger gjør et klikk ingenting – det kan være et verktøy som er på
      Kart.modus = 'tegn';
      streker[0].fire('click', { latlng: streker[0].getLatLngs()[0], originalEvent: new MouseEvent('click') });
      this.sjekk('utenfor Rediger bytter ikke et klikk anlegg', App.P.aktivt === andre.id, String(App.P.aktivt));
      Kart.modus = 'rediger';
      streker[0].fire('click', { latlng: streker[0].getLatLngs()[0], originalEvent: new MouseEvent('click') });
      this.sjekk('i Rediger bytter et klikk dit', App.P.aktivt === forste, String(App.P.aktivt));
      await this.ventPaBeregning(30000);

      // et Makin-anlegg med en kopi: svakt, uten objekter
      App.P.anlegg.find(a => a.id === forste).ror.makin = { prove: true };
      andre.ror.kopiAv = forste;
      App.byttAnlegg(andre.id);
      await this.ventPaBeregning(30000);
      ({ streker, merker } = samle());
      this.sjekk('et Makin-anlegg med en kopi tegnes svakt', streker.length === 4 && streker.every(l => l.options.opacity <= 0.3),
        streker.map(l => l.options.opacity).join(', '));
      this.sjekk('  og uten objektene', merker.length === 0, String(merker.length));
    } finally {
      Kart.modus = foerModus;
      await this._rorTilbake(foer);
    }
  },

  /** Rørfanen: lista, valget, innstillingene og kodene. */
  async rorFane() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const fane = document.getElementById('rorInnhold');
      const knapper = fane.querySelectorAll('[data-linje]');
      this.sjekk('fanen lister fire rør', knapper.length === 4, String(knapper.length));
      this.sjekk('koden står som tekst i lista', /90PE/.test(fane.textContent) && /180 PE/.test(fane.textContent));
      this.sjekk('velgeren over profilen har fire valg', document.getElementById('ror_velg').options.length === 4);
      this.sjekk('det lengste røret er valgt fra start', RorUI.valgt === App.resultat.linjer
        .slice().sort((a, b) => b.lengde - a.lengde)[0].id, RorUI.valgt);
      knapper[knapper.length - 1].click();
      this.sjekk('et klikk i lista velger røret', RorUI.valgt === knapper[knapper.length - 1].dataset.linje);
      const forrige = RorUI.valgt;
      RorUI.blaa(1);
      this.sjekk('▶ går videre', RorUI.valgt !== forrige);
      /* Pilene gikk til tverrprofilen og kastet en TypeError ved hvert trykk. */
      let kastet = null;
      const fang = e => { kastet = e.message; e.preventDefault(); };
      window.addEventListener('error', fang);
      const foerPil = RorUI.valgt;
      try {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        await this.vent(50);
      } finally { window.removeEventListener('error', fang); }
      this.sjekk('venstre pil blar til forrige rør', !kastet && RorUI.valgt !== foerPil, kastet || RorUI.valgt);
      const maks = document.getElementById('rorMaksAvstand');
      maks.value = '9'; maks.dispatchEvent(new Event('change'));
      this.sjekk('maks avstand lagres i malen', App.P.mal.maksAvstand === 9);
      await this.ventPaBeregning(30000);
      await this.vent(400);
      this.sjekk('og linjene trekkes på nytt', App.resultat.linjer.filter(l => l.kode === '90PE').length === 0,
        String(App.resultat.linjer.length));
      await App.angre();
      await this.vent(400);
      this.sjekk('angre gir 25 m tilbake', App.P.mal.maksAvstand === 25);
      /* MUFFER SOM BRO: av fra start, på med knappen, angre tar den av igjen.
         Selve regelen prøves i test/rorprove.js (7b). */
      App.visFane('ror');
      const bro = document.getElementById('rorMuffeBro');
      this.sjekk('knappen «Muffer og bend binder rørene sammen» står i fanen', !!bro);
      if (bro) {
        this.sjekk('  og er av fra start', !bro.checked && !App.P.mal.muffeBro);
        bro.checked = true; bro.dispatchEvent(new Event('change'));
        await this.ventPaBeregning(30000);
        await this.vent(300);
        this.sjekk('  på lagres i malen', App.P.mal.muffeBro === true);
        this.sjekk('  og fanen sier hva den gjorde', /binder|Ingen muffe/.test(document.getElementById('rorInnhold').textContent));
        this.sjekk('  og beregningen gikk gjennom', !!App.resultat && Array.isArray(App.resultat.bygg.broer));
        await App.angre();
        await this.vent(400);
        this.sjekk('  angre slår den av igjen', !App.P.mal.muffeBro);
      }
      App.visFane('rorkoder');
      const kodeVis = document.querySelector('#rorKoder tr[data-kode="32PE"] [data-felt="vis"]');
      this.sjekk('Koder-fanen har tabellen', !!kodeVis);
      if (kodeVis) {
        kodeVis.checked = false; kodeVis.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('en kode kan slås av', App.P.ror.koder['32PE'].vis === false);
      }
      /* Samme grense for dimensjonen som når prosjektet åpnes – ellers sto
         5 000 mm til neste angre, og forsvant da uten et ord. */
      const dim = document.querySelector('#rorKoder tr[data-kode="90PE"] [data-felt="dim"]');
      if (dim) {
        dim.value = '5000'; dim.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('en dimensjon over 3 000 mm tas ikke imot', App.P.ror.koder['90PE'].dim === null,
          String(App.P.ror.koder['90PE'].dim));
      }
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Rettingen: bryt, koble, slå av og på – og angre. */
  async rorRetting() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const antall = kode => App.resultat.linjer.filter(l => l.kode === kode).length;
      Kart.kart.setView(ll(105, 0), 19);
      Kart.settModus('rorBryt');
      this.sjekk('knappen viser at Bryt er på', document.getElementById('verktoyRorBryt').classList.contains('aktiv'));
      const lang = App.resultat.linjer.find(l => l.kode === '90PE' && l.lengde > 150);
      RorUI.velgLinje(lang.id);
      RorUI.kartklikk('rorBryt', ll(105, 0));
      /* Bruddet gir begge halvdelene nye ender og dermed ny id. Valget hoppet
         da til det lengste røret i anlegget – 180 PE – i stedet for å bli på
         det røret man jobbet med. */
      this.sjekk('valget blir på røret som ble brutt', String(RorUI.valgt).startsWith('90PE:'), RorUI.valgt);
      /* Med en gang, før den nye beregningen: kartet og lista tegnet det gamle
         resultatet til terrenget var hentet, og bruddet så ikke ut til å virke. */
      const streker = [];
      Kart.lag.ror.eachLayer(l => { if (l instanceof L.Polyline && l.options.interactive !== false) streker.push(l); });
      this.sjekk('bruddet synes i kartet med en gang', streker.length === 5, String(streker.length));
      this.sjekk('og i rørlista', document.querySelectorAll('#rorInnhold [data-linje]').length === 5,
        String(document.querySelectorAll('#rorInnhold [data-linje]').length));
      await this.vent(600);
      this.sjekk('bruddet er lagret', App.P.ror.retting.brudd.length === 1);
      this.sjekk('90PE er nå tre rør', antall('90PE') === 3, String(antall('90PE')));
      Kart.settModus('rorKoble');
      Kart.kart.setView(ll(200, 0), 19);
      RorUI.kartklikk('rorKoble', ll(200, 0));
      this.sjekk('første ende er valgt', !!RorUI._kobleFra);
      Kart.kart.setView(ll(500, 0), 19);
      RorUI.kartklikk('rorKoble', ll(500, 0));
      await this.vent(600);
      this.sjekk('koblingen er lagret', App.P.ror.retting.koble.length === 1);
      this.sjekk('90PE er nå to rør', antall('90PE') === 2, String(antall('90PE')));
      /* TO ENDER PÅ SAMME RØR: den første står fortsatt valgt. Før ble valget
         kastet ved hvert nei, og enden «datt bort». */
      Kart.kart.setView(ll(50, 12), 19);
      RorUI.kartklikk('rorKoble', ll(50, 12));
      Kart.kart.setView(ll(50, 1), 19);
      RorUI.kartklikk('rorKoble', ll(50, 1));
      this.sjekk('begge endene på samme rør: den første står fortsatt valgt',
        !!RorUI._kobleFra && App.P.ror.retting.koble.length === 1, String(App.P.ror.retting.koble.length));
      Kart.kart.setView(ll(50, 12), 19);
      RorUI.kartklikk('rorKoble', ll(50, 12));
      this.sjekk('  og et klikk på samme ende velger den bort', !RorUI._kobleFra);
      /* ULIKE KODER: 180 PE forlenges til enden av 32PE. Her nektet «Koble»
         før – og valget forsvant. */
      const lengde = kode => App.resultat.linjer.filter(l => l.kode === kode).reduce((s, l) => s + l.lengde, 0);
      const foer180 = lengde('180 PE'), foer32 = lengde('32PE');
      Kart.kart.setView(ll(192, 1), 19);
      RorUI.kartklikk('rorKoble', ll(192, 1));
      Kart.kart.setView(ll(50, 12), 19);
      RorUI.kartklikk('rorKoble', ll(50, 12));
      await this.ventPaBeregning(30000);
      await this.vent(400);
      this.sjekk('to rør med ulik kode kan kobles', App.P.ror.retting.koble.length === 2 && !RorUI._kobleFra,
        String(App.P.ror.retting.koble.length));
      this.sjekk('  og røret som ble klikket først, forlenges dit', lengde('180 PE') > foer180 + 100,
        `${foer180.toFixed(1)} → ${lengde('180 PE').toFixed(1)} m`);
      this.sjekk('  mens det andre står som det var', Math.abs(lengde('32PE') - foer32) < 1e-6,
        `${foer32.toFixed(1)} → ${lengde('32PE').toFixed(1)} m`);
      await App.angre();
      await this.vent(400);
      this.sjekk('  og koblingen kan angres', App.P.ror.retting.koble.length === 1);
      Kart.settModus('rorAv');
      Kart.kart.setView(ll(50, 0), 19);
      RorUI.kartklikk('rorAv', ll(50, 0.2));
      this.sjekk('punktet er slått av', App.P.ror.retting.av.length === 1);
      RorUI.kartklikk('rorAv', ll(50, 0.2));
      this.sjekk('og på igjen ved neste klikk', App.P.ror.retting.av.length === 0);
      await App.angre();
      this.sjekk('angre slår det av igjen', App.P.ror.retting.av.length === 1);
      Kart.settModus('rediger');
      this.sjekk('Rediger slår av rettingsmodusen', !document.getElementById('verktoyRorAv').classList.contains('aktiv'));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Endre punkt»: punktene som finnes, kan dras og slettes. Et klikk ved
   * siden av setter ikke inn noe, og et slettet punkt kan tas tilbake.
   */
  async rorPunkt() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      const knapp = document.getElementById('verktoyRorPunkt');
      this.sjekk('knappen «Endre punkt» vises', !!knapp && !knapp.classList.contains('skjult'));
      Kart.kart.setView(ll(55, 0), 19);
      knapp.click();
      this.sjekk('  og slår verktøyet på', Kart.modus === 'rorPunkt' && knapp.classList.contains('aktiv'), Kart.modus);
      let dra = 0;
      Kart.lag.ror.eachLayer(l => { if (l.options && l.options.draggable) dra++; });
      this.sjekk('hvert punkt kan dras', dra === r().punkter.length, `${dra} av ${r().punkter.length}`);
      // et klikk på streken setter ikke inn noe her
      Kart.klikk({ latlng: ll(55, 0.1) });
      this.sjekk('et klikk på røret setter ikke inn et punkt', r().retting.nye.length === 0 && r().retting.koble.length === 0);
      const maalt = r().punkter.find(p => p.kode === '90PE' && Math.abs(p.o - o.x - 30) < 0.01 && Math.abs(p.n - o.y) < 0.01);
      const z = maalt.z;
      App.merk('flyttet målt punkt');
      RorUI.flyttPunkt(maalt.id, ll(30, 2));
      this.sjekk('et dratt punkt står der det ble sluppet, med samme høyde',
        Math.abs(maalt.n - o.y - 2) < 0.01 && maalt.z === z && !!r().retting.flytt[maalt.id]);
      const lengde90 = () => Ror.byggLinjer(r(), App.P.mal, p => ({ x: p.o, y: p.n })).linjer
        .filter(l => l.kode === '90PE').reduce((s, l) => s + l.punkter.length, 0);
      const foerPunkt = lengde90();
      RorUI.punktDialog(maalt.id);
      const slett = document.getElementById('rorPunktSlett');
      this.sjekk('et målt punkt har «Slett punktet»', !!slett);
      if (slett) slett.click();
      this.sjekk('  og er tatt ut av røret', r().retting.av.includes(maalt.id) && lengde90() === foerPunkt - 1,
        `${foerPunkt} → ${lengde90()} punkt på 90PE`);
      this.sjekk('  men målingen står', r().punkter.some(p => p.id === maalt.id && p.z === z));
      RorUI.punktDialog(maalt.id);
      const igjen = document.getElementById('rorPunktIgjen');
      this.sjekk('et slettet punkt kan tas tilbake', !!igjen);
      if (igjen) igjen.click();
      this.sjekk('  og er med i røret igjen', !r().retting.av.includes(maalt.id) && lengde90() === foerPunkt);
      await App.angre();
      this.sjekk('angre sletter det igjen', r().retting.av.includes(maalt.id));
      Kart.settModus('rediger');
      this.sjekk('Rediger slår verktøyet av', !knapp.classList.contains('aktiv'));
    } finally {
      document.getElementById('dialog').classList.add('skjult');
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Slå sammen røranleggene»: tre innmålte anlegg blir ett, og «Koble»
   * forlenger røret som ble klikket først til et punkt midt på et rør av en
   * annen type – det andre røret står som det er.
   */
  async rorSlaSammen() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      const ov = [];
      for (let x = 0; x <= 60; x += 10) {
        ov.push(`<CgPoint name="ov-${x}" surveyOrder="${x / 10 + 1}" code="OV 200">${(o.y + 40).toFixed(3)} ${(o.x + x).toFixed(3)} 19.000</CgPoint>`);
      }
      await RorUI.importerTekst(`<?xml version="1.0" encoding="utf-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-09-02">
<Units><Metric linearUnit="meter"/></Units><Application name="Xsite Manage"/>
<CgPoints name="Default">
${ov.join('\n')}
</CgPoints></LandXML>`, 'overvann.xml', {}, { sone: 32, maal: 'nytt' });
      // det samme som det første en gang til – alle punktene står da i to anlegg
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove_igjen.xml', {}, { sone: 32, maal: 'nytt' });
      const innmalte = () => App.P.anlegg.filter(a => a.type === 'ror' && a.ror && !a.ror.plan);
      this.sjekk('tre røranlegg', innmalte().length === 3, String(innmalte().length));
      const antallFoer = innmalte()[0].ror.punkter.length + innmalte()[1].ror.punkter.length;
      App.byttAnlegg(innmalte()[0].id);
      await this.ventPaBeregning(30000);
      Kart.kart.setView(ll(30, 40), 19);
      Kart.settModus('rorKoble');
      RorUI.kartklikk('rorKoble', ll(0, 40));
      const varsel = document.getElementById('kartvarsel');
      this.sjekk('et klikk på et rør i et annet anlegg tilbyr å slå sammen',
        !!varsel && [...varsel.querySelectorAll('button')].some(b => /Slå sammen/.test(b.textContent)), varsel && varsel.textContent);
      Kart.settModus('rediger');
      App.visFane && App.visFane('ror');
      RorUI.vis();
      const knapp = document.getElementById('rorSlaSammenAnlegg');
      this.sjekk('knappen står i rørfanen', !!knapp);
      if (knapp) knapp.click(); else App.slaSammenRor();
      await this.ventPaBeregning(30000);
      this.sjekk('alt står i ett røranlegg', innmalte().length === 1, String(innmalte().length));
      this.sjekk('  med punktene fra alle, og de like bare én gang', App.P.ror.punkter.length === antallFoer,
        `${App.P.ror.punkter.length} punkt, ventet ${antallFoer}`);
      const lengde = kode => App.byggRor().linjer.filter(l => l.kode === kode).reduce((s, l) => s + l.lengde, 0);
      const antall = kode => App.byggRor().linjer.filter(l => l.kode === kode).length;
      const foerOv = lengde('OV 200'), foer90 = lengde('90PE'), antall90 = antall('90PE');
      // enden av overvannet til punktet midt på 90PE (x = 30)
      Kart.kart.setView(ll(15, 20), 19);
      Kart.settModus('rorKoble');
      RorUI.kartklikk('rorKoble', ll(0, 40));
      this.sjekk('første klikk velger enden av overvannet', !!RorUI._kobleFra && RorUI._kobleFra.p.kode === 'OV 200',
        RorUI._kobleFra && RorUI._kobleFra.p.kode);
      RorUI.kartklikk('rorKoble', ll(30, 0.3));
      await this.vent(400);
      const ovNaa = App.byggRor().linjer.filter(l => l.kode === 'OV 200');
      this.sjekk('overvannet er forlenget til punktet midt på 90PE',
        ovNaa.length === 1 && ovNaa[0].punkter.some(p => p.kode === '90PE') && Math.abs(lengde('OV 200') - foerOv - 50) < 0.01,
        `${foerOv.toFixed(1)} → ${lengde('OV 200').toFixed(1)} m`);
      this.sjekk('  og 90PE står som før', antall('90PE') === antall90 && Math.abs(lengde('90PE') - foer90) < 1e-6,
        `${antall90} → ${antall('90PE')} rør, ${foer90.toFixed(1)} → ${lengde('90PE').toFixed(1)} m`);
      Kart.settModus('rediger');
      await App.angre();
      this.sjekk('koblingen kan angres', App.P.ror.retting.koble.length === 0);
      await App.angre();
      this.sjekk('og sammenslåingen', innmalte().length === 3, String(innmalte().length));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Gi navn»: en bit av 90PE klippes ut med «Bryt» og får et nytt navn –
   * den blir en egen ledning med egen rad i kodetabellen, høydene står, og
   * «Tilbake til målt navn» og angre gjør den hel igjen.
   */
  async rorNavn() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      const iFila = p => ({ x: p.o, y: p.n });
      const linjer = () => Ror.byggLinjer(r(), App.P.mal, iFila).linjer;
      const xer = l => l.punkter.map(p => Math.round(p.o - o.x)).sort((a, b) => a - b).join(',');
      const klikk = (modus, x, y) => { Kart.kart.setView(ll(x, y), 19, { animate: false }); RorUI.kartklikk(modus, ll(x, y)); };
      this.sjekk('knappen «Gi navn» vises', !document.getElementById('verktoyRorNavn').classList.contains('skjult'));
      const hoyder = r().punkter.map(p => p.z).join(',');
      // klipp 90PE mellom 30 og 40, og mellom 60 og 70
      Kart.settModus('rorBryt');
      klikk('rorBryt', 35, 0);
      klikk('rorBryt', 65, 0);
      await this.ventPaBeregning(30000);
      this.sjekk('to brudd', r().retting.brudd.length === 2, JSON.stringify(r().retting.brudd));
      Kart.settModus('rorNavn');
      this.sjekk('modusen står på', Kart.modus === 'rorNavn'
        && document.getElementById('verktoyRorNavn').classList.contains('aktiv'));
      klikk('rorNavn', 45, 0);
      const felt = document.getElementById('rorNyttNavn');
      this.sjekk('et klikk på biten åpner dialogen med navnet den har', !!felt && felt.value === '90PE',
        felt ? felt.value : 'ingen dialog');
      this.sjekk('  og hele biten er valgt: 40, 50 og 60', !!RorUI._navnValgt && RorUI._navnValgt.ider.length === 3,
        JSON.stringify(RorUI._navnValgt));
      this.sjekk('  og den er markert i kartet', !!document.querySelector('.rornavnvalgt'));
      this.sjekk('  ingen «Tilbake» før den har fått nytt navn', !document.getElementById('rorNavnTilbake'));
      felt.value = '90PE B';
      document.getElementById('rorNavnOk').click();
      await this.ventPaBeregning(30000);
      await this.vent(300);
      const b = linjer().filter(l => l.kode === '90PE B');
      this.sjekk('biten er en egen ledning med nytt navn', b.length === 1 && xer(b[0]) === '40,50,60', b.map(xer).join(' | '));
      const v = linjer().filter(l => l.kode === '90PE');
      this.sjekk('  og 90PE står på hver side: 0–30, og fra 70', v.some(l => xer(l) === '0,10,20,30')
        && v.some(l => xer(l).startsWith('70,')) && !v.some(l => /(^|,)(40|50|60)(,|$)/.test(xer(l))), v.map(xer).join(' | '));
      const k = r().koder['90PE B'];
      this.sjekk('  ny rad i kodetabellen: rør, ⌀90, med', !!k && k.form === 'linje' && k.dim === 90 && k.vis !== false, JSON.stringify(k));
      this.sjekk('  høydene står', r().punkter.map(p => p.z).join(',') === hoyder);
      this.sjekk('  dialogen er lukket og valget nullstilt', document.getElementById('dialog').classList.contains('skjult') && !RorUI._navnValgt);
      this.sjekk('  beregningen har ledningen', !!(App.resultat && App.resultat.linjer && App.resultat.linjer.some(l => l.kode === '90PE B')));
      const fane = document.getElementById('rorInnhold');
      this.sjekk('  fanen teller navnet som retting', !fane || /nytt navn: 3 punkt/.test(fane.textContent), fane && fane.textContent.slice(0, 80));
      // tilbake til målt navn
      klikk('rorNavn', 45, 0);
      const tilbake = document.getElementById('rorNavnTilbake');
      this.sjekk('et nytt klikk viser «Tilbake til målt navn»', !!tilbake);
      if (tilbake) tilbake.click();
      await this.ventPaBeregning(30000);
      this.sjekk('  og etterpå heter biten 90PE igjen', !linjer().some(l => l.kode === '90PE B')
        && Object.keys(r().retting.navn).length === 0);
      await App.angre();
      await this.vent(400);
      this.sjekk('angre gir det nye navnet tilbake', linjer().some(l => l.kode === '90PE B'), JSON.stringify(r().retting.navn));
      Kart.settModus('rediger');
    } finally {
      const d = document.getElementById('dialog');
      if (d && !d.classList.contains('skjult')) document.getElementById('dialogLukk').click();
      await this._rorTilbake(foer);
    }
  },

  /**
   * Kummer, pumpestasjoner og andre målte punkt kommer med i SOSI-fila som
   * `.PUNKT` med typen fra kodetabellen – og typen kan rettes der.
   */
  async rorPunktEksport() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      let nr = 0;
      const p = (kode, x, y, z) => `<CgPoint name="pe-${++nr}" surveyOrder="${nr}" code="${kode}">`
        + `${(o.y + y).toFixed(3)} ${(o.x + x).toFixed(3)} ${z.toFixed(3)}</CgPoint>`;
      const rader = [0, 10, 20, 30, 40].map(x => p('vann 110', x, 0, 20)).concat([p('kum 1000', 10, 0.3, 21.25),
        p('pumpestasjon', 40, 3, 20.5), p('PKT', 5, 6, 19)]);
      const xml = `<?xml version="1.0" encoding="utf-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-09-01">
<Units><Metric linearUnit="meter"/></Units><Application name="Xsite Manage"/>
<CgPoints name="Default">
${rader.join('\n')}
</CgPoints></LandXML>`;
      await RorUI.importerTekst(xml, 'asbuilts_Punkt.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      RorUI.vis();
      const velg = kode => document.querySelector(`#rorKoder tr[data-kode="${kode}"] [data-felt="punkttype"]`);
      this.sjekk('kodetabellen har typen for punktene: kum og pumpestasjon foreslått, PKT ikke med',
        !!velg('kum 1000') && velg('kum 1000').value === 'kum' && velg('pumpestasjon').value === 'pumpestasjon'
        && velg('PKT').value === '', [velg('kum 1000'), velg('pumpestasjon'), velg('PKT')].map(v => v && v.value).join(','));
      this.sjekk('  en ledning har ingen type å velge', !velg('vann 110'));
      let sos = RorEksport.sosi(App, App.resultat);
      this.sjekk('SOSI: kummen og pumpestasjonen som .PUNKT', /\.\.OBJTYPE Kum\r\n\.\.NAVN "kum 1000"/.test(sos)
        && /\.\.OBJTYPE Pumpestasjon\r\n\.\.NAVN "pumpestasjon"/.test(sos) && !/"PKT"/.test(sos));
      const mm = v => String(Math.round(v * 1000));
      this.sjekk('  med tallene slik de ble målt, i mm', sos.includes(`${mm(o.y + 0.3)} ${mm(o.x + 10)} 21250`));
      this.sjekk('  ledningen sier at den er vann ⌀110', /\.\.NAVN "vann 110"\r\n\.\.LEDNINGSTYPE "Vann"\r\n\.\.DIAMETER 110/.test(sos));
      // med knappen: fila lastes ned, og svaret sier at PKT ikke er med
      const gammelNed = Rapport.lastNed;
      let fil = null;
      try {
        Rapport.lastNed = (navn, innhold) => { fil = String(innhold); };
        Rapport.eksporter('sosi');
      } finally { Rapport.lastNed = gammelNed; }
      const svar = document.getElementById('eksportsvar').textContent;
      this.sjekk('SOSI med knappen: fila kommer, og svaret sier hva som ikke er med', !!fil && /\.\.OBJTYPE Kum/.test(fil)
        && /1 punkt uten type \(«PKT» 1\)/.test(svar), svar.slice(0, 160));
      this.sjekk('  men selve SOSI-fila har ingen merknad', !!fil && !/^!/m.test(fil));
      // brukeren sier at PKT er en kum
      const v = velg('PKT');
      v.value = 'kum';
      v.dispatchEvent(new Event('change', { bubbles: true }));
      await this.ventPaBeregning(30000);
      this.sjekk('kodetabellen husker typen', App.P.ror.koder.PKT.punkttype === 'kum');
      sos = RorEksport.sosi(App, App.resultat);
      this.sjekk('  og PKT er en kum i SOSI-fila', (sos.match(/\.\.OBJTYPE Kum/g) || []).length === 2 && /"PKT"/.test(sos));
      await App.angre();
      await this.vent(300);
      this.sjekk('angre tar typen tilbake', App.P.ror.koder.PKT.punkttype === '');
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Til Gemini VA (GML)»: knappen finnes for et innmålt røranlegg og ikke for
   * en veg. Dialogen viser prosjektet og én rad per ledningskode og kumkode.
   * Uten innstillinger lages ingen fil – lista sier hva som mangler. Utfylt
   * og lagret gir fila, innstillingene ligger i prosjektet, og angre virker.
   */
  async geminiDialog() {
    const foer = JSON.stringify(App.P);
    const id = x => document.getElementById(x);
    const synlig = x => !!id(x) && !id(x).classList.contains('skjult');
    const gammelNed = Rapport.lastNed;
    const filer = [];
    Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold: String(innhold) }); };
    // det dialogen husker fra brukerens egne prosjekter, legges til side og tilbake
    const SIST = GeminiUI.SIST, sistFoer = localStorage.getItem(SIST);
    localStorage.removeItem(SIST);
    try {
      /* Angrelista har et tak (60). Etter en lang runde er den full, og da
         blir den ikke lengre av en ny post – telles postene, må den være tom.
         Kjøreren legger brukerens historikk tilbake etterpå. */
      App.historikk.bakover = [];
      App.historikk.framover = [];
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
      App.visMalfane();
      this.sjekk('knappen er skjult for en veg', !App.erRor() && !synlig('knappEksportGemini'));

      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      let nr = 0;
      const p = (kode, x, y, z) => `<CgPoint name="gm-${++nr}" surveyOrder="${nr}" code="${kode}">`
        + `${(o.y + y).toFixed(3)} ${(o.x + x).toFixed(3)} ${z.toFixed(3)}</CgPoint>`;
      const rader = [0, 10, 20].map(x => p('vann 110', x, 0, 20))
        .concat([0, 10, 20].map(x => p('SP 160', x, 1, 19.5)))
        .concat([p('kum 1000', 10, 0.5, 21.25), p('kum 1000', 20, 0.5, 21.1)]);
      const xml = `<?xml version="1.0" encoding="utf-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-09-01">
<Units><Metric linearUnit="meter"/></Units><Application name="Xsite Manage"/>
<CgPoints name="Default">
${rader.join('\n')}
</CgPoints></LandXML>`;
      await RorUI.importerTekst(xml, 'asbuilts_Gemini.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      App.visMalfane();
      this.sjekk('knappen vises for et innmålt røranlegg', App.erRor() && synlig('knappEksportGemini'));
      this.sjekk('  og den heter «Til Gemini VA (GML)»', /Til Gemini VA \(GML\)/.test(id('knappEksportGemini').textContent));

      // åpne dialogen med knappen
      id('knappEksportGemini').click();
      await this.vent(50);
      const innhold = id('dialoginnhold');
      this.sjekk('dialogen åpnes', !id('dialog').classList.contains('skjult') && id('dialogtittel').textContent === 'Til Gemini VA');
      const rad = (del, kode) => innhold.querySelector(`table[data-del="${del}"] tr[data-kode="${kode}"]`);
      this.sjekk('  med prosjektdelen', !!innhold.querySelector('[data-del="prosjekt"][data-felt="prosjektnavn"]'));
      this.sjekk('  og én rad per ledningskode', innhold.querySelectorAll('table[data-del="ledning"] tr[data-kode]').length === 2
        && !!rad('ledning', 'vann 110') && !!rad('ledning', 'SP 160'));
      this.sjekk('  og én rad for kumkoden', innhold.querySelectorAll('table[data-del="kum"] tr[data-kode]').length === 1
        && !!rad('kum', 'kum 1000'));
      const felt = (tr, f) => tr.querySelector(`[data-felt="${f}"]`);
      this.sjekk('forslaget: bruk og ytre diameter fra koden', felt(rad('ledning', 'vann 110'), 'bruk').value === 'vann'
        && felt(rad('ledning', 'vann 110'), 'ytreMm').value === '110' && felt(rad('ledning', 'SP 160'), 'bruk').value === 'spillvann',
        [felt(rad('ledning', 'vann 110'), 'bruk').value, felt(rad('ledning', 'vann 110'), 'ytreMm').value].join(','));
      this.sjekk('  men høydereferansen er ikke foreslått', felt(rad('ledning', 'vann 110'), 'hoydereferanse').value === ''
        && felt(rad('kum', 'kum 1000'), 'hoydereferanse').value === '');
      /* Bare det programmet kan lese av dataene foreslås (spesifikasjonen:
         ingen verdier gjettes). Form, funksjon, kummateriale og status er
         gjetning og står tomme. */
      this.sjekk('  og det som ikke kan leses av dataene, står tomt',
        felt(rad('ledning', 'vann 110'), 'ledningsform').value === '' && felt(rad('ledning', 'vann 110'), 'funksjon').value === ''
        && felt(rad('kum', 'kum 1000'), 'kumform').value === '' && felt(rad('kum', 'kum 1000'), 'konstruksjonsmateriale').value === ''
        && innhold.querySelector('[data-del="prosjekt"][data-felt="status"]').value === ''
        && innhold.querySelector('[data-del="prosjekt"][data-felt="eiertype"]').value === '');
      // fila er fra Xsite Manage, datert 2026-09-01 – det står i importen
      const pfelt = f => innhold.querySelector(`[data-del="prosjekt"][data-felt="${f}"]`);
      this.sjekk('dato, år og målemetode er lest av importen, og merket',
        pfelt('datafangstdato').value === '2026-09-01' && pfelt('anleggsaar').value === '2026'
        && pfelt('malemetode').value === '96' && pfelt('malemetodeHoyde').value === '96'
        && ['datafangstdato', 'anleggsaar', 'malemetode'].every(f => pfelt(f).classList.contains('forslag')),
        ['datafangstdato', 'anleggsaar', 'malemetode'].map(f => pfelt(f).value).join(','));
      this.sjekk('  forslagene er merket, det tomme ikke', felt(rad('ledning', 'vann 110'), 'bruk').classList.contains('forslag')
        && felt(rad('ledning', 'vann 110'), 'ytreMm').classList.contains('forslag')
        && !felt(rad('ledning', 'vann 110'), 'hoydereferanse').classList.contains('forslag'));
      felt(rad('ledning', 'SP 160'), 'bruk').dispatchEvent(new Event('change', { bubbles: true }));
      this.sjekk('  og merket går bort når feltet røres', !felt(rad('ledning', 'SP 160'), 'bruk').classList.contains('forslag'));

      // «Lag fila» uten det som mangler: ingen fil, lista vises, dialogen står
      id('geminiLag').click();
      await this.vent(50);
      const lista = id('geminiMangler').textContent;
      this.sjekk('«Lag fila» uten innstillinger gir ingen fil', filer.length === 0, String(filer.length));
      this.sjekk('  men lista over hva som mangler', /Fila er ikke laget/.test(lista) && /høydereferanse/i.test(lista)
        && /vann 110/.test(lista), lista.slice(0, 200));
      this.sjekk('  og dialogen står oppe', !id('dialog').classList.contains('skjult'));

      // fyll ut det som mangler, og lagre
      const sett = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
      const pf = f => innhold.querySelector(`[data-del="prosjekt"][data-felt="${f}"]`);
      sett(pf('anleggsaar'), '2026');
      sett(pf('status'), 'iBruk');
      sett(pf('datafangstdato'), '2026-09-01');
      sett(pf('eiertype'), 'kommunal');
      sett(pf('malemetode'), '96');
      sett(pf('malemetodeHoyde'), '96');
      sett(pf('stedfestingsforhold'), 'åpenGrøft');
      for (const [kode, inner, trykk] of [['vann 110', '90', 'PN16'], ['SP 160', '146', '']]) {
        const tr = rad('ledning', kode);
        sett(felt(tr, 'materiale'), 'PE');
        sett(felt(tr, 'indreMm'), inner);
        sett(felt(tr, 'hoydereferanse'), 'bunnInnvendig');
        sett(felt(tr, 'ledningsform'), 'rør');
        sett(felt(tr, 'funksjon'), 'transport');
        if (trykk) sett(felt(tr, 'trykklasse'), trykk);
        else sett(felt(tr, 'trykkforhold'), 'selvfall');
      }
      const kr = rad('kum', 'kum 1000');
      sett(felt(kr, 'stige'), 'ja');
      sett(felt(kr, 'kumform'), 'rund');
      sett(felt(kr, 'konstruksjon'), 'prefabrikert');
      sett(felt(kr, 'konstruksjonsmateriale'), 'betong');
      sett(felt(kr, 'hoydereferanse'), 'bunnInnvendig');
      kr.querySelector('[data-kumbruk="spillvann"]').checked = true;
      // verdiene må finnes i kodelistene – ellers er det prøven som er feil
      const ugyldig = [...innhold.querySelectorAll('select')].filter(s => s.value === '' && s.selectedIndex !== 0);
      this.sjekk('verdiene som ble satt, finnes i listene',
        [pf('eiertype'), pf('malemetode'), pf('stedfestingsforhold'), felt(rad('ledning', 'vann 110'), 'hoydereferanse'),
          felt(rad('ledning', 'vann 110'), 'trykklasse'), felt(rad('ledning', 'SP 160'), 'trykkforhold'), felt(kr, 'stige')]
          .every(s => s.value !== '') && ugyldig.length === 0);
      const poster = App.historikk.bakover.length;
      id('geminiLagre').click();
      await this.vent(50);
      const g = App.P.ror.gemini;
      this.sjekk('«Lagre» lukker dialogen', id('dialog').classList.contains('skjult'));
      this.sjekk('  og innstillingene ligger i prosjektet', !!g && g.prosjekt.eiertype === 'kommunal'
        && g.ledning['vann 110'].indreMm === 90 && g.ledning['vann 110'].hoydereferanse === 'bunnInnvendig'
        && g.kum['kum 1000'].kumbruk.spillvann === true, JSON.stringify(g && g.ledning && g.ledning['vann 110']));
      this.sjekk('  med én angrepost', App.historikk.bakover.length === poster + 1,
        `${poster} → ${App.historikk.bakover.length}`);
      this.sjekk('  og ingen fil ennå', filer.length === 0);
      const husket = JSON.parse(localStorage.getItem(SIST) || 'null');
      this.sjekk('valgene huskes til neste prosjekt, uten høydereferansen', !!husket && husket.prosjekt.eiertype === 'kommunal'
        && husket.ledning['vann 110'].indreMm === 90 && !('hoydereferanse' in husket.ledning['vann 110'])
        && !('prosjektnavn' in husket.prosjekt), JSON.stringify(husket).slice(0, 160));

      // åpne igjen: det lagrede står der, og «Lag fila» lager fila
      id('knappEksportGemini').click();
      await this.vent(50);
      this.sjekk('dialogen viser det lagrede neste gang',
        felt(rad('ledning', 'vann 110'), 'indreMm').value === '90' && felt(rad('kum', 'kum 1000'), 'stige').value === 'ja');
      id('geminiLag').click();
      await this.vent(50);
      const fil = filer[0];
      this.sjekk('«Lag fila» gir én .gml', filer.length === 1 && /_gemini_va\.gml$/.test(fil.navn), filer.map(f => f.navn).join(','));
      this.sjekk('  og dialogen lukkes', id('dialog').classList.contains('skjult'));
      this.sjekk('  fila har to ledninger og to kummer', !!fil && (fil.innhold.match(/<app:VA_Vannledning /g) || []).length === 1
        && (fil.innhold.match(/<app:VA_Avløpsledning /g) || []).length === 1
        && (fil.innhold.match(/<app:VA_Kum /g) || []).length === 2, fil && fil.innhold.slice(0, 120));
      this.sjekk('  i UTM 32 med NN2000', !!fil && /srsName="http:\/\/www\.opengis\.net\/def\/crs\/EPSG\/0\/5972"/.test(fil.innhold));
      const svar = id('eksportsvar').textContent;
      this.sjekk('  og svaret sier hva som ble levert', /2 ledninger og 2 kummer/.test(svar), svar.slice(0, 160));
      const guid = JSON.stringify(App.P.ror.gemini.guid);
      this.sjekk('  ID-ene til objektene ligger i prosjektet', Object.keys(App.P.ror.gemini.guid).length === 4, guid);

      // en gang til: samme ID-er
      id('knappEksportGemini').click();
      await this.vent(50);
      id('geminiLag').click();
      await this.vent(50);
      const id1 = s => (s.match(/<gml:identifier[^>]*>[^<]*<\/gml:identifier>|<app:guid>[^<]*<\/app:guid>/g) || []).join();
      this.sjekk('en ny fil har de samme ID-ene', filer.length === 2 && id1(filer[1].innhold) === id1(filer[0].innhold)
        && JSON.stringify(App.P.ror.gemini.guid) === guid);

      // angre: tilbake til før innstillingene ble lagret
      this.sjekk('å lage fila er ingen egen angrepost', App.historikk.bakover.length === poster + 1,
        `${poster} → ${App.historikk.bakover.length}`);
      while (App.historikk.bakover.length > poster) await App.angre();
      await this.vent(200);
      this.sjekk('angre tar innstillingene bort', !App.P.ror.gemini || !App.P.ror.gemini.prosjekt
        || App.P.ror.gemini.prosjekt.eiertype !== 'kommunal', JSON.stringify(App.P.ror.gemini || null).slice(0, 120));
      this.sjekk('  men ID-ene som er levert, blir', !!App.P.ror.gemini && JSON.stringify(App.P.ror.gemini.guid) === guid,
        JSON.stringify(App.P.ror.gemini || null).slice(0, 160));
      await App.gjorOm();
      await this.vent(200);
      this.sjekk('gjør om tar innstillingene tilbake, med de samme ID-ene', App.P.ror.gemini.prosjekt.eiertype === 'kommunal'
        && JSON.stringify(App.P.ror.gemini.guid) === guid);

      // et nytt anlegg med de samme kodene: det som ble valgt sist, foreslås
      const lagretNa = App.P.ror.gemini;
      App.P.ror.gemini = { guid: lagretNa.guid };
      id('knappEksportGemini').click();
      await this.vent(50);
      {
        const pf2 = f => innhold.querySelector(`[data-del="prosjekt"][data-felt="${f}"]`);
        const v = rad('ledning', 'vann 110'), k = rad('kum', 'kum 1000');
        this.sjekk('neste gang foreslås eier, status og rørkodens valg fra sist', pf2('eiertype').value === 'kommunal'
          && pf2('status').value === 'iBruk' && pf2('eiertype').classList.contains('forslag')
          && felt(v, 'indreMm').value === '90' && felt(v, 'trykklasse').value === 'PN16' && felt(v, 'indreMm').classList.contains('forslag')
          && felt(k, 'kumform').value === 'rund' && k.querySelector('[data-kumbruk="spillvann"]').checked,
          [pf2('eiertype').value, felt(v, 'indreMm').value, felt(k, 'kumform').value].join(','));
        this.sjekk('  men høydereferansen må velges hver gang', felt(v, 'hoydereferanse').value === '' && felt(k, 'hoydereferanse').value === '');
      }
      id('geminiAvbryt').click();
      await this.vent(50);
      App.P.ror.gemini = lagretNa;

      // Escape lukker uten å lagre
      id('knappEksportGemini').click();
      await this.vent(50);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await this.vent(50);
      this.sjekk('Escape lukker dialogen', id('dialog').classList.contains('skjult'));
    } finally {
      Rapport.lastNed = gammelNed;
      if (sistFoer === null) localStorage.removeItem(SIST); else localStorage.setItem(SIST, sistFoer);
      if (!id('dialog').classList.contains('skjult')) {
        const a = id('geminiAvbryt');
        if (a) a.click(); else id('dialog').classList.add('skjult');
      }
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Legg inn punkt»: en pumpestasjon som ikke er målt, legges inn med et
   * klikk i kartet. Den merkes som lagt til i SOSI-fila, og kan angres.
   */
  async rorLeggInn() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      this.sjekk('knappen «Legg inn punkt» vises', !document.getElementById('verktoyRorObjekt').classList.contains('skjult'));
      Kart.settModus('rorObjekt');
      this.sjekk('modusen står på', Kart.modus === 'rorObjekt' && document.getElementById('verktoyRorObjekt').classList.contains('aktiv'));
      Kart.kart.setView(ll(30, 20), 19, { animate: false });
      RorUI.kartklikk('rorObjekt', ll(30, 20));
      const type = document.getElementById('rorObjektType'), kode = document.getElementById('rorObjektKode');
      const z = document.getElementById('rorObjektZ');
      this.sjekk('dialogen spør om type, kode og høyde – kum først', !!type && type.value === 'kum' && kode.value === 'kum' && !!z);
      type.value = 'pumpestasjon';
      type.dispatchEvent(new Event('change'));
      this.sjekk('  koden følger typen', kode.value === 'pumpestasjon', kode.value);
      // uten høyde: ingenting legges inn
      z.value = '';
      const nyeFoer = (r().retting.nye || []).length;
      document.getElementById('rorObjektOk').click();
      this.sjekk('  uten høyde legges ingenting inn', (r().retting.nye || []).length === nyeFoer
        && !document.getElementById('dialog').classList.contains('skjult'));
      z.value = '22.5';
      document.getElementById('rorObjektOk').click();
      await this.ventPaBeregning(30000);
      const p = r().punkter.find(q => q.kode === 'pumpestasjon');
      this.sjekk('pumpestasjonen er lagt inn der det ble klikket, med høyden', !!p && p.lagtTil && p.z === 22.5
        && Math.abs(p.o - o.x - 30) < 0.05 && Math.abs(p.n - o.y - 20) < 0.05, JSON.stringify(p));
      this.sjekk('  dialogen er lukket', document.getElementById('dialog').classList.contains('skjult'));
      this.sjekk('  kodetabellen har den som pumpestasjon', r().koder.pumpestasjon && r().koder.pumpestasjon.punkttype === 'pumpestasjon');
      const sos = RorEksport.sosi(App, App.resultat);
      this.sjekk('  SOSI: som Pumpestasjon, uten merknad om at den er lagt til', /\.\.OBJTYPE Pumpestasjon\r\n\.\.NAVN "pumpestasjon"\r\n\.\.NØH/.test(sos)
        && !/MERKNAD/.test(sos));
      // en ledningskode avvises i dialogen
      RorUI.kartklikk('rorObjekt', ll(35, 20));
      document.getElementById('rorObjektKode').value = '90PE';
      document.getElementById('rorObjektZ').value = '20';
      document.getElementById('rorObjektOk').click();
      this.sjekk('en ledningskode avvises – punktet ville blitt en del av røret',
        !r().punkter.some(q => q.lagtTil && q.kode === '90PE' && Math.abs(q.n - o.y - 20) < 0.1)
        && !document.getElementById('dialog').classList.contains('skjult'));
      document.getElementById('rorObjektAvbryt').click();
      await App.angre();
      await this.vent(300);
      this.sjekk('angre tar pumpestasjonen bort', !r().punkter.some(q => q.kode === 'pumpestasjon'));
      Kart.settModus('rediger');
    } finally {
      const d = document.getElementById('dialog');
      if (d && !d.classList.contains('skjult')) document.getElementById('dialogLukk').click();
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Rett ut»: to klikk på samme rør, og punktene imellom flyttes inn på den
   * rette linja mellom dem. Høydene står, og det er ett angresteg.
   */
  async rorRett() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      const punkt = (kode, x) => r().punkter.find(p => p.kode === kode && Math.abs(p.o - o.x - x) < 0.6 && !p.lagtTil);
      this.sjekk('knappen «Rett ut» vises', !document.getElementById('verktoyRorRett').classList.contains('skjult'));
      // en sikksakk: tre punkt på 90PE flyttes ut til sidene
      App.merk('prøve');
      // ut på sørsiden – 180 PE går parallelt én meter nord for 90PE
      for (const [x, y] of [[40, -3], [50, -5], [60, -4]]) Ror.flyttTil(r(), punkt('90PE', x).id, o.x + x, o.y + y);
      Ror.brukRetting(r());
      const hoyder = r().punkter.map(p => p.z).join(',');
      Kart.settModus('rorRett');
      this.sjekk('modusen står på', Kart.modus === 'rorRett'
        && document.getElementById('verktoyRorRett').classList.contains('aktiv'));
      Kart.kart.setView(ll(30, 0), 19);
      RorUI.kartklikk('rorRett', ll(30, 0));
      this.sjekk('første punkt er valgt', !!RorUI._rettFra && Math.abs(RorUI._rettFra.p.o - o.x - 30) < 0.01);
      // et punkt på et annet rør: valget står
      Kart.kart.setView(ll(36, 1), 19);
      RorUI.kartklikk('rorRett', ll(36, 1));
      this.sjekk('et punkt på et annet rør: det første står fortsatt valgt', !!RorUI._rettFra);
      Kart.kart.setView(ll(70, 0), 19);
      RorUI.kartklikk('rorRett', ll(70, 0));
      await this.ventPaBeregning(30000);
      await this.vent(300);
      const ut = [40, 50, 60].map(x => punkt('90PE', x));
      this.sjekk('punktene imellom står på linja igjen', ut.every(p => Math.abs(p.n - o.y) < 0.002),
        ut.map(p => (p.n - o.y).toFixed(3)).join(', '));
      this.sjekk('  og flyttingene er borte – de står der de ble målt', ut.every(p => !r().retting.flytt[p.id]),
        JSON.stringify(r().retting.flytt));
      this.sjekk('høydene står', r().punkter.map(p => p.z).join(',') === hoyder);
      this.sjekk('valget er nullstilt etterpå', !RorUI._rettFra);
      await App.angre();
      await this.vent(400);
      this.sjekk('angre gir sikksakken tilbake', Math.abs(punkt('90PE', 50).n - o.y + 5) < 0.002,
        String((punkt('90PE', 50).n - o.y).toFixed(3)));

      /* MED MUSA, PÅ STREKEN MELLOM PUNKTENE. Det er ikke alltid et punkt der
         man vil klikke, og da skjedde det ingenting. Klikket sendes til det
         som ligger øverst i kartet på stedet – slik en mus gjør – så prøven
         også fanger et lag som tar klikket. */
      const mus = async (x, y) => {
        Kart.kart.setView(ll(x, y), 19, { animate: false });
        await this.vent(80);
        const k = Kart.kart.latLngToContainerPoint(ll(x, y)), rute = Kart.kart.getContainer().getBoundingClientRect();
        const cx = rute.left + k.x, cy = rute.top + k.y;
        const el = document.elementFromPoint(cx, cy);
        for (const type of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
        }
        await this.vent(80);
      };
      await mus(35, -1.5);                      // midt på strekket 30 → 40
      this.sjekk('et klikk på streken mellom to punkt velger stedet', !!RorUI._rettFra && !RorUI._rettFra.id,
        JSON.stringify(RorUI._rettFra && RorUI._rettFra.p));
      await mus(65, -2);                        // midt på strekket 60 → 70
      await this.ventPaBeregning(30000);
      await this.vent(300);
      // linja fra (35, −1,5) til (65, −2): punktet ved 50 skal stå på den
      const p50 = punkt('90PE', 50), n50 = -1.5 + (p50.o - o.x - 35) * (-0.5 / 30);
      this.sjekk('  og to klikk på streken retter ut punktene mellom stedene', Math.abs(p50.n - o.y - n50) < 0.05,
        `${(p50.n - o.y).toFixed(3)} m, ventet ${n50.toFixed(3)}`);
      /* ET KLIKK PÅ STREKEN SETTER INN ET PUNKT DER – linja går fra og til
         der man klikket, og punktet holder den der. */
      const nyePkt = (r().retting.nye || []).filter(q => Array.isArray(q.paaStrekk));
      this.sjekk('  og et nytt punkt står der hvert klikk traff streken', nyePkt.length === 2
        && Math.abs(nyePkt[0].o - o.x - 35) < 0.3 && Math.abs(nyePkt[1].o - o.x - 65) < 0.3,
        JSON.stringify(nyePkt.map(q => [q.o - o.x, q.n - o.y])));
      const linjaNy = App.resultat.linjer.find(l => l.punkter.some(p => p.id === nyePkt[0].id));
      this.sjekk('  og de nye punktene er med i røret', !!linjaNy && linjaNy.punkter.some(p => p.id === nyePkt[1].id));
      const varsel = document.getElementById('kartvarsel');
      this.sjekk('beskjeden står i kartet, ikke bare i statuslinja', !!varsel && !varsel.classList.contains('skjult')
        && /Rettet ut/.test(varsel.textContent), varsel && varsel.textContent);
      await App.angre();
      await this.vent(400);
      this.sjekk('angre tar bort de nye punktene også', !(r().retting.nye || []).length);
      await mus(150, 30);                       // langt fra alle rør
      this.sjekk('et klikk ved siden av rørene sier fra i kartet', /Klikk på røret/.test(varsel.textContent)
        && !varsel.classList.contains('skjult'), varsel.textContent);

      Kart.settModus('rorKoble');
      await mus(50, 9.5);                       // på 32PE, nærmest enden ved 12
      this.sjekk('«Koble»: et klikk på røret velger enden nærmest klikket',
        !!RorUI._kobleFra && Math.abs(RorUI._kobleFra.p.n - o.y - 12) < 0.01,
        JSON.stringify(RorUI._kobleFra && { o: RorUI._kobleFra.p.o - o.x, n: RorUI._kobleFra.p.n - o.y }));
      const kobleFoer = r().retting.koble.length;
      await mus(186, 1);                        // på 180 PE, nærmest enden ved 192
      this.sjekk('  og et klikk på det andre røret kobler endene', r().retting.koble.length === kobleFoer + 1 && !RorUI._kobleFra,
        JSON.stringify(r().retting.koble));

      /* KLIKK PÅ EN HVIT FIRKANT – en muffe, et bend, en kum. Markøren slukte
         klikket før, og verktøyet fikk det aldri. 90PE MUFFE står ved 100. */
      Kart.settModus('rorRett');
      await mus(100, 0);
      this.sjekk('et klikk på en muffe går videre til verktøyet', !!RorUI._rettFra,
        varsel.textContent);
      Kart.settModus('rediger');

      /* RØRET HØRER TIL ET ANNET ANLEGG. To anlegg oppå hverandre – et fra
         filer og et fra Makin – og man klikker på et rør man ser, men som
         ikke er i anlegget som er oppe. Før skjedde det ingenting. */
      const forste = App.P.aktivt, forsteNavn = App.anlegg().navn || 'Rør';
      App.kopierAnlegg(forste);
      App.P.ror.koder['90PE'].vis = false;     // kopien har ikke 90PE – det står bare i det første
      App.tegnAlt();
      await this.ventPaBeregning(30000);
      Kart.settModus('rorRett');
      await mus(530, 0);                        // den andre biten av 90PE – ingen andre rør der
      this.sjekk('et klikk på et rør i et annet anlegg sier hvilket', varsel.textContent.includes(forsteNavn)
        && !varsel.classList.contains('skjult'), varsel.textContent);
      const bytt = [...varsel.querySelectorAll('button')].find(b => /Bytt til/.test(b.textContent));
      this.sjekk('  med en knapp som bytter dit', !!bytt, varsel.textContent);
      this.sjekk('  og en som slår anleggene sammen', [...varsel.querySelectorAll('button')].some(b => /Slå sammen/.test(b.textContent)),
        varsel.textContent);
      if (bytt) bytt.click();
      await this.ventPaBeregning(30000);
      this.sjekk('  og knappen bytter anlegg', App.P.aktivt === forste, String(App.P.aktivt));
      Kart.settModus('rediger');
      this.sjekk('Rediger slår av modusen og valget', !document.getElementById('verktoyRorRett').classList.contains('aktiv')
        && !RorUI._rettFra);
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Stikkledning»: et nytt rør ut fra et rør som finnes, med eget navn og
   * egen dimensjon. Klikk på røret der det går ut, gi det navn, klikk ut
   * punktene – og avslutt på siste punkt, på et annet rør eller med Rediger.
   * Hvert punkt er ett angresteg. Se Ror.leggTilStikk.
   */
  async rorStikk() {
    const foer = JSON.stringify(App.P);
    const id = x => document.getElementById(x);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      const varsel = id('kartvarsel');
      /* Med musa, helt inn: zoom 22 – så tett at 90PE og 180 PE (én meter
         imellom) ikke tar hverandres klikk. IMPORTEN ZOOMER TIL RØRENE MED
         EN ANIMASJON, og slutten av den (250 ms) setter kartet tilbake på
         zoom 16 om vi har satt 22 imens – da ble toleransen over en meter, og
         klikket traff 180 PE. Derfor ventes det, og zoomen sjekkes. */
      await this.vent(400);
      const mus = async (x, y) => {
        for (let i = 0; i < 3; i++) {
          Kart.kart.setView(ll(x, y), 22, { animate: false });
          await this.vent(80);
          if (Kart.kart.getZoom() === 22) break;
          await this.vent(300);
        }
        const k = Kart.kart.latLngToContainerPoint(ll(x, y)), rute = Kart.kart.getContainer().getBoundingClientRect();
        const cx = rute.left + k.x, cy = rute.top + k.y;
        const el = document.elementFromPoint(cx, cy);
        for (const type of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
        }
        await this.vent(80);
      };
      const stikkrør = kode => (App.resultat.linjer || []).filter(l => l.kode === kode);
      this.sjekk('knappen «Stikkledning» vises', !!id('verktoyRorStikk') && !id('verktoyRorStikk').classList.contains('skjult'));
      Kart.settModus('rorStikk');
      this.sjekk('modusen står på', Kart.modus === 'rorStikk' && id('verktoyRorStikk').classList.contains('aktiv'));

      // 1. ut fra midt på 90PE, mellom 20 og 30
      await mus(25, -0.1);
      this.sjekk('et klikk på røret spør om navnet', !id('dialog').classList.contains('skjult') && !!id('rorStikkNavn'));
      this.sjekk('  og ingenting er lagt inn ennå', !(r().retting.nye || []).length);
      id('rorStikkNavn').value = '40PE';
      id('rorStikkNavn').dispatchEvent(new Event('input', { bubbles: true }));
      this.sjekk('  dimensjonen fylles inn fra navnet', id('rorStikkDim').value === '40', id('rorStikkDim').value);
      id('rorStikkOk').click();
      this.sjekk('  dialogen lukkes, og stikket er startet', id('dialog').classList.contains('skjult') && !!RorUI._stikk);
      await mus(25, -10);
      await mus(25, -30);
      await this.ventPaBeregning(30000);
      const st = stikkrør('40PE');
      this.sjekk('stikket er et eget rør på 30 m', st.length === 1 && Math.abs(st[0].lengde - 30) < 0.05,
        st.map(l => l.lengde.toFixed(2)).join(', '));
      this.sjekk('  med dimensjon 40 i kodetabellen', r().koder['40PE'] && r().koder['40PE'].dim === 40 && r().koder['40PE'].form === 'linje',
        JSON.stringify(r().koder['40PE']));
      const kobling = st[0] && st[0].punkter[0];
      this.sjekk('  og går ut fra et nytt punkt på 90PE', !!kobling && kobling.lagtTil && kobling.kode === '90PE'
        && Math.abs(kobling.o - o.x - 25) < 0.3, JSON.stringify(kobling && { kode: kobling.kode, x: kobling.o - o.x }));
      this.sjekk('  med høyden 90PE har der, på alle punktene', st[0] && st[0].punkter.every(p => Math.abs(p.z - 19.75) < 0.01),
        st[0] && st[0].punkter.map(p => p.z).join(' '));
      const hoved = (App.resultat.linjer || []).filter(l => l.kode === '90PE' && l.punkter.some(p => p.id === kobling.id));
      this.sjekk('90PE henger fortsatt sammen gjennom punktet', hoved.length === 1 && hoved[0].punkter.length > 3);
      await App.angre();
      await this.ventPaBeregning(30000);
      await this.vent(200);
      this.sjekk('angre tar bort det siste punktet', stikkrør('40PE').length === 1 && Math.abs(stikkrør('40PE')[0].lengde - 10) < 0.05,
        stikkrør('40PE').map(l => l.lengde.toFixed(2)).join(', '));
      await mus(25, -20);
      await this.ventPaBeregning(30000);
      this.sjekk('  og stikket fortsetter fra det som står', stikkrør('40PE').length === 1 && Math.abs(stikkrør('40PE')[0].lengde - 20) < 0.05,
        stikkrør('40PE').map(l => l.lengde.toFixed(2)).join(', '));
      await mus(25, -20);
      this.sjekk('et klikk på siste punkt avslutter stikket', !RorUI._stikk && Kart.modus === 'rorStikk',
        varsel.textContent);

      // 2. ut fra et målt punkt, med et navn som finnes, og avslutt på et annet rør
      await mus(70, 0);
      this.sjekk('et klikk på et punkt spør også', !id('dialog').classList.contains('skjult'));
      id('rorStikkNavn').value = '32PE';
      id('rorStikkNavn').dispatchEvent(new Event('input', { bubbles: true }));
      this.sjekk('  et navn som finnes, har sin dimensjon – den kan ikke endres her',
        id('rorStikkDim').value === '32' && id('rorStikkDim').disabled, id('rorStikkDim').value);
      id('rorStikkOk').click();
      const nyeFoer = r().retting.nye.length;
      await mus(70, -40);
      this.sjekk('  ingen punkt settes inn på 90PE – stikket går fra punktet', r().retting.nye.length === nyeFoer + 1
        && RorUI._stikk && !r().retting.nye.some(q => q.id === RorUI._stikk.kobling));
      await mus(25, -20);                     // enden av 40PE
      await this.ventPaBeregning(30000);
      this.sjekk('et klikk på et annet rør avslutter stikket der', !RorUI._stikk);
      const st2 = stikkrør('32PE').find(l => l.punkter.some(p => Math.abs(p.n - o.y + 40) < 0.01));
      this.sjekk('  og stikket går fra 90PE til 40PE', !!st2 && Math.abs(st2.lengde - 40 - Math.hypot(45, 20)) < 0.1,
        st2 && st2.lengde.toFixed(2));

      // 3. avbryt, og Rediger
      await mus(85, -0.1);
      id('rorStikkAvbryt').click();
      this.sjekk('Avbryt i dialogen lar alt stå', id('dialog').classList.contains('skjult') && !RorUI._stikk);
      await mus(150, 40);
      this.sjekk('et klikk langt fra rørene sier fra i kartet', /Klikk på et rør/.test(varsel.textContent), varsel.textContent);
      Kart.settModus('rediger');
      this.sjekk('Rediger slår av modusen', !id('verktoyRorStikk').classList.contains('aktiv') && !RorUI._stikk);
    } finally {
      const d = id('dialog');
      if (d && !d.classList.contains('skjult')) id('dialogLukk').click();
      Kart.settModus('rediger');
      await this._rorTilbake(foer);
    }
  },

  /** «Endre rør»: dra et målt punkt, sett inn et nytt, forleng et rør – og angre. */
  async rorEndre() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
      const r = () => App.P.ror;
      this.sjekk('knappen «Endre rør» vises', !document.getElementById('verktoyRorEndre').classList.contains('skjult'));
      /* UTEN ANIMASJON. Et `setView` til en annen zoom animeres når målet er
         innenfor kartet, og mens det står på, ignorerer Leaflet neste
         `setView`. Da sto kartet på zoom 16 da «forleng»-klikket kom, 14 px
         var 18 m, og klikket 15 m bak enden ble tatt som et klikk på streken.
         Om det animeres, avhenger av hvor bredt kartet er. Står en animasjon
         fra før på, gjør Leaflet ingenting med `setView` i det hele tatt –
         også med `animate: false` – så prøven venter til kartet står stille. */
      const stille = async () => { for (let i = 0; i < 80 && Kart.kart._animatingZoom; i++) await this.vent(25); };
      await stille();
      Kart.kart.setView(ll(55, 0), 19, { animate: false });
      Kart.settModus('rorEndre');
      let dra = 0;
      Kart.lag.ror.eachLayer(l => { if (l.options && l.options.draggable) dra++; });
      this.sjekk('hvert målt punkt kan dras', dra === r().punkter.length, `${dra} av ${r().punkter.length}`);
      const leggFelt = () => document.getElementById('rorLeggTilFelt');
      this.sjekk('feltet i kartet ber om å velge et rør', !leggFelt().classList.contains('skjult')
        && /Klikk på røret du vil legge punkt til/.test(leggFelt().textContent), leggFelt().textContent);
      /* FØRSTE KLIKK VELGER RØRET – det legger ikke inn noe. Så sier feltet
         hvilket rør punktene legges til, og hvert klikk legger et punkt til det. */
      RorUI.kartklikk('rorEndre', ll(55, 0.1));
      this.sjekk('første klikk velger røret, og legger ikke inn noe', r().retting.nye.length === 0 && !!RorUI._leggTil
        && RorUI._leggTil.kode === '90PE', JSON.stringify(r().retting.nye));
      this.sjekk('  feltet sier «Legg til punkt på 90PE»', /Legg til punkt på 90PE/.test(leggFelt().textContent), leggFelt().textContent);
      let glorie = 0;
      Kart.lag.ror.eachLayer(l => { if (l.options && l.options.className === 'rorleggtil') glorie++; });
      this.sjekk('  og røret er merket i kartet', glorie === 1);
      // et klikk på 90PE mellom 50 og 60 setter inn et punkt der, med høyden på streken
      RorUI.kartklikk('rorEndre', ll(55, 0.1));
      const ny = r().retting.nye[0];
      this.sjekk('et klikk på røret setter inn et punkt', r().retting.nye.length === 1 && ny.kode === '90PE'
        && Math.abs(ny.z - 19.45) < 0.002, JSON.stringify(ny));
      const linje = Ror.byggLinjer(r(), App.P.mal, p => ({ x: p.o, y: p.n })).linjer.find(l => l.punkter.some(p => p.id === ny.id));
      const i = linje ? linje.punkter.findIndex(p => p.id === ny.id) : -1;
      this.sjekk('  og det står mellom de to punktene', i > 0 && Math.abs(linje.punkter[i - 1].o - o.x - 50) < 0.01
        && Math.abs(linje.punkter[i + 1].o - o.x - 60) < 0.01, linje && linje.punkter.map(p => (p.o - o.x).toFixed(0)).join(','));
      // dra et målt punkt: o og n flyttes, høyden står
      const maalt = r().punkter.find(p => !p.lagtTil && p.kode === '90PE' && Math.abs(p.o - o.x - 30) < 0.01 && Math.abs(p.n - o.y) < 0.01);
      const z = maalt.z;
      App.merk('flyttet målt punkt');
      RorUI.flyttPunkt(maalt.id, ll(30, 2));
      this.sjekk('et dratt punkt står der det ble sluppet', Math.abs(maalt.n - o.y - 2) < 0.01 && maalt.z === z && !!maalt.innmaalt,
        JSON.stringify(maalt));
      this.sjekk('  og flyttingen er en retting', !!r().retting.flytt[maalt.id]);
      // forlenge: utenfor røret, nær enden ved 560
      await stille();
      Kart.kart.setView(ll(570, 0), 19, { animate: false });
      this.sjekk('  kartet står på zoom 19 før forleng-klikket', Kart.kart.getZoom() === 19, String(Kart.kart.getZoom()));
      /* ET ANNET RØR MED SAMME NAVN: 90PE fra 500 til 560 er et eget rør. Det
         valgte (0–200) forlenges ikke dit – først «Velg et annet rør», så det. */
      const annet = leggFelt().querySelector('[data-legg="annet"]');
      if (annet) annet.click();
      this.sjekk('«Velg et annet rør» velger bort røret', !RorUI._leggTil && Kart.modus === 'rorEndre'
        && /Klikk på røret du vil legge punkt til/.test(leggFelt().textContent), leggFelt().textContent);
      RorUI.kartklikk('rorEndre', ll(555, 0.1));
      this.sjekk('  og et klikk velger det andre', !!RorUI._leggTil && RorUI._leggTil.ider.size === 7 && r().retting.nye.length === 1,
        RorUI._leggTil && RorUI._leggTil.ider.size);
      RorUI.kartklikk('rorEndre', ll(575, 3));
      await this.vent(600);
      const fo = r().retting.nye[1];
      this.sjekk('et klikk ved enden forlenger røret', !!fo && r().retting.koble.some(par => par.includes(fo.id)) && fo.z === 15,
        JSON.stringify(fo));
      this.sjekk('  og røret går dit', App.resultat.linjer.some(l => l.punkter.some(p => p.id === fo.id) && l.punkter.length === 8),
        App.resultat.linjer.map(l => l.punkter.length).join(','));
      this.sjekk('  feltet teller punktene som er lagt til', /1 lagt til nå/.test(leggFelt().textContent), leggFelt().textContent);
      Kart.settModus('rediger');
      this.sjekk('  og feltet er borte når verktøyet slås av', leggFelt().classList.contains('skjult'));
      // punktet åpnes: ny høyde
      RorUI.punktDialog(fo.id);
      const felt = document.getElementById('rorPunktZ');
      this.sjekk('et nytt punkt kan få en annen høyde', !!felt);
      if (felt) {
        felt.value = '14.5';
        document.getElementById('rorPunktOk').click();
        this.sjekk('  og høyden lagres', r().retting.nye[1].z === 14.5 && r().punkter.find(p => p.id === fo.id).z === 14.5);
      }
      RorUI.punktDialog(maalt.id);
      document.getElementById('rorPunktTilbake').click();
      this.sjekk('«Flytt tilbake» setter det der det ble målt', Math.abs(maalt.n - o.y) < 0.01 && !maalt.innmaalt
        && !r().retting.flytt[maalt.id]);
      await App.angre();
      const etter = r().punkter.find(p => p.id === maalt.id);
      this.sjekk('angre flytter det ut igjen', Math.abs(etter.n - o.y - 2) < 0.01, String(etter.n - o.y));

      /* NY HØYDE PÅ ET MÅLT PUNKT – med knapp, som en retting. Målingen står,
         og kan settes tilbake. */
      const mid = maalt.id;
      const pz = () => r().punkter.find(q => q.id === mid);
      const dialogLukket = () => document.getElementById('dialog').classList.contains('skjult');
      RorUI.punktDialog(mid);
      const zfelt = document.getElementById('rorPunktZ');
      this.sjekk('et målt punkt kan få en annen høyde', !!zfelt);
      if (zfelt) {
        zfelt.value = String(+(z - 0.4).toFixed(3));
        document.getElementById('rorPunktOk').click();
        this.sjekk('  høyden er en retting, og målingen står', Math.abs(pz().z - (z - 0.4)) < 0.0005 && pz().maaltZ === z
          && r().retting.hoyde[mid] === pz().z, JSON.stringify(pz()));
        this.sjekk('  og dialogen er lukket', dialogLukket());
      }
      // hele biten punktet står på: senk 0,2 m
      RorUI.punktDialog(mid);
      const dz = document.getElementById('rorBitDz');
      this.sjekk('hele biten kan heves eller senkes', !!dz);
      if (dz) {
        const bit = Ror.byggLinjer(r(), App.P.mal, p => ({ x: p.o, y: p.n })).linjer.find(l => l.punkter.some(p => p.id === mid));
        const foerZ = new Map(bit.punkter.map(p => [p.id, p.z]));
        dz.value = '-0.2';
        document.getElementById('rorBitOk').click();
        const avvik = [...foerZ].filter(([id, z0]) => Math.abs(r().punkter.find(q => q.id === id).z - (z0 - 0.2)) >= 0.0005);
        this.sjekk('  og hele biten er senket 0,2 m', foerZ.size > 2 && avvik.length === 0, `${avvik.length} av ${foerZ.size} står feil`);
        // punktet satt inn mellom 50 og 60 står på samme bit – det senkes der det står, i rettingen
        const lagt = r().retting.nye.filter(q => foerZ.has(q.id));
        this.sjekk('  et lagt-til punkt på biten også, i rettingen', lagt.length > 0
          && lagt.every(q => Math.abs(q.z - (foerZ.get(q.id) - 0.2)) < 0.0005), lagt.map(q => q.id + ':' + q.z).join(', ') || 'ingen på biten');
        this.sjekk('  og dialogen er lukket', dialogLukket());
      }
      RorUI.punktDialog(mid);
      const maaltKnapp = document.getElementById('rorPunktMaaltZ');
      this.sjekk('et punkt med ny høyde har «Tilbake til målt høyde»', !!maaltKnapp);
      if (maaltKnapp) {
        maaltKnapp.click();
        this.sjekk('  den tar rettingen bort', !(mid in r().retting.hoyde) && pz().z === z && pz().maaltZ === undefined, JSON.stringify(pz()));
        await App.angre();
        this.sjekk('  og angre gir den nye høyden igjen', Math.abs(pz().z - (z - 0.6)) < 0.0005, String(pz().z));
      }
      /* «KOBLES» I KODETABELLEN: i målerekkefølge syr ikke rør med samme navn
         sammen – se Ror.byggLinjer. Et valg i tabellen, og det kan angres. */
      RorUI.vis();
      const trekk = document.querySelector('tr[data-kode="90PE"] select[data-felt="trekk"]');
      this.sjekk('kodetabellen har «Kobles» for ledningene', !!trekk
        && !document.querySelector('tr[data-kode="90PE MUFFE"] select[data-felt="trekk"]'));
      if (trekk) {
        trekk.value = 'rekke';
        trekk.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('  «i målerekkefølge» lagres på koden', r().koder['90PE'].trekk === 'rekke');
        await App.angre();
        this.sjekk('  og kan angres', r().koder['90PE'].trekk === undefined);
      }
      Kart.settModus('rediger');
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Lengdeprofilen: tegnet, med avlesning under musa, og den følger valget. */
  async rorProfil() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      await this.vent(200);
      const l = document.getElementById('rorprofil');
      this.sjekk('lerretet har størrelse', l.width > 50 && l.height > 50, `${l.width}×${l.height}`);
      const px = l.getContext('2d').getImageData(0, 0, l.width, l.height).data;
      const forste = px.slice(0, 4).join(',');
      let ulike = 0;
      for (let i = 0; i < px.length; i += 16) if (px.slice(i, i + 4).join(',') !== forste) ulike++;
      this.sjekk('det er tegnet noe', ulike > 500, String(ulike));
      const r = l.getBoundingClientRect();
      l.dispatchEvent(new MouseEvent('mousemove', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      const tekst = document.getElementById('rorEtikett').textContent;
      this.sjekk('avlesningen viser overdekning og topp rør', /overdekning/.test(tekst) && /topp rør/.test(tekst), tekst);
      const d = Rorprofil.dataFor(App, App.resultat, App.resultat.linjer.find(x => x.id === RorUI.valgt));
      this.sjekk('dataene hører til det valgte røret', !!d && d.linje.id === RorUI.valgt);
      const A = App.resultat.linjer.find(x => x.kode === '90PE' && x.lengde > 150);
      RorUI.velgLinje(A.id);
      const dA = Rorprofil.dataFor(App, App.resultat, A);
      this.sjekk('muffen står på profilen til røret den sitter på',
        dA.objekter.length === 1 && dA.objekter[0].kode === '90PE MUFFE', JSON.stringify(dA.objekter.map(o => o.kode)));
      const B = App.resultat.linjer.find(x => x.kode === '180 PE');
      this.sjekk('og ikke på 180 PE en meter unna', Rorprofil.dataFor(App, App.resultat, B).objekter.length === 0);
      this.sjekk('velgeren følger valget', /90PE/.test(document.getElementById('ror_velg').selectedOptions[0].textContent));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * PROFILEN OG KARTET HENGER SAMMEN. Man ser noe i profilen – lite
   * overdekning, et lavbrekk – og må finne stedet i kartet. Pekeren i
   * profilen viser stedet i kartet, et klikk flytter kartet dit, og ◀ ▶ og
   * velgeren viser røret som velges.
   */
  async rorProfilKart() {
    const foer = JSON.stringify(App.P);
    const id = x => document.getElementById(x);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      // importen zoomer til rørene med en animasjon – den må være ferdig før vi flytter kartet selv
      await this.vent(400);
      const res = App.resultat;
      const A = res.linjer.find(x => x.kode === '90PE' && x.lengde > 150);
      // et annet sted i kartet først, så det synes at det flyttes
      Kart.kart.setView(L.latLng(59.9, 10.7), 12, { animate: false });
      const v = id('ror_velg');
      v.value = A.id;
      v.dispatchEvent(new Event('change', { bubbles: true }));
      await this.vent(300);
      const ll = res.linjer.find(x => x.id === A.id).xy.map(q => { const g = Geo.fraUtm(q.x, q.y, res.sone); return L.latLng(g.lat, g.lon); });
      const b = Kart.kart.getBounds();
      this.sjekk('velgeren viser hele røret i kartet', ll.every(p => b.contains(p)) && Kart.kart.getZoom() >= 15,
        `zoom ${Kart.kart.getZoom()}, ${ll.filter(p => b.contains(p)).length}/${ll.length} punkt i bildet`);
      Kart.kart.setView(L.latLng(59.9, 10.7), 12, { animate: false });
      id('ror_neste').click();
      await this.vent(300);
      const valgt = res.linjer.find(x => x.id === RorUI.valgt);
      const vb = Kart.kart.getBounds();
      const vll = valgt.xy.map(q => { const g = Geo.fraUtm(q.x, q.y, res.sone); return L.latLng(g.lat, g.lon); });
      this.sjekk('▶ viser det neste røret i kartet', vll.every(p => vb.contains(p)), valgt.kode);
      // tilbake til A, og zoomet litt ut så hele røret står
      v.value = A.id;
      v.dispatchEvent(new Event('change', { bubbles: true }));
      await this.vent(300);
      const zoomFoer = Kart.kart.getZoom(), midtFoer = Kart.kart.getCenter();
      // et klikk på røret i kartet velger det – men flytter ikke kartet
      RorUI.velgLinje(res.linjer.find(x => x.kode === '180 PE').id);
      await this.vent(200);
      this.sjekk('et rør valgt i kartet flytter ikke kartet', Kart.kart.getZoom() === zoomFoer
        && Kart.kart.distance(Kart.kart.getCenter(), midtFoer) < 0.5);
      RorUI.velgLinje(A.id);
      await this.vent(200);

      const l = Rorprofil.lerret, r = l.getBoundingClientRect();
      const sk = Rorprofil._skala;
      // pekeren midt på røret: 100 m inn
      const L0 = res.profiler.get(A.id).lengde;
      const px = sk.X(L0 / 2);
      l.dispatchEvent(new MouseEvent('mousemove', { clientX: r.left + px, clientY: r.top + r.height / 2 }));
      await this.vent(50);
      const m = Kart.lag.profilSted;
      const pa = !!m && Kart.kart.hasLayer(m);
      this.sjekk('pekeren i profilen viser stedet i kartet', pa);
      // stedet 100 m inn på røret: x = 100 i prøvedataene (røret går fra x 0 til 200 langs y 0)
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      if (pa) {
        const u = Geo.tilUtm(m.getLatLng().lat, m.getLatLng().lng, 32);
        this.sjekk('  på riktig sted langs røret', Math.abs(u.y - o.y) < 0.5 && Math.abs(Math.abs(u.x - o.x) - L0 / 2) < 1.5,
          `x ${(u.x - o.x).toFixed(2)}, y ${(u.y - o.y).toFixed(2)}, ventet x ${(L0 / 2).toFixed(1)}`);
      }
      l.dispatchEvent(new MouseEvent('mouseleave', {}));
      this.sjekk('  og forsvinner når pekeren går ut av profilen', !Kart.kart.hasLayer(Kart.lag.profilSted));
      this.sjekk('etiketten sier at et klikk viser stedet i kartet', /klikk.*kartet/i.test(id('rorEtikett').textContent),
        id('rorEtikett').textContent);

      // et klikk i profilen flytter kartet dit
      Kart.kart.setView(L.latLng(59.9, 10.7), 12, { animate: false });
      const pxK = sk.X(L0 / 4);
      for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) {
        l.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: r.left + pxK, clientY: r.top + 4, button: 0 }));
      }
      await this.vent(400);
      const c = Geo.tilUtm(Kart.kart.getCenter().lat, Kart.kart.getCenter().lng, 32);
      this.sjekk('et klikk i profilen flytter kartet til stedet', Math.abs(c.y - o.y) < 1 && Math.abs(Math.abs(c.x - o.x) - L0 / 4) < 2
        && Kart.kart.getZoom() >= 19, `x ${(c.x - o.x).toFixed(1)}, y ${(c.y - o.y).toFixed(1)}, zoom ${Kart.kart.getZoom()}`);
    } finally {
      if (Kart.lag.profilSted) Kart.kart.removeLayer(Kart.lag.profilSted);
      await this._rorTilbake(foer);
    }
  },

  /** 3D: gitteret går ned til rørene, og rørene tegnes som streker. */
  async ror3d() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      let streker = 0;
      const orig = Ror3d._verdensstrek;
      Ror3d._verdensstrek = function (...a) { streker++; return orig.apply(this, a); };
      try {
        document.getElementById('rorVis3d').click();
        await this.vent(900);
      } finally { Ror3d._verdensstrek = orig; }
      this.sjekk('3D er på', Ror3d.aktiv && !document.getElementById('ror3d').classList.contains('skjult'));
      this.sjekk('profilen er skjult', document.getElementById('rorprofil').classList.contains('skjult'));
      const g = Ror3d._sisteGitter;
      this.sjekk('gitteret er bygd rundt rørene', !!g && g.iKontekst > 100, g && String(g.iKontekst));
      const dypest = Math.min(...App.resultat.linjer.flatMap(l => l.punkter.map(p => p.z)));
      this.sjekk('og går ned til rørene', !!g && g.lav <= dypest, g && `${g.lav} mot ${dypest}`);
      this.sjekk('rørene ble tegnet som streker', streker >= 4, String(streker));
      document.getElementById('rorVisProfil').click();
      await this.vent(200);
      this.sjekk('tilbake til profilen', !Ror3d.aktiv && !document.getElementById('rorprofil').classList.contains('skjult'));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Rapporten: rørdelen alene, og rørene i prosjektrapporten ved siden av en veg. */
  async rorRapport() {
    const foer = JSON.stringify(App.P);
    const gammel = Rapport.visRapport;
    let html = null;
    Rapport.visRapport = h => { html = h; };
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      Rapport.apneRapport();
      this.sjekk('rapporten ble laget', !!html);
      this.sjekk('med tabell over rørene', !!html && /<h2>Rørene<\/h2>/.test(html));
      this.sjekk('med koden som tekst', !!html && /90PE/.test(html) && /180 PE/.test(html));
      this.sjekk('med oversiktsplanen', !!html && /class="rorplan" src="data:image\/png/.test(html));
      const profiler = html ? (html.match(/class="rorprofilbilde"/g) || []).length : 0;
      this.sjekk('og en lengdeprofil per rør over 20 m', profiler === 3, String(profiler));
      this.sjekk('bunnteksten sier hva høydene er', !!html && /topp rør/.test(html));

      /* EKSPORTKNAPPENE SKRIVER RØRENE SOM RØR (etappe 3b). Før kjente de bare
         veg og tomt, og alt som ikke var en tomt, ble skrevet som en veg – da
         sto knappene sperret for rør. Nå får hvert format rørene, og innholdet
         er rør: ingen SENTER-punkt og ingen vegkanter. Rutenettet er bare for
         tomt, og sier det. */
      {
        const gammelNed = Rapport.lastNed;
        const filer = [];
        let kastet = null;
        Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold }); };
        try {
          for (const kall of [() => Rapport.eksporter('kof'), () => Rapport.eksporter('landxml'),
            () => Rapport.eksporter('sosi'), () => Rapport.eksporter('dxf'), () => Rapport.eksportStikning(),
            () => Rapport.eksportMasser(), () => Rapport.eksportGeojson()]) {
            try { kall(); } catch (e) { kastet = e.message; }
          }
        } finally { Rapport.lastNed = gammelNed; }
        const endelser = filer.map(f => f.navn.replace(/^.*?(\.[A-Za-z]+|_[a-z]+\.csv)$/, '$1'));
        this.sjekk('eksportknappene skriver en fil per format for rør', !kastet && endelser.join(',')
          === '.KOF,.xml,.sos,.dxf,_stikning.csv,_groftemasser.csv,.geojson', kastet || endelser.join(','));
        this.sjekk('og innholdet er rør, ikke en veg', filer.length === 7 && /RORTOPP/.test(filer[0].innhold)
          && !/SENTER/.test(filer[0].innhold) && /<PlanFeature /.test(filer[1].innhold) && !/<Alignment /.test(filer[1].innhold));
        /* SOSI FOR ET INNMÅLT ANLEGG er innmålingen: én kurve per rør, med
           punktene fra fila – ingen bunn innvendig, ingen gravebunn, og svaret
           under knappene sier ingenting om dem. */
        const sos = filer.length === 7 ? filer[2].innhold : '', nRor = App.resultat.linjer.length;
        this.sjekk('SOSI for innmålte rør: én kurve per rør, bare innmålingen', (sos.match(/^\.KURVE /gm) || []).length === nRor
          && !/bunn innvendig|Grøftebunn|gravebunn/.test(sos), `${(sos.match(/^\.KURVE /gm) || []).length} kurver for ${nRor} rør`);
        // det de andre formatene melder, skal ikke stå under SOSI-knappen – her melder de noe med vilje
        const gammelMangler = RorEksport.mangler;
        RorEksport.mangler = () => ['1 SP 160PE: ingen gravebunn – grøfta er ikke regnet'];
        Rapport.lastNed = () => {};
        try { Rapport.eksporter('sosi'); } finally { Rapport.lastNed = gammelNed; RorEksport.mangler = gammelMangler; }
        const svarSosi = document.getElementById('eksportsvar').textContent;
        this.sjekk('  og svaret under knappen sier ingenting om gravebunnen', /Eksporterte/.test(svarSosi)
          && !/gravebunn/.test(svarSosi), svarSosi);
        this.forventFeil(/Rutenettet finnes bare for en tomt/);
        Rapport.eksportRutenett();
        const linje = document.getElementById('statuslinje').textContent;
        this.sjekk('rutenettet er bare for tomt, og sier det', /bare for en tomt/.test(linje), linje);
      }

      html = null;
      const demo = await (await fetch('demo/ydestad-demo.json')).json();
      App.P = demo;
      App.visAnleggsvelger(); App.malTilSkjema();
      await App.oppdater();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const t0 = Date.now();
      await Rapport.apneProsjektrapport();
      this.sjekk('prosjektrapporten ble laget', !!html && /Masseberegning – prosjekt/.test(html));
      this.sjekk('rørene står i oversikten som rør', !!html && /<td>rør<\/td>/.test(html));
      this.sjekk('og som egen del', !!html && /Lengdeprofiler/.test(html));
      this.sjekk('uten å vente på masser som aldri kommer', Date.now() - t0 < 30000, (Date.now() - t0) + ' ms');
      /* Samleeksporten tar både vegen og røret – med prefikset foran punktnavnene. */
      {
        const gammelNed = Rapport.lastNed;
        const filer = [];
        Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold }); };
        const t1 = Date.now();
        try { await Rapport.eksporterAlle('kof'); } finally { Rapport.lastNed = gammelNed; }
        const svar = document.getElementById('statuslinje').textContent;
        this.sjekk('samleeksporten skriver én fil', filer.length === 1, filer.map(f => f.navn).join(', '));
        this.sjekk('med vegen og røret', filer.length === 1 && /SENTER/.test(filer[0].innhold) && /RORTOPP/.test(filer[0].innhold)
          && !/Ikke med/.test(svar), svar);
        this.sjekk('innen rimelig tid', Date.now() - t1 < 30000, (Date.now() - t1) + ' ms');
      }
    } finally {
      Rapport.visRapport = gammel;
      await this._rorTilbake(foer);
    }
  },

  /** PDF-en for et røranlegg, og et prosjekt med veg og rør. */
  async rorPdf() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const bytes = await Pdfrapport.lag(false);
      this.sjekk('PDF-en ble laget', !!bytes && bytes.length > 2000, bytes ? bytes.length + ' byte' : 'ingen');
      const tekst = bytes ? new TextDecoder('latin1').decode(bytes) : '';
      this.sjekk('den er en PDF', tekst.startsWith('%PDF-1.') && tekst.trimEnd().endsWith('%%EOF'));
      const bilder = (tekst.match(/\/Subtype \/Image/g) || []).length;
      this.sjekk('planen og de tre profilene er med', bilder >= 4, bilder + ' bilder');

      const demo = await (await fetch('demo/ydestad-demo.json')).json();
      App.P = demo;
      App.visAnleggsvelger(); App.malTilSkjema();
      await App.oppdater();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      await this.ventPaBeregning(30000);
      const alle = await Pdfrapport.lagProsjekt(false);
      this.sjekk('prosjekt-PDF med veg og rør ble laget', !!alle && alle.length > 5000, alle ? alle.length + ' byte' : 'ingen');
      // og fila som lastes ned, er den PDF-en – ikke teksten «[object Promise]»
      const ekteUrl = URL.createObjectURL, ekteKlikk = HTMLAnchorElement.prototype.click;
      let blob = null;
      URL.createObjectURL = b => { blob = b; return 'blob:prove'; };
      HTMLAnchorElement.prototype.click = function () {};
      try { await Pdfrapport.lagProsjekt(true); } finally {
        URL.createObjectURL = ekteUrl; HTMLAnchorElement.prototype.click = ekteKlikk;
      }
      const hode = blob ? await blob.slice(0, 8).text() : '';
      const status = document.getElementById('statuslinje').textContent;
      this.sjekk('PDF-en for hele prosjektet som lastes ned, er en PDF', hode.startsWith('%PDF-1.') && blob.size > 5000
        && !/NaN/.test(status), `«${hode}» ${blob ? blob.size : 0} byte · ${status}`);
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Tegnforklaringen i rørbildet viser kodene i anlegget og ordene i tallene. */
  async rorForklaring() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
      App.visFane('forklaring');
      const tekst = document.getElementById('forklaringInnhold').textContent;
      this.sjekk('kodene i anlegget står i forklaringen', /90PE/.test(tekst) && /180 PE/.test(tekst), tekst.slice(0, 80));
      this.sjekk('topp rør og overdekning forklares', /Topp rør/.test(tekst) && /Overdekning/.test(tekst));
      this.sjekk('vegens streker står ikke der', !/Etter rensk/.test(tekst));
      this.sjekk('grøfteordene står i forklaringen', /Felles grøft/.test(tekst) && /Fundament og omfylling/.test(tekst));
      this.sjekk('og grøftefargene', /Grøftekant/.test(tekst) && /Gravebunn/.test(tekst));
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * Flatt terreng i en prøve: grøfta får kjente dybder, og ingenting hentes
   * fra Kartverket. Prøvefila har topp rør fra 15 til 20,2.
   */
  async _medFlattTerreng(z, f) {
    const ekteZ = Terreng.prototype.z, ekteLast = Terreng.prototype.lastKorridorer;
    Terreng.prototype.z = () => z;
    Terreng.prototype.lastKorridorer = async function () {};
    App._terrengnokkel = ''; App._groftNokkel = '';
    try { return await f(); }
    finally {
      Terreng.prototype.z = ekteZ; Terreng.prototype.lastKorridorer = ekteLast;
      App._terrengnokkel = ''; App._groftNokkel = '';
    }
  },

  /** Grøfta regnes med rørene: tallene finnes, og felles grøft telles én gang. */
  async groftBeregning() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const g = App.resultat && App.resultat.groft;
        this.sjekk('resultatet har grøfta', !!g);
        if (!g) return;
        const s = g.sum;
        this.sjekk('det graves', s.gravingLos > 100, String(s.gravingLos));
        this.sjekk('graving = fyll + røret', Math.abs(s.gravingLos + s.sprengning - s.fundament - s.omfylling
          - s.gjenfylling - s.rorvolum) < 0.01);
        const ror = App.resultat.linjer.reduce((a, l) => a + l.lengde, 0);
        this.sjekk('90PE og 180 PE i samme grøft gir kortere grøft enn rørene til sammen', s.lengde < ror - 50,
          `${s.lengde} / ${ror}`);
        this.sjekk('grøftemalen ligger på anlegget', App.P.mal.groft && App.P.mal.groft.helning === 1);
        this.sjekk('justeringene er tomme', App.P.ror.groft.strekninger.length === 0);
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Grøftedelen i Rør-fanen: feltene, tallene, og at en endring regnes om og kan angres. */
  async groftFane() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        App.visFane('ror');
        const fane = document.getElementById('rorInnhold');
        this.sjekk('grøftedelen står i Rør-fanen', /Grøft/.test(fane.textContent) && !!fane.querySelector('#groftHelning'));
        this.sjekk('med graving i m³', /Graving løsmasse/.test(fane.textContent));
        this.sjekk('og løpemeter etter dybde', /Grøft etter dybde/.test(fane.textContent));
        this.sjekk('og massebalansen', /Massebalanse/.test(fane.textContent));
        this.sjekk('hvert rør i lista har sin graving', /graving \d/.test(fane.querySelector('.rorliste').textContent));
        const foerGraving = App.resultat.groft.sum.gravingLos;
        const felt = fane.querySelector('#groftHelning');
        felt.value = '0.5'; felt.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('helningen lagres i grøftemalen', App.P.mal.groft.helning === 0.5);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og grøfta blir smalere', App.resultat.groft.sum.gravingLos < foerGraving - 1,
          `${App.resultat.groft.sum.gravingLos} / ${foerGraving}`);
        await App.angre();
        this.sjekk('angre gir 1:1 tilbake', App.P.mal.groft.helning === 1);
        const tull = document.getElementById('rorInnhold').querySelector('#groftFundament');
        tull.value = 'abc'; tull.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('et felt som ikke er et tall, endrer ingenting', App.P.mal.groft.fundament === 0.15);
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Grøftemål per kode, og et rør uten dimensjon som sier fra i stedet for å regnes med D = 0. */
  async groftKoder() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        App.visFane('rorkoder');
        const e = document.getElementById('rorKoder');
        const hel = e.querySelector('table.groftkoder tr[data-kode="32PE"] [data-groft="helning"]');
        this.sjekk('kodetabellen har grøftemål per kode', !!hel);
        if (!hel) return;
        hel.value = '0'; hel.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('helningen lagres på koden', !!App.P.ror.koder['32PE'].groft && App.P.ror.koder['32PE'].groft.helning === 0);
        const hel2 = document.querySelector('#rorKoder table.groftkoder tr[data-kode="32PE"] [data-groft="helning"]');
        hel2.value = ''; hel2.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('et tomt felt arver igjen', !App.P.ror.koder['32PE'].groft);
        const dim = document.querySelector('#rorKoder table.rorkoder tr[data-kode="90PE"] [data-felt="dim"]');
        dim.value = ''; dim.dispatchEvent(new Event('change', { bubbles: true }));
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const rad = document.querySelector('#rorKoder table.rorkoder tr[data-kode="90PE"]');
        this.sjekk('koden merkes: mangler dimensjon', !!rad && /mangler/.test(rad.textContent));
        const g = App.resultat.groft;
        this.sjekk('og røret er ikke med i grøfta', !g.perKode.has('90PE') && g.utenDimensjon.some(u => u.kode === '90PE'));
        this.sjekk('merknaden sier hvor mye', g.merknader.some(m => m.type === 'dimensjon' && /90PE/.test(m.tekst)));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * Et knutepunkt i kartet. Det står i alle tre rørene som møtes der, og
   * «Grøft på strekning» fra det til enden av en gren ble avvist som «ikke
   * samme rør» når knutepunktet ble lest som et punkt på et annet av dem.
   */
  async groftKnutepunkt() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const rader = [];
        let nr = 0;
        const p = (x, y) => {
          nr++;
          rader.push(`<CgPoint name="knute-${nr}" surveyOrder="${nr}" code="90PE" timeStamp="2026-09-01T10:00:00.000Z">`
            + `${(o.y + y).toFixed(3)} ${(o.x + x).toFixed(3)} 20.000</CgPoint>`);
        };
        for (let x = 0; x <= 100; x += 10) p(x, 0);
        for (let y = 10; y <= 40; y += 10) p(50, y);
        const xml = '<?xml version="1.0" encoding="utf-8"?>\n<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" '
          + 'version="1.2" date="2026-09-01"><Units><Metric linearUnit="meter"/></Units><Application name="Xsite Manage"/>'
          + `<CgPoints name="Default">\n${rader.join('\n')}\n</CgPoints></LandXML>`;
        await RorUI.importerTekst(xml, 'asbuilts_Knute.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('tre rør møtes i knutepunktet', App.resultat.linjer.length === 3, String(App.resultat.linjer.length));
        const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
        Kart.kart.setView(ll(50, 20), 19);
        Kart.settModus('groftStrekning');
        const boks = document.getElementById('dialog');
        // alle tre grenene – den gamle feilen godtok bare den som tilfeldigvis kom først
        let godtatt = 0;
        for (const [x, y] of [[0, 0], [100, 0], [50, 40]]) {
          boks.classList.add('skjult');
          GroftUI.kartklikk('groftStrekning', ll(50, 0));
          GroftUI.kartklikk('groftStrekning', ll(x, y));
          if (!boks.classList.contains('skjult') && document.getElementById('gsLagre')) godtatt++;
        }
        this.sjekk('strekningen fra knutepunktet til enden av hver gren godtas', godtatt === 3, godtatt + ' av 3');
        document.getElementById('gsHelning').value = '0';
        document.getElementById('gsLagre').click();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og grøfta finner den', App.P.ror.groft.strekninger.length === 1
          && !App.resultat.groft.merknader.some(m => m.type === 'justering'),
          App.resultat.groft.merknader.map(m => m.tekst).join(' | '));
        Kart.settModus('rediger');
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Grøfta i lengdeprofilen, og gravedybden i avlesningen. */
  async groftProfil() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const linje = App.resultat.linjer.find(l => l.id === RorUI.valgt);
        const d = Rorprofil.dataFor(App, App.resultat, linje);
        this.sjekk('profilen får grøfta', !!d.groft && d.groft.length > 10);
        const l = document.getElementById('rorprofil');
        Rorprofil.peker = l.clientWidth / 2;
        Rorprofil.tegn();
        this.sjekk('avlesningen viser gravedybden', /gravedybde/.test(document.getElementById('rorEtikett').textContent),
          document.getElementById('rorEtikett').textContent);
        Rorprofil.peker = null;
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * Et tegnet anlegg med én trase: spillvann og vann i samme grøft, og en kum
   * på spillvannet. Kalles inne i `_medFlattTerreng`.
   */
  async _planProsjekt() {
    App.P = App.nyttProsjekt();
    const a = App.nyttAnlegg('rorplan', 'Planlagte rør', App.P.anlegg[0].id);
    App.P.anlegg[0] = a; App.P.aktivt = a.id; delete App.P.ubestemt;
    const o = Geo.tilUtm(58.1412, 7.0705, 32);
    const gr = (x, y) => Geo.fraUtm(o.x + x, o.y + y, 32);
    a.ror.sone = 32;
    a.ror.plan.traseer.push({ id: 't1', punkter: [[0, 0], [40, 0], [80, 10]].map(([x, y], i) => {
      const g = gr(x, y);
      return { id: 'p' + (i + 1), lat: g.lat, lon: g.lon };
    }) });
    a.ror.koder = Ror.koderFra([{ kode: 'SP 160PE' }, { kode: 'VL 110PE' }], {});
    a.ror.plan.ror.push({ id: 'r1', trase: 't1', kode: 'SP 160PE', side: 0.4, regel: null, motsatt: false },
      { id: 'r2', trase: 't1', kode: 'VL 110PE', side: -0.4, regel: null, motsatt: false });
    a.ror.plan.kummer.push({ id: 'k1', ror: 'r1', punkt: 'p2', diameter: 1000 });
    App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema(); App.tegnAlt();
    clearTimeout(App._tidsavbrudd);
    await App.beregnRor();
    return { a, ll: (x, y) => { const g = gr(x, y); return L.latLng(g.lat, g.lon); } };
  },

  /**
   * Oversiktskartet: rørene fra et tegnet og et innmålt anlegg, valget, og
   * PDF-en med samleside og én side per type. Bakgrunnsflisene kommer fra en
   * stubbet fetch, så prøven trenger ikke nett.
   */
  async rorOversiktskart() {
    const foer = JSON.stringify(App.P);
    const ekteFetch = window.fetch;
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const im = App.nyttAnlegg('ror', 'Innmålt');
        im.ror.sone = 32;
        im.ror.punkter = [[0, -0.4, 19.5, 'SP 160PE'], [10, -0.4, 19.4, 'SP 160PE'], [20, -0.4, 19.3, 'SP 160PE'],
          [0, 5, 20, 'OV 200PVC'], [15, 5, 19.9, 'OV 200PVC'], [30, 5, 19.8, 'OV 200PVC'], [15, 5.3, 21, 'KUM']]
          .map(([x, y, z, kode], i) => ({ id: 'm' + (i + 1), kode, n: o.y + y, o: o.x + x, z, tid: '', nr: i + 1 }));
        im.ror.koder = Ror.koderFra(im.ror.punkter, {});
        App.P.anlegg.push(im);
        App.visAnleggsvelger();
        App.visMalfane();
        const aktivt = App.P.aktivt, prosjekt = JSON.stringify(App.P), poster = App.historikk.bakover.length;
        this.sjekk('knappene står der når prosjektet har rør', !document.getElementById('verktoyRorKart').classList.contains('skjult')
          && !document.getElementById('knappEksportRorkart').classList.contains('skjult'));

        const data = RorkartUI.samle();
        const koder = [...new Set(data.linjer.map(l => l.kode))].sort();
        this.sjekk('rørene fra begge anleggene er med – uten å bytte anlegg', JSON.stringify(koder) === '["OV 200PVC","SP 160PE","VL 110PE"]'
          && data.linjer.some(l => l.kilde === 'planlagt') && data.linjer.some(l => l.kilde === 'innmalt') && App.P.aktivt === aktivt,
        JSON.stringify(koder));
        this.sjekk('kummene: den tegnede på spillvannet, den innmålte på overvannet som går nærmest',
          data.kummer.some(k => k.kilde === 'planlagt' && k.kode === 'SP 160PE')
          && data.kummer.some(k => k.kilde === 'innmalt' && k.kode === 'OV 200PVC'), JSON.stringify(data.kummer.map(k => [k.kilde, k.kode])));

        // valget: alle kodene, «Ingen» og «Alle», og ingen valgt sies i dialogen
        const svar = RorkartUI.dialog(data);
        const rader = [...document.querySelectorAll('#dialoginnhold table.rorkartkoder tbody tr')];
        this.sjekk('valget viser de tre rørtypene, med farge', rader.length === 3 && rader.every(r => !!r.querySelector('.rorfarge')),
          String(rader.length));
        document.getElementById('rkIngen').click();
        document.getElementById('rkLag').click();
        this.sjekk('ingen valgt: dialogen står og sier fra', !document.getElementById('dialog').classList.contains('skjult')
          && /minst én/.test(document.getElementById('rkSvar').textContent));
        document.getElementById('rkAlle').click();
        rader.find(r => r.dataset.kode === 'OV 200PVC').querySelector('input').checked = false;
        document.getElementById('rkPapir').value = 'A4';
        this.sjekk('kotene og lengdeprofilene er på fra start', document.getElementById('rkKoter').checked
          && document.getElementById('rkProfiler').checked);
        this.sjekk('  og rørtypen skrevet langs rørene', !!document.getElementById('rkTekst') && document.getElementById('rkTekst').checked);
        /* KARTBLADENE: «auto» fra start, og notisen sier hvor mange ark det blir – før man trykker. Et lite
           anlegg får plass på ett; i 1:500 deles det. */
        const malestokk = document.getElementById('rkMalestokk'), bladNotis = () => document.getElementById('rkBlad').textContent;
        this.sjekk('kartbladene står på «auto», og notisen sier hvor mange ark det blir', !!malestokk && malestokk.value === 'auto'
          && /^Alt på ett ark, i 1:/.test(bladNotis()), bladNotis());
        // notisen følger avkrysningen: ingen rørtype – ingen notis
        const ovBoks = rader.find(r => r.dataset.kode === 'OV 200PVC').querySelector('input');
        document.getElementById('rkIngen').click();
        const utenTyper = bladNotis();
        document.getElementById('rkAlle').click();
        ovBoks.checked = false;
        ovBoks.dispatchEvent(new Event('change'));
        this.sjekk('  og den følger avkrysningen', utenTyper === '' && /^Alt på ett ark/.test(bladNotis()), JSON.stringify([utenTyper, bladNotis()]));
        // de prøves for seg lenger ned – her bare kartene
        document.getElementById('rkKoter').checked = false;
        document.getElementById('rkProfiler').checked = false;
        document.getElementById('rkLag').click();
        const valg = await svar;
        this.sjekk('valget gir kodene, en side per type, bakgrunnen og papiret', !!valg
          && JSON.stringify(valg.koder.slice().sort()) === '["SP 160PE","VL 110PE"]' && valg.perType === true
          && valg.bakgrunn === 'topograatone' && valg.papir === 'A4' && valg.koter === false && valg.profiler === false
          && valg.tekst === true && valg.malestokk === 'auto', JSON.stringify(valg));
        // et anlegg på 1 km: notisen sier hvor mange kartblad det blir, før man trykker
        {
          const stort = { sone: 32, kummer: [], vist: new Set(), koder: { 'SP 160PE': { system: 'spill', dim: 160 } },
            linjer: [{ kode: 'SP 160PE', kilde: 'innmalt', dim: 160, lengde: 1000, xy: [{ x: o.x, y: o.y }, { x: o.x + 1000, y: o.y }] }] };
          const svar2 = RorkartUI.dialog(stort);
          const notis = document.getElementById('rkBlad').textContent;
          const valgM = document.getElementById('rkMalestokk');
          valgM.value = '500';
          valgM.dispatchEvent(new Event('change'));
          const notis500 = document.getElementById('rkBlad').textContent;
          document.getElementById('rkAvbryt').click();
          await svar2;
          this.sjekk('et anlegg på 1 km: oversikten og fire kartblad i 1:1000', /^Oversikten og 4 kartblad i 1:1\s?000$/.test(notis), notis);
          this.sjekk('  og i 1:500 flere – notisen følger valget', /^Oversikten og \d+ kartblad i 1:500$/.test(notis500)
            && +/(\d+) kartblad/.exec(notis500)[1] > 4, notis500);
        }
        /* Et anlegg på 40 km gir for mange blad i 1:1000. «Auto» går da ned til 1:2000; velger man
           1:1000 selv, sier notisen hva man kan gjøre – og «Lag PDF» lukker ikke valget, men sier det samme. */
        {
          const langt = { sone: 32, kummer: [], vist: new Set(), koder: { 'SP 160PE': { system: 'spill', dim: 160 } },
            linjer: [{ kode: 'SP 160PE', kilde: 'innmalt', dim: 160, lengde: 40000, xy: [{ x: o.x, y: o.y }, { x: o.x + 40000, y: o.y }] }] };
          const svar3 = RorkartUI.dialog(langt);
          const notisAuto = document.getElementById('rkBlad').textContent;
          const valgL = document.getElementById('rkMalestokk');
          valgL.value = '1000';
          valgL.dispatchEvent(new Event('change'));
          const notis1000 = document.getElementById('rkBlad').textContent;
          document.getElementById('rkLag').click();
          const stod = !document.getElementById('dialog').classList.contains('skjult');
          const svarTekst = document.getElementById('rkSvar').textContent;
          document.getElementById('rkAvbryt').click();
          const valg3 = await svar3;
          this.sjekk('40 km: «auto» går ned til 1:2000, der det ikke blir for mange', /^Oversikten og \d+ kartblad i 1:2\s?000$/.test(notisAuto), notisAuto);
          this.sjekk('  i 1:1000 er det for mange, og notisen sier hva man kan gjøre',
            /^\d+ kartblad i 1:1\s?000 er for mange – velg en mindre målestokk/.test(notis1000), notis1000);
          this.sjekk('  og «Lag PDF» lukker ikke valget, men sier det samme', stod && svarTekst === notis1000 && valg3 === null,
            JSON.stringify([stod, svarTekst, valg3]));
        }

        // bakgrunnen: en grå flis fra en stubbet fetch
        const flis = await new Promise(los => {
          const l = document.createElement('canvas'); l.width = 256; l.height = 256;
          const c = l.getContext('2d'); c.fillStyle = '#d0d0d0'; c.fillRect(0, 0, 256, 256);
          l.toBlob(los, 'image/png');
        });
        const adresser = [];
        window.fetch = async (url, o2) => {
          if (/cache\.kartverket\.no/.test(String(url))) { adresser.push(String(url)); return new Response(flis, { status: 200, headers: { 'Content-Type': 'image/png' } }); }
          return ekteFetch(url, o2);
        };
        const bytes = await RorkartUI.lag(valg, false, data);
        const tekst = bytes ? new TextDecoder('latin1').decode(bytes) : '';
        this.sjekk('PDF-en har samlesiden og én side per type, liggende A4', /\/Count 3\b/.test(tekst)
          && /\/MediaBox \[0 0 841\.89 595\.28\]/.test(tekst), (tekst.match(/\/Count \d+/) || [''])[0]);
        this.sjekk('hver side har bakgrunnskartet', (tekst.match(/\/Subtype \/Image/g) || []).length === 3,
          String((tekst.match(/\/Subtype \/Image/g) || []).length));
        // nøyaktig de flisene flisplanen ber om for sidene – i rekkefølgen nivå/rad/kolonne
        const ventet = new Set(Rorkart.sider(data, valg).flatMap(s => Rorkart.flisplan(s.utsnitt, 32, 'topograatone').fliser.map(f => f.url)));
        // sidene overlapper, så samme flis kan hentes til flere av dem – nettleseren har den da i hurtigbufferen
        this.sjekk('  hentet fra Kartverkets UTM-fliser for sone 32 – de flisene sidene dekker', new Set(adresser).size === ventet.size
          && adresser.every(u => ventet.has(u)), `${new Set(adresser).size} av ${ventet.size}: ${adresser[0] || 'ingen'}`);
        const strommer = (await PdfImport.lesStrommer(bytes)).join('\n');
        // i forklaringen: fet, svart og vannrett – typene står også langs rørene i kartet, og de teller ikke her
        const iForklaringen = kode => new RegExp(`/F2 (9|7\\.5) Tf 0 0 0 rg 1 0 0 1 [\\d.]+ [\\d.]+ Tm \\(${kode}\\) Tj`).test(strommer);
        this.sjekk('tegnforklaringen har typene, og Kartverket er kreditert', iForklaringen('SP 160PE') && iForklaringen('VL 110PE')
          && !strommer.includes('(OV 200PVC)') && strommer.includes('Kartgrunnlag \\251 Kartverket'));
        // stiplingen i selve kartet – mellom klippet og dets Q – ikke bare i forklaringen
        const kartet = (await PdfImport.lesStrommer(bytes)).filter(s => s.includes(' re W n')).map(s => {
          const deler = s.slice(s.lastIndexOf('q ', s.indexOf(' re W n'))).split(/\s+/);
          let dybde = 0, n = 0;
          for (; n < deler.length; n++) { if (deler[n] === 'q') dybde++; else if (deler[n] === 'Q' && --dybde === 0) break; }
          return deler.slice(0, n + 1).join(' ');
        });
        this.sjekk('det tegnede er stiplet i kartet, og forklaringen sier hva som er hva',
          / 0 d /.test(kartet[0]) && strommer.includes('Heltrukken: innm\\345lt') && strommer.includes('Stiplet: planlagt'));
        // rørtypen skrevet langs rørene i selve kartet, i hvite tekstbokser – ikke bare i forklaringen
        this.sjekk('rørtypen står skrevet langs rørene i kartet', /\(SP 160PE\) Tj/.test(kartet[0]) && /\(VL 110PE\) Tj/.test(kartet[0])
          && / 1 1 1 rg [^Q]* b Q/.test(kartet[0]), kartet[0].slice(0, 160));

        // flisene kommer ikke: PDF-en lages likevel, uten bakgrunn, og det sies
        window.fetch = async (url, o2) => (/cache\.kartverket\.no/.test(String(url))
          ? new Response('', { status: 503 }) : ekteFetch(url, o2));
        const uten = await RorkartUI.lag(Object.assign({}, valg, { perType: false }), false, data);
        const tUten = uten ? new TextDecoder('latin1').decode(uten) : '';
        const sUten = uten ? (await PdfImport.lesStrommer(uten)).join('\n') : '';
        this.sjekk('uten fliser: PDF-en lages uten bakgrunn, og både kartet og statuslinja sier fra', !!uten
          && !/\/Subtype \/Image/.test(tUten) && sUten.includes('Bakgrunnskartet kunne ikke hentes')
          && /bakgrunnskartet kunne ikke hentes/.test(document.getElementById('statuslinje').textContent),
        document.getElementById('statuslinje').textContent);
        // sviktet den første siden, prøves ikke de neste – hver ville ventet hele fristen sin
        let kall = 0;
        window.fetch = async (url, o2) => {
          if (!/cache\.kartverket\.no/.test(String(url))) return ekteFetch(url, o2);
          kall++;
          return new Response('', { status: 503 });
        };
        const forste = Rorkart.flisplan(Rorkart.sider(data, valg)[0].utsnitt, 32, 'topograatone').fliser.length;
        await RorkartUI.lag(valg, false, data);
        this.sjekk('en side uten bakgrunn: de neste prøver ikke', kall <= 2 * forste, `${kall} kall, første side har ${forste} fliser`);
        // «Avbryt» stopper alt, og en ny henting kan begynne etterpå
        window.fetch = (url, o2) => (/cache\.kartverket\.no/.test(String(url))
          ? new Promise((los, avvis) => { o2.signal.addEventListener('abort', () => avvis(new DOMException('avbrutt', 'AbortError'))); })
          : ekteFetch(url, o2));
        const igang = RorkartUI.lag(valg, false, data);
        await this.vent(50);
        const dobbel = await RorkartUI.lag(valg, false, data);
        this.sjekk('en henting til mens den første pågår, blir avvist', dobbel === null
          && /lages allerede/.test(document.getElementById('statuslinje').textContent));
        const avbryt = document.getElementById('framdriftAvbryt');
        this.sjekk('framdriftsboksen har «Avbryt» mens bakgrunnen hentes', !avbryt.classList.contains('skjult'));
        avbryt.click();
        const svarEtter = await igang;
        this.sjekk('«Avbryt» stopper hentingen: ingen fil, og statuslinja sier det', svarEtter === null
          && /avbrutt/.test(document.getElementById('statuslinje').textContent) && avbryt.classList.contains('skjult')
          && document.getElementById('framdrift').classList.contains('skjult'), document.getElementById('statuslinje').textContent);
        window.fetch = ekteFetch;

        /* TERRENGET: koter i kartet og en lengdeprofil per rør. Terrenget heller
           mot øst, og hentingen er stubbet – ingen nett. */
        const ekteOmraade = Terreng.prototype.lastOmraade, ekteFliser = Terreng.prototype._lastFliser;
        const flatZ = Terreng.prototype.z, appTerreng = App.terreng;
        Terreng.prototype.lastOmraade = async () => ({ hentet: 0, mangler: 0 });
        Terreng.prototype._lastFliser = async () => ({ hentet: 0, mangler: 0 });
        Terreng.prototype.z = (x) => 21.5 + (x - o.x) * 0.05;
        try {
          const medT = await RorkartUI.lag(Object.assign({}, valg, { bakgrunn: '', koter: true, profiler: true, perType: false }), false, RorkartUI.samle());
          const tT = medT ? new TextDecoder('latin1').decode(medT) : '';
          const sT = medT ? (await PdfImport.lesStrommer(medT)).filter(s => /side \d+ av/.test(s)) : [];
          const status = document.getElementById('statuslinje').textContent;
          this.sjekk('med terreng: kartet og én profilside per rør (A4)', /\/Count 4\b/.test(tT) && sT.length === 4,
            `${(tT.match(/\/Count \d+/) || [''])[0]} · ${status}`);
          this.sjekk('kotene står i kartet', sT[0] && sT[0].includes('0.6 0.42 0.24 RG') && sT[0].includes('H\\370ydekote hver'));
          this.sjekk('numrene i kartet er numrene over profilene', ['1', '2', '3'].every(n => sT[0].includes(`(${n}) Tj`))
            && sT.slice(1).map(s => (/\((SP 160PE|VL 110PE) \\267 (\d)\)/.exec(s) || []).slice(1).join(' ')).join(', ')
              === 'SP 160PE 1, SP 160PE 2, VL 110PE 3', sT.slice(1).map(s => (/\(([A-Z]{2} \d+PE \\267 \d)\)/.exec(s) || [''])[0]).join(', '));
          this.sjekk('profilen har tallbåndet med overdekningen', sT[1] && sT[1].includes('(Overdekning)') && sT[1].includes('(Terreng)'));
          this.sjekk('statuslinja teller profilene', /3 lengdeprofiler/.test(status), status);
          this.sjekk('appens terrengmodell er urørt', App.terreng === appTerreng);
          // «Avbryt» også mens terrenget hentes – ikke bare bakgrunnskartet
          Terreng.prototype._lastFliser = async function (trengs, framdrift) {
            for (let i = 0; i < 400; i++) { await new Promise(r => setTimeout(r, 10)); if (framdrift) framdrift(i, 400); }
            return { hentet: 0, mangler: 0 };
          };
          const igangT = RorkartUI.lag(Object.assign({}, valg, { bakgrunn: '', koter: false, profiler: true, perType: false }), false, RorkartUI.samle());
          await this.vent(80);
          const knappT = document.getElementById('framdriftAvbryt');
          this.sjekk('«Avbryt» står der også når bare terrenget hentes', !knappT.classList.contains('skjult'));
          knappT.click();
          const svarT = await igangT;
          this.sjekk('  og stopper terrenghentingen: ingen fil', svarT === null
            && /avbrutt/.test(document.getElementById('statuslinje').textContent), document.getElementById('statuslinje').textContent);
        } finally {
          Terreng.prototype.lastOmraade = ekteOmraade; Terreng.prototype._lastFliser = ekteFliser; Terreng.prototype.z = flatZ;
        }

        this.sjekk('ingenting i prosjektet er endret, og ingen angrepost', JSON.stringify(App.P) === prosjekt
          && App.P.aktivt === aktivt && App.historikk.bakover.length === poster);
      });
    } finally {
      window.fetch = ekteFetch;
      await this._rorTilbake(foer);
    }
  },

  /** Et tegnet anlegg regnes som et innmålt: linjer, profiler, grøft, kummer og kontroller. */
  async planBeregning() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        const res = App.resultat;
        this.sjekk('resultatet er et rørresultat med plan', !!res && res.type === 'ror' && res.plan === true);
        this.sjekk('to rør', res.linjer.length === 2, String(res.linjer.length));
        const sp = res.linjer.find(l => l.kode === 'SP 160PE');
        this.sjekk('selvfall: topp 2,0 m under terrenget i enden', Math.abs(sp.punkter[0].z - 19.5) < 1e-6, String(sp.punkter[0].z));
        this.sjekk('grøfta er regnet, med kummen', res.groft.sum.gravingLos > 50 && res.groft.sum.kumvolum > 1,
          JSON.stringify(res.groft.sum));
        this.sjekk('kumlista', res.kummer.length === 1 && Math.abs(res.kummer[0].terreng - 21.5) < 1e-6);
        this.sjekk('en profil per rør', res.profiler.size === 2);
        this.sjekk('anlegget har innhold – det autolagres', App.harInnhold());
        this.sjekk('erPlan', App.erPlan() === true);
        // lagring og åpning: fila går gjennom den samme klargjøringen som når et prosjekt åpnes
        const apnet = App.klargjorProsjekt(Object.assign(App.nyttProsjekt(), JSON.parse(JSON.stringify(App.P))));
        const pl = apnet.anlegg[0].ror.plan;
        this.sjekk('planen står seg gjennom lagring og åpning', pl.traseer.length === 1 && pl.ror.length === 2
          && pl.kummer.length === 1 && apnet.anlegg[0].mal.plan.overdekning === 2 && !apnet.ubestemt);
        /* En ødelagt plan i fila skal ryddes, ikke velte åpningen. Prøven av
           geometrien kjøres FØR fila er ryddet, og `plan.traseer.length` kastet
           for {}, true og tekst – med tomme paneler og ingen melding. */
        const velter = [];
        for (const plan of [{}, true, 'x', { traseer: null }, { traseer: 5 }]) {
          try {
            const q = App.klargjorProsjekt(Object.assign(App.nyttProsjekt(), { navn: 'p', aktivt: 'a1',
              anlegg: [{ id: 'a1', type: 'ror', ror: { punkter: [], plan } }] }));
            if (!q.anlegg[0].ror.plan || !Array.isArray(q.anlegg[0].ror.plan.traseer)) velter.push(JSON.stringify(plan) + ': ikke ryddet');
          } catch (e) { velter.push(JSON.stringify(plan) + ': ' + e.message); }
        }
        this.sjekk('en ødelagt plan i fila ryddes i stedet for å velte åpningen', !velter.length, velter.join(' | '));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** «Planlagte rør (tegn)» i førstevalget og i anleggslista. */
  async planNyttAnlegg() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg();
      document.querySelector('#velganlegg [data-velg="rorplan"]').click();
      this.sjekk('førstevalget gir et tegnet anlegg', App.erPlan() && App.P.anlegg.length === 1 && !App.P.ubestemt);
      this.sjekk('og står i «Ny trase»', Kart.modus === 'tegnTrase', Kart.modus);
      const synlig = id => !document.getElementById(id).classList.contains('skjult');
      this.sjekk('tegneverktøyene vises', synlig('verktoyTrase') && synlig('verktoyKum') && synlig('verktoySnu'));
      this.sjekk('importens verktøy vises ikke', !synlig('verktoyRorImport') && !synlig('verktoyRorAv'));
      this.sjekk('grøfteverktøyene vises', synlig('verktoyGroftStrekning') && synlig('verktoyGroftSammen'));
      Kart.settModus('rediger');
      App.visAnleggsvelger();
      document.querySelector('#anleggspanel [data-nyttplan]').click();
      this.sjekk('anleggslista legger til et nytt', App.P.anlegg.length === 2 && App.erPlan()
        && App.anlegg().navn === 'Planlagte rør 2', App.anlegg().navn);
      Kart.settModus('rediger');
      await App.angre();
      this.sjekk('og angre tar det bort igjen', App.P.anlegg.length === 1);
      /* Et prosjekt som ikke har bestemt seg, har ett tomt anlegg og
         førstevalget oppe. Lista skal bytte det ut, som rørimporten gjør –
         ikke legge et nytt ved siden av og la spørsmålet stå. */
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg();
      document.querySelector('#anleggspanel [data-nyttplan]').click();
      this.sjekk('i et ubestemt prosjekt bytter lista ut det tomme anlegget', App.P.anlegg.length === 1
        && App.erPlan() && !App.P.ubestemt && document.getElementById('velganlegg').classList.contains('skjult'),
        App.P.anlegg.map(a => a.type).join(','));
      Kart.settModus('rediger');
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Ny trase med klikk: punktene, festet til et innmålt rør, dialogen med to rør, og angre. */
  async planTegnTrase() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        App.leggTilPlan();
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
        Kart.kart.setView(ll(100, 20), 18);
        this.sjekk('anlegget står i «Ny trase»', Kart.modus === 'tegnTrase');
        RorPlanUI.tegnKlikk(ll(100, 0));     // 90PE har et målt punkt her
        const status1 = document.getElementById('statuslinje').textContent;
        this.sjekk('statuslinja sier «ved», ikke «festet» – bare endene kobles', /ved 90PE, kobles på om det blir en ende/.test(status1)
          && !/festet/.test(status1), status1);
        RorPlanUI.tegnKlikk(ll(100, 30));
        RorPlanUI.tegnKlikk(ll(140, 30));
        RorPlanUI.angreSiste();
        RorPlanUI.tegnKlikk(ll(150, 40));
        this.sjekk('tre punkt i traseen som tegnes', RorPlanUI._ny.length === 3);
        this.sjekk('det første er festet til det innmålte røret', !!RorPlanUI._ny[0].fest && RorPlanUI._ny[0].fest.kode === '90PE');
        let skisse = 0;
        Kart.lag.ror.eachLayer(l => { if (l.options && l.options.className === 'planskisse') skisse++; });
        this.sjekk('traseen som tegnes, vises', skisse === 1, String(skisse));
        RorPlanUI.avsluttTrase();
        this.sjekk('dialogen «Rør i traseen» åpnes', !document.getElementById('dialog').classList.contains('skjult')
          && !!document.getElementById('planLagre'));
        document.getElementById('planNyRad').click();
        const rader = document.querySelectorAll('#planRader .planrad');
        rader[0].querySelector('.plankode').value = '90PE';
        rader[1].querySelector('.plankode').value = 'SP 160PE';
        rader[1].querySelector('.planside').value = '0.5';
        document.getElementById('planLagre').click();
        const status2 = document.getElementById('statuslinje').textContent;
        this.sjekk('og når traseen er lagret: hvilken ende som ble koblet', /starten er koblet på 90PE/.test(status2), status2);
        const plan = App.P.ror.plan;
        this.sjekk('traseen er lagret med tre punkt og to rør', plan.traseer.length === 1
          && plan.traseer[0].punkter.length === 3 && plan.ror.length === 2 && plan.ror[1].side === 0.5);
        this.sjekk('påkoblingen er låst på røret med samme kode, med kilde', plan.laast.length === 1
          && plan.laast[0].ror === plan.ror[0].id && !!plan.laast[0].kilde, JSON.stringify(plan.laast));
        this.sjekk('den nye koden står i kodetabellen', !!App.P.ror.koder['SP 160PE']);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og rørene er regnet', App.resultat.linjer.length === 2, String(App.resultat.linjer.length));
        // spillvannet (fri ende, topp 19,5) går rett gjennom 180 PE (topp 19,5) der det krysser
        this.sjekk('krysset med det innmålte 180 PE varsles', App.resultat.merknader.some(m => m.type === 'kryss'
          && /180 PE/.test(m.tekst)), App.resultat.merknader.map(m => m.tekst).join(' | '));
        // «Lås» på påkoblingen uten å endre noe: koblingen står, og møtet med 90PE er ikke et kryss
        RorPlanUI.punktfelt(plan.ror[0].id, plan.traseer[0].punkter[0].id);
        const posterFoerLaas = App.historikk.bakover.length;
        document.getElementById('ppLaas').click();
        this.sjekk('å låse på nytt uten å endre noe legger ingen angrepost', App.historikk.bakover.length === posterFoerLaas,
          `${posterFoerLaas} → ${App.historikk.bakover.length}`);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('å låse påkoblingen på nytt gir ikke «treffer» der den er koblet på',
          !!App.P.ror.plan.laast[0].kilde && !App.resultat.merknader.some(m => m.type === 'kryss' && /90PE treffer 90PE/.test(m.tekst)),
          App.resultat.merknader.map(m => m.tekst).join(' | '));
        await App.angre();
        this.sjekk('angre tar hele traseen bort', App.P.ror.plan.traseer.length === 0);
        /* En ende på vannledningen 90PE, men bare et spillvannsrør i traseen:
           det skal ikke låses på vannledningens høyde. Her tok det første røret
           høyden når ingen hadde samme kode. */
        Kart.settModus('tegnTrase');
        RorPlanUI.tegnKlikk(ll(100, 0));
        RorPlanUI.tegnKlikk(ll(100, 30));
        RorPlanUI.avsluttTrase();
        document.querySelector('#planRader .plankode').value = 'SP 160PE';
        document.getElementById('planLagre').click();
        const linja = document.getElementById('statuslinje').textContent;
        this.sjekk('en ende på et rør med en annen kode låses ikke på det', App.P.ror.plan.traseer.length === 1
          && App.P.ror.plan.laast.length === 0 && /ingen av rørene/.test(linja), linja);
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Redigering i kartet: punktene, kummen, sette inn og slette, og snu fallretningen. */
  async planRediger() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        const { ll } = await this._planProsjekt();
        Kart.kart.setView(ll(40, 0), 18);
        Kart.settModus('rediger');
        let punkter = 0, kummer = 0;
        Kart.lag.ror.eachLayer(l => {
          if (l.options && l.options.draggable) punkter++;
          if (l.options && l.options.className === 'plankum') kummer++;
        });
        this.sjekk('tracepunktene kan dras', punkter === 3, String(punkter));
        this.sjekk('kummen tegnes', kummer === 1, String(kummer));
        /* Traseen ligger under rørene. Lå den øverst, traff et klikk midt på et
           rør med sideavstand 0 traseen og satte inn et punkt i stedet for å
           velge røret. Der traseen er dekket, setter et dobbeltklikk på røret
           inn punktet. */
        let traselag = null, strek = null;
        Kart.lag.ror.eachLayer(l => {
          if (l.options && l.options.className === 'plantrase') traselag = l;
          if (l.options && l.options.rorId === 'r1') strek = l;
        });
        this.sjekk('traseen ligger under rørene', !!traselag && traselag.options.pane === 'plantraser'
          && +Kart.kart.getPane('plantraser').style.zIndex < +getComputedStyle(Kart.kart.getPane('overlayPane')).zIndex);
        const tr0 = App.P.ror.plan.traseer[0], n0 = tr0.punkter.length;
        if (strek) strek.fire('dblclick', { latlng: ll(20, -0.4), originalEvent: new MouseEvent('dblclick') });
        this.sjekk('dobbeltklikk på røret setter inn et punkt i traseen', tr0.punkter.length === n0 + 1);
        await App.angre();
        /* Grøfteverktøyene: et tegnet anlegg har ingen målte punkt, så det er
           knekkpunktene på rørene som velges. Spillvannet ligger 0,4 m til
           høyre for traseen – sør, når den går østover. */
        Kart.settModus('groftStrekning');
        GroftUI.kartklikk('groftStrekning', ll(0, -0.4));
        GroftUI.kartklikk('groftStrekning', ll(40, -0.4));
        const gs = document.getElementById('gsLagre');
        this.sjekk('«Grøft på strekning» velger knekkpunktene på et tegnet rør',
          !document.getElementById('dialog').classList.contains('skjult') && !!gs);
        if (gs) document.getElementById('gsAvbryt').click();
        Kart.settModus('groftSammen');
        GroftUI.kartklikk('groftSammen', ll(20, -0.4));
        GroftUI.kartklikk('groftSammen', ll(20, 0.4));
        const par = (App.P.ror.groft || { sammen: [] }).sammen[0] || [];
        this.sjekk('«Felles grøft» lagres mot knekkpunkt, ikke mellompunkt', par.length === 2
          && par.every(id => /^r\d+:p\d+$/.test(id)), JSON.stringify(par));
        await App.angre();
        this.sjekk('og angre tar den bort', !(App.P.ror.groft && App.P.ror.groft.sammen.length));
        Kart.settModus('rediger');
        // angre bytter ut prosjektet – planen hentes etter det
        const plan = App.P.ror.plan, t = plan.traseer[0];
        App.merk('flyttet tracepunkt');
        RorPlanUI.flyttPunkt('t1', 'p3', ll(80, 20));
        this.sjekk('punktet er flyttet', Math.abs(t.punkter[2].lat - ll(80, 20).lat) < 1e-12);
        const nytt = RorPlanUI.settInnPaaTrase('t1', ll(20, 0.3));
        this.sjekk('et punkt satt inn på traseen', t.punkter.length === 4 && t.punkter[1].id === nytt);
        /* Et klikk forbi enden, eller på et punkt som finnes, lander på det
           punktet – et punkt til der ville gitt et strekk uten lengde, og en
           pigg i røret ved siden av i en knekk. */
        const igjen = RorPlanUI.settInnPaaTrase('t1', ll(-5, 0));
        this.sjekk('klikk på et punkt som finnes, setter ikke inn et til', t.punkter.length === 4 && igjen === 'p1', igjen);
        RorPlanUI._vekslKum(plan.ror[0], 'p2');
        this.sjekk('kummen tas bort når den finnes', plan.kummer.length === 0);
        RorPlanUI._vekslKum(plan.ror[0], 'p2');
        this.sjekk('og settes på igjen med anleggets diameter', plan.kummer.length === 1 && plan.kummer[0].diameter === 1000);
        // en grøftejustering peker på punktet – den blir stående, og ingen nye overtar id-en
        App.P.ror.groft = { strekninger: [{ fra: 'r1:p1', til: 'r1:p2', mal: {}, fjell: 0.5, egen: false }], sammen: [] };
        RorPlanUI.velgPunkt('t1', 'p2');
        RorPlanUI.slettValgt();
        this.sjekk('punktet er slettet, og kummen på det', t.punkter.length === 3 && plan.kummer.length === 0);
        const nyId = RorPlanUI.settInnPaaTrase('t1', ll(10, 0.2));
        this.sjekk('et nytt punkt overtar ikke id-en en grøftejustering peker på', !!nyId && nyId !== 'p2', nyId);
        RorPlanUI.velgPunkt('t1', nyId);
        RorPlanUI.slettValgt();
        RorPlanUI.kartklikk('snuTrase', ll(50, 10.15));
        this.sjekk('fallretningen er snudd for begge rørene', plan.ror.every(x => x.motsatt === true));
        await App.angre();
        this.sjekk('angre snur den tilbake', App.P.ror.plan.ror.every(x => x.motsatt === false));
        /* Et valgt punkt hører til anlegget det ble valgt i. Id-ene går igjen
           i hvert tegnet anlegg – t1, p2 – så uten det slettet Delete punktet
           med samme id i det anlegget man hadde byttet til. */
        RorPlanUI.velgPunkt('t1', 'p3');
        const kopi = JSON.parse(JSON.stringify(App.anlegg()));
        kopi.id = 'kopi'; kopi.navn = 'Kopi';
        App.P.anlegg.push(kopi);
        App.byttAnlegg('kopi');
        const n = App.P.ror.plan.traseer[0].punkter.length;
        RorPlanUI.slettValgt();
        this.sjekk('Delete i et annet anlegg sletter ikke punktet med samme id der',
          App.P.ror.plan.traseer[0].punkter.length === n);
        // et tegnet anlegg med traseer slettes ikke uten å spørre – som et innmålt
        const gammelBekreft = App.bekreft;
        let spurt = null;
        App.bekreft = async tekst => { spurt = tekst; return false; };
        try { await App.slettAnlegg('kopi'); } finally { App.bekreft = gammelBekreft; }
        this.sjekk('et tegnet anlegg slettes ikke uten å spørre', !!spurt && App.P.anlegg.some(a => a.id === 'kopi'));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Rør-fanen og Koder-fanen for et tegnet anlegg. */
  async planFane() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        App.visFane('ror');
        const inn = document.getElementById('rorInnhold');
        this.sjekk('fanen viser traseen med begge rørene', /Trase 1/.test(inn.textContent)
          && /SP 160PE/.test(inn.textContent) && /VL 110PE/.test(inn.textContent));
        this.sjekk('og kumlista', !!inn.querySelector('table.kumliste') && /k1/.test(inn.querySelector('table.kumliste').textContent));
        this.sjekk('og fallet på selvfallsrøret', /fall 0,0–0,0 ‰/.test(inn.textContent), inn.textContent.slice(0, 400));
        this.sjekk('grøftedelen er med', !!inn.querySelector('#groftBunntillegg'));
        const od = inn.querySelector('#planOverdekning');
        od.value = '2.5';
        od.dispatchEvent(new Event('change'));
        this.sjekk('overdekningen lagres', App.P.mal.plan.overdekning === 2.5);
        // et ugyldig tall settes tilbake i feltet selv, ikke bare i statuslinja
        const od2 = document.querySelector('#rorInnhold #planOverdekning');
        od2.value = '-3';
        od2.dispatchEvent(new Event('change'));
        this.sjekk('et ugyldig tall settes tilbake i feltet', od2.value === '2.5' && App.P.mal.plan.overdekning === 2.5, od2.value);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const sp = App.resultat.linjer.find(l => l.kode === 'SP 160PE');
        this.sjekk('og røret legges dypere', Math.abs(sp.punkter[0].z - 19.0) < 1e-6, String(sp.punkter[0].z));
        document.querySelector('#rorInnhold [data-plansnu="r1"]').click();
        this.sjekk('Snu snur røret', App.P.ror.plan.ror[0].motsatt === true);
        document.querySelector('#rorInnhold [data-planslett="r2"]').click();
        this.sjekk('Slett tar bort røret', App.P.ror.plan.ror.length === 1);
        await App.angre();
        this.sjekk('og angre gir det tilbake', App.P.ror.plan.ror.length === 2);
        App.visFane('rorkoder');
        // fanen er valgt – om sidepanelet er oppe, avhenger av skjermbredden
        this.sjekk('Koder-fanen er valgt', document.getElementById('fane-rorkoder').classList.contains('aktiv')
          && !document.querySelector('.fane[data-fane="rorkoder"]').classList.contains('skjult'));
        const tabell = document.querySelector('#rorKoder table.rorkoder:not(.groftkoder):not(.plankoder)');
        this.sjekk('kodetabellen teller rør, ikke punkt', !!tabell && /Rør/.test(tabell.querySelector('thead').textContent));
        const gods = document.querySelector('#rorKoder table.plankoder input[data-plan="gods"]');
        this.sjekk('kodetabellen har planfeltene', !!gods);
        const kode = gods.closest('tr').dataset.kode;
        gods.value = '9.1';
        gods.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('og godset lagres på koden', App.P.ror.koder[kode].gods === 9.1, JSON.stringify(App.P.ror.koder[kode]));
        const regel = document.querySelector(`#rorKoder table.plankoder tr[data-kode="${kode}"] select[data-plan="regel"]`);
        regel.value = 'trykk';
        regel.dispatchEvent(new Event('change', { bubbles: true }));
        this.sjekk('og regelen', App.P.ror.koder[kode].regel === 'trykk');
        /* Angre mens «Nytt rør i traseen» står oppe – Ctrl+Z virker også i et
           felt – bytter ut prosjektet. «Lagre» skal skrive i det som gjelder,
           ikke i det som ble angret bort. */
        App.visFane('ror');
        document.querySelector('#rorInnhold [data-plansnu="r1"]').click();
        document.querySelector('#rorInnhold [data-plannytt="t1"]').click();
        await App.angre();
        document.querySelector('#planRader .plankode').value = 'OV 160PVC';
        document.getElementById('planLagre').click();
        this.sjekk('et rør lagret etter angre havner i prosjektet som gjelder', App.P.ror.plan.ror.length === 3
          && App.P.ror.plan.ror.some(x => x.kode === 'OV 160PVC'), String(App.P.ror.plan.ror.length));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Profilen til et tegnet rør: kontrollpunktene, punktfeltet, fall videre, klikk og dra. */
  async planProfil() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        RorUI.velgLinje('r1');
        const SP = RorPlan.kodeAv(App.P.ror.koder, 'SP 160PE');
        const data = () => Rorprofil.dataFor(App, App.resultat, App.resultat.linjer.find(x => x.id === 'r1'));
        this.sjekk('profilen får kontrollpunktene: endene og kummen', data().plan && data().plan.kontroll.length === 3);
        RorPlanUI.punktfelt('r1', 'p3');
        const felt = document.getElementById('ppBunn');
        this.sjekk('punktfeltet viser bunn innvendig', !!felt
          && Math.abs(parseFloat(felt.value) - RorPlan.bunnFraTopp(19.5, SP)) < 0.001, felt && felt.value);
        felt.value = '19.0';
        document.getElementById('ppLaas').click();
        this.sjekk('høyden er låst', App.P.ror.plan.laast.some(x => x.ror === 'r1' && x.punkt === 'p3' && x.bunn === 19));
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        RorPlanUI.punktfelt('r1', 'p1');
        document.getElementById('ppFall').value = '30';
        document.getElementById('ppFallKnapp').click();
        const L1 = App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === 'p1');
        const L2 = App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === 'p2');
        const k = App.resultat.kontroll.filter(c => c.ror === 'r1');
        const ds = k.find(c => c.punkt === 'p2').s - k.find(c => c.punkt === 'p1').s;
        this.sjekk('fall videre låser begge ender av strekket', !!L1 && !!L2 && Math.abs((L1.bunn - L2.bunn) / ds - 0.030) < 1e-4);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og motfallet opp til p3 varsles', App.resultat.merknader.some(m => m.type === 'motfall' && m.linje === 'r1'));
        const tekst = Rorprofil.tegnPaa(Rorprofil.lerret, data(), { peker: 100, bunn: 48 });
        this.sjekk('avlesningen gir bunn innvendig og fallet i promille', /bunn innv\. /.test(tekst) && /fall 30,0 ‰/.test(tekst)
          && !/ %/.test(tekst), tekst);
        // klikk på et kontrollpunkt i profilen åpner punktfeltet; dra låser det lavere
        Rorprofil.tegn();
        const sk = Rorprofil._skala, c3 = data().plan.kontroll.find(c => c.punkt === 'p3');
        const rect = Rorprofil.lerret.getBoundingClientRect();
        const mus = (type, dy) => Rorprofil.lerret.dispatchEvent(new MouseEvent(type,
          { clientX: rect.left + sk.X(c3.s), clientY: rect.top + sk.Y(c3.topp) + dy, bubbles: true }));
        mus('mousedown', 0); mus('mouseup', 0);
        this.sjekk('klikk på et kontrollpunkt åpner punktfeltet', !document.getElementById('dialog').classList.contains('skjult')
          && !!document.getElementById('ppBunn'));
        document.getElementById('dialog').classList.add('skjult');
        mus('mousedown', 0); mus('mousemove', 25);
        this.sjekk('mens man drar, står den nye høyden under profilen',
          /Slipp for å låse/.test(document.getElementById('rorEtikett').textContent));
        mus('mouseup', 25);
        const L3 = App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === 'p3');
        this.sjekk('dra ned låser det lavere, på hel centimeter', !!L3 && L3.bunn < 19 && Math.abs(L3.bunn * 100 - Math.round(L3.bunn * 100)) < 1e-9,
          L3 && String(L3.bunn));
        // for høyt: 1,35 m overdekning under grensen på 2,0
        RorPlanUI.laas('r1', 'p3', 20.0);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('for lite overdekning varsles', App.resultat.merknader.some(m => m.type === 'overdekning' && m.linje === 'r1'));
        /* Klikk på røret mellom kontrollpunktene setter inn et punkt og åpner
           punktfeltet – med høyden røret har der, og «fall videre» skal virke
           fra det, selv om det ikke er et kontrollpunkt ennå. */
        Rorprofil.tegn();
        const sk2 = Rorprofil._skala, q20 = data().profil.prover.reduce((a, b) => (Math.abs(b.s - 20) < Math.abs(a.s - 20) ? b : a));
        const rect2 = Rorprofil.lerret.getBoundingClientRect();
        const mus2 = type => Rorprofil.lerret.dispatchEvent(new MouseEvent(type,
          { clientX: rect2.left + sk2.X(q20.s), clientY: rect2.top + sk2.Y(q20.topp), bubbles: true }));
        const foerPunkt = App.P.ror.plan.traseer[0].punkter.map(p => p.id);
        mus2('mousedown'); mus2('mouseup');
        const nyPunkt = App.P.ror.plan.traseer[0].punkter.map(p => p.id).find(id => !foerPunkt.includes(id));
        const ppB = document.getElementById('ppBunn');
        this.sjekk('klikk på røret i profilen setter inn et punkt, med høyden der i punktfeltet', !!nyPunkt && !!ppB
          && Math.abs(parseFloat(ppB.value) - RorPlan.bunnFraTopp(q20.topp, SP)) < 0.002, ppB && ppB.value);
        document.getElementById('ppFall').value = '10';
        document.getElementById('ppFallKnapp').click();
        const Ln = App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === nyPunkt);
        const Lp2 = App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === 'p2');
        const sP2 = App.resultat.kontroll.find(c => c.ror === 'r1' && c.punkt === 'p2').s;
        this.sjekk('og «fall videre» fra det låser det og neste kontrollpunkt', !!Ln && !!Lp2
          && Math.abs((Ln.bunn - Lp2.bunn) / (sP2 - q20.s) - 0.010) < 2e-4, JSON.stringify({ Ln, Lp2 }));
        RorPlanUI.slettPunkt('t1', nyPunkt);         // ut igjen – resten av prøven regner med p1, p2, p3
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        /* EN PÅKOBLING ER EN KOBLING, OGSÅ NÅR HØYDEN LÅSES PÅ NYTT. «Lås» i
           punktfeltet, en dragning eller «fall videre» skrev en låst høyde uten
           kilden – og da sto det «treffer» i merknadene der røret er koblet på,
           og «Hent på nytt» var borte. */
        const pl = App.P.ror.plan;
        // et innmålt punkt å være koblet på – bunn innvendig 19,0455 − 0,160 + 0,0145 = 18,900
        const inn = App.nyttAnlegg('ror', 'Innmålt');
        inn.id = 'innmalt';
        inn.ror.koder = Ror.koderFra([{ kode: 'SP 160PE' }], {});
        inn.ror.punkter = [{ id: 'm1', kode: 'SP 160PE', o: 0, n: 0, z: 19.0455 }];
        App.P.anlegg.push(inn);
        pl.laast = pl.laast.filter(x => !(x.ror === 'r1' && x.punkt === 'p2'));
        pl.laast.push({ ror: 'r1', punkt: 'p2', bunn: 18.9, kilde: { anlegg: 'innmalt', punkt: 'm1', topp: 19.0455 } });
        RorPlanUI.punktfelt('r1', 'p2');
        this.sjekk('en påkobling med rørets høyde er «hentet fra et innmålt rør»',
          /hentet fra et innmålt rør/.test(document.getElementById('dialoginnhold').textContent));
        document.getElementById('dialog').classList.add('skjult');
        RorPlanUI.laas('r1', 'p2', 18.8);
        const Lk = pl.laast.find(x => x.ror === 'r1' && x.punkt === 'p2');
        this.sjekk('å låse en påkobling på nytt beholder koblingen', !!Lk && Lk.bunn === 18.8 && !!Lk.kilde, JSON.stringify(Lk));
        RorPlanUI.punktfelt('r1', 'p2');
        this.sjekk('og punktfeltet sier at høyden er satt for hånd', /for hånd/.test(document.getElementById('dialoginnhold').textContent)
          && !!document.getElementById('ppHent'));
        document.getElementById('dialog').classList.add('skjult');
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        // fall videre fra p1: neste kontrollpunkt er påkoblingen, og den flyttes ikke – p1 settes så fallet dit blir 10 ‰
        RorPlanUI.fallVidere('r1', 'p1', 10, 25);
        const kp = App.resultat.kontroll.filter(c => c.ror === 'r1');
        const L1b = pl.laast.find(x => x.ror === 'r1' && x.punkt === 'p1'), L2b = pl.laast.find(x => x.ror === 'r1' && x.punkt === 'p2');
        const ds2 = kp.find(c => c.punkt === 'p2').s - kp.find(c => c.punkt === 'p1').s;
        this.sjekk('fall videre flytter ikke en påkobling', L2b.bunn === 18.8 && !!L2b.kilde);
        this.sjekk('men setter punktet før, så fallet ned til den blir det som er skrevet', !!L1b
          && Math.abs((L1b.bunn - 18.8) / ds2 - 0.010) < 1e-4, L1b && String(L1b.bunn));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Rapporten og PDF-en for et tegnet anlegg: kilden, regel og fall, kumlista – og i prosjektrapporten. */
  async planRapport() {
    const foer = JSON.stringify(App.P);
    const gammel = Rapport.visRapport;
    let html = null;
    Rapport.visRapport = h => { html = h; };
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        Rapport.apneRapport();
        this.sjekk('rapporten sier at rørene er tegnet', !!html && /Tegnet i HM Grunnlag/.test(html));
        this.sjekk('og kaller dem ikke innmålte', !!html && !/Innmålte rør/.test(html) && !/innmålte punkt i fila/.test(html));
        this.sjekk('bunnteksten sier hva høydene er', !!html && /bunn innvendig/.test(html));
        this.sjekk('rørtabellen har regel og fall', !!html && /selvfall/.test(html) && /trykk/.test(html) && /Fall ‰/.test(html));
        this.sjekk('og kumlista', !!html && /<h2>Kummer<\/h2>/.test(html) && /k1/.test(html));
        this.sjekk('massetabellen har kummene', !!html && /Kummene \(betong\)/.test(html));
        const bytes = await Pdfrapport.lag(false);
        const strommer = bytes ? await PdfImport.lesStrommer(bytes) : [];
        const innhold = strommer.map(s => (typeof s === 'string' ? s : new TextDecoder('latin1').decode(s))).join('\n');
        this.sjekk('PDF-en sier at rørene er tegnet', /Tegnede r\\370r/.test(innhold));
        this.sjekk('PDF-en har kumlista', /KUMMER/.test(innhold));
        this.sjekk('og grøftemassene med kummene', /GR\\330FTEMASSER/.test(innhold) && /Kummene \\\(betong\\\)/.test(innhold));
        // ‰ er WinAnsi 137, oktalt \211 – uten den falt tegnet stille ut av PDF-en
        this.sjekk('promilletegnet kommer med', /FALL \\211/.test(innhold));
        // i prosjektrapporten står anlegget som planlagte rør, ved siden av et innmålt
        html = null;
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await Rapport.apneProsjektrapport();
        this.sjekk('prosjektrapporten skiller planlagte og innmålte rør', !!html && /<td>planlagte rør<\/td>/.test(html)
          && /<td>rør<\/td>/.test(html));
        this.sjekk('og bunnteksten har begge', !!html && /bunn innvendig/.test(html) && /innmålte punkt i fila/.test(html));
      });
    } finally {
      Rapport.visRapport = gammel;
      await this._rorTilbake(foer);
    }
  },

  /** Forklaringen i et tegnet anlegg har ordene for planleggingen – og ikke ordene for en innmåling. */
  async planForklaring() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        App.visFane('forklaring');
        const tekst = document.getElementById('forklaringInnhold').textContent;
        this.sjekk('ordene for tegnede rør står der', /Bunn innvendig/.test(tekst) && /Selvfall og trykk/.test(tekst)
          && /Kontrollpunkt/.test(tekst) && /Trase/.test(tekst) && /Kontrollene/.test(tekst));
        this.sjekk('men ikke ordene for en innmåling', !/Enslig punkt/.test(tekst) && !/Bryt, koble og slå av/.test(tekst)
          && !/Punktene i fila/.test(tekst));
        App.visFane('ror');
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /** Eksporten av et tegnet anlegg: fanen, hver knapp, og samlefila med et innmålt anlegg ved siden av. */
  async planEksport() {
    const foer = JSON.stringify(App.P);
    const gammelNed = Rapport.lastNed;
    const filer = [];
    Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold }); };
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        const fane = document.querySelector('.fane[data-fane="eksport"]');
        this.sjekk('Eksport-fanen vises for et tegnet anlegg', !!fane && !fane.classList.contains('skjult'));
        const tekst = id => document.getElementById(id).textContent;
        this.sjekk('knappene sier hva de lager for rør', /3D-linjer/.test(tekst('knappEksportLandxml'))
          && /[Gg]røftemasser/.test(tekst('knappEksportMasser')), tekst('knappEksportLandxml'));
        this.sjekk('rutenettet er skjult for rør', document.getElementById('knappEksportRutenett').classList.contains('skjult'));
        for (const id of ['knappEksportKof', 'knappEksportLandxml', 'knappEksportSosi', 'knappEksportDxf',
          'knappEksportStikning', 'knappEksportMasser', 'knappEksportGeojson']) document.getElementById(id).click();
        const inn = slutt => (filer.find(f => f.navn.endsWith(slutt)) || {}).innhold || '';
        this.sjekk('en fil per knapp', filer.length === 7, filer.map(f => f.navn).join(', '));
        this.sjekk('KOF med bunn, topp, gravebunn og kummen', ['RORBUNN', 'RORTOPP', 'GRAVBUNN', 'KUMBUNN']
          .every(k => inn('.KOF').includes(k)));
        this.sjekk('LandXML med en linje per rør og høyde', (inn('.xml').match(/<PlanFeature /g) || []).length === 6,
          String((inn('.xml').match(/<PlanFeature /g) || []).length));
        this.sjekk('SOSI med rørledningene og kummen', /Rørledning/.test(inn('.sos')) && /\.\.OBJTYPE Kum/.test(inn('.sos')));
        this.sjekk('DXF med et lag per kode og høyde', /SP_160PE_BUNN/.test(inn('.dxf')) && /VL_110PE_GRAVEBUNN/.test(inn('.dxf')));
        this.sjekk('stikningslista med de tre høydene', /Bunn_innvendig;Topp_ror;Gravebunn/.test(inn('_stikning.csv')));
        this.sjekk('grøftemassene per kode', /Graving_m3/.test(inn('_groftemasser.csv')) && /SP 160PE/.test(inn('_groftemasser.csv')));
        let geo = null;
        try { geo = JSON.parse(inn('.geojson')); } catch (e) { geo = null; }
        this.sjekk('GeoJSON med rørene og kummen', !!geo && geo.features.filter(f => f.properties.type === 'ror').length === 2
          && geo.features.some(f => f.properties.type === 'kum'));
        /* Et rør uten dimensjon har ingen høyder og kommer ikke med. Fila og
           svaret under knappene skal si det – ikke se komplette ut. */
        App.P.ror.koder = Ror.koderFra([{ kode: 'DRENS' }], App.P.ror.koder);
        App.P.ror.plan.ror.push({ id: 'r9', trase: 't1', kode: 'DRENS', side: 1.5, regel: null, motsatt: false });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        filer.length = 0;
        document.getElementById('knappEksportLandxml').click();
        const svar1 = document.getElementById('eksportsvar').textContent;
        this.sjekk('et rør uten dimensjon står som «ikke med» i fila og i svaret', /<!-- Ikke med: DRENS/.test(inn('.xml'))
          && /Ikke med: DRENS/.test(svar1), svar1);
        App.P.ror.plan.ror.pop();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        // samlefila: et innmålt anlegg ved siden av det tegnede
        filer.length = 0;
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        App.settEksportomfang('alle');
        try { await Rapport.eksporterAlle('landxml'); } finally { App.settEksportomfang('dette'); }
        const svar = document.getElementById('statuslinje').textContent;
        const xml = filer.length ? filer[0].innhold : '';
        this.sjekk('samlefila har begge røranleggene', filer.length === 1 && xml.includes('Planlagte rør – 1 SP 160PE – bunn innvendig')
          && (xml.match(/<PlanFeature /g) || []).length > 6 && xml.includes('Planlagte rør – k1 bunnløp') && !/Ikke med/.test(svar), svar);
        // DXF og SOSI: rørlagene får anleggsbokstaven, og ingen lagnavn er lengre enn R12 tåler
        filer.length = 0;
        App.settEksportomfang('alle');
        /* Det de andre formatene melder om et anlegg, skal ikke stå i SOSI-samlefila for det innmålte – her
           melder de noe med vilje. Det tegnede melder sitt eget (en annen vei), og det står der. */
        const gammelMangler = RorEksport.mangler;
        try {
          await Rapport.eksporterAlle('dxf');
          RorEksport.mangler = () => ['1 SP 160PE: ingen gravebunn – prøvemelding'];
          await Rapport.eksporterAlle('sosi');
        } finally { App.settEksportomfang('dette'); RorEksport.mangler = gammelMangler; }
        this.sjekk('SOSI-samlefila sier ingenting om gravebunnen til det innmålte', !/prøvemelding/.test(inn('.sos')),
          inn('.sos').split('\r\n').filter(r => r.startsWith('!')).join(' | '));
        const dxf = inn('.dxf'), lag = [...dxf.matchAll(/\r\n8\r\n([^\r\n]+)/g)].map(m => m[1]);
        this.sjekk('DXF-samlefila: rørlagene med anleggsbokstav, ingen over 31 tegn', lag.some(l => /^[A-Z]_SP_160PE_BUNN$/.test(l))
          && lag.every(l => l.length <= 31), lag.filter(l => l.length > 31).join(', ') || [...new Set(lag)].slice(0, 6).join(', '));
        this.sjekk('SOSI-samlefila har rørledningene fra begge', /\.\.ANLEGG "Planlagte rør"/.test(inn('.sos'))
          && (inn('.sos').match(/^\.\.OBJTYPE Rørledning$/gm) || []).length > 4);
        /* Det innmålte står i millimeter, som i innmålingsfila, og med koden, punktene og hva slags ledning
           kodetabellen sier – så hele fila står i millimeter. Kurvene uten høydereferanse er de innmålte. */
        const sosRader = inn('.sos').split('\r\n'), kurver = [];
        sosRader.forEach((r, i) => { if (r.startsWith('.KURVE')) kurver.push(sosRader.slice(i + 1, sosRader.indexOf('..NØH', i))); });
        const innmalte = kurver.filter(k => !k.some(r => r.startsWith('..HØYDEREF')));
        this.sjekk('  i millimeter, og de innmålte med objekttypen, koden og ledningstypen – ikke anlegget', sosRader.includes('...ENHET 0.001') && innmalte.length > 0
          && innmalte.every(k => k[0] === '..OBJTYPE Rørledning' && k[1].startsWith('..NAVN ')
            && k.slice(2).every(r => /^\.\.(LEDNINGSTYPE|DIAMETER|MATERIALE) /.test(r))),
        JSON.stringify(innmalte.slice(0, 2)));
      });
    } finally {
      Rapport.lastNed = gammelNed;
      await this._rorTilbake(foer);
    }
  },

  /**
   * Samlefila har ett koordinatsystem. To røranlegg på hver side av en
   * sonegrense (12° Ø) regnes i hver sin sone; det ene blir stående utenfor,
   * og det sies. Et tomt anlegg hoppes over uten å vente på et resultat.
   */
  async planEksportSoner() {
    const foer = JSON.stringify(App.P);
    const gammelNed = Rapport.lastNed;
    const filer = [];
    Rapport.lastNed = (navn, innhold) => { filer.push({ navn, innhold }); };
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        const lag = (lon, navn) => {
          const a = App.nyttAnlegg('rorplan', navn);
          a.ror.sone = Geo.sone(lon);
          if (lon) {
            a.ror.plan.traseer.push({ id: 't1', punkter: [{ id: 'p1', lat: 63.0, lon }, { id: 'p2', lat: 63.0004, lon }] });
            a.ror.koder = Ror.koderFra([{ kode: 'SP 160PE' }], {});
            a.ror.plan.ror.push({ id: 'r1', trase: 't1', kode: 'SP 160PE', side: 0, regel: null, motsatt: false });
          }
          return a;
        };
        const vest = lag(11.99, 'Vest'), ost = lag(12.01, 'Øst'), tom = lag(0, 'Tom');
        App.P.anlegg = [vest, ost, tom]; App.P.aktivt = vest.id; delete App.P.ubestemt;
        App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema(); App.tegnAlt();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('det vestre anlegget regnes i sone 32', App.sone === 32, String(App.sone));
        App.settEksportomfang('alle');
        const t0 = Date.now();
        try { await Rapport.eksporterAlle('kof'); } finally { App.settEksportomfang('dette'); }
        const svar = document.getElementById('eksportsvar').textContent;
        this.sjekk('anlegget i sone 33 står utenfor fila, og det sies', filer.length === 1
          && /Øst \(annen UTM-sone \(33\) enn fila \(32\)\)/.test(svar), svar);
        this.sjekk('fila har det vestre anlegget under sone 32', filer.length === 1 && /EUREF89 UTM32 /.test(filer[0].innhold)
          && /RORTOPP/.test(filer[0].innhold));
        this.sjekk('det tomme anlegget hoppes over uten å vente', /Tom \(ingenting tegnet ennå\)/.test(svar)
          && Date.now() - t0 < 15000, (Date.now() - t0) + ' ms');
      });
    } finally {
      Rapport.lastNed = gammelNed;
      await this._rorTilbake(foer);
    }
  },

  /**
   * Avvik mot innmålt: knappen slår sammenligningen av og på, og den står i
   * fanen, kartet, profilen, merknadene, rapporten og PDF-en – uten at planen
   * eller de innmålte høydene endres.
   */
  async planAvvik() {
    const foer = JSON.stringify(App.P);
    const gammel = Rapport.visRapport;
    let html = null;
    Rapport.visRapport = h => { html = h; };
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        /* Et innmålt anlegg langs spillvannet – det ligger 0,4 m til høyre for
           traseen (y = −0,4) med topp 19,5: rett, 5 cm til høyre, 6 cm for
           høyt, 12 cm til venstre. */
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const im = App.nyttAnlegg('ror', 'Innmålt');
        im.ror.sone = 32;
        im.ror.punkter = [[0, -0.4, 19.5], [10, -0.45, 19.5], [20, -0.4, 19.56], [30, -0.28, 19.5]].map(([x, y, z], i) =>
          ({ id: 'm' + (i + 1), kode: 'SP 160PE', n: o.y + y, o: o.x + x, z, tid: '', nr: i + 1 }));
        im.ror.koder = Ror.koderFra(im.ror.punkter, {});
        App.P.anlegg.push(im);
        App.visAnleggsvelger();
        const planFoer = JSON.stringify(App.P.ror.plan), innFoer = JSON.stringify(im.ror.punkter);
        App.visFane('ror');
        RorUI.vis();
        const knapp = () => document.getElementById('planAvvik');
        this.sjekk('knappen er av i et nytt anlegg', !!knapp() && knapp().getAttribute('aria-pressed') === 'false'
          && App.resultat.avvik === null && !document.querySelector('table.avvikliste'));
        knapp().click();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const av = App.resultat.avvik;
        this.sjekk('knappen på: fire punkt knyttet til spillvannet', !!av && av.punkter.length === 4
          && av.punkter.every(p => p.linje === 'r1'), av ? av.punkter.map(p => p.punkt + '→' + p.linje).join(',') : 'ingen');
        const p = id => av.punkter.find(x => x.punkt === id);
        // traseen går via lengde- og breddegrader og tilbake: et par µm, ikke mer
        this.sjekk('5 cm til høyre, 6 cm for høyt, 12 cm til venstre', Math.abs(p('m2').side - 0.05) < 1e-4
          && Math.abs(p('m3').hoyde - 0.06) < 1e-4 && Math.abs(p('m4').side + 0.12) < 1e-4,
        av.punkter.map(x => `${x.punkt}: ${x.side.toFixed(6)} / ${x.hoyde.toFixed(6)}`).join(', '));
        this.sjekk('to utenfor toleransen', av.punkter.filter(x => !x.ok).map(x => x.punkt).join(',') === 'm3,m4');
        this.sjekk('knappen står inne, med toleransene og tabellene', knapp().getAttribute('aria-pressed') === 'true'
          && !!document.getElementById('planAvvikSelvfall') && document.querySelectorAll('table.avvikliste').length === 2);
        const rad = document.querySelector('table.avvikliste tbody tr').textContent;
        this.sjekk('raden for spillvannet: fire punkt, 30 av 81 m innmålt, to utenfor', /SP 160PE/.test(rad) && /30 av 81 m/.test(rad)
          && /2 ⚠/.test(rad), rad);
        const verst = document.querySelectorAll('table.avvikliste')[1].querySelector('tbody tr').textContent;
        this.sjekk('de største avvikene har rørnummeret – to rør med samme kode skal kunne skilles', /^\s*1 SP 160PE/.test(verst), verst);
        const felt = ['planAvvikPlan', 'planAvvikSelvfall', 'planAvvikTrykk', 'planAvvikSok'].map(id => document.getElementById(id));
        this.sjekk('toleransefeltene er gyldige med standardverdiene', felt.every(f => f && f.validity.valid),
          felt.filter(f => f && !f.validity.valid).map(f => f.id + '=' + f.value).join(', '));
        let pkt = 0, ut = 0, tips = '';
        Kart.lag.ror.eachLayer(l => {
          const c = (l.options && l.options.className) || '';
          if (!c.startsWith('avvikpunkt')) return;
          pkt++;
          if (c.includes('utenfor')) { ut++; tips = String(l.getTooltip().getContent()); }
        });
        this.sjekk('kartet har punktene – de to utenfor sier det med ord', pkt === 4 && ut === 2 && /utenfor i/.test(tips), `${pkt} / ${ut}: ${tips}`);
        RorUI.velgLinje('r1');
        const d = Rorprofil.dataFor(App, App.resultat, App.resultat.linjer.find(l => l.id === 'r1'));
        this.sjekk('profilen får punktene, langs røret', !!d.avvik && d.avvik.length === 4
          && d.avvik.every((x, i) => !i || x.s >= d.avvik[i - 1].s));
        Rorprofil.tegn();
        const sk = Rorprofil._skala;
        if (sk) { Rorprofil.peker = sk.X(p('m3').s); Rorprofil.tegn(); }
        const lesning = document.getElementById('rorEtikett').textContent;
        Rorprofil.peker = null;
        this.sjekk('avlesningen ved punktet sier avviket', /innmålt m3: plan 0,00 m, høyde \+0,06 m, utenfor/.test(lesning), lesning);
        const tekster = App.resultat.merknader.map(m => m.tekst);
        this.sjekk('merknadene har avviket og strekket som ikke er innmålt',
          tekster.some(t => /SP 160PE: 2 av 4 innmålte punkt utenfor toleransen/.test(t)) && tekster.some(t => /ikke innmålt på 30–81 m/.test(t)),
          tekster.join(' | '));
        // toleransene: 7 cm i høyde gjør punktet som er 6 cm for høyt, til innenfor
        const selv = document.getElementById('planAvvikSelvfall');
        selv.value = '0.07';
        selv.dispatchEvent(new Event('change'));
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('toleransen i høyde 0,07: punktet 6 cm for høyt er innenfor', App.P.mal.plan.avvik.selvfall === 0.07
          && App.resultat.avvik.punkter.find(x => x.punkt === 'm3').ok);
        const plan = document.getElementById('planAvvikPlan');
        plan.value = '0.001';
        plan.dispatchEvent(new Event('change'));
        this.sjekk('et ugyldig tall settes tilbake', App.P.mal.plan.avvik.plan === 0.1 && Number(plan.value) === 0.1, plan.value);
        await App.angre();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('angre setter toleransen tilbake', App.P.mal.plan.avvik.selvfall === 0.03
          && !App.resultat.avvik.punkter.find(x => x.punkt === 'm3').ok);
        // et innmålt punkt som er slått av, er ikke med – rettingen gjelder, som i kartet
        const inn = () => App.P.anlegg.find(a => a.navn === 'Innmålt');
        inn().ror.retting.av.push('m4');
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('et punkt som er slått av i det innmålte, er ikke med', App.resultat.avvik.punkter.length === 3
          && !App.resultat.avvik.punkter.some(x => x.punkt === 'm4'));
        // rapporten og PDF-en
        Rapport.apneRapport();
        this.sjekk('rapporten har avviket, med toleransene og de største', !!html && /<h2>Avvik mot innmålt<\/h2>/.test(html)
          && /Toleranse ±0,10 m i plan/.test(html) && /De største avvikene/.test(html) && /<b>utenfor<\/b>/.test(html));
        const bytes = await Pdfrapport.lag(false);
        const strommer = bytes ? await PdfImport.lesStrommer(bytes) : [];
        const innhold = strommer.map(s => (typeof s === 'string' ? s : new TextDecoder('latin1').decode(s))).join('\n');
        this.sjekk('PDF-en har avviket', /AVVIK MOT INNM\\305LT/.test(innhold) && /UTENFOR/.test(innhold));
        this.sjekk('planen og de innmålte høydene er urørt', JSON.stringify(App.P.ror.plan) === planFoer
          && JSON.stringify(inn().ror.punkter) === innFoer);
        // lagret med prosjektet: på er på, og et ugyldig tall i fila blir standarden
        const fil = JSON.parse(JSON.stringify(App.P));
        const planIFila = fil.anlegg.find(a => a.ror && a.ror.plan);
        planIFila.mal.plan.avvik.sok = 'tull';
        const apnet = App.klargjorProsjekt(Object.assign(App.nyttProsjekt(), fil));
        const avIFila = apnet.anlegg.find(a => a.ror && a.ror.plan).mal.plan.avvik;
        this.sjekk('knappen og toleransene står seg i fila', avIFila.vis === true && avIFila.selvfall === 0.03 && avIFila.sok === 1.0);
        // av igjen: ingen avvik, ingen punkt i kartet, ingen merknader om det
        knapp().click();
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        let igjen = 0;
        Kart.lag.ror.eachLayer(l => { if (((l.options && l.options.className) || '').startsWith('avvikpunkt')) igjen++; });
        this.sjekk('knappen av: ingenting av avviket står igjen', App.resultat.avvik === null && igjen === 0
          && !App.resultat.merknader.some(m => m.type === 'avvik') && !document.querySelector('table.avvikliste'));
      });
    } finally {
      Rapport.visRapport = gammel;
      await this._rorTilbake(foer);
    }
  },

  /**
   * Lerretet i PDF-avlesningen holder størrelsen. Uten CSS-størrelse vokste
   * det 1,25 × for hver musebevegelse ved skalering 1,25, og med et brøktall
   * i sammenligningen ble visningen tilpasset på nytt hver gang.
   */
  async pdfLerret() {
    const d = document.getElementById('pdfdialog');
    const dpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const ekte = PdfUI.tilpassVisning, foer = PdfUI.gjeldende;
    let tilpasset = 0;
    try {
      Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true });
      d.classList.remove('skjult');
      PdfUI.gjeldende = { baner: [[{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 200, y: 20 }]], minX: 0, maksX: 200, minY: 0, maksY: 50 };
      PdfUI.kandidater = PdfImport.kandidater(PdfUI.gjeldende.baner);
      PdfUI.ref = [];
      PdfUI.tilpassVisning = function () { tilpasset++; return ekte.apply(this, arguments); };
      const l = document.getElementById('pdflerret'), maal = [];
      for (let i = 0; i < 5; i++) { PdfUI.tegn(); maal.push(l.width + '×' + l.height); }
      this.sjekk('lerretet holder størrelsen ved skalering 1,25', new Set(maal).size === 1 && l.clientWidth > 300, maal.join(', '));
      this.sjekk('og visningen tilpasses ikke på nytt for hver tegning', tilpasset <= 1, String(tilpasset));
    } finally {
      PdfUI.tilpassVisning = ekte;
      PdfUI.gjeldende = foer;
      d.classList.add('skjult');
      if (dpr) Object.defineProperty(window, 'devicePixelRatio', dpr); else delete window.devicePixelRatio;
    }
  },

  /**
   * En veg med flatt terreng og en rett linje mot øst, uten nett: `f(ll)` får
   * en funksjon fra meter øst/nord til et knekkpunkt. Terrenget og prosjektet
   * legges tilbake etterpå.
   */
  async _medVeg(f) {
    const foer = JSON.stringify(App.P);
    const ekteZ = Terreng.prototype.z, ekteLast = Terreng.prototype.lastKorridor;
    try {
      Terreng.prototype.z = () => 100;
      Terreng.prototype.lastKorridor = async function () {};
      App._terrengnokkel = '';
      App.P = App.nyttProsjekt();
      delete App.P.ubestemt;
      const o = Geo.tilUtm(58.2958, 7.2098, 32);
      const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return { lat: g.lat, lon: g.lon, r: 0 }; };
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
      await f(ll);
    } finally {
      Terreng.prototype.z = ekteZ; Terreng.prototype.lastKorridor = ekteLast;
      App._terrengnokkel = '';
      await this._rorTilbake(foer);
    }
  },

  /**
   * Høydene brukeren har, endres ikke av en omregning. Her sto
   * `justerProfilTilLengde`: kortet man linja, ble knekkpunktene bak slutten
   * slettet – også de låste – og et nytt endepunkt lagt inn i prosjektet.
   */
  async vegProfilLengde() {
    await this._medVeg(async ll => {
      App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
      App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 190, z: 103, k: 0, laast: true }];
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      const vip = () => JSON.stringify(App.P.vip.map(v => [v.s, v.z, !!v.laast]));
      const foer = vip();
      this.sjekk('en omregning lar profilen være', App.P.vip.length === 3 && !!App.resultat, vip());
      // linja kortes: det låste punktet ved 190 står nå bak slutten
      App.P.ip.pop();
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      this.sjekk('kortere linje: det låste punktet bak slutten står i profilen', vip() === foer, vip());
      const L = App.linje.lengde;
      /* Det første punktet bak slutten er med i beregningen, så vegen som er
         igjen er den samme – se vipTilLengde. */
      const sisteBrukt = App.vprofil.vip[App.vprofil.vip.length - 1];
      this.sjekk('beregningen går til det første punktet bak slutten', Math.abs(sisteBrukt.s - 190) < 1e-9
        && sisteBrukt.z === 103, String(L));
      const rader = document.querySelectorAll('#hoydeTabell tbody tr');
      this.sjekk('høydetabellen sier at det står bak slutten', rader.length === 3 && rader[2].classList.contains('bakslutt')
        && !rader[1].classList.contains('bakslutt') && /stigningen inn mot slutten/.test(rader[2].title));
      // med steg 0,01 rundet et piltrykk høyden til centimeter – og låste punktet
      this.sjekk('høydefeltet har steg 0,001', rader[0].querySelector('input[aria-label="Høyde"]').step === '0.001');
      /* Et endepunkt lagt inn med profilnummeret rundet til centimeter havnet
         annenhver gang bak slutten, og ble merket «brukes ikke». */
      App.P.vip.push({ s: L + 0.004, z: 102.5, k: 0, laast: true });
      App.P.vip.sort((a, b) => a.s - b.s);
      App.visHoydetabell();
      const rader2 = document.querySelectorAll('#hoydeTabell tbody tr');
      this.sjekk('et punkt under en halv centimeter bak slutten er på slutten', rader2.length === 4
        && !rader2[2].classList.contains('bakslutt') && rader2[3].classList.contains('bakslutt'));
      App.P.vip.splice(2, 1);
      // lenger igjen: punktet er med, og prosjektet har ikke fått et nytt endepunkt
      App.P.ip.push(ll(250, 0));
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      this.sjekk('lengre linje igjen: punktet er med, og ingen endepunkt er lagt til', vip() === foer
        && App.vprofil.vip.some(v => Math.abs(v.s - 190) < 1e-6 && Math.abs(v.z - 103) < 1e-9), vip());
      // ett punkt: forslaget legger seg rundt det, med høyden og uten lås
      App.P.vip = [{ s: 60, z: 104, k: 1 }];
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      const ett = App.P.vip.find(v => Math.abs(v.s - 60) < 1e-6);
      this.sjekk('ett punkt: forslaget beholder det, med sin høyde og uten lås', App.P.vip.length >= 2 && !!ett
        && ett.z === 104 && !ett.laast, vip());
      App.P.vip = [];
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      this.sjekk('en tom profil får et forslag – det er ingen høyder å miste', App.P.vip.length >= 2);
      // ett låst punkt bak slutten: forslaget dekker linja, og punktet blir stående
      App.P.vip = [{ s: 240, z: 104, k: 0, laast: true }];
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      this.sjekk('ett låst punkt bak slutten: det står, ved siden av forslaget', App.P.vip.length >= 3
        && App.P.vip.some(v => v.s === 240 && v.z === 104 && v.laast), vip());
      /* Uten terreng ble forslaget en tom liste, den ble lagt inn, og punktet
         var borte – også et låst. */
      const flatt = Terreng.prototype.z;
      Terreng.prototype.z = () => NaN;
      try {
        App._terrengnokkel = '';
        App.P.vip = [{ s: 60, z: 104, k: 0, laast: true }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        this.sjekk('uten terreng: det ene punktet står som det var', App.P.vip.length === 1
          && App.P.vip[0].z === 104 && App.P.vip[0].laast === true, vip());
      } finally {
        Terreng.prototype.z = flatt;
        App._terrengnokkel = '';
      }
    });
  },

  /**
   * Stigningskravet over et langt strekk ser kurvene på det. Det var ni punkt
   * uansett lengde – på 400 m ett hvert 50. – og en kurve med sin utflating
   * kunne ligge imellom uten å bli sett.
   */
  async vegStigningIKurve() {
    await this._medVeg(async ll => {
      const malFoer = JSON.parse(JSON.stringify(App.P.mal));
      try {
        App.velgVeiklasse('k3');
        App.P.ip = [ll(0, 0), Object.assign(ll(225, 0), { r: 15 }), ll(400, 30)];
        App.P.vip = [{ s: 0, z: 100, k: 1 }, { s: 400, z: 100, k: 1 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const kurve = App.linje.kurver[0];
        const iKurven = App.tillattStigning(kurve.sBC, kurve.sEC, 0.05);
        const helt = App.tillattStigning(0, App.linje.lengde, 0.05);
        const rett = App.tillattStigning(0, 100, 0.05);
        this.sjekk('400 m med en krapp kurve midt mellom to av de gamle punktene: kurvens krav',
          !!kurve && Math.abs(helt - iKurven) < 1e-12 && helt < rett, `${helt} / ${iKurven} / ${rett}`);
      } finally {
        App.P.mal = malFoer;
      }
    });
  },

  /**
   * Rapporten og «Rett opp» ser den samme profilen ved linjeslutt. Kortet man
   * linja, la beregningen et nytt endepunkt på slutten og klemte den siste
   * vertikalkurven inn til avstanden dit – rapporten meldte et brudd som
   * rettingen ikke så, fordi den rettet profilen slik brukeren har den, og
   * rettingen flyttet høyder bak slutten som ikke ble brukt.
   */
  async vegLinjeslutt() {
    await this._medVeg(async ll => {
      const malFoer = Object.assign({}, App.P.mal);
      try {
        App.P.mal.minVertikalHoybrekk = 200;   // K = 2: kurven i knekken under trenger 18 m
        App.P.mal.minVertikalLavbrekk = 200;
        App.P.ip = [ll(0, 0), ll(100.3, 0)];
        App.P.vip = [{ s: 0, z: 100, k: 2 }, { s: 50, z: 102, k: 2 }, { s: 100, z: 104, k: 2 },
          { s: 120, z: 103, k: 2 }, { s: 160, z: 99, k: 2 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const kurve = App.vprofil.kurver.find(c => Math.abs(App.vprofil.vip[c.vip].s - 100) < 1e-9);
        this.sjekk('den siste kurven er hel når linja slutter like bak knekken', !!kurve && Math.abs(kurve.L - 18) < 1e-6,
          kurve ? String(kurve.L) : 'ingen');
        const vk = App.resultat.merknader.filter(m => m.type === 'vertikalkurve' && Math.abs(m.s - 100) < 1);
        this.sjekk('og rapporten melder ikke et brudd der', vk.length === 0, vk.map(m => m.tekst).join(' | '));
        const bak = JSON.stringify(App.P.vip.filter(v => v.s > 110));
        await App.rettOpp();
        this.sjekk('«Rett opp» lar punktene bak slutten være', JSON.stringify(App.P.vip.filter(v => v.s > 110)) === bak,
          JSON.stringify(App.P.vip));
      } finally {
        App.P.mal = malFoer;
      }
    });
  },

  /**
   * Knappene og feltene som endrer høyder, gjør det de sier – og bare det.
   * Hver av disse gjorde noe annet før: «Fyll inn» kastet låste høyder, «Lås
   * alle» lot vertikalkurven gå forbi dem, «Massebalanse» uten terreng flyttet
   * alt åtte meter ned, å åpne samme prosjekt forkastet endringer uten
   * spørsmål, et tomt felt ga 0,05 % tverrfall eller 1 m profilavstand, og
   * veiklassen gjorde en bestilt bredde smalere.
   */
  async vegKnapper() {
    const gammelBekreft = App.bekreft;
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 200, z: 103, k: 1 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        // «Fyll inn»: to låste høyder tettere enn et halvt steg blir begge liggende
        App.P.vip.push({ s: 51, z: 110, k: 0, laast: true }, { s: 53, z: 111, k: 0, laast: true });
        App.P.vip.sort((a, b) => a.s - b.s);
        App.fyllHoyder(10);
        const laste = App.P.vip.filter(v => v.laast);
        this.sjekk('«Fyll inn»: begge de låste står der de sto', laste.length === 2
          && laste.some(v => v.s === 51 && v.z === 110) && laste.some(v => v.s === 53 && v.z === 111),
        JSON.stringify(laste.map(v => [v.s, v.z])));
        this.sjekk('og ingen av dem er med to ganger', new Set(App.P.vip.map(v => v.s)).size === App.P.vip.length);
        this.sjekk('statuslinja sier det', /2 låste ligger der de lå/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent);
        // «Lås alle»: K = 0, så veglinja går gjennom høydene – og det kan angres
        App.P.vip.forEach(v => { v.laast = false; v.k = 2; });
        document.getElementById('h_laasAlle').click();
        this.sjekk('«Lås alle» gir K = 0', App.P.vip.every(v => v.laast && v.k === 0));
        await App.angre();
        this.sjekk('og kan angres', App.P.vip.every(v => !v.laast && v.k === 2));
        // punkthøyden i senterlinja på et punkt som finnes: låst, og K = 0
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const pr = App.resultat.profiler.find(p => App.P.vip.some(v => Math.abs(v.s - p.s) < 1e-6 && v.s > 0));
        App.settTverrStasjon(pr.s);
        App.settPunkthoyde('senter', 105.5);
        const v = App.P.vip.find(x => Math.abs(x.s - pr.s) < 1e-6);
        this.sjekk('en ny høyde i senterlinja låser punktet med K = 0', v.z === 105.5 && v.laast && v.k === 0, JSON.stringify(v));
        // tomme felt beholder det som gjaldt
        const tf = document.getElementById('m_tverrfall');
        tf.value = '';
        tf.dispatchEvent(new Event('change'));
        this.sjekk('et tomt tverrfallsfelt beholder 5 %', Math.abs(App.P.mal.tverrfall - 0.05) < 1e-12 && Number(tf.value) === 5,
          `${App.P.mal.tverrfall} / ${tf.value}`);
        const pa = document.getElementById('m_profilAvstand'), paFoer = App.P.profilAvstand;
        pa.value = '';
        pa.dispatchEvent(new Event('change'));
        this.sjekk('et tomt felt for profilavstand beholder den', App.P.profilAvstand === paFoer, String(App.P.profilAvstand));
        // veiklassen: en bredde brukeren har satt, blir stående når klassen krever mindre
        const vb = document.getElementById('m_vegbredde');
        vb.value = '5.0';
        vb.dispatchEvent(new Event('change'));
        App.velgVeiklasse('k3');
        this.sjekk('en egen bredde blir stående med en smalere veiklasse', App.P.mal.vegbredde === 5 && App.P.mal.veiklasse === 'k3',
          String(App.P.mal.vegbredde));
        this.sjekk('og statuslinja sier det', /Vegbredden er 5 m som du satte/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent);
        // tilbake til en klasse som krever mer, og så mindre igjen: bredden brukeren satte, ikke den største
        vb.value = '4.2';
        vb.dispatchEvent(new Event('change'));
        App.velgVeiklasse('k2');
        const iK2 = App.P.mal.vegbredde;
        App.velgVeiklasse('k3');
        this.sjekk('4,2 m: 4,5 i K2 og 4,2 igjen i K3', iK2 === 4.5 && App.P.mal.vegbredde === 4.2,
          `${iK2} / ${App.P.mal.vegbredde}`);
        // «Massebalanse» uten terreng: ingenting flyttes, og det sies
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const foer = JSON.stringify(App.P.vip);
        Terreng.prototype.z = () => NaN;
        App.hentTerrengProfil();
        await App.balanser();
        this.sjekk('«Massebalanse» uten terreng flytter ingenting', JSON.stringify(App.P.vip) === foer);
        this.sjekk('og sier hvorfor', /Fant ikke terreng/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent);
        Terreng.prototype.z = () => 100;
        App.hentTerrengProfil();
        // å åpne prosjektet som er åpent, med endringer: det spørres, og et nei lar alt stå
        const navn = 'Massekalk prøve åpne samme';
        App.P.navn = navn;
        document.getElementById('prosjektnavn').value = navn;
        await Lager.lagre(navn, JSON.parse(JSON.stringify(App.P)));
        App._lagretSom = JSON.stringify(App.P);
        const aapnetFoer = App._aapnetSom;
        App._aapnetSom = navn;             // åpnet fra lageret under dette navnet
        const ny = App.P.vip[0].z + 1;
        App.P.vip[0].z = ny;               // en endring som ikke er lagret
        let spurt = '';
        /* Autolagringen rakk å skrive endringene mens det ble spurt – og de
           var tilbake ved neste omlasting. */
        let fyrt = false;
        App._autolagring = setTimeout(() => { fyrt = true; }, 0);
        App.bekreft = async t => { spurt = t; await new Promise(r => setTimeout(r, 30)); return false; };
        App.autolagringPause--;
        try { await App.apne(navn); } finally {
          App.autolagringPause++; await Lager.slett(navn); App._aapnetSom = aapnetFoer;
        }
        this.sjekk('å åpne samme prosjekt med endringer spør først', /Gå tilbake til det som er lagret/.test(spurt), spurt);
        this.sjekk('og et nei lar endringen stå', App.P.vip[0].z === ny, String(App.P.vip[0].z));
        this.sjekk('autolagringen venter mens det spørres', !fyrt);
      });
    } finally {
      App.bekreft = gammelBekreft;
    }
  },

  /**
   * Lagringen og angre: det som lå i reservelageret, kan åpnes; en lesefeil
   * er ikke «finnes ikke»; navnet tas fra prosjektet, ikke midt i skrivingen;
   * et slettet åpent prosjekt kommer ikke tilbake; «Eksporter alle» legger
   * ikke null i fila; løpenummeret er trimmet; × i linjetabellen sletter ett
   * punkt; og endringene i panelene kan angres.
   */
  async lagringOgAngre() {
    const gammelBekreft = App.bekreft, gammelKjor = Lager._kjør, gammelNed = Lager.lastNed;
    const navn = 'Massekalk prøve lagring';
    const reserve = 'Massekalk prøve reserve';
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(60, 0), ll(120, 10), ll(180, 0)];
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 190, z: 103, k: 1 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        // et prosjekt som bare ligger i reservelageret, lar seg hente
        localStorage.setItem(Lager.NOKKEL + reserve, JSON.stringify({ navn: reserve, endret: new Date().toISOString(),
          data: { navn: reserve, anlegg: [] } }));
        const fraReserve = await Lager.hent(reserve);
        this.sjekk('et prosjekt bare i reservelageret lar seg hente', !!fraReserve && fraReserve.navn === reserve);
        this.sjekk('og et som ikke finnes, er null – ikke et objekt', (await Lager.hent('Massekalk finnes ikke')) === null);
        localStorage.removeItem(Lager.NOKKEL + reserve);
        // en lesefeil er ikke «finnes ikke»
        Lager._kjør = async () => { throw new Error('prøvefeil'); };
        let kastet = false;
        try { await Lager.hent(navn); } catch (e) { kastet = /prøvefeil/.test(e.message); }
        this.sjekk('en lesefeil fra databasen kastes – den er ikke «finnes ikke»', kastet);
        App.P.navn = navn; document.getElementById('prosjektnavn').value = navn;
        App._aapnetSom = null; App._lagretSom = '';
        App.autolagringPause--;
        try { await App.autolagre(); } finally { App.autolagringPause++; }
        this.sjekk('autolagringen skriver ikke når lageret ikke kan leses',
          /Lagret ikke automatisk/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent);
        Lager._kjør = gammelKjor;
        // navnet er prosjektets, ikke feltets midt i skrivingen
        document.getElementById('prosjektnavn').value = navn + ' halvskr';
        App.autolagringPause--;
        try { await App.autolagre(); } finally { App.autolagringPause++; }
        this.sjekk('autolagringen bruker navnet prosjektet har, ikke det som skrives', !!(await Lager.hent(navn))
          && !(await Lager.hent(navn + ' halvskr')));
        document.getElementById('prosjektnavn').value = navn;
        // «Eksporter alle»: et prosjekt som ikke lot seg hente, er ikke null i fila – det står i svaret
        let fil = null;
        Lager.lastNed = (n, innhold) => { fil = innhold; };
        const ekteHent = Lager.hent.bind(Lager);
        Lager.hent = async n => { if (n === navn) throw new Error('prøvefeil'); return ekteHent(n); };
        let svar;
        try { svar = await Lager.eksporterAlle(); } finally { Lager.hent = ekteHent; Lager.lastNed = gammelNed; }
        this.sjekk('«Eksporter alle» legger ikke null i fila, og sier hvilket som mangler', !!fil
          // fila kommer som biter (se Lager.eksporterAlle)
          && !JSON.parse(Array.isArray(fil) ? fil.join('') : fil).prosjekter.includes(null) && svar.mangler.includes(navn),
        JSON.stringify(svar && svar.mangler));
        // lot ingen seg hente, lages det ingen fil
        fil = null;
        Lager.lastNed = (n, innhold) => { fil = innhold; };
        Lager.hent = async () => { throw new Error('prøvefeil'); };
        try { svar = await Lager.eksporterAlle(); } finally { Lager.hent = ekteHent; Lager.lastNed = gammelNed; }
        this.sjekk('«Eksporter alle» uten ett eneste prosjekt å hente, laster ikke ned en tom fil',
          fil === null && svar.antall === 0 && svar.mangler.length > 0);
        // ett prosjekt som ikke lar seg lagre, stopper ikke resten av importen
        const ekteLagre = Lager.lagre.bind(Lager);
        Lager.lagre = async (n, d) => { if (/dårlig/.test(n)) throw new Error('prøvefeil'); return ekteLagre(n, d); };
        let delvis;
        try {
          delvis = await Lager.importer(new File([JSON.stringify({ prosjekter: [
            { navn: 'Massekalk prøve dårlig', anlegg: [{ type: 'veg', ip: [] }] },
            { navn: 'Massekalk prøve god', anlegg: [{ type: 'veg', ip: [] }] }] })], 'to.json'));
        } finally { Lager.lagre = ekteLagre; }
        this.sjekk('importen fortsetter etter et prosjekt som feilet, og sier hvilket',
          delvis.length === 1 && delvis[0] === 'Massekalk prøve god' && delvis.feil.length === 1 && /dårlig/.test(delvis.feil[0]),
          JSON.stringify({ lagt: delvis, feil: delvis.feil }));
        await Lager.slett('Massekalk prøve god');
        // løpenummeret bygges på det trimmede navnet
        const lagt = await Lager.importer(new File([JSON.stringify({ navn: '  ' + navn + '  ', anlegg: [{ type: 'veg', ip: [] }] })],
          'prove.json'));
        this.sjekk('løpenummeret er bygd på det trimmede navnet', lagt[0] === navn + ' (2)', JSON.stringify(lagt));
        await Lager.slett(lagt[0]);
        // det åpne prosjektet slettes: det kommer ikke tilbake med autolagringen
        App._aapnetSom = navn; App._lagretSom = JSON.stringify(App.P);
        App.bekreft = async () => true;
        await App.apneDialog();
        document.querySelector(`#dialoginnhold [data-slett="${navn}"]`).click();
        for (let i = 0; i < 50 && App.P.navn === navn; i++) await this.vent(20);
        document.getElementById('dialog').classList.add('skjult');
        App.P.ip[1].r = (App.P.ip[1].r || 0) + 5;
        App.autolagringPause--;
        try { await App.autolagre(); } finally { App.autolagringPause++; }
        this.sjekk('et slettet åpent prosjekt kommer ikke tilbake ved neste autolagring', !(await Lager.hent(navn))
          && App.P.navn === 'Nytt prosjekt' && App._aapnetSom === null, App.P.navn);
        App.bekreft = gammelBekreft;
        // × i linjetabellen: to klikk på samme rad før tabellen tegnes om, sletter ett knekkpunkt
        App.visLinjetabell();
        const antall = App.P.ip.length;
        const knapp = document.querySelectorAll('#ipTabell tbody tr')[1].querySelector('button');
        knapp.click(); knapp.click();
        this.sjekk('× to ganger på samme rad sletter ett knekkpunkt', App.P.ip.length === antall - 1, String(App.P.ip.length));
        await App.angre();
        this.sjekk('og det kan angres', App.P.ip.length === antall);
        /* Etter et angre får neste endring sin egen post. Her ble merket
           sammenlignet med tilstanden man angret TIL, og hoppet over – neste
           angre gikk to steg tilbake. */
        const poster0 = App.historikk.bakover.length;
        App.merk('prøve etter angre');
        this.sjekk('etter et angre får neste endring sin egen angrepost', App.historikk.bakover.length === poster0 + 1);
        App.historikk.bakover.pop();
        // angre for malfeltene, høydetabellen og fjellstrekningene
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const vb = document.getElementById('m_slitelagTykkelse'), foerSlitelag = App.P.mal.slitelagTykkelse;
        vb.value = String(foerSlitelag + 0.05); vb.dispatchEvent(new Event('change'));
        await App.angre();
        this.sjekk('et malfelt kan angres', Math.abs(App.P.mal.slitelagTykkelse - foerSlitelag) < 1e-12);
        App.visHoydetabell();
        const z0 = App.P.vip[1].z;
        const hz = document.querySelectorAll('#hoydeTabell tbody tr')[1].querySelectorAll('input[type=number]')[1];
        hz.value = String(z0 + 1); hz.dispatchEvent(new Event('change'));
        this.sjekk('en høyde fra tabellen er lagt inn', App.P.vip[1].z === z0 + 1);
        await App.angre();
        this.sjekk('og kan angres', App.P.vip[1].z === z0 && !App.P.vip[1].laast);
        const nStrekk = App.P.fjell.strekninger.length;
        document.getElementById('knappNyStrekning').click();
        await App.angre();
        this.sjekk('en ny fjellstrekning kan angres', App.P.fjell.strekninger.length === nStrekk);
        // en knapp uten noe å gjøre legger ingen angrepost
        const poster = App.historikk.bakover.length;
        const vip = App.P.vip;
        App.P.vip = [vip[0]];
        await App.rettOpp();
        this.sjekk('«Rett opp» uten profil legger ingen angrepost', App.historikk.bakover.length === poster);
        App.P.vip = vip;
      });
    } finally {
      App.bekreft = gammelBekreft; Lager._kjør = gammelKjor; Lager.lastNed = gammelNed;
      try { await Lager.slett(navn); } catch (e) { /* var ikke der */ }
      localStorage.removeItem(Lager.NOKKEL + reserve);
    }
  },

  /**
   * Angrelista: hver handling sin post, med riktig navn – og ingen tomme. Her
   * la et klikk uten å dra i lengdeprofilen en post som ikke angret noe og
   * tømte «Gjør om»; et ugyldig tall i høydetabellen gjorde det samme; og et
   * angre etter at det åpne prosjektet var slettet, tok det gamle navnet
   * tilbake, så autolagringen skrev det slettede prosjektet inn igjen.
   */
  async angreposter() {
    const gammelBekreft = App.bekreft;
    // tom angreliste å telle i – se vegRettelser; den gamle legges tilbake etterpå
    const lagretB = App.historikk.bakover.splice(0), lagretF = App.historikk.framover.splice(0);
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 104, k: 1 }, { s: 200, z: 103, k: 1 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const B = App.historikk.bakover, F = App.historikk.framover;
        const sist = () => (B.length ? B[B.length - 1].hva : '');

        // et malfelt: én post med navn, og angre flytter den til «gjør om»
        const n0 = B.length;
        const felt = document.getElementById('m_slitelagTykkelse');
        felt.value = String(App.P.mal.slitelagTykkelse + 0.05); felt.dispatchEvent(new Event('change'));
        this.sjekk('et malfelt gir én post, med navn', B.length === n0 + 1 && sist() === 'endret malen', sist());
        await App.angre();
        this.sjekk('angre tar den posten og legger den i «gjør om»', B.length === n0 && F.length && F[F.length - 1].hva === 'endret malen');

        // et klikk uten å dra legger ingen post – og «gjør om» står
        const l = document.getElementById('lengdeprofil');
        const p = Lengdeprofil.tilSkjerm(100, App.P.vip[1].z);
        const r = l.getBoundingClientRect();
        const ved = { clientX: r.left + p.x, clientY: r.top + p.y, bubbles: true };
        const nKlikk = B.length, fKlikk = F.length;
        l.dispatchEvent(new MouseEvent('mousedown', ved));
        window.dispatchEvent(new MouseEvent('mouseup', ved));
        this.sjekk('et klikk på en høyde uten å dra legger ingen angrepost', B.length === nKlikk && F.length === fKlikk,
          `${B.length - nKlikk} nye, gjør om ${F.length}/${fKlikk}`);
        // et dobbeltklikk på en låst høyde fjerner den ikke
        App.P.vip[1].laast = true; App.P.vip[1].k = 0;
        l.dispatchEvent(new MouseEvent('dblclick', ved));
        this.sjekk('et dobbeltklikk fjerner ikke en låst høyde', App.P.vip.length === 3 && App.P.vip[1].laast === true);
        App.P.vip[1].laast = false; App.P.vip[1].k = 1;

        // et ugyldig tall i høydetabellen endrer ingenting og legger ingen post
        App.visHoydetabell();
        const nTab = B.length;
        const hz = document.querySelectorAll('#hoydeTabell tbody tr')[1].querySelectorAll('input[type=number]')[1];
        hz.value = ''; hz.dispatchEvent(new Event('change'));
        this.sjekk('et tomt høydefelt legger ingen angrepost', B.length === nTab && App.P.vip[1].z === 104);

        // «Tøm tabellen», innliming og veiklasse er hver sin post, med navn
        App.bekreft = async () => true;
        document.getElementById('h_tomTabell').click();
        for (let i = 0; i < 50 && sist() !== 'tømte høydetabellen'; i++) await this.vent(20);
        this.sjekk('«Tøm tabellen» kan angres', sist() === 'tømte høydetabellen', sist());
        await App.angre();
        this.sjekk('  og angret står høydene der igjen', App.P.vip.length === 3 && App.P.vip[1].z === 104);
        const L = App.linje.lengde;
        document.getElementById('h_lim').value = `0 100\n100 105\n${(L + 40).toFixed(0)} 106`;
        App.limInnHoyder();
        this.sjekk('innliming kan angres – og en høyde bak slutten blir med, som «bak»', sist() === 'limte inn høyder'
          && App.P.vip.length === 3 && App.P.vip[2].s > L, JSON.stringify(App.P.vip.map(v => v.s)));
        await App.angre();
        App.velgVeiklasse('k3');
        this.sjekk('veiklassen er en post', sist() === 'veiklasse', sist());
        await App.angre();

        /* Et merke som slippes, tar ingenting med seg: ikke «Gjør om», og ikke
           den eldste posten når lista er full. */
        App.P.ip[1].r = 40;
        App.merk('prøve før angre');
        App.P.ip[1].r = 50;
        await App.angre();
        const fFoer = F.length;
        App.merk('ingenting');
        App.slippMerke();
        this.sjekk('et merke som slippes, lar «Gjør om» stå', F.length === fFoer && fFoer > 0, `${fFoer} → ${F.length}`);
        await App.gjorOm();
        this.sjekk('  og «Gjør om» virker etterpå', App.P.ip[1].r === 50, String(App.P.ip[1].r));
        const lagret = B.splice(0);
        try {
          for (let i = 0; i < App.historikk.grense; i++) B.push({ tekst: '{"prøve":' + i + '}', hva: 'post ' + i });
          App.merk('ingenting');
          App.slippMerke();
          this.sjekk('med full liste tar et merke som slippes, ikke med seg den eldste posten',
            B.length === App.historikk.grense && B[0].hva === 'post 0', `${B.length}, ${B[0] && B[0].hva}`);
        } finally {
          B.splice(0, B.length, ...lagret);
        }

        /* det åpne prosjektet slettes, så angres noe: navnet kommer ikke tilbake.
           Prosjektet må hete noe annet enn «Nytt prosjekt» FØR merket – her het
           det det alt, og prøven kunne ikke feile. */
        const navn = App.P.navn;
        App.P.navn = 'Prøveveg';
        App.merk('prøve før sletting');
        App.P.ip[1].r = 30;
        App.P.navn = 'Nytt prosjekt';           // det slettingen gjør med det åpne prosjektet
        await App.angre();
        this.sjekk('et angre etter sletting tar ikke det gamle navnet tilbake', App.P.navn === 'Nytt prosjekt', App.P.navn);
        App.P.navn = navn;
      });
    } finally {
      App.bekreft = gammelBekreft;
      App.historikk.bakover.splice(0, App.historikk.bakover.length, ...lagretB);
      App.historikk.framover.splice(0, App.historikk.framover.length, ...lagretF);
      App.visAngreknapper();
    }
  },

  /**
   * Reglene og knappene fra pulje 5 som bare kan prøves i appen: unntaket for
   * korte rettstrekk i rettingens krav, «Lås ingen», angre for «Foreslå
   * profil», og at «Unngå sprengning» lar høydene bak linjeslutt være.
   */
  async vegRegler() {
    const gammelBekreft = App.bekreft;
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(300, 0)];
        App.P.vip = [{ s: 0, z: 100, k: 1 }, { s: 150, z: 100, k: 1 }, { s: 300, z: 100, k: 1 }];
        App.velgVeiklasse('k3');
        App.P.mal.lassretning = 1;
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const L = App.linje.lengde;
        // unntaket for korte rettstrekk – også når strekket går forbi slutten
        const t = (a, b, g, f, e) => App.tillattStigning(a, b, g, f, e);
        this.sjekk('40 m på rettstrekk: 12 % i lassretningen', Math.abs(t(100, 140, 0.115, 0, 0) - 0.12) < 1e-9, String(t(100, 140, 0.115, 0, 0)));
        this.sjekk('80 m: 10 %', Math.abs(t(100, 180, 0.115, 0, 0) - 0.10) < 1e-9);
        this.sjekk('naboen like bratt: 10 %', Math.abs(t(100, 140, 0.115, 0.115, 0) - 0.10) < 1e-9);
        this.sjekk('et strekk forbi linjeslutt måles fram til slutten', Math.abs(t(L - 30, L + 50, 0.115, 0, 0) - 0.12) < 1e-9,
          String(t(L - 30, L + 50, 0.115, 0, 0)));
        // «Lås alle» og «Lås ingen»: K kommer tilbake fra feltet
        document.getElementById('kVerdi').value = '3';
        document.getElementById('h_laasAlle').click();
        this.sjekk('«Lås alle» setter K = 0', App.P.vip.every(v => v.laast && v.k === 0));
        document.getElementById('h_laasIngen').click();
        this.sjekk('«Lås ingen» gir K fra feltet tilbake', App.P.vip.every(v => !v.laast && v.k === 3), JSON.stringify(App.P.vip.map(v => v.k)));
        // «Foreslå profil» kan angres
        const foer = JSON.stringify(App.P.vip);
        document.getElementById('knappForeslaProfil').click();
        const B = App.historikk.bakover;
        this.sjekk('«Foreslå profil» er en angrepost', B.length && B[B.length - 1].hva === 'foreslo profil');
        await App.angre();
        this.sjekk('  og angret står høydene som før', JSON.stringify(App.P.vip) === foer);
        // «Unngå sprengning» flytter ikke et punkt bak linjeslutt
        App.P.vip.push({ s: L + 60, z: 99, k: 1 });
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        App.bekreft = async () => true;
        await App.rettOpp('sprengning');
        const bak = App.P.vip.find(v => v.s > L + 1);
        this.sjekk('«Unngå sprengning» lar høyden bak linjeslutt være', !!bak && bak.z === 99, JSON.stringify(bak));
      });
    } finally {
      App.bekreft = gammelBekreft;
    }
  },

  /**
   * Rettelsene i vegdelen som bare kan prøves i appen – hver med en prøve som
   * feiler om rettelsen tas bort. Gjennomgangen tok dem bort én og én og
   * kjørte vegprøvene: atten gikk gjennom uten at noe merket det.
   */
  async vegRettelser() {
    const gammelBekreft = App.bekreft;
    /* Angrelista tømmes først og legges tilbake etterpå. I hele runden er den
       full (60) når prøven kommer hit, og da vokser den ikke – «én ny post»
       kan ikke telles, og en post for mye skyver bare ut den eldste. */
    const B = App.historikk.bakover, F = App.historikk.framover;
    const lagretB = B.splice(0), lagretF = F.splice(0);
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 200, z: 101, k: 1 }];
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        const lengde = App.linje.lengde;
        const omregn = async () => { clearTimeout(App._tidsavbrudd); await App.oppdater(); };

        // angre hopper over en post som er lik det som står, og tar den før
        App.merk('ekte');
        App.P.vip[1].z = 103;
        B.push({ tekst: App._bilde(), hva: 'tom' });
        await App.angre();
        this.sjekk('angre hopper over en post som er lik det som står', App.P.vip[1].z === 102, String(App.P.vip[1].z));
        // et navnebytte alene er ingen endring for angrelista
        App.merk('før navnebytte');
        const nNavn = B.length;
        App.P.navn = 'Prøveveg omdøpt';
        App.merk('etter navnebytte');
        this.sjekk('et navnebytte alene gir ingen ny angrepost', B.length === nNavn, `${nNavn} → ${B.length}`);
        App.P.navn = 'Nytt prosjekt';

        // Hev/Senk: er bare et punkt bak slutten ulåst, er det ingen veg å flytte
        App.P.vip = [{ s: 0, z: 101, k: 1, laast: true }, { s: 100, z: 102, k: 1, laast: true },
          { s: lengde, z: 101, k: 1, laast: true }, { s: lengde + 30, z: 99, k: 1 }];
        const nHev = B.length;
        App.flyttProfil(0.5);
        this.sjekk('Hev/Senk med alt på linja låst flytter ikke punktet bak slutten', App.P.vip[3].z === 99 && B.length === nHev,
          `${App.P.vip[3].z}, ${nHev} → ${B.length}`);
        // to punkt bak slutten på samme profilnummer: det siste gjelder, som i beregningen
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: lengde + 30, z: 98, k: 1 }, { s: lengde + 30, z: 99, k: 1 }];
        const arbeid = App.vipIArbeid();
        this.sjekk('«Rett opp» bruker det siste av to punkt bak slutten', arbeid.length === 3 && arbeid[2].z === 99 && arbeid[2].laast === true,
          JSON.stringify(arbeid.map(v => [v.s, v.z, !!v.laast])));
        // profilene ved slutten hører til det siste punktet PÅ linja – ikke den låste kopien bak
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: lengde + 10, z: 103, k: 1 }];
        const fyllFoer = App.P.mal.maksFyllingshoyde;
        App.P.mal.maksFyllingshoyde = 1;
        const grenser = App.grenserFraSnitt({ profiler: [{ s: lengde - 2, maksFylling: 3, maksSkjaering: 0 }] }, App.vipIArbeid());
        App.P.mal.maksFyllingshoyde = fyllFoer;
        this.sjekk('profilene ved slutten gir taket til det siste punktet på linja', !!grenser && Math.abs(grenser.takVed(100) - 100) < 1e-9,
          grenser ? String(grenser.takVed(100)) : 'ingen grenser');

        // «Rett opp» med alt låst og ingen brudd: ingen angrepost
        App.P.vip = [{ s: 0, z: 100, k: 1, laast: true }, { s: 100, z: 100, k: 1, laast: true }, { s: 200, z: 100, k: 1, laast: true }];
        await omregn();
        const nRett = B.length;
        await App.rettOpp();
        this.sjekk('«Rett opp» med alt låst og ingen brudd legger ingen angrepost', B.length === nRett, `${nRett} → ${B.length}`);
        // «Rett opp» sier til rettingen at et mellomrom kortere enn profilavstanden ikke skiller to bratte strekk
        App.P.vip = [{ s: 0, z: 100, k: 1 }, { s: 100, z: 115, k: 1 }, { s: 200, z: 100, k: 1 }];
        await omregn();
        const ekteRett = window.rettProfil;
        let nabo = null;
        window.rettProfil = (vip, o) => { if (nabo == null) nabo = o.naboGjennom; return ekteRett(vip, o); };
        App.bekreft = async () => true;
        try { await App.rettOpp(); } finally { window.rettProfil = ekteRett; }
        this.sjekk('«Rett opp» gir rettingen profilavstanden som naboGjennom', nabo === (App.P.profilAvstand || 5), String(nabo));
        // «Optimaliser» regner utgangspunktet før den teller bruddene
        App.P.vip = [{ s: 0, z: 100, k: 1 }, { s: 100, z: 115, k: 1 }, { s: 200, z: 100, k: 1 }];
        await omregn();
        const ekteBeregn = App.beregn, ekteTell = App.tellBrudd;
        let regnet = false, foerTelling = null;
        App.beregn = function (...a) { regnet = true; return ekteBeregn.apply(this, a); };
        App.tellBrudd = function (...a) { if (foerTelling == null) foerTelling = regnet; return ekteTell.apply(this, a); };
        try { await App.optimaliser(); } finally { App.beregn = ekteBeregn; App.tellBrudd = ekteTell; }
        this.sjekk('«Optimaliser» regner utgangspunktet før den teller bruddene', foerTelling === true, String(foerTelling));

        // «Punkthøyder tilbake til malen» der ingenting er satt: ingen angrepost
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 200, z: 101, k: 1 }];
        App.P.tverrfall = [];
        await omregn();
        App.tverrStasjon = 50;
        const nPunkt = B.length;
        App.nullstillPunkthoyder();
        this.sjekk('punkthøydene tilbake der ingenting er satt, legger ingen angrepost', B.length === nPunkt, `${nPunkt} → ${B.length}`);
        // høydetabellen: et tomt profilnummer endrer ingenting
        App.visHoydetabell();
        const nTab = B.length;
        const fS = document.querySelectorAll('#hoydeTabell tbody tr')[1].querySelectorAll('input[type=number]')[0];
        fS.value = ''; fS.dispatchEvent(new Event('change'));
        this.sjekk('et tomt profilnummer i høydetabellen endrer ingenting', App.P.vip.every(v => Number.isFinite(v.s)) && B.length === nTab,
          JSON.stringify(App.P.vip.map(v => v.s)));
        // linjetabellen: et tomt radiusfelt er ikke radius 0
        App.P.ip[1].r = 30;
        App.byggLinje();
        App.visLinjetabell();
        const nRad = B.length;
        const fr = document.querySelectorAll('#ipTabell tbody tr')[1].querySelector('input');
        fr.value = ''; fr.dispatchEvent(new Event('change'));
        this.sjekk('et tomt radiusfelt lar radien stå', App.P.ip[1].r === 30 && B.length === nRad, String(App.P.ip[1].r));
        App.P.ip[1].r = 0;
        await omregn();
        // prosjektsummen har slitelaget som må kjøpes
        const ps = App.prosjektsum();
        const slitelag = App.resultat.balanse.slitelagKjopes;
        this.sjekk('prosjektsummen har slitelaget som må kjøpes', slitelag > 0 && Math.abs(ps.slitelagKjopes - slitelag) < 1e-6,
          `${ps.slitelagKjopes} / ${slitelag}`);

        // å dra en høyde i lengdeprofilen er én angrepost
        const lp = document.getElementById('lengdeprofil');
        const rl = lp.getBoundingClientRect();
        const pv = Lengdeprofil.tilSkjerm(100, App.P.vip[1].z);
        const nDra = B.length;
        const mus = (type, dy, mal) => mal.dispatchEvent(new MouseEvent(type, { clientX: rl.left + pv.x, clientY: rl.top + pv.y + dy, bubbles: true }));
        mus('mousedown', 0, lp);
        mus('mousemove', -15, window);
        mus('mousemove', -25, window);
        mus('mouseup', -25, window);
        this.sjekk('å dra en høyde i lengdeprofilen er én angrepost', B.length === nDra + 1 && B[B.length - 1].hva === 'dro en høyde i lengdeprofilen',
          `${nDra} → ${B.length} ${B.length ? B[B.length - 1].hva : ''}`);
        await omregn();

        // et nytt knekkpunkt tar ikke radien fra naboen
        App.P.ip = [ll(0, 0), ll(100, 0), ll(100, 100)];
        App.P.ip[1].r = 30;
        App.P.standardRadius = 40;
        App.byggLinje();
        const nytt = ll(70, 5);
        Kart.settInnPunkt(L.latLng(nytt.lat, nytt.lon), 40);
        App.byggLinje();
        const rNabo = App.linje.oppnaddeRadier(App.P.ip.length)[2];
        this.sjekk('et nytt knekkpunkt tar ikke mer enn en fjerdedel av naboens radius', App.P.ip.length === 4 && rNabo >= 22.5,
          `${App.P.ip.length} punkt, naboen R = ${rNabo}`);
        App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
        await omregn();

        // tverrsnittet: et hull i terrenget males bort, og avlesningen bak terrenglista sier at data mangler
        const res = App.resultat;
        let pr = res.profiler[Math.floor(res.profiler.length / 2)];
        if (!pr.geometri && res.geometriFor) pr = res.geometriFor(pr.s);
        const kopi = Object.assign({}, pr, { geometri: Object.assign({}, pr.geometri) });
        kopi.geometri.terreng = pr.geometri.terreng.filter(([t]) => !(t > -1 && t < 1.5) && t <= pr.fotHoyre - 1);
        const c = Tverrprofil.ctx;
        const firkanter = [], tekster = [];
        c.fillRect = function (x, y, w, h) { firkanter.push({ stil: this.fillStyle, x, w, h }); return CanvasRenderingContext2D.prototype.fillRect.call(this, x, y, w, h); };
        c.fillText = function (t, x, y, ...r) { tekster.push(String(t)); return CanvasRenderingContext2D.prototype.fillText.call(this, t, x, y, ...r); };
        const forrigeProfil = Tverrprofil.profil;
        try {
          Tverrprofil.peker = null;
          Tverrprofil.profil = kopi;
          Tverrprofil.tegn();
          const k = Tverrprofil._kart;
          const flate = (() => { const cc = document.createElement('canvas').getContext('2d'); cc.fillStyle = Farger.flate; return cc.fillStyle; })();
          // akkurat over hullet, i hele tegningens høyde – tallene på aksene har også flatefarge under seg
          const [hull] = Tverrprofil._hullene(kopi.geometri.terreng);
          this.sjekk('et hull i terrenget males bort i tverrsnittet', !!k && !!hull && firkanter.some(q => q.stil === flate
            && Math.abs(q.x - k.px(hull[0])) < 0.5 && Math.abs(q.w - (k.px(hull[1]) - k.px(hull[0]))) < 0.5
            && Math.abs(q.h - (k.H - k.m.u - k.m.o)) < 0.5),
          `hull ${JSON.stringify(hull)}; ` + firkanter.filter(q => q.stil === flate).map(q => `${Math.round(q.x)}+${Math.round(q.w)}×${Math.round(q.h)}`).join(', '));
          const tBak = kopi.geometri.terreng[kopi.geometri.terreng.length - 1][0] + 0.5;
          Tverrprofil.peker = { x: k.px(tBak), y: (k.m.o + k.H - k.m.u) / 2 };
          tekster.length = 0;
          Tverrprofil.tegn();
          this.sjekk('avlesningen forbi enden av terrenglista, innenfor foten, sier at data mangler',
            tekster.some(t => /mangler data her/.test(t)), tekster.slice(-6).join(' | '));
        } finally {
          delete c.fillRect; delete c.fillText;
          Tverrprofil.peker = null; Tverrprofil.profil = forrigeProfil;
        }

        // PDF-avlesningen: et klikk treffer der det pekes, også med en ramme rundt tegneflaten
        const dlg = document.getElementById('pdfdialog'), pl = document.getElementById('pdflerret');
        const varSkjult = dlg.classList.contains('skjult'), ramme = pl.style.border, vis = PdfUI.vis;
        try {
          dlg.classList.remove('skjult');
          pl.style.border = '3px solid black';
          PdfUI.vis = { skala: 2, dx: 10, dy: 300 };
          const q = PdfUI.tilSkjerm({ x: 50, y: 40 });
          const rr = pl.getBoundingClientRect();
          const tilbake = PdfUI.fraSkjerm({ clientX: rr.left + pl.clientLeft + q.x, clientY: rr.top + pl.clientTop + q.y });
          // rammen er hele piksler på skjermen – 3 px kan bli 2 når vinduet er skalert
          this.sjekk('et klikk i PDF-en treffer der det pekes, også innenfor en ramme', pl.clientLeft > 0
            && Math.abs(tilbake.x - 50) < 1e-6 && Math.abs(tilbake.y - 40) < 1e-6, `${pl.clientLeft} px ramme: ${JSON.stringify(tilbake)}`);
        } finally {
          if (varSkjult) dlg.classList.add('skjult');
          pl.style.border = ramme; PdfUI.vis = vis;
        }

        // et felt som lages i koden uten id, får en – og etiketten setter markøren der
        const ytre = document.createElement('div');
        ytre.innerHTML = '<div class="felt"><label>Prøvefelt</label><input type="number"></div>';
        document.body.appendChild(ytre);
        try {
          App.kobleEtiketter(ytre);
          const inn = ytre.querySelector('input');
          ytre.querySelector('label').click();
          this.sjekk('et felt uten id får en, og et klikk på etiketten setter markøren der',
            !!inn.id && inn.labels.length === 1 && document.activeElement === inn, inn.id || 'ingen id');
        } finally { ytre.remove(); }
      });
    } finally {
      App.bekreft = gammelBekreft;
      B.splice(0, B.length, ...lagretB);
      F.splice(0, F.length, ...lagretF);
      App.visAngreknapper();
    }
  },

  /**
   * Grensesnittet for vegen (pulje 6): forholdstallet, helningen, skyveren,
   * etikettene, tallfeltene, skyggelinja og dobbeltklikket.
   */
  async grensesnittVeg() {
    const T = Tverrprofil;
    this.sjekk('brattere enn 1:1 skrives «5:1», ikke «1:0,20»', T._somForhold(-5) === '5:1' && T._somForhold(2.5) === '2,5:1',
      `${T._somForhold(-5)} / ${T._somForhold(2.5)}`);
    this.sjekk('slakere skrives «1:1,5»', T._somForhold(1 / 1.5) === '1:1,5' && T._somForhold(0.5) === '1:2');
    // helningen i stykket pekeren står i – ikke et snitt over et knekkpunkt i malen
    const liste = [[0, 0], [1, 0], [1.0001, 1], [3, 1]];
    this.sjekk('helningen leses i stykket pekeren står i', T._helning(liste, 0.9) === 0 && Math.abs(T._helning(liste, 2) - 0) < 1e-9,
      `${T._helning(liste, 0.9)} / ${T._helning(liste, 2)}`);
    this.sjekk('hullene i en liste finnes', JSON.stringify(T._hullene([[0, 1], [0.1, 1], [2, 1], [2.1, 1]])) === '[[0.1,2]]');
    // etikettene er koblet, og statuslinja leses opp – også i felt som lages i koden
    await this.vent(200);
    const uten = [...document.querySelectorAll('.felt input, .felt select')]
      .filter(el => !(el.labels && el.labels.length) && !el.getAttribute('aria-label'));
    this.sjekk('hvert felt har en etikett som er koblet til det', uten.length === 0, uten.map(el => el.id).join(', '));
    this.sjekk('statuslinja leses opp', document.getElementById('statuslinje').getAttribute('role') === 'status');
    // tallfeltene: minste verdi ligger på steget, så pilene gir runde tall
    const skjev = [...document.querySelectorAll('input[type=number][min][step]')].filter(el => {
      const st = parseFloat(el.step), mi = parseFloat(el.min);
      return Number.isFinite(st) && Number.isFinite(mi) && Math.abs(Math.round(mi / st) * st - mi) > 1e-9;
    });
    this.sjekk('minste verdi ligger på steget i alle tallfelt', skjev.length === 0, skjev.map(el => el.id).join(', '));

    await this._medVeg(async ll => {
      App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
      App.P.vip = [{ s: 0, z: 100, k: 1 }, { s: 200, z: 100, k: 1 }];
      clearTimeout(App._tidsavbrudd);
      await App.oppdater();
      // skyveren går ett profil om gangen
      App.settTverrStasjon(App.resultat.profiler[3].s);
      const sk = document.getElementById('tverrSkyver');
      this.sjekk('skyveren har ett steg per profil', +sk.max === App.resultat.profiler.length - 1 && +sk.value === 3,
        `${sk.max} / ${sk.value}`);
      // et klikk på skyggelinja setter inn et punkt, som et klikk på linja
      const modus = Kart.modus;
      Kart.modus = 'rediger';
      const n = App.P.ip.length;
      const p = App.linje.punktVed(150);
      const g = Geo.fraUtm(p.x, p.y, App.sone);
      Kart.lag.linjeSkygge.fire('click', { latlng: L.latLng(g.lat, g.lon), originalEvent: new MouseEvent('click') });
      this.sjekk('et klikk på skyggelinja setter inn et knekkpunkt', App.P.ip.length === n + 1, `${n} → ${App.P.ip.length}`);
      // tegnemodus: et dobbeltklikk og et punkt oppå det forrige er ikke nye punkt
      Kart.modus = 'tegn';
      const m = App.P.ip.length;
      const siste = App.P.ip[App.P.ip.length - 1];
      Kart.klikk({ latlng: L.latLng(siste.lat, siste.lon + 1e-6) });
      this.sjekk('et punkt under en meter fra det forrige blir ikke et nytt knekkpunkt', App.P.ip.length === m);
      Kart.kart.fire('click', { latlng: L.latLng(siste.lat + 0.001, siste.lon), originalEvent: new MouseEvent('click', { detail: 2 }) });
      await this.vent(300);
      this.sjekk('det andre klikket i et dobbeltklikk blir ikke et punkt', App.P.ip.length === m);
      Kart.modus = modus;
    });
  },

  /**
   * Sluttrettingen i «Rett opp» bruker terrenget som ligger der vegen ligger
   * NÅ. Optimaliseringen kan flytte linja sidelengs og hente nytt terreng; her
   * brukte sluttrettingen terrengprofilen fra før. Optimaliseringen byttes ut
   * med en som bare flytter terrenget, og prøven ser hvilket terreng den siste
   * rettingen får.
   */
  async vegSluttretting() {
    const ekteOpt = App.optimaliser, ekteRett = window.rettProfil;
    try {
      await this._medVeg(async ll => {
        App.P.ip = [ll(0, 0), ll(100, 0), ll(200, 0)];
        App.P.vip = [{ s: 0, z: 101, k: 1 }, { s: 100, z: 102, k: 1 }, { s: 200, z: 103, k: 1 }];
        App.P.mal.maksSkjaeringsdybde = 10;
        clearTimeout(App._tidsavbrudd);
        await App.oppdater();
        let sist = null;
        App.optimaliser = async () => { Terreng.prototype.z = () => 150; App.hentTerrengProfil(); App.beregn(); };
        window.rettProfil = (vip, o) => { sist = o && o.terrengVed ? o.terrengVed(50) : null; return ekteRett(vip, o); };
        await App.rettOpp();
        this.sjekk('sluttrettingen bruker terrenget etter optimaliseringen', sist === 150, String(sist));
      });
    } finally {
      App.optimaliser = ekteOpt; window.rettProfil = ekteRett;
    }
  },

  /**
   * Et annet tegnet anlegg i nærheten får terrenget sitt hentet med det
   * aktive. Kryssingskontrollen bygger det med terrenget som er lastet; der
   * det manglet, fikk det høyder lånt fra et annet sted langs røret – eller
   * ingen linjer i det hele tatt – og krysset ble ikke sett.
   */
  async planTerrengAndre() {
    const foer = JSON.stringify(App.P);
    const ekteZ = Terreng.prototype.z, ekteLast = Terreng.prototype.lastKorridorer;
    try {
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const lastet = [];
      let antall = 0;
      Terreng.prototype.lastKorridorer = async function (korr, halv) {
        antall = korr.length;
        for (const k of korr) {
          const pts = [];
          for (let s = 0; s < k.lengde; s += 2) pts.push(k.punktVed(s));
          pts.push(k.punktVed(k.lengde));
          lastet.push({ pts, halv });
        }
      };
      // terrenget stiger mot nord – og finnes bare der det er hentet
      Terreng.prototype.z = (x, y) => (lastet.some(l => l.pts.some(q => Math.hypot(q.x - x, q.y - y) <= l.halv))
        ? 21.5 + 0.1 * (y - o.y) : NaN);
      App.P = App.nyttProsjekt();
      const lag = (navn, fra, til) => {
        const a = App.nyttAnlegg('rorplan', navn);
        a.ror.sone = 32;
        a.ror.plan.traseer.push({ id: 't1', punkter: [fra, til].map(([x, y], i) => {
          const g = Geo.fraUtm(o.x + x, o.y + y, 32);
          return { id: 'p' + (i + 1), lat: g.lat, lon: g.lon };
        }) });
        a.ror.koder = Ror.koderFra([{ kode: 'SP 160PE' }], {});
        a.ror.plan.ror.push({ id: 'r1', trase: 't1', kode: 'SP 160PE', side: 0, regel: null, motsatt: false });
        return a;
      };
      /* Øst–vest ligger på 19,5 der det krysser. Nord–sør går fra 100 m sør til
         50 m nord: med sitt eget terreng er det også 19,5 i krysset (treffer);
         med høyder lånt fra kanten av terrenget rundt øst–vest ville det ligget
         over 1 m høyere, og krysset hadde sett trygt ut. */
      const A = lag('Øst-vest', [0, 0], [60, 0]), B = lag('Nord-sør', [30, -100], [30, 50]), C = lag('Langt unna', [2000, 0], [2060, 0]);
      App.P.anlegg = [A, B, C]; App.P.aktivt = A.id; delete App.P.ubestemt;
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema(); App.tegnAlt();
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      this.sjekk('terrenget hentes langs det andre tegnede anlegget – ikke langs det langt unna', antall === 2, String(antall));
      this.sjekk('krysset med det andre tegnede anlegget varsles, med dets egne høyder', App.resultat.merknader.some(m => m.type === 'kryss'
        && /SP 160PE treffer SP 160PE \(Nord-sør\)/.test(m.tekst)), App.resultat.merknader.map(m => m.tekst).join(' | '));
    } finally {
      Terreng.prototype.z = ekteZ; Terreng.prototype.lastKorridorer = ekteLast;
      await this._rorTilbake(foer);
    }
  },

  /**
   * Trykkrør: høybrekket over en kolle i merknadene og i profilen, og
   * innstillingene i Rør-fanen – lagret, kontrollert og angret.
   */
  async planTrykk() {
    const foer = JSON.stringify(App.P);
    const ekteZ = Terreng.prototype.z, ekteLast = Terreng.prototype.lastKorridorer;
    try {
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      // en kolle på tre meter ved 40 m langs traseen
      Terreng.prototype.z = x => 21.5 + 3 * Math.exp(-(((x - o.x - 40) / 10) ** 2));
      Terreng.prototype.lastKorridorer = async function () {};
      App._terrengnokkel = ''; App._groftNokkel = '';
      await this._planProsjekt();
      const typer = () => App.resultat.merknader.map(m => m.type + ':' + m.linje).join(' ');
      this.sjekk('trykkrøret over kollen får ett høybrekk', App.resultat.merknader.filter(m => m.type === 'hoybrekk' && m.linje === 'r2')
        .length === 1, typer());
      this.sjekk('selvfallsrøret får ingen', !App.resultat.merknader.some(m => m.type === 'hoybrekk' && m.linje === 'r1'));
      RorUI.velgLinje('r2');
      const k = Rorprofil.lerret.getContext('2d'), fillText = k.fillText, tekster = [];
      k.fillText = function (t, ...rest) { tekster.push(String(t)); return fillText.call(this, t, ...rest); };
      try { Rorprofil.tegn(); } finally { k.fillText = fillText; }
      this.sjekk('profilen markerer høybrekket', tekster.includes('▲ høybrekk'), tekster.slice(0, 30).join('|'));
      App.visFane('ror');
      const fall = document.querySelector('#rorInnhold #planTrykkFall');
      this.sjekk('Rør-fanen har minste fall for trykkrør, av fra start', !!fall && fall.value === '0');
      fall.value = '100';
      fall.dispatchEvent(new Event('change'));
      this.sjekk('det lagres', App.P.mal.plan.trykkMinFall === 100);
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      this.sjekk('og strekkene flatere enn det varsles', App.resultat.merknader.some(m => m.type === 'fall' && m.linje === 'r2'
        && /for trykkrør/.test(m.tekst)), typer());
      await App.angre();
      this.sjekk('angre slår det av igjen', App.P.mal.plan.trykkMinFall === 0);
      const brekk = document.querySelector('#rorInnhold #planBrekk');
      brekk.value = '4';
      brekk.dispatchEvent(new Event('change'));
      this.sjekk('terskelen for brekk lagres', App.P.mal.plan.brekk === 4);
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      this.sjekk('og med 4 m er kollen ikke et brekk', !App.resultat.merknader.some(m => m.type === 'hoybrekk'), typer());
      const brekk2 = document.querySelector('#rorInnhold #planBrekk');
      brekk2.value = '0.01';
      brekk2.dispatchEvent(new Event('change'));
      this.sjekk('en terskel under 5 cm settes tilbake i feltet', brekk2.value === '4' && App.P.mal.plan.brekk === 4, brekk2.value);
    } finally {
      Terreng.prototype.z = ekteZ; Terreng.prototype.lastKorridorer = ekteLast;
      App._terrengnokkel = ''; App._groftNokkel = '';
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Trase fra fil»: en KOF gjennom dialogen – valget, koden og høydene
   * låst – og angre; en DXF rett inn; en fil i et annet system avvises; og en
   * ende som treffer en trase blir en grein.
   */
  async planTraseFil() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        const { a } = await this._planProsjekt();
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const P = (navn, kode, x, y, z) => Eksport.kofPunkt(navn, kode, o.y + y, o.x + x, z);
        const kof = ['-05 Prøve', ' 01 Prove        06102026   2      22 0000 $11100000000', '.PUNKT',
          ' 09_91', P('S1', 'SP160', 0, 30, 19.6), P('S2', 'SP160', 40, 30, 19.4), P('S3', 'SP160', 80, 32, 19.2), ' 09_99',
          ' 09_91', P('V1', 'VL110', 0, 40, 20), P('V2', 'VL110', 60, 40, 20), ' 09_99'].join('\r\n');
        const traser = () => a.ror.plan.traseer.length, foerT = traser();
        RorPlanUI.importerTraseTekst('prove.kof', kof);
        const dlg = document.getElementById('dialoginnhold');
        this.sjekk('dialogen viser begge linjene', !!dlg.querySelector('#tfl0') && !!dlg.querySelector('#tfl1')
          && /2 linjer/.test(dlg.textContent), dlg.textContent.slice(0, 200));
        this.sjekk('sonen er lest fra fila', document.getElementById('tfSone').value === '32' && /oppgitt i fila/.test(dlg.textContent));
        document.getElementById('tfl1').checked = false;
        document.getElementById('tfk0').value = 'SP 160PE';
        document.getElementById('tfHoyder').value = 'bunn';
        document.getElementById('tfLagre').click();
        const ny = a.ror.plan.traseer[a.ror.plan.traseer.length - 1];
        const ror = a.ror.plan.ror.find(x => x.trase === ny.id);
        this.sjekk('én trase med ett rør er hentet inn', traser() === foerT + 1 && !!ror && ror.kode === 'SP 160PE', String(traser()));
        const laast = a.ror.plan.laast.filter(x => x.ror === ror.id);
        this.sjekk('høydene i fila er låst som bunn innvendig', laast.length === 3 && laast.some(x => x.bunn === 19.6) && laast.some(x => x.bunn === 19.2),
          JSON.stringify(laast));
        const p0 = Geo.tilUtm(ny.punkter[0].lat, ny.punkter[0].lon, 32);
        this.naer('og punktene står der fila sier', Math.hypot(p0.x - o.x, p0.y - (o.y + 30)), 0, 0.001);
        await App.angre();
        this.sjekk('angre tar hele importen bort', App.P.ror.plan.traseer.length === foerT && !App.P.ror.plan.ror.some(x => x.kode === 'SP 160PE' && x.id === ror.id));
        // en DXF med en 3D-polylinje, uten høydene
        const d = (...r) => r.join('\n');
        const dxf = d('0', 'SECTION', '2', 'ENTITIES', '0', 'POLYLINE', '8', 'OV_160', '66', '1', '70', '8',
          '0', 'VERTEX', '8', 'OV_160', '10', o.x + 0, '20', o.y - 30, '30', '19',
          '0', 'VERTEX', '8', 'OV_160', '10', o.x + 50, '20', o.y - 30, '30', '18.8',
          '0', 'SEQEND', '8', 'OV_160', '0', 'ENDSEC', '0', 'EOF');
        const f2 = App.P.ror.plan.traseer.length;
        this.sjekk('en DXF hentes inn', RorPlanUI.importerTraseTekst('prove.dxf', dxf, { linjer: [0], kode: 'OV 160PVC', hoyder: 'ingen' })
          && App.P.ror.plan.traseer.length === f2 + 1);
        this.sjekk('  uten høydene, når det er valgt', !App.P.ror.plan.laast.some(x => App.P.ror.plan.ror.some(r2 => r2.id === x.ror && r2.kode === 'OV 160PVC')));
        // en fil i et lokalt system avvises med en forklaring
        const lokal = ['.PUNKT', ' 09_91', Eksport.kofPunkt('L1', 'SP', 1000, 2000, 10), Eksport.kofPunkt('L2', 'SP', 1010, 2000, 10), ' 09_99'].join('\n');
        const f3 = App.P.ror.plan.traseer.length;
        this.sjekk('en fil i et lokalt system avvises', RorPlanUI.importerTraseTekst('lokal.kof', lokal) === false
          && App.P.ror.plan.traseer.length === f3 && /UTM i Norge/.test(document.getElementById('dialoginnhold').textContent));
        this.sjekk('  under tittelen «Trase fra fil»', document.getElementById('dialogtittel').textContent === 'Trase fra fil');
        document.getElementById('dialog').classList.add('skjult');
        // en linje som begynner 2 cm fra et punkt på en trase med spillvann, blir en grein av den
        const t1 = App.P.ror.plan.traseer.find(t => t.id === 't1'), q = Geo.tilUtm(t1.punkter[1].lat, t1.punkter[1].lon, 32);
        // hver linje ender sitt eget sted – to ender på samme sted er også en grein
        const enLinje = (y0, kode, dx) => ['.PUNKT', ' 09_91', Eksport.kofPunkt('G1', kode, q.y + y0, q.x, 10),
          Eksport.kofPunkt('G2', kode, q.y + 25, q.x + dx, 10), ' 09_99'].join('\n');
        const sist = () => App.P.ror.plan.traseer[App.P.ror.plan.traseer.length - 1];
        RorPlanUI.importerTraseTekst('grein.kof', enLinje(0.02, 'SP', 0), { linjer: [0], kode: 'SP 160PE', hoyder: 'ingen' });
        const tg = sist();
        this.sjekk('en ende på et punkt på en trase i samme system, blir en grein', App.P.ror.plan.greiner.some(g => g.trase === tg.id
          && g.til.trase === 't1' && g.til.punkt === 'p2'), JSON.stringify(App.P.ror.plan.greiner));
        // 0,3 m unna er et rør ved siden av i samme grøft – ingen grein, og enden står der fila sier
        const g0 = App.P.ror.plan.greiner.length;
        RorPlanUI.importerTraseTekst('ved.kof', enLinje(0.3, 'SP', 5), { linjer: [0], kode: 'SP 160PE', hoyder: 'ingen' });
        const tv = sist(), v0 = Geo.tilUtm(tv.punkter[0].lat, tv.punkter[0].lon, 32);
        this.sjekk('0,3 m unna: ingen grein, og enden står der fila sier', App.P.ror.plan.greiner.length === g0
          && Math.abs(v0.y - q.y - 0.3) < 0.002, `${App.P.ror.plan.greiner.length} ${(v0.y - q.y).toFixed(3)}`);
        RorPlanUI.importerTraseTekst('ved8.kof', enLinje(0.08, 'SP', 15), { linjer: [0], kode: 'SP 160PE', hoyder: 'ingen' });
        this.sjekk('  8 cm unna heller ikke – en grein er samme sted (5 cm)', App.P.ror.plan.greiner.length === g0);
        // et annet system på samme sted er ingen grein
        RorPlanUI.importerTraseTekst('ov.kof', enLinje(0, 'OV', 10), { linjer: [0], kode: 'OV 250PVC', hoyder: 'ingen' });
        this.sjekk('overvann på et punkt på spillvannstraseen: ingen grein', App.P.ror.plan.greiner.length === g0);
        /* GREINA FØR HOVEDRØRET I FILA: greina begynner i et knekkpunkt midt på
           hovedrøret, som står etter den. Festet mens linjene ble lagret, fant
           den ingenting – hovedrøret fantes ikke ennå. */
        const kp = (navn, x, y) => Eksport.kofPunkt(navn, 'SP', o.y + y, o.x + x, 10);
        const nett = ['.PUNKT', ' 09_91', kp('B1', 200, 52), kp('B2', 200, 80), ' 09_99',
          ' 09_91', kp('M1', 150, 52), kp('M2', 200, 52), kp('M3', 250, 52), ' 09_99'].join('\n');
        RorPlanUI.importerTraseTekst('nett.kof', nett, { linjer: [0, 1], koder: ['SP 160PE', 'SP 160PE'], hoyder: 'ingen' });
        const T = App.P.ror.plan.traseer, tb = T[T.length - 2], tm = T[T.length - 1];
        this.sjekk('greina før hovedrøret i fila: blir likevel en grein av det', App.P.ror.plan.greiner.some(g => g.trase === tb.id
          && g.ende === 'start' && g.til.trase === tm.id && g.til.punkt === tm.punkter[1].id), JSON.stringify(App.P.ror.plan.greiner.slice(-2)));
        // tre linjer med en ende i samme punkt: en kjede av greiner, ikke en sirkel
        const tre = ['.PUNKT', ' 09_91', kp('A1', 500, 0), kp('A2', 520, 0), ' 09_99', ' 09_91', kp('B1', 520, 0), kp('B2', 540, 0), ' 09_99',
          ' 09_91', kp('C1', 520, 0), kp('C2', 520, 20), ' 09_99'].join('\n');
        const gF = App.P.ror.plan.greiner.length;
        RorPlanUI.importerTraseTekst('tre.kof', tre, { linjer: [0, 1, 2], koder: ['SP 160PE', 'SP 160PE', 'SP 160PE'], hoyder: 'ingen' });
        const sirkel = App.byggRor().merknader.filter(m => m.type === 'grein');
        this.sjekk('tre ender i samme punkt: to greiner, ingen sirkel', App.P.ror.plan.greiner.length === gF + 2 && !sirkel.length,
          JSON.stringify(App.P.ror.plan.greiner.slice(gF)) + ' ' + sirkel.map(m => m.tekst).join(' | '));
        /* ET HOVEDRØR DELT I KUMMER, MED EN SIDEGREIN INN I ÉN AV DEM. Røret ut
           av kummen er roten: de som renner inn – hovedrøret ovenfra og
           sidegreina – er greiner av det. Her ble hovedrøret ut av kummen en
           grein av sidegreina, og høydene kunne ikke legges i noen rekkefølge. */
        const hk = (navn, x, y) => Eksport.kofPunkt(navn, 'SP', o.y + y, o.x + x, 10);
        const kummer = ['.PUNKT', ' 09_91', hk('A1', 600, 100), hk('A2', 650, 100), ' 09_99', ' 09_91', hk('B1', 650, 100), hk('B2', 700, 100), ' 09_99',
          ' 09_91', hk('C1', 700, 100), hk('C2', 750, 100), ' 09_99', ' 09_91', hk('D1', 700, 140), hk('D2', 700, 100), ' 09_99'].join('\n');
        const gK = App.P.ror.plan.greiner.length;
        RorPlanUI.importerTraseTekst('kummer.kof', kummer, { linjer: [0, 1, 2, 3], koder: ['SP 160PE', 'SP 160PE', 'SP 160PE', 'SP 160PE'], hoyder: 'ingen' });
        const TK = App.P.ror.plan.traseer.slice(-4), [tA, tB, tC, tD] = TK, nyeG = App.P.ror.plan.greiner.slice(gK);
        const har = (t, ende, til) => nyeG.some(g => g.trase === t.id && g.ende === ende && g.til.trase === til.id && g.til.punkt === til.punkter[0].id);
        this.sjekk('kummer med en sidegrein: røret ut av kummen er roten', nyeG.length === 3 && har(tA, 'slutt', tB) && har(tB, 'slutt', tC)
          && har(tD, 'slutt', tC) && !nyeG.some(g => g.trase === tC.id), JSON.stringify(nyeG));
        // papirrommet i en DXF: rammen ved (0, 0) avviser ikke fila
        const papir = d('0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '8', 'SP_160', '90', '2', '70', '0',
          '10', o.x + 300, '20', o.y, '10', o.x + 340, '20', o.y,
          '0', 'LINE', '8', 'RAMME', '67', '1', '10', '0', '20', '0', '11', '420', '21', '0',
          '0', 'LINE', '8', 'RAMME', '67', '1', '10', '420', '20', '0', '11', '420', '21', '297', '0', 'ENDSEC', '0', 'EOF');
        const f4 = App.P.ror.plan.traseer.length;
        this.sjekk('en DXF med ramme i papirrommet hentes inn', RorPlanUI.importerTraseTekst('papir.dxf', papir, { linjer: [0], kode: 'SP 160PE', hoyder: 'ingen' })
          && App.P.ror.plan.traseer.length === f4 + 1);
        // sonen fila oppgir, står i lista også når den er UTM34
        const kof34 = ['.PUNKT', ' 01 Prove        06102026   2      24 0000 $11100000000', ' 09_91',
          Eksport.kofPunkt('Z1', 'SP', 7000000, 400000, 10), Eksport.kofPunkt('Z2', 'SP', 7000010, 400000, 10), ' 09_99'].join('\n');
        RorPlanUI.importerTraseTekst('sone34.kof', kof34);
        this.sjekk('en fil i UTM34: sonen står i lista og er valgt', document.getElementById('tfSone').value === '34'
          && /oppgitt i fila/.test(document.getElementById('dialoginnhold').textContent));
        document.getElementById('tfAvbryt').click();
      });
    } finally {
      document.getElementById('dialog').classList.add('skjult');
      await this._rorTilbake(foer);
    }
  },

  /**
   * «Trase fra fil» mot et innmålt anlegg: en ende kobles på et målt punkt med
   * samme kode – ikke på et rør av en annen sort, og da står enden der fila
   * sier. En tegning med rammen i modellrommet (lokale koordinater) avvises
   * ikke når traseen ligger i UTM.
   */
  async planTraseFilKobling() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        App.leggTilPlan();
        Kart.settModus('rediger');
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const linje = (navn, kode, x0, y0, x1, y1) => ['.PUNKT', ' 09_91', Eksport.kofPunkt(navn + '1', kode, o.y + y0, o.x + x0, 10),
          Eksport.kofPunkt(navn + '2', kode, o.y + y1, o.x + x1, 10), ' 09_99'].join('\n');
        const plan = () => App.P.ror.plan, sist = () => plan().traseer[plan().traseer.length - 1];
        const utm = p => Geo.tilUtm(p.lat, p.lon, 32);
        // 90PE har et målt punkt i (100, 0): en 90PE-linje som begynner 0,3 m unna, kobles på
        RorPlanUI.importerTraseTekst('pa.kof', linje('A', '90PE', 100, 0.3, 100, 30), { linjer: [0], kode: '90PE', hoyder: 'ingen' });
        const ta = sist(), a0 = utm(ta.punkter[0]);
        this.sjekk('samme kode innen en halv meter: koblet på, med kilden', plan().laast.some(x => x.punkt === ta.punkter[0].id && !!x.kilde)
          && Math.hypot(a0.x - o.x - 100, a0.y - o.y) < 0.01, JSON.stringify(plan().laast));
        // en vannledning på samme sted er et annet rør: ikke koblet, og enden står der fila sier
        RorPlanUI.importerTraseTekst('vl.kof', linje('B', 'VL', 60, 0.2, 60, 30), { linjer: [0], kode: 'VL 110PE', hoyder: 'ingen' });
        const tb = sist(), b0 = utm(tb.punkter[0]);
        this.sjekk('et rør av en annen sort: ikke koblet, og enden er ikke flyttet', !plan().laast.some(x => x.punkt === tb.punkter[0].id)
          && Math.abs(b0.y - o.y - 0.2) < 0.002, `${(b0.y - o.y).toFixed(3)} ${JSON.stringify(plan().laast)}`);
        // rammen i modellrommet ved (0, 0) har flere punkt enn traseen – fila avvises likevel ikke
        const s = (x1, y1, x2, y2) => ['0', 'LINE', '8', 'RAMME', '10', x1, '20', y1, '11', x2, '21', y2];
        const dxf = ['0', 'SECTION', '2', 'ENTITIES', ...s(0, 0, 420, 0), ...s(420, 0, 420, 297), ...s(420, 297, 0, 297), ...s(0, 297, 0, 0),
          ...s(300, 0, 300, 40), ...s(300, 40, 420, 40), '0', 'LWPOLYLINE', '8', 'SP_160', '90', '4', '70', '0',
          '10', o.x + 300, '20', o.y + 50, '10', o.x + 320, '20', o.y + 50, '10', o.x + 340, '20', o.y + 60, '10', o.x + 360, '20', o.y + 60,
          '0', 'ENDSEC', '0', 'EOF'].join('\n');
        const f0 = plan().traseer.length;
        this.sjekk('rammen i modellrommet: traseen hentes inn, rammen hoppes over',
          RorPlanUI.importerTraseTekst('ramme.dxf', dxf, { linjer: [0], kode: 'SP 160PE', hoyder: 'ingen' }) === true
          && plan().traseer.length === f0 + 1 && sist().punkter.length === 4, String(plan().traseer.length - f0));
      });
    } finally {
      document.getElementById('dialog').classList.add('skjult');
      await this._rorTilbake(foer);
    }
  },

  /**
   * «⤓ Legg høydene» på et selvfallsrør i et terreng som faller for lite:
   * kontrollene er rene etterpå, et nytt trykk legger det knappen la på
   * nytt, angre tar det bort, og et trykkrør har ingen knapp.
   */
  async planLeggHoyder() {
    const foer = JSON.stringify(App.P);
    const ekteZ = Terreng.prototype.z, ekteLast = Terreng.prototype.lastKorridorer;
    try {
      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      // terrenget faller 2 ‰ mot øst – for lite for spillvann med frie ender
      Terreng.prototype.z = x => 21.5 - 0.002 * (x - o.x);
      Terreng.prototype.lastKorridorer = async function () {};
      App._terrengnokkel = ''; App._groftNokkel = '';
      await this._planProsjekt();
      const merk = () => App.resultat.merknader.filter(m => m.linje === 'r1' && (m.type === 'fall' || m.type === 'motfall' || m.type === 'overdekning'));
      this.sjekk('uten knappen: fallet er for lite', merk().some(m => m.type === 'fall'), App.resultat.merknader.map(m => m.type).join(','));
      App.visFane('ror');
      const knapp = document.querySelector('#rorInnhold [data-planlegg="r1"]');
      this.sjekk('selvfallsrøret har knappen, trykkrøret ikke', !!knapp && !document.querySelector('#rorInnhold [data-planlegg="r2"]'));
      knapp.click();
      const lagt = App.P.ror.plan.laast.filter(x => x.ror === 'r1');
      this.sjekk('høydene er låst og merket som lagt', lagt.length === 3 && lagt.every(x => x.lagt === true), JSON.stringify(lagt));
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      this.sjekk('og kontrollene er rene', merk().length === 0, merk().map(m => m.tekst).join(' | '));
      const sp = App.resultat.kontroll.filter(c => c.ror === 'r1').sort((x, y) => x.s - y.s);
      const fall = 1000 * (sp[0].bunn - sp[sp.length - 1].bunn) / (sp[sp.length - 1].s - sp[0].s);
      this.sjekk('  med fallet på kravet, ikke mer', fall >= 9.9 && fall < 10.6, fall.toFixed(2));
      // et nytt trykk endrer ingenting – og gir ingen tom angrepost, og sier det
      const poster = App.historikk.bakover.length;
      const status = () => document.getElementById('statuslinje').textContent;
      document.querySelector('#rorInnhold [data-planlegg="r1"]').click();
      this.sjekk('et nytt trykk gir ingen ny angrepost når ingenting endres', App.historikk.bakover.length === poster);
      this.sjekk('  og statuslinja sier at ingenting er endret', /ingenting er endret/.test(status()), status());
      // punktfeltet: en lagt høyde er ikke «Låst.», og knappen er der også
      RorPlanUI.punktfelt('r1', 'p2');
      const pf = document.getElementById('dialoginnhold');
      this.sjekk('punktfeltet sier at høyden er lagt av knappen', /Lagt av «⤓ Legg høydene»/.test(pf.textContent) && !!pf.querySelector('#ppLegg'),
        pf.textContent.slice(0, 160));
      pf.querySelector('#ppAvbryt').click();
      await App.angre();
      this.sjekk('angre tar høydene bort', !App.P.ror.plan.laast.some(x => x.ror === 'r1'));
      // kummen tatt bort: det knappen la i den, går med den
      RorPlanUI.leggHoyder('r1');
      App.visFane('ror');
      document.querySelector('#rorInnhold [data-kumslett="k1"]').click();
      this.sjekk('kummen slettet: høyden knappen la i den, går med', !App.P.ror.plan.laast.some(x => x.punkt === 'p2')
        && App.P.ror.plan.laast.filter(x => x.ror === 'r1' && x.lagt).length === 2, JSON.stringify(App.P.ror.plan.laast));
      // en lagt høyde igjen der det ikke er noe kontrollpunkt (en eldre fil): knappen tar den bort
      App.P.ror.plan.laast.push({ ror: 'r1', punkt: 'p2', bunn: 18, lagt: true });
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      RorPlanUI.leggHoyder('r1');
      this.sjekk('en lagt høyde uten kontrollpunkt tas bort av knappen', !App.P.ror.plan.laast.some(x => x.punkt === 'p2'),
        JSON.stringify(App.P.ror.plan.laast));
      // en kum satt rett før trykket: knappen bygger på nytt og tar den med – ikke det forrige beregningen så
      RorPlanUI._vekslKum(App.P.ror.plan.ror.find(x => x.id === 'r1'), 'p2');
      RorPlanUI.leggHoyder('r1');
      this.sjekk('en kum satt rett før trykket, får høyden sin', App.P.ror.plan.laast.some(x => x.ror === 'r1' && x.punkt === 'p2' && x.lagt),
        JSON.stringify(App.P.ror.plan.laast));
      // en kum i ENDEN tatt bort: enden er et kontrollpunkt uansett, og høyden knappen la der, står
      const r1 = App.P.ror.plan.ror.find(x => x.id === 'r1');
      RorPlanUI._vekslKum(r1, 'p3');
      RorPlanUI.leggHoyder('r1');
      const iEnden = (App.P.ror.plan.laast.find(x => x.ror === 'r1' && x.punkt === 'p3') || {}).bunn;
      RorPlanUI._vekslKum(r1, 'p3');
      this.sjekk('en kum i enden tatt bort: høyden der står', App.P.ror.plan.laast.some(x => x.ror === 'r1' && x.punkt === 'p3' && x.lagt
        && x.bunn === iEnden), JSON.stringify(App.P.ror.plan.laast));
      // en låst høyde som gjør det umulig: ingenting endres, og statuslinja sier hvorfor
      RorPlanUI.laas('r1', 'p3', 21.0);
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      const foerL = JSON.stringify(App.P.ror.plan.laast);
      RorPlanUI.leggHoyder('r1');
      this.sjekk('umulig: ingenting endres', JSON.stringify(App.P.ror.plan.laast) === foerL);
      this.sjekk('  og det står hvorfor – den låste høyden', /Høydene ble ikke lagt: de låste høydene gir ikke fallet/.test(status()), status());
      /* En lagt høyde i en ende som er blitt en grein, gjelder ikke – høyden er
         hovedrørets. Punktfeltet viste den som «lagt», og «Lås» ville skrevet den
         gamle høyden over hovedrørets. */
      const pl = App.P.ror.plan, p2 = pl.traseer[0].punkter[1];
      pl.traseer.push({ id: 't9', punkter: [{ id: 'q91', lat: p2.lat, lon: p2.lon }, { id: 'q92', lat: p2.lat + 0.0003, lon: p2.lon }] });
      pl.ror.push({ id: 'r9', trase: 't9', kode: 'SP 160PE', side: 0, regel: null, motsatt: true });
      pl.greiner.push({ trase: 't9', ende: 'start', til: { trase: 't1', punkt: p2.id } });
      pl.laast.push({ ror: 'r9', punkt: 'q91', bunn: 12, lagt: true });
      clearTimeout(App._tidsavbrudd);
      await App.beregnRor();
      RorPlanUI.punktfelt('r9', 'q91');
      const gtekst = document.getElementById('dialoginnhold').textContent;
      this.sjekk('en lagt høyde i en grein-ende vises ikke – greina henter høyden', !/Lagt av/.test(gtekst) && /Grein – høyden hentes/.test(gtekst),
        gtekst.slice(0, 120));
      document.getElementById('dialog').classList.add('skjult');
    } finally {
      Terreng.prototype.z = ekteZ; Terreng.prototype.lastKorridorer = ekteLast;
      App._terrengnokkel = ''; App._groftNokkel = '';
      await this._rorTilbake(foer);
    }
  },

  /** Grøftemassene i rapporten og PDF-en, og i prosjektradene. */
  async groftRapport() {
    const foer = JSON.stringify(App.P);
    const gammel = Rapport.visRapport;
    let html = null;
    Rapport.visRapport = h => { html = h; };
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        Rapport.apneRapport();
        this.sjekk('rapporten har grøftemassene', !!html && /<h2>Grøftemasser<\/h2>/.test(html));
        this.sjekk('med normalgrøfta som tegning', !!html && /class="groftsnitt" src="data:image\/png/.test(html));
        this.sjekk('og dybdeklassene', !!html && /1–2 m/.test(html));
        this.sjekk('og massebalansen', !!html && /Kjøpes: fundament/.test(html));
        /* Innholdsstrømmene er pakket med deflate, og PDF-skriveren skriver
           Ø som \330 – derfor pakkes de ut, og overskriften letes etter slik
           den faktisk står i fila. */
        const bytes = await Pdfrapport.lag(false);
        const strommer = bytes ? await PdfImport.lesStrommer(bytes) : [];
        const innhold = strommer.map(s => (typeof s === 'string' ? s : new TextDecoder('latin1').decode(s))).join('\n');
        this.sjekk('PDF-en har grøftemassene', /GR\\330FTEMASSER/.test(innhold));
        // tankestreken er WinAnsi 150, oktalt \226 – «1–2 m»
        this.sjekk('og dybdeklassene', /1\\2262 m/.test(innhold));
        const bilder = bytes ? (new TextDecoder('latin1').decode(bytes).match(/\/Subtype \/Image/g) || []).length : 0;
        this.sjekk('med normalgrøfta som bilde', bilder >= 5, bilder + ' bilder');
      });
    } finally {
      Rapport.visRapport = gammel;
      await this._rorTilbake(foer);
    }
  },

  /** Laget «Grøft» i 3D senker terrenget der det graves. */
  async groft3d() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        Ror3d.aktiver(true);
        const knapp = document.getElementById('r3_groft');
        this.sjekk('knappen finnes', !!knapp);
        knapp.click();
        this.sjekk('laget slås på', Ror3d.lag.groft === true && knapp.getAttribute('aria-pressed') === 'true');
        const g = Ror3d._gitter(1);
        const lag = Ror3d._lagliste(g)[0];
        let lavere = 0;
        for (let k = 0; k < g.zT.length; k++) if (g.finnes[k] && lag.hoyde[k] < g.zT[k] - 0.05) lavere++;
        this.sjekk('terrenget er senket der det graves', lavere > 10, String(lavere));
        knapp.click();
        this.sjekk('og av igjen', Ror3d.lag.groft === false);
        Ror3d.aktiver(false);
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * Kummene i 3D: den tegnede som sylinder fra bunnen av kumgropa opp til
   * terrenget, den innmålte som en ring der den ble målt – og laget kan slås av.
   */
  async kummer3d() {
    const foer = JSON.stringify(App.P);
    const orig = Ror3d._verdensstrek;
    const diam = r => Math.hypot(r[0].x - r[12].x, r[0].y - r[12].y);
    // tegner 3D og samler ringene (25 punkt, ingen brudd) og sidene (med brudd)
    const tegnOgTell = async () => {
      const ringer = [], sider = [];
      Ror3d._verdensstrek = function (k, punkter) {
        if (punkter.length === 25 && punkter.every(Boolean)) ringer.push(punkter);
        else if (punkter.includes(null)) sider.push(punkter);
        return orig.apply(this, arguments);
      };
      try { Ror3d.tegn(); await this.vent(400); } finally { Ror3d._verdensstrek = orig; }
      return { ringer, sider };
    };
    try {
      await this._medFlattTerreng(21.5, async () => {
        await this._planProsjekt();
        const km = App.resultat.kummer[0];
        this.sjekk('det tegnede anlegget har kummen', !!km && km.id === 'k1');
        document.getElementById('rorVis3d').click();
        await this.vent(500);
        const knapp = document.getElementById('r3_kummer');
        this.sjekk('knappen er på fra start', !!knapp && Ror3d.lag.kummer === true && knapp.getAttribute('aria-pressed') === 'true');
        let { ringer, sider } = await tegnOgTell();
        const bunn = km.bunnlop - 0.25;
        this.sjekk('kummen står fra bunnen av kumgropa', ringer.some(r => Math.abs(r[0].z - bunn) < 1e-9 && Math.abs(diam(r) - 1.2) < 1e-6),
          ringer.map(r => r[0].z.toFixed(2) + '/' + diam(r).toFixed(2)).join(' '));
        this.sjekk('  opp til terrenget', ringer.some(r => Math.abs(r[0].z - 21.5) < 1e-9 && Math.abs(diam(r) - 1.2) < 1e-6));
        this.sjekk('  med loddrette sider', sider.some(s => s.length === 12 && Math.abs(s[0].z - bunn) < 1e-9 && Math.abs(s[1].z - 21.5) < 1e-9),
          String(sider.length));
        this.sjekk('kameraet rammer inn kumbunnen', !!Ror3d._sisteGitter && Ror3d._sisteGitter.lav <= bunn + 1e-9,
          Ror3d._sisteGitter && `${Ror3d._sisteGitter.lav} mot ${bunn}`);
        knapp.click();
        this.sjekk('laget slås av', Ror3d.lag.kummer === false && knapp.getAttribute('aria-pressed') === 'false');
        ({ ringer } = await tegnOgTell());
        this.sjekk('  og kummene er borte', ringer.length === 0, String(ringer.length));
        knapp.click();
        this.sjekk('  og på igjen', Ror3d.lag.kummer === true);
        Ror3d.aktiver(false);
        // en innmålt kum: bare punktet er kjent, så den står som en ring på 1 m der den ble målt
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const kum = `<CgPoint name="prove-kum" surveyOrder="99" code="KUM" timeStamp="2026-09-01T10:00:00.000Z">`
          + `${(o.y + 3).toFixed(3)} ${(o.x + 50).toFixed(3)} 20.700</CgPoint>`;
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml().replace('</CgPoints>', kum + '\n</CgPoints>'), 'asbuilts_Prove.xml', {},
          { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        document.getElementById('rorVis3d').click();
        await this.vent(500);
        ({ ringer } = await tegnOgTell());
        this.sjekk('den innmålte kummen står som en ring på 1 m i målt høyde',
          ringer.length > 0 && ringer.every(r => Math.abs(r[0].z - 20.7) < 1e-9 && Math.abs(diam(r) - 1.0) < 1e-6),
          ringer.map(r => r[0].z.toFixed(2) + '/' + diam(r).toFixed(2)).join(' '));
      });
    } finally {
      Ror3d._verdensstrek = orig;
      await this._rorTilbake(foer);
    }
  },

  /**
   * Grøftekasse og spunt: valget i strekningsdialogen lagres, kan endres og
   * angres, og mengdene står i fanen, rapporten, PDF-en og CSV-en.
   */
  async groftAvstiving() {
    const foer = JSON.stringify(App.P);
    const gammel = Rapport.visRapport;
    let html = null;
    Rapport.visRapport = h => { html = h; };
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const foerGraving = App.resultat.groft.sum.gravingLos;
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
        Kart.kart.setView(ll(40, 0), 19);
        Kart.settModus('groftStrekning');
        GroftUI.kartklikk('groftStrekning', ll(20, 0));
        GroftUI.kartklikk('groftStrekning', ll(60, 0));
        const valg = document.getElementById('gsAvstiving');
        this.sjekk('dialogen har avstivingen, uten fra start', !!valg && valg.value === '');
        if (!valg) return;
        const rad = document.getElementById('gsKasseRad');
        this.sjekk('kassebredden står bare for kasse', rad.classList.contains('skjult'));
        valg.value = 'kasse';
        valg.dispatchEvent(new Event('change'));
        this.sjekk('  og vises når kasse velges', !rad.classList.contains('skjult'));
        // en bredde under grensen byttes ikke stille mot standarden
        document.getElementById('gsKassebredde').value = '0.2';
        document.getElementById('gsLagre').click();
        this.sjekk('en ugyldig kassebredde lagres ikke, og det sies fra', App.P.ror.groft.strekninger.length === 0
          && !document.getElementById('dialog').classList.contains('skjult')
          && /Ugyldig tall i «Kassebredde, innvendig»/.test(document.getElementById('statuslinje').textContent),
          document.getElementById('statuslinje').textContent);
        document.getElementById('gsKassebredde').value = '9';
        document.getElementById('gsLagre').click();
        this.sjekk('  heller ikke en over grensen', App.P.ror.groft.strekninger.length === 0
          && !document.getElementById('dialog').classList.contains('skjult'));
        document.getElementById('gsKassebredde').value = '1.4';
        document.getElementById('gsLagre').click();
        const st = () => App.P.ror.groft.strekninger[0];
        this.sjekk('kassa lagres med bredden', !!st() && st().avstiving === 'kasse' && st().kassebredde === 1.4, JSON.stringify(st()));
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const s = App.resultat.groft.sum;
        this.sjekk('kasselengden er strekningen', Math.abs(s.kasseLengde - 40) < 1, String(s.kasseLengde));
        this.sjekk('og gravingen blir mindre', s.gravingLos < foerGraving - 5, `${foerGraving} → ${s.gravingLos}`);
        App.visFane('ror');
        const inn = document.getElementById('rorInnhold');
        this.sjekk('fanen viser kassa i lista og i mengdene', /grøftekasse 1,4 m/.test(inn.textContent)
          && /Grøft med grøftekasse/.test(inn.textContent), inn.textContent.slice(0, 300));
        Rapport.apneRapport();
        this.sjekk('rapporten har avstivingen, også per kode', !!html && /Grøft med grøftekasse/.test(html) && /<th>Kasse<\/th>/.test(html));
        const bytes = await Pdfrapport.lag(false);
        const strommer = bytes ? await PdfImport.lesStrommer(bytes) : [];
        const innhold = strommer.map(x => (typeof x === 'string' ? x : new TextDecoder('latin1').decode(x))).join('\n');
        // ø er WinAnsi 248, oktalt \370
        this.sjekk('og PDF-en', /Gr\\370ft med gr\\370ftekasse/.test(innhold) && /KASSE M/.test(innhold));
        const csv = Rapport.masseRaderRor(App, App.resultat);
        const sum = csv.rader.find(r => r.startsWith('Sum;'));
        this.sjekk('og CSV-en', /;Kasse_m;Spunt_m2$/.test(csv.overskrift) && /;4\d,\d;0,0$/.test(sum), sum);
        // endre til spunt fra lista – og angre
        document.querySelector('#rorInnhold [data-groftendre="0"]').click();
        const valg2 = document.getElementById('gsAvstiving');
        this.sjekk('Endre viser kassa og bredden', valg2.value === 'kasse' && document.getElementById('gsKassebredde').value === '1.4');
        valg2.value = 'spunt';
        valg2.dispatchEvent(new Event('change'));
        document.getElementById('gsLagre').click();
        this.sjekk('spunt lagres uten kassebredde', st().avstiving === 'spunt' && !('kassebredde' in st()), JSON.stringify(st()));
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og gir spuntareal i stedet for kasse', App.resultat.groft.sum.spuntAreal > 10 && App.resultat.groft.sum.kasseLengde === 0,
          String(App.resultat.groft.sum.spuntAreal));
        await App.angre();
        this.sjekk('angre gir kassa tilbake', st().avstiving === 'kasse' && st().kassebredde === 1.4, JSON.stringify(st()));
      });
    } finally {
      Rapport.visRapport = gammel;
      await this._rorTilbake(foer);
    }
  },

  /** «Grøft på strekning» og «Felles grøft» i kartet. */
  async groftVerktoy() {
    const foer = JSON.stringify(App.P);
    try {
      await this._medFlattTerreng(21.5, async () => {
        App.P = App.nyttProsjekt();
        await RorUI.importerTekst(this._rorXml(), 'asbuilts_Prove.xml', {}, { sone: 32, maal: 'nytt' });
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        const o = Geo.tilUtm(58.1412, 7.0705, 32);
        const ll = (x, y) => { const g = Geo.fraUtm(o.x + x, o.y + y, 32); return L.latLng(g.lat, g.lon); };
        this.sjekk('knappene vises i rørbildet', !document.getElementById('verktoyGroftStrekning').classList.contains('skjult'));
        Kart.kart.setView(ll(40, 0), 19);
        Kart.settModus('groftStrekning');
        GroftUI.kartklikk('groftStrekning', ll(20, 0));
        this.sjekk('første punkt er valgt', !!GroftUI._strekFra);
        GroftUI.kartklikk('groftStrekning', ll(60, 0));
        const boks = document.getElementById('dialog');
        this.sjekk('dialogen åpnes', !boks.classList.contains('skjult') && !!document.getElementById('gsFjell'));
        if (!document.getElementById('gsFjell')) return;
        document.getElementById('gsFjell').value = '0.5';
        document.getElementById('gsLagre').click();
        this.sjekk('strekningen er lagret', App.P.ror.groft.strekninger.length === 1
          && App.P.ror.groft.strekninger[0].fjell === 0.5);
        clearTimeout(App._tidsavbrudd);
        await App.beregnRor();
        this.sjekk('og fjellet gir sprengning', App.resultat.groft.sum.sprengning > 1, String(App.resultat.groft.sum.sprengning));
        App.visFane('ror');
        this.sjekk('strekningen står i lista', /fjell 0,5 m ned/.test(document.getElementById('rorInnhold').textContent));
        let strek = 0;
        Kart.lag.ror.eachLayer(l => {
          if (l.getTooltip && l.getTooltip() && /Grøft på strekning/.test(String(l.getTooltip().getContent()))) strek++;
        });
        this.sjekk('og i kartet', strek === 1, String(strek));
        let kant = 0;
        Kart.lag.ror.eachLayer(l => { if (l.options && l.options.className === 'groftkant') kant++; });
        this.sjekk('grøftekanten tegnes', kant > 0, String(kant));
        document.querySelector('#rorInnhold [data-groftslett="0"]').click();
        this.sjekk('Slett fjerner den', App.P.ror.groft.strekninger.length === 0);
        await App.angre();
        this.sjekk('og angre gir den tilbake', App.P.ror.groft.strekninger.length === 1);
        Kart.settModus('groftSammen');
        GroftUI.kartklikk('groftSammen', ll(150, 0));
        GroftUI.kartklikk('groftSammen', ll(50, 6));
        this.sjekk('felles grøft lagres', App.P.ror.groft.sammen.length === 1);
        Kart.settModus('rediger');
        this.sjekk('Rediger slår av verktøyet', !document.getElementById('verktoyGroftSammen').classList.contains('aktiv'));
      });
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * Legger prosjektet tilbake etter en rørprøve – og stopper det prøven satte
   * i gang først.
   *
   * Import og retting ber om en ny beregning om tretti millisekunder
   * (`App.planlegg`). Lå den igjen da prosjektet ble lagt tilbake, fyrte den
   * midt i NESTE prøve og skrev «Beregnet 49 profiler» over statuslinja den
   * prøven skulle lese – `lovlighet` ble rød i hele runden og grønn alene.
   */
  /**
   * Triangulering: innmålte terrengpunkter som terreng.
   *
   * Oppdiktede punkter ved Ydestad, der terrenget finnes: et rutenett på
   * 16 × 16 m, 2 m over DTM1 – en fylling – og ett punkt midt i som står
   * 6 m for lavt, som en feilmåling. Prøven følger
   * hele veien: førstevalget, flaten mot DTM1, at feilpunktet merkes uten å
   * tas ut, knappen «Bruk som terreng», at en tomt oppå regnes mot punktene
   * – og at berget måles fra den gamle bakken, ikke fra toppen av fyllinga.
   */
  async triangulering() {
    const foer = JSON.stringify(App.P);
    try {
      App.P = App.nyttProsjekt();
      App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema();
      const knapp = document.querySelector('#velganlegg [data-velg="tin"]');
      this.sjekk('førstevalget har «△ Triangulering»', !!knapp
        && !document.getElementById('velganlegg').classList.contains('skjult'));
      let apnet = false;
      const ekte = TinUI.velgFil;
      TinUI.velgFil = function () { apnet = true; };
      try { knapp.click(); } finally { TinUI.velgFil = ekte; }
      this.sjekk('og knappen der åpner filvelgeren', apnet);

      const o = Geo.tilUtm(58.1412, 7.0705, 32);
      const E = o.x + 300, N = o.y + 40;
      // DTM1 der punktene skal stå, så fyllinga blir 2 m overalt
      const dtm = new Terreng(32, 1);
      await dtm.lastOmraade([{ x: E, y: N }, { x: E + 16, y: N }, { x: E + 16, y: N + 16 }, { x: E, y: N + 16 }], 5);
      const rader = [], zPkt = {};
      for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
        const z = dtm.zDtm(E + i * 4, N + j * 4) + (i === 2 && j === 2 ? -4 : 2);
        zPkt['T' + i + j] = z;
        rader.push(`<CgPoint name="T${i}${j}">${(N + j * 4).toFixed(3)} ${(E + i * 4).toFixed(3)} ${z.toFixed(3)}</CgPoint>`);
      }
      const xml = '<?xml version="1.0"?><LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">'
        + '<Units><Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter"/></Units>'
        + '<CoordinateSystem name="EUREF89 UTM32"/><CgPoints>' + rader.join('') + '</CgPoints></LandXML>';
      const ok = TinUI.importerTekst(xml, 'Prove_terreng.xml');
      this.sjekk('fila ble lest', ok === true);
      this.sjekk('det tomme anlegget ble byttet ut med et innmålt terreng',
        App.P.anlegg.length === 1 && App.erTin() && App.anlegg().navn === 'Prove_terreng', App.P.anlegg.map(a => a.type).join(','));
      this.sjekk('punktene, sonen og knappen av', App.P.tin.punkter.length === 25 && App.P.tin.sone === 32 && App.P.tin.bruk === false);
      this.sjekk('tinmodus med punkttabellen', document.querySelector('.rute').classList.contains('tinmodus')
        && document.querySelectorAll('#tinpunkter tbody tr').length === 25);
      await this.ventPaBeregning();
      const r = App.resultat;
      this.sjekk('flaten er regnet mot DTM1', r && r.type === 'tin' && r.tin.fyll > 100, r && r.tin && String(r.tin.fyll));
      this.naer('arealet er 16 × 16 m', r.tin.areal, 256, 1e-6);
      this.naer('største fyllhøyde er rundt 2 m', r.tin.maksFyll, 2, 0.6);
      this.sjekk('feilpunktet merkes', r.mistenkelige.length === 1 && r.mistenkelige[0].navn === 'T22', JSON.stringify(r.mistenkelige));
      this.sjekk('men det står i flaten til brukeren tar det ut', !(App.P.tin.utelatt || []).length);
      this.sjekk('Masser-fanen har knappen og tallene', !!document.querySelector('#massesammendrag [data-tin="bruk"]')
        && /Over DTM1/.test(document.getElementById('massesammendrag').textContent));

      // 3D før godkjenning: lagt til og fjernet mot DTM1
      document.getElementById('tinVis3d').click();
      await this.vent(300);
      const g3 = Tin3d._sisteGitter;
      this.sjekk('«Ovenfra» viser det innmålte terrenget i 3D', Tin3d.aktiv && !!g3 && g3.celler > 100
        && !document.getElementById('tin3d').classList.contains('skjult'), g3 ? String(g3.celler) : 'ingen gitter');
      let lagtTil = 0;
      if (g3) for (let k = 0; k < g3.nb * g3.nh; k++) if (g3.harGrav[k] && g3.d[k] < 0) lagtTil++;
      this.sjekk('fyllinga står som lagt til (samme fortegn som tomtas fylling)', lagtTil > g3.celler * 0.5, `${lagtTil} av ${g3 && g3.celler}`);
      this.sjekk('tallene over modellen er de samme som i fanen', Tin3d._hudLinjer(g3)[0].includes(Rapport.tall(r.tin.fyll)));
      document.getElementById('tinVisTabell').click();
      this.sjekk('og «Punkter» tar tabellen tilbake', !Tin3d.aktiv && !document.getElementById('tinpunkter').classList.contains('skjult'));

      const x = E + 5.1, y = N + 9.3, ute = E - 20;
      this.sjekk('knappen av: terrenget er DTM1', App.terreng.z(x, y) === App.terreng.zDtm(x, y));

      // «Ta ut alle» øverst i tabellen, og «Ta med» på bare noen få
      const iTabell = hva => document.querySelector(`#tinpunkter thead [data-tin="${hva}"]`);
      this.sjekk('tabellen har «Ta ut alle», men ikke «Ta med alle» når alle er med', !!iTabell('alleut') && !iTabell('alleinn'));
      iTabell('alleut').click();
      this.sjekk('«Ta ut alle» tar alle punktene ut', App.P.tin.utelatt.length === App.P.tin.punkter.length);
      await this.ventPaBeregning();
      this.sjekk('uten punkter sier fanen at det trengs minst tre', !App.resultat
        && /minst tre/.test(document.getElementById('massesammendrag').textContent)
        && !!iTabell('alleinn') && !iTabell('alleut'));
      for (const n of ['T00', 'T40', 'T04']) {
        document.querySelector(`#tinpunkter [data-tin="veksle"][data-navn="${n}"]`).click();
        await this.ventPaBeregning();
      }
      this.sjekk('tre tatt med igjen gir en flate av dem', App.resultat && App.resultat.type === 'tin'
        && App.resultat.flate.punkter.length === 3, App.resultat ? String(App.resultat.flate.punkter.length) : 'ingen');
      this.sjekk('og da står både «Ta ut alle» og «Ta med alle»', !!iTabell('alleut') && !!iTabell('alleinn'));
      iTabell('alleinn').click();
      this.sjekk('«Ta med alle» tar alle inn igjen', !App.P.tin.utelatt.length);
      await this.ventPaBeregning();

      // Mindre · Mer · Hele under kartet
      const kant = hva => document.querySelector(`#tinkant [data-tin="${hva}"]`);
      this.sjekk('linja under kartet har Mindre, Mer og Hele', !!kant('kantmindre') && !!kant('kantmer') && !!kant('kanthele')
        && !!kant('kanthele').offsetParent);
      kant('kanthele').click();
      await this.ventPaBeregning();
      const heleTri = App.resultat.flate.tri.length;
      this.sjekk('«Hele» fyller ut alt mellom de ytterste punktene', App.P.tin.makskant === 0 && heleTri === Triangulering.delaunay(App.resultat.flate.punkter).length);
      kant('kantmindre').click();
      await this.ventPaBeregning();
      this.sjekk('«Mindre» tar bort trekanter langs kanten', App.P.tin.makskant > 0 && App.resultat.flate.tri.length < heleTri,
        `${App.P.tin.makskant} m, ${App.resultat.flate.tri.length} av ${heleTri}`);
      const mindreTri = App.resultat.flate.tri.length;
      kant('kantmer').click();
      await this.ventPaBeregning();
      this.sjekk('«Mer» fyller ut igjen', App.resultat.flate.tri.length > mindreTri);
      kant('kantforslag').click();
      await this.ventPaBeregning();
      this.sjekk('«Forslag» går tilbake til kanten programmet foreslår', App.P.tin.makskant === null && !kant('kantforslag'));

      // For hånd: klikk trekanter inn og ut i kartet
      const stiplet = () => { let n = 0; Kart.lag.tin.eachLayer(l => { if (l.options && l.options.dashArray) n++; }); return n; };
      this.sjekk('uten «For hånd» er ingen trekanter stiplet', stiplet() === 0);
      kant('forhaand').click();
      this.sjekk('«For hånd» viser trekantene som kan klikkes inn', TinUI.forHaand && kant('forhaand').getAttribute('aria-pressed') === 'true'
        && stiplet() === App.resultat.flate.alle.length - App.resultat.flate.tri.length, String(stiplet()));
      const fH = App.resultat.flate, triFoer = fH.tri.length;
      const nv = tr => Triangulering.trekantnavn(tr.map(i => fH.punkter[i].navn));
      const ute3 = fH.alle.map(nv).filter(k => !fH.tri.map(nv).includes(k));
      if (ute3.length) {
        let klikket = false;
        Kart.lag.tin.eachLayer(l => { if (!klikket && l.options && l.options.dashArray) { l.fire('click'); klikket = true; } });
        await this.ventPaBeregning();
        this.sjekk('et klikk på en stiplet trekant tar den med', App.resultat.flate.tri.length === triFoer + 1 && App.P.tin.med.length === 1);
      }
      const forste = nv(App.resultat.flate.tri[0]);
      TinUI.veksleTrekant(forste);
      await this.ventPaBeregning();
      this.sjekk('og en farget tas ut', App.P.tin.uten.includes(forste)
        && !App.resultat.flate.tri.some(tr => Triangulering.trekantnavn(tr.map(i => App.resultat.flate.punkter[i].navn)) === forste));
      this.sjekk('«Forslag» står når noe er klikket', !!kant('kantforslag'));
      kant('kantforslag').click();
      await this.ventPaBeregning();
      this.sjekk('og tar klikkene bort', !App.P.tin.med.length && !App.P.tin.uten.length && App.resultat.flate.tri.length === triFoer);
      kant('forhaand').click();
      this.sjekk('«For hånd» av igjen', !TinUI.forHaand && stiplet() === 0);

      document.querySelector('#massesammendrag [data-tin="veksle"][data-navn="T22"]').click();
      this.sjekk('«Ta ut» tar punktet ut', App.P.tin.utelatt.includes('T22'));
      document.querySelector('#massesammendrag [data-tin="bruk"]').click();
      this.sjekk('knappen på', App.P.tin.bruk === true);
      const zFlate = Triangulering.hoyde(App.tinFlate(App.anlegg()), x, y);
      this.naer('innenfor punktene er terrenget den innmålte flaten', App.terreng.z(x, y), zFlate, 1e-9);
      this.sjekk('og den ligger over DTM1', zFlate - App.terreng.zDtm(x, y) > 1, String(zFlate - App.terreng.zDtm(x, y)));
      this.sjekk('utenfor er det DTM1', App.terreng.z(ute, y) === App.terreng.zDtm(ute, y));
      await this.ventPaBeregning();
      this.sjekk('uten feilpunktet er ingen mistenkelige igjen', App.resultat.type === 'tin' && !App.resultat.mistenkelige.length);

      const lagret = JSON.parse(JSON.stringify(App.P));
      this.sjekk('lagringen tar med punktene, utelatt og knappen', lagret.anlegg[0].type === 'tin'
        && lagret.anlegg[0].tin.bruk === true && lagret.anlegg[0].tin.utelatt[0] === 'T22');

      /* En tomt oppå, ferdig 1 m over den gamle bakken – altså 1 m ned i
         fyllinga. Med 0,5 m til fjell fra DTM1 når gravingen ikke berget. */
      document.querySelector('#massesammendrag [data-tin="nytomt"]').click();
      this.sjekk('«Tegn tomt her» lager en tomt etter det innmålte terrenget, i tegnemodus',
        App.erTomt() && App.P.anlegg.length === 2 && App.P.anlegg[1].type === 'tomt' && Kart.modus === 'tegnTomt', Kart.modus);
      Kart.settModus('rediger');
      App.P.tomt.punkter = [[4, 4], [12, 4], [12, 12], [4, 12]].map(([dx, dy]) => {
        const g = Geo.fraUtm(E + dx, N + dy, 32); return { lat: g.lat, lon: g.lon };
      });
      const snitt = ['T11', 'T21', 'T31', 'T12', 'T32', 'T13', 'T23', 'T33'].reduce((s, k) => s + zPkt[k] - 2, 0) / 8;
      App.P.tomt.nivaa.kote = Math.round((snitt + 1) * 100) / 100;
      App.P.fjell.standarddybde = 0.5;
      await App.beregnTomt();
      const med = Object.assign({}, App.resultat.sum);
      this.sjekk('tomta sier at den er regnet mot de innmålte punktene',
        App.resultat.merknader.some(m => m.type === 'innmalt' && /Regnet mot det innmålte terrenget/.test(m.tekst)));
      const mk = App.resultat.motKart;
      this.sjekk('den samme tomta er regnet mot vanlig kart ved siden av', !!mk && mk.sum
        && Math.abs((mk.sum.skjaering + mk.sum.rensk) - (med.skjaering + med.rensk)) > 20,
        mk ? `kart ${mk.sum.skjaering.toFixed(0)}/${mk.sum.rensk.toFixed(0)} · punkter ${med.skjaering.toFixed(0)}/${med.rensk.toFixed(0)}` : 'mangler');
      this.sjekk('og Masser-fanen viser hva som er spart og ekstra',
        /Innmålt terreng mot vanlig kart/i.test(document.getElementById('massesammendrag').textContent)
        && /spart|ekstra/.test(document.getElementById('massesammendrag').textContent));
      this.sjekk('fyllmassene er ikke sprengning – berget måles fra den gamle bakken',
        med.skjaeringFjell < 1, String(med.skjaeringFjell));
      const ekteTillegg = App.tinTillegg;
      App.tinTillegg = () => null;
      try { await App.beregnTomt(); } finally { App.tinTillegg = ekteTillegg; }
      this.sjekk('  (uten rettingen ble det sprengning i fyllinga)', App.resultat.sum.skjaeringFjell > 5, String(App.resultat.sum.skjaeringFjell));
      const tin = App.P.anlegg.find(a => a.type === 'tin');
      tin.tin.bruk = false; App.tinEndret(false);
      await App.beregnTomt();
      const uten = App.resultat.sum;
      this.sjekk('og sier fra når punktene ikke er godkjent', App.resultat.merknader.some(m => m.type === 'innmalt' && /ikke godkjent/.test(m.tekst)));
      this.sjekk('uten godkjente punkter er det ingen sammenligning å vise', !App.resultat.motKart);

      // «Masseutskifting» av og på fra tomtepanelet
      const knappU = document.getElementById('tm_utskifting');
      this.sjekk('knappen «Masseutskifting» står på, som malen', !!knappU && knappU.getAttribute('aria-pressed') === 'true'
        && App.P.mal.utskifting === true && uten.utskifting > 1, String(uten.utskifting));
      knappU.click();
      await App.beregnTomt();
      this.sjekk('av: ingenting skiftes ut, og knappen viser det', App.P.mal.utskifting === false
        && App.resultat.sum.utskifting < 0.5 && knappU.getAttribute('aria-pressed') === 'false', String(App.resultat.sum.utskifting));
      await App.angre();
      await App.beregnTomt();
      this.sjekk('angre slår den på igjen', App.P.mal.utskifting === true && knappU.getAttribute('aria-pressed') === 'true'
        && Math.abs(App.resultat.sum.utskifting - uten.utskifting) < 0.5);

      // dybden ved siden av: delvis byggeklar tomt skal ikke til fjell
      const valgD = document.getElementById('tm_utskiftingDybde');
      this.sjekk('dybdevalget står på «ned til fjell»', !!valgD && valgD.value === '0' && !valgD.disabled);
      valgD.value = '0.3';
      valgD.dispatchEvent(new Event('change'));
      await App.beregnTomt();
      this.sjekk('0,3 m ned skifter ut mindre, og sier det i merknadene', App.P.mal.utskiftingDybde === 0.3
        && App.resultat.sum.utskifting < uten.utskifting - 1
        && App.resultat.merknader.some(m => m.type === 'utskifting' && /satt til 0,3 m/.test(m.tekst)),
        `${App.resultat.sum.utskifting.toFixed(0)} mot ${uten.utskifting.toFixed(0)}`);
      await App.angre();
      await App.beregnTomt();
      this.sjekk('angre setter dybden tilbake til fjell', !App.P.mal.utskiftingDybde
        && document.getElementById('tm_utskiftingDybde').value === '0'
        && Math.abs(App.resultat.sum.utskifting - uten.utskifting) < 0.5);
      /* Fyllinga sammenlignes ikke: masseutskiftingen graver løsmassene ut
         ned til berget og fyller igjen, og med 2 m kjørt på er det mer å
         skifte ut, ikke mindre. Det som må endre seg, er gravingen. */
      this.sjekk('med knappen av regnes tomta mot DTM1: langt mindre å grave',
        (uten.skjaering + uten.rensk) + 50 < (med.skjaering + med.rensk),
        `med ${med.skjaering.toFixed(0)}/${med.rensk.toFixed(0)}/${med.fylling.toFixed(0)} · uten ${uten.skjaering.toFixed(0)}/${uten.rensk.toFixed(0)}/${uten.fylling.toFixed(0)}`);
      this.sjekk('et innmålt terreng står ikke i prosjektsummen', App.P.anlegg.filter(a => App.erMasseanlegg(a)).length === 1);
      // angre over byttet ut prosjektobjektet – hent anlegget på nytt
      const tinNy = App.P.anlegg.find(a => a.type === 'tin');
      tinNy.tin.bruk = true; App.tinEndret(false);

      App.byttAnlegg(tinNy.id);
      await this.ventPaBeregning();
      TinUI.settBruk(false);
      await App.angre();
      this.sjekk('angre slår knappen på igjen og terrenget følger med',
        App.P.anlegg.find(a => a.type === 'tin').tin.bruk === true && Math.abs(App.terreng.z(x, y) - zFlate) < 1e-9);
    } finally {
      await this._rorTilbake(foer);
    }
  },

  /**
   * «HVA SKAL DU REGNE PÅ?» FORSVINNER NÅR ET PROSJEKT ÅPNES.
   * Boksen vises og skjules bare når den tegnes på nytt (App.visAnleggsvalg).
   * Ved åpning ble den tegnet mens prosjektet ennå sto som «ubestemt», og
   * flagget ble slettet etterpå – uten at boksen ble tegnet igjen. Et
   * prosjekt uten noe tegnet ennå (typen valgt, ingenting lagt inn) kom da
   * opp med startboksen hengende over seg, med «Ny tomt», «Ny veg», «Velg fra
   * fil» og skylista, selv om prosjektet var åpent.
   */
  async apningSkjulerStartvalg() {
    const foer = JSON.stringify(App.P);
    const navnFoer = document.getElementById('prosjektnavn').value, aapnetFoer = App._aapnetSom;
    const navn = 'Massekalk prøve tomt åpning';
    const boks = document.getElementById('velganlegg');
    try {
      App.P = App.nyttProsjekt();
      App.visAnleggsvalg();
      this.sjekk('et nytt prosjekt viser startboksen', !boks.classList.contains('skjult'));
      // valgt som veg, men ingenting tegnet – slik det lagres når man har trykt «Ny veg» og så lagret
      const d = JSON.parse(JSON.stringify(App.P));
      delete d.ubestemt;
      d.navn = navn;
      await Lager.lagre(navn, d);
      await App.apne(navn);
      await this.vent(200);
      this.sjekk('et åpnet prosjekt uten noe tegnet viser ikke startboksen', boks.classList.contains('skjult'),
        'ubestemt ' + !!App.P.ubestemt);
      this.sjekk('  og skylista under den står ikke igjen', document.getElementById('skyliste').classList.contains('skjult'));
      this.sjekk('  og prosjektet er åpent', App._aapnetSom === navn, String(App._aapnetSom));
    } finally {
      try { await Lager.slett(navn); } catch (e) { /* var ikke lagret */ }
      document.getElementById('prosjektnavn').value = navnFoer;
      App._aapnetSom = aapnetFoer;
      await this._rorTilbake(foer);
    }
  },

  async _rorTilbake(foer) {
    clearTimeout(App._tidsavbrudd);
    if (typeof Ror3d !== 'undefined' && Ror3d.aktiv) Ror3d.aktiver(false);
    if (Kart.modus !== 'rediger') Kart.settModus('rediger');
    App.P = JSON.parse(foer);
    App.visAnleggsvelger(); App.visAnleggsvalg(); App.malTilSkjema(); App.tegnAlt();
    await App.oppdater();
    clearTimeout(App._tidsavbrudd);
  },

  /**
   * En oppdiktet as-built-fil ved Ydestad, der demoen ligger og terrenget
   * finnes. Samme oppskrift som proverPunkter() i test/rorprove.js: to rør i
   * samme grøft målt om hverandre, et rør med samme kode 300 m unna, en
   * stikkledning i sikksakk og en muffe. 50 punkt, fire rør.
   */
  _rorXml() {
    const o = Geo.tilUtm(58.1412, 7.0705, 32);
    const rader = [];
    let nr = 0;
    const p = (kode, x, y, z) => {
      nr++;
      rader.push(`<CgPoint name="prove-${nr}" surveyOrder="${nr}" code="${kode}" timeStamp="2026-09-01T10:00:00.000Z">`
        + `${(o.y + y).toFixed(3)} ${(o.x + x).toFixed(3)} ${z.toFixed(3)}</CgPoint>`);
    };
    for (let x = 0; x <= 100; x += 10) p('90PE', x, 0, 20 - x * 0.01);
    for (let x = 0; x <= 96; x += 12) p('180 PE', x, 1, 19.5);
    for (let x = 200; x >= 110; x -= 10) p('90PE', x, 0, 20 - x * 0.01);
    for (let x = 192; x >= 108; x -= 12) p('180 PE', x, 1, 19.5);
    p('32PE', 50, 12, 20.2); p('32PE', 50, 0.5, 20); p('32PE', 50, 8, 20.1); p('32PE', 50, 4, 20.05);
    for (let x = 500; x <= 560; x += 10) p('90PE', x, 0, 15);
    p('90PE MUFFE', 100, 0, 19);
    return `<?xml version="1.0" encoding="utf-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-09-01">
<Units><Metric linearUnit="meter"/></Units><Application name="Xsite Manage"/>
<CgPoints name="Default">
${rader.join('\n')}
</CgPoints></LandXML>`;
  },

  /* ---------------- 13. opprydding ---------------- */
  async opprydding() {
    if (this._testnavn) await Lager.slett(this._testnavn);
    const liste = await Lager.liste();
    this.sjekk('testprosjektet er ryddet bort', !liste.some(p => p.navn === this._testnavn));
  },

  rapporter(tid) {
    const linjer = this.linjer;
    const feilende = linjer.filter(l => !l.ok);
    const hoppa = linjer.filter(l => l.hopp);
    console.log(`%cNettlesertest: ${this.ok} ok, ${this.feil} feil` + (this.hopp ? `, ${this.hopp} HOPPET OVER` : '') + ` (${tid} ms)`,
      `font-weight:bold;color:${this.feil ? '#d81e28' : '#15803d'}`);
    feilende.forEach(l => console.log('%c  FEIL ' + l.navn + (l.detalj ? ' — ' + l.detalj : ''), 'color:#d81e28'));

    const boks = document.createElement('div');
    boks.className = 'testresultat';
    /* ET HOPP SKAL STÅ I OVERSKRIFTEN, IKKE GJEMMES I EN LISTE.
       «Alt virker» over fem seksjoner som aldri kjørte er ikke sant, og det er
       nettopp den setningen man leser og går videre fra. */
    boks.innerHTML = `<h3>${this.feil ? '⚠' : (this.hopp ? '⤼' : '✓')} ${this.ok} ok, ${this.feil} feil`
      + (this.hopp ? `, ${this.hopp} hoppet over` : '')
      + ` <small>${tid} ms</small></h3>`
      + (feilende.length
        ? '<ul>' + feilende.map(l => `<li>${l.navn}${l.detalj ? ' <small>' + l.detalj + '</small>' : ''}</li>`).join('') + '</ul>'
        : (this.hopp ? '' : '<p>Alt virker.</p>'))
      + (hoppa.length
        ? '<ul>' + hoppa.map(l => `<li>${l.navn}${l.detalj ? ' <small>' + l.detalj + '</small>' : ''}</li>`).join('') + '</ul>'
        : '')
      + '<button>Lukk</button>';
    boks.querySelector('button').onclick = () => boks.remove();
    document.body.appendChild(boks);

    return { ok: this.ok, feil: this.feil, hopp: this.hopp, tid,
      feilende: feilende.map(l => l.navn + (l.detalj ? ' — ' + l.detalj : '')),
      hoppa: hoppa.map(l => l.navn + (l.detalj ? ' — ' + l.detalj : '')) };
  }
};

if (new URLSearchParams(location.search).get('test') === '1') {
  window.addEventListener('load', () => setTimeout(() => Nettlesertest.kjor(), 1500));
}
