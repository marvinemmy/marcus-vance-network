import { useCallback, useEffect, useState } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet, Alert, Linking,
  ScrollView, Image, ActivityIndicator, TextInput, RefreshControl,
  KeyboardAvoidingView, Platform, Modal, Pressable, Switch, FlatList,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'
import { router } from 'expo-router'
import { supabase, api, creditsApi, gemsApi, unlimitedApi, UNLIMITED_PRICE_USD } from '../../lib/supabase'
import { useStripePurchase } from '../../lib/stripe'
import { getDownloadedSize } from '../../lib/downloads'
import { syncOfflineContent, offlineAudioCount } from '../../lib/offlineSync'
import { clearAllCaches } from '../../lib/cache'
import { useProfile } from '../../lib/useProfile'
import { useContribution } from '../../lib/useContribution'
import { colors } from '../../lib/theme'
import { getStreak } from '../../lib/analytics'
import OfflineBanner from '../../components/OfflineBanner'
import { useLang } from '../../lib/LanguageContext'
import { LANG_LABELS, LANG_FLAGS, SUPPORTED_LANGS, type Lang } from '../../lib/i18n'

type Badge = {
  id: string
  icon: string
  label: string
  description: string
  earned: boolean
}

type XPData = {
  xp: number
  level: number
  xp_to_next: number
  league: string
  league_icon: string
}

type BadgeTooltip = Badge | null

type CourseProgress = {
  id: string
  slug: string
  title: string
  category: string
  subcategory?: string | null
  level?: string | null
  avg_rating?: number
  thumbnail_icon?: string | null
  thumbnail_color?: string | null
  thumbnail_bg?: string | null
  progress_pct: number
  is_completed: boolean
}

function memberSince(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
}

const LEAGUE_COLORS: Record<string, string> = {
  Bronze:   '#CD7F32',
  Silver:   '#A8A9AD',
  Gold:     '#FFD700',
  Platinum: '#E5E4E2',
  Diamond:  '#B9F2FF',
}

