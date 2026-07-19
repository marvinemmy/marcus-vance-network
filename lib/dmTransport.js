// dmTransport.js — Transport de la messagerie privée : dépôt, relève, acquittement.
//
// POURQUOI CE MODULE EXISTE SÉPARÉMENT DE dm.ts.
// Le transport était écrit directement dans `lib/dm.ts`, qui importe `expo-file-system` et
// `expo-secure-store` : INIMPORTABLE par Node. Faute de pouvoir l'exécuter, le test se
// rabattait sur des expressions régulières lancées contre le TEXTE SOURCE — `/'\/api\/dm\/send'/`
// passe au vert si la chaîne existe n'importe où, fût-ce dans une constante morte. Ça ne
// prouvait ni que `sendMessage` appelle la route, ni que le corps part, ni qu'un 404 est
// traité : très exactement le défaut d'origine que ce test prétendait verrouiller.
//
// Ici, TOUTES les dépendances sont INJECTÉES (`api`, `crypto`, `store`, `quarantine`). Le
// test pilote donc le vrai code avec un `api` espion et vérifie l'URL, la méthode, le corps
// et le comportement sur 404/500/timeout. Même motif que dmStore.js : le code qui tourne
// dans l'app est le code qu'exécute la preuve.
//
// ⚠️ Contrat serveur (server/app_routers/dm_router.py, préfixe /api/dm) :
//     POST /api/dm/pubkey  {pubkey}                    → {ok}
//     GET  /api/dm/pubkey/{id}                         → {user_id, pubkey}
//     POST /api/dm/send    {recipient_id, ciphertext}  → {ok, id}
//     GET  /api/dm/poll                                → {messages:[{id,sender_id,ciphertext,created_at}]}
//     POST /api/dm/ack     {ids:[...]}                 → {ok, deleted}

'use strict'

const SEND_URL = '/api/dm/send'
const POLL_URL = '/api/dm/poll'
const ACK_URL = '/api/dm/ack'

/**
 * @param deps.api        (path, options) => Promise<any> — lève avec `.status` sur erreur HTTP
 * @param deps.crypto     { publishPublicKey, resolvePeerKey, primePeerKeys, seal, open, myDisplayName? }
 * @param deps.store      DmStore
 * @param deps.quarantine Quarantine
 */
