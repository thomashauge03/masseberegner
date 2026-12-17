'use strict';
/**
 * «Til Gemini VA» – dialogen der brukeren fyller inn det TT-formatet krever
 * og programmet ikke vet, og knappene som lager filene (geminigmi.js): .gmi,
 * Gemini sitt eget format, og SOSI med de samme feltene – som TT leverer.
 *
 * FORSLAG ER IKKE SVAR. Skjemaet foreslår det programmet kan lese av koden
 * og importen (Gemini-kode fra systemet, materiale og dimensjon fra koden,
 * dato og målemetode fra fila) og det brukeren valgte sist – merket med gul
 * ramme. Ingenting skrives i fila før brukeren har lagret det.
 * Høydereferansen – hva landmåleren målte på – foreslås bare når koden selv
 * sier det («SK 2 TOPP LOKK», «160 kloakk topp rør»).
 *
 * TO STEG. Først kodene (én rad per kode, og «alle rader» øverst for å sette
 * samme svar på alle), så «Se over»: hver ledning og hvert punkt som kommer
 * med, med en hake som kan tas bort før SOSI- eller .gmi-fila lages.
 */
const GeminiUI = {
  app: null,
  /** Nøkkelen for det som huskes til neste prosjekt – i nettleseren, på denne maskinen. */
  SIST: 'massekalk.gemini.tt.sist',

  /** Det som ble valgt sist, eller tomt. Ødelagt lagring er det samme som ingenting. */
  sist() {
    try {
      const v = JSON.parse(localStorage.getItem(this.SIST) || 'null');
      return v && typeof v === 'object' ? GeminiGmi.tilHusk({}, v) : { prosjekt: {}, ledning: {}, punkt: {} };
    } catch (e) { return { prosjekt: {}, ledning: {}, punkt: {} }; }
  },

  /** Husker valgene til neste prosjekt. Går det ikke (privat modus, fullt), gjør det ingenting. */
  husk(inn) {
    try { localStorage.setItem(this.SIST, JSON.stringify(GeminiGmi.tilHusk(inn, this.sist()))); } catch (e) { /* bare et forslag */ }
  },

  init(app) {
    this.app = app;
    return this;
  },

  /** Kan anlegget man står i leveres? Et innmålt røranlegg med noe i. */
  kan() {
    const app = this.app, res = app && app.resultat;
    return !!(app && app.P && app.P.ror && !app.P.ror.plan && res && res.type === 'ror' && !res.plan && !res.skisse && res.bygg);
  },

  /** Kodene i dialogen, med antallet: ledningskodene og punktkodene (med typen). */
  koder() {
    const app = this.app, res = app.resultat;
    const telle = liste => liste.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
    const pk = GeminiGmi.punkter(app, res), type = {}, maalt = {};
    for (const q of pk) {
      type[q.nokkel] = q.type;
      if (q.maaltKode) (maalt[q.nokkel] = maalt[q.nokkel] || []).push(q.maaltKode);
    }
    /* Kummene først, så resten – i den rekkefølgen kodene ble målt. */
    const punkt = telle(pk.map(q => q.nokkel));
    const kum = k => (GeminiGmi.erKum(k, type[k]) ? 0 : 1);
    const sortert = new Map([...punkt].sort((a, b) => kum(a[0]) - kum(b[0])));
    return { ledning: telle(GeminiGmi.ledninger(app, res).map(l => l.kode)), punkt: sortert, type, maalt };
  },

  /**
   * Det skjemaet starter med: det lagrede, ellers et forslag. `foreslatt` er
   * feltene som har et forslag og ikke noe lagret: de merkes.
   *
   * Forslagene kommer fra koden (system, materiale, dimensjon), importen
   * (dato, år, målemetode), det som er lagret for GML-dialogen før (brukerens
   * egne svar, oversatt til TT-kodene) og det brukeren valgte sist.
   */
  forslag() {
    const app = this.app, g = GeminiGmi.innstillinger(app), koder = app.P.ror.koder || {};
    const gml = (app.P.ror.gemini) || {}, gmlP = gml.prosjekt || {}, F = GeminiGmi.FRA_GML;
    const { ledning, punkt, type, maalt } = this.koder();
    const foreslatt = [];
    /* Et tomt felt som er lagret, er ikke besvart – da står forslaget der,
       merket. Unntaket er Gemini-koden: tom er «ikke med», et svar. */
    const fyll = (del, kode, forslag, lagretInn) => {
      let lagret = lagretInn;
      if (lagret) {
        lagret = {};
        for (const [f, v] of Object.entries(lagretInn)) if (f === 'fcode' || (v !== '' && v != null)) lagret[f] = v;
      }
      const ut = Object.assign({}, forslag, lagret);
      for (const [felt, v] of Object.entries(forslag)) {
        if (v !== '' && v != null && !(lagret && Object.prototype.hasOwnProperty.call(lagret, felt))) foreslatt.push({ del, kode, felt });
      }
      return ut;
    };
    const uten = o => { const u = {}; for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) u[k] = v; return u; };
    const sist = this.sist();
    const imp = GeminiGml.fraImporten(app.P.ror);
    const p = fyll('prosjekt', null, uten(Object.assign({}, sist.prosjekt, imp,
      { stedfesting: F.stedfesting[gmlP.stedfestingsforhold] || sist.prosjekt.stedfesting })), g.prosjekt);
    const L = {}, P = {};
    for (const kode of ledning.keys()) {
      const k = koder[kode] || Ror.tolkKode(kode), gl = (gml.ledning || {})[kode] || {};
      const mat = String((k && k.materiale) || '').toUpperCase().replace(/\s+/g, '');
      L[kode] = fyll('ledning', kode, uten(Object.assign({
        fcode: F.fcode[gl.bruk] || GeminiGmi.FCODE_FRA_SYSTEM[k && k.system] || '',
        material: F.material[gl.materiale] || F.material[mat] || '',
        ytreMm: +gl.ytreMm > 0 ? +gl.ytreMm : (k && k.dim > 0 ? k.dim : ''),
        hoyderef: F.hoyderef[gl.hoydereferanse] || GeminiGmi.hoyderefFraKode(kode)
      }, sist.ledning[kode])), g.ledning[kode]);
    }
    for (const kode of punkt.keys()) {
      const gk = (gml.kum || {})[kode] || {};
      // en kum etter navnet («SK 2 TOPP LOKK», «VK 6») foreslås som KUM, selv uten type i kodetabellen
      const kum = GeminiGmi.erKum(kode, type[kode]);
      const fcode = (sist.punkt[kode] || {}).fcode || (kum ? 'KUM' : '');
      const k = koder[kode] || Ror.tolkKode(kode);
      P[kode] = fyll('punkt', kode, uten(Object.assign({
        fcode, kumform: gk.kumform === 'rund' ? 'R' : '',
        // «SK 10» er kum nr. 10, ikke 10 mm – en kumbredde er minst noen hundre mm
        breddeMm: +gk.breddeMm > 0 ? +gk.breddeMm : (kum && k && k.dim >= 300 ? k.dim : ''),
        hoyderef: F.hoyderef[gk.hoydereferanse] || (fcode ? GeminiGmi.hoyderefFraKode(kode, ...(maalt[kode] || [])) : ''),
        stedfesting: GeminiGmi.KUMKODER.includes(fcode) ? 'ÅPEN_KUM' : (fcode ? p.stedfesting || '' : '')
      }, sist.punkt[kode])), g.punkt[kode]);
    }
    return { prosjekt: p, ledning: L, punkt: P, antall: { ledning, punkt }, foreslatt };
  },

  /** En nedtrekksliste fra kodelistene, med «velg» (eller `tomt`) først. */
  valg(liste, verdi, attr, tomt = '– velg –') {
    const v = verdi == null ? '' : String(verdi);
    return `<select class="minivalg" ${attr}><option value="">${escapeHtml(tomt)}</option>${GeminiGmi.KODER[liste].map(([k, t]) =>
      `<option value="${escapeAttr(k)}"${k === v ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>`;
  },

  html(f) {
    const p = f.prosjekt;
    const felt = (tekst, inn) => `<label class="geminifelt"><span>${escapeHtml(tekst)}</span>${inn}</label>`;
    const pv = (navn, type = 'text', ekstra = '') =>
      `<input type="${type}" data-del="prosjekt" data-felt="${navn}" value="${escapeAttr(p[navn] == null ? '' : p[navn])}" ${ekstra}>`;
    const pvalg = (navn, liste) => this.valg(liste, p[navn], `data-del="prosjekt" data-felt="${navn}"`);
    const prosjekt = `<fieldset class="geminidel"><legend>Prosjekt</legend><div class="geminifelter">
      ${felt('Innmålt av (firma)', pv('innmaltAv'))}
      ${felt('Anleggsår', pv('anleggsaar', 'number', 'min="1800" max="2200" step="1"'))}
      ${felt('Innmålt dato', pv('datafangstdato', 'date'))}
      ${felt('Eier (valgfritt)', pv('eier'))}
      ${felt('Målemetode', pvalg('malemetode', 'malemetode'))}
      ${felt('Målemetode høyde', pvalg('malemetodeHoyde', 'malemetode'))}
      ${felt('Nøyaktighet (cm)', pv('noyaktighet', 'number', 'min="0" step="1"'))}
      ${felt('Nøyaktighet høyde (cm)', pv('noyaktighetHoyde', 'number', 'min="0" step="1"'))}
      ${felt('Stedfestingsforhold (ledninger)', pvalg('stedfesting', 'stedfesting'))}
      ${felt('Stedfestingsårsak', pvalg('aarsak', 'aarsak'))}
    </div></fieldset>`;

    const tall = (kode, navn, verdi, ekstra = '') => `<input class="minitall" type="number" data-felt="${navn}" value="${escapeAttr(verdi == null ? '' : verdi)}" ${ekstra} aria-label="${escapeAttr(kode)}: ${navn}">`;
    const lrad = (kode, s) => {
      const v = (navn, liste) => this.valg(liste, s[navn], `data-felt="${navn}" aria-label="${escapeAttr(kode)}: ${navn}"`);
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row"><button type="button" class="geminibort" data-bort="${escapeAttr(kode)}" title="Ta bort ${escapeAttr(kode)} fra kartet og fila – samme som å slå av koden i kodetabellen" aria-label="Ta bort ${escapeAttr(kode)}">✕</button>${this.fargevalg(kode)}<input class="geminikodenavn" data-gammel="${escapeAttr(kode)}" value="${escapeAttr(kode)}" autocomplete="off" spellcheck="false" aria-label="Navnet på ${escapeAttr(kode)}" title="Skriv et nytt navn – det gjelder i kartet, i prosjektet og i fila. Et navn som finnes, slår kodene sammen."></th><td class="tall">${f.antall.ledning.get(kode)}</td>
        <td>${v('fcode', 'ledning')}</td><td>${v('material', 'material')}</td>
        <td>${tall(kode, 'ytreMm', s.ytreMm, 'min="1" step="1"')}</td><td>${v('hoyderef', 'hoyderef')}</td></tr>`;
    };
    /* «ALLE RADER»: samme svar i hele kolonnen med ett valg – materiale,
       høydereferanse og stedfesting er ofte det samme for alle kodene. */
    const alle = (navn, liste) => `<select class="minivalg" data-alle="${navn}" aria-label="Alle rader: ${navn}">`
      + `<option value="">sett alle …</option>${GeminiGmi.KODER[liste].map(([k, t]) =>
        `<option value="${escapeAttr(k)}">${escapeHtml(t)}</option>`).join('')}</select>`;
    const ledninger = [...f.antall.ledning.keys()];
    const ledningdel = ledninger.length ? `<fieldset class="geminidel"><legend>Ledninger – én rad per kode</legend>
      <div class="geminirull"><table class="geminitabell" data-del="ledning"><thead><tr><th scope="col">Kode</th><th scope="col">Rør</th>
      <th scope="col">Gemini-kode</th><th scope="col">Materiale</th><th scope="col" title="Ytre diameter, som TT skriver den">Dimensjon mm</th>
      <th scope="col" title="Hva høyden i innmålingen er målt på">Høydereferanse</th></tr>
      <tr class="geminialle"><th scope="row">Alle rader</th><td></td><td></td><td>${alle('material', 'material')}</td><td></td>
      <td>${alle('hoyderef', 'hoyderef')}</td></tr></thead>
      <tbody>${ledninger.map(k => lrad(k, f.ledning[k])).join('')}</tbody></table></div></fieldset>` : '';

    const prad = (kode, s) => {
      const v = (navn, liste, tomt) => this.valg(liste, s[navn], `data-felt="${navn}" aria-label="${escapeAttr(kode)}: ${navn}"`, tomt);
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row"><button type="button" class="geminibort" data-bort="${escapeAttr(kode)}" title="Ta bort ${escapeAttr(kode)} fra kartet og fila – samme som å slå av koden i kodetabellen" aria-label="Ta bort ${escapeAttr(kode)}">✕</button>${this.fargevalg(kode)}<input class="geminikodenavn" data-gammel="${escapeAttr(kode)}" value="${escapeAttr(kode)}" autocomplete="off" spellcheck="false" aria-label="Navnet på ${escapeAttr(kode)}" title="Skriv et nytt navn – det gjelder i kartet, i prosjektet og i fila. Et navn som finnes, slår kodene sammen."></th><td class="tall">${f.antall.punkt.get(kode)}</td>
        <td>${v('fcode', 'punkt', '– ikke med –')}</td><td>${v('kumform', 'kumform', '–')}</td>
        <td>${tall(kode, 'breddeMm', s.breddeMm, 'min="1" step="1"')}</td>
        <td>${v('hoyderef', 'hoyderef')}</td><td>${v('stedfesting', 'stedfesting')}</td></tr>`;
    };
    const punkter = [...f.antall.punkt.keys()];
    const punktdel = punkter.length ? `<fieldset class="geminidel"><legend>Punkt – alle målte punkt, én rad per kode</legend>
      <p class="hjelpetekst">Kummene står først. Velg en Gemini-kode for det som skal med; «– ikke med –» holder koden utenfor.
      Navnet kan skrives om rett i tabellen; ✕ tar koden bort. Begge deler gjelder i kartet og fila også.</p>
      <div class="geminirull"><table class="geminitabell" data-del="punkt"><thead><tr><th scope="col">Kode</th><th scope="col">Antall</th>
      <th scope="col">Gemini-kode</th><th scope="col" title="Bare for kum, sandfang og slukkum">Form</th><th scope="col">Bredde mm</th>
      <th scope="col" title="Hva høyden er målt på">Høydereferanse</th><th scope="col">Stedfesting</th></tr>
      <tr class="geminialle"><th scope="row">Alle rader</th><td></td><td></td><td>${alle('kumform', 'kumform')}</td><td></td>
      <td>${alle('hoyderef', 'hoyderef')}</td><td>${alle('stedfesting', 'stedfesting')}</td></tr></thead>
      <tbody>${punkter.map(k => prad(k, f.punkt[k])).join('')}</tbody></table></div></fieldset>` : '';

    return `<p class="notis">Filene lages i <b>TT-formatet</b> – det samme som entreprenøren TT leverer til
      Gemini VA: <b>.gmi</b> (Gemini sitt eget format) og <b>SOSI</b> med de samme feltene. Felt med
      <span class="forslag geminiforklaring">gul ramme</span> er forslag – lest av koden og importen, eller det du valgte
      sist – og ikke lagret ennå. Sjekk dem. Høydereferansen er hva høyden i innmålingen er målt på.
      I neste steg ser du hver ledning og hvert punkt, og kan ta bort det som ikke skal med.</p>
      ${prosjekt}${this.htmlKodekart()}${ledningdel}${punktdel}${this.htmlBort()}
      <div id="geminiMangler" class="listeboks"></div>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="geminiAvbryt">Avbryt</button>
        <button class="knapp" id="geminiLagre">Lagre</button>
        <button class="knapp primaer" id="geminiNeste">Se over og lag fila →</button>
      </div>`;
  },

  /**
   * KODENE SOM ER TATT BORT – med ✕ her eller «Med» i kodetabellen, det er det
   * samme: koden er slått av i kartet, og da er den heller ikke i fila. Hver
   * kan hentes tilbake. Bare koder med målte punkt i anlegget står her.
   */
  bortkoder() {
    const r = this.app.P.ror, koder = r.koder || {}, antall = new Map();
    const av = new Set((r.retting && r.retting.av) || []);
    for (const p of r.punkter || []) {
      if (av.has(p.id)) continue;
      const k = Ror.kanonisk(r, p.kode);
      if (koder[k] && koder[k].vis === false) antall.set(k, (antall.get(k) || 0) + 1);
    }
    return antall;
  },

  htmlBort() {
    const bort = this.bortkoder();
    if (!bort.size) return '';
    return `<fieldset class="geminidel geminitattbort"><legend>Tatt bort – ikke i kartet og ikke i fila</legend><ul>${[...bort].map(([k, n]) =>
      `<li><span>${escapeHtml(k)}</span> <span class="hjelpetekst">${n} punkt</span>
        <button type="button" class="knapp liten" data-tilbake="${escapeAttr(k)}">Hent tilbake</button></li>`).join('')}</ul></fieldset>`;
  },

  /**
   * Slår en kode av eller på – i kartet, og dermed i fila. Samme endring som
   * «Med» i kodetabellen, med angrepost, og anlegget regnes på nytt.
   */
  async visKode(kode, vis) {
    const app = this.app, r = app.P.ror;
    const k = (r.koder || {})[kode] || Ror.tolkKode(kode) || {};
    if ((k.vis !== false) === vis && r.koder && r.koder[kode]) return;
    app.merk(vis ? 'Gemini – kode hentet tilbake' : 'Gemini – kode tatt bort');
    r.koder = Object.assign({}, r.koder, { [kode]: Object.assign({}, k, { vis }) });
    if (typeof app.oppdater === 'function') await app.oppdater();
    if (typeof app.planleggAutolagring === 'function') app.planleggAutolagring();
  },

  /**
   * NYTT NAVN PÅ EN KODE – alle punktene med koden `fra` får navnet `til`,
   * akkurat som «Gi navn» i kartet (Ror.giNavn): en retting med angrepost,
   * det målte navnet står og kan settes tilbake, og et navn som finnes slår
   * kodene sammen. Det som var valgt for Gemini på det gamle navnet, følger
   * med til det nye (har det nye noe fra før, står det).
   * @returns {Promise<number>} hvor mange punkt som fikk et annet navn
   */
  async giNavn(fra, til) {
    const app = this.app, r = app.P.ror;
    const ny = String(til || '').trim();
    if (!ny || ny === fra) return 0;
    const ider = (r.punkter || []).filter(p => Ror.kanonisk(r, p.kode) === fra).map(p => p.id);
    if (!ider.length) return 0;
    app.merk(`Gemini – ga ${fra} navnet ${ny}`);
    const n = Ror.giNavn(r, ider, ny);
    const g = r.gemini;
    if (n && g) {
      const flytt = del => {
        if (!g[del] || !g[del][fra] || g[del][ny]) return g[del];
        const ut = Object.assign({}, g[del]);
        ut[ny] = ut[fra];
        return ut;
      };
      r.gemini = Object.assign({}, g, { ledning: flytt('ledning'), punkt: flytt('punkt') });
    }
    if (typeof app.oppdater === 'function') await app.oppdater();
    if (typeof RorUI !== 'undefined' && RorUI.app && typeof RorUI.vis === 'function') RorUI.vis();
    if (typeof app.planleggAutolagring === 'function') app.planleggAutolagring();
    return n;
  },

  /**
   * FORHÅNDSVISNINGEN I STEG 1: hele anlegget, hver kode i sin farge, svakt.
   * Klikk på en rad – eller gå inn i et felt i den – så lyser koden opp og
   * kartet går dit; klikk på et rør eller punkt i kartet, så vises raden.
   * `data-nokkel` er koden; `this._ramme` har området til hver kode.
   */
  htmlKodekart() {
    const app = this.app, res = app.resultat, koder = app.P.ror.koder || {};
    const L = GeminiGmi.ledninger(app, res), P = GeminiGmi.punkter(app, res);
    const alle = L.map(l => l.punkter).flat().concat(P);
    this._ramme = new Map();
    if (!alle.length) return '';
    const x0 = Math.min(...alle.map(q => q.o)), x1 = Math.max(...alle.map(q => q.o));
    const y0 = Math.min(...alle.map(q => q.n)), y1 = Math.max(...alle.map(q => q.n));
    const kant = Math.max(5, (x1 - x0) * 0.03, (y1 - y0) * 0.03);
    const vb = [-kant, -kant, x1 - x0 + 2 * kant, y1 - y0 + 2 * kant].map(v => +v.toFixed(2));
    const X = q => q.o - x0, Y = q => y1 - q.n;
    const xy = q => `${X(q).toFixed(2)},${Y(q).toFixed(2)}`;
    const utvid = (kode, del, pts, lengde) => {
      const r = this._ramme.get(kode) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, ror: 0, punkt: 0, m: 0 };
      for (const q of pts) { r.x0 = Math.min(r.x0, X(q)); r.x1 = Math.max(r.x1, X(q)); r.y0 = Math.min(r.y0, Y(q)); r.y1 = Math.max(r.y1, Y(q)); }
      r[del]++; r.m += lengde;
      this._ramme.set(kode, r);
    };
    const lengde = pts => pts.reduce((s, q, i) => (i ? s + Math.hypot(q.o - pts[i - 1].o, q.n - pts[i - 1].n) : 0), 0);
    const farge = kode => `var(--ror-${(koder[kode] && koder[kode].farge) || 'p6'}, var(--ror-p6))`;
    const ror = L.map(l => {
      utvid(l.kode, 'ror', l.punkter, lengde(l.punkter));
      const p = l.punkter.map(xy).join(' ');
      return `<g class="geminiobj" data-nokkel="${escapeAttr(l.kode)}" style="--farge: ${farge(l.kode)}"><title>${escapeHtml(l.kode)}</title>`
        + `<polyline class="geminitreff" points="${p}"/><polyline class="geministrek" points="${p}"/></g>`;
    }).join('');
    const pkt = P.map(q => {
      utvid(q.nokkel, 'punkt', [q], 0);
      return `<g class="geminiobj" data-nokkel="${escapeAttr(q.nokkel)}" style="--farge: ${farge(q.nokkel)}"><title>${escapeHtml(q.nokkel)} · ${escapeHtml(q.id)}</title>`
        + `<circle class="geminiprikk" data-r="${GeminiGmi.erKum(q.nokkel, q.type) ? 4.5 : 3}" cx="${X(q).toFixed(2)}" cy="${Y(q).toFixed(2)}"/></g>`;
    }).join('');
    const skjult = !!this._skjulKart;
    return `<div class="geminiforhand${skjult ? ' lukket' : ''}">
      <div class="geminiforhandhode"><span id="geminiValgtTekst">Klikk på en rad for å se hvor koden er i kartet.</span>
        <button class="knapp liten" type="button" id="geminiKartVis" aria-expanded="${!skjult}">${skjult ? 'Vis kart' : 'Skjul kart'}</button></div>
      <div class="geminikart"><svg id="geminiKart" viewBox="${vb.join(' ')}" data-hele="${vb.join(' ')}"
          preserveAspectRatio="xMidYMid meet" role="img" aria-label="Forhåndsvisning: klikk på et rør eller punkt for å finne raden">
          <g>${ror}</g><g>${pkt}</g></svg>
        <div class="geminikartknapper"><button class="knapp liten" type="button" data-zoom="1.5" title="Zoom inn">+</button>
          <button class="knapp liten" type="button" data-zoom="0.667" title="Zoom ut">−</button>
          <button class="knapp liten" type="button" data-zoom="hele">Hele anlegget</button></div></div></div>`;
  },

  /**
   * Viser koden `kode` i forhåndsvisningen: raden og det i kartet markeres,
   * og kartet går dit (`zoom`). Fra kartet (`blaTil`) blas tabellen til raden.
   */
  velgKode(rot, kode, { zoom = true, blaTil = false } = {}) {
    this._valgt = kode;
    const svg = rot.querySelector('#geminiKart');
    let forste = null;
    for (const tr of rot.querySelectorAll('table[data-del] tr[data-kode]')) {
      const ja = tr.dataset.kode === kode;
      tr.classList.toggle('valgt', ja);
      if (ja && !forste) forste = tr;
    }
    if (svg) {
      svg.classList.toggle('harvalg', kode != null);
      for (const o of svg.querySelectorAll('.geminiobj')) o.classList.toggle('valgt', o.dataset.nokkel === kode);
      // det valgte øverst, så det ikke dekkes av andre rør
      for (const o of svg.querySelectorAll('.geminiobj.valgt')) o.parentNode.appendChild(o);
    }
    const r = this._ramme && this._ramme.get(kode), tekst = rot.querySelector('#geminiValgtTekst');
    if (tekst) {
      const m = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
      tekst.innerHTML = r ? `<b>${escapeHtml(kode)}</b> – ${[r.ror ? `${r.ror} rør, ${m(r.m)} m` : '', r.punkt ? `${r.punkt} punkt` : ''].filter(Boolean).join(' · ')}`
        : kode != null ? `<b>${escapeHtml(kode)}</b> – ingenting å vise i kartet` : 'Klikk på en rad for å se hvor koden er i kartet.';
    }
    if (zoom && r && this._kartApi) this._kartApi.vis(r.x0, r.y0, r.x1, r.y1);
    if (blaTil && forste) forste.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },

  /** Kobler forhåndsvisningen i steg 1 til tabellene. */
  koblKodekart(rot) {
    const svg = rot.querySelector('#geminiKart');
    this._kartApi = null;
    if (!svg) return;
    this._kartApi = this.koblKart(svg, kode => this.velgKode(rot, kode, { zoom: false, blaTil: true }));
    const knapp = rot.querySelector('#geminiKartVis'), boks = rot.querySelector('.geminiforhand');
    knapp.onclick = () => {
      this._skjulKart = !boks.classList.toggle('lukket') ? false : true;
      knapp.textContent = this._skjulKart ? 'Vis kart' : 'Skjul kart';
      knapp.setAttribute('aria-expanded', String(!this._skjulKart));
      if (!this._skjulKart && this._valgt != null) requestAnimationFrame(() => this.velgKode(rot, this._valgt));
    };
    const iKart = kode => [...svg.querySelectorAll('.geminiobj')].filter(o => o.dataset.nokkel === kode);
    /* FARGE: endres den, endres den i kartet, kodetabellen og forhåndsvisningen */
    for (const v of rot.querySelectorAll('select[data-farge]')) {
      v.addEventListener('change', () => {
        const kode = v.dataset.farge, stil = `var(--ror-${v.value}, var(--ror-p6))`;
        if (!this.settFarge(kode, v.value)) return;
        for (const s2 of rot.querySelectorAll('select[data-farge]')) if (s2.dataset.farge === kode) { s2.value = v.value; s2.style.setProperty('--farge', stil); }
        iKart(kode).forEach(o => o.style.setProperty('--farge', stil));
        this.app.status(`${kode} har fått fargen «${Ror.FARGER[v.value]}» – i kartet også. Kan angres`);
      });
    }
    for (const tr of rot.querySelectorAll('table[data-del] tr[data-kode]')) {
      const kode = tr.dataset.kode;
      // klikk hvor som helst i raden, eller Tab inn i et felt i den
      tr.addEventListener('click', e => { if (!e.target.closest('[data-bort]')) this.velgKode(rot, kode); });
      tr.addEventListener('focusin', () => { if (this._valgt !== kode) this.velgKode(rot, kode); });
      tr.addEventListener('mouseenter', () => iKart(kode).forEach(o => o.classList.add('markert')));
      tr.addEventListener('mouseleave', () => iKart(kode).forEach(o => o.classList.remove('markert')));
    }
    const valgt = this._valgt;
    if (valgt != null && [...rot.querySelectorAll('table[data-del] tr[data-kode]')].some(tr => tr.dataset.kode === valgt)) {
      requestAnimationFrame(() => this.velgKode(rot, valgt));
    } else this._valgt = null;
  },

  /** Det som står i skjemaet nå – verdien og om den fortsatt er et forslag – per felt. */
  taVare(rot) {
    const ut = new Map();
    for (const el of rot.querySelectorAll('.geminidel [data-felt]')) {
      const tr = el.closest('tr[data-kode]'), tabell = el.closest('table[data-del]');
      const n = tr ? tabell.dataset.del + '\u0001' + tr.dataset.kode + '\u0001' + el.dataset.felt : 'prosjekt\u0001\u0001' + el.dataset.felt;
      ut.set(n, { verdi: el.value, forslag: el.classList.contains('forslag') });
    }
    return ut;
  },

  /** Setter det `taVare` tok vare på, tilbake i et nytt skjema. */
  settTilbake(rot, bevar) {
    for (const el of rot.querySelectorAll('.geminidel [data-felt]')) {
      const tr = el.closest('tr[data-kode]'), tabell = el.closest('table[data-del]');
      const n = tr ? tabell.dataset.del + '\u0001' + tr.dataset.kode + '\u0001' + el.dataset.felt : 'prosjekt\u0001\u0001' + el.dataset.felt;
      const v = bevar.get(n);
      if (!v) continue;
      el.value = v.verdi;
      el.classList.toggle('forslag', v.forslag);
    }
  },

  /**
   * FARGEN PÅ EN KODE – den samme som i kodetabellen og i kartet (`koder[kode].farge`,
   * Ror.FARGER). Velgeren er en firkant i kodens farge.
   */
  fargevalg(kode) {
    const k = (this.app.P.ror.koder || {})[kode] || {}, v = k.farge || 'p6';
    return `<select class="geminifarge" data-farge="${escapeAttr(kode)}" style="--farge: var(--ror-${escapeAttr(v)}, var(--ror-p6))"
      title="Farge i kartet – samme som i kodetabellen" aria-label="Farge på ${escapeAttr(kode)}">${Object.entries(Ror.FARGER).map(([f, t]) =>
      `<option value="${escapeAttr(f)}"${f === v ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>`;
  },

  /** Gir koden fargen `farge` – med angrepost, og kartet tegnes på nytt. */
  settFarge(kode, farge) {
    const app = this.app, r = app.P.ror;
    const k = (r.koder || {})[kode];
    if (!k || k.farge === farge || !Ror.FARGER[farge]) return false;
    app.merk(`farge på ${kode}`);
    r.koder = Object.assign({}, r.koder, { [kode]: Object.assign({}, k, { farge }) });
    if (typeof app.tegnAlt === 'function') app.tegnAlt();
    if (typeof RorUI !== 'undefined' && RorUI.app && typeof RorUI.vis === 'function') RorUI.vis();
    if (typeof app.planleggAutolagring === 'function') app.planleggAutolagring();
    return true;
  },

  /** «Alle rader»: valget settes i hver rad i kolonnen, og velgeren står tom igjen. */
  koblAlle(rot) {
    for (const v of rot.querySelectorAll('select[data-alle]')) {
      v.addEventListener('change', () => {
        if (!v.value) return;
        const tabell = v.closest('table');
        for (const el of tabell.querySelectorAll(`tbody tr[data-kode] [data-felt="${v.dataset.alle}"]`)) {
          el.value = v.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        v.value = '';
      });
    }
  },

  /**
   * STEG 2 – «SE OVER». Hver ledning og hvert punkt som kommer med, med en
   * hake; det som ikke kommer med (koden er «ikke med», enkeltpunkt med
   * ledningskode), står under med grunnen. `ute` er det som er valgt bort.
   */
  htmlOversikt(ute) {
    const app = this.app, res = app.resultat, g = GeminiGmi.innstillinger(app);
    const KODE = Object.fromEntries(GeminiGmi.KODER.ledning.concat(GeminiGmi.KODER.punkt));
    const m = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
    const lengde = pts => pts.reduce((s, q, i) => (i ? s + Math.hypot(q.o - pts[i - 1].o, q.n - pts[i - 1].n) : 0), 0);
    const L = GeminiGmi.ledninger(app, res), P = GeminiGmi.punkter(app, res);
    const lKode = k => (g.ledning[k] || {}).fcode, pKode = k => (g.punkt[k] || {}).fcode;
    const medL = L.filter(l => lKode(l.kode) !== 'IKKE');
    const medP = P.filter(q => GeminiGmi.KODER.punkt.some(([k]) => k === pKode(q.nokkel)));
    const grupper = (liste, kodeAv) => {
      const ut = new Map();
      for (const o of liste) { const k = kodeAv(o); if (!ut.has(k)) ut.set(k, []); ut.get(k).push(o); }
      return ut;
    };
    const kryss = n => `<input type="checkbox" data-nokkel="${escapeAttr(n)}"${ute.has(n) ? '' : ' checked'} aria-label="Med: ${escapeAttr(n)}">`;
    const gruppe = (del, kode, fcode, rader, hode) => {
      const med = rader.filter(r => !ute.has(r.n)).length;
      return `<details class="geminigruppe" data-del="${del}" data-kode="${escapeAttr(kode)}">
        <summary><label class="geminikryss"><input type="checkbox" data-gruppe${med === rader.length ? ' checked' : ''}
          aria-label="Hele «${escapeAttr(kode)}»"></label> <b>${escapeHtml(kode)}</b> → ${escapeHtml(KODE[fcode] || fcode)}
          <span class="geminitelle">${med} av ${rader.length} med</span></summary>
        <table class="geminitabell"><thead><tr><th scope="col">Med</th>${hode}</tr></thead>
        <tbody>${rader.map(r => `<tr${ute.has(r.n) ? ' class="geminiute"' : ''}><td>${kryss(r.n)}</td>${r.celler}</tr>`).join('')}</tbody></table></details>`;
    };
    const lg = grupper(medL, l => l.kode);
    const ldel = [...lg].map(([kode, ls]) => gruppe('ledning', kode, lKode(kode), ls.map((l, i) => ({
      n: GeminiGmi.nokkelL(l),
      celler: `<td class="tall">${i + 1}</td><td class="tall">${m(lengde(l.punkter))} m</td><td class="tall">${l.punkter.length}</td>`
        + `<td class="tall">${m(l.punkter[0].z)} → ${m(l.punkter[l.punkter.length - 1].z)}</td>`
    })), '<th scope="col">Nr</th><th scope="col">Lengde</th><th scope="col">Punkt</th><th scope="col">Høyde fra → til</th>')).join('');
    const pg = grupper(medP, q => q.nokkel);
    const pdel = [...pg].map(([kode, qs]) => gruppe('punkt', kode, pKode(kode), qs.map(q => ({
      n: GeminiGmi.nokkelP(q),
      celler: `<td>${escapeHtml(q.id)}${q.lagtTil ? ' <span class="merke-varsel">lagt til</span>' : ''}</td>`
        + `<td class="tall">${m(q.z)}</td><td class="tall">${m(q.o)} / ${m(q.n)}</td>`
    })), '<th scope="col">Punkt</th><th scope="col">Høyde</th><th scope="col">Øst / nord</th>')).join('');

    // det som ikke kommer med, og hvorfor – så ingenting forsvinner i stillhet
    const telle = (liste, kodeAv) => [...grupper(liste, kodeAv)].map(([k, v]) => `«${escapeHtml(k)}» ${v.length}`).join(', ');
    const ikkeL = L.filter(l => lKode(l.kode) === 'IKKE'), ikkeP = P.filter(q => !medP.includes(q)), en = GeminiGmi.enslige(app, res);
    const ikke = [
      ikkeL.length ? `<li>${ikkeL.length} ledning${ikkeL.length === 1 ? '' : 'er'} med Gemini-kode «ikke med»: ${telle(ikkeL, l => l.kode)}</li>` : '',
      ikkeP.length ? `<li>${ikkeP.length} punkt uten Gemini-kode: ${telle(ikkeP, q => q.nokkel)}</li>` : '',
      en.length ? `<li>${en.length} enkeltpunkt med ledningskode – ett punkt er ingen ledning: ${telle(en, q => q.nokkel)}</li>` : ''
    ].join('');

    /* KARTET: det som kommer med, i farge – klikk slår av og på, som i
       kartet under «Rett opp». Det som ikke kan komme med, står grått bak. */
    const FARGE = { VL: 'vann', SP: 'spill', SPP: 'spill', OV: 'overvann', DR: 'drens', AF: 'felles' };
    const alle = L.map(l => l.punkter).flat().concat(P);
    let kart = '';
    if (alle.length) {
      const x0 = Math.min(...alle.map(q => q.o)), x1 = Math.max(...alle.map(q => q.o));
      const y0 = Math.min(...alle.map(q => q.n)), y1 = Math.max(...alle.map(q => q.n));
      const kant = Math.max(5, (x1 - x0) * 0.03, (y1 - y0) * 0.03);
      const vb = [-kant, -kant, x1 - x0 + 2 * kant, y1 - y0 + 2 * kant].map(v => +v.toFixed(2));
      const xy = q => `${(q.o - x0).toFixed(2)},${(y1 - q.n).toFixed(2)}`;
      const strek = l => l.punkter.map(xy).join(' ');
      const bak = ikkeL.map(l => `<polyline class="geminibak" points="${strek(l)}"/>`).join('')
        + ikkeP.map(q => `<circle class="geminibak geminiprikk" data-r="2.5" cx="${xy(q).split(',')[0]}" cy="${xy(q).split(',')[1]}"/>`).join('');
      const tittel = t => `<title>${escapeHtml(t)}</title>`;
      const ror = [...lg].map(([kode, ls]) => ls.map((l, i) => {
        const n = GeminiGmi.nokkelL(l);
        return `<g class="geminiobj${ute.has(n) ? ' av' : ''}" data-nokkel="${escapeAttr(n)}" style="--farge: var(--ror-${FARGE[lKode(kode)] || 'p6'})">`
          + `${tittel(`${kode} nr. ${i + 1} · ${m(lengde(l.punkter))} m`)}<polyline class="geminitreff" points="${strek(l)}"/>`
          + `<polyline class="geministrek" points="${strek(l)}"/></g>`;
      }).join('')).join('');
      const pkt = [...pg].map(([kode, qs]) => qs.map(q => {
        const n = GeminiGmi.nokkelP(q), [cx, cy] = xy(q).split(',');
        return `<g class="geminiobj${ute.has(n) ? ' av' : ''}" data-nokkel="${escapeAttr(n)}">`
          + `${tittel(`${kode} · ${q.id} · høyde ${m(q.z)}`)}<circle class="geminiprikk" data-r="${GeminiGmi.KUMKODER.includes(pKode(kode)) ? 5 : 3.5}" cx="${cx}" cy="${cy}"/></g>`;
      }).join('')).join('');
      kart = `<div class="geminikart"><svg id="geminiKart" viewBox="${vb.join(' ')}" data-hele="${vb.join(' ')}"
          preserveAspectRatio="xMidYMid meet" role="img" aria-label="Kart: klikk på et rør eller punkt for å ta det med eller bort">
          <g>${bak}</g><g>${ror}</g><g>${pkt}</g></svg>
        <div class="geminikartknapper"><button class="knapp liten" type="button" data-zoom="1.5" title="Zoom inn">+</button>
          <button class="knapp liten" type="button" data-zoom="0.667" title="Zoom ut">−</button>
          <button class="knapp liten" type="button" data-zoom="hele">Hele anlegget</button></div></div>
        <p class="hjelpetekst">Klikk på et rør eller punkt i kartet for å ta det bort eller med igjen. Hold musa over for
          navn. Rødt og stiplet er tatt bort. Rull eller bruk + og − for å zoome, dra for å flytte. Grått kommer ikke
          med (se «Ikke med» under).</p>`;
    }

    return `<p class="notis">Her er alt som kommer med i fila. Ta bort det som ikke skal leveres – i kartet, eller med
      haken i lista: en hel kode med haken i overskriften, eller én og én. Det du tar bort, huskes i prosjektet.</p>
      <p id="geminiTelling" class="geminisum"></p>
      ${kart}
      ${ldel ? `<fieldset class="geminidel" data-oversikt="ledning"><legend>Ledninger</legend>${ldel}</fieldset>` : ''}
      ${pdel ? `<fieldset class="geminidel" data-oversikt="punkt"><legend>Punkt</legend>${pdel}</fieldset>` : ''}
      ${ikke ? `<fieldset class="geminidel"><legend>Ikke med</legend><ul class="geminiikke">${ikke}</ul>
        <p class="hjelpetekst">Gemini-koden for en hel kode endrer du i forrige steg.</p></fieldset>` : ''}
      <div id="geminiMangler" class="listeboks"></div>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="geminiTilbake">← Tilbake</button>
        <button class="knapp" id="geminiAvbryt">Avbryt</button>
        <button class="knapp" id="geminiSosi">Lag SOSI (TT-format)</button>
        <button class="knapp primaer" id="geminiLag">Lag .gmi (TT-format)</button>
      </div>`;
  },

  /**
   * KARTET I «SE OVER»: klikk på et rør eller punkt slår det av eller på
   * (`bytt(nokkel)`), rulling og +/− zoomer rundt musa eller midten, og et
   * drag flytter kartet – et drag er ikke et klikk. Prikkene og strekene
   * holder samme størrelse på skjermen uansett zoom.
   */
  koblKart(svg, bytt) {
    const hele = svg.dataset.hele.split(' ').map(Number);
    let vb = hele.slice();
    // meter per skjermpiksel – med «meet» er det den trangeste retningen som gjelder
    const per = () => Math.max(vb[2] / Math.max(1, svg.clientWidth || 600), vb[3] / Math.max(1, svg.clientHeight || 400));
    const tegn = () => {
      svg.setAttribute('viewBox', vb.map(v => v.toFixed(3)).join(' '));
      const u = per();
      for (const c of svg.querySelectorAll('circle[data-r]')) c.setAttribute('r', (+c.dataset.r * u).toFixed(3));
    };
    /* Skjermpunkt → kartet, med «meet»: kartet er sentrert i boksen. */
    const tilKart = (cx, cy) => {
      const r = svg.getBoundingClientRect();
      const s = Math.min(r.width / vb[2], r.height / vb[3]) || 1;
      return [vb[0] + (cx - r.left - (r.width - vb[2] * s) / 2) / s, vb[1] + (cy - r.top - (r.height - vb[3] * s) / 2) / s];
    };
    const zoom = (f, cx, cy) => {
      const r = svg.getBoundingClientRect();
      const [mx, my] = cx == null ? [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2] : tilKart(cx, cy);
      const b = Math.min(hele[2] * 4, Math.max(2, vb[2] / f)), h = b * vb[3] / vb[2];
      vb = [mx - (mx - vb[0]) * b / vb[2], my - (my - vb[1]) * h / vb[3], b, h];
      if (!r.width) vb = hele.slice();
      tegn();
    };
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, { passive: false });
    let drag = null;
    svg.addEventListener('pointerdown', e => {
      drag = { x: e.clientX, y: e.clientY, vb: vb.slice(), flyttet: false, mal: e.target.closest('[data-nokkel]') };
      try { svg.setPointerCapture(e.pointerId); } catch (feil) { /* en peker som ikke er aktiv – dragget virker uten */ }
    });
    svg.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.flyttet && Math.hypot(dx, dy) < 5) return;
      drag.flyttet = true;
      const r = svg.getBoundingClientRect(), s = Math.min(r.width / vb[2], r.height / vb[3]) || 1;
      vb = [drag.vb[0] - dx / s, drag.vb[1] - dy / s, vb[2], vb[3]];
      tegn();
    });
    svg.addEventListener('pointerup', () => {
      const d = drag;
      drag = null;
      if (d && !d.flyttet && d.mal) bytt(d.mal.dataset.nokkel);
    });
    svg.addEventListener('pointercancel', () => { drag = null; });
    for (const k of svg.parentElement.querySelectorAll('[data-zoom]')) {
      k.addEventListener('click', () => {
        if (k.dataset.zoom === 'hele') { vb = hele.slice(); tegn(); } else zoom(+k.dataset.zoom);
      });
    }
    tegn();
    // størrelsen er først kjent når dialogen er tegnet
    requestAnimationFrame(tegn);
    return {
      /** Viser området [x0, y0, x1, y1] (kartets koordinater), med luft rundt. */
      vis(x0, y0, x1, y1) {
        const luft = Math.max(10, (x1 - x0) * 0.12, (y1 - y0) * 0.12);
        vb = [x0 - luft, y0 - luft, x1 - x0 + 2 * luft, y1 - y0 + 2 * luft];
        tegn();
      },
      hele() { vb = hele.slice(); tegn(); }
    };
  },

  /** Haken i en kodes overskrift følger radene: alle, ingen eller noen (strek). */
  oppdaterGruppe(det) {
    const bokser = [...det.querySelectorAll('tbody input[data-nokkel]')];
    const med = bokser.filter(b => b.checked).length;
    const g = det.querySelector('input[data-gruppe]');
    g.checked = med === bokser.length;
    g.indeterminate = med > 0 && med < bokser.length;
    det.querySelector('.geminitelle').textContent = `${med} av ${bokser.length} med`;
    for (const b of bokser) b.closest('tr').classList.toggle('geminiute', !b.checked);
  },

  /**
   * Lagrer det som er valgt bort – med angrepost når det er endret. Bare
   * nøkler til objekter som finnes, så lista ikke vokser med gamle rør.
   */
  lagreUte(ute) {
    const app = this.app, res = app.resultat, r = app.P.ror, g = r.gemini || {};
    const finnes = new Set(GeminiGmi.ledninger(app, res).map(GeminiGmi.nokkelL).concat(GeminiGmi.punkter(app, res).map(GeminiGmi.nokkelP)));
    const ny = {};
    for (const n of [...ute].sort()) if (finnes.has(n)) ny[n] = true;
    const gammel = {};
    for (const n of Object.keys(g.ute || {}).sort()) if (g.ute[n] === true) gammel[n] = true;
    if (JSON.stringify(ny) === JSON.stringify(gammel)) return;
    app.merk('Gemini – valgt bort');
    r.gemini = Object.assign({}, g, { ute: ny });
  },

  /** Merker feltene som står med et forslag – merket går bort når feltet røres. */
  merkForslag(rot, foreslatt) {
    for (const { del, kode, felt } of foreslatt) {
      let el;
      if (del === 'prosjekt') el = rot.querySelector(`[data-del="prosjekt"][data-felt="${felt}"]`);
      else {
        const tr = [...rot.querySelectorAll(`table[data-del="${del}"] tr[data-kode]`)].find(t => t.dataset.kode === kode);
        el = tr && tr.querySelector(`[data-felt="${felt}"]`);
      }
      if (el) el.classList.add('forslag');
    }
    const rort = e => { if (e.target && e.target.classList) e.target.classList.remove('forslag'); };
    for (const del of rot.querySelectorAll('.geminidel')) {
      del.addEventListener('input', rort);
      del.addEventListener('change', rort);
    }
  },

  /** Det som står i skjemaet, som innstillinger. Tomme tallfelt blir ''. */
  les(rot) {
    const tall = v => (String(v).trim() === '' ? '' : +v);
    const TALL = ['anleggsaar', 'noyaktighet', 'noyaktighetHoyde', 'ytreMm', 'breddeMm'];
    const prosjekt = {};
    for (const el of rot.querySelectorAll('[data-del="prosjekt"][data-felt]')) {
      const f = el.dataset.felt;
      prosjekt[f] = TALL.includes(f) ? tall(el.value) : el.value.trim();
    }
    const del = navn => {
      const ut = {};
      for (const tr of rot.querySelectorAll(`table[data-del="${navn}"] tr[data-kode]`)) {
        const s = {};
        for (const el of tr.querySelectorAll('[data-felt]')) s[el.dataset.felt] = TALL.includes(el.dataset.felt) ? tall(el.value) : el.value.trim();
        ut[tr.dataset.kode] = s;
      }
      return ut;
    };
    return { prosjekt, ledning: del('ledning'), punkt: del('punkt') };
  },

  /**
   * Lagrer det som står – med angrepost. GUID-ene blir liggende, og det som
   * var lagret for GML-dialogen før (andre felt), står der det står.
   */
  lagre(inn) {
    const app = this.app, r = app.P.ror, g = r.gemini || {};
    this.husk(inn);
    const flett = (gammel, ny) => {
      const ut = Object.assign({}, gammel);
      for (const [k, v] of Object.entries(ny)) ut[k] = Object.assign({}, (gammel || {})[k], v);
      return ut;
    };
    const nyP = Object.assign({}, g.prosjekt, inn.prosjekt), nyL = flett(g.ledning, inn.ledning), nyPk = flett(g.punkt, inn.punkt);
    if (JSON.stringify({ p: g.prosjekt, l: g.ledning, k: g.punkt }) === JSON.stringify({ p: nyP, l: nyL, k: nyPk })) return;
    app.merk('Gemini-innstillinger');
    r.gemini = Object.assign({}, g, { prosjekt: nyP, ledning: nyL, punkt: nyPk });
  },

  /**
   * Lager fila fra det lagrede. Mangler noe: ingen fil, og lista returneres.
   * @param {'gmi'|'sosi'} format
   * @returns {{ok: boolean, mangler: string[]}}
   */
  lagFil(format = 'gmi') {
    const app = this.app, res = app.resultat;
    const m = GeminiGmi.mangler(app, res);
    if (m.length) return { ok: false, mangler: m };
    /* GUID-ene er ingen angrepost: de angres ikke (GeminiGml.beholdGuid). */
    if (GeminiGmi.sikreGuid(app, res) && typeof app.planleggAutolagring === 'function') app.planleggAutolagring();
    const o = GeminiGmi.objekter(app, res);
    let navn;
    if (format === 'sosi') {
      navn = Rapport.filnavn('_gemini_va.sos');
      Rapport.lastNed(navn, GeminiGmi.sosi(app, res), 'text/plain;charset=utf-8');
    } else {
      navn = Rapport.filnavn('_gemini_va.gmi');
      // Windows-1252, som TT-fila – Gemini leser æøå i feltnavnene slik
      Rapport.lastNed(navn, GeminiGmi.tilBytes(GeminiGmi.gmi(app, res)), 'application/octet-stream');
    }
    const ute = GeminiGmi.utenfor(app, res);
    Rapport.eksportsvar(`Eksporterte ${navn}: ${o.L.length} ledninger og ${o.P.length} punkt (TT-format)`
      + (ute.length ? ' · ' + ute.join(' · ') : ''), ute.length > 0);
    return { ok: true, mangler: [] };
  },

  /** Åpner dialogen. Svarer når den lukkes: 'avbrutt', 'lagret' eller 'fil'. */
  apne() {
    if (!this.kan()) {
      Rapport.eksportsvar('Gemini VA-filene lages fra et innmålt røranlegg – åpne et og prøv igjen.', true);
      return Promise.resolve('avbrutt');
    }
    return new Promise(los => {
      const boks = document.getElementById('dialog');
      const ramme = boks.querySelector('.dialogboks');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      const tittel = document.getElementById('dialogtittel');
      const visMangler = (m, hode = '⚠ Fila er ikke laget – dette mangler:') => {
        innhold.querySelector('#geminiMangler').innerHTML = m.length
          ? `<div class="merke-varsel">${escapeHtml(hode)}</div><ul>${m.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
          : '';
      };
      let avgjort = false;
      const gammelLukk = lukkeknapp.onclick;
      const taste = e => { if (e.key === 'Escape') lukk('avbrutt'); };
      const lukk = svar => {
        if (avgjort) return;
        avgjort = true;
        boks.classList.add('skjult');
        if (ramme) ramme.classList.remove('bred');
        lukkeknapp.onclick = gammelLukk;
        document.removeEventListener('keydown', taste);
        los(svar);
      };
      lukkeknapp.onclick = () => lukk('avbrutt');

      this._valgt = null;
      /* STEG 1: kodene. «Se over» lagrer og går videre. */
      const steg1 = bevar => {
        tittel.textContent = 'Til Gemini VA';
        const f = this.forslag();
        innhold.innerHTML = this.html(f);
        this.merkForslag(innhold, f.foreslatt);
        if (bevar) this.settTilbake(innhold, bevar);
        this.koblKodekart(innhold);
        this.koblAlle(innhold);
        innhold.querySelector('#geminiAvbryt').onclick = () => lukk('avbrutt');
        innhold.querySelector('#geminiLagre').onclick = () => {
          this.lagre(this.les(innhold));
          this.app.status('Gemini-innstillingene er lagret i prosjektet');
          lukk('lagret');
        };
        innhold.querySelector('#geminiNeste').onclick = () => {
          this.lagre(this.les(innhold));
          steg2();
        };
        /* ✕ og «Hent tilbake»: det som står i skjemaet, står der etterpå også –
           uten å lagres, så et forslag fortsatt er et forslag (gul ramme). */
        const bytt = async (kode, vis) => {
          const y = innhold.scrollTop, bevar = this.taVare(innhold);
          await this.visKode(kode, vis);
          if (avgjort) return;
          steg1(bevar);
          innhold.scrollTop = y;
          this.app.status(`${kode} er ${vis ? 'med igjen' : 'tatt bort fra kartet og fila'} – kan angres`);
        };
        for (const b of innhold.querySelectorAll('[data-bort]')) b.onclick = () => bytt(b.dataset.bort, false);
        /* NYTT NAVN: skrives i cellen og gjelder når feltet forlates eller Enter
           trykkes. Esc setter det gamle navnet tilbake i feltet. */
        for (const inn of innhold.querySelectorAll('input.geminikodenavn')) {
          let ferdig = false;
          inn.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); inn.blur(); }
            if (e.key === 'Escape') { e.stopPropagation(); inn.value = inn.dataset.gammel; inn.blur(); }
          });
          inn.addEventListener('change', async () => {
            const fra = inn.dataset.gammel, til = inn.value.trim();
            if (ferdig || !til || til === fra) { inn.value = fra; return; }
            ferdig = true;
            const y = innhold.scrollTop, bevar = this.taVare(innhold);
            // det som sto i raden, står i raden med det nye navnet
            for (const [k, v] of [...bevar]) {
              const [del, kode, felt] = k.split('\u0001');
              if (kode === fra && !bevar.has([del, til, felt].join('\u0001'))) bevar.set([del, til, felt].join('\u0001'), v);
            }
            const fantes = !!(this.app.P.ror.koder || {})[til];
            const n = await this.giNavn(fra, til);
            if (this._valgt === fra) this._valgt = til;
            if (avgjort) return;
            steg1(bevar);
            innhold.scrollTop = y;
            this.app.status(n ? `${n} punkt heter nå «${til}»${fantes ? ' – slått sammen med koden som het det fra før' : ''}. Gjelder i kartet og fila – kan angres`
              : 'Ingenting å endre');
          });
        }
        for (const b of innhold.querySelectorAll('[data-tilbake]')) b.onclick = () => bytt(b.dataset.tilbake, true);
        innhold.scrollTop = 0;
      };

      /* STEG 2: se over og ta bort – så SOSI eller .gmi. */
      const steg2 = () => {
        tittel.textContent = 'Til Gemini VA – se over';
        const ute = GeminiGmi.uteSett(this.app);
        innhold.innerHTML = this.htmlOversikt(ute);
        const app = this.app, res = app.resultat;
        const oppdater = () => {
          const L = GeminiGmi.medLedninger(app, res, ute).length, P = GeminiGmi.medPunkter(app, res, ute).length;
          innhold.querySelector('#geminiTelling').textContent = `I fila: ${L} ledning${L === 1 ? '' : 'er'} og ${P} punkt`;
          visMangler(GeminiGmi.mangler(app, res, ute), '⚠ Dette mangler før fila kan lages:');
        };
        /* Ett sted å slå av og på: lista og kartet viser det samme. */
        const boks = new Map(), iKart = new Map();
        for (const b of innhold.querySelectorAll('tbody input[data-nokkel]')) boks.set(b.dataset.nokkel, b);
        for (const o of innhold.querySelectorAll('#geminiKart [data-nokkel]')) iKart.set(o.dataset.nokkel, o);
        const sett = (nokler, med) => {
          const berort = new Set();
          for (const n of nokler) {
            if (med) ute.delete(n); else ute.add(n);
            const b = boks.get(n);
            if (b) { b.checked = med; berort.add(b.closest('details.geminigruppe')); }
            const o = iKart.get(n);
            if (o) o.classList.toggle('av', !med);
          }
          for (const det of berort) if (det) this.oppdaterGruppe(det);
          oppdater();
        };
        for (const det of innhold.querySelectorAll('details.geminigruppe')) {
          this.oppdaterGruppe(det);
          det.querySelector('input[data-gruppe]').addEventListener('change', e =>
            sett([...det.querySelectorAll('tbody input[data-nokkel]')].map(b => b.dataset.nokkel), e.target.checked));
          for (const b of det.querySelectorAll('tbody input[data-nokkel]')) {
            b.addEventListener('change', () => sett([b.dataset.nokkel], b.checked));
            // musa over en rad viser hvor den er i kartet
            const tr = b.closest('tr'), o = iKart.get(b.dataset.nokkel);
            if (o) {
              tr.addEventListener('mouseenter', () => o.classList.add('markert'));
              tr.addEventListener('mouseleave', () => o.classList.remove('markert'));
            }
          }
        }
        const svg = innhold.querySelector('#geminiKart');
        if (svg) this.koblKart(svg, n => sett([n], ute.has(n)));
        oppdater();
        innhold.querySelector('#geminiAvbryt').onclick = () => lukk('avbrutt');
        innhold.querySelector('#geminiTilbake').onclick = () => { this.lagreUte(ute); steg1(); };
        const lag = format => {
          this.lagreUte(ute);
          let svar;
          try { svar = this.lagFil(format); } catch (e) {
            console.error('Gemini-fila feilet', e);
            svar = { ok: false, mangler: ['Fila kunne ikke skrives: ' + e.message] };
          }
          if (svar.ok) lukk('fil'); else visMangler(svar.mangler);
        };
        innhold.querySelector('#geminiLag').onclick = () => lag('gmi');
        innhold.querySelector('#geminiSosi').onclick = () => lag('sosi');
        innhold.scrollTop = 0;
      };

      steg1();
      document.addEventListener('keydown', taste);
      if (ramme) ramme.classList.add('bred');
      boks.classList.remove('skjult');
    });
  }
};

if (typeof module !== 'undefined') module.exports = GeminiUI;
