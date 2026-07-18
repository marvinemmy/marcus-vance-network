// Proof — [marcus][IMAGES] Les cartes de COURS portent leurs vraies covers COULEUR d'origine.
//
// Décision de Marvin (2026-07-18) : les cours doivent afficher leurs images couleur d'origine
// (export Drive « robin » → realbizcourses.com/wp-content/uploads), EXACTEMENT comme les podcasts
// — PAS une vignette or/noir à la place. La seule chose qui les en empêchait : `brandArtwork()`
// (lib/thumbnail.ts) rejetait l'hôte realbizcourses.com, donc `BrandThumb` retombait sur la scène
// or/noir. Ce proof VÉRIFIE, en important le vrai module, que :
//   1) une cover couleur d'origine (realbizcourses.com/wp-content/uploads/…) est ACCEPTÉE,
//   2) l'acceptation est path-gated (une page realbiz hors du dossier médias reste rejetée),
//   3) un hôte piégeux (evilrealbizcourses.com) et le http en clair restent rejetés,
//   4) `liveArtwork()` retombe sur la scène quand une cover est morte (404) — zéro image cassée,
//   5) l'écran cours (app/(tabs)/courses.tsx) passe bien `thumbnail_url` à BrandThumb.
// Rejouable par self_verify : exit 0 si tout passe, 1 sinon.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const SRC = join(ROOT, 'lib', 'thumbnail.ts')

// Node ≥ 22.6 efface les types d'un `.ts` importé ; en-dessous (ce laptop tourne en v20)
// l'import lève ERR_UNKNOWN_FILE_EXTENSION. On ne présume donc RIEN du runtime.
function nodeStripsTypes() {
  const [maj, min] = process.versions.node.split('.').map(Number)
  return maj > 22 || (maj === 22 && min >= 6)
}

// Chemin privilégié : typescript présent → compile ce seul fichier ; sinon Node récent efface
// les types à la volée. Renvoie le module COMPLET.
async function loadThumbnailFull() {
  const tsc = join(ROOT, 'node_modules/typescript/bin/tsc')
  if (!existsSync(tsc)) {
    if (!nodeStripsTypes()) throw new Error('node ' + process.versions.node + ' n\'efface pas les types')
    return import(pathToFileURL(SRC).href)
  }
  const out = mkdtempSync(join(tmpdir(), 'mvn-cover-'))
  process.on('exit', () => rmSync(out, { recursive: true, force: true }))
  execFileSync(process.execPath,
    [tsc, SRC, '--ignoreConfig', '--target', 'es2020', '--module', 'es2020', '--skipLibCheck', '--outDir', out],
    { stdio: 'inherit' })
  return import(pathToFileURL(join(out, 'thumbnail.js')).href)
}

// Repli SANS dépendance ni Node récent : on EXTRAIT du vrai source les deux fonctions testées
// (+ leurs 4 constantes) et on les exécute. `brandArtwork`/`liveArtwork` sont type-légères
// (aucun `type`/`as` en jeu) : seules des annotations simples sont à effacer. C'est le VRAI
// code du fichier — pas une réécriture — donc une preuve forte, portable partout.
async function loadThumbnailFallback() {
  const src = readFileSync(SRC, 'utf8')
  const grab = (re, name) => {
    const m = src.match(re)
    if (!m) throw new Error('bloc introuvable dans thumbnail.ts : ' + name)
    return m[0]
  }
  const pieces = [
    grab(/const BRAND_HOSTS[\s\S]*?\]/, 'BRAND_HOSTS'),
    grab(/const JSDELIVR_PREFIX = '[^']*'/, 'JSDELIVR_PREFIX'),
    grab(/const REALBIZ_HOSTS[^\n]*/, 'REALBIZ_HOSTS'),
    grab(/const REALBIZ_PREFIX = '[^']*'/, 'REALBIZ_PREFIX'),
    grab(/export function brandArtwork[\s\S]*?\n\}/, 'brandArtwork'),
    grab(/export function liveArtwork[\s\S]*?\n\}/, 'liveArtwork'),
  ]
  const stripped = pieces.join('\n\n')
    .replace(/:\s*Readonly(?:Array|Set)<[^>]*>/g, '')  // : ReadonlyArray<string> / ReadonlySet<string>
    .replace(/(\w+)\?:\s*string \| null/g, '$1')       // params optionnels typés
    .replace(/\):\s*string \| null \{/g, ') {')        // types de retour
  const out = mkdtempSync(join(tmpdir(), 'mvn-cover-fb-'))
  process.on('exit', () => rmSync(out, { recursive: true, force: true }))
  const file = join(out, 'thumbnail-fns.mjs')
  writeFileSync(file, stripped, 'utf8')
  return import(pathToFileURL(file).href)
}

async function loadThumbnail() {
  try {
    return await loadThumbnailFull()
  } catch {
    return await loadThumbnailFallback()
  }
}

const { brandArtwork, liveArtwork } = await loadThumbnail()

let failed = 0
const check = (name, cond, detail = '') => {
  if (cond) console.log(`ok   ${name}`)
  else { failed++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`) }
}

const COVER = 'https://realbizcourses.com/wp-content/uploads/2025/10/1757411765236-Visual-Selling-Ebook.jpg'
const COVER_WWW = 'https://www.realbizcourses.com/wp-content/uploads/2025/10/Blockchain-Explained.jpg'

// 1) La vraie cover couleur d'origine passe (plus d'or/noir-isation forcée).
check('cover couleur d\'origine ACCEPTÉE', brandArtwork(COVER) === COVER)
check('cover couleur (www) ACCEPTÉE', brandArtwork(COVER_WWW) === COVER_WWW)
check('casse de l\'hôte indifférente', brandArtwork('https://RealBizCourses.com/wp-content/uploads/x.jpg')
  === 'https://RealBizCourses.com/wp-content/uploads/x.jpg')

// 2/3) Acceptation strictement path-gated + anti-piège.
check('page realbiz hors dossier médias REJETÉE', brandArtwork('https://realbizcourses.com/some-page.jpg') === null)
check('http en clair REJETÉ', brandArtwork('http://realbizcourses.com/wp-content/uploads/a.jpg') === null)
check('hôte piégeux (suffixe) REJETÉ', brandArtwork('https://evilrealbizcourses.com/wp-content/uploads/a.jpg') === null)

// 4) Repli scène si la cover est morte (404) → jamais d'image cassée.
check('liveArtwork laisse passer une cover vivante', liveArtwork(COVER, null) === COVER)
check('liveArtwork retombe sur la scène après un 404', liveArtwork(COVER, COVER) === null)

// 5) L'écran cours passe bien thumbnail_url à BrandThumb (le câblage existe déjà).
const coursesSrc = readFileSync(join(ROOT, 'app/(tabs)/courses.tsx'), 'utf8')
check('courses.tsx passe thumbnail_url à BrandThumb', /<BrandThumb[\s\S]*?artworkUrl=\{item\.thumbnail_url\}/.test(coursesSrc))

console.log(`\n--- ${failed === 0 ? 'TOUS LES TESTS PASSENT' : failed + ' ÉCHEC(S)'}`)
process.exit(failed ? 1 : 0)
