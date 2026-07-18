#!/usr/bin/env node
/**
 * test-i18n-parity.js — aucune langue ne sert une clé brute à un client qui paie.
 *
 * `lib/i18n.ts` déclare un type `T` puis 13 objets (`fr`, `en`, … `tr`) censés le remplir.
 * TypeScript le vérifierait — mais `tsc` sur le projet entier fait OOM sur la machine de dev
 * (cf. CLAUDE.md), donc personne ne le lance, donc personne ne voit qu'une clé manque. Une clé
 * absente s'affiche telle quelle à l'écran (`communityStarterQuestion`) dans cette langue-là.
 *
 * Ce test relit la SOURCE (aucun build, aucune dépendance) et exige deux invariants :
 *
 *   1. PARITÉ — chaque locale a exactement les clés de `T` : aucune manquante, aucune en trop
 *      (une clé en trop est une clé morte, ou une faute de frappe qui masque la vraie).
 *   2. USAGE — chaque clé lue par un composant (`tt.maCle`) existe dans `T`. Sinon le composant
 *      affiche `undefined` dans les 13 langues.
 *
 *   node scripts/test-i18n-parity.js        # exit 0 = vert
 */

const fs = require('fs')
const path = require('path')

const RACINE = path.join(__dirname, '..')
const I18N = path.join(RACINE, 'lib', 'i18n.ts')
// Les écrans dont on vérifie les clés lues. En ajouter un ne coûte qu'une ligne.
// `(auth)/login` et `(auth)/onboarding` sont là parce qu'ils ont RÉELLEMENT régressé :
// `createAccountWebHint` a été renommée `createAccountFreeHint` dans le type `T` et dans
// 6 locales, mais les deux écrans lisaient toujours l'ancien nom — ils affichaient donc
// `undefined` sous le bouton « Créer un compte », dans les 6 langues à jour.
const CONSOMMATEURS = [
  path.join(RACINE, 'components', 'CommunityStarter.tsx'),
  path.join(RACINE, 'components', 'LearningPath.tsx'),
  path.join(RACINE, 'app', '(tabs)', 'community.tsx'),
  path.join(RACINE, 'app', '(auth)', 'login.tsx'),
  path.join(RACINE, 'app', '(auth)', 'onboarding.tsx'),
]

/**
 * Les clés de PREMIER NIVEAU du littéral objet qui suit `depuis`.
 *
 * Un `JSON.parse` est exclu (ce n'est pas du JSON : commentaires, backticks, unions de types).
 * On scanne donc les caractères en suivant la profondeur d'accolades, en ignorant tout ce qui
 * est dans une chaîne (', ", `) ou un commentaire — c'est là que se cachent les accolades qui
 * fausseraient le compte (`{count}`, `// { … }`).
 */
function clesDeNiveau1(src, depuis, optionnelles = null) {
  const debut = src.indexOf('{', depuis)
  if (debut === -1) throw new Error(`aucun littéral objet après l'offset ${depuis}`)

  const cles = []
  let profondeur = 0
  let i = debut
  let citation = null // le délimiteur de chaîne courant, ou null
  let motCourant = ''
  let optionnelle = false // un `?` vu depuis le début du mot courant : `maCle?: string`

  for (; i < src.length; i++) {
    const c = src[i]

    if (citation) {
      if (c === '\\') { i++; continue }              // échappement : le caractère suivant est littéral
      if (c === citation) citation = null
      continue
    }
    if (c === '"' || c === "'" || c === '`') { citation = c; motCourant = ''; continue }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i === -1) break; continue }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; continue }

    if (c === '{' || c === '[') { profondeur++; motCourant = ''; continue }
    if (c === '}' || c === ']') {
      profondeur--
      motCourant = ''
      if (profondeur === 0) return cles                // fin du littéral
      continue
    }
    // Une clé de niveau 1 : l'identifiant qui précède un ':' alors qu'on est juste dans l'objet.
    if (profondeur === 1) {
      if (/[A-Za-z0-9_$]/.test(c)) { motCourant += c; continue }
      if (c === '?') { optionnelle = true; continue }   // `maCle?: string` — clé optionnelle de T
      if (c === ':' && motCourant) {
        cles.push(motCourant)
        if (optionnelle && optionnelles) optionnelles.add(motCourant)
        motCourant = ''
        optionnelle = false
        continue
      }
      if (c === ',' || c === ';' || /\s/.test(c)) { motCourant = ''; optionnelle = false; continue }
      motCourant = ''
      optionnelle = false
    }
  }
  throw new Error("littéral objet non refermé — la source est-elle valide ?")
}

