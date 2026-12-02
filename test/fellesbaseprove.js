'use strict';
// Fellesbase: tidsgrenser ved oppstart og utlogging. Kjør: node test/fellesbaseprove.js
const fs = require('fs');
const path = require('path');
let ok = 0, feil = 0;
const sjekk = (n, s, d) => { if (s) { ok++; console.log('  ok   ' + n); } else { feil++; console.log('  FEIL ' + n + (d ? ' — ' + d : '')); } };

function lag({ konfigSvar, lagret = {}, laster, supabase }) {
  const lager = Object.assign({}, lagret);
  const g = {
    localStorage: { getItem: k => (k in lager ? lager[k] : null), setItem: (k, v) => { lager[k] = String(v); }, removeItem: k => { delete lager[k]; } },
    fetch: konfigSvar,
    document: { head: { appendChild: s => { s._fjernet = false; g._skript = s; if (laster) laster(s); } }, createElement: () => ({ remove() { this._fjernet = true; } }) },
    navigator: { onLine: false },
    Fellessynk: require('../public/js/fellessynk.js'),
    supabase,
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

  /* ---------- med en falsk supabase-js ---------- */
  const Synk = require('../public/js/fellessynk.js');
  const falskSupabase = ({ rpcSvar, signOut } = {}) => {
    const s = { valg: null };
    s.createClient = (url, nokkel, valg) => {
      s.valg = valg;
      return {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: '1', email: 'a@b.test' } } }, error: null }),
          signOut: signOut || (async () => ({ error: null }))
        },
        rpc: async () => rpcSvar
      };
    };
    return s;
  };
  const ruter = andre => async (inn, init) => (String(inn) === '/api/konfig'
    ? { ok: true, json: async () => JSON.parse(KONFIG) } : andre(inn, init));
  const startet = async opp => { const x = lag(opp); await x.F.start(); return x; };

  // I3: økta i en kjent nøkkel, og ut er ut også når signOut feiler (uten nett, token gått ut)
  let sb = falskSupabase({ signOut: async () => ({ error: { message: 'Failed to fetch', status: 0 } }) });
  a = await startet({ konfigSvar: ruter(hengende), supabase: sb });
  sjekk('økta lagres under massekalk.fellesbase.okt', sb.valg && sb.valg.auth && sb.valg.auth.storageKey === 'massekalk.fellesbase.okt',
    JSON.stringify(sb.valg && sb.valg.auth));
  a.lager['massekalk.fellesbase.okt'] = '{"access_token":"utgått"}';
  a.lager['massekalk.fellesbase.okt-user'] = '{}';
  a.lager['massekalk.fellesbase.okt-code-verifier'] = 'x';
  await a.F.loggUt();
  sjekk('loggUt fjerner økta selv når signOut feiler',
    !Object.keys(a.lager).some(k => k.startsWith('massekalk.fellesbase.okt')), JSON.stringify(Object.keys(a.lager)));
  sb = falskSupabase({ signOut: async () => { throw new TypeError('Failed to fetch'); } });
  a = await startet({ konfigSvar: ruter(hengende), supabase: sb });
  a.lager['massekalk.fellesbase.okt'] = '{"access_token":"utgått"}';
  await a.F.loggUt();
  sjekk('loggUt fjerner økta selv når signOut kaster', !('massekalk.fellesbase.okt' in a.lager));

  /* I NAVET, VED SIDEN AV ADMINBORDET. Tabellene står i skjemaet hm_grunnlag
     (navet har sin egen public.prosjekter), tegningene i en egen bøtte, og
     innloggingen er felles med de andre appene – så utlogging her skal bare
     logge ut her, ikke i Hauge Maskin-appen og adminbordet. */
  let utArg = 'ikke kalt';
  const bøtter = [];
  sb = falskSupabase({ signOut: async (...x) => { utArg = x[0]; return { error: null }; } });
  a = await startet({ konfigSvar: ruter(hengende), supabase: sb });
  sjekk('klienten bruker skjemaet hm_grunnlag', sb.valg && sb.valg.db && sb.valg.db.schema === 'hm_grunnlag',
    JSON.stringify(sb.valg && sb.valg.db));
  await a.F.loggUt();
  sjekk('loggUt logger bare ut her (scope local)', !!utArg && utArg.scope === 'local', JSON.stringify(utArg));
  a.F.klient.storage = { from: navn => { bøtter.push(navn); return {
    upload: async () => ({ error: null }), download: async () => ({ data: null, error: null }) }; } };
  a.F._bruker = { id: '1', epost: 'a@b.test' };
  await a.F.lastOppTegning('t1', new Uint8Array(1));
  await a.F.hentTegning('t1');
  sjekk('tegningene ligger i bøtta hm-grunnlag-tegninger', bøtter.length === 2 && bøtter.every(b => b === 'hm-grunnlag-tegninger'),
    bøtter.join(','));

  // I1: alle kall går gjennom en fetch med tidsgrense
  sb = falskSupabase();
  // som fetch: avvises når signalet avbrytes, også når det alt er avbrutt
  const lytter = (inn, init) => new Promise((ok, avvis) => {
    const avbrutt = () => avvis(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    if (!init || !init.signal) return;
    if (init.signal.aborted) avbrutt(); else init.signal.addEventListener('abort', avbrutt);
  });
  a = await startet({ konfigSvar: ruter(lytter), supabase: sb });
  const hent = sb.valg && sb.valg.global && sb.valg.global.fetch;
  sjekk('createClient får en egen fetch', typeof hent === 'function');
  a.F.NETTFRIST = 40;
  t = Date.now();
  let feilen = null;
  try { await hent('https://eksempel.test/rest/v1/rpc/lagre_prosjekt', { method: 'POST', body: '{}' }); }
  catch (e) { feilen = e; }
  sjekk('et kall som henger, avbrytes etter fristen', feilen && feilen.name === 'AbortError' && Date.now() - t < 1000, String(feilen));
  sjekk('det avbrutte kallet regnes som nett', feilen && Synk.tolkFeil(feilen) === 'nett', String(feilen));
  // supabase-js pakker feilen inn: som postgrest (status 0) og som storage (bare meldingen)
  sjekk('innpakket som postgrest er det nett', feilen && Synk.tolkFeil({ message: `${feilen.name}: ${feilen.message}`, status: 0 }) === 'nett');
  sjekk('innpakket som storage er det nett', feilen && Synk.tolkFeil(Object.assign(new Error(feilen.message), { name: 'StorageUnknownError' })) === 'nett');
  let svarte = null;
  a = await startet({ konfigSvar: ruter(async () => ({ ok: true, status: 200 })), supabase: (sb = falskSupabase()) });
  a.F.NETTFRIST = 40;
  try { svarte = await (sb.valg.global || {}).fetch('https://eksempel.test/rest/v1/prosjekter', {}); } catch (e) { svarte = e; }
  sjekk('et kall som svarer, går rett gjennom', svarte && svarte.ok === true, String(svarte));
  // en avbrytelse fra den som kaller, gjelder fortsatt
  const egen = new AbortController();
  a = await startet({ konfigSvar: ruter(lytter), supabase: (sb = falskSupabase()) });
  a.F.NETTFRIST = 60000;
  const p = (async () => sb.valg.global.fetch('https://eksempel.test/rest/v1/prosjekter', { signal: egen.signal }))().then(() => 'ok', e => e);
  egen.abort();
  sjekk('avbrytelse fra kallet selv slår gjennom', (await p) instanceof Error);
  // tegningene får lengre tid, og mer jo større de er
  const frist = (...x) => (a.F._frist ? a.F._frist(...x) : 0);
  const kort = frist('https://eksempel.test/rest/v1/rpc/lagre_prosjekt', { method: 'POST', body: '{}' });
  const lagring = frist('https://eksempel.test/storage/v1/object/hm-grunnlag-tegninger/1', { method: 'POST', body: new Uint8Array(10) });
  const stor = frist('https://eksempel.test/storage/v1/object/hm-grunnlag-tegninger/1', { method: 'POST', body: new Uint8Array(20e6) });
  sjekk('tegninger får lengre frist enn vanlige kall, og større får mer', lagring > kort && stor > lagring, `${kort} ${lagring} ${stor}`);

  // I2: tilgangen er bare ja eller nei når basen svarte med en ekte boolsk verdi
  for (const [data, venter] of [[true, true], [false, false]]) {
    a = await startet({ konfigSvar: ruter(hengende), supabase: falskSupabase({ rpcSvar: { data, error: null, status: 200 } }) });
    sjekk(`harTilgang ${data} gir ${venter}`, (await a.F.harTilgang()) === venter);
  }
  for (const data of [null, undefined, '', 'true', 1, {}]) {
    a = await startet({ konfigSvar: ruter(hengende), supabase: falskSupabase({ rpcSvar: { data, error: null, status: 200 } }) });
    let kastet = false;
    try { await a.F.harTilgang(); } catch (e) { kastet = true; }
    sjekk(`harTilgang med svaret ${JSON.stringify(data)} kaster`, kastet);
  }

  // uten-nett: klienten er aldri laget – kallene feiler som nett, med vilje
  a = lag({ konfigSvar: hengende, lagret: { 'massekalk.fellesbase.konfig': KONFIG, 'massekalk.fellesbase.sistebruker': '{"id":"1","epost":"a@b.test"}' } });
  sjekk('start gir uten-nett', (await a.F.start()) === 'uten-nett');
  for (const [navn, kall] of [['liste', () => a.F.liste()], ['hent', () => a.F.hent('x')], ['lagre', () => a.F.lagre('x', {}, null, 'n')],
    ['slett', () => a.F.slett('x', 1)], ['harTilgang', () => a.F.harTilgang()], ['lastOppTegning', () => a.F.lastOppTegning('1', new Uint8Array(1))],
    ['hentTegning', () => a.F.hentTegning('1')]]) {
    let e = null;
    try { await kall(); } catch (x) { e = x; }
    sjekk(`${navn} uten klient er en nettfeil, ikke en TypeError`, e && !(e instanceof TypeError) && Synk.tolkFeil(e) === 'nett', String(e));
  }

  console.log(`\n${ok} ok, ${feil} feil`);
  process.exit(feil ? 1 : 0);
})();
