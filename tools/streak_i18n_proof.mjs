// Proof — [marcus][i18n] app/streak.tsx entièrement passé par i18n.
// Hors-ligne (pas de tsc/node_modules) : on lit les .ts/.tsx en TEXTE et on VÉRIFIE
//   1) que chaque nouvelle clé streak* existe, non vide, dans les 13 langues,
//   2) que streakWeekdays a exactement 7 valeurs par langue,
//   3) que streak.tsx ne contient plus les littéraux anglais codés en dur
//      et référence bien les clés i18n.
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const i18n = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')
const streak = readFileSync(join(ROOT, 'app/streak.tsx'), 'utf8')

const LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']
const NEW_KEYS = [
  'streakScreenTitle', 'streakDayLabel', 'streakTabPersonal', 'streakTabFriends',
  'streakFreezeTitle', 'streakCalendarTitle', 'streakWeekdays', 'streakFriendsTitle',
  'streakFriendsDesc', 'streakFindFriends', 'streakShareMsg', 'streakShareA11y',
]

const fails = []

// Découpe le fichier en blocs par langue : `const <lang>: T = {` … jusqu'au prochain `const <lang>: T`.
function blockFor(lang) {
  const start = i18n.indexOf(`const ${lang}: T = {`)
  if (start < 0) return null
  // fin = début du bloc langue suivant, ou l'export TRANSLATIONS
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
  if (!new RegExp(`^\\s*${k}:\\s*string`, 'm').test(iface)) fails.push(`interface T: clé manquante ${k}`)
}

// 2) chaque langue : chaque clé présente, valeur non vide ; streakWeekdays = 7 valeurs
for (const lang of LANGS) {
  const block = blockFor(lang)
  if (!block) { fails.push(`bloc langue introuvable: ${lang}`); continue }
  for (const k of NEW_KEYS) {
    const m = block.match(new RegExp(`^\\s*${k}:\\s*'((?:[^'\\\\]|\\\\.)*)'`, 'm'))
    if (!m) { fails.push(`${lang}: clé manquante ${k}`); continue }
    if (m[1].trim() === '') fails.push(`${lang}: valeur vide pour ${k}`)
    if (k === 'streakWeekdays') {
      const parts = m[1].split(',')
      if (parts.length !== 7) fails.push(`${lang}: streakWeekdays doit avoir 7 valeurs, a ${parts.length}`)
    }
    if (k === 'streakShareMsg' && !m[1].includes('{{n}}'))
      fails.push(`${lang}: streakShareMsg doit contenir {{n}}`)
  }
}

// 3) streak.tsx : plus de littéraux anglais codés en dur
const BANNED = [
  /\bconst WEEKDAYS\b/,
  />Streak</,
  />day streak!</,
  /'PERSONAL'/, /'FRIENDS'/,
  />Streak Freeze</,
  />Streak Calendar</,
  />Keep each other accountable</,
  />Find friends</,
  /accessibilityLabel="Close"/,
  /accessibilityLabel="Share streak"/,
  /\$\{streak\}-day streak on Marcus/,
]
for (const re of BANNED) {
  if (re.test(streak)) fails.push(`streak.tsx contient encore un littéral codé en dur: ${re}`)
}

// 4) streak.tsx référence bien les clés i18n
const MUST_REF = [
  't.streakScreenTitle', 't.streakDayLabel', 't.streakTabPersonal', 't.streakTabFriends',
  't.streakFreezeTitle', 't.streakCalendarTitle', 't.streakWeekdays', 't.streakFriendsTitle',
  't.streakFriendsDesc', 't.streakFindFriends', 't.streakShareMsg', 't.streakShareA11y',
]
for (const ref of MUST_REF) {
  if (!streak.includes(ref)) fails.push(`streak.tsx ne référence pas ${ref}`)
}

if (fails.length) {
  console.error('ÉCHEC PROOF streak i18n :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log(`OK — ${NEW_KEYS.length} clés × ${LANGS.length} langues vérifiées, streak.tsx entièrement i18n.`)
