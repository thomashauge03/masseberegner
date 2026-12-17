'use strict';
/**
 * Innmålte rør til kommunen i TT-FORMATET – slik entreprenøren TT leverer
 * til Gemini VA: Gemini sin egen tekstfil (.gmi) og en SOSI-fil med de samme
 * feltene.
 *
 * HVORFOR. Kommunen fikk ikke opp noe av SOSI-fila eller Norsk Vann-GML-en
 * vi sendte. Eksempelfilene fra TT leser de. Begge filene her er bygd etter
 * dem, felt for felt: feltnavnene, rekkefølgen, kodene (VL, SP, OV, KUM,
 * TOPP_UTVENDIG, ÅPEN_GRØ …) og tallformatet.
 *
 * BARE KODER VI HAR SETT I TT-FILENE. Kodelistene under er det TT-filene
 * bruker – en verdi vi ikke har sett der, står ikke i listene. Unntaket er
 * merket i lista (AF, PP).
 *
 * INGENTING GJETTES. Det fila krever og programmet ikke vet – rørkode i
 * Gemini, materiale, høydereferanse, hvem som målte – fylles inn i dialogen
 * «Til Gemini VA» og ligger i `ror.gemini`. Mangler noe, skrives ingen fil;
 * `mangler` sier hva.
 *
 * TALLENE SLIK DE BLE MÅLT, i fila sin sone, i millimeter.
 *
 * Ren modul uten DOM.
 */
