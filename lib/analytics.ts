import { api } from './api-client'
import * as Device from 'expo-device'
import * as SecureStore from 'expo-secure-store'
import Constants from 'expo-constants'

// On ne cible que les appareils Android dans nos ads — guard sur toutes les fonctions d'attribution
const IS_ANDROID = Device.osName === 'Android'

// Toutes les fonctions swallow silencieusement leurs erreurs pour ne jamais crasher l'app

// ⚠️ MESURE (bug corrigé) : trackAppOpen/trackLocation/trackContentView/
// trackDownloadEvent écrivaient dans db.from('app_sessions'|'user_locations'|
// 'content_views'|'download_events'), qui sont dans api-client SILENT_TABLES →
// l'écriture était AVALÉE, aucun appel réseau : ouvertures / rétention / géo /
// téléchargements n'étaient JAMAIS mesurés. Le backend N'EXPOSE PAS d'endpoint REST
// dédié pour ces 4 tables (seuls existent /api/analytics/install, /event, /purchase,
// cf. server/app_routers/credits_router.py). On route donc ces events vers l'endpoint
// funnel générique RÉEL /api/analytics/event (table funnel_events).
//   → CE QUI MANQUE CÔTÉ BACKEND pour une mesure de premier niveau : des endpoints
//     (ou l'ingestion depuis funnel_events) peuplant app_sessions / content_views /
//     user_locations / download_events. NB : db.analytics.track_purchase LIT
//     app_sessions & content_views pour segmenter les acheteurs — tant que ces tables
//     ne sont pas peuplées, ces compteurs de segmentation restent à 0.

export async function trackAppOpen(userId: string) {
  const deviceInfo = {
    device_model:      Device.modelName,
    device_os:         Device.osName,
    device_os_version: Device.osVersion,
    app_version:       Constants.expoConfig?.version ?? '1.0.0',
  }
  // 1) `app_sessions` = table de RÉTENTION/segmentation (lue par track_purchase pour
  // segmenter les acheteurs, et par les calculs J1/J7/J30). L'endpoint dédié
  // `POST /api/session` existait mais le client ne l'appelait JAMAIS → table vide →
  // segmentation acheteurs et rétention à zéro. On le branche enfin ici.
  try {
    await api('/api/session', { method: 'POST', body: JSON.stringify(deviceInfo) })
  } catch {}
  // 2) Event funnel générique (conservé : peut alimenter des tableaux funnel séparés).
  try {
    await api('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({ event: 'app_open', properties: deviceInfo }),
    })
  } catch {}
}

// Clé SecureStore où l'on cache le code pays ISO2 dérivé de la géo IP. Réutilisé
// par d'autres modules (ex. useNodeService) pour ne PAS coder le pays en dur.
export const GEO_COUNTRY_KEY = 'mv_geo_country'

export async function trackLocation(userId: string) {
  try {
    const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return
    const data = await res.json()
    // Cache du pays (ISO2) pour les autres modules — géo IP fetchée une seule fois ici.
    const iso2 = data.country_code ?? data.country ?? null
    if (iso2) { try { await SecureStore.setItemAsync(GEO_COUNTRY_KEY, String(iso2)) } catch {} }
    if (!data.city && !data.country_name) return
    // Routé vers l'endpoint funnel réel (voir note en tête de fichier) : la table
    // 'user_locations' n'a pas d'endpoint REST dédié → une insertion via db.from()
    // partait en SILENT (jamais envoyée). L'event 'location' transmet la géo au backend.
    await api('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({
        event: 'location',
        properties: {
          city:    data.city ?? null,
          country: data.country_name ?? null,
          country_code: iso2,
        },
      }),
    })
  } catch {}
}

export async function trackDownloadEvent(userId: string, itemId: string, itemType: 'podcast' | 'course') {
  try {
    await api('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({
        event: 'download',
        properties: { item_id: itemId, item_type: itemType },
      }),
    })
  } catch {}
}

export async function trackContentView(userId: string, itemId: string, itemType: 'podcast' | 'course' | 'lesson') {
  try {
    await api('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({
        event: 'content_view',
        properties: { item_id: itemId, item_type: itemType },
      }),
    })
  } catch {}
}