export default function ProfileScreen() {
  const { t, lang, setLang } = useLang()
  const { profile, email, userId, loading, refresh, displayName, initials, contribution } = useProfile()
  const contrib = useContribution()
  const { buyWithStripe } = useStripePurchase()
  const [downloadSize, setDownloadSize] = useState('...')
  const [offlineCount, setOfflineCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [memberSinceDate, setMemberSinceDate] = useState('—')
  const [lessonsCount, setLessonsCount] = useState(0)
  const [streak, setStreak] = useState(0)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [badges, setBadges] = useState<Badge[]>([])
  const [xpData, setXpData] = useState<XPData | null>(null)
  const [completedCourses, setCompletedCourses] = useState<CourseProgress[]>([])
  const [tooltipBadge, setTooltipBadge] = useState<BadgeTooltip>(null)
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean> | null>(null)
  const [showLangPicker, setShowLangPicker] = useState(false)
  const [credits, setCredits] = useState(0)
  const [earnRate, setEarnRate] = useState<{ credits_per_p2p_hour: number; total_content_credits: number } | null>(null)
  const [gems, setGems] = useState(0)
  const [isUnlimited, setIsUnlimited] = useState(false)
  const [showGemsStore, setShowGemsStore] = useState(false)
  const [purchasingGemIdx, setPurchasingGemIdx] = useState<number | null>(null)
  const [xpBreakdownVisible, setXpBreakdownVisible] = useState(false)
  const [showStreakFreeze, setShowStreakFreeze] = useState(false)
  const [showPwdModal, setShowPwdModal] = useState(false)
  const [pwdNew, setPwdNew] = useState('')
  const [pwdConfirm, setPwdConfirm] = useState('')
  const [pwdError, setPwdError] = useState('')
  const [pwdSaving, setPwdSaving] = useState(false)
  const [showDndPicker, setShowDndPicker] = useState(false)
  const [dndTarget, setDndTarget] = useState<'from' | 'to'>('from')
  const [dndFrom, setDndFrom] = useState(22)
  const [dndTo, setDndTo] = useState(7)

  const loadCredits = useCallback(async () => {
    try {
      const [bal, rate] = await Promise.allSettled([
        creditsApi.getBalance(),
        api('/api/credits/rate'),
      ])
      if (bal.status === 'fulfilled') setCredits(typeof bal.value === 'number' ? bal.value : (bal.value?.balance ?? 0))
      if (rate.status === 'fulfilled' && rate.value) setEarnRate(rate.value)
    } catch {}
  }, [])

  const loadGems = useCallback(async () => {
    try {
      const [gemsRes, unlimitedRes] = await Promise.allSettled([
        gemsApi.getBalance(),
        unlimitedApi.getStatus(),
      ])
      if (gemsRes.status === 'fulfilled') setGems(gemsRes.value.balance ?? 0)
      if (unlimitedRes.status === 'fulfilled') setIsUnlimited(unlimitedRes.value.is_unlimited ?? false)
    } catch {}
  }, [])

  const loadBadgesAndXP = useCallback(async () => {
    try {
      const [badgeRes, xpRes, prefsRes, coursesRes] = await Promise.allSettled([
        api('/api/badges'),
        api('/api/profile/xp'),
        api('/api/notifications/preferences'),
        api('/api/progress/courses'),
      ])
      if (badgeRes.status === 'fulfilled' && Array.isArray(badgeRes.value)) {
        setBadges(badgeRes.value)
      }
      if (xpRes.status === 'fulfilled' && xpRes.value) {
        setXpData(xpRes.value)
      }
      if (prefsRes.status === 'fulfilled' && prefsRes.value) {
        setNotifPrefs(prefsRes.value)
      }
      if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
        setCompletedCourses(coursesRes.value)
      }
    } catch {}
  }, [])

  const toggleNotifPref = useCallback(async (key: string, value: boolean) => {
    setNotifPrefs(prev => prev ? { ...prev, [key]: value } : { [key]: value })
    try {
      await api('/api/notifications/preferences', { method: 'PUT', body: JSON.stringify({ [key]: value }) })
    } catch {}
  }, [])

  async function changePassword() {
    setPwdError('')
    if (pwdNew.length < 6) { setPwdError(t.pwdTooShort); return }
    if (pwdNew !== pwdConfirm) { setPwdError(t.pwdMismatch); return }
    setPwdSaving(true)
    const { error } = await supabase.auth.updateUser({ password: pwdNew })
    setPwdSaving(false)
    if (error) { setPwdError(error.message); return }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setShowPwdModal(false)
    setPwdNew('')
    setPwdConfirm('')
    Alert.alert('✓', t.pwdUpdated)
  }

  async function saveDnd(from: number, to: number) {
    if (dndTarget === 'from') setDndFrom(from)
    else setDndTo(to)
    setShowDndPicker(false)
    try {
      await api('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({ dnd_from: dndTarget === 'from' ? from : dndFrom, dnd_to: dndTarget === 'to' ? to : dndTo }),
      })
    } catch {}
  }

  useEffect(() => {
    getDownloadedSize().then(setDownloadSize)
    offlineAudioCount().then(setOfflineCount)
    getStreak().then(setStreak)
    loadBadgesAndXP()
    loadCredits()
    loadGems()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      if (user.created_at) setMemberSinceDate(memberSince(user.created_at))
      const { data: prog } = await supabase
        .from('lesson_progress').select('lesson_id').eq('user_id', user.id)
      setLessonsCount(Array.isArray(prog) ? prog.length : 0)
    })
  }, [loadBadgesAndXP])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([refresh(), contrib.refresh(), loadBadgesAndXP(), loadCredits(), loadGems()])
    getDownloadedSize().then(setDownloadSize)
    offlineAudioCount().then(setOfflineCount)
    setRefreshing(false)
  }, [refresh, contrib, loadBadgesAndXP])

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
    Alert.alert('✓ Profil mis à jour', 'Vos informations ont été sauvegardées.')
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
    Alert.alert(t.logout, t.logoutConfirm, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.profileSignOut, style: 'destructive',
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
          await clearAllCaches()
          await supabase.auth.signOut()
          router.replace('/(auth)/login' as any)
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

  // Determine displayed badges: server badges if available, else local fallback
  const displayBadges: Badge[] = badges.length > 0 ? badges : [
    { id: 'pioneer', icon: profile?.license_key ? '🔑' : '○', label: 'Pionnier', description: 'Licence activée', earned: !!profile?.license_key },
    { id: 'p2p-25', icon: contrib.score >= 25 ? '🌱' : '○', label: 'Débutant', description: 'Score P2P ≥ 25%', earned: contrib.score >= 25 },
    { id: 'p2p-50', icon: contrib.score >= 50 ? '⚡' : '○', label: 'Contributeur', description: 'Score P2P ≥ 50%', earned: contrib.score >= 50 },
    { id: 'p2p-75', icon: contrib.score >= 75 ? '👑' : '○', label: 'Champion', description: 'Score P2P ≥ 75%', earned: contrib.score >= 75 },
    { id: 'lesson-1', icon: lessonsCount >= 1 ? '📚' : '○', label: 'Première leçon', description: '1 leçon terminée', earned: lessonsCount >= 1 },
    { id: 'lesson-10', icon: lessonsCount >= 10 ? '🎓' : '○', label: 'Studieux', description: '10 leçons terminées', earned: lessonsCount >= 10 },
    { id: 'streak-3', icon: streak >= 3 ? '🔥' : '○', label: 'En feu', description: '3 jours consécutifs', earned: streak >= 3 },
    { id: 'streak-7', icon: streak >= 7 ? '⭐' : '○', label: 'Régulier', description: '7 jours consécutifs', earned: streak >= 7 },
  ]

  const earnedCount = displayBadges.filter(b => b.earned).length
  const leagueColor = xpData ? (LEAGUE_COLORS[xpData.league] ?? colors.gold2) : colors.gold2
  const xpPct = xpData && xpData.xp_to_next > 0 ? Math.min(100, Math.round((xpData.xp / xpData.xp_to_next) * 100)) : 0

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <OfflineBanner />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Header */}
        <View style={s.header}>
          <Text style={s.eyebrow}>{t.profileSettings.toUpperCase()}</Text>
          <View style={s.headerRow}>
            <Text style={s.title}>{profile?.first_name ? `${t.homeGreeting}, ${profile.first_name}` : t.profileTitle}</Text>
            <View style={s.headerActions}>
              {editing && (
                <TouchableOpacity style={s.cancelBtn} onPress={cancelEdit} disabled={saving}>
                  <Text style={s.cancelBtnText}>{t.cancel}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[s.editBtn, editing && s.editBtnActive]}
                onPress={editing ? saveEdits : startEdit}
                disabled={saving}
              >
                {saving
                  ? <ActivityIndicator size="small" color={colors.gold} />
                  : <Text style={[s.editBtnText, editing && s.editBtnTextActive]}>{editing ? `✓ ${t.profileSave}` : t.edit}</Text>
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

        {/* XP Bar + League */}
        <View style={s.group}>
          <View style={s.xpHeader}>
            <Text style={s.groupLabel}>{t.xpTitle.toUpperCase()}</Text>
            <TouchableOpacity
              style={[s.leagueBtn, { borderColor: leagueColor + '40', backgroundColor: leagueColor + '10' }]}
              onPress={() => router.push('/league' as any)}
            >
              <Text style={s.leagueBtnIcon}>{xpData?.league_icon ?? '🏅'}</Text>
              <Text style={[s.leagueBtnText, { color: leagueColor }]}>
                {xpData ? t[`league${xpData.league}` as keyof typeof t] ?? xpData.league : t.leagueBronze}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={s.xpCard}>
            <View style={s.xpRow}>
              <TouchableOpacity style={s.xpLeft} onPress={() => { Haptics.selectionAsync(); setXpBreakdownVisible(true) }} activeOpacity={0.7}>
                <Text style={s.xpValue}>{xpData?.xp ?? 0} XP</Text>
                <Text style={s.xpSub}>{t.xpProgress} · Voir détail →</Text>
              </TouchableOpacity>
              <View style={s.xpRight}>
                {/* Streak + freeze */}
                <TouchableOpacity
                  style={s.streakBadge}
                  onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setShowStreakFreeze(true) }}
                  delayLongPress={500}
                  accessibilityRole="button"
                  accessibilityLabel={`Série de ${streak} jours. Appuyez longuement pour utiliser un gel.`}
                >
                  <Text style={s.streakFire}>🔥</Text>
                  <Text style={s.streakCount}>{streak}</Text>
                  <Text style={s.streakLabel}>{t.streakLabel}</Text>
                  {gems >= 10 && <Text style={s.streakFreezeHint}>🧊</Text>}
                </TouchableOpacity>
              </View>
            </View>
            <View style={s.xpTrack}>
              <View style={[s.xpFill, { width: `${xpPct}%` as any, backgroundColor: leagueColor }]} />
            </View>
            <View style={s.xpMeta}>
              <Text style={s.xpMetaText}>{xpData?.xp ?? 0} / {xpData?.xp_to_next ?? 100} XP</Text>
              <TouchableOpacity onPress={() => router.push('/league' as any)}>
                <Text style={[s.leagueLink, { color: leagueColor }]}>{t.leagueViewBtn} →</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Wallet Crédits */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.walletTitle}</Text>
          <View style={s.walletCard}>
            <View style={s.walletRow}>
              <View style={s.walletMain}>
                <Text style={s.walletEmoji}>🪙</Text>
                <View>
                  <Text style={s.walletBalance}>{credits}</Text>
                  <Text style={s.walletLabel}>{t.walletCredits}</Text>
                </View>
              </View>
              {earnRate && (
                <View style={s.walletRate}>
                  <Text style={s.walletRateVal}>+{earnRate.credits_per_p2p_hour.toFixed(1)}</Text>
                  <Text style={s.walletRateLabel}>🪙/h P2P</Text>
                </View>
              )}
            </View>
            <TouchableOpacity
              style={s.walletLink}
              onPress={() => router.push('/credits-history' as any)}
              activeOpacity={0.7}
            >
              <Text style={s.walletLinkText}>Voir les transactions →</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Wallet Gems 💎 */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.gemsTitle}</Text>
          {isUnlimited ? (
            <View style={[s.walletCard, { borderColor: 'rgba(250,204,21,0.4)' }]}>
              <View style={s.walletRow}>
                <View style={s.walletMain}>
                  <Text style={{ fontSize: 32 }}>⚡</Text>
                  <View>
                    <Text style={[s.walletBalance, { color: '#FACC15' }]}>ILLIMITÉ</Text>
                    <Text style={s.walletLabel}>accès à tout le catalogue</Text>
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View style={[s.walletCard, { borderColor: 'rgba(167,139,250,0.35)' }]}>
              <View style={s.walletRow}>
                <View style={s.walletMain}>
                  <Text style={{ fontSize: 32 }}>💎</Text>
                  <View>
                    <Text style={[s.walletBalance, { color: '#A78BFA' }]}>{gems}</Text>
                    <Text style={s.walletLabel}>{t.gemsAvailable}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[s.walletLink, { marginBottom: 0, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(167,139,250,0.15)' }]}
                  onPress={() => setShowGemsStore(true)}
                  activeOpacity={0.7}
                >
                  <Text style={[s.walletLinkText, { color: '#A78BFA' }]}>Acheter 💎</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <View style={{ flex: 1, backgroundColor: 'rgba(167,139,250,0.1)', borderRadius: 10, padding: 10, alignItems: 'center' }}>
                  <Text style={{ color: '#A78BFA', fontWeight: '700', fontSize: 13 }}>2 💎</Text>
                  <Text style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}>par cours</Text>
                </View>
                <View style={{ flex: 1, backgroundColor: 'rgba(167,139,250,0.1)', borderRadius: 10, padding: 10, alignItems: 'center' }}>
                  <Text style={{ color: '#A78BFA', fontWeight: '700', fontSize: 13 }}>1 💎</Text>
                  <Text style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}>par série podcast</Text>
                </View>
                <TouchableOpacity
                  style={{ flex: 1, backgroundColor: 'rgba(250,204,21,0.12)', borderRadius: 10, padding: 10, alignItems: 'center' }}
                  onPress={() => setShowGemsStore(true)}
                  activeOpacity={0.7}
                >
                  <Text style={{ color: '#FACC15', fontWeight: '700', fontSize: 13 }}>⚡ $299</Text>
                  <Text style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}>illimité à vie</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* P2P Node */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileNetwork.toUpperCase()}</Text>
          <View style={s.nodeCard}>
            <View style={s.nodeHeader}>
              <View style={s.nodeStatus}>
                <View style={[s.nodeDot, contrib.nodeId ? s.nodeDotActive : s.nodeDotInactive]} />
                <Text style={s.nodeStatusText}>{contrib.nodeId ? contrib.tierLabel : t.profileInactive}</Text>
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
            <TouchableOpacity
              style={s.p2pHistoryBtn}
              onPress={() => router.push('/p2p-stats' as any)}
              activeOpacity={0.7}
            >
              <Text style={s.p2pHistoryBtnText}>Voir mes contributions →</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileStats.toUpperCase()}</Text>
          <View style={s.statsRow}>
            <View style={s.statCard}>
              <Text style={s.statValue}>{lessonsCount > 0 ? lessonsCount : '—'}</Text>
              <Text style={s.statLabel}>{t.homeLessons}</Text>
            </View>
            <View style={s.statCard}>
              <Text style={[s.statValue, streak >= 7 && { color: colors.gold2 }]}>{streak > 0 ? `${streak}j` : '—'}</Text>
              <Text style={s.statLabel}>{t.streakLabel}</Text>
            </View>
            <View style={s.statCard}>
              <Text style={[s.statValue, { color: colors.gold2 }]}>{contrib.score > 0 ? `${contrib.score}%` : '—'}</Text>
              <Text style={s.statLabel}>{t.profileScore}</Text>
            </View>
          </View>
        </View>

        {/* Cours en cours / terminés */}
        {completedCourses.length > 0 && (
          <View style={s.group}>
            <View style={s.badgesHeaderRow}>
              <Text style={s.groupLabel}>{t.myCourses}</Text>
              <Text style={s.badgesCount}>
                {completedCourses.filter(c => c.is_completed).length} terminé{completedCourses.filter(c => c.is_completed).length > 1 ? 's' : ''}
                {' · '}
                {completedCourses.filter(c => !c.is_completed).length} en cours
              </Text>
            </View>
            <View style={s.card}>
              {completedCourses.map((course, idx) => (
                <TouchableOpacity
                  key={course.id}
                  style={[s.courseRow, idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}
                  onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(`/course/${course.slug}` as any) }}
                  activeOpacity={0.7}
                >
                  <View style={[s.courseThumb, { backgroundColor: course.thumbnail_bg ?? '#1a1a1a' }]}>
                    <Text style={s.courseThumbIcon}>{course.thumbnail_icon ?? '📚'}</Text>
                  </View>
                  <View style={s.courseInfo}>
                    <Text style={s.courseTitle} numberOfLines={2}>{course.title}</Text>
                    <Text style={s.courseMeta}>{course.subcategory ?? course.category}</Text>
                    <View style={s.courseProgressRow}>
                      <View style={s.courseTrack}>
                        <View style={[s.courseFill, { width: `${course.progress_pct}%` as any, backgroundColor: course.is_completed ? colors.success : colors.gold }]} />
                      </View>
                      <Text style={[s.coursePct, course.is_completed && { color: colors.success }]}>
                        {course.is_completed ? '✓' : `${course.progress_pct}%`}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Badges */}
        <View style={s.group}>
          <View style={s.badgesHeaderRow}>
            <Text style={s.groupLabel}>{t.badgesTitle.toUpperCase()}</Text>
            <Text style={s.badgesCount}>{earnedCount}/{displayBadges.length} {t.badgesEarned.toLowerCase()}</Text>
          </View>
          <View style={s.badgesGrid}>
            {displayBadges.map(badge => (
              <TouchableOpacity
                key={badge.id}
                style={[s.badgeCard, !badge.earned && s.badgeCardLocked]}
                onPress={() => {
                  Haptics.selectionAsync()
                  setTooltipBadge(badge)
                }}
                activeOpacity={0.8}
              >
                {badge.earned ? (
                  <Text style={s.badgeIcon}>{badge.icon}</Text>
                ) : (
                  <View style={s.badgeLockedWrap}>
                    <Text style={[s.badgeIcon, { opacity: 0.2 }]}>{badge.icon !== '○' ? badge.icon : '🏅'}</Text>
                    <Text style={s.badgeLockIcon}>🔒</Text>
                  </View>
                )}
                <Text style={[s.badgeLabel, !badge.earned && { color: colors.muted }]}>{badge.label}</Text>
                <Text style={s.badgeDesc}>{badge.description}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Navigation rapide */}
        <View style={s.group}>
          <View style={s.card}>
            <TouchableOpacity
              style={[rs.row]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/league' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>🏆</Text>
                <Text style={rs.label}>{t.leagueTitle}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/blog' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>📝</Text>
                <Text style={rs.label}>Blog</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/(tabs)/affiliate' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>🔗</Text>
                <Text style={rs.label}>{t.affiliateLabel}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/faq' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>❓</Text>
                <Text style={rs.label}>{t.faqTitle}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/about' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>ℹ️</Text>
                <Text style={rs.label}>{t.aboutSection}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Editable fields */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileAccount.toUpperCase()}</Text>
          <View style={s.card}>
            <EditRow label={t.firstName} value={editing ? draft.first_name : (profile?.first_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, first_name: v }))} />
            <EditRow label={t.lastName} value={editing ? draft.last_name : (profile?.last_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, last_name: v }))} />
            <StaticRow label={t.email} value={email} />
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.selectionAsync(); setShowPwdModal(true) }}
            >
              <Text style={rs.label}>{t.password}</Text>
              <Text style={rs.actionText}>Modifier →</Text>
            </TouchableOpacity>
            <EditRow label={t.phone} value={editing ? draft.phone : (profile?.phone ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, phone: v }))} keyboardType="phone-pad" />
            <EditRow label={t.country} value={editing ? draft.country : (profile?.country ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, country: v }))} />
            <EditRow label={t.address} value={editing ? draft.address : (profile?.address ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, address: v }))} last />
          </View>
        </View>

        {/* Language picker */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.langTitle.toUpperCase()}</Text>
          <View style={s.card}>
            <TouchableOpacity
              style={rs.row}
              onPress={() => { Haptics.selectionAsync(); setShowLangPicker(true) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 18 }}>{LANG_FLAGS[lang]}</Text>
                <Text style={rs.label}>{t.langSelect}</Text>
              </View>
              <Text style={rs.value}>{LANG_LABELS[lang]}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Licence */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileLicense.toUpperCase()}</Text>
          <View style={s.card}>
            <StaticRow label={t.licenseKey} value={profile?.license_key ?? '—'} mono />
            <StaticRow label="Node ID" value={profile?.node_id ?? '—'} mono last />
          </View>
        </View>

        {/* Stockage & Hors ligne */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileStorage.toUpperCase()}</Text>
          <View style={s.card}>
            <StaticRow label={t.profileDownloads} value={downloadSize} />
            <StaticRow label="Épisodes hors ligne" value={`${offlineCount} épisode${offlineCount > 1 ? 's' : ''}`} />
            <StaticRow label={t.profileVersion} value={Constants.expoConfig?.version ?? '1.0.0'} />
            <StaticRow label={t.profileMemberSince} value={memberSinceDate} />
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              disabled={syncing}
              onPress={async () => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
                setSyncing(true)
                await syncOfflineContent()
                const count = await offlineAudioCount()
                const size = await getDownloadedSize()
                setOfflineCount(count)
                setDownloadSize(size)
                setSyncing(false)
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                Alert.alert('✅ Sync terminée', `${count} épisode${count > 1 ? 's' : ''} disponible${count > 1 ? 's' : ''} hors ligne.`)
              }}
            >
              <Text style={rs.label}>{syncing ? t.syncing : t.syncOfflineLabel}</Text>
              <Text style={rs.actionText}>{syncing ? '⏳' : '↓'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => Alert.alert(
                t.profileClearCache,
                t.clearCacheConfirmMsg,
                [
                  { text: t.cancel, style: 'cancel' },
                  {
                    text: t.delete, style: 'destructive',
                    onPress: async () => {
                      await clearAllCaches()
                      setOfflineCount(0)
                      setDownloadSize('0 MB')
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                    },
                  },
                ]
              )}
            >
              <Text style={rs.label}>{t.profileClearCache}</Text>
              <Text style={rs.actionText}>↺</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Notifications */}
        {notifPrefs && (
          <View style={s.group}>
            <Text style={s.groupLabel}>{t.profileNotifications.toUpperCase()}</Text>
            <View style={s.card}>
              {([
                { key: 'badge_earned',     label: t.notifBadges },
                { key: 'league_result',    label: t.notifLeague },
                { key: 'streak_reminder',  label: t.notifStreak },
                { key: 'weekly_recap',     label: t.notifWeekly },
                { key: 'credit_threshold', label: t.notifCreditThreshold },
                { key: 'new_article',      label: t.notifNewArticle },
                { key: 'new_member',       label: t.notifNewMember },
              ] as const).map(({ key, label }, idx, arr) => (
                <View
                  key={key}
                  style={[
                    s.notifRow,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                  ]}
                >
                  <Text style={s.notifLabel}>{label}</Text>
                  <Switch
                    value={notifPrefs[key] !== false}
                    onValueChange={(v) => toggleNotifPref(key, v)}
                    trackColor={{ false: colors.border, true: 'rgba(196,150,58,0.4)' }}
                    thumbColor={notifPrefs[key] !== false ? colors.gold : colors.dim}
                    ios_backgroundColor={colors.border}
                  />
                </View>
              ))}
              {/* DND */}
              <View style={[s.notifRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
                <View style={{ gap: 2 }}>
                  <Text style={s.notifLabel}>Ne pas déranger</Text>
                  <Text style={{ fontFamily: 'Courier New', fontSize: 9, color: colors.dim }}>{dndFrom}h – {dndTo}h</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity style={s.dndChip} onPress={() => { setDndTarget('from'); setShowDndPicker(true) }}>
                    <Text style={s.dndChipText}>{dndFrom}h</Text>
                  </TouchableOpacity>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>–</Text>
                  <TouchableOpacity style={s.dndChip} onPress={() => { setDndTarget('to'); setShowDndPicker(true) }}>
                    <Text style={s.dndChipText}>{dndTo}h</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* Légal */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.legalSection}</Text>
          <View style={s.card}>
            <TouchableOpacity style={rs.row} onPress={() => { Haptics.selectionAsync(); router.push('/terms' as any) }}>
              <Text style={rs.label}>{t.termsOfUse}</Text>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]} onPress={() => { Haptics.selectionAsync(); router.push('/privacy' as any) }}>
              <Text style={rs.label}>{t.privacyPolicy}</Text>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]} onPress={() => { Haptics.selectionAsync(); router.push('/about' as any) }}>
              <Text style={rs.label}>{t.aboutLabel}</Text>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Sign out */}
        <View style={s.group}>
          <TouchableOpacity style={s.signOutBtn} onPress={handleSignOut} accessibilityRole="button">
            <Text style={s.signOutText}>{t.profileSignOut}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Language picker modal */}
      <Modal visible={showLangPicker} transparent animationType="fade" onRequestClose={() => setShowLangPicker(false)}>
        <TouchableOpacity style={s.langOverlay} activeOpacity={1} onPress={() => setShowLangPicker(false)}>
          <View style={s.langSheet}>
            <Text style={s.langSheetTitle}>{t.langSelect.toUpperCase()}</Text>
            <FlatList
              data={SUPPORTED_LANGS}
              keyExtractor={l => l}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.langRow, item === lang && s.langRowActive]}
                  onPress={() => {
                    Haptics.selectionAsync()
                    setLang(item as Lang)
                    setShowLangPicker(false)
                  }}
                >
                  <Text style={s.langRowFlag}>{LANG_FLAGS[item as Lang]}</Text>
                  <Text style={[s.langRowLabel, item === lang && s.langRowLabelActive]}>
                    {LANG_LABELS[item as Lang]}
                  </Text>
                  {item === lang && <Text style={s.langCheck}>✓</Text>}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Badge tooltip modal */}
      <Modal
        visible={!!tooltipBadge}
        transparent
        animationType="fade"
        onRequestClose={() => setTooltipBadge(null)}
      >
        <Pressable style={s.tooltipBackdrop} onPress={() => setTooltipBadge(null)}>
          <View style={s.tooltipCard}>
            <Text style={s.tooltipIcon}>{tooltipBadge?.icon !== '○' ? tooltipBadge?.icon : '🏅'}</Text>
            <Text style={s.tooltipTitle}>{tooltipBadge?.label}</Text>
            <Text style={s.tooltipDesc}>{tooltipBadge?.description}</Text>
            <View style={[s.tooltipStatus, tooltipBadge?.earned ? s.tooltipStatusEarned : s.tooltipStatusLocked]}>
              <Text style={[s.tooltipStatusText, tooltipBadge?.earned ? { color: '#4ADE80' } : { color: colors.dim }]}>
                {tooltipBadge?.earned ? `✓ ${t.badgesEarned}` : `🔒 ${t.badgesLocked}`}
              </Text>
            </View>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setTooltipBadge(null)}>
              <Text style={s.tooltipCloseText}>{t.close}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* Gems Store Modal */}
      <Modal visible={showGemsStore} transparent animationType="slide" onRequestClose={() => setShowGemsStore(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' }} onPress={() => setShowGemsStore(false)}>
          <Pressable style={{ backgroundColor: '#111827', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 }} onPress={e => e.stopPropagation()}>
            <Text style={{ color: '#A78BFA', fontSize: 22, fontWeight: '900', marginBottom: 4 }}>{t.gemsStoreTitle}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 20 }}>{t.gemsStoreDesc}</Text>
            {[
              { gems: 5,  price: 25,  label: 'Starter' },
              { gems: 10, price: 45,  label: 'Standard' },
              { gems: 20, price: 85,  label: 'Pro' },
              { gems: 50, price: 200, label: 'Elite' },
            ].map((lot, i) => (
              <TouchableOpacity
                key={i}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(167,139,250,0.1)', borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: purchasingGemIdx === i ? '#A78BFA' : 'rgba(167,139,250,0.25)' }}
                onPress={async () => {
                  setPurchasingGemIdx(i)
                  const result = await buyWithStripe(
                    { type: 'gems', lot_index: i, gems: lot.gems, price_usd: lot.price },
                    { first_name: profile?.first_name, last_name: profile?.last_name, email }
                  )
                  setPurchasingGemIdx(null)
                  if (result.ok) {
                    await loadGems()
                    Alert.alert('✅ Achat réussi !', `+${lot.gems} 💎 ajoutés à votre compte.`)
                    setShowGemsStore(false)
                  } else if (result.error !== 'cancelled') {
                    Alert.alert('Erreur', result.error || 'Achat impossible.')
                  }
                }}
                activeOpacity={0.8}
              >
                <View>
                  <Text style={{ color: '#A78BFA', fontWeight: '700', fontSize: 18 }}>{lot.gems} 💎</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{lot.label}</Text>
                </View>
                <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 20 }}>
                  {purchasingGemIdx === i ? '⏳' : `$${lot.price}`}
                </Text>
              </TouchableOpacity>
            ))}

            {/* Séparateur */}
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.07)', marginVertical: 14 }} />

            {/* Accès Illimité ⚡ */}
            {isUnlimited ? (
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(250,204,21,0.08)', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: 'rgba(250,204,21,0.3)' }}>
                  <Text style={{ fontSize: 28, marginRight: 12 }}>⚡</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#FACC15', fontWeight: '900', fontSize: 15 }}>{t.unlimitedActivated}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>{t.allCatalogForever}</Text>
                  </View>
                  <Text style={{ color: '#4ADE80', fontSize: 20 }}>✓</Text>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(250,204,21,0.08)', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: 'rgba(250,204,21,0.3)' }}
                onPress={async () => {
                  const result = await buyWithStripe(
                    { type: 'unlimited', price_usd: UNLIMITED_PRICE_USD },
                    { first_name: profile?.first_name, last_name: profile?.last_name, email }
                  )
                  if (result.ok) {
                    setIsUnlimited(true)
                    setShowGemsStore(false)
                    Alert.alert('⚡ Accès Illimité !', 'Tout le catalogue est désormais débloqué à vie.')
                  } else if (result.error !== 'cancelled') {
                    Alert.alert('Erreur', result.error || 'Achat impossible.')
                  }
                }}
                activeOpacity={0.8}
              >
                <Text style={{ fontSize: 28, marginRight: 12 }}>⚡</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#FACC15', fontWeight: '900', fontSize: 15 }}>Accès Illimité à Vie</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>Débloque tous les cours + podcasts — pour toujours</Text>
                </View>
                <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 20 }}>${UNLIMITED_PRICE_USD}</Text>
              </TouchableOpacity>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* XP Breakdown Modal */}
      <Modal visible={xpBreakdownVisible} transparent animationType="fade" onRequestClose={() => setXpBreakdownVisible(false)}>
        <Pressable style={s.tooltipOverlay} onPress={() => setXpBreakdownVisible(false)}>
          <Pressable style={[s.tooltipBox, { gap: 14 }]} onPress={e => e.stopPropagation()}>
            <Text style={s.tooltipIcon}>⭐</Text>
            <Text style={s.tooltipTitle}>Détail XP</Text>
            {[
              { label: 'Leçon complétée', xp: '+50 XP' },
              { label: 'Podcast écouté', xp: '+10 XP' },
              { label: 'Quiz réussi (100%)', xp: '+30 XP' },
              { label: 'Cours terminé', xp: '+200 XP' },
              { label: 'Streak quotidien', xp: '+5 XP/j' },
              { label: 'Avis laissé', xp: '+15 XP' },
            ].map(row => (
              <View key={row.label} style={{ flexDirection: 'row', justifyContent: 'space-between', width: '100%', paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ fontSize: 13, color: colors.muted }}>{row.label}</Text>
                <Text style={{ fontFamily: 'Courier New', fontSize: 12, color: colors.gold2 }}>{row.xp}</Text>
              </View>
            ))}
            <Text style={{ fontFamily: 'Courier New', fontSize: 10, color: colors.dim, textAlign: 'center', marginTop: 4 }}>
              Total : {xpData?.xp ?? 0} XP · Niveau {xpData?.level ?? 1}
            </Text>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setXpBreakdownVisible(false)}>
              <Text style={s.tooltipCloseText}>Fermer</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Streak Freeze Modal */}
      <Modal visible={showStreakFreeze} transparent animationType="fade" onRequestClose={() => setShowStreakFreeze(false)}>
        <Pressable style={s.tooltipOverlay} onPress={() => setShowStreakFreeze(false)}>
          <Pressable style={[s.tooltipBox, { gap: 12 }]} onPress={e => e.stopPropagation()}>
            <Text style={s.tooltipIcon}>🧊</Text>
            <Text style={s.tooltipTitle}>Streak Freeze</Text>
            <Text style={s.tooltipDesc}>Protégez votre streak de {streak} jour{streak > 1 ? 's' : ''} pendant 24h en cas d'absence.</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(167,139,250,0.1)', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
              <Text style={{ fontSize: 20 }}>💎</Text>
              <Text style={{ fontSize: 24, fontWeight: '900', color: '#A78BFA' }}>10 gems</Text>
            </View>
            {gems < 10 && (
              <Text style={{ fontFamily: 'Courier New', fontSize: 10, color: colors.error }}>Vous avez {gems} gems — insuffisant.</Text>
            )}
            <TouchableOpacity
              style={[s.reviewBtn, { width: '100%', alignItems: 'center', opacity: gems >= 10 ? 1 : 0.4 }]}
              disabled={gems < 10}
              onPress={async () => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                setGems(g => g - 10)
                setShowStreakFreeze(false)
                try { await api('/api/streak/freeze', { method: 'POST' }) } catch {}
                Alert.alert('🧊 Freeze activé !', 'Votre streak est protégé pendant 24h.')
              }}
              activeOpacity={0.8}
            >
              <Text style={s.reviewBtnText}>Activer le freeze</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setShowStreakFreeze(false)}>
              <Text style={s.tooltipCloseText}>Annuler</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Password Change Modal */}
      <Modal visible={showPwdModal} transparent animationType="fade" onRequestClose={() => { setShowPwdModal(false); setPwdNew(''); setPwdConfirm(''); setPwdError('') }}>
        <Pressable style={s.tooltipOverlay} onPress={() => { setShowPwdModal(false); setPwdNew(''); setPwdConfirm(''); setPwdError('') }}>
          <Pressable style={[s.tooltipBox, { gap: 14 }]} onPress={e => e.stopPropagation()}>
            <Text style={s.tooltipIcon}>🔐</Text>
            <Text style={s.tooltipTitle}>{t.changePassword}</Text>
            <View style={s.pwdInputWrap}>
              <Text style={s.pwdLabel}>{t.newPassword}</Text>
              <TextInput
                style={s.pwdInput}
                value={pwdNew}
                onChangeText={v => { setPwdNew(v); setPwdError('') }}
                secureTextEntry
                placeholder="••••••••"
                placeholderTextColor={colors.dim}
                autoCapitalize="none"
              />
            </View>
            <View style={s.pwdInputWrap}>
              <Text style={s.pwdLabel}>{t.confirmPassword}</Text>
              <TextInput
                style={s.pwdInput}
                value={pwdConfirm}
                onChangeText={v => { setPwdConfirm(v); setPwdError('') }}
                secureTextEntry
                placeholder="••••••••"
                placeholderTextColor={colors.dim}
                autoCapitalize="none"
              />
            </View>
            {pwdError ? <Text style={s.pwdError}>{pwdError}</Text> : null}
            <TouchableOpacity
              style={[s.reviewBtn, { width: '100%', alignItems: 'center', opacity: pwdSaving ? 0.6 : 1 }]}
              onPress={changePassword}
              disabled={pwdSaving}
              activeOpacity={0.8}
            >
              {pwdSaving
                ? <ActivityIndicator size="small" color="#0A0A0A" />
                : <Text style={s.reviewBtnText}>{t.updateBtn}</Text>
              }
            </TouchableOpacity>
            <TouchableOpacity style={s.tooltipClose} onPress={() => { setShowPwdModal(false); setPwdNew(''); setPwdConfirm(''); setPwdError('') }}>
              <Text style={s.tooltipCloseText}>Annuler</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* DND Hour Picker */}
      <Modal visible={showDndPicker} transparent animationType="fade" onRequestClose={() => setShowDndPicker(false)}>
        <Pressable style={s.tooltipOverlay} onPress={() => setShowDndPicker(false)}>
          <Pressable style={[s.tooltipBox, { gap: 12 }]} onPress={e => e.stopPropagation()}>
            <Text style={s.tooltipTitle}>{dndTarget === 'from' ? 'Début du silence' : 'Fin du silence'}</Text>
            <View style={s.dndGrid}>
              {Array.from({ length: 24 }, (_, i) => (
                <TouchableOpacity
                  key={i}
                  style={[s.dndHourChip, (dndTarget === 'from' ? dndFrom : dndTo) === i && s.dndHourChipActive]}
                  onPress={() => saveDnd(i, i)}
                  activeOpacity={0.7}
                >
                  <Text style={[s.dndHourText, (dndTarget === 'from' ? dndFrom : dndTo) === i && s.dndHourTextActive]}>{i}h</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setShowDndPicker(false)}>
              <Text style={s.tooltipCloseText}>Fermer</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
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

  // XP Bar
  xpHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  leagueBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  leagueBtnIcon: { fontSize: 14 },
  leagueBtnText: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, fontWeight: '700' },
  xpCard: { borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 12, backgroundColor: colors.bg1, padding: 16, gap: 10 },
  xpRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  xpLeft: { gap: 2 },
  xpRight: {},
  xpValue: { fontFamily: 'Courier New', fontSize: 20, fontWeight: '900', color: colors.gold2 },
  xpSub: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 0.5 },
  streakBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(251,146,60,0.1)', borderWidth: 1, borderColor: 'rgba(251,146,60,0.2)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  streakFire: { fontSize: 13 },
  streakCount: { fontFamily: 'Courier New', fontSize: 12, fontWeight: '900', color: '#FB923C' },
  streakLabel: { fontFamily: 'Courier New', fontSize: 8, color: colors.dim, letterSpacing: 0.3 },
  streakFreezeHint: { fontSize: 12, marginLeft: 2 },
  xpTrack: { height: 4, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  xpFill: { height: '100%', borderRadius: 2 },
  xpMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  xpMetaText: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim },
  leagueLink: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.5 },

  // Wallet
  walletCard: { borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 12, backgroundColor: colors.bg1, padding: 16, gap: 12 },
  walletRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  walletMain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  walletEmoji: { fontSize: 32 },
  walletBalance: { fontSize: 28, fontWeight: '900', color: colors.gold2, letterSpacing: -1 },
  walletLabel: { fontSize: 11, color: colors.muted, marginTop: 1 },
  walletRate: { alignItems: 'flex-end' },
  walletRateVal: { fontSize: 16, fontWeight: '700', color: '#4ADE80' },
  walletRateLabel: { fontSize: 10, color: colors.muted },
  walletLink: { paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.border },
  walletLinkText: { fontSize: 12, color: colors.gold2, fontWeight: '600' },

  // Node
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
  p2pHistoryBtn: { marginTop: 8, paddingVertical: 8, alignItems: 'flex-start' },
  p2pHistoryBtnText: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 1 },

  // Stats
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 4 },
  statValue: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  statLabel: { fontFamily: 'Courier New', fontSize: 8.5, letterSpacing: 0.5, color: colors.dim, textAlign: 'center', lineHeight: 12 },

  // Cours profil
  courseRow: { flexDirection: 'row', padding: 12, gap: 12, alignItems: 'center' },
  courseThumb: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  courseThumbIcon: { fontSize: 20 },
  courseInfo: { flex: 1, gap: 4 },
  courseTitle: { fontSize: 13, fontWeight: '700', color: colors.fg, lineHeight: 18 },
  courseMeta: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, letterSpacing: 0.5 },
  courseProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  courseTrack: { flex: 1, height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  courseFill: { height: '100%', borderRadius: 2 },
  coursePct: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, minWidth: 28, textAlign: 'right' },

  // Badges
  badgesHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  badgesCount: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2, letterSpacing: 0.5 },
  badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  badgeCard: { width: '30%', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.bg1, padding: 10, gap: 4, alignItems: 'center' },
  badgeCardLocked: { borderColor: 'rgba(255,255,255,0.05)', backgroundColor: 'rgba(255,255,255,0.02)' },
  badgeLockedWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  badgeLockIcon: { position: 'absolute', fontSize: 10, bottom: -2, right: -4 },
  badgeIcon: { fontSize: 24 },
  badgeLabel: { fontSize: 10, fontWeight: '700', color: colors.fg, textAlign: 'center', marginTop: 2 },
  badgeDesc: { fontFamily: 'Courier New', fontSize: 7.5, color: colors.dim, letterSpacing: 0.2, textAlign: 'center', lineHeight: 11 },

  notifRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 16 },
  notifLabel: { fontSize: 14, color: colors.fg, flex: 1 },

  signOutBtn: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.25)', borderRadius: 12, backgroundColor: 'rgba(255,80,80,0.05)', paddingVertical: 16, alignItems: 'center' },
  signOutText: { color: colors.error, fontSize: 15, fontWeight: '700' },

  // Shared modal overlay
  tooltipOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  tooltipBox: { backgroundColor: colors.bg1, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 24, alignItems: 'center', width: '100%' },

  // Badge tooltip
  tooltipBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 40 },
  tooltipCard: { backgroundColor: colors.bg1, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 24, alignItems: 'center', gap: 10, width: '100%', maxWidth: 280 },
  tooltipIcon: { fontSize: 48 },
  tooltipTitle: { fontSize: 18, fontWeight: '900', color: colors.fg, textAlign: 'center' },
  tooltipDesc: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19 },
  tooltipStatus: { borderRadius: 100, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1 },
  tooltipStatusEarned: { borderColor: 'rgba(74,222,128,0.3)', backgroundColor: 'rgba(74,222,128,0.08)' },
  tooltipStatusLocked: { borderColor: colors.border, backgroundColor: 'transparent' },
  tooltipStatusText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5, fontWeight: '700' },
  tooltipClose: { paddingVertical: 10, paddingHorizontal: 20 },
  reviewBtn: { backgroundColor: colors.gold, borderRadius: 100, paddingHorizontal: 24, paddingVertical: 12 },
  reviewBtnText: { fontWeight: '800', fontSize: 13, color: '#0A0A0A' },
  tooltipCloseText: { color: colors.muted, fontSize: 14 },

  // Language picker modal
  langOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  langSheet: { backgroundColor: colors.bg1, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16, paddingBottom: 36, maxHeight: '60%' },
  langSheetTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted, textAlign: 'center', marginBottom: 16 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 14 },
  langRowActive: { backgroundColor: 'rgba(196,150,58,0.08)' },
  langRowFlag: { fontSize: 22 },
  langRowLabel: { flex: 1, fontSize: 16, color: colors.fg, fontWeight: '600' },
  langRowLabelActive: { color: colors.gold2 },
  langCheck: { fontSize: 16, color: colors.gold2 },

  // Password modal
  pwdInputWrap: { width: '100%', gap: 6 },
  pwdLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted },
  pwdInput: { width: '100%', borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: colors.fg, backgroundColor: colors.bg2 },
  pwdError: { fontFamily: 'Courier New', fontSize: 10, color: colors.error, textAlign: 'center' as const },

  // DND
  dndChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.bg2 },
  dndChipText: { fontFamily: 'Courier New', fontSize: 11, color: colors.gold2 },
  dndGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, justifyContent: 'center' as const, width: '100%' as any },
  dndHourChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg2 },
  dndHourChipActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.15)' },
  dndHourText: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted },
  dndHourTextActive: { color: colors.gold2, fontWeight: '700' as const },
})
