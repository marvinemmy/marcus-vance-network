/**
 * test-dm-transport.mjs — La messagerie privée : transport + chiffrement.
 *
 * Ce que ce fichier verrouille, et que `dmStore` seul ne pouvait pas voir. Le cœur pur
 * (dmStore.js) était testé et vert pendant que la messagerie ne livrait RIEN : l'app tapait
 * `/api/community/dm/send`, une route inexistante, et le 404 était avalé par un `catch`
 * muet. Un test du magasin local ne traverse jamais le transport — il ne pouvait donc rien
 * prouver sur la livraison.
 *
 * Ici on couvre les deux moitiés que dmStore ignore :
 *   1. Les URLs et payloads écrits dans lib/dm.ts (invariants de source).
 *   2. La CRYPTO réellement exécutée : on importe lib/p2p-crypto.ts et on fait un vrai
 *      aller-retour NaCl box, puis on vérifie que le format de fil est interopérable avec
 *      PyNaCl côté serveur (c'est le contrat de server/tests/test_dm_http_roundtrip.py).
 *
 * L'aller-retour HTTP complet contre le vrai routeur FastAPI vit côté serveur :
 *   python -m pytest server/tests/test_dm_http_roundtrip.py -q
 *
 *   node scripts/test-dm-transport.mjs
 */
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const racine = join(dirname(fileURLToPath(import.meta.url)), '..')
const echecs = []
const ok = (nom) => console.log(`  ✓ ${nom}`)
function verifie(nom, condition, detail = '') {
  if (condition) ok(nom)
  else { echecs.push(`${nom}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${nom}${detail ? ` — ${detail}` : ''}`) }
}

const dmSrc = readFileSync(join(racine, 'lib/dm.ts'), 'utf8')
const cryptoSrc = readFileSync(join(racine, 'lib/dm-crypto.ts'), 'utf8')

// Les URLs citées en commentaire documentent le défaut passé : elles ne comptent pas.
const sansCommentaires = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const dmCode = sansCommentaires(dmSrc)
const cryptoCode = sansCommentaires(cryptoSrc)

// ── 1. Transport : les bonnes routes, le bon payload ─────────────────────────

console.log('\n· Transport (URLs et payload)')

