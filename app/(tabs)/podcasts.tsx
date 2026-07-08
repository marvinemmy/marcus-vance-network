import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, Animated,
  RefreshControl, Image,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, api } from '../../lib/api-client'
import { useCredits } from '../../lib/CreditsContext'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import { categoryArt } from '../../lib/categoryArt'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
}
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
  unlockCost: number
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
    const unlockCost = sorted.find(e => !e.is_accessible && (e.credit_cost ?? e.min_contribution ?? 0) > 0)?.credit_cost
      ?? sorted[0]?.credit_cost ?? 0
    const artworkUrl = sorted.find(e => e.artwork_url ?? e.thumbnail_url)?.artwork_url
      ?? sorted.find(e => e.thumbnail_url)?.thumbnail_url
      ?? null
    const totalDurationSec = sorted.reduce((sum, e) => sum + (e.duration_sec ?? 0), 0)
    seriesList.push({ title, category: eps[0]?.category ?? null, episodes: sorted, freeCount, lockedCount, unlockCost, totalDurationSec, artworkUrl })
  })

  return seriesList.sort((a, b) => a.title.localeCompare(b.title))
}

function initials(title: string): string {
  if (!title) return 'MV'
  return title.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || title[0]?.toUpperCase() || 'MV'
}

// Repli artwork : palette stable dérivée du titre (séries sans catégorie connue)
const FALLBACK_ACCENTS: { color: string; bg: string; border: string }[] = [
  { color: '#60A5FA', bg: 'rgba(59,130,246,0.1)',  border: 'rgba(59,130,246,0.35)' },
  { color: '#A78BFA', bg: 'rgba(139,92,246,0.1)',  border: 'rgba(139,92,246,0.35)' },
  { color: '#34D399', bg: 'rgba(16,185,129,0.1)',  border: 'rgba(16,185,129,0.35)' },
  { color: '#FCD34D', bg: 'rgba(245,158,11,0.1)',  border: 'rgba(245,158,11,0.35)' },
  { color: '#F472B6', bg: 'rgba(236,72,153,0.1)',  border: 'rgba(236,72,153,0.35)' },
  { color: '#86EFAC', bg: 'rgba(74,222,128,0.1)',  border: 'rgba(74,222,128,0.35)' },
]

function stableAccent(key: string): { color: string; bg: string; border: string } {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return FALLBACK_ACCENTS[Math.abs(h) % FALLBACK_ACCENTS.length]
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
  const { credits, refresh: refreshCredits } = useCredits() // solde partagé (source unique)
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const favScales = useRef<Record<string, Animated.Value>>({})

  function getFavScale(key: string): Animated.Value {
    if (!favScales.current[key]) favScales.current[key] = new Animated.Value(1)
    return favScales.current[key]
  }

  const loadCredits = useCallback(async () => {
    await refreshCredits()
  }, [refreshCredits])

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

  // Persistance de la catégorie active entre sessions (l'utilisateur retrouve son filtre).
  const catRestored = useRef(false)
  useEffect(() => {
    (async () => {
      try {
        const saved = await getOffline<string>('podcasts_cat_v1')
        if (saved) setActiveCat(saved)
      } catch {}
      catRestored.current = true
    })()
  }, [])
  useEffect(() => {
    if (!catRestored.current) return
    setOffline('podcasts_cat_v1', activeCat).catch(() => {})
  }, [activeCat])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try { await Promise.all([loadData(true), loadCredits()]) } catch {} finally { setRefreshing(false) }
  }, [loadData, loadCredits])

  const displayed = useMemo(() =>
    activeCat === 'all'
      ? allSeries
      : allSeries.filter(s => (s.category ?? '').toLowerCase() === activeCat),
    [allSeries, activeCat]
  )

  const favoriteSeries = useMemo(() =>
    allSeries.filter(s => favorites.has(s.title)),
    [allSeries, favorites]
  )

  const renderSeries = useCallback(({ item }: { item: Series }) => {
    const cat      = item.category ?? ''
    const catTheme = CAT_COLORS[cat] ?? stableAccent(item.title)
    const isFav    = favorites.has(item.title)

    return (
      <TouchableOpacity
        style={s.card}
        accessibilityRole="button"
        accessibilityLabel={`Podcast : ${item.title}`}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/podcast-series/[series]', params: { series: item.title } })
        }}
        activeOpacity={0.82}
      >
        {/* Artwork */}
        <View style={[s.art, { backgroundColor: catTheme.bg, borderColor: catTheme.border }]}>
          {item.artworkUrl && !item.artworkFailed ? (
            <Image
              source={{ uri: item.artworkUrl }}
              style={s.artImg}
              resizeMode="cover"
              onError={() => {
                setAllSeries(prev => prev.map(s => s.title === item.title ? { ...s, artworkFailed: true } : s))
              }}
            />
          ) : (
            <>
              {/* Vignette illustrée par catégorie (or/noir) + scrim, initiales par-dessus */}
              <Image source={categoryArt(item.category)} style={s.artBg} resizeMode="cover" />
              <View style={s.artScrim} />
              <Text style={[s.artInitials, { color: palette.brandLight }]}>{initials(item.title)}</Text>
            </>
          )}
        </View>

        {/* Info */}
        <View style={s.info}>
          {item.category && (
            <Text style={[s.cat, { color: palette.brandLight }]}>{item.category.toUpperCase()}</Text>
          )}
          <Text style={s.title} numberOfLines={2}>{item.title}</Text>
          <View style={s.meta}>
            {(() => {
              const parts: string[] = []
              if (item.episodes.length > 1) parts.push(`${item.episodes.length} ${t.podcastsEpisodes}`)
              if (item.totalDurationSec > 0) parts.push(fmtDuration(item.totalDurationSec))
              const metaLine = parts.join(' · ')
              return metaLine ? <Text style={s.metaText}>{metaLine}</Text> : null
            })()}
            {/* Extrait gratuit (2 min) */}
            <View style={s.freeChip}>
              <Text style={s.freeChipText}>▶ {t.podcastsPreview}</Text>
            </View>
            {item.lockedCount > 0 && item.unlockCost > 0 && (
              <View style={s.lockChip}>
                <Icon name="lock" size={11} color={palette.brandLight} />
                <Icon name="credits" size={11} color={palette.brandLight} />
                <Text style={s.lockChipText}>{item.unlockCost}</Text>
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
            <Animated.View style={{ transform: [{ scale: getFavScale(item.title) }] }}>
              <Icon name={isFav ? 'heart' : 'heartOutline'} size={15} color={isFav ? palette.negative : 'rgba(255,255,255,0.5)'} />
            </Animated.View>
          </TouchableOpacity>
          <Icon name="next" size={18} color={palette.dim} style={s.arrow} />
        </View>
      </TouchableOpacity>
    )
  }, [allSeries, favorites, toggleFavorite, getFavScale, t, colors])

  return (
    <Screen header={<OfflineBanner />}>

      {/* Header */}
      <ScreenHeader
        eyebrow="AUDIO"
        title={t.podcastsTitle}
        subtitle={allSeries.length > 0
          ? `${allSeries.length} ${t.podcastsSeries} · ${allSeries.reduce((n, s) => n + s.episodes.length, 0)} ${t.podcastsEpisodes}`
          : undefined}
        right={
          <View style={s.creditsRow}>
            <Icon name="credits" size={13} color={palette.brandLight} />
            <Text style={s.creditsVal}>{credits !== null ? credits : '—'}</Text>
            <Text style={s.creditsLabel}> {t.creditsLabel}</Text>
          </View>
        }
      />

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
              <View style={s.favSectionTitleRow}>
                <Icon name="heart" size={13} color={palette.negative} />
                <Text style={s.favSectionTitle}>{t.favoritesTitle}</Text>
              </View>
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
    </Screen>
  )
}

