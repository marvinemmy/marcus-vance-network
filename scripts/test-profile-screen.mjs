/**
 * Écran Profil — garde-fous.
 *
 * Quatre défauts réels, tous silencieux (aucun crash, aucun log) :
 *
 *  1. L'envoi d'avatar n'a JAMAIS pu aboutir. `uploadAvatar` lisait le fichier en
 *     base64 → `Uint8Array` et le passait à `FormData.append`. React Native n'encode en
 *     pièce jointe multipart QUE les objets `{uri,name,type}` ; tout le reste traverse
 *     `String(value)`, si bien que le tableau d'octets partait en champ TEXTE
 *     (`"255,216,255,224,…"`). En face, `POST /api/upload` déclare
 *     `file: UploadFile = File(...)` → 422 systématique.
 *  2. Même réparé, l'avatar restait invisible : le backend renvoie `/uploads/profiles/x.jpg`
 *     et `getPublicUrl` re-collait `uploads/` devant → `…/uploads//uploads/profiles/x.jpg` → 404.
 *  3. Le fichier garde le même nom (`{user_id}.{ext}`) d'un envoi à l'autre : à URI
 *     identique, `<Image>` ressert son cache et la nouvelle photo n'apparaît pas.
 *  4. `LEAGUE_META` s'arrêtait au level 5 alors que le backend seede Obsidian au level 6
 *     (`db/schema.py`). `LEAGUE_META[6]` valait `undefined` → repli `?? LEAGUE_META[1]` :
 *     le joueur du rang le plus HAUT se voyait annoncer « Bronze ».
 *
 *   node scripts/test-profile-screen.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { LEAGUES, MAX_LEAGUE_LEVEL, leagueByLevel, leagueLabelKey } from '../lib/leagues.ts'
import { resolveUploadUrl, cacheBusted } from '../lib/uploadUrl.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => readFileSync(join(root, p), 'utf8')

let failures = 0
const ok = (name) => console.log(`  ✓ ${name}`)
const check = (name, cond, detail = '') => {
  if (cond) return ok(name)
  failures++
  console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`)
}

const SCREEN = 'app/(tabs)/profile.tsx'
const screenSrc = read(SCREEN)
const clientSrc = read('lib/api-client.ts')
const i18nSrc = read('lib/i18n.ts')

/**
 * Les invariants « ce motif a disparu » doivent lire le CODE, pas la prose : ces
 * fichiers documentent le bug qu'ils corrigent, en le nommant (`Uint8Array`, `'fr-FR'`).
 * Sans ça, le test échouait sur ses propres commentaires d'explication.
 * (`[^:]` avant `//` épargne les `https://`.)
 */
const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
const screenCode = stripComments(screenSrc)

// Le seed backend fait autorité. Recopié ici (repo distinct) ; toute divergence de
// `db/schema.py::_seed_leagues_and_badges` doit casser ce test AVANT le build.
const BACKEND_SEED = [
  { level: 1, name: 'Bronze',   color: '#CD7F32' },
  { level: 2, name: 'Silver',   color: '#C0C0C0' },
  { level: 3, name: 'Gold',     color: '#FFD700' },
  { level: 4, name: 'Platinum', color: '#E5E4E2' },
  { level: 5, name: 'Diamond',  color: '#B9F2FF' },
  { level: 6, name: 'Obsidian', color: '#9B30FF' },
]

console.log('\n[1] Toute ligue seedée par le backend existe dans l’app')
check(
  `${BACKEND_SEED.length} ligues seedées, ${LEAGUES.length} connues de l’app`,
  LEAGUES.length === BACKEND_SEED.length,
  `app: ${LEAGUES.map(l => `${l.level}:${l.name}`).join(', ')}`,
)
for (const seeded of BACKEND_SEED) {
  const found = LEAGUES.find(l => l.level === seeded.level)
  check(
    `level ${seeded.level} → « ${seeded.name} »`,
    found?.name === seeded.name,
    `l’app dit ${JSON.stringify(found?.name)}`,
  )
}

console.log('\n[2] `leagueByLevel` ne dégrade JAMAIS un joueur au rang Bronze')
// Le bug d'origine : `LEAGUE_META[6] ?? LEAGUE_META[1]`.
check("leagueByLevel(6).name === 'Obsidian'", leagueByLevel(6).name === 'Obsidian', `→ ${leagueByLevel(6).name}`)
check(
  'un level FUTUR (7) est borné au rang max, pas rabattu sur Bronze',
  leagueByLevel(7).level === MAX_LEAGUE_LEVEL && leagueByLevel(7).name !== 'Bronze',
  `→ ${leagueByLevel(7).name}`,
)
for (const absent of [null, undefined, NaN, 'x']) {
  check(`leagueByLevel(${JSON.stringify(absent)}) → Bronze (défaut backend)`, leagueByLevel(absent).name === 'Bronze')
}
check('leagueByLevel(0) → Bronze (borné en bas)', leagueByLevel(0).name === 'Bronze')

