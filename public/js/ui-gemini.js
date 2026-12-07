'use strict';
/**
 * «Til Gemini VA» – dialogen der brukeren fyller inn det Norsk Vann-GML-en
 * krever og programmet ikke vet, og knappen som lager fila (geminigml.js).
 *
 * FORSLAG ER IKKE SVAR. Skjemaet foreslår det programmet kan lese av koden
 * (bruk fra systemet, ytre diameter fra dimensjonen, kumbredden), men ingen
 * ting skrives i fila før brukeren har lagret det. Høydereferansen – hva
 * landmåleren målte på – foreslås aldri: den kan bare brukeren svare på.
 */
const GeminiUI = {
  app: null,
  /** Nøkkelen for det som huskes til neste prosjekt – i nettleseren, på denne maskinen. */
  SIST: 'massekalk.gemini.sist',

  /** Det som ble valgt sist, eller tomt. Ødelagt lagring er det samme som ingenting. */
  sist() {
    try {
      const v = JSON.parse(localStorage.getItem(this.SIST) || 'null');
      return v && typeof v === 'object' ? GeminiGml.tilHusk({}, v) : { prosjekt: {}, ledning: {}, kum: {} };
    } catch (e) { return { prosjekt: {}, ledning: {}, kum: {} }; }
  },

  /** Husker valgene til neste prosjekt. Går det ikke (privat modus, fullt), gjør det ingenting. */
  husk(inn) {
    try { localStorage.setItem(this.SIST, JSON.stringify(GeminiGml.tilHusk(inn, this.sist()))); } catch (e) { /* bare et forslag */ }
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

  /** Kodene i dialogen, med antallet: ledningskodene og kumkodene. */
  koder() {
    const app = this.app, res = app.resultat;
    const telle = liste => liste.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
    return {
      ledning: telle(GeminiGml.ledninger(app, res).map(l => l.kode)),
      kum: telle(GeminiGml.kummer(app, res).map(k => k.nokkel))
    };
  },

  /**
   * Det skjemaet starter med: det lagrede, ellers et forslag.
   *
   * BARE DET SOM KAN LESES AV DATAENE, ELLER SOM BRUKEREN VALGTE SIST,
   * FORESLÅS (spesifikasjonen: ingen verdier gjettes). Prosjektnavnet, bruken
   * fra systemet, materialet og dimensjonen fra koden, at et kumpunkt er en
   * kum; dato, år og målemetode fra importen (GeminiGml.fraImporten); og det
   * brukeren valgte for samme kode i et annet prosjekt (GeminiGml.tilHusk).
   * Ellers ville form, funksjon, kummateriale og status vært gjetning – og
   * «Lag fila» lagrer det som står, så en gjetning ble skrevet i fila som om
   * brukeren hadde valgt den. Høydereferansen foreslås aldri.
   * `foreslatt` er feltene som har et forslag og ikke noe lagret: de merkes.
   */
  forslag() {
    const app = this.app, g = GeminiGml.innstillinger(app), koder = app.P.ror.koder || {};
    const { ledning, kum } = this.koder();
    const foreslatt = [];
    /** Det lagrede om det finnes, ellers forslaget – og forslag som ikke er tomme, noteres. */
    const fyll = (del, kode, forslag, lagret) => {
      const ut = Object.assign({}, forslag, lagret);
      for (const [felt, v] of Object.entries(forslag)) {
        if (v !== '' && !(lagret && Object.prototype.hasOwnProperty.call(lagret, felt))) foreslatt.push({ del, kode, felt });
      }
      return ut;
    };
    /* Rekkefølgen: det som er lagret i prosjektet vinner (fyll), så det som
       står i importen (dato, år, målemetode), så det brukeren valgte sist. */
    const sist = this.sist();
    const p = fyll('prosjekt', null, Object.assign({}, sist.prosjekt, GeminiGml.fraImporten(app.P.ror),
      { prosjektnavn: app.P.navn || '' }), g.prosjekt);
    const MAT = { PVC: 'PVC', PP: 'PP', PE: 'PE', PE100: 'PE100', PE80: 'PE80', PEH: 'PEH', GRP: 'GRP' };
    const L = {}, K = {};
    for (const kode of ledning.keys()) {
      const k = koder[kode] || Ror.tolkKode(kode);
      const mat = String((k && k.materiale) || '').toUpperCase().replace(/\s+/g, '');
      // det brukeren valgte for samme kode sist, går foran det koden sier
      L[kode] = fyll('ledning', kode, Object.assign({
        bruk: GeminiGml.BRUK_FRA_SYSTEM[k && k.system] || '', materiale: MAT[mat] || '',
        ytreMm: k && k.dim > 0 ? k.dim : ''
      }, sist.ledning[kode]), g.ledning[kode]);
    }
    for (const kode of kum.keys()) {
      const k = koder[kode] || Ror.tolkKode(kode);
      K[kode] = fyll('kum', kode, Object.assign({ kumtype: 'kum', breddeMm: k && k.dim > 0 ? k.dim : '' }, sist.kum[kode]),
        g.kum[kode]);
    }
    return { prosjekt: p, ledning: L, kum: K, antall: { ledning, kum }, foreslatt };
  },

  /** En nedtrekksliste fra kodelistene, med «velg» først. */
  valg(liste, verdi, attr) {
    const v = verdi == null ? '' : String(verdi);
    return `<select class="minivalg" ${attr}><option value="">– velg –</option>${GeminiGml.KODER[liste].map(([k, t]) =>
      `<option value="${escapeAttr(k)}"${k === v ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>`;
  },

  html(f) {
    const p = f.prosjekt;
    const felt = (navn, tekst, inn) => `<label class="geminifelt"><span>${escapeHtml(tekst)}</span>${inn}</label>`;
    const pv = (navn, type = 'text', ekstra = '') =>
      `<input type="${type}" data-del="prosjekt" data-felt="${navn}" value="${escapeAttr(p[navn] == null ? '' : p[navn])}" ${ekstra}>`;
    const pvalg = (navn, liste) => this.valg(liste, p[navn], `data-del="prosjekt" data-felt="${navn}"`);
    const prosjekt = `<fieldset class="geminidel"><legend>Prosjekt</legend><div class="geminifelter">
      ${felt('prosjektnavn', 'Prosjektnavn', pv('prosjektnavn'))}
      ${felt('anleggsaar', 'Anleggsår', pv('anleggsaar', 'number', 'min="1800" max="2200" step="1"'))}
      ${felt('datafangstdato', 'Innmålt dato', pv('datafangstdato', 'date'))}
      ${felt('eiertype', 'Eier', pvalg('eiertype', 'eiertype'))}
      ${felt('eier', 'Eierens navn (valgfritt)', pv('eier'))}
      ${felt('status', 'Status', pvalg('status', 'status'))}
      ${felt('malemetode', 'Målemetode', pvalg('malemetode', 'malemetode'))}
      ${felt('malemetodeHoyde', 'Målemetode høyde', pvalg('malemetodeHoyde', 'malemetodeHoyde'))}
      ${felt('noyaktighet', 'Nøyaktighet (cm, valgfritt)', pv('noyaktighet', 'number', 'min="0" step="1"'))}
      ${felt('noyaktighetHoyde', 'Nøyaktighet høyde (cm, valgfritt)', pv('noyaktighetHoyde', 'number', 'min="0" step="1"'))}
      ${felt('stedfestingsforhold', 'Stedfestingsforhold', pvalg('stedfestingsforhold', 'stedfestingsforhold'))}
    </div></fieldset>`;

    const lrad = (kode, s) => {
      const v = (navn, liste) => this.valg(liste, s[navn], `data-felt="${navn}" aria-label="${escapeAttr(kode)}: ${navn}"`);
      const t = (navn, ekstra = '') => `<input class="minitall" type="number" data-felt="${navn}" value="${escapeAttr(s[navn] == null ? '' : s[navn])}" ${ekstra} aria-label="${escapeAttr(kode)}: ${navn}">`;
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row">${escapeHtml(kode)}</th><td class="tall">${f.antall.ledning.get(kode)}</td>
        <td>${v('bruk', 'bruk')}</td><td>${v('materiale', 'materiale')}</td>
        <td>${t('ytreMm', 'min="1" step="1"')}</td><td>${t('indreMm', 'min="1" step="0.1"')}</td>
        <td>${v('trykkforhold', 'trykkforhold')}</td><td>${v('trykklasse', 'trykklasse')}</td>
        <td>${v('hoydereferanse', 'hoydereferanse')}</td><td>${v('ledningsform', 'ledningsform')}</td>
        <td>${v('funksjon', 'funksjon')}</td>
        <td><input class="minitekst" type="text" inputmode="numeric" data-felt="nobb" placeholder="ukjent" value="${escapeAttr(s.nobb || '')}" aria-label="${escapeAttr(kode)}: NOBB-nummer"></td></tr>`;
    };
    const ledninger = [...f.antall.ledning.keys()];
    const ledningdel = ledninger.length ? `<fieldset class="geminidel"><legend>Ledninger – én rad per kode</legend>
      <div class="geminirull"><table class="geminitabell" data-del="ledning"><thead><tr><th scope="col">Kode</th><th scope="col">Rør</th>
      <th scope="col">Bruk</th><th scope="col">Materiale</th><th scope="col">Ytre ⌀ mm</th><th scope="col">Indre ⌀ mm</th>
      <th scope="col" title="Gjelder avløp og overvann">Trykkforhold</th><th scope="col" title="Påkrevd for vann">Trykklasse</th>
      <th scope="col" title="Hva høyden i innmålingen er målt på">Høydereferanse</th><th scope="col">Form</th>
      <th scope="col">Funksjon</th><th scope="col">NOBB-nr</th></tr></thead>
      <tbody>${ledninger.map(k => lrad(k, f.ledning[k])).join('')}</tbody></table></div></fieldset>` : '';

    const krad = (kode, s) => {
      const v = (navn, liste) => this.valg(liste, s[navn], `data-felt="${navn}" aria-label="${escapeAttr(kode)}: ${navn}"`);
      const kb = s.kumbruk || {};
      const boks = b => `<label class="geminikryss"><input type="checkbox" data-kumbruk="${b}"${kb[b] === true ? ' checked' : ''}> ${b}</label>`;
      return `<tr data-kode="${escapeAttr(kode)}"><th scope="row">${escapeHtml(kode)}</th><td class="tall">${f.antall.kum.get(kode)}</td>
        <td>${v('kumtype', 'kumtype')}</td><td>${v('kumform', 'kumform')}</td>
        <td><input class="minitall" type="number" min="1" step="1" data-felt="breddeMm" value="${escapeAttr(s.breddeMm == null ? '' : s.breddeMm)}" aria-label="${escapeAttr(kode)}: bredde"></td>
        <td>${v('konstruksjon', 'kumkonstruksjon')}</td><td>${v('konstruksjonsmateriale', 'konstruksjonsmateriale')}</td>
        <td>${v('stige', 'stige')}</td><td>${['vann', 'spillvann', 'overvann', 'felles'].map(boks).join(' ')}</td>
        <td>${v('hoydereferanse', 'hoydereferanse')}</td></tr>`;
    };
    const kummer = [...f.antall.kum.keys()];
    const kumdel = kummer.length ? `<fieldset class="geminidel"><legend>Kummer – én rad per kode</legend>
      <div class="geminirull"><table class="geminitabell" data-del="kum"><thead><tr><th scope="col">Kode</th><th scope="col">Antall</th>
      <th scope="col">Kumtype</th><th scope="col">Form</th><th scope="col">Bredde mm</th><th scope="col">Konstruksjon</th>
      <th scope="col">Materiale</th><th scope="col">Stige</th><th scope="col">Brukes til</th>
      <th scope="col" title="Hva høyden i innmålingen er målt på">Høydereferanse</th></tr></thead>
      <tbody>${kummer.map(k => krad(k, f.kum[k])).join('')}</tbody></table></div></fieldset>` : '';

    return `<p class="notis">GML etter Norsk Vann «Ledningsdata AsBuilt» 2.2, som Gemini VA leser. Felt med
      <span class="forslag geminiforklaring">gul ramme</span> er forslag – lest av importen og koden, eller det du valgte
      sist – og ikke lagret ennå. Sjekk dem.
      Resten fyller du inn; høydereferansen er hva høyden i innmålingen er målt på.</p>
      ${prosjekt}${ledningdel}${kumdel}
      <div id="geminiMangler" class="listeboks"></div>
      <div class="knapperad" style="justify-content:flex-end">
        <button class="knapp" id="geminiAvbryt">Avbryt</button>
        <button class="knapp" id="geminiLagre">Lagre</button>
        <button class="knapp primaer" id="geminiLag">Lag fila</button>
      </div>`;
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
    const prosjekt = {};
    for (const el of rot.querySelectorAll('[data-del="prosjekt"][data-felt]')) {
      const f = el.dataset.felt;
      prosjekt[f] = ['anleggsaar', 'noyaktighet', 'noyaktighetHoyde'].includes(f) ? tall(el.value) : el.value.trim();
    }
    const rader = del => [...rot.querySelectorAll(`table[data-del="${del}"] tr[data-kode]`)];
    const ledning = {}, kum = {};
    for (const tr of rader('ledning')) {
      const s = {};
      for (const el of tr.querySelectorAll('[data-felt]')) {
        s[el.dataset.felt] = ['ytreMm', 'indreMm'].includes(el.dataset.felt) ? tall(el.value) : el.value.trim();
      }
      ledning[tr.dataset.kode] = s;
    }
    for (const tr of rader('kum')) {
      const s = { kumbruk: {} };
      for (const el of tr.querySelectorAll('[data-felt]')) s[el.dataset.felt] = el.dataset.felt === 'breddeMm' ? tall(el.value) : el.value;
      for (const el of tr.querySelectorAll('[data-kumbruk]')) s.kumbruk[el.dataset.kumbruk] = el.checked;
      kum[tr.dataset.kode] = s;
    }
    return { prosjekt, ledning, kum };
  },

  /** Lagrer det som står – med angrepost. GUID-ene blir liggende. */
  lagre(inn) {
    const app = this.app, r = app.P.ror;
    this.husk(inn);
    const for_ = JSON.stringify({ p: (r.gemini || {}).prosjekt, l: (r.gemini || {}).ledning, k: (r.gemini || {}).kum });
    if (for_ === JSON.stringify({ p: inn.prosjekt, l: inn.ledning, k: inn.kum })) return;
    app.merk('Gemini-innstillinger');
    r.gemini = Object.assign({}, r.gemini, { prosjekt: inn.prosjekt, ledning: Object.assign({}, (r.gemini || {}).ledning, inn.ledning),
      kum: Object.assign({}, (r.gemini || {}).kum, inn.kum) });
  },

  /**
   * Lager fila fra det lagrede. Mangler noe: ingen fil, og lista returneres.
   * @returns {{ok: boolean, mangler: string[]}}
   */
  lagFil() {
    const app = this.app, res = app.resultat;
    const m = GeminiGml.mangler(app, res);
    if (m.length) return { ok: false, mangler: m };
    /* GUID-ene er ingen angrepost: de angres ikke (GeminiGml.beholdGuid), så
       en post for dem ville ikke angret noe. Prosjektet lagres likevel. */
    if (GeminiGml.sikreGuid(app, res) && typeof app.planleggAutolagring === 'function') app.planleggAutolagring();
    const xml = GeminiGml.gml(app, res);
    const navn = Rapport.filnavn('_gemini_va.gml');
    Rapport.lastNed(navn, xml, 'application/gml+xml;charset=utf-8');
    const nL = (xml.match(/<app:VA_(Vann|Avløps|Overvanns)ledning /g) || []).length;
    const nK = (xml.match(/<app:VA_Kum /g) || []).length;
    const ute = GeminiGml.utenfor(app, res);
    Rapport.eksportsvar(`Eksporterte ${navn}: ${nL} ledninger og ${nK} kummer (Norsk Vann AsBuilt 2.2)`
      + (ute.length ? ' · ' + ute.join(' · ') : ''), ute.length > 0);
    return { ok: true, mangler: [] };
  },

  /** Åpner dialogen. Svarer når den lukkes: 'avbrutt', 'lagret' eller 'fil'. */
  apne() {
    if (!this.kan()) {
      Rapport.eksportsvar('Gemini VA-fila lages fra et innmålt røranlegg – åpne et og prøv igjen.', true);
      return Promise.resolve('avbrutt');
    }
    return new Promise(los => {
      const boks = document.getElementById('dialog');
      const ramme = boks.querySelector('.dialogboks');
      const innhold = document.getElementById('dialoginnhold');
      const lukkeknapp = document.getElementById('dialogLukk');
      document.getElementById('dialogtittel').textContent = 'Til Gemini VA';
      const f = this.forslag();
      innhold.innerHTML = this.html(f);
      this.merkForslag(innhold, f.foreslatt);
      const visMangler = m => {
        innhold.querySelector('#geminiMangler').innerHTML = m.length
          ? `<div class="merke-varsel">⚠ Fila er ikke laget – dette mangler:</div><ul>${m.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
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
      innhold.querySelector('#geminiAvbryt').onclick = () => lukk('avbrutt');
      innhold.querySelector('#geminiLagre').onclick = () => {
        this.lagre(this.les(innhold));
        this.app.status('Gemini-innstillingene er lagret i prosjektet');
        lukk('lagret');
      };
      innhold.querySelector('#geminiLag').onclick = () => {
        this.lagre(this.les(innhold));
        let svar;
        try { svar = this.lagFil(); } catch (e) {
          console.error('Gemini-fila feilet', e);
          svar = { ok: false, mangler: ['Fila kunne ikke skrives: ' + e.message] };
        }
        if (svar.ok) lukk('fil'); else visMangler(svar.mangler);
      };
      document.addEventListener('keydown', taste);
      if (ramme) ramme.classList.add('bred');
      boks.classList.remove('skjult');
    });
  }
};

if (typeof module !== 'undefined') module.exports = GeminiUI;
