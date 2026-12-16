'use strict';
/**
 * Eksporten av rør mot fasit regnet for hånd.
 *
 *   node test/roreksportprove.js
 *
 * Alt er oppdiktet. «Gradene» i planen er UTM-meter (tilSone gjør lat/lon til
 * n/o rett fram), så fasiten kan regnes uten kartprojeksjon, og filene får tall
 * som ligner det en maskinstyring ser.
 */
const path = require('path');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Geo = require(js('geo.js'));
global.Ror = require(js('ror.js'));
global.RorPlan = require(js('rorplan.js'));
global.Eksport = require(js('eksport.js'));
const Groft = require(js('groft.js'));
const RorEksportEkte = require(js('roreksport.js'));
/* SOSI-FILA STÅR FRA ORIGO (...ORIGO-NØ i hjørnet, som TT/Gemini). Prøvene
   under leser hele koordinater, så origo legges tilbake her – og at fila selv
   har små tall, prøves for seg (seksjon «SOSI fra origo»). */
function sosiHele(tekst) {
  const o = /\.\.\.ORIGO-NØ (-?\d+) (-?\d+)/.exec(tekst), e = /\.\.\.ENHET ([\d.]+)/.exec(tekst);
  if (!o || !e) return tekst;
  const f = Math.round(1 / +e[1]), dn = +o[1] * f, dO = +o[2] * f;
  let iNoh = false;
  return tekst.split('\r\n').map(r => {
    if (r === '..NØH' || r === '..NØ') { iNoh = true; return r; }
    if (r.startsWith('.') || r.startsWith('!')) { iNoh = false; return r; }
    if (!iNoh || !/^-?\d+ -?\d+( -?\d+)?$/.test(r)) return r;
    const t = r.split(' ');
    t[0] = String(+t[0] + dn); t[1] = String(+t[1] + dO);
    return t.join(' ');
  }).join('\r\n').replace(/(\.\.\.ORIGO-NØ) -?\d+ -?\d+/, '$1 0 0');
}
const RorEksport = Object.assign({}, RorEksportEkte, { sosi: (a, r) => sosiHele(RorEksportEkte.sosi(a, r)) });

let feil = 0, ok = 0;
const fmt = v => (typeof v === 'number' ? (Math.abs(v) >= 1000 ? v.toFixed(1) : v.toPrecision(6)) : String(v));
function sjekk(navn, faktisk, ventet, toleranse) {
  const d = Math.abs(faktisk - ventet);
  if (d <= toleranse) { ok++; console.log(`  ok   ${navn}  (${fmt(faktisk)} ≈ ${fmt(ventet)})`); }
  else { feil++; console.log(`  FEIL ${navn}  fikk ${fmt(faktisk)}, ventet ${fmt(ventet)} (avvik ${fmt(d)}, grense ${toleranse})`); }
}
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}

/* ---------------- fiksturen ----------------
   En trase (0,0) → (40,0) → (70,40) fra 500000 / 6500000, med spillvann
   midt i traseen og en kum i knekken, og vann 1 m til venstre. Flatt
   terreng på 10: fri overdekning 2,0 gir topp 8,0 overalt. */
const X0 = 500000, Y0 = 6500000, T = () => 10;
const plan = Object.assign(RorPlan.nyPlan(), {
  traseer: [{ id: 't1', punkter: [[0, 0], [40, 0], [70, 40]].map(([x, y], i) => ({ id: 'p' + (i + 1), lat: Y0 + y, lon: X0 + x })) }],
  ror: [{ id: 'r1', trase: 't1', kode: 'SP 160PE', side: 0, regel: null, motsatt: false },
    { id: 'r2', trase: 't1', kode: 'VL 110PE', side: -1, regel: null, motsatt: false }],
  kummer: [{ id: 'k1', ror: 'r1', punkt: 'p2', diameter: 1000 }]
});
const koder = Ror.koderFra([{ kode: 'SP 160PE' }, { kode: 'VL 110PE' }], {});
const bygg = RorPlan.bygg({ plan, koder, mal: RorPlan.nyPlanmal(), terrengZ: T,
  tilSone: (lat, lon) => ({ o: lon, n: lat }), tilXY: p => ({ x: p.o, y: p.n }) });
const groft = Groft.beregn({ linjer: bygg.linjer, koder, terrengZ: T,
  kummer: bygg.kummer.map(k => ({ id: k.id, x: k.x, y: k.y, bunnlop: k.bunnlop, diameter: k.diameter, eier: k.ror })) });
const profiler = new Map(bygg.linjer.map(l => [l.id, Ror.profil(l, T, RorPlan.kodeAv(koder, l.kode).dim)]));
const res = { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler, groft, kummer: bygg.kummer, bakkefaktor: 1, plan: true };
const app = { P: { navn: 'Prøvefelt «rør»', ror: { koder, plan } }, sone: 32 };
const SP = { D: 0.16, g: 0.0145 }, VL = { D: 0.11, g: 0.010 };