// ⚠️ ENREGISTREMENT DU PUSH TOKEN — SOURCE UNIQUE = `lib/notificationsApi.ts`.
// Il existait ici un second système (`registerPushToken`/`updateLastSeen`/
// `markTokenInactive`) qui écrivait dans la table `device_tokens` — mais celle-ci est
// dans `SILENT_TABLES` (api-client) : ces écritures étaient AVALÉES, aucun appel réseau.
// C'était donc du code MORT qui donnait l'illusion d'un enregistrement redondant. Le
// SEUL enregistrement réel passe par `/api/notifications/register`
// (`notificationsApi.registerForPushNotifications` + `updatePushTokenLastSeen`). Ces
// fonctions mortes ont été retirées pour lever l'ambiguïté (le backend n'expose pas
// d'endpoint `device_tokens` : rien à unifier vers, seulement à supprimer).

export async function updateStreak(): Promise<number> {
  try {
    const today = new Date().toDateString()
    const [lastOpenRaw, streakRaw] = await Promise.all([
      SecureStore.getItemAsync('mv_last_open_date'),
      SecureStore.getItemAsync('mv_streak'),
    ])
    const streak = parseInt(streakRaw ?? '0', 10) || 0
    if (lastOpenRaw === today) return streak

    let newStreak = 1
    if (lastOpenRaw) {
      const diffMs = new Date(today).getTime() - new Date(lastOpenRaw).getTime()
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))
      newStreak = diffDays === 1 ? streak + 1 : 1
    }
    await Promise.all([
      SecureStore.setItemAsync('mv_last_open_date', today),
      SecureStore.setItemAsync('mv_streak', newStreak.toString()),
    ])
    return newStreak
  } catch { return 0 }
}

export async function getStreak(): Promise<number> {
  try {
    const today = new Date().toDateString()
    const [lastOpenRaw, streakRaw] = await Promise.all([
      SecureStore.getItemAsync('mv_last_open_date'),
      SecureStore.getItemAsync('mv_streak'),
    ])
    if (!lastOpenRaw || !streakRaw) return 0
    const diffMs = new Date(today).getTime() - new Date(lastOpenRaw).getTime()
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24))
    return diffDays <= 1 ? parseInt(streakRaw, 10) || 0 : 0
  } catch { return 0 }
}

/**
 * Streak SERVEUR = source de vérité. `profiles.streak_days` est mis à jour par les
 * hooks d'activité (leçon/podcast) et c'est CETTE série que le gel de streak
 * (`/api/streak/freeze`) et le rappel push utilisent. L'affichage lisait, lui, la
 * série CLIENT (SecureStore, incrémentée à l'OUVERTURE) → deux sources divergentes :
 * on pouvait geler un chiffre différent de celui affiché, et la série était perdue au
 * changement d'appareil. On unifie l'affichage sur le serveur.
 *
 * On mémorise la dernière valeur serveur connue (`mv_streak_server`) pour rester
 * cohérent hors-ligne, puis on retombe sur la série locale appareil en tout dernier
 * recours. Ne lève jamais. À utiliser partout où une série est AFFICHÉE.
 */
export async function getServerStreak(): Promise<number> {
  try {
    const res = await api('/api/streak/status')
    const n = Number(res?.streak_days)
    if (Number.isFinite(n) && n >= 0) {
      try { await SecureStore.setItemAsync('mv_streak_server', String(n)) } catch {}
      return n
    }
  } catch {}
  // Repli hors-ligne : dernière valeur serveur connue, sinon série locale appareil.
  try {
    const cached = await SecureStore.getItemAsync('mv_streak_server')
    if (cached != null) return parseInt(cached, 10) || 0
  } catch {}
  return getStreak()
}

/**
 * Remet le streak à zéro. Le streak est stocké au niveau APPAREIL (SecureStore),
 * donc un nouveau compte sur un téléphone déjà utilisé héritait du streak existant
 * (ex. « 2 jours de suite » sur un compte neuf). À appeler à la création de compte
 * et à la déconnexion pour que le streak reparte de zéro par compte.
 */
export async function resetStreak(): Promise<void> {
  try {
    await Promise.all([
      SecureStore.deleteItemAsync('mv_last_open_date'),
      SecureStore.deleteItemAsync('mv_streak'),
      SecureStore.deleteItemAsync('mv_streak_server'),
      SecureStore.deleteItemAsync('mv_daily_server'),
    ])
  } catch {}
}

// ── DAILY CHALLENGES (rétention, idée SkillQuest) ─────────────────────────────
// Suivi RÉEL de l'activité du jour, stocké au niveau appareil (SecureStore), remis
// à zéro automatiquement au changement de jour. Aucune donnée fabriquée : les
// compteurs ne montent que quand l'utilisateur termine vraiment une leçon / réussit
// un quiz. Objectif quotidien par défaut = 2 leçons (réglable via setDailyGoal).

