// Proof — [marcus][HAUTE] Messagerie privée entre membres (stockée sur le TÉLÉPHONE).
//
// Deux volets, hors-ligne (ni tsc ni node_modules ni réseau) :
//
//  A) STORE LOCAL — on importe le VRAI cœur (lib/dmStore.js, CommonJS, importable tel quel
//     par Node : aucun type-erase fragile) et on prouve le cycle demandé
//     ENVOI → PERSISTANCE → RELECTURE avec une instance NEUVE relisant le même stockage :
//       1) un message envoyé est relu après rechargement (persistance réelle),
//       2) un entrant est ingéré, l'ordre chronologique tient,
//       3) le dédup d'ingestion est idempotent (même id → pas de doublon),
//       4) le comptage des non-lus + markRead fonctionnent,
//       5) parseState est défensif (JSON corrompu → état vide, pas de crash).
//
//  B) UI + CÂBLAGE — les deux écrans existent et sont cohérents, la façade dm.ts expose
//     l'API attendue et NE met PAS le contenu sur le serveur (relais éphémère), et l'accès
//     existe depuis Community ET Profile.
//
// Rejouable par self_verify : exit 0 si tout passe, 1 sinon.

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const fails = []
const asrt = (cond, msg) => { if (!cond) fails.push(msg) }

// ── A) STORE LOCAL : le vrai module, exécuté ────────────────────────────────────
const { DmStore, parseState } = require(join(ROOT, 'lib', 'dmStore.js'))

// Stockage en mémoire (tient lieu du fichier appareil) + horloge/id déterministes.
let blob = null
const storage = { async read() { return blob }, async write(d) { blob = d } }
let clock = 1_000
const opts = { now: () => (clock += 1_000), id: () => 'id' + clock }

await (async () => {
  const s1 = new DmStore(storage, opts)
  const sent = await s1.send('peerA', 'Bonjour Alice', 'Alice')
  asrt(sent && sent.dir === 'out' && sent.pending === true, 'send() doit créer un sortant pending')
  await s1.receive('peerA', 'Salut !', clock + 1, 'Alice', 'in-1')
  await s1.send('peerB', 'Yo Bob', 'Bob')

  // 1) PERSISTANCE : le stockage a bien été écrit (le contenu vit sur l'appareil).
  asrt(typeof blob === 'string' && blob.includes('Bonjour Alice'), 'l\'envoi doit persister sur le stockage local')

  // 2) RELECTURE avec une instance NEUVE (cache vide → relit le stockage).
  const s2 = new DmStore(storage, opts)
  const thread = await s2.getThread('peerA')
  asrt(thread.length === 2, `relecture: 2 messages attendus, reçu ${thread.length}`)
  asrt(thread[0].text === 'Bonjour Alice' && thread[0].dir === 'out', 'relecture: 1er message = sortant "Bonjour Alice"')
  asrt(thread[1].text === 'Salut !' && thread[1].dir === 'in', 'relecture: 2e message = entrant "Salut !"')
  asrt(thread[0].ts <= thread[1].ts, 'relecture: ordre chronologique croissant')

  // 3) LISTE des conversations, plus récente d'abord, avec non-lus.
  const convos = await s2.listConversations()
  asrt(convos.length === 2, `listConversations: 2 conversations attendues, reçu ${convos.length}`)
  asrt(convos[0].peerId === 'peerB', 'listConversations: la plus récente (peerB) doit être en tête')
  const a = convos.find(c => c.peerId === 'peerA')
  asrt(a && a.unread === 1, 'peerA doit avoir 1 non-lu (entrant après markRead=0)')
  asrt(a && a.name === 'Alice' && a.lastText === 'Salut !', 'résumé conversation peerA cohérent')

  // 4) DÉDUP idempotent : ré-ingérer le même id ne crée pas de doublon.
  const dup = await s2.receive('peerA', 'Salut !', clock + 1, 'Alice', 'in-1')
  asrt(dup === null, 'receive() avec un id connu doit être un no-op (null)')
  asrt((await s2.getThread('peerA')).length === 2, 'dédup: le fil reste à 2 messages')

  // 5) markRead → non-lus à zéro, relu depuis le stockage.
  await s2.markRead('peerA')
  const s3 = new DmStore(storage, opts)
  asrt((await s3.totalUnread()) === 0, 'markRead persistant: plus aucun non-lu après relecture')

  // 6) parseState défensif.
  asrt(parseState('n\'importe quoi {{{').peers && Object.keys(parseState('x{').peers).length === 0,
    'parseState d\'un JSON corrompu doit rendre un état vide')
  asrt(Object.keys(parseState(null).peers).length === 0, 'parseState(null) = état vide')
})().catch(e => fails.push('exception store: ' + (e && e.message || e)))

