import { useRef, useEffect, useMemo, useState } from 'react'
import {
  View, Text, TouchableOpacity, ScrollView,
  StyleSheet, Animated, Platform,
} from 'react-native'
import { palette, fontSize, fontFamily } from '../lib/design'
import { useLang } from '../lib/LanguageContext'
import type { T } from '../lib/i18n'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

const DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'] as const
type Day = typeof DAYS[number]
// Clés canoniques 'lun'..'dim' conservées (indexation des données + sélection) ;
// l'affichage passe par i18n via cette table.
const DAY_KEY: Record<Day, keyof T> = {
  lun: 'dayMon', mar: 'dayTue', mer: 'dayWed', jeu: 'dayThu', ven: 'dayFri', sam: 'daySat', dim: 'daySun',
}
export type HourBucket = { hour: number; idleScore: number; p2pActive: boolean }
export type WeekData = Record<Day, HourBucket[]>

const THRESHOLD = 0.6
const MAX_BAR_H = 72
const BLUE = '#0A84FF'
const BLUE_LIGHT = '#5AB0FF'

function buildDay(scores: number[]): HourBucket[] {
  return scores.map((s, hour) => ({ hour, idleScore: s, p2pActive: s >= THRESHOLD }))
}

// Patterns réalistes : nuit/tôt matin = disponible pour P2P
const WD = [0.95,0.93,0.92,0.90,0.88,0.85,0.58,0.22,0.13,0.09,0.11,0.09,0.11,0.10,0.12,0.09,0.14,0.19,0.28,0.38,0.44,0.50,0.54,0.70]
const WE = [0.90,0.88,0.92,0.93,0.91,0.88,0.74,0.54,0.38,0.28,0.23,0.18,0.23,0.18,0.23,0.28,0.33,0.38,0.44,0.54,0.62,0.67,0.72,0.82]
const VE = [0.95,0.93,0.92,0.90,0.88,0.85,0.58,0.22,0.13,0.09,0.11,0.09,0.11,0.10,0.12,0.09,0.14,0.19,0.48,0.54,0.60,0.65,0.70,0.75]

const DEFAULT_WEEK: WeekData = {
  lun: buildDay(WD), mar: buildDay(WD), mer: buildDay(WD),
  jeu: buildDay(WD), ven: buildDay(VE),
  sam: buildDay(WE), dim: buildDay(WE),
}

