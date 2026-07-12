/**
 * Reprise de lecture — « où je m'étais arrêté ».
 *
 * Trois calculs purs, extraits de `app/(tabs)/index.tsx` et `app/lesson/[id].tsx` où ils
 * vivaient inline et n'étaient donc vérifiables qu'en lançant l'app sur un téléphone.
 * Chacun garde un défaut RÉEL, invisible en revue de code :
 *
 * 1. **`parseServerDate` — la date qui dérive du fuseau.** Le serveur (SQLite) sérialise
 *    « 2026-07-09 12:00:00 » : de l'UTC, mais sans le « Z ». `new Date(...)` sur cette forme
 *    lit une heure LOCALE. Depuis Londres en été (BST, +1) la carte « Continuer » annonçait
 *    donc « il y a 1 h » sur une leçon fermée à l'instant ; depuis New York (−4), un futur
 *    de 4 h, et `Math.floor(diff/60000)` d'un nombre négatif tombe sur « il y a -240 min ».
 *
 * 2. **`scrollPct` — le rebond qui recule.** `contentOffset.y` devient NÉGATIF quand on tire
 *    la page au-delà de son bord (bounce iOS). Sans borne basse, on persistait un pourcentage
 *    négatif ; le repli `span <= 0` valait aussi `100 %` sur une leçon plus courte que l'écran
 *    qu'on venait à peine d'ouvrir.
 *
 * 3. **`restoreScrollY` — la restauration qui saute pour rien.** Restaurer 2 % arrache la page
 *    sous le doigt au chargement pour gagner quelques pixels ; et sur un contenu tenant dans
 *    l'écran il n'y a rien à restaurer du tout.
 *
 * Vérifiés par `scripts/test-resume-position.mjs` (relancé sous un fuseau ≠ UTC : sous UTC,
 * le bug n°1 est invisible).
 */

/** En deçà, l'écart contenu/écran ne mérite pas d'être traité comme une course. */
export const MIN_SCROLL_SPAN = 20

/** En deçà, restaurer coûte plus (page qui saute) que ça ne rapporte. */
export const MIN_RESTORE_PCT = 3

export type ScrollBox = {
  /** Décalage vertical courant (px). Peut être négatif : rebond. */
  offsetY: number
  /** Hauteur totale du contenu (px). */
  contentH: number
  /** Hauteur visible de la fenêtre de défilement (px). */
  layoutH: number
}

/**
 * Horodatage serveur → millisecondes epoch, ou `null` si la date est absente/illisible.
 *
 * « 2026-07-09 12:00:00 » (SQLite, UTC implicite) est lu comme de l'UTC. Toute forme portant
 * déjà un fuseau (« …Z », « …+02:00 ») est laissée telle quelle.
 */
export function parseServerDate(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null
  const brut = iso.trim()
  if (!brut) return null
  const naif = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(brut)
  const ms = new Date(naif ? `${brut.replace(' ', 'T')}Z` : brut).getTime()
  return Number.isFinite(ms) ? ms : null
}

/** Pourcentage lu (0..100) de la position de défilement. Borné aux deux bouts. */
export function scrollPct(box: ScrollBox): number {
  const { offsetY, contentH, layoutH } = box
  if (!Number.isFinite(offsetY) || !Number.isFinite(contentH) || !Number.isFinite(layoutH)) return 0
  const span = contentH - layoutH
  // Contenu plus court que l'écran : il est vu en entier, donc lu à 100 %. Mais un contenu
  // pas encore MESURÉ (hauteurs à 0) n'est pas un contenu court — il n'a rien montré.
  if (span <= MIN_SCROLL_SPAN) return contentH > 0 && layoutH > 0 ? 100 : 0
  return Math.max(0, Math.min(100, (offsetY / span) * 100))
}

/** Pourcentage prêt à être persisté : entier, borné 0..100. */
export function clampPct(pct: number): number {
  if (!Number.isFinite(pct)) return 0
  return Math.max(0, Math.min(100, Math.round(pct)))
}

/**
 * Ordonnée à restaurer, ou `null` s'il ne faut PAS bouger la page (contenu court, position
 * quasi au début, hauteurs non mesurées).
 */
export function restoreScrollY(savedPct: number, box: Omit<ScrollBox, 'offsetY'>): number | null {
  const { contentH, layoutH } = box
  if (!Number.isFinite(savedPct) || savedPct <= MIN_RESTORE_PCT) return null
  if (!Number.isFinite(contentH) || !Number.isFinite(layoutH)) return null
  const span = contentH - layoutH
  if (span <= MIN_SCROLL_SPAN) return null
  return (Math.min(100, savedPct) / 100) * span
}
