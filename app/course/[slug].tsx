import { useEffect, useState, useCallback } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, RefreshControl, Alert } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase, api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useLang } from '../../lib/LanguageContext'
import StarRating from '../../components/StarRating'

type Lesson = {
  id: string
  title: string
  sort_order: number
  lesson_type: string | null
  content: string | null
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
  course_sections: Section[]
}

type Progress = Record<string, boolean>

export default function CourseDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const { t } = useLang()
  const [course, setCourse] = useState<Course | null>(null)
  const [progress, setProgress] = useState<Progress>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  const [userId, setUserId] = useState<string | null>(null)
  const [userRating, setUserRating] = useState<number>(0)
  const [ratingSubmitted, setRatingSubmitted] = useState(false)

  const load = useCallback(async () => {
    const [courseData, { data: { user } }] = await Promise.all([
      api(`/api/courses/${slug}`),
      supabase.auth.getUser(),
    ])

    if (courseData) {
      const sorted = { ...courseData } as Course
      sorted.course_sections = (sorted.course_sections ?? []).sort((a: Section, b: Section) => a.sort_order - b.sort_order)
      sorted.course_sections.forEach((sec: Section) => {
        sec.lessons = (sec.lessons ?? []).sort((a: Lesson, b: Lesson) => a.sort_order - b.sort_order)
      })
      setCourse(sorted)
      setExpandedSections(new Set(sorted.course_sections.length > 0 ? [sorted.course_sections[0].id] : []))

      if (user) {
        setUserId(user.id)
        try {
          const progressData = await api('/api/progress')
          const map: Progress = {}
          if (Array.isArray(progressData)) {
            progressData.forEach((p: any) => { map[p.lesson_id] = true })
          }
          setProgress(map)
        } catch {}
      }
    }
  }, [slug])

  useEffect(() => { load().finally(() => setLoading(false)) }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  async function toggleLesson(lessonId: string) {
    if (!userId) return
    Haptics.selectionAsync()
    const done = !!progress[lessonId]
    setProgress(prev => {
      const n = { ...prev }
      if (done) delete n[lessonId]
      else n[lessonId] = true
      return n
    })
    try {
      if (!done) {
        await api('/api/progress', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId }) })
      }
      // Note: server doesn't have a delete-progress endpoint yet — just track locally
    } catch {}
  }

  function toggleSection(id: string) {
    Haptics.selectionAsync()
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
      'Réinitialiser la progression',
      `Supprimer les ${totalDone} leçon${totalDone > 1 ? 's' : ''} complétée${totalDone > 1 ? 's' : ''} de ce cours ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Réinitialiser', style: 'destructive',
          onPress: async () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
            setProgress({})
          },
        },
      ]
    )
  }

  async function submitRating(rating: number) {
    setUserRating(rating)
    Haptics.selectionAsync()
    try {
      await api('/api/courses/rate', {
        method: 'POST',
        body: JSON.stringify({ course_slug: slug, rating }),
      })
      setRatingSubmitted(true)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch {}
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
    const next = getNextLesson()
    if (!next) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setExpandedSections(prev => new Set([...prev, next.sectionId]))
    if (next.lesson.content) {
      router.push({ pathname: '/lesson/[id]', params: { id: next.lesson.id, courseSlug: slug } })
    } else {
      toggleLesson(next.lesson.id)
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.topBar}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.backText}>← Retour</Text></TouchableOpacity>
        </View>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </SafeAreaView>
    )
  }

  if (!course) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.topBar}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.backText}>← Retour</Text></TouchableOpacity>
        </View>
        <Text style={s.notFound}>Cours introuvable.</Text>
      </SafeAreaView>
    )
  }

  const totalLessons = course.course_sections.reduce((n, sec) => n + sec.lessons.length, 0)
  const completedLessons = Object.keys(progress).length
  const progressPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0
  const totalMinutes = 0
  const remainingMinutes = 0
  const allExpanded = expandedSections.size === course.course_sections.length
  const nextLesson = getNextLesson()

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Retour">
          <Text style={s.backText}>← Retour</Text>
        </TouchableOpacity>
        <View style={s.topBarRight}>
          {completedLessons > 0 && (
            <TouchableOpacity onPress={handleResetProgress} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={s.resetText}>↺ Reset</Text>
            </TouchableOpacity>
          )}
          <Text style={s.topProgress} accessibilityLabel={`Progression ${progressPct}%`}>{progressPct}%</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Hero */}
        <View style={s.hero}>
          <Text style={s.eyebrow}>{course.category.toUpperCase()}</Text>
          <Text style={s.title}>{course.title}</Text>
          {course.excerpt ? <Text style={s.excerpt}>{course.excerpt}</Text> : null}

          {/* Progress bar */}
          <View style={s.progressWrap}>
            <View style={s.progressTrack}>
              <View style={[s.progressFill, { width: `${progressPct}%` as any }]} />
            </View>
            <Text style={s.progressLabel}>{progressPct}%</Text>
          </View>

          {/* Stats row */}
          <View style={s.statsRow}>
            <Stat label="LEÇONS" value={`${completedLessons}/${totalLessons}`} />
            <View style={s.statDiv} />
            <Stat label="SECTIONS" value={`${course.course_sections.length}`} />
            {totalMinutes > 0 && (
              <>
                <View style={s.statDiv} />
                <Stat label="RESTANT" value={remainingMinutes > 0 ? `${remainingMinutes} min` : '—'} />
              </>
            )}
          </View>

          {/* Continue CTA */}
          {progressPct < 100 && nextLesson ? (
            <TouchableOpacity style={s.continueBtn} onPress={handleContinue} activeOpacity={0.8}>
              <View style={s.continueDot} />
              <View style={s.continueMid}>
                <Text style={s.continueCta}>CONTINUER</Text>
                <Text style={s.continueTitle} numberOfLines={1}>{nextLesson.lesson.title}</Text>
              </View>
              <Text style={s.continueArrow}>→</Text>
            </TouchableOpacity>
          ) : progressPct === 100 ? (
            <View style={s.completeBanner}>
              <Text style={s.completeIcon}>🏆</Text>
              <Text style={s.completeTitle}>Cours terminé !</Text>
              <Text style={s.completeSub}>Félicitations.</Text>
              {/* Star rating */}
              <View style={s.ratingWrap}>
                <Text style={s.ratingLabel}>{t.rateThisLesson}</Text>
                {ratingSubmitted ? (
                  <Text style={s.ratingThanks}>{t.ratingThanks}</Text>
                ) : (
                  <StarRating rating={userRating} onRate={submitRating} size={30} />
                )}
              </View>
            </View>
          ) : null}
        </View>

        {/* Section controls */}
        {course.course_sections.length > 1 && (
          <View style={s.sectionControls}>
            <Text style={s.sectionControlsLabel}>{course.course_sections.length} sections</Text>
            <TouchableOpacity onPress={toggleExpandAll}>
              <Text style={s.expandAllBtn}>{allExpanded ? 'Tout fermer' : 'Tout ouvrir'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Sections */}
        {course.course_sections.map(section => {
          const isOpen = expandedSections.has(section.id)
          const sectionDone = section.lessons.filter(l => progress[l.id]).length
          const allDone = sectionDone === section.lessons.length && section.lessons.length > 0
          const sectionPct = section.lessons.length > 0 ? Math.round((sectionDone / section.lessons.length) * 100) : 0

          return (
            <View key={section.id} style={s.section}>
              <TouchableOpacity style={s.sectionHeader} onPress={() => toggleSection(section.id)} activeOpacity={0.8}>
                <View style={s.sectionLeft}>
                  <View style={s.sectionTitleRow}>
                    {allDone && <Text style={s.sectionDoneIcon}>✓ </Text>}
                    <Text style={[s.sectionTitle, allDone && s.sectionTitleDone]}>{section.title}</Text>
                  </View>
                  <View style={s.sectionMetaRow}>
                    <Text style={s.sectionMeta}>{sectionDone}/{section.lessons.length} leçons</Text>
                    {sectionPct > 0 && sectionPct < 100 && (
                      <Text style={[s.sectionMeta, { color: colors.gold2 }]}>· {sectionPct}%</Text>
                    )}
                  </View>
                </View>
                <Text style={s.sectionChevron}>{isOpen ? '▲' : '▼'}</Text>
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
                    onPress={() => lesson.content
                      ? router.push({ pathname: '/lesson/[id]', params: { id: lesson.id, courseSlug: slug } })
                      : toggleLesson(lesson.id)
                    }
                    activeOpacity={0.7}
                  >
                    <TouchableOpacity
                      style={[s.lessonCheck, done && s.lessonCheckDone]}
                      onPress={() => toggleLesson(lesson.id)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {done && <Text style={s.checkMark}>✓</Text>}
                    </TouchableOpacity>
                    <View style={s.lessonBody}>
                      <Text style={[s.lessonTitle, done && s.lessonTitleDone]}>{lesson.title}</Text>
                      <View style={s.lessonMetaRow}>
                        {lesson.content ? <Text style={s.contentTag}>📄 Texte</Text> : null}
                        {isNext ? <Text style={s.nextTag}>SUIVANTE</Text> : null}
                      </View>
                    </View>
                    {lesson.content && <Text style={s.lessonArrow}>→</Text>}
                  </TouchableOpacity>
                )
              })}
            </View>
          )
        })}

        <View style={{ height: 80 }} />
      </ScrollView>
    </SafeAreaView>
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
  statLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.muted },
  statValue: { fontSize: 14, fontWeight: '800', color: colors.fg },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  backText: { color: colors.gold2, fontSize: 14 },
  topBarRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  resetText: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  topProgress: { fontFamily: 'Courier New', fontSize: 12, color: colors.gold2 },
  scroll: { paddingBottom: 80 },
  notFound: { color: colors.muted, textAlign: 'center', marginTop: 60, fontSize: 14 },

  hero: { padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 16 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  title: { fontSize: 28, fontWeight: '900', color: colors.fg, letterSpacing: -0.8, lineHeight: 32 },
  excerpt: { fontSize: 14, color: colors.muted, lineHeight: 20 },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 4, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  progressLabel: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, minWidth: 30, textAlign: 'right' },

  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  statDiv: { width: 1, height: 24, backgroundColor: colors.border },

  continueBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(196,150,58,0.08)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)',
    borderRadius: 12, padding: 14,
  },
  continueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold, flexShrink: 0 },
  continueMid: { flex: 1 },
  continueCta: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.gold2, marginBottom: 3 },
  continueTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, letterSpacing: -0.2 },
  continueArrow: { fontSize: 16, color: colors.gold2 },

  completeBanner: { padding: 20, borderRadius: 12, backgroundColor: 'rgba(196,150,58,0.08)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', alignItems: 'center', gap: 6 },
  completeIcon: { fontSize: 32 },
  completeTitle: { fontSize: 18, fontWeight: '900', color: colors.gold2, letterSpacing: -0.4 },
  completeSub: { fontSize: 13, color: colors.muted },
  ratingWrap: { marginTop: 10, alignItems: 'center', gap: 8 },
  ratingLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  ratingThanks: { fontSize: 13, color: '#4ADE80', fontWeight: '600' },

  sectionControls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  sectionControlsLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted },
  expandAllBtn: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.gold2 },

  section: { borderBottomWidth: 1, borderBottomColor: colors.border },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingVertical: 18, backgroundColor: colors.bg1 },
  sectionLeft: { flex: 1, gap: 4 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.2 },
  sectionTitleDone: { color: colors.muted },
  sectionDoneIcon: { fontSize: 13, color: colors.gold2 },
  sectionMetaRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  sectionMeta: { fontSize: 11, color: colors.dim, fontFamily: 'Courier New' },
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
  videoTag: { fontFamily: 'Courier New', fontSize: 9, color: '#60A5FA', letterSpacing: 0.5 },
  contentTag: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, letterSpacing: 0.5 },
  nextTag: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold, letterSpacing: 1.5, backgroundColor: 'rgba(196,150,58,0.12)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  lessonArrow: { fontSize: 12, color: colors.dim },
})
