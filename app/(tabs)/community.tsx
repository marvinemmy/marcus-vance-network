import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  ActivityIndicator, RefreshControl, ScrollView, KeyboardAvoidingView,
  Platform, Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { palette, fontFamily, fontSize } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import { api, db, communityApi, COMMUNITY_SALONS, type CommunityMessage, type CommunitySalon } from '../../lib/api-client'
import EmptyState from '../../components/EmptyState'
import Icon from '../../lib/Icon'

const MAX_LEN = 500

// Chaque salon → clés i18n (label court + description). Les clés salon* existent déjà
// dans i18n.ts (traduites dans les 14 langues).
const SALON_META: Record<CommunitySalon, { labelKey: string; descKey: string }> = {
  general:   { labelKey: 'salonGeneral',   descKey: 'salonGeneralDesc' },
  marketing: { labelKey: 'salonMarketing', descKey: 'salonMarketingDesc' },
  business:  { labelKey: 'salonBusiness',  descKey: 'salonBusinessDesc' },
  victoires: { labelKey: 'salonVictoires', descKey: 'salonVictoiresDesc' },
  outils:    { labelKey: 'salonOutils',    descKey: 'salonOutilsDesc' },
  annonces:  { labelKey: 'salonAnnonces',  descKey: 'salonAnnoncesDesc' },
}

// Author string reproduit à l'identique la logique serveur
// (`f"{first} {last[0]}." if last else first`) pour repérer MES messages côté client.
// Le serveur reste l'autorité (403 sur edit/delete d'autrui) ; ceci ne fait qu'afficher
// les actions sur les messages que je peux effectivement modifier.
function computeAuthor(first?: string | null, last?: string | null): string {
  const f = (first || 'Membre').trim()
  const l = (last || '').trim()
  return l ? `${f} ${l[0]}.` : f
}

