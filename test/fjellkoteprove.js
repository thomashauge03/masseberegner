'use strict';
/**
 * Fjellet på en kote i stedet for en dybde (Fjellmodell.standardkote og
 * punkter med `kote`).
 *
 *   node test/fjellkoteprove.js
 *
 * Alle tall er oppdiktet og fasitene regnet for hånd. Den viktigste prøven er
 * at en kote som gir nøyaktig samme fjelloverflate som en dybde, også gir
 * nøyaktig de samme massene.
 */
const path = require('path');
const T = require(path.join(__dirname, '..', 'public', 'js', 'tomtmasser.js'));
const Tomt = require(path.join(__dirname, '..', 'public', 'js', 'tomt.js'));
const M = require(path.join(__dirname, '..', 'public', 'js', 'masser.js'));

let feil = 0, ok = 0;
function sjekk(navn, faktisk, ventet, toleranse) {
  const d = Math.abs(faktisk - ventet);
  if (d <= toleranse) { ok++; console.log(`  ok   ${navn}  (${faktisk.toFixed(3)} ≈ ${ventet})`); }
  else { feil++; console.log(`  FEIL ${navn}  fikk ${faktisk}, ventet ${ventet} (grense ${toleranse})`); }
}
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}

console.log('\n1. Dybden fra koten');
{
  const flat = () => 30;
  const f = new M.Fjellmodell({ standarddybde: 0.5, standardkote: 26, terrengZ: flat });
  sjekk('terreng 30, fjell på 26 gir 4 m', f.dybde(10, 10), 4, 1e-12);
  const lavt = new M.Fjellmodell({ standarddybde: 0.5, standardkote: 26, terrengZ: () => 25 });
  sjekk('terreng under koten gir fjell i dagen', lavt.dybde(0, 0), 0, 1e-12);
  const skraa = new M.Fjellmodell({ standardkote: 26, terrengZ: (x) => 26 + 0.1 * x });
  sjekk('skrått terreng: 2 m løsmasse ved x = 20', skraa.dybde(20, 0), 2, 1e-12);
  sjekk('skrått terreng: 5 m løsmasse ved x = 50', skraa.dybde(50, 0), 5, 1e-12);
}

console.log('\n2. Uten kote eller terreng gjelder dybden som før');
{
  sjekk('standardkote null', new M.Fjellmodell({ standarddybde: 1.5, standardkote: null, terrengZ: () => 30 }).dybde(0, 0), 1.5, 0);
  sjekk('koten uten terreng', new M.Fjellmodell({ standarddybde: 1.5, standardkote: 26 }).dybde(0, 0), 1.5, 0);
  sjekk('terrenget mangler her (NaN)', new M.Fjellmodell({ standarddybde: 1.5, standardkote: 26, terrengZ: () => NaN }).dybde(0, 0), 1.5, 0);
  sjekk('koten som tekst er ingen kote', new M.Fjellmodell({ standarddybde: 1.5, standardkote: '26', terrengZ: () => 30 }).dybde(0, 0), 1.5, 0);
  /* En strekning langs vegen er det brukeren har sagt om akkurat den
     strekningen, og den går foran koten, slik den går foran dybden. */
  const st = new M.Fjellmodell({ standardkote: 26, terrengZ: () => 30, strekninger: [{ fra: 0, til: 100, dybde: 2 }] });
  sjekk('strekningen går foran koten', st.dybde(0, 0, 50), 2, 0);
  sjekk('utenfor strekningen gjelder koten', st.dybde(0, 0, 150), 4, 1e-12);
}

