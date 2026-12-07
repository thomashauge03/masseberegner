'use strict';
/**
 * Rørene til Gemini VA – GML etter Norsk Vann «Ledningsdata AsBuilt» 2.2.
 *
 *   node test/geminiprove.js
 *
 * Alt er oppdiktet. Fila prøves mot det offisielle skjemaet
 * (test/skjema/Asbuilt-2.2.xsd) med xmllint når det finnes – skjemaet henter
 * GML-skjemaene fra schemas.opengis.net, så uten nett hoppes den prøven over
 * og sies tydelig fra om.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const js = f => path.join(__dirname, '..', 'public', 'js', f);
global.Geo = require(js('geo.js'));
global.Ror = require(js('ror.js'));
global.RorPlan = require(js('rorplan.js'));
global.Eksport = require(js('eksport.js'));
global.RorEksport = require(js('roreksport.js'));
const GeminiGml = require(js('geminigml.js'));

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}

const XSD = path.join(__dirname, 'skjema', 'Asbuilt-2.2.xsd');
/** Prøver XML-teksten mot skjemaet. null = kunne ikke prøve (ingen xmllint eller nett). */
function motSkjema(xml) {
  const fil = path.join(os.tmpdir(), `gemini-prove-${process.pid}-${Date.now()}.gml`);
  fs.writeFileSync(fil, xml, 'utf8');
  try {
    const r = spawnSync('xmllint', ['--noout', '--schema', XSD, fil], { encoding: 'utf8', timeout: 90000 });
    if (r.error) return null;
    const ut = (r.stderr || '') + (r.stdout || '');
    if (/failed to load|Failed to parse the XML resource|I\/O error|not been compiled|unable to connect/i.test(ut)) return null;
    return { gyldig: r.status === 0, melding: ut.trim() };
  } finally { fs.unlinkSync(fil); }
}

/* ---------------- fiksturen ----------------
   Et innmålt anlegg i UTM 32: vann 110 og spillvann 160 side om side,
   overvann 200 på tvers, to kummer, en ventil og et punkt brukeren har lagt
   inn selv. Tre desimaler, som fra maskinen. */
const X0 = 500000, Y0 = 6500000;
const pkt = (id, nr, kode, x, y, z, ekstra) => Object.assign({ id, nr, kode, o: X0 + x, n: Y0 + y, z }, ekstra || {});
const punkterIn = []
  .concat([0, 10, 20].map((x, i) => pkt('v' + i, i + 1, 'vann 110', x, 0, 100.111 + i * 0.1)))
  .concat([0, 10, 20].map((x, i) => pkt('s' + i, i + 10, 'SP 160', x, 2, 99.5 + i * 0.05)))
  .concat([0, 8].map((y, i) => pkt('o' + i, i + 20, 'OV 200', 30, y, 98.0 - i * 0.1)))
  .concat([pkt('k1', 30, 'kum 1000', 10, 2.3, 101.234), pkt('k2', 31, 'kum 1000', 20, 2.3, 101.3),
    pkt('ve', 32, 'stengeventil 110', 5, 0.1, 100.12), pkt('k3', 33, 'kum 1000', 30, 9, 100.9, { lagtTil: true })]);
const r = Object.assign(Ror.nyRor(), { punkter: punkterIn, sone: 32 });
r.koder = Ror.koderFra(punkterIn, {});
const app = { P: { navn: 'Prøve', ror: r }, sone: 32 };
function lag() {
  const bygg = Ror.byggLinjer(r, { maksAvstand: 25 }, p => ({ x: p.o, y: p.n }));
  return { type: 'ror', sone: 32, bygg, linjer: bygg.linjer, profiler: new Map(), kummer: [], bakkefaktor: 1 };
}
let res = lag();

