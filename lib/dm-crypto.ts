// dm-crypto.ts — Identité cryptographique de la messagerie privée.
//
// Rôle : tenir la paire de clés X25519 DURABLE de ce membre, publier sa clé publique au
// registre du serveur, résoudre celle de ses correspondants EN LA VÉRIFIANT, et
// sceller/ouvrir les colis.
//
// Invariant produit (project_mvn_messaging_device_stored) : **le serveur ne doit JAMAIS
// pouvoir lire un message**. Il ne détient donc que des clés PUBLIQUES et des colis déjà
// chiffrés. La clé PRIVÉE ne quitte jamais l'appareil.
//
// ⚠️ CET INVARIANT N'EST PAS GRATUIT — il repose sur deux choses, et les deux sont ici :
//
//  1. Le serveur ne doit pas pouvoir se FAIRE PASSER pour un correspondant. Accepter
//     aveuglément la clé publique qu'il renvoie annulerait tout le chiffrement : il rend sa
//     propre clé, déchiffre, re-chiffre, relaie — MITM indétectable. D'où l'épinglage TOFU
//     (`dmTrust.js`) : première clé vue = épinglée, toute divergence ultérieure = refus +
//     confirmation humaine, avec une empreinte comparable hors-bande.
//     Trou résiduel ASSUMÉ : si le serveur ment DÈS la première résolution, on épingle la
//     clé de l'attaquant. Seule la comparaison d'empreinte de vive voix ferme ce cas — c'est
//     pourquoi l'écran de conversation expose l'empreinte.
//
//  2. La clé privée doit rester hors de portée. Voir `_writeSecret` : SecureStore (Android
//     Keystore) est le SEUL chemin nominal ; le repli fichier est conditionnel ET chiffré.
//
// Les primitives NaCl viennent de `p2p-crypto.ts` (format de fil base64( nonce[24] ‖ box ),
// vérifié côté serveur par tests/test_dm_relay.py).

import * as SecureStore from 'expo-secure-store'
import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'
import {
  fromBase64, hasSecureRandom, keyPairFromSecret, newKeyPair, openFrom, randomBytes,
  sealTo, secretboxOpen, secretboxSeal, toBase64,
} from './p2p-crypto'
// Cœur pur de la confiance (CommonJS, exécuté tel quel par les tests Node).
import { TrustStore, STATUS, fingerprint, sha256 } from './dmTrust'
import type { TrustResolution } from './dmTrust'

const SK_KEY = 'mv_dm_identity_sk'
const SK_FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm_key'
const SK_FILE_CORRUPT = SK_FILE + '.corrupt'
const TRUST_FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm_trust.json'

// Options de trousseau : la clé n'est lisible que quand l'appareil est DÉVERROUILLÉ, et
// elle n'est jamais incluse dans une sauvegarde ni migrée vers un autre appareil
// (`THIS_DEVICE_ONLY`). Sans ça, un backup restauré ailleurs emporterait l'identité.
const KEYCHAIN_OPTS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
}

export type Identity = { publicKeyB64: string; secretKey: Uint8Array }

let _identity: Identity | null = null
let _published = false

/** Raison pour laquelle l'identité est indisponible (null = tout va bien). */
export type IdentityFault = 'no_csprng' | 'corrupt_key' | 'no_storage' | 'keygen_failed'
let _fault: IdentityFault | null = null
export function identityFault(): IdentityFault | null { return _fault }