console.log('\n1. Punktene – tre høyder og stikningspunktene');
const d = RorEksport.punkter(app, res);
const sp = d.find(p => p.kode === 'SP 160PE'), vl = d.find(p => p.kode === 'VL 110PE');
{
  paastand('to rør, nummerert', d.length === 2 && sp.nr === 1 && vl.nr === 2);
  paastand('spillvannet stikkes i knekken, hver 10. m og enden',
    sp.stikk.map(q => Math.round(q.s)).join(',') === '0,10,20,30,40,50,60,70,80,90', sp.stikk.map(q => q.s.toFixed(2)).join(','));
  paastand('typene: start, kum i knekken, slutt', sp.stikk[0].type === 'start' && sp.stikk[4].type === 'kum'
    && sp.stikk[9].type === 'slutt' && sp.stikk[1].type === 'stikk', sp.stikk.map(q => q.type).join(','));
  paastand('topp 8,0 i hvert punkt – fri overdekning 2,0', sp.stikk.every(q => Math.abs(q.topp - 8) < 1e-9));
  paastand('bunn innvendig = topp − D + gods', sp.stikk.every(q => Math.abs(q.bunn - (q.topp - SP.D + SP.g)) < 1e-9)
    && vl.stikk.every(q => Math.abs(q.bunn - (q.topp - VL.D + VL.g)) < 1e-9));
  paastand('bunnlinja følger topplinja', sp.linjer.bunn.length === sp.linjer.topp.length
    && sp.linjer.bunn.every((q, i) => Math.abs(q.z - (sp.linjer.topp[i].z - SP.D + SP.g)) < 1e-9));
  sjekk('gravebunnen er grøftemotorens: topp − D − fundament', sp.stikk[2].gravebunn, 8 - 0.16 - 0.15, 0.005);
  paastand('og den finnes i hvert punkt langs spillvannet', sp.stikk.every(q => Number.isFinite(q.gravebunn)));
  paastand('gravebunnen er én sammenhengende linje', sp.linjer.gravebunn.length === 1 && sp.linjer.gravebunn[0].length > 10);
  sjekk('terrenget fra profilen', sp.stikk[3].terreng, 10, 1e-9);
  // vannet er et trykkrør med mellompunkt hver meter – de skal ikke stikkes
  const L = vl.lengde, s = RorEksport.stasjonering(vl.linje.xy);
  const knekk = vl.linje.punkter.map((p, i) => (p.mellom ? null : s[i])).filter(v => v !== null);
  let ventet = knekk.length;
  for (let v = 10; v < L - 0.05; v += 10) if (!knekk.some(k => Math.abs(k - v) < 0.05)) ventet++;
  paastand('trykkrøret stikkes bare i knekkene, hver 10. m og enden', vl.stikk.length === ventet
    && vl.linje.punkter.length > ventet, `${vl.stikk.length} mot ${ventet}`);
}
{
  /* Et innmålt rør som stikker opp over terrenget på midten: der graves det
     ikke, og gravebunnen brytes – den trekkes aldri over et sted uten tall. */
  const innm = { id: 'a', kode: 'SP 160PE', xy: [0, 20, 40, 60, 80].map(x => ({ x: X0 + x, y: Y0 - 100 })),
    punkter: [8, 8, 12, 8, 8].map((z, i) => ({ id: 'a' + i, z })) };
  const g2 = Groft.beregn({ linjer: [innm], koder, terrengZ: T });
  const r2 = { linjer: [innm], groft: g2, profiler: new Map([['a', Ror.profil(innm, T, 160)]]), kummer: [], sone: 32 };
  const [p] = RorEksport.punkter(app, r2);
  paastand('gravebunnen i to biter der røret er over terrenget', p.linjer.gravebunn.length === 2, String(p.linjer.gravebunn.length));
  paastand('og stasjonen på toppen har ingen gravebunn', !Number.isFinite(p.stikk.find(q => Math.abs(q.s - 40) < 0.01).gravebunn));
  const kof = RorEksport.kof(app, r2);
  const nr = '1-' + String(p.stikk.findIndex(x => Math.abs(x.s - 40) < 0.01) + 1).padStart(3, '0');
  paastand('KOF-fila har ingen G-punkt der', !kof.includes(` ${nr}G `) && kof.includes(` ${nr}T `), nr);
  // et rør uten dimensjon: bare topp rør
  const uten = { id: 'u', kode: 'XYZ', xy: [{ x: X0, y: Y0 }, { x: X0 + 30, y: Y0 }], punkter: [{ id: 'u0', z: 9 }, { id: 'u1', z: 9 }] };
  const r3 = { linjer: [uten], groft: Groft.beregn({ linjer: [uten], koder, terrengZ: T }), profiler: new Map(), kummer: [], sone: 32 };
  const [q] = RorEksport.punkter(app, r3);
  paastand('et rør uten dimensjon har bare topp rør', q.linjer.bunn.length === 0 && q.linjer.gravebunn.length === 0
    && q.stikk.every(x => !Number.isFinite(x.bunn)));
  paastand('og KOF-hodet sier det', /XYZ – uten dimensjon: bare topp rør/.test(RorEksport.kof(app, r3)));
}

console.log('\n2. KOF – stikningspunktene');
{
  const kof = RorEksport.kof(app, res);
  const linjer = kof.split('\r\n').filter(r => r.startsWith(' 05'));
  const ventet = d.reduce((n, p) => n + p.stikk.reduce((m, q) => m + 1 + (Number.isFinite(q.bunn) ? 1 : 0)
    + (Number.isFinite(q.gravebunn) ? 1 : 0), 0), 0) + 2;
  paastand('tre punkt per stikk, og to for kummen', linjer.length === ventet, `${linjer.length} mot ${ventet}`);
  paastand('første linje er bunnen i starten av spillvannet',
    linjer[0] === Eksport.kofPunkt('1-001B', 'RORBUNN', Y0, X0, 8 - SP.D + SP.g), linjer[0]);
  paastand('kodene for de tre høydene og kummen', ['RORBUNN', 'RORTOPP', 'GRAVBUNN', 'KUMBUNN', 'KUMTOPP']
    .every(k => linjer.some(r => r.slice(15, 23).trim() === k)));
  paastand('kummen: bunnløp og lokk', linjer.some(r => r.startsWith(' 05 K1B ')) && linjer.some(r => r.startsWith(' 05 K1T ')));
  paastand('hodet sier hva rørnumrene er', /MERK: 1 = SP 160PE \(selvfall, Ø160\)/.test(kof) && /MERK: 2 = VL 110PE \(trykk, Ø110\)/.test(kof));
  paastand('hodet bærer koordinatsystemet', kof.split('\r\n').some(r => r.startsWith(' 01 ') && / 22 /.test(r)));
  const navner = Eksport.kofNavner();
  const medPre = RorEksport.kofKropp(app, res, b => navner('A' + b), d);
  paastand('med samlefilens prefiks er navnene innenfor ti tegn', medPre.every(r => r.slice(4, 14).trim().length <= 10
    && r.slice(4, 14).trim().startsWith('A')) && medPre[0].startsWith(' 05 A1-001B '), medPre[0]);
}

console.log('\n3. LandXML – 3D-linjene');
{
  const xml = RorEksport.landxml(app, res);
  paastand('tre linjer per rør', (xml.match(/<PlanFeature /g) || []).length === 6, String((xml.match(/<PlanFeature /g) || []).length));
  paastand('navnene sier rør og høyde', xml.includes('name="1 SP 160PE – bunn innvendig"') && xml.includes('name="1 SP 160PE – topp rør"')
    && xml.includes('name="1 SP 160PE – gravebunn"') && xml.includes('name="2 VL 110PE – gravebunn"'));
  paastand('topplinja starter i N Ø Z', /name="1 SP 160PE – topp rør">\s*<CoordGeom>\s*<Line>\s*<Start>6500000\.0000 500000\.0000 8\.0000<\/Start>/.test(xml));
  paastand('kummen som to punkt', (xml.match(/<CgPoint /g) || []).length === 2 && xml.includes('name="k1 bunnløp"'));
  paastand('koordinatsystemet står der', xml.includes('epsgCode="25832"') && xml.includes('verticalDatum="NN2000"'));
  paastand('navnet er escapet', xml.includes('Prøvefelt «rør»') && !/<PlanFeatures name="[^"]*"[^>]*"/.test(xml));
}

console.log('\n4. SOSI');
{
  const sos = RorEksport.sosi(app, res);
  const telle = re => (sos.match(re) || []).length;
  paastand('seks kurver: bunn, topp og gravebunn per rør', telle(/^\.KURVE /gm) === 6, String(telle(/^\.KURVE /gm)));
  paastand('rørledning og grøftebunn', telle(/^\.\.OBJTYPE Rørledning$/gm) === 4 && telle(/^\.\.OBJTYPE Grøftebunn$/gm) === 2);
  paastand('kummen som punkt', telle(/^\.PUNKT /gm) === 1 && telle(/^\.\.OBJTYPE Kum$/gm) === 1);
  paastand('høydereferansen står på kurven', sos.includes('..HØYDEREF "bunn innvendig"') && sos.includes('..DIAMETER 160'));
  const rader = sos.split('\r\n'), i = rader.indexOf('..NØH');
  paastand('første høyde i centimeter', rader[i + 1] === `${Y0 * 100} ${X0 * 100} ${Math.round((8 - SP.D + SP.g) * 100)}`, rader[i + 1]);
  /* Vannet ligger 1 m til venstre – nord på det første strekket – og slutter
     i (69,2; 40,6), innenfor knekken. Området er i hele meter, ikke centimeter. */
  paastand('området dekker rørene, i meter', rader.includes(`...MIN-NØ ${Y0} ${X0}`)
    && rader.includes(`...MAX-NØ ${Y0 + 41} ${X0 + 70}`), rader.filter(r => /^\.\.\.M(IN|AX)-NØ/.test(r)).join(' | '));
}

