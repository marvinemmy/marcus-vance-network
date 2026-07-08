import { useEffect, useState, useCallback } from 'react'
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Image,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import EmptyState from '../../components/EmptyState'

const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2,
  muted: palette.muted, dim: palette.dim, gold: palette.brand, gold2: palette.brandLight,
}

type Ev = {
  id: string
  title: string
  description: string | null
  location: string | null
  starts_at: string | null
  image_url: string | null
  capacity: number | null
  status: string
}

export default function EventsScreen() {
  const { t } = useLang()
  const [items, setItems] = useState<Ev[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [joining, setJoining] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api('/api/events')
      setItems(Array.isArray(r) ? r : [])
    } catch {
      setItems([])
    }
  }, [])

  useEffect(() => { load().finally(() => setLoading(false)) }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const notifyMe = useCallback(async (event = '') => {
    if (joining) return
    setJoining(true)
    Haptics.selectionAsync()
    try {
      await api('/api/events/waitlist', { method: 'POST', body: JSON.stringify({ event }) })
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      Alert.alert('✅', t.eventsJoined)
    } catch {
      Alert.alert('⚠️', t.errUnknown)
    }
    setJoining(false)
  }, [joining, t])

  const fmtDate = (iso: string | null) => {
    if (!iso) return ''
    const d = new Date(iso)
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString()
  }

  const renderItem = ({ item }: { item: Ev }) => (
    <View style={s.card}>
      {item.image_url ? (
        <Image source={{ uri: item.image_url }} style={s.cardImg} resizeMode="cover" />
      ) : null}
      <View style={s.cardBody}>
        {(() => {
          const dateStr = fmtDate(item.starts_at)
          const locStr = item.location?.trim() || ''
          if (!dateStr && !locStr) return null
          return (
            <View style={s.metaRow}>
              {!!dateStr && <Text style={s.date}>{dateStr}</Text>}
              {!!locStr && <Text style={s.loc}>{dateStr ? `· ${locStr}` : locStr}</Text>}
            </View>
          )
        })()}
        <Text style={s.cardTitle}>{item.title}</Text>
        {item.description ? <Text style={s.cardDesc} numberOfLines={3}>{item.description}</Text> : null}
        <TouchableOpacity style={s.notifyBtn} onPress={() => notifyMe(item.title)} disabled={joining} activeOpacity={0.85}>
          <Text style={s.notifyBtnText}>{t.eventsNotify}</Text>
        </TouchableOpacity>
      </View>
    </View>
  )

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.header}>
        {/* Le bandeau « LIVE » ne s'affiche QUE s'il y a réellement des événements.
            La table events n'est jamais seedée → afficher « LIVE » en permanence était
            mensonger. Sans événement, on tombe sur l'empty state honnête ci-dessous. */}
        {items.length > 0 && <Text style={s.eyebrow}>{t.eventsLive}</Text>}
        <Text style={s.title}>{t.eventsTitle}</Text>
      </View>
      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.gold} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          renderItem={renderItem}
          contentContainerStyle={items.length === 0 ? s.emptyWrap : { padding: sp[5], paddingBottom: 40, gap: sp[4] }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          ListEmptyComponent={
            <EmptyState
              icon="📅"
              title={t.eventsTitle}
              subtitle={t.eventsEmpty}
              variant="empty"
              actionLabel={t.eventsNotify}
              onAction={() => notifyMe('')}
            />
          }
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: sp[6], paddingTop: sp[6], paddingBottom: sp[3], borderBottomWidth: 1, borderBottomColor: colors.border },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: 11, letterSpacing: 3, color: colors.muted },
  title: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: colors.fg, marginTop: 4, letterSpacing: -0.5 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyWrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: sp[6] },
  empty: { alignItems: 'center', gap: sp[3] },
  emptyIcon: { fontSize: 40 },
  emptyText: { color: colors.muted, fontSize: fontSize.md, textAlign: 'center' },
  card: { backgroundColor: colors.bg1, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  cardImg: { width: '100%', height: 150 },
  cardBody: { padding: sp[4], gap: sp[2] },
  metaRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  date: { fontFamily: fontFamily.mono, fontSize: 12, color: colors.gold2 },
  loc: { fontSize: 12, color: colors.muted },
  cardTitle: { fontSize: fontSize.h4, fontWeight: '800', color: colors.fg },
  cardDesc: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 20 },
  notifyBtn: { marginTop: sp[2], backgroundColor: colors.gold, borderRadius: radius.full, paddingVertical: 12, alignItems: 'center' },
  notifyBtnText: { color: palette.onBrand, fontWeight: '800', fontSize: fontSize.sm },
})