// ── Persistance de la clé privée ─────────────────────────────────────────────
//
// LE DÉFAUT CORRIGÉ ICI. L'ancien `_writeSecret` écrivait SecureStore **ET** le fichier dans
// TOUS les cas : sur 100 % des appareils, la clé X25519 traînait en base64 lisible dans
// `documentDirectory` — récupérable par une sauvegarde ADB ou un outil forensic grand
// public. Le commentaire vendait un « repli » ; le code en faisait un doublon systématique.
//
// Désormais :
//   - SecureStore d'abord, avec RELECTURE IMMÉDIATE (une écriture « avalée en silence »,
//     le cas réel des Android bas de gamme, ne compte pas comme un succès) ;
//   - le fichier n'est écrit QUE si SecureStore a échoué ou n'a rien persisté ;
//   - et dans ce cas il est CHIFFRÉ (secretbox) avec une clé dérivée d'un sel aléatoire
//     propre à l'installation, lui-même stocké à part.
//
// HONNÊTETÉ SUR LA PORTÉE DE CE REPLI : le sel vit à côté du fichier chiffré. Un attaquant
// qui obtient l'accès COMPLET au sandbox de l'app peut donc rejouer la dérivation. Ce repli
// n'est PAS l'équivalent d'un keystore matériel — il supprime la clé en clair (qu'un simple
// `grep` de base64 ramassait), et surtout il ne s'active plus que sur les appareils dont le
// keystore est réellement défaillant, au lieu de tous. Le chemin nominal reste SecureStore.

const SALT_KEY = 'mv_dm_fallback_salt'
const SALT_FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm_salt'

async function _fallbackKey(): Promise<Uint8Array | null> {
  try {
    let saltB64: string | null = null
    try { saltB64 = await SecureStore.getItemAsync(SALT_KEY, KEYCHAIN_OPTS) } catch {}
    if (!saltB64 && SALT_FILE) {
      try {
        const info = await FileSystem.getInfoAsync(SALT_FILE)
        if (info.exists) saltB64 = (await FileSystem.readAsStringAsync(SALT_FILE)).trim() || null
      } catch {}
    }
    if (!saltB64) {
      if (!hasSecureRandom()) return null
      saltB64 = toBase64(randomBytes(32))
      try { await SecureStore.setItemAsync(SALT_KEY, saltB64, KEYCHAIN_OPTS) } catch {}
      try { if (SALT_FILE) await FileSystem.writeAsStringAsync(SALT_FILE, saltB64) } catch {}
    }
    // Dérivation : SHA-256(sel ‖ étiquette) → 32 octets.
    const salt = fromBase64(saltB64)
    const label = new TextEncoder().encode('mv_dm_identity_v1')
    const material = new Uint8Array(salt.length + label.length)
    material.set(salt)
    material.set(label, salt.length)
    return sha256(material)
  } catch {
    return null
  }
}

async function _readSecret(): Promise<{ b64: string | null; corrupt: boolean }> {
  // 1. Chemin nominal : le trousseau.
  try {
    const v = await SecureStore.getItemAsync(SK_KEY, KEYCHAIN_OPTS)
    if (v) return { b64: v, corrupt: false }
  } catch {}

  // 2. Repli chiffré (appareils dont le keystore ne persiste pas).
  try {
    if (!SK_FILE) return { b64: null, corrupt: false }
    const info = await FileSystem.getInfoAsync(SK_FILE)
    if (!info.exists) return { b64: null, corrupt: false }
    const raw = (await FileSystem.readAsStringAsync(SK_FILE)).trim()
    if (!raw) return { b64: null, corrupt: false }
    const key = await _fallbackKey()
    if (!key) return { b64: null, corrupt: true }
    const plain = secretboxOpen(raw, key)
    // Un fichier présent mais impossible à ouvrir est une CORRUPTION, pas une absence :
    // il ne faut surtout pas conclure « pas d'identité » et en régénérer une (cf. plus bas).
    if (plain === null) return { b64: null, corrupt: true }
    return { b64: plain, corrupt: false }
  } catch {
    return { b64: null, corrupt: true }
  }
}

