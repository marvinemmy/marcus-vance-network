import { useState, useRef } from 'react'
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, Alert, ScrollView, Linking,
  Modal, FlatList, Image,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'

// ── Données ────────────────────────────────────────────────────────────────────

const COUNTRY_CODES = [
  { code: '+1',   flag: '🇺🇸', name: 'USA / Canada' },
  { code: '+33',  flag: '🇫🇷', name: 'France' },
  { code: '+44',  flag: '🇬🇧', name: 'Royaume-Uni' },
  { code: '+49',  flag: '🇩🇪', name: 'Allemagne' },
  { code: '+34',  flag: '🇪🇸', name: 'Espagne' },
  { code: '+39',  flag: '🇮🇹', name: 'Italie' },
  { code: '+32',  flag: '🇧🇪', name: 'Belgique' },
  { code: '+41',  flag: '🇨🇭', name: 'Suisse' },
  { code: '+212', flag: '🇲🇦', name: 'Maroc' },
  { code: '+213', flag: '🇩🇿', name: 'Algérie' },
  { code: '+216', flag: '🇹🇳', name: 'Tunisie' },
  { code: '+221', flag: '🇸🇳', name: 'Sénégal' },
  { code: '+225', flag: '🇨🇮', name: "Côte d'Ivoire" },
  { code: '+237', flag: '🇨🇲', name: 'Cameroun' },
  { code: '+243', flag: '🇨🇩', name: 'RD Congo' },
  { code: '+229', flag: '🇧🇯', name: 'Bénin' },
  { code: '+226', flag: '🇧🇫', name: 'Burkina Faso' },
  { code: '+223', flag: '🇲🇱', name: 'Mali' },
  { code: '+224', flag: '🇬🇳', name: 'Guinée' },
  { code: '+509', flag: '🇭🇹', name: 'Haïti' },
  { code: '+1514', flag: '🇨🇦', name: 'Québec' },
  { code: '+55',  flag: '🇧🇷', name: 'Brésil' },
  { code: '+971', flag: '🇦🇪', name: 'Émirats' },
  { code: '+966', flag: '🇸🇦', name: 'Arabie Saoudite' },
]

const LANGUAGES = [
  'Français', 'English', 'Español', 'Deutsch',
  'Italiano', 'Português', 'العربية', 'Wolof',
]

type Errors = {
  firstName?: string; lastName?: string; email?: string; password?: string
  phone?: string; country?: string; city?: string; postcode?: string
  address?: string; language?: string; avatar?: string; terms?: string
}

function validate(fields: {
  firstName: string; lastName: string; email: string; password: string
  phone: string; country: string; city: string; postcode: string
  address: string; language: string; avatarUri: string | null; accepted: boolean
}): Errors {
  const e: Errors = {}
  if (!fields.firstName.trim())  e.firstName = 'Prénom requis'
  if (!fields.lastName.trim())   e.lastName  = 'Nom requis'
  if (!fields.email.trim())      e.email     = 'Email requis'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) e.email = 'Email invalide'
  if (!fields.password)          e.password  = 'Mot de passe requis'
  else if (fields.password.length < 8) e.password = '8 caractères minimum'
  if (!fields.phone.trim())      e.phone     = 'Téléphone requis'
  if (!fields.country.trim())    e.country   = 'Pays requis'
  if (!fields.city.trim())       e.city      = 'Ville requise'
  if (!fields.postcode.trim())   e.postcode  = 'Code postal requis'
  if (!fields.address.trim())    e.address   = 'Adresse requise'
  if (!fields.language)          e.language  = 'Langue requise'
  if (!fields.avatarUri)         e.avatar    = 'Photo de profil requise (selfie)'
  if (!fields.accepted)          e.terms     = 'Acceptez les conditions pour continuer'
  return e
}