// ── B) UI + CÂBLAGE : lecture texte des fichiers ────────────────────────────────
const read = (rel) => existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), 'utf8') : null

const list = read('app/messages/index.tsx')
const thread = read('app/messages/[peerId].tsx')
const dm = read('lib/dm.ts')
const profile = read('app/(tabs)/profile.tsx')
const community = read('app/(tabs)/community.tsx')

asrt(!!list, 'écran manquant: app/messages/index.tsx (liste des conversations)')
asrt(!!thread, 'écran manquant: app/messages/[peerId].tsx (fil de conversation)')
asrt(!!dm, 'façade manquante: lib/dm.ts')
asrt(existsSync(join(ROOT, 'lib/dmStore.js')), 'cœur manquant: lib/dmStore.js')

if (list) {
  asrt(/from '\.\.\/\.\.\/lib\/dm'/.test(list), 'index.tsx doit importer lib/dm')
  asrt(/dm\.listConversations\(\)/.test(list), 'index.tsx doit lister via dm.listConversations()')
  asrt(/pathname:\s*'\/messages\/\[peerId\]'/.test(list), 'index.tsx doit ouvrir /messages/[peerId]')
}
if (thread) {
  asrt(/from '\.\.\/\.\.\/lib\/dm'/.test(thread), '[peerId].tsx doit importer lib/dm')
  asrt(/dm\.sendMessage\(/.test(thread) && /dm\.getThread\(/.test(thread), '[peerId].tsx doit envoyer/lire via dm')
}
if (dm) {
  for (const fn of ['getThread', 'sendMessage', 'sync', 'markRead', 'listConversations', 'totalUnread']) {
    asrt(new RegExp(`export (async )?function ${fn}\\b`).test(dm), `lib/dm.ts doit exporter ${fn}`)
  }
  asrt(/from '\.\/dmStore'/.test(dm), 'lib/dm.ts doit s\'appuyer sur le cœur dmStore')
  asrt(/expo-file-system/.test(dm), 'lib/dm.ts doit persister sur l\'appareil (expo-file-system)')

  // ⚠️ CETTE ASSERTION ÉTAIT FAUSSE ET EXIGEAIT LE DÉFAUT.
  // Elle réclamait `/api/community/dm/*` — une route qui n'a JAMAIS existé côté serveur.
  // C'est précisément ce qui faisait que la messagerie ne livrait rien (404 avalé), corrigé
  // en 419ac02. Ce fichier vit dans `tools/`, que `scripts/test-all.mjs` ne balaie pas : il
  // est donc resté vert dans son coin puis rouge sans que personne ne le voie. On assère
  // désormais le VRAI contrat de relais (server/app_routers/dm_router.py, préfixe /api/dm),
  // et le transport lui-même est prouvé par exécution dans scripts/test-dm-transport.mjs.
  const transport = read('lib/dmTransport.js') ?? ''
  asrt(!/\/api\/community\/dm\//.test(dm + transport),
    'la route morte /api/community/dm/* ne doit pas revenir')
  asrt(/['"]\/api\/dm\/send['"]/.test(transport) && /['"]\/api\/dm\/poll['"]/.test(transport),
    'le transport doit passer par le relais éphémère /api/dm/{send,poll,ack}')
  asrt(/from '\.\/dmTransport'/.test(dm),
    'lib/dm.ts doit déléguer le transport à dmTransport (pur, donc exécutable par la preuve)')
}
// Accès depuis Community ET Profile.
asrt(!!community && /router\.push\('\/messages' as any\)/.test(community), 'Community doit donner accès à /messages')
asrt(!!profile && /router\.push\('\/messages' as any\)/.test(profile), 'Profile doit donner accès à /messages')

// ── Verdict ─────────────────────────────────────────────────────────────────────
if (fails.length) {
  console.error('ÉCHEC PROOF messagerie privée :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log('OK — store local (envoi→persistance→relecture) + 2 écrans + accès Community/Profile')