/** Renvoie true si la clé est PROUVÉE persistée (relue), false sinon. */
async function _writeSecret(b64: string): Promise<boolean> {
  // 1. SecureStore, puis RELECTURE : sans elle, une écriture avalée passerait pour un succès.
  try {
    await SecureStore.setItemAsync(SK_KEY, b64, KEYCHAIN_OPTS)
    const relu = await SecureStore.getItemAsync(SK_KEY, KEYCHAIN_OPTS)
    if (relu === b64) return true
  } catch {}

  // 2. SecureStore a échoué → repli fichier, CHIFFRÉ, jamais en clair.
  console.warn('[dm-crypto] SecureStore ne persiste pas sur cet appareil — repli fichier chiffré')
  try {
    if (!SK_FILE) return false
    const key = await _fallbackKey()
    if (!key) return false
    const scelle = secretboxSeal(b64, key)
    // Fail-closed : pas de chiffrement possible ⇒ on n'écrit RIEN. Écrire la clé en clair
    // « pour que ça marche quand même » serait précisément le défaut qu'on corrige.
    if (!scelle) return false
    await FileSystem.writeAsStringAsync(SK_FILE, scelle)
    const relu = (await FileSystem.readAsStringAsync(SK_FILE)).trim()
    return relu === scelle
  } catch {
    return false
  }
}

// ── Identité ─────────────────────────────────────────────────────────────────

/**
 * Charge l'identité de messagerie, la CRÉANT au premier lancement.
 *
 * Renvoie null — sans jamais lever — si l'identité ne peut pas être établie SÛREMENT.
 * `identityFault()` en donne la raison.
 *
 * ⚠️ On ne régénère JAMAIS l'identité en silence quand la clé stockée est illisible.
 * L'ancien code le faisait : combiné à l'acquittement des colis indéchiffrables, tout
 * message en vol était détruit à jamais. Une clé illisible est désormais une PANNE
 * signalée (`corrupt_key`), le fichier fautif est conservé de côté (`.corrupt`) pour une
 * éventuelle récupération, et rien n'est écrasé.
 */
export async function getIdentity(): Promise<Identity | null> {
  if (_identity) return _identity

  const { b64: stored, corrupt } = await _readSecret()
  if (stored) {
    try {
      const kp = keyPairFromSecret(fromBase64(stored))
      _identity = { publicKeyB64: toBase64(kp.publicKey), secretKey: kp.secretKey }
      _fault = null
      return _identity
    } catch {
      _fault = 'corrupt_key'
      console.error('[dm-crypto] clé d\'identité illisible — AUCUNE régénération (les messages ' +
        'chiffrés pour l\'ancienne clé seraient définitivement perdus). Fichier conservé.')
      await _preserveCorrupt()
      return null
    }
  }
  if (corrupt) {
    _fault = 'corrupt_key'
    console.error('[dm-crypto] clé d\'identité présente mais indéchiffrable — identité NON régénérée.')
    await _preserveCorrupt()
    return null
  }

  // Aucune identité : premier lancement légitime → on en crée une.
  if (!hasSecureRandom()) {
    _fault = 'no_csprng'
    console.warn('[dm-crypto] pas de CSPRNG sur cet appareil — messagerie chiffrée indisponible')
    return null
  }
  try {
    const kp = newKeyPair()
    const persiste = await _writeSecret(toBase64(kp.secretKey))
    if (!persiste) {
      // Une identité non persistée changerait à chaque lancement : tous les messages reçus
      // deviendraient illisibles. Mieux vaut annoncer la messagerie indisponible.
      _fault = 'no_storage'
      console.error('[dm-crypto] impossible de PERSISTER la clé d\'identité — messagerie désactivée')
      return null
    }
    _identity = { publicKeyB64: toBase64(kp.publicKey), secretKey: kp.secretKey }
    _fault = null
    return _identity
  } catch (e) {
    _fault = 'keygen_failed'
    console.warn('[dm-crypto] génération de la paire de clés impossible:', String(e))
    return null
  }
}

async function _preserveCorrupt(): Promise<void> {
  try {
    if (!SK_FILE) return
    const info = await FileSystem.getInfoAsync(SK_FILE)
    if (!info.exists) return
    const dejaLa = await FileSystem.getInfoAsync(SK_FILE_CORRUPT)
    if (dejaLa.exists) return  // ne pas écraser une conservation antérieure
    await FileSystem.copyAsync({ from: SK_FILE, to: SK_FILE_CORRUPT })
  } catch {}
}

