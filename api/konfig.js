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
 * radnivåreglene i databasen. Service-nøkkelen skal aldri hit. Svaret er alltid
 * no-store, så en endring i miljøet slår gjennom med en gang.
 */

function lagHandler(env) {
  return (req, res) => {
    const url = (env.HMG_SUPABASE_URL || '').trim();
    const nokkel = (env.HMG_SUPABASE_ANON_KEY || '').trim();
    const ferdig = url.startsWith('https://') && nokkel !== '';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(ferdig
      ? { fellesbase: true, supabaseUrl: url, anonNokkel: nokkel }
      : { fellesbase: false }));
  };
}

module.exports = lagHandler(process.env);
module.exports.lagHandler = lagHandler;
