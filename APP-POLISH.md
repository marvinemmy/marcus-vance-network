# APP-POLISH — backlog qualité (audit 3 agents, 2026-07-05)

> Objectif : app PARFAITE, zéro plainte user. Statuts : ✅ fait · 🔄 en cours · ⏳ à faire.
> ⚠️ La plupart des fixes app ne se VÉRIFIENT qu'une fois le tél reconnecté (Wireless Debugging)
> → on code + commit, on vérifie/rebuild ensuite. Les bugs BACKEND sont vérifiables via l'API prod.

## 🔴 CRITIQUE

- [ ] ✅ **Franglais rangs de ligue** (`(tabs)/league.tsx`) — noms FR codés en dur → i18n `t.leagueTierNames`. FAIT (commit 1ce906f).
- [ ] ⏳ **Texte invisible** : `course/[slug].tsx` (`infoBlockText: colors.fg2`) et `lesson/[id].tsx` (`colors.fg2`/`colors.info`) — ces clés ne sont PAS définies dans les maps `colors` locales → `color: undefined` → texte quasi-noir sur fond noir. Objectifs/prérequis cours + sous-titres/citations/**liens** leçon = illisibles. **Fix : ajouter `fg2`/`info` aux maps.** (2 lignes, impact fort.)
- [ ] ⏳ **Collision route `/league`** : `app/league.tsx` (standalone, lit `res.entries` → TOUJOURS VIDE car le backend renvoie `members`) ET `app/(tabs)/league.tsx` (correct). Même URL → destination non-déterministe + tiers différents. **Fix : supprimer `app/league.tsx` (obsolète/cassé), garder la version tabs.**
- [ ] ⏳ **Ligue Obsidian mal mappée** (`(tabs)/league.tsx` `DB_TO_TIER`) : le backend renvoie `Obsidian` (level 6, rang max), absent du mapping → `find()` échoue → repli Bronze + progression « Obsidian → Recrue ». **Fix : mapper par `level`, pas par nom (ou ajouter Obsidian).**
- [ ] ⏳ **20 rangs affichés vs 6 réels** backend (`level=min(6,...)`). 14 rangs inatteignables/fabriqués. **Décision : soit réduire l'app à 6, soit étendre le backend à 20 (logique générique, extensible).**
- [ ] ⏳ **Avatar jamais uploadé** (register `:160` TODO + profile `uploadAvatar` passe un Uint8Array à FormData → RN sérialise en texte). Effort user → résultat nul. **Fix : `formData.append('file',{uri,name,type})` ; register = différer l'upload après signUp ou masquer le picker.**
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
