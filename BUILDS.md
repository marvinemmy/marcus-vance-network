# Marcus App — Build History

## Builds stables (APK)

| Version | ID | APK |
|---------|-----|-----|
| v1.3.1 | 6545826 | https://lnsgroup.dev/download/marcus-v1.3.1.apk — descriptions complètes cours WooCommerce visibles sur fiche |
| v1.3.0 | 21ccef0 | https://lnsgroup.dev/download/marcus-v1.3.0.apk — fix 193 eps podcasts, fond vert série, thumbnails cours |
| v1.2.0 | f98636a | https://lnsgroup.dev/download/marcus-vance-latest.apk — build local Gradle (arm64, newArch=false, skip lint) |
| v10 | 1afa3106 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/1afa3106-a9fa-402e-9c9b-a5f5b499e5c3 |
| v9 | 621f8091 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/621f8091-4027-4c28-8130-7fbd2c7cbfdd |
| v8 | 54285f25 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/54285f25-ba57-4988-b760-c682858d4000 |
| v7 | 9bad8f36 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/9bad8f36-917a-4f9c-84bd-7d24ac74745f |
| v6 | b1d9b507 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/b1d9b507-3ffb-47d9-a924-bd04298a2d43 |
| v5 | Prochain | Search global, écran leçon, theme étendu |
| v4 | bd62c9ac | En cours... |
| v3 | 3b545e15 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/3b545e15-dbf3-4721-ae89-6a6c16d6a631 |
| v2 | 21416e32 | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/21416e32-34e4-4f8f-802f-f8198f05fa1b |
| v1 | a2ad1fdd | https://expo.dev/accounts/marcus01uk/projects/centurion-mobile/builds/a2ad1fdd-00f2-4f2a-9482-ee916a5a7c19 |

## Solutions alternatives (quota EAS épuisé jusqu'au 01/07/2026)

### Option A — OTA Update (JS uniquement, sans build natif)
Publie les changements JS directement sur les appareils des users qui ont déjà l'APK :
```powershell
$env:NODE_OPTIONS="--max-old-space-size=8192"
eas update --channel production --message "vX: ..." --non-interactive --environment production
```
✅ Fonctionne sur Windows. Ne consomme pas de quota build.
⚠️ Ajouter NODE_OPTIONS=8192 sinon Metro crash (heap out of memory sur gros projets).

### Option B — Build Gradle local (APK sans EAS cloud)
`eas build --local` ne fonctionne pas sur Windows. Utilise Gradle directement :
```powershell
$env:EXPO_PUBLIC_SUPABASE_URL="https://vymqilweddwdsqqoyqaq.supabase.co"
$env:EXPO_PUBLIC_SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
$env:EXPO_PUBLIC_APP_URL="https://marcusvance.com"
cd android
.\gradlew.bat assembleRelease
```
APK produit : `android/app/build/outputs/apk/release/app-release.apk`
⚠ Signé avec le debug keystore (test interne seulement). Pour prod, configurer `marcus-vance.keystore` dans `build.gradle`.

### Option C — Build sur appareil (développement rapide)
Si l'appareil est connecté en USB (ADB) :
```
npx expo run:android
```
Installe directement sur l'appareil connecté. Idéal pour tester rapidement.

## OTA Updates publiées

| Update | ID | Message |
|--------|-----|---------|
| v11-v13 | 19358e27 | AI tab, categories, download tracking, search history |
| v14 | 6ccbc3d6 | Badges nouvelles features, streak, vider le cache |
| v15 | e1b40ab5 | Star ratings, league leaderboard, badges/XP profile, course filters, blog articles, push notifs |
| v16 | 79430890 | Podcast waveform+bg, Marcus photos, notification prefs, new-member notif, multilingual push |
| v34 | 9e14b14c | Audio player fix, tab bar unicode icons + i18n, 46 new i18n keys (7 langs), neq/not fix, Stripe test btn removed, progress reset API, coaching i18n, dead code removed |
| v35 | (OTA v35) | Fix tab bar overlaps (revert useSafeAreaInsets → SafeAreaView) + full width |
| v36 | (OTA v36) | Course descriptions lisibles (htmlToMarkdown + paragraphes), objectives/prereqs strip HTML |
| v37 | (OTA v37) | i18n complet: 26 nouvelles clés (7 langues), community useLang + salons traduits + timeAgo, coaching greeting/fallback/error traduits, courses library/credits/students/gems, podcasts filterAll, profile À propos, course/[slug] alerts |

## Améliorations par version

**⚠ Quota EAS gratuit atteint — reset le 01/07/2026**

**v14 (code prêt + OTA — 2026-06-05):**
- Tab bar : badges rouges sur Cours/Podcasts quand nouveau contenu ajouté depuis la dernière visite
- Home : carte streak "Jours consécutifs" (calculé via SecureStore à chaque ouverture)
- Profile > Stockage : bouton "Vider le cache" avec confirmation Alert
- Analytics : `updateStreak()` appelé à chaque ouverture app

