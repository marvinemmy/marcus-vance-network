/**
 * Interdit qu'une clé de traduction soit déclarée DEUX FOIS dans un même bloc de langue.
 *
 * Un objet littéral JS garde la DERNIÈRE occurrence d'une clé dupliquée et jette la première,
 * EN SILENCE — ni Metro ni le runtime ne bronchent. Quand les deux valeurs divergent (c'était le
 * cas de `premiumCtaTitle`, `dcLesson`, `dcSubtitle`, `dcQuiz`, `premiumCtaSub` en FR : cinq clés
 * définies deux fois dans le bloc `fr`, tutoiement vs vouvoiement), le texte réellement affiché
 * était un ACCIDENT : celui de la dernière définition, pas celui qu'on croyait lire.
 *
 * `tsc` signale le doublon (TS1117) mais le projet ne type-vérifie pas à chaque build (OOM sur le
 * laptop). Ce test, lui, tourne en pur Node dans `test-all.mjs` : il tokenise `lib/i18n.ts`,
 * compte les clés de chaque bloc `const xx: T = { … }` et sort non nul dès qu'une clé apparaît
 * plus d'une fois — rendant la régression impossible.
 *
 *   node scripts/test-i18n-duplicates.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'i18n.ts')

/**
 * Renvoie la liste ORDONNÉE des clés déclarées au premier niveau d'un corps d'objet.
 * Tokeniseur caractère par caractère : il saute chaînes (', ", `), échappements et commentaires
 * (// et /* *​/), donc un « http: » dans une URL ou un « : » dans une phrase ne comptent jamais
 * comme des clés — seuls les identifiants suivis de `:` à profondeur d'accolade 0 le sont.
 */
function keysAtTopLevel(body) {
  const keys = []
  const n = body.length
  let i = 0
  let depth = 0
  while (i < n) {
    const c = body[i]
    // Commentaire de ligne.
    if (c === '/' && body[i + 1] === '/') {
      i += 2
      while (i < n && body[i] !== '\n') i++
      continue
    }
    // Commentaire de bloc.
    if (c === '/' && body[i + 1] === '*') {
      i += 2
      while (i < n && !(body[i] === '*' && body[i + 1] === '/')) i++
      i += 2
      continue
    }
    // Chaîne (simple, double, gabarit) — on saute son contenu, échappements compris.
    if (c === "'" || c === '"' || c === '`') {
      const q = c
      i++
      while (i < n) {
        if (body[i] === '\\') { i += 2; continue }
        if (body[i] === q) { i++; break }
        i++
      }
      continue
    }
    if (c === '{' || c === '[' || c === '(') { depth++; i++; continue }
    if (c === '}' || c === ']' || c === ')') { depth--; i++; continue }
    // Identifiant : candidat clé s'il est suivi (après espaces) de `:` à profondeur 0.
    if (/[A-Za-z_$]/.test(c)) {
      let j = i
      while (j < n && /[\w$]/.test(body[j])) j++
      const word = body.slice(i, j)
      let k = j
      while (k < n && /\s/.test(body[k])) k++
      if (depth === 0 && body[k] === ':') keys.push(word)
      i = j
      continue
    }
    i++
  }
  return keys
}

/** Découpe `src` en blocs `const <lang>: T = { … }` et rend { lang, body } pour chacun. */
function languageBlocks(src) {
  const blocks = []
  const re = /^const (\w{2,}): T = \{/gm
  let m
  while ((m = re.exec(src))) {
    let depth = 1
    let i = re.lastIndex
    while (depth && i < src.length) {
      const c = src[i]
      if (c === "'" || c === '"' || c === '`') {
        const q = c
        i++
        while (i < src.length) {
          if (src[i] === '\\') { i += 2; continue }
          if (src[i] === q) { i++; break }
          i++
        }
        continue
      }
      if (c === '{') depth++
      else if (c === '}') depth--
      i++
    }
    blocks.push({ lang: m[1], body: src.slice(re.lastIndex, i - 1) })
  }
  return blocks
}

function main() {
  const src = readFileSync(SRC, 'utf8')
  const blocks = languageBlocks(src)
  if (blocks.length < 13) {
    console.error(`✗ seulement ${blocks.length} bloc(s) de langue trouvé(s) — le tokeniseur ne voit pas i18n.ts.`)
    process.exit(1)
  }

  const offenders = []
  for (const { lang, body } of blocks) {
    const seen = new Map()
    for (const key of keysAtTopLevel(body)) seen.set(key, (seen.get(key) ?? 0) + 1)
    for (const [key, count] of seen) {
      if (count > 1) offenders.push({ lang, key, count })
    }
  }

  console.log(`blocs de langue analysés : ${blocks.length}`)
  if (offenders.length) {
    for (const { lang, key, count } of offenders) {
      console.error(`  ✗ [${lang}] ${key} déclaré ${count} fois`)
    }
    console.error(`\n✗ ${offenders.length} clé(s) dupliquée(s) — la dernière écrase la première en silence.`)
    process.exit(1)
  }
  console.log('✓ 0 clé dupliquée dans les blocs de langue.')
}

main()
