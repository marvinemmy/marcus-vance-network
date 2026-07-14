import { useRef, useState, type ReactNode } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Image, ScrollView } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { palette, fontFamily, fontSize, sp, radius } from '../../lib/design'
import Icon, { type IconName } from '../../lib/Icon'
import { setDailyGoal, sendSetupAnswers } from '../../lib/analytics'
import { registerForPushNotifications } from '../../lib/notificationsApi'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'

/**
 * setup.tsx — TUNNEL D'ENGAGEMENT (première ouverture), inspiré du parcours d'onboarding
 * Duolingo mais ADAPTÉ à l'identité Marcus : or/noir, domaines business réels, un COACH
 * animalier en guise de mascotte (jamais la chouette, jamais d'emoji). Ce n'est pas un
 * carrousel marketing passif (ça, c'est `onboarding.tsx`, AVANT le compte) : c'est le
 * tunnel de personnalisation + ENGAGEMENT qui accroche, joué UNE fois après la 1re connexion.
 *
 * Ce qu'il fait de concret (pas de la déco) :
 *  - collecte source d'acquisition / domaine / motivation / niveau (persistés) ;
 *  - fait CHOISIR un objectif quotidien réel → `setDailyGoal()` (déjà branché à l'app) ;
 *  - amorce les notifs comme un BÉNÉFICE → `registerForPushNotifications()` ;
 *  - pose le flag `mv_setup_done` puis entre dans l'app.
 * Déclenché par l'accueil à la 1re fois (voir `(tabs)/index.tsx`), jamais bloquant : un
 * « Skip » discret laisse toujours entrer.
 */

export const SETUP_DONE_KEY = 'mv_setup_done'

// RIEN n'est écrit en dur ici : chaque libellé est une CLÉ du dictionnaire (`lib/i18n.ts`),
// résolue au rendu par `useLang()`. Cet écran est le PREMIER que voit un nouvel inscrit : s'il
// parlait anglais pendant que le reste de l'app parle la langue du téléphone, l'incohérence
// serait visible dès l'installation. Seuls restent en dur les noms de MARQUE (Instagram, TikTok,
// YouTube), qui ne se traduisent pas.

// Domaines = 6 catégories business (choix de l'utilisateur, pas de mascotte par domaine).
type Focus = { key: string; tk: keyof T; icon: IconName }
const FOCUS: Focus[] = [
  { key: 'marketing',  tk: 'setupFocusMarketing',  icon: 'rocket' },
  { key: 'sales',      tk: 'setupFocusSales',      icon: 'chart' },
  { key: 'strategy',   tk: 'setupFocusStrategy',   icon: 'compass' },
  { key: 'mindset',    tk: 'setupFocusMindset',    icon: 'bolt' },
  { key: 'leadership', tk: 'setupFocusLeadership', icon: 'crown' },
  { key: 'finance',    tk: 'setupFocusFinance',    icon: 'coin' },
]
// Mascotte UNIQUE = le LOUP (kit gpt-image-1 black & gold), à la demande de Marvin : un seul
// coach, comme Duo. Émotion par étape → il vit le parcours avec l'utilisateur.
const WOLF = {
  neutral: require('../../assets/mascot/wolf_neutral.jpg'),
  point: require('../../assets/mascot/wolf_point.jpg'),
  excited: require('../../assets/mascot/wolf_excited.jpg'),
  cheer: require('../../assets/mascot/wolf_cheer.jpg'),
}

