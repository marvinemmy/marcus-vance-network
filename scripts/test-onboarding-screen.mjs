/**
 * Écran Onboarding — garde-fous.
 *
 * C'est le PREMIER écran de l'app. Ce qu'il montrait au 2026-07-10 :
 *
 *  1. Le bouton d'action prenait la couleur d'accent du slide : GRIS (#888d92) au slide 3,
 *     BLANC (#D9D9D9) au slide 4, BRONZE (#8B6A28) au slide 5. Trois boutons hors marque
 *     dans une identité or/noir, et le libellé noir du slide 5 tombait à 3.95:1 (< AA).
 *  2. Le sous-titre du slide 5 était peint en `brandDim`, que `design.ts` documente
 *     lui-même comme « décor seul — sous le seuil AA en texte » (4.04:1).
 *  3. Le slide 6 — celui du bouton « Créer mon compte » — annonçait « votre compte est
 *     prêt, connectez-vous » et exigeait une « clé de licence », alors que `_layout.tsx`
 *     acte « ZÉRO gate entre le login et la plateforme : ni licence, ni profil ».
 *  4. `signupUrl()` existait, portait `'onboarding'` dans sa propre signature, et n'était
 *     appelée par personne : toute inscription venue de l'app comptait en trafic direct.
 *  5. `slide6Bullet5` (« aucune carte de crédit — débloquez via votre contribution P2P »)
 *     était traduit dans 13 langues et lu par personne : la boucle s'arrêtait à 4.
 *  6. La flèche « → » vivait DANS les 13 chaînes traduites (donc à l'envers en arabe,
 *     et énoncée par le lecteur d'écran).
 *  7. Aucun retour arrière : six slides à sens unique.
 *  8. « Passer » était le seul contrôle sans `accessibilityRole`.
 *
 * Les tests lisent le TEXTE des fichiers (pas de tsc, pas de node_modules : le projet
 * entier sature la RAM de la machine de dev).
 *
 *   node scripts/test-onboarding-screen.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { palette } from '../lib/design.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ok   ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`)
}

const screen = read('app/(auth)/onboarding.tsx')
const login = read('app/(auth)/login.tsx')
const i18n = read('lib/i18n.ts')

// ── WCAG 2.1 — luminance relative et rapport de contraste ────────────────────────
const chan = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const AA = 4.5

console.log('\nÉcran Onboarding — invariants\n')

// ── 1. Le bouton d'action est OR sur les six slides ──────────────────────────────
// L'accent du slide teinte le décor ; il ne doit jamais atterrir sur `s.btn`.
const btnStyle = screen.match(/^\s*btn: \{([^}]*)\}/m)
check('1. `s.btn` déclare un fond fixe', !!btnStyle, 'style `btn` introuvable')
if (btnStyle) {
  check(
    '1. le fond du bouton est `palette.brand` (or)',
    /backgroundColor: palette\.brand\b/.test(btnStyle[1]),
    `btn: {${btnStyle[1].trim()}}`,
  )
}
check(
  "1. aucun bouton ne prend l'accent du slide",
  !/style=\{\[s\.btn,\s*\{\s*backgroundColor: slide\.accent/.test(screen),
  '`[s.btn, { backgroundColor: slide.accent }]` est de retour',
)
check(
  '1. le libellé du bouton tient AA sur le fond doré',
  contrast(palette.onBrand, palette.brand) >= AA,
  `${contrast(palette.onBrand, palette.brand).toFixed(2)}:1 < ${AA}`,
)

// ── 2. Toute couleur de TEXTE des slides tient AA sur le fond ────────────────────
// `SLIDE_VISUALS` sépare `accent` (décor, libre) de `text` (lu, donc contraint).
const visuals = [...screen.matchAll(/\{ icon: '([\w]+)',\s*accent: ([\w.]+),\s*ring: '[^']*',\s*text: ([\w.]+) \}/g)]
check('2. les 6 slides déclarent un `text` distinct de l\'`accent`', visuals.length === 6, `${visuals.length} slide(s) reconnus`)
const resolve = (expr) => {
  const key = expr.replace(/^palette\./, '')
  const v = palette[key]
  if (typeof v !== 'string' || !v.startsWith('#')) throw new Error(`couleur non résolue: ${expr}`)
  return v
}
for (const [, icon, , textExpr] of visuals) {
  const hex = resolve(textExpr)
  const r = contrast(hex, palette.bg)
  check(`2. texte du slide « ${icon} » (${textExpr} ${hex}) ≥ AA sur bg`, r >= AA, `${r.toFixed(2)}:1 < ${AA}`)
}
// Le piège d'origine, nommément : brandDim ne peut PAS servir de couleur de texte.
check(
  '2. `brandDim` reste hors des couleurs de texte',
  contrast(palette.brandDim, palette.bg) < AA && !visuals.some(([, , , tx]) => tx === 'palette.brandDim'),
  '`brandDim` est redevenu une couleur de texte alors qu\'il est sous AA',
)

// ── 3. Le slide 6 ne promet plus ni compte préexistant ni licence ────────────────
const LICENCE = /licen[sc]e|лиценз|Lizenz|许可|लाइसेंस|ترخيص|ライセンス|lisans|licença/i
const slide6 = [...i18n.matchAll(/^  (slide6(?:Subtitle|Body|Bullet1)): (['"])([\s\S]*?)\2,$/gm)]
check('3. slide6Subtitle/Body/Bullet1 présents dans les 13 langues', slide6.length === 39, `${slide6.length} chaîne(s) trouvées`)
const licenceHits = slide6.filter(([, , , v]) => LICENCE.test(v))
check(
  '3. aucune mention de « licence » sur le slide 6',
  licenceHits.length === 0,
  licenceHits.map(([, k, , v]) => `${k}: ${v}`).join('\n       '),
)

// ── 4. L'inscription se fait DANS L'APP depuis les deux écrans d'entrée ──────────
// Ces deux contrôles exigeaient l'inverse : que les CTA ouvrent `signupUrl(...)` dans le
// NAVIGATEUR. L'attribution utm_* était sauve, mais le parcours ne l'était pas — le
// nouvel arrivant quittait l'app pour s'inscrire ailleurs, puis devait revenir à la main
// retaper email et mot de passe. L'attribution voyage désormais dans le corps de la
// requête d'inscription (`attribution: { utm_source: 'app', … }` → RegisterRequest), donc
// on ne perd rien en gardant l'utilisateur chez nous. Le détail du parcours est verrouillé
// par scripts/test-signup-path.js.
check("4. onboarding mène à l'écran d'inscription interne", /leaveOnboarding\('\/\(auth\)\/signup'\)/.test(screen))
check("4. login mène à l'écran d'inscription interne", /router\.push\('\/\(auth\)\/signup'\)/.test(login))
check(
  "4. aucun des deux écrans n'éjecte plus vers le signup web",
  !/signupUrl\(|SIGNUP_URL/.test(screen) && !/signupUrl\(|SIGNUP_URL/.test(login),
)

// ── 5. La 5e puce du slide 6 est rendue ─────────────────────────────────────────
// `['"]` : sans lui, la déclaration de type `slide6Bullet5: string` se compte comme une langue.
check('5. `slide6Bullet5` est traduit dans les 13 langues', (i18n.match(/^  slide6Bullet5: ['"]/gm) || []).length === 13)
const maxB = screen.match(/const MAX_BULLETS = (\d+)/)
check('5. la boucle de puces va jusqu\'à 5', !!maxB && Number(maxB[1]) >= 5, `MAX_BULLETS = ${maxB?.[1]}`)
check(
  '5. la boucle est générique (plus de `[1, 2, 3, 4]` codé en dur)',
  !/\[1, 2, 3, 4\]\.map/.test(screen),
)

// ── 6. Aucun glyphe décoratif dans la donnée traduite ───────────────────────────
const GLYPHS = /[→←✓✔➜➔▶►]/
const onbStrings = [...i18n.matchAll(/^  (onboarding\w+|next|back): (['"])([\s\S]*?)\2,$/gm)]
const glyphHits = onbStrings.filter(([, , , v]) => GLYPHS.test(v))
check(
  '6. pas de flèche/coche dans les chaînes onboarding/next/back',
  glyphHits.length === 0,
  glyphHits.map(([, k, , v]) => `${k}: ${v}`).join('\n       '),
)
check('6. la flèche est rendue par une icône vectorielle', /<Icon name=\{RTL_LANGS\.has\(lang\) \? 'back' : 'next'\}/.test(screen))
check("6. l'arabe est déclaré RTL", /RTL_LANGS = new Set\(\[[^\]]*'ar'/.test(screen))

// ── 7. Retour arrière possible ──────────────────────────────────────────────────
check('7. un contrôle « retour » existe dès le slide 2', /!isFirst && \(/.test(screen) && /animateToStep\(step - 1, -1\)/.test(screen))
check('7. la transition est verrouillée contre le double tap', /busy\.current/.test(screen))
check('7. `animateToStep` refuse un index hors bornes', /nextStep < 0 \|\| nextStep >= SLIDES\.length/.test(screen))

// ── 8. Accessibilité : tout contrôle a un rôle et un libellé ────────────────────
// La balise s'arrête au `>` SEUL SUR SA LIGNE : un `>` naïf coupe sur la flèche `=>`
// de `onPress`, et le bloc de props se lit alors vide — donc conforme, à tort.
const touchables = [...screen.matchAll(/<TouchableOpacity\b([\s\S]*?)\n\s*>/g)].map((m) => m[1])
check(
  '8. 5 contrôles tactiles recensés (retour, passer, suivant, principal, secondaire)',
  touchables.length === 5,
  `${touchables.length} trouvé(s)`,
)
const sansRole = touchables.filter((a) => !/accessibilityRole="button"/.test(a))
check('8. chaque `TouchableOpacity` a `accessibilityRole="button"`', sansRole.length === 0, `${sansRole.length} sans rôle`)
const sansLabel = touchables.filter((a) => !/accessibilityLabel=/.test(a))
check('8. chaque `TouchableOpacity` a un `accessibilityLabel`', sansLabel.length === 0, `${sansLabel.length} sans libellé`)
check("8. l'illustration est masquée au lecteur d'écran", /accessibilityElementsHidden/.test(screen))
check('8. la pagination expose sa progression', /accessibilityRole="progressbar"/.test(screen))

// ── 9. Rien de mort ne subsiste ─────────────────────────────────────────────────
// `noCCRow`/`noCCText` : styles d'une ligne « aucune carte de crédit » retirée du JSX,
// dont la chaîne i18n (`slide6Bullet5`) est restée orpheline pendant ce temps.
// `Dimensions` : `const { width } = Dimensions.get('window')` n'était lu nulle part.
for (const dead of ['noCCRow', 'noCCText', 'Dimensions'])
  check(`9. \`${dead}\` (mort) retiré de l'écran`, !new RegExp(`\\b${dead}\\b`).test(screen))
// `fontSize`/`fontFamily` étaient importés de `design.ts` sans être lus. Ils restent des
// propriétés légitimes de `StyleSheet` : c'est l'IMPORT qu'on vérifie, pas le mot.
const designImport = screen.match(/^import \{([^}]*)\} from '\.\.\/\.\.\/lib\/design'/m)
check('9. import de `design.ts` présent', !!designImport)
if (designImport) {
  const named = designImport[1].split(',').map((x) => x.trim()).filter(Boolean)
  check(
    '9. `design.ts` n\'est importé que pour `palette`',
    named.length === 1 && named[0] === 'palette',
    `importe: ${named.join(', ')}`,
  )
}

// ── 10. Une traduction vide ne laisse pas de boîte fantôme ──────────────────────
check('10. la boîte de puces n\'est rendue que si elle a du contenu', /slide\.bullets\.length > 0 && \(/.test(screen))

console.log(failures === 0 ? '\nTous les invariants tiennent.\n' : `\n${failures} invariant(s) cassé(s).\n`)
process.exit(failures === 0 ? 0 : 1)
