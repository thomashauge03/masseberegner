/*
 * Minifiserer public/js i Vercel-bygget.
 *
 * Kildene i repoet forblir lesbare. De er fulle av forklaringer som brukerne
 * ellers laster ned før de får logget inn (3,8 MB i alt). Bare Vercel
 * kjører dette, på sin egen kopi: kjøres det lokalt, blir kildefilene
 * overskrevet, og derfor nekter skriptet uten VERCEL=1 eller --mappe.
 *
 * Hver fil minifiseres for seg, uten å samles i én pakke. Skriptene deler
 * globale navn (Lager, Masser, ...) på tvers av filene, og esbuild lar
 * toppnivånavn i et vanlig skript stå når det ikke samler.
 *
 *   node bygg.mjs --mappe <kopi av public>   prøv på en kopi
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'esbuild'

const i = process.argv.indexOf('--mappe')
const rot = i > 0 ? process.argv[i + 1] : process.env.VERCEL === '1' ? 'public' : null
if (!rot) {
  console.error('Kjøres bare på Vercel. Lokalt: node bygg.mjs --mappe <kopi av public>')
  process.exit(1)
}

// nettlesertest.js lastes bare med ?test=1 og beholdes lesbar, så feilene den
// melder peker på linjer man finner igjen. ui-veg3d.js leser testen som tekst
// (forvalget for vindu: står i kilden), så den må stå som den er.
//
// CSS minifiseres IKKE: esbuild skriver rgba(160, 163, 170, 0.75) om til
// #a0a3aabf, og Farger leser fargene som tekst fra CSS-variablene og
// sammenligner dem med det lerretet melder tilbake. Prøvd: tre røde prøver.
const HOPP_OVER = new Set(['nettlesertest.js', 'ui-veg3d.js'])

let før = 0
let etter = 0
for (const [mappe, loader] of [['js', 'js']]) {
  for (const navn of readdirSync(join(rot, mappe))) {
    if (!navn.endsWith('.' + loader) || HOPP_OVER.has(navn)) continue
    const sti = join(rot, mappe, navn)
    const kilde = readFileSync(sti, 'utf8')
    const { code } = await transform(kilde, { loader, minify: true, legalComments: 'none', charset: 'utf8' })
    writeFileSync(sti, code)
    før += Buffer.byteLength(kilde)
    etter += Buffer.byteLength(code)
  }
}
console.log(`Minifisert: ${(før / 1048576).toFixed(1)} MB til ${(etter / 1048576).toFixed(1)} MB`)
