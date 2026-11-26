'use strict';
/**
 * Tegning som underlag: åpne kartdata.
 * Rene lesefunksjoner (prøves i Node) og nettfunksjoner (bare i nettleser).
 * Linjer er lister av {lat, lon}.
 */
const TegningKart = (function () {
  const G = typeof Geo !== 'undefined' ? Geo : require('./geo.js');
  const GRENSE_MS = 20000;
  const MARGIN = 300, MAKS_RADIUS = 1000;

  // ---------- rene funksjoner ----------

  function lesNvdb(json) {
    const linjer = [];
    for (const o of (json && json.objekter) || []) {
      const wkt = o && o.geometri && o.geometri.wkt;
      if (typeof wkt !== 'string') continue;
      const m = /\(([^()]*)\)/.exec(wkt);
      if (!m) continue;
      const linje = [];
      for (const del of m[1].split(',')) {
        const t = del.trim().split(/\s+/).map(Number);
        if (t.length >= 2 && isFinite(t[0]) && isFinite(t[1])) linje.push({ lat: t[0], lon: t[1] });
      }
      if (linje.length >= 2) linjer.push(linje);
    }
    return linjer;
  }

  function lesOverpass(json) {
    const linjer = [];
    for (const e of (json && json.elements) || []) {
      if (!e || !Array.isArray(e.geometry) || e.geometry.length < 2) continue;
      const ring = e.geometry.map(p => ({ lat: p.lat, lon: p.lon }));
      const f = ring[0], s = ring[ring.length - 1];
      if (f.lat !== s.lat || f.lon !== s.lon) ring.push({ lat: f.lat, lon: f.lon });
      linjer.push(ring);
    }
    return linjer;
  }

  function lesEiendom(json) {
    let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
    function gaa(k) {
      if (!Array.isArray(k)) return;
      if (typeof k[0] === 'number' && typeof k[1] === 'number') {
        if (k[1] < minLat) minLat = k[1];
        if (k[1] > maxLat) maxLat = k[1];
        if (k[0] < minLon) minLon = k[0];
        if (k[0] > maxLon) maxLon = k[0];
        return;
      }
      for (const d of k) gaa(d);
    }
    for (const f of (json && json.features) || []) gaa(f && f.geometry && f.geometry.coordinates);
    return isFinite(minLat) ? { minLat, minLon, maxLat, maxLon } : null;
  }

  function sokeomrade(omr, sys) {
    const b = omr.minLat !== undefined ? omr : { minLat: omr.lat, maxLat: omr.lat, minLon: omr.lon, maxLon: omr.lon };
    const a = G.tilPlan(b.minLat, b.minLon, sys), c = G.tilPlan(b.maxLat, b.maxLon, sys);
    const d = G.tilPlan(b.minLat, b.maxLon, sys), f = G.tilPlan(b.maxLat, b.minLon, sys);
    const xs = [a.x, c.x, d.x, f.x], ys = [a.y, c.y, d.y, f.y];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const halv = Math.max(x1 - x0, y1 - y0) / 2;
    return { senter: { e: (x0 + x1) / 2, n: (y0 + y1) / 2 }, radius: Math.min(MAKS_RADIUS, halv + MARGIN) };
  }

  // ---------- nettfunksjoner ----------

  // Tidsgrensen gjelder hele svaret, også lesingen av innholdet.
  // `valg.signal` (valgfri) avbryter utenfra – da er det ikke en tidsfeil.
  async function hent(url, valg, tjeneste, ms) {
    const ac = new AbortController();
    const tid = setTimeout(() => ac.abort(), ms || GRENSE_MS);
    const tidsfeil = () => new Error(tjeneste + ' svarte ikke innen 20 sekunder.');
    const utenfra = valg && valg.signal;
    if (utenfra) {
      if (utenfra.aborted) ac.abort();
      else utenfra.addEventListener('abort', () => ac.abort(), { once: true });
    }
    try {
      let svar;
      try {
        svar = await fetch(url, Object.assign({}, valg, { signal: ac.signal }));
      } catch (e) {
        if (e && e.name === 'AbortError') throw tidsfeil();
        throw new Error('Fikk ikke kontakt med ' + tjeneste + '. Sjekk nettforbindelsen.');
      }
      if (!svar.ok) throw new Error(tjeneste + ' svarte med feil (' + svar.status + ').');
      try { return await svar.json(); }
      catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) throw tidsfeil();
        throw new Error('Ugyldig svar fra ' + tjeneste + '.');
      }
    } finally { clearTimeout(tid); }
  }

  /**
   * Kommunenummeret for et kommunenavn fra kommuneinfo-svaret, eller null.
   * BARE ET EKSAKT NAVN TELLER (store og små bokstaver likt). Søket gir også
   * delvise treff, og det første av dem var en annen kommune – og dermed en
   * annen eiendom med samme gnr/bnr, uten at noe så galt ut.
   */
  function velgKommune(j, navn) {
    const finn = s => String(s || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('nb');
    const mal = finn(navn);
    if (!mal) return null;
    for (const k of (j && j.kommuner) || []) {
      if (!k) continue;
      // samiske og kvenske navn står i samme felt, skilt med « - »
      const navnene = [k.kommunenavnNorsk, k.kommunenavn].concat(String(k.kommunenavn || '').split(/\s+-\s+/));
      if (navnene.some(n => finn(n) === mal)) {
        const nr = k.kommunenummer || k.kommunenr;
        if (nr) return String(nr);
      }
    }
    return null;
  }

  async function hentKommunenummer(navn) {
    const j = await hent('https://ws.geonorge.no/kommuneinfo/v1/sok?knavn=' + encodeURIComponent(navn), {}, 'Geonorge (kommuner)');
    return velgKommune(j, navn);
  }

  async function hentEiendom(knr, gnr, bnr) {
    const url = 'https://ws.geonorge.no/eiendom/v1/geokoding?kommunenummer=' + encodeURIComponent(knr) +
      '&gardsnummer=' + encodeURIComponent(gnr) + '&bruksnummer=' + encodeURIComponent(bnr) +
      '&omrade=true&utkoordsys=4326';
    return lesEiendom(await hent(url, {}, 'Geonorge (eiendom)'));
  }

  async function hentVeger(b) {
    let url = 'https://nvdbapiles.atlas.vegvesen.no/vegnett/api/v4/veglenkesekvenser/segmentert?kartutsnitt=' +
      [b.minLon, b.minLat, b.maxLon, b.maxLat].join(',') + '&srid=4326&antall=1000';
    const alle = [];
    for (let side = 0; url && side < 50; side++) {
      const j = await hent(url, { headers: { 'X-Client': 'massekalk' } }, 'Vegvesenet (NVDB)');
      alle.push(...lesNvdb(j));
      const m = (j && j.metadata) || {};
      const neste = m.neste && m.neste.href;
      url = neste && m.returnert >= m['sidestørrelse'] ? neste : null;
    }
    return alle;
  }

  /*
   * RESERVETJENERE FOR BYGNINGENE.
   * Hovedtjeneren til Overpass var nede eller svarte etter 40 s en hel dag
   * (2026-11-25), og da hadde C bare vegene å gå på – som oftest «Fant ikke».
   * Nå spørres tjenerne forskjøvet: neste startes om den forrige ikke har
   * svart innen FORSKYVNING_MS, og første gyldige svar vinner. De andre
   * avbrytes. Alle får bare utsnittet (bbox), aldri noe fra tegningen.
   * Sjekket fra en nettleser 2026-11-26: alle svarer med CORS «*».
   */
  const OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'
  ];
  const FORSKYVNING_MS = 6000;

  async function hentBygningerFra(url, q, signal, ms) {
    const j = await hent(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(q),
      signal
    }, 'Overpass (bygninger)', ms);
    if (j && j.remark && !(j.elements && j.elements.length)) {
      throw new Error('Overpass (bygninger) ga ikke fullt svar: ' + j.remark);
    }
    return lesOverpass(j);
  }

  /** `valg` er for prøvene: `{ tjenere, forskyvning, ms }`. */
  function hentBygninger(b, valg) {
    const v = valg || {};
    const tjenere = v.tjenere || OVERPASS;
    const forskyvning = v.forskyvning != null ? v.forskyvning : FORSKYVNING_MS;
    const q = '[out:json][timeout:25];way["building"](' + [b.minLat, b.minLon, b.maxLat, b.maxLon].join(',') + ');out geom;';
    return new Promise((loes, avvis) => {
      const kontroller = [], timere = [];
      let ferdig = false, feilet = 0, startet = 0, sisteFeil = null;
      const avslutt = () => { ferdig = true; timere.forEach(clearTimeout); kontroller.forEach(k => k.abort()); };
      // bare den neste i rekka kan startes – en tidtaker og en rask feil
      // kan begge prøve å starte samme tjener
      const start = i => {
        if (ferdig || i >= tjenere.length || i !== startet) return;
        startet++;
        const ac = new AbortController();
        kontroller.push(ac);
        // svarer ikke denne innen forskyvningen, spørres neste samtidig
        timere.push(setTimeout(() => start(i + 1), forskyvning));
        hentBygningerFra(tjenere[i], q, ac.signal, v.ms).then(linjer => {
          if (ferdig) return;
          avslutt();
          loes(linjer);
        }, e => {
          if (ferdig) return;
          feilet++;
          sisteFeil = e;
          // feilet den raskt, er det ingen grunn til å vente på forskyvningen
          start(i + 1);
          if (feilet >= tjenere.length) {
            avslutt();
            avvis(new Error('Ingen av Overpass-tjenerne svarte (' + (sisteFeil && sisteFeil.message) + ')'));
          }
        });
      };
      start(0);
    });
  }

  return { lesNvdb, lesOverpass, lesEiendom, sokeomrade, velgKommune, hentKommunenummer, hentEiendom, hentVeger, hentBygninger, OVERPASS, _hent: hent };
})();

if (typeof module !== 'undefined') module.exports = TegningKart;
