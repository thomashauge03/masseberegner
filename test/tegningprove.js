'use strict';
/* Prøver for tegning som underlag: transversal Mercator med parametre (NTM). */
const Geo = require('../public/js/geo.js');
const Tegning = require('../public/js/tegning.js');
const TegningKart = require('../public/js/tegningkart.js');
const TegningPdf = require('../public/js/tegningpdf.js');

let feil = 0, ok = 0;
const fmt = v => (Math.abs(v) >= 1000 ? v.toFixed(3) : v.toPrecision(9));
function sjekk(navn, faktisk, ventet, toleranse) {
  const avvik = Math.abs(faktisk - ventet);
  if (avvik <= toleranse) { ok++; console.log(`  ok   ${navn}  (${fmt(faktisk)} ≈ ${fmt(ventet)})`); }
  else { feil++; console.log(`  FEIL ${navn}  fikk ${fmt(faktisk)}, ventet ${fmt(ventet)} (avvik ${fmt(avvik)}, grense ${toleranse})`); }
}
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}` + (detalj !== undefined ? `  — ${detalj}` : '')); }
}

console.log('\n1. Transversal Mercator og NTM');
{
  const ntm7 = { type: 'NTM', sone: 7 };
  const o = Geo.tilPlan(58, 7.5, ntm7);
  sjekk('NTM 7: origo gir øst 100000', o.x, 100000, 0.001);
  sjekk('NTM 7: origo gir nord 1000000', o.y, 1000000, 0.001);

  // Et oppdiktet, rundt punkt i NTM sone 7 (midtmeridian 7,5°)
  const t = Geo.tilPlan(59.0, 7.6, ntm7);
  const b = Geo.fraPlan(t.x, t.y, ntm7);
  sjekk('rundtur NTM 7 breddegrad', b.lat, 59.0, 1e-9);
  sjekk('rundtur NTM 7 lengdegrad', b.lon, 7.6, 1e-9);

  const u = Geo.tilPlan(59.0, 7.6, { type: 'UTM', sone: 32 });
  const u2 = Geo.tilUtm(59.0, 7.6, 32);
  sjekk('UTM 32 øst lik tilUtm', u.x, u2.x, 1e-6);
  sjekk('UTM 32 nord lik tilUtm', u.y, u2.y, 1e-6);

  // Meridiankonvergens: to punkter 100 m fra hverandre langs NTM-nord, sett i UTM 32
  const p2 = Geo.fraPlan(t.x, t.y + 100, ntm7);
  const a = Geo.tilUtm(59.0, 7.6, 32), c = Geo.tilUtm(p2.lat, p2.lon, 32);
  const vinkel = Math.abs(Math.atan2(c.x - a.x, c.y - a.y)) * 180 / Math.PI;
  // Håndregnet: konvergens ≈ Δlon · sin(bredde). NTM 7: 0,1° · sin 59° = 0,0857°.
  // UTM 32: -1,4° · sin 59° = -1,2000°. Forskjellen mellom de to nordretningene blir 1,2857°.
  sjekk('vinkel mellom NTM-nord og UTM32-nord', vinkel, 1.2857, 0.01);
  // NTM-nord mot sann nord (samme breddegrad nordover): konvergensen alene, mellom 0,05° og 0,15°
  const nord = Geo.tilPlan(59.0 + 0.001, 7.6, ntm7);
  const konv = Math.abs(Math.atan2(nord.x - t.x, nord.y - t.y)) * 180 / Math.PI;
  paastand('konvergens i NTM 7 ved (59,0; 7,6) er mellom 0,05° og 0,15°', konv > 0.05 && konv < 0.15, `vinkel ${konv}`);
}

console.log('\n2. Tegningshode og plassering');
{
  const ntm7 = { type: 'NTM', sone: 7 };
  const PT = Tegning.PT;
  const bi = Tegning.lesHode(['#Bikubeegenskaper;Oppdrag=1;Målestokk=1:200;Koordinatsystem=NTM sone 7;Hoydereferanse=NN2000#']);
  paastand('bikube: målestokk 200', bi.malestokk === 200, bi.malestokk);
  paastand('bikube: NTM sone 7', bi.sys && bi.sys.type === 'NTM' && bi.sys.sone === 7, JSON.stringify(bi.sys));
  const bi2 = Tegning.lesHode(['#Bikubeegenskaper;Oppdrag=1;M�lestokk=1:200;Koordinatsystem=NTM sone 7#']);
  paastand('bikube med ødelagt å: målestokk 200', bi2.malestokk === 200, bi2.malestokk);
  paastand('bikube med ødelagt å: NTM sone 7', bi2.sys && bi2.sys.type === 'NTM' && bi2.sys.sone === 7);

  const lo = Tegning.lesHode(['Målestokk', '1:500', 'Koordinatsystem', 'EUREF89 UTM sone 32', 'Gnr / Bnr', '12 /345', 'Oppdragsgiver', 'Eksempel kommune', 'Eksempelveien']);
  paastand('løs tekst: målestokk 500', lo.malestokk === 500, lo.malestokk);
  paastand('løs tekst: UTM 32', lo.sys && lo.sys.type === 'UTM' && lo.sys.sone === 32, JSON.stringify(lo.sys));
  paastand('løs tekst: gnr 12, bnr 345', lo.gnr === 12 && lo.bnr === 345, `${lo.gnr}/${lo.bnr}`);
  paastand('løs tekst: kommune Eksempel', lo.kommune === 'Eksempel', lo.kommune);
  paastand('løs tekst: stedsnavn har Eksempelveien', lo.stedsnavn.includes('Eksempelveien'), JSON.stringify(lo.stedsnavn));

  // Tittelfelt som tabell: overskriftene i én rad, verdiene i neste, med andre felt imellom
  // (alle verdiene er oppdiktet)
  const gb = h => `${h.gnr}/${h.bnr}`;
  const tab = Tegning.lesHode(['Laget av', 'Byggherre', 'Gnr / Bnr', 'Rådgiver:', 'Eksempel kommune', 'Plan',
    '15.03.2031', '4711', 'UTM sone 33', '1:1000', 'A3', 'XY', '12 /345', '-', 'Q 09']);
  paastand('tittelfelt som tabell: gnr 12, bnr 345', tab.gnr === 12 && tab.bnr === 345, gb(tab));
  const uten = Tegning.lesHode(['Målestokk=1:200', 'Rev', '3 /4']);
  paastand('«tall / tall» uten overskriften Gnr / Bnr gir ingen gnr', uten.gnr === null && uten.bnr === null, gb(uten));
  // Arknummeret «1/1» etter overskriften er ikke gnr/bnr; verdien etter det er det
  const ark = Tegning.lesHode(['Gnr / Bnr', 'Tegningsnr', 'Ark', 'Eksempel kommune', '1/1', '12 /345']);
  paastand('tittelfelt: arknummer 1/1 hoppes over, gnr 12, bnr 345', ark.gnr === 12 && ark.bnr === 345, gb(ark));
  // En eiendomsetikett i kartet FØR overskriften teller ikke
  const etikett = Tegning.lesHode(['6/12', 'Eksempelveien', 'Gnr / Bnr', 'Laget av', '12 /345']);
  paastand('tittelfelt: etikett før overskriften teller ikke, gnr 12, bnr 345', etikett.gnr === 12 && etikett.bnr === 345, gb(etikett));
  // Målestokk skrevet med skråstrek er ikke gnr/bnr, og da finnes ingen verdi
  const skraa = Tegning.lesHode(['Gnr / Bnr', 'Eksempel kommune', '1/200']);
  paastand('tittelfelt: målestokk 1/200 gir ingen gnr', skraa.gnr === null && skraa.bnr === null, gb(skraa));
  // To ulike par etter overskriften: gis opp, så A faller tilbake på stedsnavn
  const to = Tegning.lesHode(['Gnr / Bnr', 'Laget av', '12 /345', 'Eksempel kommune', '7/89']);
  paastand('tittelfelt: to ulike par gir ingen gnr', to.gnr === null && to.bnr === null, gb(to));
  // Samme par to ganger er ett par
  const likt = Tegning.lesHode(['Gnr / Bnr', '12 /345', 'Laget av', '12/345']);
  paastand('tittelfelt: samme par to ganger gir gnr 12, bnr 345', likt.gnr === 12 && likt.bnr === 345, gb(likt));
  // Et par langt bak overskriften (utenfor vinduet) teller ikke
  const langt = Tegning.lesHode(['Gnr / Bnr'].concat(Array(45).fill('tekst'), ['12 /345']));
  paastand('tittelfelt: et par langt bak overskriften gir ingen gnr', langt.gnr === null, gb(langt));

  // Koordinatsystemet skrevet på flere måter («sone/zone» og N bak er valgfrie)
  const sysAv = tekst => { const s = Tegning.lesHode([tekst]).sys; return s ? s.type + ' ' + s.sone : 'null'; };
  for (const [tekst, ventet] of [
    ['Koordinatsystem=NTM sone 7', 'NTM 7'],
    ['EUREF89 UTM32', 'UTM 32'],
    ['EUREF89 UTM 33', 'UTM 33'],
    ['UTM 32N', 'UTM 32'],
    ['UTM32N', 'UTM 32'],
    ['EUREF89 / UTM zone 32', 'UTM 32'],
    ['EUREF89 / UTM zone 33N', 'UTM 33'],
    ['UTM sone 33', 'UTM 33'],
    ['UTM-sone 35', 'UTM 35'],
    // breddebåndet (bokstav bak sonen)
    ['UTM sone 32V', 'UTM 32'],
    ['UTM 33W', 'UTM 33'],
    ['UTM32V', 'UTM 32'],
    ['EUREF89 UTM sone 35W', 'UTM 35'],
    ['UTM 32 Vest', 'UTM 32'],
    ['UTM 32Vest', 'null'],
    ['NTM sone 7', 'NTM 7'],
    ['NTM7', 'NTM 7'],
    ['EUREF89 NTM 10', 'NTM 10'],
    ['Koordinatsystem: EUREF89 NTM sone 23', 'NTM 23'],
    // soner som ikke finnes i Norge, og tall som ikke er en sone
    ['UTM 31', 'null'],
    ['UTM sone 34', 'null'],
    ['NTM sone 4', 'null'],
    ['NTM 31', 'null'],
    ['UTM 325', 'null'],
    ['XUTM 32', 'null'],
    ['Målestokk=1:200', 'null'],
    // en ugyldig sone først, så en gyldig: den gyldige brukes
    ['UTM 31 / UTM 32', 'UTM 32']
  ]) paastand(`koordinatsystem «${tekst}» gir ${ventet}`, sysAv(tekst) === ventet, sysAv(tekst));

  // Kommunen: flere ord foran «kommune», ledetekster tas bort (navnene er bare eksempler)
  const kommuneAv = tekster => Tegning.lesHode(tekster).kommune;
  for (const [tekster, ventet] of [
    [['Nordre Eksempel kommune'], 'Nordre Eksempel'],
    [['Oppdragsgiver', 'Nordre Eksempel kommune'], 'Nordre Eksempel'],
    [['Oppdragsgiver: Indre Prøveby kommune'], 'Indre Prøveby'],
    [['Byggherre Eksempel kommune'], 'Eksempel'],
    [['OPPDRAGSGIVER', 'NORDRE EKSEMPEL KOMMUNE'], 'NORDRE EKSEMPEL'],
    [['Tegnet for', 'Eksempel Kommune'], 'Eksempel'],
    [['Godkjent av Eksempel kommune'], 'Eksempel'],
    [['12/345', 'Eksempel kommune'], 'Eksempel'],
    [['Nord-Eksempel kommune'], 'Nord-Eksempel'],
    [['kommunen har ingen navn her'], null],
    [['Eksempel kommunegrense'], null],
    [['eksempel kommune'], null]
  ]) paastand(`kommune i ${JSON.stringify(tekster)} er ${ventet}`, kommuneAv(tekster) === ventet, kommuneAv(tekster));

  const tom = Tegning.lesHode([]);
  paastand('tomt hode gir null og tom liste', tom.malestokk === null && tom.sys === null && tom.gnr === null && tom.bnr === null && tom.kommune === null && Array.isArray(tom.stedsnavn) && tom.stedsnavn.length === 0);

  const pl0 = { sys: ntm7, uc: 100, vc: 50, e0: 1000, n0: 2000, s: PT * 200, theta: 0.4, vridd: false };
  const e = Tegning.planFraArk(pl0, 30, 20), u = Tegning.arkFraPlan(pl0, e.e, e.n);
  sjekk('rundtur ark-plan-ark u', u.u, 30, 1e-6);
  sjekk('rundtur ark-plan-ark v', u.v, 20, 1e-6);

  const ny = Tegning.nyPlassering(ntm7, 200, 3370, 2384, 1000, 2000);
  const h = Tegning.planFraArk(ny, 0, 0);
  sjekk('nyPlassering: hjørne (0,0) vest', 1000 - h.e, 3370 / 2 * PT * 200, 1e-6);
  sjekk('nyPlassering: hjørne (0,0) nord', h.n - 2000, 2384 / 2 * PT * 200, 1e-6);

  const fasit = { sys: ntm7, uc: 1685, vc: 1192, e0: 5000, n0: 7000, s: PT * 200, theta: 0.01, vridd: true };
  const a1 = { u: 300, v: 400 }, a2 = { u: 2900, v: 1900 };
  const q1 = Tegning.planFraArk(fasit, a1.u, a1.v), q2 = Tegning.planFraArk(fasit, a2.u, a2.v);
  const start = Tegning.nyPlassering(ntm7, 200, 3370, 2384, 0, 0);
  const r = Tegning.fraToPunkt(start, a1, a2, q1, q2, 200);
  sjekk('fraToPunkt: s', r.pl.s, fasit.s, 1e-9);
  sjekk('fraToPunkt: theta', r.pl.theta, fasit.theta, 1e-9);
  sjekk('fraToPunkt: e0', r.pl.e0, fasit.e0, 1e-6);
  sjekk('fraToPunkt: n0', r.pl.n0, fasit.n0, 1e-6);
  paastand('fraToPunkt: uc, vc og sys beholdes', r.pl.uc === start.uc && r.pl.vc === start.vc && r.pl.sys === start.sys);
  paastand('fraToPunkt: ingen advarsel ved riktig skala', r.advarsel === null, r.advarsel);

  const skalert = Object.assign({}, fasit, { s: PT * 207 });
  const b1 = Tegning.planFraArk(skalert, a1.u, a1.v), b2 = Tegning.planFraArk(skalert, a2.u, a2.v);
  const r207 = Tegning.fraToPunkt(start, a1, a2, b1, b2, 200);
  paastand('fraToPunkt 1:207 gir advarsel', r207.advarsel === 'Punktene gir 1:207, tegningen sier 1:200 – sjekk punktene', r207.advarsel);
  const s203 = Object.assign({}, fasit, { s: PT * 203 });
  const c1 = Tegning.planFraArk(s203, a1.u, a1.v), c2 = Tegning.planFraArk(s203, a2.u, a2.v);
  paastand('fraToPunkt 1:203 gir ingen advarsel', Tegning.fraToPunkt(start, a1, a2, c1, c2, 200).advarsel === null);
  paastand('fraToPunkt uten målestokk gir ingen advarsel', Tegning.fraToPunkt(start, a1, a2, b1, b2, null).advarsel === null);

  // for tette punkter: under 1 mm på papiret, eller under 0,1 m i kartet
  const mm = 72 / 25.4;
  paastand('forTett: samme arkpunkt to ganger er for tett', Tegning.forTett({ u: 10, v: 10 }, { u: 10, v: 10 }, { e: 0, n: 0 }, { e: 50, n: 0 }) === true);
  paastand('forTett: 0,5 mm på arket er for tett', Tegning.forTett({ u: 10, v: 10 }, { u: 10 + 0.5 * mm, v: 10 }, { e: 0, n: 0 }, { e: 50, n: 0 }) === true);
  paastand('forTett: samme kartpunkt to ganger er for tett', Tegning.forTett({ u: 10, v: 10 }, { u: 500, v: 10 }, { e: 5, n: 5 }, { e: 5.05, n: 5 }) === true);
  paastand('forTett: to punkter langt fra hverandre er greit', Tegning.forTett({ u: 10, v: 10 }, { u: 500, v: 300 }, { e: 0, n: 0 }, { e: 50, n: 20 }) === false);
  paastand('forTett: 2 mm på arket og 1 m i kartet er greit', Tegning.forTett({ u: 10, v: 10 }, { u: 10 + 2 * mm, v: 10 }, { e: 0, n: 0 }, { e: 1, n: 0 }) === false);

  const f = Tegning.flytt(ny, 10, -5), v = Tegning.vri(ny, 0.1);
  sjekk('flytt: e0', f.e0, ny.e0 + 10, 1e-9);
  sjekk('flytt: n0', f.n0, ny.n0 - 5, 1e-9);
  paastand('vri: theta og vridd', Math.abs(v.theta - 0.1) < 1e-12 && v.vridd === true && ny.vridd === false);
  const hj = Tegning.hjorner(Tegning.nyPlassering(ntm7, 200, 3370, 2384, 100000, 1000000), 3370, 2384);
  paastand('hjorner: fire hjørner med lat/lon, øverst venstre først', hj.length === 4 && hj[0].lat > hj[3].lat && hj[0].lon < hj[1].lon && isFinite(hj[2].lat));
}

console.log('\n3. Matcheren (automatisk plassering)');
{
  const TegningMatch = require('../public/js/tegningmatch.js');
  const K = TegningMatch.KVALITET;
  const GRAD = Math.PI / 180;
  // Fast frø, så prøven blir lik hver gang (mulberry32)
  function tilfeldig(frø) {
    let a = frø >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rektangel(ce, cn, b, h, v) {
    const c = Math.cos(v), s = Math.sin(v);
    const hj = [[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, h / 2], [-b / 2, h / 2], [-b / 2, -h / 2]];
    return hj.map(([x, y]) => ({ e: ce + x * c - y * s, n: cn + x * s + y * c }));
  }
  // Punkter tett langs strekene (0,5 m)
  function tettPunkter(linjer, steg) {
    const ut = [];
    for (const l of linjer) {
      for (let i = 0; i + 1 < l.length; i++) {
        const a = l[i], b = l[i + 1];
        const len = Math.hypot(b.e - a.e, b.n - a.n), n = Math.max(1, Math.ceil(len / steg));
        for (let k = 0; k < n; k++) ut.push({ e: a.e + (b.e - a.e) * k / n, n: a.n + (b.n - a.n) * k / n });
      }
      const s = l[l.length - 1];
      ut.push({ e: s.e, n: s.n });
    }
    return ut;
  }
  // Fra kartet til tegningens koordinater for en gitt plassering (e, n, θ)
  function tilTegning(pkt, pl) {
    const c = Math.cos(pl.theta), s = Math.sin(pl.theta);
    return pkt.map(p => {
      const dx = p.e - pl.e, dy = p.n - pl.n;
      return { x: dx * c + dy * s, y: -dx * s + dy * c };
    });
  }
  const vinkelAvvik = (a, b) => { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };

  // avstandskart: én 1-celle midt i 11 × 11
  {
    const celle = 0.5, data = new Float32Array(121);
    data[5 * 11 + 5] = 1;
    const d = TegningMatch.avstandskart({ x0: 0, y0: 0, celle, b: 11, h: 11, data });
    sjekk('avstandskart: hjørnet er 5·√2·celle', d.data[0], 5 * Math.SQRT2 * celle, 1e-6);
    sjekk('avstandskart: midten er 0', d.data[60], 0, 1e-9);
    sjekk('avstandskart: tre celler rett øst er 3·celle', d.data[5 * 11 + 8], 3 * celle, 1e-6);
  }
  // tegnLinjer: en vannrett strek
  {
    const r = TegningMatch.tegnLinjer([[{ e: 1, n: 2 }, { e: 6, n: 2 }]], { minE: 0, minN: 0, maxE: 10, maxN: 5 }, 1);
    let sum = 0; for (let i = 0; i < r.data.length; i++) sum += r.data[i];
    paastand('tegnLinjer: 6 celler på streken (1..6, rad 2)', sum === 6 && r.data[2 * r.b + 1] === 1 && r.data[2 * r.b + 6] === 1, `sum ${sum}, b ${r.b}, h ${r.h}`);
  }

  // Syntetisk by: 12 hus og 3 knekkede veger innenfor 400 × 400 m
  const rnd = tilfeldig(20261125);
  const by = [];
  for (let i = 0; i < 12; i++) {
    const ce = 30 + (i % 4) * 100 + rnd() * 40, cn = 40 + Math.floor(i / 4) * 120 + rnd() * 40;
    by.push(rektangel(ce, cn, 10 + rnd() * 20, 8 + rnd() * 14, (rnd() - 0.5) * 0.6));
  }
  by.push([{ e: 0, n: 100 }, { e: 160, n: 110 }, { e: 260, n: 95 }, { e: 400, n: 120 }]);
  by.push([{ e: 75, n: 0 }, { e: 85, n: 180 }, { e: 70, n: 400 }]);
  by.push([{ e: 250, n: 400 }, { e: 290, n: 260 }, { e: 380, n: 200 }, { e: 400, n: 150 }]);
  const bbox = { minE: -100, minN: -100, maxE: 500, maxN: 500 };
  const avstand = TegningMatch.avstandskart(TegningMatch.tegnLinjer(by, bbox, 0.5));

  // Tegningen er de samme strekene flyttet 40 m øst og 25 m sør og vridd 0,4° rundt midten.
  // Fasiten er plasseringen som legger tegningen tilbake på kartet.
  const midt = { e: 200, n: 200 }, v0 = 0.4 * GRAD;
  const fasit = { theta: -v0 };
  fasit.e = midt.e - (40 * Math.cos(-v0) - (-25) * Math.sin(-v0));
  fasit.n = midt.n - (40 * Math.sin(-v0) + (-25) * Math.cos(-v0));
  const tegning = tilTegning(tettPunkter(by, 0.5), fasit);
  {
    // Kontroll av fasiten: byens midte havner 40 m øst og 25 m sør for arkets midtpunkt
    const p = tilTegning([midt], fasit)[0];
    sjekk('fasit: byens midte i tegningen, x', p.x, 40, 1e-9);
    sjekk('fasit: byens midte i tegningen, y', p.y, -25, 1e-9);
  }
  // Senteret flyttes 40 m skrått (20° fra øst), så fasiten ikke ligger på søkets rutenett
  const flyttet40 = { e: fasit.e + 40 * Math.cos(20 * GRAD), n: fasit.n + 40 * Math.sin(20 * GRAD) };
  const t0 = Date.now();
  const r = TegningMatch.sok({ punkter: tegning, avstand, senter: flyttet40, radius: 300, theta0: 0, fireVeier: false });
  const tid = (Date.now() - t0) / 1000;
  console.log(`       søk over 600 × 600 m (radius 300): ${tid.toFixed(2)} s, ${tegning.length} punkter, beste ${r.beste.toFixed(3)}, nestBeste ${r.nestBeste.toFixed(3)}`);
  sjekk('by: øst innenfor 0,5 m', r.e, fasit.e, 0.5);
  sjekk('by: nord innenfor 0,5 m', r.n, fasit.n, 0.5);
  sjekk('by: vinkel innenfor 0,05° (grader)', vinkelAvvik(r.theta, fasit.theta) / GRAD, 0, 0.05);
  paastand('by: kvalitet «God»', r.kvalitet === 'God', r.kvalitet);
  paastand('by: søket tar under 10 s', tid < 10, `${tid} s`);

  // Samme tegning rotert 90° på arket, med fireVeier
  {
    const rotert = tegning.map(p => ({ x: -p.y, y: p.x }));
    const fasit90 = { e: fasit.e, n: fasit.n, theta: fasit.theta - Math.PI / 2 };
    const t1 = Date.now();
    const r90 = TegningMatch.sok({ punkter: rotert, avstand, senter: flyttet40, radius: 300, theta0: 0, fireVeier: true });
    const tid90 = (Date.now() - t1) / 1000;
    console.log(`       søk med fire veier: ${tid90.toFixed(2)} s, beste ${r90.beste.toFixed(3)}, nestBeste ${r90.nestBeste.toFixed(3)}`);
    sjekk('rotert 90°: avstand fra fasit (m)', Math.hypot(r90.e - fasit90.e, r90.n - fasit90.n), 0, 0.5);
    sjekk('rotert 90°: vinkel innenfor 0,05° (grader)', vinkelAvvik(r90.theta, fasit90.theta) / GRAD, 0, 0.05);
    paastand('rotert 90°: kvalitet «God»', r90.kvalitet === 'God', r90.kvalitet);
    paastand('rotert 90°: søket tar under 10 s', tid90 < 10, `${tid90} s`);
  }

  // Workeren i en liten sandkasse: importScripts laster tegningmatch.js inn i samme globale rom
  {
    const vm = require('vm'), fs = require('fs'), path = require('path');
    const mappe = path.join(__dirname, '..', 'public', 'js');
    const svar = [];
    const rom = { Math, Float32Array, Float64Array, Int32Array, Int16Array, Uint32Array, Infinity, Object, String };
    rom.self = rom;
    rom.postMessage = s => svar.push(s);
    rom.importScripts = f => vm.runInContext(fs.readFileSync(path.join(mappe, f), 'utf8'), rom, { filename: f });
    vm.createContext(rom);
    vm.runInContext(fs.readFileSync(path.join(mappe, 'tegningmatch-worker.js'), 'utf8'), rom, { filename: 'tegningmatch-worker.js' });
    rom.onmessage({ data: { punkter: tegning, linjer: by, bbox, senter: { e: fasit.e + 3, n: fasit.n - 2 }, radius: 20, theta0: 0, fireVeier: false } });
    const s = svar[0] && svar[0].svar;
    paastand('worker: svarer med {svar} og finner fasiten', s && Math.hypot(s.e - fasit.e, s.n - fasit.n) < 0.5 && s.kvalitet === 'God', JSON.stringify(svar[0]));
    rom.onmessage({ data: { punkter: tegning, linjer: by } });
    paastand('worker: manglende bbox gir {feil}', svar[1] && typeof svar[1].feil === 'string' && !svar[1].svar, JSON.stringify(svar[1]));
  }

  // Vridning som ikke ligger på noe vinkelsteg (0,437°)
  {
    const v1 = 0.437 * GRAD, fasitV = { theta: -v1 };
    fasitV.e = midt.e - (40 * Math.cos(-v1) + 25 * Math.sin(-v1));
    fasitV.n = midt.n - (40 * Math.sin(-v1) - 25 * Math.cos(-v1));
    const tv = tilTegning(tettPunkter(by, 0.5), fasitV);
    const rv = TegningMatch.sok({ punkter: tv, avstand, senter: { e: fasitV.e - 31.3, n: fasitV.n + 24.9 }, radius: 300, theta0: 0, fireVeier: false });
    console.log(`       vridd 0,437°: beste ${rv.beste.toFixed(3)}, nestBeste ${rv.nestBeste.toFixed(3)}`);
    sjekk('vridd 0,437°: avstand fra fasit (m)', Math.hypot(rv.e - fasitV.e, rv.n - fasitV.n), 0, 0.5);
    sjekk('vridd 0,437°: vinkel innenfor 0,05° (grader)', vinkelAvvik(rv.theta, fasitV.theta) / GRAD, 0, 0.05);
    paastand('vridd 0,437°: kvalitet «God»', rv.kvalitet === 'God', rv.kvalitet);
  }

  // Tilfeldige punkter gir «Fant ikke»
  {
    const rr = tilfeldig(7);
    const pkt = [];
    for (let i = 0; i < 1500; i++) pkt.push({ x: (rr() - 0.5) * 300, y: (rr() - 0.5) * 300 });
    const rt = TegningMatch.sok({ punkter: pkt, avstand, senter: midt, radius: 300, theta0: 0, fireVeier: false });
    console.log(`       tilfeldige punkter: beste ${rt.beste.toFixed(3)}, nestBeste ${rt.nestBeste.toFixed(3)}`);
    paastand('tilfeldige punkter: «Fant ikke»', rt.kvalitet === 'Fant ikke', `${rt.kvalitet}, beste ${rt.beste}`);
  }

  // For få punkter: alltid «Fant ikke», selv når de passer perfekt
  {
    const få = tegning.slice(0, K.minPunkter - 1);
    const rf = TegningMatch.sok({ punkter: få, avstand, senter: fasit, radius: 20, theta0: fasit.theta, fireVeier: false });
    paastand(`under ${K.minPunkter} punkter: «Fant ikke»`, rf.kvalitet === 'Fant ikke', rf.kvalitet);
  }

  // Rutenett av identiske hus med 30 m mellomrom; tegningen har bare ett av dem.
  // Alle husene passer like godt, så svaret må aldri bli «God».
  {
    const hb = 32, hh = 20, hus = [];
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) hus.push(rektangel(i * (hb + 30), j * (hh + 30), hb, hh, 0));
    const bb = { minE: -100, minN: -100, maxE: 6 * (hb + 30) + 100, maxN: 6 * (hh + 30) + 100 };
    const av = TegningMatch.avstandskart(TegningMatch.tegnLinjer(hus, bb, 0.5));
    const midtHus = { e: 3 * (hb + 30), n: 3 * (hh + 30), theta: 0 };
    const ett = tilTegning(tettPunkter([rektangel(midtHus.e, midtHus.n, hb, hh, 0)], 0.5), midtHus);
    paastand(`identiske hus: tegningen har minst ${K.minPunkter} punkter`, ett.length >= K.minPunkter, ett.length);
    for (const fire of [false, true]) {
      const ri = TegningMatch.sok({ punkter: ett, avstand: av, senter: { e: midtHus.e + 7, n: midtHus.n - 4 }, radius: 150, theta0: 0, fireVeier: fire });
      console.log(`       identiske hus (fireVeier ${fire}): ${ri.kvalitet}, beste ${ri.beste.toFixed(3)}, nestBeste ${ri.nestBeste.toFixed(3)}`);
      paastand(`identiske hus (fireVeier ${fire}): aldri «God»`, ri.kvalitet !== 'God', ri.kvalitet);
      // Søket finner likevel et av husene, rett vridd (huset er symmetrisk om 180°)
      const vv = Math.min(vinkelAvvik(ri.theta, 0), vinkelAvvik(ri.theta, Math.PI));
      paastand(`identiske hus (fireVeier ${fire}): ligger på et hus, rett vridd`,
        ri.beste < 0.2 && Math.abs(ri.e / (hb + 30) - Math.round(ri.e / (hb + 30))) * (hb + 30) < 0.5 &&
        Math.abs(ri.n / (hh + 30) - Math.round(ri.n / (hh + 30))) * (hh + 30) < 0.5 && vv < 0.05 * GRAD,
        `e ${ri.e}, n ${ri.n}, theta ${ri.theta / GRAD}°`);
    }
    // Ett hus alene: med fire veier passer det like godt snudd 180°, så ikke «God»
    const alene = [rektangel(0, 0, hb, hh, 0.1)];
    const avA = TegningMatch.avstandskart(TegningMatch.tegnLinjer(alene, { minE: -60, minN: -60, maxE: 60, maxN: 60 }, 0.5));
    const tA = tilTegning(tettPunkter(alene, 0.5), { e: 0, n: 0, theta: 0.1 });
    const rA = TegningMatch.sok({ punkter: tA, avstand: avA, senter: { e: 3, n: -2 }, radius: 30, theta0: 0.1, fireVeier: true });
    console.log(`       ett hus alene (fireVeier true): ${rA.kvalitet}, beste ${rA.beste.toFixed(3)}, nestBeste ${rA.nestBeste.toFixed(3)}`);
    paastand('ett hus alene, fire veier: ikke «God» (180° passer like godt)', rA.kvalitet !== 'God', rA.kvalitet);
    // Samme, men huset ligger ikke midt på arket: snudd 180° havner rivalen 2·s unna
    for (const s of [3, 5, 7, 12]) {
      const tS = tilTegning(tettPunkter(alene, 0.5), { e: -s * 0.8, n: -s * 0.6, theta: 0.1 });
      const rS = TegningMatch.sok({ punkter: tS, avstand: avA, senter: { e: -s * 0.8 + 2, n: -s * 0.6 - 3 }, radius: 40, theta0: 0.1, fireVeier: true });
      console.log(`       ett hus, arkets midte ${s} m unna: ${rS.kvalitet}, theta ${(rS.theta / GRAD).toFixed(2)}°, beste ${rS.beste.toFixed(3)}, nestBeste ${rS.nestBeste.toFixed(3)}`);
      paastand(`ett hus, arkets midte ${s} m unna, fire veier: ikke «God»`, rS.kvalitet !== 'God', `${rS.kvalitet}, theta ${rS.theta / GRAD}°`);
    }
  }

  // To like hus 12 m fra hverandre (mellom midtpunktene); tegningen har bare det ene.
  // Tvillingen er nærmere enn planens 15 m, men må likevel telle som rival.
  {
    const tvillinger = [rektangel(0, 0, 10, 8, 0), rektangel(12, 0, 10, 8, 0)];
    const avT = TegningMatch.avstandskart(TegningMatch.tegnLinjer(tvillinger, { minE: -60, minN: -60, maxE: 72, maxN: 60 }, 0.5));
    const tT = tilTegning(tettPunkter([tvillinger[0]], 0.15), { e: 0, n: 0, theta: 0 });
    paastand(`tvillinger: tegningen har minst ${K.minPunkter} punkter`, tT.length >= K.minPunkter, tT.length);
    for (const fire of [false, true]) {
      const rT = TegningMatch.sok({ punkter: tT, avstand: avT, senter: { e: 4, n: 3 }, radius: 40, theta0: 0, fireVeier: fire });
      console.log(`       tvillinger 12 m (fireVeier ${fire}): ${rT.kvalitet}, beste ${rT.beste.toFixed(3)}, nestBeste ${rT.nestBeste.toFixed(3)}`);
      paastand(`tvillinger 12 m (fireVeier ${fire}): ikke «God»`, rT.kvalitet !== 'God', rT.kvalitet);
    }
  }

  // En veg som ikke finnes i kartdataene: en bue (radius 300 m, 120 m lang) mot rette,
  // parallelle veger med 40 m mellomrom. Den glir langs hvilken som helst av dem og passer
  // middels overalt (beste ≈ nestBeste ≈ 1,5). Det er et myntkast og skal ikke flytte
  // tegningen: «Fant ikke», ikke «Usikker».
  {
    const rette = [];
    for (let i = -6; i <= 6; i++) rette.push([{ e: i * 40, n: -400 }, { e: i * 40, n: 400 }]);
    const avR = TegningMatch.avstandskart(TegningMatch.tegnLinjer(rette, { minE: -450, minN: -450, maxE: 450, maxN: 450 }, 0.5));
    const R = 300, L = 120, nb = Math.ceil(L / 0.5), bue = [];
    for (let k = 0; k <= nb; k++) { const a = (k / nb - 0.5) * L / R; bue.push({ x: R * (1 - Math.cos(a)), y: R * Math.sin(a) }); }
    for (const fire of [false, true]) {
      const rb = TegningMatch.sok({ punkter: bue, avstand: avR, senter: { e: 7, n: -3 }, radius: 150, theta0: 0, fireVeier: fire });
      console.log(`       bue mot rette veger (fireVeier ${fire}): ${rb.kvalitet}, beste ${rb.beste.toFixed(3)}, nestBeste ${rb.nestBeste.toFixed(3)}`);
      paastand(`bue mot rette veger (fireVeier ${fire}): middels treff uten skille gir «Fant ikke»`,
        rb.kvalitet === 'Fant ikke' && rb.beste > K.god && rb.beste <= K.usikker, `${rb.kvalitet}, beste ${rb.beste}`);
    }
  }

  // Minne i workeren: finkartet er 1 m når bbox er over 1200 m
  {
    paastand('finCelle: 1200 m gir 0,5 m', TegningMatch.finCelle({ minE: 0, minN: 0, maxE: 1200, maxN: 800 }) === 0.5);
    paastand('finCelle: 1201 m gir 1 m', TegningMatch.finCelle({ minE: 0, minN: 0, maxE: 1201, maxN: 800 }) === 1);
    // Radius 1000 og en A1-tegning i 1:1000 (841 × 594 m, halv diagonal ≈ 515 m) på hver side
    const side = 2 * 1000 + 2 * 515;
    const bbStor = { minE: 0, minN: 0, maxE: side, maxN: side };
    const celle = TegningMatch.finCelle(bbStor);
    const raster = TegningMatch.tegnLinjer([], bbStor, celle);
    const grov = TegningMatch.tegnLinjer([], bbStor, 4);
    // Toppen er rasteret og avstandskartet samtidig (begge Float32), pluss det grove paret
    const topp = 2 * raster.data.byteLength + 2 * grov.data.byteLength;
    console.log(`       minne ved radius 1000: finkart ${celle} m, ${raster.b} × ${raster.h} celler, topp ${(topp / 1e6).toFixed(1)} MB`);
    paastand('minne ved radius 1000: toppen er under 120 MB', topp < 120e6, `${(topp / 1e6).toFixed(1)} MB`);
    paastand('avstandskart lager Float32, ikke Float64', TegningMatch.avstandskart(grov).data instanceof Float32Array);
  }

  // Byen med finkart på 1 m (det workeren bruker for store områder) treffer fortsatt
  {
    const av1 = TegningMatch.avstandskart(TegningMatch.tegnLinjer(by, bbox, 1));
    const r1 = TegningMatch.sok({ punkter: tegning, avstand: av1, senter: flyttet40, radius: 300, theta0: 0, fireVeier: false });
    console.log(`       by med 1 m-finkart: beste ${r1.beste.toFixed(3)}, nestBeste ${r1.nestBeste.toFixed(3)}`);
    sjekk('by, 1 m-finkart: avstand fra fasit (m)', Math.hypot(r1.e - fasit.e, r1.n - fasit.n), 0, 0.5);
    sjekk('by, 1 m-finkart: vinkel innenfor 0,05° (grader)', vinkelAvvik(r1.theta, fasit.theta) / GRAD, 0, 0.05);
    paastand('by, 1 m-finkart: kvalitet «God»', r1.kvalitet === 'God', r1.kvalitet);
  }
}

console.log('\n4. Åpne kartdata (rene lesefunksjoner)');
{
  const nvdb = { objekter: [{ geometri: { wkt: 'LINESTRING Z (58.1 7.9 41.9, 58.2 8.0 42.1, 58.3 8.1 43)' } }, { geometri: {} }], metadata: { returnert: 2 } };
  const v = TegningKart.lesNvdb(nvdb);
  paastand('NVDB: én linje med 3 punkter', v.length === 1 && v[0].length === 3, JSON.stringify(v));
  paastand('NVDB: første punkt er lat 58.1, lon 7.9', v[0][0].lat === 58.1 && v[0][0].lon === 7.9);
  paastand('NVDB: høyden droppes', Object.keys(v[0][0]).length === 2);

  const ov = TegningKart.lesOverpass({ elements: [{ type: 'way', geometry: [{ lat: 1, lon: 2 }, { lat: 1, lon: 3 }, { lat: 2, lon: 3 }] }, { type: 'node' }] });
  paastand('Overpass: ringen lukkes', ov.length === 1 && ov[0].length === 4 && ov[0][3].lat === 1 && ov[0][3].lon === 2, JSON.stringify(ov));

  const ei = TegningKart.lesEiendom({ features: [
    { geometry: { coordinates: [[[7.9, 58.1], [7.91, 58.1], [7.91, 58.11], [7.9, 58.1]]] } },
    { geometry: { coordinates: [[[[8.0, 58.2], [8.02, 58.2], [8.02, 58.21], [8.0, 58.2]]]] } }] });
  paastand('Eiendom: bbox dekker begge teigene', ei && ei.minLat === 58.1 && ei.minLon === 7.9 && ei.maxLat === 58.21 && ei.maxLon === 8.02, JSON.stringify(ei));
  paastand('Eiendom: tomt svar gir null', TegningKart.lesEiendom({ features: [] }) === null);

  // Kommunenummeret: bare et eksakt navn teller (svarene er oppdiktet)
  const svar = { kommuner: [
    { kommunenavn: 'Eksempel', kommunenavnNorsk: 'Eksempel', kommunenummer: '9901' },
    { kommunenavn: 'Nordre Eksempel', kommunenavnNorsk: 'Nordre Eksempel', kommunenummer: '9902' },
    { kommunenavn: 'Sameby - Sámegilli', kommunenavnNorsk: 'Sameby', kommunenummer: '9903' }
  ] };
  paastand('kommune: eksakt navn gir nummeret', TegningKart.velgKommune(svar, 'Nordre Eksempel') === '9902');
  paastand('kommune: store og små bokstaver og mellomrom teller ikke', TegningKart.velgKommune(svar, ' NORDRE  eksempel ') === '9902');
  paastand('kommune: et delvis treff gir null, ikke første treff', TegningKart.velgKommune(svar, 'Søndre Eksempel') === null);
  paastand('kommune: «Eksempel» er ikke «Nordre Eksempel»', TegningKart.velgKommune({ kommuner: [svar.kommuner[1]] }, 'Eksempel') === null);
  paastand('kommune: samisk navn i samme felt', TegningKart.velgKommune(svar, 'Sámegilli') === '9903' && TegningKart.velgKommune(svar, 'Sameby') === '9903');
  paastand('kommune: tomt svar gir null', TegningKart.velgKommune({ kommuner: [] }, 'Eksempel') === null && TegningKart.velgKommune(null, 'Eksempel') === null);

  const sys = { type: 'NTM', sone: 7 };
  const c = Geo.tilPlan(59.0, 7.6, sys);
  const hj = (de, dn) => Geo.fraPlan(c.x + de, c.y + dn, sys);
  const a = hj(-50, -50), b = hj(50, 50);
  const so = TegningKart.sokeomrade({ minLat: a.lat, minLon: a.lon, maxLat: b.lat, maxLon: b.lon }, sys);
  sjekk('sokeomrade 100 m: radius', so.radius, 350, 1);
  sjekk('sokeomrade 100 m: senter øst', so.senter.e, c.x, 1);
  sjekk('sokeomrade 100 m: senter nord', so.senter.n, c.y, 1);
  const a3 = hj(-1500, -1500), b3 = hj(1500, 1500);
  const so3 = TegningKart.sokeomrade({ minLat: a3.lat, minLon: a3.lon, maxLat: b3.lat, maxLon: b3.lon }, sys);
  sjekk('sokeomrade 3 km: radius kappes til 1000', so3.radius, 1000, 0.001);
  const sp = TegningKart.sokeomrade({ lat: 59.0, lon: 7.6 }, sys);
  sjekk('sokeomrade punkt: radius 300', sp.radius, 300, 0.001);
}

console.log('\n4b. Lagregelen for PDF-lag');
{
  const navn = ['X|K--DI---05010--Bygning', 'X|K--DI---051--Veglenke', 'AV_Ramme', 'AV_Tittelfelt_Kontroll', 'X|20--GNL_ Bygg'];
  const r = TegningPdf.velgLag(navn);
  paastand('skjuler begge AV_-lagene', r.skjul.length === 2 && r.skjul.includes('AV_Ramme') && r.skjul.includes('AV_Tittelfelt_Kontroll'), JSON.stringify(r.skjul));
  paastand('grunnkart er bygning og veglenke', r.grunnkart.length === 2 && r.grunnkart.includes(navn[0]) && r.grunnkart.includes(navn[1]), JSON.stringify(r.grunnkart));
  paastand('20--GNL_ Bygg tas ikke med', !r.grunnkart.includes('X|20--GNL_ Bygg') && !r.skjul.includes('X|20--GNL_ Bygg'));
  const u = TegningPdf.velgLag(['X|Bygningslinje', 'X|Takkant', 'AV_Ramme']);
  paastand('Takkant brukes, Bygningslinje ikke, når 05010 mangler', u.grunnkart.length === 1 && u.grunnkart[0] === 'X|Takkant', JSON.stringify(u.grunnkart));
  const bl = TegningPdf.velgLag(['X|Bygningslinje', 'AV_Ramme']);
  paastand('Bygningslinje brukes når verken bygning eller takkant finnes', bl.grunnkart.length === 1 && bl.grunnkart[0] === 'X|Bygningslinje', JSON.stringify(bl.grunnkart));
  // FKB: 05010 kan være nesten tomt (bygningen er en flate eller et punkt); omrisset er takkanten
  const m = TegningPdf.velgLag(['X|K--DI---05010--Bygning', 'X|K--DI---05080--Bygningslinje', 'X|K--DI---05014--Takkant',
    'X|K--DI---05041--TakoverbyggKant', 'X|K--DI---051--Veglenke']);
  paastand('05010 og 05014 Takkant og veglenke er grunnkart, Bygningslinje og takoverbygg ikke',
    m.grunnkart.length === 3 && m.grunnkart.includes('X|K--DI---05010--Bygning') && m.grunnkart.includes('X|K--DI---05014--Takkant')
    && m.grunnkart.includes('X|K--DI---051--Veglenke'), JSON.stringify(m.grunnkart));
  const ny = TegningPdf.velgLag(['X|K--DI---05010--Bygning', 'X|Hatch Bygning NY', 'X|Bygning NY', 'X|Skravur bygning']);
  paastand('prosjekterte bygg (NY, skravur) er ikke grunnkart', ny.grunnkart.length === 1 && ny.grunnkart[0] === 'X|K--DI---05010--Bygning',
    JSON.stringify(ny.grunnkart));
  // Xref-prefikset sier ingenting om laget: «NY-FKB|…» er fortsatt grunnkartet
  const xr = TegningPdf.velgLag(['NY-FKB|K--DI---05010--Bygning', 'NY-FKB|K--DI---051--Veglenke']);
  paastand('NY i xref-prefikset tar ikke bort grunnkartet', xr.grunnkart.length === 2, JSON.stringify(xr.grunnkart));
  // «_NY» og «-ny» på slutten er prosjektert (understreken er et ordtegn for \b)
  const und = TegningPdf.velgLag(['X|K--DI---05010--Bygning', 'X|Takkant_NY', 'X|Veglenke-ny', 'X|Nyborgveien Veglenke']);
  paastand('Takkant_NY og Veglenke-ny er ikke grunnkart, Nyborgveien er det',
    und.grunnkart.length === 2 && und.grunnkart.includes('X|K--DI---05010--Bygning') && und.grunnkart.includes('X|Nyborgveien Veglenke'),
    JSON.stringify(und.grunnkart));
  // «Har bygning» regnes etter filtrene: et prosjektert eller skjult bygningslag tar ikke bort bygningslinjene
  const hb = TegningPdf.velgLag(['X|Bygning_NY', 'X|Takkant NY', 'AV_Ramme Bygning', 'X|Bygningslinje']);
  paastand('prosjektert/skjult bygning teller ikke: Bygningslinje brukes', hb.grunnkart.length === 1 && hb.grunnkart[0] === 'X|Bygningslinje',
    JSON.stringify(hb.grunnkart));
}

(async () => {
  console.log('\n5. Tidsgrensen gjelder hele svaret');
  const ekte = global.fetch;
  try {
    // json() henger til forespørselen avbrytes
    global.fetch = async (url, valg) => ({
      ok: true, status: 200,
      json: () => new Promise((_, avvis) => valg.signal.addEventListener('abort', () => {
        const e = new Error('avbrutt'); e.name = 'AbortError'; avvis(e);
      }))
    });
    let melding = null;
    try { await TegningKart._hent('http://test.invalid/', {}, 'Testtjenesten', 50); }
    catch (e) { melding = e.message; }
    paastand('henger innholdet, gis norsk tidsfeil', melding === 'Testtjenesten svarte ikke innen 20 sekunder.', melding);

    global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ remark: 'runtime error', elements: [] }) });
    melding = null;
    try { await TegningKart.hentBygninger({ minLat: 1, minLon: 1, maxLat: 2, maxLon: 2 }); }
    catch (e) { melding = e.message; }
    paastand('Overpass med remark og ingen elementer kaster', !!melding && /Overpass/.test(melding), melding);

    console.log('\n5b. Reservetjenere for bygningene');
    const B = { minLat: 1, minLon: 1, maxLat: 2, maxLon: 2 };
    const hus = { elements: [{ type: 'way', geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1.001 }, { lat: 1.001, lon: 1.001 }] }] };
    const svarJson = j => ({ ok: true, status: 200, json: async () => j });
    const henger = valg => new Promise((_, avvis) => valg.signal.addEventListener('abort', () => {
      const e = new Error('avbrutt'); e.name = 'AbortError'; avvis(e);
    }));
    const tjenere = ['https://a.invalid/', 'https://b.invalid/', 'https://c.invalid/'];
    let spurt, avbrutt;
    const lag = oppf => async (url, valg) => {
      spurt.push(url);
      valg.signal.addEventListener('abort', () => avbrutt.push(url));
      return oppf(url, valg);
    };

    paastand('fire tjenere i lista, hovedtjeneren først', TegningKart.OVERPASS.length === 4 && /overpass-api\.de/.test(TegningKart.OVERPASS[0]));

    // hovedtjeneren svarer 502 med en gang → neste brukes uten å vente
    spurt = []; avbrutt = [];
    global.fetch = lag(url => url === tjenere[0] ? { ok: false, status: 502 } : svarJson(hus));
    let t0 = Date.now();
    let linjer = await TegningKart.hentBygninger(B, { tjenere, forskyvning: 5000, ms: 2000 });
    paastand('502 fra den første: svaret kommer fra den andre', linjer.length === 1 && spurt.join() === tjenere.slice(0, 2).join(), spurt.join());
    paastand('…og uten å vente på forskyvningen', Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');

    // hovedtjeneren henger → neste startes etter forskyvningen, den første avbrytes
    spurt = []; avbrutt = [];
    global.fetch = lag((url, valg) => url === tjenere[0] ? henger(valg) : svarJson(hus));
    t0 = Date.now();
    linjer = await TegningKart.hentBygninger(B, { tjenere, forskyvning: 60, ms: 2000 });
    paastand('henger den første: den andre svarer etter forskyvningen', linjer.length === 1 && spurt.join() === tjenere.slice(0, 2).join(), spurt.join());
    paastand('…og den som hang, avbrytes', avbrutt.includes(tjenere[0]), avbrutt.join());

    // «runtime error» fra den første teller som feil
    spurt = []; avbrutt = [];
    global.fetch = lag(url => url === tjenere[0] ? svarJson({ remark: 'runtime error: timeout', elements: [] }) : svarJson(hus));
    linjer = await TegningKart.hentBygninger(B, { tjenere, forskyvning: 5000, ms: 2000 });
    paastand('runtime error fra den første: den andre brukes', linjer.length === 1, spurt.join());

    // alle feiler → én norsk feil, hver tjener spurt én gang
    spurt = []; avbrutt = [];
    global.fetch = lag(() => ({ ok: false, status: 503 }));
    melding = null;
    try { await TegningKart.hentBygninger(B, { tjenere, forskyvning: 30, ms: 2000 }); }
    catch (e) { melding = e.message; }
    await new Promise(r => setTimeout(r, 120));   // la eventuelle tidtakere fyre
    paastand('alle feiler: én feil som nevner Overpass', !!melding && /Overpass/.test(melding), melding);
    paastand('…og hver tjener er spurt nøyaktig én gang', spurt.length === 3 && new Set(spurt).size === 3, spurt.join());
  } finally { global.fetch = ekte; }

  console.log(`\n${ok} tester ok, ${feil} feil\n`);
  process.exit(feil ? 1 : 0);
})();
