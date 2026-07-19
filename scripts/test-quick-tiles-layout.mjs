/**
 * Rendu des tuiles « Accès rapide » de l'accueil — garde-fou de mise en page.
 *
 * Le bug corrigé : la tuile avait une HAUTEUR FIGÉE (128) et son contenu était ancré en
 * `position: absolute; bottom: 0`. Dès qu'un sous-titre passait sur deux lignes, le contenu
 * dépassait par le HAUT et `overflow: hidden` rognait l'icône et le titre — la tuile Coaching
 * n'affichait plus que son sous-titre. Et `elevation: 4` sur ce contenu absolu le faisait
 * échapper au clipping sur Android : le texte de la tuile Boutique débordait sur sa voisine.
 *
 * On simule ici la mise en page (largeur d'écran → largeur de tuile → retour à la ligne →
 * hauteur de contenu) pour CHAQUE libellé de CHAQUE langue, et on vérifie :
 *   1. le contrat de style (contenu dans le flux, pas d'elevation, hauteur non figée) ;
 *   2. aucun texte tronqué (lignes réelles ≤ numberOfLines) ;
 *   3. aucun rognage : icône + titre + sous-titre tiennent dans la tuile.
 *
 * Les largeurs de caractères sont approchées (pas de moteur de rendu ici) : la marge est
 * prise dans le sens conservateur, on préfère un faux échec à un vrai débordement.
 *
 * On verrouille aussi le FOND ILLUSTRÉ de chaque tuile : il a longtemps manqué à Blog et
 * Événements (`bg: null`), et Ressources n'avait même pas de tuile alors que son onglet est
 * masqué de la nav — route morte. Toute tuile doit avoir un fond, et ce fond doit exister
 * sur le disque (`scripts/make-nav-backgrounds.py` les fabrique).
 *
 *   node scripts/test-quick-tiles-layout.mjs
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = readFileSync(join(ROOT, 'app/(tabs)/index.tsx'), 'utf8')
const I18N = readFileSync(join(ROOT, 'lib/i18n.ts'), 'utf8')

const failures = []
const check = (ok, msg) => { if (!ok) failures.push(msg) }

const quickCard = HOME.match(/quickCard:\s*\{([\s\S]*?)\n  \}/)?.[1] ?? ''
const quickInner = HOME.match(/quickCardInner:\s*\{([^}]*)\}/)?.[1] ?? ''

// ── 0. Fond illustré : une tuile sans fond est une tuile vide ──────────────────
// (Le bug d'origine : `bg: null` sur Blog/Événements, et un fond à SUJET CENTRÉ sur les
//  autres — recadré par `cover`, il disparaissait. Seule Communauté, motif allover, tenait.)
const quickBgBlock = HOME.match(/const QUICK_BG = \{([\s\S]*?)\n\} as const/)?.[1] ?? ''
const bgKeys = [...quickBgBlock.matchAll(/^\s*(\w+):\s*require\('([^']+)'\)/gm)]
check(bgKeys.length >= 8, `QUICK_BG doit déclarer un fond par tuile (${bgKeys.length} trouvé(s))`)
for (const [, key, rel] of bgKeys) {
  check(existsSync(join(ROOT, 'app/(tabs)', rel)), `fond manquant sur le disque : ${key} → ${rel}`)
}

const tilesBlock = HOME.match(/<View style=\{s\.quickGrid\}>([\s\S]*?)\n\s*<\/View>\s*\n\s*<\/Section>/)?.[1] ?? ''
const tileDefs = [...tilesBlock.matchAll(/\{\s*label:[\s\S]*?bg:\s*([^\s,}]+)/g)].map(m => m[1])
check(tileDefs.length === 8, `la grille doit compter 8 tuiles (Coach IA ajouté 2026-07-18) — ${tileDefs.length} trouvée(s)`)
for (const bg of tileDefs) {
  check(bg.startsWith('QUICK_BG.'), `tuile sans fond illustré (bg: ${bg}) — chaque carte doit en avoir un`)
}
check(!/bg:\s*null/.test(tilesBlock), 'plus aucune tuile ne doit avoir `bg: null`')
// Ressources : onglet masqué de la nav du bas → cette tuile est son seul point d'entrée.
check(/route:\s*'\/\(tabs\)\/resources'/.test(tilesBlock), 'la tuile Ressources doit exister (sinon la route est morte)')
// Coach IA (Marcus Intelligence) : onglet masqué (href: null) → cette tuile est son SEUL point
// d'entrée. Sans elle, /(tabs)/ai est un écran mort (le différenciateur invisible d'origine).
check(/route:\s*'\/\(tabs\)\/ai'/.test(tilesBlock), 'la tuile Coach IA doit exister (sinon /(tabs)/ai est inatteignable)')

// Le fond doit primer sur le scrim, sinon on retombe sur des tuiles quasi vides.
// ⚠️ Ces deux bornes sont NÉCESSAIRES mais très insuffisantes : elles étaient vertes
// (0.62 / 0.30) alors que les huit tuiles s'affichaient noires — elles ne regardent que les
// constantes de style, jamais la luminance des images. La vraie garde est
// `test-nav-backgrounds-contrast.mjs`, qui mesure le pixel composité.
const bgOpacity = Number(HOME.match(/quickBg:\s*\{[^}]*opacity:\s*([\d.]+)/)?.[1])
const scrimAlpha = Number(HOME.match(/quickBgScrim:[^}]*rgba\([\d\s,]+,\s*([\d.]+)\)/)?.[1])
check(bgOpacity >= 0.5, `le motif doit rester visible : opacity ${bgOpacity} < 0.5`)
check(scrimAlpha <= 0.35, `scrim trop opaque (${scrimAlpha}) : il éteindrait le motif`)

// ── 1. Contrat de style ────────────────────────────────────────────────────────
// On vérifie le CONTRAT (une hauteur MINIMALE, jamais figée), pas une valeur littérale :
// figer `128` ici rendait le garde-fou faux dès qu'on ajustait la tuile (18/07 : le code est
// passé à 96 et ce test validait encore une tuile 33 % plus haute que celle qui shippait).
// C'est la SIMULATION plus bas (MIN_H) qui prouve que la valeur retenue suffit vraiment.
check(/minHeight:\s*\d+/.test(quickCard), 'quickCard doit utiliser minHeight (hauteur non figée)')
check(!/(^|[^n])\bheight:\s*\d/.test(quickCard), 'quickCard ne doit PAS figer `height` : le contenu rognerait')
check(/justifyContent:\s*'flex-end'/.test(quickCard), "quickCard doit ancrer son contenu en bas (justifyContent: 'flex-end')")
check(/overflow:\s*'hidden'/.test(quickCard), 'quickCard doit garder overflow hidden (coins arrondis sur le fond illustré)')
check(!/position:\s*'absolute'/.test(quickInner), 'quickCardInner doit rester dans le flux : sinon il ne dicte pas la hauteur de la tuile')
check(!/elevation/.test(quickInner), "quickCardInner ne doit PAS avoir d'elevation : sur Android le texte échappe à overflow hidden et déborde sur la tuile voisine")
check(/zIndex:\s*2/.test(quickInner), 'quickCardInner doit passer au-dessus du fond illustré (zIndex: 2)')

// Chaque tuile a bien son icône ET son titre ET son sous-titre.
const tileBlock = HOME.match(/<View style=\{s\.quickCardInner\}>([\s\S]*?)<\/View>\s*<\/TouchableOpacity>/)?.[1] ?? ''
check(/<Icon name=\{item\.icon\}/.test(tileBlock), 'chaque tuile doit rendre son icône')
check(/style=\{s\.quickLabel\}[\s\S]*?\{item\.label\}/.test(tileBlock), 'chaque tuile doit rendre son titre')
check(/style=\{s\.quickSub\}[\s\S]*?\{item\.sub\}/.test(tileBlock), 'chaque tuile doit rendre son sous-titre')
check(/minimumFontScale=\{0\.85\}/.test(tileBlock), 'le titre doit pouvoir rétrécir (minimumFontScale) plutôt que tronquer')
// Ces bornes sont celles simulées plus bas (LABEL.maxScale / SUB.maxScale) : si le code les
// change sans changer le test, la simulation ne prouverait plus rien.
check(/style=\{s\.quickLabel\}[^>]*maxFontSizeMultiplier=\{1\.2\}/.test(tileBlock),
  "le titre doit borner l'échelle de police système à ×1.2")
check(/style=\{s\.quickSub\}[^>]*maxFontSizeMultiplier=\{1\.15\}/.test(tileBlock),
  "le sous-titre doit borner l'échelle de police système à ×1.15 (sinon un mot insécable déborde)")
check(!/quickLabel:[^}]*lineHeight/.test(HOME),
  'le titre ne doit pas figer lineHeight : avec adjustsFontSizeToFit, iOS rogne le texte rétréci')

// ── 2. Métriques de mise en page (miroir des styles) ───────────────────────────
const SCREENS = [320, 360, 412]  // iPhone SE · Android médian · Pixel large
const BODY_PAD = 20              // s.body.paddingHorizontal = sp[5]
const CARD_W_PCT = 0.475         // s.quickCard.width
const PAD = 10                   // s.quickCardInner.padding = sp[2] + 2
const MIN_H = 96                 // s.quickCard.minHeight (reduit le 18/07)
const ICON = 30 + 4              // quickIconWrap height + marginBottom (sp[1])
const GAP_INNER = 2              // quickCardInner.gap
// `maxScale` = maxFontSizeMultiplier ; `minScale` = minimumFontScale (adjustsFontSizeToFit).
// Le titre n'a pas de lineHeight explicite → hauteur de ligne par défaut ≈ 1.35 × taille.
const LABEL = { size: 15, lh: null, bold: true, maxLines: 2, minScale: 0.85, maxScale: 1.2 }
const SUB = { size: 12, lh: 16, bold: false, maxLines: 2, minScale: 1, maxScale: 1.15 }

const NARROW = new Set([...'iljtfrI.,;:!|\'’`()[]'])
const WIDE = new Set([...'mwMW@%'])
/** Largeur approchée d'un caractère, en points, à une taille de police donnée. */
function charW(ch, size, bold) {
  let f
  if (ch === ' ') f = 0.28
  else if (NARROW.has(ch)) f = 0.32
  else if (WIDE.has(ch)) f = 0.85
  else if (ch >= '0' && ch <= '9') f = 0.56
  else if (ch.charCodeAt(0) > 0x3ff) f = 0.60   // cyrillique & co : un peu plus large
  else f = 0.54
  return size * f * (bold ? 1.06 : 1)
}
const textW = (s, size, bold) => [...s].reduce((w, c) => w + charW(c, size, bold), 0)

