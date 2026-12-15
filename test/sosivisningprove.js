'use strict';
/**
 * SOSI-visningen leser fila slik RorEksport.sosi skriver den – se
 * public/js/sosilesing.js og public/sosi-visning.html.
 *
 *   node test/sosivisningprove.js
 *
 * Punktene er oppdiktet.
 */
const path = require('path');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Geo = require(js('geo.js'));
global.Ror = require(js('ror.js'));
global.RorPlan = require(js('rorplan.js'));
global.Eksport = require(js('eksport.js'));
const RorEksport = require(js('roreksport.js'));
const SOSI = require(js('sosilesing.js'));

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj !== undefined ? '  ' + detalj : ''}`); }
}

const X0 = 500000, Y0 = 6500000;
const rad = (pref, kode, y, n) => Array.from({ length: n }, (_, i) => ({ id: pref + i, nr: i, kode, o: X0 + i * 10, n: Y0 + y, z: 100 + i * 0.1 }));
const punkter = rad('v', 'vann 110', 0, 6).concat(rad('f', 'fiber 40', 50, 5))
  .concat([{ id: 'k', nr: 1, kode: 'kum 1000', o: X0 + 20, n: Y0 + 0.25, z: 99.123 }]);
const r = Object.assign(Ror.nyRor(), { punkter });
r.koder = Ror.koderFra(punkter, {});
r.koder['fiber 40'].vis = false;      // ikke «Med» – skal ikke stå i fila, og ikke i visningen
r.retting.av.push('v5');              // slått av – likeså
Ror.brukRetting(r);
const app = { P: { navn: 'Prøve', ror: r }, sone: 32 };
const bygg = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
const sos = RorEksport.sosi(app, { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 });

console.log('\n1. Fila programmet skriver');
const les = SOSI.les(sos);
paastand('hodet: UTM 32 (KOORDSYS 22), enhet 0,001', les.hode.koordsys === 22 && SOSI.SONE[22] === 32 && les.hode.enhet === 0.001,
  JSON.stringify(les.hode));
const kurver = les.objekter.filter(o => o.type === 'KURVE'), pk = les.objekter.filter(o => o.type === 'PUNKT');
paastand('én ledning og ett punkt – fiberen og det slåtte av er ikke med', kurver.length === 1 && pk.length === 1,
  les.objekter.map(o => o.type + ' ' + o.egenskaper.NAVN).join(', '));
paastand('ledningen har navn, type og diameter', kurver[0].egenskaper.NAVN === 'vann 110'
  && kurver[0].egenskaper.LEDNINGSTYPE === 'Vann' && kurver[0].egenskaper.DIAMETER === '110');
paastand('  og fem punkt – det sjette er slått av', kurver[0].noh.length === 5);
const m = kurver[0].noh.map(t => ({ n: t[0] * les.hode.enhet, o: t[1] * les.hode.enhet }));
paastand('  lengden er 40 m', Math.abs(SOSI.lengde(m) - 40) < 1e-6, SOSI.lengde(m));
const k = pk[0];
paastand('kummen står med koordinatene og høyden i meter', k.egenskaper.OBJTYPE === 'Kum'
  && Math.abs(k.noh[0][0] * 0.001 - (Y0 + 0.25)) < 1e-6 && Math.abs(k.noh[0][2] * 0.001 - 99.123) < 1e-6, JSON.stringify(k.noh));
paastand('hvert objekt har teksten sin slik den står i fila', k.tekst.startsWith('.PUNKT') && k.tekst.includes('..NAVN "kum 1000"')
  && !k.tekst.includes('.SLUTT'));

console.log('\n2. Kommentarer, merknader og BOM');
const annen = '﻿.HODE\r\n..TEGNSETT UTF-8\r\n..TRANSPAR\r\n...KOORDSYS 23\r\n...ENHET 0.01\r\n! en kommentar\r\n'
  + '.PUNKT 1:\r\n..OBJTYPE Kum\r\n..MERKNAD "Lagt til"\r\n..NØH\r\n660000000 30000000 10000\r\n.SLUTT\r\n';
const l2 = SOSI.les(annen);
paastand('BOM foran hodet går greit, sone 33 og enhet 0,01', l2.hode.koordsys === 23 && l2.hode.enhet === 0.01);
paastand('kommentaren i hodet er med', l2.hode.kommentarer.length === 1 && l2.hode.kommentarer[0] === 'en kommentar');
paastand('merknaden på objektet er med', l2.objekter[0].egenskaper.MERKNAD === 'Lagt til');

console.log('\n3. Kartet til PDF-en – av fila');
const kart = SOSI.tilKart(les, { prosjekt: 'Prøve' });
paastand('ledningen med navnet som type, UTM i meter og lengden', kart.sone === 32 && kart.linjer.length === 1
  && kart.linjer[0].kode === 'vann 110' && kart.linjer[0].system === 'vann' && kart.linjer[0].dim === 110
  && Math.abs(kart.linjer[0].xy[0].x - X0) < 1e-6 && Math.abs(kart.linjer[0].xy[0].y - Y0) < 1e-6
  && Math.abs(kart.linjer[0].lengde - 40) < 1e-6, JSON.stringify(kart.linjer[0]).slice(0, 160));
paastand('kummen hører til ledningen den står på', kart.kummer.length === 1 && kart.kummer[0].kode === 'vann 110',
  JSON.stringify(kart.kummer));
const utenVann = SOSI.tilKart(les, { navn: new Set(['noe annet']) });
paastand('en ledning som ikke er valgt, er ikke med – og ikke kummen på den', !utenVann.linjer.length && !utenVann.kummer.length,
  JSON.stringify(utenVann.kummer));
// kummen 10 m fra ledningen hører ikke til noen, og står bare på oversikten
const fjern = SOSI.les(sos.replace(/(\.PUNKT[\s\S]*?\.\.NØH\r?\n)(\d+)/, (m, a, n) => a + String(+n + 10000)));
const lös = SOSI.tilKart(fjern, { navn: new Set(['noe annet']) });
paastand('en kum langt fra alle ledninger står på oversikten uansett', lös.kummer.length === 1 && lös.kummer[0].kode === null);
const Rorkart = require(js('rorkart.js'));
const valg = { koder: ['vann 110'], papir: 'A3', malestokk: 'en' };
const P = Rorkart.lagPdf(kart, valg);
paastand('rørkartet tegnes av det: én side', P.sider.length === 1, P.sider.length);
let rart = null;
try { SOSI.tilKart({ hode: { koordsys: 99, enhet: 1 }, objekter: [] }); } catch (e) { rart = e.message; }
paastand('et ukjent koordinatsystem sier fra', /KOORDSYS 99/.test(rart || ''), rart);

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
