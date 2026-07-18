// Proof — [babayaga:majeur] app/(tabs)/index.tsx — imports React réellement utilisés.
//
// Le détecteur babayaga prétendait que `useEffect` et `useRef` (importés de 'react')
// étaient déclarés mais NON utilisés, gonflant le bundle. C'est un FAUX POSITIF :
//   - useEffect  → 3 usages réels (setup tunnel, catalog/loadData/streak, chemin repris)
//   - useRef     → 1 usage réel  (`const didMountFocus = useRef(false)`)
//   - useCallback→ 5 usages réels
// Aucun import mort ; le fichier respecte déjà « seulement les imports nécessaires ».
//
// Preuve FORTE (pas un grep naïf) : on parse le fichier avec l'API du compilateur
// TypeScript (ScriptKind.TSX), on repère l'`ImportDeclaration` de 'react', on collecte
// les noms importés, puis on parcourt tout l'AST en comptant les `Identifier` qui NE
// sont PAS le nom d'import lui-même. Chaque nom importé doit apparaître ≥1 fois comme
// référence. Zéro import inutilisé = exit 0. Rejouable par self_verify.
import ts from '/opt/marcus-build/node_modules/typescript/lib/typescript.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const f = join(ROOT, 'app/(tabs)/index.tsx')
const src = readFileSync(f, 'utf8')
const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

// 1) Récupère les noms importés depuis 'react'.
const reactImports = []
sf.forEachChild(function scan(node) {
  if (ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === 'react') {
    const b = node.importClause && node.importClause.namedBindings
    if (b && ts.isNamedImports(b)) {
      for (const el of b.elements) reactImports.push(el.name.text)
    }
  }
  ts.forEachChild(node, scan)
})

if (!reactImports.length) {
  console.error("ÉCHEC — aucun import nommé depuis 'react' trouvé (structure inattendue)")
  process.exit(1)
}

// 2) Compte les références (Identifier) hors ligne d'import.
const importDecls = new Set()
sf.forEachChild(function scan(node) {
  if (ts.isImportDeclaration(node)) {
    const b = node.importClause && node.importClause.namedBindings
    if (b && ts.isNamedImports(b)) for (const el of b.elements) importDecls.add(el.name)
  }
  ts.forEachChild(node, scan)
})

const uses = Object.fromEntries(reactImports.map(n => [n, 0]))
;(function walk(node) {
  if (ts.isIdentifier(node) && node.text in uses && !importDecls.has(node)) {
    uses[node.text]++
  }
  ts.forEachChild(node, walk)
})(sf)

const dead = reactImports.filter(n => uses[n] === 0)
if (dead.length) {
  console.error('ÉCHEC — imports React déclarés mais non utilisés : ' + dead.join(', '))
  process.exit(1)
}

// 3) Ancrage explicite sur les deux noms accusés à tort.
for (const n of ['useEffect', 'useRef']) {
  if (!(n in uses)) {
    console.error(`ÉCHEC — ${n} n'est plus importé de 'react' (structure changée)`); process.exit(1)
  }
}

console.log('OK — imports react tous utilisés : ' +
  reactImports.map(n => `${n}×${uses[n]}`).join(', ') +
  ' (aucun import mort ; useEffect/useRef bien référencés).')
