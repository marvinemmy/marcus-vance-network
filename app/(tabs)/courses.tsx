import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput, Animated,
  StyleSheet, RefreshControl, Modal, Pressable, ActivityIndicator, Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase, creditsApi, gemsApi, GEMS_COST, api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useDebounce } from '../../lib/useDebounce'
import { useLang } from '../../lib/LanguageContext'
import OfflineBanner from '../../components/OfflineBanner'
import EmptyState from '../../components/EmptyState'
import { SkeletonCourse } from '../../components/SkeletonLoader'
import { getCached, setCached, getOffline, setOffline } from '../../lib/cache'

type Course = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string
  subcategory?: string | null
  tags?: string[]
  level?: string | null
  credit_cost?: number
  is_accessible?: boolean
  is_unlocked?: boolean
  section_count?: number
  lesson_count?: number
  completed_count?: number
  thumbnail_url?: string | null
  thumbnail_icon?: string | null
  thumbnail_color?: string | null
  thumbnail_bg?: string | null
  progress_pct?: number
}

type SubCategory = { subcategory: string; count: number }
type CategoryNode = { category: string; count: number; subcategories: SubCategory[] }

type SortOption = 'az' | 'za' | 'rating' | 'popular'

// Couleurs pour les 5 catégories principales
const CAT_CHIP: Record<string, { border: string; bg: string; text: string }> = {
  all:         { border: 'rgba(255,255,255,0.12)', bg: 'transparent',             text: 'rgba(245,245,240,0.5)' },
  Marketing:   { border: 'rgba(59,130,246,0.4)',   bg: 'rgba(59,130,246,0.08)',   text: '#60A5FA' },
  Business:    { border: 'rgba(16,185,129,0.4)',   bg: 'rgba(16,185,129,0.08)',   text: '#34D399' },
  Sales:       { border: 'rgba(249,115,22,0.4)',   bg: 'rgba(249,115,22,0.08)',   text: '#FB923C' },
  'AI & Tech': { border: 'rgba(34,211,238,0.4)',   bg: 'rgba(34,211,238,0.08)',   text: '#22D3EE' },
  Mindset:     { border: 'rgba(236,72,153,0.4)',   bg: 'rgba(236,72,153,0.08)',   text: '#F472B6' },
}

// Couleurs pour les sous-catégories (palette étendue)
const SUBCAT_CHIP: Record<string, { border: string; bg: string; text: string }> = {
  'Marketing':                { border: 'rgba(59,130,246,0.35)',  bg: 'rgba(59,130,246,0.06)',  text: '#93C5FD' },
  'Marketing & Business':     { border: 'rgba(59,130,246,0.35)',  bg: 'rgba(59,130,246,0.06)',  text: '#93C5FD' },
  'SEO & Trafic':             { border: 'rgba(163,230,53,0.35)',  bg: 'rgba(163,230,53,0.06)',  text: '#A3E635' },
  'Email Marketing':          { border: 'rgba(56,189,248,0.35)',  bg: 'rgba(56,189,248,0.06)',  text: '#38BDF8' },
  'Réseaux Sociaux':          { border: 'rgba(192,132,252,0.35)', bg: 'rgba(192,132,252,0.06)', text: '#C084FC' },
  'Publicité':                { border: 'rgba(248,113,113,0.35)', bg: 'rgba(248,113,113,0.06)', text: '#F87171' },
  'Advertising':              { border: 'rgba(248,113,113,0.35)', bg: 'rgba(248,113,113,0.06)', text: '#F87171' },
  'Copywriting':              { border: 'rgba(253,224,71,0.35)',  bg: 'rgba(253,224,71,0.06)',  text: '#FDE047' },
  'Content':                  { border: 'rgba(245,158,11,0.35)',  bg: 'rgba(245,158,11,0.06)',  text: '#FCD34D' },
  'Création de Contenu':      { border: 'rgba(245,158,11,0.35)',  bg: 'rgba(245,158,11,0.06)',  text: '#FCD34D' },
  'Business':                 { border: 'rgba(16,185,129,0.35)',  bg: 'rgba(16,185,129,0.06)',  text: '#34D399' },
  'E-Commerce':               { border: 'rgba(52,211,153,0.35)',  bg: 'rgba(52,211,153,0.06)',  text: '#34D399' },
  'Produits Digitaux':        { border: 'rgba(45,212,191,0.35)',  bg: 'rgba(45,212,191,0.06)',  text: '#2DD4BF' },
  'Freelance & Agence':       { border: 'rgba(251,113,133,0.35)', bg: 'rgba(251,113,133,0.06)', text: '#FB7185' },
  'Sales':                    { border: 'rgba(249,115,22,0.35)',  bg: 'rgba(249,115,22,0.06)',  text: '#FB923C' },
  'Funnels':                  { border: 'rgba(139,92,246,0.35)',  bg: 'rgba(139,92,246,0.06)',  text: '#A78BFA' },
  'AI & Tech':                { border: 'rgba(34,211,238,0.35)',  bg: 'rgba(34,211,238,0.06)',  text: '#22D3EE' },
  'IA & Automatisation':      { border: 'rgba(34,211,238,0.35)',  bg: 'rgba(34,211,238,0.06)',  text: '#22D3EE' },
  'Mindset':                  { border: 'rgba(236,72,153,0.35)',  bg: 'rgba(236,72,153,0.06)',  text: '#F472B6' },
  'Développement Personnel':  { border: 'rgba(129,140,248,0.35)', bg: 'rgba(129,140,248,0.06)', text: '#818CF8' },
}

