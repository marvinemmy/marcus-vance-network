import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  RefreshControl, Image, ScrollView, Share,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { api } from '../lib/api-client'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'
import { SkeletonLeague } from '../components/SkeletonLoader'
import EmptyState from '../components/EmptyState'
import Icon, { type IconName } from '../lib/Icon'

type LeagueEntry = {
  rank: number
  user_id: string
  name: string
  avatar_url?: string | null
  initials?: string
  xp_week: number
  is_current_user?: boolean
}

type LeagueData = {
  league: string
  league_icon: string
  league_color: string
  entries: LeagueEntry[]
  current_rank?: number
  current_xp?: number
}

// Icônes = composant SVG maison <Icon> (paths, pas de glyphe police) → rendu garanti
// partout, y compris Android où les anciens glyphes géométriques ⚐◎◈◆◉♦◼⬟⬡ tombaient
// en « tofu » (□). Chaque palier : une forme <Icon> (progression rosette→médaille→
// gemme→hexagone→couronne) DÉCLINÉE par couleur (`color`) — système cohérent premium.
// `name` = clé canonique FR, mise en correspondance avec leagueTierNames (i18n) par index.
// `emoji` = repli texte, encore utile pour le message de partage (Share.share).
//
// Couleurs : rampe MÉTALLIQUE or/noir (identité de marque), pierre → cuivre → argent → or,
// brillance croissante avec le rang. Aucune teinte hors-marque (l'ancien arc-en-ciel violet /
// bleu / vert / rose / orange est parti) : la couleur ne dit plus QUE le rang, la distinction
// entre paliers tient au nom et à l'icône — même règle que les vignettes de podcasts.
const LEAGUE_TIERS: { name: string; ic: IconName; emoji: string; color: string }[] = [
  { name: 'Recrue',       ic: 'rosette', emoji: '🎖️', color: '#85868A' },
  { name: 'Novice',       ic: 'sprout',  emoji: '🔰', color: '#888D92' },
  { name: 'Bronze',       ic: 'medal',   emoji: '🥉', color: '#CD7F32' },
  { name: 'Cuivre',       ic: 'medal',   emoji: '🟤', color: '#B87333' },
  { name: 'Argent',       ic: 'medal',   emoji: '🥈', color: '#A8A9AD' },
  { name: 'Or',           ic: 'medal',   emoji: '🥇', color: '#C4963A' },
  { name: 'Platine',      ic: 'diamond', emoji: '💠', color: '#E5E4E2' },
  // Ère « gemmes » : la rampe repart de l'or profond LISIBLE (brandDeep, 5.75:1) et monte
  // jusqu'à l'or pâle
  // (brandSubtle) réservé à Légende — 13 pas régulièrement espacés.
  { name: 'Émeraude',     ic: 'diamond', emoji: '🟢', color: '#A6842F' },
  { name: 'Rubis',        ic: 'diamond', emoji: '🔴', color: '#AC8A37' },
  { name: 'Saphir',       ic: 'diamond', emoji: '🔵', color: '#B3903F' },
  { name: 'Diamant',      ic: 'gems',    emoji: '💎', color: '#B99647' },
  { name: 'Obsidienne',   ic: 'hexagon', emoji: '🌑', color: '#BF9D4F' },
  { name: 'Onyx',         ic: 'hexagon', emoji: '⚫', color: '#C6A357' },
  { name: 'Titane',       ic: 'hexagon', emoji: '⚙️', color: '#CCA960' },
  { name: 'Crystalite',   ic: 'diamond', emoji: '🔷', color: '#D2AF68' },
  { name: 'Mythril',      ic: 'diamond', emoji: '🔹', color: '#D9B570' },
  { name: 'Élite',        ic: 'star',    emoji: '🌟', color: '#DFBC78' },
  { name: 'Maître',       ic: 'rosette', emoji: '🏅', color: '#E5C280' },
  { name: 'Grand Maître', ic: 'trophy',  emoji: '🏆', color: '#ECC888' },
  { name: 'Légende',      ic: 'crown',   emoji: '👑', color: '#F2CE90' },
]

// Couleur de médaille pour le podium (top 3) du classement.
// Or de marque (brandLight) plutôt que le jaune pur #FFD700, puis argent et bronze.
const MEDAL_COLORS = ['#E8B84B', '#A8A9AD', '#CD7F32']

