import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import { useVoiceChat } from '../../lib/useVoiceChat'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

import { api } from '../../lib/api-client'

/**
 * Appelle le vrai backend de chat texte (Marcus Intelligence) via le helper `api()`
 * — auth Bearer incluse, donc le backend connaît l'utilisateur et son contexte.
 * Endpoint backend attendu : POST /api/ai/chat → { reply | message | content }.
 * Si l'endpoint n'existe pas / échoue, on lève → l'appelant bascule sur le
 * fallback local (getMarcusReply) UNIQUEMENT en cas d'erreur réseau.
 */
async function getBackendReply(
  history: Array<{ role: string; content: string }>,
  systemPrompt: string,
  lang: string,
): Promise<string> {
  const lastUser = [...history].reverse().find(m => m.role === 'user')
  const data = await api('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: lastUser?.content ?? '',
      history,
      system: systemPrompt,
      lang,               // langue de l'app → l'IA répond dans la bonne langue
      max_tokens: 350,
    }),
  })
  return (data.reply ?? data.message ?? data.content)?.trim() ?? ''
}

// Repli HORS-LIGNE (backend /api/ai/chat injoignable). Conseils GÉNÉRIQUES
// uniquement — ne cite AUCUN titre de cours précis : le repli ne peut pas
// vérifier le catalogue réel et risquerait de recommander un cours inexistant.
// On oriente vers les sections de l'app (onglet Cours filtrable par thème).
function getMarcusReply(question: string): string {
  const q = question.toLowerCase()
  if (q.includes('cours') && (q.includes('début') || q.includes('commenc') || q.includes('premier')))
    return "Pour débuter, ouvrez l'onglet **Cours** et filtrez sur les fondamentaux (marketing, business en ligne). Commencez par un cours sans pré-requis, terminez-le avant de passer au suivant : la progression dans l'ordre est ce qui fait la différence."
  if (q.includes('p2p') || q.includes('contribution') || q.includes('nœud') || q.includes('réseau'))
    return "Le réseau P2P fonctionne sur un système de contribution. Plus vous participez (cours suivis, téléchargements, activité), plus votre score monte et plus vous débloquez de contenu. Activez votre licence dans **Profil** pour commencer."
  if (q.includes('podcast') || q.includes('audio') || q.includes('épisode'))
    return "Les podcasts sont organisés en séries thématiques (business, marketing, mindset, funnels). Parcourez l'onglet **Podcasts** et téléchargez les épisodes en Wi-Fi pour les écouter hors connexion."
  if (q.includes('télécharg') || q.includes('offline') || q.includes('hors ligne'))
    return "Pour télécharger un podcast : ouvrez l'épisode → appuyez sur **↓ Télécharger**. Une fois téléchargé, il est disponible sans connexion, avec le badge **Offline**. La taille totale est visible dans votre Profil."
  if (q.includes('funnel') || q.includes('tunnel') || q.includes('vente'))
    return "Un funnel efficace repose sur 4 étapes : Attirer (contenu gratuit) → Capturer (lead magnet + email) → Convertir (offre d'entrée) → Maximiser (upsells). Cherchez « funnel » dans l'onglet **Cours** pour la méthode détaillée avec des exemples concrets."
  if (q.includes('profil') || q.includes('compte') || q.includes('paramètre'))
    return "Dans votre Profil, vous pouvez modifier vos informations, changer votre photo, voir votre score de contribution P2P et gérer vos téléchargements. Appuyez sur **Modifier** pour éditer vos champs. N'oubliez pas de sauvegarder."
  if (q.includes('licence') || q.includes('activation') || q.includes('clé'))
    return "La clé de licence est un code au format MV-XXXX-XXXX. Elle active votre nœud dans le réseau P2P et démarre votre score de contribution. L'activation se fait dans **Profil → Licence**."
  if (q.includes('mindset') || q.includes('mental') || q.includes('psycholog'))
    return "Le mindset est la base de tout. Les entrepreneurs qui réussissent partagent 3 traits : l'action malgré la peur, la capacité à apprendre de l'échec, et une vision long terme. Cherchez « mindset » dans l'onglet **Cours** pour des exercices pratiques."
  if (q.includes('email') || q.includes('newsletter') || q.includes('liste'))
    return "L'email marketing reste le canal avec le meilleur ROI. La clé : une liste qualifiée + une séquence de nurturing automatisée. Cherchez « email » dans l'onglet **Cours** pour les templates et la structure complète."
  if (q.includes('instagram') || q.includes('tiktok') || q.includes('réseaux') || q.includes('social'))
    return "Pour les réseaux sociaux, ma stratégie : 80% de contenu éducatif/valeur + 20% de promotion. Choisissez UNE plateforme prioritaire selon votre audience (B2C : Instagram/TikTok ; B2B : LinkedIn). Cherchez « content » dans l'onglet **Cours** pour la méthode."
  return "Bonne question. Commencez par identifier le problème précis que vous voulez résoudre. Ensuite, les cours et ressources de l'app vous donneront les outils concrets. Qu'est-ce qui vous bloque le plus en ce moment dans votre développement business ?"
}