function echoue(messages) {
  console.error(`✗ ${messages.length} défaut(s) de traduction :\n`)
  for (const m of messages) console.error(`  ${m}`)
  console.error('\nUne clé absente s\'affiche BRUTE à l\'écran, dans cette langue, en production.')
  process.exit(1)
}

function main() {
  const src = fs.readFileSync(I18N, 'utf8')

  const typeAt = src.search(/export\s+type\s+T\s*=\s*{/)
  if (typeAt === -1) throw new Error('type `T` introuvable dans lib/i18n.ts')
  const optionnelles = new Set()
  const attendues = new Set(clesDeNiveau1(src, typeAt, optionnelles))
  if (attendues.size < 50) throw new Error(`type T suspicieusement petit (${attendues.size} clés)`)

  // `export const TRANSLATIONS: Record<Lang, T> = { fr, en, … }` nomme les locales à vérifier.
  const mTrad = src.match(/export\s+const\s+TRANSLATIONS\s*:[^=]*=\s*{([^}]*)}/)
  if (!mTrad) throw new Error('TRANSLATIONS introuvable dans lib/i18n.ts')
  const locales = mTrad[1].split(',').map((s) => s.trim()).filter(Boolean)
  if (locales.length < 2) throw new Error(`TRANSLATIONS ne liste que ${locales.length} locale(s)`)

  const defauts = []

  for (const loc of locales) {
    const at = src.search(new RegExp(`\\bconst\\s+${loc}\\s*:\\s*T\\s*=\\s*{`))
    if (at === -1) { defauts.push(`locale « ${loc} » listée dans TRANSLATIONS mais jamais définie`); continue }
    const cles = new Set(clesDeNiveau1(src, at))

    // Une clé OPTIONNELLE de `T` peut légitimement manquer : ne la réclame pas.
    const manquantes = [...attendues].filter((k) => !cles.has(k) && !optionnelles.has(k))
    const en_trop = [...cles].filter((k) => !attendues.has(k))
    if (manquantes.length) defauts.push(`${loc} : ${manquantes.length} clé(s) MANQUANTE(s) → ${manquantes.slice(0, 8).join(', ')}`)
    if (en_trop.length) defauts.push(`${loc} : ${en_trop.length} clé(s) INCONNUE(s) de T → ${en_trop.slice(0, 8).join(', ')}`)
  }

  let lues = 0
  for (const f of CONSOMMATEURS) {
    if (!fs.existsSync(f)) continue
    const code = fs.readFileSync(f, 'utf8')
    // `tt.maCle` / `t.maCle` : la façon dont les écrans lisent une traduction.
    for (const m of code.matchAll(/\btt?\.([A-Za-z0-9_$]+)/g)) {
      lues++
      if (!attendues.has(m[1])) {
        defauts.push(`${path.basename(f)} lit « ${m[1] } », absente du type T → affichera undefined`)
      }
    }
  }

  if (defauts.length) echoue(defauts)
  console.log(`✓ ${locales.length} locales × ${attendues.size} clés : parité complète ; ` +
              `${lues} clé(s) lue(s) par les écrans, toutes déclarées.`)
}

// Importable (`require('./test-i18n-parity')`) pour outiller une réparation, sans relancer
// le test : c'est le MÊME parseur qui juge et qui liste, donc aucun désaccord possible.
module.exports = { clesDeNiveau1, I18N }

if (require.main === module) main()
