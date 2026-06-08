import { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { supabase } from '../lib/supabase'
import { colors } from '../lib/theme'

type Status = 'idle' | 'loading' | 'success' | 'error'

export default function ResetPasswordScreen() {
  const [password, setPassword]   = useState('')
  const [confirm, setConfirm]     = useState('')
  const [show, setShow]           = useState(false)
  const [status, setStatus]       = useState<Status>('idle')
  const [error, setError]         = useState('')

  const valid = password.length >= 8 && password === confirm

  const handleReset = async () => {
    if (!valid) return
    setStatus('loading')
    const { error: err } = await supabase.auth.updateUser({ password })
    if (err) {
      setError(err.message)
      setStatus('error')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } else {
      setStatus('success')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setTimeout(() => router.replace('/(tabs)/'), 2000)
    }
  }

  if (status === 'success') {
    return (
      <SafeAreaView style={s.root}>
        <View style={s.center}>
          <Text style={s.checkmark}>✓</Text>
          <Text style={s.title}>Mot de passe mis à jour</Text>
          <Text style={s.sub}>Redirection en cours…</Text>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>Nouveau mot de passe</Text>
        <Text style={s.sub}>Choisissez un mot de passe d'au moins 8 caractères.</Text>

        <View style={s.field}>
          <TextInput
            style={s.input}
            placeholder="Nouveau mot de passe"
            placeholderTextColor={colors.dim}
            secureTextEntry={!show}
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
          />
          <TouchableOpacity onPress={() => setShow(v => !v)} style={s.eyeBtn}>
            <Text style={s.eye}>{show ? '🙈' : '👁'}</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={s.input}
          placeholder="Confirmer le mot de passe"
          placeholderTextColor={colors.dim}
          secureTextEntry={!show}
          value={confirm}
          onChangeText={setConfirm}
          autoCapitalize="none"
        />

        {confirm.length > 0 && password !== confirm && (
          <Text style={s.mismatch}>Les mots de passe ne correspondent pas</Text>
        )}

        {status === 'error' && <Text style={s.errMsg}>{error}</Text>}

        <TouchableOpacity
          style={[s.btn, (!valid || status === 'loading') && s.btnDisabled]}
          onPress={handleReset}
          disabled={!valid || status === 'loading'}
        >
          <Text style={s.btnText}>{status === 'loading' ? 'Mise à jour…' : 'Confirmer'}</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root:       { flex: 1, backgroundColor: colors.bg },
  inner:      { flex: 1, padding: 28, justifyContent: 'center', gap: 16 },
  center:     { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  logo:       { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 24 },
  title:      { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  sub:        { fontSize: 14, color: colors.muted, lineHeight: 20 },
  field:      { position: 'relative' },
  input:      { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14, color: colors.fg, fontSize: 15 },
  eyeBtn:     { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  eye:        { fontSize: 16 },
  mismatch:   { fontSize: 12, color: '#F87171' },
  errMsg:     { fontSize: 13, color: '#F87171' },
  btn:        { backgroundColor: colors.gold, borderRadius: 10, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  btnDisabled:{ opacity: 0.4 },
  btnText:    { fontFamily: 'Courier New', fontSize: 12, letterSpacing: 2, color: '#000', fontWeight: '700' },
  checkmark:  { fontSize: 56, color: '#4ADE80' },
})
