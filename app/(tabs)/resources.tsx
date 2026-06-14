import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, TextInput,
  StyleSheet, RefreshControl, ActivityIndicator, Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useLang } from '../../lib/LanguageContext'

type Resource = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string | null
  thumbnail_icon: string | null
  thumbnail_color: string | null
  thumbnail_bg: string | null
  thumbnail_url: string | null
  tags: string[]
}

type CategoryMeta = { category: string; count: number }

const TYPE_ICONS: Record<string, string> = {
  listicle:   '📋',
  template:   '📄',
  ebook:      '📘',
  guide:      '📖',
  checklist:  '✅',
  default:    '📄',
}

function guessIcon(item: Resource): string {
  const t = (item.title + (item.tags?.join(' ') ?? '')).toLowerCase()
  if (t.includes('template') || t.includes('modèle')) return TYPE_ICONS.template
  if (t.includes('ebook') || t.includes('e-book') || t.includes('livre')) return TYPE_ICONS.ebook
  if (t.includes('guide') || t.includes('manuel')) return TYPE_ICONS.guide
  if (t.includes('checklist') || t.includes('liste')) return TYPE_ICONS.checklist
  if (t.includes('top') || t.match(/\d+\s+(façons|astuces|conseils|erreurs|étapes)/)) return TYPE_ICONS.listicle
  return item.thumbnail_icon ?? TYPE_ICONS.default
}

