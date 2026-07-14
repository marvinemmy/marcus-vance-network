/**
 * test-undefined-names.mjs — aucun écran ne doit référencer un nom qui n'existe pas.
 *
 * POURQUOI. `app/(tabs)/coaching.tsx` a été LIVRÉ (v1.8.43, versionCode 12) avec un appel à
 * `PLAN_ACCESS`, une constante supprimée quand sa liste a été centralisée dans
 * `lib/coach-access.ts`. La migration n'avait été faite qu'à moitié : l'import était en place,
 * un usage était resté. À l'exécution, `ReferenceError: Property 'PLAN_ACCESS' doesn't exist`
 * — l'app tombait sur son écran d'erreur AU LANCEMENT. Constaté sur le téléphone via ADB.
 *
 * Rien ne pouvait l'attraper : les tests d'écran ne rendent pas Coaching, et un `tsc` sur le
 * projet entier fait OOM sur la machine de dev (3,7 Go de RAM). Le typage complet n'était donc
 * jamais joué, et cette classe de bug — un identifiant qui n'existe pas — passait en prod.
 *
 * COMMENT. `--noResolve` : on ne suit AUCUN import, donc on ne charge ni `node_modules` ni le
 * graphe de types (c'est ce qui tenait la RAM). Le fichier est quand même analysé, et un nom
 * jamais déclaré reste TS2304. Un nom IMPORTÉ, lui, est déclaré par sa ligne d'import : le
 * module non résolu ne produit qu'un TS2307, qu'on ignore. D'où : zéro faux positif sur les
 * imports, et l'erreur réelle attrapée. Toute l'app en ~7 s.
 *
 * Les globaux du runtime (RN/Node) sont déclarés par des typages qu'on n'a pas chargés : ils
 * sont listés ici, et cette liste est la SEULE échappatoire. Y ajouter un nom, c'est affirmer
 * que le runtime le fournit — pas qu'on n'a pas envie de le corriger.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Fournis par le runtime React Native / Hermes / Node, pas par notre code.
const GLOBAUX_RUNTIME = new Set([
  '__DEV__',      // Hermes : true en debug, false en release
  'global',       // objet global RN
  'process',      // shim Node exposé par Metro
  'require',      // Metro
  '__filename', '__dirname',
])

const fichiers = execFileSync('git', ['ls-files', 'app/*.tsx', 'app/**/*.tsx', 'app/**/*.ts', 'lib/*.ts', 'lib/*.tsx'], { encoding: 'utf8' })
  .split('\n').map(s => s.trim()).filter(Boolean)

if (fichiers.length === 0) {
  console.error("✗ aucun fichier à analyser — le glob est cassé, pas le code")
  process.exit(1)
}

// On invoque le tsc du dépôt par Node directement : pas de shell (donc pas d'échappement de
// 92 chemins à confier au cmd de Windows), et la même version de TypeScript qu'en CI.
const TSC = new URL('../node_modules/typescript/bin/tsc', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

let sortie = ''
try {
  sortie = execFileSync(process.execPath, [
    TSC, '--noEmit', '--ignoreConfig', '--noResolve',
    '--jsx', 'preserve', '--lib', 'es2020,dom',
    '--target', 'es2020', '--module', 'esnext', '--moduleResolution', 'bundler',
    ...fichiers,
  ], { encoding: 'utf8' })
} catch (e) {
  // tsc sort en code ≠ 0 dès qu'il a UNE erreur (dont les TS2307 attendus) : c'est le cas
  // NORMAL ici. On lit sa sortie, on ne se fie pas à son code de retour.
  sortie = (e.stdout || '') + (e.stderr || '')
  if (!sortie.trim()) {
    console.error('✗ tsc n\'a rien renvoyé :', e.message)
    process.exit(1)
  }
}

// TS2304 « Cannot find name » et TS2552 (le même, avec une suggestion) : le nom n'existe pas.
// TS2339 « Property X does not exist » : sous --noResolve, tout ce qui vient d'un import est
// `any` — TS2339 ne peut donc se déclencher QUE sur un objet typé ICI, dans le dépôt. C'est
// du signal, pas du bruit : les 3 premiers trouvés étaient trois vrais bugs, tous dans
// `podcast-series/[series].tsx`, où un `const palette` local masquait le `palette` du design
// system — `palette.brandSubtle` et `palette.onBrand` valaient `undefined`, et le bouton
// « débloquer en gemmes » se rendait SANS FOND, exactement quand l'utilisateur pouvait payer.
const CODES = /error (TS2304|TS2552|TS2339)/

const introuvables = sortie.split('\n')
  .filter(l => CODES.test(l))
  .map(l => {
    const m = l.match(/^(.+?)\((\d+),\d+\): error (TS\d+): (.*?)(?:\.|$)/)
    if (!m) return null
    const nom = (m[4].match(/Cannot find name '([^']+)'/) || m[4].match(/Property '([^']+)'/) || [, m[4]])[1]
    return { fichier: m[1], ligne: +m[2], code: m[3], nom, message: m[4] }
  })
  .filter(Boolean)
  .filter(x => !GLOBAUX_RUNTIME.has(x.nom))

if (introuvables.length > 0) {
  console.error(`✗ ${introuvables.length} référence(s) à quelque chose qui n'existe pas :`)
  for (const x of introuvables) {
    const effet = x.code === 'TS2339'
      ? `« ${x.nom} » n'existe pas sur cet objet → undefined à l'exécution`
      : `« ${x.nom} » n'est ni déclaré ni importé → l'app CRASHE`
    console.error(`  • ${x.fichier}:${x.ligne} — ${effet}`)
  }
  console.error("\n  Livré une fois : PLAN_ACCESS (v1.8.43) faisait tomber l'app AU LANCEMENT.")
  process.exit(1)
}

// Garde du garde : si le fichier qui portait le bug n'est plus analysé (renommé, sorti du
// glob), le test passerait au vert sans rien vérifier. On exige qu'il soit bien dans le lot.
const temoin = 'app/(tabs)/coaching.tsx'
if (!fichiers.includes(temoin)) {
  console.error(`✗ ${temoin} n'est plus analysé — le glob ne couvre plus les écrans, ce vert ne vaut rien`)
  process.exit(1)
}
// Et qu'il utilise bien la source unique, pas une liste de plans recopiée.
const src = readFileSync(temoin, 'utf8')
if (!/planUnlocksCoach/.test(src)) {
  console.error(`✗ ${temoin} n'appelle plus planUnlocksCoach() — une liste de plans a-t-elle été redupliquée ?`)
  process.exit(1)
}

console.log(`✓ ${fichiers.length} fichiers — aucun nom introuvable`)
