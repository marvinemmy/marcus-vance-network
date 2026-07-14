/**
 * Ressources — l'écran doit rester ATTEIGNABLE, et sans filtre par type.
 *
 * `app/(tabs)/resources.tsx` est un onglet déclaré `href: null` dans `(tabs)/_layout.tsx` :
 * il n'apparaît PAS dans la barre du bas. Un tel écran n'existe donc que par les `push`
 * explicites qui le visent — supprimez-les tous et il devient une route morte, du code
 * livré dans l'APK que personne ne peut ouvrir. C'est un vrai risque ici : ce catalogue est
 * VENDU (1 $ pièce), et il n'avait qu'UNE seule porte (la grille « Accès rapide » de
 * l'accueil). On en a ouvert une seconde depuis l'écran Cours — là où se trouve déjà
 * quelqu'un qui parcourt le catalogue.
 *
 * Ce que ces contrôles verrouillent :
 *   1. l'onglet est bien hors de la barre du bas (la prémisse : sinon rien de tout ceci
 *      n'a de sens, et ce test doit être relu plutôt que de passer en silence) ;
 *   2. les DEUX portes d'entrée existent et pointent vraiment sur l'écran ;
 *   3. le sous-titre du lien est traduit dans TOUTES les langues (une clé absente d'une
 *      locale rend `undefined` : un <Text> vide sous le titre, invisible en revue) ;
 *   4. AUCUN filtre par famille (checklist / template / prompts…) — décision de Marvin
 *      (2026-07-13) : « on ne veut pas trier les ressources par type ». Le serveur sert
 *      toujours `types` et accepte `?type=` ; l'app ne doit pas s'en servir ;
 *   5. …sans avoir emporté au passage les filtres qu'on GARDE (catégorie, tag, recherche) :
 *      une suppression trop large est aussi une régression.
 *
 * Les tests lisent le TEXTE des fichiers (pas de tsc, pas de node_modules : le projet
 * entier sature la RAM de la machine de dev).
 *
 *   node scripts/test-resources-reachable.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failures = 0
const check = (name, cond, detail = '') => {
  if (cond) return console.log(`  ok   ${name}`)
  failures++
  console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`)
}

const layout = read('app/(tabs)/_layout.tsx')
const courses = read('app/(tabs)/courses.tsx')
const home = read('app/(tabs)/index.tsx')
const resources = read('app/(tabs)/resources.tsx')
const i18n = read('lib/i18n.ts')

console.log('\nRessources — atteignabilité et filtres\n')

// ── 1. La prémisse : l'onglet n'est PAS dans la barre du bas ─────────────────────
check('1. l\'onglet `resources` est masqué de la nav (`href: null`)',
  /<Tabs\.Screen name="resources" options=\{\{ href: null \}\} \/>/.test(layout),
  'si l\'onglet est revenu dans la barre, ce test est obsolète : relis-le au lieu de le contourner')

// ── 2. Les deux portes d'entrée ──────────────────────────────────────────────────
check('2. l\'accueil pousse vers l\'écran (grille « Accès rapide »)',
  /route: '\/\(tabs\)\/resources'/.test(home),
  'la tuile Ressources a disparu de l\'accueil : il ne reste plus qu\'une porte')
check('2. l\'écran Cours pousse vers l\'écran',
  /router\.push\('\/resources' as any\)/.test(courses),
  'le lien Ressources de l\'écran Cours a disparu')
check('2. le lien Cours est un vrai bouton (accessible, libellé)',
  /accessibilityRole="button"[\s\S]{0,80}accessibilityLabel=\{t\.navResources\}/.test(courses))
check('2. le lien Cours affiche titre ET sous-titre',
  /\{t\.navResources\}/.test(courses) && /\{t\.resourcesCtaSub\}/.test(courses))

// ── 3. Le sous-titre est traduit PARTOUT ─────────────────────────────────────────
// 13 locales dans `lib/i18n.ts` (+ 1 déclaration dans le type `T`). Une clé oubliée dans
// une seule d'entre elles ne casse rien : elle rend `undefined`, donc une ligne vide.
const locales = i18n.match(/^const [a-z]{2}: T = \{/gm) ?? []
// Une TRADUCTION porte une chaîne (`resourcesCtaSub: '…'`) ; la déclaration du type porte
// `: string`. Ne pas les distinguer compterait le type comme une 14ᵉ locale.
const traductions = i18n.match(/^ {2}resourcesCtaSub: ['"]/gm) ?? []
check('3. la clé `resourcesCtaSub` est déclarée dans le type `T`',
  /^ {2}resourcesCtaSub: string$/m.test(i18n))
check(`3. elle est traduite dans les ${locales.length} locales (trouvé : ${traductions.length})`,
  locales.length > 0 && traductions.length === locales.length,
  'une locale sans la clé affiche un sous-titre vide sous le lien')

// ── 4. Aucun filtre par famille — décision de Marvin ─────────────────────────────
// On regarde le CODE, pas les commentaires : le fichier documente justement l'interdit,
// et le mot « type » y apparaît donc légitimement en prose.
const codeSeul = resources
  .replace(/\/\*[\s\S]*?\*\//g, '')   // blocs /* … */
  .replace(/^\s*\/\/.*$/gm, '')       // lignes //
for (const interdit of ['activeType', 'setActiveType', 'setTypes', 'TypeMeta', 'KIND_LABEL']) {
  check(`4. \`${interdit}\` n'est pas réintroduit`, !new RegExp(`\\b${interdit}\\b`).test(codeSeul),
    'le tri des ressources par type a été refusé par Marvin')
}
check('4. l\'app n\'envoie jamais `?type=` au serveur',
  !/params\.set\(\s*'type'/.test(codeSeul),
  'le serveur accepte ce paramètre, mais l\'app ne doit pas s\'en servir')

// ── 5. …mais les filtres qu'on GARDE sont toujours là ────────────────────────────
// Retirer le filtre de type ne devait pas emporter les autres. Et `resource_type` reste
// utile : il choisit l'ICÔNE de la carte — c'est le TRI qui est refusé, pas la donnée.
check('5. le filtre par catégorie est conservé', /activeCat/.test(codeSeul))
check('5. le filtre par tag est conservé', /activeTag/.test(codeSeul))
check('5. la recherche est conservée', /params\.set\('q'/.test(codeSeul))
check('5. `resource_type` sert encore à choisir l\'icône de la carte',
  /KIND_ICON\s*:\s*Record<ResourceKind, IconName>/.test(resources) && /KIND_ICON\[/.test(codeSeul))

console.log(failures === 0 ? '\nTous les invariants tiennent.\n' : `\n${failures} invariant(s) cassé(s).\n`)
process.exit(failures === 0 ? 0 : 1)
