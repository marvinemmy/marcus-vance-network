import { useState, useCallback, useEffect } from 'react'
import {
  View, Text, TextInput, FlatList, TouchableOpacity,
  StyleSheet, ActivityIndicator, ScrollView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { api } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { useDebounce } from '../../lib/useDebounce'
import EmptyState from '../../components/EmptyState'
import { useLang } from '../../lib/LanguageContext'

type CourseResult = { type: 'course'; id: string; slug: string; title: string; category: string }
type PodcastResult = { type: 'podcast'; id: string; episode_title: string; series_title: string; episode_number: number }
type Result = CourseResult | PodcastResult

const SUGGESTIONS = ['Marketing', 'Mindset', 'Funnels', 'Content', 'Business', 'Sales']
const RECENT_KEY = 'mv_recent_searches'
const MAX_RECENT = 5

async function loadRecent(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(RECENT_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

async function saveRecent(term: string, current: string[]): Promise<string[]> {
  try {
    const filtered = current.filter(t => t.toLowerCase() !== term.toLowerCase())
    const updated = [term, ...filtered].slice(0, MAX_RECENT)
    await SecureStore.setItemAsync(RECENT_KEY, JSON.stringify(updated))
    return updated
  } catch { return current }
}

async function clearAllRecent(): Promise<void> {
  try { await SecureStore.deleteItemAsync(RECENT_KEY) } catch {}
}

export default function SearchScreen() {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const debouncedQ = useDebounce(query, 350)

  useEffect(() => { loadRecent().then(setRecentSearches) }, [])

  const search = useCallback(async (q: string) => {
    if (!q.trim() || q.trim().length < 2) {
      setResults([])
      setSearched(false)
      return
    }
    setLoading(true)
    setSearched(true)
    setError(false)
    try {
      const res = await api(`/api/search?q=${encodeURIComponent(q.trim())}`)
      setResults([
        ...(res.courses ?? []).map((c: any) => ({ type: 'course' as const, ...c })),
        ...(res.podcasts ?? []).map((p: any) => ({ type: 'podcast' as const, ...p })),
      ])
    } catch {
      // Distinguer PANNE de « aucun résultat » : sinon une erreur réseau
      // affichait l'empty state « aucun résultat pour … » (app qui semble vide).
      setResults([])
      setError(true)
    }
    setLoading(false)
  }, [])

  useEffect(() => { search(debouncedQ) }, [debouncedQ, search])

  const navigate = useCallback(async (item: Result) => {
    Haptics.selectionAsync()
    const term = query.trim()
    if (term.length >= 2) {
      const updated = await saveRecent(term, recentSearches)
      setRecentSearches(updated)
    }
    if (item.type === 'course') {
      router.push({ pathname: '/course/[slug]', params: { slug: item.slug } })
    } else {
      router.push({ pathname: '/podcast/[id]', params: { id: item.id } })
    }
  }, [query, recentSearches])

  const renderResult = useCallback(({ item }: { item: Result }) => (
    <TouchableOpacity style={s.item} onPress={() => navigate(item)} activeOpacity={0.7}>
      <View style={[s.badge, item.type === 'course' ? s.courseBadge : s.podBadge]}>
        <Text style={[s.badgeIcon, item.type === 'course' ? s.courseIcon : s.podIcon]}>
          {item.type === 'course' ? '▶' : '◉'}
        </Text>
      </View>
      <View style={s.itemBody}>
        {item.type === 'course' ? (
          <>
            <Text style={s.itemSub}>{item.category?.toUpperCase()}</Text>
            <Text style={s.itemTitle}>{item.title}</Text>
          </>
        ) : (
          <>
            <Text style={s.itemSub}>{item.series_title?.toUpperCase()} · Ép. {item.episode_number}</Text>
            <Text style={s.itemTitle}>{item.episode_title}</Text>
          </>
        )}
      </View>
      <Icon name="next" size={14} color={colors.dim} />
    </TouchableOpacity>
  ), [navigate])

  function useRecent(term: string) {
    Haptics.selectionAsync()
    setQuery(term)
  }

  async function clearRecent() {
    Haptics.selectionAsync()
    await clearAllRecent()
    setRecentSearches([])
  }

  const showHints = !loading && !searched

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        <Text style={s.eyebrow}>{t.searchGlobal}</Text>
        <TextInput
          style={s.input}
          placeholder={t.searchPlaceholder}
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={setQuery}
          autoFocus
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>

      {loading && <ActivityIndicator color={colors.gold2} style={{ marginTop: 40 }} />}

      {!loading && searched && (
        <FlatList
          data={results}
          keyExtractor={item => item.type + item.id}
          contentContainerStyle={results.length === 0 ? s.emptyWrap : s.list}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          renderItem={renderResult}
          ListEmptyComponent={
            error ? (
              <EmptyState
                icon="⚠️"
                title={t.error}
                subtitle={t.errUnknown}
                variant="search"
                actionLabel={t.retry}
                onAction={() => search(query)}
              />
            ) : (
              <EmptyState
                icon="🔍"
                title={t.searchNoResults}
                subtitle={t.searchNoResultsSub.replace('{{q}}', query)}
                variant="search"
                actionLabel={t.searchClearBtn}
                onAction={() => setQuery('')}
              />
            )
          }
        />
      )}

      {showHints && (
        <ScrollView style={s.hintsScroll} showsVerticalScrollIndicator={false}>
          {/* Invite initiale (aucune recherche récente) */}
          {recentSearches.length === 0 && (
            <EmptyState
              icon="🔎"
              title={t.searchStart}
              subtitle={t.searchStartSub}
              variant="empty"
            />
          )}

          {/* Recent searches */}
          {recentSearches.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionLabel}>{t.searchRecent}</Text>
                <TouchableOpacity onPress={clearRecent} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={s.clearText}>{t.searchClearBtn}</Text>
                </TouchableOpacity>
              </View>
              <View style={s.recentList}>
                {recentSearches.map((term, idx) => (
                  <TouchableOpacity
                    key={term}
                    style={[s.recentItem, idx === recentSearches.length - 1 && s.recentItemLast]}
                    onPress={() => useRecent(term)}
                    activeOpacity={0.7}
                  >
                    <Text style={s.recentIcon}>↩</Text>
                    <Text style={s.recentText}>{term}</Text>
                    <Icon name="next" size={14} color={colors.dim} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Suggestions */}
          <View style={s.section}>
            <Text style={s.sectionLabel}>{t.searchSuggestions}</Text>
            <View style={s.tagsWrap}>
              {SUGGESTIONS.map(tag => (
                <TouchableOpacity key={tag} style={s.tag} onPress={() => { Haptics.selectionAsync(); setQuery(tag) }}>
                  <Text style={s.tagText}>{tag}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {recentSearches.length > 0 && (
            <View style={s.tipCard}>
              <Text style={s.tipText}>{t.searchTip}</Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 12 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },
  input: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 13, color: colors.fg, fontSize: 16 },
  list: { paddingHorizontal: 24, paddingTop: 8 },
  emptyWrap: { flex: 1 },
  sep: { height: 1, backgroundColor: colors.border },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 },
  badge: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 1 },
  courseBadge: { backgroundColor: 'rgba(59,130,246,0.1)', borderColor: 'rgba(59,130,246,0.25)' },
  podBadge: { backgroundColor: 'rgba(139,92,246,0.1)', borderColor: 'rgba(139,92,246,0.25)' },
  badgeIcon: { fontSize: 13 },
  courseIcon: { color: '#60A5FA' },
  podIcon: { color: '#A78BFA' },
  itemBody: { flex: 1, gap: 3 },
  itemSub: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  itemTitle: { fontSize: 15, fontWeight: '700', color: colors.fg, letterSpacing: -0.2 },
  arrow: { color: colors.dim, fontSize: 14 },
  hintsScroll: { flex: 1 },
  section: { paddingHorizontal: 24, paddingTop: 20, gap: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },
  clearText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.error },
  recentList: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, overflow: 'hidden' },
  recentItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.border },
  recentItemLast: { borderBottomWidth: 0 },
  recentIcon: { fontSize: 12, color: colors.muted, width: 16, textAlign: 'center' },
  recentText: { flex: 1, fontSize: 14, color: colors.fg },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tag: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 16, paddingVertical: 9 },
  tagText: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 1.5, color: colors.gold2 },
  tipCard: { marginHorizontal: 24, marginTop: 16, marginBottom: 24, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 16 },
  tipText: { fontSize: 13, color: colors.dim, lineHeight: 19 },
})
