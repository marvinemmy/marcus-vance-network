import { useState, useRef, useEffect, useCallback } from 'react'
import {
  View, Text, TextInput, TouchableOpacity,
  FlatList, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Animated,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as Speech from 'expo-speech'
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { supabase } from '../../lib/supabase'
import { colors } from '../../lib/theme'

const GROQ_API = 'https://api.groq.com/openai/v1'
const GROQ_KEY = process.env.EXPO_PUBLIC_GROQ_KEY ?? ''

async function getGroqReply(history: Array<{ role: string; content: string }>): Promise<string> {
  const res = await fetch(`${GROQ_API}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'Authorization': `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'system',
          content: `Tu es Marcus Intelligence, l'assistant IA de la plateforme Marcus Vance. Expert en business en ligne, marketing digital, funnels de vente, e-commerce, mindset entrepreneurial et création de contenu. Tu réponds TOUJOURS en français. Tes réponses sont concises (3-5 phrases max), directes et actionnables — jamais de listes à puces, jamais de markdown. Tu connais la plateforme : cours premium (Marketing, Funnels, Business, Content, Mindset), podcasts en séries thématiques, réseau P2P avec score 0-100% débloquant le contenu par paliers (25% Débutant, 50% Contributeur, 75% Actif, 100% Champion), téléchargement offline. Ne mentionne jamais que tu es basé sur un modèle tiers.`,
        },
        ...history,
      ],
      max_tokens: 350,
      temperature: 0.72,
    }),
  })
  if (!res.ok) throw new Error(`Groq ${res.status}`)
  const data = await res.json()
  return data.choices?.[0]?.message?.content?.trim() ?? ''
}

