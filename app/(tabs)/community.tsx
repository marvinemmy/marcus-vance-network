import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl, ActivityIndicator, TextInput, Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { colors } from '../../lib/theme'
import { useStripePurchase } from '../../lib/stripe'

type Profile = { plan?: string; first_name?: string; gems?: number }

type Post = {
  id: string
  author: string
  initials: string
  accent: string
  content: string
  category: string
  likes: number
  replies: number
  created_at: string
  is_pinned?: boolean
}

const PLAN_ACCESS = ['unlimited', 'community', 'coaching_community', 'bundle']
const ACCENT_COLORS = ['#C4963A', '#A78BFA', '#34D399', '#F472B6', '#60A5FA', '#FB923C', '#22D3EE']

const MOCK_POSTS: Post[] = [
  { id: '1', author: 'Alexandre M.', initials: 'AM', accent: '#C4963A', content: 'Vient de finir le module copywriting — les frameworks PAS et BAB changent vraiment la façon d\'écrire. Quelqu\'un a testé ça sur ses emails ?', category: 'Marketing', likes: 24, replies: 8, created_at: new Date(Date.now() - 3600000).toISOString(), is_pinned: true },
  { id: '2', author: 'Sophie L.', initials: 'SL', accent: '#A78BFA', content: 'Partage d\'expérience : j\'ai appliqué la méthode des blocs du cours productivité et je suis passée de 4h à 7h de deep work/jour. Le soir c\'est bloqué pour la famille, pas négociable.', category: 'Productivité', likes: 41, replies: 12, created_at: new Date(Date.now() - 7200000).toISOString() },
  { id: '3', author: 'Marcus V.', initials: 'MV', accent: '#FFD700', content: '📌 Session live Q&A ce vendredi 20h (Paris) — thème : Lancer son offre premium à $299+. Posez vos questions ici avant la session.', category: 'Annonce', likes: 67, replies: 23, created_at: new Date(Date.now() - 86400000).toISOString(), is_pinned: true },
  { id: '4', author: 'Thomas B.', initials: 'TB', accent: '#34D399', content: 'Question pour la communauté : est-ce que vous utilisez l\'IA pour votre contenu social ? J\'hésite entre tout automatiser et garder une touche personnelle.', category: 'IA & Outils', likes: 18, replies: 31, created_at: new Date(Date.now() - 172800000).toISOString() },
  { id: '5', author: 'Emma D.', initials: 'ED', accent: '#F472B6', content: 'Premier client freelance signé à 800€/projet grâce aux méthodes du cours ! La technique du "audit gratuit → proposition payante" marche vraiment.', category: 'Victoire', likes: 89, replies: 15, created_at: new Date(Date.now() - 259200000).toISOString() },
]

