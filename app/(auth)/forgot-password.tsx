import { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { db } from '../../lib/api-client'
import { palette, fontSize, fontFamily } from '../../lib/design'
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

  async function handleNext() {
    if (!email.trim()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdEmailRequired, t.email)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdInvalidEmail, t.email)
    }
    setLoading(true)
    const { ok, question, error } = await db.auth.forgotPassword(email.trim().toLowerCase())
    setLoading(false)

    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdError, error.message)
    }
    if (!ok || !question) {
      // Aucune question de sécurité enregistrée pour ce compte → PAS de cul-de-sac :
      // on l'explique honnêtement et on donne une vraie sortie (écrire au support, ou
      // revenir à la connexion). Aucun backend fictif n'est appelé.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      return Alert.alert(t.forgotPwdNoSecQTitle, t.forgotPwdNoSecQBody, [
        {
          text: t.forgotPwdContactSupport,
          onPress: () => Linking.openURL('mailto:support@marcusvance.com').catch(() => {}),
        },
        { text: t.forgotPwdBack, style: 'cancel', onPress: () => router.back() },
      ])
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    router.push({
      pathname: '/reset-password',
      params: { email: email.trim().toLowerCase(), question },
    } as any)
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <View style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>{t.forgotPwdTitle}</Text>
        <Text style={s.body}>{t.forgotPwdSecQBody}</Text>
        <View style={s.fieldWrap}>
          <TextInput
            style={s.input}
            placeholder={t.forgotPwdPlaceholder}
            placeholderTextColor={colors.dim}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            importantForAutofill="yes"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={handleNext}
          />
        </View>
        <TouchableOpacity style={[s.btn, loading && s.btnOff]} onPress={handleNext} disabled={loading}>
          <Text style={s.btnText}>{loading ? t.forgotPwdSending : t.forgotPwdContinue}</Text>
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
  logo: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 4, color: colors.gold2 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  body: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  fieldWrap: { gap: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14, color: colors.fg, fontSize: 15, backgroundColor: colors.bg1 },
  btn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnOff: { opacity: 0.5 },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15 },
  linkBtn: { alignItems: 'center' },
  linkText: { color: colors.muted, fontSize: 14 },
})
