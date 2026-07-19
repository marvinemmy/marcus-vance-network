/**
 * test-course-total-canonical.mjs — La pastille « Tous les cours » ment-elle sur le total ?
 *
 * Le bug : l'écran Cours affichait, sur la puce « Tous les cours », la SOMME des compteurs
 * de catégories (`categoryTree.reduce(... n.count ...)`). Or l'API /api/courses/categories
 * ne compte, par catégorie, que les cours QUI ONT une catégorie : les cours à `category`
 * NULL n'apparaissent dans aucun nœud et sont donc perdus de la somme. Résultat : un total
 * plus PETIT que celui du Home et que la liste réellement paginée — une incohérence que
 * l'utilisateur voit (cf. mémoire feedback_marcus_ux_first : incohérence = défaut bloquant).
 *
 * Le fix : le serveur renvoie désormais un total CANONIQUE (`res.total`), le même que le Home
 * et la liste ; l'écran l'affiche en priorité et ne retombe sur la somme que pour l'ancien
 * format d'API sans `total`.
 *
 * Ce test lit la source de l'écran et verrouille les trois maillons du fix. Sur le code
 * d'AVANT (pas de `catalogTotal`, `totalCourseCount` = pure somme), les checks 1 et 3 tombent.
 *
 *   node scripts/test-course-total-canonical.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(join(root, 'app/(tabs)/courses.tsx'), 'utf8')

let failures = 0
const check = (name, cond, detail = '') => {
  if (cond) { console.log(`  ✓ ${name}`); return }
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

// Normalise les espaces pour des regex robustes au reformatage.
const flat = src.replace(/\s+/g, ' ')

console.log('\n[1] Le total canonique du serveur (`res.total`) est capté')
check('un état `catalogTotal` existe', /const \[catalogTotal, setCatalogTotal\] = useState/.test(src))
check('il est alimenté depuis `res.total` (nombre)',
  /typeof res\.total === 'number'.*setCatalogTotal\(res\.total\)/.test(flat),
  "attendu: if (typeof res.total === 'number') setCatalogTotal(res.total)")

console.log('\n[2] `totalCourseCount` privilégie le total serveur')
const memo = (flat.match(/totalCourseCount = useMemo\(\s*\(\) => \(([^;]*?)\),\s*\[/) || [])[1] || ''
check('le mémo lit `catalogTotal`', /catalogTotal/.test(memo), `mémo: ${memo.slice(0, 200)}`)
check('le total canonique passe AVANT la somme des catégories',
  memo.indexOf('catalogTotal') !== -1 &&
  (memo.indexOf('catalogTotal') < memo.indexOf('reduce') || memo.indexOf('reduce') === -1),
  `mémo: ${memo.slice(0, 200)}`)
check('`catalogTotal` est dans les dépendances du mémo',
  /totalCourseCount = useMemo\([^]*?\[catalogTotal, categoryTree\]/.test(src))

console.log('\n[3] Repli conservé pour l’ancien format d’API (sans `total`)')
check('la somme des catégories reste le repli',
  /categoryTree\.reduce\(\(sum, n\) => sum \+ \(n\.count \?\? 0\), 0\)/.test(src),
  'le fallback legacy (somme des counts) doit subsister')

if (failures === 0) {
  console.log('\n✓ total « Tous les cours » : canonique serveur, repli legacy intact.')
} else {
  console.error(`\n✗ ${failures} invariant(s) rompu(s).`)
  process.exitCode = 1
}
