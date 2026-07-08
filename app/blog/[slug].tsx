import { useEffect, useState } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator,
} from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { api } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import type { Lang } from '../../lib/i18n'
import { palette, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Article = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  content: string
  category: string
  category_icon: string
  accent_color: string
  reading_time_min: number
  published_at: string
  author_name: string | null
}

// Identité OR/NOIR : accent doré de marque pour toutes les catégories (fini l'arc-en-ciel).
const CAT_COLORS: Record<string, string> = {
  Marketing: palette.brandLight, Business: palette.brandLight, 'AI & Tech': palette.brandLight,
  Sales: palette.brandLight, Mindset: palette.brandLight, Content: palette.brandLight,
}

function formatDate(iso: string, lang: Lang): string {
  try {
    return new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })
  } catch { return iso }
}

export default function BlogArticleScreen() {
  const { t, lang } = useLang()
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const [article, setArticle] = useState<Article | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!slug) { setLoading(false); setError(true); return }
    api(`/api/articles/${slug}`)
      .then(data => setArticle(data))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [slug])

  if (loading) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.loader}><ActivityIndicator color={colors.gold} size="large" /></View>
    </SafeAreaView>
  )

  if (error || !article) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
        <Text style={s.backText}>← {t.back}</Text>
      </TouchableOpacity>
      <View style={s.loader}>
        <Text style={s.errorText}>{t.blogNotFound}</Text>
      </View>
    </SafeAreaView>
  )

  const accent = CAT_COLORS[article.category] ?? article.accent_color ?? colors.gold2

  // Render content: split on double newlines to form paragraphs
  const paragraphs = (article.content ?? '').split(/\n{2,}/).filter(p => p.trim())

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
          <Text style={s.backText}>← {t.blogBackArticles}</Text>
        </TouchableOpacity>

        {/* Category chip */}
        <View style={s.catRow}>
          <Text style={s.catIcon}>{article.category_icon}</Text>
          <Text style={[s.catLabel, { color: accent }]}>{article.category?.toUpperCase()}</Text>
          <Text style={s.readTime}>{t.blogReadTime.replace('{{n}}', String(article.reading_time_min))}</Text>
        </View>

        {/* Title */}
        <Text style={s.title}>{article.title}</Text>

        {/* Meta */}
        <View style={s.metaRow}>
          <Text style={s.metaDate}>{formatDate(article.published_at, lang)}</Text>
          {article.author_name ? (
            <>
              <Text style={s.metaDot}>·</Text>
              <Text style={s.metaAuthor}>{article.author_name}</Text>
            </>
          ) : null}
        </View>

        {/* Accent divider */}
        <View style={[s.divider, { backgroundColor: accent }]} />

        {/* Excerpt */}
        {article.excerpt ? (
          <Text style={s.excerpt}>{article.excerpt}</Text>
        ) : null}

        {/* Content paragraphs */}
        <View style={s.content}>
          {paragraphs.map((para, i) => {
            const isHeading = para.startsWith('##') || para.startsWith('**') && para.endsWith('**')
            const clean = para.replace(/^#+\s*/, '').replace(/^\*\*(.+)\*\*$/, '$1')
            return (
              <Text
                key={i}
                style={isHeading ? s.paraHeading : s.para}
              >
                {clean}
              </Text>
            )
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scroll: { paddingHorizontal: 24, paddingBottom: 60 },
  backBtn: { paddingVertical: 16 },
  backText: { color: colors.gold2, fontSize: 14, fontWeight: '600' },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  catIcon: { fontSize: 16 },
  catLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, fontWeight: '700' },
  readTime: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5, marginLeft: 8 },
  title: { fontSize: 28, fontWeight: '900', color: colors.fg, letterSpacing: -1, lineHeight: 34, marginBottom: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 20 },
  metaDate: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  metaDot: { color: colors.dim, fontSize: 10 },
  metaAuthor: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 0.5 },
  divider: { height: 2, width: 40, borderRadius: 1, marginBottom: 22 },
  excerpt: { fontSize: 16, color: colors.fg2, fontWeight: '600', lineHeight: 24, marginBottom: 24, fontStyle: 'italic' },
  content: { gap: 16 },
  para: { fontSize: 15, color: colors.fg2, lineHeight: 24 },
  paraHeading: { fontSize: 18, fontWeight: '800', color: colors.fg, letterSpacing: -0.3, marginTop: 8 },
  errorText: { color: colors.muted, fontSize: 16 },
})
