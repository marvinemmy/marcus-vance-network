import { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking, LayoutAnimation } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

type FAQ = { q: string; a: string }

function useFAQs(t: ReturnType<typeof useLang>['t']): FAQ[] {
  return [
    { q: t.faqQ1, a: t.faqA1 },
    { q: t.faqQ2, a: t.faqA2 },
    { q: t.faqQ3, a: t.faqA3 },
    { q: t.faqQ4, a: t.faqA4 },
    { q: t.faqQ5, a: t.faqA5 },
    { q: t.faqQ6, a: t.faqA6 },
    { q: t.faqQ7, a: t.faqA7 },
  ]
}

function Item({ q, a }: FAQ) {
  const [open, setOpen] = useState(false)
  return (
    <View style={s.item}>
      <TouchableOpacity
        style={s.question}
        onPress={() => {
          Haptics.selectionAsync()
          LayoutAnimation.easeInEaseOut()
          setOpen(v => !v)
        }}
        activeOpacity={0.7}
      >
        <Text style={s.questionText}>{q}</Text>
        <Text style={[s.chevron, open && s.chevronOpen]}>›</Text>
      </TouchableOpacity>
      {open && <Text style={s.answer}>{a}</Text>}
    </View>
  )
}

export default function FAQScreen() {
  const { t } = useLang()
  const faqs = useFAQs(t)

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t.faqTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.card}>
          {faqs.map((faq, i) => (
            <View key={i}>
              {i > 0 && <View style={s.divider} />}
              <Item {...faq} />
            </View>
          ))}
        </View>

        <View style={s.contactSection}>
          <Text style={s.contactTitle}>{t.faqContactTitle}</Text>
          <Text style={s.contactBody}>{t.faqContactBody}</Text>
          <TouchableOpacity
            style={s.contactBtn}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL('mailto:support@marcusvance.com') }}
          >
            <Text style={s.contactBtnText}>{t.aboutSupport}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 16 },
  back: { color: colors.gold2, fontSize: 14 },
  headerTitle: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 3, color: colors.fg },
  scroll: { padding: 20, paddingBottom: 60 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.border },
  item: { overflow: 'hidden' },
  question: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 16, gap: 12 },
  questionText: { flex: 1, fontSize: 14, color: colors.fg, fontWeight: '600', lineHeight: 20 },
  chevron: { fontSize: 20, color: colors.gold2, transform: [{ rotate: '0deg' }] },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  answer: { paddingHorizontal: 18, paddingBottom: 16, fontSize: 13, color: colors.muted, lineHeight: 20 },
  contactSection: { marginTop: 32, alignItems: 'center', gap: 10 },
  contactTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },
  contactBody: { fontSize: 13, color: colors.dim, textAlign: 'center', lineHeight: 20 },
  contactBtn: { marginTop: 8, borderWidth: 1, borderColor: colors.gold2, borderRadius: 8, paddingHorizontal: 24, paddingVertical: 10 },
  contactBtnText: { color: colors.gold2, fontSize: 13, letterSpacing: 0.5 },
})
