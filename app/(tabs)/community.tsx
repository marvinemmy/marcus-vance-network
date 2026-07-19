import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  ActivityIndicator, RefreshControl, ScrollView, KeyboardAvoidingView,
  Platform, Alert, Image,
} from 'react-native'
import { router } from 'expo-router'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { palette, fontFamily, fontSize } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import {
  api, db, communityApi, COMMUNITY_SALONS, COMMUNITY_COUNTRIES,
  countrySalonId, countryCodeFromProfile,
  type CommunityMessage, type CommunitySalon, type CommunityCountryCode, type CommunityRank,
  type CommunityStarter as CommunityStarterData,
} from '../../lib/api-client'
import EmptyState from '../../components/EmptyState'
import CommunityStarter from '../../components/CommunityStarter'
import Icon from '../../lib/Icon'
import { useKeyboardHeight } from '../../lib/useKeyboardHeight'

const MAX_LEN = 500

// Chaque salon → clés i18n (label court + description). Les clés salon* existent déjà
// dans i18n.ts (traduites dans toutes les langues).
const SALON_META: Record<CommunitySalon, { labelKey: string; descKey: string }> = {
  general:   { labelKey: 'salonGeneral',   descKey: 'salonGeneralDesc' },
  marketing: { labelKey: 'salonMarketing', descKey: 'salonMarketingDesc' },
  business:  { labelKey: 'salonBusiness',  descKey: 'salonBusinessDesc' },
  victoires: { labelKey: 'salonVictoires', descKey: 'salonVictoiresDesc' },
  outils:    { labelKey: 'salonOutils',    descKey: 'salonOutilsDesc' },
  annonces:  { labelKey: 'salonAnnonces',  descKey: 'salonAnnoncesDesc' },
}

// Médaillons de niveau — 5 images premium (or/noir : pousse bronze → couronne or).
// require() STATIQUE par niveau (Metro exige des chemins littéraux).
const LEVEL_BADGES: Record<number, any> = {
  1: require('../../assets/levels/lvl_1_nouveau.jpg'),
  2: require('../../assets/levels/lvl_2_membre.jpg'),
  3: require('../../assets/levels/lvl_3_contributeur.jpg'),
  4: require('../../assets/levels/lvl_4_mentor.jpg'),
  5: require('../../assets/levels/lvl_5_vip.jpg'),
}
const levelBadge = (lvl?: number) => LEVEL_BADGES[Math.min(5, Math.max(1, lvl || 1))]
const levelName = (tt: any, lvl: number) => tt[`rankLevel${Math.min(5, Math.max(1, lvl))}`]

// Author string reproduit à l'identique la logique serveur
// (`f"{first} {last[0]}." if last else first`) pour repérer MES messages côté client.
function computeAuthor(first?: string | null, last?: string | null): string {
  const f = (first || 'Member').trim()
  const l = (last || '').trim()
  return l ? `${f} ${l[0]}.` : f
}

type Dimension = 'themes' | 'countries'

