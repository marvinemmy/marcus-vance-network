import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl, ActivityIndicator, TextInput,
  KeyboardAvoidingView, Platform, FlatList,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useStripePurchase } from '../../lib/stripe'

type Profile = { plan?: string; first_name?: string }
type Message = {
  id: string
  author: string
  initials: string
  accent: string
  content: string
  created_at: string
  is_pinned?: boolean
  likes: number
  liked?: boolean
}

const PLAN_ACCESS = ['unlimited', 'community', 'coaching_community', 'bundle']
const ACCENT_COLORS = ['#C4963A', '#A78BFA', '#34D399', '#F472B6', '#60A5FA', '#FB923C', '#22D3EE']

const SALONS: { key: string; icon: string; label: string; desc: string }[] = [
  { key: 'general',      icon: '💬', label: 'Général',      desc: 'Discussion libre' },
  { key: 'marketing',    icon: '📣', label: 'Marketing',    desc: 'Copywriting, SEO, ads' },
  { key: 'business',     icon: '💼', label: 'Business',     desc: 'Offres, clients, prix' },
  { key: 'victoires',    icon: '🏆', label: 'Victoires',    desc: 'Partagez vos wins' },
  { key: 'outils',       icon: '⚙️', label: 'Outils IA',   desc: 'Apps, prompts, workflow' },
  { key: 'annonces',     icon: '📌', label: 'Annonces',     desc: 'Updates Marcus Vance' },
]

