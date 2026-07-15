/**
 * langResolve.ts — règle UNIQUE de résolution de la langue, pré- ET post-login.
 *
 * Le flux avant connexion (carrousel d'onboarding, écran de connexion) et le flux
 * après connexion doivent parler la MÊME langue. Un nouvel utilisateur ne doit
 * jamais voir l'anglais puis basculer en français une fois connecté.
 *
 * Priorité :
 *   1. Choix EXPLICITE de l'utilisateur (sélecteur de langue).
 *   2. Langue du COMPTE, si elle a déjà été définie.
 *   3. Langue de l'APPAREIL.
 *   4. Défaut produit : français.
 *
 * Le piège historique : la langue auto-détectée était persistée exactement comme un
 * choix explicite, et le compte naissait avec `language='fr'` en base. Un appareil
 * anglais affichait donc l'onboarding en anglais, puis le compte imposait le français
 * juste après la connexion. Les deux causes sont traitées : l'auto-détection n'est
 * plus confondue avec un choix (`source`), et un compte sans langue est ENSEMENCÉ
 * avec celle déjà affichée avant la connexion plutôt que d'en imposer une.
 *
 * Ce module est PUR (aucun import, ni react-native ni les 10 000 lignes de `i18n.ts`)
 * pour rester compilable et testable hors device — voir `scripts/test-lang-resolution.mjs`.
 * C'est lui qui porte la liste des langues ; `i18n.ts` la ré-exporte.
 */

export type Lang = 'fr' | 'en' | 'es' | 'it' | 'pt' | 'ru' | 'de' | 'zh' | 'hi' | 'ar' | 'id' | 'ja' | 'tr'

export const SUPPORTED_LANGS: Lang[] = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']

// Langue par défaut = ANGLAIS (décision Marvin 2026-07-15 : « l'app n'est absolument pas
// française, la langue par défaut est l'anglais »). C'est le repli quand l'appareil ne
// rapporte aucune locale exploitable et que l'utilisateur n'a jamais choisi.
export const DEFAULT_LANG: Lang = 'en'

/** `fr_FR`, `en-GB`, `PT-br` → `fr` / `en` / `pt`. `null` si non supportée. */
export function normalizeLang(raw?: string | null): Lang | null {
  if (!raw) return null
  const code = String(raw).replace(/_/g, '-').split('-')[0].trim().toLowerCase()
  return (SUPPORTED_LANGS as readonly string[]).includes(code) ? (code as Lang) : null
}

/** Première locale supportée parmi les candidates de l'appareil, sinon `null`. */
export function pickDeviceLang(candidates: ReadonlyArray<string | null | undefined>): Lang | null {
  for (const candidate of candidates) {
    const lang = normalizeLang(candidate)
    if (lang) return lang
  }
  return null
}

/** `'user'` = l'utilisateur a choisi lui-même ; `'auto'` = déduit de l'appareil. */
export type LangSource = 'user' | 'auto'

export type BootInput = {
  /** Dernière langue effective mise en cache. */
  storedLang?: string | null
  /** Provenance de `storedLang`. Seul `'user'` fait autorité. */
  storedSource?: LangSource | null
  /** Locales rapportées par l'appareil, de la plus fiable à la moins fiable. */
  deviceCandidates: ReadonlyArray<string | null | undefined>
}

/** Langue à afficher au démarrage — avant toute connaissance du compte. */
export function resolveBootLang(input: BootInput): { lang: Lang; source: LangSource } {
  const stored = normalizeLang(input.storedLang)
  if (stored && input.storedSource === 'user') return { lang: stored, source: 'user' }
  // Pas de choix explicite : l'appareil décide. On ne retombe sur le cache que si
  // l'appareil ne rapporte aucune locale exploitable.
  const device = pickDeviceLang(input.deviceCandidates)
  return { lang: device ?? stored ?? DEFAULT_LANG, source: 'auto' }
}

export type LoginInput = {
  /** Langue actuellement affichée (celle du pre-login). */
  currentLang: Lang
  /** Un choix explicite reste à pousser vers le compte (PATCH non encore confirmé). */
  pendingPush: boolean
  /** `profiles.language` — `null`/`''` quand l'utilisateur n'a jamais choisi. */
  accountLang?: string | null
}

export type LoginDecision = {
  /** Langue à afficher après connexion. */
  lang: Lang
  /** Langue à écrire sur le compte, ou `null` si rien à faire. */
  pushToAccount: Lang | null
  /** Le choix en attente est résolu : on peut retirer le drapeau. */
  clearPending: boolean
}

/**
 * Langue après connexion. Ne bascule JAMAIS vers une langue que l'utilisateur n'a
 * pas choisie : un compte sans langue hérite de celle du pre-login.
 */
export function resolveLoginLang(input: LoginInput): LoginDecision {
  const account = normalizeLang(input.accountLang)

  // Choix explicite pas encore synchronisé : il gagne, on l'écrit sur le compte.
  if (input.pendingPush) {
    return {
      lang: input.currentLang,
      pushToAccount: account === input.currentLang ? null : input.currentLang,
      clearPending: true,
    }
  }

  // Le compte fait autorité dès qu'une langue y est réellement définie (l'utilisateur
  // l'a choisie ici ou sur un autre appareil).
  if (account) return { lang: account, pushToAccount: null, clearPending: false }

  // Compte neuf, langue jamais définie : on l'ensemence avec celle déjà affichée avant
  // la connexion. C'est ce qui supprime la bascule anglais → français.
  return { lang: input.currentLang, pushToAccount: input.currentLang, clearPending: false }
}
