// dmTrust.js — Confiance dans les clés publiques des correspondants (TOFU).
//
// LE PROBLÈME QUE CE MODULE RÉSOUT.
// Un chiffrement de bout en bout ne vaut RIEN si l'on accepte aveuglément la clé publique
// que le serveur nous tend. Le serveur (ou quiconque le compromet) peut répondre SA propre
// clé à la place de celle du correspondant : il déchiffre alors chaque message, le re-chiffre
// pour le vrai destinataire et le relaie. Ni l'expéditeur ni le destinataire ne voient quoi
// que ce soit. C'est un MITM total, et il est INDÉTECTABLE tant que la clé n'est ni épinglée
// ni comparable de visu.
//
// LA RÉPONSE : TOFU (Trust On First Use), le modèle de SSH et de Signal.
//   - Première clé vue pour un pair → on l'ÉPINGLE sur l'appareil (persistée).
//   - Chaque résolution ultérieure la COMPARE à l'épinglée.
//   - Si elle CHANGE → on garde l'ancienne, on refuse d'envoyer, et on exige une
//     confirmation explicite de l'utilisateur. Un changement est légitime (réinstallation)
//     ou hostile (MITM) : le code ne peut pas trancher, l'humain si — à condition qu'on le
//     lui DISE au lieu de basculer en silence.
//   - L'empreinte (`fingerprint`) donne le moyen de vérifier hors-bande : deux personnes
//     lisent la même suite de groupes ; si elles diffèrent, quelqu'un est au milieu.
//
// Ce que TOFU NE protège PAS : le tout premier échange avec un pair (si le serveur ment dès
// la première résolution, on épingle la clé de l'attaquant). Seule la comparaison d'empreinte
// hors-bande ferme ce trou — d'où l'écran d'empreinte. On le dit plutôt que de le masquer.
//
// Module PUR (CommonJS, zéro dépendance react-native) pour être exécuté TEL QUEL par Node
// dans scripts/test-dm-transport.mjs — même motif que dmStore.js.

'use strict'

// ── SHA-256 (implémentation pure) ────────────────────────────────────────────
//
// Pourquoi pas `node:crypto` ni `expo-crypto` : ce code doit produire EXACTEMENT le même
// résultat dans Hermes (téléphone) et dans Node (test). Une implémentation unique et pure
// supprime la classe de bugs « l'empreinte affichée n'est pas celle qui est testée ».
// Le test la confronte au SHA-256 de `node:crypto` sur des vecteurs — si elle dérive, rouge.

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(x, n) { return (x >>> n) | (x << (32 - n)) }

/** SHA-256 d'un Uint8Array → Uint8Array(32). */
function sha256(bytes) {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const len = bytes.length
  // Bourrage : 0x80, des zéros, puis la longueur en BITS sur 64 bits big-endian.
  const withPad = new Uint8Array((((len + 8) >> 6) + 1) << 6)
  withPad.set(bytes)
  withPad[len] = 0x80
  const bitsHi = Math.floor((len / 0x20000000))
  const bitsLo = (len << 3) >>> 0
  const dv = new DataView(withPad.buffer)
  dv.setUint32(withPad.length - 8, bitsHi, false)
  dv.setUint32(withPad.length - 4, bitsLo, false)

  const w = new Uint32Array(64)
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      hh = g; g = f; f = e; e = (d + t1) >>> 0
      d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0
  }
  const out = new Uint8Array(32)
  const odv = new DataView(out.buffer)
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i], false)
  return out
}

function hex(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0')
  return s
}

// Décodage base64 sans dépendance (les clés sont du base64 standard, 32 octets → 44 car.).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function b64decode(s) {
  const clean = String(s).replace(/[^A-Za-z0-9+/]/g, '')
  const out = []
  let buf = 0, bits = 0
  for (const ch of clean) {
    const v = B64.indexOf(ch)
    if (v < 0) continue
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff) }
  }
  return new Uint8Array(out)
}

/**
 * Empreinte VÉRIFIABLE d'une conversation : SHA-256 des DEUX clés publiques, triées pour que
 * les deux téléphones affichent rigoureusement la même chaîne (sans tri, chacun verrait une
 * empreinte différente et la comparaison hors-bande serait impossible).
 *
 * Rendu : 10 groupes de 4 chiffres hexadécimaux majuscules (160 bits affichés sur 256
 * calculés) — assez pour qu'une collision soit hors de portée, assez court pour être lu à
 * voix haute au téléphone ou comparé visuellement.
 */
