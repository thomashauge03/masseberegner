'use strict';
/**
 * Tegning som underlag, modus C: matcheren (ren regning, ingen DOM, går i en worker).
 *
 * Tegningens egne kartlag (husomriss og vegsenterlinjer) er gjort om til punkter,
 * og de matches mot åpne kartdata (OSM-bygg og NVDB-veger) som er rasterisert til
 * et avstandskart.
 *
 * Rutenett = {x0, y0, celle, b, h, data:Float32Array}
 *   celle (i, j) dekker planpunktet (x0 + i·celle, y0 + j·celle), data[j·b + i].
 *
 * Plassering av arkets midtpunkt (e, n, theta), theta i radianer mot klokka:
 *   et tegningspunkt (x, y) havner i (e + x·cosθ − y·sinθ, n + x·sinθ + y·cosθ).
 *
 * Poengene for en plassering er snittet av min(avstand, klipp) over punktene; lavt er godt.
 */
const TegningMatch = (function () {
  /*
   * Startverdiene fra planen, prøvd mot test/tegningprove.js del 3. Tallene står, men
   * mot en ekte tegning ble «Usikker»-regelen strammet inn (se «bue» under og sok)
   * (tallene skrives ut når prøvene kjøres):
   *  - god 1,0:     byen (12 hus, 3 veger) ender på beste ≈ 0,15, også vridd 0,437° og rotert 90°.
   *  - usikker 2,5: tilfeldige punkter (1500 stk., frø 7) gir beste ≈ 4,55 > 2,5, altså «Fant ikke».
   *  - skille 1,5:  byen har nestBeste ≈ 1,6 (beste flytting minst 3 m unna; forhold ≈ 10,
   *                 med 1 m-finkart ≈ 5,7) og blir «God». Identiske hus med 30 m mellomrom,
   *                 tvillinger 12 m fra hverandre og et symmetrisk hus med fire veier gir
   *                 nestBeste ≈ beste (forhold 1–1,3), altså «Usikker».
   *                 Over god (1,0) krever «Usikker» også skillet: en bue som ikke finnes i
   *                 kartet, mot rette veger gir beste ≈ nestBeste ≈ 1,5, og det er «Fant ikke».
   *  - minPunkter 200: prøven med 199 perfekte punkter gir «Fant ikke».
   *  - klipp 5:     urørt; tilfeldige punkter ender nær taket (4,55 av 5).
   */
  const KVALITET = { god: 1.0, usikker: 2.5, skille: 1.5, minPunkter: 200, klipp: 5 };

  // I skille-regelen regnes beste som minst dette (m). Ellers gir to perfekte treff
  // (beste = nestBeste = 0) «God», siden 0 ≥ 1,5·0. Prøven med identiske hus treffer
  // nøyaktig dette tilfellet, og uten gulvet blir den «God».
  const SKILLE_GULV = 0.05;
  const GRAD = Math.PI / 180;
  const UENDELIG = 1e20;

  // Søkets trinn (fra planen)
  const GROV_MAKS_PUNKTER = 300;
  const GROV_VINKELSTEG = 0.25 * GRAD, GROV_VINKLER = 4;       // theta0 ± 1°
  // Kandidatene skilles ved lokale bunner, ikke ved 15 m som i planen: en tvilling 12 m unna
  // må kunne bli rival (gjennomgangen av Task 3, I2).
  const KANDIDATER = 5;
  const BASSENG = 3, RIVAL_RADIUS = 15;                         // m: vinnerens egen bunn, rivalsøk
  const MIDDELS_CELLE = 1, MIDDELS_RADIUS = 8;                  // m
  const MIDDELS_VINKELSTEG = 0.05 * GRAD, MIDDELS_VINKLER = 5;  // ± ett grovt vinkelsteg
  const FIN_STEG = 0.25, FIN_RADIUS = 2;                        // m
  const FIN_VINKELSTEG = 0.01 * GRAD, FIN_VINKLER = 5;          // ± ett middels vinkelsteg
  const FIN_OMGANGER = 4;                                       // nytt finsøk når treffet er på kanten
  const FIN_MAKS_PUNKTER = 2000;                                // middels og fint trinn

  function nyttRutenett(x0, y0, celle, b, h) {
    return { x0, y0, celle, b, h, data: new Float32Array(b * h) };
  }

  /** Strekene som 1 i et rutenett (Bresenham), 0 ellers. */
  function tegnLinjer(linjer, bbox, celle) {
    const b = Math.floor((bbox.maxE - bbox.minE) / celle + 1e-9) + 1;
    const h = Math.floor((bbox.maxN - bbox.minN) / celle + 1e-9) + 1;
    const r = nyttRutenett(bbox.minE, bbox.minN, celle, b, h);
    const d = r.data;
    for (const linje of linjer || []) {
      for (let k = 0; k + 1 < linje.length; k++) {
        let x = Math.round((linje[k].e - r.x0) / celle), y = Math.round((linje[k].n - r.y0) / celle);
        const x1 = Math.round((linje[k + 1].e - r.x0) / celle), y1 = Math.round((linje[k + 1].n - r.y0) / celle);
        const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y);
        const sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
        let feil = dx + dy;
        for (;;) {
          if (x >= 0 && y >= 0 && x < b && y < h) d[y * b + x] = 1;
          if (x === x1 && y === y1) break;
          const f2 = 2 * feil;
          if (f2 >= dy) { feil += dy; x += sx; }
          if (f2 <= dx) { feil += dx; y += sy; }
        }
      }
      if (linje.length === 1) {
        const x = Math.round((linje[0].e - r.x0) / celle), y = Math.round((linje[0].n - r.y0) / celle);
        if (x >= 0 && y >= 0 && x < b && y < h) d[y * b + x] = 1;
      }
    }
    return r;
  }

  // Felzenszwalb–Huttenlocher: nedre omhylling av parabler, kvadrerte avstander
  function edt1d(f, n, d, v, z) {
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const t = q - v[k];
      d[q] = t * t + f[v[k]];
    }
  }

  /**
   * Avstand i meter til nærmeste 1-celle (eksakt EDT).
   * Minne: bare ett nytt kart på størrelse med inndataene (Float32). Kvadratavstandene
   * mellom de to passene ligger i utkartet selv; arbeidsrekkene er én rad eller kolonne lange.
   */
  function avstandskart(rutenett) {
    const { b, h, celle } = rutenett;
    const src = rutenett.data;
    const ut = nyttRutenett(rutenett.x0, rutenett.y0, celle, b, h);
    const u = ut.data;
    const n = Math.max(b, h);
    const f = new Float64Array(n), d = new Float64Array(n);
    const v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let i = 0; i < b; i++) {          // kolonnene, fra inndataene
      for (let j = 0; j < h; j++) f[j] = src[j * b + i] > 0.5 ? 0 : UENDELIG;
      edt1d(f, h, d, v, z);
      for (let j = 0; j < h; j++) u[j * b + i] = d[j];
    }
    for (let j = 0; j < h; j++) {          // radene, i utkartet
      const o = j * b;
      for (let i = 0; i < b; i++) f[i] = u[o + i];
      edt1d(f, b, d, v, z);
      for (let i = 0; i < b; i++) u[o + i] = Math.sqrt(d[i]) * celle;
    }
    return ut;
  }

  // Finkartets celle: 0,5 m når lengste side i bbox er høyst 1200 m, ellers 1 m (minne i workeren)
  const FIN_CELLE_GRENSE = 1200;
  function finCelle(bbox) {
    return Math.max(bbox.maxE - bbox.minE, bbox.maxN - bbox.minN) <= FIN_CELLE_GRENSE ? 0.5 : 1;
  }

  /**
   * Det workeren gjør: kart → avstandskart → søk. Inndataene til avstandskartet slippes
   * så snart avstandskartet er laget, så toppen er to kart på finkartets størrelse.
   */
  function kjor(m) {
    const celle = finCelle(m.bbox);
    let raster = tegnLinjer(m.linjer, m.bbox, celle);
    const fin = avstandskart(raster);
    raster = null;
    let grovRaster = tegnLinjer(m.linjer, m.bbox, 4);
    const grovt = avstandskart(grovRaster);
    grovRaster = null;
    return sok({
      punkter: m.punkter, avstand: fin, grovt,
      senter: m.senter, radius: m.radius, theta0: m.theta0, fireVeier: m.fireVeier
    });
  }

  /*
   * Grovere kart for søket: minste avstand innenfor hver grove celle, kappet ved klipp.
   * Grov celle (I, J) dekker (x0 + I·C, y0 + J·C), som i finkartet.
   */
  function slaaSammen(kart, C, klipp) {
    const c = kart.celle;
    if (Math.abs(c - C) < 1e-9) {
      const ut = nyttRutenett(kart.x0, kart.y0, c, kart.b, kart.h);
      for (let i = 0; i < ut.data.length; i++) ut.data[i] = Math.min(kart.data[i], klipp);
      return ut;
    }
    const B = Math.round((kart.b - 1) * c / C) + 1, H = Math.round((kart.h - 1) * c / C) + 1;
    const ut = nyttRutenett(kart.x0, kart.y0, C, B, H);
    const u = ut.data;
    u.fill(klipp);
    const kol = new Int32Array(kart.b);
    for (let i = 0; i < kart.b; i++) kol[i] = Math.min(B - 1, Math.round(i * c / C));
    for (let j = 0; j < kart.h; j++) {
      const o = Math.min(H - 1, Math.round(j * c / C)) * B, s = j * kart.b;
      for (let i = 0; i < kart.b; i++) {
        const val = kart.data[s + i], t = o + kol[i];
        if (val < u[t]) u[t] = val;
      }
    }
    return ut;
  }

  // Høyst maks punkter, trukket jevnt
  function trekk(punkter, maks) {
    const n = punkter.length, m = Math.min(n, maks);
    const xs = new Float64Array(m), ys = new Float64Array(m);
    const steg = n / m;
    for (let k = 0; k < m; k++) {
      const p = punkter[Math.floor(k * steg)];
      xs[k] = p.x; ys[k] = p.y;
    }
    return { xs, ys, n: m };
  }

  /*
   * Søk i et rutenett av flyttinger med steg lik kartets celle, nærmeste celle.
   * Flytting (i, j) legger arkets midtpunkt i (e0 + i·C, n0 + j·C).
   * Gir beste poengsum per flytting over vinklene, og hvilken vinkel.
   */
  function rutesok(kart, pkt, vinkler, e0, n0, nx, ny, klipp) {
    const { b, h, celle: C, x0, y0, data: D } = kart;
    const N = nx * ny, np = pkt.n, xs = pkt.xs, ys = pkt.ys;
    const sum = new Float32Array(N), best = new Float32Array(N).fill(Infinity);
    const bestV = new Int16Array(N);
    for (let a = 0; a < vinkler.length; a++) {
      const c = Math.cos(vinkler[a]), s = Math.sin(vinkler[a]);
      sum.fill(0);
      for (let k = 0; k < np; k++) {
        const ix0 = Math.floor((e0 + xs[k] * c - ys[k] * s - x0) / C + 0.5);
        const iy0 = Math.floor((n0 + xs[k] * s + ys[k] * c - y0) / C + 0.5);
        let i0 = -ix0, i1 = b - ix0;
        if (i0 < 0) i0 = 0;
        if (i1 > nx) i1 = nx;
        if (i1 < i0) i1 = i0;
        for (let j = 0; j < ny; j++) {
          const rad = iy0 + j, base = j * nx;
          if (rad < 0 || rad >= h) {
            for (let i = 0; i < nx; i++) sum[base + i] += klipp;
            continue;
          }
          const off = rad * b + ix0;
          for (let i = 0; i < i0; i++) sum[base + i] += klipp;
          for (let i = i0; i < i1; i++) sum[base + i] += D[off + i];
          for (let i = i1; i < nx; i++) sum[base + i] += klipp;
        }
      }
      for (let p = 0; p < N; p++) {
        if (sum[p] < best[p]) { best[p] = sum[p]; bestV[p] = a; }
      }
    }
    for (let p = 0; p < N; p++) best[p] /= np;
    return { best, bestV };
  }

  /*
   * Som rutesok, men bilineært i finkartet og med steg på k hele celler. Fordi steget er
   * et helt antall celler, er vektene for hvert punkt de samme for alle flyttingene.
   * Flytting (i, j) legger arkets midtpunkt i (e0 + i·k·celle, n0 + j·k·celle).
   */
  function rutesokBilin(kart, k, pkt, vinkler, e0, n0, nx, ny, klipp) {
    const { b, h, celle: C, x0, y0, data: D } = kart;
    const N = nx * ny, np = pkt.n, xs = pkt.xs, ys = pkt.ys;
    const sum = new Float32Array(N), best = new Float32Array(N).fill(Infinity);
    const bestV = new Int16Array(N);
    for (let a = 0; a < vinkler.length; a++) {
      const c = Math.cos(vinkler[a]), s = Math.sin(vinkler[a]);
      sum.fill(0);
      for (let q = 0; q < np; q++) {
        const fx = (e0 + xs[q] * c - ys[q] * s - x0) / C, fy = (n0 + xs[q] * s + ys[q] * c - y0) / C;
        const ix0 = Math.floor(fx), iy0 = Math.floor(fy);
        const tx = fx - ix0, ty = fy - iy0;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        let i0 = Math.ceil(-ix0 / k), i1 = Math.floor((b - 2 - ix0) / k) + 1;
        if (i0 < 0) i0 = 0;
        if (i1 > nx) i1 = nx;
        if (i1 < i0) i1 = i0;
        for (let j = 0; j < ny; j++) {
          const rad = iy0 + j * k, base = j * nx;
          if (rad < 0 || rad >= h - 1) {
            for (let i = 0; i < nx; i++) sum[base + i] += klipp;
            continue;
          }
          let o = rad * b + ix0 + i0 * k;
          for (let i = 0; i < i0; i++) sum[base + i] += klipp;
          for (let i = i0; i < i1; i++, o += k) {
            const d = w00 * D[o] + w10 * D[o + 1] + w01 * D[o + b] + w11 * D[o + b + 1];
            sum[base + i] += d < klipp ? d : klipp;
          }
          for (let i = i1; i < nx; i++) sum[base + i] += klipp;
        }
      }
      for (let p = 0; p < N; p++) {
        if (sum[p] < best[p]) { best[p] = sum[p]; bestV[p] = a; }
      }
    }
    for (let p = 0; p < N; p++) best[p] /= np;
    return { best, bestV };
  }

  /*
   * Finsøk rundt (e, n, theta): flytting innenfor ±radius i steg på steg meter, og vinklene.
   * Steget er en brøkdel av cellen, så søket deles i del × del forskjøvne rutenett med
   * steg lik én celle, og hvert av dem går gjennom rutesokBilin.
   */
  function finsok(kart, pkt, e, n, vinkler, radius, steg, klipp) {
    const C = kart.celle, del = Math.max(1, Math.round(C / steg)), st = C / del;
    const m = Math.round(radius / st);           // flyttinger -m..m i steg st
    let beste = { e, n, theta: vinkler[0], poeng: Infinity };
    for (let dy = 0; dy < del; dy++) {
      for (let dx = 0; dx < del; dx++) {
        // Flyttinger -m + dx + del·i, så lenge de er ≤ m
        const nx = Math.floor((2 * m - dx) / del) + 1, ny = Math.floor((2 * m - dy) / del) + 1;
        if (nx <= 0 || ny <= 0) continue;
        const e0 = e + (-m + dx) * st, n0 = n + (-m + dy) * st;
        const r = rutesokBilin(kart, 1, pkt, vinkler, e0, n0, nx, ny, klipp);
        for (let p = 0; p < nx * ny; p++) {
          if (r.best[p] < beste.poeng) {
            beste = { e: e0 + (p % nx) * C, n: n0 + Math.floor(p / nx) * C, theta: vinkler[r.bestV[p]], poeng: r.best[p] };
          }
        }
      }
    }
    return beste;
  }

  function normVinkel(t) {
    t = t % (2 * Math.PI);
    if (t > Math.PI) t -= 2 * Math.PI;
    if (t <= -Math.PI) t += 2 * Math.PI;
    return t;
  }

  /**
   * Finn plasseringen av tegningen i avstandskartet.
   * o = {punkter, avstand, senter:{e,n}, radius, theta0, fireVeier, grovt?}
   * grovt (valgfritt) er et ferdig grovt avstandskart; brukes når cellen passer.
   */
  function sok(o) {
    const K = KVALITET, klipp = K.klipp;
    const alle = o.punkter || [];
    const theta0 = o.theta0 || 0, radius = Math.max(0, o.radius || 0);
    const senter = o.senter, avstand = o.avstand;
    if (!alle.length) {
      return { e: senter.e, n: senter.n, theta: normVinkel(theta0), beste: klipp, nestBeste: klipp, kvalitet: 'Fant ikke' };
    }

    // 1. Grovt
    const C = Math.max(4, Math.ceil(2 * radius / 200));
    const grovKart = slaaSammen(o.grovt && Math.abs(o.grovt.celle - C) < 1e-9 ? o.grovt : avstand, C, klipp);
    const fjerdedeler = o.fireVeier ? [0, 1, 2, 3] : [0];
    const halv = Math.ceil(radius / C), nx = 2 * halv + 1, N = nx * nx;
    const e0 = senter.e - halv * C, n0 = senter.n - halv * C;
    // Ett poengfelt per kvarte omdreining, og et samlet felt (beste over alle)
    const pktGrov = trekk(alle, GROV_MAKS_PUNKTER);
    const felt = fjerdedeler.map(q => {
      const v = [];
      for (let k = -GROV_VINKLER; k <= GROV_VINKLER; k++) v.push(theta0 + q * Math.PI / 2 + k * GROV_VINKELSTEG);
      const r = rutesok(grovKart, pktGrov, v, e0, n0, nx, nx, klipp);
      return { best: r.best, bestV: r.bestV, vinkler: v, midt: theta0 + q * Math.PI / 2 };
    });
    const samlet = new Float32Array(N), samletQ = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      samlet[p] = felt[0].best[p];
      for (let q = 1; q < felt.length; q++) if (felt[q].best[p] < samlet[p]) { samlet[p] = felt[q].best[p]; samletQ[p] = q; }
    }

    // Kandidater: de 5 beste lokale bunnene i det samlede feltet. Bunner i naboceller
    // (nærmere enn 1,5 celle) er samme bunn. Ellers fyller skråningene rundt det riktige
    // treffet alle plassene. Finnes det for få bunner, fylles det på med de beste av resten.
    // Med fire veier får i tillegg hver kvarte omdreining sin beste flytting som kandidat,
    // så en tegning som passer like godt snudd (et symmetrisk hus) møter sin egen rival,
    // uansett hvor langt unna den ligger.
    const erBunn = (gb, p) => {
      const i = p % nx, j = (p - i) / nx;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj;
          if ((di || dj) && ii >= 0 && jj >= 0 && ii < nx && jj < nx && gb[jj * nx + ii] < gb[p]) return false;
        }
      }
      return true;
    };
    const kandidater = [];
    const leggTil = (p, q) => {
      const e = e0 + (p % nx) * C, n = n0 + Math.floor(p / nx) * C;
      if (kandidater.some(k => k.q === q && Math.hypot(k.e - e, k.n - n) < 1.5 * C)) return false;
      const fq = felt[q];
      kandidater.push({ e, n, q, theta: fq.vinkler[fq.bestV[p]], midt: fq.midt, poeng: Infinity });
      return true;
    };
    const rekke = new Uint32Array(N);
    for (let p = 0; p < N; p++) rekke[p] = p;
    rekke.sort((a, b) => samlet[a] - samlet[b]);
    let antall = 0;
    for (const bareBunner of [true, false]) {
      for (let r = 0; r < N && antall < KANDIDATER; r++) {
        const p = rekke[r];
        if (bareBunner && !erBunn(samlet, p)) continue;
        if (leggTil(p, samletQ[p])) antall++;
      }
    }
    if (felt.length > 1) {
      for (let q = 0; q < felt.length; q++) {
        let bp = 0;
        for (let p = 1; p < N; p++) if (felt[q].best[p] < felt[q].best[bp]) bp = p;
        leggTil(bp, q);
      }
    }

    // 2. Middels: 1 m celle innenfor ±8 m, vinkelsteg 0,05° over hele vinkelvinduet
    //    (theta0 ± 1° rundt kandidatens kvarte omdreining). Det grove kartet skiller
    //    ikke vinkler for små tegninger, så vinduet kan ikke snevres inn rundt den grove vinkelen.
    //    Steget er 1 m, men oppslaget er bilineært i finkartet: et sammenslått 1 m-kart
    //    (minste avstand per celle) gir likt for vinkler som flytter punktene under en halv
    //    meter, og da blir vinkelen tilfeldig.
    const fin = trekk(alle, FIN_MAKS_PUNKTER);
    const mk = Math.max(1, Math.round(MIDDELS_CELLE / avstand.celle)), mc = mk * avstand.celle;
    const mh = Math.round(MIDDELS_RADIUS / mc), mn = 2 * mh + 1;
    //    Vinkelen tas i to omganger for å spare tid: først hele vinduet i grove steg (0,25°),
    //    så ± ett grovt steg rundt den beste i steg på 0,05°.
    const me0 = kd => kd.e - mh * mc, mn0 = kd => kd.n - mh * mc;
    const midtsok = (kd, mv) => {
      const m = rutesokBilin(avstand, mk, fin, mv, me0(kd), mn0(kd), mn, mn, klipp);
      let bp = 0;
      for (let p = 1; p < m.best.length; p++) if (m.best[p] < m.best[bp]) bp = p;
      return { e: me0(kd) + (bp % mn) * mc, n: mn0(kd) + Math.floor(bp / mn) * mc, theta: mv[m.bestV[bp]] };
    };
    for (const kd of kandidater) {
      const grovV = [];
      for (let k = -GROV_VINKLER; k <= GROV_VINKLER; k++) grovV.push(kd.midt + k * GROV_VINKELSTEG);
      const t1 = midtsok(kd, grovV).theta;
      const mv = [];
      for (let k = -MIDDELS_VINKLER; k <= MIDDELS_VINKLER; k++) mv.push(t1 + k * MIDDELS_VINKELSTEG);
      Object.assign(kd, midtsok(kd, mv));

      // 3. Fint: i finkartet (0,5 m, eller 1 m for store områder), steg 0,25 m innenfor ±2 m.
      //    Alle kandidatene finsøkes,
      //    så beste og nestBeste regnes likt og kan sammenlignes.
      //    Middels-trinnet står på et 1 m-rutenett, og da kan vinkelen bomme med et steg
      //    eller to. Lander det beste på kanten av vinduet (vinkel eller flytting),
      //    sentreres vinduet der og søket gjentas, høyst FIN_OMGANGER ganger.
      for (let omgang = 0; omgang < FIN_OMGANGER; omgang++) {
        const fv = [];
        for (let a = -FIN_VINKLER; a <= FIN_VINKLER; a++) fv.push(kd.theta + a * FIN_VINKELSTEG);
        const f = finsok(avstand, fin, kd.e, kd.n, fv, FIN_RADIUS, FIN_STEG, klipp);
        const kant = f.theta === fv[0] || f.theta === fv[fv.length - 1] ||
          Math.abs(f.e - kd.e) > FIN_RADIUS - 1e-6 || Math.abs(f.n - kd.n) > FIN_RADIUS - 1e-6;
        const bedre = f.poeng < kd.poeng;
        if (bedre) { kd.e = f.e; kd.n = f.n; kd.theta = f.theta; kd.poeng = f.poeng; }
        if (!kant || !bedre) break;
      }
    }

    kandidater.sort((a, b) => a.poeng - b.poeng);
    const vinner = kandidater[0];
    // nestBeste: det beste som ligger utenfor vinnerens egen bunn, det vil si
    //  - andre kandidater som er en annen kvart omdreining, eller ligger minst BASSENG m unna
    //    (kandidater som har vandret inn i vinnerens treff teller ikke);
    //  - alle flyttinger minst BASSENG m fra vinneren innenfor ±RIVAL_RADIUS (minst 2 grove
    //    celler), i 1 m steg og vinnerens vinkel ± 0,25°. Det fanger en tvilling som er for
    //    nær til å bli egen kandidat, og en tegning som kan gli langs seg selv (bare én
    //    rett veg). «Ingen rival funnet» finnes dermed ikke: det beste utenfor bunnen teller.
    let nest = Infinity;
    for (let k = 1; k < kandidater.length; k++) {
      const kd = kandidater[k];
      if (kd.q !== vinner.q || Math.hypot(kd.e - vinner.e, kd.n - vinner.n) >= BASSENG) nest = Math.min(nest, kd.poeng);
    }
    {
      const rh = Math.ceil(Math.max(RIVAL_RADIUS, 2 * C) / mc), rn = 2 * rh + 1;
      const rv = [];
      for (let k = -MIDDELS_VINKLER; k <= MIDDELS_VINKLER; k++) rv.push(vinner.theta + k * MIDDELS_VINKELSTEG);
      const s = rutesokBilin(avstand, mk, fin, rv, vinner.e - rh * mc, vinner.n - rh * mc, rn, rn, klipp);
      for (let p = 0; p < rn * rn; p++) {
        const dx = (p % rn - rh) * mc, dy = (Math.floor(p / rn) - rh) * mc;
        if (Math.hypot(dx, dy) >= BASSENG && s.best[p] < nest) nest = s.best[p];
      }
    }
    if (!(nest < klipp)) nest = klipp;
    const beste = vinner.poeng;
    let kvalitet;
    if (alle.length < K.minPunkter) kvalitet = 'Fant ikke';
    else if (beste <= K.god && nest >= K.skille * Math.max(beste, SKILLE_GULV)) kvalitet = 'God';
    // «Usikker» flytter tegningen. Det krever enten et godt treff (som kan ha en tvilling)
    // eller et treff som skiller seg ut. Middels treff og en like god rival er et myntkast:
    // en veg som ikke finnes i kartdataene, glir langs en annen veg og passer like dårlig
    // overalt. På en ekte tegning flyttet det arket langt bort og snudde det.
    else if (beste <= K.usikker && (beste <= K.god || nest >= K.skille * beste)) kvalitet = 'Usikker';
    else kvalitet = 'Fant ikke';
    return { e: vinner.e, n: vinner.n, theta: normVinkel(vinner.theta), beste, nestBeste: nest, kvalitet };
  }

  return { KVALITET, tegnLinjer, avstandskart, sok, finCelle, kjor };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TegningMatch;
