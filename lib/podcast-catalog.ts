/**
 * Catalogue podcasts — regroupement en séries, catégories, filtrage.
 *
 * Extrait de `app/(tabs)/podcasts.tsx`, où cette logique vivait inline et n'était donc
 * testable qu'en lançant l'app. Les invariants ci-dessous sont vérifiés par
 * `scripts/test-podcasts-screen.mjs` contre le catalogue RÉEL (`podcasts.json`).
 *
 * Le bug d'origine : l'écran affichait 7 puces de catégorie codées en dur
 * (business, marketing, technology, mindset, productivity, wellness) alors que le
 * catalogue en publie 17 — « AI & Tech » (14 épisodes), « Content » (10), « Branding »,
 * « Automation », « Cybersecurity », « Leadership », « Copywriting » n'avaient aucune
 * puce. Pire, la casse est incohérente en base (`business` ×46 ET `Business` ×23) :
 * les catégories doivent être canonisées, sinon la même catégorie compte deux fois.
 *
 * Les puces sont donc DÉRIVÉES des données, plus déclarées à la main.
 */

export type CatalogEpisode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  category: string | null
  min_contribution: number | null
  credit_cost?: number
  is_accessible?: boolean
  artwork_url?: string | null
  thumbnail_url?: string | null
}

export type Series = {
  title: string
  category: string | null
  episodes: CatalogEpisode[]
  freeCount: number
  lockedCount: number
  unlockCost: number
  totalDurationSec: number
  artworkUrl: string | null
}

export type CategoryChip = {
  key: string
  label: string
  count: number
}

/**
 * Clé de la puce « toutes les catégories ».
 *
 * Volontairement impossible à produire depuis une donnée (`catKey` minuscule et trim,
 * mais ne produit jamais d'underscores encadrants) : une catégorie réellement nommée
 * « All » ne peut donc pas se confondre avec le filtre neutre.
 */
export const ALL_CAT = '__all__'

/** Canonise une catégorie pour comparaison/regroupement. `null` → `''`. */
export function catKey(category: string | null | undefined): string {
  return (category ?? '').trim().toLowerCase()
}

/** Coût de déblocage d'un épisode, quelle que soit la source (API GCP ou CDN). */
function episodeCost(e: CatalogEpisode): number {
  return e.credit_cost ?? e.min_contribution ?? 0
}

function isFree(e: CatalogEpisode): boolean {
  return episodeCost(e) === 0 || e.is_accessible === true
}

export function groupBySeries(episodes: CatalogEpisode[]): Series[] {
  const map = new Map<string, CatalogEpisode[]>()
  for (const ep of episodes) {
    const key = ep.series_title || 'Sans titre'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(ep)
  }

  const seriesList: Series[] = []
  map.forEach((eps, title) => {
    const sorted = [...eps].sort((a, b) => a.episode_number - b.episode_number)
    const freeCount = sorted.filter(isFree).length
    // `credit_cost` peut manquer côté CDN : on retombe sur `min_contribution` plutôt que
    // sur 0, qui masquerait la pastille « verrouillé » d'une série pourtant payante.
    const firstLocked = sorted.find(e => !isFree(e))
    const unlockCost = firstLocked ? episodeCost(firstLocked) : 0
    const artworkUrl = sorted.find(e => e.artwork_url ?? e.thumbnail_url)?.artwork_url
      ?? sorted.find(e => e.thumbnail_url)?.thumbnail_url
      ?? null
    const totalDurationSec = sorted.reduce((sum, e) => sum + (e.duration_sec ?? 0), 0)
    seriesList.push({
      title,
      category: sorted[0]?.category ?? null,
      episodes: sorted,
      freeCount,
      lockedCount: sorted.length - freeCount,
      unlockCost,
      totalDurationSec,
      artworkUrl,
    })
  })

  return seriesList.sort((a, b) => a.title.localeCompare(b.title))
}

/**
 * Puces de catégorie dérivées des séries présentes, triées par nombre de séries.
 *
 * Le libellé retenu est l'orthographe la plus fréquente dans les données (`business`
 * ×46 l'emporte sur `Business` ×23) ; la puce l'affiche en capitales de toute façon,
 * mais le libellé sert aussi de `accessibilityLabel`.
 */
export function buildCategories(series: Series[]): CategoryChip[] {
  const groups = new Map<string, { count: number; labels: Map<string, number> }>()
  for (const s of series) {
    const key = catKey(s.category)
    if (!key) continue
    let g = groups.get(key)
    if (!g) { g = { count: 0, labels: new Map() }; groups.set(key, g) }
    g.count++
    const raw = (s.category ?? '').trim()
    g.labels.set(raw, (g.labels.get(raw) ?? 0) + 1)
  }

  const chips: CategoryChip[] = []
  groups.forEach((g, key) => {
    let label = key
    let best = -1
    g.labels.forEach((n, raw) => { if (n > best) { best = n; label = raw } })
    chips.push({ key, label, count: g.count })
  })

  return chips.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

/**
 * Filtre restauré depuis le stockage → filtre réellement applicable.
 *
 * Sans ce garde-fou, une catégorie sauvegardée puis disparue du catalogue laissait
 * l'écran VIDE : sa puce n'était pas rendue (aucune série), donc aucune puce n'était
 * active, et l'utilisateur n'avait aucun moyen de comprendre ni de revenir.
 */
export function resolveActiveCat(saved: string | null | undefined, chips: CategoryChip[]): string {
  if (!saved || saved === ALL_CAT) return ALL_CAT
  return chips.some(c => c.key === saved) ? saved : ALL_CAT
}

export function filterSeries(series: Series[], activeCat: string): Series[] {
  if (activeCat === ALL_CAT) return series
  return series.filter(s => catKey(s.category) === activeCat)
}

export function fmtDuration(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return ''
  const m = Math.floor(sec / 60)
  if (m < 1) return '< 1 min'
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`
}
