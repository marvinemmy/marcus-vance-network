import { View, TouchableOpacity, StyleSheet } from 'react-native'
import { palette } from '../lib/design'
import Icon from '../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

const STAR_EMPTY = 'rgba(232,184,75,0.55)'

// Une étoile <Icon> à trois états (pleine / demie / vide) — remplace les glyphes ★⯨☆.
// La demi-étoile superpose une étoile pleine rognée à gauche sur un contour.
function StarGlyph({ state, size }: { state: 'full' | 'half' | 'empty'; size: number }) {
  if (state === 'full') return <Icon name="star" size={size} color={colors.gold2} />
  if (state === 'empty') return <Icon name="starOutline" size={size} color={STAR_EMPTY} />
  return (
    <View style={{ width: size, height: size }}>
      <View style={StyleSheet.absoluteFill}>
        <Icon name="starOutline" size={size} color={STAR_EMPTY} />
      </View>
      <View style={{ position: 'absolute', left: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
        <Icon name="star" size={size} color={colors.gold2} />
      </View>
    </View>
  )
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
            <View key={star} style={s.star}>
              <StarGlyph state={filled ? 'full' : half ? 'half' : 'empty'} size={size} />
            </View>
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
            {/* Star icon — sits behind the transparent touchables */}
            <View style={[StyleSheet.absoluteFill, s.starCentered]} pointerEvents="none">
              <StarGlyph state={filled ? 'full' : half ? 'half' : 'empty'} size={size} />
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
  starCentered: { alignItems: 'center', justifyContent: 'center' },
  halfLeft: { position: 'absolute', left: 0, top: 0, zIndex: 1 },
  halfRight: { position: 'absolute', right: 0, top: 0, zIndex: 1 },
})
