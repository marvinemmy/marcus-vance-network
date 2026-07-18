/**
 * Verrouille l'identité OR/NOIR sur les deux endroits où l'arc-en-ciel était revenu.
 *
 * 1. CTA d'achat en VIOLET (#7C3AED) : le bouton « débloquer avec des gemmes » vivait en
 *    violet sur le détail de cours, la série de podcasts et le lecteur de podcast. Or la
 *    règle produit est fixée depuis `credits-history.tsx` : gemmes = or clair, crédits =
 *    or vif. Deux nuances d'or, jamais une seconde couleur de marque.
 *
 * 2. Écran LIGUE en arc-en-ciel : les 20 paliers portaient du violet, du bleu, du vert,
 *    du rose et de l'orange. La couleur ne doit dire que le RANG (rampe métallique :
 *    pierre → cuivre → argent → or) ; le palier se distingue par son nom et son icône.
 *
 * Le test ne recopie pas la liste des couleurs : il vérifie l'INVARIANT (chaque teinte est
 * soit quasi-neutre, soit dans la bande d'or), donc il survit à un futur ré-étalonnage de
 * la rampe tout en refusant une teinte hors-marque.
 *
 * Lancement :  node scripts/test-brand-palette.mjs
 * (pas de tsc, pas de node_modules : lecture de texte brut — le projet entier sature la RAM.)
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ok   ${name}`)
const fail = (name, detail) => { failures++; console.log(`  FAIL ${name}\n       ${detail}`) }

// ── Teintes : neutre (gris/argent/platine) ou bande d'or (~25°–50°) ───────────────
function hueSat(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  const sat = max === 0 ? 0 : d / max
  if (d === 0) return { hue: 0, sat: 0 }
  let hue
  if (max === r) hue = 60 * (((g - b) / d) % 6)
  else if (max === g) hue = 60 * ((b - r) / d + 2)
  else hue = 60 * ((r - g) / d + 4)
  return { hue: (hue + 360) % 360, sat }
}

const NEUTRAL_SAT = 0.10   // en deçà : gris / argent / platine, hors-teinte
const GOLD_MIN = 25        // cuivre (#B87333 ≈ 29°)
const GOLD_MAX = 50        // or pâle (#F2CE90 ≈ 38°), or vif (#C4963A ≈ 42°)
// Les ors de la marque sont FEUTRÉS (sat ≤ 0.76 : bronze #CD7F32 = 0.76, or #C4963A = 0.70).
// Sans ce plafond, un orange fluo (#F39C12, sat 0.93) ou le jaune pur (#FFD700, sat 1.0) —
// les deux teintes justement retirées de la Ligue — repasseraient par la bande de teinte.
const GOLD_SAT_MAX = 0.80

const onBrand = (hex) => {
  const { hue, sat } = hueSat(hex)
  if (sat < NEUTRAL_SAT) return true
  return hue >= GOLD_MIN && hue <= GOLD_MAX && sat <= GOLD_SAT_MAX
}

// ── 1. Aucun violet d'achat nulle part dans le code d'écran ───────────────────────
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e.startsWith('.')) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|jsx?)$/.test(p)) out.push(p)
  }
  return out
}

console.log('\nCTA d\'achat : pas de violet')
const PURPLE = /#7C3AED|rgba\(\s*124\s*,\s*58\s*,\s*237/i
const sources = ['app', 'components', 'lib'].flatMap((d) => walk(join(ROOT, d)))
const purpleHits = sources.filter((f) => PURPLE.test(readFileSync(f, 'utf8')))
if (purpleHits.length) fail('aucun #7C3AED dans app/ components/ lib/', purpleHits.map((f) => relative(ROOT, f)).join(', '))
else ok(`aucun #7C3AED dans app/ components/ lib/  — ${sources.length} fichiers scannés`)

// Le bouton gemmes doit rester une NUANCE D'OR, pas un aplat neutre : on exige un token.
const GEMS_CTA = [
  ['app/course/[slug].tsx', /unlockBtnGems:\s*{\s*backgroundColor:\s*(colors\.gold3|palette\.brandSubtle)/],
  ['app/podcast/[id].tsx', /overlayGemsBtn:\s*{\s*backgroundColor:\s*(colors\.gold3|palette\.brandSubtle)/],
  // ⚠️ Ce garde-fou vérifie que le CTA gemmes utilise un TOKEN d'or clair — pas qu'il soit
  // écrit sous une forme précise. Il exigeait un ternaire inline `backgroundColor: gems >= …`
  // et tombait en rouge quand l'écran est passé à DEUX boutons distincts (assez de gemmes →
  // débloquer ; pas assez → aller à la boutique, le correctif de l'impasse de paywall du
  // 18/07). L'implémentation était pourtant bien tokenisée : c'est le test qui était trop
  // rigide. On vérifie donc le TOKEN, quelle que soit la forme.
  ['app/podcast-series/[series].tsx', /backgroundColor:\s*(colors\.gold3|palette\.brandSubtle)/],
]
for (const [file, re] of GEMS_CTA) {
  if (re.test(read(file))) ok(`${file} : CTA gemmes = or clair (token)`)
  else fail(`${file} : CTA gemmes = or clair (token)`, 'couleur en dur ou token inattendu')
}

// ── 2. Ligue : aucune teinte hors bande d'or / neutre ─────────────────────────────
console.log('\nÉcran Ligue : rampe métallique, zéro arc-en-ciel')

// L'écran a déménagé sous `(tabs)/`. Lire les deux chemins en dur faisait lever ENOENT à
// `read()`, ce qui tuait le fichier de test AVANT toute assertion : le garde or/noir ne
// gardait plus rien, sans qu'aucun `fail()` ne le dise. On ne visite que les chemins
// existants — mais si AUCUN n'existe, c'est un échec, jamais un silence.
const leagueFiles = ['app/league.tsx', 'app/(tabs)/league.tsx'].filter(f => existsSync(join(ROOT, f)))
if (!leagueFiles.length) fail('écran Ligue trouvé', 'ni app/league.tsx ni app/(tabs)/league.tsx')

for (const file of leagueFiles) {
  const src = read(file)

  const tiers = [...src.matchAll(/{\s*name:\s*'([^']+)'[^}]*color:\s*'(#[0-9A-Fa-f]{6})'\s*}/g)]
  if (tiers.length < 20) {
    fail(`${file} : 20 paliers lus`, `${tiers.length} trouvé(s) — le format de LEAGUE_TIERS a changé`)
    continue
  }
  const offBrand = tiers.filter(([, , hex]) => !onBrand(hex))
  if (offBrand.length) {
    fail(`${file} : paliers dans l'identité or/noir`,
      offBrand.map(([, n, h]) => `${n}=${h} (teinte ${hueSat(h).hue.toFixed(0)}°)`).join(', '))
  } else ok(`${file} : ${tiers.length} paliers, tous neutres ou or`)

  // Progression : la brillance ne doit jamais reculer sur la longue rampe des gemmes
  // (Émeraude → Légende), sinon un rang supérieur paraît « moins précieux ».
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((a, b) => a + b, 0)
  const gemEra = tiers.slice(7).map(([, name, hex]) => ({ name, hex, l: lum(hex) }))
  const regress = gemEra.filter((t, i) => i > 0 && t.l <= gemEra[i - 1].l)
  if (regress.length) fail(`${file} : brillance croissante Émeraude→Légende`, regress.map((t) => t.name).join(', '))
  else ok(`${file} : brillance croissante Émeraude→Légende`)

  const medals = src.match(/const MEDAL_COLORS = \[([^\]]+)\]/)
  const medalHex = medals ? [...medals[1].matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0]) : []
  if (medalHex.length === 3 && medalHex.every(onBrand)) ok(`${file} : podium (or/argent/bronze) dans l'identité`)
  else fail(`${file} : podium dans l'identité`, medalHex.join(', ') || 'MEDAL_COLORS introuvable')

  const dflt = src.match(/const DEFAULT_LEAGUE_COLOR = '(#[0-9A-Fa-f]{6})'/)
  if (dflt && onBrand(dflt[1])) ok(`${file} : couleur de repli dans l'identité`)
  else fail(`${file} : couleur de repli dans l'identité`, dflt ? dflt[1] : 'introuvable')
}

console.log(failures ? `\n❌ ${failures} régression(s) de marque.` : '\nTout est vert.')
process.exit(failures ? 1 : 0)
