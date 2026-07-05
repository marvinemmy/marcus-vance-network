import { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { db } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'
import { palette, fontSize, fontFamily } from '../../lib/design'

const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

const COUNTRY_KEYS: (keyof T)[] = ['cpCountry_fr', 'cpCountry_be', 'cpCountry_ch', 'cpCountry_ca', 'cpCountry_ma', 'cpCountry_sn', 'cpCountry_ci', 'cpCountry_other']

export default function CompleteProfileScreen() {
  const { t } = useLang()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [country, setCountry] = useState('')
  const [address, setAddress] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function validate() {
    const e: Record<string, string> = {}
    if (!firstName.trim()) e.firstName = t.cpFirstNameRequired
    if (!lastName.trim()) e.lastName = t.cpLastNameRequired
    if (!phone.trim()) e.phone = t.cpPhoneRequired
    if (!country.trim()) e.country = t.cpCountryRequired
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleSave() {
    if (!validate()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return
    }
    setSaving(true)
    try {
      const { data: authData, error: authErr } = await db.auth.getUser()
      if (authErr || !authData?.user) { setSaving(false); return }
      const user = authData.user

      const { error } = await db.from('profiles').upsert({
        id: user.id,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim(),
        country: country.trim(),
        address: address.trim() || null,
      })
      setSaving(false)
      if (error) {
        Alert.alert(t.cpError, error.message)
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert(t.cpSuccessTitle, t.cpSuccessMsg)
        await db.auth.refreshSession()
      }
    } catch (err: any) {
      setSaving(false)
      Alert.alert(t.cpError, err?.message ?? '')
    }
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <Text style={s.eyebrow}>{t.cpEyebrow}</Text>
            <Text style={s.title}>{t.cpTitle}</Text>
            <Text style={s.sub}>{t.cpSub}</Text>
          </View>

          <View style={s.form}>
            <Field
              label={`${t.firstName} *`}
              value={firstName}
              onChangeText={v => { setFirstName(v); setErrors(e => ({ ...e, firstName: '' })) }}
              error={errors.firstName}
              placeholder={t.cpFirstNamePlaceholder}
              autoCapitalize="words"
              autoComplete="name-given"
              textContentType="givenName"
              importantForAutofill="yes"
            />
            <Field
              label={`${t.lastName} *`}
              value={lastName}
              onChangeText={v => { setLastName(v); setErrors(e => ({ ...e, lastName: '' })) }}
              error={errors.lastName}
              placeholder={t.cpLastNamePlaceholder}
              autoCapitalize="words"
              autoComplete="name-family"
              textContentType="familyName"
              importantForAutofill="yes"
            />
            <Field
              label={`${t.phone} *`}
              value={phone}
              onChangeText={v => { setPhone(v); setErrors(e => ({ ...e, phone: '' })) }}
              error={errors.phone}
              placeholder={t.cpPhonePlaceholder}
              keyboardType="phone-pad"
              autoCapitalize="none"
              autoComplete="tel"
              textContentType="telephoneNumber"
              importantForAutofill="yes"
            />

            <Text style={s.label}>
              {t.country} *{errors.country ? <Text style={s.errorInline}> — {errors.country}</Text> : null}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.countryScroll}>
              {COUNTRY_KEYS.map(cKey => {
                const c = t[cKey] as string
                return (
                  <TouchableOpacity
                    key={cKey}
                    style={[s.countryChip, country === c && s.countryChipActive]}
                    onPress={() => { setCountry(c); setErrors(e => ({ ...e, country: '' })) }}
                  >
                    <Text style={[s.countryChipText, country === c && s.countryChipTextActive]}>{c}</Text>
                  </TouchableOpacity>
                )
              })}
            </ScrollView>

            <Field
              label={t.cpAddressOptional}
              value={address}
              onChangeText={setAddress}
              placeholder={t.cpAddressPlaceholder}
              autoCapitalize="sentences"
            />
          </View>

          <TouchableOpacity style={[s.btn, saving && s.btnDisabled]} onPress={handleSave} disabled={saving} activeOpacity={0.8}>
            {saving
              ? <ActivityIndicator color="#0A0A0A" size="small" />
              : <Text style={s.btnText}>{t.cpBtn}</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity onPress={async () => { await db.auth.signOut() }} style={s.signOutLink}>
            <Text style={s.signOutText}>{t.cpSignOut}</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function Field({
  label, value, onChangeText, error, placeholder, keyboardType, autoCapitalize,
  autoComplete, textContentType, importantForAutofill,
}: {
  label: string; value: string; onChangeText: (v: string) => void
  error?: string; placeholder?: string; keyboardType?: any; autoCapitalize?: any
  autoComplete?: any; textContentType?: any; importantForAutofill?: any
}) {
  const [focused, setFocused] = useState(false)
  return (
    <View style={s.fieldWrap}>
      <Text style={s.label}>{label}{error ? <Text style={s.errorInline}> — {error}</Text> : null}</Text>
      <TextInput
        style={[s.input, error ? s.inputError : null, focused && s.inputFocused]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.dim}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize ?? 'sentences'}
        autoComplete={autoComplete}
        textContentType={textContentType}
        importantForAutofill={importantForAutofill}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: 28, paddingBottom: 60 },
  header: { paddingTop: 48, paddingBottom: 36 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 14 },
  title: { fontSize: 36, fontWeight: '900', color: colors.fg, letterSpacing: -1.5, lineHeight: 40, marginBottom: 14 },
  sub: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  form: { gap: 20, marginBottom: 32 },
  fieldWrap: { gap: 8 },
  label: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },
  errorInline: { color: colors.error },
  input: {
    backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14,
    color: colors.fg, fontSize: 15,
  },
  inputError: { borderColor: 'rgba(255,80,80,0.5)' },
  inputFocused: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.06)' },
  countryScroll: { marginTop: 4 },
  countryChip: {
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 100,
    borderWidth: 1, borderColor: colors.border, marginRight: 8,
  },
  countryChipActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  countryChipText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },
  countryChipTextActive: { color: colors.gold2 },
  btn: {
    backgroundColor: colors.gold, borderRadius: 12,
    paddingVertical: 18, alignItems: 'center', marginBottom: 16,
  },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: '#0A0A0A', fontSize: 16, fontWeight: '900', letterSpacing: -0.3 },
  signOutLink: { alignItems: 'center', paddingVertical: 8 },
  signOutText: { color: colors.dim, fontSize: 13 },
})
