import { useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  FlatList,
  Image,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { db } from '../../lib/api-client'
import { resetStreak } from '../../lib/analytics'
import { palette, sp, radius, fontSize, fontFamily, elevation } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'
import Input from '../../components/ui/Input'
import Button from '../../components/ui/Button'

// Indicatifs téléphoniques. `nameKey` pointe vers une clé i18n pour l'affichage traduit.
const COUNTRY_CODES: { code: string; flag: string; nameKey: keyof T }[] = [
  { code: '+1',    flag: '🇺🇸', nameKey: 'regCountry_us' },
  { code: '+33',   flag: '🇫🇷', nameKey: 'regCountry_fr' },
  { code: '+44',   flag: '🇬🇧', nameKey: 'regCountry_gb' },
  { code: '+49',   flag: '🇩🇪', nameKey: 'regCountry_de' },
  { code: '+34',   flag: '🇪🇸', nameKey: 'regCountry_es' },
  { code: '+39',   flag: '🇮🇹', nameKey: 'regCountry_it' },
  { code: '+32',   flag: '🇧🇪', nameKey: 'regCountry_be' },
  { code: '+41',   flag: '🇨🇭', nameKey: 'regCountry_ch' },
  { code: '+212',  flag: '🇲🇦', nameKey: 'regCountry_ma' },
  { code: '+213',  flag: '🇩🇿', nameKey: 'regCountry_dz' },
  { code: '+216',  flag: '🇹🇳', nameKey: 'regCountry_tn' },
  { code: '+221',  flag: '🇸🇳', nameKey: 'regCountry_sn' },
  { code: '+225',  flag: '🇨🇮', nameKey: 'regCountry_ci' },
  { code: '+237',  flag: '🇨🇲', nameKey: 'regCountry_cm' },
  { code: '+243',  flag: '🇨🇩', nameKey: 'regCountry_cd' },
  { code: '+229',  flag: '🇧🇯', nameKey: 'regCountry_bj' },
  { code: '+226',  flag: '🇧🇫', nameKey: 'regCountry_bf' },
  { code: '+223',  flag: '🇲🇱', nameKey: 'regCountry_ml' },
  { code: '+224',  flag: '🇬🇳', nameKey: 'regCountry_gn' },
  { code: '+509',  flag: '🇭🇹', nameKey: 'regCountry_ht' },
  { code: '+1514', flag: '🇨🇦', nameKey: 'regCountry_qc' },
  { code: '+55',   flag: '🇧🇷', nameKey: 'regCountry_br' },
  { code: '+971',  flag: '🇦🇪', nameKey: 'regCountry_ae' },
  { code: '+966',  flag: '🇸🇦', nameKey: 'regCountry_sa' },
]

// Noms de langues affichés en natif (convention universelle des sélecteurs de langue) :
// c'est aussi la valeur stockée comme préférence de langue du profil.
const LANGUAGES = ['Français', 'English', 'Español', 'Deutsch', 'Italiano', 'Português', 'Русский']

// Questions de sécurité prédéfinies + option « Autre » (question personnalisée).
// On référence des clés i18n ; la 6e (custom) sert d'identifiant pour le champ libre.
const SECURITY_QUESTION_KEYS: (keyof T)[] = ['regSecQ1', 'regSecQ2', 'regSecQ3', 'regSecQ4', 'regSecQ5', 'regSecQCustom']

type Errors = {
  firstName?: string; lastName?: string; email?: string; password?: string
  phone?: string; country?: string; city?: string; language?: string; terms?: string
  securityQuestion?: string; securityAnswer?: string
}

function validate(f: {
  firstName: string; lastName: string; email: string; password: string
  phone: string; country: string; city: string; language: string; accepted: boolean
  securityQuestion: string; customQuestion: string; securityAnswer: string
}, t: T): Errors {
  const e: Errors = {}
  if (!f.firstName.trim())  e.firstName = t.regValFirstName
  if (!f.lastName.trim())   e.lastName  = t.regValLastName
  if (!f.email.trim())      e.email     = t.regValEmailReq
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = t.regValEmailInvalid
  if (!f.password)          e.password  = t.regValPwdReq
  else if (f.password.length < 8) e.password = t.regValPwdShort
  // Téléphone / pays / ville rendus OPTIONNELS : réduit la friction d'inscription
  // (10 champs requis → moins d'abandon). Validés seulement s'ils sont renseignés.
  if (!f.language)          e.language  = t.regValLanguage
  if (!f.securityQuestion)  e.securityQuestion = t.regValSecQ
  else if (f.securityQuestion === t.regSecQCustom && !f.customQuestion.trim()) e.securityQuestion = t.regValSecQCustom
  if (!f.securityAnswer.trim()) e.securityAnswer = t.regValSecAnswer
  if (!f.accepted)          e.terms     = t.regValTerms
  return e
}

function pwStrength(pw: string, t: T): { level: 0|1|2|3; label: string; color: string } {
  if (!pw.length) return { level: 0, label: '', color: 'transparent' }
  let s = 0
  if (pw.length >= 8) s++
  if (/[A-Z]/.test(pw)) s++
  if (/[0-9]/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  if (s <= 1) return { level: 1, label: t.regPwStrengthWeak, color: palette.negative }
  if (s === 2) return { level: 2, label: t.regPwStrengthMedium, color: palette.brand }
  return { level: 3, label: t.regPwStrengthStrong, color: palette.positive }
}

export default function RegisterScreen() {
  const { t } = useLang()
  const [firstName, setFirstName] = useState('')
  const [lastName,  setLastName]  = useState('')
  const [email,     setEmail]     = useState('')
  const [password,  setPassword]  = useState('')
  const [phoneCode, setPhoneCode] = useState('+33')
  const [phone,     setPhone]     = useState('')
  const [country,   setCountry]   = useState('')
  const [city,      setCity]      = useState('')
  const [language,  setLanguage]  = useState('')
  const [avatarUri, setAvatarUri] = useState<string | null>(null)
  const [securityQuestion, setSecurityQuestion] = useState('')
  const [customQuestion,   setCustomQuestion]   = useState('')
  const [securityAnswer,   setSecurityAnswer]   = useState('')
  const [accepted,  setAccepted]  = useState(false)
  const [loading,   setLoading]   = useState(false)
  const [errors,    setErrors]    = useState<Errors>({})
  const [codeModal, setCodeModal] = useState(false)
  const [langModal, setLangModal] = useState(false)
  const [secQModal, setSecQModal] = useState(false)

  const strength = pwStrength(password, t)

  function clrErr<K extends keyof Errors>(k: K) {
    setErrors(e => ({ ...e, [k]: undefined }))
  }

  async function pickAvatar() {
    Haptics.selectionAsync()
    Alert.alert(t.regPhotoTitle, t.regPhotoBody, [
      { text: t.regPhotoCamera, onPress: launchCamera },
      { text: t.regPhotoGallery, onPress: launchGallery },
      { text: t.cancel, style: 'cancel' },
    ])
  }

  async function launchCamera() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') return Alert.alert(t.regPermDeniedTitle, t.regPermCamera)
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.6 })
    if (!res.canceled && res.assets[0]) setAvatarUri(res.assets[0].uri)
  }

  async function launchGallery() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (status !== 'granted') return Alert.alert(t.regPermDeniedTitle, t.regPermGallery)
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.6 })
    if (!res.canceled && res.assets[0]) setAvatarUri(res.assets[0].uri)
  }

  async function handleRegister() {
    const e = validate({ firstName, lastName, email, password, phone, country, city, language, accepted, securityQuestion, customQuestion, securityAnswer }, t)
    setErrors(e)
    if (Object.keys(e).length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return
    }

    const finalQuestion = securityQuestion === t.regSecQCustom ? customQuestion.trim() : securityQuestion

    setLoading(true)

    // Le shim db.auth.signUp envoie tout (email, password + extra) à la
    // RACINE du payload /auth/register. RegisterRequest attend les champs profil
    // à la racine (first_name, language, …) — PAS sous options.data (qui serait
    // ignoré). On passe donc les champs profil directement à la racine.
    // TODO avatar upload : avatarUri est une URI locale (file://) jamais uploadée.
    //   L'upload nécessite le JWT (présent seulement après signUp) + un Blob via
    //   db.storage.from('profiles').upload(). À faire en post-inscription,
    //   comme dans profile.tsx > uploadAvatar(). Pour l'instant non persisté.
    const { data, error } = await db.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      first_name: firstName.trim(),
      last_name:  lastName.trim(),
      phone:      `${phoneCode}${phone.trim().replace(/\D/g, '')}`,
      country:    country.trim(),
      city:       city.trim(),
      language,
      security_question: finalQuestion,
      security_answer:   securityAnswer.trim(),
    })

    if (error) {
      setLoading(false)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.error, error.message)
    }

    if (!data?.user?.id) {
      setLoading(false)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.error, t.regErrProfileNotInit)
    }

    // Filet de sécurité : re-pousse le profil (dont `language`) via PATCH /api/profile.
    // Garantit la persistance même si le contrat racine de /auth/register évolue.
    try {
      await db.from('profiles').update({
        first_name: firstName.trim(),
        last_name:  lastName.trim(),
        phone:      `${phoneCode}${phone.trim().replace(/\D/g, '')}`,
        country:    country.trim(),
        city:       city.trim(),
        language,
      }).eq('id', data.user.id)
    } catch (err) {
      // profile patch is non-blocking; ignore failure
    }

    // Nouveau compte → on repart d'un streak vierge (sinon il hérite du streak
    // APPAREIL d'un compte précédent : « 2 jours de suite » sur un compte neuf).
    await resetStreak()

    setLoading(false)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    // Pas de navigation en dur : `signUp` a émis SIGNED_IN → le gating de
    // _layout résout l'état réel (no_license / incomplete_profile / authed) et
    // monte le bon écran. Un `replace('/(tabs)')` ici était contredit aussitôt
    // (l'onglet n'est pas monté pour un compte sans licence).
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={s.root}
    >
      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={s.backBtn}>←</Text>
          </TouchableOpacity>
          <Text style={s.brandTag}>M A R C U S  V A N C E</Text>
          <View style={{ width: 32 }} />
        </View>

        <Text style={s.title}>{t.registerTitle}</Text>
        <Text style={s.sub}>{t.regSub}</Text>

        {/* Avatar */}
        <TouchableOpacity style={s.avatarWrap} onPress={pickAvatar} activeOpacity={0.8}>
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={s.avatarImg} />
          ) : (
            <View style={s.avatarPlaceholder}>
              <Text style={s.avatarIcon}>📸</Text>
              <Text style={s.avatarLabel}>{t.regAvatarLabel}</Text>
            </View>
          )}
          <View style={s.avatarBadge}><Text style={s.avatarBadgeText}>＋</Text></View>
        </TouchableOpacity>

        {/* Name row */}
        <View style={s.row}>
          <View style={s.half}>
            <Input
              placeholder={`${t.firstName} *`}
              value={firstName}
              onChangeText={v => { setFirstName(v); clrErr('firstName') }}
              autoCapitalize="words"
              autoComplete="name-given"
              textContentType="givenName"
              importantForAutofill="yes"
              returnKeyType="next"
              error={errors.firstName}
              containerStyle={s.halfInput}
            />
          </View>
          <View style={s.half}>
            <Input
              placeholder={`${t.lastName} *`}
              value={lastName}
              onChangeText={v => { setLastName(v); clrErr('lastName') }}
              autoCapitalize="words"
              autoComplete="name-family"
              textContentType="familyName"
              importantForAutofill="yes"
              returnKeyType="next"
              error={errors.lastName}
              containerStyle={s.halfInput}
            />
          </View>
        </View>

        <Input
          placeholder={`${t.email} *`}
          value={email}
          onChangeText={v => { setEmail(v); clrErr('email') }}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          importantForAutofill="yes"
          error={errors.email}
        />

        <View>
          <Input
            placeholder={`${t.password} ${t.regPwHint} *`}
            value={password}
            onChangeText={v => { setPassword(v); clrErr('password') }}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            importantForAutofill="yes"
            error={errors.password}
          />
          {password.length > 0 && (
            <View style={s.strengthWrap}>
              <View style={s.strengthBar}>
                {[1,2,3].map(i => (
                  <View key={i} style={[s.strengthSeg, { backgroundColor: i <= strength.level ? strength.color : palette.border }]} />
                ))}
              </View>
              <Text style={[s.strengthLabel, { color: strength.color }]}>{strength.label}</Text>
            </View>
          )}
        </View>

        {/* Phone */}
        <View style={s.phoneRow}>
          <TouchableOpacity
            style={[s.codeBtn, !!errors.phone && s.inputErr]}
            onPress={() => { Haptics.selectionAsync(); setCodeModal(true) }}
          >
            <Text style={s.codeBtnTxt}>
              {COUNTRY_CODES.find(c => c.code === phoneCode)?.flag ?? '🌐'} {phoneCode}
            </Text>
          </TouchableOpacity>
          <View style={s.flex}>
            <Input
              placeholder={t.phone}
              value={phone}
              onChangeText={v => { setPhone(v); clrErr('phone') }}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              importantForAutofill="yes"
              error={errors.phone}
            />
          </View>
        </View>

        {/* Country + City */}
        <View style={s.row}>
          <View style={s.half}>
            <Input
              placeholder={t.country}
              value={country}
              onChangeText={v => { setCountry(v); clrErr('country') }}
              autoCapitalize="words"
              error={errors.country}
              containerStyle={s.halfInput}
            />
          </View>
          <View style={s.half}>
            <Input
              placeholder={t.regCityPlaceholder}
              value={city}
              onChangeText={v => { setCity(v); clrErr('city') }}
              autoCapitalize="words"
              error={errors.city}
              containerStyle={s.halfInput}
            />
          </View>
        </View>

        {/* Language */}
        <TouchableOpacity
          style={[s.picker, !!errors.language && s.inputErr]}
          onPress={() => { Haptics.selectionAsync(); setLangModal(true) }}
        >
          <Text style={language ? s.pickerVal : s.pickerPH}>
            {language || `${t.langTitle} *`}
          </Text>
          <Text style={s.pickerArrow}>▾</Text>
        </TouchableOpacity>
        {errors.language ? <Text style={s.errTxt}>{errors.language}</Text> : null}

        {/* Question de sécurité */}
        <TouchableOpacity
          style={[s.picker, !!errors.securityQuestion && s.inputErr]}
          onPress={() => { Haptics.selectionAsync(); setSecQModal(true) }}
        >
          <Text style={securityQuestion ? s.pickerVal : s.pickerPH} numberOfLines={1}>
            {securityQuestion || `${t.regSecQPlaceholder} *`}
          </Text>
          <Text style={s.pickerArrow}>▾</Text>
        </TouchableOpacity>

        {securityQuestion === t.regSecQCustom && (
          <Input
            placeholder={`${t.regSecQCustomPlaceholder} *`}
            value={customQuestion}
            onChangeText={v => { setCustomQuestion(v); clrErr('securityQuestion') }}
          />
        )}

        {securityQuestion ? (
          <Input
            placeholder={`${t.regSecAnswerPlaceholder} *`}
            value={securityAnswer}
            onChangeText={v => { setSecurityAnswer(v); clrErr('securityAnswer') }}
            autoCapitalize="none"
            error={errors.securityAnswer}
          />
        ) : null}
        {errors.securityQuestion ? <Text style={s.errTxt}>{errors.securityQuestion}</Text> : null}

        <Text style={s.secWarning}>{t.regSecWarning}</Text>

        {/* Terms */}
        <TouchableOpacity
          style={s.termsRow}
          onPress={() => { Haptics.selectionAsync(); setAccepted(a => !a); clrErr('terms') }}
          activeOpacity={0.7}
        >
          <View style={[s.checkbox, accepted && s.checkboxOn]}>
            {accepted && <Text style={s.checkmark}>✓</Text>}
          </View>
          <Text style={s.termsText}>
            {t.regTermsPrefix}
            <Text style={s.termsLink} onPress={() => { Haptics.selectionAsync(); router.push('/terms' as any) }}>
              {t.termsOfUse}
            </Text>
            {' & '}
            <Text style={s.termsLink} onPress={() => { Haptics.selectionAsync(); router.push('/privacy' as any) }}>
              {t.privacyPolicy}
            </Text>
          </Text>
        </TouchableOpacity>
        {errors.terms ? <Text style={s.errTxt}>{errors.terms}</Text> : null}

        <Button
          label={t.registerBtn}
          onPress={handleRegister}
          loading={loading}
          size="lg"
        />

        <TouchableOpacity onPress={() => router.back()} style={s.loginLink}>
          <Text style={s.loginLinkTxt}>{t.alreadyAccount}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Country code modal */}
      <Modal visible={codeModal} transparent animationType="slide" onRequestClose={() => setCodeModal(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setCodeModal(false)}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.regCodeModalTitle}</Text>
            <FlatList
              data={COUNTRY_CODES}
              keyExtractor={i => i.code}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.modalItem, phoneCode === item.code && s.modalItemActive]}
                  onPress={() => { Haptics.selectionAsync(); setPhoneCode(item.code); setCodeModal(false); clrErr('phone') }}
                >
                  <Text style={s.modalFlag}>{item.flag}</Text>
                  <Text style={s.modalName}>{t[item.nameKey] as string}</Text>
                  <Text style={s.modalCode}>{item.code}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Language modal */}
      <Modal visible={langModal} transparent animationType="slide" onRequestClose={() => setLangModal(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setLangModal(false)}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.langTitle}</Text>
            {LANGUAGES.map(l => (
              <TouchableOpacity
                key={l}
                style={[s.modalItem, language === l && s.modalItemActive]}
                onPress={() => { Haptics.selectionAsync(); setLanguage(l); setLangModal(false); clrErr('language') }}
              >
                <Text style={[s.modalName, { flex: 1 }]}>{l}</Text>
                {language === l && <Text style={{ color: palette.brand }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Security question modal */}
      <Modal visible={secQModal} transparent animationType="slide" onRequestClose={() => setSecQModal(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setSecQModal(false)}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.regSecQModalTitle}</Text>
            {SECURITY_QUESTION_KEYS.map(qKey => {
              const q = t[qKey] as string
              return (
                <TouchableOpacity
                  key={qKey}
                  style={[s.modalItem, securityQuestion === q && s.modalItemActive]}
                  onPress={() => { Haptics.selectionAsync(); setSecurityQuestion(q); setSecQModal(false); clrErr('securityQuestion') }}
                >
                  <Text style={[s.modalName, { flex: 1 }]}>{q}</Text>
                  {securityQuestion === q && <Text style={{ color: palette.brand }}>✓</Text>}
                </TouchableOpacity>
              )
            })}
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingHorizontal: sp[5], paddingTop: sp[5], paddingBottom: sp[12], gap: sp[3] },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: sp[2] },
  backBtn: { fontSize: 22, color: palette.brandLight, width: 32, textAlign: 'center' },
  brandTag: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2.5, color: palette.brandLight },

  title: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1, marginBottom: -sp[2] },
  sub: { fontSize: fontSize.sm, fontFamily: fontFamily.sans, color: palette.muted },

  // Avatar
  avatarWrap: { alignSelf: 'center', marginVertical: sp[2] },
  avatarImg: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, borderColor: palette.brand },
  avatarPlaceholder: {
    width: 88, height: 88, borderRadius: 44,
    borderWidth: 1.5, borderColor: palette.border,
    borderStyle: 'dashed',
    backgroundColor: palette.surface1,
    alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  avatarIcon: { fontSize: 22 },
  avatarLabel: { color: palette.dim, fontSize: fontSize.micro, textAlign: 'center', fontFamily: fontFamily.mono },
  avatarBadge: {
    position: 'absolute', bottom: 0, right: 0,
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: palette.brand,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: palette.bg,
  },
  avatarBadgeText: { color: palette.onBrand, fontSize: 13, fontWeight: '700', lineHeight: 16 },

  // Layout
  row: { flexDirection: 'row', gap: sp[2] },
  half: { flex: 1 },
  halfInput: { flex: 1 },
  flex: { flex: 1 },

  // Phone
  phoneRow: { flexDirection: 'row', gap: sp[2], alignItems: 'flex-start' },
  codeBtn: {
    borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.md, paddingHorizontal: sp[3],
    height: 52, backgroundColor: palette.surface1,
    justifyContent: 'center',
  },
  codeBtnTxt: { color: palette.fg, fontSize: fontSize.sm, fontFamily: fontFamily.sansMedium },

  // Language picker
  picker: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.md, paddingHorizontal: sp[4],
    height: 52, backgroundColor: palette.surface1,
  },
  pickerVal: { color: palette.fg, fontSize: fontSize.md, fontFamily: fontFamily.sans },
  pickerPH: { color: palette.dim, fontSize: fontSize.md },
  pickerArrow: { color: palette.dim, fontSize: 12 },

  inputErr: { borderColor: palette.negative + '60' },
  errTxt: { fontSize: fontSize.caption, color: palette.negative, fontFamily: fontFamily.sansMedium },

  secWarning: {
    fontSize: fontSize.xs, color: palette.brandLight, lineHeight: 18,
    backgroundColor: palette.brandFaint, borderRadius: radius.md,
    paddingHorizontal: sp[3], paddingVertical: sp[2],
  },

  // Strength
  strengthWrap: { flexDirection: 'row', alignItems: 'center', gap: sp[2], marginTop: sp[1] },
  strengthBar: { flex: 1, flexDirection: 'row', gap: sp[1] },
  strengthSeg: { flex: 1, height: 3, borderRadius: 2 },
  strengthLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, minWidth: 40, textAlign: 'right' },

  // Terms
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3] },
  checkbox: {
    width: 20, height: 20, borderRadius: radius.xs - 2,
    borderWidth: 1.5, borderColor: palette.border,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 2, flexShrink: 0,
  },
  checkboxOn: { backgroundColor: palette.brand, borderColor: palette.brand },
  checkmark: { color: palette.onBrand, fontSize: 11, fontWeight: '900' },
  termsText: { flex: 1, color: palette.muted, fontSize: fontSize.xs, lineHeight: 20 },
  termsLink: { color: palette.brandLight, textDecorationLine: 'underline' },

  loginLink: { alignItems: 'center' },
  loginLinkTxt: { color: palette.muted, fontSize: fontSize.sm, fontFamily: fontFamily.sansMedium },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: palette.surface1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: sp[3],
    paddingBottom: 44,
    maxHeight: '75%',
    ...elevation.lg,
  },
  modalHandle: {
    width: 36, height: 4, borderRadius: 2,
    backgroundColor: palette.surface4,
    alignSelf: 'center', marginBottom: sp[3],
  },
  modalTitle: {
    color: palette.fg, fontSize: fontSize.md,
    fontFamily: fontFamily.sansBold,
    textAlign: 'center',
    paddingVertical: sp[3],
    borderBottomWidth: 1, borderBottomColor: palette.border,
    marginBottom: sp[1],
  },
  modalItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: sp[3], paddingHorizontal: sp[5], gap: sp[3],
  },
  modalItemActive: { backgroundColor: palette.brandFaint },
  modalFlag: { fontSize: 20 },
  modalName: { color: palette.fg, fontSize: fontSize.md, fontFamily: fontFamily.sans, flex: 1 },
  modalCode: { color: palette.brandLight, fontSize: fontSize.sm, fontFamily: fontFamily.mono },
})
