/**
 * Garde-fou : les fonds des tuiles « Accès rapide » doivent SE VOIR.
 *
 *   node scripts/test-nav-backgrounds-contrast.mjs
 *
 * Pourquoi il fallait un second test alors que `test-quick-tiles-layout.mjs` existait :
 * celui-ci vérifie que chaque tuile DÉCLARE un fond, que le fichier EXISTE sur le disque et
 * que `opacity >= 0.5`. Les huit tuiles étaient vertes pendant que l'écran affichait huit
 * rectangles noirs — parce qu'aucun de ces contrôles ne regarde le PIXEL FINAL. Mesuré le
 * 19/07 : motif entre 12.5 et 16.7/255 après composition, sur un fond de carte à 6/255.
 * « Le fichier est là » n'est pas « on le voit », et c'est précisément l'écart qu'un audit
 * visuel a rapporté (cartes Coach business / Salons & entraide illisibles).
 *
 * La mesure elle-même est en Python (`scripts/nav_bg_metrics.py`) : décoder un JPEG demande
 * Pillow, que la chaîne d'assets utilise déjà (`make-nav-backgrounds.py`). Ce fichier n'est
 * qu'un adaptateur pour que `test-all.mjs` — qui ne lance que des .mjs — l'exécute aussi.
 *
 * Fail-closed : sans Python, on ne peut RIEN affirmer sur ces images. Un test qui se tait
 * quand il ne sait pas est exactement ce qui a laissé passer le défaut. Échappatoire
 * explicite et bruyante si besoin : NAV_BG_SKIP=1.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MESURE = join(ROOT, 'scripts', 'nav_bg_metrics.py')

if (process.env.NAV_BG_SKIP === '1') {
  console.log('⚠ contraste des fonds NON vérifié (NAV_BG_SKIP=1) — ce test ne prouve rien ici.')
  process.exit(0)
}

// Windows expose `py`, Linux/macOS `python3` ; l'ordre couvre les trois sans supposer.
const CANDIDATS = ['python3', 'python', 'py']
let sortie = null
let interprete = null

for (const bin of CANDIDATS) {
  const r = spawnSync(bin, [MESURE], { cwd: ROOT, encoding: 'utf8' })
  // error = binaire introuvable ; on passe au suivant. Sinon le test a bel et bien tourné.
  if (r.error) continue
  // Pillow absent : l'interprète répond mais ne peut pas décoder — ce n'est pas un verdict.
  if (r.status !== 0 && /ModuleNotFoundError.*PIL/s.test(`${r.stderr}`)) {
    console.error('✗ Pillow manquant pour %s — `pip install Pillow` (la chaîne d\'assets en dépend déjà).', bin)
    process.exit(1)
  }
  sortie = r
  interprete = bin
  break
}

if (!sortie) {
  console.error('✗ aucun interprète Python (%s) : impossible de mesurer les fonds de tuiles.', CANDIDATS.join(', '))
  console.error('  Un test muet a déjà laissé passer huit tuiles noires — on refuse de conclure sans mesure.')
  process.exit(1)
}

process.stdout.write(sortie.stdout ?? '')
if (sortie.status !== 0) {
  process.stderr.write(sortie.stderr ?? '')
  console.error('\n✗ fonds de tuiles illisibles — régénérer l\'exposition :')
  console.error('    python scripts/make-nav-backgrounds.py --repair')
  process.exit(1)
}
console.log('✓ contraste des fonds vérifié via %s sur le pixel composité (image → opacity → scrim → carte)', interprete)
