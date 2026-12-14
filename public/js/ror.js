'use strict';
/**
 * Rør fra maskinstyringen – innlesing, tolking og linjer.
 *
 * Ren logikk: ingen skjerm, intet kart, ingen lagring. Lastes som global `Ror`
 * i nettleseren og med `require` i test/rorprove.js.
 *
 * HVORFOR LINJENE IKKE TREKKES I MÅLEREKKEFØLGE.
 * Fila fra Xsite har bare punkter. Operatøren måler fram og tilbake og hopper
 * mellom rørene i samme grøft, så rekkefølgen i fila sier lite om hvilke punkt
 * som henger sammen. Målt på den ekte fila: koblet i `surveyOrder` fikk
 * fiberrøret et hopp på 689 m, og fire korte stikkledninger gikk i sikksakk.
 * Trukket etter geometri – minste spenntre, høyst 25 m mellom to punkt – ble
 * hvert rør én ren linje, og svaret sto stille mellom 20 og 30 m.
 *
 * KOORDINATENE STÅR SOM I FILA.
 * Veg og tomt lagrer grader. Et as-built er dokumentasjon, og sonen skal kunne
 * rettes etter import uten tap – så her står nord og øst slik maskinen målte
 * dem, sammen med sonen de gjelder i. Unntaket: et anlegg har én sone, og en
 * fil i en annen sone som legges til, regnes om til den. Kilden noterer det
 * (`regnetOm`), og rapporten viser det.
 */