console.log('\n[3] Chaque ligue a une couleur et un libellé traduit dans les 13 langues')
const LOCALES = 13
for (const l of LEAGUES) {
  check(`${l.name} : couleur hex`, /^#[0-9A-Fa-f]{6}$/.test(l.color), l.color)
  const key = leagueLabelKey(l)
  const declared = (i18nSrc.match(new RegExp(`^\\s*${key}: '`, 'gm')) ?? []).length
  check(`${l.name} : \`${key}\` dans ${LOCALES} langues`, declared === LOCALES, `trouvé ${declared}×`)
}
const distinct = new Set(LEAGUES.map(l => l.color))
check('les 6 couleurs sont distinctes', distinct.size === LEAGUES.length)

console.log('\n[4] L’écran ne peut plus emprunter la vignette d’une AUTRE ligue')
// Obsidian n'a pas d'asset : l'ancien `?? LEAGUE_META[1]` affichait l'image du bronze.
check(
  'plus de repli `?? LEAGUE_META[1]` dans profile.tsx',
  !/LEAGUE_META/.test(screenSrc),
  'la table locale doit venir de lib/leagues.ts',
)
check("le rendu teste la présence de l'image avant de l'utiliser", /LEAGUE_IMAGES\[league\.level\]\s*$/m.test(screenSrc) || /\?\s*<Image source={LEAGUE_IMAGES\[league\.level\]}/.test(screenSrc))
const imaged = [...screenSrc.matchAll(/^\s*(\d+): require\('\.\.\/\.\.\/assets\/leagues\//gm)].map(m => Number(m[1]))
check(`LEAGUE_IMAGES couvre les levels ${imaged.join(',')}`, imaged.length > 0)
for (const lvl of imaged) {
  check(`level ${lvl} imagé → ligue connue`, LEAGUES.some(l => l.level === lvl))
}
const unimaged = LEAGUES.filter(l => !imaged.includes(l.level))
check(
  `les ${unimaged.length} ligue(s) sans asset (${unimaged.map(l => l.name).join(', ') || '—'}) tombent sur une icône`,
  /<Icon name={league \? 'hexagon' : 'rosette'}/.test(screenSrc),
)

console.log('\n[5] Envoi d’avatar : FormData reçoit un fichier, pas un tableau d’octets')
check(
  'plus de `Uint8Array` dans profile.tsx (RN le sérialisait en texte)',
  !/Uint8Array/.test(screenCode),
)
check("plus d'`atob` (absent de Hermes) ni de lecture base64", !/\batob\(|readAsStringAsync/.test(screenCode))
check('`expo-file-system` n’est plus importé par l’écran', !/from 'expo-file-system/.test(screenCode))
check(
  'un objet `{uri,name,type}` est passé à `upload`',
  /uri: asset\.uri, name: `\$\{userId\}\.\$\{ext\}`, type:/.test(screenSrc),
)
check(
  '`storage.upload` n’accepte plus que `UploadFile` (le typage bloque un Uint8Array)',
  /export type UploadFile = \{ uri: string; name: string; type: string \}/.test(clientSrc) &&
    /async upload\([\s\S]{0,80}file: UploadFile,/.test(clientSrc),
)
check(
  'le nom de fichier porte une extension image acceptée par le backend',
  /const ALLOWED = \['png', 'jpg', 'jpeg', 'webp', 'gif'\]/.test(screenSrc),
)

console.log('\n[6] `resolveUploadUrl` ne double plus `/uploads/`')
const BASE = 'https://api.marcusvance.com'
const CASES = [
  // Ce que renvoie RÉELLEMENT le backend (profiles_router.py : `f"/uploads/{bucket}/{filename}"`).
  ['/uploads/profiles/u1.jpg', `${BASE}/uploads/profiles/u1.jpg`],
  // Chemins nus (appelants historiques).
  ['avatars/u1.jpg', `${BASE}/uploads/avatars/u1.jpg`],
  ['/avatars/u1.jpg', `${BASE}/uploads/avatars/u1.jpg`],
  // Déjà absolu → intouché.
  ['https://cdn.example/x.png', 'https://cdn.example/x.png'],
  ['http://cdn.example/x.png', 'http://cdn.example/x.png'],
]
for (const [input, expected] of CASES) {
  const got = resolveUploadUrl(BASE, input)
  check(`${JSON.stringify(input)} → ${expected}`, got === expected, `got ${got}`)
}
check(
  'aucune sortie ne contient `//uploads`',
  CASES.every(([i]) => !resolveUploadUrl(BASE, i).replace(/^https?:\/\//, '').includes('//')),
)
check('une base à slash final ne double pas le séparateur', resolveUploadUrl(`${BASE}/`, 'avatars/u.jpg') === `${BASE}/uploads/avatars/u.jpg`)

console.log('\n[7] Une nouvelle photo casse le cache image (même nom de fichier)')
const URL = `${BASE}/uploads/profiles/u1.jpg`
check('sans envoi, l’URL est intacte (pas de `?v=` parasite)', cacheBusted(URL, 0) === URL)
check('après envoi, l’URL porte `?v=`', cacheBusted(URL, 1751000000000) === `${URL}?v=1751000000000`)
check('une URL déjà paramétrée reçoit `&v=`', cacheBusted(`${URL}?a=1`, 42) === `${URL}?a=1&v=42`)
check('deux envois successifs produisent deux URI distinctes', cacheBusted(URL, 1) !== cacheBusted(URL, 2))
check('l’écran horodate après un envoi réussi', /setAvatarVersion\(Date\.now\(\)\)/.test(screenSrc))
check("l'URL horodatée n'est PAS celle écrite en base", !/upsert\(\{ id: userId, avatar_url: avatarUri/.test(screenSrc))

console.log('\n[8] « Membre depuis » suit la langue de l’utilisateur')
check("plus de locale 'fr-FR' figée", !/'fr-FR'/.test(screenCode))
check('la date est dérivée au rendu (pas figée au montage)', /const memberSinceDate = memberSince\(memberSinceIso/.test(screenSrc))
check('`lang` est passé à `memberSince`', /memberSince\(memberSinceIso \?\? undefined, lang\)/.test(screenSrc))

console.log(
  failures === 0
    ? '\n✅ Écran Profil : tous les invariants tiennent.\n'
    : `\n❌ ${failures} invariant(s) cassé(s).\n`,
)
process.exit(failures ? 1 : 0)
