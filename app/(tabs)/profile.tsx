import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Linking,
  ScrollView,
  Image,
  ActivityIndicator,
  TextInput,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  Modal,
  Pressable,
  Switch,
  FlatList,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import * as ImagePicker from 'expo-image-picker'
import * as Haptics from 'expo-haptics'
import Constants from 'expo-constants'
import { router } from 'expo-router'
import { db, api, gemsApi, unlimitedApi, inboxApi, UNLIMITED_PRICE_USD, GEM_LOTS } from '../../lib/api-client'
import { openWalkthrough } from '../../lib/walkthrough'
import { useStripePurchase } from '../../lib/stripe'
import { getDownloadedSize } from '../../lib/downloads'
import { syncOfflineContent, offlineAudioCount } from '../../lib/offlineSync'
import { clearAllCaches } from '../../lib/cache'
import { useProfile } from '../../lib/useProfile'
import { useContribution } from '../../lib/useContribution'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import { badgeImage } from '../../lib/badgeImages'
import { shareViewAsImage } from '../../lib/shareCard'
import { leagueByLevel, leagueLabelKey } from '../../lib/leagues'
import { cacheBusted } from '../../lib/uploadUrl'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2, bg3: palette.surface3,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { getServerStreak } from '../../lib/analytics'
import { useCredits } from '../../lib/CreditsContext'
import OfflineBanner from '../../components/OfflineBanner'
import { useLang } from '../../lib/LanguageContext'
import { LANG_LABELS, LANG_FLAGS, SUPPORTED_LANGS, type Lang } from '../../lib/i18n'
import { useP2PConsent } from '../../lib/useP2PConsent'
import { SkeletonProfile } from '../../components/SkeletonLoader'
import PremiumCTA from '../../components/PremiumCTA'
import Icon from '../../lib/Icon'
import * as dm from '../../lib/dm'
import { BUILD_SHORT } from '../../lib/buildinfo'

