import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  FlatList,
  Image,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
}
import { useStripePurchase } from '../../lib/stripe'
import { renderMarkdown } from '../../lib/markdown'
import { useLang } from '../../lib/LanguageContext'
import { useLocalSearchParams, router } from 'expo-router'
import type { T } from '../../lib/i18n'
import Icon, { type IconName } from '../../lib/Icon'

type Profile = { plan?: string; first_name?: string; xp?: number; streak_days?: number; lessons_count?: number }
type Message = { role: 'user' | 'assistant'; content: string; ts: number }
type CoachKey = 'strategy' | 'sales' | 'marketing' | 'finance' | 'leadership' | 'mindset' | 'branding' | 'hr'

// Plans qui ouvrent le coach. MIROIR de `_PAID_COACH_PLANS` (server/app_routers/
// profiles_router.py) : 'unlimited' (catalogue à vie, 299 $) N'OUVRE PAS le coaching —
// l'inférence a un coût récurrent, elle ne peut pas être vendue une fois pour toujours.
const PLAN_ACCESS = ['coaching', 'coaching_community', 'bundle', 'premium']

// Roster de 8 coachs spécialisés (aligné sur le design SkillQuest, doc AI Coach Data
// Strategy). Les clés correspondent au backend (COACH_PERSONAS). Noms = noms propres.
// `img` = avatar illustré du coach (assets/coaches/). `icon` (emoji) conservé
// en repli léger. require() doit être statique (Metro) → littéral par coach.
// La spécialité vient de l'i18n (`coachDomain*`, mêmes libellés que /coach/[id]) —
// elle était codée en dur en anglais sur le paywall, y compris en japonais ou en arabe.
const SPEC_KEY: Record<CoachKey, keyof T> = {
  strategy: 'coachDomainStrategy', sales: 'coachDomainSales',
  marketing: 'coachDomainMarketing', finance: 'coachDomainFinance',
  leadership: 'coachDomainLeadership', mindset: 'coachDomainMindset',
  branding: 'coachDomainBranding', hr: 'coachDomainHr',
}

const COACHES: { key: CoachKey; icon: string; name: string; img: any }[] = [
  { key: 'strategy',   icon: '🦁', name: 'Leo',   img: require('../../assets/coaches/coach_strategy_leo.jpg') },
  { key: 'sales',      icon: '🦊', name: 'Rex',   img: require('../../assets/coaches/coach_sales_rex.jpg') },
  { key: 'marketing',  icon: '🐺', name: 'Axel',  img: require('../../assets/coaches/coach_marketing_axel.jpg') },
  { key: 'finance',    icon: '🐊', name: 'Croc',  img: require('../../assets/coaches/coach_finance_croc.jpg') },
  { key: 'leadership', icon: '🦅', name: 'Aiko',  img: require('../../assets/coaches/coach_leadership_aiko.jpg') },
  { key: 'mindset',    icon: '🦍', name: 'Kong',  img: require('../../assets/coaches/coach_mindset_kong.jpg') },
  { key: 'branding',   icon: '🐻', name: 'Bruno', img: require('../../assets/coaches/coach_branding_bruno.jpg') },
  { key: 'hr',         icon: '🦏', name: 'Max',   img: require('../../assets/coaches/coach_hr_max.jpg') },
]

function starterPrompts(t: T): string[] {
  return [
    t.coachPrompt1, t.coachPrompt2, t.coachPrompt3,
    t.coachPrompt4, t.coachPrompt5, t.coachPrompt6,
  ]
}

