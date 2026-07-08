import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  ActivityIndicator, RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { api } from '../lib/api-client'
import { colors, palette } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'
import type { Lang, T } from '../lib/i18n'
import EmptyState from '../components/EmptyState'
import Icon, { type IconName } from '../lib/Icon'

type TxEntry = {
  id: string
  type: 'gem' | 'p2p'
  delta: number
  reason: string
  item_id: string | null
  created_at: string
}

function reasonLabel(reason: string, t: T): string {
  const map: Record<string, string> = {
    purchase: t.txReasonPurchase,
    gems_purchase: t.txReasonGemsPurchase,
    unlock_course: t.txReasonUnlockCourse,
    unlock_podcast: t.txReasonUnlockPodcast,
    p2p_contribution: t.txReasonP2PContribution,
    p2p_earn: t.txReasonP2PEarn,
    refund: t.txReasonRefund,
    bonus: t.txReasonBonus,
    admin: t.txReasonAdmin,
  }
  return map[reason] ?? reason
}

function fmtDate(iso: string, lang: Lang): string {
  const d = new Date(iso)
  return d.toLocaleDateString(lang, {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export default function CreditsHistoryScreen() {
  const { t, lang } = useLang()
  const [entries, setEntries] = useState<TxEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [balance, setBalance] = useState(0)
  const [gems, setGems] = useState(0)

  const load = useCallback(async () => {
    const [creditsRes, histRes] = await Promise.allSettled([
      api('/api/credits'),
      api('/api/credits/history'),
    ])
    if (creditsRes.status === 'rejected' && histRes.status === 'rejected') {
      setError(true)
      return
    }
    setError(false)
    if (creditsRes.status === 'fulfilled' && creditsRes.value) {
      setBalance(creditsRes.value.balance ?? 0)
    }
    if (histRes.status === 'fulfilled' && histRes.value) {
      const h = histRes.value
      setGems(h.gems_balance ?? 0)
      setEntries(h.entries ?? [])
    }
  }, [])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const reload = useCallback(() => {
    setLoading(true)
    load().finally(() => setLoading(false))
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const renderItem = ({ item }: { item: TxEntry }) => {
    const positive = item.delta > 0
    const label = reasonLabel(item.reason, t)
    const isGem = item.type === 'gem'
    const curIcon: IconName = isGem ? 'gems' : 'credits'
    // Gems vs crédits : deux nuances d'OR (identité stricte or/noir), pas de violet.
    // Gems = or clair (brandSubtle), crédits = or vif (brandLight) → restent distinguables.
    const curColor = isGem ? palette.brandSubtle : palette.brandLight
    const color = positive ? '#4ADE80' : '#F87171'

    return (
      <View style={s.row}>
        <View style={s.rowLeft}>
          <View style={s.rowIcon}><Icon name={curIcon} size={20} color={curColor} /></View>
          <View style={s.rowInfo}>
            <Text style={s.rowLabel} numberOfLines={1}>{label}</Text>
            {item.item_id && (
              <Text style={s.rowItem} numberOfLines={1}>{item.item_id}</Text>
            )}
            <Text style={s.rowDate}>{fmtDate(item.created_at, lang)}</Text>
          </View>
        </View>
        <View style={s.rowDeltaWrap}>
          <Text style={[s.rowDelta, { color }]}>{positive ? '+' : ''}{item.delta}</Text>
          <Icon name={curIcon} size={14} color={curColor} />
        </View>
      </View>
    )
  }

  const ListHeader = (
    <View style={s.header}>
      <View style={s.balanceRow}>
        <View style={s.balanceCard}>
          <Text style={s.balanceLabel}>{t.txP2PCredits.toUpperCase()}</Text>
          <View style={s.balanceValueRow}>
            <Icon name="credits" size={20} color={colors.gold2} />
            <Text style={s.balanceValue}>{balance}</Text>
          </View>
        </View>
        <View style={[s.balanceCard, { borderColor: palette.brand + '4D' }]}>
          <Text style={s.balanceLabel}>GEMS</Text>
          <View style={s.balanceValueRow}>
            <Icon name="gems" size={20} color={palette.brandSubtle} />
            <Text style={[s.balanceValue, { color: palette.brandSubtle }]}>{gems}</Text>
          </View>
        </View>
      </View>
      {entries.length > 0 && (
        <Text style={s.sectionTitle}>{t.txHistoryCount.replace('{{n}}', String(entries.length)).toUpperCase()}</Text>
      )}
    </View>
  )

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.topBarTitle}>{t.txHistoryTitle.toUpperCase()}</Text>
        <View style={{ width: 60 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
      ) : error ? (
        <EmptyState
          icon="⚠️"
          title={t.loadErrorTitle}
          subtitle={t.loadErrorSub}
          actionLabel={t.retry}
          onAction={reload}
          variant="empty"
        />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={ListHeader}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />
          }
          contentContainerStyle={{ paddingBottom: 60 }}
          ListEmptyComponent={
            <EmptyState
              icon="💳"
              title={t.txEmptyTitle}
              subtitle={t.txEmptySub}
              variant="empty"
            />
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  back: { color: colors.gold2, fontSize: 14, width: 60 },
  topBarTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.fg },

  header: { padding: 20, gap: 16 },
  balanceRow: { flexDirection: 'row', gap: 10 },
  balanceCard: {
    flex: 1, backgroundColor: colors.bg1, borderWidth: 1,
    borderColor: 'rgba(196,150,58,0.25)', borderRadius: 12, padding: 14, gap: 4,
  },
  balanceLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  balanceValue: { fontSize: 22, fontWeight: '900', color: colors.gold2, letterSpacing: -0.5 },
  sectionTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },

  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  rowIcon: { width: 28, alignItems: 'center' },
  rowInfo: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 14, fontWeight: '600', color: colors.fg },
  rowItem: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.5 },
  rowDate: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.3 },
  rowDeltaWrap: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 12 },
  rowDelta: { fontSize: 15, fontWeight: '800', fontFamily: 'Courier New' },
  balanceValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  empty: { alignItems: 'center', paddingVertical: 60, gap: 10, paddingHorizontal: 40 },
  emptyIcon: { fontSize: 48 },
  emptyText: { fontSize: 14, color: colors.muted, textAlign: 'center', fontWeight: '600' },
  emptyHint: { fontSize: 12, color: colors.dim, textAlign: 'center', lineHeight: 18 },
})
