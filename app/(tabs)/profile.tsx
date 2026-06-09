import { useCallback, useEffect, useState } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet, Alert,
  ScrollView, Image, ActivityIndicator, TextInput, RefreshControl,
  KeyboardAvoidingView, Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'
import { supabase } from '../../lib/supabase'
import { getDownloadedSize } from '../../lib/downloads'
import { clearAllCaches } from '../../lib/cache'
import { useProfile } from '../../lib/useProfile'
import { useContribution } from '../../lib/useContribution'
import { colors } from '../../lib/theme'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'

function memberSince(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
}

export default function ProfileScreen() {
  const { profile, email, userId, loading, refresh, displayName, initials, contribution } = useProfile()
  const contrib = useContribution()
  const [downloadSize, setDownloadSize] = useState('...')
  const [memberSinceDate, setMemberSinceDate] = useState('—')
  const [lessonsCount, setLessonsCount] = useState(0)
  const [streak, setStreak] = useState(0)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})

  useEffect(() => {
    getDownloadedSize().then(setDownloadSize)
    getStreak().then(setStreak)
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      if (user.created_at) setMemberSinceDate(memberSince(user.created_at))
      const { data: prog } = await supabase
        .from('lesson_progress').select('lesson_id').eq('user_id', user.id)
      setLessonsCount(Array.isArray(prog) ? prog.length : 0)
    })
  }, [])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([refresh(), contrib.refresh()])
    getDownloadedSize().then(setDownloadSize)
    setRefreshing(false)
  }, [refresh, contrib])

  const startEdit = () => {
    setDraft({
      first_name: profile?.first_name ?? '',
      last_name: profile?.last_name ?? '',
      phone: profile?.phone ?? '',
      country: profile?.country ?? '',
      address: profile?.address ?? '',
    })
    setEditing(true)
  }

  const cancelEdit = () => {
    Haptics.selectionAsync()
    setEditing(false)
    setDraft({})
  }

  async function saveEdits() {
    if (!userId) return
    setSaving(true)
    const { error } = await supabase.from('profiles').upsert({
      id: userId,
      first_name: draft.first_name?.trim() || null,
      last_name: draft.last_name?.trim() || null,
      phone: draft.phone?.trim() || null,
      country: draft.country?.trim() || null,
      address: draft.address?.trim() || null,
    })
    setSaving(false)
    if (error) { Alert.alert('Erreur', error.message); return }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    await refresh()
    setEditing(false)
  }

  async function pickAvatar() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert('Permission refusée'); return }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, aspect: [1, 1], quality: 0.75,
    })
    if (result.canceled || !result.assets[0]) return
    uploadAvatar(result.assets[0].uri)
  }

  async function uploadAvatar(uri: string) {
    if (!userId) return
    setUploadingAvatar(true)
    try {
      const res = await fetch(uri)
      const blob = await res.blob()
      const ext = uri.split('.').pop() ?? 'jpg'
      const path = `avatars/${userId}.${ext}`
      const { error } = await supabase.storage.from('profiles').upload(path, blob, { upsert: true, contentType: `image/${ext}` })
      if (error) throw error
      const { data: { publicUrl } } = supabase.storage.from('profiles').getPublicUrl(path)
      await supabase.from('profiles').upsert({ id: userId, avatar_url: publicUrl })
      await refresh()
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      Alert.alert('Erreur upload', e.message)
    } finally { setUploadingAvatar(false) }
  }

  async function handleSignOut() {
    Alert.alert('Déconnexion', 'Êtes-vous sûr ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Se déconnecter', style: 'destructive',
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
          await clearAllCaches()
          supabase.auth.signOut()
        },
      },
    ])
  }

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 80 }} />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Header */}
        <View style={s.header}>
          <Text style={s.eyebrow}>SETTINGS</Text>
          <View style={s.headerRow}>
            <Text style={s.title}>{profile?.first_name ? `Bonjour, ${profile.first_name}` : 'Profil'}</Text>
            <View style={s.headerActions}>
              {editing && (
                <TouchableOpacity style={s.cancelBtn} onPress={cancelEdit} disabled={saving}>
                  <Text style={s.cancelBtnText}>Annuler</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[s.editBtn, editing && s.editBtnActive]}
                onPress={editing ? saveEdits : startEdit}
                disabled={saving}
              >
                {saving
                  ? <ActivityIndicator size="small" color={colors.gold} />
                  : <Text style={[s.editBtnText, editing && s.editBtnTextActive]}>{editing ? '✓ Sauvegarder' : 'Modifier'}</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Avatar */}
        <View style={s.avatarSection}>
          <TouchableOpacity style={s.avatarWrap} onPress={pickAvatar} disabled={uploadingAvatar}>
            {uploadingAvatar
              ? <View style={s.avatarPlaceholder}><ActivityIndicator color={colors.gold} /></View>
              : profile?.avatar_url
                ? <Image source={{ uri: profile.avatar_url }} style={s.avatar} />
                : <View style={s.avatarPlaceholder}><Text style={s.avatarInitials}>{initials}</Text></View>
            }
            <View style={s.cameraBtn}><Text style={s.cameraIcon}>📷</Text></View>
          </TouchableOpacity>
          <Text style={s.avatarName}>{displayName || email}</Text>
          <Text style={s.avatarPlan}>{profile?.plan?.toUpperCase() ?? 'MEMBER'}</Text>
        </View>

        {/* P2P Node */}
        <View style={s.group}>
          <Text style={s.groupLabel}>RÉSEAU P2P</Text>
          <View style={s.nodeCard}>
            <View style={s.nodeHeader}>
              <View style={s.nodeStatus}>
                <View style={[s.nodeDot, contrib.nodeId ? s.nodeDotActive : s.nodeDotInactive]} />
                <Text style={s.nodeStatusText}>{contrib.nodeId ? contrib.tierLabel : 'Inactif'}</Text>
              </View>
              <Text style={s.nodeScore}>{contrib.score}%</Text>
            </View>
            <View style={s.nodeTrack}>
              <View style={[s.nodeFill, { width: `${contrib.score}%` as any }]} />
            </View>
            {contrib.nodeId ? (
              <Text style={s.nodeId}>{contrib.nodeId}</Text>
            ) : null}
            <Text style={s.nodeHint}>{contrib.unlockHint}</Text>
          </View>
        </View>

        {/* Stats rapides */}
        <View style={s.group}>
          <Text style={s.groupLabel}>STATISTIQUES</Text>
          <View style={s.statsRow}>
            <View style={s.statCard}>
              <Text style={s.statValue}>{lessonsCount > 0 ? lessonsCount : '—'}</Text>
              <Text style={s.statLabel}>Leçons{'\n'}terminées</Text>
            </View>
            <View style={s.statCard}>
              <Text style={[s.statValue, streak >= 7 && { color: colors.gold2 }]}>{streak > 0 ? `${streak}j` : '—'}</Text>
              <Text style={s.statLabel}>Jours{'\n'}consécutifs</Text>
            </View>
            <View style={s.statCard}>
              <Text style={[s.statValue, { color: colors.gold2 }]}>{contrib.score > 0 ? `${contrib.score}%` : '—'}</Text>
              <Text style={s.statLabel}>Score{'\n'}P2P</Text>
            </View>
          </View>
        </View>

        {/* Badges */}
        <View style={s.group}>
          <Text style={s.groupLabel}>BADGES</Text>
          <View style={s.badgesGrid}>
            {[
              { icon: profile?.license_key ? '🔑' : '○', label: 'Pionnier', desc: 'Licence activée', earned: !!profile?.license_key },
              { icon: contrib.score >= 25 ? '🌱' : '○', label: 'Débutant', desc: 'Score P2P ≥ 25%', earned: contrib.score >= 25 },
              { icon: contrib.score >= 50 ? '⚡' : '○', label: 'Contributeur', desc: 'Score P2P ≥ 50%', earned: contrib.score >= 50 },
              { icon: contrib.score >= 75 ? '👑' : '○', label: 'Champion', desc: 'Score P2P ≥ 75%', earned: contrib.score >= 75 },
              { icon: lessonsCount >= 1 ? '📚' : '○', label: 'Première leçon', desc: '1 leçon terminée', earned: lessonsCount >= 1 },
              { icon: lessonsCount >= 10 ? '🎓' : '○', label: 'Studieux', desc: '10 leçons terminées', earned: lessonsCount >= 10 },
              { icon: streak >= 3 ? '🔥' : '○', label: 'En feu', desc: '3 jours consécutifs', earned: streak >= 3 },
              { icon: streak >= 7 ? '⭐' : '○', label: 'Régulier', desc: '7 jours consécutifs', earned: streak >= 7 },
            ].map(badge => (
              <View key={badge.label} style={[s.badgeCard, !badge.earned && s.badgeCardLocked]}>
                <Text style={[s.badgeIcon, !badge.earned && { opacity: 0.25 }]}>{badge.icon}</Text>
                <Text style={[s.badgeLabel, !badge.earned && { color: colors.dim }]}>{badge.label}</Text>
                <Text style={s.badgeDesc}>{badge.desc}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Editable fields */}
        <View style={s.group}>
          <Text style={s.groupLabel}>COMPTE</Text>
          <View style={s.card}>
            <EditRow label="Prénom" value={editing ? draft.first_name : (profile?.first_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, first_name: v }))} />
            <EditRow label="Nom" value={editing ? draft.last_name : (profile?.last_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, last_name: v }))} />
            <StaticRow label="Email" value={email} />
            <EditRow label="Téléphone" value={editing ? draft.phone : (profile?.phone ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, phone: v }))} keyboardType="phone-pad" />
            <EditRow label="Pays" value={editing ? draft.country : (profile?.country ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, country: v }))} />
            <EditRow label="Adresse" value={editing ? draft.address : (profile?.address ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, address: v }))} last />
          </View>
        </View>

        {/* Licence */}
        <View style={s.group}>
          <Text style={s.groupLabel}>LICENCE</Text>
          <View style={s.card}>
            <StaticRow label="Clé" value={profile?.license_key ?? '—'} mono />
            <StaticRow label="Node ID" value={profile?.node_id ?? '—'} mono last />
          </View>
        </View>

        {/* Stockage */}
        <View style={s.group}>
          <Text style={s.groupLabel}>STOCKAGE</Text>
          <View style={s.card}>
            <StaticRow label="Téléchargements" value={downloadSize} />
            <StaticRow label="Version app" value={Constants.expoConfig?.version ?? '1.0.0'} />
            <StaticRow label="Membre depuis" value={memberSinceDate} />
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => Alert.alert(
                'Vider le cache',
                'Les données en cache (cours, podcasts) seront rechargées depuis le serveur.',
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Vider', style: 'destructive',
                    onPress: async () => {
                      await clearAllCaches()
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                    },
                  },
                ]
              )}
            >
              <Text style={rs.label}>Vider le cache</Text>
              <Text style={rs.actionText}>↺ Effacer</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Sign out */}
        <View style={s.group}>
          <TouchableOpacity style={s.signOutBtn} onPress={handleSignOut} accessibilityRole="button" accessibilityLabel="Se déconnecter">
            <Text style={s.signOutText}>Se déconnecter</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function EditRow({ label, value, editing, onChange, last, keyboardType }: {
  label: string; value: string; editing: boolean;
  onChange: (v: string) => void; last?: boolean; keyboardType?: any
}) {
  return (
    <View style={[rs.row, !last && rs.rowBorder]}>
      <Text style={rs.label}>{label}</Text>
      {editing
        ? <TextInput style={rs.input} value={value} onChangeText={onChange} placeholderTextColor={colors.dim} keyboardType={keyboardType} autoCapitalize="words" />
        : <Text style={rs.value} numberOfLines={1}>{value || '—'}</Text>
      }
    </View>
  )
}

