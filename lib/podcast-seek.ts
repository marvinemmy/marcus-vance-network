/**
 * Barre de progression du lecteur — conversion toucher → seconde.
 *
 * Deux bugs vivaient dans le `PanResponder` de `app/podcast/[id].tsx` :
 *
 * 1. **Décalage systématique de 28 px.** `gestureState.x0` / `moveX` sont des coordonnées
 *    ABSOLUES à l'écran, mais elles étaient divisées par la largeur de la barre
 *    (`SCREEN_W - 56`), comme si l'origine était le bord gauche de la barre. Or la barre
 *    est peinte à `paddingHorizontal: 28`. Toucher son extrémité gauche renvoyait donc
 *    ~8 % au lieu de 0 %, et ses 28 derniers pixels étaient tous « la fin ».
 *    → On passe une abscisse RELATIVE à la barre (`nativeEvent.locationX` à la prise,
 *      puis `startX + (moveX - x0)` pendant le glissé, `locationX` n'étant fiable qu'à
 *      la prise du responder).
 *
 * 2. **Seek sur la mauvaise piste.** `player` est global (mini-lecteur). En écoutant
 *    l'épisode A puis en ouvrant la fiche de l'épisode B, `isCurrentTrack` est faux —
 *    mais glisser sur la barre de B appelait quand même `player.seekTo()`, qui déplaçait
 *    l'audio de A, en cours de lecture, dans le dos de l'utilisateur.
 *    → `seekTargetSec` renvoie `null` quand la piste n'est pas chargée ; l'appelant
 *      n'appelle `seekTo` que sur un nombre.
 */

export type SeekContext = {
  /** Abscisse du doigt, RELATIVE au bord gauche de la barre (px). */
  x: number
  /** Largeur peinte de la barre (px). */
  barWidth: number
  /** Durée de la piste chargée (s). */
  durationSec: number
  /** Borne haute atteignable (s) — la limite d'aperçu, sinon la durée. */
  maxSec: number
  /** La barre pilote-t-elle bien la piste actuellement chargée dans le lecteur ? */
  isCurrentTrack: boolean
}

/** Fraction 0..1 de la barre sous le doigt. */
export function seekFraction(x: number, barWidth: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(barWidth) || barWidth <= 0) return 0
  return Math.max(0, Math.min(1, x / barWidth))
}

/**
 * Seconde visée, ou `null` si le geste ne doit RIEN déplacer (piste non chargée,
 * durée inconnue, barre non mesurée).
 */
export function seekTargetSec(ctx: SeekContext): number | null {
  const { x, barWidth, durationSec, maxSec, isCurrentTrack } = ctx
  if (!isCurrentTrack) return null
  if (!Number.isFinite(durationSec) || durationSec <= 0) return null
  if (!Number.isFinite(barWidth) || barWidth <= 0) return null
  const bound = Math.max(0, Math.min(maxSec, durationSec))
  return Math.max(0, Math.min(bound, seekFraction(x, barWidth) * durationSec))
}