console.log('\n1. Uten innstillinger: ingen fil, og svaret sier hva som mangler');
{
  const m = GeminiGml.mangler(app, res);
  paastand('prosjektnavn, anleggsår og målemetode mangler', m.some(t => /prosjektnavn/i.test(t))
    && m.some(t => /anleggsår/i.test(t)) && m.some(t => /målemetode/i.test(t)), m.join(' | '));
  paastand('hver ledningskode står for seg', ['vann 110', 'SP 160', 'OV 200'].every(k => m.some(t => t.includes(`«${k}»`))), m.join(' | '));
  paastand('kumkoden står', m.some(t => t.includes('«kum 1000»')), m.join(' | '));
  let kastet = '';
  try { GeminiGml.gml(app, res); } catch (e) { kastet = e.message; }
  paastand('gml() kaster med lista', /prosjektnavn/i.test(kastet), kastet);
}

/* Det brukeren lagrer i dialogen. Prosjektnavnet har tegn som må escapes. */
const utfylt = () => ({
  prosjekt: { prosjektnavn: 'Prøvefelt <A & B> "nord"', anleggsaar: 2026, datafangstdato: '2026-11-30',
    eiertype: 'kommunal', eier: 'Prøve kommune', status: 'iBruk', malemetode: '96', malemetodeHoyde: '96',
    noyaktighet: 2, noyaktighetHoyde: 3, stedfestingsforhold: 'åpenGrøft' },
  ledning: {
    'vann 110': { bruk: 'vann', materiale: 'PE100', ytreMm: 110, indreMm: 90, trykkforhold: 'trykk', trykklasse: 'PN16',
      hoydereferanse: 'toppUtvendig', ledningsform: 'rør', funksjon: 'transport', nobb: '' },
    'SP 160': { bruk: 'spillvann', materiale: 'PVC', ytreMm: 160, indreMm: 147, trykkforhold: 'selvfall', trykklasse: '',
      hoydereferanse: 'bunnInnvendig', ledningsform: 'rør', funksjon: 'transport', nobb: '1234567' },
    'OV 200': { bruk: 'overvann', materiale: 'PP', ytreMm: 200, indreMm: 176, trykkforhold: 'selvfall', trykklasse: '',
      hoydereferanse: 'bunnInnvendig', ledningsform: 'rør', funksjon: 'transport', nobb: '' }
  },
  kum: {
    'kum 1000': { kumtype: 'kum', kumform: 'rund', breddeMm: 1000, konstruksjon: 'prefabrikert',
      konstruksjonsmateriale: 'betong', stige: 'ja', kumbruk: { vann: false, spillvann: true, overvann: false, felles: false },
      hoydereferanse: 'toppUtvendig' }
  }
});