// `lessonIds`/`quizIds` = anti-farm : liste des leçons/quiz DÉJÀ comptés aujourd'hui.
// Retenter un quiz déjà réussi (ou re-marquer une leçon terminée) ne doit PAS
// re-créditer l'objectif quotidien — on ne compte qu'à la 1re complétion réelle du
// jour, dédupliqué par identifiant de leçon. Réinitialisé automatiquement au
// changement de jour (nouvel objet renvoyé par _readDaily).
export type DailyProgress = { date: string; lessons: number; quizzesPassed: number; bestScore: number; goal: number; lessonIds?: string[]; quizIds?: string[] }

const DAILY_KEY = 'mv_daily'
const GOAL_KEY = 'mv_daily_goal'
const DEFAULT_GOAL = 2

async function _readDaily(): Promise<DailyProgress> {
  const today = new Date().toDateString()
  let goal = DEFAULT_GOAL
  try {
    const g = await SecureStore.getItemAsync(GOAL_KEY)
    if (g) goal = Math.max(1, parseInt(g, 10) || DEFAULT_GOAL)
  } catch {}
  try {
    const raw = await SecureStore.getItemAsync(DAILY_KEY)
    if (raw) {
      const d = JSON.parse(raw) as DailyProgress
      if (d.date === today) return { ...d, goal }
    }
  } catch {}
  return { date: today, lessons: 0, quizzesPassed: 0, bestScore: 0, goal }
}

async function _writeDaily(d: DailyProgress): Promise<void> {
  try { await SecureStore.setItemAsync(DAILY_KEY, JSON.stringify(d)) } catch {}
}

/** Renvoie la progression du jour (remise à zéro si nouveau jour). LOCALE (repli). */
export async function getDailyProgress(): Promise<DailyProgress> {
  return _readDaily()
}

/**
 * Progression des défis du jour SERVEUR = source de vérité. Le backend la DÉRIVE de
 * l'activité réelle (`/api/daily-challenges` : leçons complétées + quiz réussis
 * aujourd'hui) → cohérente multi-appareils, survit à la réinstallation, et exploitable
 * pour le ciblage push. On cache la dernière valeur pour l'affichage hors-ligne, repli
 * final sur le compteur local appareil. Ne lève jamais.
 */
export async function getDailyProgressServer(): Promise<DailyProgress> {
  const today = new Date().toDateString()
  try {
    const r = await api('/api/daily-challenges')
    const d: DailyProgress = {
      date: today,
      lessons: Number(r?.lessons ?? 0),
      quizzesPassed: Number(r?.quizzes_passed ?? 0),
      bestScore: Number(r?.best_score ?? 0),
      goal: Math.min(10, Math.max(1, Number(r?.goal ?? DEFAULT_GOAL) || DEFAULT_GOAL)),
    }
    try { await SecureStore.setItemAsync('mv_daily_server', JSON.stringify(d)) } catch {}
    return d
  } catch {}
  try {
    const cached = await SecureStore.getItemAsync('mv_daily_server')
    if (cached) { const d = JSON.parse(cached) as DailyProgress; return { ...d, date: today } }
  } catch {}
  return _readDaily()
}

/** Règle l'objectif quotidien côté SERVEUR (persisté par compte), + repli local aligné. */
export async function setDailyGoalServer(n: number): Promise<void> {
  const goal = Math.min(10, Math.max(1, Math.round(n)))
  try { await api('/api/daily-challenges/goal', { method: 'PUT', body: JSON.stringify({ goal }) }) } catch {}
  await setDailyGoal(goal)
}

/**
 * À appeler quand une leçon est réellement terminée. Passe `lessonId` pour la
 * déduplication anti-farm : une même leçon ne compte qu'UNE fois par jour, même si
 * l'utilisateur la re-marque terminée ou retente son quiz. Sans `lessonId`, l'ancien
 * comportement (incrément systématique) est conservé pour compat.
 */
export async function recordLessonToday(lessonId?: string): Promise<void> {
  const d = await _readDaily()
  if (lessonId) {
    const ids = d.lessonIds ?? []
    if (ids.includes(lessonId)) return // déjà compté aujourd'hui → anti-farm
    d.lessonIds = [...ids, lessonId]
  }
  d.lessons += 1
  await _writeDaily(d)
}

/**
 * À appeler quand un quiz est réellement réussi (score en %). Passe `lessonId` pour
 * la déduplication anti-farm : réussir de nouveau un quiz déjà validé le même jour
 * ne recompte pas l'objectif quotidien.
 */
