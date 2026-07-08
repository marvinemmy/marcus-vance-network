import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput, Animated,
  StyleSheet, RefreshControl, Modal, Pressable, ActivityIndicator, Image, Keyboard,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { creditsApi, gemsApi, GEMS_COST, api } from '../../lib/api-client'
import { useCredits } from '../../lib/CreditsContext'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
// backward compat alias
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
}
import { useDebounce } from '../../lib/useDebounce'
import { useLang } from '../../lib/LanguageContext'
import OfflineBanner from '../../components/OfflineBanner'
import EmptyState from '../../components/EmptyState'
import PremiumCTA from '../../components/PremiumCTA'
import { SkeletonCourse } from '../../components/SkeletonLoader'
import { getCached, setCached, getOffline, setOffline } from '../../lib/cache'
import Icon, { type IconName } from '../../lib/Icon'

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

// Détecte un glyphe emoji/symbole « propre » vs un mojibake (ex. « ðŸ"£ » issu d'un
// décodage Latin-1 d'un emoji UTF-8). On ne rend le thumbnail_icon brut QUE s'il est propre ;
// sinon on retombe sur une icône de marque dorée (voir categoryIcon).
function isCleanGlyph(s?: string | null): boolean {
  if (!s) return false
  const str = s.trim()
  if (!str) return false
  for (const ch of str) {
    const cp = ch.codePointAt(0)!
    const ok =
      cp >= 0x1F000 ||                    // emoji & pictogrammes (plan astral)
      (cp >= 0x2600 && cp <= 0x27BF) ||   // symboles divers & dingbats
      (cp >= 0x2190 && cp <= 0x21FF) ||   // flèches
      (cp >= 0x2B00 && cp <= 0x2BFF) ||   // symboles/flèches divers
      (cp >= 0x25A0 && cp <= 0x25FF) ||   // formes géométriques (◈ ◉)
      cp === 0xFE0F || cp === 0x200D ||   // variation selector 16, ZWJ
      (cp >= 0x1F1E6 && cp <= 0x1F1FF)    // indicateurs régionaux
    if (!ok) return false
  }
  return true
}

// Catégorie → icône de marque (dorée) pour les cartes sans vignette exploitable.
function categoryIcon(category?: string | null, subcategory?: string | null): IconName {
  const c = `${category ?? ''} ${subcategory ?? ''}`.toLowerCase()
  if (c.includes('market'))                                                 return 'chart'
  if (c.includes('financ') || c.includes('argent') || c.includes('money'))  return 'credits'
  if (c.includes('sales') || c.includes('vente'))                           return 'target'
  if (c.includes('business') || c.includes('commerce'))                     return 'target'
  if (c.includes('mind') || c.includes('développ') || c.includes('perso'))  return 'bulb'
  if (c.includes('content') || c.includes('contenu') || c.includes('copy') || c.includes('brand') || c.includes('writ')) return 'blog'
  if (c.includes('ai') || c.includes('tech') || c.includes('auto'))         return 'rocket'
  return 'book'
}