console.log('\n3. Fjellpunkt med kote');
{
  const f = new M.Fjellmodell({ standarddybde: 10, rekkevidde: 20, terrengZ: () => 30,
    punkter: [{ x: 0, y: 0, kote: 27 }] });
  sjekk('punktet selv: 30 - 27 = 3 m', f.dybde(0, 0), 3, 1e-12);
  paastand('lagret dybde er regnet fra koten', f.punkter[0].dybde === 3);
  const over = new M.Fjellmodell({ terrengZ: () => 30, punkter: [{ x: 0, y: 0, kote: 31 }] });
  sjekk('kote over terrenget er fjell i dagen', over.dybde(0, 0), 0, 0);
  const uten = new M.Fjellmodell({ punkter: [{ x: 0, y: 0, kote: 27, dybde: 2.2 }] });
  sjekk('uten terreng brukes dybden som står lagret', uten.dybde(0, 0), 2.2, 0);
  /* Et punkt med kote og et med dybde i samme modell: begge virker. */
  const blandet = new M.Fjellmodell({ standarddybde: 0, rekkevidde: 10, terrengZ: () => 30,
    punkter: [{ x: 0, y: 0, kote: 28 }, { x: 100, y: 0, dybde: 5 }] });
  sjekk('punkt med kote', blandet.dybde(0, 0), 2, 1e-12);
  sjekk('punkt med dybde', blandet.dybde(100, 0), 5, 1e-12);
  const input = { x: 0, y: 0, kote: 27 };
  new M.Fjellmodell({ terrengZ: () => 30, punkter: [input] });
  paastand('punktet brukeren eier, endres ikke', input.dybde === undefined);
}

console.log('\n3b. Med standardkote veies punktene som koter');
{
  /* Skrått terreng z = 26 + 0,1 x og et punkt ved x = 10 som sier kote 26 –
     det samme som standardkoten. Da skal fjellet ligge flatt på 26 overalt:
     ved x = 15 er det 1,5 m løsmasse. Med dybder ville punktet (1 m) fått
     berget til å følge terrenget rundt seg. */
  const skraa = (x) => 26 + 0.1 * x;
  const f = new M.Fjellmodell({ standardkote: 26, rekkevidde: 20, terrengZ: (x) => skraa(x),
    punkter: [{ x: 10, y: 0, kote: 26 }] });
  sjekk('x = 15: 1,5 m, fjellet flatt', f.dybde(15, 0), 1.5, 1e-12);
  sjekk('x = 2: 0,2 m', f.dybde(2, 0), 0.2, 1e-12);
  /* Flatt terreng 30, standardkote 26, punkt kote 28 i origo, rekkevidde 10.
     5 m unna: t = 0,5, vekt 0,25 / 25 = 0,01; bakgrunnen 0,25 / 100 = 0,0025.
     Kote = (0,01 · 28 + 0,0025 · 26) / 0,0125 = 27,6, dybde 2,4 m. */
  const g = new M.Fjellmodell({ standardkote: 26, rekkevidde: 10, terrengZ: () => 30,
    punkter: [{ x: 0, y: 0, kote: 28 }] });
  sjekk('i punktet: 2 m', g.dybde(0, 0), 2, 1e-12);
  sjekk('5 m unna: kote 27,6, dybde 2,4 m', g.dybde(5, 0), 2.4, 1e-12);
  sjekk('utenfor rekkevidden: 4 m', g.dybde(50, 0), 4, 1e-12);
  /* Et punkt med dybde blir en kote der det står: terreng 30, 1 m ned = 29. */
  const h = new M.Fjellmodell({ standardkote: 26, rekkevidde: 10, terrengZ: () => 30,
    punkter: [{ x: 0, y: 0, dybde: 1 }] });
  sjekk('punkt med dybde i kotemodus', h.dybde(0, 0), 1, 1e-12);
  /* Uten standardkote veies dybdene som før, også når terrenget er kjent. */
  const d = new M.Fjellmodell({ standarddybde: 1, rekkevidde: 20, terrengZ: (x) => skraa(x),
    punkter: [{ x: 10, y: 0, dybde: 1 }] });
  sjekk('dybdemodus: punktet sier 1 m, bakgrunnen 1 m, alt 1 m', d.dybde(15, 0), 1, 1e-12);
}

