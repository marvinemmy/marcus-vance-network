/**
 * Preuve rejouable du chantier i18n « shop + events » (2026-07-18).
 *
 * Ce que le chantier a réglé :
 *   1. `lib/i18n.ts` — la clé `gemsUnit` existe et est TRADUITE dans les 13 langues
 *      (plus déclarée dans l'interface T). Avant : « gems » en dur, franglais partout.
 *   2. `app/shop.tsx` — l'unité affichée passe par `t.gemsUnit`, jamais par un littéral.
 *   3. `app/(tabs)/events.tsx` — la date suit la langue de l'app : `toLocaleDateString(lang, …)`,
 *      plus la locale système (qui affichait « 3/15/2026 » à un francophone).
 *
 * Test d'invariant de SOURCE (comme les autres scripts/test-*.mjs) : pas de montage RN,
 * on lit les vrais fichiers et on ASSERTE. Sort non nul dès qu'une garantie casse.
 *
 *   node scripts/test-shop-events-i18n.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const racine = join(dirname(fileURLToPath(import.meta.url)), '..')
const lire = (rel) => readFileSync(join(racine, rel), 'utf8')

const echecs = []
const check = (cond, msg) => { if (!cond) echecs.push(msg) }

// ── 1. i18n.ts : gemsUnit présente ET localisée ──────────────────────────────
const i18n = lire('lib/i18n.ts')
const defs = i18n.match(/gemsUnit:\s*'([^']*)'/g) || []
check(defs.length >= 13,
  `gemsUnit défini dans seulement ${defs.length} bloc(s) de langue (attendu ≥ 13)`)
check(/gemsUnit:\s*string/.test(i18n),
  `l'interface T ne déclare pas \`gemsUnit: string\``)

// La localisation doit être RÉELLE : au moins ces formes traduites, pas « gems » partout.
for (const forme of ['gemas', 'gemme', 'кристаллов', 'Edelsteine', '宝石', 'جواهر']) {
  check(i18n.includes(`gemsUnit: '${forme}'`),
    `traduction gemsUnit manquante : « ${forme} »`)
}

// ── 2. shop.tsx : l'unité passe par t.gemsUnit ───────────────────────────────
const shop = lire('app/shop.tsx')
check(shop.includes('t.gemsUnit'),
  `app/shop.tsx n'utilise pas \`t.gemsUnit\` pour afficher l'unité`)
// Le libellé du lot ne doit pas ré-écrire « gems » en dur juste sous t.gemsUnit.
check(!/lotGemsLabel[\s\S]{0,40}>gems</.test(shop),
  `app/shop.tsx affiche encore un littéral « gems » dans lotGemsLabel`)

// ── 3. events.tsx : date suivant la langue de l'app ──────────────────────────
const events = lire('app/(tabs)/events.tsx')
check(/toLocaleDateString\(\s*lang\b/.test(events),
  `app/(tabs)/events.tsx ne passe pas \`lang\` à toLocaleDateString (date non localisée)`)

if (echecs.length) {
  console.error('✗ i18n shop/events — invariants cassés :')
  for (const e of echecs) console.error('  · ' + e)
  process.exit(1)
}
console.log(`✓ i18n shop/events : ${defs.length} langues avec gemsUnit, shop→t.gemsUnit, events→toLocaleDateString(lang)`)