// `tk` = clé de traduction ; `brand` = nom de marque, JAMAIS traduit (Instagram reste Instagram
// en arabe comme en japonais). Une option a l'un ou l'autre, jamais les deux.
type Opt = { v: string; tk?: keyof T; brand?: string; icon: IconName }
const QUESTIONS: Record<string, { qk: keyof T; opts: Opt[] }> = {
  source: {
    qk: 'setupQSource',
    opts: [
      { v: 'instagram', brand: 'Instagram',        icon: 'globe' },
      { v: 'tiktok',    brand: 'TikTok',           icon: 'play' },
      { v: 'youtube',   brand: 'YouTube',          icon: 'play' },
      { v: 'friend',    tk: 'setupSourceFriend',   icon: 'community' },
      { v: 'search',    tk: 'setupSourceSearch',   icon: 'search' },
      { v: 'other',     tk: 'setupSourceOther',    icon: 'compass' },
    ],
  },
  why: {
    qk: 'setupQWhy',
    opts: [
      { v: 'business', tk: 'setupWhyBusiness', icon: 'rocket' },
      { v: 'income',   tk: 'setupWhyIncome',   icon: 'chart' },
      { v: 'career',   tk: 'setupWhyCareer',   icon: 'compass' },
      { v: 'skill',    tk: 'setupWhySkill',    icon: 'target' },
      { v: 'explore',  tk: 'setupWhyExplore',  icon: 'eye' },
    ],
  },
  level: {
    qk: 'setupQLevel',
    opts: [
      { v: 'beginner', tk: 'setupLevelBeginner', icon: 'sprout' },
      { v: 'basics',   tk: 'setupLevelBasics',   icon: 'book' },
      { v: 'advanced', tk: 'setupLevelAdvanced', icon: 'graduate' },
    ],
  },
}

const GOALS: { n: number; tk: keyof T }[] = [
  { n: 1, tk: 'setupGoalCasual' },
  { n: 2, tk: 'setupGoalRegular' },
  { n: 3, tk: 'setupGoalSerious' },
  { n: 5, tk: 'setupGoalIntense' },
]

const STEPS = ['source', 'focus', 'why', 'level', 'commit', 'projection', 'notify', 'done'] as const
type StepId = typeof STEPS[number]

