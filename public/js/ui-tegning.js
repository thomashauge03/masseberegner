'use strict';
/**
 * Tegningene i kartet: panelet, å åpne en PDF, og A – Omtrent, så dra,
 * B – To punkter og C – Automatisk.
 *
 * TEGNINGEN ER EN SIKTEPINNE. Den endrer aldri høyder, masser eller noe annet
 * i beregningen – den er et bilde over kartet, og alt her handler om hvor
 * bildet ligger.
 *
 * `App.P.tegninger[]` har opplysningene om hver tegning (se Task 5), pluss
 * `omtrentFra` ('eiendom'|'stedsnavn'|'kart'|'dratt'), `hode` (det som ble
 * lest fra tegningshodet) og `eiendom` (bbox i grader når eiendommen ble
 * funnet). Bytene ligger i Tegningslager. `tegninger` her er det som bare
 * finnes mens siden er oppe: Map(id → {meta, lag, doc, bilde, modus, melding,
 * mangler, side}). `bilde` er `{url, bredde, hoyde}`: én blob-url per tegning,
 * brukt av både laget og lupa i B. Lerretet den ble laget av, gis tilbake med
 * en gang; C tegner det den trenger på nytt fra `doc`. Alt dette gis tilbake
 * med `_frigjor` når tegningen tas ut (Slett, et annet prosjekt, ny fil).
 *
 * Bytene i Tegningslager slettes ikke når tegningen slettes (da ville Angre
 * mistet PDF-en). `ryddLager` tar dem som ingen bruker lenger, når programmet
 * starter og når et prosjekt åpnes.
 *
 * Alt som endrer en tegning går om `App.merk` (angre og «ulagret») og
 * `planleggAutolagring`, som alle andre endringer. Angre bytter ut hele `P`;
 * derfor slås opplysningene alltid opp i `App.P` med id, og `vis(P)` bruker
 * lagene som alt er tegnet om igjen.
 */