const s = StyleSheet.create({
  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  creditsVal: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, color: palette.brand, fontWeight: '700' },
  creditsLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight },
  heading: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1, marginBottom: sp[1] },
  subtitle: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },

  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[2], paddingHorizontal: sp[5], paddingVertical: sp[3] + 2, borderBottomWidth: 1, borderBottomColor: palette.border },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 2, paddingVertical: sp[1] + 2, paddingHorizontal: sp[3] + 2, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border },
  filterBtnActive: { borderColor: palette.brand + '80', backgroundColor: palette.brandFaint },
  filterText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted, textTransform: 'uppercase' },
  filterTextActive: { color: palette.brandLight },
  filterCount: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.full, paddingHorizontal: sp[1] + 2, paddingVertical: 1 },
  filterCountActive: { backgroundColor: palette.brandFaint },
  filterCountText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim },
  filterCountTextActive: { color: palette.brandLight },

  list: { paddingHorizontal: sp[5], paddingTop: sp[3], paddingBottom: sp[10], gap: sp[2] + 2 },

  card: { flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2, paddingVertical: sp[3] + 2, paddingHorizontal: sp[4], borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface1 },

  art: { width: 96, height: 96, borderRadius: radius.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' },
  artImg: { width: 96, height: 96, borderRadius: radius.lg },
  artBg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  artScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(13,12,0,0.42)' },
  artInitials: { fontSize: 26, fontFamily: fontFamily.sansBlack, letterSpacing: -0.5 },

  info: { flex: 1, gap: 3 },
  cat: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  title: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.2, lineHeight: 20 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[1] + 2, alignItems: 'center', marginTop: 2 },
  metaText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, letterSpacing: 0.5 },

  freeChip: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 2 },
  freeChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: '#4ADE80' },
  lockChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: palette.brandFaint, borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 2 },
  lockChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight },

  cardRight: { flexDirection: 'row', alignItems: 'center', gap: sp[2], flexShrink: 0 },
  favBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: palette.border },

  favSection: { marginBottom: sp[1] },
  favSectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: sp[1], paddingBottom: sp[2] + 2, opacity: 0.85 },
  favSectionTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.negative },
  favDivider: { height: 1, backgroundColor: palette.border, marginTop: sp[1], marginBottom: sp[2] + 2 },

  arrow: { color: palette.dim, fontSize: fontSize.h4, flexShrink: 0 },

  errorBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: sp[10], gap: sp[3] },
  errorIcon: { fontSize: 40, color: palette.muted },
  errorTitle: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBold, color: palette.fg, textAlign: 'center' },
  errorSub: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 20, fontFamily: fontFamily.sans },
  retryBtn: { marginTop: sp[2], backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[6], paddingVertical: sp[3] },
  retryBtnText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, color: palette.onBrand },
})
