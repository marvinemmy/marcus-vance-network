import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, RefreshControl, Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useDebounce } from '../../lib/useDebounce'
import { useContribution } from '../../lib/useContribution'
import { useFavorites } from '../../lib/useFavorites'
import OfflineBanner from '../../components/OfflineBanner'
import EmptyState from '../../components/EmptyState'
import { SkeletonCourse } from '../../components/SkeletonLoader'
import { getCached, setCached } from '../../lib/cache'

type Course = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string
  min_contribution?: number | null
  lesson_count?: number
  completed_count?: number
}

const CATS = ['Tous', 'Marketing', 'Funnels', 'Business', 'Content', 'Mindset']

const CAT_COLORS: Record<string, string> = {
  marketing: '#3B82F6', funnels: '#8B5CF6', business: '#10B981',
  content: '#F59E0B', mindset: '#EC4899',
}

const CAT_CHIP_COLORS: Record<string, { border: string; bg: string; text: string }> = {
  Tous:      { border: 'rgba(255,255,255,0.12)', bg: 'transparent', text: 'rgba(245,245,240,0.5)' },
  Marketing: { border: 'rgba(59,130,246,0.4)', bg: 'rgba(59,130,246,0.08)', text: '#60A5FA' },
  Funnels:   { border: 'rgba(139,92,246,0.4)', bg: 'rgba(139,92,246,0.08)', text: '#A78BFA' },
  Business:  { border: 'rgba(16,185,129,0.4)', bg: 'rgba(16,185,129,0.08)', text: '#34D399' },
  Content:   { border: 'rgba(245,158,11,0.4)', bg: 'rgba(245,158,11,0.08)', text: '#FCD34D' },
  Mindset:   { border: 'rgba(236,72,153,0.4)', bg: 'rgba(236,72,153,0.08)', text: '#F472B6' },
}

type SortMode = 'az' | 'category'

