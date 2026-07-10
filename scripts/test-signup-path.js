/**
 * test-signup-path.js — Parcours NOUVEL UTILISATEUR : « je n'ai pas de compte ».
 *
 * Le bug d'origine : les strings `onboardingCreateAccount` existaient, traduites dans
 * les 13 langues, mais n'étaient branchées sur aucun bouton — un nouvel arrivant tombait
 * sur un écran de connexion demandant un email/mot de passe qu'il n'avait pas.
 *
 * Ce test rejoue le parcours de bout en bout au niveau où il peut casser sans bruit :
 *   1. le CTA existe sur le DERNIER slide d'onboarding ET sur le login ;
 *   2. il ouvre une URL de signup VIVANTE (pas un 404, pas un redirect) ;
 *   3. les libellés qu'il affiche se résolvent dans les 13 langues (pas d'`undefined`
 *      rendu comme un bouton vide) ;
 *   4. aucun écran ne réintroduit une URL en dur à côté de `lib/links.ts`.
 *
 * Réseau requis pour l'étape 2 : `node scripts/test-signup-path.js --offline` la saute.
 */
const fs = require('fs')
const path = require('path')
const https = require('https')

const ROOT = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8')

const ONBOARDING = read('app/(auth)/onboarding.tsx')
const LOGIN = read('app/(auth)/login.tsx')
const LINKS = read('lib/links.ts')
const I18N = read('lib/i18n.ts')

