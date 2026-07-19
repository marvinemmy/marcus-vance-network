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
 *   3. PARITÉ RÉELLE — chaque clé servie par `en` est servie par les 12 autres. L'invariant 1
 *      ne suffisait PAS : il exempte les clés `optionnelles` de `T` (`maCle?: string`), et c'est
 *      exactement par là que le trou est passé. Les 7 clés du parcours et des défis quotidiens
 *      (`pathContinueTitle`, `dcAllDone`, …) étaient les 7 SEULES optionnelles du type, donc
 *      absentes de 11 locales sur 13 — et ce test restait vert. `en` est le référentiel : il est
 *      la langue de rédaction, la seule dont on sait qu'elle est complète par construction.
 *   4. AUCUN REPLI EN DUR — `tt.maCle || 'Texte'` avec du texte traduisible est interdit. Ce
 *      motif ne « protège » de rien : il substitue silencieusement UNE langue aux 12 autres.
 *      Le cas réel : `tt.rankUnavailable || 'Progression indisponible…'` affichait du FRANÇAIS
 *      aux 11 locales qui n'avaient pas la clé — sans jamais rien casser, donc sans jamais
 *      alerter personne. Un repli neutre (`'+{{n}}'`, `'{{n}}h'`) reste toléré.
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

/** Tous les `.ts`/`.tsx` d'un dossier, récursivement. `node_modules` exclu. */
function sources(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) sources(p, acc)
    else if (/\.tsx?$/.test(e.name)) acc.push(p)
  }
  return acc
}

// `t.maCle || 'Texte'` / `tt.maCle ?? "Texte"` — le repli d'affichage d'une traduction.
const REPLI = /\b(tt?|T)\.([A-Za-z0-9_$]+)\s*(\|\||\?\?)\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`{]*`)/g
const LETTRE = /\p{L}/gu

/**
 * Ce littéral de repli est-il de la LANGUE NATURELLE (donc interdit) ?
 *
 * Seuil : plus de 3 lettres une fois les placeholders `{{…}}` retirés. Il laisse passer les
 * replis structurels (`'+{{n}}'`, `'{{n}}h'`, `'{{n}} min'`) et arrête les phrases (`'Cours
 * suivant'`, `'Progression indisponible…'`). Un seuil plus bas condamnerait `'min'` ; c'est le
 * compromis assumé, et il est du bon côté : ce qui échappe au filtre tient en 3 lettres, donc
 * ne peut pas être une phrase d'interface.
 */
function estLangueNaturelle(litteral) {
  const txt = litteral.slice(1, -1).replace(/\{\{[^}]*\}\}/g, '')
  return (txt.match(LETTRE) || []).length > 3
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

  // Invariant 3 : `en` est le référentiel. On le lit AVANT la boucle pour comparer chaque
  // locale à ce qui est réellement servi, et non au type (dont l'optionnalité est le trou).
  const enAt = src.search(/\bconst\s+en\s*:\s*T\s*=\s*{/)
  if (enAt === -1) throw new Error('locale de référence `en` introuvable dans lib/i18n.ts')
  const clesEn = new Set(clesDeNiveau1(src, enAt))
  if (clesEn.size < 50) throw new Error(`locale en suspicieusement petite (${clesEn.size} clés)`)

  for (const loc of locales) {
    const at = src.search(new RegExp(`\\bconst\\s+${loc}\\s*:\\s*T\\s*=\\s*{`))
    if (at === -1) { defauts.push(`locale « ${loc} » listée dans TRANSLATIONS mais jamais définie`); continue }
    const cles = new Set(clesDeNiveau1(src, at))

    // Une clé OPTIONNELLE de `T` peut légitimement manquer : ne la réclame pas.
    const manquantes = [...attendues].filter((k) => !cles.has(k) && !optionnelles.has(k))
    const en_trop = [...cles].filter((k) => !attendues.has(k))
    if (manquantes.length) defauts.push(`${loc} : ${manquantes.length} clé(s) MANQUANTE(s) → ${manquantes.slice(0, 8).join(', ')}`)
    if (en_trop.length) defauts.push(`${loc} : ${en_trop.length} clé(s) INCONNUE(s) de T → ${en_trop.slice(0, 8).join(', ')}`)

    // Invariant 3 — indépendant de l'optionnalité de `T` : ce que `en` sert, tous le servent.
    if (loc !== 'en') {
      const absentes = [...clesEn].filter((k) => !cles.has(k))
      if (absentes.length) {
        defauts.push(`${loc} : ${absentes.length} clé(s) servie(s) par « en » mais PAS par « ${loc} » ` +
                     `→ ${absentes.slice(0, 8).join(', ')}`)
      }
    }
  }

  // Invariant 4 — aucun repli en dur d'une langue naturelle dans l'UI.
  let replisTolerés = 0
  for (const f of [...sources(path.join(RACINE, 'app')), ...sources(path.join(RACINE, 'components'))]) {
    const code = fs.readFileSync(f, 'utf8')
    for (const m of code.matchAll(REPLI)) {
      const [, , cle, op, litteral] = m
      if (!estLangueNaturelle(litteral)) { replisTolerés++; continue }
      const ligne = code.slice(0, m.index).split('\n').length
      defauts.push(
        `${path.relative(RACINE, f)}:${ligne} — repli EN DUR « ${cle} ${op} ${litteral} » : ` +
        `si la clé manque, les 12 autres langues affichent CE texte-là. Servir la clé partout, ` +
        `puis retirer le repli.`)
    }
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
  console.log(`✓ ${locales.length} locales × ${attendues.size} clés : parité complète ` +
              `(dont ${clesEn.size} servies par « en », présentes partout) ; ` +
              `${lues} clé(s) lue(s) par les écrans, toutes déclarées ; ` +
              `0 repli en dur (${replisTolerés} repli(s) neutre(s) toléré(s)).`)
}

// Importable (`require('./test-i18n-parity')`) pour outiller une réparation, sans relancer
// le test : c'est le MÊME parseur qui juge et qui liste, donc aucun désaccord possible.
module.exports = { clesDeNiveau1, I18N }

if (require.main === module) main()