/**
 * Publie MA clé publique au registre (`POST /api/dm/pubkey`) — idempotent côté serveur.
 * Sans cette publication personne ne peut m'écrire.
 */
export async function publishPublicKey(): Promise<boolean> {
  if (_published) return true
  const id = await getIdentity()
  if (!id) return false
  try {
    await api('/api/dm/pubkey', {
      method: 'POST',
      body: JSON.stringify({ pubkey: id.publicKeyB64 }),
    })
    _published = true
    return true
  } catch (e: any) {
    console.warn(`[dm-crypto] POST /api/dm/pubkey a échoué (status=${e?.status ?? '?'}) :`, e?.message ?? e)
    return false
  }
}

// ── Confiance dans les clés des pairs (TOFU) ─────────────────────────────────

const trustStorage = {
  async read(): Promise<string | null> {
    try {
      if (!TRUST_FILE) return null
      const info = await FileSystem.getInfoAsync(TRUST_FILE)
      if (!info.exists) return null
      return (await FileSystem.readAsStringAsync(TRUST_FILE)) || null
    } catch { return null }
  },
  async write(data: string): Promise<void> {
    // Écriture atomique : les clés épinglées sont ce qui protège du MITM, un fichier tronqué
    // ferait « oublier » l'épinglage et rouvrirait la porte en silence.
    if (!TRUST_FILE) return
    const tmp = TRUST_FILE + '.tmp'
    await FileSystem.writeAsStringAsync(tmp, data)
    try { await FileSystem.deleteAsync(TRUST_FILE, { idempotent: true }) } catch {}
    await FileSystem.moveAsync({ from: tmp, to: TRUST_FILE })
  },
}

const trust = new TrustStore(trustStorage)

// Cache mémoire de ce que le SERVEUR a répondu (pas une source de vérité : la vérité est
// l'épinglage local).
const _serverKeys = new Map<string, string>()

async function _fetchPeerKey(peerId: string): Promise<string | null> {
  const cached = _serverKeys.get(peerId)
  if (cached) return cached
  try {
    const res = await api(`/api/dm/pubkey/${encodeURIComponent(peerId)}`, { method: 'GET' })
    const pk = typeof res?.pubkey === 'string' ? res.pubkey : null
    if (pk) _serverKeys.set(peerId, pk)
    return pk
  } catch (e: any) {
    if (e?.status !== 404) {
      console.warn(`[dm-crypto] GET /api/dm/pubkey/${peerId} a échoué (status=${e?.status ?? '?'})`)
    }
    return null
  }
}

/**
 * Résout la clé publique d'un pair EN LA VÉRIFIANT contre l'épinglage local.
 *
 * C'est LE point où le MITM se joue. On ne renvoie jamais telle quelle la clé du serveur :
 * on renvoie la clé ÉPINGLÉE, plus un `status` que l'appelant doit respecter.
 *   - 'first_seen' → épinglée à l'instant (TOFU) ;
 *   - 'pinned'     → conforme à ce qu'on connaît ;
 *   - 'changed'    → DIVERGENCE : `key` reste l'ancienne, l'envoi doit être refusé ;
 *   - 'unknown'    → le membre n'a pas publié de clé.
 */
export async function resolvePeerKey(peerId: string): Promise<TrustResolution> {
  const serveur = await _fetchPeerKey(peerId)
  const r = await trust.resolve(peerId, serveur)
  if (r.status === STATUS.CHANGED) {
    console.error(
      `[dm-crypto] ⚠ la clé publique de ${peerId} a CHANGÉ. ` +
      'Envoi refusé jusqu\'à confirmation explicite (réinstallation légitime… ou homme du milieu).'
    )
  }
  return r
}

