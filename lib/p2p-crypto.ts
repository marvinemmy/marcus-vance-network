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
// `tweetnacl-util` est un module CommonJS. L'import NOMMÉ (`import { encodeBase64 }`) marche
// sous Metro/Babel mais casse dès qu'un runtime ESM strict charge ce fichier — c'est le cas
// de Node, donc de scripts/test-dm-transport.mjs qui exerce la vraie crypto. On passe par
// l'import par défaut, valable dans les deux mondes : sans lui, la crypto de la messagerie
// serait à nouveau du code que rien n'exécute.
import naclUtil from 'tweetnacl-util'
const { encodeBase64, decodeBase64 } = naclUtil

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

// ── Boîtes PAR-PAIR (messagerie privée membre↔membre) ────────────────────────
//
// Les fonctions ci-dessus portent UNE session (singleton `_session`) : c'est le modèle
// « mobile ↔ un nœud P2P ». La messagerie privée, elle, a autant de correspondants que de
// contacts — il n'y a donc pas de session unique à précalculer. On expose ici les mêmes
// primitives NaCl box, mais SANS état : la paire d'identité et la clé publique du pair sont
// passées à chaque appel (`lib/dm-crypto.ts` s'occupe de les conserver).
//
// Format de fil IDENTIQUE à celui du reste du système, et à celui que vérifie
// `server/tests/test_dm_relay.py` : base64( nonce[24] ‖ box(message, nonce, pubPair, skMoi) ).
// Interopérable avec PyNaCl `Box(sk, pk).encrypt(msg, nonce)` (dont `.ciphertext` exclut le
// nonce, d'où la concaténation explicite des deux côtés).

/** Une paire de clés X25519 neuve, destinée à être PERSISTÉE (identité durable). */
export function newKeyPair(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return nacl.box.keyPair()
}

/** Reconstruit une paire à partir de la clé privée seule (32 octets). */
export function keyPairFromSecret(secretKey: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return nacl.box.keyPair.fromSecretKey(secretKey)
}

export function toBase64(raw: Uint8Array): string {
  return encodeBase64(raw)
}

export function fromBase64(b64: string): Uint8Array {
  return decodeBase64(b64)
}

/**
 * Le générateur aléatoire cryptographique est-il disponible ?
 *
 * tweetnacl LÈVE (« no PRNG ») si l'environnement n'expose pas `crypto.getRandomValues`.
 * On préfère le savoir AVANT de générer une identité : sans CSPRNG on refuse de chiffrer
 * plutôt que de fabriquer des clés devinables (et on le DIT à l'utilisateur).
 */
export function hasSecureRandom(): boolean {
  try {
    return nacl.randomBytes(1).length === 1
  } catch {
    return false
  }
}

/**
 * Chiffre `plaintext` À DESTINATION du détenteur de `theirPublicKeyB64`, signé
 * implicitement par `mySecretKey` (le destinataire ne peut ouvrir la box que s'il connaît
 * la clé publique de l'expéditeur). Renvoie le fil base64, ou null si la crypto échoue.
 */
export function sealTo(plaintext: string, theirPublicKeyB64: string, mySecretKey: Uint8Array): string | null {
  try {
    const theirPub = decodeBase64(theirPublicKeyB64)
    const nonce    = nacl.randomBytes(nacl.box.nonceLength)
    const message  = new TextEncoder().encode(plaintext)
    const cipher   = nacl.box(message, nonce, theirPub, mySecretKey)
    if (!cipher) return null
    const wire = new Uint8Array(nonce.length + cipher.length)
    wire.set(nonce)
    wire.set(cipher, nonce.length)
    return encodeBase64(wire)
  } catch {
    return null
  }
}

// ── Chiffrement SYMÉTRIQUE local (repli de stockage) ─────────────────────────
//
// Sert à protéger la clé privée d'identité quand — et SEULEMENT quand — SecureStore
// (Android Keystore) s'est révélé incapable de la conserver et qu'il faut se rabattre sur un
// fichier. Format de fil identique au reste : base64( nonce[24] ‖ secretbox ).

/** Chiffre `plaintext` avec une clé symétrique de 32 octets. */
export function secretboxSeal(plaintext: string, key32: Uint8Array): string | null {
  try {
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
    const box = nacl.secretbox(new TextEncoder().encode(plaintext), nonce, key32)
    if (!box) return null
    const wire = new Uint8Array(nonce.length + box.length)
    wire.set(nonce)
    wire.set(box, nonce.length)
    return encodeBase64(wire)
  } catch {
    return null
  }
}

/** Ouvre un fil produit par `secretboxSeal`. null si altéré ou mauvaise clé. */
export function secretboxOpen(wireB64: string, key32: Uint8Array): string | null {
  try {
    const wire = decodeBase64(wireB64)
    const nonce = wire.slice(0, nacl.secretbox.nonceLength)
    const box = wire.slice(nacl.secretbox.nonceLength)
    const plain = nacl.secretbox.open(box, nonce, key32)
    if (!plain) return null
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}

/** Octets aléatoires cryptographiques (sel de dérivation, etc.). */
export function randomBytes(n: number): Uint8Array {
  return nacl.randomBytes(n)
}

/**
 * Ouvre un fil reçu de `theirPublicKeyB64`. Renvoie null si le colis a été altéré, s'il ne
 * vient pas de ce pair, ou s'il n'est pas pour nous — jamais d'exception : un colis
 * indéchiffrable ne doit pas casser la synchro des autres.
 */
export function openFrom(wireB64: string, theirPublicKeyB64: string, mySecretKey: Uint8Array): string | null {
  try {
    const theirPub = decodeBase64(theirPublicKeyB64)
    const wire     = decodeBase64(wireB64)
    const nonce    = wire.slice(0, nacl.box.nonceLength)
    const cipher   = wire.slice(nacl.box.nonceLength)
    const plain    = nacl.box.open(cipher, nonce, theirPub, mySecretKey)
    if (!plain) return null
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
