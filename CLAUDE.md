# Projet Marcus — CLAUDE.md (règles + contexte)

> **AU DÉMARRAGE DE CHAQUE SESSION** : lis CE fichier, `AUTONOMOUS-MANDATE.md` (mon prompt-moteur)
> ET `PROGRESS.md` (racine du repo).
> **À LA FIN DE CHAQUE JALON** : mets à jour `PROGRESS.md` (fait / en cours / à faire /
> décisions / bugs connus). Ne recommence JAMAIS une analyse déjà consignée dans PROGRESS.md.
> **BOUCLE DE TRAVAIL** : suis `AUTONOMOUS-MANDATE.md` — travaille en continu, sans interruption,
> vérifie bout-en-bout, challenge-toi, innove (Marcus + Élise = 50 ans en avance).

@AGENTS.md

## 0. Objectif business

Rendre le **funnel opérationnel** pour générer du revenu :
**site (marcusvance.com) → ADS → download de l'app → app installée → cours (LMS)**.
Marque **Marcus Vance** (persona virtuel, augmenté IA — cohérence FTC/juridique) /
société **Lucky North Star LLC**. Chaque app installée = un **nœud d'un réseau P2P**.
**Élise** = assistant conversationnel interne qui pilote le réseau + les opérations.

## 1. Règles de travail (NON négociables)

1. **AUTONOMIE** : décide seul de tout ce qui se détermine en lisant le code, en testant,
   ou par défaut raisonnable. Ne pose PAS une question dont la réponse est dans le repo.
2. **Interdit de dire « je suis bloqué » sans preuve** : avant toute escalade → (a) avoir lu
   le code concerné, (b) tenté ≥ 3 approches, (c) testé. Si escalade : propose une solution +
   explique précisément pourquoi tu as besoin de Marvin.
3. **TU fais le travail toi-même** (écrire le code, lancer les builds, ADB, tests). Aucune
   tâche technique déléguée à Marvin.
4. **Definition of Done** : une tâche n'est finie qu'après **vérif bout-en-bout** (build qui
   passe + fonctionnalité testée sur device/prod). Jamais « fini » quand le code est juste écrit.
5. **Une chose à la fois.** Termine et vérifie un jalon avant le suivant.

### Escalader à Marvin AVANT d'agir UNIQUEMENT pour :
dépenser de l'argent · publier en public / app store · envoyer des mails à de vrais users ·
action destructive/irréversible (suppression de données, force-push, reset) · modifier des
credentials ou toucher à de vraies données utilisateurs · choix business/juridique engageant
(prix, promesses). **Pour tout le reste : décide et avance.**

## 2. Carte des repos (l'écosystème s'étend sur plusieurs repos git)

- **`C:\Users\User\marcus\app`** — CE repo. App mobile **Marcus** (Expo SDK 56 / RN 0.85, New
  Arch/Fabric, edge-to-edge imposé). Package `com.marcusvance.app`. Cible du download, nœud P2P,
  client LMS. Remote : `github.com/marvinemmy/marcus-vance-network`. Branche de build :
  `ci/android-build-light`.
- **`C:\Users\User\Desktop\centurion-next`** — **Site** marcusvance.com (Next.js 16, déployé
  **Vercel** via `vercel deploy --prod`, PAS d'auto-build GitHub). Début du funnel + page download.
- **`C:\Users\User\elise\server`** — **Backend** FastAPI (`mobile_server:app`). LMS (cours/leçons/
  quiz), auth, crédits P2P, emails. DB SQLite. Déploiement = **scp sur VPS Hostinger** + restart
  service (Render est MORT ; pas de git→Render). API prod = `api.marcusvance.com`.
- **`C:\Users\User\elise\elise_core`** — **Élise** (cerveau) : agent/perception/connecteurs.
  Cerveau déployé sur VPS = `elise.marcusvance.com` (service `elise-brain`, code via scp).
- **`C:\Users\User\elise_mobile_build`** — app **Élise** RN (`com.elisemobile`, RN 0.75, pas de
  gel edge-to-edge). Remote `github.com/marvinemmy/elise-mobile`, build `on: push` (workflow OK).

## 3. Build / signature / install de l'app Marcus (recette VALIDÉE)

- **Le laptop ne peut PAS builder** (RAM ~3.7 Go, OOM). Build = **GitHub Actions**.
- Workflow : `build-android.yml` (`workflow_dispatch`). Il fait `expo prebuild` + `assembleRelease`.
  ⚠️ Il produit un APK **NON signé** (`app-release-unsigned.apk`) — l'injection de signing du
  workflow ne matche pas le build.gradle généré. L'étape artifact a été corrigée pour globber
  `*.apk`. L'étape « Upload Render » échoue toujours (Render mort) → le job est marqué `failure`
  MAIS **l'artifact APK est bien produit** (ignorer ce failure).
- **Déclencher** : `POST .../actions/workflows/build-android.yml/dispatches {"ref":"ci/android-build-light"}`
  avec le **PAT du coffre** `github_pat_elisepush` (scopes `repo`+`workflow` ; récupérer via
  `perception.coffre.valeur('cles_api','github_pat_elisepush')`).
- **Signer en local** : `zipalign` + `apksigner` (build-tools 35.0.0) avec `~/.android/debug.keystore`
  (alias `androiddebugkey`, pass `android`). Puis `adb install` (uninstall d'abord si signature diffère).
- **ADB** : `adb.exe` sous `%LOCALAPPDATA%\Android\Sdk\platform-tools`. Device = Oukitel WP28 (`-t 1`).
  ⚠️ **FLAG_SECURE actif** → `screencap` renvoie du NOIR. Lire l'écran via **uiautomator dump**
  (sauf pendant une animation → « could not get idle state »). Diagnostic gel = CPU du thread
  `mqt_v_js` (`top -H`) + logcat (`console.log` PAS strippé en release, pas de babel.config).

## 4. Faits techniques établis (ne pas re-découvrir)

- **Gel de boot de l'app (résolu 05/07)** : causé par (1) expo-updates natif ENABLED=true qui
  bouclait, (2) `<StatusBar>` runtime en edge-to-edge, et surtout (3) l'effet de **navigation
  impérative** (`router.replace`) qui tirait pendant le splash (avant montage du `<Stack>`) →
  **remontage infini de RootLayout ~60/s** → JS 100%. Fix : garde de l'effet nav alignée sur le
  rendu (`state==='loading' || !minElapsed → return`). Voir `app/_layout.tsx`.
- **Élise (app)** : RN 0.75 → PAS de gel edge-to-edge. Connecteurs (Email/Drive/Sheets/GA4/
  Instagram) câblés via écran `DataView` → endpoints cerveau `/v1/...`.
- **Persona Marcus = virtuel** (R14 FTC). **Contenu de marque en ANGLAIS.** **Stripe = app-only**
  (pas sur le site — à réconcilier, cf. PROGRESS). Crédits P2P = boucle fermée, 1 c/h, 10 h/j max.
- **Coffre secrets** : `elise_core/perception/coffre.py` (`get/valeur/liste/search`). Token cerveau,
  PAT GitHub, comptes Google/Facebook, etc. y sont. Consulter avant de redemander.
