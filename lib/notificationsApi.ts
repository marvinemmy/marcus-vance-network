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