const TegningUI = {
  app: null,
  tegninger: new Map(),
  /** Løses når `vis` er ferdig med å lese og tegne tegningene. */
  klar: Promise.resolve(),
  _melding: '',
  _sidevalg: null,
  _velgFor: null,
  _visNr: 0,

  KILDE: { eiendom: 'eiendommen', stedsnavn: 'stedsnavnet', kart: 'midten av kartet', dratt: 'der du dro den', punkter: 'to punkter' },
  /** B: tilstanden mens de fire punktene klikkes (null ellers). */
  _b: null,
  /** C: søket som går, `{id, worker, avbryt}` (null ellers). Ett søk om gangen. */
  _c: null,
  /** Prøvene kan sprøyte inn kartdata: `async (bboxGrader) => ({veger, bygninger})`. null: TegningKart. */
  _kartdata: null,
  /** Omtrentlige plasseringer C kan lete ut fra. Midten av kartet teller aldri. */
  C_KILDER: ['eiendom', 'stedsnavn', 'dratt', 'punkter'],

  init(app) {
    this.app = app;
    const knapp = document.getElementById('tegningknapp');
    const fil = document.getElementById('tegningFil');
    if (!knapp || !fil) return;
    knapp.onclick = () => { this._velgFor = null; fil.click(); };
    const vis = document.getElementById('tegningvis');
    if (vis) vis.onclick = () => {
      if (typeof Kart !== 'undefined' && Kart._lukkLagvelger) Kart._lukkLagvelger();
      this.visPanel();
    };
    fil.onchange = async () => {
      const f = fil.files && fil.files[0];
      const id = this._velgFor;
      this._velgFor = null;
      fil.value = '';
      if (!f) return;
      if (typeof Kart !== 'undefined' && Kart._lukkLagvelger) Kart._lukkLagvelger();
      if (id) await this.velgPaaNytt(id, f);
      else await this.apneFil(f);
    };
    this.tegnPanel();
  },

  _meta(id) {
    const P = this.app && this.app.P;
    const m = ((P && P.tegninger) || []).find(t => t.id === id) || null;
    const e = this.tegninger.get(id);
    if (e && m) e.meta = m;
    return m;
  },

  /** Etter en endring: «ulagret»-merket og autolagringen, som for alt annet. */
  _lagret() {
    this.app.visLagretMerke();
    this.app.planleggAutolagring();
  },

  _meld(t) {
    this._melding = t || '';
    if (t) this.app.status(t);
    this.tegnPanel();
  },

  /*
   * PANELET KAN LUKKES.
   * Det dekket et godt stykke av kartet så lenge det fantes en tegning.
   * Lukket blir tegningen liggende som den er; bare A slås av, så musa går
   * til kartet. «Vis tegningene» i kartlagsmenyen åpner det igjen. Det
   * åpnes også av seg selv når noe trenger svar: en ny fil, en melding, et
   * sidevalg, eller mens B og C holder på.
   */
  lukkPanel() {
    this._lukket = true;
    this.avsluttA();
    this.tegnPanel();
  },

  visPanel() {
    this._lukket = false;
    this.tegnPanel();
  },

  async apneFil(fil) {
    this._lukket = false;
    this._meld('');
    let bytes, doc, sider;
    try {
      bytes = new Uint8Array(await fil.arrayBuffer());
      ({ doc, sider } = await TegningPdf.apne(bytes));
    } catch (e) {
      this._meld(e.message);
      return null;
    }
    let side = 1;
    if (sider > 1) {
      side = await this._velgSide(sider, fil.name);
      if (!side) { TegningPdf.slipp(doc); return null; }
    }
    let hode, skjul, t, bilde;
    try {
      hode = Tegning.lesHode(await TegningPdf.tekster(doc, side));
      skjul = TegningPdf.velgLag(await TegningPdf.lagnavn(doc)).skjul;
      t = await TegningPdf.tegn(doc, side, { skjul });
      bilde = await this._tilBilde(t.lerret);
    } catch (e) {
      TegningPdf.slipp(doc);
      this._meld('Klarte ikke lese tegningen: ' + e.message);
      return null;
    }
    const id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const meta = {
      id, navn: fil.name, storrelse: fil.size, side, synlig: true, opasitet: 0.6, skjulteLag: skjul,
      bredde: t.bredde, hoyde: t.hoyde, plassering: null, malestokk: hode.malestokk, kvalitet: null,
      omtrentFra: null, hode
    };
    let melding = '';
    try { await Tegningslager.lagre(id, bytes); }
    catch (e) { melding = 'Fila ble ikke lagret i nettleseren – velg den på nytt neste gang prosjektet åpnes'; }
    const P = this.app.P;
    this.app.merk('ny tegning');
    if (!Array.isArray(P.tegninger)) P.tegninger = [];
    P.tegninger.push(meta);
    this.tegninger.set(id, { meta, lag: null, doc, bilde, modus: null, melding, mangler: false, side });
    /* A slås ikke på av seg selv (knapper, ikke automatikk): tegningen ligger
       omtrent på plass, og klikkene går til kartet til brukeren trykker A. */
    await this.plasserOmtrent(id, true);
    this._lagret();
    return meta;
  },

  /**
   * Lerretet som ett bilde (blob-url), og lerretet gis tilbake med en gang: et
   * lerret på 4096 px er rundt 47 MB, og det trengs ikke etter dette.
   */
  async _tilBilde(lerret) {
    const bredde = lerret.width, hoyde = lerret.height;
    let url = null;
    try {
      const blob = await new Promise(los => lerret.toBlob(los, 'image/png'));
      if (blob) url = URL.createObjectURL(blob);
    } catch (e) { url = null; }
    if (!url) url = lerret.toDataURL('image/png');
    lerret.width = lerret.height = 0;
    return { url, bredde, hoyde };
  },

  /** Gir tilbake det en tegning holder mens siden er oppe: laget, bildet og PDF-dokumentet (workeren). */
  _frigjor(e) {
    if (!e) return;
    if (e.lag) { try { e.lag.remove(); } catch (err) { /* allerede borte */ } e.lag = null; }
    if (e.bilde) {
      if (/^blob:/.test(e.bilde.url)) { try { URL.revokeObjectURL(e.bilde.url); } catch (err) { /* allerede borte */ } }
      e.bilde = null;
    }
    if (e.doc) { TegningPdf.slipp(e.doc); e.doc = null; }
  },

  /** Sidevelgeren i panelet. Løses med sidenummeret, eller null ved Avbryt. */
  _velgSide(sider, navn) {
    return new Promise(los => {
      this._sidevalg = { sider, navn, los: n => { this._sidevalg = null; this.tegnPanel(); los(n); } };
      this.tegnPanel();
    });
  },

  /**
   * Legger tegningen omtrent der den hører hjemme. `stille`: ikke et eget
   * angresteg (brukes når tegningen nettopp er lagt inn).
   */
  async plasserOmtrent(id, stille) {
    const m = this._meta(id), e = this.tegninger.get(id);
    if (!m || !e) return;
    const kart = Kart.kart, hode = m.hode || {};
    const sys = hode.sys || null, mst = hode.malestokk || m.malestokk;
    let pl, fra, melding = '', punkt = null, bbox = null;
    if (!sys || !mst) {
      // uten målestokk eller system: i UTM-sonen kartet viser, en tredjedel av utsnittet
      const c = kart.getCenter(), b = kart.getBounds();
      const s2 = { type: 'UTM', sone: Geo.sone(c.lng) };
      const p = Geo.tilPlan(c.lat, c.lng, s2);
      const sv = Geo.tilPlan(b.getSouth(), b.getWest(), s2), no = Geo.tilPlan(b.getNorth(), b.getEast(), s2);
      const s = Math.min((no.x - sv.x) / m.bredde, (no.y - sv.y) / m.hoyde) / 3;
      pl = Object.assign(Tegning.nyPlassering(s2, 1, m.bredde, m.hoyde, p.x, p.y), { s });
      fra = 'kart';
      // C trenger begge (målestokken til lerretet, systemet til kartdataene), så bare B hjelper her
      melding = 'Tegningen mangler målestokk eller koordinatsystem – bruk B';
    } else {
      try { bbox = await this._eiendom(hode); } catch (err) { bbox = null; }
      if (bbox) { punkt = { lat: (bbox.minLat + bbox.maxLat) / 2, lon: (bbox.minLon + bbox.maxLon) / 2 }; fra = 'eiendom'; }
      if (!punkt) {
        try { punkt = await this._stedsnavn(hode); } catch (err) { punkt = null; }
        if (punkt) fra = 'stedsnavn';
      }
      if (!punkt) { const c = kart.getCenter(); punkt = { lat: c.lat, lon: c.lng }; fra = 'kart'; }
      const p = Geo.tilPlan(punkt.lat, punkt.lon, sys);
      pl = Tegning.nyPlassering(sys, mst, m.bredde, m.hoyde, p.x, p.y);
    }
    const mm = this._meta(id);            // P kan ha blitt byttet mens vi ventet på nettet
    if (!mm || !this.tegninger.has(id)) return;
    if (!stille) this.app.merk('plasserte tegningen omtrent');
    mm.plassering = pl;
    mm.omtrentFra = fra;
    mm.kvalitet = null;                   // merket gjelder plasseringen C fant, ikke denne
    if (bbox) mm.eiendom = bbox; else delete mm.eiendom;
    e.melding = melding;
    this._tegnLag(id);
    if (fra === 'eiendom' || fra === 'stedsnavn') {
      const h = Tegning.hjorner(pl, mm.bredde, mm.hoyde);
      kart.fitBounds(L.latLngBounds(h.map(c => [c.lat, c.lon])), { padding: [40, 40], animate: false });
    }
    if (!stille) this._lagret();
    this.tegnPanel();
  },

  /** Midten av eiendommen (gnr/bnr i kommunen) som bbox, eller null. */
  async _eiendom(hode) {
    if (!hode.gnr || !hode.bnr || !hode.kommune) return null;
    const knr = await TegningKart.hentKommunenummer(hode.kommune);
    if (!knr) return null;
    return await TegningKart.hentEiendom(knr, hode.gnr, hode.bnr);
  },

  /**
   * Første stedsnavn som gir et entydig treff. Med kjent kommune teller bare
   * treff i den kommunen; ellers brukes et treff bare når alle treffene ligger
   * innenfor 2 km av hverandre.
   */
  async _stedsnavn(hode) {
    const kommune = hode.kommune ? String(hode.kommune).toLowerCase() : null;
    for (const navn of hode.stedsnavn || []) {
      let treff = (await this._sok(navn)).filter(t => t && isFinite(t.lat) && isFinite(t.lon));
      if (kommune) {
        treff = treff.filter(t => String(t.kommune || '').toLowerCase().split(/\s*,\s*/).includes(kommune));
        if (treff.length) return { lat: treff[0].lat, lon: treff[0].lon };
        continue;
      }
      if (!treff.length) continue;
      const samlet = treff.every(a => treff.every(b => L.latLng(a.lat, a.lon).distanceTo([b.lat, b.lon]) <= 2000));
      if (samlet) return { lat: treff[0].lat, lon: treff[0].lon };
    }
    return null;
  },

  /** Stedsnavnsøket, relativt som i kartsøket (virker også under en undermappe), med tidsgrense. */
  async _sok(q) {
    const j = await TegningKart._hent('api/sok?q=' + encodeURIComponent(q), {}, 'Stedsnavnsøket');
    return Array.isArray(j) ? j : (j && j.treff) || [];
  },

  /** Legger laget i kartet (eller tar det bort) slik opplysningene sier. */
  _tegnLag(id) {
    const e = this.tegninger.get(id), m = this._meta(id);
    if (!e || !m || !e.bilde || !m.plassering) return;
    const h = Tegning.hjorner(m.plassering, m.bredde, m.hoyde);
    const o = m.opasitet != null ? m.opasitet : 0.6;
    if (!e.lag) e.lag = new L.TegningLag(e.bilde, h, { opasitet: o });
    else e.lag.settHjorner(h).settOpasitet(o);
    const kart = Kart.kart, paa = m.synlig !== false;
    if (paa && !kart.hasLayer(e.lag)) e.lag.addTo(kart);
    if (!paa && kart.hasLayer(e.lag)) kart.removeLayer(e.lag);
    this._settDra(id);
  },

  _settDra(id) {
    const e = this.tegninger.get(id);
    if (!e || !e.lag) return;
    if (e.modus === 'A') {
      e.lag.dragbar(true, (dLat, dLon, forste) => this._flytt(id, dLat, dLon, forste), (d, forste) => this._vri(id, d, forste),
        () => this._lagret());
    } else e.lag.dragbar(false);
  },

  /**
   * Slår av A på alle tegningene, så musa går til kartet igjen. Kalles når et
   * verktøy i kartet velges (`Kart.settModus`): å velge «Tegn senterlinje»
   * betyr at klikkene skal bli punkter, ikke dra tegningen.
   */
  avsluttA() {
    let endret = false;
    for (const [id, e] of this.tegninger) {
      if (e.modus === 'A') { e.modus = null; this._settDra(id); endret = true; }
    }
    if (endret) this.tegnPanel();
  },

  /* Flytting og vridning for hver bevegelse i et drag. «Ulagret» og
     autolagringen tas én gang når draget er slutt (`vedSlutt` i laget) – ikke
     for hver bevegelse, der hele prosjektet ble gjort om til tekst hver gang. */
  _flytt(id, dLat, dLon, forste) {
    const m = this._meta(id), e = this.tegninger.get(id);
    if (!m || !m.plassering || !e || !e.lag) return;
    if (forste) this.app.merk('flyttet tegningen');
    const pl = m.plassering;
    const c = Geo.fraPlan(pl.e0, pl.n0, pl.sys);
    const p = Geo.tilPlan(c.lat + dLat, c.lon + dLon, pl.sys);
    m.plassering = Tegning.flytt(pl, p.x - pl.e0, p.y - pl.n0);
    const var1 = m.omtrentFra !== 'dratt' || !!m.kvalitet;
    m.omtrentFra = 'dratt';
    m.kvalitet = null;                    // et merke fra C gjelder ikke en plassering dratt for hånd
    e.lag.settHjorner(Tegning.hjorner(m.plassering, m.bredde, m.hoyde));
    if (var1) this.tegnPanel();
  },

  _vri(id, d, forste) {
    const m = this._meta(id), e = this.tegninger.get(id);
    if (!m || !m.plassering || !e || !e.lag) return;
    if (forste) this.app.merk('vridde tegningen');
    m.plassering = Tegning.vri(m.plassering, d);
    const hadde = !!m.kvalitet;
    m.kvalitet = null;
    e.lag.settHjorner(Tegning.hjorner(m.plassering, m.bredde, m.hoyde));
    if (hadde) this.tegnPanel();
  },

  /** «⟲ 90°» (+1, mot klokka) og «⟳ 90°» (−1, med klokka). */
  vri90(id, retning) {
    const m = this._meta(id);
    if (!m || !m.plassering) return;
    this.app.merk('vridde tegningen');
    m.plassering = Tegning.vri(m.plassering, retning * Math.PI / 2);
    m.kvalitet = null;
    this._tegnLag(id);
    this._lagret();
    this.tegnPanel();
  },

  /**
   * A: tegningen kan dras og vris. B: `toPunkt`, C: `automatisk`.
   * null: ingen modus, musa går til kartet. Et annet valg avbryter et C-søk
   * som går, og tegningen står der den sto.
   */
  settModus(id, modus) {
    const e = this.tegninger.get(id);
    if (!e) return;
    if (this._c && modus !== 'C') this._cAvbryt();
    // en klikking som pågår, avsluttes med mindre det er B på samme tegning som starter på nytt
    if (this._b && !(modus === 'B' && this._b.id === id)) this._bRyd();
    for (const [i, a] of this.tegninger) {
      if (i !== id && a.modus) { a.modus = null; this._settDra(i); }
    }
    e.modus = modus || null;
    if (modus === 'A') {
      const m = this._meta(id);
      if (m && !m.plassering && e.bilde) {
        this.plasserOmtrent(id).then(() => this._settDra(id), err => { e.melding = err.message; this.tegnPanel(); });
      }
    }
    this._settDra(id);
    if (modus === 'B' || modus === 'C') {
      const f = modus === 'B' ? this.toPunkt : this.automatisk;
      if (typeof f === 'function') { this.tegnPanel(); return f.call(this, id); }
      e.modus = null;
      e.melding = (modus === 'B' ? 'B – To punkter' : 'C – Automatisk') + ' er ikke klar ennå';
    }
    this.tegnPanel();
  },

  /* ── B: to punkter ─────────────────────────────────────────────
     Fire klikk: arkpunkt 1 og 2 i lupa (`#tegningLupe`, tegningen forstørret),
     så kartpunkt 1 og 2 i kartet. Kartklikkene fanges i fangstfasen på
     kartets container og stoppes der, så de aldri når verktøyene i Kart
     (Tegn senterlinje legger ellers et punkt) – tegningen endrer aldri
     beregningen. Esc, «Avbryt», et annet modusvalg og å åpne et annet prosjekt
     rydder alt, og den gamle plasseringen står. */

  _bTekst() {
    const b = this._b;
    if (!b) return '';
    const n = b.a.length + b.p.length;
    return ['Klikk punkt 1 på tegningen (i vinduet)', 'Klikk punkt 2 på tegningen', 'Klikk det samme punkt 1 i kartet',
      'Klikk det samme punkt 2 i kartet'][n] || '';
  },

  toPunkt(id) {
    const e = this.tegninger.get(id), m = this._meta(id);
    if (!e || !m || !m.plassering || !e.bilde) { if (e) { e.modus = null; this.tegnPanel(); } return; }
    this._bRyd();
    e.melding = '';
    e.modus = 'B';
    this._settDra(id);
    const kart = Kart.kart;
    const b = this._b = { id, a: [], p: [], kartMerker: L.layerGroup().addTo(kart), vis: { k: 1, tx: 0, ty: 0 }, lupe: null, bort: [] };

    // kartklikkene: fanges og stoppes på kartets container
    const c = kart.getContainer();
    let ned = null;
    const utenfor = ev => ev.target && ev.target.closest && ev.target.closest('.leaflet-control, .kartlag, #tegningpanel, #tegningLupe');
    const nedFn = ev => { ned = { x: ev.clientX, y: ev.clientY }; };
    const klikkFn = ev => {
      if (utenfor(ev)) return;
      ev.stopPropagation(); ev.preventDefault();
      if (ev.detail > 1) return;                                           // andre klikk i et dobbeltklikk
      if (ned && Math.hypot(ev.clientX - ned.x, ev.clientY - ned.y) > 5) return;   // et drag av kartet
      this._klikkKart(kart.mouseEventToLatLng(ev));
    };
    const dblFn = ev => { if (!utenfor(ev)) { ev.stopPropagation(); ev.preventDefault(); } };
    c.addEventListener('pointerdown', nedFn, true);
    c.addEventListener('click', klikkFn, true);
    c.addEventListener('dblclick', dblFn, true);
    const escFn = ev => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation(); ev.stopImmediatePropagation(); ev.preventDefault();
      this._bAvbryt();
    };
    window.addEventListener('keydown', escFn, true);
    c.classList.add('tegningklikker');
    b.bort.push(() => {
      c.removeEventListener('pointerdown', nedFn, true);
      c.removeEventListener('click', klikkFn, true);
      c.removeEventListener('dblclick', dblFn, true);
      window.removeEventListener('keydown', escFn, true);
      c.classList.remove('tegningklikker');
    });
    this._bLupe(b, e, m);
    this.tegnPanel();
    this.app.status('B – To punkter: klikk to punkt på tegningen i vinduet, så de samme to i kartet. Esc avbryter.');
  },

  /** Lupa: tegningen forstørret, med zoom på hjulet og dra for å flytte. Pekerhendelser, så berøring virker som musa. */
  _bLupe(b, e, m) {
    const lupe = b.lupe = document.createElement('div');
    lupe.id = 'tegningLupe';
    lupe.setAttribute('role', 'dialog');
    lupe.setAttribute('aria-label', 'Tegningen forstørret – klikk punktene her');
    const topp = document.createElement('div');
    topp.className = 'tegningLupetopp';
    const tit = document.createElement('span');
    tit.className = 'tegningLupetekst';
    const kn = (t, tittel, f) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'knapp liten'; x.textContent = t; x.title = tittel; x.onclick = f; return x; };
    topp.appendChild(tit);
    const vindu = document.createElement('div');
    vindu.className = 'tegningLupevindu';
    const img = document.createElement('img');
    img.className = 'tegningLupebilde';
    img.alt = '';
    img.draggable = false;
    img.src = e.bilde.url;                 // det samme bildet som laget i kartet – ingen kopi
    img.style.width = m.bredde + 'px';
    img.style.height = m.hoyde + 'px';
    vindu.appendChild(img);
    lupe.appendChild(topp);
    lupe.appendChild(vindu);
    document.body.appendChild(lupe);
    b.lupeTekst = tit;
    b.bort.push(() => { if (lupe.parentNode) lupe.parentNode.removeChild(lupe); b.lupe = null; });

    const vis = b.vis;
    const merker = [];
    const tegn = () => {
      img.style.transform = `translate(${vis.tx}px,${vis.ty}px) scale(${vis.k})`;
      merker.forEach((x, i) => { x.style.left = (vis.tx + b.a[i].u * vis.k) + 'px'; x.style.top = (vis.ty + b.a[i].v * vis.k) + 'px'; });
    };
    b._tegnLupe = tegn;
    b._nyttLupeMerke = nr => {
      const x = document.createElement('div');
      x.className = 'tegningmerke';
      x.textContent = String(nr);
      vindu.appendChild(x);
      merker.push(x);
      tegn();
    };
    const zoomMot = (faktor, x, y) => {
      const k = Math.max(vis.k0 * 0.5, Math.min(vis.k0 * 40, vis.k * faktor));
      vis.tx = x - (x - vis.tx) * (k / vis.k);
      vis.ty = y - (y - vis.ty) * (k / vis.k);
      vis.k = k;
      tegn();
    };
    topp.appendChild(kn('+', 'Zoom inn', () => zoomMot(1.5, vindu.clientWidth / 2, vindu.clientHeight / 2)));
    topp.appendChild(kn('−', 'Zoom ut', () => zoomMot(1 / 1.5, vindu.clientWidth / 2, vindu.clientHeight / 2)));
    topp.appendChild(kn('Avbryt', 'Esc avbryter også', () => this._bAvbryt()));

    // hele arket i vinduet til å begynne med
    const W = vindu.clientWidth || 480, H = vindu.clientHeight || 320;
    vis.k = vis.k0 = Math.min(W / m.bredde, H / m.hoyde);
    vis.tx = (W - m.bredde * vis.k) / 2;
    vis.ty = (H - m.hoyde * vis.k) / 2;
    tegn();

    const lokal = ev => { const r = vindu.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
    vindu.addEventListener('wheel', ev => {
      ev.preventDefault();
      const p = lokal(ev);
      zoomMot(Math.exp(-ev.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });
    const trykk = new Map();     // pointerId → {x, y, flyttet}
    vindu.addEventListener('pointerdown', ev => {
      if (ev.button) return;
      ev.preventDefault();
      trykk.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY, flyttet: false });
      try { vindu.setPointerCapture(ev.pointerId); } catch (err) { /* syntetisk peker */ }
    });
    vindu.addEventListener('pointermove', ev => {
      const t = trykk.get(ev.pointerId);
      if (!t) return;
      if (!t.flyttet && Math.hypot(ev.clientX - t.x0, ev.clientY - t.y0) > 5) t.flyttet = true;
      if (t.flyttet) { vis.tx += ev.clientX - t.x; vis.ty += ev.clientY - t.y; tegn(); }
      t.x = ev.clientX; t.y = ev.clientY;
    });
    const slipp = ev => {
      const t = trykk.get(ev.pointerId);
      trykk.delete(ev.pointerId);
      if (!t || t.flyttet || ev.type === 'pointercancel') return;
      const p = lokal(ev);
      this._klikkArk((p.x - vis.tx) / vis.k, (p.y - vis.ty) / vis.k);
    };
    vindu.addEventListener('pointerup', slipp);
    vindu.addEventListener('pointercancel', slipp);
    this._bOppdaterLupe();
  },

  _bOppdaterLupe() {
    const b = this._b;
    if (!b || !b.lupeTekst) return;
    b.lupeTekst.textContent = this._bTekst();
  },

  /** Arkpunkt i arkets egne punkter (u mot høyre, v nedover). Gir sann når klikket telte. */
  _klikkArk(u, v) {
    const b = this._b, m = b && this._meta(b.id);
    if (!b || !m || b.a.length >= 2 || !isFinite(u) || !isFinite(v)) return false;
    if (u < 0 || v < 0 || u > m.bredde || v > m.hoyde) return false;
    b.a.push({ u, v });
    if (b._nyttLupeMerke) b._nyttLupeMerke(b.a.length);
    this._bOppdaterLupe();
    this.tegnPanel();
    return true;
  },

  /** Kartpunkt, `{lat, lng}` (eller `lon`). Teller først når begge arkpunktene er tatt. */
  _klikkKart(latlng) {
    const b = this._b, m = b && this._meta(b.id);
    if (!b || !m || b.a.length < 2 || b.p.length >= 2 || !latlng) return false;
    const lat = latlng.lat, lon = latlng.lng != null ? latlng.lng : latlng.lon;
    if (!isFinite(lat) || !isFinite(lon)) return false;
    const pl = m.plassering;
    const q = Geo.tilPlan(lat, lon, pl.sys);
    b.p.push({ e: q.x, n: q.y });
    const nr = b.p.length;
    L.marker([lat, lon], {
      icon: L.divIcon({ className: 'tegningmerke', html: String(nr), iconSize: [22, 22] }),
      interactive: false, keyboard: false
    }).addTo(b.kartMerker);
    if (b.p.length < 2) { this._bOppdaterLupe(); this.tegnPanel(); return true; }
    this._bFerdig();
    return true;
  },

  _bFerdig() {
    const b = this._b, id = b.id;
    const m = this._meta(id), e = this.tegninger.get(id);
    const [a1, a2] = b.a, [p1, p2] = b.p;
    this._bRyd();
    if (!m || !e || !m.plassering) return;
    e.modus = null;
    if (Tegning.forTett(a1, a2, p1, p2)) {
      e.melding = 'Punktene ligger for tett – velg to punkter langt fra hverandre';
      this._settDra(id);
      this.tegnPanel();
      return;
    }
    const r = Tegning.fraToPunkt(m.plassering, a1, a2, p1, p2, m.hode && m.hode.malestokk || m.malestokk || null);
    this.app.merk('plasserte tegningen med to punkter');
    m.plassering = r.pl;
    m.omtrentFra = 'punkter';
    m.kvalitet = null;
    e.melding = r.advarsel || '';
    this._tegnLag(id);
    this._lagret();
    this.tegnPanel();
  },

  /** Ruller tilbake alt som B satte opp: lytterne, lupa og merkene. Plasseringen røres ikke. */
  _bRyd() {
    const b = this._b;
    if (!b) return;
    this._b = null;
    for (const f of b.bort) { try { f(); } catch (err) { /* allerede borte */ } }
    try { b.kartMerker.remove(); } catch (err) { /* allerede borte */ }
    this.tegnPanel();
  },

  /** Esc, «Avbryt»: avbryter, og tegningen står der den sto. */
  _bAvbryt() {
    const b = this._b;
    if (!b) return;
    const e = this.tegninger.get(b.id);
    this._bRyd();
    if (e && e.modus === 'B') { e.modus = null; this._settDra(b.id); }
    this.app.status('Avbrutt – tegningen står der den sto');
    this.tegnPanel();
  },

  /* ── C: automatisk ─────────────────────────────────────────────
     Tegningens egne grunnkartlag (bygninger og veger) gjøres om til punkter og
     matches mot åpne kartdata (NVDB-veger og OSM-bygninger) i en worker. Det
     eneste som sendes ut, er en bbox i grader.

     En feil plassering som ser riktig ut, er verre enn ingen. Derfor:
     «God» flytter tegningen, «Usikker» flytter den og ber brukeren sjekke, og
     «Fant ikke» lar den stå. Kartdata som ikke svarer, og et søk som feiler,
     lar den også stå. C går bare når brukeren trykker på knappen. */

  /** Største søkeområde i C pluss halve arkets diagonal, per side (m): holder minnet i workeren nede. */
  C_MAKS_SIDE: 2000,
  C_MAKS_PUNKTER: 20000,
  /** Grunnkartlagene som er veger (matches mot NVDB); resten er bygninger (OSM). */
  C_VEGLAG: /051--Veglenke|Veglenke/i,

  _nyWorker() { return new Worker('js/tegningmatch-worker.js'); },

  /** C: finn plassen ut fra en omtrentlig plassering. Gir `{kvalitet}` (null når ingenting ble prøvd). */
  async automatisk(id) {
    const ingen = { kvalitet: null };
    const e = this.tegninger.get(id), m = this._meta(id);
    if (!e || !m) return ingen;
    if (this._c) return ingen;                    // ett søk om gangen; knappen er låst
    const stopp = tekst => {
      const ee = this.tegninger.get(id);
      if (ee) { ee.modus = null; ee.melding = tekst; this._settDra(id); }
      if (tekst) this.app.status(tekst);
      this.tegnPanel();
      return ingen;
    };
    if (!m.plassering || !e.bilde || !e.doc) return stopp('');
    if (!this.C_KILDER.includes(m.omtrentFra)) return stopp('Dra tegningen omtrent på plass først, så finner C resten');
    const hode = m.hode || {};
    if (!hode.sys) return stopp('Tegningen mangler koordinatsystem – bruk A eller B');
    if (!(hode.malestokk || m.malestokk)) return stopp('Tegningen mangler målestokk – bruk A eller B');

    const c = this._c = { id, worker: null, avbryt: null };
    const pl = Object.assign({}, m.plassering), start = JSON.stringify(m.plassering);
    e.modus = 'C';
    e.melding = '';
    this._settDra(id);
    this.app.status('C – Automatisk: leter …');
    this.tegnPanel();
    try {
      const grunnkart = TegningPdf.velgLag(await TegningPdf.lagnavn(e.doc)).grunnkart;
      if (this._c !== c) return ingen;
      if (!grunnkart.length) return stopp('Tegningen har ingen lag med bygninger eller veger – bruk A eller B');
      const veglag = grunnkart.filter(n => this.C_VEGLAG.test(n)), bygglag = grunnkart.filter(n => !this.C_VEGLAG.test(n));

      // Søkeområdet: eiendommen + 300 m, ellers 300 m rundt der tegningen ligger nå
      const omr = m.omtrentFra === 'eiendom' && m.eiendom
        ? TegningKart.sokeomrade(m.eiendom, pl.sys)
        : { senter: { e: pl.e0, n: pl.n0 }, radius: 300 };
      const halvDiag = Math.hypot(m.bredde, m.hoyde) / 2 * pl.s;
      const radius = Math.min(omr.radius, this.C_MAKS_SIDE / 2 - halvDiag);
      if (!(radius >= 50)) return stopp('Tegningen dekker et for stort område for C – bruk A eller B');
      const halv = radius + halvDiag, s0 = omr.senter;
      const bbox = { minE: s0.e - halv, minN: s0.n - halv, maxE: s0.e + halv, maxN: s0.n + halv };

      const kd = await this._hentKartdata(this._bboxGrader(bbox, pl.sys));
      if (this._c !== c) return ingen;
      if (!kd.veger && !kd.bygninger) return stopp('Fant ikke – kartdataene svarte ikke');
      const iPlan = kilde => {
        const ut = [];
        for (const l of kilde || []) {
          if (!Array.isArray(l)) continue;
          const plan = [];
          for (const p of l) {
            if (!p || !isFinite(p.lat) || !isFinite(p.lon)) continue;
            const q = Geo.tilPlan(p.lat, p.lon, pl.sys);
            plan.push({ e: q.x, n: q.y });
          }
          this._klipp(plan, bbox, ut);
        }
        return ut;
      };
      const vegLinjer = iPlan(kd.veger), byggLinjer = iPlan(kd.bygninger);
      if (!vegLinjer.length && !byggLinjer.length) return stopp('Fant ikke – kartdataene har ingen bygninger eller veger her');
      /* Bare lagene det kom kartdata for, tegnes til punkter. Svarte ikke
         Overpass, har tegningens hus ingenting å treffe; da ville hvert punkt
         fra dem telt som en bom, og et riktig treff endt som «Fant ikke». */
      const medVeg = !!(vegLinjer.length && veglag.length), medBygg = !!(byggLinjer.length && bygglag.length);
      if (!medVeg && !medBygg) return stopp('Fant ikke – kartdataene svarte ikke for lagene i tegningen');

      const punkterFra = async bare => {
        const t = await TegningPdf.tegn(e.doc, e.side || m.side || 1, { bare, mPerPx: 0.5, s: pl.s });
        const p = TegningPdf.strekpunkter(t.lerret, t.skala, pl);
        t.lerret.width = t.lerret.height = 0;      // gi minnet tilbake med en gang (iPad)
        return p;
      };
      const kjor = async (punkter, linjer) => {
        if (punkter.length > this.C_MAKS_PUNKTER) {
          const steg = punkter.length / this.C_MAKS_PUNKTER;
          punkter = Array.from({ length: this.C_MAKS_PUNKTER }, (_, i) => punkter[Math.floor(i * steg)]);
        }
        const svar = await this._kjorWorker(c, {
          punkter, linjer, bbox, senter: { e: s0.e, n: s0.n }, radius, theta0: pl.theta || 0, fireVeier: !pl.vridd
        });
        if (c.worker) { try { c.worker.terminate(); } catch (err) { /* allerede borte */ } c.worker = null; }
        return svar;
      };

      /* Husene først. Tegningens veglenker er ofte veger som ikke finnes i NVDB
         (private veger, nye veger); hvert punkt på dem teller da som en bom og
         drar et riktig treff på husene ned. På en ekte tegning ga hus og veger
         sammen et feil «Usikker», husene alene «God». Vegene prøves bare når
         husene ikke gir «God», og da vinner det som er best av de to. */
      const byggPkt = medBygg ? await punkterFra(bygglag) : [];
      if (this._c !== c) return ingen;
      let svar = medBygg ? await kjor(byggPkt, byggLinjer) : null;
      if (this._c !== c || (medBygg && !svar)) return ingen;
      if (medVeg && (!svar || svar.kvalitet !== 'God')) {
        const vegPkt = await punkterFra(veglag);
        if (this._c !== c) return ingen;
        const begge = await kjor(byggPkt.concat(vegPkt), medBygg ? byggLinjer.concat(vegLinjer) : vegLinjer);
        if (this._c !== c || !begge) return ingen;
        const rang = s => ({ God: 2, Usikker: 1 })[s && s.kvalitet] || 0;
        if (!svar || rang(begge) > rang(svar)) svar = begge;
      }
      return this._cSvar(id, svar, start);
    } catch (err) {
      if (this._c !== c) return ingen;
      return stopp('Fant ikke – ' + ((err && err.message) || err));
    } finally {
      if (c.worker) { try { c.worker.terminate(); } catch (err) { /* allerede borte */ } c.worker = null; }
      if (this._c === c) this._c = null;
      const ee = this.tegninger.get(id);
      // et avbrutt, gammelt søk skal ikke slå av modusen for et nytt søk som alt går
      if (!this._c && ee && ee.modus === 'C') { ee.modus = null; this._settDra(id); }
      this.tegnPanel();
    }
  },

  /** Svaret fra matcheren inn i prosjektet. Plasseringen flyttes bare ved «God» og «Usikker». */
  _cSvar(id, svar, start) {
    const m = this._meta(id), e = this.tegninger.get(id);
    if (!m || !e || !m.plassering) return { kvalitet: null };
    if (JSON.stringify(m.plassering) !== start) {
      e.melding = 'Tegningen ble flyttet mens C lette – trykk C igjen';
      return { kvalitet: null };
    }
    const k = svar.kvalitet;
    const flytt = (k === 'God' || k === 'Usikker') && isFinite(svar.e) && isFinite(svar.n) && isFinite(svar.theta);
    if (flytt) {
      this.app.merk('plasserte tegningen automatisk');
      m.plassering = Object.assign({}, m.plassering, { e0: svar.e, n0: svar.n, theta: svar.theta });
      m.kvalitet = k;
      e.melding = k === 'God' ? '' : 'Usikker – sjekk at tegningen ligger riktig, eller finjuster med B';
      this.app.status(k === 'God' ? 'C – Automatisk fant plassen: God' : e.melding);
      this._tegnLag(id);
    } else {
      this.app.merk('C fant ikke plassen');
      m.kvalitet = 'Fant ikke';
      e.melding = 'Fant ikke – tegningen står der den sto. Dra den nærmere og prøv igjen, eller bruk B';
      this.app.status(e.melding);
    }
    this._lagret();
    return { kvalitet: m.kvalitet };
  },

  /** Avbryter et C-søk som går (annet prosjekt, slettet tegning, annen modus). Plasseringen røres ikke. */
  _cAvbryt() {
    const c = this._c;
    if (!c) return;
    this._c = null;
    if (c.worker) { try { c.worker.terminate(); } catch (err) { /* allerede borte */ } c.worker = null; }
    if (c.avbryt) c.avbryt();
    const e = this.tegninger.get(c.id);
    if (e && e.modus === 'C') e.modus = null;
    this.tegnPanel();
  },

  /** Kjører matcheren i workeren. Løses med svaret, eller null når søket er avbrutt. */
  _kjorWorker(c, data) {
    return new Promise((los, avvis) => {
      const w = this._nyWorker();
      c.worker = w;
      c.avbryt = () => los(null);
      w.onmessage = ev => {
        const d = (ev && ev.data) || {};
        if (d.feil) avvis(new Error('søket feilet (' + d.feil + ')'));
        else if (d.svar) los(d.svar);
        else avvis(new Error('søket ga ikke noe svar'));
      };
      w.onerror = ev => {
        if (ev && ev.preventDefault) ev.preventDefault();
        avvis(new Error('søket feilet (' + ((ev && ev.message) || 'workeren stoppet') + ')'));
      };
      w.onmessageerror = () => avvis(new Error('søket feilet (svaret kunne ikke leses)'));
      w.postMessage(data);
    });
  },

  /** Veger og bygninger. Feiler én, brukes den andre; feiler begge, er begge null. */
  async _hentKartdata(bg) {
    if (this._kartdata) {
      try {
        const d = (await this._kartdata(bg)) || {};
        return { veger: Array.isArray(d.veger) ? d.veger : null, bygninger: Array.isArray(d.bygninger) ? d.bygninger : null };
      } catch (err) { return { veger: null, bygninger: null }; }
    }
    const [v, b] = await Promise.allSettled([TegningKart.hentVeger(bg), TegningKart.hentBygninger(bg)]);
    return {
      veger: v.status === 'fulfilled' && Array.isArray(v.value) ? v.value : null,
      bygninger: b.status === 'fulfilled' && Array.isArray(b.value) ? b.value : null
    };
  },

  /** Plan-bbox til grader: alle fire hjørnene, min/maks. Det er alt som sendes ut. */
  _bboxGrader(b, sys) {
    const h = [[b.minE, b.minN], [b.maxE, b.minN], [b.maxE, b.maxN], [b.minE, b.maxN]].map(([x, y]) => Geo.fraPlan(x, y, sys));
    return {
      minLat: Math.min(...h.map(p => p.lat)), minLon: Math.min(...h.map(p => p.lon)),
      maxLat: Math.max(...h.map(p => p.lat)), maxLon: Math.max(...h.map(p => p.lon))
    };
  },

  /** Klipper en linje (plan) til bbox (Liang–Barsky per stykke) og legger bitene i `ut`. */
  _klipp(linje, b, ut) {
    let bit = null;
    const ferdig = () => { if (bit && bit.length > 1) ut.push(bit); bit = null; };
    for (let k = 0; k + 1 < linje.length; k++) {
      const p = linje[k], q = linje[k + 1];
      const dx = q.e - p.e, dy = q.n - p.n;
      let t0 = 0, t1 = 1, inne = true;
      for (const [a, r] of [[-dx, p.e - b.minE], [dx, b.maxE - p.e], [-dy, p.n - b.minN], [dy, b.maxN - p.n]]) {
        if (a === 0) { if (r < 0) { inne = false; break; } continue; }
        const t = r / a;
        if (a < 0) { if (t > t1) { inne = false; break; } if (t > t0) t0 = t; }
        else { if (t < t0) { inne = false; break; } if (t < t1) t1 = t; }
      }
      if (!inne) { ferdig(); continue; }
      const fra = { e: p.e + t0 * dx, n: p.n + t0 * dy }, til = { e: p.e + t1 * dx, n: p.n + t1 * dy };
      if (bit && t0 === 0) bit.push(til);
      else { ferdig(); bit = [fra, til]; }
      if (t1 < 1) ferdig();
    }
    ferdig();
  },

  async slett(id) {
    const P = this.app.P, liste = (P && P.tegninger) || [];
    const i = liste.findIndex(t => t.id === id);
    const e = this.tegninger.get(id);
    if (this._b && this._b.id === id) this._bRyd();
    if (this._c && this._c.id === id) this._cAvbryt();
    this._frigjor(e);
    this.tegninger.delete(id);
    if (i >= 0) {
      this.app.merk('slettet tegningen');
      liste.splice(i, 1);
      this._lagret();
    }
    this.tegnPanel();
    /* Bytene blir liggende i Tegningslager: Angre skal få tegningen tilbake
       med PDF-en. `ryddLager` tar dem når ingen bruker dem lenger. */
  },

  /** Bytene ryddes bare når de har ligget så lenge (en annen fane kan ha et ulagret prosjekt med dem). */
  RYDD_ETTER_MS: 60 * 60 * 1000,

  /**
   * Sletter bytene i Tegningslager som ingen bruker: ikke et lagret prosjekt,
   * ikke prosjektet som står oppe, og ikke angrelista. Kalles når programmet
   * starter og når et prosjekt åpnes (da er angrelista tømt). Fanger også
   * bytene etter et prosjekt som er slettet med `Lager.slett`.
   *
   * SLETTER INGENTING NÅR DET IKKE ER SIKKERT. Fikk prosjektlisten ikke lest
   * fra databasen (reservelageret alene viser ikke alt), eller lot et prosjekt
   * i lista seg ikke hente, vet vi ikke hvem som bruker hva – da står alt.
   * Mens nettleserprøven låner prosjektet (`autolagringPause`), kjører den ikke
   * uten `kun`: det brukeren har oppe, er ikke `App.P` da.
   *
   * `valg`: `minAlder` (ms, standard RYDD_ETTER_MS), `kun` (bare disse id-ene
   * vurderes), `behold` (id-er som alltid står). Gir id-ene som ble slettet.
   */
  async ryddLager(valg) {
    valg = valg || {};
    const app = this.app;
    if (!app || typeof Tegningslager === 'undefined' || !Tegningslager.tilgjengelig() || typeof Lager === 'undefined') return [];
    if (!valg.kun && app.autolagringPause > 0) return [];
    const grense = Date.now() - (valg.minAlder != null ? valg.minAlder : this.RYDD_ETTER_MS);
    const kun = valg.kun ? new Set(Array.from(valg.kun, String)) : null;
    let kandidater;
    try {
      kandidater = (await Tegningslager.oversikt())
        .filter(r => !(r.lagret > grense) && (!kun || kun.has(r.id)));   // uten tidsstempel: gammel
    } catch (e) { return []; }
    if (!kandidater.length) return [];
    const brukt = new Set(Array.from(valg.behold || [], String));
    const merk = d => { for (const t of (d && d.tegninger) || []) if (t && t.id != null) brukt.add(String(t.id)); };
    /** Alle prosjektene i lista; `false` når ett av dem ikke kom (da slettes ingenting). */
    const samle = async (liste, hent) => {
      for (const p of liste) {
        const d = await hent(p.navn);
        if (!d) return false;                    // sto i lista, men kom ikke
        merk(d);
      }
      return true;
    };
    try {
      /* FELLESBASEN PÅ: de lokale prosjektene er sikkerhetskopien og blir
         liggende – tegningene deres også. Da teller det lokale lageret og
         ALLE radene i den lokale kopien av fellesbasen (alle brukere, sendt
         eller ikke). Fellesbasens egen liste hentes IKKE: det ville dratt hvert
         felles prosjekt og hver tegning ned på nettbrettet ved hver oppstart.
         Det er trygt – det som ikke er sendt, ligger alltid i kopien;
         tegningene lastes opp før prosjektet sendes; og en tegning som mangler,
         hentes igjen når prosjektet åpnes. Kan en av de to listene ikke
         leses, slettes ingenting. */
      if (Lager.felles) {
        const lokale = await Lager._liste();
        if (!Lager._dbSvarte) return [];
        if (!await samle(lokale, n => Lager._hent(n))) return [];
        for (const r of await Fellesbuffer.alle()) merk(r && r.data);
      } else {
        const liste = await Lager.liste();
        if (!Lager._dbSvarte) return [];
        if (!await samle(liste, n => Lager.hent(n))) return [];
      }
    } catch (e) { return []; }
    /* Det som står oppe NÅ – leses på nytt rett før hver sletting: en fil kan
       være lagt inn mens prosjektlisten ble lest. Selve slettingen skjer bare
       om fila har samme tidsstempel som da kandidatene ble listet (og ikke er
       ferskere enn grensen), sjekket i samme transaksjon som sletten. */
    const slettet = [];
    for (const k of kandidater) {
      const id = k.id;
      const P = app.P;
      let oppe = brukt.has(id) || this.tegninger.has(id);
      for (const t of (P && P.tegninger) || []) if (t && t.id != null && String(t.id) === id) oppe = true;
      for (const t of this.tegninger.keys()) if (String(t) === id) oppe = true;
      const h = app.historikk || { bakover: [], framover: [] };
      if (h.bakover.concat(h.framover).some(p => p && typeof p.tekst === 'string' && p.tekst.includes(id))) oppe = true;
      if (oppe) continue;
      try { if (await Tegningslager.slettHvisUendret(id, k.lagret, grense)) slettet.push(id); } catch (e) { /* blir liggende til neste gang */ }
    }
    return slettet;
  },

  /** Viser tegningene i prosjektet: gjenbruker det som alt er lest, leser resten fra lageret. */
  vis(P) {
    this.klar = this._vis(P || (this.app && this.app.P));
    return this.klar;
  },

  async _vis(P) {
    const nr = ++this._visNr;
    this._bRyd();
    this._cAvbryt();
    this._melding = '';
    this._sidevalg = null;
    const liste = (P && P.tegninger) || [];
    const ider = new Set(liste.map(t => t.id));
    for (const [id, e] of this.tegninger) {
      if (!ider.has(id)) { this._frigjor(e); this.tegninger.delete(id); }
    }
    for (const m of liste) {
      const gammel = this.tegninger.get(m.id);
      if (gammel && gammel.bilde && gammel.side === m.side) { gammel.meta = m; this._tegnLag(m.id); continue; }
      this._frigjor(gammel);
      const e = { meta: m, lag: null, doc: null, bilde: null, modus: null, melding: '', mangler: false, side: m.side };
      this.tegninger.set(m.id, e);
      this.tegnPanel();
      try {
        const bytes = Tegningslager.tilgjengelig() ? await Tegningslager.hent(m.id) : null;
        if (nr !== this._visNr) return;
        if (!bytes) { e.mangler = true; continue; }
        const lagt = await this._last(e, bytes);
        if (nr !== this._visNr) return;
        if (!lagt) continue;                     // slettet mens den ble lest
      } catch (err) {
        if (nr !== this._visNr) return;
        e.mangler = true;
        e.melding = err.message;
        continue;
      }
      this._tegnLag(m.id);
    }
    this.tegnPanel();
  },

  /**
   * Leser og tegner PDF-en til `e`. Det gamle (lag, bilde, dokument) gis
   * tilbake. Er `e` tatt ut mens vi leste (et annet prosjekt, Slett), gis det
   * nye tilbake i stedet, og svaret er false.
   */
  async _last(e, bytes) {
    const m = e.meta;
    const { doc } = await TegningPdf.apne(bytes);
    let bilde;
    try {
      const t = await TegningPdf.tegn(doc, m.side || 1, { skjul: m.skjulteLag || [] });
      bilde = await this._tilBilde(t.lerret);
    } catch (err) {
      TegningPdf.slipp(doc);
      throw err;
    }
    if (this.tegninger.get(m.id) !== e) { this._frigjor({ doc, bilde }); return false; }
    this._frigjor(e);
    e.doc = doc;
    e.bilde = bilde;
    e.side = m.side;
    e.mangler = false;
    return true;
  },

  /** «Velg fila på nytt»: bytene manglet. Feil navn eller størrelse spør først. */
  async velgPaaNytt(id, fil) {
    const m = this._meta(id), e = this.tegninger.get(id);
    if (!m || !e) return;
    if (fil.name !== m.navn || fil.size !== m.storrelse) {
      const ja = await this.app.bekreft('Dette ser ut som en annen fil. Bruke den likevel?', 'Bruk den likevel');
      if (!ja) return;
    }
    if (this._b && this._b.id === id) this._bRyd();
    if (this._c && this._c.id === id) this._cAvbryt();
    try {
      const bytes = new Uint8Array(await fil.arrayBuffer());
      if (!(await this._last(e, bytes))) return;
      try { await Tegningslager.lagre(id, bytes); e.melding = ''; }
      catch (err) { e.melding = 'Fila ble ikke lagret i nettleseren – velg den på nytt neste gang prosjektet åpnes'; }
      if (!m.plassering) await this.plasserOmtrent(id);
      this._tegnLag(id);
    } catch (err) {
      e.mangler = true;
      e.melding = err.message;
    }
    this.tegnPanel();
  },

  _storrelse(b) {
    if (!isFinite(b)) return '?';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return Math.round(b / 1024) + ' kB';
    return (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  },

  tegnPanel() {
    const panel = document.getElementById('tegningpanel');
    if (!panel) return;
    const el = (tag, kl, tekst) => {
      const x = document.createElement(tag);
      if (kl) x.className = kl;
      if (tekst != null) x.textContent = tekst;
      return x;
    };
    const knapp = (tekst, gjor, tittel) => {
      const b = el('button', 'knapp liten', tekst);
      b.type = 'button';
      if (tittel) b.title = tittel;
      b.onclick = gjor;
      return b;
    };
    const liste = (this.app && this.app.P && this.app.P.tegninger) || [];
    panel.innerHTML = '';
    const tom = !liste.length && !this._melding && !this._sidevalg;
    const lukket = this._lukket && !this._melding && !this._sidevalg && !this._b && !this._c;
    panel.classList.toggle('skjult', tom || lukket);
    const vis = document.getElementById('tegningvis');
    if (vis) {
      vis.hidden = !liste.length || !lukket;
      vis.textContent = 'Vis tegningene (' + liste.length + ')';
    }
    const hode = el('div', 'tegninghode');
    hode.appendChild(el('div', 'kartlagtittel', 'Tegninger'));
    const lukk = el('button', 'tegninglukk', '×');
    lukk.type = 'button';
    lukk.title = 'Lukk panelet – tegningen blir liggende i kartet';
    lukk.setAttribute('aria-label', 'Lukk tegningspanelet');
    lukk.onclick = () => this.lukkPanel();
    hode.appendChild(lukk);
    panel.appendChild(hode);
    if (this._melding) panel.appendChild(el('div', 'tegningmelding feil', this._melding));
    if (this._sidevalg) {
      const v = el('div', 'tegningsidevelger');
      v.appendChild(el('div', null, `«${this._sidevalg.navn}» har ${this._sidevalg.sider} sider. Hvilken side er tegningen?`));
      const rad = el('div', 'tegningknapper');
      for (let n = 1; n <= this._sidevalg.sider; n++) {
        const b = knapp('Side ' + n, () => this._sidevalg && this._sidevalg.los(n));
        b.dataset.side = String(n);
        rad.appendChild(b);
      }
      rad.appendChild(knapp('Avbryt', () => this._sidevalg && this._sidevalg.los(null)));
      v.appendChild(rad);
      panel.appendChild(v);
    }
    for (const m of liste) panel.appendChild(this._rad(m, el, knapp));
  },

  _rad(m, el, knapp) {
    const e = this.tegninger.get(m.id) || {};
    const rad = el('div', 'tegningrad');
    rad.dataset.id = m.id;
    const hode = el('div', 'tegningradhode');
    const navn = el('label', 'tegningnavn');
    navn.title = m.navn;
    const paa = document.createElement('input');
    paa.type = 'checkbox';
    paa.checked = m.synlig !== false;
    paa.disabled = !e.bilde;
    paa.setAttribute('aria-label', 'Vis tegningen');
    paa.onchange = () => {
      const mm = this._meta(m.id);
      if (!mm) return;
      this.app.merk(paa.checked ? 'viste tegningen' : 'skjulte tegningen');
      mm.synlig = paa.checked;
      this._tegnLag(m.id);
      this._lagret();
    };
    navn.appendChild(paa);
    navn.appendChild(document.createTextNode(' ' + m.navn));
    hode.appendChild(navn);
    if (m.kvalitet) {
      const kl = { God: 'god', Usikker: 'usikker', 'Fant ikke': 'fantikke' }[m.kvalitet] || '';
      hode.appendChild(el('span', 'tegningkvalitet ' + kl, m.kvalitet));
    }
    rad.appendChild(hode);

    if (e.mangler) {
      const b = knapp(`Velg fila på nytt (${m.navn}, ${this._storrelse(m.storrelse)})`, () => {
        this._velgFor = m.id;
        document.getElementById('tegningFil').click();
      }, 'Fila ligger ikke i denne nettleseren – velg den samme PDF-en igjen');
      b.classList.add('tegningvelg');
      rad.appendChild(b);
    } else if (!e.bilde) {
      rad.appendChild(el('div', 'tegningmelding', 'Leser tegningen …'));
    } else {
      const glider = document.createElement('input');
      glider.type = 'range'; glider.min = '0'; glider.max = '100'; glider.step = '1';
      glider.value = String(Math.round((m.opasitet != null ? m.opasitet : 0.6) * 100));
      glider.title = 'Hvor godt tegningen synes';
      glider.setAttribute('aria-label', 'Hvor godt tegningen synes');
      let merket = false;
      glider.oninput = () => {
        const mm = this._meta(m.id), ee = this.tegninger.get(m.id);
        if (!mm) return;
        if (!merket) { this.app.merk('gjennomsiktighet for tegningen'); merket = true; }
        mm.opasitet = Number(glider.value) / 100;
        if (ee && ee.lag) ee.lag.settOpasitet(mm.opasitet);
      };
      glider.onchange = () => { merket = false; this._lagret(); };
      rad.appendChild(glider);

      const moduser = el('div', 'tegningknapper');
      const a = knapp('A – Omtrent, så dra', () => this.settModus(m.id, e.modus === 'A' ? null : 'A'),
        'Dra tegningen på plass i kartet, og vri den med håndtaket øverst');
      a.setAttribute('aria-pressed', e.modus === 'A' ? 'true' : 'false');
      moduser.appendChild(a);
      const bb = knapp('B – To punkter', () => this.settModus(m.id, 'B'), 'Klikk to punkt på tegningen og de samme to i kartet');
      bb.setAttribute('aria-pressed', this._b && this._b.id === m.id ? 'true' : 'false');
      moduser.appendChild(bb);
      const cc = knapp('C – Automatisk', () => this.settModus(m.id, 'C'), 'Finn plassen ved å sammenligne bygninger og veger med kartet');
      cc.disabled = !!this._c;                   // låst mens et søk går
      cc.setAttribute('aria-busy', this._c && this._c.id === m.id ? 'true' : 'false');
      moduser.appendChild(cc);
      rad.appendChild(moduser);
      if (this._c && this._c.id === m.id) {
        const leter = el('div', 'tegningmelding tegninghjelp tegningleter', 'Leter …');
        const linje = document.createElement('progress');
        linje.setAttribute('aria-label', 'Leter etter plassen');
        leter.appendChild(linje);
        rad.appendChild(leter);
      }
      if (this._b && this._b.id === m.id) {
        const hjelp = el('div', 'tegningmelding tegninghjelp', this._bTekst());
        hjelp.appendChild(document.createTextNode(' '));
        hjelp.appendChild(knapp('Avbryt', () => this._bAvbryt(), 'Esc avbryter også – tegningen står der den sto'));
        rad.appendChild(hjelp);
      }
      const vri = el('div', 'tegningknapper');
      vri.appendChild(knapp('⟲ 90°', () => this.vri90(m.id, 1), 'Vri 90° mot klokka'));
      vri.appendChild(knapp('⟳ 90°', () => this.vri90(m.id, -1), 'Vri 90° med klokka'));
      rad.appendChild(vri);
    }
    const bunn = el('div', 'tegningknapper');
    bunn.appendChild(knapp('Slett', async () => {
      if (await this.app.bekreft(`Ta bort tegningen «${m.navn}» fra prosjektet?`, 'Slett')) await this.slett(m.id);
    }, 'Ta tegningen bort fra prosjektet'));
    rad.appendChild(bunn);
    if (m.omtrentFra && !e.mangler) rad.appendChild(el('div', 'tegningkilde', 'Plassert etter ' + (this.KILDE[m.omtrentFra] || m.omtrentFra)));
    if (e.melding) rad.appendChild(el('div', 'tegningmelding', e.melding));
    return rad;
  }
};
