import { useState, useRef, useEffect } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Dimensions } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { colors } from '../../lib/theme'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { useLang } from '../../lib/LanguageContext'

const { width } = Dimensions.get('window')

type Slide = {
  icon: string
  accent: string
  ring: string
  title: string
  subtitle: string
  body: string
  bullets: string[]
  tag: string
}

const SLIDES: Slide[] = [
  {
    icon: '◈',
    accent: colors.gold,
    ring: 'rgba(196,150,58,0.15)',
    tag: 'PLATEFORME',
    title: 'Marcus Vance',
    subtitle: "L'académie des entrepreneurs ambitieux",
    body: "Accès illimité à un écosystème complet conçu pour transformer votre vision en résultats concrets.",
    bullets: [
      '877 formations structurées',
      'Podcasts exclusifs haute valeur',
      'Réseau P2P d\'entrepreneurs actifs',
      'Zéro intermédiaire — vos données vous appartiennent',
    ],
  },
  {
    icon: '▦',
    accent: '#A78BFA',
    ring: 'rgba(167,139,250,0.15)',
    tag: 'FORMATIONS',
    title: 'Cours & Formations',
    subtitle: 'Apprenez des meilleurs, appliquez dès demain',
    body: "Des formations actionnables sur les domaines qui font la différence pour les entrepreneurs.",
    bullets: [
      'Entrepreneuriat & création d\'entreprise',
      'Finance, investissement & gestion de trésorerie',
      'Marketing digital & acquisition clients',
      'Développement personnel & leadership',
    ],
  },
  {
    icon: '◉',
    accent: '#38BDF8',
    ring: 'rgba(56,189,248,0.15)',
    tag: 'PODCASTS',
    title: 'Podcasts Exclusifs',
    subtitle: 'Les coulisses des success stories',
    body: "Des épisodes premium avec des entrepreneurs qui ont réellement construit et scalé leurs affaires.",
    bullets: [
      'Interviews de fondateurs ayant levé +1M€',
      'Stratégies testées et validées sur le terrain',
      'Contenus inédits non diffusés ailleurs',
      'Nouveaux épisodes chaque semaine',
    ],
  },
  {
    icon: '⬡',
    accent: '#4ADE80',
    ring: 'rgba(74,222,128,0.15)',
    tag: 'RÉSEAU P2P',
    title: 'Réseau & Communauté',
    subtitle: 'Votre implication crée votre accès',
    body: "Le réseau P2P Marcus Vance récompense les membres actifs avec un accès progressif à du contenu exclusif.",
    bullets: [
      'Score de contribution accumulé à chaque leçon',
      'Débloquez du contenu rare en étant actif',
      'Connectez-vous avec d\'autres membres premium',
      'Votre nœud P2P renforce la plateforme collective',
    ],
  },
  {
    icon: '↓',
    accent: '#FB923C',
    ring: 'rgba(251,146,60,0.15)',
    tag: 'OFFLINE',
    title: 'Mode hors ligne',
    subtitle: 'Apprenez partout, même sans réseau',
    body: "Téléchargez vos contenus préférés et continuez d'apprendre en avion, en déplacement, ou en zone sans signal.",
    bullets: [
      'Podcasts et cours téléchargeables en un tap',
      'Progression synchronisée au retour en ligne',
      'Aucune interruption, aucune excuse',
      'Stockage optimisé pour ne pas saturer votre téléphone',
    ],
  },
  {
    icon: '✦',
    accent: colors.gold2,
    ring: 'rgba(224,184,106,0.18)',
    tag: 'DÉMARRER',
    title: 'Prêt à décoller ?',
    subtitle: 'Rejoignez les entrepreneurs qui passent à l\'action',
    body: "Créez votre compte en 2 minutes et commencez immédiatement avec votre clé de licence.",
    bullets: [
      'Accès instantané après activation de votre licence',
      'Profil sécurisé — aucun stockage chez des tiers',
      'Progression sauvegardée et synchronisée',
      'Support disponible via marcusvance.com',
    ],
  },
]

export default function OnboardingScreen() {
  const { t } = useLang()
  const [step, setStep] = useState(0)
  const fadeAnim = useRef(new Animated.Value(1)).current
  const slideAnim = useRef(new Animated.Value(0)).current
  const scaleAnim = useRef(new Animated.Value(1)).current
  const pulse = useRef(new Animated.Value(1)).current

  const slide = SLIDES[step]
  const isLast = step === SLIDES.length - 1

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
            <TouchableOpacity onPress={() => router.replace('/(auth)/login')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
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
            <Text style={[s.icon, { color: slide.accent }]}>{slide.icon}</Text>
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
            <TouchableOpacity
              style={[s.btn, { backgroundColor: slide.accent }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); router.replace('/(auth)/register') }}
              activeOpacity={0.85}
            >
              <Text style={s.btnText}>{t.onboardingCreateAccount}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.btnSecondary} onPress={() => router.replace('/(auth)/login')}>
              <Text style={s.btnSecondaryText}>{t.onboardingLogin}</Text>
            </TouchableOpacity>
            <View style={s.noCCRow}>
              <Text style={s.noCCText}>🔒 {t.noCC}</Text>
            </View>
          </>
        ) : (
          <TouchableOpacity
            style={[s.btn, { backgroundColor: slide.accent }]}
            onPress={() => animateToStep(step + 1)}
            activeOpacity={0.85}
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
  brand: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 4, color: colors.dim },
  skipText: { fontSize: 13, color: colors.dim },
  noCCRow: { alignItems: 'center', marginTop: -4 },
  noCCText: { fontSize: 12, color: colors.dim, letterSpacing: 0.2 },

  content: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },

  tag: { borderWidth: 1, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 5 },
  tagText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3 },

  iconOuter: { width: 110, height: 110, borderRadius: 55, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconInner: { width: 80, height: 80, borderRadius: 40, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 34 },

  textBlock: { alignItems: 'center', gap: 4 },
  title: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.8, textAlign: 'center' },
  subtitle: { fontSize: 13, fontWeight: '600', textAlign: 'center', letterSpacing: 0.1 },
  body: { fontSize: 13, color: colors.muted, lineHeight: 20, textAlign: 'center', marginTop: 2 },

  bulletBox: { width: '100%', borderWidth: 1, borderRadius: 14, padding: 14, gap: 9 },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  bulletText: { color: colors.fg2, fontSize: 13, flex: 1, lineHeight: 18 },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 20 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.border },
  dotActive: { width: 20, height: 5 },

  actions: { paddingHorizontal: 28, gap: 12 },
  btn: { borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15, letterSpacing: -0.2 },
  btnSecondary: { paddingVertical: 13, alignItems: 'center' },
  btnSecondaryText: { color: colors.muted, fontSize: 14 },
})
