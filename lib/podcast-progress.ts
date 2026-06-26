/**
 * podcast-progress.ts — Progression d'écoute des podcasts, synchronisée serveur.
 *
 * Source de vérité = backend (`/api/podcasts/.../progress`), pour que les badges
 * « ✓ Écouté » / « ▸ En cours » et la reprise suivent l'utilisateur d'un appareil
 * à l'autre (et survivent à une réinstallation). Le SecureStore local (`podcast_pos_<id>`)
 * reste un repli hors-ligne : toute panne réseau/auth retombe silencieusement dessus.
 *
 * Convention : positions en SECONDES (entier), clé locale `podcast_pos_<id>`.
 */

import * as SecureStore from 'expo-secure-store'
import { api } from './api-client'

export const COMPLETED_RATIO = 0.9

export function posKey(id: string): string {
  return `podcast_pos_${id}`
}

// ── Lecture locale (repli) ──────────────────────────────────────────────────────

export async function getLocalPos(id: string): Promise<number> {
  try {
    const raw = await SecureStore.getItemAsync(posKey(id))
    const sec = raw ? parseInt(raw, 10) : 0
    return Number.isFinite(sec) && sec > 0 ? sec : 0
  } catch {
    return 0
  }
}

export async function setLocalPos(id: string, sec: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(posKey(id), String(Math.floor(sec)))
  } catch {}
}

// ── Synchronisation serveur ─────────────────────────────────────────────────────

export type ServerProgress = {
  podcast_id: string
  position_sec: number
  duration_sec: number
  completed_at: string | null
}

/**
 * Position serveur d'un épisode (ou null si réseau/auth indisponible).
 * Renvoie 0 (jamais null) si le serveur répond mais n'a jamais vu l'épisode.
 */
export async function fetchServerPos(id: string): Promise<number | null> {
  try {
    const d = await api(`/api/podcasts/${encodeURIComponent(id)}/progress`)
    const sec = Number(d?.position_sec ?? 0)
    return Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0
  } catch {
    return null
  }
}

/** Toute la progression de l'utilisateur, indexée par podcast_id. Map vide si échec. */
export async function fetchAllServerProgress(): Promise<Record<string, ServerProgress>> {
  try {
    const d = await api('/api/podcasts/progress')
    const items: any[] = Array.isArray(d?.items) ? d.items : []
    const map: Record<string, ServerProgress> = {}
    for (const it of items) {
      const pid = String(it?.podcast_id ?? '')
      if (!pid) continue
      map[pid] = {
        podcast_id: pid,
        position_sec: Math.floor(Number(it?.position_sec ?? 0)) || 0,
        duration_sec: Math.floor(Number(it?.duration_sec ?? 0)) || 0,
        completed_at: it?.completed_at ?? null,
      }
    }
    return map
  } catch {
    return {}
  }
}

/**
 * Écrit la position côté serveur (best-effort) ET en local (repli hors-ligne).
 * Le serveur marque `completed` à >= 90 %. Aucune exception ne remonte.
 */
export async function saveServerPos(id: string, positionSec: number, durationSec?: number): Promise<void> {
  const pos = Math.floor(positionSec)
  // Repli local d'abord : garanti même si le réseau échoue.
  await setLocalPos(id, pos)
  try {
    const body: { position_sec: number; duration_sec?: number } = { position_sec: pos }
    if (durationSec && durationSec > 0) body.duration_sec = Math.floor(durationSec)
    await api(`/api/podcasts/${encodeURIComponent(id)}/progress`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
  } catch {}
}