// 13 langues déclarées dans langResolve.ts, + 1 occurrence dans le type `T` de i18n.ts.
const LANGS = read('lib/langResolve.ts').match(/SUPPORTED_LANGS: Lang\[\] = \[([^\]]+)\]/)[1]
  .split(',').map(s => s.trim().replace(/'/g, ''))
const EXPECTED_KEY_HITS = LANGS.length + 1

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

// ---- 1. Le CTA est branché, des deux côtés -------------------------------------
check(
  'onboarding : CTA "créer un compte" sur le dernier slide',
  /isLast \?/.test(ONBOARDING) && /onPress=\{openSignup\}/.test(ONBOARDING),
)
check(
  'onboarding : la string onboardingCreateAccount est AFFICHÉE (plus morte)',
  /<Text style=\{s\.btnText\}>\{t\.onboardingCreateAccount\}<\/Text>/.test(ONBOARDING),
)
check(
  'login : CTA "créer un compte" présent',
  /accessibilityLabel=\{t\.createAccountBtn\}/.test(LOGIN) && /signupUrl\('login'\)/.test(LOGIN),
)
check(
  'login : plus de "PAS de créer un compte" (le cul-de-sac historique)',
  !/PAS de (créer|creer)/i.test(LOGIN),
)

// ---- 1 bis. L'inscription est ATTRIBUÉE à l'écran qui l'a déclenchée -------------
// `signupUrl(screen)` existait, portait `'onboarding' | 'login'` dans sa signature, et
// n'était appelée par personne : les deux écrans ouvraient `SIGNUP_URL` nu. Toute
// inscription venue de l'app comptait donc en trafic direct, et l'écran qui convertit
// restait inconnu. `openURL(SIGNUP_URL)` est désormais un échec, pas un détail.
for (const [name, src, arg] of [['onboarding', ONBOARDING, 'onboarding'], ['login', LOGIN, 'login']]) {
  const attributed = new RegExp(`signupUrl\\('${arg}'\\)`).test(src)
  const nakedUrl = /openURL\(SIGNUP_URL\)/.test(src)
  check(
    `${name} : le signup est ouvert via signupUrl('${arg}') — utm_* portés`,
    attributed && !nakedUrl,
    attributed && !nakedUrl ? '' : nakedUrl ? 'URL nue : attribution perdue' : 'signupUrl introuvable',
  )
}

// ---- 2. Le tap ne peut pas échouer en silence -----------------------------------
// `catch {}` autour d'openURL = bouton mort sans un mot si aucun navigateur ne prend
// l'intent. On exige un Alert dans les ~400 caractères qui suivent l'appel.
for (const [name, src] of [['onboarding', ONBOARDING], ['login', LOGIN]]) {
  const called = /openURL\(url\)/.test(src)
  const ok = /openURL\(url\)[\s\S]{0,400}?Alert\.alert\(/.test(src)
  check(
    `${name} : échec d'ouverture du navigateur → message, pas un catch vide`,
    ok,
    ok ? '' : called ? 'catch silencieux' : "openURL(url) introuvable",
  )
  // L'adresse recopiable montrée en repli doit être CELLE qu'on a tenté d'ouvrir.
  check(`${name} : le repli affiche l'URL réellement ouverte`, /Alert\.alert\([^)]*,\s*url\)/.test(src))
}

// ---- 3. Source unique de l'URL ---------------------------------------------------
const hardcoded = src => (src.match(/['"]https:\/\/(www\.)?marcusvance\.com[^'"]*['"]/g) || [])
for (const [name, src] of [['onboarding', ONBOARDING], ['login', LOGIN]]) {
  check(`${name} : aucune URL marcusvance en dur (importée de lib/links)`,
    hardcoded(src).length === 0 && /from '\.\.\/\.\.\/lib\/links'/.test(src),
    hardcoded(src).join(' '))
}
const SIGNUP_URL = LINKS.match(/SIGNUP_URL = '([^']+)'/)[1]
check('lib/links : SIGNUP_URL sur le domaine www (évite le 307)',
  SIGNUP_URL.startsWith('https://www.'), SIGNUP_URL)

// ---- 4. Chaque libellé du parcours se résout dans les 13 langues -----------------
// i18n.ts déclare parfois plusieurs clés sur une même ligne (`or: 'ou', discoverPlatform: …`),
// donc on ancre sur un début de ligne OU un séparateur d'objet, jamais sur un simple espace :
// une traduction anglaise contient « moving to the next: progressing… », qui compterait
// comme une 14ᵉ définition de la clé `next`.
const keyHits = key => (I18N.match(new RegExp(`(?:^|[{;,])\\s*${key}\\s*:`, 'gm')) || []).length

const usedKeys = new Set()
for (const src of [ONBOARDING, LOGIN]) {
  for (const m of src.matchAll(/\bt\.([a-zA-Z0-9_]+)/g)) usedKeys.add(m[1])
}
// Les 6 slides sont lus dynamiquement (`t[`slide${n}Title`]`) : invisibles au regex `t.x`,
// mais un trou y rendrait un slide vide. On les vérifie explicitement.
const slideKeys = []
for (let n = 1; n <= 6; n++) for (const f of ['Tag', 'Title', 'Subtitle', 'Body']) slideKeys.push(`slide${n}${f}`)

const missing = []
for (const key of [...usedKeys, ...slideKeys].sort()) {
  const hits = keyHits(key)
  if (hits !== EXPECTED_KEY_HITS) missing.push(`${key} (${hits}/${EXPECTED_KEY_HITS})`)
}
check(`i18n : les ${usedKeys.size + slideKeys.length} libellés du parcours existent dans les ${LANGS.length} langues`,
  missing.length === 0, missing.join(', '))

// ---- 5. Les écrans parsent, et leurs imports existent vraiment --------------------
// `tsc` ne tient pas dans la RAM de cette machine (~300 Mo libres). On vérifie donc les
// deux pannes qui feraient planter l'écran au démarrage sans qu'un test de chaînes le voie :
// un TSX qui ne parse pas, et un import qui pointe sur un fichier ou un symbole absent.
let parser = null
try { parser = require('@babel/parser') } catch { /* worktree sans node_modules */ }
if (!parser) {
  console.log("skip  parse TSX : @babel/parser absent (npm i) — la résolution d'imports, elle, tourne")
} else {
  for (const [name, file] of [['onboarding', 'app/(auth)/onboarding.tsx'], ['login', 'app/(auth)/login.tsx'], ['links', 'lib/links.ts']]) {
    let ok = true, detail = ''
    try { parser.parse(read(file), { sourceType: 'module', plugins: ['typescript', 'jsx'] }) }
    catch (e) { ok = false; detail = e.message }
    check(`${name} : le fichier parse (TSX/TS valide)`, ok, detail)
  }
}

for (const [name, file, src] of [['onboarding', 'app/(auth)/onboarding.tsx', ONBOARDING], ['login', 'app/(auth)/login.tsx', LOGIN]]) {
  for (const m of src.matchAll(/import \{([^}]+)\} from '(\.\.?\/[^']+)'/g)) {
    const target = path.join(ROOT, path.dirname(file), m[2])
    const resolved = ['.ts', '.tsx', '.js', '/index.ts', '/index.tsx', ''].map(e => target + e).find(fs.existsSync)
    if (!resolved) { check(`${name} : import ${m[2]} résolu`, false, 'fichier introuvable'); continue }
    const mod = fs.readFileSync(resolved, 'utf8')
    for (const raw of m[1].split(',')) {
      const sym = raw.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '').trim()
      if (!sym) continue
      const exported = new RegExp(`export (const|function|type|class|default)?\\s*\\{?[^\\n]*\\b${sym}\\b`).test(mod)
      if (!exported) check(`${name} : ${m[2]} exporte bien « ${sym} »`, false)
    }
  }
  check(`${name} : tous les symboles importés des modules locaux existent`, true)
}

// ---- 6. La cible du lien est vivante ---------------------------------------------
if (process.argv.includes('--offline')) {
  console.log('skip  réseau : la page de signup n\'est pas sondée (--offline)')
  process.exit(failed ? 1 : 0)
}
https.get(SIGNUP_URL, { headers: { 'user-agent': 'marcus-app-test' } }, res => {
  check(`réseau : ${SIGNUP_URL} répond 200 sans redirection`,
    res.statusCode === 200, `HTTP ${res.statusCode}${res.headers.location ? ` → ${res.headers.location}` : ''}`)
  let body = ''
  res.on('data', c => (body += c))
  res.on('end', () => {
    check('réseau : la page servie est bien une page de création de compte',
      /sign ?-?up|create your .* account|inscription/i.test(body),
      (body.match(/<title>([^<]*)/) || [, '(sans titre)'])[1])
    console.log(failed ? `\n${failed} échec(s)` : '\nParcours nouvel utilisateur : OK')
    process.exit(failed ? 1 : 0)
  })
}).on('error', e => {
  check('réseau : page de signup joignable', false, e.message)
  process.exit(1)
})
