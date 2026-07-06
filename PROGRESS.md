# PROGRESS — Projet Marcus (funnel → revenu)

> Mis à jour à chaque jalon. Statuts : ✅ fait+vérifié · 🔄 en cours · ⏳ à faire · 🔒 bloqué (raison).
> Dernière MAJ : **2026-07-05** — MANDAT RESSERRÉ : tranche unique « premier euro ».

---

## 🎯 TRANCHE ACTIVE — « PARCOURS DU PREMIER EURO » (rien d'autre tant que ce n'est pas irréprochable)

> Site → download app → ouverture → inscription → **1er cours du début à la fin** → moment payer/s'abonner.
> QA obsessionnel écran par écran. Chaque friction/incohérence/texte moche/contenu faible = consigné + corrigé + re-testé.

| # | Étape | Statut | Notes / bugs |
|---|-------|--------|--------------|
| 1 | Site `marcusvance.com` : landing → CTA | 🔄 audit | centurion-next = **1 seule page** (landing). Vérifier CTA + parcours |
| 2 | Inscription sur le SITE (email+mdp+T&C) | 🔄 audit | route signup ? existe-t-elle vraiment ? |
| 3 | Page de téléchargement → APK | 🔄 audit | route `/download/apk` → dernière GitHub Release ; **CI ne publie PAS de Release** → quel APK servi ? |
| 4 | Ouverture app → **login** (reconnaît les creds du site) | ✅ code | login-only (create-account retiré), gate licence + complete-profile retirés → build 28757164385 |
| 5 | Onboarding / découverte | ✅ | 6 slides brandés, testé on-device |
| 6 | **1er cours suivi du DÉBUT À LA FIN** | ⏳ QA | ouvrir cours → leçons → marquer complété → progression → fin. À parcourir clic par clic |
| 7 | Moment **payer / s'abonner** | ⏳ QA | trancher Stripe app vs site ; où/comment l'user paie ; livraison de l'accès |

**Boucle QA en cours** : (a) build app complet en train de finir → install + walkthrough on-device des étapes 4→7 ;
(b) audit code du SITE (étapes 1→3) en parallèle. Corriger un par un, re-tester, jusqu'à fluide et sans accroc.

### 🐛 BUGS TROUVÉS (QA site 05/07, à corriger)
- **S1 — Signup : question de sécurité OBLIGATOIRE** (`signup/page.tsx`) → friction en trop vs spec (email+mdp+T&C).
  Fix : rendre la question de sécurité **optionnelle** (recommandée pour récupération, non bloquante). ⏳
- **S2 — Download sert un APK PÉRIMÉ** : `/download/apk` → GitHub `releases/latest` = **v1.7.0** (marquée Latest,
  publiée le + récemment mais sémantiquement plus vieille que v1.8.21). Le site distribue donc une vieille version.
  Fix : publier l'APK CORRIGÉ comme Release « Latest » nommée `marcus-vance-latest.apk` (que `pickApk` priorise).
  ⚠️ Publier une Release = action PUBLIQUE → j'escalade pour le OK avant de publier (règle « publier en public »). ⏳
- **S3 — CI = APK NON SIGNÉ** (`app-release-unsigned.apk`) : l'injection du signing config release échoue → l'APK
  du CI n'est pas installable tel quel, et signer en debug casse les updates (signatures ≠). Fix : réparer le
  signing release du CI pour que les Releases soient installables + updatables. ⏳
- **S4 — Flow connecté ✓** : signup → `/onboarding` (étape 'android') → `/join/android` → download. Vérifier le
  bouton download de `/join/android` en dernier. ⏳

### ✅ QA ON-DEVICE FAITE (build 26073120 installé, Oukitel, 06/07) — étapes 4→6
**Vérifié OK :**
- App **boote** (pas de gel) · onboarding 6 slides · Skip → **plateforme DIRECT** (gate licence + complete-profile
  bien retirés ✅) · **nav = emoji** (tofu disparu ✅) · **mojibake niveaux corrigé** (« Intermediate »/« Intermédiaire »
  propres ✅) · détail cours (sections/leçons/progression) clair · **contenu de leçon réel + lisible** (pas de texte
  invisible) · modal « Détail XP » bien designé.

