import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput, Animated,
  StyleSheet, RefreshControl, Modal, Pressable, ActivityIndicator, Keyboard,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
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
import Icon from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'
// Niveau de difficulté : table + normalisation PARTAGÉES avec `course/[slug].tsx`.
// Les copies locales avaient divergé (« Avancé » connu du détail, ignoré de la liste).
import { levelStyle } from '../../lib/courseLevel'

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
  student_count?: number
  thumbnail_url?: string | null
  thumbnail_icon?: string | null
  thumbnail_color?: string | null
  thumbnail_bg?: string | null
  progress_pct?: number
}

type SubCategory = { subcategory: string; count: number }
type CategoryNode = { category: string; count: number; subcategories: SubCategory[] }

// Le tri « Note » a été RETIRÉ : `courses.avg_rating` vaut `DEFAULT 3.5` pour tous les cours
// (schema.py:621) et `rating_count` vaut 0 — trier sur une constante ne trie rien, et aucune
// note n'est affichée dans la liste. On expose à la place `newest`, que le backend honore déjà
// (`db/courses.py:263` → `created_at DESC`) et qui repose sur une donnée réelle.
// `popular` (→ `student_count DESC`) est conservé : la donnée est réelle et s'enrichit à
// chaque inscription ; la carte affiche désormais ce compteur quand il est non nul.
type SortOption = 'az' | 'za' | 'popular' | 'newest'

// Source unique : le menu de tri, la validation du tri restauré du disque et le test
// `scripts/test-courses-screen.mjs` lisent tous cette liste.
const SORT_OPTIONS: readonly SortOption[] = ['az', 'za', 'popular', 'newest'] as const

// Identité OR/NOIR : toutes les puces catégorie partagent le MÊME style doré de marque
// (fini le bleu/vert/orange hors-marque que Marvin a signalé). La distinction se fait par
// le libellé, pas par une couleur aléatoire. Les badges de DIFFICULTÉ restent sémantiques
// (vert/ambre/orange/rouge) car c'est une convention universelle utile — cf. `lib/courseLevel`.
//
// Il y avait une table `CAT_CHIP` qui ne connaissait que 5 catégories ; la prod en publie 16
// (`/api/public/courses/categories` : Funnels, Content, Copywriting, E-Commerce…). Les 11 autres
// — ET la puce « Tous les cours », donc l'état PAR DÉFAUT de l'écran — retombaient sur un style
// « muted » (bordure blanche 12 %, texte blanc 50 %) impossible à distinguer de l'état INACTIF
// (bordure blanche 10 %, texte `muted` #888d92) : sélectionner « Funnels » ne se voyait pas.
// Les cartes de ces mêmes catégories portaient en plus une pastille grise au milieu de pastilles
// dorées. Une seule apparence, valable pour toute catégorie, présente ou future.
const CHIP_GOLD = { border: 'rgba(196,150,58,0.4)', bg: 'rgba(196,150,58,0.08)', text: palette.brandLight }


// « La liste est-elle filtrée ? » — une seule définition, pas deux copies à tenir synchronisées.
// Elle décide À LA FOIS de l'endpoint interrogé (branche filtrée = pages de 20) et du bandeau
// « Effacer les filtres ». Les deux copies précédentes avaient déjà divergé une fois.
type FilterState = { cat: string; subcat: string | null; tag: string | null; q: string; sort: SortOption }
const anyFilterActive = (f: FilterState): boolean =>
  f.cat !== 'all' || f.subcat !== null || f.tag !== null || f.q.trim() !== '' || f.sort !== 'az'

const PAGE_SIZE = 20
// Sans filtre, on charge par tranches plus larges (moins d'allers-retours sur un catalogue de
// ~851 cours). Le seuil `hasMore` DOIT rester égal à la taille de page demandée : une constante,
// pas deux littéraux `50` à tenir synchronisés à la main.
const PAGE_SIZE_UNFILTERED = 50

