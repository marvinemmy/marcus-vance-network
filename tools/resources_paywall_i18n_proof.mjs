// Proof — [marcus][i18n] paywall RESSOURCES (app/(tabs)/resources.tsx) passé par i18n.
// Avant : les libellés du moment de PAYER étaient du français codé en dur
//   ('Dans le panier', 'Ajouter', 'Acheter $X', 'Inclus à vie…', 'Encore N pour valider…',
//    'ressource(s)', alert 'Paiement') — vus par TOUT non-francophone au checkout.
// Hors-ligne (pas de tsc/node_modules) : on lit les .ts/.tsx en TEXTE et on VÉRIFIE
//   1) l'interface T déclare chaque nouvelle clé res*,
//   2) chaque clé existe, non vide, dans les 13 langues (placeholders {{...}} présents),
//   3) resources.tsx ne contient plus les littéraux français codés en dur,
//   4) resources.tsx référence bien les clés i18n.
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const i18n = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')
const res = readFileSync(join(ROOT, 'app/(tabs)/resources.tsx'), 'utf8')

const LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']
const NEW_KEYS = [
  'resInCart', 'resAdd', 'resCartItem', 'resCartItems',
  'resCartNeedMore', 'resCartLifetime', 'resBuy', 'resPaymentTitle',
]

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

// 1) interface T déclare bien chaque nouvelle clé
const iface = i18n.slice(i18n.indexOf('export type T = {'), i18n.indexOf('const fr: T = {'))
for (const k of NEW_KEYS) {
  if (!new RegExp(`\\b${k}:\\s*string`).test(iface)) fails.push(`interface T: clé manquante ${k}`)
}

// 2) chaque langue : chaque clé présente, valeur non vide ; placeholders conservés
for (const lang of LANGS) {
  const block = blockFor(lang)
  if (!block) { fails.push(`bloc langue introuvable: ${lang}`); continue }
  for (const k of NEW_KEYS) {
    const m = block.match(new RegExp(`\\b${k}:\\s*'((?:[^'\\\\]|\\\\.)*)'`))
    if (!m) { fails.push(`${lang}: clé manquante ${k}`); continue }
    if (m[1].trim() === '') fails.push(`${lang}: valeur vide pour ${k}`)
    if (k === 'resCartNeedMore' && (!m[1].includes('{{n}}') || !m[1].includes('{{min}}')))
      fails.push(`${lang}: resCartNeedMore doit contenir {{n}} et {{min}}`)
    if (k === 'resBuy' && !m[1].includes('{{amount}}'))
      fails.push(`${lang}: resBuy doit contenir {{amount}}`)
  }
}

// 3) resources.tsx : plus de littéraux français codés en dur au checkout
const BANNED = [
  /'✓  Dans le panier'/,
  /·  Ajouter`/,
  /'Paiement'/,
  /\? 'ressources' : 'ressource'/,
  /Encore \$\{PANIER_MIN/,
  /'Inclus à vie dans votre compte'/,
  />Acheter \$\{panier\.size\}</,
]
for (const re of BANNED) {
  if (re.test(res)) fails.push(`resources.tsx contient encore un littéral codé en dur: ${re}`)
}

// 4) resources.tsx référence bien les clés i18n
const MUST_REF = [
  't.resInCart', 't.resAdd', 't.resCartItem', 't.resCartItems',
  't.resCartNeedMore', 't.resCartLifetime', 't.resBuy', 't.resPaymentTitle',
]
for (const ref of MUST_REF) {
  if (!res.includes(ref)) fails.push(`resources.tsx ne référence pas ${ref}`)
}

if (fails.length) {
  console.error('ÉCHEC PROOF resources paywall i18n :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log(`OK — ${NEW_KEYS.length} clés × ${LANGS.length} langues vérifiées, paywall ressources entièrement i18n.`)