// Les 6 ligues réelles côté DB (schema.py) sont en anglais → mappées vers le nom de
// palier FR utilisé dans LEAGUE_TIERS / leagueTierNames.
const DB_TO_TIER: Record<string, string> = {
  Bronze: 'Bronze', Silver: 'Argent', Gold: 'Or',
  Platinum: 'Platine', Diamond: 'Diamant', Obsidian: 'Obsidienne',
}

const DEFAULT_LEAGUE_COLOR = '#C4963A' // = teinte du palier « Or » ci-dessus (or de marque)
const DEFAULT_LEAGUE_NAME = 'Or' // clé FR — matchée contre LEAGUE_TIERS[].name
const DEFAULT_LEAGUE_ICON = '🥇'

function getInitials(name: string): string {
  if (!name) return '?'
  const parts = name.trim().split(' ')
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

function useCountdown(): { days: number; hours: number; mins: number } {
  const getTime = () => {
    const now = new Date()
    const next = new Date(now)
    const day = now.getUTCDay()
    const daysUntilMonday = day === 0 ? 1 : (8 - day) % 7 || 7
    next.setUTCDate(now.getUTCDate() + daysUntilMonday)
    next.setUTCHours(0, 0, 0, 0)
    const diff = Math.max(0, next.getTime() - now.getTime())
    const totalSecs = Math.floor(diff / 1000)
    const days = Math.floor(totalSecs / 86400)
    const hours = Math.floor((totalSecs % 86400) / 3600)
    const mins = Math.floor((totalSecs % 3600) / 60)
    return { days, hours, mins }
  }

  const [time, setTime] = useState(getTime())

  useEffect(() => {
    const interval = setInterval(() => setTime(getTime()), 30000)
    return () => clearInterval(interval)
  }, [])

  return time
}

export default function LeagueScreen() {
  const { t } = useLang()
  const [data, setData] = useState<LeagueData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const countdown = useCountdown()

  const load = useCallback(async () => {
    try {
      const res = await api('/api/league')
      if (!res) { setData(null); return }
      // Forme RÉELLE du backend (db.get_league_leaderboard) :
      //   { league: {name,icon,color,level,...} | {}, week_start,
      //     members: [{user_id, first_name, last_name, avatar_url, xp_this_week,
      //                rank, position, is_me}],
      //     my_xp, my_position, cohort_size }
      const leagueObj: any = res.league ?? {}
      const dbName: string = typeof leagueObj === 'string'
        ? leagueObj
        : (leagueObj.name ?? '')
      const tierName = DB_TO_TIER[dbName] ?? dbName ?? DEFAULT_LEAGUE_NAME
      const tier = LEAGUE_TIERS.find(lt => lt.name === tierName)
      const members: any[] = res.members ?? res.entries ?? []
      setData({
        league: tierName || DEFAULT_LEAGUE_NAME,
        league_icon: leagueObj.icon ?? tier?.emoji ?? DEFAULT_LEAGUE_ICON,
        league_color: leagueObj.color ?? tier?.color ?? DEFAULT_LEAGUE_COLOR,
        entries: members.map((m: any) => ({
          rank: m.position ?? m.rank ?? 1,
          user_id: m.user_id ?? m.id ?? '',
          name: (m.name ?? `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim()) || '—',
          avatar_url: m.avatar_url ?? null,
          xp_week: m.xp_this_week ?? m.xp_week ?? 0,
          is_current_user: m.is_me ?? m.is_current_user ?? false,
        })),
        current_rank: res.my_position ?? res.current_rank,
        current_xp: res.my_xp ?? res.current_xp,
      })
    } catch {
      setData(null)
    }
  }, [])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const leagueColor = data?.league_color ?? DEFAULT_LEAGUE_COLOR
  const currentTierIdx = LEAGUE_TIERS.findIndex(lt => lt.name === (data?.league ?? DEFAULT_LEAGUE_NAME))
  // Nom de palier TRADUIT (i18n) — LEAGUE_TIERS ne sert plus qu'aux icônes/couleurs.
  const tierLabel = (idx: number): string =>
    (t as any).leagueTierNames?.[idx] ?? LEAGUE_TIERS[idx]?.name ?? ''
  const currentTierLabel = currentTierIdx >= 0 ? tierLabel(currentTierIdx) : (data?.league ?? '')

  const renderEntry = useCallback(({ item }: { item: LeagueEntry }) => {
    const isTop3 = item.rank <= 3
    const isCurrent = !!item.is_current_user
    const medalColor = item.rank <= 3 ? MEDAL_COLORS[item.rank - 1] : null
    const initials = item.initials ?? getInitials(item.name)

    return (
      <View style={[
        s.entryRow,
        isCurrent && s.entryRowCurrent,
        isTop3 && s.entryRowTop3,
      ]}>
        {/* Rank */}
        <View style={s.rankWrap}>
          {medalColor ? (
            <Icon name="medal" size={22} color={medalColor} />
          ) : (
            <Text style={[s.rank, isCurrent && s.rankCurrent]}>#{item.rank}</Text>
          )}
        </View>

        {/* Avatar */}
        <View style={[s.avatarWrap, isCurrent && { borderColor: leagueColor }]}>
          {item.avatar_url ? (
            <Image source={{ uri: item.avatar_url }} style={s.avatar} />
          ) : (
            <View style={[s.avatarPlaceholder, isCurrent && { backgroundColor: leagueColor + '20' }]}>
              <Text style={[s.avatarInitials, isCurrent && { color: leagueColor }]}>{initials}</Text>
            </View>
          )}
        </View>

        {/* Name + you tag */}
        <View style={s.entryBody}>
          <View style={s.nameRow}>
            <Text style={[s.entryName, isCurrent && s.entryNameCurrent]} numberOfLines={1}>
              {item.name || '—'}
            </Text>
            {isCurrent && (
              <View style={[s.youBadge, { borderColor: leagueColor + '40', backgroundColor: leagueColor + '15' }]}>
                <Text style={[s.youBadgeText, { color: leagueColor }]}>{t.leagueYou}</Text>
              </View>
            )}
          </View>
          <Text style={s.xpWeek}>{item.xp_week} XP</Text>
        </View>
      </View>
    )
  }, [leagueColor, t])

  const ListHeader = (
    <>
      {/* League hero */}
      <View style={[s.hero, { borderBottomColor: leagueColor + '20' }]}>
        <View style={[s.leagueIconWrap, { backgroundColor: leagueColor + '15', borderColor: leagueColor + '30' }]}>
          <Icon name={LEAGUE_TIERS[currentTierIdx >= 0 ? currentTierIdx : 5]?.ic ?? 'trophy'} size={40} color={leagueColor} />
        </View>
        <Text style={[s.leagueName, { color: leagueColor }]}>
          {currentTierLabel || tierLabel(5)}
        </Text>
        <Text style={s.leagueSubtitle}>{t.leagueTitle}</Text>

        {/* Weekly countdown */}
        <View style={s.countdownRow}>
          <Text style={s.countdownLabel}>{t.leagueWeeklyReset}</Text>
          <View style={s.countdownPills}>
            <View style={s.countdownPill}>
              <Text style={s.countdownNum}>{countdown.days}</Text>
              <Text style={s.countdownUnit}>{t.leagueDays}</Text>
            </View>
            <Text style={s.countdownSep}>:</Text>
            <View style={s.countdownPill}>
              <Text style={s.countdownNum}>{countdown.hours}</Text>
              <Text style={s.countdownUnit}>{t.leagueHours}</Text>
            </View>
            <Text style={s.countdownSep}>:</Text>
            <View style={s.countdownPill}>
              <Text style={s.countdownNum}>{countdown.mins}</Text>
              <Text style={s.countdownUnit}>{t.leagueMins}</Text>
            </View>
          </View>
        </View>

        {/* Current user's rank */}
        {data?.current_rank != null && (
          <View style={[s.myRankRow, { borderColor: leagueColor + '30', backgroundColor: leagueColor + '08' }]}>
            <Text style={s.myRankLabel}>{t.leagueRank}</Text>
            <Text style={[s.myRankValue, { color: leagueColor }]}>#{data?.current_rank}</Text>
            <Text style={s.myRankSep}>·</Text>
            <Text style={s.myRankXP}>{data?.current_xp} XP</Text>
            <TouchableOpacity
              onPress={() => Share.share({
                message: `${data?.league_icon ?? DEFAULT_LEAGUE_ICON} ${currentTierLabel} — #${data?.current_rank} · ${data?.current_xp} XP — Marcus Vance Network 🏆\nmarcusvance.com`,
              }).catch(() => {})}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{ marginLeft: 8 }}
              accessibilityRole="button"
              accessibilityLabel={(t as any).share ?? 'Share'}
            >
              <Icon name="share" size={16} color={leagueColor} />
            </TouchableOpacity>
          </View>
        )}

        {/* Progression vers le palier suivant */}
        {currentTierIdx >= 0 && currentTierIdx < LEAGUE_TIERS.length - 1 && (data?.current_xp ?? 0) > 0 && (
          <View style={[s.tierProgressWrap, { borderColor: leagueColor + '20' }]}>
            <View style={s.tierProgressLabels}>
              <Text style={[s.tierProgressCurrent, { color: leagueColor }]}>{currentTierLabel}</Text>
              <Text style={s.tierProgressArrow}>→</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name={LEAGUE_TIERS[currentTierIdx + 1].ic} size={12} color={LEAGUE_TIERS[currentTierIdx + 1].color} />
                <Text style={[s.tierProgressNext, { color: LEAGUE_TIERS[currentTierIdx + 1].color }]}>
                  {tierLabel(currentTierIdx + 1)}
                </Text>
              </View>
            </View>
            <View style={s.tierProgressTrack}>
              <View style={[s.tierProgressFill, {
                width: `${Math.min(100, Math.round(((data?.current_xp ?? 0) / Math.max(1, (data?.entries?.[0]?.xp_week ?? 1000))) * 100))}%` as any,
                backgroundColor: leagueColor,
              }]} />
            </View>
            <Text style={s.tierProgressHint}>
              {data?.current_xp ?? 0} / {data?.entries?.[0]?.xp_week ?? '—'} {t.leagueLeaderXP}
            </Text>
          </View>
        )}
      </View>

      {/* Column headers */}
      <View style={s.colHeader}>
        <Text style={[s.colHeaderText, { width: 44 }]}>{t.leagueRank.toUpperCase()}</Text>
        <Text style={[s.colHeaderText, { flex: 1 }]}>{t.leagueColName.toUpperCase()}</Text>
        <Text style={s.colHeaderText}>{t.leagueXPWeek.toUpperCase()}</Text>
      </View>
    </>
  )

  const TiersSection = (
    <View style={s.tiersSection}>
      <Text style={s.tiersSectionTitle}>{t.leagueAllLeagues}</Text>
      <View style={s.tiersList}>
        {LEAGUE_TIERS.map((tier, idx) => {
          const isCurrentTier = idx === currentTierIdx
          const isPast = idx < currentTierIdx
          return (
            <View
              key={tier.name ?? idx}
              style={[
                s.tierRow,
                isCurrentTier && { backgroundColor: tier.color + '10', borderColor: tier.color + '30' },
              ]}
            >
              {/* Connector line */}
              {idx < LEAGUE_TIERS.length - 1 && (
                <View style={[s.tierConnector, { backgroundColor: isPast || isCurrentTier ? tier.color + '40' : colors.border }]} />
              )}

              <View style={[s.tierIconWrap, { borderColor: isCurrentTier ? tier.color : (isPast ? tier.color + '60' : colors.border), backgroundColor: isCurrentTier ? tier.color + '20' : 'transparent' }]}>
                <Icon name={tier.ic} size={16} color={isPast || isCurrentTier ? tier.color : colors.dim} />
              </View>

              <View style={s.tierBody}>
                <Text style={[s.tierName, { color: isCurrentTier ? tier.color : (isPast ? colors.muted : colors.dim) }]}>
                  {tierLabel(idx)}
                </Text>
                {isCurrentTier && (
                  <Text style={[s.tierCurrentBadge, { color: tier.color }]}>{t.leagueYourLeague}</Text>
                )}
              </View>

              <View style={[s.tierNumBadge, { backgroundColor: isCurrentTier ? tier.color + '20' : 'transparent' }]}>
                <Text style={[s.tierNum, { color: isCurrentTier ? tier.color : colors.dim }]}>
                  {String(idx + 1).padStart(2, '0')}
                </Text>
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* Top bar */}
      <View style={s.topBar}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.topBarTitle}>{t.leagueTitle}</Text>
        <View style={{ width: 40 }} />
      </View>

      {loading ? (
        <SkeletonLeague />
      ) : !data?.entries?.length ? (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
        >
          <EmptyState
            icon="🏆"
            title={t.leagueEmptyTitle}
            subtitle={t.leagueEmptySub}
            variant="empty"
          />
        </ScrollView>
      ) : (
        <FlatList
          data={data.entries}
          keyExtractor={item => item.user_id}
          contentContainerStyle={{ paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
          getItemLayout={(_d, index) => ({ length: 64, offset: 64 * index, index })}
          renderItem={renderEntry}
          ListHeaderComponent={ListHeader}
          ListFooterComponent={TiersSection}
        />
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  topBar: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  back: { color: colors.gold2, fontSize: 14, width: 40 },
  topBarTitle: { fontSize: 15, fontWeight: '800', color: colors.fg, letterSpacing: -0.3 },

  hero: {
    alignItems: 'center', padding: 28, gap: 10,
    borderBottomWidth: 1,
  },
  leagueIconWrap: {
    width: 80, height: 80, borderRadius: 40,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  },
  leagueIcon: { fontSize: 38 },
  leagueName: { fontSize: 26, fontWeight: '900', letterSpacing: -0.5 },
  leagueSubtitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },

  countdownRow: { alignItems: 'center', gap: 6, marginTop: 6 },
  countdownLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },
  countdownPills: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  countdownPill: {
    backgroundColor: colors.bg2, borderWidth: 1, borderColor: colors.border,
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center', minWidth: 44,
  },
  countdownNum: { fontFamily: 'Courier New', fontSize: 18, fontWeight: '900', color: colors.fg },
  countdownUnit: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1 },
  countdownSep: { fontSize: 18, color: colors.dim, fontWeight: '900', marginBottom: 10 },

  myRankRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderRadius: 100, paddingHorizontal: 18, paddingVertical: 8,
    marginTop: 4,
  },
  myRankLabel: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1 },
  myRankValue: { fontFamily: 'Courier New', fontSize: 15, fontWeight: '900' },
  myRankSep: { fontSize: 12, color: colors.dim },
  myRankXP: { fontFamily: 'Courier New', fontSize: 12, color: colors.muted },

  tierProgressWrap: { width: '100%', gap: 6, marginTop: 10, borderTopWidth: 1, paddingTop: 12 },
  tierProgressLabels: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tierProgressCurrent: { fontFamily: 'Courier New', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  tierProgressArrow: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim },
  tierProgressNext: { fontFamily: 'Courier New', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  tierProgressTrack: { height: 4, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 2, width: '100%' },
  tierProgressFill: { height: '100%', borderRadius: 2 },
  tierProgressHint: { fontFamily: 'Courier New', fontSize: 10, color: colors.dim, letterSpacing: 0.3 },

  colHeader: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: colors.border,
    backgroundColor: colors.bg1,
  },
  colHeaderText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.dim },

  entryRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  entryRowCurrent: { backgroundColor: 'rgba(196,150,58,0.05)' },
  entryRowTop3: { backgroundColor: 'rgba(255,215,0,0.03)' },

  rankWrap: { width: 44, alignItems: 'center' },
  medal: { fontSize: 20 },
  rank: { fontFamily: 'Courier New', fontSize: 12, color: colors.dim, fontWeight: '700' },
  rankCurrent: { color: colors.gold2 },

  avatarWrap: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: colors.border, overflow: 'hidden' },
  avatar: { width: '100%', height: '100%' },
  avatarPlaceholder: { width: '100%', height: '100%', backgroundColor: colors.bg2, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 14, fontWeight: '800', color: colors.muted },

  entryBody: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  entryName: { fontSize: 14, fontWeight: '600', color: colors.fg, flex: 1 },
  entryNameCurrent: { fontWeight: '800', color: colors.fg },
  youBadge: { borderWidth: 1, borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
  youBadgeText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5, fontWeight: '700' },
  xpWeek: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted },

  // Tiers section
  tiersSection: {
    paddingHorizontal: 20, paddingTop: 28, paddingBottom: 40,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  tiersSectionTitle: {
    fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3,
    color: colors.muted, marginBottom: 20,
  },
  tiersList: { gap: 0 },
  tierRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 10, borderWidth: 1, borderColor: 'transparent',
    marginBottom: 4, position: 'relative',
  },
  tierConnector: {
    position: 'absolute', left: 23, bottom: -8, width: 2, height: 12, zIndex: 1,
  },
  tierIconWrap: {
    width: 32, height: 32, borderRadius: 16, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  tierIcon: { fontSize: 14 },
  tierBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  tierName: { fontSize: 13, fontWeight: '700' },
  tierCurrentBadge: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 0.5 },
  tierNumBadge: { borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3 },
  tierNum: { fontFamily: 'Courier New', fontSize: 10, fontWeight: '900' },
})
