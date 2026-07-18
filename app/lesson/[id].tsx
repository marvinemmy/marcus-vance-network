import { useEffect, useState, useRef, useMemo, useCallback } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Linking,
  Image,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { db, quizzesApi, api } from '../../lib/api-client'
import { useFederated } from '../../lib/useFederated'
import { recordLessonToday, recordQuizPassToday } from '../../lib/analytics'
import type { EngagementEvent } from '../../lib/useFederated'
import { palette, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative, info: palette.info,
}
import { useLang } from '../../lib/LanguageContext'
import EmptyState from '../../components/EmptyState'
import LoadingScreen from '../../components/LoadingScreen'
import StarRating from '../../components/StarRating'
import RewardOverlay from '../../components/RewardOverlay'
import { htmlToMarkdown } from '../../lib/html'
import { clampPct, restoreScrollY, scrollPct } from '../../lib/resume'

type Lesson = {
  id: string
  title: string
  content: string | null
  lesson_type: string | null
  sort_order: number
  quiz_count?: number
}

type Quiz = {
  id: string
  question: string
  options: string[]
  correct_index: number
  explanation: string
  sort_order: number
}

type QuizResult = {
  question: string
  options: string[]
  correct_index: number
  chosen_index: number
  is_correct: boolean
  explanation: string
}

type QuizPhase = 'loading' | 'idle' | 'answering' | 'submitted' | 'passed'

type Block =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'numbered'; text: string; num: number }
  | { type: 'divider' }
  | { type: 'blockquote'; text: string }
  | { type: 'video'; url: string; videoId: string }
  | { type: 'paragraph'; segments: Segment[] }

const YT_RE = /https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/i

function extractVideoId(url: string): string | null {
  const m = YT_RE.exec(url)
  return m ? m[1] : null
}

function estimateReadTime(text: string): number {
  return Math.max(1, Math.ceil(text.trim().split(/\s+/).length / 200))
}

type Segment = { text: string; bold?: boolean; italic?: boolean; code?: boolean; url?: string }

function parseInline(raw: string): Segment[] {
  const segs: Segment[] = []
  let remaining = raw
  const re = /(\[(.+?)\]\((.+?)\)|\*\*(.+?)\*\*|_(.+?)_|`(.+?)`)/
  while (remaining.length > 0) {
    const m = re.exec(remaining)
    if (!m) { segs.push({ text: remaining }); break }
    if (m.index > 0) segs.push({ text: remaining.slice(0, m.index) })
    if (m[2] && m[3]) segs.push({ text: m[2], url: m[3] })
    else if (m[4]) segs.push({ text: m[4], bold: true })
    else if (m[5]) segs.push({ text: m[5], italic: true })
    else if (m[6]) segs.push({ text: m[6], code: true })
    remaining = remaining.slice(m.index + m[0].length)
  }
  return segs
}

