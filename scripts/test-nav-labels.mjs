/**
 * Barre d'onglets — garde-fou : aucun libellé tronqué, aucun halo criard.
 *
 * Les deux défauts constatés sur appareil (Oukitel WP28, 576×1280 @240dpi → 384dp) :
 *
 *   (a) HALO doré : un disque 40dp `palette.brandGlow` + `elevation.brand` derrière l'icône
 *       de l'onglet actif. Sur Android l'elevation déborde du cercle → tache jaune criarde.
 *       L'état actif se lit déjà au trait doré + à l'icône pleine + au libellé doré.
 *
 *   (b) « Communau… » : le libellé tient en Medium (71.6dp) mais l'onglet ACTIF passe en
 *       Bold (73.5dp) et déborde des ~74dp de l'onglet. Le défaut n'apparaît donc QUE sur
 *       l'onglet sélectionné — d'où le fait qu'il ait survécu aux relectures.
 *
 * Le composant ne devine plus la largeur : chaque onglet MESURE son libellé (Text invisible,
 * toujours en Bold = le pire cas) et la barre en déduit une taille de police COMMUNE aux 5.
 * On rejoue ici cette arithmétique avec les vraies avances de glyphe d'Inter, pour chaque
 * langue et chaque largeur d'écran plausible.
 *
 *   node scripts/test-nav-labels.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { loadFont } from './font-metrics.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LAYOUT = readFileSync(join(ROOT, 'app/(tabs)/_layout.tsx'), 'utf8')
const I18N = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')

const failures = []
const fail = m => failures.push(m)

// ── Les constantes viennent du composant : le test ne peut pas diverger en silence ────
const num = name => {
  const m = LAYOUT.match(new RegExp(`^const ${name} = ([\\d.]+)`, 'm'))
  if (!m) throw new Error(`constante ${name} introuvable dans _layout.tsx`)
  return parseFloat(m[1])
}
const LABEL_BASE = num('LABEL_BASE')
const LABEL_MIN = num('LABEL_MIN')
const LABEL_GUTTER = num('LABEL_GUTTER')
const CORE_TABS = num('CORE_TABS')

// Le CODE seul : les commentaires citent `elevation.brand` pour expliquer sa suppression.
const CODE = LAYOUT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

// ── 1. Contrat de style ───────────────────────────────────────────────────────────────
// (a) aucun halo : ni glow, ni elevation, ni fond coloré sous l'icône active.
for (const banned of ['brandGlow', 'iconGlow', 'elevation']) {
  if (CODE.includes(banned)) fail(`halo interdit : « ${banned} » réapparaît dans la barre d'onglets`)
}
// `letterSpacing` est en points fixes : il ne suit pas `fontSize`. S'il revient sur le libellé,
// la largeur cesse d'être proportionnelle à la taille et la règle de trois du provider déborde.
if (/(probe|label):\s*\{[^}]*letterSpacing/s.test(CODE)) {
  fail('letterSpacing sur probe/label : casse la proportionnalité largeur↔fontSize')
}
const LETTER_SPACING = 0
// L'état actif doit rester marqué — sinon « sobre » deviendrait « invisible ». Ce qui est
// exigé, c'est un indicateur PEINT DANS L'OR (famille `brand*`), pas une forme figée : le
// trait souligné est devenu une pastille (Material 3), et la forme rebougera. Épingler
// `palette.brand` exactement faisait échouer le test sur un simple `brandFaint`, c.-à-d.
// sur un indicateur bien présent — un rouge qui ne dit rien du défaut qu'il est censé voir.
if (!/indicator:\s*\{[^}]*backgroundColor: palette\.brand/s.test(LAYOUT)) {
  fail('indicateur actif absent : l\'onglet actif doit porter un indicateur doré (palette.brand*)')
}
if (!/labelActive:\s*\{[^}]*color: palette\.brand\b/s.test(LAYOUT)) {
  fail('libellé actif : doit passer en or (palette.brand)')
}
// (b) la sonde mesure en Bold (pire cas) et le libellé n'a plus de fontSize figé.
if (!/probe:\s*\{[^}]*fontFamily: fontFamily\.sansBold/s.test(LAYOUT)) {
  fail('la sonde de mesure doit utiliser sansBold : sinon on mesure moins large que l\'onglet actif')
}
if (/^\s*label:\s*\{[^}]*fontSize:/m.test(LAYOUT)) {
  fail('`label` ne doit pas figer fontSize : la taille est calculée et partagée par les 5 onglets')
}
if (!LAYOUT.includes('numberOfLines={1}')) fail('filet de sécurité `numberOfLines={1}` retiré')

// ── 2. Libellés réels, toutes langues ─────────────────────────────────────────────────
const CORE_KEYS = ['navHome', 'navCourses', 'navPodcasts', 'navCommunity', 'navProfile']
const LANGS = ['fr', 'en', 'es', 'it', 'pt', 'ru', 'de', 'zh', 'hi', 'ar', 'id', 'ja', 'tr']

// Les blocs de langue se suivent dans l'ordre déclaré en tête d'i18n.ts ; on lit la n-ième
// occurrence de chaque clé.
const valuesOf = key => {
  const found = [...I18N.matchAll(new RegExp(`\\b${key}: '([^']*)'`, 'g'))].map(m => m[1])
  if (found.length !== LANGS.length) {
    fail(`${key} : ${found.length} traductions trouvées, ${LANGS.length} langues attendues`)
  }
  return found
}
const labelsByLang = Object.fromEntries(LANGS.map(l => [l, {}]))
for (const key of CORE_KEYS) {
  valuesOf(key).forEach((v, i) => { if (LANGS[i]) labelsByLang[LANGS[i]][key] = v })
}

// ── 3. Simulation : la taille commune, comme LabelSizeProvider ────────────────────────
// `INTER_FONT_DIR` permet de pointer un node_modules voisin (worktree sans dépendances).
const FONT_DIR = process.env.INTER_FONT_DIR ?? join(ROOT, 'node_modules/@expo-google-fonts/inter')
const bold = loadFont(join(FONT_DIR, '700Bold/Inter_700Bold.ttf'))

// 384dp = l'appareil de test (Oukitel WP28). 320dp = le plus étroit encore en circulation.
const SCREENS = [320, 360, 384, 411, 432]

const sharedSize = (labels, screenW) => {
  const avail = screenW / CORE_TABS - LABEL_GUTTER
  const widest = Math.max(...labels.map(l => bold.measure(l, LABEL_BASE, LETTER_SPACING)))
  const size = widest > avail ? Math.max(LABEL_MIN, LABEL_BASE * (avail / widest)) : LABEL_BASE
  return { avail, widest, size }
}

const skipped = []
let smallest = { size: Infinity }
for (const lang of LANGS) {
  const labels = CORE_KEYS.map(k => labelsByLang[lang][k]).filter(Boolean)
  if (labels.length !== CORE_KEYS.length) { fail(`${lang} : libellés de nav manquants`); continue }
  // Inter ne porte ni CJK, ni devanagari, ni arabe : Android substitue Noto, qu'on ne peut pas
  // mesurer ici. On ne devine pas — c'est le rôle de la mesure à l'exécution.
  if (!labels.every(l => bold.covers(l))) { skipped.push(lang); continue }

  for (const screenW of SCREENS) {
    const { avail, widest, size } = sharedSize(labels, screenW)
    if (size < LABEL_MIN - 1e-9) fail(`${lang} @${screenW}dp : police ${size.toFixed(2)}dp < plancher ${LABEL_MIN}`)
    // Largeur RÉELLE au rendu (letterSpacing ne se met pas à l'échelle avec la police).
    for (const l of labels) {
      const w = bold.measure(l, size, LETTER_SPACING)
      if (w > avail + 0.01) {
        fail(`${lang} @${screenW}dp : « ${l} » ferait ${w.toFixed(1)}dp pour ${avail.toFixed(1)}dp → tronqué`)
      }
    }
    if (size < smallest.size) smallest = { size, lang, screenW, widest }
  }
}

// ── 4. Témoin : l'ancien comportement (taille figée) tronquait bien ───────────────────
const fr = CORE_KEYS.map(k => labelsByLang.fr[k])
const availDevice = 384 / CORE_TABS - LABEL_GUTTER
const comm = bold.measure(labelsByLang.fr.navCommunity, LABEL_BASE, LETTER_SPACING)
if (comm <= availDevice) {
  fail('témoin caduc : « Communauté » ne déborde plus à taille figée — le test ne prouve plus rien')
}
const fixed = sharedSize(fr, 384)

if (failures.length) {
  console.error('✗ barre d\'onglets — %d problème(s) :', failures.length)
  for (const f of failures) console.error('  •', f)
  process.exit(1)
}
console.log('✓ style : pas de halo (glow/elevation), trait doré + libellé or conservés comme état actif')
console.log('✓ %d langues × %d largeurs d\'écran : les 5 libellés tiennent en entier, en gras (onglet actif)',
  LANGS.length - skipped.length, SCREENS.length)
console.log('✓ pire cas : %s @%ddp → police %sdp (plancher %s)',
  smallest.lang, smallest.screenW, smallest.size.toFixed(2), LABEL_MIN)
console.log('✓ témoin @384dp : « %s » en gras = %sdp pour %sdp d\'onglet → l\'ancienne taille figée (%s) tronquait ; la taille commune tombe à %sdp et tient',
  labelsByLang.fr.navCommunity, comm.toFixed(1), availDevice.toFixed(1), LABEL_BASE, fixed.size.toFixed(2))
console.log('• non mesurables hors-appareil (Inter n\'a pas ces écritures, Android substitue Noto) : %s',
  skipped.join(', ') || '—')
