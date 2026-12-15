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
    const hode = { koordsys: null, enhet: 1, tegnsett: null, kommentarer: [] };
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
      const e = r.match(/^(\.{2,})([A-ZÆØÅ_-]+)\s*(.*)$/);
      if (e) {
        const navn = e[2], verdi = e[3].replace(/^"(.*)"$/, '$1');
        if (iHode) {
          if (navn === 'KOORDSYS') hode.koordsys = parseInt(verdi, 10);
          if (navn === 'ENHET') hode.enhet = parseFloat(verdi);
          if (navn === 'TEGNSETT') hode.tegnsett = verdi;
          return;
        }
        if (!obj) return;
        iNoh = navn === 'NØH' || navn === 'NØ';
        if (!iNoh) obj.egenskaper[navn] = verdi;
        return;
      }
      if (obj && iNoh) {
        const t = r.split(/\s+/).map(Number);
        if (t.length >= 2 && t.every(Number.isFinite)) obj.noh.push(t);
      }
    });
    avslutt(rader.length);
    return { hode, objekter };
  },

  /** Lengden i planet, i meter. */
  lengde(xy) {
    let s = 0;
    for (let i = 1; i < xy.length; i++) s += Math.hypot(xy[i].n - xy[i - 1].n, xy[i].o - xy[i - 1].o);
    return s;
  }
};

if (typeof module !== 'undefined') module.exports = SOSI;
