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
//
// ⚠️ « Ne pas planter » ne veut PAS dire « purger en silence ». Cette fonction reste
// tolérante (contrat public, utilisé par tools/messaging_dm_proof.mjs), mais le CHARGEMENT
// passe désormais par `strictParse` : lui DISTINGUE « rien à lire » (installation neuve) de
// « illisible » (corruption), pour qu'une corruption déclenche la reprise sur sauvegarde au
// lieu d'effacer toutes les conversations. Confondre les deux, c'est exactement ce qui
// transformait une écriture interrompue en perte totale et muette de l'historique.
function parseState(raw) {
  const st = strictParse(raw)
  return st === null ? emptyState() : st
}

// Renvoie null si `raw` est présent mais ILLISIBLE ; emptyState() si `raw` est vide/absent.
function strictParse(raw) {
  if (raw === null || raw === undefined || raw === '') return emptyState()
  let o
  try { o = JSON.parse(raw) } catch { return null }
  if (!o || typeof o !== 'object' || !o.peers || typeof o.peers !== 'object') return null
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
    this._loading = null
    // Dernier contenu dont on SAIT qu'il est intègre : il devient la génération N-1
    // (`.bak`) avant chaque nouvelle écriture.
    this._lastGood = null
    // Les écritures sont CHAÎNÉES : deux messages envoyés coup sur coup ne doivent pas
    // écrire le même fichier en même temps (dernier arrivé = état tronqué ou entrelacé).
    this._queue = Promise.resolve()
    this._recovery = null
    const o = opts || {}
    this._now = typeof o.now === 'function' ? o.now : () => Date.now()
    let seq = 0
    this._id = typeof o.id === 'function' ? o.id : () => {
      seq += 1
      return 'm_' + this._now().toString(36) + '_' + seq.toString(36) +
        '_' + Math.random().toString(36).slice(2, 8)
    }
  }

  /**
   * Dernier incident de chargement, ou null. `{ kind, recovered, peers }` :
   *   - kind 'recovered_from_backup' → le fichier principal était illisible, la génération
   *     N-1 a repris la main (on a perdu au plus les derniers messages, pas TOUT).
   *   - kind 'unrecoverable' → principal ET sauvegarde illisibles. On repart vide, mais on
   *     le DIT : un écran peut le signaler au lieu de laisser croire à une boîte vide.
   */
  lastRecovery() { return this._recovery }

  /**
   * Charge l'état, UNE SEULE FOIS même si plusieurs appels concurrents arrivent.
   *
   * Sans mémoïsation du chargement en cours, cinq envois simultanés déclenchaient cinq
   * lectures : chacune construisait SON état et écrasait le précédent — quatre conversations
   * sur cinq disparaissaient. (Défaut trouvé par le test « écritures concurrentes », pas par
   * relecture : c'est précisément ce qu'apporte un test qui EXÉCUTE le code.)
   */
  _load() {
    if (this._cache) return Promise.resolve(this._cache)
    if (!this._loading) {
      this._loading = this._doLoad().finally(() => { this._loading = null })
    }
    return this._loading
  }

  async _doLoad() {
    if (this._cache) return this._cache
    let raw = null
    try { raw = await this._storage.read() } catch { raw = null }

    let st = strictParse(raw)
    if (st === null) {
      // Le fichier principal existe mais ne se relit pas : app tuée pendant l'écriture,
      // disque plein, secteur abîmé… On tente la génération précédente AVANT de conclure.
      let bak = null
      if (typeof this._storage.readBackup === 'function') {
        try { bak = await this._storage.readBackup() } catch { bak = null }
      }
      const fromBak = strictParse(bak)
      if (fromBak !== null && bak) {
        st = fromBak
        this._recovery = {
          kind: 'recovered_from_backup',
          at: this._now(),
          peers: Object.keys(st.peers).length,
        }
      } else {
        st = emptyState()
        this._recovery = { kind: 'unrecoverable', at: this._now(), peers: 0 }
      }
    }

    this._cache = st
    this._lastGood = JSON.stringify(st)
    return this._cache
  }

  /**
   * Persiste l'état. Chaîné (jamais deux écritures concurrentes) et précédé de la copie de
   * la génération N-1 en sauvegarde. L'ATOMICITÉ de l'écriture elle-même (fichier temporaire
   * + renommage) appartient au `storage` injecté : ce module ne connaît pas le disque.
   */
  _persist() {
    const data = JSON.stringify(this._cache || emptyState())
    this._queue = this._queue.then(async () => {
      if (this._lastGood !== null && typeof this._storage.writeBackup === 'function') {
        try { await this._storage.writeBackup(this._lastGood) } catch {}
      }
      await this._storage.write(data)
      this._lastGood = data
    }).catch(() => {})
    return this._queue
  }

  /** Attend que toutes les écritures en attente soient terminées (tests, fermeture d'app). */
  async flush() { await this._queue }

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
    // `relayed` = déposé sur le relais. Ce n'est PAS « remis » : le protocole n'a aucun
    // accusé de déchiffrement, l'UI n'a donc pas le droit d'annoncer une remise.
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'relayed')) m.relayed = !!patch.relayed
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

