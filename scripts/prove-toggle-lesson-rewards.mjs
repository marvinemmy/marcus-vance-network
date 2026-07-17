// Garde anti-régression : « cocher une leçon depuis la LISTE du cours doit donner les
// MÊMES récompenses que la terminer depuis l'écran leçon ».
//
// Historique (mesuré 2026-07-17) : `course/[slug].tsx > toggleLesson` marquait la leçon
// terminée (POST /api/progress) mais NE déclenchait NI XP NI streak NI badge NI défi du
// jour — seul `lesson/[id].tsx > markComplete/fireActivity` le faisait. Un cours entier
// (et son certificat) pouvait donc se boucler sans une seule récompense.
//
// Ce test lit le SOURCE réel des deux écrans, isole les corps de fonction par comptage
// d'accolades (pas un grep global qui matcherait ailleurs dans le fichier), et vérifie
// que la voie « liste » porte désormais exactement les mêmes déclencheurs de récompense
// que la voie « écran leçon » — plus le garde anti-farm et le routage des leçons à quiz.
//
// Sans dépendance (pas de @babel/parser sur ce repo) : node scripts/prove-toggle-lesson-rewards.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

/** Extrait le corps `{...}` d'une fonction repérée par sa signature, par appariement d'accolades. */
function fnBody(src, signature) {
  const at = src.indexOf(signature)
  if (at === -1) return null
  const open = src.indexOf('{', at)
  if (open === -1) return null
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return src.slice(open, i + 1) }
  }
  return null
}

const slugSrc = readFileSync(join(ROOT, 'app/course/[slug].tsx'), 'utf8')
const lessonSrc = readFileSync(join(ROOT, 'app/lesson/[id].tsx'), 'utf8')

// ── Référence : ce que fait la voie « écran leçon » (markComplete → fireActivity) ──────
const fireActivity = fnBody(lessonSrc, 'async function fireActivity(')
const markComplete = fnBody(lessonSrc, 'async function markComplete(')
check('réf : fireActivity() existe', !!fireActivity)
check('réf : markComplete() existe', !!markComplete)
const refFiresActivity = !!fireActivity && /['"]\/api\/activity\/lesson-complete['"]/.test(fireActivity)
const refRecordsDaily = !!markComplete && /recordLessonToday\s*\(/.test(markComplete)
check('réf : écran leçon POST /api/activity/lesson-complete (XP/streak/badge)', refFiresActivity)
check('réf : écran leçon appelle recordLessonToday (défi du jour)', refRecordsDaily)

// ── Voie « liste » : toggleLesson doit porter les MÊMES récompenses ────────────────────
const toggle = fnBody(slugSrc, 'async function toggleLesson(')
check('liste : toggleLesson() existe', !!toggle)

if (toggle) {
  // 1) XP + streak + badge : même endpoint serveur que l'écran leçon.
  check(
    'liste : toggleLesson POST /api/activity/lesson-complete (XP/streak/badge)',
    /['"]\/api\/activity\/lesson-complete['"]/.test(toggle),
  )
  // 2) Défi du jour : compteur quotidien local.
  check(
    'liste : toggleLesson appelle recordLessonToday (défi du jour)',
    /recordLessonToday\s*\(/.test(toggle),
  )
  // 3) Célébration de badge débloqué (parité avec fireActivity).
  check(
    'liste : toggleLesson célèbre un badge débloqué (new_badges → Alert)',
    /new_badges/.test(toggle) && /Alert\.alert\(/.test(toggle),
  )
  // 4) Anti-farm : la récompense ne se déclenche qu'une fois par leçon/session.
  check(
    'liste : garde anti-farm (rewardedRef) autour de la récompense',
    /rewardedRef\.current/.test(toggle),
  )
  // 5) La progression reste enregistrée (POST /api/progress).
  check('liste : enregistre toujours la progression (/api/progress)', /['"]\/api\/progress['"]/.test(toggle))
  // 6) Une leçon À QUIZ est routée vers l'écran leçon (pas de certificat sans quiz).
  const routesQuiz =
    /quiz_count/.test(toggle) && /router\.push\(/.test(toggle) && /['"]\/lesson\/\[id\]['"]/.test(toggle)
  check('liste : leçon à quiz routée vers l’écran leçon (pas de raccourci certificat)', routesQuiz)
  // 7) La récompense est dans la branche « on coche » (!done), pas au décochage.
  const doneIdx = toggle.indexOf('} else {')
  const rewardIdx = toggle.indexOf('/api/activity/lesson-complete')
  check(
    'liste : récompense dans la branche de complétion (avant le décochage)',
    rewardIdx !== -1 && (doneIdx === -1 || rewardIdx < doneIdx),
  )
}

// rewardedRef doit être un vrai ref déclaré (garde anti-farm persistante sur l'écran).
check('liste : rewardedRef déclaré (useRef Set)', /const\s+rewardedRef\s*=\s*useRef/.test(slugSrc))

console.log()
if (failures.length) {
  console.log(`❌ ${failures.length} échec(s) : ${failures.join(', ')}`)
  process.exit(1)
}
console.log('✅ toggleLesson (liste) porte les mêmes récompenses que markComplete (écran leçon).')
