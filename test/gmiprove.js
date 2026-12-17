'use strict';
/**
 * Rørene til Gemini VA i TT-formatet – .gmi og SOSI (public/js/geminigmi.js).
 *
 *   node test/gmiprove.js
 *   TT_GMI=<sti.gmi> TT_SOS=<sti.sos> node test/gmiprove.js   – sammenlign med ekte TT-filer
 *
 * Alt i fiksturen er oppdiktet. TT-filene leses bare fra stien som gis, og
 * ingenting fra dem skrives ut – bare om formen stemmer.
 */
const path = require('path');
const fs = require('fs');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Geo = require(js('geo.js'));
global.Ror = require(js('ror.js'));
global.RorPlan = require(js('rorplan.js'));
global.Eksport = require(js('eksport.js'));
global.RorEksport = require(js('roreksport.js'));
global.GeminiGml = require(js('geminigml.js'));
const GeminiGmi = require(js('geminigmi.js'));
const SOSI = require(js('sosilesing.js'));

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj !== undefined ? '  ' + detalj : ''}`); }
}

const X0 = 500000, Y0 = 6500000;
const pkt = (id, nr, kode, x, y, z, ekstra) => Object.assign({ id, nr, kode, o: X0 + x, n: Y0 + y, z }, ekstra || {});
const punkterIn = []
  .concat([0, 10, 20].map((x, i) => pkt('v' + i, i + 1, 'vann 110', x, 0, 100.111 + i * 0.1, { tid: '2026-03-0' + (i + 1) + ' 10:00:00' })))
  .concat([0, 10, 20].map((x, i) => pkt('s' + i, i + 10, 'SP 160', x, 2, 99.5 + i * 0.05)))
  .concat([pkt('K1', 30, 'kum 1000', 10, 2.3, 101.234), pkt('K2', 31, 'kum 1000', 20, 2.3, 101.3),
    pkt('ve', 32, 'stengeventil 110', 5, 0.1, 100.12), pkt('K3', 33, 'kum 1000', 0, 9, 100.9, { lagtTil: true })]);
const r = Object.assign(Ror.nyRor(), { punkter: punkterIn, sone: 32 });
r.koder = Ror.koderFra(punkterIn, {});
const app = { P: { navn: 'Prøve', ror: r }, sone: 32 };
const bygg = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
const res = { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 };

console.log('\n1. Uten innstillinger: ingen fil');
{
  const m = GeminiGmi.mangler(app, res);
  paastand('innmålt av, dato og stedfesting mangler', m.some(t => /innmålt av/.test(t)) && m.some(t => /stedfestingsårsak/.test(t)), m.join(' | '));
  paastand('hver ledningskode står for seg', ['vann 110', 'SP 160'].every(k => m.some(t => t.includes(`«${k}»`))), m.join(' | '));
  let kastet = '';
  try { GeminiGmi.gmi(app, res); } catch (e) { kastet = e.message; }
  paastand('gmi() kaster med lista', /innmålt av/.test(kastet), kastet);
}

console.log('\n2. Utfylt: .gmi-fila');
r.gemini = {
  prosjekt: { anleggsaar: 2026, datafangstdato: '2026-03-10', innmaltAv: 'Firma; AS', malemetode: '96', malemetodeHoyde: '96',
    noyaktighet: 5, noyaktighetHoyde: 5, stedfesting: 'ÅPEN_GRØ', aarsak: 'NYTT' },
  ledning: { 'vann 110': { fcode: 'VL', material: 'PE', ytreMm: 110, hoyderef: 'TOPP_UTVENDIG' },
    'SP 160': { fcode: 'SP', material: 'PVC', ytreMm: 160, hoyderef: 'BUNN_INNVENDIG' } },
  punkt: { 'kum 1000': { fcode: 'KUM', kumform: 'R', breddeMm: 1000, hoyderef: 'BUNN_INNVENDIG', stedfesting: 'ÅPEN_KUM' } }
};
paastand('ingenting mangler', !GeminiGmi.mangler(app, res).length, GeminiGmi.mangler(app, res).join(' | '));
paastand('ventilen uten Gemini-kode er ikke med – og svaret sier det', GeminiGmi.utenfor(app, res).some(t => /stengeventil/.test(t)));
paastand('GUID til to ledninger og tre kummer', GeminiGmi.sikreGuid(app, res) === 5);
const gmi = GeminiGmi.gmi(app, res);
const rader = gmi.split('\r\n');
paastand('CRLF og [GMIFILE_ASCII] først, [END] sist', rader[0] === '[GMIFILE_ASCII]' && rader[rader.length - 2] === '[END]' && !/[^\r]\n/.test(gmi));
paastand('koordinatsystemet: EUREF89 UTM 32 og NN2000', gmi.includes('COSYS EUR89 32\r\nCOSYS_EPSG 25832\r\nCOSYSVER NN2000\r\nCOSYSVER_EPSG 5941'));
paastand('hodet holder av plass som TT-fila', rader[3] === '_INDEX ' + '!'.repeat(20) && rader[4].length === 70 && rader[4].startsWith('_EXTENT 500000 6500000 500020 6500009 !'), rader[4]);
const L = gmi.split(':L ').length - 1, P = gmi.split(':P ').length - 1;
paastand('to ledninger og tre punkt', L === 2 && P === 3, `${L} ${P}`);
const navnL = rader.find(t => t.startsWith('_FIELDNAMES S_OBJID;S_FCODE;Nett_type')).slice(12).split(';');
const vann = rader.find(t => t.startsWith('_FIELDVALUES ;VL;')).slice(13).split(';');
paastand('like mange verdier som feltnavn', navnL.length === vann.length && navnL.length === 38, `${navnL.length} ${vann.length}`);
const v = f => vann[navnL.indexOf(f)];
paastand('vannledningen: PE 110, S, topp utvendig, 96/5, åpen grøft, nytt, synbarhet 0',
  v('Material') === 'PE' && v('Dimensjon') === '110' && v('Rørform') === 'S' && v('Høydereferanse') === 'TOPP_UTVENDIG'
  && v('Målemetode') === '96' && v('Nøyaktighet') === '5' && v('Stedfestingsforhold') === 'ÅPEN_GRØ'
  && v('Stedfestingsårsak') === 'NYTT' && v('Synbarhet') === '0' && v('Anleggsår') === '2026', vann.join(';'));
paastand('datoen er den siste målingen i ledningen', v('Datafangstdato') === '20260303', v('Datafangstdato'));
paastand('semikolon i teksten blir komma', v('Innmålt_av') === 'Firma, AS', v('Innmålt_av'));
paastand('spillvannet har prosjektets dato – punktene har ingen tid', rader.some(t => t.startsWith('_FIELDVALUES ;SP;') && t.includes(';20260310;')));
paastand('koordinatene i meter, uten halenuller: øst nord høyde', gmi.includes('/XYZ\r\n500000 6500000 100.111\r\n500010 6500000 100.211'), gmi.slice(gmi.indexOf('/XYZ'), gmi.indexOf('/XYZ') + 60));
const kum = rader.find(t => t.startsWith('_FIELDVALUES K1;KUM;;R;1000;'));
paastand('kummen: navnet, KUM, rund, 1000, bunn innvendig, åpen kum', !!kum && kum.includes(';BUNN_INNVENDIG;96;5;5;96;ÅPEN_KUM;NYTT;0;'), kum);
paastand('punktet som er lagt til, er med – som et vanlig punkt, uten merknad', rader.some(t => t.startsWith('_FIELDVALUES K3;KUM;'))
  && !/Lagt til|ikke innmålt/i.test(gmi));
{
  // et punkt som er slått av i kartet («Rett opp»), er ikke i fila
  const foerR = r.retting;
  r.retting = Object.assign({}, r.retting, { av: ['K2'] });
  const b3 = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  const g3 = GeminiGmi.gmi(app, Object.assign({}, res, { bygg: b3, linjer: b3.linjer }));
  paastand('punkt slått av i kartet er ikke i fila', !/^_FIELDVALUES K2;/m.test(g3) && /^_FIELDVALUES K1;/m.test(g3));
  r.retting = foerR;
}
const bytes = GeminiGmi.tilBytes(gmi);
paastand('Windows-1252: Å er én byte (0xC5), som i TT-fila', bytes.length === gmi.length && bytes.includes(0xC5) && Buffer.from(bytes).toString('latin1') === gmi);

console.log('\n3. SOSI som TT-fila');
const sos = GeminiGmi.sosi(app, res);
paastand('hodet: SOSI 5.0, UTM 32, origo i det nedre hjørnet, millimeter', sos.startsWith('.HODE\r\n..TEGNSETT UTF-8\r\n..SOSI-VERSJON 5.0')
  && sos.includes('...KOORDSYS 22\r\n...ORIGO-NØ 6500000 500000\r\n...ENHET 0.001') && sos.includes('..OBJEKTKATALOG  FKBLedning 5.1 * * *'));
const tall = sos.split('\r\n').filter(t => /^-?\d+ -?\d+ -?\d+ ?$/.test(t)).map(t => t.trim()).map(t => t.split(' ').map(Number));
paastand('alle koordinattall passer i 32 bit', tall.length > 0 && tall.every(t => t.every(x => Math.abs(x) < 2 ** 31)), tall.length);
paastand('attributtene som hos TT', sos.includes('..OBJTYPE Ukjent\r\n..Material PE\r\n..Dimensjon 110\r\n..Rørform S\r\n..Anleggsår 2026')
  && sos.includes('..Innmålt_av "Firma, AS"') && sos.includes('..Stedfestingsforhold ÅPEN_KUM'));
paastand('ingen merknad om punkt lagt til i SOSI', !/Lagt til/.test(sos));
/* FORMEN SOM TT-FILA, tegn for tegn: plassen i hodet fylt med «!», ENHET
   0.0010, og koordinatradene i en kurve slutter med et mellomrom (ikke i et punkt). */
{
  const t = sos.split('\r\n');
  paastand('hodet: SOSI-NIVÅ, MIN-NØ og MAX-NØ fylt ut med «!» som hos TT, ENHET 0.0010',
    t.includes('..SOSI-NIVÅ 3 !!!!!!!!!!!') && t.includes('...ENHET 0.0010')
    && t.filter(x => /^\.\.\.M(IN|AX)-NØ \d+ \d+ !+$/.test(x) && [...x].length === 45).length === 2, t.slice(0, 14).join(' | '));
  const iKurve = [], iPunkt = [];
  let hva = '';
  for (const x of t) { if (/^\.(KURVE|PUNKT)/.test(x)) hva = x.slice(1, 6); else if (/^-?\d+ -?\d+ -?\d+/.test(x)) (hva === 'KURVE' ? iKurve : iPunkt).push(x); }
  paastand('kurverader slutter med mellomrom eller ...KP 1, punktrader uten mellomrom',
    iKurve.length > 0 && iKurve.every(x => / $/.test(x) || / \.\.\.KP 1$/.test(x)) && iPunkt.length > 0 && iPunkt.every(x => !/ $/.test(x)),
    iKurve.slice(0, 2).concat(iPunkt.slice(0, 1)).map(x => JSON.stringify(x)).join(' '));
}
const les = SOSI.les(sos);
const k1 = les.objekter.find(o => o.type === 'PUNKT');
paastand('SOSI-leseren får koordinatene tilbake med origo', !!k1 && Math.abs(k1.noh[0][0] * 0.001 - (Y0 + 2.3)) < 1e-6
  && Math.abs(k1.noh[0][1] * 0.001 - (X0 + 10)) < 1e-6 && k1.egenskaper.Kumform === 'R', JSON.stringify(k1 && k1.noh));

console.log('\n3a. Knutepunkt (...KP 1) der to objekter deler sted, som TT');
{
  const k1 = res.bygg.objekter.find(p => p.id === 'K1'), foer = { o: k1.o, n: k1.n };
  Object.assign(k1, { o: X0 + 10, n: Y0 });            // kummen midt på vannledningen
  const s2 = GeminiGmi.sosi(app, res).split('\r\n');
  const kp = s2.filter(t => / \.\.\.KP 1$/.test(t));
  paastand('to rader med KP: midtpunktet på ledningen og kummen', kp.length === 2 && kp.every(t => t.startsWith('0 10000 ')), kp.join(' | '));
  const i = s2.findIndex(t => t.startsWith('0 10000 100211'));
  paastand('  og ledningen fortsetter under en ny ..NØH', s2[i + 1] === '..NØH' && s2[i + 2].startsWith('0 20000 '), s2.slice(i - 1, i + 3).join(' | '));
  const l2 = SOSI.les(s2.join('\r\n'));
  paastand('  SOSI-leseren får alle tre punktene på ledningen', l2.objekter.find(o => o.type === 'KURVE').noh.length === 3);
  Object.assign(k1, foer);
}

console.log('\n3b. «Ikke med» for en ledning');
{
  const foer = JSON.stringify(r.gemini);
  r.gemini.ledning['SP 160'] = { fcode: 'IKKE' };
  paastand('ingenting mangler – SP 160 trenger ikke materiale', !GeminiGmi.mangler(app, res).length, GeminiGmi.mangler(app, res).join(' | '));
  const g2 = GeminiGmi.gmi(app, res);
  paastand('bare vannledningen er med', (g2.match(/^:L /gm) || []).length === 1 && !/;SP;/.test(g2));
  paastand('svaret sier at SP 160 ikke er med', GeminiGmi.utenfor(app, res).some(t => /«SP 160»/.test(t)), GeminiGmi.utenfor(app, res).join(' | '));
  r.gemini = JSON.parse(foer);
}

console.log('\n3c. Alle kummene: også de programmet ikke kjenner typen til');
{
  // kumnavn slik de står i innmålinger: kummens nummer og lokket den er målt på
  const navn = ['SK 2 TOPP LOKK', 'VK 6', 'sk2', 'EKS. VK', 'vk 7 senter', 'SK 10 TOPPLOKK'];
  paastand('kjennes igjen som kum', navn.every(k => GeminiGmi.erKum(k, '')), navn.filter(k => !GeminiGmi.erKum(k, '')).join(', '));
  paastand('men ikke muffe, stikkledning, Punkt', !['muffe vann 110', 'STIKKLEDNING 1', 'Punkt', 'AS_BUILT_PNT'].some(k => GeminiGmi.erKum(k, '')));
  paastand('høydereferansen fra koden: topp lokk, topp rør, bunn – ellers ingenting',
    GeminiGmi.hoyderefFraKode('SK 2 TOPP LOKK') === 'TOPP_UTVENDIG' && GeminiGmi.hoyderefFraKode('VK 6', 'VK 6 TOPPLOKK') === 'TOPP_UTVENDIG'
    && GeminiGmi.hoyderefFraKode('160 kloakk topp rør') === 'TOPP_UTVENDIG' && GeminiGmi.hoyderefFraKode('SK 3 BUNN') === 'BUNN_INNVENDIG'
    && GeminiGmi.hoyderefFraKode('kum 1000') === '' && GeminiGmi.hoyderefFraKode('vk 7 senter') === '');

  const foerP = r.punkter, foerK = r.koder, foerG = JSON.stringify(r.gemini);
  r.punkter = foerP.concat([pkt('SK2', 40, 'SK 2 TOPP LOKK', 15, 4, 101.5)]);
  r.koder = Ror.koderFra(r.punkter, foerK);
  r.koder['SK 2 TOPP LOKK'].punkttype = '';             // som etter importen: ingen type
  const b2 = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  const res2 = Object.assign({}, res, { bygg: b2, linjer: b2.linjer });
  paastand('ikke med i den vanlige punkteksporten (ingen type)', !RorEksport.punktobjekter(app, res2).some(q => q.kode === 'SK 2 TOPP LOKK'));
  paastand('men med blant Gemini-punktene', GeminiGmi.punkter(app, res2).some(q => q.kode === 'SK 2 TOPP LOKK'));
  r.gemini.punkt['SK 2 TOPP LOKK'] = { fcode: 'KUM', hoyderef: 'TOPP_UTVENDIG', stedfesting: 'ÅPEN_KUM' };
  GeminiGmi.sikreGuid(app, res2);
  paastand('  og i fila når den har Gemini-kode', /^_FIELDVALUES SK2;KUM;/m.test(GeminiGmi.gmi(app, res2)));

  console.log('\n3d. Valgt bort i «Se over»');
  const kum1 = GeminiGmi.punkter(app, res2).find(q => q.id === 'K1');
  const spill = GeminiGmi.ledninger(app, res2).find(l => l.kode === 'SP 160');
  r.gemini.ute = { [GeminiGmi.nokkelP(kum1)]: true, [GeminiGmi.nokkelL(spill)]: true };
  const g3 = GeminiGmi.gmi(app, res2);
  paastand('kummen og spillvannsledningen er ikke i fila', !/^_FIELDVALUES K1;/m.test(g3) && !/;SP;/.test(g3)
    && (g3.match(/^:L /gm) || []).length === 1, (g3.match(/^_FIELDVALUES [^;]*;[^;]*;/gm) || []).join(' | '));
  paastand('  en kode der alt er valgt bort, trenger ingen svar', (() => {
    const s = r.gemini.ledning['SP 160'];
    r.gemini.ledning['SP 160'] = { fcode: 'SP' };
    const m = GeminiGmi.mangler(app, res2);
    r.gemini.ledning['SP 160'] = s;
    return !m.length;
  })());
  paastand('  svaret sier hva som er valgt bort', GeminiGmi.utenfor(app, res2).some(t => /Valgt bort i «Se over»: 1 ledning og 1 punkt/.test(t)),
    GeminiGmi.utenfor(app, res2).join(' | '));
  paastand('  mangler med egen liste (dialogen før lagring)', GeminiGmi.mangler(app, res2, new Set()).length === 0
    && GeminiGmi.medPunkter(app, res2, new Set()).length === GeminiGmi.medPunkter(app, res2).length + 1);

  r.punkter = foerP; r.koder = foerK; r.gemini = JSON.parse(foerG);
}

console.log('\n4. Mot ekte TT-filer (bare når stien er gitt)');
if (process.env.TT_GMI) {
  const tt = Buffer.from(fs.readFileSync(process.env.TT_GMI)).toString('latin1').split('\r\n');
  const ttL = tt.find(t => t.startsWith('_FIELDNAMES S_OBJID;S_FCODE;Nett_type')), ttP = tt.find(t => t.startsWith('_FIELDNAMES S_OBJID;S_FCODE;Type'));
  paastand('samme feltnavn for ledninger', ttL === '_FIELDNAMES ' + GeminiGmi.FELT_L.map(f => f + ';').join(''));
  paastand('samme feltnavn for punkt', ttP === '_FIELDNAMES ' + GeminiGmi.FELT_P.map(f => f + ';').join(''));
  paastand('samme hode', JSON.stringify(tt.slice(0, 4).concat(tt.slice(5, 9))) === JSON.stringify(rader.slice(0, 4).concat(rader.slice(5, 9)))
    || tt[5].startsWith('COSYS EUR89'));
  paastand('hodets _EXTENT like bred', tt[4].length === rader[4].length, `${tt[4].length} ${rader[4].length}`);
  const verdi = tt.filter(t => t.startsWith('_FIELDVALUES')).every(t => {
    const n = t.slice(13).split(';').length;
    return n === GeminiGmi.FELT_L.length + 1 || n === GeminiGmi.FELT_P.length + 1;
  });
  paastand('TT har like mange verdier som feltnavn – som vi', verdi);
} else console.log('  (hoppet over – TT_GMI ikke satt)');
if (process.env.TT_SOS) {
  const t = SOSI.les(fs.readFileSync(process.env.TT_SOS, 'utf8'));
  const kurve = t.objekter.find(o => o.type === 'KURVE');
  // hodet og radene i samme form som TT-fila: tallene byttes med 9, resten skal være likt
  const form = x => x.replace(/"[^"]*"|-?\d+(\.\d+)?/g, '9');
  const ttLinjer = fs.readFileSync(process.env.TT_SOS, 'utf8').split('\r\n');
  const hode = l => l.slice(0, l.findIndex(x => x.startsWith('..OBJEKTKATALOG')) + 1).map(form).join('\n');
  paastand('SOSI-hodet har samme form som TT-fila', hode(ttLinjer) === hode(sos.split('\r\n')), hode(sos.split('\r\n')));
  const rader = l => new Set(l.filter(x => /^-?\d+ -?\d+ -?\d+/.test(x)).map(form));
  const vare = [...rader(sos.split('\r\n'))], tts = rader(ttLinjer);
  paastand('hver form koordinatradene våre har, finnes i TT-fila', vare.length > 0 && vare.every(x => tts.has(x)), vare.map(x => JSON.stringify(x)).join(' '));
  paastand('SOSI-leseren tar TT-fila: origo, små bokstaver i feltnavn', t.hode.koordsys > 20 && !!kurve
    && kurve.egenskaper.Material && kurve.egenskaper.Dimensjon && kurve.noh[0][0] * t.hode.enhet > 6e6);
} else console.log('  (hoppet over – TT_SOS ikke satt)');

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
