import { useState, useRef, useEffect, useMemo } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Dimensions, Linking } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { ONBOARDING_SEEN_KEY } from './index'
import { AppAlert as Alert } from '../../lib/alert'
// Création de compte = sur le SITE (email+mdp+question de sécurité). L'app NE crée
// jamais de compte → pour un NOUVEL utilisateur, la porte d'entrée est le signup web.
import { SIGNUP_URL } from '../../lib/links'

// Mémorise que l'onboarding a été vu, PUIS navigue — l'index n'y renverra plus.
function leaveOnboarding(dest: '/(auth)/login') {
  SecureStore.setItemAsync(ONBOARDING_SEEN_KEY, '1').catch(() => {})
  router.replace(dest)
}
import { palette, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { useLang } from '../../lib/LanguageContext'
import Icon, { type IconName } from '../../lib/Icon'

const { width } = Dimensions.get('window')

type Slide = {
  icon: IconName
  accent: string
  ring: string
  title: string
  subtitle: string
  body: string
  bullets: string[]
  tag: string
}

// Visuels par slide — icônes VECTORIELLES or (lib/Icon.tsx, react-native-svg). Fini les
// emoji couleur : leur glyphe ignore la teinte (`color`) et cassait l'identité OR/NOIR.
// Chaque icône est cohérente avec le thème du slide : plateforme, cours, podcasts,
// réseau/global, hors-ligne, décollage. `accent` teinte l'icône (uni) et reste DANS la
// palette de marque (nuances d'or + neutres) — plus de violet/bleu/vert/orange.
const SLIDE_VISUALS: { icon: IconName; accent: string; ring: string }[] = [
  { icon: 'crown',    accent: colors.gold,     ring: 'rgba(196,150,58,0.15)' },
  { icon: 'book',     accent: colors.gold3,    ring: 'rgba(242,206,144,0.15)' },
  { icon: 'podcasts', accent: palette.muted,    ring: 'rgba(136,141,146,0.15)' },
  { icon: 'globe',    accent: palette.fg2,      ring: 'rgba(217,217,217,0.12)' },
  { icon: 'download', accent: palette.brandDim, ring: 'rgba(139,106,40,0.18)' },
  { icon: 'rocket',   accent: colors.gold2,    ring: 'rgba(232,184,75,0.18)' },
]

export default function OnboardingScreen() {
  const { t } = useLang()
  const [step, setStep] = useState(0)
  const fadeAnim = useRef(new Animated.Value(1)).current
  const slideAnim = useRef(new Animated.Value(0)).current
  const scaleAnim = useRef(new Animated.Value(1)).current
  const pulse = useRef(new Animated.Value(1)).current

  const SLIDES = useMemo<Slide[]>(() => SLIDE_VISUALS.map((v, i) => {
    const n = i + 1
    return {
      ...v,
      tag:      (t as any)[`slide${n}Tag`],
      title:    (t as any)[`slide${n}Title`],
      subtitle: (t as any)[`slide${n}Subtitle`],
      body:     (t as any)[`slide${n}Body`],
      bullets:  [1, 2, 3, 4].map(b => (t as any)[`slide${n}Bullet${b}`] ?? '').filter(Boolean),
    }
  }), [t])

  const slide = SLIDES[step]
  const isLast = step === SLIDES.length - 1

  // Nouvel utilisateur SANS compte : ouvre l'inscription sur le site, puis prépare
  // l'écran de connexion (au retour du navigateur, il n'a plus qu'à se connecter).
  async function openSignup() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await Linking.openURL(SIGNUP_URL)
    } catch {
      // Aucun navigateur pour prendre l'intent : le tap ne doit pas rester sans effet.
      // On affiche l'adresse (recopiable) et on reste sur l'onboarding pour réessayer.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.onboardingCreateAccount, SIGNUP_URL)
      return
    }
    leaveOnboarding('/(auth)/login')
  }

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 1800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true }),
      ])
    )
    loop.start()
    return () => { loop.stop(); pulse.setValue(1) }
  }, [])

  function animateToStep(nextStep: number) {
    Haptics.selectionAsync()
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: -24, duration: 160, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 0.95, duration: 160, useNativeDriver: true }),
    ]).start(() => {
      setStep(nextStep)
      slideAnim.setValue(24)
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }),
        Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 12 }),
      ]).start()
    })
  }

  return (
    <View style={s.root}>
      <View style={[s.bgRingOuter, { borderColor: slide.ring }]} />
      <View style={[s.bgRingInner, { borderColor: slide.ring }]} />

      <View style={s.topBar}>
        <Text style={s.brand}>MARCUS VANCE</Text>
        <View style={s.topRight}>
          <LanguageSwitcher compact />
          {!isLast && (
            <TouchableOpacity onPress={() => leaveOnboarding('/(auth)/login')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={s.skipText}>{t.onboardingSkip}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <Animated.View style={[s.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }, { scale: scaleAnim }] }]}>
        <View style={[s.tag, { backgroundColor: slide.ring, borderColor: slide.accent + '40' }]}>
          <Text style={[s.tagText, { color: slide.accent }]}>{slide.tag}</Text>
        </View>

        <Animated.View style={[s.iconOuter, { borderColor: slide.ring, transform: [{ scale: pulse }] }]}>
          <View style={[s.iconInner, { backgroundColor: slide.ring, borderColor: slide.accent + '30' }]}>
            <Icon name={slide.icon} size={38} color={slide.accent} />
          </View>
        </Animated.View>

        <View style={s.textBlock}>
          <Text style={s.title}>{slide.title}</Text>
          <Text style={[s.subtitle, { color: slide.accent }]}>{slide.subtitle}</Text>
          <Text style={s.body}>{slide.body}</Text>
        </View>

        <View style={[s.bulletBox, { borderColor: slide.accent + '25', backgroundColor: slide.ring }]}>
          {slide.bullets.map((b, i) => (
            <View key={i} style={s.bulletRow}>
              <View style={[s.bulletDot, { backgroundColor: slide.accent }]} />
              <Text style={s.bulletText}>{b}</Text>
            </View>
          ))}
        </View>
      </Animated.View>

      <View style={s.dots}>
        {SLIDES.map((_, i) => (
          <View
            key={i}
            style={[s.dot, i === step && s.dotActive, i === step && { backgroundColor: slide.accent }]}
          />
        ))}
      </View>

      <View style={s.actions}>
        {isLast ? (
          <>
            {/* Compte créé sur le SITE (email+mdp). L'app NE crée jamais de compte, mais
                un NOUVEL utilisateur DOIT pouvoir entrer : action PRINCIPALE = créer un
                compte (ouvre le signup web) ; action secondaire = se connecter (déjà inscrit).
                Libellé `onboardingCreateAccount` (« Créer mon compte → ») et pas le
                `createAccountBtn` du login : ici c'est un engagement, pas un renvoi. */}
            <TouchableOpacity
              style={[s.btn, { backgroundColor: slide.accent }]}
              onPress={openSignup}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t.onboardingCreateAccount}
              accessibilityHint={t.createAccountWebHint}
            >
              <Text style={s.btnText}>{t.onboardingCreateAccount}</Text>
            </TouchableOpacity>
            <Text style={s.webHint}>{t.createAccountWebHint}</Text>
            <TouchableOpacity
              style={s.btnSecondary}
              onPress={() => { Haptics.selectionAsync(); leaveOnboarding('/(auth)/login') }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t.onboardingLogin}
            >
              <Text style={s.btnSecondaryText}>{t.onboardingLogin}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            style={[s.btn, { backgroundColor: slide.accent }]}
            onPress={() => animateToStep(step + 1)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t.next}
          >
            <Text style={s.btnText}>{t.next} →</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, justifyContent: 'space-between', paddingBottom: 44 },

  bgRingOuter: { position: 'absolute', top: '15%', alignSelf: 'center', width: 300, height: 300, borderRadius: 150, borderWidth: 1 },
  bgRingInner: { position: 'absolute', top: '19%', alignSelf: 'center', width: 190, height: 190, borderRadius: 95, borderWidth: 1 },

  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 60, paddingHorizontal: 28 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.dim },
  skipText: { fontSize: 13, color: colors.dim },
  noCCRow: { alignItems: 'center', marginTop: -4 },
  noCCText: { fontSize: 12, color: colors.dim, letterSpacing: 0.2 },

  content: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },

  tag: { borderWidth: 1, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 5 },
  tagText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3 },

  iconOuter: { width: 110, height: 110, borderRadius: 55, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconInner: { width: 80, height: 80, borderRadius: 40, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  textBlock: { alignItems: 'center', gap: 4 },
  title: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.8, textAlign: 'center' },
  subtitle: { fontSize: 13, fontWeight: '600', textAlign: 'center', letterSpacing: 0.1 },
  body: { fontSize: 13, color: colors.muted, lineHeight: 20, textAlign: 'center', marginTop: 2 },

  bulletBox: { width: '100%', borderWidth: 1, borderRadius: 14, padding: 14, gap: 9 },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  bulletText: { color: colors.fg, fontSize: 13, flex: 1, lineHeight: 18 },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 20 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.border },
  dotActive: { width: 20, height: 5 },

  actions: { paddingHorizontal: 28, gap: 12 },
  btn: { borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15, letterSpacing: -0.2 },
  btnSecondary: { paddingVertical: 13, alignItems: 'center' },
  btnSecondaryText: { color: colors.muted, fontSize: 14 },
  webHint: { fontSize: 12, color: colors.dim, textAlign: 'center', letterSpacing: 0.2, marginTop: -2 },
})
