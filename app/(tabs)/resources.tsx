import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, RefreshControl, ActivityIndicator, Image, Linking,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
  error: palette.negative, success: palette.positive, info: palette.info,
}
import { useLang } from '../../lib/LanguageContext'
import EmptyState from '../../components/EmptyState'
import Icon, { type IconName } from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'

// Familles de ressources — miroir EXACT de `content_rules.DISPLAY_KINDS` côté serveur.
// L'ordre est celui des filtres à l'écran ; `other` ferme la marche (c'est le repli).
type ResourceKind =
  | 'prompts' | 'checklist' | 'toolstack' | 'template'
  | 'workbook' | 'guide' | 'bundle' | 'ebook' | 'other'

const KIND_ICON: Record<ResourceKind, IconName> = {
  prompts: 'sparkle', checklist: 'check', toolstack: 'gear', template: 'doc',
  workbook: 'pen', guide: 'compass', bundle: 'books', ebook: 'book', other: 'doc',
}

// Termes de marque, non traduits — comme « Podcast » ou le sous-titre « Listicles ·
// Templates · Guides · Ebooks » déjà à l'écran. Seul `other` est un mot courant : il passe
// par i18n.
const KIND_LABEL: Record<Exclude<ResourceKind, 'other'>, string> = {
  prompts: 'Prompts', checklist: 'Checklist', toolstack: 'Toolstack', template: 'Template',
  workbook: 'Workbook', guide: 'Guide', bundle: 'Bundle', ebook: 'Ebook',
}

type Resource = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string | null
  // Pas de champ `thumbnail_*` ici : le backend en renvoie (icône emoji mojibake, couleurs
  // indigo héritées, artwork realbizcourses.com expiré) mais aucun n'est de marque. La carte
  // rend une vignette or/noir dérivée du titre (`BrandThumb`).
  tags: string[]
  // Famille servie par le backend (`content_rules.resource_kind`). Optionnelle : une réponse
  // en cache d'avant cette version n'en a pas → repli `resourceIcon` sur le titre.
  resource_type?: ResourceKind
  // URL du fichier téléchargeable (feature-detect : on n'affiche le bouton que si présent).
  // Backend : exposer un de ces champs sur la ressource pour activer le téléchargement.
  file_url?: string | null
  drive_url?: string | null
  download_url?: string | null
  pdf_url?: string | null
  url?: string | null
}

type TypeMeta = { type: ResourceKind; count: number }

// Retourne la première URL de fichier disponible sur la ressource, sinon null.
function resourceFileUrl(item: Resource): string | null {
  const candidate = item.file_url ?? item.drive_url ?? item.download_url ?? item.pdf_url ?? item.url
  return typeof candidate === 'string' && /^https?:\/\//i.test(candidate) ? candidate : null
}

type CategoryMeta = { category: string; count: number }

// Icône de la famille. Le backend tranche (`resource_type`) : lui seul voit le suffixe de
// titre (« … - Prompts ») et le content_type. Le repli ci-dessous ne sert qu'aux réponses
// mises en cache avant que le champ n'existe — il regardait des mots français sur des titres
// anglais, donc rendait 'doc' pour à peu près tout.
function resourceIcon(item: Resource): IconName {
  if (item.resource_type && KIND_ICON[item.resource_type]) return KIND_ICON[item.resource_type]
  const txt = (item.title + ' ' + (item.tags?.join(' ') ?? '')).toLowerCase()
  if (txt.includes('template') || txt.includes('modèle'))                       return 'doc'
  if (txt.includes('ebook') || txt.includes('e-book') || txt.includes('livre')) return 'book'
  if (txt.includes('guide') || txt.includes('manuel'))                          return 'book'
  if (txt.includes('checklist') || txt.includes('liste'))                       return 'check'
  if (txt.includes('top') || /\d+\s+(façons|astuces|conseils|erreurs|étapes)/.test(txt)) return 'list'
  const c = (item.category ?? '').toLowerCase()
  if (c.includes('market'))                          return 'chart'
  if (c.includes('financ') || c.includes('argent'))  return 'credits'
  if (c.includes('business') || c.includes('sales')) return 'target'
  if (c.includes('mind'))                            return 'bulb'
  if (c.includes('content') || c.includes('brand'))  return 'blog'
  return 'doc'
}

