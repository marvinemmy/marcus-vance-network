import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet,
  RefreshControl, FlatList, Image,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { db, api } from '../../lib/api-client'
import Screen from '../../components/ui/Screen'
import { palette, sp, radius, fontSize, fontFamily, elevation } from '../../lib/design'
import { useContribution } from '../../lib/useContribution'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'
import Skeleton from '../../components/SkeletonLoader'
import PremiumCTA from '../../components/PremiumCTA'
import DailyChallenges from '../../components/DailyChallenges'
import Icon, { type IconName } from '../../lib/Icon'
import { categoryArt } from '../../lib/categoryArt'
import { memberRank } from '../../lib/memberRank'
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

// Fonds illustrés (or/noir, ligne fine) des cartes d'accès rapide — motif qui illustre
// chaque destination, posé en semi-transparent derrière un scrim sombre.
const QUICK_BG = {
  cours:      require('../../assets/nav/bg_cours.jpg'),
  podcasts:   require('../../assets/nav/bg_podcasts.jpg'),
  coaching:   require('../../assets/nav/bg_coaching.jpg'),
  communaute: require('../../assets/nav/bg_communaute.jpg'),
  boutique:   require('../../assets/nav/bg_boutique.jpg'),
} as const

const CAT_COLORS: Record<string, string> = {
  marketing: palette.marketing,
  funnels: palette.purple,
  business: palette.business,
  content: palette.warning,
  mindset: '#EC4899',
}

function catColor(cat?: string | null) {
  return CAT_COLORS[cat?.toLowerCase() ?? ''] ?? palette.brandLight
}

// Repli visuel : initiales + couleur stable dérivée du titre (même motif que
// podcasts.tsx / blog.tsx) pour les cartes sans image dédiée.
const FALLBACK_ACCENTS: string[] = [
  '#60A5FA', '#A78BFA', '#34D399', '#FCD34D', '#F472B6', '#86EFAC',
]

function stableAccent(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return FALLBACK_ACCENTS[Math.abs(h) % FALLBACK_ACCENTS.length]
}

function initials(title?: string | null): string {
  if (!title) return 'MV'
  return title.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
    || title[0]?.toUpperCase() || 'MV'
}

// ── Coach du jour ─────────────────────────────────────────────────
// Le coach animalier (feature payante) devient présent DÈS l'accueil : il salue
// l'utilisateur et pousse la prochaine leçon. Rotation DÉTERMINISTE par jour
// (même coach toute la journée pour tout le monde) — aucun aléatoire.
const HOME_COACHES = [
  { name: 'Leo',   img: require('../../assets/coaches/coach_strategy_leo.jpg') },
  { name: 'Rex',   img: require('../../assets/coaches/coach_sales_rex.jpg') },
  { name: 'Axel',  img: require('../../assets/coaches/coach_marketing_axel.jpg') },
  { name: 'Croc',  img: require('../../assets/coaches/coach_finance_croc.jpg') },
  { name: 'Aiko',  img: require('../../assets/coaches/coach_leadership_aiko.jpg') },
  { name: 'Kong',  img: require('../../assets/coaches/coach_mindset_kong.jpg') },
  { name: 'Bruno', img: require('../../assets/coaches/coach_branding_bruno.jpg') },
  { name: 'Max',   img: require('../../assets/coaches/coach_hr_max.jpg') },
] as const

