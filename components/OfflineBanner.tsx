import { useEffect, useRef } from 'react'
import { View, Text, StyleSheet, Animated } from 'react-native'
import { useNetwork } from '../lib/useNetwork'
import { useLang } from '../lib/LanguageContext'
import { palette, sp, radius, fontSize, fontFamily } from '../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

export default function OfflineBanner() {
  const { t } = useLang()
  const isOnline = useNetwork()
  const slideAnim = useRef(new Animated.Value(-48)).current
  const opacityAnim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!isOnline) {
      Animated.parallel([
        Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }),
        Animated.timing(opacityAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start()
    } else {
      Animated.parallel([
        Animated.timing(slideAnim, { toValue: -48, duration: 250, useNativeDriver: true }),
        Animated.timing(opacityAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start()
    }
  }, [isOnline])

  return (
    <Animated.View style={[s.bar, { transform: [{ translateY: slideAnim }], opacity: opacityAnim }]}>
      <View style={s.pulseDot} />
      <Text style={s.text}>{t.offlineBanner}</Text>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  bar: {
    backgroundColor: 'rgba(255,80,80,0.10)',
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,80,80,0.22)',
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 9, gap: 10,
  },
  pulseDot: {
    width: 7, height: 7, borderRadius: 4,
    backgroundColor: colors.error,
  },
  text: { fontSize: 12, color: colors.error, fontFamily: 'Courier New', letterSpacing: 0.5, flex: 1 },
})
