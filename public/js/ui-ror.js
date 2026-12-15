'use strict';
/**
 * Rørene i skjermbildet: importen, rørfanen, kodetabellen og rettingen.
 *
 * Logikken ligger i ror.js. Her er bare det som rører skjermen – derfor kan
 * prøvene i test/rorprove.js dekke alt som regnes, og nettlesertesten det som
 * vises.
 */
const RorUI = {
  app: null,
  /* Røret profilen viser og kartet framhever. En id, ikke et objekt: linjene
     bygges på nytt ved hver endring, og id-en overlever det – se
     Ror.byggLinjer. */
  valgt: null,
  _valg: null,
  /* Den første enden ved «Koble», til den andre er klikket. Kartet ringer den
     inn, så man ser hva man holder på med. */
  _kobleFra: null,
  /* Hjelpeteksten til «Endre punkt» – i statuslinja når verktøyet slås på, og
     i kartet når man klikker ved siden av et punkt. */
  PUNKT_HJELP: 'Dra et punkt dit det skal stå, eller klikk på det for å slette det. Høyden står. Rediger avslutter.',
  /* «Stikkledning»: det som klikkes ut nå – se `_stikkKlikk` og
     Ror.leggTilStikk. Null når ingen er i gang. */
  _stikk: null,
  /* «Endre rør»: røret punktene legges til – `ider` er punktene i det, som
     overlever at linjene bygges på nytt. Null til et rør er klikket. */
  _leggTil: null,
  STIKK_HJELP: 'Klikk på røret der stikket eller det nye røret går ut – så gir du det navn og dimensjon og klikker ut punktene. '
    + 'Rediger avslutter.',

  init(app) {
    this.app = app;
    const id = x => document.getElementById(x);
    /* «Marker alle» / «Fjern alle» over kodetabellen – i importdialogen og i
       Koder-fanen. Tabellen står rett under knappene. */
    document.addEventListener('click', e => {
      const b = e.target && e.target.closest ? e.target.closest('[data-kodevalg]') : null;
      if (!b) return;
      let tabell = b.parentElement && b.parentElement.nextElementSibling;
      while (tabell && !(tabell.matches && tabell.matches('table.rorkoder'))) tabell = tabell.nextElementSibling;
      if (!tabell) return;
      const pa = b.dataset.kodevalg === 'alle';
      let endret = null;
      for (const c of tabell.querySelectorAll('input[data-felt="vis"]')) {
        if (c.checked !== pa) { c.checked = pa; endret = c; }
      }
      // én endring holder: Koder-fanen leser hele tabellen på nytt, og det er én angrepost
      if (endret) endret.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const fil = id('rorFil');
    if (fil) {
      fil.onchange = async () => {
        const filer = [...(fil.files || [])];
        fil.value = '';            // samme fil to ganger på rad skal også gi en change
        if (filer.length) await this.importerFiler(filer, this._valg || {});
      };
    }
    if (id('verktoyRorImport')) id('verktoyRorImport').onclick = () => this.velgFil({});
    /* SLIPP EN FIL PÅ KARTET.
       Fila ligger gjerne alt framme i Utforsker etter nedlastingen fra Xsite,
       og å dra den inn er raskere enn å lete den fram i en filvelger. */
    const flate = document.querySelector('.kartflate');
    if (flate) {
      flate.addEventListener('dragover', e => {
        const t = e.dataTransfer;
        if (t && [...(t.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); t.dropEffect = 'copy'; }
      });
      flate.addEventListener('drop', async e => {
        const filer = [...((e.dataTransfer && e.dataTransfer.files) || [])];
        if (!filer.length) return;
        e.preventDefault();
        if (!filer.some(f => /\.(xml|sos|kof)$/i.test(f.name))) {
          this.app.status('Bare .xml-, .sos- og .kof-filer fra maskinstyringen kan slippes her'); return;
        }
        /* Står et Makin-anlegg oppe, kan fila ikke legges i det (se `_laast`) –
           dialogen foreslår da et nytt anlegg i stedet for å la være å svare. */
        await this.importerFiler(filer, this._laast(this.app.anlegg()) ? { nytt: true } : {});
      });
    }
    if (id('ror_velg')) id('ror_velg').onchange = e => this.velgLinje(e.target.value, { visIKart: true });
    if (id('ror_forrige')) id('ror_forrige').onclick = () => this.blaa(-1);
    if (id('ror_neste')) id('ror_neste').onclick = () => this.blaa(1);
    for (const [knapp, modus] of [['verktoyRorAv', 'rorAv'], ['verktoyRorBryt', 'rorBryt'], ['verktoyRorNavn', 'rorNavn'], ['verktoyRorObjekt', 'rorObjekt'],
      ['verktoyRorKoble', 'rorKoble'], ['verktoyRorEndre', 'rorEndre'], ['verktoyRorStikk', 'rorStikk'], ['verktoyRorPunkt', 'rorPunkt'], ['verktoyRorRett', 'rorRett']]) {
      if (id(knapp)) id(knapp).onclick = () => Kart.settModus(Kart.modus === modus ? 'rediger' : modus);
    }
    // Profil eller 3D i rørpanelet
    if (id('rorVisProfil')) id('rorVisProfil').onclick = () => Ror3d.aktiver(false);
    if (id('rorVis3d')) id('rorVis3d').onclick = () => { Ror3d.aktiver(true); Ror3d.settModus('oversikt'); };
    if (id('r3_overdriv')) id('r3_overdriv').onchange = e => { Ror3d.overdriv = parseFloat(e.target.value) || 1; Ror3d.tegn(); };
    if (id('r3_kontekst')) id('r3_kontekst').onchange = e => {
      Ror3d.kontekst = parseFloat(e.target.value) || 10;
      Ror3d._gitterFor = null;
      Ror3d._skalaSatt = false;
      // en bredere ring trenger kanskje terreng som ikke er lastet – beregningen henter det
      this.app.planlegg(30);
    };
    for (const [knapp, lag] of [['r3_staker', 'staker'], ['r3_kummer', 'kummer']]) {
      if (id(knapp)) id(knapp).onclick = e => {
        Ror3d.lag[lag] = !Ror3d.lag[lag];
        e.currentTarget.classList.toggle('aktiv', Ror3d.lag[lag]);
        e.currentTarget.setAttribute('aria-pressed', Ror3d.lag[lag] ? 'true' : 'false');
        Ror3d.tegn();
      };
    }
    if (id('r3_nullstill')) id('r3_nullstill').onclick = () => Ror3d.nullstill();
    return this;
  },

  /** Fjorten skjermpunkt i meter der man står – så et klikk treffer uansett zoom. */
  _toleranse(latlng) {
    const k = Kart.kart;
    const p = k.latLngToContainerPoint(latlng);
    return Math.max(0.3, k.distance(latlng, k.containerPointToLatLng(L.point(p.x + 14, p.y))));
  },

  /**
   * Et klikk i kartet mens en av de tre rettingene står på.
   *
   * Alt regnes i fila sin egen sone, der punktene står – da er det ingen
   * omregning mellom klikket og det som ble klikket på. Hver retting går
   * gjennom `merk()`, så Ctrl+Z virker, og lagres mot punktenes id-er, så den
   * står seg når en nyere fil importeres.
   */
  kartklikk(modus, latlng) {
    /* SVARET SKAL SES. Det klikket sa i statuslinja, vises også i kartet –
       se App.varsle. Bommet man, sto forklaringen bare der øverst, avkuttet. */
    const app = this.app, nr = app._statusNr, vnr = app._varselNr;
    try {
      return this._kartklikk(modus, latlng);
    } finally {
      // har klikket alt vist sin egen beskjed (med en knapp), står den
      if (app._statusNr !== nr && app._varselNr === vnr && app._sisteStatus && app.varsle) app.varsle(app._sisteStatus);
    }
  },

  /**
   * Klikket traff ingenting i anlegget som er oppe. Traff det et rør i et
   * ANNET røranlegg, sies det – med en knapp som bytter dit.
   *
   * Alle røranleggene står fullt i kartet (Kart.tegnAnnetRor), og to anlegg
   * kan ligge oppå hverandre – et fra filer og et fra Makin med mange av de
   * samme punktene. Da klikket man på et rør man så, verktøyet lette i det
   * andre anlegget, og ingenting skjedde.
   */
  _bom(tol, tekst) {
    const app = this.app;
    const annet = this._annetAnleggHer(this._klikk, tol);
    if (!annet) { app.status(tekst); return; }
    app.varsle(`Røret du klikket på, hører til «${annet.navn || 'Rør'}». Verktøyene virker på anlegget som er oppe – `
      + `«${app.anlegg().navn || 'Rør'}». Slå dem sammen, så virker de på alle rørene.`, [
      { tekst: 'Slå sammen røranleggene', gjor: () => app.slaSammenRor() },
      { tekst: `Bytt til «${annet.navn || 'Rør'}»`, gjor: () => app.byttAnlegg(annet.id) }]);
  },

  /** Antall innmålte røranlegg som telles – står det to eller flere, kan de slås sammen. */
  _innmalteRor() {
    const app = this.app;
    return ((app.P && app.P.anlegg) || []).filter(a => a.type === 'ror' && a.ror && !a.ror.plan && app.telles(a)).length;
  },

  /** Det andre innmålte røranlegget med et punkt eller en rørstrek innen `tol` av klikket – eller null. */
  _annetAnleggHer(latlng, tol) {
    const app = this.app;
    if (!latlng || !app.P || !Array.isArray(app.P.anlegg)) return null;
    for (const a of app.P.anlegg) {
      if (a.id === app.P.aktivt || a.type !== 'ror' || !a.ror || a.ror.plan || !(a.ror.punkter || []).length) continue;
      // et Makin-anlegg som er slått inn i et annet, har rørene sine der
      if (!app.telles(a)) continue;
      const u = Geo.tilUtm(latlng.lat, latlng.lng, a.ror.sone);
      const b = Ror.byggLinjer(a.ror, a.mal || Ror.StandardRormal, p => ({ x: p.o, y: p.n }));
      if (this._paaRoret(b, u, tol)) return a;
      if (b.enslige.concat(b.objekter).some(p => Math.hypot(p.o - u.x, p.n - u.y) <= tol)) return a;
    }
    return null;
  },

  _kartklikk(modus, latlng) {
    const app = this.app;
    if (!app.erRor()) return;
    this._klikk = latlng;
    const r = app.P.ror;
    const u = Geo.tilUtm(latlng.lat, latlng.lng, r.sone);
    const tol = this._toleranse(latlng);
    const iFila = p => ({ x: p.o, y: p.n });
    const avstand = p => Math.hypot(p.o - u.x, p.n - u.y);
    const par = (x, y) => ([a, b]) => (a === x && b === y) || (a === y && b === x);
    if (modus === 'rorAv') {
      let best = null;
      for (const p of r.punkter) {
        const d = avstand(p);
        if (d <= tol && (!best || d < best.d)) best = { p, d };
      }
      if (!best) { this._bom(tol, 'Klikk nærmere et målt punkt'); return; }
      const i = r.retting.av.indexOf(best.p.id);
      app.merk(i >= 0 ? 'slo på punkt' : 'slo av punkt');
      if (i >= 0) r.retting.av.splice(i, 1); else r.retting.av.push(best.p.id);
      app.status(`${best.p.kode}, punkt ${best.p.nr}: ${i >= 0 ? 'slått på igjen' : 'slått av – det er ikke med i røret'}`);
    } else if (modus === 'rorBryt') {
      const bygg = Ror.byggLinjer(r, app.P.mal, iFila);
      let best = null;
      for (const l of bygg.linjer) {
        for (let k = 1; k < l.xy.length; k++) {
          const d = Ror.avstandTilStrekk(u, l.xy[k - 1], l.xy[k]);
          if (d <= tol && (!best || d < best.d)) best = { a: l.punkter[k - 1], b: l.punkter[k], d, kode: l.kode };
        }
      }
      if (!best) { this._bom(tol, 'Klikk på en rørstrek'); return; }
      app.merk('brøt et rør');
      r.retting.brudd.push([best.a.id, best.b.id]);
      // gjelder en kobling det samme paret, er det bruddet som er det siste ordet
      r.retting.koble = r.retting.koble.filter(k => !par(best.a.id, best.b.id)(k));
      app.status(`${best.kode} er brutt mellom punkt ${best.a.nr} og ${best.b.nr}`);
    } else if (modus === 'rorKoble') {
      const bygg = Ror.byggLinjer(r, app.P.mal, iFila);
      const ender = [];
      for (const l of bygg.linjer) {
        ender.push({ p: l.punkter[0], l });
        ender.push({ p: l.punkter[l.punkter.length - 1], l });
      }
      for (const p of bygg.enslige) ender.push({ p, l: null });
      let best = null;
      for (const e of ender) {
        const d = avstand(e.p);
        if (d <= tol && (!best || d < best.d)) best = Object.assign({ d }, e);
      }
      /* ANDRE KLIKK: ET HVILKET SOM HELST PUNKT. Røret som ble klikket først,
         forlenges til punktet – enden av et annet rør, et punkt midt på det,
         en kum eller en muffe. Det andre røret står som det er. Før kunne
         man bare koble ende mot ende, og et stikk inn på midten av en
         ledning av en annen type lot seg ikke koble. */
      if (this._kobleFra) {
        const andre = this._kobleTil(bygg, u, tol);
        if (andre) best = andre;
      }
      /* KLIKK PÅ RØRET, IKKE BARE PÅ ENDEN. Det er ikke alltid et punkt der
         man klikker; traff klikket ikke enden, skjedde det ingenting. Nå er
         det enden av røret som er nærmest langs røret. */
      if (!best) {
        const t = this._paaRoret(bygg, u, tol);
        const l = t && (t.l || bygg.linjer.find(x => t.linjer.includes(x.id)));
        if (l) {
          const pk = l.punkter;
          const i = t.l ? t.s : pk.findIndex(q => q.id === t.id);
          let foer = 0, etter = 0;
          for (let k = 1; k < pk.length; k++) {
            const d = Math.hypot(pk[k].o - pk[k - 1].o, pk[k].n - pk[k - 1].n);
            const del = Math.max(0, Math.min(1, i - (k - 1)));
            foer += d * del; etter += d * (1 - del);
          }
          const p = foer <= etter ? pk[0] : pk[pk.length - 1];
          best = { p, l, d: avstand(p) };
        }
      }
      if (!best) {
        this._bom(tol, this._kobleFra ? `Klikk på et punkt eller et rør – enden av ${this._kobleFra.p.kode} er fortsatt valgt`
          : 'Klikk på et rør nær enden');
        return;
      }
      if (!this._kobleFra) {
        this._kobleFra = best;
        app.status(`Valgte enden av ${best.p.kode} – klikk på punktet den skal forlenges til`);
        Kart.tegnRor();
        return;
      }
      const a = this._kobleFra;
      // et nytt klikk på samme ende velger den bort
      if (a.p.id === best.p.id) { this._kobleFra = null; app.status('Valgte bort enden'); Kart.tegnRor(); return; }
      /* BEGGE ENDENE PÅ SAMME RØR: den første står fortsatt valgt, så man kan
         klikke en annen. Her ble valget kastet ved hvert nei, og enden «datt
         bort» uten at man så hvorfor. */
      if (a.l && ((best.l && a.l.id === best.l.id) || a.l.punkter.some(q => q.id === best.p.id))) {
        app.status(`Punktet hører til samme rør – enden av ${a.p.kode} er fortsatt valgt`);
        return;
      }
      this._kobleFra = null;
      app.merk('koblet to rør');
      r.retting.koble.push([a.p.id, best.p.id]);
      r.retting.brudd = r.retting.brudd.filter(k => !par(a.p.id, best.p.id)(k));
      const hvor = best.ende ? 'enden av ' + best.p.kode : best.l ? `punkt ${best.p.nr} på ${best.p.kode}` : best.p.kode;
      // koder som er slått sammen, er samme rør – det er dem linjene trekkes etter
      app.status(Ror.kanonisk(r, a.p.kode) === Ror.kanonisk(r, best.p.kode) && best.ende
        ? `${a.p.kode} er koblet sammen`
        : `${a.p.kode} er forlenget til ${hvor}. ${best.p.kode} står som før, og lengden telles på ${a.p.kode}`);
    } else if (modus === 'rorNavn') {
      this._navnKlikk(r, u, tol, iFila);
      return;
    } else if (modus === 'rorObjekt') {
      this.objektDialog(u, latlng);
      return;
    } else if (modus === 'rorEndre') {
      if (!this._leggTilKlikk(r, u, tol, iFila)) return;
    } else if (modus === 'rorRett') {
      if (!this._rettUt(r, u, tol, iFila)) return;
    } else if (modus === 'rorStikk') {
      if (!this._stikkKlikk(r, u, tol, iFila)) return;
    }
    Kart.tegn();
    this.vis();
    app.planlegg(30);
  },

  /**
   * «Stikkledning»: første klikk på et rør (et punkt eller et sted på en
   * strek) spør om navnet og dimensjonen – se `stikkDialog`. Så legger hvert
   * klikk et punkt til stikket, som ett angresteg. Stikket avsluttes med et
   * klikk på det siste punktet, eller på et punkt på et annet rør (en kum,
   * enden av et rør, et sted på en strek) – da kobles det dit. Rediger og
   * Esc avslutter der det står. Gir true når anlegget er endret.
   */
  _stikkKlikk(r, u, tol, iFila) {
    const app = this.app;
    const bygg = Ror.byggLinjer(r, app.P.mal, iFila);
    const avstand = p => Math.hypot(p.o - u.x, p.n - u.y);
    const alle = [];
    for (const l of bygg.linjer) for (const p of l.punkter) alle.push(p);
    const naermest = liste => liste.reduce((b, p) => {
      const d = avstand(p);
      return d <= tol && (!b || d < b.d) ? { p, d } : b;
    }, null);
    const s = this._gjeldendeStikk(r);
    if (!s) {
      const pt = naermest(alle.concat(bygg.enslige, bygg.objekter));
      const t = pt ? null : this._paaRoret(bygg, u, tol);
      if (!pt && !(t && t.a)) { this._bom(tol, 'Klikk på et rør eller et punkt der stikket skal gå ut'); return false; }
      const fra = pt ? { id: pt.p.id } : { paaStrekk: [t.a.id, t.b.id], o: t.p.o, n: t.p.n };
      this.stikkDialog(fra, pt ? pt.p : t.a);
      return false;
    }
    const navn = `«${s.kode}»`;
    const egne = new Set((s.punkter || []).concat(s.kobling ? [s.kobling] : []));
    const siste = s.punkter && s.punkter.length ? s.punkter[s.punkter.length - 1] : null;
    const pt = naermest(alle.concat(bygg.enslige, bygg.objekter).filter((p, i, a) => a.findIndex(q => q.id === p.id) === i));
    if (pt && siste && pt.p.id === siste) {
      this._stikk = null;
      app.status(`${navn} er ferdig. Klikk på et rør for å begynne på et nytt stikk, eller Rediger.`);
      Kart.tegnRor();
      return false;
    }
    if (pt && egne.has(pt.p.id)) {
      app.status(`Punktet hører til stikket – klikk på det siste punktet for å avslutte ${navn}`);
      return false;
    }
    // et punkt på et annet rør, eller streken til et rør stikket ikke er en del av: stikket ender der
    const t = pt || !siste ? null : this._paaRoret(bygg, u, tol);
    const annenStrek = t && t.a && !t.l.punkter.some(p => egne.has(p.id));
    if (siste && (pt || annenStrek)) {
      app.merk('avsluttet stikk ' + s.kode);
      let til = pt ? pt.p.id : null;
      if (!til) {
        til = Ror.nyPunktId(r);
        r.retting.nye.push({ id: til, nr: (t.a.nr + t.b.nr) / 2, kode: t.a.kode, o: +t.p.o.toFixed(3), n: +t.p.n.toFixed(3),
          z: +(t.a.z + t.t * (t.b.z - t.a.z)).toFixed(3), paaStrekk: [t.a.id, t.b.id], bundet: true });
        Ror.brukRetting(r);
      }
      const hvor = pt ? pt.p : t.p;
      Ror.avsluttStikk(r, s, til);
      this._stikk = null;
      app.status(`${navn} er koblet til ${hvor.kode} og ferdig. Høydene er der stikket gikk ut – `
        + 'rett dem med «Endre punkt» eller «Hev/senk hele biten».');
      return true;
    }
    app.merk('la til punkt i stikk ' + s.kode);
    const svar = Ror.leggTilStikk(r, s, u.x, u.y);
    if (svar.feil) { app.status(svar.feil); return false; }
    const ider = [s.kobling].concat(s.punkter);
    const pk = ider.map(id => r.punkter.find(p => p.id === id)).filter(Boolean);
    let lengde = 0;
    for (let k = 1; k < pk.length; k++) lengde += Math.hypot(pk[k].o - pk[k - 1].o, pk[k].n - pk[k - 1].n);
    app.status(`${navn}: ${s.punkter.length} punkt, ${Rapport.tall(lengde, 1)} m, høyden ${Rapport.tall(s.z, 2)}. `
      + 'Klikk videre – på siste punkt for å avslutte, eller på en kum eller et annet rør for å avslutte der.');
    return true;
  },

  /**
   * Stikket som klikkes ut, rettet etter et angresteg: punkt som er angret
   * bort, er ikke med lenger. Er alle stikkets punkt borte, begynner det på
   * nytt fra der det gikk ut – et punkt som ble satt inn på hovedrøret,
   * brukes igjen i stedet for å settes inn én gang til.
   */
  _gjeldendeStikk(r) {
    const s = this._stikk;
    if (!s || !s.kobling) return s;
    const nye = new Set(((r.retting && r.retting.nye) || []).map(q => q.id));
    s.punkter = (s.punkter || []).filter(id => nye.has(id));
    const finnes = r.punkter.some(p => p.id === s.kobling);
    if (!s.punkter.length || !finnes) {
      if (finnes) s.fra = { id: s.kobling };
      s.kobling = null;
      s.punkter = [];
    }
    return s;
  },

  /** Ringene kartet tegner rundt stikket: der det går ut, og det siste punktet. */
  _stikkRinger() {
    const s = this._stikk, r = this.app && this.app.P && this.app.P.ror;
    if (!s || !r) return [];
    const punkt = id => r.punkter.find(p => p.id === id);
    const ut = [];
    const start = s.kobling ? punkt(s.kobling) : s.fra && s.fra.id != null ? punkt(s.fra.id) : s.fra;
    if (start && Number.isFinite(start.o)) ut.push({ p: start });
    const siste = s.punkter && s.punkter.length ? punkt(s.punkter[s.punkter.length - 1]) : null;
    if (siste) ut.push({ p: siste });
    return ut;
  },

  /**
   * Spør om navnet og dimensjonen til stikket som går ut fra `fra` på røret
   * med punktet `hoved`. Et navn som finnes, beholder sin dimensjon; et nytt
   * får den som står i feltet – fylt inn fra navnet til brukeren skriver sin
   * egen. Ingenting legges inn før det første punktet er klikket ut.
   */
  stikkDialog(fra, hoved) {
    const app = this.app, r = app.P.ror;
    const boks = document.getElementById('dialog');
    const innhold = document.getElementById('dialoginnhold');
    const lukkeknapp = document.getElementById('dialogLukk');
    const hk = r.koder[Ror.kanonisk(r, hoved.kode)] || r.koder[hoved.kode] || Ror.tolkKode(hoved.kode);
    const ledninger = Object.keys(r.koder || {}).filter(k => r.koder[k] && r.koder[k].form === 'linje')
      .sort((a, b) => a.localeCompare(b, 'nb'));
    const eksempel = (hk.system && hk.system !== 'annet' ? hk.system + ' ' : '') + '32';
    document.getElementById('dialogtittel').textContent = 'Stikkledning';
    innhold.innerHTML = `
      <p class="notis" style="font-size:13px">Går ut fra <b>${escapeHtml(hoved.kode)}</b>${hk.dim ? ' · ' + hk.dim + ' mm' : ''}</p>
      <div class="rorinnstilling"><label for="rorStikkNavn">Navn</label>
        <input id="rorStikkNavn" list="rorStikkNavneliste" autocomplete="off" placeholder="f.eks. ${escapeAttr(eksempel)}">
        <datalist id="rorStikkNavneliste">${ledninger.map(k => `<option value="${escapeAttr(k)}">`).join('')}</datalist></div>
      <div class="rorinnstilling"><label for="rorStikkDim">Dimensjon</label>
        <input id="rorStikkDim" class="minitall" type="number" min="1" max="3000" step="1"> mm</div>
      <p class="notis" id="rorStikkForklaring">Et nytt navn blir en egen ledning i kodetabellen, med lengden for seg. Velg et navn
        som finnes, så blir stikket en del av den ledningen. Høyden er den ${escapeHtml(hoved.kode)} har der stikket går ut –
        rett den etterpå med «Endre punkt» eller «Hev/senk hele biten».</p>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="rorStikkAvbryt">Avbryt</button>
        <button class="knapp primaer" id="rorStikkOk">Klikk ut stikket</button>
      </div>`;
    const gammelLukk = lukkeknapp.onclick;
    const lukk = () => { boks.classList.add('skjult'); lukkeknapp.onclick = gammelLukk; Kart.tegnRor(); };
    lukkeknapp.onclick = () => { this._stikk = null; lukk(); };
    const navnFelt = innhold.querySelector('#rorStikkNavn');
    const dimFelt = innhold.querySelector('#rorStikkDim');
    let egenDim = false;
    const finnes = navn => r.koder[Ror.kanonisk(r, navn)] || r.koder[navn] || null;
    navnFelt.oninput = () => {
      const navn = navnFelt.value.trim(), k = finnes(navn);
      dimFelt.disabled = !!k;
      if (k) { dimFelt.value = k.dim || ''; return; }
      if (!egenDim) dimFelt.value = Ror.tolkKode(navn).dim || '';
    };
    dimFelt.oninput = () => { egenDim = true; };
    innhold.querySelector('#rorStikkAvbryt').onclick = () => { this._stikk = null; lukk(); app.status(this.STIKK_HJELP); };
    innhold.querySelector('#rorStikkOk').onclick = () => {
      const navn = navnFelt.value.trim();
      if (!navn) { navnFelt.focus(); app.status('Skriv et navn på stikket – for eksempel «' + eksempel + '»'); return; }
      const k = finnes(navn);
      if (k && k.form !== 'linje') { navnFelt.focus(); app.status(`«${navn}» er et punkt i kodetabellen – velg et rørnavn`); return; }
      const dim = Ror.dimensjon(dimFelt.value);
      this._stikk = { kode: navn, dim: k ? undefined : dim || undefined, fra };
      lukk();
      app.status(`Klikk der «${navn}» går, punkt for punkt. Klikk på siste punkt for å avslutte, `
        + 'eller på en kum eller et annet rør for å avslutte der.');
    };
    navnFelt.onkeydown = dimFelt.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); innhold.querySelector('#rorStikkOk').click(); }
    };
    boks.classList.remove('skjult');
    navnFelt.focus();
    Kart.tegnRor();
  },

  /**
   * «Gi navn»: et klikk på en rørstrek velger hele biten – det som står
   * mellom bruddene, slik «Bryt» klippet den – og et klikk på et punkt som
   * står alene (et enslig punkt, en kum, en muffe) velger det ene punktet.
   * Så spør `navnDialog` om navnet. Se Ror.giNavn.
   */
  _navnKlikk(r, u, tol, iFila) {
    const bygg = Ror.byggLinjer(r, this.app.P.mal, iFila);
    let valgt = null, best = Infinity;
    for (const p of bygg.enslige.concat(bygg.objekter)) {
      const d = Math.hypot(p.o - u.x, p.n - u.y);
      if (d <= tol && d < best) { best = d; valgt = { ider: [p.id], kode: p.kode, lengde: 0 }; }
    }
    if (!valgt) {
      for (const l of bygg.linjer) {
        for (let k = 1; k < l.xy.length; k++) {
          const d = Ror.avstandTilStrekk(u, l.xy[k - 1], l.xy[k]);
          if (d <= tol && d < best) { best = d; valgt = { ider: l.punkter.map(p => p.id), kode: l.kode, lengde: l.lengde }; }
        }
      }
    }
    if (!valgt) { this._bom(tol, 'Klikk på en rørstrek eller et punkt'); return; }
    this._navnValgt = valgt;
    Kart.tegnRor();
    this.navnDialog(valgt);
  },

  /** Spør om det nye navnet til punktene i `valgt` ({ider, kode, lengde}). */
  navnDialog(valgt) {
    const app = this.app, r = app.P.ror;
    const boks = document.getElementById('dialog');
    const innhold = document.getElementById('dialoginnhold');
    const lukkeknapp = document.getElementById('dialogLukk');
    const pts = valgt.ider.map(id => r.punkter.find(q => q.id === id)).filter(Boolean);
    const omdopt = pts.filter(p => p.maaltKode !== undefined);
    const maalt = [...new Set(omdopt.map(p => p.maaltKode))];
    const koder = Object.keys(r.koder || {}).sort((a, b) => a.localeCompare(b, 'nb'));
    document.getElementById('dialogtittel').textContent = 'Gi navn';
    innhold.innerHTML = `
      <p class="notis" style="font-size:13px"><b>${escapeHtml(valgt.kode)}</b> · ${pts.length} punkt${
        valgt.lengde ? ' · ' + Rapport.tall(valgt.lengde, 1) + ' m' : ''}${
        maalt.length ? ` · målt som ${maalt.map(k => '«' + escapeHtml(k) + '»').join(', ')}` : ''}</p>
      <div class="rorinnstilling"><label for="rorNyttNavn">Nytt navn</label>
        <input id="rorNyttNavn" list="rorNavneliste" autocomplete="off" value="${escapeAttr(valgt.kode)}">
        <datalist id="rorNavneliste">${koder.map(k => `<option value="${escapeAttr(k)}">`).join('')}</datalist></div>
      <p class="notis">Velg en kode som finnes, så blir biten en del av den ledningen. Skriv et nytt navn, så blir den
        en egen ledning – slik skilles to ledninger som har fått samme navn. Er ikke hele biten feil, klipp den først
        med ✂ Bryt. Det målte navnet står, og kan settes tilbake.</p>
      <div class="knapperad" style="justify-content:flex-end">
        ${omdopt.length ? '<button class="knapp" id="rorNavnTilbake">Tilbake til målt navn</button>' : ''}
        <button class="knapp" id="rorNavnAvbryt">Avbryt</button>
        <button class="knapp primaer" id="rorNavnOk">Gi navn</button>
      </div>`;
    const gammelLukk = lukkeknapp.onclick;
    const lukk = () => {
      boks.classList.add('skjult');
      lukkeknapp.onclick = gammelLukk;
      this._navnValgt = null;
      Kart.tegnRor();
    };
    lukkeknapp.onclick = lukk;
    const felt = innhold.querySelector('#rorNyttNavn');
    const gi = (kode, merk, tekst) => {
      app.merk(merk);
      const n = Ror.giNavn(r, valgt.ider, kode);
      lukk();
      app.status(n ? tekst(n) : 'Ingenting å endre – punktene heter det alt');
      app.tegnAlt();
      app.planlegg(30);
      this.vis();
    };
    innhold.querySelector('#rorNavnOk').onclick = () => {
      const ny = String(felt.value || '').trim();
      if (!ny) { felt.focus(); app.status('Skriv et navn, eller velg en kode som finnes'); return; }
      const fantes = !!r.koder[ny];
      gi(ny, `ga ${valgt.kode} navnet ${ny}`, n => `${n} punkt heter nå «${ny}»${fantes
        ? ' – de er en del av den ledningen' : ' – en egen ledning. Se kodetabellen for dimensjon og farge'}. Angre med Ctrl+Z`);
    };
    felt.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); innhold.querySelector('#rorNavnOk').click(); } };
    innhold.querySelector('#rorNavnAvbryt').onclick = lukk;
    const tilbake = innhold.querySelector('#rorNavnTilbake');
    if (tilbake) tilbake.onclick = () => gi(null, 'satte målt navn tilbake', n => `${n} punkt har navnet de ble målt med igjen`);
    boks.classList.remove('skjult');
    felt.focus();
    felt.select();
  },

  /**
   * «Legg inn punkt»: et klikk der en kum, pumpestasjon … står, som ikke er
   * målt inn. Dialogen spør om typen, koden og høyden. Høyden foreslås fra
   * terrenget der det er hentet – den står i feltet, og brukeren ser og kan
   * rette den før punktet legges inn. Se Ror.leggInnPunkt.
   */
  objektDialog(u) {
    const app = this.app, r = app.P.ror;
    const boks = document.getElementById('dialog');
    const innhold = document.getElementById('dialoginnhold');
    const lukkeknapp = document.getElementById('dialogLukk');
    // terrenget er i regnesonen; klikket er i fila sin
    let terreng = NaN;
    try {
      const q = Ror.lagTilXY(r.sone, app.sone)({ o: u.x, n: u.y });
      if (app.terreng && app.terreng.z) terreng = app.terreng.z(q.x, q.y);
    } catch (e) { terreng = NaN; }
    const harTerreng = Number.isFinite(terreng);
    const punktkoder = Object.keys(r.koder || {}).filter(k => r.koder[k] && r.koder[k].form === 'punkt')
      .sort((a, b) => a.localeCompare(b, 'nb'));
    const typer = Object.entries(Ror.PUNKTTYPER);
    const standardkode = type => (Ror.PUNKTTYPER[type] ? Ror.PUNKTTYPER[type].objtype.toLowerCase() : 'punkt');
    document.getElementById('dialogtittel').textContent = 'Legg inn punkt';
    innhold.innerHTML = `
      <div class="rorinnstilling"><label for="rorObjektType">Hva det er</label>
        <select id="rorObjektType" class="minivalg">${typer.map(([v, t]) =>
          `<option value="${escapeAttr(v)}"${v === 'kum' ? ' selected' : ''}>${escapeHtml(t.navn)}</option>`).join('')}</select></div>
      <div class="rorinnstilling"><label for="rorObjektKode">Kode</label>
        <input id="rorObjektKode" list="rorObjektKoder" autocomplete="off" value="kum">
        <datalist id="rorObjektKoder">${punktkoder.map(k => `<option value="${escapeAttr(k)}">`).join('')}</datalist></div>
      <div class="rorinnstilling"><label for="rorObjektZ">Høyde</label>
        <input id="rorObjektZ" class="minitall" type="number" step="0.01" value="${harTerreng ? +terreng.toFixed(2) : ''}"> moh</div>
      <p class="notis">${harTerreng
        ? 'Høyden er terrenget her (DTM1). Rett den om du vet bedre – for en kum er det lokket.'
        : 'Terrenget er ikke hentet her – skriv høyden. For en kum er det lokket.'}
        Punktet merkes som lagt til, ikke målt, i KOF og LandXML. I SOSI-fila står det som et vanlig punkt.</p>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="rorObjektAvbryt">Avbryt</button>
        <button class="knapp primaer" id="rorObjektOk">Legg inn</button>
      </div>`;
    const gammelLukk = lukkeknapp.onclick;
    const lukk = () => { boks.classList.add('skjult'); lukkeknapp.onclick = gammelLukk; };
    lukkeknapp.onclick = lukk;
    const typeFelt = innhold.querySelector('#rorObjektType');
    const kodeFelt = innhold.querySelector('#rorObjektKode');
    const zFelt = innhold.querySelector('#rorObjektZ');
    // koden følger typen til brukeren skriver sin egen; en kode som finnes, har sin type
    let egenKode = false;
    typeFelt.onchange = () => { if (!egenKode) kodeFelt.value = standardkode(typeFelt.value); };
    kodeFelt.oninput = () => {
      egenKode = true;
      const k = r.koder[kodeFelt.value.trim()];
      if (k && k.form === 'punkt') {
        const t = Ror.punkttypeAv(k, kodeFelt.value.trim());
        if (t) typeFelt.value = t;
      }
    };
    innhold.querySelector('#rorObjektAvbryt').onclick = lukk;
    innhold.querySelector('#rorObjektOk').onclick = () => {
      const z = parseFloat(String(zFelt.value).replace(',', '.'));
      if (!Number.isFinite(z)) { zFelt.focus(); app.status('Skriv høyden til punktet'); return; }
      const kode = kodeFelt.value.trim() || standardkode(typeFelt.value);
      // sjekkes før angresteget: en ledningskode ville gjort punktet til en del av røret
      const k0 = r.koder[Ror.kanonisk(r, kode)] || r.koder[kode];
      if (k0 && k0.form === 'linje') { app.status(`«${kode}» er en ledning i kodetabellen – velg en punktkode`); kodeFelt.focus(); return; }
      app.merk('la inn ' + kode);
      const svar = Ror.leggInnPunkt(r, { kode, type: typeFelt.value, o: u.x, n: u.y, z });
      if (svar.feil) { app.status(svar.feil); kodeFelt.focus(); return; }
      lukk();
      const t = Ror.PUNKTTYPER[Ror.punkttypeAv(r.koder[kode], kode)];
      app.status(`La inn «${kode}»${t ? ' (' + t.navn + ')' : ''} med høyden ${Rapport.tall(z, 2)} – merket som ikke målt. `
        + 'Klikk på det med «Endre punkt» for å flytte, endre høyden eller ta det bort.');
      app.tegnAlt();
      app.planlegg(30);
      this.vis();
    };
    zFelt.onkeydown = kodeFelt.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); innhold.querySelector('#rorObjektOk').click(); }
    };
    boks.classList.remove('skjult');
    (harTerreng ? typeFelt : zFelt).focus();
  },

  /**
   * «ENDRE RØR» – VELG RØRET, SÅ LEGG TIL PUNKT.
   *
   * Før satte et klikk inn et punkt på det røret som var nærmest, og et klikk
   * utenfor forlenget det røret som hadde en ende nærmest. Med flere rør tett
   * i tett – fiber og trekkerør side om side – ble det sjelden det man ville,
   * og man så ikke hvilket rør man holdt på med. Nå velger første klikk røret:
   * det får en hvit kant, og feltet nederst i kartet sier hvilket det er. Hvert
   * klikk etter det legger et punkt til DET røret – på streken settes det inn,
   * utenfor forlenges røret fra den nærmeste enden. Se Ror.leggTilPunkt.
   * Gir true når anlegget er endret.
   */
  _leggTilKlikk(r, u, tol, iFila) {
    const app = this.app;
    const bygg = Ror.byggLinjer(r, app.P.mal, iFila);
    const valgt = this._leggTilLinje(bygg);
    const t = v => Rapport.tall(v, 2);
    if (!valgt) {
      const treff = this._paaRoret(bygg, u, tol);
      let linje = treff ? (treff.l || bygg.linjer.find(l => treff.linjer.includes(l.id))) : null;
      if (!linje) {
        // et enslig punkt kan også forlenges – det blir et rør
        let best = null;
        for (const q of bygg.enslige) {
          const d = Math.hypot(q.o - u.x, q.n - u.y);
          if (d <= tol && (!best || d < best.d)) best = { q, d };
        }
        if (best) linje = { id: null, kode: best.q.kode, punkter: [best.q], lengde: 0 };
      }
      if (!linje) { this._bom(tol, 'Klikk på røret du vil legge punkt til'); return false; }
      this._velgForLeggTil(linje);
      return false;
    }
    app.merk('la til punkt på ' + valgt.kode);
    const svar = Ror.leggTilPunkt(r, valgt, u.x, u.y, tol);
    if (svar.feil) { app.status(svar.feil); return false; }
    this._leggTil.ider.add(svar.id);
    this._leggTil.antall++;
    const navn = `«${valgt.kode}»`;
    app.status(svar.innsatt
      ? `Punkt satt inn på ${navn} – høyden ${t(svar.z)} ligger på streken. Klikk videre, eller dra punktet dit røret går.`
      : `${navn} er forlenget ${Rapport.tall(svar.avstand, 1)} m. Det nye punktet har høyden til enden (${t(svar.z)}) – `
        + 'klikk på det for å endre den.');
    return true;
  },

  /**
   * Røret «Legg til punkt» står på: det som har flest av de valgte punktene.
   * Linjene bygges på nytt ved hver endring, og et rør som forlenges, får nye
   * ender og ny id – punktene står. Et enslig punkt som er valgt, gis som et
   * rør med ett punkt. Null når ingenting er valgt.
   */
  _leggTilLinje(bygg) {
    const v = this._leggTil;
    if (!v) return null;
    let best = null, flest = 0;
    for (const l of bygg.linjer) {
      let n = 0;
      for (const p of l.punkter) if (v.ider.has(p.id)) n++;
      if (n > flest) { best = l; flest = n; }
    }
    if (best) return best;
    const p = bygg.enslige.find(q => v.ider.has(q.id));
    return p ? { id: null, kode: p.kode, punkter: [p], lengde: 0 } : null;
  },

  /** Velger røret punktene skal legges til – profilen og kartet viser det også. */
  _velgForLeggTil(linje) {
    this._leggTil = { ider: new Set(linje.punkter.map(p => p.id)), kode: linje.kode, antall: 0 };
    if (linje.id) this.velgLinje(linje.id); else Kart.tegnRor();
    this.app.status(`«${linje.kode}» er valgt. Klikk der punktene skal stå – på røret settes de inn, `
      + 'utenfor forlenges røret fra nærmeste ende. Esc velger det bort.');
  },

  /** «Velg et annet rør» og første Esc: røret velges bort, verktøyet står på. */
  velgBortLeggTil() {
    this._leggTil = null;
    this.app.status('Klikk på røret du vil legge punkt til');
    Kart.tegnRor();
  },

  /**
   * Feltet nederst i kartet mens «Endre rør» står på: hvilket rør punktene
   * legges til, eller at man skal klikke et. Kalles når kartet tegner rørene;
   * `linje` er null når ingen er valgt, `vis` false når verktøyet er av.
   */
  visLeggTilFelt(vis, linje) {
    const e = document.getElementById('rorLeggTilFelt');
    if (!e) return;
    if (!vis) { e.classList.add('skjult'); e.innerHTML = ''; return; }
    const v = this._leggTil;
    if (!linje || !v) {
      e.innerHTML = '<b>✥ Endre rør</b> · Klikk på røret du vil legge punkt til. Dra et punkt for å flytte det, '
        + 'klikk på et punkt for å endre høyden eller slette det.'
        + ' <span class="knapperad"><button type="button" class="knapp liten" data-legg="ferdig">Ferdig</button></span>';
    } else {
      const k = this.app.P.ror.koder[Ror.kanonisk(this.app.P.ror, linje.kode)] || this.app.P.ror.koder[linje.kode] || {};
      e.innerHTML = `<b>＋ Legg til punkt</b> på <b>${escapeHtml(linje.kode)}</b>`
        + `${k.dim ? ' · ⌀' + escapeHtml(String(k.dim)) : ''}${linje.lengde ? ' · ' + Rapport.tall(linje.lengde, 1) + ' m' : ''}`
        + ` · ${linje.punkter.length} punkt${v.antall ? ` · ${v.antall} lagt til nå` : ''}<br>`
        + '<span class="notis">Klikk på røret for å sette inn et punkt, utenfor for å forlenge det fra nærmeste ende.</span>'
        + ' <span class="knapperad"><button type="button" class="knapp liten" data-legg="annet">Velg et annet rør</button>'
        + '<button type="button" class="knapp liten primaer" data-legg="ferdig">Ferdig</button></span>';
    }
    for (const b of e.querySelectorAll('[data-legg]')) {
      b.onclick = ev => {
        ev.stopPropagation();
        if (b.dataset.legg === 'annet') this.velgBortLeggTil(); else Kart.settModus('rediger');
      };
    }
    e.classList.remove('skjult');
  },

  /**
   * «Rett ut»: første klikk velger et punkt på et rør, andre klikk et punkt
   * på samme rør. Punktene imellom flyttes inn på den rette linja mellom dem
   * (Ror.rettUt) – ett angresteg. Treffer det andre klikket ikke, står det
   * første fortsatt valgt; et klikk på samme punkt velger det bort. Gir false
   * når ingenting er endret.
   */
  _rettUt(r, u, tol, iFila) {
    const app = this.app;
    const bygg = Ror.byggLinjer(r, app.P.mal, iFila);
    const fra = this._rettFra;
    const treff = this._paaRoret(bygg, u, tol);
    const navn = t => (t.id ? `${t.p.kode}, ${t.p.lagtTil ? 'nytt punkt' : 'punkt ' + t.p.nr}` : `et sted på ${t.p.kode}`);
    if (!treff) {
      this._bom(tol, fra ? `Klikk på røret – ${navn(fra)} er fortsatt valgt` : 'Klikk på røret der det skal begynne å gå rett');
      return false;
    }
    if (!fra) {
      this._rettFra = treff;
      app.status(`Valgte ${navn(treff)} – klikk der røret skal slutte å gå rett. Punktene imellom flyttes inn på linja.`);
      Kart.tegnRor();
      return false;
    }
    if (fra.id && fra.id === treff.id) { this._rettFra = null; app.status('Valgte bort punktet'); Kart.tegnRor(); return false; }
    // et punkt i en knute er med i flere rør – det er røret begge klikkene er på, som rettes
    const linje = bygg.linjer.find(l => fra.linjer.includes(l.id) && treff.linjer.includes(l.id));
    if (!linje) {
      app.status(`Det er ikke samme rør – ${navn(fra)} er fortsatt valgt`);
      return false;
    }
    this._rettFra = null;
    // først: er det noe å rette ut? Da settes ingenting inn for ingenting
    if (!(Ror.rettUt(linje, fra.id || fra.p, treff.id || treff.p) || []).length) {
      app.status('Det er ingen punkt mellom de to stedene – klikk lenger fra hverandre');
      Kart.tegnRor();
      return false;
    }
    app.merk('rettet ut rør');
    /* ET KLIKK PÅ STREKEN SETTER INN ET PUNKT DER. Linja skal gå fra og til
       der man klikket, og det er et punkt på røret som holder den der – ellers
       sto røret og knakk mellom stedet og nabopunktet. Høyden ligger på
       streken, som når «Endre rør» setter inn et punkt. */
    let nye = 0;
    const anker = t => {
      if (t.id) return t.id;
      const id = Ror.nyPunktId(r);
      if (!r.retting.nye) r.retting.nye = [];
      r.retting.nye.push({ id, nr: (t.a.nr + t.b.nr) / 2, kode: t.a.kode, o: +t.p.o.toFixed(3), n: +t.p.n.toFixed(3),
        z: +(t.a.z + t.t * (t.b.z - t.a.z)).toFixed(3), paaStrekk: [t.a.id, t.b.id], bundet: true });
      Ror.brukRetting(r);
      nye++;
      return id;
    };
    const ia = anker(fra), ib = anker(treff);
    const ny = Ror.byggLinjer(r, app.P.mal, iFila).linjer
      .find(l => l.punkter.some(p => p.id === ia) && l.punkter.some(p => p.id === ib));
    const flytt = (ny && Ror.rettUt(ny, ia, ib)) || [];
    for (const f of flytt) Ror.flyttTil(r, f.id, f.o, f.n);
    Ror.brukRetting(r);
    const lengst = flytt.length ? Math.max(...flytt.map(f => f.d)) : 0;
    app.status(`Rettet ut ${flytt.length} punkt på ${linje.kode}${nye ? ` og satte inn ${nye === 1 ? 'et nytt punkt' : nye + ' nye punkt'} der du klikket` : ''}`
      + ` – det lengste ble flyttet ${Rapport.tall(lengst, 2)} m. Høydene står. Angre, eller endre punktene i «Endre rør».`);
    return true;
  },

  /**
   * Hva et klikk traff på rørene: et punkt (innen `tol`), ellers et sted på
   * en rørstrek (innen `tol`). Det er ikke alltid et punkt der man vil
   * klikke – før skjedde det ingenting da, og det så ut som om knappen ikke
   * virket.
   * @returns {?{id?:string, p:{o,n,kode,nr?}, linjer:string[], d:number}}
   *   `id` bare når det er et punkt; `p` er punktet eller stedet på streken
   */
  _paaRoret(bygg, u, tol) {
    const avstand = p => Math.hypot(p.o - u.x, p.n - u.y);
    let punkt = null;
    for (const l of bygg.linjer) {
      for (const p of l.punkter) {
        const d = avstand(p);
        if (d <= tol && (!punkt || d < punkt.d)) punkt = { id: p.id, p, d };
      }
    }
    if (punkt) {
      punkt.linjer = bygg.linjer.filter(l => l.punkter.some(q => q.id === punkt.id)).map(l => l.id);
      return punkt;
    }
    let sted = null;
    for (const l of bygg.linjer) {
      for (let k = 1; k < l.punkter.length; k++) {
        const a = l.punkter[k - 1], b = l.punkter[k], dx = b.o - a.o, dy = b.n - a.n, L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((u.x - a.o) * dx + (u.y - a.n) * dy) / L2)) : 0;
        const q = { o: a.o + t * dx, n: a.n + t * dy, kode: l.kode };
        const d = avstand(q);
        /* `s`: hvor langt langs røret stedet er, målt i strekk – Koble bruker den
           til å finne nærmeste ende. `a`, `b` og `t`: strekket stedet ligger
           på – «Rett ut» setter inn et punkt der. */
        if (d <= tol && (!sted || d < sted.d)) sted = { p: q, d, linjer: [l.id], l, s: k - 1 + t, a, b, t };
      }
    }
    return sted;
  },

  /**
   * Punktet det andre klikket i «Koble» traff: det nærmeste punktet innen
   * `tol` – på et rør av hvilken som helst type, enden eller midt på, et
   * enslig punkt, en kum eller en muffe. Traff klikket streken mellom to
   * punkt, er det det nærmeste av de to. Null når klikket ikke traff noe.
   * `ende` sier om punktet er enden av røret (eller et enslig punkt) – da er
   * to rør av samme type ett etterpå.
   */
  _kobleTil(bygg, u, tol) {
    const avstand = p => Math.hypot(p.o - u.x, p.n - u.y);
    let best = null;
    const prov = (p, l, ende) => {
      const d = avstand(p);
      // en ende går foran et punkt midt på når de står på samme sted (en knute)
      if (d <= tol && (!best || d < best.d - 1e-6 || (ende && !best.ende && d <= best.d + 1e-6))) best = { p, l, d, ende };
    };
    for (const l of bygg.linjer) l.punkter.forEach((p, k) => prov(p, l, k === 0 || k === l.punkter.length - 1));
    for (const p of bygg.enslige) prov(p, null, true);
    for (const p of bygg.objekter) prov(p, null, false);
    if (best) return best;
    const t = this._paaRoret(bygg, u, tol);
    if (!t || !t.l) return null;
    const p = t.t <= 0.5 ? t.a : t.b;
    const k = t.l.punkter.indexOf(p);
    return { p, l: t.l, d: avstand(p), ende: k === 0 || k === t.l.punkter.length - 1 };
  },

  /** Et punkt er dratt i «Endre rør». Bare o og n – høyden står. */
  flyttPunkt(id, latlng) {
    const app = this.app, r = app.P.ror;
    const p = r.punkter.find(q => q.id === id);
    if (!p) return;
    const u = Geo.tilUtm(latlng.lat, latlng.lng, r.sone);
    // tilbake der det ble målt (innen en centimeter) er ingen flytting – se Ror.flyttTil
    Ror.flyttTil(r, id, +u.x.toFixed(3), +u.y.toFixed(3));
    Ror.brukRetting(r);
    const fra = Ror.innmalt(p);
    app.status(p.lagtTil ? `Flyttet det nye punktet på ${p.kode}`
      : `${p.kode}, punkt ${p.nr}: flyttet ${Rapport.tall(Math.hypot(fra.o - p.o, fra.n - p.n), 2)} m fra der det ble målt – høyden står`);
    Kart.tegn();
    this.vis();
    app.planlegg(30);
  },

  /**
   * Et klikk på et punkt i «Endre rør»: hva punktet er, og det som kan gjøres
   * med det. Hvert punkt kan få en annen høyde, og hele biten det står på kan
   * heves eller senkes (Ror.settHoyde, Ror.hevSenk). Et nytt punkt kan tas
   * bort; et målt kan slettes, og et flyttet målt punkt kan flyttes tilbake.
   *
   * EN MÅLT HØYDE ENDRES BARE HER, MED EN KNAPP. Det er en retting: målingen
   * står, vises i dialogen og kan settes tilbake.
   */
  punktDialog(id) {
    const app = this.app, r = app.P.ror;
    const p = r.punkter.find(q => q.id === id);
    if (!p) return;
    const boks = document.getElementById('dialog');
    const innhold = document.getElementById('dialoginnhold');
    const lukkeknapp = document.getElementById('dialogLukk');
    const t = (v, d) => Rapport.tall(v, d);
    const fra = Ror.innmalt(p);
    const flyttet = !p.lagtTil && !!p.innmaalt;
    const slettet = !p.lagtTil && r.retting.av.includes(id);
    const nyHoyde = !p.lagtTil && p.maaltZ !== undefined;
    // biten punktet står på: det som står mellom bruddene, slik «Bryt» klippet den
    const bit = slettet ? null : Ror.byggLinjer(r, app.P.mal, q => ({ x: q.o, y: q.n })).linjer
      .find(l => l.punkter.some(q => q.id === id));
    document.getElementById('dialogtittel').textContent = p.lagtTil ? 'Nytt punkt' : `Punkt ${p.nr}`;
    innhold.innerHTML = `
      <p class="notis" style="font-size:13px">${escapeHtml(p.kode)}${p.maaltKode !== undefined ? ` (målt som «${escapeHtml(p.maaltKode)}»)` : ''}${p.lagtTil ? ' · lagt til her, ikke målt' : ' · målt'}
        ${flyttet ? ` · flyttet ${t(Math.hypot(fra.o - p.o, fra.n - p.n), 2)} m fra der det ble målt` : ''}
        ${slettet ? ' · slettet – det er ikke med i røret' : ''}</p>
      <div class="rorinnstilling"><label for="rorPunktZ">Høyde (topp rør)</label>
        <input id="rorPunktZ" class="minitall" type="number" step="0.01" value="${+p.z.toFixed(3)}"> moh</div>
      ${nyHoyde ? `<p class="notis">Målt ${t(fra.z, 3)} moh – ${p.z < fra.z ? 'senket' : 'hevet'} ${t(Math.abs(p.z - fra.z), 3)} m.</p>` : ''}
      ${bit ? `<div class="rorinnstilling"><label for="rorBitDz">Hev/senk hele biten</label>
          <input id="rorBitDz" class="minitall" type="number" step="0.01" placeholder="−0,20"> m
          <button class="knapp" id="rorBitOk">Flytt biten</button></div>
        <p class="notis">Minus senker. Biten er ${escapeHtml(bit.kode)}, ${bit.punkter.length} punkt, ${t(bit.lengde, 1)} m –
          det som står mellom bruddene. Ligger bare en del feil, klipp den først med ✂ Bryt.</p>` : ''}
      <div class="knapperad" style="justify-content:flex-end">
        ${p.lagtTil ? '<button class="knapp" id="rorPunktBort">Ta bort punktet</button>' : ''}
        ${!p.lagtTil && !slettet ? '<button class="knapp" id="rorPunktSlett">Slett punktet</button>' : ''}
        ${slettet ? '<button class="knapp" id="rorPunktIgjen">Ta punktet tilbake</button>' : ''}
        ${flyttet ? '<button class="knapp" id="rorPunktTilbake">Flytt tilbake dit det ble målt</button>' : ''}
        ${nyHoyde ? '<button class="knapp" id="rorPunktMaaltZ">Tilbake til målt høyde</button>' : ''}
        <button class="knapp primaer" id="rorPunktOk">Lagre</button>
      </div>`;
    const gammelLukk = lukkeknapp.onclick;
    const lukk = () => { boks.classList.add('skjult'); lukkeknapp.onclick = gammelLukk; };
    lukkeknapp.onclick = lukk;
    const etter = tekst => { lukk(); Ror.brukRetting(r); app.status(tekst); app.tegnAlt(); app.planlegg(30); };
    const tallFra = felt => (felt ? parseFloat(String(felt.value).replace(/\s/g, '').replace('−', '-').replace(',', '.')) : NaN);
    innhold.querySelector('#rorPunktOk').onclick = () => {
      const z = tallFra(innhold.querySelector('#rorPunktZ'));
      if (!Number.isFinite(z) || Math.abs(z - p.z) < 0.0005) { lukk(); return; }
      app.merk(p.lagtTil ? 'endret høyde på nytt punkt' : 'endret høyde på målt punkt');
      Ror.settHoyde(r, id, z);
      etter(p.lagtTil ? `Det nye punktet på ${p.kode} har nå høyden ${t(z, 3)}`
        : `${p.kode}, punkt ${p.nr}: høyden er nå ${t(z, 3)} – målt ${t(fra.z, 3)}. Angre med Ctrl+Z`);
    };
    const bitOk = innhold.querySelector('#rorBitOk');
    if (bitOk) bitOk.onclick = () => {
      const felt = innhold.querySelector('#rorBitDz');
      const dz = tallFra(felt);
      if (!Number.isFinite(dz) || Math.abs(dz) < 0.0005) { felt.focus(); app.status('Skriv hvor mange meter – minus senker'); return; }
      app.merk(dz < 0 ? 'senket en bit av røret' : 'hevet en bit av røret');
      const n = Ror.hevSenk(r, bit.punkter.map(q => q.id), dz);
      etter(`${bit.kode}: ${n} punkt ${dz < 0 ? 'senket' : 'hevet'} ${t(Math.abs(dz), 3)} m. Angre med Ctrl+Z`);
    };
    const maaltZ = innhold.querySelector('#rorPunktMaaltZ');
    if (maaltZ) maaltZ.onclick = () => {
      app.merk('satte målt høyde tilbake');
      Ror.settHoyde(r, id, fra.z);
      etter(`${p.kode}, punkt ${p.nr} har høyden det ble målt med igjen`);
    };
    const bort = innhold.querySelector('#rorPunktBort');
    if (bort) bort.onclick = () => {
      app.merk('tok bort nytt punkt');
      const ret = r.retting;
      ret.nye = ret.nye.filter(x => x.id !== id);
      // sto punktet i en kjede av koblinger (en forlengelse forlenget), kobles naboene til hverandre
      const naboer = ret.koble.filter(par => par.includes(id)).map(par => par.find(y => y !== id));
      ret.koble = ret.koble.filter(par => !par.includes(id));
      if (naboer.length === 2) ret.koble.push(naboer);
      ret.brudd = ret.brudd.filter(par => !par.includes(id));
      ret.av = ret.av.filter(x => x !== id);
      // et punkt satt inn på en strek til dette, settes inn på strekket dette selv sto på
      for (const x of ret.nye) {
        if (!x.paaStrekk || !x.paaStrekk.includes(id)) continue;
        const annen = x.paaStrekk.find(y => y !== id);
        const erstatt = q && q.paaStrekk ? q.paaStrekk.find(y => y !== annen) : null;
        if (erstatt) x.paaStrekk = x.paaStrekk.map(y => (y === id ? erstatt : y));
        else delete x.paaStrekk;
      }
      etter(`Tok bort det nye punktet på ${p.kode}`);
    };
    /* ET MÅLT PUNKT SLETTES SOM EN RETTING: det tas ut av røret (`retting.av`,
       som «Slå av punkt»), men målingen fra fila står. Da kan det tas tilbake,
       og det kommer ikke inn igjen når en nyere fil importeres. */
    const slett = innhold.querySelector('#rorPunktSlett');
    if (slett) slett.onclick = () => {
      app.merk('slettet punkt');
      if (!r.retting.av.includes(id)) r.retting.av.push(id);
      etter(`${p.kode}, punkt ${p.nr} er slettet – klikk på det for å ta det tilbake, eller angre`);
    };
    const igjen = innhold.querySelector('#rorPunktIgjen');
    if (igjen) igjen.onclick = () => {
      app.merk('tok punkt tilbake');
      r.retting.av = r.retting.av.filter(x => x !== id);
      etter(`${p.kode}, punkt ${p.nr} er med i røret igjen`);
    };
    const tilbake = innhold.querySelector('#rorPunktTilbake');
    if (tilbake) tilbake.onclick = () => {
      app.merk('flyttet punkt tilbake');
      delete r.retting.flytt[id];
      etter(`${p.kode}, punkt ${p.nr} står der det ble målt igjen`);
    };
    boks.classList.remove('skjult');
    const z = innhold.querySelector('#rorPunktZ');
    (z || innhold.querySelector('#rorPunktOk')).focus();
  },

  /** Åpner filvelgeren. `valg` følger med til importen. */
  velgFil(valg) {
    this._valg = valg || {};
    const fil = document.getElementById('rorFil');
    if (fil) fil.click();
  },

  async importerFil(fil, valg) {
    let tekst;
    try { tekst = Ror.dekod(await fil.arrayBuffer()); }
    catch (e) { this._feil('Klarte ikke å lese ' + fil.name + ': ' + e.message); return false; }
    return this.importerTekst(tekst, fil.name, valg);
  },

  /**
   * Flere filer på én gang – valgt sammen eller sluppet sammen på kartet.
   * Én fil går den vanlige veien.
   */
  async importerFiler(filer, valg) {
    const liste = [...(filer || [])];
    if (liste.length === 1) return this.importerFil(liste[0], valg);
    const tekster = [];
    for (const f of liste) {
      if (!/\.(xml|sos|kof)$/i.test(f.name)) { tekster.push({ filnavn: f.name, feil: 'ikke en .xml-, .sos- eller .kof-fil' }); continue; }
      try { tekster.push({ filnavn: f.name, tekst: Ror.dekod(await f.arrayBuffer()) }); }
      catch (e) { tekster.push({ filnavn: f.name, feil: e.message }); }
    }
    return this.importerTekster(tekster, valg);
  },

  /**
   * Flere filer som ÉN import: punktene flettes (se `Ror.slaSammenFiler`), og
   * dialogen kommer én gang. En fil som ikke kan leses, stopper ikke de andre –
   * dialogen sier hvilken og hvorfor.
   *
   * @param {Array<{filnavn, tekst?, feil?}>} tekster
   */
  async importerTekster(tekster, valg = {}, svarUtenDialog) {
    const lest = [], feilFiler = [];
    for (const t of tekster) {
      if (t.feil) { feilFiler.push({ fil: t.filnavn, feil: t.feil }); continue; }
      try {
        const les = Ror.lesFil(t.tekst);
        const kk = Ror.sjekkKoordinater(les.punkter);
        if (kk.melding) throw new Error(kk.melding);
        les.punkter = kk.punkter;
        les.advarsler.utenforUtm = kk.utenfor;
        lest.push({ les, filnavn: t.filnavn });
      } catch (e) { feilFiler.push({ fil: t.filnavn, feil: e.message }); }
    }
    if (!lest.length) {
      this._feil('Ingen av filene kunne leses: ' + feilFiler.map(f => `${f.fil} – ${f.feil}`).join(' · '));
      return false;
    }
    const les = lest.length === 1 ? lest[0].les : Ror.slaSammenFiler(lest);
    les.feilFiler = feilFiler;
    const navn = lest.length === 1 ? lest[0].filnavn : `${lest.length} filer`;
    return this._importer(les, navn, valg, svarUtenDialog, lest[0].filnavn);
  },

  /**
   * Hele importen fra tekst. Egen inngang, så nettlesertesten slipper
   * filvelgeren – den sender `svarUtenDialog` i stedet for å klikke.
   */
  async importerTekst(tekst, filnavn, valg = {}, svarUtenDialog) {
    let les;
    try { les = Ror.lesFil(tekst); }
    catch (e) { this._feil(e.message); return false; }
    const kk = Ror.sjekkKoordinater(les.punkter);
    if (kk.melding) { this._feil(kk.melding); return false; }
    les.punkter = kk.punkter;
    les.advarsler.utenforUtm = kk.utenfor;
    return this._importer(les, filnavn, valg, svarUtenDialog);
  },

  /**
   * Innmålte røranlegg i prosjektet – de punktene kan legges i. Et tegnet
   * anlegg kan ikke få punkt lagt til: de ville havnet i `ror.punkter`, som et
   * tegnet anlegg ikke bruker, og forsvunnet uten et ord. Et Makin-anlegg
   * kan heller ikke (se `_laast`).
   */
  _innmalte() {
    return this.app.P.anlegg.filter(a => a.type === 'ror' && a.ror && !a.ror.plan && !this._laast(a));
  },

  /**
   * PUNKTENE I ET MAKIN-ANLEGG ER LÅST.
   *
   * De byttes bare ut av en ny henting, som gjør anlegget likt Makin. En fil
   * lagt inn ved siden av ville blitt borte uten et ord ved neste trykk på
   * «Hent fra Makin». Derfor er Makin-anlegget aldri et mål for en import –
   * vil brukeren ha en fil inn, er det en kopi (`App.kopierAnlegg`) som får
   * den. Arbeidet oppå punktene – rettinger, kodetabellen, grøftene – er lov.
   */
  _laast(a) {
    return !!(a && a.type === 'ror' && a.ror && !a.ror.plan && a.ror.makin);
  },

  /** Det som er felles for én og flere filer: dialogen og innleggingen. `navnFra` gir navnet på et nytt anlegg. */
  async _importer(les, filnavn, valg, svarUtenDialog, navnFra) {
    const app = this.app;
    const gjett = Ror.gjettSone(les.punkter, les.epsg, this._prosjektpunkter());
    const aktivtRor = app.erRor() && !app.erPlan() ? app.anlegg() : null;
    /* Det aktive anleggets koder gir tolkningen og fargene for koder brukeren
       alt har rettet – men bare kodene i DENNE fila kommer med. Ellers arvet
       et nytt anlegg alle kodene til det gamle, med null punkt hver. Legges
       fila til, beholder anlegget sine egne uansett. */
    const iFila = new Set(les.punkter.map(p => p.kode));
    const koder = Object.fromEntries(Object.entries(Ror.koderFra(les.punkter, aktivtRor ? aktivtRor.ror.koder : null,
      Ror.linjekoder(les.punkter, les.linjer)))
      .filter(([kode]) => iFila.has(kode)));
    const svar = svarUtenDialog
      ? Object.assign({ koder }, svarUtenDialog)
      : await this.dialog(les, filnavn, gjett, koder, aktivtRor, valg);
    if (!svar) { app.status('Importen ble avbrutt'); return false; }
    // kodene i dialogen bygde på det aktive anleggets – et annet mål har sine egne
    svar.kodeGrunnlag = aktivtRor ? aktivtRor.id : null;
    this.leggInn(les, navnFra || filnavn, svar);
    /* Forslagene om samme rør kommer RETT ETTER importen – det er da man vet
       hva som kom inn og husker hvilke maskiner som målte hva. Bare når
       brukeren selv importerte: nettlesertesten svarer uten dialog, og skal
       ikke få en ny boks den ikke vet om. Tidtakeren lar importdialogen lukke
       seg først. */
    if (!svarUtenDialog) setTimeout(() => this.sporOmSammen(), 0);
    return true;
  },

  /**
   * «Kan være samme rør» – forslagene fra `Ror.forslagSammen`, med et svar per
   * par: samme rør, ikke samme, eller vet ikke.
   *
   * INGENTING SLÅS SAMMEN AV SEG SELV. Svaret er brukerens, og «vet ikke» er
   * forvalget: da står forslaget igjen i Rør-fanen til senere. «Senere» lukker
   * uten å røre noe. Alle svarene er ett angresteg.
   *
   * @returns {Promise<boolean>} true når noe ble endret
   */
  sporOmSammen() {
    const app = this.app;
    if (!app || !app.erRor() || app.erPlan()) return Promise.resolve(false);
    const r = app.P.ror;
    const forslag = Ror.forslagSammen(r, Ror.lagTilXY(r.sone, app.sone), app.P.mal.maksAvstand);
    if (!forslag.length) return Promise.resolve(false);
    return new Promise(los => {
      const boks = document.getElementById('dialog');
      const ramme = boks.querySelector('.dialogboks');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      document.getElementById('dialogtittel').textContent = 'Kan være samme rør';
      innhold.innerHTML = `
        <p class="notis">Rørene trekkes bare mellom punkt med samme kode, så et rør målt av flere
          maskiner får hull der koden skifter. Disse kodene ser ut til å høre sammen. Svar på dem du
          vet – resten står igjen i Rør-fanen. Punktene og kodene deres endres ikke, og alt kan angres.</p>
        <ul class="rorforslag rorsporsmal">${forslag.map((f, i) => `<li>
          <span><b>${escapeHtml(f.fra)}</b> → <b>${escapeHtml(f.til)}</b>
            <span class="notis">· ${escapeHtml(f.grunner.join('; '))}</span></span>
          <span class="rorsvar" role="radiogroup" aria-label="${escapeAttr(f.fra + ' og ' + f.til)}">
            <label><input type="radio" name="rs${i}" value="ja"> Samme rør</label>
            <label><input type="radio" name="rs${i}" value="nei"> Ikke samme</label>
            <label><input type="radio" name="rs${i}" value="" checked> Vet ikke</label>
          </span></li>`).join('')}</ul>
        <div class="knapperad" style="justify-content:flex-end">
          <button class="knapp" id="rorSporSenere">Senere</button>
          <button class="knapp primaer" id="rorSporFerdig">Ferdig</button>
        </div>`;
      let avgjort = false;
      const gammelLukk = lukkeknapp.onclick;
      const taste = e => { if (e.key === 'Escape') lukk(false); };
      const lukk = endret => {
        if (avgjort) return;
        avgjort = true;
        boks.classList.add('skjult');
        ramme.classList.remove('bred');
        lukkeknapp.onclick = gammelLukk;
        document.removeEventListener('keydown', taste);
        los(endret);
      };
      lukkeknapp.onclick = () => lukk(false);
      innhold.querySelector('#rorSporSenere').onclick = () => lukk(false);
      innhold.querySelector('#rorSporFerdig').onclick = () => {
        const svar = forslag.map((f, i) => {
          const v = innhold.querySelector(`input[name="rs${i}"]:checked`);
          return { f, svar: v ? v.value : '' };
        }).filter(x => x.svar);
        if (!svar.length) { lukk(false); return; }
        app.merk('svarte på forslag om samme rør');
        let sammen = 0, ikke = 0;
        for (const { f, svar: s } of svar) {
          if (s === 'ja') { if (Ror.slaaSammenKoder(r, f.fra, f.til)) sammen++; }
          else { Ror.ikkeSamme(r, f.fra, f.til); ikke++; }
        }
        app.status(`${sammen} slått sammen, ${ikke} ikke samme rør`
          + (forslag.length > svar.length ? ` – ${forslag.length - svar.length} står igjen i Rør-fanen` : ''));
        app.tegnAlt();
        app.planlegg(30);
        this.vis();
        lukk(true);
      };
      document.addEventListener('keydown', taste);
      ramme.classList.add('bred');
      boks.classList.remove('skjult');
    });
  },

  /** Første punkt i hvert anlegg, i grader – det sonegjettingen måler mot. */
  _prosjektpunkter() {
    const ut = [];
    for (const a of this.app.P.anlegg) {
      if (a.ip && a.ip.length) ut.push({ lat: a.ip[0].lat, lon: a.ip[0].lon });
      if (a.tomt && a.tomt.punkter && a.tomt.punkter.length) ut.push({ lat: a.tomt.punkter[0].lat, lon: a.tomt.punkter[0].lon });
      if (a.ror && a.ror.punkter && a.ror.punkter.length) {
        const [lat, lon] = Ror.tilLatLon(a.ror.punkter[0], a.ror.sone);
        ut.push({ lat, lon });
      }
      // et tegnet anlegg har traseene, ikke målte punkt – sonen til en trase fra fil måles også mot dem
      const t = a.ror && a.ror.plan && a.ror.plan.traseer && a.ror.plan.traseer[0];
      if (t && t.punkter && t.punkter.length) ut.push({ lat: t.punkter[0].lat, lon: t.punkter[0].lon });
    }
    return ut;
  },

  /** En feilmelding der brukeren ser den – ikke bare i statuslinja. «Trase fra fil» har sin egen tittel. */
  _feil(tekst, tittel = 'Rør fra fil') {
    this.app.status('⚠ ' + tekst);
    const boks = document.getElementById('dialog');
    document.getElementById('dialogtittel').textContent = tittel;
    document.getElementById('dialoginnhold').innerHTML =
      `<p class="notis" style="font-size:13px">${escapeHtml(tekst)}</p>
       <div class="knapperad" style="justify-content:flex-end"><button class="knapp primaer" id="rorFeilOk">OK</button></div>`;
    document.getElementById('rorFeilOk').onclick = () => boks.classList.add('skjult');
    boks.classList.remove('skjult');
  },

  /**
   * Dialogen før importen: hva fila inneholder, hvilken sone, hva kodene betyr.
   * @returns {Promise<?{sone, koder, maal}>} null når brukeren avbryter
   */
  dialog(les, filnavn, gjett, koder, aktivtRor, valg = {}) {
    return new Promise(los => {
      const boks = document.getElementById('dialog');
      const ramme = boks.querySelector('.dialogboks');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      document.getElementById('dialogtittel').textContent = 'Rør fra fil';
      const hoppet = Ror.hoppetOver(les.advarsler);
      const antall = {};
      for (const p of les.punkter) antall[p.kode] = (antall[p.kode] || 0) + 1;
      const grunn = {
        fila: 'Oppgitt i fila.',
        prosjektet: 'Valgt fordi punktene da havner ved de andre anleggene i prosjektet.',
        standard: 'Fila sier ikke hvilket koordinatsystem den bruker. Sone 32 er vanligst sør i landet – '
          + 'sjekk at rørene havner riktig i kartet etterpå.'
      }[gjett.grunn];
      const maks = this.app.P && this.app.erRor() ? this.app.P.mal.maksAvstand : Ror.StandardRormal.maksAvstand;
      const flere = les.kilder && les.kilder.length > 1;
      const feilFiler = les.feilFiler || [];
      /* Målene: alle innmålte røranlegg i prosjektet, det aktive først og valgt –
         så kan filene flettes inn i ett anlegg uansett hvilket som er åpent.
         Et Makin-anlegg er ikke med (se `_laast`); står det oppe, er et nytt
         anlegg valgt. */
      const mal = this._innmalte().sort((x, y) => (y === aktivtRor) - (x === aktivtRor));
      const forvalgt = valg.nytt || !aktivtRor || this._laast(aktivtRor) ? 'nytt' : 'leggTil';
      const maalverdi = x => (x === aktivtRor ? 'leggTil' : 'anlegg:' + x.id);
      innhold.innerHTML = `
        <p class="notis">${escapeHtml(filnavn)}${les.program ? ' · ' + escapeHtml(les.program) : ''}${les.dato ? ' · ' + escapeHtml(les.dato) : ''}</p>
        ${flere ? `<ul class="notis rorfiler">${les.kilder.map(k => `<li>${escapeHtml(Ror.kildetekst(k))}</li>`).join('')}</ul>` : ''}
        ${feilFiler.length ? `<p class="raud">Kunne ikke leses: ${feilFiler.map(f => `${escapeHtml(f.fil)} – ${escapeHtml(f.feil)}`).join(' · ')}</p>` : ''}
        <p><b>${les.punkter.length}</b> innmålte punkt i <b>${Object.keys(antall).length}</b> koder.
          ${flere && les.iFlere ? `${les.iFlere} punkt sto i mer enn én fil og er tatt med én gang – kjent igjen på navnet, den nyeste fila gjelder.` : ''}
          ${hoppet.length ? `<span class="raud">Hoppet over: ${hoppet.join(', ')}.</span>` : ''}</p>
        <p class="notis">Punktene er toppen av røret, målt midt over senterlinja – sett ovenfra ligger de
          i senter. Linjene trekkes mellom punkt med samme kode som ligger høyst ${maks} m fra hverandre.</p>
        <div class="rorsone">
          <label for="rorSoneValg">Koordinatsystem</label>
          <select id="rorSoneValg" class="minivalg">${[32, 33, 35].map(s =>
            `<option value="${s}"${s === gjett.sone ? ' selected' : ''}>EUREF89 UTM ${s}</option>`).join('')}</select>
          <span id="rorSonePos" class="notis"></span>
        </div>
        <p class="notis">${grunn}</p>
        ${this.kodetabellHtml(koder, antall)}
        ${mal.length ? `<fieldset class="rormaal"><legend>Hvor skal punktene?</legend>
          ${mal.map(x => `<label><input type="radio" name="rorMaal" value="${escapeAttr(maalverdi(x))}"${
            maalverdi(x) === forvalgt ? ' checked' : ''}>
            Legg til i «${escapeHtml(x.navn || 'Rør')}» – punkt som finnes fra før, kjennes igjen.
            Anlegget er i UTM ${x.ror.sone}; er fila i en annen sone, regnes punktene om dit.</label>`).join('')}
          <label><input type="radio" name="rorMaal" value="nytt"${forvalgt === 'nytt' ? ' checked' : ''}> Nytt røranlegg</label></fieldset>` : ''}
        <div class="knapperad" style="justify-content:flex-end">
          <button class="knapp" id="rorAvbryt">Avbryt</button>
          <button class="knapp primaer" id="rorImporter">Importer</button>
        </div>`;
      const sone = innhold.querySelector('#rorSoneValg');
      const pos = innhold.querySelector('#rorSonePos');
      const midt = les.punkter[Math.floor(les.punkter.length / 2)];
      const komma = v => v.toFixed(4).replace('.', ',');
      const visPos = () => {
        const [lat, lon] = Ror.tilLatLon(midt, +sone.value);
        pos.textContent = `– punktene havner ved ${komma(lat)}° N ${komma(lon)}° Ø`;
      };
      sone.onchange = visPos;
      visPos();
      let avgjort = false;
      const gammelLukk = lukkeknapp.onclick;
      const taste = e => { if (e.key === 'Escape') lukk(null); };
      const lukk = svar => {
        if (avgjort) return;
        avgjort = true;
        boks.classList.add('skjult');
        ramme.classList.remove('bred');
        lukkeknapp.onclick = gammelLukk;
        document.removeEventListener('keydown', taste);
        los(svar);
      };
      lukkeknapp.onclick = () => lukk(null);
      innhold.querySelector('#rorAvbryt').onclick = () => lukk(null);
      innhold.querySelector('#rorImporter').onclick = () => {
        const maal = innhold.querySelector('input[name="rorMaal"]:checked');
        lukk({ sone: +sone.value, koder: this.lesKodetabell(innhold, koder), maal: maal ? maal.value : 'nytt' });
      };
      document.addEventListener('keydown', taste);
      ramme.classList.add('bred');
      boks.classList.remove('skjult');
    });
  },

  /** Tabellen over kodene – den samme i dialogen og i Koder-fanen. `enhet` er det som telles. */
  kodetabellHtml(koder, antall, enhet = 'Punkt', { kobles = true } = {}) {
    const valg = (verdi, liste) => liste.map(([v, t]) =>
      `<option value="${escapeAttr(v)}"${v === verdi ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('');
    const farger = Object.entries(Ror.FARGER);
    // hva et punkt er i SOSI-fila og den andre eksporten – «Ikke i eksporten» for fastmerker og slikt
    /* HVORDAN PUNKTENE KOBLES – se Ror.byggLinjer. Til nærmeste syr rør med
       samme navn sammen når de ligger tett; i målerekkefølge gjør det ikke. */
    const TREKK = [['', 'til nærmeste'], ['rekke', 'i målerekkefølge']];
    const typer = [['', 'Ikke i eksporten']].concat(Object.entries(Ror.PUNKTTYPER).map(([v, t]) => [v, t.navn]));
    const rader = Object.keys(koder).map((kode, i) => {
      const k = koder[kode];
      const id = 'rk' + i;
      return `<tr data-kode="${escapeAttr(kode)}">
        <th scope="row"><span class="rorfarge" style="background:${Farger.ror(k.farge)}" aria-hidden="true"></span>${escapeHtml(kode)}</th>
        <td class="tall">${antall ? (antall[kode] || 0) : ''}</td>
        <td><label class="sr-only" for="${id}f">Tegnes som</label>
          <select id="${id}f" class="minivalg" data-felt="form">${valg(k.form, [['linje', 'Rør'], ['punkt', 'Punkt']])}</select></td>
        <td><label class="sr-only" for="${id}d">Dimensjon i mm</label>
          <input id="${id}d" class="minitall" type="number" min="0" max="3000" step="1" data-felt="dim" value="${escapeAttr(k.dim || '')}">${
            k.form === 'linje' && !k.dim ? ' <span class="raud liten">mangler – ingen grøft</span>' : ''}</td>
        <td><label class="sr-only" for="${id}c">Farge</label>
          <select id="${id}c" class="minivalg" data-felt="farge">${valg(k.farge, farger)}</select></td>
        <td><label class="sr-only" for="${id}v">Ta med ${escapeHtml(kode)}</label>
          <input id="${id}v" type="checkbox" data-felt="vis"${k.vis !== false ? ' checked' : ''}></td>
        <td>${k.form === 'punkt'
          ? `<label class="sr-only" for="${id}t">Type i eksporten</label>
            <select id="${id}t" class="minivalg" data-felt="punkttype">${valg(Ror.punkttypeAv(k, kode), typer)}</select>`
          : '<span class="notis">ledning</span>'}</td>${kobles ? `
        <td>${k.form === 'linje'
          ? `<label class="sr-only" for="${id}k">Hvordan punktene i ${escapeHtml(kode)} kobles</label>
            <select id="${id}k" class="minivalg" data-felt="trekk">${valg(k.trekk === 'rekke' ? 'rekke' : '', TREKK)}</select>`
          : ''}</td>` : ''}
      </tr>`;
    }).join('');
    /* «MARKER ALLE» OG «FJERN ALLE». Skulle man bare ha to rør av tjue, måtte
       man krysse av atten bokser én og én. Knappene setter alle «Med» og sender
       en endring, så Koder-fanen oppdaterer seg som etter et vanlig kryss. */
    const valg2 = Object.keys(koder).length > 1
      ? '<div class="knapperad kodevalg"><button type="button" class="knapp liten" data-kodevalg="alle">Marker alle</button>'
        + '<button type="button" class="knapp liten" data-kodevalg="ingen">Fjern alle</button></div>'
      : '';
    return `${valg2}<table class="rorkoder"><thead><tr><th scope="col">Kode</th><th scope="col">${escapeHtml(enhet)}</th>
      <th scope="col">Tegnes som</th><th scope="col">⌀ mm</th><th scope="col">Farge</th><th scope="col">Med</th>
      <th scope="col" title="Hva punktet er i SOSI-fila og den andre eksporten">I eksporten</th>${kobles
        ? '<th scope="col" title="Til nærmeste: hvert punkt kobles til det nærmeste med samme navn. I målerekkefølge: bare til punktet som ble målt før og etter – for fiber og trekkerør som ligger tett med samme navn.">Kobles</th>' : ''}
      </tr></thead><tbody>${rader}</tbody></table>`;
  },

  /** Det brukeren har valgt i kodetabellen, som en ny kodetabell. */
  lesKodetabell(rot, koder) {
    const ut = {};
    // grøfte- og plantabellen har også klassen rorkoder for stilens skyld – radene deres er ikke koder
    for (const tr of rot.querySelectorAll('table.rorkoder:not(.groftkoder):not(.plankoder) tr[data-kode]')) {
      const kode = tr.dataset.kode;
      const k = Object.assign({}, koder[kode]);
      const f = felt => tr.querySelector(`[data-felt="${felt}"]`);
      k.form = f('form').value === 'punkt' ? 'punkt' : 'linje';
      k.dim = Ror.dimensjon(f('dim').value);       // samme grense som når prosjektet åpnes
      k.farge = f('farge').value;
      k.vis = f('vis').checked;
      // bare punktene har typen i tabellen – en ledning beholder den den hadde
      if (f('punkttype')) k.punkttype = f('punkttype').value;
      // bare ledningene har kolonnen «Kobles» – i målerekkefølge, eller til nærmeste (ingenting lagret)
      if (f('trekk')) { if (f('trekk').value === 'rekke') k.trekk = 'rekke'; else delete k.trekk; }
      ut[kode] = k;
    }
    return ut;
  },

  /** Legger punktene inn – i et nytt anlegg, eller i det aktive. */
  leggInn(les, filnavn, svar) {
    const app = this.app, P = app.P;
    app.merk('importerte rør');
    const importert = new Date().toISOString();
    // flere filer: én kilde per fil, så rapporten viser hver av dem
    const kilder = les.kilder && les.kilder.length
      ? les.kilder.map(k => Object.assign({}, k, { importert }))
      : [{ fil: filnavn, program: les.program, dato: les.dato, importert, antall: les.punkter.length }];
    const innmalt = x => x && x.type === 'ror' && x.ror && !x.ror.plan;
    let a = null;
    if (svar.maal === 'leggTil' && innmalt(app.anlegg())) a = app.anlegg();
    else if (String(svar.maal || '').startsWith('anlegg:')) {
      const id = svar.maal.slice('anlegg:'.length);
      a = P.anlegg.find(x => String(x.id) === id && innmalt(x)) || null;
    }
    /* Et Makin-anlegg tar ikke imot filer (se `_laast`). Dialogen viser det
       aldri som mål, men et svar kan komme andre veier – da blir det et nytt
       anlegg, og statuslinja sier hvorfor. */
    let sperret = null;
    if (this._laast(a)) { sperret = a; a = null; }
    let melding;
    if (a) {
      /* DE NYE PUNKTENE REGNES OM TIL ANLEGGETS SONE – IKKE OMVENDT.
         Her sto `a.ror.sone = svar.sone`. Var den nye fila i en annen sone,
         ble hele anlegget tolket i den: de gamle punktene flyttet seg flere
         hundre kilometer, og det nye havnet 352 km fra der det var målt. */
      const fra = svar.sone, til = a.ror.sone;
      const iAnlegget = Ror.lagTilXY(fra, til);
      const nye = fra === til ? les.punkter : les.punkter.map(p => {
        const q = iAnlegget(p);
        return Object.assign({}, p, { o: +q.x.toFixed(3), n: +q.y.toFixed(3) });
      });
      const sam = Ror.slaSammen(a.ror.punkter, nye);
      a.ror.punkter = sam.punkter;
      Ror.brukRetting(a.ror);
      // linjene fila har målt (Leica iCON) – de nye legges til, de som finnes står
      a.ror.filLinjer = Ror.flettLinjer(a.ror.filLinjer, les.linjer);
      /* Kodene i dialogen bygde på det aktive anleggets. Er målet et annet,
         beholder det sine egne – bare nye koder kommer til. */
      a.ror.koder = a.id === svar.kodeGrunnlag
        ? Object.assign({}, a.ror.koder, svar.koder)
        : Object.assign({}, svar.koder, a.ror.koder);
      // punktene står ikke lenger slik de var i fila – det skal stå et sted
      for (const kilde of kilder) {
        // en fil som alt var regnet om ved flettingen, står fortsatt fra sin egen sone
        if (fra !== til) kilde.regnetOm = { fra: kilde.regnetOm ? kilde.regnetOm.fra : fra, til };
        a.ror.kilder.push(kilde);
      }
      melding = `${sam.nye} nye punkt, ${sam.kjente} fantes fra før`
        + (sam.endret ? `, ${sam.endret} med nye tall` : '')
        + (fra !== til ? ` – regnet om fra UTM ${fra} til anleggets UTM ${til}` : '');
    } else {
      const navn = this._ledigNavn(Ror.navnFraFil(filnavn));
      a = app.nyttAnlegg('ror', navn);
      a.ror.sone = svar.sone;
      a.ror.punkter = les.punkter.map(p => Object.assign({}, p));
      a.ror.filLinjer = Ror.flettLinjer([], les.linjer);
      a.ror.koder = svar.koder;
      a.ror.kilder = kilder;
      /* ET NYTT PROSJEKT SOM IKKE HAR BESTEMT SEG, OG DER DET ENE ANLEGGET ER
         TOMT: bytt det ut i stedet for å legge et nytt ved siden av. Samme
         regel som `velgAnleggstype` – ellers ville et ferskt prosjekt med rør
         hatt en tom veg liggende foran seg i lista. */
      const na = app.anlegg();
      const tomt = na && !app._harGeometri(na);
      if (P.ubestemt && tomt) { a.id = na.id; P.anlegg[P.anlegg.indexOf(na)] = a; }
      else P.anlegg.push(a);
      melding = `${les.punkter.length} punkt importert som «${navn}»`
        + (sperret ? ` – punktene i «${sperret.navn || 'Rør'}» kommer fra Makin og tar ikke imot filer` : '');
    }
    delete P.ubestemt;
    this.valgt = null;
    if (P.aktivt !== a.id) {
      /* Byttet er en del av importen, ikke en egen ting å angre. */
      app._ikkeMerk = true;
      try { app.byttAnlegg(a.id); } finally { app._ikkeMerk = false; }
    } else {
      app._terrengnokkel = '';
      app.resultat = null;
      app.visAnleggsvelger();
      app.malTilSkjema();
      app.tegnAlt();
      app.planlegg(30);
    }
    app.visAnleggsvalg();
    /* «Ny» setter kartet i tegnemodus, og byttet over gjør ikke noe med det
       når anlegget ble byttet ut på samme plass. Ble det stående, var neste
       klikk i kartet et vegpunkt. */
    Kart.settModus('rediger');
    if (Kart.zoomTilRor) Kart.zoomTilRor();
    const utenfor = les.advarsler && les.advarsler.utenforUtm;
    app.status(melding + (utenfor ? ` · ${utenfor} punkt utenfor UTM i Norge ble hoppet over` : ''));
  },

  /** «VA Prøvefelt», eller «VA Prøvefelt 2» om navnet er tatt – se App.dopAnlegg. */
  _ledigNavn(navn) {
    const P = this.app.P;
    if (!P.anlegg.some(a => (a.navn || a.type) === navn)) return navn;
    let n = 2;
    while (P.anlegg.some(a => (a.navn || a.type) === navn + ' ' + n)) n++;
    return navn + ' ' + n;
  },

  /**
   * Rørfanen, Koder-fanen og velgeren over profilen.
   *
   * Linjene bygges av dataene her og nå, som i kartet – fanen skal ikke stå
   * tom mens terrenget lastes, og en retting skal synes med en gang.
   * Resultatet gir tallene der det har en profil for røret.
   */
  vis() {
    const app = this.app;
    if (!app || !app.erRor()) return;
    const r = app.P.ror;
    const res = app.resultat && app.resultat.type === 'ror' ? app.resultat : null;
    const bygg = app.byggRor();
    if (this._valgtAnlegg !== app.P.aktivt) { this._valgtAnlegg = app.P.aktivt; this._valgtePunkter = null; }
    if (!bygg.linjer.some(l => l.id === this.valgt)) this.valgt = this._etterfolger(bygg.linjer);
    this._linjer = bygg.linjer;
    this._huskValgt();
    this._fyllVelger(bygg.linjer, res);
    this._fyllFane(r, bygg, res);
    this._fyllKoder(r);
    // står forklaringen oppe, skal den vise kodene i dette anlegget – ikke forrige
    if (document.querySelector('.fane.aktiv[data-fane="forklaring"]')) Forklaring.vis(app);
  },

  /**
   * Røret som tar over når det valgte ikke finnes lenger.
   *
   * Et brudd, en kobling eller et endepunkt slått av gir røret nye ender, og
   * dermed ny id. Valget hoppet da til det lengste røret i anlegget – 180 PE
   * i prøven – i stedet for å bli på røret man jobbet med. Nå tar det som har
   * flest punkt felles med det som var valgt, over.
   */
  _etterfolger(linjer) {
    const forrige = this._valgtePunkter;
    let best = null, flest = 0;
    if (forrige) {
      for (const l of linjer) {
        let n = 0;
        for (const p of l.punkter) if (forrige.has(p.id)) n++;
        if (n > flest) { best = l; flest = n; }
      }
    }
    if (!best) best = linjer.slice().sort((a, b) => b.lengde - a.lengde)[0];
    return best ? best.id : null;
  },

  /** Punktene i det valgte røret – det `_etterfolger` kjenner det igjen på. */
  _huskValgt() {
    const l = (this._linjer || []).find(x => x.id === this.valgt);
    this._valgtePunkter = l ? new Set(l.punkter.map(p => p.id)) : null;
  },

  /**
   * Velger et rør: kartet framhever det, profilen og 3D viser det.
   * `visIKart`: kartet flyttes også dit – når røret velges i velgeren, med
   * ◀ ▶ eller i lista. Klikkes det på i kartet, står kartet: der ser man det.
   */
  velgLinje(id, { visIKart = false } = {}) {
    this.valgt = id;
    if (visIKart) Kart.visRor(id);
    this._huskValgt();
    const v = document.getElementById('ror_velg');
    if (v && v.value !== id) v.value = id;
    for (const b of document.querySelectorAll('#rorInnhold [data-linje]')) {
      b.classList.toggle('aktiv', b.dataset.linje === id);
    }
    Kart.tegnRor();
    if (typeof Rorprofil !== 'undefined') Rorprofil.tegn();
    if (typeof Ror3d !== 'undefined' && Ror3d.aktiv) Ror3d.tegn();
  },

  /** ◀ og ▶ – går rundt i lista. */
  blaa(retning) {
    const v = document.getElementById('ror_velg');
    if (!v || !v.options.length) return;
    const i = Math.max(0, [...v.options].findIndex(o => o.value === this.valgt));
    const n = v.options.length;
    this.velgLinje(v.options[(i + retning + n) % n].value, { visIKart: true });
  },

  _navn(l, res) {
    const bf = (res && res.bakkefaktor) || 1;
    return `${l.kode} · ${Rapport.tall(l.lengde * bf, 0)} m`;
  },

  _fyllVelger(linjer, res) {
    const v = document.getElementById('ror_velg');
    if (!v) return;
    v.innerHTML = linjer.map(l =>
      `<option value="${escapeAttr(l.id)}">${escapeHtml(this._navn(l, res))}</option>`).join('');
    if (this.valgt) v.value = this.valgt;
  },

  _fyllFane(r, bygg, res) {
    const e = document.getElementById('rorInnhold');
    if (!e) return;
    if (r.plan) { RorPlanUI.fyllFane(e, r, bygg, res); return; }
    const app = this.app;
    const t = (v, d = 0) => Rapport.tall(v, d);
    const bf = (res && res.bakkefaktor) || 1;
    const kode = k => r.koder[k] || Ror.tolkKode(k);
    const s = res ? Ror.sammendrag(res) : null;
    const broer = (bygg && bygg.broer) || [];
    const grupper = new Map();
    for (const l of bygg.linjer) {
      if (!grupper.has(l.kode)) grupper.set(l.kode, []);
      grupper.get(l.kode).push(l);
    }
    let liste = '';
    for (const [k, linjer] of grupper) {
      const kd = kode(k);
      const sum = linjer.reduce((a, l) => a + l.lengde * bf, 0);
      liste += `<div class="rorgruppe"><div class="rorkode"><span class="rorfarge" style="background:${Farger.ror(kd.farge)}" aria-hidden="true"></span>`
        + `<b>${escapeHtml(k)}</b><span class="notis">${kd.dim ? '⌀' + kd.dim + ' · ' : ''}${t(sum)} m</span></div>`;
      linjer.forEach((l, i) => {
        const pr = res && res.profiler.get(l.id);
        const gr = res && res.groft && res.groft.perLinje.get(l.id);
        liste += `<button class="rorlinje${l.id === this.valgt ? ' aktiv' : ''}" data-linje="${escapeAttr(l.id)}">`
          + `${linjer.length > 1 ? (i + 1) + '. ' : ''}${t(l.lengde * bf, 1)} m · ${l.punkter.length} punkt`
          + (pr ? ` · overdekning ${Ror.spenn(pr.minOverdekning, pr.maksOverdekning, v => t(v, 2))} m` : '')
          + (gr ? ` · graving ${t(gr.gravingLos + gr.sprengning)} m³` : '') + '</button>';
      });
      liste += '</div>';
    }
    const merknader = (res ? res.merknader : []).map(m => `<li>${escapeHtml(m.tekst)}</li>`).join('');
    const kilder = r.kilder.map(k => escapeHtml(Ror.kildetekst(k))).join('<br>');
    const forslag = this._forslag(r);
    const vist = forslag.slice(0, 8);
    const alias = Object.keys(r.alias || {});
    const forslagHtml = (vist.length ? `<h3>Kan være samme rør</h3>
      <p class="notis">Rørene trekkes bare mellom punkt med samme kode, så et rør stopper der koden
        skifter. Disse kodene ser ut til å høre sammen. Slå sammen der det stemmer – punktene og
        kodene deres endres ikke, og det kan skilles igjen.</p>
      <ul class="rorforslag">${vist.map((f, i) => `<li><span><b>${escapeHtml(f.fra)}</b> → <b>${escapeHtml(f.til)}</b>
        <span class="notis">· ${escapeHtml(f.grunner.join('; '))}</span></span>
        <span class="knapperad"><button class="knapp liten" data-sammen="${i}">Slå sammen</button>
        <button class="knapp liten" data-ikkesamme="${i}">Ikke samme rør</button></span></li>`).join('')}</ul>
      ${forslag.length > vist.length ? `<p class="notis">… og ${forslag.length - vist.length} til – de kommer når du har svart på disse.</p>` : ''}` : '')
      + (alias.length ? `<h3>Slått sammen</h3><ul class="rorforslag">${alias.map(fra => `<li><span>${escapeHtml(fra)}
        tegnes som <b>${escapeHtml(Ror.kanonisk(r, fra))}</b></span>
        <button class="knapp liten" data-skill="${escapeAttr(fra)}">Skill</button></li>`).join('')}</ul>` : '');
    const ret = r.retting;
    const laast = this._laast(app.anlegg());
    /* En kopi av dette Makin-anlegget finnes: det skal stå her at det ikke
       telles, ellers lurer man på hvorfor rørene mangler i rapporten. */
    const ikkeTalt = laast && !app.telles(app.anlegg());
    const kopien = ikkeTalt ? app.kopienAv(app.anlegg()) : null;
    e.innerHTML = `
      <h3>${escapeHtml(app.anlegg().navn || 'Rør')}</h3>
      <p class="notis">${kilder || 'Ingen fil importert ennå.'}</p>
      ${r.makin && typeof MakinUI !== 'undefined' ? MakinUI.faneHtml(r) : ''}
      ${ikkeTalt ? `<p class="notis">${kopien.ror.kopiAv === app.P.aktivt
        ? 'Det finnes en kopi av dette anlegget. Kopien'
        : `Dette anlegget er slått sammen inn i «${escapeHtml(kopien.navn || 'Rør')}». Det`} telles i rapporten, avviket og
        kryssingen – dette anlegget telles ikke, men står i kartet og kan hentes på nytt.</p>` : ''}
      ${this._innmalteRor() >= 2 ? `<p class="notis">Det er ${this._innmalteRor()} innmålte røranlegg i prosjektet. Verktøyene i
        kartet virker bare på det som er oppe – slått sammen blir de ett, og du kan koble rør fra alle.</p>
        <div class="knapperad"><button class="knapp" id="rorSlaSammenAnlegg">Slå sammen røranleggene</button></div>` : ''}
      ${s ? `<div class="sumrad"><span>Rør</span><span class="verdi">${s.antall} · ${t(s.lengde)} m</span></div>
      <div class="sumrad"><span>Overdekning</span><span class="verdi">${Ror.spenn(s.minOd, s.maksOd, v => t(v, 2))} m</span></div>` : ''}
      <h3>Rørene</h3>
      <div class="rorliste">${liste || '<p class="tomtekst">Ingen rør – sjekk kodene og maks avstand.</p>'}</div>
      ${forslagHtml}
      ${merknader ? `<h3>Merknader</h3><ul class="rormerknader">${merknader}</ul>` : ''}
      ${GroftUI.html(r, res)}
      <h3>Innstillinger</h3>
      <div class="rorinnstilling"><label for="rorSoneFane">Koordinatsystem i fila</label>
        <select id="rorSoneFane" class="minivalg">${[32, 33, 35].map(z =>
          `<option value="${z}"${z === r.sone ? ' selected' : ''}>EUREF89 UTM ${z}</option>`).join('')}</select></div>
      <div class="rorinnstilling"><label for="rorMaksAvstand">Største avstand mellom punkt på samme rør</label>
        <input id="rorMaksAvstand" class="minitall" type="number" min="5" max="200" step="1" value="${app.P.mal.maksAvstand}"> m</div>
      <div class="rorinnstilling"><label><input type="checkbox" id="rorMuffeBro"${app.P.mal.muffeBro ? ' checked' : ''}>
        Muffer og bend binder rørene sammen</label></div>
      <p class="notis">${app.P.mal.muffeBro
        ? (broer.length
          ? `${broer.length} punkt binder ${broer.length === 1 ? 'et hull' : 'hull'}: ${broer.slice(0, 6).map(b => `«${escapeHtml(b.kode)}» på «${escapeHtml(b.ror)}»`).join(', ')}${broer.length > 6 ? ' …' : ''}. Sjekk dem i kartet.`
          : 'Ingen muffe eller bend står i et hull i dette anlegget.')
        : 'En muffe eller et bend som er målt som eget punkt midt i et hull, blir et punkt på røret – når systemet og dimensjonen passer, og bare der det binder to biter sammen.'}</p>
      <h3>Retting</h3>
      <p class="notis">Slått av: ${ret.av.length} punkt · brudd: ${ret.brudd.length} · koblinger: ${ret.koble.length}
        · flyttet: ${Object.keys(ret.flytt || {}).length} punkt · lagt til: ${(ret.nye || []).length} punkt
        · nytt navn: ${Object.keys(ret.navn || {}).length} punkt.
        Bruk knappene i kartet for å rette – med «Endre rør» drar du punktene, og et klikk på røret setter inn et nytt.
        Har en bit fått feil navn, klipp den ut med «Bryt» og gi den riktig med «Gi navn».</p>
      ${laast ? `<p class="notis">Punktene kommer fra Makin og byttes bare ut av «Hent fra Makin». Skal en annen
        fil inn, eller vil du ha et øyeblikksbilde som står stille, lag en kopi – den er et vanlig røranlegg.</p>` : ''}
      <div class="knapperad">
        <button class="knapp" id="rorTilbakestill"${ret.av.length + ret.brudd.length + ret.koble.length
          + Object.keys(ret.flytt || {}).length + (ret.nye || []).length + Object.keys(ret.navn || {}).length ? '' : ' disabled'}>Tilbakestill rettinger</button>
        ${laast ? '<button class="knapp" id="makinFaneKopi">Lag en kopi</button>'
          : '<button class="knapp" id="rorImportNy">Importer nyere fil…</button>'}
      </div>`;
    GroftUI.koble(e);
    if (r.makin && typeof MakinUI !== 'undefined') MakinUI.kobleFane(e);
    for (const b of e.querySelectorAll('[data-linje]')) b.onclick = () => this.velgLinje(b.dataset.linje, { visIKart: true });
    e.querySelector('#rorSoneFane').onchange = ev => {
      app.merk('endret koordinatsystem');
      r.sone = +ev.target.value;
      app._terrengnokkel = '';
      app.tegnAlt();
      app.planlegg(30);
      if (Kart.zoomTilRor) Kart.zoomTilRor();
    };
    e.querySelector('#rorMaksAvstand').onchange = ev => {
      const v = parseFloat(ev.target.value);
      if (!(v >= 5 && v <= 200)) { ev.target.value = app.P.mal.maksAvstand; return; }
      app.merk('endret maks avstand');
      app.P.mal.maksAvstand = v;
      app.tegnAlt();
      app.planlegg(30);
    };
    e.querySelector('#rorMuffeBro').onchange = ev => {
      app.merk(ev.target.checked ? 'muffer binder rørene' : 'muffer binder ikke rørene');
      app.P.mal.muffeBro = ev.target.checked;
      app.tegnAlt();
      app.planlegg(30);
    };
    e.querySelector('#rorTilbakestill').onclick = async () => {
      if (!await app.bekreft('Ta bort alle rettingene? Punktene som er slått av kommer tilbake, '
        + 'brudd og koblinger forsvinner, flyttede punkt går tilbake dit de ble målt, punktene du har lagt til forsvinner, '
        + 'og punkt med nytt navn får navnet de ble målt med – men du kan angre etterpå.', 'Tilbakestill')) return;
      app.merk('tilbakestilte rettinger');
      r.retting = Ror.nyRetting();
      Ror.brukRetting(r);
      app.tegnAlt();
      app.planlegg(30);
    };
    // på et Makin-anlegg står «Lag en kopi» der «Importer nyere fil» ellers står
    const nyFil = e.querySelector('#rorImportNy');
    if (nyFil) nyFil.onclick = () => this.velgFil({});
    const kopi = e.querySelector('#makinFaneKopi');
    if (kopi) kopi.onclick = () => app.kopierAnlegg(app.P.aktivt);
    const sammen = e.querySelector('#rorSlaSammenAnlegg');
    if (sammen) sammen.onclick = () => app.slaSammenRor();
    const etter =() => { app.tegnAlt(); app.planlegg(30); this.vis(); };
    for (const b of e.querySelectorAll('[data-sammen]')) {
      b.onclick = () => {
        const f = vist[+b.dataset.sammen];
        if (!f) return;
        app.merk(`slo sammen ${f.fra} med ${f.til}`);
        Ror.slaaSammenKoder(r, f.fra, f.til);
        app.status(`«${f.fra}» tegnes nå som «${f.til}» – Skill under «Slått sammen» eller angre`);
        etter();
      };
    }
    for (const b of e.querySelectorAll('[data-ikkesamme]')) {
      b.onclick = () => {
        const f = vist[+b.dataset.ikkesamme];
        if (!f) return;
        app.merk('ikke samme rør');
        Ror.ikkeSamme(r, f.fra, f.til);
        this.vis();
      };
    }
    for (const b of e.querySelectorAll('[data-skill]')) {
      b.onclick = () => {
        app.merk(`skilte ${b.dataset.skill}`);
        Ror.skillKode(r, b.dataset.skill);
        etter();
      };
    }
  },

  /**
   * Forslagene om samme rør, regnet bare når noe de bygger på har endret seg –
   * fanen tegnes ofte, og forslagene ser på hvert par av koder.
   */
  _forslag(r) {
    if (r.plan) return [];
    const app = this.app;
    const nokkel = [r.punkter.length, r.sone, app.sone, app.P.mal.maksAvstand, JSON.stringify(r.alias || {}),
      JSON.stringify(r.ikkeSamme || []), JSON.stringify(r.retting || {}), JSON.stringify(r.koder || {})].join('#');
    if (this._forslagFor !== r || this._forslagNokkel !== nokkel) {
      this._forslagFor = r;
      this._forslagNokkel = nokkel;
      this._forslagBuffer = Ror.forslagSammen(r, Ror.lagTilXY(r.sone, app.sone), app.P.mal.maksAvstand);
    }
    return this._forslagBuffer;
  },

  _fyllKoder(r) {
    const e = document.getElementById('rorKoder');
    if (!e) return;
    // et tegnet anlegg teller rør per kode, et innmålt punkt
    const antall = {};
    if (r.plan) for (const x of r.plan.ror) antall[x.kode] = (antall[x.kode] || 0) + 1;
    else for (const p of r.punkter) antall[p.kode] = (antall[p.kode] || 0) + 1;
    e.innerHTML = `<p class="notis">Hva hver kode${r.plan ? '' : ' i fila'} betyr. Endringene gjelder med en gang, og kan angres.</p>`
      // tabellen er bredere enn sidepanelet – da ruller den, ikke hele panelet
      + `<div class="tabellrull">${this.kodetabellHtml(r.koder, antall, r.plan ? 'Rør' : 'Punkt', { kobles: !r.plan })}</div>`
      // grøfta og planreglene per kode betyr ingenting for en skisse, som ikke har høyder
      + (r.plan && r.plan.skisse ? '' : GroftUI.kodeHtml(r.koder))
      + (r.plan && !r.plan.skisse ? RorPlanUI.kodeHtml(r.koder) : '');
    e.onchange = ev => {
      const t = ev && ev.target && ev.target.closest ? ev.target : null;
      if (t && t.closest('table.groftkoder')) { GroftUI.endreKode(t); return; }
      if (t && t.closest('table.plankoder')) { RorPlanUI.endreKode(t); return; }
      this.app.merk('endret kode');
      r.koder = this.lesKodetabell(e, r.koder);
      this.app.tegnAlt();
      this.app.planlegg(30);
    };
  }
};