function fingerprint(aPubB64, bPubB64) {
  if (!aPubB64 || !bPubB64) return null
  const a = b64decode(aPubB64)
  const b = b64decode(bPubB64)
  // Tri lexicographique des deux clés brutes → ordre identique des deux côtés.
  let first = a, second = b
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) { if (a[i] > b[i]) { first = b; second = a } break }
  }
  const joined = new Uint8Array(first.length + second.length)
  joined.set(first)
  joined.set(second, first.length)
  const h = hex(sha256(joined)).toUpperCase()
  return (h.slice(0, 40).match(/.{4}/g) || []).join(' ')
}

// ── Épinglage des clés (TOFU) ────────────────────────────────────────────────

const STATUS = {
  FIRST_SEEN: 'first_seen',  // jamais vue → épinglée maintenant
  PINNED: 'pinned',          // identique à l'épinglée → sûre
  CHANGED: 'changed',        // DIFFÉRENTE de l'épinglée → suspecte, on refuse
  UNKNOWN: 'unknown',        // le serveur n'a rien rendu
}

function emptyTrust() { return { peers: {} } }

function parseTrust(raw) {
  if (!raw) return emptyTrust()
  let o
  try { o = JSON.parse(raw) } catch { return emptyTrust() }
  if (!o || typeof o !== 'object' || !o.peers || typeof o.peers !== 'object') return emptyTrust()
  const peers = {}
  for (const id of Object.keys(o.peers)) {
    const p = o.peers[id]
    if (!p || typeof p !== 'object' || typeof p.key !== 'string' || !p.key) continue
    peers[id] = {
      key: p.key,
      firstSeen: typeof p.firstSeen === 'number' ? p.firstSeen : 0,
      confirmedAt: typeof p.confirmedAt === 'number' ? p.confirmedAt : 0,
    }
  }
  return { peers }
}

/**
 * Registre local des clés épinglées. `storage` = { read(), write(data) } (fichier appareil
 * en production, mémoire dans les tests).
 */
class TrustStore {
  constructor(storage, opts) {
    this._storage = storage
    this._cache = null
    const o = opts || {}
    this._now = typeof o.now === 'function' ? o.now : () => Date.now()
  }

  async _load() {
    if (this._cache) return this._cache
    let raw = null
    try { raw = await this._storage.read() } catch { raw = null }
    this._cache = parseTrust(raw)
    return this._cache
  }

  async _persist() {
    try { await this._storage.write(JSON.stringify(this._cache || emptyTrust())) } catch {}
  }

  /** Clé épinglée pour ce pair, ou null. */
  async pinned(peerId) {
    const st = await this._load()
    const p = st.peers[peerId]
    return p ? p.key : null
  }

  /**
   * Confronte la clé rendue par le serveur à celle épinglée sur l'appareil.
   * Renvoie { key, status, pinnedKey, proposedKey } :
   *   - `key` est la clé À UTILISER — jamais la clé « proposée » quand elle a changé,
   *     sinon le refus ne servirait à rien.
   */
  async resolve(peerId, serverKeyB64) {
    const st = await this._load()
    const p = st.peers[peerId]
    if (!serverKeyB64 || typeof serverKeyB64 !== 'string') {
      return { key: p ? p.key : null, status: p ? STATUS.PINNED : STATUS.UNKNOWN, pinnedKey: p ? p.key : null, proposedKey: null }
    }
    if (!p) {
      st.peers[peerId] = { key: serverKeyB64, firstSeen: this._now(), confirmedAt: 0 }
      await this._persist()
      return { key: serverKeyB64, status: STATUS.FIRST_SEEN, pinnedKey: serverKeyB64, proposedKey: serverKeyB64 }
    }
    if (p.key === serverKeyB64) {
      return { key: p.key, status: STATUS.PINNED, pinnedKey: p.key, proposedKey: serverKeyB64 }
    }
    // La clé a changé sous nos pieds. On NE bascule PAS : on garde l'épinglée et on alerte.
    return { key: p.key, status: STATUS.CHANGED, pinnedKey: p.key, proposedKey: serverKeyB64 }
  }

  /**
   * L'utilisateur a explicitement accepté la nouvelle clé (après avoir, idéalement, comparé
   * l'empreinte hors-bande). C'est le SEUL chemin qui remplace une clé épinglée.
   */
  async confirmChange(peerId, newKeyB64) {
    if (!newKeyB64) return false
    const st = await this._load()
    st.peers[peerId] = { key: newKeyB64, firstSeen: this._now(), confirmedAt: this._now() }
    await this._persist()
    return true
  }

  /** Oublie l'épinglage d'un pair (réinitialisation assumée). */
  async forget(peerId) {
    const st = await this._load()
    delete st.peers[peerId]
    await this._persist()
  }

  reset() { this._cache = null }
}

module.exports = { TrustStore, STATUS, fingerprint, sha256, hex, b64decode, parseTrust, emptyTrust }
