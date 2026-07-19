/**
 * test-dm-transport.mjs — La messagerie privée : transport, confiance (anti-MITM),
 * non-destruction des messages, chiffrement.
 *
 * CE QUE CE FICHIER FAISAIT DE FAUX AVANT, ET QUI EST CORRIGÉ ICI.
 * 11 de ses 17 vérifications étaient des EXPRESSIONS RÉGULIÈRES lancées contre le TEXTE
 * SOURCE de lib/dm.ts. `/['"`]\/api\/dm\/send['"`]/` passe au vert si la chaîne existe
 * n'importe où — y compris dans une constante morte ou un commentaire mal filtré. Ça ne
 * prouvait NI que `sendMessage` appelle la route, NI que le corps part, NI qu'un 404 est
 * traité : exactement le défaut d'origine (mauvaises routes, échec muet) que ce test
 * prétendait verrouiller.
 *
 * Maintenant : le transport vit dans `lib/dmTransport.js`, pur, dépendances INJECTÉES. On
 * l'exécute POUR DE VRAI avec un `api` espion et on assère l'URL, la méthode, le corps et le
 * comportement sur 404 / 500 / timeout. Les RegExp ne subsistent qu'en garde SECONDAIRE
 * (détecter le retour d'une route morte), jamais comme preuve de comportement.
 *
 *   node scripts/test-dm-transport.mjs
 *
 * Codes de sortie :
 *   0  tout vert
 *   1  au moins une vérification en échec
 *   3  INCOMPLET — une partie n'a pas pu s'exécuter (environnement). Jamais vert par défaut.
 */
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { createHash, randomBytes } from 'node:crypto'

const racine = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const echecs = []
const incomplets = []
const ok = (nom) => console.log(`  ✓ ${nom}`)
function verifie(nom, condition, detail = '') {
  if (condition) ok(nom)
  else {
    echecs.push(`${nom}${detail ? ` — ${detail}` : ''}`)
    console.log(`  ✗ ${nom}${detail ? ` — ${detail}` : ''}`)
  }
}
function incomplet(nom, pourquoi) {
  incomplets.push(`${nom} — ${pourquoi}`)
  console.log(`  ⚠ INCOMPLET ${nom} — ${pourquoi}`)
}

const { DmStore, Quarantine, strictParse } = require(join(racine, 'lib/dmStore.js'))
const { TrustStore, STATUS, fingerprint, sha256, hex } = require(join(racine, 'lib/dmTrust.js'))
const { createTransport } = require(join(racine, 'lib/dmTransport.js'))
const { createKeyPersistence } = require(join(racine, 'lib/dmKeyStore.js'))
const nacl = await import('../lib/p2p-crypto.ts')

// ── Outillage : stockage mémoire + api espion ────────────────────────────────

function memStorage(initial = null) {
  let data = initial
  let bak = null
  const st = {
    read: async () => data,
    write: async (d) => { if (st.failWrite) throw new Error('disque plein'); data = d },
    readBackup: async () => bak,
    writeBackup: async (d) => { bak = d },
    _peek: () => data,
    _peekBak: () => bak,
    _poke: (d) => { data = d },
    failWrite: false,
  }
  return st
}

/** `api` espion : enregistre chaque appel, répond selon une table de routes. */
function apiEspion(routes = {}) {
  const appels = []
  const fn = async (path, options = {}) => {
    appels.push({ path, method: options.method, body: options.body })
    const h = routes[path]
    if (typeof h === 'function') return h(options)
    if (h && h.throw) throw h.throw
    return h ?? { ok: true }
  }
  fn.appels = appels
  fn.dernier = (p) => appels.filter(a => a.path === p).pop()
  return fn
}

function erreurHttp(status, message) {
  const e = new Error(message || `HTTP ${status}`)
  e.status = status
  return e
}

/** Crypto de test : vraie NaCl, épinglage TOFU réel, registre serveur pilotable. */
function cryptoTest({ moi, registre, trust }) {
  return {
    publishPublicKey: async () => true,
    primePeerKeys: async () => {},
    resolvePeerKey: async (peerId) => trust.resolve(peerId, registre[peerId] ?? null),
    seal: async (txt, pub) => nacl.sealTo(txt, pub, moi.secretKey),
    open: async (wire, pub) => nacl.openFrom(wire, pub, moi.secretKey),
    myDisplayName: async () => 'Moi',
  }
}

