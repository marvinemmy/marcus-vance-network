// dm.ts — Messagerie privée entre membres, façade utilisée par les écrans.
//
// Modèle : LOCAL-FIRST + CHIFFRÉ DE BOUT EN BOUT. Les messages sont stockés SUR LE TÉLÉPHONE
// (fichier privé de l'app, même mécanisme que la persistance de session dans api-client.ts).
// Le serveur ne conserve PAS le contenu et ne peut pas le LIRE : il n'est qu'un relais
// éphémère de colis chiffrés (`server/app_routers/dm_router.py`, préfixe `/api/dm`) —
// on dépose le colis à l'envoi (`/send`), on tire les colis en attente à la synchro
// (`/poll`), et on ACCUSE réception (`/ack`) pour que le serveur les efface.
//
// ⚠️ Contrat serveur, vérifié par server/tests/test_dm_http_roundtrip.py :
//     POST /api/dm/pubkey          {pubkey}                     → {ok}
//     GET  /api/dm/pubkey/{id}                                  → {user_id, pubkey}
//     POST /api/dm/send            {recipient_id, ciphertext}   → {ok, id}
//     GET  /api/dm/poll                                         → {messages:[{id,sender_id,ciphertext,created_at}], count}
//     POST /api/dm/ack             {ids:[...]}                  → {ok, deleted}
// (Une version antérieure visait `/api/community/dm/send` et `/api/community/dm/inbox`, qui
// n'ont JAMAIS existé : chaque envoi prenait un 404 avalé par un `catch` muet, et la
// messagerie n'était qu'un bloc-notes local. D'où les journaux explicites ci-dessous : une
// panne de transport doit se VOIR, pas se ranger en silence dans un statut `failed`.)
//
// Le cœur pur (persistance, dedup, non-lus) vit dans dmStore.js — importable tel quel par
// Node pour la preuve. Ici on fait : (1) brancher un stockage fichier réel, (2) chiffrer /
// déchiffrer (lib/dm-crypto.ts), (3) le transport réseau. Un échec réseau NE PERD JAMAIS le
// message (il reste local, marqué `failed`, ré-essayable).

import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'
import * as crypto from './dm-crypto'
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

// ── Journalisation des pannes de transport ───────────────────────────────────
//
// Règle : un appel réseau qui échoue laisse une TRACE nommant l'URL et le statut. C'est
// exactement ce qui manquait quand la messagerie tapait des routes inexistantes : le 404
// était avalé, l'app affichait « échec, réessayez », et rien ne disait QUOI réessayer.

export type TransportError = { url: string; status: number | string; message: string; at: number }

let _lastError: TransportError | null = null

/** Dernière panne de transport observée (pour l'UI / un rapport de diagnostic). */
export function lastTransportError(): TransportError | null {
  return _lastError
}

function noteError(url: string, e: any): TransportError {
  const status = e?.status ?? '?'
  const message = String(e?.message ?? e ?? 'erreur inconnue')
  _lastError = { url, status, message, at: Date.now() }
  // `console.error` et non `warn` : une route de messagerie qui ne répond pas est un défaut
  // produit, pas une nuisance. Visible dans `adb logcat` / Metro dès le premier essai.
  console.error(`[dm] ${url} → HTTP ${status} : ${message}`)
  return _lastError
}

// ── Enveloppe chiffrée ───────────────────────────────────────────────────────
//
// Le colis chiffré transporte le texte ET ses métadonnées : le serveur ne voit qu'un blob,
// il ne peut donc pas nous fournir l'horodatage ni le nom de l'expéditeur. Ils voyagent
// DANS le chiffré.

type Envelope = { v: 1; text: string; ts: number; name?: string }

async function myDisplayName(): Promise<string | undefined> {
  try {
    const SecureStore = await import('expo-secure-store')
    const raw = await SecureStore.getItemAsync('mv_cached_user')
    if (!raw) return undefined
    const u = JSON.parse(raw)
    const n = u?.display_name || u?.name || (typeof u?.email === 'string' ? u.email.split('@')[0] : '')
    return n || undefined
  } catch {
    return undefined
  }
}

/**
 * Envoie un message : persiste EN LOCAL d'abord (garanti), CHIFFRE pour le destinataire,
 * puis dépose le colis sur le relais.
 * - ok:true  → relayé (le destinataire pourra le tirer).
 * - ok:false, error:'no_peer_key' → le membre n'a pas encore publié sa clé de messagerie
 *   (on ne peut pas chiffrer pour lui ; on n'enverra JAMAIS en clair).
 * - ok:false, error:'crypto_unavailable' → cet appareil ne peut pas chiffrer.
 * - ok:false, error:'relay_unavailable' → réseau/serveur indisponible ; le message est
 *   conservé localement (marqué `failed`) et pourra être ré-essayé.
 * `message` porte le texte à montrer à l'utilisateur, avec l'URL fautive en cas de panne.
 * Dans TOUS les cas le message existe sur l'appareil.
 */
