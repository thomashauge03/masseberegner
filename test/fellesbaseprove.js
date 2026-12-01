'use strict';
// Fellesbase: tidsgrenser ved oppstart og utlogging. Kjør: node test/fellesbaseprove.js
const fs = require('fs');
const path = require('path');
let ok = 0, feil = 0;
const sjekk = (n, s, d) => { if (s) { ok++; console.log('  ok   ' + n); } else { feil++; console.log('  FEIL ' + n + (d ? ' — ' + d : '')); } };

function lag({ konfigSvar, lagret = {}, laster }) {
  const lager = Object.assign({}, lagret);
  const g = {
    localStorage: { getItem: k => (k in lager ? lager[k] : null), setItem: (k, v) => { lager[k] = String(v); }, removeItem: k => { delete lager[k]; } },
    fetch: konfigSvar,
    document: { head: { appendChild: s => { s._fjernet = false; g._skript = s; if (laster) laster(s); } }, createElement: () => ({ remove() { this._fjernet = true; } }) },
    navigator: { onLine: false },
    Fellessynk: require('../public/js/fellessynk.js'),
    setTimeout, clearTimeout, AbortController, console
  };
  const kilde = fs.readFileSync(path.join(__dirname, '../public/js/fellesbase.js'), 'utf8');
  const navn = Object.keys(g);
  const F = new Function(...navn, kilde + '\nreturn Fellesbase;')(...navn.map(n => g[n]));
  F.TIDSGRENSE = 50;
  return { F, lager, g };
}
const KONFIG = JSON.stringify({ fellesbase: true, supabaseUrl: 'https://eksempel.test', anonNokkel: 'x' });
const hengende = () => new Promise(() => {});

(async () => {
  // 1. konfig-henting som aldri svarer: bufret konfig brukes innen fristen
  let t = Date.now();
  let a = lag({ konfigSvar: hengende, lagret: { 'massekalk.fellesbase.konfig': KONFIG, 'massekalk.fellesbase.sistebruker': '{"id":"1","epost":"a@b.test"}' } });
  let svar = await a.F.start();
  sjekk('hengende konfig faller tilbake til bufret og går videre til biblioteket', a.g._skript && Date.now() - t < 1000);
  // 2. skriptet som aldri laster: avvises, start gir uten-nett (sistebruker finnes)
  sjekk('skript som aldri laster gir uten-nett', svar === 'uten-nett', String(svar));
  sjekk('skriptet fjernes fra siden', a.g._skript._fjernet === true);
  // uten sistebruker: utlogget
  a = lag({ konfigSvar: hengende, lagret: { 'massekalk.fellesbase.konfig': KONFIG } });
  sjekk('uten sistebruker gir biblioteksfeil utlogget', (await a.F.start()) === 'utlogget');
  // uten bufret konfig og hengende nett: lokal
  a = lag({ konfigSvar: hengende });
  t = Date.now();
  sjekk('hengende konfig uten buffer gir lokal innen fristen', (await a.F.start()) === 'lokal' && Date.now() - t < 1000);
  // 3. loggUt rydder sistebruker
  a = lag({ konfigSvar: hengende, lagret: { 'massekalk.fellesbase.sistebruker': '{"id":"1","epost":"a@b.test"}' } });
  await a.F.loggUt();
  sjekk('loggUt fjerner sistebruker', !('massekalk.fellesbase.sistebruker' in a.lager) && a.F.bruker() === null);

  console.log(`\n${ok} ok, ${feil} feil`);
  process.exit(feil ? 1 : 0);
})();