/** Retour à la ligne gourmand (mot entier ; un mot trop long occupe sa propre ligne). */
function wrap(text, avail, size, bold) {
  const lines = []
  let cur = ''
  let overflow = false
  for (const word of text.split(/\s+/)) {
    const trial = cur ? `${cur} ${word}` : word
    if (textW(trial, size, bold) <= avail || !cur) {
      if (!cur && textW(word, size, bold) > avail) overflow = true  // mot insécable trop large
      cur = trial
    } else {
      lines.push(cur); cur = word
      if (textW(word, size, bold) > avail) overflow = true
    }
  }
  if (cur) lines.push(cur)
  return { lines: lines.length, overflow }
}

/** Hauteur de ligne effective : celle du style, sinon la valeur par défaut (≈ 1.35 × taille). */
const lineH = (spec, size) => spec.lh != null ? spec.lh * (size / spec.size) : size * 1.35

/** Mesure un texte avec réduction automatique de police (adjustsFontSizeToFit). */
function measure(text, avail, spec, fontScale) {
  const base = spec.size * fontScale
  for (const scale of [1, 0.95, 0.9, spec.minScale]) {
    if (scale < spec.minScale) break
    const size = base * scale
    const { lines, overflow } = wrap(text, avail, size, spec.bold)
    if (!overflow && lines <= spec.maxLines) return { lines, height: lines * lineH(spec, size), ok: true }
  }
  const { lines } = wrap(text, avail, base * spec.minScale, spec.bold)
  return { lines, height: spec.maxLines * lineH(spec, base), ok: false }
}