console.log('\n4b. SOSI for innmålte rør: bare det som kom inn med fila');
{
  /* ET INNMÅLT ANLEGG gis ut som det kom inn: punktene fra innmålingen, rør
     for rør, med koordinatene og høydene fra fila. Bunn innvendig (regnet av
     dimensjonen), gravebunnen og merknadene om terrenget (regnet av
     Kartverkets terreng) hører til planleggingen, ikke til innmålingen. */
  const malt = { id: 'm', kode: 'SP 160PE', xy: [0, 20, 40].map(x => ({ x: X0 + x, y: Y0 + 5 })),
    punkter: [8.123, 8.041, 7.987].map((z, i) => ({ id: 'm' + i, o: X0 + 20 * i, n: Y0 + 5, z })) };
  const gM = Groft.beregn({ linjer: [malt], koder, terrengZ: T });
  // en kum i resultatet: SOSI-fila for et innmålt anlegg er rørene, og kummen står ikke der
  const rM = { type: 'ror', sone: 32, linjer: [malt], groft: gM, profiler: new Map([['m', Ror.profil(malt, T, 160)]]),
    kummer: [{ id: 'k9', ror: 'm', x: X0 + 20, y: Y0 + 5, bunnlop: 7, diameter: 1000 }], bakkefaktor: 1, plan: false,
    bygg: { linjer: [malt], enslige: [{ id: 'e1' }, { id: 'e2' }] } };
  paastand('fiksturen har en gravebunn å la være', RorEksport.punkter(app, rM)[0].linjer.gravebunn.length === 1);
  const sos = RorEksport.sosi(app, rM);
  const telle = re => (sos.match(re) || []).length;
  paastand('én kurve per rør – den innmålte', telle(/^\.KURVE /gm) === 1 && telle(/^\.\.OBJTYPE Rørledning$/gm) === 1, String(telle(/^\.KURVE /gm)));
  paastand('  ingen bunn innvendig, ingen grøftebunn, ingen kummer', !sos.includes('bunn innvendig') && !sos.includes('Grøftebunn')
    && telle(/^\.PUNKT /gm) === 0);
  /* BARE DET SOM KOM INN MED FILA: punktene i millimeter, som i innmålingen,
     og koden – og hva slags ledning det er etter kodetabellen. Ingen
     høydereferanse (antatt), anleggsnavn eller merknad – heller ikke om de
     enslige punktene. */
  const rader = sos.split('\r\n'), i = rader.indexOf('..NØH');
  paastand('  koordinatene og høydene fra fila, i millimeter', rader.slice(i + 1, i + 4).join(' | ')
    === [`${(Y0 + 5) * 1000} ${X0 * 1000} 8123`, `${(Y0 + 5) * 1000} ${(X0 + 20) * 1000} 8041`, `${(Y0 + 5) * 1000} ${(X0 + 40) * 1000} 7987`].join(' | ')
    && rader.includes('...ENHET 0.001'), rader.slice(i + 1, i + 4).join(' | '));
  const kurven = rader.slice(rader.findIndex(r => r.startsWith('.KURVE')), i);
  paastand('  kurven har objekttypen, koden og hva slags ledning etter kodetabellen', JSON.stringify(kurven) === JSON.stringify(['.KURVE 1:',
    '..OBJTYPE Rørledning', '..NAVN "SP 160PE"', '..LEDNINGSTYPE "Spillvann"', '..DIAMETER 160', '..MATERIALE "PE"']),
    JSON.stringify(kurven));
  paastand('  og fila ingen merknader', !/^!/m.test(sos) && RorEksport.sosiMerknader(app, rM).length === 0,
    sos.split('\r\n').filter(r => r.startsWith('!')).join(' | '));
  // uten terreng: ingen gravebunn – og det er ikke noe SOSI-fila skal si fra om
  const utenT = Object.assign({}, rM, { groft: Groft.beregn({ linjer: [malt], koder, terrengZ: () => NaN }), bygg: { linjer: [malt], enslige: [] } });
  paastand('uten terreng: SOSI-fila er den samme, uten et ord om gravebunnen', RorEksport.sosiMerknader(app, utenT).length === 0
    && RorEksport.mangler(app, utenT).some(m => /gravebunn/.test(m)) && !/^!/m.test(RorEksport.sosi(app, utenT)));
  // de andre formatene er uendret: til maskinstyringen trengs bunnen og gravebunnen
  const kof = RorEksport.kof(app, rM);
  paastand('KOF-en har fortsatt bunn, topp og gravebunn', /RORBUNN/.test(kof) && /RORTOPP/.test(kof) && /GRAVBUNN/.test(kof));
  /* ET MILLIMETERTALL STÅR SOM DET STÅR, og to like punkt er ett: to
     målinger på samme sted og høyde ga et strekk uten lengde, som
     sjekkverktøyene flagger. */
  const lav = { id: 'l', kode: 'SP 160PE', xy: [0, 10, 10, 20].map(x => ({ x: X0 + x, y: Y0 + 9 })),
    punkter: [-0.125, 0.125, 0.125, 1].map((z, i) => ({ id: 'l' + i, o: X0 + [0, 10, 10, 20][i], n: Y0 + 9, z })) };
  const rL = Object.assign({}, rM, { linjer: [lav], groft: Groft.beregn({ linjer: [lav], koder, terrengZ: T }),
    profiler: new Map([['l', Ror.profil(lav, T, 160)]]), kummer: [], bygg: { linjer: [lav], enslige: [] } });
  const sL = RorEksport.sosi(app, rL).split('\r\n'), j = sL.indexOf('..NØH');
  paastand('millimeterne fra fila står som de er, og to like punkt er ett', sL.slice(j + 1, j + 4).join(' | ')
    === [`${(Y0 + 9) * 1000} ${X0 * 1000} -125`, `${(Y0 + 9) * 1000} ${(X0 + 10) * 1000} 125`, `${(Y0 + 9) * 1000} ${(X0 + 20) * 1000} 1000`].join(' | ')
    && sL[j + 4] === '.SLUTT', sL.slice(j + 1, j + 5).join(' | '));
  /* ET TEGNET ANLEGG står i centimeter, rundet en halv bort fra null: −0,125
     ble −12 (Math.round runder en halv mot pluss). */
  const sT = RorEksport.sosi(app, Object.assign({}, rL, { plan: true })).split('\r\n'), jT = sT.indexOf('..NØH', sT.indexOf('..HØYDEREF "topp rør"'));
  paastand('et tegnet anlegg i centimeter, en halv bort fra null', sT.includes('...ENHET 0.01') && sT.slice(jT + 1, jT + 4).join(' | ')
    === [`${(Y0 + 9) * 100} ${X0 * 100} -13`, `${(Y0 + 9) * 100} ${(X0 + 10) * 100} 13`, `${(Y0 + 9) * 100} ${(X0 + 20) * 100} 100`].join(' | '),
  sT.slice(jT + 1, jT + 4).join(' | '));
  /* I SONEN FILA HADDE. Programmet regner i sonen lengdegraden gir; en fil i
     UTM 32 fra et sted øst for 12° Ø regnes i UTM 33, og linjene (xy) står
     der. SOSI-fila skal ha tallene fra fila – og hodet fila sin sone. Her er
     xy flyttet, som en omregning ville gjort. */
  const omregnet = { id: 'o', kode: 'SP 160PE', xy: [0, 20].map(x => ({ x: X0 + 700 + x, y: Y0 - 300 })),
    punkter: [8.5, 8.4].map((z, k) => ({ id: 'o' + k, o: X0 + 20 * k, n: Y0 + 5, z })) };
  const rO = Object.assign({}, rM, { sone: 33, linjer: [omregnet], groft: Groft.beregn({ linjer: [omregnet], koder, terrengZ: T }),
    profiler: new Map([['o', Ror.profil(omregnet, T, 160)]]), kummer: [], bygg: { linjer: [omregnet], enslige: [] } });
  const appFil = { P: { navn: 'Prøve', ror: { koder, sone: 32, punkter: omregnet.punkter } }, sone: 33 };
  const sO = RorEksport.sosi(appFil, rO).split('\r\n'), jO = sO.indexOf('..NØH');
  paastand('regnet i en annen sone: SOSI har tallene fra fila, og fila sin sone i hodet', sO.slice(jO + 1, jO + 3).join(' | ')
    === [`${(Y0 + 5) * 1000} ${X0 * 1000} 8500`, `${(Y0 + 5) * 1000} ${(X0 + 20) * 1000} 8400`].join(' | ')
    && sO.includes('...KOORDSYS 22') && sO.includes(`...MIN-NØ ${Y0 + 5} ${X0}`) && RorEksport.sosiSone(appFil, rO) === 32,
  sO.slice(jO + 1, jO + 3).concat(sO.filter(r => /KOORDSYS|MIN-NØ/.test(r))).join(' | '));
  // et tegnet anlegg har ingen fil: det står i regnesonen, som før
  paastand('  et tegnet anlegg står i regnesonen', RorEksport.sosiSone(appFil, Object.assign({}, rO, { plan: true })) === 33
    && RorEksport.sosi(appFil, Object.assign({}, rO, { plan: true })).includes('...KOORDSYS 23'));
  /* Et nytt, tomt innmålt anlegg har ingen fil – sonen er bare forvalget (32). Står man i det når
     samlefila lages, ville alt i sone 33 blitt stående utenfor, og ingen fil skrevet. */
  paastand('  et innmålt anlegg uten punkt: regnesonen – og uten resultat er det anlegget man står i',
    RorEksport.sosiSone({ P: { ror: { koder, sone: 32, punkter: [] } }, sone: 33 }) === 33 && RorEksport.sosiSone(appFil) === 32
    && RorEksport.sosiSone({ P: { ror: { koder, sone: 32, punkter: omregnet.punkter, plan: { traseer: [] } } }, sone: 33 }) === 33
    && RorEksport.sosiSone({ P: {}, sone: 33 }) === 33);
}