export default function SetupScreen() {
  const { t } = useLang()
  const [i, setI] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const fade = useRef(new Animated.Value(1)).current
  const step: StepId = STEPS[i]

  // Le loup vit chaque étape : excité à l'engagement, il pointe pour les notifs, applaudit à la fin.
  const mascot = WOLF[
    step === 'done' ? 'cheer'
    : step === 'notify' ? 'point'
    : (step === 'commit' || step === 'projection') ? 'excited'
    : 'neutral'
  ]

  function go(next: number) {
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setI(Math.max(0, Math.min(STEPS.length - 1, next)))
      Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start()
    })
  }

  function pick(key: string, v: string) {
    Haptics.selectionAsync()
    setAnswers(a => ({ ...a, [key]: v }))
  }

  async function finish() {
    if (busy) return
    setBusy(true)
    try {
      await SecureStore.setItemAsync(SETUP_DONE_KEY, '1')
      await SecureStore.setItemAsync('mv_setup_answers', JSON.stringify(answers)).catch(() => {})
    } catch {}
    // Les réponses REMONTENT au serveur. Avant, elles s'arrêtaient au SecureStore ci-dessus :
    // on demandait « où as-tu découvert Marcus Vance ? » — la seule donnée qui dise quel canal
    // pub ramène des gens — et on l'enfermait dans le téléphone de l'utilisateur. Personne ne
    // pouvait la lire, donc personne ne pouvait s'en servir.
    // Fire-and-forget : l'envoi ne doit JAMAIS retenir l'entrée dans l'app (un réseau lent ne
    // bloque pas un onboarding). SecureStore reste le cache local.
    sendSetupAnswers(answers)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    router.replace('/(tabs)')
  }

  async function skip() {
    try { await SecureStore.setItemAsync(SETUP_DONE_KEY, '1') } catch {}
    // Même un tunnel abandonné a pu répondre « Instagram » avant de zapper le reste :
    // cette réponse-là compte autant que les autres.
    if (Object.keys(answers).length) sendSetupAnswers(answers)
    router.replace('/(tabs)')
  }

  const progress = (i + 1) / STEPS.length
  const goalN = Number(answers.commit || 0)

  // ── Rendu du corps selon l'étape ─────────────────────────────────────────────
  let ask = ''
  let body: ReactNode = null
  let cta = t.setupCtaContinue
  let ctaEnabled = true
  let onCta: () => void = () => go(i + 1)

  if (step === 'source' || step === 'why' || step === 'level') {
    const q = QUESTIONS[step]
    ask = t[q.qk]
    ctaEnabled = !!answers[step]
    body = (
      <View style={{ gap: sp[3] }}>
        {q.opts.map(o => (
          <Card key={o.v} icon={o.icon} label={o.tk ? t[o.tk] : (o.brand || '')} selected={answers[step] === o.v} onPress={() => pick(step, o.v)} />
        ))}
      </View>
    )
  } else if (step === 'focus') {
    ask = t.setupQFocus
    ctaEnabled = !!answers.focus
    body = (
      <View style={{ gap: sp[3] }}>
        {FOCUS.map(f => (
          <Card key={f.key} icon={f.icon} label={t[f.tk]} selected={answers.focus === f.key} onPress={() => pick('focus', f.key)} />
        ))}
      </View>
    )
  } else if (step === 'commit') {
    ask = t.setupQCommit
    cta = t.setupCtaCommitted
    ctaEnabled = !!answers.commit
    onCta = () => { if (goalN > 0) setDailyGoal(goalN).catch(() => {}); go(i + 1) }
    body = (
      <View style={{ gap: sp[3] }}>
        {GOALS.map(g => (
          <GoalRow
            key={g.n}
            label={t[g.tk]}
            sub={g.n === 1 ? t.setupGoalSubOne : t.setupGoalSubMany.replace('{{n}}', String(g.n))}
            selected={answers.commit === String(g.n)}
            onPress={() => pick('commit', String(g.n))}
          />
        ))}
      </View>
    )
  } else if (step === 'projection') {
    const perWeek = (goalN || 1) * 7
    // La portion « N leçons » est DORÉE. On ne concatène donc pas des morceaux de phrase (l'ordre
    // des mots change d'une langue à l'autre, et casse en arabe RTL comme en japonais) : on
    // découpe la phrase TRADUITE autour de son propre placeholder `{{lessons}}`.
    const lessons = t.setupProjectionLessons.replace('{{n}}', String(perWeek))
    const [avant, apres = ''] = t.setupProjectionSentence.split('{{lessons}}')
    ask = ''
    body = (
      <View style={s.centerMsg}>
        <Text style={s.bigMsg}>{avant}<Text style={{ color: palette.brand }}>{lessons}</Text>{apres}</Text>
        <Text style={s.subMsg}>{t.setupProjectionSub}</Text>
      </View>
    )
  } else if (step === 'notify') {
    ask = t.setupNotifyTitle
    cta = t.setupCtaRemind
    onCta = () => { registerForPushNotifications().catch(() => {}); go(i + 1) }
    body = (
      <View style={s.centerMsg}>
        <View style={s.bellWrap}><Icon name="bolt" size={30} active /></View>
        <Text style={s.subMsg}>{t.setupNotifySub}</Text>
      </View>
    )
  } else if (step === 'done') {
    ask = t.setupDoneTitle
    cta = t.setupCtaStart
    onCta = finish
    body = (
      <View style={s.centerMsg}>
        <Text style={s.bigMsg}>{t.setupDoneBig}</Text>
        <Text style={s.subMsg}>{t.setupDoneSub}</Text>
      </View>
    )
  }

  const showCoach = step !== 'projection'

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      {/* Barre de progression + navigation */}
      <View style={s.top}>
        <TouchableOpacity style={s.backBtn} disabled={i === 0} onPress={() => go(i - 1)} accessibilityRole="button" accessibilityLabel={t.back}>
          {i > 0 && <Icon name="back" size={22} />}
        </TouchableOpacity>
        <View style={s.track}><View style={[s.fill, { width: `${Math.round(progress * 100)}%` }]} /></View>
        <TouchableOpacity style={s.skipBtn} onPress={skip} accessibilityRole="button" accessibilityLabel={t.setupSkip}>
          <Text style={s.skipText}>{t.setupSkip}</Text>
        </TouchableOpacity>
      </View>

      <Animated.View style={[{ flex: 1, opacity: fade }]}>
        {/* En-tête coach + bulle (sauf écran de projection, plein message) */}
        {showCoach && !!ask && (
          <View style={s.head}>
            <View style={s.coachRing}><Image source={mascot} style={s.coach} /></View>
            <View style={s.bubble}><Text style={s.bubbleText}>{ask}</Text></View>
          </View>
        )}
        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
          {body}
        </ScrollView>
      </Animated.View>

      <View style={s.footer}>
        <TouchableOpacity
          style={[s.cta, !ctaEnabled && s.ctaOff]}
          disabled={!ctaEnabled || busy}
          activeOpacity={0.85}
          onPress={() => { Haptics.selectionAsync(); onCta() }}
          accessibilityRole="button"
          accessibilityLabel={cta}
        >
          <Text style={[s.ctaText, !ctaEnabled && s.ctaTextOff]}>{cta}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  )
}

