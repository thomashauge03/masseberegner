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

/* En hemmelig nøkkel satt ved en feil skal aldri ut til nettleseren. */
const feilmeldinger = [];
const gammelFeil = console.error;
console.error = (...a) => { feilmeldinger.push(a.join(' ')); };
const jwt = payload => 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.'
  + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.oppdiktet-signatur';
const hemmelig = kall({ HMG_SUPABASE_URL: URL_, HMG_SUPABASE_ANON_KEY: 'sb_secret_oppdiktet' });
const service = kall({ HMG_SUPABASE_URL: URL_, HMG_SUPABASE_ANON_KEY: jwt({ iss: 'supabase', role: 'service_role' }) });
const anonJwt = kall({ HMG_SUPABASE_URL: URL_, HMG_SUPABASE_ANON_KEY: jwt({ iss: 'supabase', role: 'anon' }) });
const publiserbar = kall({ HMG_SUPABASE_URL: URL_, HMG_SUPABASE_ANON_KEY: 'sb_publishable_oppdiktet' });
console.error = gammelFeil;
paastand('sb_secret_-nøkkel avvises', hemmelig.data.fellesbase === false && !('anonNokkel' in hemmelig.data),
  JSON.stringify(hemmelig.data));
paastand('service_role-JWT avvises', service.data.fellesbase === false && !('anonNokkel' in service.data),
  JSON.stringify(service.data));
paastand('avvist nøkkel sies fra om på serveren uten å skrive nøkkelen',
  feilmeldinger.length === 2 && feilmeldinger.every(m => !/oppdiktet/.test(m)), JSON.stringify(feilmeldinger));
paastand('anon-JWT og sb_publishable_ godtas',
  anonJwt.data.fellesbase === true && publiserbar.data.fellesbase === true);

paastand('ingen mellomlagring', [tom, full, bareUrl, bareNokkel, http, hemmelig, service]
  .every(r => r.hoder['Cache-Control'] === 'no-store'));

console.log(feil ? `\n${feil} feil, ${ok} ok` : `\nalle ${ok} ok`);
process.exit(feil ? 1 : 0);
