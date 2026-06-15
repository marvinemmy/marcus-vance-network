import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, Animated,
  RefreshControl, Image, ImageErrorEventData, NativeSyntheticEvent,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, creditsApi, api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { getCached, setCached, getOffline, setOffline } from '../../lib/cache'
import { useLang } from '../../lib/LanguageContext'
import OfflineBanner from '../../components/OfflineBanner'
import { SkeletonPodcast } from '../../components/SkeletonLoader'

const CATS = [
  { key: 'all',          label: 'Tout'         },
  { key: 'business',     label: 'Business'     },
  { key: 'marketing',    label: 'Marketing'    },
  { key: 'technology',   label: 'Technology'   },
  { key: 'mindset',      label: 'Mindset'      },
  { key: 'productivity', label: 'Productivity' },
  { key: 'wellness',     label: 'Wellness'     },
]

const CAT_COLORS: Record<string, { color: string; bg: string; border: string }> = {
  marketing:    { color: '#60A5FA', bg: 'rgba(59,130,246,0.1)',  border: 'rgba(59,130,246,0.35)' },
  technology:   { color: '#A78BFA', bg: 'rgba(139,92,246,0.1)',  border: 'rgba(139,92,246,0.35)' },
  business:     { color: '#34D399', bg: 'rgba(16,185,129,0.1)',  border: 'rgba(16,185,129,0.35)' },
  productivity: { color: '#FCD34D', bg: 'rgba(245,158,11,0.1)',  border: 'rgba(245,158,11,0.35)' },
  mindset:      { color: '#F472B6', bg: 'rgba(236,72,153,0.1)',  border: 'rgba(236,72,153,0.35)' },
  wellness:     { color: '#86EFAC', bg: 'rgba(74,222,128,0.1)',  border: 'rgba(74,222,128,0.35)' },
}

type Episode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  category: string | null
  min_contribution: number | null
  credit_cost?: number
  is_accessible?: boolean
  artwork_url?: string | null
  thumbnail_url?: string | null
}

type Series = {
  title: string
  category: string | null
  episodes: Episode[]
  freeCount: number
  lockedCount: number
  totalDurationSec: number
  artworkUrl: string | null
  artworkFailed?: boolean
}

function groupBySeries(episodes: Episode[]): Series[] {
  const map = new Map<string, Episode[]>()
  for (const ep of episodes) {
    const key = ep.series_title ?? 'Sans titre'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(ep)
  }

  const seriesList: Series[] = []
  map.forEach((eps, title) => {
    const sorted = [...eps].sort((a, b) => a.episode_number - b.episode_number)
    const freeCount  = sorted.filter(e => (e.credit_cost ?? e.min_contribution ?? 0) === 0 || e.is_accessible).length
    const lockedCount = sorted.length - freeCount
    const artworkUrl = sorted.find(e => e.artwork_url ?? e.thumbnail_url)?.artwork_url
      ?? sorted.find(e => e.thumbnail_url)?.thumbnail_url
      ?? null
    const totalDurationSec = sorted.reduce((sum, e) => sum + (e.duration_sec ?? 0), 0)
    seriesList.push({ title, category: eps[0]?.category ?? null, episodes: sorted, freeCount, lockedCount, totalDurationSec, artworkUrl })
  })

  return seriesList.sort((a, b) => a.title.localeCompare(b.title))
}

function initials(title: string): string {
  if (!title) return 'MV'
  return title.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || title[0]?.toUpperCase() || 'MV'
}

