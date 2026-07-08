import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  RefreshControl, ActivityIndicator,
} from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../lib/api-client'
import { colors, palette } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'
import type { T } from '../lib/i18n'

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

// Identité OR/NOIR : accent doré de marque pour toutes les catégories (fini l'arc-en-ciel).
const CAT_COLORS: Record<string, string> = {
  Marketing: palette.brandLight,
  Business: palette.brandLight,
  'AI & Tech': palette.brandLight,
  Sales: palette.brandLight,
  Mindset: palette.brandLight,
  Content: palette.brandLight,
}

function timeAgo(iso: string, t: T): string {
  const ts = iso ? new Date(iso).getTime() : NaN
  if (!Number.isFinite(ts)) return ''
  const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000))
  if (days === 0) return t.blogToday
  if (days === 1) return t.homeTimeYesterday
  if (days < 7) return t.homeTimeDaysAgo.replace('{{n}}', String(days))
  const weeks = Math.floor(days / 7)
  if (weeks < 4) return t.blogWeeksAgo.replace('{{n}}', String(weeks))
  const months = Math.floor(days / 30)
  return t.blogMonthsAgo.replace('{{n}}', String(months))
}

export default function BlogScreen() {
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
    } catch (e: any) {
      setError('load')
    }
  }, [])

  useEffect(() => {
    loadArticles().finally(() => setLoading(false))
  }, [loadArticles])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadArticles()
    setRefreshing(false)
  }, [loadArticles])

  function renderItem({ item, index }: { item: Article; index: number }) {
    const accent = CAT_COLORS[item.category] ?? item.accent_color ?? colors.gold2
    const isFeatured = index === 0

    if (isFeatured) {
      return (
        <TouchableOpacity
          style={[s.featuredCard, { borderColor: accent + '40' }]}
          onPress={() => {
            Haptics.selectionAsync()
            router.push({ pathname: '/blog/[slug]', params: { slug: item.slug } } as any)
          }}
          activeOpacity={0.8}
        >
          <View style={[s.featuredAccentStrip, { backgroundColor: accent }]} />
          <View style={s.featuredInner}>
            <View style={s.catRow}>
              <Text style={s.catIcon}>{item.category_icon}</Text>
              <Text style={[s.catLabel, { color: accent }]}>{item.category?.toUpperCase()}</Text>
              <Text style={s.dot}>·</Text>
              <Text style={s.time}>{item.reading_time_min} min</Text>
            </View>
            <Text style={s.featuredTitle}>{item.title}</Text>
            {item.excerpt ? <Text style={s.featuredExcerpt} numberOfLines={2}>{item.excerpt}</Text> : null}
            <View style={s.metaRow}>
              <Text style={s.metaDate}>{timeAgo(item.published_at, t)}</Text>
              {item.author_name ? <Text style={s.metaAuthor}>{item.author_name}</Text> : null}
            </View>
          </View>
        </TouchableOpacity>
      )
    }

    return (
      <TouchableOpacity
        style={s.articleCard}
        onPress={() => {
          Haptics.selectionAsync()
          router.push({ pathname: '/blog/[slug]', params: { slug: item.slug } } as any)
        }}
        activeOpacity={0.8}
      >
        <View style={[s.articleIcon, { backgroundColor: accent + '18' }]}>
          <Text style={s.articleIconText}>{item.category_icon}</Text>
        </View>
        <View style={s.articleBody}>
          <Text style={[s.articleCat, { color: accent }]}>{item.category?.toUpperCase()}</Text>
          <Text style={s.articleTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={s.articleMeta}>{timeAgo(item.published_at, t)} · {item.reading_time_min} min</Text>
        </View>
        <Text style={s.articleArrow}>→</Text>
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <View>
          <Text style={s.headerTitle}>{t.navBlog}</Text>
          <Text style={s.headerSub}>{t.blogSubtitle}</Text>
        </View>
      </View>

      {loading ? (
        <View style={s.loader}>
          <ActivityIndicator color={colors.gold} size="large" />
        </View>
      ) : error ? (
        <View style={s.errorWrap}>
          <Text style={s.errorText}>{t.blogLoadError}</Text>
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
              <Text style={s.emptySub}>{t.blogEmptySub}</Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { color: colors.gold2, fontSize: 14, fontWeight: '600' },
  headerTitle: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  headerSub: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted, marginTop: 2 },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40, gap: 12 },

  // Featured article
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

  // Regular article card
  articleCard: {
    backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 14, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  articleIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  articleIconText: { fontSize: 20 },
  articleBody: { flex: 1, gap: 3 },
  articleCat: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 2 },
  articleTitle: { fontSize: 14, fontWeight: '800', color: colors.fg, letterSpacing: -0.2, lineHeight: 19 },
  articleMeta: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.3, marginTop: 2 },
  articleArrow: { fontSize: 16, color: colors.gold2 },

  // States
  errorWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 40 },
  errorText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  retryBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingVertical: 10, paddingHorizontal: 24 },
  retryText: { color: colors.fg, fontSize: 14, fontWeight: '700' },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyIcon: { fontSize: 40 },
  emptyText: { fontSize: 16, fontWeight: '700', color: colors.fg },
  emptySub: { fontSize: 13, color: colors.muted, textAlign: 'center' },
})
