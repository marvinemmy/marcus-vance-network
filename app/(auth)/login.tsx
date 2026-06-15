import { useState, useRef } from 'react'
import {
  View, Text, TextInput, TouchableOpacity, ActivityIndicator,
  StyleSheet, KeyboardAvoidingView, Platform, Alert, TextInput as TI, Modal, FlatList,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useLang } from '../../lib/LanguageContext'
import { LANG_LABELS, LANG_FLAGS, SUPPORTED_LANGS, type Lang } from '../../lib/i18n'

const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0'
const OTA_VERSION = 33

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showLangPicker, setShowLangPicker] = useState(false)
  const [emailFocused, setEmailFocused] = useState(false)
  const [passwordFocused, setPasswordFocused] = useState(false)
  const passwordRef = useRef<TI>(null)
  const { lang, setLang } = useLang()

  async function handleLogin() {
    if (!email.trim() || !password) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.loginFieldsRequired, `${t.email} & ${t.password}`)
    }
    setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    setLoading(false)
    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.loginError, error.message)
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      router.replace('/(tabs)')
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <View style={s.inner}>
        {/* Language picker button */}
        <TouchableOpacity
          style={s.langBtn}
          onPress={() => { Haptics.selectionAsync(); setShowLangPicker(true) }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={s.langFlag}>{LANG_FLAGS[lang]}</Text>
          <Text style={s.langLabel}>{LANG_LABELS[lang]}</Text>
          <Text style={s.langChevron}>▾</Text>
        </TouchableOpacity>

        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>Connexion</Text>

        <TextInput
          style={[s.input, emailFocused && s.inputFocused]}
          placeholder="Email"
          placeholderTextColor={colors.dim}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          returnKeyType="next"
          onFocus={() => setEmailFocused(true)}
          onBlur={() => setEmailFocused(false)}
          onSubmitEditing={() => passwordRef.current?.focus()}
          blurOnSubmit={false}
        />

        <View style={s.passwordWrap}>
          <TextInput
            ref={passwordRef}
            style={[s.input, s.passwordInput, passwordFocused && s.inputFocused]}
            placeholder="Mot de passe"
            placeholderTextColor={colors.dim}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="password"
            returnKeyType="done"
            onFocus={() => setPasswordFocused(true)}
            onBlur={() => setPasswordFocused(false)}
            onSubmitEditing={handleLogin}
          />
          <TouchableOpacity
            style={s.eyeBtn}
            onPress={() => { Haptics.selectionAsync(); setShowPassword(v => !v) }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            accessibilityRole="button"
          >
            <Text style={s.eyeIcon}>{showPassword ? '🙈' : '👁'}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')} style={s.forgotWrap}>
          <Text style={s.forgotText}>Mot de passe oublié ?</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[s.btn, loading && s.btnOff]} onPress={handleLogin} disabled={loading} activeOpacity={0.8}>
          {loading
            ? <ActivityIndicator color="#0A0A0A" size="small" />
            : <Text style={s.btnText}>Se connecter →</Text>
          }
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

        <Text style={s.versionText}>v{APP_VERSION} · OTA v{OTA_VERSION}</Text>
      </View>

      {/* Language picker modal */}
      <Modal visible={showLangPicker} transparent animationType="fade" onRequestClose={() => setShowLangPicker(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setShowLangPicker(false)}>
          <View style={s.modalSheet}>
            <Text style={s.modalTitle}>Choisir la langue</Text>
            <FlatList
              data={SUPPORTED_LANGS}
              keyExtractor={l => l}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.langRow, item === lang && s.langRowActive]}
                  onPress={() => {
                    Haptics.selectionAsync()
                    setLang(item as Lang)
                    setShowLangPicker(false)
                  }}
                >
                  <Text style={s.langRowFlag}>{LANG_FLAGS[item as Lang]}</Text>
                  <Text style={[s.langRowLabel, item === lang && s.langRowLabelActive]}>
                    {LANG_LABELS[item as Lang]}
                  </Text>
                  {item === lang && <Text style={s.checkmark}>✓</Text>}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, paddingHorizontal: 28, justifyContent: 'center', gap: 14 },
  langBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end', paddingVertical: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.bg1 },
  langFlag: { fontSize: 16 },
  langLabel: { fontSize: 12, color: colors.dim, fontFamily: 'Courier New' },
  langChevron: { fontSize: 10, color: colors.dim },
  logo: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 4, color: colors.gold2, marginBottom: 4 },
  title: { fontSize: 36, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginBottom: 10 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 15, color: colors.fg, fontSize: 15, backgroundColor: colors.bg1, minHeight: 52 },
  inputFocused: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.06)' },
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
  versionText: { textAlign: 'center', fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 1, marginTop: 8, opacity: 0.5 },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: colors.bg1, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16, paddingBottom: 36, maxHeight: '60%' },
  modalTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted, textAlign: 'center', marginBottom: 16 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 14 },
  langRowActive: { backgroundColor: 'rgba(196,150,58,0.08)' },
  langRowFlag: { fontSize: 22 },
  langRowLabel: { flex: 1, fontSize: 16, color: colors.fg, fontWeight: '600' },
  langRowLabelActive: { color: colors.gold2 },
  checkmark: { fontSize: 16, color: colors.gold2 },
})
