import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Animated,
  Share,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { db, api, creditsApi, gemsApi, GEMS_COST } from '../../lib/api-client'
import { useFederated } from '../../lib/useFederated'
import { recordLessonToday } from '../../lib/analytics'
import type { EngagementEvent } from '../../lib/useFederated'
import { palette, radius, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle, onBrand: palette.onBrand,
  success: palette.positive, error: palette.negative, info: palette.info,
}
import { useLang } from '../../lib/LanguageContext'
import StarRating from '../../components/StarRating'
import BrandThumb from '../../components/BrandThumb'
import LearningPath from '../../components/LearningPath'
import RewardOverlay, { type RewardType, type RewardVariant } from '../../components/RewardOverlay'
import { stripHtml, htmlToMarkdown } from '../../lib/html'
// Niveau de difficulté : table + normalisation PARTAGÉES avec `(tabs)/courses.tsx`.
import { levelStyle } from '../../lib/courseLevel'

type Lesson = {
  id: string
  title: string
  sort_order: number
  lesson_type: string | null
  content: string | null
  quiz_count?: number
}

type Section = {
  id: string
  title: string
  sort_order: number
  lessons: Lesson[]
}

type Course = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string
  subcategory?: string | null
  level?: string | null
  avg_rating?: number
  rating_count?: number
  credit_cost?: number
  thumbnail_url?: string | null
  prerequisites?: string | null
  learning_objectives?: string | null
  is_accessible?: boolean
  course_sections: Section[]
}

type Progress = Record<string, boolean>

// Progression INTER-cours : le prochain cours à faire + l'état du parcours (catégorie).
type NextCourse = {
  slug: string
  title: string
  category: string | null
  credit_cost?: number
  thumbnail_icon?: string | null
  thumbnail_color?: string | null
  thumbnail_bg?: string | null
  same_path?: boolean
}
type PathInfo = {
  category: string | null
  total: number
  completed_count: number
  progress_pct: number
  is_path_complete: boolean
  next_course: NextCourse | null
  next_course_overall?: NextCourse | null
}

function mapCourseCategory(raw?: string | null): EngagementEvent['category'] {
  const c = (raw ?? '').toLowerCase()
  if (c.includes('market'))                           return 'marketing'
  if (c.includes('funnel') || c.includes('tunnel'))  return 'funnels'
  if (c.includes('content') || c.includes('contenu')) return 'content'
  if (c.includes('mindset') || c.includes('mental')) return 'mindset'
  if (c.includes('podcast'))                         return 'podcasts'
  return 'business'
}