function monter({ registre, moi }) {
  const trust = new TrustStore(memStorage())
  const storeSt = memStorage()
  const qSt = memStorage()
  const store = new DmStore(storeSt, { now: () => 1750000000000 })
  const quarantine = new Quarantine(qSt)
  const api = apiEspion({
    '/api/dm/send': { ok: true, id: 'srv1' },
    '/api/dm/poll': { messages: [] },
    '/api/dm/ack': { ok: true, deleted: 0 },
  })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust }), store, quarantine,
    log: { error: () => {} },
  })
  return { trust, store, quarantine, api, transport, storeSt, qSt }
}

const moi = nacl.newKeyPair()
const bob = nacl.newKeyPair()
const mechant = nacl.newKeyPair()

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Transport RÉELLEMENT exécuté (api espion)')
// ════════════════════════════════════════════════════════════════════════════

{
  const t = monter({ registre: { bob: nacl.toBase64(bob.publicKey) }, moi })
  const res = await t.transport.sendMessage('bob', 'code du coffre 4731', 'Bob')

  verifie('sendMessage réussit quand le relais répond', res.ok === true, JSON.stringify(res))

  const appel = t.api.dernier('/api/dm/send')
  verifie('sendMessage appelle VRAIMENT /api/dm/send', !!appel)
  verifie('… en POST', appel && appel.method === 'POST', appel && appel.method)

  const corps = appel ? JSON.parse(appel.body) : {}
  verifie('… avec {recipient_id, ciphertext}',
    corps.recipient_id === 'bob' && typeof corps.ciphertext === 'string' && corps.ciphertext.length > 0,
    JSON.stringify(corps).slice(0, 120))
  verifie('… et AUCUN texte en clair dans le corps',
    !JSON.stringify(corps).includes('code du coffre 4731'))

  // Le colis part-il vraiment chiffré POUR Bob ? On le déchiffre avec la clé de Bob.
  const ouvert = nacl.openFrom(corps.ciphertext, nacl.toBase64(moi.publicKey), bob.secretKey)
  const env = ouvert ? JSON.parse(ouvert) : {}
  verifie('le destinataire déchiffre le colis déposé', env.text === 'code du coffre 4731',
    `obtenu: ${ouvert}`)

  const fil = await t.store.getThread('bob')
  verifie('le message est marqué « relayé » (déposé), pas « remis »',
    fil.length === 1 && fil[0].relayed === true && fil[0].pending === false)
  verifie('aucun champ ne prétend une remise au destinataire',
    !('delivered' in fil[0]) && !('read' in fil[0]))
}

// ── 404 / 500 / timeout : traités, message lisible, message JAMAIS perdu ─────

