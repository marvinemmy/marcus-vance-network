// dm.ts — Messagerie privée entre membres, façade utilisée par les écrans.
//
// Modèle : LOCAL-FIRST. Les messages sont stockés SUR LE TÉLÉPHONE (fichier privé de l'app,
// même mécanisme que la persistance de session dans api-client.ts). Le serveur ne conserve
// PAS le contenu : il n'est qu'un relais éphémère de transport (on POST le colis à l'envoi,
// on tire les colis en attente à la synchro, le serveur les efface une fois livrés).
//
// Le cœur pur (persistance, dedup, non-lus) vit dans dmStore.js — importable tel quel par
// Node pour la preuve. Ici on ne fait que : (1) brancher un stockage fichier réel, (2) tenter
// le transport réseau best-effort. Un échec réseau NE PERD JAMAIS le message (il reste local,
// marqué `failed`, ré-essayable).

import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'
// dmStore est le module runtime JS ; les types viennent de dmStore.d.ts.
import { DmStore } from './dmStore'
import type { DmMessage, Conversation, DmStorage } from './dmStore'

export type { DmMessage, Conversation } from './dmStore'

const FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm.json'

// Stockage fichier appareil. Tolérant aux pannes (lecture → null, écriture avalée) : la
// messagerie ne doit jamais crasher l'app à cause du disque.
const fileStorage: DmStorage = {
  async read(): Promise<string | null> {
    try {
      if (!FILE) return null
      const info = await FileSystem.getInfoAsync(FILE)
      if (!info.exists) return null
      const raw = await FileSystem.readAsStringAsync(FILE)
      return raw || null
    } catch {
      return null
    }
  },
  async write(data: string): Promise<void> {
    try {
      if (FILE) await FileSystem.writeAsStringAsync(FILE, data)
    } catch {
      // Persistance best-effort : sur certains appareils l'écriture échoue en silence.
    }
  },
}

const store = new DmStore(fileStorage)

export function getThread(peerId: string): Promise<DmMessage[]> {
  return store.getThread(peerId)
}

export function markRead(peerId: string): Promise<void> {
  return store.markRead(peerId)
}

export function listConversations(): Promise<Conversation[]> {
  return store.listConversations()
}

export function totalUnread(): Promise<number> {
  return store.totalUnread()
}

/**
 * Envoie un message : persiste EN LOCAL d'abord (garanti), puis tente le relais réseau.
 * - ok:true  → relayé (le destinataire pourra le tirer).
 * - ok:false, error:'no_peer_key' → le membre n'a pas encore activé sa messagerie.
 * - ok:false, error:'relay_unavailable' → réseau/serveur indisponible ; le message est
 *   conservé localement (marqué `failed`) et pourra être ré-essayé.
 * Dans TOUS les cas le message existe sur l'appareil.
 */
export async function sendMessage(
  peerId: string,
  text: string,
  name?: string,
): Promise<{ ok: boolean; error?: string }> {
  const msg = await store.send(peerId, text, name)
  try {
    await api('/api/community/dm/send', {
      method: 'POST',
      body: JSON.stringify({ to: peerId, id: msg.id, text, ts: msg.ts }),
    })
    await store.setStatus(peerId, msg.id, { pending: false })
    return { ok: true }
  } catch (e: any) {
    const status = e?.status
    const noKey = status === 409 || status === 404 || /no_peer_key|not.?found/i.test(String(e?.message ?? ''))
    await store.setStatus(peerId, msg.id, { pending: false, failed: true })
    return { ok: false, error: noKey ? 'no_peer_key' : 'relay_unavailable' }
  }
}

/**
 * Tire les messages en attente sur le relais éphémère et les range localement. Le serveur
 * ne conservant pas le contenu, on l'appelle régulièrement tant qu'une conversation est
 * ouverte. Silencieux si le relais n'est pas disponible (on reste local-first).
 */
export async function sync(): Promise<void> {
  let inbox: any
  try {
    inbox = await api('/api/community/dm/inbox', { method: 'GET' })
  } catch {
    return
  }
  const items = Array.isArray(inbox?.messages) ? inbox.messages : []
  for (const it of items) {
    if (!it || typeof it.from !== 'string' || typeof it.text !== 'string') continue
    const ts = typeof it.ts === 'number' ? it.ts : Date.now()
    await store.receive(it.from, it.text, ts, typeof it.name === 'string' ? it.name : undefined, it.id)
  }
}