function coachOfTheDay() {
  const now = new Date()
  const start = new Date(now.getFullYear(), 0, 0)
  const day = Math.floor((now.getTime() - start.getTime()) / 86400000)
  return HOME_COACHES[day % HOME_COACHES.length]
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

export default function HomeScreen() {
  const { t } = useLang()
  const [firstName, setFirstName] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [lastLesson, setLastLesson] = useState<LastLesson | null>(null)
  const [featuredCourses, setFeaturedCourses] = useState<FeaturedCourse[]>([])
  const [recentPodcasts, setRecentPodcasts] = useState<RecentPodcast[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [dailyKey, setDailyKey] = useState(0)
  const [streak, setStreak] = useState(0)
  const contrib = useContribution()
  const { refresh: refreshContrib } = contrib

  const loadData = useCallback(async () => {
    const { data: authData, error: authErr } = await db.auth.getUser()
    if (authErr || !authData.user) return
    const user = authData.user

    const [profileRes, progressRes, lastProgressRes, unlocksRes] = await Promise.all([
      db.from('profiles').select('first_name').eq('id', user.id).single(),
      // count only — avoids transferring all rows (grows with usage)
      db.from('lesson_progress').select('lesson_id', { count: 'exact', head: true }).eq('user_id', user.id),
      db.from('lesson_progress')
        .select('lesson_id, completed_at')
        .eq('user_id', user.id)
        .order('completed_at', { ascending: false })
        .limit(1)
        .single(),
      db.from('unlocks').select('item_id').eq('user_id', user.id).eq('item_type', 'course').limit(500),
    ]).catch(() => [null, null, null, null] as const)

    if (profileRes?.data?.first_name) setFirstName(profileRes.data.first_name)
    // sinon : pas de repli sur l'identifiant email (laid) — le hero affiche le défaut neutre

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
    fetchPodcastCatalog().then(eps => {
      setRecentPodcasts((eps as RecentPodcast[]).slice(0, 6))
    }).catch(() => {})
    loadData().finally(() => setLoading(false))
    getStreak().then(setStreak).catch(() => {})
  }, [loadData])

  // Rafraîchit les stats (leçons complétées, streak…) quand on revient sur
  // l'écran — sinon le compteur restait figé après avoir terminé une leçon
  // ailleurs. On saute le tout premier focus, déjà couvert par le montage.
  const didMountFocus = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!didMountFocus.current) { didMountFocus.current = true; return }
      loadData().catch(() => {})
      getStreak().then(setStreak).catch(() => {})
      setDailyKey(k => k + 1)   // recharge les défis du jour au retour sur Home
    }, [loadData])
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try { await loadData() } catch {} finally { setRefreshing(false) }
  }, [loadData])

  const score = contrib.score
  const rank = memberRank(stats?.lessonsCompleted ?? 0)
  const hour = new Date().getHours()
  const greeting = hour < 12 ? t.homeGoodMorning : hour < 18 ? t.homeGoodAfternoon : t.homeGoodEvening

  // Coach du jour + nudge : réutilise lastLesson / homeStartFirstCourse existants
  // pour pousser la prochaine action, sans logique nouvelle ni chaîne non traduite.
  const coach = coachOfTheDay()
  const coachNudge = lastLesson
    ? `${t.homeContinue} · ${lastLesson.lessonTitle || lastLesson.courseTitle}`
    : t.homeStartFirstCourse
  const pushNext = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (lastLesson) {
      router.push({ pathname: '/course/[slug]', params: { slug: lastLesson.courseSlug } })
    } else {
      router.push('/(tabs)/courses' as any)
    }
  }, [lastLesson])

  if (loading) {
    return (
      <Screen header={<OfflineBanner />}>
        <View style={s.skeletonWrap}>
          <Skeleton width="100%" height={260} borderRadius={0} />
          <View style={{ height: sp[4] }} />
          <View style={{ flexDirection: 'row', gap: sp[3], paddingHorizontal: sp[5] }}>
            <Skeleton width="31%" height={80} borderRadius={radius.md} />
            <Skeleton width="31%" height={80} borderRadius={radius.md} />
            <Skeleton width="31%" height={80} borderRadius={radius.md} />
          </View>
          <View style={{ height: sp[3], paddingHorizontal: sp[5] }} />
          <Skeleton width="100%" height={140} borderRadius={radius.lg} />
        </View>
      </Screen>
    )
  }

  return (
    <Screen
      scroll
      header={<OfflineBanner />}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={palette.brand}
        />
      }
    >
        {/* ── Hero ── */}
        <View style={s.hero}>
          <View style={s.heroGlow} pointerEvents="none" />
          <View style={s.heroGlowBL} pointerEvents="none" />

          <View style={s.heroTopRow}>
            {/* Rang MEMBRE : statut visible dérivé des leçons terminées (échelon exigeant,
                sommet = VIP/Élite à 150 leçons). Icône or/noil du set maison, pas d'emoji. */}
            <TouchableOpacity
              style={s.rankChip}
              onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/profile' as any) }}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Icon name={rank.icon} size={13} />
              <Text style={s.rankChipText}>{rank.label}</Text>
            </TouchableOpacity>
            {streak > 0 && (
              <View style={s.streakBadge}>
                <Icon name="streak" size={13} />
                <Text style={s.streakVal}>{streak} {t.streakLabel}</Text>
              </View>
            )}
            <TouchableOpacity
              style={s.searchBtn}
              onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/search' as any) }}
            >
              <Icon name="search" size={18} color={palette.brandLight} />
            </TouchableOpacity>
          </View>

          <View style={s.heroBody}>
            <Text style={s.heroTag}>M A R C U S  V A N C E</Text>
            <View style={s.heroCoachRow}>
              <TouchableOpacity
                style={s.coachAvatarWrap}
                onPress={pushNext}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Image source={coach.img} style={s.coachAvatar} />
                <View style={s.coachDot} pointerEvents="none" />
              </TouchableOpacity>
              <View style={s.heroTextCol}>
                <Text style={s.heroGreeting}>{greeting},</Text>
                <Text style={s.heroName} numberOfLines={1}>{firstName || t.homeExplorer}.</Text>
              </View>
            </View>

            <TouchableOpacity style={s.coachNudge} onPress={pushNext} activeOpacity={0.82}>
              <Text style={s.coachNudgeName}>{coach.name}</Text>
              <Text style={s.coachNudgeText} numberOfLines={1}>{coachNudge}</Text>
              <Text style={s.coachNudgeArrow}>→</Text>
            </TouchableOpacity>
          </View>
        </View>
        {/* P2P entièrement retiré de l'Accueil (section + tuile + statut nœud) à la demande
            de Marvin — la contribution réseau vit dans le Profil / l'écran P2P dédié. */}

        {/* ── Stats pill ── */}
        {stats && (
          <View style={s.statsPill}>
            <StatCard value={stats.lessonsCompleted > 0 ? String(stats.lessonsCompleted) : '—'} label={t.homeStatLessons} icon="book" />
            <View style={s.statsDivider} />
            <StatCard value={stats.totalCourses > 0 ? String(stats.totalCourses) : '—'} label={t.navCourses} icon="courses" />
            <View style={s.statsDivider} />
            <StatCard value={stats.totalPodcasts > 0 ? String(stats.totalPodcasts) : '—'} label={t.homeStatEpisodes} icon="podcasts" />
          </View>
        )}

        <View style={s.body}>

          {/* ── Défis du jour (rétention : revenir chaque jour) ── */}
          <DailyChallenges refreshKey={dailyKey} style={{ marginBottom: 18 }} />

          {/* ── S'abonner (rend le paiement ATTEIGNABLE depuis Home) ── */}
          <PremiumCTA style={{ marginBottom: 18 }} />

          {/* ── Continue / Start ── */}
          {lastLesson ? (
            <Section label={t.homeContinue}>
              <TouchableOpacity
                style={s.continueCard}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                  router.push({ pathname: '/course/[slug]', params: { slug: lastLesson.courseSlug } })
                }}
                activeOpacity={0.82}
              >
                <View style={s.continueDot} />
                <View style={s.continueText}>
                  {lastLesson.courseCategory ? (
                    <Text style={s.continueCategory}>{lastLesson.courseCategory.toUpperCase()}</Text>
                  ) : null}
                  <Text style={s.continueTitle} numberOfLines={2}>{lastLesson.courseTitle}</Text>
                  <Text style={s.continueLesson} numberOfLines={1}>
                    {lastLesson.lessonTitle
                      ? `${lastLesson.lessonTitle} · ${relativeTime(lastLesson.completedAt, t)}`
                      : relativeTime(lastLesson.completedAt, t)}
                  </Text>
                </View>
                <Text style={s.arrow}>→</Text>
              </TouchableOpacity>
            </Section>
          ) : stats && stats.lessonsCompleted === 0 ? (
            <Section>
              <TouchableOpacity
                style={s.startCard}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); router.push('/(tabs)/courses' as any) }}
                activeOpacity={0.85}
              >
                <View style={s.startIconWrap}>
                  <Text style={s.startIconGlyph}>▶</Text>
                </View>
                <View style={s.continueText}>
                  <Text style={s.continueTitle}>{t.homeStartFirstCourse}</Text>
                  <Text style={s.continueLesson}>
                    {stats?.totalCourses
                      ? t.homeCoursesAvailable.replace('{{n}}', String(stats.totalCourses))
                      : t.homeExploreCatalog}
                  </Text>
                </View>
                <Text style={s.arrow}>→</Text>
              </TouchableOpacity>
            </Section>
          ) : null}

          {/* ── P2P retiré de l'Accueil (jugé inutile ici) : la contribution réseau vit
              désormais uniquement dans le Profil / l'écran P2P dédié. ── */}

          {/* ── Featured Courses ── */}
          {featuredCourses.length > 0 && (
            <Section
              label={t.homeFeaturedCourses}
              more={t.seeAll}
              onMore={() => router.push('/(tabs)/courses' as any)}
            >
              {featuredCourses.map((c, idx) => {
                // Identité or/noir : accent doré de marque (on n'utilise plus une couleur
                // catégorie/aléatoire pour le monogramme et le liseré des cartes cours).
                const accent = palette.brandLight
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[s.courseCard, idx === 0 && s.courseCardFeatured]}
                    onPress={() => {
                      Haptics.selectionAsync()
                      router.push({ pathname: '/course/[slug]', params: { slug: c.slug } })
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={[s.courseAccent, { backgroundColor: accent }]} />
                    {/* Vignette ILLUSTRÉE par catégorie (or/noir) + scrim, initiales par-dessus —
                        même motif que l'écran Cours, fini le monogramme nu. */}
                    <View style={s.courseThumb}>
                      <Image source={categoryArt(c.category)} style={s.courseThumbImg} resizeMode="cover" />
                      <View style={s.courseThumbScrim} />
                      <Text style={[s.courseThumbText, { color: palette.brandLight }]}>{initials(c.title)}</Text>
                    </View>
                    <View style={s.courseBody}>
                      {c.category ? (
                        <Text style={[s.courseCat, { color: accent }]}>{c.category.toUpperCase()}</Text>
                      ) : null}
                      <Text style={s.courseTitle} numberOfLines={2}>{c.title}</Text>
                      {c.excerpt ? <Text style={s.courseExcerpt} numberOfLines={1}>{c.excerpt}</Text> : null}
                    </View>
                    <Text style={s.arrow}>→</Text>
                  </TouchableOpacity>
                )
              })}
            </Section>
          )}

          {/* ── Recent Podcasts ── */}
          {recentPodcasts.length > 0 && (
            <Section
              label={t.homeRecentPodcasts}
              more={t.seeAll}
              onMore={() => router.push('/(tabs)/podcasts' as any)}
            >
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={recentPodcasts}
                keyExtractor={ep => ep.id}
                contentContainerStyle={{ gap: sp[2] + 2, paddingRight: sp[2] }}
                renderItem={({ item }) => {
                  const locked = (item.min_contribution ?? 0) > score
                  // Couleur stable : catégorie connue sinon repli dérivé du titre de série
                  const accent = item.category ? catColor(item.category) : stableAccent(item.series_title ?? item.id)
                  const mins = item.duration_sec ? Math.floor(item.duration_sec / 60) : null
                  return (
                    <TouchableOpacity
                      style={[ep.card, { borderColor: locked ? palette.border : accent + '35' }]}
                      onPress={() => {
                        Haptics.selectionAsync()
                        router.push({
                          pathname: '/podcast/[id]',
                          params: { id: item.id, preview: locked ? '1' : '0', minContrib: String(item.min_contribution ?? 0) },
                        } as any)
                      }}
                      activeOpacity={0.8}
                    >
                      <View style={[ep.artwork, { backgroundColor: palette.surface2 }]}>
                        {item.artwork_url ? (
                          <Image source={{ uri: item.artwork_url }} style={ep.artworkImg} resizeMode="cover" />
                        ) : (
                          <>
                            {/* Vignette illustrée par catégorie (or/noir) + scrim + initiales */}
                            <Image source={categoryArt(item.category)} style={ep.artworkImg} resizeMode="cover" />
                            <View style={ep.artworkScrim} />
                            <Text style={[ep.artworkText, { color: locked ? palette.dim : palette.brandLight }]}>{initials(item.series_title)}</Text>
                          </>
                        )}
                        {locked && (
                          <View style={ep.lockOverlay}>
                            <Icon name="lock" size={14} />
                          </View>
                        )}
                      </View>
                      {item.series_title ? <Text style={ep.series} numberOfLines={1}>{item.series_title}</Text> : null}
                      <Text style={ep.title} numberOfLines={2}>{item.episode_title}</Text>
                      <Text style={ep.meta}>Ep. {item.episode_number}{mins ? ` · ${mins} ${t.podcastsMin}` : ''}</Text>
                      {locked && <Text style={ep.previewLabel}>▶ {t.podcastsPreview}</Text>}
                    </TouchableOpacity>
                  )
                }}
              />
            </Section>
          )}

          {/* ── Quick Access ── */}
          {/* Cartes avec FOND ILLUSTRÉ semi-transparent (or/noir, motif ligne fine) qui illustre
              chaque destination — plus de cartes vides. Coaching/Boutique/Blog/Recherche/
              Événements y sont exposés (ces onglets ne sont plus dans la nav du bas). */}
          <Section label={t.homeQuickAccess}>
            <View style={s.quickGrid}>
              {([
                // Identité or/noir : TOUTES les icônes en doré (fini bleu/violet). Distinction par
                // le libellé + l'illustration de fond.
                { label: t.navCourses, sub: stats ? `${stats.totalCourses} ${t.coursesLessons}` : t.coursesLibrary, icon: 'courses', route: '/(tabs)/courses', color: palette.brandLight, bg: QUICK_BG.cours },
                { label: t.navPodcasts, sub: t.coursesLibrary, icon: 'podcasts', route: '/(tabs)/podcasts', color: palette.brandLight, bg: QUICK_BG.podcasts },
                { label: t.navCoaching, sub: t.coachLockSub, icon: 'coaching', route: '/(tabs)/coaching', color: palette.brandLight, bg: QUICK_BG.coaching },
                { label: t.navCommunity, sub: t.communitySoonBadge, icon: 'community', route: '/(tabs)/community', color: palette.brandLight, bg: QUICK_BG.communaute },
                { label: t.shopTitle, sub: t.homeShopSub, icon: 'gems', route: '/shop', color: palette.brandLight, bg: QUICK_BG.boutique },
                { label: t.navBlog, sub: t.coursesLibrary, icon: 'blog', route: '/(tabs)/blog', color: palette.brandLight, bg: null },
                // Événements : plus dans la nav du bas → SEUL point d'entrée = ici (sinon route morte).
                { label: t.navEvents, sub: t.coursesLibrary, icon: 'events', route: '/(tabs)/events', color: palette.brandLight, bg: null },
                // NB : aucun lien ne mène à un écran mort (IA/Ligue masqués car cul-de-sac).
              ] as const).map(item => (
                <TouchableOpacity
                  key={item.label}
                  style={s.quickCard}
                  onPress={() => { Haptics.selectionAsync(); router.push(item.route as any) }}
                  activeOpacity={0.8}
                >
                  {item.bg && (
                    <Image source={item.bg} style={s.quickBg} resizeMode="cover" pointerEvents="none" />
                  )}
                  <View style={s.quickBgScrim} pointerEvents="none" />
                  <View style={s.quickCardInner}>
                    <View style={[s.quickIconWrap, { backgroundColor: item.color + '20' }]}>
                      <Icon name={item.icon} size={20} color={item.color} />
                    </View>
                    <Text style={s.quickLabel}>{item.label}</Text>
                    <Text style={s.quickSub}>{item.sub}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </Section>

        </View>
    </Screen>
  )
}

// ── Sub-components ────────────────────────────────────────────────

function Section({
  label, more, onMore, children,
}: {
  label?: string
  more?: string
  onMore?: () => void
  children: React.ReactNode
}) {
  return (
    <View style={s.section}>
      {label && (
        <View style={s.sectionHead}>
          <Text style={s.sectionLabel}>{label.toUpperCase()}</Text>
          {more && onMore && (
            <TouchableOpacity onPress={onMore}>
              <Text style={s.sectionMore}>{more} →</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {children}
    </View>
  )
}

function StatCard({ value, label, icon }: { value: string; label: string; icon: IconName }) {
  return (
    <View style={stat.wrap}>
      <Icon name={icon} size={17} color={palette.brandLight} />
      <Text style={stat.value}>{value}</Text>
      <Text style={stat.label}>{label}</Text>
    </View>
  )
}

// ── Styles ────────────────────────────────────────────────────────

const stat = StyleSheet.create({
  wrap:  { flex: 1, alignItems: 'center', paddingVertical: sp[3] + 2, gap: sp[1] },
  icon:  { fontSize: fontSize.xs, color: palette.brandLight },
  value: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.5 },
  label: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1.5, color: palette.muted, textTransform: 'uppercase' },
})

const ep = StyleSheet.create({
  card:        { width: 148, backgroundColor: palette.surface1, borderWidth: 1, borderRadius: radius.lg, padding: sp[3], gap: sp[1] + 1 },
  artwork:     { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginBottom: sp[1], position: 'relative', overflow: 'hidden' },
  artworkImg:  { ...StyleSheet.absoluteFillObject, borderRadius: radius.sm },
  artworkScrim:{ ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(13,12,0,0.42)' },
  artworkText: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBlack, letterSpacing: -0.5 },
  lockOverlay: { position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  series:      { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1.5, color: palette.muted },
  title:       { fontSize: fontSize.caption, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.2, lineHeight: 17 },
  meta:        { fontSize: fontSize.micro, color: palette.muted, fontFamily: fontFamily.sans },
  previewLabel:{ fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight, letterSpacing: 0.5 },
})

const s = StyleSheet.create({
  skeletonWrap:{ flex: 1 },

  // Hero
  hero: { height: 280, position: 'relative', overflow: 'hidden', backgroundColor: '#0D0C00' },
  heroGlow: {
    position: 'absolute', top: -60, right: 60,
    width: 240, height: 240, borderRadius: 120,
    backgroundColor: palette.brandGlow,
  },
  heroGlowBL: {
    position: 'absolute', bottom: -40, left: -40,
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: 'rgba(200,151,60,0.04)',
  },
  heroTopRow: {
    position: 'absolute', top: sp[3] + 2, right: sp[4],
    flexDirection: 'row', alignItems: 'center', gap: sp[2], zIndex: 10,
  },
  streakBadge: {
    flexDirection: 'row', alignItems: 'center', gap: sp[1],
    backgroundColor: palette.brandFaint,
    borderWidth: 1, borderColor: palette.brand + '40',
    borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 1,
  },
  streakIcon: { fontSize: fontSize.caption, color: palette.brandLight },
  streakVal:  { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, fontWeight: '900' },
  rankChip: {
    flexDirection: 'row', alignItems: 'center', gap: sp[1],
    backgroundColor: palette.brandFaint,
    borderWidth: 1, borderColor: palette.brand + '40',
    borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 1,
  },
  rankChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, fontWeight: '900', letterSpacing: 0.5 },
  searchBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: palette.brandFaint,
    borderWidth: 1, borderColor: palette.brand + '40',
    alignItems: 'center', justifyContent: 'center',
  },
  heroBody:   { position: 'absolute', left: sp[6], bottom: sp[8], right: sp[6], gap: sp[1] },
  heroTag:    { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3.5, color: palette.brandLight },
  heroCoachRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3], marginTop: sp[2] },
  heroTextCol: { flex: 1 },
  coachAvatarWrap: {
    width: 56, height: 56, borderRadius: 28,
    borderWidth: 2, borderColor: palette.brand + '99',
    overflow: 'hidden', backgroundColor: palette.surface2, position: 'relative',
    ...elevation.brand,
  },
  coachAvatar: { width: '100%', height: '100%' },
  coachDot: {
    position: 'absolute', right: 1, bottom: 1,
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: palette.positive, borderWidth: 2, borderColor: '#0D0C00',
  },
  heroGreeting: { fontSize: fontSize.md, fontFamily: fontFamily.sansMedium, color: palette.muted },
  heroName:   { fontSize: 34, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1.5, lineHeight: 38 },
  coachNudge: {
    flexDirection: 'row', alignItems: 'center', gap: sp[2], alignSelf: 'flex-start',
    marginTop: sp[3], maxWidth: '100%',
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1, borderColor: palette.brand + '33',
    borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 2,
  },
  coachNudgeName: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.brandLight },
  coachNudgeText: { flexShrink: 1, fontSize: fontSize.xs, color: palette.fg2, fontFamily: fontFamily.sansMedium },
  coachNudgeArrow: { fontSize: fontSize.sm, color: palette.brandLight },
  nodeRow:    { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 2, marginTop: sp[2] },
  nodePulse:  { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.positive },
  nodeLabel:  { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.muted },

  // Stats pill
  statsPill: {
    marginHorizontal: sp[5], marginTop: -sp[2],
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center',
    zIndex: 20,
    ...elevation.md,
  },
  statsDivider: { width: 1, height: 40, backgroundColor: palette.border },

  body: { paddingHorizontal: sp[5], paddingTop: sp[7] },

  section:     { marginBottom: sp[7] },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: sp[3] + 2 },
  sectionLabel:{ fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted, textTransform: 'uppercase' },
  sectionMore: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.brandLight },

  arrow: { fontSize: fontSize.lg, color: palette.brandLight },

  // Continue
  continueCard: {
    borderWidth: 1, borderColor: palette.brand + '30',
    borderRadius: radius.lg, padding: sp[4] + 2,
    flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2,
    backgroundColor: palette.brandFaint,
    overflow: 'hidden',
  },
  continueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.brand, flexShrink: 0 },
  continueText: { flex: 1, gap: 3 },
  continueCategory: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.brandLight },
  continueTitle: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.2 },
  continueLesson: { fontSize: fontSize.xs, color: palette.dim, fontFamily: fontFamily.sans },

  // Start CTA
  startCard: {
    borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.lg, padding: sp[4] + 2,
    flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2,
    backgroundColor: palette.surface1,
  },
  startIconWrap: {
    width: 40, height: 40, borderRadius: radius.md,
    backgroundColor: palette.brandFaint,
    alignItems: 'center', justifyContent: 'center',
    flexShrink: 0,
  },
  startIconGlyph: { fontSize: fontSize.lg, color: palette.brandLight },

  // P2P
  contribCard: {
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.brand + '25',
    borderRadius: radius.lg, padding: sp[4] + 2, gap: sp[2] + 2,
  },
  p2pActivateCard: {
    backgroundColor: 'rgba(196,150,58,0.05)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)',
    borderRadius: radius.lg, padding: sp[4] + 2,
    flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2,
  },
  p2pActivateIconWrap: {
    width: 44, height: 44, borderRadius: radius.md,
    backgroundColor: 'rgba(196,150,58,0.1)',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  p2pActivateIcon: { fontSize: 22, color: palette.brandLight },
  p2pActivateBody: { flex: 1, gap: 4 },
  p2pActivateTitle: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.2 },
  p2pActivateSub:   { fontSize: fontSize.xs, color: palette.muted, lineHeight: 17, fontFamily: fontFamily.sans },
  contribHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contribTier:    { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2.5, color: palette.muted },
  contribPct:     { fontFamily: fontFamily.mono, fontSize: fontSize.h4, color: palette.brandLight, fontWeight: '900' },
  contribTrack:   { height: 3, backgroundColor: palette.border, borderRadius: 2, overflow: 'hidden' },
  contribFill:    { height: '100%', backgroundColor: palette.brand, borderRadius: 2 },
  contribNext:    { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted },
  contribHint:    { fontSize: fontSize.xs, color: palette.muted, lineHeight: 17, fontFamily: fontFamily.sans },

  // Courses
  courseCard: {
    backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.lg, padding: sp[4], flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2,
    marginBottom: sp[2] + 2, overflow: 'hidden',
  },
  courseCardFeatured: { borderColor: palette.brand + '30', backgroundColor: palette.brandFaint, padding: sp[5] },
  courseAccent: { width: 3, height: 44, borderRadius: 2, flexShrink: 0 },
  courseThumb:  { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden', backgroundColor: palette.surface2 },
  courseThumbImg:   { ...StyleSheet.absoluteFillObject },
  courseThumbScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(13,12,0,0.42)' },
  courseThumbText: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBlack, letterSpacing: -0.5 },
  courseBody:   { flex: 1, gap: 3 },
  courseCat:    { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  courseTitle:  { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.3 },
  courseExcerpt:{ fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },

  // Quick grid
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[2] + 2 },
  quickCard: {
    width: '47.5%', height: 128, backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.lg, overflow: 'hidden', position: 'relative',
  },
  // Fond illustré semi-transparent (motif or/noir) + scrim sombre pour garder le texte lisible.
  quickBg:      { ...StyleSheet.absoluteFillObject, opacity: 0.28, zIndex: 0 },
  quickBgScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(13,12,0,0.45)', zIndex: 1 },
  // Contenu ancré EN BAS, en position ABSOLUE + zIndex/elevation → toujours AU-DESSUS de
  // l'illustration (le flex:1 laissait le contenu passer sous l'Image sur Android).
  quickCardInner: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    padding: sp[4], gap: 2, zIndex: 2, elevation: 4,
  },
  quickIconWrap:  { width: 36, height: 36, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', marginBottom: sp[1] },
  quickLabel: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.3 },
  quickSub:   { fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },
})
