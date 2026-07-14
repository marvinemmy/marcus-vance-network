/**
 * test-payment-shippable.mjs — un APK qu'on installe doit pouvoir ENCAISSER.
 *
 * Défaut couvert (constaté sur l'APK réellement produit, run 29317588956) : le bundle
 * empaqueté ne contenait AUCUNE clé publiable Stripe. Le SDK était là, les écrans aussi, la
 * route serveur aussi — mais `build-apk.yml` était le seul des quatre workflows à ne pas
 * passer `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`. `StripeProvider` démarrait donc avec `''` et
 * aucune feuille de paiement ne s'ouvrait. Marvin l'a découvert en installant l'app : « pas
 * de page de paiement ». Rien, nulle part, ne vérifiait ce que l'APK emportait.
 *
 * Ce test est la version STATIQUE du garde-fou (la version FORTE vit dans la CI : elle
 * cherche la clé dans le bundle Hermes produit). Il tient sur le laptop, en une seconde.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const RACINE = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
let rouges = 0
const ko = (m) => { console.error('  ✗ ' + m); rouges++ }
const ok = (m) => console.log('  ✓ ' + m)

// ── 1) Tout workflow qui EMPAQUETTE un APK doit fournir la clé publiable ──────
// (Un workflow qui ne fait que bundler ou lancer des tests n'est pas concerné : le critère
// est « produit-il un artefact installable ? », pas « son nom contient-il apk ? ».)
const dossier = join(RACINE, '.github', 'workflows')
const workflows = readdirSync(dossier).filter((f) => f.endsWith('.yml'))

console.log('workflows qui produisent un APK installable :')
let livreurs = 0
for (const f of workflows) {
  const src = readFileSync(join(dossier, f), 'utf8')
  const produitUnApk = /assemble(Debug|Release)|\.apk\b/i.test(src) && /upload-artifact|curl .*upload/i.test(src)
  if (!produitUnApk) continue
  livreurs++
  if (src.includes('EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY')) ok(f + ' — passe la clé publiable')
  else ko(f + " — N'A PAS de clé publiable Stripe : l'APK produit ne pourra pas encaisser")
}
if (livreurs === 0) ko('aucun workflow producteur d\'APK détecté — le test ne garde plus rien')

// ── 2) L'app refuse de faire semblant : clé absente = message, pas bouton mort ─
const stripe = readFileSync(join(RACINE, 'lib', 'stripe.ts'), 'utf8')
console.log('\ngarde-fou côté app :')
if (/PAYMENT_CONFIGURED/.test(stripe)) ok('lib/stripe.ts expose PAYMENT_CONFIGURED')
else ko('lib/stripe.ts ne teste pas la présence de la clé')

if (/if \(!PAYMENT_CONFIGURED\)[\s\S]{0,200}return \{ ok: false/.test(stripe))
  ok('buyWithStripe échoue explicitement sans clé (pas de bouton silencieux)')
else ko('buyWithStripe ne dit rien quand la clé manque — l\'utilisateur voit un bouton mort')

if (/pk_\(live\|test\)_\[A-Za-z0-9\]\{20,\}/.test(stripe) || /pk_\(live\|test\)_/.test(stripe))
  ok('la validation exige un VRAI préfixe de clé (pk_live_…/pk_test_…)')
else ko('la validation accepterait n\'importe quelle chaîne comme clé')

// ── 3) La CI vérifie le bundle PRODUIT, pas seulement la config ──────────────
const ciApk = readFileSync(join(dossier, 'build-apk.yml'), 'utf8')
console.log('\ngarde-fou côté CI :')
if (/pk_\(live\|test\)_\[A-Za-z0-9\]\{20,\}/.test(ciApk))
  ok('build-apk.yml cherche la clé DANS le bundle empaqueté (et pas juste « pk_live », qui donne des faux positifs dans la table de chaînes Hermes)')
else ko('build-apk.yml ne vérifie pas que la clé est réellement embarquée')

if (rouges) {
  console.error(`\n✗ ${rouges} problème(s) : un APK sans moyen de paiement peut encore sortir.`)
  process.exit(1)
}
console.log('\n✓ un APK livrable peut encaisser — clé fournie, embarquée, et vérifiée.')
