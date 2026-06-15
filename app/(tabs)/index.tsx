import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl, FlatList, Image,
} from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { supabase, api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useContribution } from '../../lib/useContribution'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'
import Skeleton from '../../components/SkeletonLoader'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { offlineAudioCount } from '../../lib/offlineSync'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'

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
  artwork_url?: string | null
  min_contribution?: number | null
}

function relativeTime(iso: string, t: T): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 2) return t.homeJustNow
  if (mins < 60) return t.homeTimeMinAgo.replace('{{n}}', String(mins))
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t.homeTimeHAgo.replace('{{n}}', String(hours))
  const days = Math.floor(hours / 24)
  if (days === 1) return t.homeTimeYesterday
  return t.homeTimeDaysAgo.replace('{{n}}', String(days))
}

const CAT_COLORS_HOME: Record<string, string> = {
  marketing: '#3B82F6', funnels: '#8B5CF6', business: '#10B981',
  content: '#F59E0B', mindset: '#EC4899',
}

export default function HomeScreen() {
  const { t } = useLang()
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

    const [profileRes, progressRes, lastProgressRes, unlocksRes] = await Promise.all([
      supabase.from('profiles').select('first_name').eq('id', user.id).single(),
      supabase.from('lesson_progress').select('lesson_id').eq('user_id', user.id),
      supabase.from('lesson_progress')
        .select('lesson_id, completed_at')
        .eq('user_id', user.id)
        .order('completed_at', { ascending: false })
        .limit(1)
        .single(),
      supabase.from('unlocks').select('item_id').eq('user_id', user.id).eq('item_type', 'course'),
    ]).catch(() => [null, null, null, null] as const)

    if (profileRes?.data?.first_name) setFirstName(profileRes.data.first_name)
    else if (user.email) setFirstName(user.email.split('@')[0])

    let totalCourses = 0
    try {
      const statsData = await api('/api/stats')
      totalCourses = statsData?.courses ?? 0
    } catch {}

    const dlCount = await offlineAudioCount().catch(() => 0)

    setStats({
      coursesStarted: unlocksRes?.data?.length ?? 0,
      lessonsCompleted: progressRes?.data?.length ?? 0,
      episodesDownloaded: dlCount,
      totalCourses,
      totalPodcasts: 0,
    })
    refreshContrib()

    // Fetch featured courses from GCP API
    try {
      const res = await api('/api/courses/filtered?per_page=3&page=1')
      const data: FeaturedCourse[] = Array.isArray(res) ? res : (res?.courses ?? res?.data ?? [])
      setFeaturedCourses(data.slice(0, 3))
    } catch {}

    fetchPodcastCatalog().then(eps => {
      setStats(prev => prev ? { ...prev, totalPodcasts: eps.length } : prev)
    }).catch(() => {})

    if (lastProgressRes?.data?.lesson_id) {
      try {
        const lessonId = lastProgressRes.data.lesson_id
        const lessonData = await api(`/api/lessons/${lessonId}/course`)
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
      } catch {}
    }
  }, [refreshContrib])

  useEffect(() => {
    // Load podcasts from public CDN immediately — no auth required
    fetchPodcastCatalog().then(eps => {
      setRecentPodcasts((eps as RecentPodcast[]).slice(0, 6))
    }).catch(() => {})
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
  const greeting = hour < 12 ? t.homeGoodMorning : hour < 18 ? t.homeGoodAfternoon : t.homeGoodEvening

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <OfflineBanner />
        <View style={s.skeletonWrap}>
          <Skeleton width="100%" height={260} borderRadius={0} />
          <View style={{ height: 16 }} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Skeleton width="31%" height={80} borderRadius={14} />
            <Skeleton width="31%" height={80} borderRadius={14} />
            <Skeleton width="31%" height={80} borderRadius={14} />
          </View>
          <View style={{ height: 12 }} />
          <Skeleton width="100%" height={140} borderRadius={16} />
          <View style={{ height: 12 }} />
          <Skeleton width="100%" height={100} borderRadius={16} />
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
        {/* ── Hero ── */}
        <View style={s.heroWrap}>
          <View style={s.heroGradient} />
          <View style={s.heroGlowTR} />
          <View style={s.heroGlowBL} />
          {/* Barre top-right : streak + recherche dans un row, jamais superposés */}
          <View style={s.topRightRow}>
            {streak > 0 && (
              <View style={s.streakBadge}>
                <Text style={s.streakIcon}>◈</Text>
                <Text style={s.streakVal}>{streak} {t.streakLabel}</Text>
              </View>
            )}
            <TouchableOpacity
              style={s.searchBtn}
              onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/search' as any) }}
            >
              <Text style={s.searchBtnIcon}>⌕</Text>
            </TouchableOpacity>
          </View>

          <View style={s.heroContent}>
            <Text style={s.heroEyebrow}>MARCUS VANCE</Text>
            <Text style={s.heroGreeting}>{greeting},</Text>
            <Text style={s.heroName}>
              {firstName || 'Explorer'}.
            </Text>
            {contrib.nodeId ? (
              <View style={s.nodeRow}>
                <View style={s.nodeDot} />
                <Text style={s.nodeId}>{contrib.nodeId} — {contrib.tierLabel}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* ── Stats row ── */}
        {stats && (
          <View style={s.statsFloating}>
            <StatCard value={stats.lessonsCompleted > 0 ? stats.lessonsCompleted.toString() : '—'} label={t.homeStatLessons} icon="✓" />
            <View style={s.statsDivider} />
            <StatCard value={stats.totalCourses > 0 ? `${stats.totalCourses}` : '—'} label={t.navCourses} icon="▶" />
            <View style={s.statsDivider} />
            <StatCard value={stats.totalPodcasts > 0 ? `${stats.totalPodcasts}` : '—'} label={t.homeStatEpisodes} icon="◉" />
          </View>
        )}

        <View style={s.body}>

          {/* Continue Learning or Start CTA */}
          {lastLesson ? (
            <View style={s.section}>
              <Text style={s.sectionLabel}>{t.homeContinue.toUpperCase()}</Text>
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
                    {lastLesson.lessonTitle} · {relativeTime(lastLesson.completedAt, t)}
                  </Text>
                </View>
                <Text style={s.continueArrow}>→</Text>
              </TouchableOpacity>
            </View>
          ) : stats && stats.lessonsCompleted === 0 && (
            <View style={s.section}>
              <TouchableOpacity
                style={s.startCard}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); router.push('/(tabs)/courses' as any) }}
                activeOpacity={0.85}
              >
                <View style={s.startIcon}><Text style={s.startIconText}>▶</Text></View>
                <View style={s.startBody}>
                  <Text style={s.startTitle}>{t.homeStartFirstCourse}</Text>
                  <Text style={s.startSub}>{stats?.totalCourses ? t.homeCoursesAvailable.replace('{{n}}', String(stats.totalCourses)) : 'Explorez le catalogue →'}</Text>
                </View>
                <Text style={s.continueArrow}>→</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* P2P Contribution bar */}
          {contrib.licenseKey !== null && (
            <View style={s.section}>
              <View style={s.contribCard}>
                <View style={s.contribHeader}>
                  <Text style={s.contribLabel}>{t.homeP2PNetwork}</Text>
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
            </View>
          )}

          {/* Featured courses */}
          {featuredCourses.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionRow}>
                <Text style={s.sectionLabel}>{t.homeFeaturedCourses.toUpperCase()}</Text>
                <TouchableOpacity onPress={() => router.push('/(tabs)/courses' as any)}>
                  <Text style={s.sectionMore}>{t.seeAll} →</Text>
                </TouchableOpacity>
              </View>
              {featuredCourses.map((course, idx) => {
                const accent = CAT_COLORS_HOME[course.category?.toLowerCase()] ?? colors.gold2
                return (
                  <TouchableOpacity
                    key={course.id}
                    style={[s.courseCard, idx === 0 && s.courseCardFeatured]}
                    onPress={() => {
                      Haptics.selectionAsync()
                      router.push({ pathname: '/course/[slug]', params: { slug: course.slug } })
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={[s.courseAccentBar, { backgroundColor: accent }]} />
                    <View style={s.courseBody}>
                      <Text style={[s.courseCat, { color: accent }]}>{course.category?.toUpperCase()}</Text>
                      <Text style={s.courseTitle} numberOfLines={2}>{course.title}</Text>
                      {course.excerpt ? <Text style={s.courseExcerpt} numberOfLines={1}>{course.excerpt}</Text> : null}
                    </View>
                    <Text style={s.courseArrow}>→</Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          )}

          {/* Recent podcasts */}
          {recentPodcasts.length > 0 && (
            <View style={s.section}>
              <View style={s.sectionRow}>
                <Text style={s.sectionLabel}>{t.homeRecentPodcasts.toUpperCase()}</Text>
                <TouchableOpacity onPress={() => router.push('/(tabs)/podcasts' as any)}>
                  <Text style={s.sectionMore}>{t.seeAll} →</Text>
                </TouchableOpacity>
              </View>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={recentPodcasts}
                keyExtractor={ep => ep.id}
                contentContainerStyle={{ gap: 10, paddingRight: 4 }}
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
                        {item.artwork_url ? (
                          <Image source={{ uri: item.artwork_url }} style={ph.artworkImg} resizeMode="cover" />
                        ) : (
                          <Text style={[ph.artworkText, { color: locked ? colors.dim : accent }]}>{initials}</Text>
                        )}
                        {locked && <View style={ph.lockOverlay}><Text style={ph.lockIcon}>🔒</Text></View>}
                      </View>
                      <Text style={ph.series} numberOfLines={1}>{item.series_title}</Text>
                      <Text style={ph.title} numberOfLines={2}>{item.episode_title}</Text>
                      <Text style={ph.meta}>Ep. {item.episode_number}{mins ? ` · ${mins} ${t.podcastsMin}` : ''}</Text>
                      {locked && <Text style={ph.previewLabel}>▶ {t.podcastsPreview}</Text>}
                    </TouchableOpacity>
                  )
                }}
              />
            </View>
          )}

          {/* Quick access */}
          <View style={s.section}>
            <Text style={s.sectionLabel}>{t.homeQuickAccess}</Text>
            <View style={s.quickGrid}>
              {[
                { label: t.navCourses, sub: stats ? `${stats.totalCourses} ${t.coursesLessons}` : t.coursesLibrary, icon: '▶', route: '/(tabs)/courses', color: '#3B82F6' },
                { label: t.navPodcasts, sub: t.coursesLibrary, icon: '◉', route: '/(tabs)/podcasts', color: '#8B5CF6' },
                { label: t.navAI, sub: 'AI Advisor', icon: '◈', route: '/(tabs)/ai', color: '#A78BFA' },
                { label: t.leagueTitle, sub: t.leagueRank, icon: '⬡', route: '/league', color: colors.gold2 },
              ].map(item => (
                <TouchableOpacity
                  key={item.label}
                  style={s.quickCard}
                  onPress={() => {
                    Haptics.selectionAsync()
                    router.push(item.route as any)
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[s.quickIcon, { backgroundColor: item.color + '20' }]}>
                    <Text style={[s.quickIconText, { color: item.color }]}>{item.icon}</Text>
                  </View>
                  <Text style={s.quickLabel}>{item.label}</Text>
                  <Text style={s.quickSub}>{item.sub}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

function StatCard({ value, label, icon }: { value: string; label: string; icon: string }) {
  return (
    <View style={ss.card}>
      <Text style={ss.icon}>{icon}</Text>
      <Text style={ss.value}>{value}</Text>
      <Text style={ss.label}>{label}</Text>
    </View>
  )
}

const ss = StyleSheet.create({
  card: { flex: 1, alignItems: 'center', paddingVertical: 14, gap: 4 },
  icon: { fontSize: 14, color: colors.gold2 },
  value: { fontSize: 20, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  label: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1.5, color: colors.muted, textTransform: 'uppercase' },
})

const ph = StyleSheet.create({
  card: { width: 148, backgroundColor: colors.bg1, borderWidth: 1, borderRadius: 14, padding: 12, gap: 5 },
  artwork: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4, position: 'relative' },
  artworkText: { fontSize: 16, fontWeight: '900', letterSpacing: -0.5 },
  artworkImg: { width: '100%', height: '100%', borderRadius: 10 },
  lockOverlay: { position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  lockIcon: { fontSize: 14 },
  lockBadge: { position: 'absolute', bottom: 0, right: 0, fontSize: 12 },
  series: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 1.5, color: colors.muted },
  title: { fontSize: 12, fontWeight: '800', color: colors.fg, letterSpacing: -0.2, lineHeight: 16 },
  meta: { fontSize: 10, color: colors.dim },
  previewLabel: { fontFamily: 'Courier New', fontSize: 7, color: colors.gold2, letterSpacing: 0.5 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  skeletonWrap: { flex: 1, gap: 12 },
  scroll: { paddingBottom: 40 },

  // Hero section
  heroWrap: { height: 280, position: 'relative', overflow: 'hidden' },
  heroGradient: { ...StyleSheet.absoluteFill, backgroundColor: '#0D0C00' },
  heroGlowTR: {
    position: 'absolute', top: -40, right: 80,
    width: 220, height: 220, borderRadius: 110,
    backgroundColor: 'rgba(196,150,58,0.10)',
  },
  heroGlowBL: {
    position: 'absolute', bottom: -40, left: -40,
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: 'rgba(196,150,58,0.05)',
  },
  heroContent: { position: 'absolute', left: 24, bottom: 32, right: 24 },
  topRightRow: {
    position: 'absolute', top: 14, right: 16,
    flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 10,
  },
  searchBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(196,150,58,0.15)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', alignItems: 'center', justifyContent: 'center' },
  searchBtnIcon: { fontSize: 18, color: colors.gold2 },
  heroEyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 4, color: colors.gold2, marginBottom: 8 },
  heroGreeting: { fontSize: 14, color: colors.muted, fontWeight: '600', marginBottom: 2 },
  heroName: { fontSize: 38, fontWeight: '900', color: colors.fg, letterSpacing: -2, lineHeight: 42 },
  streakBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(196,150,58,0.15)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)',
    borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5,
  },
  streakIcon: { fontSize: 11, color: colors.gold2 },
  streakVal: { fontFamily: 'Courier New', fontSize: 11, color: colors.gold2, fontWeight: '900' },
  nodeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  nodeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4ADE80' },
  nodeId: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },

  // Stats floating card
  statsFloating: {
    marginHorizontal: 20, marginTop: -8,
    backgroundColor: colors.bg1,
    borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, flexDirection: 'row',
    alignItems: 'center',
    zIndex: 20,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8,
    elevation: 8,
  },
  statsDivider: { width: 1, height: 40, backgroundColor: colors.border },

  body: { paddingHorizontal: 20, paddingTop: 28 },

  section: { marginBottom: 28 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 14, textTransform: 'uppercase' },
  sectionMore: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.gold2 },

  // Continue learning
  continueCard: {
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)',
    borderRadius: 16, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14,
    overflow: 'hidden', backgroundColor: 'rgba(196,150,58,0.06)',
  },
  continueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold, flexShrink: 0 },
  continueBody: { flex: 1, gap: 3 },
  continueCategory: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.gold2 },
  continueTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  continueLesson: { fontSize: 12, color: colors.dim },
  continueArrow: { fontSize: 16, color: colors.gold2 },

  // Start CTA (new user)
  startCard: {
    borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: colors.bg1,
  },
  startIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(196,150,58,0.12)', alignItems: 'center', justifyContent: 'center' },
  startIconText: { fontSize: 16, color: colors.gold2 },
  startBody: { flex: 1, gap: 3 },
  startTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  startSub: { fontSize: 12, color: colors.dim },

  // P2P
  contribCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 16, padding: 18, gap: 10 },
  contribHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contribLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, textTransform: 'uppercase' },
  contribPct: { fontFamily: 'Courier New', fontSize: 16, color: colors.gold2, fontWeight: '900' },
  contribTrack: { height: 4, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  contribFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  contribTierRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contribTier: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.gold2 },
  contribNext: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim },
  contribHint: { fontSize: 12, color: colors.dim, lineHeight: 17 },

  // Courses
  courseCard: {
    backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14,
    marginBottom: 10, overflow: 'hidden',
  },
  courseCardFeatured: { borderColor: 'rgba(196,150,58,0.3)', padding: 20 },
  courseAccentBar: { width: 3, height: 44, borderRadius: 2, flexShrink: 0 },
  courseBody: { flex: 1, gap: 3 },
  courseCat: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 2 },
  courseTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.3 },
  courseExcerpt: { fontSize: 11, color: colors.dim },
  courseArrow: { fontSize: 16, color: colors.gold2 },

  // Quick grid
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quickCard: {
    width: '47.5%', backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, padding: 16, gap: 6,
  },
  quickIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  quickIconText: { fontSize: 16 },
  quickLabel: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.3 },
  quickSub: { fontSize: 11, color: colors.muted, textTransform: 'lowercase' },
})
