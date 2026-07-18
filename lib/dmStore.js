// dmStore.js — Cœur PUR de la messagerie privée entre membres.
//
// Volontairement en JavaScript CommonJS (pas .ts) : c'est le VRAI code qui tourne dans
// l'app (Metro le bundle comme n'importe quel module), et il est importable TEL QUEL par
// Node (`require`) pour la preuve — aucune ré-écriture, aucun type-erase fragile. Les types
// pour l'éditeur/TS sont dans `dmStore.d.ts` à côté.
//
// Décision produit (Marvin) : les messages sont stockés SUR LE TÉLÉPHONE. Le serveur ne
// conserve PAS le contenu — au mieux un relais éphémère de transport (cf. lib/dm.ts). Ce
// module ne connaît QUE le stockage local, via une interface `storage` injectée
// (`read()`/`write()`), ce qui le rend testable hors-ligne sans react-native.
//
// Forme de l'état persistant (un seul document JSON) :
//   { peers: { [peerId]: { name, read /* ts lu jusqu'où */, messages: DmMessage[] } } }
// DmMessage : { id, peerId, dir:'in'|'out', text, ts, pending?, failed? }

'use strict'

function emptyState() {
  return { peers: {} }
}

// Analyse défensive : un JSON corrompu / d'une version antérieure ne doit JAMAIS faire
// planter la messagerie — on retombe sur un état vide plutôt que de lever.
function parseState(raw) {
  if (!raw) return emptyState()
  let o
  try { o = JSON.parse(raw) } catch { return emptyState() }
  if (!o || typeof o !== 'object' || !o.peers || typeof o.peers !== 'object') return emptyState()
  const peers = {}
  for (const peerId of Object.keys(o.peers)) {
    const p = o.peers[peerId]
    if (!p || typeof p !== 'object') continue
    const messages = Array.isArray(p.messages) ? p.messages.filter(m =>
      m && typeof m.id === 'string' && typeof m.text === 'string' &&
      (m.dir === 'in' || m.dir === 'out') && typeof m.ts === 'number'
    ) : []
    peers[peerId] = {
      name: typeof p.name === 'string' && p.name ? p.name : 'Membre',
      read: typeof p.read === 'number' ? p.read : 0,
      messages,
    }
  }
  return { peers }
}

class DmStore {
  constructor(storage, opts) {
    this._storage = storage
    this._cache = null
    const o = opts || {}
    this._now = typeof o.now === 'function' ? o.now : () => Date.now()
    let seq = 0
    this._id = typeof o.id === 'function' ? o.id : () => {
      seq += 1
      return 'm_' + this._now().toString(36) + '_' + seq.toString(36) +
        '_' + Math.random().toString(36).slice(2, 8)
    }
  }

  async _load() {
    if (this._cache) return this._cache
    const raw = await this._storage.read()
    this._cache = parseState(raw)
    return this._cache
  }

  async _persist() {
    await this._storage.write(JSON.stringify(this._cache || emptyState()))
  }

  _peer(st, peerId, name) {
    let p = st.peers[peerId]
    if (!p) {
      p = { name: (name && String(name)) || 'Membre', read: 0, messages: [] }
      st.peers[peerId] = p
    } else if (name) {
      p.name = String(name)
    }
    return p
  }

  // Fil d'une conversation, trié chronologiquement (ancien → récent).
  async getThread(peerId) {
    const st = await this._load()
    const p = st.peers[peerId]
    if (!p) return []
    return p.messages.slice().sort((a, b) => a.ts - b.ts)
  }

  // Écrit un message SORTANT localement (persistance immédiate, garantie sur l'appareil).
  // Retourne le message créé (avec `pending:true` — le transport le confirmera/échouera).
  async send(peerId, text, name) {
    const st = await this._load()
    const p = this._peer(st, peerId, name)
    const msg = { id: this._id(), peerId, dir: 'out', text: String(text), ts: this._now(), pending: true }
    p.messages.push(msg)
    await this._persist()
    return msg
  }

  // Ingest un message ENTRANT (tiré du relais éphémère). Idempotent : un même `id` n'est
  // jamais dupliqué (le relais peut re-livrer). Retourne le message, ou null si déjà connu.
  async receive(peerId, text, ts, name, id) {
    const st = await this._load()
    const p = this._peer(st, peerId, name)
    const mid = (id && String(id)) || this._id()
    if (p.messages.some(m => m.id === mid)) return null
    const msg = { id: mid, peerId, dir: 'in', text: String(text), ts: typeof ts === 'number' ? ts : this._now() }
    p.messages.push(msg)
    await this._persist()
    return msg
  }

  // Met à jour l'état d'un message sortant (confirmation / échec de transport).
  async setStatus(peerId, id, patch) {
    const st = await this._load()
    const p = st.peers[peerId]
    if (!p) return
    const m = p.messages.find(x => x.id === id)
    if (!m) return
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'pending')) m.pending = !!patch.pending
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'failed')) m.failed = !!patch.failed
    await this._persist()
  }

  // Marque la conversation comme lue jusqu'au dernier message connu.
  async markRead(peerId) {
    const st = await this._load()
    const p = st.peers[peerId]
    if (!p) return
    let maxTs = p.read
    for (const m of p.messages) if (m.ts > maxTs) maxTs = m.ts
    p.read = maxTs
    await this._persist()
  }

  // Liste des conversations, plus récente d'abord, avec compteur de non-lus (entrants
  // postérieurs au marque-page `read`).
  async listConversations() {
    const st = await this._load()
    const out = []
    for (const peerId of Object.keys(st.peers)) {
      const p = st.peers[peerId]
      if (!p.messages.length) continue
      const sorted = p.messages.slice().sort((a, b) => a.ts - b.ts)
      const last = sorted[sorted.length - 1]
      let unread = 0
      for (const m of sorted) if (m.dir === 'in' && m.ts > p.read) unread += 1
      out.push({
        peerId,
        name: p.name,
        lastText: last.text,
        lastTs: last.ts,
        unread,
        outgoing: last.dir === 'out',
      })
    }
    return out.sort((a, b) => b.lastTs - a.lastTs)
  }

  // Total de messages non lus, toutes conversations confondues (badge d'entrée).
  async totalUnread() {
    const convos = await this.listConversations()
    let n = 0
    for (const c of convos) n += c.unread
    return n
  }

  // Vide le cache mémoire → force une relecture depuis le stockage (utile pour prouver la
  // persistance : on relit avec une instance neuve).
  reset() {
    this._cache = null
  }
}

module.exports = { DmStore, parseState, emptyState }