export default function ResourcesScreen() {
  const { t } = useLang()
  const [items, setItems] = useState<Resource[]>([])
  const [categories, setCategories] = useState<CategoryMeta[]>([])
  const [types, setTypes] = useState<TypeMeta[]>([])
  const [activeCat, setActiveCat] = useState('all')
  const [activeType, setActiveType] = useState<ResourceKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)

  const load = useCallback(async (p = 1, cat = activeCat, q = query, kind = activeType, append = false) => {
    try {
      const params = new URLSearchParams({ page: String(p), per_page: '40' })
      if (cat !== 'all') params.set('category', cat)
      if (kind !== 'all') params.set('type', kind)
      if (q.trim()) params.set('q', q.trim())
      const res = await api(`/api/resources?${params}`)
      const newItems: Resource[] = (res.items ?? []).map((r: any) => ({
        ...r,
        tags: Array.isArray(r.tags) ? r.tags : [],
      }))
      setItems(prev => append ? [...prev, ...newItems] : newItems)
      setHasMore(p < (res.pages ?? 1))
      if (res.categories?.length > 0) setCategories(res.categories)
      // `types` est compté AVANT le filtre de famille côté serveur : les chips gardent leur
      // compte quand l'un d'eux est actif. Il suit en revanche la catégorie et la recherche.
      if (res.types?.length > 0) setTypes(res.types)
      setError(false)
    } catch {
      if (!append) setError(true)
    }
  }, [activeCat, query, activeType])

  useEffect(() => {
    setLoading(true)
    setPage(1)
    load(1, activeCat, query, activeType, false).finally(() => setLoading(false))
  }, [activeCat, query, activeType])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    await load(1, activeCat, query, activeType, false)
    setRefreshing(false)
  }, [load, activeCat, query, activeType])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const next = page + 1
    setPage(next)
    await load(next, activeCat, query, activeType, true)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, load, activeCat, query, activeType])

  const allCats = useMemo(() => ['all', ...categories.map(c => c.category)], [categories])
  const allTags = useMemo(() => [...new Set(items.flatMap(r => r.tags))].slice(0, 24), [items])
  const filteredItems = useMemo(() =>
    activeTag ? items.filter(r => r.tags.includes(activeTag)) : items,
    [items, activeTag]
  )

  function getDifficulty(item: Resource): { label: string; color: string } | null {
    const txt = [...(item.tags ?? []), item.category ?? ''].join(' ').toLowerCase()
    if (txt.includes('débutant') || txt.includes('beginner') || txt.includes('starter'))
      return { label: t.resDiffBeginner, color: '#4ADE80' }
    if (txt.includes('avancé') || txt.includes('advanced') || txt.includes('expert'))
      return { label: t.resDiffAdvanced, color: colors.error }
    if (txt.includes('intermédiaire') || txt.includes('intermediate'))
      return { label: t.resDiffInter, color: colors.gold2 }
    return null
  }

  const renderItem = ({ item }: { item: Resource }) => {
    // Identité or/noir : on IGNORE thumbnail_color/thumbnail_bg (indigo aléatoire hors-marque).
    const accent = colors.gold2
    const bg = 'rgba(196,150,58,0.08)'
    const difficulty = getDifficulty(item)
    const visibleTags = item.tags.slice(0, 3)
    const fileUrl = resourceFileUrl(item)

    return (
      <TouchableOpacity
        style={s.card}
        onPress={() => {
          Haptics.selectionAsync()
          // Les ressources sont des lignes de la table `courses` (get_resources) → /blog/{slug}
          // faisait GET /api/articles/{slug} (table blog_articles) = 404 « introuvable ».
          // On ouvre le détail cours ; le fichier téléchargeable a son propre bouton ci-dessous.
          router.push({ pathname: '/course/[slug]', params: { slug: item.slug } } as any)
        }}
        activeOpacity={0.85}
      >
        <View style={[s.cardAccent, { backgroundColor: accent }]} />
        <View style={[s.iconBox, { backgroundColor: bg }]}>
          <Icon name={resourceIcon(item)} size={22} />
        </View>
        <View style={s.cardBody}>
          <View style={s.cardTitleRow}>
            <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={2}>{item.title}</Text>
            {difficulty && (
              <View style={[s.diffBadge, { borderColor: difficulty.color + '50', backgroundColor: difficulty.color + '15' }]}>
                <Text style={[s.diffText, { color: difficulty.color }]}>{difficulty.label}</Text>
              </View>
            )}
          </View>
          {item.excerpt ? (
            <Text style={s.cardExcerpt} numberOfLines={2}>{item.excerpt}</Text>
          ) : null}
          <View style={s.tagsRow}>
            {item.category ? (
              <Text style={[s.catText, { color: accent }]}>{item.category.toUpperCase()}</Text>
            ) : null}
            {visibleTags.map(tag => (
              <TouchableOpacity
                key={tag}
                style={[s.tagChip, activeTag === tag && s.tagChipActive]}
                onPress={e => { e.stopPropagation?.(); Haptics.selectionAsync(); setActiveTag(activeTag === tag ? null : tag) }}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Text style={[s.tagChipText, activeTag === tag && s.tagChipTextActive]}>{tag}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {/* Bouton téléchargement — affiché seulement si la ressource a une URL de fichier. */}
          {fileUrl ? (
            <TouchableOpacity
              style={[s.downloadBtn, { borderColor: accent + '55', backgroundColor: accent + '12' }]}
              onPress={e => {
                e.stopPropagation?.()
                Haptics.selectionAsync()
                Linking.openURL(fileUrl).catch(() => {})
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.8}
            >
              <Text style={[s.downloadBtnText, { color: accent }]}>📄  {t.resDownload}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <Text style={s.arrow}>→</Text>
      </TouchableOpacity>
    )
  }

  return (
    <Screen>
      {/* Header */}
      <ScreenHeader
        eyebrow="MARCUS VANCE"
        title={t.navResources}
        subtitle="Listicles · Templates · Guides · Ebooks"
        border={false}
      />

      {/* Barre de recherche */}
      <View style={s.searchWrap}>
        <Text style={s.searchIcon}>🔍</Text>
        <TextInput
          style={s.search}
          placeholder={`${t.search}…`}
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={txt => { setQuery(txt); setPage(1) }}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={s.searchClear}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filtre catégories */}
      {allCats.length > 1 && (
        <View style={s.cats}>
          <FlatList
            horizontal showsHorizontalScrollIndicator={false}
            data={allCats} keyExtractor={c => c}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
            renderItem={({ item: cat }) => {
              const isActive = activeCat === cat
              const cnt = categories.find(c => c.category === cat)?.count
              return (
                <TouchableOpacity
                  style={[s.catBtn, isActive && s.catBtnActive]}
                  onPress={() => { Haptics.selectionAsync(); setActiveCat(cat); setPage(1) }}
                >
                  <Text style={[s.catBtnText, isActive && s.catBtnTextActive]}>
                    {cat === 'all' ? t.filterAll.toUpperCase() : cat.toUpperCase()}
                    {cnt != null ? ` ${cnt}` : ''}
                  </Text>
                </TouchableOpacity>
              )
            }}
          />
        </View>
      )}

      {/* Filtre tags */}
      {allTags.length > 0 && (
        <View style={s.tagFilterRow}>
          <FlatList
            horizontal showsHorizontalScrollIndicator={false}
            data={activeTag ? [activeTag, ...allTags.filter(t => t !== activeTag)] : allTags}
            keyExtractor={t => t}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 6 }}
            renderItem={({ item: tag }) => (
              <TouchableOpacity
                style={[s.tagFilterChip, activeTag === tag && s.tagFilterChipActive]}
                onPress={() => { Haptics.selectionAsync(); setActiveTag(activeTag === tag ? null : tag) }}
              >
                <Text style={[s.tagFilterText, activeTag === tag && s.tagFilterTextActive]}>
                  {activeTag === tag ? '✕ ' : ''}{tag}
                </Text>
              </TouchableOpacity>
            )}
          />
          {activeTag && (
            <Text style={s.filterCount}>
              {t.resResultsCount.replace('{{n}}', String(filteredItems.length))}
            </Text>
          )}
        </View>
      )}

      {/* Liste */}
      {loading ? (
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      ) : error ? (
        <EmptyState
          icon="⚠️"
          title={t.loadErrorTitle}
          subtitle={t.loadErrorSub}
          actionLabel={t.retry}
          onAction={() => { setLoading(true); load(1, activeCat, query, activeType, false).finally(() => setLoading(false)) }}
          variant="empty"
        />
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={r => r.id}
          renderItem={renderItem}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.gold2} style={{ marginVertical: 16 }} /> : null}
          ListEmptyComponent={
            <EmptyState
              icon="📭"
              title={t.resEmpty}
              subtitle={t.resEmptySub}
              variant="empty"
            />
          }
        />
      )}
    </Screen>
  )
}