export default function CourseDetailScreen() {
  const { slug, locked: lockedParam, cost: costParam } = useLocalSearchParams<{ slug: string; locked?: string; cost?: string }>()
  const { t } = useLang()
  const [course, setCourse] = useState<Course | null>(null)
  const [progress, setProgress] = useState<Progress>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  const [userId, setUserId] = useState<string | null>(null)
  const [userRating, setUserRating] = useState<number>(0)
  const [ratingSubmitted, setRatingSubmitted] = useState(false)
  const [reviewText, setReviewText] = useState('')
  const [reviewSubmitted, setReviewSubmitted] = useState(false)
  const [submittingReview, setSubmittingReview] = useState(false)
  const [prevPct, setPrevPct] = useState(0)
  const [showConfetti, setShowConfetti] = useState(false)
  const [pathInfo, setPathInfo] = useState<PathInfo | null>(null)
  // Vue du curriculum : PARCOURS visuel (chemin façon Duolingo, black & gold) par défaut,
  // ou LISTE (accordéon LMS classique) accessible d'un tap — on ne perd aucune fonction.
  const [viewMode, setViewMode] = useState<'path' | 'list'>('path')
  // Cinématique de JALON en cours (unité terminée / cours 100 %), null = aucune.
  type CineState = { type: RewardType; variant: RewardVariant; title: string }
  const [cine, setCine] = useState<CineState | null>(null)
  const cineQueue = useRef<CineState[]>([])
  // Baseline anti-« célébration d'un jalon déjà atteint à l'ouverture ».
  const primedRef = useRef(false)
  const prevUnitsRef = useRef<Set<string>>(new Set())
  const prevAll100Ref = useRef(false)
  // Le détail est consultable même verrouillé (description + curriculum) ; les leçons sont gated.
  // Verrou d'AFFICHAGE seulement (le serveur gate réellement les leçons via 403/can_access_lesson).
  // RÉGRESSION CORRIGÉE (07/07) : le défaut « verrouillé sauf locked=='0' » verrouillait à TORT les
  // ayants droit (illimité/premium/déjà débloqué) ouvrant un cours payant depuis Accueil/Recherche/IA
  // (ces écrans ne passent pas `locked`). On revient à un défaut PERMISSIF : verrouillé UNIQUEMENT si
  // `locked === '1'` explicite. `load()` affine ensuite avec `course.is_accessible` (entitlement réel,
  // exposé par le backend) + cours gratuit + progression. Ne JAMAIS re-facturer un ayant droit.
  const [unlocked, setUnlocked] = useState(lockedParam !== '1')
  const [unlocking, setUnlocking] = useState(false)
  const [credits, setCredits] = useState(0)
  // Les gemmes sont l'unique monnaie ACHETABLE (lots 25–200 $, cf. `GEM_LOTS`). Sans cette
  // voie ici, un acheteur de gemmes n'avait AUCUN moyen de débloquer un cours : le seul
  // bouton gemmes de l'app vivait dans un Modal de `courses.tsx` qui n'était jamais ouvert.
  const [gems, setGems] = useState(0)
  const [unlockingGems, setUnlockingGems] = useState(false)
  const gemCost = GEMS_COST.course
  // Leçons déjà récompensées cette session (anti-farm sur le toggle de la liste du cours).
  const rewardedRef = useRef<Set<string>>(new Set())
  const unlockCost = Number(costParam) || Number(course?.credit_cost ?? 0) || 0
  // Le solde (gemmes/crédits) doit être FRAIS à chaque prise de focus. Sinon, au retour de la
  // boutique — `/shop` fait `router.back()`, cet écran reste MONTÉ — le solde acheté n'apparaît
  // jamais : l'utilisateur vient de PAYER et le cours reste verrouillé, il reboucle « Acheter des
  // gemmes ». `useFocusEffect` couvre le montage initial ET chaque retour d'écran (fix 2026-07-16).
  const refreshSoldes = useCallback(() => {
    creditsApi.getBalance().then(r => setCredits(r.balance ?? 0)).catch(() => {})
    gemsApi.getBalance().then(r => setGems(r.balance ?? 0)).catch(() => {})
  }, [])
  useFocusEffect(refreshSoldes)

  // FedAvg : signal de complétion de cours
  const [nodeUuid, setNodeUuid] = useState<string | null>(null)
  useEffect(() => {
    SecureStore.getItemAsync('mvn_node_uuid').then(u => setNodeUuid(u)).catch(() => {})
  }, [])
  const { trackEngagement, flush } = useFederated(nodeUuid)
  useEffect(() => () => { flush() }, [])  // flush au démontage
  const progressAnim = useRef(new Animated.Value(0)).current
  const sectionAnims = useRef<Record<string, Animated.Value>>({})
  const chevronAnims = useRef<Record<string, Animated.Value>>({})
  const confettiParticles = useRef(
    Array.from({ length: 20 }, () => ({
      x: new Animated.Value(0),
      y: new Animated.Value(0),
      opacity: new Animated.Value(0),
      scale: new Animated.Value(0),
    }))
  ).current

  function getSectionAnim(id: string): Animated.Value {
    if (!sectionAnims.current[id]) sectionAnims.current[id] = new Animated.Value(0)
    return sectionAnims.current[id]
  }
  function getChevronAnim(id: string): Animated.Value {
    if (!chevronAnims.current[id]) chevronAnims.current[id] = new Animated.Value(0)
    return chevronAnims.current[id]
  }

  const load = useCallback(async () => {
    const [courseResult, authResult] = await Promise.allSettled([
      api(`/api/courses/${slug}`),
      db.auth.getUser(),
    ])

    const courseData = courseResult.status === 'fulfilled' ? courseResult.value : null
    const user = authResult.status === 'fulfilled' ? authResult.value?.data?.user : null

    if (courseData) {
      const sorted = { ...courseData } as Course
      sorted.course_sections = (sorted.course_sections ?? []).sort((a: Section, b: Section) => a.sort_order - b.sort_order)
      sorted.course_sections.forEach((sec: Section) => {
        sec.lessons = (sec.lessons ?? []).sort((a: Lesson, b: Lesson) => a.sort_order - b.sort_order)
      })
      setCourse(sorted)
      setExpandedSections(new Set(sorted.course_sections.length > 0 ? [sorted.course_sections[0].id] : []))

      // ACCÈS — calcul DÉFINITIF (PAS monotone) : gratuit (credit_cost 0) OU entitlement
      // réel exposé par le backend (`is_accessible` : plan payant / déjà débloqué) OU
      // progression déjà enregistrée (le serveur ne l'aurait pas acceptée sans accès).
      // On déverrouille l'ayant droit ET on RE-VERROUILLE le cours PAYANT non accessible
      // ouvert sans `locked` (Accueil/Recherche/IA) : sinon aucun bouton « Débloquer » et
      // chaque leçon tombe en 403 → « Leçon introuvable ». (Régression inverse évitée :
      // `is_accessible` fait autorité, on ne re-verrouille jamais un premium/illimité.)
      const isFree = Number(sorted.credit_cost ?? 0) === 0
      const entitled = (courseData as any).is_accessible === true
      let hasProgress = false
      if (user) {
        setUserId(user.id)
        try {
          const progressData = await api('/api/progress')
          // Collect all lesson IDs in this course to filter global progress
          const courseLessonIds = new Set(
            (sorted.course_sections ?? []).flatMap((s: Section) => s.lessons.map((l: Lesson) => l.id))
          )
          const map: Progress = {}
          if (Array.isArray(progressData)) {
            progressData.forEach((p: any) => {
              if (courseLessonIds.has(p.lesson_id)) map[p.lesson_id] = true
            })
          }
          setProgress(map)
          hasProgress = Object.keys(map).length > 0
        } catch {}
        // Parcours d'apprentissage (cours suivant + état de complétion). Best-effort :
        // l'écran fonctionne sans, on ne bloque jamais le rendu là-dessus.
        try {
          const p = await api(`/api/courses/${encodeURIComponent(slug)}/path`)
          if (p && typeof p === 'object') setPathInfo(p as PathInfo)
        } catch {}
      }
      setUnlocked(isFree || entitled || hasProgress)
    }
  }, [slug])

  useEffect(() => { load().finally(() => setLoading(false)) }, [load])

  // Animate progress bar whenever progressPct changes
  useEffect(() => {
    if (loading) return
    const totalLessons = course?.course_sections.reduce((n, sec) => n + sec.lessons.length, 0) ?? 0
    const completedLessons = Object.keys(progress).length
    const pct = totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0
    Animated.timing(progressAnim, { toValue: pct / 100, duration: 400, useNativeDriver: false }).start()
    if (pct === 100 && prevPct < 100) {
      setShowConfetti(true)
      trackEngagement({
        category: mapCourseCategory(course?.category),
        score:    1.0,
        input:    course?.title ?? slug ?? '',
        output:   course?.excerpt?.slice(0, 300) ?? course?.title ?? '',
      })
      // Burst confetti particles
      confettiParticles.forEach((p, i) => {
        const angle = (i / confettiParticles.length) * Math.PI * 2
        const dist = 80 + Math.random() * 80
        Animated.sequence([
          Animated.delay(i * 30),
          Animated.parallel([
            Animated.timing(p.opacity, { toValue: 1, duration: 100, useNativeDriver: true }),
            Animated.timing(p.scale, { toValue: 1, duration: 150, useNativeDriver: true }),
            Animated.timing(p.x, { toValue: Math.cos(angle) * dist, duration: 600, useNativeDriver: true }),
            Animated.timing(p.y, { toValue: Math.sin(angle) * dist - 40, duration: 600, useNativeDriver: true }),
          ]),
          Animated.timing(p.opacity, { toValue: 0, duration: 400, useNativeDriver: true }),
        ]).start(() => {
          p.x.setValue(0); p.y.setValue(0); p.scale.setValue(0)
        })
      })
      setTimeout(() => setShowConfetti(false), 1500)
    }
    setPrevPct(pct)
  }, [progress, course, loading])

  // --- Cinématiques aux JALONS (chemin façon Duolingo) ------------------------------
  // Une seule file, un jalon à la fois. `showCine` n'écrase pas une cinématique visible.
  function showCine(items: CineState[]) {
    if (!items.length) return
    cineQueue.current.push(...items)
    setCine(prev => prev ?? (cineQueue.current.shift() ?? null))
  }
  function nextCine() { setCine(cineQueue.current.shift() ?? null) }

  // Détection sur TOUTE variation de progression (chemin OU liste, coche OU quiz réussi
  // au retour de l'écran leçon) : unité fraîchement terminée → cinématique « achievement » ;
  // cours 100 % → cinématique « certificate ». Baseline amorcée au 1er passage : on ne
  // célèbre jamais un jalon déjà acquis à l'ouverture (aucun chiffre fabriqué).
  useEffect(() => {
    if (loading || !course) return
    let total = 0, done = 0
    const nowUnits = new Set<string>()
    course.course_sections.forEach(sec => {
      total += sec.lessons.length
      let all = sec.lessons.length > 0
      sec.lessons.forEach(l => { if (progress[l.id]) done++; else all = false })
      if (all) nowUnits.add(sec.id)
    })
    const all100 = total > 0 && done >= total
    if (!primedRef.current) {
      prevUnitsRef.current = nowUnits
      prevAll100Ref.current = all100
      primedRef.current = true
      return
    }
    const newUnits = [...nowUnits].filter(id => !prevUnitsRef.current.has(id))
    const justCourse = all100 && !prevAll100Ref.current
    prevUnitsRef.current = nowUnits
    prevAll100Ref.current = all100
    // Le cours vient de se terminer : le certificat PRIME (on n'empile pas d'unité en plus).
    if (justCourse) {
      showCine([{ type: 'certificate', variant: 'course', title: t.courseCompleted }])
    } else if (newUnits.length) {
      // Une seule célébration même si plusieurs unités tombent d'un coup (enchaînement de leçons).
      showCine([{ type: 'achievement', variant: 'lesson', title: t.unitCompleteTitle }])
    }
  }, [progress, course, loading])

  // Le chemin doit AVANCER au retour de l'écran leçon (progression modifiée côté serveur).
  // `load()` couvre le montage ; ce focus-effect ne recharge QUE la progression ensuite —
  // et alimente la détection de jalons ci-dessus. On saute le tout premier focus (montage).
  const didFocusMount = useRef(false)
  const reloadProgress = useCallback(async () => {
    if (!course) return
    try {
      const prog = await api('/api/progress')
      const lessonIds = new Set(course.course_sections.flatMap(sc => sc.lessons.map(l => l.id)))
      const map: Progress = {}
      if (Array.isArray(prog)) prog.forEach((p: any) => { if (p?.lesson_id && lessonIds.has(p.lesson_id)) map[p.lesson_id] = true })
      setProgress(map)
    } catch {}
  }, [course])
  useFocusEffect(
    useCallback(() => {
      if (!didFocusMount.current) { didFocusMount.current = true; return }
      reloadProgress()
    }, [reloadProgress])
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  async function toggleLesson(lesson: Lesson) {
    if (!userId) return
    const lessonId = lesson.id
    const done = !!progress[lessonId]
    // Une leçon À QUIZ ne peut PAS être marquée « terminée » depuis la case du détail
    // (ça donnerait un certificat sans jamais passer le quiz). On route alors vers l'écran
    // leçon, seul endroit où la complétion est débloquée par un quiz réussi (l'écran leçon
    // gère aussi les quiz malformés). Décocher (réinitialiser) reste autorisé.
    if (!done && (lesson.quiz_count ?? 0) > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      router.push({ pathname: '/lesson/[id]', params: { id: lessonId, courseSlug: slug } })
      return
    }
    Haptics.selectionAsync()
    setProgress(prev => {
      const n = { ...prev }
      if (done) delete n[lessonId]
      else n[lessonId] = true
      return n
    })
    try {
      if (!done) {
        await api('/api/progress', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId }) })
        // MÊME récompense que l'écran leçon : cocher une leçon SANS quiz depuis la LISTE du
        // cours ne donnait NI XP NI streak NI badge NI défi du jour — un cours entier pouvait
        // se finir (+ certificat) sans une seule récompense (mesuré 2026-07-17). Anti-farm :
        // 1 fois par leçon/session + recordLessonToday dédup au jour.
        if (!rewardedRef.current.has(lessonId)) {
          rewardedRef.current.add(lessonId)
          try {
            const res = await api('/api/activity/lesson-complete', { method: 'POST' })
            const badges = res?.new_badges
            if (Array.isArray(badges) && badges.length > 0) {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
              Alert.alert('🎖️ ' + t.badgeUnlockedTitle, t.badgeUnlockedMsg)
            }
          } catch {}
          recordLessonToday(lessonId)
        }
      } else {
        await api('/api/progress/delete', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId }) })
      }
    } catch {}
  }

  function toggleSection(id: string) {
    Haptics.selectionAsync()
    const isOpen = expandedSections.has(id)
    const sectionAnim = getSectionAnim(id)
    const chevronAnim = getChevronAnim(id)
    Animated.parallel([
      Animated.timing(sectionAnim, { toValue: isOpen ? 0 : 1, duration: 220, useNativeDriver: false }),
      Animated.timing(chevronAnim, { toValue: isOpen ? 0 : 1, duration: 200, useNativeDriver: true }),
    ]).start()
    setExpandedSections(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  function toggleExpandAll() {
    if (!course) return
    Haptics.selectionAsync()
    const allIds = course.course_sections.map(s => s.id)
    if (expandedSections.size === allIds.length) {
      setExpandedSections(new Set())
    } else {
      setExpandedSections(new Set(allIds))
    }
  }

  function handleResetProgress() {
    if (!userId || !course) return
    const totalDone = Object.keys(progress).length
    if (totalDone === 0) return
    Alert.alert(
      t.confirmResetTitle,
      t.courseResetConfirm.replace('{{n}}', String(totalDone)),
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.resetProgress, style: 'destructive',
          onPress: async () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
            try { await api('/api/progress/delete-batch', { method: 'POST', body: JSON.stringify({ lesson_ids: Object.keys(progress) }) }) } catch {}
            setProgress({})
          },
        },
      ]
    )
  }

  async function submitRating(rating: number) {
    const prev = userRating
    setUserRating(rating)
    Haptics.selectionAsync()
    try {
      await api(`/api/courses/${encodeURIComponent(slug)}/rate`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      })
      setRatingSubmitted(true)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      // 409 = déjà noté côté serveur : on considère la note comme prise en compte
      // (le backend conserve la 1ʳᵉ note ou met à jour selon sa politique).
      const status = e?.status ?? e?.response?.status
      const msg = String(e?.message ?? '')
      if (status === 409 || msg.includes('409') || /already|déjà/i.test(msg)) {
        setRatingSubmitted(true)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      } else {
        setUserRating(prev)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    }
  }

  async function submitReview() {
    if (!reviewText.trim()) return
    setSubmittingReview(true)
    const negativeKeywords = ['mauvais', 'nul', 'décevant', 'inutile', 'médiocre', 'mauvaise', 'ennuyeux', 'boring', 'bad', 'poor', 'waste']
    const isNegative = negativeKeywords.some(k => reviewText.toLowerCase().includes(k))
    try {
      await api(`/api/courses/${encodeURIComponent(slug)}/review`, {
        method: 'POST',
        body: JSON.stringify({ review_text: reviewText.trim(), is_negative: isNegative }),
      })
      setReviewSubmitted(true)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      // Échec d'envoi (réseau/serveur) : on le signale au lieu d'avaler l'erreur en
      // silence — l'avis n'a pas été enregistré, l'utilisateur peut réessayer.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.error, e?.message || t.errUnknown)
    }
    setSubmittingReview(false)
  }

  function getNextLesson(): { lesson: Lesson; sectionId: string } | null {
    if (!course) return null
    for (const sec of course.course_sections) {
      for (const lesson of sec.lessons) {
        if (!progress[lesson.id]) return { lesson, sectionId: sec.id }
      }
    }
    return null
  }

  function handleContinue() {
    if (!unlocked) return
    const next = getNextLesson()
    if (!next) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setExpandedSections(prev => new Set([...prev, next.sectionId]))
    // On ouvre TOUJOURS l'écran leçon (il charge son propre contenu par id). Le
    // détail cours ne renvoie pas `content`, donc gater dessus ne faisait que
    // cocher la leçon sans jamais l'ouvrir — le ressenti « leçon vide ».
    router.push({ pathname: '/lesson/[id]', params: { id: next.lesson.id, courseSlug: slug } })
  }

  async function performUnlock() {
    if (!course || unlocking) return
    setUnlocking(true)
    try {
      const res = await creditsApi.unlock(course.id, 'course', unlockCost)
      if (res.ok) {
        setUnlocked(true)
        setCredits(res.balance ?? credits - unlockCost)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert('✓', t.creditsUnlockSuccess)   // accusé de succès explicite
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        Alert.alert('🔒', res.message ?? t.creditsNotEnough)
      }
    } catch {
      Alert.alert('🔒', t.errUnknown)
    } finally {
      setUnlocking(false)
    }
  }

  // CONFIRMATION avant de dépenser des crédits — avant, un seul tap débitait
  // le solde sans demander ni accuser réception (risque de dépense accidentelle).
  function doUnlock() {
    if (!course || unlocking || unlockingGems) return
    if (credits < unlockCost) { Alert.alert('🔒', t.creditsNotEnough); return }
    Alert.alert(
      t.unlock,
      `🪙 ${unlockCost} — ${course.title}`,
      [
        { text: t.cancel, style: 'cancel' },
        { text: t.unlock, onPress: performUnlock },
      ],
    )
  }

  async function performUnlockWithGems() {
    if (!course || unlockingGems) return
    setUnlockingGems(true)
    try {
      const res = await gemsApi.unlock(course.id, 'course')
      if (res.ok) {
        setUnlocked(true)
        setGems(res.balance ?? gems - gemCost)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert('✓', t.creditsUnlockSuccess)
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        Alert.alert('💎', t.gemsInsufficient)
      }
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert('💎', e?.message || t.errUnknown)
    } finally {
      setUnlockingGems(false)
    }
  }

  // Même garde-fou que pour les crédits : les gemmes ont été ACHETÉES, un tap accidentel
  // ne doit jamais les consommer en silence.
  function doUnlockWithGems() {
    if (!course || unlocking || unlockingGems) return
    if (gems < gemCost) { Alert.alert('💎', t.gemsInsufficient); return }
    Alert.alert(
      t.unlock,
      `💎 ${gemCost} — ${course.title}`,
      [
        { text: t.cancel, style: 'cancel' },
        { text: t.unlock, onPress: performUnlockWithGems },
      ],
    )
  }

  if (loading) {
    return (
      <Screen header={<ScreenHeader onBack={() => router.back()} />}>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </Screen>
    )
  }

  if (!course) {
    return (
      <Screen header={<ScreenHeader onBack={() => router.back()} />}>
        <Text style={s.notFound}>{t.courseNotFound}</Text>
      </Screen>
    )
  }

  const totalLessons = course.course_sections.reduce((n, sec) => n + sec.lessons.length, 0)
  const completedLessons = Object.keys(progress).length
  const progressPct = totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0
  const allExpanded = expandedSections.size === course.course_sections.length
  const nextLesson = getNextLesson()

  // Cours sans AUCUNE leçon réelle (coquille atteinte en accès direct/cache alors
  // que le catalogue les filtre) : on affiche « contenu à venir » et on NE propose
  // PAS le déblocage — pour ne jamais faire payer des crédits pour un cours vide.
  if (totalLessons === 0) {
    return (
      <Screen header={<ScreenHeader onBack={() => router.back()} />}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
          <Text style={{ fontSize: 40, marginBottom: 12 }}>📄</Text>
          <Text style={[s.title, { textAlign: 'center', marginBottom: 8 }]}>{course.title}</Text>
          <Text style={{ color: colors.dim, textAlign: 'center' }}>{t.lessonContentSoon}</Text>
        </View>
      </Screen>
    )
  }

  return (
    <Screen
      scroll
      contentContainerStyle={s.scroll}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      header={
        <ScreenHeader
          onBack={() => router.back()}
          right={
            <View style={s.topBarRight}>
              {completedLessons > 0 && (
                <TouchableOpacity onPress={handleResetProgress} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Text style={s.resetText}>↺ {t.resetProgress}</Text>
                </TouchableOpacity>
              )}
              <Text style={s.topProgress} accessibilityLabel={`${t.progressLabel} ${progressPct}%`}>{progressPct}%</Text>
            </View>
          }
        />
      }
    >
        {/* Cinématique plein écran aux JALONS (unité terminée / cours 100 %). Rétro-compatible
            avec l'écran leçon : même composant, mêmes assets cinématiques. */}
        <RewardOverlay
          visible={!!cine}
          variant={cine?.variant ?? 'lesson'}
          type={cine?.type}
          title={cine?.title ?? ''}
          buttonLabel={cine?.variant === 'course' ? t.viewCertificate : t.continueBtn}
          onDismiss={() => {
            const wasCourse = cine?.variant === 'course'
            nextCine()
            if (wasCourse && slug) {
              router.push({ pathname: '/certificate/[slug]', params: { slug, title: course?.title ?? '' } })
            }
          }}
        />

        {/* Bandeau : la MÊME vignette que la carte de la liste (même `seedKey`), pour que le
            cours reste reconnaissable une fois ouvert. Le détail n'avait aucune image. */}
        <BrandThumb
          seedKey={course.slug || course.id}
          category={course.category}
          subcategory={course.subcategory}
          artworkUrl={course.thumbnail_url}
          label={course.title}
          style={s.heroBanner}
        />

        {/* Hero */}
        <View style={s.hero}>
          <View style={s.heroMeta}>
            <Text style={s.eyebrow}>{(course.subcategory ?? course.category).toUpperCase()}</Text>
            {(() => {
              // Le ternaire précédent n'énumérait que 3 niveaux : « Avancé » (9 cours en prod)
              // retombait sur la branche par défaut → libellé français brut dans les 13 langues,
              // et couleur VERTE, celle de « Débutant ». Table partagée avec la liste désormais :
              // même cours, même badge, même couleur, quel que soit l'écran.
              const lvl = levelStyle(course.level)
              if (!lvl) return null
              return (
                <View style={[s.levelBadge, { backgroundColor: lvl.bg }]}>
                  <Text style={[s.levelBadgeText, { color: lvl.color }]}>{t[lvl.label_key]}</Text>
                </View>
              )
            })()}
            {course.avg_rating != null && course.avg_rating > 0 ? (
              <Text style={s.ratingDisplay}>★ {course.avg_rating.toFixed(1)} {course.rating_count ? `(${course.rating_count})` : ''}</Text>
            ) : null}
          </View>
          <Text style={s.title}>{course.title}</Text>
          {course.excerpt ? <Text style={s.excerpt}>{stripHtml(course.excerpt)}</Text> : null}

          {/* Description complète (contenu de la première leçon) */}
          {(() => {
            const firstContent = course.course_sections?.[0]?.lessons?.[0]?.content
            if (!firstContent) return null
            const mdText = htmlToMarkdown(firstContent).trim()
            const shortExcerpt = stripHtml(course.excerpt).trim().slice(0, 80)
            if (!mdText || mdText.slice(0, 80) === shortExcerpt) return null
            const paras = mdText.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
            return (
              <View style={s.descBlock}>
                <Text style={s.descBlockTitle}>{t.descriptionLabel}</Text>
                {paras.map((para, i) => (
                  <Text key={i} style={[s.descBlockText, i > 0 && { marginTop: 8 }]}>
                    {para.replace(/^#{1,6}\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/_(.*?)_/g, '$1')}
                  </Text>
                ))}
              </View>
            )
          })()}

          {/* Objectifs d'apprentissage */}
          {course.learning_objectives ? (
            <View style={s.infoBlock}>
              <Text style={s.infoBlockTitle}>{t.learningObjectivesLabel}</Text>
              {stripHtml(course.learning_objectives).split('\n').filter(Boolean).map((obj, i) => (
                <View key={i} style={s.infoBlockRow}>
                  <Text style={s.infoBlockDot}>✓</Text>
                  <Text style={s.infoBlockText}>{obj.replace(/^[-•*✓→]\s*/, '').trim()}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* Prérequis */}
          {course.prerequisites ? (
            <View style={s.infoBlock}>
              <Text style={s.infoBlockTitle}>{t.prerequisitesLabel}</Text>
              {stripHtml(course.prerequisites).split('\n').filter(Boolean).map((req, i) => (
                <View key={i} style={s.infoBlockRow}>
                  <Text style={s.infoBlockDot}>→</Text>
                  <Text style={s.infoBlockText}>{req.replace(/^[-•*✓→]\s*/, '').trim()}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* Progress bar animée */}
          <View style={s.progressWrap}>
            <View style={s.progressTrack}>
              <Animated.View style={[s.progressFill, {
                width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] })
              }]} />
            </View>
            <Text style={s.progressLabel}>{progressPct}%</Text>
          </View>

          {/* Confetti burst sur complétion */}
          {showConfetti && (
            <View style={s.confettiWrap} pointerEvents="none">
              {confettiParticles.map((p, i) => (
                <Animated.Text
                  key={i}
                  style={[s.confettiDot, {
                    color: [palette.brand, palette.brandLight, palette.brandSubtle, palette.fg2, palette.brandDim, palette.brandLight][i % 6],
                    opacity: p.opacity,
                    transform: [{ translateX: p.x }, { translateY: p.y }, { scale: p.scale }],
                  }]}
                >
                  {['★','✦','◆','●','✿','▲'][i % 6]}
                </Animated.Text>
              ))}
            </View>
          )}

          {/* Stats row */}
          <View style={s.statsRow}>
            <Stat label={t.lessonsLabel} value={`${completedLessons}/${totalLessons}`} />
            <View style={s.statDiv} />
            <Stat label={t.sectionsLabel} value={`${course.course_sections.length}`} />
          </View>

          {/* Déblocage (détail consultable, leçons verrouillées) */}
          {!unlocked ? (
            <View style={s.unlockBox}>
              <Text style={s.unlockBoxTitle}>🔒 {t.unlock}</Text>
              <TouchableOpacity
                onPress={doUnlock}
                disabled={unlocking || unlockingGems}
                activeOpacity={0.85}
                accessibilityRole="button"
                style={[s.unlockBtn, { backgroundColor: credits >= unlockCost ? colors.gold : colors.bg2 }]}
              >
                {unlocking
                  ? <ActivityIndicator color="#0A0A0A" size="small" />
                  : <Text style={[s.unlockBtnText, { color: credits >= unlockCost ? '#0A0A0A' : colors.muted }]}>{credits >= unlockCost ? `🪙 ${unlockCost} → ${t.coursesUnlockFor}` : `🪙 ${unlockCost} ${t.coursesCreditsNeeded}`}</Text>
                }
              </TouchableOpacity>

              {/* Voie GEMMES — la seule monnaie achetable. Proposée quand les crédits ne
                  suffisent pas : soit on dépense les gemmes en solde, soit on renvoie vers
                  la boutique. Sans ça, l'argent dépensé en gemmes reste inutilisable. */}
              {credits < unlockCost && (
                <>
                  <Text style={s.unlockOr}>— {t.or} —</Text>
                  {gems >= gemCost ? (
                    <TouchableOpacity
                      onPress={doUnlockWithGems}
                      disabled={unlocking || unlockingGems}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      style={[s.unlockBtn, s.unlockBtnGems]}
                    >
                      {unlockingGems
                        ? <ActivityIndicator color={palette.onBrand} size="small" />
                        : <Text style={[s.unlockBtnText, { color: palette.onBrand }]}>
                            {t.pdUnlockGems.replace('{{cost}}', String(gemCost)).replace('{{balance}}', String(gems))}
                          </Text>
                      }
                    </TouchableOpacity>
                  ) : (
                    <>
                      <TouchableOpacity
                        onPress={() => { Haptics.selectionAsync(); router.push('/shop' as any) }}
                        disabled={unlocking || unlockingGems}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        style={[s.unlockBtn, { backgroundColor: colors.gold }]}
                      >
                        <Text style={[s.unlockBtnText, { color: '#0A0A0A' }]}>{t.pdBuyGems}</Text>
                      </TouchableOpacity>
                      <Text style={s.unlockHint}>{t.gemsInsufficient}</Text>
                    </>
                  )}
                </>
              )}
            </View>
          ) : progressPct < 100 && nextLesson ? (
            <TouchableOpacity style={s.continueBtn} onPress={handleContinue} activeOpacity={0.8}>
              <View style={s.continueDot} />
              <View style={s.continueMid}>
                <Text style={s.continueCta}>{t.continueBtn}</Text>
                <Text style={s.continueTitle} numberOfLines={1}>{nextLesson.lesson.title}</Text>
              </View>
              <Icon name="next" size={16} style={s.continueArrow} />
            </TouchableOpacity>
          ) : progressPct >= 100 ? (
            <View style={s.completeBanner}>
              <Text style={s.completeIcon}>🏆</Text>
              <Text style={s.completeTitle}>{t.courseCompleted}</Text>
              <Text style={s.completeSub}>{t.courseCongrats} — {completedLessons} {t.courseCompletedSub}</Text>

              {/* SORTIE DU DEAD-END : progression INTER-cours. On propose explicitement
                  le prochain cours (même parcours si dispo, sinon amorce d'un nouveau)
                  au lieu de laisser l'apprenant re-fouiller le catalogue. */}
              {pathInfo && (pathInfo.total > 1 || pathInfo.next_course_overall) && (
                <View style={s.pathCard}>
                  {pathInfo.total > 1 && (
                    <Text style={s.pathProgress}>
                      {pathInfo.is_path_complete
                        ? (t.pathCompleteTitle)
                        : (t.pathProgressLabel)
                            .replace('{{done}}', String(pathInfo.completed_count))
                            .replace('{{total}}', String(pathInfo.total))}
                    </Text>
                  )}
                  {pathInfo.next_course_overall && (
                    <>
                      <Text style={s.pathNextLabel}>
                        {pathInfo.next_course_overall.same_path
                          ? (t.pathContinueTitle)
                          : (t.pathNewTrackTitle)}
                      </Text>
                      <TouchableOpacity
                        style={s.pathNextBtn}
                        onPress={() => {
                          Haptics.selectionAsync()
                          router.push({ pathname: '/course/[slug]', params: { slug: pathInfo.next_course_overall!.slug } })
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={s.pathNextBtnText} numberOfLines={1}>
                          {t.pathNextCta} : {pathInfo.next_course_overall.title} →
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              )}

              {/* Note 5 étoiles */}
              <View style={s.ratingWrap}>
                <Text style={s.ratingLabel}>{t.rateCourseLabel}</Text>
                {ratingSubmitted ? (
                  <>
                    <StarRating rating={userRating} size={30} readonly />
                    <Text style={s.ratingThanks}>{t.ratingThanks}</Text>
                  </>
                ) : (
                  <StarRating rating={userRating} onRate={submitRating} size={30} />
                )}
              </View>

              {/* Certificat (boucle virale) */}
              <TouchableOpacity
                style={s.certBtn}
                onPress={() => {
                  Haptics.selectionAsync()
                  router.push({ pathname: '/certificate/[slug]', params: { slug, title: course?.title ?? '' } })
                }}
                activeOpacity={0.85}
              >
                <Text style={s.certBtnText}>🎓 {t.viewCertificate}</Text>
              </TouchableOpacity>

              {/* Share réussite */}
              <TouchableOpacity
                style={s.shareBtn}
                onPress={async () => {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                  await Share.share({
                    message: t.courseShareMsg
                      .replace('{{title}}', course?.title ?? '')
                      .replace('{{n}}', String(completedLessons)),
                  })
                }}
                activeOpacity={0.8}
              >
                <Icon name="share" size={15} color={colors.gold2} />
                <Text style={s.shareBtnText}>{t.courseShareAchievement}</Text>
              </TouchableOpacity>

              {/* Avis texte */}
              <View style={s.reviewWrap}>
                <Text style={s.ratingLabel}>{t.courseReviewLabel}</Text>
                {reviewSubmitted ? (
                  <Text style={s.ratingThanks}>{t.ratingThanks}</Text>
                ) : (
                  <>
                    <TextInput
                      style={s.reviewInput}
                      placeholder={t.courseReviewPlaceholder}
                      placeholderTextColor="rgba(245,245,240,0.2)"
                      value={reviewText}
                      onChangeText={setReviewText}
                      multiline
                      numberOfLines={3}
                      maxLength={500}
                    />
                    <TouchableOpacity
                      style={[s.reviewBtn, (!reviewText.trim() || submittingReview) && { opacity: 0.4 }]}
                      onPress={submitReview}
                      disabled={!reviewText.trim() || submittingReview}
                      activeOpacity={0.8}
                    >
                      {submittingReview
                        ? <ActivityIndicator color="#0A0A0A" size="small" />
                        : <Text style={s.reviewBtnText}>{t.sendReview} →</Text>
                      }
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          ) : null}
        </View>

        {/* Bascule PARCOURS ↔ LISTE. Le parcours (chemin façon Duolingo) est la vue par
            DÉFAUT ; la liste (accordéon LMS) reste à un tap — cases à cocher + métadonnées. */}
        <View style={s.viewToggle}>
          <TouchableOpacity
            style={[s.viewTab, viewMode === 'path' && s.viewTabActive]}
            onPress={() => { Haptics.selectionAsync(); setViewMode('path') }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === 'path' }}
          >
            <Icon name="compass" size={14} color={viewMode === 'path' ? colors.onBrand : colors.muted} />
            <Text style={[s.viewTabText, viewMode === 'path' && s.viewTabTextActive]}>{t.viewPath}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.viewTab, viewMode === 'list' && s.viewTabActive]}
            onPress={() => { Haptics.selectionAsync(); setViewMode('list') }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === 'list' }}
          >
            <Icon name="list" size={14} color={viewMode === 'list' ? colors.onBrand : colors.muted} />
            <Text style={[s.viewTabText, viewMode === 'list' && s.viewTabTextActive]}>{t.viewList}</Text>
          </TouchableOpacity>
        </View>

        {viewMode === 'path' ? (
          /* PARCOURS VISUEL — chemin à nœuds façon Duolingo posé sur le VRAI curriculum. */
          <View style={s.pathWrap}>
            <LearningPath
              sections={course.course_sections}
              progress={progress}
              unlocked={unlocked}
              onNodePress={(id) => {
                if (!unlocked) {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
                  Alert.alert('🔒', t.locked)
                  return
                }
                router.push({ pathname: '/lesson/[id]', params: { id, courseSlug: slug } })
              }}
            />
          </View>
        ) : (
        <>
        {/* Section controls */}
        {course.course_sections.length > 1 && (
          <View style={s.sectionControls}>
            <Text style={s.sectionControlsLabel}>{course.course_sections.length} {t.coursesSections}</Text>
            <TouchableOpacity onPress={toggleExpandAll}>
              <Text style={s.expandAllBtn}>{allExpanded ? t.closeAll : t.openAll}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Sections */}
        {course.course_sections.map(section => {
          const isOpen = expandedSections.has(section.id)
          const sectionDone = section.lessons.filter(l => progress[l.id]).length
          const allDone = sectionDone === section.lessons.length && section.lessons.length > 0
          const sectionPct = section.lessons.length > 0 ? Math.round((sectionDone / section.lessons.length) * 100) : 0
          const chevronRot = getChevronAnim(section.id).interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] })

          return (
            <View key={section.id} style={s.section}>
              <TouchableOpacity style={s.sectionHeader} onPress={() => toggleSection(section.id)} activeOpacity={0.8} hitSlop={{ top: 4, bottom: 4 }}>
                <View style={s.sectionLeft}>
                  <View style={s.sectionTitleRow}>
                    {allDone && <Text style={s.sectionDoneIcon}>✓ </Text>}
                    <Text style={[s.sectionTitle, allDone && s.sectionTitleDone]} numberOfLines={2}>{section.title}</Text>
                  </View>
                  <View style={s.sectionMetaRow}>
                    <Text style={s.sectionMeta}>{sectionDone}/{section.lessons.length} {t.coursesLessons}</Text>
                    {sectionPct > 0 && sectionPct < 100 && (
                      <Text style={[s.sectionMeta, { color: colors.gold2 }]}>· {sectionPct}%</Text>
                    )}
                  </View>
                </View>
                <Animated.Text style={[s.sectionChevron, { transform: [{ rotate: chevronRot }] }]}>▼</Animated.Text>
              </TouchableOpacity>

              {isOpen && section.lessons.map((lesson, idx) => {
                const done = !!progress[lesson.id]
                const isNext = !done && nextLesson?.lesson.id === lesson.id
                return (
                  <TouchableOpacity
                    key={lesson.id}
                    style={[
                      s.lesson,
                      idx === section.lessons.length - 1 && s.lessonLast,
                      isNext && s.lessonNext,
                    ]}
                    onPress={() => {
                      if (!unlocked) {
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
                        Alert.alert('🔒', t.locked)
                        return
                      }
                      // Toujours ouvrir la leçon (l'écran leçon charge son contenu par id).
                      router.push({ pathname: '/lesson/[id]', params: { id: lesson.id, courseSlug: slug } })
                    }}
                    activeOpacity={0.7}
                  >
                    <TouchableOpacity
                      style={[s.lessonCheck, done && s.lessonCheckDone]}
                      onPress={() => { if (unlocked) toggleLesson(lesson) }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {done && <Text style={s.checkMark}>✓</Text>}
                    </TouchableOpacity>
                    <View style={s.lessonBody}>
                      <Text style={[s.lessonTitle, done && s.lessonTitleDone]}>{lesson.title}</Text>
                      <View style={s.lessonMetaRow}>
                        {lesson.content ? <Text style={s.contentTag}>📄 {t.lessonText}</Text> : null}
                        {(lesson.quiz_count ?? 0) > 0 ? <Text style={s.quizTag}>📝 {t.quizTitle}</Text> : null}
                        {isNext ? <Text style={s.nextTag}>{t.nextLessonTag}</Text> : null}
                      </View>
                    </View>
                    {lesson.content && <Icon name="next" size={12} color={colors.dim} style={s.lessonArrow} />}
                  </TouchableOpacity>
                )
              })}
            </View>
          )
        })}
        </>
        )}

        <View style={{ height: 80 }} />
    </Screen>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={ss.stat}>
      <Text style={ss.statLabel}>{label}</Text>
      <Text style={ss.statValue}>{value}</Text>
    </View>
  )
}
const ss = StyleSheet.create({
  stat: { alignItems: 'center', gap: 2 },
  statLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted },
  statValue: { fontSize: 14, fontWeight: '800', color: colors.fg },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  backText: { color: colors.gold2, fontSize: 14 },
  topBarRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  resetText: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  topProgress: { fontFamily: fontFamily.mono, fontSize: 12, color: colors.gold2 },
  scroll: { paddingBottom: 80 },
  notFound: { color: colors.muted, textAlign: 'center', marginTop: 60, fontSize: 14 },

  // Bandeau large plutôt que 16:9 : une vignette pleine hauteur repousserait le titre
  // sous la ligne de flottaison sur un petit écran.
  heroBanner: { width: '100%', aspectRatio: 2.6, borderBottomWidth: 1, borderBottomColor: colors.border },
  hero: { padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 16 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 3, color: colors.muted },
  levelBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100 },
  levelBadgeText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1 },
  ratingDisplay: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold2, letterSpacing: 0.5 },
  title: { fontSize: 28, fontWeight: '900', color: colors.fg, letterSpacing: -0.8, lineHeight: 32 },
  excerpt: { fontSize: 14, color: colors.fg2, lineHeight: 20 },
  descBlock: { backgroundColor: 'rgba(255,255,255,0.02)', borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, gap: 8 },
  descBlockTitle: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted, marginBottom: 4 },
  descBlockText: { fontSize: 13, color: colors.fg2, lineHeight: 21 },

  infoBlock: { backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, gap: 8 },
  infoBlockTitle: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted, marginBottom: 2 },
  infoBlockRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  infoBlockDot: { fontSize: 11, color: colors.gold2, marginTop: 2, width: 14 },
  infoBlockText: { flex: 1, fontSize: 13, color: colors.fg2, lineHeight: 19 },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 5, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 3 },
  progressLabel: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold2, minWidth: 30, textAlign: 'right' },

  confettiWrap: { position: 'absolute', top: '50%', left: '50%', alignItems: 'center', justifyContent: 'center' },
  confettiDot: { position: 'absolute', fontSize: 14, fontWeight: '900' },

  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  statDiv: { width: 1, height: 24, backgroundColor: colors.border },

  unlockBox: { backgroundColor: 'rgba(196,150,58,0.08)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: radius.lg, padding: 16, marginTop: 4 },
  unlockBoxTitle: { color: colors.fg, fontWeight: '800', fontSize: 14, marginBottom: 10 },
  unlockBtn: { borderRadius: radius.full, paddingVertical: 12, alignItems: 'center' },
  // Gemmes = or clair, crédits = or vif : même convention que credits-history.tsx.
  // Identité stricte or/noir (pas de violet) — la distinction tient à la nuance + au libellé.
  unlockBtnGems: { backgroundColor: colors.gold3 },
  unlockBtnText: { fontWeight: '800', fontSize: 14 },
  unlockOr: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted, textAlign: 'center', paddingVertical: 10 },
  unlockHint: { fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 8 },

  continueBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(196,150,58,0.08)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)',
    borderRadius: 12, padding: 14,
  },
  continueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold, flexShrink: 0 },
  continueMid: { flex: 1 },
  continueCta: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.gold2, marginBottom: 3 },
  continueTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, letterSpacing: -0.2 },
  continueArrow: { fontSize: 16, color: colors.gold2 },

  completeBanner: { padding: 20, borderRadius: 12, backgroundColor: 'rgba(196,150,58,0.08)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', alignItems: 'center', gap: 6 },
  completeIcon: { fontSize: 32 },
  completeTitle: { fontSize: 18, fontWeight: '900', color: colors.gold2, letterSpacing: -0.4 },
  completeSub: { fontSize: 13, color: colors.muted, marginBottom: 6 },
  pathCard: { alignSelf: 'stretch', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: 'rgba(196,150,58,0.2)', borderBottomWidth: 1, borderBottomColor: 'rgba(196,150,58,0.2)', marginBottom: 4 },
  pathProgress: { fontSize: 12, fontWeight: '800', color: colors.gold2, letterSpacing: 0.3 },
  pathNextLabel: { fontSize: 13, color: colors.fg2, fontWeight: '600' },
  pathNextBtn: { alignSelf: 'stretch', backgroundColor: colors.gold, borderRadius: 100, paddingHorizontal: 20, paddingVertical: 13 },
  pathNextBtnText: { fontSize: 14, fontWeight: '800', color: '#0A0A0A', textAlign: 'center', letterSpacing: 0.2 },
  ratingWrap: { alignItems: 'center', gap: 10, width: '100%', paddingTop: 16, paddingBottom: 16, borderTopWidth: 1, borderTopColor: 'rgba(196,150,58,0.2)' },
  ratingLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted },
  // Ce vert (#4ADE80) n'était dans aucun token : un 5ᵉ vert, invisible du design system.
  // `palette.positive` (#3DD68C) est celui que tout le reste de l'app emploie pour un succès.
  ratingThanks: { fontSize: 13, color: palette.positive, fontWeight: '600' },
  reviewWrap: { width: '100%', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(196,150,58,0.2)', alignItems: 'center' },
  reviewInput: { width: '100%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 10, padding: 12, color: colors.fg, fontSize: 13, lineHeight: 20, backgroundColor: 'rgba(255,255,255,0.03)', textAlignVertical: 'top', minHeight: 90 },
  reviewBtn: { backgroundColor: colors.gold, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 11, alignSelf: 'center' },
  reviewBtnText: { fontWeight: '800', fontSize: 13, color: '#0A0A0A' },
  certBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#E8B84B', borderRadius: 100, paddingHorizontal: 24, paddingVertical: 13, alignSelf: 'stretch' },
  certBtnText: { fontSize: 14, fontWeight: '800', color: '#0A0A0A', letterSpacing: 0.2 },
  shareBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: 'rgba(196,150,58,0.4)', borderRadius: 100, paddingHorizontal: 20, paddingVertical: 10, alignSelf: 'center' },
  shareBtnText: { fontSize: 13, fontWeight: '700', color: colors.gold2 },

  // Bascule Parcours ↔ Liste : segmenté sobre or/noir (l'onglet actif = or plein sur noir).
  viewToggle: { flexDirection: 'row', gap: 6, marginHorizontal: 24, marginTop: 16, marginBottom: 8, padding: 4, borderRadius: radius.full, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border },
  viewTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: radius.full },
  viewTabActive: { backgroundColor: colors.gold },
  viewTabText: { fontFamily: fontFamily.mono, fontSize: 11, letterSpacing: 1, color: colors.muted },
  viewTabTextActive: { color: colors.onBrand, fontWeight: '800' },
  pathWrap: { paddingHorizontal: 16, paddingTop: 12 },

  sectionControls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  sectionControlsLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted },
  expandAllBtn: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.gold2 },

  section: { borderBottomWidth: 1, borderBottomColor: colors.border },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 18, backgroundColor: colors.bg1 },
  sectionLeft: { flex: 1, gap: 4 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  sectionTitleDone: { color: colors.muted },
  sectionDoneIcon: { fontSize: 13, color: colors.gold2 },
  sectionMetaRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  sectionMeta: { fontSize: 11, color: colors.dim, fontFamily: fontFamily.mono },
  sectionChevron: { fontSize: 10, color: colors.dim, marginLeft: 12 },

  lesson: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg },
  lessonLast: {},
  lessonNext: { backgroundColor: 'rgba(196,150,58,0.03)' },
  lessonCheck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  lessonCheckDone: { backgroundColor: colors.gold, borderColor: colors.gold },
  checkMark: { fontSize: 11, color: '#0A0A0A', fontWeight: '900' },
  lessonBody: { flex: 1, gap: 4 },
  lessonTitle: { fontSize: 14, fontWeight: '600', color: colors.fg },
  lessonTitleDone: { color: colors.dim, textDecorationLine: 'line-through' },
  lessonMetaRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  lessonMeta: { fontSize: 11, color: colors.dim },
  videoTag: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold3, letterSpacing: 0.5 },
  contentTag: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.muted, letterSpacing: 0.5 },
  quizTag: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold2, letterSpacing: 0.5 },
  nextTag: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold, letterSpacing: 1.5, backgroundColor: 'rgba(196,150,58,0.12)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  lessonArrow: { fontSize: 12, color: colors.dim },
})
