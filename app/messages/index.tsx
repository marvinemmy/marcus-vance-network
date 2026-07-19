import { useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect } from 'expo-router'
import * as dm from '../../lib/dm'
import type { Conversation } from '../../lib/dm'
import { colors } from '../../lib/theme'
import { useLang } from '../../lib/LanguageContext'
import type { Lang } from '../../lib/i18n'

// Horodatage relatif léger : heure si aujourd'hui, sinon jour/mois.
function fmtWhen(ts: number, lang: Lang): string {
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  return sameDay
    ? d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(lang, { day: '2-digit', month: '2-digit' })
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  const a = parts[0][0] ?? ''
  const b = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : ''
  return (a + b).toUpperCase()
}

export default function MessagesListScreen() {
  const { lang } = useLang()
  const [convos, setConvos] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    // 1) Publier ma clé publique : sans elle je suis INJOIGNABLE (personne ne peut chiffrer
    //    à mon intention) — et rien à l'écran ne le disait.
    const ready = await dm.ensureMessagingEnabled()
    // 2) Le relais est éphémère : on tire les nouveaux colis, puis on relit le local.
    let syncMsg: string | null = null
    try {
      const res = await dm.sync()
      if (!res.ok) syncMsg = res.message ?? 'Synchronisation impossible.'
    } catch (e: any) {
      syncMsg = `Synchronisation impossible : ${String(e?.message ?? e)}`
    }
    setNotice(ready.ok ? syncMsg : (ready.message ?? null))
    const list = await dm.listConversations()
    setConvos(list)
    setLoading(false)
  }, [])

  useFocusEffect(useCallback(() => { load() }, [load]))

  const open = useCallback((c: Conversation) => {
    router.push({ pathname: '/messages/[peerId]', params: { peerId: c.peerId, name: c.name } })
  }, [])

  const renderItem = ({ item }: { item: Conversation }) => (
    <TouchableOpacity style={s.row} onPress={() => open(item)} activeOpacity={0.7}>
      <View style={s.avatar}>
        <Text style={s.avatarTxt}>{initials(item.name)}</Text>
      </View>
      <View style={s.mid}>
        <View style={s.lineTop}>
          <Text style={s.name} numberOfLines={1}>{item.name}</Text>
          <Text style={s.when}>{fmtWhen(item.lastTs, lang)}</Text>
        </View>
        <View style={s.lineBottom}>
          <Text style={[s.preview, item.unread > 0 && s.previewUnread]} numberOfLines={1}>
            {item.outgoing ? 'Vous : ' : ''}{item.lastText}
          </Text>
          {item.unread > 0 && (
            <View style={s.badge}>
              <Text style={s.badgeTxt}>{item.unread > 9 ? '9+' : item.unread}</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  )

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>←</Text>
        </TouchableOpacity>
        <Text style={s.topBarTitle}>Messages</Text>
        <View style={{ width: 24 }} />
      </View>

      {!!notice && <Text style={s.notice}>{notice}</Text>}

      {loading ? (
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
      ) : (
        <FlatList
          data={convos}
          keyExtractor={c => c.peerId}
          renderItem={renderItem}
          contentContainerStyle={convos.length ? { paddingVertical: 6 } : { flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={s.empty}>
              <Text style={s.emptyIcon}>💬</Text>
              <Text style={s.emptyText}>Aucune conversation pour l'instant.</Text>
              <Text style={s.emptyHint}>
                Ouvrez le profil d'un membre depuis la communauté pour lui écrire en privé.
              </Text>
              <Text style={s.emptyHint}>Vos messages restent sur votre téléphone.</Text>
            </View>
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
  back: { color: colors.gold2, fontSize: 20, width: 24 },
  topBarTitle: { fontSize: 15, fontWeight: '700', color: colors.fg, flex: 1, textAlign: 'center', marginHorizontal: 8 },
  notice: { color: colors.error, fontSize: 12, textAlign: 'center', paddingHorizontal: 20, paddingTop: 10 },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 18, paddingVertical: 12,
  },
  avatar: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: colors.bg2, borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarTxt: { color: colors.gold2, fontSize: 16, fontWeight: '800' },
  mid: { flex: 1, gap: 3 },
  lineTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.fg },
  when: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim },
  lineBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  preview: { flex: 1, fontSize: 13, color: colors.muted },
  previewUnread: { color: colors.fg, fontWeight: '600' },
  badge: {
    minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6,
    backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center',
  },
  badgeTxt: { color: colors.bg, fontSize: 11, fontWeight: '800' },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 40 },
  emptyIcon: { fontSize: 44 },
  emptyText: { fontSize: 15, color: colors.fg, textAlign: 'center', fontWeight: '700' },
  emptyHint: { fontSize: 12, color: colors.dim, textAlign: 'center', lineHeight: 18 },
})