function fmtDuration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`
}

export default function PodcastsScreen() {
  const { t } = useLang()
  const [allSeries, setAllSeries] = useState<Series[]>([])
  const [activeCat, setActiveCat] = useState('all')
  const [loading, setLoading]   = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const [credits, setCredits]   = useState<number | null>(null)
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const favScales = useRef<Record<string, Animated.Value>>({})

  function getFavScale(key: string): Animated.Value {
    if (!favScales.current[key]) favScales.current[key] = new Animated.Value(1)
    return favScales.current[key]
  }

  const loadCredits = useCallback(async () => {
    try { const r = await creditsApi.getBalance(); setCredits(r.balance) } catch {}
  }, [])

  const loadFavorites = useCallback(async () => {
    try {
      const res = await api('/api/favorites')
      const titles = (Array.isArray(res) ? res : [])
        .filter((f: any) => f.item_type === 'podcast')
        .map((f: any) => String(f.item_id))
      setFavorites(new Set(titles))
    } catch {}
  }, [])

  const toggleFavorite = useCallback(async (seriesTitle: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const scale = getFavScale(seriesTitle)
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.4, duration: 120, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 200, friction: 6 }),
    ]).start()
    setFavorites(prev => {
      const next = new Set(prev)
      if (next.has(seriesTitle)) next.delete(seriesTitle)
      else next.add(seriesTitle)
      return next
    })
    try {
      await api('/api/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ item_id: seriesTitle, item_type: 'podcast' }),
      })
    } catch {
      setFavorites(prev => {
        const next = new Set(prev)
        if (next.has(seriesTitle)) next.delete(seriesTitle)
        else next.add(seriesTitle)
        return next
      })
    }
  }, [])

  const loadData = useCallback(async (skipCache = false) => {
    try {
      setFetchError(false)

      // Show cache immediately while fetching
      if (!skipCache) {
        const cached = await getCached<Episode[]>('podcasts_v2')
        if (cached?.length) { setAllSeries(groupBySeries(cached)); setLoading(false) }
      }

      // Fetch CDN (full catalog) and GCP (unlock status) in parallel
      const [cdnResult, gcpResult] = await Promise.allSettled([
        fetchPodcastCatalog(),
        podcastsApi.getAll(),
      ])

      const cdnEps: Episode[] = cdnResult.status === 'fulfilled' ? (cdnResult.value as unknown as Episode[]) : []
      const gcpEps: Episode[] = gcpResult.status === 'fulfilled' ? gcpResult.value : []

      let episodes: Episode[]

      // GCP is the primary catalog — CDN only patches audio_url when GCP doesn't have one
      if (gcpEps.length > 0) {
        const cdnMap = new Map<string, Episode>()
        for (const ep of cdnEps) {
          const key = `${ep.series_title ?? ''}|||${ep.episode_number ?? ''}`
          if (!cdnMap.has(key)) cdnMap.set(key, ep)
        }
        episodes = gcpEps.map(gcpEp => {
          const key = `${gcpEp.series_title ?? ''}|||${gcpEp.episode_number ?? ''}`
          const cdnEp = cdnMap.get(key)
          return {
            ...gcpEp,
            audio_url: gcpEp.audio_url || cdnEp?.audio_url || '',
            artwork_url: gcpEp.thumbnail_url || cdnEp?.artwork_url || null,
          }
        })
      } else if (cdnEps.length > 0) {
        episodes = cdnEps
      } else {
        setFetchError(true)
        return
      }

      await setCached('podcasts_v2', episodes)
      await setOffline('podcasts_v2', episodes)
      setAllSeries(groupBySeries(episodes))
    } catch {
      const offline = await getOffline<Episode[]>('podcasts_v2')
      if (offline?.length) { setAllSeries(groupBySeries(offline)); setFetchError(false); return }
      setFetchError(true)
    }
  }, [])

  useEffect(() => {
    Promise.all([loadData(), loadCredits(), loadFavorites()]).finally(() => setLoading(false))
  }, [loadData, loadCredits, loadFavorites])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([loadData(true), loadCredits()])
    setRefreshing(false)
  }, [loadData, loadCredits])

  const displayed = activeCat === 'all'
    ? allSeries
    : allSeries.filter(s => (s.category ?? '').toLowerCase() === activeCat)
  const favoriteSeries = allSeries.filter(s => favorites.has(s.title))

  const renderSeries = ({ item }: { item: Series }) => {
    const cat     = item.category ?? ''
    const palette = CAT_COLORS[cat] ?? { color: colors.gold2, bg: 'rgba(196,150,58,0.1)', border: 'rgba(196,150,58,0.3)' }
    const isFav   = favorites.has(item.title)

    return (
      <TouchableOpacity
        style={s.card}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/podcast-series/[series]', params: { series: item.title } })
        }}
        activeOpacity={0.82}
      >
        {/* Artwork */}
        <View style={[s.art, { backgroundColor: palette.bg, borderColor: palette.border }]}>
          {item.artworkUrl && !item.artworkFailed ? (
            <Image
              source={{ uri: item.artworkUrl }}
              style={s.artImg}
              resizeMode="contain"
              onError={() => {
                setAllSeries(prev => prev.map(s => s.title === item.title ? { ...s, artworkFailed: true } : s))
              }}
            />
          ) : (
            <Text style={[s.artInitials, { color: palette.color }]}>{initials(item.title)}</Text>
          )}
        </View>

        {/* Info */}
        <View style={s.info}>
          {item.category && (
            <Text style={[s.cat, { color: palette.color }]}>{item.category.toUpperCase()}</Text>
          )}
          <Text style={s.title} numberOfLines={2}>{item.title}</Text>
          <View style={s.meta}>
            <Text style={s.metaText}>
              {item.episodes.length} ép{item.episodes.length > 1 ? 's' : ''}
              {item.totalDurationSec > 0 ? ` · ${fmtDuration(item.totalDurationSec)}` : ''}
            </Text>
            {item.freeCount > 0 && (
              <View style={s.freeChip}>
                <Text style={s.freeChipText}>{item.freeCount} {t.free}</Text>
              </View>
            )}
            {item.lockedCount > 0 && (
              <View style={s.lockChip}>
                <Text style={s.lockChipText}>🔒 {item.lockedCount} · 1 💎 ou 5 🪙</Text>
              </View>
            )}
          </View>
        </View>

        {/* Favorite + Arrow */}
        <View style={s.cardRight}>
          <TouchableOpacity
            style={s.favBtn}
            onPress={e => { e.stopPropagation(); toggleFavorite(item.title) }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
          >
            <Animated.Text style={[s.favIcon, isFav && s.favIconActive, { transform: [{ scale: getFavScale(item.title) }] }]}>
              {isFav ? '♥' : '♡'}
            </Animated.Text>
          </TouchableOpacity>
          <Text style={s.arrow}>→</Text>
        </View>
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />

      {/* Header */}
      <View style={s.header}>
        <View style={s.headerTop}>
          <Text style={s.eyebrow}>AUDIO</Text>
          <View style={s.creditsRow}>
            <Text style={s.creditsIcon}>◈</Text>
            <Text style={s.creditsVal}>{credits !== null ? credits : '—'}</Text>
            <Text style={s.creditsLabel}> crédits</Text>
          </View>
        </View>
        <Text style={s.heading}>{t.podcastsTitle}</Text>
        {allSeries.length > 0 && (
          <Text style={s.subtitle}>
            {allSeries.length} {t.podcastsSeries} · {allSeries.reduce((n, s) => n + s.episodes.length, 0)} {t.podcastsEpisodes}
          </Text>
        )}
      </View>

      {/* Category filters */}
      <View style={s.filters}>
        {CATS.map(c => {
          const count = c.key === 'all' ? allSeries.length : allSeries.filter(s => (s.category ?? '').toLowerCase() === c.key).length
          if (c.key !== 'all' && count === 0) return null
          const isActive = activeCat === c.key
          return (
            <TouchableOpacity
              key={c.key}
              style={[s.filterBtn, isActive && s.filterBtnActive]}
              onPress={() => { Haptics.selectionAsync(); setActiveCat(c.key) }}
            >
              <Text style={[s.filterText, isActive && s.filterTextActive]}>
                {c.key === 'all' ? t.filterAll : c.label}
              </Text>
              <View style={[s.filterCount, isActive && s.filterCountActive]}>
                <Text style={[s.filterCountText, isActive && s.filterCountTextActive]}>{count}</Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      {loading ? (
        <View style={{ paddingTop: 8, paddingHorizontal: 24 }}>
          {[1,2,3,4].map(i => <SkeletonPodcast key={i} />)}
        </View>
      ) : fetchError ? (
        <View style={s.errorBox}>
          <Text style={s.errorIcon}>◉</Text>
          <Text style={s.errorTitle}>{t.podcastsEmpty}</Text>
          <Text style={s.errorSub}>{t.errNoConnection}</Text>
          <TouchableOpacity
            style={s.retryBtn}
            onPress={() => { setLoading(true); loadData().finally(() => setLoading(false)) }}
          >
            <Text style={s.retryBtnText}>{t.retry}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={displayed}
          keyExtractor={item => item.title}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          renderItem={renderSeries}
          ListHeaderComponent={favoriteSeries.length > 0 ? (
            <View style={s.favSection}>
              <Text style={s.favSectionTitle}>♥ FAVORIS</Text>
              {favoriteSeries.map(item => (
                <View key={item.title}>
                  {renderSeries({ item })}
                </View>
              ))}
              <View style={s.favDivider} />
            </View>
          ) : null}
          ListEmptyComponent={
            <View style={s.errorBox}>
              <Text style={s.errorIcon}>◉</Text>
              <Text style={s.errorTitle}>{t.podcastsEmpty}</Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  creditsIcon: { fontSize: 10, color: colors.gold2 },
  creditsVal: { fontFamily: 'Courier New', fontSize: 12, color: colors.gold, fontWeight: '700' },
  creditsLabel: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2 },
  heading: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginBottom: 4 },
  subtitle: { fontSize: 12, color: colors.muted },

  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  filterBtnActive: { borderColor: 'rgba(196,150,58,0.5)', backgroundColor: 'rgba(196,150,58,0.08)' },
  filterText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted, textTransform: 'uppercase' },
  filterTextActive: { color: colors.gold2 },
  filterCount: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 100, paddingHorizontal: 6, paddingVertical: 1 },
  filterCountActive: { backgroundColor: 'rgba(196,150,58,0.12)' },
  filterCountText: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim },
  filterCountTextActive: { color: colors.gold2 },

  list: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40, gap: 10 },

  card: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg1 },

  art: { width: 96, height: 96, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' },
  artImg: { width: 96, height: 96, borderRadius: 16 },
  artInitials: { fontSize: 26, fontWeight: '900', letterSpacing: -0.5 },

  info: { flex: 1, gap: 3 },
  cat: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  title: { fontSize: 15, fontWeight: '700', color: colors.fg, letterSpacing: -0.2, lineHeight: 20 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 2 },
  metaText: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 0.5 },

  freeChip: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  freeChipText: { fontFamily: 'Courier New', fontSize: 8, color: '#4ADE80' },
  lockChip: { backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  lockChipText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2 },

  cardRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  favBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: colors.border },
  favIcon: { fontSize: 15, color: 'rgba(255,255,255,0.4)' },
  favIconActive: { color: '#EF4444' },

  favSection: { marginBottom: 4 },
  favSectionTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: '#EF4444', paddingTop: 4, paddingBottom: 10, opacity: 0.85 },
  favDivider: { height: 1, backgroundColor: colors.border, marginTop: 4, marginBottom: 10 },

  arrow: { color: colors.dim, fontSize: 18, flexShrink: 0 },

  errorBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 12 },
  errorIcon: { fontSize: 40, color: colors.muted },
  errorTitle: { fontSize: 16, fontWeight: '700', color: colors.fg, textAlign: 'center' },
  errorSub: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 20 },
  retryBtn: { marginTop: 8, backgroundColor: colors.gold, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 12 },
  retryBtnText: { fontWeight: '700', fontSize: 14, color: '#0A0A0A' },
})
