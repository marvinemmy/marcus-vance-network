/**
 * Écran Cours — PARCOURS VISUEL (chemin à nœuds façon Duolingo) + cinématiques aux jalons.
 *
 * Le détail cours affichait le curriculum en ACCORDÉON de sections (LMS classique). On a posé
 * PAR-DESSUS le même curriculum une couche « parcours » : le composant `LearningPath` (chemin
 * black & gold, déjà utilisé sur l'accueil) devient la vue PAR DÉFAUT, la liste reste à un tap ;
 * et les JALONS (unité terminée / cours 100 %) déclenchent une cinématique plein écran via
 * `RewardOverlay`. Ces invariants empêchent la régression vers « accordéon seul, sans jalons ».
 *
 *   node scripts/test-course-path.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ✓ ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

const DETAIL = 'app/course/[slug].tsx'
const src = read(DETAIL)
const i18nSrc = read('lib/i18n.ts')
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const code = stripComments(src)
const LOCALES = 13

console.log('\n[1] Le détail monte la couche parcours + les cinématiques')
check('importe LearningPath', /import LearningPath from '\.\.\/\.\.\/components\/LearningPath'/.test(code))
check('importe RewardOverlay (+ types)', /import RewardOverlay,\s*\{[^}]*RewardType[^}]*RewardVariant[^}]*\}\s*from '\.\.\/\.\.\/components\/RewardOverlay'/.test(code))
check('rend <LearningPath …>', /<LearningPath\b/.test(code))
check('rend <RewardOverlay …>', /<RewardOverlay\b/.test(code))

console.log('\n[2] Le PARCOURS est la vue par défaut ; la LISTE reste accessible')
check("viewMode par défaut = 'path'", /useState<'path' \| 'list'>\('path'\)/.test(code))
check('bascule Parcours ↔ Liste (deux onglets)', (code.match(/setViewMode\('(path|list)'\)/g) ?? []).length >= 2)
check('la vue liste (accordéon) est conservée derrière viewMode', /viewMode === 'path' \?/.test(code) && /course\.course_sections\.map\(section =>/.test(code))
check('les onglets exposent leur état sélectionné (a11y)', (code.match(/accessibilityState=\{\{ selected: viewMode === '(path|list)' \}\}/g) ?? []).length === 2)

console.log('\n[3] Le parcours lit la VRAIE progression du curriculum, sans re-mapper')
check('sections = le curriculum réel', /sections=\{course\.course_sections\}/.test(code))
check('progress = la progression réelle', /<LearningPath[\s\S]{0,200}progress=\{progress\}/.test(code))
check('respecte le verrou (unlocked)', /<LearningPath[\s\S]{0,240}unlocked=\{unlocked\}/.test(code))
check('un nœud ouvre la leçon', /onNodePress=\{[\s\S]{0,500}\/lesson\/\[id\]/.test(code))

console.log('\n[4] Cinématiques aux jalons — unité (achievement) et cours (certificate)')
check("jalon unité → type 'achievement'", /type: 'achievement'/.test(code))
check("jalon cours → type 'certificate'", /type: 'certificate'/.test(code))
check('la fin de cours mène au certificat', /variant === 'course'[\s\S]{0,200}\/certificate\/\[slug\]/.test(code))

console.log('\n[5] Aucune célébration d’un jalon DÉJÀ atteint à l’ouverture (baseline amorcée)')
// primedRef : au 1er passage on enregistre l'état sans célébrer ; ensuite seulement on détecte
// les TRANSITIONS. Sans ce garde, ouvrir un cours à moitié fait rejouerait toutes les cinématiques.
check('primedRef amorce la baseline', /primedRef\s*=\s*useRef\(false\)/.test(code))
check('la détection sort tant que non amorcée', /if \(!primedRef\.current\)\s*\{[\s\S]{0,160}primedRef\.current = true[\s\S]{0,40}return/.test(code))
check('le jalon cours prime sur le jalon unité', /if \(justCourse\)[\s\S]{0,120}else if \(newUnits\.length\)/.test(code))

console.log('\n[6] Le chemin AVANCE au retour de l’écran leçon (progression rechargée en focus)')
check('recharge la progression sur focus', /useFocusEffect\(/.test(code) && /reloadProgress\(\)/.test(code))
check('saute le tout premier focus (déjà couvert par load)', /didFocusMount/.test(code))

console.log('\n[7] Les libellés du parcours existent dans les 13 langues')
for (const key of ['viewPath', 'viewList', 'unitCompleteTitle']) {
  const n = i18nSrc.split(`${key}: '`).length - 1
  check(`${key} déclaré ${LOCALES}×`, n === LOCALES, `trouvé ${n}×`)
}

console.log('\n[8] Le chemin RELIE ses nœuds (tracé façon Duolingo, pas des cercles flottants)')
// Sans tracé entre nœuds consécutifs, ce ne sont que des cercles épars : le connecteur est
// la signature visuelle du « chemin ». Géométrie déterministe (interpolation from→to), pas de
// mesure de layout, et rendu dans l'unité seulement (le bandeau sépare les unités).
const pathCode = stripComments(read('components/LearningPath.tsx'))
check('un composant Trail relie deux nœuds', /function Trail\(/.test(pathCode))
check('le tracé est rendu entre les nœuds', /<Trail\b[^>]*from=\{prevDx\}[^>]*to=\{dx\}/.test(pathCode))
check('tracé dans l’unité seulement (1er nœud sans connecteur amont)', /prevDx\s*=\s*li === 0 \? null/.test(pathCode))
check('le tracé est décoratif (non cliquable)', /pointerEvents="none"/.test(pathCode))

console.log(
  failures === 0
    ? `\n✓ parcours cours : chemin par défaut, nœuds reliés, liste préservée, jalons câblés.\n`
    : `\n✗ ${failures} invariant(s) rompu(s).\n`,
)
process.exit(failures === 0 ? 0 : 1)
