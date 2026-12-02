'use strict';
/**
 * Innloggingen, brukerknappen, konfliktdialogen og «ikke sendt»-merket for
 * den felles prosjektbasen.
 *
 * Uten oppsett (`/api/konfig` → `{fellesbase:false}`) gjør ingenting her noe:
 * `start` ser `'lokal'` og går rett tilbake, og appen er som før.
 *
 * REGLENE SOM BÆRER:
 * - Et kall som feiler, er aldri et «nei» til tilgang. Bare et klart `false`
 *   fra basen fjerner tilgangen; en feil gir «prøver igjen».
 * - Usendt arbeid forsvinner aldri uten en fil: blir tilgangen fjernet, lastes
 *   det ned før de lokale kopiene fjernes.
 * - Økta som går ut midt i arbeidet, tar ikke prosjektet med seg: det ligger
 *   på maskinen og sendes når man er logget inn igjen.
 * - Logger en ANNEN bruker inn, blir det forrige brukerens åpne prosjekt
 *   lagret under ham og lukket; hans rader sendes aldri med den nye økta.
 */
const Innlogging = {
  OPPLASTET: 'massekalk.fellesbase.opplastet',   // første opplasting er gjort – per maskin, ikke per bruker
  INTERVALL: 60000,                               // ms mellom hver ny sending av det som ligger igjen
  MERKEFRIST: 400,                                // ms: «ikke sendt»-merket telles ikke for hver endring

  app: null,
  base: null,
  tilstand: null,          // 'lokal' | 'utlogget' | 'innlogget' | 'uten-nett'
  bruker: null,            // {id, epost}
  utenNett: false,
  oppsummering: null,      // teksten etter første opplasting
  klar: null,              // løftet som venter på neste innlogging
  _tilgangUkjent: false,
  _klokke: null,
  _lyttere: null,
  _side: null,             // {el, løs} mens innloggingssiden står
  _fjerner: null,
  _iGang: false,
  _pauset: false,          // fjernetTilgang har satt autolagringen på vent
  _sistInne: null,         // {id, epost}: den siste som var inne (Lager.felles var hans)
  _merkeKlokke: null,

  /* ---------------- oppstart ---------------- */

  /**
   * Kobler inn den felles basen. Går tilbake først når det finnes en bruker
   * med tilgang (eller uten nett, med sist kjente bruker) – så `saFrø` aldri
   * ser et lokalt lager i felles modus.
   */
  async start(app, fellesbase = (typeof Fellesbase !== 'undefined' ? Fellesbase : null)) {
    this.stopp();
    this.app = app;
    this.base = fellesbase;
    let t = 'lokal';
    try { if (fellesbase) t = await fellesbase.start(); }
    catch (e) { t = 'lokal'; }   // oppstarten feilet uventet: programmet virker som før, lokalt
    this.tilstand = t;
    if (t === 'lokal') return;
    if (t === 'uten-nett') {
      this.utenNett = true;
      this._tilgangUkjent = true;   // sjekkes når nettet er tilbake
      this._inn(fellesbase.bruker());
      return;
    }
    if (t === 'utlogget') await this.visInnlogging();
    await this._etterInnlogging();
  },

  /** Rydder alt dette har satt opp (brukes også av prøvene). Lager.felles røres ikke. */
  stopp() {
    this._slippPause();
    clearInterval(this._klokke);
    this._klokke = null;
    clearTimeout(this._merkeKlokke);
    this._merkeKlokke = null;
    this._sistInne = null;
    if (this._lyttere) {
      window.removeEventListener('online', this._lyttere.online);
      window.removeEventListener('offline', this._lyttere.offline);
      document.removeEventListener('click', this._lyttere.klikk, true);
      document.removeEventListener('keydown', this._lyttere.taste);
      this._lyttere = null;
    }
    for (const id of ['innlogging', 'knappBruker', 'brukerpanel']) {
      const e = document.getElementById(id);
      if (e) e.remove();
    }
    const k = document.getElementById('knappLagre');
    if (k) k.classList.remove('ikke-sendt');
    this.tilstand = null;
    this.bruker = null;
    this.utenNett = false;
    this.oppsummering = null;
    this.klar = null;
    this._side = null;
    this._fjerner = null;
    this._tilgangUkjent = false;
    this._iGang = false;
  },

  /** Etter en innlogging: tilgangen, så prosjektene. */
  async _etterInnlogging() {
    const bruker = this.base.bruker();
    const forrige = this._sistInne;
    if (forrige && bruker && forrige.id !== bruker.id) {
      /* EN ANNEN ER LOGGET INN. Før noe ventes på: den forriges prosjekter
         skal ikke sendes med denne økta (minuttet kunne gått midt i
         tilgangssjekken), og det han hadde oppe, lagres under ham og lukkes. */
      Lager.felles = null;
      clearInterval(this._klokke);
      this._klokke = null;
      this._sistInne = null;
      this.bruker = null;          // ellers ville en fjernet tilgang for den nye tatt den forriges rader
      await this._byttBruker(forrige);
    }
    let tilgang = null;
    try { tilgang = await this.base.harTilgang(); } catch (e) { tilgang = null; }
    if (tilgang === false) {
      await this.fjernetTilgang();
      return this.klar;
    }
    this.tilstand = 'innlogget';
    this.utenNett = false;
    this._inn(bruker);
    this._slippPause();   // inne igjen: autolagringen kan gå
    if (tilgang === null) {
      // et kall som feilet, er ikke et nei: vi fortsetter med det vi visste
      this._tilgangUkjent = true;
      this._status('Fikk ikke sjekket tilgangen – prøver igjen');
    } else {
      this._tilgangUkjent = false;
      await this._forsteOpplasting();
      await this.synk();
    }
    // det som ikke ble sendt før økta gikk ut, lagres nå
    const app = this.app;
    if (app && app.harUlagret && app.harUlagret() && app.planleggAutolagring) app.planleggAutolagring();
  },

  /**
   * En annen bruker har logget inn. Det som står oppe, er den forriges: det
   * som ikke er lagret, skrives som hans usendte rad på maskinen (sendes når
   * han logger inn igjen), og appen får et tomt prosjekt. Fikk det ikke
   * skrives, lastes det ned som fil før det lukkes.
   */
  async _byttBruker(forrige) {
    const app = this.app;
    if (!app || !app.P) return;
    clearTimeout(app._autolagring);
    app.autolagringPause = (app.autolagringPause || 0) + 1;   // ingenting lagres under den nye mens vi bytter
    try {
      const hadde = app.harInnhold && app.harInnhold();
      if (hadde && app.harUlagret && app.harUlagret()) {
        try { await this._skrivApent(forrige); }
        catch (e) {
          try { await Lager.eksporterAlle([JSON.parse(JSON.stringify(app.P))]); }
          catch (e2) {
            // verken maskinen eller fila tok imot: prosjektet blir stående oppe, uten navn å lagre under
            app._aapnetSom = null;
            this._status('Fikk ikke tatt vare på det forrige brukerens prosjekt – det står oppe. Eksporter det til fil.');
            return;
          }
        }
      }
      if (app.startNytt) app.startNytt();
      if (hadde) this._status(`Det som sto oppe, er lukket – det ligger på maskinen under ${forrige.epost || 'den forrige brukeren'}.`);
    } finally {
      app.autolagringPause--;
    }
  },

  /** Brukeren er inne: prosjektene går til fellesbasen. */
  _inn(bruker) {
    this.bruker = bruker;
    this._sistInne = bruker;
    Lager.felles = lagFellesprosjekter({
      base: this.base, buffer: Fellesbuffer, bruker,
      tegningslager: typeof Tegningslager !== 'undefined' ? Tegningslager : null
    });
    this._lagBrukerknapp();
    this._lytt();
    this.oppdaterMerke();
    // startsiden får de siste prosjektene i skyen (se App.visSkyliste)
    if (this.app && this.app.visAnleggsvalg) this.app.visAnleggsvalg();
  },

  _lytt() {
    if (!this._klokke) this._klokke = setInterval(() => this._paNett(), this.INTERVALL);
    if (this._lyttere) return;
    this._lyttere = {
      online: () => { this.utenNett = false; this._paNett(); },
      offline: () => { this.utenNett = true; this.oppdaterMerke(); },
      klikk: e => {
        const p = document.getElementById('brukerpanel');
        const k = document.getElementById('knappBruker');
        if (p && !p.classList.contains('skjult') && !p.contains(e.target) && !(k && k.contains(e.target))) {
          this._lukkPanel();
        }
      },
      taste: e => { if (e.key === 'Escape') this._lukkPanel(); }
    };
    window.addEventListener('online', this._lyttere.online);
    window.addEventListener('offline', this._lyttere.offline);
    document.addEventListener('click', this._lyttere.klikk, true);
    document.addEventListener('keydown', this._lyttere.taste);
  },

  /** Ved `online` og hvert minutt: tilgangen om den er ukjent, så det som ligger igjen. */
  async _paNett() {
    if (!Lager.felles || this._iGang || this._side) return;
    this._iGang = true;
    try {
      /* Startet uten nett: biblioteket og økta er kanskje aldri hentet. `start`
         gjør det nå (den gjør ikke noe to ganger); uten økt logges det inn igjen. */
      if (this.tilstand === 'uten-nett') {
        let t;
        try { t = await this.base.start(); } catch (e) { t = 'uten-nett'; }
        if (t === 'utlogget') { this.utloptOkt(); return; }
        if (t !== 'innlogget') { this.utenNett = true; this.oppdaterMerke(); return; }
        this.tilstand = 'innlogget';
      }
      if (this._tilgangUkjent) {
        let t = null;
        try { t = await this.base.harTilgang(); } catch (e) { t = null; }
        if (t === false) { this.fjernetTilgang(); return; }
        if (t === true) {
          this._tilgangUkjent = false;
          await this._forsteOpplasting();
        }
      }
      await this.synk();
    } finally { this._iGang = false; }
  },

  /* ---------------- sending ---------------- */

  /** Sender det som ligger igjen, og sier fra om det som ikke kom fram. */
  async synk() {
    if (!Lager.felles) return null;
    let svar;
    try { svar = await Lager.felles.synk(); }
    catch (e) {
      if (!this.vedFeil(e)) this._status('Fikk ikke sendt til fellesbasen: ' + ((e && e.message) || e));
      return null;
    }
    // det som ligger igjen uten å være en konflikt eller en feil, venter på nettet
    this.utenNett = svar.igjen > svar.konflikter.length + svar.feil.length;
    if (svar.feil.length) {
      this._status(svar.feil.map(f => `Fikk ikke sendt «${f.navn}»: ${f.melding}`).join(' · '));
    } else if (svar.konflikter.length) {
      const slettet = svar.slettet || [];
      const endret = svar.konflikter.filter(n => !slettet.some(s => s.navn === n));
      const deler = [];
      if (endret.length) deler.push(`«${endret.join('», «')}» er endret av en annen`);
      for (const s of slettet) deler.push(`«${s.navn}» er slettet av ${s.av || 'en annen'}`);
      this._status(deler.join(' · ') + ' – åpne og trykk Lagre for å velge.');
    } else if (svar.sendt) {
      this._status(svar.sendt === 1 ? 'Sendt én endring til fellesbasen' : `Sendt ${svar.sendt} endringer til fellesbasen`);
    }
    await this.oppdaterMerke();
    return svar;
  },

  /** Kalles av appen etter hver lagring i felles modus. */
  vedLagret(rad) {
    if (!Lager.felles) return;
    this.utenNett = !!(rad && rad.ikkeSendt);
    this.oppdaterMerke();
  },

  /**
   * En feil fra fellesbasen som betyr noe for innloggingen. 'tilgang' → tilgangen
   * er fjernet; 'innlogging' → økta er gått ut. Gir `true` når den er tatt hånd om.
   */
  vedFeil(e) {
    if (!this.base || !this.tilstand || this.tilstand === 'lokal') return false;
    const slag = Fellessynk.tolkFeil(e);
    if (slag === 'tilgang') { this.fjernetTilgang(); return true; }
    if (slag === 'innlogging') { this.utloptOkt(); return true; }
    return false;
  },

  /** Økta gikk ut med nett: logg inn igjen. Prosjektet blir stående og sendes etterpå. */
  utloptOkt() {
    if (this._side || this._fjerner) return;
    this._status('Økta er gått ut – logg inn igjen. Prosjektet blir stående og sendes når du er inne.');
    this.klar = this.visInnlogging('Økta er gått ut – logg inn igjen.')
      .then(() => this._etterInnlogging())
      .catch(() => { /* neste lagring prøver igjen */ });
  },

  /* ---------------- første innlogging: last opp alt ---------------- */

  async _forsteOpplasting() {
    const bruker = this.bruker;
    if (!bruker || !Lager.felles) return;
    const nokkel = this.OPPLASTET;
    try { if (localStorage.getItem(nokkel) != null) return; } catch (e) { /* uten lagring: prøv */ }
    const huskOpplastet = () => { try { localStorage.setItem(nokkel, new Date().toISOString()); } catch (e) { /* neste gang */ } };

    const lokale = [];
    let liste = [];
    try { liste = await Lager._liste(); } catch (e) { liste = []; }
    for (const p of liste) {
      let data = null;
      try { data = await Lager._hent(p.navn); } catch (e) { data = null; }
      if (data) lokale.push({ navn: p.navn, data });
    }
    if (!lokale.length) { huskOpplastet(); return; }

    const app = this.app;
    const fram = (i, n) => { if (app && app.framdrift) app.framdrift(true, `Laster opp prosjektene til fellesbasen (${i} av ${n})`, n ? i / n : 0); };
    fram(0, lokale.length);
    let ut;
    try { ut = await Lager.felles.lastOppAlle(lokale, fram); }
    catch (e) {
      if (app && app.framdrift) app.framdrift(false);
      if (!this.vedFeil(e)) this._status('Fikk ikke lastet opp prosjektene på maskinen – prøver igjen: ' + ((e && e.message) || e));
      return;
    }
    if (app && app.framdrift) app.framdrift(false);

    const deler = [`${ut.lastetOpp.length - ut.kopier.length} lastet opp`, `${ut.fantes.length} fantes fra før`];
    if (ut.kopier.length) deler.push(`${ut.kopier.length} lastet opp som ${ut.kopier.map(k => `«${k.til}»`).join(', ')}`);
    if (ut.feil.length) deler.push(`${ut.feil.length} kom ikke fram og prøves igjen: ${ut.feil.join(', ')}`);
    this.oppsummering = deler.join(', ');
    if (app && app.varsle) app.varsle(this.oppsummering); else this._status(this.oppsummering);
    // bare når alt kom fram: ellers prøves resten igjen, og likt innhold hoppes over
    if (!ut.feil.length) huskOpplastet();
  },

  /* ---------------- innloggingssiden ---------------- */

  /**
   * Siden over alt annet. Løses når brukeren er logget inn.
   * @param {string} [melding] står i feltet for feilmeldinger fra start av
   */
  visInnlogging(melding) {
    if (this._side) {
      if (melding) this._side.el.querySelector('.innloggingfeil').textContent = melding;
      return this._side.lofte;
    }
    const el = document.createElement('div');
    el.id = 'innlogging';
    el.className = 'innlogging';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'innloggingTittel');
    el.innerHTML = `
      <form class="innloggingboks" novalidate>
        <div class="innloggingmerke">
          <img src="bilde/hm-logo.png" alt="Hauge Maskin">
          <span class="hm-skrastrek" aria-hidden="true"></span>
        </div>
        <h1 id="innloggingTittel">Logg inn i HM Grunnlag</h1>
        <label>E-post
          <input type="email" name="epost" autocomplete="username" autocapitalize="off" spellcheck="false" required>
        </label>
        <label>Passord
          <input type="password" name="passord" autocomplete="current-password" required>
        </label>
        <p class="innloggingfeil" role="alert"></p>
        <button type="submit" class="knapp primaer">Logg inn</button>
        <p class="notis">Samme e-post og passord som i Hauge Maskin-appen. Tilgang får du fra den som styrer adminbordet.</p>
      </form>`;
    const skjema = el.querySelector('form');
    const feil = el.querySelector('.innloggingfeil');
    const knapp = el.querySelector('button[type=submit]');
    if (melding) feil.textContent = melding;
    const side = { el };
    side.lofte = new Promise(los => { side.los = los; });
    skjema.onsubmit = async ev => {
      ev.preventDefault();
      const epost = skjema.epost.value.trim();
      const passord = skjema.passord.value;
      if (!epost || !passord) { feil.textContent = 'Skriv inn e-post og passord'; return; }
      knapp.disabled = true;
      feil.textContent = '';
      try {
        await this.base.loggInn(epost, passord);
      } catch (e) {
        feil.textContent = (e && e.message) || 'Feil e-post eller passord';
        knapp.disabled = false;
        skjema.passord.select();
        return;
      }
      if (this._side === side) this._side = null;
      el.remove();
      side.los();
    };
    document.body.appendChild(el);
    this._side = side;
    setTimeout(() => { try { skjema.epost.focus(); } catch (e) { /* ingen fokus */ } }, 0);
    return side.lofte;
  },

  /* ---------------- tilgangen fjernet ---------------- */

  /**
   * Usendt arbeid lastes ned som fil, og brukeren svarer på om fila ble
   * lagret. Bare et uttrykkelig ja fjerner de usendte kopiene; de sendte
   * fjernes alltid (de ligger i basen). Så logges brukeren ut, og
   * innloggingssiden sier hvorfor. `this.klar` venter på neste innlogging.
   */
  fjernetTilgang() {
    if (this._fjerner) return this._fjerner;
    this._fjerner = (async () => {
      const app = this.app;
      const bruker = this.bruker || (this.base && this.base.bruker());
      const varInne = !!Lager.felles;   // midt i økta: det som står oppe, er felles arbeid
      const felles = Lager.felles || (bruker ? lagFellesprosjekter({
        base: this.base, buffer: Fellesbuffer, bruker, tegningslager: null
      }) : null);
      /* Autolagringen står til neste innlogging. Uten dette gikk neste
         autolagring – med Lager.felles borte – rett i det LOKALE lageret, og
         over et lokalt prosjekt med samme navn. */
      if (app) {
        clearTimeout(app._autolagring);
        if (!this._pauset) { app.autolagringPause = (app.autolagringPause || 0) + 1; this._pauset = true; }
      }
      Lager.felles = null;          // ingenting mer skal sendes eller hentes
      this._lukkPanel();
      let usendte = [];
      if (bruker) {
        try { usendte = (await Fellesbuffer.alle()).filter(r => r.bruker === bruker.id && !r.sendt && r.data); }
        catch (e) { usendte = []; }
      }
      const harApent = () => varInne && app && app.P && app.harUlagret && app.harUlagret();
      let filFeilet = false;
      let beholdUsendte = false;     // R13: de usendte fjernes bare når brukeren sier at fila er lagret
      if (usendte.length || harApent()) {
        await this._dialog('Ingen tilgang',
          'Du har ikke lenger tilgang til HM Grunnlag. Du har endringer som ikke er sendt – last dem ned som fil først.',
          [{ tekst: 'Last ned fila', verdi: true, primaer: true }]);
        /* Også når dialogen ble lukket: fila lages uansett. Det åpne
           prosjektet leses NÅ, etter dialogen, og erstatter en rad med samme navn. */
        const data = usendte.map(r => r.data);
        if (harApent()) {
          const apent = JSON.parse(JSON.stringify(app.P));
          const i = data.findIndex(d => d && d.navn === apent.navn);
          if (i >= 0) data[i] = apent; else data.push(apent);
        }
        try {
          await Lager.eksporterAlle(data);
          /* At nettleseren laget fila, betyr ikke at den er lagret – den kan
             være avbrutt eller havnet et sted ingen finner den. Det spørres. */
          const lagret = await this._dialog('Fila med endringene',
            'Fikk du lagret fila? Svarer du nei, blir endringene som ikke er sendt, liggende på maskinen.',
            [{ tekst: 'Nei', verdi: false }, { tekst: 'Ja, den er lagret', verdi: true, primaer: true }]);
          beholdUsendte = lagret !== true;
        } catch (e) {
          filFeilet = true;
          beholdUsendte = true;
          this._status('Klarte ikke lage fila: ' + ((e && e.message) || e));
        }
        /* «Ligger fortsatt på maskinen» skal være sant også for det åpne
           prosjektet: endringer som bare fantes i minnet, skrives som en
           usendt rad for denne brukeren – samme form som en lagring. */
        if (beholdUsendte && harApent() && bruker) {
          try { await this._skrivApent(bruker); } catch (e2) { /* fila og raden feilet begge: prosjektet står fortsatt oppe */ }
        }
      }
      /* Uten bekreftet fil er kopiene på maskinen det eneste som er igjen av
         det usendte: det blir liggende under denne brukeren (ingen andre ser
         det, og det sendes hvis tilgangen kommer tilbake). Det sendte går. */
      if (felles) { try { await felles.fjernLokaleKopier({ bareSendte: beholdUsendte }); } catch (e) { /* tas neste gang */ } }
      try { await this.base.loggUt(); } catch (e) { /* ute er ute */ }
      this.bruker = null;
      for (const id of ['knappBruker', 'brukerpanel']) { const e = document.getElementById(id); if (e) e.remove(); }
      await this.oppdaterMerke();
      this.klar = this.visInnlogging('Du har ikke tilgang til HM Grunnlag. Kontakt den som styrer adminbordet.'
        + (filFeilet ? ' Fila med endringene som ikke er sendt, kunne ikke lages – de ligger fortsatt på maskinen.'
          : beholdUsendte ? ' Endringene som ikke er sendt, er ikke slettet – de ligger fortsatt på maskinen.' : ''))
        .then(() => { this._fjerner = null; return this._etterInnlogging(); })
        .catch(() => { /* siden står */ });
    })();
    return this._fjerner;
  },

  /**
   * Det åpne prosjektet som usendt rad i den lokale kopien, slik
   * Fellesprosjekter.lagre skriver den (uten å sende – tilgangen er borte).
   */
  async _skrivApent(bruker) {
    const app = this.app;
    const lagret = JSON.stringify(app.P);    // låst nå: en endring mens raden skrives, er fortsatt ulagret
    const navn = String(app.P.navn || '').trim() || 'Uten navn';
    const data = Object.assign(JSON.parse(lagret), { navn });
    const nokkel = bruker.id + '\u0000' + navn;
    const forrige = await Fellesbuffer.hent(nokkel);
    const gammelt = app._aapnetSom && app._aapnetSom !== navn ? app._aapnetSom : null;
    await Fellesbuffer.put({
      nokkel, bruker: bruker.id, navn, endret: new Date().toISOString(), data,
      versjon: forrige ? forrige.versjon : null,
      sendt: false,
      konflikt: forrige ? forrige.konflikt || null : null,
      gammeltNavn: gammelt || (forrige ? forrige.gammeltNavn || null : null)
    });
    // det står nå på maskinen: ikke ulagret lenger
    app._lagretSom = lagret;
    app._aapnetSom = navn;
    if (app.visLagretMerke) app.visLagretMerke();
  },

  /** Slipper autolagringen som `fjernetTilgang` satte på vent. */
  _slippPause() {
    if (!this._pauset) return;
    this._pauset = false;
    if (this.app && this.app.autolagringPause > 0) this.app.autolagringPause--;
  },

  /* ---------------- konflikten ---------------- */

  /**
   * Velg når noen andre har endret eller slettet prosjektet.
   * @returns {Promise<'hent'|'kopi'|'gjenopprett'|null>} null når dialogen ble lukket
   */
  konflikt(navn, k) {
    k = k || {};
    if (k.slettet) {
      return this._dialog('Slettet av en annen',
        `${k.slettet_av || 'Noen'} slettet «${navn}» kl. ${this._klokkeslett(k.slettet)}.`,
        [{ tekst: 'Lagre min som kopi', verdi: 'kopi' },
          { tekst: 'Gjenopprett med mine endringer', verdi: 'gjenopprett', primaer: true }]);
    }
    return this._dialog('Endret av en annen',
      `${k.endret_av || 'Noen'} lagret «${navn}» kl. ${this._klokkeslett(k.endret)} etter at du åpnet det.`,
      [{ tekst: 'Lagre min som kopi', verdi: 'kopi' },
        { tekst: 'Hent deres versjon', verdi: 'hent', primaer: true }]);
  },

  _klokkeslett(iso) {
    const d = new Date(iso);
    if (!iso || isNaN(d)) return '?';
    const to = n => String(n).padStart(2, '0');
    return to(d.getHours()) + ':' + to(d.getMinutes());
  },

  /**
   * Dialog i samme form som `App.bekreft`, med egne knapper. Lukk og Escape gir
   * null. Fokus står på Lukk, ikke på et valg: et tilfeldig Enter lukker
   * dialogen (null) og velger ingenting om andres arbeid.
   */
  _dialog(tittel, tekst, knapper) {
    return new Promise(los => {
      const boks = document.getElementById('dialog');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      document.getElementById('dialogtittel').textContent = tittel;
      innhold.innerHTML = `<p class="notis" style="font-size:13px">${esc(tekst)}</p>
        <div class="knapperad valgrad">${knapper.map((k, i) =>
          `<button class="knapp${k.primaer ? ' primaer' : ''}" data-valg="${i}">${esc(k.tekst)}</button>`).join('')}</div>`;
      let avgjort = false;
      const gammelLukk = lukkeknapp.onclick;
      const lukk = svar => {
        if (avgjort) return;
        avgjort = true;
        boks.classList.add('skjult');
        document.removeEventListener('keydown', taste);
        lukkeknapp.onclick = gammelLukk;
        los(svar);
      };
      const taste = e => { if (e.key === 'Escape') lukk(null); };
      lukkeknapp.onclick = () => lukk(null);
      innhold.querySelectorAll('[data-valg]').forEach(b => {
        b.onclick = () => lukk(knapper[Number(b.dataset.valg)].verdi);
      });
      document.addEventListener('keydown', taste);
      boks.classList.remove('skjult');
      try { lukkeknapp.focus(); } catch (e) { /* ingen fokus */ }
    });
  },

  /* ---------------- merket og brukerknappen ---------------- */

  /**
   * Merket etter en endring: telles når det har vært stille en liten stund,
   * ikke for hver endring (appen kaller det etter hver beregning).
   */
  merkeSnart() {
    clearTimeout(this._merkeKlokke);
    this._merkeKlokke = setTimeout(() => { this._merkeKlokke = null; this.oppdaterMerke(); }, this.MERKEFRIST);
  },

  /** «Ikke sendt» på Lagre-knappen, og brukerknappen i takt med nettet. */
  async oppdaterMerke() {
    const k = document.getElementById('knappLagre');
    const meny = document.getElementById('knappMeny');
    if (!Lager.felles) {
      if (k) k.classList.remove('ikke-sendt');
      if (meny) meny.classList.remove('harikkesendt');
      this._skyknapp(null);
      return 0;
    }
    let n = 0;
    try { n = await Lager.felles.ikkeSendt(); } catch (e) { n = 0; }
    if (!Lager.felles) { this._skyknapp(null); return 0; }   // logget ut mens vi talte
    this.antallIkkeSendt = n;
    this._skyknapp(n);
    if (meny) meny.classList.toggle('harikkesendt', n > 0);
    if (k) {
      k.classList.toggle('ikke-sendt', n > 0);
      if (!k.classList.contains('ulagret')) {
        k.title = n > 0 ? 'Lagret på maskinen – ikke sendt til fellesbasen ennå' : 'Alt er lagret';
      }
    }
    const b = document.getElementById('knappBruker');
    if (b && this.bruker) {
      this._knappetekst(b);
      b.title = this.utenNett
        ? `Innlogget som ${this.bruker.epost}. Uten nett – det som lagres, sendes når nettet er tilbake.`
        : `Innlogget som ${this.bruker.epost}`;
    }
    const p = document.getElementById('brukerpanel');
    if (p && !p.classList.contains('skjult')) this._fyllPanel(p);
    return n;
  },

  /**
   * ☁ SKYEN i toppen: står bare når du er innlogget (`n` er et tall), og sier
   * om alt er sendt – ✓, «2 ikke sendt» eller «Uten nett». Et trykk åpner
   * prosjektene i skyen. `null` tar den bort.
   */
  _skyknapp(n) {
    const s = document.getElementById('knappSky');
    if (!s) return;
    if (n === null || n === undefined) { s.classList.add('skjult'); return; }
    if (!s._koblet) {
      s._koblet = true;
      s.onclick = () => { if (this.app && this.app.apneDialog) this.app.apneDialog(); };
    }
    const tilstand = this.utenNett ? 'uten-nett' : n > 0 ? 'ikke-sendt' : 'sendt';
    const tekst = tilstand === 'uten-nett' ? 'Uten nett' : tilstand === 'ikke-sendt' ? `${n} ikke sendt` : 'Skyen ✓';
    s.querySelector('.skytekst').textContent = tekst;
    s.dataset.sky = tilstand;
    s.title = tilstand === 'uten-nett'
      ? 'Uten nett – det som lagres, ligger på maskinen og sendes når nettet er tilbake. Trykk for prosjektene.'
      : tilstand === 'ikke-sendt'
      ? `${n === 1 ? '1 prosjekt er' : n + ' prosjekter er'} lagret på maskinen, men ikke sendt til skyen ennå. Trykk for prosjektene.`
      : 'Alt er lagret i skyen. Trykk for prosjektene i skyen.';
    s.setAttribute('aria-label', 'Prosjektene i skyen – ' + tekst.replace(' ✓', ', alt er sendt'));
    s.classList.remove('skjult');
  },

  _lagBrukerknapp() {
    let b = document.getElementById('knappBruker');
    if (!b) {
      b = document.createElement('button');
      b.id = 'knappBruker';
      b.className = 'knapp brukerknapp';
      b.setAttribute('aria-haspopup', 'true');
      b.setAttribute('aria-expanded', 'false');
      b.setAttribute('aria-controls', 'brukerpanel');
      /* FRAMME I TOPPEN, FORAN ☰. Ny, Åpne, Rapport og PDF ligger inne i
         ☰-menyen; der ville den som er innlogget, ikke synes. */
      const meny = document.getElementById('knappMeny');
      if (meny && meny.parentNode) meny.insertAdjacentElement('beforebegin', b);
      else document.body.appendChild(b);
      // på telefonen i ☰-menyen i stedet (se StegUI.plasserBruker)
      if (typeof StegUI !== 'undefined' && StegUI.plasserBruker) StegUI.plasserBruker();
      b.onclick = () => {
        const p = document.getElementById('brukerpanel');
        if (p && !p.classList.contains('skjult')) this._lukkPanel(); else this._apnePanel();
      };
    }
    this._knappetekst(b);
  },

  /* Teksten står i et eget spenn: på telefonen viser knappen bare et ikon
     (se app.css), så toppen holder én rad. Tittelen sier alltid hvem. */
  _knappetekst(b) {
    let s = b.querySelector('.brukernavn');
    if (!s) {
      b.textContent = '';
      s = document.createElement('span');
      s.className = 'brukernavn';
      b.appendChild(s);
    }
    s.textContent = this.utenNett ? 'Uten nett – jobber lokalt' : (this.bruker ? this.bruker.epost : '');
    b.classList.toggle('uten-nett', this.utenNett);
    b.setAttribute('aria-label', this.utenNett ? 'Uten nett – jobber lokalt'
      : 'Innlogget som ' + (this.bruker ? this.bruker.epost : ''));
  },

  async _apnePanel() {
    const b = document.getElementById('knappBruker');
    if (!b) return;
    await this.oppdaterMerke();   // tallet ferskt før panelet vises
    let p = document.getElementById('brukerpanel');
    if (!p) {
      p = document.createElement('div');
      p.id = 'brukerpanel';
      p.className = 'menypanel brukerpanel skjult';
      document.body.appendChild(p);
    }
    this._fyllPanel(p);
    p.classList.remove('skjult');
    const r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + 6) + 'px';
    const bredde = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
    p.style.left = Math.round(Math.max(8, Math.min(r.left, bredde - p.offsetWidth - 8))) + 'px';
    b.setAttribute('aria-expanded', 'true');
  },

  _lukkPanel() {
    const p = document.getElementById('brukerpanel');
    if (p) p.classList.add('skjult');
    const b = document.getElementById('knappBruker');
    if (b) b.setAttribute('aria-expanded', 'false');
  },

  _fyllPanel(p) {
    const n = this.antallIkkeSendt || 0;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    p.innerHTML = `<p class="brukerlinje">Innlogget som <b>${esc(this.bruker ? this.bruker.epost : '')}</b></p>`
      + `<p class="notis">${n ? (n === 1 ? '1 prosjekt er ikke sendt' : `${n} prosjekter er ikke sendt`)
        + ' til fellesbasen ennå.' : 'Alt er sendt til fellesbasen.'}</p>`
      + (this.utenNett ? '<p class="notis">Uten nett – jobber lokalt. Det sendes når nettet er tilbake.</p>' : '')
      + '<button class="knapp" data-loggut>Logg ut</button>';
    p.querySelector('[data-loggut]').onclick = () => this.loggUt();
  },

  /** Spør først hvis noe ikke er sendt. Den lokale kopien blir liggende. */
  async loggUt() {
    this._lukkPanel();
    const app = this.app;
    let n = 0;
    try { n = Lager.felles ? await Lager.felles.ikkeSendt() : 0; } catch (e) { n = 0; }
    if (n > 0 && app && app.bekreft) {
      const ja = await app.bekreft(`${n === 1 ? '1 prosjekt' : n + ' prosjekter'} er ikke sendt til fellesbasen ennå. `
        + 'Det blir liggende på maskinen og sendes neste gang du logger inn. Logge ut likevel?', 'Logg ut');
      if (!ja) return;
    }
    // det som står oppe og ikke er lagret, lagres under den som gjorde det
    if (app && app.harUlagret && app.harUlagret() && app.autolagre) {
      clearTimeout(app._autolagring);
      try { await app.autolagre(); } catch (e) { /* ligger fortsatt oppe */ }
    }
    try { await this.base.loggUt(); } catch (e) { /* ute er ute */ }
    Lager.felles = null;
    this.bruker = null;
    for (const id of ['knappBruker', 'brukerpanel']) { const e = document.getElementById(id); if (e) e.remove(); }
    await this.oppdaterMerke();
    this._status('Logget ut');
    this.klar = this.visInnlogging().then(() => this._etterInnlogging()).catch(() => { /* siden står */ });
  },

  _status(t) {
    if (this.app && this.app.status) this.app.status(t);
  }
};

if (typeof module !== 'undefined') module.exports = Innlogging;
