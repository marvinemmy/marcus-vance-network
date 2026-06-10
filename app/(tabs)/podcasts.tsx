import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  RefreshControl, Dimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, creditsApi } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { getCached, setCached } from '../../lib/cache'
import { useLang } from '../../lib/LanguageContext'
import OfflineBanner from '../../components/OfflineBanner'
import { SkeletonPodcast } from '../../components/SkeletonLoader'

const { width } = Dimensions.get('window')
const CARD_W = (width - 24 * 2 - 12) / 2

// Unique visual identity per series (deterministic by name hash)
const SERIES_PALETTES = [
  { color: '#3B82F6', bg: 'rgba(59,130,246,0.14)',  icon: '◈' },
  { color: '#EC4899', bg: 'rgba(236,72,153,0.14)',   icon: '✦' },
  { color: '#F59E0B', bg: 'rgba(245,158,11,0.14)',   icon: '◎' },
  { color: '#10B981', bg: 'rgba(16,185,129,0.14)',   icon: '⬡' },
  { color: '#A78BFA', bg: 'rgba(167,139,250,0.14)',  icon: '⬟' },
  { color: '#38BDF8', bg: 'rgba(56,189,248,0.14)',   icon: '◉' },
  { color: '#FB923C', bg: 'rgba(251,146,60,0.14)',   icon: '▦' },
  { color: '#4ADE80', bg: 'rgba(74,222,128,0.14)',   icon: '◆' },
]

function hashIndex(str: string, len: number): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return Math.abs(h) % len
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
}

type Series = {
  title: string
  category: string | null
  episodes: Episode[]
  palette: { color: string; bg: string; icon: string }
  freeCount: number
  lockedCount: number
  minCreditCost: number
}

function groupBySeries(episodes: Episode[]): Series[] {
  const map = new Map<string, Episode[]>()
  for (const ep of episodes) {
    const key = ep.series_title
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(ep)
  }

  // Assign palettes — ensure uniqueness across series by using distinct indices
  const usedIndices = new Set<number>()
  const seriesList: Series[] = []

  map.forEach((eps, title) => {
    let idx = hashIndex(title, SERIES_PALETTES.length)
    while (usedIndices.has(idx)) idx = (idx + 1) % SERIES_PALETTES.length
    usedIndices.add(idx)

    const sortedEps = [...eps].sort((a, b) => a.episode_number - b.episode_number)
    const freeCount = sortedEps.filter(e => (e.credit_cost ?? e.min_contribution ?? 0) === 0 || e.is_accessible).length
    const lockedCount = sortedEps.length - freeCount
    const minCreditCost = Math.min(...sortedEps.map(e => e.credit_cost ?? e.min_contribution ?? 0))

    seriesList.push({
      title,
      category: eps[0]?.category ?? null,
      episodes: sortedEps,
      palette: SERIES_PALETTES[idx],
      freeCount,
      lockedCount,
      minCreditCost,
    })
  })

  return seriesList.sort((a, b) => a.title.localeCompare(b.title))
}

