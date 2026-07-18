// Proof — [marcus] Franglais « gems » nettoyé dans la boutique + dates d'événements localisées.
// Avant :
//   - shop.tsx affichait le mot anglais « gems » en dur (confirmation d'achat l.50,
//     solde d'en-tête l.85, libellé de lot l.175) — vu par TOUT non-anglophone.
//   - events.tsx formatait la date via toLocaleDateString() SANS locale → retombait sur
//     la locale système (souvent en-US), ignorant la langue choisie dans l'app.
// Hors-ligne (pas de tsc/node_modules) : on lit les .ts/.tsx en TEXTE et on vérifie :
//   1) l'interface T déclare gemsUnit ;
//   2) gemsUnit existe, non vide, dans les 13 langues ;
//   3) shop.tsx ne contient plus le mot « gems » codé en dur et référence t.gemsUnit ;
//   4) events.tsx appelle toLocaleDateString AVEC la langue de l'app (lang).
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const i18n = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')
const shop = readFileSync(join(ROOT, 'app/shop.tsx'), 'utf8')
const events = readFileSync(join(ROOT, 'app/(tabs)/events.tsx'), 'utf8')

const LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']
const KEY = 'gemsUnit'
const fails = []

function blockFor(lang) {
  const start = i18n.indexOf(`const ${lang}: T = {`)
  if (start < 0) return null
  let end = i18n.length
  for (const other of LANGS) {
    if (other === lang) continue
    const s = i18n.indexOf(`const ${other}: T = {`, start + 1)
    if (s > start && s < end) end = s
  }
  const exp = i18n.indexOf('export const TRANSLATIONS', start)
  if (exp > start && exp < end) end = exp
  return i18n.slice(start, end)
}

// 1) interface T déclare gemsUnit
const iface = i18n.slice(i18n.indexOf('export type T = {'), i18n.indexOf('const fr: T = {'))
if (!new RegExp(`\\b${KEY}:\\s*string`).test(iface)) fails.push(`interface T: clé manquante ${KEY}`)

// 2) chaque langue : gemsUnit présent, non vide
for (const lang of LANGS) {
  const block = blockFor(lang)
  if (!block) { fails.push(`bloc langue introuvable: ${lang}`); continue }
  const m = block.match(new RegExp(`\\b${KEY}:\\s*'((?:[^'\\\\]|\\\\.)*)'`))
  if (!m) { fails.push(`${lang}: clé manquante ${KEY}`); continue }
  if (m[1].trim() === '') fails.push(`${lang}: valeur vide pour ${KEY}`)
}

// 3) shop.tsx : plus de « gems » codé en dur, et référence t.gemsUnit
const BANNED = [
  /`\$\{lot\.gems\} gems /,          // confirmation d'achat
  /\$\{gemBalance\} gems`/,           // solde d'en-tête
  />gems</,                            // libellé de lot
  /\.toLowerCase\(\)/,                 // hack latin-centrique retiré
]
for (const re of BANNED) {
  if (re.test(shop)) fails.push(`shop.tsx contient encore un littéral codé en dur: ${re}`)
}
if ((shop.match(/t\.gemsUnit/g) || []).length < 3)
  fails.push('shop.tsx doit référencer t.gemsUnit aux 3 emplacements (confirmation, solde, libellé)')

// 4) events.tsx : toLocaleDateString reçoit la langue de l'app
if (/toLocaleDateString\(\)/.test(events))
  fails.push('events.tsx: toLocaleDateString() encore appelé SANS locale')
if (!/const \{ t, lang \} = useLang\(\)/.test(events))
  fails.push('events.tsx: `lang` non extrait de useLang()')
if (!/toLocaleDateString\(lang\b/.test(events))
  fails.push('events.tsx: toLocaleDateString doit recevoir `lang`')

if (fails.length) {
  console.error('ÉCHEC PROOF shop/events i18n :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log(`OK — gemsUnit × ${LANGS.length} langues, shop.tsx sans franglais (t.gemsUnit ×3), events.tsx daté par la langue de l'app.`)