export async function sendMessage(
  peerId: string,
  text: string,
  name?: string,
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const msg = await store.send(peerId, text, name)
  const fail = async (error: string, message: string) => {
    await store.setStatus(peerId, msg.id, { pending: false, failed: true })
    return { ok: false, error, message }
  }

  // Ma clé publique doit être au registre, sinon personne ne pourra me répondre.
  await crypto.publishPublicKey()

  const peerKey = await crypto.peerPublicKey(peerId)
  if (!peerKey) {
    return fail('no_peer_key', "Ce membre n'a pas encore activé sa messagerie privée.")
  }

  const envelope: Envelope = { v: 1, text, ts: msg.ts, name: await myDisplayName() }
  const ciphertext = await crypto.seal(JSON.stringify(envelope), peerKey)
  if (!ciphertext) {
    return fail('crypto_unavailable', "Chiffrement impossible sur cet appareil — message non envoyé.")
  }

  const url = '/api/dm/send'
  try {
    await api(url, {
      method: 'POST',
      body: JSON.stringify({ recipient_id: peerId, ciphertext }),
    })
    await store.setStatus(peerId, msg.id, { pending: false })
    return { ok: true }
  } catch (e: any) {
    const err = noteError(url, e)
    if (e?.status === 404) {
      // 404 = destinataire inconnu du serveur… OU route absente. On le DIT, au lieu de
      // laisser croire à un simple problème de réseau.
      return fail('no_peer_key', `Destinataire ou route introuvable (${url}). Message conservé localement.`)
    }
    return fail('relay_unavailable', `Envoi impossible (${url} → ${err.status}). Message conservé, réessayez.`)
  }
}

/**
 * Tire les colis en attente sur le relais éphémère, les DÉCHIFFRE, les range localement,
 * puis ACCUSE réception pour que le serveur les oublie.
 *
 * L'ack n'est envoyé QUE pour les colis réellement rangés en local : si l'écriture disque
 * échoue, le colis reste sur le relais et sera re-livré au prochain passage (on préfère un
 * doublon — dédupliqué par `id` dans dmStore — à une perte).
 */
export async function sync(): Promise<{ ok: boolean; received: number; error?: string; message?: string }> {
  // Publier ma clé fait partie de la synchro : sans elle, `poll` restera éternellement vide
  // puisque personne ne peut chiffrer à mon intention.
  await crypto.publishPublicKey()

  const pollUrl = '/api/dm/poll'
  let inbox: any
  try {
    inbox = await api(pollUrl, { method: 'GET' })
  } catch (e: any) {
    const err = noteError(pollUrl, e)
    return {
      ok: false,
      received: 0,
      error: 'relay_unavailable',
      message: `Synchronisation impossible (${pollUrl} → ${err.status}).`,
    }
  }

  const items = Array.isArray(inbox?.messages) ? inbox.messages : []
  const delivered: string[] = []
  let received = 0

  // Résout d'un coup les clés publiques des expéditeurs (une requête au lieu de N).
  const senders = Array.from(new Set(
    items.map((it: any) => (it && typeof it.sender_id === 'string' ? it.sender_id : '')).filter(Boolean)
  )) as string[]
  await crypto.primePeerKeys(senders)

  for (const it of items) {
    if (!it || typeof it.sender_id !== 'string' || typeof it.ciphertext !== 'string') continue
    const senderKey = await crypto.peerPublicKey(it.sender_id)
    if (!senderKey) {
      console.error(`[dm] colis ${it.id} : clé publique de ${it.sender_id} introuvable — non déchiffrable`)
      continue
    }
    const plain = await crypto.open(it.ciphertext, senderKey)
    if (plain === null) {
      // Colis illisible (altéré, ou chiffré pour une identité précédente). On l'ACQUITTE
      // quand même : sinon il resterait indéfiniment en tête de file et bloquerait le reste.
      console.error(`[dm] colis ${it.id} de ${it.sender_id} indéchiffrable — acquitté et ignoré`)
      if (typeof it.id === 'string') delivered.push(it.id)
      continue
    }
    let env: Partial<Envelope> = {}
    try { env = JSON.parse(plain) } catch { env = { text: plain } }
    const text = typeof env.text === 'string' ? env.text : plain
    const ts = typeof env.ts === 'number' ? env.ts : Date.parse(String(it.created_at ?? '')) || Date.now()
    const stored = await store.receive(
      it.sender_id, text, ts, typeof env.name === 'string' ? env.name : undefined, it.id,
    )
    if (stored !== null) received += 1
    if (typeof it.id === 'string') delivered.push(it.id)
  }

  // ACK : le serveur SUPPRIME les colis livrés (il ne conserve rien). Sans cet appel, la
  // file grossirait et chaque poll re-livrerait tout.
  if (delivered.length) {
    const ackUrl = '/api/dm/ack'
    try {
      await api(ackUrl, { method: 'POST', body: JSON.stringify({ ids: delivered }) })
    } catch (e: any) {
      // Non fatal : les messages sont déjà en local, ils seront ré-acquittés au prochain
      // passage. Mais ça se journalise — un ack qui ne passe jamais fait enfler le relais.
      noteError(ackUrl, e)
    }
  }

  return { ok: true, received }
}

/**
 * Active la messagerie de ce membre : crée l'identité si besoin et publie la clé publique.
 * À appeler à l'ouverture de la liste de conversations — sans clé publiée, un membre est
 * injoignable (personne ne peut chiffrer pour lui) sans qu'aucun écran ne le signale.
 */
export async function ensureMessagingEnabled(): Promise<{ ok: boolean; message?: string }> {
  const id = await crypto.getIdentity()
  if (!id) {
    return { ok: false, message: 'Messagerie chiffrée indisponible sur cet appareil.' }
  }
  const ok = await crypto.publishPublicKey()
  return ok
    ? { ok: true }
    : { ok: false, message: "Votre clé de messagerie n'a pas pu être publiée — vous êtes injoignable pour l'instant." }
}
