'use strict';
/**
 * «Gi navn»: en bit av en ledning får en annen kode – se Ror.giNavn.
 *
 *   node test/rornavnprove.js
 *
 * Punktene er oppdiktet: en rett ledning «vann 110» med ti punkt, 10 m
 * mellom hvert, og en «spill 160» 3 m ved siden av.
 */
const path = require('path');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Ror = require(js('ror.js'));
global.RorPlan = require(js('rorplan.js'));
global.Eksport = require(js('eksport.js'));
const Ror = global.Ror;
const RorEksport = require(js('roreksport.js'));
const Prosjektform = require(js('prosjektform.js'));

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}

const X0 = 500000, Y0 = 6500000;
const iFila = p => ({ x: p.o, y: p.n });
const MAL = { maksAvstand: 25 };
const bokstaver = 'abcdefghij'.split('');
function anlegg() {
  const punkter = bokstaver.map((b, i) => ({ id: b, nr: i + 1, kode: 'vann 110', o: X0 + i * 10, n: Y0, z: 100 + i * 0.1 }))
    .concat([0, 1, 2].map(i => ({ id: 's' + i, nr: 20 + i, kode: 'spill 160', o: X0 + 30 + i * 10, n: Y0 + 3, z: 99 })));
  const r = Object.assign(Ror.nyRor(), { punkter });
  r.koder = Ror.koderFra(punkter, {});
  return r;
}
const kodene = b => b.linjer.map(l => l.kode + ':' + l.punkter.map(p => p.id).join('')).sort().join(' | ');

/* ------------------------------------------------------------------ */
console.log('\n1. Klipp med Bryt, gi biten nytt navn');
{
  const r = anlegg();
  r.koder['vann 110'].dim = 110;
  r.retting.brudd.push(['c', 'd'], ['g', 'h']);
  const n = Ror.giNavn(r, ['d', 'e', 'f', 'g'], 'vann 110 B');
  paastand('fire punkt fikk nytt navn', n === 4, n);
  const b = Ror.byggLinjer(r, MAL, iFila);
  paastand('tre vannledninger: to biter med gammelt navn, én med nytt',
    kodene(b) === 'spill 160:s0s1s2 | vann 110 B:defg | vann 110:abc | vann 110:hij', kodene(b));
  paastand('bruddene teller ikke som «uten treff»', b.bruddUtenTreff === 0, b.bruddUtenTreff);
  const p = r.punkter.find(q => q.id === 'e');
  paastand('punktet har nytt navn, og det målte står', p.kode === 'vann 110 B' && p.maaltKode === 'vann 110');
  paastand('innmalt gir det målte navnet', Ror.innmalt(p).kode === 'vann 110' && Ror.innmalt(p).maaltKode === undefined);
  paastand('høyden og stedet står', p.z === 100.4 && p.o === X0 + 40 && p.n === Y0);
  const k = r.koder['vann 110 B'];
  paastand('ny kode får rad: vann, ⌀110 (arvet), vannfarge, med', k && k.form === 'linje' && k.system === 'vann'
    && k.dim === 110 && k.farge === 'vann' && k.vis === true, JSON.stringify(k));
  paastand('og huskes som ikke samme rør som den gamle', (r.ikkeSamme || []).length === 1);
  const forslag = Ror.forslagSammen(r, iFila, 25);
  paastand('så forslaget om å slå dem sammen kommer ikke', !forslag.some(f => [f.fra, f.til].includes('vann 110 B')),
    JSON.stringify(forslag.map(f => f.fra + '→' + f.til)));

  // navnet tilbake: rettingen forsvinner, og ledningen er som den var (med bruddene)
  const m = Ror.giNavn(r, ['d', 'e', 'f', 'g'], 'vann 110');
  paastand('tilbake til målt navn: fire punkt endret', m === 4, m);
  paastand('rettingen er borte', Object.keys(r.retting.navn).length === 0);
  paastand('ingen maaltKode igjen', r.punkter.every(q => q.maaltKode === undefined));
  Ror.giNavn(r, ['d'], 'vann 110 B');
  Ror.giNavn(r, ['d'], null);
  paastand('null tar også navnet bort', !('d' in r.retting.navn) && r.punkter.find(q => q.id === 'd').kode === 'vann 110');
  paastand('tomt navn endrer ingenting', Ror.giNavn(r, ['d'], '  ') === 0);
  paastand('ukjent id endrer ingenting', Ror.giNavn(r, ['finnes ikke'], 'x 110') === 0 && !r.koder['x 110']);
}

