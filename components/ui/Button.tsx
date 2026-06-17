import { TouchableOpacity, Text, ActivityIndicator, StyleSheet, ViewStyle, StyleProp } from 'react-native'
import * as Haptics from 'expo-haptics'
import { palette, radius, sp, fontSize, fontFamily } from '../../lib/design'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

type Props = {
  label: string
  onPress: () => void
  variant?: Variant
  size?: Size
  loading?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  haptic?: boolean
}

export default function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  style,
  haptic = true,
}: Props) {
  function handlePress() {
    if (haptic) Haptics.selectionAsync()
    onPress()
  }

  const isDisabled = disabled || loading

  return (
    <TouchableOpacity
      style={[
        s.base,
        s[`size_${size}`],
        s[`variant_${variant}`],
        isDisabled && s.disabled,
        style,
      ]}
      onPress={handlePress}
      disabled={isDisabled}
      activeOpacity={0.75}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? palette.onBrand : palette.fg}
        />
      ) : (
        <Text style={[s.label, s[`labelVariant_${variant}`], s[`labelSize_${size}`]]}>
          {label}
        </Text>
      )}
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    flexDirection: 'row',
  },
  disabled: { opacity: 0.45 },

  // Sizes
  size_sm: { paddingVertical: sp[2], paddingHorizontal: sp[4], minHeight: 36 },
  size_md: { paddingVertical: sp[3], paddingHorizontal: sp[6], minHeight: 44 },
  size_lg: { paddingVertical: sp[4], paddingHorizontal: sp[8], minHeight: 56 },

  // Variants
  variant_primary:   { backgroundColor: palette.brand },
  variant_secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: palette.borderMid },
  variant_ghost:     { backgroundColor: 'transparent' },
  variant_danger:    { backgroundColor: palette.negativeFaint, borderWidth: 1, borderColor: palette.negative + '50' },

  // Labels
  label: { fontFamily: fontFamily.sansBold },
  labelVariant_primary:   { color: palette.onBrand },
  labelVariant_secondary: { color: palette.fg },
  labelVariant_ghost:     { color: palette.brandLight },
  labelVariant_danger:    { color: palette.negative },
  labelSize_sm: { fontSize: fontSize.sm },
  labelSize_md: { fontSize: fontSize.md, fontFamily: fontFamily.sansXBold },
  labelSize_lg: { fontSize: fontSize.lg, fontFamily: fontFamily.sansXBold },
})
