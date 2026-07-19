import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet,
  RefreshControl, FlatList, Image,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { db, api } from '../../lib/api-client'
import Screen from '../../components/ui/Screen'
import { palette, sp, radius, fontSize, fontFamily, elevation, minTouch } from '../../lib/design'
import { useContribution } from '../../lib/useContribution'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'
import Skeleton from '../../components/SkeletonLoader'
import PremiumCTA from '../../components/PremiumCTA'
import DailyChallenges from '../../components/DailyChallenges'
import LearningPath, { type PathSection } from '../../components/LearningPath'
import Icon, { type IconName } from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'
import { memberRank } from '../../lib/memberRank'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { offlineAudioCount } from '../../lib/offlineSync'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'
import { parseServerDate } from '../../lib/resume'

type Stats = {
  coursesStarted: number
  lessonsCompleted: number
  episodesDownloaded: number
  totalCourses: number
  totalLessons: number
  totalPodcasts: number
}

// Point de reprise servi par le serveur (`GET /api/progress/resume`) : la leçon
// où l'apprenant s'est arrêté — celle laissée à mi-chemin, sinon la SUIVANTE.
// Avant, on rouvrait la dernière leçon TERMINÉE (déduite côté client), ce qui
// renvoyait l'apprenant sur du déjà-lu et se perdait au changement d'appareil.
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

// Fonds illustrés (or/noir, ligne fine) des cartes d'accès rapide — un par destination,
// posé en semi-transparent derrière un scrim sombre.
//
// Contrainte de FORME, pas juste de contenu : la tuile fait ~150×140pt et le fond est en
// `resizeMode="cover"` → une illustration à SUJET CENTRÉ (un livre, un sac) se fait rogner
// et disparaît. Chaque fond doit donc être un MOTIF ALLOVER (petits motifs répartis bord à
// bord), lisible quel que soit le recadrage. `scripts/test-quick-tiles-layout.mjs` vérifie
// qu'aucune tuile ne reste sans fond.
const QUICK_BG = {
  cours:      require('../../assets/nav/bg_cours.jpg'),
  podcasts:   require('../../assets/nav/bg_podcasts.jpg'),
  coaching:   require('../../assets/nav/bg_coaching.jpg'),
  communaute: require('../../assets/nav/bg_communaute.jpg'),
  boutique:   require('../../assets/nav/bg_boutique.jpg'),
  blog:       require('../../assets/nav/bg_blog.jpg'),
  ressources: require('../../assets/nav/bg_ressources.jpg'),
  evenements: require('../../assets/nav/bg_evenements.jpg'),
} as const

// Zone tactile ≥44px (cible mini) pour les petits boutons du hero (rang, recherche).
const HIT = { top: 8, right: 8, bottom: 8, left: 8 } as const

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

// Mascotte de marque = LE LOUP (comme l'onboarding et l'écran de série). Le coaching IA a
// été retiré ; c'est le loup qui accueille désormais sur l'accueil et guide vers l'action.
const HOME_WOLF = require('../../assets/mascot/wolf_point.jpg')