for (const [nom, err, attendu] of [
  ['404', erreurHttp(404, 'Not Found'), 'no_peer_key'],
  ['500', erreurHttp(500, 'Internal Server Error'), 'relay_unavailable'],
  ['timeout', Object.assign(new Error('Network request timed out'), {}), 'relay_unavailable'],
]) {
  const t = monter({ registre: { bob: nacl.toBase64(bob.publicKey) }, moi })
  t.api.appels.length = 0
  const transport = createTransport({
    api: apiEspion({ '/api/dm/send': { throw: err } }),
    crypto: cryptoTest({ moi, registre: { bob: nacl.toBase64(bob.publicKey) }, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sendMessage('bob', `secret ${nom}`, 'Bob')

  verifie(`envoi ${nom} → ok:false`, res.ok === false, JSON.stringify(res))
  verifie(`envoi ${nom} → erreur '${attendu}'`, res.error === attendu, res.error)
  verifie(`envoi ${nom} → message lisible non vide`,
    typeof res.message === 'string' && res.message.length > 10, res.message)

  const fil = await t.store.getThread('bob')
  const m = fil.find(x => x.text === `secret ${nom}`)
  verifie(`envoi ${nom} → le message reste EN LOCAL, marqué échec`,
    !!m && m.failed === true && m.relayed !== true)
}

// ── sync : relève, déchiffre, range, acquitte ───────────────────────────────

{
  const registre = { bob: nacl.toBase64(bob.publicKey) }
  const t = monter({ registre, moi })
  const colis = nacl.sealTo(
    JSON.stringify({ v: 1, text: 'rendez-vous 14h', ts: 1750000000001, name: 'Bob' }),
    nacl.toBase64(moi.publicKey), bob.secretKey)

  const api = apiEspion({
    '/api/dm/poll': { messages: [{ id: 'p1', sender_id: 'bob', ciphertext: colis, created_at: '2026-07-19T10:00:00Z' }] },
    '/api/dm/ack': { ok: true, deleted: 1 },
  })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sync()

  verifie('sync appelle VRAIMENT /api/dm/poll en GET',
    api.dernier('/api/dm/poll')?.method === 'GET')
  verifie('sync reçoit et déchiffre le colis', res.ok === true && res.received === 1, JSON.stringify(res))

  const fil = await t.store.getThread('bob')
  verifie('le clair est rangé localement', fil.some(m => m.text === 'rendez-vous 14h' && m.dir === 'in'))

  const ack = api.dernier('/api/dm/ack')
  verifie('sync ACQUITTE le colis lu', !!ack && ack.method === 'POST')
  verifie('… avec {ids:[...]} contenant l\'id relevé',
    ack && JSON.parse(ack.body).ids.includes('p1'), ack && ack.body)
}

// ── sync : poll en panne → pas d'ack, message d'erreur ──────────────────────

{
  const t = monter({ registre: {}, moi })
  const api = apiEspion({ '/api/dm/poll': { throw: erreurHttp(503, 'Service Unavailable') } })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre: {}, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sync()
  verifie('poll en panne → ok:false + relay_unavailable', res.ok === false && res.error === 'relay_unavailable')
  verifie('poll en panne → aucun acquittement envoyé', !api.dernier('/api/dm/ack'))
  verifie('poll en panne → la panne est consultable',
    transport.lastTransportError()?.status === 503)
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Anti-MITM : la clé du serveur n\'est PAS crue sur parole (TOFU)')
// ════════════════════════════════════════════════════════════════════════════

{
  const trust = new TrustStore(memStorage())
  const vraie = nacl.toBase64(bob.publicKey)
  const usurpee = nacl.toBase64(mechant.publicKey)

  const r1 = await trust.resolve('bob', vraie)
  verifie('première clé vue → épinglée (first_seen)', r1.status === STATUS.FIRST_SEEN && r1.key === vraie)

  const r2 = await trust.resolve('bob', vraie)
  verifie('même clé ensuite → pinned', r2.status === STATUS.PINNED)

  const r3 = await trust.resolve('bob', usurpee)
  verifie('le serveur rend une AUTRE clé → status changed', r3.status === STATUS.CHANGED)
  verifie('… et la clé rendue reste l\'ÉPINGLÉE, pas celle du serveur',
    r3.key === vraie && r3.proposedKey === usurpee)

  const r4 = await trust.resolve('bob', usurpee)
  verifie('le refus PERSISTE (pas de bascule après coup)', r4.status === STATUS.CHANGED && r4.key === vraie)

  await trust.confirmChange('bob', usurpee)
  const r5 = await trust.resolve('bob', usurpee)
  verifie('confirmation explicite → la nouvelle clé est acceptée', r5.status === STATUS.PINNED && r5.key === usurpee)
}

// L'épinglage survit-il au redémarrage (persistance) ?
{
  const st = memStorage()
  const t1 = new TrustStore(st)
  await t1.resolve('bob', nacl.toBase64(bob.publicKey))
  const t2 = new TrustStore(st)  // instance neuve = « après redémarrage »
  const r = await t2.resolve('bob', nacl.toBase64(mechant.publicKey))
  verifie('l\'épinglage survit au redémarrage (relu du stockage)', r.status === STATUS.CHANGED)
}

// Le transport REFUSE-t-il d'envoyer sur clé changée ? (c'est ça, le vrai verrou)
{
  const registre = { bob: nacl.toBase64(bob.publicKey) }
  const t = monter({ registre, moi })
  await t.transport.sendMessage('bob', 'premier', 'Bob')   // épingle la vraie clé

  registre.bob = nacl.toBase64(mechant.publicKey)          // le serveur usurpe
  const api = apiEspion({ '/api/dm/send': { ok: true } })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sendMessage('bob', 'ULTRA SECRET', 'Bob')

  verifie('clé changée → envoi REFUSÉ', res.ok === false && res.error === 'peer_key_changed', JSON.stringify(res))
  verifie('clé changée → RIEN n\'est parti sur le réseau', api.appels.filter(a => a.path === '/api/dm/send').length === 0)
  verifie('clé changée → le secret n\'a jamais été chiffré pour l\'usurpateur',
    !api.appels.some(a => typeof a.body === 'string' && a.body.includes('ciphertext')))
}

// Empreinte : identique des deux côtés, différente si un tiers s'intercale.
{
  const a = nacl.toBase64(moi.publicKey), b = nacl.toBase64(bob.publicKey), m = nacl.toBase64(mechant.publicKey)
  verifie('l\'empreinte est identique dans les deux sens', fingerprint(a, b) === fingerprint(b, a))
  verifie('l\'empreinte change si un intercepteur se substitue', fingerprint(a, b) !== fingerprint(a, m))
  verifie('l\'empreinte est lisible (groupes de 4)', /^([0-9A-F]{4} ){9}[0-9A-F]{4}$/.test(fingerprint(a, b)),
    fingerprint(a, b))
  // Le SHA-256 « maison » (identique dans Hermes et Node) doit coller à la référence.
  const vecteurs = ['', 'abc', 'x'.repeat(1000)]
  const conforme = vecteurs.every(v =>
    hex(sha256(Buffer.from(v, 'utf8'))) === createHash('sha256').update(v).digest('hex'))
  verifie('le SHA-256 pur est conforme à la référence (empreinte fiable)', conforme)
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Aucun message détruit sur un chemin d\'erreur')
// ════════════════════════════════════════════════════════════════════════════

{
  const registre = { bob: nacl.toBase64(bob.publicKey) }
  const t = monter({ registre, moi })
  // Colis chiffré pour QUELQU'UN D'AUTRE → indéchiffrable ici.
  const autre = nacl.newKeyPair()
  const illisible = nacl.sealTo('perdu ?', nacl.toBase64(autre.publicKey), bob.secretKey)

  const api = apiEspion({
    '/api/dm/poll': { messages: [{ id: 'z9', sender_id: 'bob', ciphertext: illisible }] },
    '/api/dm/ack': { ok: true },
  })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sync()

  verifie('colis indéchiffrable → compté en quarantaine', res.quarantined === 1, JSON.stringify(res))
  const q = await t.quarantine.list()
  verifie('le CHIFFRÉ BRUT est conservé localement',
    q.length === 1 && q[0].ciphertext === illisible && q[0].id === 'z9')
  verifie('le compteur de quarantaine est exposé', (await t.quarantine.count()) === 1)
  verifie('l\'acquittement n\'a lieu QU\'APRÈS mise à l\'abri prouvée',
    JSON.parse(api.dernier('/api/dm/ack').body).ids.includes('z9'))
}

// Quarantaine impossible (disque) → surtout PAS d'acquittement.
{
  const registre = { bob: nacl.toBase64(bob.publicKey) }
  const t = monter({ registre, moi })
  const autre = nacl.newKeyPair()
  const illisible = nacl.sealTo('a sauver', nacl.toBase64(autre.publicKey), bob.secretKey)
  t.qSt.failWrite = true

  const api = apiEspion({
    '/api/dm/poll': { messages: [{ id: 'z10', sender_id: 'bob', ciphertext: illisible }] },
    '/api/dm/ack': { ok: true },
  })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  await transport.sync()
  verifie('quarantaine IMPOSSIBLE → aucun acquittement (le colis reste sur le relais)',
    !api.dernier('/api/dm/ack'))
}

// La quarantaine ne ment pas : `put` ne rend true que si la relecture confirme.
{
  const st = memStorage()
  const q = new Quarantine(st)
  st.failWrite = true
  verifie('put() rend false si l\'écriture échoue',
    (await q.put({ id: 'a', ciphertext: 'x', senderId: 'b' })) === false)
  st.failWrite = false
  // Écriture « avalée » : write réussit mais ne persiste rien.
  st.write = async () => {}
  q.reset()
  verifie('put() rend false si l\'écriture est AVALÉE en silence',
    (await q.put({ id: 'a', ciphertext: 'x', senderId: 'b' })) === false)
}

// Colis dont la clé de l'expéditeur a changé → quarantaine, pas déchiffrement hasardeux.
{
  const registre = { bob: nacl.toBase64(bob.publicKey) }
  const t = monter({ registre, moi })
  await t.trust.resolve('bob', registre.bob)
  registre.bob = nacl.toBase64(mechant.publicKey)
  const colis = nacl.sealTo(JSON.stringify({ v: 1, text: 'piège' }), nacl.toBase64(moi.publicKey), mechant.secretKey)
  const api = apiEspion({
    '/api/dm/poll': { messages: [{ id: 'k1', sender_id: 'bob', ciphertext: colis }] },
    '/api/dm/ack': { ok: true },
  })
  const transport = createTransport({
    api, crypto: cryptoTest({ moi, registre, trust: t.trust }),
    store: t.store, quarantine: t.quarantine, log: { error: () => {} },
  })
  const res = await transport.sync()
  verifie('colis d\'un pair dont la clé a changé → mis en quarantaine, pas affiché',
    res.keyChanged === 1 && res.received === 0)
  verifie('… et le texte du colis suspect n\'entre pas dans le fil',
    !(await t.store.getThread('bob')).some(m => m.text === 'piège'))
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· L\'historique local survit à une écriture interrompue')
// ════════════════════════════════════════════════════════════════════════════

{
  const st = memStorage()
  const s1 = new DmStore(st)
  await s1.send('bob', 'message un')
  await s1.send('bob', 'message deux')
  await s1.flush()
  const bon = st._peek()

  // App tuée pendant l'écriture : le fichier principal est TRONQUÉ.
  st._poke(bon.slice(0, Math.floor(bon.length / 2)))

  const s2 = new DmStore(st)
  const fil = await s2.getThread('bob')
  verifie('fichier tronqué → l\'historique n\'est PAS purgé en silence', fil.length > 0,
    `${fil.length} message(s) après corruption`)
  verifie('… la reprise sur sauvegarde est SIGNALÉE',
    s2.lastRecovery()?.kind === 'recovered_from_backup', JSON.stringify(s2.lastRecovery()))
}

{
  // Principal ET sauvegarde illisibles : on repart vide, mais on le DIT.
  const st = memStorage('{{{ tronqué')
  st.readBackup = async () => 'également cassé {'
  const s = new DmStore(st)
  await s.getThread('bob')
  verifie('corruption totale → signalée comme irrécupérable (jamais muette)',
    s.lastRecovery()?.kind === 'unrecoverable')
}

{
  const st = memStorage()
  const s = new DmStore(st)
  verifie('fichier absent (install neuve) → PAS traité comme une corruption',
    (await s.getThread('x')).length === 0 && s.lastRecovery() === null)
  verifie('strictParse distingue « vide » de « illisible »',
    strictParse(null) !== null && strictParse('') !== null && strictParse('{cassé') === null)
}

{
  // Écritures concurrentes : chaînées, donc le dernier état contient TOUT.
  const st = memStorage()
  const s = new DmStore(st)
  await Promise.all([
    s.send('a', 'un'), s.send('b', 'deux'), s.send('c', 'trois'),
    s.send('d', 'quatre'), s.send('e', 'cinq'),
  ])
  await s.flush()
  const relu = new DmStore(memStorage(st._peek()))
  const peers = await relu.listConversations()
  verifie('5 écritures concurrentes → aucune perdue (file chaînée)', peers.length === 5,
    `${peers.length} conversation(s)`)
  verifie('… et le fichier final est du JSON valide', strictParse(st._peek()) !== null)
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Chiffrement E2E (crypto réellement exécutée)')
// ════════════════════════════════════════════════════════════════════════════

const clair = JSON.stringify({ v: 1, text: 'code du coffre 4731', ts: 1750000000000 })
const fil = nacl.sealTo(clair, nacl.toBase64(bob.publicKey), moi.secretKey)
verifie('sealTo produit un fil base64', typeof fil === 'string' && fil.length > 0)
verifie('le destinataire retrouve le clair',
  nacl.openFrom(fil, nacl.toBase64(moi.publicKey), bob.secretKey) === clair)
verifie('un tiers ne peut pas ouvrir le colis',
  nacl.openFrom(fil, nacl.toBase64(moi.publicKey), mechant.secretKey) === null)
{
  const altere = Buffer.from(fil, 'base64')
  altere[altere.length - 1] ^= 0xff
  verifie('un colis altéré est rejeté (authentification Poly1305)',
    nacl.openFrom(altere.toString('base64'), nacl.toBase64(moi.publicKey), bob.secretKey) === null)
}
verifie('la clé privée ne se déduit pas du fil',
  !fil.includes(nacl.toBase64(moi.secretKey)) && !fil.includes(nacl.toBase64(bob.secretKey)))

// Repli de stockage chiffré (la clé privée ne doit JAMAIS être en clair sur le disque).
{
  const cle = sha256(Buffer.from('sel de test'))
  const secret = nacl.toBase64(moi.secretKey)
  const scelle = nacl.secretboxSeal(secret, cle)
  verifie('secretboxSeal chiffre la clé de repli', typeof scelle === 'string' && !scelle.includes(secret))
  verifie('secretboxOpen la retrouve', nacl.secretboxOpen(scelle, cle) === secret)
  verifie('une mauvaise clé ne l\'ouvre pas', nacl.secretboxOpen(scelle, sha256(Buffer.from('autre'))) === null)
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· La clé privée n\'atteint le disque QUE si le trousseau est en panne')
// ════════════════════════════════════════════════════════════════════════════
//
// Ces vérifications EXÉCUTENT la politique (lib/dmKeyStore.js) au lieu de la deviner par
// RegExp sur le source. La garde regex plus bas ne reste qu'en détecteur de régression.

{
  const cleRepli = sha256(Buffer.from('sel de test'))
  const secret = nacl.toBase64(moi.secretKey)

  /** Trousseau et fichier instrumentés : on OBSERVE qui est réellement touché. */
  const monterPersistance = ({ secureMarche = true, secureAvale = false, cleDispo = true } = {}) => {
    const trousseau = { data: {}, ecritures: 0 }
    const disque = { data: {}, ecritures: 0 }
    const p = createKeyPersistence({
      paths: { secretKey: 'sk', file: '/tmp/.mv_dm_key' },
      secure: {
        get: async (k) => trousseau.data[k] ?? null,
        set: async (k, v) => {
          trousseau.ecritures += 1
          if (!secureMarche) throw new Error('keystore indisponible')
          if (!secureAvale) trousseau.data[k] = v      // « avalé » = set OK mais rien persisté
        },
      },
      file: {
        read: async (p) => disque.data[p] ?? null,
        write: async (p, d) => { disque.ecritures += 1; disque.data[p] = d },
        exists: async (p) => p in disque.data,
      },
      crypto: {
        seal: (plain, key) => nacl.secretboxSeal(plain, key),
        open: (wire, key) => nacl.secretboxOpen(wire, key),
        fallbackKey: async () => (cleDispo ? cleRepli : null),
      },
      log: { warn: () => {} },
    })
    return { p, trousseau, disque }
  }

  // Cas NOMINAL : le trousseau marche → le disque ne doit JAMAIS être touché.
  {
    const { p, trousseau, disque } = monterPersistance()
    const ok = await p.write(secret)
    verifie('trousseau OK → clé persistée', ok === true)
    verifie('trousseau OK → AUCUNE écriture disque (le défaut corrigé)', disque.ecritures === 0,
      `${disque.ecritures} écriture(s)`)
    verifie('trousseau OK → aucun fichier en clair n\'existe',
      !Object.values(disque.data).some(v => String(v).includes(secret)))
    verifie('trousseau OK → mode exposé « secure_store »', p.mode() === 'secure_store', p.mode())
    verifie('… et la clé est bien dans le trousseau', trousseau.data.sk === secret)
  }

  // Cas KEYSTORE EN PANNE : repli fichier, mais CHIFFRÉ, et l'état est VISIBLE.
  {
    const { p, disque } = monterPersistance({ secureMarche: false })
    const ok = await p.write(secret)
    verifie('trousseau en panne → repli utilisé', ok === true)
    verifie('… le fichier existe bien cette fois', disque.ecritures === 1, `${disque.ecritures}`)
    verifie('… la clé privée n\'y est PAS en clair',
      !Object.values(disque.data).some(v => String(v).includes(secret)),
      JSON.stringify(disque.data).slice(0, 80))
    verifie('… le repli est VISIBLE (mode « encrypted_file », pas silencieux)',
      p.mode() === 'encrypted_file', p.mode())
    const relu = await p.read()
    verifie('… et la clé se relit correctement du repli', relu.b64 === secret)
  }

  // Cas ÉCRITURE AVALÉE : set réussit, rien n'est persisté → doit basculer, pas mentir.
  {
    const { p, disque } = monterPersistance({ secureAvale: true })
    const ok = await p.write(secret)
    verifie('trousseau qui AVALE l\'écriture → détecté par relecture', ok === true && disque.ecritures === 1,
      `ok=${ok} écritures=${disque.ecritures}`)
    verifie('… mode dégradé exposé', p.mode() === 'encrypted_file', p.mode())
  }

  // FAIL-CLOSED : pas de chiffrement possible ⇒ on n'écrit RIEN (surtout pas en clair).
  {
    const { p, disque } = monterPersistance({ secureMarche: false, cleDispo: false })
    const ok = await p.write(secret)
    verifie('repli sans clé de chiffrement → refus d\'écrire (fail-closed)', ok === false)
    verifie('… RIEN n\'a touché le disque', disque.ecritures === 0, `${disque.ecritures}`)
    verifie('… mode « none » exposé', p.mode() === 'none', p.mode())
  }

  // Fichier présent mais indéchiffrable = CORRUPTION, jamais « pas d'identité ».
  {
    const { p, disque } = monterPersistance({ secureMarche: false })
    await p.write(secret)
    disque.data['/tmp/.mv_dm_key'] = 'contenu abîmé'
    const r = await p.read()
    verifie('fichier illisible → signalé corrupt (pas « absent »)', r.corrupt === true && r.b64 === null,
      JSON.stringify(r))
  }

  // Absence réelle : installation neuve, ce n'est PAS une corruption.
  {
    const { p } = monterPersistance({ secureMarche: false })
    const r = await p.read()
    verifie('rien de stocké (install neuve) → ni clé ni corruption',
      r.b64 === null && r.corrupt === false, JSON.stringify(r))
  }
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Interopérabilité du fil app ↔ serveur (PyNaCl)')
// ════════════════════════════════════════════════════════════════════════════
//
// Défaut corrigé : si `python`/PyNaCl manquait, cette section était SAUTÉE et le script
// sortait en SUCCÈS avec un simple ⚠. Un test qui ne peut pas s'exécuter n'a pas le droit
// d'être vert par défaut d'environnement. Deux réponses cumulées :
//   1. un VECTEUR FIGÉ (produit par PyNaCl, embarqué ici) — vérifiable partout, sans Python ;
//   2. l'aller-retour PyNaCl vivant ; s'il ne peut pas tourner → sortie INCOMPLET (code 3).

// Vecteur FIGÉ, réellement produit par PyNaCl (Box + nonce 24o), embarqué ici pour que
// l'interopérabilité du format de fil soit vérifiable SANS Python. Il ne remplace pas
// l'aller-retour vivant ci-dessous — il garantit qu'une machine sans PyNaCl vérifie tout de
// même que l'app sait ouvrir un colis venu du monde Python.
const VECTEUR = {
  sk_destinataire: '+C1sSKRDTLKCSO7F9QYfIUFUaJD1y4tBsRU7nDy0Je8=',
  pk_expediteur: 'THSJDhfXB5QYCmcDc94NS75CXTgZfLETxCZS1mNrnX0=',
  fil: 'jMm8RPM+iTg/hh1Jc/2uuMLeWJr3dZ5v0ok6OEcCY/8BqvKVF80EXeorqSqotD3c7i2izwz4Pko+sIjUTHDBYYWlwyxpkB1fyl62QrcsKL2+RxO5k/ouJKYqqBGB',
  clair: '{"v": 1, "text": "vecteur fige", "ts": 1750000000000}',
}

{
  const sk = nacl.fromBase64(VECTEUR.sk_destinataire)
  const ouvert = nacl.openFrom(VECTEUR.fil, VECTEUR.pk_expediteur, sk)
  verifie('vecteur PyNaCl FIGÉ : l\'app ouvre un colis produit par le monde Python (sans python)',
    ouvert === VECTEUR.clair, `obtenu: ${ouvert}`)
}

const pyGen = `
import base64, json, sys
from nacl.public import Box, PrivateKey, PublicKey
from nacl.utils import random
sk_b = PrivateKey(base64.b64decode(sys.argv[1]))
pk_a = PublicKey(base64.b64decode(sys.argv[2]))
fil = base64.b64decode(sys.argv[3])
print(Box(sk_b, pk_a).decrypt(fil[24:], fil[:24]).decode())
`

const clairInterop = clair
const r = spawnSync('python', [
  '-c', pyGen, nacl.toBase64(bob.secretKey), nacl.toBase64(moi.publicKey), fil,
], { encoding: 'utf8' })

const pyIndispo = !!r.error || /ModuleNotFoundError|No module named/.test(r.stderr ?? '')
if (pyIndispo) {
  incomplet('interopérabilité PyNaCl vivante',
    'python ou PyNaCl indisponible — l\'aller-retour app→serveur n\'a PAS été vérifié ici')
} else {
  verifie('un fil produit par l\'app se déchiffre en PyNaCl (format nonce‖box)',
    (r.stdout ?? '').trim() === clairInterop,
    `python a rendu: ${(r.stdout ?? '').trim() || (r.stderr ?? '').trim()}`)

  // Sens inverse : un fil produit par PyNaCl doit s'ouvrir dans l'app.
  const pyScelle = `
import base64, sys
from nacl.public import Box, PrivateKey, PublicKey
from nacl.utils import random
sk_a = PrivateKey(base64.b64decode(sys.argv[1]))
pk_b = PublicKey(base64.b64decode(sys.argv[2]))
nonce = random(24)
c = Box(sk_a, pk_b).encrypt(sys.argv[3].encode(), nonce)
print(base64.b64encode(nonce + c.ciphertext).decode())
`
  const r2 = spawnSync('python', [
    '-c', pyScelle, nacl.toBase64(moi.secretKey), nacl.toBase64(bob.publicKey), 'venu du serveur',
  ], { encoding: 'utf8' })
  const filPy = (r2.stdout ?? '').trim()
  verifie('un fil produit par PyNaCl s\'ouvre dans l\'app (sens inverse)',
    nacl.openFrom(filPy, nacl.toBase64(moi.publicKey), bob.secretKey) === 'venu du serveur',
    (r2.stderr ?? '').trim())
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\n· Gardes secondaires sur la source (détection de régression)')
// ════════════════════════════════════════════════════════════════════════════
//
// ⚠️ Ces RegExp ne prouvent AUCUN comportement — tout ce qui précède s'en charge en
// exécutant le code. Elles servent uniquement de détecteur si une route morte revenait.

const dmSrc = readFileSync(join(racine, 'lib/dm.ts'), 'utf8')
const cryptoSrc = readFileSync(join(racine, 'lib/dm-crypto.ts'), 'utf8')
const transportSrc = readFileSync(join(racine, 'lib/dmTransport.js'), 'utf8')
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const tout = sansCommentaires(dmSrc + cryptoSrc + transportSrc)

verifie('aucun appel à /api/community/dm/* (route qui n\'a jamais existé)',
  !/\/api\/community\/dm/.test(tout))
verifie('la clé privée n\'est jamais postée au serveur', !/secretKey[\s\S]{0,80}api\(/.test(tout))
verifie('le repli fichier de la clé privée n\'écrit plus en clair',
  !/writeAsStringAsync\(\s*SK_FILE\s*,\s*b64\s*\)/.test(cryptoSrc))
verifie('l\'invariant « le serveur ne peut jamais lire » est toujours affirmé ET tenu',
  /ne doit JAMAIS\s*\n?\/\/ pouvoir lire un message/.test(cryptoSrc) || /pouvoir lire un message/.test(cryptoSrc))

// ── Verdict ──────────────────────────────────────────────────────────────────

if (echecs.length) {
  console.error(`\n✗ ${echecs.length} vérification(s) en échec :`)
  for (const e of echecs) console.error(`   - ${e}`)
  process.exit(1)
}
if (incomplets.length) {
  console.error(`\n⚠ INCOMPLET — ${incomplets.length} vérification(s) n'ont PAS pu s'exécuter :`)
  for (const i of incomplets) console.error(`   - ${i}`)
  console.error('  Rien n\'a échoué, mais tout n\'a pas été prouvé : ce n\'est PAS un succès.')
  process.exit(3)
}
console.log('\n✓ messagerie privée : transport exécuté, anti-MITM, non-destruction et E2E vérifiés.')
