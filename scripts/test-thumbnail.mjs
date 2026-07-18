// Tests des garanties des vignettes de marque (lib/thumbnail.ts + components/BrandThumb.tsx) :
//   1. `brandArtwork()` accepte nos hôtes ET les covers COULEUR d'origine des cours/podcasts
//      (realbizcourses.com/wp-content/uploads), et rejette tout hôte/chemin inconnu.
//   2. `liveArtwork()` retombe sur la scène locale quand un hôte de marque sert un 404.
//   3. `thumbScene()` produit une vignette UNIQUE par titre, stable, en or/noir strict, sans
//      anneau, et qui REMPLIT son cadre à tout ratio. Ce sont les quatre reproches de Marvin.
//   4. Aucun écran ne rend un artwork distant sans repli.
//
// Usage : node scripts/test-thumbnail.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync as read, readdirSync, rmSync, statSync } from 'node:fs'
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

const M = await loadThumbnail()
const { brandArtwork, liveArtwork, thumbScene, initialsOf, MOTIFS, INK, GOLD, GOLD_LIGHT, GOLD_SUBTLE, GOLD_DIM } = M

let failed = 0
const check = (name, cond, detail = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failed++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`) }
}

// ── 1. Allowlist d'artwork ────────────────────────────────────────────────────
const REJECTED = [
  'https://www.realbizcourses.com/x.png',                    // realbiz HORS du dossier médias
  'https://realbizcourses.com/some-page.jpg',                // idem : seul /wp-content/uploads est de confiance
  'http://marcusvance.com/a.jpg',                            // http en clair
  'http://realbizcourses.com/wp-content/uploads/a.jpg',      // realbiz en http clair
  'https://evil.com/marcusvance.com/a.jpg',                  // hôte piégeux
  'https://evilrealbizcourses.com/wp-content/uploads/a.jpg', // suffixe piégeux (host ≠ realbizcourses.com)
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

// ⛔ `realbizcourses.com` N'EST PLUS accepté, même dans /wp-content/uploads (audit 18/07) :
// le domaine est EXPIRÉ et parqué — mesuré `HTTP 200` + `Content-Type: text/html` sur les
// URLs réelles du catalogue. Le laisser passer ne ramenait AUCUNE couleur (RN reçoit du HTML
// → onError → vignette or/noir quand même) et envoyait ~1061 requêtes par parcours vers un
// domaine que n'importe qui peut racheter. Ces URLs doivent donc être REJETÉES.
const EXPIRED_DOMAIN = [
  'https://realbizcourses.com/wp-content/uploads/2025/10/1757411765236-Visual-Selling-Ebook.jpg',
  'https://www.realbizcourses.com/wp-content/uploads/2025/10/cover.jpg',
  'https://RealBizCourses.com/wp-content/uploads/x.jpg',
]
for (const url of EXPIRED_DOMAIN) {
  check(`rejette le domaine EXPIRÉ ${url}`, brandArtwork(url) === null, `→ ${brandArtwork(url)}`)
}
for (const url of ACCEPTED) {
  check(`accepte ${url}`, brandArtwork(url) === url.trim(), `→ ${brandArtwork(url)}`)
}

// ── 1 bis. Repli après échec de chargement (404 sur un hôte de marque) ────────
// Les 9 épisodes dont l'artwork pointe vers cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio
// franchissent l'allowlist, puis le dépôt répond 404 : `liveArtwork` doit alors rendre la main
// à la scène or/noir. Et l'échec doit rester attaché à SON URL, pas contaminer l'item suivant.
const DEAD_JSDELIVR = 'https://cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio@main/x/artwork.png'
const LIVE_A = 'https://api.marcusvance.com/static/a.jpg'
const LIVE_B = 'https://api.marcusvance.com/static/b.jpg'

check('liveArtwork laisse passer un artwork de marque jamais tombé', liveArtwork(LIVE_A, null) === LIVE_A)
// Le domaine expiré est écarté EN AMONT (allowlist), quel que soit le chemin : plus aucune
// requête utilisateur ne part vers lui.
check('liveArtwork écarte le domaine expiré (dossier médias)',
  liveArtwork('https://realbizcourses.com/wp-content/uploads/2025/10/Blockchain-Explained.jpg', null) === null)
check('liveArtwork écarte le domaine expiré (hors dossier médias)', liveArtwork('https://realbizcourses.com/c.jpg', null) === null)
check('liveArtwork retombe sur la scène après un 404', liveArtwork(DEAD_JSDELIVR, DEAD_JSDELIVR) === null)
check("l'échec de A ne contamine pas B", liveArtwork(LIVE_B, LIVE_A) === LIVE_B)
check('un artwork absent reste absent', liveArtwork(null, null) === null)

// ── 2. La vignette est UNIQUE par titre, et stable ────────────────────────────
// Reproche n°1 de Marvin : « aucune vignette n'est unique ». La signature ci-dessous est la
// scène entière : motif, focale, angles, comptes, opacités, monogramme. Deux items qui la
// partagent sont, au pixel près, la même vignette.
const CARD = [340, 110] // carte de la liste des cours
const SQ = [96, 96]     // pochette de podcast

const sig = (seed, label, cat) => JSON.stringify(thumbScene(seed, CARD[0], CARD[1], { label, category: cat }))

check('scène stable (même clé → même scène)', sig('cours-abc', 'Titre', 'finance') === sig('cours-abc', 'Titre', 'finance'))
check('initiales stables', initialsOf('Marketing Mastery') === 'MM')

// Les listicles ne doivent pas laisser leur numéro manger une initiale : « 12 Non Negotiable »
// donnait « 1N », « 30-Day Sales Mindset » donnait « 3S » (8 cours sur 487 en prod).
check('le numéro de listicle ne mange pas une initiale', initialsOf('12 Non Negotiable Boundaries') === 'NN')
check('un préfixe numérique collé est ignoré', initialsOf('30-Day Sales Mindset Transformation') === 'SM')
check('titre purement numérique : repli sur le 1er caractère', initialsOf('2026') === '2')
check('titre vide : repli sur la marque', initialsOf('') === 'MV')

// La taille du cadre ne change pas l'IDENTITÉ du motif : un cours se reconnaît de la liste
// (44×44) à son bandeau de détail (340×160).
const s44 = thumbScene('cours-abc', 44, 44, { label: 'Titre' })
const s340 = thumbScene('cours-abc', 340, 160, { label: 'Titre' })
check('le motif ne dépend pas du cadre', s44.motif === s340.motif)

// Unicité sur un corpus réaliste (l'app sert ~1456 cours et ~193 épisodes).
const titles = Array.from({ length: 1000 }, (_, i) => `Course ${i} — ${(i * 7919) % 997}`)
const sigs = new Set(titles.map(t => sig(t, t, null)))
check(`1000 titres → ${sigs.size} vignettes distinctes`, sigs.size === 1000, 'des vignettes se répètent')

// Le pire cas : 20 cours de la MÊME catégorie sur un même écran. C'est exactement ce que
// Marvin voit quand il filtre « Finance » — et c'est là que l'ancienne tuile partagée se
// trahissait. La famille ne compte que 5 motifs : ce sont les autres axes qui doivent séparer.
const page = titles.slice(0, 20)
const pageSigs = new Set(page.map(t => sig(t, t, 'Finance')))
check(`page de 20 cours « Finance » → ${pageSigs.size} vignettes distinctes`, pageSigs.size === 20)
const pageFocals = new Set(page.map(t => {
  const s = thumbScene(t, CARD[0], CARD[1], { label: t, category: 'Finance' })
  return `${s.motif}|${s.glow.cx}|${s.glow.cy}`
}))
check(`page de 20 : ${pageFocals.size} couples motif+focale distincts`, pageFocals.size >= 19)

// Le motif « matche le sujet » : chaque catégorie tire dans sa famille.
const FAMILIES = {
  Finance: ['bars', 'rings', 'prism', 'grid', 'chevrons'],
  Marketing: ['rays', 'waves', 'orbit', 'chevrons', 'rings'],
}
for (const [cat, family] of Object.entries(FAMILIES)) {
  const used = new Set(titles.slice(0, 200).map(t => thumbScene(t, 96, 96, { label: t, category: cat }).motif))
  check(`« ${cat} » ne tire que dans sa famille (${[...used].join(',')})`, [...used].every(m => family.includes(m)))
  check(`« ${cat} » exploite toute sa famille`, used.size === family.length)
}
check(`10 motifs déclarés`, MOTIFS.length === 10)

// ── 2 bis. OR/NOIR STRICT — aucune autre couleur n'entre dans une vignette ────
// Reproche n°2 : « ce n'est pas or/noir ». On l'impose à la source : les seules couleurs
// littérales des deux fichiers de vignette sont les cinq de la marque.
const thumbSrc = read(join('lib', 'thumbnail.ts'), 'utf8')
const brandSrc = read(join('components', 'BrandThumb.tsx'), 'utf8')
const ALLOWED = new Set([INK, GOLD, GOLD_LIGHT, GOLD_SUBTLE, GOLD_DIM].map(c => c.toLowerCase()))
for (const [file, src] of [['thumbnail.ts', thumbSrc], ['BrandThumb.tsx', brandSrc]]) {
  const hexes = [...src.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(m => m[0].toLowerCase())
  const stray = hexes.filter(h => !ALLOWED.has(h))
  check(`${file} : ${hexes.length} couleurs, toutes or/noir`, stray.length === 0, stray.join(', '))
  check(`${file} : aucune couleur rgb()/hsl() hors palette`, !/\b(rgb|hsl)a?\(/.test(src))
}
// Les cinq constantes sont bien du doré (rouge > vert > bleu) ou du noir (canaux < 0x20).
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
for (const g of [GOLD, GOLD_LIGHT, GOLD_SUBTLE, GOLD_DIM]) {
  const [r, v, b] = rgb(g)
  check(`${g} est doré (R>V>B)`, r > v && v > b)
}
check(`${INK} est noir`, rgb(INK).every(c => c < 0x20))

// ── 2 ter. Pas d'anneau, et la scène REMPLIT le cadre ────────────────────────
// Reproches n°3 (« retire l'anneau/halo doré ») et n°4 (« l'image remplit la vignette »).
check("aucun anneau de cadrage dans la scène", !/\bring\b/i.test(thumbSrc) && !/\bring\b/i.test(brandSrc))
check("aucun voile plat sur la scène", !/scrim/i.test(brandSrc))

// La viewBox épouse le cadre mesuré → ratio exact, ni rognage ni déformation.
check('la viewBox épouse le cadre mesuré', /viewBox=\{`0 0 \$\{w\} \$\{h\}`\}/.test(brandSrc))
check('le cadre est mesuré (onLayout)', /onLayout=/.test(brandSrc))
check('aucune marge n\'enferme le motif', !/margin:\s*'1?\d%'/.test(brandSrc))

// Un motif qui ne déborde d'aucun bord flotte au milieu — c'est le timbre-poste d'avant.
const coords = p => {
  switch (p.k) {
    case 'line': return [[p.x1, p.y1], [p.x2, p.y2]]
    case 'circle': return [[p.cx - p.r, p.cy - p.r], [p.cx + p.r, p.cy + p.r]]
    case 'poly': return p.pts.split(' ').map(pt => pt.split(',').map(Number))
    case 'path': return (p.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).reduce((acc, n, i, a) => (i % 2 ? acc : [...acc, [n, a[i + 1] ?? 0]]), [])
  }
}
const bleeds = (seed, w, h) => {
  const sc = thumbScene(seed, w, h, { label: seed })
  const pts = sc.prims.flatMap(coords)
  return pts.some(([x, y]) => x < 0 || y < 0 || x > w || y > h)
}
for (const [w, h] of [CARD, SQ, [44, 44], [360, 640]]) {
  const all = titles.slice(0, 120).every(t => bleeds(t, w, h))
  check(`en ${w}×${h}, les 120 scènes débordent du cadre (donc le remplissent)`, all)
}
// Assez de matière pour que la vignette ne soit pas un cadre vide.
const thin = titles.slice(0, 120).filter(t => thumbScene(t, ...CARD, { label: t }).prims.length < 4)
check('chaque scène porte au moins 4 formes', thin.length === 0, thin.slice(0, 3).join(', '))

// Le monogramme (le « titre en typo dorée ») apparaît dès que le cadre peut le porter.
check('monogramme présent en 96×96', thumbScene('x', 96, 96, { label: 'Sales Mastery' }).monogram?.text === 'SM')
check('monogramme présent en 340×110', thumbScene('x', ...CARD, { label: 'Sales Mastery' }).monogram !== null)
check('pas de monogramme en 44×44 (illisible)', thumbScene('x', 44, 44, { label: 'Sales Mastery' }).monogram === null)

// ── 3. La tuile partagée par catégorie a bien disparu ────────────────────────
check("lib/categoryArt.ts est supprimé", !existsSync(join('lib', 'categoryArt.ts')))
check('le banc de tuiles assets/cats est supprimé', !existsSync(join('assets', 'cats')))

// ── 4. Garde anti-régression : aucun écran ne rend un artwork distant BRUT ────
// Le défaut d'origine n'était pas dans thumbnail.ts mais dans les écrans : ils passaient
// `{ uri: item.thumbnail_url }` à <Image>. Ce test échoue si un futur écran le refait.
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

// Aucun écran ne doit plus passer `showInitials` (le monogramme est désormais dans la scène).
const stale = screens.filter(f => /showInitials/.test(read(f, 'utf8')))
check('aucun écran ne passe showInitials', stale.length === 0, stale.join(', '))

// Une allowlist ne garantit pas qu'une URL RÉPOND : l'artwork jsDelivr de nos podcasts est
// un 404 (le dépôt mv-podcast-audio n'existe plus). Sur la surface « artwork de contenu »,
// toute <Image> distante doit donc porter un `onError` qui rend la main à la scène or/noir —
// sinon on affiche un cadre vide, ce que faisait le fond flouté de l'écran épisode.
const artworkSurface = [
  ...screens.filter(f => /\b(artwork_url|thumbnail_url)\b/.test(read(f, 'utf8'))),
  join('components', 'BrandThumb.tsx'),
]
const remoteImages = artworkSurface.flatMap(f => {
  const src = read(f, 'utf8')
  return [...src.matchAll(/<Image\b[\s\S]*?\/>/g)]
    .map(m => m[0])
    .filter(tag => /\buri:/.test(tag))
    .map(tag => ({ file: f, tag }))
})
const noFallback = remoteImages.filter(({ tag }) => !/onError=/.test(tag))
check(
  `les ${remoteImages.length} <Image> d'artwork distantes ont un repli onError`,
  remoteImages.length >= 2 && noFallback.length === 0,
  noFallback.map(o => o.file).join(', ') || 'aucune <Image> distante trouvée — le scan ne mord plus',
)

// L'écran épisode retombe explicitement sur la scène de la série, pas sur du vide.
const epScreen = read(join('app', 'podcast', '[id].tsx'), 'utf8')
check("l'écran épisode replie son fond sur une scène de marque", /bgArtwork \? \([\s\S]*?\) : \([\s\S]*?<BrandThumb/.test(epScreen))
check("l'écran épisode mémorise l'URL tombée", /setBgFailedUrl\(bgArtwork\)/.test(epScreen))

// L'écran série rend la vignette de marque (et non l'artwork brut de la base).
const serieScreen = read(join('app', 'podcast-series', '[series].tsx'), 'utf8')
check("l'écran série rend une vignette de marque", /<BrandThumb/.test(serieScreen))

// Le cours garde son identité de la liste au détail : même `seedKey` (slug), même scène.
const detail = read(join('app', 'course', '[slug].tsx'), 'utf8')
check('le détail du cours rend une vignette de marque', /<BrandThumb/.test(detail))
check('le détail du cours réutilise le slug comme seedKey', /seedKey=\{course\.slug/.test(detail))

console.log(`\n--- ${failed === 0 ? 'TOUS LES TESTS PASSENT' : failed + ' ÉCHEC(S)'}`)
process.exit(failed ? 1 : 0)
