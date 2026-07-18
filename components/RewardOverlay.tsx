import React, { useEffect, useRef } from 'react'
import { View, Text, StyleSheet, Modal, Animated, Easing, TouchableOpacity, Pressable, Image, Dimensions } from 'react-native'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'
import { haptics } from '../lib/haptics'
import Icon, { type IconName } from '../lib/Icon'

/**
 * Écran de récompense CINÉMATIQUE plein écran (façon Duolingo, décliné or/noir).
 * Une vraie célébration : image cinématique plein cadre en fond, scrim dégradé,
 * carte qui « pop », halo pulsant, RAFALE de particules dorées en éventail (coins /
 * étincelles), haptique de réussite.
 *
 * Cinq MOMENTS de récompense (les cinq de Duolingo, palette or/noir) :
 *   - `lesson` (leçon terminée)   ← PILOTE, câblé en premier dans lesson/[id].tsx
 *   - `step`   (étape franchie / checkpoint d'un cours)
 *   - `streak` (série de jours)   ← montre un compteur (`count`)
 *   - `badge`  (badge / succès débloqué)
 *   - `chest`  (coffre : l'icône « tremble » puis éclate en pièces dorées)
 *
 * Honnêteté des données : on n'affiche AUCUN chiffre fabriqué. Le score du quiz n'est
 * montré que s'il est réellement > 0 ; le compteur `count` (série, XP) seulement s'il
 * est fourni et > 0. Sinon on célèbre sans nombre.
 *
 * Motion : 100 % `Animated` (RN core, pilote natif) + icônes `react-native-svg`.
 * Aucune dépendance native ajoutée (ni Lottie ni Reanimated) → tourne dans le build
 * EAS existant sans relink. Les ressorts/étalements reproduisent le ressenti Reanimated.
 *
 * Rétro-compatibilité : `variant` ('lesson' | 'course') et `type` sont conservés.
 * Un prop `kind` OPTIONNEL prend le dessus et pilote icône + accent + cinématique +
 * particules. Sans `kind`, `variant` mappe comme avant (lesson→lesson, course→badge).
 */
export type RewardVariant = 'lesson' | 'course'
export type RewardType = 'levelup' | 'certificate' | 'achievement' | 'streak'
export type RewardKind = 'lesson' | 'step' | 'streak' | 'badge' | 'chest'

type Props = {
  visible: boolean
  variant: RewardVariant
  title: string
  scoreLabel?: string      // ex. "Score"
  score?: number           // % réel du quiz ; affiché seulement si > 0
  buttonLabel: string
  onDismiss: () => void
  type?: RewardType        // optionnel : force la cinématique de fond
  kind?: RewardKind        // optionnel : force le moment (icône + accent + particules)
  subtitle?: string        // optionnel : ligne secondaire sous le titre
  count?: number           // optionnel : compteur réel (série de jours, XP…) ; affiché si > 0
  countLabel?: string      // optionnel : libellé du compteur (ex. "JOURS")
}

// Cinématiques disponibles (assets/cinematics/cine_*.jpg)
const CINE: Record<RewardType, any> = {
  levelup:     require('../assets/cinematics/cine_1_levelup.jpg'),
  certificate: require('../assets/cinematics/cine_2_certificate.jpg'),
  achievement: require('../assets/cinematics/cine_3_achievement.jpg'),
  streak:      require('../assets/cinematics/cine_4_streak.jpg'),
}

// Configuration par MOMENT. Tous les accents sont des variantes d'OR (charte or/noir) :
// aucune couleur hors palette dorée n'est introduite ici.
type KindCfg = { icon: IconName; cine: RewardType; accent: string; particle: IconName; wobble: boolean }
const KIND: Record<RewardKind, KindCfg> = {
  lesson: { icon: 'check', cine: 'levelup',     accent: palette.brandLight,  particle: 'sparkle', wobble: false },
  step:   { icon: 'flag',  cine: 'levelup',     accent: palette.brandSubtle, particle: 'sparkle', wobble: false },
  streak: { icon: 'flame', cine: 'streak',      accent: palette.brandLight,  particle: 'flame',   wobble: false },
  badge:  { icon: 'medal', cine: 'achievement', accent: palette.brandLight,  particle: 'star',    wobble: true },
  chest:  { icon: 'gift',  cine: 'certificate', accent: palette.brandSubtle, particle: 'coin',    wobble: true },
}

// Rafale de particules dorées (façon Duolingo) : 12 particules en éventail.
const BURST_N = 12

