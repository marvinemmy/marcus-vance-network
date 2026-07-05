import { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { AppAlert as Alert } from '../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { router, useLocalSearchParams } from 'expo-router'
import { db } from '../lib/api-client'
import { useLang } from '../lib/LanguageContext'
import { palette } from '../lib/design'

const colors = {
  bg: palette.bg, bg1: palette.surface1, border: palette.border,
  fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
}

type Status = 'idle' | 'loading' | 'success' | 'error'

export default function ResetPasswordScreen() {
  const { t } = useLang()
  const params = useLocalSearchParams<{ email?: string; question?: string }>()
  const email    = params.email ?? ''
  const question = params.question ?? ''
  const [answer,   setAnswer]   = useState('')
  const [password, setPassword] = useState('')
  const [confirm,  setConfirm]  = useState('')
  const [show,     setShow]     = useState(false)
  const [status,   setStatus]   = useState<Status>('idle')
  const [error,    setError]    = useState('')

  const valid =
    !!email && answer.trim().length > 0 &&
    password.length >= 8 && password === confirm

  const handleReset = async () => {
    if (!valid) {
      if (!email || !question) return Alert.alert(t.resetPwdInvalidLinkTitle, t.resetPwdRestartBody)
      if (!answer.trim()) return Alert.alert(t.error, t.resetPwdAnswerRequired)
      if (password.length < 8) return Alert.alert(t.resetPwdTooShortTitle, t.resetPwdTooShortBody)
      if (password !== confirm) return Alert.alert(t.error, t.pwdMismatch)
      return
    }
    setStatus('loading')
    const { error: err } = await db.auth.resetPasswordWithSecurityAnswer(email, answer.trim(), password)
    if (err) {
      setError(err.message)
      setStatus('error')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } else {
      setStatus('success')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setTimeout(() => router.replace('/(auth)/login' as any), 2000)
    }
  }

  if (status === 'success') {
    return (
      <SafeAreaView style={s.root}>
        <View style={s.center}>
          <Text style={s.checkmark}>✓</Text>
          <Text style={s.title}>{t.resetPwdSuccessTitle}</Text>
          <Text style={s.sub}>{t.resetPwdSuccessSub}</Text>
        </View>
      </SafeAreaView>
    )
  }

  // Garde-fou : on ne peut pas réinitialiser sans email + question (flux par question de sécurité)
  if (!email || !question) {
    return (
      <SafeAreaView style={s.root}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.inner}>
          <Text style={s.logo}>MARCUS VANCE</Text>
          <Text style={s.title}>{t.resetPwdInvalidLinkTitle}</Text>
          <Text style={s.sub}>{t.resetPwdRestartBody}</Text>
          <TouchableOpacity style={s.btn} onPress={() => router.replace('/(auth)/forgot-password' as any)}>
            <Text style={s.btnText}>{t.forgotPwdTitle} →</Text>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>{t.resetPwdTitle}</Text>
        <Text style={s.sub}>{t.resetPwdSecQSub}</Text>

        <View style={s.questionBox}>
          <Text style={s.questionLabel}>{t.resetPwdSecQLabel}</Text>
          <Text style={s.questionText}>{question}</Text>
        </View>

        <TextInput
          style={s.input}
          placeholder={t.resetPwdAnswerPlaceholder}
          placeholderTextColor={colors.dim}
          value={answer}
          onChangeText={setAnswer}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
        />

        <View style={s.field}>
          <TextInput
            style={s.input}
            placeholder={t.resetPwdPwdPlaceholder}
            placeholderTextColor={colors.dim}
            secureTextEntry={!show}
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            importantForAutofill="yes"
            // Sécurité a11y : ne pas exposer le mot de passe masqué à l'arbre
            // d'accessibilité ; redevient lisible si l'utilisateur le révèle.
            importantForAccessibility={show ? 'auto' : 'no'}
          />
          <TouchableOpacity onPress={() => setShow(v => !v)} style={s.eyeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={s.eye}>{show ? '🙈' : '👁'}</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={s.input}
          placeholder={t.resetPwdConfirmPlaceholder}
          placeholderTextColor={colors.dim}
          secureTextEntry={!show}
          value={confirm}
          onChangeText={setConfirm}
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          importantForAutofill="yes"
        />

        {confirm.length > 0 && password !== confirm && (
          <Text style={s.mismatch}>{t.pwdMismatch}</Text>
        )}

        {status === 'error' && <Text style={s.errMsg}>{error}</Text>}

        <TouchableOpacity
          style={[s.btn, (!valid || status === 'loading') && s.btnDisabled]}
          onPress={handleReset}
          disabled={!valid || status === 'loading'}
        >
          <Text style={s.btnText}>{status === 'loading' ? t.resetPwdUpdating : t.resetPwdConfirm}</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => router.back()} style={s.link} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.linkText}>{t.forgotPwdBack}</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root:        { flex: 1, backgroundColor: colors.bg },
  inner:       { flex: 1, padding: 28, justifyContent: 'center', gap: 16 },
  center:      { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  logo:        { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 24 },
  title:       { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  sub:         { fontSize: 14, color: colors.muted, lineHeight: 20 },
  questionBox: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  questionLabel:{ fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted },
  questionText:{ fontSize: 15, color: colors.fg, fontWeight: '600', lineHeight: 20 },
  field:       { position: 'relative' },
  input:       { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14, color: colors.fg, fontSize: 15 },
  eyeBtn:      { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  eye:         { fontSize: 16 },
  mismatch:    { fontSize: 12, color: '#F87171' },
  errMsg:      { fontSize: 13, color: '#F87171' },
  btn:         { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  btnDisabled: { opacity: 0.4 },
  btnText:     { color: '#0A0A0A', fontSize: 15, fontWeight: '800' },
  checkmark:   { fontSize: 56, color: '#4ADE80' },
  link:        { alignItems: 'center' },
  linkText:    { color: colors.muted, fontSize: 14 },
})
