import { useState, useEffect } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, ActivityIndicator, Alert, Linking,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { colors } from '../lib/theme'
import { GEM_LOTS, GEMS_COST, UNLIMITED_PRICE_USD, gemsApi, unlimitedApi } from '../lib/api-client'
import { useStripePurchase } from '../lib/stripe'
import { useProfile } from '../lib/useProfile'
import { useLang } from '../lib/LanguageContext'

export default function ShopScreen() {
  const { t } = useLang()
  const { profile, userId, email } = useProfile()
  const { buyWithStripe } = useStripePurchase()
  const [gemBalance, setGemBalance]       = useState<number | null>(null)
  const [isUnlimited, setIsUnlimited]     = useState(false)
  const [loadingIdx, setLoadingIdx]       = useState<number | null>(null)
  const [loadingUnlimited, setLoadingUnlimited] = useState(false)

  useEffect(() => {
    gemsApi.getBalance().then(r => setGemBalance(r.balance)).catch(() => {})
    unlimitedApi.getStatus().then(r => setIsUnlimited(r.is_unlimited)).catch(() => {})
  }, [])

  async function handleBuyGems(lotIndex: number) {
    const lot = GEM_LOTS[lotIndex]
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    setLoadingIdx(lotIndex)
    const result = await buyWithStripe(
      { type: 'gems', lot_index: lotIndex, gems: lot.gems, price_usd: lot.price_usd },
      { id: userId, first_name: profile?.first_name, last_name: profile?.last_name, email: email || undefined }
    )
    setLoadingIdx(null)
    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      const newBalance = await gemsApi.getBalance().catch(() => null)
      if (newBalance) setGemBalance(newBalance.balance)
      Alert.alert('💎 ' + t.gemsTitle, `${lot.gems} gems ${t.creditsUnlockSuccess.toLowerCase()}`, [
        { text: 'OK', onPress: () => router.back() }
      ])
    } else if (result.error && result.error !== 'cancelled') {
      Alert.alert(t.error, result.error)
    }
  }

  async function handleBuyUnlimited() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    setLoadingUnlimited(true)
    const result = await buyWithStripe(
      { type: 'unlimited', price_usd: UNLIMITED_PRICE_USD },
      { id: userId, first_name: profile?.first_name, last_name: profile?.last_name, email: email || undefined }
    )
    setLoadingUnlimited(false)
    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setIsUnlimited(true)
      Alert.alert('⚡ ' + t.unlimitedLifetimeTitle, t.unlimitedActivated, [
        { text: t.navCourses + ' →', onPress: () => router.replace('/(tabs)/courses' as any) }
      ])
    } else if (result.error && result.error !== 'cancelled') {
      Alert.alert(t.error, result.error)
    }
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>

        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={t.back}>
            <Text style={s.backText}>←</Text>
          </TouchableOpacity>
          <View>
            <Text style={s.eyebrow}>{t.shopTitle}</Text>
            {gemBalance !== null && (
              <Text style={s.balanceText}>💎 {gemBalance} gems</Text>
            )}
          </View>
        </View>

        {/* ── ⚡ Accès Illimité ── */}
        {isUnlimited ? (
          <View style={s.activatedCard}>
            <Text style={s.activatedIcon}>⚡</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.activatedTitle}>{t.unlimitedActivated}</Text>
              <Text style={s.activatedSub}>{t.allCatalogForever}</Text>
            </View>
          </View>
        ) : (
          <View style={s.unlimitedCard}>
            <View style={s.unlimitedBadge}>
              <Text style={s.unlimitedBadgeText}>{t.bestValueBadge}</Text>
            </View>
            <Text style={s.unlimitedIcon}>⚡</Text>
            <Text style={s.unlimitedTitle}>{t.unlimitedLifetimeTitle}</Text>
            <Text style={s.unlimitedSub}>{t.unlimitedLifetimeDesc}</Text>
            <View style={s.featureList}>
              {[
                t.coursesUnlockedNow,
                t.navPodcasts + ' premium inclus',
                t.lifetimeAccess,
                t.newContentIncluded,
              ].map((f, i) => (
                <View key={i} style={s.featureRow}>
                  <View style={s.featureDot} />
                  <Text style={s.featureText}>{f}</Text>
                </View>
              ))}
            </View>
            <View style={s.unlimitedPriceRow}>
              <Text style={s.unlimitedPrice}>${UNLIMITED_PRICE_USD}</Text>
              <Text style={s.unlimitedPeriod}>{t.oneTimePayment}</Text>
            </View>
            <TouchableOpacity
              style={[s.unlimitedBtn, (loadingUnlimited || loadingIdx !== null) && s.btnOff]}
              onPress={handleBuyUnlimited}
              disabled={loadingUnlimited || loadingIdx !== null}
              activeOpacity={0.85}
            >
              {loadingUnlimited
                ? <ActivityIndicator color={colors.bg} size="small" />
                : <Text style={s.unlimitedBtnText}>{t.lifetimeAccess} →</Text>
              }
            </TouchableOpacity>
          </View>
        )}

        {/* ── 💎 Gems ── */}
        <View style={s.section}>
          <Text style={s.sectionLabel}>{t.gemsStoreTitle}</Text>
          <Text style={s.sectionDesc}>{t.gemsStoreDesc}</Text>
          <View style={s.costRow}>
            <View style={s.costBadge}>
              <Text style={s.costBadgeText}>💎 {GEMS_COST.course} {t.perCourse}</Text>
            </View>
            <View style={s.costBadge}>
              <Text style={s.costBadgeText}>💎 {GEMS_COST.podcast} {t.perPodcastSeries}</Text>
            </View>
          </View>
        </View>

        <View style={s.lotGrid}>
          {GEM_LOTS.map((lot, i) => {
            const perGem = (lot.price_usd / lot.gems).toFixed(2)
            const isBest = i === GEM_LOTS.length - 1
            const isLoading = loadingIdx === i
            return (
              <TouchableOpacity
                key={i}
                style={[s.lotCard, isBest && s.lotCardBest]}
                onPress={() => handleBuyGems(i)}
                disabled={loadingIdx !== null || loadingUnlimited}
                activeOpacity={0.8}
              >
                {isBest && (
                  <View style={s.lotBestBadge}>
                    <Text style={s.lotBestBadgeText}>{t.popularBadge}</Text>
                  </View>
                )}
                <Text style={[s.lotGems, isBest && { color: colors.gold }]}>{lot.gems}</Text>
                <Text style={s.lotGemsLabel}>💎 gems</Text>
                <Text style={s.lotPrice}>${lot.price_usd}</Text>
                <Text style={s.lotPerGem}>${perGem}/gem</Text>
                {isLoading
                  ? <ActivityIndicator color={isBest ? colors.gold : colors.muted} size="small" style={{ marginTop: 12 }} />
                  : <Text style={[s.lotBuyBtn, isBest && s.lotBuyBtnBest]}>{t.buyGemsBtn} →</Text>
                }
              </TouchableOpacity>
            )
          })}
        </View>

        {/* ── Earn Free Credits ── */}
        <View style={s.earnSection}>
          <Text style={s.earnTitle}>🪙 Gagnez des crédits gratuitement</Text>
          <Text style={s.earnDesc}>
            Activez le mode <Text style={{ color: '#E0B86A', fontWeight: '700' }}>réseau P2P</Text> dans votre profil.
            Votre téléphone contribue au réseau de calcul (uniquement en WiFi) et vous gagnez des crédits à dépenser
            pour débloquer podcasts et contenus premium — sans rien payer.
          </Text>
          <TouchableOpacity
            style={s.earnBtn}
            onPress={() => router.push('/p2p-stats' as any)}
            activeOpacity={0.85}
          >
            <Text style={s.earnBtnText}>Voir mes contributions P2P →</Text>
          </TouchableOpacity>
        </View>

        <Text style={s.legal}>Paiement sécurisé via Stripe · Google Pay · Apple Pay</Text>
        <Text style={s.legal2}>Les gems sont non-remboursables après utilisation.</Text>
        <TouchableOpacity onPress={() => Linking.openURL('https://marcusvance.com/terms')} activeOpacity={0.7} style={s.cgvLink}>
          <Text style={s.cgvText}>{t.termsTitle ?? 'Conditions générales de vente'} →</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 48 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 16, paddingBottom: 24 },
  backBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  backText: { color: colors.fg, fontSize: 18, lineHeight: 22 },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 4, color: colors.dim },
  balanceText: { fontSize: 13, color: colors.gold2, fontWeight: '700', marginTop: 2 },

  // Already unlimited
  activatedCard: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    backgroundColor: 'rgba(74,222,128,0.06)',
    borderWidth: 1, borderColor: 'rgba(74,222,128,0.25)',
    borderRadius: 20, padding: 20, marginBottom: 32,
  },
  activatedIcon: { fontSize: 32 },
  activatedTitle: { fontSize: 16, fontWeight: '800', color: '#4ADE80' },
  activatedSub: { fontSize: 13, color: colors.muted, marginTop: 2 },

  // Unlimited card
  unlimitedCard: {
    backgroundColor: 'rgba(196,150,58,0.06)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)',
    borderRadius: 20, padding: 24, marginBottom: 32, position: 'relative',
  },
  unlimitedBadge: {
    position: 'absolute', top: -12, left: 20,
    backgroundColor: colors.gold, borderRadius: 100,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  unlimitedBadgeText: { color: colors.bg, fontSize: 9, fontWeight: '800', letterSpacing: 2, fontFamily: 'Courier New' },
  unlimitedIcon: { fontSize: 36, marginBottom: 8, marginTop: 8 },
  unlimitedTitle: { fontSize: 24, fontWeight: '900', color: colors.fg, letterSpacing: -0.6, marginBottom: 4 },
  unlimitedSub: { fontSize: 14, color: colors.muted, marginBottom: 20, lineHeight: 20 },
  featureList: { gap: 10, marginBottom: 20 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold, flexShrink: 0 },
  featureText: { fontSize: 13, color: colors.fg2, flex: 1 },
  unlimitedPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 16 },
  unlimitedPrice: { fontSize: 42, fontWeight: '900', color: colors.gold, letterSpacing: -2 },
  unlimitedPeriod: { fontSize: 13, color: colors.muted },
  unlimitedBtn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 15, alignItems: 'center' },
  unlimitedBtnText: { color: colors.bg, fontWeight: '800', fontSize: 15 },
  btnOff: { opacity: 0.45 },

  // Gems section header
  section: { marginBottom: 16 },
  sectionLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 6 },
  sectionDesc: { fontSize: 14, color: colors.fg2, marginBottom: 12, lineHeight: 20 },
  costRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  costBadge: {
    backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border,
    borderRadius: 100, paddingHorizontal: 12, paddingVertical: 6,
  },
  costBadgeText: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted },

  // Lot grid
  lotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 28 },
  lotCard: {
    width: '47.5%', backgroundColor: colors.bg1,
    borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, padding: 16, gap: 2, position: 'relative',
  },
  lotCardBest: {
    borderColor: 'rgba(196,150,58,0.4)',
    backgroundColor: 'rgba(196,150,58,0.05)',
  },
  lotBestBadge: {
    position: 'absolute', top: -10, right: 10,
    backgroundColor: colors.gold2, borderRadius: 100,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  lotBestBadgeText: { fontFamily: 'Courier New', fontSize: 8, fontWeight: '800', color: colors.bg, letterSpacing: 1 },
  lotGems: { fontSize: 34, fontWeight: '900', color: colors.fg, letterSpacing: -1, marginTop: 4 },
  lotGemsLabel: { fontSize: 12, color: colors.gold2, marginBottom: 10 },
  lotPrice: { fontSize: 22, fontWeight: '800', color: colors.fg },
  lotPerGem: { fontSize: 10, color: colors.dim, fontFamily: 'Courier New' },
  lotBuyBtn: { marginTop: 14, color: colors.muted, fontWeight: '700', fontSize: 13 },
  lotBuyBtnBest: { color: colors.gold2 },

  legal: { fontSize: 11, color: colors.dim, textAlign: 'center', lineHeight: 18 },
  legal2: { fontSize: 10, color: colors.dim, textAlign: 'center', marginTop: 2, opacity: 0.6 },
  cgvLink: { alignItems: 'center', marginTop: 12, paddingVertical: 4 },
  cgvText: { fontSize: 11, color: colors.gold2, textDecorationLine: 'underline' },

  earnSection: {
    backgroundColor: 'rgba(196,150,58,0.06)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)',
    borderRadius: 16, padding: 20, marginBottom: 28, gap: 12,
  },
  earnTitle: { fontSize: 16, fontWeight: '800', color: colors.fg, letterSpacing: -0.3 },
  earnDesc:  { fontSize: 13, color: colors.muted, lineHeight: 20 },
  earnBtn: {
    backgroundColor: 'rgba(196,150,58,0.1)',
    borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)',
    borderRadius: 100, paddingVertical: 12, alignItems: 'center',
  },
  earnBtnText: { fontSize: 13, fontWeight: '700', color: colors.gold2 },
})
