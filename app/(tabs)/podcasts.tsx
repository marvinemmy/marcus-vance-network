import { useEffect, useState, useCallback, useRef } from 'react'
import { View, Text, FlatList, TouchableOpacity, TextInput, StyleSheet, RefreshControl } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useDebounce } from '../../lib/useDebounce'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { fetchPodcastCatalog, podcastCdnFailed } from '../../lib/podcasts-cdn'
import { colors } from '../../lib/theme'
import { getBulkDownloadedIds } from '../../lib/downloads'
import { useFavorites } from '../../lib/useFavorites'
import { useContribution } from '../../lib/useContribution'
import OfflineBanner from '../../components/OfflineBanner'
import EmptyState from '../../components/EmptyState'
import { SkeletonPodcast } from '../../components/SkeletonLoader'
import { getCached, setCached } from '../../lib/cache'

type Episode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  category: string | null
  min_contribution: number | null
}

const CATS = ['Tous', 'Marketing', 'Funnels', 'Mindset', 'Content', 'Business']

const CAT_CHIP_COLORS: Record<string, { border: string; bg: string; text: string }> = {
  Tous:      { border: 'rgba(255,255,255,0.12)', bg: 'transparent', text: 'rgba(245,245,240,0.5)' },
  Marketing: { border: 'rgba(59,130,246,0.4)', bg: 'rgba(59,130,246,0.08)', text: '#60A5FA' },
  Funnels:   { border: 'rgba(139,92,246,0.4)', bg: 'rgba(139,92,246,0.08)', text: '#A78BFA' },
  Business:  { border: 'rgba(16,185,129,0.4)', bg: 'rgba(16,185,129,0.08)', text: '#34D399' },
  Content:   { border: 'rgba(245,158,11,0.4)', bg: 'rgba(245,158,11,0.08)', text: '#FCD34D' },
  Mindset:   { border: 'rgba(236,72,153,0.4)', bg: 'rgba(236,72,153,0.08)', text: '#F472B6' },
}

const CAT_COLORS: Record<string, string> = {
  marketing: '#60A5FA', funnels: '#A78BFA', business: '#34D399',
  content: '#FCD34D', mindset: '#F472B6',
}
const CAT_BG: Record<string, string> = {
  marketing: 'rgba(59,130,246,0.15)', funnels: 'rgba(139,92,246,0.15)',
  business: 'rgba(16,185,129,0.15)', content: 'rgba(245,158,11,0.15)',
  mindset: 'rgba(236,72,153,0.15)',
}

type SortMode = 'title' | 'series'

