// Tests des deux garanties des vignettes de marque (lib/thumbnail.ts) :
//   1. `brandArtwork()` n'accepte QUE nos hôtes (les couvertures d'ebook bleues sont écartées).
//   2. `sigilFor()` produit des emblèmes distincts et STABLES (fini « le même cercle doré »).
//
// Usage : node scripts/test-thumbnail.mjs
// On compile le seul module testé (`tsc -p .` fait un OOM sur le laptop de dev, 3.7 Go).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const out = mkdtempSync(join(tmpdir(), 'mvn-thumb-'))
process.on('exit', () => rmSync(out, { recursive: true, force: true }))
// On invoque l'entrée JS de tsc via node : le shim `.bin/tsc.cmd` n'est plus spawnable
// sans shell depuis Node 24 (EINVAL).
execFileSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc',
   'lib/thumbnail.ts', '--ignoreConfig', '--target', 'es2020', '--module', 'es2020',
   '--skipLibCheck', '--outDir', out],
  { stdio: 'inherit' },
)
const { brandArtwork, sigilFor, artVariant, initialsOf } =
  await import(pathToFileURL(join(out, 'thumbnail.js')).href)

let failed = 0
const check = (name, cond, detail = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failed++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`) }
}

// ── 1. Allowlist d'artwork ────────────────────────────────────────────────────
const REJECTED = [
  'https://realbizcourses.com/wp-content/uploads/cover.jpg', // domaine expiré, couvertures bleues
  'https://www.realbizcourses.com/x.png',
  'http://marcusvance.com/a.jpg',                            // http en clair
  'https://evil.com/marcusvance.com/a.jpg',                  // hôte piégeux
  'https://cdn.jsdelivr.net/gh/someoneelse/repo/a.jpg',      // jsDelivr hors de nos dépôts
  'data:image/png;base64,iVBOR',
  '',
  null,
  undefined,
]
for (const url of REJECTED) {
  check(`rejette ${JSON.stringify(url)}`, brandArtwork(url) === null, `→ ${brandArtwork(url)}`)
}

const ACCEPTED = [
  'https://marcusvance.com/art/a.jpg',
  'https://api.marcusvance.com/static/a.jpg',
  'https://image.pollinations.ai/prompt/x?seed=1',
  'https://cdn.jsdelivr.net/gh/marvinemmy/assets/a.jpg',
  'https://MarcusVance.com/a.jpg', // casse de l'hôte indifférente
]
for (const url of ACCEPTED) {
  check(`accepte ${url}`, brandArtwork(url) === url.trim(), `→ ${brandArtwork(url)}`)
}

// ── 2. Unicité et stabilité des sigils ────────────────────────────────────────
const key = s => `${s.motif}|${s.rot}|${s.count}|${s.ring}|${s.flip}|${s.scale.toFixed(3)}`

// Déterminisme : même clé → même sigil (cross-device, hors ligne).
check('sigil stable', key(sigilFor('cours-abc')) === key(sigilFor('cours-abc')))
check('initiales stables', initialsOf('Marketing Mastery') === 'MM')

// Unicité sur un corpus réaliste de slugs (l'app en sert ~1456).
const slugs = Array.from({ length: 1000 }, (_, i) => `course-${i}-${(i * 7919) % 997}`)
const sigils = slugs.map(sigilFor)
const distinct = new Set(sigils.map(key)).size
check(`sigils distincts sur 1000 cours : ${distinct}`, distinct >= 950, `attendu >= 950`)

// Aucun motif ne doit dominer (sinon « tout se ressemble »).
const counts = {}
for (const s of sigils) counts[s.motif] = (counts[s.motif] ?? 0) + 1
const top = Math.max(...Object.values(counts))
check(`motif dominant ${top}/1000 (${Object.keys(counts).length} motifs)`, top < 200 && Object.keys(counts).length === 8)

// Sur une page de 20 cours, chaque vignette reste distincte des autres.
const page = slugs.slice(0, 20).map(sigilFor)
check(`page de 20 : ${new Set(page.map(key)).size} sigils distincts`, new Set(page.map(key)).size === 20)

// Motif+rotation seuls n'ont que 8×24 = 192 combinaisons : sur 20 tirages une collision est
// attendue (paradoxe des anniversaires). Ce qui compte, c'est qu'elle reste rare — les autres
// paramètres (count, anneau, flip, échelle) séparent alors les deux emblèmes.
const motifRot = new Set(page.map(s => `${s.motif}|${s.rot}`)).size
check(`page de 20 : ${motifRot} combinaisons motif+rotation`, motifRot >= 17)

// La tuile de fond ne corrèle pas avec le motif (bit-mix distinct).
const variants = slugs.slice(0, 300).map(s => artVariant(s, 3))
const spread = [0, 1, 2].map(v => variants.filter(x => x === v).length)
check(`variantes de tuile réparties ${spread.join('/')}`, spread.every(n => n > 60))

// ── 3. Garde anti-régression : aucun écran ne rend un artwork distant BRUT ────
// Le défaut d'origine n'était pas dans thumbnail.ts mais dans les écrans : ils passaient
// `{ uri: item.thumbnail_url }` à <Image>. Ce test échoue si un futur écran le refait.
const { readdirSync, readFileSync: read, statSync } = await import('node:fs')

const walk = dir =>
  readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
  })

// `uri:` alimenté par un champ d'artwork sans passer par brandArtwork().
const RAW_URI = /uri:\s*(?:`[^`]*\$\{)?[\w.?\s()\[\]'"]*\b(?:artwork_url|thumbnail_url)\b/
const screens = walk('app')
const offenders = screens.filter(f => RAW_URI.test(read(f, 'utf8')))
check(
  `aucun \`uri: *.artwork_url/thumbnail_url\` brut dans ${screens.length} écrans`,
  offenders.length === 0,
  offenders.join(', '),
)

// Tout écran qui lit un champ d'artwork doit s'appuyer sur BrandThumb ou brandArtwork.
const unguarded = screens.filter(f => {
  const src = read(f, 'utf8')
  if (!/\b(artwork_url|thumbnail_url)\b/.test(src)) return false
  return !/BrandThumb|brandArtwork/.test(src)
})
check('tout écran lisant un artwork passe par BrandThumb/brandArtwork', unguarded.length === 0, unguarded.join(', '))

// Le cours garde son identité de la liste au détail : même `seedKey` (slug), même sigil.
const detail = read(join('app', 'course', '[slug].tsx'), 'utf8')
check('le détail du cours rend une vignette de marque', /<BrandThumb/.test(detail))
check('le détail du cours réutilise le slug comme seedKey', /seedKey=\{course\.slug/.test(detail))

console.log(`\n--- ${failed === 0 ? 'TOUS LES TESTS PASSENT' : failed + ' ÉCHEC(S)'}`)
process.exit(failed ? 1 : 0)
