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

console.log('\n[6] Toute catégorie a la même puce dorée — y compris « Tous » et les inconnues')
// La prod publie 16 catégories (`/api/public/courses/categories`) ; une table à 5 clés laissait
// les 11 autres — ET la puce « all », état par défaut de l'écran — dans un style « muted »
// indistinguable de l'état inactif. Sélectionner « Funnels » ne se voyait pas.
const listCode = stripComments(listSrc)
check('plus de table CAT_CHIP par catégorie', !/CAT_CHIP/.test(listCode))
check('plus de style CHIP_MUTED (= actif invisible)', !/CHIP_MUTED/.test(listCode))
check('la puce active utilise CHIP_GOLD', (listCode.match(/CHIP_GOLD\./g) ?? []).length >= 6)
check('la pastille catégorie des cartes est dorée', /s\.catPill[\s\S]{0,120}CHIP_GOLD\.bg/.test(listCode))
check('la pastille catégorie peut rétrécir (pas de troncature du compteur de leçons)',
  /catPill:\s*\{\s*flexShrink:\s*1/.test(listCode))

console.log('\n[7] Un cours terminé ne dit plus « Continuer »')
check('`coursesCompleted` est effectivement lu par la liste', /t\.coursesCompleted/.test(listCode))
check('l\'état terminé exige des leçons ET 100 %', /lesson_count[\s\S]{0,40}progress\s*>=\s*100/.test(listCode))
// Le « ✓ » vivait DANS la chaîne traduite : un glyphe décoratif dans une donnée, rendu en mono
// (tofu probable). C'est l'icône qui le porte désormais — la chaîne reste du texte.
const completedStrings = [...i18nSrc.matchAll(/coursesCompleted: '([^']*)'/g)].map(m => m[1])
check(`coursesCompleted déclaré ${LOCALES}×`, completedStrings.length === LOCALES, `trouvé ${completedStrings.length}×`)
check('aucune chaîne coursesCompleted ne contient de glyphe ✓',
  completedStrings.every(s => !s.includes('✓')),
  completedStrings.filter(s => s.includes('✓')).join(' / '))

console.log('\n[8] « Filtré ? » a une seule définition, et les puces sont accessibles')
// Une définition, deux appels : le rendu (bandeau « Effacer ») et la requête (choix d'endpoint).
check('`anyFilterActive` est défini une fois', /const anyFilterActive = \(f: FilterState\)/.test(listCode))
check('`anyFilterActive` est appelé par le rendu ET par la requête',
  (listCode.match(/anyFilterActive\(\{/g) ?? []).length === 2)
check('aucune copie inline de la condition de filtrage',
  (listCode.match(/activeCat !== 'all' \|\| activeSubcat/g) ?? []).length === 0)
// Les puces catégorie/sous-catégorie étaient les seuls contrôles de l'écran sans rôle ni état
// (tags, tri, favori en avaient) : un lecteur d'écran ne pouvait pas dire ce qui était filtré.
check('puce catégorie : rôle + état sélectionné', /s\.catBtn[\s\S]{0,400}accessibilityState=\{\{ selected: isActive \}\}/.test(listCode))
check('puce sous-catégorie : rôle + état sélectionné', /s\.subcatBtn[\s\S]{0,400}accessibilityState=\{\{ selected: isActive \}\}/.test(listCode))

console.log(
  failures === 0
    ? `\n✓ écran Cours : tous les invariants tiennent.\n`
    : `\n✗ ${failures} invariant(s) rompu(s).\n`,
)
process.exit(failures === 0 ? 0 : 1)