console.log('\n2. Utfylt: fila');
r.gemini = utfylt();
res = lag();
let xml = '';
{
  paastand('ingenting mangler', GeminiGml.mangler(app, res).length === 0, GeminiGml.mangler(app, res).join(' | '));
  const nye = GeminiGml.sikreGuid(app, res);
  paastand('GUID til tre ledninger og tre kummer', nye === 6, String(nye));
  xml = GeminiGml.gml(app, res);
  paastand('UTF-8 og GML 3.2', xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')
    && xml.includes('xmlns:gml="http://www.opengis.net/gml/3.2"'));
  paastand('Norsk Vann AsBuilt 2.2-navnerommet', xml.includes('xmlns:app="http://skjema.geonorge.no/SOSI/produktspesifikasjon/Norskvann-Asbuilt/2.2"'));
  paastand('vann → VA_Vannledning, spillvann → VA_Avløpsledning, overvann → VA_Overvannsledning',
    (xml.match(/<app:VA_Vannledning /g) || []).length === 1 && (xml.match(/<app:VA_Avløpsledning /g) || []).length === 1
    && (xml.match(/<app:VA_Overvannsledning /g) || []).length === 1);
  paastand('tre kummer, ventilen ikke med', (xml.match(/<app:VA_Kum /g) || []).length === 3 && !/ventil/i.test(xml));
  paastand('UTM 32 + NN2000 (EPSG 5972), tre dimensjoner', xml.includes('srsName="http://www.opengis.net/def/crs/EPSG/0/5972"')
    && /srsDimension="3"/.test(xml));
  paastand('kummen står slik den ble målt: øst nord høyde', xml.includes('<gml:pos>500010.000 6500002.300 101.234</gml:pos>'));
  paastand('vannet: punktene slik de ble målt', xml.includes('500000.000 6500000.000 100.111 500010.000 6500000.000 100.211'));
  paastand('diameter i meter', xml.includes('<app:ytreDiameter>0.11</app:ytreDiameter>')
    && xml.includes('<app:indreDiameter>0.09</app:indreDiameter>'));
  paastand('trykklasse på vannet', xml.includes('<app:trykklasse>PN16</app:trykklasse>'));
  paastand('spillvannet: bruk og selvfall', xml.includes('<app:bruk>spillvann</app:bruk>') && xml.includes('<app:trykkforhold>selvfall</app:trykkforhold>'));
  paastand('overvannet: bruk overvann og overflatevann', xml.includes('<app:bruk>overvannOverflatevann</app:bruk>'));
  paastand('NOBB-nummeret der det finnes, ellers «ukjent»', xml.includes('<app:komponentkodesystem>NOBB-nummer</app:komponentkodesystem>')
    && xml.includes('<app:komponentkodeverdi>1234567</app:komponentkodeverdi>')
    && xml.includes('<app:komponentkodesystem>other: ukjent</app:komponentkodesystem>'));
  paastand('prosjektnavnet escapet', xml.includes('Prøvefelt &lt;A &amp; B&gt; &quot;nord&quot;') && !xml.includes('<A & B>'));
  paastand('kum lagt til av brukeren er merket', /Lagt til, ikke innmålt/.test(xml));
  paastand('kumbredden i meter', xml.includes('<app:bredde>1</app:bredde>'));
  const svar = motSkjema(xml);
  if (svar === null) console.log('  --   skjemaprøven hoppet over: xmllint eller nett mangler');
  else {
    paastand('gyldig mot Asbuilt.xsd (xmllint)', svar.gyldig, svar.melding.slice(0, 1500));
    // og prøven kan si nei: uten status, og med to felt i feil rekkefølge
    const utenStatus = motSkjema(xml.replace(/<app:status>[^<]*<\/app:status>/, ''));
    paastand('  prøven avviser en ledning uten status', utenStatus && !utenStatus.gyldig);
    const byttet = motSkjema(xml.replace(/(<app:datafangstdato>[^<]*<\/app:datafangstdato>)(<app:datasett_navn>[^<]*<\/app:datasett_navn>)/, '$2$1'));
    paastand('  prøven avviser feil rekkefølge', byttet && !byttet.gyldig);
  }
}

console.log('\n3. Ny eksport: samme GUID');
{
  const guid = x => (x.match(/<app:guid>([^<]+)<\/app:guid>/g) || []).join(',');
  const nye = GeminiGml.sikreGuid(app, lag());
  const xml2 = GeminiGml.gml(app, lag());
  paastand('ingen nye GUID', nye === 0, String(nye));
  paastand('samme GUID i samme rekkefølge', guid(xml) === guid(xml2) && guid(xml).split(',').length === 6);
  paastand('ventilen står i det som ikke er med', GeminiGml.utenfor(app, lag()).some(t => /stengeventil 110/.test(t)),
    GeminiGml.utenfor(app, lag()).join(' | '));
}

console.log('\n4. Det som må stemme før fila skrives');
{
  const g = utfylt();
  g.ledning['vann 110'].indreMm = 120;
  g.ledning['vann 110'].trykklasse = '';
  g.prosjekt.anleggsaar = 26;
  g.prosjekt.datafangstdato = '30.11.2026';
  r.gemini = Object.assign(g, { guid: r.gemini.guid });
  const m = GeminiGml.mangler(app, lag());
  paastand('indre diameter større enn ytre', m.some(t => /«vann 110».*indre/i.test(t)), m.join(' | '));
  paastand('vannledning uten trykklasse', m.some(t => /«vann 110».*trykklasse/i.test(t)), m.join(' | '));
  paastand('anleggsåret må ha fire siffer', m.some(t => /anleggsår/i.test(t)), m.join(' | '));
  paastand('datoen må være en dato', m.some(t => /datafangstdato/i.test(t)), m.join(' | '));
  r.gemini = utfylt();
  r.sone = 34;
  const m34 = GeminiGml.mangler(app, lag());
  paastand('UTM 34 er ikke i spesifikasjonen', m34.some(t => /sone 34/i.test(t)), m34.join(' | '));
  r.sone = 32;
}

