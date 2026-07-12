/**
 * Écran de chargement de la LEÇON — garde-fous.
 *
 * Ce qu'affichait l'écran leçon au 2026-07-11 pendant qu'il chargeait son contenu :
 * un `ActivityIndicator` NU, sans le moindre texte (`app/lesson/[id].tsx` :
 * `<ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />`). Or c'est
 * LITTÉRALEMENT « l'affichage de la leçon » — pour un nouvel utilisateur qui ouvre sa
 * première leçon, un indicateur muet lit « l'app a gelé ». On a introduit un composant
 * `components/LoadingScreen.tsx` (indicateur + LIBELLÉ) et on le câble ici, avec un
 * message traduit dans les 13 langues (`t.lessonPreparing`).
 *
 * Les tests lisent le TEXTE des fichiers (pas de tsc, pas de node_modules : le projet
 * entier sature la RAM de la machine de dev — même contrainte que les autres suites).
 *
 *   node scripts/test-loading-screen.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ok   ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`)
}

const comp = read('components/LoadingScreen.tsx')
const i18n = read('lib/i18n.ts')
const lesson = read('app/lesson/[id].tsx')

console.log('\nÉcran de chargement de la leçon — invariants\n')

// ── 1. Le composant montre un indicateur ET un libellé ──────────────────────────
check('1. `LoadingScreen` est exporté par défaut', /export default function LoadingScreen/.test(comp))
check('1. il rend un `ActivityIndicator`', /<ActivityIndicator\b/.test(comp))
check('1. il rend le `message` dans un `<Text>`', /<Text[^>]*>\{message\}<\/Text>/.test(comp))
// Le libellé arrive par la prop `message` (source i18n de l'appelant), pas d'un texte
// figé : le composant ne doit donc importer NI le contexte de langue NI les chaînes.
check(
  '1. le libellé vient de la prop `message` (composant pur, sans i18n)',
  /message: string/.test(comp) && !/useLang|LanguageContext|lib\/i18n/.test(comp),
)

// ── 2. Accessibilité : l'attente est annoncée, pas un blanc silencieux ──────────
check('2. le conteneur expose sa progression', /accessibilityRole="progressbar"/.test(comp))
check('2. le libellé sert d\'`accessibilityLabel`', /accessibilityLabel=\{message\}/.test(comp))
check('2. l\'état « busy » est déclaré', /accessibilityState=\{\{\s*busy: true\s*\}\}/.test(comp))

// ── 3. La clé i18n existe dans le type ET les 13 langues, aucune vide ────────────
check('3. `lessonPreparing` est déclaré dans l\'interface T', /^\s*lessonPreparing: string$/m.test(i18n))
// Les clés sont AJOUTÉES en fin de la longue ligne `lessonNotFound: … lessonContentSoonSub: …`,
// donc pas en début de ligne : on n'ancre pas sur `^`. Le type `lessonPreparing: string`
// (sans guillemet) n'est pas capté par le motif à guillemet.
const values = [...i18n.matchAll(/lessonPreparing: (['"])([\s\S]*?)\1,/g)]
check('3. `lessonPreparing` est traduit dans les 13 langues', values.length === 13, `${values.length} traduction(s) trouvées`)
const empties = values.filter(([, , v]) => v.trim().length === 0)
check('3. aucune traduction vide', empties.length === 0, `${empties.length} vide(s)`)

// ── 4. L'écran leçon utilise le composant, plus le spinner nu ───────────────────
check('4. l\'écran leçon importe `LoadingScreen`', /import LoadingScreen from '\.\.\/\.\.\/components\/LoadingScreen'/.test(lesson))
// La branche `if (loading)` doit rendre le composant avec le message traduit.
const loadingBranch = lesson.match(/if \(loading\) \{[\s\S]*?\n  \}/)
check('4. la branche `if (loading)` existe', !!loadingBranch)
if (loadingBranch) {
  const branch = loadingBranch[0]
  check('4. elle rend `<LoadingScreen message={t.lessonPreparing}`', /<LoadingScreen message=\{t\.lessonPreparing\}/.test(branch))
  check(
    '4. plus de spinner NU dans la branche de chargement',
    !/<ActivityIndicator\b/.test(branch),
    'un `<ActivityIndicator>` sans libellé subsiste dans `if (loading)`',
  )
}

console.log(failures === 0 ? '\nTous les invariants tiennent.\n' : `\n${failures} invariant(s) cassé(s).\n`)
process.exit(failures === 0 ? 0 : 1)