const MOCK_MESSAGES: Record<string, Message[]> = {
  general: [
    { id: '1', author: 'Marcus V.', initials: 'MV', accent: '#FFD700', content: 'Bienvenue dans la communauté ! Ce salon est pour toutes vos discussions générales. N\'hésitez pas à vous présenter 👋', created_at: new Date(Date.now() - 86400000 * 2).toISOString(), is_pinned: true, likes: 34, liked: false },
    { id: '2', author: 'Sophie L.', initials: 'SL', accent: '#A78BFA', content: 'Bonjour à tous ! Je viens de rejoindre et je suis déjà impressionnée par le contenu. Hâte d\'échanger avec vous !', created_at: new Date(Date.now() - 3600000 * 5).toISOString(), likes: 12, liked: false },
    { id: '3', author: 'Alexandre M.', initials: 'AM', accent: '#C4963A', content: 'Question pour le groupe : vous utilisez Notion ou Obsidian pour gérer vos projets clients ?', created_at: new Date(Date.now() - 3600000 * 2).toISOString(), likes: 8, liked: false },
    { id: '4', author: 'Emma D.', initials: 'ED', accent: '#F472B6', content: 'Obsidian pour les notes perso, Notion pour les clients. Les deux sont complémentaires selon moi.', created_at: new Date(Date.now() - 3600000).toISOString(), likes: 15, liked: false },
  ],
  marketing: [
    { id: '5', author: 'Thomas B.', initials: 'TB', accent: '#34D399', content: 'Framework PAS appliqué sur ma newsletter : +40% de taux d\'ouverture en 3 semaines. Le secret = une ligne d\'objet qui nomme exactement le problème.', created_at: new Date(Date.now() - 86400000).toISOString(), likes: 29, liked: false },
    { id: '6', author: 'Marcus V.', initials: 'MV', accent: '#FFD700', content: 'Session live vendredi 20h sur "Écrire des emails qui vendent sans paraître pushy". Posez vos questions ici !', created_at: new Date(Date.now() - 7200000).toISOString(), is_pinned: true, likes: 41, liked: false },
  ],
  victoires: [
    { id: '7', author: 'Emma D.', initials: 'ED', accent: '#F472B6', content: '🎉 Premier client à 800€/projet signé ! La technique "audit gratuit → proposition payante" du cours a tout changé. Merci Marcus !', created_at: new Date(Date.now() - 86400000 * 3).toISOString(), likes: 89, liked: false },
    { id: '8', author: 'Romain K.', initials: 'RK', accent: '#60A5FA', content: 'Vient de passer la barre des 2000€/mois en freelance. 6 mois après avoir commencé le programme. 💪', created_at: new Date(Date.now() - 86400000).toISOString(), likes: 67, liked: false },
  ],
  business: [
    { id: '9', author: 'Sophie L.', initials: 'SL', accent: '#A78BFA', content: 'Comment vous gérez la prospection à froid ? J\'ai du mal à trouver le bon ton sans paraître trop commercial.', created_at: new Date(Date.now() - 86400000 * 2).toISOString(), likes: 18, liked: false },
    { id: '10', author: 'Alexandre M.', initials: 'AM', accent: '#C4963A', content: 'Tip : personnalise vraiment le premier message. Mentionne un détail spécifique de leur business. 3x plus de réponses garanti.', created_at: new Date(Date.now() - 86400000).toISOString(), likes: 23, liked: false },
  ],
  outils: [
    { id: '11', author: 'Thomas B.', initials: 'TB', accent: '#34D399', content: 'Prompt GPT pour générer 30 idées de contenu en 2 min : "Tu es expert en [niche]. Génère 30 angles de contenu pour [persona] qui veut [objectif]. Format : titre accrocheur + hook 2 lignes."', created_at: new Date(Date.now() - 86400000 * 4).toISOString(), likes: 52, liked: false },
  ],
  annonces: [
    { id: '12', author: 'Marcus V.', initials: 'MV', accent: '#FFD700', content: '📢 Nouvelle série de cours "Lancer son offre à $299+" disponible ! 8 modules, 47 leçons. Section Cours → Business.', created_at: new Date(Date.now() - 86400000 * 7).toISOString(), is_pinned: true, likes: 78, liked: false },
    { id: '13', author: 'Marcus V.', initials: 'MV', accent: '#FFD700', content: '🎙️ Podcast #42 en ligne : "Comment j\'ai construit une audience de 50k sans pub". Disponible maintenant.', created_at: new Date(Date.now() - 86400000 * 2).toISOString(), likes: 44, liked: false },
  ],
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'maintenant'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}j`
}

function LockedScreen({ onSubscribe }: { onSubscribe: (plan: string) => void }) {
  return (
    <ScrollView contentContainerStyle={lk.scroll}>
      <View style={lk.hero}>
        <Text style={lk.heroIcon}>👥</Text>
        <Text style={lk.heroTitle}>Communauté Privée</Text>
        <Text style={lk.heroSub}>
          Rejoignez une communauté d'entrepreneurs qui avancent. Salons thématiques, entraide, live sessions et partage de wins.
        </Text>
      </View>
      <View style={lk.salonsPreview}>
        {SALONS.map(s => (
          <View key={s.key} style={lk.salonRow}>
            <Text style={lk.salonIcon}>{s.icon}</Text>
            <View>
              <Text style={lk.salonName}>#{s.label}</Text>
              <Text style={lk.salonDesc}>{s.desc}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={lk.plans}>
        <TouchableOpacity style={[lk.planCard, lk.planCardHighlight]} onPress={() => onSubscribe('community')} activeOpacity={0.85}>
          <View style={lk.planHeader}>
            <Text style={lk.planName}>Communauté</Text>
            <Text style={lk.planPrice}>$29<Text style={lk.planPer}>/mois</Text></Text>
          </View>
          <Text style={lk.planDesc}>Accès à tous les salons + live sessions mensuelles</Text>
        </TouchableOpacity>
        <TouchableOpacity style={lk.planCard} onPress={() => onSubscribe('unlimited')} activeOpacity={0.85}>
          <View style={lk.planHeader}>
            <Text style={lk.planName}>Illimité</Text>
            <Text style={lk.planPrice}>$299<Text style={lk.planPer}> une fois</Text></Text>
          </View>
          <Text style={lk.planDesc}>Tous les cours + podcasts + communauté inclus</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  )
}

export default function CommunityScreen() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [hasAccess, setHasAccess] = useState(false)
  const [loading, setLoading] = useState(true)
  const [activeSalon, setActiveSalon] = useState('general')
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set())
  const flatRef = useRef<FlatList>(null)
  const { buyWithStripe } = useStripePurchase()

  const loadProfile = useCallback(async () => {
    try {
      const p = await api('/api/profile')
      setProfile(p)
      setHasAccess(PLAN_ACCESS.includes(p?.plan ?? ''))
    } catch { setHasAccess(false) }
  }, [])

  const loadMessages = useCallback(async (salon: string) => {
    try {
      const res = await api(`/api/community/messages?salon=${salon}`)
      if (Array.isArray(res) && res.length > 0) {
        setMessages(res)
      } else {
        setMessages(MOCK_MESSAGES[salon] ?? [])
      }
    } catch {
      setMessages(MOCK_MESSAGES[salon] ?? [])
    }
  }, [])

  useEffect(() => {
    loadProfile().finally(() => setLoading(false))
  }, [loadProfile])

  useEffect(() => {
    if (hasAccess) loadMessages(activeSalon)
  }, [activeSalon, hasAccess, loadMessages])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadMessages(activeSalon)
    setRefreshing(false)
  }, [activeSalon, loadMessages])

  const handleSend = useCallback(async () => {
    if (!draft.trim() || sending) return
    setSending(true)
    const text = draft.trim()
    setDraft('')
    const initials = (profile?.first_name ?? 'U').slice(0, 1).toUpperCase() + 'M'
    const tempMsg: Message = {
      id: `tmp-${Date.now()}`,
      author: profile?.first_name ?? 'Vous',
      initials,
      accent: ACCENT_COLORS[Math.floor(Math.random() * ACCENT_COLORS.length)],
      content: text,
      created_at: new Date().toISOString(),
      likes: 0, liked: false,
    }
    setMessages(prev => [...prev, tempMsg])
    setTimeout(() => flatRef.current?.scrollToEnd({ animated: true }), 100)
    try {
      await api('/api/community/messages', {
        method: 'POST',
        body: JSON.stringify({ salon: activeSalon, content: text }),
      })
      await loadMessages(activeSalon)
    } catch {}
    setSending(false)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
  }, [draft, sending, activeSalon, profile, loadMessages])

  const handleLike = useCallback((msgId: string) => {
    Haptics.selectionAsync()
    setLikedIds(prev => {
      const next = new Set(prev)
      if (next.has(msgId)) next.delete(msgId)
      else next.add(msgId)
      return next
    })
    setMessages(prev => prev.map(m =>
      m.id === msgId ? { ...m, likes: m.likes + (likedIds.has(msgId) ? -1 : 1) } : m
    ))
  }, [likedIds])

  const handleSubscribe = useCallback(async (plan: string) => {
    const priceMap: Record<string, number> = { community: 29, unlimited: 299 }
    await buyWithStripe({ amount: priceMap[plan] ?? 29, currency: 'usd', description: `Plan ${plan}`, plan })
  }, [buyWithStripe])

  if (loading) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
    </SafeAreaView>
  )

  if (!hasAccess) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>COMMUNAUTÉ</Text>
        <View style={s.lockBadge}><Text style={s.lockBadgeText}>🔒 RÉSERVÉ</Text></View>
      </View>
      <LockedScreen onSubscribe={handleSubscribe} />
    </SafeAreaView>
  )

  const currentSalon = SALONS.find(s => s.key === activeSalon)!

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* Header */}
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>COMMUNAUTÉ</Text>
        <Text style={s.memberCount}>👥 Membres actifs</Text>
      </View>

      {/* Salons bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.salonBar}
        contentContainerStyle={s.salonBarContent}
      >
        {SALONS.map(salon => (
          <TouchableOpacity
            key={salon.key}
            style={[s.salonChip, activeSalon === salon.key && s.salonChipActive]}
            onPress={() => { Haptics.selectionAsync(); setActiveSalon(salon.key) }}
            activeOpacity={0.7}
          >
            <Text style={s.salonChipIcon}>{salon.icon}</Text>
            <Text style={[s.salonChipLabel, activeSalon === salon.key && s.salonChipLabelActive]}>
              #{salon.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Salon title */}
      <View style={s.salonHeader}>
        <Text style={s.salonHeaderIcon}>{currentSalon.icon}</Text>
        <View>
          <Text style={s.salonHeaderName}>#{currentSalon.label}</Text>
          <Text style={s.salonHeaderDesc}>{currentSalon.desc}</Text>
        </View>
      </View>

      {/* Messages */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <FlatList
          ref={flatRef}
          data={messages}
          keyExtractor={m => m.id}
          contentContainerStyle={s.messagesList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          onContentSizeChange={() => flatRef.current?.scrollToEnd({ animated: false })}
          renderItem={({ item: msg }) => (
            <View style={[s.msgRow, msg.is_pinned && s.msgRowPinned]}>
              {msg.is_pinned && <Text style={s.pinLabel}>📌 ÉPINGLÉ</Text>}
              <View style={s.msgHeader}>
                <View style={[s.avatar, { backgroundColor: msg.accent + '20', borderColor: msg.accent + '40' }]}>
                  <Text style={[s.avatarText, { color: msg.accent }]}>{msg.initials}</Text>
                </View>
                <View style={s.msgMeta}>
                  <Text style={s.msgAuthor}>{msg.author}</Text>
                  <Text style={s.msgTime}>{timeAgo(msg.created_at)}</Text>
                </View>
              </View>
              <Text style={s.msgContent}>{msg.content}</Text>
              <TouchableOpacity
                style={s.likeBtn}
                onPress={() => handleLike(msg.id)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={[s.likeBtnText, likedIds.has(msg.id) && s.likeBtnActive]}>
                  {likedIds.has(msg.id) ? '♥' : '♡'} {msg.likes + (likedIds.has(msg.id) ? 1 : 0)}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        />

        {/* Input bar */}
        <View style={s.inputBar}>
          <TextInput
            style={s.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message dans #${currentSalon.label}…`}
            placeholderTextColor={colors.dim}
            multiline
            maxLength={500}
            returnKeyType="default"
          />
          <TouchableOpacity
            style={[s.sendBtn, (!draft.trim() || sending) && { opacity: 0.4 }]}
            onPress={handleSend}
            disabled={!draft.trim() || sending}
          >
            <Text style={s.sendBtnIcon}>↑</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const lk = StyleSheet.create({
  scroll: { padding: 24, gap: 24, paddingBottom: 60 },
  hero: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  heroIcon: { fontSize: 48 },
  heroTitle: { fontSize: 26, fontWeight: '900', color: colors.fg, textAlign: 'center', letterSpacing: -0.5 },
  heroSub: { fontSize: 14, color: colors.dim, textAlign: 'center', lineHeight: 20 },
  salonsPreview: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden' },
  salonRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  salonIcon: { fontSize: 20 },
  salonName: { fontSize: 13, fontWeight: '700', color: colors.fg },
  salonDesc: { fontSize: 11, color: colors.muted, marginTop: 1 },
  plans: { gap: 12 },
  planCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 18, gap: 6 },
  planCardHighlight: { borderColor: 'rgba(196,150,58,0.5)', backgroundColor: 'rgba(196,150,58,0.06)' },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  planName: { fontSize: 16, fontWeight: '800', color: colors.fg },
  planPrice: { fontSize: 22, fontWeight: '900', color: colors.gold2, letterSpacing: -0.5 },
  planPer: { fontSize: 12, fontWeight: '400', color: colors.muted },
  planDesc: { fontSize: 12, color: colors.dim, lineHeight: 17 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  topBarTitle: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 3, color: colors.fg, fontWeight: '700' },
  memberCount: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, letterSpacing: 0.5 },
  lockBadge: { backgroundColor: 'rgba(100,100,100,0.15)', borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  lockBadgeText: { fontFamily: 'Courier New', fontSize: 8, color: colors.muted, letterSpacing: 1 },

  salonBar: { maxHeight: 50, borderBottomWidth: 1, borderBottomColor: colors.border },
  salonBarContent: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  salonChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 100, borderWidth: 1, borderColor: colors.border, backgroundColor: 'transparent' },
  salonChipActive: { borderColor: 'rgba(196,150,58,0.5)', backgroundColor: 'rgba(196,150,58,0.1)' },
  salonChipIcon: { fontSize: 12 },
  salonChipLabel: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.3 },
  salonChipLabelActive: { color: colors.gold2 },

  salonHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.bg1 },
  salonHeaderIcon: { fontSize: 18 },
  salonHeaderName: { fontSize: 13, fontWeight: '700', color: colors.fg },
  salonHeaderDesc: { fontSize: 11, color: colors.muted },

  messagesList: { padding: 12, gap: 2, paddingBottom: 8 },
  msgRow: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, marginVertical: 2 },
  msgRowPinned: { backgroundColor: 'rgba(196,150,58,0.07)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)' },
  pinLabel: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 1, marginBottom: 6 },
  msgHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  avatar: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 13, fontWeight: '800' },
  msgMeta: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  msgAuthor: { fontSize: 13, fontWeight: '700', color: colors.fg },
  msgTime: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted },
  msgContent: { fontSize: 14, color: colors.fg, lineHeight: 20, paddingLeft: 44 },
  likeBtn: { paddingLeft: 44, marginTop: 6 },
  likeBtnText: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted },
  likeBtnActive: { color: '#EF4444' },

  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingVertical: 10, paddingBottom: 14, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg1 },
  input: { flex: 1, fontSize: 14, color: colors.fg, maxHeight: 100, lineHeight: 20, paddingTop: 8, paddingBottom: 8 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.gold2, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  sendBtnIcon: { color: '#0A0A0A', fontSize: 16, fontWeight: '900' },
})
