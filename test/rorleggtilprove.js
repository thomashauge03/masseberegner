'use strict';
/**
 * «Legg til punkt» på et valgt rør, og rør som ikke skal sys sammen med
 * naborør med samme navn – se Ror.leggTilPunkt og `trekk` i Ror.byggLinjer.
 *
 *   node test/rorleggtilprove.js
 *
 * Punktene er oppdiktet: fiberrør med samme navn som ligger tett.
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
const linjer = r => Ror.byggLinjer(r, MAL, iFila).linjer;
const naer = (a, b, t = 1e-6) => Math.abs(a - b) < t;
const tid = s => new Date(Date.UTC(2026, 6, 1, 10, 0, s)).toISOString();

/** Et rør langs y = `y` fra x = `fra` til `til`, ett punkt per `steg` m, målt fra `fra`. */
function ror(prefiks, kode, y, fra, til, steg, t0) {
  const ut = [];
  for (let x = fra, i = 0; x <= til + 1e-9; x += steg, i++) {
    ut.push({ id: prefiks + i, nr: t0 + i, tid: tid(t0 + i), kode, o: X0 + x, n: Y0 + y, z: 100 + x / 100 });
  }
  return ut;
}
function anlegg(punkter) {
  const r = Object.assign(Ror.nyRor(), { punkter });
  r.koder = Ror.koderFra(punkter, {});
  return r;
}

/* ------------------------------------------------------------------ */
console.log('\n1. To fiberrør med samme navn, 3 m fra hverandre');
{
  // A målt først fra x = 0, så B fra x = 0 – tett i tett, 10 m mellom punktene langs
  const r = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0).concat(ror('b', '40 FIBER', 3, 0, 40, 10, 10)));
  const til = linjer(r);
  const blandet = til.filter(l => l.punkter.some(p => p.id[0] === 'a') && l.punkter.some(p => p.id[0] === 'b'));
  paastand('til nærmeste syr de to rørene sammen (det er det som er galt)', blandet.length > 0,
    til.map(l => l.punkter.map(p => p.id).join('-')).join(' | '));
  r.koder['40 FIBER'].trekk = 'rekke';
  const rekke = linjer(r);
  paastand('i målerekkefølge blir det to rør', rekke.length === 2, rekke.map(l => l.punkter.map(p => p.id).join('-')).join(' | '));
  paastand('  hvert med sine fem punkt, og ingen blanding', rekke.every(l => l.punkter.length === 5
    && new Set(l.punkter.map(p => p.id[0])).size === 1));
  paastand('  lengden er 2 × 40 m', naer(rekke.reduce((s, l) => s + l.lengde, 0), 80, 1e-6));
  // et hopp over maks avstand i rekkefølgen er et nytt rør, også i målerekkefølge
  const r2 = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0).concat(ror('b', '40 FIBER', 3, 100, 140, 10, 10)));
  r2.koder['40 FIBER'].trekk = 'rekke';
  paastand('et hopp lenger enn maks avstand deler i målerekkefølge også', linjer(r2).length === 2);
  // brudd og koble virker som før
  r.retting.brudd.push(['a1', 'a2']);
  paastand('«Bryt» virker i målerekkefølge', linjer(r).length === 3);
  r.retting.koble.push(['a4', 'b0']);
  paastand('«Koble» virker i målerekkefølge', linjer(r).some(l => l.punkter.some(p => p.id === 'a4') && l.punkter.some(p => p.id === 'b0')));
}

/* ------------------------------------------------------------------ */
console.log('\n2. Legg til punkt: sett inn på streken');
{
  const r = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0));
  const l = linjer(r)[0];
  const svar = Ror.leggTilPunkt(r, l, X0 + 15, Y0 + 0.2, 1);
  paastand('punktet er satt inn', svar.innsatt === true && !!svar.id, JSON.stringify(svar));
  const q = r.retting.nye.find(x => x.id === svar.id);
  paastand('  på streken, med høyden der', naer(q.o, X0 + 15, 1e-3) && naer(q.n, Y0, 1e-3) && naer(q.z, 100.15, 1e-3), JSON.stringify(q));
  paastand('  og det er bundet', q.bundet === true);
  const etter = linjer(r);
  const i = etter[0].punkter.findIndex(p => p.id === svar.id);
  paastand('  og står mellom punkt 1 og 2', etter.length === 1 && i > 0 && etter[0].punkter[i - 1].id === 'a1'
    && etter[0].punkter[i + 1].id === 'a2', etter.map(x => x.punkter.map(p => p.id).join('-')).join(' | '));
  paastand('  ingen målt høyde er endret', r.punkter.filter(p => !p.lagtTil).every(p => naer(p.z, 100 + (p.o - X0) / 100)));
}

