// Rend les vignettes de marque en SVG autonomes, pour CAPTURE réelle.
//
// `scripts/test-thumbnail.mjs` vérifie la STRUCTURE de la scène (motif, focale, opacités…).
// Il ne prouve pas qu'à l'écran deux vignettes se DISTINGUENT : deux scènes dont les
// signatures diffèrent d'une opacité de 0,01 sont, au pixel, la même image. Ce script produit
// les vraies images ; `scripts/check-thumb-pixels.py` les compare ensuite pixel à pixel.
//
// Le SVG émis ici doit être le MIROIR EXACT de `SceneSvg` dans components/BrandThumb.tsx :
// mêmes couches, même ordre, mêmes dégradés. Sinon on capture autre chose que ce que l'app rend.
//
// Usage :
//   node scripts/render-thumbnails.mjs --items items.json --out DIR [--w 340] [--h 110]
//   items.json = [{ seedKey, label, category?, subcategory? }, …]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Même chargeur que test-thumbnail.mjs : le laptop de dev n'a pas toujours node_modules,
// et `tsc -p .` y fait un OOM à 3,7 Go.
async function loadThumbnail() {
  if (!existsSync('node_modules/typescript/bin/tsc')) {
    return import(pathToFileURL(join(process.cwd(), 'lib', 'thumbnail.ts')).href)
  }
  const out = mkdtempSync(join(tmpdir(), 'mvn-thumb-'))
  process.on('exit', () => rmSync(out, { recursive: true, force: true }))
  execFileSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc',
     'lib/thumbnail.ts', '--ignoreConfig', '--target', 'es2020', '--module', 'es2020',
     '--skipLibCheck', '--outDir', out],
    { stdio: 'inherit' },
  )
  return import(pathToFileURL(join(out, 'thumbnail.js')).href)
}

const M = await loadThumbnail()
const { GOLD, GOLD_SUBTLE, INK, hash32, thumbScene } = M

const argv = process.argv.slice(2)
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i === -1 ? def : argv[i + 1]
}

const W = Number(arg('w', 340))
const H = Number(arg('h', 110))
const OUT = arg('out', 'thumb-out')
const ITEMS_PATH = arg('items', null)

const items = ITEMS_PATH
  ? JSON.parse(readFileSync(ITEMS_PATH, 'utf8'))
  : [
      { seedKey: 'demo-a', label: 'Demo A' },
      { seedKey: 'demo-b', label: 'Demo B' },
      { seedKey: 'demo-c', label: 'Demo C' },
    ]

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Miroir exact de `renderPrim` (BrandThumb.tsx). */
function prim(p, stroke) {
  const common = `stroke="${stroke}" stroke-width="${p.w}" stroke-opacity="${p.o}" fill="none" stroke-linecap="round"`
  switch (p.k) {
    case 'line':   return `<line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" ${common}/>`
    case 'circle': return p.fill
      ? `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" fill="${stroke}" fill-opacity="${p.o}"/>`
      : `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" ${common}/>`
    case 'poly':   return `<polygon points="${p.pts}" ${common}/>`
    case 'path':   return `<path d="${p.d}" ${common}/>`
  }
  return ''
}

/** Miroir exact de `SceneSvg` (BrandThumb.tsx). */
function sceneSvg(scene, uid, standalone) {
  const { w, h, wash, glow, vignette, ink, prims, monogram } = scene
  const [washId, glowId, inkId, vigId] = [`w${uid}`, `g${uid}`, `i${uid}`, `v${uid}`]
  const r = Math.hypot(w, h) / 2
  const xmlns = standalone ? ` xmlns="http://www.w3.org/2000/svg"` : ''

  return `<svg${xmlns} width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
  <defs>
    <linearGradient id="${washId}" gradientUnits="userSpaceOnUse" x1="${wash.x1}" y1="${wash.y1}" x2="${wash.x2}" y2="${wash.y2}">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="${wash.opacity}"/>
      <stop offset="1" stop-color="${INK}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="${glowId}" gradientUnits="userSpaceOnUse" cx="${glow.cx}" cy="${glow.cy}" r="${glow.r}">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="${glow.opacity}"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${inkId}" gradientUnits="userSpaceOnUse" x1="${ink.x1}" y1="${ink.y1}" x2="${ink.x2}" y2="${ink.y2}">
      <stop offset="0" stop-color="${ink.from}"/>
      <stop offset="1" stop-color="${ink.to}"/>
    </linearGradient>
    <radialGradient id="${vigId}" gradientUnits="userSpaceOnUse" cx="${w / 2}" cy="${h / 2}" r="${r}">
      <stop offset="0.45" stop-color="${INK}" stop-opacity="0"/>
      <stop offset="1" stop-color="${INK}" stop-opacity="${vignette}"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="${w}" height="${h}" fill="${INK}"/>
  <rect x="0" y="0" width="${w}" height="${h}" fill="url(#${washId})"/>
  <rect x="0" y="0" width="${w}" height="${h}" fill="url(#${glowId})"/>
${monogram ? `  <text x="${monogram.x}" y="${monogram.y}" fill="${GOLD_SUBTLE}" fill-opacity="${monogram.opacity}" font-size="${monogram.size}" font-weight="700" text-anchor="middle" font-family="Helvetica, Arial, sans-serif">${esc(monogram.text)}</text>` : ''}
  <g>${prims.map(p => prim(p, `url(#${inkId})`)).join('\n    ')}</g>
  <rect x="0" y="0" width="${w}" height="${h}" fill="url(#${vigId})"/>
</svg>`
}

mkdirSync(OUT, { recursive: true })

const rendered = []
for (const [i, it] of items.entries()) {
  const scene = thumbScene(it.seedKey, W, H, {
    label: it.label, category: it.category, subcategory: it.subcategory,
  })
  const uid = hash32(`${it.seedKey}:${W}x${H}`).toString(36)
  const name = `thumb-${String(i).padStart(3, '0')}.svg`
  writeFileSync(join(OUT, name), sceneSvg(scene, uid, true), 'utf8')
  rendered.push({ ...it, file: name, motif: scene.motif })
}

// Planche-contact : la preuve regardable par un humain, à côté de la preuve pixel.
const sheet = `<!doctype html><meta charset="utf-8">
<style>
  body { margin: 0; background: #050609; font: 13px Helvetica, Arial, sans-serif; color: #F2CE90; }
  .row { display: flex; align-items: center; gap: 16px; padding: 10px 16px; }
  .cap { width: 260px; opacity: .85 }
  .frame { width: ${W}px; height: ${H}px; border-radius: 10px; overflow: hidden; flex: none }
</style>
${rendered.map(r => `<div class="row"><div class="cap">${esc(r.label)}<br><span style="opacity:.5">motif: ${r.motif}</span></div>
<div class="frame">${sceneSvg(thumbScene(r.seedKey, W, H, { label: r.label, category: r.category, subcategory: r.subcategory }), hash32(`${r.seedKey}:${W}x${H}`).toString(36), false)}</div></div>`).join('\n')}
`
writeFileSync(join(OUT, 'sheet.html'), sheet, 'utf8')
writeFileSync(join(OUT, 'items.json'), JSON.stringify(rendered, null, 2), 'utf8')

console.log(`${rendered.length} vignettes ${W}×${H} → ${OUT}`)
for (const r of rendered) console.log(`  ${r.file}  ${r.motif.padEnd(9)} ${r.label}`)
