/**
 * test-signup-path.js — Parcours NOUVEL UTILISATEUR : « j'installe l'app, je n'ai pas de compte ».
 *
 * Ce que ce test verrouillait AVANT : que les CTA d'inscription ouvrent bien le
 * navigateur sur le signup web. C'était le bug, pas le contrat. Le parcours réel était :
 * installer l'APK → QUITTER l'app → formulaire web → revenir à la main → RE-SAISIR
 * email + mot de passe sur l'écran de login. Trois occasions d'abandonner avant d'avoir
 * vu un seul cours. `db.auth.signUp()` existait depuis toujours et n'était appelé par
 * personne : du code mort en travers du funnel install→abonné.
 *
 * Ce que ce test verrouille MAINTENANT :
 *   1. l'écran `app/(auth)/signup.tsx` existe, parse, et appelle bien `db.auth.signUp` ;
 *   2. les deux portes d'entrée (dernier slide d'onboarding, login) y mènent EN INTERNE
 *      — plus aucune ouverture de navigateur sur le chemin heureux ;
 *   3. la question de sécurité est EXIGÉE (aucun email de réinitialisation n'existe :
 *      un compte sans elle est définitivement perdu) ;
 *   4. l'attribution pub part avec la requête d'inscription (c'était l'argument n°1
 *      pour garder l'inscription sur le web) ;
 *   5. les règles du serveur (longueur du mot de passe, captcha) sont LUES, pas recopiées ;
 *   6. tous les libellés affichés se résolvent dans les 13 langues ;
 *   7. le repli web reste vivant — il sert le jour où Turnstile est armé.
 *
 *   node scripts/test-signup-path.js            # exit 0 = vert
 *   node scripts/test-signup-path.js --offline  # saute la sonde réseau (§7)
 */
const fs = require('fs')
const path = require('path')
const https = require('https')

const ROOT = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8')

const SIGNUP_FILE = 'app/(auth)/signup.tsx'
const SIGNUP = fs.existsSync(path.join(ROOT, SIGNUP_FILE)) ? read(SIGNUP_FILE) : null
const ONBOARDING = read('app/(auth)/onboarding.tsx')
const LOGIN = read('app/(auth)/login.tsx')
const LINKS = read('lib/links.ts')
const I18N = read('lib/i18n.ts')
const API = read('lib/api-client.ts')

