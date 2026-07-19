/**
 * Clavier — le composer ne doit plus jamais passer SOUS le clavier.
 *
 * Défaut signalé par Marvin (« le clavier cache le message en cours de rédaction »), mesuré
 * sur appareil le 18/07 (Galaxy A12 / Android 13) : champ de saisie à y1282 alors que le
 * clavier occupe l'écran dès y≈1040. `KeyboardAvoidingView` ne pouvait rien y faire — sur
 * cet appareil la fenêtre ne se redimensionne pas à l'ouverture du clavier, donc le
 * composant ne reçoit AUCUN signal. `lib/useKeyboardHeight.ts` écoute l'événement clavier
 * lui-même et rend sa hauteur ; le composer l'applique en `paddingBottom`.
 *
 * Ce test EXÉCUTE réellement le hook (il ne se contente pas de relire son texte) : le TS est
 * dépouillé de ses annotations puis évalué avec des `react`/`react-native` factices, ce qui
 * permet de faire tomber de VRAIS événements clavier dessus et d'observer la hauteur rendue.
 * Sans ça on ne prouverait que la présence de lignes, pas leur comportement.
 *
 *   node scripts/test-keyboard-height.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failures = 0
const check = (name, cond, detail = '') => {
  if (cond) return console.log(`  ok   ${name}`)
  failures++
  console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`)
}

// ---------------------------------------------------------------------------
// Chargement du hook : TS → JS (annotations retirées), imports injectés en paramètres.
// ---------------------------------------------------------------------------
const src = read('lib/useKeyboardHeight.ts')
const corps = src
  .replace(/^\s*import[^\n]*\n/gm, '')          // les modules sont injectés, pas importés
  .replace(/\bas any\b/g, '')
  .replace(/:\s*any\b/g, '')
  .replace(/\)\s*:\s*number\s*\{/, ') {')
  .replace(/^\s*export\s+/gm, '')

/** Monte le hook avec un faux React + un faux Keyboard. Rend {hauteur(), emit, unmount}. */
function monter (platformOS = 'android') {
  let etat = 0
  const effets = []
  const useState = (init) => { etat = etat === 0 ? init : etat; return [etat, (v) => { etat = v }] }
  const useEffect = (fn) => { effets.push(fn) }

  const listeners = new Map()
  let removes = 0
  const Keyboard = {
    addListener (evt, cb) {
      listeners.set(evt, cb)
      return { remove () { removes++; listeners.delete(evt) } }
    },
  }
  const Platform = { OS: platformOS }

  const fabrique = new Function(
    'useState', 'useEffect', 'Keyboard', 'Platform',
    `${corps}\nreturn useKeyboardHeight;`,
  )
  const hook = fabrique(useState, useEffect, Keyboard, Platform)

  const rendre = () => hook()
  let cleanup = null
  const premier = rendre()
  for (const fn of effets) cleanup = fn() || cleanup   // simule le montage

  return {
    premier,
    hauteur: () => rendre(),
    evenements: () => [...listeners.keys()],
    emit (evt, payload) {
      const cb = listeners.get(evt)
      if (!cb) throw new Error(`aucun écouteur pour ${evt}`)
      cb(payload)
    },
    unmount () { if (cleanup) cleanup() },
    removes: () => removes,
    restants: () => listeners.size,
  }
}

console.log('Clavier — hauteur réelle et compensation du composer')

// 1. Le hook s'abonne à l'événement qui ARRIVE TOUJOURS sur Android (Did, pas Will).
const a = monter('android')
check('android écoute keyboardDidShow/Hide (Will* est iOS-only, il ne viendrait jamais)',
  a.evenements().includes('keyboardDidShow') && a.evenements().includes('keyboardDidHide'),
  `écouté : ${a.evenements().join(', ')}`)

// 2. Clavier fermé = 0 (sinon le composer flotterait en permanence au-dessus du vide).
check('clavier fermé → hauteur 0', a.premier === 0, `rendu ${a.premier}`)

// 3. Clavier ouvert = sa hauteur RÉELLE. C'est tout le correctif : sans ça, le champ de
//    saisie reste sous le clavier (mesuré y1282 vs clavier à y≈1040).
a.emit('keyboardDidShow', { endCoordinates: { height: 336 } })
check('clavier ouvert → hauteur réelle remontée (336)', a.hauteur() === 336,
  `rendu ${a.hauteur()}`)

// 4. Fermeture : on redescend à 0, on ne garde pas un trou.
a.emit('keyboardDidHide')
check('clavier refermé → retour à 0 (pas de trou résiduel)', a.hauteur() === 0,
  `rendu ${a.hauteur()}`)

// 5. Un événement sans coordonnées ne doit pas produire NaN/undefined en paddingBottom
//    (RN jette sur un style non numérique → écran blanc).
a.emit('keyboardDidShow', {})
check('événement sans endCoordinates → 0, jamais NaN/undefined',
  a.hauteur() === 0 && Number.isFinite(a.hauteur()), `rendu ${a.hauteur()}`)

// 6. Démontage : les écouteurs sont retirés (sinon fuite + setState après démontage).
a.emit('keyboardDidShow', { endCoordinates: { height: 300 } })
a.unmount()
check('démontage → les deux écouteurs sont retirés', a.removes() === 2 && a.restants() === 0,
  `remove() appelé ${a.removes()} fois, ${a.restants()} écouteur(s) restant(s)`)

// 7. iOS garde ses événements Will* (animation fluide) — la même source sert les deux OS.
const i = monter('ios')
check('ios écoute keyboardWillShow/Hide',
  i.evenements().includes('keyboardWillShow') && i.evenements().includes('keyboardWillHide'),
  `écouté : ${i.evenements().join(', ')}`)

// ---------------------------------------------------------------------------
// L'écran doit RÉELLEMENT consommer cette hauteur — un hook correct mais non branché
// laisserait le défaut intact à l'écran.
// ---------------------------------------------------------------------------
const screen = read('app/(tabs)/community.tsx')
check('community.tsx utilise le hook', /useKeyboardHeight\s*\(\s*\)/.test(screen))
check('le composer applique la hauteur en paddingBottom',
  /s\.composer\s*,\s*\{\s*paddingBottom:[^}]*kbHeight/.test(screen),
  'le style du composer doit compenser kbHeight')

console.log(failures === 0
  ? '\nOK : le clavier remonte sa hauteur réelle et le composer la compense.'
  : `\n${failures} échec(s).`)
process.exit(failures === 0 ? 0 : 1)
