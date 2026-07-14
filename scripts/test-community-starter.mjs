/**
 * Salon vide — l'amorce, côté app.
 *
 * Ce que l'écran Communauté faisait au 2026-07-14 : quand un salon n'avait aucun message,
 * il affichait un `EmptyState` générique (« pas encore de message ») — un cul-de-sac. Le
 * composant `CommunityStarter` existait pourtant déjà, mais il ne se montrait que si le
 * backend servait `/api/community/starter`… route qui N'EXISTAIT PAS. Elle existe
 * désormais et renvoie, EN PLUS, un ACCUEIL : à quoi sert ce salon, et l'invitation
 * explicite à poster le premier message.
 *
 * Ces contrôles verrouillent le côté app du correctif :
 *   1. l'accueil du serveur est bien AFFICHÉ (sinon la route servirait dans le vide) ;
 *   2. il est OPTIONNEL — un backend qui ne le sert pas ne doit pas casser l'amorce ;
 *   3. le texte reste du CONTENU SERVEUR : aucun accueil codé en dur dans l'APK, sinon le
 *      corriger imposerait de republier l'app ;
 *   4. l'écran n'affiche l'amorce que si le salon est réellement vide, et une amorce
 *      indisponible retombe sur l'état vide générique au lieu d'un écran d'erreur ;
 *   5. l'amorce ne publie JAMAIS à la place du membre (elle remplit le composer).
 *
 * Les tests lisent le TEXTE des fichiers (pas de tsc, pas de node_modules : le projet
 * entier sature la RAM de la machine de dev).
 *
 *   node scripts/test-community-starter.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failures = 0
const check = (name, cond, detail = '') => {
  if (cond) return console.log(`  ok   ${name}`)
  failures++
  console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`)
}

const starter = read('components/CommunityStarter.tsx')
const screen = read('app/(tabs)/community.tsx')
const client = read('lib/api-client.ts')

console.log('\nSalon vide — amorce et accueil\n')

// ── 1. L'accueil servi par le serveur est affiché ────────────────────────────────
check('1. le composant lit `welcome` dans l\'amorce', /const \{ welcome[,\s}]/.test(starter))
check('1. le titre et le corps de l\'accueil sont rendus',
  /\{welcome\.title\}/.test(starter) && /\{welcome\.body\}/.test(starter))

// ── 2. Un backend sans accueil ne casse pas l'amorce ─────────────────────────────
check('2. la carte d\'accueil est conditionnée à sa présence',
  /welcome\?\.body \? \(/.test(starter),
  'rendu inconditionnel : un backend sans `welcome` afficherait une carte vide')
check('2. le contrat TS déclare `welcome` optionnel',
  /welcome\?: \{ title: string; body: string \}/.test(client))

// ── 3. Aucun texte d'accueil codé en dur dans l'APK ──────────────────────────────
// Le but d'un accueil SERVEUR est de pouvoir corriger le texte sans republier l'app.
// Un repli i18n local le figerait dans le binaire — et divergerait en silence.
check('3. l\'accueil ne vient pas d\'une clé i18n locale',
  !/communityWelcome|welcomeFallback|tt\.communityStarterWelcome/.test(starter))

// ── 4. L'amorce ne s'affiche QUE sur un salon vide, et sait s'effacer ────────────
check('4. l\'écran demande l\'amorce en même temps que les messages',
  /Promise\.all\(\[[\s\S]*communityApi\.getMessages\([\s\S]*communityApi\.getStarter\(/.test(screen))
check('4. l\'amorce n\'est rendue que si le salon n\'a aucun message',
  /messages\.length === 0 \? \(/.test(screen) && /starter \? \(/.test(screen))
check('4. une amorce indisponible retombe sur l\'état vide (pas sur une erreur)',
  /catch \{ return null \}/.test(client.slice(client.indexOf('async getStarter'))),
  '`getStarter` doit renvoyer null au lieu de jeter')
check('4. changer de salon jette l\'amorce du salon précédent',
  /setStarter\(null\)/.test(screen))

// ── 5. On ne publie jamais à la place du membre ──────────────────────────────────
check('5. une suggestion remplit le composer, elle ne poste pas',
  /onPress=\{\(\) => onPickMessage\(text\)\}/.test(starter) && !/postMessage/.test(starter))

// ── 6. La présence reste honnête ─────────────────────────────────────────────────
// Le serveur AVOUE la solitude (`alone`) plutôt que de gonfler un compteur ; l'app doit
// afficher cet aveu, pas le masquer derrière des avatars fantômes.
check('6. le cas « seul dans le salon » a son propre rendu', /presence\.alone \? \(/.test(starter))

console.log(failures === 0 ? '\nTous les invariants tiennent.\n' : `\n${failures} invariant(s) cassé(s).\n`)
process.exit(failures === 0 ? 0 : 1)
