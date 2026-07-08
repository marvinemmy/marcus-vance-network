import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  RefreshControl, ActivityIndicator,
} from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import { palette, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { useLang } from '../../lib/LanguageContext'

type Article = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string
  category_icon: string
  accent_color: string
  reading_time_min: number
  published_at: string
  author_name: string | null
}

const CAT_COLORS: Record<string, string> = {
  Marketing: '#EF4444',
  Business: '#F59E0B',
  'AI & Tech': '#6366F1',
  Sales: '#10B981',
  Mindset: '#8B5CF6',
  Content: '#EC4899',
}

// Repli stable (cohérent podcasts.tsx) : couleur dérivée du titre + initiales,
// quand ni icône de catégorie ni accent connu ne sont disponibles.
const FALLBACK_ACCENTS = ['#60A5FA', '#A78BFA', '#34D399', '#FCD34D', '#F472B6', '#86EFAC']
function stableAccent(key: string): string {
  let h = 0
  for (let i = 0; i < (key?.length ?? 0); i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return FALLBACK_ACCENTS[Math.abs(h) % FALLBACK_ACCENTS.length]
}
function initials(title: string): string {
  if (!title) return 'MV'
  return title.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'MV'
}

export default function BlogTabScreen() {
  const { t } = useLang()
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadArticles = useCallback(async () => {
    try {
      const data = await api('/api/articles?per_page=20')
      setArticles(data?.articles ?? [])
      setError(null)
    } catch {
      setError(t.errUnknown)
    }
  }, [t])

  useEffect(() => {
    loadArticles().finally(() => setLoading(false))
  }, [loadArticles])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadArticles()
    setRefreshing(false)
  }, [loadArticles])

  function timeAgo(iso: string): string {
    const ts = iso ? new Date(iso).getTime() : NaN
    if (!Number.isFinite(ts)) return ''
    const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000))
    if (days === 0) return t.homeJustNow
    if (days === 1) return t.homeTimeYesterday
    let n: number
    if (days < 7) n = days
    else if (days < 30) n = Math.max(7, Math.floor(days / 7) * 7)   // semaines, jamais 0
    else n = Math.max(30, Math.floor(days / 30) * 30)               // mois, jamais 0
    return t.homeTimeDaysAgo.replace('{{n}}', String(n))
  }

  function renderItem({ item, index }: { item: Article; index: number }) {
    const accent = CAT_COLORS[item.category] ?? item.accent_color ?? stableAccent(item.title)
    const isFeatured = index === 0

    if (isFeatured) {
      return (
        <TouchableOpacity
          style={[s.featuredCard, { borderColor: accent + '40' }]}
          accessibilityRole="button"
          accessibilityLabel={`${item.category} — ${item.title}`}
          onPress={() => {
            Haptics.selectionAsync()
            router.push({ pathname: '/blog/[slug]', params: { slug: item.slug } } as any)
          }}
          activeOpacity={0.8}
        >
          <View style={[s.featuredAccentStrip, { backgroundColor: accent }]} />
          <View style={s.featuredInner}>
            <View style={s.catRow}>
              {!!item.category_icon && <Text style={s.catIcon}>{item.category_icon}</Text>}
              {!!item.category && <Text style={[s.catLabel, { color: accent }]}>{item.category.toUpperCase()}</Text>}
              {(item.reading_time_min ?? 0) > 0 && (
                <>
                  <Text style={s.dot}>·</Text>
                  <Text style={s.time}>{item.reading_time_min} min</Text>
                </>
              )}
            </View>
            <Text style={s.featuredTitle}>{item.title}</Text>
            {item.excerpt ? <Text style={s.featuredExcerpt} numberOfLines={2}>{item.excerpt}</Text> : null}
            {(() => {
              const dateStr = timeAgo(item.published_at)
              const author = item.author_name?.trim() || ''
              if (!dateStr && !author) return null
              return (
                <View style={s.metaRow}>
                  {!!dateStr && <Text style={s.metaDate}>{dateStr}</Text>}
                  {!!author && <Text style={s.metaAuthor}>{author}</Text>}
                </View>
              )
            })()}
          </View>
        </TouchableOpacity>
      )
    }

    return (
      <TouchableOpacity
        style={s.articleCard}
        accessibilityRole="button"
        accessibilityLabel={`${item.category} — ${item.title}`}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/blog/[slug]', params: { slug: item.slug } } as any)
        }}
        activeOpacity={0.8}
      >
        <View style={[s.articleIcon, { backgroundColor: accent + '26', borderColor: accent + '55' }]}>
          {item.category_icon
            ? <Text style={s.articleIconText}>{item.category_icon}</Text>
            : <Text style={[s.articleIconInitials, { color: accent }]}>{initials(item.title)}</Text>}
        </View>
        <View style={s.articleBody}>
          {!!item.category && <Text style={[s.articleCat, { color: accent }]}>{item.category.toUpperCase()}</Text>}
          <Text style={s.articleTitle} numberOfLines={2}>{item.title}</Text>
          {(() => {
            const dateStr = timeAgo(item.published_at)
            const readStr = (item.reading_time_min ?? 0) > 0 ? `${item.reading_time_min} min` : ''
            const meta = [dateStr, readStr].filter(Boolean).join(' · ')
            return meta ? <Text style={s.articleMeta}>{meta}</Text> : null
          })()}
        </View>
        <Icon name="next" size={16} style={s.articleArrow} />
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        <Text style={s.headerTitle}>Blog</Text>
        <Text style={s.headerSub}>{t.blogSubtitle}</Text>
      </View>

      {loading ? (
        <View style={s.loader}>
          <ActivityIndicator color={colors.gold} size="large" />
        </View>
      ) : error ? (
        <View style={s.errorWrap}>
          <Text style={s.errorText}>{error}</Text>
          <TouchableOpacity style={s.retryBtn} onPress={() => { setLoading(true); loadArticles().finally(() => setLoading(false)) }}>
            <Text style={s.retryText}>{t.retry}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={articles}
          keyExtractor={a => a.id}
          renderItem={renderItem}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          ListEmptyComponent={
            <View style={s.emptyWrap}>
              <Text style={s.emptyIcon}>📝</Text>
              <Text style={s.emptyText}>{t.blogEmpty}</Text>
              <TouchableOpacity onPress={onRefresh} style={s.emptyRetryBtn} activeOpacity={0.75}>
                <Text style={s.emptyRetryText}>{t.retry}</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTitle: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  headerSub: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted, marginTop: 3 },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 100, gap: 12 },

  featuredCard: {
    backgroundColor: colors.bg1, borderWidth: 1, borderRadius: 18,
    overflow: 'hidden', flexDirection: 'row',
  },
  featuredAccentStrip: { width: 4 },
  featuredInner: { flex: 1, padding: 18, gap: 10 },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  catIcon: { fontSize: 14 },
  catLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, fontWeight: '700' },
  dot: { color: colors.dim, fontSize: 10 },
  time: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  featuredTitle: { fontSize: 20, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, lineHeight: 26 },
  featuredExcerpt: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  metaRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  metaDate: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  metaAuthor: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 0.5 },

  articleCard: {
    backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 14, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  articleIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 1 },
  articleIconText: { fontSize: 22 },
  articleIconInitials: { fontSize: 16, fontWeight: '900', letterSpacing: 0.5 },
  articleBody: { flex: 1, gap: 3 },
  articleCat: { fontFamily: 'Courier New', fontSize: fontSize.micro, letterSpacing: 1.5 },
  articleTitle: { fontSize: 14, fontWeight: '800', color: colors.fg, letterSpacing: -0.2, lineHeight: 19 },
  articleMeta: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.3, marginTop: 2 },
  articleArrow: { fontSize: 16, color: colors.gold2 },

  errorWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 40 },
  errorText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  retryBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingVertical: 10, paddingHorizontal: 24 },
  retryText: { color: colors.fg, fontSize: 14, fontWeight: '700' },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyIcon: { fontSize: 40 },
  emptyText: { fontSize: 16, fontWeight: '700', color: colors.fg },
  emptyRetryBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingVertical: 10, paddingHorizontal: 24, marginTop: 8 },
  emptyRetryText: { color: colors.fg, fontSize: 14, fontWeight: '700' },
})