// ── Carte de choix (single-select) — état actif DORÉ (cohérent avec la barre de nav) ──
function Card({ icon, label, selected, onPress }: { icon: IconName; label: string; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[s.card, selected && s.cardOn]}
      activeOpacity={0.85}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <View style={[s.cardIcon, selected && s.cardIconOn]}><Icon name={icon} size={20} active={selected} /></View>
      <Text style={[s.cardLabel, selected && s.cardLabelOn]}>{label}</Text>
      {selected && <View style={s.tick}><Icon name="check" size={16} active /></View>}
    </TouchableOpacity>
  )
}

function GoalRow({ label, sub, selected, onPress }: { label: string; sub: string; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.card, selected && s.cardOn]} activeOpacity={0.85} onPress={onPress} accessibilityState={{ selected }}>
      <View style={{ flex: 1 }}>
        <Text style={[s.cardLabel, selected && s.cardLabelOn]}>{sub}</Text>
      </View>
      <Text style={[s.goalTag, selected && s.cardLabelOn]}>{label}</Text>
      {selected && <View style={[s.tick, { marginLeft: sp[2] }]}><Icon name="check" size={16} active /></View>}
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: sp[3], paddingHorizontal: sp[4], paddingTop: sp[2], paddingBottom: sp[3] },
  backBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  skipBtn: { paddingHorizontal: sp[1], height: 28, justifyContent: 'center' },
  skipText: { color: palette.muted, fontFamily: fontFamily.sansSemibold, fontSize: fontSize.sm },
  track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: palette.surface2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5, backgroundColor: palette.brand },

  head: { flexDirection: 'row', alignItems: 'center', gap: sp[3], paddingHorizontal: sp[4], paddingTop: sp[2], paddingBottom: sp[4] },
  coachRing: { width: 76, height: 76, borderRadius: 38, borderWidth: 2, borderColor: palette.brand, padding: 2, backgroundColor: palette.surface1 },
  coach: { width: 68, height: 68, borderRadius: 34 },
  bubble: { flex: 1, backgroundColor: palette.surface1, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border, borderRadius: radius.lg, paddingVertical: sp[3], paddingHorizontal: sp[4] },
  bubbleText: { color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.h4, lineHeight: fontSize.h4 * 1.25 },

  scroll: { paddingHorizontal: sp[4], paddingBottom: sp[6] },

  card: { flexDirection: 'row', alignItems: 'center', gap: sp[3], backgroundColor: palette.surface1, borderWidth: 1.5, borderColor: palette.border, borderRadius: radius.lg, paddingVertical: sp[4], paddingHorizontal: sp[4] },
  cardOn: { borderColor: palette.brand, backgroundColor: palette.brandFaint },
  cardIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface3 },
  cardIconOn: { backgroundColor: palette.brand + '22' },
  cardLabel: { flex: 1, color: palette.fg, fontFamily: fontFamily.sansSemibold, fontSize: fontSize.lg },
  cardLabelOn: { color: palette.brandSubtle },
  goalTag: { color: palette.muted, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, letterSpacing: 0.4, textTransform: 'uppercase' },
  tick: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.brand + '22' },

  centerMsg: { alignItems: 'center', paddingTop: sp[8], gap: sp[4] },
  bigMsg: { color: palette.fg, fontFamily: fontFamily.sansXBold, fontSize: fontSize.h2, textAlign: 'center', lineHeight: fontSize.h2 * 1.2 },
  subMsg: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.md, textAlign: 'center', lineHeight: fontSize.md * 1.5, paddingHorizontal: sp[4] },
  bellWrap: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.brandFaint, borderWidth: 1.5, borderColor: palette.brand + '55' },

  footer: { paddingHorizontal: sp[4], paddingTop: sp[3], paddingBottom: sp[2] },
  cta: { backgroundColor: palette.brand, borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center' },
  ctaOff: { backgroundColor: palette.surface3 },
  ctaText: { color: palette.onBrand, fontFamily: fontFamily.sansXBold, fontSize: fontSize.lg, letterSpacing: 0.5 },
  ctaTextOff: { color: palette.muted },
})
