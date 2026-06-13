// Podcast catalog fetched from jsDelivr CDN (GitHub-backed, free, no quota).
// Replaces Supabase podcast queries so the app works even when Supabase is locked.

const CDN_URL = 'https://cdn.jsdelivr.net/gh/marvinemmy/mv-podcast-audio@main/podcasts.json'

export type CdnEpisode = {
  id: string
  slug: string
  series_title: string
  episode_number: number
  episode_title: string
  description: string | null
  duration_sec: number | null
  audio_url: string
  artwork_url: string | null
  thumbnail_url?: string | null
  category: string | null
  published_at: string
  min_contribution: number | null
}

let _cache: CdnEpisode[] | null = null
let _lastFetchFailed = false

export function podcastCdnFailed(): boolean {
  return _lastFetchFailed
}

export async function fetchPodcastCatalog(): Promise<CdnEpisode[]> {
  if (_cache) return _cache
  try {
    const res = await fetch(CDN_URL)
    if (!res.ok) throw new Error(`CDN ${res.status}`)
    const data: CdnEpisode[] = await res.json()
    if (!Array.isArray(data) || data.length === 0) throw new Error('empty catalog')
    _cache = data
    _lastFetchFailed = false
    return data
  } catch {
    _lastFetchFailed = true
    throw new Error('CDN_UNAVAILABLE')
  }
}

export async function fetchPodcastById(id: string): Promise<CdnEpisode | null> {
  const all = await fetchPodcastCatalog()
  return all.find(ep => ep.id === id) ?? null
}

export function clearPodcastCache() {
  _cache = null
}
