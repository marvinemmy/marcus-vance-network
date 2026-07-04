import { useState } from 'react'
import {
  Modal, View, Text, TouchableOpacity, StyleSheet, useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { palette, radius, fontSize, fontFamily, sp } from '../lib/design'
import { useLang } from '../lib/LanguageContext'

// Ordre des onglets visibles dans la barre (cf. app/(tabs)/_layout.tsx)
const VISIBLE_TABS = 7
const BAR_H = 62

export default function TabTour({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useLang()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [step, setStep] = useState(0)

  // {tabIndex 0..6, icône, texte} — l'index DOIT suivre l'ordre réel de la barre
  // (cf. app/(tabs)/_layout.tsx) : index(0) search(1) courses(2) podcasts(3)
  // blog(4) profile(5) events(6). Communauté est masquée → pas d'étape.
  const STEPS = [
    { i: 0, icon: '⌂', text: t.tourHome },
    { i: 2, icon: '▤', text: t.tourCourses },
    { i: 3, icon: '◉', text: t.tourPodcasts },
    { i: 4, icon: '✦', text: t.tourBlog },
    { i: 6, icon: '★', text: t.tourEvents },
    { i: 5, icon: '◯', text: t.tourProfile },
  ]

  const cur = STEPS[Math.min(step, STEPS.length - 1)]
  const last = step >= STEPS.length - 1

  const tabW = width / VISIBLE_TABS
  const cx = (cur.i + 0.5) * tabW
  const ring = 56
  const barCenterFromBottom = insets.bottom + BAR_H / 2

  const next = () => {
    Haptics.selectionAsync()
    if (last) { setStep(0); onClose() }
    else setStep(s => s + 1)
  }
  const skip = () => { Haptics.selectionAsync(); setStep(0); onClose() }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={skip} statusBarTranslucent>
      <View style={st.overlay}>
        {/* Anneau de surbrillance sur l'onglet ciblé */}
        <View
          pointerEvents="none"
          style={[st.ring, {
            width: ring, height: ring, borderRadius: ring / 2,
            left: cx - ring / 2,
            bottom: barCenterFromBottom - ring / 2,
          }]}
        />
        {/* Flèche + carte explicative au-dessus de la barre */}
        <View style={[st.card, { bottom: insets.bottom + BAR_H + 24 }]}>
          <View style={st.cardHead}>
            <Text style={st.cardIcon}>{cur.icon}</Text>
            <Text style={st.stepCount}>{step + 1}/{STEPS.length}</Text>
          </View>
          <Text style={st.cardText}>{cur.text}</Text>
          <View style={st.row}>
            <TouchableOpacity onPress={skip} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={st.skip}>{t.onboardingSkip}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={st.nextBtn} onPress={next} activeOpacity={0.85}>
              <Text style={st.nextText}>{last ? t.done : t.next} →</Text>
            </TouchableOpacity>
          </View>
        </View>
        {/* Petit chevron qui pointe vers l'onglet */}
        <Text
          pointerEvents="none"
          style={[st.pointer, { left: cx - 10, bottom: barCenterFromBottom + ring / 2 - 2 }]}
        >▾</Text>
      </View>
    </Modal>
  )
}

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.82)' },
  ring: {
    position: 'absolute',
    borderWidth: 2, borderColor: palette.brand,
    backgroundColor: 'rgba(196,150,58,0.12)',
  },
  pointer: { position: 'absolute', color: palette.brand, fontSize: 22, lineHeight: 22 },
  card: {
    position: 'absolute', left: sp[5], right: sp[5],
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.borderMid,
    borderRadius: radius.lg, padding: sp[4],
    gap: sp[3],
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardIcon: { fontSize: 22, color: palette.brandLight },
  stepCount: { fontFamily: fontFamily.mono, fontSize: 12, color: palette.muted, letterSpacing: 1 },
  cardText: { color: palette.fg, fontSize: fontSize.md, lineHeight: 22 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: sp[1] },
  skip: { fontFamily: fontFamily.mono, fontSize: 12, color: palette.muted, letterSpacing: 1 },
  nextBtn: { backgroundColor: palette.brand, borderRadius: radius.full, paddingVertical: 10, paddingHorizontal: 22 },
  nextText: { color: palette.onBrand, fontWeight: '800', fontSize: fontSize.sm },
})
