'use strict';
/**
 * Ny høyde på innmålte punkt og rør – se Ror.settHoyde og Ror.hevSenk.
 *
 *   node test/rorhoydeprove.js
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
  const punkter = bokstaver.map((b, i) => ({ id: b, nr: i + 1, kode: 'vann 110', o: X0 + i * 10, n: Y0, z: +(100 + i * 0.1).toFixed(3) }))
    .concat([0, 1, 2].map(i => ({ id: 's' + i, nr: 20 + i, kode: 'spill 160', o: X0 + 30 + i * 10, n: Y0 + 3, z: 99 })));
  const r = Object.assign(Ror.nyRor(), { punkter });
  r.koder = Ror.koderFra(punkter, {});
  return r;
}
const pkt = (r, id) => r.punkter.find(q => q.id === id);
const naer = (a, b) => Math.abs(a - b) < 1e-9;

/* ------------------------------------------------------------------ */
console.log('\n1. Ny høyde på ett målt punkt');
{
  const r = anlegg();
  paastand('en ny retting har en tom liste med høyder', JSON.stringify(Ror.nyRetting().hoyde) === '{}');
  paastand('settHoyde svarer ja', Ror.settHoyde(r, 'e', 99.75) === true);
  Ror.brukRetting(r);
  const e = pkt(r, 'e');
  paastand('punktet har den nye høyden', e.z === 99.75, e.z);
  paastand('og den målte står', e.maaltZ === 100.4, e.maaltZ);
  paastand('innmalt gir den målte høyden', Ror.innmalt(e).z === 100.4 && Ror.innmalt(e).maaltZ === undefined);
  paastand('stedet og navnet står', e.o === X0 + 40 && e.n === Y0 && e.kode === 'vann 110');
  paastand('rettingen står i retting.hoyde', r.retting.hoyde.e === 99.75, JSON.stringify(r.retting.hoyde));
  Ror.brukRetting(r);
  paastand('brukRetting to ganger endrer ingenting', pkt(r, 'e').z === 99.75 && pkt(r, 'e').maaltZ === 100.4);

  // tilbake til det målte (innen en halv millimeter) er ingen retting
  Ror.settHoyde(r, 'e', 100.4002);
  Ror.brukRetting(r);
  paastand('tilbake til målt høyde: rettingen er borte', !('e' in r.retting.hoyde));
  paastand('og punktet har den målte høyden', pkt(r, 'e').z === 100.4 && pkt(r, 'e').maaltZ === undefined);
  paastand('ukjent id gir nei', Ror.settHoyde(r, 'finnes ikke', 90) === false);
  paastand('en høyde som ikke er et tall gir nei', Ror.settHoyde(r, 'e', NaN) === false && !('e' in r.retting.hoyde));
}

console.log('\n2. Hev eller senk en hel bit');
{
  const r = anlegg();
  const n = Ror.hevSenk(r, ['d', 'e', 'f', 'g'], -0.3);
  paastand('fire punkt ble senket', n === 4, n);
  Ror.brukRetting(r);
  paastand('alle fire er 0,3 m lavere enn målt', ['d', 'e', 'f', 'g'].every(id => naer(pkt(r, id).z, pkt(r, id).maaltZ - 0.3)),
    ['d', 'e', 'f', 'g'].map(id => pkt(r, id).z).join(', '));
  paastand('resten står', ['a', 'b', 'c', 'h', 'i', 'j'].every(id => pkt(r, id).maaltZ === undefined));
  Ror.hevSenk(r, ['d', 'e'], -0.2);
  Ror.brukRetting(r);
  paastand('en gang til legges til: d er 0,5 m lavere', naer(pkt(r, 'd').z, 99.8), pkt(r, 'd').z);
  paastand('høydene rundes til millimeter', ['d', 'e', 'f', 'g'].every(id => pkt(r, id).z === +pkt(r, id).z.toFixed(3)));
  paastand('0 m endrer ingenting', Ror.hevSenk(r, ['a', 'b'], 0) === 0 && !('a' in r.retting.hoyde));
  // heve tilbake til det målte tar rettingen bort
  Ror.hevSenk(r, ['f', 'g'], 0.3);
  Ror.brukRetting(r);
  paastand('hevet tilbake: f og g er som målt', !('f' in r.retting.hoyde) && !('g' in r.retting.hoyde) && pkt(r, 'f').z === 100.5);
  const b = Ror.byggLinjer(r, MAL, iFila);
  const l = b.linjer.find(x => x.kode === 'vann 110');
  paastand('ledningen bruker de nye høydene', l && naer(l.punkter.find(p => p.id === 'd').z, 99.8));
}

console.log('\n3. Et punkt brukeren har lagt til, får høyden rett i punktet');
{
  const r = anlegg();
  r.retting.nye.push({ id: '+1', nr: 99, kode: 'vann 110', o: X0 + 95, n: Y0, z: 101, paaStrekk: ['j', 'i'] });
  Ror.brukRetting(r);
  Ror.hevSenk(r, ['i', '+1'], -1);
  Ror.brukRetting(r);
  paastand('det nye punktet er senket i retting.nye', r.retting.nye[0].z === 100 && !('+1' in r.retting.hoyde));
  paastand('og har ingen målt høyde', pkt(r, '+1').z === 100 && pkt(r, '+1').maaltZ === undefined);
  paastand('det målte ved siden av er også senket', naer(pkt(r, 'i').z, 99.8));
}

