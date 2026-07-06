# AUDIT — Produit Marcus Vance (état RÉEL, factuel)

> Cartographie de toutes les parties + état réel. Marqueurs : ✅ présent+fonctionne · 🟡 incomplet ·
> 🔴 cassé · ⬜ absent/non construit · 🔒 bloqué (raison). Établi par exploration code + test on-device
> (Oukitel via ADB) + API prod, session 2026-07-05/06. **Factuel, pas optimiste.**
> Détail des corrections et de la boucle : voir `PROGRESS.md`.

---

## 1. APP MOBILE MARCUS (`marcus/app`, RN 0.85 / Expo 56, `com.marcusvance.app`)

### 1.1 Entrée / auth
| Écran | État | Notes (testé on-device) |
|---|---|---|
| Splash | ✅ | logo + « MARCUS VANCE NETWORK » + rings dorés. Anti-gel corrigé (boot OK). |
| Onboarding (6 slides) | ✅ | brandé, value prop, Skip + langue. |
| Login (email/mdp) | ✅ | fonctionne. **Login-only** : « Créer un compte » retiré partout (compte = site). |
| Complete-profile | ✅ | **gate bloquant SUPPRIMÉ** → login mène direct à la plateforme. Complétion = optionnelle sur Profil. |
| License-key | ⬜ | écran mort (gate `no_license` supprimé) — fichier orphelin, aucun chemin UI. |

### 1.2 Onglets visibles
| Onglet | État | Notes |
|---|---|---|
| Home | 🟡 | stats **« 1163 » cours = compte les NON publiés** (réel 851, backend). CONTINUE OK. P2P section OK. PremiumCTA ajouté. Icônes stats → emoji (corrigé). |
| Recherche | 🟡 | à tester en profondeur (résultats, suggestions). |
| Courses | ✅ | liste, credit-gating, badges niveau (mojibake corrigé). 🟡 superposition légère badge/vignette. |
| Podcasts | 🔴 | **audio muet** (repo `mv-podcast-audio` privé → jsdelivr 404). Durées réelles OK. Lecture à re-tester. |
| Blog | 🟡 | `blog.tsx` supprimé du working tree (à clarifier) ; route `/blog` existe. **Est-il alimenté ?** à vérifier. |
| Profile | ✅ | XP, wallet (🟡 **3 monnaies incohérentes** 🪙/💎/◈), badges, notifs, « Manage my purchases », légal. Franglais (« prénom, nom… »). |
| Events | 🟡 | onglet visible — **contenu à vérifier** (alimenté ?). |

### 1.3 Écrans secondaires
| Écran | État | Notes |
|---|---|---|
| Course detail | ✅ | sections/leçons/progression. 🟡 badge niveau = FR non localisé (incohérent avec la liste EN). |
| Lesson | 🟡 | contenu réel + lisible ; progression, next, rating (étoiles corrigées). 🔴 **QUIZ faible + franglais** (fallback auto-généré trivial). |
| p2p-stats (« Voir mes contributions ») | ✅ | **crash CORRIGÉ** (driver natif/JS P2PActivityChart) — vérifié on-device. |
| League / Leaderboard | 🟡 | icônes tofu → emoji (corrigé). **20 rangs affichés vs 6 réels backend** (`level=min(6,…)`). |
| Shop / Credits / Credits-history | 🟡 | présents ; à tester bout-en-bout. |
| Community | ⬜ | onglet **caché** (`href:null`, « Bientôt disponible »). **Non construit** (pas de backend temps réel). |
| Coaching | 🟡 | onglet **caché** MAIS contient les **plans $49/$69/$299 → Stripe**. Rendu atteignable via PremiumCTA. |
| AI (Elise in-app) | ⬜ | onglet **caché** (`href:null`). Fallback hors-ligne FR + `/api/ai/chat` existe. Non abouti. |
| Resources | ⬜ | onglet **caché** (`href:null`). |