const CATEGORIES = ['Tout', 'Annonce', 'Marketing', 'Business', 'Productivité', 'IA & Outils', 'Victoire', 'Question']

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 60) return `il y a ${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `il y a ${h}h`
  return `il y a ${Math.floor(h / 24)}j`
}

function LockedScreen({ onSubscribe }: { onSubscribe: (plan: string) => void }) {
  return (
    <ScrollView contentContainerStyle={lk.scroll}>
      <View style={lk.hero}>
        <Text style={lk.heroIcon}>👥</Text>
        <Text style={lk.heroTitle}>Communauté Marcus Vance</Text>
        <Text style={lk.heroSub}>
          Rejoignez des centaines d'entrepreneurs qui progressent ensemble.
          Échanges, live sessions, accountability et ressources exclusives.
        </Text>
      </View>

      <View style={lk.features}>
        {[
          { icon: '💬', title: 'Discussions privées', desc: 'Forum exclusif membres — questions, retours d\'expérience, networking' },
          { icon: '🎙️', title: 'Live Q&A hebdomadaire', desc: 'Session en direct avec Marcus et des experts invités chaque vendredi' },
          { icon: '🤝', title: 'Groupes d\'accountability', desc: 'Rejoignez un pod de 5 personnes pour rester focus sur vos objectifs' },
          { icon: '🏆', title: 'Défis communautaires', desc: '30 jours pour lancer, construire, ou vendre — avec le groupe' },
          { icon: '📚', title: 'Ressources exclusives', desc: 'Templates, scripts, études de cas partagés par la communauté' },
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
        <TouchableOpacity style={[lk.planCard, lk.planCardHighlight]} onPress={() => onSubscribe('community')} activeOpacity={0.85}>
          <View style={lk.planHeader}>
            <Text style={lk.planName}>Accès Communauté</Text>
            <View style={lk.planBadge}><Text style={lk.planBadgeText}>POPULAIRE</Text></View>
          </View>
          <Text style={lk.planPrice}>$29<Text style={lk.planPer}>/mois</Text></Text>
          <Text style={lk.planDesc}>Accès complet à la communauté + live sessions</Text>
          <View style={lk.planCta}><Text style={lk.planCtaText}>Rejoindre maintenant →</Text></View>
        </TouchableOpacity>

        <TouchableOpacity style={lk.planCard} onPress={() => onSubscribe('bundle')} activeOpacity={0.85}>
          <View style={lk.planHeader}>
            <Text style={lk.planName}>Communauté + Coaching IA</Text>
          </View>
          <Text style={lk.planPrice}>$69<Text style={lk.planPer}>/mois</Text></Text>
          <Text style={lk.planDesc}>Communauté complète + coaching IA personnalisé</Text>
          <View style={[lk.planCta, { backgroundColor: 'rgba(167,139,250,0.15)', borderColor: 'rgba(167,139,250,0.3)' }]}>
            <Text style={[lk.planCtaText, { color: '#A78BFA' }]}>Commencer →</Text>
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
          <Text style={lk.planDesc}>Tous les cours, podcasts et communauté — accès permanent sans abonnement</Text>
          <View style={[lk.planCta, { backgroundColor: 'rgba(196,150,58,0.15)', borderColor: 'rgba(196,150,58,0.4)' }]}>
            <Text style={[lk.planCtaText, { color: colors.gold2 }]}>Accès illimité →</Text>
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  )
}

export default function CommunityScreen() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [posts, setPosts] = useState<Post[]>(MOCK_POSTS)
  const [activeCat, setActiveCat] = useState('Tout')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [composing, setComposing] = useState(false)
  const [draft, setDraft] = useState('')
  const { buyWithStripe } = useStripePurchase()

  const loadProfile = useCallback(async () => {
    try {
      const p = await api('/api/profile')
      setProfile(p)
    } catch {}
  }, [])

  useEffect(() => {
    loadProfile().finally(() => setLoading(false))
  }, [loadProfile])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadProfile()
    setRefreshing(false)
  }, [loadProfile])

  const hasAccess = PLAN_ACCESS.includes(profile?.plan ?? '')

  const handleSubscribe = async (planKey: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    const plans: Record<string, { type: any; gems: number; price_usd: number; label: string }> = {
      community:  { type: 'subscription', gems: 0, price_usd: 29,  label: 'Communauté $29/mois' },
      bundle:     { type: 'subscription', gems: 0, price_usd: 69,  label: 'Communauté + Coaching $69/mois' },
      unlimited:  { type: 'gems',         gems: 0, price_usd: 299, label: 'Accès Illimité $299' },
    }
    const plan = plans[planKey]
    if (!plan) return
    const result = await buyWithStripe(
      { type: plan.type as any, lot_index: 0, gems: plan.gems, price_usd: plan.price_usd, plan_key: planKey, label: plan.label },
      { first_name: undefined, last_name: undefined, email: undefined }
    )
    if (result.ok) {
      Alert.alert('✅ Bienvenue !', 'Votre abonnement est actif. Rechargez pour accéder à la communauté.')
      loadProfile()
    } else if (result.error !== 'cancelled') {
      Alert.alert('Erreur', result.error)
    }
  }

  const handlePost = () => {
    if (!draft.trim()) return
    const newPost: Post = {
      id: Date.now().toString(),
      author: `${profile?.first_name ?? 'Vous'}`,
      initials: (profile?.first_name?.[0] ?? 'V').toUpperCase(),
      accent: ACCENT_COLORS[Math.floor(Math.random() * ACCENT_COLORS.length)],
      content: draft.trim(),
      category: 'Question',
      likes: 0, replies: 0,
      created_at: new Date().toISOString(),
    }
    setPosts(prev => [newPost, ...prev])
    setDraft('')
    setComposing(false)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
  }

  const filtered = activeCat === 'Tout' ? posts : posts.filter(p => p.category === activeCat)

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

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>COMMUNAUTÉ</Text>
        <TouchableOpacity
          style={s.postBtn}
          onPress={() => { Haptics.selectionAsync(); setComposing(c => !c) }}
        >
          <Text style={s.postBtnText}>{composing ? '✕' : '+ Post'}</Text>
        </TouchableOpacity>
      </View>

      {composing && (
        <View style={s.composer}>
          <TextInput
            style={s.composerInput}
            value={draft}
            onChangeText={setDraft}
            placeholder="Partagez quelque chose avec la communauté..."
            placeholderTextColor={colors.dim}
            multiline
            maxLength={500}
            autoFocus
          />
          <TouchableOpacity
            style={[s.composerSend, !draft.trim() && { opacity: 0.4 }]}
            onPress={handlePost}
            disabled={!draft.trim()}
          >
            <Text style={s.composerSendText}>Publier →</Text>
          </TouchableOpacity>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.catBar}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
      >
        {CATEGORIES.map(cat => (
          <TouchableOpacity
            key={cat}
            style={[s.catChip, activeCat === cat && s.catChipActive]}
            onPress={() => { Haptics.selectionAsync(); setActiveCat(cat) }}
          >
            <Text style={[s.catChipText, activeCat === cat && s.catChipTextActive]}>{cat}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 80 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {filtered.map(post => (
          <View key={post.id} style={[s.post, post.is_pinned && s.postPinned]}>
            {post.is_pinned && (
              <Text style={s.pinLabel}>📌 ÉPINGLÉ</Text>
            )}
            <View style={s.postHeader}>
              <View style={[s.avatar, { backgroundColor: post.accent + '20', borderColor: post.accent + '40' }]}>
                <Text style={[s.avatarText, { color: post.accent }]}>{post.initials}</Text>
              </View>
              <View style={s.postMeta}>
                <Text style={s.postAuthor}>{post.author}</Text>
                <View style={s.postMetaRow}>
                  <View style={[s.catTag, { backgroundColor: post.accent + '15' }]}>
                    <Text style={[s.catTagText, { color: post.accent }]}>{post.category}</Text>
                  </View>
                  <Text style={s.postTime}>{timeAgo(post.created_at)}</Text>
                </View>
              </View>
            </View>
            <Text style={s.postContent}>{post.content}</Text>
            <View style={s.postActions}>
              <TouchableOpacity style={s.postAction} onPress={() => Haptics.selectionAsync()}>
                <Text style={s.postActionText}>♥ {post.likes}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.postAction} onPress={() => Haptics.selectionAsync()}>
                <Text style={s.postActionText}>💬 {post.replies}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.postAction} onPress={() => Haptics.selectionAsync()}>
                <Text style={s.postActionText}>↗ Partager</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  topBarTitle: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 3, color: colors.fg, fontWeight: '700' },
  lockBadge: { backgroundColor: 'rgba(239,68,68,0.12)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.25)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  lockBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: '#F87171' },
  postBtn: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 100, paddingHorizontal: 14, paddingVertical: 6 },
  postBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.gold2, fontWeight: '700' },
  composer: { borderBottomWidth: 1, borderBottomColor: colors.border, padding: 16, gap: 10, backgroundColor: colors.bg1 },
  composerInput: { fontSize: 14, color: colors.fg, lineHeight: 20, minHeight: 80 },
  composerSend: { alignSelf: 'flex-end', backgroundColor: 'rgba(196,150,58,0.15)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.4)', borderRadius: 100, paddingHorizontal: 18, paddingVertical: 8 },
  composerSendText: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, fontWeight: '700', letterSpacing: 0.5 },
  catBar: { maxHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border },
  catChip: { height: 30, paddingHorizontal: 14, borderRadius: 100, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginVertical: 9 },
  catChipActive: { backgroundColor: 'rgba(196,150,58,0.12)', borderColor: 'rgba(196,150,58,0.4)' },
  catChipText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.5, color: colors.dim },
  catChipTextActive: { color: colors.gold2 },
  post: { padding: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  postPinned: { backgroundColor: 'rgba(196,150,58,0.03)' },
  pinLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.gold2, marginBottom: 10 },
  postHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 10 },
  avatar: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '800' },
  postMeta: { flex: 1, gap: 4 },
  postAuthor: { fontSize: 13, fontWeight: '700', color: colors.fg },
  postMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  catTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 100 },
  catTagText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 0.5, fontWeight: '700' },
  postTime: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted },
  postContent: { fontSize: 14, color: colors.fg, lineHeight: 21 },
  postActions: { flexDirection: 'row', gap: 20, marginTop: 14 },
  postAction: { flexDirection: 'row', alignItems: 'center' },
  postActionText: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.5 },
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
  planCardHighlight: { borderColor: 'rgba(196,150,58,0.5)', backgroundColor: 'rgba(196,150,58,0.04)' },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planName: { fontSize: 15, fontWeight: '800', color: colors.fg },
  planBadge: { backgroundColor: 'rgba(196,150,58,0.15)', borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3 },
  planBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.gold2 },
  planPrice: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  planPer: { fontSize: 14, fontWeight: '400', color: colors.muted },
  planDesc: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  planCta: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.35)', borderRadius: 10, padding: 12, alignItems: 'center', marginTop: 4 },
  planCtaText: { fontSize: 13, fontWeight: '700', color: colors.gold2 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  orLine: { flex: 1, height: 1, backgroundColor: colors.border },
  orText: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 2 },
})
