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
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row">${escapeHtml(kode)}</th><td class="tall">${f.antall.ledning.get(kode)}</td>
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
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row">${escapeHtml(kode)}</th><td class="tall">${f.antall.punkt.get(kode)}</td>
        <td>${v('fcode', 'punkt', '– ikke med –')}</td><td>${v('kumform', 'kumform', '–')}</td>
        <td>${tall(kode, 'breddeMm', s.breddeMm, 'min="1" step="1"')}</td>
        <td>${v('hoyderef', 'hoyderef')}</td><td>${v('stedfesting', 'stedfesting')}</td></tr>`;
    };
    const punkter = [...f.antall.punkt.keys()];
    const punktdel = punkter.length ? `<fieldset class="geminidel"><legend>Punkt – alle målte punkt, én rad per kode</legend>
      <p class="hjelpetekst">Kummene står først. Velg en Gemini-kode for det som skal med; «– ikke med –» holder koden utenfor.</p>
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
      ${prosjekt}${ledningdel}${punktdel}
      <div id="geminiMangler" class="listeboks"></div>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="geminiAvbryt">Avbryt</button>
        <button class="knapp" id="geminiLagre">Lagre</button>
        <button class="knapp primaer" id="geminiNeste">Se over og lag fila →</button>
      </div>`;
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

    return `<p class="notis">Her er alt som kommer med i fila. Ta bort haken for det som ikke skal leveres –
      en hel kode med haken i overskriften, eller én og én. Det du tar bort, huskes i prosjektet.</p>
      <p id="geminiTelling" class="geminisum"></p>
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

      /* STEG 1: kodene. «Se over» lagrer og går videre. */
      const steg1 = () => {
        tittel.textContent = 'Til Gemini VA';
        const f = this.forslag();
        innhold.innerHTML = this.html(f);
        this.merkForslag(innhold, f.foreslatt);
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
        for (const det of innhold.querySelectorAll('details.geminigruppe')) {
          this.oppdaterGruppe(det);
          det.querySelector('input[data-gruppe]').addEventListener('change', e => {
            for (const b of det.querySelectorAll('tbody input[data-nokkel]')) {
              b.checked = e.target.checked;
              if (b.checked) ute.delete(b.dataset.nokkel); else ute.add(b.dataset.nokkel);
            }
            this.oppdaterGruppe(det);
            oppdater();
          });
          for (const b of det.querySelectorAll('tbody input[data-nokkel]')) {
            b.addEventListener('change', () => {
              if (b.checked) ute.delete(b.dataset.nokkel); else ute.add(b.dataset.nokkel);
              this.oppdaterGruppe(det);
              oppdater();
            });
          }
        }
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