export async function recordQuizPassToday(score: number, lessonId?: string): Promise<void> {
  const d = await _readDaily()
  if (lessonId) {
    const ids = d.quizIds ?? []
    if (ids.includes(lessonId)) return // déjà compté aujourd'hui → anti-farm
    d.quizIds = [...ids, lessonId]
  }
  d.quizzesPassed += 1
  d.bestScore = Math.max(d.bestScore, Math.round(score) || 0)
  await _writeDaily(d)
}

/** Objectif quotidien de leçons (1–10). */
export async function setDailyGoal(n: number): Promise<void> {
  try { await SecureStore.setItemAsync(GOAL_KEY, String(Math.min(10, Math.max(1, Math.round(n))))) } catch {}
}

/**
 * Remonte les réponses du tunnel de setup (`(auth)/setup.tsx`).
 *
 * `source` = « Où as-tu découvert Marcus Vance ? ». C'est la seule donnée qui dise quel canal
 * ramène des gens — l'`utm_*` ne voit ni le bouche-à-oreille, ni « vu sur TikTok ». Elle était
 * écrite dans le SecureStore de l'appareil, et s'arrêtait là : on la demandait à l'utilisateur,
 * et on la jetait. Le serveur la range à côté de l'attribution pub
 * (`profiles.attribution.declared_source`), lisible via `GET /admin/acquisition`.
 *
 * Silencieux par construction : une réponse d'onboarding perdue ne doit jamais casser l'entrée
 * dans l'app. Le SecureStore garde la copie locale.
 */
export async function sendSetupAnswers(answers: Record<string, string>): Promise<void> {
  try {
    await api('/api/onboarding/answers', {
      method: 'POST',
      body: JSON.stringify({
        source: answers.source ?? null,
        focus: answers.focus ?? null,
        why: answers.why ?? null,
        level: answers.level ?? null,
        commit: answers.commit ?? null,
      }),
    })
  } catch {}
}

// ── TRACKING INSTALL & FUNNEL ─────────────────────────────────────────────────

/**
 * Appelé une seule fois au premier lancement (vérifié via SecureStore).
 * Envoie device + géo au backend pour constituer le profil d'install.
 */
export async function trackInstall(userId: string): Promise<void> {
  try {
    const alreadyTracked = await SecureStore.getItemAsync('mv_install_tracked')
    if (alreadyTracked) return
    if (!IS_ANDROID) return

    // Géo via IP (même source que trackLocation)
    let country: string | null = null
    let city: string | null = null
    let ip: string | null = null
    try {
      const geo = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000) })
      if (geo.ok) {
        const geoData = await geo.json()
        country = geoData.country_name ?? null
        city = geoData.city ?? null
        ip = geoData.ip ?? null
      }
    } catch {}

    await api('/api/analytics/install', {
      method: 'POST',
      body: JSON.stringify({
        device_model:      Device.modelName,
        device_brand:      Device.brand,
        device_os:         Device.osName,
        device_os_version: Device.osVersion,
        device_memory_mb:  Device.totalMemory
          ? Math.round(Device.totalMemory / (1024 * 1024))
          : null,
        app_version: Constants.expoConfig?.version ?? '1.0.0',
        country,
        city,
        ip,
      }),
    })

    await SecureStore.setItemAsync('mv_install_tracked', '1')
  } catch {}
}

/**
 * Event funnel générique — vue offre, clic bouton, etc.
 * event: 'unlimited_view' | 'unlimited_tap_buy' | 'gems_view' | 'gems_tap_buy' | string
 */
export async function trackFunnelEvent(
  userId: string,
  event: string,
  properties: Record<string, unknown> = {}
): Promise<void> {
  try {
    await api('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({ event, properties }),
    })
  } catch {}
}

/**
 * Appelé quand l'utilisateur voit la page/modal d'offre unlimited.
 */
export async function trackUnlimitedView(userId: string): Promise<void> {
  await trackFunnelEvent(userId, 'unlimited_view')
}

/**
 * Appelé après confirmation de paiement réussi (Stripe confirm OK).
 * Envoie un snapshot device pour le profil acheteur.
 */
export async function trackPurchaseComplete(
  userId: string,
  productType: string,
  priceUsd: number
): Promise<void> {
  try {
    await api('/api/analytics/purchase', {
      method: 'POST',
      body: JSON.stringify({
        product_type:     productType,
        price_usd:        priceUsd,
        device_model:     Device.modelName,
        device_brand:     Device.brand,
        device_memory_mb: Device.totalMemory
          ? Math.round(Device.totalMemory / (1024 * 1024))
          : null,
      }),
    })
  } catch {}
}
