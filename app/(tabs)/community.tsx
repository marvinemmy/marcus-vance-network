import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl, ActivityIndicator, TextInput,
  KeyboardAvoidingView, Platform, FlatList, Alert, Modal,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { useStripePurchase } from '../../lib/stripe'
import { useLang } from '../../lib/LanguageContext'

function stableAccent(name: string = ''): string {
  if (!name) return ACCENT_COLORS[0]
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffffffff
  return ACCENT_COLORS[Math.abs(h) % ACCENT_COLORS.length]
}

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

type Salon = { key: string; icon: string; label: string; desc: string }
function getSalons(t: ReturnType<typeof useLang>['t']): Salon[] {
  return [
    { key: 'general',   icon: '💬', label: t.salonGeneral,    desc: t.salonGeneralDesc    },
    { key: 'marketing', icon: '📣', label: t.salonMarketing,  desc: t.salonMarketingDesc  },
    { key: 'business',  icon: '💼', label: t.salonBusiness,   desc: t.salonBusinessDesc   },
    { key: 'victoires', icon: '🏆', label: t.salonVictoires,  desc: t.salonVictoiresDesc  },
    { key: 'outils',    icon: '⚙️', label: t.salonOutils,    desc: t.salonOutilsDesc     },
    { key: 'annonces',  icon: '📌', label: t.salonAnnonces,   desc: t.salonAnnoncesDesc   },
  ]
}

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

