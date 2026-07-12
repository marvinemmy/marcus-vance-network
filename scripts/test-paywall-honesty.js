#!/usr/bin/env node
/**
 * test-paywall-honesty.js — le paywall coaching ne promet que ce que le serveur livre.
 *
 * Le produit coaching est un CHAT réactif (server/app_routers/profiles_router.py :
 * `/coach/chat` répond quand on lui écrit). Il n'existe AUCUN mécanisme proactif
 * hebdomadaire : pas de tâche planifiée, pas de push « point de la semaine ». Or le
 * paywall (app/(tabs)/coaching.tsx → LockedScreen) affichait dans les 13 langues une
 * feature « Suivi de progression hebdomadaire / Un point chaque semaine » et un plan
 * « ... · suivi hebdomadaire · ... ». Promesse non tenue = déception, remboursements,
 * risque de plainte trompeuse.
 *
 * De même, `_persona_prefix` + COACH_SYSTEM n'injectent que le PROFIL d'onboarding
 * (coach_profile) et un échantillon du CATALOGUE — pas l'activité/l'historique de cours
 * de l'utilisateur. « Il connaît ton historique de cours et d'activité » était donc faux.
 *
 * Ce test relit la SOURCE i18n (aucun build) et exige que les libellés de FEATURE et de
 * PLAN du paywall ne contiennent, dans AUCUNE langue, le vocabulaire « hebdomadaire ».
 *
 *   node scripts/test-paywall-honesty.js        # exit 0 = vert
 */

const fs = require('fs')
const path = require('path')

const I18N = path.join(__dirname, '..', 'lib', 'i18n.ts')

// Les clés du paywall dont la promesse doit rester alignée sur un chat réactif.
// `coachLockSub` est le sous-titre du hero : il promettait « il t'accompagne semaine
// après semaine / week after week » dans les 13 langues alors que le coach est purement
// réactif — la promesse hebdo fuyait par cette clé, non surveillée jusqu'ici.
const CLES_SURVEILLEES = ['coachLockSub', 'coachFeat2Title', 'coachFeat2Desc', 'coachPlanDesc']

// « Hebdomadaire » dans les 13 langues servies (fr en es it pt ru de zh hi ar id ja tr).
// Une seule occurrence sur une clé surveillée = promesse d'un suivi planifié inexistant.
const TOKENS_INTERDITS = [
  'hebdomadaire', 'weekly', 'semanal', 'settimanale', 'settimana',
  'еженедельн', 'wöchentlich', 'wochentlich',
  '每周', '週次', '週間', 'साप्ताहिक', 'أسبوعي', 'mingguan', 'haftalık', 'haftalik',
]

function main() {
  const src = fs.readFileSync(I18N, 'utf8')
  const lignes = src.split('\n')
  const defauts = []

  lignes.forEach((ligne, i) => {
    const cle = CLES_SURVEILLEES.find((k) => ligne.trimStart().startsWith(k + ':'))
    if (!cle) return
    const bas = ligne.toLowerCase()
    for (const tok of TOKENS_INTERDITS) {
      if (bas.includes(tok.toLowerCase())) {
        defauts.push(`L.${i + 1} ${cle} promet un suivi « ${tok} » → le serveur n'a aucun mécanisme hebdomadaire : ${ligne.trim()}`)
      }
    }
  })

  // Garde-fou : si les clés ont disparu (renommage), on ne veut pas d'un test qui passe à vide.
  const vues = lignes.filter((l) => CLES_SURVEILLEES.some((k) => l.trimStart().startsWith(k + ':'))).length
  if (vues < CLES_SURVEILLEES.length) {
    console.error(`✗ clés paywall introuvables (${vues} vues, ${CLES_SURVEILLEES.length} attendues au minimum) — i18n renommé ?`)
    process.exit(1)
  }

  if (defauts.length) {
    console.error(`✗ ${defauts.length} promesse(s) non tenue(s) sur le paywall coaching :\n`)
    for (const d of defauts) console.error(`  ${d}`)
    console.error('\nLe coaching est un chat réactif : ne promets pas de « point hebdomadaire ».')
    process.exit(1)
  }

  console.log(`✓ ${vues} libellé(s) paywall surveillés : aucune promesse de suivi hebdomadaire dans les 13 langues.`)
}

main()
