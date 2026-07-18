// Proof — [babayaga:bloquant] app/(tabs)/index.tsx compile sans erreur de syntaxe.
//
// Le détecteur babayaga signalait `const dlCo` comme instruction « incomplète » cassant
// la compilation. C'est un FAUX POSITIF : `dlCo` n'est que le préfixe de `dlCount`
// (`const dlCount = await offlineAudioCount().catch(() => 0)` — ligne complète et valide).
// Il n'y a jamais eu d'identifiant `dlCo` seul.
//
// Preuve FORTE (pas un grep) : on charge le fichier avec l'API du compilateur TypeScript
// (ts.createSourceFile, ScriptKind.TSX) et on inspecte `parseDiagnostics` — la liste des
// erreurs de SYNTAXE relevées par le parser. Zéro diagnostic = le module parse.
// Parse d'UN seul fichier (pas de type-check projet-entier) → léger, pas d'OOM.
// Rejouable par self_verify : exit 0 si OK, 1 sinon.
import ts from '/opt/marcus-build/node_modules/typescript/lib/typescript.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const f = join(ROOT, 'app/(tabs)/index.tsx')
const src = readFileSync(f, 'utf8')

// Garde-fou ciblé : la vraie ligne existe et est complète ; aucun `const dlCo` orphelin.
if (!/const dlCount = await offlineAudioCount\(\)\.catch\(\(\) => 0\)/.test(src)) {
  console.error('ÉCHEC — la ligne `const dlCount = await offlineAudioCount().catch(() => 0)` a disparu')
  process.exit(1)
}
if (/\bconst dlCo\b(?!unt)/.test(src)) {
  console.error('ÉCHEC — un identifiant `dlCo` incomplet subsiste')
  process.exit(1)
}

const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const diags = sf.parseDiagnostics || []
if (diags.length) {
  console.error('ÉCHEC — erreurs de syntaxe dans app/(tabs)/index.tsx :')
  for (const d of diags) {
    const p = d.start != null ? sf.getLineAndCharacterOfPosition(d.start) : { line: -1, character: -1 }
    console.error(`  ✗ L${p.line + 1}:${p.character + 1} — ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
  }
  process.exit(1)
}
console.log('OK — app/(tabs)/index.tsx parse sans erreur de syntaxe (TS API, ScriptKind.TSX) ; ligne dlCount complète, aucun `dlCo` orphelin.')
