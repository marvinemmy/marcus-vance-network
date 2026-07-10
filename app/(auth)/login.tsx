import { useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Modal,
  FlatList,
  ScrollView,
  Linking,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'

// Création de compte = sur le SITE (email+mdp+question de sécurité). L'app ne crée
// jamais de compte → le nouvel utilisateur passe par le signup web puis se connecte ici.
// `signupUrl()` porte les `utm_*` : sans eux, l'écran qui a converti reste inconnu.
import { signupUrl, SITE_URL } from '../../lib/links'
// Même règle de validation d'email que forgot-password.tsx (source unique du format).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
import { db, api } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily, elevation } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import { LANG_LABELS, LANG_FLAGS, SUPPORTED_LANGS, type Lang } from '../../lib/i18n'
import Input from '../../components/ui/Input'
import Button from '../../components/ui/Button'

// Version RÉELLE du build : `expoConfig.version` vient de app.json, d'où le workflow
// build-android dérive aussi le `versionName` natif — les deux ne peuvent plus diverger.
// Pas de repli inventé : '1.0.0' affichait un numéro jamais publié. Sans valeur, on
// n'affiche pas de version plutôt que d'en afficher une fausse.
const APP_VERSION = Constants.expoConfig?.version ?? null
const OTA_VERSION = 38

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [showLangPicker, setShowLangPicker] = useState(false)
  // Cul-de-sac silencieux : login accepté MAIS le profil ne se charge pas
  // (timeout/erreur réseau) → _layout retombe en 'unauthed' et on reste figé sur
  // cet écran, sans message. On surface l'erreur ici + un bouton « Réessayer ».
  const [profileError, setProfileError] = useState(false)
  const passwordRef = useRef<TextInput>(null)
  const { lang, setLang, t } = useLang()

  // Confirme que le profil est joignable après un login accepté. Sur succès, on
  // laisse le gating de _layout (SIGNED_IN → resolveAuthState) monter le bon écran.
  // Sur échec, on ne laisse JAMAIS l'écran figé : erreur claire + retrait du
  // chargement + bouton Réessayer.
  async function verifyProfileAndProceed() {
    setProfileError(false)
    setLoading(true)
    try {
      await api('/api/profile')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      // Relance la résolution d'auth globale maintenant que le profil répond, pour
      // déclencher la navigation vers la plateforme.
      try { await db.auth.refreshSession() } catch {}
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setProfileError(true)
    } finally {
      setLoading(false)
    }
  }

  async function handleLogin() {
    if (!email.trim() || !password) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.loginFieldsRequired, `${t.email} & ${t.password}`)
    }
    // Format d'email invalide → on l'explique AVANT d'appeler l'auth (sinon erreur
    // serveur opaque). Même regex que forgot-password.tsx.
    if (!EMAIL_RE.test(email.trim())) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.forgotPwdInvalidEmail, t.email)
    }
    setProfileError(false)
    setLoading(true)
    const { error } = await db.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    if (error) {
      setLoading(false)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.loginError, error.message)
      return
    }
    // Login accepté : on confirme le chargement du profil AVANT de célébrer, sinon
    // l'utilisateur sent le succès haptique mais reste coincé sans feedback si le
    // profil échoue. verifyProfileAndProceed retire le loading dans tous les cas.
    await verifyProfileAndProceed()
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
        {/* Glow background */}
        <View style={s.glow} pointerEvents="none" />

        {/* Lang picker */}
        <TouchableOpacity
          style={s.langBtn}
          onPress={() => { Haptics.selectionAsync(); setShowLangPicker(true) }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={s.langFlag}>{LANG_FLAGS[lang]}</Text>
          <Text style={s.langLabel}>{LANG_LABELS[lang]}</Text>
          <Text style={s.langChevron}>▾</Text>
        </TouchableOpacity>

        {/* Brand */}
        <View style={s.brandWrap}>
          <Text style={s.brandTag}>M A R C U S  V A N C E</Text>
          <Text style={s.brandTitle}>{t.loginTitle}</Text>
          <Text style={s.brandSub}>{t.loginSub}</Text>
        </View>

        {/* Form */}
        <View style={s.form}>
          <Input
            placeholder={t.email}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            importantForAutofill="yes"
            returnKeyType="next"
            // « Suivant » sur le clavier email → focus direct du mot de passe
            // (plus de tap manuel dans le second champ).
            onSubmitEditing={() => passwordRef.current?.focus()}
            blurOnSubmit={false}
            accessibilityLabel={t.email}
          />
          <Input
            ref={passwordRef}
            placeholder={t.password}
            value={password}
            onChangeText={setPassword}
            secure
            accessibilityLabel={t.password}
            // Hints autofill : SANS eux, l'autofill Android remplit le champ visuel
            // mais ne déclenche PAS onChangeText → le state reste vide → « Sign in »
            // semble mort (validation « champs requis »). Avec eux, la valeur autofill
            // est propagée au state React. (bug « re-login à chaque fois » côté user.)
            autoComplete="current-password"
            textContentType="password"
            importantForAutofill="yes"
            returnKeyType="done"
            onSubmitEditing={handleLogin}
          />

          <TouchableOpacity
            onPress={() => router.push('/(auth)/forgot-password')}
            style={s.forgotWrap}
            hitSlop={{ top: 8, bottom: 8, left: 0, right: 0 }}
          >
            <Text style={s.forgotText}>{t.forgotPwd}</Text>
          </TouchableOpacity>

          <Button
            label={loading ? '' : t.loginBtn}
            onPress={handleLogin}
            loading={loading}
            size="lg"
          />

          {/* Login accepté mais profil injoignable : message honnête + Réessayer.
              Jamais d'écran figé sans feedback. */}
          {profileError && !loading && (
            <View style={s.errorBox}>
              <Text style={s.errorText}>{t.loginProfileError}</Text>
              <TouchableOpacity
                style={s.errorRetryBtn}
                onPress={() => { Haptics.selectionAsync(); verifyProfileAndProceed() }}
                activeOpacity={0.85}
              >
                <Text style={s.errorRetryText}>{t.retry}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Porte d'entrée nouvel utilisateur : la création de compte se fait sur le
              SITE (email+mdp+question de sécurité), mais le lien DOIT être visible ici,
              sinon un nouvel arrivant est en cul-de-sac. Ouvre le signup web. */}
          <View style={s.divider}>
            <View style={s.dividerLine} />
            <Text style={s.dividerText}>{(t.or ?? 'OU').toUpperCase()}</Text>
            <View style={s.dividerLine} />
          </View>

          <View style={s.signupBox}>
            <Text style={s.signupPrompt}>{t.noAccountYet}</Text>
            <TouchableOpacity
              style={s.signupBtn}
              onPress={async () => {
                const url = signupUrl('login')
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
                try {
                  await Linking.openURL(url)
                } catch {
                  // Aucun navigateur : le seul chemin d'entrée du nouvel utilisateur ne
                  // peut pas échouer en silence — on lui donne l'adresse à recopier.
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
                  Alert.alert(t.createAccountBtn, url)
                }
              }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t.createAccountBtn}
              accessibilityHint={t.createAccountFreeHint}
            >
              <Text style={s.signupBtnText}>{t.createAccountBtn}</Text>
            </TouchableOpacity>
            <Text style={s.signupHint}>{t.createAccountFreeHint}</Text>
          </View>

          {/* « Découvrir la plateforme » → site vitrine (marcusvance.com), PAS
              l'onboarding : sinon un utilisateur déjà sur l'écran de connexion
              reboucle sur le carrousel qu'il vient de quitter. */}
          <TouchableOpacity
            onPress={async () => {
              Haptics.selectionAsync()
              try { await Linking.openURL(SITE_URL) } catch {}
            }}
            style={s.discoverBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="link"
            accessibilityLabel={t.discoverPlatform}
          >
            <Text style={s.discoverText}>{t.discoverPlatform}</Text>
          </TouchableOpacity>
        </View>

        <Text style={s.version}>{APP_VERSION ? `v${APP_VERSION} · ` : ''}OTA v{OTA_VERSION}</Text>
      </ScrollView>

      {/* Language picker modal */}
      <Modal
        visible={showLangPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowLangPicker(false)}
      >
        <TouchableOpacity
          style={s.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowLangPicker(false)}
        >
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.langTitle}</Text>
            <FlatList
              data={SUPPORTED_LANGS}
              keyExtractor={l => l}
              scrollEnabled={false}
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
  root: { flex: 1, backgroundColor: palette.bg },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: sp[5],
    paddingTop: 60,
    paddingBottom: sp[8],
    gap: 0,
  },

  // Background glow
  glow: {
    position: 'absolute',
    top: -60,
    left: '50%',
    marginLeft: -200,
    width: 400,
    height: 400,
    borderRadius: 200,
    backgroundColor: palette.brandGlow,
  },

  // Lang button
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[1] + 2,
    alignSelf: 'flex-end',
    paddingVertical: sp[1] + 2,
    paddingHorizontal: sp[3],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.full,
    backgroundColor: palette.surface1,
  },
  langFlag: { fontSize: 16 },
  langLabel: { fontSize: fontSize.caption, color: palette.muted, fontFamily: fontFamily.sansMedium },
  langChevron: { fontSize: 10, color: palette.dim },

  // Brand block
  brandWrap: { marginTop: sp[10], marginBottom: sp[8], gap: sp[1] },
  brandTag: {
    fontFamily: fontFamily.mono,
    fontSize: fontSize.micro,
    letterSpacing: 3,
    color: palette.brandLight,
  },
  brandTitle: {
    fontSize: fontSize.display1,
    fontFamily: fontFamily.sansBlack,
    color: palette.fg,
    letterSpacing: -1.5,
    lineHeight: fontSize.display1 * 1.1,
    marginTop: sp[1],
  },
  brandSub: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sans,
    color: palette.muted,
    marginTop: sp[1],
  },

  // Form
  form: { gap: sp[3] },
  forgotWrap: { alignSelf: 'flex-end', marginTop: -sp[1] },
  forgotText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.brandLight,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: palette.brandLight,
    backgroundColor: palette.brandFaint,
    borderRadius: radius.lg,
    padding: sp[4],
    gap: sp[3],
  },
  errorText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.fg,
    lineHeight: fontSize.sm * 1.4,
    textAlign: 'center',
  },
  errorRetryBtn: {
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: palette.brandLight,
    borderRadius: radius.full,
    paddingVertical: sp[2],
    paddingHorizontal: sp[5],
  },
  errorRetryText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansBold,
    color: palette.brandLight,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[3],
    marginVertical: sp[1],
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: palette.border },
  dividerText: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.mono,
    color: palette.dim,
    letterSpacing: 1,
  },
  signupBox: { alignItems: 'center', gap: sp[2] },
  signupPrompt: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
  },
  signupBtn: {
    alignSelf: 'stretch',
    borderWidth: 1.5,
    borderColor: palette.brandLight,
    borderRadius: radius.full,
    paddingVertical: sp[3] + 2,
    alignItems: 'center',
    backgroundColor: palette.brandFaint,
  },
  signupBtnText: {
    fontSize: fontSize.md ?? fontSize.sm,
    fontFamily: fontFamily.sansBold,
    color: palette.brandLight,
    letterSpacing: 0.2,
  },
  signupHint: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: palette.dim,
    textAlign: 'center',
  },
  discoverBtn: { alignItems: 'center', paddingVertical: sp[3], minHeight: 44, justifyContent: 'center' },
  discoverText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
  },

  version: {
    textAlign: 'center',
    fontFamily: fontFamily.mono,
    fontSize: fontSize.micro,
    color: palette.muted,
    letterSpacing: 1,
    marginTop: sp[6],
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: palette.surface1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: sp[3],
    paddingBottom: 44,
    ...elevation.lg,
  },
  modalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.surface4,
    alignSelf: 'center',
    marginBottom: sp[3],
  },
  modalTitle: {
    fontFamily: fontFamily.mono,
    fontSize: fontSize.micro,
    letterSpacing: 3,
    color: palette.muted,
    textAlign: 'center',
    marginBottom: sp[3],
    textTransform: 'uppercase',
  },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[4],
    paddingHorizontal: sp[6],
    paddingVertical: sp[3] + 2,
  },
  langRowActive: { backgroundColor: palette.brandFaint },
  langRowFlag: { fontSize: 24 },
  langRowLabel: {
    flex: 1,
    fontSize: fontSize.lg,
    fontFamily: fontFamily.sansMedium,
    color: palette.fg,
  },
  langRowLabelActive: { color: palette.brandLight, fontFamily: fontFamily.sansBold },
  checkmark: { fontSize: 16, color: palette.brandLight },
})