function LockedScreen({ onSubscribe, t }: { onSubscribe: (plan: string) => void; t: T }) {
  return (
    <ScrollView contentContainerStyle={lk.scroll} showsVerticalScrollIndicator={false}>
      <View style={lk.hero}>
        <Icon name="bulb" size={52} />
        <Text style={lk.heroTitle}>{t.coachLockTitle}</Text>
        <Text style={lk.heroSub}>{t.coachLockSub}</Text>
      </View>

      {/* Vitrine des 8 coachs = accroche de conversion (le différenciateur visible AVANT l'abo). */}
      <View style={lk.showcase}>
        <Text style={lk.showcaseLabel}>{t.coachMeetLabel}</Text>
        <View style={lk.coachGrid}>
          {COACHES.map(c => (
            <View key={c.key} style={lk.coachCard}>
              <Image source={c.img} style={lk.coachCardImg} />
              <Text style={lk.coachCardName}>{c.name}</Text>
              <Text style={lk.coachCardSpec} numberOfLines={2}>{t[SPEC_KEY[c.key]]}</Text>
            </View>
          ))}
        </View>
        <Text style={lk.showcaseHint}>{t.coachMeetHint}</Text>
      </View>

      <View style={lk.features}>
        {([
          { ic: 'target', title: t.coachFeat1Title, desc: t.coachFeat1Desc },
          { ic: 'chart', title: t.coachFeat2Title, desc: t.coachFeat2Desc },
          { ic: 'bolt', title: t.coachFeat3Title, desc: t.coachFeat3Desc },
          { ic: 'search', title: t.coachFeat4Title, desc: t.coachFeat4Desc },
          { ic: 'phone', title: t.coachFeat5Title, desc: t.coachFeat5Desc },
        ] as { ic: IconName; title: string; desc: string }[]).map(f => (
          <View key={f.ic} style={lk.featureRow}>
            <View style={lk.featureIcon}><Icon name={f.ic} size={22} /></View>
            <View style={lk.featureBody}>
              <Text style={lk.featureTitle}>{f.title}</Text>
              <Text style={lk.featureDesc}>{f.desc}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={lk.plans}>
        <TouchableOpacity style={[lk.planCard, lk.planCardHighlight]} onPress={() => onSubscribe('coaching')} activeOpacity={0.85}>
          <View style={lk.planHeader}>
            <Text style={lk.planName}>{t.coachPlanName}</Text>
            <View style={lk.planBadge}><Text style={lk.planBadgeText}>{t.coachPlanRecommended.toUpperCase()}</Text></View>
          </View>
          <Text style={lk.planPrice}>$18.99<Text style={lk.planPer}>{t.coachPlanPerMonth}</Text></Text>
          <Text style={lk.planDesc}>{t.coachPlanDesc}</Text>
          <View style={lk.planCta}><Text style={lk.planCtaText}>{t.coachPlanStart}</Text></View>
        </TouchableOpacity>

        {/* Le plan phare $18.99/mois ouvre le coaching ET la communauté (community.tsx est
            livré ; serveur : _COMMUNITY_PLANS contient 'coaching'). Le tier « Coaching +
            Communauté » à $69 n'existe donc plus.

            Le catalogue à vie ($299) est une offre SÉPARÉE, pas une seconde façon de
            débloquer le coach : il n'ouvre ni le chat ni les 8 coachs. On l'annonce comme
            tel (bandeau « offre séparée », pas un « OU ») — avant, la carte disait
            « coaching vendu séparément » alors que le plan l'ouvrait quand même. */}

        <View style={lk.orRow}>
          <View style={lk.orLine} />
          <Text style={lk.orText}>{t.coachUnlimitedEyebrow.toUpperCase()}</Text>
          <View style={lk.orLine} />
        </View>

        <TouchableOpacity style={[lk.planCard, { borderColor: 'rgba(196,150,58,0.4)' }]} onPress={() => onSubscribe('unlimited')} activeOpacity={0.85}>
          <Text style={lk.planName}>{t.coachUnlimitedName}</Text>
          <Text style={lk.planPrice}>$299<Text style={lk.planPer}>{t.coachUnlimitedPer}</Text></Text>
          <Text style={lk.planDesc}>{t.coachUnlimitedDesc}</Text>
          <View style={[lk.planCta, { backgroundColor: 'rgba(196,150,58,0.12)', borderColor: 'rgba(196,150,58,0.4)' }]}>
            <Text style={[lk.planCtaText, { color: colors.gold2 }]}>{t.coachUnlimitedCta}</Text>
          </View>
        </TouchableOpacity>

        {/* Réassurance = leviers de conversion (réduit le risque perçu à l'achat). */}
        <View style={lk.reassure}>
          {[t.coachGuarantee, t.coachCancel, t.coachSecure].map((line) => (
            <View key={line} style={lk.reassureRow}>
              <Text style={lk.reassureCheck}>✓</Text>
              <Text style={lk.reassureText}>{line}</Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  )
}

export default function CoachingScreen() {
  const { t, lang } = useLang()
  const params = useLocalSearchParams<{ coach?: string }>()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [coach, setCoach] = useState<CoachKey>('strategy')
  // Accès / essai gratuit du coach (hook de conversion). Source = serveur (/coach/status).
  const [coachAccess, setCoachAccess] = useState<{ paid: boolean; remaining: number | null; limit: number } | null>(null)
  const scrollRef = useRef<ScrollView>(null)
  const { buyWithStripe } = useStripePurchase()

  // Coach présélectionné depuis l'écran détail /coach/[id] (deep-link tab).
  useEffect(() => {
    const c = params.coach
    if (c && COACHES.some(x => x.key === c)) setCoach(c as CoachKey)
  }, [params.coach])

  const loadProfile = useCallback(async () => {
    try {
      const p = await api('/api/profile')
      setProfile(p)
    } catch {}
  }, [])

  const loadHistory = useCallback(async () => {
    try {
      const res = await api('/api/coach/history')
      // Le serveur renvoie { messages: [...] } ; on tolère aussi un array nu (robustesse).
      // (Avant : on testait Array.isArray(res) → toujours false → l'historique ne
      // s'affichait JAMAIS.)
      const arr: any[] = Array.isArray(res) ? res : (res?.messages ?? [])
      if (arr.length) {
        setMessages(arr.map((m: any, i: number) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content,
          ts: Date.now() - (arr.length - i) * 60000,
        })))
      }
    } catch {}
  }, [])

  const loadAccess = useCallback(async () => {
    try {
      const st = await api('/api/coach/status')
      setCoachAccess({
        paid: !!st?.paid || PLAN_ACCESS.includes(st?.plan ?? ''),
        remaining: typeof st?.trial_remaining === 'number' ? st.trial_remaining : null,
        limit: typeof st?.trial_limit === 'number' ? st.trial_limit : 3,
      })
    } catch {
      // Au doute, on laisse tenter l'essai (mieux vaut proposer que bloquer).
      setCoachAccess({ paid: false, remaining: null, limit: 3 })
    }
  }, [])

  useEffect(() => {
    Promise.all([loadProfile(), loadHistory(), loadAccess()]).finally(() => setLoading(false))
  }, [loadProfile, loadHistory, loadAccess])

  const paid = coachAccess?.paid ?? PLAN_ACCESS.includes(profile?.plan ?? '')
  const trialRemaining = coachAccess?.remaining ?? null
  // Essai épuisé = free user dont il ne reste aucun message gratuit.
  const exhausted = !paid && trialRemaining !== null && trialRemaining <= 0

  const handleSubscribe = async (planKey: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    // Prix RÉELS alignés sur le barème serveur (PLAN_PRICES_USD) : coaching 18,99 $/mois,
    // unlimited 299 $ à vie. Le montant débité vient TOUJOURS du serveur via plan_key ;
    // ces valeurs ne servent qu'à l'affichage/label. (Ancien tier « bundle » $69 retiré.)
    const plans: Record<string, { price_usd: number; label: string }> = {
      coaching:  { price_usd: 18.99, label: `${t.coachPlanName} $18.99${t.coachPlanPerMonth}` },
      unlimited: { price_usd: 299,   label: `${t.coachUnlimitedName} $299` },
    }
    const plan = plans[planKey]
    if (!plan) return
    const result = await buyWithStripe(
      { type: 'subscription', plan_key: planKey, price_usd: plan.price_usd, label: plan.label },
      { first_name: undefined, last_name: undefined, email: undefined }
    )
    if (result.ok) {
      // 'unlimited' = catalogue à vie, PAS le coaching : annoncer « coaching activé »
      // après cet achat promettait un accès que le serveur n'accorde pas.
      if (planKey === 'unlimited') Alert.alert(t.unlimitedLifetimeTitle, t.unlimitedActivated)
      else Alert.alert(t.coachingActivatedTitle, t.coachingActivatedMsg)
      loadProfile()
      loadAccess()
    } else if (result.error !== 'cancelled') {
      Alert.alert(t.error, result.error)
    }
  }

  const sendMessage = async (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || sending) return
    // Essai épuisé → on n'envoie rien : la barre d'upsell a déjà remplacé l'input.
    if (!paid && exhausted) return
    Haptics.selectionAsync()
    setInput('')
    const userMsg: Message = { role: 'user', content, ts: Date.now() }
    setMessages(prev => [...prev, userMsg])
    setSending(true)
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100)
    try {
      const res = await api('/api/coach/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: content,
          coach,
          lang,               // langue de l'app → le coach répond dans la bonne langue
          context: {
            xp: profile?.xp ?? 0,
            streak_days: profile?.streak_days ?? 0,
            lessons_count: profile?.lessons_count ?? 0,
            first_name: profile?.first_name ?? '',
          },
        }),
      })
      const reply = res?.reply ?? t.coachingFallback
      setMessages(prev => [...prev, { role: 'assistant', content: reply, ts: Date.now() }])
      // Essai gratuit : le serveur renvoie le nb de messages restants (null = illimité/payant).
      // Quand il tombe à 0, `exhausted` devient vrai → l'input laisse place au paywall inline.
      if (!paid && typeof res?.trial_remaining === 'number') {
        setCoachAccess(a => ({
          paid: false,
          remaining: res.trial_remaining,
          limit: a?.limit ?? res?.trial_limit ?? 3,
        }))
      }
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: t.coachingConnError, ts: Date.now() }])
    } finally {
      setSending(false)
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150)
    }
  }

  if (loading) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
    </SafeAreaView>
  )

  // Free user épuisé SANS conversation à montrer → plein paywall (poussée de conversion
  // maximale : vitrine des 8 coachs + plans + garantie). Un free user avec des essais
  // restants OU un historique à lire tombe dans le chat (avec bandeau / upsell inline)
  // pour GOÛTER le produit avant le mur — c'est le hook install→abonné.
  if (!paid && exhausted && messages.length === 0) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>{t.coachingTitle}</Text>
        <View style={s.lockBadge}><Text style={s.lockBadgeText}>{t.coachingLocked}</Text></View>
      </View>
      <LockedScreen onSubscribe={handleSubscribe} t={t} />
    </SafeAreaView>
  )

  const firstName = profile?.first_name ?? 'vous'
  const activeCoach = COACHES.find(c => c.key === coach) ?? COACHES[0]
  const coachImg = activeCoach.img

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <View style={s.topBarLeft}>
          <Text style={s.topBarTitle}>{t.coachingTitle}</Text>
          {paid ? (
            <View style={s.activeBadge}><Text style={s.activeBadgeText}>{t.coachingActive}</Text></View>
          ) : (
            <View style={s.trialBadge}><Text style={s.trialBadgeText}>{t.coachTrialBadge}</Text></View>
          )}
        </View>
        <View style={s.statsRow}>
          <View style={s.statItemRow}>
            <Icon name="streak" size={13} />
            <Text style={s.statItem}>{profile?.streak_days ?? 0}j</Text>
          </View>
          <View style={s.statItemRow}>
            <Icon name="star" size={13} />
            <Text style={s.statItem}>{profile?.xp ?? 0} XP</Text>
          </View>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setMessages([]) }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="trash" size={15} color={colors.muted} />
          </TouchableOpacity>
        </View>
      </View>
      {/* Coach roster (spécialisé par domaine) */}
      {/* flexGrow:0 → la ScrollView horizontale ne grandit PAS pour remplir la colonne
          (sinon ses chips s'étirent à toute la hauteur → pilules géantes). Hauteur = contenu. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.toneScroll}
        contentContainerStyle={s.toneBar}
      >
        {COACHES.map(c => (
          <View key={c.key} style={[s.toneChip, coach === c.key && s.toneChipActive]}>
            <TouchableOpacity
              style={s.toneChipMain}
              onPress={() => { Haptics.selectionAsync(); setCoach(c.key) }}
            >
              <Image source={c.img} style={s.toneAvatar} />
              <Text style={[s.toneLabel, coach === c.key && s.toneLabelActive]}>{c.name}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); router.push({ pathname: '/coach/[id]', params: { id: c.key } }) }}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`${c.name} — ${t.coachDetailEyebrow}`}
            >
              <Text style={[s.toneInfo, coach === c.key && s.toneLabelActive]}>ⓘ</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      {/* Bandeau d'essai gratuit — rend la valeur du compteur VISIBLE (rareté = conversion).
          Tapoter → ouvre l'abonnement (Payment Sheet = étape de confirmation). */}
      {!paid && !exhausted && trialRemaining !== null && (
        <TouchableOpacity
          style={s.trialBanner}
          activeOpacity={0.85}
          onPress={() => { Haptics.selectionAsync(); handleSubscribe('coaching') }}
          accessibilityRole="button"
        >
          <Icon name="crown" size={16} />
          <Text style={s.trialBannerText}>
            {trialRemaining} {trialRemaining === 1 ? t.coachTrialLeftOne : t.coachTrialLeft}
          </Text>
          <Text style={s.trialBannerCta}>{t.coachTrialUnlock}</Text>
        </TouchableOpacity>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={s.messages}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        >
          {messages.length === 0 && (
            <View style={s.welcome}>
              <Image source={coachImg} style={s.welcomeAvatar} />
              <Text style={s.welcomeTitle}>{t.coachingGreeting} {firstName} !</Text>
              <Text style={s.welcomeText}>{t.coachingWelcomeText}</Text>
              <Text style={s.welcomeSub}>{t.coachingWelcomeSub}</Text>
              <View style={s.prompts}>
                {starterPrompts(t).map(p => (
                  <TouchableOpacity key={p} style={s.promptChip} onPress={() => sendMessage(p)} activeOpacity={0.7}>
                    <Text style={s.promptText}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {messages.map((msg, i) => (
            <View key={i} style={[s.bubble, msg.role === 'user' ? s.bubbleUser : s.bubbleAI]}>
              {msg.role === 'assistant' && (
                <View style={s.aiAvatar}><Image source={coachImg} style={s.aiAvatarImg} /></View>
              )}
              <View style={[s.bubbleBody, msg.role === 'user' ? s.bubbleBodyUser : s.bubbleBodyAI]}>
                {msg.role === 'assistant'
                  ? <View>{renderMarkdown(msg.content)}</View>
                  : <Text style={s.bubbleText}>{msg.content}</Text>
                }
              </View>
            </View>
          ))}

          {sending && (
            <View style={[s.bubble, s.bubbleAI]}>
              <View style={s.aiAvatar}><Image source={coachImg} style={s.aiAvatarImg} /></View>
              <View style={[s.bubbleBody, s.bubbleBodyAI, s.thinking]}>
                <Text style={s.thinkingDots}>• • •</Text>
              </View>
            </View>
          )}
        </ScrollView>

        {(!paid && exhausted) ? (
          // Essai épuisé APRÈS avoir goûté le coach → mur de conversion inline (l'input
          // disparaît). Le dernier message reste lisible au-dessus : on convertit à chaud.
          // Un seul CTA : le coaching. L'ancien « ou débloquer à vie · 299 $ » vendait ici
          // le catalogue, qui ne rend PAS la parole au coach — l'utilisateur payait 299 $
          // et restait bloqué au même mur.
          <View style={s.upsellBar}>
            <Text style={s.upsellTitle}>{t.coachUpsellTitle}</Text>
            <Text style={s.upsellSub}>{t.coachUpsellSub}</Text>
            <TouchableOpacity
              style={s.upsellPrimary}
              activeOpacity={0.85}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); handleSubscribe('coaching') }}
            >
              <Text style={s.upsellPrimaryText}>{t.coachUpsellCta}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.inputBar}>
            <TextInput
              style={s.input}
              value={input}
              onChangeText={setInput}
              placeholder={t.coachingPlaceholder}
              placeholderTextColor={colors.dim}
              multiline
              maxLength={1000}
              returnKeyType="default"
            />
            <TouchableOpacity
              style={[s.sendBtn, (!input.trim() || sending) && { opacity: 0.4 }]}
              onPress={() => sendMessage()}
              disabled={!input.trim() || sending}
            >
              <Text style={s.sendBtnText}>↑</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: sp[5], paddingVertical: sp[3], borderBottomWidth: 1, borderBottomColor: palette.border },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  topBarTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 3, color: palette.fg, fontWeight: '700' },
  lockBadge: { backgroundColor: palette.negativeFaint, borderWidth: 1, borderColor: palette.negative + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  lockBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: '#F87171' },
  activeBadge: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: radius.full, paddingHorizontal: sp[2], paddingVertical: 3 },
  activeBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: '#4ADE80', letterSpacing: 0.5 },
  trialBadge: { backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '55', borderRadius: radius.full, paddingHorizontal: sp[2], paddingVertical: 2 },
  trialBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight, letterSpacing: 0.5 },
  // Bandeau d'essai : fine bande dorée, compteur + CTA sur une ligne.
  trialBanner: { flexDirection: 'row', alignItems: 'center', gap: sp[2], paddingHorizontal: sp[4], paddingVertical: sp[2] + 1, backgroundColor: palette.brandFaint, borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.brand + '30' },
  trialBannerText: { flex: 1, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, color: palette.fg },
  trialBannerCta: { fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, color: palette.brandLight },
  // Barre d'upsell inline (essai épuisé) — remplace l'input.
  upsellBar: { padding: sp[4], gap: sp[2], borderTopWidth: 1, borderTopColor: palette.brand + '40', backgroundColor: palette.brandGlow },
  upsellTitle: { fontFamily: fontFamily.sansBlack, fontSize: fontSize.md, color: palette.fg },
  upsellSub: { fontFamily: fontFamily.sans, fontSize: fontSize.xs, color: palette.muted, lineHeight: 17 },
  upsellPrimary: { backgroundColor: palette.brand, borderRadius: radius.full, paddingVertical: sp[3], alignItems: 'center', marginTop: sp[1] },
  upsellPrimaryText: { color: palette.onBrand, fontFamily: fontFamily.sansBlack, fontSize: fontSize.sm },
  statsRow: { flexDirection: 'row', gap: sp[3], alignItems: 'center' },
  statItemRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statItem: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted },
  // flexGrow:0 empêche la ScrollView de s'étirer verticalement dans la colonne.
  toneScroll: { flexGrow: 0 },
  toneBar: { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 2, paddingHorizontal: sp[4], paddingVertical: sp[1] + 1, borderBottomWidth: 1, borderBottomColor: palette.border },
  // Roster COMPACT : bande fine de puces (avatar + nom côte à côte). alignSelf center +
  // hauteur = contenu (avatar 26 + padding) → plus de pilule géante.
  toneChip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: sp[1] + 1, paddingLeft: 3, paddingRight: sp[2], paddingVertical: 3, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border },
  toneChipActive: { borderColor: palette.brand, backgroundColor: palette.brandFaint },
  toneChipMain: { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 1 },
  toneIcon: { fontSize: fontSize.sm },
  toneAvatar: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: palette.brand + '55' },
  toneLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, letterSpacing: 0.3 },
  toneLabelActive: { color: palette.brandLight },
  toneInfo: { fontSize: fontSize.xs, color: palette.dim },
  messages: { padding: sp[4], gap: sp[3], paddingBottom: sp[5] },
  welcome: { alignItems: 'center', paddingVertical: sp[5], gap: sp[3] },
  welcomeIcon: { fontSize: 48 },
  welcomeAvatar: { width: 76, height: 76, borderRadius: 38, borderWidth: 2, borderColor: palette.brand + '55' },
  welcomeTitle: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg },
  welcomeText: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 20, paddingHorizontal: sp[5], fontFamily: fontFamily.sans },
  welcomeSub: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 1, marginTop: sp[2] },
  prompts: { width: '100%', gap: sp[2] },
  promptChip: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, padding: sp[3] },
  promptText: { fontSize: fontSize.xs, color: palette.fg, lineHeight: 18, fontFamily: fontFamily.sans },
  bubble: { flexDirection: 'row', gap: sp[2], alignItems: 'flex-end' },
  bubbleUser: { justifyContent: 'flex-end' },
  bubbleAI: { justifyContent: 'flex-start' },
  aiAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '4D', alignItems: 'center', justifyContent: 'center', marginBottom: sp[1] },
  aiAvatarText: { fontSize: fontSize.md },
  aiAvatarImg: { width: 32, height: 32, borderRadius: 16 },
  bubbleBody: { maxWidth: '80%', borderRadius: radius.lg, padding: sp[3] },
  bubbleBodyUser: { backgroundColor: palette.brandFaint, borderBottomRightRadius: 4, borderWidth: 1, borderColor: palette.brand + '40' },
  bubbleBodyAI: { backgroundColor: palette.surface1, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: palette.border },
  bubbleText: { fontSize: fontSize.sm, color: palette.fg, lineHeight: 21, fontFamily: fontFamily.sans },
  bubbleTextUser: { color: palette.fg },
  thinking: {},
  thinkingDots: { fontSize: 18, color: palette.dim, letterSpacing: 4 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: sp[2] + 2, padding: sp[3], paddingBottom: sp[4], borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.surface1 },
  input: { flex: 1, fontSize: fontSize.sm, color: palette.fg, maxHeight: 100, lineHeight: 20, fontFamily: fontFamily.sans },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.brandLight, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { fontSize: fontSize.lg, color: palette.onBrand, fontFamily: fontFamily.sansBlack },
})

