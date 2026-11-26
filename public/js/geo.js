'use strict';
/**
 * Koordinatregning.
 *
 * Kartverket sine terrengdata ligger i ETRS89 / UTM (EPSG:25832, 25833, 25835).
 * Leaflet jobber i grader (lat/lon). Her ligger fram- og tilbaketransformasjon
 * med Krüger-rekker, som er nøyaktig til noen få millimeter innenfor en UTM-sone
 * - langt bedre enn de +/- 10 cm terrengmodellen selv har.
 *
 * I tillegg regnes malestokkfaktoren, slik at lengder kan gjøres om fra
 * kartplanet (UTM) til virkelige lengder pa bakken.
 */

const Geo = (() => {
  const a = 6378137.0;              // GRS80 store halvakse
  const f = 1 / 298.257222101;      // GRS80 flattrykning
  const k0 = 0.9996;                // UTM malestokk pa midtmeridianen
  const e2 = f * (2 - f);
  const n = f / (2 - f);

  const A_rekt = a / (1 + n) * (1 + n * n / 4 + Math.pow(n, 4) / 64);

  const n2 = n * n, n3 = n2 * n, n4 = n3 * n;

  // Krüger-rekker til fjerde orden - gir under 0,1 mm feil innenfor en UTM-sone
  const alfa = [
    n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180,
    13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440,
    61 * n3 / 240 - 103 * n4 / 140,
    49561 * n4 / 161280
  ];
  const beta = [
    n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360,
    n2 / 48 + n3 / 15 - 437 * n4 / 1440,
    17 * n3 / 480 - 37 * n4 / 840,
    4397 * n4 / 161280
  ];
  const delta = [
    2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45,
    7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45,
    56 * n3 / 15 - 136 * n4 / 35,
    4279 * n4 / 630
  ];

  const grad = Math.PI / 180;

  /**
   * Norsk sonevalg: Sør-Norge = 32, Trøndelag/Nordland/Troms = 33, Finnmark = 35.
   *
   * Grensene ligger midt mellom midtmeridianene (9, 15 og 27 grader), slik at
   * et sted alltid havner i den sonen det ligger nærmest. Det er ogsa den
   * inndelingen fylkene bruker.
   *
   * Valget avgjør ogsa OM DET FINNES DATA. De tre høydetjenestene dekker
   * ikke samme omrade - det gjør bare punkt-APIet, som regner om selv.
   * Malt pa tolv landpunkt fra Egersund til Vadsø:
   *
   *            sone 32   sone 33   sone 35
   *   Bergen      ja        ja        nei
   *   Røros       ja        ja        nei
   *   Mo i Rana   nei       ja        nei
   *   Tromsø      nei       ja        nei
   *   Alta        nei       ja        ja
   *   Vadsø       nei       ja        ja
   *
   * Sone 33 dekker hele landet. Sone 32 slutter et sted rundt Røros, og
   * sone 35 begynner først i Finnmark. Derfor ligger grensen mot 35 pa 23
   * grader og ikke pa 21, der nærmeste midtmeridian ellers ville sagt: med
   * 21 fikk et punkt i Nord-Troms sone 35, og der finnes det ingen fliser.
   * Sone 33 er det trygge svaret i tvilstilfeller.
   */
  function sone(lon) {
    if (lon < 12) return 32;
    if (lon < 23) return 33;
    return 35;
  }
  // ETRS89 / UTM: EPSG 25832, 25833, 25835
  function epsg(sonenr) { return 25800 + sonenr; }
  function soneFraEpsg(kode) { return kode - 25800; }
  function midtmeridian(sonenr) { return sonenr * 6 - 183; }

  const UTM_PARAM = (sonenr) => ({ lon0: midtmeridian(sonenr), lat0: 0, k0, x0: 500000, y0: 0 });

  /**
   * Parametrene til planprojeksjonen. UTM: midtmeridian sonenr * 6 - 183,
   * k0 0,9996, falsk øst 500 000. NTM sone N (Statens kartverk): midtmeridian
   * N + 0,5 grader, bredde-origo 58 grader, k0 1, falsk øst 100 000 og
   * falsk nord 1 000 000.
   */
  function tmParam(sys) {
    if (sys && sys.type === 'NTM') return { lon0: sys.sone + 0.5, lat0: 58, k0: 1, x0: 100000, y0: 1000000 };
    return UTM_PARAM(sys.sone);
  }

  // Konform breddegrad (xi pa midtmeridianen) for en gitt geografisk bredde
  function xiMidt(fi) {
    const sinFi = Math.sin(fi);
    const t = Math.sinh(Math.atanh(sinFi) - (2 * Math.sqrt(n) / (1 + n)) * Math.atanh((2 * Math.sqrt(n) / (1 + n)) * sinFi));
    const xi0 = Math.atan(t);
    let xi = xi0;
    for (let j = 1; j <= 4; j++) xi += alfa[j - 1] * Math.sin(2 * j * xi0);
    return xi;
  }

  /** Grader -> plankoordinater i en vilkarlig transversal Mercator. */
  function tilTm(lat, lon, p) {
    const lam0 = p.lon0 * grad;
    const fi = lat * grad;
    const lam = lon * grad - lam0;

    const sinFi = Math.sin(fi);
    const t = Math.sinh(Math.atanh(sinFi) - (2 * Math.sqrt(n) / (1 + n)) * Math.atanh((2 * Math.sqrt(n) / (1 + n)) * sinFi));
    const xi0 = Math.atan2(t, Math.cos(lam));
    const eta0 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));

    let xi = xi0, eta = eta0;
    for (let j = 1; j <= 4; j++) {
      xi += alfa[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
      eta += alfa[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
    }
    // Ved bredde-origo ulik 0 trekkes meridianbuen til origoet fra y
    const buen = p.lat0 ? xiMidt(p.lat0 * grad) : 0;
    return { x: p.x0 + p.k0 * A_rekt * eta, y: p.y0 + p.k0 * A_rekt * (xi - buen) };
  }

  /** Plankoordinater i en vilkarlig transversal Mercator -> grader. */
  function fraTm(x, y, p) {
    const buen = p.lat0 ? xiMidt(p.lat0 * grad) : 0;
    const xi0 = (y - p.y0) / (p.k0 * A_rekt) + buen;
    const eta0 = (x - p.x0) / (p.k0 * A_rekt);

    let xi = xi0, eta = eta0;
    for (let j = 1; j <= 4; j++) {
      xi -= beta[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
      eta -= beta[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
    }
    const khi = Math.asin(Math.sin(xi) / Math.cosh(eta));
    let fi = khi;
    for (let j = 1; j <= 4; j++) fi += delta[j - 1] * Math.sin(2 * j * khi);

    const lam = Math.atan2(Math.sinh(eta), Math.cos(xi));
    return { lat: fi / grad, lon: p.lon0 + lam / grad };
  }

  /** Grader -> UTM. Returnerer {x: øst, y: nord}. */
  function tilUtm(lat, lon, sonenr) { return tilTm(lat, lon, UTM_PARAM(sonenr)); }

  /** UTM -> grader. Returnerer {lat, lon}. */
  function fraUtm(x, y, sonenr) { return fraTm(x, y, UTM_PARAM(sonenr)); }

  /** Grader -> plan i valgt system ({type:'UTM'|'NTM', sone}). Returnerer {x: øst, y: nord}. */
  function tilPlan(lat, lon, sys) { return tilTm(lat, lon, tmParam(sys)); }

  /** Plan i valgt system -> grader. Returnerer {lat, lon}. */
  function fraPlan(x, y, sys) { return fraTm(x, y, tmParam(sys)); }

  /**
   * Punktmalestokk i UTM-planet. Verdi > 1 betyr at kartet strekker
   * lengdene; virkelig bakkelengde = kartlengde / k.
   */
  function malestokk(x, y, sonenr) {
    const { lat } = fraUtm(x, y, sonenr);
    const fi = lat * grad;
    const s2 = Math.sin(fi) * Math.sin(fi);
    const nu = a / Math.sqrt(1 - e2 * s2);
    const rho = a * (1 - e2) / Math.pow(1 - e2 * s2, 1.5);
    const R = Math.sqrt(nu * rho);
    const xm = (x - 500000) / k0;
    return k0 * (1 + xm * xm / (2 * R * R) + Math.pow(xm, 4) / (24 * Math.pow(R, 4)));
  }

  /**
   * Samlet faktor fra kartlengde til bakkelengde:
   *   bakke = kart * faktor
   * Tar hensyn til bade UTM-malestokken og at veien ligger over havflaten.
   */
  function bakkefaktor(x, y, sonenr, hoyde) {
    const k = malestokk(x, y, sonenr);
    const R = 6371000;
    const h = isFinite(hoyde) ? hoyde : 0;
    return (1 / k) * (1 + h / R);
  }

  return { sone, epsg, soneFraEpsg, midtmeridian, tilUtm, fraUtm, tmParam, tilPlan, fraPlan, malestokk, bakkefaktor };
})();

if (typeof module !== 'undefined') module.exports = Geo;
