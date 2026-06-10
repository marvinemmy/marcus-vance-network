import { useState, useRef } from 'react'
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, KeyboardAvoidingView, Platform, Alert, TextInput as TI,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const passwordRef = useRef<TI>(null)

  async function handleLogin() {
    if (!email.trim() || !password) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert('Champs requis', 'Entrez votre email et mot de passe.')
    }
    setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setLoading(false)
    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert('Erreur de connexion', error.message)
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      router.replace('/(tabs)')
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <View style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>Connexion</Text>

        <TextInput
          style={s.input}
          placeholder="Email"
          placeholderTextColor={colors.dim}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />

        {/* Password with show/hide */}
        <View style={s.passwordWrap}>
          <TextInput
            ref={passwordRef}
            style={[s.input, s.passwordInput]}
            placeholder="Mot de passe"
            placeholderTextColor={colors.dim}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={handleLogin}
          />
          <TouchableOpacity
            style={s.eyeBtn}
            onPress={() => { Haptics.selectionAsync(); setShowPassword(v => !v) }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={s.eyeIcon}>{showPassword ? '🙈' : '👁'}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')} style={s.forgotWrap}>
          <Text style={s.forgotText}>Mot de passe oublié ?</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[s.btn, loading && s.btnOff]} onPress={handleLogin} disabled={loading}>
          <Text style={s.btnText}>{loading ? 'Connexion…' : 'Se connecter →'}</Text>
        </TouchableOpacity>

        <View style={s.divider}>
          <View style={s.dividerLine} />
          <Text style={s.dividerText}>ou</Text>
          <View style={s.dividerLine} />
        </View>

        <TouchableOpacity style={s.btnSecondary} onPress={() => router.push('/(auth)/register')}>
          <Text style={s.btnSecondaryText}>Créer un compte</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => router.push('/(auth)/onboarding')} style={s.linkBtn}>
          <Text style={s.linkText}>Découvrir la plateforme</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, paddingHorizontal: 28, justifyContent: 'center', gap: 14 },
  logo: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 4, color: colors.gold2, marginBottom: 4 },
  title: { fontSize: 36, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginBottom: 10 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 15, color: colors.fg, fontSize: 15, backgroundColor: colors.bg1 },
  passwordWrap: { position: 'relative' },
  passwordInput: { paddingRight: 50 },
  eyeBtn: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  eyeIcon: { fontSize: 16 },
  forgotWrap: { alignSelf: 'flex-end', marginTop: -4 },
  forgotText: { color: colors.gold2, fontSize: 13 },
  btn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center', marginTop: 4 },
  btnOff: { opacity: 0.5 },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.dim, fontSize: 12, fontFamily: 'Courier New' },
  btnSecondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingVertical: 15, alignItems: 'center' },
  btnSecondaryText: { color: colors.fg, fontSize: 15, fontWeight: '700' },
  linkBtn: { alignItems: 'center' },
  linkText: { color: colors.dim, fontSize: 13 },
})
