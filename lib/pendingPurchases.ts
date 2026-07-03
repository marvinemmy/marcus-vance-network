/**
 * File PERSISTÉE de confirmations Stripe à rejouer.
 *
 * Problème résolu : après un paiement RÉUSSI (Payment Sheet OK), l'appel
 * `/api/stripe/confirm` qui crédite les gems/unlimited pouvait échouer (réseau
 * coupé juste après le paiement, app tuée) → l'utilisateur a payé sans rien
 * recevoir côté client. On persiste donc l'intention de confirmation sur le FS
 * et on la rejoue jusqu'au succès (au retour d'un `confirm`, au prochain
 * lancement de l'app). Le webhook serveur reste la source de vérité ; ce rejeu
 * n'est qu'un accélérateur côté client, mais il garantit qu'on n'abandonne
 * jamais une confirmation.
 */
import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'

export type ConfirmPayload = {
  payment_intent_id: string
  product_type: string
  lot_index?: number
}

const FILE = (FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? '') + 'pending_confirms.json'

let _lock: Promise<void> = Promise.resolve()

async function readAll(): Promise<ConfirmPayload[]> {
  try {
    const info = await FileSystem.getInfoAsync(FILE)
    if (!info.exists) return []
    const raw = await FileSystem.readAsStringAsync(FILE)
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch { return [] }
}

async function writeAll(list: ConfirmPayload[]): Promise<void> {
  try { await FileSystem.writeAsStringAsync(FILE, JSON.stringify(list)) } catch {}
}

/** Ajoute une confirmation à rejouer (dédupliquée par payment_intent_id). */
export async function enqueueConfirm(payload: ConfirmPayload): Promise<void> {
  const run = _lock.then(async () => {
    const list = await readAll()
    if (!list.some(p => p.payment_intent_id === payload.payment_intent_id)) {
      list.push(payload)
      await writeAll(list)
    }
  })
  _lock = run.catch(() => {})
  return run
}

/**
 * Rejoue toutes les confirmations en attente. Retire celles qui réussissent
 * (ou qui sont définitivement rejetées : 4xx non-réseau). Best-effort, ne
 * lève jamais.
 */
export async function flushPendingConfirms(): Promise<void> {
  const run = _lock.then(async () => {
    let list = await readAll()
    if (!list.length) return
    const remaining: ConfirmPayload[] = []
    for (const p of list) {
      try {
        await api('/api/stripe/confirm', {
          method: 'POST',
          body: JSON.stringify({
            payment_intent_id: p.payment_intent_id,
            product_type: p.product_type,
            ...(p.lot_index != null ? { lot_index: p.lot_index } : {}),
          }),
        })
        // Succès → on ne le garde pas.
      } catch (e: any) {
        const status = e?.status ?? 0
        // 4xx (hors 408/429) = rejet définitif serveur (ex. déjà crédité côté
        // webhook, intent invalide) → inutile de rejouer. Sinon (réseau/5xx) on
        // garde pour un prochain essai.
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          // drop
        } else {
          remaining.push(p)
        }
      }
    }
    await writeAll(remaining)
  })
  _lock = run.catch(() => {})
  return run
}
