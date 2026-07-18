// Proof — [marcus] Page ressource dédiée app/resource/[slug].tsx (description + panier +
// « Commencer le parcours ») + resources.tsx qui route DESSUS.
//
// Avant : taper une ressource ouvrait le détail COURS (/course/[slug]) — qui affiche
// « contenu à venir » sur une coquille sans leçon, et ne propose ni panier ni téléchargement
// en tête. Désormais une page dédiée : GET /api/resources/{slug}, description, panier (ajout
// au panier partagé), et « Commencer le parcours » quand la ressource porte de vraies leçons.
//
// Hors-ligne (pas de tsc/node_modules) : on lit les fichiers en TEXTE (commentaires retirés,
// pour ne raisonner que sur le CODE) et on VÉRIFIE le câblage. Rejouable par self_verify :
// exit 0 si tout passe, 1 sinon.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const fails = []

function readCode(rel) {
  const p = join(ROOT, rel)
  if (!existsSync(p)) { fails.push(`fichier introuvable : ${rel}`); return '' }
  // Retire /* … */ et // … pour ne pas valider un motif présent seulement en commentaire.
  return readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

function need(cond, msg) { if (!cond) fails.push(msg) }

// ── 1) La page dédiée existe et est bien câblée ────────────────────────────────
const PAGE = 'app/resource/[slug].tsx'
const page = readCode(PAGE)
if (page) {
  // fetch de l'endpoint ressource dédié
  need(/api\(\s*[`'"]\/api\/resources\//.test(page),
    `${PAGE} : n'appelle pas GET /api/resources/{slug}`)
  // DESCRIPTION
  need(/t\.descriptionLabel/.test(page),
    `${PAGE} : pas de bloc description (t.descriptionLabel)`)
  // PANIER : ajoute au panier partagé de l'onglet Ressources (param cartAdd)
  need(/pathname:\s*['"]\/\(tabs\)\/resources['"]/.test(page) && /cartAdd/.test(page),
    `${PAGE} : pas d'ajout au panier (router.push /(tabs)/resources { cartAdd })`)
  // « Commencer le parcours » : ouvre le parcours COURS quand il y a des leçons
  need(/lesson_count/.test(page) && /pathname:\s*['"]\/course\/\[slug\]['"]/.test(page),
    `${PAGE} : pas de « Commencer le parcours » (lesson_count → /course/[slug])`)
  // Déblocage : crédits ET gemmes (les ressources sont des lignes courses → item_type 'course')
  need(/creditsApi\.unlock\(/.test(page) && /gemsApi\.unlock\(/.test(page),
    `${PAGE} : déblocage crédits/gemmes manquant`)
  // Téléchargement du fichier gaté (accessible)
  need(/Linking\.openURL/.test(page) && /t\.resDownload/.test(page),
    `${PAGE} : pas de bouton Télécharger (Linking.openURL + t.resDownload)`)
}

// ── 2) resources.tsx route DESSUS (plus vers /course) et amorce le panier ──────
const RES = 'app/(tabs)/resources.tsx'
const res = readCode(RES)
if (res) {
  // La carte pousse vers /resource/[slug]
  need(/pathname:\s*['"]\/resource\/\[slug\]['"]/.test(res),
    `${RES} : la carte ne route pas vers /resource/[slug]`)
  // Elle ne route PLUS vers /course/[slug] (dans le onPress de carte)
  need(!/pathname:\s*['"]\/course\/\[slug\]['"]/.test(res),
    `${RES} : la carte route ENCORE vers /course/[slug] (devrait être /resource/[slug])`)
  // Amorçage du panier depuis la page dédiée
  need(/cartAdd/.test(res) && /useLocalSearchParams/.test(res),
    `${RES} : n'amorce pas le panier depuis le param cartAdd`)
}

// ── 3) La route est enregistrée dans le Stack ──────────────────────────────────
const layout = readCode('app/_layout.tsx')
need(/name=["']resource\/\[slug\]["']/.test(layout),
  `app/_layout.tsx : <Stack.Screen name="resource/[slug]"> non enregistré`)

if (fails.length) {
  console.error('ÉCHEC PROOF page ressource dédiée :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log('OK — page ressource dédiée (description + panier + parcours) câblée ; resources.tsx route dessus ; route enregistrée.')
