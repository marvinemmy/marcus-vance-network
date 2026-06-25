import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, KeyboardAvoidingView, Platform, Alert,
  ActivityIndicator, FlatList,
} from 'react-native'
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
import { useLang } from '../../lib/LanguageContext'

type Profile = { plan?: string; first_name?: string; xp?: number; streak_days?: number; lessons_count?: number }
type Message = { role: 'user' | 'assistant'; content: string; ts: number }
type Tone = 'motivant' | 'analytique' | 'socratique'

const PLAN_ACCESS = ['unlimited', 'coaching', 'coaching_community', 'bundle']

const TONES: { key: Tone; icon: string; label: string }[] = [
  { key: 'motivant',   icon: '🔥', label: 'Motivant' },
  { key: 'analytique', icon: '📊', label: 'Analytique' },
  { key: 'socratique', icon: '🤔', label: 'Socratique' },
]

function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split('\n')
  return lines.map((line, i) => {
    if (/^\*\*(.+)\*\*$/.test(line)) {
      return <Text key={i} style={md.bold}>{line.replace(/\*\*/g, '')}</Text>
    }
    if (/^#{1,3} /.test(line)) {
      return <Text key={i} style={md.heading}>{line.replace(/^#+\s/, '')}</Text>
    }
    if (/^[-•*] /.test(line)) {
      return <Text key={i} style={md.bullet}>{`  · ${line.replace(/^[-•*] /, '')}`}</Text>
    }
    if (/^\d+\. /.test(line)) {
      return <Text key={i} style={md.bullet}>{line}</Text>
    }
    if (line.trim() === '') return <Text key={i}>{'\n'}</Text>
    const inlineRe = /\*\*(.+?)\*\*/g
    const parts: React.ReactNode[] = []
    let last = 0
    let m: RegExpExecArray | null
    while ((m = inlineRe.exec(line)) !== null) {
      if (m.index > last) parts.push(<Text key={`t${i}-${last}`}>{line.slice(last, m.index)}</Text>)
      parts.push(<Text key={`b${i}-${m.index}`} style={md.boldInline}>{m[1]}</Text>)
      last = m.index + m[0].length
    }
    if (last < line.length) parts.push(<Text key={`t${i}-end`}>{line.slice(last)}</Text>)
    return <Text key={i} style={md.paragraph}>{parts}</Text>
  })
}

const STARTER_PROMPTS = [
  'Aide-moi à définir mon offre de services',
  'Comment passer à $5k/mois en freelance ?',
  'Construire une audience sur LinkedIn en 90 jours',
  'Plan de lancement produit numérique',
  'Comment automatiser mes revenus ?',
  'Quel business model me convient le mieux ?',
]

function LockedScreen({ onSubscribe }: { onSubscribe: (plan: string) => void }) {
  return (
    <ScrollView contentContainerStyle={lk.scroll} showsVerticalScrollIndicator={false}>
      <View style={lk.hero}>
        <Text style={lk.heroIcon}>🧠</Text>
        <Text style={lk.heroTitle}>Coaching IA Personnalisé</Text>
        <Text style={lk.heroSub}>
          Votre coach business disponible 24h/24. Analyse votre situation,
          crée votre plan d'action et vous accompagne semaine après semaine.
        </Text>
      </View>

      <View style={lk.features}>
        {[
          { icon: '🎯', title: 'Plan d\'action personnalisé', desc: 'Basé sur votre profil, vos objectifs et votre niveau actuel' },
          { icon: '📊', title: 'Suivi de progression hebdomadaire', desc: 'Check-in chaque semaine pour ajuster la stratégie' },
          { icon: '⚡', title: 'Réponses illimitées 24h/24', desc: 'Posez toutes vos questions, obtenez des réponses actionnables immédiatement' },
          { icon: '🔍', title: 'Analyse de votre business', desc: 'Revue de vos offres, tarifs, positionnement et tunnel de vente' },
          { icon: '📱', title: 'Coaching en contexte', desc: 'Connaît votre historique de cours et d\'activité sur la plateforme' },
        ].map(f => (
          <View key={f.icon} style={lk.featureRow}>
            <Text style={lk.featureIcon}>{f.icon}</Text>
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
            <Text style={lk.planName}>Coaching IA</Text>
            <View style={lk.planBadge}><Text style={lk.planBadgeText}>RECOMMANDÉ</Text></View>
          </View>
          <Text style={lk.planPrice}>$49<Text style={lk.planPer}>/mois</Text></Text>
          <Text style={lk.planDesc}>Coaching IA illimité + plan d'action + suivi hebdomadaire</Text>
          <View style={lk.planCta}><Text style={lk.planCtaText}>Démarrer le coaching →</Text></View>
        </TouchableOpacity>

        <TouchableOpacity style={lk.planCard} onPress={() => onSubscribe('bundle')} activeOpacity={0.85}>
          <Text style={lk.planName}>Coaching + Communauté</Text>
          <Text style={lk.planPrice}>$69<Text style={lk.planPer}>/mois</Text></Text>
          <Text style={lk.planDesc}>Coaching IA + accès communauté + live Q&A hebdomadaires</Text>
          <View style={[lk.planCta, { backgroundColor: 'rgba(167,139,250,0.15)', borderColor: 'rgba(167,139,250,0.3)' }]}>
            <Text style={[lk.planCtaText, { color: '#A78BFA' }]}>Pack complet →</Text>
          </View>
        </TouchableOpacity>

        <View style={lk.orRow}>
          <View style={lk.orLine} />
          <Text style={lk.orText}>OU</Text>
          <View style={lk.orLine} />
        </View>

        <TouchableOpacity style={[lk.planCard, { borderColor: 'rgba(196,150,58,0.4)' }]} onPress={() => onSubscribe('unlimited')} activeOpacity={0.85}>
          <Text style={lk.planName}>Accès Illimité</Text>
          <Text style={lk.planPrice}>$299<Text style={lk.planPer}> une fois</Text></Text>
          <Text style={lk.planDesc}>Tous les cours et podcasts + communauté — accès permanent (coaching vendu séparément)</Text>
          <View style={[lk.planCta, { backgroundColor: 'rgba(196,150,58,0.12)', borderColor: 'rgba(196,150,58,0.4)' }]}>
            <Text style={[lk.planCtaText, { color: colors.gold2 }]}>Accès illimité →</Text>
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  )
}

export default function CoachingScreen() {
  const { t } = useLang()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [tone, setTone] = useState<Tone>('motivant')
  const scrollRef = useRef<ScrollView>(null)
  const { buyWithStripe } = useStripePurchase()

  const loadProfile = useCallback(async () => {
    try {
      const p = await api('/api/profile')
      setProfile(p)
    } catch {}
  }, [])

  const loadHistory = useCallback(async () => {
    try {
      const res = await api('/api/coach/history')
      if (res && Array.isArray(res)) {
        setMessages(res.map((m: any, i: number) => ({
          role: m.role,
          content: m.content,
          ts: Date.now() - (res.length - i) * 60000,
        })))
      }
    } catch {}
  }, [])

  useEffect(() => {
    Promise.all([loadProfile(), loadHistory()]).finally(() => setLoading(false))
  }, [loadProfile, loadHistory])

  const hasAccess = PLAN_ACCESS.includes(profile?.plan ?? '')

  const handleSubscribe = async (planKey: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const plans: Record<string, { price_usd: number; label: string }> = {
      coaching:  { price_usd: 49,  label: 'Coaching IA $49/mois' },
      bundle:    { price_usd: 69,  label: 'Coaching + Communauté $69/mois' },
      unlimited: { price_usd: 299, label: 'Accès Illimité $299' },
    }
    const plan = plans[planKey]
    if (!plan) return
    const result = await buyWithStripe(
      { type: 'subscription', plan_key: planKey, price_usd: plan.price_usd, label: plan.label },
      { first_name: undefined, last_name: undefined, email: undefined }
    )
    if (result.ok) {
      Alert.alert(t.coachingActivatedTitle, t.coachingActivatedMsg)
      loadProfile()
    } else if (result.error !== 'cancelled') {
      Alert.alert('Erreur', result.error)
    }
  }

  const sendMessage = async (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || sending) return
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
          tone,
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

  if (!hasAccess) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>{t.coachingTitle}</Text>
        <View style={s.lockBadge}><Text style={s.lockBadgeText}>{t.coachingLocked}</Text></View>
      </View>
      <LockedScreen onSubscribe={handleSubscribe} />
    </SafeAreaView>
  )

  const firstName = profile?.first_name ?? 'vous'

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <View style={s.topBarLeft}>
          <Text style={s.topBarTitle}>{t.coachingTitle}</Text>
          <View style={s.activeBadge}><Text style={s.activeBadgeText}>{t.coachingActive}</Text></View>
        </View>
        <View style={s.statsRow}>
          <Text style={s.statItem}>🔥 {profile?.streak_days ?? 0}j</Text>
          <Text style={s.statItem}>⭐ {profile?.xp ?? 0} XP</Text>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); setMessages([]) }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={s.statItem}>🗑</Text>
          </TouchableOpacity>
        </View>
      </View>
      {/* Tone picker */}
      <View style={s.toneBar}>
        {TONES.map(tn => (
          <TouchableOpacity
            key={tn.key}
            style={[s.toneChip, tone === tn.key && s.toneChipActive]}
            onPress={() => { Haptics.selectionAsync(); setTone(tn.key) }}
          >
            <Text style={s.toneIcon}>{tn.icon}</Text>
            <Text style={[s.toneLabel, tone === tn.key && s.toneLabelActive]}>{tn.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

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
              <Text style={s.welcomeIcon}>🧠</Text>
              <Text style={s.welcomeTitle}>{t.coachingGreeting} {firstName} !</Text>
              <Text style={s.welcomeText}>{t.coachingWelcomeText}</Text>
              <Text style={s.welcomeSub}>{t.coachingWelcomeSub}</Text>
              <View style={s.prompts}>
                {STARTER_PROMPTS.map(p => (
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
                <View style={s.aiAvatar}><Text style={s.aiAvatarText}>🧠</Text></View>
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
              <View style={s.aiAvatar}><Text style={s.aiAvatarText}>🧠</Text></View>
              <View style={[s.bubbleBody, s.bubbleBodyAI, s.thinking]}>
                <Text style={s.thinkingDots}>• • •</Text>
              </View>
            </View>
          )}
        </ScrollView>

        <View style={s.inputBar}>
          <TextInput
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder={t.coachingPlaceholder ?? 'Posez votre question...'}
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
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: sp[5], paddingVertical: sp[3], borderBottomWidth: 1, borderBottomColor: palette.border },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  topBarTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 3, color: palette.fg, fontFamily_bold: fontFamily.sansBold },
  lockBadge: { backgroundColor: palette.negativeFaint, borderWidth: 1, borderColor: palette.negative + '40', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  lockBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 1, color: '#F87171' },
  activeBadge: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: radius.full, paddingHorizontal: sp[2], paddingVertical: 3 },
  activeBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, color: '#4ADE80', letterSpacing: 0.5 },
  statsRow: { flexDirection: 'row', gap: sp[3] },
  statItem: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted },
  toneBar: { flexDirection: 'row', gap: sp[2], paddingHorizontal: sp[4], paddingVertical: sp[2], borderBottomWidth: 1, borderBottomColor: palette.border },
  toneChip: { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 1, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] + 1, borderRadius: radius.full, borderWidth: 1, borderColor: palette.border },
  toneChipActive: { borderColor: palette.brand + '80', backgroundColor: palette.brandFaint },
  toneIcon: { fontSize: fontSize.sm },
  toneLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, letterSpacing: 0.3 },
  toneLabelActive: { color: palette.brandLight },
  messages: { padding: sp[4], gap: sp[3], paddingBottom: sp[5] },
  welcome: { alignItems: 'center', paddingVertical: sp[5], gap: sp[3] },
  welcomeIcon: { fontSize: 48 },
  welcomeTitle: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg },
  welcomeText: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 20, paddingHorizontal: sp[5], fontFamily: fontFamily.sans },
  welcomeSub: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 1, marginTop: sp[2] },
  prompts: { width: '100%', gap: sp[2] },
  promptChip: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, padding: sp[3] },
  promptText: { fontSize: fontSize.xs, color: palette.fg, lineHeight: 18, fontFamily: fontFamily.sans },
  bubble: { flexDirection: 'row', gap: sp[2], alignItems: 'flex-end' },
  bubbleUser: { justifyContent: 'flex-end' },
  bubbleAI: { justifyContent: 'flex-start' },
  aiAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(167,139,250,0.15)', borderWidth: 1, borderColor: 'rgba(167,139,250,0.3)', alignItems: 'center', justifyContent: 'center', marginBottom: sp[1] },
  aiAvatarText: { fontSize: fontSize.md },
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

