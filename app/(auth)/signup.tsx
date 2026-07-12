/**
 * signup.tsx — CRÉATION DE COMPTE DANS L'APP.
 *
 * Le cul-de-sac réparé ici : l'app ne savait pas créer de compte. Les deux seules portes
 * d'entrée du nouvel utilisateur (dernier slide d'onboarding, écran de login) appelaient
 * `Linking.openURL(signupUrl(...))` — elles ÉJECTAIENT vers le navigateur. Le parcours
 * réel était : installer l'APK → quitter l'app → formulaire web → revenir à la main →
 * RE-SAISIR email et mot de passe sur le login. Trois occasions d'abandonner avant
 * d'avoir vu un seul cours. `db.auth.signUp()` existait depuis toujours (api-client.ts)
 * et n'était appelé par personne : du code mort en travers du funnel install→abonné.
 *
 * La justification qui figurait dans `lib/links.ts` — « la page web capte l'attribution
 * et IMPOSE la question de sécurité » — était fausse sur les deux points : l'attribution
 * voyage très bien dans le corps de la requête (`RegisterRequest.attribution`), et la
 * page web marque la question « optional ». Les comptes irrécupérables qu'on redoutait,
 * le web en fabriquait déjà.
 *
 * ── La question de sécurité est OBLIGATOIRE ici, et c'est délibéré ────────────────
 * Le produit n'envoie AUCUN email transactionnel : la question de sécurité est le seul
 * mécanisme de réinitialisation qui existe (`/auth/reset-password`). Sans elle,
 * `forgot-password.tsx` n'a littéralement pas d'issue — il renvoie vers `mailto:support`.
 * Et l'app n'offre aucun écran pour l'ajouter APRÈS coup (le wrapper existe dans
 * api-client, personne ne l'appelle). L'inscription est donc le seul instant où elle
 * peut être captée : un menu déroulant et un champ, contre un compte définitivement
 * perdu au premier mot de passe oublié.
 *
 * Ce que l'écran ne fait PAS : deviner les règles du serveur. Longueur minimale du mot
 * de passe, montant du cadeau de bienvenue, nécessité d'un captcha → tout vient de
 * `GET /auth/signup-config`. Une règle recopiée dérive, et le formulaire finit par
 * valider un mot de passe que `/auth/register` refusera.
 */
import { useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  FlatList,
  Linking,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'

import { db } from '../../lib/api-client'
import { signupUrl } from '../../lib/links'
import { palette, sp, radius, fontSize, fontFamily, elevation } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import Input from '../../components/ui/Input'
import Button from '../../components/ui/Button'

// Même règle d'email que login.tsx / forgot-password.tsx (source unique du format).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Repli si /auth/signup-config ne répond pas. Le serveur reste l'autorité : s'il refuse
// le mot de passe, on affiche SON message, pas une supposition du client.
const MIN_PW_FALLBACK = 8

// Index sentinelle du choix « écrire ma propre question » dans le sélecteur.
const CUSTOM = -1

export default function SignupScreen() {
  const { lang, t } = useLang()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [qIndex, setQIndex] = useState<number | null>(null)   // null = rien choisi
  const [customQ, setCustomQ] = useState('')
  const [answer, setAnswer] = useState('')
  const [referral, setReferral] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showQPicker, setShowQPicker] = useState(false)
  const [minPw, setMinPw] = useState(MIN_PW_FALLBACK)
  // null = pas encore su. On n'attend PAS cette réponse pour afficher le formulaire :
  // un écran d'inscription resté blanc parce qu'un appel de config traîne, c'est le même
  // abandon qu'un cul-de-sac.
  const [captchaRequired, setCaptchaRequired] = useState<boolean | null>(null)

  const pwRef = useRef<TextInput>(null)
  const confirmRef = useRef<TextInput>(null)

  // Les 6 questions + « autre » sont déjà traduites dans les 13 langues (signupQuestions).
  const QUESTIONS = t.signupQuestions
  const questionLabel = (i: number) => (i === CUSTOM ? t.signupCustomQuestion : QUESTIONS[i])

  useEffect(() => {
    let alive = true
    db.auth.signupConfig().then(cfg => {
      if (!alive || !cfg) return
      setCaptchaRequired(Boolean(cfg.captcha_required))
      if (cfg.min_password_length > 0) setMinPw(cfg.min_password_length)
    })
    return () => { alive = false }
  }, [])

  /**
   * Le serveur exige une preuve d'humanité que l'app native ne sait pas produire
   * (Turnstile est un widget navigateur). On ne laisse pas l'utilisateur buter sur un
   * 403 : on l'emmène finir sur le site. Un repli, jamais une impasse.
   */
  async function fallbackToWeb() {
    const url = signupUrl('login')
    try {
      await Linking.openURL(url)
    } catch {
      Alert.alert(t.signupTitle, url)   // aucun navigateur : adresse recopiable
    }
  }

  function askWebFallback() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    Alert.alert(t.signupTitle, t.signupWebRequired, [
      { text: t.cancel, style: 'cancel' },
      { text: t.signupSubmit, onPress: fallbackToWeb },
    ])
  }

  function strength(pw: string): { label: string; ratio: number } {
    let score = 0
    if (pw.length >= minPw) score++
    if (pw.length >= 12) score++
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
    if (/\d/.test(pw)) score++
    if (/[^A-Za-z0-9]/.test(pw)) score++
    if (score <= 2) return { label: t.regPwStrengthWeak, ratio: 0.34 }
    if (score <= 3) return { label: t.regPwStrengthMedium, ratio: 0.67 }
    return { label: t.regPwStrengthStrong, ratio: 1 }
  }

  /** Premier défaut du formulaire, ou null s'il est complet. */
  function firstError(): string | null {
    if (!email.trim()) return t.regValEmailReq
    if (!EMAIL_RE.test(email.trim())) return t.regValEmailInvalid
    if (!password) return t.regValPwdReq
    if (password.length < minPw) return t.signupPwdTooShort
    if (confirm !== password) return t.signupPwdMismatch
    // Question de sécurité : obligatoire (cf. en-tête — c'est le SEUL mécanisme de
    // récupération du produit, et l'app n'offre aucun moyen de l'ajouter plus tard).
    if (qIndex === null) return t.regValSecQ
    if (qIndex === CUSTOM && !customQ.trim()) return t.regValSecQCustom
    if (!answer.trim()) return t.signupAnswerRequired
    if (!accepted) return t.signupAcceptRequired
    return null
  }

  async function handleSignup() {
    const err = firstError()
    if (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      return Alert.alert(t.signupError, err)
    }
    // Turnstile armé côté serveur → /auth/register répondrait 403. On bascule AVANT de
    // faire remplir un formulaire pour rien.
    if (captchaRequired) return askWebFallback()

    setLoading(true)
    const { data, error } = await db.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      language: lang,
      security_question: (qIndex === CUSTOM ? customQ.trim() : QUESTIONS[qIndex!]).slice(0, 300),
      security_answer: answer.trim(),
      referral_code: referral.trim() || undefined,
      // Attribution PUB — c'était l'argument n°1 pour garder l'inscription sur le web.
      // Le serveur accepte le même dictionnaire que la page web et le complète avec
      // l'IP + le User-Agent captés côté serveur.
      attribution: {
        utm_source: 'app',
        utm_medium: Platform.OS,
        utm_campaign: 'inapp_signup',
        landing: 'app/(auth)/signup',
      },
    })
    setLoading(false)

    if (error || !data) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      const msg = error?.message ?? ''
      // 403 anti-robot : Turnstile a été armé entre-temps, ou la config n'avait pas
      // répondu au montage. On propose la seule voie qui aboutit, plutôt qu'un échec sec.
      if (/robot|captcha/i.test(msg)) return askWebFallback()
      return Alert.alert(t.signupError, msg || t.signupError)
    }

    // Compte créé ET session ouverte : `signUp` a posé le token et émis SIGNED_IN, que
    // `_layout` écoute → il monte (tabs) tout seul. Aucune re-saisie, aucun retour au
    // login. On annonce le cadeau par-dessus : sans ça, le nouvel inscrit découvre un
    // catalogue verrouillé sans savoir qu'il a déjà de quoi ouvrir son premier cours.
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    const gems = data.welcome_gems
    const cost = data.course_gem_cost
    if (gems > 0) {
      const corps: string[] = []
      if (cost > 0) corps.push(t.signupGiftBody.replace('{cost}', String(cost)))
      if (data.referral_applied) corps.push(t.signupReferralOk)
      Alert.alert(t.signupGiftTitle.replace('{gems}', String(gems)), corps.join('\n\n'))
    }
  }

  const pw = strength(password)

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
        <View style={s.glow} pointerEvents="none" />

        <View style={s.brandWrap}>
          <Text style={s.brandTag}>M A R C U S  V A N C E</Text>
          <Text style={s.brandTitle}>{t.signupTitle}</Text>
          <Text style={s.brandSub}>{t.signupSub}</Text>
        </View>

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
            onSubmitEditing={() => pwRef.current?.focus()}
            blurOnSubmit={false}
            accessibilityLabel={t.email}
          />

          <Input
            ref={pwRef}
            placeholder={t.signupPwdPlaceholder}
            value={password}
            onChangeText={setPassword}
            secure
            // Hints autofill : sans eux, le gestionnaire de mots de passe Android remplit
            // le champ visuel sans déclencher onChangeText → le state reste vide et le
            // bouton semble mort. (Le bug déjà corrigé sur login.tsx.)
            autoComplete="new-password"
            textContentType="newPassword"
            importantForAutofill="yes"
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
            blurOnSubmit={false}
            accessibilityLabel={t.password}
          />

          {password.length > 0 && (
            <View style={s.strengthWrap}>
              <View style={s.strengthTrack}>
                <View style={[s.strengthFill, { flex: pw.ratio }]} />
                <View style={{ flex: 1 - pw.ratio }} />
              </View>
              <Text style={s.strengthLabel}>{pw.label}</Text>
            </View>
          )}

          <Input
            ref={confirmRef}
            placeholder={t.signupConfirmPwdPlaceholder}
            value={confirm}
            onChangeText={setConfirm}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            importantForAutofill="yes"
            returnKeyType="next"
            accessibilityLabel={t.signupConfirmPwd}
          />

          {/* ── Question de sécurité (obligatoire) ─────────────────────────────── */}
          <View style={s.secBlock}>
            <Text style={s.secTitle}>{t.signupSecurityQuestion}</Text>

            <TouchableOpacity
              style={s.picker}
              onPress={() => { Haptics.selectionAsync(); setShowQPicker(true) }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t.signupChooseQuestion}
            >
              <Text style={[s.pickerText, qIndex === null && s.pickerPlaceholder]} numberOfLines={2}>
                {qIndex === null ? t.signupChooseQuestion : questionLabel(qIndex)}
              </Text>
              <Text style={s.pickerChevron}>▾</Text>
            </TouchableOpacity>

            {qIndex === CUSTOM && (
              <Input
                placeholder={t.signupCustomQuestionPlaceholder}
                value={customQ}
                onChangeText={setCustomQ}
                accessibilityLabel={t.signupCustomQuestionPlaceholder}
              />
            )}

            {qIndex !== null && (
              <Input
                placeholder={t.signupAnswerPlaceholder}
                value={answer}
                onChangeText={setAnswer}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                accessibilityLabel={t.signupAnswer}
              />
            )}

            {/* Pourquoi on la demande — dit franchement, pas en petits caractères. */}
            <View style={s.recoveryBox}>
              <Text style={s.recoveryTitle}>{t.signupRecoveryTitle}</Text>
              <Text style={s.recoveryBody}>{t.signupRecoveryBody}</Text>
            </View>
          </View>

          <Input
            placeholder={t.signupReferralPlaceholder}
            value={referral}
            onChangeText={setReferral}
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel={t.signupReferralPlaceholder}
          />

          {/* Consentement : MÊME texte que la page web (politiques + confidentialité +
              renonciation aux 14 jours de rétractation sur le contenu numérique livré
              immédiatement). Les liens ouvrent les écrans INTERNES /terms et /privacy —
              pas le navigateur. */}
          <TouchableOpacity
            style={s.termsRow}
            onPress={() => { Haptics.selectionAsync(); setAccepted(v => !v) }}
            activeOpacity={0.8}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: accepted }}
            accessibilityLabel={t.signupAcceptPolicies}
          >
            <View style={[s.checkbox, accepted && s.checkboxOn]}>
              {accepted && <Text style={s.checkmark}>✓</Text>}
            </View>
            <Text style={s.termsText}>
              {t.signupAcceptPrefix}{' '}
              <Text style={s.termsLink} onPress={() => router.push('/terms')}>
                {t.signupAcceptPolicies}
              </Text>
              {' '}{t.signupAcceptMiddle}{' '}
              <Text style={s.termsLink} onPress={() => router.push('/privacy')}>
                {t.signupAcceptPrivacy}
              </Text>
              {'. '}{t.signupAcceptSuffix}
            </Text>
          </TouchableOpacity>

          <Button
            label={loading ? t.signupSubmitting : t.signupSubmit}
            onPress={handleSignup}
            loading={loading}
            size="lg"
          />

          <Text style={s.freeHint}>{t.createAccountFreeHint}</Text>

          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); router.replace('/(auth)/login') }}
            style={s.haveAccountBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel={`${t.signupHaveAccount} ${t.loginBtn}`}
          >
            <Text style={s.haveAccountText}>{t.signupHaveAccount} {t.loginBtn}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Sélecteur de question de sécurité */}
      <Modal
        visible={showQPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowQPicker(false)}
      >
        <TouchableOpacity
          style={s.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowQPicker(false)}
        >
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.signupSecurityQuestion}</Text>
            <FlatList
              data={[...QUESTIONS.map((_, i) => i), CUSTOM]}
              keyExtractor={i => String(i)}
              scrollEnabled={false}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.qRow, qIndex === item && s.qRowActive]}
                  onPress={() => {
                    Haptics.selectionAsync()
                    setQIndex(item)
                    setShowQPicker(false)
                  }}
                >
                  <Text style={[s.qRowLabel, qIndex === item && s.qRowLabelActive]}>
                    {questionLabel(item)}
                  </Text>
                  {qIndex === item && <Text style={s.checkmark}>✓</Text>}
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
  },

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

  brandWrap: { marginTop: sp[6], marginBottom: sp[6], gap: sp[1] },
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

  form: { gap: sp[3] },

  strengthWrap: { flexDirection: 'row', alignItems: 'center', gap: sp[3], marginTop: -sp[1] },
  strengthTrack: {
    flex: 1,
    flexDirection: 'row',
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  strengthFill: { backgroundColor: palette.brandLight, borderRadius: 2 },
  strengthLabel: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
  },

  secBlock: { gap: sp[3], marginTop: sp[2] },
  secTitle: {
    fontSize: fontSize.xs,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
    letterSpacing: 0.3,
  },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[3],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    backgroundColor: palette.surface1,
    paddingHorizontal: sp[4],
    minHeight: 52,
  },
  pickerText: {
    flex: 1,
    fontSize: fontSize.md,
    fontFamily: fontFamily.sans,
    color: palette.fg,
    paddingVertical: sp[3],
  },
  pickerPlaceholder: { color: palette.dim },
  pickerChevron: { fontSize: 12, color: palette.dim },

  recoveryBox: {
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface1,
    borderRadius: radius.md,
    padding: sp[4],
    gap: sp[1],
  },
  recoveryTitle: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sansBold,
    color: palette.brandLight,
  },
  recoveryBody: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: palette.muted,
    lineHeight: fontSize.caption * 1.5,
  },

  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3], paddingVertical: sp[1] },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxOn: { borderColor: palette.brandLight, backgroundColor: palette.brandFaint },
  checkmark: { fontSize: 14, color: palette.brandLight },
  termsText: {
    flex: 1,
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: palette.muted,
    lineHeight: fontSize.caption * 1.5,
  },
  termsLink: { color: palette.brandLight, fontFamily: fontFamily.sansMedium },

  freeHint: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: palette.dim,
    textAlign: 'center',
  },
  haveAccountBtn: { alignItems: 'center', paddingVertical: sp[3], minHeight: 44, justifyContent: 'center' },
  haveAccountText: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.brandLight,
  },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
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
  qRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[4],
    paddingHorizontal: sp[6],
    paddingVertical: sp[3] + 2,
  },
  qRowActive: { backgroundColor: palette.brandFaint },
  qRowLabel: {
    flex: 1,
    fontSize: fontSize.md,
    fontFamily: fontFamily.sans,
    color: palette.fg,
  },
  qRowLabelActive: { color: palette.brandLight, fontFamily: fontFamily.sansMedium },
})