console.log('\n4. Ny fil og Hent fra Makin: høyden står');
{
  const r = anlegg();
  Ror.settHoyde(r, 'd', 99.5);
  Ror.brukRetting(r);
  // samme punkt målt likt i en ny fil: ingenting er endret
  let sam = Ror.slaSammen(r.punkter, anlegg().punkter);
  paastand('slaSammen sammenligner med den målte høyden', sam.endret === 0, sam.endret);
  r.punkter = sam.punkter;
  Ror.brukRetting(r);
  paastand('og høyden brukeren satte, står', pkt(r, 'd').z === 99.5 && pkt(r, 'd').maaltZ === 100.3);
  // målt på nytt med en annen høyde: endret, men høyden brukeren satte står over
  const ny = anlegg().punkter;
  ny.find(p => p.id === 'd').z = 100.1;
  sam = Ror.slaSammen(r.punkter, ny);
  paastand('målt på nytt: endret', sam.endret === 1 && pkt(sam, 'd').maaltZ === undefined, sam.endret);
  r.punkter = sam.punkter;
  Ror.brukRetting(r);
  paastand('høyden brukeren satte står over den nye målingen', pkt(r, 'd').z === 99.5 && pkt(r, 'd').maaltZ === 100.1);

  // byttPunkter: et punkt som er borte, tar høyden med seg
  Ror.settHoyde(r, 'e', 99);
  const u = Ror.byttPunkter(r, anlegg().punkter.filter(p => p.id !== 'e'));
  paastand('d er ikke endret – det sammenlignes med det målte', u.endret === 1, u.endret);
  paastand('høyden på e teller som en retting som forsvinner', u.rettingerBorte === 1, u.rettingerBorte);
  r.punkter = u.punkter;
  Ror.rensRetting(r, new Set(u.punkter.map(p => p.id)));
  paastand('e er tatt ut av rettingen', JSON.stringify(r.retting.hoyde) === '{"d":99.5}', JSON.stringify(r.retting.hoyde));
}

console.log('\n5. Slå sammen røranlegg tar høydene med');
{
  const a = anlegg(), b = anlegg();
  Ror.settHoyde(a, 'b', 99);
  for (const p of b.punkter) p.o += 1000;
  Ror.settHoyde(b, 'c', 98);
  const s = Ror.slaSammenAnlegg([a, b], 32).ror;
  paastand('høyden følger den nye id-en', s.retting.hoyde['c (2)'] === 98 && pkt(s, 'c (2)').z === 98, JSON.stringify(s.retting.hoyde));
  paastand('og høyden fra det første står, med det målte', pkt(s, 'b').z === 99 && pkt(s, 'b').maaltZ === 100.1);
}

console.log('\n6. Prosjektfila: høydene lagres og leses, søppel renses');
{
  const r = anlegg();
  Ror.hevSenk(r, ['d', 'e'], -0.25);
  Ror.brukRetting(r);
  const fil = JSON.parse(JSON.stringify({ navn: 'n', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror', ror: r }] }));
  fil.anlegg[0].ror.retting.hoyde.x = 'tull';
  fil.anlegg[0].ror.retting.hoyde.y = { z: 1 };
  fil.anlegg[0].ror.punkter.find(p => p.id === 'a').maaltZ = 'tull';
  const P = Prosjektform.klargjor(fil);
  const ror = P.anlegg[0].ror;
  paastand('høydene står', JSON.stringify(ror.retting.hoyde) === '{"d":100.05,"e":100.15}', JSON.stringify(ror.retting.hoyde));
  paastand('punktet har den nye og den målte', pkt(ror, 'd').z === 100.05 && pkt(ror, 'd').maaltZ === 100.3);
  paastand('en målt høyde som ikke er et tall, er borte', pkt(ror, 'a').maaltZ === undefined && pkt(ror, 'a').z === 100);
  const gammel = Prosjektform.klargjor({ navn: 'g', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror',
    ror: { punkter: anlegg().punkter, retting: { av: [], brudd: [], koble: [] } } }] });
  paastand('en gammel fil uten høyder får en tom liste', JSON.stringify(gammel.anlegg[0].ror.retting.hoyde) === '{}');
  const rart = Prosjektform.klargjor({ navn: 'g', aktivt: 'r1', anlegg: [{ id: 'r1', type: 'ror',
    ror: { punkter: anlegg().punkter, retting: { hoyde: [1, 2] } } }] });
  paastand('høyder som ikke er et objekt blir tomt', JSON.stringify(rart.anlegg[0].ror.retting.hoyde) === '{}');
}

console.log('\n7. Eksporten bruker den nye høyden');
{
  const r = anlegg();
  Ror.settHoyde(r, 'e', 97.123);
  Ror.brukRetting(r);
  const bygg = Ror.byggLinjer(r, MAL, iFila);
  const res = { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), bakkefaktor: 1 };
  const kof = RorEksport.kof({ P: { navn: 'Prøve', ror: r }, sone: 32 }, res);
  paastand('KOF-fila har den nye høyden', /97\.123/.test(kof));
  paastand('og ikke den målte', !/100\.400/.test(kof));
}

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