// ── Quarantaine des colis illisibles ─────────────────────────────────────────
//
// POURQUOI. Un colis qu'on ne sait pas déchiffrer était ACQUITTÉ, donc EFFACÉ du relais :
// le contenu disparaissait pour toujours, alors que l'expéditeur avait vu « envoyé ». Or
// « je ne sais pas le lire MAINTENANT » n'est pas « il faut le détruire » : la cause est
// souvent réparable (identité régénérée, clé du pair pas encore épinglée, horloge, bug de
// format). On conserve donc le CHIFFRÉ BRUT localement AVANT tout acquittement.
//
// Règle dure : `put()` ne rend `true` que si le colis est RELU depuis le stockage. Tant
// qu'on n'a pas cette preuve, l'appelant n'acquitte pas — le colis reste sur le relais.
// Mieux vaut un doublon (dédupliqué par `id`) qu'une perte définitive.

const QUARANTINE_MAX = 200

function parseQuarantine(raw) {
  if (!raw) return { items: [] }
  let o
  try { o = JSON.parse(raw) } catch { return { items: [] } }
  if (!o || !Array.isArray(o.items)) return { items: [] }
  return {
    items: o.items.filter(it =>
      it && typeof it.id === 'string' && typeof it.ciphertext === 'string'
    ),
  }
}

class Quarantine {
  constructor(storage, opts) {
    this._storage = storage
    this._cache = null
    this._loading = null
    const o = opts || {}
    this._now = typeof o.now === 'function' ? o.now : () => Date.now()
    this._max = typeof o.max === 'number' ? o.max : QUARANTINE_MAX
  }

  // Mémoïsé comme DmStore._load : deux colis mis de côté en même temps ne doivent pas
  // partir de deux états différents (le second effacerait le premier).
  _load() {
    if (this._cache) return Promise.resolve(this._cache)
    if (!this._loading) {
      this._loading = this._doLoad().finally(() => { this._loading = null })
    }
    return this._loading
  }

  async _doLoad() {
    if (this._cache) return this._cache
    let raw = null
    try { raw = await this._storage.read() } catch { raw = null }
    this._cache = parseQuarantine(raw)
    return this._cache
  }

  /**
   * Met un colis chiffré de côté. Renvoie true SEULEMENT si la relecture le confirme —
   * c'est cette valeur qui autorise (ou non) l'acquittement au relais.
   */
  async put(entry) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.ciphertext !== 'string') return false
    const st = await this._load()
    if (st.items.some(it => it.id === entry.id)) return true  // déjà conservé
    if (st.items.length >= this._max) {
      // Plein : on refuse plutôt que d'évincer un colis déjà mis à l'abri. Le nouveau reste
      // sur le relais (non acquitté) — rien n'est détruit d'aucun côté.
      return false
    }
    const item = {
      id: entry.id,
      senderId: typeof entry.senderId === 'string' ? entry.senderId : '',
      ciphertext: entry.ciphertext,
      reason: typeof entry.reason === 'string' ? entry.reason : 'undecryptable',
      at: this._now(),
    }
    const next = { items: st.items.concat([item]) }
    try {
      await this._storage.write(JSON.stringify(next))
    } catch {
      return false
    }
    // Preuve de persistance : on RELIT. Une écriture « avalée en silence » (le cas réel des
    // Android bas de gamme documenté dans api-client.ts) serait sinon prise pour un succès.
    let relu = null
    try { relu = await this._storage.read() } catch { return false }
    const check = parseQuarantine(relu)
    if (!check.items.some(it => it.id === entry.id)) return false
    this._cache = check
    return true
  }

  async count() { return (await this._load()).items.length }
  async list() { return (await this._load()).items.slice() }

  /** Retire un colis (après déchiffrement réussi lors d'une reprise). */
  async remove(id) {
    const st = await this._load()
    const next = { items: st.items.filter(it => it.id !== id) }
    try { await this._storage.write(JSON.stringify(next)) } catch { return false }
    this._cache = next
    return true
  }

  reset() { this._cache = null }
}

module.exports = { DmStore, Quarantine, parseState, strictParse, parseQuarantine, emptyState }