/* ------------------------------------------------------------------ */
console.log('\n3. Legg til punkt: forleng – forbi et annet rør med samme navn');
{
  // A: x 0–40. B: x 70–110, samme navn – 30 m mellom endene, så de er to rør
  const r = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0).concat(ror('b', '40 FIBER', 0, 70, 110, 10, 10)));
  paastand('to rør før', linjer(r).length === 2);
  const a = () => linjer(r).find(l => l.punkter.some(p => p.id === 'a0'));
  // tre klikk utover fra enden av A, det siste 4 m fra starten av B
  const s1 = Ror.leggTilPunkt(r, a(), X0 + 50, Y0 + 1, 1);
  paastand('første klikk forlenger A fra enden ved x = 40', s1.innsatt === false && s1.ende.id === 'a4' && naer(s1.avstand, Math.hypot(10, 1), 1e-6),
    JSON.stringify(s1));
  paastand('  med høyden til enden', naer(s1.z, 100.4));
  const s2 = Ror.leggTilPunkt(r, a(), X0 + 60, Y0 + 1, 1);
  const s3 = Ror.leggTilPunkt(r, a(), X0 + 66, Y0 + 1, 1);
  paastand('neste klikk forlenger fra det nye endepunktet', s2.ende.id === s1.id && s3.ende.id === s2.id);
  const etter = linjer(r);
  paastand('A og B er fortsatt to rør – det nye punktet er ikke sydd fast i B', etter.length === 2,
    etter.map(l => l.punkter.map(p => p.id).join('-')).join(' | '));
  paastand('  A har 8 punkt, B sine 5', a().punkter.length === 8
    && etter.find(l => l.punkter.some(p => p.id === 'b0')).punkter.length === 5);
  // uten merket (slik eldre lagt-til punkt er) ville det blitt sydd fast – det står som før
  for (const q of r.retting.nye) delete q.bundet;
  paastand('et eldre lagt-til punkt uten merket kobles som før', linjer(r).length === 1);
}

/* ------------------------------------------------------------------ */
console.log('\n4. Legg til punkt i den nærmeste enden, og fra et enslig punkt');
{
  const r = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0).concat([{ id: 'e', nr: 99, kode: '40 FIBER', o: X0 + 200, n: Y0, z: 50 }]));
  const a = linjer(r)[0];
  const s = Ror.leggTilPunkt(r, a, X0 - 7, Y0, 1);
  paastand('et klikk bak starten forlenger fra starten', s.ende.id === 'a0' && naer(s.avstand, 7));
  paastand('  og røret går dit', linjer(r).some(l => l.punkter.length === 6 && [l.punkter[0].id, l.punkter[5].id].includes(s.id)));
  const b = Ror.byggLinjer(r, MAL, iFila);
  paastand('det enslige punktet står alene', b.enslige.some(p => p.id === 'e'));
  const s2 = Ror.leggTilPunkt(r, { punkter: [b.enslige.find(p => p.id === 'e')] }, X0 + 230, Y0, 1);
  paastand('et enslig punkt kan forlenges til et rør', s2.ende.id === 'e' && linjer(r).some(l => l.punkter.length === 2
    && l.punkter.some(p => p.id === 'e')));
  paastand('uten rør er det en feil, ikke et punkt', !!Ror.leggTilPunkt(r, null, X0, Y0, 1).feil);
}

/* ------------------------------------------------------------------ */
console.log('\n5. Stikkledningen er bundet');
{
  const r = anlegg(ror('a', 'vann 32', 0, 0, 40, 10, 0).concat(ror('b', 'vann 32', 30, 0, 40, 10, 10)));
  r.koder['vann 32'].form = 'linje';
  const st = { kode: 'vann 32', fra: { id: 'a2' } };
  Ror.leggTilStikk(r, st, X0 + 20, Y0 + 10);
  Ror.leggTilStikk(r, st, X0 + 20, Y0 + 27);
  paastand('punktene i stikket er bundet', r.retting.nye.length === 2 && r.retting.nye.every(q => q.bundet === true));
  const b = linjer(r).find(l => l.punkter.some(p => p.id === 'b0'));
  paastand('  og stikket er ikke sydd fast i røret med samme navn det går nær', b && b.punkter.every(p => p.id[0] === 'b'),
    b && b.punkter.map(p => p.id).join('-'));
}

/* ------------------------------------------------------------------ */
console.log('\n6. Prosjektfila tar vare på merket og valget');
{
  let Prosjektform = null;
  try { Prosjektform = require(js('prosjektform.js')); } catch (e) { Prosjektform = null; }
  if (!Prosjektform || !Prosjektform.klargjor) {
    paastand('prosjektform.js kan lastes', false);
  } else {
    const r = anlegg(ror('a', '40 FIBER', 0, 0, 40, 10, 0));
    r.koder['40 FIBER'].trekk = 'rekke';
    r.koder['40 FIBER'].form = 'linje';
    Ror.leggTilPunkt(r, linjer(r)[0], X0 + 50, Y0, 1);
    const P = JSON.parse(JSON.stringify({ navn: 'x', anlegg: [{ id: 1, type: 'ror', navn: 'Rør', mal: { maksAvstand: 25 }, ror: r }], aktivt: 1 }));
    P.anlegg[0].ror.koder.annet = { form: 'linje', trekk: 'tull' };
    let ut = null;
    try { ut = Prosjektform.klargjor(P); } catch (e) { paastand('klargjor kaster ikke', false, e.message); }
    if (ut) {
      const rr = ut.anlegg[0].ror;
      paastand('`bundet` står igjen på det lagt-til punktet', rr.retting.nye.length === 1 && rr.retting.nye[0].bundet === true,
        JSON.stringify(rr.retting.nye));
      paastand('`trekk: rekke` står igjen', rr.koder['40 FIBER'].trekk === 'rekke');
      paastand('en ukjent verdi tas bort', rr.koder.annet.trekk === undefined);
    }
  }
}

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
