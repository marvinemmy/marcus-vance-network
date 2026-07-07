import { db } from './api-client'
import { api } from './api-client'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import Constants from 'expo-constants'

// On ne cible que les appareils Android dans nos ads — guard sur toutes les fonctions d'attribution
const IS_ANDROID = Device.osName === 'Android'

// Toutes les fonctions swallow silencieusement leurs erreurs pour ne jamais crasher l'app

export async function trackAppOpen(userId: string) {
  try {
    await db.from('app_sessions').insert({
      user_id: userId,
      device_model: Device.modelName,
      device_os: Device.osName,
      device_os_version: Device.osVersion,
      app_version: Constants.expoConfig?.version ?? '1.0.0',
      opened_at: new Date().toISOString(),
    })
  } catch {}
}

export async function trackLocation(userId: string) {
  try {
    const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return
    const data = await res.json()
    if (!data.city && !data.country_name) return
    await db.from('user_locations').upsert({
      user_id: userId,
      city: data.city ?? null,
      country: data.country_name ?? null,
      ip: data.ip ?? null,
      updated_at: new Date().toISOString(),
    })
  } catch {}
}

export async function trackDownloadEvent(userId: string, itemId: string, itemType: 'podcast' | 'course') {
  try {
    await db.from('download_events').insert({
      user_id: userId,
      item_id: itemId,
      item_type: itemType,
      downloaded_at: new Date().toISOString(),
    })
  } catch {}
}

export async function trackContentView(userId: string, itemId: string, itemType: 'podcast' | 'course' | 'lesson') {
  try {
    await db.from('content_views').insert({
      user_id: userId,
      item_id: itemId,
      item_type: itemType,
      viewed_at: new Date().toISOString(),
    })
  } catch {}
}

export async function registerPushToken(userId: string) {
  try {
    if (!Device.isDevice) return
    if (!IS_ANDROID) return
    const { status: existing } = await Notifications.getPermissionsAsync()
    let finalStatus = existing
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync()
      finalStatus = status
    }
    if (finalStatus !== 'granted') return
    const projectId = Constants.expoConfig?.extra?.eas?.projectId
    if (!projectId) return
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    await db.from('device_tokens').upsert({
      user_id: userId,
      token,
      platform: Device.osName ?? 'android',
      device_model: Device.modelName,
      app_version: Constants.expoConfig?.version ?? '1.0.0',
      active: true,
      last_seen_at: new Date().toISOString(),
      registered_at: new Date().toISOString(),
    })
  } catch {}
}

export async function updateLastSeen(userId: string) {
  try {
    await db.from('device_tokens')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('active', true)
  } catch {}
}

export async function markTokenInactive(token: string) {
  try {
    await db.from('device_tokens')
      .update({ active: false, uninstalled_at: new Date().toISOString() })
      .eq('token', token)
  } catch {}
}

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

/** Renvoie la progression du jour (remise à zéro si nouveau jour). */
export async function getDailyProgress(): Promise<DailyProgress> {
  return _readDaily()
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
