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
 * Création de compte : email + mot de passe + QUESTION DE SÉCURITÉ, sur le site.
 *
 * Pourquoi l'app ne crée pas le compte elle-même, alors que `api-client.auth.signUp`
 * existe : la page web capte l'attribution publicitaire (utm_*, referrer, landing) au
 * moment de l'inscription, et impose la question de sécurité. Sans cette question, le
 * compte ne peut JAMAIS réinitialiser son mot de passe — il n'y a pas d'email transactionnel
 * (cf. `forgot-password.tsx`, qui renvoie vers le support dans ce cas). Un signup in-app
 * qui rendrait la question facultative fabriquerait des comptes irrécupérables.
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