const LEVEL_STYLES: Record<string, { label_key: 'coursesBeginner' | 'coursesIntermediate' | 'coursesExpert'; color: string; bg: string }> = {
  'Débutant':       { label_key: 'coursesBeginner',     color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
  'Beginner':       { label_key: 'coursesBeginner',     color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
  'Intermédiaire':  { label_key: 'coursesIntermediate', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  'Intermediate':   { label_key: 'coursesIntermediate', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  'Expert':         { label_key: 'coursesExpert',       color: '#EF4444', bg: 'rgba(239,68,68,0.12)'  },
}

// `level` en base est corrompu sur ~814/851 cours (`D�butant`, `IntermÃ©diaire`…) → le lookup
// LEVEL_STYLES échoue (badge manquant) et le filtre par niveau rate ces cours. On normalise par
// préfixe ASCII vers la clé canonique FR avant tout usage. Voir APP-POLISH.md (nettoyage DB à part).
function normalizeLevel(raw?: string | null): string | null {
  if (!raw) return null
  const c = raw.toLowerCase()
  if (c.startsWith('interm'))                       return 'Intermédiaire'
  if (c.startsWith('exp'))                           return 'Expert'
  if (c.startsWith('d') || c.startsWith('beg'))     return 'Débutant'
  return raw
}

const PAGE_SIZE = 20

// Clé de persistance des filtres/tri (snapshot sans TTL, cf. getOffline/setOffline).
const FILTERS_KEY = 'courses_filters_v1'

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
  const { credits, refresh: refreshCredits } = useCredits() // solde partagé (source unique)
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
      await refreshCredits() // crédits via le contexte partagé
      const gemsRes = await gemsApi.getBalance().catch(() => null)
      if (gemsRes?.balance != null) setGems(gemsRes.balance)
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

  // Persistance des filtres/tri/catégorie entre sessions : l'utilisateur retrouve
  // son contexte (catégorie, sous-catégorie, tri, niveau, tag) au retour dans l'app.
  const filtersRestored = useRef(false)
  useEffect(() => {
    (async () => {
      try {
        const saved = await getOffline<{ cat: string; subcat: string | null; sort: SortOption; level: string | null; tag: string | null }>(FILTERS_KEY)
        if (saved) {
          setActiveCat(saved.cat || 'all')
          setActiveSubcat(saved.subcat ?? null)
          setSort(saved.sort || 'az')
          setActiveLevel(saved.level ?? null)
          setActiveTag(saved.tag ?? null)
        }
      } catch {}
      filtersRestored.current = true
    })()
  }, [])
  useEffect(() => {
    if (!filtersRestored.current) return
    setOffline(FILTERS_KEY, { cat: activeCat, subcat: activeSubcat, sort, level: activeLevel, tag: activeTag }).catch(() => {})
  }, [activeCat, activeSubcat, sort, activeLevel, activeTag])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    try { await Promise.all([loadData(1, true, true), loadCredits()]) } catch {} finally { setRefreshing(false) }
  }, [loadData, loadCredits])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const nextPage = page + 1
    setPage(nextPage)
    await loadData(nextPage, false)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, loadData])

  const mainCats = useMemo(() => ['all', ...categoryTree.map(n => n.category)], [categoryTree])

  const LEVEL_EQUIV = useMemo<Record<string, string[]>>(() => ({
    'Débutant':      ['Débutant', 'Beginner'],
    'Intermédiaire': ['Intermédiaire', 'Intermediate'],
    'Expert':        ['Expert', 'Advanced'],
  }), [])

  const filteredCourses = useMemo(() =>
    activeLevel
      ? courses.filter(c => (LEVEL_EQUIV[activeLevel] ?? [activeLevel]).includes(normalizeLevel(c.level) ?? ''))
      : courses,
    [courses, activeLevel, LEVEL_EQUIV]
  )

  const favoriteCourses = useMemo(() =>
    courses.filter(c => favorites.has(c.id)),
    [courses, favorites]
  )

  const sortLabel = useMemo<Record<SortOption, string>>(() => ({
    az: t.coursesSortAZ,
    za: t.coursesSortZA,
    rating: t.coursesSortRating,
    popular: t.coursesSortPopular,
  }), [t])

  const doUnlock = async () => {
    if (!unlockModal) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      const res = await creditsApi.unlock(unlockModal.course.id, 'course', unlockModal.course.credit_cost ?? 0)
      if (res.ok) {
        refreshCredits()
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
    const accessible = item.is_unlocked === true || item.is_accessible === true || (item.credit_cost ?? 0) === 0
    // On ouvre toujours le détail : description + curriculum consultables même verrouillé.
    // Si verrouillé, les leçons restent gated et un bouton "Débloquer" s'affiche dans le détail.
    router.push({ pathname: '/course/[slug]', params: {
      slug: item.slug,
      locked: accessible ? '0' : '1',
      cost: String(item.credit_cost ?? 0),
    } })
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
    const accessible = item.is_unlocked === true || item.is_accessible === true || (item.credit_cost ?? 0) === 0
    const cost = item.credit_cost ?? 0
    const enoughCredits = credits >= cost
    // Identité or/noir : on IGNORE thumbnail_color/thumbnail_bg (couleurs aléatoires hors-marque).
    const accent = colors.gold2
    const bg = 'rgba(196,150,58,0.08)'
    const glyphClean = isCleanGlyph(item.thumbnail_icon)
    const catKey = item.category ?? ''
    const catChip = CAT_CHIP[catKey] ?? CAT_CHIP.all
    const _lvl = normalizeLevel(item.level); const levelStyle = _lvl ? LEVEL_STYLES[_lvl] : null
    const progress = item.progress_pct ?? (item.lesson_count ? Math.round(((item.completed_count ?? 0) / item.lesson_count) * 100) : 0)
    const isFav = favorites.has(item.id)

    return (
      <TouchableOpacity
        style={[s.card, !accessible && s.cardLocked]}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}${accessible ? '' : ` — ${t.locked.toLowerCase()}`}`}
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
              {glyphClean
                ? <Text style={[s.thumbIcon, { color: accent }]}>{item.thumbnail_icon}</Text>
                : <Icon name={categoryIcon(item.category, item.subcategory)} size={40} />}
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
            <Animated.View style={{ transform: [{ scale: getFavScale(item.id) }] }}>
              <Icon name={isFav ? 'heart' : 'heartOutline'} size={18} color={isFav ? palette.negative : 'rgba(255,255,255,0.7)'} />
            </Animated.View>
          </TouchableOpacity>

          {!accessible && (
            <View style={s.lockOverlay}>
              <Icon name="lock" size={22} />
              <View style={s.lockCostRow}>
                <Icon name="credits" size={13} color={enoughCredits ? '#4ADE80' : colors.gold2} />
                <Text style={[s.lockCost, { color: enoughCredits ? '#4ADE80' : colors.gold2 }]}>
                  {enoughCredits ? `${cost} → ${t.unlock}` : String(cost)}
                </Text>
              </View>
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
            <Text style={[s.cardExcerpt, !accessible && { opacity: 0.6 }]} numberOfLines={2}>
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

          <View style={s.cardFooter}>
            {accessible ? (
              <View style={[s.ctaPill, { borderColor: accent + '50', backgroundColor: accent + '12' }]}>
                <Text style={[s.ctaPillText, { color: accent }]}>
                  {(item.completed_count ?? 0) > 0 ? t.coursesContinue : t.coursesStart}
                </Text>
              </View>
            ) : (
              <View style={[s.ctaPill, s.ctaPillRow, { borderColor: enoughCredits ? '#4ADE8050' : 'rgba(196,150,58,0.3)', backgroundColor: enoughCredits ? 'rgba(74,222,128,0.08)' : 'rgba(196,150,58,0.08)' }]}>
                <Icon name="credits" size={12} color={enoughCredits ? '#4ADE80' : colors.gold2} />
                <Text style={[s.ctaPillText, { color: enoughCredits ? '#4ADE80' : colors.gold2 }]}>
                  {enoughCredits ? `${cost} → ${t.coursesUnlockFor}` : `${cost} ${t.coursesCreditsNeeded}`}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [credits, favorites, t, toggleFavorite])

  // Header "Favoris" mémoïsé AU NIVEAU RACINE (jamais dans le JSX conditionnel de la FlatList,
  // sinon le hook n'est appelé qu'après chargement -> "Rendered more hooks than during the previous render").
  const favHeader = useMemo(() => favoriteCourses.length > 0 ? (
    <View style={s.favSection}>
      <View style={s.favSectionTitleRow}>
        <Icon name="heart" size={13} color={palette.negative} />
        <Text style={[s.favSectionTitle, { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, opacity: 1 }]}>{t.favoritesTitle}</Text>
      </View>
      {favoriteCourses.map(item => (
        <View key={item.id}>
          {renderItem({ item })}
        </View>
      ))}
      <View style={s.favDivider} />
    </View>
  ) : null, [favoriteCourses, renderItem, t])

  return (
    <Screen header={<OfflineBanner />}>

      {/* Header */}
      <ScreenHeader
        eyebrow={t.library}
        title={t.coursesTitle}
        border={false}
        right={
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
              <Icon name="credits" size={14} />
              <Text style={s.creditsVal}>{credits}</Text>
              <Text style={s.creditsUnit}> {t.creditsLabel}</Text>
            </View>
          </View>
        }
      />

      <View style={s.headerSub}>
        {/* S'abonner — débloque tout le catalogue (masqué si déjà abonné) */}
        <PremiumCTA compact />

        {/* Search bar */}
        <View style={s.searchWrap}>
          <Icon name="search" size={15} />
          <TextInput
            style={s.search}
            placeholder={`${t.search}…`}
            placeholderTextColor={colors.dim}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={t.close}>
              <Icon name="close" size={14} color={colors.dim} />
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
          <Text style={s.activeTagLabel}>{t.tagLabel}</Text>
          <TouchableOpacity
            style={s.activeTagPill}
            onPress={() => { Haptics.selectionAsync(); setActiveTag(null) }}
          >
            <Text style={s.activeTagText}>{activeTag}</Text>
            <Text style={s.activeTagClose}> ✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Chips de NIVEAU masqués : déclutter (QA #3) — on réduit la barre de filtres à
          2 niveaux max (Catégorie → Sous-catégorie). Le filtrage par niveau reste possible
          côté code (activeLevel) mais n'encombre plus l'UI en permanence. Bloc conservé pour
          réintroduction éventuelle derrière un "Plus de filtres". */}
      {false && (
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
      )}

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
          ListHeaderComponent={favHeader}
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
              actionLabel={isFiltered ? t.coursesClearFilters : t.retry}
              onAction={isFiltered ? clearFilters : () => { setLoading(true); loadData(1, true).finally(() => setLoading(false)) }}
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
              const accent = colors.gold2
              const bg = 'rgba(196,150,58,0.08)'
              const glyphClean = isCleanGlyph(c.thumbnail_icon)
              const _lvl = normalizeLevel(c.level); const levelStyle = _lvl ? LEVEL_STYLES[_lvl] : null
              const cost = c.credit_cost ?? 0
              const enough = credits >= cost

              return (
                <>
                  <View style={[s.modalThumb, { backgroundColor: bg, borderColor: accent + '30' }]}>
                    {glyphClean
                      ? <Text style={[s.modalIcon, { color: accent }]}>{c.thumbnail_icon}</Text>
                      : <Icon name={categoryIcon(c.category, c.subcategory)} size={34} />}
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
                      <View style={s.modalCostNumRow}>
                        <Icon name="credits" size={16} color={accent} />
                        <Text style={[s.modalCostNum, { color: accent }]}>{cost}</Text>
                      </View>
                      <Text style={s.modalCostLabel}>{t.coursesCreditsNeeded}</Text>
                    </View>
                    <Text style={s.modalArrow}>→</Text>
                    <View style={[s.modalCostBox, { borderColor: enough ? '#4ADE8040' : colors.border }]}>
                      <View style={s.modalCostNumRow}>
                        <Icon name="credits" size={16} color={enough ? '#4ADE80' : colors.dim} />
                        <Text style={[s.modalCostNum, { color: enough ? '#4ADE80' : colors.dim }]}>{credits}</Text>
                      </View>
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
    </Screen>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },

  headerSub: { paddingHorizontal: sp[6], paddingBottom: sp[2], borderBottomWidth: 1, borderBottomColor: palette.border, gap: sp[3] },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  creditsIcon: { fontSize: fontSize.caption, color: palette.brandLight },
  creditsVal: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, color: palette.brand, fontWeight: '700' },
  creditsUnit: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight },
  title: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.5 },

  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: sp[1], borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1], backgroundColor: palette.surface1 },
  sortBtnIcon: { fontSize: fontSize.caption, color: palette.muted },
  sortBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.muted },

  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, paddingHorizontal: sp[3], gap: sp[2] },
  searchIcon: { fontSize: fontSize.xs },
  search: { flex: 1, paddingVertical: sp[2], color: palette.fg, fontSize: fontSize.sm, fontFamily: fontFamily.sans },
  searchClear: { fontSize: fontSize.sm, color: palette.dim, padding: sp[1] },

  cats: { paddingVertical: sp[2], borderBottomWidth: 0 },
  catBtn: { paddingHorizontal: sp[3] + 2, paddingVertical: sp[1] + 1, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border, flexDirection: 'row', alignItems: 'center' },
  catBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 2, color: palette.muted },
  catBtnCount: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim },

  subcats: { paddingVertical: sp[1] + 2, borderBottomWidth: 1, borderBottomColor: palette.border },
  subcatBtn: { paddingHorizontal: sp[3], paddingVertical: sp[1] + 1, borderRadius: radius.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center' },
  subcatBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.dim },
  subcatBtnCount: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim },

  activeTagRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: sp[5], paddingVertical: sp[2], gap: sp[2], borderBottomWidth: 1, borderBottomColor: palette.border },
  activeTagLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 1 },
  activeTagPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  activeTagText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight, letterSpacing: 0.5 },
  activeTagClose: { fontSize: fontSize.micro, color: palette.brandLight },

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: sp[1] + 2 },
  tagPill: { paddingHorizontal: sp[2], paddingVertical: 3, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border, backgroundColor: 'rgba(255,255,255,0.03)' },
  tagPillActive: { borderColor: palette.brand + '40', backgroundColor: palette.brandFaint },
  tagPillText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 0.3 },
  tagPillTextActive: { color: palette.brandLight },

  levelChips: { flexDirection: 'row', gap: sp[2], paddingHorizontal: sp[5], paddingVertical: sp[1] + 2, borderTopWidth: 1, borderTopColor: palette.border, borderBottomWidth: 1, borderBottomColor: palette.border },
  levelChip: { paddingHorizontal: sp[3] + 2, paddingVertical: sp[1], borderRadius: radius.full, borderWidth: 1, borderColor: palette.border },
  levelChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted },
  clearFilters: { marginHorizontal: sp[5], marginTop: sp[2] + 2, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(59,130,246,0.3)', borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 1, backgroundColor: 'rgba(59,130,246,0.06)' },
  clearFiltersText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.info },

  emptyContainer: { flex: 1 },

  card: { marginHorizontal: sp[5], marginBottom: sp[4], borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface1, overflow: 'hidden' },
  cardLocked: { opacity: 0.88 },

  cardThumb: { width: '100%', height: 110, alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' },
  thumbImg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  thumbFallback: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  thumbRing: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 1 },
  thumbIcon: { fontSize: 38, fontFamily: fontFamily.sansBlack },
  levelBadge: { position: 'absolute', top: 10, left: 12, borderRadius: radius.full, borderWidth: 1, paddingHorizontal: sp[2], paddingVertical: 3 },
  levelBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, fontWeight: '700' },
  lockOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(10,10,10,0.55)', alignItems: 'center', justifyContent: 'center', gap: sp[1] },
  lockCostRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  lockCost: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, fontWeight: '700' },

  cardBody: { padding: sp[4], gap: sp[2] },
  cardBodyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  catPill: { borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  catPillText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  metaText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.dim },
  cardTitle: { fontSize: fontSize.h4, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.5, lineHeight: 24 },
  cardExcerpt: { fontSize: fontSize.xs, color: palette.muted, lineHeight: 19, fontFamily: fontFamily.sans },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  progressTrack: { flex: 1, height: 3, backgroundColor: palette.border, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2 },
  progressLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim },

  cardFooter: {},
  ctaPill: { alignSelf: 'flex-start', paddingHorizontal: sp[3] + 2, paddingVertical: sp[1] + 3, borderRadius: radius.full, borderWidth: 1 },
  ctaPillRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ctaPillText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, fontWeight: '700' },

  favBtn: { position: 'absolute', top: 10, right: 12, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.35)' },

  favSection: { marginBottom: sp[1] },
  favSectionTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.negative, paddingHorizontal: sp[5], paddingTop: sp[3] + 2, paddingBottom: sp[2] + 2, opacity: 0.85 },
  favSectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: sp[5], paddingTop: sp[3] + 2, paddingBottom: sp[2] + 2, opacity: 0.85 },
  favDivider: { height: 1, backgroundColor: palette.border, marginHorizontal: sp[5], marginTop: sp[1], marginBottom: sp[4] },

  loadMoreWrap: { paddingVertical: sp[5], alignItems: 'center' },
  loadMoreBtn: { marginHorizontal: sp[5], marginBottom: sp[5], borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, paddingVertical: sp[3] + 2, alignItems: 'center' },
  loadMoreText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 1, color: palette.muted },

  // Sort sheet
  sortSheet: {
    position: 'absolute', top: 80, right: sp[5],
    backgroundColor: palette.surface2,
    borderRadius: radius.md, borderWidth: 1, borderColor: palette.border,
    paddingVertical: sp[2], minWidth: 160,
    shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16,
    elevation: 10,
  },
  sortSheetTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted, paddingHorizontal: sp[4], paddingVertical: sp[2] },
  sortOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[4], paddingVertical: sp[3] },
  sortOptionActive: { backgroundColor: 'rgba(255,255,255,0.04)' },
  sortOptionText: { fontSize: fontSize.md, color: palette.muted, fontFamily: fontFamily.sans },
  sortOptionTextActive: { color: palette.fg, fontFamily: fontFamily.sansBold },
  sortCheckmark: { fontSize: fontSize.xs, color: palette.brandLight },

  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: palette.surface1,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    borderTopWidth: 1, borderColor: palette.border,
    padding: sp[7], paddingBottom: 44,
    alignItems: 'center', gap: sp[3] + 2,
  },
  modalThumb: { width: 76, height: 76, borderRadius: radius.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  modalIcon: { fontSize: 34 },
  modalMeta: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  modalMeta2: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted },
  modalTitle: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBold, color: palette.fg, textAlign: 'center', letterSpacing: -0.3 },
  modalCostRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3], marginTop: sp[1] + 2, width: '100%' },
  modalCostBox: { flex: 1, borderWidth: 1, borderRadius: radius.md, padding: sp[3], alignItems: 'center', gap: 3 },
  modalCostNumRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  modalCostNum: { fontFamily: fontFamily.mono, fontSize: fontSize.h4, fontWeight: '900' },
  modalCostLabel: { fontSize: fontSize.caption, color: palette.muted, fontFamily: fontFamily.sans },
  modalArrow: { fontSize: fontSize.h3, color: palette.dim },
  errorBox: { backgroundColor: palette.negativeFaint, borderRadius: radius.sm + 2, padding: sp[2] + 2, width: '100%' },
  errorText: { color: '#F87171', fontSize: fontSize.xs, textAlign: 'center', fontFamily: fontFamily.sans },
  modalBtn: { width: '100%', borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center', marginTop: sp[1] },
  modalBtnText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.md, color: palette.onBrand },
  insufficientBox: { width: '100%', backgroundColor: palette.brandFaint, borderRadius: radius.md, padding: sp[3] + 2, alignItems: 'center', gap: sp[1] },
  insufficientText: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 19, fontFamily: fontFamily.sans },
  missingText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.warning },
  modalBtnSecondary: { paddingVertical: sp[3] + 2, alignItems: 'center', width: '100%' },
  modalBtnSecondaryText: { color: palette.muted, fontSize: fontSize.md, fontFamily: fontFamily.sans },
})
