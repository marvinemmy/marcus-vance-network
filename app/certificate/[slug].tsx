import { useEffect, useState, useRef } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Share, Animated, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import { palette, fontSize, fontFamily, sp, radius } from '../../lib/design'

/**
 * Certificat de réussite (idée SkillQuest — boucle virale). 100 % app-side :
 * nom (profil) + cours + date, aucun chiffre fabriqué. Partage natif texte +
 * lien marcusvance.com pour ramener du trafic. L'ID de certificat est DÉTERMINISTE
 * (dérivé du slug + année) — pas de nombre aléatoire qui changerait à chaque ouverture.
 */
function certId(slug: string): string {
  let h = 0
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) & 0xffffff
  const year = new Date().getFullYear()
  return `MVN-${year}-${h.toString(36).toUpperCase().padStart(5, '0').slice(0, 5)}`
}

export default function CertificateScreen() {
  const { t, lang } = useLang()
  const { slug, title } = useLocalSearchParams<{ slug: string; title?: string }>()
  const [courseTitle, setCourseTitle] = useState(title ?? '')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const scale = useRef(new Animated.Value(0.9)).current
  const opacity = useRef(new Animated.Value(0)).current

  useEffect(() => {
    (async () => {
      try {
        const [prof, course] = await Promise.all([
          api('/api/profile').catch(() => null),
          title ? Promise.resolve(null) : api(`/api/courses/${encodeURIComponent(slug ?? '')}`).catch(() => null),
        ])
        if (prof) {
          const full = [prof.first_name, prof.last_name].filter(Boolean).join(' ').trim()
          setName(full || prof.first_name || '')
        }
        if (course?.title) setCourseTitle(course.title)
      } finally {
        setLoading(false)
      }
    })()
  }, [slug])

  useEffect(() => {
    if (!loading) {
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, tension: 90, friction: 9, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]).start()
    }
  }, [loading])

  const dateStr = new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : lang, {
    year: 'numeric', month: 'long', day: 'numeric',
  })
  const id = certId(slug ?? '')

  async function share() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    await Share.share({
      message: `🎓 ${courseTitle} — Marcus Vance Network\n${name}\n${id}\nmarcusvance.com`,
    }).catch(() => {})
  }

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <ActivityIndicator color={palette.brandLight} style={{ marginTop: 80 }} />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={share} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.shareLink}>🔗 {t.courseShareAchievement ?? 'Share'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Animated.View style={[s.cert, { transform: [{ scale }], opacity }]}>
          <View style={s.certInner}>
            <Text style={s.brand}>MARCUS VANCE NETWORK</Text>
            <View style={s.rule} />
            <Text style={s.seal}>🏆</Text>

            <Text style={s.certifies}>{t.certCertifies}</Text>
            <Text style={s.name}>{name || '—'}</Text>
            <Text style={s.completed}>{t.certCompleted}</Text>
            <Text style={s.course}>{courseTitle || '—'}</Text>

            <View style={s.rule} />
            <View style={s.metaRow}>
              <View style={s.metaCol}>
                <Text style={s.metaLabel}>DATE</Text>
                <Text style={s.metaVal}>{dateStr}</Text>
              </View>
              <View style={s.metaCol}>
                <Text style={s.metaLabel}>ID</Text>
                <Text style={s.metaVal}>{id}</Text>
              </View>
            </View>
            <Text style={s.stars}>★★★★★</Text>
          </View>
        </Animated.View>

        <TouchableOpacity style={s.shareBtn} onPress={share} activeOpacity={0.85}>
          <Text style={s.shareBtnText}>🔗 {t.courseShareAchievement ?? 'Share'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  )
}

const GOLD = '#E8B84B'
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[5], paddingVertical: sp[3] },
  back: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },
  shareLink: { fontSize: fontSize.sm, color: palette.brandLight, fontFamily: fontFamily.sansBold },
  scroll: { padding: sp[5], gap: sp[6], alignItems: 'center' },

  cert: {
    width: '100%', backgroundColor: '#0E0F13',
    borderWidth: 2, borderColor: GOLD + '88', borderRadius: radius.lg,
    padding: sp[3],
  },
  certInner: {
    borderWidth: 1, borderColor: GOLD + '44', borderRadius: radius.md,
    paddingVertical: sp[7], paddingHorizontal: sp[5], alignItems: 'center', gap: sp[3],
  },
  brand: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 4, color: GOLD, textAlign: 'center' },
  rule: { width: 90, height: 1, backgroundColor: GOLD + '55', marginVertical: sp[1] },
  seal: { fontSize: 46 },
  certifies: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted, textTransform: 'uppercase' },
  name: { fontSize: fontSize.h2, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center', letterSpacing: -0.5 },
  completed: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted, textTransform: 'uppercase', marginTop: sp[1] },
  course: { fontSize: fontSize.h4, fontFamily: fontFamily.sansBold, color: GOLD, textAlign: 'center', lineHeight: 24 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginTop: sp[1] },
  metaCol: { alignItems: 'center', flex: 1, gap: 2 },
  metaLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 1.5, color: palette.dim },
  metaVal: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.fg2 ?? palette.fg },
  stars: { color: GOLD, fontSize: fontSize.md, letterSpacing: 3, marginTop: sp[2] },

  shareBtn: { width: '100%', backgroundColor: GOLD, borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center' },
  shareBtnText: { color: '#0A0A0A', fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, letterSpacing: 0.2 },
})
