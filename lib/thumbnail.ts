/**
 * Vignettes de marque — source unique pour cours, podcasts et ressources.
 *
 * Trois problèmes réels que ce module corrige :
 *
 * 1. L'artwork stocké en base pointe vers `realbizcourses.com` (877/956 cours, 184/193
 *    épisodes). Ce domaine a EXPIRÉ : il répond HTTP 200 avec une page HTML « Your domain
 *    is expired ». React Native reçoit du text/html, échoue à décoder, et déclenche onError
 *    — quand le composant en a un. Les appareils qui avaient mis en cache les vraies images
 *    affichent encore les couvertures d'ebook bleues (hors-marque) d'avant l'expiration.
 *    → `brandArtwork()` n'accepte QUE nos propres hôtes. Tout le reste est ignoré.
 *
 * 2. Le repli tenait dans UNE image de fond par CATÉGORIE, partagée par tous les cours de
 *    cette catégorie, plus un petit emblème centré. Deux cours de finance montraient donc la
 *    même pile de pièces ; l'emblème, noyé sous un voile noir à 62 %, ne se voyait pas ; et
 *    son anneau de cadrage donnait le « halo doré » que Marvin signale depuis des semaines.
 *    → `thumbScene()` compose la vignette ENTIÈRE — fond, dégradé, motif, monogramme —
 *    en géométrie vectorielle dérivée du titre. Plus aucune image partagée, plus d'anneau.
 *
 * 3. Le motif était dessiné dans une viewBox carrée, centrée, avec une marge de 14 % : dans
 *    une carte 340×110 il occupait un timbre-poste au milieu d'un rectangle noir.
 *    → La scène est construite AUX DIMENSIONS RÉELLES de la vignette (`w`, `h`) et déborde
 *    volontairement de ses bords : elle remplit le cadre à tout ratio, sans rognage ni
 *    déformation (la viewBox épouse exactement le cadre).
 *
 * Déterminisme : tout dérive de `hash32(clé)`. Même cours → même vignette, sur tous les
 * appareils, hors ligne, sans appel réseau. Deux cours différents → deux vignettes
 * différentes (voir `scripts/test-thumbnail.mjs`).
 *
 * Ce fichier n'importe RIEN : il tourne tel quel sous Node (effacement de types), ce qui
 * permet aux tests et au script d'aperçu de rendre EXACTEMENT la scène que l'app affiche.
 */

// ── Palette or / noir ──────────────────────────────────────────────────────────
// Dupliquée depuis `lib/design.ts` à dessein : ce module doit rester importable hors
// React Native (tests, aperçu SVG). Ces cinq valeurs sont l'identité de marque, et rien
// d'autre n'entre dans une vignette — aucun bleu, aucun violet, aucun accent dérivé du titre.

export const INK = '#050609' // fond, = palette.bg
export const GOLD = '#C4963A' // = palette.brand
export const GOLD_LIGHT = '#E8B84B' // = palette.brandLight
export const GOLD_SUBTLE = '#F2CE90' // = palette.brandSubtle
export const GOLD_DIM = '#8B6A28' // = palette.brandDim

// ── Hachage & aléa déterministes ───────────────────────────────────────────────

