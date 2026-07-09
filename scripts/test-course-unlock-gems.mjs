// Garde anti-régression : « les gemmes achetées (25–200 $) doivent pouvoir débloquer un cours ».
//
// Historique : le seul bouton de déblocage par gemmes du parcours cours vivait dans un Modal
// de `(tabs)/courses.tsx` que rien n'ouvrait jamais (`setUnlockModal` n'était appelé nulle part).
// L'écran de détail, lui, ne connaissait que les crédits. Résultat : de l'argent réel dépensé
// en gemmes, inutilisable sur les cours.
//
// Ce test lit l'AST (pas une regex sur le texte) et vérifie que la voie gemmes est BRANCHÉE
// dans l'écran de détail, et qu'aucun Modal de déblocage mort n'est réapparu dans la liste.
//
// Lancer :  node scripts/test-course-unlock-gems.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'

// Dossier `app/` scanné. Surchargeable (argv) : le laptop n'a pas toujours les deps
// installées ici, on exécute alors le script depuis un repo voisin qui a @babel/parser.
const APP = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'app')
const failures = []

function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

function ast(file) {
  return parse(readFileSync(join(APP, file), 'utf8'), {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  })
}

/** Visite récursive de tous les nœuds de l'AST. */
function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return
  visit(node)
  for (const key of Object.keys(node)) {
    const v = node[key]
    if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && walk(c, visit))
    else if (v && typeof v.type === 'string') walk(v, visit)
  }
}

function collect(file, visit) {
  const found = []
  walk(ast(file), n => { const r = visit(n); if (r) found.push(r) })
  return found
}

// ── Écran de détail : la voie gemmes doit être vivante ────────────────────────
const DETAIL = 'course/[slug].tsx'

const imported = new Set(
  collect(DETAIL, n =>
    n.type === 'ImportDeclaration' && n.source.value.endsWith('api-client')
      ? n.specifiers.map(sp => sp.local.name)
      : null
  ).flat()
)
check('détail : importe gemsApi', imported.has('gemsApi'))
check('détail : importe GEMS_COST (coût source unique)', imported.has('GEMS_COST'))

const gemUnlockCalls = collect(DETAIL, n =>
  n.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  n.callee.object.name === 'gemsApi' &&
  n.callee.property.name === 'unlock'
    ? n
    : null
)
check('détail : appelle gemsApi.unlock()', gemUnlockCalls.length === 1, `${gemUnlockCalls.length} appel(s)`)
check(
  "détail : gemsApi.unlock ciblé sur 'course'",
  gemUnlockCalls.some(c => c.arguments.some(a => a.type === 'StringLiteral' && a.value === 'course'))
)

const gemBalance = collect(DETAIL, n =>
  n.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  n.callee.object.name === 'gemsApi' &&
  n.callee.property.name === 'getBalance'
    ? n
    : null
)
check('détail : lit le solde de gemmes', gemBalance.length === 1)

const shopPushes = collect(DETAIL, n =>
  n.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  n.callee.object.name === 'router' &&
  n.callee.property.name === 'push' &&
  n.arguments[0]?.type === 'TSAsExpression' &&
  n.arguments[0].expression?.value === '/shop'
    ? n
    : null
)
check('détail : renvoie vers /shop quand les gemmes manquent', shopPushes.length === 1)

// Le tap gemmes doit passer par une CONFIRMATION (charte : jamais de dépense en un tap).
const confirmed = collect(DETAIL, n =>
  n.type === 'FunctionDeclaration' && n.id?.name === 'doUnlockWithGems' ? n : null
)
check('détail : doUnlockWithGems existe', confirmed.length === 1)
let alertsInConfirm = 0
if (confirmed[0]) {
  walk(confirmed[0], n => {
    if (
      n.type === 'CallExpression' &&
      n.callee.type === 'MemberExpression' &&
      n.callee.object.name === 'Alert' &&
      n.callee.property.name === 'alert'
    ) alertsInConfirm++
  })
}
check('détail : dépense de gemmes confirmée (Alert avant débit)', alertsInConfirm >= 1)

// La fonction de débit réel ne doit pas être appelée directement par le bouton.
const gemPressHandlers = collect(DETAIL, n =>
  n.type === 'JSXAttribute' &&
  n.name.name === 'onPress' &&
  n.value?.type === 'JSXExpressionContainer' &&
  n.value.expression.type === 'Identifier' &&
  n.value.expression.name === 'performUnlockWithGems'
    ? n
    : null
)
check('détail : aucun bouton ne débite sans confirmation', gemPressHandlers.length === 0)

// ── Liste : le Modal de déblocage mort ne doit pas revenir ────────────────────
const LIST = '(tabs)/courses.tsx'

const deadIds = collect(LIST, n =>
  n.type === 'Identifier' && ['unlockModal', 'setUnlockModal', 'doUnlockWithGems'].includes(n.name)
    ? n.name
    : null
)
check('liste : plus aucune trace du Modal de déblocage mort', deadIds.length === 0, deadIds.join(', '))

const listApiImports = new Set(
  collect(LIST, n =>
    n.type === 'ImportDeclaration' && n.source.value.endsWith('api-client')
      ? n.specifiers.map(sp => sp.local.name)
      : null
  ).flat()
)
check(
  'liste : ne tire plus gemsApi/creditsApi (déblocage délégué au détail)',
  !listApiImports.has('gemsApi') && !listApiImports.has('creditsApi'),
  [...listApiImports].join(', ')
)

// La liste doit ouvrir le détail (seul endroit où l'on débloque désormais).
const pushesDetail = collect(LIST, n =>
  n.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  n.callee.object.name === 'router' &&
  n.callee.property.name === 'push'
    ? n
    : null
)
check('liste : ouvre toujours le détail du cours', pushesDetail.length >= 1)

console.log()
if (failures.length) {
  console.log(`❌ ${failures.length} échec(s) : ${failures.join(', ')}`)
  process.exit(1)
}
console.log('✅ La voie gemmes est branchée sur le déblocage de cours.')