export default function ResourcesScreen() {
  const { t } = useLang()
  const [items, setItems] = useState<Resource[]>([])
  const [categories, setCategories] = useState<CategoryMeta[]>([])
  const [activeCat, setActiveCat] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)

  const load = useCallback(async (p = 1, cat = activeCat, q = query, append = false) => {
    try {
      const params = new URLSearchParams({ page: String(p), per_page: '40' })
      if (cat !== 'all') params.set('category', cat)
      if (q.trim()) params.set('q', q.trim())
      const res = await api(`/api/resources?${params}`)
      const newItems: Resource[] = (res.items ?? []).map((r: any) => ({
        ...r,
        tags: Array.isArray(r.tags) ? r.tags : [],
      }))
      setItems(prev => append ? [...prev, ...newItems] : newItems)
      setHasMore(p < (res.pages ?? 1))
      if (res.categories?.length > 0) setCategories(res.categories)
    } catch {}
  }, [activeCat, query])

  useEffect(() => {
    setLoading(true)
    load(1, activeCat, query, false).finally(() => setLoading(false))
  }, [activeCat, query])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setPage(1)
    await load(1, activeCat, query, false)
    setRefreshing(false)
  }, [load, activeCat, query])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const next = page + 1
    setPage(next)
    await load(next, activeCat, query, true)
    setLoadingMore(false)
  }, [loadingMore, hasMore, page, load, activeCat, query])

  const allCats = ['all', ...categories.map(c => c.category)]
  const allTags = [...new Set(items.flatMap(r => r.tags))].slice(0, 24)
  const filteredItems = activeTag ? items.filter(r => r.tags.includes(activeTag)) : items

  function getDifficulty(item: Resource): { label: string; color: string } | null {
    const txt = [...(item.tags ?? []), item.category ?? ''].join(' ').toLowerCase()
    if (txt.includes('débutant') || txt.includes('beginner') || txt.includes('starter'))
      return { label: 'DÉBUTANT', color: '#4ADE80' }
    if (txt.includes('avancé') || txt.includes('advanced') || txt.includes('expert'))
      return { label: 'AVANCÉ', color: colors.error }
    if (txt.includes('intermédiaire') || txt.includes('intermediate'))
      return { label: 'INTER.', color: colors.gold2 }
    return null
  }

  const renderItem = ({ item }: { item: Resource }) => {
    const accent = item.thumbnail_color ?? '#6366F1'
    const bg = item.thumbnail_bg ?? 'rgba(99,102,241,0.08)'
    const icon = guessIcon(item)
    const difficulty = getDifficulty(item)
    const visibleTags = item.tags.slice(0, 3)

    return (
      <TouchableOpacity
        style={s.card}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/blog/[slug]', params: { slug: item.slug } } as any)
        }}
        activeOpacity={0.85}
      >
        <View style={[s.cardAccent, { backgroundColor: accent }]} />
        <View style={[s.iconBox, { backgroundColor: bg }]}>
          <Text style={s.iconText}>{icon}</Text>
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
        </View>
        <Text style={s.arrow}>→</Text>
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <Text style={s.eyebrow}>MARCUS VANCE</Text>
        <Text style={s.title}>Ressources</Text>
        <Text style={s.sub}>Listicles · Templates · Guides · Ebooks</Text>
      </View>

      {/* Barre de recherche */}
      <View style={s.searchWrap}>
        <Text style={s.searchIcon}>🔍</Text>
        <TextInput
          style={s.search}
          placeholder="Rechercher…"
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
                    {cat === 'all' ? 'TOUT' : cat.toUpperCase()}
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
              {filteredItems.length} résultat{filteredItems.length > 1 ? 's' : ''}
            </Text>
          )}
        </View>
      )}

      {/* Liste */}
      {loading ? (
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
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
            <View style={s.empty}>
              <Text style={s.emptyIcon}>📭</Text>
              <Text style={s.emptyText}>Aucune ressource trouvée</Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 4 },
  title: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.6, lineHeight: 30 },
  sub: { fontSize: 12, color: colors.muted, marginTop: 4 },

  searchWrap: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginBottom: 12, paddingHorizontal: 14, height: 42, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.bg1, gap: 8 },
  searchIcon: { fontSize: 13, color: colors.dim },
  search: { flex: 1, fontSize: 14, color: colors.fg },
  searchClear: { fontSize: 12, color: colors.dim, padding: 4 },

  cats: { marginBottom: 8 },
  catBtn: { paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', borderRadius: 100 },
  catBtnActive: { borderColor: 'rgba(99,102,241,0.5)', backgroundColor: 'rgba(99,102,241,0.1)' },
  catBtnText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.muted },
  catBtnTextActive: { color: '#818CF8' },

  list: { paddingHorizontal: 20, paddingBottom: 20, gap: 10 },

  // Tag filter bar
  tagFilterRow: { marginBottom: 4 },
  tagFilterChip: { paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 100, backgroundColor: 'transparent' },
  tagFilterChipActive: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.12)' },
  tagFilterText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 0.5, color: colors.dim },
  tagFilterTextActive: { color: colors.gold2 },
  filterCount: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, paddingHorizontal: 20, marginTop: 4 },

  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, overflow: 'hidden' },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, borderTopLeftRadius: 12, borderBottomLeftRadius: 12 },
  iconBox: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  iconText: { fontSize: 22 },
  cardBody: { flex: 1, gap: 5 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, lineHeight: 19 },
  cardExcerpt: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  catRow: { flexDirection: 'row', marginTop: 2 },
  catText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1 },
  arrow: { fontSize: 14, color: colors.dim, flexShrink: 0, paddingTop: 2 },
  // Difficulty
  diffBadge: { borderWidth: 1, borderRadius: 100, paddingHorizontal: 6, paddingVertical: 2, flexShrink: 0 },
  diffText: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 0.5 },
  // Tags on cards
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  tagChip: { paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderColor: colors.border, borderRadius: 100, backgroundColor: 'transparent' },
  tagChipActive: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.12)' },
  tagChipText: { fontFamily: 'Courier New', fontSize: 7.5, letterSpacing: 0.3, color: colors.dim },
  tagChipTextActive: { color: colors.gold2 },

  empty: { alignItems: 'center', paddingTop: 60, gap: 12 },
  emptyIcon: { fontSize: 36 },
  emptyText: { fontSize: 14, color: colors.muted },
})
