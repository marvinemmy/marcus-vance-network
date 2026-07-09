/**
 * Verrouille deux régressions de MARQUE constatées sur l'app Marcus.
 *
 * 1. Onboarding off-brand : les slides utilisaient des emoji couleur (couronne, livres,
 *    fusée) comme icônes. Un emoji ignore la teinte `color` → identité OR/NOIR cassée.
 *    Ils doivent venir du set vectoriel maison (`lib/Icon.tsx`).
 *
 * 2. Version affichée ≠ version réelle : l'écran de connexion lit `expo.version`
 *    (app.json) alors qu'Android expose `versionName` (build.gradle) — et le workflow
 *    écrivait une TROISIÈME valeur en dur. app.json est l'unique source de vérité.
 *
 * Lancement :  node scripts/test-version-sync.mjs
 * (pas de tsc : lecture de texte brut — le projet entier sature la RAM du laptop.)
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8')

let failures = 0
function check(name, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) return console.log(`  ok   ${name}`)
  failures++
  console.log(`  FAIL ${name}\n       attendu ${e}\n       obtenu  ${a}`)
}

// ---------------------------------------------------------------- 1. marque
const onboarding = read('app', '(auth)', 'onboarding.tsx')
const iconSrc = read('lib', 'Icon.tsx')

// `\p{Extended_Pictographic}` = les emoji. Les flèches « → » et le « ✓ » n'en sont pas :
// ce sont des glyphes typographiques monochromes, ils suivent la couleur du texte.
const emoji = [...onboarding.matchAll(/\p{Extended_Pictographic}/gu)].map(m => m[0])
check('onboarding : aucun emoji comme visuel', emoji, [])

// Les 6 slides déclarent leur icône dans SLIDE_VISUALS.
const used = [...onboarding.matchAll(/icon:\s*'([^']+)'/g)].map(m => m[1])
check('onboarding : 6 slides illustrés', used.length, 6)

// Un nom d'icône absent du set rendrait une case vide en prod (pas d'erreur au build).
const known = new Set([...iconSrc.matchAll(/^ {2}([a-zA-Z0-9_]+):/gm)].map(m => m[1]))
check('onboarding : icônes résolues dans lib/Icon.tsx', used.filter(n => !known.has(n)), [])

// L'écran doit consommer le set, pas des glyphes bruts.
check('onboarding : rend <Icon .../>', /<Icon\s+name=\{slide\.icon\}/.test(onboarding), true)

// ------------------------------------------------------------- 2. versions
const appJson = JSON.parse(read('app.json'))
const version = appJson.expo.version

const gradle = read('android', 'app', 'build.gradle')
const gradleVersion = gradle.match(/versionName\s+"([^"]+)"/)?.[1]
check('build.gradle versionName == app.json expo.version', gradleVersion, version)

// L'écran de connexion doit LIRE la version, jamais la recopier.
const login = read('app', '(auth)', 'login.tsx')
check('login : version lue depuis expoConfig',
  /const APP_VERSION\s*=\s*Constants\.expoConfig\?\.version/.test(login), true)

// On inspecte le CODE seul : les commentaires citent les versions fautives (« '1.0.0'
// affichait un numéro jamais publié »), ce ne sont pas des littéraux qui s'affichent.
const code = login.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('login : aucune version en dur', [...code.matchAll(/'\d+\.\d+\.\d+'/g)].map(m => m[0]), [])

// Le workflow doit dériver la version, pas la figer (c'est ce qui avait divergé).
const wf = read('.github', 'workflows', 'build-android.yml')
check('CI : versionName dérivé de app.json',
  /require\('\.\/app\.json'\)\.expo\.version/.test(wf), true)
check('CI : pas de versionName littéral',
  [...wf.matchAll(/versionName \\?"\d+\.\d+\.\d+/g)].map(m => m[0]), [])

console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert.')
process.exit(failures ? 1 : 0)