console.log('\n2. Biten til en kode som finnes – den blir en del av den ledningen');
{
  const r = anlegg();
  // sjåføren har målt to vannpunkt som spillvann; de ligger i forlengelsen av spillet
  r.punkter.push({ id: 's3', nr: 23, kode: 'vann 110', o: X0 + 60, n: Y0 + 3, z: 99 },
    { id: 's4', nr: 24, kode: 'vann 110', o: X0 + 70, n: Y0 + 3, z: 99 });
  r.retting.brudd.push(['s4', 'h'], ['f', 's3'], ['g', 's4'], ['e', 's3'], ['h', 's3'], ['g', 's3'], ['f', 's4'], ['i', 's4']);
  let b = Ror.byggLinjer(r, MAL, iFila);
  paastand('før: s3 og s4 er ikke med i spillvannet', !b.linjer.some(l => l.kode === 'spill 160' && l.punkter.some(p => p.id === 's3')));
  const forKoder = Object.keys(r.koder).length;
  Ror.giNavn(r, ['s3', 's4'], 'spill 160');
  b = Ror.byggLinjer(r, MAL, iFila);
  const sp = b.linjer.filter(l => l.kode === 'spill 160');
  paastand('etter: én spillvannsledning med fem punkt', sp.length === 1 && sp[0].punkter.length === 5, kodene(b));
  paastand('ingen ny rad i kodetabellen', Object.keys(r.koder).length === forKoder);
  paastand('ingen «ikke samme» for en kode som finnes', !(r.ikkeSamme || []).length);
}

console.log('\n3. Nytt navn som sier noe annet enn det gamle');
{
  const r = anlegg();
  Ror.giNavn(r, ['a', 'b'], 'overvann 250');
  const k = r.koder['overvann 250'];
  paastand('systemet og dimensjonen fra navnet', k.system === 'overvann' && k.dim === 250 && k.farge === 'overvann', JSON.stringify(k));
  const r2 = anlegg();
  delete r2.koder['vann 110'];
  Ror.giNavn(r2, ['a', 'b'], 'VL 90');
  paastand('uten rad for den gamle koden: tolkningen', r2.koder['VL 90'] && r2.koder['VL 90'].form === 'linje');
}

console.log('\n4. Linjer fra fila deles der navnet skifter');
{
  const r = anlegg();
  r.filLinjer = [{ navn: 'L1', punkter: bokstaver.slice() }];
  let b = Ror.byggLinjer(r, MAL, iFila);
  paastand('før: én linje fra fila', b.linjer.filter(l => l.fraFil).length === 1);
  Ror.giNavn(r, ['d', 'e', 'f'], 'vann 110 B');
  b = Ror.byggLinjer(r, MAL, iFila);
  paastand('etter: tre biter fra fila', kodene({ linjer: b.linjer.filter(l => l.fraFil) })
    === 'vann 110 B:def | vann 110:abc | vann 110:ghij', kodene({ linjer: b.linjer.filter(l => l.fraFil) }));
  // et flertall med nytt navn tar ikke resten med seg
  Ror.giNavn(r, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'vann 110 B');
  b = Ror.byggLinjer(r, MAL, iFila);
  paastand('resten beholder koden den ble målt med', kodene({ linjer: b.linjer.filter(l => l.fraFil) })
    === 'vann 110 B:abcdefg | vann 110:hij', kodene({ linjer: b.linjer.filter(l => l.fraFil) }));
}

console.log('\n5. Hent fra Makin: navnet står, men ikke for punkt som er borte');
{
  const r = anlegg();
  Ror.giNavn(r, ['d', 'e'], 'vann 110 B');
  const nye = anlegg().punkter.filter(p => p.id !== 'e');
  nye.find(p => p.id === 'a').kode = 'vann 110';
  const u = Ror.byttPunkter(r, nye);
  paastand('d er ikke «endret» – det sammenlignes med det målte navnet', u.endret === 0, u.endret);
  paastand('navnet på e teller som en retting som forsvinner', u.rettingerBorte === 1, u.rettingerBorte);
  r.punkter = u.punkter;
  Ror.rensRetting(r, new Set(u.punkter.map(p => p.id)));
  Ror.brukRetting(r);
  paastand('d har fortsatt nytt navn', r.punkter.find(p => p.id === 'd').kode === 'vann 110 B');
  paastand('e er tatt ut av rettingen', JSON.stringify(r.retting.navn) === '{"d":"vann 110 B"}', JSON.stringify(r.retting.navn));
  // ny fil der d er målt på nytt med en annen kode: slaSammen bytter, brukRetting gir navnet igjen
  const sam = Ror.slaSammen(r.punkter, [{ id: 'd', nr: 4, kode: 'VL 110', o: X0 + 30, n: Y0, z: 100.3 }]);
  r.punkter = sam.punkter;
  paastand('slaSammen ser at koden er målt på nytt', sam.endret === 1 && r.punkter.find(p => p.id === 'd').maaltKode === undefined);
  Ror.brukRetting(r);
  const d = r.punkter.find(p => p.id === 'd');
  paastand('og navnet brukeren ga, står over det nye målte', d.kode === 'vann 110 B' && d.maaltKode === 'VL 110');
}

