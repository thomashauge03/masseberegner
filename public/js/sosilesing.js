'use strict';
/**
 * Leser en SOSI-fil – til SOSI-visningen (sosi-visning.html), som viser bare
 * det som står i fila. Ingenting gjettes: hodet (koordinatsystem, enhet) og
 * hvert objekt med egenskapene og koordinatene, slik de står.
 *
 * Prøvd i test/sosivisningprove.js mot fila RorEksport.sosi skriver.
 */
const SOSI = {
  /* KOORDSYS → UTM-sone (EUREF89). Det er de programmet skriver. */
  SONE: { 21: 31, 22: 32, 23: 33, 24: 34, 25: 35, 26: 36 },

  /**
   * Leser SOSI-teksten: hodet (koordinatsystem, enhet) og hvert objekt med
   * egenskapene og koordinatene. Bare det som står – ingenting gjettes.
   */
  les(tekst) {
    const rader = tekst.replace(/^\uFEFF/, '').split(/\r?\n/);
    const hode = { koordsys: null, enhet: 1, origo: [0, 0], tegnsett: null, kommentarer: [] };
    const objekter = [];
    let obj = null, iHode = false, iNoh = false, start = 0;
    const avslutt = (i) => { if (obj) { obj.tekst = rader.slice(start, i).join('\n'); objekter.push(obj); } obj = null; };
    rader.forEach((rad, i) => {
      const r = rad.trim();
      if (!r) return;
      if (r.startsWith('!')) { (obj ? (obj.kommentarer = obj.kommentarer || []) : hode.kommentarer).push(r.slice(1).trim()); return; }
      const m = r.match(/^\.([A-ZÆØÅ]+)\s*(\d+)?\s*:?/);
      if (m && !r.startsWith('..')) {
        avslutt(i);
        iNoh = false;
        iHode = m[1] === 'HODE';
        if (['KURVE', 'PUNKT', 'FLATE', 'TEKST', 'BUEP', 'LINJE', 'SYMBOL'].includes(m[1])) {
          obj = { type: m[1], id: m[2] ? +m[2] : null, egenskaper: {}, noh: [] };
          start = i;
        }
        return;
      }
      /* Navnet med små bokstaver også – TT/Gemini skriver «..Material PVC». */
      const e = r.match(/^(\.{2,})([A-ZÆØÅa-zæøå_][A-ZÆØÅa-zæøå0-9_-]*)\s*(.*)$/);
      if (e) {
        const navn = e[2], verdi = e[3].replace(/^"(.*)"$/, '$1');
        if (iHode) {
          if (navn === 'KOORDSYS') hode.koordsys = parseInt(verdi, 10);
          if (navn === 'ENHET') hode.enhet = parseFloat(verdi);
          if (navn === 'ORIGO-NØ') {
            const o = verdi.split(/\s+/).map(Number);
            if (o.length >= 2 && o.every(Number.isFinite)) hode.origo = [o[0], o[1]];
          }
          if (navn === 'TEGNSETT') hode.tegnsett = verdi;
          return;
        }
        if (!obj) return;
        iNoh = navn === 'NØH' || navn === 'NØ';
        if (!iNoh) obj.egenskaper[navn] = verdi;
        return;
      }
      if (obj && iNoh) {
        // «...KP 1» bak tallene er et knutepunkt – ikke en del av koordinaten
        const t = r.replace(/\.\.\.KP\b.*$/, '').trim().split(/\s+/).map(Number);
        if (t.length >= 2 && t.every(Number.isFinite)) obj.noh.push(t);
      }
    });
    avslutt(rader.length);
    /* ORIGO-NØ: tallene står regnet fra origo (i meter). Her legges det til,
       så koordinatene er hele – i enheter, som før. */
    const [on, oo] = hode.origo;
    if (on || oo) {
      const dn = Math.round(on / hode.enhet), dO = Math.round(oo / hode.enhet);
      for (const o of objekter) for (const t of o.noh) { t[0] += dn; t[1] += dO; }
    }
    return { hode, objekter };
  },

  /** Lengden i planet, i meter. */
  lengde(xy) {
    let s = 0;
    for (let i = 1; i < xy.length; i++) s += Math.hypot(xy[i].n - xy[i - 1].n, xy[i].o - xy[i - 1].o);
    return s;
  },

  /* LEDNINGSTYPEN I FILA → fargefamilien i rørkartet (Rorkart.FAMILIER). */
  SYSTEM: { 'Vann': 'vann', 'Spillvann': 'spill', 'Overvann': 'overvann', 'Drens': 'drens',
    'Kabelrør': 'kabel', 'Felles avløp': 'felles' },

  /**
   * RØRKARTET AV FILA: det Rorkart.lagPdf tegner – ledningene med navnet som
   * rørtype, og kummene og pumpestasjonene som ringer. Bare det som står i
   * fila; de andre punktene (muffer, bend, anboringer) er ikke med på kartet.
   *
   * En kum hører til ledningen som går nærmest innen to meter, som i appen,
   * så den står på typesiden til den ledningen – og er bare med når den er
   * valgt. En kum uten ledning innen to meter står bare på oversikten.
   * @param {{hode, objekter}} les  fra `les`
   * @param {{prosjekt?:string, navn?:Set<string>}} [o]  `navn` – bare disse ledningene
   */
  tilKart(les, o = {}) {
    const enhet = les.hode.enhet || 1, sone = this.SONE[les.hode.koordsys];
    if (!sone) throw new Error('Ukjent koordinatsystem (KOORDSYS ' + les.hode.koordsys + ')');
    const xy = obj => obj.noh.map(t => ({ x: t[1] * enhet, y: t[0] * enhet }));
    const linjer = [], kummer = [], koder = {};
    for (const obj of les.objekter) {
      if (obj.type !== 'KURVE' || obj.noh.length < 2) continue;
      /* TT/Gemini-SOSI har ikke navn, men materiale og dimensjon: «PVC 160». */
      const e = obj.egenskaper, tt = [e.Material, e.Dimensjon].filter(Boolean).join(' ');
      const kode = e.NAVN || tt || e.OBJTYPE || '(uten navn)';
      const p = xy(obj), system = this.SYSTEM[e.LEDNINGSTYPE] || '', dim = +e.DIAMETER || +e.Dimensjon || 0;
      let lengde = 0;
      for (let i = 1; i < p.length; i++) lengde += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
      linjer.push({ kode, kilde: 'innmalt', xy: p, lengde, dim, system });
    }
    const tilStrekk = (q, a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L)) : 0;
      return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
    };
    for (const obj of les.objekter) {
      const t = obj.egenskaper.OBJTYPE;
      if (obj.type !== 'PUNKT' || !obj.noh.length || (t !== 'Kum' && t !== 'Pumpestasjon' && !obj.egenskaper.Kumform)) continue;
      const q = xy(obj)[0];
      let best = null, bd = 2;
      for (const l of linjer) {
        for (let i = 1; i < l.xy.length; i++) {
          const d = tilStrekk(q, l.xy[i - 1], l.xy[i]);
          if (d < bd) { bd = d; best = l; }
        }
      }
      kummer.push({ x: q.x, y: q.y, d: 1, kilde: 'innmalt', kode: best ? best.kode : null, navn: obj.egenskaper.NAVN || t });
    }
    /* BARE DE VALGTE LEDNINGENE – og kummene på dem. Kummen finner ledningen
       sin blant alle først: ellers ble kummen på en ledning som ikke er valgt,
       en kum uten ledning, og sto på kartet likevel. */
    const med = l => !o.navn || o.navn.has(l.kode);
    const valgte = linjer.filter(med);
    for (const l of valgte) if (!koder[l.kode]) koder[l.kode] = { system: l.system, dim: l.dim };
    const d = new Date();
    return { prosjekt: o.prosjekt || '', sone, linjer: valgte, kummer: kummer.filter(k => k.kode == null || med(k)), koder,
      dato: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}` };
  }
};

if (typeof module !== 'undefined') module.exports = SOSI;
