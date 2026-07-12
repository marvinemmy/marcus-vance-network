/**
 * links.ts — URLs publiques ouvertes depuis l'app (Linking.openURL).
 *
 * Source UNIQUE : ces adresses étaient dupliquées dans onboarding.tsx et login.tsx.
 * Une seule d'entre elles bougeait à la fois, l'autre pointait à côté.
 *
 * Toujours le domaine `www` : `marcusvance.com/signup` répond 307 vers
 * `www.marcusvance.com/signup`. Le saut est invisible dans un navigateur, mais il
 * coûte un aller-retour réseau au moment le plus fragile du parcours (le nouvel
 * utilisateur vient de quitter l'app).
 */
import { Platform } from 'react-native'

/**
 * Création de compte sur le site — REPLI UNIQUEMENT, plus la voie normale.
 *
 * L'app crée désormais le compte elle-même : `app/(auth)/signup.tsx` → `db.auth.signUp()`
 * → `POST /auth/register`. Ce lien ne sert plus qu'à UN cas : le serveur a armé Turnstile
 * (`/auth/signup-config` → `captcha_required: true`) et l'app native ne sait pas résoudre
 * un défi navigateur. On l'emmène alors finir sur le site plutôt que de le laisser buter
 * sur un 403.
 *
 * Les deux raisons qui justifiaient ici l'éjection systématique étaient FAUSSES :
 *   1. « la page web capte l'attribution » → l'app la porte elle-même dans le corps de
 *      la requête (`RegisterRequest.attribution`), avec les mêmes `utm_*` ;
 *   2. « la page web impose la question de sécurité, un signup in-app fabriquerait des
 *      comptes irrécupérables » → la page web la marque « optional » et le serveur la
 *      traite en best-effort. Le web produisait déjà les comptes irrécupérables qu'on
 *      redoutait. L'écran in-app, lui, l'EXIGE.
 */
export const SIGNUP_URL = 'https://www.marcusvance.com/signup'

/** Site vitrine. PAS l'onboarding : depuis le login, on ne reboucle pas sur le carrousel. */
export const SITE_URL = 'https://www.marcusvance.com'

/**
 * Lien d'inscription attribué à l'app. La page de signup lit `utm_source/medium/campaign`
 * dans l'URL et les enregistre avec le compte ; sans eux, un inscrit venu de l'app est
 * compté comme trafic direct et l'écran qui l'a converti reste inconnu.
 *
 * Query construite à la main : `URLSearchParams` n'est qu'un polyfill partiel sous React
 * Native (son `toString()` n'est pas garanti).
 */
export function signupUrl(screen: 'onboarding' | 'login'): string {
  const params: Record<string, string> = {
    utm_source: 'app',
    utm_medium: Platform.OS,
    utm_campaign: screen,
  }
  const query = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return `${SIGNUP_URL}?${query}`
}