**v13 (code prêt — 2026-06-05):**
- Podcast detail : tracker téléchargement dans `download_events` Supabase
- Search : border dernière recherche récente supprimée
- Profile : KeyboardAvoidingView (clavier ne cache plus les champs d'édition)
- Podcast download : barre de progression visuelle gold + bouton vert une fois téléchargé

**v12 (code prêt — 2026-06-05):**
- Search : recherches récentes persistées SecureStore (5 max) avec bouton Effacer
- Home : requête lastLesson enveloppée try/catch, défensive si FK non configurées
- Podcast : barre de progression download visuelle gold
- useNetwork : URL de ping via env var EXPO_PUBLIC_SUPABASE_URL

**v11 (code prêt — 2026-06-05):**
- AI tab : ajout onglet dédié (violet `◈ AI`), Search caché de la bar
- Home : carte Marcus AI dans Accès Rapide
- Cours + Podcasts : chips catégories colorées par thème
- Podcast detail : banner "Lecteur audio bientôt disponible" + play button disabled stylisé
- Courses + Podcasts : gestion d'erreur réseau avec EmptyState + Réessayer
- ErrorBoundary : rings rouges, bouton Réessayer, hint redémarrage
- Home : skeleton loader pendant chargement initial

**v10 (2026-06-05):**
- AI screen : bouton "effacer" conversation + timestamps sur chaque message + indicateur typing "Marcus réfléchit…" + haptics sur envoi + messages système en français

**v9 (2026-06-05):**
- Tab bar : indicateur actif doré (ligne haute) sur onglet sélectionné
- Home : section "Continuer l'apprentissage" avec dernier cours/leçon consultés
- Profile : download size chargé au montage (plus de '...')

**v8 (2026-06-05):**
- Register : fix bug clearing d'erreurs (clés camelCase), show/hide password toggle, barre de force du mot de passe (Faible/Moyen/Fort)
- About : rings décoratifs autour du logo MV + haptics sur les liens

**v7 (2026-06-05):**
- Lesson screen : parser markdown (h1/h2/h3, bold, italic, code, listes) + animation complétion + CTA bas de page + EmptyState pour no content
- Search : variant="search" passé à EmptyState
- Podcast artwork : 3 rings concentriques dorés
- Fix pointerEvents dans lesson screen (style → prop)

**v6 (2026-06-05):**
- EmptyState illustré : anneaux géométriques, dots décoratifs, animation pulse + fade-in, variants (favorites/search/empty/locked/default)
- Course viewer : bouton "Continuer" (prochaine leçon incomplète), toggle "Tout ouvrir/fermer", tag "SUIVANTE" sur prochaine leçon, check rapide sur chaque leçon
- Profile : bouton "Annuler" en mode édition (avec style rouge)
- OfflineBanner : animation spring slide-in/out au changement réseau
- Splash screen : anneaux décoratifs + animation scale spring + dots fade-in
- Onboarding : transitions animées entre slides (fade + slide + scale), couleur accent unique par slide, rings de fond adaptées

**v4 (en cours - bd62c9ac):**
- Home redesigné: stats leçons, salutation contexte (bonjour/soir), contribution card améliorée
- Login: séparateur "ou", focus returnKey next/done, 2 boutons
- Forgot password: icon succès animé, bouton "Renvoyer"
- Onboarding automatique premier lancement (SecureStore)
- ErrorBoundary global (composants/ErrorBoundary.tsx)
- resolveAuthState robuste (offline → laisser entrer, PGRST116 → no_license)
- État 'onboarding' dans le flux _layout.tsx

**v3 (3b545e15):**
- Tab bar avec labels + haptics sur tous les boutons
- Skeleton loaders animés cours/podcasts
- Debounce 250ms sur toutes les recherches
- License-key: formatage auto MV-XXXX, animation nœud activé
- Onboarding 4 slides avec dots
- EmptyState, OfflineBanner, SkeletonLoader components

**v2 (21416e32):**
- Pull-to-refresh partout (RefreshControl)
- Empty states illustrés sur tous les FlatList
- Édition profil inline (Modifier/Sauvegarder)
- Course viewer: temps restant, badges vidéo/texte, complétion 🏆
- Podcast player: vitesse 0.75x-2x, badge offline
- Recherche podcasts avec barre

**v1 (a2ad1fdd):**
- Auth complet: login/register/forgot/license-key
- Photo profil avec Supabase Storage
- Analytics: trackAppOpen, trackLocation, pushToken
- Système P2P contribution
- OTA updates

## Problème audio
- expo-av 16.0.8 crash natif LazyKType — stub actif
- Solution: react-native-track-player

## Supabase setup
Voir section SQL dans version précédente de BUILDS.md
