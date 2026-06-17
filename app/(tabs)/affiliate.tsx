import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Share, Alert, ActivityIndicator, RefreshControl, Clipboard,
  Modal, TextInput, Pressable, KeyboardAvoidingView, Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/supabase'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight,
}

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
    try {
      await Share.share({
        message: `Développez vos compétences business avec Marcus Vance Network — cours, podcasts et communauté. ${data.referral_url}`,
        url: data.referral_url,
      })
    } catch {}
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
  sheet: { backgroundColor: palette.surface2, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: sp[6], paddingBottom: sp[10], gap: sp[4] },
  title: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 3, color: palette.brandLight },
  sub: { fontSize: fontSize.xs, color: palette.muted, lineHeight: 19, fontFamily: fontFamily.sans },
  methodRow: { flexDirection: 'row', gap: sp[3] },
  methodBtn: { flex: 1, borderWidth: 1.5, borderColor: palette.border, borderRadius: radius.md, padding: sp[4], alignItems: 'center', gap: sp[1] + 2 },
  methodBtnActive: { borderColor: palette.brand + '90', backgroundColor: palette.brandFaint },
  methodIcon: { fontSize: 28 },
  methodLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted, textAlign: 'center', letterSpacing: 0.5 },
  methodLabelActive: { color: palette.brandLight },
  inputWrap: { gap: sp[2] },
  inputLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted },
  input: { borderWidth: 1, borderColor: palette.brand + '65', borderRadius: radius.sm + 2, padding: sp[3] + 2, color: palette.fg, fontSize: fontSize.xs, backgroundColor: 'rgba(0,0,0,0.3)', fontFamily: fontFamily.sans },
  confirmBtn: { backgroundColor: palette.brandFaint, borderWidth: 1.5, borderColor: palette.brand + '80', borderRadius: radius.md, padding: sp[4], alignItems: 'center', marginTop: sp[1] },
  confirmBtnText: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.brandLight },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: sp[5], paddingVertical: sp[3] + 2, borderBottomWidth: 1, borderBottomColor: palette.border },
  topBarTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 3, color: palette.fg, fontFamily_bold: fontFamily.sansBold },
  activeBadge: { backgroundColor: 'rgba(74,222,128,0.12)', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  activeBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, color: '#4ADE80', letterSpacing: 0.5 },

  scroll: { padding: sp[5], gap: sp[4], paddingBottom: sp[15] ?? 60 },
  joinScroll: { padding: sp[6], gap: sp[6], paddingBottom: sp[15] ?? 60 },

  joinHero: { alignItems: 'center', gap: sp[3] },
  joinIcon: { fontSize: 52 },
  joinTitle: { fontSize: fontSize.h3, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center' },
  joinSub: { fontSize: fontSize.sm, color: palette.muted, textAlign: 'center', lineHeight: 21, fontFamily: fontFamily.sans },

  commGrid: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, overflow: 'hidden' },
  commRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[4], paddingVertical: sp[3] + 2, borderBottomWidth: 1, borderBottomColor: palette.border },
  commLeft: { gap: 2 },
  commProduct: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.fg },
  commPrice: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted },
  commRight: { alignItems: 'flex-end', gap: 2 },
  commLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 1, color: palette.muted },
  commAmount: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBlack, color: '#4ADE80' },

  howItWorks: { gap: sp[3] + 2 },
  howTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted },
  howRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2 },
  howStep: { width: 32, height: 32, borderRadius: 16, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '50', alignItems: 'center', justifyContent: 'center' },
  howStepText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, fontWeight: '900', color: palette.brandLight },
  howText: { flex: 1, fontSize: fontSize.xs, color: palette.fg, lineHeight: 18, fontFamily: fontFamily.sans },

  payoutNote: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.brand + '35', borderRadius: radius.md, padding: sp[4], gap: sp[2] },
  payoutNoteTitle: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.fg },
  payoutNoteText: { fontSize: fontSize.caption, color: palette.muted, lineHeight: 18, fontFamily: fontFamily.sans },

  joinBtn: { backgroundColor: palette.brandFaint, borderWidth: 1.5, borderColor: palette.brand + '80', borderRadius: radius.md, padding: sp[4] + 2, alignItems: 'center' },
  joinBtnText: { fontSize: fontSize.md, fontFamily: fontFamily.sansBold, color: palette.brandLight },
  terms: { fontSize: fontSize.caption, color: palette.dim, textAlign: 'center', lineHeight: 15, fontFamily: fontFamily.sans },

  linkCard: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.brand + '50', borderRadius: radius.lg, padding: sp[4] + 2, gap: sp[3] },
  linkLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 3, color: palette.muted },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: sp[2] + 2 },
  codeBadge: { backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '65', borderRadius: radius.sm, paddingHorizontal: sp[3], paddingVertical: sp[1] + 2 },
  codeText: { fontFamily: fontFamily.mono, fontSize: fontSize.lg, fontWeight: '900', color: palette.brandLight, letterSpacing: 2 },
  commissionBadge: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: '#4ADE80', letterSpacing: 0.5 },
  linkUrl: { fontSize: fontSize.caption, color: palette.dim, fontFamily: fontFamily.mono },
  linkBtns: { flexDirection: 'row', gap: sp[2] + 2 },
  linkBtn: { flex: 1, backgroundColor: palette.bg, borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, padding: sp[3], alignItems: 'center' },
  linkBtnShare: { borderColor: palette.brand + '65', backgroundColor: palette.brandFaint },
  linkBtnText: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.muted },

  statsGrid: { flexDirection: 'row', gap: sp[2] + 2 },
  statCard: { flex: 1, backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, padding: sp[3] + 2, gap: sp[1], alignItems: 'center' },
  statVal: { fontSize: fontSize.h2 - 2, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -1 },
  statLbl: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 2, letterSpacing: 2, color: palette.muted },

  earningsCard: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.lg, padding: sp[4] + 2, gap: sp[4] },
  earningsRow: { flexDirection: 'row', gap: sp[5] },
  earningsLeft: { flex: 1, gap: sp[1] },
  earningsDivider: { width: 1, backgroundColor: palette.border },
  earningsLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro - 1, letterSpacing: 2, color: palette.muted },
  earningsAmount: { fontSize: fontSize.h2 - 2, fontFamily: fontFamily.sansBlack, color: palette.brandLight, letterSpacing: -1 },
  payoutBtn: { backgroundColor: 'rgba(74,222,128,0.12)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)', borderRadius: radius.sm + 2, padding: sp[3] + 2, alignItems: 'center' },
  payoutBtnText: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: '#4ADE80' },

  tipsSection: { gap: sp[3] },
  tipsTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3] },
  tipIcon: { fontSize: 18, width: 24, textAlign: 'center' },
  tipText: { flex: 1, fontSize: fontSize.xs, color: palette.fg, lineHeight: 19, fontFamily: fontFamily.sans },
})
