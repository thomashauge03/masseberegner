'use strict';
/**
 * Rene hjelpere for felles prosjektbase (public/js/fellessynk.js).
 *
 *   node test/fellessynkprove.js
 *
 * Alt her er oppdiktet.
 */
const Fellessynk = require('../public/js/fellessynk.js');

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}
const lik = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const k1 = await Fellessynk.innholdsnokkel({ a: 1, b: { c: 2, d: 3 } });
  const k2 = await Fellessynk.innholdsnokkel({ b: { d: 3, c: 2 }, a: 1 });
  paastand('samme innhold, ulik nøkkelrekkefølge gir samme nøkkel', k1 === k2 && /^[0-9a-f]{64}$/.test(k1), k1);

  const n1 = await Fellessynk.innholdsnokkel({ navn: 'A', x: 1, _tegningsfiler: { t: 'abc' } });
  const n2 = await Fellessynk.innholdsnokkel({ navn: 'B', x: 1 });
  paastand('navnet og tegningsfilene teller ikke', n1 === n2);

  const u = await Fellessynk.innholdsnokkel({ navn: 'A', x: 2 });
  paastand('ulikt innhold gir ulik nøkkel', u !== n1);

  const bruktA = new Set(['Vegen', 'Vegen (2)']);
  paastand('ledigNavn gir (2) og så (3)',
    Fellessynk.ledigNavn('Vegen', n => bruktA.has(n)) === 'Vegen (3)'
    && Fellessynk.ledigNavn('Vegen', n => n === 'Vegen') === 'Vegen (2)');
  paastand('ledigNavn trimmer grunnen', Fellessynk.ledigNavn(' Vegen ', n => bruktA.has(n)) === 'Vegen (3)');
  paastand('ledigNavn gir grunnen når den er ledig', Fellessynk.ledigNavn('Ny', () => false) === 'Ny');

  const p1 = Fellessynk.planleggOpplasting(
    [{ navn: 'Demo', nokkel: 'k1' }],
    [{ navn: 'Ydestad demo', innholdsnokkel: 'k1' }]);
  paastand('opplasting: likt innhold hoppes over', p1.length === 1 && p1[0].handling === 'hopp', JSON.stringify(p1));

  const p2 = Fellessynk.planleggOpplasting(
    [{ navn: 'Vegen', nokkel: 'k9' }, { navn: 'Fri', nokkel: 'k8' }],
    [{ navn: 'Vegen', innholdsnokkel: 'k1' }]);
  paastand('opplasting: samme navn, annet innhold blir (2)',
    p2[0].handling === 'kopi' && p2[0].nyttNavn === 'Vegen (2)'
    && p2[1].handling === 'ny' && p2[1].nyttNavn === 'Fri', JSON.stringify(p2));

  const p3 = Fellessynk.planleggOpplasting(
    [{ navn: 'Vegen', nokkel: 'a' }, { navn: 'Vegen', nokkel: 'b' }],
    [{ navn: 'Vegen', innholdsnokkel: 'z' }]);
  paastand('opplasting: to lokale med samme kollisjon får (2) og (3)',
    p3[0].nyttNavn === 'Vegen (2)' && p3[1].nyttNavn === 'Vegen (3)', JSON.stringify(p3));

  const fjern = [
    { navn: 'Vegen', versjon: 3, endret: '2026-11-01T10:00:00Z', endret_av: 'ola@eksempel.test', innholdsnokkel: 'k1' },
    { navn: 'Annen', versjon: 1, endret: '2026-11-02T10:00:00Z', endret_av: 'kari@eksempel.test', innholdsnokkel: 'k2' }
  ];
  const buffer = [
    { nokkel: 'x1', bruker: 'ola@eksempel.test', navn: 'Vegen', endret: '2026-11-03T10:00:00Z', data: { a: 1 }, versjon: 3, sendt: false, konflikt: true },
    { nokkel: 'x2', bruker: 'kari@eksempel.test', navn: 'Annen', endret: '2026-11-04T10:00:00Z', data: {}, versjon: 1, sendt: false, konflikt: false },
    { nokkel: 'x3', bruker: 'ola@eksempel.test', navn: 'Sendt', endret: '2026-11-05T10:00:00Z', data: {}, versjon: 1, sendt: true, konflikt: false }
  ];
  const f = Fellessynk.flettListe(fjern, buffer, 'ola@eksempel.test');
  const veg = f.find(r => r.navn === 'Vegen');
  paastand('flett: usendt rad vinner over basens og merkes ikkeSendt',
    f.length === 2 && veg.ikkeSendt === true && veg.endret === '2026-11-03T10:00:00Z'
    && veg.konflikt === true && veg.storrelse === JSON.stringify({ a: 1 }).length, JSON.stringify(f));
  const ann = f.find(r => r.navn === 'Annen');
  paastand('flett: en annen brukers usendte rad vises ikke',
    ann.ikkeSendt === false && ann.endretAv === 'kari@eksempel.test' && ann.endret === '2026-11-02T10:00:00Z'
    && !f.some(r => r.navn === 'Sendt'), JSON.stringify(f));
  paastand('flett: sortert nyest først', lik(f.map(r => r.navn), ['Vegen', 'Annen']));
  // uten nett (basens liste er null): alle denne brukerens rader, sendt eller ikke, merket
  const uten = Fellessynk.flettListe(null, buffer, 'ola@eksempel.test');
  paastand('flett uten nett: brukerens sendte og usendte rader, merket uten nett',
    lik(uten.map(r => r.navn), ['Sendt', 'Vegen']) && uten.every(r => r.utenNett === true)
    && uten.find(r => r.navn === 'Sendt').ikkeSendt === false && uten.find(r => r.navn === 'Vegen').ikkeSendt === true
    && uten.utenNett === true, JSON.stringify(uten));
  paastand('flett med nett: ingen uten nett-merker', !f.utenNett && !f.some(r => r.utenNett));

  const t = e => Fellessynk.tolkFeil(e);
  paastand('tolkFeil: TypeError er nett', t(new TypeError('Failed to fetch')) === 'nett');
  paastand('tolkFeil: AbortError er nett', t({ name: 'AbortError' }) === 'nett');
  paastand('tolkFeil: 42501 er tilgang', t({ code: '42501', message: 'Krever tilgang' }) === 'tilgang');
  paastand('tolkFeil: «Krever tilgang» er tilgang', t(new Error('Krever tilgang')) === 'tilgang');
  paastand('tolkFeil: 401 er innlogging', t({ status: 401 }) === 'innlogging' && t({ statusCode: '401' }) === 'innlogging');
  paastand('tolkFeil: invalid JWT er innlogging', t({ message: 'invalid JWT: x' }) === 'innlogging');
  paastand('tolkFeil: 500 er nett', t({ status: 500 }) === 'nett' && t({ statusCode: '503' }) === 'nett' && t({ status: 0 }) === 'nett');
  paastand('tolkFeil: ukjent er annet', t(new Error('noe rart')) === 'annet' && t(null) === 'annet');

  paastand('tolkFeil: PGRST301 JWT expired er innlogging', t({ code: 'PGRST301', message: 'JWT expired' }) === 'innlogging');
  paastand('tolkFeil: refresh-token-feil er innlogging',
    t({ code: 'refresh_token_not_found' }) === 'innlogging'
    && t({ status: 400, message: 'Invalid Refresh Token: Refresh Token Not Found' }) === 'innlogging');
  paastand('tolkFeil: Load failed og fetch failed i vanlige objekter er nett',
    t({ message: 'Load failed' }) === 'nett' && t({ message: 'TypeError: fetch failed' }) === 'nett');
  paastand('tolkFeil: 42501 med status 401 er tilgang', t({ code: '42501', status: 401, message: 'x' }) === 'tilgang');
  const p4 = Fellessynk.planleggOpplasting([{ navn: 'Uten', nokkel: undefined }], [{ navn: 'Annet' }]);
  paastand('opplasting: manglende nøkler hoppes ikke over', p4[0].handling === 'ny', JSON.stringify(p4));

  console.log(`\n${ok} ok, ${feil} feil`);
  process.exit(feil ? 1 : 0);
})();