console.log('\n4. Innmålt terreng (tillegg) flytter ikke koten');
{
  /* Koten er en høyde. Er det fylt 3 m siden DTM1, ligger berget på samme
     kote – det er 3 m mer løsmasse over det, ikke det samme. */
  const f = new M.Fjellmodell({ standardkote: 26, terrengZ: () => 30, tillegg: () => 3 });
  sjekk('DTM1 30, fylt 3 m, fjell 26: 7 m ned fra dagens bakke', f.dybde(0, 0), 7, 1e-12);
}

const grunnmal = () => Object.assign({}, Tomt.StandardTomtemal, {
  matjordDybde: 0, renskDybde: 0, slitelagTykkelse: 0, baerelagTykkelse: 0,
  forsterkningslag: 0, frostsikring: 0, avrettingslag: 0, overberg: 0,
  maksSokebredde: 60, maksSkjaeringsdybde: 0, maksFyllingshoyde: 0, maksVeggHoyde: 0,
  minAvstandTilBerg: 0, utskifting: false
});
const rektangel = (b, l) => [{ x: 0, y: 0 }, { x: b, y: 0 }, { x: b, y: l }, { x: 0, y: l }];

console.log('\n5. Byggegrop: kote 99 gir det samme som 1 m dybde på flatt terreng');
{
  const kjor = fjell => T.beregnTomtemasser({
    tomt: { punkter: rektangel(40, 60), kanter: [], nivaa: { modus: 'flat', kote: 97 } },
    mal: Object.assign(grunnmal(), { skjaeringLosmasse: 2, skjaeringFjell: 0.2 }),
    terreng: { z: () => 100 }, fjell, rutestorrelse: 0.5, bakkefaktor: 1
  }).sum;
  const d = kjor(new M.Fjellmodell({ standarddybde: 1 }));
  const k = kjor(new M.Fjellmodell({ standarddybde: 0.5, standardkote: 99, terrengZ: () => 100 }));
  sjekk('fjell likt', k.skjaeringFjell, d.skjaeringFjell, 1e-6);
  sjekk('løsmasse likt', k.skjaeringLosmasse, d.skjaeringLosmasse, 1e-6);
  /* Og fasiten fra tomteprøven: 4 880 m³ fjell. */
  sjekk('fjell = 4 880 m³ som i tomteprøven', k.skjaeringFjell, 4880, 60);
}

console.log('\n6. Byggegrop i skrått terreng med fjellet flatt på kote 99');
{
  /* Terrenget stiger fra 98 ved x = 0 til 102 ved x = 40 (z = 98 + 0,1 x).
     Gropa er 40 x 60 med bunn 97, fjellet ligger på 99. Bratte vegger, så
     nesten alt er inne i gropa:
       løsmasse  60 · ∫ fra 10 til 40 av (0,1 x - 1) dx = 60 · 45        = 2 700 m³
       fjell     60 · (∫ fra 0 til 10 av (1 + 0,1 x) dx + 30 · 2)
                 = 60 · (15 + 60)                                      = 4 500 m³
     Med en dybde (ikke kote) ville fjellet fulgt terrenget, og dette
     regnestykket var umulig å få til uten et punkt hver annen meter. */
  const terr = (x) => 98 + 0.1 * x;
  const r = T.beregnTomtemasser({
    tomt: { punkter: rektangel(40, 60), kanter: [], nivaa: { modus: 'flat', kote: 97 } },
    mal: Object.assign(grunnmal(), { skjaeringLosmasse: 0.02, skjaeringFjell: 0 }),
    terreng: { z: (x) => terr(x) },
    fjell: new M.Fjellmodell({ standarddybde: 0, standardkote: 99, terrengZ: (x) => terr(x) }),
    rutestorrelse: 0.5, bakkefaktor: 1
  }).sum;
  sjekk('løsmasse 2 700 m³', r.skjaeringLosmasse, 2700, 30);
  sjekk('fjell 4 500 m³', r.skjaeringFjell, 4500, 30);
  sjekk('summen er delene', r.skjaering, r.skjaeringLosmasse + r.skjaeringFjell, 1e-6);
}

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
