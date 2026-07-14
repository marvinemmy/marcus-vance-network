/**
 * Stripe payment utilities
 * Pré-remplit le billing depuis le profil utilisateur
 * Supporte Google Pay nativement via @stripe/stripe-react-native
 */
import { useStripe } from '@stripe/stripe-react-native'
import { api } from './api-client'
import { trackFunnelEvent, trackPurchaseComplete } from './analytics'
import { enqueueConfirm, flushPendingConfirms } from './pendingPurchases'

export const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ''

/**
 * L'app peut-elle réellement encaisser ?
 *
 * Un APK est sorti avec cette clé VIDE (le workflow de build ne la passait pas) : le SDK
 * Stripe était embarqué, les écrans de paiement présents, la route serveur en place — mais
 * `StripeProvider` recevait `''`, donc la feuille de paiement ne s'ouvrait jamais. Côté
 * utilisateur : « pas de page de paiement », sans le moindre message. Une clé manquante ne
 * doit pas produire un bouton mort : elle doit se DIRE.
 */
export const PAYMENT_CONFIGURED = /^pk_(live|test)_[A-Za-z0-9]{20,}/.test(STRIPE_PUBLISHABLE_KEY)

if (!PAYMENT_CONFIGURED) {
  // Visible dans `adb logcat` dès le démarrage : la panne se diagnostique sans démonter l'APK.
  console.error(
    '[stripe] EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY absente ou invalide — ' +
    'AUCUN paiement ne sera possible dans cette build.'
  )
}

export type StripeProduct =
  | { type: 'gems'; lot_index: number; gems: number; price_usd: number }
  | { type: 'unlimited'; price_usd: number }
  | { type: 'subscription'; plan_key: string; price_usd: number; lot_index?: number; gems?: number; label?: string }
  // Panier de ressources : 1 $ pièce, 5 minimum. On n'envoie QUE les identifiants — le
  // serveur relit chaque prix en base et calcule le montant. Un prix envoyé par l'app
  // serait un prix choisi par l'acheteur.
  | { type: 'basket'; item_ids: string[]; price_usd: number }

/** Hook — retourne une fonction `buyWithStripe(product, profile)` */
export function useStripePurchase() {
  const { initPaymentSheet, presentPaymentSheet } = useStripe()

  async function buyWithStripe(
    product: StripeProduct,
    profile: { id?: string | null; first_name?: string | null; last_name?: string | null; email?: string | null } = {}
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      // Échec EXPLICITE plutôt qu'un écran qui ne fait rien : sans clé publiable, le SDK ne
      // peut pas ouvrir de feuille de paiement, et l'utilisateur mérite de savoir pourquoi.
      if (!PAYMENT_CONFIGURED) {
        return { ok: false, error: 'Paiement indisponible dans cette version de l’app (configuration manquante).' }
      }

      // Funnel: intention d'achat
      const userId = profile.id ?? ''
      // Identifiant produit correct selon le type d'achat
      const productKey =
        product.type === 'gems'         ? `gems_${product.gems}`
        : product.type === 'subscription' ? `subscription_${product.plan_key}`
        : product.type === 'basket'       ? `basket_${product.item_ids.length}`
        : product.type   // 'unlimited'
      await trackFunnelEvent(userId, `${product.type}_tap_buy`, {
        product_type: productKey,
        price_usd: product.price_usd,
      })

      // 1. Créer le PaymentIntent côté serveur
      const intentRes = await api('/api/stripe/create-intent', {
        method: 'POST',
        body: JSON.stringify({
          product_type: product.type,
          ...(product.type === 'gems' ? { lot_index: product.lot_index } : {}),
          // Sans plan_key, le serveur ne sait pas quel abonnement facturer (coaching $18.99/mois
          // ou unlimited $299 à vie) → prix débité indéterminé. On propage la clé de plan.
          ...(product.type === 'subscription' ? { plan_key: product.plan_key } : {}),
          ...(product.type === 'basket' ? { item_ids: product.item_ids } : {}),
        }),
      })

      if (!intentRes?.client_secret) {
        return { ok: false, error: 'Impossible d\'initialiser le paiement. Veuillez réessayer.' }
      }
      const { client_secret, ephemeral_key, customer_id } = intentRes

      // 2. Initialiser le Payment Sheet
      const { error: initError } = await initPaymentSheet({
        merchantDisplayName: 'Marcus Vance Network',
        paymentIntentClientSecret: client_secret,
        ...(ephemeral_key && customer_id
          ? { customerId: customer_id, customerEphemeralKeySecret: ephemeral_key }
          : {}),
        defaultBillingDetails: {
          name: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || undefined,
          email: profile.email ?? undefined,
        },
        googlePay: {
          merchantCountryCode: 'US',
          currencyCode: 'USD',
          testEnv: false,
        },
        applePay: {
          merchantCountryCode: 'US',
        },
        allowsDelayedPaymentMethods: false,
      })

      if (initError) return { ok: false, error: initError.message }

      // 3. Présenter le Payment Sheet
      const { error: presentError } = await presentPaymentSheet()
      if (presentError) {
        if (presentError?.code === 'Canceled') return { ok: false, error: 'cancelled' }
        return { ok: false, error: presentError?.message ?? 'Erreur de paiement' }
      }

      // 4. Confirmer côté serveur (accorder gems/unlimited) — idempotent via payment_intent_id
      // Extract pi_xxx from "pi_xxx_secret_yyy"
      const paymentIntentId = client_secret.split('_secret_')[0]
      // Le paiement A RÉUSSI. On persiste l'intention de confirmation AVANT de la
      // tenter : si le confirm échoue (réseau/app tuée), la file la rejouera au
      // prochain lancement — l'utilisateur ne perd jamais ses gems.
      const confirmPayload = {
        payment_intent_id: paymentIntentId,
        product_type: product.type,
        ...(product.type === 'gems' ? { lot_index: product.lot_index } : {}),
        ...(product.type === 'subscription' ? { plan_key: product.plan_key } : {}),
      }
      await enqueueConfirm(confirmPayload)
      // Tente immédiatement (et vide d'éventuelles confirmations en attente).
      await flushPendingConfirms()

      // Tracking achat complété
      await trackPurchaseComplete(userId, productKey, product.price_usd)

      // Le paiement ayant réussi, on renvoie toujours ok:true : le crédit est
      // garanti (webhook serveur + rejeu de la file), même si ce confirm-ci a
      // échoué pour cause réseau.
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message ?? 'Erreur de paiement' }
    }
  }

  return { buyWithStripe }
}