console.log('\n5. DXF');
{
  const dxf = RorEksport.dxf(app, res);
  for (const lag of ['SP_160PE_BUNN', 'SP_160PE_TOPP', 'SP_160PE_GRAVEBUNN', 'VL_110PE_BUNN']) {
    paastand('laget ' + lag, dxf.includes('\r\n8\r\n' + lag + '\r\n'));
  }
  const p = dxf.split('\r\n'), i = p.indexOf('CIRCLE');
  const etter = p.slice(i, i + 16);
  const km = bygg.kummer[0];
  paastand('kummen som sirkel med ytre diameter på bunnløpet', i > 0 && etter.includes('0.6000')
    && etter[etter.indexOf('30') + 1] === km.bunnlop.toFixed(4), etter.join('|'));
}

console.log('\n6. GeoJSON');
{
  const g = RorEksport.geojson(app, res);
  const linjer = g.features.filter(f => f.geometry.type === 'LineString'), pkt = g.features.filter(f => f.geometry.type === 'Point');
  paastand('to rør og en kum', linjer.length === 2 && pkt.length === 1);
  const [lon, lat] = linjer[0].geometry.coordinates[0];
  paastand('i lengde- og breddegrad', lon > 8.9 && lon < 9.1 && lat > 58.5 && lat < 58.7, `${lon} ${lat}`);
  paastand('egenskapene', linjer[0].properties.kode === 'SP 160PE' && linjer[0].properties.dim_mm === 160
    && linjer[0].properties.regel === 'selvfall' && pkt[0].properties.id === 'k1');
}

console.log('\n6b. Det som ikke kommer med, sies det fra om');
{
  /* Et tegnet rør uten dimensjon får ingen høyder (bunn ↔ topp trenger D), og
     ligger i `utenHoyde`, ikke i linjene. Her falt det stille ut: fila så
     komplett ut, og hodet nevnte bare de andre rørene. */
  const plan2 = JSON.parse(JSON.stringify(plan));
  plan2.ror.push({ id: 'r3', trase: 't1', kode: 'DRENS', side: 1, regel: null, motsatt: false });
  const koder2 = Ror.koderFra([{ kode: 'SP 160PE' }, { kode: 'VL 110PE' }, { kode: 'DRENS' }], {});
  const b2 = RorPlan.bygg({ plan: plan2, koder: koder2, mal: RorPlan.nyPlanmal(), terrengZ: T,
    tilSone: (lat, lon) => ({ o: lon, n: lat }), tilXY: p => ({ x: p.o, y: p.n }) });
  const r2 = Object.assign({}, res, { bygg: b2, linjer: b2.linjer });
  const a2 = { P: { navn: 'Prøve', ror: { koder: koder2, plan: plan2 } }, sone: 32 };
  const mangler = RorEksport.mangler(a2, r2);
  paastand('røret uten dimensjon står i lista over det som mangler', mangler.some(m => /^Ikke med: DRENS: uten dimensjon/.test(m)),
    JSON.stringify(mangler));
  paastand('KOF-hodet sier det', /MERK: Ikke med: DRENS: uten dimensjon/.test(RorEksport.kof(a2, r2)));
  paastand('LandXML, SOSI og DXF sier det i en kommentar', /<!-- Ikke med: DRENS/.test(RorEksport.landxml(a2, r2))
    && /^! Ikke med: DRENS/m.test(RorEksport.sosi(a2, r2)) && /\r\n999\r\nIkke med: DRENS/.test(RorEksport.dxf(a2, r2)));
  paastand('stikningslista sier det', RorEksport.stikningRader(a2, r2, (v, d) => v.toFixed(d)).foran.some(f => /DRENS/.test(f)));
  // SOSI-fila for et tegnet anlegg sier fra om det samme som de andre – det er bare det innmålte som har sine egne
  paastand('et tegnet anlegg: SOSI-merknadene er de samme som de andres', RorEksport.sosiMerknader(a2, r2).length > 0
    && JSON.stringify(RorEksport.sosiMerknader(a2, r2)) === JSON.stringify(RorEksport.mangler(a2, r2)));
  paastand('og et komplett anlegg har ingenting å melde', RorEksport.mangler(app, res).length === 0, JSON.stringify(RorEksport.mangler(app, res)));
  // et innmålt anlegg der terrenget mangler: gravebunnen er borte, og massene kan ikke regnes
  const innm = { id: 'a', kode: 'SP 160PE', xy: [0, 20, 40].map(x => ({ x: X0 + x, y: Y0 })), punkter: [8, 8, 8].map((z, i) => ({ id: 'a' + i, z })) };
  const g3 = Groft.beregn({ linjer: [innm], koder, terrengZ: () => NaN });
  const r3 = { linjer: [innm], groft: g3, profiler: new Map([['a', Ror.profil(innm, () => NaN, 160)]]), kummer: [], sone: 32 };
  paastand('uten terreng: ingen gravebunn, og det sies', RorEksport.mangler(app, r3).some(m => /1 SP 160PE: ingen gravebunn/.test(m)));
  let melding = null;
  try { RorEksport.masseRader(app, r3, (v, d) => v.toFixed(d)); } catch (e) { melding = e.message; }
  paastand('og massene skrives ikke som nuller', /Ingen grøft er regnet/.test(String(melding)), String(melding));
}

