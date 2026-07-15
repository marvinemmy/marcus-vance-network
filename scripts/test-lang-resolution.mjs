/**
 * Vérifie la règle de langue partagée par le pre-login et le post-login.
 *
 * Le scénario qui a motivé ce test : appareil en anglais → onboarding et écran de
 * connexion en anglais, puis bascule en français dès la connexion, parce que le compte
 * naissait avec `language='fr'` en base.
 *
 * Lancement :  node scripts/test-lang-resolution.mjs
 * (compile `lib/langResolve.ts` seul — `tsc` sur le projet entier sature la RAM.)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = mkdtempSync(join(tmpdir(), 'lang-resolve-'))

const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
execFileSync(process.execPath, [
  tsc, join(ROOT, 'lib', 'langResolve.ts'),
  '--ignoreConfig', '--outDir', OUT,
  '--module', 'es2022', '--target', 'es2020', '--moduleResolution', 'bundler',
], { stdio: 'inherit' })

const { resolveBootLang, resolveLoginLang, normalizeLang, pickDeviceLang } =
  await import(pathToFileURL(join(OUT, 'langResolve.js')).href)

let failures = 0
function check(name, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) return console.log(`  ok   ${name}`)
  failures++
  console.log(`  FAIL ${name}\n       attendu ${e}\n       obtenu  ${a}`)
}

/** Rejoue le parcours complet d'un utilisateur : démarrage puis connexion. */
function journey({ device, storedLang = null, storedSource = null, pendingPush = false, accountLang = null }) {
  const boot = resolveBootLang({ storedLang, storedSource, deviceCandidates: device })
  const login = resolveLoginLang({ currentLang: boot.lang, pendingPush, accountLang })
  return { preLogin: boot.lang, postLogin: login.lang, pushToAccount: login.pushToAccount }
}

console.log('\nnormalisation des locales')
check('fr_FR (Android)', normalizeLang('fr_FR'), 'fr')
check('en-GB (iOS/web)', normalizeLang('en-GB'), 'en')
check('PT-br (casse mixte)', normalizeLang('PT-br'), 'pt')
check('sv-SE non supportée', normalizeLang('sv-SE'), null)
check('vide', normalizeLang(''), null)
check('undefined', normalizeLang(undefined), null)
check('1re locale supportée gagne', pickDeviceLang(['sv-SE', 'de-AT', 'fr']), 'de')
check('aucune supportée', pickDeviceLang(['sv-SE', 'nb-NO']), null)

console.log('\nnouvel utilisateur — la langue ne doit PAS changer à la connexion')
check('appareil EN, compte neuf',
  journey({ device: ['en_GB'] }),
  { preLogin: 'en', postLogin: 'en', pushToAccount: 'en' })
check('appareil FR, compte neuf',
  journey({ device: ['fr_FR'] }),
  { preLogin: 'fr', postLogin: 'fr', pushToAccount: 'fr' })
check('appareil ES, compte neuf',
  journey({ device: ['es_ES'] }),
  { preLogin: 'es', postLogin: 'es', pushToAccount: 'es' })
check('appareil non supporté → défaut EN de bout en bout',
  journey({ device: ['sv_SE'] }),
  { preLogin: 'en', postLogin: 'en', pushToAccount: 'en' })
check('aucune locale lisible → défaut EN',
  journey({ device: [] }),
  { preLogin: 'en', postLogin: 'en', pushToAccount: 'en' })

console.log('\nrégression : Intl ment sous Hermes (en-US en dernier recours)')
check('natif FR prime sur Intl en-US',
  journey({ device: ['fr_FR', 'en-US'] }),
  { preLogin: 'fr', postLogin: 'fr', pushToAccount: 'fr' })
check('natif muet → Intl en-US, et le compte suit (plus de bascule vers fr)',
  journey({ device: [null, 'en-US'] }),
  { preLogin: 'en', postLogin: 'en', pushToAccount: 'en' })

console.log('\ncompte existant — la langue du compte fait autorité')
check('appareil EN, compte FR (utilisateur a choisi fr ailleurs)',
  journey({ device: ['en_GB'], accountLang: 'fr' }),
  { preLogin: 'en', postLogin: 'fr', pushToAccount: null })
check('appareil FR, compte DE',
  journey({ device: ['fr_FR'], accountLang: 'de' }),
  { preLogin: 'fr', postLogin: 'de', pushToAccount: null })
check('compte stocké en locale longue',
  journey({ device: ['fr_FR'], accountLang: 'en-GB' }),
  { preLogin: 'fr', postLogin: 'en', pushToAccount: null })
check('compte vide traité comme non défini',
  journey({ device: ['it_IT'], accountLang: '' }),
  { preLogin: 'it', postLogin: 'it', pushToAccount: 'it' })

console.log('\nchoix explicite de l\'utilisateur')
check('choix ES au démarrage prime sur appareil EN',
  resolveBootLang({ storedLang: 'es', storedSource: 'user', deviceCandidates: ['en_GB'] }),
  { lang: 'es', source: 'user' })
check('langue auto persistée ne prime PAS sur l\'appareil',
  resolveBootLang({ storedLang: 'en', storedSource: 'auto', deviceCandidates: ['fr_FR'] }),
  { lang: 'fr', source: 'auto' })
check('cache utilisé si l\'appareil ne rapporte rien',
  resolveBootLang({ storedLang: 'de', storedSource: 'auto', deviceCandidates: [] }),
  { lang: 'de', source: 'auto' })
check('choix ES avant login → poussé sur le compte, écrase le compte FR',
  journey({ device: ['en_GB'], storedLang: 'es', storedSource: 'user', pendingPush: true, accountLang: 'fr' }),
  { preLogin: 'es', postLogin: 'es', pushToAccount: 'es' })
check('choix déjà synchronisé → aucun PATCH inutile',
  resolveLoginLang({ currentLang: 'es', pendingPush: true, accountLang: 'es' }),
  { lang: 'es', pushToAccount: null, clearPending: true })
check('choix en attente sur compte neuf',
  resolveLoginLang({ currentLang: 'ja', pendingPush: true, accountLang: null }),
  { lang: 'ja', pushToAccount: 'ja', clearPending: true })

rmSync(OUT, { recursive: true, force: true })
console.log(failures === 0 ? '\nTous les tests passent.' : `\n${failures} test(s) en échec.`)
process.exit(failures === 0 ? 0 : 1)