function createTransport(deps) {
  const { api, crypto, store, quarantine } = deps
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now()
  const log = deps.log || console

  let _lastError = null

  function noteError(url, e) {
    const status = (e && e.status) != null ? e.status : '?'
    const message = String((e && e.message) || e || 'erreur inconnue')
    _lastError = { url, status, message, at: now() }
    // `error` et non `warn` : une route de messagerie qui ne répond pas est un défaut
    // produit, pas une nuisance. Visible dans `adb logcat` / Metro dès le premier essai.
    log.error(`[dm] ${url} → HTTP ${status} : ${message}`)
    return _lastError
  }

  function lastTransportError() { return _lastError }

  /**
   * Envoie un message. Le message est TOUJOURS écrit en local d'abord.
   *
   * Sur le vocabulaire, qui n'est pas cosmétique : un succès ici signifie « le colis chiffré
   * est DÉPOSÉ sur le relais » (`relayed`), PAS « le destinataire l'a lu ». Nous n'avons
   * aucun accusé de déchiffrement dans le protocole, donc l'app n'a pas le droit d'afficher
   * « remis » — un accusé de TRANSPORT ne prouve rien sur le déchiffrement.
   */
  async function sendMessage(peerId, text, name) {
    const msg = await store.send(peerId, text, name)
    const fail = async (error, message) => {
      await store.setStatus(peerId, msg.id, { pending: false, failed: true })
      return { ok: false, error, message }
    }

    // Ma clé publique doit être au registre, sinon personne ne pourra me répondre.
    await crypto.publishPublicKey()

    const resolved = await crypto.resolvePeerKey(peerId)
    if (resolved && resolved.status === 'changed') {
      // TOFU : la clé publique du correspondant a CHANGÉ depuis la dernière fois. C'est soit
      // une réinstallation, soit un homme du milieu. On refuse d'envoyer — chiffrer pour la
      // nouvelle clé, ce serait chiffrer pour l'attaquant si c'en est un.
      return fail(
        'peer_key_changed',
        "La clé de sécurité de ce contact a changé. Vérifiez son empreinte avant d'écrire.",
      )
    }
    if (!resolved || !resolved.key) {
      return fail('no_peer_key', "Ce membre n'a pas encore activé sa messagerie privée.")
    }

    const displayName = crypto.myDisplayName ? await crypto.myDisplayName() : undefined
    const envelope = { v: 1, text, ts: msg.ts, name: displayName }
    const ciphertext = await crypto.seal(JSON.stringify(envelope), resolved.key)
    if (!ciphertext) {
      return fail('crypto_unavailable', 'Chiffrement impossible sur cet appareil — message non envoyé.')
    }

    try {
      await api(SEND_URL, {
        method: 'POST',
        body: JSON.stringify({ recipient_id: peerId, ciphertext }),
      })
      // `relayed` : déposé sur le relais. Volontairement PAS `delivered`.
      await store.setStatus(peerId, msg.id, { pending: false, relayed: true })
      return { ok: true, relayed: true }
    } catch (e) {
      const err = noteError(SEND_URL, e)
      if (e && e.status === 404) {
        return fail('no_peer_key', `Destinataire ou route introuvable (${SEND_URL}). Message conservé localement.`)
      }
      return fail('relay_unavailable', `Envoi impossible (${SEND_URL} → ${err.status}). Message conservé, réessayez.`)
    }
  }

  /**
   * Relève les colis, les déchiffre, les range, puis acquitte.
   *
   * INVARIANT : on n'acquitte QUE ce qui est à l'abri — rangé en clair dans le magasin, ou
   * conservé chiffré en quarantaine avec preuve de relecture. Un colis qu'on ne sait ni lire
   * ni mettre de côté RESTE sur le relais. Aucun contenu utilisateur n'est détruit sur un
   * chemin d'erreur.
   */
  async function sync() {
    await crypto.publishPublicKey()

    let inbox
    try {
      inbox = await api(POLL_URL, { method: 'GET' })
    } catch (e) {
      const err = noteError(POLL_URL, e)
      return {
        ok: false,
        received: 0,
        quarantined: 0,
        error: 'relay_unavailable',
        message: `Synchronisation impossible (${POLL_URL} → ${err.status}).`,
      }
    }

    const items = (inbox && Array.isArray(inbox.messages)) ? inbox.messages : []
    const delivered = []
    let received = 0
    let quarantined = 0
    let keyChanged = 0

    const senders = Array.from(new Set(
      items.map(it => (it && typeof it.sender_id === 'string' ? it.sender_id : '')).filter(Boolean)
    ))
    if (senders.length) await crypto.primePeerKeys(senders)

    // Met un colis à l'abri ; n'autorise l'acquittement que si c'est PROUVÉ.
    const mettreEnQuarantaine = async (it, reason) => {
      let sauve = false
      try {
        sauve = await quarantine.put({
          id: it.id, senderId: it.sender_id, ciphertext: it.ciphertext, reason,
        })
      } catch { sauve = false }
      if (sauve) {
        quarantined += 1
        log.error(`[dm] colis ${it.id} de ${it.sender_id} : ${reason} — mis en quarantaine locale (conservé)`)
        if (typeof it.id === 'string') delivered.push(it.id)
      } else {
        // Pas de preuve de conservation → PAS d'acquittement. Le relais le regardera.
        log.error(`[dm] colis ${it.id} de ${it.sender_id} : ${reason} — quarantaine IMPOSSIBLE, colis laissé sur le relais`)
      }
      return sauve
    }

    for (const it of items) {
      if (!it || typeof it.sender_id !== 'string' || typeof it.ciphertext !== 'string') continue

      const resolved = await crypto.resolvePeerKey(it.sender_id)
      if (resolved && resolved.status === 'changed') {
        keyChanged += 1
        await mettreEnQuarantaine(it, 'peer_key_changed')
        continue
      }
      if (!resolved || !resolved.key) {
        await mettreEnQuarantaine(it, 'no_sender_key')
        continue
      }

      const plain = await crypto.open(it.ciphertext, resolved.key)
      if (plain === null) {
        await mettreEnQuarantaine(it, 'undecryptable')
        continue
      }

      let env = {}
      try { env = JSON.parse(plain) } catch { env = { text: plain } }
      const text = typeof env.text === 'string' ? env.text : plain
      const ts = typeof env.ts === 'number'
        ? env.ts
        : (Date.parse(String((it && it.created_at) || '')) || now())

      let stored
      try {
        stored = await store.receive(
          it.sender_id, text, ts, typeof env.name === 'string' ? env.name : undefined, it.id,
        )
      } catch (e) {
        // Écriture locale impossible : surtout PAS d'acquittement, le relais re-livrera.
        log.error(`[dm] colis ${it.id} : rangement local impossible (${String(e)}) — non acquitté`)
        continue
      }
      if (stored !== null) received += 1
      if (typeof it.id === 'string') delivered.push(it.id)
    }

    if (delivered.length) {
      try {
        await api(ACK_URL, { method: 'POST', body: JSON.stringify({ ids: delivered }) })
      } catch (e) {
        // Non fatal : tout est déjà à l'abri en local, ce sera ré-acquitté au prochain
        // passage. Mais ça se journalise — un ack qui ne passe jamais fait enfler le relais.
        noteError(ACK_URL, e)
      }
    }

    return { ok: true, received, quarantined, keyChanged }
  }

  return { sendMessage, sync, lastTransportError, SEND_URL, POLL_URL, ACK_URL }
}

module.exports = { createTransport, SEND_URL, POLL_URL, ACK_URL }