console.log('\n6c. Stikk i to punkt på samme sted, og CSV-ene');
{
  /* Et innmålt fall: to punkt på samme sted, topp 7,8 og 6,5. Begge skal
     stikkes – her ble de slått sammen, og den nederste høyden forsvant. */
  const fall = { id: 'f', kode: 'SP 160PE', xy: [0, 20, 20, 40].map(x => ({ x: X0 + x, y: Y0 })),
    punkter: [8, 7.8, 6.5, 6.3].map((z, i) => ({ id: 'f' + i, z })) };
  const [p] = RorEksport.punkter(app, { linjer: [fall], kummer: [], sone: 32 });
  const ved20 = p.stikk.filter(q => Math.abs(q.s - 20) < 0.01).map(q => q.topp);
  paastand('begge høydene i fallet stikkes', ved20.length === 2 && ved20[0] === 7.8 && ved20[1] === 6.5, JSON.stringify(ved20));
  const tall = (v, d) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '');
  const st = RorEksport.stikningRader(app, res, tall);
  paastand('stikningslista: én rad per stikk, og en per kum', st.rader.length === sp.stikk.length + vl.stikk.length + 1, String(st.rader.length));
  paastand('med bunn, topp og gravebunn i hver rad', st.rader[0] === ['1', 'SP 160PE', '1-001', 'start', '0,00', '6500000,000', '500000,000',
    tall(8 - SP.D + SP.g, 3), '8,000', tall(sp.stikk[0].gravebunn, 3), '10,000', '2,00'].join(';'), st.rader[0]);
  const ms = RorEksport.masseRader(app, res, tall);
  paastand('massene per kode, summen, dybden og balansen', ms.rader.some(r => r.startsWith('SP 160PE;'))
    && ms.rader.some(r => r.startsWith('Sum;')) && ms.rader.includes('Dybde;Grøft_m') && ms.rader.includes('Massebalanse;Volum_m3'));
  paastand('avstivingen til sist, så kolonnene foran står der de stod', /;Kummer_m3;Kasse_m;Spunt_m2$/.test(ms.overskrift)
    && ms.rader.filter(r => /^(SP 160PE|Sum);/.test(r)).every(r => r.split(';').length === 10 && /;0,0;0,0$/.test(r)),
    ms.rader.find(r => r.startsWith('Sum;')));
  paastand('koder som kunne blitt formler i et regneark, nøytraliseres', RorEksport.csvTekst('=SUM(A1)') === "'=SUM(A1)"
    && RorEksport.csvTekst('-12;"x"') === "'-12,'x'" && RorEksport.csvTekst('SP 160PE') === 'SP 160PE');
}

console.log('\n6d. Tegn som må pakkes inn, og gravebunn i flere biter');
{
  const kode = 'SP <160> "PE" & \'x\'';
  const koder3 = Ror.koderFra([{ kode }], {});
  const l = { id: 'e', kode, xy: [0, 20, 40, 60, 80].map(x => ({ x: X0 + x, y: Y0 - 200 })),
    punkter: [8, 8, 12, 8, 8].map((z, i) => ({ id: 'e' + i, o: X0 + 20 * i, n: Y0 - 200, z })) };
  koder3[kode].dim = 160;
  const r4 = { linjer: [l], groft: Groft.beregn({ linjer: [l], koder: koder3, terrengZ: T }), profiler: new Map(), kummer: [], sone: 32 };
  const a4 = { P: { navn: 'A & B <«rør»>', ror: { koder: koder3 } }, sone: 32 };
  const xml = RorEksport.landxml(a4, r4);
  paastand('LandXML pakker inn & < > " \'', xml.includes('SP &lt;160&gt; &quot;PE&quot; &amp; &apos;x&apos;')
    && xml.includes('name="A &amp; B &lt;«rør»&gt;"') && !/<PlanFeature name="[^"]*"[^ >]/.test(xml));
  paastand('gravebunnen i to biter blir to navngitte linjer', xml.includes('– gravebunn 1"') && xml.includes('– gravebunn 2"'));
  const sos = RorEksport.sosi(a4, r4);
  paastand('SOSI dobler anførselstegnene', sos.includes('..NAVN "SP <160> ""PE"" & \'x\'"'));
}

console.log('\n7. Ingen rør');
{
  const tom = { linjer: [], kummer: [], sone: 32 };
  for (const [navn, f] of [['KOF', RorEksport.kof], ['LandXML', RorEksport.landxml], ['SOSI', RorEksport.sosi], ['DXF', RorEksport.dxf]]) {
    let melding = null;
    try { f(app, tom); } catch (e) { melding = e.message; }
    paastand(navn + ' uten rør sier fra i stedet for å skrive en tom fil', melding === 'Ingen rør å skrive', String(melding));
  }
}

/* Den ekte fila – bare hvis stien står i ROR_FIL. Kundens filer ligger ikke i
   repoet, og utskriften sier bare antall og tid, aldri navn eller tall fra fila. */
if (process.env.ROR_FIL) {
  console.log('\n8. Den ekte fila (ROR_FIL)');
  const fs = require('fs');
  const les = Ror.lesLandXML(Ror.dekod(fs.readFileSync(process.env.ROR_FIL)));
  const ror = { punkter: les.punkter, koder: Ror.koderFra(les.punkter), retting: { av: [], brudd: [], koble: [] } };
  const b = Ror.byggLinjer(ror, Ror.StandardRormal, Ror.lagTilXY(32, 32));
  // terrenget 1,5 m over nærmeste målte punkt – nok til at grøfta regnes
  const zMaks = Math.max(...les.punkter.map(p => p.z));
  const terreng = (x, y) => {
    let best = null;
    for (const p of les.punkter) { const dd = Math.hypot(p.o - x, p.n - y); if (!best || dd < best.d) best = { d: dd, z: p.z }; }
    return best && best.d < 20 ? best.z + 1.5 : zMaks + 1.5;
  };
  const t0 = Date.now();
  const g = Groft.beregn({ linjer: b.linjer, koder: ror.koder, terrengZ: terreng, rute: 0.2 });
  const pr = new Map(b.linjer.map(l => [l.id, Ror.profil(l, terreng, RorPlan.kodeAv(ror.koder, l.kode).dim)]));
  const r = { linjer: b.linjer, groft: g, profiler: pr, kummer: [], sone: 32 };
  const a = { P: { navn: 'Ekte fil', ror: { koder: ror.koder } }, sone: 32 };
  let melding = null, filer = null;
  try {
    filer = { kof: RorEksport.kof(a, r), landxml: RorEksport.landxml(a, r), sosi: RorEksport.sosi(a, r), dxf: RorEksport.dxf(a, r) };
  } catch (e) { melding = e.message; }
  const ms = Date.now() - t0;
  paastand('alle formatene skrives for den ekte fila', !!filer, String(melding));
  if (filer) {
    const kof = filer.kof.split('\r\n').filter(x => x.startsWith(' 05')).length;
    console.log(`       ${b.linjer.length} rør · ${kof} KOF-punkt · ${(filer.landxml.match(/<PlanFeature /g) || []).length} LandXML-linjer · ${ms} ms`);
    paastand('og raskt', ms < 20000, ms + ' ms');
  }
}