const LANGS = read('lib/langResolve.ts').match(/SUPPORTED_LANGS: Lang\[\] = \[([^\]]+)\]/)[1]
  .split(',').map(s => s.trim().replace(/'/g, ''))
// Chaque clé est déclarée 1 fois dans le type `T` + 1 fois par langue.
const EXPECTED_KEY_HITS = LANGS.length + 1

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

// ---- 0. L'écran d'inscription existe --------------------------------------------
check("l'app a un écran de création de compte (app/(auth)/signup.tsx)", SIGNUP !== null)
if (!SIGNUP) {
  console.log('\nSans cet écran, le reste du parcours n\'a pas de sens.')
  process.exit(1)
}

// ---- 1. Il crée VRAIMENT le compte ----------------------------------------------
check("signup : appelle db.auth.signUp (le code mort d'api-client est branché)",
  /db\.auth\.signUp\(/.test(SIGNUP))
check('signup : lit la config serveur avant d\'afficher ses règles',
  /db\.auth\.signupConfig\(/.test(SIGNUP))
check('api-client : signupConfig() existe et interroge /auth/signup-config',
  /signupConfig/.test(API) && /'\/auth\/signup-config'/.test(API))
check("api-client : signUp remonte le cadeau de bienvenue (il était jeté)",
  /welcome_gems/.test(API) && /course_gem_cost/.test(API))
check("signup : annonce le cadeau au nouvel inscrit (sinon il voit un catalogue verrouillé)",
  /t\.signupGiftTitle/.test(SIGNUP) && /t\.signupGiftBody/.test(SIGNUP))

// ---- 2. Les deux portes d'entrée mènent à l'écran, PAS au navigateur -------------
check("login : le CTA « créer un compte » pousse /(auth)/signup",
  /router\.push\('\/\(auth\)\/signup'\)/.test(LOGIN))
check("onboarding : le CTA du dernier slide mène à /(auth)/signup",
  /leaveOnboarding\('\/\(auth\)\/signup'\)/.test(ONBOARDING) && /onPress=\{openSignup\}/.test(ONBOARDING))
check('onboarding : le CTA est bien sur le DERNIER slide', /isLast \?/.test(ONBOARDING))
check("onboarding : la string onboardingCreateAccount est AFFICHÉE (plus morte)",
  /<Text style=\{s\.btnText\}>\{t\.onboardingCreateAccount\}<\/Text>/.test(ONBOARDING))

// LE point de régression : plus aucune éjection vers le navigateur pour s'inscrire.
// `signupUrl(...)` n'a plus qu'UN lieu légitime — le repli captcha DANS signup.tsx.
for (const [name, src] of [['onboarding', ONBOARDING], ['login', LOGIN]]) {
  check(`${name} : n'éjecte plus vers le signup web (signupUrl absent)`,
    !/signupUrl\(/.test(src) && !/SIGNUP_URL/.test(src))
}
check("login : n'ouvre le navigateur QUE pour le site vitrine (jamais pour s'inscrire)",
  !/openURL\([^)]*signup/i.test(LOGIN))

// ---- 3. Question de sécurité EXIGÉE ---------------------------------------------
// Aucun email transactionnel n'existe sur ce produit : sans question de sécurité,
// `forgot-password.tsx` n'a d'autre issue que « écrivez au support ». Le signup web,
// lui, la marque « optional » — et fabrique donc des comptes irrécupérables. Cet écran
// ne doit jamais retomber dans ce travers.
check('signup : la question de sécurité est obligatoire (refuse le formulaire sans elle)',
  /return t\.regValSecQ\b/.test(SIGNUP) && /return t\.signupAnswerRequired\b/.test(SIGNUP))
check('signup : la réponse de sécurité part au serveur',
  /security_question:/.test(SIGNUP) && /security_answer:/.test(SIGNUP))
check("signup : l'avertissement « seul moyen de récupérer le compte » est affiché",
  /t\.signupRecoveryTitle/.test(SIGNUP) && /t\.signupRecoveryBody/.test(SIGNUP))

// Le consentement affiché doit être CELUI de la page web — il porte la renonciation aux
// 14 jours de rétractation sur le contenu numérique livré immédiatement. Un signup in-app
// qui recueillerait un consentement plus maigre que le web créerait des comptes sur une
// base juridique différente.
check('signup : le consentement légal est complet (politiques + confidentialité + rétractation)',
  /t\.signupAcceptPrefix/.test(SIGNUP) && /t\.signupAcceptPolicies/.test(SIGNUP)
  && /t\.signupAcceptPrivacy/.test(SIGNUP) && /t\.signupAcceptSuffix/.test(SIGNUP)
  && /t\.signupAcceptRequired/.test(SIGNUP))
check('signup : les liens légaux restent INTERNES (/terms, /privacy — pas le navigateur)',
  /router\.push\('\/terms'\)/.test(SIGNUP) && /router\.push\('\/privacy'\)/.test(SIGNUP))
check('signup : réutilise le vocabulaire signup* déjà traduit (pas de clés parallèles)',
  /t\.signupTitle/.test(SIGNUP) && /t\.signupSubmit/.test(SIGNUP) && /t\.signupQuestions/.test(SIGNUP))

// ---- 4. L'attribution pub survit à la sortie du web ------------------------------
// C'était l'argument invoqué par lib/links.ts pour garder l'inscription sur le site.
// Elle voyage maintenant dans le corps de la requête (RegisterRequest.attribution).
check("signup : l'inscription porte son attribution (utm_source: 'app')",
  /attribution:\s*\{/.test(SIGNUP) && /utm_source:\s*'app'/.test(SIGNUP))
check('signup : la langue du compte part avec l\'inscription', /language:\s*lang/.test(SIGNUP))

// ---- 5. Les règles serveur ne sont pas recopiées ---------------------------------
// Une longueur minimale codée en dur dérive du serveur : le formulaire valide un mot de
// passe que /register refusera ensuite. On tolère UNE constante de repli, explicitement
// nommée, mais la valeur qui fait foi doit venir de signupConfig().
check('signup : la longueur mini du mot de passe vient du serveur (setMinPw)',
  /setMinPw\(cfg\.min_password_length\)/.test(SIGNUP))
check('signup : captcha armé → repli web, jamais un 403 dans la figure',
  /captchaRequired/.test(SIGNUP) && /fallbackToWeb/.test(SIGNUP) && /t\.signupWebRequired/.test(SIGNUP))

// ---- 6. Chaque libellé du parcours se résout dans les 13 langues ------------------
// i18n.ts déclare parfois plusieurs clés par ligne → on ancre sur un début de ligne ou
// un séparateur d'objet, jamais sur un simple espace.
const keyHits = key => (I18N.match(new RegExp(`(?:^|[{;,])\\s*${key}\\s*:`, 'gm')) || []).length

const usedKeys = new Set()
for (const src of [SIGNUP, ONBOARDING, LOGIN]) {
  for (const m of src.matchAll(/\bt\.([a-zA-Z0-9_]+)/g)) usedKeys.add(m[1])
}
// Les 6 slides sont lus dynamiquement (`t[`slide${n}Title`]`) : invisibles au regex `t.x`.
const slideKeys = []
for (let n = 1; n <= 6; n++) for (const f of ['Tag', 'Title', 'Subtitle', 'Body']) slideKeys.push(`slide${n}${f}`)

const missing = []
for (const key of [...usedKeys, ...slideKeys].sort()) {
  const hits = keyHits(key)
  if (hits !== EXPECTED_KEY_HITS) missing.push(`${key} (${hits}/${EXPECTED_KEY_HITS})`)
}
check(`i18n : les ${usedKeys.size + slideKeys.length} libellés du parcours existent dans les ${LANGS.length} langues`,
  missing.length === 0, missing.join(', '))

// Les deux libellés à trous doivent VRAIMENT porter leur trou, sinon `.replace()` est un
// no-op silencieux et l'utilisateur lit « 💎 {gems} gemmes offertes ».
for (const [key, token] of [['signupGiftTitle', '{gems}'], ['signupGiftBody', '{cost}']]) {
  const defs = I18N.match(new RegExp(`(?:^|[{;,])\\s*${key}\\s*:\\s*"([^"]*)"`, 'gm')) || []
  const withToken = defs.filter(d => d.includes(token)).length
  check(`i18n : ${key} porte le trou ${token} dans les ${LANGS.length} langues`,
    withToken === LANGS.length, `${withToken}/${LANGS.length}`)
}
check(`signup : les trous sont bien remplis (.replace)`,
  /\.replace\('\{gems\}'/.test(SIGNUP) && /\.replace\('\{cost\}'/.test(SIGNUP))

// ---- 7. Les écrans parsent, et leurs imports existent -----------------------------
// `tsc` ne tient pas dans la RAM de cette machine (~300 Mo libres). On vérifie les deux
// pannes qu'un test de chaînes ne verrait pas : un TSX qui ne parse pas, et un import
// qui pointe sur un fichier ou un symbole absent.
let parser = null
try { parser = require('@babel/parser') } catch { /* worktree sans node_modules */ }
if (!parser) {
  console.log("skip  parse TSX : @babel/parser absent (npm i) — la résolution d'imports, elle, tourne")
} else {
  for (const [name, file] of [
    ['signup', SIGNUP_FILE],
    ['onboarding', 'app/(auth)/onboarding.tsx'],
    ['login', 'app/(auth)/login.tsx'],
    ['links', 'lib/links.ts'],
  ]) {
    let ok = true, detail = ''
    try { parser.parse(read(file), { sourceType: 'module', plugins: ['typescript', 'jsx'] }) }
    catch (e) { ok = false; detail = e.message }
    check(`${name} : le fichier parse (TSX/TS valide)`, ok, detail)
  }
}

for (const [name, file, src] of [
  ['signup', SIGNUP_FILE, SIGNUP],
  ['onboarding', 'app/(auth)/onboarding.tsx', ONBOARDING],
  ['login', 'app/(auth)/login.tsx', LOGIN],
]) {
  let allResolved = true
  for (const m of src.matchAll(/import \{([^}]+)\} from '(\.\.?\/[^']+)'/g)) {
    const target = path.join(ROOT, path.dirname(file), m[2])
    const resolved = ['.ts', '.tsx', '.js', '/index.ts', '/index.tsx', ''].map(e => target + e).find(fs.existsSync)
    if (!resolved) { check(`${name} : import ${m[2]} résolu`, false, 'fichier introuvable'); allResolved = false; continue }
    const mod = fs.readFileSync(resolved, 'utf8')
    for (const raw of m[1].split(',')) {
      const sym = raw.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '').trim()
      if (!sym) continue
      const exported = new RegExp(`export (const|function|type|class|default)?\\s*\\{?[^\\n]*\\b${sym}\\b`).test(mod)
      if (!exported) { check(`${name} : ${m[2]} exporte bien « ${sym} »`, false); allResolved = false }
    }
  }
  check(`${name} : tous les symboles importés des modules locaux existent`, allResolved)
}

// Un import mort (Linking/Alert laissés derrière) n'est pas une panne, mais il ment sur
// ce que fait l'écran — et c'est précisément le mensonge qu'on vient de retirer.
for (const [name, src, sym] of [['onboarding', ONBOARDING, 'Linking']]) {
  const imported = new RegExp(`\\b${sym}\\b[^\\n]*from 'react-native'`).test(src)
  check(`${name} : plus d'import ${sym} mort (l'écran n'ouvre plus le navigateur)`, !imported)
}

// ---- 8. Source unique de l'URL, et le repli est vivant ----------------------------
const hardcoded = src => (src.match(/['"]https:\/\/(www\.)?marcusvance\.com[^'"]*['"]/g) || [])
for (const [name, src] of [['signup', SIGNUP], ['onboarding', ONBOARDING], ['login', LOGIN]]) {
  check(`${name} : aucune URL marcusvance en dur (importée de lib/links)`,
    hardcoded(src).length === 0, hardcoded(src).join(' '))
}
const SIGNUP_URL = LINKS.match(/SIGNUP_URL = '([^']+)'/)[1]
check('lib/links : SIGNUP_URL sur le domaine www (évite le 307)',
  SIGNUP_URL.startsWith('https://www.'), SIGNUP_URL)

if (process.argv.includes('--offline')) {
  console.log("skip  réseau : le repli web n'est pas sondé (--offline)")
  console.log(failed ? `\n${failed} échec(s)` : '\nParcours nouvel utilisateur : inscription DANS l\'app — OK')
  process.exit(failed ? 1 : 0)
}
https.get(SIGNUP_URL, { headers: { 'user-agent': 'marcus-app-test' } }, res => {
  check(`réseau : le repli ${SIGNUP_URL} répond 200 sans redirection`,
    res.statusCode === 200, `HTTP ${res.statusCode}${res.headers.location ? ` → ${res.headers.location}` : ''}`)
  let body = ''
  res.on('data', c => (body += c))
  res.on('end', () => {
    check('réseau : le repli est bien une page de création de compte',
      /sign ?-?up|create your .* account|inscription/i.test(body),
      (body.match(/<title>([^<]*)/) || [, '(sans titre)'])[1])
    console.log(failed ? `\n${failed} échec(s)` : '\nParcours nouvel utilisateur : inscription DANS l\'app — OK')
    process.exit(failed ? 1 : 0)
  })
}).on('error', e => {
  check('réseau : repli web joignable', false, e.message)
  process.exit(1)
})
