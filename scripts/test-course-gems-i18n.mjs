// Garde anti-régression — « la voie GEMMES du détail cours est traduite dans TOUTES les langues ».
//
// Chantier prouvé (2026-07-17) : l'écran de détail `app/course/[slug].tsx` propose de débloquer
// un cours avec des gemmes (l'unique monnaie achetable). Ses deux libellés — `pdUnlockGems`
// (« 💎 Débloquer ({{cost}} 💎) — solde {{balance}} 💎 ») et `pdBuyGems` (« 💎 Acheter des gems »)
// — ont été ajoutés au TYPE `Translations` ET aux 13 dictionnaires de langue de `lib/i18n.ts`.
//
// Le risque réel couvert : une clé i18n déclarée dans le type mais ABSENTE d'une langue rend
// `t.pdUnlockGems` == undefined à l'exécution → le bouton affiche « undefined » (ou plante le
// `.replace()`), et l'acheteur de gemmes retombe dans le cul-de-sac « argent dépensé, cours
// verrouillé ». Ce test échoue si l'une des deux clés manque d'une langue, si les gabarits
// {{cost}}/{{balance}} sautent, ou si l'écran cesse de câbler ces libellés.
//
// Volontairement SANS dépendance (pas de @babel/parser) : parsing texte pur, exécutable par
// `node scripts/test-course-gems-i18n.mjs` depuis la racine du dépôt, deps non installées incluses.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const i18n = readFileSync(join(ROOT, 'lib', 'i18n.ts'), 'utf8')
const detail = readFileSync(join(ROOT, 'app', 'course', '[slug].tsx'), 'utf8')

const failures = []
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

// Compte les lignes-VALEUR d'une clé (`  cle: '...'`), en excluant la déclaration de type (`  cle: string`).
function valueLines(src, key) {
  const re = new RegExp(`^\\s*${key}:\\s*['\`]`, 'm')
  return src.split('\n').filter(l => re.test(l))
}
// Nombre de dictionnaires de langue : compte les déclarations `const xx: T = {`.
// (On n'ancre PAS sur une clé-valeur : plusieurs clés courtes peuvent être packées sur
//  une même ligne — ex. `aboutLabel: '…', nowLabel: '…', gemsInsufficient: '…'` — auquel cas
//  un `^\s*cle:` ne les voit pas. La déclaration de dico, elle, est toujours en tête de ligne.)
const langCount = (i18n.match(/^const [a-z]+: T = \{/gm) || []).length
check('i18n : nombre de langues détecté (dicos const xx: T = {)', langCount >= 13, `${langCount} langues`)

for (const key of ['pdUnlockGems', 'pdBuyGems']) {
  const vals = valueLines(i18n, key)
  check(`i18n : ${key} présent dans TOUTES les langues (parité)`, vals.length === langCount, `${vals.length}/${langCount}`)
  // Déclaré dans le type Translations (sinon TS ne connaît pas la clé).
  check(`i18n : ${key} déclaré dans le type Translations`, new RegExp(`^\\s*${key}:\\s*string`, 'm').test(i18n))
}

// Le gabarit paramétré doit garder ses deux jetons dans CHAQUE langue (le .tsx fait deux .replace()).
const unlockVals = valueLines(i18n, 'pdUnlockGems')
const missingTokens = unlockVals.filter(l => !(l.includes('{{cost}}') && l.includes('{{balance}}')))
check('i18n : pdUnlockGems garde {{cost}} et {{balance}} dans chaque langue', missingTokens.length === 0,
  missingTokens.length ? `${missingTokens.length} langue(s) sans jeton` : '')

// L'écran de détail câble RÉELLEMENT ces libellés (sinon la traduction est morte).
check("détail : câble t.pdUnlockGems avec .replace({{cost}}) et .replace({{balance}})",
  /t\.pdUnlockGems\s*\.replace\(\s*['`]\{\{cost\}\}['`]/.test(detail) &&
  detail.includes("t.pdUnlockGems") && detail.includes("'{{balance}}'"))
check('détail : câble t.pdBuyGems (renvoi boutique)', detail.includes('t.pdBuyGems'))

// Cohérence coût : le bouton gemmes lit GEMS_COST.course (source unique), pas un nombre en dur.
check('détail : coût gemmes = GEMS_COST.course (source unique)', /GEMS_COST\.course/.test(detail))

console.log()
if (failures.length) {
  console.log(`❌ ${failures.length} échec(s) : ${failures.join(', ')}`)
  process.exit(1)
}
console.log('✅ Voie gemmes du détail cours : traduite dans toutes les langues et câblée.')