console.log('\n8. Rørskissen – strekene i 2D');
{
  /* Den samme traseen, men som skisse: «spillvann 160» midt i og «kabel» 1 m
     til venstre. Ingen høyder noe sted, og fila sier at det er en skisse. */
  const skplan = Object.assign(RorPlan.nyPlan(), {
    skisse: true,
    traseer: plan.traseer,
    ror: [{ id: 'r1', trase: 't1', kode: 'spillvann 160', side: 0 }, { id: 'r2', trase: 't1', kode: 'kabel', side: -1 }]
  });
  const skkoder = Ror.koderFra([{ kode: 'spillvann 160' }, { kode: 'kabel' }], {});
  const skb = RorPlan.bygg({ plan: skplan, koder: skkoder, tilSone: (lat, lon) => ({ o: lon, n: lat }), tilXY: p => ({ x: p.o, y: p.n }) });
  const skres = { type: 'ror', sone: 32, bygg: skb, linjer: [], skisse: skb.utenHoyde, profiler: new Map(), groft: null,
    kummer: [], bakkefaktor: 1, plan: true, merknader: [] };
  const skapp = { P: { navn: 'Prøveskisse', ror: { koder: skkoder, plan: skplan } }, sone: 32 };

  paastand('KOF-koden får plass i åtte tegn', RorEksport.skisseKofKode(RorEksport.skisseLinjer(skapp, skres)[0]) === 'SP 160'
    && RorEksport.skisseKofKode(RorEksport.skisseLinjer(skapp, skres)[1]) === 'TR');
  const kof = RorEksport.kof(skapp, skres);
  const rader = kof.split('\r\n');
  paastand('KOF: hvert rør er en linje (09_91 … 09_99)', rader.filter(x => x === ' 09_91').length === 2
    && rader.filter(x => x === ' 09_99').length === 2);
  const p05 = rader.filter(x => /^ 05 /.test(x));
  // kolonnene: navn 10, kode 8, nord 12, øst 11 – og der høyden skulle stått, slutter linja
  paastand('KOF: knekkpunktene uten høyde – feltet står tomt', p05.length === 6
    && p05.every(x => x.length === 48 && /\d\.\d{3}$/.test(x)), JSON.stringify(p05[0]));
  paastand('KOF: hodet sier at det er en skisse', /MERK: Rørskisse/.test(kof) && /1 = spillvann 160 \(Ø160\) – KOF-kode SP 160/.test(kof));
  const TraseImport = require(js('traseimport.js'));
  const tilbake = TraseImport.lesKof(kof);
  paastand('KOF: leses inn igjen som to traseer uten høyde', tilbake.linjer.length === 2
    && tilbake.linjer.every(l => l.punkter.length === 3 && l.punkter.every(q => !Number.isFinite(q.z))),
  JSON.stringify(tilbake.linjer.map(l => l.punkter.length)));
  sjekk('KOF: punktet står der det skal', tilbake.linjer[0].punkter[1].o, X0 + 40, 1e-3);

  const sos = RorEksport.sosi(skapp, skres);
  paastand('SOSI: ..NØ og ingen ..NØH', /\.\.NØ\r\n/.test(sos) && !/\.\.NØH/.test(sos));
  paastand('SOSI: Rørledning med navn og diameter', /\.\.OBJTYPE Rørledning\r\n\.\.NAVN "spillvann 160"\r\n\.\.DIAMETER 160/.test(sos));
  paastand('SOSI: i centimeter', /\.\.\.ENHET 0\.01/.test(sos) && /650000000 50004000/.test(sos));

  const dxf = RorEksport.dxf(skapp, skres);
  paastand('DXF: én flat polylinje per rør, på lag etter koden',
    (dxf.match(/\nLWPOLYLINE\r?\n/g) || []).length === 2 && /SPILLVANN_160_SKISSE/.test(dxf) && !/\nVERTEX\r?\n/.test(dxf));
  const lx = RorEksport.landxml(skapp, skres);
  paastand('LandXML: strekkene som «nord øst» uten høyde', /<Start>6500000\.0000 500000\.0000<\/Start>/.test(lx)
    && /skisse/.test(lx));
  const gj = RorEksport.geojson(skapp, skres);
  paastand('GeoJSON: to linjer merket som skisse, med lengden', gj.features.length === 2
    && gj.features.every(f => f.properties.skisse === true && f.geometry.type === 'LineString')
    && Math.abs(gj.features[0].properties.lengde_m - 90) < 1e-6, JSON.stringify(gj.features[0].properties));
  let kastet = '';
  try { RorEksport.stikningRader(skapp, skres, v => String(v)); } catch (e) { kastet = e.message; }
  paastand('stikning: sier at en skisse ikke har høyder', /ingen høyder/.test(kastet), kastet);
  paastand('det som mangler: bare at det er en skisse', RorEksport.mangler(skapp, skres)[0].startsWith('Rørskisse'));
}

