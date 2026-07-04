/**
 * Sync offline : télécharge en background tous les podcasts/cours débloqués.
 * Lancé au démarrage — fire-and-forget, ne bloque jamais l'UI.
 */
import * as FileSystem from 'expo-file-system/legacy'
import NetInfo from '@react-native-community/netinfo'
import { api } from './api-client'
import { isDownloaded, downloadAudio } from './downloads'
import { getCached, setCached, setOffline } from './cache'

let _syncRunning = false

/** Vrai uniquement sur WiFi connecté (jamais sur données mobiles). */
async function isWifi(): Promise<boolean> {
  try {
    const net = await NetInfo.fetch()
    return net.type === 'wifi' && net.isConnected === true
  } catch { return false }
}

async function isOnline(): Promise<boolean> {
  try {
    const ping = process.env.EXPO_PUBLIC_API_URL ?? 'https://api.marcusvance.com'
    const res = await fetch(ping, { method: 'HEAD', signal: AbortSignal.timeout(4000) })
    return res.ok || res.status < 500
  } catch { return false }
}

/**
 * Lance la sync complète en background.
 * Idempotent — ignoré si déjà en cours.
 */
export async function syncOfflineContent() {
  if (_syncRunning) return
  _syncRunning = true
  try {
    if (!await isOnline()) return
    // En parallèle : audio podcasts + texte cours
    await Promise.allSettled([
      _syncPodcastAudio(),
      _syncCourseText(),
    ])
  } finally {
    _syncRunning = false
  }
}

/** Télécharge les MP3 des épisodes débloqués non encore en cache local */
async function _syncPodcastAudio() {
  try {
    // Le téléchargement audio est lourd : on ne le lance QUE sur WiFi, jamais sur
    // données mobiles (sinon on consomme le forfait data de l'utilisateur sans son
    // accord). Le cache texte des cours (léger) n'est pas concerné par cette garde.
    if (!await isWifi()) return
    const episodes: any[] = await api('/api/podcasts/all')
    if (!Array.isArray(episodes)) return

    const toSync = episodes.filter(ep =>
      ep.is_accessible && ep.audio_url && typeof ep.audio_url === 'string'
    )

    // Téléchargement séquentiel pour ne pas saturer la connexion
    for (const ep of toSync) {
      try {
        if (await isDownloaded(ep.id)) continue
        await downloadAudio(ep.id, ep.audio_url)
      } catch {
        // Ignore les erreurs individuelles (réseau, espace, etc.)
      }
    }
  } catch {}
}

const COURSE_CACHE_TTL_MS = 6 * 60 * 60 * 1000 // 6h

/** Cache les données texte des cours pour la navigation offline (rafraîchi toutes les 6h) */
async function _syncCourseText() {
  try {
    const cached = await getCached<any[]>('courses_list_v4')
    const lastSync = await getCached<number>('courses_list_v4_synced_at')
    const age = lastSync ? Date.now() - lastSync : Infinity
    if (cached?.length && age < COURSE_CACHE_TTL_MS) return

    const res = await api('/api/courses/filtered?per_page=50&page=1')
    const courses = Array.isArray(res) ? res : (res?.courses ?? [])
    if (courses.length > 0) {
      await setCached('courses_list_v4', courses)
      await setCached('courses_list_v4_synced_at', Date.now())
      await setOffline('courses_list_v4', courses)
    }
  } catch {}
}

/** Retourne le nombre de fichiers audio disponibles hors ligne */
export async function offlineAudioCount(): Promise<number> {
  try {
    const dir = FileSystem.documentDirectory + 'downloads/'
    const info = await FileSystem.getInfoAsync(dir)
    if (!info.exists) return 0
    const files = await FileSystem.readDirectoryAsync(dir)
    return files.filter(f => f.endsWith('.mp3')).length
  } catch { return 0 }
}
