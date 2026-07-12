import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, Animated,
  RefreshControl,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, api } from '../../lib/api-client'
import { useCredits } from '../../lib/CreditsContext'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import BrandThumb from '../../components/BrandThumb'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
}
import {
  ALL_CAT, buildCategories, filterSeries, fmtDuration, groupBySeries, resolveActiveCat,
  type CatalogEpisode, type Series,
} from '../../lib/podcast-catalog'
import { getCached, setCached, getOffline, setOffline } from '../../lib/cache'
import { useLang } from '../../lib/LanguageContext'
import OfflineBanner from '../../components/OfflineBanner'
import { SkeletonPodcast } from '../../components/SkeletonLoader'

// Identité OR/NOIR : toutes les catégories partagent l'accent doré de marque (fini
// l'arc-en-ciel bleu/violet/vert/rose). La distinction se fait par le libellé + la vignette.
const GOLD_BORDER = 'rgba(196,150,58,0.35)'
const FREE_GREEN = '#4ADE80'

type Episode = CatalogEpisode

export default function PodcastsScreen() {
  const { t } = useLang()
  const [allSeries, setAllSeries] = useState<Series[]>([])
  const [activeCat, setActiveCat] = useState(ALL_CAT)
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
  // `podcasts_cat_v1` stockait « all » ; la clé neutre est désormais `ALL_CAT`, d'où le v2.
  const catRestored = useRef(false)
  const [savedCat, setSavedCat] = useState<string | null>(null)
  useEffect(() => {
    (async () => {
      try { setSavedCat(await getOffline<string>('podcasts_cat_v2')) } catch {}
      catRestored.current = true
    })()
  }, [])
  useEffect(() => {
    if (!catRestored.current) return
    setOffline('podcasts_cat_v2', activeCat).catch(() => {})
  }, [activeCat])

  const categories = useMemo(() => buildCategories(allSeries), [allSeries])

  // Un filtre restauré — ou simplement devenu vide après un refresh — dont la puce n'est
  // plus rendue laissait l'écran VIDE, sans puce active, sans issue. On retombe sur « Tout ».
  useEffect(() => {
    if (!catRestored.current || categories.length === 0) return
    setActiveCat(prev => resolveActiveCat(prev === ALL_CAT ? savedCat : prev, categories))
  }, [categories, savedCat])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    // Les favoris faisaient partie de l'écran mais pas du rafraîchissement : tirer vers le
    // bas ne les resynchronisait jamais (cœurs figés après un changement sur un autre appareil).
    try { await Promise.all([loadData(true), loadCredits(), loadFavorites()]) } catch {} finally { setRefreshing(false) }
  }, [loadData, loadCredits, loadFavorites])

  const filtered = useMemo(() => filterSeries(allSeries, activeCat), [allSeries, activeCat])

  const favoriteSeries = useMemo(() =>
    filtered.filter(s => favorites.has(s.title)),
    [filtered, favorites]
  )

  // Les séries favorites sont rendues dans leur propre section en tête : les laisser AUSSI
  // dans la liste principale les affichait DEUX fois (même motif que l'écran Cours).
  const displayed = useMemo(() =>
    favoriteSeries.length > 0 ? filtered.filter(s => !favorites.has(s.title)) : filtered,
    [filtered, favorites, favoriteSeries.length]
  )

  const renderSeries = useCallback(({ item }: { item: Series }) => {
    const isFav = favorites.has(item.title)

    return (
      <TouchableOpacity
        style={s.card}
        accessibilityRole="button"
        accessibilityLabel={item.title}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/podcast-series/[series]', params: { series: item.title } })
        }}
        activeOpacity={0.82}
      >
        {/* Artwork — scène or/noir UNIQUE, dérivée du titre de la série. L'artwork distant
            hérité pointe vers realbizcourses.com (expiré) : ses couvertures d'ebook bleues
            sont écartées par `brandArtwork()`, y compris quand l'appareil les a en cache. */}
        <BrandThumb
          seedKey={item.title}
          category={item.category}
          artworkUrl={item.artworkUrl}
          label={item.title}
          style={[s.art, { borderColor: GOLD_BORDER }]}
        />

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
            {/* Extrait gratuit (2 min). Le glyphe ▶ était collé DANS le texte : rendu en
                police mono, il tombe en tofu sur les appareils sans ce point de code. */}
            <View style={s.freeChip}>
              <Icon name="play" size={9} color={FREE_GREEN} />
              <Text style={s.freeChipText}>{t.podcastsPreview}</Text>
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
            accessibilityRole="button"
            accessibilityState={{ selected: isFav }}
            accessibilityLabel={t.favoritesTitle}
          >
            <Animated.View style={{ transform: [{ scale: getFavScale(item.title) }] }}>
              <Icon name={isFav ? 'heart' : 'heartOutline'} size={15} color={isFav ? palette.negative : 'rgba(255,255,255,0.5)'} />
            </Animated.View>
          </TouchableOpacity>
          <Icon name="next" size={18} color={palette.dim} style={s.arrow} />
        </View>
      </TouchableOpacity>
    )
  }, [favorites, toggleFavorite, t])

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

      {/* Filtres de catégorie — DÉRIVÉS du catalogue. La table figée d'avant n'en connaissait
          que 6 sur les 17 réellement publiées : « AI & Tech », « Content », « Branding »,
          « Automation », « Cybersecurity », « Leadership », « Copywriting » n'avaient
          aucune puce, et `business` / `Business` comptaient comme deux catégories. */}
      <View style={s.filters}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={[{ key: ALL_CAT, label: t.filterAll, count: allSeries.length }, ...categories]}
          keyExtractor={c => c.key}
          contentContainerStyle={s.filtersRow}
          renderItem={({ item: c }) => {
            const isActive = activeCat === c.key
            return (
              <TouchableOpacity
                style={[s.filterBtn, isActive && s.filterBtnActive]}
                onPress={() => { Haptics.selectionAsync(); setActiveCat(c.key) }}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={c.label}
              >
                <Text style={[s.filterText, isActive && s.filterTextActive]}>{c.label}</Text>
                <View style={[s.filterCount, isActive && s.filterCountActive]}>
                  <Text style={[s.filterCountText, isActive && s.filterCountTextActive]}>{c.count}</Text>
                </View>
              </TouchableOpacity>
            )
          }}
        />
      </View>

      {loading ? (
        <View style={{ paddingTop: 8, paddingHorizontal: 24 }}>
          {[1,2,3,4].map(i => <SkeletonPodcast key={i} />)}
        </View>
      ) : fetchError ? (
        <View style={s.errorBox}>
          <Icon name="podcasts" size={40} color={palette.muted} />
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
            // La section favoris vit dans l'en-tête : sans ce garde, filtrer sur une
            // catégorie dont toutes les séries sont en favori affichait « aucun podcast »
            // JUSTE SOUS les podcasts en question.
            favoriteSeries.length > 0 ? null : (
              <View style={s.errorBox}>
                <Icon name="podcasts" size={40} color={palette.muted} />
                <Text style={s.errorTitle}>{t.podcastsEmpty}</Text>
                {activeCat !== ALL_CAT && (
                  <TouchableOpacity
                    style={s.retryBtn}
                    onPress={() => setActiveCat(ALL_CAT)}
                    accessibilityRole="button"
                    accessibilityLabel={t.filterAll}
                  >
                    <Text style={s.retryBtnText}>{t.filterAll}</Text>
                  </TouchableOpacity>
                )}
              </View>
            )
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

  // 17 catégories réelles : une rangée qui « wrap » occupait la moitié de l'écran.
  filters: { paddingVertical: sp[3] + 2, borderBottomWidth: 1, borderBottomColor: palette.border },
  filtersRow: { flexDirection: 'row', gap: sp[2], paddingHorizontal: sp[5] },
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

  art: { width: 96, height: 96, borderRadius: radius.lg, borderWidth: 1, flexShrink: 0 },

  info: { flex: 1, gap: 3 },
  cat: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  title: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.2, lineHeight: 20 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[1] + 2, alignItems: 'center', marginTop: 2 },
  metaText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, letterSpacing: 0.5 },

  freeChip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 2 },
  freeChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: FREE_GREEN },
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
  errorTitle: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBold, color: palette.fg, textAlign: 'center' },
  errorSub: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 20, fontFamily: fontFamily.sans },
  retryBtn: { marginTop: sp[2], backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[6], paddingVertical: sp[3] },
  retryBtnText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, color: palette.onBrand },
})
