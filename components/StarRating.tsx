import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { palette, sp, radius, fontSize, fontFamily } from '../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Props = {
  rating: number
  onRate?: (r: number) => void
  size?: number
  readonly?: boolean
}

export default function StarRating({ rating, onRate, size = 28, readonly = false }: Props) {
  return (
    <View style={s.row}>
      {[1, 2, 3, 4, 5].map(star => {
        const filled = rating >= star
        const half = !filled && rating >= star - 0.5

        if (readonly) {
          return (
            <Text
              key={star}
              style={[s.star, { fontSize: size, color: filled || half ? colors.gold2 : colors.muted }]}
            >
              {filled ? '★' : half ? '⯨' : '☆'}
            </Text>
          )
        }

        return (
          <View key={star} style={[s.starWrap, { width: size, height: size }]}>
            {/* Left half → half star */}
            <TouchableOpacity
              style={[s.halfLeft, { width: size / 2, height: size }]}
              onPress={() => onRate?.(star - 0.5)}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 0 }}
            />
            {/* Right half → full star */}
            <TouchableOpacity
              style={[s.halfRight, { width: size / 2, height: size }]}
              onPress={() => onRate?.(star)}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6, left: 0, right: 2 }}
            />
            {/* Star text — sits behind the transparent touchables */}
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <Text
                style={[s.star, s.starCentered, { fontSize: size, color: filled || half ? colors.gold2 : colors.muted }]}
              >
                {filled ? '★' : half ? '⯨' : '☆'}
              </Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  starWrap: { position: 'relative' },
  star: {},
  starCentered: { textAlign: 'center' },
  halfLeft: { position: 'absolute', left: 0, top: 0, zIndex: 1 },
  halfRight: { position: 'absolute', right: 0, top: 0, zIndex: 1 },
})
