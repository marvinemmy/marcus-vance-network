// Proof — [marcus] Cinématiques de récompense façon Duolingo (or/noir).
// Hors-ligne (pas de tsc/node_modules) : on lit RewardOverlay.tsx + lesson/[id].tsx en
// TEXTE et on VÉRIFIE le contrat de la cinématique :
//   1) les CINQ moments Duolingo sont déclarés (lesson/step/streak/badge/chest) et mappés,
//   2) chaque moment porte une icône, une cinématique et un accent OR (palette.brand*),
//      aucun accent hors palette dorée (pas de couleur codée en dur type #FF…),
//   3) la rafale de particules dorées + le pilote natif (useNativeDriver) sont présents,
//   4) la rétro-compat est préservée (props variant/type/score),
//   5) le PILOTE « leçon terminée » est câblé : lesson/[id].tsx passe kind='lesson'
//      (et kind='badge' à la fin de cours) au RewardOverlay.
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const overlay = readFileSync(join(ROOT, 'components/RewardOverlay.tsx'), 'utf8')
const lesson = readFileSync(join(ROOT, 'app/lesson/[id].tsx'), 'utf8')

const fails = []
const KINDS = ['lesson', 'step', 'streak', 'badge', 'chest']

// 1) Type RewardKind : les cinq moments déclarés.
const kindType = overlay.match(/export type RewardKind =([^\n]+)/)
if (!kindType) fails.push('RewardKind non exporté')
else for (const k of KINDS) {
  if (!new RegExp(`'${k}'`).test(kindType[1])) fails.push(`RewardKind ne déclare pas '${k}'`)
}

// 2) Chaque moment est mappé dans la config KIND avec icon/cine/accent/particle.
const kindMap = overlay.slice(overlay.indexOf('const KIND: Record<RewardKind, KindCfg>'), overlay.indexOf('const BURST_N'))
if (!kindMap) fails.push('map KIND introuvable')
for (const k of KINDS) {
  const row = kindMap.match(new RegExp(`\\b${k}:\\s*\\{([^}]*)\\}`))
  if (!row) { fails.push(`KIND.${k} manquant`); continue }
  const body = row[1]
  for (const field of ['icon:', 'cine:', 'accent:', 'particle:']) {
    if (!body.includes(field)) fails.push(`KIND.${k} sans champ ${field}`)
  }
  // accent = une variante d'OR (palette.brand*), jamais une couleur crue hors palette.
  if (!/accent:\s*palette\.brand/.test(body)) fails.push(`KIND.${k}: accent non doré (doit être palette.brand*)`)
}

// 2b) Aucun accent codé en dur hors palette dans la map (garde or/noir).
if (/accent:\s*['"]#/.test(kindMap)) fails.push('KIND: un accent est une couleur codée en dur (#…) hors palette')

// 3) Rafale de particules + pilote natif.
if (!/const BURST_N\s*=/.test(overlay)) fails.push('BURST_N (nombre de particules) manquant')
if (!/burst\.map\(/.test(overlay)) fails.push('rafale de particules (burst.map) manquante')
if (!/Animated\.stagger/.test(overlay)) fails.push('étalement de la rafale (Animated.stagger) manquant')
if (!/useNativeDriver:\s*true/.test(overlay)) fails.push('animations sans pilote natif (useNativeDriver)')
// tremblement d'ouverture coffre/badge
if (!/wobble/.test(overlay)) fails.push("tremblement d'ouverture (wobble) manquant")

// 4) Rétro-compatibilité : props historiques conservées.
for (const prop of ['variant', 'type', 'score']) {
  if (!new RegExp(`\\b${prop}[?:]`).test(overlay)) fails.push(`prop rétro-compat manquante: ${prop}`)
}

// 5) Pilote « leçon terminée » câblé dans lesson/[id].tsx.
if (!/<RewardOverlay/.test(lesson)) fails.push('lesson/[id].tsx ne monte plus RewardOverlay')
if (!/kind=\{isCourseComplete \? 'badge' : 'lesson'\}/.test(lesson))
  fails.push("lesson/[id].tsx ne pilote pas kind='lesson' (fin de cours: 'badge')")

if (fails.length) {
  console.error('ÉCHEC PROOF cinématiques récompense :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log(`OK — ${KINDS.length} moments Duolingo or/noir mappés (${KINDS.join('/')}), rafale dorée + pilote natif, rétro-compat OK, pilote « leçon terminée » câblé.`)
