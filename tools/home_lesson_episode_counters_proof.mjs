// Proof — [marcus] Home : câbler les compteurs LEÇONS et ÉPISODES.
// Les tuiles LESSONS/EPISODES affichaient « — » alors que COURSES=263 : le client
// lisait UNIQUEMENT `statsData.courses` (ignorant `lessons`/`podcasts` déjà servis par
// `GET /api/stats`), la tuile Leçons montrait `lessonsCompleted` (0 pour un nouvel
// inscrit → «—»), et Épisodes dépendait d'un fetch CDN qui, muet, laissait 0.
//
// Hors-ligne (pas de tsc/node_modules) : on lit les sources en TEXTE et on VÉRIFIE
//   1) le serveur `/stats` renvoie bien `courses`, `lessons`, `podcasts` ;
//   2) le type Stats déclare `totalLessons` ;
//   3) loadData lit `statsData?.lessons` et `statsData?.podcasts` et les câble dans setStats ;
//   4) la tuile LESSONS affiche `stats.totalLessons` (plus `lessonsCompleted`) ;
//   5) l'override CDN des épisodes est gardé par `eps.length > 0` (ne réécrase pas le serveur).
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const home = readFileSync(join(ROOT, 'app/(tabs)/index.tsx'), 'utf8')
const router = readFileSync('/opt/server/app_routers/profiles_router.py', 'utf8')

const fails = []
const need = (cond, msg) => { if (!cond) fails.push(msg) }

// 1) Serveur : l'endpoint /stats expose les trois compteurs catalogue.
const statsFn = router.slice(router.indexOf('def public_stats():'), router.indexOf('def public_stats():') + 700)
need(/"courses"\s*:/.test(statsFn), 'serveur /stats: clé "courses" absente')
need(/"lessons"\s*:\s*con\.execute\(\s*"SELECT COUNT\(\*\) FROM lessons"/.test(statsFn),
  'serveur /stats: "lessons" ne compte pas la table lessons')
need(/"podcasts"\s*:\s*con\.execute\(\s*"SELECT COUNT\(\*\) FROM podcasts"/.test(statsFn),
  'serveur /stats: "podcasts" ne compte pas la table podcasts')

// 2) Type Stats déclare totalLessons (à côté de totalCourses/totalPodcasts).
const statsType = home.slice(home.indexOf('type Stats = {'), home.indexOf('type Stats = {') + 260)
need(/totalCourses:\s*number/.test(statsType), 'type Stats: totalCourses manquant')
need(/totalLessons:\s*number/.test(statsType), 'type Stats: totalLessons manquant')
need(/totalPodcasts:\s*number/.test(statsType), 'type Stats: totalPodcasts manquant')

// 3) loadData lit les trois compteurs depuis /api/stats et les pose dans setStats.
need(/totalCourses\s*=\s*statsData\?\.courses\s*\?\?\s*0/.test(home), 'loadData: totalCourses pas lu de statsData.courses')
need(/totalLessons\s*=\s*statsData\?\.lessons\s*\?\?\s*0/.test(home), 'loadData: totalLessons pas lu de statsData.lessons')
need(/totalPodcasts\s*=\s*statsData\?\.podcasts\s*\?\?\s*0/.test(home), 'loadData: totalPodcasts pas lu de statsData.podcasts')
// setStats reçoit bien les valeurs câblées (pas 0 en dur).
const setStatsBlock = home.slice(home.indexOf('setStats({'), home.indexOf('setStats({') + 320)
need(/\btotalLessons,/.test(setStatsBlock), 'setStats: totalLessons non transmis')
need(/\btotalPodcasts,/.test(setStatsBlock) && !/totalPodcasts:\s*0/.test(setStatsBlock),
  'setStats: totalPodcasts non transmis (ou figé à 0)')

// 4) Tuile LESSONS branchée sur totalLessons (plus sur lessonsCompleted).
need(/value=\{stats\.totalLessons\s*>\s*0\s*\?\s*String\(stats\.totalLessons\)\s*:\s*'—'\}\s*label=\{t\.homeStatLessons\}/.test(home),
  'tuile LESSONS: n\'affiche pas stats.totalLessons')
need(/value=\{stats\.totalPodcasts\s*>\s*0\s*\?\s*String\(stats\.totalPodcasts\)\s*:\s*'—'\}\s*label=\{t\.homeStatEpisodes\}/.test(home),
  'tuile EPISODES: n\'affiche pas stats.totalPodcasts')

// 5) Override CDN gardé : un catalogue vide ne réécrase pas le compteur serveur.
need(/if\s*\(eps\.length\s*>\s*0\)\s*setStats\(prev\s*=>/.test(home),
  'override CDN épisodes non gardé par eps.length > 0')

if (fails.length) {
  console.error('ÉCHEC — compteurs Home leçons/épisodes:')
  for (const f of fails) console.error('  ✗ ' + f)
  process.exit(1)
}
console.log('OK — compteurs Home LEÇONS/ÉPISODES câblés sur /api/stats (courses/lessons/podcasts), tuiles vérifiées.')
