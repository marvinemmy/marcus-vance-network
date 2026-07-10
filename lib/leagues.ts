/**
 * Table des ligues — source unique côté app.
 *
 * Miroir EXACT de `server/db/schema.py` (`_seed_leagues_and_badges`, liste `LEAGUES`).
 * Le backend en seede **six** ; `(tabs)/profile.tsx` n'en connaissait que cinq et
 * retombait sur `?? LEAGUE_META[1]` : le joueur du rang le plus haut (Obsidian, level 6)
 * se voyait annoncer « Bronze », en couleur bronze, avec la vignette du bronze.
 *
 * Toute ligue ajoutée au seed doit l'être ici — `scripts/test-profile-screen.mjs`
 * refuse un `level` sans nom, sans couleur, ou sans libellé traduit.
 */

export type League = {
  /** `leagues.level` en DB — c'est ce que renvoie `/api/profile/xp` (`league_level`). */
  level: number
  /** `leagues.name` en DB. Sert aussi de suffixe à la clé i18n : `league${name}`. */
  name: string
  icon: string
  /** `leagues.color` en DB. */
  color: string
}

export const LEAGUES: readonly League[] = [
  { level: 1, name: 'Bronze',   icon: '🥉', color: '#CD7F32' },
  { level: 2, name: 'Silver',   icon: '🥈', color: '#A8A9AD' },
  { level: 3, name: 'Gold',     icon: '🥇', color: '#FFD700' },
  { level: 4, name: 'Platinum', icon: '💎', color: '#E5E4E2' },
  { level: 5, name: 'Diamond',  icon: '💠', color: '#B9F2FF' },
  { level: 6, name: 'Obsidian', icon: '🔮', color: '#9B30FF' },
]

export const MIN_LEAGUE_LEVEL = LEAGUES[0].level
export const MAX_LEAGUE_LEVEL = LEAGUES[LEAGUES.length - 1].level

/**
 * Un niveau hors table est **borné**, jamais rabattu sur Bronze : si le backend gagne
 * un 7ᵉ palier avant l'app, mieux vaut afficher le plus haut rang connu que dégrader
 * silencieusement le joueur au plus bas. `NaN`/absent ⇒ Bronze (défaut du backend).
 */
export function leagueByLevel(level: number | null | undefined): League {
  const n = Number(level)
  if (!Number.isFinite(n)) return LEAGUES[0]
  const clamped = Math.min(MAX_LEAGUE_LEVEL, Math.max(MIN_LEAGUE_LEVEL, Math.round(n)))
  return LEAGUES.find(l => l.level === clamped) ?? LEAGUES[0]
}

/** Clé i18n du libellé de la ligue (`leagueBronze`… `leagueObsidian`). */
export function leagueLabelKey(league: League): string {
  return `league${league.name}`
}