const Ror = (() => {
  /* Hentes der den bor: global i nettleseren, modul i node. Se prosjektform.js. */
  function _geo() {
    if (typeof Geo !== 'undefined') return Geo;
    return require('./geo.js');
  }

  /* ---------------- innlesing ---------------- */

  const _ENTITETER = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

  /** XML-entitetene i en attributtverdi, så «SP &amp; VA» blir «SP & VA». */
  function _avkod(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (hele, e) => {
      if (e[0] === '#') {
        const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        // utenfor Unicode kaster fromCodePoint – og det avviste hele fila
        return Number.isFinite(n) && n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : hele;
      }
      const v = _ENTITETER[e.toLowerCase()];
      return v === undefined ? hele : v;
    });
  }

  /** Attributtene i en starttagg – i hvilken som helst rekkefølge, med begge slags fnutter. */
  function _attributter(s) {
    const ut = {};
    for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      ut[m[1]] = _avkod(m[2] !== undefined ? m[2] : m[3]);
    }
    return ut;
  }

  /**
   * Fila som tekst, dekodet etter tegnsettet XML-hodet oppgir.
   *
   * `fil.text()` leser alltid UTF-8. Står det ISO-8859-1 i hodet – og det gjør
   * det i eldre eksporter – blir Ø i «RØR» til et erstatningstegn, og to koder
   * som var forskjellige blir like. Derfor bytes inn, og hodet bestemmer.
   */
  function dekod(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const bom = u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF;
    const start = bom ? 3 : 0;
    let hode = '';
    for (let i = start; i < Math.min(u8.length, start + 1000); i++) hode += String.fromCharCode(u8[i]);
    /* SOSI sier det i ..TEGNSETT. ISO8859-10 har Æ, Ø og Å på samme plass som
       ISO8859-1, og det er de bokstavene som teller her. */
    const sosi = /^\s*\.HODE\b/.test(hode) && /\.TEGNSETT\s+([\w-]+)/i.exec(hode);
    const m = sosi ? null : /encoding\s*=\s*["']([\w.:-]+)["']/i.exec(hode.slice(0, 200));
    const etikett = bom ? 'utf-8'
      : sosi ? (/^UTF-?8$/i.test(sosi[1]) ? 'utf-8' : /^(ISO8859-\d+|ANSI)$/i.test(sosi[1]) ? 'iso-8859-1' : 'utf-8')
      : m ? m[1].toLowerCase() : 'utf-8';
    /* SIER FILA INGENTING, OG ER DEN IKKE GYLDIG UTF-8, er den Windows-tegn.
       En KOF har ikke noe hode som oppgir tegnsettet, og mange program
       skriver den i Windows-1252: «avløp» ble «avl�p», og to koder som var
       like i maskinen, ble ulike her. */
    if (!bom && !sosi && !m) {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(u8.subarray(start)); }
      catch (e) { return new TextDecoder('windows-1252').decode(u8.subarray(start)); }
    }
    try { return new TextDecoder(etikett).decode(u8.subarray(start)); }
    catch (e) { return new TextDecoder('utf-8').decode(u8.subarray(start)); }
  }

  /**
   * De innmålte punktene i en LandXML-fil.
   *
   * Regex, ikke DOMParser: node har ingen, og prøvene skal kunne kjøre den.
   * LandXML skriver et punkt som «nord øst høyde».
   *
   * Et punkt som ikke kan brukes, hoppes over og TELLES – dialogen viser
   * tallene. Et punkt som forsvant uten et ord, er det verste utfallet: rapporten
   * ser komplett ut, og hullet oppdages på plassen.
   */
  function lesLandXML(tekst) {
    const s = String(tekst || '').replace(/^﻿/, '').replace(/<!--[\s\S]*?-->/g, '');
    if (!/<LandXML[\s>]/.test(s)) {
      throw new Error('Fila er ikke LandXML. Velg en .xml-eksport fra maskinstyringen.');
    }
    if (/<Imperial\b/.test(s)) throw new Error('Fila er i fot (Imperial). Bare meter støttes.');
    const enhet = /<Metric\b([^>]*)>/.exec(s);
    if (enhet) {
      const a = _attributter(enhet[1]);
      if (a.linearUnit && a.linearUnit !== 'meter') {
        throw new Error(`Fila er i «${a.linearUnit}». Bare meter støttes.`);
      }
    }
    const rot = /<LandXML\b([^>]*)>/.exec(s);
    const prog = /<Application\b([^>]*)>/.exec(s);
    const ks = /<CoordinateSystem\b([^>]*)>/.exec(s);
    let epsgTall = ks ? parseInt(_attributter(ks[1]).epsgCode, 10) : NaN;
    /* LEICA (iCON, Captivate) skriver sin egen del, HexagonLandXML, etter den
       vanlige. Der står koordinatsystemet med navn – «Euref89 UTM32» – men
       uten EPSG-kode. */
    const leica = /<HexagonLandXML\b/.test(s);
    if (!Number.isFinite(epsgTall)) {
      for (const c of s.matchAll(/<CoordinateSystem\b([^>]*)>/g)) {
        // «Euref89 UTM32Utv.» – bokstaver rett etter sonen, så ikke \b
        const z = /UTM\s*(32|33|35)(?!\d)/i.exec(_attributter(c[1]).name || '');
        if (z) { epsgTall = 25800 + +z[1]; break; }
      }
    }
    // alle punktnavnene – Leica-koden leses ut av navnet, målt mot de andre navnene (se `_kodeLeica`)
    const navnSett = leica ? new Set([...s.matchAll(/<CgPoint\b[^>]*?\bname\s*=\s*"([^"]*)"/g)].map(x => _avkod(x[1]).trim())) : null;

    const advarsler = { utenHoyde: 0, ugyldige: 0, doble: 0, referanser: 0 };
    const punkter = [];
    const sett = new Set();
    const fraNavn = new Set();
    let app = '';
    const re = /<CgPoint\b([^>]*?)(\/>|>([^<]*)<\/CgPoint>)/g;
    let m;
    while ((m = re.exec(s))) {
      const a = _attributter(m[1]);
      if (m[2] === '/>' || a.pntRef) { advarsler.referanser++; continue; }
      const tall = (m[3] || '').trim().split(/\s+/).filter(Boolean).map(Number);
      if (tall.length < 2 || !Number.isFinite(tall[0]) || !Number.isFinite(tall[1])) {
        advarsler.ugyldige++; continue;
      }
      if (tall.length < 3 || !Number.isFinite(tall[2])) { advarsler.utenHoyde++; continue; }
      const [n, o, z] = tall;
      /* Makin' Excavator skriver egenskapene i en <Feature> rett etter punktet:
         når det ble målt, og hvilket program. */
      const egen = _egenskaper(s, re.lastIndex);
      if (!app && egen.App) app = egen.App;
      const k = leica && !String(a.code || '').trim()
        ? { kode: _kodeLeica(a.name, navnSett), fraNavn: false }
        : _kode(a.code, a.name);
      let kode = k.kode;
      if (!kode && a.desc && a.desc !== 'undefined') kode = a.desc.trim();
      if (!kode) kode = 'UTEN KODE';
      const id = (a.name || '').trim() || `${kode}|${n.toFixed(3)}|${o.toFixed(3)}|${z.toFixed(3)}`;
      if (sett.has(id)) { advarsler.doble++; continue; }
      sett.add(id);
      const nr = parseInt(a.surveyOrder, 10);
      const punkt = { id, kode, n, o, z, tid: a.timeStamp || egen.CreateTime || '',
        nr: Number.isFinite(nr) ? nr : punkter.length + 1 };
      punkter.push(punkt);
      if (k.fraNavn) fraNavn.add(punkt);
    }
    if (!punkter.length) throw new Error('Fant ingen innmålte punkter i fila.');
    _samkjor(punkter, fraNavn);
    return {
      punkter,
      linjer: _planlinjer(s, sett),
      program: app || (prog ? (_attributter(prog[1]).name || '') : '') || (leica ? 'Leica' : ''),
      dato: _dato(rot ? (_attributter(rot[1]).date || '') : '', punkter),
      epsg: Number.isFinite(epsgTall) ? epsgTall : null,
      advarsler
    };
  }

  /**
   * Linjene operatøren målte som linjer: `<PlanFeature>` med strekk som peker
   * på punktene (`pntRef`). Leica iCON skriver dem slik; punktene står ellers
   * bare som punkt.
   *
   * DE TREKKES SOM FILA SIER, IKKE ETTER AVSTAND. Uten dem gjettet programmet
   * linjene av hvilke punkt med samme kode som lå nærmest – riktig for en fil
   * som bare har punkt, men her vet fila svaret. Et strekk som ikke henger på
   * det forrige, begynner en ny linje.
   *
   * @param {Set<string>} kjente  punkt-id-ene som ble lest – en linje til et
   *   punkt som ikke finnes, kortes av der
   * @returns {Array<{navn, punkter: string[]}>}
   */
  function _planlinjer(s, kjente) {
    const ut = [];
    for (const f of s.matchAll(/<PlanFeature\b([^>]*)>([\s\S]*?)<\/PlanFeature>/g)) {
      const navn = _avkod(_attributter(f[1]).name || '').trim();
      let rekke = [];
      const avslutt = () => { if (rekke.length >= 2) ut.push({ navn, punkter: rekke }); rekke = []; };
      for (const l of f[2].matchAll(/<Line\b[^>]*>([\s\S]*?)<\/Line>/g)) {
        const ref = t => { const x = new RegExp(`<${t}\\b([^>]*)>`).exec(l[1]); return x ? (_attributter(x[1]).pntRef || '').trim() : ''; };
        const a = ref('Start'), b = ref('End');
        if (!a || !b || !kjente.has(a) || !kjente.has(b)) { avslutt(); continue; }
        if (!rekke.length || rekke[rekke.length - 1] !== a) { avslutt(); rekke.push(a); }
        if (b !== rekke[rekke.length - 1]) rekke.push(b);
      }
      avslutt();
    }
    return ut;
  }

  /** Kodene fila har målt som linjer: den flest av punktene i hver linje har. */
  function linjekoder(punkter, filLinjer) {
    const kodeAv = new Map((punkter || []).map(p => [p.id, p.kode]));
    const ut = new Set();
    for (const l of filLinjer || []) {
      const telle = new Map();
      for (const id of l.punkter) { const k = kodeAv.get(id); if (k) telle.set(k, (telle.get(k) || 0) + 1); }
      const best = [...telle].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (best) ut.add(best[0]);
    }
    return ut;
  }

  /** Linjene fra flere filer, eller fra en fil lagt til et anlegg – hver linje én gang. */
  function flettLinjer(gamle, nye) {
    const ut = (gamle || []).slice();
    const sett = new Set(ut.map(l => l.punkter.join('\u0001')));
    for (const l of nye || []) {
      const k = l.punkter.join('\u0001');
      if (!sett.has(k)) { sett.add(k); ut.push({ navn: l.navn || '', punkter: l.punkter.slice() }); }
    }
    return ut;
  }

  /**
   * Koden i et punktnavn fra Leica iCON: navnet uten telleren.
   *
   * iCON gir hvert punkt koden som navn og legger et tall rett bak:
   * «MUR», «MUR1» … «MUR28». En ny serie av samme kode får «(2)»
   * etter: «GRØFT(2)», «GRØFT1(2)». Leses navnet som kode, blir hvert
   * punkt sin egen kode, og ingenting henger sammen.
   *
   * TELLEREN KAN IKKE BARE KUTTES. «SP 1601» er «SP 160» med teller 1 – å kutte
   * alle sifrene bak ga «SP». Navnet måles derfor mot de andre: koden er det
   * KORTESTE navnet i fila som dette bygger på («MUR10» bygger både på
   * «MUR1» og «MUR»; det er «MUR»). Finnes ikke grunnpunktet,
   * kuttes sifrene bare når det som står igjen, slutter på en bokstav.
   * Et navn som bare er et tall, er et punktnummer, ikke en kode.
   */
  function _kodeLeica(navn, alle) {
    const raa = String(navn || '').trim();
    if (!raa || /^-?\d+$/.test(raa)) return '';
    const m = /^(.*?)(\(\d+\))?$/.exec(raa);
    const rest = m[1], hale = m[2] || '';
    const sifre = /\d+$/.exec(rest);
    if (!sifre) return rest.trim();
    const har = /[A-Za-zÆØÅæøå]/;
    for (let k = sifre[0].length; k >= 1; k--) {
      const grunn = rest.slice(0, rest.length - k);
      if (har.test(grunn) && alle && (alle.has(grunn + hale) || alle.has(grunn.trim() + hale))) return grunn.trim();
    }
    const kuttet = rest.slice(0, rest.length - sifre[0].length);
    return /[A-Za-zÆØÅæøå]$/.test(kuttet) ? kuttet.trim() : rest.trim();
  }

  /** Egenskapene i <Feature>-en som hører til punktet som slutter ved `fra`. */
  function _egenskaper(s, fra) {
    const ut = {};
    const neste = s.indexOf('<CgPoint', fra);
    const slutt = s.indexOf('</CgPoints>', fra);
    const grense = Math.min(neste < 0 ? s.length : neste, slutt < 0 ? s.length : slutt);
    const bit = s.slice(fra, grense);
    if (!/<Feature\b/.test(bit)) return ut;
    for (const p of bit.matchAll(/<Property\b([^>]*)>/g)) {
      const a = _attributter(p[1]);
      if (a.label) ut[a.label] = a.value || '';
    }
    return ut;
  }

  /* Ord som står som kode når operatøren ikke har gitt en: objekttypen. */
  const _TYPEORD = new Set(['PUNKT', 'LINJEPUNKT', 'POINT']);

  /**
   * Koden til et punkt – også når den står i navnet.
   *
   * Makin' Excavator (Kinematic) har to måter. Velger operatøren en kode, står
   * den i `code`, og navnet er bare «P12 (0)». Skriver operatøren koden som
   * navn, står `code` som «Punkt», og navnet er «vann 63(2) (1)»: koden,
   * telleren maskinen legger på, og nummeret i parentes til slutt. Leses
   * «Punkt» som kode, blir alle rørene ett punktsett, og ingen linje trekkes.
   *
   * Koden fra navnet får små bokstaver og mellomrom mellom tall og bokstaver,
   * så «vann110» og «Vann 110» blir samme rør. En kode valgt fra lista står
   * som den står – den er skrevet likt hver gang.
   */
  function _kode(kode, navn) {
    const k = String(kode || '').trim();
    if (k && !_TYPEORD.has(k.toUpperCase())) return { kode: k, fraNavn: false };
    const fraNavn = _kodeFraNavn(navn);
    return fraNavn ? { kode: fraNavn, fraNavn: true } : { kode: k, fraNavn: false };
  }

  const _normKode = k => String(k).toLowerCase().replace(/(\d)([a-zæøå])/g, '$1 $2')
    .replace(/([a-zæøå])(\d)/g, '$1 $2').replace(/\s+/g, ' ').trim();

  /**
   * En kode fra navnet som er en kode fra lista skrevet litt annerledes, får
   * listas skrivemåte: «tr40 (0)» med «Punkt» og «tr40» fra lista er samme rør.
   */
  function _samkjor(punkter, fraNavn) {
    const liste = new Map();
    for (const p of punkter) {
      if (fraNavn.has(p)) continue;
      const n = _normKode(p.kode);
      if (!liste.has(n)) liste.set(n, p.kode);
    }
    for (const p of fraNavn) { const k = liste.get(p.kode); if (k) p.kode = k; }
  }

  /**
   * «vann 63(2) (1)» → «vann 63». «P12 (0)» og «LP1 (L1 (0))» har ingen kode,
   * og «P1Endepunkt 160» er «endepunkt 160» – punktnummeret foran er maskinens.
   */
  function _kodeFraNavn(navn) {
    const raa = String(navn || '').trim();
    if (!raa || /^L?P\d+(?=[\s(]|$)/i.test(raa)) return '';
    let s = raa.replace(/^P\d+(?=[a-zæøå])/i, ''), forrige;
    do { forrige = s; s = s.replace(/\s*\(\d+\)\s*$/, ''); } while (s !== forrige);
    return _normKode(s);
  }

  /**
   * Datoen til en fil. Makin' Excavator skriver 2008-01-08 i rota av hver fil,
   * så en dato eldre enn det siste målte punktet kan ikke være eksportdatoen –
   * da står datoen til det siste punktet.
   */
  function _dato(oppgitt, punkter) {
    let siste = '';
    for (const p of punkter) {
      const d = /^\d{4}-\d{2}-\d{2}/.exec(p.tid || '');
      if (d && d[0] > siste) siste = d[0];
    }
    const o = /^\d{4}-\d{2}-\d{2}/.exec(oppgitt || '');
    if (siste && (!oppgitt || (o && o[0] < siste))) return siste;
    return oppgitt || '';
  }

  /* SOSI-koden for koordinatsystemet → EPSG, for sonene programmet kan. */
  const _KOORDSYS_EPSG = { 22: 25832, 23: 25833, 25: 25835 };

  /**
   * De innmålte punktene i en SOSI-fil – eksporten fra Makin' Excavator og
   * liknende.
   *
   * Bare .PUNKT leses. En .KURVE i en slik fil er en logglinje, og punktene på
   * den står også som egne .PUNKT. Det som ikke er punkt, telles.
   *
   * Koordinatene er heltall ganget med ..ENHET (oftest 0.001 – millimeter),
   * lagt til ..ORIGO-NØ. Koden står i ..OBJTYPE, eller i ..NAME når OBJTYPE
   * bare er «Punkt» – samme regel som for LandXML-fila.
   */
  function lesSOSI(tekst) {
    const s = String(tekst || '').replace(/^﻿/, '');
    if (!/^\s*\.HODE\b/.test(s)) throw new Error('Fila er ikke SOSI. Velg en .sos-eksport fra maskinstyringen.');
    const linjer = s.split(/\r?\n/).map(_utenKommentar);
    const grupper = [];
    for (const l of linjer) {
      const g = /^\.([A-ZÆØÅ-]+)\b\s*(.*)$/i.exec(l);
      if (g) grupper.push({ navn: g[1].toUpperCase(), linjer: [] });
      else if (grupper.length) grupper[grupper.length - 1].linjer.push(l);
    }
    const hode = grupper.find(g => g.navn === 'HODE');
    const verdi = (g, navn) => {
      const re = new RegExp('^\\.+' + navn + '(?:\\s+(.*))?$', 'i');
      for (const l of g.linjer) { const m = re.exec(l.trim()); if (m) return (m[1] || '').trim(); }
      return null;
    };
    const enhet = parseFloat(hode && verdi(hode, 'ENHET')) || 1;
    const enhetH = parseFloat(hode && verdi(hode, 'ENHET-H')) || enhet;
    const origo = String((hode && verdi(hode, 'ORIGO-NØ')) || '0 0').split(/\s+/).map(Number);
    const oN = Number.isFinite(origo[0]) ? origo[0] : 0, oO = Number.isFinite(origo[1]) ? origo[1] : 0;
    const ks = parseInt(hode && verdi(hode, 'KOORDSYS'), 10);

    const advarsler = { utenHoyde: 0, ugyldige: 0, doble: 0, referanser: 0, ikkePunkt: 0 };
    const punkter = [];
    const sett = new Set();
    const fraNavn = new Set();
    let app = '';
    for (const g of grupper) {
      if (g.navn === 'HODE' || g.navn === 'SLUTT') continue;
      if (g.navn !== 'PUNKT' && g.navn !== 'SYMBOL') { advarsler.ikkePunkt++; continue; }
      const felt = {};
      let koord = null, medHoyde = false;
      for (let i = 0; i < g.linjer.length; i++) {
        const m = /^\.\.([^\s.][^\s]*)\s*(.*)$/.exec(g.linjer[i].trim());
        if (!m) continue;
        const nokkel = m[1].toUpperCase();
        if (nokkel === 'NØH' || nokkel === 'NØ') {
          medHoyde = nokkel === 'NØH';
          let tall = m[2].trim();
          // tallene står på samme linje eller på linja under
          if (!tall && i + 1 < g.linjer.length && !/^\s*\./.test(g.linjer[i + 1])) tall = g.linjer[++i].trim();
          koord = tall.split(/\s+/).filter(Boolean).map(Number);
          continue;
        }
        if (!(nokkel in felt)) felt[nokkel] = _utenFnutter(m[2]);
      }
      if (!koord || koord.length < 2 || !Number.isFinite(koord[0]) || !Number.isFinite(koord[1])) {
        advarsler.ugyldige++; continue;
      }
      if (!medHoyde || koord.length < 3 || !Number.isFinite(koord[2])) { advarsler.utenHoyde++; continue; }
      /* Rundet til enheten: 6600000003 × 0.001 er 6600000.0030000005, og da
         var punktet «endret» mot det samme punktet fra XML-fila. */
      const n = _rund(oN + koord[0] * enhet, enhet), o = _rund(oO + koord[1] * enhet, enhet);
      const z = _rund(koord[2] * enhetH, enhetH);
      if (!app && felt.APP) app = felt.APP;
      const navn = felt.NAME || felt.NAVN || '';
      const k = _kode(felt.OBJTYPE, navn);
      const kode = k.kode || 'UTEN KODE';
      const id = navn.trim() || `${kode}|${n.toFixed(3)}|${o.toFixed(3)}|${z.toFixed(3)}`;
      if (sett.has(id)) { advarsler.doble++; continue; }
      sett.add(id);
      const tid = /^\d{4}-\d{2}-\d{2}/.test(felt.CREATETIME || '') ? felt.CREATETIME : '';
      const punkt = { id, kode, n, o, z, tid, nr: punkter.length + 1 };
      punkter.push(punkt);
      if (k.fraNavn) fraNavn.add(punkt);
    }
    if (!punkter.length) throw new Error('Fant ingen innmålte punkter i fila.');
    _samkjor(punkter, fraNavn);
    const dato = hode ? _sosiDato(verdi(hode, 'DATO')) : '';
    const prog = hode && hode.linjer.findIndex(l => /^\.+APPLICATION\b/i.test(l.trim()));
    let program = app;
    if (!program && prog >= 0) {
      const navn = /^\.+Navn\s+(.*)$/i.exec((hode.linjer[prog + 1] || '').trim());
      if (navn) program = _utenFnutter(navn[1]);
    }
    return {
      punkter, program: program || '',
      dato: _dato(dato, punkter),
      epsg: _KOORDSYS_EPSG[ks] || null,
      advarsler
    };
  }

  /** Tallet rundet til så mange desimaler som enheten har (0.001 → 3). */
  function _rund(v, enhet) {
    const des = Math.min(6, Math.max(0, Math.round(-Math.log10(enhet))));
    return +v.toFixed(des);
  }

  /** En SOSI-linje uten kommentaren: alt etter en «!» som ikke står i fnutter. */
  function _utenKommentar(l) {
    let i = 0, fnutt = '';
    for (; i < l.length; i++) {
      const c = l[i];
      if (fnutt) { if (c === fnutt) fnutt = ''; continue; }
      if (c === '"' || c === "'") fnutt = c;
      else if (c === '!') return l.slice(0, i);
    }
    return l;
  }

  function _utenFnutter(v) {
    const t = String(v || '').trim();
    const m = /^"([^"]*)"$|^'([^']*)'$/.exec(t);
    return m ? (m[1] !== undefined ? m[1] : m[2]) : t;
  }

  /* ..DATO er ÅÅÅÅMMDD i standarden. Står den på en annen måte, er den ikke
     til å stole på (Makin' Excavator skriver «10/12/2026», og om det er
     måned eller dag først, sier fila ikke) – da avgjør punktene. */
  function _sosiDato(v) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(v || '').trim());
    return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }

  /* Hentes der den bor, som Geo: KOF-posten leses likt for traseer og rør. */
  function _traseImport() {
    if (typeof TraseImport !== 'undefined') return TraseImport;
    return require('./traseimport.js');
  }

  /**
   * De innmålte punktene i en KOF-fil – eksporten fra VisualMachine og
   * liknende: én 05-post per punkt, med navn, kode, nord, øst og høyde.
   *
   * ID-EN ER NAVNET OG STEDET, IKKE BARE NAVNET. VisualMachine begynner på
   * nytt for hver fil: «P1» er et vannrør i den ene og en anboring tjue meter
   * unna i den neste. Med navnet alene ville den andre fila skrevet over den
   * første, punkt for punkt, uten et ord. Samme fil lest to ganger gir
   * fortsatt de samme id-ene, så den kjennes igjen.
   *
   * Sonen står i 01-posten når den står noe sted; datoen i en «Created:»-linje
   * i kommentarene.
   */
  function lesKOF(tekst) {
    const s = String(tekst || '').replace(/^﻿/, '');
    const T = _traseImport();
    const advarsler = { utenHoyde: 0, ugyldige: 0, doble: 0, referanser: 0 };
    const punkter = [];
    const sett = new Set();
    let sone = null, dato = '';
    for (const rad of s.split(/\r?\n/)) {
      const t = rad.trim();
      if (!t) continue;
      if (t[0] === '-') {
        const d = /Created:\s*(\d{4}-\d{2}-\d{2})/i.exec(t);
        if (d && !dato) dato = d[1];
        continue;
      }
      if (/^01\b/.test(t)) {
        const m = /\b\d{8}\s+\d+\s+(\d+)\b/.exec(t);
        if (m && T.KSYS[+m[1]]) sone = T.KSYS[+m[1]];
        continue;
      }
      if (!/^05\b/.test(t)) continue;
      const p = T.kofPunkt(rad);
      if (!p || !Number.isFinite(p.n) || !Number.isFinite(p.o)) { advarsler.ugyldige++; continue; }
      if (!Number.isFinite(p.z)) { advarsler.utenHoyde++; continue; }
      const kode = (p.kode || '').trim() || 'UTEN KODE';
      const sted = `${p.n.toFixed(3)}|${p.o.toFixed(3)}|${p.z.toFixed(3)}`;
      const id = (p.navn ? p.navn + '@' : kode + '|') + sted;
      if (sett.has(id)) { advarsler.doble++; continue; }
      sett.add(id);
      punkter.push({ id, kode, n: p.n, o: p.o, z: p.z, tid: '', nr: punkter.length + 1 });
    }
    if (!punkter.length) throw new Error('Fant ingen innmålte punkter i fila.');
    const epsg = { 32: 25832, 33: 25833, 35: 25835 }[sone] || null;
    return { punkter, program: '', dato, epsg, advarsler };
  }

  /** Er dette en KOF med punkt? En 05-post med tall bakerst er nok. */
  function _erKof(s) {
    return /^[ \t]?05[ \t]+\S.*\d[ \t]*$/m.test(s) && !/<\w/.test(s.slice(0, 200));
  }

  /** Fila, hvilken av de tre den er: SOSI om den begynner med .HODE, LandXML, eller KOF. */
  function lesFil(tekst) {
    const s = String(tekst || '').replace(/^﻿/, '');
    if (/^\s*\.HODE\b/.test(s)) return lesSOSI(s);
    if (/<LandXML[\s>]/.test(s)) return lesLandXML(s);
    if (_erKof(s)) return lesKOF(s);
    throw new Error('Fila er verken LandXML, SOSI eller KOF. Velg en .xml-, .sos- eller .kof-eksport fra maskinstyringen.');
  }

  /* ---------------- kodene ---------------- */

  /* Ord som gjør en kode til et PUNKT – noe som står på røret, ikke røret selv. */
  const _PUNKTORD = new Set(['MUFFE', 'ANBORING', 'ANNBORING', 'KUM', 'STAKEKUM', 'STAGEKUM',
    'SPYLEKUM', 'GREN', 'BEND', 'BØY', 'BOY', 'ENDE', 'ENDELOKK', 'PROPP', 'KRYSS',
    'OVERGANG', 'REDUKSJON', 'VENTIL', 'HYDRANT', 'SKJØT', 'SKJOT', 'PUNKT', 'PNT', 'PKT',
    // pumpestasjonen og sluket står på ledningen – «pumpeledning» og «pumpe» er rør, og er ikke med
    'PUMPESTASJON', 'PST', 'PUMPEKUM', 'PUMPEHUS', 'SLUK', 'SANDFANG']);
  /* Sammensatte ord og skrivemåter fra maskinene: «sveisemuffe», «el muffe»,
     «andborring», «sveisskjøt». */
  const _PUNKTENDING = /(MUFFE|SKJØT|SKJOT|SKJØYT|BORING|BORRING|VENTIL|KUM)$/;
  const _erPunktord = w => _PUNKTORD.has(w) || _PUNKTENDING.test(w)
    || w === 'GRENRØR' || w === 'GRENROR' || w === 'ENDEPUNKT';
  const _SYSTEM = { SP: 'spill', VA: 'vann', VL: 'vann', OV: 'overvann', DR: 'drens', AF: 'felles', TR: 'kabel' };
  /* Systemet skrevet ut, hvor som helst i koden – «160 kloakk», «vann 110». */
  const _SYSTEMORD = { VANN: 'vann', VANNLEDNING: 'vann', VANNRØR: 'vann', VANNROR: 'vann', VANNL: 'vann', VANL: 'vann',
    SPILLVANN: 'spill', SPILVANN: 'spill', KLOAKK: 'spill', AVLØP: 'spill', AVLOP: 'spill', OVERVANN: 'overvann' };
  const _MATERIALER = ['PEH', 'PEL', 'PE', 'PP', 'PVC', 'GRP', 'BETONG', 'BET', 'DUKTIL', 'DUK', 'STÅL', 'STAL'];
  const _KABELORD = new Set(['FIBER', 'KABEL', 'TREKKERØR', 'TREKKEROR', 'EL']);
  const _DRENSORD = new Set(['DRENS', 'DREN']);
  /* Et tall foran disse er en vinkel, ikke en dimensjon: «45 grader bend 110 vann». */
  const _VINKELORD = new Set(['GRADER', 'GRAD', '°']);

  /**
   * Hva en kode fra operatøren betyr: linje eller punkt, dimensjon og system.
   *
   * Kodene er fritekst – «90PE», «180 PE», «SP 160PE», «110DRENS», «vann 63».
   * Svaret er et forslag: kodetabellen lar brukeren rette det, og det rettede
   * vinner.
   *
   * Systemet: forkortelsen først i koden, så systemet skrevet ut, så kabel og
   * drens. Skrevet ut går foran kabel fordi «el muffe 110 vann» er en
   * elektromuffe på vannrøret, ikke en kabel.
   *
   * Et rør med kjent system er en linje også uten dimensjon – «kabel gatelys»
   * og «avlop» er traseer, ikke punkt. Dimensjonen rettes i kodetabellen.
   */
  function tolkKode(kode) {
    const ren = String(kode || '').toUpperCase().replace(/_/g, ' ')
      .replace(/(\d)([A-ZÆØÅ])/g, '$1 $2').replace(/([A-ZÆØÅ])(\d)/g, '$1 $2')
      .replace(/\s+/g, ' ').trim();
    const ord = ren ? ren.split(' ') : [];
    const har = w => ord.includes(w);
    const erPunkt = ord.some(_erPunktord);
    const dimPlass = ord.findIndex((w, i) => /^\d+$/.test(w) && +w >= 16 && +w <= 3000
      && !_VINKELORD.has(ord[i + 1]));
    const dimOrd = dimPlass >= 0 ? ord[dimPlass] : undefined;
    const dim = dimOrd ? +dimOrd : null;
    /* Forkortelsen først i koden («SP 160PE») – eller sist («110 MM SP», slik
       Leica iCON-operatørene skriver den). Midt inni er den for ofte noe annet. */
    const prefiks = ord.length > 1 && _SYSTEM[ord[0]] ? ord[0]
      : ord.length > 1 && _SYSTEM[ord[ord.length - 1]] ? ord[ord.length - 1] : null;
    let system = prefiks ? _SYSTEM[prefiks] : '';
    const utskrevet = ord.find(w => _SYSTEMORD[w]);
    if (!system && utskrevet) system = _SYSTEMORD[utskrevet];
    if (!system && ord.some(w => _KABELORD.has(w))) system = 'kabel';
    if (!system && ord.some(w => _DRENSORD.has(w))) system = 'drens';
    const materiale = _MATERIALER.find(har) || (har('FIBER') ? 'FIBER' : '');
    const variant = ord.filter((w, i) => w !== prefiks && i !== dimPlass && w !== materiale && w !== 'MM'
      && !_erPunktord(w) && !_KABELORD.has(w) && !_DRENSORD.has(w) && !_SYSTEMORD[w]).join(' ');
    const linje = !erPunkt && (dim || system);
    return { form: linje ? 'linje' : 'punkt', dim, materiale, system, variant };
  }

  /* ---------------- punktene i eksporten ---------------- */

  /**
   * Typene et målt punkt kan ha i eksporten: navnet i kodetabellen, objekt-
   * typen i SOSI, LandXML og GeoJSON, og koden i KOF (høyst åtte tegn).
   * Katalogen er programmets egen, som for ledningene – skal fila følge en
   * bestemt standard, er det her navnene endres.
   */
  const PUNKTTYPER = {
    kum: { navn: 'Kum', objtype: 'Kum', kof: 'KUM' },
    pumpestasjon: { navn: 'Pumpestasjon', objtype: 'Pumpestasjon', kof: 'PUMPEST' },
    ventil: { navn: 'Ventil', objtype: 'Ventil', kof: 'VENTIL' },
    hydrant: { navn: 'Hydrant', objtype: 'Hydrant', kof: 'HYDRANT' },
    anboring: { navn: 'Anboring', objtype: 'Anboring', kof: 'ANBORING' },
    muffe: { navn: 'Muffe/skjøt', objtype: 'Muffe', kof: 'MUFFE' },
    bend: { navn: 'Bend', objtype: 'Bend', kof: 'BEND' },
    gren: { navn: 'Grenrør/kryss', objtype: 'Grenrør', kof: 'GREN' },
    endelokk: { navn: 'Endelokk/propp', objtype: 'Endelokk', kof: 'ENDELOKK' },
    sluk: { navn: 'Sluk/sandfang', objtype: 'Sluk', kof: 'SLUK' },
    overgang: { navn: 'Overgang', objtype: 'Overgang', kof: 'OVERGANG' }
  };
  /* Ordene som gir typen, i den rekkefølgen de vinner: «pumpekum» er en
     pumpestasjon, ikke en kum, og «brannventil» er en hydrant. */
  const _PUNKTTYPEORD = [
    ['pumpestasjon', w => ['PUMPESTASJON', 'PST', 'PUMPEKUM', 'PUMPEHUS'].includes(w)],
    ['hydrant', w => w === 'HYDRANT' || w === 'BRANNVENTIL' || w === 'BRANNKUM'],
    ['sluk', w => ['SLUK', 'SANDFANG', 'SLUKRIST'].includes(w)],
    ['kum', w => /KUM$/.test(w) || w === 'KUMLOKK'],
    ['ventil', w => /VENTIL$/.test(w)],
    ['anboring', w => /BOR+ING$/.test(w)],
    ['gren', w => ['GREN', 'GRENRØR', 'GRENROR', 'KRYSS', 'T-RØR', 'T-ROR'].includes(w)],
    ['bend', w => ['BEND', 'BØY', 'BOY'].includes(w)],
    ['overgang', w => w === 'OVERGANG' || w === 'REDUKSJON'],
    ['endelokk', w => ['ENDE', 'ENDELOKK', 'PROPP', 'ENDEPUNKT'].includes(w)],
    ['muffe', w => /(MUFFE|SKJØT|SKJOT|SKJØYT)$/.test(w)]
  ];

  /**
   * Typen koden selv sier – nøkkelen i `PUNKTTYPER`, eller '' når koden ikke
   * sier hva punktet er («PKT», «fastmerke»). Et slikt punkt er ikke med i
   * eksporten før brukeren velger en type i kodetabellen.
   */
  function punkttype(kode) {
    const ord = String(kode || '').toUpperCase().replace(/_/g, ' ')
      .replace(/(\d)([A-ZÆØÅ])/g, '$1 $2').replace(/([A-ZÆØÅ])(\d)/g, '$1 $2')
      .split(/\s+/).filter(Boolean);
    for (const [type, passer] of _PUNKTTYPEORD) if (ord.some(passer)) return type;
    return '';
  }

  /** Typen punktene med denne koden har i eksporten: kodetabellens, ellers det koden sier. */
  function punkttypeAv(k, kode) {
    if (k && typeof k.punkttype === 'string' && (k.punkttype === '' || PUNKTTYPER[k.punkttype])) return k.punkttype;
    return punkttype(kode);
  }

  /* ---------------- fargene ---------------- */

  /* Fargene en kode kan få. Nøklene er navn på CSS-variabler (--ror-…), se
     app.css – stilarket er eneste sted en farge defineres, som for alt annet. */
  const FARGER = {
    vann: 'Vann (blå)', spill: 'Spillvann (brun)', overvann: 'Overvann (turkis)',
    drens: 'Drens (oliven)', kabel: 'Kabelrør (lilla)', felles: 'Felles avløp (mørkebrun)',
    p1: 'Rødoransje', p2: 'Gul', p3: 'Rosa', p4: 'Lyseblå', p5: 'Lime', p6: 'Lys grå',
    punkt: 'Punkt (hvit)'
  };
  const _PALETT = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];

  /**
   * Kodetabellen for et sett punkter: tolkningen pluss farge og «vis».
   *
   * Rør med kjent system får systemets farge – alt vann er blått. Rør uten
   * system får hver sin palettfarge i den rekkefølgen de dukker opp, så to
   * ukjente rør i samme grøft aldri får samme farge. Det som står i `finnes`,
   * er brukerens, og røres ikke.
   */
  function koderFra(punkter, finnes, linjekoder) {
    const ut = Object.assign({}, finnes || {});
    const brukt = new Set(Object.values(ut).map(k => k && k.farge));
    let neste = 0;
    const ledig = () => {
      for (let i = 0; i < _PALETT.length; i++) {
        const f = _PALETT[(neste + i) % _PALETT.length];
        if (!brukt.has(f)) { neste = (neste + i + 1) % _PALETT.length; return f; }
      }
      return _PALETT[(neste++) % _PALETT.length];
    };
    for (const p of punkter || []) {
      if (ut[p.kode]) continue;
      const t = tolkKode(p.kode);
      /* En kode fila har målt som linje («MUR», «GRØFT»), er en linje
         – også når navnet ikke sier det. Kodetabellen kan rette det. */
      if (linjekoder && linjekoder.has(p.kode)) t.form = 'linje';
      const farge = t.form === 'punkt' ? 'punkt' : (t.system || ledig());
      brukt.add(farge);
      ut[p.kode] = Object.assign(t, { farge, vis: true, punkttype: punkttype(p.kode) });
    }
    return ut;
  }

  /* ---------------- anlegget ---------------- */

  /* Innstillingene til et røranlegg. Etappe 2 utvider den med grøfta. */
  const StandardRormal = { maksAvstand: 25 };

  /** Dataene til et nytt røranlegg. Linjene lagres ikke – de regnes av dette. */
  function nyRor() {
    return { sone: 32, kilder: [], punkter: [], koder: {}, retting: nyRetting(), filLinjer: [] };
  }

  /** Rettingene til et anlegg som ikke er rettet. `flytt`, `nye` og `navn` – se `brukRetting`. */
  function nyRetting() {
    return { av: [], brudd: [], koble: [], flytt: {}, nye: [], navn: {}, hoyde: {} };
  }

  /* ---------------- linjene ---------------- */

  /** Vannrett avstand fra q til strekket a–b. */
  function avstandTilStrekk(q, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0;
    return Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
  }

  const _par = (a, b) => (a < b ? a + '\u0001' + b : b + '\u0001' + a);

  /**
   * Rørene, trukket av punktene.
   *
   * Per kode: minste spenntre over alle par som ligger innenfor maks avstand.
   * Treet følger røret fordi naboene langs røret alltid er nærmere enn noe
   * annet med samme kode. Så deles det i polylinjer mellom knutene (grad ≠ 2).
   *
   * RETTINGENE:
   * - `av`: punktet er ikke med i noe.
   * - `koble`: kanten legges inn FØRST, også over maks avstand.
   * - `brudd`: kanten tas ut ETTER at treet er bygd. Tas den ut før, kobler
   *   treet bare rundt bruddet via nærmeste nabo – på et rør med 10 m mellom
   *   punktene er 90 → 110 bare 20 m, og streken flytter seg i stedet for å
   *   brytes. Tatt ut etterpå deler den treet, og det er det brukeren ba om.
   * - `nye`: et punkt brukeren har satt inn på en strek (`paaStrekk`), står
   *   mellom de to punktene også i en linje fra fila. Flyttede og nye punkt
   *   står alt i `ror.punkter` – se `brukRetting`.
   *
   * En kobling der den ene enden er i en linje fra fila, eller i et annet
   * rør enn treet, kobles til slutt: rørene med de to endene blir ett. Før
   * ble den bare telt som en kobling uten treff, og «Koble» gjorde ingenting
   * på filer som har linjene sine med (Xsite, Leica iCON).
   *
   * @param {{punkter, koder, retting}} ror
   * @param {{maksAvstand:number}} mal
   * @param {(p) => {x:number, y:number}} tilXY  punktet i arbeidssonen
   */
  function byggLinjer(ror, mal, tilXY) {
    const maks = Math.max(1, (mal && mal.maksAvstand) || StandardRormal.maksAvstand);
    const retting = (ror && ror.retting) || {};
    const av = new Set(retting.av || []);
    const brudd = new Set((retting.brudd || []).map(([a, b]) => _par(a, b)));
    const koble = retting.koble || [];
    /* PUNKT BRUKEREN HAR LAGT TIL MED «LEGG TIL PUNKT» (`bundet`) henger bare
       i strekene brukeren la – på streken det ble satt inn på, eller i enden
       det forlenget. Før ble de også knyttet til nærmeste punkt med samme navn,
       og et fiberrør som ble forlenget forbi et annet fiberrør, ble sydd fast
       i det. Eldre lagt-til punkt har ikke merket og står som før. */
    const bundne = new Set((retting.nye || []).filter(q => q.bundet).map(q => q.id));
    const perKode = new Map();
    const objekter = [];
    const bruddTraff = new Set(), koblingTraff = new Set();
    const koden = kode => (ror.koder && ror.koder[kode]) || tolkKode(kode);
    /* LINJENE FRA FILA FØRST – se `_planlinjer`. Fila sier hvilke punkt som
       henger sammen, og da gjettes det ikke: linja trekkes i fila sin
       rekkefølge. Et punkt som er slått av, eller et brudd brukeren har satt,
       deler den. Koden er den flest av punktene har – operatøren fortsatte
       gjerne fra enden av én serie inn i den neste. Punktene i en slik linje
       er ikke med i gjettingen under. */
    const fraFil = [], iFilLinje = new Set();
    const punktAv = new Map(((ror && ror.punkter) || []).map(p => [p.id, p]));
    // punktene brukeren har satt inn, per strekk – nærmest det første punktet først
    const innsatt = new Map();
    for (const q of retting.nye || []) {
      const p = punktAv.get(q.id);
      if (!p || !Array.isArray(q.paaStrekk) || q.paaStrekk.length !== 2) continue;
      const [a, b] = q.paaStrekk;
      if (!innsatt.has(_par(a, b))) innsatt.set(_par(a, b), []);
      innsatt.get(_par(a, b)).push(p);
    }
    // runde for runde: et punkt kan være satt inn på en strek som selv går til et innsatt punkt
    const settInn = ider => {
      let ut = ider;
      for (let runde = 0; runde < 100 && innsatt.size; runde++) {
        const med = new Set(ut), ny = [ut[0]];
        for (let i = 1; i < ut.length; i++) {
          const her = innsatt.get(_par(ut[i - 1], ut[i]));
          const a = punktAv.get(ut[i - 1]);
          if (her && a) {
            const inn = her.filter(p => !med.has(p.id))
              .sort((x, y) => Math.hypot(x.o - a.o, x.n - a.n) - Math.hypot(y.o - a.o, y.n - a.n));
            for (const p of inn) { med.add(p.id); ny.push(p.id); }
          }
          ny.push(ut[i]);
        }
        if (ny.length === ut.length) break;
        ut = ny;
      }
      return ut;
    };
    for (const fl of (ror && ror.filLinjer) || []) {
      const telle = new Map();
      // flest etter navnet de ble MÅLT med – et punkt med nytt navn tar ikke linja med seg
      for (const id of fl.punkter) {
        const p = punktAv.get(id);
        if (p) { const k = kanonisk(ror, _maaltKode(p)); telle.set(k, (telle.get(k) || 0) + 1); }
      }
      const kode = [...telle].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0])[0];
      if (!kode) continue;
      /* NYTT NAVN DELER LINJA. Et punkt brukeren har gitt nytt navn
         (`retting.navn`), hører til det navnet – linja deles der navnet
         skifter, og hver bit tegnes med sitt. Uten nye navn er det én bit
         med koden over, akkurat som før. */
      const navnAv = p => (p.maaltKode !== undefined ? kanonisk(ror, p.kode) : kode);
      const biter = [];
      let bit = [];
      for (const id of settInn(fl.punkter)) {
        const p = punktAv.get(id);
        if (!p || av.has(id)) { biter.push(bit); bit = []; continue; }
        const forrige = bit[bit.length - 1];
        if (forrige && brudd.has(_par(forrige.id, id))) { bruddTraff.add(_par(forrige.id, id)); biter.push(bit); bit = []; }
        else if (forrige && navnAv(forrige) !== navnAv(p)) { biter.push(bit); bit = []; }
        bit.push(p);
      }
      biter.push(bit);
      for (const b of biter) {
        if (b.length < 2) continue;
        const bk = navnAv(b[0]);
        const k = koden(bk);
        // tegnes den som punkt, eller er den skjult, står punktene som det koden sier
        if (k.vis === false || k.form !== 'linje') continue;
        for (const p of b) iFilLinje.add(p.id);
        fraFil.push({ kode: bk, punkter: b });
      }
    }
    for (const p of (ror && ror.punkter) || []) {
      if (av.has(p.id) || iFilLinje.has(p.id)) continue;
      // en kode brukeren har slått sammen med en annen, trekkes som den andre – se `forslagSammen`
      const kode = kanonisk(ror, p.kode);
      const k = (ror.koder && (ror.koder[kode] || ror.koder[p.kode])) || tolkKode(kode);
      if (k.vis === false) continue;
      if (k.form !== 'linje') { objekter.push(p); continue; }
      if (!perKode.has(kode)) perKode.set(kode, []);
      perKode.get(kode).push(p);
    }
    /* MUFFER OG BEND SOM BRO – bare med knappen på (`mal.muffeBro`). Se
       `_muffeBro`. Av er det nøyaktig som før. */
    const broer = mal && mal.muffeBro && objekter.length && perKode.size
      ? _muffeBro(perKode, objekter, maks, tilXY, koden) : [];
    const linjer = [], enslige = [];
    const maal = (lp, lxy) => {
      let lengde = 0, lengde3d = 0;
      for (let k = 1; k < lp.length; k++) {
        const d = Math.hypot(lxy[k].x - lxy[k - 1].x, lxy[k].y - lxy[k - 1].y);
        lengde += d;
        lengde3d += Math.hypot(d, lp[k].z - lp[k - 1].z);
      }
      return { lengde, lengde3d };
    };
    const brukteIder = new Set();
    for (const f of fraFil) {
      const lxy = f.punkter.map(tilXY);
      // to linjer med samme kode og ender – en ring som er målt to ganger – må likevel ha hver sin id
      let id = f.kode + ':' + [f.punkter[0].id, f.punkter[f.punkter.length - 1].id].sort().join('~') + '#fil';
      for (let n = 2; brukteIder.has(id); n++) id = id.replace(/#fil\d*$/, '#fil' + n);
      brukteIder.add(id);
      linjer.push(Object.assign({ id, kode: f.kode, punkter: f.punkter, xy: lxy, fraFil: true }, maal(f.punkter, lxy)));
    }
    for (const [kode, pts] of perKode) {
      const n = pts.length;
      const xy = pts.map(tilXY);
      const plass = new Map(pts.map((p, i) => [p.id, i]));
      /* «KOBLES I MÅLEREKKEFØLGE» (`trekk: 'rekke'` i kodetabellen): bare
         punktet som ble målt rett før og rett etter – ikke nærmeste nabo.
         Til trekkerør og fiber som ligger tett i tett med samme navn: der
         syr nærmeste nabo rørene i kryss og tvers. */
      const k = koden(kode);
      let kanter = k.trekk === 'rekke' ? _rekkeKanter(pts, xy, maks) : _naerPar(xy, maks);
      if (bundne.size) kanter = kanter.filter(([, i, j]) => !bundne.has(pts[i].id) && !bundne.has(pts[j].id));
      const far = Array.from({ length: n }, (_, i) => i);
      const rotAv = x => { while (far[x] !== x) { far[x] = far[far[x]]; x = far[x]; } return x; };
      const nabo = Array.from({ length: n }, () => []);
      const knytt = (i, j) => {
        const a = rotAv(i), b = rotAv(j);
        if (a === b) return false;
        far[a] = b; nabo[i].push(j); nabo[j].push(i);
        return true;
      };
      /* Et punkt satt inn på en strek, står mellom de to punktene – også når
         streken var en kobling lenger enn maks avstand. Den gamle kanten blir
         da en ring, og treet tar den ikke. Det sist innsatte først: et punkt
         satt inn mellom a og et innsatt punkt p, skal stå mellom dem – ikke
         henge på p når a–p–b alt er knyttet. */
      for (const q of (retting.nye || []).slice().reverse()) {
        if (!Array.isArray(q.paaStrekk) || !plass.has(q.id)) continue;
        const i = plass.get(q.id), a = plass.get(q.paaStrekk[0]), b = plass.get(q.paaStrekk[1]);
        if (a !== undefined) knytt(a, i);
        if (b !== undefined) knytt(i, b);
      }
      for (const [a, b] of koble) {
        const i = plass.get(a), j = plass.get(b);
        if (i === undefined || j === undefined) continue;
        koblingTraff.add(_par(a, b));
        knytt(i, j);
      }
      for (const [, i, j] of kanter) knytt(i, j);
      for (let i = 0; i < n; i++) {
        nabo[i] = nabo[i].filter(j => {
          const p = _par(pts[i].id, pts[j].id);
          if (!brudd.has(p)) return true;
          bruddTraff.add(p);
          return false;
        });
      }
      const brukt = new Set();
      const kant = (i, j) => (i < j ? i + ',' + j : j + ',' + i);
      const gaa = (start, neste) => {
        const sti = [start, neste];
        brukt.add(kant(start, neste));
        let forrige = start, her = neste;
        while (nabo[her].length === 2) {
          const videre = nabo[her][0] === forrige ? nabo[her][1] : nabo[her][0];
          if (brukt.has(kant(her, videre))) break;
          brukt.add(kant(her, videre));
          sti.push(videre);
          forrige = her; her = videre;
        }
        return sti;
      };
      const stier = [];
      for (let i = 0; i < n; i++) {
        if (nabo[i].length === 0) { enslige.push(pts[i]); continue; }
        if (nabo[i].length === 2) continue;
        for (const j of nabo[i]) if (!brukt.has(kant(i, j))) stier.push(gaa(i, j));
      }
      for (let sti of stier) {
        // fra den enden som ble målt først – oftest den operatøren begynte i
        if (pts[sti[sti.length - 1]].nr < pts[sti[0]].nr) sti = sti.slice().reverse();
        const lp = sti.map(i => pts[i]), lxy = sti.map(i => xy[i]);
        const { lengde, lengde3d } = maal(lp, lxy);
        /* Id-en er de to endene. Treet har ingen ringer, så to rør med samme
           kode kan ikke dele begge endene – men de kan dele ett punkt: i en
           gren er knuten med i tre rør. Minste punkt-id var ofte knuten, og da
           fikk tre rør samme id og samme profil. Sortert, så retningen ikke
           spiller inn. */
        const ender = [lp[0].id, lp[lp.length - 1].id].sort();
        linjer.push({ id: kode + ':' + ender.join('~'), kode, punkter: lp, xy: lxy, lengde, lengde3d });
      }
    }
    /* KOBLINGENE TREET IKKE NÅDDE: én ende i en linje fra fila, i et annet
       rør, eller et enslig punkt. Rørene med de to endene blir ett – runde for
       runde, så en kjede av koblinger blir ett rør uansett rekkefølge. */
    const enslig = id => enslige.findIndex(p => p.id === id);
    const endeAv = id => {
      for (const l of linjer) {
        if (l.punkter[0].id === id) return { l, forst: true };
        if (l.punkter[l.punkter.length - 1].id === id) return { l, forst: false };
      }
      return null;
    };
    for (let igjen = true; igjen;) {
      igjen = false;
      for (const [a, b] of koble) {
        if (koblingTraff.has(_par(a, b))) continue;
        let ea = endeAv(a), eb = endeAv(b);
        const ia = ea ? -1 : enslig(a), ib = eb ? -1 : enslig(b);
        /* b ER ET HVILKET SOM HELST PUNKT: midt på et rør, av hvilken som
           helst type, eller en kum eller muffe. Røret med a forlenges dit, og
           det andre står som det er – se «ULIKE KODER» under. */
        const midt = !eb && ib < 0 && !av.has(b) ? punktAv.get(b) || null : null;
        if ((!ea && ia < 0) || (!eb && ib < 0 && !midt) || (ea && eb && ea.l === eb.l)) continue;
        if (midt && ea && ea.l.punkter.includes(midt)) continue;
        const ka = ea ? ea.l.kode : kanonisk(ror, enslige[ia].kode);
        const kb = eb ? eb.l.kode : midt ? kanonisk(ror, midt.kode) : kanonisk(ror, enslige[ib].kode);
        const kode = ka;
        // a sist i den første, b først i den andre
        const del = (e, i, forst) => (e ? (e.forst === forst ? e.l.punkter.slice() : e.l.punkter.slice().reverse()) : [enslige[i]]);
        /* ULIKE KODER: røret med a – enden som ble klikket først – forlenges
           til punktet b. Røret med b står som det er, og de to møtes i
           punktet, slik en overgang fra 180 til 160 eller en kabel som
           fortsetter med en annen kode gjør. Her nektet «Koble» før, og den
           valgte enden forsvant: det hullet kunne ikke lukkes i det hele tatt. */
        const ulik = ka !== kb || !!midt;
        const pb = midt || (eb ? (eb.forst ? eb.l.punkter[0] : eb.l.punkter[eb.l.punkter.length - 1]) : enslige[ib]);
        let lp = del(ea, ia, false).concat(ulik ? [pb] : del(eb, ib, true));
        if (lp[lp.length - 1].nr < lp[0].nr) lp = lp.reverse();
        for (const e of ulik ? [ea] : [ea, eb]) if (e) linjer.splice(linjer.indexOf(e.l), 1);
        for (const id of ulik ? [a] : [a, b]) { const i = enslig(id); if (i >= 0) enslige.splice(i, 1); }
        const lxy = lp.map(tilXY);
        const ender = [lp[0].id, lp[lp.length - 1].id].sort();
        let id = kode + ':' + ender.join('~');
        for (let n = 2; linjer.some(l => l.id === id); n++) id = kode + ':' + ender.join('~') + '#' + n;
        linjer.push(Object.assign({ id, kode, punkter: lp, xy: lxy }, maal(lp, lxy)));
        koblingTraff.add(_par(a, b));
        igjen = true;
      }
    }
    /* Et brudd mellom to punkt som nå har hvert sitt navn, har gjort jobben
       sin – det var der brukeren klippet før biten fikk nytt navn. */
    for (const [a, b] of retting.brudd || []) {
      const pa = punktAv.get(a), pb = punktAv.get(b);
      if (pa && pb && kanonisk(ror, pa.kode) !== kanonisk(ror, pb.kode)) bruddTraff.add(_par(a, b));
    }
    linjer.sort((a, b) => (a.kode < b.kode ? -1 : a.kode > b.kode ? 1 : b.lengde - a.lengde));
    return {
      linjer, enslige, objekter, broer,
      bruddUtenTreff: (retting.brudd || []).filter(([a, b]) => !bruddTraff.has(_par(a, b))).length,
      koblingUtenTreff: koble.filter(([a, b]) => !koblingTraff.has(_par(a, b))).length
    };
  }

  /**
   * Parene av målte punkt som ble målt etter hverandre, innen maks avstand –
   * samme form som `_naerPar`. Punkt brukeren har lagt til, er ikke med: de
   * henger i sine egne streker.
   * @returns {Array<[number, number, number]>} [avstand, i, j] med i < j
   */
  function _rekkeKanter(pts, xy, maks) {
    // de målte punktene i den rekkefølgen de ble målt: tiden, så nummeret
    const rekke = pts.map((p, i) => i).filter(i => !pts[i].lagtTil)
      .sort((a, b) => {
        const ta = pts[a].tid || '', tb = pts[b].tid || '';
        return ta < tb ? -1 : ta > tb ? 1 : (pts[a].nr || 0) - (pts[b].nr || 0) || a - b;
      });
    const kanter = [];
    for (let k = 1; k < rekke.length; k++) {
      const i = rekke[k - 1], j = rekke[k];
      const d = Math.hypot(xy[i].x - xy[j].x, xy[i].y - xy[j].y);
      if (d <= maks) kanter.push([d, Math.min(i, j), Math.max(i, j)]);
    }
    return kanter;
  }

  /**
   * Alle par innen maks avstand, funnet i et rutenett så det ikke blir n² –
   * sortert etter avstand. Lik avstand avgjøres av rekkefølgen i fila, så
   * svaret er det samme hver gang.
   * @returns {Array<[number, number, number]>} [avstand, i, j] med i < j
   */
  function _naerPar(xy, maks) {
    const ruter = new Map();
    xy.forEach((q, i) => {
      const k = Math.floor(q.x / maks) + ',' + Math.floor(q.y / maks);
      if (!ruter.has(k)) ruter.set(k, []);
      ruter.get(k).push(i);
    });
    const kanter = [];
    for (let i = 0; i < xy.length; i++) {
      const cx = Math.floor(xy[i].x / maks), cy = Math.floor(xy[i].y / maks);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const j of ruter.get((cx + dx) + ',' + (cy + dy)) || []) {
            if (j <= i) continue;
            const d = Math.hypot(xy[i].x - xy[j].x, xy[i].y - xy[j].y);
            if (d <= maks) kanter.push([d, i, j]);
          }
        }
      }
    }
    kanter.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    return kanter;
  }

  /**
   * MUFFER OG BEND SOM BRO OVER HULL – knappen «Muffer og bend binder rørene
   * sammen» (`mal.muffeBro`).
   *
   * HVORFOR. Operatøren måler skjøten som et punkt – «vann 110 sveisemuffe»,
   * «el muffe 160 vann», «110 bend» – og ikke som et punkt på røret. Et
   * punktobjekt er ikke en del av røret, så der dagens innmåling slutter og
   * neste begynner, står det gjerne 26–30 m mellom de to nærmeste
   * rørpunktene og muffen midt imellom. Det er over maks avstand, og røret
   * står i to biter selv om alt er målt.
   *
   * REGELEN. En muffe kan stå på et rør når
   *   · systemet og dimensjonen passer (som for «samme rør», se `_forenlig`) –
   *     en spillvannsmuffe binder ikke vannrøret, og en 160-muffe ikke et
   *     110-rør. Passer den på flere, er det røret med nærmeste punkt;
   *   · den BINDER TO BITER SAMMEN – alene eller sammen med andre muffer på
   *     rad, hver innen maks avstand av den neste. En muffe ved enden av et
   *     rør, eller ved siden av et rør som alt henger sammen, er ikke med:
   *     den ville bare blitt en stubb ut fra røret.
   * Muffen står fortsatt som punktobjekt i kartet; den er bare også et punkt
   * på røret, med den høyden den ble målt med. Ingen punkt eller koder
   * endres.
   *
   * Legger muffene til i `perKode` (det er det som gjør dem til rørpunkt).
   * @returns {Array<{id, kode, ror}>} muffene som bygger bro, og røret de står på
   */
  function _muffeBro(perKode, objekter, maks, tilXY, koden) {
    const koder = [...perKode.keys()];
    const xyAv = new Map([...perKode].map(([k, pts]) => [k, pts.map(tilXY)]));
    const avst = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // 1. Hver muffe til det nærmeste røret den passer på. Runde for runde: en
    //    muffe midt i en rekke når røret gjennom muffen ved siden av.
    const kand = objekter.map(o => ({ o, xy: tilXY(o), t: koden(o.kode), kode: null, d: Infinity }));
    const passer = new Map();
    for (const c of kand) passer.set(c, koder.filter(k => _forenlig(c.t, koden(k))));
    for (let endret = true; endret;) {
      endret = false;
      for (const c of kand) {
        for (const kode of passer.get(c)) {
          let d = Infinity;
          for (const q of xyAv.get(kode)) d = Math.min(d, avst(q, c.xy));
          for (const x of kand) if (x !== c && x.kode === kode) d = Math.min(d, avst(x.xy, c.xy));
          if (d <= maks && (d < c.d - 1e-9 || (Math.abs(d - c.d) <= 1e-9 && c.kode !== null && kode < c.kode))) {
            if (c.kode !== kode) endret = true;
            c.kode = kode; c.d = d;
          }
        }
      }
    }
    const broer = [];
    for (const kode of koder) {
      const her = kand.filter(c => c.kode === kode);
      if (!her.length) continue;
      const pts = perKode.get(kode), xy = xyAv.get(kode);
      // 2. Bitene røret står i uten muffene
      const far = Array.from({ length: xy.length }, (_, i) => i);
      const rot = (f, x) => { while (f[x] !== x) { f[x] = f[f[x]]; x = f[x]; } return x; };
      for (const [, i, j] of _naerPar(xy, maks)) { const a = rot(far, i), b = rot(far, j); if (a !== b) far[a] = b; }
      const nrAv = new Map();
      const bit = xy.map((_, i) => { const r = rot(far, i); if (!nrAv.has(r)) nrAv.set(r, nrAv.size); return nrAv.get(r); });
      // 3. Et tre over bitene og muffene: én node per bit, så muffene
      const K = nrAv.size, M = her.length;
      const kanter = [];
      her.forEach((c, a) => {
        const naer = new Map();
        xy.forEach((q, i) => {
          const d = avst(q, c.xy);
          if (d <= maks && (!naer.has(bit[i]) || d < naer.get(bit[i]))) naer.set(bit[i], d);
        });
        for (const [b, d] of naer) kanter.push([d, K + a, b]);
        for (let b = a + 1; b < M; b++) {
          const d = avst(c.xy, her[b].xy);
          if (d <= maks) kanter.push([d, K + a, K + b]);
        }
      });
      kanter.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
      const f2 = Array.from({ length: K + M }, (_, i) => i);
      const nabo = Array.from({ length: K + M }, () => []);
      for (const [, a, b] of kanter) {
        const ra = rot(f2, a), rb = rot(f2, b);
        if (ra === rb) continue;
        f2[ra] = rb; nabo[a].push(b); nabo[b].push(a);
      }
      // 4. Muffene som henger løst – en stubb ut fra én bit – tas bort, til
      //    bare de som binder biter sammen står igjen
      const ute = new Set();
      for (let endret = true; endret;) {
        endret = false;
        for (let a = K; a < K + M; a++) {
          if (!ute.has(a) && nabo[a].filter(b => !ute.has(b)).length < 2) { ute.add(a); endret = true; }
        }
      }
      for (let a = K; a < K + M; a++) {
        if (ute.has(a)) continue;
        const { o } = her[a - K];
        pts.push(o);
        broer.push({ id: o.id, kode: o.kode, ror: kode });
      }
    }
    return broer;
  }

  /* ---------------- samme rør, ulike koder ---------------- */

  /*
   * HVORFOR. Et rør målt av tre maskiner over tre måneder får tre, fire, sju
   * koder: «SP 160PE» fra Xsite, «avlop160» fra KOF-en, «sp 160» og «spilvann
   * 160» fra gravemaskinen. Linjene trekkes bare mellom punkt med samme kode,
   * så røret stopper der koden skifter – det ser ut som hull, men er målt.
   *
   * PÅ KNAPP, IKKE AUTOMATISK. Programmet foreslår, med grunnen, og brukeren
   * slår sammen eller sier nei. To koder kan se like ut og likevel være to rør.
   * Sammenslåingen er et oppslag (`ror.alias`): punktene og kodene deres røres
   * ikke, og den kan skilles igjen.
   */

  /** Koden en kode tegnes som etter brukerens sammenslåinger. Kjeder følges, ringer stoppes. */
  function kanonisk(ror, kode) {
    const alias = ror && ror.alias;
    if (!alias) return kode;
    let k = kode;
    const sett = new Set([k]);
    while (Object.prototype.hasOwnProperty.call(alias, k) && !sett.has(alias[k])) { k = alias[k]; sett.add(k); }
    return k;
  }

  /**
   * «Spilvann 160» → «SPILVANN160»; ordene sortert, så «160 spillvann» og
   * «spillvann 160» er like. Materialet og «mm» telles ikke: «sp 160» og
   * «SP 160PE» er samme rør skrevet av to maskiner.
   */
  function _skrevet(kode) {
    const ord = String(kode || '').toUpperCase().replace(/[_\-.,/]/g, ' ')
      .replace(/(\d)([A-ZÆØÅ])/g, '$1 $2').replace(/([A-ZÆØÅ])(\d)/g, '$1 $2')
      .split(/\s+/).filter(w => w && w !== 'MM' && !_MATERIALER.includes(w));
    return { samlet: ord.join(''), sortert: ord.slice().sort().join(' ') };
  }

  /** Antall tegn som må byttes, settes inn eller tas bort (Levenshtein). */
  function _avstandTekst(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    let forrige = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const na = [i];
      for (let j = 1; j <= n; j++) {
        na[j] = Math.min(forrige[j] + 1, na[j - 1] + 1, forrige[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      forrige = na;
    }
    return forrige[n];
  }

  /**
   * Kan to koder være samme rør? Systemet og dimensjonen må ikke si imot
   * hverandre, og de må ha minst én av dem felles. «vann 110» og «vann 160»
   * er skrevet nesten likt, men er to rør.
   */
  function _forenlig(ta, tb) {
    if (ta.system && tb.system && ta.system !== tb.system) return false;
    if (ta.dim && tb.dim && ta.dim !== tb.dim) return false;
    return !!((ta.system && ta.system === tb.system) || (ta.dim && ta.dim === tb.dim));
  }

  /**
   * Forslag om koder som trolig er samme rør, med grunnen.
   *
   * Tre grunner, og systemet og dimensjonen må passe for alle:
   *   · navnene er nesten like – samme ord i annen rekkefølge, eller høyst to
   *     tegn forskjell («vanl 110», «vannl 110», «vann 110»)
   *   · endene møtes – en ende av det ene røret ligger innen 5 m av en ende
   *     av det andre, så det ene fortsetter der det andre slutter
   *   · de ligger oppå hverandre – minst to punkt av det ene ligger innen 1 m
   *     av det andre: samme rør målt to ganger
   *
   * Til (`til`) er koden med flest punkt; den andre tegnes som den. Et par
   * brukeren har sagt nei til (`ror.ikkeSamme`), foreslås ikke igjen.
   */
  function forslagSammen(ror, tilXY, maks) {
    const nei = new Set((ror && ror.ikkeSamme) || []);
    const bygg = byggLinjer(ror, { maksAvstand: maks || StandardRormal.maksAvstand }, tilXY);
    const perKode = new Map();
    const hent = k => {
      if (!perKode.has(k)) perKode.set(k, { linjer: [], ender: [], punkter: [] });
      return perKode.get(k);
    };
    for (const l of bygg.linjer) {
      const h = hent(l.kode);
      h.linjer.push(l);
      h.ender.push(l.xy[0], l.xy[l.xy.length - 1]);
      h.punkter.push(...l.xy);
    }
    for (const p of bygg.enslige) {
      const q = tilXY(p), h = hent(kanonisk(ror, p.kode));
      h.ender.push(q); h.punkter.push(q);
    }
    const tolk = k => (ror.koder && ror.koder[k]) || tolkKode(k);
    const koder = [...perKode.keys()].sort();
    const ut = [];
    for (let i = 0; i < koder.length; i++) {
      for (let j = i + 1; j < koder.length; j++) {
        const a = koder[i], b = koder[j];
        if (nei.has(_par(a, b))) continue;
        const ta = tolk(a), tb = tolk(b);
        if (ta.form !== 'linje' || tb.form !== 'linje' || !_forenlig(ta, tb)) continue;
        const grunner = [];
        const sa = _skrevet(a), sb = _skrevet(b);
        let navn = false;
        if (sa.samlet === sb.samlet) { grunner.push('samme navn, skrevet litt ulikt'); navn = true; }
        else if (sa.sortert === sb.sortert) { grunner.push('samme ord i annen rekkefølge'); navn = true; }
        /* Seks tegn eller mer: «sk 160» og «sp 160» er én bokstav fra hverandre,
           men to forkortelser – ikke en skrivefeil. */
        else if (Math.min(sa.samlet.length, sb.samlet.length) >= 6 && _avstandTekst(sa.samlet, sb.samlet) <= 2) {
          grunner.push('navnene er nesten like'); navn = true;
        }
        const A = perKode.get(a), B = perKode.get(b);
        let ende = Infinity;
        for (const p of A.ender) for (const q of B.ender) ende = Math.min(ende, Math.hypot(p.x - q.x, p.y - q.y));
        if (ende <= 5) grunner.push(`endene møtes ${String(Math.round(ende * 10) / 10).replace('.', ',')} m fra hverandre`);
        const oppaa = (P, Q) => {
          let n = 0;
          for (const p of P.punkter) {
            for (const l of Q.linjer) {
              let naer = false;
              for (let k = 1; k < l.xy.length && !naer; k++) naer = avstandTilStrekk(p, l.xy[k - 1], l.xy[k]) <= 1;
              if (naer) { n++; break; }
            }
          }
          return n;
        };
        /* En stikkledning begynner PÅ hovedledningen, så de første punktene
           ligger alltid tett inntil den. Oppå hverandre er derfor en stor del
           av røret – minst tre punkt og to femdeler – ikke bare enden. */
        const dekker = (P, Q) => { const n = oppaa(P, Q); return n >= 3 && n >= 0.4 * P.punkter.length; };
        if (dekker(A, B) || dekker(B, A)) grunner.push('de ligger oppå hverandre – trolig samme rør målt to ganger');
        if (!grunner.length) continue;
        const na = A.punkter.length, nb = B.punkter.length;
        const [fra, til] = na > nb || (na === nb && a < b) ? [b, a] : [a, b];
        ut.push({ fra, til, grunner, navn, ende, antall: { [a]: na, [b]: nb } });
      }
    }
    // navnelikhet først – den er sikrest – så de nærmeste endene
    return ut.sort((x, y) => (y.navn - x.navn) || (x.ende - y.ende));
  }

  /**
   * Slår `fra` sammen med `til`: punktene med `fra` tegnes heretter som `til`.
   *
   * Det er GRUPPENE som slås sammen, ikke bare de to kodene. Svarer man ja på
   * både «vannl 110 → vann 110» og «vannl 110 → vanl 110», skal alle tre bli
   * ett rør – med bare koden flyttet ville det andre svaret tatt «vannl 110»
   * ut av den første gruppa igjen.
   */
  function slaaSammenKoder(ror, fra, til) {
    if (!fra || !til) return false;
    const a = kanonisk(ror, fra), b = kanonisk(ror, til);
    if (a === b) return false;
    ror.alias = Object.assign({}, ror.alias || {}, { [a]: b });
    return true;
  }

  /** Skiller en kode fra det den var slått sammen med. */
  function skillKode(ror, kode) {
    if (!ror.alias || !Object.prototype.hasOwnProperty.call(ror.alias, kode)) return false;
    const ny = Object.assign({}, ror.alias);
    delete ny[kode];
    ror.alias = ny;
    return true;
  }

  /** «Nei, de er ikke samme rør» – huskes, så forslaget ikke kommer igjen. */
  function ikkeSamme(ror, a, b) {
    const p = _par(a, b);
    const liste = (ror.ikkeSamme || []).filter(x => x !== p);
    liste.push(p);
    ror.ikkeSamme = liste;
  }

  /* ---------------- koordinater ---------------- */

  /**
   * Punktet fra fila som x/y i den sonen programmet regner i.
   *
   * Er sonene like, røres ikke tallene – det er det vanlige, og da finnes det
   * ingen omregning å tape noe på. Er de ulike, går veien om grader; avviket er
   * under 0,01 mm.
   */
  function lagTilXY(fraSone, tilSone) {
    if (fraSone === tilSone) return p => ({ x: p.o, y: p.n });
    const G = _geo();
    return p => {
      const ll = G.fraUtm(p.o, p.n, fraSone);
      const u = G.tilUtm(ll.lat, ll.lon, tilSone);
      return { x: u.x, y: u.y };
    };
  }

  /** [lat, lon] – rekkefølgen Leaflet vil ha. */
  function tilLatLon(p, sone) {
    const ll = _geo().fraUtm(p.o, p.n, sone);
    return [ll.lat, ll.lon];
  }

  /** Ligger punktet der UTM-tall i Norge ligger? Romslig: fra Lindesnes til Svalbard, sone 32–35. */
  function erUtm(p) {
    return p.n > 6.3e6 && p.n < 8.0e6 && p.o > -2e5 && p.o < 1.3e6;
  }

  /**
   * Ser tallene ut som UTM i Norge?
   *
   * En fil i NTM har nordverdier rundt 1,2 millioner. Lest som UTM havner den i
   * havet utenfor Afrika, og ingenting i kartet ville forklart hvorfor rørene
   * er borte. Det skal stoppes ved døra med en forklaring.
   *
   * Men ett og ett punkt med feil tall – en måling uten fix som ble skrevet som
   * 0 0 0 – stoppet hele fila, hundrevis av gode punkt for ett dårlig. Det
   * hoppes nå over og telles, som de andre feilene i fila. Er det halvparten
   * eller mer, er det fila som er i et annet system.
   *
   * @returns {{punkter: Array, utenfor: number, melding: ?string}}
   */
  function sjekkKoordinater(punkter) {
    const alle = punkter || [];
    const gode = alle.filter(erUtm);
    const utenfor = alle.length - gode.length;
    if (!utenfor) return { punkter: alle, utenfor, melding: null };
    if (gode.length > utenfor) return { punkter: gode, utenfor, melding: null };
    const forste = alle.find(p => !erUtm(p));
    const nord = Math.round(forste.n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return {
      punkter: gode, utenfor,
      melding: `${utenfor} av ${alle.length} punkt har koordinater som ikke ser ut som UTM i Norge `
        + `(nord ${nord}). Er fila i NTM eller et lokalt system? Det støttes ikke ennå – `
        + 'eksporter i EUREF89 UTM fra maskinstyringen.'
    };
  }

  const _EPSG_SONE = { 25832: 32, 25833: 33, 25835: 35, 5972: 32, 5973: 33, 5975: 35,
    32632: 32, 32633: 33, 32635: 35 };

  /**
   * Hvilken UTM-sone fila er i.
   *
   * Fila fra Xsite sier det ikke. Tallene alene kan ikke avgjøre det heller: en
   * østverdi på 411 000 er gyldig i alle sonene, bare et annet sted. Rekkefølgen
   * er derfor (1) det fila selv oppgir, (2) sonen som legger punktene nærmest
   * de andre anleggene i prosjektet, (3) 32 – vanligst sør i landet. Dialogen
   * viser svaret og grunnen, og kartet viser hvor rørene havnet.
   */
  function gjettSone(punkter, epsg, naboer) {
    if (epsg && _EPSG_SONE[epsg]) return { sone: _EPSG_SONE[epsg], grunn: 'fila' };
    if (naboer && naboer.length && punkter && punkter.length) {
      const G = _geo();
      let sn = 0, so = 0;
      for (const p of punkter) { sn += p.n; so += p.o; }
      const n = sn / punkter.length, o = so / punkter.length;
      let best = null;
      for (const sone of [32, 33, 35]) {
        const ll = G.fraUtm(o, n, sone);
        for (const q of naboer) {
          const dy = (ll.lat - q.lat) * 111.2;
          const dx = (ll.lon - q.lon) * 111.2 * Math.cos(ll.lat * Math.PI / 180);
          const d = Math.hypot(dx, dy);
          if (!best || d < best.d) best = { sone, d };
        }
      }
      if (best && best.d < 100) return { sone: best.sone, grunn: 'prosjektet' };
    }
    return { sone: 32, grunn: 'standard' };
  }

  /* ---------------- ny import ---------------- */

  /**
   * Slår en ny fil sammen med det anlegget har.
   *
   * Xsite eksporterer alt som er målt på prosjektet hver gang, så den neste fila
   * inneholder den forrige. Punktene kjennes igjen på id-en: nye legges til,
   * kjente får de nye tallene, og INGENTING slettes stille. Er et punkt slettet
   * i Xsite, slår man det av her – et punkt som bare forsvant, er det verste
   * utfallet.
   */
  function slaSammen(gamle, nye) {
    const ut = new Map((gamle || []).map(p => [p.id, p]));
    let antallNye = 0, kjente = 0, endret = 0;
    for (const p of nye || []) {
      const g = ut.get(p.id);
      if (!g) { ut.set(p.id, Object.assign({}, p)); antallNye++; continue; }
      kjente++;
      // et punkt brukeren har flyttet, sammenlignes med der det ble målt – `brukRetting` flytter det igjen
      const m = innmalt(g);
      if (m.n !== p.n || m.o !== p.o || m.z !== p.z || m.kode !== p.kode) {
        const ny = Object.assign({}, g, p);
        delete ny.innmaalt;
        delete ny.maaltKode;
        delete ny.maaltZ;
        ut.set(p.id, ny);
        endret++;
      }
    }
    return { punkter: [...ut.values()], nye: antallNye, kjente, endret };
  }

  /**
   * Flere innmålte røranlegg slått sammen til ett – «Slå sammen røranleggene».
   * Funksjonen er ren: anleggene i `liste` endres ikke.
   *
   * Det første anlegget går foran: kodene, sammenslåingene og flyttingene
   * dets står når to anlegg sier noe ulikt om det samme.
   *
   * SAMME PUNKT I TO ANLEGG ER ETT PUNKT. Et anlegg fra filer og et fra
   * Makin har gjerne mange av de samme punktene – samme navn, kode og sted
   * (innen en centimeter) er da ett punkt, ikke to oppå hverandre. Samme navn
   * med en annen kode eller et annet sted er et annet punkt, og får navnet
   * med « (2)» bak. Rettingene, linjene fra fila og grøftene følger med det
   * nye navnet. Punktene brukeren har lagt til, får nye «+n», så de ikke
   * kolliderer.
   *
   * Står et anlegg i en annen sone, regnes punktene om til `sone`.
   *
   * @param {Array<object>} liste  `a.ror` for hvert anlegg
   * @param {number} sone          sonen det sammenslåtte anlegget står i
   * @returns {{ror: object, punkter: number, felles: number, omdopt: number}}
   */
  function slaSammenAnlegg(liste, sone) {
    const ut = nyRor();
    ut.sone = sone;
    ut.alias = {};
    ut.ikkeSamme = [];
    ut.groft = { strekninger: [], sammen: [] };
    const ret = ut.retting;
    const har = new Map();
    const parSett = { brudd: new Set(), koble: new Set() };
    const sammenSett = new Set();
    let felles = 0, omdopt = 0, nyeTeller = 0;
    const likt = (a, b) => a.kode === b.kode && Math.abs(a.o - b.o) < 0.01 && Math.abs(a.n - b.n) < 0.01
      && Math.abs((a.z || 0) - (b.z || 0)) < 0.01;
    for (const r of liste || []) {
      if (!r) continue;
      const rs = r.sone || sone;
      const t = lagTilXY(rs, sone);
      const sted = (o, n) => {
        if (rs === sone) return { o, n };
        const q = t({ o, n });
        return { o: +q.x.toFixed(3), n: +q.y.toFixed(3) };
      };
      const navn = new Map();
      const rr = r.retting || {};
      for (const p0 of r.punkter || []) {
        if (p0.lagtTil) continue;
        const m = innmalt(p0);
        const p = Object.assign({}, m, sted(m.o, m.n));
        delete p.innmaalt;
        const g = har.get(p.id);
        if (g && likt(g, p)) { navn.set(p0.id, g.id); felles++; continue; }
        if (g) {
          let n = 2;
          while (har.has(p0.id + ' (' + n + ')')) n++;
          p.id = p0.id + ' (' + n + ')';
          omdopt++;
        }
        har.set(p.id, p);
        navn.set(p0.id, p.id);
      }
      for (const q of rr.nye || []) navn.set(q.id, '+' + (++nyeTeller));
      const ny = id => (navn.has(id) ? navn.get(id) : id);
      for (const id of rr.av || []) if (!ret.av.includes(ny(id))) ret.av.push(ny(id));
      for (const felt of ['brudd', 'koble']) {
        for (const par of rr[felt] || []) {
          if (!Array.isArray(par) || par.length !== 2) continue;
          const [a, b] = par.map(ny);
          if (a === b || parSett[felt].has(_par(a, b))) continue;
          parSett[felt].add(_par(a, b));
          ret[felt].push([a, b]);
        }
      }
      for (const [id, f] of Object.entries(rr.flytt || {})) {
        const k = ny(id);
        if (f && !Object.prototype.hasOwnProperty.call(ret.flytt, k)) ret.flytt[k] = sted(f.o, f.n);
      }
      for (const [id, kode] of Object.entries(rr.navn || {})) {
        const k = ny(id);
        if (kode && !Object.prototype.hasOwnProperty.call(ret.navn, k)) ret.navn[k] = kode;
      }
      for (const [id, z] of Object.entries(rr.hoyde || {})) {
        const k = ny(id);
        if (Number.isFinite(z) && !Object.prototype.hasOwnProperty.call(ret.hoyde, k)) ret.hoyde[k] = z;
      }
      for (const q of rr.nye || []) {
        const nq = Object.assign({}, q, { id: ny(q.id) }, sted(q.o, q.n));
        if (Array.isArray(q.paaStrekk)) nq.paaStrekk = q.paaStrekk.map(ny);
        ret.nye.push(nq);
      }
      ut.filLinjer = flettLinjer(ut.filLinjer,
        (r.filLinjer || []).map(l => Object.assign({}, l, { punkter: (l.punkter || []).map(ny) })));
      ut.koder = Object.assign({}, r.koder || {}, ut.koder);
      ut.alias = Object.assign({}, r.alias || {}, ut.alias);
      for (const x of r.ikkeSamme || []) if (!ut.ikkeSamme.includes(x)) ut.ikkeSamme.push(x);
      for (const k of r.kilder || []) {
        const kilde = Object.assign({}, k);
        if (rs !== sone) kilde.regnetOm = { fra: k.regnetOm ? k.regnetOm.fra : rs, til: sone };
        ut.kilder.push(kilde);
      }
      const g = r.groft || {};
      for (const s of g.strekninger || []) ut.groft.strekninger.push(Object.assign({}, s, { fra: ny(s.fra), til: ny(s.til) }));
      for (const par of g.sammen || []) {
        const [a, b] = par.map(ny);
        if (a === b || sammenSett.has(_par(a, b))) continue;
        sammenSett.add(_par(a, b));
        ut.groft.sammen.push([a, b]);
      }
    }
    ut.punkter = [...har.values()];
    brukRetting(ut);
    return { ror: ut, punkter: har.size, felles, omdopt };
  }

  /**
   * Bytter hele punktsettet mot et nytt (henting fra Makin): i motsetning til
   * `slaSammen` forsvinner punkt som ikke er med i det nye. Funksjonen er ren –
   * `ror` endres ikke. Den regner ut hva som er nytt, borte og endret (samme id,
   * men annen n/o/z/kode), og hvor mange rettinger som peker på punkt som ikke
   * finnes i det nye settet: hver id i `retting.av`, og hvert par i
   * `retting.brudd` og `retting.koble` der en av id-ene mangler. `rensRetting`
   * fjerner nettopp dem.
   */
  function byttPunkter(ror, nye) {
    // punktene brukeren har lagt til, er ikke Makins – de verken telles eller forsvinner
    const gamle = new Map(((ror && ror.punkter) || []).filter(p => !p.lagtTil).map(p => [p.id, p]));
    const r = (ror && ror.retting) || {};
    const finnes = new Set((nye || []).map(p => p.id).concat((r.nye || []).map(p => p.id)));
    let antallNye = 0, endret = 0;
    for (const p of nye || []) {
      const g = gamle.get(p.id);
      const m = g && innmalt(g);
      if (!g) antallNye++;
      else if (m.n !== p.n || m.o !== p.o || m.z !== p.z || m.kode !== p.kode) endret++;
    }
    let borte = 0;
    for (const id of gamle.keys()) if (!finnes.has(id)) borte++;
    const rettingerBorte = (r.av || []).filter(id => !finnes.has(id)).length
      + (r.brudd || []).filter(par => !par.every(id => finnes.has(id))).length
      + (r.koble || []).filter(par => !par.every(id => finnes.has(id))).length
      + Object.keys(r.navn || {}).filter(id => !finnes.has(id)).length
      + Object.keys(r.hoyde || {}).filter(id => !finnes.has(id)).length;
    return { punkter: (nye || []).map(p => Object.assign({}, p)), nye: antallNye, borte, endret, rettingerBorte };
  }

  /**
   * Fjerner rettingene som peker på id-er utenfor `ider` (id-ene i det nye
   * punktsettet) – nettopp de `byttPunkter` talte. `alias`, `ikkeSamme`, `koder`
   * og `groft` røres ikke.
   */
  function rensRetting(ror, ider) {
    const r = ror && ror.retting;
    if (!r) return;
    // et punkt brukeren har lagt til, finnes like fullt
    ider = new Set([...ider].concat((r.nye || []).map(p => p.id)));
    if (r.av) r.av = r.av.filter(id => ider.has(id));
    if (r.brudd) r.brudd = r.brudd.filter(par => par.every(id => ider.has(id)));
    if (r.koble) r.koble = r.koble.filter(par => par.every(id => ider.has(id)));
    if (r.flytt) for (const id of Object.keys(r.flytt)) if (!ider.has(id)) delete r.flytt[id];
    if (r.navn) for (const id of Object.keys(r.navn)) if (!ider.has(id)) delete r.navn[id];
    if (r.hoyde) for (const id of Object.keys(r.hoyde)) if (!ider.has(id)) delete r.hoyde[id];
  }

  /*
   * FLYTTEDE OG NYE PUNKT. Brukeren kan dra et målt punkt dit røret faktisk
   * ligger, og sette inn punkt der det mangler. Det er rettinger som de andre:
   * de står i `retting.flytt` (id → ny o/n) og `retting.nye` (hele punktet),
   * så de overlever en ny import og en henting fra Makin, og kan tas bort.
   *
   * Punktene i `ror.punkter` er slik rettingene sier – alt annet i programmet
   * leser dem derfra. Et flyttet punkt har der det ble målt i `innmaalt`, et
   * nytt har `lagtTil`. Å flytte et punkt rører aldri høyden: bare o og n
   * flyttes. En ny høyde er en egen retting (`retting.hoyde`, se `settHoyde`),
   * som brukeren bare gjør med en knapp – den målte står i `maaltZ`.
   */

  /** Punktet slik det ble målt – med o, n og høyden fra før det ble rettet, og navnet det ble målt med. */
  function innmalt(p) {
    if (!p || (!p.innmaalt && p.maaltKode === undefined && p.maaltZ === undefined)) return p;
    const ut = Object.assign({}, p, p.innmaalt || {});
    if (p.maaltKode !== undefined) { ut.kode = p.maaltKode; delete ut.maaltKode; }
    if (p.maaltZ !== undefined) { ut.z = p.maaltZ; delete ut.maaltZ; }
    return ut;
  }

  /** Navnet (koden) punktet ble målt med – også når brukeren har gitt det et nytt. */
  function _maaltKode(p) {
    return p.maaltKode !== undefined ? p.maaltKode : p.kode;
  }

  /**
   * Gjør `ror.punkter` lik rettingene: flytter de flyttede (og tilbake de som
   * ikke er det lenger), legger til de nye og tar bort de som er tatt bort.
   * Kan kalles så ofte man vil – andre gang endrer den ingenting.
   */
  function brukRetting(ror) {
    if (!ror || !Array.isArray(ror.punkter)) return;
    const r = ror.retting || {};
    const flytt = r.flytt || {};
    const nye = new Map((r.nye || []).map(q => [q.id, q]));
    ror.punkter = ror.punkter.filter(p => !p.lagtTil || nye.has(p.id));
    const har = new Map(ror.punkter.map(p => [p.id, p]));
    for (const p of ror.punkter) {
      if (p.lagtTil) continue;
      const f = Object.prototype.hasOwnProperty.call(flytt, p.id) ? flytt[p.id] : null;
      if (f) {
        if (!p.innmaalt) p.innmaalt = { o: p.o, n: p.n };
        p.o = f.o; p.n = f.n;
      } else if (p.innmaalt) {
        p.o = p.innmaalt.o; p.n = p.innmaalt.n;
        delete p.innmaalt;
      }
    }
    for (const q of nye.values()) {
      const p = { id: q.id, nr: q.nr, kode: q.kode, o: q.o, n: q.n, z: q.z, lagtTil: true };
      if (har.has(q.id)) { Object.assign(har.get(q.id), p); delete har.get(q.id).maaltKode; }
      else ror.punkter.push(p);
    }
    /* NYTT NAVN: `retting.navn` er id → koden punktet skal ha. Det målte
       navnet står i `maaltKode`, så det kan settes tilbake – og så
       `innmalt` og en ny henting sammenligner med det som ble målt. */
    const navn = r.navn || {};
    for (const p of ror.punkter) {
      const maalt = _maaltKode(p);
      const ny = Object.prototype.hasOwnProperty.call(navn, p.id) ? navn[p.id] : null;
      if (ny && ny !== maalt) { p.maaltKode = maalt; p.kode = ny; }
      else if (p.maaltKode !== undefined) { p.kode = p.maaltKode; delete p.maaltKode; }
    }
    /* NY HØYDE: `retting.hoyde` er id → høyden et målt punkt skal ha. Den
       målte står i `maaltZ`. Et punkt brukeren har lagt til, har høyden sin
       i `retting.nye` og står ikke her. */
    const hoyde = r.hoyde || {};
    for (const p of ror.punkter) {
      if (p.lagtTil) { delete p.maaltZ; continue; }
      const maalt = p.maaltZ !== undefined ? p.maaltZ : p.z;
      const z = Object.prototype.hasOwnProperty.call(hoyde, p.id) ? hoyde[p.id] : null;
      if (Number.isFinite(z) && Math.abs(z - maalt) >= 0.0005) { p.maaltZ = maalt; p.z = z; }
      else if (p.maaltZ !== undefined) { p.z = p.maaltZ; delete p.maaltZ; }
    }
  }

  /**
   * Gir punktet `id` høyden `z` (moh, topp rør) – som en retting. Til et rør
   * som ligger lavere eller høyere enn det ble målt, eller en høyde som ble
   * målt feil. Et målt punkt får `retting.hoyde`, og målingen står (`maaltZ`,
   * `innmalt`); tilbake til det målte (innen en halv millimeter) er ingen
   * retting. Et punkt brukeren har lagt til, får høyden rett i `retting.nye`.
   * Høyden rundes til millimeter. Kall `brukRetting` etterpå.
   *
   * @returns {boolean} om punktet fantes og høyden var et tall
   */
  function settHoyde(ror, id, z) {
    const p = ror && (ror.punkter || []).find(q => q.id === id);
    if (!p || !Number.isFinite(z)) return false;
    const r = ror.retting || (ror.retting = nyRetting());
    z = +z.toFixed(3);
    if (p.lagtTil) {
      const q = (r.nye || []).find(x => x.id === id);
      if (q) q.z = z;
      return !!q;
    }
    if (!r.hoyde || typeof r.hoyde !== 'object') r.hoyde = {};
    if (Math.abs(z - innmalt(p).z) < 0.0005) delete r.hoyde[id];
    else r.hoyde[id] = z;
    return true;
  }

  /**
   * Hever (dz > 0) eller senker (dz < 0) punktene `ider` med `dz` meter fra
   * høyden de har nå – en hel bit av et rør på én gang. Hvert punkt får en
   * retting som med `settHoyde`. Kall `brukRetting` etterpå.
   *
   * @returns {number} hvor mange punkt som fikk ny høyde
   */
  function hevSenk(ror, ider, dz) {
    if (!ror || !Number.isFinite(dz) || Math.abs(dz) < 0.0005) return 0;
    const punktAv = new Map((ror.punkter || []).map(p => [p.id, p]));
    let n = 0;
    for (const id of new Set(ider || [])) {
      const p = punktAv.get(id);
      if (p && settHoyde(ror, id, p.z + dz)) n++;
    }
    return n;
  }

  /**
   * Legger inn et punkt som ikke er målt – en kum, en pumpestasjon … – der
   * brukeren klikket (o, n i fila sin sone) med høyden brukeren har skrevet.
   * Det er en retting som punktene «Endre rør» setter inn (`retting.nye`, se
   * `brukRetting`), uten strekk: det står for seg selv og er merket `lagtTil`.
   *
   * En ny kode får rad i kodetabellen som punkt med `type`; en kode som finnes,
   * beholder sin. En ledningskode kan ikke brukes – punktet ville blitt en del
   * av røret.
   *
   * @returns {{id:string}|{feil:string}}
   */
  function leggInnPunkt(ror, { kode, type, o, n, z }) {
    if (!ror || !Array.isArray(ror.punkter)) return { feil: 'Ingen røranlegg' };
    const k = String(kode == null ? '' : kode).trim();
    if (!k) return { feil: 'Punktet må ha en kode' };
    if (![o, n, z].every(Number.isFinite)) return { feil: 'Punktet må ha en høyde' };
    ror.koder = ror.koder || {};
    const finnes = ror.koder[kanonisk(ror, k)] || ror.koder[k];
    if (finnes && finnes.form === 'linje') return { feil: `«${k}» er en ledning i kodetabellen – velg en punktkode` };
    if (!finnes) {
      ror.koder = koderFra([{ kode: k }], ror.koder);
      const ny = ror.koder[k];
      ny.form = 'punkt';
      ny.farge = 'punkt';
      ny.punkttype = PUNKTTYPER[type] ? type : punkttype(k);
    }
    const r = ror.retting || (ror.retting = nyRetting());
    if (!r.nye) r.nye = [];
    const id = nyPunktId(ror);
    const nr = ror.punkter.reduce((m, p) => Math.max(m, Number.isFinite(p.nr) ? p.nr : 0), 0) + 1;
    r.nye.push({ id, nr, kode: k, o: +o.toFixed(3), n: +n.toFixed(3), z: +z.toFixed(3) });
    brukRetting(ror);
    return { id };
  }

  /**
   * Gir punktene `ider` et nytt navn (en annen kode) – som en retting, se
   * `brukRetting`. Brukes på en bit av en ledning som er klippet ut med
   * «Bryt»: velges en kode som finnes, blir biten en del av den ledningen;
   * et nytt navn blir en egen ledning. `kode` lik det målte, tom eller null
   * gir punktene navnet de ble målt med igjen.
   *
   * Et NYTT navn får en rad i kodetabellen: det den gamle koden var satt opp
   * som (rør, dimensjon, farge), rettet med det navnet selv sier – «vann 110 B»
   * er et vannrør på 110 som det gamle, «spill 160» blir spillvann på 160.
   * Det nye og det gamle huskes som «ikke samme rør», ellers ville forslaget
   * om å slå dem sammen igjen komme med en gang.
   *
   * @returns {number} hvor mange punkt som fikk et annet navn
   */
  function giNavn(ror, ider, kode) {
    if (!ror || !Array.isArray(ror.punkter)) return 0;
    const r = ror.retting || (ror.retting = nyRetting());
    const navn = Object.assign({}, r.navn || {});
    const ny = kode == null ? '' : String(kode).trim();
    const punktAv = new Map(ror.punkter.map(p => [p.id, p]));
    let endret = 0, fra = null;
    for (const id of ider || []) {
      const p = punktAv.get(id);
      if (!p) continue;
      if (fra === null) fra = p.kode;
      const maalt = _maaltKode(p);
      if (!ny || ny === maalt) {
        if (Object.prototype.hasOwnProperty.call(navn, id)) { delete navn[id]; endret++; }
      } else if (navn[id] !== ny) { navn[id] = ny; endret++; }
    }
    r.navn = navn;
    if (ny && endret && !(ror.koder && ror.koder[ny])) {
      _nyKode(ror, ny, fra);
      if (fra !== null && kanonisk(ror, fra) !== ny) ikkeSamme(ror, kanonisk(ror, fra), ny);
    }
    brukRetting(ror);
    return endret;
  }

  /**
   * En rad i kodetabellen for et NYTT navn `ny`, laget av raden til koden
   * `fra` (rør, dimensjon, farge) og rettet med det navnet selv sier – se
   * `giNavn`. Uten `fra`, eller når den ikke står i tabellen, er det navnet
   * alene som sier hva det er.
   */
  function _nyKode(ror, ny, fra) {
    ror.koder = ror.koder || {};
    const gammel = fra != null ? ror.koder[kanonisk(ror, fra)] || ror.koder[fra] : null;
    if (!gammel) { ror.koder = koderFra([{ kode: ny }], ror.koder); return ror.koder[ny]; }
    const t = tolkKode(ny);
    const k = Object.assign({}, gammel, { variant: t.variant, vis: true });
    if (t.system && t.system !== gammel.system) { k.system = t.system; k.farge = t.system; }
    if (t.dim) k.dim = t.dim;
    if (t.materiale) k.materiale = t.materiale;
    if (t.form === 'linje') k.form = 'linje';
    // sier det nye navnet hva punktet er («kum»), er det typen i eksporten
    if (punkttype(ny)) k.punkttype = punkttype(ny);
    ror.koder[ny] = k;
    return k;
  }

  /**
   * «STIKKLEDNING»: et nytt rør som går ut fra et rør som finnes – med sitt
   * eget navn og sin egen dimensjon. Et stikk på 32 fra en vannledning på 110,
   * eller en ny ledning av en annen type som tar av fra en kum.
   *
   * `stikk` er det brukeren holder på med, og fylles inn her:
   *   { kode, dim?, fra: {id} | {paaStrekk:[a,b], o, n} }
   * `fra` er der stikket går ut: et punkt som finnes, eller et sted på en
   * strek. Ved det første punktet settes det da inn et punkt på hovedrøret
   * (som «Endre rør» gjør), med hovedrørets navn, så hovedrøret står helt.
   * `stikk.kobling` blir id-en der det går ut, `stikk.punkter` stikkets egne.
   *
   * HØYDEN er den hovedrøret har der stikket går ut – på alle punktene.
   * Ingenting regnes ut av terrenget: brukeren retter høydene etterpå med
   * «Endre punkt» eller «Hev/senk hele biten». Se [[knapper-ikke-automatikk]].
   *
   * Alt er vanlige rettinger: punktene står i `retting.nye`, og hvert punkt
   * kobles til det forrige (`retting.koble`) – også over maks avstand. Det
   * første kobles til hovedrøret med stikket først, så det er stikket som
   * forlenges dit og hovedrøret som står (se «ULIKE KODER» i `byggLinjer`).
   *
   * Et nytt navn får en rad i kodetabellen som ledning, laget av hovedrørets
   * rad og det navnet sier («vann 32» → vann, 32 mm); `dim` (mm) vinner over
   * navnet. Et navn som finnes, beholder sin rad. Stikket og hovedrøret
   * huskes som «ikke samme rør», så forslaget om å slå dem sammen ikke kommer.
   *
   * Kall én gang per punkt. Ingenting endres før alt er sjekket.
   * @returns {{id:string}|{feil:string}}
   */
  function leggTilStikk(ror, stikk, o, n) {
    if (!ror || !Array.isArray(ror.punkter) || !stikk) return { feil: 'Ingen røranlegg' };
    if (![o, n].every(Number.isFinite)) return { feil: 'Punktet må ha et sted' };
    const r = ror.retting || (ror.retting = nyRetting());
    if (!r.nye) r.nye = [];
    if (!r.koble) r.koble = [];
    const nr = () => ror.punkter.concat(r.nye).reduce((m, p) => Math.max(m, Number.isFinite(p.nr) ? p.nr : 0), 0) + 1;
    if (!stikk.kobling) {
      const kode = String(stikk.kode == null ? '' : stikk.kode).trim();
      if (!kode) return { feil: 'Stikket må ha et navn – for eksempel «vann 32»' };
      ror.koder = ror.koder || {};
      const finnes = ror.koder[kanonisk(ror, kode)] || ror.koder[kode];
      if (finnes && finnes.form !== 'linje') return { feil: `«${kode}» er et punkt i kodetabellen – velg et rørnavn` };
      const fra = stikk.fra || {};
      let hoved = null, z, inn = null;
      if (fra.id != null) {
        hoved = ror.punkter.find(p => p.id === fra.id);
        if (!hoved) return { feil: 'Punktet stikket skulle gå ut fra, finnes ikke' };
        z = hoved.z;
      } else {
        const [ia, ib] = fra.paaStrekk || [];
        const a = ror.punkter.find(p => p.id === ia), b = ror.punkter.find(p => p.id === ib);
        if (!a || !b || ![fra.o, fra.n].every(Number.isFinite)) return { feil: 'Stedet stikket skulle gå ut fra, finnes ikke' };
        const dx = b.o - a.o, dy = b.n - a.n, L2 = dx * dx + dy * dy;
        const s = L2 > 0 ? Math.max(0, Math.min(1, ((fra.o - a.o) * dx + (fra.n - a.n) * dy) / L2)) : 0.5;
        z = a.z + s * (b.z - a.z);
        hoved = a;
        inn = { id: nyPunktId(ror), nr: (a.nr + b.nr) / 2, kode: a.kode, o: +(a.o + s * dx).toFixed(3), n: +(a.n + s * dy).toFixed(3),
          z: +z.toFixed(3), paaStrekk: [a.id, b.id], bundet: true };
      }
      if (!Number.isFinite(z)) return { feil: 'Røret har ingen høyde der stikket går ut' };
      // alt er sjekket – nå endres anlegget
      const hovedkode = kanonisk(ror, hoved.kode);
      if (!finnes) {
        const k = _nyKode(ror, kode, hoved.kode);
        k.form = 'linje';
        if (k.farge === 'punkt') k.farge = k.system || 'annet';
      }
      const dim = dimensjon(stikk.dim);
      if (!finnes && dim) ror.koder[kode].dim = dim;
      if (kanonisk(ror, kode) !== hovedkode) ikkeSamme(ror, hovedkode, kanonisk(ror, kode));
      if (inn) r.nye.push(inn);
      stikk.kode = kode;
      stikk.kobling = inn ? inn.id : hoved.id;
      stikk.z = +z.toFixed(3);
      stikk.punkter = [];
    }
    const id = nyPunktId(ror);
    r.nye.push({ id, nr: nr(), kode: stikk.kode, o: +o.toFixed(3), n: +n.toFixed(3), z: stikk.z, bundet: true });
    const forrige = stikk.punkter.length ? stikk.punkter[stikk.punkter.length - 1] : null;
    // stikket først: det er stikket som forlenges til hovedrøret, ikke omvendt
    r.koble.push(forrige ? [forrige, id] : [id, stikk.kobling]);
    stikk.punkter.push(id);
    brukRetting(ror);
    return { id };
  }

  /**
   * Avslutter et stikk i et punkt som finnes – en kum, eller et punkt på et
   * annet rør: det siste punktet kobles dit. Gir false når stikket ikke har
   * noe punkt ennå, eller punktet ikke finnes.
   */
  function avsluttStikk(ror, stikk, tilId) {
    if (!ror || !stikk || !stikk.punkter || !stikk.punkter.length) return false;
    if (!(ror.punkter || []).some(p => p.id === tilId)) return false;
    const siste = stikk.punkter[stikk.punkter.length - 1];
    if (siste === tilId) return false;
    const r = ror.retting || (ror.retting = nyRetting());
    if (!r.koble) r.koble = [];
    r.koble.push([siste, tilId]);
    brukRetting(ror);
    return true;
  }

  /**
   * «LEGG TIL PUNKT» på røret brukeren har valgt (`linje` fra byggLinjer,
   * eller et enslig punkt som `{punkter:[p]}`). Ligger (o, n) innen `tol` av
   * streken, settes punktet inn der, med høyden på streken. Ellers forlenges
   * røret fra den enden som er nærmest, og punktet får høyden til enden.
   *
   * Punktet merkes `bundet`: det henger bare i streken det ble satt inn på,
   * eller i enden det forlenget – det sys ikke fast i et annet rør med samme
   * navn som ligger nær. Ingen målte høyder endres. Kall det etter `merk()`.
   *
   * @returns {{id:string, innsatt:boolean, a?, b?, ende?, avstand?:number, z:number}|{feil:string}}
   */
  function leggTilPunkt(ror, linje, o, n, tol) {
    if (!ror || !Array.isArray(ror.punkter)) return { feil: 'Ingen røranlegg' };
    const pk = linje && Array.isArray(linje.punkter) ? linje.punkter : [];
    if (!pk.length) return { feil: 'Velg røret først' };
    if (![o, n].every(Number.isFinite)) return { feil: 'Punktet må ha et sted' };
    const r = ror.retting || (ror.retting = nyRetting());
    if (!r.nye) r.nye = [];
    if (!r.koble) r.koble = [];
    const q = { x: o, y: n }, xy = p => ({ x: p.o, y: p.n });
    let best = null;
    for (let k = 1; k < pk.length; k++) {
      const d = avstandTilStrekk(q, xy(pk[k - 1]), xy(pk[k]));
      if (d <= (tol || 0) && (!best || d < best.d)) best = { a: pk[k - 1], b: pk[k], d };
    }
    const id = nyPunktId(ror);
    if (best) {
      const { a, b } = best;
      const dx = b.o - a.o, dy = b.n - a.n, L2 = dx * dx + dy * dy;
      const s = L2 > 0 ? Math.max(0, Math.min(1, ((o - a.o) * dx + (n - a.n) * dy) / L2)) : 0.5;
      const z = +(a.z + s * (b.z - a.z)).toFixed(3);
      r.nye.push({ id, nr: (a.nr + b.nr) / 2, kode: a.kode, o: +(a.o + s * dx).toFixed(3), n: +(a.n + s * dy).toFixed(3),
        z, paaStrekk: [a.id, b.id], bundet: true });
      brukRetting(ror);
      return { id, innsatt: true, a, b, z };
    }
    const forst = pk[0], sist = pk[pk.length - 1];
    const df = Math.hypot(forst.o - o, forst.n - n), ds = Math.hypot(sist.o - o, sist.n - n);
    const erForst = pk.length > 1 && df < ds;
    const e = erForst ? forst : sist;
    r.nye.push({ id, nr: (Number.isFinite(e.nr) ? e.nr : 0) + (erForst ? -0.5 : 0.5), kode: e.kode,
      o: +o.toFixed(3), n: +n.toFixed(3), z: e.z, bundet: true });
    r.koble.push([e.id, id]);
    brukRetting(ror);
    return { id, innsatt: false, ende: e, avstand: erForst ? df : ds, z: e.z };
  }

  /**
   * Flytter et punkt til (o, n) i fila sin sone – som en retting. Et målt
   * punkt får `retting.flytt`, et punkt brukeren har lagt til, flyttes der
   * det står i `retting.nye`. Tilbake der det ble målt (innen en centimeter)
   * er ingen flytting. Høyden røres ikke. Kall `brukRetting` etterpå.
   */
  function flyttTil(ror, id, o, n) {
    const p = ror && (ror.punkter || []).find(q => q.id === id);
    if (!p) return false;
    const r = ror.retting || (ror.retting = nyRetting());
    if (p.lagtTil) {
      const q = (r.nye || []).find(x => x.id === id);
      if (q) { q.o = o; q.n = n; }
      return !!q;
    }
    if (!r.flytt) r.flytt = {};
    const m = innmalt(p);
    if (Math.hypot(m.o - o, m.n - n) < 0.01) delete r.flytt[id];
    else r.flytt[id] = { o, n };
    return true;
  }

  /**
   * «RETT UT»: punktene mellom to punkt på et rør, flyttet inn på den rette
   * linja mellom dem – rett på tvers, så hvert punkt flyttes så lite som
   * mulig. De to punktene selv står. Bare o og n: høydene er målt og står.
   *
   * Til en innmåling som har gått i sikksakk der røret ligger rett i grøfta.
   * Flyttingene legges inn med `flyttTil`, så de er vanlige rettinger: de
   * står seg ved ny import og ny henting fra Makin, og hvert punkt kan
   * flyttes tilbake.
   *
   * ET STED PÅ STREKEN, IKKE BARE ET PUNKT. Det er ikke alltid et målt punkt
   * der røret skal begynne å gå rett. `fra` og `til` kan derfor være en
   * punkt-id eller et sted {o, n}; et sted legges på det nærmeste stedet på
   * røret, og linja går derfra.
   *
   * @param {{punkter}} linje  et rør fra `byggLinjer`
   * @param {string|{o:number,n:number}} fra
   * @param {string|{o:number,n:number}} til
   * @returns {?Array<{id, o, n, d:number}>} ny plass for hvert punkt imellom
   *   og hvor langt det flyttes – eller null når et av punktene ikke er på røret
   */
  function rettUt(linje, fra, til) {
    const pk = (linje && linje.punkter) || [];
    if (pk.length < 2) return null;
    // hvor langt langs røret hvert punkt står
    const s = [0];
    for (let k = 1; k < pk.length; k++) s.push(s[k - 1] + Math.hypot(pk[k].o - pk[k - 1].o, pk[k].n - pk[k - 1].n));
    const sted = q => {
      if (typeof q === 'string') {
        const i = pk.findIndex(p => p.id === q);
        return i < 0 ? null : { s: s[i], o: pk[i].o, n: pk[i].n };
      }
      if (!q || !Number.isFinite(q.o) || !Number.isFinite(q.n)) return null;
      let best = null;
      for (let k = 1; k < pk.length; k++) {
        const a = pk[k - 1], b = pk[k], dx = b.o - a.o, dy = b.n - a.n, L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((q.o - a.o) * dx + (q.n - a.n) * dy) / L2)) : 0;
        const o = a.o + t * dx, n = a.n + t * dy, d = Math.hypot(q.o - o, q.n - n);
        if (!best || d < best.d) best = { s: s[k - 1] + t * Math.sqrt(L2), o, n, d };
      }
      return best;
    };
    const x = sted(fra), y = sted(til);
    if (!x || !y) return null;
    const [A, B] = x.s <= y.s ? [x, y] : [y, x];
    const dx = B.o - A.o, dy = B.n - A.n, L2 = dx * dx + dy * dy;
    if (!(L2 > 0)) return null;
    const ut = [];
    for (let k = 0; k < pk.length; k++) {
      // bare punktene mellom de to stedene – de to selv står
      if (!(s[k] > A.s + 1e-6 && s[k] < B.s - 1e-6)) continue;
      const p = pk[k];
      const t = Math.max(0, Math.min(1, ((p.o - A.o) * dx + (p.n - A.n) * dy) / L2));
      const o = +(A.o + t * dx).toFixed(3), n = +(A.n + t * dy).toFixed(3);
      ut.push({ id: p.id, o, n, d: Math.hypot(o - p.o, n - p.n) });
    }
    return ut;
  }

  /** En ledig id til et punkt brukeren legger til: «+1», «+2» … */
  function nyPunktId(ror) {
    const brukt = new Set(((ror && ror.punkter) || []).map(p => p.id)
      .concat(((ror && ror.retting && ror.retting.nye) || []).map(p => p.id)));
    let n = 1;
    while (brukt.has('+' + n)) n++;
    return '+' + n;
  }

  /**
   * Flere filer som én import – samme form som `lesFil` gir, pluss `kilder`
   * (én per fil) og `iFlere` (punkt som sto i mer enn én fil).
   *
   * Eldste fil først, så den nyeste vinner for et punkt som står i flere: det
   * er samme regel som når filene legges til én og én. Et punkt kjennes igjen
   * på navnet, som ellers.
   *
   * Sonen: oppgir en fil sin, gjelder den for alle; en fil som oppgir en annen,
   * regnes om dit, og kilden noterer det. Filer uten sone får den som velges i
   * dialogen.
   *
   * @param {Array<{les, filnavn}>} filer  `les` fra `lesFil`
   */
  function slaSammenFiler(filer) {
    const sortert = filer.map((f, i) => ({ f, i }))
      .sort((a, b) => ((a.f.les.dato || '') < (b.f.les.dato || '') ? -1
        : (a.f.les.dato || '') > (b.f.les.dato || '') ? 1 : a.i - b.i))
      .map(x => x.f);
    const medSone = sortert.find(f => _EPSG_SONE[f.les.epsg]);
    const sone = medSone ? _EPSG_SONE[medSone.les.epsg] : null;
    let punkter = [], iFlere = 0, linjer = [];
    const advarsler = {}, kilder = [], program = [];
    let dato = '';
    for (const f of sortert) {
      const fs = _EPSG_SONE[f.les.epsg];
      let pts = f.les.punkter;
      const kilde = { fil: f.filnavn, program: f.les.program, dato: f.les.dato, antall: pts.length };
      if (sone && fs && fs !== sone) {
        const t = lagTilXY(fs, sone);
        pts = pts.map(p => { const q = t(p); return Object.assign({}, p, { o: +q.x.toFixed(3), n: +q.y.toFixed(3) }); });
        kilde.regnetOm = { fra: fs, til: sone };
      }
      const sam = slaSammen(punkter, pts);
      punkter = sam.punkter;
      iFlere += sam.kjente;
      linjer = flettLinjer(linjer, f.les.linjer);
      for (const [k, v] of Object.entries(f.les.advarsler || {})) advarsler[k] = (advarsler[k] || 0) + v;
      if (f.les.program && !program.includes(f.les.program)) program.push(f.les.program);
      if ((f.les.dato || '') > dato) dato = f.les.dato;
      kilder.push(kilde);
    }
    return { punkter, linjer, program: program.join(' + '), dato, epsg: medSone ? medSone.les.epsg : null,
      advarsler, kilder, iFlere };
  }

  /** En dimensjon i mm, eller null: over 0 og høyst 3 000, som tall eller tekst. */
  function dimensjon(v) {
    const d = typeof v === 'string' ? parseFloat(v) : v;
    return typeof d === 'number' && Number.isFinite(d) && d > 0 && d <= 3000 ? d : null;
  }

  /**
   * Det lesingen hoppet over, som korte tekster: «2 doble», «1 linje eller
   * flate (bare punkt leses fra SOSI)» … Tom liste når ingenting ble hoppet
   * over. Importdialogen og statuslinja etter en henting fra Makin bruker
   * begge denne, så ordlyden står ett sted.
   *
   * @param {object} a  `advarsler` fra `lesFil` (summert av `slaSammenFiler`)
   * @returns {string[]}
   */
  function hoppetOver(a) {
    if (!a) return [];
    return [
      a.utenHoyde && `${a.utenHoyde} uten høyde`, a.ugyldige && `${a.ugyldige} med ugyldige tall`,
      a.doble && `${a.doble} doble`, a.referanser && `${a.referanser} referanser til andre punkt`,
      a.utenforUtm && `${a.utenforUtm} med koordinater utenfor UTM i Norge`,
      a.ikkePunkt && `${a.ikkePunkt} ${a.ikkePunkt === 1 ? 'linje eller flate' : 'linjer eller flater'} (bare punkt leses fra SOSI)`,
      a.tommeFiler && `${a.tommeFiler} ${a.tommeFiler === 1 ? 'fil' : 'filer'} uten punkt`
    ].filter(Boolean);
  }

  /** En kilde som én linje: fil · program · dato · antall – og omregningen, om den ble gjort. */
  function kildetekst(k) {
    return [k.fil, k.program, k.dato, `${k.antall} punkt`,
      k.regnetOm && `regnet om fra UTM ${k.regnetOm.fra} til UTM ${k.regnetOm.til}`]
      .filter(Boolean).join(' · ');
  }

  /** «asbuilts_VA Prøvefelt_2026-09-15T08_30_00.000Z.xml» → «VA Prøvefelt». */
  function navnFraFil(filnavn) {
    let s = String(filnavn || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
    s = s.replace(/^as[-_ ]?builts?[-_ ]*/i, '');
    s = s.replace(/[-_ ]*\d{4}-\d{2}-\d{2}(T[\d_:.-]+Z?)?$/i, '');
    // «Grøft.xml_2026-09-16.kof» – VisualMachine beholder navnet på fila punktene ble målt mot
    s = s.replace(/\.(xml|sos|kof)$/i, '');
    s = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return s || 'Rør';
  }

  /* ---------------- profil og overdekning ---------------- */

  /**
   * Røret som en linje `Terreng.korridorFliser` kan gå langs: lengde og
   * `punktVed(s)` med retning som `Math.atan2(dy, dx)` – samme form som
   * `Linjeforing` har, så terrengkoden ikke trenger å vite at det er et rør.
   */
  function korridor(xy) {
    const s = [0];
    for (let i = 1; i < xy.length; i++) s.push(s[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
    return {
      lengde: s[s.length - 1],
      punktVed(ss) {
        if (xy.length < 2) return { x: xy[0].x, y: xy[0].y, retning: 0 };
        let i = 1;
        while (i < s.length - 1 && s[i] < ss) i++;
        const a = xy[i - 1], b = xy[i], seg = s[i] - s[i - 1];
        const t = seg > 0 ? Math.max(0, Math.min(1, (ss - s[i - 1]) / seg)) : 0;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, retning: Math.atan2(b.y - a.y, b.x - a.x) };
      }
    };
  }

  /**
   * Lengdeprofilen til ett rør: topp, senter og bunn mot terrenget.
   *
   * Prøvd i hvert målte punkt og hver meter mellom. Toppen er rett linje mellom
   * de målte punktene – det er alt vi vet; å runde den av ville funnet på et rør
   * ingen har målt.
   *
   * Overdekningen er terreng minus topp rør. Mangler terrenget, er den NaN –
   * aldri null. En null her ville sett ut som et rør som ligger i dagen.
   *
   * `utenTerreng` og `overTerreng` er meter: hver prøve står for strekket fram
   * til neste.
   */
  function profil(linje, terrengZ, dimMm, steg) {
    const st = steg > 0 ? steg : 1;
    const D = Number.isFinite(dimMm) && dimMm > 0 ? dimMm / 1000 : 0;
    const xy = linje.xy, pts = linje.punkter;
    const s = [0];
    for (let i = 1; i < xy.length; i++) s.push(s[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
    const prove = (ss, x, y, topp, maalt) => {
      const t = terrengZ(x, y);
      const terreng = Number.isFinite(t) ? t : NaN;
      return { s: ss, x, y, topp, senter: topp - D / 2, bunn: topp - D, terreng,
        overdekning: Number.isFinite(terreng) ? terreng - topp : NaN, maalt };
    };
    const prover = [];
    for (let i = 0; i < xy.length; i++) {
      // et mellompunkt på et tegnet trykkrør er ikke målt – det står der bare så røret følger terrenget
      prover.push(prove(s[i], xy[i].x, xy[i].y, pts[i].z, !pts[i].mellom));
      if (i === xy.length - 1) break;
      const seg = s[i + 1] - s[i];
      for (let d = st; d < seg - 1e-9; d += st) {
        const t = d / seg;
        prover.push(prove(s[i] + d, xy[i].x + (xy[i + 1].x - xy[i].x) * t,
          xy[i].y + (xy[i + 1].y - xy[i].y) * t, pts[i].z + (pts[i + 1].z - pts[i].z) * t, false));
      }
    }
    const fall = [];
    for (let i = 1; i < pts.length; i++) {
      const ds = s[i] - s[i - 1];
      fall.push({ fra: s[i - 1], til: s[i], fall: ds > 0.01 ? (pts[i].z - pts[i - 1].z) / ds : NaN });
    }
    let minOd = Infinity, maksOd = -Infinity, utenTerreng = 0, overTerreng = 0;
    for (let k = 0; k < prover.length; k++) {
      const bredde = k < prover.length - 1 ? prover[k + 1].s - prover[k].s : 0;
      const od = prover[k].overdekning;
      if (!Number.isFinite(od)) { utenTerreng += bredde; continue; }
      if (od < minOd) minOd = od;
      if (od > maksOd) maksOd = od;
      if (od < 0) overTerreng += bredde;
    }
    return {
      lengde: s[s.length - 1], stasjoner: s, prover, fall,
      minOverdekning: Number.isFinite(minOd) ? minOd : NaN,
      maksOverdekning: Number.isFinite(maksOd) ? maksOd : NaN,
      utenTerreng, overTerreng
    };
  }

  /** Punktobjektene (muffer, anboringer …) som ligger på røret, med stasjon. */
  function objekterLangs(linje, objekter, tilXY, maks) {
    const grense = maks > 0 ? maks : 3;
    const s = [0];
    for (let i = 1; i < linje.xy.length; i++) {
      s.push(s[i - 1] + Math.hypot(linje.xy[i].x - linje.xy[i - 1].x, linje.xy[i].y - linje.xy[i - 1].y));
    }
    const ut = [];
    for (const p of objekter || []) {
      const q = tilXY(p);
      let best = null;
      for (let i = 1; i < linje.xy.length; i++) {
        const a = linje.xy[i - 1], b = linje.xy[i];
        const d = avstandTilStrekk(q, a, b);
        if (d > grense || (best && d >= best.d)) continue;
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const t = L > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (L * L))) : 0;
        best = { d, s: s[i - 1] + t * L };
      }
      if (best) ut.push({ s: best.s, z: p.z, kode: p.kode, avstand: best.d, punkt: p });
    }
    return ut.sort((a, b) => a.s - b.s);
  }

  /**
   * Hvert punktobjekt på det røret det sitter på.
   *
   * To rør i samme grøft ligger en meter fra hverandre, og en muffe på det ene
   * ligger da også innen tre meter fra det andre. Med bare `objekterLangs` sto
   * muffen på 90PE også på profilen til 180 PE ved siden av.
   *
   * KODEN FØRST, SÅ AVSTANDEN. Blant rørene innen `maks` vinner det som koden
   * peker på – samme dimensjon, eller samme system – og først om ingen gjør
   * det, det nærmeste. Målt i den ekte fila: en «180 PE MUFFE» lå en drøy
   * halvmeter nærmere 90PE enn 180 PE, og havnet oppå muffen til 90PE.
   *
   * Kodetabellen (`koder`) vinner over tolkningen: har brukeren rettet
   * dimensjonen på et rør, er det den muffene skal kjenne det igjen på.
   *
   * @returns {Map<linjeId, Array>} objektene per rør, sortert langs røret
   */
  function objekterPaaLinjer(linjer, objekter, tilXY, maks, koder) {
    const ut = new Map((linjer || []).map(l => [l.id, []]));
    const tolket = new Map();
    const tolk = kode => {
      if (!tolket.has(kode)) tolket.set(kode, (koder && koder[kode]) || tolkKode(kode));
      return tolket.get(kode);
    };
    for (const p of objekter || []) {
      const t = tolk(p.kode);
      const passer = l => {
        const lt = tolk(l.kode);
        return (!!t.dim && lt.dim === t.dim) || (!!t.system && lt.system === t.system);
      };
      let best = null;
      for (const l of linjer || []) {
        const [o] = objekterLangs(l, [p], tilXY, maks);
        if (!o) continue;
        const kand = { l, o, passer: passer(l) };
        if (!best || (kand.passer && !best.passer)
          || (kand.passer === best.passer && o.avstand < best.o.avstand)) best = kand;
      }
      if (best) ut.get(best.l.id).push(best.o);
    }
    for (const liste of ut.values()) liste.sort((a, b) => a.s - b.s);
    return ut;
  }

  /** Tallene for hele anlegget: antall rør, lengde på bakken, overdekning. */
  function sammendrag(res) {
    const bf = (res && res.bakkefaktor) || 1;
    const linjer = (res && res.linjer) || [];
    let lengde = 0, minOd = Infinity, maksOd = -Infinity;
    for (const l of linjer) {
      lengde += l.lengde * bf;
      const pr = res.profiler && res.profiler.get(l.id);
      if (pr && Number.isFinite(pr.minOverdekning)) minOd = Math.min(minOd, pr.minOverdekning);
      if (pr && Number.isFinite(pr.maksOverdekning)) maksOd = Math.max(maksOd, pr.maksOverdekning);
    }
    // en rørskisse har strekene i `skisse` – lengden på kartet, uten overdekning
    const skisse = (res && res.skisse) || [];
    for (const l of skisse) lengde += (l.lengde || 0) * bf;
    return { antall: linjer.length + skisse.length, lengde,
      minOd: Number.isFinite(minOd) ? minOd : NaN, maksOd: Number.isFinite(maksOd) ? maksOd : NaN };
  }

  /**
   * Et spenn som «0,5–2,3», eller «−1,2 til 2,3» når ett av tallene er
   * negativt. «−19,91–−19,71» leses som én lang strek med minustegn i, og
   * nettopp et negativt spenn er det som må kunne leses – det er røret som
   * ligger over terrenget.
   */
  function spenn(min, maks, fmt) {
    if (!Number.isFinite(min) || !Number.isFinite(maks)) return '–';
    return (min < 0 || maks < 0) ? `${fmt(min)} til ${fmt(maks)}` : `${fmt(min)}–${fmt(maks)}`;
  }

  /** Det brukeren bør vite om – samme liste i fanen, rapporten og PDF-en. */
  function merknader(bygg, profiler, maksAvstand) {
    const ut = [];
    const m = v => String(Math.round(v * 10) / 10).replace('.', ',');
    if (bygg.enslige && bygg.enslige.length) {
      ut.push({ type: 'enslig', tekst: `${bygg.enslige.length} punkt har ingen nabo med samme kode innen `
        + `${maksAvstand} m – de står som enslige punkt i kartet.` });
    }
    if (bygg.bruddUtenTreff) {
      ut.push({ type: 'retting', tekst: `${bygg.bruddUtenTreff} brudd gjelder ikke lenger – `
        + 'punktene det gjaldt er borte eller henger ikke sammen.' });
    }
    if (bygg.koblingUtenTreff) {
      ut.push({ type: 'retting', tekst: `${bygg.koblingUtenTreff} koblinger gjelder ikke lenger – `
        + 'punktene det gjaldt er borte.' });
    }
    for (const l of bygg.linjer || []) {
      const pr = profiler && profiler.get(l.id);
      if (!pr) continue;
      if (pr.overTerreng > 0.5) {
        ut.push({ type: 'over', linje: l.id, tekst: `${l.kode}: røret ligger over terrenget i modellen på `
          + `${m(pr.overTerreng)} m – terrenget er trolig endret etter skanning, eller punktet er feil.` });
      }
      if (pr.utenTerreng > 0.5) {
        ut.push({ type: 'hull', linje: l.id, tekst: `${l.kode}: terrengdata mangler på ${m(pr.utenTerreng)} m `
          + '– overdekningen er ukjent der.' });
      }
    }
    return ut;
  }

  return {
    lesFil, lesLandXML, lesSOSI, lesKOF, linjekoder, flettLinjer, dekod, tolkKode, koderFra, byggLinjer, avstandTilStrekk,
    kanonisk, forslagSammen, slaaSammenKoder, skillKode, ikkeSamme,
    lagTilXY, tilLatLon, erUtm, sjekkKoordinater, gjettSone, slaSammen, slaSammenAnlegg, byttPunkter, rensRetting, slaSammenFiler, dimensjon, hoppetOver, kildetekst, navnFraFil,
    korridor, profil, objekterLangs, objekterPaaLinjer, sammendrag, merknader, spenn,
    nyRor, nyRetting, brukRetting, innmalt, giNavn, leggInnPunkt, leggTilStikk, avsluttStikk, leggTilPunkt, flyttTil, settHoyde, hevSenk, rettUt, nyPunktId, StandardRormal, FARGER,
    PUNKTTYPER, punkttype, punkttypeAv
  };
})();

if (typeof module !== 'undefined') module.exports = Ror;