async function transcribeAudio(uri: string): Promise<string> {
  const formData = new FormData()
  formData.append('file', { uri, name: 'voice.m4a', type: 'audio/m4a' } as unknown as Blob)
  formData.append('model', 'whisper-large-v3')
  formData.append('language', 'fr')
  formData.append('response_format', 'text')
  const res = await fetch(`${GROQ_API}/audio/transcriptions`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${GROQ_KEY}` },
    body: formData,
  })
  if (!res.ok) throw new Error(`Whisper ${res.status}`)
  return (await res.text()).trim()
}

const APP_URL = process.env.EXPO_PUBLIC_APP_URL ?? 'https://marcusvance.com'
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? APP_URL

function getMarcusReply(question: string): string {
  const q = question.toLowerCase()
  if (q.includes('cours') && (q.includes('début') || q.includes('commenc') || q.includes('premier')))
    return "Pour débuter, je recommande de commencer par **Marketing Digital — Les Fondamentaux** puis **Business en Ligne**. Ces deux cours posent les bases essentielles sans pré-requis. Complétez-les dans l'ordre pour une progression optimale."
  if (q.includes('p2p') || q.includes('contribution') || q.includes('nœud') || q.includes('réseau'))
    return "Le réseau P2P fonctionne sur un système de contribution. Plus vous participez (cours suivis, téléchargements, activité), plus votre score monte. À 25% vous débloquez le contenu intermédiaire, à 50% le contenu avancé, à 75% le catalogue complet. Activez votre licence dans Profil pour commencer."
  if (q.includes('podcast') || q.includes('audio') || q.includes('épisode'))
    return "Les podcasts sont organisés en séries thématiques — Business, Marketing, Mindset, Funnels. Je recommande de commencer par **Marcus Intelligence** (ma série principale) pour avoir une vue d'ensemble de mes méthodes. Téléchargez les épisodes en Wi-Fi pour les écouter hors connexion."
  if (q.includes('télécharg') || q.includes('offline') || q.includes('hors ligne'))
    return "Pour télécharger un podcast : ouvrez l'épisode → appuyez sur **↓ Télécharger**. Une fois téléchargé, il est disponible sans connexion. Vos téléchargements apparaissent avec le badge **Offline**. La taille totale est visible dans votre Profil."
  if (q.includes('funnel') || q.includes('tunnel') || q.includes('vente'))
    return "Un funnel efficace repose sur 4 étapes : Attirer (contenu gratuit) → Capturer (lead magnet + email) → Convertir (offre d'entrée) → Maximiser (upsells). Le cours **Funnels de Conversion — De 0 à 100K** détaille chaque étape avec des exemples concrets et des templates prêts à l'emploi."
  if (q.includes('profil') || q.includes('compte') || q.includes('paramètre'))
    return "Dans votre Profil, vous pouvez modifier vos informations personnelles, changer votre photo, voir votre score de contribution P2P et gérer vos téléchargements. Appuyez sur **Modifier** pour éditer vos champs. N'oubliez pas de sauvegarder."
  if (q.includes('licence') || q.includes('activation') || q.includes('clé'))
    return "La clé de licence est un code au format MV-XXXX-XXXX. Elle active votre nœud dans le réseau P2P et démarre votre score de contribution. Si vous n'avez pas encore de clé, contactez le support Marcus Vance. L'activation se fait dans Profil → Licence."
  if (q.includes('mindset') || q.includes('mental') || q.includes('psycholog'))
    return "Le mindset est la base de tout. Les entrepreneurs qui réussissent partagent 3 traits : l'action malgré la peur, la capacité à apprendre de l'échec, et une vision long terme. Le cours **Mindset de l'Entrepreneur Performant** couvre exactement ces points avec des exercices pratiques."
  if (q.includes('email') || q.includes('newsletter') || q.includes('liste'))
    return "L'email marketing reste le canal avec le meilleur ROI — en moyenne 42€ pour 1€ investi. La clé : une liste qualifiée + une séquence de nurturing automatisée. Le cours **Email Marketing & Automation** vous donne les templates et la structure complète pour lancer votre premier funnel email."
  if (q.includes('instagram') || q.includes('tiktok') || q.includes('réseaux') || q.includes('social'))
    return "Pour les réseaux sociaux, ma stratégie : 80% de contenu éducatif/valeur + 20% de promotion. Choisissez UNE plateforme en priorité selon votre audience. Pour les entrepreneurs B2C : Instagram ou TikTok. Pour le B2B : LinkedIn. Le cours **Content Marketing Avancé** détaille la méthode."
  return "Bonne question. Pour aller au cœur du sujet : commencez par identifier le problème précis que vous voulez résoudre. Ensuite, les cours et ressources disponibles dans l'app vous donneront les outils concrets. Qu'est-ce qui vous bloque le plus en ce moment dans votre développement business ?"
}

const QUICK_PROMPTS = [
  'Quels cours me recommandes-tu pour débuter ?',
  'Comment progresser dans le réseau P2P ?',
  'Quelle est la différence entre les tiers de contribution ?',
  'Comment télécharger des podcasts en hors ligne ?',
]

type Message = { id: string; role: 'user' | 'assistant'; content: string; ts: number }

const INITIAL_MESSAGE: Message = {
  id: '0',
  role: 'assistant',
  content: "Bonjour. Je suis le système Marcus Intelligence. Posez-moi vos questions sur les cours, votre progression, ou vos défis business.",
  ts: Date.now(),
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

export default function AIScreen() {
  const [messages, setMessages] = useState<Message[]>([INITIAL_MESSAGE])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const micPulse = useRef(new Animated.Value(1)).current
  const permRef = useRef(false)
  const voiceTriggerRef = useRef(false)
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)

  useEffect(() => {
    requestRecordingPermissionsAsync().then(({ granted }) => { permRef.current = granted })
    setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
  }, [])

  useEffect(() => {
    if (voiceState === 'recording') {
      Animated.loop(Animated.sequence([
        Animated.timing(micPulse, { toValue: 1.2, duration: 500, useNativeDriver: true }),
        Animated.timing(micPulse, { toValue: 1,   duration: 500, useNativeDriver: true }),
      ])).start()
    } else {
      micPulse.stopAnimation()
      Animated.timing(micPulse, { toValue: 1, duration: 150, useNativeDriver: true }).start()
    }
  }, [voiceState, micPulse])
  const [suggestions, setSuggestions] = useState<{ slug: string; title: string; reason: string }[]>([])
  const [loadingSuggestions, setLoadingSuggestions] = useState(true)
  const listRef = useRef<FlatList>(null)

  useEffect(() => { fetchSuggestions() }, [])

  async function fetchSuggestions() {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const res = await fetch(`${API_URL}/api/ai/learning-path`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json()
      if (data.next_courses) setSuggestions(data.next_courses)
    } catch {
      // suggestions are optional
    } finally {
      setLoadingSuggestions(false)
    }
  }

  const clearChat = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    Alert.alert(
      'Effacer la conversation',
      'Voulez-vous supprimer tous les messages ?',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Effacer',
          style: 'destructive',
          onPress: () => {
            setMessages([{ ...INITIAL_MESSAGE, ts: Date.now() }])
          },
        },
      ]
    )
  }, [])

  async function sendWithContent(content: string) {
    if (!content.trim() || loading) return
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: content.trim(), ts: Date.now() }
    const currentMessages = [...messages, userMsg]
    setMessages(currentMessages)
    setInput('')
    setLoading(true)

    try {
      // Essai API externe, fallback sur réponses locales
      let reply = ''
      try {
        const { data: { session } } = await supabase.auth.getSession()
        // Essai GCP Élise d'abord (API_URL), puis fallback sur APP_URL
        for (const base of [API_URL, APP_URL]) {
          if (reply) break
          try {
            const res = await fetch(`${base}/api/ai/chat`, {
              method: 'POST',
              signal: AbortSignal.timeout(8000),
              headers: {
                'Content-Type': 'application/json',
                ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
              },
              body: JSON.stringify({
                message: content.trim(),
                history: currentMessages.slice(-6).map(m => ({ role: m.role, content: m.content })),
              }),
            })
            if (res.ok) {
              const data = await res.json()
              reply = data.reply ?? data.message ?? ''
            }
          } catch {}
        }
      } catch {}

      if (!reply) {
        try {
          reply = await getGroqReply(
            currentMessages.slice(-8).map(m => ({ role: m.role, content: m.content }))
          )
        } catch {}
      }

      if (!reply) reply = getMarcusReply(content.trim())
      setMessages(prev => [...prev, { id: Date.now().toString() + 'a', role: 'assistant', content: reply, ts: Date.now() }])
        if (voiceTriggerRef.current) {
        voiceTriggerRef.current = false
        Speech.speak(reply, { language: 'fr-FR', rate: 0.93, pitch: 1.0 })
      }
    } catch {
      setMessages(prev => [...prev, {
        id: Date.now().toString() + 'e',
        role: 'assistant',
        content: getMarcusReply(content.trim()),
        ts: Date.now(),
      }])
    } finally {
      setLoading(false)
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100)
    }
  }

  function sendMessage() {
    sendWithContent(input)
  }

  const startVoice = useCallback(async () => {
    if (voiceState !== 'idle' || loading) return
    if (!permRef.current) {
      const { granted } = await requestRecordingPermissionsAsync()
      permRef.current = granted
      if (!granted) { Alert.alert('Microphone', "Autorisation microphone requise."); return }
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await recorder.prepareToRecordAsync()
      recorder.record()
      setVoiceState('recording')
    } catch {}
  }, [voiceState, loading, recorder])

  const stopVoice = useCallback(async () => {
    if (voiceState !== 'recording') return
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setVoiceState('transcribing')
    try {
      await recorder.stop()
      const uri = recorder.uri
      if (!uri) { setVoiceState('idle'); return }
      const text = await transcribeAudio(uri)
      if (text) {
        voiceTriggerRef.current = true
        setVoiceState('idle')
        sendWithContent(text)
      } else {
        setVoiceState('idle')
      }
    } catch {
      setVoiceState('idle')
    }
  }, [voiceState, recorder, sendWithContent])


  const renderMessage = useCallback(({ item }: { item: Message }) => (
    <View style={[s.msgWrap, item.role === 'user' ? s.msgWrapUser : s.msgWrapAI]}>
      {item.role === 'assistant' && (
        <View style={s.avatarDot} />
      )}
      <View style={s.msgCol}>
        <View style={[s.bubble, item.role === 'user' ? s.bubbleUser : s.bubbleAI]}>
          <Text style={[s.bubbleText, item.role === 'user' ? s.textUser : s.textAI]}>
            {item.content}
          </Text>
        </View>
        <Text style={[s.ts, item.role === 'user' ? s.tsRight : s.tsLeft]}>{formatTime(item.ts)}</Text>
      </View>
    </View>
  ), [])

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        <View>
          <Text style={s.eyebrow}>AI</Text>
          <Text style={s.title}>Marcus Intelligence</Text>
        </View>
        <TouchableOpacity
          style={s.clearBtn}
          onPress={clearChat}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={s.clearIcon}>⌫</Text>
        </TouchableOpacity>
      </View>

      {/* Recommended courses strip */}
      {!loadingSuggestions && suggestions.length > 0 && (
        <View style={s.suggestionsBar}>
          <Text style={s.suggestionsLabel}>RECOMMANDÉ POUR VOUS</Text>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={suggestions}
            keyExtractor={item => item.slug}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
            renderItem={({ item, index }) => (
              <TouchableOpacity
                style={sc.chip}
                onPress={() => {
                  Haptics.selectionAsync()
                  router.push({ pathname: '/course/[slug]', params: { slug: item.slug } })
                }}
                activeOpacity={0.8}
              >
                <Text style={sc.chipNum}>{String(index + 1).padStart(2, '0')}</Text>
                <Text style={sc.chipTitle} numberOfLines={2}>{item.title}</Text>
                {item.reason ? <Text style={sc.chipReason} numberOfLines={1}>{item.reason}</Text> : null}
                <Text style={sc.chipArrow}>→</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      {/* Quick prompts — only shown when conversation is fresh */}
      {messages.length === 1 && !loading && (
        <View style={s.quickPromptsWrap}>
          <Text style={s.quickPromptsLabel}>QUESTIONS RAPIDES</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickPromptsScroll}>
            {QUICK_PROMPTS.map(prompt => (
              <TouchableOpacity
                key={prompt}
                style={s.quickPrompt}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                  sendWithContent(prompt)
                }}
                activeOpacity={0.8}
              >
                <Text style={s.quickPromptText}>{prompt}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={m => m.id}
          contentContainerStyle={s.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={renderMessage}
          ListFooterComponent={loading ? (
            <View style={[s.msgWrap, s.msgWrapAI]}>
              <View style={s.avatarDot} />
              <View style={[s.bubble, s.bubbleAI, s.typingBubble]}>
                <ActivityIndicator size="small" color={colors.gold2} />
                <Text style={s.typingText}>Marcus réfléchit…</Text>
              </View>
            </View>
          ) : null}
        />

        <View style={s.inputRow}>
          <TextInput
            style={s.input}
            placeholder="Posez votre question…"
            placeholderTextColor={colors.dim}
            value={input}
            onChangeText={setInput}
            multiline
            returnKeyType="send"
            blurOnSubmit
            onSubmitEditing={sendMessage}
          />
          {/* Mic button — PTT voice input */}
          <Animated.View style={{ transform: [{ scale: micPulse }] }}>
            <TouchableOpacity
              style={[s.micBtn, voiceState === 'recording' && s.micActive, voiceState === 'transcribing' && s.micWaiting]}
              onPressIn={startVoice}
              onPressOut={stopVoice}
              disabled={loading}
            >
              {voiceState === 'transcribing'
                ? <ActivityIndicator size="small" color={colors.gold2} />
                : <Text style={s.micIcon}>{voiceState === 'recording' ? '●' : '🎙'}</Text>
              }
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity
            style={[s.sendBtn, (!input.trim() || loading) && s.sendDisabled]}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); sendMessage() }}
            disabled={!input.trim() || loading}
          >
            <Text style={s.sendIcon}>↑</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingTop: 28, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 4 },
  title: { fontSize: 28, fontWeight: '900', color: colors.fg, letterSpacing: -0.8 },
  clearBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  clearIcon: { fontSize: 16, color: colors.dim },
  quickPromptsWrap: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingTop: 12, paddingBottom: 8 },
  quickPromptsLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 3, color: colors.muted, paddingHorizontal: 20, marginBottom: 10 },
  quickPromptsScroll: { paddingHorizontal: 16, gap: 8 },
  quickPrompt: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(167,139,250,0.25)', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 220 },
  quickPromptText: { fontSize: 12, color: colors.fg2, lineHeight: 17 },
  suggestionsBar: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 12 },
  suggestionsLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 3, color: colors.muted, paddingHorizontal: 20, marginBottom: 10 },
  list: { padding: 16, gap: 4, paddingBottom: 24 },
  msgWrap: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 8 },
  msgWrapUser: { justifyContent: 'flex-end' },
  msgWrapAI: { justifyContent: 'flex-start' },
  avatarDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold, marginBottom: 16, flexShrink: 0 },
  msgCol: { maxWidth: '80%', gap: 3 },
  bubble: { borderRadius: 16, padding: 14 },
  bubbleUser: { backgroundColor: colors.gold, borderBottomRightRadius: 4 },
  bubbleAI: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: 15, lineHeight: 22 },
  textUser: { color: '#0A0A0A', fontWeight: '600' },
  textAI: { color: colors.fg },
  ts: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 0.5 },
  tsLeft: { textAlign: 'left', marginLeft: 4 },
  tsRight: { textAlign: 'right', marginRight: 4 },
  typingBubble: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  typingText: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.5 },
  inputRow: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 10,
    padding: 16, borderTopWidth: 1, borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12,
    color: colors.fg, fontSize: 15, maxHeight: 120,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold,
    alignItems: 'center', justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.35 },
  sendIcon: { color: '#0A0A0A', fontSize: 20, fontWeight: '900' },
  micBtn: {
    width: 44, height: 44, borderRadius: 22,
    borderWidth: 1.5, borderColor: 'rgba(196,150,58,0.4)',
    backgroundColor: 'rgba(196,150,58,0.06)',
    alignItems: 'center', justifyContent: 'center',
  },
  micActive: { borderColor: '#FF4444', backgroundColor: 'rgba(255,68,68,0.12)' },
  micWaiting: { borderColor: colors.gold2, backgroundColor: 'rgba(196,150,58,0.12)' },
  micIcon: { fontSize: 18 },
})

const sc = StyleSheet.create({
  chip: { width: 160, backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(167,139,250,0.2)', borderRadius: 10, padding: 12, gap: 4 },
  chipNum: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 1 },
  chipTitle: { fontSize: 13, fontWeight: '700', color: colors.fg, lineHeight: 17 },
  chipReason: { fontSize: 11, color: colors.dim, lineHeight: 15 },
  chipArrow: { fontSize: 11, color: colors.gold2, marginTop: 2 },
})