/** Clé publique utilisable d'un pair, ou null (compat : ancien `peerPublicKey`). */
export async function peerPublicKey(peerId: string): Promise<string | null> {
  const r = await resolvePeerKey(peerId)
  return r.status === STATUS.CHANGED ? null : r.key
}

/** Résolution par lot (`POST /api/dm/pubkeys`) — remplit le cache des réponses serveur. */
export async function primePeerKeys(peerIds: string[]): Promise<void> {
  const missing = peerIds.filter(id => id && !_serverKeys.has(id))
  if (!missing.length) return
  try {
    const res = await api('/api/dm/pubkeys', {
      method: 'POST',
      body: JSON.stringify({ user_ids: missing }),
    })
    const map = res?.pubkeys && typeof res.pubkeys === 'object' ? res.pubkeys : {}
    for (const k of Object.keys(map)) {
      // ⚠️ Ceci alimente le cache des réponses SERVEUR uniquement. Rien n'est considéré
      // comme sûr avant `trust.resolve()` — une résolution par lot ne contourne pas TOFU.
      if (typeof map[k] === 'string') _serverKeys.set(k, map[k])
    }
  } catch (e: any) {
    console.warn(`[dm-crypto] POST /api/dm/pubkeys a échoué (status=${e?.status ?? '?'})`)
  }
}

/** La clé épinglée pour ce pair (null si aucune). */
export function pinnedPeerKey(peerId: string): Promise<string | null> {
  return trust.pinned(peerId)
}

/**
 * L'utilisateur accepte explicitement la nouvelle clé d'un pair (après comparaison de
 * l'empreinte hors-bande, idéalement). Seul chemin qui remplace un épinglage.
 */
export async function confirmPeerKeyChange(peerId: string): Promise<boolean> {
  const proposee = await _fetchPeerKey(peerId)
  if (!proposee) return false
  return trust.confirmChange(peerId, proposee)
}

/**
 * Empreinte de sécurité de la conversation avec `peerId` : SHA-256 des deux clés publiques,
 * en groupes lisibles. Les deux correspondants doivent voir EXACTEMENT la même. Si elles
 * diffèrent, quelqu'un est au milieu.
 */
export async function conversationFingerprint(peerId: string): Promise<string | null> {
  const id = await getIdentity()
  if (!id) return null
  const pair = await trust.pinned(peerId)
  if (!pair) return null
  return fingerprint(id.publicKeyB64, pair)
}

/** Ma clé publique (à afficher / comparer). */
export async function myPublicKey(): Promise<string | null> {
  const id = await getIdentity()
  return id ? id.publicKeyB64 : null
}

// ── Scellement / ouverture ───────────────────────────────────────────────────

/** Chiffre pour `peerPubKeyB64` avec MA clé privée. null = crypto indisponible. */
export async function seal(plaintext: string, peerPubKeyB64: string): Promise<string | null> {
  const id = await getIdentity()
  if (!id) return null
  return sealTo(plaintext, peerPubKeyB64, id.secretKey)
}

/** Ouvre un colis venant de `senderPubKeyB64`. null = altéré / mauvaise clé / pas pour moi. */
export async function open(wireB64: string, senderPubKeyB64: string): Promise<string | null> {
  const id = await getIdentity()
  if (!id) return null
  return openFrom(wireB64, senderPubKeyB64, id.secretKey)
}

/** Nom d'affichage à joindre DANS le chiffré (le serveur ne doit pas le voir). */
export async function myDisplayName(): Promise<string | undefined> {
  try {
    const raw = await SecureStore.getItemAsync('mv_cached_user')
    if (!raw) return undefined
    const u = JSON.parse(raw)
    const n = u?.display_name || u?.name || (typeof u?.email === 'string' ? u.email.split('@')[0] : '')
    return n || undefined
  } catch {
    return undefined
  }
}

/** Purge (déconnexion) : l'identité et les épinglages RESTENT sur l'appareil. */
export function resetCache(): void {
  _identity = null
  _published = false
  _fault = null
  _serverKeys.clear()
  trust.reset()
}
