// Proof — [babayaga:mineur] app/(tabs)/index.tsx — `loadData` EST déclenchée par un cycle de vie.
//
// Le détecteur babayaga (n'ayant vu qu'un FRAGMENT) prétendait que `loadData` n'était
// jamais invoquée par un hook de cycle de vie, donc que l'UI ne se rafraîchissait pas.
// C'est un FAUX POSITIF : le fichier complet appelle `loadData()` dans DEUX hooks :
//   - `useEffect(() => { … loadData().finally(…) … }, [loadData])`  → au MONTAGE
//   - `useFocusEffect(useCallback(() => { … loadData().catch(…) … }, [loadData]))` → au FOCUS
// L'exigence (« chaque fonction de chargement doit être invoquée par un cycle de vie
// approprié ») est donc déjà satisfaite. Rien à ajouter.
//
// Preuve FORTE (pas un grep) : on parse le fichier avec l'API du compilateur TypeScript
// (ScriptKind.TSX), on repère les CallExpressions dont le callee est `useEffect` ou
// `useFocusEffect`, et on vérifie qu'au moins un appel à `loadData(...)` apparaît dans
// leur sous-arbre. On ancre aussi le fait que `loadData` est bien déclaré. exit 0 = câblé.
// Rejouable par self_verify.
import ts from '/opt/marcus-build/node_modules/typescript/lib/typescript.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const f = join(ROOT, 'app/(tabs)/index.tsx')
const src = readFileSync(f, 'utf8')
const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

// Le callee d'un CallExpression est-il nommé `name` ? (identifie useEffect / loadData…)
function calleeName(node) {
  if (!ts.isCallExpression(node)) return null
  const e = node.expression
  if (ts.isIdentifier(e)) return e.text
  return null
}

// Le sous-arbre contient-il un appel `loadData(...)` ?
function subtreeCallsLoadData(node) {
  let found = false
  ;(function walk(n) {
    if (found) return
    if (calleeName(n) === 'loadData') { found = true; return }
    ts.forEachChild(n, walk)
  })(node)
  return found
}

// 1) `loadData` doit être déclaré (const loadData = useCallback(...)).
let declared = false
;(function walk(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'loadData') {
    declared = true
  }
  ts.forEachChild(node, walk)
})(sf)
if (!declared) {
  console.error('ÉCHEC — `loadData` n\'est plus déclaré dans le fichier (structure changée).')
  process.exit(1)
}

// 2) Parcourt les hooks de cycle de vie et note ceux qui appellent loadData.
const LIFECYCLE = new Set(['useEffect', 'useFocusEffect', 'useLayoutEffect'])
const wired = new Set()
;(function walk(node) {
  const name = calleeName(node)
  if (name && LIFECYCLE.has(name) && subtreeCallsLoadData(node)) {
    wired.add(name)
  }
  ts.forEachChild(node, walk)
})(sf)

if (wired.size === 0) {
  console.error('ÉCHEC — `loadData` déclaré mais JAMAIS appelé depuis un hook de cycle ' +
    'de vie (useEffect/useFocusEffect). Le FAUX POSITIF deviendrait réel.')
  process.exit(1)
}

console.log('OK — `loadData` est câblé à ' + wired.size + ' hook(s) de cycle de vie : ' +
  [...wired].join(', ') + ' (montage + focus). Exigence satisfaite ; FAUX POSITIF.')
