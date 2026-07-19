// dm-crypto.ts — Identité cryptographique de la messagerie privée.
//
// Rôle : tenir la paire de clés X25519 DURABLE de ce membre, publier sa clé publique au
// registre du serveur, résoudre celle de ses correspondants, et sceller/ouvrir les colis.
//
// Invariant produit (project_mvn_messaging_device_stored) : **le serveur ne doit JAMAIS
// pouvoir lire un message**. Il ne détient donc que des clés PUBLIQUES (donnée publique par
// nature, comme un numéro de téléphone) et des colis déjà chiffrés. La clé PRIVÉE ne quitte
// jamais l'appareil — elle n'est ni envoyée, ni journalisée, ni incluse dans un rapport
// d'erreur.
//
// Les primitives NaCl viennent de `p2p-crypto.ts` (même format de fil que le reste du
// système : base64( nonce[24] ‖ box )), vérifié côté serveur par tests/test_dm_relay.py.

import * as SecureStore from 'expo-secure-store'
import * as FileSystem from 'expo-file-system/legacy'
import { api } from './api-client'
import {
  fromBase64, hasSecureRandom, keyPairFromSecret, newKeyPair, openFrom, sealTo, toBase64,
} from './p2p-crypto'

// Clé privée d'identité. SecureStore d'abord (Android Keystore), MAIS avec repli fichier :
// sur certains Android bas de gamme (cf. la même mésaventure documentée dans api-client.ts
// pour le token de session) SecureStore avale l'écriture en silence. Sans repli, l'identité
// serait REGÉNÉRÉE à chaque lancement — et tous les messages déjà reçus deviendraient
// indéchiffrables. Le fichier vit dans le sandbox privé de l'app.
const SK_KEY = 'mv_dm_identity_sk'
const SK_FILE = (FileSystem.documentDirectory ?? '') + '.mv_dm_key'

export type Identity = { publicKeyB64: string; secretKey: Uint8Array }

let _identity: Identity | null = null
let _published = false

// Cache mémoire des clés publiques des pairs (le registre serveur est la source de vérité ;
// une clé peut changer si le membre réinstalle → on ne la persiste pas indéfiniment).
const _peerKeys = new Map<string, string>()

// ── Persistance de la clé privée ─────────────────────────────────────────────

async function _readSecret(): Promise<string | null> {
  try {
    const v = await SecureStore.getItemAsync(SK_KEY)
    if (v) return v
  } catch {}
  try {
    if (!SK_FILE) return null
    const info = await FileSystem.getInfoAsync(SK_FILE)
    if (!info.exists) return null
    const raw = (await FileSystem.readAsStringAsync(SK_FILE)).trim()
    return raw || null
  } catch {
    return null
  }
}

async function _writeSecret(b64: string): Promise<void> {
  try { await SecureStore.setItemAsync(SK_KEY, b64) } catch {}
  try { if (SK_FILE) await FileSystem.writeAsStringAsync(SK_FILE, b64) } catch {}
}

// ── Identité ─────────────────────────────────────────────────────────────────

/**
 * Charge l'identité de messagerie, la CRÉANT au premier lancement.
 * Renvoie null — sans jamais lever — si l'appareil n'a pas de générateur aléatoire
 * cryptographique : mieux vaut une messagerie annoncée indisponible qu'un chiffrement
 * factice avec des clés devinables.
 */
export async function getIdentity(): Promise<Identity | null> {
  if (_identity) return _identity

  const stored = await _readSecret()
  if (stored) {
    try {
      const kp = keyPairFromSecret(fromBase64(stored))
      _identity = { publicKeyB64: toBase64(kp.publicKey), secretKey: kp.secretKey }
      return _identity
    } catch {
      // Clé illisible/corrompue : on en refait une (les anciens messages reçus resteront
      // lisibles en local — seuls les futurs colis dépendent de la nouvelle clé).
    }
  }

  if (!hasSecureRandom()) {
    console.warn('[dm-crypto] pas de CSPRNG sur cet appareil — messagerie chiffrée indisponible')
    return null
  }
  try {
    const kp = newKeyPair()
    await _writeSecret(toBase64(kp.secretKey))
    _identity = { publicKeyB64: toBase64(kp.publicKey), secretKey: kp.secretKey }
    return _identity
  } catch (e) {
    console.warn('[dm-crypto] génération de la paire de clés impossible:', String(e))
    return null
  }
}

/**
 * Publie MA clé publique au registre (`POST /api/dm/pubkey`) — idempotent côté serveur.
 * Sans cette publication personne ne peut m'écrire : on la retente donc tant qu'elle n'a
 * pas réussi. Renvoie true si le serveur a bien la clé.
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

/**
 * Clé publique d'un correspondant (`GET /api/dm/pubkey/{id}`), mise en cache.
 * `null` = ce membre n'a pas encore activé sa messagerie (404) ou le registre est
 * injoignable — l'appelant distingue les deux via l'erreur journalisée.
 */
export async function peerPublicKey(peerId: string): Promise<string | null> {
  const cached = _peerKeys.get(peerId)
  if (cached) return cached
  try {
    const res = await api(`/api/dm/pubkey/${encodeURIComponent(peerId)}`, { method: 'GET' })
    const pk = typeof res?.pubkey === 'string' ? res.pubkey : null
    if (pk) _peerKeys.set(peerId, pk)
    return pk
  } catch (e: any) {
    if (e?.status !== 404) {
      console.warn(`[dm-crypto] GET /api/dm/pubkey/${peerId} a échoué (status=${e?.status ?? '?'})`)
    }
    return null
  }
}

/** Résolution par lot (`POST /api/dm/pubkeys`) — alimente le cache d'un coup. */
export async function primePeerKeys(peerIds: string[]): Promise<void> {
  const missing = peerIds.filter(id => id && !_peerKeys.has(id))
  if (!missing.length) return
  try {
    const res = await api('/api/dm/pubkeys', {
      method: 'POST',
      body: JSON.stringify({ user_ids: missing }),
    })
    const map = res?.pubkeys && typeof res.pubkeys === 'object' ? res.pubkeys : {}
    for (const k of Object.keys(map)) {
      if (typeof map[k] === 'string') _peerKeys.set(k, map[k])
    }
  } catch (e: any) {
    console.warn(`[dm-crypto] POST /api/dm/pubkeys a échoué (status=${e?.status ?? '?'})`)
  }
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

/** Purge (déconnexion) : l'identité reste sur l'appareil, seul le cache mémoire tombe. */
export function resetCache(): void {
  _identity = null
  _published = false
  _peerKeys.clear()
}