type Badge = {
  id: string
  /** Code stable côté DB (ex. five_courses) — clé de mapping vers l'illustration. */
  code?: string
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

/** Mois d'inscription dans la langue de l'utilisateur — `'fr-FR'` était figé. */
function memberSince(iso: string | undefined, locale: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  try {
    return d.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  } catch {
    // Hermes sans `Intl` complet : une locale inconnue lève au lieu de se replier.
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  }
}

// Illustrations de ligue. Volontairement INCOMPLET : Obsidian (level 6) n'a pas d'asset
// dédié. Une entrée manquante ⇒ on rend l'icône vectorielle de la ligue, jamais la
// vignette d'une AUTRE ligue. Les noms/couleurs vivent dans `lib/leagues.ts`.
const LEAGUE_IMAGES: Record<number, any> = {
  1: require('../../assets/leagues/league_1_bronze.jpg'),
  2: require('../../assets/leagues/league_2_silver.jpg'),
  3: require('../../assets/leagues/league_3_gold.jpg'),
  4: require('../../assets/leagues/league_4_platinum.jpg'),
  5: require('../../assets/leagues/league_5_diamond.jpg'),
}

export default function ProfileScreen() {
  const { t, lang, setLang } = useLang()
  const { profile, email, userId, loading, refresh, displayName, initials, contribution } = useProfile()

  const contrib = useContribution()
  const { optedIn: p2pOptedIn, toggle: toggleP2P } = useP2PConsent()
  const { buyWithStripe } = useStripePurchase()
  const [downloadSize, setDownloadSize] = useState('...')
  const [offlineCount, setOfflineCount] = useState(0)
  const [syncing, setSyncing] = useState(false)
  // On garde l'ISO brut, pas la chaîne rendue : sinon la date restait dans la langue
  // active au montage et ne suivait plus le sélecteur de langue.
  const [memberSinceIso, setMemberSinceIso] = useState<string | null>(null)
  const [lessonsCount, setLessonsCount] = useState(0)
  const [streak, setStreak] = useState(0)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  // Horodatage du dernier envoi d'avatar — casse le cache image de RN (cf. uploadAvatar).
  const [avatarVersion, setAvatarVersion] = useState(0)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})

  // % de remplissage du profil : part des champs clés renseignés (photo, nom, tél, pays, adresse).
  // En mode édition, on s'appuie sur le brouillon (`draft`) pour que le % réagisse
  // IMMÉDIATEMENT à la saisie, avant même la sauvegarde ; sinon on lit le profil enregistré.
  // (déclaré après `editing`/`draft` pour éviter une lecture en zone morte temporelle).
  const fieldValue = (key: string, fallback?: string) =>
    (editing && draft[key] !== undefined ? draft[key] : (fallback ?? '')).trim()
  const profileFields = [
    { key: 'avatar', filled: !!profile?.avatar_url, label: 'photo' },
    { key: 'first_name', filled: !!fieldValue('first_name', profile?.first_name ?? ''), label: t.firstName.toLowerCase() },
    { key: 'last_name', filled: !!fieldValue('last_name', profile?.last_name ?? ''), label: t.lastName.toLowerCase() },
    { key: 'phone', filled: !!fieldValue('phone', profile?.phone ?? ''), label: t.phone.toLowerCase() },
    { key: 'country', filled: !!fieldValue('country', profile?.country ?? ''), label: t.country.toLowerCase() },
    { key: 'address', filled: !!(fieldValue('address', profile?.address ?? '') || (profile as any)?.city), label: t.address.toLowerCase() },
  ]
  const profileCompletion = Math.round(
    (profileFields.filter(f => f.filled).length / profileFields.length) * 100
  )
  const missingFields = profileFields.filter(f => !f.filled).map(f => f.label)

  const [badges, setBadges] = useState<Badge[]>([])
  const [xpData, setXpData] = useState<XPData | null>(null)
  const [completedCourses, setCompletedCourses] = useState<CourseProgress[]>([])
  const [tooltipBadge, setTooltipBadge] = useState<BadgeTooltip>(null)
  // Réf de capture du badge (image partageable). Croissance organique : un badge
  // gagné qu'on montre à ses amis ramène des inscrits (helper lib/shareCard).
  const badgeShareRef = useRef<any>(null)
  async function shareBadge() {
    const b = tooltipBadge
    if (!b?.earned) return
    Haptics.selectionAsync()
    const fallback = `🏅 ${b.label} — Marcus Vance Network\n${b.description ?? ''}\nmarcusvance.com`
    await shareViewAsImage(badgeShareRef, fallback, b.label)
  }
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean> | null>(null)
  const [showLangPicker, setShowLangPicker] = useState(false)
  const { credits, refresh: refreshCredits } = useCredits() // solde partagé (source unique)
  const [inboxUnread, setInboxUnread] = useState(0)
  const [dmUnread, setDmUnread] = useState(0)
  const [earnRate, setEarnRate] = useState<{ credits_per_p2p_hour: number; total_content_credits: number } | null>(null)
  const [gems, setGems] = useState(0)
  const [isUnlimited, setIsUnlimited] = useState(false)
  const [showGemsStore, setShowGemsStore] = useState(false)
  const [managingPurchases, setManagingPurchases] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [purchasingGemIdx, setPurchasingGemIdx] = useState<number | null>(null)
  const [xpBreakdownVisible, setXpBreakdownVisible] = useState(false)
  const [showStreakFreeze, setShowStreakFreeze] = useState(false)
  const [showDndPicker, setShowDndPicker] = useState(false)
  const [dndTarget, setDndTarget] = useState<'from' | 'to'>('from')
  const [dndFrom, setDndFrom] = useState(22)
  const [dndTo, setDndTo] = useState(7)

  const loadCredits = useCallback(async () => {
    try {
      await refreshCredits() // solde via le contexte partagé
      const rate = await api('/api/credits/rate').catch(() => null)
      if (rate) setEarnRate(rate)
    } catch {}
  }, [refreshCredits])

  const loadInbox = useCallback(async () => {
    try { setInboxUnread(await inboxApi.unreadCount()) } catch {}
  }, [])

  const loadDm = useCallback(async () => {
    try { setDmUnread(await dm.totalUnread()) } catch {}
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
        // /api/badges renvoie `name` (colonne DB), pas `label` → sinon titre vide.
        setBadges(badgeRes.value.map((b: any) => ({ ...b, label: b.label ?? b.name ?? '' })))
      }
      if (xpRes.status === 'fulfilled' && xpRes.value) {
        // /api/profile/xp renvoie { xp, streak_days, league_level, xp_this_week } — PAS
        // { level, league, league_icon, xp_to_next }. Sans normalisation : barre toujours
        // 0 %, dénominateur "100", icône toujours 🏅, nom de ligue vide, niveau toujours 1.
        // Les ligues sont par RANG hebdo (pas seuil XP) → la barre = progression vers le
        // prochain palier de 500 XP (fonction honnête de l'XP réel, découplée de la ligue).
        const raw: any = xpRes.value
        const meta = leagueByLevel(raw.league_level)
        const xp = Number(raw.xp ?? 0)
        setXpData({
          xp,
          level: meta.level,
          league: meta.name,
          league_icon: meta.icon,
          xp_to_next: (Math.floor(xp / 500) + 1) * 500,
        })
        // Streak SERVEUR = source de vérité (la même que le gel et le rappel push).
        // /api/profile/xp porte déjà `streak_days` : on aligne l'affichage dessus au
        // lieu de la série CLIENT (SecureStore) qui divergeait et se perdait au
        // changement d'appareil. Cf. analytics.getServerStreak.
        const sd = Number(raw.streak_days)
        if (Number.isFinite(sd) && sd >= 0) setStreak(sd)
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
    } catch (e: any) {
      // Échec serveur/réseau : on annule le changement optimiste (le switch revient à
      // son état réel) et on prévient l'utilisateur au lieu d'un faux « enregistré ».
      setNotifPrefs(prev => prev ? { ...prev, [key]: !value } : { [key]: !value })
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.error, e?.message || t.errUnknown)
    }
  }, [t])

  const renderLangItem = useCallback(({ item }: { item: string }) => (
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
  ), [lang, setLang])

  // L'auth de cette app est un FastAPI maison : il n'existe AUCUN endpoint de
  // changement direct de mot de passe. La seule réinitialisation supportée passe
  // par la question de sécurité (flux /(auth)/forgot-password). On y redirige
  // donc au lieu d'appeler db.auth.updateUser({ password }) qui était un
  // no-op (le shim ignore `password` et ne PATCH que les données de profil).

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
    getDownloadedSize().then(setDownloadSize).catch(() => {})
    offlineAudioCount().then(setOfflineCount).catch(() => {})
    getServerStreak().then(setStreak).catch(() => {})
    loadBadgesAndXP()
    loadCredits()
    loadGems()
    loadInbox()
    loadDm()
    db.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      if (user.created_at) setMemberSinceIso(user.created_at)
      const { data: prog } = await db
        .from('lesson_progress').select('lesson_id').eq('user_id', user.id)
      setLessonsCount(Array.isArray(prog) ? prog.length : 0)
    }).catch(() => {})
  }, [loadBadgesAndXP])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await Promise.all([refresh(), contrib.refresh(), loadBadgesAndXP(), loadCredits(), loadGems(), loadInbox(), loadDm()])
      getDownloadedSize().then(setDownloadSize).catch(() => {})
      offlineAudioCount().then(setOfflineCount).catch(() => {})
    } catch {} finally {
      setRefreshing(false)
    }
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
    const { error } = await db.from('profiles').upsert({
      id: userId,
      first_name: draft.first_name?.trim() || null,
      last_name: draft.last_name?.trim() || null,
      phone: draft.phone?.trim() || null,
      country: draft.country?.trim() || null,
      address: draft.address?.trim() || null,
    })
    setSaving(false)
    if (error) { Alert.alert(t.error, error.message); return }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    await refresh()
    setEditing(false)
    Alert.alert(`✓ ${t.cpSuccessTitle}`, t.cpSuccessMsg)
  }

  async function pickAvatar() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(t.regPermDeniedTitle); return }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, aspect: [1, 1], quality: 0.75,
    })
    if (result.canceled || !result.assets[0]) return
    uploadAvatar(result.assets[0])
  }

  /**
   * Extension inerte acceptée par `POST /api/upload` (`_ALLOWED_IMAGE_EXTS`). Le
   * backend rejette tout le reste en 400 : on s'aligne AVANT d'envoyer plutôt que
   * de laisser l'utilisateur découvrir l'erreur après le téléversement.
   * `uri.split('.').pop()` ne suffit pas : sur Android un `content://…` n'a pas
   * d'extension et rendait `contentType: "image/content://media/42"`.
   */
  function avatarExt(asset: ImagePicker.ImagePickerAsset): string {
    const ALLOWED = ['png', 'jpg', 'jpeg', 'webp', 'gif']
    const fromMime = (asset.mimeType ?? '').toLowerCase().split('/')[1]?.split(';')[0]
    const fromName = (asset.fileName ?? asset.uri).toLowerCase().split('?')[0].split('.').pop() ?? ''
    return ALLOWED.find(e => e === fromMime) ?? ALLOWED.find(e => e === fromName) ?? 'jpg'
  }

  async function uploadAvatar(asset: ImagePicker.ImagePickerAsset) {
    if (!userId) return
    setUploadingAvatar(true)
    try {
      // On confie l'URI à FormData : React Native lit et streame le fichier lui-même.
      // L'ancienne voie (base64 → Uint8Array → FormData) ne pouvait PAS marcher : RN
      // n'encode en pièce jointe que `{uri,name,type}` et sérialisait le tableau
      // d'octets en texte, d'où un 422 systématique sur `file: UploadFile = File(...)`.
      const ext = avatarExt(asset)
      const file = { uri: asset.uri, name: `${userId}.${ext}`, type: `image/${ext === 'jpg' ? 'jpeg' : ext}` }
      const { data, error } = await db.storage.from('profiles').upload(`avatars/${file.name}`, file)
      if (error) throw error
      // Le backend écrit lui-même `avatar_url` pour le bucket `profiles` et renvoie
      // l'URL publique définitive. `upsert` n'est qu'un repli si elle manque.
      const publicUrl = data?.url ?? db.storage.from('profiles').getPublicUrl(data?.path ?? file.name).data.publicUrl
      if (!data?.url) await db.from('profiles').upsert({ id: userId, avatar_url: publicUrl })
      // Le fichier garde le même nom d'un envoi à l'autre (`{user_id}.{ext}`) : à URI
      // identique, `<Image>` ressert sa copie en cache et la NOUVELLE photo n'apparaît
      // jamais. On horodate l'affichage — sans polluer l'URL stockée en base.
      setAvatarVersion(Date.now())
      await refresh()
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.avatarUploadError, e?.message || t.errUnknown)
    } finally { setUploadingAvatar(false) }
  }

  async function handleManagePurchases() {
    setManagingPurchases(true)
    try {
      const res = await api('/api/stripe/portal', { method: 'POST' })
      if (res?.url) {
        await Linking.openURL(res.url)
      } else {
        Alert.alert(t.error, t.managePurchasesError)
      }
    } catch {
      Alert.alert(t.error, t.managePurchasesError)
    } finally {
      setManagingPurchases(false)
    }
  }

  async function handleSignOut() {
    Alert.alert(t.logout, t.logoutConfirm, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.profileSignOut, style: 'destructive',
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
          await clearAllCaches()
          await db.auth.signOut()
          router.replace('/(auth)/login' as any)
        },
      },
    ])
  }

  // Suppression de compte (RGPD Art. 17 + exigence App Store 5.1.1(v) / Google Play).
  // Double confirmation destructive → appelle DELETE /auth/me (purge définitive côté
  // serveur), puis nettoie l'appareil et renvoie à l'écran de connexion.
  async function performAccountDeletion() {
    setDeletingAccount(true)
    try {
      await api('/auth/me', { method: 'DELETE' })
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      await clearAllCaches()
      await db.auth.signOut()
      router.replace('/(auth)/login' as any)
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert(t.error, e?.message || t.deleteAccountError)
    } finally {
      setDeletingAccount(false)
    }
  }

  function handleDeleteAccount() {
    // 1re confirmation : avertissement + irréversibilité.
    Alert.alert(t.deleteAccountConfirmTitle, t.deleteAccountConfirmMsg, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.deleteAccountContinue, style: 'destructive',
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
          // 2e confirmation : dernière barrière avant la purge définitive.
          Alert.alert(t.deleteAccountFinalTitle, t.deleteAccountFinalMsg, [
            { text: t.cancel, style: 'cancel' },
            { text: t.deleteAccountBtn, style: 'destructive', onPress: performAccountDeletion },
          ])
        },
      },
    ])
  }

  if (loading) {
    return (
      <Screen>
        <SkeletonProfile />
      </Screen>
    )
  }

  // Determine displayed badges: server badges if available, else local fallback
  const displayBadges: Badge[] = badges.length > 0 ? badges : [
    { id: 'pioneer', icon: profile?.license_key ? '🔑' : '○', label: t.badgePioneerLabel, description: t.badgePioneerDesc, earned: !!profile?.license_key },
    { id: 'p2p-25', icon: contrib.score >= 25 ? '🌱' : '○', label: t.badgeBeginnerLabel, description: t.badgeBeginnerDesc, earned: contrib.score >= 25 },
    { id: 'p2p-50', icon: contrib.score >= 50 ? '⚡' : '○', label: t.badgeContributorLabel, description: t.badgeContributorDesc, earned: contrib.score >= 50 },
    { id: 'p2p-75', icon: contrib.score >= 75 ? '👑' : '○', label: t.badgeChampionLabel, description: t.badgeChampionDesc, earned: contrib.score >= 75 },
    { id: 'lesson-1', icon: lessonsCount >= 1 ? '📚' : '○', label: t.badgeFirstLessonLabel, description: t.badgeFirstLessonDesc, earned: lessonsCount >= 1 },
    { id: 'lesson-10', icon: lessonsCount >= 10 ? '🎓' : '○', label: t.badgeStudiousLabel, description: t.badgeStudiousDesc, earned: lessonsCount >= 10 },
    { id: 'streak-3', icon: streak >= 3 ? '🔥' : '○', label: t.badgeOnFireLabel, description: t.badgeOnFireDesc, earned: streak >= 3 },
    { id: 'streak-7', icon: streak >= 7 ? '⭐' : '○', label: t.badgeRegularLabel, description: t.badgeRegularDesc, earned: streak >= 7 },
  ]

  const earnedCount = displayBadges.filter(b => b.earned).length
  const nextBadge = displayBadges.find(b => !b.earned) ?? null

  // Accès total au catalogue (illimité/premium) → aucun gem à débloquer : on masque
  // la VENTE de gems (trompeuse pour ces comptes). `isUnlimited` vient de l'API ;
  // on couvre aussi le `plan` du profil au cas où le statut API serait en retard.
  const plan = (profile?.plan ?? '').toLowerCase()
  const hasFullAccess = isUnlimited || plan === 'unlimited' || plan === 'premium'
  // Seuls les abonnements RÉCURRENTS se gèrent dans le portail Stripe. Les achats
  // ponctuels (gems, illimité à vie) ne sont PAS des abonnements → pas de « gérer mon
  // abonnement » trompeur pour eux.
  //
  // On liste les plans à PAIEMENT UNIQUE, pas les plans récurrents : l'app ne vend plus
  // aucun abonnement, mais des comptes portent encore un plan mensuel hérité. Les nommer
  // ici les aurait fait disparaître avec le produit — et un ancien abonné se serait
  // retrouvé sans aucun moyen de RÉSILIER depuis l'app.
  const PLANS_PAIEMENT_UNIQUE = ['', 'free', 'none', 'unlimited', 'premium', 'gems']
  const hasRecurringSub = !PLANS_PAIEMENT_UNIQUE.includes(plan)
  const league = xpData ? leagueByLevel(xpData.level) : null
  const leagueColor = league?.color ?? colors.gold2
  const xpPct = xpData && xpData.xp_to_next > 0 ? Math.min(100, Math.round((xpData.xp / xpData.xp_to_next) * 100)) : 0
  const avatarUri = profile?.avatar_url ? cacheBusted(profile.avatar_url, avatarVersion) : null
  const memberSinceDate = memberSince(memberSinceIso ?? undefined, lang)

  return (
    <Screen header={<OfflineBanner />}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Header */}
        <ScreenHeader
          eyebrow={t.profileSettings.toUpperCase()}
          title={profile?.first_name ? `${t.homeGreeting}, ${profile.first_name}` : t.profileTitle}
          right={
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
          }
        />

        {/* Avatar */}
        <View style={s.avatarSection}>
          <TouchableOpacity style={s.avatarWrap} onPress={pickAvatar} disabled={uploadingAvatar}>
            {uploadingAvatar
              ? <View style={s.avatarPlaceholder}><ActivityIndicator color={colors.gold} /></View>
              : avatarUri
                ? <Image source={{ uri: avatarUri }} style={s.avatar} />
                : <View style={s.avatarPlaceholder}><Text style={s.avatarInitials}>{initials}</Text></View>
            }
            <View style={s.cameraBtn}><Icon name="photo" size={13} /></View>
          </TouchableOpacity>
          <Text style={s.avatarName}>{displayName || email}</Text>
          <Text style={s.avatarPlan}>{profile?.plan?.toUpperCase() ?? 'MEMBER'}</Text>

          {/* Complétion du profil — n'apparaît que si incomplet (incite à ajouter photo, etc.) */}
          {profileCompletion < 100 && (
            <View
              style={s.completionWrap}
              accessibilityRole="progressbar"
              accessibilityLabel={t.profileCompletionA11y.replace('{{n}}', String(profileCompletion))}
            >
              <View style={s.completionHeader}>
                <Text style={s.completionLabel}>
                  {t.profileCompletion}
                </Text>
                <Text style={s.completionPct}>{profileCompletion}%</Text>
              </View>
              <View style={s.completionTrack}>
                <View style={[s.completionFill, { width: `${profileCompletion}%` }]} />
              </View>
              {missingFields.length > 0 && (
                <Text style={s.completionMissing} numberOfLines={2}>
                  {t.profileCompleteMissing} : {missingFields.join(', ')}
                </Text>
              )}
            </View>
          )}
        </View>

        {/* XP Bar + League */}
        <View style={s.group}>
          <View style={s.xpHeader}>
            <Text style={s.groupLabel}>{t.xpTitle.toUpperCase()}</Text>
            <TouchableOpacity
              style={[s.leagueBtn, { borderColor: leagueColor + '40', backgroundColor: leagueColor + '10' }]}
              onPress={() => router.push('/(tabs)/league' as any)}
            >
              {league && LEAGUE_IMAGES[league.level]
                ? <Image source={LEAGUE_IMAGES[league.level]} style={s.leagueBtnImg} />
                : <Icon name={league ? 'hexagon' : 'rosette'} size={18} color={leagueColor} />}
              <Text style={[s.leagueBtnText, { color: leagueColor }]}>
                {league ? (t[leagueLabelKey(league) as keyof typeof t] as string) ?? league.name : t.leagueBronze}
              </Text>
            </TouchableOpacity>
          </View>

          {/* S'abonner — rend le paiement atteignable (masqué si déjà abonné) */}
          <PremiumCTA style={{ marginBottom: 18 }} />

          <View style={s.xpCard}>
            <View style={s.xpRow}>
              <TouchableOpacity style={s.xpLeft} onPress={() => { Haptics.selectionAsync(); setXpBreakdownVisible(true) }} activeOpacity={0.7}>
                <Text style={s.xpValue}>{xpData?.xp ?? 0} XP</Text>
                <Text style={s.xpSub}>{t.xpProgress} →</Text>
              </TouchableOpacity>
              <View style={s.xpRight}>
                {/* Streak + freeze */}
                <TouchableOpacity
                  style={s.streakBadge}
                  onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setShowStreakFreeze(true) }}
                  delayLongPress={500}
                  accessibilityRole="button"
                  accessibilityLabel={t.streakBadgeA11y.replace('{{n}}', String(streak))}
                >
                  <Icon name="streak" size={14} />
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
              <TouchableOpacity onPress={() => router.push('/(tabs)/league' as any)}>
                <Text style={[s.leagueLink, { color: leagueColor }]}>{t.leagueViewBtn} →</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Wallet Crédits */}
        <View style={s.group}>
          <View style={s.groupLabelRow}>
            <Icon name="credits" size={13} color={palette.brandLight} />
            <Text style={[s.groupLabel, { marginBottom: 0 }]}>{t.walletTitle.replace(/[🪙️\s]+$/u, '')}</Text>
          </View>
          <View style={s.walletCard}>
            <View style={s.walletRow}>
              <View style={s.walletMain}>
                <Icon name="credits" size={32} />
                <View>
                  <Text style={s.walletBalance}>{credits}</Text>
                  <Text style={s.walletLabel}>{t.walletCredits}</Text>
                </View>
              </View>
              {earnRate?.credits_per_p2p_hour != null && (
                <View style={s.walletRate}>
                  <Text style={s.walletRateVal}>+{Number(earnRate.credits_per_p2p_hour).toFixed(1)}</Text>
                  <View style={s.walletRateLabelRow}>
                    <Icon name="credits" size={11} color={palette.muted} />
                    <Text style={s.walletRateLabel}>/h P2P</Text>
                  </View>
                </View>
              )}
            </View>
            <TouchableOpacity
              style={s.walletLink}
              onPress={() => router.push('/credits-history' as any)}
              activeOpacity={0.7}
            >
              <Text style={s.walletLinkText}>{t.creditsHistory} →</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Wallet Gems 💎 */}
        <View style={s.group}>
          <View style={s.groupLabelRow}>
            <Icon name="gems" size={13} color={palette.brandLight} />
            <Text style={[s.groupLabel, { marginBottom: 0 }]}>{t.gemsTitle.replace(/[💎️\s]+$/u, '')}</Text>
          </View>
          {hasFullAccess ? (
            <View style={[s.walletCard, { borderColor: 'rgba(250,204,21,0.4)' }]}>
              <View style={s.walletRow}>
                <View style={s.walletMain}>
                  <Icon name="bolt" size={32} color="#FACC15" />
                  <View>
                    <Text style={[s.walletBalance, { color: '#FACC15' }]}>{t.unlimitedLabel}</Text>
                    <Text style={s.walletLabel}>{t.unlimitedCatalogAccess}</Text>
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View style={[s.walletCard, { borderColor: 'rgba(196,150,58,0.35)' }]}>
              <View style={s.walletRow}>
                <View style={s.walletMain}>
                  <Icon name="gems" size={32} color={palette.brandLight} />
                  <View>
                    <Text style={[s.walletBalance, { color: palette.brandLight }]}>{gems}</Text>
                    <Text style={s.walletLabel}>{t.gemsAvailable}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[s.walletLink, { marginBottom: 0, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(196,150,58,0.15)' }]}
                  onPress={() => setShowGemsStore(true)}
                  activeOpacity={0.7}
                >
                  <Text style={[s.walletLinkText, { color: palette.brandLight }]}>{t.buyGemsBtn}</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <View style={{ flex: 1, backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 10, padding: 10, alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <Text style={{ fontFamily: fontFamily.sansBold, color: palette.brandLight, fontSize: 13 }}>2</Text>
                    <Icon name="gems" size={13} color={palette.brandLight} />
                  </View>
                  <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 10, marginTop: 2 }}>{t.perCourse}</Text>
                </View>
                <View style={{ flex: 1, backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 10, padding: 10, alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <Text style={{ fontFamily: fontFamily.sansBold, color: palette.brandLight, fontSize: 13 }}>1</Text>
                    <Icon name="gems" size={13} color={palette.brandLight} />
                  </View>
                  <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 10, marginTop: 2 }}>{t.perPodcastSeries}</Text>
                </View>
                <TouchableOpacity
                  style={{ flex: 1, backgroundColor: 'rgba(250,204,21,0.12)', borderRadius: 10, padding: 10, alignItems: 'center' }}
                  onPress={() => setShowGemsStore(true)}
                  activeOpacity={0.7}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <Icon name="bolt" size={13} color="#FACC15" />
                    <Text style={{ fontFamily: fontFamily.sansBold, color: '#FACC15', fontSize: 13 }}>$299</Text>
                  </View>
                  <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 10, marginTop: 2 }}>{t.lifetimeAccess}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Portail Stripe : UNIQUEMENT pour un abonnement récurrent (plans hérités).
              Les achats ponctuels (gems, illimité) n'ont pas d'abonnement à gérer → on ne
              montre pas d'entrée trompeuse « gérer mon abonnement ». */}
          {hasRecurringSub && (
            <TouchableOpacity
              style={s.managePurchasesBtn}
              onPress={handleManagePurchases}
              activeOpacity={0.7}
              disabled={managingPurchases}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name="invoice" size={16} />
                <Text style={s.managePurchasesBtnText}>
                  {managingPurchases ? t.managePurchasesLoading : t.managePurchases}
                </Text>
              </View>
              <Text style={s.managePurchasesBtnSub}>{t.managePurchasesSub}</Text>
            </TouchableOpacity>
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
              <Text style={s.p2pHistoryBtnText}>{t.shopSeeContributions} →</Text>
            </TouchableOpacity>
            <View style={s.p2pToggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.p2pToggleLabel}>{t.p2pConsentToggleLabel}</Text>
                <Text style={s.p2pToggleSub}>{t.p2pConsentToggleSub}</Text>
              </View>
              <Switch
                value={p2pOptedIn}
                onValueChange={v => { Haptics.selectionAsync(); toggleP2P(v) }}
                trackColor={{ false: colors.bg2, true: colors.gold }}
                thumbColor={p2pOptedIn ? colors.gold2 : colors.dim}
              />
            </View>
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
                {t.profileCoursesDone.replace('{{n}}', String(completedCourses.filter(c => c.is_completed).length))}
                {' · '}
                {t.profileCoursesInProgress.replace('{{n}}', String(completedCourses.filter(c => !c.is_completed).length))}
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
            {displayBadges.map(badge => {
              // Illustration dédiée si mappée (code DB > id), sinon repli emoji.
              const img = badgeImage(badge.code ?? badge.id)
              return (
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
                  img
                    ? <Image source={img} style={s.badgeImg} />
                    : <Text style={s.badgeIcon}>{badge.icon}</Text>
                ) : (
                  <View style={s.badgeLockedWrap}>
                    {img
                      ? <Image source={img} style={[s.badgeImg, s.badgeImgLocked]} />
                      : <Text style={[s.badgeIcon, { opacity: 0.2 }]}>{badge.icon !== '○' ? badge.icon : '🏅'}</Text>}
                    <Icon name="lock" size={13} style={s.badgeLockIcon} />
                  </View>
                )}
                <Text style={[s.badgeLabel, !badge.earned && { color: colors.muted }]}>{badge.label}</Text>
                <Text style={s.badgeDesc}>{badge.description}</Text>
              </TouchableOpacity>
              )
            })}
          </View>
          {/* Prochaine étape : badge non débloqué le plus proche */}
          {nextBadge && (
            <View style={s.nextBadgeCard}>
              {badgeImage(nextBadge.code ?? nextBadge.id)
                ? <Image source={badgeImage(nextBadge.code ?? nextBadge.id)!} style={s.nextBadgeImg} />
                : <Text style={s.nextBadgeIcon}>{nextBadge.icon !== '○' ? nextBadge.icon : '🏅'}</Text>}
              <View style={{ flex: 1 }}>
                <Text style={s.nextBadgeLabel}>{t.profileNextStep} : {nextBadge.label}</Text>
                <Text style={s.nextBadgeDesc}>{nextBadge.description}</Text>
              </View>
            </View>
          )}
        </View>

        {/* Navigation rapide */}
        <View style={s.group}>
          <View style={s.card}>
            <TouchableOpacity
              style={[rs.row]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/messages' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="chat" size={18} />
                <Text style={rs.label}>Messages</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {dmUnread > 0 && (
                  <View style={s.inboxBadge}>
                    <Text style={s.inboxBadgeText}>{dmUnread > 9 ? '9+' : dmUnread}</Text>
                  </View>
                )}
                <Text style={rs.actionText}>→</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/inbox' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="mail" size={18} />
                <Text style={rs.label}>{t.inboxTitle}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {inboxUnread > 0 && (
                  <View style={s.inboxBadge}>
                    <Text style={s.inboxBadgeText}>{inboxUnread > 9 ? '9+' : inboxUnread}</Text>
                  </View>
                )}
                <Text style={rs.actionText}>→</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/messages' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="chat" size={18} />
                <Text style={rs.label}>{t.dmTitle}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/referral' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="gift" size={18} />
                <Text style={rs.label}>{t.referralProfileLink}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/(tabs)/league' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="trophy" size={18} />
                <Text style={rs.label}>{t.leagueTitle}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/(tabs)/blog' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="edit" size={18} />
                <Text style={rs.label}>Blog</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/faq' as any) }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="help" size={18} />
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
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); openWalkthrough() }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="compass" size={18} />
                <Text style={rs.label}>{t.guideReplay}</Text>
              </View>
              <Text style={rs.actionText}>→</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Editable fields */}
        <View style={s.group}>
          <Text style={s.groupLabel}>{t.profileAccount.toUpperCase()}</Text>
          <View style={s.card}>
            <EditRow label={t.firstName} value={editing ? draft.first_name : (profile?.first_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, first_name: v }))} placeholder={t.cpFirstNamePlaceholder} />
            <EditRow label={t.lastName} value={editing ? draft.last_name : (profile?.last_name ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, last_name: v }))} placeholder={t.cpLastNamePlaceholder} />
            <StaticRow label={t.email} value={email} />
            <TouchableOpacity
              style={[rs.row, { borderTopWidth: 1, borderTopColor: colors.border }]}
              onPress={() => { Haptics.selectionAsync(); router.push('/(auth)/forgot-password' as any) }}
            >
              <Text style={rs.label}>{t.password}</Text>
              <Text style={rs.actionText}>{t.edit} →</Text>
            </TouchableOpacity>
            <EditRow label={t.phone} value={editing ? draft.phone : (profile?.phone ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, phone: v }))} keyboardType="phone-pad" placeholder={t.cpPhonePlaceholder} />
            <EditRow label={t.country} value={editing ? draft.country : (profile?.country ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, country: v }))} placeholder={t.profileCountryPlaceholder} />
            <EditRow label={t.address} value={editing ? draft.address : (profile?.address ?? '')} editing={editing} onChange={v => setDraft(d => ({ ...d, address: v }))} placeholder={t.cpAddressPlaceholder} last />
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
            <StaticRow label={t.profileOfflineEpisodes} value={t.profileEpisodesCount.replace('{{n}}', String(offlineCount))} />
            {/* La version seule ne dit pas QUEL code tourne : deux APK « 1.8.43 » peuvent porter
                des bundles differents. Le commit, lui, le dit — et il est lisible depuis l'appareil. */}
            <StaticRow
              label={t.profileVersion}
              value={`${Constants.expoConfig?.version ?? '1.0.0'} · ${BUILD_SHORT}`}
              mono
            />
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
                Alert.alert(`✅ ${t.syncSuccess}`, t.syncDoneMsg.replace('{{n}}', String(count)))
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
                  <Text style={s.notifLabel}>{t.profileDnd}</Text>
                  <Text style={{ fontFamily: fontFamily.mono, fontSize: 10, color: colors.dim }}>{dndFrom}h – {dndTo}h</Text>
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

        {/* Sign out + suppression de compte */}
        <View style={s.group}>
          <TouchableOpacity style={s.signOutBtn} onPress={handleSignOut} accessibilityRole="button">
            <Text style={s.signOutText}>{t.profileSignOut}</Text>
          </TouchableOpacity>
          {/* Exigée par App Store 5.1.1(v) et Google Play : la suppression doit être
              atteignable dans l'app, pas seulement promise par les CGU/confidentialité. */}
          <TouchableOpacity
            style={[s.deleteAccountBtn, deletingAccount && s.deleteAccountBtnBusy]}
            onPress={handleDeleteAccount}
            disabled={deletingAccount}
            accessibilityRole="button"
            accessibilityLabel={t.deleteAccountBtn}
            accessibilityState={{ disabled: deletingAccount, busy: deletingAccount }}
          >
            {deletingAccount
              ? <ActivityIndicator size="small" color={palette.negative} />
              : <Text style={s.deleteAccountText}>{t.deleteAccountBtn}</Text>}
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
              renderItem={renderLangItem}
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
            {/* Bloc capturé pour le partage image : visuel + titre + desc + statut,
                SANS les boutons (qui ne doivent pas apparaître dans l'image partagée). */}
            <View ref={badgeShareRef} collapsable={false} style={s.tooltipShareArea}>
              {badgeImage(tooltipBadge?.code ?? tooltipBadge?.id)
                ? <Image source={badgeImage(tooltipBadge?.code ?? tooltipBadge?.id)!} style={s.tooltipImg} />
                : <Text style={s.tooltipIcon}>{tooltipBadge?.icon !== '○' ? tooltipBadge?.icon : '🏅'}</Text>}
              <Text style={s.tooltipTitle}>{tooltipBadge?.label}</Text>
              <Text style={s.tooltipDesc}>{tooltipBadge?.description}</Text>
              <View style={[s.tooltipStatus, tooltipBadge?.earned ? s.tooltipStatusEarned : s.tooltipStatusLocked]}>
                <Text style={[s.tooltipStatusText, tooltipBadge?.earned ? { color: '#4ADE80' } : { color: colors.dim }]}>
                  {tooltipBadge?.earned ? `✓ ${t.badgesEarned}` : `🔒 ${t.badgesLocked}`}
                </Text>
              </View>
            </View>
            {/* Partage réservé aux badges GAGNÉS (montrer une réussite réelle). */}
            {tooltipBadge?.earned && (
              <TouchableOpacity style={s.tooltipShareBtn} onPress={shareBadge} activeOpacity={0.85}>
                <Icon name="share" size={15} color={palette.onBrand} />
                <Text style={s.tooltipShareText}>{t.courseShareAchievement}</Text>
              </TouchableOpacity>
            )}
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
            <Text style={{ fontFamily: fontFamily.sansBlack, color: palette.brandLight, fontSize: 22, marginBottom: 4 }}>{t.gemsStoreTitle}</Text>
            <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 13, marginBottom: 20 }}>{t.gemsStoreDesc}</Text>
            {GEM_LOTS.map((lot, i) => (
              <TouchableOpacity
                key={i}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: purchasingGemIdx === i ? palette.brandLight : 'rgba(196,150,58,0.25)' }}
                onPress={async () => {
                  setPurchasingGemIdx(i)
                  const result = await buyWithStripe(
                    { type: 'gems', lot_index: i, gems: lot.gems, price_usd: lot.price_usd },
                    { first_name: profile?.first_name, last_name: profile?.last_name, email }
                  )
                  setPurchasingGemIdx(null)
                  if (result.ok) {
                    await loadGems()
                    Alert.alert(`✅ ${t.purchaseSuccessTitle}`, t.gemsPurchaseSuccessMsg.replace('{{n}}', String(lot.gems)))
                    setShowGemsStore(false)
                  } else if (result.error !== 'cancelled') {
                    Alert.alert(t.error, result.error || t.purchaseFailed)
                  }
                }}
                activeOpacity={0.8}
              >
                <View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ fontFamily: fontFamily.sansBold, color: palette.brandLight, fontSize: 18 }}>{lot.gems}</Text>
                    <Icon name="gems" size={16} color={palette.brandLight} />
                  </View>
                  <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 12 }}>
                    {(['Starter', 'Standard', 'Pro', 'Elite'])[i]}
                  </Text>
                </View>
                <Text style={{ fontFamily: fontFamily.sansXBold, color: '#FACC15', fontSize: 20 }}>
                  {purchasingGemIdx === i ? '⏳' : `$${lot.price_usd}`}
                </Text>
              </TouchableOpacity>
            ))}

            {/* Séparateur */}
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.07)', marginVertical: 14 }} />

            {/* Accès Illimité ⚡ */}
            {isUnlimited ? (
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(250,204,21,0.08)', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: 'rgba(250,204,21,0.3)' }}>
                  <Icon name="bolt" size={28} color="#FACC15" style={{ marginRight: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fontFamily.sansBlack, color: '#FACC15', fontSize: 15 }}>{t.unlimitedActivated}</Text>
                    <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 12, marginTop: 2 }}>{t.allCatalogForever}</Text>
                  </View>
                  <Icon name="check" size={20} color="#4ADE80" />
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
                    Alert.alert(`⚡ ${t.unlimitedPurchaseTitle}`, t.unlimitedPurchaseMsg)
                  } else if (result.error !== 'cancelled') {
                    Alert.alert(t.error, result.error || t.purchaseFailed)
                  }
                }}
                activeOpacity={0.8}
              >
                <Icon name="bolt" size={28} color="#FACC15" style={{ marginRight: 12 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: fontFamily.sansBlack, color: '#FACC15', fontSize: 15 }}>{t.unlimitedLifetimeTitle}</Text>
                  <Text style={{ fontFamily: fontFamily.sans, color: colors.muted, fontSize: 12, marginTop: 2 }}>{t.unlimitedLifetimeDesc}</Text>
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
            <Icon name="star" size={48} />
            <Text style={s.tooltipTitle}>{t.xpBreakdownTitle}</Text>
            {[
              { label: t.xpItemLesson, xp: '+50 XP' },
              { label: t.xpItemPodcast, xp: '+10 XP' },
              { label: t.xpItemQuiz, xp: '+30 XP' },
              { label: t.xpItemCourse, xp: '+200 XP' },
              { label: t.xpItemStreak, xp: '+5 XP/j' },
              { label: t.xpItemReview, xp: '+15 XP' },
            ].map(row => (
              <View key={row.label} style={{ flexDirection: 'row', justifyContent: 'space-between', width: '100%', paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ fontSize: 13, color: colors.muted }}>{row.label}</Text>
                <Text style={{ fontFamily: fontFamily.mono, fontSize: 12, color: colors.gold2 }}>{row.xp}</Text>
              </View>
            ))}
            <Text style={{ fontFamily: fontFamily.mono, fontSize: 10, color: colors.dim, textAlign: 'center', marginTop: 4 }}>
              {t.xpTotalLine.replace('{{xp}}', String(xpData?.xp ?? 0)).replace('{{lvl}}', String(xpData?.level ?? 1))}
            </Text>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setXpBreakdownVisible(false)}>
              <Text style={s.tooltipCloseText}>{t.close}</Text>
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
            <Text style={s.tooltipDesc}>{t.streakFreezeDesc.replace('{{n}}', String(streak))}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(196,150,58,0.1)', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
              <Icon name="gems" size={20} color={palette.brandLight} />
              <Text style={{ fontFamily: fontFamily.sansBlack, fontSize: 24, color: palette.brandLight }}>10 gems</Text>
            </View>
            {gems < 10 && (
              <Text style={{ fontFamily: fontFamily.mono, fontSize: 10, color: colors.error }}>{t.streakFreezeInsufficient.replace('{{n}}', String(gems))}</Text>
            )}
            <TouchableOpacity
              style={[s.reviewBtn, { width: '100%', alignItems: 'center', opacity: gems >= 10 ? 1 : 0.4 }]}
              disabled={gems < 10}
              onPress={async () => {
                if (gems < 10) return
                setShowStreakFreeze(false)
                // On ne débite les gems et n'annonce le succès qu'APRÈS confirmation
                // serveur — sinon on affichait « Freeze activé ! » (et -10 gems) même
                // quand l'appel échouait, puis le solde réel revenait au refresh.
                try {
                  await api('/api/streak/freeze', { method: 'POST' })
                  setGems(g => g - 10)
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                  Alert.alert(`🧊 ${t.streakFreezeActivatedTitle}`, t.streakFreezeActivatedMsg)
                } catch (e: any) {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
                  Alert.alert(t.error, e?.message ?? t.streakFreezeError)
                }
              }}
              activeOpacity={0.8}
            >
              <Text style={s.reviewBtnText}>{t.streakFreezeActivate}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.tooltipClose} onPress={() => setShowStreakFreeze(false)}>
              <Text style={s.tooltipCloseText}>{t.cancel}</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* DND Hour Picker */}
      <Modal visible={showDndPicker} transparent animationType="fade" onRequestClose={() => setShowDndPicker(false)}>
        <Pressable style={s.tooltipOverlay} onPress={() => setShowDndPicker(false)}>
          <Pressable style={[s.tooltipBox, { gap: 12 }]} onPress={e => e.stopPropagation()}>
            <Text style={s.tooltipTitle}>{dndTarget === 'from' ? t.dndStart : t.dndEnd}</Text>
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
              <Text style={s.tooltipCloseText}>{t.close}</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  )
}