const GeminiGmi = (() => {
  const _ror = () => (typeof Ror !== 'undefined' ? Ror : require('./ror.js'));
  const _rex = () => (typeof RorEksport !== 'undefined' ? RorEksport : require('./roreksport.js'));
  const _gml = () => (typeof GeminiGml !== 'undefined' ? GeminiGml : require('./geminigml.js'));

  /* KODELISTENE – verdien i fila og teksten dialogen viser. */
  const KODER = {
    ledning: [['VL', 'VL – vannledning'], ['SP', 'SP – spillvann'], ['SPP', 'SPP – spillvann, pumpeledning'],
      ['OV', 'OV – overvann'], ['DR', 'DR – drens'], ['AF', 'AF – felles avløp (ikke i TT-fila)'],
      ['IKKE', '– ikke med (kabel, fiber, trekkerør) –']],
    material: [['PVC', 'PVC'], ['PE', 'PE'], ['PP', 'PP (ikke i TT-fila)']],
    punkt: [['KUM', 'KUM – kum (bunnløp)'], ['LOK', 'LOK – kumlokk'], ['SAN', 'SAN – sandfangkum'],
      ['SLS', 'SLS – lokk/rist på sandfang'], ['SLG', 'SLG – slukkum'], ['SLU', 'SLU – slukrist'],
      ['KRN', 'KRN – stoppekran']],
    hoyderef: [['TOPP_UTVENDIG', 'Topp utvendig'], ['BUNN_INNVENDIG', 'Bunn innvendig']],
    stedfesting: [['ÅPEN_GRØ', 'Åpen grøft'], ['DELV_LUKK_GRØ', 'Delvis lukket grøft'], ['ÅPEN_KUM', 'Åpen kum']],
    aarsak: [['NYTT', 'Nytt anlegg'], ['PÅVI', 'Påvist (eksisterende)']],
    kumform: [['R', 'Rund']],
    malemetode: [['96', '96 GNSS fasemåling RTK'], ['97', '97 GNSS float-løsning'], ['11', '11 Totalstasjon'],
      ['92', '92 GNSS kodemåling'], ['15', '15 Utmål'], ['10', '10 Terrengmålt, uspesifisert'], ['99', '99 Ukjent']]
  };
  const iListe = (liste, v) => KODER[liste].some(([k]) => k === v);
  /* Kodene der punktet er en kum med bunnløp – de har form, og måles i åpen kum. */
  const KUMKODER = ['KUM', 'SAN', 'SLG'];

  /* FELTENE, slik TT-fila har dem – samme navn og rekkefølge. */
  const FELT_L = ['S_OBJID', 'S_FCODE', 'Nett_type', 'Material', 'Dimensjon', 'VertikalDimensjon', 'InnvendigUtvendig',
    'Tykkelse', 'Rørform', 'SDR', 'Ringstivhet', 'Trykklasse', 'S_HYPERLINK', 'NOBB-VAVVS-nr', 'Anleggsår', 'Datafangstdato',
    'Innmålt_av', 'Saksnummer', 'Høydereferanse', 'Målemetode', 'Nøyaktighet', 'MålemetodeHøyde', 'NøyaktighetHøyde',
    'Stedfestingsforhold', 'Stedfestingsårsak', 'Synbarhet', 'Merknad', 'Eier', 'Vertikalnivå', 'MaksAvvikHorisontalt',
    'MaksAvvikVertikalt', 'DATAFANGSTDATO', 'KVALITET', 'OBJTYPE', 'OPPDATERINGSDATO', 'REGISTRERINGSVERSJON', 'SLUTTDATO'];
  const FELT_P = ['S_OBJID', 'S_FCODE', 'Type', 'Kumform', 'Bredde', 'Lengde', 'InnvendigUtvendig', 'Tykkelse', 'Utvendig_høyde',
    'Avst_BunnInnvUnderUtv', 'Byggemetode', 'Adkomst', 'Kjegle', 'AnleggsID', 'S_HYPERLINK', 'NOBB-VAVVS-nr',
    'NOBB-VAVVS-nr-ramme', 'Anleggsår', 'Datafangstdato', 'Innmålt_av', 'Saksnummer', 'Høydereferanse', 'Målemetode',
    'Nøyaktighet', 'NøyaktighetHøyde', 'MålemetodeHøyde', 'Stedfestingsforhold', 'Stedfestingsårsak', 'Synbarhet', 'Merknad',
    'Eier', 'Vertikalnivå', 'MaksAvvikHorisontalt', 'MaksAvvikVertikalt', 'App', 'Comment', 'CreateTime', 'HRMS', 'Height',
    'HeightRefFile', 'HeightRefName', 'MountPoint', 'PDOP', 'Sats', 'SideDist', 'SideRefFile', 'SideRefName', 'SystemName',
    'ToolHeight', 'ToolName', 'VRMS', 'S_IMPORTDATE', 'S_IMPORTFILE', 'UpdateTime', 'POI', 'ToolPoint', 'timeStamp'];

  /** Det som er lagret – tomme deler når ingenting er det. */
  function innstillinger(app) {
    const g = (app.P.ror && app.P.ror.gemini) || {};
    return { prosjekt: g.prosjekt || {}, ledning: g.ledning || {}, punkt: g.punkt || {}, guid: g.guid || {},
      ute: g.ute && typeof g.ute === 'object' ? g.ute : {} };
  }

  const innmalt = (app, res) => !!(app.P.ror && !app.P.ror.plan && res && !res.plan && !res.skisse && res.bygg);

  /** Nøkkelen et objekt har – i GUID-lista og i lista over det som er valgt bort. */
  const nokkelL = l => 'l:' + l.id;
  const nokkelP = q => 'p:' + q.id;

  /**
   * VALGT BORT, ETT OG ETT OBJEKT. «Se over» før fila lages lar brukeren ta
   * bort enkeltledninger og enkeltpunkt (`ror.gemini.ute`, nøkkel → true).
   * Koden står som før – resten av objektene med den kommer med.
   */
  const uteSett = app => new Set(Object.keys(innstillinger(app).ute).filter(n => innstillinger(app).ute[n] === true));

  /** Ledningene: koden og punktene slik de ble målt. */
  const ledninger = (app, res) => (innmalt(app, res) ? _gml().ledninger(app, res) : []);
  /* «Ikke med»: kabel, fiber og trekkerør hører ikke til VA-leveransen. Et
     uttrykkelig valg – en kode uten valg er en mangel, ikke stille utelatt. */
  const ikkeMed = (app, kode) => (innstillinger(app).ledning[kode] || {}).fcode === 'IKKE';
  /** Ledningene som kommer med i filene. */
  const medLedninger = (app, res, ute = uteSett(app)) =>
    ledninger(app, res).filter(l => !ikkeMed(app, l.kode) && !ute.has(nokkelL(l)));

  /**
   * ALLE DE MÅLTE PUNKTENE – ikke bare dem programmet kjenner typen til.
   * Før var bare punkt med en type i eksporten (`RorEksport.punktobjekter`)
   * med, og kummer med koder som «SK 2 TOPP LOKK», «VK 6» og «sk2» falt
   * ut uten at dialogen viste dem. Nå står hver punktkode i dialogen; det er
   * Gemini-koden brukeren velger som avgjør om punktet er med.
   * Nøkkelen er koden i kodetabellen; `type` er programmets type, eller ''.
   */
  function punkter(app, res) {
    if (!innmalt(app, res)) return [];
    const R = _ror(), r = app.P.ror, koder = r.koder || {};
    const ut = [];
    for (const p of res.bygg.objekter || []) {
      if (![p.o, p.n, p.z].every(Number.isFinite)) continue;
      const nokkel = R.kanonisk(r, p.kode);
      ut.push({ nr: ut.length + 1, id: p.id, kode: p.kode, nokkel, type: R.punkttypeAv(koder[nokkel] || koder[p.kode], nokkel),
        o: p.o, n: p.n, z: p.z, tid: p.tid, maaltKode: p.maaltKode, lagtTil: !!p.lagtTil });
    }
    return ut;
  }

  /** Punktene med en Gemini-kode og ikke valgt bort – de som kommer med i filene. */
  function medPunkter(app, res, ute = uteSett(app)) {
    const g = innstillinger(app);
    return punkter(app, res).filter(q => g.punkt[q.nokkel] && iListe('punkt', g.punkt[q.nokkel].fcode) && !ute.has(nokkelP(q)));
  }

  /** Enkeltpunkt med ledningskode: ett punkt er ingen ledning, og kan ikke leveres som en. */
  function enslige(app, res) {
    if (!innmalt(app, res)) return [];
    const R = _ror(), r = app.P.ror;
    return (res.bygg.enslige || []).filter(p => [p.o, p.n, p.z].every(Number.isFinite))
      .map(p => ({ id: p.id, kode: p.kode, nokkel: R.kanonisk(r, p.kode), o: p.o, n: p.n, z: p.z }));
  }

  /* Ordene i en kode, som Ror.punkttype deler dem: «sk2» → SK 2. */
  const ordI = t => String(t || '').toUpperCase().replace(/_/g, ' ').replace(/\./g, ' ')
    .replace(/(\d)([A-ZÆØÅ])/g, '$1 $2').replace(/([A-ZÆØÅ])(\d)/g, '$1 $2').split(/\s+/).filter(Boolean);
  /* Kumnavn i innmålingen: SK (spillvann), VK (vann), OK/OVK (overvann), DK
     (drens), AFK (felles) – og lokket kummen er målt på. */
  const KUMORD = new Set(['SK', 'VK', 'OK', 'OVK', 'SPK', 'AFK', 'DK', 'KUM', 'KUMLOKK', 'LOKK', 'TOPPLOKK']);
  /**
   * Er dette en kum, etter koden? Programmets type «kum», eller et kumnavn
   * som «SK 2 TOPP LOKK», «VK 6», «sk2», «EKS. VK». Bare et forslag i dialogen.
   */
  const erKum = (kode, type) => type === 'kum' || ordI(kode).some(w => KUMORD.has(w) || /KUM$/.test(w));
  /**
   * Høydereferansen når koden selv sier den: «… TOPP LOKK», «topp rør» er
   * målt på toppen, «… BUNN» på bunnen. Ellers '' – da må brukeren svare.
   */
  function hoyderefFraKode(...tekster) {
    const ord = tekster.flatMap(ordI);
    const topp = ord.some(w => /^TOPP/.test(w) || /LOKK$/.test(w)), bunn = ord.some(w => /^BUNN/.test(w));
    return topp && !bunn ? 'TOPP_UTVENDIG' : bunn && !topp ? 'BUNN_INNVENDIG' : '';
  }

  const heltall = v => Number.isInteger(+v) && String(v).trim() !== '';
  const tom = v => v === undefined || v === null || String(v).trim() === '';
  const erDato = v => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  };

  /** DET SOM MANGLER FØR FILENE KAN SKRIVES – en linje per sted. Tom liste: klar. */
  function mangler(app, res, ute = uteSett(app)) {
    if (!innmalt(app, res)) return ['Bare innmålte røranlegg kan leveres til Gemini VA'];
    const g = innstillinger(app), p = g.prosjekt, ut = [], mp = [];
    const sone = +_rex().sosiSone(app, res);
    if (!(sone >= 31 && sone <= 36)) ut.push(`Fila er i UTM sone ${sone} – TT-formatet har EUREF89 UTM 31–36`);
    if (!heltall(p.anleggsaar) || +p.anleggsaar < 1800 || +p.anleggsaar > 2200) mp.push('anleggsår (fire siffer)');
    if (!erDato(p.datafangstdato)) mp.push('innmålt dato');
    if (tom(p.innmaltAv)) mp.push('innmålt av');
    if (!iListe('malemetode', String(p.malemetode))) mp.push('målemetode');
    if (!iListe('malemetode', String(p.malemetodeHoyde))) mp.push('målemetode høyde');
    if (!iListe('stedfesting', p.stedfesting)) mp.push('stedfestingsforhold');
    if (!iListe('aarsak', p.aarsak)) mp.push('stedfestingsårsak');
    // TT har nøyaktigheten på hvert objekt – den er med her også
    for (const [felt, navn] of [['noyaktighet', 'nøyaktighet'], ['noyaktighetHoyde', 'nøyaktighet høyde']]) {
      if (tom(p[felt]) || !heltall(p[felt]) || +p[felt] < 0) mp.push(navn + ' (hele cm)');
    }
    if (mp.length) ut.push('Prosjekt: mangler ' + mp.join(', '));

    const L = medLedninger(app, res, ute), P = medPunkter(app, res, ute);
    if (!L.length && !P.length) ut.push('Ingen ledninger eller punkt å levere');
    // en kode der alle ledningene er valgt bort, trenger ingen svar
    for (const kode of [...new Set(L.map(l => l.kode))]) {
      const s = g.ledning[kode] || {}, m = [];
      if (!iListe('ledning', s.fcode)) m.push('Gemini-kode');
      if (!iListe('material', s.material)) m.push('materiale');
      if (!(+s.ytreMm > 0)) m.push('dimensjon');
      if (!iListe('hoyderef', s.hoyderef)) m.push('høydereferanse');
      if (m.length) ut.push(`Ledning «${kode}»: mangler ${m.join(', ')}`);
    }
    for (const kode of [...new Set(P.map(q => q.nokkel))]) {
      const s = g.punkt[kode] || {}, m = [];
      if (!iListe('hoyderef', s.hoyderef)) m.push('høydereferanse');
      if (!iListe('stedfesting', s.stedfesting)) m.push('stedfestingsforhold');
      if (!tom(s.breddeMm) && !(+s.breddeMm > 0)) m.push('bredde (tall)');
      if (m.length) ut.push(`Punkt «${kode}»: mangler ${m.join(', ')}`);
    }
    return ut;
  }

  /** Målte punkt som ikke kommer med – svaret etter eksporten sier det. */
  function utenfor(app, res) {
    if (!innmalt(app, res)) return [];
    const g = innstillinger(app), ut = [], ute = uteSett(app);
    const telle = liste => [...liste.reduce((m, q) => m.set(q.kode, (m.get(q.kode) || 0) + 1), new Map())]
      .map(([k, n]) => `«${k}» ${n}`).join(', ');
    const uteL = [...new Set(ledninger(app, res).filter(l => ikkeMed(app, l.kode)).map(l => l.kode))];
    if (uteL.length) ut.push(`Ikke med: ledningene ${uteL.map(k => `«${k}»`).join(', ')} (valgt «ikke med»)`);
    const bortL = ledninger(app, res).filter(l => !ikkeMed(app, l.kode) && ute.has(nokkelL(l)));
    const harKode = q => g.punkt[q.nokkel] && iListe('punkt', g.punkt[q.nokkel].fcode);
    const bortP = punkter(app, res).filter(q => harKode(q) && ute.has(nokkelP(q)));
    if (bortL.length || bortP.length) {
      ut.push(`Valgt bort i «Se over»: ${[bortL.length ? `${bortL.length} ledning${bortL.length === 1 ? '' : 'er'}` : '',
        bortP.length ? `${bortP.length} punkt` : ''].filter(Boolean).join(' og ')}`);
    }
    const ikke = punkter(app, res).filter(q => !harKode(q));
    if (ikke.length) ut.push(`Ikke med: ${ikke.length} punkt uten Gemini-kode (${telle(ikke)})`);
    const en = enslige(app, res);
    if (en.length) ut.push(`Ikke med: ${en.length} enkeltpunkt med ledningskode – ett punkt er ingen ledning (${telle(en)})`);
    return ut;
  }

  const nyGuid = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const v = Math.random() * 16 | 0;
      return (c === 'x' ? v : (v & 3 | 8)).toString(16);
    }));

  /**
   * GUID TIL HVERT OBJEKT, LAGRET I PROSJEKTET – samme liste som GML-en
   * brukte, så en ny leveranse oppdaterer de samme objektene i Gemini.
   * @returns {number} hvor mange som fikk ny GUID
   */
  function sikreGuid(app, res) {
    const r = app.P.ror;
    if (!r) return 0;
    r.gemini = r.gemini || {};
    const guid = r.gemini.guid = r.gemini.guid || {};
    let nye = 0;
    for (const n of medLedninger(app, res).map(nokkelL).concat(medPunkter(app, res).map(nokkelP))) {
      if (!guid[n]) { guid[n] = nyGuid(); nye++; }
    }
    return nye;
  }

  /** «2026-04-14 10:52» → «20260414». Tomt når det ikke er en dato. */
  const dag = v => { const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return d && erDato(d[0]) ? d[1] + d[2] + d[3] : ''; };
  /** Teksten i et felt: ingen semikolon (skilletegnet) og ingen linjeskift. */
  const ren = v => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/;/g, ',').trim();
  const tallUt = v => (tom(v) ? '' : String(+v));

  /**
   * OBJEKTENE I BEGGE FILENE: feltene med navn som i TT-fila, og punktene
   * (øst, nord, høyde i meter). Kaster med lista fra `mangler`.
   */
  function objekter(app, res) {
    const feil = mangler(app, res);
    if (feil.length) throw new Error(feil.join('\n'));
    const g = innstillinger(app), p = g.prosjekt;
    const guidFor = n => {
      if (!g.guid[n]) throw new Error('Objektet mangler GUID – kall sikreGuid først');
      return g.guid[n];
    };
    /* Datoen objektet ble målt: den siste målingen i det, ellers prosjektets. */
    const fangst = pts => pts.map(q => dag(q.tid)).filter(Boolean).sort().pop() || dag(p.datafangstdato);
    const felles = {
      'Anleggsår': +p.anleggsaar, 'Innmålt_av': ren(p.innmaltAv), 'Målemetode': String(p.malemetode),
      'Nøyaktighet': tallUt(p.noyaktighet), 'MålemetodeHøyde': String(p.malemetodeHoyde),
      'NøyaktighetHøyde': tallUt(p.noyaktighetHoyde), 'Stedfestingsårsak': p.aarsak, 'Synbarhet': '0', 'Eier': ren(p.eier)
    };
    const L = [], P = [];
    for (const l of medLedninger(app, res)) {
      const s = g.ledning[l.kode];
      const pts = [];
      for (const q of l.punkter) {
        const f = pts[pts.length - 1];
        if (f && mmRund(f.o) === mmRund(q.o) && mmRund(f.n) === mmRund(q.n) && mmRund(f.z) === mmRund(q.z)) continue;
        pts.push(q);
      }
      if (pts.length < 2) continue;
      L.push({ guid: guidFor(nokkelL(l)), punkter: pts, felt: Object.assign({}, felles, {
        'S_FCODE': s.fcode, 'Material': s.material, 'Dimensjon': String(+s.ytreMm), 'Rørform': 'S',
        'Datafangstdato': fangst(l.punkter), 'Høydereferanse': s.hoyderef, 'Stedfestingsforhold': p.stedfesting
      }) });
    }
    for (const q of medPunkter(app, res)) {
      const s = g.punkt[q.nokkel];
      /* SOM RETTET, UTEN MERKE. Filene leveres som den ferdige innmålingen:
         punkt som er lagt til, flyttet eller har fått ny høyde, står som
         alle andre – ingen merknad om at noe er endret (brukerens ønske, som
         for SOSI i RorEksport.sosiDeler). */
      P.push({ guid: guidFor(nokkelP(q)), punkter: [q], felt: Object.assign({}, felles, {
        'S_OBJID': ren(q.id), 'S_FCODE': s.fcode, 'Kumform': KUMKODER.includes(s.fcode) && s.kumform === 'R' ? 'R' : '',
        'Bredde': tallUt(s.breddeMm), 'Datafangstdato': fangst([q]), 'Høydereferanse': s.hoyderef,
        'Stedfestingsforhold': s.stedfesting
      }) });
    }
    return { L, P, sone: +_rex().sosiSone(app, res) };
  }

  const mmRund = v => Math.round(v * 1000);
  /** Meter med høyst tre desimaler, uten halenuller – som TT-fila (30.1, ikke 30.100). */
  const m3 = v => String(mmRund(v) / 1000);

  /** Omsluttende rektangel i hele meter: øst og nord, ned og opp. */
  function ramme(objs) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of objs) for (const q of o.punkter) {
      x0 = Math.min(x0, q.o); y0 = Math.min(y0, q.n); x1 = Math.max(x1, q.o); y1 = Math.max(y1, q.n);
    }
    return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) };
  }
  /* Plassen TT-fila holder av i hodet: fylles ut med «!» til samme bredde. */
  const fyll = (s, bredde) => s + '!'.repeat(Math.max(0, bredde - s.length));
  const extent = r => `${r.x0} ${r.y0} ${r.x1} ${r.y1} `;

  /**
   * .GMI – Gemini sin egen tekstfil. Linjeskift CRLF; tegnene skrives som
   * Windows-1252 av `tilBytes` (som TT-fila).
   */
  function gmi(app, res) {
    const { L, P, sone } = objekter(app, res);
    const alle = L.concat(P);
    const rader = ['[GMIFILE_ASCII]', '_VERSION 2', '_FILETYPE TER', fyll('_INDEX ', 27),
      fyll('_EXTENT ' + extent(ramme(alle)), 70),
      `COSYS EUR89 ${sone}`, `COSYS_EPSG 258${sone}`, 'COSYSVER NN2000', 'COSYSVER_EPSG 5941'];
    if (L.length) rader.push('[L_]', fyll('_EXTENT ' + extent(ramme(L)), 70), '_FIELDNAMES ' + FELT_L.map(f => f + ';').join(''));
    if (P.length) rader.push('[P_]', fyll('_EXTENT ' + extent(ramme(P)), 70), '_FIELDNAMES ' + FELT_P.map(f => f + ';').join(''));
    const verdier = (felt, o) => '_FIELDVALUES ' + felt.map(f => (o.felt[f] == null ? '' : o.felt[f]) + ';').join('');
    let nr = 1;
    if (L.length) {
      rader.push('[+L_]');
      for (const o of L) {
        rader.push(`:L ${nr++}`, '_EXTENT ' + extent(ramme([o])), verdier(FELT_L, o), 'GUID ' + o.guid, '/XYZ');
        for (const q of o.punkter) rader.push(`${m3(q.o)} ${m3(q.n)} ${m3(q.z)}`);
      }
    }
    if (P.length) {
      rader.push('[+P_]');
      for (const o of P) {
        const q = o.punkter[0];
        rader.push(`:P ${nr++}`, verdier(FELT_P, o), 'GUID ' + o.guid, '/XYZ', `${m3(q.o)} ${m3(q.n)} ${m3(q.z)}`);
      }
    }
    rader.push('[END]');
    return rader.join('\r\n') + '\r\n';
  }

  /* Windows-1252 for tegnene over 127 som ikke er Latin-1. */
  const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
    'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96,
    '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F };
  /** Teksten som Windows-1252-byte – .gmi-fila fra TT er skrevet slik. Ukjente tegn blir «?». */
  function tilBytes(tekst) {
    const ut = new Uint8Array(tekst.length);
    let i = 0;
    for (const t of tekst) {
      const c = t.codePointAt(0);
      ut[i++] = c < 0x80 || (c >= 0xA0 && c <= 0xFF) ? c : (CP1252[t] || 0x3F);
    }
    return ut.slice(0, i);
  }

  /** SOSI-verdi: i anførselstegn når den har mellomrom eller anførselstegn, som TT-fila. */
  const sosiVerdi = v => (/[\s"']/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  /* Feltene som ikke står i SOSI-fila: Gemini sine egne (S_…). */
  const IKKE_SOSI = ['S_OBJID', 'S_FCODE', 'S_HYPERLINK', 'S_IMPORTDATE', 'S_IMPORTFILE'];

  /**
   * SOSI SOM TT-FILA. Samme objekter og felt som .gmi-fila, i samme
   * rekkefølge; OBJTYPE «Ukjent» som hos TT (det er .gmi-fila som har
   * Gemini-koden). Koordinatene i millimeter regnet fra ORIGO-NØ – med
   * origo i 0 0 ble nord over to milliarder millimeter, et tall for stort
   * for leseren. Høyden står i millimeter over NN2000.
   *
   * Ingen merknad om punkt som er lagt til: SOSI-fila leveres som den
   * ferdige innmålingen (se RorEksport.sosiDeler).
   */
  function sosi(app, res) {
    const { L, P, sone } = objekter(app, res);
    const ks = { 31: 21, 32: 22, 33: 23, 34: 24, 35: 25, 36: 26 }[sone];
    const alle = L.concat(P), r = ramme(alle);
    const p = innstillinger(app).prosjekt;
    const rader = ['.HODE', '..TEGNSETT UTF-8', '..SOSI-VERSJON 5.0', fyll('..SOSI-NIVÅ 3 ', 25), '..TRANSPAR', '...KOORDSYS ' + ks,
      `...ORIGO-NØ ${r.y0} ${r.x0}`, '...ENHET 0.0010', '...VERT-DATUM NN2000', '..OMRÅDE',
      fyll(`...MIN-NØ ${r.y0} ${r.x0} `, 45), fyll(`...MAX-NØ ${r.y1} ${r.x1} `, 45), '..OBJEKTKATALOG  FKBLedning 5.1 * * *',
      '..PRODUSENT ' + sosiVerdi(ren(p.innmaltAv) || 'ukjent'), '..SOSI_VERSJON 5.0'];
    const noh = q => `${mmRund(q.n) - r.y0 * 1000} ${mmRund(q.o) - r.x0 * 1000} ${mmRund(q.z)}`;
    /* KNUTEPUNKT, SOM HOS TT: et punkt som står på samme sted (mm i planet)
       som et punkt i et annet objekt – der ledninger møtes, eller går inn i en
       kum – får «...KP 1», og koordinatene fortsetter under en ny ..NØH. */
    const sted = q => mmRund(q.n) + ' ' + mmRund(q.o);
    const hvem = new Map();
    alle.forEach((o, i) => { for (const q of o.punkter) { const k = sted(q); if (!hvem.has(k)) hvem.set(k, new Set()); hvem.get(k).add(i); } });
    const erKP = q => hvem.get(sted(q)).size > 1;
    let nr = 1;
    const objekt = (hva, felt, o) => {
      rader.push(`.${hva} ${nr++}:`, '..OBJTYPE Ukjent');
      for (const f of felt) {
        if (IKKE_SOSI.includes(f) || f === 'Merknad') continue;
        const v = o.felt[f];
        if (!tom(v)) rader.push(`..${f} ${sosiVerdi(v)}`);
      }
      rader.push('..NØH');
      o.punkter.forEach((q, j) => {
        if (j > 0 && erKP(o.punkter[j - 1])) rader.push('..NØH');
        // som TT: en rad i en kurve slutter med mellomrom, en rad i et punkt uten
        rader.push(noh(q) + (erKP(q) ? ' ...KP 1' : hva === 'KURVE' ? ' ' : ''));
      });
    };
    L.forEach(o => objekt('KURVE', FELT_L, o));
    P.forEach(o => objekt('PUNKT', FELT_P, o));
    rader.push('.SLUTT');
    return rader.join('\r\n') + '\r\n';
  }

  /**
   * FORSLAG FRA DET SOM ALT ER LAGRET – GML-dialogens svar, oversatt der det
   * finnes en TT-kode for det. Det er brukerens egne svar, ikke gjetning.
   */
  const FRA_GML = {
    hoyderef: { bunnInnvendig: 'BUNN_INNVENDIG', toppUtvendig: 'TOPP_UTVENDIG' },
    stedfesting: { åpenGrøft: 'ÅPEN_GRØ', delvisLukketGrøft: 'DELV_LUKK_GRØ', åpenKumStasjon: 'ÅPEN_KUM' },
    material: { PVC: 'PVC', PE: 'PE', PE100: 'PE', PE80: 'PE', PEH: 'PE', PEM: 'PE', PEL: 'PE', PP: 'PP' },
    fcode: { vann: 'VL', spillvann: 'SP', overvann: 'OV', drensvann: 'DR', fellesavløp: 'AF' }
  };
  /* Systemet i kodetabellen → Gemini-koden. */
  const FCODE_FRA_SYSTEM = { vann: 'VL', spill: 'SP', overvann: 'OV', drens: 'DR', felles: 'AF', kabel: 'IKKE' };

  /* Det som huskes til neste prosjekt: firma, metode og stedfesting, og
     valgene per kode – ikke høydereferansen, den gjelder hver innmåling. */
  const HUSK_PROSJEKT = ['innmaltAv', 'eier', 'malemetode', 'malemetodeHoyde', 'noyaktighet', 'noyaktighetHoyde', 'stedfesting', 'aarsak'];
  function tilHusk(inn, gammel) {
    const g = gammel && typeof gammel === 'object' ? gammel : {};
    const obj = v => (v && typeof v === 'object' ? v : {});
    const ut = { prosjekt: Object.assign({}, obj(g.prosjekt)), ledning: Object.assign({}, obj(g.ledning)),
      punkt: Object.assign({}, obj(g.punkt)) };
    const p = obj(inn && inn.prosjekt);
    for (const f of HUSK_PROSJEKT) if (!tom(p[f])) ut.prosjekt[f] = p[f];
    for (const del of ['ledning', 'punkt']) {
      for (const [kode, s] of Object.entries(obj(inn && inn[del]))) {
        const h = {};
        for (const [f, v] of Object.entries(obj(s))) if (f !== 'hoyderef' && !tom(v)) h[f] = v;
        if (Object.keys(h).length) ut[del][kode] = h;
      }
    }
    return ut;
  }

  return { KODER, KUMKODER, tilHusk, medLedninger, FELT_L, FELT_P, FRA_GML, FCODE_FRA_SYSTEM, innstillinger, ledninger, punkter, medPunkter,
    enslige, erKum, hoyderefFraKode, nokkelL, nokkelP, uteSett,
    mangler, utenfor, sikreGuid, objekter, gmi, sosi, tilBytes };
})();

if (typeof module !== 'undefined') module.exports = GeminiGmi;
