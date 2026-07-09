/**
 * font-metrics.mjs — largeur réelle d'un texte dans une police TrueType.
 *
 * Les tests de mise en page du dépôt approchent jusqu'ici la largeur des caractères par un
 * ratio (« ≈ 0.6 em »). Pour la barre d'onglets ça ne suffit pas : le libellé qui déborde
 * (« Communauté » en gras) ne dépasse que de quelques points — un ratio approché ne sait pas
 * dire de quel côté de la limite on tombe. On lit donc les vraies avances de glyphe dans le
 * TTF (tables `head`, `hhea`, `hmtx`, `cmap`).
 *
 * Limite honnête : Inter ne contient ni CJK, ni devanagari, ni arabe. Pour ces écritures
 * Android substitue Noto, dont on n'a pas le fichier ici → `measure()` renvoie `null` plutôt
 * que de mentir. C'est précisément pourquoi le composant MESURE à l'exécution au lieu de
 * calculer : hors-appareil, on ne peut pas connaître la police effective de chaque langue.
 */
import { readFileSync } from 'node:fs'

function parseTables(buf) {
  const numTables = buf.readUInt16BE(4)
  const tables = {}
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16
    tables[buf.toString('ascii', o, o + 4)] = {
      offset: buf.readUInt32BE(o + 8),
      length: buf.readUInt32BE(o + 12),
    }
  }
  return tables
}

/** cmap format 4 (BMP) → Map(codePoint → glyphId). */
function parseCmap4(buf, off) {
  const segCount = buf.readUInt16BE(off + 6) / 2
  const endO = off + 14
  const startO = endO + segCount * 2 + 2
  const deltaO = startO + segCount * 2
  const rangeO = deltaO + segCount * 2
  const map = new Map()
  for (let s = 0; s < segCount; s++) {
    const end = buf.readUInt16BE(endO + s * 2)
    const start = buf.readUInt16BE(startO + s * 2)
    const delta = buf.readInt16BE(deltaO + s * 2)
    const rangeOff = buf.readUInt16BE(rangeO + s * 2)
    if (start === 0xffff) continue
    for (let c = start; c <= end; c++) {
      let gid
      if (rangeOff === 0) {
        gid = (c + delta) & 0xffff
      } else {
        const gi = rangeO + s * 2 + rangeOff + (c - start) * 2
        if (gi + 1 >= buf.length) continue
        gid = buf.readUInt16BE(gi)
        if (gid !== 0) gid = (gid + delta) & 0xffff
      }
      if (gid !== 0) map.set(c, gid)
    }
  }
  return map
}

/** cmap format 12 (hors BMP) → Map(codePoint → glyphId). */
function parseCmap12(buf, off) {
  const nGroups = buf.readUInt32BE(off + 12)
  const map = new Map()
  for (let g = 0; g < nGroups; g++) {
    const o = off + 16 + g * 12
    const start = buf.readUInt32BE(o)
    const end = buf.readUInt32BE(o + 4)
    const startGid = buf.readUInt32BE(o + 8)
    for (let c = start; c <= end; c++) map.set(c, startGid + (c - start))
  }
  return map
}

function parseCmap(buf, off) {
  const n = buf.readUInt16BE(off + 2)
  let best = null
  for (let i = 0; i < n; i++) {
    const o = off + 4 + i * 8
    const platform = buf.readUInt16BE(o)
    const encoding = buf.readUInt16BE(o + 2)
    const sub = off + buf.readUInt32BE(o + 4)
    const format = buf.readUInt16BE(sub)
    // (3,10) format 12 couvre tout l'Unicode ; (3,1) format 4 couvre le BMP. On préfère le 1er.
    if (platform === 3 && encoding === 10 && format === 12) return parseCmap12(buf, sub)
    if (platform === 3 && encoding === 1 && format === 4) best = sub
  }
  if (best == null) throw new Error('cmap: aucune sous-table exploitable')
  return parseCmap4(buf, best)
}

/** Charge une police et renvoie `{ measure, covers }`. */
export function loadFont(path) {
  const buf = readFileSync(path)
  const t = parseTables(buf)
  for (const need of ['head', 'hhea', 'hmtx', 'maxp', 'cmap']) {
    if (!t[need]) throw new Error(`table ${need} absente de ${path}`)
  }
  const unitsPerEm = buf.readUInt16BE(t.head.offset + 18)
  const numHMetrics = buf.readUInt16BE(t.hhea.offset + 34)
  const cmap = parseCmap(buf, t.cmap.offset)

  const advance = gid => {
    // Au-delà de numHMetrics, tous les glyphes partagent la dernière avance (spec hmtx).
    const i = Math.min(gid, numHMetrics - 1)
    return buf.readUInt16BE(t.hmtx.offset + i * 4)
  }

  /** Tous les caractères de `text` ont-ils un glyphe dans cette police ? */
  const covers = text => [...text].every(ch => ch === ' ' || cmap.has(ch.codePointAt(0)))

  /**
   * Largeur de `text` en points, à `fontSize`, avec `letterSpacing` (Android applique
   * l'espacement après CHAQUE caractère, y compris le dernier). `null` si un glyphe manque :
   * la police effective serait une substitution système, qu'on ne peut pas mesurer ici.
   */
  const measure = (text, fontSize, letterSpacing = 0) => {
    if (!covers(text)) return null
    let units = 0
    for (const ch of text) units += advance(cmap.get(ch.codePointAt(0)) ?? 0)
    return (units / unitsPerEm) * fontSize + letterSpacing * [...text].length
  }

  return { measure, covers, unitsPerEm }
}
