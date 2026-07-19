import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, FlatList, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ActivityIndicator, Modal, Alert, ScrollView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as dm from '../../lib/dm'
import type { DmMessage } from '../../lib/dm'
import { colors } from '../../lib/theme'
import { useLang } from '../../lib/LanguageContext'
import type { Lang } from '../../lib/i18n'

function fmtTime(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
}

export default function ThreadScreen() {
  const { lang } = useLang()
  const params = useLocalSearchParams<{ peerId: string; name?: string }>()
  const peerId = String(params.peerId || '')
  const peerName = (params.name && String(params.name)) || 'Membre'

  const [msgs, setMsgs] = useState<DmMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const listRef = useRef<FlatList<DmMessage>>(null)

  // Sécurité de la conversation : empreinte vérifiable + état de confiance de la clé.
  // Un chiffrement de bout en bout n'existe que s'il est VÉRIFIABLE ; sans ces deux
  // éléments, rien ne distingue une conversation chiffrée d'un relais qui déchiffre tout.
  const [fingerprint, setFingerprint] = useState<string | null>(null)
  const [trust, setTrust] = useState<string>('unknown')
  const [showSecurity, setShowSecurity] = useState(false)

  const refreshSecurity = useCallback(async () => {
    try {
      setTrust(await dm.peerTrustStatus(peerId))
      setFingerprint(await dm.conversationFingerprint(peerId))
    } catch {
      /* l'écran reste utilisable ; l'état de confiance restera « unknown » */
    }
  }, [peerId])

  const load = useCallback(async () => {
    const thread = await dm.getThread(peerId)
    setMsgs(thread)
  }, [peerId])

  const syncAndLoad = useCallback(async () => {
    // Une synchro qui échoue se DIT : sans cela, un relais injoignable (ou une route
    // absente) ressemblait à « personne ne vous a écrit ».
    try {
      const res = await dm.sync()
      setNotice(res.ok ? null : (res.message ?? 'Synchronisation impossible.'))
    } catch (e: any) {
      setNotice(`Synchronisation impossible : ${String(e?.message ?? e)}`)
    }
    await load()
    await dm.markRead(peerId)
    await refreshSecurity()
  }, [load, peerId, refreshSecurity])

  // La clé du correspondant a changé : soit il a réinstallé, soit quelqu'un s'intercale.
  // On ne tranche pas à sa place — on l'ALERTE et on exige une confirmation explicite.
  const confirmKeyChange = useCallback(() => {
    Alert.alert(
      'La clé de sécurité a changé',
      `La clé de chiffrement de ${peerName} n'est plus la même.\n\n` +
      'C\'est normal s\'il a réinstallé l\'application ou changé de téléphone. ' +
      'Sinon, quelqu\'un pourrait tenter d\'intercepter vos messages.\n\n' +
      'Vérifiez la nouvelle empreinte avec lui par un autre moyen (appel, en personne) ' +
      'avant d\'accepter.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'J\'ai vérifié, accepter',
          style: 'destructive',
          onPress: async () => {
            await dm.confirmPeerKeyChange(peerId)
            await refreshSecurity()
            setNotice(null)
          },
        },
      ],
    )
  }, [peerId, peerName, refreshSecurity])

  useEffect(() => {
    syncAndLoad().finally(() => setLoading(false))
    // Rafraîchit tant que la conversation est ouverte (le relais est éphémère : on va
    // chercher les nouveaux colis régulièrement).
    const t = setInterval(() => { syncAndLoad() }, 8000)
    return () => clearInterval(t)
  }, [syncAndLoad])

  useFocusEffect(useCallback(() => { dm.markRead(peerId) }, [peerId]))

  const send = useCallback(async () => {
    const text = draft.trim()
    if (!text || sending) return
    Haptics.selectionAsync()
    setDraft('')
    setSending(true)
    setNotice(null)
    const res = await dm.sendMessage(peerId, text, peerName)
    await load()
    if (!res.ok) {
      // `res.message` porte la cause RÉELLE (URL + statut HTTP le cas échéant) : on la
      // montre telle quelle plutôt qu'un « réessayez » qui masque une panne permanente.
      setNotice(res.message ?? "Échec de l'envoi — le message est conservé, réessayez.")
    }
    setSending(false)
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }))
  }, [draft, sending, peerId, peerName, load])

  const renderItem = ({ item }: { item: DmMessage }) => {
    const mine = item.dir === 'out'
    return (
      <View style={[s.bubbleRow, mine ? s.rowRight : s.rowLeft]}>
        <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleTheirs]}>
          <Text style={[s.bubbleText, mine && s.bubbleMineText]}>{item.text}</Text>
          <View style={s.metaRow}>
            <Text style={[s.meta, mine && s.metaMine]}>{fmtTime(item.ts, lang)}</Text>
            {mine && item.pending && <Text style={[s.meta, s.metaMine]}> · envoi…</Text>}
            {mine && item.failed && <Text style={[s.meta, s.failed]}> · échec</Text>}
          </View>
        </View>
      </View>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>←</Text>
        </TouchableOpacity>
        <Text style={s.topBarTitle} numberOfLines={1}>{peerName}</Text>
        <TouchableOpacity
          onPress={() => setShowSecurity(true)}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Sécurité de la conversation"
        >
          <Text style={[s.shield, trust === 'changed' && s.shieldAlert]}>
            {trust === 'changed' ? '⚠' : '🔒'}
          </Text>
        </TouchableOpacity>
      </View>

      {trust === 'changed' && (
        <TouchableOpacity style={s.alertBar} onPress={confirmKeyChange}>
          <Text style={s.alertText}>
            ⚠ La clé de sécurité de {peerName} a changé. Envoi bloqué — appuyez pour vérifier.
          </Text>
        </TouchableOpacity>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {loading ? (
          <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
        ) : (
          <FlatList
            ref={listRef}
            data={msgs}
            keyExtractor={m => m.id}
            renderItem={renderItem}
            contentContainerStyle={{ padding: 16, paddingBottom: 8, flexGrow: 1 }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <View style={s.empty}>
                <Text style={s.emptyIcon}>🔒</Text>
                <Text style={s.emptyText}>Conversation chiffrée de bout en bout.</Text>
                <Text style={s.emptyHint}>Vos messages sont stockés sur votre téléphone, pas sur nos serveurs.</Text>
              </View>
            }
          />
        )}

        {!!notice && <Text style={s.notice}>{notice}</Text>}

        <View style={s.inputBar}>
          <TextInput
            style={s.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Message…"
            placeholderTextColor={colors.dim}
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            style={[s.sendBtn, (!draft.trim() || sending) && s.sendBtnOff]}
            onPress={send}
            disabled={!draft.trim() || sending}
          >
            <Text style={s.sendTxt}>{sending ? '…' : '➤'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Écran d'empreinte : le SEUL moyen de prouver qu'aucun tiers ne s'intercale. */}
      <Modal visible={showSecurity} animationType="slide" transparent onRequestClose={() => setShowSecurity(false)}>
        <View style={s.modalBack}>
          <View style={s.modalCard}>
            <ScrollView>
              <Text style={s.modalTitle}>Sécurité de la conversation</Text>
              <Text style={s.modalBody}>
                Vos messages sont chiffrés de bout en bout. Le serveur ne transporte que des
                colis chiffrés — il ne peut pas les lire.
              </Text>
              <Text style={s.modalBody}>
                Pour en être certain, comparez cette empreinte avec {peerName} par un autre
                moyen (appel, en personne). Si vos deux téléphones affichent la même suite,
                personne ne s'est intercalé.
              </Text>

              {fingerprint ? (
                <View style={s.fpBox}>
                  <Text style={s.fpText}>{fingerprint}</Text>
                </View>
              ) : (
                <Text style={s.modalWarn}>
                  Empreinte indisponible : la clé de {peerName} n'est pas encore connue de cet
                  appareil (il n'a peut-être pas activé sa messagerie).
                </Text>
              )}

              <Text style={s.modalState}>
                {trust === 'pinned' && '✓ Clé vérifiée et inchangée depuis le premier échange.'}
                {trust === 'first_seen' && '• Première clé enregistrée. Comparez l\'empreinte pour la valider.'}
                {trust === 'changed' && '⚠ La clé a CHANGÉ depuis le premier échange. Envoi bloqué.'}
                {trust === 'unknown' && '• Aucune clé connue pour ce membre.'}
              </Text>

              {trust === 'changed' && (
                <TouchableOpacity style={s.modalDanger} onPress={confirmKeyChange}>
                  <Text style={s.modalDangerTxt}>Examiner le changement de clé</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity style={s.modalClose} onPress={() => setShowSecurity(false)}>
                <Text style={s.modalCloseTxt}>Fermer</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  shield: { color: colors.gold2, fontSize: 16, width: 24, textAlign: 'right' },
  shieldAlert: { color: colors.error },

  alertBar: { backgroundColor: 'rgba(220,60,60,0.14)', borderBottomWidth: 1, borderBottomColor: colors.error, paddingHorizontal: 16, paddingVertical: 9 },
  alertText: { color: colors.error, fontSize: 12, fontWeight: '700', lineHeight: 17 },

  modalBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 22 },
  modalCard: { backgroundColor: colors.bg2, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 22, maxHeight: '85%' },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.gold2, marginBottom: 12 },
  modalBody: { fontSize: 13, color: colors.muted, lineHeight: 19, marginBottom: 10 },
  modalWarn: { fontSize: 13, color: colors.error, lineHeight: 19, marginVertical: 10 },
  fpBox: { backgroundColor: colors.bg, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, marginVertical: 12 },
  fpText: { fontFamily: 'Courier New', fontSize: 15, color: colors.fg, letterSpacing: 1.5, lineHeight: 24, textAlign: 'center' },
  modalState: { fontSize: 12, color: colors.dim, lineHeight: 18, marginBottom: 14 },
  modalDanger: { borderWidth: 1, borderColor: colors.error, borderRadius: 12, paddingVertical: 11, alignItems: 'center', marginBottom: 10 },
  modalDangerTxt: { color: colors.error, fontSize: 13, fontWeight: '700' },
  modalClose: { backgroundColor: colors.gold, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalCloseTxt: { color: colors.bg, fontSize: 14, fontWeight: '800' },
  topBarTitle: { fontSize: 15, fontWeight: '700', color: colors.fg, flex: 1, textAlign: 'center', marginHorizontal: 8 },

  bubbleRow: { flexDirection: 'row', marginVertical: 4 },
  rowLeft: { justifyContent: 'flex-start' },
  rowRight: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 9 },
  bubbleMine: { backgroundColor: colors.gold, borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: colors.bg2, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: colors.border },
  bubbleText: { fontSize: 15, color: colors.fg, lineHeight: 20 },
  bubbleMineText: { color: colors.bg },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  meta: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim },
  metaMine: { color: 'rgba(5,6,9,0.55)' },
  failed: { color: colors.error },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 40 },
  emptyIcon: { fontSize: 40 },
  emptyText: { fontSize: 14, color: colors.muted, textAlign: 'center', fontWeight: '600' },
  emptyHint: { fontSize: 12, color: colors.dim, textAlign: 'center', lineHeight: 18 },

  notice: { color: colors.error, fontSize: 12, textAlign: 'center', paddingHorizontal: 20, paddingBottom: 6 },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8,
    paddingHorizontal: 12, paddingVertical: 10,
    borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg,
  },
  input: {
    flex: 1, minHeight: 42, maxHeight: 120, borderRadius: 21,
    backgroundColor: colors.bg2, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, color: colors.fg, fontSize: 15,
  },
  sendBtn: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.gold,
    alignItems: 'center', justifyContent: 'center',
  },
  sendBtnOff: { opacity: 0.4 },
  sendTxt: { color: colors.bg, fontSize: 18, fontWeight: '800' },
})
