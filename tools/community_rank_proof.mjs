// Proof — [marcus][backend] Route /api/community/rank + fin de la panne avalée.
//
// Bug d'origine : la route /api/community/rank N'EXISTAIT PAS côté serveur, et le client
// avalait la panne dans un `catch {}` vide (api-client.getRank + community.tsx loadRank) →
// la carte de rang (progression = moteur de rétention) ne s'affichait JAMAIS, sans signal.
//
// Ce proof tourne HORS-LIGNE (pas de tsc/node_modules, pas de serveur lancé) : il lit les
// fichiers en TEXTE et vérifie que le chantier est bien posé aux DEUX bouts :
//   A) SERVEUR : la route GET /api/community/rank existe et renvoie le contrat attendu.
//   B) CLIENT  : api-client.getRank n'avale plus l'erreur ; loadRank journalise + passe en
//      état dégradé ; l'UI dégradée (rankError) est rendue (plus de catch vide silencieux).
// La preuve d'exécution « la route répond 200 » est portée par le test Python ciblé
// server/tests/test_community_rank.py (déclaré en 2e commande du .elise-proof.json).
//
// Sortie : exit 0 si tout passe, 1 sinon (rejouable par self_verify).
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')   // marcus-vance-network/
const OPT = join(ROOT, '..')                                       // /opt (server/ voisin)
const fails = []

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null)
// Retire commentaires JS pour ne raisonner que sur le code.
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

// ── A) SERVEUR : la route existe et renvoie le contrat ───────────────────────
const routerPath = join(OPT, 'server/app_routers/profiles_router.py')
const router = read(routerPath)
if (!router) {
  fails.push('server/app_routers/profiles_router.py introuvable')
} else {
  if (!/@router\.get\(\s*["']\/community\/rank["']\s*\)/.test(router)) {
    fails.push('route @router.get("/community/rank") absente du serveur')
  }
  if (!/def\s+get_community_rank\s*\(/.test(router)) {
    fails.push('handler get_community_rank absent')
  }
  // Le contrat lu par le client CommunityRank : ces clés doivent figurer dans la réponse.
  for (const k of ['"level"', '"level_key"', '"level_name"',
                   '"progress_to_next_pct"', '"next_requirements"', '"counts"']) {
    if (!router.includes(k)) fails.push(`clé de réponse ${k} absente de get_community_rank`)
  }
  // Métriques RÉELLES (pas de score arbitraire) : messages + likes reçus.
  if (!/FROM community_messages WHERE user_id/.test(router)) {
    fails.push('le rang ne compte pas les messages réels de l\'utilisateur')
  }
  if (!/community_likes/.test(router)) {
    fails.push('le rang ne compte pas les likes reçus réels')
  }
}

// ── B) CLIENT : plus de panne avalée en silence ──────────────────────────────
const apiPath = join(ROOT, 'lib/api-client.ts')
const api = read(apiPath)
if (!api) {
  fails.push('lib/api-client.ts introuvable')
} else {
  // Isole le corps de getRank(...) { ... }
  const m = api.match(/async getRank\s*\([^)]*\)\s*:[^{]*\{([\s\S]*?)\n\s{2}\}/)
  if (!m) {
    fails.push('méthode getRank introuvable dans api-client.ts')
  } else if (/catch\s*\{?\s*return\s+null/.test(strip(m[1]))) {
    fails.push('getRank avale encore l\'erreur (catch { return null }) au lieu de la propager')
  }
}

const commPath = join(ROOT, 'app/(tabs)/community.tsx')
const comm = read(commPath)
if (!comm) {
  fails.push('app/(tabs)/community.tsx introuvable')
} else {
  const code = strip(comm)
  // 1) loadRank ne doit plus avoir un catch VIDE : il journalise.
  const lr = code.match(/const loadRank\s*=\s*useCallback\(async\s*\(\)\s*=>\s*\{([\s\S]*?)\},\s*\[\]\)/)
  if (!lr) {
    fails.push('loadRank introuvable dans community.tsx')
  } else {
    const body = lr[1]
    if (!/console\.(warn|error)\s*\(/.test(body)) {
      fails.push('loadRank n\'écrit AUCUN journal en cas de panne (catch silencieux)')
    }
    if (!/setRankError\s*\(\s*true\s*\)/.test(body)) {
      fails.push('loadRank ne passe pas en état dégradé (setRankError(true)) en cas de panne')
    }
  }
  // 2) un état dégradé VISIBLE existe (rendu conditionné par rankError).
  if (!/rankError/.test(code)) {
    fails.push('aucun état rankError : la panne resterait invisible pour l\'utilisateur')
  }
}

if (fails.length) {
  console.error('ÉCHEC PROOF /api/community/rank :')
  for (const f of fails) console.error('  - ' + f)
  process.exit(1)
}
console.log('OK — route /api/community/rank posée (serveur), getRank ne masque plus la panne, ' +
            'loadRank journalise + état dégradé rankError rendu. Le 200 est prouvé par le test Python ciblé.')