export default function PodcastsScreen() {
  const listRef = useRef<FlatList<Episode>>(null)
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const [activecat, setActiveCat] = useState('Tous')
  const [sortMode, setSortMode] = useState<SortMode>('series')
  const { score: contribution } = useContribution()
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [showFavOnly, setShowFavOnly] = useState(false)
  const debouncedQuery = useDebounce(query, 250)
  const { isFavorite, toggle: toggleFav } = useFavorites('podcast')

  const loadData = useCallback(async (skipCache = false) => {
    try {
      setFetchError(false)
      let hadCache = false
      if (!skipCache) {
        const cached = await getCached<Episode[]>('podcasts_list')
        if (cached) { setEpisodes(cached); setLoading(false); hadCache = true }
      }

      const eps = await fetchPodcastCatalog()
      const sorted = [...eps].sort((a, b) => {
        const s = a.series_title.localeCompare(b.series_title)
        return s !== 0 ? s : a.episode_number - b.episode_number
      })
      setEpisodes(sorted)
      await setCached('podcasts_list', sorted)
      if (eps.length > 0) {
        setDownloadedIds(await getBulkDownloadedIds(eps.map(e => e.id)))
      }
    } catch {
      setFetchError(true)
    }
  }, [])

  useEffect(() => {
    loadData().finally(() => setLoading(false))
  }, [loadData])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadData(true)
    setRefreshing(false)
  }, [loadData])

  const filtered = episodes.filter(e => {
    const matchCat = activecat === 'Tous' || e.category?.toLowerCase() === activecat.toLowerCase()
    const matchQ = !debouncedQuery.trim() || e.episode_title.toLowerCase().includes(debouncedQuery.toLowerCase()) || e.series_title.toLowerCase().includes(debouncedQuery.toLowerCase())
    const matchFav = !showFavOnly || isFavorite(e.id)
    return matchCat && matchQ && matchFav
  }).sort((a, b) => {
    if (sortMode === 'title') return a.episode_title.localeCompare(b.episode_title)
    const s = a.series_title.localeCompare(b.series_title)
    return s !== 0 ? s : a.episode_number - b.episode_number
  })

  const fmt = (sec: number | null) => sec ? `${Math.floor(sec / 60)} min` : ''

  const renderItem = useCallback(({ item }: { item: Episode }) => {
    const locked = (item.min_contribution ?? 0) > contribution
    const dl = downloadedIds.has(item.id)
    const catKey = item.category?.toLowerCase() ?? ''
    const catColor = CAT_COLORS[catKey] ?? colors.gold2
    const catBg = CAT_BG[catKey] ?? 'rgba(196,150,58,0.15)'
    const initials = (item.series_title ?? 'MV').split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase()
    const fav = isFavorite(item.id)

    return (
      <TouchableOpacity
        style={s.item}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({
            pathname: '/podcast/[id]',
            params: { id: item.id, preview: locked ? '1' : '0', minContrib: (item.min_contribution ?? 0).toString() },
          })
        }}
        activeOpacity={0.8}
      >
        {/* Artwork */}
        <View style={[s.artwork, { backgroundColor: locked ? 'rgba(196,150,58,0.06)' : catBg }]}>
          {locked
            ? <>
                <Text style={[s.artworkText, { color: colors.gold2, fontSize: 11, opacity: 0.5 }]}>{initials}</Text>
                <View style={[s.artworkPlay, { backgroundColor: colors.gold, opacity: 0.7 }]}>
                  <Text style={s.artworkPlayIcon}>▶</Text>
                </View>
              </>
            : <>
                <Text style={[s.artworkText, { color: catColor }]}>{initials}</Text>
                <View style={[s.artworkPlay, { backgroundColor: catColor }]}>
                  <Text style={s.artworkPlayIcon}>▶</Text>
                </View>
              </>
          }
        </View>

        {/* Info */}
        <View style={s.itemBody}>
          <Text style={[s.series, { color: locked ? colors.muted : catColor }]} numberOfLines={1}>
            {item.series_title?.toUpperCase()}
          </Text>
          <Text style={[s.itemTitle, locked && s.dimText]} numberOfLines={2}>{item.episode_title}</Text>
          <View style={s.metaRow}>
            {item.duration_sec ? <Text style={s.meta}>Ép. {item.episode_number} · {fmt(item.duration_sec)}</Text> : null}
            {locked
              ? <View style={s.previewChip}><Text style={s.previewChipText}>▶ 2 min · {item.min_contribution}% requis</Text></View>
              : dl && <View style={s.dlChip}><Text style={s.dlChipText}>↓ Offline</Text></View>
            }
          </View>
        </View>

        {/* Actions */}
        {!locked && (
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); toggleFav(item.id) }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={[s.favIcon, fav && s.favIconActive]}>{fav ? '♥' : '♡'}</Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    )
  }, [contribution, downloadedIds, isFavorite, toggleFav])

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />

      <View style={s.header}>
        <View style={s.headerTop}>
          <Text style={s.eyebrow}>AUDIO</Text>
          <View style={s.headerActions}>
            <TouchableOpacity
              style={s.sortBtn}
              onPress={() => {
                Haptics.selectionAsync()
                setSortMode(m => m === 'series' ? 'title' : 'series')
                setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
              }}
            >
              <Text style={s.sortBtnText}>{sortMode === 'series' ? 'Série' : 'A–Z'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.favFilter, showFavOnly && s.favFilterActive]}
              onPress={() => { Haptics.selectionAsync(); setShowFavOnly(v => !v) }}
            >
              <Text style={[s.favFilterText, showFavOnly && s.favFilterTextActive]}>♥ Favoris</Text>
            </TouchableOpacity>
          </View>
        </View>
        <Text style={s.title}>Podcasts</Text>
        <TextInput
          style={s.search}
          placeholder="Rechercher épisodes…"
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={setQuery}
        />
      </View>

      <View style={s.cats}>
        <FlatList
          horizontal showsHorizontalScrollIndicator={false}
          data={CATS} keyExtractor={c => c}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          renderItem={({ item }) => {
            const chip = CAT_CHIP_COLORS[item] ?? CAT_CHIP_COLORS.Tous
            const isActive = activecat === item
            return (
              <TouchableOpacity
                style={[s.catBtn, isActive && { borderColor: chip.border, backgroundColor: chip.bg }]}
                onPress={() => {
                  Haptics.selectionAsync()
                  setActiveCat(item)
                  setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                }}
              >
                <Text style={[s.catText, isActive && { color: chip.text }]}>{item}</Text>
              </TouchableOpacity>
            )
          }}
        />
      </View>

      <View style={s.contrib}>
        <Text style={s.contribLabel}>CONTRIBUTION P2P</Text>
        <View style={s.contribBar}>
          <View style={[s.contribFill, { width: `${contribution}%` as any }]} />
        </View>
        <Text style={s.contribValue}>{contribution}%</Text>
        {!loading && (activecat !== 'Tous' || query || showFavOnly) && (
          <Text style={s.resultCount}>{filtered.length}</Text>
        )}
      </View>

      {loading ? (
        <View style={{ paddingTop: 8 }}>
          {[1,2,3,4,5].map(i => <SkeletonPodcast key={i} />)}
        </View>
      ) : fetchError ? (
        <EmptyState
          icon={podcastCdnFailed() ? '◉' : '⚠'}
          title={podcastCdnFailed() ? 'Catalogue en préparation' : 'Erreur de chargement'}
          subtitle={
            podcastCdnFailed()
              ? 'Les épisodes seront disponibles très prochainement. Revenez bientôt !'
              : 'Impossible de récupérer les podcasts. Vérifiez votre connexion.'
          }
          variant="empty"
          actionLabel="↻ Réessayer"
          onAction={() => { setLoading(true); loadData().finally(() => setLoading(false)) }}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={filtered}
          keyExtractor={item => item.id}
          contentContainerStyle={filtered.length === 0 ? s.emptyContainer : s.list}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          renderItem={renderItem}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          ListEmptyComponent={
            <EmptyState
              icon={showFavOnly ? '♥' : query ? '🔍' : '◉'}
              title={showFavOnly ? 'Aucun favori' : query ? 'Aucun résultat' : 'Aucun épisode'}
              subtitle={
                showFavOnly ? 'Marquez des épisodes comme favoris avec le bouton ♡'
                : query ? `Aucun épisode ne correspond à "${query}"`
                : activecat !== 'Tous' ? `Aucun épisode dans "${activecat}" pour l'instant.`
                : 'Les podcasts seront disponibles prochainement.'
              }
              variant={showFavOnly ? 'favorites' : query ? 'search' : 'empty'}
              actionLabel={showFavOnly ? 'Voir tous' : query ? 'Effacer' : activecat !== 'Tous' ? 'Voir tous' : undefined}
              onAction={showFavOnly ? () => setShowFavOnly(false) : query ? () => setQuery('') : activecat !== 'Tous' ? () => setActiveCat('Tous') : undefined}
            />
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 12 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sortBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  sortBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.dim },
  favFilter: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5 },
  favFilterActive: { borderColor: '#FF6B8A', backgroundColor: 'rgba(255,107,138,0.08)' },
  favFilterText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.dim },
  favFilterTextActive: { color: '#FF6B8A' },
  search: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 11, color: colors.fg, fontSize: 14 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 8 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  cats: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  catBtn: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  catBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.08)' },
  catText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  catTextActive: { color: colors.gold2 },
  contrib: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  contribLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.muted },
  contribBar: { flex: 1, height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  contribFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  contribValue: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2 },
  resultCount: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, marginLeft: 6 },
  list: { paddingHorizontal: 24 },
  emptyContainer: { flex: 1 },
  sep: { height: 1, backgroundColor: colors.border, marginLeft: 94 },
  item: { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20 },
  itemLocked: { opacity: 0.5 },
  artwork: {
    width: 62, height: 62, borderRadius: 14, flexShrink: 0,
    alignItems: 'center', justifyContent: 'center', position: 'relative',
  },
  artworkText: { fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
  artworkPlay: {
    position: 'absolute', bottom: -4, right: -4,
    width: 22, height: 22, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2.5, borderColor: colors.bg,
  },
  artworkPlayIcon: { fontSize: 8, color: '#fff', fontWeight: '900' },
  lockIcon: { fontSize: 20 },
  itemBody: { flex: 1, gap: 3 },
  series: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  lockPill: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  lockPillText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },
  itemTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, letterSpacing: -0.2, lineHeight: 19 },
  dimText: { color: colors.dim },
  metaRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  meta: { fontSize: 11, color: colors.dim },
  dlChip: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  dlChipText: { fontFamily: 'Courier New', fontSize: 8, color: '#4ADE80', letterSpacing: 1 },
  previewChip: { backgroundColor: 'rgba(196,150,58,0.10)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 8, paddingVertical: 2 },
  previewChipText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },
  favIcon: { fontSize: 20, color: colors.dim },
  favIconActive: { color: '#FF6B8A' },
})
