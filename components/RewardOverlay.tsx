import React, { useEffect, useRef } from 'react'
import { View, Text, StyleSheet, Modal, Animated, Easing, TouchableOpacity, Pressable, Image, Dimensions } from 'react-native'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'
import { haptics } from '../lib/haptics'
import Icon, { type IconName } from '../lib/Icon'

/**
 * Écran de récompense CINÉMATIQUE plein écran (inspiré du dossier SkillQuest de
 * Lucky North Star). Une vraie célébration : image cinématique plein cadre en fond,
 * scrim dégradé, carte qui « pop », halo, sparkles en éventail, haptique de réussite.
 *
 * Honnêteté des données : on n'affiche AUCUN chiffre fabriqué. Le score du quiz n'est
 * montré que s'il est réellement > 0 ; sinon on célèbre sans nombre.
 *
 * API rétro-compatible : `variant` ('lesson' | 'course') est conservé et pilote le
 * fond cinématique par défaut. Un prop `type` OPTIONNEL permet de forcer une autre
 * cinématique (levelup / certificate / achievement / streak) sans changer l'appelant.
 */
export type RewardVariant = 'lesson' | 'course'
export type RewardType = 'levelup' | 'certificate' | 'achievement' | 'streak'

type Props = {
  visible: boolean
  variant: RewardVariant
  title: string
  scoreLabel?: string      // ex. "Score"
  score?: number           // % réel du quiz ; affiché seulement si > 0
  buttonLabel: string
  onDismiss: () => void
  type?: RewardType        // optionnel : force la cinématique de fond
}

// Cinématiques disponibles (assets/cinematics/cine_*.jpg)
const CINE: Record<RewardType, any> = {
  levelup:     require('../assets/cinematics/cine_1_levelup.jpg'),
  certificate: require('../assets/cinematics/cine_2_certificate.jpg'),
  achievement: require('../assets/cinematics/cine_3_achievement.jpg'),
  streak:      require('../assets/cinematics/cine_4_streak.jpg'),
}

const SPARKLES: IconName[] = ['sparkle', 'star', 'sparkle', 'star', 'sparkle', 'star']

export default function RewardOverlay({ visible, variant, title, scoreLabel, score, buttonLabel, onDismiss, type }: Props) {
  const scrim = useRef(new Animated.Value(0)).current
  const bgScale = useRef(new Animated.Value(1.12)).current
  const cardTranslate = useRef(new Animated.Value(24)).current
  const cardScale = useRef(new Animated.Value(0.8)).current
  const cardOpacity = useRef(new Animated.Value(0)).current
  const haloScale = useRef(new Animated.Value(0.6)).current
  const sparkAnims = useRef(SPARKLES.map(() => new Animated.Value(0))).current

  const isCourse = variant === 'course'
  const iconName: IconName = isCourse ? 'graduate' : 'star'
  const accent = isCourse ? '#E8B84B' : palette.brandLight
  // Choix de la cinématique : prop explicite > défaut selon variante.
  const cine = CINE[type ?? (isCourse ? 'certificate' : 'levelup')]

  useEffect(() => {
    if (visible) {
      haptics.success()
      scrim.setValue(0); bgScale.setValue(1.12)
      cardScale.setValue(0.8); cardOpacity.setValue(0); cardTranslate.setValue(24)
      haloScale.setValue(0.6)
      sparkAnims.forEach(a => a.setValue(0))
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
        Animated.stagger(60, sparkAnims.map(a =>
          Animated.spring(a, { toValue: 1, tension: 90, friction: 6, useNativeDriver: true })
        )),
      ]).start()
    }
  }, [visible])

  if (!visible) return null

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
          {/* Halo pulsant derrière l'icône */}
          <View style={st.iconWrap}>
            <Animated.View style={[st.halo, { backgroundColor: accent + '22', transform: [{ scale: haloScale }] }]} />
            <Icon name={iconName} size={68} color={accent} />
            {/* Sparkles en éventail */}
            {SPARKLES.map((sp2, i) => {
              const angle = (i / SPARKLES.length) * Math.PI * 2
              const R = 62
              const tx = Math.cos(angle) * R
              const ty = Math.sin(angle) * R
              return (
                <Animated.View
                  key={i}
                  style={[
                    st.spark,
                    {
                      opacity: sparkAnims[i],
                      transform: [
                        { translateX: sparkAnims[i].interpolate({ inputRange: [0, 1], outputRange: [0, tx] }) },
                        { translateY: sparkAnims[i].interpolate({ inputRange: [0, 1], outputRange: [0, ty] }) },
                        { scale: sparkAnims[i] },
                      ],
                    },
                  ]}
                >
                  <Icon name={sp2} size={18} color={accent} />
                </Animated.View>
              )
            })}
          </View>

          <Text style={[st.title, { color: accent }]}>{title}</Text>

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
  iconWrap: { width: 150, height: 150, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 130, height: 130, borderRadius: 65 },
  icon: { fontSize: 68 },
  spark: { position: 'absolute', fontSize: 18 },
  title: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, textAlign: 'center', letterSpacing: -0.5 },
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
