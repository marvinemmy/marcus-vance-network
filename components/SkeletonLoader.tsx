import { useEffect, useRef } from 'react'
import { View, Animated, StyleSheet, ViewStyle } from 'react-native'
import { palette, sp, radius, fontSize, fontFamily } from '../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Props = { width?: number | string; height?: number; borderRadius?: number; style?: ViewStyle }

export default function Skeleton({ width = '100%', height = 16, borderRadius = 6, style }: Props) {
  const shimmer = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(shimmer, { toValue: 1, duration: 1200, useNativeDriver: true })
    )
    anim.start()
    return () => anim.stop()
  }, [shimmer])

  const translateX = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [-300, 300],
  })

  return (
    <View style={[s.base, { width: width as any, height, borderRadius, overflow: 'hidden' }, style]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          s.shimmer,
          { transform: [{ translateX }] },
        ]}
      />
    </View>
  )
}

export function SkeletonCourse() {
  return (
    <View style={s.courseRow}>
      <View style={s.thumbPlaceholder}>
        <Skeleton width="100%" height="100%" borderRadius={10} />
      </View>
      <View style={s.courseBody}>
        <Skeleton width={60} height={8} borderRadius={4} style={s.mb6} />
        <Skeleton width="90%" height={14} borderRadius={6} style={s.mb6} />
        <Skeleton width="70%" height={11} borderRadius={4} style={s.mb6} />
        <Skeleton width="40%" height={8} borderRadius={4} />
      </View>
    </View>
  )
}

export function SkeletonPodcast() {
  return (
    <View style={s.podRow}>
      <View style={{ borderRadius: 12, overflow: 'hidden' }}>
        <Skeleton width={56} height={56} borderRadius={12} />
      </View>
      <View style={s.podBody}>
        <Skeleton width={80} height={8} borderRadius={4} style={s.mb6} />
        <Skeleton width="85%" height={14} borderRadius={6} style={s.mb6} />
        <Skeleton width={100} height={10} borderRadius={4} />
      </View>
    </View>
  )
}

export function SkeletonProfile() {
  return (
    <View style={{ paddingHorizontal: 24, paddingTop: 32, gap: 20 }}>
      {/* Avatar + name */}
      <View style={{ alignItems: 'center', gap: 12 }}>
        <Skeleton width={88} height={88} borderRadius={44} />
        <Skeleton width={160} height={18} borderRadius={8} />
        <Skeleton width={100} height={12} borderRadius={6} />
      </View>
      {/* Stats row */}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Skeleton width="32%" height={64} borderRadius={12} />
        <Skeleton width="32%" height={64} borderRadius={12} />
        <Skeleton width="32%" height={64} borderRadius={12} />
      </View>
      {/* Wallet card */}
      <Skeleton width="100%" height={100} borderRadius={14} />
      {/* Section rows */}
      {[1, 2, 3].map(i => (
        <View key={i} style={{ gap: 8 }}>
          <Skeleton width={80} height={10} borderRadius={4} />
          <Skeleton width="100%" height={52} borderRadius={12} />
        </View>
      ))}
    </View>
  )
}

export function SkeletonLeagueRow() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 }}>
      <Skeleton width={32} height={20} borderRadius={6} />
      <Skeleton width={36} height={36} borderRadius={18} />
      <View style={{ flex: 1, gap: 6 }}>
        <Skeleton width="55%" height={13} borderRadius={5} />
        <Skeleton width="35%" height={10} borderRadius={4} />
      </View>
      <Skeleton width={48} height={18} borderRadius={8} />
    </View>
  )
}

export function SkeletonLeague() {
  return (
    <View style={{ paddingTop: 16 }}>
      {Array.from({ length: 10 }).map((_, i) => <SkeletonLeagueRow key={i} />)}
    </View>
  )
}

const s = StyleSheet.create({
  base: { backgroundColor: colors.bg2 },
  shimmer: {
    width: 120,
    backgroundColor: 'rgba(255,255,255,0.06)',
    transform: [{ skewX: '-15deg' }],
  },
  courseRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 16, gap: 14 },
  thumbPlaceholder: { width: 90, height: 64, borderRadius: 10, overflow: 'hidden' },
  courseBody: { flex: 1, gap: 0 },
  podRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, gap: 14 },
  podBody: { flex: 1, gap: 0 },
  mb6: { marginBottom: 6 },
})