const CAT_ACCENT: Record<string, string> = {
  marketing: '#3B82F6', business: '#10B981', sales: '#F97316',
  'ai & tech': '#22D3EE', mindset: '#EC4899',
}

const LEVEL_STYLES: Record<string, { label_key: 'coursesBeginner' | 'coursesIntermediate' | 'coursesExpert'; color: string; bg: string }> = {
  'Débutant':       { label_key: 'coursesBeginner',     color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
  'Beginner':       { label_key: 'coursesBeginner',     color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
  'Intermédiaire':  { label_key: 'coursesIntermediate', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  'Intermediate':   { label_key: 'coursesIntermediate', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  'Expert':         { label_key: 'coursesExpert',       color: '#EF4444', bg: 'rgba(239,68,68,0.12)'  },
}

const PAGE_SIZE = 20

type UnlockModal = { course: Course; visible: boolean }

export default function CoursesScreen() {
  const { t } = useLang()
  const [courses, setCourses] = useState<Course[]>([])
  const [query, setQuery] = useState('')
  const [activeCat, setActiveCat] = useState('all')
  const [activeSubcat, setActiveSubcat] = useState<string | null>(null)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [activeLevel, setActiveLevel] = useState<string | null>(null)
  const [categoryTree, setCategoryTree] = useState<CategoryNode[]>([])
  const [topTags, setTopTags] = useState<string[]>([])
  const [sort, setSort] = useState<SortOption>('az')
  const [showSortMenu, setShowSortMenu] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const [credits, setCredits] = useState<number>(0)
  const [gems, setGems] = useState<number>(0)
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [unlockModal, setUnlockModal] = useState<UnlockModal | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockingGems, setUnlockingGems] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const listRef = useRef<FlatList<Course>>(null)
  const favScales = useRef<Record<string, Animated.Value>>({})

  function getFavScale(id: string): Animated.Value {
    if (!favScales.current[id]) favScales.current[id] = new Animated.Value(1)
    return favScales.current[id]
  }
  const debouncedQuery = useDebounce(query, 350)

  const isFiltered = activeCat !== 'all' || activeSubcat !== null || activeTag !== null || debouncedQuery.trim() !== '' || sort !== 'az' || activeLevel !== null

  // Sous-catégories disponibles pour la catégorie active
  const activeNode = categoryTree.find(n => n.category === activeCat)
  const subcats: SubCategory[] = activeNode?.subcategories ?? []

  const loadFavorites = useCallback(async () => {
    try {
      const res = await api('/api/favorites')
      const ids = (Array.isArray(res) ? res : [])
        .filter((f: any) => f.item_type === 'course')
        .map((f: any) => String(f.item_id))
      setFavorites(new Set(ids))
    } catch {}
  }, [])

  const toggleFavorite = useCallback(async (courseId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const scale = getFavScale(courseId)
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.5, duration: 120, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 200, friction: 6 }),
    ]).start()
    setFavorites(prev => {
      const next = new Set(prev)
      if (next.has(courseId)) next.delete(courseId)
      else next.add(courseId)
      return next
    })
    try {
      await api('/api/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ item_id: courseId, item_type: 'course' }),
      })
    } catch {
      setFavorites(prev => {
        const next = new Set(prev)
        if (next.has(courseId)) next.delete(courseId)
        else next.add(courseId)
        return next
      })
    }
  }, [])

  const loadCredits = useCallback(async () => {
    try {
      const [credRes, gemsRes] = await Promise.allSettled([
        creditsApi.getBalance(),
        gemsApi.getBalance(),
      ])
      if (credRes.status === 'fulfilled' && credRes.value?.balance != null) setCredits(credRes.value.balance)
      if (gemsRes.status === 'fulfilled' && gemsRes.value?.balance != null) setGems(gemsRes.value.balance)
    } catch {}
  }, [])

  const loadCategories = useCallback(async () => {
    try {
      const res = await api('/api/courses/categories')
      // New format: { categories: [{category, count, subcategories}], tags: string[] }
      if (res?.categories) {
        setCategoryTree(res.categories)
        setTopTags(res.tags ?? [])
      } else if (Array.isArray(res)) {
        // Legacy fallback
        const tree = res.map((c: any) => ({
          category: typeof c === 'string' ? c : c.category,
          count: c.count ?? 0,
          subcategories: [],
        }))
        setCategoryTree(tree)
      }
    } catch {}
  }, [])

  const loadData = useCallback(async (pageNum = 1, replace = true, skipCache = false) => {
    const hasFilters = activeCat !== 'all' || activeSubcat !== null || activeTag !== null || debouncedQuery.trim() !== '' || sort !== 'az'
    try {
      setFetchError(false)

      if (pageNum === 1 && !hasFilters && !skipCache) {
        const cached = await getCached<Course[]>('courses_list_v4')
        if (cached?.length) {
          setCourses(cached)
          setLoading(false)
        }
      }

      let data: Course[]
      const params = new URLSearchParams()
      if (activeCat !== 'all') params.set('category', activeCat)
      if (activeSubcat) params.set('subcategory', activeSubcat)
      if (activeTag) params.set('tag', activeTag)
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim())
      if (sort !== 'az') params.set('sort', sort)
      params.set('page', String(pageNum))
      params.set('per_page', String(PAGE_SIZE))

      if (hasFilters) {
        const res = await api(`/api/courses/filtered?${params.toString()}`)
        data = Array.isArray(res) ? res : (res?.courses ?? res?.data ?? [])
        setHasMore(data.length >= PAGE_SIZE)
      } else {
        // Use GCP server — has all 1456 courses + lessons
        const res = await api('/api/courses/filtered?per_page=50&page=' + pageNum)
        data = Array.isArray(res) ? res : (res?.courses ?? res?.data ?? [])
        setHasMore(data.length >= 50)
        if (pageNum === 1 && data.length > 0) {
          await setCached('courses_list_v4', data)
          await setOffline('courses_list_v4', data)
        }
      }

      if (replace) {
        setCourses(data)
      } else {
        setCourses(prev => {
          const ids = new Set(prev.map(c => c.id))
          return [...prev, ...data.filter(c => !ids.has(c.id))]
        })
      }
    } catch {
      if (pageNum === 1 && !hasFilters) {
        const offline = await getOffline<Course[]>('courses_list_v4')
        if (offline?.length) { setCourses(offline); setFetchError(false); return }
      }
      setFetchError(true)
    }
  }, [activeCat, activeSubcat, activeTag, debouncedQuery, sort])

  useEffect(() => {
    setPage(1)
    setLoading(true)
    Promise.all([loadData(1, true), loadCredits(), loadCategories(), loadFavorites()]).finally(() => setLoading(false))
  }, [loadData, loadCredits, loadCategories, loadFavorites])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    await Promise.all([loadData(1, true, true), loadCredits()])
    setRefreshing(false)
  }, [loadData, loadCredits])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const nextPage = page + 1
    setPage(nextPage)
    await loadData(nextPage, false)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, loadData])

  const mainCats = ['all', ...categoryTree.map(n => n.category)]
  // Normalise FR/EN variants so the filter works regardless of server locale
  const LEVEL_EQUIV: Record<string, string[]> = {
    'Débutant':      ['Débutant', 'Beginner'],
    'Intermédiaire': ['Intermédiaire', 'Intermediate'],
    'Expert':        ['Expert', 'Advanced'],
  }
  const filteredCourses = activeLevel
    ? courses.filter(c => (LEVEL_EQUIV[activeLevel] ?? [activeLevel]).includes(c.level ?? ''))
    : courses
  const favoriteCourses = courses.filter(c => favorites.has(c.id))

  const sortLabel: Record<SortOption, string> = {
    az: t.coursesSortAZ,
    za: t.coursesSortZA,
    rating: t.coursesSortRating,
    popular: t.coursesSortPopular,
  }

  const doUnlock = async () => {
    if (!unlockModal) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      const res = await creditsApi.unlock(unlockModal.course.id, 'course', unlockModal.course.credit_cost ?? 0)
      if (res.ok) {
        setCredits(res.balance ?? credits - (unlockModal.course.credit_cost ?? 0))
        setCourses(prev => prev.map(c =>
          c.id === unlockModal.course.id ? { ...c, is_accessible: true } : c
        ))
        setUnlockModal(null)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        router.push({ pathname: '/course/[slug]', params: { slug: unlockModal.course.slug } })
      } else {
        setUnlockError(res.message ?? t.creditsNotEnough)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch {
      setUnlockError(t.errUnknown)
    } finally {
      setUnlocking(false)
    }
  }

  const doUnlockWithGems = async () => {
    if (!unlockModal) return
    setUnlockingGems(true)
    setUnlockError(null)
    try {
      const res = await gemsApi.unlock(unlockModal.course.id, 'course')
      if (res.ok) {
        setGems(res.balance)
        setCourses(prev => prev.map(c =>
          c.id === unlockModal.course.id ? { ...c, is_accessible: true } : c
        ))
        setUnlockModal(null)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        router.push({ pathname: '/course/[slug]', params: { slug: unlockModal.course.slug } })
      } else {
        setUnlockError(t.gemsInsufficient)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch (e: any) {
      setUnlockError(e.message || t.errUnknown)
    } finally {
      setUnlockingGems(false)
    }
  }

  const handleCoursePress = (item: Course) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    const accessible = item.is_unlocked === true || (item.credit_cost ?? 0) === 0
    if (accessible) {
      router.push({ pathname: '/course/[slug]', params: { slug: item.slug } })
      return
    }
    setUnlockError(null)
    setUnlockModal({ course: item, visible: true })
  }

  const clearFilters = () => {
    Haptics.selectionAsync()
    setQuery('')
    setActiveCat('all')
    setActiveSubcat(null)
    setActiveTag(null)
    setSort('az')
    setActiveLevel(null)
  }

  const renderItem = useCallback(({ item }: { item: Course }) => {
    const accessible = item.is_unlocked === true || (item.credit_cost ?? 0) === 0
    const cost = item.credit_cost ?? 0
    const enoughCredits = credits >= cost
    const accent = item.thumbnail_color ?? CAT_ACCENT[item.category?.toLowerCase() ?? ''] ?? CAT_ACCENT[item.subcategory?.toLowerCase() ?? ''] ?? colors.gold2
    const bg = item.thumbnail_bg ?? 'rgba(196,150,58,0.1)'
    const icon = item.thumbnail_icon ?? '◈'
    const catKey = item.category ?? ''
    const catChip = CAT_CHIP[catKey] ?? CAT_CHIP.all
    const levelStyle = item.level ? LEVEL_STYLES[item.level] : null
    const progress = item.progress_pct ?? (item.lesson_count ? Math.round(((item.completed_count ?? 0) / item.lesson_count) * 100) : 0)
    const isFav = favorites.has(item.id)

    // Deterministic fake student count (100–9999 range) based on course id hash
    const studentSeed = item.id.split('').reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) | 0, 0)
    const studentCount = 100 + (Math.abs(studentSeed) % 9900)
    const studentDisplay = studentCount >= 1000 ? `${(studentCount / 1000).toFixed(1)}k` : String(studentCount)

    return (
      <TouchableOpacity
        style={[s.card, !accessible && s.cardLocked]}
        onPress={() => handleCoursePress(item)}
        activeOpacity={0.85}
      >
        {/* Thumbnail header */}
        <View style={[s.cardThumb, { backgroundColor: bg }]}>
          {item.thumbnail_url ? (
            <Image
              source={{ uri: item.thumbnail_url }}
              style={s.thumbImg}
              resizeMode="cover"
              onError={() => {
                setCourses(prev => prev.map(c => c.id === item.id ? { ...c, thumbnail_url: null } : c))
              }}
            />
          ) : (
            <View style={s.thumbFallback}>
              <View style={[s.thumbRing, { borderColor: accent + '30' }]} />
              <Text style={[s.thumbIcon, { color: accent }]}>{icon}</Text>
            </View>
          )}

          {levelStyle && (
            <View style={[s.levelBadge, { backgroundColor: levelStyle.bg, borderColor: levelStyle.color + '40' }]}>
              <Text style={[s.levelBadgeText, { color: levelStyle.color }]}>{t[levelStyle.label_key]}</Text>
            </View>
          )}

          {/* Favorite button */}
          <TouchableOpacity
            style={s.favBtn}
            onPress={e => { e.stopPropagation(); toggleFavorite(item.id) }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
          >
            <Animated.Text style={[s.favIcon, isFav && s.favIconActive, { transform: [{ scale: getFavScale(item.id) }] }]}>
              {isFav ? '♥' : '♡'}
            </Animated.Text>
          </TouchableOpacity>

          {!accessible && (
            <View style={s.lockOverlay}>
              <Text style={s.lockEmoji}>🔒</Text>
              {enoughCredits
                ? <Text style={[s.lockCost, { color: '#4ADE80' }]}>🪙{cost} → {t.unlock}</Text>
                : <Text style={[s.lockCost, { color: colors.gold2 }]}>🪙{cost}</Text>
              }
            </View>
          )}
        </View>

        {/* Card body */}
        <View style={s.cardBody}>
          <View style={s.cardBodyTop}>
            <View style={[s.catPill, { backgroundColor: catChip.bg, borderColor: catChip.border }]}>
              <Text style={[s.catPillText, { color: catChip.text }]}>{(item.subcategory ?? item.category)?.toUpperCase()}</Text>
            </View>
            {item.section_count != null && item.lesson_count != null && (
              <Text style={s.metaText}>
                {item.section_count} {t.coursesSections} · {item.lesson_count} {t.coursesLessons}
              </Text>
            )}
          </View>

          <Text style={[s.cardTitle, !accessible && { color: colors.dim }]} numberOfLines={2}>
            {item.title}
          </Text>

          {item.excerpt ? (
            <Text style={[s.cardExcerpt, !accessible && { opacity: 0.45 }]} numberOfLines={2}>
              {item.excerpt.replace(/\\n/g, '\n').replace(/\n+/g, ' — ')}
            </Text>
          ) : null}

          {item.tags && item.tags.length > 0 && (
            <View style={s.tagRow}>
              {item.tags.slice(0, 4).map(tag => (
                <TouchableOpacity
                  key={tag}
                  style={[s.tagPill, activeTag === tag && s.tagPillActive]}
                  onPress={e => {
                    e.stopPropagation()
                    Haptics.selectionAsync()
                    setActiveTag(prev => prev === tag ? null : tag)
                  }}
                >
                  <Text style={[s.tagPillText, activeTag === tag && s.tagPillTextActive]}>{tag}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {accessible && (item.lesson_count ?? 0) > 0 && (
            <View style={s.progressWrap}>
              <View style={s.progressTrack}>
                <View style={[s.progressFill, { width: `${progress}%` as any, backgroundColor: accent }]} />
              </View>
              <Text style={s.progressLabel}>{progress}%</Text>
            </View>
          )}

          {accessible && (
            <Text style={s.studentCount}>👥 {studentDisplay} {t.studentsLabel}</Text>
          )}

          <View style={s.cardFooter}>
            {accessible ? (
              <View style={[s.ctaPill, { borderColor: accent + '50', backgroundColor: accent + '12' }]}>
                <Text style={[s.ctaPillText, { color: accent }]}>
                  {(item.completed_count ?? 0) > 0 ? t.coursesContinue : t.coursesStart}
                </Text>
              </View>
            ) : (
              <View style={[s.ctaPill, { borderColor: enoughCredits ? '#4ADE8050' : 'rgba(196,150,58,0.3)', backgroundColor: enoughCredits ? 'rgba(74,222,128,0.08)' : 'rgba(196,150,58,0.08)' }]}>
                <Text style={[s.ctaPillText, { color: enoughCredits ? '#4ADE80' : colors.gold2 }]}>
                  {enoughCredits ? `🪙${cost} → ${t.coursesUnlockFor}` : `🪙${cost} ${t.coursesCreditsNeeded}`}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [credits, favorites, t, toggleFavorite])

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />

      {/* Header */}
      <View style={s.header}>
        <View style={s.headerTop}>
          <Text style={s.eyebrow}>{t.library}</Text>
          <View style={s.headerRight}>
            {/* Sort button */}
            <TouchableOpacity
              style={s.sortBtn}
              onPress={() => { Haptics.selectionAsync(); setShowSortMenu(true) }}
            >
              <Text style={s.sortBtnIcon}>⇅</Text>
              <Text style={s.sortBtnText}>{sortLabel[sort]}</Text>
            </TouchableOpacity>
            <View style={[s.creditsRow]}>
              <Text style={s.creditsIcon}>🪙</Text>
              <Text style={s.creditsVal}>{credits}</Text>
              <Text style={s.creditsUnit}> {t.creditsLabel}</Text>
            </View>
          </View>
        </View>
        <Text style={s.title}>{t.coursesTitle}</Text>

        {/* Search bar */}
        <View style={s.searchWrap}>
          <Text style={s.searchIcon}>🔍</Text>
          <TextInput
            style={s.search}
            placeholder={`${t.search}…`}
            placeholderTextColor={colors.dim}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={s.searchClear}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Catégories principales */}
      <View style={s.cats}>
        <FlatList
          horizontal showsHorizontalScrollIndicator={false}
          data={mainCats} keyExtractor={c => c}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          renderItem={({ item }) => {
            const chip = CAT_CHIP[item] ?? CAT_CHIP.all
            const isActive = activeCat === item
            const node = categoryTree.find(n => n.category === item)
            const label = item === 'all' ? t.coursesAll : item
            return (
              <TouchableOpacity
                style={[s.catBtn, isActive && { borderColor: chip.border, backgroundColor: chip.bg }]}
                onPress={() => {
                  Haptics.selectionAsync()
                  setActiveCat(item)
                  setActiveSubcat(null)
                  setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                }}
              >
                <Text style={[s.catBtnText, isActive && { color: chip.text }]}>{label.toUpperCase()}</Text>
                {node && <Text style={[s.catBtnCount, isActive && { color: chip.text, opacity: 0.7 }]}> {node.count}</Text>}
              </TouchableOpacity>
            )
          }}
        />
      </View>

      {/* Sous-catégories (apparaissent quand une catégorie principale est sélectionnée) */}
      {subcats.length > 0 && (
        <View style={s.subcats}>
          <FlatList
            horizontal showsHorizontalScrollIndicator={false}
            data={subcats} keyExtractor={sc => sc.subcategory}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 6 }}
            renderItem={({ item }) => {
              const chip = SUBCAT_CHIP[item.subcategory] ?? { border: 'rgba(255,255,255,0.1)', bg: 'transparent', text: colors.muted }
              const isActive = activeSubcat === item.subcategory
              return (
                <TouchableOpacity
                  style={[s.subcatBtn, isActive && { borderColor: chip.border, backgroundColor: chip.bg }]}
                  onPress={() => {
                    Haptics.selectionAsync()
                    setActiveSubcat(prev => prev === item.subcategory ? null : item.subcategory)
                    setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                  }}
                >
                  <Text style={[s.subcatBtnText, isActive && { color: chip.text }]}>
                    {item.subcategory}
                  </Text>
                  <Text style={[s.subcatBtnCount, isActive && { color: chip.text, opacity: 0.6 }]}> {item.count}</Text>
                </TouchableOpacity>
              )
            }}
          />
        </View>
      )}

      {/* Tag actif — badge supprimable */}
      {activeTag && (
        <View style={s.activeTagRow}>
          <Text style={s.activeTagLabel}>Tag :</Text>
          <TouchableOpacity
            style={s.activeTagPill}
            onPress={() => { Haptics.selectionAsync(); setActiveTag(null) }}
          >
            <Text style={s.activeTagText}>{activeTag}</Text>
            <Text style={s.activeTagClose}> ✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Level chips */}
      <View style={s.levelChips}>
        {(['Débutant', 'Intermédiaire', 'Expert'] as const).map(lvl => {
          const style = LEVEL_STYLES[lvl]
          const isActive = activeLevel === lvl
          return (
            <TouchableOpacity
              key={lvl}
              style={[s.levelChip, isActive && { borderColor: style.color + '60', backgroundColor: style.bg }]}
              onPress={() => { Haptics.selectionAsync(); setActiveLevel(isActive ? null : lvl) }}
            >
              <Text style={[s.levelChipText, isActive && { color: style.color }]}>{t[style.label_key]}</Text>
            </TouchableOpacity>
          )
        })}
      </View>

      {/* Clear filters */}
      {isFiltered && (
        <TouchableOpacity style={s.clearFilters} onPress={clearFilters}>
          <Text style={s.clearFiltersText}>✕ {t.coursesClearFilters}</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={{ paddingTop: 8 }}>
          {[1,2,3,4].map(i => <SkeletonCourse key={i} />)}
        </View>
      ) : fetchError ? (
        <EmptyState
          icon="📡"
          title={t.errNoConnection}
          subtitle={t.retry}
          variant="empty"
          actionLabel={t.retry}
          onAction={() => { setLoading(true); loadData(1, true).finally(() => setLoading(false)) }}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={filteredCourses}
          keyExtractor={item => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={filteredCourses.length === 0 ? s.emptyContainer : { paddingTop: 14, paddingBottom: 40 }}
          renderItem={renderItem}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          ListHeaderComponent={useMemo(() => favoriteCourses.length > 0 ? (
            <View style={s.favSection}>
              <Text style={s.favSectionTitle}>♥ FAVORIS</Text>
              {favoriteCourses.map(item => (
                <View key={item.id}>
                  {renderItem({ item })}
                </View>
              ))}
              <View style={s.favDivider} />
            </View>
          ) : null, [favoriteCourses, renderItem])}
          onEndReached={hasMore ? loadMore : undefined}
          onEndReachedThreshold={0.3}
          ListFooterComponent={loadingMore ? (
            <View style={s.loadMoreWrap}>
              <ActivityIndicator color={colors.gold2} size="small" />
            </View>
          ) : hasMore ? (
            <TouchableOpacity style={s.loadMoreBtn} onPress={loadMore}>
              <Text style={s.loadMoreText}>{t.coursesLoadMore}</Text>
            </TouchableOpacity>
          ) : null}
          ListEmptyComponent={
            <EmptyState
              icon={isFiltered ? '🔍' : '▦'}
              title={isFiltered ? t.search : t.coursesEmpty}
              subtitle={isFiltered ? (debouncedQuery ? `"${debouncedQuery}"` : t.coursesEmpty) : t.coursesEmpty}
              variant={isFiltered ? 'search' : 'empty'}
              actionLabel={isFiltered ? t.coursesClearFilters : undefined}
              onAction={isFiltered ? clearFilters : undefined}
            />
          }
        />
      )}

      {/* Sort modal */}
      <Modal
        visible={showSortMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSortMenu(false)}
      >
        <Pressable style={s.modalBackdrop} onPress={() => setShowSortMenu(false)}>
          <View style={s.sortSheet}>
            <Text style={s.sortSheetTitle}>{t.coursesSort}</Text>
            {(['az', 'za', 'rating', 'popular'] as SortOption[]).map(opt => (
              <TouchableOpacity
                key={opt}
                style={[s.sortOption, sort === opt && s.sortOptionActive]}
                onPress={() => {
                  Haptics.selectionAsync()
                  setSort(opt)
                  setShowSortMenu(false)
                  setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                }}
              >
                <Text style={[s.sortOptionText, sort === opt && s.sortOptionTextActive]}>
                  {sortLabel[opt]}
                </Text>
                {sort === opt && <Text style={s.sortCheckmark}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* Unlock modal */}
      <Modal
        visible={!!unlockModal?.visible}
        transparent
        animationType="slide"
        onRequestClose={() => setUnlockModal(null)}
      >
        <Pressable style={s.modalBackdrop} onPress={() => setUnlockModal(null)}>
          <View style={s.modalSheet}>
            {unlockModal?.course && (() => {
              const c = unlockModal.course
              const accent = c.thumbnail_color ?? CAT_ACCENT[c.category?.toLowerCase() ?? ''] ?? colors.gold2
              const bg = c.thumbnail_bg ?? 'rgba(196,150,58,0.1)'
              const icon = c.thumbnail_icon ?? '◈'
              const levelStyle = c.level ? LEVEL_STYLES[c.level] : null
              const cost = c.credit_cost ?? 0
              const enough = credits >= cost

              return (
                <>
                  <View style={[s.modalThumb, { backgroundColor: bg, borderColor: accent + '30' }]}>
                    <Text style={[s.modalIcon, { color: accent }]}>{icon}</Text>
                  </View>

                  <View style={s.modalMeta}>
                    {levelStyle && (
                      <View style={[s.levelBadge, { backgroundColor: levelStyle.bg, borderColor: levelStyle.color + '40' }]}>
                        <Text style={[s.levelBadgeText, { color: levelStyle.color }]}>{t[levelStyle.label_key]}</Text>
                      </View>
                    )}
                    <Text style={[s.catPillText, { color: CAT_CHIP[c.category ?? '']?.text ?? colors.muted }]}>
                      {c.category?.toUpperCase()}
                    </Text>
                  </View>

                  <Text style={s.modalTitle} numberOfLines={2}>{c.title}</Text>

                  {c.section_count != null && (
                    <Text style={s.modalMeta2}>
                      {c.section_count} {t.coursesSections} · {c.lesson_count} {t.coursesLessons}
                    </Text>
                  )}

                  <View style={s.modalCostRow}>
                    <View style={[s.modalCostBox, { borderColor: accent + '40' }]}>
                      <Text style={[s.modalCostNum, { color: accent }]}>🪙 {cost}</Text>
                      <Text style={s.modalCostLabel}>{t.coursesCreditsNeeded}</Text>
                    </View>
                    <Text style={s.modalArrow}>→</Text>
                    <View style={[s.modalCostBox, { borderColor: enough ? '#4ADE8040' : colors.border }]}>
                      <Text style={[s.modalCostNum, { color: enough ? '#4ADE80' : colors.dim }]}>🪙 {credits}</Text>
                      <Text style={s.modalCostLabel}>{t.creditsBalance}</Text>
                    </View>
                  </View>

                  {unlockError && (
                    <View style={s.errorBox}>
                      <Text style={s.errorText}>{unlockError}</Text>
                    </View>
                  )}

                  {enough ? (
                    <TouchableOpacity
                      style={[s.modalBtn, { backgroundColor: accent }]}
                      onPress={doUnlock}
                      disabled={unlocking}
                      activeOpacity={0.85}
                    >
                      {unlocking
                        ? <ActivityIndicator color="#0A0A0A" />
                        : <Text style={s.modalBtnText}>{t.coursesUnlockFor} — 🪙{cost}</Text>
                      }
                    </TouchableOpacity>
                  ) : (
                    <>
                      <View style={s.insufficientBox}>
                        <Text style={s.insufficientText}>{t.podcastsInsufficientCredits}</Text>
                        <Text style={s.missingText}>+{cost - credits} {t.creditsMissing}</Text>
                      </View>
                      {/* Gems alternative */}
                      {gems >= GEMS_COST.course ? (
                        <TouchableOpacity
                          style={[s.modalBtn, { backgroundColor: '#7C3AED', marginBottom: 10 }]}
                          onPress={doUnlockWithGems}
                          disabled={unlockingGems}
                          activeOpacity={0.85}
                        >
                          {unlockingGems
                            ? <ActivityIndicator color="#fff" />
                            : <Text style={[s.modalBtnText, { color: '#fff' }]}>
                                {`💎 ${t.coursesUnlockFor} (${GEMS_COST.course} 💎) — ${gems} 💎`}
                              </Text>
                          }
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[s.modalBtn, { backgroundColor: colors.gold, marginBottom: 10 }]}
                          onPress={() => { setUnlockModal(null); router.push('/shop' as any) }}
                          activeOpacity={0.85}
                        >
                          <Text style={s.modalBtnText}>💎 {t.buyGemsBtn} →</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity style={s.modalBtnSecondary} onPress={() => setUnlockModal(null)}>
                        <Text style={s.modalBtnSecondaryText}>{t.close}</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </>
              )
            })()}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 10 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  creditsIcon: { fontSize: 10, color: colors.gold2 },
  creditsVal: { fontFamily: 'Courier New', fontSize: 12, color: colors.gold, fontWeight: '700' },
  creditsUnit: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },

  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.bg1 },
  sortBtnIcon: { fontSize: 11, color: colors.muted },
  sortBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.5, color: colors.muted },

  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, gap: 8 },
  searchIcon: { fontSize: 13 },
  search: { flex: 1, paddingVertical: 12, color: colors.fg, fontSize: 14 },
  searchClear: { fontSize: 12, color: colors.dim, padding: 4 },

  cats: { paddingVertical: 14, borderBottomWidth: 0 },
  catBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center' },
  catBtnText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  catBtnCount: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim },

  subcats: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  subcatBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center' },
  subcatBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.dim },
  subcatBtnCount: { fontFamily: 'Courier New', fontSize: 7, color: colors.dim },

  activeTagRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  activeTagLabel: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 1 },
  activeTagPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  activeTagText: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2, letterSpacing: 0.5 },
  activeTagClose: { fontSize: 9, color: colors.gold2 },

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  tagPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', backgroundColor: 'rgba(255,255,255,0.03)' },
  tagPillActive: { borderColor: 'rgba(196,150,58,0.4)', backgroundColor: 'rgba(196,150,58,0.1)' },
  tagPillText: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim, letterSpacing: 0.3 },
  tagPillTextActive: { color: colors.gold2 },

  levelChips: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border, borderBottomWidth: 1, borderBottomColor: colors.border },
  levelChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  levelChipText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  clearFilters: { marginHorizontal: 20, marginTop: 10, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(59,130,246,0.3)', borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: 'rgba(59,130,246,0.06)' },
  clearFiltersText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.5, color: '#60A5FA' },

  emptyContainer: { flex: 1 },

  card: { marginHorizontal: 20, marginBottom: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg1, overflow: 'hidden' },
  cardLocked: { opacity: 0.88 },

  cardThumb: { width: '100%', height: 110, alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' },
  thumbImg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  thumbFallback: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  thumbRing: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 1 },
  thumbIcon: { fontSize: 38, fontWeight: '900' },
  levelBadge: { position: 'absolute', top: 10, left: 12, borderRadius: 100, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  levelBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, fontWeight: '700' },
  lockOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(10,10,10,0.55)', alignItems: 'center', justifyContent: 'center', gap: 4 },
  lockEmoji: { fontSize: 22 },
  lockCost: { fontFamily: 'Courier New', fontSize: 11, fontWeight: '700' },

  cardBody: { padding: 16, gap: 8 },
  cardBodyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  catPill: { borderRadius: 100, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  catPillText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  metaText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 0.5, color: colors.dim },
  cardTitle: { fontSize: 18, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, lineHeight: 24 },
  cardExcerpt: { fontSize: 13, color: colors.muted, lineHeight: 19 },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressTrack: { flex: 1, height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2 },
  progressLabel: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim },

  studentCount: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim, letterSpacing: 0.5 },
  cardFooter: {},
  ctaPill: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100, borderWidth: 1 },
  ctaPillText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.5, fontWeight: '700' },

  favBtn: { position: 'absolute', top: 10, right: 12, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.35)' },
  favIcon: { fontSize: 17, color: 'rgba(255,255,255,0.5)' },
  favIconActive: { color: '#EF4444' },

  favSection: { marginBottom: 4 },
  favSectionTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: '#EF4444', paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10, opacity: 0.85 },
  favDivider: { height: 1, backgroundColor: colors.border, marginHorizontal: 20, marginTop: 4, marginBottom: 16 },

  loadMoreWrap: { paddingVertical: 20, alignItems: 'center' },
  loadMoreBtn: { marginHorizontal: 20, marginBottom: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  loadMoreText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },

  // Sort sheet
  sortSheet: {
    position: 'absolute', top: 80, right: 20,
    backgroundColor: colors.bg2,
    borderRadius: 14, borderWidth: 1, borderColor: colors.border,
    paddingVertical: 8, minWidth: 160,
    shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16,
    elevation: 10,
  },
  sortSheetTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted, paddingHorizontal: 16, paddingVertical: 8 },
  sortOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  sortOptionActive: { backgroundColor: 'rgba(255,255,255,0.04)' },
  sortOptionText: { fontSize: 14, color: colors.muted },
  sortOptionTextActive: { color: colors.fg, fontWeight: '700' },
  sortCheckmark: { fontSize: 13, color: colors.gold2 },

  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.bg1,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderTopWidth: 1, borderColor: colors.border,
    padding: 28, paddingBottom: 44,
    alignItems: 'center', gap: 14,
  },
  modalThumb: { width: 76, height: 76, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  modalIcon: { fontSize: 34 },
  modalMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modalMeta2: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.fg, textAlign: 'center', letterSpacing: -0.3 },
  modalCostRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6, width: '100%' },
  modalCostBox: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', gap: 3 },
  modalCostNum: { fontFamily: 'Courier New', fontSize: 18, fontWeight: '900' },
  modalCostLabel: { fontSize: 10, color: colors.muted },
  modalArrow: { fontSize: 20, color: colors.dim },
  errorBox: { backgroundColor: 'rgba(239,68,68,0.1)', borderRadius: 10, padding: 10, width: '100%' },
  errorText: { color: '#F87171', fontSize: 13, textAlign: 'center' },
  modalBtn: { width: '100%', borderRadius: 100, paddingVertical: 16, alignItems: 'center', marginTop: 4 },
  modalBtnText: { fontWeight: '800', fontSize: 15, color: '#0A0A0A' },
  insufficientBox: { width: '100%', backgroundColor: 'rgba(196,150,58,0.08)', borderRadius: 12, padding: 14, alignItems: 'center', gap: 4 },
  insufficientText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19 },
  missingText: { fontFamily: 'Courier New', fontSize: 11, color: '#F59E0B' },
  modalBtnSecondary: { paddingVertical: 14, alignItems: 'center', width: '100%' },
  modalBtnSecondaryText: { color: colors.muted, fontSize: 14 },
})
