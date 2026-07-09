/**
 * Vignettes de marque — source unique pour cours, podcasts et ressources.
 *
 * Deux problèmes réels que ce module corrige :
 *
 * 1. L'artwork stocké en base pointe vers `realbizcourses.com` (877/956 cours, 184/193
 *    épisodes). Ce domaine a EXPIRÉ : il répond HTTP 200 avec une page HTML « Your domain
 *    is expired ». React Native reçoit du text/html, échoue à décoder, et déclenche onError
 *    — quand le composant en a un. Les appareils qui avaient mis en cache les vraies images
 *    affichent encore les couvertures d'ebook bleues (hors-marque) d'avant l'expiration.
 *    → `brandArtwork()` n'accepte QUE nos propres hôtes. Tout le reste est ignoré.
 *
 * 2. Le repli était identique pour tous : même anneau doré, même icône de catégorie. D'où
 *    « toutes les vignettes sont le même cercle doré ».
 *    → `sigilFor()` dérive un emblème géométrique UNIQUE et STABLE de la clé de l'item.
 *
 * Déterminisme : tout dérive de `hash32(clé)`. Même cours → même vignette, sur tous les
 * appareils, hors ligne, sans appel réseau.
 */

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
 * n'hérite pas de l'échec du précédent, et n'affiche donc pas le sigil à la place d'un
 * artwork valide. `null` signifie « rends la vignette de marque » — jamais « n'affiche rien ».
 */
export function liveArtwork(url?: string | null, failedUrl?: string | null): string | null {
  const safe = brandArtwork(url)
  return safe && safe !== failedUrl ? safe : null
}

// ── Pollinations (déterministe) ────────────────────────────────────────────────

/** Mots-clés visuels par famille de catégorie. Aucun humain : Marvin a signalé les « dos d'homme ». */
function themeWords(category?: string | null, subcategory?: string | null): string {
  const c = `${category ?? ''} ${subcategory ?? ''}`.toLowerCase()
  if (c.includes('market')) return 'radiating signal waves and a rising growth arrow'
  if (c.includes('financ') || c.includes('argent') || c.includes('money')) return 'a stack of coins and an ascending bar chart'
  if (c.includes('sales') || c.includes('vente') || c.includes('négoc') || c.includes('funnel')) return 'a target with concentric rings and an arrow'
  if (c.includes('business') || c.includes('commerce') || c.includes('ecom') || c.includes('e-com')) return 'a skyline of angular monoliths'
  if (c.includes('mind') || c.includes('développ') || c.includes('perso') || c.includes('exécut')) return 'a labyrinth of concentric maze rings'
  if (c.includes('content') || c.includes('contenu') || c.includes('copy') || c.includes('writ') || c.includes('seo')) return 'layered overlapping pages fanned out'
  if (c.includes('lead') || c.includes('manage') || c.includes('équipe') || c.includes('team') || c.includes('hr') || c.includes('rh')) return 'a geometric crown of sharp facets'
  if (c.includes('brand') || c.includes('créat') || c.includes('design') || c.includes('logo')) return 'a hexagonal monogram frame and prism'
  if (c.includes('ai') || c.includes('tech') || c.includes('auto')) return 'a faceted circuit lattice and orbiting nodes'
  return 'an octagonal seal inside a laurel wreath'
}

/**
 * URL Pollinations déterministe pour un item. Même clé → même image, indéfiniment
 * (Pollinations met en cache par URL).
 *
 * ⚠️ NON utilisée au rendu des listes : une génération à froid prend ~45 s (mesuré).
 * Réservée aux scripts de pré-génération (`scripts/gen-category-art.sh`) et à un éventuel
 * enrichissement hors chemin critique. La vignette affichée est le sigil SVG local.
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

// ── Sigil : l'emblème unique par item ──────────────────────────────────────────

export const MOTIFS = ['burst', 'hex', 'orbit', 'diamond', 'arcs', 'bars', 'chevron', 'lattice'] as const
export type Motif = (typeof MOTIFS)[number]

export type Sigil = {
  motif: Motif
  /** Rotation en degrés, multiple de 15 pour rester « dessiné » et non bancal. */
  rot: number
  /** Échelle du motif dans la viewBox 100×100. */
  scale: number
  strokeW: number
  /** Nombre de branches / anneaux / barres selon le motif. */
  count: number
  /** Anneau de cadrage présent ou non — casse la monotonie du « cercle doré ». */
  ring: boolean
  /** Décalage de la teinte du dégradé or (0 = or clair en haut, 1 = inversé). */
  flip: boolean
}

/**
 * Emblème déterministe pour une clé (id ou slug de l'item).
 *
 * Espace de combinaisons : 8 motifs × 24 rotations × 5 comptes × 2 anneaux × 2 flips ≈ 3 840,
 * avant l'échelle continue. Deux items voisins d'une même page se ressemblent très rarement.
 */
export function sigilFor(seedKey: string): Sigil {
  const rnd = rngFrom(hash32(seedKey))
  const motif = MOTIFS[Math.floor(rnd() * MOTIFS.length)]
  return {
    motif,
    rot: Math.floor(rnd() * 24) * 15,
    scale: 0.82 + rnd() * 0.3,
    strokeW: 1.4 + rnd() * 1.6,
    count: 4 + Math.floor(rnd() * 5), // 4..8
    ring: rnd() > 0.45,
    flip: rnd() > 0.5,
  }
}

/** Index de variante de tuile de fond pour cette clé (voir categoryArt). */
export function artVariant(seedKey: string, variants: number): number {
  if (variants <= 1) return 0
  // Bit-mix distinct de celui de sigilFor : la tuile ne doit pas corréler avec le motif.
  return hash32(`bg:${seedKey}`) % variants
}

/** Initiales affichées au centre des vignettes carrées (podcasts). */
export function initialsOf(title?: string | null): string {
  if (!title) return 'MV'
  const words = title.split(/\s+/).filter(Boolean)
  const letters = words.map(w => w[0]).join('')
  return (letters.slice(0, 2) || title[0] || 'MV').toUpperCase()
}
