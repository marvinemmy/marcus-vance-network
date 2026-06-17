import { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, Alert } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase } from '../../lib/supabase'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { useLang } from '../../lib/LanguageContext'

export default function ForgotPasswordScreen() {
  const { t } = useLang()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  async function handleReset() {
    if (!email.trim()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdEmailRequired, t.email)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdInvalidEmail, t.email)
    }
    setLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: 'marcusvance://reset-password',
    })
    setLoading(false)
    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.forgotPwdError, error.message)
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setSent(true)
    }
  }

  if (sent) {
    return (
      <KeyboardAvoidingView style={s.root}>
        <View style={s.inner}>
          <View style={s.successIcon}>
            <Text style={s.successIconText}>✉</Text>
          </View>
          <Text style={s.logo}>MARCUS VANCE</Text>
          <Text style={s.title}>{t.forgotPwdSent}</Text>
          <Text style={s.body}>
            {t.forgotPwdSentBody.split('{{email}}')[0]}
            <Text style={s.emailHighlight}>{email.trim()}</Text>
            {'\n\n'}{t.forgotPwdSentBody.split('\n\n')[1] ?? ''}
          </Text>
          <TouchableOpacity style={s.btn} onPress={() => router.back()}>
            <Text style={s.btnText}>{t.forgotPwdBack}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.linkBtn} onPress={() => setSent(false)}>
            <Text style={s.linkText}>{t.forgotPwdResend}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    )
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <View style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>{t.forgotPwdTitle}</Text>
        <Text style={s.body}>{t.forgotPwdBody}</Text>
        <View style={s.fieldWrap}>
          <TextInput
            style={s.input}
            placeholder={t.forgotPwdPlaceholder}
            placeholderTextColor={colors.dim}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoFocus
            returnKeyType="send"
            onSubmitEditing={handleReset}
          />
        </View>
        <TouchableOpacity style={[s.btn, loading && s.btnOff]} onPress={handleReset} disabled={loading}>
          <Text style={s.btnText}>{loading ? t.forgotPwdSending : t.forgotPwdSend}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.back()} style={s.linkBtn}>
          <Text style={s.linkText}>{t.forgotPwdBack}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, paddingHorizontal: 28, justifyContent: 'center', gap: 18 },
  successIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(74,222,128,0.1)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  successIconText: { fontSize: 28, color: '#4ADE80' },
  logo: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 4, color: colors.gold2 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  body: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  emailHighlight: { color: colors.gold2, fontWeight: '700' },
  fieldWrap: { gap: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14, color: colors.fg, fontSize: 15, backgroundColor: colors.bg1 },
  btn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnOff: { opacity: 0.5 },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15 },
  linkBtn: { alignItems: 'center' },
  linkText: { color: colors.muted, fontSize: 14 },
})
