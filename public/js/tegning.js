'use strict';
/**
 * Tegning som underlag: hode og plassering (ren regning, ingen DOM).
 *
 * Plassering = {sys, uc, vc, e0, n0, s, theta, vridd}
 *   (uc, vc)  arkets midtpunkt i viewport-punkter (u mot høyre, v nedover)
 *   (e0, n0)  midtpunktet i planet
 *   s         meter per punkt
 *   theta     radianer mot klokka; 0 = arkets «opp» er rutenettets nord
 * Ark -> plan:  x' = (u-uc)·s,  y' = -(v-vc)·s
 *               e = e0 + x'·cosθ - y'·sinθ,  n = n0 + x'·sinθ + y'·cosθ
 */
const Tegning = (function () {
  const G = typeof Geo !== 'undefined' ? Geo : require('./geo.js');
  const PT = 0.0254 / 72;

  /* Gnr/bnr fra et tittelfelt som er en tabell: overskriften «Gnr / Bnr» står i
     én rad og verdien i neste, med andre felt imellom (på en ekte tegning et godt
     stykke senere). Et feil gnr/bnr finnes som regel i kommunen og legger
     tegningen på feil eiendom uten at noe ser galt ut, så regelen er streng:
     - bare tekster ETTER overskriften, høyst GNR_VINDU stykker (kartets egne
       eiendomsetiketter står før tittelfeltet, eller langt unna);
     - bare tekster som er «tall / tall» og ingenting annet;
     - ikke arknummer «1/1» og ikke en målestokk skrevet med skråstrek («1/200»);
     - finnes mer enn ett ulikt par i vinduet, gis det opp (null), og A faller
       tilbake på stedsnavnene. */
  const GNR_VINDU = 40;
  const MALESTOKKER = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 1500, 2000, 2500, 5000, 10000];
  function rimeligGnrBnr(g, b) {
    if (!(g >= 1) || !(b >= 1)) return false;
    if (g === 1 && (b === 1 || MALESTOKKER.includes(b))) return false;
    return true;
  }
  function gnrBnrFraTabell(tekster) {
    const h = tekster.findIndex(x => /Gnr\s*\/\s*Bnr/i.test(String(x)));
    if (h < 0) return null;
    const funnet = new Map();
    for (const x of tekster.slice(h + 1, h + 1 + GNR_VINDU)) {
      const m = /^\s*(\d{1,4})\s*\/\s*(\d{1,5})\s*$/.exec(String(x));
      if (!m) continue;
      const g = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (rimeligGnrBnr(g, b)) funnet.set(g + '/' + b, { gnr: g, bnr: b });
    }
    return funnet.size === 1 ? funnet.values().next().value : null;
  }

  /* Koordinatsystemet skrives på mange måter: «NTM sone 7», «NTM7»,
     «EUREF89 UTM32», «UTM 32N», «EUREF89 / UTM zone 32», «UTM-sone 33».
     «sone»/«zone» og en bokstav bak (N, V, W … breddebåndet) er valgfrie. Bare soner som finnes i Norge
     godtas (UTM 32, 33, 35; NTM 5–30), så et tall som ikke er en sone ikke
     gir et koordinatsystem. */
  const SYS = /(?:^|[^\p{L}\d])(NTM|UTM)[\s\-_]*(?:(?:sone|zone)\s*[:.=]?\s*)?(\d{1,2})(?:\s*[C-X])?(?![\p{L}\d])/giu;
  function gyldigSone(type, sone) {
    return type === 'UTM' ? [32, 33, 35].includes(sone) : sone >= 5 && sone <= 30;
  }
  function lesSys(t) {
    SYS.lastIndex = 0;
    let m;
    while ((m = SYS.exec(t))) {
      const type = m[1].toUpperCase(), sone = parseInt(m[2], 10);
      if (gyldigSone(type, sone)) return { type, sone };
    }
    return null;
  }

  /* Kommunen: ordene med stor forbokstav (eller bare store bokstaver) rett
     foran «kommune», så «Nordre Eksempel kommune» gir «Nordre Eksempel» og ikke
     «Eksempel». En ledetekst foran («Oppdragsgiver», «Byggherre» …) tas bort.
     Navnet slås opp med eksakt treff (TegningKart.hentKommunenummer); et
     navn som ikke finnes, gir ingen eiendom, ikke en annen kommunes. */
  // uten i-flagget: med det godtar \p{Lu} også små bokstaver
  const KOMMUNE = /(?<![\p{L}'\-])((?:\p{Lu}[\p{L}'\-]*\s+){0,2}\p{Lu}[\p{L}'\-]*)\s+(?:kommune|Kommune|KOMMUNE)(?![\p{L}])/gu;
  const LEDETEKST = /^(oppdragsgiver|byggherre|tiltakshaver|kunde|eier|prosjekt|for)$/i;
  function lesKommune(t) {
    KOMMUNE.lastIndex = 0;
    let m;
    while ((m = KOMMUNE.exec(t))) {
      const ord = m[1].split(/\s+/).filter(Boolean);
      while (ord.length && LEDETEKST.test(ord[0])) ord.shift();
      if (ord.length) return ord.join(' ');
    }
    return null;
  }

  function lesHode(tekster) {
    const t = (tekster || []).join(' ');
    const hode = { malestokk: null, sys: null, gnr: null, bnr: null, kommune: null, stedsnavn: [] };
    let m = /M.{1,3}lestokk\W{0,3}1\s*:\s*(\d+)/i.exec(t);
    if (m) hode.malestokk = parseInt(m[1], 10);
    hode.sys = lesSys(t);
    m = /Gnr\s*\/\s*Bnr\W*(\d+)\s*\/\s*(\d+)/i.exec(t) || /Gnr\W{0,3}(\d+)\W{1,4}Bnr\W{0,3}(\d+)/i.exec(t);
    let par = m && rimeligGnrBnr(+m[1], +m[2]) ? { gnr: +m[1], bnr: +m[2] } : null;
    if (!par) par = gnrBnrFraTabell(tekster || []);
    if (par) { hode.gnr = par.gnr; hode.bnr = par.bnr; }
    hode.kommune = lesKommune(t);
    const sett = new Set();
    for (const ord of t.split(/[\s;,#=]+/)) {
      if (/^\p{Lu}\p{L}*(veien|vegen|gata|gate|vei|veg)$/u.test(ord)) sett.add(ord);
    }
    hode.stedsnavn = Array.from(sett);
    return hode;
  }

  function planFraArk(pl, u, v) {
    const x = (u - pl.uc) * pl.s, y = -(v - pl.vc) * pl.s;
    const c = Math.cos(pl.theta), s = Math.sin(pl.theta);
    return { e: pl.e0 + x * c - y * s, n: pl.n0 + x * s + y * c };
  }

  function arkFraPlan(pl, e, n) {
    const de = e - pl.e0, dn = n - pl.n0;
    const c = Math.cos(pl.theta), s = Math.sin(pl.theta);
    const x = de * c + dn * s, y = -de * s + dn * c;
    return { u: pl.uc + x / pl.s, v: pl.vc - y / pl.s };
  }

  function nyPlassering(sys, malestokk, bredde, hoyde, e0, n0) {
    return { sys, uc: bredde / 2, vc: hoyde / 2, e0, n0, s: PT * malestokk, theta: 0, vridd: false };
  }

  function fraToPunkt(pl, a1, a2, p1, p2, malestokk) {
    const ax = a2.u - a1.u, ay = -(a2.v - a1.v);
    const px = p2.e - p1.e, py = p2.n - p1.n;
    const s = Math.hypot(px, py) / Math.hypot(ax, ay);
    const theta = Math.atan2(py, px) - Math.atan2(ay, ax);
    const x1 = (a1.u - pl.uc) * s, y1 = -(a1.v - pl.vc) * s;
    const c = Math.cos(theta), sn = Math.sin(theta);
    const ny = {
      sys: pl.sys, uc: pl.uc, vc: pl.vc, s, theta, vridd: pl.vridd,
      e0: p1.e - (x1 * c - y1 * sn),
      n0: p1.n - (x1 * sn + y1 * c)
    };
    let advarsel = null;
    if (malestokk) {
      const m = s / PT;
      if (Math.abs(m / malestokk - 1) > 0.02) {
        advarsel = `Punktene gir 1:${Math.round(m)}, tegningen sier 1:${malestokk} – sjekk punktene`;
      }
    }
    return { pl: ny, advarsel };
  }

  /**
   * To punkter som ligger nesten oppå hverandre gir ingen brukbar skala eller
   * retning: under 1 mm på papiret, eller under 0,1 m i planet. `fraToPunkt`
   * sjekker ikke selv, så den som kaller må.
   */
  function forTett(a1, a2, p1, p2) {
    const ark = Math.hypot(a2.u - a1.u, a2.v - a1.v);
    const plan = Math.hypot(p2.e - p1.e, p2.n - p1.n);
    return !(ark >= 0.001 / PT) || !(plan >= 0.1);
  }

  function flytt(pl, de, dn) {
    return Object.assign({}, pl, { e0: pl.e0 + de, n0: pl.n0 + dn });
  }

  function vri(pl, dTheta) {
    return Object.assign({}, pl, { theta: pl.theta + dTheta, vridd: true });
  }

  function hjorner(pl, bredde, hoyde) {
    return [[0, 0], [bredde, 0], [bredde, hoyde], [0, hoyde]].map(([u, v]) => {
      const p = planFraArk(pl, u, v);
      return G.fraPlan(p.e, p.n, pl.sys);
    });
  }

  return { PT, lesHode, planFraArk, arkFraPlan, nyPlassering, fraToPunkt, forTett, flytt, vri, hjorner };
})();

if (typeof module !== 'undefined') module.exports = Tegning;
