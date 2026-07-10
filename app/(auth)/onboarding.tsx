import { useState, useRef, useEffect, useMemo } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Linking } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { ONBOARDING_SEEN_KEY } from './index'
import { AppAlert as Alert } from '../../lib/alert'
// Création de compte = sur le SITE (email+mdp+question de sécurité). L'app NE crée
// jamais de compte → pour un NOUVEL utilisateur, la porte d'entrée est le signup web.
// `signupUrl()` (et pas `SIGNUP_URL` brut) : la page de signup lit les `utm_*` pour
// attribuer l'inscription à l'écran qui l'a déclenchée. Sans eux, un inscrit venu de
// l'onboarding est compté comme trafic direct.
import { signupUrl } from '../../lib/links'

// Mémorise que l'onboarding a été vu, PUIS navigue — l'index n'y renverra plus.
function leaveOnboarding(dest: '/(auth)/login') {
  SecureStore.setItemAsync(ONBOARDING_SEEN_KEY, '1').catch(() => {})
  router.replace(dest)
}
import { palette } from '../../lib/design'
const colors = {
  bg: palette.bg, border: palette.border, fg: palette.fg,
  muted: palette.muted, dim: palette.dim,
}
import LanguageSwitcher from '../../components/LanguageSwitcher'
import { useLang } from '../../lib/LanguageContext'
import Icon, { type IconName } from '../../lib/Icon'

/** Langues écrites de droite à gauche — la flèche « suivant » doit pointer vers la gauche. */
const RTL_LANGS = new Set(['ar'])

type Slide = {
  icon: IconName
  accent: string
  ring: string
  text: string
  title: string
  subtitle: string
  body: string
  bullets: string[]
  tag: string
}

// Visuels par slide — icônes VECTORIELLES or (lib/Icon.tsx, react-native-svg). Fini les
// emoji couleur : leur glyphe ignore la teinte (`color`) et cassait l'identité OR/NOIR.
//
// DEUX rôles de couleur, jamais confondus :
//   `accent` — DÉCOR seul (icône, anneaux, puce de liste, point de pagination). Aucune
//              exigence de contraste : rien ne se lit dessus.
//   `text`   — TEXTE sur le fond (`tag`, `subtitle`). Tenu à WCAG AA (≥ 4.5:1 sur `bg`).
// Le slide « hors-ligne » portait `brandDim` (#8B6A28) en sous-titre : 4.04:1, sous le
// seuil AA — et `design.ts` le dit lui-même (« décor seul »). Il garde son accent en
// décor et lit son texte en `brandDeep` (5.75:1), le seul or foncé lisible.
//
// Le BOUTON principal, lui, ne prend PAS l'accent : il reste doré sur les six slides
// (cf. `s.btn`). Il valait #888d92 (gris) au slide 3 et #D9D9D9 (blanc) au slide 4 —
// deux couleurs hors marque —, et #8B6A28 au slide 5, où son libellé noir tombait à
// 3.95:1. Une identité or/noir n'a qu'un seul bouton d'action, et il est or.
const SLIDE_VISUALS: { icon: IconName; accent: string; ring: string; text: string }[] = [
  { icon: 'crown',    accent: palette.brand,       ring: 'rgba(196,150,58,0.15)', text: palette.brand },
  { icon: 'book',     accent: palette.brandSubtle, ring: 'rgba(242,206,144,0.15)', text: palette.brandSubtle },
  { icon: 'podcasts', accent: palette.muted,       ring: 'rgba(136,141,146,0.15)', text: palette.muted },
  { icon: 'globe',    accent: palette.fg2,         ring: 'rgba(217,217,217,0.12)', text: palette.fg2 },
  { icon: 'download', accent: palette.brandDim,    ring: 'rgba(139,106,40,0.18)', text: palette.brandDeep },
  { icon: 'rocket',   accent: palette.brandLight,  ring: 'rgba(232,184,75,0.18)', text: palette.brandLight },
]

/** Nombre max de puces par slide. Le slide 6 en a 5 (`slide6Bullet5`) ; les autres 4. */
const MAX_BULLETS = 5