function parseMarkdown(raw: string): Block[] {
  const lines = raw.split('\n')
  const blocks: Block[] = []
  let numberedCount = 0
  for (const line of lines) {
    const t = line.trim()
    if (!t) { numberedCount = 0; continue }
    if (/^### /.test(t))     blocks.push({ type: 'h3', text: t.replace(/^### /, '') })
    else if (/^## /.test(t)) blocks.push({ type: 'h2', text: t.replace(/^## /, '') })
    else if (/^# /.test(t))  blocks.push({ type: 'h1', text: t.replace(/^# /, '') })
    else if (/^---+$/.test(t)) blocks.push({ type: 'divider' })
    else if (/^> /.test(t))  blocks.push({ type: 'blockquote', text: t.replace(/^> /, '') })
    else if (/^[-*•] /.test(t)) blocks.push({ type: 'bullet', text: t.replace(/^[-*•] /, '') })
    else if (/^\d+\. /.test(t)) {
      numberedCount++
      blocks.push({ type: 'numbered', text: t.replace(/^\d+\. /, ''), num: numberedCount })
    } else {
      const vidId = extractVideoId(t)
      if (vidId) blocks.push({ type: 'video', url: t.replace(/^\[VIDEO\]\(|\)$/g, ''), videoId: vidId })
      else blocks.push({ type: 'paragraph', segments: parseInline(t) })
    }
  }
  return blocks
}

function RichText({ segments }: { segments: Segment[] }) {
  return (
    <Text style={r.para}>
      {segments.map((seg, i) => {
        if (seg.url) return <Text key={i} style={r.link} onPress={() => Linking.openURL(seg.url!).catch(() => {})}>{seg.text}</Text>
        return <Text key={i} style={[seg.bold ? r.bold : undefined, seg.italic ? r.italic : undefined, seg.code ? r.code : undefined]}>{seg.text}</Text>
      })}
    </Text>
  )
}

// Un quiz est EXPLOITABLE si l'utilisateur peut réellement y répondre : `options`
// est un tableau d'au moins 2 choix non vides. La CORRECTION est faite CÔTÉ SERVEUR
// (/quiz-attempt) : l'endpoint GET /quizzes strippe VOLONTAIREMENT `correct_index`
// pour ne jamais exposer la bonne réponse. Donc NE PAS exiger `correct_index` ici —
// sinon TOUT quiz serait jugé inutilisable (correct_index toujours undefined côté
// client) → quiz jamais affiché + leçon complétable sans quiz + certificat sans réussite.
// Un quiz malformé (options absentes/vides, < 2 choix) est traité comme « pas de quiz ».
function isUsableQuiz(q: Quiz): boolean {
  if (!q || !Array.isArray(q.options)) return false
  const realOptions = q.options.filter(o => typeof o === 'string' && o.trim().length > 0)
  return realOptions.length >= 2
}

function guessCategory(slug?: string, title?: string): EngagementEvent['category'] {
  const text = `${slug ?? ''} ${title ?? ''}`.toLowerCase()
  if (text.includes('market'))                              return 'marketing'
  if (text.includes('funnel') || text.includes('tunnel'))  return 'funnels'
  if (text.includes('content') || text.includes('contenu')) return 'content'
  if (text.includes('mindset') || text.includes('mental')) return 'mindset'
  if (text.includes('podcast'))                            return 'podcasts'
  return 'business'
}

export default function LessonScreen() {
  const { id, courseSlug } = useLocalSearchParams<{ id: string; courseSlug?: string }>()
  const { t } = useLang()
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [loading, setLoading] = useState(true)
  const [completed, setCompleted] = useState(false)
  const [rewardVisible, setRewardVisible] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [nextLesson, setNextLesson] = useState<{ id: string; title: string } | null>(null)
  // Position dans le cours (« Leçon 3/8 ») + navigation libre prev/next.
  const [lessonNav, setLessonNav] = useState<{
    index: number; total: number
    prev: { id: string; title: string } | null
    next: { id: string; title: string } | null
  }>({ index: -1, total: 0, prev: null, next: null })

  // FedAvg : signaux d'engagement après quiz réussi
  const [nodeUuid, setNodeUuid] = useState<string | null>(null)
  useEffect(() => {
    SecureStore.getItemAsync('mvn_node_uuid').then(u => setNodeUuid(u)).catch(() => {})
  }, [])
  const { trackEngagement } = useFederated(nodeUuid)
  const activityFiredRef = useRef(false)  // garde anti-farm : XP/badges une seule fois par leçon
  const celebScale = useRef(new Animated.Value(1)).current
  const celebOpacity = useRef(new Animated.Value(0)).current

  // Quiz state
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [quizPhase, setQuizPhase] = useState<QuizPhase>('loading')
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [results, setResults] = useState<QuizResult[]>([])
  const [quizScore, setQuizScore] = useState<number>(0)
  const [submitting, setSubmitting] = useState(false)
  const [attemptCount, setAttemptCount] = useState(0)
  const [showHints, setShowHints] = useState(false)
  const scrollRef = useRef<ScrollView>(null)

  // ── Reprise : « où je m'étais arrêté » DANS la leçon ────────────────────────
  // Persisté côté serveur (POST /api/progress/position) et non en local : sinon
  // la reprise se perd à la réinstallation et ne suit pas d'un appareil à l'autre.
  const posPctRef = useRef(0)          // avancement courant, mis à jour au scroll
  const savedPctRef = useRef(0)        // avancement restauré au chargement
  const restoredRef = useRef(false)
  const scrollBox = useRef({ content: 0, layout: 0 })

  const savePosition = useCallback((pct: number) => {
    const p = clampPct(pct)
    api('/api/progress/position', {
      method: 'POST',
      body: JSON.stringify({ lesson_id: id, position_pct: p }),
    }).catch(() => {})
  }, [id])

  useEffect(() => {
    if (!id) return
    restoredRef.current = false
    posPctRef.current = 0
    savedPctRef.current = 0
    let alive = true
    api(`/api/progress/position/${id}`)
      .then((r: any) => { if (alive) savedPctRef.current = r?.position_pct ?? 0 })
      .catch(() => {})
      // Ouvrir la leçon suffit à en faire le point de reprise (updated_at),
      // sans écraser le pourcentage déjà atteint.
      .finally(() => { if (alive) savePosition(savedPctRef.current) })
    return () => {
      alive = false
      if (posPctRef.current > 0) savePosition(posPctRef.current)
    }
  }, [id, savePosition])

  const tryRestoreScroll = useCallback(() => {
    const { content, layout } = scrollBox.current
    if (restoredRef.current || !content || !layout) return
    restoredRef.current = true
    // `null` = contenu tenant dans l'écran, ou reprise quasi au début : rien à restaurer.
    const y = restoreScrollY(savedPctRef.current, { contentH: content, layoutH: layout })
    if (y === null) return
    setTimeout(() => scrollRef.current?.scrollTo({ y, animated: false }), 60)
  }, [])

  const onScroll = useCallback((e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    scrollBox.current = { content: contentSize.height, layout: layoutMeasurement.height }
    posPctRef.current = scrollPct({
      offsetY: contentOffset.y,
      contentH: contentSize.height,
      layoutH: layoutMeasurement.height,
    })
  }, [])

  const onScrollSettled = useCallback(() => savePosition(posPctRef.current), [savePosition])

  // Rating state
  const [lessonRating, setLessonRating] = useState<number>(0)
  const [ratingSubmitted, setRatingSubmitted] = useState(false)

  useEffect(() => {
    setAttemptCount(0)
    setShowHints(false)
  }, [id])

  useEffect(() => {
    async function load() {
      try {
      const [lessonData, { data: { user } }] = await Promise.all([
        api(`/api/lessons/${id}`),
        db.auth.getUser(),
      ])
      setLesson(lessonData)

      if (user) {
        setUserId(user.id)
        // Check progress from server
        let done = false
        try {
          const progressList = await api('/api/progress')
          done = Array.isArray(progressList) && progressList.some((p: any) => p.lesson_id === id)
          setCompleted(done)
          // Déjà terminée au chargement → ne pas re-créditer d'XP (anti-farm).
          if (done) activityFiredRef.current = true
        } catch {}

        // Load quizzes
        try {
          const qRes = await quizzesApi.getForLesson(id)
          setQuizzes(qRes.quizzes ?? [])
          if (qRes.quizzes?.length) {
            if (done || (qRes.best_score != null && qRes.best_score === 100)) {
              setQuizPhase('passed')
              if (qRes.best_score != null) setQuizScore(qRes.best_score)
            } else {
              setQuizPhase('idle')
            }
          } else {
            setQuizPhase('idle')
          }
        } catch {
          setQuizPhase('idle')
        }

        if (courseSlug && lessonData) {
          try {
            const courseData = await api(`/api/courses/${encodeURIComponent(courseSlug)}`)
            const sections: any[] = courseData.course_sections ?? []
            const allLessons: any[] = []
            for (const sec of [...sections].sort((a: any, b: any) => a.sort_order - b.sort_order)) {
              allLessons.push(...[...(sec.lessons ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order))
            }
            const idx = allLessons.findIndex((l: any) => l.id === id)
            if (idx !== -1) {
              const prev = idx > 0 ? { id: allLessons[idx - 1].id, title: allLessons[idx - 1].title } : null
              const next = idx < allLessons.length - 1 ? { id: allLessons[idx + 1].id, title: allLessons[idx + 1].title } : null
              setLessonNav({ index: idx, total: allLessons.length, prev, next })
              if (next) setNextLesson(next)
            }
          } catch {}
        }
      } else {
        setQuizPhase('idle')
      }
      } catch {
        // Réseau/404/timeout : on SORT du spinner (sinon chargement infini — bug
        // bloquant). L'écran « leçon introuvable » ou l'état vide prend le relais.
        setQuizPhase('idle')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id, courseSlug])

  // Hook activité serveur (live en prod) : crédite +10 XP, met à jour le streak et
  // vérifie les badges. Garde anti-farm : une seule fois par leçon (ref). Si un badge
  // est débloqué, on le célèbre. Échec réseau silencieux (le reste de la leçon marche).
  async function fireActivity() {
    if (activityFiredRef.current) return
    activityFiredRef.current = true
    try {
      const res = await api('/api/activity/lesson-complete', { method: 'POST' })
      const badges = res?.new_badges
      if (Array.isArray(badges) && badges.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert('🎖️ ' + t.badgeUnlockedTitle, t.badgeUnlockedMsg)
      }
    } catch {}
  }

  async function markComplete() {
    if (!userId || !lesson) return
    setCompleted(true)
    fireActivity()
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setRewardVisible(true)
    recordLessonToday(lesson.id) // dédup anti-farm : 1 fois/leçon/jour
    celebOpacity.setValue(1)
    Animated.sequence([
      Animated.spring(celebScale, { toValue: 1.15, useNativeDriver: true, tension: 200, friction: 6 }),
      Animated.spring(celebScale, { toValue: 1, useNativeDriver: true, tension: 100, friction: 8 }),
      Animated.timing(celebOpacity, { toValue: 0, duration: 600, delay: 800, useNativeDriver: true }),
    ]).start()
    try { await api('/api/progress', { method: 'POST', body: JSON.stringify({ lesson_id: lesson.id }) }) } catch {}
  }

  async function toggleComplete() {
    if (!userId || !lesson) return
    // Bloque UNIQUEMENT sur un quiz valide non réussi. Un quiz malformé
    // (isUsableQuiz=false) ne verrouille pas la leçon.
    if (quizzes.length > 0 && quizzes.every(isUsableQuiz) && quizPhase !== 'passed') return
    const next = !completed
    setCompleted(next)
    if (next) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setRewardVisible(true)
      recordLessonToday(lesson.id) // dédup anti-farm : 1 fois/leçon/jour
      fireActivity()
      celebOpacity.setValue(1)
      Animated.sequence([
        Animated.spring(celebScale, { toValue: 1.15, useNativeDriver: true, tension: 200, friction: 6 }),
        Animated.spring(celebScale, { toValue: 1, useNativeDriver: true, tension: 100, friction: 8 }),
        Animated.timing(celebOpacity, { toValue: 0, duration: 600, delay: 800, useNativeDriver: true }),
      ]).start()
      try { await api('/api/progress', { method: 'POST', body: JSON.stringify({ lesson_id: lesson.id }) }) } catch {}
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      try { await api('/api/progress/delete', { method: 'POST', body: JSON.stringify({ lesson_id: lesson.id }) }) } catch {}
    }
  }

  async function submitQuiz() {
    if (quizzes.some(q => selected[q.id] === undefined)) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      return
    }
    setSubmitting(true)
    try {
      // Server expects ordered array of chosen indices, not a dict keyed by quiz id
      const orderedAnswers = quizzes.map(q => selected[q.id])
      const res = await quizzesApi.submitAttempt(id, orderedAnswers)
      // submitAttempt renvoie { ok:false, message } sur échec réseau/serveur. On NE
      // le traite PAS comme un quiz « échoué 0% » : on garde la phase de réponse et
      // on affiche une bannière réseau — l'utilisateur peut réessayer sans perdre ses
      // réponses.
      if (res && res.ok === false) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        Alert.alert(t.error, res.message || t.offlineBanner)
        return
      }
      setResults(res.details ?? [])
      setQuizScore(res.score ?? 0)
      if (res.passed) {
        setQuizPhase('passed')
        await markComplete()
        recordQuizPassToday(res.score ?? 0, id) // dédup anti-farm : 1 fois/leçon/jour
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        // Signaler l'engagement au réseau fédéré
        const firstQ = quizzes[0]
        // correct_index n'est PAS côté client (strippé par l'API) — on prend la bonne
        // réponse renvoyée par le serveur dans res.details, sinon repli sur le titre.
        const firstCorrect = res.details?.[0]?.correct_index
        trackEngagement({
          category: guessCategory(courseSlug, lesson?.title),
          score:    (res.score ?? 0) / 100,
          input:    firstQ?.question ?? lesson?.title ?? '',
          output:   (firstQ && typeof firstCorrect === 'number' ? firstQ.options[firstCorrect] : undefined) ?? lesson?.title ?? '',
        })
      } else {
        setQuizPhase('submitted')
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch {
      setQuizPhase('submitted')
    } finally {
      setSubmitting(false)
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 200)
    }
  }

  function retryQuiz() {
    setSelected({})
    setResults([])
    setQuizPhase('answering')
    const next = attemptCount + 1
    setAttemptCount(next)
    if (next >= 2) setShowHints(true)
  }

  async function submitLessonRating(rating: number) {
    const prev = lessonRating
    setLessonRating(rating)
    Haptics.selectionAsync()
    try {
      await api('/api/lessons/rate', {
        method: 'POST',
        body: JSON.stringify({ lesson_id: id, rating }),
      })
      setRatingSubmitted(true)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      // 409 = déjà noté : on considère la note prise en compte (pas d'échec silencieux).
      const status = e?.status ?? e?.response?.status
      const msg = String(e?.message ?? '')
      if (status === 409 || msg.includes('409') || /already|déjà/i.test(msg)) {
        setRatingSubmitted(true)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      } else {
        setLessonRating(prev)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    }
  }

  const { blocks, readTime } = useMemo(() => {
    const rawContent = lesson?.content ?? ''
    const isHtml = /<[a-z][\s\S]*>/i.test(rawContent)
    const normalizedContent = isHtml ? htmlToMarkdown(rawContent) : rawContent
    return {
      blocks: normalizedContent ? parseMarkdown(normalizedContent) : [],
      readTime: normalizedContent ? estimateReadTime(normalizedContent) : 0,
    }
  }, [lesson?.content])

  if (loading) {
    // Plus de spinner NU : un indicateur muet lit « figé » pour un nouvel utilisateur qui
    // ouvre sa (première) leçon. Le libellé transforme l'attente en feedback explicite.
    return (
      <Screen edges={['top', 'bottom']} header={<ScreenHeader onBack={() => router.back()} />}>
        <LoadingScreen message={t.lessonPreparing} marginTop={60} />
      </Screen>
    )
  }

  if (!lesson) {
    return (
      <Screen edges={['top', 'bottom']} header={<ScreenHeader onBack={() => router.back()} />}>
        <EmptyState icon="📄" title={t.lessonNotFound} subtitle={t.lessonNotFoundSub} variant="empty" />
      </Screen>
    )
  }

  const hasVideo = blocks.some(b => b.type === 'video')
  const hasQuizzes = quizzes.length > 0
  // Un quiz est « valide » seulement si TOUS ses items sont exploitables : s'il y a
  // un seul item malformé, le 100% requis pour réussir est inatteignable → on ne
  // bloque pas la leçon, on montre un état « quiz indisponible » honnête et on
  // autorise « Marquer terminé ».
  const hasValidQuiz = hasQuizzes && quizzes.every(isUsableQuiz)
  const quizUnusable = hasQuizzes && !hasValidQuiz
  const quizBlocked = hasValidQuiz && quizPhase !== 'passed'
  const allAnswered = quizzes.every(q => selected[q.id] !== undefined)

  return (
    <Screen
      edges={['top', 'bottom']}
      header={
        <ScreenHeader
          onBack={() => router.back()}
          right={
            <Animated.View style={{ transform: [{ scale: celebScale }] }}>
              {quizBlocked ? (
                <View style={[s.doneBtn, { opacity: 0.4 }]}>
                  <Text style={s.doneBtnText}>{t.quizRequired}</Text>
                </View>
              ) : (
                <TouchableOpacity style={[s.doneBtn, completed && s.doneBtnActive]} onPress={toggleComplete}>
                  <Text style={[s.doneBtnText, completed && s.doneBtnTextActive]}>
                    {completed ? `✓ ${t.done}` : t.quizMarkComplete}
                  </Text>
                </TouchableOpacity>
              )}
            </Animated.View>
          }
        />
      }
    >

      {(() => {
        const isCourseComplete = lessonNav.total > 0 && lessonNav.index + 1 >= lessonNav.total
        return (
          <RewardOverlay
            visible={rewardVisible}
            variant={isCourseComplete ? 'course' : 'lesson'}
            kind={isCourseComplete ? 'badge' : 'lesson'}
            title={isCourseComplete ? t.courseCompleted : t.rewardLessonTitle}
            scoreLabel={t.quizScore}
            score={quizScore}
            buttonLabel={isCourseComplete ? t.viewCertificate : (nextLesson ? t.quizNextLesson : t.done)}
            onDismiss={() => {
              setRewardVisible(false)
              if (isCourseComplete && courseSlug) {
                // Fin de cours → certificat (boucle virale : partage → trafic).
                router.push({ pathname: '/certificate/[slug]', params: { slug: courseSlug } })
              } else if (nextLesson) {
                // Sinon, enchaîne sur la leçon suivante.
                router.replace({ pathname: '/lesson/[id]', params: { id: nextLesson.id, courseSlug: courseSlug ?? '' } })
              }
            }}
          />
        )
      })()}

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[s.scroll, blocks.length === 0 && s.scrollGrow]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={onScroll}
        onScrollEndDrag={onScrollSettled}
        onMomentumScrollEnd={onScrollSettled}
        onLayout={e => { scrollBox.current.layout = e.nativeEvent.layout.height; tryRestoreScroll() }}
        onContentSizeChange={(_w, h) => { scrollBox.current.content = h; tryRestoreScroll() }}
      >
        {/* Hero */}
        <View style={s.hero}>
          {lessonNav.total > 0 && (
            <View style={s.progressWrap}>
              <View style={s.progressTrack}>
                <View style={[s.progressFill, { width: `${Math.round(((lessonNav.index + 1) / lessonNav.total) * 100)}%` }]} />
              </View>
              <Text style={s.progressText}>{lessonNav.index + 1} / {lessonNav.total}</Text>
            </View>
          )}
          <Text style={s.title}>{lesson.title}</Text>
          <View style={s.metaRow}>
            {hasVideo && <View style={[s.metaChip, s.videoChip]}><Text style={[s.metaChipText, s.videoChipText]}>▶ {t.lessonVideo}</Text></View>}
            {lesson.content && <View style={s.metaChip}><Text style={s.metaChipText}>{hasVideo ? `📄 ${t.lessonTextVideo}` : `📄 ${t.lessonText}`}</Text></View>}
            {readTime > 0 && <View style={s.metaChip}><Text style={s.metaChipText}>⏱ {readTime} min</Text></View>}
            {hasValidQuiz && (
              <View style={[s.metaChip, s.quizChip]}>
                <Text style={[s.metaChipText, s.quizChipText]}>◈ {quizzes.length} quiz</Text>
              </View>
            )}
          </View>
        </View>

        {/* Content */}
        {blocks.length > 0 ? (
          <View style={s.content}>
            {blocks.map((block, i) => {
              if (block.type === 'h1') return <Text key={i} style={r.h1}>{block.text}</Text>
              if (block.type === 'h2') return <Text key={i} style={r.h2}>{block.text}</Text>
              if (block.type === 'h3') return <Text key={i} style={r.h3}>{block.text}</Text>
              if (block.type === 'divider') return <View key={i} style={r.hr} />
              if (block.type === 'blockquote') return (
                <View key={i} style={r.blockquote}>
                  <Text style={r.blockquoteText}>{block.text}</Text>
                </View>
              )
              if (block.type === 'bullet') return (
                <View key={i} style={r.bulletRow}>
                  <View style={r.bulletDot} />
                  <Text style={r.bulletText}>{block.text}</Text>
                </View>
              )
              if (block.type === 'numbered') return (
                <View key={i} style={r.bulletRow}>
                  <Text style={r.numText}>{block.num}.</Text>
                  <Text style={r.bulletText}>{block.text}</Text>
                </View>
              )
              if (block.type === 'video') return (
                <TouchableOpacity key={i} style={r.videoCard} onPress={() => Linking.openURL(block.url).catch(() => {})} activeOpacity={0.85}>
                  <View style={r.videoThumbWrap}>
                    <Image source={{ uri: `https://img.youtube.com/vi/${block.videoId}/hqdefault.jpg` }} style={r.videoThumb} resizeMode="cover" />
                    <View style={r.videoOverlay}>
                      <View style={r.videoPlayBtn}><Text style={r.videoPlayIcon}>▶</Text></View>
                    </View>
                  </View>
                  <Text style={r.videoLabel}>{t.lessonOpenVideo} →</Text>
                </TouchableOpacity>
              )
              if (block.type === 'paragraph') return <RichText key={i} segments={block.segments} />
              return null
            })}
          </View>
        ) : (
          !hasQuizzes && (
            <View style={s.noContent}>
              <EmptyState icon="📄" title={t.lessonContentSoon} subtitle={t.lessonContentSoonSub} variant="empty" />
            </View>
          )
        )}

        {/* Quiz malformé → état honnête, la leçon reste complétable (pas de verrou à vie) */}
        {quizUnusable && (
          <View style={s.quizSection}>
            <View style={s.quizHeader}>
              <Text style={s.quizHeaderTitle}>◈ {t.quizTitle}</Text>
            </View>
            <View style={s.quizUnavailable}>
              <Text style={s.quizUnavailableEmoji}>⚠️</Text>
              <Text style={s.quizUnavailableTitle}>{t.quizUnavailableTitle}</Text>
              <Text style={s.quizUnavailableSub}>{t.quizUnavailableSub}</Text>
            </View>
          </View>
        )}

        {/* ── QUIZ SECTION ── */}
        {hasValidQuiz && (
          <View style={s.quizSection}>
            <View style={s.quizHeader}>
              <Text style={s.quizHeaderTitle}>◈ {t.quizTitle}</Text>
              <Text style={s.quizHeaderSub}>{t.quizRequired}</Text>
            </View>

            {/* PASSED state */}
            {quizPhase === 'passed' && (
              <View style={s.quizPassed}>
                <Text style={s.quizPassedEmoji}>🎉</Text>
                <Text style={s.quizPassedTitle}>{t.quizPassed}</Text>
                {/* N'affiche le score que s'il est réel (>0) — évite « réussi 0% » quand la
                    leçon est marquée complétée sans score de quiz. */}
                {quizScore > 0 ? <Text style={s.quizPassedScore}>{t.quizScore} : {quizScore}%</Text> : null}
                {/* Rate this lesson */}
                <View style={s.ratingSection}>
                  <Text style={s.ratingLabel}>{t.rateThisLesson}</Text>
                  {ratingSubmitted ? (
                    <>
                      <StarRating rating={lessonRating} size={28} readonly />
                      <Text style={s.ratingThanks}>{t.ratingThanks}</Text>
                    </>
                  ) : (
                    <StarRating rating={lessonRating} onRate={submitLessonRating} size={28} />
                  )}
                </View>
                {/* Refaire le quiz même après réussite */}
                <TouchableOpacity style={[s.retryBtn, { alignSelf: 'stretch' }]} onPress={retryQuiz} activeOpacity={0.85}>
                  <Text style={s.retryBtnText}>{t.quizRetry}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* IDLE or ANSWERING state — show questions */}
            {(quizPhase === 'idle' || quizPhase === 'answering') && (
              <>
                {quizzes.map((quiz, qi) => (
                  <View key={quiz.id} style={s.quizCard}>
                    <Text style={s.quizQ}>
                      <Text style={s.quizQNum}>{qi + 1}. </Text>
                      {quiz.question}
                    </Text>
                    <View style={s.quizOptions}>
                      {(Array.isArray(quiz.options) ? quiz.options : []).map((opt, oi) => {
                        const isSel = selected[quiz.id] === oi
                        return (
                          <TouchableOpacity
                            key={oi}
                            style={[s.optionBtn, isSel && s.optionBtnSelected]}
                            onPress={() => {
                              Haptics.selectionAsync()
                              setSelected(prev => ({ ...prev, [quiz.id]: oi }))
                              if (quizPhase === 'idle') setQuizPhase('answering')
                            }}
                            activeOpacity={0.8}
                          >
                            <View style={[s.optionDot, isSel && s.optionDotSelected]} />
                            <Text style={[s.optionText, isSel && s.optionTextSelected]}>{opt}</Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                    {showHints && (
                      <View style={s.hintBox}>
                        <Text style={s.hintLabel}>💡 {t.lessonHint.replace('{{n}}', String(attemptCount + 1))}</Text>
                        <Text style={s.hintText}>
                          {quiz.explanation || t.lessonHintFallback}
                        </Text>
                      </View>
                    )}
                  </View>
                ))}
                <TouchableOpacity
                  style={[s.submitBtn, (!allAnswered || submitting) && s.submitBtnDisabled]}
                  onPress={submitQuiz}
                  disabled={!allAnswered || submitting}
                  activeOpacity={0.85}
                >
                  {submitting
                    ? <ActivityIndicator color="#0A0A0A" />
                    : <Text style={s.submitBtnText}>{t.quizSubmit}</Text>
                  }
                </TouchableOpacity>
                {!allAnswered && (
                  <Text style={s.submitHint}>
                    {`${Object.keys(selected).length}/${quizzes.length} — ${t.quizRequired}`}
                  </Text>
                )}
              </>
            )}

            {/* SUBMITTED (failed) state */}
            {quizPhase === 'submitted' && (
              <>
                <View style={s.quizFailed}>
                  <Text style={s.quizFailedTitle}>{t.quizFailed} — {quizScore}%</Text>
                  <Text style={s.quizFailedSub}>{t.quizRequired}</Text>
                </View>

                {results.map((res, ri) => (
                  <View key={ri} style={[s.resultCard, res.is_correct ? s.resultCardOk : s.resultCardBad]}>
                    <View style={s.resultHeader}>
                      <Text style={s.resultQText}>{ri + 1}. {res.question}</Text>
                      <Text style={[s.resultIcon, { color: res.is_correct ? '#4ADE80' : '#F87171' }]}>
                        {res.is_correct ? '✓' : '✗'}
                      </Text>
                    </View>

                    {(Array.isArray(res.options) ? res.options : []).map((opt, oi) => {
                      const isCorrect = oi === res.correct_index
                      const isChosen = oi === res.chosen_index
                      let optStyle: any = s.resultOpt
                      let textStyle: any = s.resultOptText
                      if (isCorrect) { optStyle = { ...s.resultOpt, ...s.resultOptCorrect }; textStyle = { ...s.resultOptText, ...s.resultOptTextCorrect } }
                      else if (isChosen && !isCorrect) { optStyle = { ...s.resultOpt, ...s.resultOptWrong }; textStyle = { ...s.resultOptText, ...s.resultOptTextWrong } }
                      return (
                        <View key={oi} style={optStyle}>
                          <Text style={textStyle}>{opt}</Text>
                          {isCorrect && <Text style={s.resultOptMark}>✓</Text>}
                          {isChosen && !isCorrect && <Text style={s.resultOptMark}>✗</Text>}
                        </View>
                      )
                    })}

                    {res.explanation ? (
                      <View style={s.explanationBox}>
                        <Text style={s.explanationLabel}>{t.quizExplanation}</Text>
                        <Text style={s.explanationText}>{res.explanation}</Text>
                      </View>
                    ) : null}
                  </View>
                ))}

                <TouchableOpacity style={s.retryBtn} onPress={retryQuiz} activeOpacity={0.85}>
                  <Text style={s.retryBtnText}>{t.quizRetry}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* Bottom CTAs — présent aussi quand le quiz est malformé (leçon complétable) */}
        {!hasValidQuiz && blocks.length > 0 && (
          <TouchableOpacity
            style={[s.completeCta, completed && s.completeCtaDone]}
            onPress={toggleComplete}
            activeOpacity={0.8}
          >
            <Text style={[s.completeCtaText, completed && s.completeCtaTextDone]}>
              {completed ? `✓ ${t.done}` : t.quizMarkComplete}
            </Text>
          </TouchableOpacity>
        )}

        {/* Next lesson — shown after completion */}
        {(completed || quizPhase === 'passed') && nextLesson && (
          <TouchableOpacity
            style={s.nextLessonBtn}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              router.replace({ pathname: '/lesson/[id]', params: { id: nextLesson.id, courseSlug: courseSlug ?? '' } })
            }}
            activeOpacity={0.85}
          >
            <View style={s.nextLessonInner}>
              <View style={s.nextLessonLeft}>
                <Text style={s.nextLessonLabel}>{t.quizNextLesson.replace(' →', '').toUpperCase()}</Text>
                <Text style={s.nextLessonTitle} numberOfLines={2}>{nextLesson.title}</Text>
              </View>
              <Icon name="next" size={20} color="#0A0A0A" style={s.nextLessonArrow} />
            </View>
          </TouchableOpacity>
        )}

        {/* Navigation libre dans le cours — toujours disponible (surtout : revenir
            à la leçon précédente sans repasser par le détail du cours). */}
        {lessonNav.total > 0 && (lessonNav.prev || lessonNav.next) && (
          <View style={s.lessonNav}>
            <TouchableOpacity
              style={[s.navBtn, !lessonNav.prev && s.navBtnDisabled]}
              disabled={!lessonNav.prev}
              onPress={() => {
                if (!lessonNav.prev) return
                Haptics.selectionAsync()
                router.replace({ pathname: '/lesson/[id]', params: { id: lessonNav.prev.id, courseSlug: courseSlug ?? '' } })
              }}
              activeOpacity={0.8}
            >
              <Text style={[s.navBtnText, !lessonNav.prev && s.navBtnTextDisabled]}>← {t.previous}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.navBtn, !lessonNav.next && s.navBtnDisabled]}
              disabled={!lessonNav.next}
              onPress={() => {
                if (!lessonNav.next) return
                Haptics.selectionAsync()
                router.replace({ pathname: '/lesson/[id]', params: { id: lessonNav.next.id, courseSlug: courseSlug ?? '' } })
              }}
              activeOpacity={0.8}
            >
              <Text style={[s.navBtnText, !lessonNav.next && s.navBtnTextDisabled]}>{t.next} →</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </Screen>
  )
}

const r = StyleSheet.create({
  h1: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, lineHeight: 28, marginTop: 16, marginBottom: 8 },
  h2: { fontSize: 18, fontWeight: '800', color: colors.fg, letterSpacing: -0.3, lineHeight: 24, marginTop: 14, marginBottom: 6 },
  h3: { fontSize: 15, fontWeight: '700', color: colors.fg2, marginTop: 12, marginBottom: 4 },
  para: { fontSize: 15, color: colors.fg2, lineHeight: 26, marginBottom: 4 },
  bold: { fontWeight: '800', color: colors.fg },
  italic: { fontStyle: 'italic', color: colors.fg2 },
  code: { fontFamily: fontFamily.mono, fontSize: 13, color: colors.gold2, backgroundColor: 'rgba(196,150,58,0.08)', paddingHorizontal: 4, borderRadius: 3 },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: 16 },
  link: { color: colors.info, textDecorationLine: 'underline' },
  blockquote: { borderLeftWidth: 3, borderLeftColor: colors.gold, paddingLeft: 14, paddingVertical: 4, backgroundColor: 'rgba(196,150,58,0.05)', borderRadius: 4, marginVertical: 4 },
  blockquoteText: { fontSize: 14, color: colors.fg2, lineHeight: 22, fontStyle: 'italic' },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
  bulletDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold, marginTop: 10, flexShrink: 0 },
  numText: { fontFamily: fontFamily.mono, fontSize: 13, color: colors.gold2, minWidth: 20, marginTop: 5 },
  bulletText: { flex: 1, fontSize: 15, color: colors.fg2, lineHeight: 24 },
  videoCard: { borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.gold3 + '40', backgroundColor: colors.bg2, marginVertical: 8 },
  videoThumbWrap: { position: 'relative', width: '100%', aspectRatio: 16 / 9 },
  videoThumb: { width: '100%', height: '100%', backgroundColor: colors.bg2 },
  videoOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  videoPlayBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  videoPlayIcon: { fontSize: 22, color: '#0A0A0A', marginLeft: 4 },
  videoLabel: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold3, letterSpacing: 1, textAlign: 'center', paddingVertical: 10 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { color: colors.gold2, fontSize: 14 },
  doneBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 7 },
  doneBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  doneBtnText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 0.5, color: colors.muted },
  doneBtnTextActive: { color: colors.gold2 },

  celebOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 99 },
  celebText: { fontSize: 80, opacity: 0.15 },

  scroll: { paddingBottom: 60 },
  scrollGrow: { flexGrow: 1 },
  hero: { padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 14 },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.bg2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2, backgroundColor: colors.gold },
  progressText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 0.5, color: colors.gold2, flexShrink: 0 },
  title: { fontSize: 24, fontWeight: '900', color: colors.fg, letterSpacing: -0.6, lineHeight: 30 },
  metaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  metaChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5 },
  metaChipText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted },
  videoChip: { borderColor: colors.gold3 + '4D', backgroundColor: palette.brandGlow },
  videoChipText: { color: colors.gold3 },
  quizChip: { borderColor: 'rgba(196,150,58,0.3)', backgroundColor: 'rgba(196,150,58,0.07)' },
  quizChipText: { color: colors.gold2 },

  content: { padding: 24, gap: 8 },
  noContent: { flex: 1 },

  // ── QUIZ ──
  quizSection: { margin: 20, gap: 16 },
  quizHeader: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 20, gap: 4 },
  quizHeaderTitle: { fontSize: 16, fontWeight: '900', color: colors.gold2, letterSpacing: -0.3 },
  quizHeaderSub: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted },

  quizPassed: { backgroundColor: 'rgba(74,222,128,0.08)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.25)', borderRadius: 16, padding: 20, alignItems: 'center', gap: 6 },
  quizPassedEmoji: { fontSize: 32 },
  quizPassedTitle: { fontSize: 16, fontWeight: '800', color: '#4ADE80' },
  quizPassedScore: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.muted },
  ratingSection: { marginTop: 14, marginBottom: 10, alignItems: 'center', gap: 12, paddingTop: 16, paddingBottom: 18, borderTopWidth: 1, borderBottomWidth: 1, borderTopColor: 'rgba(74,222,128,0.2)', borderBottomColor: 'rgba(74,222,128,0.2)', width: '100%' },
  ratingLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted },
  ratingThanks: { fontSize: 13, color: '#4ADE80', fontWeight: '600' },

  quizUnavailable: { backgroundColor: 'rgba(196,150,58,0.06)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.22)', borderRadius: 16, padding: 20, alignItems: 'center', gap: 8 },
  quizUnavailableEmoji: { fontSize: 28 },
  quizUnavailableTitle: { fontSize: 15, fontWeight: '800', color: colors.gold2, textAlign: 'center' },
  quizUnavailableSub: { fontSize: 13, color: colors.muted, lineHeight: 19, textAlign: 'center' },

  quizCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 16, gap: 14 },
  quizQ: { fontSize: 15, color: colors.fg, lineHeight: 22, fontWeight: '600' },
  quizQNum: { color: colors.gold2, fontFamily: fontFamily.mono },
  quizOptions: { gap: 8 },
  optionBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: 'transparent' },
  optionBtnSelected: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  optionDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, flexShrink: 0 },
  optionDotSelected: { borderColor: colors.gold, backgroundColor: colors.gold },
  optionText: { flex: 1, fontSize: 14, color: colors.fg2, lineHeight: 20 },
  optionTextSelected: { color: colors.fg, fontWeight: '700' },

  submitBtn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  submitBtnDisabled: { opacity: 0.4 },
  submitBtnText: { fontWeight: '800', fontSize: 15, color: '#0A0A0A' },
  submitHint: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 0.5, color: colors.muted, textAlign: 'center', marginTop: -6 },

  quizFailed: { backgroundColor: 'rgba(239,68,68,0.07)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.2)', borderRadius: 14, padding: 16, gap: 4 },
  quizFailedTitle: { fontSize: 14, fontWeight: '700', color: '#F87171' },
  quizFailedSub: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.muted, letterSpacing: 0.5 },

  resultCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  resultCardOk: { borderColor: 'rgba(74,222,128,0.3)', backgroundColor: 'rgba(74,222,128,0.04)' },
  resultCardBad: { borderColor: 'rgba(239,68,68,0.3)', backgroundColor: 'rgba(239,68,68,0.04)' },
  resultHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  resultQText: { flex: 1, fontSize: 13, color: colors.fg, fontWeight: '600', lineHeight: 19 },
  resultIcon: { fontSize: 16, fontWeight: '900' },
  resultOpt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
  resultOptCorrect: { borderColor: 'rgba(74,222,128,0.4)', backgroundColor: 'rgba(74,222,128,0.08)' },
  resultOptWrong: { borderColor: 'rgba(239,68,68,0.4)', backgroundColor: 'rgba(239,68,68,0.08)' },
  resultOptText: { fontSize: 13, color: colors.dim, flex: 1 },
  resultOptTextCorrect: { color: '#4ADE80', fontWeight: '600' },
  resultOptTextWrong: { color: '#F87171', fontWeight: '600' },
  resultOptMark: { fontSize: 13, fontWeight: '800', marginLeft: 8 },

  explanationBox: { backgroundColor: 'rgba(196,150,58,0.06)', borderRadius: 8, padding: 10, gap: 3 },
  explanationLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.gold2 },
  explanationText: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  hintBox: { backgroundColor: 'rgba(250,204,21,0.06)', borderRadius: 8, padding: 10, gap: 3, borderWidth: 1, borderColor: 'rgba(250,204,21,0.2)' },
  hintLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: '#FACC15' },
  hintText: { fontSize: 12, color: colors.muted, lineHeight: 18, fontStyle: 'italic' },

  retryBtn: { borderWidth: 1, borderColor: colors.gold, borderRadius: 100, paddingVertical: 14, alignItems: 'center' },
  retryBtnText: { color: colors.gold2, fontWeight: '700', fontSize: 14 },

  // Bottom CTAs
  completeCta: { margin: 24, marginBottom: 12, padding: 18, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg1, alignItems: 'center' },
  completeCtaDone: { borderColor: 'rgba(196,150,58,0.3)', backgroundColor: 'rgba(196,150,58,0.06)' },
  completeCtaText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted, textAlign: 'center' },
  completeCtaTextDone: { color: colors.gold2 },
  nextLessonBtn: { marginHorizontal: 24, marginBottom: 32, borderRadius: 16, backgroundColor: colors.gold, overflow: 'hidden' },
  nextLessonInner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 18, gap: 14 },
  nextLessonLeft: { flex: 1 },
  nextLessonLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: '#0A0A0A', opacity: 0.6, marginBottom: 4 },
  nextLessonTitle: { fontSize: 15, fontWeight: '800', color: '#0A0A0A', letterSpacing: -0.3 },
  nextLessonArrow: { fontSize: 20, color: '#0A0A0A', fontWeight: '900' },

  lessonNav: { flexDirection: 'row', gap: 12, marginHorizontal: 24, marginBottom: 32, marginTop: 4 },
  navBtn: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 14, alignItems: 'center', backgroundColor: colors.bg1 },
  navBtnDisabled: { opacity: 0.3 },
  navBtnText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.gold2 },
  navBtnTextDisabled: { color: colors.muted },
})
