# APP-POLISH — backlog qualité (audit 3 agents, 2026-07-05)

> Objectif : app PARFAITE, zéro plainte user. Statuts : ✅ fait · 🔄 en cours · ⏳ à faire.
> ⚠️ La plupart des fixes app ne se VÉRIFIENT qu'une fois le tél reconnecté (Wireless Debugging)
> → on code + commit, on vérifie/rebuild ensuite. Les bugs BACKEND sont vérifiables via l'API prod.

## ✅ VÉRIFIÉ ON-DEVICE 2026-07-05 (build CI 28745700736, signé debug, installé Oukitel)
Pipeline rebuild RESTAURÉ : `gh` re-authentifié (PAT coffre `github_pat_elisepush`, GH_TOKEN) →
`gh run download <id> -n marcus-vance-apk` → zipalign+apksigner (debug.keystore, build-tools/35) →
`adb install -r`. Compte de test loggé : **J2 Tester / 2.tester@marcusvance.dev** (crédits 130).
- ✅ **App BOOTE** (freeze fix confirmé live, Home s'affiche).
- ✅ **Texte lisible** sur détail cours (description + sections + leçons visibles — plus de noir-sur-noir).
- 🔴 **DIAGNOSTIQUÉ — Mojibake badge difficulté = DONNÉE corrompue en DB (`courses.level`), PAS un bug app.**
  Prouvé via l'API (token compte de test) : l'app rend `{course.level}` fidèlement ; la colonne `level` est
  cassée sur ~814/851 cours, en DEUX saveurs mélangées : **Latin-1 brut** (octet 0xE9 : `Débutant`×237,
  `Intermédiaire`×357, `Avancé`×20) ET **double-encodage UTF-8** (`DÃ©butant`×35, `IntermÃ©diaire`×165).
  Seuls les 37 `Expert` (sans accent) sont propres. Les autres champs (title/excerpt/category) sont SAINS
  (qualité catalogue J3 OK). **FIX (DB live `/opt/mvn/data/marcus_vance.db`, 3 UPDATE, tout ASCII grâce à
  `char(233)`='é' + `LIKE` qui matche TOUTES les saveurs) :**
  `update courses set level='D'||char(233)||'butant' where level like 'D%butant';`
  `update courses set level='Interm'||char(233)||'diaire' where level like 'Interm%diaire';`
  `update courses set level='Avanc'||char(233) where level like 'Avanc%';`
  Vérifier `select changes();` après chacun (~237/522/20). ⚠️ SUITE app : le badge affiche le `level` FR brut
  → franglais pour non-FR ; après normalisation, mapper `level`→i18n dans `course/[slug].tsx:444` (l'app
  compare déjà `=== 'Intermédiaire'` pour la couleur, donc garder les valeurs FR canoniques en DB).
  ⚠️ Canal : terminal hPanel tombé pendant cette session ; exécuter via REPL sqlite (voir runbook) ou script
  tiré en `curl`. ⚠️ Nettoyer aussi 5 comptes de test créés pour le diag : `qa.moji*@test.local`.
- 🔴 **NOUVEAU — Superposition badge verrou / vignette** (liste Courses) : le badge « 🔒 50 → Unlock »
  se superpose au titre de la vignette (« 1000 EMAILS » transparaît dessous) → illisible/moche.
- 🟠 **Stats Home = 1163 cours** (compte les NON publiés ; réel publié = 851) + **LESSONS/EPISODES = «—»**
  (valeur absente) au lieu de nombres → `/api/stats` (backend). Icônes stats = tofu (`✓ ▶ ◉`).
- 🟡 **Franglais confirmé live** : Home (« BEGINNER », « 18% to unlock advanced courses ») ; Profile
  (« Completed your first lesson », « Reached the Diamond/Obsidian league », « Leaderboard », « FAQ &
  Help », « About », « Replay the guide »).

## ✅ ÉCRAN COURS — passe qualité 2026-07-10 (preuve : `node scripts/test-courses-screen.mjs`, 12 invariants ajoutés)

- ✅ **Sélection de catégorie INVISIBLE** : `CAT_CHIP` ne connaissait que 5 catégories ; la prod en
  publie **16** (`curl https://api.marcusvance.com/api/public/courses/categories` → Funnels 20,
  Content 17, Copywriting 2, E-Commerce 3, « Développement Personnel » 1…). Les 11 inconnues **et la
  puce « Tous les cours » — l'état par défaut de l'écran** — tombaient sur `CHIP_MUTED` (bordure
  blanche 12 %, texte blanc 50 %), indistinguable de l'état inactif (bordure 10 %, texte `#888d92`).
  12 puces sur 17 ne montraient donc **aucun** retour de sélection. → une seule apparence dorée.
- ✅ **Pastille catégorie grise sur les cartes** des 11 catégories hors-table, au milieu de pastilles
  dorées — alors que le commentaire du fichier promettait « toutes les puces partagent le même style ».
- ✅ **Cours terminé → « Continuer »** : `coursesCompleted` était traduit dans les 13 langues et lu
  **nulle part**. État terminé (leçons > 0 et 100 %) désormais rendu en vert. Le `✓` était collé dans
  la chaîne i18n (glyphe décoratif dans une donnée, tofu probable en mono) → retiré des 13, porté
  par `<Icon name="check">`.
- ✅ **Troncature** : `catPill` sans `flexShrink` écrasait « 3 sections · 12 leçons » sur les
  catégories longues (« DÉVELOPPEMENT PERSONNEL », letterSpacing 2).
- ✅ **Accessibilité** : les puces catégorie/sous-catégorie étaient les seuls contrôles de l'écran
  sans `accessibilityRole`/`accessibilityState` (tags, tri, favori en avaient).
- ✅ **Pull-to-refresh partiel** : ne rechargeait ni les favoris ni l'arbre de catégories (compteurs figés).
- ✅ **Condition de filtrage dupliquée** malgré le commentaire « une SEULE définition » → `anyFilterActive()`.
- ⏳ Reste (BACKEND, hors écran) : les 16 catégories mélangent EN et FR et se doublonnent
  (« Content » / « Création de Contenu », « AI & Tech » / « IA & Automatisation »). Fusion à faire en DB.

## ✅ ÉCRAN PROFIL — passe qualité 2026-07-10 (preuve : `node scripts/test-profile-screen.mjs`, 8 sections)

Quatre défauts, tous **silencieux** (aucun crash, aucun log — l'écran a l'air de marcher) :

- ✅ **L'avatar n'a JAMAIS pu être envoyé.** `uploadAvatar` lisait le fichier en base64 →
  `Uint8Array` → `FormData.append`. React Native n'encode en pièce jointe multipart que les
  objets `{uri,name,type}` : tout le reste traverse `String(value)`, donc le tableau d'octets
  partait en **champ texte** (`"255,216,255,224,…"`). En face, `POST /api/upload` déclare
  `file: UploadFile = File(...)` → **422 systématique**. Fix : on confie l'URI à FormData (RN
  streame le fichier) — plus d'`atob` (absent de Hermes), plus de copie en RAM, plus d'import
  `expo-file-system`. `storage.upload` est désormais **typé** `UploadFile` : un `Uint8Array` ne
  compile plus. L'extension est dérivée de `asset.mimeType` et alignée sur la whitelist du
  backend (`uri.split('.').pop()` donnait `contentType: "image/content://media/42"` sur Android).