const md = StyleSheet.create({
  paragraph: { fontSize: fontSize.sm, color: palette.fg, lineHeight: 21, fontFamily: fontFamily.sans },
  bold: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg, lineHeight: 21, marginVertical: 2 },
  boldInline: { fontFamily: fontFamily.sansBold, color: palette.fg },
  heading: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.brandLight, lineHeight: 22, marginVertical: sp[1] },
  bullet: { fontSize: fontSize.sm, color: palette.fg, lineHeight: 21, paddingLeft: sp[1], fontFamily: fontFamily.sans },
})

const lk = StyleSheet.create({
  scroll: { padding: sp[6], gap: sp[7], paddingBottom: sp[15] ?? 60 },
  hero: { alignItems: 'center', gap: sp[3] },
  heroIcon: { fontSize: 52 },
  heroTitle: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center', letterSpacing: -0.5 },
  heroSub: { fontSize: fontSize.sm, color: palette.muted, textAlign: 'center', lineHeight: 21, fontFamily: fontFamily.sans },
  features: { gap: sp[4] },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3] + 2 },
  featureIcon: { fontSize: 22, width: 32, textAlign: 'center', marginTop: 2 },
  featureBody: { flex: 1, gap: 3 },
  featureTitle: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg },
  featureDesc: { fontSize: fontSize.sm, color: palette.muted, lineHeight: 18, fontFamily: fontFamily.sans },
  plans: { gap: sp[3] },
  planCard: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.lg, padding: sp[5], gap: sp[2] },
  planCardHighlight: { borderColor: 'rgba(167,139,250,0.5)', backgroundColor: 'rgba(167,139,250,0.04)' },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: sp[2] + 2 },
  planName: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.fg },
  planBadge: { backgroundColor: 'rgba(167,139,250,0.15)', borderRadius: radius.full, paddingHorizontal: sp[2], paddingVertical: 3 },
  planBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 1, color: '#A78BFA' },
  planPrice: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1 },
  planPer: { fontSize: fontSize.sm, fontFamily: fontFamily.sans, color: palette.muted },
  planDesc: { fontSize: fontSize.sm, color: palette.muted, lineHeight: 18, fontFamily: fontFamily.sans },
  planCta: { backgroundColor: 'rgba(167,139,250,0.12)', borderWidth: 1, borderColor: 'rgba(167,139,250,0.35)', borderRadius: radius.sm + 2, padding: sp[3], alignItems: 'center', marginTop: sp[1] },
  planCtaText: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: '#A78BFA' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3] },
  orLine: { flex: 1, height: 1, backgroundColor: palette.border },
  orText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.dim, letterSpacing: 2 },
})
