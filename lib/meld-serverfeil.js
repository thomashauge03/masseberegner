'use strict';
/*
 * Melder serverfeil til adminbordet (siden Feil der), med appens egen nøkkel
 * FEIL_NOKKEL. Hvorfor og hvordan: docs/FEILSPORING.md i hauge-maskin-adminbord.
 *
 * medFeilmelding pakker inn en handler og melder fra både når den kaster, og
 * når den svarer 5xx selv. Det siste er det vanlige her: handlerne fanger
 * feilen og svarer 502 med en melding, og da kaster ingenting.
 *
 * Meldingen ventes på før funksjonen avslutter (høyst tre sekunder), ellers
 * kan Vercel fryse den før kallet er sendt. Svaret til brukeren er alt sendt.
 * Uten nøkkel (lokalt og i testene) gjør den ingenting, og den kaster aldri.
 */

async function meldServerfeil(feil, sti) {
  const nokkel = process.env.FEIL_NOKKEL;
  if (!nokkel) return;
  try {
    const melding = feil instanceof Error ? feil.message : String(feil && feil.message || feil);
    await fetch('https://hauge-maskin-adminbord.vercel.app/api/feil/server', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + nokkel, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        melding: melding || 'Ukjent feil',
        kilde: feil instanceof Error ? feil.name : 'svar',
        stakk: feil instanceof Error ? feil.stack : undefined,
        sti: sti ? String(sti).split(/[?#]/)[0] : undefined,
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (e) {
    // Se over.
  }
}

function tekstAv(bit) {
  if (typeof bit === 'string') return bit;
  if (bit && typeof bit.toString === 'function' && Buffer.isBuffer(bit)) return bit.toString('utf8');
  return '';
}

function medFeilmelding(handler) {
  const innpakket = async function (req, res) {
    let venter = null;
    if (res && typeof res.end === 'function') {
      const opprinnelig = res.end;
      res.end = function (bit, ...resten) {
        if (res.statusCode >= 500 && !venter) {
          const kropp = tekstAv(bit).slice(0, 300);
          venter = meldServerfeil({ message: 'HTTP ' + res.statusCode + (kropp ? ': ' + kropp : '') }, req && req.url);
        }
        return opprinnelig.call(this, bit, ...resten);
      };
    }
    try {
      return await handler(req, res);
    } catch (e) {
      if (!venter) venter = meldServerfeil(e, req && req.url);
      throw e;
    } finally {
      if (venter) await venter;
    }
  };
  // Behold det handleren eksporterer i tillegg (testene bruker tolk, lagHandler osv.).
  return Object.assign(innpakket, handler);
}

module.exports = { meldServerfeil, medFeilmelding };
