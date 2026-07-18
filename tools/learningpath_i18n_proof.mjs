// Proof — [marcus][i18n] components/LearningPath.tsx (vitrine façon Duolingo, accueil) passé par i18n.
// Hors-ligne (pas de tsc/node_modules) : on lit les .ts/.tsx en TEXTE et on VÉRIFIE
//   1) que l'interface T déclare les 4 nouvelles clés lp*,
//   2) que chaque clé lp* existe, non vide, dans les 13 langues, avec le bon placeholder,
//   3) que LearningPath.tsx ne contient plus les littéraux anglais codés en dur
//      ('UNIT {n}', '{done}/{n} lessons', 'START', '+{xp} XP') dans le JSX,
//   4) que LearningPath.tsx référence bien les clés i18n via useLang().
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const i18n = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')
const lp = readFileSync(join(ROOT, 'components/LearningPath.tsx'), 'utf8')

const LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']
// clé -> placeholder(s) obligatoire(s) dans la valeur (null = aucun)
const NEW_KEYS = {
  lpUnit: ['{{n}}'],
  lpLessonsProgress: ['{{done}}', '{{total}}'],
  lpStart: [],
  lpXp: ['{{xp}}'],
}

const fails = []

// Découpe le fichier en blocs par langue : `const <lang>: T = {` … jusqu'au prochain bloc / TRANSLATIONS.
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
for (const k of Object.keys(NEW_KEYS)) {
  if (!new RegExp(`^\\s*${k}:\\s*string`, 'm').test(iface)) fails.push(`interface T: clé manquante ${k}`)
}

// 2) chaque langue : chaque clé présente, valeur non vide, placeholder présent
for (const lang of LANGS) {
  const block = blockFor(lang)
  if (!block) { fails.push(`bloc langue introuvable: ${lang}`); continue }
  for (const [k, holders] of Object.entries(NEW_KEYS)) {
    const m = block.match(new RegExp(`^\\s*${k}:\\s*'((?:[^'\\\\]|\\\\.)*)'`, 'm'))
    if (!m) { fails.push(`${lang}: clé manquante ${k}`); continue }
    if (m[1].trim() === '') fails.push(`${lang}: valeur vide pour ${k}`)
    for (const h of holders) {
      if (!m[1].includes(h)) fails.push(`${lang}: ${k} doit contenir le placeholder ${h} (valeur: "${m[1]}")`)
    }
  }
}

// 3) LearningPath.tsx : plus de littéraux anglais codés en dur dans le JSX
const BANNED = [
  />UNIT \{si \+ 1\}</,
  /\{done\}\/\{sec\.lessons\.length\} lessons</,
  />START</,
  />\+\{xpPerLesson\} XP</,
]
for (const re of BANNED) {
  if (re.test(lp)) fails.push(`LearningPath.tsx contient encore un littéral codé en dur: ${re}`)
}

// 4) LearningPath.tsx importe useLang et référence bien les clés i18n
if (!/import\s*\{\s*useLang\s*\}\s*from\s*'\.\.\/lib\/LanguageContext'/.test(lp))
  fails.push('LearningPath.tsx ne importe pas useLang depuis ../lib/LanguageContext')
if (!/const\s*\{\s*t\s*\}\s*=\s*useLang\(\)/.test(lp))
  fails.push('LearningPath.tsx ne récupère pas t via useLang()')
for (const k of Object.keys(NEW_KEYS)) {
  if (!lp.includes(`t.${k}`)) fails.push(`LearningPath.tsx ne référence pas t.${k}`)
}

if (fails.length) {
  console.error('ÉCHEC PROOF LearningPath i18n :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log(`OK — ${Object.keys(NEW_KEYS).length} clés × ${LANGS.length} langues vérifiées, LearningPath.tsx entièrement i18n.`)