function StaticRow({ label, value, last, mono }: { label: string; value: string; last?: boolean; mono?: boolean }) {
  return (
    <View style={[rs.row, !last && rs.rowBorder]}>
      <Text style={rs.label}>{label}</Text>
      <Text style={[rs.value, mono && rs.mono]} numberOfLines={1}>{value}</Text>
    </View>
  )
}

const rs = StyleSheet.create({
  row: { paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  label: { fontSize: 13, color: colors.muted },
  value: { fontSize: 13, color: colors.fg, fontWeight: '600', maxWidth: '55%', textAlign: 'right' },
  mono: { fontFamily: 'Courier New', fontSize: 11 },
  input: { fontSize: 13, color: colors.gold2, textAlign: 'right', maxWidth: '60%', borderBottomWidth: 1, borderBottomColor: colors.gold, paddingBottom: 2 },
  actionText: { fontSize: 12, color: colors.gold2, fontWeight: '600' },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: 60 },
  header: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  eyebrow: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 8 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cancelBtn: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.3)', borderRadius: 100, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: 'rgba(255,80,80,0.05)' },
  cancelBtnText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5, color: colors.error },
  editBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 6 },
  editBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  editBtnText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5, color: colors.muted },
  editBtnTextActive: { color: colors.gold2 },
  avatarSection: { alignItems: 'center', paddingVertical: 24, borderBottomWidth: 1, borderBottomColor: colors.border },
  avatarWrap: { position: 'relative', marginBottom: 10 },
  avatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, borderColor: colors.gold },
  avatarPlaceholder: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.bg2, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 28, fontWeight: '900', color: colors.gold2 },
  cameraBtn: { position: 'absolute', bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  cameraIcon: { fontSize: 12 },
  avatarName: { fontSize: 17, fontWeight: '800', color: colors.fg, letterSpacing: -0.3, marginBottom: 4 },
  avatarPlan: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.gold2 },
  group: { marginTop: 24, paddingHorizontal: 24 },
  groupLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 10 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, overflow: 'hidden' },
  nodeCard: { borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 12, backgroundColor: colors.bg1, padding: 16, gap: 10 },
  nodeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nodeStatus: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nodeDot: { width: 8, height: 8, borderRadius: 4 },
  nodeDotActive: { backgroundColor: colors.success },
  nodeDotInactive: { backgroundColor: colors.dim },
  nodeStatusText: { fontSize: 13, color: colors.fg, fontWeight: '600' },
  nodeScore: { fontFamily: 'Courier New', fontSize: 16, color: colors.gold2, fontWeight: '900' },
  nodeTrack: { height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  nodeFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  nodeId: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1 },
  nodeHint: { fontSize: 12, color: colors.dim, lineHeight: 17 },
  signOutBtn: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.25)', borderRadius: 12, backgroundColor: 'rgba(255,80,80,0.05)', paddingVertical: 16, alignItems: 'center' },
  signOutText: { color: colors.error, fontSize: 15, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 4 },
  statValue: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  statLabel: { fontFamily: 'Courier New', fontSize: 8.5, letterSpacing: 0.5, color: colors.dim, textAlign: 'center', lineHeight: 12 },
  badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  badgeCard: { width: '47%', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, padding: 12, gap: 3 },
  badgeCardLocked: { borderColor: 'rgba(255,255,255,0.05)', backgroundColor: 'rgba(255,255,255,0.02)' },
  badgeIcon: { fontSize: 22 },
  badgeLabel: { fontSize: 12, fontWeight: '700', color: colors.fg, marginTop: 2 },
  badgeDesc: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 0.3 },
})