**🐛 BUGS TROUVÉS on-device (à corriger) :**
- **A1 — Quiz : contenu FAIBLE + franglais** : questions en FR (« Complétez : », « Quel est le sujet principal… »)
  mais contenu/options en EN ; questions auto-générées triviales (Q4 = bonne réponse = **le titre de la leçon**,
  distracteurs « Marketing digital »/« Finance personnelle ») ; options cassées (« lesson, »). → **contenu de cours
  faible** = risque de plainte. Racine = DATA quiz en base (backend). ⏳
- **A2 — « 100% required to proceed » + quiz faible = BLOCAGE** possible du parcours (lesson `[id].tsx:214` : done
  seulement si quiz best_score===100). Un quiz cassé/ambigu ⇒ user coincé ⇒ ne finit pas le cours. **Décision** :
  soit réparer les quiz (data), soit abaisser le seuil / ne pas bloquer la complétion sur le quiz. ⏳
- **A3 — Incohérence i18n niveau** : détail cours = « Intermédiaire » (FR toujours) vs liste = « Intermediate »
  (localisé). Le badge du détail ne localise pas. ⏳ (petit)
- **A4 — Bouton « Start → » en ROUGE** (couleur danger) pour une action positive → or/vert. ⏳ (petit)
- **A5 — Home : « 1163 » cours** (compte les non-publiés, réel 851) + **icônes stats row = tofu** (✓ ▶ ◉, non
  corrigées — j'ai fait la nav, pas la ligne stats). Stats = backend ; icônes stats = app. ⏳
- **A6 — Superposition badge/vignette** sur les cartes cours (« Templates » chevauche le titre). ⏳ (petit)

**🚩 ÉTAPE 7 (payer/s'abonner) — BUG BLOQUANT trouvé :**
- Le **paiement réel** (abonnement) se fait via `coaching.tsx` (LockedScreen → plans **$49/$69/$299** → Stripe
  `lib/stripe.ts` PaymentSheet). MAIS l'onglet **Coaching est `href: null` (CACHÉ)** dans `(tabs)/_layout.tsx:123`.
- **AUCUN CTA** « S'abonner / Passer premium / Débloquer tout » dans Home, Profil, ni sur les cours verrouillés.
- → **Le moment « premier euro » est INATTEIGNABLE.** Seul déblocage visible = **crédits** (pas d'argent).
  Le parcours revenu est cassé à la dernière étape.
- **Fix proposé (touche la monétisation → décision business)** : surfacer un CTA « S'abonner » visible — sur les
  **cours verrouillés** (« Débloque tout avec un abonnement » → écran plans) et/ou Profil/Home ; ou ré-afficher
  l'onglet Coaching. Les plans existent déjà ($49/$69/$299) → à ARBITRER par Marvin (lequel surfacer, où, wording).

## ✅ CORRIGÉ pendant la QA (app-side, dans le prochain build)
- **A5** — Icônes stats Home ✓▶◉ → 📖📚🎙️ (fin du tofu). · **S1** (site) question sécu optionnelle · **S4a** (site) texte join/android.
- (A4 « Start rouge » = couleur d'accent de catégorie, PAS un bug → écarté.)

**Corrigé cette session (dans la tranche)** : gel boot · login-only · zéro create-account · zéro gate complete-profile ·
mojibake niveaux · pop-ups thématisées (emoji) · icônes nav emoji · version affichée. À VÉRIFIER on-device au prochain build.

---

## A. ÉTAT DES LIEUX HONNÊTE (audit 360, 2026-07-05)

### 1. App mobile Marcus (`marcus/app`) — le cœur du funnel
- **GEL DE BOOT (bloquant absolu) — fix en cours de vérification.** L'app installée gelait au
  démarrage (splash figé, login jamais atteint, thread JS 100%). Cause racine trouvée par
  instrumentation on-device : **remontage infini de RootLayout** (`router.replace` tiré pendant le
  splash avant montage du `<Stack>`). Fix commité (`b6dc4df`), **build final en cours** → à valider
  au boot. TANT QUE ÇA NE BOOTE PAS, LE FUNNEL EST MORT.
- Login : logique OK (autofill hints + nav). Reste à tester le login réel une fois l'app bootée.
- Pipeline build/sign/install : ✅ opérationnel (voir CLAUDE.md §3).
- Stack bleeding-edge (RN 0.85 / Expo 56 / edge-to-edge) = source des bugs de boot. Fragile.

### 2. Site marcusvance.com (`Desktop/centurion-next`, Vercel)
- Début du funnel + page download. Historiquement **beaucoup de mocké**, en partie réel désormais.
- **Route download** (`/download/apk`) : résout dynamiquement la dernière **GitHub Release** (repo
  `marcus-vance-network`). ⚠️ Le CI actuel ne PUBLIE PAS en Release (artifact seulement) → à vérifier
  quel APK le site sert réellement.
- **Funnel compte-gated** : lien APK visible seulement si connecté ; gating **client-only**
  (localStorage) → route appelable en direct. Attribution ADS captée à l'inscription et **persistée
  backend** (fait 05/07). Gating dur (cookie/token) = à faire.
- **GA4** : script de mesure conditionné à `NEXT_PUBLIC_GA_MEASUREMENT_ID` (à poser sur Vercel).
- **Stripe sur le site** : `/api/checkout` + `/shop/checkout` existent (checkout `cs_live`). ⚠️
  Contredit la règle « Stripe = app-only ». À trancher/réconcilier (c'est actuellement le seul chemin
  Stripe qui marche → ne pas supprimer sans confirmer que l'in-app fonctionne).

### 3. Backend + LMS (`elise/server`, VPS Hostinger)
- LMS : **2248 cours / ~18000 leçons** en base — MAIS **qualité douteuse** (doublons, stubs,
  contenu fabriqué, organisation incohérente). **Chantier majeur** : « 0 plainte client » impossible
  en l'état. Source de vérité des vrais cours = listicles/docx sur le Drive (à exploiter). Détecteur
  `fabricated` flague ~94 % → calibration à trancher (option sûre ~612 cours vendables).
- Fixes backend commités mais **NON déployés** (canal = scp VPS ; le goulot). Fixes stop-ship déjà
  faits (livraison abo, révocation refund, paywall resources, fuite quiz…).
- **Emails** : templates OK, 3 déclencheurs rétention câblés (fin de cours/certificat/1er crédit).
  🔒 **SMTP PAS configuré en prod** (`SMTP_PASS` absent) → `mailer.py` = no-op → **aucun email ne part**.
- Attribution funnel : ✅ persistée (colonne `profiles.attribution`).
- **Podcasts** : durées réelles (fix R7 le 05/07). Audio muet = repo `mv-podcast-audio` privé → jsdelivr
  404 (décision produit à prendre : proxy backend authentifié vs public).

### 4. Élise — l'OPÉRATEUR du funnel (pas un produit du funnel)
Élise ne se vend pas ; elle **fait tourner et scale** le funnel : **ADS** (`elise_ads_agent` = l'étape
« ADS »), **marketing** (posts/SEO/intel), **mesure/pilotage** (dashboard live GA4/Stripe/Wise/IG/nœuds),
**réseau P2P** (mutualise l'inférence → baisse le coût d'op). → Élise **chevauche J6** (haut de funnel).
Le funnel doit d'abord exister+convertir (J1–J5) ; Élise le fait ensuite **tourner et croître**.
- **App Élise** (`com.elisemobile`, RN 0.75) : ✅ à jour + vérifiée aujourd'hui (boote, chat via cerveau,
  connecteurs DataView live : Email/Drive/Sheets/GA4 chargent de vraies données). DataView = JSON brut à formater.
- **Cerveau** `elise.marcusvance.com` : LIVE. Connecteurs OK sauf : **GA4 = 403** (compte de service sans
  accès à la propriété GA4 → ajouter le SA en Viewer), **Google Ads** (dev token Google, gate), **Meta/
  Instagram** (connecteur codé 05/07, besoin du jeton `IG_ACCESS_TOKEN`+`IG_BUSINESS_ACCOUNT_ID`).
- **Suivi détaillé d'Élise** : `elise_core/CHECKLIST.md` (ce PROGRESS.md reste focalisé funnel Marcus).

### 5. Qualité graphique / contenus
- App : UI soignée (splash animé, thème doré). À revalider une fois l'app bootée.
- Contenus cours : **point faible n°1** (fabriqués/incohérents) — risque direct sur le revenu (remboursements).

---

## B. JALONS PRIORISÉS (du plus proche du revenu au moins critique)

- [x] ✅ **J1 — L'app BOOTE (05/07, VÉRIFIÉ on-device)** : après le fix du remontage infini de RootLayout,
      l'app dépasse le splash et s'ouvre sur l'écran de sélection de langue (écran interactif réel).
      Preuve : uiautomator dumpe (statique) + thread JS `mqt_v_js` à **0% CPU** (avant : 100% en boucle).
      APK signé installé sur l'Oukitel. Le gel total est éliminé. (Login réel = à tester dans J2.)
- [ ] 🔄 **J2 — Parcours nouvel-user (05/07, largement vérifié)** : boot ✓ → sélection langue ✓ → onboarding
      (6 slides, EN, soigné) ✓ → **login RÉUSSI** ✓ (le bug login est mort avec le gel). **BLOCAGE TROUVÉ+FIXÉ** :
      gate « Activate license » — un nouvel user n'avait AUCUN moyen d'obtenir une clé → funnel mort. Fix :
      **auto-grant de licence à l'inscription** (`grant_signup_license`, clé `MV-XXXX-XXXX-XXXX`, plan reste
      `member`), testé e2e local. Contenu cours **vérifié réel via API** (voir J3). **RESTE** : (a) déployer le
      fix licence en prod (J5) ; (b) finir le tap-through on-device (bloqué : ADB déconnecté, wireless debugging
      coupé côté tél → mDNS vide). Aussi noté : masque de saisie licence de l'app = 3 groupes (compatible avec
      les clés auto-générées ; incompatible avec les vieilles clés TEST à 2 groupes — sans impact vu l'auto-grant).
- [x] ✅ **J3 — Le catalogue VENDABLE est déjà propre (05/07, vérifié via API prod)** : **851 cours publiés**
      (sur 2248 ; le reste = non-publié/tenu). Échantillon de 8 cours : 8-20 leçons chacun, **0 leçon vide**,
      contenu réel 665-2779 c/leçon, titres cohérents et pro, excerpts engageants. Le « fabriqué » (~1400) est
      bien TENU hors publication. → le set live est vendable en l'état. (Reste plus tard : quiz/certificats à
      revérifier, et re-scan périodique pour qu'aucun fabriqué ne fuite en publication.)
- [ ] ⏳ **J4 — Chemin de PAIEMENT fonctionnel** : trancher Stripe app-only vs site, vérifier un achat
      test bout-en-bout (sandbox), livraison de l'accès après paiement.
- [ ] ⏳ **J5 — Déployer les fixes backend** (scp VPS) + **SMTP prod** (sinon 0 email de cycle de vie).
- [ ] ⏳ **J6 — Top of funnel** : site download opérationnel (bon APK servi), GA4 mesuré, attribution ADS
      persistée exploitée, gating dur du download.
- [ ] ⏳ **J7 — Réseau P2P / Élise ops** : connecteurs (GA4 403, jeton Meta/IG), pilotage.

---

## C. DÉCISIONS ACTÉES
- Build app = GitHub Actions (laptop OOM). APK non signé → signé en local (debug keystore).
- Déploiement backend/cerveau = scp VPS (Render mort).
- App Élise = RN 0.75 (stable) ; app Marcus = RN 0.85 (fragile, source des gels).

## D. BUGS CONNUS / PIÈGES
- APK CI = non signé (signer en local). Job CI marqué `failure` à cause de l'upload Render (ignorer).
- `screencap` = noir (FLAG_SECURE) → uiautomator. uiautomator échoue pendant une animation (splash).
- RN 0.85 edge-to-edge : `<StatusBar>` runtime + nav pendant splash = gels (corrigés).
- SMTP prod absent → aucun email. GA4 403 (SA sans accès propriété).
