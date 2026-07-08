// Échelons de rang MEMBRE (statut d'apprentissage, distinct de la Ligue XP hebdo et du
// tier P2P). Progression VOLONTAIREMENT exigeante — atteindre le sommet est dur.
// Icônes du set or/noir maison (lib/Icon.tsx), jamais d'emoji, pour rester dans l'identité.
//
// 🟤 Nouveau → 🥈 Membre → 🥇 Contributeur → 💠 Mentor → 👑 VIP/Élite
// (les libellés sont volontairement en dur : ce sont des noms de statut de marque, pas
//  du contenu applicatif traduit — cf. league.tsx qui fixe aussi ses noms de paliers.)
import type { IconName } from './Icon'

export type MemberTier = {
  key: string
  label: string
  icon: IconName
  /** Leçons complétées requises pour atteindre ce palier. */
  min: number
}

// Seuils élevés : le sommet (VIP/Élite) demande 150 leçons terminées → réservé aux plus assidus.
export const MEMBER_LADDER: readonly MemberTier[] = [
  { key: 'nouveau',      label: 'Nouveau',      icon: 'sprout',  min: 0 },
  { key: 'membre',       label: 'Membre',       icon: 'medal',   min: 5 },
  { key: 'contributeur', label: 'Contributeur', icon: 'rosette', min: 20 },
  { key: 'mentor',       label: 'Mentor',       icon: 'diamond', min: 60 },
  { key: 'vip',          label: 'VIP · Élite',  icon: 'crown',   min: 150 },
] as const

export type MemberRank = MemberTier & {
  index: number
  isMax: boolean
  next: { label: string; at: number; remaining: number } | null
  /** Progression 0→1 vers le palier suivant (1 si sommet). */
  progress: number
}

/** Rang membre dérivé du nombre RÉEL de leçons terminées (aucun chiffre fabriqué). */
export function memberRank(lessonsCompleted: number): MemberRank {
  const n = Math.max(0, Math.floor(lessonsCompleted || 0))
  let i = 0
  for (let k = 0; k < MEMBER_LADDER.length; k++) {
    if (n >= MEMBER_LADDER[k].min) i = k
  }
  const cur = MEMBER_LADDER[i]
  const nxt = MEMBER_LADDER[i + 1] ?? null
  const span = nxt ? nxt.min - cur.min : 1
  return {
    ...cur,
    index: i,
    isMax: !nxt,
    next: nxt ? { label: nxt.label, at: nxt.min, remaining: Math.max(0, nxt.min - n) } : null,
    progress: nxt ? Math.min(1, Math.max(0, (n - cur.min) / span)) : 1,
  }
}
