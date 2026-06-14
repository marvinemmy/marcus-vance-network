import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, KeyboardAvoidingView, Platform, Alert,
  ActivityIndicator, FlatList,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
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
      { type: 'subscription' as any, lot_index: 0, gems: 0, price_usd: plan.price_usd, plan_key: planKey, label: plan.label },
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
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topBarTitle: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 3, color: colors.fg, fontWeight: '700' },
  lockBadge: { backgroundColor: 'rgba(239,68,68,0.12)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.25)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  lockBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: '#F87171' },
  activeBadge: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3 },
  activeBadgeText: { fontFamily: 'Courier New', fontSize: 8, color: '#4ADE80', letterSpacing: 0.5 },
  statsRow: { flexDirection: 'row', gap: 12 },
  statItem: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted },
  toneBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  toneChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  toneChipActive: { borderColor: 'rgba(196,150,58,0.5)', backgroundColor: 'rgba(196,150,58,0.1)' },
  toneIcon: { fontSize: 12 },
  toneLabel: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, letterSpacing: 0.3 },
  toneLabelActive: { color: colors.gold2 },
  messages: { padding: 16, gap: 12, paddingBottom: 20 },
  welcome: { alignItems: 'center', paddingVertical: 20, gap: 12 },
  welcomeIcon: { fontSize: 48 },
  welcomeTitle: { fontSize: 20, fontWeight: '900', color: colors.fg },
  welcomeText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 20, paddingHorizontal: 20 },
  welcomeSub: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 1, marginTop: 8 },
  prompts: { width: '100%', gap: 8 },
  promptChip: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12 },
  promptText: { fontSize: 13, color: colors.fg, lineHeight: 18 },
  bubble: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  bubbleUser: { justifyContent: 'flex-end' },
  bubbleAI: { justifyContent: 'flex-start' },
  aiAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(167,139,250,0.15)', borderWidth: 1, borderColor: 'rgba(167,139,250,0.3)', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  aiAvatarText: { fontSize: 14 },
  bubbleBody: { maxWidth: '80%', borderRadius: 16, padding: 12 },
  bubbleBodyUser: { backgroundColor: 'rgba(196,150,58,0.15)', borderBottomRightRadius: 4, borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)' },
  bubbleBodyAI: { backgroundColor: colors.bg1, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: colors.border },
  bubbleText: { fontSize: 14, color: colors.fg, lineHeight: 21 },
  bubbleTextUser: { color: colors.fg },
  thinking: {},
  thinkingDots: { fontSize: 18, color: colors.dim, letterSpacing: 4 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, paddingBottom: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg1 },
  input: { flex: 1, fontSize: 14, color: colors.fg, maxHeight: 100, lineHeight: 20 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.gold2, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { fontSize: 16, color: '#0A0A0A', fontWeight: '900' },
})

const md = StyleSheet.create({
  paragraph: { fontSize: 14, color: colors.fg, lineHeight: 21 },
  bold: { fontSize: 14, fontWeight: '800', color: colors.fg, lineHeight: 21, marginVertical: 2 },
  boldInline: { fontWeight: '800', color: colors.fg },
  heading: { fontSize: 15, fontWeight: '900', color: colors.gold2, lineHeight: 22, marginVertical: 4 },
  bullet: { fontSize: 14, color: colors.fg, lineHeight: 21, paddingLeft: 4 },
})

const lk = StyleSheet.create({
  scroll: { padding: 24, gap: 28, paddingBottom: 60 },
  hero: { alignItems: 'center', gap: 12 },
  heroIcon: { fontSize: 52 },
  heroTitle: { fontSize: 22, fontWeight: '900', color: colors.fg, textAlign: 'center', letterSpacing: -0.5 },
  heroSub: { fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 21 },
  features: { gap: 16 },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  featureIcon: { fontSize: 22, width: 32, textAlign: 'center', marginTop: 2 },
  featureBody: { flex: 1, gap: 3 },
  featureTitle: { fontSize: 14, fontWeight: '700', color: colors.fg },
  featureDesc: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  plans: { gap: 12 },
  planCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 20, gap: 8 },
  planCardHighlight: { borderColor: 'rgba(167,139,250,0.5)', backgroundColor: 'rgba(167,139,250,0.04)' },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planName: { fontSize: 15, fontWeight: '800', color: colors.fg },
  planBadge: { backgroundColor: 'rgba(167,139,250,0.15)', borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3 },
  planBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: '#A78BFA' },
  planPrice: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  planPer: { fontSize: 14, fontWeight: '400', color: colors.muted },
  planDesc: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  planCta: { backgroundColor: 'rgba(167,139,250,0.12)', borderWidth: 1, borderColor: 'rgba(167,139,250,0.35)', borderRadius: 10, padding: 12, alignItems: 'center', marginTop: 4 },
  planCtaText: { fontSize: 13, fontWeight: '700', color: '#A78BFA' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  orLine: { flex: 1, height: 1, backgroundColor: colors.border },
  orText: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 2 },
})
