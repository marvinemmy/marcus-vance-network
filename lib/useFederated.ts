/**
 * useFederated.ts — Envoie les signaux d'engagement local à /federated/contribute.
 *
 * Chaque fois que l'utilisateur termine un cours, un quiz ou un podcast,
 * appeler trackEngagement() avec la catégorie et le score.
 * Le hook accumule les événements pendant la session, puis les flush
 * (max 20 paires) vers le serveur avec un delta FedAvg calculé localement.
 *
 * Usage :
 *   const { trackEngagement, flush } = useFederated(nodeUuid, jwtToken)
 *   // Après un quiz réussi :
 *   trackEngagement({ category: 'marketing', score: 0.9, input: question, output: answer })
 */

import { useCallback, useEffect, useRef } from 'react'
import * as SecureStore from 'expo-secure-store'

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? 'https://marcus-vance-api.onrender.com').trim()

const CATEGORIES = ['marketing', 'funnels', 'business', 'content', 'mindset', 'podcasts'] as const
type Category = typeof CATEGORIES[number]

export type EngagementEvent = {
  category: Category
  score:    number        // 0.0 – 1.0 (taux de complétion ou score de quiz)
  input:    string        // question / titre du contenu
  output:   string        // réponse / résumé apprécié
}

type PendingPair = {
  input:  string
  output: string
  rating: number          // 1-5 pour federated_learning.receive_node_samples
}

const PREF_STORE_KEY = 'elise_fedavg_prefs'
const FLUSH_INTERVAL_MS = 5 * 60 * 1000   // auto-flush toutes les 5 min
const MAX_PAIRS = 20

// ── Préférences locales persistées ───────────────────────────────────────────

async function loadLocalPrefs(): Promise<Record<Category, number>> {
  try {
    const raw = await SecureStore.getItemAsync(PREF_STORE_KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  return Object.fromEntries(CATEGORIES.map(c => [c, 0.0])) as Record<Category, number>
}

async function saveLocalPrefs(prefs: Record<Category, number>): Promise<void> {
  try {
    await SecureStore.setItemAsync(PREF_STORE_KEY, JSON.stringify(prefs))
  } catch { /* ignore */ }
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useFederated(nodeUuid: string | null, jwtToken?: string | null) {
  const pendingRef = useRef<PendingPair[]>([])
  const prefsRef   = useRef<Record<Category, number> | null>(null)
  const timerRef   = useRef<ReturnType<typeof setInterval> | null>(null)

  // Charger les prefs au montage
  useEffect(() => {
    loadLocalPrefs().then(p => { prefsRef.current = p })
    timerRef.current = setInterval(flush, FLUSH_INTERVAL_MS)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      flush()
    }
  }, [])

  // ── Enregistrer un engagement ─────────────────────────────────────────────

  const trackEngagement = useCallback((event: EngagementEvent) => {
    const { category, score, input, output } = event
    if (!input || !output) return

    // Mettre à jour les préférences locales (EWMA avec α = 0.3)
    if (prefsRef.current) {
      const prev = prefsRef.current[category] ?? 0.0
      const normalized = score * 2 - 1  // [0,1] → [-1,+1]
      prefsRef.current[category] = prev * 0.7 + normalized * 0.3
      saveLocalPrefs(prefsRef.current)
    }

    // Ajouter à la queue d'envoi
    const rating = Math.max(1, Math.min(5, Math.round(score * 5)))
    pendingRef.current = [
      ...pendingRef.current.slice(-(MAX_PAIRS - 1)),
      { input: input.slice(0, 500), output: output.slice(0, 500), rating },
    ]
  }, [])

  // ── Flush vers le serveur ─────────────────────────────────────────────────

  const flush = useCallback(async () => {
    if (!nodeUuid) return
    const pairs = pendingRef.current.splice(0)
    if (!pairs.length && !prefsRef.current) return

    const prefs = prefsRef.current ?? Object.fromEntries(CATEGORIES.map(c => [c, 0.0]))

    // Calculer le delta FedAvg (différence par rapport à la référence neutre 0)
    const deltas: Record<string, number> = {}
    for (const cat of CATEGORIES) {
      const v = prefs[cat] ?? 0.0
      if (Math.abs(v) > 0.01) deltas[cat] = parseFloat(v.toFixed(3))
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (jwtToken) headers['Authorization'] = `Bearer ${jwtToken}`

      await fetch(`${API_BASE}/federated/contribute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ node_uuid: nodeUuid, pairs, deltas }),
      })
    } catch { /* silencieux — on réessaiera au prochain flush */ }
  }, [nodeUuid, jwtToken])

  return { trackEngagement, flush }
}
