/**
 * Garde-fou : le GENERATEUR d'assets (`scripts/make-nav-backgrounds.py`) doit rester idempotent.
 *
 *   node scripts/test-nav-backgrounds-generator.mjs
 *
 * Pourquoi cet adaptateur existe
 * ------------------------------
 * `tests/test_nav_backgrounds.py` verrouille le correctif de `reparer()` (le detour
 * convert("L") + colorize qui assombrissait de 0.6 a chaque passe, que le gain rattrapait
 * aussitot — d'ou le « x1.50 » sur une image deja correcte). Il a ete ajoute le 19/07 et
 * NE TOURNAIT NULLE PART : `test-all.mjs` ne ramasse que `scripts/test-*.{mjs,js}`, et le
 * seul rappel de son existence etait une ligne de docstring (« Lance : python -m pytest »).
 *
 * Un test que le lanceur ignore est exactement le defaut qu'il pretend interdire : « le
 * fichier est la » n'est pas « on le voit », et « le test existe » n'est pas « le test
 * tourne ». C'est la meme lecon que les huit tuiles noires, un cran plus haut.
 *
 * Fail-closed, comme `test-nav-backgrounds-contrast.mjs` : sans Python ni pytest on ne peut
 * rien affirmer, donc on ne conclut pas au vert. Echappatoire explicite : NAV_BG_SKIP=1.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SUITE = join('tests', 'test_nav_backgrounds.py')

if (process.env.NAV_BG_SKIP === '1') {
  console.log('⚠ generateur de fonds NON vérifié (NAV_BG_SKIP=1) — ce test ne prouve rien ici.')
  process.exit(0)
}

const CANDIDATS = ['python3', 'python', 'py']
let sortie = null
let interprete = null

for (const bin of CANDIDATS) {
  const r = spawnSync(bin, ['-m', 'pytest', SUITE, '-q'], { cwd: ROOT, encoding: 'utf8' })
  if (r.error) continue // binaire introuvable → interprète suivant
  const texte = `${r.stdout ?? ''}${r.stderr ?? ''}`
  // pytest absent : l'interprète répond mais n'a pas exécuté la suite — ce n'est pas un verdict.
  if (/No module named pytest/i.test(texte)) {
    console.error('✗ pytest manquant pour %s — `pip install pytest`.', bin)
    process.exit(1)
  }
  if (/ModuleNotFoundError.*PIL/s.test(texte)) {
    console.error('✗ Pillow manquant pour %s — `pip install Pillow`.', bin)
    process.exit(1)
  }
  // exit 5 = « aucun test collecté ». Un fichier de test SANS test sort 0 nulle part ailleurs :
  // le laisser passer rendrait ce garde-fou increvable, donc inutile.
  if (r.status === 5) {
    console.error('✗ aucun test collecté dans %s — une suite vide ne prouve rien.', SUITE)
    process.exit(1)
  }
  sortie = r
  interprete = bin
  break
}

if (!sortie) {
  console.error('✗ aucun interprète Python (%s) : le générateur d\'assets n\'est pas vérifié.', CANDIDATS.join(', '))
  console.error('  Un test muet a déjà laissé passer huit tuiles noires — on refuse de conclure sans mesure.')
  process.exit(1)
}

if (sortie.status !== 0) {
  process.stdout.write(sortie.stdout ?? '')
  process.stderr.write(sortie.stderr ?? '')
  console.error('\n✗ %s rouge — `reparer()` a reperdu son point fixe.', SUITE)
  process.exit(1)
}

const resume = `${sortie.stdout ?? ''}`.trim().split('\n').filter(Boolean).pop() ?? ''
console.log('✓ générateur de fonds vérifié via %s (%s) — %s', interprete, SUITE, resume)
