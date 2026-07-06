import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  ActivityIndicator, RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { inboxApi, type InboxMessage } from '../lib/api-client'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'
import type { Lang } from '../lib/i18n'
import EmptyState from '../components/EmptyState'

function fmtDate(iso: string, lang: Lang): string {
  const d = new Date(iso)
  return d.toLocaleDateString(lang, {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

export default function InboxScreen() {
  const { t, lang } = useLang()
  const [messages, setMessages] = useState<InboxMessage[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const { messages, unread } = await inboxApi.list()
      setMessages(messages)
      setUnread(unread)
      setError(false)
    } catch {
      setError(true)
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

  const markAllRead = useCallback(async () => {
    if (unread === 0) return
    Haptics.selectionAsync()
    // Optimistic update
    const now = new Date().toISOString()
    setMessages(prev => prev.map(m => m.read_at ? m : { ...m, read_at: now }))
    setUnread(0)
    await inboxApi.markRead()
  }, [unread])

  const onPressMessage = useCallback(async (item: InboxMessage) => {
    Haptics.selectionAsync()
    // Toggle expansion to reveal/hide full body
    setExpandedId(prev => prev === item.id ? null : item.id)
    if (item.read_at) return
    setMessages(prev => prev.map(m => m.id === item.id ? { ...m, read_at: new Date().toISOString() } : m))
    setUnread(u => Math.max(0, u - 1))
    await inboxApi.markRead(item.id)
  }, [])

  const renderItem = ({ item }: { item: InboxMessage }) => {
    const isUnread = !item.read_at
    const isExpanded = expandedId === item.id
    return (
      <TouchableOpacity
        style={[s.row, isUnread && s.rowUnread]}
        onPress={() => onPressMessage(item)}
        activeOpacity={0.7}
      >
        <View style={s.rowDotWrap}>
          {isUnread && <View style={s.dot} />}
        </View>
        <View style={s.rowInfo}>
          <Text style={[s.rowTitle, isUnread && s.rowTitleUnread]} numberOfLines={isExpanded ? undefined : 1}>{item.title}</Text>
          {!!item.body && (
            <Text
              style={s.rowBody}
              numberOfLines={isExpanded ? undefined : 3}
              selectable={isExpanded}
            >
              {item.body}
            </Text>
          )}
          <Text style={s.rowDate}>{fmtDate(item.created_at, lang)}</Text>
        </View>
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.topBarTitle}>{t.inboxTitle.toUpperCase()}</Text>
        {unread > 0 ? (
          <TouchableOpacity onPress={markAllRead} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={s.markAll}>{t.inboxMarkAllRead}</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ width: 60 }} />
        )}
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
          data={messages}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          extraData={expandedId}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />
          }
          contentContainerStyle={{ paddingBottom: 60 }}
          ListEmptyComponent={
            <EmptyState
              icon="📬"
              title={t.inboxEmptyTitle}
              subtitle={t.inboxEmptySub}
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
  markAll: { color: colors.gold2, fontSize: 13, width: 60, textAlign: 'right' },

  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  rowUnread: { backgroundColor: 'rgba(196,150,58,0.06)' },
  rowDotWrap: { width: 10, paddingTop: 6, alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold2 },
  rowInfo: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: colors.fg },
  rowTitleUnread: { fontWeight: '800' },
  rowBody: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  rowDate: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.3, marginTop: 2 },

  empty: { alignItems: 'center', paddingVertical: 60, gap: 10, paddingHorizontal: 40 },
  emptyIcon: { fontSize: 48 },
  emptyText: { fontSize: 14, color: colors.muted, textAlign: 'center', fontWeight: '600' },
  emptyHint: { fontSize: 12, color: colors.dim, textAlign: 'center', lineHeight: 18 },
})