function relativeTime(iso: string, t: T): string {
  // SQLite renvoie « 2026-07-09 12:00:00 » (UTC, sans suffixe) : sans le « Z », JS le lit
  // comme une heure LOCALE et l'écart affiché dérive du fuseau (cf. `lib/resume.ts`).
  const ms = parseServerDate(iso)
  if (ms === null) return ''
  // Horloge du téléphone en avance sur le serveur : l'écart est négatif, pas « -240 min ».
  const mins = Math.max(0, Math.floor((Date.now() - ms) / 60000))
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
  const [pathData, setPathData] = useState<{ sections: PathSection[]; progress: Record<string, boolean>; slug: string; title: string } | null>(null)
  const contrib = useContribution()
  const { refresh: refreshContrib } = contrib

  const loadData = useCallback(async () => {
    const { data: authData, error: authErr } = await db.auth.getUser()
    if (authErr || !authData.user) return
    const user = authData.user

    const [profileRes, progressRes, unlocksRes] = await Promise.all([
      db.from('profiles').select('first_name').eq('id', user.id).single(),
      // count only — avoids transferring all rows (grows with usage)
      db.from('lesson_progress').select('lesson_id', { count: 'exact', head: true }).eq('user_id', user.id),
      db.from('unlocks').select('item_id').eq('user_id', user.id).eq('item_type', 'course').limit(500),
    ]).catch(() => [null, null, null] as const)

    if (profileRes?.data?.first_name) setFirstName(profileRes.data.first_name)
    // sinon : pas de repli sur l'identifiant email (laid) — le hero affiche le défaut neutre

    // Compteurs CATALOGUE (parallèles à la tuile COURSES) : le serveur `/api/stats`
    // renvoie déjà `courses`/`lessons`/`podcasts` — on les câble tous, sinon les
    // tuiles Leçons/Épisodes restaient à « — » faute d'être lues.
    let totalCourses = 0
    let totalLessons = 0
    let totalPodcasts = 0
    try {
      const statsData = await api('/api/stats')
      totalCourses = statsData?.courses ?? 0
      totalLessons = statsData?.lessons ?? 0
      totalPodcasts = statsData?.podcasts ?? 0
    } catch {}

    const dlCount = await offlineAudioCount().catch(() => 0)

    setStats({
      coursesStarted: unlocksRes?.data?.length ?? 0,
      lessonsCompleted: progressRes?.data?.length ?? 0,
      episodesDownloaded: dlCount,
      totalCourses,
      totalLessons,
      totalPodcasts,
    })
    refreshContrib()

    try {
      const res = await api('/api/courses/filtered?per_page=3&page=1')
      const data: FeaturedCourse[] = Array.isArray(res) ? res : (res?.courses ?? res?.data ?? [])
      setFeaturedCourses(data.slice(0, 3))
    } catch {}

    // Le catalogue CDN affine le compteur d'épisodes s'il répond ; mais un CDN muet
    // (0 / erreur) ne doit PAS écraser le compteur serveur déjà posé (sinon « — »).
    fetchPodcastCatalog().then(eps => {
      if (eps.length > 0) setStats(prev => prev ? { ...prev, totalPodcasts: eps.length } : prev)
    }).catch(() => {})

    // Un seul appel : le serveur sait déjà quelle leçon reprendre (et à quel %).
    try {
      const r = await api('/api/progress/resume')
      if (r?.lesson_id && r?.course_slug) {
        setLastLesson({
          lessonId: r.lesson_id,
          lessonTitle: r.lesson_title ?? '',
          courseSlug: r.course_slug,
          courseTitle: r.course_title ?? '',
          courseCategory: r.course_category ?? '',
          completedAt: r.last_activity_at ?? '',
        })
      } else {
        setLastLesson(null)
      }
    } catch {}
  }, [refreshContrib])

  // 1re ouverture : joue le tunnel d'engagement (setup.tsx) une seule fois. Non bloquant —
  // `Skip` y pose aussi le flag `mv_setup_done`, donc on n'y renvoie jamais deux fois.
  useEffect(() => {
    let alive = true
    SecureStore.getItemAsync('mv_setup_done')
      .then(v => { if (alive && !v) router.replace('/setup' as any) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    fetchPodcastCatalog().then(eps => {
      setRecentPodcasts((eps as RecentPodcast[]).slice(0, 6))
    }).catch(() => {})
    loadData().finally(() => setLoading(false))
    getStreak().then(setStreak).catch(() => {})
  }, [loadData])

  // CHEMIN de l'accueil (black & gold, façon Duolingo) : charge le cours REPRIS
  // (sections + progression) dans un effet ISOLÉ — n'altère jamais le loader principal.
  useEffect(() => {
    const slug = lastLesson?.courseSlug
    if (!slug) { setPathData(null); return }
    let alive = true
    Promise.all([api(`/api/courses/${slug}`), api('/api/progress').catch(() => [])])
      .then(([course, prog]: any[]) => {
        if (!alive || !course) return
        const sections: PathSection[] = (course.course_sections ?? [])
          .slice().sort((a: any, b: any) => a.sort_order - b.sort_order)
          .map((sec: any) => ({
            id: sec.id,
            title: sec.title,
            lessons: (sec.lessons ?? []).slice().sort((a: any, b: any) => a.sort_order - b.sort_order),
          }))
        const map: Record<string, boolean> = {}
        if (Array.isArray(prog)) prog.forEach((p: any) => { if (p?.lesson_id) map[p.lesson_id] = true })
        setPathData({ sections, progress: map, slug, title: course.title ?? lastLesson?.courseTitle ?? '' })
      })
      .catch(() => {})
    return () => { alive = false }
  }, [lastLesson?.courseSlug])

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
  const coachNudge = lastLesson
    ? `${t.homeContinue} · ${lastLesson.lessonTitle || lastLesson.courseTitle}`
    : t.homeStartFirstCourse
  // « Continuer » = rouvrir la LEÇON de reprise (pas la page du cours) : c'est
  // littéralement l'endroit où l'apprenant s'était arrêté.
  const openResume = useCallback(() => {
    if (!lastLesson) return
    router.push({
      pathname: '/lesson/[id]',
      params: { id: lastLesson.lessonId, courseSlug: lastLesson.courseSlug },
    })
  }, [lastLesson])

  const pushNext = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (lastLesson) openResume()
    else router.push('/(tabs)/courses' as any)
  }, [lastLesson, openResume])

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
              hitSlop={HIT}
            >
              <Icon name={rank.icon} size={13} />
              <Text style={s.rankChipText}>{rank.label}</Text>
            </TouchableOpacity>
            {/* Toujours visible, même à 0 : c'est le SEUL accès à /streak (gel, calendrier,
                mécanique d'habitude). Le gater à streak>0 cachait l'outil d'amorçage au
                nouvel inscrit — celui qui en a le plus besoin (fix 2026-07-17). */}
            <TouchableOpacity
              style={s.streakBadge}
              onPress={() => { Haptics.selectionAsync(); router.push('/streak' as any) }}
              accessibilityRole="button"
              accessibilityLabel={`${streak} ${t.streakLabel}`}
              hitSlop={HIT}
            >
              <Icon name="streak" size={13} />
              <Text style={s.streakVal}>{streak} {t.streakLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.searchBtn}
              onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/search' as any) }}
              accessibilityRole="button"
              accessibilityLabel={t.navSearch}
              hitSlop={HIT}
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
                <Image source={HOME_WOLF} style={s.coachAvatar} />
                <View style={s.coachDot} pointerEvents="none" />
              </TouchableOpacity>
              <View style={s.heroTextCol}>
                <Text style={s.heroGreeting}>{greeting},</Text>
                <Text style={s.heroName} numberOfLines={1}>{firstName || t.homeExplorer}.</Text>
              </View>
            </View>

            <TouchableOpacity style={s.coachNudge} onPress={pushNext} activeOpacity={0.82}>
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
            <StatCard value={stats.totalLessons > 0 ? String(stats.totalLessons) : '—'} label={t.homeStatLessons} icon="book" />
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

          {/* ── Ton chemin (black & gold) / Continue / Start ── */}
          {pathData && pathData.sections.length > 0 ? (
            <Section label={pathData.title || t.homeContinue}>
              <LearningPath
                sections={pathData.sections}
                progress={pathData.progress}
                onNodePress={(id) => { Haptics.selectionAsync(); router.push({ pathname: '/lesson/[id]', params: { id, courseSlug: pathData.slug } }) }}
              />
            </Section>
          ) : lastLesson ? (
            <Section label={t.homeContinue}>
              <TouchableOpacity
                style={s.continueCard}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); openResume() }}
                activeOpacity={0.82}
              >
                <View style={s.continueDot} />
                <View style={s.continueText}>
                  {lastLesson.courseCategory ? (
                    <Text style={s.continueCategory}>{lastLesson.courseCategory.toUpperCase()}</Text>
                  ) : null}
                  <Text style={s.continueTitle} numberOfLines={2}>{lastLesson.courseTitle}</Text>
                  <Text style={s.continueLesson} numberOfLines={1}>
                    {[lastLesson.lessonTitle, relativeTime(lastLesson.completedAt, t)]
                      .filter(Boolean).join(' · ')}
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
                    {/* Vignette de marque, UNIQUE par cours : scène or/noir entièrement dérivée
                        du slug (fini « le même cercle doré » et l'image partagée par catégorie). */}
                    <BrandThumb
                      seedKey={c.slug}
                      category={c.category}
                      label={c.title}
                      style={s.courseThumb}
                    />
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
                  // Identité or/noir : liseré doré de marque (fini bleu/violet/vert/rose),
                  // aligné sur les cartes cours.
                  const accent = palette.brandLight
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
                        {/* Vignette de marque : l'artwork distant hérité (realbizcourses.com,
                            expiré → couvertures d'ebook bleues) est écarté par `brandArtwork()`. */}
                        <BrandThumb
                          seedKey={item.series_title || item.id}
                          category={item.category}
                          artworkUrl={item.artwork_url}
                          label={item.series_title}
                          style={ep.artworkImg}
                        />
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
          {/* Cartes avec FOND ILLUSTRÉ semi-transparent (or/noir, motif allover) qui illustre
              chaque destination — plus AUCUNE carte vide. Coach IA/Boutique/Blog/Ressources/
              Événements y sont exposés (ces onglets ne sont plus dans la nav du bas), donc
              8 tuiles = 4 rangées pleines de 2 : pas de tuile orpheline en fin de grille. */}
          <Section label={t.homeQuickAccess}>
            <View style={s.quickGrid}>
              {([
                // Identité or/noir : TOUTES les icônes en doré (fini bleu/violet). Distinction par
                // le libellé + l'illustration de fond.
                // Coach IA (Marcus Intelligence) : SEUL point d'entrée vers /(tabs)/ai — l'onglet
                // reste hors nav du bas (href: null, règle ≤5 onglets), mais l'écran EST atteignable
                // ici. Placé en tête = différenciateur mis en avant. Icône ✨ (sparkle) = convention IA.
                { label: t.navAI, sub: t.homeAiSub, icon: 'sparkle', route: '/(tabs)/ai', color: palette.brandLight, bg: QUICK_BG.coaching },
                { label: t.navCourses, sub: stats ? `${stats.totalCourses} ${t.navCourses}` : t.coursesLibrary, icon: 'courses', route: '/(tabs)/courses', color: palette.brandLight, bg: QUICK_BG.cours },
                { label: t.navPodcasts, sub: t.homePodcastsSub, icon: 'podcasts', route: '/(tabs)/podcasts', color: palette.brandLight, bg: QUICK_BG.podcasts },
                { label: t.navCommunity, sub: t.homeCommunitySub, icon: 'community', route: '/(tabs)/community', color: palette.brandLight, bg: QUICK_BG.communaute },
                { label: t.shopTitle, sub: t.homeShopSub, icon: 'gems', route: '/shop', color: palette.brandLight, bg: QUICK_BG.boutique },
                { label: t.navBlog, sub: t.homeBlogSub, icon: 'blog', route: '/(tabs)/blog', color: palette.brandLight, bg: QUICK_BG.blog },
                // Ressources & Événements : plus dans la nav du bas → SEUL point d'entrée = ici
                // (sinon routes mortes, atteignables par aucun écran).
                { label: t.navResources, sub: t.homeResourcesSub, icon: 'resources', route: '/(tabs)/resources', color: palette.brandLight, bg: QUICK_BG.ressources },
                { label: t.navEvents, sub: t.homeEventsSub, icon: 'events', route: '/(tabs)/events', color: palette.brandLight, bg: QUICK_BG.evenements },
                // NB : le Coach IA est désormais atteignable (tuile en tête) ; la Ligue reste
                // masquée (cul-de-sac tant que l'audience ne justifie pas un classement).
              ] as const).map(item => (
                <TouchableOpacity
                  key={item.label}
                  style={s.quickCard}
                  onPress={() => { Haptics.selectionAsync(); router.push(item.route as any) }}
                  activeOpacity={0.8}
                >
                  <Image source={item.bg} style={s.quickBg} resizeMode="cover" pointerEvents="none" />
                  <View style={s.quickBgScrim} pointerEvents="none" />
                  <View style={s.quickCardInner}>
                    <View style={[s.quickIconWrap, { backgroundColor: item.color + '20' }]}>
                      <Icon name={item.icon} size={20} color={item.color} />
                    </View>
                    {/* Le texte suit l'échelle de police système (accessibilité) mais plafonnée :
                        au-delà, un mot insécable ne tient plus dans une demi-largeur d'écran, quel
                        que soit le layout. Le titre peut en plus rétrécir jusqu'à 85 % plutôt que
                        d'être coupé en « Communaut… ». `scripts/test-quick-tiles-layout.mjs`
                        vérifie que chaque libellé de chaque langue tient dans ces bornes. */}
                    <Text style={s.quickLabel} numberOfLines={2} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit minimumFontScale={0.85}>{item.label}</Text>
                    <Text style={s.quickSub} numberOfLines={2} maxFontSizeMultiplier={1.15}>{item.sub}</Text>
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
  courseThumb:  { width: 44, height: 44, borderRadius: radius.sm, flexShrink: 0 },
  courseBody:   { flex: 1, gap: 3 },
  courseCat:    { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2 },
  courseTitle:  { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.3 },
  courseExcerpt:{ fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },

  // Quick grid
  // `alignItems: stretch` (défaut) + hauteur NON figée → toutes les tuiles d'une même
  // rangée adoptent la hauteur de la plus haute : rangées régulières sans rien rogner.
  // `alignContent: 'flex-start'` : sans lui, les LIGNES d'une grille `flexWrap` absorbent
  // toute la hauteur disponible du parent au lieu de se serrer sur leur contenu.
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[2] + 2, alignContent: 'flex-start' },
  quickCard: {
    // Fond QUASI NOIR (et non surface1, gris bleuté) : le motif doré du fond illustré n'a de
    // contraste que sur du noir. Filet doré très dilué au lieu du liseré blanc.
    // `alignSelf: 'flex-start'` = la tuile se dimensionne sur SON contenu et ne se laisse plus
    // étirer par la ligne. MESURÉ sur appareil le 18/07 : sans lui, les tuiles sortaient à
    // 441 px et 812 px de haut (pour ~144 dp de contenu) — c'est ÇA que Marvin voyait comme
    // « cards trop grandes », pas la valeur de minHeight (la baisser de 128 à 96 n'avait donc
    // rien changé : le levier n'était pas là).
    width: '47.5%', minHeight: 96, alignSelf: 'flex-start', backgroundColor: palette.bg,
    borderWidth: 1, borderColor: palette.brandDim + '4D',
    borderRadius: radius.lg, overflow: 'hidden', position: 'relative',
    justifyContent: 'flex-end',
  },
  // Fond illustré + scrim sombre pour garder le texte lisible.
  // Réglage : 0.28 d'opacité SOUS un scrim à 0.45 ne laissait passer que ~15 % du motif —
  // les tuiles paraissaient vides (seule Communauté, motif assez dense, survivait). On monte
  // le motif et on allège le scrim : c'est l'asset lui-même qui s'éteint vers le bas (dégradé
  // cuit par `scripts/make-nav-backgrounds.py`, faute de LinearGradient ici), donc le scrim
  // plat n'a plus à être opaque pour protéger le texte.
  // Valeurs mesurées à ce réglage : contraste titre ≥ 10.7, sous-titre ≥ 3.5 (pire pixel).
  // ⚠️ 19/07 — ce commentaire disait vrai et l'écran restait NOIR : on avait mesuré la
  // lisibilité du TEXTE (qui pousse à tout assombrir) sans jamais mesurer la visibilité du
  // MOTIF. Les deux tirent en sens inverse. `scripts/nav_bg_metrics.py` les mesure ensemble
  // sur le PIXEL FINAL (image → opacity → scrim → carte) : à 0.62/0.30, les 8 tuiles
  // sortaient entre 12.5 et 16.7/255 sur un fond à 6 — du noir sur du noir. Le scrim n'a
  // d'ailleurs plus rien à protéger : l'extinction du bas est CUITE dans l'asset. On le
  // ramène donc à un simple voile d'unification et on laisse passer le motif.
  // Positionnement ÉCRIT EN DUR (plus de spread `...StyleSheet.absoluteFillObject`).
  // MESURÉ sur appareil le 18/07 : la tuile sortait à 163×230 dp et ne contenait QUE
  // l'ImageView (229 dp) — or 230 dp = 163 dp ÷ 0,71, soit exactement le RATIO de l'image.
  // Autrement dit le fond n'était pas hors-flux : il dictait la hauteur de la carte. C'est
  // la vraie cause des « cards trop grandes » (ni minHeight, ni alignSelf, ni alignContent —
  // mes trois hypothèses précédentes, toutes fausses, mesures à l'appui).
  quickBg:      { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.88, zIndex: 0 },
  quickBgScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5,6,9,0.1)', zIndex: 1 },
  // Contenu dans le FLUX (plus d'`absolute`) : il dicte la hauteur de la tuile, donc un
  // sous-titre qui passe sur deux lignes pousse la carte au lieu de rogner l'icône et le
  // titre par le haut. `zIndex: 2` suffit à le poser au-dessus de l'illustration ; surtout
  // PAS d'`elevation`, qui sur Android fait échapper le texte à l'`overflow: hidden` du
  // parent et le laisse déborder sur la tuile voisine.
  quickCardInner: { padding: sp[2] + 2, gap: 1, zIndex: 2 },
  quickIconWrap:  { width: 30, height: 30, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', marginBottom: sp[1] },
  // Pas de `lineHeight` explicite sur le titre : combiné à `adjustsFontSizeToFit`, iOS garde
  // la hauteur de ligne d'origine et rogne le texte rétréci.
  quickLabel: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.3 },
  quickSub:   { fontSize: fontSize.caption, lineHeight: 16, color: palette.muted, fontFamily: fontFamily.sans },
})
