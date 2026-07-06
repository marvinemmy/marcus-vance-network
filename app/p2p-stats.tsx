import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, RefreshControl, Modal, Pressable,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { api } from '../lib/api-client'
import { colors } from '../lib/theme'
import { P2PActivityChart } from '../components/P2PActivityChart'
import { useNodeState } from '../lib/NodeServiceContext'
import { useLang } from '../lib/LanguageContext'
import type { Lang, T } from '../lib/i18n'
import EmptyState from '../components/EmptyState'

type DaySession = {
  day: string
  active_minutes: number
  idle_minutes: number
  weighted_minutes: number
  sessions: number
  device_model: string | null
  device_brand: string | null
  total_memory_mb: number | null
  power_multiplier: number | null
}

type Stats = {
  contribution_score: number
  credits_balance: number
  last_7_days: { active_minutes: number; idle_minutes: number; weighted_minutes: number; sessions: number }
  all_time: { active_minutes: number; idle_minutes: number }
  device: { model: string | null; brand: string | null; memory_mb: number | null; multiplier: number | null } | null
}

function fmt(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m > 0 ? `${h}h ${m}min` : `${h}h`
}

function fmtDay(iso: string, lang: Lang): string {
  const d = new Date(iso)
  return d.toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })
}

function fmtRam(mb: number | null): string {
  if (!mb) return '—'
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} Go` : `${mb} Mo`
}

// ── Heatmap contribution (8 semaines × 7 jours) ─────────────────────────────
function heatColor(minutes: number): string {
  if (minutes === 0) return 'rgba(255,255,255,0.05)'
  if (minutes < 30) return 'rgba(196,150,58,0.25)'
  if (minutes < 60) return 'rgba(196,150,58,0.5)'
  if (minutes < 120) return 'rgba(196,150,58,0.78)'
  return colors.gold
}

function ContribHeatmap({ history }: { history: DaySession[] }) {
  const today = new Date()
  const cells: { date: string; minutes: number }[] = []
  for (let i = 55; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const iso = d.toISOString().slice(0, 10)
    const found = history.find(h => h.day === iso)
    cells.push({ date: iso, minutes: found?.active_minutes ?? 0 })
  }
  const weeks: typeof cells[] = []
  for (let w = 0; w < 8; w++) weeks.push(cells.slice(w * 7, w * 7 + 7))

  return (
    <View style={hm.wrap}>
      {weeks.map((week, wi) => (
        <View key={wi} style={hm.col}>
          {week.map((cell, di) => (
            <View key={di} style={[hm.cell, { backgroundColor: heatColor(cell.minutes) }]} />
          ))}
        </View>
      ))}
      <View style={hm.legend}>
        <Text style={hm.legendLabel}>0 min</Text>
        {[0, 30, 60, 120].map(v => (
          <View key={v} style={[hm.legendCell, { backgroundColor: heatColor(v === 0 ? 0 : v) }]} />
        ))}
        <Text style={hm.legendLabel}>2h+</Text>
      </View>
    </View>
  )
}

const hm = StyleSheet.create({
  wrap: { gap: 3 },
  col: { flexDirection: 'row', gap: 3, justifyContent: 'space-between' },
  cell: { flex: 1, aspectRatio: 1, borderRadius: 3, maxWidth: 34, maxHeight: 34 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, justifyContent: 'center' },
  legendCell: { width: 12, height: 12, borderRadius: 2 },
  legendLabel: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.5 },
})

// ── Modal explication formule ─────────────────────────────────────────────────
function FormulaModal({ visible, onClose, t }: { visible: boolean; onClose: () => void; t: T }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={fm.backdrop} onPress={onClose}>
        <Pressable style={fm.card} onPress={e => e.stopPropagation()}>
          <Text style={fm.title}>⬡ {t.p2pFormulaTitle.toUpperCase()}</Text>

          <Text style={fm.subtitle}>{t.p2pFormulaBase}</Text>
          <View style={fm.formulaBox}>
            <Text style={fm.formula}>score = min(100,</Text>
            <Text style={fm.formula}>  {t.p2pFormulaWeighted}</Text>
            <Text style={fm.formula}>  {t.p2pFormulaMultiplier}</Text>
            <Text style={fm.formula}>  × 10)</Text>
          </View>

          <Text style={fm.subtitle}>{t.p2pWeightedMinutes}</Text>
          <View style={fm.row}><Text style={fm.key}>{t.p2pActive}</Text><Text style={fm.val}>× 1.0</Text></View>
          <View style={fm.row}><Text style={fm.key}>{t.p2pIdle}</Text><Text style={fm.val}>× 0.3</Text></View>

          <Text style={fm.subtitle}>{t.p2pDeviceMultiplierRam}</Text>
          <View style={fm.row}><Text style={fm.key}>{'< 2 Go'}</Text><Text style={fm.val}>× 0.5</Text></View>
          <View style={fm.row}><Text style={fm.key}>2 – 4 Go</Text><Text style={fm.val}>× 0.8</Text></View>
          <View style={fm.row}><Text style={fm.key}>4 – 6 Go</Text><Text style={fm.val}>× 1.2</Text></View>
          <View style={fm.row}><Text style={fm.key}>6 – 8 Go</Text><Text style={fm.val}>× 1.6</Text></View>
          <View style={fm.row}><Text style={fm.key}>{'> 8 Go'}</Text><Text style={fm.val}>× 2.0</Text></View>

          <Text style={fm.subtitle}>{t.p2pUnlockPodcasts}</Text>
          <Text style={fm.hint}>{t.p2pScoreHint}</Text>

          <TouchableOpacity style={fm.close} onPress={onClose}>
            <Text style={fm.closeText}>{t.p2pUnderstood}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const fm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 20, padding: 24, gap: 10 },
  title: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.gold2, textAlign: 'center', marginBottom: 4 },
  subtitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted, marginTop: 6 },
  formulaBox: { backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 10, padding: 12, gap: 2 },
  formula: { fontFamily: 'Courier New', fontSize: 11, color: colors.gold, letterSpacing: 0.3 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
  key: { fontSize: 13, color: colors.fg },
  val: { fontSize: 13, fontWeight: '700', color: colors.gold2 },
  hint: { fontSize: 12, color: colors.dim, lineHeight: 18, fontStyle: 'italic' },
  close: { marginTop: 8, backgroundColor: colors.gold, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  closeText: { fontSize: 14, fontWeight: '800', color: '#0A0A0A' },
})
// ─────────────────────────────────────────────────────────────────────────────

export default function P2PStatsScreen() {
  const { t, lang } = useLang()
  const [stats, setStats] = useState<Stats | null>(null)
  const [history, setHistory] = useState<DaySession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [formulaVisible, setFormulaVisible] = useState(false)
  const node = useNodeState()

  const nodeStatusColor =
    node.status === 'connected'   ? colors.success :
    node.status === 'connecting'  ? colors.gold2 :
    node.status === 'error'       ? colors.error :
    colors.dim

  const nodeStatusLabel =
    node.status === 'connected'   ? t.p2pConnected :
    node.status === 'connecting'  ? t.p2pConnecting :
    node.status === 'error'       ? (node.error ?? t.error) :
    t.p2pInactive

  const load = useCallback(async () => {
    const [sr, hr] = await Promise.allSettled([
      api('/api/p2p/stats'),
      api('/api/p2p/history'),
    ])
    if (sr.status === 'rejected' && hr.status === 'rejected') {
      setError(true)
      return
    }
    setError(false)
    if (sr.status === 'fulfilled') setStats(sr.value)
    if (hr.status === 'fulfilled' && Array.isArray(hr.value)) setHistory(hr.value)
  }, [])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  const reload = useCallback(() => {
    setLoading(true)
    load().finally(() => setLoading(false))
  }, [load])

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← {t.back}</Text></TouchableOpacity>
          <Text style={s.headerTitle}>{t.p2pStatsTitle.toUpperCase()}</Text>
        </View>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </SafeAreaView>
    )
  }

  if (error) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← {t.back}</Text></TouchableOpacity>
          <Text style={s.headerTitle}>{t.p2pStatsTitle.toUpperCase()}</Text>
        </View>
        <EmptyState
          icon="⚠️"
          title={t.loadErrorTitle}
          subtitle={t.loadErrorSub}
          actionLabel={t.retry}
          onAction={reload}
          variant="empty"
        />
      </SafeAreaView>
    )
  }

  const score = stats?.contribution_score ?? 0
  const device = stats?.device

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← {t.back}</Text></TouchableOpacity>
        <Text style={s.headerTitle}>{t.p2pStatsTitle.toUpperCase()}</Text>
      </View>

      <FormulaModal visible={formulaVisible} onClose={() => setFormulaVisible(false)} t={t} />

      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {/* Nœud WebSocket */}
        <View style={s.nodeCard}>
          <View style={s.nodeTitleRow}>
            <View style={[s.nodeDot, { backgroundColor: nodeStatusColor }]} />
            <Text style={s.sectionTitle}>{t.p2pNodeNetwork.toUpperCase()}</Text>
          </View>

          <Text style={s.nodeStatusText}>{nodeStatusLabel}</Text>

          <View style={s.nodeStatsRow}>
            <View style={s.nodeStatBox}>
              <Text style={s.nodeStatVal}>{node.tasksProcessed}</Text>
              <Text style={s.nodeStatLbl}>{t.p2pTasksProcessed}</Text>
            </View>
            <View style={s.nodeStatBox}>
              <Text style={s.nodeStatVal}>{Math.round(node.cpuSecondsTotal)}s</Text>
              <Text style={s.nodeStatLbl}>{t.p2pCpuContributed}</Text>
            </View>
            {node.nodeUuid && (
              <View style={[s.nodeStatBox, { flex: 2 }]}>
                <Text style={[s.nodeStatVal, { fontSize: 10, letterSpacing: 0.3 }]} numberOfLines={1}>
                  {node.nodeUuid.slice(0, 18)}…
                </Text>
                <Text style={s.nodeStatLbl}>{t.p2pNodeId}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Score card */}
        <View style={s.scoreCard}>
          <View style={s.scoreLabelRow}>
            <Text style={s.scoreLabel}>{t.homeContribScore.toUpperCase()}</Text>
            <TouchableOpacity onPress={() => setFormulaVisible(true)} style={s.infoBtn}>
              <Text style={s.infoBtnText}>ℹ</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.scoreValue}>{score}%</Text>
          <View style={s.scoreTrack}>
            <View style={[s.scoreFill, { width: `${score}%` as any }]} />
          </View>
          <View style={s.creditsRow}>
            <Text style={s.creditsLabel}>{t.txP2PCredits.toUpperCase()}</Text>
            <Text style={s.creditsValue}>🪙 {stats?.credits_balance ?? 0}</Text>
          </View>
        </View>

        {/* 7 jours */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t.p2pLast7Days.toUpperCase()}</Text>
          <View style={s.statsGrid}>
            <View style={s.statBox}>
              <Text style={s.statVal}>{fmt(stats?.last_7_days?.active_minutes ?? 0)}</Text>
              <Text style={s.statLbl}>{t.p2pActive}</Text>
            </View>
            <View style={s.statBox}>
              <Text style={s.statVal}>{fmt(stats?.last_7_days?.idle_minutes ?? 0)}</Text>
              <Text style={s.statLbl}>{t.p2pIdle}</Text>
            </View>
            <View style={s.statBox}>
              <Text style={[s.statVal, { color: colors.gold2 }]}>{stats?.last_7_days?.sessions ?? 0}</Text>
              <Text style={s.statLbl}>{t.p2pSessions}</Text>
            </View>
            <View style={s.statBox}>
              <Text style={[s.statVal, { color: colors.gold }]}>{stats?.last_7_days?.weighted_minutes ?? 0}</Text>
              <Text style={s.statLbl}>{t.p2pWeightedMinShort}</Text>
            </View>
          </View>
        </View>

        {/* Heatmap 8 semaines */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t.p2pCalendar8w.toUpperCase()}</Text>
          <View style={s.chartCard}>
            <ContribHeatmap history={history} />
          </View>
        </View>

        {/* Activité horaire P2P */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t.p2pHourlyActivity.toUpperCase()}</Text>
          <View style={s.chartCard}>
            <P2PActivityChart />
          </View>
        </View>

        {/* All time */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>{t.p2pAllTime.toUpperCase()}</Text>
          <View style={s.statsGrid}>
            <View style={s.statBox}>
              <Text style={s.statVal}>{fmt(stats?.all_time?.active_minutes ?? 0)}</Text>
              <Text style={s.statLbl}>{t.p2pActiveTime}</Text>
            </View>
            <View style={s.statBox}>
              <Text style={s.statVal}>{fmt(stats?.all_time?.idle_minutes ?? 0)}</Text>
              <Text style={s.statLbl}>{t.p2pIdleTime}</Text>
            </View>
          </View>
        </View>

        {/* Device */}
        {device && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t.p2pContribDevice.toUpperCase()}</Text>
            <View style={s.deviceCard}>
              <View style={s.deviceRow}>
                <Text style={s.deviceKey}>{t.p2pDeviceModel}</Text>
                <Text style={s.deviceVal}>{device.brand} {device.model}</Text>
              </View>
              <View style={s.deviceRow}>
                <Text style={s.deviceKey}>RAM</Text>
                <Text style={s.deviceVal}>{fmtRam(device.memory_mb)}</Text>
              </View>
              <View style={s.deviceRow}>
                <Text style={s.deviceKey}>{t.p2pMultiplier}</Text>
                <Text style={[s.deviceVal, { color: colors.gold2 }]}>×{device.multiplier?.toFixed(1) ?? '1.0'}</Text>
              </View>
              <View style={[s.deviceRow, { borderBottomWidth: 0 }]}>
                <Text style={s.deviceKey}>{t.p2pNetworkPower}</Text>
                <View style={s.powerBar}>
                  <View style={[s.powerFill, { width: `${Math.min(100, ((device.multiplier ?? 1) / 3) * 100)}%` as any }]} />
                </View>
              </View>
            </View>
          </View>
        )}

        {/* Historique quotidien */}
        {history.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>{t.p2pHistoryDays.replace('{{n}}', String(history.length)).toUpperCase()}</Text>
            {history.map((day, i) => (
              <View key={i} style={s.dayRow}>
                <View style={s.dayLeft}>
                  <Text style={s.dayDate}>{fmtDay(day.day, lang)}</Text>
                  <Text style={s.dayDevice}>
                    {day.device_brand ? `${day.device_brand} · ` : ''}{fmtRam(day.total_memory_mb)}
                  </Text>
                </View>
                <View style={s.dayRight}>
                  <View style={s.dayBar}>
                    <View style={[
                      s.dayBarFill,
                      { width: `${Math.min(100, (day.active_minutes / 120) * 100)}%` as any }
                    ]} />
                  </View>
                  <Text style={s.dayMin}>{fmt(day.active_minutes)}</Text>
                  {day.power_multiplier && day.power_multiplier > 1 && (
                    <Text style={s.dayMult}>×{day.power_multiplier.toFixed(1)}</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}

        {history.length === 0 && !loading && (
          <View style={s.empty}>
            <Text style={s.emptyIcon}>⬡</Text>
            <Text style={s.emptyText}>{t.p2pEmptyTitle}</Text>
            <Text style={s.emptyHint}>{t.p2pEmptySub}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 16 },
  back: { color: colors.gold2, fontSize: 14 },
  headerTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.fg },
  scroll: { padding: 20, paddingBottom: 60, gap: 20 },

  scoreCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 16, padding: 20, gap: 10 },
  scoreLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scoreLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },
  infoBtn: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  infoBtnText: { fontSize: 11, color: colors.dim },
  scoreValue: { fontSize: 52, fontWeight: '900', color: colors.gold, letterSpacing: -2 },
  scoreTrack: { height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden' },
  scoreFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 3 },
  creditsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  creditsLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  creditsValue: { fontFamily: 'Courier New', fontSize: 14, fontWeight: '700', color: colors.gold2 },

  section: { gap: 12 },
  sectionTitle: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 3, color: colors.muted },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statBox: { flex: 1, minWidth: '45%', backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, gap: 4 },
  statVal: { fontSize: 18, fontWeight: '800', color: colors.fg, letterSpacing: -0.5 },
  statLbl: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1 },

  deviceCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, overflow: 'hidden' },
  deviceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  deviceKey: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },
  deviceVal: { fontSize: 13, fontWeight: '600', color: colors.fg },
  powerBar: { flex: 1, height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden', marginLeft: 12 },
  powerFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 3 },

  dayRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 12 },
  dayLeft: { width: 120, gap: 2 },
  dayDate: { fontSize: 12, color: colors.fg, fontWeight: '600' },
  dayDevice: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 0.5 },
  dayRight: { flex: 1, gap: 4 },
  dayBar: { height: 4, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden' },
  dayBarFill: { height: '100%', backgroundColor: colors.gold2, borderRadius: 2 },
  dayMin: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2 },
  dayMult: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold },

  chartCard: {
    backgroundColor: colors.bg1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 16,
    paddingBottom: 20,
  },

  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyIcon: { fontSize: 40, color: colors.muted },
  emptyText: { fontSize: 14, color: colors.muted, textAlign: 'center' },
  emptyHint: { fontSize: 12, color: colors.dim, textAlign: 'center', lineHeight: 18 },

  nodeCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', borderRadius: 16, padding: 16, gap: 10 },
  nodeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nodeDot: { width: 8, height: 8, borderRadius: 4 },
  nodeStatusText: { fontSize: 12, color: colors.dim, fontFamily: 'Courier New', letterSpacing: 0.3 },
  nodeStatsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  nodeStatBox: { flex: 1, backgroundColor: colors.bg2, borderRadius: 10, padding: 10, gap: 3 },
  nodeStatVal: { fontSize: 16, fontWeight: '800', color: colors.gold2, letterSpacing: -0.3 },
  nodeStatLbl: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1 },
})