console.log('\nKummer, pumpestasjoner og andre målte punkt i eksporten');
{
  /* Et innmålt anlegg: en vannledning og punkt på den. Fila er i UTM 32, og
     regnesonen er den samme. Tallene har tre desimaler, som fra maskinen. */
  const Pr = require(js('prosjektform.js'));
  const pkt = (id, nr, kode, x, y, z) => ({ id, nr, kode, o: X0 + x, n: Y0 + y, z });
  const punkterIn = [0, 10, 20, 30].map((x, i) => pkt('v' + i, i + 1, 'vann 110', x, 0, 100 + i * 0.1))
    .concat([pkt('k1', 10, 'kum 1000', 10, 0.2, 101.234), pkt('ps', 11, 'pumpestasjon', 30, 2, 100.5),
      pkt('pst', 12, 'PST 2', 40, 2, 100.6), pkt('ve', 13, 'stengeventil 110', 20, 0.1, 100.12),
      pkt('fm', 14, 'PKT', 5, 5, 99), pkt('av', 15, 'kum 1000', 25, 0.1, 100.2), pkt('sk', 16, 'hydrant', 15, 1, 100.3)]);
  paastand('typen fra koden', Ror.punkttype('kum 1000') === 'kum' && Ror.punkttype('pumpestasjon') === 'pumpestasjon'
    && Ror.punkttype('PST 2') === 'pumpestasjon' && Ror.punkttype('pumpekum') === 'pumpestasjon'
    && Ror.punkttype('stengeventil 110') === 'ventil' && Ror.punkttype('brannventil') === 'hydrant'
    && Ror.punkttype('el muffe 110 vann') === 'muffe' && Ror.punkttype('45 grader bend 110') === 'bend'
    && Ror.punkttype('anboring 32') === 'anboring' && Ror.punkttype('sandfang') === 'sluk' && Ror.punkttype('PKT') === ''
    && Ror.punkttype('vann 110') === '' && Ror.punkttype('fastmerke') === '');
  paastand('pumpestasjon og sluk tegnes som punkt – pumpeledning er et rør', Ror.tolkKode('pumpestasjon').form === 'punkt'
    && Ror.tolkKode('sluk 150 ov').form === 'punkt' && Ror.tolkKode('pumpeledning 63 sp').form === 'linje');
  const r = Object.assign(Ror.nyRor(), { punkter: punkterIn });
  r.koder = Ror.koderFra(punkterIn, {});
  paastand('kodetabellen får typen fra koden', r.koder['kum 1000'].punkttype === 'kum' && r.koder.PKT.punkttype === '');
  r.retting.av.push('av');
  r.koder.hydrant.vis = false;
  const app = { P: { navn: 'Prøve', ror: r }, sone: 32 };
  const lag = () => {
    const bygg = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
    return { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 };
  };
  let ires = lag();
  const pk = RorEksport.punktobjekter(app, ires);
  paastand('med: kum, pumpestasjonene og ventilen – ikke PKT, ikke det slåtte av, ikke den skjulte koden',
    pk.map(q => q.id).sort().join(',') === 'k1,ps,pst,ve', pk.map(q => q.id).join(','));
  const sos = RorEksport.sosi(app, ires);
  paastand('SOSI: kummen er et .PUNKT med objekttype, koden som navn og tallene i mm',
    /\.PUNKT \d+:\r\n\.\.OBJTYPE Kum\r\n\.\.NAVN "kum 1000"\r\n\.\.NØH\r\n6500000200 500010000 101234\r\n/.test(sos), sos.slice(-400));
  paastand('SOSI: pumpestasjonene som Pumpestasjon', (sos.match(/\.\.OBJTYPE Pumpestasjon/g) || []).length === 2);
  paastand('SOSI: ventilen som Ventil', /\.\.OBJTYPE Ventil\r\n\.\.NAVN "stengeventil 110"/.test(sos));
  const punktdel = sos.slice(sos.indexOf('.PUNKT'));
  paastand('SOSI: ingen diameter eller annet programmet har antatt på punktene', !/DIAMETER|HØYDEREF|ANLEGG/.test(punktdel));
  paastand('SOSI: ledningen står, som vann ⌀110', /\.\.OBJTYPE Rørledning\r\n\.\.NAVN "vann 110"\r\n\.\.LEDNINGSTYPE "Vann"\r\n\.\.DIAMETER 110\r\n\.\.NØH/.test(sos));
  paastand('SOSI: ingen høydereferanse eller anleggsnavn på den innmålte ledningen', !/HØYDEREF|ANLEGG/.test(sos));
  // en kode brukeren har rettet i kodetabellen, er det som står i fila
  r.koder['vann 110'].system = 'overvann';
  r.koder['vann 110'].dim = 125;
  const rettet = RorEksport.sosi(app, lag());
  paastand('SOSI: ledningstypen og diameteren er kodetabellens', /\.\.LEDNINGSTYPE "Overvann"\r\n\.\.DIAMETER 125/.test(rettet));
  r.koder['vann 110'].system = 'vann';
  r.koder['vann 110'].dim = 110;
  const gl = RorEksport.geojson(app, ires).features.find(f => f.properties.type === 'ror');
  paastand('GeoJSON: ledningstypen på røret', gl && gl.properties.ledningstype === 'Vann' && gl.properties.dim_mm === 110);
  /* DET SOM IKKE ER MED: PKT uten type, den slåtte av kummen og hydranten
     som ikke er «Med». KOF-hodet sier det; SOSI-fila har bare innmålingen. */
  const ute = RorEksport.utelatt(app, ires);
  paastand('utelatt: punkt uten type, med koden', ute.some(m => /1 punkt uten type \(«PKT» 1\)/.test(m)), ute.join(' | '));
  paastand('utelatt: koden som ikke er «Med»', ute.some(m => /1 punkt med koder som ikke er krysset av for «Med» \(«hydrant» 1\)/.test(m)));
  paastand('utelatt: punktet som er slått av', ute.some(m => /1 punkt som er slått av/.test(m)));
  paastand('utelatt: står i KOF-hodet', /punkt uten type/.test(RorEksport.kof(app, ires)));
  paastand('utelatt: ikke i SOSI-fila', !/^!/m.test(sos));
  paastand('utelatt: ingenting for et tegnet anlegg', RorEksport.utelatt(app, Object.assign({}, ires, { plan: true })).length === 0);
  const ider = (sos.match(/^\.(KURVE|PUNKT) (\d+):/gm) || []).map(s => +s.match(/\d+/)[0]);
  paastand('SOSI: hvert objekt har sin egen id', new Set(ider).size === ider.length && ider.length === 5, ider.join(','));
  const kof = RorEksport.kof(app, ires);
  paastand('KOF: punktene med kort kode og målt høyde', /P1\s+KUM\s+6500000\.200\s+500010\.000\s+101\.234/.test(kof)
    && /PUMPEST/.test(kof), kof);
  paastand('KOF: hodet sier hva hvert punkt er', /P1 = kum 1000 \(Kum\)/.test(kof));
  const lx = RorEksport.landxml(app, ires);
  paastand('LandXML: CgPoint med koden og typen', /<CgPoints name="Punkt">/.test(lx)
    && /<CgPoint name="P1" code="kum 1000" desc="Kum">6500000\.2000 500010\.0000 101\.2340<\/CgPoint>/.test(lx));
  const dxf = RorEksport.dxf(app, ires);
  paastand('DXF: punkt på lag per type, med koden som tekst', /\nPOINT\r?\n8\r?\nPUNKT_KUM\r?\n/.test(dxf) && /\nkum 1000\r?\n/.test(dxf));
  const gj = RorEksport.geojson(app, ires);
  const gk = gj.features.find(f => f.properties.kode === 'kum 1000');
  paastand('GeoJSON: punktet med type, kode og høyde', gk && gk.properties.punkttype === 'Kum' && gk.properties.hoyde === 101.234
    && gk.geometry.type === 'Point');
  // brukeren retter typen i kodetabellen: PKT er en kum, ventilen skal ikke med
  r.koder.PKT.punkttype = 'kum';
  r.koder['stengeventil 110'].punkttype = '';
  ires = lag();
  paastand('kodetabellen vinner over det koden sier', RorEksport.punktobjekter(app, ires).map(q => q.id).sort().join(',') === 'fm,k1,ps,pst');
  // et punkt gitt nytt navn følger den nye koden
  Ror.giNavn(r, ['fm'], 'kum 600');
  ires = lag();
  const fm = RorEksport.punktobjekter(app, ires).find(q => q.id === 'fm');
  paastand('«Gi navn» på et punkt: ny kode og typen den sier', fm && fm.kode === 'kum 600' && fm.objtype === 'Kum');
  // et anlegg med bare punkt kan også tas ut
  const bare = Object.assign(Ror.nyRor(), { punkter: [pkt('k9', 1, 'kum', 0, 0, 10)] });
  bare.koder = Ror.koderFra(bare.punkter, {});
  const bapp = { P: { navn: 'Bare kum', ror: bare }, sone: 32 };
  const bb = Ror.byggLinjer(bare, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  const bres = { type: 'ror', sone: 32, bygg: bb, linjer: bb.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 };
  let feilBare = '';
  try { RorEksport.sosi(bapp, bres); RorEksport.kof(bapp, bres); RorEksport.landxml(bapp, bres); RorEksport.dxf(bapp, bres); }
  catch (e) { feilBare = e.message; }
  paastand('bare kummer, ingen rør: fila skrives', !feilBare, feilBare);
  // et tegnet anlegg har ingen målte punkt
  paastand('tegnet anlegg: ingen målte punkt', RorEksport.punktobjekter(app, Object.assign({}, ires, { plan: true })).length === 0);
  // prosjektfila: en ukjent type fjernes, '' og en kjent står
  const P = Pr.klargjor({ navn: 'p', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror', ror: { punkter: punkterIn,
    koder: { 'kum 1000': { form: 'punkt', punkttype: 'kum' }, PKT: { form: 'punkt', punkttype: '' }, x: { form: 'punkt', punkttype: 'tull' } } } }] });
  const kk = P.anlegg[0].ror.koder;
  paastand('prosjektfila: kjent type og «ikke i eksporten» står, ukjent fjernes',
    kk['kum 1000'].punkttype === 'kum' && kk.PKT.punkttype === '' && !('punkttype' in kk.x));
  paastand('uten typen i tabellen gjelder det koden sier', Ror.punkttypeAv({}, 'kum') === 'kum' && Ror.punkttypeAv(undefined, 'PKT') === '');
}

