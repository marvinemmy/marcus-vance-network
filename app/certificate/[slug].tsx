import { useEffect, useState, useRef } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, ActivityIndicator, Image, Dimensions } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import { api } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import { haptics } from '../../lib/haptics'
import { palette, fontSize, fontFamily, sp, radius } from '../../lib/design'
import { shareViewAsImage } from '../../lib/shareCard'

/**
 * Certificat de réussite (idée SkillQuest — boucle virale). 100 % app-side :
 * nom (profil) + cours + date, aucun chiffre fabriqué. Partage natif texte +
 * lien marcusvance.com pour ramener du trafic. L'ID de certificat est DÉTERMINISTE
 * (dérivé du slug + année) — pas de nombre aléatoire qui changerait à chaque ouverture.
 *
 * Rendu PREMIUM : fond cinématique or (cine_2_certificate.jpg) derrière un cadre
 * doré à double filet, animation d'entrée, et bouton Partager proéminent (acquisition
 * gratuite : un certificat qu'on a envie de montrer ramène de nouveaux inscrits).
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
  const bgOpacity = useRef(new Animated.Value(0)).current
  const btnPulse = useRef(new Animated.Value(1)).current
  // Réf de capture : la carte de certificat rendue en IMAGE pour le partage.
  const certRef = useRef<any>(null)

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
      // Célébration à l'ouverture : le certificat est un moment de fierté.
      haptics.unlock()
      Animated.parallel([
        Animated.timing(bgOpacity, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, tension: 90, friction: 9, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]).start()
      // Battement doux du bouton Partager pour attirer l'œil (boucle virale).
      Animated.loop(
        Animated.sequence([
          Animated.timing(btnPulse, { toValue: 1.03, duration: 1100, useNativeDriver: true }),
          Animated.timing(btnPulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        ])
      ).start()
    }
  }, [loading])

  const dateStr = new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : lang, {
    year: 'numeric', month: 'long', day: 'numeric',
  })
  const id = certId(slug ?? '')

  async function share() {
    haptics.success()
    // Partage l'IMAGE du certificat (repli texte si le build n'a pas encore view-shot).
    const fallback = `🎓 ${courseTitle} — Marcus Vance Network\n${name}\n${id}\nmarcusvance.com`
    await shareViewAsImage(certRef, fallback, t.courseShareAchievement)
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
      {/* Fond cinématique or plein écran, tamisé pour garder le certificat lisible */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: bgOpacity }]} pointerEvents="none">
        <Image
          source={require('../../assets/cinematics/cine_2_certificate.jpg')}
          style={s.bgImg}
          resizeMode="cover"
        />
        <View style={s.bgScrim} />
        <View style={s.bgGlow} />
      </Animated.View>

      <View style={s.header}>
        <TouchableOpacity onPress={() => { haptics.light(); router.back() }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={share} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.shareLink}>🔗 {t.courseShareAchievement}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Animated.View ref={certRef} collapsable={false} style={[s.cert, { transform: [{ scale }], opacity }]}>
          <View style={s.certInner}>
            <View style={s.cornerTL} />
            <View style={s.cornerTR} />
            <View style={s.cornerBL} />
            <View style={s.cornerBR} />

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
          </View>
        </Animated.View>

        <Animated.View style={{ width: '100%', transform: [{ scale: btnPulse }] }}>
          <TouchableOpacity style={s.shareBtn} onPress={share} activeOpacity={0.85}>
            <Text style={s.shareBtnIcon}>🔗</Text>
            <Text style={s.shareBtnText}>{t.courseShareAchievement}</Text>
          </TouchableOpacity>
        </Animated.View>
        <Text style={s.shareHint}>marcusvance.com</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const { height: SCREEN_H } = Dimensions.get('window')
const GOLD = '#E8B84B'
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  bgImg: { width: '100%', height: '100%' },
  bgScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5,6,9,0.80)' },
  bgGlow: {
    position: 'absolute', top: -SCREEN_H * 0.1, alignSelf: 'center',
    width: 320, height: 320, borderRadius: 160, backgroundColor: 'rgba(232,184,75,0.10)',
  },

  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[5], paddingVertical: sp[3] },
  back: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },
  shareLink: { fontSize: fontSize.sm, color: palette.brandLight, fontFamily: fontFamily.sansBold },
  scroll: { padding: sp[5], gap: sp[6], alignItems: 'center' },

  cert: {
    width: '100%', backgroundColor: 'rgba(14,15,19,0.92)',
    borderWidth: 2, borderColor: GOLD + '99', borderRadius: radius.lg,
    padding: sp[3],
    // Halo doré autour du cadre.
    shadowColor: GOLD, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 28, elevation: 14,
  },
  certInner: {
    borderWidth: 1, borderColor: GOLD + '55', borderRadius: radius.md,
    paddingVertical: sp[7], paddingHorizontal: sp[5], alignItems: 'center', gap: sp[3],
    position: 'relative',
  },
  // Coins dorés décoratifs (façon diplôme).
  cornerTL: { position: 'absolute', top: 8, left: 8, width: 16, height: 16, borderTopWidth: 2, borderLeftWidth: 2, borderColor: GOLD },
  cornerTR: { position: 'absolute', top: 8, right: 8, width: 16, height: 16, borderTopWidth: 2, borderRightWidth: 2, borderColor: GOLD },
  cornerBL: { position: 'absolute', bottom: 8, left: 8, width: 16, height: 16, borderBottomWidth: 2, borderLeftWidth: 2, borderColor: GOLD },
  cornerBR: { position: 'absolute', bottom: 8, right: 8, width: 16, height: 16, borderBottomWidth: 2, borderRightWidth: 2, borderColor: GOLD },

  brand: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 4, color: GOLD, textAlign: 'center' },
  rule: { width: 90, height: 1, backgroundColor: GOLD + '55', marginVertical: sp[1] },
  seal: { fontSize: 46 },
  certifies: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted, textTransform: 'uppercase' },
  name: { fontSize: fontSize.h2, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center', letterSpacing: -0.5 },
  completed: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted, textTransform: 'uppercase', marginTop: sp[1] },
  course: { fontSize: fontSize.h4, fontFamily: fontFamily.sansBold, color: GOLD, textAlign: 'center', lineHeight: 24 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginTop: sp[1] },
  metaCol: { alignItems: 'center', flex: 1, gap: 2 },
  metaLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1.5, color: palette.dim },
  metaVal: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.fg2 ?? palette.fg },

  shareBtn: {
    width: '100%', backgroundColor: GOLD, borderRadius: radius.full,
    paddingVertical: sp[4] + 2, alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: sp[2],
    shadowColor: GOLD, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.5, shadowRadius: 18, elevation: 10,
  },
  shareBtnIcon: { fontSize: fontSize.lg },
  shareBtnText: { color: '#0A0A0A', fontFamily: fontFamily.sansBlack, fontSize: fontSize.md, letterSpacing: 0.2 },
  shareHint: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.dim, marginTop: -sp[3] },
})