const lk = StyleSheet.create({
  scroll: { padding: sp[6], gap: sp[7], paddingBottom: sp[15] ?? 60 },
  hero: { alignItems: 'center', gap: sp[3] },
  heroIcon: { fontSize: 52 },
  heroTitle: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center', letterSpacing: -0.5 },
  heroSub: { fontSize: fontSize.sm, color: palette.muted, textAlign: 'center', lineHeight: 21, fontFamily: fontFamily.sans },
  showcase: { gap: sp[3], alignItems: 'center' },
  showcaseLabel: { fontSize: fontSize.micro, fontFamily: fontFamily.mono, color: palette.brandLight, letterSpacing: 2 },
  coachGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', width: '100%' },
  coachCard: { width: '23%', alignItems: 'center', gap: 4, marginBottom: sp[3] },
  coachCardImg: { width: 60, height: 60, borderRadius: 30, borderWidth: 1, borderColor: palette.brand + '66' },
  coachCardName: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.fg },
  coachCardSpec: { fontSize: fontSize.micro, color: palette.muted, textAlign: 'center', lineHeight: 13, fontFamily: fontFamily.sans },
  showcaseHint: { fontSize: fontSize.sm, color: palette.muted, textAlign: 'center', fontFamily: fontFamily.sans },
  features: { gap: sp[4] },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3] + 2 },
  featureIcon: { width: 32, alignItems: 'center', marginTop: 2 },
  featureBody: { flex: 1, gap: 3 },
  featureTitle: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg },
  featureDesc: { fontSize: fontSize.sm, color: palette.muted, lineHeight: 18, fontFamily: fontFamily.sans },
  plans: { gap: sp[3] },
  planCard: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.lg, padding: sp[5], gap: sp[2] },
  planCardHighlight: { borderColor: palette.brand + '80', backgroundColor: palette.brandGlow },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: sp[2] + 2 },
  planName: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg },
  planBadge: { backgroundColor: palette.brandFaint, borderRadius: radius.full, paddingHorizontal: sp[2], paddingVertical: 3 },
  planBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, color: palette.brandLight },
  planPrice: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1 },
  planPer: { fontSize: fontSize.sm, fontFamily: fontFamily.sans, color: palette.muted },
  planDesc: { fontSize: fontSize.sm, color: palette.muted, lineHeight: 18, fontFamily: fontFamily.sans },
  planCta: { backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '59', borderRadius: radius.sm + 2, padding: sp[3], alignItems: 'center', marginTop: sp[1] },
  planCtaText: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.brandLight },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3] },
  orLine: { flex: 1, height: 1, backgroundColor: palette.border },
  orText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.dim, letterSpacing: 2 },
  reassure: { gap: sp[2], marginTop: sp[3], alignItems: 'center' },
  reassureRow: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  reassureCheck: { color: palette.positive, fontSize: fontSize.sm, fontFamily: fontFamily.sansBold },
  reassureText: { color: palette.muted, fontSize: fontSize.xs, fontFamily: fontFamily.sans },
})
