/**
 * notificationsApi.ts — Push notification setup for Marcus Vance app.
 * Requests permission, fetches the Expo push token, and registers it
 * with the Marcus Vance backend (/api/notifications/register).
 *
 * Also exports setupNotificationHandlers() to configure how incoming
 * notifications are displayed while the app is in the foreground.
 */

import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import { router } from 'expo-router'
import { api } from './api-client'

// ── Notification display handler ──────────────────────────────────────────────

/**
 * Call once at app startup (before any navigation) to configure how the app
 * handles notifications received while it is foregrounded.
 */
export function setupNotificationHandlers(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })
}

// ── Tap → navigation (deep-link routing) ──────────────────────────────────────

/**
 * Route un tap sur une notification vers le bon écran, à partir de son `data.type`.
 *
 * Le backend (`server/notifications.py`) tague CHAQUE push d'un `type`. Avant, SEUL `dm`
 * était routé → tous les autres pushes (rappel de série, résultat de ligue, nouveau
 * cours, badge, seuil de crédits…) ouvraient l'app sur l'accueil, sans amener sur le
 * contenu qui a motivé le tap : rétention gâchée à la dernière marche. On mappe donc
 * chaque `type` réel vers son écran.
 *
 * Best-effort : toute erreur (navigation pas encore montée, data absente) est avalée —
 * une notif qui n'ouvre rien ne doit jamais faire crasher l'app.
 */
function routeFromNotificationData(data: any): void {
  try {
    if (!data || typeof data !== 'object') return
    const type = String((data as any).type || '')
    switch (type) {
      case 'dm': {
        const peerId = String((data as any).peer_id || (data as any).peerId || '')
        router.push(peerId ? { pathname: '/messages/[peerId]', params: { peerId } } : ('/messages' as any))
        return
      }
      // Série de jours → écran Streak (rappel « garde ta flamme »).
      case 'streak_reminder':
        router.push('/streak' as any); return
      // Classement hebdomadaire → écran Ligue (« défends ton rang », résultat de ligue).
      case 'league_result':
      case 'weekly_recap':
        router.push('/(tabs)/league' as any); return
      // Récompense / progression → Profil (badges, XP, rang).
      case 'badge_earned':
        router.push('/(tabs)/profile' as any); return
      // Nouveau contenu → sa bibliothèque.
      case 'new_course':
        router.push('/(tabs)/courses' as any); return
      case 'new_article':
        router.push('/(tabs)/blog' as any); return
      case 'new_member':
        router.push('/(tabs)/community' as any); return
      // Seuil de crédits atteint → boutique (convertir la relance en action).
      case 'credit_threshold':
        router.push('/shop' as any); return
      // Type inconnu / absent : accueil plutôt qu'un cul-de-sac.
      default:
        router.push('/(tabs)' as any); return
    }
  } catch {
    // Navigation indisponible / data malformée → on ignore.
  }
}

let _responseSub: Notifications.Subscription | null = null

/**
 * Branche le routage des taps sur notification. À appeler une fois au démarrage (après
 * que la navigation racine est montée). Gère les deux cas :
 *   - app FERMÉE puis ouverte via la notif → `getLastNotificationResponseAsync`
 *     (léger différé pour laisser la stack de navigation se monter) ;
 *   - app EN TÂCHE DE FOND / active → écouteur `addNotificationResponseReceivedListener`.
 * Renvoie une fonction de nettoyage.
 */
export function setupNotificationResponseRouting(): () => void {
  try {
    // Cold-start : l'app a été ouverte en tapant une notif.
    Notifications.getLastNotificationResponseAsync()
      .then((resp) => {
        const data = resp?.notification?.request?.content?.data
        if (data) setTimeout(() => routeFromNotificationData(data), 400)
      })
      .catch(() => {})

    // App déjà lancée : tap pendant qu'elle tourne (foreground/background).
    _responseSub = Notifications.addNotificationResponseReceivedListener((resp) => {
      routeFromNotificationData(resp?.notification?.request?.content?.data)
    })
  } catch {
    // expo-notifications indisponible (simulateur, permission) → no-op.
  }
  return () => {
    try { _responseSub?.remove() } catch {}
    _responseSub = null
  }
}

// ── Token registration ─────────────────────────────────────────────────────────

/**
 * Request push notification permission, fetch the Expo push token, and
 * register it with the server.  Silently no-ops on simulators or if permission
 * is denied — never throws.
 */
export async function registerForPushNotifications(): Promise<void> {
  try {
    // Physical device required for push tokens
    if (!Device.isDevice) return

    // Check / request permission
    const { status: existing } = await Notifications.getPermissionsAsync()
    let finalStatus = existing
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync()
      finalStatus = status
    }
    if (finalStatus !== 'granted') return

    // Expo projectId is required to get a push token
    const projectId = Constants.expoConfig?.extra?.eas?.projectId
    if (!projectId) return

    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    if (!token) return

    // Register with the Marcus Vance backend
    await api('/api/notifications/register', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: (Device.osName ?? 'android').toLowerCase(),
        device_model: Device.modelName ?? '',
        app_version: Constants.expoConfig?.version ?? '1.0.0',
      }),
    })
  } catch {
    // Swallow all errors — notifications are non-critical
  }
}

// ── Convenience: update last-seen timestamp ────────────────────────────────────

/**
 * Silently update the last_seen_at timestamp for all active device tokens.
 * Call on every app open to keep streak / inactivity checks accurate.
 */
export async function updatePushTokenLastSeen(): Promise<void> {
  try {
    if (!Device.isDevice) return
    const projectId = Constants.expoConfig?.extra?.eas?.projectId
    if (!projectId) return
    const { status } = await Notifications.getPermissionsAsync()
    if (status !== 'granted') return
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    if (!token) return
    // POST to register endpoint — ON CONFLICT updates last_seen_at
    await api('/api/notifications/register', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: (Device.osName ?? 'android').toLowerCase(),
        device_model: Device.modelName ?? '',
        app_version: Constants.expoConfig?.version ?? '1.0.0',
      }),
    })
  } catch {}
}