const s = StyleSheet.create({
  searchWrap: { flexDirection: 'row', alignItems: 'center', marginHorizontal: sp[5], marginBottom: sp[3], paddingHorizontal: sp[3] + 2, height: 42, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, backgroundColor: palette.surface1, gap: sp[2] },
  searchIcon: { fontSize: fontSize.xs, color: palette.dim },
  search: { flex: 1, fontSize: fontSize.sm, color: palette.fg, fontFamily: fontFamily.sans },
  searchClear: { fontSize: fontSize.sm, color: palette.dim, padding: sp[1] },

  cats: { marginBottom: sp[2] },
  catBtn: { paddingHorizontal: sp[3], paddingVertical: sp[1] + 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', borderRadius: radius.full },
  catBtnActive: { borderColor: palette.brand + '80', backgroundColor: palette.brandFaint },
  catBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted },
  catBtnTextActive: { color: palette.brandLight },

  list: { paddingHorizontal: sp[5], paddingBottom: sp[5], gap: sp[2] + 2 },

  tagFilterRow: { marginBottom: sp[1] },
  tagFilterChip: { paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] + 1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, backgroundColor: 'transparent' },
  tagFilterChipActive: { borderColor: palette.brandLight, backgroundColor: palette.brandFaint },
  tagFilterText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.dim },
  tagFilterTextActive: { color: palette.brandLight },
  filterCount: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, paddingHorizontal: sp[5], marginTop: sp[1] },

  card: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3], backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, padding: sp[3] + 2, overflow: 'hidden' },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  iconBox: { width: 44, height: 44, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  iconText: { fontSize: 22 },
  cardBody: { flex: 1, gap: sp[1] + 1 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[1] + 2 },
  cardTitle: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg, lineHeight: 19 },
  cardExcerpt: { fontSize: fontSize.caption, color: palette.muted, lineHeight: 17, fontFamily: fontFamily.sans },
  catRow: { flexDirection: 'row', marginTop: 2 },
  catText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1 },
  arrow: { fontSize: fontSize.sm, color: palette.dim, flexShrink: 0, paddingTop: 2 },
  diffBadge: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: sp[1] + 2, paddingVertical: 2, flexShrink: 0 },
  diffText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[1], marginTop: 2 },
  tagChip: { paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, backgroundColor: 'transparent' },
  tagChipActive: { borderColor: palette.brandLight, backgroundColor: palette.brandFaint },
  tagChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.3, color: palette.dim },
  tagChipTextActive: { color: palette.brandLight },
  downloadBtn: { alignSelf: 'flex-start', marginTop: sp[2], paddingHorizontal: sp[3], paddingVertical: sp[1] + 3, borderWidth: 1, borderRadius: radius.full },
  downloadBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5 },

  empty: { alignItems: 'center', paddingTop: sp[15] ?? 60, gap: sp[3] },
  emptyIcon: { fontSize: 36 },
  emptyText: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },
})
