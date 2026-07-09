// Contrôle de syntaxe TSX sans typecheck projet-entier (le laptop OOM sur `tsc -p .`).
// Parse chaque fichier passé en argument avec le parser de Babel (mêmes plugins que Metro).
import { readFileSync } from 'node:fs'
import { parse } from '@babel/parser'

let bad = 0
for (const file of process.argv.slice(2)) {
  try {
    parse(readFileSync(file, 'utf8'), {
      sourceType: 'module',
      plugins: ['typescript', 'jsx'],
    })
    console.log(`ok  ${file}`)
  } catch (e) {
    bad++
    console.log(`ERR ${file}: ${e.message}`)
  }
}
console.log(`\n--- ${process.argv.length - 2 - bad}/${process.argv.length - 2} fichiers parsés`)
process.exit(bad ? 1 : 0)