/** FNV-1a 32 bits. Stable entre plateformes (pas de dépendance à l'ordre des clés JS). */
export function hash32(input: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** PRNG mulberry32 : suite reproductible à partir d'une graine entière. */
export function rngFrom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── Artwork distant : allowlist stricte ────────────────────────────────────────

/**
 * Hôtes dont on accepte une image. Allowlist (et non denylist) : un artwork tiers inconnu
 * est hors-marque par défaut. Ajouter un hôte ici est une décision de marque explicite.
 */
const BRAND_HOSTS: ReadonlyArray<string> = [
  'marcusvance.com',
  'www.marcusvance.com',
  'api.marcusvance.com',
  'image.pollinations.ai',
]

/** jsDelivr n'est de confiance que sur NOS dépôts. */
const JSDELIVR_PREFIX = '/gh/marvinemmy/'

/**
 * ⛔ ALLOWLIST `realbizcourses.com` RETIRÉE (audit Babayaga, 2026-07-18).
 *
 * L'intention était juste : Marvin veut les vraies covers COULEUR des cours, comme les
 * podcasts. Mais le domaine est EXPIRÉ et parqué — mesuré sur les URLs réelles du catalogue :
 * `HTTP 200` avec `Content-Type: text/html` (page de parking, pas une image). Conséquences
 * de l'avoir laissé passer :
 *   1. AUCUNE couleur ne revient : RN reçoit du HTML, échoue à décoder, `onError` → on
 *      retombe sur la vignette or/noir. Exactement ce que Marvin refusait, en pire.
 *   2. ~1061 requêtes condamnées (877 cours + 184 épisodes) par parcours de liste : data,
 *      batterie, latence de scroll — pour rien.
 *   3. RISQUE : on envoyait la navigation de nos utilisateurs vers un domaine que nous ne
 *      contrôlons plus et que N'IMPORTE QUI peut racheter (contenu hostile, traçage).
 *
 * La couleur ne reviendra que par RÉ-HÉBERGEMENT des covers (source Drive « robin » →
 * notre domaine / un vrai dépôt CDN), jamais par allowlist. Ne pas remettre cet hôte ici.
 */

/**
 * Renvoie l'URL si elle est servie par un hôte de marque, sinon `null`.
 * Un `null` signifie « génère la vignette de marque » — jamais « affiche rien ».
 */
export function brandArtwork(url?: string | null): string | null {
  if (!url) return null
  const u = url.trim()
  if (!u.startsWith('https://')) return null // pas de http:// en clair, pas de data:

  // Parse sans dépendre de `URL` (dispo en Hermes, mais on reste défensif).
  const rest = u.slice('https://'.length)
  const slash = rest.indexOf('/')
  const host = (slash === -1 ? rest : rest.slice(0, slash)).toLowerCase()
  const path = slash === -1 ? '/' : rest.slice(slash)

  if (host === 'cdn.jsdelivr.net') return path.startsWith(JSDELIVR_PREFIX) ? u : null
  return BRAND_HOSTS.includes(host) ? u : null
}

/**
 * L'artwork à AFFICHER : celui de marque, sauf s'il a déjà échoué au chargement.
 *
 * L'allowlist seule ne suffit pas. Un hôte de marque peut servir un 404 : les 9 épisodes
 * dont l'artwork pointe vers `cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio@main/…`
 * franchissent la porte, puis le dépôt répond 404 (vérifié). Sans repli, le cadre reste vide.
 *
 * `failedUrl` mémorise l'URL EXACTE qui a levé `onError`, et non un simple booléen : un
 * composant recyclé (FlatList) ou un écran de détail réutilisé d'un épisode à l'autre
 * n'hérite pas de l'échec du précédent, et n'affiche donc pas la scène à la place d'un
 * artwork valide. `null` signifie « rends la vignette de marque » — jamais « n'affiche rien ».
 */
export function liveArtwork(url?: string | null, failedUrl?: string | null): string | null {
  const safe = brandArtwork(url)
  return safe && safe !== failedUrl ? safe : null
}

// ── Catégories ─────────────────────────────────────────────────────────────────

export const ART_KEYS = [
  'marketing', 'finance', 'sales', 'business',
  'mindset', 'content', 'leadership', 'branding', 'default',
] as const
export type ArtKey = (typeof ART_KEYS)[number]

/** Mappe une catégorie/sous-catégorie libre (FR/EN, casse variable) vers une famille de motifs. */
export function artKey(category?: string | null, subcategory?: string | null): ArtKey {
  const c = `${category ?? ''} ${subcategory ?? ''}`.toLowerCase()
  if (c.includes('market')) return 'marketing'
  if (c.includes('financ') || c.includes('argent') || c.includes('money')) return 'finance'
  if (c.includes('sales') || c.includes('vente') || c.includes('négoc') || c.includes('funnel')) return 'sales'
  if (c.includes('business') || c.includes('commerce') || c.includes('ecom') || c.includes('e-com')) return 'business'
  if (c.includes('mind') || c.includes('développ') || c.includes('perso') || c.includes('exécut')) return 'mindset'
  if (c.includes('content') || c.includes('contenu') || c.includes('copy') || c.includes('writ') || c.includes('seo')) return 'content'
  if (c.includes('lead') || c.includes('manage') || c.includes('équipe') || c.includes('team') || c.includes('hr') || c.includes('rh')) return 'leadership'
  if (c.includes('brand') || c.includes('créat') || c.includes('design') || c.includes('logo')) return 'branding'
  return 'default'
}

/** Mots-clés visuels par famille. Aucun humain : Marvin a signalé les « dos d'homme ». */
function themeWords(category?: string | null, subcategory?: string | null): string {
  switch (artKey(category, subcategory)) {
    case 'marketing':  return 'radiating signal waves and a rising growth arrow'
    case 'finance':    return 'a stack of coins and an ascending bar chart'
    case 'sales':      return 'a target with concentric rings and an arrow'
    case 'business':   return 'a skyline of angular monoliths'
    case 'mindset':    return 'a labyrinth of concentric maze rings'
    case 'content':    return 'layered overlapping pages fanned out'
    case 'leadership': return 'a geometric crown of sharp facets'
    case 'branding':   return 'a hexagonal monogram frame and prism'
    default:           return 'an octagonal seal inside a laurel wreath'
  }
}

/**
 * URL Pollinations déterministe pour un item. Même clé → même image, indéfiniment
 * (Pollinations met en cache par URL).
 *
 * ⚠️ NON utilisée au rendu des listes : une génération à froid prend ~45 s (mesuré). La
 * vignette affichée est la scène vectorielle locale, qui s'affiche en 0 ms et hors ligne.
 * Réservée à un éventuel enrichissement hors chemin critique.
 */
export function pollinationsThumbUrl(
  seedKey: string,
  opts: { category?: string | null; subcategory?: string | null; width?: number; height?: number } = {},
): string {
  const { category, subcategory, width = 512, height = 288 } = opts
  const seed = hash32(seedKey) % 1000000
  const prompt =
    `luxury abstract emblem, ${themeWords(category, subcategory)}, metallic gold foil on deep black ` +
    `background, minimal geometric, premium luxury branding, centered symmetrical composition, ` +
    `no text, no letters, no words, no people, no faces`
  return (
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${height}&seed=${seed}&nologo=true&model=flux`
  )
}

/**
 * Initiales dérivées du titre — le monogramme doré de la vignette.
 *
 * Les mots ouvrant sur un chiffre sont ignorés : le catalogue est plein de listicles
 * (« 12 Non Negotiable Boundaries », « 30-Day Sales Mindset »), et prendre bêtement la
 * première lettre de chaque mot donnait « 1N » ou « 3S » — le numéro de la liste chassait
 * une vraie initiale (8 cours sur 487 mesurés). On veut « NN » et « SM ».
 *
 * Repli si le titre n'a AUCUN mot alphabétique (« 2026 ») : on retombe sur son premier
 * caractère, puis sur les initiales de la marque. Une vignette n'est jamais sans monogramme.
 *
 * Note : cette fonction ne tire pas dans le PRNG. La changer déplace le monogramme, jamais
 * le motif — les vignettes existantes gardent leur géométrie.
 */
export function initialsOf(title?: string | null): string {
  if (!title) return 'MV'
  const words = title.split(/\s+/).filter(Boolean)
  const alpha = words.filter(w => /^[a-z]/i.test(w))
  const letters = (alpha.length ? alpha : words).map(w => w[0]).join('')
  return (letters.slice(0, 2) || title[0] || 'MV').toUpperCase()
}

// ── La scène : une vignette entière, en géométrie ──────────────────────────────

export const MOTIFS = [
  'rays', 'rings', 'grid', 'bars', 'waves', 'hexes', 'arcs', 'chevrons', 'orbit', 'prism',
] as const
export type Motif = (typeof MOTIFS)[number]

/**
 * Chaque famille de catégorie tire dans 5 motifs sur 10 : la vignette « matche le sujet »
 * (des barres pour la finance, des ondes pour le marketing) sans qu'une page de 20 cours de
 * la même catégorie ne se répète — le motif n'est qu'un des sept axes qui séparent deux
 * vignettes (cf. `thumbScene`).
 */
const MOTIF_FAMILY: Record<ArtKey, ReadonlyArray<Motif>> = {
  marketing:  ['rays', 'waves', 'orbit', 'chevrons', 'rings'],
  finance:    ['bars', 'rings', 'prism', 'grid', 'chevrons'],
  sales:      ['rays', 'prism', 'chevrons', 'arcs', 'rings'],
  business:   ['grid', 'hexes', 'bars', 'prism', 'rings'],
  mindset:    ['rings', 'arcs', 'orbit', 'waves', 'hexes'],
  content:    ['waves', 'grid', 'chevrons', 'bars', 'arcs'],
  leadership: ['prism', 'hexes', 'rays', 'arcs', 'orbit'],
  branding:   ['hexes', 'orbit', 'grid', 'rings', 'prism'],
  default:    MOTIFS,
}

/** Primitives de dessin — le seul vocabulaire que le rendu doit connaître. */
export type Prim =
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; o: number }
  | { k: 'circle'; cx: number; cy: number; r: number; w: number; o: number; fill?: boolean }
  | { k: 'poly'; pts: string; w: number; o: number }
  | { k: 'path'; d: string; w: number; o: number }

export type Ramp = { x1: number; y1: number; x2: number; y2: number }

export type ThumbScene = {
  /** Dimensions RÉELLES de la vignette : la viewBox les épouse (aucune déformation). */
  w: number
  h: number
  motif: Motif
  /**
   * Nappe dorée directionnelle (or sourd → transparent), en coordonnées utilisateur.
   *
   * `opacity` est tirée de la graine, et ce n'est pas de la coquetterie : la nappe, le halo et
   * le vignetage forment l'ENVELOPPE LUMINEUSE de la vignette — la seule chose qu'on distingue
   * d'un coup d'œil, ou de loin, ou en 44 px. Quand elle était constante (0,3 pour tous), deux
   * cours au motif pourtant différent se ressemblaient d'abord par leur éclairage identique.
   */
  wash: Ramp & { opacity: number }
  /** Halo radial : la profondeur du fond. Remplace le voile noir plat à 62 %. */
  glow: { cx: number; cy: number; r: number; opacity: number }
  /** Force du vignetage aux coins. Tirée aussi : elle achève de séparer les enveloppes. */
  vignette: number
  /** Rampe or du trait, en coordonnées utilisateur (voir la note `userSpaceOnUse` ci-dessous). */
  ink: Ramp & { from: string; to: string }
  /** Le motif, dessiné plein cadre et débordant des bords. */
  prims: Prim[]
  /** Monogramme du titre, en or. `null` sur les vignettes trop petites pour le porter. */
  monogram: { text: string; x: number; y: number; size: number; opacity: number } | null
}

const r2 = (n: number): number => Math.round(n * 100) / 100

type Ctx = {
  w: number
  h: number
  min: number
  diag: number
  /** Épaisseur de trait de référence, proportionnelle à la vignette. */
  sw: number
  /** Vignette de liste (44 px) : moins d'éléments, traits plus épais, sinon c'est de la bouillie. */
  small: boolean
  /** Point focal du motif, tiré de la graine. */
  fx: number
  fy: number
  rnd: () => number
}

const polar = (cx: number, cy: number, deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
}

/**
 * Segments parallèles d'angle `deg`, espacés de `spacing`, couvrant tout le cadre et le
 * débordant. C'est ce débordement qui fait qu'un motif REMPLIT la vignette au lieu de flotter.
 */
function parallels(c: Ctx, deg: number, spacing: number, cap: number): Array<[number, number, number, number]> {
  const rad = (deg * Math.PI) / 180
  const dx = Math.cos(rad), dy = Math.sin(rad)
  const nx = -dy, ny = dx
  const cx = c.w / 2, cy = c.h / 2, L = c.diag
  const half = Math.min(Math.ceil(L / (2 * spacing)), Math.floor(cap / 2))
  const segs: Array<[number, number, number, number]> = []
  for (let i = -half; i <= half; i++) {
    const ox = cx + nx * i * spacing, oy = cy + ny * i * spacing
    segs.push([ox - dx * L, oy - dy * L, ox + dx * L, oy + dy * L])
  }
  return segs
}

const hexPoints = (cx: number, cy: number, r: number, rot = 0): string =>
  Array.from({ length: 6 }, (_, i) => polar(cx, cy, rot + i * 60, r).map(r2).join(',')).join(' ')

// ── Les dix motifs. Chacun déborde du cadre : la vignette est pleine, jamais un timbre. ──

const MOTIF_FN: Record<Motif, (c: Ctx) => Prim[]> = {
  rays: c => {
    const n = (c.small ? 7 : 11) + Math.floor(c.rnd() * (c.small ? 3 : 9))
    const off = c.rnd() * 360
    const jitter = c.rnd() * (180 / n) // rayons parfaitement réguliers = soleils interchangeables
    const hub = Math.max(1.4, c.min * (0.03 + c.rnd() * 0.04))
    const prims: Prim[] = [{ k: 'circle', cx: r2(c.fx), cy: r2(c.fy), r: r2(hub), w: 0, o: 0.92, fill: true }]
    for (let i = 0; i < n; i++) {
      const a = off + (i * 360) / n + (c.rnd() - 0.5) * jitter
      const [x1, y1] = polar(c.fx, c.fy, a, c.min * 0.1)
      const [x2, y2] = polar(c.fx, c.fy, a, c.diag * 1.2)
      prims.push({ k: 'line', x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2), w: r2(c.sw * (0.5 + c.rnd() * 1.1)), o: r2(0.28 + c.rnd() * 0.55) })
    }
    return prims
  },

  rings: c => {
    const n = (c.small ? 3 : 5) + Math.floor(c.rnd() * 5)
    // Pas CONSTANT = des cibles interchangeables. Chaque anneau avance d'un pas tiré, et le
    // dernier est ramené au-delà de la demi-diagonale pour que le motif atteigne les coins.
    const base = (c.diag * (0.7 + c.rnd() * 0.35)) / n
    const r0 = c.min * (0.04 + c.rnd() * 0.12)
    const radii: number[] = []
    let r = r0
    for (let i = 0; i < n; i++) {
      radii.push(r)
      r += base * (0.55 + c.rnd() * 0.9)
    }
    if (radii[n - 1] < c.diag * 0.55) radii[n - 1] = c.diag * 0.55
    return radii.map((rr, i) => ({
      k: 'circle' as const,
      cx: r2(c.fx), cy: r2(c.fy),
      r: r2(rr),
      w: r2(c.sw * (i % 2 ? 0.7 : 1.5)),
      o: r2(0.85 - (i * 0.5) / n),
    }))
  },

  grid: c => {
    const deg = c.rnd() * 90 // continu : 6 angles possibles faisaient 6 grilles pour 380 cours
    const spacing = c.min / (c.small ? 2.6 : 3.4 + c.rnd() * 2.4)
    const thin = r2(c.sw * 0.55)
    const mk = (segs: Array<[number, number, number, number]>, phase: number): Prim[] =>
      segs.map(([x1, y1, x2, y2], i) => ({
        k: 'line' as const,
        x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2),
        // Une ligne sur trois est appuyée : la grille respire au lieu d'être un quadrillage plat.
        w: (i + phase) % 3 === 0 ? r2(c.sw * 1.3) : thin,
        o: (i + phase) % 3 === 0 ? 0.7 : 0.32,
      }))
    return [...mk(parallels(c, deg, spacing, 18), 0), ...mk(parallels(c, deg + 90, spacing, 18), 1)]
  },

  bars: c => {
    const deg = c.rnd() * 180 // continu : 4 angles possibles pour toute la famille « finance »
    const spacing = c.min * (c.small ? 0.26 + c.rnd() * 0.1 : 0.11 + c.rnd() * 0.09)
    return parallels(c, deg, spacing, c.small ? 8 : 20).map(([x1, y1, x2, y2]) => ({
      k: 'line' as const,
      x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2),
      w: r2(c.sw * (1.2 + c.rnd() * 3.4)),
      o: r2(0.2 + c.rnd() * 0.62),
    }))
  },

  waves: c => {
    const n = (c.small ? 3 : 4) + Math.floor(c.rnd() * 4)
    const amp = c.h * (0.1 + c.rnd() * 0.13)
    // Les points de contrôle étaient à 0,2 w et 0,55 w POUR TOUTES les vignettes : la houle
    // avait toujours la même phase, et deux ondes ne différaient que par leur amplitude.
    const c1 = 0.08 + c.rnd() * 0.28
    const c2 = 0.42 + c.rnd() * 0.32
    const skew = 0.25 + c.rnd() * 0.6
    return Array.from({ length: n }, (_, i) => {
      const y = (c.h * (i + 0.5)) / n
      const s = i % 2 ? 1 : -1
      const a = amp * (0.7 + c.rnd() * 0.6) // chaque onde respire différemment
      return {
        k: 'path' as const,
        d: `M${r2(-c.w * 0.15)},${r2(y)} C${r2(c.w * c1)},${r2(y + s * a)} ${r2(c.w * c2)},${r2(y - s * a)} ${r2(c.w * 1.15)},${r2(y + s * a * skew)}`,
        w: r2(c.sw * (0.8 + (i % 3) * 0.55)),
        o: r2(0.32 + c.rnd() * 0.5),
      }
    })
  },

  hexes: c => {
    // Un treillis ancré sur l'origine, à rayon constant, ne tire RIEN de la graine : deux
    // titres de la même famille rendaient exactement le même nid d'abeilles (mesuré : Δ=1.45
    // entre « The Mindful Manifestation » et « Your Business Plan Playbook »). Rayon, rotation
    // et décalage du treillis sont désormais continus — c'est ce qui sépare deux hexagones.
    const R = c.min * (c.small ? 0.34 + c.rnd() * 0.1 : 0.19 + c.rnd() * 0.13)
    const rot = c.rnd() * 60 // le treillis hexagonal est 60°-périodique
    const rad = (rot * Math.PI) / 180
    const cos = Math.cos(rad), sin = Math.sin(rad)
    const dx = R * 1.5, dy = R * Math.sqrt(3)
    const px = (c.rnd() - 0.5) * dx, py = (c.rnd() - 0.5) * dy
    const cx0 = c.w / 2, cy0 = c.h / 2

    // On balaie assez large pour que la ROTATION ne laisse aucun coin vide, puis on ne garde
    // que les hexagones dont le centre tombe dans le cadre élargi de R : couverture pleine,
    // compte borné, aucun biais de balayage (le filtre est symétrique, pas un `break`).
    const reach = c.diag / 2 + R
    const cols = Math.ceil(reach / dx) + 1, rows = Math.ceil(reach / dy) + 1
    const prims: Prim[] = []
    for (let col = -cols; col <= cols; col++) {
      for (let row = -rows; row <= rows; row++) {
        const lx = col * dx + px
        const ly = row * dy + (Math.abs(col % 2) ? dy / 2 : 0) + py
        const cx = cx0 + lx * cos - ly * sin
        const cy = cy0 + lx * sin + ly * cos
        if (cx < -R || cx > c.w + R || cy < -R || cy > c.h + R) continue
        prims.push({
          k: 'poly',
          pts: hexPoints(cx, cy, R, rot),
          w: r2(c.sw * (0.7 + c.rnd() * 0.5)),
          o: r2(0.24 + ((col + row + 30) % 3) * 0.2 + c.rnd() * 0.14),
        })
      }
    }
    return prims
  },

  arcs: c => {
    // Le centre était EXACTEMENT sur un coin (4 positions) et le pas constant : quatre familles
    // d'arcs pour tout le catalogue. Le centre dérive maintenant autour du coin, et les rayons
    // avancent d'un pas tiré — le dernier atteint les coins opposés.
    const corner = Math.floor(c.rnd() * 4)
    const cx = (corner % 2 ? c.w : 0) + (c.rnd() - 0.5) * c.w * 0.3
    const cy = (corner < 2 ? 0 : c.h) + (c.rnd() - 0.5) * c.h * 0.3
    const n = (c.small ? 3 : 5) + Math.floor(c.rnd() * 5)
    const base = (c.diag * (0.85 + c.rnd() * 0.35)) / n
    const radii: number[] = []
    let r = c.min * (0.08 + c.rnd() * 0.14)
    for (let i = 0; i < n; i++) {
      radii.push(r)
      r += base * (0.6 + c.rnd() * 0.85)
    }
    if (radii[n - 1] < c.diag * 0.7) radii[n - 1] = c.diag * 0.7
    return radii.map((rr, i) => ({
      k: 'circle' as const,
      cx: r2(cx), cy: r2(cy),
      r: r2(rr),
      w: r2(c.sw * (i % 2 ? 0.75 : 1.5)),
      o: r2(0.8 - i * 0.06),
    }))
  },

  chevrons: c => {
    const n = (c.small ? 3 : 5) + Math.floor(c.rnd() * 4)
    const dir = c.rnd() > 0.5 ? 1 : -1
    const gap = (c.h * (1.1 + c.rnd() * 0.5)) / n
    const apex = c.w * (0.28 + c.rnd() * 0.44) // la pointe était toujours au milieu du cadre
    const drop = dir * c.h * (0.12 + c.rnd() * 0.2)
    return Array.from({ length: n }, (_, i) => {
      const y = -c.h * 0.12 + i * gap
      return {
        k: 'path' as const,
        d: `M${r2(-c.w * 0.06)},${r2(y + drop)} L${r2(apex)},${r2(y)} L${r2(c.w * 1.06)},${r2(y + drop)}`,
        w: r2(c.sw * (0.9 + c.rnd() * 1.5)),
        o: r2(0.3 + c.rnd() * 0.55),
      }
    })
  },

  orbit: c => {
    // Trois anneaux dont deux rayons sur trois étaient des CONSTANTES (×1.8, ×0.38) : à
    // l'écran, deux orbites ne différaient que par un rayon global. Les trois rayons, le
    // compte de satellites et les cordes tirent maintenant chacun de la graine.
    const R = c.min * (0.28 + c.rnd() * 0.32)
    const outer = 1.45 + c.rnd() * 1.0
    const inner = 0.2 + c.rnd() * 0.32
    const prims: Prim[] = [
      { k: 'circle', cx: r2(c.fx), cy: r2(c.fy), r: r2(R), w: r2(c.sw * (0.9 + c.rnd() * 0.7)), o: r2(0.7 + c.rnd() * 0.25) },
      { k: 'circle', cx: r2(c.fx), cy: r2(c.fy), r: r2(R * outer), w: r2(c.sw * 0.7), o: r2(0.22 + c.rnd() * 0.2) },
      { k: 'circle', cx: r2(c.fx), cy: r2(c.fy), r: r2(R * inner), w: r2(c.sw * 0.9), o: r2(0.45 + c.rnd() * 0.3) },
    ]
    const n = (c.small ? 3 : 5) + Math.floor(c.rnd() * 5)
    const off = c.rnd() * 360
    const dot = Math.max(1.2, c.sw * (1.0 + c.rnd() * 0.9))
    for (let i = 0; i < n; i++) {
      const [x, y] = polar(c.fx, c.fy, off + (i * 360) / n, R)
      prims.push({ k: 'circle', cx: r2(x), cy: r2(y), r: r2(dot), w: 0, o: r2(0.75 + c.rnd() * 0.22), fill: true })
    }
    // Cordes traversantes : elles sortent du cadre et ancrent l'orbite dans la vignette.
    const chords = 2 + Math.floor(c.rnd() * 2)
    const spread = 40 + c.rnd() * 70
    for (let i = 0; i < chords; i++) {
      const a = off + i * spread + 30
      const [x1, y1] = polar(c.fx, c.fy, a, -c.diag)
      const [x2, y2] = polar(c.fx, c.fy, a, c.diag)
      prims.push({ k: 'line', x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2), w: r2(c.sw * 0.6), o: r2(0.2 + c.rnd() * 0.18) })
    }
    return prims
  },

  prism: c => {
    const side = Math.floor(c.rnd() * 4)
    const n = (c.small ? 3 : 6) + Math.floor(c.rnd() * 5)
    const vertical = side < 2
    const sp = 0.12 + c.rnd() * 0.3 // l'étalement de la base était figé à 0,2 : un seul éventail
    // Apex sur un bord, base sur le bord opposé : les facettes balaient toute la vignette.
    const apex: [number, number] = vertical
      ? [c.fx, side === 0 ? -c.h * 0.15 : c.h * 1.15]
      : [side === 2 ? -c.w * 0.15 : c.w * 1.15, c.fy]
    const baseAt = (t: number): [number, number] =>
      vertical
        ? [(-sp + (1 + 2 * sp) * t) * c.w, side === 0 ? c.h * 1.15 : -c.h * 0.15]
        : [side === 2 ? c.w * 1.15 : -c.w * 0.15, (-sp + (1 + 2 * sp) * t) * c.h]

    return Array.from({ length: n }, (_, i) => {
      const [p1x, p1y] = baseAt(i / n)
      const [p2x, p2y] = baseAt((i + 1) / n)
      return {
        k: 'poly' as const,
        pts: `${r2(apex[0])},${r2(apex[1])} ${r2(p1x)},${r2(p1y)} ${r2(p2x)},${r2(p2y)}`,
        w: r2(c.sw * (i % 2 ? 0.6 : 1.2)),
        o: r2(i % 2 ? 0.24 : 0.62),
      }
    })
  },
}

/**
 * La vignette d'un item, aux dimensions exactes de son cadre.
 *
 * Ce qui sépare deux items : le motif (5 par famille), le point focal, l'angle de la nappe,
 * l'angle et le sens de la rampe or, le rayon du halo, la géométrie interne du motif
 * (rotation, rayons, phases, étalements), les comptes/épaisseurs/opacités, la taille et la
 * position du monogramme, et les initiales du titre. TOUS continus sauf le motif.
 *
 * « Continus » est une exigence, pas une élégance. Quantifier un axe sur k valeurs, c'est
 * n/k items par valeur : avec 380 cours, une nappe sur 8 orientations laissait 48 cours par
 * angle, et un treillis hexagonal sans aucun tirage rendait la MÊME image pour tous les
 * hexagones de sa famille (mesuré : Δ=1,45 entre deux cours sans rapport). Les tests
 * `scripts/test-thumbnail.mjs` (structure) et `scripts/check-thumb-pixels.py` (pixels, sur le
 * catalogue de PROD) sont les deux gardiens de cette propriété.
 *
 * `w`/`h` n'entrent PAS dans le tirage : le même cours a le même motif dans une carte de
 * liste 44×44 et dans son bandeau de détail 340×160, seulement mis à l'échelle du cadre.
 */
export function thumbScene(
  seedKey: string,
  w: number,
  h: number,
  opts: { label?: string | null; category?: string | null; subcategory?: string | null } = {},
): ThumbScene {
  const rnd = rngFrom(hash32(seedKey))
  const family = MOTIF_FAMILY[artKey(opts.category, opts.subcategory)]
  const motif = family[Math.floor(rnd() * family.length)]

  const min = Math.min(w, h)
  const diag = Math.hypot(w, h)
  const small = min < 64
  const c: Ctx = {
    w, h, min, diag, small, rnd,
    sw: Math.max(0.9, min * (small ? 0.02 : 0.014)),
    fx: w * (0.18 + rnd() * 0.64),
    fy: h * (0.18 + rnd() * 0.64),
  }

  // Nappe : une diagonale dorée sourde qui traverse le cadre. Orientation continue — huit
  // orientations pour 380 cours, c'est 48 cours par angle, et l'angle de la nappe est ce que
  // l'œil voit d'abord sur une vignette sombre.
  const deg = rnd() * 360
  const [wx, wy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const wash = {
    x1: r2(w / 2 - (wx * diag) / 2), y1: r2(h / 2 - (wy * diag) / 2),
    x2: r2(w / 2 + (wx * diag) / 2), y2: r2(h / 2 + (wy * diag) / 2),
    opacity: r2(0.18 + rnd() * 0.24),
  }

  // `gradientUnits="userSpaceOnUse"` n'est PAS cosmétique. Par défaut un dégradé est exprimé
  // dans la bounding box de l'élément qui le référence ; une ligne parfaitement verticale ou
  // horizontale a une bbox de largeur (ou hauteur) NULLE, donc dégénérée, donc NON PEINTE.
  // Les motifs `bars` et `grid` disparaîtraient entièrement. En coordonnées d'espace
  // utilisateur, la rampe est indépendante de chaque forme et le motif reçoit une teinte
  // cohérente d'un bord à l'autre.
  // La rampe traversait toujours le cadre dans le même sens (0,0 → 0.35w,h) : le trait était
  // clair en haut à gauche et sombre en bas partout. Direction tirée, donc la lumière
  // « vient » d'un côté différent d'un cours à l'autre.
  const flip = rnd() > 0.5
  const iDeg = rnd() * 360
  const [ix, iy] = [Math.cos((iDeg * Math.PI) / 180), Math.sin((iDeg * Math.PI) / 180)]
  const half = diag * 0.42
  const ink = {
    x1: r2(w / 2 - ix * half), y1: r2(h / 2 - iy * half),
    x2: r2(w / 2 + ix * half), y2: r2(h / 2 + iy * half),
    from: flip ? GOLD : GOLD_LIGHT,
    to: flip ? GOLD_SUBTLE : GOLD_DIM,
  }

  const glow = { cx: r2(c.fx), cy: r2(c.fy), r: r2(diag * (0.5 + rnd() * 0.4)), opacity: r2(0.1 + rnd() * 0.14) }
  const vignette = r2(0.44 + rnd() * 0.3)

  // Le monogramme est le « titre en typo dorée » : il dérive du titre, il est doré, et il ne
  // duplique pas le titre affiché sous la carte. Sous ~64 px il deviendrait illisible : on
  // laisse alors le motif seul plutôt que d'ajouter une tache.
  const text = initialsOf(opts.label)
  const size = h * (0.52 + rnd() * 0.18)
  const monogram = min >= 64
    ? {
        text,
        x: r2(w * (0.22 + rnd() * 0.56)),
        y: r2(h * 0.5 + size * 0.35), // ligne de base ≈ centre optique
        size: r2(size),
        opacity: r2(0.1 + rnd() * 0.05),
      }
    : null

  return { w, h, motif, wash, glow, vignette, ink, prims: MOTIF_FN[motif](c), monogram }
}