export default function RewardOverlay({
  visible, variant, title, scoreLabel, score, buttonLabel, onDismiss,
  type, kind, subtitle, count, countLabel,
}: Props) {
  const scrim = useRef(new Animated.Value(0)).current
  const bgScale = useRef(new Animated.Value(1.12)).current
  const cardTranslate = useRef(new Animated.Value(24)).current
  const cardScale = useRef(new Animated.Value(0.8)).current
  const cardOpacity = useRef(new Animated.Value(0)).current
  const haloScale = useRef(new Animated.Value(0.6)).current
  const wobble = useRef(new Animated.Value(0)).current
  const burst = useRef(Array.from({ length: BURST_N }, () => new Animated.Value(0))).current

  const isCourse = variant === 'course'
  // Résolution du moment : prop `kind` explicite > mappe depuis `variant`.
  const resolvedKind: RewardKind = kind ?? (isCourse ? 'badge' : 'lesson')
  const cfg = KIND[resolvedKind]
  const accent = cfg.accent
  // L'icône « course » historique reste un chapeau de diplômé ; sinon l'icône du moment.
  const iconName: IconName = (!kind && isCourse) ? 'graduate' : cfg.icon
  // Choix de la cinématique : prop `type` explicite > défaut du moment.
  const cine = CINE[type ?? cfg.cine]

  useEffect(() => {
    if (visible) {
      haptics.success()
      scrim.setValue(0); bgScale.setValue(1.12)
      cardScale.setValue(0.8); cardOpacity.setValue(0); cardTranslate.setValue(24)
      haloScale.setValue(0.6); wobble.setValue(0)
      burst.forEach(a => a.setValue(0))

      // Le coffre / badge « tremblent » avant d'éclater : on retarde la rafale.
      const burstDelay = cfg.wobble ? 420 : 120

      Animated.parallel([
        Animated.timing(scrim, { toValue: 1, duration: 260, useNativeDriver: true }),
        // Ken-Burns léger sur le fond : entre en zoomant lentement vers 1.
        Animated.timing(bgScale, { toValue: 1, duration: 4200, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(cardOpacity, { toValue: 1, duration: 240, useNativeDriver: true }),
        Animated.timing(cardTranslate, { toValue: 0, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(cardScale, { toValue: 1, tension: 120, friction: 8, useNativeDriver: true }),
        Animated.loop(
          Animated.sequence([
            Animated.timing(haloScale, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
            Animated.timing(haloScale, { toValue: 0.6, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          ])
        ),
        // Tremblement d'ouverture (coffre/badge) : petite oscillation amortie.
        ...(cfg.wobble ? [
          Animated.sequence([
            Animated.timing(wobble, { toValue: 1, duration: 90, useNativeDriver: true }),
            Animated.timing(wobble, { toValue: -1, duration: 90, useNativeDriver: true }),
            Animated.timing(wobble, { toValue: 0.6, duration: 90, useNativeDriver: true }),
            Animated.timing(wobble, { toValue: 0, duration: 90, useNativeDriver: true }),
          ]),
        ] : []),
        // Rafale de particules dorées : chaque particule jaillit en ressort, étalée.
        Animated.stagger(28, burst.map(a =>
          Animated.spring(a, { toValue: 1, tension: 70, friction: 7, delay: burstDelay, useNativeDriver: true })
        )),
      ]).start()

      if (cfg.wobble) {
        // Petit « thump » haptique au moment où le coffre s'ouvre.
        const id = setTimeout(() => haptics.success(), burstDelay)
        return () => clearTimeout(id)
      }
    }
  }, [visible])

  if (!visible) return null

  const showCount = typeof count === 'number' && count > 0

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onDismiss} statusBarTranslucent>
      <Pressable style={st.root} onPress={onDismiss}>
        {/* Fond cinématique plein cadre + double scrim dégradé pour lisibilité */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: scrim }]}>
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: bgScale }] }]}>
            <Image source={cine} style={st.bgImg} resizeMode="cover" />
          </Animated.View>
          <View style={st.scrimTop} />
          <View style={st.scrimBottom} />
          <View style={[st.scrimTint, { backgroundColor: accent + '10' }]} />
        </Animated.View>

        <Animated.View
          style={[
            st.card,
            {
              opacity: cardOpacity,
              transform: [{ translateY: cardTranslate }, { scale: cardScale }],
              borderColor: accent + '55',
            },
          ]}
        >
          {/* Halo pulsant + icône du moment ; le coffre/badge oscillent à l'ouverture */}
          <View style={st.iconWrap}>
            <Animated.View style={[st.halo, { backgroundColor: accent + '22', transform: [{ scale: haloScale }] }]} />
            <Animated.View
              style={{
                transform: [{
                  rotate: wobble.interpolate({ inputRange: [-1, 1], outputRange: ['-12deg', '12deg'] }),
                }],
              }}
            >
              <Icon name={iconName} size={68} color={accent} />
            </Animated.View>

            {/* Rafale de particules dorées en éventail (façon Duolingo) */}
            {burst.map((a, i) => {
              const angle = (i / BURST_N) * Math.PI * 2
              const R = 78
              const tx = Math.cos(angle) * R
              const ty = Math.sin(angle) * R
              return (
                <Animated.View
                  key={i}
                  pointerEvents="none"
                  style={[
                    st.spark,
                    {
                      opacity: a.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 1, 0.9] }),
                      transform: [
                        { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, tx] }) },
                        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, ty] }) },
                        { scale: a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.2, 1.1, 0.9] }) },
                        { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '160deg'] }) },
                      ],
                    },
                  ]}
                >
                  <Icon name={cfg.particle} size={i % 2 ? 16 : 20} color={i % 3 ? accent : palette.brandSubtle} />
                </Animated.View>
              )
            })}
          </View>

          <Text style={[st.title, { color: accent }]}>{title}</Text>
          {!!subtitle && <Text style={st.subtitle}>{subtitle}</Text>}

          {showCount && (
            <View style={[st.scoreChip, { borderColor: accent + '40' }]}>
              <Text style={[st.scoreValue, { color: accent }]}>{count}</Text>
              <Text style={st.scoreLabel}>{(countLabel ?? '').toUpperCase()}</Text>
            </View>
          )}

          {typeof score === 'number' && score > 0 && (
            <View style={[st.scoreChip, { borderColor: accent + '40' }]}>
              <Text style={st.scoreLabel}>{(scoreLabel ?? 'Score').toUpperCase()}</Text>
              <Text style={[st.scoreValue, { color: accent }]}>{score}%</Text>
            </View>
          )}

          <TouchableOpacity style={[st.btn, { backgroundColor: accent }]} onPress={onDismiss} activeOpacity={0.85}>
            <Text style={st.btnText}>{buttonLabel}</Text>
          </TouchableOpacity>
        </Animated.View>
      </Pressable>
    </Modal>
  )
}