console.log('\nLegg inn punkt: en kum eller pumpestasjon som ikke er målt');
{
  const Pr = require(js('prosjektform.js'));
  const pkt = (id, nr, kode, x, y, z) => ({ id, nr, kode, o: X0 + x, n: Y0 + y, z });
  const lagRor = () => {
    const punkter = [0, 10, 20].map((x, i) => pkt('v' + i, i + 1, 'vann 110', x, 0, 100));
    const r = Object.assign(Ror.nyRor(), { punkter });
    r.koder = Ror.koderFra(punkter, {});
    return r;
  };
  const r = lagRor();
  const a = Ror.leggInnPunkt(r, { kode: 'pumpestasjon', type: 'pumpestasjon', o: X0 + 25, n: Y0 + 4, z: 101.2351 });
  paastand('punktet er lagt inn som en retting, merket lagt til', !!a.id && r.retting.nye.length === 1
    && r.punkter.some(p => p.id === a.id && p.lagtTil && p.z === 101.235 && p.nr === 4), JSON.stringify(r.retting.nye));
  paastand('  uten strekk – det står for seg selv', !('paaStrekk' in r.retting.nye[0]));
  paastand('  ny kode: punkt, med typen som ble valgt', r.koder.pumpestasjon.form === 'punkt'
    && r.koder.pumpestasjon.punkttype === 'pumpestasjon' && r.koder.pumpestasjon.vis !== false);
  const b = Ror.leggInnPunkt(r, { kode: 'KS', type: 'kum', o: X0 + 5, n: Y0 + 1, z: 100.5 });
  paastand('  en kode som ikke sier noe, får typen som ble valgt', !!b.id && r.koder.KS.punkttype === 'kum' && r.koder.KS.form === 'punkt');
  paastand('en ledningskode avvises', /ledning/.test(Ror.leggInnPunkt(r, { kode: 'vann 110', type: 'kum', o: X0, n: Y0, z: 1 }).feil || ''));
  paastand('uten høyde avvises', !!Ror.leggInnPunkt(r, { kode: 'kum', type: 'kum', o: X0, n: Y0, z: NaN }).feil);
  paastand('uten kode avvises', !!Ror.leggInnPunkt(r, { kode: '  ', type: 'kum', o: X0, n: Y0, z: 1 }).feil);
  paastand('de avviste la ikke inn noe', r.retting.nye.length === 2);
  const bygg = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  paastand('  røret er som før – punktene er ikke en del av det', bygg.linjer.length === 1 && bygg.linjer[0].punkter.length === 3);
  const app = { P: { navn: 'Prøve', ror: r }, sone: 32 };
  const res = { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 };
  const sos = RorEksport.sosi(app, res);
  paastand('SOSI: pumpestasjonen står som et vanlig punkt – ingen merknad om at den er lagt til',
    /\.\.OBJTYPE Pumpestasjon\r\n\.\.NAVN "pumpestasjon"\r\n\.\.NØH\r\n6500004000 500025000 101235/.test(sos)
    && !/MERKNAD|innmålt|lagt til/i.test(sos), sos.slice(-300));
  paastand('KOF: hodet sier at punktet ikke er målt', /pumpestasjon \(Pumpestasjon\) – lagt til, ikke målt/.test(RorEksport.kof(app, res)));
  paastand('LandXML: desc sier det', /desc="Pumpestasjon – lagt til, ikke målt"/.test(RorEksport.landxml(app, res)));
  paastand('DXF: teksten sier det', /\npumpestasjon \(lagt til\)\r?\n/.test(RorEksport.dxf(app, res)));
  paastand('GeoJSON: lagt_til', RorEksport.geojson(app, res).features.some(f => f.properties.kode === 'pumpestasjon' && f.properties.lagt_til === true));
  paastand('svaret sier hvor mange som er lagt til', RorEksport.utelatt(app, res).some(m => /Med, men lagt til, ikke målt: 2 punkt/.test(m)),
    RorEksport.utelatt(app, res).join(' | '));
  paastand('  og for SOSI at de står som vanlige punkt', RorEksport.utelatt(app, res, { sosi: true })
    .some(m => /lagt til, ikke målt: 2 punkt .* står som vanlige punkt i fila/.test(m)));
  // et målt punkt får ingen merknad
  const m = lagRor();
  m.punkter.push(pkt('k', 9, 'kum', 3, 1, 100));
  m.koder = Ror.koderFra(m.punkter, m.koder);
  const mb = Ror.byggLinjer(m, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  const ms = RorEksport.sosi({ P: { navn: 'm', ror: m }, sone: 32 }, { type: 'ror', sone: 32, bygg: mb, linjer: mb.linjer, kummer: [] });
  paastand('et målt punkt har ingen merknad', /\.\.OBJTYPE Kum/.test(ms) && !/MERKNAD/.test(ms));
  // hent fra Makin: punktet brukeren la inn, står
  const u = Ror.byttPunkter(r, lagRor().punkter);
  r.punkter = u.punkter;
  Ror.rensRetting(r, new Set(u.punkter.map(p => p.id)));
  Ror.brukRetting(r);
  paastand('etter «Hent fra Makin» står punktene som er lagt inn', r.punkter.filter(p => p.lagtTil).length === 2 && u.borte === 0);
  // prosjektfila
  const P = Pr.klargjor(JSON.parse(JSON.stringify({ navn: 'p', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror', ror: r }] })));
  const pr = P.anlegg[0].ror;
  paastand('prosjektfila: punktet og kodens type står', pr.punkter.some(p => p.lagtTil && p.kode === 'pumpestasjon')
    && pr.koder.pumpestasjon.punkttype === 'pumpestasjon');
}

/* ---------------- SOSI fra origo ---------------- */
console.log('\nSOSI fra origo: tallene i fila passer i 32 bit');
{
  const X = 500000, Y = 6500000;
  const pk = [0, 10, 20].map((x, i) => ({ id: 'o' + i, nr: i + 1, kode: 'vann 110', o: X + x, n: Y + 0.5, z: 10 + i }));
  const rr = Object.assign(Ror.nyRor(), { punkter: pk, sone: 32 });
  rr.koder = Ror.koderFra(pk, {});
  const bb = Ror.byggLinjer(rr, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  const raa = RorEksportEkte.sosi({ P: { navn: 'o', ror: rr }, sone: 32 }, { type: 'ror', sone: 32, bygg: bb, linjer: bb.linjer, kummer: [] });
  const tall = raa.split('\r\n').filter(r => /^-?\d+ -?\d+ -?\d+$/.test(r));
  paastand('origo i det nedre hjørnet, i meter', raa.includes('...ORIGO-NØ 6500000 500000\r\n...ENHET 0.001'));
  paastand('første punkt: 500 mm nord, 0 øst, høyden som den er', tall[0] === '500 0 10000', tall[0]);
  paastand('ingen tall over 2^31 – med origo 0 0 ble nord 6 500 000 500', tall.every(r => r.split(' ').every(x => Math.abs(+x) < 2 ** 31)));
}

/* ---------------- sluttsum ---------------- */
console.log(`\n${ok} tester ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
