// Tests des garanties des vignettes de marque (lib/thumbnail.ts) :
//   1. `brandArtwork()` n'accepte QUE nos hôtes (les couvertures d'ebook bleues sont écartées).
//   2. `liveArtwork()` retombe sur la tuile locale quand un hôte de marque sert un 404.
//   3. `sigilFor()` produit des emblèmes distincts et STABLES (fini « le même cercle doré »).
//   4. Aucun écran ne rend un artwork distant sans repli.
//
// Usage : node scripts/test-thumbnail.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Chargement du module testé. Deux chemins, parce que le laptop de dev n'a pas toujours de
// `node_modules` (et que `tsc -p .` y fait un OOM à 3,7 Go) :
//   - typescript installé → on compile le SEUL fichier testé ;
//   - sinon → Node ≥ 22.6 efface les types à la volée, la syntaxe de thumbnail.ts est effaçable.
async function loadThumbnail() {
  if (!existsSync('node_modules/typescript/bin/tsc')) {
    return import(pathToFileURL(join(process.cwd(), 'lib', 'thumbnail.ts')).href)
  }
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
  return import(pathToFileURL(join(out, 'thumbnail.js')).href)
}

const { brandArtwork, liveArtwork, sigilFor, artVariant, initialsOf } = await loadThumbnail()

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

// ── 1 bis. Repli après échec de chargement (404 sur un hôte de marque) ────────
// Les 9 épisodes dont l'artwork pointe vers cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio
// franchissent l'allowlist, puis le dépôt répond 404 : `liveArtwork` doit alors rendre la main
// à la tuile or/noir. Et l'échec doit rester attaché à SON URL, pas contaminer l'item suivant.
const DEAD_JSDELIVR = 'https://cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio@main/x/artwork.png'
const LIVE_A = 'https://api.marcusvance.com/static/a.jpg'
const LIVE_B = 'https://api.marcusvance.com/static/b.jpg'

check('liveArtwork laisse passer un artwork de marque jamais tombé', liveArtwork(LIVE_A, null) === LIVE_A)
check('liveArtwork écarte un hôte hors marque', liveArtwork('https://realbizcourses.com/c.jpg', null) === null)
check('liveArtwork retombe sur la tuile après un 404', liveArtwork(DEAD_JSDELIVR, DEAD_JSDELIVR) === null)
check("l'échec de A ne contamine pas B", liveArtwork(LIVE_B, LIVE_A) === LIVE_B)
check('un artwork absent reste absent', liveArtwork(null, null) === null)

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

// Tout écran qui lit un champ d'artwork doit s'appuyer sur BrandThumb, brandArtwork ou liveArtwork.
const unguarded = screens.filter(f => {
  const src = read(f, 'utf8')
  if (!/\b(artwork_url|thumbnail_url)\b/.test(src)) return false
  return !/BrandThumb|brandArtwork|liveArtwork/.test(src)
})
check('tout écran lisant un artwork passe par BrandThumb/brandArtwork/liveArtwork', unguarded.length === 0, unguarded.join(', '))

// Une allowlist ne garantit pas qu'une URL RÉPOND : l'artwork jsDelivr de nos podcasts est
// un 404 (le dépôt mv-podcast-audio n'existe plus). Sur la surface « artwork de contenu »,
// toute <Image> distante doit donc porter un `onError` qui rend la main à la tuile or/noir —
// sinon on affiche un cadre vide, ce que faisait le fond flouté de l'écran épisode.
//
// La surface se définit d'elle-même : tout écran qui lit un champ d'artwork, plus le composant
// qui les rend tous. Un futur écran de cours/podcast y entre sans qu'on touche à ce test.
// (Hors surface, et non couverts ici : avatars, images d'événements, miniatures YouTube —
// ils ont leurs propres placeholders et leur propre repli à écrire.)
const artworkSurface = [
  ...screens.filter(f => /\b(artwork_url|thumbnail_url)\b/.test(read(f, 'utf8'))),
  join('components', 'BrandThumb.tsx'),
]
const remoteImages = artworkSurface.flatMap(f => {
  const src = read(f, 'utf8')
  // Chaque balise <Image …/> entière, non gourmande. `bgSource` est l'union {uri}|require().
  return [...src.matchAll(/<Image\b[\s\S]*?\/>/g)]
    .map(m => m[0])
    .filter(tag => /\buri:/.test(tag) || /source=\{bgSource\}/.test(tag))
    .map(tag => ({ file: f, tag }))
})
const noFallback = remoteImages.filter(({ tag }) => !/onError=/.test(tag))
check(
  `les ${remoteImages.length} <Image> d'artwork distantes ont un repli onError`,
  remoteImages.length >= 2 && noFallback.length === 0,
  noFallback.map(o => o.file).join(', ') || 'aucune <Image> distante trouvée — le scan ne mord plus',
)

// L'écran épisode retombe explicitement sur la tuile de catégorie, pas sur du vide.
const epScreen = read(join('app', 'podcast', '[id].tsx'), 'utf8')
check("l'écran épisode replie son fond sur categoryArt", /bgArtwork\s*\?\s*\{\s*uri:[\s\S]*?:\s*categoryArt\(/.test(epScreen))
check("l'écran épisode mémorise l'URL tombée", /setBgFailedUrl\(bgArtwork\)/.test(epScreen))

// L'écran série rend la vignette de marque (et non l'artwork brut de la base).
const serieScreen = read(join('app', 'podcast-series', '[series].tsx'), 'utf8')
check("l'écran série rend une vignette de marque", /<BrandThumb/.test(serieScreen))

// Le cours garde son identité de la liste au détail : même `seedKey` (slug), même sigil.
const detail = read(join('app', 'course', '[slug].tsx'), 'utf8')
check('le détail du cours rend une vignette de marque', /<BrandThumb/.test(detail))
check('le détail du cours réutilise le slug comme seedKey', /seedKey=\{course\.slug/.test(detail))

console.log(`\n--- ${failed === 0 ? 'TOUS LES TESTS PASSENT' : failed + ' ÉCHEC(S)'}`)
process.exit(failed ? 1 : 0)
