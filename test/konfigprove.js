'use strict';
/**
 * /api/konfig – oppsettet for den felles prosjektbasen.
 *
 *   node test/konfigprove.js
 *
 * Alt her er oppdiktet: adressen og nøkkelen finnes ikke.
 */
const { lagHandler } = require('../api/konfig.js');

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}

/** Kaller handleren med en falsk res og gir tilbake {kode, hoder, data}. */
function kall(env) {
  const r = {};
  const res = {
    writeHead(kode, hoder) { r.kode = kode; r.hoder = hoder; },
    end(tekst) { r.data = JSON.parse(tekst); }
  };
  lagHandler(env)({ method: 'GET', query: {} }, res);
  return r;
}

const URL_ = 'https://oppdiktet.supabase.co';
const NOKKEL = 'oppdiktet-anon';

const tom = kall({});
paastand('uten miljø: fellesbase false', tom.kode === 200 && JSON.stringify(tom.data) === '{"fellesbase":false}',
  JSON.stringify(tom.data));

const full = kall({ HMG_SUPABASE_URL: URL_, HMG_SUPABASE_ANON_KEY: NOKKEL });
paastand('med miljø: url og nøkkel', full.kode === 200 && full.data.fellesbase === true &&
  full.data.supabaseUrl === URL_ && full.data.anonNokkel === NOKKEL, JSON.stringify(full.data));

const bareUrl = kall({ HMG_SUPABASE_URL: URL_ });
const bareNokkel = kall({ HMG_SUPABASE_ANON_KEY: NOKKEL });
paastand('bare den ene: fellesbase false',
  bareUrl.data.fellesbase === false && bareNokkel.data.fellesbase === false);

const http = kall({ HMG_SUPABASE_URL: 'http://oppdiktet.supabase.co', HMG_SUPABASE_ANON_KEY: NOKKEL });
paastand('http-adresse avvises', http.data.fellesbase === false && !('supabaseUrl' in http.data));

paastand('ingen mellomlagring', [tom, full, bareUrl, bareNokkel, http]
  .every(r => r.hoder['Cache-Control'] === 'no-store'));

console.log(feil ? `\n${feil} feil, ${ok} ok` : `\nalle ${ok} ok`);
process.exit(feil ? 1 : 0);
