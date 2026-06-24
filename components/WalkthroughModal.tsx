import { useState, useRef, useMemo } from 'react'
import {
  Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView,
  useWindowDimensions, NativeSyntheticEvent, NativeScrollEvent,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { palette, sp, radius, fontSize, fontFamily } from '../lib/design'
import { useLang } from '../lib/LanguageContext'

const SLIDE_VISUALS = [
  { icon: '◈', accent: palette.brand,      ring: 'rgba(196,150,58,0.15)' },
  { icon: '▦', accent: '#A78BFA',          ring: 'rgba(167,139,250,0.15)' },
  { icon: '◉', accent: '#38BDF8',          ring: 'rgba(56,189,248,0.15)' },
  { icon: '⬡', accent: '#4ADE80',          ring: 'rgba(74,222,128,0.15)' },
  { icon: '↓', accent: '#FB923C',          ring: 'rgba(251,146,60,0.15)' },
  { icon: '✦', accent: palette.brandLight, ring: 'rgba(224,184,106,0.18)' },
] as const

export default function WalkthroughModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useLang()
  const { width } = useWindowDimensions()
  const [page, setPage] = useState(0)
  const scrollRef = useRef<ScrollView>(null)

  const slides = useMemo(() => SLIDE_VISUALS.map((v, i) => {
    const n = i + 1
    return {
      ...v,
      tag:      (t as any)[`slide${n}Tag`] ?? '',
      title:    (t as any)[`slide${n}Title`] ?? '',
      subtitle: (t as any)[`slide${n}Subtitle`] ?? '',
      body:     (t as any)[`slide${n}Body`] ?? '',
      bullets:  [1, 2, 3, 4].map(b => (t as any)[`slide${n}Bullet${b}`] ?? '').filter(Boolean),
    }
  }).filter(s => s.title), [t])

  const last = page >= slides.length - 1

  const goTo = (p: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, p))
    scrollRef.current?.scrollTo({ x: clamped * width, animated: true })
    setPage(clamped)
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const p = Math.round(e.nativeEvent.contentOffset.x / width)
    if (p !== page) setPage(p)
  }

  const next = () => {
    Haptics.selectionAsync()
    if (last) onClose()
    else goTo(page + 1)
  }

  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        {/* Skip */}
        <View style={s.topBar}>
          <Text style={s.brand}>M A R C U S   V A N C E</Text>
          {!last && (
            <TouchableOpacity onPress={() => { Haptics.selectionAsync(); onClose() }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={s.skip}>{t.onboardingSkip}</Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScroll}
          scrollEventThrottle={16}
        >
          {slides.map((sl, i) => (
            <View key={i} style={[s.slide, { width }]}>
              <View style={[s.iconRing, { borderColor: sl.ring }]}>
                <View style={[s.iconRing2, { borderColor: sl.accent + '40' }]}>
                  <Text style={[s.icon, { color: sl.accent }]}>{sl.icon}</Text>
                </View>
              </View>
              {!!sl.tag && <Text style={[s.tag, { color: sl.accent }]}>{sl.tag}</Text>}
              <Text style={s.title}>{sl.title}</Text>
              {!!sl.subtitle && <Text style={s.subtitle}>{sl.subtitle}</Text>}
              {!!sl.body && <Text style={s.body}>{sl.body}</Text>}
              <View style={s.bullets}>
                {sl.bullets.map((b, bi) => (
                  <View key={bi} style={s.bulletRow}>
                    <Text style={[s.bulletDot, { color: sl.accent }]}>•</Text>
                    <Text style={s.bulletText}>{b}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Dots */}
        <View style={s.dots}>
          {slides.map((_, i) => (
            <View key={i} style={[s.dot, i === page && s.dotActive]} />
          ))}
        </View>

        {/* CTA */}
        <View style={s.footer}>
          <TouchableOpacity style={s.cta} onPress={next} activeOpacity={0.85}>
            <Text style={s.ctaText}>{last ? t.done : t.next} →</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[5], paddingTop: sp[3], paddingBottom: sp[2] },
  brand: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 3, color: palette.muted },
  skip: { fontFamily: fontFamily.mono, fontSize: 12, color: palette.brandLight, letterSpacing: 1 },

  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: sp[6], gap: sp[3] },
  iconRing: { width: 150, height: 150, borderRadius: 75, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: sp[4] },
  iconRing2: { width: 104, height: 104, borderRadius: 52, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 44 },
  tag: { fontFamily: fontFamily.mono, fontSize: 11, letterSpacing: 3, textTransform: 'uppercase' },
  title: { fontSize: fontSize.h2, fontWeight: '900', color: palette.fg, textAlign: 'center', lineHeight: 32 },
  subtitle: { fontSize: fontSize.lg, fontWeight: '700', color: palette.fg2, textAlign: 'center' },
  body: { fontSize: fontSize.sm, color: palette.muted, textAlign: 'center', lineHeight: 21, marginTop: sp[1] },
  bullets: { gap: sp[2], marginTop: sp[3], alignSelf: 'stretch', paddingHorizontal: sp[2] },
  bulletRow: { flexDirection: 'row', gap: sp[2], alignItems: 'flex-start' },
  bulletDot: { fontSize: 16, lineHeight: 20 },
  bulletText: { flex: 1, fontSize: fontSize.sm, color: palette.fg2, lineHeight: 20 },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: sp[4] },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.surface3 },
  dotActive: { backgroundColor: palette.brand, width: 22 },

  footer: { paddingHorizontal: sp[6], paddingBottom: sp[4] },
  cta: { backgroundColor: palette.brand, borderRadius: radius.full, paddingVertical: 16, alignItems: 'center' },
  ctaText: { color: palette.onBrand, fontSize: fontSize.lg, fontWeight: '800' },
})