function pwStrength(pw: string): { level: 0|1|2|3; label: string; color: string } {
  if (!pw.length) return { level: 0, label: '', color: 'transparent' }
  let s = 0
  if (pw.length >= 8) s++
  if (/[A-Z]/.test(pw)) s++
  if (/[0-9]/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  if (s <= 1) return { level: 1, label: 'Faible', color: colors.error }
  if (s === 2) return { level: 2, label: 'Moyen', color: colors.gold }
  return { level: 3, label: 'Fort', color: colors.success }
}

// ── Composant ──────────────────────────────────────────────────────────────────

export default function RegisterScreen() {
  const [firstName, setFirstName] = useState('')
  const [lastName,  setLastName]  = useState('')
  const [email,     setEmail]     = useState('')
  const [password,  setPassword]  = useState('')
  const [showPw,    setShowPw]    = useState(false)
  const [phoneCode, setPhoneCode] = useState('+33')
  const [phone,     setPhone]     = useState('')
  const [country,   setCountry]   = useState('')
  const [city,      setCity]      = useState('')
  const [postcode,  setPostcode]  = useState('')
  const [address,   setAddress]   = useState('')
  const [language,  setLanguage]  = useState('')
  const [avatarUri, setAvatarUri] = useState<string | null>(null)
  const [accepted,  setAccepted]  = useState(false)
  const [loading,   setLoading]   = useState(false)
  const [errors,    setErrors]    = useState<Errors>({})
  const [codeModal, setCodeModal] = useState(false)
  const [langModal, setLangModal] = useState(false)
  const [focusedField, setFocusedField] = useState<string | null>(null)

  const lastNameRef  = useRef<TextInput>(null)
  const emailRef     = useRef<TextInput>(null)
  const passwordRef  = useRef<TextInput>(null)
  const phoneRef     = useRef<TextInput>(null)
  const countryRef   = useRef<TextInput>(null)
  const cityRef      = useRef<TextInput>(null)
  const postcodeRef  = useRef<TextInput>(null)
  const addressRef   = useRef<TextInput>(null)

  const strength = pwStrength(password)

  function clrErr<K extends keyof Errors>(k: K) {
    setErrors(e => ({ ...e, [k]: undefined }))
  }

  // ── Photo de profil ────────────────────────────────────────────────────────
  async function pickSelfie() {
    Haptics.selectionAsync()
    Alert.alert(
      'Photo de profil',
      'Prendre un selfie ou choisir dans la galerie',
      [
        { text: 'Selfie (caméra)', onPress: launchCamera },
        { text: 'Galerie', onPress: launchGallery },
        { text: 'Annuler', style: 'cancel' },
      ]
    )
  }

  async function launchCamera() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Permission refusée', 'Autorisez la caméra dans les paramètres.')
      return
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    })
    if (!result.canceled && result.assets[0]) {
      setAvatarUri(result.assets[0].uri)
      clrErr('avatar')
    }
  }

  async function launchGallery() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Permission refusée', 'Autorisez la galerie dans les paramètres.')
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    })
    if (!result.canceled && result.assets[0]) {
      setAvatarUri(result.assets[0].uri)
      clrErr('avatar')
    }
  }

  // ── Inscription ────────────────────────────────────────────────────────────
  async function handleRegister() {
    const e = validate({ firstName, lastName, email, password, phone, country, city, postcode, address, language, avatarUri, accepted })
    setErrors(e)
    if (Object.keys(e).length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return
    }

    setLoading(true)
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      first_name:  firstName.trim(),
      last_name:   lastName.trim(),
      phone_code:  phoneCode,
      phone:       phone.trim(),
      country:     country.trim(),
      city:        city.trim(),
      postcode:    postcode.trim(),
      address:     address.trim(),
      language,
      avatar_url:  avatarUri,
    })

    if (error) {
      setLoading(false)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert('Erreur', error.message)
    }

    // Server doesn't persist profile fields from /auth/register — patch immediately after
    await supabase.from('profiles').update({
      first_name: firstName.trim(),
      last_name:  lastName.trim(),
      phone:      `${phoneCode}${phone.trim()}`,
      country:    country.trim(),
      address:    `${address.trim()}, ${postcode.trim()} ${city.trim()}`,
    }).eq('id', data?.user?.id ?? '')

    setLoading(false)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    router.replace('/(tabs)')
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>Créer un compte</Text>

        {/* ── Photo de profil ── */}
        <TouchableOpacity style={s.avatarWrap} onPress={pickSelfie} activeOpacity={0.8}>
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={s.avatarImg} />
          ) : (
            <View style={[s.avatarPlaceholder, errors.avatar ? s.avatarError : undefined]}>
              <Text style={s.avatarIcon}>📸</Text>
              <Text style={s.avatarLabel}>Photo de profil{'\n'}(selfie requis)</Text>
            </View>
          )}
          <View style={s.avatarBadge}><Text style={s.avatarBadgeText}>✏</Text></View>
        </TouchableOpacity>
        {errors.avatar ? <Text style={[s.errTxt, { textAlign: 'center' }]}>{errors.avatar}</Text> : null}

        {/* ── Nom / Prénom ── */}
        <View style={s.row}>
          <View style={s.half}>
            <TextInput
              style={[s.input, errors.firstName ? s.inputErr : undefined, focusedField === 'firstName' && s.inputFocused]}
              placeholder="Prénom *"
              placeholderTextColor={colors.dim}
              value={firstName}
              onChangeText={v => { setFirstName(v); clrErr('firstName') }}
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={() => lastNameRef.current?.focus()}
              onFocus={() => setFocusedField('firstName')}
              onBlur={() => setFocusedField(null)}
            />
            {errors.firstName ? <Text style={s.errTxt}>{errors.firstName}</Text> : null}
          </View>
          <View style={s.half}>
            <TextInput
              ref={lastNameRef}
              style={[s.input, errors.lastName ? s.inputErr : undefined, focusedField === 'lastName' && s.inputFocused]}
              placeholder="Nom *"
              placeholderTextColor={colors.dim}
              value={lastName}
              onChangeText={v => { setLastName(v); clrErr('lastName') }}
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
              onFocus={() => setFocusedField('lastName')}
              onBlur={() => setFocusedField(null)}
            />
            {errors.lastName ? <Text style={s.errTxt}>{errors.lastName}</Text> : null}
          </View>
        </View>

        {/* ── Email ── */}
        <View style={s.field}>
          <TextInput
            ref={emailRef}
            style={[s.input, errors.email ? s.inputErr : undefined, focusedField === 'email' && s.inputFocused]}
            placeholder="Email *"
            placeholderTextColor={colors.dim}
            value={email}
            onChangeText={v => { setEmail(v); clrErr('email') }}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            onFocus={() => setFocusedField('email')}
            onBlur={() => setFocusedField(null)}
          />
          {errors.email ? <Text style={s.errTxt}>{errors.email}</Text> : null}
        </View>

        {/* ── Mot de passe ── */}
        <View style={s.field}>
          <View style={s.pwWrap}>
            <TextInput
              ref={passwordRef}
              style={[s.input, s.pwInput, errors.password ? s.inputErr : undefined, focusedField === 'password' && s.inputFocused]}
              placeholder="Mot de passe (8+ car.) *"
              placeholderTextColor={colors.dim}
              value={password}
              onChangeText={v => { setPassword(v); clrErr('password') }}
              secureTextEntry={!showPw}
              autoCapitalize="none"
              returnKeyType="next"
              onSubmitEditing={() => phoneRef.current?.focus()}
              onFocus={() => setFocusedField('password')}
              onBlur={() => setFocusedField(null)}
            />
            <TouchableOpacity style={s.eyeBtn} onPress={() => setShowPw(v => !v)}>
              <Text style={s.eyeIcon}>{showPw ? '🙈' : '👁'}</Text>
            </TouchableOpacity>
          </View>
          {password.length > 0 && (
            <View style={s.strengthWrap}>
              <View style={s.strengthBar}>
                {[1,2,3].map(i => (
                  <View key={i} style={[s.strengthSeg, { backgroundColor: i <= strength.level ? strength.color : colors.border }]} />
                ))}
              </View>
              <Text style={[s.strengthLabel, { color: strength.color }]}>{strength.label}</Text>
            </View>
          )}
          {errors.password ? <Text style={s.errTxt}>{errors.password}</Text> : null}
        </View>

        {/* ── Téléphone + indicatif ── */}
        <View style={s.field}>
          <View style={s.phoneRow}>
            <TouchableOpacity
              style={[s.codeBtn, errors.phone ? s.inputErr : undefined]}
              onPress={() => { Haptics.selectionAsync(); setCodeModal(true) }}
            >
              <Text style={s.codeBtnTxt}>
                {COUNTRY_CODES.find(c => c.code === phoneCode)?.flag ?? '🌐'} {phoneCode}
              </Text>
            </TouchableOpacity>
            <TextInput
              ref={phoneRef}
              style={[s.input, s.phoneInput, errors.phone ? s.inputErr : undefined, focusedField === 'phone' && s.inputFocused]}
              placeholder="Téléphone *"
              placeholderTextColor={colors.dim}
              value={phone}
              onChangeText={v => { setPhone(v); clrErr('phone') }}
              keyboardType="phone-pad"
              returnKeyType="next"
              onSubmitEditing={() => countryRef.current?.focus()}
              onFocus={() => setFocusedField('phone')}
              onBlur={() => setFocusedField(null)}
            />
          </View>
          {errors.phone ? <Text style={s.errTxt}>{errors.phone}</Text> : null}
        </View>

        {/* ── Pays ── */}
        <View style={s.field}>
          <TextInput
            ref={countryRef}
            style={[s.input, errors.country ? s.inputErr : undefined, focusedField === 'country' && s.inputFocused]}
            placeholder="Pays *"
            placeholderTextColor={colors.dim}
            value={country}
            onChangeText={v => { setCountry(v); clrErr('country') }}
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => cityRef.current?.focus()}
            onFocus={() => setFocusedField('country')}
            onBlur={() => setFocusedField(null)}
          />
          {errors.country ? <Text style={s.errTxt}>{errors.country}</Text> : null}
        </View>

        {/* ── Ville + Code postal ── */}
        <View style={s.row}>
          <View style={s.half}>
            <TextInput
              ref={cityRef}
              style={[s.input, errors.city ? s.inputErr : undefined, focusedField === 'city' && s.inputFocused]}
              placeholder="Ville *"
              placeholderTextColor={colors.dim}
              value={city}
              onChangeText={v => { setCity(v); clrErr('city') }}
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={() => postcodeRef.current?.focus()}
              onFocus={() => setFocusedField('city')}
              onBlur={() => setFocusedField(null)}
            />
            {errors.city ? <Text style={s.errTxt}>{errors.city}</Text> : null}
          </View>
          <View style={s.half}>
            <TextInput
              ref={postcodeRef}
              style={[s.input, errors.postcode ? s.inputErr : undefined, focusedField === 'postcode' && s.inputFocused]}
              placeholder="Code postal *"
              placeholderTextColor={colors.dim}
              value={postcode}
              onChangeText={v => { setPostcode(v); clrErr('postcode') }}
              keyboardType="default"
              returnKeyType="next"
              onSubmitEditing={() => addressRef.current?.focus()}
              onFocus={() => setFocusedField('postcode')}
              onBlur={() => setFocusedField(null)}
            />
            {errors.postcode ? <Text style={s.errTxt}>{errors.postcode}</Text> : null}
          </View>
        </View>

        {/* ── Adresse ── */}
        <View style={s.field}>
          <TextInput
            ref={addressRef}
            style={[s.input, s.textarea, errors.address ? s.inputErr : undefined, focusedField === 'address' && s.inputFocused]}
            placeholder="Adresse complète *"
            placeholderTextColor={colors.dim}
            value={address}
            onChangeText={v => { setAddress(v); clrErr('address') }}
            multiline
            numberOfLines={2}
            textAlignVertical="top"
            onFocus={() => setFocusedField('address')}
            onBlur={() => setFocusedField(null)}
          />
          {errors.address ? <Text style={s.errTxt}>{errors.address}</Text> : null}
        </View>

        {/* ── Langue ── */}
        <View style={s.field}>
          <TouchableOpacity
            style={[s.input, s.picker, errors.language ? s.inputErr : undefined]}
            onPress={() => { Haptics.selectionAsync(); setLangModal(true) }}
          >
            <Text style={language ? s.pickerVal : s.pickerPH}>
              {language || 'Langue *'}
            </Text>
            <Text style={s.pickerArrow}>▾</Text>
          </TouchableOpacity>
          {errors.language ? <Text style={s.errTxt}>{errors.language}</Text> : null}
        </View>

        {/* ── Conditions ── */}
        <TouchableOpacity
          style={s.termsRow}
          onPress={() => { Haptics.selectionAsync(); setAccepted(a => !a); clrErr('terms') }}
          activeOpacity={0.7}
        >
          <View style={[s.checkbox, accepted && s.checkboxOn]}>
            {accepted && <Text style={s.checkmark}>✓</Text>}
          </View>
          <Text style={s.termsText}>
            J'accepte les{' '}
            <Text
              style={s.termsLink}
              onPress={() => { Haptics.selectionAsync(); router.push('/terms' as any) }}
            >
              conditions d'utilisation
            </Text>
          </Text>
        </TouchableOpacity>
        {errors.terms ? <Text style={[s.errTxt, { marginLeft: 4 }]}>{errors.terms}</Text> : null}

        {/* ── Bouton ── */}
        <TouchableOpacity
          style={[s.btn, loading && s.btnOff]}
          onPress={handleRegister}
          disabled={loading}
        >
          <Text style={s.btnTxt}>{loading ? 'Création en cours…' : 'Créer mon compte →'}</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => router.back()} style={s.link}>
          <Text style={s.linkTxt}>Déjà un compte ? Se connecter</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* ── Modal indicatif pays ── */}
      <Modal visible={codeModal} transparent animationType="slide" onRequestClose={() => setCodeModal(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setCodeModal(false)}>
          <View style={s.modalSheet}>
            <Text style={s.modalTitle}>Indicatif pays</Text>
            <FlatList
              data={COUNTRY_CODES}
              keyExtractor={i => i.code}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.modalItem, phoneCode === item.code && s.modalItemActive]}
                  onPress={() => { Haptics.selectionAsync(); setPhoneCode(item.code); setCodeModal(false); clrErr('phone') }}
                >
                  <Text style={s.modalFlag}>{item.flag}</Text>
                  <Text style={s.modalName}>{item.name}</Text>
                  <Text style={s.modalCode}>{item.code}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Modal langue ── */}
      <Modal visible={langModal} transparent animationType="slide" onRequestClose={() => setLangModal(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setLangModal(false)}>
          <View style={s.modalSheet}>
            <Text style={s.modalTitle}>Langue</Text>
            {LANGUAGES.map(l => (
              <TouchableOpacity
                key={l}
                style={[s.modalItem, language === l && s.modalItemActive]}
                onPress={() => { Haptics.selectionAsync(); setLanguage(l); setLangModal(false); clrErr('language') }}
              >
                <Text style={[s.modalName, { flex: 1 }]}>{l}</Text>
                {language === l && <Text style={{ color: colors.gold }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:         { flex: 1, backgroundColor: colors.bg },
  scroll:       { paddingHorizontal: 24, paddingTop: 60, paddingBottom: 48, gap: 10 },
  logo:         { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 2 },
  title:        { fontSize: 28, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginBottom: 8 },
  row:          { flexDirection: 'row', gap: 10 },
  half:         { flex: 1, gap: 3 },
  field:        { gap: 3 },
  input:        { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 13, color: colors.fg, fontSize: 14, backgroundColor: colors.bg1 },
  inputErr:     { borderColor: 'rgba(255,80,80,0.5)' },
  inputFocused: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.06)' },
  errTxt:       { fontSize: 10, color: colors.error, fontFamily: 'Courier New' },
  textarea:     { height: 66, textAlignVertical: 'top', paddingTop: 11 },
  picker:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickerVal:    { color: colors.fg, fontSize: 14 },
  pickerPH:     { color: colors.dim, fontSize: 14 },
  pickerArrow:  { color: colors.dim, fontSize: 12 },
  // Avatar
  avatarWrap:   { alignSelf: 'center', marginBottom: 4 },
  avatarImg:    { width: 90, height: 90, borderRadius: 45, borderWidth: 2, borderColor: colors.gold },
  avatarPlaceholder: { width: 90, height: 90, borderRadius: 45, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.bg1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  avatarError:  { borderColor: 'rgba(255,80,80,0.5)' },
  avatarIcon:   { fontSize: 24 },
  avatarLabel:  { color: colors.dim, fontSize: 9, textAlign: 'center', fontFamily: 'Courier New' },
  avatarBadge:  { position: 'absolute', bottom: 0, right: 0, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  avatarBadgeText: { color: '#0A0A0A', fontSize: 12 },
  // Téléphone
  phoneRow:     { flexDirection: 'row', gap: 8 },
  codeBtn:      { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 13, backgroundColor: colors.bg1, justifyContent: 'center' },
  codeBtnTxt:   { color: colors.fg, fontSize: 13 },
  phoneInput:   { flex: 1 },
  // Password
  pwWrap:       { position: 'relative' },
  pwInput:      { paddingRight: 48 },
  eyeBtn:       { position: 'absolute', right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  eyeIcon:      { fontSize: 15 },
  strengthWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 },
  strengthBar:  { flex: 1, flexDirection: 'row', gap: 4 },
  strengthSeg:  { flex: 1, height: 3, borderRadius: 2 },
  strengthLabel:{ fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, minWidth: 36, textAlign: 'right' },
  // Terms
  termsRow:     { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 2 },
  checkbox:     { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginTop: 1, flexShrink: 0 },
  checkboxOn:   { backgroundColor: colors.gold, borderColor: colors.gold },
  checkmark:    { color: '#0A0A0A', fontSize: 11, fontWeight: '900' },
  termsText:    { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 18 },
  termsLink:    { color: colors.gold2, textDecorationLine: 'underline' },
  // Bouton
  btn:          { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 15, alignItems: 'center', marginTop: 6 },
  btnOff:       { opacity: 0.45 },
  btnTxt:       { color: '#0A0A0A', fontWeight: '800', fontSize: 15 },
  link:         { alignItems: 'center' },
  linkTxt:      { color: colors.muted, fontSize: 13 },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalSheet:   { backgroundColor: colors.bg1, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 32, maxHeight: '75%' },
  modalTitle:   { color: colors.fg, fontSize: 15, fontWeight: '700', textAlign: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalItem:    { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 20, gap: 12 },
  modalItemActive:{ backgroundColor: 'rgba(196,150,58,0.08)' },
  modalFlag:    { fontSize: 20 },
  modalName:    { color: colors.fg, fontSize: 14 },
  modalCode:    { color: colors.gold2, fontSize: 13, fontFamily: 'Courier New' },
})
