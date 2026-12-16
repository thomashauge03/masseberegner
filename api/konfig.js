'use strict';
/**
 * GET /api/konfig
 *
 * Forteller nettleseren om den felles prosjektbasen (Supabase) er satt opp, og
 * gir adressen og den offentlige anon-nøkkelen. Verdiene kommer fra
 * miljøvariablene HMG_SUPABASE_URL og HMG_SUPABASE_ANON_KEY. Uten dem (eller
 * med en adresse som ikke begynner med https://) svarer funksjonen
 * { fellesbase: false }, og programmet går i lokal modus.
 *
 * Anon-nøkkelen er laget for å ligge i nettleseren; tilgangen styres av
 * radnivåreglene i databasen. Service-nøkkelen skal aldri hit: er den satt inn
 * ved en feil (`sb_secret_…` eller en JWT med `role: service_role`), svarer
 * funksjonen { fellesbase: false } og sier fra i serverloggen – uten nøkkelen.
 * Svaret er alltid no-store, så en endring i miljøet slår gjennom med en gang.
 */

/** Er nøkkelen en hemmelig nøkkel som omgår radnivåreglene? */
function erHemmelig(nokkel) {
  if (/^sb_secret_/i.test(nokkel)) return true;
  const deler = nokkel.split('.');
  if (deler.length !== 3) return false;
  try {
    const innhold = JSON.parse(Buffer.from(deler[1], 'base64url').toString('utf8'));
    return !!innhold && innhold.role === 'service_role';
  } catch (e) { return false; }
}

function lagHandler(env) {
  return (req, res) => {
    const url = (env.HMG_SUPABASE_URL || '').trim();
    const nokkel = (env.HMG_SUPABASE_ANON_KEY || '').trim();
    const hemmelig = nokkel !== '' && erHemmelig(nokkel);
    if (hemmelig) {
      console.error('HMG_SUPABASE_ANON_KEY er en hemmelig nøkkel (service_role/sb_secret_) – den sendes ikke ut. '
        + 'Bruk den offentlige anon-nøkkelen. Fellesbasen er av til det er rettet.');
    }
    const ferdig = url.startsWith('https://') && nokkel !== '' && !hemmelig;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(ferdig
      ? { fellesbase: true, supabaseUrl: url, anonNokkel: nokkel }
      : { fellesbase: false }));
  };
}

module.exports = lagHandler(process.env);
module.exports.lagHandler = lagHandler;

// Serverfeil og 5xx-svar meldes til adminbordet (siden Feil der).
module.exports = require('../lib/meld-serverfeil.js').medFeilmelding(module.exports);
