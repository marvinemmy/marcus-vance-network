/**
 * p2p-crypto.ts — Chiffrement E2E session Élise ↔ nœuds P2P.
 *
 * X25519 ECDH + NaCl Box (XSalsa20-Poly1305) via tweetnacl.
 * Compatible avec le serveur Python PyNaCl — les deux encapsulent libsodium.
 *
 * Flow handshake :
 *   1. Mobile génère une paire de clés éphémère X25519
 *   2. Envoie sa clé publique (base64) dans le message handshake
 *   3. Reçoit la clé publique du serveur dans handshake_ack
 *   4. Calcule la clé de session partagée (nacl.box.before)
 *   5. Toutes les tâches reçues/envoyées sont chiffrées avec cette clé
 */

import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64 } from 'tweetnacl-util'

type Session = {
  sharedKey: Uint8Array  // clé partagée précomputée (32 bytes)
}

let _keyPair: { publicKey: Uint8Array; secretKey: Uint8Array } | null = null
let _session: Session | null = null

// ── Gestion de la paire de clés ──────────────────────────────────────────────

/** Génère (ou retourne) la paire de clés éphémère de cette session. */
export function getOrCreateKeyPair(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  if (!_keyPair) {
    _keyPair = nacl.box.keyPair()
  }
  return _keyPair
}

/** Retourne la clé publique encodée en base64 (à envoyer au serveur dans le handshake). */
export function getPublicKeyBase64(): string {
  return encodeBase64(getOrCreateKeyPair().publicKey)
}

// ── Établissement de session ──────────────────────────────────────────────────

/**
 * Initialise la session à partir de la clé publique base64 du serveur.
 * nacl.box.before() calcule la même clé partagée que le serveur (ECDH X25519).
 */
export function initSession(serverPubKeyBase64: string): void {
  const kp = getOrCreateKeyPair()
  const serverPub = decodeBase64(serverPubKeyBase64)
  const sharedKey = nacl.box.before(serverPub, kp.secretKey)
  _session = { sharedKey }
}

export function hasSession(): boolean {
  return _session !== null
}

/** Efface la session et la paire de clés (à appeler à la déconnexion). */
export function clearSession(): void {
  _session = null
  _keyPair = null
}

// ── Chiffrement / Déchiffrement ───────────────────────────────────────────────

/**
 * Chiffre une chaîne JSON pour le serveur.
 * Format wire : base64( nonce[24] + ciphertext+MAC )
 * Compatible avec PyNaCl box.decrypt() côté serveur.
 */
export function encryptPayload(data: string): string | null {
  if (!_session) return null
  try {
    const nonce    = nacl.randomBytes(nacl.box.nonceLength)  // 24 bytes aléatoires
    const message  = new TextEncoder().encode(data)
    const cipher   = nacl.box.after(message, nonce, _session.sharedKey)
    // Préfixer le nonce — PyNaCl attend [nonce(24)][ciphertext+MAC]
    const combined = new Uint8Array(nonce.length + cipher.length)
    combined.set(nonce)
    combined.set(cipher, nonce.length)
    return encodeBase64(combined)
  } catch {
    return null
  }
}

/**
 * Déchiffre un payload base64 reçu du serveur.
 * Le serveur (PyNaCl box.encrypt) préfixe le nonce de 24 bytes.
 */
export function decryptPayload(b64Data: string): string | null {
  if (!_session) return null
  try {
    const combined = decodeBase64(b64Data)
    const nonce    = combined.slice(0, nacl.box.nonceLength)
    const cipher   = combined.slice(nacl.box.nonceLength)
    const plain    = nacl.box.open.after(cipher, nonce, _session.sharedKey)
    if (!plain) return null
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
