import React, { useEffect, useRef } from 'react'
import { View, Text, StyleSheet, Modal, Animated, Easing, TouchableOpacity, Pressable } from 'react-native'
import * as Haptics from 'expo-haptics'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'
import Icon, { type IconName } from '../lib/Icon'

/**
 * Écran de récompense cinématique (inspiré du dossier SkillQuest de Lucky North Star).
 * Remplace le mini-checkmark fade par une vraie célébration : scrim, carte qui « pop »,
 * halo, sparkles en éventail. Deux variantes : 'lesson' (⭐) et 'course' (🎓 fin de cours).
 *
 * Honnêteté des données : on n'affiche AUCUN chiffre fabriqué. Le score du quiz n'est
 * montré que s'il est réellement > 0 ; sinon on célèbre sans nombre.
 */
export type RewardVariant = 'lesson' | 'course'

type Props = {
  visible: boolean
  variant: RewardVariant
  title: string
  scoreLabel?: string      // ex. "Score"
  score?: number           // % réel du quiz ; affiché seulement si > 0
  buttonLabel: string
  onDismiss: () => void
}

const SPARKLES: IconName[] = ['sparkle', 'star', 'sparkle', 'star', 'sparkle', 'star']

export default function RewardOverlay({ visible, variant, title, scoreLabel, score, buttonLabel, onDismiss }: Props) {
  const scrim = useRef(new Animated.Value(0)).current
  const cardScale = useRef(new Animated.Value(0.7)).current
  const cardOpacity = useRef(new Animated.Value(0)).current
  const haloScale = useRef(new Animated.Value(0.6)).current
  const sparkAnims = useRef(SPARKLES.map(() => new Animated.Value(0))).current

  const isCourse = variant === 'course'
  const iconName: IconName = isCourse ? 'graduate' : 'star'
  const accent = isCourse ? '#E8B84B' : palette.brandLight

  useEffect(() => {
    if (visible) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      scrim.setValue(0); cardScale.setValue(0.7); cardOpacity.setValue(0); haloScale.setValue(0.6)
      sparkAnims.forEach(a => a.setValue(0))
      Animated.parallel([
        Animated.timing(scrim, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.timing(cardOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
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
    <Modal transparent visible={visible} animationType="none" onRequestClose={onDismiss} statusBarTranslucent>
      <Pressable style={st.root} onPress={onDismiss}>
        <Animated.View style={[st.scrim, { opacity: scrim }]} />

        <Animated.View style={[st.card, { opacity: cardOpacity, transform: [{ scale: cardScale }], borderColor: accent + '55' }]}>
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

const st = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: sp[6] },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5,6,9,0.86)' },
  card: {
    width: '100%', maxWidth: 340, alignItems: 'center', gap: sp[4],
    backgroundColor: palette.surface1, borderWidth: 1, borderRadius: radius.lg + 4,
    paddingVertical: sp[7], paddingHorizontal: sp[6],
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