export default function PodcastsScreen() {
  const { t } = useLang()
  const [series, setSeries] = useState<Series[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const [credits, setCredits] = useState<number | null>(null)

  const loadCredits = useCallback(async () => {
    try {
      const res = await creditsApi.getBalance()
      setCredits(res.balance)
    } catch {}
  }, [])

  const loadData = useCallback(async (skipCache = false) => {
    try {
      setFetchError(false)

      // Try server API first (has credit/unlock info)
      let episodes: Episode[] = []
      try {
        episodes = await podcastsApi.getAll()
      } catch {
        // Fall back to CDN
        if (!skipCache) {
          const cached = await getCached<Episode[]>('podcasts_series')
          if (cached?.length) {
            setSeries(groupBySeries(cached))
            setLoading(false)
          }
        }
        const cdn = await fetchPodcastCatalog()
        episodes = cdn as Episode[]
        await setCached('podcasts_series', episodes)
      }

      setSeries(groupBySeries(episodes))
    } catch {
      setFetchError(true)
    }
  }, [])

  useEffect(() => {
    Promise.all([loadData(), loadCredits()]).finally(() => setLoading(false))
  }, [loadData, loadCredits])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([loadData(true), loadCredits()])
    setRefreshing(false)
  }, [loadData, loadCredits])

  const renderSeries = ({ item, index }: { item: Series; index: number }) => {
    const isRight = index % 2 === 1
    return (
      <TouchableOpacity
        style={[s.card, isRight && s.cardRight]}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({
            pathname: '/podcast-series/[series]',
            params: { series: item.title },
          })
        }}
        activeOpacity={0.82}
      >
        {/* Thumbnail */}
        <View style={[s.thumb, { backgroundColor: item.palette.bg }]}>
          <View style={[s.thumbRing, { borderColor: item.palette.color + '30' }]} />
          <Text style={[s.thumbIcon, { color: item.palette.color }]}>{item.palette.icon}</Text>
          {item.episodes.length > 0 && (
            <View style={[s.epBadge, { backgroundColor: item.palette.color }]}>
              <Text style={s.epBadgeText}>{item.episodes.length}</Text>
            </View>
          )}
        </View>

        {/* Info */}
        <View style={s.cardBody}>
          {item.category && (
            <Text style={[s.cardCat, { color: item.palette.color }]} numberOfLines={1}>
              {item.category.toUpperCase()}
            </Text>
          )}
          <Text style={s.cardTitle} numberOfLines={2}>{item.title}</Text>

          {/* Free vs locked */}
          <View style={s.accessRow}>
            {item.freeCount > 0 && (
              <View style={s.freeChip}>
                <Text style={s.freeChipText}>{item.freeCount} {t.free}</Text>
              </View>
            )}
            {item.lockedCount > 0 && (
              <View style={s.lockChip}>
                <Text style={s.lockChipText}>🔒 {item.lockedCount}</Text>
              </View>
            )}
          </View>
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
            <Text style={s.creditsVal}>
              {credits !== null ? credits : '—'}
            </Text>
            <Text style={s.creditsLabel}> crédits</Text>
          </View>
        </View>
        <Text style={s.title}>{t.podcastsTitle}</Text>
        {series.length > 0 && (
          <Text style={s.subtitle}>
            {series.length} {t.podcastsSeries} · {series.reduce((n, s) => n + s.episodes.length, 0)} {t.podcastsEpisodes}
          </Text>
        )}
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
          data={series}
          keyExtractor={item => item.title}
          numColumns={2}
          contentContainerStyle={s.grid}
          columnWrapperStyle={s.row}
          renderItem={renderSeries}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />
          }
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

  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  creditsIcon: { fontSize: 10, color: colors.gold2 },
  creditsVal: { fontFamily: 'Courier New', fontSize: 12, color: colors.gold, fontWeight: '700' },
  creditsLabel: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginBottom: 4 },
  subtitle: { fontSize: 12, color: colors.muted },

  grid: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 40 },
  row: { justifyContent: 'space-between', gap: 12 },

  card: { width: CARD_W, marginBottom: 14, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  cardRight: {},

  thumb: { width: '100%', height: CARD_W, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  thumbRing: { position: 'absolute', width: CARD_W * 0.65, height: CARD_W * 0.65, borderRadius: CARD_W * 0.325, borderWidth: 1 },
  thumbIcon: { fontSize: 44, fontWeight: '900' },
  epBadge: { position: 'absolute', top: 10, right: 10, minWidth: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  epBadgeText: { fontSize: 11, fontWeight: '800', color: '#0A0A0A' },

  cardBody: { padding: 12, gap: 4 },
  cardCat: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: colors.fg, letterSpacing: -0.2, lineHeight: 18 },

  accessRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  freeChip: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  freeChipText: { fontFamily: 'Courier New', fontSize: 8, color: '#4ADE80', letterSpacing: 0.5 },
  lockChip: { backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  lockChipText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },

  errorBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 12 },
  errorIcon: { fontSize: 40, color: colors.muted },
  errorTitle: { fontSize: 16, fontWeight: '700', color: colors.fg, textAlign: 'center' },
  errorSub: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 20 },
  retryBtn: { marginTop: 8, backgroundColor: colors.gold, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 12 },
  retryBtnText: { fontWeight: '700', fontSize: 14, color: '#0A0A0A' },
})
