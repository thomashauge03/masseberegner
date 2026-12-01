'use strict';
/**
 * Stegene i HM Grunnlag (public/js/ui-steg.js) – bare dataen og reglene, ikke
 * skjermen. Skjermen prøves i nettleserprøven, gruppa `steg`.
 *
 *   node test/stegprove.js
 *
 * Det som skal holde: hver anleggstype har sin rekkefølge av steg, et steg-id
 * som ikke finnes for typen blir aldri stående, og hvert `data-steg`-merke i
 * index.html peker på et steg som finnes – ellers ville knappen aldri vises.
 */
const fs = require('fs');
const path = require('path');
const StegUI = require('../public/js/ui-steg.js');

let feil = 0, ok = 0;
function paastand(navn, sant, detalj) {
  if (sant) { ok++; console.log(`  ok   ${navn}`); }
  else { feil++; console.log(`  FEIL ${navn}${detalj ? '  ' + detalj : ''}`); }
}
const ider = type => (StegUI.STEG[type] || []).map(s => s.id);
const likt = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('1. Stegene for hver type');
const TYPER = ['veg', 'tomt', 'ror', 'rorplan', 'rorskisse', 'tin', 'punkt'];
for (const type of TYPER) {
  const s = StegUI.STEG[type] || [];
  paastand(`${type} har minst ett steg`, s.length >= 1, s.length);
  paastand(`${type} har unike steg-id`, new Set(ider(type)).size === s.length, ider(type).join(','));
  paastand(`${type} har navn og hjelp i hvert steg`,
    s.every(x => typeof x.navn === 'string' && x.navn && typeof x.hjelp === 'string' && x.hjelp.length > 10));
  if (type !== 'punkt') paastand(`${type} slutter med rapport`, ider(type)[ider(type).length - 1] === 'rapport', ider(type).join(','));
}
paastand('punkt har ett steg: punkter', likt(ider('punkt'), ['punkter']), ider('punkt').join(','));
paastand('rør fra fil: hent, rett, grøft, rapport', likt(ider('ror'), ['hent', 'rett', 'groft', 'rapport']), ider('ror').join(','));
paastand('tegnede rør: trase, kummer, grøft, rapport', likt(ider('rorplan'), ['trase', 'kummer', 'groft', 'rapport']), ider('rorplan').join(','));
paastand('rørskisse: trase, rapport', likt(ider('rorskisse'), ['trase', 'rapport']), ider('rorskisse').join(','));
paastand('veg: linje, høyder, mal, masser, rapport', likt(ider('veg'), ['linje', 'hoyder', 'mal', 'masser', 'rapport']), ider('veg').join(','));
paastand('tomt: tomt, høyder, masser, rapport', likt(ider('tomt'), ['tomt', 'hoyder', 'masser', 'rapport']), ider('tomt').join(','));
paastand('triangulering: hent, terreng, rapport', likt(ider('tin'), ['hent', 'terreng', 'rapport']), ider('tin').join(','));

console.log('2. Hvilken type et anlegg er');
paastand('ubestemt uten punkt har ingen steg', StegUI.typeAv({ ubestemt: true, punkt: false, anlegg: { type: 'veg' } }) === null);
paastand('ubestemt med punkt er «punkt»', StegUI.typeAv({ ubestemt: true, punkt: true, anlegg: { type: 'veg' } }) === 'punkt');
paastand('en veg er veg', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'veg' } }) === 'veg');
paastand('en tomt er tomt', StegUI.typeAv({ ubestemt: false, punkt: true, anlegg: { type: 'tomt' } }) === 'tomt');
paastand('en triangulering er tin', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'tin' } }) === 'tin');
paastand('rør fra fil er ror', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'ror', ror: {} } }) === 'ror');
paastand('Makin-rør er ror', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'ror', ror: { makin: {} } } }) === 'ror');
paastand('tegnede rør er rorplan', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'ror', ror: { plan: {} } } }) === 'rorplan');
paastand('en rørskisse er rorskisse', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: { type: 'ror', ror: { plan: { skisse: true } } } }) === 'rorskisse');
paastand('uten anlegg er det ingen steg', StegUI.typeAv({ ubestemt: false, punkt: false, anlegg: null }) === null);

console.log('3. Hvor man starter, og et steg som ikke finnes');
paastand('rør med innhold starter i Rett opp', StegUI.startsteg('ror', true) === 'rett');
paastand('rør uten innhold starter i Hent', StegUI.startsteg('ror', false) === 'hent');
paastand('ny veg starter i Tegn linje', StegUI.startsteg('veg', false) === 'linje');
paastand('punkt har bare ett steg å starte i', StegUI.startsteg('punkt', true) === 'punkter');
paastand('et veg-steg blir ikke stående på rør', StegUI.gyldig('ror', 'hoyder') === 'hent');
paastand('et steg som finnes, står', StegUI.gyldig('veg', 'hoyder') === 'hoyder');
paastand('ingen steg gir første steg', StegUI.gyldig('tomt', undefined) === 'tomt');

console.log('3b. Uten grøft – bare ledningsnettet');
const utenG = { type: 'ror', ror: { utenGroft: true } };
const medG = { type: 'ror', ror: {} };
const lid = (type, a) => StegUI.liste(type, a).map(s => s.id).join(',');
/* GRØFT-STEGET STÅR OGSÅ NÅR GRØFTA ER AV. Det var der brukeren lette etter
   knappen – og der knappen som slår den på igjen, må stå. Steget heter da
   «Grøft av», så man ser det i steglinja. */
paastand('rør uten grøft beholder Grøft-steget', lid('ror', utenG) === 'hent,rett,groft,rapport', lid('ror', utenG));
paastand('rør med grøft har alle fire', lid('ror', medG) === 'hent,rett,groft,rapport', lid('ror', medG));
const gSteg = a => StegUI.liste('ror', a).find(s => s.id === 'groft');
paastand('uten grøft heter steget «Grøft av»', StegUI.navnFor(gSteg(utenG), utenG) === 'Grøft av', StegUI.navnFor(gSteg(utenG), utenG));
paastand('med grøft heter steget «Grøft»', StegUI.navnFor(gSteg(medG), medG) === 'Grøft');
paastand('uten grøft sier hjelpelinja at den er av', /slått av/i.test(StegUI.hjelpFor(gSteg(utenG), utenG)), StegUI.hjelpFor(gSteg(utenG), utenG));
paastand('Grøft-steget har knappene for av og på', JSON.stringify(gSteg(medG).snarveier) === '["kall:GroftUI.slaAv","kall:GroftUI.slaPaa"]',
  JSON.stringify(gSteg(medG).snarveier));
paastand('en veg har ingen grøft å slå av', lid('veg', { type: 'veg' }) === 'linje,hoyder,mal,masser,rapport');
paastand('Grøft står seg når grøfta slås av', StegUI.gyldig('ror', 'groft', utenG) === 'groft');

console.log('4. Merkene i index.html');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const alle = new Set(['alltid']);
for (const t of TYPER) for (const id of ider(t)) alle.add(id);
const merker = [...html.matchAll(/data-steg="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/));
const ukjente = merker.filter(m => !alle.has(m));
paastand('hvert data-steg peker på et steg som finnes', ukjente.length === 0, ukjente.join(', '));

console.log(`\n${ok} tester ok, ${feil} feil`);
process.exit(feil ? 1 : 0);
