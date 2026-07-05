import { useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  LayoutAnimation,
  ActivityIndicator,
} from 'react-native'
import { AppAlert as Alert } from '../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'
import { api } from '../lib/api-client'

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
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSend = async () => {
    if (!subject.trim() || !message.trim()) {
      Alert.alert(t.faqFieldsRequiredTitle, t.faqFieldsRequiredMsg)
      return
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setSending(true)
    try {
      await api('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ subject: subject.trim(), message: message.trim() }),
      })
      setSent(true)
      setSubject('')
      setMessage('')
    } catch {
      Alert.alert(t.error, t.faqSendError)
    } finally {
      setSending(false)
    }
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t.faqTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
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

          {sent ? (
            <View style={s.sentBox}>
              <Text style={s.sentIcon}>✓</Text>
              <Text style={s.sentText}>{t.faqSentMsg}</Text>
            </View>
          ) : (
            <View style={s.form}>
              <TextInput
                style={s.input}
                placeholder={t.faqSubjectPlaceholder}
                placeholderTextColor={colors.muted}
                value={subject}
                onChangeText={setSubject}
                maxLength={100}
              />
              <TextInput
                style={[s.input, s.textarea]}
                placeholder={t.faqMessagePlaceholder}
                placeholderTextColor={colors.muted}
                value={message}
                onChangeText={setMessage}
                multiline
                numberOfLines={5}
                maxLength={1000}
                textAlignVertical="top"
              />
              <TouchableOpacity
                style={[s.sendBtn, sending && { opacity: 0.6 }]}
                onPress={handleSend}
                disabled={sending}
                activeOpacity={0.8}
              >
                {sending
                  ? <ActivityIndicator color="#0A0A0A" size="small" />
                  : <Text style={s.sendBtnText}>{t.faqSendBtn}</Text>
                }
              </TouchableOpacity>
            </View>
          )}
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
  contactSection: { marginTop: 32, gap: 12 },
  contactTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  contactBody: { fontSize: 13, color: colors.dim, lineHeight: 20 },
  form: { gap: 10 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, color: colors.fg, fontSize: 14, backgroundColor: colors.bg1 },
  textarea: { height: 120, paddingTop: 12 },
  sendBtn: { backgroundColor: colors.gold, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  sendBtnText: { fontWeight: '700', fontSize: 15, color: '#0A0A0A' },
  sentBox: { borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)', borderRadius: 12, padding: 20, alignItems: 'center', gap: 8, backgroundColor: 'rgba(74,222,128,0.06)' },
  sentIcon: { fontSize: 28, color: '#4ADE80' },
  sentText: { fontSize: 14, color: '#4ADE80', textAlign: 'center', lineHeight: 20 },
})
