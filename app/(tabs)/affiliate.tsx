import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Share, Alert, ActivityIndicator, RefreshControl, Clipboard,
  Modal, TextInput, Pressable, KeyboardAvoidingView, Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { colors } from '../../lib/theme'

type AffiliateData = {
  code: string
  referral_url: string
  clicks: number
  conversions: number
  earnings_pending: number
  earnings_paid: number
  commission_rate: number
  min_payout: number
  payouts: Payout[]
  payment_method?: 'wise' | 'usdt' | null
  payment_address?: string | null
}

type Payout = {
  id: string
  amount: number
  status: 'pending' | 'processing' | 'paid'
  created_at: string
}

const COMMISSION_RATE = 0.20
const MIN_PAYOUT = 50

const MOCK_DATA: AffiliateData = {
  code: 'MARVIN2026',
  referral_url: 'https://marcusvance.com/?ref=MARVIN2026',
  clicks: 0,
  conversions: 0,
  earnings_pending: 0,
  earnings_paid: 0,
  commission_rate: COMMISSION_RATE,
  min_payout: MIN_PAYOUT,
  payouts: [],
}

export default function AffiliateScreen() {
  const [data, setData] = useState<AffiliateData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [joined, setJoined] = useState(false)
  const [joining, setJoining] = useState(false)
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [draftMethod, setDraftMethod] = useState<'wise' | 'usdt'>('wise')
  const [draftAddress, setDraftAddress] = useState('')
  const [savingPayment, setSavingPayment] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api('/api/affiliate')
      if (res?.code) {
        setData(res)
        setJoined(true)
      }
    } catch {}
  }, [])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const joinProgram = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setJoining(true)
    try {
      const res = await api('/api/affiliate/join', { method: 'POST' })
      if (res?.code) {
        setData(res)
        setJoined(true)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      }
    } catch {
      // Fallback to mock data for display purposes
      const profile = await api('/api/profile').catch(() => null)
      const initials = ((profile?.first_name?.[0] ?? '') + (profile?.last_name?.[0] ?? '')).toUpperCase() || 'MV'
      const mockCode = `${initials}${Math.floor(Math.random() * 9000) + 1000}`
      setData({ ...MOCK_DATA, code: mockCode, referral_url: `https://marcusvance.com/?ref=${mockCode}` })
      setJoined(true)
    } finally {
      setJoining(false)
    }
  }

  const copyLink = () => {
    if (!data) return
    Clipboard.setString(data.referral_url)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    Alert.alert('✅ Copié !', 'Votre lien d\'affiliation est dans le presse-papiers.')
  }

  const shareLink = async () => {
    if (!data) return
    Haptics.selectionAsync()
    await Share.share({
      message: `Développez vos compétences business avec Marcus Vance Network — cours, podcasts et communauté. ${data.referral_url}`,
      url: data.referral_url,
    })
  }

  const savePaymentInfo = async () => {
    if (!draftAddress.trim()) {
      Alert.alert('Adresse requise', `Entrez votre adresse ${draftMethod === 'wise' ? 'email Wise' : 'USDT (TRC20)'}.`)
      return
    }
    setSavingPayment(true)
    try {
      await api('/api/affiliate/payment-info', {
        method: 'POST',
        body: JSON.stringify({ payment_method: draftMethod, payment_address: draftAddress.trim() }),
      })
      setData(d => d ? { ...d, payment_method: draftMethod, payment_address: draftAddress.trim() } : d)
      setShowPaymentModal(false)
      await doRequestPayout()
    } catch {
      Alert.alert('Erreur', 'Impossible de sauvegarder les infos de paiement.')
    } finally { setSavingPayment(false) }
  }

  const doRequestPayout = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await api('/api/affiliate/payout', { method: 'POST' })
      Alert.alert('✅ Demande envoyée', 'Votre demande de versement a été enregistrée. Traitement sous 3–5 jours ouvrés.')
      load()
    } catch {
      Alert.alert('Erreur', 'Impossible d\'envoyer la demande. Réessayez.')
    }
  }

  const requestPayout = async () => {
    if (!data || data.earnings_pending < data.min_payout) {
      Alert.alert('Solde insuffisant', `Minimum de $${data?.min_payout ?? MIN_PAYOUT} requis pour un versement.`)
      return
    }
    if (!data.payment_method || !data.payment_address) {
      setDraftMethod(data.payment_method ?? 'wise')
      setDraftAddress(data.payment_address ?? '')
      setShowPaymentModal(true)
      return
    }
    await doRequestPayout()
  }

  if (loading) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
    </SafeAreaView>
  )

  if (!joined) return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>AFFILIATION</Text>
      </View>
      <ScrollView contentContainerStyle={s.joinScroll} showsVerticalScrollIndicator={false}>
        <View style={s.joinHero}>
          <Text style={s.joinIcon}>🔗</Text>
          <Text style={s.joinTitle}>Programme d'Affiliation</Text>
          <Text style={s.joinSub}>
            Recommandez Marcus Vance Network et gagnez 20% de commission
            sur chaque vente générée par votre lien.
          </Text>
        </View>

        <View style={s.commGrid}>
          {[
            { product: 'Accès Illimité', price: '$299', commission: '$59.80' },
            { product: 'Coaching IA', price: '$49/mois', commission: '$9.80/mois' },
            { product: 'Communauté', price: '$29/mois', commission: '$5.80/mois' },
            { product: 'Pack Complet', price: '$69/mois', commission: '$13.80/mois' },
          ].map(item => (
            <View key={item.product} style={s.commRow}>
              <View style={s.commLeft}>
                <Text style={s.commProduct}>{item.product}</Text>
                <Text style={s.commPrice}>{item.price}</Text>
              </View>
              <View style={s.commRight}>
                <Text style={s.commLabel}>VOTRE PART</Text>
                <Text style={s.commAmount}>{item.commission}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.howItWorks}>
          <Text style={s.howTitle}>COMMENT ÇA MARCHE</Text>
          {[
            { step: '01', text: 'Rejoignez le programme et obtenez votre lien unique' },
            { step: '02', text: 'Partagez votre lien sur vos réseaux, blog, ou par email' },
            { step: '03', text: 'Gagnez 20% sur chaque vente générée par votre lien' },
            { step: '04', text: 'Demandez votre versement dès $50 — paiement sous 5 jours' },
          ].map(item => (
            <View key={item.step} style={s.howRow}>
              <View style={s.howStep}><Text style={s.howStepText}>{item.step}</Text></View>
              <Text style={s.howText}>{item.text}</Text>
            </View>
          ))}
        </View>

        <View style={s.payoutNote}>
          <Text style={s.payoutNoteTitle}>💳 Comment sont versées les commissions ?</Text>
          <Text style={s.payoutNoteText}>
            Les commissions sont versées par virement Wise ou USDT (cryptomonnaie) selon votre préférence.
            Minimum de $50 pour demander un versement. Traitement sous 3–5 jours ouvrés.
            Les informations de paiement vous seront demandées lors de votre première demande.
          </Text>
        </View>

        <TouchableOpacity
          style={[s.joinBtn, joining && { opacity: 0.6 }]}
          onPress={joinProgram}
          disabled={joining}
          activeOpacity={0.85}
        >
          <Text style={s.joinBtnText}>{joining ? 'En cours...' : 'Rejoindre le programme →'}</Text>
        </TouchableOpacity>

        <Text style={s.terms}>En rejoignant, vous acceptez les conditions du programme d'affiliation Marcus Vance Network.</Text>
      </ScrollView>
    </SafeAreaView>
  )

  const convRate = data!.clicks > 0 ? ((data!.conversions / data!.clicks) * 100).toFixed(1) : '0.0'

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>AFFILIATION</Text>
        <View style={s.activeBadge}><Text style={s.activeBadgeText}>● ACTIF</Text></View>
      </View>

      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Link card */}
        <View style={s.linkCard}>
          <Text style={s.linkLabel}>VOTRE LIEN D'AFFILIATION</Text>
          <View style={s.codeRow}>
            <View style={s.codeBadge}>
              <Text style={s.codeText}>{data!.code}</Text>
            </View>
            <Text style={s.commissionBadge}>20% / vente</Text>
          </View>
          <Text style={s.linkUrl} numberOfLines={1}>{data!.referral_url}</Text>
          <View style={s.linkBtns}>
            <TouchableOpacity style={s.linkBtn} onPress={copyLink} activeOpacity={0.7}>
              <Text style={s.linkBtnText}>📋 Copier</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.linkBtn, s.linkBtnShare]} onPress={shareLink} activeOpacity={0.7}>
              <Text style={[s.linkBtnText, { color: colors.gold2 }]}>↗ Partager</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats */}
        <View style={s.statsGrid}>
          <View style={s.statCard}>
            <Text style={s.statVal}>{data!.clicks}</Text>
            <Text style={s.statLbl}>CLICS</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statVal}>{data!.conversions}</Text>
            <Text style={s.statLbl}>VENTES</Text>
          </View>
          <View style={s.statCard}>
            <Text style={[s.statVal, { color: '#4ADE80' }]}>{convRate}%</Text>
            <Text style={s.statLbl}>TAUX CONV.</Text>
          </View>
        </View>

        {/* Earnings */}
        <View style={s.earningsCard}>
          <View style={s.earningsRow}>
            <View style={s.earningsLeft}>
              <Text style={s.earningsLabel}>EN ATTENTE</Text>
              <Text style={s.earningsAmount}>${data!.earnings_pending.toFixed(2)}</Text>
            </View>
            <View style={[s.earningsDivider]} />
            <View style={s.earningsLeft}>
              <Text style={s.earningsLabel}>DÉJÀ VERSÉ</Text>
              <Text style={[s.earningsAmount, { color: '#4ADE80' }]}>${data!.earnings_paid.toFixed(2)}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={[
              s.payoutBtn,
              data!.earnings_pending < data!.min_payout && { opacity: 0.4 }
            ]}
            onPress={requestPayout}
            activeOpacity={0.8}
          >
            <Text style={s.payoutBtnText}>
              Demander le versement {data!.earnings_pending >= data!.min_payout ? `$${data!.earnings_pending.toFixed(2)}` : `(min $${data!.min_payout})`}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={s.payoutNote}>
          <Text style={s.payoutNoteTitle}>💳 Versement des commissions</Text>
          {data!.payment_method && data!.payment_address ? (
            <View style={{ gap: 4 }}>
              <Text style={s.payoutNoteText}>
                {data!.payment_method === 'wise' ? '🏦 Wise' : '💰 USDT (TRC20)'} · {data!.payment_address}
              </Text>
              <TouchableOpacity onPress={() => { setDraftMethod(data!.payment_method ?? 'wise'); setDraftAddress(data!.payment_address ?? ''); setShowPaymentModal(true) }}>
                <Text style={{ fontFamily: 'Courier New', fontSize: 9, color: colors.gold2, letterSpacing: 1, marginTop: 4 }}>MODIFIER →</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={s.payoutNoteText}>
              Par Wise ou USDT selon votre choix. Minimum $50. Traitement sous 3–5 jours ouvrés.
            </Text>
          )}
        </View>

        {/* Promo tips */}
        <View style={s.tipsSection}>
          <Text style={s.tipsTitle}>IDÉES DE PROMOTION</Text>
          {[
            { icon: '📱', tip: 'Partagez votre lien dans votre bio Instagram/LinkedIn' },
            { icon: '✍️', tip: 'Rédigez un article de blog sur votre apprentissage avec Marcus Vance' },
            { icon: '🎙️', tip: 'Mentionnez la plateforme dans votre podcast ou vidéo YouTube' },
            { icon: '📧', tip: 'Envoyez votre lien à votre liste email avec un témoignage personnel' },
          ].map(item => (
            <View key={item.tip} style={s.tipRow}>
              <Text style={s.tipIcon}>{item.icon}</Text>
              <Text style={s.tipText}>{item.tip}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Payment info modal */}
      <Modal visible={showPaymentModal} transparent animationType="slide" onRequestClose={() => setShowPaymentModal(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={pm.backdrop} onPress={() => setShowPaymentModal(false)}>
            <Pressable style={pm.sheet} onPress={e => e.stopPropagation()}>
              <Text style={pm.title}>💳 INFOS DE PAIEMENT</Text>
              <Text style={pm.sub}>Pour recevoir vos commissions, choisissez votre méthode de versement.</Text>
              <View style={pm.methodRow}>
                {(['wise', 'usdt'] as const).map(m => (
                  <TouchableOpacity
                    key={m}
                    style={[pm.methodBtn, draftMethod === m && pm.methodBtnActive]}
                    onPress={() => { setDraftMethod(m); setDraftAddress('') }}
                    activeOpacity={0.8}
                  >
                    <Text style={pm.methodIcon}>{m === 'wise' ? '🏦' : '💰'}</Text>
                    <Text style={[pm.methodLabel, draftMethod === m && pm.methodLabelActive]}>
                      {m === 'wise' ? 'Wise' : 'USDT\nTRC20'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={pm.inputWrap}>
                <Text style={pm.inputLabel}>
                  {draftMethod === 'wise' ? 'Email Wise' : 'Adresse USDT (TRC20)'}
                </Text>
                <TextInput
                  style={pm.input}
                  value={draftAddress}
                  onChangeText={setDraftAddress}
                  placeholder={draftMethod === 'wise' ? 'votre@email.com' : 'TxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxX'}
                  placeholderTextColor={colors.dim}
                  autoCapitalize="none"
                  keyboardType={draftMethod === 'wise' ? 'email-address' : 'default'}
                  autoCorrect={false}
                />
              </View>
              <TouchableOpacity
                style={[pm.confirmBtn, savingPayment && { opacity: 0.5 }]}
                onPress={savePaymentInfo}
                disabled={savingPayment}
                activeOpacity={0.85}
              >
                <Text style={pm.confirmBtnText}>{savingPayment ? 'Enregistrement...' : 'Confirmer et demander le versement →'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{ marginTop: 8, alignItems: 'center' }} onPress={() => setShowPaymentModal(false)}>
                <Text style={{ color: colors.dim, fontSize: 12 }}>Annuler</Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  )
}

const pm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#111827', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40, gap: 16 },
  title: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.gold2 },
  sub: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  methodRow: { flexDirection: 'row', gap: 12 },
  methodBtn: { flex: 1, borderWidth: 1.5, borderColor: colors.border, borderRadius: 14, padding: 16, alignItems: 'center', gap: 6 },
  methodBtnActive: { borderColor: 'rgba(196,150,58,0.6)', backgroundColor: 'rgba(196,150,58,0.08)' },
  methodIcon: { fontSize: 28 },
  methodLabel: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted, textAlign: 'center', letterSpacing: 0.5 },
  methodLabelActive: { color: colors.gold2 },
  inputWrap: { gap: 8 },
  inputLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted },
  input: { borderWidth: 1, borderColor: 'rgba(196,150,58,0.4)', borderRadius: 10, padding: 14, color: colors.fg, fontSize: 13, backgroundColor: 'rgba(0,0,0,0.3)' },
  confirmBtn: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1.5, borderColor: 'rgba(196,150,58,0.5)', borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 4 },
  confirmBtnText: { fontSize: 14, fontWeight: '700', color: colors.gold2 },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  topBarTitle: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 3, color: colors.fg, fontWeight: '700' },
  activeBadge: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  activeBadgeText: { fontFamily: 'Courier New', fontSize: 8, color: '#4ADE80', letterSpacing: 0.5 },

  scroll: { padding: 20, gap: 16, paddingBottom: 60 },
  joinScroll: { padding: 24, gap: 24, paddingBottom: 60 },

  joinHero: { alignItems: 'center', gap: 12 },
  joinIcon: { fontSize: 52 },
  joinTitle: { fontSize: 22, fontWeight: '900', color: colors.fg, textAlign: 'center' },
  joinSub: { fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 21 },

  commGrid: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, overflow: 'hidden' },
  commRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  commLeft: { gap: 2 },
  commProduct: { fontSize: 13, fontWeight: '700', color: colors.fg },
  commPrice: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted },
  commRight: { alignItems: 'flex-end', gap: 2 },
  commLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.muted },
  commAmount: { fontSize: 16, fontWeight: '900', color: '#4ADE80' },

  howItWorks: { gap: 14 },
  howTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  howRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  howStep: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', alignItems: 'center', justifyContent: 'center' },
  howStepText: { fontFamily: 'Courier New', fontSize: 10, fontWeight: '900', color: colors.gold2 },
  howText: { flex: 1, fontSize: 13, color: colors.fg, lineHeight: 18 },

  payoutNote: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 12, padding: 16, gap: 8 },
  payoutNoteTitle: { fontSize: 13, fontWeight: '700', color: colors.fg },
  payoutNoteText: { fontSize: 12, color: colors.muted, lineHeight: 18 },

  joinBtn: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1.5, borderColor: 'rgba(196,150,58,0.5)', borderRadius: 14, padding: 18, alignItems: 'center' },
  joinBtnText: { fontSize: 15, fontWeight: '800', color: colors.gold2 },
  terms: { fontSize: 10, color: colors.dim, textAlign: 'center', lineHeight: 15 },

  linkCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 16, padding: 18, gap: 12 },
  linkLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 3, color: colors.muted },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  codeBadge: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.4)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  codeText: { fontFamily: 'Courier New', fontSize: 16, fontWeight: '900', color: colors.gold2, letterSpacing: 2 },
  commissionBadge: { fontFamily: 'Courier New', fontSize: 10, color: '#4ADE80', letterSpacing: 0.5 },
  linkUrl: { fontSize: 11, color: colors.dim, fontFamily: 'Courier New' },
  linkBtns: { flexDirection: 'row', gap: 10 },
  linkBtn: { flex: 1, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, alignItems: 'center' },
  linkBtnShare: { borderColor: 'rgba(196,150,58,0.4)', backgroundColor: 'rgba(196,150,58,0.08)' },
  linkBtnText: { fontSize: 13, fontWeight: '700', color: colors.muted },

  statsGrid: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, gap: 4, alignItems: 'center' },
  statVal: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  statLbl: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 2, color: colors.muted },

  earningsCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 18, gap: 16 },
  earningsRow: { flexDirection: 'row', gap: 20 },
  earningsLeft: { flex: 1, gap: 4 },
  earningsDivider: { width: 1, backgroundColor: colors.border },
  earningsLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.muted },
  earningsAmount: { fontSize: 26, fontWeight: '900', color: colors.gold2, letterSpacing: -1 },
  payoutBtn: { backgroundColor: 'rgba(74,222,128,0.12)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)', borderRadius: 10, padding: 14, alignItems: 'center' },
  payoutBtnText: { fontSize: 13, fontWeight: '700', color: '#4ADE80' },

  tipsSection: { gap: 12 },
  tipsTitle: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  tipIcon: { fontSize: 18, width: 24, textAlign: 'center' },
  tipText: { flex: 1, fontSize: 13, color: colors.fg, lineHeight: 19 },
})
