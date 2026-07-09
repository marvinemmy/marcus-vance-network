/**
 * coach-access.ts — QUI a le droit de parler aux 8 coachs IA.
 *
 * MIROIR EXACT de `_PAID_COACH_PLANS` (server/app_routers/profiles_router.py). Le serveur
 * fait autorité (`GET /api/coach/status` → `paid`) ; cette liste ne sert que de repli quand
 * l'appel échoue. Elle vivait dupliquée dans les deux écrans coaching, avec deux valeurs
 * DIFFÉRENTES : l'écran détail ouvrait le coach aux comptes 'unlimited' et le refusait aux
 * comptes 'premium', l'onglet faisait l'inverse. Un abonné voyait donc « réservé aux
 * abonnés », et un acheteur du catalogue à vie se faisait promettre un coach que le serveur
 * lui refusait ensuite. Une seule liste, un seul contrat.
 *
 * 'unlimited' (299 $ à vie) achète le CATALOGUE (cours + podcasts), pas le coach : chaque
 * message est un appel LLM facturé, un paiement unique ne peut pas financer une inférence
 * perpétuelle. Le coaching reste un abonnement mensuel — et il ouvre aussi la communauté.
 */
export const PAID_COACH_PLANS = ['coaching', 'coaching_community', 'bundle', 'premium'] as const

/** Repli hors-ligne : ce plan ouvre-t-il le coach ? Préférer `/api/coach/status`.paid. */
export function planUnlocksCoach(plan?: string | null): boolean {
  return (PAID_COACH_PLANS as readonly string[]).includes(plan ?? '')
}

/** État d'accès au coach, tel que renvoyé par `GET /api/coach/status`. */
export type CoachAccess = {
  paid: boolean
  /** Messages gratuits restants. `null` = illimité (payant) ou inconnu. */
  remaining: number | null
  limit: number
}

/** Repli utilisé quand `/api/coach/status` échoue : mieux vaut proposer l'essai que bloquer. */
export const COACH_ACCESS_FALLBACK: CoachAccess = { paid: false, remaining: null, limit: 3 }

/** Normalise la réponse serveur en `CoachAccess` (tolère les champs absents). */
export function parseCoachStatus(st: any): CoachAccess {
  return {
    paid: !!st?.paid || planUnlocksCoach(st?.plan),
    remaining: typeof st?.trial_remaining === 'number' ? st.trial_remaining : null,
    limit: typeof st?.trial_limit === 'number' ? st.trial_limit : 3,
  }
}

/**
 * Essai épuisé = compte gratuit dont il ne reste aucun message.
 * `remaining === null` (inconnu) ne compte PAS comme épuisé : on laisse tenter.
 */
export function isTrialExhausted(a: CoachAccess | null): boolean {
  return !!a && !a.paid && a.remaining !== null && a.remaining <= 0
}
