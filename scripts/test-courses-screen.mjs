/**
 * Écran Cours — garde-fous.
 *
 * Ce fichier était RÉFÉRENCÉ par un commentaire de `(tabs)/courses.tsx` (« le test lit cette
 * liste ») sans jamais avoir existé : la promesse ne tenait rien. Il tient maintenant les
 * invariants qui ont réellement cassé.
 *
 * Le bug d'origine : `normalizeLevel` et la table des styles étaient DUPLIQUÉS dans la liste
 * et dans le détail. Les copies ont divergé — « Avancé » (9 cours en prod) n'existait que
 * dans le détail, où il retombait sur la branche par défaut : libellé français brut dans les
 * 13 langues, peint en VERT, la couleur de « Débutant ». Sur la liste, il ne s'affichait pas
 * du tout. Les tests 1→4 empêchent la re-divergence.
 *
 *   node scripts/test-courses-screen.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { levelStyle, normalizeLevel, LEVEL_STYLES } from '../lib/courseLevel.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ✓ ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

const LIST = 'app/(tabs)/courses.tsx'
const DETAIL = 'app/course/[slug].tsx'
const listSrc = read(LIST)
const detailSrc = read(DETAIL)
const i18nSrc = read('lib/i18n.ts')

console.log('\n[1] Les 4 niveaux réels de `courses.level` reçoivent tous un badge')
// Relevé sur l'API de prod (380 cours) : Intermédiaire×280, Débutant×69, Expert×22, Avancé×9.
// La colonne est corrompue en DEUX saveurs : Latin-1 brut (octet 0xE9 → U+FFFD après décodage
// JSON) et double-encodage UTF-8 (`Ã©`). Le badge doit survivre aux deux, plus aux alias EN.
const VARIANTS = {
  'Débutant':      ['Débutant', 'D�butant', 'DÃ©butant', 'Beginner', 'beginner'],
  'Intermédiaire': ['Intermédiaire', 'Interm�diaire', 'IntermÃ©diaire', 'Intermediate'],
  'Avancé':        ['Avancé', 'Avanc�', 'AvancÃ©', 'Advanced', 'advanced'],
  'Expert':        ['Expert', 'expert'],
}
for (const [canonical, variants] of Object.entries(VARIANTS)) {
  for (const v of variants) {
    const norm = normalizeLevel(v)
    const style = levelStyle(v)
    check(
      `${JSON.stringify(v)} → « ${canonical} » + badge`,
      norm === canonical && style === LEVEL_STYLES[canonical],
      `normalizeLevel=${JSON.stringify(norm)} style=${style ? style.label_key : 'null'}`,
    )
  }
}

console.log('\n[2] Aucun badge inventé quand le niveau est absent ou inconnu')
for (const empty of [null, undefined, '']) {
  check(`levelStyle(${JSON.stringify(empty)}) === null`, levelStyle(empty) === null)
}
check("levelStyle('Zorglub') === null (inconnu ⇒ pas de badge)", levelStyle('Zorglub') === null)

console.log('\n[3] Les 4 libellés existent dans les 13 langues')
// La parité globale est couverte par test-i18n-parity.js ; ici on verrouille SPÉCIFIQUEMENT
// les clés que la table des niveaux exige — c'est `coursesAdvanced` qui manquait.
const LOCALES = 13
for (const { label_key } of Object.values(LEVEL_STYLES)) {
  const n = i18nSrc.split(`${label_key}: '`).length - 1
  check(`${label_key} déclaré ${LOCALES}×`, n === LOCALES, `trouvé ${n}×`)
}

console.log('\n[4] Liste et détail partagent la table (pas de copie locale qui re-diverge)')
for (const [file, src] of [[LIST, listSrc], [DETAIL, detailSrc]]) {
  check(`${file} importe lib/courseLevel`, /from '\.\.\/\.\.\/lib\/courseLevel'/.test(src))
  check(`${file} ne redéfinit pas normalizeLevel`, !/function\s+normalizeLevel/.test(src))
  check(`${file} ne redéfinit pas LEVEL_STYLES`, !/const\s+LEVEL_STYLES/.test(src))
}
// Le détail peignait « Avancé » en vert via un ternaire à 3 branches. Plus aucune couleur de
// niveau ne doit être écrite en dur hors de la table partagée. On scanne le CODE, pas les
// commentaires — ceux-ci citent légitimement les couleurs qu'ils expliquent avoir retirées.
const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const detailCode = stripComments(detailSrc)
for (const hardcoded of ['#4ADE80', '#F59E0B', '#EF4444', '#F87171']) {
  check(`${DETAIL} : plus de couleur de niveau en dur (${hardcoded})`, !detailCode.includes(hardcoded))
}

console.log('\n[5] Le menu de tri et le type SortOption ne peuvent pas diverger')
const union = listSrc.match(/type SortOption = ([^\n]+)/)?.[1] ?? ''
const declared = [...union.matchAll(/'([a-z]+)'/g)].map(m => m[1])
const options = [...(listSrc.match(/const SORT_OPTIONS[^\n]+/)?.[0] ?? '').matchAll(/'([a-z]+)'/g)].map(m => m[1])
check('SORT_OPTIONS couvre exactement le type SortOption',
  declared.length > 0 && declared.join(',') === options.join(','),
  `type=[${declared}] SORT_OPTIONS=[${options}]`)
for (const opt of options) {
  check(`le tri « ${opt} » a un libellé traduit`, new RegExp(`coursesSort${opt[0].toUpperCase()}`, 'i').test(listSrc))
}

console.log(
  failures === 0
    ? `\n✓ écran Cours : tous les invariants tiennent.\n`
    : `\n✗ ${failures} invariant(s) rompu(s).\n`,
)
process.exit(failures === 0 ? 0 : 1)