// Clé de persistance des filtres/tri (snapshot sans TTL, cf. getOffline/setOffline).
// v2 : le champ `level` a disparu (filtre par niveau supprimé, cf. plus bas).
const FILTERS_KEY = 'courses_filters_v2'

// Le déblocage (crédits ET gemmes) vit dans l'écran de détail `course/[slug].tsx` :
// la liste ouvre toujours le détail, même verrouillé. Un ancien Modal de déblocage
// vivait ici sans être jamais ouvert — c'était le SEUL point d'entrée gemmes du
// parcours cours, donc les gemmes achetées étaient inutilisables. Supprimé.

export default function CoursesScreen() {
  const { t } = useLang()
  const [courses, setCourses] = useState<Course[]>([])
  const [query, setQuery] = useState('')
  const [activeCat, setActiveCat] = useState('all')
  const [activeSubcat, setActiveSubcat] = useState<string | null>(null)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [categoryTree, setCategoryTree] = useState<CategoryNode[]>([])
  // Total CANONIQUE des cours servi par /api/courses/categories — même chiffre que le Home
  // et que la liste. On l'affiche sur la pastille « Tous les cours » plutôt que la somme des
  // catégories (qui rate les cours à catégorie NULL).
  const [catalogTotal, setCatalogTotal] = useState<number | undefined>(undefined)
  const [topTags, setTopTags] = useState<string[]>([])
  const [sort, setSort] = useState<SortOption>('az')
  const [showSortMenu, setShowSortMenu] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const { credits, refresh: refreshCredits } = useCredits() // solde partagé (source unique)
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const listRef = useRef<FlatList<Course>>(null)
  const favScales = useRef<Record<string, Animated.Value>>({})

  function getFavScale(id: string): Animated.Value {
    if (!favScales.current[id]) favScales.current[id] = new Animated.Value(1)
    return favScales.current[id]
  }
  const debouncedQuery = useDebounce(query, 350)

  const isFiltered = anyFilterActive({ cat: activeCat, subcat: activeSubcat, tag: activeTag, q: debouncedQuery, sort })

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
    } catch {}
  }, [])

  const loadCategories = useCallback(async () => {
    try {
      const res = await api('/api/courses/categories')
      // New format: { categories: [{category, count, subcategories}], tags: string[] }
      if (res?.categories) {
        setCategoryTree(res.categories)
        setTopTags(res.tags ?? [])
        if (typeof res.total === 'number') setCatalogTotal(res.total)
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
    const hasFilters = anyFilterActive({ cat: activeCat, subcat: activeSubcat, tag: activeTag, q: debouncedQuery, sort })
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
        // MÊME endpoint que la branche filtrée — l'ancien commentaire (« serveur GCP, 1456 cours »)
        // décrivait une infra qui n'existe pas : tout passe par api.marcusvance.com (VPS), et le
        // catalogue publié compte ~851 cours. La seule différence ici est la taille de page : on
        // en charge plus d'un coup quand rien n'est filtré, et on met la 1ʳᵉ page en cache hors-ligne.
        const res = await api(`/api/courses/filtered?per_page=${PAGE_SIZE_UNFILTERED}&page=${pageNum}`)
        data = Array.isArray(res) ? res : (res?.courses ?? res?.data ?? [])
        setHasMore(data.length >= PAGE_SIZE_UNFILTERED)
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
        const saved = await getOffline<{ cat: string; subcat: string | null; sort: SortOption; tag: string | null }>(FILTERS_KEY)
        if (saved) {
          setActiveCat(saved.cat || 'all')
          setActiveSubcat(saved.subcat ?? null)
          // Un tri retiré depuis (`rating`) ne doit pas ressusciter depuis le disque.
          setSort(SORT_OPTIONS.includes(saved.sort) ? saved.sort : 'az')
          setActiveTag(saved.tag ?? null)
        }
      } catch {}
      filtersRestored.current = true
    })()
  }, [])
  useEffect(() => {
    if (!filtersRestored.current) return
    setOffline(FILTERS_KEY, { cat: activeCat, subcat: activeSubcat, sort, tag: activeTag }).catch(() => {})
  }, [activeCat, activeSubcat, sort, activeTag])

  // Tirer pour rafraîchir ne rechargeait ni les favoris ni l'arbre de catégories : les
  // compteurs des puces et les cours épinglés restaient figés sur l'état du premier montage,
  // même après un cœur ajouté depuis l'écran de détail. Tout ce que l'écran affiche est
  // rechargé, et rien de plus.
  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    try {
      await Promise.all([loadData(1, true, true), loadCredits(), loadCategories(), loadFavorites()])
    } catch {} finally { setRefreshing(false) }
  }, [loadData, loadCredits, loadCategories, loadFavorites])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const nextPage = page + 1
    setPage(nextPage)
    await loadData(nextPage, false)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, loadData])

  const mainCats = useMemo(() => ['all', ...categoryTree.map(n => n.category)], [categoryTree])
  // Total canonique du serveur en priorité (= Home + liste) ; repli sur la somme des
  // catégories pour l'ancien format d'API sans champ `total`.
  const totalCourseCount = useMemo(
    () => (catalogTotal != null
      ? catalogTotal
      : categoryTree.length ? categoryTree.reduce((sum, n) => sum + (n.count ?? 0), 0) : undefined),
    [catalogTotal, categoryTree],
  )

  const favoriteCourses = useMemo(() =>
    courses.filter(c => favorites.has(c.id)),
    [courses, favorites]
  )

  // Les favoris sont épinglés en tête d'écran : les laisser AUSSI dans la liste principale
  // les affichait deux fois, à quelques centimètres d'intervalle.
  const listCourses = useMemo(() =>
    favoriteCourses.length > 0 ? courses.filter(c => !favorites.has(c.id)) : courses,
    [courses, favorites, favoriteCourses.length]
  )

  const sortLabel = useMemo<Record<SortOption, string>>(() => ({
    az: t.coursesSortAZ,
    za: t.coursesSortZA,
    popular: t.coursesSortPopular,
    newest: t.coursesSortNewest,
  }), [t])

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
  }

  const renderItem = useCallback(({ item }: { item: Course }) => {
    const accessible = item.is_unlocked === true || item.is_accessible === true || (item.credit_cost ?? 0) === 0
    const cost = item.credit_cost ?? 0
    const enoughCredits = credits >= cost
    // Identité or/noir : on IGNORE thumbnail_color/thumbnail_bg (couleurs aléatoires hors-marque).
    const accent = colors.gold2
    const bg = 'rgba(196,150,58,0.08)'
    const lvlStyle = levelStyle(item.level)
    const rawProgress = item.progress_pct ?? (item.lesson_count ? Math.round(((item.completed_count ?? 0) / item.lesson_count) * 100) : 0)
    // Une barre ne dépasse jamais son rail : `completed_count > lesson_count` (leçon retirée
    // d'un cours déjà entamé) donnait un remplissage > 100 %.
    const progress = Math.max(0, Math.min(100, rawProgress))
    // « Terminé » n'a de sens que si le cours a des leçons : un cours vide est à 0 %, pas fini.
    const isDone = (item.lesson_count ?? 0) > 0 && progress >= 100
    const isFav = favorites.has(item.id)
    const catLabel = (item.subcategory ?? item.category ?? '').toUpperCase()
    const students = item.student_count ?? 0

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
          {/* Cover COULEUR d'origine du cours (`thumbnail_url`, servie depuis realbizcourses.com/
              wp-content/uploads) — comme les podcasts, décision de Marvin : PAS d'or/noir-isation.
              Si la cover est absente ou morte (404), BrandThumb retombe sur une scène or/noir UNIQUE
              dérivée du slug (jamais une image cassée, jamais une tuile partagée par catégorie). */}
          <BrandThumb
            seedKey={item.slug || item.id}
            category={item.category}
            subcategory={item.subcategory}
            artworkUrl={item.thumbnail_url}
            label={item.title}
            style={s.thumbFallback}
          />

          {/* Voile de verrouillage — `pointerEvents="none"` : sans lui, cette vue absolue
              coiffait le bouton favori (rendu AVANT elle) et volait son tap. On ne pouvait
              PAS mettre un cours verrouillé en favori. Le badge de niveau et le cœur sont
              désormais rendus APRÈS le voile : ils restent nets et cliquables. */}
          {!accessible && (
            <View style={s.lockOverlay} pointerEvents="none">
              <Icon name="lock" size={22} />
              <View style={s.lockCostRow}>
                <Icon name="credits" size={13} color={enoughCredits ? palette.positive : colors.gold2} />
                <Text style={[s.lockCost, { color: enoughCredits ? palette.positive : colors.gold2 }]}>
                  {cost}
                </Text>
              </View>
            </View>
          )}

          {lvlStyle && (
            <View style={[s.levelBadge, { backgroundColor: lvlStyle.bg, borderColor: lvlStyle.color + '40' }]}>
              <Text style={[s.levelBadgeText, { color: lvlStyle.color }]}>{t[lvlStyle.label_key]}</Text>
            </View>
          )}

          {/* Favorite button */}
          <TouchableOpacity
            style={s.favBtn}
            onPress={e => { e.stopPropagation(); toggleFavorite(item.id) }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: isFav }}
            accessibilityLabel={t.favoritesTitle}
          >
            <Animated.View style={{ transform: [{ scale: getFavScale(item.id) }] }}>
              <Icon name={isFav ? 'heart' : 'heartOutline'} size={18} color={isFav ? palette.negative : 'rgba(255,255,255,0.7)'} />
            </Animated.View>
          </TouchableOpacity>
        </View>

        {/* Card body */}
        <View style={s.cardBody}>
          <View style={s.cardBodyTop}>
            {/* Pastille vide si le cours n'a ni sous-catégorie ni catégorie : on ne la rend pas. */}
            {catLabel ? (
              <View style={[s.catPill, { backgroundColor: CHIP_GOLD.bg, borderColor: CHIP_GOLD.border }]}>
                <Text style={[s.catPillText, { color: CHIP_GOLD.text }]} numberOfLines={2} ellipsizeMode="tail">{catLabel}</Text>
              </View>
            ) : <View />}
            {item.section_count != null && item.lesson_count != null && (
              <Text style={s.metaText} numberOfLines={1}>
                {item.section_count} {t.coursesSections} · {item.lesson_count} {t.coursesLessons}
              </Text>
            )}
          </View>

          {/* Le tri « Populaire » s'appuie sur `student_count` : on le MONTRE, sinon l'option
              trie sur un signal invisible. Masqué à 0 — un « 0 étudiant » ne vend rien. */}
          {students > 0 && (
            <Text style={s.studentsText} numberOfLines={1}>
              {students} {t.studentsLabel}
            </Text>
          )}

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
                  accessibilityRole="button"
                  accessibilityState={{ selected: activeTag === tag }}
                  accessibilityLabel={tag}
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
            {accessible && isDone ? (
              // `coursesCompleted` était traduit dans les 13 langues et appelé NULLE PART :
              // un cours fini à 100 % invitait encore à « Continuer ». L'état terminé se voit
              // maintenant, en vert, avec la coche rendue par l'icône (le « ✓ » était collé
              // dans la chaîne i18n — un glyphe absent du mono, donc un tofu en puissance).
              <View style={[s.ctaPill, s.ctaPillRow, { borderColor: palette.positive + '50', backgroundColor: palette.positiveFaint }]}>
                <Icon name="check" size={12} color={palette.positive} />
                <Text style={[s.ctaPillText, { color: palette.positive }]} numberOfLines={1}>{t.coursesCompleted}</Text>
              </View>
            ) : accessible ? (
              <View style={[s.ctaPill, { borderColor: accent + '50', backgroundColor: accent + '12' }]}>
                <Text style={[s.ctaPillText, { color: accent }]}>
                  {(item.completed_count ?? 0) > 0 ? t.coursesContinue : t.coursesStart}
                </Text>
              </View>
            ) : (
              <View style={[s.ctaPill, s.ctaPillRow, { borderColor: enoughCredits ? palette.positive + '50' : 'rgba(196,150,58,0.3)', backgroundColor: enoughCredits ? palette.positiveFaint : 'rgba(196,150,58,0.08)' }]}>
                <Icon name="credits" size={12} color={enoughCredits ? palette.positive : colors.gold2} />
                {/* `coursesUnlockFor` = « Débloquer pour » : le placer APRÈS le coût donnait
                    « 50 → Débloquer pour », une préposition qui ne gouverne rien — cassé dans
                    les 13 langues. Le coût est déjà porté par l'icône + le nombre à gauche. */}
                <Text style={[s.ctaPillText, { color: enoughCredits ? palette.positive : colors.gold2 }]} numberOfLines={1}>
                  {enoughCredits ? `${cost} → ${t.unlock}` : `${cost} ${t.coursesCreditsNeeded}`}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [credits, favorites, t, toggleFavorite, activeTag])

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
              accessibilityRole="button"
              accessibilityLabel={`${t.coursesSort} : ${sortLabel[sort]}`}
            >
              <Icon name="sort" size={12} color={palette.muted} />
              {/* `ScreenHeader` ne rétrécit pas son slot droit (`flexShrink: 0`) : un libellé
                  long (« Neueste », « Популярные ») repoussait le titre de l'écran. */}
              <Text style={s.sortBtnText} numberOfLines={1}>{sortLabel[sort]}</Text>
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

        {/* RESSOURCES — seconde porte d'entrée. `app/(tabs)/resources.tsx` est déclaré
            `href: null` dans le layout des onglets : absent de la barre du bas, il n'est
            atteignable que par un `push` explicite. Jusqu'ici un SEUL écran le faisait —
            la grille « Accès rapide » de l'accueil — donc il fallait revenir à l'accueil
            pour trouver un catalogue payant. On l'expose là où se trouve quelqu'un qui
            parcourt DÉJÀ le catalogue. Placé APRÈS l'abonnement, qui inclut tout : on ne
            cannibalise pas le plan. `scripts/test-resources-reachable.mjs` garde les deux
            entrées — un écran `href: null` que plus personne ne pousse est une route morte. */}
        <TouchableOpacity
          style={s.resourcesLink}
          onPress={() => { Haptics.selectionAsync(); router.push('/resources' as any) }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t.navResources}
        >
          <Icon name="doc" size={15} />
          <View style={s.resourcesLinkBody}>
            <Text style={s.resourcesLinkTitle}>{t.navResources}</Text>
            <Text style={s.resourcesLinkSub}>{t.resourcesCtaSub}</Text>
          </View>
          <Text style={s.resourcesLinkArrow}>→</Text>
        </TouchableOpacity>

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
            const isActive = activeCat === item
            const node = categoryTree.find(n => n.category === item)
            const label = item === 'all' ? t.coursesAll : item
            // « Tous les cours » était la seule puce sans compteur, alors que c'est la seule
            // dont le chiffre tient tout le catalogue. On somme l'arbre — pas de requête en plus.
            const count = item === 'all' ? totalCourseCount : node?.count
            return (
              <TouchableOpacity
                style={[s.catBtn, isActive && { borderColor: CHIP_GOLD.border, backgroundColor: CHIP_GOLD.bg }]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={count != null ? `${label} (${count})` : label}
                onPress={() => {
                  Haptics.selectionAsync()
                  setActiveCat(item)
                  setActiveSubcat(null)
                  setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                }}
              >
                <Text style={[s.catBtnText, isActive && { color: CHIP_GOLD.text }]}>{label.toUpperCase()}</Text>
                {count != null && <Text style={[s.catBtnCount, isActive && { color: CHIP_GOLD.text, opacity: 0.7 }]}> {count}</Text>}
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
              const isActive = activeSubcat === item.subcategory
              return (
                <TouchableOpacity
                  style={[s.subcatBtn, isActive && { borderColor: CHIP_GOLD.border, backgroundColor: CHIP_GOLD.bg }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={`${item.subcategory} (${item.count})`}
                  onPress={() => {
                    Haptics.selectionAsync()
                    setActiveSubcat(prev => prev === item.subcategory ? null : item.subcategory)
                    setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                  }}
                >
                  <Text style={[s.subcatBtnText, isActive && { color: CHIP_GOLD.text }]}>
                    {item.subcategory}
                  </Text>
                  <Text style={[s.subcatBtnCount, isActive && { color: CHIP_GOLD.text, opacity: 0.6 }]}> {item.count}</Text>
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
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`${t.close} — ${activeTag}`}
          >
            <Text style={s.activeTagText}>{activeTag}</Text>
            <Icon name="close" size={10} color={palette.brandLight} />
          </TouchableOpacity>
        </View>
      )}

      {/* Le filtre par NIVEAU a été supprimé (et non simplement masqué). Ses chips vivaient
          derrière un `false &&` — donc inatteignables — mais l'état `activeLevel` restait
          persisté et filtrait la page COURANTE côté client : un niveau resté en mémoire
          d'une version précédente vidait la liste sans que rien ne l'explique, et la
          pagination comptait des cours jamais affichés. Le badge de niveau sur la vignette
          (`lib/courseLevel`) reste, lui : c'est de l'information, pas un filtre. */}

      {/* Clear filters */}
      {isFiltered && (
        <TouchableOpacity
          style={s.clearFilters}
          onPress={clearFilters}
          accessibilityRole="button"
          accessibilityLabel={t.coursesClearFilters}
        >
          <Icon name="close" size={11} color={palette.brandLight} />
          <Text style={s.clearFiltersText}>{t.coursesClearFilters}</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={{ paddingTop: 8 }}>
          {[1,2,3,4].map(i => <SkeletonCourse key={i} />)}
        </View>
      ) : fetchError ? (
        <EmptyState
          icon="!"
          iconName="warning"
          title={t.errNoConnection}
          subtitle={t.retry}
          variant="empty"
          actionLabel={t.retry}
          onAction={() => { setLoading(true); loadData(1, true).finally(() => setLoading(false)) }}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={listCourses}
          keyExtractor={item => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listCourses.length === 0 && favoriteCourses.length === 0 ? s.emptyContainer : { paddingTop: 14, paddingBottom: 40 }}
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
            // Si les seuls cours chargés sont des favoris, ils sont TOUS dans l'en-tête et
            // `listCourses` est vide : afficher « Aucun cours » sous une liste de favoris
            // bien visible serait un mensonge.
            favoriteCourses.length > 0 ? null : (
              <EmptyState
                icon={isFiltered ? '?' : '·'}
                iconName={isFiltered ? 'search' : 'courses'}
                title={t.coursesEmpty}
                // Titre et sous-titre affichaient tous deux « Aucun cours disponible ».
                // Le sous-titre porte maintenant la RAISON : le terme cherché, ou l'action.
                subtitle={isFiltered ? (debouncedQuery ? `« ${debouncedQuery} »` : t.coursesClearFilters) : t.retry}
                variant={isFiltered ? 'search' : 'empty'}
                actionLabel={isFiltered ? t.coursesClearFilters : t.retry}
                onAction={isFiltered ? clearFilters : () => { setLoading(true); loadData(1, true).finally(() => setLoading(false)) }}
              />
            )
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
            {SORT_OPTIONS.map(opt => (
              <TouchableOpacity
                key={opt}
                style={[s.sortOption, sort === opt && s.sortOptionActive]}
                accessibilityRole="radio"
                accessibilityState={{ selected: sort === opt }}
                accessibilityLabel={sortLabel[opt]}
                onPress={() => {
                  Haptics.selectionAsync()
                  setSort(opt)
                  setShowSortMenu(false)
                  setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50)
                }}
              >
                <Text style={[s.sortOptionText, sort === opt && s.sortOptionTextActive]} numberOfLines={1}>
                  {sortLabel[opt]}
                </Text>
                {sort === opt && <Icon name="check" size={13} color={palette.brandLight} />}
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>

    </Screen>
  )
}

const s = StyleSheet.create({
  headerSub: { paddingHorizontal: sp[6], paddingBottom: sp[2], borderBottomWidth: 1, borderBottomColor: palette.border, gap: sp[3] },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  resourcesLink: { flexDirection: 'row', alignItems: 'center', gap: sp[2], borderWidth: 1, borderColor: palette.brand + '45', backgroundColor: palette.brandFaint, borderRadius: radius.sm + 2, paddingHorizontal: sp[3], paddingVertical: sp[2] + 2 },
  resourcesLinkBody: { flex: 1, gap: 1 },
  resourcesLinkTitle: { fontFamily: fontFamily.sans, fontSize: fontSize.sm, color: palette.brandLight, fontWeight: '600' },
  resourcesLinkSub: { fontFamily: fontFamily.sans, fontSize: fontSize.micro, color: palette.muted },
  resourcesLinkArrow: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, color: palette.brandLight },

  creditsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  creditsVal: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, color: palette.brand, fontWeight: '700' },
  creditsUnit: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight },

  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: sp[1], borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1], backgroundColor: palette.surface1 },
  // Borné : le slot droit de `ScreenHeader` ne rétrécit pas, un libellé long mangerait le titre.
  sortBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.muted, maxWidth: 78 },

  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, paddingHorizontal: sp[3], gap: sp[2] },
  search: { flex: 1, paddingVertical: sp[2], color: palette.fg, fontSize: fontSize.sm, fontFamily: fontFamily.sans },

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

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: sp[1] + 2 },
  tagPill: { paddingHorizontal: sp[2], paddingVertical: 3, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border, backgroundColor: 'rgba(255,255,255,0.03)' },
  tagPillActive: { borderColor: palette.brand + '40', backgroundColor: palette.brandFaint },
  tagPillText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 0.3 },
  tagPillTextActive: { color: palette.brandLight },

  // Ce bouton était BLEU (#3B82F6, bordure + fond + texte `palette.info`) dans un écran qui
  // proclame en tête « fini le bleu/vert/orange hors-marque ». Ramené à l'or.
  clearFilters: { marginHorizontal: sp[5], marginTop: sp[2] + 2, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: sp[1] + 2, borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 1, backgroundColor: palette.brandFaint },
  clearFiltersText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.brandLight },

  emptyContainer: { flex: 1 },

  card: { marginHorizontal: sp[5], marginBottom: sp[4], borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface1, overflow: 'hidden' },
  cardLocked: { opacity: 0.88 },

  cardThumb: { width: '100%', height: 110, alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' },
  thumbFallback: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  levelBadge: { position: 'absolute', top: 10, left: 12, borderRadius: radius.full, borderWidth: 1, paddingHorizontal: sp[2], paddingVertical: 3 },
  levelBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, fontWeight: '700' },
  lockOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(10,10,10,0.55)', alignItems: 'center', justifyContent: 'center', gap: sp[1] },
  lockCostRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  lockCost: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, fontWeight: '700' },

  cardBody: { padding: sp[4], gap: sp[2] },
  cardBodyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: sp[2] },
  // Sans `flexShrink`, la pastille ne cédait pas un pixel : « DÉVELOPPEMENT PERSONNEL »
  // (catégorie réelle, letterSpacing 2) écrasait « 3 sections · 12 leçons » à zéro.
  catPill: { flexShrink: 1, borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 3, borderWidth: 1 },
  catPillText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  metaText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.dim, flexShrink: 1 },
  studentsText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.brandDeep },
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
  sortOptionText: { fontSize: fontSize.md, color: palette.muted, fontFamily: fontFamily.sans, flexShrink: 1, marginRight: sp[2] },
  sortOptionTextActive: { color: palette.fg, fontFamily: fontFamily.sansBold },

  // Backdrop partagé (feuille de tri).
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
})
