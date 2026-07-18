// Proof — [marcus][CONVERSION] Impasse de paywall levée sur app/podcast-series/[series].tsx.
//
// AVANT : solde insuffisant → texte « crédits manquants » + bouton gemmes DÉSACTIVÉ + un seul
// bouton « Fermer ». Aucun lien vers /shop : l'utilisateur était renvoyé au néant au moment
// exact de l'intention d'achat (app dont le problème connu = 0 vente).
//
// APRÈS : quand le solde de gems est insuffisant, le bouton éteint est remplacé par un CTA
// actif router.push('/shop') (comme course/[slug].tsx), qui ferme le modal puis ouvre la
// boutique — un retour boutique → série ré-affiche l'épisode à débloquer. Le bouton d'unlock
// gems reste quand le solde suffit.
//
// Hors-ligne (pas de tsc/node_modules) : lecture TEXTE, commentaires retirés → on ne raisonne
// que sur le CODE. Rejouable par self_verify : exit 0 si tout passe, 1 sinon.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const fails = []

function readCode(rel) {
  const p = join(ROOT, rel)
  if (!existsSync(p)) { fails.push(`fichier introuvable : ${rel}`); return '' }
  return readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}
function need(cond, msg) { if (!cond) fails.push(msg) }

const PAGE = 'app/podcast-series/[series].tsx'
const code = readCode(PAGE)
if (code) {
  // 1) Le chemin solde-insuffisant → boutique EXISTE : un push vers /shop est câblé.
  need(/router\.push\(\s*['"]\/shop['"]/.test(code),
    `${PAGE} : aucun router.push('/shop') — l'impasse de paywall subsiste`)

  // 2) Le CTA boutique ferme le modal AVANT de pousser (retour boutique → série ré-affiche
  //    l'épisode) : setUnlockModal(null) et router.push('/shop') dans le MÊME handler.
  need(/setUnlockModal\(null\);\s*router\.push\(\s*['"]\/shop['"]/.test(code),
    `${PAGE} : le CTA boutique ne ferme pas le modal avant le push (retour épisode cassé)`)

  // 3) Le CTA porte un libellé d'achat traduit (pas un bouton muet).
  need(/t\.pdBuyGems/.test(code),
    `${PAGE} : le CTA boutique n'affiche pas t.pdBuyGems`)

  // 4) Plus de bouton gemmes DÉSACTIVÉ sur solde insuffisant : le vieux disabled couplant
  //    unlockingGems à « gems < GEMS_COST.podcast » a disparu.
  need(!/disabled=\{unlockingGems\s*\|\|\s*gems\s*<\s*GEMS_COST\.podcast\}/.test(code),
    `${PAGE} : le bouton gemmes désactivé sur solde insuffisant est toujours là`)

  // 5) Le déblocage gems reste possible quand le solde SUFFIT (branche conservée).
  need(/gems\s*>=\s*GEMS_COST\.podcast\s*\?/.test(code) && /doUnlockWithGems/.test(code),
    `${PAGE} : la branche déblocage gems (solde suffisant) a été perdue`)
}

// La route /shop existe réellement dans l'app.
need(existsSync(join(ROOT, 'app/shop.tsx')), 'app/shop.tsx : route boutique introuvable')

if (fails.length) {
  console.error('PROOF FAIL:\n - ' + fails.join('\n - '))
  process.exit(1)
}
console.log('PROOF OK — impasse de paywall podcast-series levée : CTA /shop actif, retour épisode câblé.')