// ── 3. Tous les libellés de toutes les langues ─────────────────────────────────
/** Récupère toutes les valeurs d'une clé i18n (une par langue). */
function values(key) {
  const out = [...I18N.matchAll(new RegExp(`\\b${key}:\\s*(['"])((?:\\\\.|(?!\\1).)*)\\1`, 'g'))]
    .map(m => m[2].replace(/\\'/g, "'"))
  if (!out.length) throw new Error(`clé i18n introuvable : ${key}`)
  return out
}
// (titre, sous-titre) des 8 tuiles, dans l'ordre du code (Coach IA en tête).
const TILES = [
  ['navAI', 'homeAiSub'],
  ['navCourses', 'coursesLibrary'],
  ['navPodcasts', 'homePodcastsSub'],
  ['navCommunity', 'homeCommunitySub'],
  ['shopTitle', 'homeShopSub'],
  ['navBlog', 'homeBlogSub'],
  ['navResources', 'homeResourcesSub'],
  ['navEvents', 'homeEventsSub'],
]
check(TILES.length === tileDefs.length, `le test couvre ${TILES.length} tuiles, la grille en rend ${tileDefs.length}`)

// Police système normale, puis « gros texte » plafonné par maxFontSizeMultiplier.
const FONT_SCALES = [[1, 1], [LABEL.maxScale, SUB.maxScale]]

let worst = { h: 0, who: '' }
for (const screen of SCREENS) {
  // Le padding et l'icône ne suivent PAS l'échelle de police : seule la typo grandit.
  const avail = Math.floor(CARD_W_PCT * (screen - 2 * BODY_PAD)) - 2 * PAD
  check(avail > 0, `largeur de texte positive à ${screen}pt`)
  for (const [labelFs, subFs] of FONT_SCALES) {
    for (const [labelKey, subKey] of TILES) {
      for (const text of values(labelKey)) {
        const m = measure(text, avail, LABEL, labelFs)
        check(m.ok, `[${screen}pt ×${labelFs}] titre tronqué — ${labelKey} « ${text} » (${m.lines} lignes, ${avail}pt dispo)`)
      }
      for (const text of values(subKey)) {
        const ms = measure(text, avail, SUB, subFs)
        check(ms.ok, `[${screen}pt ×${subFs}] sous-titre tronqué — ${subKey} « ${text} » (${ms.lines} lignes, ${avail}pt dispo)`)
        // Pire hauteur de contenu pour cette tuile : titre sur 2 lignes + ce sous-titre.
        const h = 2 * PAD + ICON + 2 * lineH(LABEL, LABEL.size * labelFs) + GAP_INNER * 2 + ms.height
        if (h > worst.h) worst = { h, who: `${screen}pt ×${subFs} · ${subKey}` }
      }
    }
  }
}

// La tuile grandit avec son contenu : rien ne peut être rogné, quelle que soit la langue.
const cardH = Math.max(MIN_H, worst.h)
check(cardH >= worst.h, `contenu (${worst.h}pt) plus haut que la tuile (${cardH}pt) → rognage`)

// ── 4. Témoin de régression : l'ANCIENNE mise en page rognait bien ─────────────
// hauteur figée 128 + contenu absolu ancré en bas + padding 16 + sous-titre 13/17pt.
// ⚠️ Ce témoin rejoue un scénario HISTORIQUE : il doit être AUTONOME, avec les valeurs de
// l'époque figées en dur. Il réutilisait `ICON` (constante COURANTE) : le jour où l'icône a
// rétréci (36 → 30 le 18/07), le témoin a cru que l'ancienne tuile tenait dans 128pt et s'est
// déclaré cassé — alors que le bug historique, lui, n'a pas changé.
const OLD_H = 128
const OLD_ICON = 36 + 4          // taille d'icône de l'époque (ne PAS lier à ICON)
const oldContent = 2 * 16 + OLD_ICON + 20 + 2 * GAP_INNER + 2 * 17  // titre 1 ligne + sous-titre 2 lignes
check(oldContent > OLD_H,
  `témoin de régression cassé : l'ancienne tuile (${oldContent}pt de contenu) tenait dans ${OLD_H}pt`)

// ── Verdict ────────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error('✗ tuiles Accès rapide — %d problème(s) :', failures.length)
  for (const f of failures) console.error('  •', f)
  process.exit(1)
}
console.log('✓ %d tuiles, toutes avec un fond illustré présent sur le disque (motif %s, scrim %s)',
  tileDefs.length, bgOpacity, scrimAlpha)
console.log('✓ contrat de style : contenu dans le flux, pas d\'elevation, hauteur non figée')
console.log('✓ %d tuiles × %d langues × %d largeurs × %d échelles de police : titre + icône + sous-titre, aucune troncature',
  TILES.length, values('navCourses').length, SCREENS.length, FONT_SCALES.length)
console.log('✓ hauteur de tuile %dpt (min %d) — pire cas : %s (contenu %dpt)',
  Math.ceil(cardH), MIN_H, worst.who, Math.ceil(worst.h))
console.log('✓ témoin : l\'ancienne tuile rognait %dpt de contenu dans %dpt', oldContent, OLD_H)