export default function CommunityScreen() {
  const { t, lang } = useLang()
  const tt = t as any

  // Deux dimensions : salons THÉMATIQUES et salons PAYS. Chaque dimension garde sa
  // propre sélection courante ; le salon actif est dérivé de la dimension active.
  const [dimension, setDimension] = useState<Dimension>('themes')
  const [themeSalon, setThemeSalon] = useState<CommunitySalon>('general')
  const [countryCode, setCountryCode] = useState<CommunityCountryCode>('intl')

  const activeSalon = dimension === 'themes' ? themeSalon : countrySalonId(countryCode)

  const [messages, setMessages] = useState<CommunityMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(false)
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [myAuthor, setMyAuthor] = useState<string>('')
  const [myUserId, setMyUserId] = useState<string>('')
  const [rank, setRank] = useState<CommunityRank | null>(null)
  const [rankError, setRankError] = useState(false)

  // Amorce du salon (question du jour + membres présents + messages suggérés).
  // Chargée en parallèle des messages : elle ne sert que si le salon est vide, mais la
  // charger d'avance évite un « flash » entre la liste vide et l'amorce.
  const [starter, setStarter] = useState<CommunityStarterData | null>(null)

  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const kbHeight = useKeyboardHeight()
  const listRef = useRef<FlatList<CommunityMessage>>(null)
  const inputRef = useRef<TextInput>(null)
  const pendingScrollRef = useRef(false)

  const loadRank = useCallback(async () => {
    // La carte de rang est une fonctionnalité PRINCIPALE (progression = moteur de
    // rétention). Une panne ne doit JAMAIS être avalée en silence : on journalise et on
    // passe en état dégradé visible plutôt que de masquer la carte sans aucun signal.
    try {
      setRank(await communityApi.getRank())
      setRankError(false)
    } catch (e) {
      console.warn('[community] chargement du rang indisponible', e)
      setRankError(true)
    }
  }, [])

  // Session + identité (pour repérer mes messages + déduire mon salon pays par défaut)
  useEffect(() => {
    let active = true
    db.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return
      if (!user) { setAuthed(false); return }
      setAuthed(true)
      setMyUserId(user.id)
      try {
        const profile = await api('/api/profile')
        if (!active) return
        setMyAuthor(computeAuthor(profile?.first_name, profile?.last_name))
        // Salon pays par défaut = pays du profil s'il est reconnu, sinon International.
        setCountryCode(countryCodeFromProfile(profile?.country))
      } catch { /* pas grave : les messages restent visibles */ }
    }).catch(() => { if (active) setAuthed(false) })
    return () => { active = false }
  }, [])

  const load = useCallback(async (which: string) => {
    setError(false)
    try {
      // L'amorce est demandée en parallèle des messages : un aller-retour, pas deux.
      // `getStarter` ne jette jamais (null si le backend ne la sert pas) → une amorce
      // indisponible ne doit pas faire passer le salon en état d'erreur.
      const [rows, st] = await Promise.all([
        communityApi.getMessages(which),
        communityApi.getStarter(which, lang),
      ])
      setMessages(rows)
      setStarter(st)
    } catch {
      setError(true)
      setMessages([])
    }
  }, [lang])

  // Chargement initial + à chaque changement de salon actif
  useEffect(() => {
    if (authed !== true) return
    setLoading(true)
    setStarter(null)   // l'amorce du salon précédent ne doit pas s'afficher ici
    pendingScrollRef.current = true
    load(activeSalon).finally(() => setLoading(false))
  }, [activeSalon, authed, load])

  // Palier : chargé une fois connecté, rafraîchi au pull-to-refresh et après post.
  useEffect(() => { if (authed === true) loadRank() }, [authed, loadRank])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([load(activeSalon), loadRank()])
    setRefreshing(false)
  }, [activeSalon, load, loadRank])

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
        await communityApi.postMessage(activeSalon, content)
        setDraft('')
        await load(activeSalon)
        loadRank()   // poster fait progresser le palier
        scrollToEnd()
      }
      setDraft('')
    } catch (e: any) {
      Alert.alert(t.error, e?.message || t.loadErrorSub)
    } finally {
      setSending(false)
    }
  }, [draft, sending, editingId, activeSalon, load, loadRank, scrollToEnd, t])

  // Amorce → composer. On ne publie JAMAIS à la place de l'utilisateur : le message
  // suggéré atterrit dans la zone de saisie, il le relit, le modifie, puis l'envoie.
  const onPickMessage = useCallback((text: string) => {
    setEditingId(null)
    setDraft(text)
    setTimeout(() => { try { inputRef.current?.focus() } catch {} }, 60)
  }, [])

  const onToggleLike = useCallback(async (msg: CommunityMessage) => {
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
      setMessages(prev => prev.map(m =>
        m.id === msg.id ? { ...m, liked: msg.liked, likes: msg.likes } : m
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

  // Signaler le message d'un AUTRE membre (modération / T&C). On choisit un motif, puis on
  // envoie l'id + le contenu (le serveur ne conserve pas forcément une copie du message).
  const onReport = useCallback((msg: CommunityMessage) => {
    const send = async (reason: string) => {
      try {
        await communityApi.reportMessage(msg.id, reason, msg.content)
        Alert.alert(tt.reportThanksTitle, tt.reportThanksMsg)
      } catch (e: any) {
        Alert.alert(t.error, e?.message || t.loadErrorSub)
      }
    }
    Alert.alert(tt.reportTitle, tt.reportMsg, [
      { text: tt.reportSpam, onPress: () => send('spam') },
      { text: tt.reportInappropriate, onPress: () => send('inappropriate') },
      { text: tt.reportHarassment, onPress: () => send('harassment') },
      { text: t.cancel, style: 'cancel' },
    ])
  }, [t, tt])

  // Ouvre une conversation privée (chiffrée, stockée sur l'appareil) avec l'auteur d'un
  // message. Nécessite l'identité stable de l'auteur (user_id) — sinon on ne saurait pas
  // à qui adresser le colis chiffré.
  const onDirectMessage = useCallback((msg: CommunityMessage) => {
    if (!msg.user_id) return
    router.push({ pathname: '/messages/[peerId]', params: { peerId: msg.user_id, name: msg.author } })
  }, [])

  // ── Rendu ────────────────────────────────────────────────────────────────────

  const renderMessage = useCallback(({ item }: { item: CommunityMessage }) => {
    const hasUserId = typeof item.user_id === 'string' && item.user_id.length > 0
    const mine = typeof item.mine === 'boolean'
      ? item.mine
      : hasUserId
        ? item.user_id === myUserId
        : (!!myAuthor && item.author === myAuthor && !item.author.startsWith('Member') && !item.author.startsWith('Membre'))
    const pinned = item.is_pinned === 1 || item.is_pinned === true
    const lvl = Math.min(5, Math.max(1, item.author_level || 1))
    return (
      <TouchableOpacity
        activeOpacity={mine ? 0.7 : 1}
        onLongPress={mine ? () => onLongPressMine(item) : undefined}
        style={[s.msgRow, pinned && s.msgRowPinned]}
      >
        {/* Identité or/noir : avatar TOUJOURS doré (on ignore item.accent aléatoire du serveur
            qui donnait des ronds magenta/verts hors-marque). */}
        <View style={[s.avatar, { backgroundColor: palette.brand + '22', borderColor: palette.brand + '55' }]}>
          <Text style={[s.avatarText, { color: palette.brandLight }]}>{item.initials || '?'}</Text>
        </View>
        <View style={s.msgBody}>
          <View style={s.msgHead}>
            {/* Badge de palier de l'auteur (médaillon or/noir) à côté du nom */}
            <Image source={levelBadge(lvl)} style={s.authorBadge} accessibilityLabel={levelName(tt, lvl)} />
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
            {mine ? (
              <>
                <TouchableOpacity onPress={() => startEdit(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction}>
                  <Text style={s.inlineActionText}>{t.edit}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction}>
                  <Text style={[s.inlineActionText, { color: palette.negative }]}>{t.delete}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {!!item.user_id && (
                  <TouchableOpacity onPress={() => onDirectMessage(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction} accessibilityRole="button">
                    <Icon name="mail" size={13} />
                    <Text style={s.inlineActionText}>{tt.dmAction}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => onReport(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={s.inlineAction} accessibilityRole="button">
                  <Text style={s.inlineActionText}>{tt.reportAction}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </TouchableOpacity>
    )
  }, [myAuthor, myUserId, t, tt, onToggleLike, onLongPressMine, onDirectMessage, startEdit, confirmDelete])

  // Sélecteur de DIMENSION (Thématiques / Pays)
  const DimensionToggle = (
    <View style={s.dimWrap}>
      <View style={s.dimToggle}>
        {(['themes', 'countries'] as Dimension[]).map(d => {
          const active = d === dimension
          return (
            <TouchableOpacity
              key={d}
              onPress={() => { if (d !== dimension) { setDimension(d); cancelEdit() } }}
              style={[s.dimSeg, active && s.dimSegActive]}
              activeOpacity={0.85}
            >
              <Text style={[s.dimSegText, active && s.dimSegTextActive]}>
                {d === 'themes' ? tt.communityDimThemes : tt.communityDimCountries}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>
    </View>
  )

  // Chips du salon actif — thématiques OU pays selon la dimension
  const Chips = (
    <View style={s.chipsWrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow}>
        {dimension === 'themes'
          ? COMMUNITY_SALONS.map(sl => {
              const active = sl === themeSalon
              return (
                <TouchableOpacity
                  key={sl}
                  onPress={() => { if (sl !== themeSalon) { setThemeSalon(sl); cancelEdit() } }}
                  style={[s.chip, active && s.chipActive]}
                  activeOpacity={0.8}
                >
                  <Text style={[s.chipText, active && s.chipTextActive]}>
                    {tt[SALON_META[sl].labelKey]}
                  </Text>
                </TouchableOpacity>
              )
            })
          : COMMUNITY_COUNTRIES.map(c => {
              const active = c.code === countryCode
              return (
                <TouchableOpacity
                  key={c.code}
                  onPress={() => { if (c.code !== countryCode) { setCountryCode(c.code); cancelEdit() } }}
                  style={[s.chip, active && s.chipActive]}
                  activeOpacity={0.8}
                >
                  <Text style={[s.chipText, active && s.chipTextActive]}>
                    {`${c.flag} ${c.name}`}
                  </Text>
                </TouchableOpacity>
              )
            })}
      </ScrollView>
    </View>
  )

  // Carte « Ta progression » — badge, palier, barre vers le suivant, ce qu'il reste
  const RankCard = rank ? (() => {
    const nr = rank.next_requirements
    const parts: string[] = []
    if (nr) {
      if (nr.messages > 0) parts.push((tt.rankNeedMessages || '+{{n}}').replace('{{n}}', String(nr.messages)))
      if (nr.likes > 0)    parts.push((tt.rankNeedLikes || '+{{n}}').replace('{{n}}', String(nr.likes)))
      if (nr.profile_pct > 0) parts.push(tt.rankNeedProfile)
      if (nr.days > 0)     parts.push((tt.rankNeedDays || '+{{n}}').replace('{{n}}', String(nr.days)))
    }
    return (
      <View style={s.rankCard}>
        <Image source={levelBadge(rank.level)} style={s.rankBadge} />
        <View style={s.rankInfo}>
          <Text style={s.rankCardTitle}>{tt.rankCardTitle}</Text>
          <Text style={s.rankLevelName}>{levelName(tt, rank.level)}</Text>
          {nr ? (
            <>
              <View style={s.rankBarTrack}>
                <View style={[s.rankBarFill, { width: `${Math.max(3, Math.min(100, rank.progress_to_next_pct))}%` as any }]} />
              </View>
              <Text style={s.rankNextText} numberOfLines={2}>
                {tt.rankNextLabel} : {levelName(tt, nr.target_level)}
                {parts.length > 0 ? `  ·  ${tt.rankRemaining} ${parts.join(' · ')}` : ''}
              </Text>
            </>
          ) : (
            <Text style={s.rankMaxedText}>{tt.rankMaxed}</Text>
          )}
        </View>
      </View>
    )
  })() : (rankError ? (
    // État dégradé VISIBLE : la carte de rang n'a pas pu charger. On ne masque pas la
    // fonctionnalité en silence — on montre un repli discret + retry, et la panne a été
    // journalisée dans loadRank.
    <TouchableOpacity style={s.rankCard} onPress={loadRank} accessibilityRole="button">
      <View style={s.rankInfo}>
        <Text style={s.rankCardTitle}>{tt.rankCardTitle}</Text>
        <Text style={s.rankNextText}>{tt.rankUnavailable || 'Progression indisponible — appuyer pour réessayer'}</Text>
      </View>
    </TouchableOpacity>
  ) : null)

  // ── États bloquants ──────────────────────────────────────────────────────────

  if (authed === false) {
    return (
      <Screen>
        <ScreenHeader compact title={t.communityTitle} />
        <EmptyState icon="🔒" title={tt.communitySignInTitle} subtitle={tt.communitySignInSub} variant="locked" />
      </Screen>
    )
  }

  return (
    <Screen>
      <ScreenHeader
        compact
        title={t.communityTitle}
        subtitle={dimension === 'themes' ? tt[SALON_META[themeSalon].descKey] : tt.communityCountryHint}
        right={
          <TouchableOpacity
            onPress={() => router.push('/messages' as any)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Messages privés"
          >
            <Icon name="chat" size={22} color={palette.brandLight} />
          </TouchableOpacity>
        }
      />

      {DimensionToggle}
      {Chips}

      <KeyboardAvoidingView
        style={s.flex}
        // Android : 'height' (PAS undefined). En edge-to-edge (Android 15) le
        // windowSoftInputMode=adjustResize ne redimensionne plus la fenêtre → sans behavior,
        // le clavier recouvrait le composer pendant la saisie (signalé par Marvin 18/07).
        // 'height' = le même comportement que les écrans qui marchent (login/signup/ai/profile).
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        {RankCard}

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
              onAction={() => { setLoading(true); load(activeSalon).finally(() => setLoading(false)) }}
              variant="empty"
            />
          </ScrollView>
        ) : messages.length === 0 ? (
          // Salon vide : une AMORCE, pas une liste vide. Repli sur l'état vide générique
          // si le backend ne sert pas encore /community/starter (pas de régression).
          starter ? (
            <CommunityStarter
              starter={starter}
              onPickMessage={onPickMessage}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
            />
          ) : (
            <ScrollView
              style={s.flex}
              contentContainerStyle={s.flexGrow}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.brand} />}
            >
              <EmptyState icon="💬" title={tt.communityEmptyTitle} subtitle={tt.communityEmptySub} variant="default" />
            </ScrollView>
          )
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
              if (pendingScrollRef.current) {
                pendingScrollRef.current = false
                try { listRef.current?.scrollToEnd({ animated: false }) } catch {}
              }
            }}
          />
        )}

        {/* Zone de composition */}
        {/* `paddingBottom` = hauteur RÉELLE du clavier (cf. lib/useKeyboardHeight).
            MESURÉ sur appareil : la fenêtre ne se redimensionne pas à l'ouverture du clavier,
            donc KeyboardAvoidingView ne recevait aucun signal et le composer restait DESSOUS
            (champ à y1282, clavier dès y≈1040). On compense donc nous-mêmes. */}
        <View style={[s.composer, { paddingBottom: 10 + kbHeight }]}>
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
              ref={inputRef}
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
    </Screen>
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
  flex: { flex: 1 },
  flexGrow: { flexGrow: 1 },

  // Sélecteur de dimension (segmented control)
  dimWrap: { paddingHorizontal: 16, paddingTop: 10 },
  dimToggle: {
    flexDirection: 'row', backgroundColor: palette.surface1, borderRadius: 100,
    borderWidth: 1, borderColor: palette.border, padding: 3,
  },
  dimSeg: { flex: 1, paddingVertical: 7, borderRadius: 100, alignItems: 'center' },
  dimSegActive: { backgroundColor: palette.brand },
  dimSegText: { fontFamily: fontFamily.sansBold, fontSize: 13, color: palette.muted, letterSpacing: 0.3 },
  dimSegTextActive: { color: palette.onBrand },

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

  // Carte progression
  rankCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginTop: 12, marginBottom: 2,
    padding: 12, borderRadius: 16,
    backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.brandFaint,
  },
  rankBadge: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: palette.brand + '66' },
  rankInfo: { flex: 1 },
  rankCardTitle: {
    fontFamily: fontFamily.mono, fontSize: 10, color: palette.muted,
    letterSpacing: 1, textTransform: 'uppercase',
  },
  rankLevelName: { fontFamily: fontFamily.sansXBold, fontSize: 16, color: palette.brandLight, marginTop: 1 },
  rankBarTrack: {
    height: 6, borderRadius: 3, backgroundColor: palette.surface3,
    marginTop: 7, overflow: 'hidden',
  },
  rankBarFill: { height: 6, borderRadius: 3, backgroundColor: palette.brand },
  rankNextText: { fontFamily: fontFamily.sans, fontSize: 11, color: palette.muted, marginTop: 6, lineHeight: 15 },
  rankMaxedText: { fontFamily: fontFamily.sansSemibold, fontSize: 12, color: palette.brand, marginTop: 6 },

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
  authorBadge: { width: 18, height: 18, borderRadius: 9 },
  author: { fontFamily: fontFamily.sansBold, fontSize: 14, color: palette.fg, maxWidth: '50%' },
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
  // Rangée icône + libellé (l'emoji ✉️ a été retiré : identité or/noir, iconographie `Icon`).
  inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 5 },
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
