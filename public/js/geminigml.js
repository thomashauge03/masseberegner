'use strict';
/**
 * Innmålte rør til Gemini VA – GML etter Norsk Vanns «Ledningsdata AsBuilt –
 * dataleveranse 4», versjon 2.2 (skjema på Geonorge, Norskvann-Asbuilt/2.2).
 *
 * HVORFOR GML OG IKKE SOSI. Volues innmålingsinstruks for Gemini VA tar imot
 * Gemini sitt eget format (.gmi) og denne GML-en – ikke SOSI. .gmi er ikke
 * beskrevet noe sted vi kan lese; GML-en har et offentlig skjema, og hver fil
 * prøves mot det (test/geminiprove.js).
 *
 * BARE DET BRUKEREN HAR LAGRET. Skjemaet krever mye programmet ikke vet –
 * anleggsår, eier, målemetode, materiale, indre diameter … Det fylles inn i
 * dialogen «Til Gemini VA» og ligger i `ror.gemini`. Mangler noe, skrives
 * ingen fil; `mangler` sier hva og hvor. Ingenting gjettes inn i fila.
 *
 * TALLENE SLIK DE BLE MÅLT. Koordinatene står i fila sin sone, med
 * millimeter, og høyden er det som ble målt – høydereferansen sier hva det
 * er. Ingen høyder regnes om.
 *
 * Ren modul uten DOM.
 */