console.log('\n5. Hver kode i valglistene finnes i skjemaet');
{
  /* «duktiltStøpejern» sto i lista – skjemaet staver det «duktiltStøpjern».
     Valgt, ga det en fil xmllint avviste, uten at manglerlista sa noe. */
  const xsd = fs.readFileSync(XSD, 'utf8');
  const lov = new Set([...xsd.matchAll(/<(?:\w+:)?enumeration\s+value="([^"]*)"/g)].map(m => m[1]));
  /* Eiertype og stige er gml:CodeType i skjemaet – fri tekst der. Verdiene
     står i produktspesifikasjonen (5.1.1.4 Eiertype, 5.1.1.12 JaNei). Bruk
     skrives slik TYPE sier (overvann → overvannOverflatevann). */
  const SPEK = { eiertype: ['annet', 'fylke', 'interkommunal', 'kommunal', 'privat', 'statlig', 'ukjent'], stige: ['ja', 'nei'] };
  const ukjente = [];
  for (const [liste, par] of Object.entries(GeminiGml.KODER)) {
    for (const [k] of par) {
      const skrevet = liste === 'bruk' ? GeminiGml.TYPE[k] && GeminiGml.TYPE[k].bruk : k;
      if (SPEK[liste] ? !SPEK[liste].includes(k) : !lov.has(skrevet)) ukjente.push(`${liste}: ${k}`);
    }
  }
  paastand('skjemaet har kodene', lov.size > 100, String(lov.size));
  paastand('ingen kode som skjemaet ikke kjenner', ukjente.length === 0, ukjente.join(', '));
}

console.log('\n6. ID-ene som er levert, overlever angre');
{
  /* Angre la tilbake prosjektet slik det var før fila ble laget – uten
     GUID-ene. Neste fil ga de samme rørene nye ID-er, og Gemini fikk dem
     to ganger. */
  const naa = { anlegg: [
    { id: 'a1', type: 'ror', ror: { gemini: { prosjekt: { status: 'iBruk' }, guid: { 'l:x': 'G1', 'p:k': 'G2' } } } },
    { id: 'a2', type: 'ror', ror: { gemini: { guid: { 'l:y': 'G4' } } } },
    { id: 'a3', type: 'veg' }] };
  const tilbake = { anlegg: [
    { id: 'a1', type: 'ror', ror: { gemini: { guid: { 'p:z': 'G3' } } } },
    { id: 'a2', type: 'ror', ror: {} },
    { id: 'a3', type: 'veg' }] };
  GeminiGml.beholdGuid(naa, tilbake);
  const g1 = tilbake.anlegg[0].ror.gemini;
  paastand('GUID-ene fra nå blir med tilbake', g1.guid['l:x'] === 'G1' && g1.guid['p:k'] === 'G2' && g1.guid['p:z'] === 'G3',
    JSON.stringify(g1.guid));
  paastand('  men innstillingene angres som før', !g1.prosjekt);
  paastand('  også i et anlegg som ikke hadde noe', tilbake.anlegg[1].ror.gemini && tilbake.anlegg[1].ror.gemini.guid['l:y'] === 'G4');
  paastand('  og vegen røres ikke', !tilbake.anlegg[2].ror);
  // et anlegg som ikke finnes etter angre, gir ingen feil
  const uten = { anlegg: [{ id: 'a3', type: 'veg' }] };
  GeminiGml.beholdGuid(naa, uten);
  paastand('  et anlegg som angres bort, gir ingen feil', uten.anlegg.length === 1 && !uten.anlegg[0].ror);
}

console.log('\n7. Objekter fra en tidligere fil som ikke er med lenger');
{
  /* Et rør som brytes, kobles eller får ny kode, blir et nytt objekt med ny
     ID. Det gamle ligger fortsatt i Gemini – svaret skal si fra. */
  r.gemini = utfylt();
  GeminiGml.sikreGuid(app, lag());
  const tidligere = t => /tidligere Gemini-fil/.test(t);
  paastand('ingen melding når alt er med', !GeminiGml.utenfor(app, lag()).some(tidligere), GeminiGml.utenfor(app, lag()).join(' | '));
  const alle = r.punkter;
  r.punkter = alle.filter(p => p.id !== 's2' && p.id !== 'k2');
  const u = GeminiGml.utenfor(app, lag());
  paastand('et endret rør og en fjernet kum står i svaret', u.some(t => tidligere(t) && /\b2 objekt/.test(t)), u.join(' | '));
  r.punkter = alle;
}

console.log('\n8. Det som kan leses av importen');
{
  const lag = (kilder, punkter) => Object.assign(Ror.nyRor(), { kilder, punkter: punkter || [] });
  let f = GeminiGml.fraImporten(lag([{ fil: 'a.xml', program: 'Xsite Manage', dato: '2026-09-01' },
    { fil: 'b.xml', program: 'Xsite Manage', dato: '2026-09-03T08:00:00' }]));
  paastand('datoen er den siste målingen, året følger', f.datafangstdato === '2026-09-03' && f.anleggsaar === 2026, JSON.stringify(f));
  paastand('målt med Xsite: GNSS RTK (96) for både plass og høyde', f.malemetode === '96' && f.malemetodeHoyde === '96');
  f = GeminiGml.fraImporten(lag([{ program: 'Makin 3D', dato: '' }], [{ tid: '2026-10-02T12:00:00' }, { tid: '2026-10-05 07:00' }]));
  paastand('uten dato på fila: punktenes tid', f.datafangstdato === '2026-10-05' && f.malemetode === '96', JSON.stringify(f));
  f = GeminiGml.fraImporten(lag([{ program: 'Xsite Manage', dato: '2026-09-01' }, { program: 'Leica', dato: '2026-09-02' }]));
  paastand('blandet med et annet instrument: ingen målemetode', !f.malemetode && f.datafangstdato === '2026-09-02', JSON.stringify(f));
  f = GeminiGml.fraImporten(lag([{ program: '', dato: 'tull' }]));
  paastand('ingenting å lese: ingenting foreslått', Object.keys(f).length === 0, JSON.stringify(f));
}

console.log('\n9. Det som huskes til neste prosjekt');
{
  const h = GeminiGml.tilHusk(utfylt(), { prosjekt: { eiertype: 'privat', status: 'iBruk' },
    ledning: { 'gammel 50': { bruk: 'vann' } } });
  paastand('eier, status, målemetode og stedfesting huskes', h.prosjekt.eiertype === 'kommunal' && h.prosjekt.status === 'iBruk'
    && h.prosjekt.malemetode === '96' && h.prosjekt.stedfestingsforhold === 'åpenGrøft', JSON.stringify(h.prosjekt));
  paastand('  men ikke det som hører til prosjektet', !('prosjektnavn' in h.prosjekt) && !('datafangstdato' in h.prosjekt)
    && !('anleggsaar' in h.prosjekt) && !('eier' in h.prosjekt) && !('noyaktighet' in h.prosjekt));
  paastand('rørkodene huskes, uten høydereferanse', h.ledning['vann 110'].indreMm === 90 && h.ledning['vann 110'].trykklasse === 'PN16'
    && !('hoydereferanse' in h.ledning['vann 110']), JSON.stringify(h.ledning['vann 110']));
  paastand('  og tomme felt huskes ikke', !('nobb' in h.ledning['vann 110']));
  paastand('kumkodene huskes, uten høydereferanse', h.kum['kum 1000'].kumform === 'rund' && h.kum['kum 1000'].kumbruk.spillvann === true
    && !('hoydereferanse' in h.kum['kum 1000']));
  paastand('koder fra før blir liggende', h.ledning['gammel 50'] && h.ledning['gammel 50'].bruk === 'vann');
  paastand('ødelagt lagring gir ingen feil', !!GeminiGml.tilHusk(utfylt(), 'tull').prosjekt);
}

console.log(`\n${ok} ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
