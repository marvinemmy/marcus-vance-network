// dm.ts — Messagerie privée entre membres : CÂBLAGE des pièces réelles.
//
// Modèle : LOCAL-FIRST + CHIFFRÉ DE BOUT EN BOUT. Les messages sont stockés SUR LE TÉLÉPHONE.
// Le serveur ne conserve PAS le contenu et ne peut pas le LIRE : il n'est qu'un relais
// éphémère de colis chiffrés (`server/app_routers/dm_router.py`, préfixe `/api/dm`).
//
// Ce fichier ne contient plus de LOGIQUE : il assemble des pièces pures et testables.
//   - `dmStore.js`     magasin local (fils, non-lus) + quarantaine des colis illisibles
//   - `dmTrust.js`     épinglage TOFU des clés publiques (anti-MITM) + empreintes
//   - `dmTransport.js` dépôt / relève / acquittement, dépendances INJECTÉES
//   - `dm-crypto.ts`   identité X25519, résolution vérifiée des clés, scellement
//
// Pourquoi ce découpage : `dm.ts` importe `expo-file-system`, donc Node ne peut pas
// l'exécuter. Tant que le transport vivait ICI, le test ne pouvait que faire des RegExp sur
// le texte source — c'est-à-dire ne rien prouver. Le transport est maintenant du code que la
// preuve exécute vraiment (scripts/test-dm-transport.mjs).

import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'
import * as crypto from './dm-crypto'
import { DmStore, Quarantine } from './dmStore'
import type { DmMessage, Conversation, DmStorage } from './dmStore'
import { createTransport } from './dmTransport'
import type { SendResult, SyncResult, TransportError } from './dmTransport'

export type { DmMessage, Conversation } from './dmStore'
export type { SendResult, SyncResult, TransportError } from './dmTransport'

const FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm.json'
const FILE_BAK = FILE + '.bak'
const QUARANTINE_FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm_quarantine.json'

// ── Stockage fichier ATOMIQUE ────────────────────────────────────────────────
//
// LE DÉFAUT CORRIGÉ. L'ancienne écriture faisait `writeAsStringAsync(FILE, tout l'état)` :
// si l'app est tuée au milieu (l'OS le fait sans prévenir), le fichier reste TRONQUÉ ; au
// lancement suivant le parse échouait et l'état retombait « vide » — TOUTES les conversations
// disparaissaient, en silence, sans que rien ne le signale.
//
// Désormais : on écrit dans un fichier TEMPORAIRE, puis on RENOMME. Un renommage est
// atomique au niveau du système de fichiers : soit l'ancien fichier intact, soit le nouveau
// complet, jamais un demi-fichier. La génération N-1 est conservée en `.bak` et sert de
// filet si le principal est illisible (cf. DmStore._load).
async function _ecritureAtomique(chemin: string, data: string): Promise<void> {
  const tmp = chemin + '.tmp'
  await FileSystem.writeAsStringAsync(tmp, data)
  try { await FileSystem.deleteAsync(chemin, { idempotent: true }) } catch {}
  await FileSystem.moveAsync({ from: tmp, to: chemin })
}

async function _lire(chemin: string): Promise<string | null> {
  try {
    if (!chemin) return null
    const info = await FileSystem.getInfoAsync(chemin)
    if (!info.exists) return null
    const raw = await FileSystem.readAsStringAsync(chemin)
    return raw || null
  } catch {
    return null
  }
}

const fileStorage: DmStorage = {
  read: () => _lire(FILE),
  async write(data: string): Promise<void> {
    // Volontairement NON avalé silencieusement : une écriture perdue doit se voir. On
    // journalise puis on relaie l'échec à la file d'écritures (qui l'absorbe sans casser
    // l'app, mais après trace).
    if (!FILE) return
    try {
      await _ecritureAtomique(FILE, data)
    } catch (e) {
      console.error(`[dm] écriture de l'historique impossible (${FILE}) : ${String(e)}`)
      throw e
    }
  },
  readBackup: () => _lire(FILE_BAK),
  async writeBackup(data: string): Promise<void> {
    if (!FILE_BAK) return
    try { await _ecritureAtomique(FILE_BAK, data) } catch { /* le filet est best-effort */ }
  },
}