export default function CoursesScreen() {
  const [courses, setCourses] = useState<Course[]>([])
  const [query, setQuery] = useState('')
  const [activeCat, setActiveCat] = useState('Tous')
  const [sortMode, setSortMode] = useState<SortMode>('az')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const listRef = useRef<FlatList<Course>>(null)
  const [fetchError, setFetchError] = useState(false)
  const [showFavOnly, setShowFavOnly] = useState(false)
  const debouncedQuery = useDebounce(query, 250)
  const contrib = useContribution()
  const { isFavorite, toggle: toggleFav } = useFavorites('course')

  const { refresh: refreshContrib } = contrib

  const loadData = useCallback(async (skipCache = false) => {
    try {
      setFetchError(false)
      let hadCache = false
      if (!skipCache) {
        const cached = await getCached<Course[]>('courses_list')
        if (cached) { setCourses(cached); setLoading(false); hadCache = true }
      }

      const { data: { user } } = await supabase.auth.getUser()

      const [coursesRes, sectionsRes, progressRes] = await Promise.all([
        supabase.from('courses').select('id, slug, title, excerpt, category').order('title'),
        supabase.from('course_sections').select('course_id, lessons(id)'),
        user
          ? supabase.from('lesson_progress').select('lesson_id').eq('user_id', user.id)
          : Promise.resolve({ data: [] }),
        refreshContrib(),
      ])
      if (coursesRes.error) {
        if (!hadCache) setFetchError(true)
        return
      }

      const completedIds = new Set((progressRes.data ?? []).map((p: any) => p.lesson_id))
      const lessonCountByCourse: Record<string, number> = {}
      const completedCountByCourse: Record<string, number> = {};
      (sectionsRes.data ?? []).forEach((sec: any) => {
        const lessons: any[] = sec.lessons ?? []
        lessonCountByCourse[sec.course_id] = (lessonCountByCourse[sec.course_id] ?? 0) + lessons.length
        completedCountByCourse[sec.course_id] = (completedCountByCourse[sec.course_id] ?? 0) + lessons.filter((l: any) => completedIds.has(l.id)).length
      })

      const data = (coursesRes.data ?? []).map(c => ({
        ...c,
        lesson_count: lessonCountByCourse[c.id] ?? 0,
        completed_count: completedCountByCourse[c.id] ?? 0,
      }))
      setCourses(data)
      await setCached('courses_list', data)
    } catch {
      setFetchError(true)
    }
  }, [refreshContrib])

  useEffect(() => { loadData().finally(() => setLoading(false)) }, [loadData])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadData(true)
    setRefreshing(false)
  }, [loadData])

  const filtered = courses.filter(c => {
    const matchCat = activeCat === 'Tous' || c.category?.toLowerCase() === activeCat.toLowerCase()
    const matchQ = !debouncedQuery.trim() || c.title.toLowerCase().includes(debouncedQuery.toLowerCase())
    const matchFav = !showFavOnly || isFavorite(c.id)
    return matchCat && matchQ && matchFav
  }).sort((a, b) => {
    if (sortMode === 'category') {
      const catCmp = (a.category ?? '').localeCompare(b.category ?? '')
      return catCmp !== 0 ? catCmp : a.title.localeCompare(b.title)
    }
    return a.title.localeCompare(b.title)
  })

  const contribScore = contrib.score

  const renderItem = useCallback(({ item }: { item: Course }) => {
    const locked = (item.min_contribution ?? 0) > contribScore
    const fav = isFavorite(item.id)
    const accent = CAT_COLORS[item.category?.toLowerCase()] ?? colors.gold2
    const catChip = CAT_CHIP_COLORS[item.category ?? ''] ?? CAT_CHIP_COLORS.Tous
    return (
      <TouchableOpacity
        style={[s.card, locked && s.cardLocked]}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          if (locked) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
            Alert.alert(
              'Contenu verrouillé',
              `Ce cours nécessite un score de contribution P2P de ${item.min_contribution ?? 0}%.\n\nTon score actuel : ${contribScore}%\n\nContribue au réseau pour débloquer ce contenu.`,
              [
                { text: 'Fermer', style: 'cancel' },
                { text: '⚡ Contribuer', onPress: () => router.push('/(tabs)/ai' as any) },
              ]
            )
            return
          }
          router.push({ pathname: '/course/[slug]', params: { slug: item.slug } })
        }}
        activeOpacity={0.85}
      >
        {/* Header coloré */}
        <View style={[s.cardTop, { borderLeftColor: accent, borderLeftWidth: 3 }]}>
          <View style={[s.catBadge, { backgroundColor: catChip.bg, borderColor: catChip.border }]}>
            <Text style={[s.catBadgeText, { color: catChip.text }]}>{item.category?.toUpperCase()}</Text>
          </View>
          {locked
            ? <View style={s.lockPill}>
                <Text style={s.lockPillText}>🔒 {item.min_contribution}% requis</Text>
              </View>
            : <TouchableOpacity onPress={() => { Haptics.selectionAsync(); toggleFav(item.id) }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={[s.favIcon, fav && s.favIconActive]}>{fav ? '♥' : '♡'}</Text>
              </TouchableOpacity>
          }
        </View>

        {/* Contenu */}
        <View style={s.cardBody}>
          <Text style={[s.cardTitle, locked && s.lockedText]} numberOfLines={2}>{item.title}</Text>
          {item.excerpt
            ? <Text style={[s.cardExcerpt, locked && { opacity: 0.5 }]} numberOfLines={2}>{item.excerpt}</Text>
            : null
          }
          {/* Barre de progression */}
          {!locked && (item.lesson_count ?? 0) > 0 && (
            <View style={s.progressWrap}>
              <View style={s.progressTrack}>
                <View style={[s.progressFill, {
                  width: `${Math.round(((item.completed_count ?? 0) / (item.lesson_count ?? 1)) * 100)}%` as any,
                  backgroundColor: accent,
                }]} />
              </View>
              <Text style={s.progressLabel}>
                {item.completed_count ?? 0}/{item.lesson_count} leçons
              </Text>
            </View>
          )}
          {locked && (item.lesson_count ?? 0) > 0 && (
            <Text style={s.lessonCountLocked}>{item.lesson_count} leçons</Text>
          )}
          <View style={s.cardFooter}>
            {locked
              ? <View style={s.unlockHintRow}>
                  <Text style={s.unlockHintText}>Appuie pour voir comment débloquer</Text>
                </View>
              : <View style={[s.startPill, { borderColor: accent + '60', backgroundColor: accent + '15' }]}>
                  <Text style={[s.startPillText, { color: accent }]}>
                    {(item.completed_count ?? 0) > 0 ? 'Continuer →' : 'Commencer →'}
                  </Text>
                </View>
            }
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [contribScore, isFavorite, toggleFav])

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />

      <View style={s.header}>
        <View style={s.headerTop}>
          <Text style={s.eyebrow}>BIBLIOTHÈQUE</Text>
          <View style={s.headerActions}>
            <TouchableOpacity
              style={s.sortBtn}
              onPress={() => {
                Haptics.selectionAsync()
                setSortMode(m => m === 'az' ? 'category' : 'az')
                setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
              }}
            >
              <Text style={s.sortBtnText}>{sortMode === 'az' ? 'A–Z' : 'Cat.'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.favFilter, showFavOnly && s.favFilterActive]}
              onPress={() => { Haptics.selectionAsync(); setShowFavOnly(v => !v) }}
              accessibilityRole="button"
              accessibilityLabel={showFavOnly ? "Voir tous les cours" : "Voir mes favoris"}
            >
              <Text style={[s.favFilterText, showFavOnly && s.favFilterTextActive]}>♥ Favoris</Text>
            </TouchableOpacity>
          </View>
        </View>
        <Text style={s.title}>Cours</Text>
        <TextInput
          style={s.search}
          placeholder="Rechercher…"
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />
      </View>

      <View style={s.cats}>
        <FlatList
          horizontal showsHorizontalScrollIndicator={false}
          data={CATS} keyExtractor={c => c}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          renderItem={({ item }) => {
            const chip = CAT_CHIP_COLORS[item] ?? CAT_CHIP_COLORS.Tous
            const isActive = activeCat === item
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
        <Text style={s.contribLabel}>P2P {contrib.tierLabel.toUpperCase()}</Text>
        <View style={s.contribBar}>
          <View style={[s.contribFill, { width: `${contrib.score}%` as any }]} />
        </View>
        <Text style={s.contribValue}>{contrib.score}%</Text>
        {!loading && (activeCat !== 'Tous' || query || showFavOnly) && (
          <Text style={s.resultCount}>{filtered.length}</Text>
        )}
      </View>

      {loading ? (
        <View style={{ paddingTop: 8 }}>
          {[1, 2, 3, 4, 5].map(i => <SkeletonCourse key={i} />)}
        </View>
      ) : fetchError ? (
        <EmptyState
          icon="⚠"
          title="Erreur de chargement"
          subtitle="Impossible de récupérer les cours. Vérifiez votre connexion."
          variant="empty"
          actionLabel="↻ Réessayer"
          onAction={() => { setLoading(true); loadData().finally(() => setLoading(false)) }}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={filtered}
          keyExtractor={item => item.id}
          contentContainerStyle={filtered.length === 0 ? s.emptyContainer : { paddingTop: 14, paddingBottom: 24 }}
          renderItem={renderItem}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          ListEmptyComponent={
            <EmptyState
              icon={showFavOnly ? '♥' : query ? '🔍' : '▶'}
              title={showFavOnly ? 'Aucun favori' : query ? 'Aucun résultat' : 'Aucun cours'}
              subtitle={
                showFavOnly ? 'Ajoutez des cours à vos favoris avec le bouton ♡'
                : query ? `Aucun cours ne correspond à "${debouncedQuery}"`
                : 'Le contenu sera disponible prochainement.'
              }
              variant={showFavOnly ? 'favorites' : query ? 'search' : 'empty'}
              actionLabel={showFavOnly ? 'Voir tous' : query ? 'Effacer' : undefined}
              onAction={showFavOnly ? () => setShowFavOnly(false) : query ? () => setQuery('') : undefined}
            />
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 12 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sortBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  sortBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.dim },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  favFilter: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5 },
  favFilterActive: { borderColor: '#FF6B8A', backgroundColor: 'rgba(255,107,138,0.08)' },
  favFilterText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.dim },
  favFilterTextActive: { color: '#FF6B8A' },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  search: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, color: colors.fg, fontSize: 14 },
  cats: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  catBtn: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  catBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.08)' },
  catText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  catTextActive: { color: colors.gold2 },
  contrib: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  contribLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.muted },
  contribBar: { flex: 1, height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  contribFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  contribValue: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2 },
  resultCount: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, marginLeft: 6 },
  emptyContainer: { flex: 1 },
  // Cards redesign
  card: {
    marginHorizontal: 20, marginBottom: 14,
    borderRadius: 18, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.bg1, overflow: 'hidden',
  },
  cardLocked: { opacity: 0.75 },
  cardTop: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  catBadge: {
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100,
    borderWidth: 1,
  },
  catBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  lockPill: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3 },
  lockPillText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },
  cardBody: { padding: 16, gap: 8 },
  cardTitle: { fontSize: 18, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, lineHeight: 24 },
  lockedText: { color: colors.dim },
  cardExcerpt: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  cardFooter: { marginTop: 4 },
  unlockHintRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unlockHintText: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2, letterSpacing: 0.5, opacity: 0.8 },
  startPill: {
    alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: 100, borderWidth: 1,
  },
  startPillText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1 },
  favIcon: { fontSize: 18, color: colors.dim },
  favIconActive: { color: '#FF6B8A' },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressTrack: { flex: 1, height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2 },
  progressLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 0.5, color: colors.dim, minWidth: 60, textAlign: 'right' },
  lessonCountLocked: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.muted, opacity: 0.6 },
})
