import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, FlatList } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useContribution } from '../../lib/useContribution'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'
import Skeleton from '../../components/SkeletonLoader'
import { getCached } from '../../lib/cache'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'

type Stats = {
  coursesStarted: number
  lessonsCompleted: number
  episodesDownloaded: number
  totalCourses: number
  totalPodcasts: number
}

type LastLesson = {
  lessonId: string
  lessonTitle: string
  courseSlug: string
  courseTitle: string
  courseCategory: string
  completedAt: string
}

type FeaturedCourse = {
  id: string
  slug: string
  title: string
  category: string
  excerpt: string | null
}

type RecentPodcast = {
  id: string
  episode_title: string
  series_title: string
  episode_number: number
  duration_sec: number | null
  category: string
  min_contribution?: number | null
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 2) return 'à l\'instant'
  if (mins < 60) return `il y a ${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `il y a ${hours}h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'hier'
  return `il y a ${days} jours`
}

const QUICK_LINKS = [
  { label: 'Cours', sub: '1000+ leçons', icon: '▶', route: '/(tabs)/courses', color: '#3B82F6' },
  { label: 'Podcasts', sub: 'Bibliothèque complète', icon: '◉', route: '/(tabs)/podcasts', color: '#8B5CF6' },
  { label: 'Marcus AI', sub: 'Assistant personnel', icon: '◈', route: '/(tabs)/ai', color: '#A78BFA' },
]

const CAT_COLORS_HOME: Record<string, string> = {
  marketing: '#3B82F6', funnels: '#8B5CF6', business: '#10B981',
  content: '#F59E0B', mindset: '#EC4899',
}

