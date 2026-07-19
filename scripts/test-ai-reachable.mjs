/**
 * Marcus Intelligence (conseiller IA) — l'écran doit rester ATTEIGNABLE.
 *
 * `app/(tabs)/ai.tsx` est un écran de chat complet et fonctionnel (il appelle le vrai backend
 * POST /api/ai/chat + /api/ai/learning-path). Mais l'onglet est déclaré `href: null` dans
 * `(tabs)/_layout.tsx` : il n'apparaît PAS dans la barre du bas (règle mobile ≤5 onglets core).
 * Un tel écran n'existe alors QUE par les `push` explicites qui le visent. Or, pendant un temps,
 * AUCUN n'existait : ni tuile d'accueil, ni bouton, ni deep link → le différenciateur marché
 * n°1 de 2026 (assistants IA intégrés) était livré dans l'APK mais invisible pour 100 %
 * des utilisateurs. Code mort à l'insu de tous.
 *
 * On lui a ouvert une porte : la grille « Accès rapide » de l'accueil porte une tuile
 * « Marcus AI » (icône ✨ sparkle) qui pointe sur /(tabs)/ai. Ce test verrouille :
 *   1. la prémisse — l'onglet est bien hors de la barre du bas (sinon ce test est obsolète) ;
 *   2. la porte d'entrée existe et pointe vraiment sur l'écran ;
 *   3. le libellé ET le sous-titre de la tuile sont traduits dans TOUTES les langues (une clé
 *      absente d'une locale rend `undefined` → un <Text> vide, invisible en revue).
 *
 * Les tests lisent le TEXTE des fichiers (pas de tsc, pas de node_modules : le projet entier
 * sature la RAM de la machine de dev).
 *
 *   node scripts/test-ai-reachable.mjs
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
const home = read('app/(tabs)/index.tsx')
const ai = read('app/(tabs)/ai.tsx')
const i18n = read('lib/i18n.ts')

console.log('\nMarcus Intelligence — atteignabilité\n')

// ── 1. La prémisse : l'onglet n'est PAS dans la barre du bas ─────────────────────
check('1. l\'onglet `ai` est masqué de la nav (`href: null`)',
  /<Tabs\.Screen name="ai"\s+options=\{\{ href: null \}\} \/>/.test(layout),
  'si l\'onglet est revenu dans la barre, ce test est obsolète : relis-le au lieu de le contourner')

// ── 2. La porte d'entrée existe et vise vraiment l'écran ──────────────────────────
check('2. l\'accueil pousse vers l\'écran (grille « Accès rapide »)',
  /route: '\/\(tabs\)\/ai'/.test(home),
  'la tuile Marcus AI a disparu de l\'accueil : /(tabs)/ai redevient une route morte')
check('2. la tuile porte le libellé `navAI` et le sous-titre `homeAiSub`',
  /label: t\.navAI,\s*sub: t\.homeAiSub[\s\S]{0,80}route: '\/\(tabs\)\/ai'/.test(home),
  'la tuile doit afficher un titre ET un sous-titre traduits')
check('2. l\'écran cible existe et appelle bien le backend IA',
  /\/api\/ai\/chat/.test(ai),
  'app/(tabs)/ai.tsx doit rester l\'écran de chat fonctionnel')

// ── 3. Le libellé et le sous-titre sont traduits PARTOUT ─────────────────────────
// 13 locales dans `lib/i18n.ts` (+ 1 déclaration dans le type `T`). Une clé oubliée dans une
// seule locale ne casse rien : elle rend `undefined`, donc un texte vide dans la tuile.
const locales = i18n.match(/^const [a-z]{2}: T = \{/gm) ?? []
check('3. locales détectées dans i18n', locales.length > 0,
  'aucune locale reconnue : le motif `const xx: T = {` a changé, relis ce test')
for (const key of ['navAI', 'homeAiSub']) {
  const decl = new RegExp(`^ {2}${key}: string$`, 'm')
  const trads = i18n.match(new RegExp(`\\b${key}: ['"]`, 'g')) ?? []
  check(`3. la clé \`${key}\` est déclarée dans le type \`T\``, decl.test(i18n))
  check(`3. \`${key}\` est traduite dans les ${locales.length} locales (trouvé : ${trads.length})`,
    trads.length === locales.length,
    'une locale sans la clé affiche un texte vide dans la tuile')
}

console.log(failures === 0 ? '\nTous les invariants tiennent.\n' : `\n${failures} invariant(s) cassé(s).\n`)
process.exit(failures === 0 ? 0 : 1)
