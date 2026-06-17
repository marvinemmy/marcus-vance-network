import { View, TouchableOpacity, StyleSheet, ViewStyle, StyleProp } from 'react-native'
import { palette, radius, sp, elevation } from '../../lib/design'

type Variant = 'default' | 'elevated' | 'brand' | 'flat'

type Props = {
  children: React.ReactNode
  variant?: Variant
  onPress?: () => void
  style?: StyleProp<ViewStyle>
  padding?: boolean
  activeOpacity?: number
}

export default function Card({
  children,
  variant = 'default',
  onPress,
  style,
  padding = true,
  activeOpacity = 0.75,
}: Props) {
  const containerStyle = [
    s.base,
    s[`variant_${variant}`],
    padding && s.padding,
    style,
  ]

  if (onPress) {
    return (
      <TouchableOpacity
        style={containerStyle}
        onPress={onPress}
        activeOpacity={activeOpacity}
      >
        {children}
      </TouchableOpacity>
    )
  }

  return <View style={containerStyle}>{children}</View>
}

const s = StyleSheet.create({
  base: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  padding: {
    padding: sp[4],
  },

  variant_default: {
    backgroundColor: palette.surface1,
    borderWidth: 1,
    borderColor: palette.border,
  },
  variant_elevated: {
    backgroundColor: palette.surface2,
    borderWidth: 1,
    borderColor: palette.borderMid,
    ...elevation.md,
  },
  variant_brand: {
    backgroundColor: palette.surface1,
    borderWidth: 1,
    borderColor: palette.brand + '30',
    ...elevation.brand,
  },
  variant_flat: {
    backgroundColor: palette.surface1,
  },
})