export default function OnboardingScreen() {
  const { t, lang } = useLang()
  const [step, setStep] = useState(0)
  const fadeAnim = useRef(new Animated.Value(1)).current
  const slideAnim = useRef(new Animated.Value(0)).current
  const scaleAnim = useRef(new Animated.Value(1)).current
  const pulse = useRef(new Animated.Value(1)).current
  // Une transition dure ~380 ms : sans ce verrou, un double tap rejoue l'animation
  // depuis le milieu (saut visible) et déclenche deux retours haptiques.
  const busy = useRef(false)

  const SLIDES = useMemo<Slide[]>(() => SLIDE_VISUALS.map((v, i) => {
    const n = i + 1
    return {
      ...v,
      tag:      (t as any)[`slide${n}Tag`],
      title:    (t as any)[`slide${n}Title`],
      subtitle: (t as any)[`slide${n}Subtitle`],
      body:     (t as any)[`slide${n}Body`],
      // 1..MAX_BULLETS : `slide6Bullet5` (« aucune carte de crédit — débloquez le contenu
      // via votre contribution P2P ») était traduit dans les 13 langues et lu par personne,
      // la boucle s'arrêtant à 4. C'est l'argument produit du dernier slide.
      bullets:  Array.from({ length: MAX_BULLETS }, (_, b) => (t as any)[`slide${n}Bullet${b + 1}`] ?? '').filter(Boolean),
    }
  }), [t])

  const slide = SLIDES[step]
  const isLast = step === SLIDES.length - 1
  const isFirst = step === 0

  // Nouvel utilisateur SANS compte : ouvre l'inscription sur le site, puis prépare
  // l'écran de connexion (au retour du navigateur, il n'a plus qu'à se connecter).
  async function openSignup() {
    const url = signupUrl('onboarding')
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await Linking.openURL(url)
    } catch {
      // Aucun navigateur pour prendre l'intent : le tap ne doit pas rester sans effet.
      // On affiche l'adresse (recopiable) et on reste sur l'onboarding pour réessayer.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.onboardingCreateAccount, url)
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

  /** `dir` = +1 (suivant) ou -1 (retour) : le contenu glisse dans le sens du déplacement. */
  function animateToStep(nextStep: number, dir: 1 | -1) {
    if (busy.current || nextStep < 0 || nextStep >= SLIDES.length) return
    busy.current = true
    Haptics.selectionAsync()
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: -24 * dir, duration: 160, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 0.95, duration: 160, useNativeDriver: true }),
    ]).start(() => {
      setStep(nextStep)
      slideAnim.setValue(24 * dir)
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }),
        Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 12 }),
      ]).start(() => { busy.current = false })
    })
  }

  return (
    <View style={s.root}>
      <View style={[s.bgRingOuter, { borderColor: slide.ring }]} />
      <View style={[s.bgRingInner, { borderColor: slide.ring }]} />

      <View style={s.topBar}>
        <View style={s.topLeft}>
          {/* Gouttière de largeur fixe : le retour apparaît au slide 2 sans décaler la marque. */}
          <View style={s.backSlot}>
            {!isFirst && (
              <TouchableOpacity
                onPress={() => animateToStep(step - 1, -1)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel={t.back}
              >
                <Icon name="back" size={18} color={colors.muted} />
              </TouchableOpacity>
            )}
          </View>
          <Text style={s.brand}>MARCUS VANCE</Text>
        </View>
        <View style={s.topRight}>
          <LanguageSwitcher compact />
          {!isLast && (
            <TouchableOpacity
              onPress={() => leaveOnboarding('/(auth)/login')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={t.onboardingSkip}
            >
              <Text style={s.skipText}>{t.onboardingSkip}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <Animated.View style={[s.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }, { scale: scaleAnim }] }]}>
        <View style={[s.tag, { backgroundColor: slide.ring, borderColor: slide.accent + '40' }]}>
          <Text style={[s.tagText, { color: slide.text }]} numberOfLines={1}>{slide.tag}</Text>
        </View>

        {/* Illustration : décorative, jamais annoncée par le lecteur d'écran (le titre le fait). */}
        <Animated.View
          style={[s.iconOuter, { borderColor: slide.ring, transform: [{ scale: pulse }] }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={[s.iconInner, { backgroundColor: slide.ring, borderColor: slide.accent + '30' }]}>
            <Icon name={slide.icon} size={38} color={slide.accent} />
          </View>
        </Animated.View>

        <View style={s.textBlock}>
          <Text style={s.title}>{slide.title}</Text>
          <Text style={[s.subtitle, { color: slide.text }]}>{slide.subtitle}</Text>
          <Text style={s.body}>{slide.body}</Text>
        </View>

        {/* Une traduction incomplète ne doit pas laisser une boîte bordée VIDE à l'écran. */}
        {slide.bullets.length > 0 && (
          <View style={[s.bulletBox, { borderColor: slide.accent + '25', backgroundColor: slide.ring }]}>
            {slide.bullets.map((b, i) => (
              <View key={i} style={s.bulletRow}>
                <View style={[s.bulletDot, { backgroundColor: slide.accent }]} />
                <Text style={s.bulletText}>{b}</Text>
              </View>
            ))}
          </View>
        )}
      </Animated.View>

      <View
        style={s.dots}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: SLIDES.length, now: step + 1 }}
      >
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
                Libellé `onboardingCreateAccount` (« Créer mon compte ») et pas le
                `createAccountBtn` du login : ici c'est un engagement, pas un renvoi. */}
            <TouchableOpacity
              style={s.btn}
              onPress={openSignup}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t.onboardingCreateAccount}
              accessibilityHint={t.createAccountFreeHint}
            >
              <Text style={s.btnText}>{t.onboardingCreateAccount}</Text>
            </TouchableOpacity>
            <Text style={s.webHint}>{t.createAccountFreeHint}</Text>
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
            style={[s.btn, s.btnRow]}
            onPress={() => animateToStep(step + 1, 1)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t.next}
          >
            {/* La flèche est un GLYPHE, pas de la donnée : elle vivait dans les 13 chaînes
                traduites (« Créer mon compte → »), donc à l'envers en arabe et lue à voix
                haute par le lecteur d'écran. Ici elle suit le sens d'écriture. */}
            <Text style={s.btnText}>{t.next}</Text>
            <Icon name={RTL_LANGS.has(lang) ? 'back' : 'next'} size={16} color={palette.onBrand} />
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
  topLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backSlot: { width: 18, alignItems: 'flex-start' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.dim },
  skipText: { fontSize: 13, color: colors.dim },

  content: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },

  // `maxWidth` : « DÉVELOPPEMENT PERSONNEL » en letterSpacing 3 débordait la gouttière.
  tag: { borderWidth: 1, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 5, maxWidth: '100%' },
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
  // Bouton d'action : OR sur les six slides. Voir la note de `SLIDE_VISUALS`.
  btn: { backgroundColor: palette.brand, borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnRow: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  btnText: { color: palette.onBrand, fontWeight: '800', fontSize: 15, letterSpacing: -0.2 },
  btnSecondary: { paddingVertical: 13, alignItems: 'center' },
  btnSecondaryText: { color: colors.muted, fontSize: 14 },
  webHint: { fontSize: 12, color: colors.dim, textAlign: 'center', letterSpacing: 0.2, marginTop: -2 },
})