type Message = { id: string; role: 'user' | 'assistant'; content: string; ts: number }

function formatTime(ts: number, lang: string): string {
  const d = new Date(ts)
  return d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
}

export default function AIScreen() {
  const { t, lang } = useLang()

  const QUICK_PROMPTS = useMemo(() => [t.aiQuick1, t.aiQuick2, t.aiQuick3, t.aiQuick4], [t])

  const INITIAL_MESSAGE: Message = useMemo(
    () => ({ id: '0', role: 'assistant', content: t.aiWelcome, ts: Date.now() }),
    [t],
  )

  const [messages, setMessages] = useState<Message[]>(() => ([{
    ...INITIAL_MESSAGE, ts: Date.now(),
  }]))
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [suggestions, setSuggestions] = useState<{ slug: string; title: string; reason: string }[]>([])
  const [loadingSuggestions, setLoadingSuggestions] = useState(true)
  const listRef = useRef<FlatList>(null)

  // ── Voice ─────────────────────────────────────────────────────────────────
  const [jwtToken, setJwtToken]   = useState<string | null>(null)
  const voiceUserAddedRef         = useRef(false)
  const voice                     = useVoiceChat(jwtToken)

  useEffect(() => {
    SecureStore.getItemAsync('elise_access_token').then(t => setJwtToken(t)).catch(() => {})
  }, [])

  // Transcript reçu → message utilisateur dans le chat
  useEffect(() => {
    if (!voice.transcript || voiceUserAddedRef.current) return
    voiceUserAddedRef.current = true
    const msg: Message = { id: `vu-${Date.now()}`, role: 'user', content: voice.transcript, ts: Date.now() }
    setMessages(prev => [...prev, msg])
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100)
  }, [voice.transcript])

  // Réponse finale → message assistant (quand la lecture est finie et state=idle)
  useEffect(() => {
    if (voice.state !== 'idle' || !voice.response) return
    voiceUserAddedRef.current = false  // prêt pour la prochaine session
    setMessages(prev => {
      if (prev.some(m => m.id === 'va-stream')) {
        // Remplacer le message de streaming par la réponse finale
        return prev.map(m => m.id === 'va-stream'
          ? { ...m, id: `va-${Date.now()}`, content: voice.response }
          : m
        )
      }
      return [...prev, { id: `va-${Date.now()}`, role: 'assistant', content: voice.response, ts: Date.now() }]
    })
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100)
  }, [voice.state, voice.response])

  // Tokens en streaming → afficher dans le chat en temps réel
  useEffect(() => {
    if (!voice.streamTokens) return
    setMessages(prev => {
      if (prev.some(m => m.id === 'va-stream')) {
        return prev.map(m => m.id === 'va-stream' ? { ...m, content: voice.streamTokens } : m)
      }
      return [...prev, { id: 'va-stream', role: 'assistant', content: voice.streamTokens, ts: Date.now() }]
    })
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100)
  }, [voice.streamTokens])

  useEffect(() => { fetchSuggestions() }, [])

  async function fetchSuggestions() {
    try {
      // Passe par le helper api() : auth (Bearer) + timeout, comme le reste de l'app.
      const data = await api('/api/ai/learning-path')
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
      t.aiClearTitle,
      t.aiClearBody,
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.aiClearConfirm,
          style: 'destructive',
          onPress: () => {
            setMessages([{ ...INITIAL_MESSAGE, ts: Date.now() }])
          },
        },
      ]
    )
  }, [INITIAL_MESSAGE])

  async function sendWithContent(content: string) {
    if (!content.trim() || loading) return
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: content.trim(), ts: Date.now() }
    const currentMessages = [...messages, userMsg]
    setMessages(currentMessages)
    setInput('')
    setLoading(true)

    try {
      // 1) Vrai backend de chat via api() — auth Bearer + contexte user.
      // 2) Fallback local (getMarcusReply) UNIQUEMENT si le backend échoue/n'existe pas.
      let reply = ''
      let usedFallback = false
      try {
        reply = await getBackendReply(
          currentMessages.slice(-8).map(m => ({ role: m.role, content: m.content })),
          t.aiSystemPrompt,
          lang,
        )
      } catch {
        // réseau / endpoint absent → on tombe sur le fallback ci-dessous
        usedFallback = true
      }

      if (!reply) { reply = getMarcusReply(content.trim()); usedFallback = true }
      // Réponse locale (hors-ligne) : on la signale pour ne pas la faire passer pour
      // une vraie réponse du backend (l'utilisateur sait que sa question n'a pas été
      // traitée en ligne).
      const finalReply = usedFallback ? `⚠️ ${t.offlineBanner}\n\n${reply}` : reply
      setMessages(prev => [...prev, { id: Date.now().toString() + 'a', role: 'assistant', content: finalReply, ts: Date.now() }])
    } catch {
      setMessages(prev => [...prev, {
        id: Date.now().toString() + 'e',
        role: 'assistant',
        content: `⚠️ ${t.offlineBanner}\n\n${getMarcusReply(content.trim())}`,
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
    if (voice.state === 'idle') await voice.startRecording()
  }, [voice])

  const stopVoice = useCallback(async () => {
    if (voice.state === 'recording') await voice.stopAndSend('fr')
  }, [voice])


  const renderMessage = useCallback(({ item }: { item: Message }) => (
    <View style={[s.msgWrap, item.role === 'user' ? s.msgWrapUser : s.msgWrapAI]}>
      {item.role === 'assistant' && (
        <View style={s.avatarIcon}><Text style={s.avatarIconText}>◈</Text></View>
      )}
      <View style={s.msgCol}>
        <View style={[s.bubble, item.role === 'user' ? s.bubbleUser : s.bubbleAI]}>
          <Text style={[s.bubbleText, item.role === 'user' ? s.textUser : s.textAI]}>
            {item.content}
          </Text>
        </View>
        <Text style={[s.ts, item.role === 'user' ? s.tsRight : s.tsLeft]}>{formatTime(item.ts, lang)}</Text>
      </View>
    </View>
  ), [lang])

  const renderSuggestion = useCallback(({ item, index }: { item: any; index: number }) => (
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
  ), [])

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        <View style={s.headerLeft}>
          <View style={s.headerAvatar}><Text style={s.headerAvatarText}>◈</Text></View>
          <View>
            <Text style={s.eyebrow}>AI · MARCUS VANCE</Text>
            <Text style={s.title}>Marcus Intelligence</Text>
          </View>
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
          <Text style={s.suggestionsLabel}>{t.aiRecommended}</Text>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={suggestions}
            keyExtractor={item => item.slug}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
            renderItem={renderSuggestion}
          />
        </View>
      )}

      {/* Quick prompts — only shown when conversation is fresh */}
      {messages.length === 1 && !loading && (
        <View style={s.quickPromptsWrap}>
          <Text style={s.quickPromptsLabel}>{t.aiQuickLabel}</Text>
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
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={renderMessage}
          ListFooterComponent={
            loading || voice.state === 'processing' ? (
              <View style={[s.msgWrap, s.msgWrapAI]}>
                <View style={s.avatarIcon}><Text style={s.avatarIconText}>◈</Text></View>
                <View style={[s.bubble, s.bubbleAI, s.typingBubble]}>
                  <ActivityIndicator size="small" color={colors.gold2} />
                  <Text style={s.typingText}>
                    {voice.state === 'processing' ? t.vcStateProcessing : t.aiTyping}
                  </Text>
                </View>
              </View>
            ) : voice.state === 'recording' ? (
              <View style={[s.msgWrap, s.msgWrapAI]}>
                <View style={s.avatarIcon}><Text style={s.avatarIconText}>◈</Text></View>
                <View style={[s.bubble, s.bubbleAI, s.typingBubble]}>
                  <ActivityIndicator size="small" color={palette.negative} />
                  <Text style={[s.typingText, { color: palette.negative }]}>{t.vcStateRecording}</Text>
                </View>
              </View>
            ) : null
          }
        />

        <View style={s.inputRow}>
          <TextInput
            style={s.input}
            placeholder={t.aiInputPlaceholder}
            placeholderTextColor={colors.dim}
            value={input}
            onChangeText={setInput}
            multiline
            returnKeyType="send"
            blurOnSubmit
            onSubmitEditing={sendMessage}
          />
          {/* Mic button — push-to-talk vers Marcus Intelligence */}
          <TouchableOpacity
            style={[
              s.micBtn,
              voice.state === 'recording' && s.micActive,
              (voice.state === 'processing' || voice.state === 'playing') && s.micWaiting,
            ]}
            onPressIn={startVoice}
            onPressOut={stopVoice}
            onLongPress={() => {}}
            delayLongPress={60000}
            disabled={loading || (voice.state !== 'idle' && voice.state !== 'recording')}
          >
            <Text style={s.micIcon}>🎙</Text>
          </TouchableOpacity>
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
  avatarIcon: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: 'rgba(196,150,58,0.4)', marginBottom: 4, flexShrink: 0, backgroundColor: 'rgba(196,150,58,0.1)', alignItems: 'center', justifyContent: 'center' },
  avatarIconText: { fontSize: 16, color: colors.gold2 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(196,150,58,0.4)', backgroundColor: 'rgba(196,150,58,0.1)', alignItems: 'center', justifyContent: 'center' },
  headerAvatarText: { fontSize: 20, color: colors.gold2 },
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