const { height: SCREEN_H } = Dimensions.get('window')

const st = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: sp[6] },
  bgImg: { width: '100%', height: '100%' },
  // Dégradés simulés en dur (pas de dép externe) : sombre en haut/bas, cœur plus clair.
  scrimTop: { position: 'absolute', top: 0, left: 0, right: 0, height: SCREEN_H * 0.4, backgroundColor: 'rgba(5,6,9,0.72)' },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: SCREEN_H * 0.5, backgroundColor: 'rgba(5,6,9,0.82)' },
  scrimTint: { ...StyleSheet.absoluteFillObject },
  card: {
    width: '100%', maxWidth: 340, alignItems: 'center', gap: sp[4],
    backgroundColor: 'rgba(15,16,20,0.82)', borderWidth: 1, borderRadius: radius.lg + 4,
    paddingVertical: sp[7], paddingHorizontal: sp[6],
    // Ombre dorée pour décoller la carte du fond photographique.
    shadowColor: '#000', shadowOffset: { width: 0, height: 18 }, shadowOpacity: 0.6, shadowRadius: 34, elevation: 20,
  },
  iconWrap: { width: 172, height: 172, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 130, height: 130, borderRadius: 65 },
  icon: { fontSize: 68 },
  spark: { position: 'absolute' },
  title: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { fontSize: fontSize.sm, fontFamily: fontFamily.sans, color: palette.muted, textAlign: 'center', marginTop: -sp[2] },
  scoreChip: {
    flexDirection: 'row', alignItems: 'center', gap: sp[2],
    borderWidth: 1, borderRadius: radius.full, paddingHorizontal: sp[4], paddingVertical: sp[2],
    backgroundColor: palette.surface2,
  },
  scoreLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1.5, color: palette.muted },
  scoreValue: { fontFamily: fontFamily.sansBlack, fontSize: fontSize.md },
  btn: { width: '100%', borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center', marginTop: sp[1] },
  btnText: { color: palette.onBrand ?? '#0A0A0A', fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, letterSpacing: 0.2 },
})