function timeAgo(iso: string, nowWord: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return nowWord
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}j`
}

function LockedScreen({ onSubscribe, salons }: { onSubscribe: (plan: string) => void; salons: Salon[] }) {
  return (
    <ScrollView contentContainerStyle={lk.scroll} showsVerticalScrollIndicator={false}>
      <View style={lk.hero}>
        <Text style={lk.heroIcon}>👥</Text>
        <Text style={lk.heroTitle}>Communauté Privée</Text>
        <Text style={lk.heroSub}>
          Rejoignez une communauté d'entrepreneurs qui avancent. Salons thématiques, entraide, live sessions et partage de wins.
        </Text>
      </View>
      <View style={lk.salonsPreview}>
        {salons.map(s => (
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
  const { t } = useLang()
  const SALONS = useMemo(() => getSalons(t), [t])
  const [profile, setProfile] = useState<Profile | null>(null)
  const [hasAccess, setHasAccess] = useState(false)
  const [loading, setLoading] = useState(true)
  const [activeSalon, setActiveSalon] = useState('general')
  const [messages, setMessages] = useState<Message[]>([])
  const [isMockMode, setIsMockMode] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const flatRef = useRef<FlatList>(null)
  const { buyWithStripe } = useStripePurchase()
  const myAuthor = profile?.first_name ?? null

  const loadProfile = useCallback(async () => {
    try {
      const p = await api('/api/profile')
      setProfile(p)
    } catch {}
    // Communauté ouverte à tous les membres connectés (la monétisation par plan est en attente)
    setHasAccess(true)
  }, [])

  const loadMessages = useCallback(async (salon: string) => {
    try {
      const res = await api(`/api/community/messages?salon=${salon}`)
      setMessages(Array.isArray(res) ? res : [])   // vraie liste (même vide) — plus de faux mock
      setIsMockMode(false)
      return
    } catch {}
    setMessages([])
    setIsMockMode(false)
  }, [])

  useEffect(() => {
    loadProfile().finally(() => setLoading(false))
  }, [loadProfile])

  useEffect(() => {
    if (hasAccess) loadMessages(activeSalon)
  }, [activeSalon, hasAccess, loadMessages])

  // Polling 10s pour les nouveaux messages
  useEffect(() => {
    if (!hasAccess) return
    const interval = setInterval(() => loadMessages(activeSalon), 10000)
    return () => clearInterval(interval)
  }, [hasAccess, activeSalon, loadMessages])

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
      accent: stableAccent(profile?.first_name ?? 'U'),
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

  const handleLongPress = useCallback((msg: Message) => {
    if (!myAuthor || !msg.author.startsWith(myAuthor)) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    Alert.alert(msg.author, undefined, [
      { text: '✏️ Modifier', onPress: () => { setEditingId(msg.id); setEditContent(msg.content) } },
      {
        text: '🗑 Supprimer', style: 'destructive', onPress: async () => {
          setMessages(prev => prev.filter(m => m.id !== msg.id))
          try { await api(`/api/community/messages/${msg.id}`, { method: 'DELETE' }) } catch {}
        },
      },
      { text: 'Annuler', style: 'cancel' },
    ])
  }, [myAuthor])

  const handleEditSave = useCallback(async () => {
    if (!editingId || !editContent.trim()) return
    const newContent = editContent.trim()
    setMessages(prev => prev.map(m => m.id === editingId ? { ...m, content: newContent } : m))
    setEditingId(null)
    try {
      await api(`/api/community/messages/${editingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: newContent }),
      })
    } catch {}
  }, [editingId, editContent])

  const handleSubscribe = useCallback(async (plan: string) => {
    const priceMap: Record<string, number> = { community: 29, unlimited: 299 }
    await buyWithStripe({ amount: priceMap[plan] ?? 29, currency: 'usd', description: `Plan ${plan}`, plan })
  }, [buyWithStripe])

  const renderMessage = useCallback(({ item: msg }: { item: Message }) => {
    const accent = stableAccent(msg.author)
    const isMine = myAuthor ? msg.author.startsWith(myAuthor) : false
    return (
      <TouchableOpacity
        style={[s.msgRow, msg.is_pinned && s.msgRowPinned]}
        onLongPress={() => handleLongPress(msg)}
        activeOpacity={0.95}
        delayLongPress={500}
      >
        {msg.is_pinned && <Text style={s.pinLabel}>📌 ÉPINGLÉ</Text>}
        <View style={s.msgHeader}>
          <View style={[s.avatar, { backgroundColor: accent + '20', borderColor: accent + '40' }]}>
            <Text style={[s.avatarText, { color: accent }]}>{msg.initials}</Text>
          </View>
          <View style={s.msgMeta}>
            <Text style={s.msgAuthor}>{msg.author}</Text>
            <Text style={s.msgTime}>{timeAgo(msg.created_at, t.nowLabel)}</Text>
            {isMine && <Text style={s.mineTag}>vous</Text>}
          </View>
        </View>
        {editingId === msg.id ? (
          <View style={s.editWrap}>
            <TextInput
              style={s.editInput}
              value={editContent}
              onChangeText={setEditContent}
              autoFocus
              multiline
            />
            <View style={s.editActions}>
              <TouchableOpacity onPress={() => setEditingId(null)} style={s.editCancel}>
                <Text style={s.editCancelText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleEditSave} style={s.editSave}>
                <Text style={s.editSaveText}>Sauvegarder</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <Text style={s.msgContent}>{msg.content}</Text>
        )}
        <TouchableOpacity
          style={s.likeBtn}
          onPress={() => handleLike(msg.id)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[s.likeBtnText, likedIds.has(msg.id) && s.likeBtnActive]}>
            {likedIds.has(msg.id) ? '♥' : '♡'} {msg.likes + (likedIds.has(msg.id) ? 1 : 0)}
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    )
  }, [myAuthor, handleLongPress, t.nowLabel, editingId, editContent, handleEditSave, handleLike, likedIds])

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
      <LockedScreen onSubscribe={handleSubscribe} salons={SALONS} />
    </SafeAreaView>
  )

  const currentSalon = SALONS.find(s => s.key === activeSalon)!

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* Header */}
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>COMMUNAUTÉ</Text>
        {isMockMode
          ? <View style={s.previewBadge}><Text style={s.previewBadgeText}>APERÇU</Text></View>
          : <Text style={s.memberCount}>👥 Membres actifs</Text>
        }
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
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          onContentSizeChange={() => flatRef.current?.scrollToEnd({ animated: false })}
          renderItem={renderMessage}
        />

        {/* Mock mode notice */}
        {isMockMode && (
          <View style={s.mockNotice}>
            <Text style={s.mockNoticeText}>ℹ Aperçu — accès complet requis pour envoyer des messages à la communauté.</Text>
          </View>
        )}

        {/* Input bar */}
        <View style={s.inputBar}>
          <View style={{ flex: 1 }}>
            <TextInput
              style={[s.input, isMockMode && { opacity: 0.5 }]}
              value={draft}
              onChangeText={setDraft}
              placeholder={isMockMode ? 'Communauté en cours de lancement…' : `Message dans #${currentSalon.label}…`}
              placeholderTextColor={colors.dim}
              multiline
              maxLength={500}
              returnKeyType="default"
              editable={!isMockMode}
            />
            {draft.length > 400 && (
              <Text style={s.charCounter}>{draft.length}/500</Text>
            )}
          </View>
          <TouchableOpacity
            style={[s.sendBtn, (!draft.trim() || sending || isMockMode) && { opacity: 0.4 }]}
            onPress={handleSend}
            disabled={!draft.trim() || sending || isMockMode}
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
  previewBadge: { backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  previewBadgeText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 1 },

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
  likeBtnActive: { color: colors.error },
  mineTag: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },
  editWrap: { paddingLeft: 44, gap: 8 },
  editInput: { fontSize: 14, color: colors.fg, backgroundColor: 'rgba(196,150,58,0.06)', borderWidth: 1, borderColor: colors.gold2, borderRadius: 8, padding: 10, lineHeight: 20 },
  editActions: { flexDirection: 'row', gap: 8 },
  editCancel: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  editCancelText: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted },
  editSave: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.gold2 },
  editSaveText: { fontFamily: 'Courier New', fontSize: 10, color: '#0A0A0A', fontWeight: '700' },

  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingVertical: 10, paddingBottom: 14, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg1 },
  input: { flex: 1, fontSize: 14, color: colors.fg, maxHeight: 100, lineHeight: 20, paddingTop: 8, paddingBottom: 8 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.gold2, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  sendBtnIcon: { color: '#0A0A0A', fontSize: 16, fontWeight: '900' },
  mockNotice: { backgroundColor: 'rgba(196,150,58,0.06)', borderTopWidth: 1, borderTopColor: 'rgba(196,150,58,0.2)', paddingHorizontal: 16, paddingVertical: 8 },
  mockNoticeText: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 0.3, textAlign: 'center' },
  charCounter: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, textAlign: 'right', paddingRight: 4, paddingBottom: 2 },
})
