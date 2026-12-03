'use strict';
/**
 * Stikkledning: et nytt rør som går ut fra et rør som finnes, med sitt eget
 * navn og sin egen dimensjon – se Ror.leggTilStikk og Ror.avsluttStikk.
 *
 *   node test/rorstikkprove.js
 *
 * Punktene er oppdiktet: en rett ledning «vann 110» med ti punkt, 10 m
 * mellom hvert, og en «spill 160» lenger ut.
 */
const path = require('path');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Ror = require(js('ror.js'));
const Ror = global.Ror;

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj !== undefined ? '  ' + detalj : ''}`); }
}

const X0 = 500000, Y0 = 6500000;
const iFila = p => ({ x: p.o, y: p.n });
const MAL = { maksAvstand: 25 };
const bokstaver = 'abcdefghij'.split('');
function anlegg(medFilLinje) {
  const punkter = bokstaver.map((b, i) => ({ id: b, nr: i + 1, kode: 'vann 110', o: X0 + i * 10, n: Y0, z: +(100 + i * 0.1).toFixed(3) }))
    .concat([0, 1, 2].map(i => ({ id: 's' + i, nr: 20 + i, kode: 'spill 160', o: X0 + i * 10, n: Y0 + 80, z: 99 })));
  const r = Object.assign(Ror.nyRor(), { punkter });
  r.koder = Ror.koderFra(punkter, {});
  if (medFilLinje) r.filLinjer = [{ punkter: bokstaver.slice() }];
  return r;
}
const linjer = r => Ror.byggLinjer(r, MAL, iFila).linjer;
const medKode = (r, k) => linjer(r).filter(l => l.kode === k);
const naer = (a, b, t = 1e-6) => Math.abs(a - b) < t;

/* ------------------------------------------------------------------ */
console.log('\n1. Stikk fra midt på en strek, med et nytt navn');
{
  const r = anlegg();
  const stikk = { kode: 'vann 32', fra: { paaStrekk: ['c', 'd'], o: X0 + 25, n: Y0 } };
  const a = Ror.leggTilStikk(r, stikk, X0 + 25, Y0 + 10);
  paastand('første punkt legges inn', a && a.id && !a.feil, JSON.stringify(a));
  Ror.leggTilStikk(r, stikk, X0 + 25, Y0 + 30);
  // 30 m – lenger enn maks avstand: punktene henger likevel sammen
  Ror.leggTilStikk(r, stikk, X0 + 25, Y0 + 60);
  const k = r.koder['vann 32'];
  paastand('det nye navnet står i kodetabellen som ledning', k && k.form === 'linje', JSON.stringify(k));
  paastand('med dimensjonen navnet sier', k && k.dim === 32, k && k.dim);
  paastand('og systemet til røret det går ut fra', k && k.system === 'vann', k && k.system);
  const kobling = r.punkter.find(p => p.id === stikk.kobling);
  paastand('et punkt er satt inn på hovedrøret der stikket går ut', kobling && kobling.lagtTil
    && kobling.kode === 'vann 110' && naer(kobling.o, X0 + 25) && naer(kobling.n, Y0), JSON.stringify(kobling));
  paastand('høyden der ligger på streken mellom c og d', kobling && naer(kobling.z, 100.25), kobling && kobling.z);
  const st = medKode(r, 'vann 32');
  paastand('stikket er ett rør', st.length === 1, st.length + ' rør');
  const l = st[0];
  paastand('fra hovedrøret og ut, med alle tre punktene', l && l.punkter.length === 4
    && l.punkter[0].id === stikk.kobling, l && l.punkter.map(p => p.id).join(' '));
  paastand('lengden telles på stikket: 60 m', l && naer(l.lengde, 60), l && l.lengde);
  paastand('alle punktene har høyden der det går ut', l && l.punkter.every(p => naer(p.z, 100.25)),
    l && l.punkter.map(p => p.z).join(' '));
  paastand('de nye punktene er merket som lagt til, ikke målt', l && l.punkter.slice(1).every(p => p.lagtTil));
  const hoved = medKode(r, 'vann 110');
  paastand('hovedrøret er fortsatt ett rør på 90 m', hoved.length === 1 && naer(hoved[0].lengde, 90),
    hoved.map(x => x.lengde).join(', '));
  paastand('stikket og hovedrøret huskes som ikke samme rør',
    (r.ikkeSamme || []).some(p => p.includes('vann 32') && p.includes('vann 110')), JSON.stringify(r.ikkeSamme));
  // lagres og hentes: alt står i rettingene
  const lagret = JSON.parse(JSON.stringify({ punkter: r.punkter.filter(p => !p.lagtTil), koder: r.koder, retting: r.retting, ikkeSamme: r.ikkeSamme }));
  const r2 = Object.assign(Ror.nyRor(), lagret);
  Ror.brukRetting(r2);
  const l2 = medKode(r2, 'vann 32')[0];
  paastand('etter lagring og henting er stikket det samme', l2 && naer(l2.lengde, 60) && l2.punkter.length === 4);
}

/* ------------------------------------------------------------------ */
console.log('\n2. Stikk fra et punkt som finnes, i en linje fra fila');
{
  const r = anlegg(true);
  const stikk = { kode: 'stikk A', dim: 40, fra: { id: 'e' } };
  Ror.leggTilStikk(r, stikk, X0 + 40, Y0 - 12);
  paastand('ingen punkt settes inn på hovedrøret', stikk.kobling === 'e'
    && r.punkter.filter(p => p.lagtTil).length === 1, stikk.kobling);
  paastand('punktet får høyden til e', naer(r.punkter.find(p => p.lagtTil).z, 100.4));
  const k = r.koder['stikk A'];
  paastand('dimensjonen som er skrevet, står i kodetabellen', k && k.dim === 40 && k.form === 'linje', JSON.stringify(k));
  const st = medKode(r, 'stikk A');
  paastand('ett punkt holder: stikket går fra e dit', st.length === 1 && st[0].punkter.length === 2
    && naer(st[0].lengde, 12), st.map(x => x.punkter.map(p => p.id).join(' ')).join(' | '));
  const hoved = medKode(r, 'vann 110');
  paastand('linja fra fila står hel', hoved.length === 1 && hoved[0].punkter.length === 10, hoved.length);
}

/* ------------------------------------------------------------------ */
console.log('\n3. Stikk på linja fra fila, midt på en strek');
{
  const r = anlegg(true);
  const stikk = { kode: 'vann 50', fra: { paaStrekk: ['g', 'h'], o: X0 + 65, n: Y0 } };
  Ror.leggTilStikk(r, stikk, X0 + 65, Y0 + 15);
  const hoved = medKode(r, 'vann 110');
  paastand('punktet står inne i linja fra fila', hoved.length === 1 && hoved[0].punkter.length === 11
    && hoved[0].punkter[7].id === stikk.kobling, hoved.map(x => x.punkter.map(p => p.id).join(' ')).join(' | '));
  paastand('og stikket går derfra', medKode(r, 'vann 50').length === 1 && naer(medKode(r, 'vann 50')[0].lengde, 15));
}

/* ------------------------------------------------------------------ */
console.log('\n4. Avslutt på et annet rør');
{
  const r = anlegg();
  const stikk = { kode: 'vann 32', fra: { id: 'b' } };
  paastand('uten punkt er det ingenting å avslutte', Ror.avsluttStikk(r, stikk, 's1') === false);
  Ror.leggTilStikk(r, stikk, X0 + 10, Y0 + 40);
  paastand('avslutt på punkt s1 i «spill 160»', Ror.avsluttStikk(r, stikk, 's1') === true);
  const st = medKode(r, 'vann 32');
  const ider = st[0] ? st[0].punkter.map(p => p.id) : [];
  paastand('stikket går fra b til s1', st.length === 1 && ider.includes('b') && ider.includes('s1')
    && naer(st[0].lengde, 80), ider.join(' '));
  const spill = medKode(r, 'spill 160');
  paastand('«spill 160» står som før', spill.length === 1 && spill[0].punkter.length === 3);
}

/* ------------------------------------------------------------------ */
console.log('\n5. Det som ikke går');
{
  const r = anlegg();
  r.koder.kum = Object.assign(Ror.tolkKode('kum'), { form: 'punkt', farge: 'punkt', vis: true });
  const foer = JSON.stringify(r.retting);
  const a = Ror.leggTilStikk(r, { kode: 'kum', fra: { id: 'b' } }, X0 + 10, Y0 + 5);
  paastand('en punktkode gir en feil', a && a.feil, JSON.stringify(a));
  paastand('og ingenting er endret', JSON.stringify(r.retting) === foer);
  const b = Ror.leggTilStikk(r, { kode: '  ', fra: { id: 'b' } }, X0 + 10, Y0 + 5);
  paastand('uten navn gir en feil', b && b.feil, JSON.stringify(b));
  const c = Ror.leggTilStikk(r, { kode: 'vann 32', fra: { id: 'finnes ikke' } }, X0 + 10, Y0 + 5);
  paastand('et punkt som ikke finnes, gir en feil', c && c.feil, JSON.stringify(c));
  paastand('og ingenting er endret her heller', JSON.stringify(r.retting) === foer && !r.koder['vann 32']);
}

/* ------------------------------------------------------------------ */
console.log('\n6. Samme navn som hovedrøret');
{
  const r = anlegg();
  const stikk = { kode: 'vann 110', fra: { paaStrekk: ['c', 'd'], o: X0 + 25, n: Y0 } };
  Ror.leggTilStikk(r, stikk, X0 + 25, Y0 + 20);
  const hoved = medKode(r, 'vann 110');
  paastand('en T: tre rør med samme navn', hoved.length === 3, hoved.map(x => x.punkter.map(p => p.id).join(' ')).join(' | '));
  paastand('til sammen 90 + 20 m', naer(hoved.reduce((s, x) => s + x.lengde, 0), 110));
  paastand('ikke husket som ikke samme rør', !(r.ikkeSamme || []).length);
}

console.log(`\n${ok} ok, ${feil} feil`);
if (feil) process.exitCode = 1;