export default function HomeScreen() {
  const [firstName, setFirstName] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [lastLesson, setLastLesson] = useState<LastLesson | null>(null)
  const [featuredCourses, setFeaturedCourses] = useState<FeaturedCourse[]>([])
  const [recentPodcasts, setRecentPodcasts] = useState<RecentPodcast[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [streak, setStreak] = useState(0)
  const contrib = useContribution()

  const { refresh: refreshContrib } = contrib

  const loadData = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const [profileRes, progressRes, lastProgressRes] = await Promise.all([
      supabase.from('profiles').select('first_name').eq('id', user.id).single(),
      supabase.from('lesson_progress').select('lesson_id').eq('user_id', user.id),
      supabase.from('lesson_progress')
        .select('lesson_id, completed_at')
        .eq('user_id', user.id)
        .order('completed_at', { ascending: false })
        .limit(1)
        .single(),
    ])

    if (profileRes.data?.first_name) setFirstName(profileRes.data.first_name)
    else if (user.email) setFirstName(user.email.split('@')[0])

    let totalCourses = 0
    try {
      const statsRes = await fetch(`${process.env.EXPO_PUBLIC_API_URL ?? 'http://34.9.153.144'}/api/stats`)
      if (statsRes.ok) {
        const stats = await statsRes.json()
        totalCourses = stats.courses ?? 0
      }
    } catch {}

    setStats({
      coursesStarted: 0,
      lessonsCompleted: Array.isArray(progressRes.data) ? progressRes.data.length : 0,
      episodesDownloaded: 0,
      totalCourses,
      totalPodcasts: 0,
    })
    refreshContrib()

    // Featured courses from cache or Supabase
    try {
      const cached = await getCached<FeaturedCourse[]>('courses_list')
      if (cached && cached.length > 0) {
        setFeaturedCourses(cached.slice(0, 2))
      } else {
        const { data } = await supabase.from('courses').select('id, slug, title, category, excerpt').limit(2)
        setFeaturedCourses((data ?? []) as FeaturedCourse[])
      }
    } catch {}

    // Recent podcasts from CDN
    fetchPodcastCatalog().then(eps => {
      setRecentPodcasts((eps as RecentPodcast[]).slice(0, 5))
      setStats(prev => prev ? { ...prev, totalPodcasts: eps.length } : prev)
    }).catch(() => {})

    if (lastProgressRes.data?.lesson_id) {
      try {
        const lessonId = lastProgressRes.data.lesson_id
        const API = (process.env.EXPO_PUBLIC_API_URL ?? 'http://34.9.153.144').trim()
        const token = await (await import('expo-secure-store')).getItemAsync('elise_access_token')
        const lessonRes = await fetch(`${API}/api/lessons/${lessonId}/course`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        const lessonData = lessonRes.ok ? await lessonRes.json() : null

        if (lessonData) {
          const section = (lessonData as any).course_sections
          const course = section?.courses
          if (course?.slug && course?.title) {
            setLastLesson({
              lessonId,
              lessonTitle: lessonData.title,
              courseSlug: course.slug,
              courseTitle: course.title,
              courseCategory: course.category ?? '',
              completedAt: lastProgressRes.data.completed_at,
            })
          }
        }
      } catch {
        // lastLesson is optional — fail silently
      }
    }
  }, [refreshContrib])

  useEffect(() => {
    loadData().finally(() => setLoading(false))
    getStreak().then(setStreak)
  }, [loadData])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadData()
    setRefreshing(false)
  }, [loadData])

  const score = contrib.score
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir'

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <OfflineBanner />
        <View style={s.skeletonWrap}>
          <Skeleton width={80} height={9} borderRadius={4} />
          <Skeleton width={200} height={36} borderRadius={8} />
          <Skeleton width={140} height={10} borderRadius={4} />
          <View style={{ height: 24 }} />
          <Skeleton width="100%" height={90} borderRadius={12} />
          <View style={{ height: 12 }} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Skeleton width="48%" height={80} borderRadius={12} />
            <Skeleton width="48%" height={80} borderRadius={12} />
          </View>
          <View style={{ height: 12 }} />
          <Skeleton width="100%" height={120} borderRadius={12} />
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Header */}
        <View style={s.header}>
          <Text style={s.eyebrow}>MARCUS VANCE</Text>
          <Text style={s.title}>
            {firstName ? `${greeting},\n${firstName}.` : `${greeting}.`}
          </Text>
          {contrib.nodeId ? (
            <View style={s.nodeRow}>
              <View style={s.nodeDot} />
              <Text style={s.nodeId}>{contrib.nodeId} — {contrib.tierLabel}</Text>
            </View>
          ) : null}
        </View>

        {/* Continue Learning */}
        {lastLesson && (
          <View style={s.section}>
            <Text style={s.sectionLabel}>CONTINUER L'APPRENTISSAGE</Text>
            <TouchableOpacity
              style={s.continueCard}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                router.push({ pathname: '/course/[slug]', params: { slug: lastLesson.courseSlug } })
              }}
              activeOpacity={0.8}
            >
              <View style={s.continueDot} />
              <View style={s.continueBody}>
                <Text style={s.continueCategory}>{lastLesson.courseCategory?.toUpperCase()}</Text>
                <Text style={s.continueTitle} numberOfLines={1}>{lastLesson.courseTitle}</Text>
                <Text style={s.continueLesson} numberOfLines={1}>
                {lastLesson.lessonTitle} · {relativeTime(lastLesson.completedAt)}
              </Text>
              </View>
              <Text style={s.continueArrow}>→</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Contribution P2P */}
        {contrib.licenseKey !== null && (
          <View style={s.contribCard}>
            <View style={s.contribHeader}>
              <Text style={s.contribLabel}>RÉSEAU P2P</Text>
              <Text style={s.contribPct}>{score}%</Text>
            </View>
            <View style={s.contribTrack}>
              <View style={[s.contribFill, { width: `${score}%` as any }]} />
            </View>
            <View style={s.contribTierRow}>
              <Text style={s.contribTier}>{contrib.tierLabel.toUpperCase()}</Text>
              {score < 100 && <Text style={s.contribNext}>→ {contrib.nextTierAt}%</Text>}
            </View>
            <Text style={s.contribHint}>{contrib.unlockHint}</Text>
          </View>
        )}

        {/* Stats */}
        {stats && (
          <View style={s.statsRow}>
            <StatCard
              value={stats.lessonsCompleted > 0 ? stats.lessonsCompleted.toString() : '—'}
              label="Leçons\nterminées"
              icon="✓"
            />
            <StatCard
              value={streak > 0 ? `${streak}j` : '—'}
              label="Jours\nconsécutifs"
              icon="◈"
              accent={streak >= 7 ? colors.gold2 : undefined}
            />
            <StatCard
              value={stats.totalCourses > 0 ? `${stats.totalCourses}` : '—'}
              label="Cours\ndisponibles"
              icon="▶"
            />
          </View>
        )}

        {/* Featured courses */}
        {featuredCourses.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionLabel}>DÉCOUVRIR</Text>
            {featuredCourses.map(course => {
              const accent = CAT_COLORS_HOME[course.category?.toLowerCase()] ?? colors.gold2
              return (
                <TouchableOpacity
                  key={course.id}
                  style={s.featuredCard}
                  onPress={() => {
                    Haptics.selectionAsync()
                    router.push({ pathname: '/course/[slug]', params: { slug: course.slug } })
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[s.featuredAccent, { backgroundColor: accent + '25', borderColor: accent + '40' }]}>
                    <Text style={[s.featuredAccentIcon, { color: accent }]}>▶</Text>
                  </View>
                  <View style={s.featuredBody}>
                    <Text style={[s.featuredCat, { color: accent }]}>{course.category?.toUpperCase()}</Text>
                    <Text style={s.featuredTitle} numberOfLines={1}>{course.title}</Text>
                    {course.excerpt ? <Text style={s.featuredExcerpt} numberOfLines={1}>{course.excerpt}</Text> : null}
                  </View>
                  <Text style={s.cardArrow}>→</Text>
                </TouchableOpacity>
              )
            })}
          </View>
        )}

        {/* Recent podcasts */}
        {recentPodcasts.length > 0 && (
          <View style={s.section}>
            <View style={s.sectionRow}>
              <Text style={s.sectionLabel}>DERNIERS ÉPISODES</Text>
              <TouchableOpacity onPress={() => router.push('/(tabs)/podcasts' as any)}>
                <Text style={s.sectionMore}>Tout voir →</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={recentPodcasts}
              keyExtractor={ep => ep.id}
              contentContainerStyle={{ gap: 10 }}
              renderItem={({ item }) => {
                const locked = (item.min_contribution ?? 0) > score
                const catKey = item.category?.toLowerCase() ?? ''
                const accent = CAT_COLORS_HOME[catKey] ?? colors.gold2
                const initials = (item.series_title ?? 'MV').split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase()
                const mins = item.duration_sec ? Math.floor(item.duration_sec / 60) : null
                return (
                  <TouchableOpacity
                    style={[ph.card, { borderColor: locked ? colors.border : accent + '35' }]}
                    onPress={() => {
                      Haptics.selectionAsync()
                      router.push({ pathname: '/podcast/[id]', params: { id: item.id, preview: locked ? '1' : '0', minContrib: (item.min_contribution ?? 0).toString() } } as any)
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={[ph.artwork, { backgroundColor: locked ? colors.bg2 : accent + '18' }]}>
                      <Text style={[ph.artworkText, { color: locked ? colors.dim : accent }]}>{initials}</Text>
                      {locked && <Text style={ph.lockBadge}>🔒</Text>}
                    </View>
                    <Text style={ph.series} numberOfLines={1}>{item.series_title}</Text>
                    <Text style={ph.title} numberOfLines={2}>{item.episode_title}</Text>
                    <Text style={ph.meta}>Ép. {item.episode_number}{mins ? ` · ${mins} min` : ''}</Text>
                    {locked && <Text style={ph.previewLabel}>▶ 2 min</Text>}
                  </TouchableOpacity>
                )
              }}
            />
          </View>
        )}

        {/* Quick links */}
        <View style={s.section}>
          <Text style={s.sectionLabel}>ACCÈS RAPIDE</Text>
          {QUICK_LINKS.map(item => (
            <TouchableOpacity
              key={item.label}
              style={s.card}
              onPress={() => {
                Haptics.selectionAsync()
                router.push(item.route as any)
              }}
              activeOpacity={0.8}
            >
              <View style={[s.cardIconWrap, { backgroundColor: item.color + '20', borderColor: item.color + '40' }]}>
                <Text style={[s.cardIcon, { color: item.color }]}>{item.icon}</Text>
              </View>
              <View style={s.cardBody}>
                <Text style={s.cardTitle}>{item.label}</Text>
                <Text style={s.cardSub}>{item.sub}</Text>
              </View>
              <Text style={s.cardArrow}>→</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Features */}
        <View style={s.section}>
          <Text style={s.sectionLabel}>LA PLATEFORME</Text>
          <View style={s.featuresCard}>
            {[
              { icon: '▶', text: stats && stats.totalCourses > 0 ? `${stats.totalCourses} cours dans toutes les disciplines` : 'Cours dans toutes les disciplines' },
              { icon: '◉', text: stats && stats.totalPodcasts > 0 ? `${stats.totalPodcasts} épisodes — stream ou offline` : 'Podcasts — stream ou écoute offline' },
              { icon: '↓', text: 'Téléchargement pour écouter sans connexion' },
              { icon: '⬡', text: 'Contenu débloqué selon contribution P2P' },
              { icon: '↻', text: 'Mises à jour automatiques' },
            ].map((f, i, arr) => (
              <View key={f.icon} style={[s.featureRow, i < arr.length - 1 && s.featureRowBorder]}>
                <Text style={s.featureIcon}>{f.icon}</Text>
                <Text style={s.featureText}>{f.text}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

function StatCard({ value, label, icon, accent }: { value: string; label: string; icon: string; accent?: string }) {
  return (
    <View style={ss.card}>
      <Text style={[ss.icon, accent ? { color: accent } : null]}>{icon}</Text>
      <Text style={[ss.value, accent ? { color: accent } : null]}>{value}</Text>
      <Text style={ss.label}>{label}</Text>
    </View>
  )
}

const ss = StyleSheet.create({
  card: { flex: 1, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 16, alignItems: 'center', gap: 6 },
  icon: { fontSize: 18, color: colors.gold2 },
  value: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  label: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1.5, color: colors.muted, textAlign: 'center', lineHeight: 14 },
})

const ph = StyleSheet.create({
  card: { width: 148, backgroundColor: colors.bg1, borderWidth: 1, borderRadius: 14, padding: 12, gap: 5 },
  artwork: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4, position: 'relative' },
  artworkText: { fontSize: 16, fontWeight: '900', letterSpacing: -0.5 },
  lockBadge: { position: 'absolute', bottom: -4, right: -4, fontSize: 12 },
  series: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 1.5, color: colors.muted },
  title: { fontSize: 12, fontWeight: '800', color: colors.fg, letterSpacing: -0.2, lineHeight: 16 },
  meta: { fontSize: 10, color: colors.dim },
  previewLabel: { fontFamily: 'Courier New', fontSize: 7, color: colors.gold2, letterSpacing: 0.5 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  skeletonWrap: { flex: 1, paddingHorizontal: 24, paddingTop: 36, gap: 10 },
  scroll: { paddingHorizontal: 24, paddingBottom: 40 },
  header: { paddingTop: 36, paddingBottom: 28, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 24 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 14 },
  title: { fontSize: 36, fontWeight: '900', color: colors.fg, letterSpacing: -1.5, lineHeight: 40, marginBottom: 12 },
  nodeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nodeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#4ADE80' },
  nodeId: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },

  continueCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: 'rgba(196,150,58,0.06)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)',
    borderRadius: 14, padding: 16,
  },
  continueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold, flexShrink: 0 },
  continueBody: { flex: 1, gap: 3 },
  continueCategory: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.gold2 },
  continueTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  continueLesson: { fontSize: 12, color: colors.dim },
  continueArrow: { fontSize: 16, color: colors.gold2 },

  contribCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 14, padding: 18, marginBottom: 16, gap: 10 },
  contribHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contribLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  contribPct: { fontFamily: 'Courier New', fontSize: 16, color: colors.gold2, fontWeight: '900' },
  contribTrack: { height: 4, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  contribFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  contribTierRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contribTier: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.gold2 },
  contribNext: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim },
  contribHint: { fontSize: 12, color: colors.dim, lineHeight: 17 },
  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  section: { marginBottom: 28 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  sectionMore: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.gold2 },
  featuredCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  featuredAccent: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  featuredAccentIcon: { fontSize: 14 },
  featuredBody: { flex: 1, gap: 2 },
  featuredCat: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 2 },
  featuredTitle: { fontSize: 14, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  featuredExcerpt: { fontSize: 11, color: colors.dim },
  card: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 },
  cardIconWrap: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  cardIcon: { fontSize: 18 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 17, fontWeight: '900', color: colors.fg, letterSpacing: -0.3 },
  cardSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  cardArrow: { fontSize: 16, color: colors.gold2 },
  featuresCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, overflow: 'hidden' },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14 },
  featureRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  featureIcon: { fontSize: 14, color: colors.gold2, width: 18, textAlign: 'center' },
  featureText: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 18 },
})