- ✅ **Même réparé, l'avatar serait resté invisible** : le backend renvoie déjà
  `/uploads/profiles/<id>.jpg` et `getPublicUrl` re-collait `uploads/` devant →
  `…/uploads//uploads/profiles/<id>.jpg` → **404**. Le client écrasait ensuite `avatar_url`
  (correctement posé par le backend) avec cette URL doublée. → `lib/uploadUrl.ts`.
- ✅ **Changer sa photo ne changeait rien à l'écran** : le backend écrit toujours
  `{user_id}.{ext}` → à URI identique, `<Image>` ressert sa copie en cache. L'affichage est
  horodaté (`?v=`), **sans polluer l'URL stockée en base**.
- ✅ **Ligue Obsidian → « Bronze ».** `LEAGUE_META` s'arrêtait au level 5 ; `db/schema.py`
  seede **Obsidian au level 6**. `LEAGUE_META[6]` valait `undefined` → le repli
  `?? LEAGUE_META[1]` annonçait « Bronze » au joueur du rang le plus **HAUT**, en couleur
  bronze, avec la vignette du bronze. Table déplacée dans `lib/leagues.ts` (miroir du seed) ;
  `leagueByLevel` **borne** au rang max au lieu de dégrader (un level 7 futur ≠ Bronze).
  Obsidian n'a pas d'asset → icône vectorielle, jamais la vignette d'une autre ligue.
  Clé i18n `leagueObsidian` **ajoutée dans les 13 langues** (elle n'existait nulle part).
- ✅ **« Membre depuis » figé en `fr-FR`** (mois français servi à un lecteur japonais) et
  calculé une seule fois au montage → ne suivait pas le sélecteur de langue. Dérivé au rendu.
- ⏳ Reste (hors écran) : `register.tsx:160` a le même TODO d'upload d'avatar ;
  `(tabs)/league.tsx` affiche encore 20 rangs pour 6 réels côté backend.

## 🔴 CRITIQUE

- [ ] ✅ **Franglais rangs de ligue** (`(tabs)/league.tsx`) — noms FR codés en dur → i18n `t.leagueTierNames`. FAIT (commit 1ce906f).
- [ ] ⏳ **Texte invisible** : `course/[slug].tsx` (`infoBlockText: colors.fg2`) et `lesson/[id].tsx` (`colors.fg2`/`colors.info`) — ces clés ne sont PAS définies dans les maps `colors` locales → `color: undefined` → texte quasi-noir sur fond noir. Objectifs/prérequis cours + sous-titres/citations/**liens** leçon = illisibles. **Fix : ajouter `fg2`/`info` aux maps.** (2 lignes, impact fort.)
- [ ] ⏳ **Collision route `/league`** : `app/league.tsx` (standalone, lit `res.entries` → TOUJOURS VIDE car le backend renvoie `members`) ET `app/(tabs)/league.tsx` (correct). Même URL → destination non-déterministe + tiers différents. **Fix : supprimer `app/league.tsx` (obsolète/cassé), garder la version tabs.**
- [ ] ⏳ **Ligue Obsidian mal mappée** (`(tabs)/league.tsx` `DB_TO_TIER`) : le backend renvoie `Obsidian` (level 6, rang max), absent du mapping → `find()` échoue → repli Bronze + progression « Obsidian → Recrue ». **Fix : mapper par `level`, pas par nom (ou ajouter Obsidian).**
- [ ] ⏳ **20 rangs affichés vs 6 réels** backend (`level=min(6,...)`). 14 rangs inatteignables/fabriqués. **Décision : soit réduire l'app à 6, soit étendre le backend à 20 (logique générique, extensible).**
- [x] ✅ **Avatar jamais uploadé** — `profile.tsx` FAIT (voir « ÉCRAN PROFIL » ci-dessus : `{uri,name,type}`, URL non doublée, cache busté). ⏳ Reste `register.tsx:160` (différer l'upload après signUp ou masquer le picker).
- [ ] ⏳ **Seek podcast décalé ~28px** (`podcast/[id].tsx` PanResponder coords absolues vs paddingHorizontal:28). **Fix : `locationX` relatif.**

## 🟠 BACKEND (vérifiables via API, mais deploy bloqué tél)

- [ ] ⏳ **`/api/badges` → 500** : `courses_router.py:289` lit `b["badge_code"]` mais `get_user_badges` renvoie `code` → KeyError → 23 badges réels jamais montrés (fallback 8 hardcodés). **Fix : `b["code"]`.**
- [ ] ⏳ **`/api/p2p/history` → 500** : `credits_router.py:803` `ORDER BY created_at` mais la table `p2p_sessions` a `contributed_at` → heatmap/historique toujours vides. **Fix : `contributed_at` + agrégation par jour conforme au type `DaySession` (champ `day`).**
- [ ] ⏳ **`/api/stats` compte les cours NON publiés** (`COUNT(*) FROM courses` sans `is_published`) → compteur Home gonflé. + Home libelle « X lessons » pour un nombre de COURS. **Fix : filtrer `is_published=1` + corriger le libellé.**
- [ ] ⏳ **Tri `rating`/`popular` cours** : l'app envoie `?sort=` mais aucune note affichée → vérifier que le backend l'honore, sinon retirer l'option.

## 🟡 IMPORTANT (app)

- [ ] ⏳ **Icônes abstraites (tofu)** partout : barre de nav (`_layout.tsx` ⌂⌕▤◉✦◍★◆▦◯), onboarding, ligue, fallbacks cours/podcast/AI. **Fix : `@expo/vector-icons`.** (Priorité : la nav = 1er écran vu.)
- [ ] ⏳ **Icône monnaie incohérente** : `🪙` (crédits) vs `💎` (gems) vs `◈` (crédits P2P) pour des soldes différents. Uniformiser `🪙`, clarifier quelle monnaie paie quoi.
- [ ] ⏳ **Fuites d'erreur brutes** (`e.message` technique/anglais affiché) : login/register/complete-profile/forgot/reset/profile/courses/podcast/shop/coaching. **Fix : mapper vers messages i18n, logger le brut.**
- [ ] ⏳ **register langues désalignées** : propose `العربية` (arabe, NON supporté) et **omet `Русский`** (ru, supporté) → un russe ne peut pas choisir sa langue. **Fix : aligner sur les 7 langues réelles.**
- [ ] ⏳ **P2P activity chart = données bidon** (`P2PActivityChart` sans prop `data` → `DEFAULT_WEEK` inventé, identique pour tous, « pic réseau P2P » trompeur). **Fix : vraies données ou retirer.**
- [ ] ⏳ **`about.tsx`** valeurs fabriquées (« Expo 56 » n'existe pas, specs statiques). **Fix : dériver de `Constants` ou retirer.**
- [ ] ⏳ **Onglets cachés promus depuis la Home** (`ai`, `league` → `href:null` mais liés en Quick Access) : montrer ou retirer les liens.
- [ ] ⏳ **Cours favoris en double** (section favoris + liste principale non filtrée).
- [ ] ⏳ **Dead-ends nav auth** : `register` `router.back()` sans effet (arrivé via replace) ; complete-profile/license-key bloqués sur échec refreshSession sans bouton.

## 🟡 FRANGLAIS / i18n (audit dédié — voir détail)

Priorité 1 (FR affiché en anglais) : **`ai.tsx`** (fallback hors-ligne 100% FR + matching mots-clés FR-only), **`profile.tsx`** (badges/alertes/wallet/XP — des dizaines de littéraux), **`podcast-series/[series].tsx`** (11), **`UpdateBanner`**, **`P2PActivityChart`** (`['lun'..'dim']`), **`MiniPlayer`**, **`p2p-stats`** (Go/Mo), **`_layout` a11y**.
Priorité 2 (EN dur non traduit) : **`terms.tsx`/`privacy.tsx`** (docs entiers — ⚠️ vérif juridique avant traduction), podcasts CATS, search suggestions, license-key, about, lesson.
→ Beaucoup utilisent des clés i18n DÉJÀ existantes (simple câblage) ; certaines demandent de nouvelles clés en 7 langues.

## 🟢 COSMÉTIQUE / hygiène
`fontFamily_bold` invalide (gras jamais appliqué : courses/profile/coaching) · double-paiement possible (Alert sans disabled) · markdown blog naïf (`**`/liens bruts) · LayoutAnimation sans flag Android (faq) · locale `fr-FR` figée (memberSince) · empty-states mal libellés (courses) · styles morts.

## FEATURES À CONSTRUIRE (chantiers, pas des bugs)
- **Community** (salons style WhatsApp, background par salon, nb connectés) : masqué, aucun backend → chat temps réel à construire.
- **Coaching / Resources / AI** : écrans fonctionnels mais cachés (prix/tarifs non arbitrés).