function EditRow({ label, value, editing, onChange, last, keyboardType, placeholder }: {
  label: string; value: string; editing: boolean;
  onChange: (v: string) => void; last?: boolean; keyboardType?: any; placeholder?: string
}) {
  return (
    <View style={[rs.row, !last && rs.rowBorder]}>
      <Text style={rs.label}>{label}</Text>
      {editing
        ? <TextInput style={rs.input} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.dim} keyboardType={keyboardType} autoCapitalize="words" />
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
  row: { paddingHorizontal: sp[4] + 2, paddingVertical: sp[3] + 2, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: palette.border },
  label: { fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },
  value: { fontSize: fontSize.xs, color: palette.fg, fontFamily: fontFamily.sansSemibold, maxWidth: '55%', textAlign: 'right' },
  mono: { fontFamily: fontFamily.mono, fontSize: fontSize.caption },
  input: { fontSize: fontSize.xs, color: palette.brandLight, textAlign: 'right', maxWidth: '60%', borderBottomWidth: 1, borderBottomColor: palette.brand, paddingBottom: 2, fontFamily: fontFamily.sans },
  actionText: { fontSize: fontSize.caption, color: palette.brandLight, fontFamily: fontFamily.sansSemibold },
})

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingBottom: sp[15] ?? 60 },
  header: { paddingHorizontal: sp[6], paddingTop: sp[6], paddingBottom: sp[5], borderBottomWidth: 1, borderBottomColor: palette.border },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted, marginBottom: sp[2] },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: fontSize.h2, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  cancelBtn: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.3)', borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[1] + 2, backgroundColor: 'rgba(255,80,80,0.05)' },
  cancelBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 0.5, color: palette.negative },
  editBtn: { borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, paddingHorizontal: sp[3] + 2, paddingVertical: sp[1] + 2 },
  editBtnActive: { borderColor: palette.brand, backgroundColor: palette.brandFaint },
  editBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 0.5, color: palette.muted },
  editBtnTextActive: { color: palette.brandLight },
  avatarSection: { alignItems: 'center', paddingVertical: sp[6], borderBottomWidth: 1, borderBottomColor: palette.border },
  avatarWrap: { position: 'relative', marginBottom: sp[2] + 2 },
  avatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, borderColor: palette.brand },
  avatarPlaceholder: { width: 88, height: 88, borderRadius: 44, backgroundColor: palette.surface2, borderWidth: 1.5, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 28, fontFamily: fontFamily.sansBlack, color: palette.brandLight },
  cameraBtn: { position: 'absolute', bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.bg },
  cameraIcon: { fontSize: fontSize.caption },
  avatarName: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBold, color: palette.fg, letterSpacing: -0.3, marginBottom: sp[1] },
  avatarPlan: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.brandLight },
  completionWrap: { width: '78%', marginTop: sp[4] },
  completionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: sp[1] },
  completionLabel: { fontSize: fontSize.xs, color: palette.fg2, fontFamily: fontFamily.sans },
  completionPct: { fontSize: fontSize.xs, color: palette.brandLight, fontFamily: fontFamily.sansBold },
  completionTrack: { height: 6, borderRadius: 3, backgroundColor: palette.border, overflow: 'hidden' },
  completionFill: { height: '100%', borderRadius: 3, backgroundColor: palette.brand },
  completionMissing: { fontSize: fontSize.micro, color: palette.dim, fontFamily: fontFamily.sans, marginTop: sp[1], textAlign: 'center' },
  group: { marginTop: sp[6], paddingHorizontal: sp[6] },
  groupLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted, marginBottom: sp[2] + 2 },
  groupLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: sp[2] + 2 },
  card: { borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface1, overflow: 'hidden' },

  // XP Bar
  xpHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: sp[2] + 2 },
  leagueBtn: { flexDirection: 'row', alignItems: 'center', gap: sp[1] + 1, borderWidth: 1, borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  leagueBtnIcon: { fontSize: fontSize.md },
  leagueBtnImg: { width: 18, height: 18, borderRadius: 4 },
  leagueBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1, fontWeight: '700' },
  xpCard: { borderWidth: 1, borderColor: palette.brand + '35', borderRadius: radius.md, backgroundColor: palette.surface1, padding: sp[4], gap: sp[2] + 2 },
  xpRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  xpLeft: { gap: 2 },
  xpRight: {},
  xpValue: { fontFamily: fontFamily.mono, fontSize: 20, fontWeight: '900', color: palette.brandLight },
  xpSub: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 0.5 },
  streakBadge: { flexDirection: 'row', alignItems: 'center', gap: sp[1], backgroundColor: 'rgba(251,146,60,0.1)', borderWidth: 1, borderColor: 'rgba(251,146,60,0.2)', borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] },
  streakFire: { fontSize: fontSize.xs },
  streakCount: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, fontWeight: '900', color: '#FB923C' },
  streakLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim, letterSpacing: 0.3 },
  streakFreezeHint: { fontSize: fontSize.sm, marginLeft: 2 },
  xpTrack: { height: 4, backgroundColor: palette.border, borderRadius: 2, overflow: 'hidden' },
  xpFill: { height: '100%', borderRadius: 2 },
  xpMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  xpMetaText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.dim },
  leagueLink: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5 },

  // Wallet
  walletCard: { borderWidth: 1, borderColor: palette.brand + '40', borderRadius: radius.md, backgroundColor: palette.surface1, padding: sp[4], gap: sp[3] },
  walletRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  walletMain: { flexDirection: 'row', alignItems: 'center', gap: sp[3] },
  walletEmoji: { fontSize: 32 },
  walletBalance: { fontSize: fontSize.h2 + 2, fontFamily: fontFamily.sansBlack, color: palette.brandLight, letterSpacing: -1 },
  walletLabel: { fontSize: fontSize.caption, color: palette.muted, marginTop: 1, fontFamily: fontFamily.sans },
  walletRate: { alignItems: 'flex-end' },
  walletRateVal: { fontSize: fontSize.lg, fontFamily: fontFamily.sansBold, color: palette.positive },
  walletRateLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  walletRateLabel: { fontSize: fontSize.caption, color: palette.muted, fontFamily: fontFamily.sans },
  walletLink: { paddingTop: sp[1], borderTopWidth: 1, borderTopColor: palette.border },
  walletLinkText: { fontSize: fontSize.sm, color: palette.brandLight, fontFamily: fontFamily.sansSemibold },

  // Node
  nodeCard: { borderWidth: 1, borderColor: palette.brand + '35', borderRadius: radius.md, backgroundColor: palette.surface1, padding: sp[4], gap: sp[2] + 2 },
  nodeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nodeStatus: { flexDirection: 'row', alignItems: 'center', gap: sp[2] },
  nodeDot: { width: 8, height: 8, borderRadius: 4 },
  nodeDotActive: { backgroundColor: palette.positive },
  nodeDotInactive: { backgroundColor: palette.dim },
  nodeStatusText: { fontSize: fontSize.xs, color: palette.fg, fontFamily: fontFamily.sansSemibold },
  nodeScore: { fontFamily: fontFamily.mono, fontSize: fontSize.lg, color: palette.brandLight, fontWeight: '900' },
  nodeTrack: { height: 3, backgroundColor: palette.border, borderRadius: 2, overflow: 'hidden' },
  nodeFill: { height: '100%', backgroundColor: palette.brand, borderRadius: 2 },
  nodeId: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted, letterSpacing: 1 },
  nodeHint: { fontSize: fontSize.sm, color: palette.dim, lineHeight: 17, fontFamily: fontFamily.sans },
  p2pHistoryBtn: { marginTop: sp[2], paddingVertical: sp[2], alignItems: 'flex-start' },
  p2pHistoryBtnText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, letterSpacing: 1 },
  p2pToggleRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3], marginTop: sp[3], paddingTop: sp[3], borderTopWidth: 1, borderTopColor: palette.border },
  p2pToggleLabel: { fontSize: fontSize.sm, color: palette.fg, fontFamily: fontFamily.sansSemibold, marginBottom: 2 },
  p2pToggleSub: { fontSize: fontSize.caption, color: palette.dim },

  // Manage purchases
  managePurchasesBtn: { marginTop: sp[2], paddingVertical: sp[3], paddingHorizontal: sp[2], borderTopWidth: 1, borderTopColor: palette.border, flexDirection: 'column' },
  managePurchasesBtnText: { fontFamily: fontFamily.sansSemibold, fontSize: fontSize.sm, color: palette.brandLight },
  managePurchasesBtnSub: { fontFamily: fontFamily.sans, fontSize: fontSize.caption, color: palette.dim, marginTop: 2 },

  // Stats
  statsRow: { flexDirection: 'row', gap: sp[2] + 2 },
  statCard: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface1, paddingVertical: sp[3] + 2, paddingHorizontal: sp[2], alignItems: 'center', gap: sp[1] },
  statValue: { fontSize: fontSize.h3 - 2, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.5 },
  statLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.dim, textAlign: 'center', lineHeight: 12 },

  // Cours profil
  courseRow: { flexDirection: 'row', padding: sp[3], gap: sp[3], alignItems: 'center' },
  courseThumb: { width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  courseThumbIcon: { fontSize: fontSize.h3 - 2 },
  courseInfo: { flex: 1, gap: sp[1] },
  courseTitle: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.fg, lineHeight: 18 },
  courseMeta: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.muted, letterSpacing: 0.5 },
  courseProgressRow: { flexDirection: 'row', alignItems: 'center', gap: sp[2], marginTop: 2 },
  courseTrack: { flex: 1, height: 3, backgroundColor: palette.border, borderRadius: 2, overflow: 'hidden' },
  courseFill: { height: '100%', borderRadius: 2 },
  coursePct: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, minWidth: 28, textAlign: 'right' },

  // Badges
  badgesHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: sp[2] + 2 },
  badgesCount: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, color: palette.brandLight, letterSpacing: 0.5 },
  badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: sp[2] + 2 },
  badgeCard: { width: '30%', borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface1, padding: sp[2] + 2, gap: sp[1], alignItems: 'center' },
  badgeCardLocked: { borderColor: 'rgba(255,255,255,0.05)', backgroundColor: 'rgba(255,255,255,0.02)' },
  badgeLockedWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  badgeLockIcon: { position: 'absolute', fontSize: fontSize.caption, bottom: -2, right: -4 },
  badgeIcon: { fontSize: 24 },
  badgeImg: { width: 46, height: 46, borderRadius: 10 },
  badgeImgLocked: { opacity: 0.3 },
  nextBadgeImg: { width: 34, height: 34, borderRadius: 8 },
  badgeLabel: { fontSize: fontSize.caption, fontFamily: fontFamily.sansBold, color: palette.fg, textAlign: 'center', marginTop: 2 },
  badgeDesc: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted, letterSpacing: 0.2, textAlign: 'center', lineHeight: 15 },
  nextBadgeCard: { flexDirection: 'row', alignItems: 'center', gap: sp[3], marginTop: sp[3], borderWidth: 1, borderColor: palette.brand + '25', borderRadius: radius.md, backgroundColor: palette.brandFaint, padding: sp[3] + 1 },
  nextBadgeIcon: { fontSize: 26, opacity: 0.85 },
  nextBadgeLabel: { fontSize: fontSize.xs, fontFamily: fontFamily.sansBold, color: palette.brandLight },
  nextBadgeDesc: { fontSize: fontSize.caption, color: palette.muted, fontFamily: fontFamily.sans, marginTop: 1 },

  notifRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: sp[3] + 1, paddingHorizontal: sp[4] },
  notifLabel: { fontSize: fontSize.md, color: palette.fg, flex: 1, fontFamily: fontFamily.sans },

  inboxBadge: {
    minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6,
    backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center',
  },
  inboxBadgeText: { fontSize: 11, fontWeight: '800', color: palette.onBrand },

  signOutBtn: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.25)', borderRadius: radius.md, backgroundColor: 'rgba(255,80,80,0.05)', paddingVertical: sp[4], alignItems: 'center' },
  signOutText: { color: palette.negative, fontSize: fontSize.md, fontFamily: fontFamily.sansBold },
  // Volontairement plus discret que la déconnexion (action destructive, pas courante),
  // mais >= 44 px de hauteur tactile pour rester atteignable/accessible.
  deleteAccountBtn: { marginTop: sp[3], minHeight: 44, paddingVertical: sp[3], alignItems: 'center', justifyContent: 'center' },
  deleteAccountBtnBusy: { opacity: 0.6 },
  deleteAccountText: { color: palette.negative, fontSize: fontSize.sm, fontFamily: fontFamily.sans, textDecorationLine: 'underline' },

  // Shared modal overlay
  tooltipOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', padding: sp[7] },
  tooltipBox: { backgroundColor: palette.surface1, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, padding: sp[6], alignItems: 'center', width: '100%' },

  // Badge tooltip
  tooltipBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: sp[10] },
  tooltipCard: { backgroundColor: palette.surface1, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, padding: sp[6], alignItems: 'center', gap: sp[2] + 2, width: '100%', maxWidth: 280 },
  tooltipIcon: { fontSize: 48 },
  tooltipImg: { width: 72, height: 72, borderRadius: 14 },
  tooltipTitle: { fontSize: fontSize.h4, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center' },
  tooltipDesc: { fontSize: fontSize.xs, color: palette.muted, textAlign: 'center', lineHeight: 19, fontFamily: fontFamily.sans },
  tooltipStatus: { borderRadius: radius.full, paddingHorizontal: sp[3] + 2, paddingVertical: sp[1] + 2, borderWidth: 1 },
  tooltipStatusEarned: { borderColor: 'rgba(74,222,128,0.3)', backgroundColor: 'rgba(74,222,128,0.08)' },
  tooltipStatusLocked: { borderColor: palette.border, backgroundColor: 'transparent' },
  tooltipStatusText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 0.5, fontWeight: '700' },
  // Zone capturée pour le partage image : fond opaque + padding pour que le PNG rendu
  // soit propre (pas de transparence) et centré sur le badge.
  tooltipShareArea: { alignSelf: 'stretch', alignItems: 'center', gap: sp[2] + 2, backgroundColor: palette.surface1, borderRadius: radius.lg, paddingVertical: sp[4], paddingHorizontal: sp[3] },
  tooltipShareBtn: { flexDirection: 'row', alignItems: 'center', gap: sp[2], backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[5], paddingVertical: sp[2] + 2, marginTop: sp[1] },
  tooltipShareText: { color: palette.onBrand, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, letterSpacing: 0.2 },
  tooltipClose: { paddingVertical: sp[2] + 2, paddingHorizontal: sp[5] },
  reviewBtn: { backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[6], paddingVertical: sp[3] },
  reviewBtnText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, color: palette.onBrand },
  tooltipCloseText: { color: palette.muted, fontSize: fontSize.md, fontFamily: fontFamily.sans },

  // Language picker modal
  langOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  langSheet: { backgroundColor: palette.surface1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingTop: sp[4], paddingBottom: 36, maxHeight: '60%' },
  langSheetTitle: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, letterSpacing: 3, color: palette.muted, textAlign: 'center', marginBottom: sp[4] },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: sp[3] + 2, paddingHorizontal: sp[6], paddingVertical: sp[3] + 2 },
  langRowActive: { backgroundColor: palette.brandFaint },
  langRowFlag: { fontSize: 22 },
  langRowLabel: { flex: 1, fontSize: fontSize.lg, color: palette.fg, fontFamily: fontFamily.sansSemibold },
  langRowLabelActive: { color: palette.brandLight },
  langCheck: { fontSize: fontSize.lg, color: palette.brandLight },

  // Password modal
  pwdInputWrap: { width: '100%', gap: sp[1] + 2 },
  pwdLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted },
  pwdInput: { width: '100%', borderWidth: 1, borderColor: palette.border, borderRadius: radius.sm + 2, paddingHorizontal: sp[3] + 2, paddingVertical: sp[3], fontSize: fontSize.md, color: palette.fg, backgroundColor: palette.surface2, fontFamily: fontFamily.sans },
  pwdError: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.negative, textAlign: 'center' as const },

  // DND
  dndChip: { borderWidth: 1, borderColor: palette.border, borderRadius: radius.full, paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] + 1, backgroundColor: palette.surface2 },
  dndChipText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight },
  dndGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: sp[2], justifyContent: 'center' as const, width: '100%' as any },
  dndHourChip: { paddingHorizontal: sp[2] + 2, paddingVertical: sp[1] + 3, borderRadius: radius.xs, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface2 },
  dndHourChipActive: { borderColor: palette.brand, backgroundColor: palette.brandFaint },
  dndHourText: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.muted },
  dndHourTextActive: { color: palette.brandLight, fontFamily: fontFamily.sansBold },
})