// Stockage de la quarantaine. `write` ne masque PAS ses erreurs : c'est son retour qui
// décide si un colis peut être acquitté au relais.
const quarantineStorage: DmStorage = {
  read: () => _lire(QUARANTINE_FILE),
  write: (data: string) => _ecritureAtomique(QUARANTINE_FILE, data),
}

const store = new DmStore(fileStorage)
const quarantine = new Quarantine(quarantineStorage)

const transport = createTransport({ api, crypto, store, quarantine })

// ── Façade utilisée par les écrans ───────────────────────────────────────────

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

/** Dernière panne de transport observée (pour l'UI / un rapport de diagnostic). */
export function lastTransportError(): TransportError | null {
  return transport.lastTransportError()
}

/**
 * Incident de chargement de l'historique, ou null. Permet à un écran de DIRE « des messages
 * anciens n'ont pas pu être relus » au lieu d'afficher une boîte vide trompeuse.
 */
export function lastRecovery() {
  return store.lastRecovery()
}

/** Nombre de colis conservés chiffrés faute d'avoir pu les déchiffrer. */
export function quarantineCount(): Promise<number> {
  return quarantine.count()
}

/**
 * Où vit RÉELLEMENT la clé privée ('secure_store' | 'encrypted_file' | 'none' | 'unknown').
 * Exposé pour qu'un repli se VOIE : une dégradation silencieuse n'est jamais corrigée.
 */
export function keyStorageMode(): string {
  return crypto.storageMode()
}

/** true si la clé privée n'est pas dans le trousseau matériel (mode dégradé à signaler). */
export function keyStorageIsDegraded(): boolean {
  return crypto.storageIsDegraded()
}

/**
 * Envoie un message. `ok:true` signifie « colis chiffré DÉPOSÉ sur le relais » — pas
 * « le destinataire l'a lu » : le protocole n'a aucun accusé de déchiffrement.
 */
export function sendMessage(peerId: string, text: string, name?: string): Promise<SendResult> {
  return transport.sendMessage(peerId, text, name)
}

/** Relève les colis en attente, les déchiffre, les range, puis acquitte. */
export function sync(): Promise<SyncResult> {
  return transport.sync()
}

// ── Sécurité de la conversation (anti-MITM) ──────────────────────────────────

/**
 * Empreinte à comparer hors-bande avec son correspondant. Si les deux téléphones n'affichent
 * pas la même suite, la conversation est interceptée.
 */
export function conversationFingerprint(peerId: string): Promise<string | null> {
  return crypto.conversationFingerprint(peerId)
}

/** État de confiance de la clé du pair ('pinned' | 'first_seen' | 'changed' | 'unknown'). */
export async function peerTrustStatus(peerId: string): Promise<string> {
  const r = await crypto.resolvePeerKey(peerId)
  return r.status
}

/** L'utilisateur accepte explicitement la nouvelle clé (réinstallation assumée). */
export function confirmPeerKeyChange(peerId: string): Promise<boolean> {
  return crypto.confirmPeerKeyChange(peerId)
}

/**
 * Active la messagerie de ce membre : crée l'identité si besoin et publie la clé publique.
 * Sans clé publiée, un membre est injoignable sans qu'aucun écran ne le signale.
 */
export async function ensureMessagingEnabled(): Promise<{ ok: boolean; message?: string }> {
  const id = await crypto.getIdentity()
  if (!id) {
    const raison = crypto.identityFault()
    const message =
      raison === 'corrupt_key'
        ? "Votre clé de messagerie est illisible. Elle n'a PAS été remplacée (vos anciens messages restent récupérables) — contactez le support."
        : raison === 'no_storage'
          ? "Votre clé de messagerie n'a pas pu être enregistrée sur cet appareil — messagerie désactivée."
          : 'Messagerie chiffrée indisponible sur cet appareil.'
    return { ok: false, message }
  }
  const ok = await crypto.publishPublicKey()
  return ok
    ? { ok: true }
    : { ok: false, message: "Votre clé de messagerie n'a pas pu être publiée — vous êtes injoignable pour l'instant." }
}