export default function CommunityScreen() {
  const { t } = useLang()
  const tt = t as any

  const [salon, setSalon] = useState<CommunitySalon>('general')
  const [messages, setMessages] = useState<CommunityMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(false)
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [myAuthor, setMyAuthor] = useState<string>('')
  const [myUserId, setMyUserId] = useState<string>('')

  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const listRef = useRef<FlatList<CommunityMessage>>(null)
  // Quand on ouvre/charge un salon, on veut afficher les messages RÉCENTS (bas de liste).
  // Ce drapeau déclenche un scrollToEnd au 1er rendu du contenu, puis se désarme.
  const pendingScrollRef = useRef(false)

  // Session + identité (pour repérer mes messages)
  useEffect(() => {
    let active = true
    db.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return
      if (!user) { setAuthed(false); return }
      setAuthed(true)
      setMyUserId(user.id)
      try {
        const profile = await api('/api/profile')
        if (active) setMyAuthor(computeAuthor(profile?.first_name, profile?.last_name))
      } catch { /* pas grave : les messages restent visibles, sans actions edit/delete */ }
    }).catch(() => { if (active) setAuthed(false) })
    return () => { active = false }
  }, [])

  const load = useCallback(async (which: CommunitySalon) => {
    setError(false)
    try {
      const rows = await communityApi.getMessages(which)
      setMessages(rows)
    } catch {
      setError(true)
      setMessages([])
    }
  }, [])

  // Chargement initial + à chaque changement de salon
  useEffect(() => {
    if (authed !== true) return
    setLoading(true)
    pendingScrollRef.current = true   // ouverture d'un salon → scroll vers le bas au rendu
    load(salon).finally(() => setLoading(false))
  }, [salon, authed, load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load(salon)
    setRefreshing(false)
  }, [salon, load])

  const scrollToEnd = useCallback(() => {
    setTimeout(() => { try { listRef.current?.scrollToEnd({ animated: true }) } catch {} }, 120)
  }, [])

  // ── Actions ──────────────────────────────────────────────────────────────────

  const onSend = useCallback(async () => {
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    try {
      if (editingId) {
        await communityApi.editMessage(editingId, content)
        setMessages(prev => prev.map(m => (m.id === editingId ? { ...m, content } : m)))
        setEditingId(null)
      } else {
        await communityApi.postMessage(salon, content)
        setDraft('')
        await load(salon)
        scrollToEnd()
      }
      setDraft('')
    } catch (e: any) {
      Alert.alert(t.error, e?.message || t.loadErrorSub)
    } finally {
      setSending(false)
    }
  }, [draft, sending, editingId, salon, load, scrollToEnd, t])

  const onToggleLike = useCallback(async (msg: CommunityMessage) => {
    // Optimiste : on inverse d'abord, on réconcilie avec la réponse serveur.
    setMessages(prev => prev.map(m =>
      m.id === msg.id
        ? { ...m, liked: !m.liked, likes: Math.max(0, (m.likes || 0) + (m.liked ? -1 : 1)) }
        : m
    ))
    try {
      const res = await communityApi.likeMessage(msg.id)
      setMessages(prev => prev.map(m =>
        m.id === msg.id ? { ...m, liked: res.liked, likes: res.likes } : m
      ))
    } catch {
      // rollback
      setMessages(prev => prev.map(m =>
        m.id === msg.id
          ? { ...m, liked: msg.liked, likes: msg.likes }
          : m
      ))
    }
  }, [])

  const startEdit = useCallback((msg: CommunityMessage) => {
    setEditingId(msg.id)
    setDraft(msg.content)
  }, [])

  const cancelEdit = useCallback(() => {
    setEditingId(null)
    setDraft('')
  }, [])

  const confirmDelete = useCallback((msg: CommunityMessage) => {
    Alert.alert(
      tt.communityDeleteTitle,
      tt.communityDeleteMsg,
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.delete,
          style: 'destructive',
          onPress: async () => {
            try {
              await communityApi.deleteMessage(msg.id)
              setMessages(prev => prev.filter(m => m.id !== msg.id))
              if (editingId === msg.id) cancelEdit()
            } catch (e: any) {
              Alert.alert(t.error, e?.message || t.loadErrorSub)
            }
          },
        },
      ],
    )
  }, [t, tt, editingId, cancelEdit])

  const onLongPressMine = useCallback((msg: CommunityMessage) => {
    Alert.alert(msg.author, undefined, [
      { text: t.edit, onPress: () => startEdit(msg) },
      { text: t.delete, style: 'destructive', onPress: () => confirmDelete(msg) },
      { text: t.cancel, style: 'cancel' },
    ])
  }, [t, startEdit, confirmDelete])

  // ── Rendu ────────────────────────────────────────────────────────────────────

  const renderMessage = useCallback(({ item }: { item: CommunityMessage }) => {
    // « Mes » messages détectés par user_id STABLE (renvoyé par le backend), pas par
    // nom d'affichage. Repli si le backend ne renvoie pas encore user_id/mine : on
    // n'autorise edit/delete QUE si l'auteur n'est pas le générique « Membre » (sinon
    // tous les « Membre » anonymes se verraient offrir edit/delete sur les msgs d'autrui).
    const hasUserId = typeof item.user_id === 'string' && item.user_id.length > 0
    const mine = typeof item.mine === 'boolean'
      ? item.mine
      : hasUserId
        ? item.user_id === myUserId
        : (!!myAuthor && item.author === myAuthor && !item.author.startsWith('Membre'))
    const pinned = item.is_pinned === 1 || item.is_pinned === true
    return (
      <TouchableOpacity
        activeOpacity={mine ? 0.7 : 1}
        onLongPress={mine ? () => onLongPressMine(item) : undefined}
        style={[s.msgRow, pinned && s.msgRowPinned]}
      >
        <View style={[s.avatar, { backgroundColor: (item.accent || palette.brand) + '22', borderColor: (item.accent || palette.brand) + '55' }]}>
          <Text style={[s.avatarText, { color: item.accent || palette.brand }]}>{item.initials || '?'}</Text>
        </View>
        <View style={s.msgBody}>
          <View style={s.msgHead}>
            <Text style={s.author} numberOfLines={1}>{item.author}</Text>
            {mine && (
              <View style={s.youBadge}><Text style={s.youBadgeText}>{tt.communityYou}</Text></View>
            )}
            {pinned && (
              <View style={s.pinBadge}><Text style={s.pinBadgeText}>📌 {tt.communityPinned}</Text></View>
            )}
            <Text style={s.time}>{relativeTime(item.created_at, t)}</Text>
          </View>
          <Text style={s.content}>{item.content}</Text>
          <View style={s.msgFooter}>
            <TouchableOpacity
              onPress={() => onToggleLike(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={s.likeBtn}
              accessibilityRole="button"
            >
              <Icon name={item.liked ? 'heart' : 'heartOutline'} size={16} color={item.liked ? palette.negative : palette.muted} />
              {item.likes > 0 && <Text style={[s.likeCount, item.liked && s.likeCountOn]}>{item.likes}</Text>}
            </TouchableOpacity>
            {mine && (
              <>
                <TouchableOpacity onPress={() => startEdit(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction}>
                  <Text style={s.inlineActionText}>{t.edit}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction}>
                  <Text style={[s.inlineActionText, { color: palette.negative }]}>{t.delete}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [myAuthor, myUserId, t, tt, onToggleLike, onLongPressMine, startEdit, confirmDelete])

  const SalonChips = (
    <View style={s.chipsWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chipsRow}
      >
        {COMMUNITY_SALONS.map(sl => {
          const active = sl === salon
          return (
            <TouchableOpacity
              key={sl}
              onPress={() => { if (sl !== salon) { setSalon(sl); cancelEdit() } }}
              style={[s.chip, active && s.chipActive]}
              activeOpacity={0.8}
            >
              <Text style={[s.chipText, active && s.chipTextActive]} numberOfLines={1}>
                {tt[SALON_META[sl].labelKey]}
              </Text>
            </TouchableOpacity>
          )
        })}
      </ScrollView>
    </View>
  )

  // ── États bloquants ──────────────────────────────────────────────────────────

  if (authed === false) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.topBar}><Text style={s.topBarTitle}>{t.communityTitle}</Text></View>
        <EmptyState icon="🔒" title={tt.communitySignInTitle} subtitle={tt.communitySignInSub} variant="locked" />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <Text style={s.topBarTitle}>{t.communityTitle}</Text>
        <Text style={s.topBarSub} numberOfLines={1}>{tt[SALON_META[salon].descKey]}</Text>
      </View>

      {SalonChips}

      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        {loading || authed === null ? (
          <MessagesSkeleton />
        ) : error ? (
          <ScrollView
            style={s.flex}
            contentContainerStyle={s.flexGrow}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
          >
            <EmptyState
              icon="⚠"
              title={t.loadErrorTitle}
              subtitle={t.loadErrorSub}
              actionLabel={t.retry}
              onAction={() => { setLoading(true); load(salon).finally(() => setLoading(false)) }}
              variant="empty"
            />
          </ScrollView>
        ) : messages.length === 0 ? (
          <ScrollView
            style={s.flex}
            contentContainerStyle={s.flexGrow}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
          >
            <EmptyState icon="💬" title={tt.communityEmptyTitle} subtitle={tt.communityEmptySub} variant="default" />
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            style={s.flex}
            data={messages}
            keyExtractor={m => m.id}
            renderItem={renderMessage}
            contentContainerStyle={s.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
            onContentSizeChange={() => {
              // Scroll vers le bas UNE fois à l'ouverture d'un salon (messages récents),
              // puis on rend la main à l'utilisateur.
              if (pendingScrollRef.current) {
                pendingScrollRef.current = false
                try { listRef.current?.scrollToEnd({ animated: false }) } catch {}
              }
            }}
          />
        )}

        {/* Zone de composition */}
        <View style={s.composer}>
          {editingId && (
            <View style={s.editBanner}>
              <Text style={s.editBannerText} numberOfLines={1}>{tt.communityEditTitle}</Text>
              <TouchableOpacity onPress={cancelEdit} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={s.editBannerCancel}>{t.cancel}</Text>
              </TouchableOpacity>
            </View>
          )}
          <View style={s.composerRow}>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={tt.communityComposePlaceholder}
              placeholderTextColor={palette.dim}
              multiline
              maxLength={MAX_LEN}
              editable={!sending}
            />
            <TouchableOpacity
              onPress={onSend}
              disabled={!draft.trim() || sending}
              style={[s.sendBtn, (!draft.trim() || sending) && s.sendBtnDisabled]}
              accessibilityRole="button"
              accessibilityLabel={editingId ? t.save : tt.communitySend}
            >
              {sending
                ? <ActivityIndicator color={palette.onBrand} size="small" />
                : <Text style={s.sendBtnText}>{editingId ? '✓' : '➤'}</Text>}
            </TouchableOpacity>
          </View>
          {draft.length > MAX_LEN - 80 && (
            <Text style={s.charCount}>{draft.length}/{MAX_LEN}</Text>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

// ── Skeleton de chargement ───────────────────────────────────────────────────────

function MessagesSkeleton() {
  return (
    <View style={s.listContent}>
      {[0, 1, 2, 3, 4].map(i => (
        <View key={i} style={s.msgRow}>
          <View style={[s.avatar, s.skelBlock]} />
          <View style={s.msgBody}>
            <View style={[s.skelLine, { width: '35%' }]} />
            <View style={[s.skelLine, { width: '85%', marginTop: 8 }]} />
            <View style={[s.skelLine, { width: '60%', marginTop: 6 }]} />
          </View>
        </View>
      ))}
    </View>
  )
}

// ── Temps relatif (réutilise les clés homeTime* existantes) ──────────────────────

function relativeTime(raw: string, t: any): string {
  if (!raw) return ''
  // SQLite datetime('now') → "2026-07-07 12:34:56" (UTC, sans fuseau) : on force UTC.
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z')
  const then = new Date(iso).getTime()
  if (isNaN(then)) return ''
  const diffMin = Math.max(0, Math.floor((Date.now() - then) / 60000))
  if (diffMin < 1) return t.homeJustNow
  if (diffMin < 60) return (t.homeTimeMinAgo || '{{n}} min').replace('{{n}}', String(diffMin))
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24) return (t.homeTimeHAgo || '{{n}}h').replace('{{n}}', String(diffH))
  const diffD = Math.floor(diffH / 24)
  return (t.homeTimeDaysAgo || '{{n}}j').replace('{{n}}', String(diffD))
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  flexGrow: { flexGrow: 1 },

  topBar: {
    paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  topBarTitle: { fontFamily: fontFamily.sansXBold, fontSize: 20, color: palette.fg, letterSpacing: -0.4 },
  topBarSub: { fontFamily: fontFamily.sans, fontSize: 12, color: palette.muted, marginTop: 2 },

  // Chips salons
  chipsWrap: { borderBottomWidth: 1, borderBottomColor: palette.border },
  chipsRow: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100,
    borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface1,
  },
  chipActive: { backgroundColor: palette.brandFaint, borderColor: palette.brand },
  chipText: { fontFamily: fontFamily.sansSemibold, fontSize: 13, color: palette.muted },
  chipTextActive: { color: palette.brandLight },

  // Liste
  listContent: { paddingVertical: 8, paddingHorizontal: 16 },
  msgRow: { flexDirection: 'row', gap: 12, paddingVertical: 12, paddingHorizontal: 4 },
  msgRowPinned: {
    backgroundColor: palette.brandGlow, borderRadius: 12,
    borderWidth: 1, borderColor: palette.brandFaint, paddingHorizontal: 10,
  },
  avatar: {
    width: 40, height: 40, borderRadius: 20, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontFamily: fontFamily.sansXBold, fontSize: 14 },
  msgBody: { flex: 1 },
  msgHead: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  author: { fontFamily: fontFamily.sansBold, fontSize: 14, color: palette.fg, maxWidth: '55%' },
  youBadge: {
    borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2,
    backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '55',
  },
  youBadgeText: { fontFamily: fontFamily.sansXBold, fontSize: fontSize.caption, lineHeight: 15, color: palette.brandLight, letterSpacing: 0.4 },
  pinBadge: {
    borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2,
    backgroundColor: palette.warningFaint,
  },
  pinBadgeText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.caption, lineHeight: 15, color: palette.warning, letterSpacing: 0.3 },
  time: { fontFamily: fontFamily.sans, fontSize: 11, color: palette.muted, marginLeft: 'auto' },
  content: { fontFamily: fontFamily.sans, fontSize: 14, color: palette.fg2, lineHeight: 20, marginTop: 3 },
  msgFooter: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8 },
  likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  likeCount: { fontFamily: fontFamily.sansSemibold, fontSize: 12, color: palette.muted },
  likeCountOn: { color: palette.negative },
  inlineAction: {},
  inlineActionText: { fontFamily: fontFamily.sansSemibold, fontSize: 12, color: palette.muted },

  // Composer
  composer: {
    borderTopWidth: 1, borderTopColor: palette.border,
    backgroundColor: palette.surface0, paddingHorizontal: 12,
    paddingTop: 8, paddingBottom: 10,
  },
  editBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 8, paddingVertical: 6, marginBottom: 6,
    borderRadius: 8, backgroundColor: palette.brandFaint,
  },
  editBannerText: { fontFamily: fontFamily.sansSemibold, fontSize: 12, color: palette.brandLight, flex: 1 },
  editBannerCancel: { fontFamily: fontFamily.sansSemibold, fontSize: 12, color: palette.muted, marginLeft: 12 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120,
    borderRadius: 22, borderWidth: 1, borderColor: palette.border,
    backgroundColor: palette.surface1, color: palette.fg,
    paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontSize: 14, fontFamily: fontFamily.sans,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: palette.surface3, opacity: 0.6 },
  sendBtnText: { fontFamily: fontFamily.sansBlack, fontSize: 18, color: palette.onBrand },
  charCount: { fontFamily: fontFamily.sans, fontSize: 11, color: palette.dim, textAlign: 'right', marginTop: 4, marginRight: 6 },

  // Skeleton
  skelBlock: { backgroundColor: palette.surface2, borderColor: 'transparent' },
  skelLine: { height: 12, borderRadius: 6, backgroundColor: palette.surface2 },
})
