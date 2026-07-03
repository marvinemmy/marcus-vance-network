/**
 * Cache de données NON sensibles (listes de cours/podcasts, snapshots offline).
 *
 * ⚠️ Stocké sur le SYSTÈME DE FICHIERS (expo-file-system), PAS dans SecureStore.
 * SecureStore (Android Keystore) est chiffré, limité (~2 Ko/entrée) et destiné
 * aux SECRETS (token d'auth) — l'y utiliser pour des blobs JSON volumineux
 * échouait silencieusement sur beaucoup d'appareils (cache jamais persisté) et
 * gaspillait du CPU de chiffrement. Le FS n'a pas ces limites.
 */
import * as FileSystem from 'expo-file-system/legacy'

const TTL_MS = 5 * 60 * 1000 // 5 minutes

type CacheEntry<T> = { data: T; ts: number }

// Répertoire dédié sous le cache app (purgé par l'OS si besoin d'espace).
const CACHE_DIR = (FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '') + 'mvcache/'

let _dirReady: Promise<void> | null = null
async function ensureDir(): Promise<void> {
  if (!_dirReady) {
    _dirReady = (async () => {
      try {
        const info = await FileSystem.getInfoAsync(CACHE_DIR)
        if (!info.exists) await FileSystem.makeDirectoryAsync(CACHE_DIR, { intermediates: true })
      } catch {}
    })()
  }
  return _dirReady
}

// Nom de fichier sûr à partir d'une clé logique.
function fileFor(key: string): string {
  return CACHE_DIR + key.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json'
}

async function readJson<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    await ensureDir()
    const uri = fileFor(key)
    const info = await FileSystem.getInfoAsync(uri)
    if (!info.exists) return null
    const raw = await FileSystem.readAsStringAsync(uri)
    return JSON.parse(raw) as CacheEntry<T>
  } catch { return null }
}

async function writeJson<T>(key: string, entry: CacheEntry<T>): Promise<void> {
  try {
    await ensureDir()
    await FileSystem.writeAsStringAsync(fileFor(key), JSON.stringify(entry))
  } catch {}
}

async function deleteJson(key: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(fileFor(key), { idempotent: true })
  } catch {}
}

export async function getCached<T>(key: string): Promise<T | null> {
  const entry = await readJson<T>('cache_' + key)
  if (!entry) return null
  if (Date.now() - entry.ts > TTL_MS) return null
  return entry.data
}

export async function setCached<T>(key: string, data: T): Promise<void> {
  await writeJson('cache_' + key, { data, ts: Date.now() })
}

export async function clearCache(key?: string): Promise<void> {
  if (key) await deleteJson('cache_' + key)
}

// ── Offline snapshot — no TTL, persists indefinitely for offline use ──────────

export async function getOffline<T>(key: string): Promise<T | null> {
  const entry = await readJson<T>('offline_' + key)
  return entry ? entry.data : null
}

export async function setOffline<T>(key: string, data: T): Promise<void> {
  await writeJson('offline_' + key, { data, ts: Date.now() })
}

// ─────────────────────────────────────────────────────────────────────────────

const ALL_CACHE_KEYS = ['courses_list', 'podcasts_list', 'courses_list_v3', 'courses_list_v4', 'podcasts_v2']
const ALL_PREFS_KEYS = ['mv_recent_searches']

export async function clearAllCaches(): Promise<void> {
  await Promise.allSettled([
    ...ALL_CACHE_KEYS.map(k => deleteJson('cache_' + k)),
    ...ALL_CACHE_KEYS.map(k => deleteJson('offline_' + k)),
    // mv_recent_searches vivait dans SecureStore — best-effort import paresseux
    ...ALL_PREFS_KEYS.map(async k => {
      try {
        const SS = await import('expo-secure-store')
        await SS.deleteItemAsync(k).catch(() => {})
      } catch {}
    }),
  ])
}