verifie(
  "aucun appel à /api/community/dm/* (route qui n'a jamais existé)",
  !/\/api\/community\/dm/.test(dmCode + cryptoCode),
  'le défaut d\'origine est de retour',
)
verifie("envoi sur /api/dm/send", /['"`]\/api\/dm\/send['"`]/.test(dmCode))
verifie("relève sur /api/dm/poll", /['"`]\/api\/dm\/poll['"`]/.test(dmCode))
verifie("accusé de réception sur /api/dm/ack", /['"`]\/api\/dm\/ack['"`]/.test(dmCode))
verifie("publication de clé sur /api/dm/pubkey", /['"`]\/api\/dm\/pubkey['"`]/.test(cryptoCode))
verifie(
  "payload d'envoi = {recipient_id, ciphertext}",
  /recipient_id/.test(dmCode) && /ciphertext/.test(dmCode),
)
verifie(
  "ancien payload {to, id, text, ts} abandonné",
  !/JSON\.stringify\(\s*\{\s*to:/.test(dmCode),
)
verifie("ack envoie bien {ids: [...]}", /\{\s*ids:/.test(dmCode))

// ── 2. L'échec doit être VISIBLE ─────────────────────────────────────────────

console.log('\n· Visibilité des pannes')

verifie(
  "une panne de transport est journalisée avec URL + statut",
  /console\.error\(/.test(dmCode) && /status/.test(dmCode),
)
verifie(
  "la dernière panne est consultable (lastTransportError)",
  /export function lastTransportError/.test(dmSrc),
)
verifie(
  "sendMessage remonte un message lisible à l'utilisateur",
  /message\?:\s*string/.test(dmSrc),
)
verifie(
  "aucun catch totalement muet dans le chemin réseau",
  !/catch\s*\{\s*return\s*\}/.test(dmCode),
  'un catch vide masque une panne permanente',
)

// ── 3. Chiffrement de bout en bout ───────────────────────────────────────────

console.log('\n· Chiffrement E2E')

verifie("dm.ts importe la couche crypto", /from '\.\/dm-crypto'/.test(dmCode))
verifie("le clair n'est jamais posté au serveur", !/body:\s*JSON\.stringify\(\{[^}]*\btext\b/.test(dmCode))
verifie("la clé privée n'est jamais envoyée", !/secretKey/.test(dmCode) && !/secretKey.*api\(/.test(cryptoCode))

// Vraie exécution : import du module TypeScript (Node 22.18+/24 retire les types nativement).
const nacl = await import('../lib/p2p-crypto.ts')

const alice = nacl.newKeyPair()
const bob = nacl.newKeyPair()
const clair = JSON.stringify({ v: 1, text: 'code du coffre 4731', ts: 1750000000000 })

const fil = nacl.sealTo(clair, nacl.toBase64(bob.publicKey), alice.secretKey)
verifie('sealTo produit un fil base64', typeof fil === 'string' && fil.length > 0)

const ouvert = nacl.openFrom(fil, nacl.toBase64(alice.publicKey), bob.secretKey)
verifie('le destinataire retrouve le clair', ouvert === clair, `obtenu: ${ouvert}`)

const intrus = nacl.newKeyPair()
verifie(
  'un tiers ne peut pas ouvrir le colis',
  nacl.openFrom(fil, nacl.toBase64(alice.publicKey), intrus.secretKey) === null,
)

const altere = Buffer.from(fil, 'base64')
altere[altere.length - 1] ^= 0xff
verifie(
  'un colis altéré est rejeté (authentification Poly1305)',
  nacl.openFrom(altere.toString('base64'), nacl.toBase64(alice.publicKey), bob.secretKey) === null,
)

verifie(
  'la clé privée ne se déduit pas du fil',
  !fil.includes(nacl.toBase64(alice.secretKey)) && !fil.includes(nacl.toBase64(bob.secretKey)),
)

// ── 4. Interopérabilité du format de fil avec le serveur (PyNaCl) ────────────

console.log('\n· Interopérabilité du fil app ↔ serveur')

const py = `
import base64, json, sys
from nacl.public import Box, PrivateKey, PublicKey
sk_bob = PrivateKey(base64.b64decode(sys.argv[1]))
pub_alice = PublicKey(base64.b64decode(sys.argv[2]))
fil = base64.b64decode(sys.argv[3])
print(Box(sk_bob, pub_alice).decrypt(fil[24:], fil[:24]).decode())
`
const r = spawnSync('python', ['-c', py, nacl.toBase64(bob.secretKey), nacl.toBase64(alice.publicKey), fil], {
  encoding: 'utf8',
})
if (r.error || /ModuleNotFoundError/.test(r.stderr ?? '')) {
  console.log('  ⚠ PyNaCl indisponible ici — interop non vérifiée dans CE test')
  console.log('    (elle l\'est côté serveur : server/tests/test_dm_http_roundtrip.py)')
} else {
  verifie(
    'un fil produit par l\'app se déchiffre en PyNaCl (format nonce‖box)',
    (r.stdout ?? '').trim() === clair,
    `python a rendu: ${(r.stdout ?? '').trim() || (r.stderr ?? '').trim()}`,
  )
}

// ── Verdict ──────────────────────────────────────────────────────────────────

if (echecs.length) {
  console.error(`\n✗ ${echecs.length} vérification(s) en échec :`)
  for (const e of echecs) console.error(`   - ${e}`)
  process.exit(1)
}
console.log('\n✓ messagerie privée : transport, visibilité des pannes et chiffrement E2E vérifiés.')