### 1.4 Boutons / actions — points chauds relevés
- ✅ Nav = emoji (fin des carrés tofu). · ✅ Pop-ups = thématisées (fin de l'écran gris natif).
- 🔴→✅ « Voir mes contributions » crashait → corrigé. · 🟡 « Start → » en rouge = couleur d'accent catégorie (pas un bug).
- 🟡 Avatar upload (register/profile) douteux (FormData). · 🟡 Seek podcast décalé. · 🟡 `/api/badges` & `/api/p2p/history` 500 (backend).

---

## 2. SITE `marcusvance.com` (`Desktop/centurion-next`, Next 16, Vercel)
| Partie | État | Notes |
|---|---|---|
| Landing + CTA → /signup | ✅ | présent. |
| Signup (email+mdp+T&C) | ✅ | **déployé** ; question sécu rendue **optionnelle**. |
| Login / Onboarding | ✅ | présents. |
| join/android + `/download/apk` | ✅ | **RÉPARÉ** : sert la Release Latest `marcus-vance-latest.apk` (v1.8.19-premier-euro). |
| Courses / lesson (public) | 🟡 | routes présentes ; API publique. À vérifier vs app. |
| Dashboard / credits / podcasts / blog | 🟡 | routes présentes ; alimentation à vérifier. |
| Admin (blog/cours/podcasts/users/elise) | 🟡 | présent, non audité. |
| GA4 mesure | 🔒 | conditionné `NEXT_PUBLIC_GA_MEASUREMENT_ID` (Vercel). |

---

## 3. BACKEND / LMS (`elise/server`, VPS Hostinger `api.marcusvance.com`)
- **LMS** : 🟡 **851 cours publiés** (contenu réel, 0 leçon vide sur échantillon) sur 2248 ; le reste = tenu hors publication.
- **Quiz** : 🔴 générateur de secours `_generate_quiz_fallback` = QCM triviaux + franglais. Code **corrigé (anglais)** mais 🔒 non déployé.
- **Podcasts** : 🔴 audio muet (repo audio privé). Durées réelles OK.
- **Emails** : 🔒 **SMTP pas configuré en prod** → aucun email transactionnel ne part.
- **Paiement** : Stripe (plans app coaching + `/api/checkout` site). À tester e2e (sandbox).
- **Déploiement** : 🔒 **scp VPS ; terminal hPanel = seul canal exec, actuellement tombé** → tout fix backend est bloqué au déploiement.

---

## 4. ELISE (`elise_mobile_build` + cerveau `elise.marcusvance.com`)
- App `com.elisemobile` : ✅ Dashboard refonte Jarvis (fond noir, jauges) buildé+installé.
- Cerveau : ✅ live. Connecteurs : gemini/groq/stripe/analytics OK ; 🔒 GA4 403 ; Google Ads (gate) ; Meta/IG (token manquant).
- `/social /ads /funnel /finance` = 404 (à construire pour le dashboard exhaustif).

## 5. RÉSEAU P2P
- ✅ Nœud **auto-enregistré par appareil** (useNodeService → /node/register, lié au compte JWT). Multi-appareils = multi-nœuds.
- ✅ Écran contributions (crash corrigé). 🟡 P2PActivityChart = données par défaut si pas de vraies données.

## 6. PARCOURS « SITE → DOWNLOAD → APP → PAIEMENT »
1. Site signup (email+mdp+T&C) ✅ → 2. download ✅ (réparé) → 3. app login → plateforme ✅ (zéro gate) →
4. cours (contenu réel ✅, quiz faible 🔴) → 5. **payer** : bouton S'abonner ✅ → plans Stripe → **achat e2e à tester** 🟡.

---

## PRIORITÉS (ordre du mandat : cassé > bloque paiement > confort > finition)
1. 🔴 **Quiz faibles** (bloque la fin de cours) — code prêt, 🔒 déploiement VPS.
2. 🔴 **Podcasts muets** — décision produit (proxy backend vs public).
3. 🟡 **Achat Stripe e2e** non vérifié (le « premier euro » réel).
4. 🟡 Stats Home (1163→851), franglais résiduel, 3 monnaies, badge niveau i18n, /api 500.
5. ⬜ Community, AI, Resources (cachés) — construire ou assumer « bientôt ».
