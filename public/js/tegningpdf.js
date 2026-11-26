'use strict';
/**
 * Lese og tegne konsulentenes PDF-tegninger (AutoCAD) med pdf.js.
 *
 * pdf.js legges inn først når det trengs (`last()`), så fila kan lastes i Node
 * uten `window`/`document`. Koordinater i «punkter» er viewport ved skala 1,
 * etter sidens /Rotate: u mot høyre, v nedover.
 */
const TegningPdf = (() => {
  const PDFJS_URL = 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js';
  const WORKER_URL = 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

  /** Lag som aldri skal med (ramme, tittelfelt, tegnforklaring, revisjon). */
  const LAG_SKJUL = /^AV_|Ramme|Tittelfelt|Tegnforklaring|Revisjon/i;
  /** Lag som er grunnkartet (bygninger og veger) i konsulentens tegning. */
  const LAG_GRUNNKART = /05010|05014|\bBygning\b|051--Veglenke|Veglenke/i;
  /** Prosjekterte lag (nye bygg, skravur): finnes ikke i kartdataene ennå. */
  const LAG_NYTT = /(^|[^\p{L}])NY([^\p{L}]|$)|Hatch|Skravur|planlagt/iu;
  /** Navnet etter siste «|» (xref-prefikset, som «NY-FKB|», sier ingenting om laget selv). */
  const egetNavn = n => String(n).slice(String(n).lastIndexOf('|') + 1);

  let _laster = null;

  /*
   * Takkanten (FKB 05014) er husomrisset: det er den OSM-byggene er tegnet etter
   * fra flybilder. Bygningslaget (05010) kan være nesten tomt, for i FKB er
   * bygningen en flate eller et punkt, og omrisset ligger på avgrensningslagene.
   * På en ekte tegning ga 05010 nesten ingen punkter, takkanten nesten alle. Bygningslinjer
   * (vegger inne i bygget) finnes ikke i OSM og tas bare med når ingen av dem finnes.
   */
  function velgLag(navn) {
    const skjul = [], aktuelle = [];
    for (const n of navn) {
      if (LAG_SKJUL.test(n)) { skjul.push(n); continue; }
      if (!LAG_NYTT.test(egetNavn(n))) aktuelle.push(n);
    }
    // bare lag som faktisk kan bli grunnkart, teller som «har bygning»
    const harBygning = aktuelle.some(n => /05010|05014|--Bygning$|Takkant/i.test(egetNavn(n)));
    const grunnkart = aktuelle.filter(n => {
      const e = egetNavn(n);
      return LAG_GRUNNKART.test(e) || /Takkant/i.test(e) || (!harBygning && /Bygningslinje/i.test(e));
    });
    return { skjul, grunnkart };
  }

  function last() {
    if (typeof window !== 'undefined' && window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      return Promise.resolve(window.pdfjsLib);
    }
    if (_laster) return _laster;
    _laster = new Promise((ok, avvis) => {
      const s = document.createElement('script');
      s.src = PDFJS_URL;
      s.onload = () => {
        if (!window.pdfjsLib) { _laster = null; return avvis(new Error('Kunne ikke laste PDF-leseren')); }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL;
        ok(window.pdfjsLib);
      };
      s.onerror = () => { _laster = null; avvis(new Error('Kunne ikke laste PDF-leseren (trenger nett)')); };
      document.head.appendChild(s);
    });
    return _laster;
  }

  /**
   * Hvert dokument har sin egen pdf.js-worker. Den som åpner, må gi den tilbake
   * med `slipp(doc)` når dokumentet ikke trengs lenger.
   */
  async function apne(bytes) {
    const lib = await last();
    let oppgave = null;
    try {
      // pdf.js tar bufferen, så den får en kopi
      oppgave = lib.getDocument({ data: bytes.slice() });
      const doc = await oppgave.promise;
      return { doc, sider: doc.numPages };
    } catch (e) {
      if (oppgave) slipp(oppgave);
      if (e && e.name === 'PasswordException') throw new Error('PDF-en er passordbeskyttet');
      if (e && (e.name === 'InvalidPDFException' || e.name === 'MissingPDFException' || e.name === 'FormatError')) {
        throw new Error('Fila er ikke en PDF');
      }
      throw e;
    }
  }

  /** Gir workeren og minnet til et dokument (eller en lasteoppgave) tilbake. Tåler null og feil. */
  function slipp(doc) {
    if (!doc || typeof doc.destroy !== 'function') return;
    try { Promise.resolve(doc.destroy()).catch(() => { /* alt borte */ }); } catch (e) { /* alt borte */ }
  }

  /** [id, gruppe] for alle lagene (pdf.js 3.11 gir et objekt, nyere gir et Map). */
  function grupper(cfg) {
    const g = cfg.getGroups();
    return g instanceof Map ? Array.from(g) : Object.entries(g || {});
  }

  /** Navn på alle lagene (optional content groups) i dokumentet. */
  async function lagnavn(doc) {
    const cfg = await doc.getOptionalContentConfig();
    return grupper(cfg).map(([, g]) => g.name).filter(Boolean);
  }

  async function tekster(doc, side) {
    const sida = await doc.getPage(side);
    const t = await sida.getTextContent();
    return t.items.map(i => i.str).filter(s => s && s.trim());
  }

  /**
   * Tegner siden til et lerret. `skjul`: lag som skrus av. `bare`: hvis satt,
   * vises bare disse lagene. `mPerPx` (sammen med `s`, meter per punkt) gir fast
   * skala, men aldri over `maksPx` på lengste side. `bare` kan ikke skjule innhold
   * som er tegnet utenfor alle lag.
   */
  async function tegn(doc, side, valg) {
    valg = valg || {};
    const maksPx = valg.maksPx || 4096;
    const sida = await doc.getPage(side);
    const v1 = sida.getViewport({ scale: 1 });
    const bredde = v1.width, hoyde = v1.height;
    const maksSkala = maksPx / Math.max(bredde, hoyde);
    let skala = maksSkala;
    if (valg.mPerPx && valg.s) skala = Math.min(valg.s / valg.mPerPx, maksSkala);

    const cfg = await doc.getOptionalContentConfig();
    const skjul = new Set(valg.skjul || []);
    const bare = valg.bare ? new Set(valg.bare) : null;
    for (const [id, g] of grupper(cfg)) {
      const navn = g && g.name;
      let synlig = true;
      if (bare) synlig = bare.has(navn);
      if (skjul.has(navn)) synlig = false;
      cfg.setVisibility(id, synlig);
    }

    const lerret = document.createElement('canvas');
    lerret.width = Math.max(1, Math.round(bredde * skala));
    lerret.height = Math.max(1, Math.round(hoyde * skala));
    const viewport = sida.getViewport({ scale: skala });
    await sida.render({
      canvasContext: lerret.getContext('2d'),
      viewport,
      optionalContentConfigPromise: Promise.resolve(cfg)
    }).promise;
    return { lerret, bredde, hoyde, skala };
  }

  /**
   * Mørke piksler som meter i forhold til arkets midtpunkt, y opp. Pikselens
   * midte (px + ½) er punktet: hjørnet ga en fast forskyvning på en halv piksel
   * (0,25 m i hver retning ved 0,5 m per piksel i C).
   */
  function strekpunkter(lerret, skala, pl) {
    const b = lerret.width, h = lerret.height;
    const d = lerret.getContext('2d').getImageData(0, 0, b, h).data;
    const ut = [];
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < b; px++) {
        const i = (py * b + px) * 4;
        if (d[i + 3] === 0) continue;
        if (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] >= 128) continue;
        ut.push({ x: ((px + 0.5) / skala - pl.uc) * pl.s, y: -((py + 0.5) / skala - pl.vc) * pl.s });
      }
    }
    return ut;
  }

  return { LAG_SKJUL, LAG_GRUNNKART, velgLag, last, apne, slipp, lagnavn, tekster, tegn, strekpunkter };
})();

if (typeof module !== 'undefined') module.exports = TegningPdf;
