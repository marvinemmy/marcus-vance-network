import { useState } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, Alert, Modal, FlatList, ScrollView,
} from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'
import { db } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily, elevation } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import { LANG_LABELS, LANG_FLAGS, SUPPORTED_LANGS, type Lang } from '../../lib/i18n'
import Input from '../../components/ui/Input'
import Button from '../../components/ui/Button'

const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0'
const OTA_VERSION = 38

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [showLangPicker, setShowLangPicker] = useState(false)
  const { lang, setLang, t } = useLang()

  async function handleLogin() {
    if (!email.trim() || !password) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.loginFieldsRequired, `${t.email} & ${t.password}`)
    }
    setLoading(true)
    const { error } = await db.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    setLoading(false)
    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.loginError, error.message)
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      // Pas de navigation en dur : SIGNED_IN → le gating de _layout monte le bon
      // écran selon l'état réel (authed / no_license / incomplete_profile). Un
      // `replace('/(tabs)')` était trompeur pour un compte non authed.
    }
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
          />
          <Input
            placeholder={t.password}
            value={password}
            onChangeText={setPassword}
            secure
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

          {/* Le compte est créé sur le SITE (funnel gated : il faut un compte web
              pour accéder au téléchargement de l'APK). Quand l'utilisateur ouvre
              l'app, il a DÉJÀ un compte → le LOGIN est la voie claire. « Créer un
              compte » n'est plus une option co-égale (divider « ou » retiré) mais
              un simple repli discret pour le cas rare d'un sideload hors-site. */}
          <TouchableOpacity
            onPress={() => router.push('/(auth)/register')}
            style={s.discoverBtn}
          >
            <Text style={s.discoverText}>{t.registerBtn}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(auth)/onboarding')}
            style={s.discoverBtn}
          >
            <Text style={s.discoverText}>{t.discoverPlatform}</Text>
          </TouchableOpacity>
        </View>

        <Text style={s.version}>v{APP_VERSION} · OTA v{OTA_VERSION}</Text>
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
  discoverBtn: { alignItems: 'center', paddingVertical: sp[2] },
  discoverText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.dim,
  },

  version: {
    textAlign: 'center',
    fontFamily: fontFamily.mono,
    fontSize: fontSize.micro,
    color: palette.dim,
    letterSpacing: 1,
    marginTop: sp[6],
    opacity: 0.5,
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