console.log('\n6. Et punkt brukeren har lagt til, kan også få nytt navn');
{
  const r = anlegg();
  r.retting.nye.push({ id: '+1', nr: 99, kode: 'vann 110', o: X0 + 95, n: Y0, z: 101, paaStrekk: ['j', 'i'] });
  Ror.brukRetting(r);
  Ror.giNavn(r, ['+1'], 'vann 110 B');
  Ror.brukRetting(r);
  const p = r.punkter.find(q => q.id === '+1');
  paastand('nytt navn på et lagt-til punkt, og det står etter brukRetting', p.kode === 'vann 110 B' && p.maaltKode === 'vann 110');
}

console.log('\n7. Slå sammen røranlegg tar navnene med');
{
  const a = anlegg(), b = anlegg();
  Ror.giNavn(a, ['b'], 'vann 110 B');
  // det andre anlegget har punkt med samme id andre steder – de får nye id-er
  for (const p of b.punkter) p.o += 1000;
  Ror.giNavn(b, ['c'], 'vann 110 C');
  const s = Ror.slaSammenAnlegg([a, b], 32);
  const ut = s.ror;
  const c2 = ut.punkter.find(p => p.id === 'c (2)');
  paastand('navnet følger den nye id-en', ut.retting.navn['c (2)'] === 'vann 110 C' && c2 && c2.kode === 'vann 110 C',
    JSON.stringify(ut.retting.navn));
  paastand('og navnet fra det første står', ut.punkter.find(p => p.id === 'b').kode === 'vann 110 B');
  paastand('punktene bærer det målte navnet inn', ut.punkter.find(p => p.id === 'b').maaltKode === 'vann 110');
}

console.log('\n8. Prosjektfila: navnet lagres og leses, søppel renses');
{
  const r = anlegg();
  Ror.giNavn(r, ['d', 'e'], 'vann 110 B');
  const fil = JSON.parse(JSON.stringify({ navn: 'n', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror', ror: r }] }));
  fil.anlegg[0].ror.retting.navn.x = { tull: 1 };
  fil.anlegg[0].ror.retting.navn.y = '  ';
  const P = Prosjektform.klargjor(fil);
  const ror = P.anlegg[0].ror;
  paastand('navnene står', JSON.stringify(ror.retting.navn) === '{"d":"vann 110 B","e":"vann 110 B"}', JSON.stringify(ror.retting.navn));
  paastand('punktet har det nye og det målte', ror.punkter.find(p => p.id === 'd').kode === 'vann 110 B'
    && ror.punkter.find(p => p.id === 'd').maaltKode === 'vann 110');
  const gammel = Prosjektform.klargjor({ navn: 'g', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror',
    ror: { punkter: anlegg().punkter, retting: { av: [], brudd: [], koble: [] } } }] });
  paastand('en gammel fil uten navn får en tom liste', JSON.stringify(gammel.anlegg[0].ror.retting.navn) === '{}');
  const rart = Prosjektform.klargjor({ navn: 'g', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror',
    ror: { punkter: anlegg().punkter, retting: { navn: ['tull'] } } }] });
  paastand('navn som ikke er et objekt blir tomt', JSON.stringify(rart.anlegg[0].ror.retting.navn) === '{}');
}

console.log('\n9. Eksporten bruker det nye navnet');
{
  const r = anlegg();
  r.retting.brudd.push(['c', 'd'], ['g', 'h']);
  Ror.giNavn(r, ['d', 'e', 'f', 'g'], 'vann 110 B');
  const bygg = Ror.byggLinjer(r, MAL, iFila);
  const res = { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), bakkefaktor: 1 };
  const d = RorEksport.punkter({ P: { ror: r }, sone: 32 }, res);
  const b = d.find(x => x.kode === 'vann 110 B');
  paastand('ledningen eksporteres med nytt navn og ⌀110', b && b.k.dim === 110 && b.linje.punkter.length === 4);
  const kof = RorEksport.kof({ P: { navn: 'Prøve', ror: r }, sone: 32 }, res);
  paastand('og KOF-fila har navnet', /vann 110 B/.test(kof));
}

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
