/**
 * Reprise de lecture (« Continuer » + position dans la leçon) — garde-fous.
 *
 * Chaque bloc correspond à un défaut RÉEL corrigé le 2026-07-10. Deux d'entre eux sont
 * INVISIBLES sur une machine en UTC (bloc [1]) ou sans geste réel (blocs [2]–[3]) : le test
 * se relance donc sous un fuseau décalé, sinon il passerait même avec le code buggé.
 *
 *   node scripts/test-resume-position.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'

// Sous UTC, « 2026-07-09 12:00:00 » lu comme heure locale donne le MÊME instant que lu comme
// UTC : le bug n°1 ne se manifeste pas. On rejoue une fois sous un fuseau à décalage non nul.
const TZ_TEST = 'America/New_York'
if (process.env.TZ !== TZ_TEST) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
    stdio: 'inherit',
    env: { ...process.env, TZ: TZ_TEST },
  })
  process.exit(r.status ?? 1)
}

const {
  MIN_RESTORE_PCT, MIN_SCROLL_SPAN, clampPct, parseServerDate, restoreScrollY, scrollPct,
} = await import('../lib/resume.ts')

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8').replace(/^﻿/, '')

let failures = 0
const check = (name, cond, detail = '') => {
  if (cond) return console.log(`  ✓ ${name}`)
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

const HOME = 'app/(tabs)/index.tsx'
const LESSON = 'app/lesson/[id].tsx'
const homeSrc = read(HOME)
const lessonSrc = read(LESSON)

const offsetMin = new Date('2026-07-09T12:00:00Z').getTimezoneOffset()
check(`le fuseau de test est bien décalé (${TZ_TEST}, offset ${offsetMin} min)`, offsetMin !== 0,
  'sous UTC ce fichier ne prouverait pas le bloc [1]')

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[1] Une date serveur sans « Z » est de l’UTC, pas une heure locale')
// SQLite sérialise « 2026-07-09 12:00:00 ». `new Date(ça)` lit du LOCAL : depuis Londres en
// été la carte « Continuer » disait « il y a 1 h » sur une leçon fermée à l'instant.
const SQLITE = '2026-07-09 12:00:00'
const attendu = Date.UTC(2026, 6, 9, 12, 0, 0)
const naif = new Date(SQLITE.replace(' ', 'T')).getTime()   // l'ANCIENNE lecture
check('« 2026-07-09 12:00:00 » → l’instant UTC correspondant', parseServerDate(SQLITE) === attendu,
  `→ ${parseServerDate(SQLITE)} au lieu de ${attendu}`)
check('… et ce n’est PAS ce que donnait la lecture locale (le test mordrait sans le correctif)',
  naif !== attendu && parseServerDate(SQLITE) !== naif,
  `naif=${naif} attendu=${attendu} : sous ce fuseau les deux coïncident, le test ne prouve rien`)
check('la variante ISO « T » sans fuseau est traitée pareil',
  parseServerDate('2026-07-09T12:00:00') === attendu)
check('les fractions de seconde sont acceptées',
  parseServerDate('2026-07-09 12:00:00.123') === attendu + 123)
check('un « Z » explicite est respecté', parseServerDate('2026-07-09T12:00:00Z') === attendu)
check('un décalage explicite est respecté',
  parseServerDate('2026-07-09T14:00:00+02:00') === attendu)
check('vide / null / illisible → null (et non NaN)',
  parseServerDate('') === null && parseServerDate(null) === null
  && parseServerDate(undefined) === null && parseServerDate('pas une date') === null)

console.log('\n[2] Le pourcentage lu est borné aux deux bouts')
// `contentOffset.y` passe sous zéro au rebond (bounce) : on persistait un pourcentage négatif.
const box = { contentH: 1000, layoutH: 500 }   // span = 500
check('rebond (offset négatif) → 0 %, jamais un négatif',
  scrollPct({ offsetY: -80, ...box }) === 0, `→ ${scrollPct({ offsetY: -80, ...box })}`)
check('haut → 0 %', scrollPct({ offsetY: 0, ...box }) === 0)
check('milieu → 50 %', scrollPct({ offsetY: 250, ...box }) === 50)
check('bas → 100 %', scrollPct({ offsetY: 500, ...box }) === 100)
check('sur-défilement (offset > span) → borné à 100 %',
  scrollPct({ offsetY: 900, ...box }) === 100)
check('contenu plus court que l’écran → 100 % (tout est vu)',
  scrollPct({ offsetY: 0, contentH: 400, layoutH: 800 }) === 100)
check('contenu PAS ENCORE MESURÉ (0×0) → 0 %, surtout pas « lu en entier »',
  scrollPct({ offsetY: 0, contentH: 0, layoutH: 0 }) === 0,
  'une leçon à peine ouverte serait marquée lue à 100 %')
check('hauteurs non finies → 0 %',
  scrollPct({ offsetY: NaN, ...box }) === 0 && scrollPct({ offsetY: 0, contentH: NaN, layoutH: 1 }) === 0)

console.log('\n[3] La restauration ne saute pas pour rien')
check(`en deçà de ${MIN_RESTORE_PCT} % → aucune restauration`,
  restoreScrollY(MIN_RESTORE_PCT, box) === null && restoreScrollY(0, box) === null)
check('au-delà du seuil → l’ordonnée proportionnelle',
  restoreScrollY(50, box) === 250, `→ ${restoreScrollY(50, box)}`)
check('100 % → tout en bas (span), pas au-delà', restoreScrollY(100, box) === 500)
check('un pourcentage aberrant (>100) reste borné au bas', restoreScrollY(140, box) === 500)
check(`contenu tenant dans l’écran (span ≤ ${MIN_SCROLL_SPAN}) → aucune restauration`,
  restoreScrollY(80, { contentH: 510, layoutH: 500 }) === null)
check('hauteurs non mesurées → aucune restauration',
  restoreScrollY(80, { contentH: 0, layoutH: 0 }) === null
  && restoreScrollY(80, { contentH: NaN, layoutH: 1 }) === null)

console.log('\n[4] Ce qu’on persiste est un entier 0..100')
check('arrondi', clampPct(49.6) === 50)
check('borné bas / haut', clampPct(-12) === 0 && clampPct(140) === 100)
check('NaN → 0 (et non « NaN » envoyé au serveur)', clampPct(NaN) === 0)

console.log('\n[5] Les écrans passent bien par ce module (pas de math inline recopiée)')
check('l’accueil importe `parseServerDate`',
  /import \{ parseServerDate \} from '\.\.\/\.\.\/lib\/resume'/.test(homeSrc))
check('l’accueil ne relit plus la date à la main',
  !/new Date\(parsed\)/.test(homeSrc) && !/\$\{iso\.replace\(' ', 'T'\)\}Z/.test(homeSrc),
  'le parsing inline est revenu dans l’écran')
check('l’écart affiché ne peut plus être négatif',
  /Math\.max\(0, Math\.floor\(\(Date\.now\(\) - ms\) \/ 60000\)\)/.test(homeSrc))
check('la leçon importe les trois fonctions',
  /import \{ clampPct, restoreScrollY, scrollPct \} from '\.\.\/\.\.\/lib\/resume'/.test(lessonSrc))
check('la leçon n’a plus le calcul de span inline',
  !/span > 20 \?/.test(lessonSrc) && !/span <= 20 \|\|/.test(lessonSrc))
check('`scrollPct` alimente la position courante', /posPctRef\.current = scrollPct\(\{/.test(lessonSrc))
check('`restoreScrollY` garde la restauration', /const y = restoreScrollY\(savedPctRef\.current/.test(lessonSrc))
check('`clampPct` garde ce qui part au serveur', /const p = clampPct\(pct\)/.test(lessonSrc))

console.log('\n[6] La position est persistée côté SERVEUR (pas en local)')
// En AsyncStorage, la reprise se perdait à la réinstallation et ne suivait pas d'un appareil
// à l'autre — or c'est précisément ce qu'on promet à l'écran d'accueil.
check('la leçon POSTe `/api/progress/position`',
  /api\('\/api\/progress\/position', \{[\s\S]{0,80}method: 'POST'/.test(lessonSrc))
check('la leçon relit la position au chargement',
  /api\(`\/api\/progress\/position\/\$\{id\}`\)/.test(lessonSrc))
check('l’accueil lit `/api/progress/resume` (un seul appel, le serveur décide)',
  /api\('\/api\/progress\/resume'\)/.test(homeSrc))
check('l’accueil n’interroge plus `lesson_progress` pour deviner la reprise',
  !/from\('lesson_progress'\)\s*\n?\s*\.select\('lesson_id, completed_at'/.test(homeSrc))
check('« Continuer » rouvre la LEÇON, pas la page du cours',
  /pathname: '\/lesson\/\[id\]'/.test(homeSrc) && /const openResume = useCallback/.test(homeSrc))

// ─────────────────────────────────────────────────────────────────────────────
if (failures) {
  console.error(`\n✗ reprise de lecture : ${failures} invariant(s) rompu(s).`)
  process.exit(1)
}
console.log('\n✓ reprise de lecture : tous les invariants tiennent.')
