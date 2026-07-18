// Proof — [marcus] La page /streak est accessible dès streak=0.
// Bug d'origine : le badge streak (seul accès à /streak) était gaté par `streak > 0`,
// donc le nouvel inscrit (streak=0) ne voyait JAMAIS le mécanisme d'habitude.
// Hors-ligne (pas de tsc/node_modules) : on lit app/(tabs)/index.tsx en TEXTE et on VÉRIFIE
//   1) qu'il existe bien un TouchableOpacity qui pousse vers '/streak',
//   2) que ce badge N'EST PLUS gaté par une condition sur `streak` (streak>0, streak?, streak &&),
//   3) que la route cible app/streak.tsx existe (sinon l'accès mène nulle part).
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const idxPath = join(ROOT, 'app/(tabs)/index.tsx')
const src = readFileSync(idxPath, 'utf8')

const fails = []

// On retire les commentaires (// … et /* … */) pour ne raisonner que sur le CODE :
// le fix documente « streak>0 » dans un commentaire, ce n'est pas une régression.
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1')

// 1) le badge streak (accès à /streak) existe
if (!/router\.push\(\s*['"]\/streak['"]/.test(code)) {
  fails.push("aucun router.push('/streak') dans index.tsx : le badge d'accès a disparu")
}

// 2) plus aucune condition de rendu sur `streak` (gating) dans le code
//    Motifs interdits : {streak > 0 && …}, {streak && …}, {streak ? …}, streak >= 1 && …
const GATES = [
  /streak\s*>=?\s*0\s*&&/,   // streak > 0 &&  /  streak >= 0 &&
  /streak\s*>=?\s*1\s*&&/,   // streak >= 1 &&
  /\{\s*streak\s*&&/,        // { streak &&
  /\{\s*streak\s*\?/,        // { streak ?
  /streak\s*>\s*0\s*\?/,     // streak > 0 ?
]
for (const re of GATES) {
  if (re.test(code)) fails.push(`badge streak encore gaté par une condition : ${re}`)
}

// 3) la route cible existe
if (!existsSync(join(ROOT, 'app/streak.tsx'))) {
  fails.push('app/streak.tsx introuvable : /streak ne mène nulle part')
}

if (fails.length) {
  console.error('ÉCHEC PROOF accès /streak :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log('OK — badge /streak rendu sans condition sur streak (accessible dès streak=0), route app/streak.tsx présente.')
