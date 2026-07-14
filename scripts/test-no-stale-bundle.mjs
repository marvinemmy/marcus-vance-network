/**
 * test-no-stale-bundle.mjs — l'APK doit contenir le JS DU COMMIT QU'IL BUILDE.
 *
 * CE QUI S'EST PASSÉ. `android/app/src/main/assets/index.android.bundle` (+ son `.hbc`) était
 * COMMITÉ, figé depuis la v1.8.0. Or la variante `debug` de gradle SAUTE la fabrication du
 * bundle (`debuggableVariants = ["debug"]` par défaut : elle suppose un Metro en face). Le
 * build CI empaquetait donc l'artefact du dépôt : l'APK « de test » embarquait le JavaScript
 * de JUIN contre du natif de juillet. Ni le panier à 1 $ (13 juil), ni les correctifs du jour
 * n'y étaient — et l'app tombait sur un TypeError à la racine, faute de correspondance avec le
 * natif. Un canal de test qui ne teste pas le code qu'on lui donne ne fait pas que rater des
 * bugs : il en invente, et il déclare « vérifié » ce qui ne l'a jamais été.
 *
 * DEUX VERROUS, parce qu'un seul ne ferme rien :
 *   1. Aucun bundle généré n'est suivi par git — sinon il peut être empaqueté en silence.
 *   2. Le workflow POSE `BUNDLE_JS_IN_DEBUG=1` — sinon gradle ne bundle pas, et l'APK part
 *      sans JS (échec bruyant) ou avec un JS qui traîne (échec silencieux, le pire).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const problemes = []

// 1. Aucun bundle JS généré ne doit être suivi par git.
const suivis = execFileSync('git', ['ls-files', 'android/app/src/main/assets/'], { encoding: 'utf8' })
  .split('\n').map(s => s.trim()).filter(Boolean)
  .filter(f => /index\.android\.bundle(\.hbc)?$|\.bundle$|\.map$/.test(f))

for (const f of suivis) {
  problemes.push(`${f} est SUIVI par git — la variante debug l'empaquettera tel quel, et l'APK partira avec un JS périmé`)
}

// 2. Le workflow doit fabriquer le bundle LUI-MÊME. On ne s'en remet pas à gradle : pour la
//    variante debug il n'enregistre même pas de tâche de bundling (vérifié sur un vrai run —
//    aucune `createBundleDebugJsAndAssets` dans le log), et l'APK sortait sans aucun JS.
const wf = readFileSync('.github/workflows/build-apk.yml', 'utf8')
if (!/expo export:embed/.test(wf) || !/--bundle-output\s+android\/app\/src\/main\/assets\/index\.android\.bundle/.test(wf)) {
  problemes.push("build-apk.yml ne bundle pas le JS explicitement (expo export:embed → assets/index.android.bundle) — l'APK partira sans JS, ou avec celui qui traîne")
}

// 3. Et il doit VÉRIFIER son propre APK. Une étape de bundling qui casse doit faire échouer le
//    build, pas livrer un APK muet que l'on découvre en l'installant.
if (!/Verifier que l'APK contient le JS/.test(wf) || !/zipfile/.test(wf)) {
  problemes.push("build-apk.yml ne vérifie pas que l'APK produit contient bien son bundle JS — un bundling cassé repartirait en silence")
}

if (problemes.length > 0) {
  console.error(`✗ le JS embarqué dans l'APK n'est plus garanti frais — ${problemes.length} problème(s) :`)
  for (const p of problemes) console.error(`  • ${p}`)
  process.exit(1)
}

console.log('✓ aucun bundle figé au dépôt, et la CI bundle bien la variante debug')
