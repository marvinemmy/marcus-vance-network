import { useEffect, useState, useRef } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Animated, Linking, Image } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import EmptyState from '../../components/EmptyState'

type Lesson = {
  id: string
  title: string
  content: string | null
  lesson_type: string | null
  sort_order: number
}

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
  const words = text.trim().split(/\s+/).length
  return Math.max(1, Math.ceil(words / 200))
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
    const trimmed = line.trim()
    if (!trimmed) { numberedCount = 0; continue }

    if (/^### /.test(trimmed)) {
      blocks.push({ type: 'h3', text: trimmed.replace(/^### /, '') })
    } else if (/^## /.test(trimmed)) {
      blocks.push({ type: 'h2', text: trimmed.replace(/^## /, '') })
    } else if (/^# /.test(trimmed)) {
      blocks.push({ type: 'h1', text: trimmed.replace(/^# /, '') })
    } else if (/^---+$/.test(trimmed)) {
      blocks.push({ type: 'divider' })
    } else if (/^> /.test(trimmed)) {
      blocks.push({ type: 'blockquote', text: trimmed.replace(/^> /, '') })
    } else if (/^[-*•] /.test(trimmed)) {
      blocks.push({ type: 'bullet', text: trimmed.replace(/^[-*•] /, '') })
    } else if (/^\d+\. /.test(trimmed)) {
      numberedCount++
      blocks.push({ type: 'numbered', text: trimmed.replace(/^\d+\. /, ''), num: numberedCount })
    } else {
      // Detect YouTube URLs in text
      const vidId = extractVideoId(trimmed)
      if (vidId) {
        blocks.push({ type: 'video', url: trimmed.replace(/^\[VIDEO\]\(|\)$/g, ''), videoId: vidId })
      } else {
        blocks.push({ type: 'paragraph', segments: parseInline(trimmed) })
      }
    }
  }
  return blocks
}

function RichText({ segments }: { segments: Segment[] }) {
  return (
    <Text style={r.para}>
      {segments.map((seg, i) => {
        if (seg.url) {
          return (
            <Text
              key={i}
              style={r.link}
              onPress={() => Linking.openURL(seg.url!).catch(() => {})}
            >
              {seg.text}
            </Text>
          )
        }
        return (
          <Text
            key={i}
            style={[
              seg.bold ? r.bold : undefined,
              seg.italic ? r.italic : undefined,
              seg.code ? r.code : undefined,
            ]}
          >
            {seg.text}
          </Text>
        )
      })}
    </Text>
  )
}

export default function LessonScreen() {
  const { id, courseSlug } = useLocalSearchParams<{ id: string; courseSlug?: string }>()
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [loading, setLoading] = useState(true)
  const [completed, setCompleted] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [nextLesson, setNextLesson] = useState<{ id: string; title: string } | null>(null)
  const celebScale = useRef(new Animated.Value(1)).current
  const celebOpacity = useRef(new Animated.Value(0)).current

  useEffect(() => {
    async function load() {
      const [lessonRes, { data: { user } }] = await Promise.all([
        supabase.from('lessons').select('id, title, content, sort_order, lesson_type').eq('id', id).single(),
        supabase.auth.getUser(),
      ])
      setLesson(lessonRes.data)
      if (user) {
        setUserId(user.id)
        const { data: prog } = await supabase
          .from('lesson_progress').select('lesson_id').eq('user_id', user.id).eq('lesson_id', id).single()
        setCompleted(!!prog)

        // Fetch next lesson from same course via course endpoint
        if (courseSlug && lessonRes.data) {
          try {
            const API = (process.env.EXPO_PUBLIC_API_URL ?? 'http://34.9.153.144').trim()
            const tok = await (await import('expo-secure-store')).getItemAsync('elise_access_token')
            const courseRes = await fetch(`${API}/api/courses/${encodeURIComponent(courseSlug)}`, {
              headers: tok ? { Authorization: `Bearer ${tok}` } : {},
            })
            if (courseRes.ok) {
              const courseData = await courseRes.json()
              const sections: any[] = courseData.course_sections ?? []
              const allLessons: any[] = []
              for (const sec of [...sections].sort((a: any, b: any) => a.sort_order - b.sort_order)) {
                allLessons.push(...[...(sec.lessons ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order))
              }
              const idx = allLessons.findIndex((l: any) => l.id === id)
              if (idx !== -1 && idx < allLessons.length - 1) {
                setNextLesson({ id: allLessons[idx + 1].id, title: allLessons[idx + 1].title })
              }
            }
          } catch {}
        }
      }
      setLoading(false)
    }
    load()
  }, [id, courseSlug])

  async function toggleComplete() {
    if (!userId || !lesson) return
    const next = !completed
    setCompleted(next)

    if (next) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      celebOpacity.setValue(1)
      Animated.sequence([
        Animated.spring(celebScale, { toValue: 1.15, useNativeDriver: true, tension: 200, friction: 6 }),
        Animated.spring(celebScale, { toValue: 1, useNativeDriver: true, tension: 100, friction: 8 }),
        Animated.timing(celebOpacity, { toValue: 0, duration: 600, delay: 800, useNativeDriver: true }),
      ]).start()
      await supabase.from('lesson_progress').upsert({ user_id: userId, lesson_id: lesson.id, completed_at: new Date().toISOString() })
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      await supabase.from('lesson_progress').delete().eq('user_id', userId).eq('lesson_id', lesson.id)
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← Retour</Text></TouchableOpacity>
        </View>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </SafeAreaView>
    )
  }

  if (!lesson) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← Retour</Text></TouchableOpacity>
        </View>
        <EmptyState icon="📄" title="Leçon introuvable" subtitle="Cette leçon n'existe pas ou a été supprimée." variant="empty" />
      </SafeAreaView>
    )
  }

  const blocks = lesson.content ? parseMarkdown(lesson.content) : []
  const hasVideo = blocks.some(b => b.type === 'video')
  const readTime = lesson.content ? estimateReadTime(lesson.content) : 0

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.back}>← Retour</Text>
        </TouchableOpacity>
        <Animated.View style={{ transform: [{ scale: celebScale }] }}>
          <TouchableOpacity style={[s.doneBtn, completed && s.doneBtnActive]} onPress={toggleComplete}>
            <Text style={[s.doneBtnText, completed && s.doneBtnTextActive]}>
              {completed ? '✓ Terminé' : 'Marquer terminé'}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* Completion flash overlay */}
      <Animated.View style={[s.celebOverlay, { opacity: celebOpacity }]} pointerEvents="none">
        <Text style={s.celebText}>✓</Text>
      </Animated.View>

      <ScrollView
        contentContainerStyle={[s.scroll, blocks.length === 0 && s.scrollGrow]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero */}
        <View style={s.hero}>
          <Text style={s.title}>{lesson.title}</Text>
          <View style={s.metaRow}>
            {hasVideo && (
              <View style={[s.metaChip, s.videoChip]}>
                <Text style={[s.metaChipText, s.videoChipText]}>▶ Vidéo</Text>
              </View>
            )}
            {lesson.content && (
              <View style={s.metaChip}>
                <Text style={s.metaChipText}>{hasVideo ? '📄 Texte + vidéo' : '📄 Texte'}</Text>
              </View>
            )}
            {readTime > 0 && (
              <View style={s.metaChip}>
                <Text style={s.metaChipText}>⏱ {readTime} min</Text>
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
                <TouchableOpacity
                  key={i}
                  style={r.videoCard}
                  onPress={() => Linking.openURL(block.url).catch(() => {})}
                  activeOpacity={0.85}
                >
                  <View style={r.videoThumbWrap}>
                    <Image
                      source={{ uri: `https://img.youtube.com/vi/${block.videoId}/hqdefault.jpg` }}
                      style={r.videoThumb}
                      resizeMode="cover"
                    />
                    <View style={r.videoOverlay}>
                      <View style={r.videoPlayBtn}><Text style={r.videoPlayIcon}>▶</Text></View>
                    </View>
                  </View>
                  <Text style={r.videoLabel}>Ouvrir la vidéo →</Text>
                </TouchableOpacity>
              )
              if (block.type === 'paragraph') return <RichText key={i} segments={block.segments} />
              return null
            })}
          </View>
        ) : (
          <View style={s.noContent}>
            <EmptyState
              icon="📄"
              title="Contenu à venir"
              subtitle="Le contenu de cette leçon sera disponible prochainement."
              variant="empty"
            />
          </View>
        )}

        {/* Completion CTA at bottom */}
        {blocks.length > 0 && (
          <TouchableOpacity
            style={[s.completeCta, completed && s.completeCtaDone]}
            onPress={toggleComplete}
            activeOpacity={0.8}
          >
            <Text style={[s.completeCtaText, completed && s.completeCtaTextDone]}>
              {completed ? '✓ Leçon terminée — appuyer pour marquer non-terminée' : 'Marquer cette leçon comme terminée →'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Leçon suivante — affiché après complétion */}
        {completed && nextLesson && (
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
                <Text style={s.nextLessonLabel}>LEÇON SUIVANTE</Text>
                <Text style={s.nextLessonTitle} numberOfLines={2}>{nextLesson.title}</Text>
              </View>
              <Text style={s.nextLessonArrow}>→</Text>
            </View>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const r = StyleSheet.create({
  h1: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, lineHeight: 28, marginTop: 16, marginBottom: 8 },
  h2: { fontSize: 18, fontWeight: '800', color: colors.fg, letterSpacing: -0.3, lineHeight: 24, marginTop: 14, marginBottom: 6 },
  h3: { fontSize: 15, fontWeight: '700', color: colors.fg2, marginTop: 12, marginBottom: 4 },
  para: { fontSize: 15, color: colors.muted, lineHeight: 26, marginBottom: 4 },
  bold: { fontWeight: '800', color: colors.fg },
  italic: { fontStyle: 'italic', color: colors.fg2 },
  code: { fontFamily: 'Courier New', fontSize: 13, color: colors.gold2, backgroundColor: 'rgba(196,150,58,0.08)', paddingHorizontal: 4, borderRadius: 3 },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: 16 },
  link: { color: colors.info, textDecorationLine: 'underline' },
  blockquote: { borderLeftWidth: 3, borderLeftColor: colors.gold, paddingLeft: 14, paddingVertical: 4, backgroundColor: 'rgba(196,150,58,0.05)', borderRadius: 4, marginVertical: 4 },
  blockquoteText: { fontSize: 14, color: colors.fg2, lineHeight: 22, fontStyle: 'italic' },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 6 },
  bulletDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold, marginTop: 10, flexShrink: 0 },
  numText: { fontFamily: 'Courier New', fontSize: 13, color: colors.gold2, minWidth: 20, marginTop: 5 },
  bulletText: { flex: 1, fontSize: 15, color: colors.muted, lineHeight: 24 },

  videoCard: { borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(96,165,250,0.25)', backgroundColor: colors.bg2, marginVertical: 8 },
  videoThumbWrap: { position: 'relative', width: '100%', aspectRatio: 16 / 9 },
  videoThumb: { width: '100%', height: '100%', backgroundColor: colors.bg2 },
  videoOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  videoPlayBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  videoPlayIcon: { fontSize: 22, color: '#0A0A0A', marginLeft: 4 },
  videoLabel: { fontFamily: 'Courier New', fontSize: 10, color: '#60A5FA', letterSpacing: 1, textAlign: 'center', paddingVertical: 10 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { color: colors.gold2, fontSize: 14 },
  doneBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 7 },
  doneBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  doneBtnText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5, color: colors.muted },
  doneBtnTextActive: { color: colors.gold2 },

  celebOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 99 },
  celebText: { fontSize: 80, opacity: 0.15 },

  scroll: { paddingBottom: 60 },
  scrollGrow: { flexGrow: 1 },
  hero: { padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 14 },
  title: { fontSize: 24, fontWeight: '900', color: colors.fg, letterSpacing: -0.6, lineHeight: 30 },
  metaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  metaChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5 },
  metaChipText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  videoChip: { borderColor: 'rgba(96,165,250,0.3)', backgroundColor: 'rgba(96,165,250,0.06)' },
  videoChipText: { color: '#60A5FA' },

  content: { padding: 24, gap: 8 },
  noContent: { flex: 1 },

  completeCta: {
    margin: 24, marginBottom: 12, padding: 18, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.bg1, alignItems: 'center',
  },
  completeCtaDone: { borderColor: 'rgba(196,150,58,0.3)', backgroundColor: 'rgba(196,150,58,0.06)' },
  completeCtaText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted, textAlign: 'center' },
  completeCtaTextDone: { color: colors.gold2 },
  nextLessonBtn: {
    marginHorizontal: 24, marginBottom: 32,
    borderRadius: 16, backgroundColor: colors.gold,
    overflow: 'hidden',
  },
  nextLessonInner: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 18, gap: 14,
  },
  nextLessonLeft: { flex: 1 },
  nextLessonLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: '#0A0A0A', opacity: 0.6, marginBottom: 4 },
  nextLessonTitle: { fontSize: 15, fontWeight: '800', color: '#0A0A0A', letterSpacing: -0.3 },
  nextLessonArrow: { fontSize: 20, color: '#0A0A0A', fontWeight: '900' },
})