export function P2PActivityChart({ data }: { data?: Partial<WeekData> }) {
  const { t } = useLang()
  const [selDay, setSelDay] = useState<Day>('lun')
  const pulseAnim = useRef(new Animated.Value(0)).current
  const barAnims = useRef(
    Array.from({ length: 24 }, () => new Animated.Value(0))
  ).current

  // Pulse loop pour le glow P2P
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        // useNativeDriver: FALSE obligatoire — pulseAnim pilote `glowOpacity`, appliqué sur le
        // MÊME <Animated.View> que `height: bloomH` (piloté par barAnims en JS). Mélanger un driver
        // natif (opacity) et JS (height) sur le même nœud fait CRASHER l'écran « Voir mes
        // contributions » (« animated node moved to native »). On garde tout en JS → plus de crash.
        Animated.timing(pulseAnim, { toValue: 1, duration: 1250, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 1250, useNativeDriver: false }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [pulseAnim])

  const week = useMemo<WeekData>(() => ({ ...DEFAULT_WEEK, ...(data ?? {}) }), [data])
  const buckets = week[selDay]

  // Animation hauteur barres quand on change de jour
  useEffect(() => {
    barAnims.forEach(a => a.setValue(0))
    Animated.stagger(
      6,
      barAnims.map((anim, i) =>
        Animated.spring(anim, {
          toValue: buckets[i]?.idleScore ?? 0,
          useNativeDriver: false,
          tension: 120,
          friction: 9,
        })
      )
    ).start()
  }, [selDay]) // eslint-disable-line react-hooks/exhaustive-deps

  const p2pHours = buckets.filter(b => b.p2pActive).map(b => b.hour)
  const peakLabel =
    p2pHours.length > 0
      ? `🛰️  ${String(t.p2pPeakRange).replace('{{start}}', String(p2pHours[0])).replace('{{end}}', String(p2pHours[p2pHours.length - 1] + 1))}`
      : String(t.p2pNoPeak)

  const glowOpacity = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.85] })

  return (
    <View style={cs.root}>
      {/* Sélecteur de jour */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={cs.dayRow}
      >
        {DAYS.map(d => (
          <TouchableOpacity key={d} onPress={() => setSelDay(d)} style={cs.dayBtn} activeOpacity={0.7}>
            <Text style={[cs.dayLabel, selDay === d && cs.dayLabelActive]}>
              {String(t[DAY_KEY[d]]).toUpperCase()}
            </Text>
            {selDay === d && <View style={cs.dayUnderline} />}
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Légende pic */}
      <Text style={cs.legend}>{peakLabel}</Text>

      {/* Zone barres */}
      <View style={cs.chart}>
        {buckets.map((b, i) => {
          const isP2p = b.p2pActive
          const barH = barAnims[i].interpolate({
            inputRange: [0, 1],
            outputRange: [2, MAX_BAR_H],
          })
          const bloomH = barAnims[i].interpolate({
            inputRange: [0, 1],
            outputRange: [6, MAX_BAR_H + 10],
          })

          return (
            <View key={b.hour} style={cs.col}>
              <View style={[cs.colInner, { height: MAX_BAR_H }]}>
                {/* Bloom Android / renfort glow */}
                {isP2p && (
                  <Animated.View
                    style={[
                      cs.bloom,
                      { height: bloomH, opacity: glowOpacity },
                    ]}
                  />
                )}
                {/* Barre */}
                <Animated.View
                  style={[
                    cs.bar,
                    isP2p ? cs.barP2p : cs.barHuman,
                    { height: barH },
                  ]}
                />
              </View>
            </View>
          )
        })}
      </View>

      {/* Repères horaires */}
      <View style={cs.markersRow}>
        {([0, 6, 12, 18, 23] as const).map(h => (
          <Text
            key={h}
            style={[
              cs.markerTxt,
              // eslint-disable-next-line react-native/no-inline-styles
              { position: 'absolute', left: `${(h / 23) * 100}%` as any },
            ]}
          >
            {h === 0 ? '0' : h === 6 ? '6a' : h === 12 ? '12p' : h === 18 ? '6p' : '12a'}
          </Text>
        ))}
      </View>
    </View>
  )
}

const cs = StyleSheet.create({
  root: { gap: 10 },

  dayRow: { flexDirection: 'row', gap: 2, paddingBottom: 2 },
  dayBtn: { paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center', minWidth: 44 },
  dayLabel: {
    fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted,
  },
  dayLabelActive: { color: BLUE_LIGHT },
  dayUnderline: { height: 2, width: 20, backgroundColor: BLUE, borderRadius: 1, marginTop: 3 },

  legend: {
    fontFamily: 'Courier New', fontSize: 9, letterSpacing: 0.8,
    color: colors.muted, paddingHorizontal: 2,
  },

  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 1.5,
    paddingHorizontal: 2,
    paddingVertical: 4,
  },
  col: { flex: 1, alignItems: 'center' },
  colInner: {
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
    overflow: 'visible',
  },

  bloom: {
    position: 'absolute',
    bottom: -2,
    left: -3,
    right: -3,
    borderRadius: 8,
    backgroundColor: BLUE,
    ...(Platform.OS === 'ios' ? {
      shadowColor: BLUE,
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.6,
      shadowRadius: 12,
    } : {}),
  },

  bar: {
    width: '85%',
    borderRadius: 3,
    minHeight: 2,
    ...(Platform.OS === 'ios' ? {
      shadowOffset: { width: 0, height: 0 },
    } : {}),
  },
  barHuman: { backgroundColor: '#3A3F47' },
  barP2p: {
    backgroundColor: BLUE,
    ...(Platform.OS === 'ios' ? {
      shadowColor: BLUE,
      shadowOpacity: 0.95,
      shadowRadius: 6,
    } : {
      elevation: 8,
    }),
  },

  markersRow: { height: 16, position: 'relative' },
  markerTxt: {
    fontFamily: 'Courier New', fontSize: 8,
    color: colors.muted, letterSpacing: 0.5,
  },
})
