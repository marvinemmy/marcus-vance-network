// Rend les vignettes RÉELLES de components/BrandThumb.tsx en SVG, pour contrôle visuel.
//
// Pas une réimplémentation : le TSX est transpilé par Babel et exécuté avec des stubs de
// react-native / react-native-svg. Si la géométrie du sigil casse, cette planche le montre.
//
// Usage : node scripts/_render_sigils.mjs > /tmp/sigils.html
import { transformFileSync } from '@babel/core'
import { readFileSync } from 'node:fs'

const BABEL = {
  presets: [['@babel/preset-typescript', { isTSX: true, allExtensions: true }]],
  plugins: [
    ['@babel/plugin-transform-react-jsx', { pragma: '__h', pragmaFrag: '__F' }],
    '@babel/plugin-transform-modules-commonjs',
  ],
  babelrc: false,
  configFile: false,
}

// ── Émetteur SVG minimal : `h` remplace React.createElement ───────────────────
const F = Symbol('Fragment')
const KEBAB = new Set([
  'strokeWidth', 'strokeOpacity', 'strokeLinecap', 'strokeLinejoin',
  'stopColor', 'stopOpacity', 'fillOpacity',
])
const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
const DROP = new Set(['key', 'children', 'style', 'accessibilityIgnoresInvertColors', 'resizeMode'])

const flat = xs => xs.flat(Infinity).filter(x => x != null && x !== false).join('')

function h(type, props, ...kids) {
  props = props ?? {}
  if (type === F) return flat(kids)
  if (typeof type === 'function') return type({ ...props, children: kids })
  if (typeof type !== 'string') return ''
  if (type === '__pass__') return flat(kids)  // <View> : conteneur de mise en page, pas de SVG
  if (type === '__drop__') return ''          // <Image>/<Text> : hors du SVG rendu ici

  const attrs = Object.entries(props)
    .filter(([k, v]) => !DROP.has(k) && v != null && typeof v !== 'function')
    .map(([k, v]) => `${KEBAB.has(k) ? kebab(k) : k}="${String(v)}"`)
    .join(' ')
  return `<${type}${attrs ? ' ' + attrs : ''}>${flat(kids)}</${type}>`
}

// ── Chargement d'un module TSX avec require() interceptée ─────────────────────
const SVG_TAGS = {
  default: 'svg', Svg: 'svg', Circle: 'circle', Defs: 'defs', G: 'g', Line: 'line',
  LinearGradient: 'linearGradient', Path: 'path', Polygon: 'polygon', Stop: 'stop',
  Rect: 'rect', Text: 'text',
}
const design = readFileSync('lib/design.ts', 'utf8')
const pick = name => design.match(new RegExp(`${name}:\\s*'(#[0-9A-Fa-f]{6})'`))[1]
const palette = { brand: pick('brand'), brandLight: pick('brandLight'), surface1: pick('surface1') }

const STUBS = {
  react: {
    __esModule: true,
    default: { Fragment: F, createElement: h },
    memo: f => f, useState: () => [false, () => {}], Fragment: F,
  },
  'react-native': {
    __esModule: true,
    View: '__pass__', Image: '__drop__', Text: '__drop__',
    StyleSheet: { create: o => o, absoluteFill: {}, absoluteFillObject: {} },
  },
  'react-native-svg': { __esModule: true, ...SVG_TAGS },
  '../lib/categoryArt': { __esModule: true, categoryArt: () => null },
  '../lib/design': { __esModule: true, palette },
}

function loadTsx(file, extraStubs = {}) {
  const { code } = transformFileSync(file, BABEL)
  const stubs = { ...STUBS, ...extraStubs }
  const mod = { exports: {} }
  const req = name => {
    if (name in stubs) return stubs[name]
    throw new Error(`module non stubé : ${name}`)
  }
  new Function('require', 'module', 'exports', '__h', '__F', code)(req, mod, mod.exports, h, F)
  return mod.exports
}

const thumbnail = loadTsx('lib/thumbnail.ts')
const brandThumb = loadTsx('components/BrandThumb.tsx', { '../lib/thumbnail': { __esModule: true, ...thumbnail } })
const BrandThumb = brandThumb.default

// ── Planche contact ───────────────────────────────────────────────────────────
// Vrais slugs de cours + vrais titres de séries podcast : ce qu'un utilisateur verra.
const COURSES = [
  'email-marketing-mastery', 'the-ab-test-starter', 'cold-outreach-that-converts',
  'pricing-for-profit', 'build-your-first-funnel', 'seo-foundations',
  'mindset-of-execution', 'brand-identity-101', 'hiring-your-first-employee',
  'cashflow-basics', 'content-engine', 'closing-high-ticket-deals',
]
let podcasts = []
try {
  const raw = JSON.parse(readFileSync('podcasts.json', 'utf8').replace(/^﻿/, ''))
  const items = Array.isArray(raw) ? raw : raw.podcasts ?? raw.episodes ?? []
  podcasts = [...new Set(items.map(e => e.series_title).filter(Boolean))].slice(0, 12)
} catch {}

// L'artwork realbizcourses.com doit être écarté : on le passe exprès à chaque vignette.
const POISON = 'https://realbizcourses.com/wp-content/uploads/2023/01/cover.jpg'

const cell = (seedKey, label, category) => {
  const svg = BrandThumb({ seedKey, category, label, artworkUrl: POISON })
  return `<figure><div class="thumb">${svg}</div><figcaption>${label}</figcaption></figure>`
}

const out = `<!doctype html><meta charset="utf-8">
<style>
  body { background:#050609; color:#E8B84B; font:12px system-ui; margin:0; padding:20px; }
  h2 { font-size:13px; letter-spacing:2px; text-transform:uppercase; opacity:.7; margin:18px 0 10px; }
  .grid { display:grid; grid-template-columns:repeat(6,1fr); gap:12px; }
  figure { margin:0; }
  .thumb { aspect-ratio:16/9; background:${palette.surface1}; border:1px solid #C4963A33;
           border-radius:8px; overflow:hidden; display:grid; place-items:center; }
  .thumb svg { width:72%; height:72%; }
  figcaption { margin-top:5px; font-size:9px; color:#8a8f98; overflow:hidden;
               text-overflow:ellipsis; white-space:nowrap; }
</style>
<h2>Cours — une vignette unique par slug</h2>
<div class="grid">${COURSES.map(s => cell(s, s, s.split('-')[0])).join('')}</div>
<h2>Séries podcast — or/noir, artwork realbizcourses écarté</h2>
<div class="grid">${podcasts.map(t => cell(t, t, null)).join('')}</div>`

process.stdout.write(out)
