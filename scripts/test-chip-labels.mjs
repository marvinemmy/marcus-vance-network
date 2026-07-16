/**
 * Puces / pastilles — aucun libellé HACHÉ (coupe sèche sans ellipsis).
 *
 * Deux défauts constatés sur appareil :
 *
 *   (a) Cours — la pastille de catégorie de chaque carte (`catPill`) affichait
 *       « BUSINESS & ENTREPRENE » : une coupe SÈCHE, sans « … ». La pastille vit dans une
 *       rangée (`cardBodyTop`) partagée avec le compteur de leçons ; en `flexShrink: 1` +
 *       `numberOfLines={1}`, une catégorie longue débordait et Android tronquait — mais le
 *       tracking `letterSpacing` mangeait l'ellipsis, d'où la coupe brute. On passe à
 *       `numberOfLines={2}` + `ellipsizeMode="tail"` : le libellé s'enroule sur deux lignes
 *       (donc VISIBLE en entier pour les catégories réalistes) et, dans le pire cas, tombe
 *       sur une ellipsis PROPRE au lieu d'un hachage.
 *
 *   (b) Communauté — les puces de salon (`#victoires`, `#business`…) et de pays portaient
 *       `numberOfLines={1}` dans un `ScrollView` HORIZONTAL. Le libellé n'a pas besoin d'être
 *       tronqué là — il y a la place de défiler — et `numberOfLines` provoquait une coupe
 *       (« #victo… »). On le retire : le libellé s'affiche en entier sur une ligne.
 *
 * On MESURE la largeur réelle (Courier New = 0.6 em fixe, monospace) pour prouver que :
 *   1. à UNE ligne, une catégorie longue débordait la pastille (le défaut existait) ;
 *   2. à DEUX lignes, la même catégorie tient en entier (le correctif la révèle).
 *
 *   node scripts/test-chip-labels.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8')
const COURSES = read('app/(tabs)/courses.tsx')
const COMMUNITY = read('app/(tabs)/community.tsx')

const failures = []
const check = (cond, msg) => { if (!cond) failures.push(msg) }

// ── 1. Contrat de rendu ────────────────────────────────────────────────────────
// (a) Pastille catégorie des cartes Cours : enroulement 2 lignes + ellipsis propre.
const catPillTag = COURSES.match(/<Text style=\{\[s\.catPillText[\s\S]*?\/Text>/)?.[0] ?? ''
check(/numberOfLines=\{2\}/.test(catPillTag),
  'catPill : le libellé doit pouvoir passer sur 2 lignes (numberOfLines={2}) au lieu d\'être haché à 1')
check(/ellipsizeMode="tail"/.test(catPillTag),
  'catPill : ellipsizeMode="tail" — une ellipsis PROPRE dans le pire cas, jamais une coupe sèche')
check(!/numberOfLines=\{1\}/.test(catPillTag),
  'catPill : numberOfLines={1} réintroduit → retour à la coupe sèche')
// La pastille doit toujours pouvoir rétrécir pour ne pas écraser le compteur de leçons.
check(/catPill:\s*\{\s*flexShrink:\s*1/.test(COURSES), 'catPill doit garder flexShrink: 1')

// (b) Puces de salon/pays de la Communauté : plus de troncature dans le scroll horizontal.
const chipTexts = [...COMMUNITY.matchAll(/<Text style=\{\[s\.chipText[\s\S]*?<\/Text>/g)].map(m => m[0])
check(chipTexts.length >= 2, `2 puces attendues (salon + pays), ${chipTexts.length} trouvée(s)`)
for (const tag of chipTexts) {
  check(!/numberOfLines/.test(tag),
    'puce Communauté : numberOfLines force une coupe dans un scroll horizontal (le libellé a la place de défiler)')
}
// Le scroll horizontal doit rester (sinon les puces s'empileraient / se couperaient autrement).
check(/<ScrollView\s+horizontal/.test(COMMUNITY), 'les puces de salon doivent vivre dans un ScrollView horizontal')

// ── 2. Mesure : la coupe existait à 1 ligne, le correctif la lève à 2 lignes ────
// Géométrie tirée des styles (lib/design.ts) : sp[5]=20, sp[4]=16, sp[2]=8, micro=10.
const CARD_MARGIN = 20   // s.card.marginHorizontal = sp[5], ×2
const BODY_PAD = 16      // s.cardBody.padding = sp[4], ×2
const ROW_GAP = 8        // s.cardBodyTop.gap = sp[2]
const PILL_CHROME = 9 * 2 + 1 * 2  // catPill paddingHorizontal ×2 + borderWidth ×2
const MICRO = 10
const LS_PILL = 2        // catPillText.letterSpacing
const LS_META = 0.5      // metaText.letterSpacing
const MONO = 0.6         // Courier New : avance fixe 0.6 em

// Largeur d'un texte monospace, tracking compris (borne haute : tracking après CHAQUE glyphe).
const textW = (s, ls) => [...s].length * (MICRO * MONO + ls)

// Enroulement gourmand mot-à-mot ; renvoie {lines, wordFits} — un mot insécable plus large que
// la ligne ne « tient » pas et finira en ellipsis.
function wrap(text, avail, ls) {
  const words = text.split(/\s+/)
  const wordFits = words.every(w => textW(w, ls) <= avail)
  const lines = []
  let cur = ''
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w
    if (textW(trial, ls) <= avail || !cur) cur = trial
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  return { lines: lines.length, wordFits }
}

// Largeur allouée à la pastille dans la rangée (flexShrink partagé avec le compteur, formule Yoga :
// répartition du déficit au prorata de la largeur naturelle).
function pillTextAvail(screen, catLabel, meta) {
  const bodyInner = screen - 2 * CARD_MARGIN - 2 * BODY_PAD
  const S = bodyInner - ROW_GAP
  const a = textW(catLabel, LS_PILL) + PILL_CHROME  // largeur naturelle de la pastille (1 ligne)
  const b = textW(meta, LS_META)                    // largeur naturelle du compteur
  const pillBox = a + b <= S ? a : a * S / (a + b)
  return pillBox - PILL_CHROME
}

// Catégories réalistes : les 8 de la base de dev (« Advertising » la plus longue) + les formes
// longues du catalogue WooCommerce de prod que le testeur a signalées coupées.
const CATEGORIES = [
  'ADVERTISING', 'AI & TECH', 'MARKETING',
  'BUSINESS & ENTREPRENEURSHIP', 'PERSONAL DEVELOPMENT', 'SALES & NEGOTIATION',
].map(c => c.toUpperCase())
const META = '3 sections · 12 lessons'   // compteur EN représentatif (mono, non capitalisé)
const SCREENS = [360, 384, 411]          // Android médian · appareil de test · Pixel large

let revealed = 0
let witnessed = 0
for (const cat of CATEGORIES) {
  for (const screen of SCREENS) {
    const avail = pillTextAvail(screen, cat, META)
    const oneLine = textW(cat, LS_PILL)
    // Régression : au moins une catégorie longue débordait la pastille à 1 ligne.
    if (oneLine > avail + 0.5) witnessed++
    // Correctif : à 2 lignes, tout mot tient et le libellé s'enroule en ≤ 2 lignes → visible en entier.
    const { lines, wordFits } = wrap(cat, avail, LS_PILL)
    if (oneLine > avail + 0.5 && wordFits && lines <= 2) revealed++
    // Un libellé qui débordait à 1 ligne ne doit JAMAIS avoir besoin de 3 lignes ni casser un mot
    // sur les écrans testés : sinon le correctif ne « révèle » rien de plus qu'avant.
    if (oneLine > avail + 0.5) {
      check(wordFits, `[${screen}dp] « ${cat} » : un mot dépasse la pastille (${avail.toFixed(0)}dp) → ellipsis inévitable`)
      check(lines <= 2, `[${screen}dp] « ${cat} » : ${lines} lignes nécessaires (max 2)`)
    }
  }
}
check(witnessed > 0, 'témoin de régression caduc : aucune catégorie ne débordait à 1 ligne — le test ne prouve rien')
check(revealed > 0, 'le correctif ne révèle aucune catégorie de plus (2 lignes) qu\'à 1 ligne')

// ── Verdict ────────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error('✗ puces/pastilles — %d problème(s) :', failures.length)
  for (const f of failures) console.error('  •', f)
  process.exit(1)
}
console.log('✓ Cours : pastille catégorie = 2 lignes + ellipsis « tail » (plus de coupe sèche), flexShrink conservé')
console.log('✓ Communauté : puces salon + pays sans numberOfLines → libellé (#victoires…) entier dans le scroll')
console.log('✓ mesure : %d cas où une catégorie débordait à 1 ligne ; %d révélés en entier à 2 lignes',
  witnessed, revealed)
