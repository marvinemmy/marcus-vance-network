/**
 * Icon — tout nom d'icône employé dans l'app doit exister.
 *
 * Pourquoi ce test. `Icon` résout son `name` contre `ICONS` puis `ALIAS`, et quand il
 * ne trouve rien il fait `return null` : l'icône DISPARAÎT, sans exception, sans log,
 * sans trou dans la mise en page. Un nom mal orthographié ne se voit donc jamais en
 * revue de code — seulement sur l'écran d'un utilisateur, comme un vide.
 *
 * C'est arrivé : `app/(tabs)/courses.tsx` a été committé (301161a) avec `<Icon name="sort">`
 * et `<EmptyState iconName=…>` alors que ni l'icône `sort` ni la prop `iconName`
 * n'existaient. Le sélecteur de tri du catalogue de cours n'affichait rien.
 *
 * Le test lit le TEXTE des fichiers : pas de `tsc` (le projet entier sature la RAM de
 * la machine de dev), pas de `node_modules`.
 *
 *   node scripts/test-icon-names.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(p, 'utf8')

let failures = 0
const ok = (name) => console.log(`  ok   ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
}

// ── 1. Le vocabulaire d'icônes disponible ────────────────────────────────────
const iconSrc = read(join(root, 'lib/Icon.tsx'))

/** Clés de premier niveau d'un littéral objet `const NAME = {` … `}` (indentation 2). */
function topLevelKeys(src, declRe) {
  const start = src.search(declRe)
  if (start < 0) return null
  const body = src.slice(start)
  // fin = première ligne qui referme l'objet en colonne 0
  const end = body.search(/^\}/m)
  const block = end < 0 ? body : body.slice(0, end)
  return new Set([...block.matchAll(/^ {2}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]))
}

const icons = topLevelKeys(iconSrc, /^const ICONS = \{/m)
const aliases = topLevelKeys(iconSrc, /^const ALIAS: Record<string, keyof typeof ICONS> = \{/m)

check('lib/Icon.tsx : le bloc ICONS est lisible', icons && icons.size > 20, `${icons?.size ?? 0} icônes`)
check('lib/Icon.tsx : le bloc ALIAS est lisible', aliases && aliases.size > 0, `${aliases?.size ?? 0} alias`)
if (!icons || !aliases) { console.log('\nIcon.tsx illisible — abandon.'); process.exit(1) }

const known = new Set([...icons, ...aliases])

// Un alias qui pointe vers une icône absente résout à `null` comme un nom inconnu.
const aliasTargets = [...iconSrc.matchAll(/^ {2}([a-zA-Z0-9_]+): '([a-zA-Z0-9_]+)',$/gm)]
  .filter(([, key]) => aliases.has(key))
const brokenAliases = aliasTargets.filter(([, , target]) => !icons.has(target))
check(
  'ALIAS : chaque alias pointe vers une icône réelle',
  brokenAliases.length === 0,
  brokenAliases.map(([, k, v]) => `${k}→${v}`).join(', '),
)

// ── 2. Les noms réellement employés dans l'app ───────────────────────────────
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e.startsWith('.')) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx|ts)$/.test(p)) out.push(p)
  }
  return out
}

const files = [...walk(join(root, 'app')), ...walk(join(root, 'components')), ...walk(join(root, 'lib'))]

/**
 * On ne retient que les noms LITTÉRAUX. `<Icon name={slide.icon}>` est hors de portée
 * d'une analyse textuelle : c'est le rôle de `IconName` (typage) de le couvrir.
 *
 *   <Icon name="sort" …>            → sort
 *   <EmptyState iconName="warning"> → warning
 *   iconName={cond ? 'search' : 'courses'} → search, courses
 */
const usages = [] // { file, line, name, form }
for (const file of files) {
  const src = read(file)
  const lineOf = (idx) => src.slice(0, idx).split('\n').length

  // `<Icon` … `name="x"` — bornée à la balise ouvrante (pas de `>` avant).
  for (const m of src.matchAll(/<Icon\b[^>]*?\bname=["']([a-zA-Z0-9_]+)["']/g)) {
    usages.push({ file, line: lineOf(m.index), name: m[1], form: '<Icon name>' })
  }
  // `iconName="x"` (prop d'EmptyState) — y compris dans un ternaire `{c ? 'a' : 'b'}`.
  for (const m of src.matchAll(/\biconName=["']([a-zA-Z0-9_]+)["']/g)) {
    usages.push({ file, line: lineOf(m.index), name: m[1], form: 'iconName=' })
  }
  for (const m of src.matchAll(/\biconName=\{[^}]*?\}/g)) {
    for (const q of m[0].matchAll(/'([a-zA-Z0-9_]+)'/g)) {
      usages.push({ file, line: lineOf(m.index), name: q[1], form: 'iconName={…}' })
    }
  }
}

check('des usages d\'icônes sont détectés', usages.length > 20, `${usages.length} usages littéraux`)

const unknown = usages.filter((u) => !known.has(u.name))
check(
  `les ${usages.length} noms d'icônes littéraux existent tous`,
  unknown.length === 0,
  unknown.map((u) => `${u.name} (${relative(root, u.file)}:${u.line})`).join(', '),
)

// ── 3. La prop qui a manqué : `iconName` sur EmptyState ──────────────────────
const emptyState = read(join(root, 'components/EmptyState.tsx'))
const usesIconName = usages.some((u) => u.form.startsWith('iconName'))
check(
  'EmptyState accepte `iconName` puisque des écrans le passent',
  !usesIconName || /iconName\?: IconName/.test(emptyState),
  'des écrans passent `iconName` mais la prop n\'est pas déclarée',
)
check(
  'EmptyState rend réellement `iconName` (et ne l\'ignore pas)',
  !usesIconName || /iconName \?/.test(emptyState),
  'la prop est déclarée mais jamais lue',
)
check(
  'EmptyState importe Icon',
  !usesIconName || /from '\.\.\/lib\/Icon'/.test(emptyState),
)

// ── 4. Identité or/noir : pas de seconde couleur de marque dans les états vides ──
// Les commentaires sont retirés d'abord : la note qui documente le retrait du bleu
// CITE `#60A5FA`, et un test qui lit la prose échoue sur sa propre documentation.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
const emptyStateCode = stripComments(emptyState)
const strayBlue = /#60A5FA|colors\.info|palette\.info/.test(emptyStateCode)
check('EmptyState ne peint aucun état en bleu (identité or/noir)', !strayBlue, '#60A5FA / colors.info encore référencé')

console.log(failures ? `\n${failures} invariant(s) rompu(s).` : '\nToutes les icônes employées existent.')
process.exit(failures ? 1 : 0)
