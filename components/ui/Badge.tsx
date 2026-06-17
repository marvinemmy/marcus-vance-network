import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native'
import { palette, radius, sp, fontSize, fontFamily } from '../../lib/design'

type Variant = 'brand' | 'positive' | 'negative' | 'info' | 'neutral' | 'custom'
type Size = 'sm' | 'md'

type Props = {
  label: string
  variant?: Variant
  size?: Size
  color?: string
  bg?: string
  style?: StyleProp<ViewStyle>
  dot?: boolean
}

const VARIANT_COLORS: Record<Variant, { color: string; bg: string }> = {
  brand:    { color: palette.brandLight,  bg: palette.brandFaint },
  positive: { color: palette.positive,    bg: palette.positiveFaint },
  negative: { color: palette.negative,    bg: palette.negativeFaint },
  info:     { color: palette.info,        bg: palette.infoFaint },
  neutral:  { color: palette.muted,       bg: palette.surface3 },
  custom:   { color: palette.fg,          bg: palette.surface2 },
}

export default function Badge({
  label,
  variant = 'neutral',
  size = 'sm',
  color,
  bg,
  style,
  dot = false,
}: Props) {
  const vc = VARIANT_COLORS[variant]
  const textColor = color ?? vc.color
  const bgColor = bg ?? vc.bg

  return (
    <View style={[s.base, s[`size_${size}`], { backgroundColor: bgColor }, style]}>
      {dot && <View style={[s.dot, { backgroundColor: textColor }]} />}
      <Text style={[s.label, s[`labelSize_${size}`], { color: textColor }]}>
        {label}
      </Text>
    </View>
  )
}

const s = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.full,
    alignSelf: 'flex-start',
    gap: 4,
  },
  dot: { width: 5, height: 5, borderRadius: 3 },
  label: { fontFamily: fontFamily.sansSemibold },

  size_sm: { paddingVertical: sp[0] + 2, paddingHorizontal: sp[2] },
  size_md: { paddingVertical: sp[1], paddingHorizontal: sp[3] },

  labelSize_sm: { fontSize: fontSize.caption, letterSpacing: 0.3 },
  labelSize_md: { fontSize: fontSize.xs },
})