const GeminiGml = (() => {
  const _ror = () => (typeof Ror !== 'undefined' ? Ror : require('./ror.js'));
  const _rex = () => (typeof RorEksport !== 'undefined' ? RorEksport : require('./roreksport.js'));

  const NS = 'http://skjema.geonorge.no/SOSI/produktspesifikasjon/Norskvann-Asbuilt/2.2';
  const XSD = NS + '/Asbuilt.xsd';
  /* EUREF89 UTM + NN2000 – de tre sonene spesifikasjonen nevner. */
  const EPSG = { 32: 5972, 33: 5973, 35: 5975 };

  /* KODELISTENE, med verdien skjemaet krever og teksten dialogen viser.
     Verdien staves som i skjemaet, også der det ser feil ut: «duktiltStøpjern»,
     ikke «…Støpejern» – det avviste xmllint. test/geminiprove.js prøver hver
     verdi mot skjemaet. */
  const KODER = {
    bruk: [['vann', 'Vann'], ['råvann', 'Råvann'], ['spillvann', 'Spillvann'], ['fellesavløp', 'Fellesavløp'],
      ['overvann', 'Overvann'], ['drensvann', 'Drensvann']],
    materiale: [['PE100', 'PE100'], ['PE80', 'PE80'], ['PE', 'PE (uspesifisert)'], ['PEH', 'PEH'], ['PEM', 'PEM'],
      ['PEL', 'PEL'], ['PP', 'PP'], ['PVC', 'PVC'], ['GRP', 'GRP'], ['duktiltStøpjern', 'Duktilt støpejern'],
      ['støpjern', 'Støpejern'], ['gråttStøpjern', 'Grått støpejern'], ['betongrør', 'Betongrør'],
      ['armertBetongrør', 'Armert betongrør'], ['uarmertBetongrør', 'Uarmert betongrør'], ['betongkanal', 'Betongkanal'],
      ['stål', 'Stål'], ['rustfrittStål', 'Rustfritt stål'], ['legertStål', 'Legert stål'], ['kobber', 'Kobber'],
      ['asbest', 'Asbest'], ['PE32', 'PE32'], ['PE50', 'PE50'], ['glattKobber', 'Glatt kobber'],
      ['korrugertKobber', 'Korrugert kobber'], ['fjell', 'Fjell'], ['annet', 'Annet'], ['ukjent', 'Ukjent']],
    hoydereferanse: [['bunnInnvendig', 'Bunn innvendig'], ['toppUtvendig', 'Topp utvendig'],
      ['toppInnvendig', 'Topp innvendig'], ['underkantUtvendig', 'Underkant utvendig'], ['senter', 'Senter'],
      ['påBakken', 'På bakken'], ['ukjent', 'Ukjent']],
    trykkforhold: [['selvfall', 'Selvfall'], ['trykk', 'Trykk'], ['dykkerledning', 'Dykkerledning']],
    trykklasse: [['PN6', 'PN6'], ['PN10', 'PN10'], ['PN16', 'PN16'], ['PN20', 'PN20'], ['PN25', 'PN25']],
    ledningsform: [['rør', 'Rør'], ['eggformetRør', 'Eggformet rør'], ['kanal', 'Kanal'], ['tunnel', 'Tunnel']],
    funksjon: [['transport', 'Transport'], ['pumping', 'Pumping'], ['overløp', 'Overløp'], ['spyling', 'Spyling'],
      ['tømming', 'Tømming']],
    status: [['iBruk', 'I bruk'], ['byggetIkkeTattIBruk', 'Bygget, ikke tatt i bruk'], ['underBygging', 'Under bygging'],
      ['ikkeIBruk', 'Ikke i bruk'], ['fjernet', 'Fjernet'], ['ukjent', 'Ukjent']],
    eiertype: [['kommunal', 'Kommunal'], ['privat', 'Privat'], ['interkommunal', 'Interkommunal'], ['fylke', 'Fylke'],
      ['statlig', 'Statlig'], ['annet', 'Annet'], ['ukjent', 'Ukjent']],
    malemetode: [['96', '96 GNSS fasemåling RTK'], ['97', '97 GNSS float-løsning'], ['11', '11 Totalstasjon'],
      ['92', '92 GNSS kodemåling'], ['15', '15 Utmål'], ['10', '10 Terrengmålt, uspesifisert'], ['99', '99 Ukjent']],
    malemetodeHoyde: [['96', '96 GNSS fasemåling RTK'], ['11', '11 Totalstasjon'], ['15', '15 Nivellement'],
      ['92', '92 GNSS kodemåling'], ['10', '10 Terrengmålt, uspesifisert'], ['99', '99 Ukjent']],
    stedfestingsforhold: [['åpenGrøft', 'Åpen grøft'], ['delvisLukketGrøft', 'Delvis lukket grøft'],
      ['lukketGrøft', 'Lukket grøft'], ['åpenKumStasjon', 'Åpen kum/stasjon'], ['posisjonFraKumStasjon', 'Posisjon fra kum/stasjon'],
      ['påvist', 'Påvist'], ['iTunnel', 'I tunnel'], ['iVann', 'I vann'], ['overflateVann', 'Overflate vann'],
      ['ikkeStedfestet', 'Ikke stedfestet']],
    kumtype: [['kum', 'Kum'], ['minikum', 'Minikum'], ['sandfang', 'Sandfang'], ['sluk', 'Sluk'], ['drenskum', 'Drenskum'],
      ['slamavskiller', 'Slamavskiller'], ['fettavskiller', 'Fettavskiller'], ['oljeutskiller', 'Oljeutskiller'],
      ['tettTank', 'Tett tank']],
    kumform: [['rund', 'Rund'], ['kvadratisk', 'Kvadratisk'], ['rektangulær', 'Rektangulær'], ['annenForm', 'Annen form']],
    kumkonstruksjon: [['prefabrikert', 'Prefabrikert'], ['plasstøpt', 'Plasstøpt'], ['murt', 'Murt']],
    konstruksjonsmateriale: [['betong', 'Betong'], ['plast', 'Plast'], ['PEH_PEM', 'PEH/PEM'], ['polypropylen', 'Polypropylen'],
      ['kompositt', 'Kompositt'], ['stål', 'Stål'], ['tre', 'Tre'], ['ukjent', 'Ukjent']],
    stige: [['ja', 'Ja'], ['nei', 'Nei']]
  };
  const iListe = (liste, v) => KODER[liste].some(([k]) => k === v);

  /** Hvilken objekttype en bruk blir, og bruken skjemaet skal ha. */
  const TYPE = {
    vann: { el: 'VA_Vannledning', bruk: 'vann' }, råvann: { el: 'VA_Vannledning', bruk: 'råvann' },
    spillvann: { el: 'VA_Avløpsledning', bruk: 'spillvann' }, fellesavløp: { el: 'VA_Avløpsledning', bruk: 'fellesavløp' },
    overvann: { el: 'VA_Overvannsledning', bruk: 'overvannOverflatevann' },
    drensvann: { el: 'VA_Overvannsledning', bruk: 'drensvann' }
  };
  /** Forslaget i dialogen ut fra systemet i kodetabellen – bare et forslag. */
  const BRUK_FRA_SYSTEM = { vann: 'vann', spill: 'spillvann', felles: 'fellesavløp', overvann: 'overvann', drens: 'drensvann' };

  /** Det som er lagret – tomme deler når ingenting er det. */
  function innstillinger(app) {
    const g = (app.P.ror && app.P.ror.gemini) || {};
    return { prosjekt: g.prosjekt || {}, ledning: g.ledning || {}, kum: g.kum || {}, guid: g.guid || {} };
  }

  /** Er dette et innmålt anlegg som kan leveres? */
  const innmalt = (app, res) => !!(app.P.ror && !app.P.ror.plan && res && !res.plan && !res.skisse && res.bygg);

  /** Ledningene som skal med: koden og punktene slik de ble målt (fila sin sone). */
  function ledninger(app, res) {
    if (!innmalt(app, res)) return [];
    return (res.linjer || []).map(l => ({ id: l.id, kode: l.kode,
      punkter: (l.punkter || []).filter(q => Number.isFinite(q.o) && Number.isFinite(q.n) && Number.isFinite(q.z)) }))
      .filter(l => l.punkter.length >= 2);
  }

  /** Kummene: de målte punktene med type Kum. Nøkkelen i innstillingene er koden i kodetabellen. */
  function kummer(app, res) {
    if (!innmalt(app, res)) return [];
    const R = _ror(), r = app.P.ror;
    return _rex().punktobjekter(app, res).filter(q => q.type === 'kum')
      .map(q => Object.assign({}, q, { nokkel: R.kanonisk(r, q.kode) }));
  }

  /** Målte punkt som ikke kommer med i Gemini-fila – svaret skal si det. */
  function utenfor(app, res) {
    if (!innmalt(app, res)) return [];
    const ut = [];
    const ikke = _rex().punktobjekter(app, res).filter(q => q.type !== 'kum');
    if (ikke.length) {
      const teller = new Map();
      for (const q of ikke) teller.set(q.kode, (teller.get(q.kode) || 0) + 1);
      const liste = [...teller].map(([k, n]) => `«${k}» ${n}`).join(', ');
      ut.push(`Ikke med i Gemini-fila: ${ikke.length} punkt som ikke er kum (${liste}) – bare ledninger og kummer leveres`);
    }
    const b = borte(app, res);
    if (b) {
      ut.push(`${b} objekt${b === 1 ? '' : 'er'} fra en tidligere Gemini-fil er ikke med lenger (endret eller fjernet siden) `
        + '– det som er endret, kommer med ny ID, så de gamle må slettes i Gemini');
    }
    return ut;
  }

  const heltall = v => Number.isInteger(+v) && String(v).trim() !== '';
  const erDato = v => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  };

  /**
   * DET SOM MANGLER FØR FILA KAN SKRIVES – en linje per sted. Tom liste: klar.
   */
  function mangler(app, res) {
    if (!innmalt(app, res)) return ['Bare innmålte røranlegg kan leveres til Gemini VA'];
    const g = innstillinger(app), ut = [];
    const sone = _rex().sosiSone(app, res);
    if (!EPSG[sone]) ut.push(`Fila er i UTM sone ${sone} – Norsk Vann-spesifikasjonen har bare sone 32, 33 og 35`);
    const p = g.prosjekt, mp = [];
    if (!String(p.prosjektnavn || '').trim()) mp.push('prosjektnavn');
    if (!heltall(p.anleggsaar) || +p.anleggsaar < 1800 || +p.anleggsaar > 2200) mp.push('anleggsår (fire siffer)');
    if (!erDato(p.datafangstdato)) mp.push('datafangstdato (dato)');
    if (!iListe('eiertype', p.eiertype)) mp.push('eiertype');
    if (!iListe('status', p.status)) mp.push('status');
    if (!iListe('malemetode', p.malemetode)) mp.push('målemetode');
    if (!iListe('malemetodeHoyde', p.malemetodeHoyde)) mp.push('målemetode høyde');
    if (!iListe('stedfestingsforhold', p.stedfestingsforhold)) mp.push('stedfestingsforhold');
    for (const [felt, navn] of [['noyaktighet', 'nøyaktighet'], ['noyaktighetHoyde', 'nøyaktighet høyde']]) {
      if (p[felt] !== undefined && p[felt] !== '' && p[felt] !== null && (!heltall(p[felt]) || +p[felt] < 0)) mp.push(navn + ' (hele cm)');
    }
    if (mp.length) ut.push('Prosjekt: mangler ' + mp.join(', '));

    const L = ledninger(app, res), K = kummer(app, res);
    if (!L.length && !K.length) ut.push('Ingen ledninger eller kummer å levere');
    for (const kode of [...new Set(L.map(l => l.kode))]) {
      const s = g.ledning[kode] || {}, m = [];
      if (!TYPE[s.bruk]) m.push('bruk');
      if (!iListe('materiale', s.materiale)) m.push('materiale');
      if (!(+s.ytreMm > 0)) m.push('ytre diameter');
      if (!(+s.indreMm > 0)) m.push('indre diameter');
      const vann = TYPE[s.bruk] && TYPE[s.bruk].el === 'VA_Vannledning';
      if (TYPE[s.bruk] && !vann && !iListe('trykkforhold', s.trykkforhold)) m.push('trykkforhold');
      if (vann && !iListe('trykklasse', s.trykklasse)) m.push('trykklasse');
      if (!iListe('hoydereferanse', s.hoydereferanse)) m.push('høydereferanse');
      if (!iListe('ledningsform', s.ledningsform)) m.push('ledningsform');
      if (!iListe('funksjon', s.funksjon)) m.push('funksjon');
      if (m.length) ut.push(`Ledning «${kode}»: mangler ${m.join(', ')}`);
      if (+s.ytreMm > 0 && +s.indreMm > 0 && +s.indreMm >= +s.ytreMm) ut.push(`Ledning «${kode}»: indre diameter må være mindre enn ytre`);
      if (!vann && s.trykklasse && !iListe('trykklasse', s.trykklasse)) ut.push(`Ledning «${kode}»: ukjent trykklasse`);
      if (s.nobb && !/^\d{4,14}$/.test(String(s.nobb).trim())) ut.push(`Ledning «${kode}»: NOBB-nummeret skal bare være siffer`);
    }
    for (const kode of [...new Set(K.map(k => k.nokkel))]) {
      const s = g.kum[kode] || {}, m = [];
      if (!iListe('kumtype', s.kumtype)) m.push('kumtype');
      if (!iListe('kumform', s.kumform)) m.push('kumform');
      if (!(+s.breddeMm > 0)) m.push('bredde');
      if (!iListe('kumkonstruksjon', s.konstruksjon)) m.push('konstruksjon');
      if (!iListe('konstruksjonsmateriale', s.konstruksjonsmateriale)) m.push('konstruksjonsmateriale');
      if (!iListe('stige', s.stige)) m.push('stige');
      const kb = s.kumbruk || {};
      if (!['vann', 'spillvann', 'overvann', 'felles'].some(x => kb[x] === true)) m.push('kumbruk (minst én)');
      if (!iListe('hoydereferanse', s.hoydereferanse)) m.push('høydereferanse');
      if (m.length) ut.push(`Kum «${kode}»: mangler ${m.join(', ')}`);
    }
    return ut;
  }

  /** Nøkkelen et objekt har i GUID-lista. */
  const nokkelL = l => 'l:' + l.id;
  const nokkelK = k => 'p:' + k.id;
  const nyGuid = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const v = Math.random() * 16 | 0;
      return (c === 'x' ? v : (v & 3 | 8)).toString(16);
    }));

  /**
   * GUID TIL HVERT OBJEKT, LAGRET I PROSJEKTET. En ny leveranse av samme
   * anlegg skal oppdatere de samme objektene i Gemini VA, ikke legge inn nye.
   * @returns {number} hvor mange som fikk ny GUID
   */
  function sikreGuid(app, res) {
    const r = app.P.ror;
    if (!r) return 0;
    r.gemini = r.gemini || {};
    const guid = r.gemini.guid = r.gemini.guid || {};
    let nye = 0;
    for (const n of ledninger(app, res).map(nokkelL).concat(kummer(app, res).map(nokkelK))) {
      if (!guid[n]) { guid[n] = nyGuid(); nye++; }
    }
    return nye;
  }

  /**
   * ID-ENE SOM ER LEVERT, ANGRES IKKE. Angre legger tilbake prosjektet slik
   * det var før – også før fila ble laget, og da uten GUID-ene. Neste fil ga
   * de samme rørene nye ID-er, og Gemini fikk dem to ganger. Kalles fra
   * angre/gjør om med prosjektet slik det er nå og det som legges tilbake;
   * innstillingene angres som før, bare GUID-lista følger med.
   */
  function beholdGuid(naa, tilbake) {
    if (!naa || !tilbake || !Array.isArray(naa.anlegg) || !Array.isArray(tilbake.anlegg)) return;
    for (const a of tilbake.anlegg) {
      const n = naa.anlegg.find(b => b && b.id === a.id);
      const guid = n && n.ror && n.ror.gemini && n.ror.gemini.guid;
      if (!a || !a.ror || !guid || typeof guid !== 'object' || !Object.keys(guid).length) continue;
      const g = a.ror.gemini = (a.ror.gemini && typeof a.ror.gemini === 'object') ? a.ror.gemini : {};
      g.guid = Object.assign({}, g.guid, guid);
    }
  }

  /**
   * Objekter med GUID – altså levert i en tidligere fil – som ikke er med nå.
   * Et rør som brytes, kobles eller får ny kode, er et nytt objekt med ny ID,
   * og det gamle ligger fortsatt i Gemini.
   */
  function borte(app, res) {
    const g = innstillinger(app).guid;
    const na = new Set(ledninger(app, res).map(nokkelL).concat(kummer(app, res).map(nokkelK)));
    return Object.keys(g).filter(n => !na.has(n)).length;
  }

  /* Maskinstyring som måler med satellitt – GNSS med RTK-korreksjon (kode 96).
     Leica kan være både GNSS og totalstasjon, og foreslås derfor ikke. */
  const GNSS_MASKIN = /xsite|makin/i;

  /**
   * DET SOM KAN LESES AV IMPORTEN – forslag i dialogen, ikke svar. Datoen er
   * den siste målingen (punktenes tid, ellers filas dato), året følger den,
   * og målemetoden er GNSS RTK når alle filene kommer fra en GNSS-maskin.
   */
  function fraImporten(r) {
    const ut = {};
    if (!r) return ut;
    let siste = '';
    const dato = v => { const d = /^\d{4}-\d{2}-\d{2}/.exec(String(v || '')); return d && erDato(d[0]) ? d[0] : ''; };
    for (const p of r.punkter || []) { const d = dato(p && p.tid); if (d > siste) siste = d; }
    for (const k of r.kilder || []) { const d = dato(k && k.dato); if (d > siste) siste = d; }
    if (siste) { ut.datafangstdato = siste; ut.anleggsaar = +siste.slice(0, 4); }
    const prog = (r.kilder || []).map(k => String((k && k.program) || '').trim()).filter(Boolean);
    if (prog.length && prog.every(p => GNSS_MASKIN.test(p))) { ut.malemetode = '96'; ut.malemetodeHoyde = '96'; }
    return ut;
  }

  /* Valg som gjelder brukeren og koden, ikke akkurat dette prosjektet. */
  const HUSK_PROSJEKT = ['eiertype', 'status', 'malemetode', 'malemetodeHoyde', 'stedfestingsforhold'];
  const tom = v => v === undefined || v === null || v === '';

  /**
   * DET SOM HUSKES TIL NESTE PROSJEKT. Eier, status, målemetode og
   * stedfesting, og innstillingene per rørkode og kumkode – samme kode i et
   * nytt prosjekt får det brukeren valgte sist som forslag. Høydereferansen
   * huskes ikke: den gjelder hver innmåling for seg. Navn, dato og år hører
   * til prosjektet.
   * @param {object} inn det som ble lagret nå
   * @param {object} gammel det som var husket fra før
   */
  function tilHusk(inn, gammel) {
    const g = gammel && typeof gammel === 'object' ? gammel : {};
    const ut = { prosjekt: Object.assign({}, g.prosjekt && typeof g.prosjekt === 'object' ? g.prosjekt : {}),
      ledning: Object.assign({}, g.ledning && typeof g.ledning === 'object' ? g.ledning : {}),
      kum: Object.assign({}, g.kum && typeof g.kum === 'object' ? g.kum : {}) };
    const p = (inn && inn.prosjekt) || {};
    for (const f of HUSK_PROSJEKT) if (!tom(p[f])) ut.prosjekt[f] = p[f];
    const koder = (kilde, mal) => {
      for (const [kode, s] of Object.entries((inn && inn[kilde]) || {})) {
        if (!s || typeof s !== 'object') continue;
        const h = {};
        for (const [f, v] of Object.entries(s)) {
          if (f === 'hoydereferanse' || tom(v)) continue;
          if (f === 'kumbruk') { if (Object.values(v || {}).some(b => b === true)) h.kumbruk = Object.assign({}, v); continue; }
          h[f] = v;
        }
        if (Object.keys(h).length) mal[kode] = h;
      }
    };
    koder('ledning', ut.ledning);
    koder('kum', ut.kum);
    return ut;
  }

  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const mm = v => (Math.round(v * 1000) / 1000).toFixed(3);
  /** mm i dialogen → meter i fila, uten halerester. */
  const meter = v => String(+(+v / 1000).toFixed(4));

  /**
   * FILA. Kaster med lista fra `mangler` når noe mangler, og når et objekt
   * ikke har GUID (kall `sikreGuid` først).
   */
  function gml(app, res) {
    const feil = mangler(app, res);
    if (feil.length) throw new Error(feil.join('\n'));
    const g = innstillinger(app), p = g.prosjekt;
    const srs = `http://www.opengis.net/def/crs/EPSG/0/${EPSG[_rex().sosiSone(app, res)]}`;
    const guidFor = n => {
      if (!g.guid[n]) throw new Error('Objektet mangler GUID – kall sikreGuid først');
      return g.guid[n];
    };
    const e = (navn, verdi) => `<app:${navn}>${x(verdi)}</app:${navn}>`;
    const felles = (guid, informasjon) => [
      e('datafangstdato', p.datafangstdato),
      e('datasett_navn', p.prosjektnavn),
      `<app:identifikasjon><app:Identifikasjon>${e('guid', guid)}</app:Identifikasjon></app:identifikasjon>`,
      informasjon ? e('informasjon', informasjon) : '',
      '<app:kvalitet><app:Posisjonskvalitet>' + e('målemetode', p.malemetode) + e('målemetodeHøyde', p.malemetodeHoyde)
        + (heltall(p.noyaktighet) ? e('nøyaktighet', +p.noyaktighet) : '')
        + (heltall(p.noyaktighetHoyde) ? e('nøyaktighetHøyde', +p.noyaktighetHoyde) : '')
        + '</app:Posisjonskvalitet></app:kvalitet>',
      e('prosjektnavn', p.prosjektnavn),
      e('stedfestingsforhold', p.stedfestingsforhold)
    ].join('');
    const eier = '<app:eier><app:Eier>' + (String(p.eier || '').trim() ? e('eier', p.eier.trim()) : '')
      + e('eiertype', p.eiertype) + '</app:Eier></app:eier>';

    const medlemmer = [];
    for (const l of ledninger(app, res)) {
      const s = g.ledning[l.kode], t = TYPE[s.bruk], guid = guidFor(nokkelL(l));
      const rader = [];
      for (const q of l.punkter) {
        const rad = `${mm(q.o)} ${mm(q.n)} ${mm(q.z)}`;
        if (rad !== rader[rader.length - 1]) rader.push(rad);
      }
      if (rader.length < 2) continue;
      const nobb = String(s.nobb || '').trim();
      const ref = nobb
        ? e('komponentkodesystem', 'NOBB-nummer') + e('komponentkodeverdi', nobb)
        : e('komponentkodesystem', 'other: ukjent') + e('komponentkodeverdi', 'ukjent');
      const vann = t.el === 'VA_Vannledning';
      const deler = [
        e('anleggsår', +p.anleggsaar),
        `<app:beliggenhet><gml:LineString gml:id="G${guid}" srsName="${srs}" srsDimension="3"><gml:posList>${rader.join(' ')}</gml:posList></gml:LineString></app:beliggenhet>`,
        e('bruk', t.bruk),
        eier,
        e('funksjon', s.funksjon),
        e('høydereferanse', s.hoydereferanse),
        e('indreDiameter', meter(s.indreMm)),
        `<app:konstruksjon><app:VA_Rørkonstruksjon>${e('materiale', s.materiale)}</app:VA_Rørkonstruksjon></app:konstruksjon>`,
        e('ledningsform', s.ledningsform),
        `<app:referanse><app:Komponentreferanse>${ref}</app:Komponentreferanse></app:referanse>`,
        e('status', p.status),
        vann ? '' : e('trykkforhold', s.trykkforhold),
        vann || s.trykklasse ? e('trykklasse', s.trykklasse) : '',
        e('ytreDiameter', meter(s.ytreMm))
      ].join('');
      medlemmer.push(`<app:${t.el} gml:id="L${guid}">${felles(guid, `Kode i innmålingen: ${l.kode}`)}${deler}</app:${t.el}>`);
    }
    for (const k of kummer(app, res)) {
      const s = g.kum[k.nokkel], guid = guidFor(nokkelK(k)), kb = s.kumbruk || {};
      const info = `Kode i innmålingen: ${k.kode}` + (k.lagtTil ? ' – Lagt til, ikke innmålt' : '');
      const deler = [
        e('anleggsår', +p.anleggsaar),
        e('bredde', meter(s.breddeMm)),
        eier,
        e('høydereferanse', s.hoydereferanse),
        e('konstruksjon', s.konstruksjon),
        e('konstruksjonsmateriale', s.konstruksjonsmateriale),
        '<app:kumbruk><app:VA_Kumbruk>' + ['felles', 'overvann', 'spillvann', 'vann'].map(b => e(b, kb[b] === true)).join('')
          + '</app:VA_Kumbruk></app:kumbruk>',
        e('kumform', s.kumform),
        e('kumtype', s.kumtype),
        `<app:posisjon><gml:Point gml:id="G${guid}" srsName="${srs}" srsDimension="3"><gml:pos>${mm(k.o)} ${mm(k.n)} ${mm(k.z)}</gml:pos></gml:Point></app:posisjon>`,
        e('status', p.status),
        e('stige', s.stige)
      ].join('');
      medlemmer.push(`<app:VA_Kum gml:id="K${guid}">${felles(guid, info)}${deler}</app:VA_Kum>`);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n'
      + `<gml:FeatureCollection xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:app="${NS}"`
      + ` xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${NS} ${XSD}" gml:id="leveranse">\n`
      + medlemmer.map(m => `  <gml:featureMember>${m}</gml:featureMember>\n`).join('')
      + '</gml:FeatureCollection>\n';
  }

  return { NS, EPSG, KODER, TYPE, BRUK_FRA_SYSTEM, innstillinger, ledninger, kummer, utenfor, mangler, sikreGuid, beholdGuid, fraImporten, tilHusk, gml };
})();

if (typeof module !== 'undefined') module.exports = GeminiGml;
