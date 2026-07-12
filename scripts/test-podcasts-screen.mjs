/**
 * Écran Podcasts (liste + lecteur) — garde-fous.
 *
 * Chaque test ci-dessous correspond à un défaut RÉEL trouvé le 2026-07-10, la plupart
 * invisibles en revue de code parce qu'ils ne se manifestent qu'avec les VRAIES données
 * (`podcasts.json`, 193 épisodes / 107 séries) ou avec un geste réel sur l'écran.
 *
 *   node scripts/test-podcasts-screen.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  ALL_CAT, buildCategories, catKey, filterSeries, fmtDuration, groupBySeries, resolveActiveCat,
} from '../lib/podcast-catalog.ts'
import { seekFraction, seekTargetSec } from '../lib/podcast-seek.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8').replace(/^﻿/, '')

let failures = 0
const ok = name => console.log(`  ✓ ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

const LIST = 'app/(tabs)/podcasts.tsx'
const PLAYER = 'app/podcast/[id].tsx'
const listSrc = read(LIST)
const playerSrc = read(PLAYER)
const catalog = JSON.parse(read('podcasts.json'))
const series = groupBySeries(catalog)

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[1] Toute catégorie publiée reçoit une puce')
// L'écran déclarait 6 catégories en dur (business, marketing, technology, mindset,
// productivity, wellness). Le catalogue en publie 17 : « AI & Tech » (14 épisodes),
// « Content » (10), « Branding », « Automation », « Cybersecurity », « Leadership »,
// « Copywriting » n'avaient AUCUNE puce — invisibles autrement qu'en « Tout ».
const chips = buildCategories(series)
const chipKeys = new Set(chips.map(c => c.key))
const realKeys = new Set(series.map(s => catKey(s.category)).filter(Boolean))
const orphans = [...realKeys].filter(k => !chipKeys.has(k))
check(
  `${realKeys.size} catégories réelles → ${chips.length} puces, aucune orpheline`,
  orphans.length === 0 && chipKeys.size === realKeys.size,
  `orphelines : ${JSON.stringify(orphans)}`,
)
check('le catalogue publie bien plus que les 6 catégories codées en dur', realKeys.size > 6,
  `realKeys=${realKeys.size}`)

console.log('\n[2] Les variantes de casse ne comptent pas deux fois')
// En base : `business` ×46 ET `Business` ×23. Sans canonisation, deux puces pour une
// catégorie, chacune montrant la moitié des séries.
const dupes = [...realKeys].filter(k =>
  series.filter(s => catKey(s.category) === k)
    .map(s => (s.category ?? '').trim())
    .filter((v, i, a) => a.indexOf(v) === i).length > 1)
check('au moins une catégorie a plusieurs orthographes en base (le cas à couvrir)', dupes.length > 0,
  'aucun doublon de casse : ce test ne prouve plus rien')
for (const k of dupes) {
  check(`« ${k} » → une seule puce`, chips.filter(c => c.key === k).length === 1)
}
check('la puce porte le total fusionné',
  chips.find(c => c.key === 'business')?.count === series.filter(s => catKey(s.category) === 'business').length)

console.log('\n[3] Un filtre restauré mais disparu ne bloque pas l’écran')
// Bug : `activeCat` restauré depuis le stockage sur une catégorie devenue vide. Sa puce
// n'était pas rendue (count 0), donc aucune puce active, liste vide, aucune issue.
check('catégorie inconnue → « Tout »', resolveActiveCat('cybersecurity-disparue', chips) === ALL_CAT)
check('catégorie connue → conservée', resolveActiveCat('business', chips) === 'business')
check('rien de sauvegardé → « Tout »', resolveActiveCat(null, chips) === ALL_CAT)
check('ALL_CAT ne peut pas venir des données',
  !realKeys.has(ALL_CAT) && catKey('All') !== ALL_CAT && catKey(ALL_CAT) === ALL_CAT.toLowerCase())

console.log('\n[4] Le filtrage est insensible à la casse')
const biz = filterSeries(series, 'business')
check('« business » ramène AUSSI les séries taguées « Business »',
  biz.some(s => s.category === 'Business') && biz.some(s => s.category === 'business'),
  `variantes ramenées : ${[...new Set(biz.map(s => s.category))].join(', ')}`)
check('« Tout » ne filtre rien', filterSeries(series, ALL_CAT).length === series.length)

console.log('\n[5] Coût de déblocage : `credit_cost` absent ⇒ repli sur `min_contribution`')
// L'ancien calcul lisait `?.credit_cost` puis retombait sur `sorted[0]?.credit_cost ?? 0`
// → 0 quand la source (CDN) ne sert que `min_contribution` : la pastille « verrouillé »
// disparaissait d'une série pourtant payante.
const cdnLike = [
  { id: 'a', series_title: 'S', episode_number: 1, episode_title: '', audio_url: '', duration_sec: 60, category: 'business', min_contribution: 0 },
  { id: 'b', series_title: 'S', episode_number: 2, episode_title: '', audio_url: '', duration_sec: 60, category: 'business', min_contribution: 10 },
]
const s5 = groupBySeries(cdnLike)[0]
check('unlockCost = 10 (et non 0)', s5.unlockCost === 10, `unlockCost=${s5.unlockCost}`)
check('lockedCount = 1', s5.lockedCount === 1)
check('un épisode déjà débloqué (is_accessible) compte comme gratuit',
  groupBySeries([{ ...cdnLike[1], is_accessible: true }])[0].lockedCount === 0)

console.log('\n[6] Le glissé ne déplace JAMAIS une autre piste')
// Le lecteur est global : sur la fiche de l'épisode B, glisser la barre appelait
// `player.seekTo()` alors que l'épisode A jouait encore → l'audio de A sautait.
check('piste non chargée → aucun seek',
  seekTargetSec({ x: 50, barWidth: 300, durationSec: 600, maxSec: 600, isCurrentTrack: false }) === null)
check('durée inconnue → aucun seek',
  seekTargetSec({ x: 50, barWidth: 300, durationSec: 0, maxSec: 0, isCurrentTrack: true }) === null)
check('barre non mesurée → aucun seek',
  seekTargetSec({ x: 50, barWidth: 0, durationSec: 600, maxSec: 600, isCurrentTrack: true }) === null)

console.log('\n[7] La barre est calée sur ses propres bords (fini le décalage de 28 px)')
// `gs.x0` est absolu à l'écran ; la barre commence à x=28 (paddingHorizontal). Toucher
// son bord gauche renvoyait 28/(W-56) ≈ 8 % de la durée au lieu de 0.
const BAR = 300, DUR = 600
const at = x => seekTargetSec({ x, barWidth: BAR, durationSec: DUR, maxSec: DUR, isCurrentTrack: true })
check('bord gauche → 0 s', at(0) === 0, `→ ${at(0)}s`)
check('milieu → moitié', at(BAR / 2) === DUR / 2, `→ ${at(BAR / 2)}s`)
check('bord droit → durée', at(BAR) === DUR, `→ ${at(BAR)}s`)
check('au-delà des bords → borné', at(-40) === 0 && at(BAR + 40) === DUR)
check('seekFraction est bornée 0..1', seekFraction(-1, 300) === 0 && seekFraction(999, 300) === 1)

console.log('\n[8] En aperçu, le glissé ne dépasse pas la limite gratuite')
check('cible bornée à 120 s',
  seekTargetSec({ x: BAR, barWidth: BAR, durationSec: DUR, maxSec: 120, isCurrentTrack: true }) === 120)

console.log('\n[9] Une série favorite n’apparaît qu’UNE fois')
// La section « favoris » est rendue en en-tête ; sans exclusion, la même carte se
// répétait dans la liste principale (l'écran Cours, lui, excluait déjà).
check('la liste principale exclut les favoris',
  /favoriteSeries\.length > 0\s*\?\s*filtered\.filter\(s => !favorites\.has\(s\.title\)\)/.test(listSrc),
  'aucune exclusion trouvée dans `displayed`')
check('l’état vide se tait quand des favoris sont affichés',
  /favoriteSeries\.length > 0 \? null :/.test(listSrc))

console.log('\n[10] Tirer pour rafraîchir resynchronise TOUT')
const onRefresh = listSrc.match(/const onRefresh = useCallback\(async \(\) => \{[\s\S]*?\}, \[[^\]]*\]\)/)?.[0] ?? ''
check('onRefresh recharge les favoris', /loadFavorites\(\)/.test(onRefresh), 'favoris absents du refresh')
check('onRefresh recharge le catalogue et les crédits',
  /loadData\(true\)/.test(onRefresh) && /loadCredits\(\)/.test(onRefresh))

console.log('\n[11] Le lecteur passe par `seekTargetSec` (plus de math inline)')
check('plus de division par la largeur de barre dans le PanResponder',
  !/gs\.(x0|moveX)\s*\/\s*progressBarWidth/.test(playerSrc))
check('`seekTargetSec` est importé et appelé',
  /from '\.\.\/\.\.\/lib\/podcast-seek'/.test(playerSrc) && /seekTargetSec\(\{/.test(playerSrc))
check('le seek part de `locationX` (relatif à la barre)',
  /nativeEvent\.locationX/.test(playerSrc))
check('`isCurrentTrack` est passé au garde', /isCurrentTrack,/.test(playerSrc))

console.log('\n[12] Aucun glyphe décoratif dans le rendu (tofu)')
// Un glyphe hors police ne « casse » pas : il rend un carré vide. Personne ne le voit
// en revue. Ils vivaient dans du <Text> : ▶ ❙❙ ⟵ ⟶ ♥ ♡ ◉ ⚠.
const TOFU = ['▶', '❙', '⟵', '⟶', '♥', '♡', '◉', '⚠']
for (const [name, src] of [[LIST, listSrc], [PLAYER, playerSrc]]) {
  const code = src.split('\n')
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))          // hors commentaires de ligne
    .join('\n')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')                 // hors commentaires JSX
  const found = TOFU.filter(g => code.includes(g))
  check(`${name} : aucun de ${TOFU.join(' ')}`, found.length === 0, `trouvés : ${found.join(' ')}`)
}

console.log('\n[13] L’overlay de déblocage ne montre pas « 0 % »')
// `min_contribution` absent (cas de la Recherche) ⇒ requiredContrib = 0 ⇒ « atteins 0 % »,
// « 0 % / 0 % » et une barre pleine à 100 %.
check('le bloc contribution est conditionné', /hasContributionGate/.test(playerSrc))
check('plus de division protégée par `Math.max(1, requiredContrib)`',
  !/Math\.max\(1, requiredContrib\)/.test(playerSrc),
  'la garde `max(1,…)` masquait le vrai problème au lieu de le traiter')
check('un texte dédié existe pour le verrou sans seuil', /t\.pdPreviewBodyLocked/.test(playerSrc))
check('le repère de cible est dans le parent (right:0, pas left:100%)',
  !/overlayBarTarget, \{ left: '100%' \}/.test(playerSrc) && /overlayBarTarget: \{[^}]*right: 0/.test(playerSrc))

console.log('\n[14] Aucune erreur technique brute à l’écran')
check('`player.error` n’est plus rendu', !/\{player\.error\}/.test(playerSrc))
check('un message traduit le remplace', /t\.pdPlaybackError/.test(playerSrc))
check('le message brut reste au log', /console\.warn\('\[podcast\] playback error:'/.test(playerSrc))

console.log('\n[15] Accessibilité des contrôles')
// Fenêtre de texte, pas de match jusqu'au `>` : les props contiennent des `() =>`.
const around = (src, needle, span = 600) => {
  const i = src.indexOf(needle)
  return i < 0 ? '' : src.slice(i, i + span)
}
const filterChip = around(listSrc, 'style={[s.filterBtn')
check('puce catégorie : rôle + état sélectionné',
  /accessibilityRole="button"/.test(filterChip) && /accessibilityState=\{\{ selected: isActive \}\}/.test(filterChip),
  filterChip ? 'props d’accessibilité absentes' : 'puce introuvable')
const favChip = around(listSrc, 'style={s.favBtn}')
check('bouton favori (liste) : rôle + état',
  /accessibilityRole="button"/.test(favChip) && /accessibilityState=\{\{ selected: isFav \}\}/.test(favChip),
  favChip ? 'props d’accessibilité absentes' : 'bouton introuvable')
check('boutons de saut : libellés', /accessibilityLabel="-15s"/.test(playerSrc) && /accessibilityLabel="\+30s"/.test(playerSrc))
check('sélecteur de vitesse : rôle + état',
  /accessibilityState=\{\{ selected: player\.playbackRate === r \}\}/.test(playerSrc))

console.log('\n[16] Durées formatées')
check('0 / null → chaîne vide', fmtDuration(0) === '' && fmtDuration(null) === '')
check('90 s → « 1 min »', fmtDuration(90) === '1 min')
check('30 s → « < 1 min » (et non « 0 min »)', fmtDuration(30) === '< 1 min')
check('3720 s → « 1h02 »', fmtDuration(3720) === '1h02')
check('NaN → chaîne vide', fmtDuration(NaN) === '')

// ─────────────────────────────────────────────────────────────────────────────
if (failures) {
  console.error(`\n✗ écran Podcasts : ${failures} invariant(s) rompu(s).`)
  process.exit(1)
}
console.log('\n✓ écran Podcasts : tous les invariants tiennent.')
