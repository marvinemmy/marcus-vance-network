import { Text as RNText, TextStyle, StyleProp } from 'react-native'
import { fontSize, fontFamily, lineHeight, palette } from '../../lib/design'

type Variant =
  | 'display2' | 'display1'
  | 'h1' | 'h2' | 'h3' | 'h4'
  | 'lg' | 'md' | 'sm' | 'xs'
  | 'caption' | 'mini' | 'micro'
  | 'mono' | 'label'

type Weight = 'regular' | 'medium' | 'semibold' | 'bold' | 'extrabold' | 'black'

type Props = {
  variant?: Variant
  weight?: Weight
  color?: string
  align?: 'left' | 'center' | 'right'
  numberOfLines?: number
  adjustsFontSizeToFit?: boolean
  minimumFontScale?: number
  style?: StyleProp<TextStyle>
  children: React.ReactNode
  onPress?: () => void
}

const VARIANT_STYLES: Record<Variant, TextStyle> = {
  display2: { fontSize: fontSize.display2, fontFamily: fontFamily.sansBlack,  lineHeight: fontSize.display2 * lineHeight.tight },
  display1: { fontSize: fontSize.display1, fontFamily: fontFamily.sansBlack,  lineHeight: fontSize.display1 * lineHeight.tight },
  h1:       { fontSize: fontSize.h1,       fontFamily: fontFamily.sansXBold,  lineHeight: fontSize.h1 * lineHeight.snug },
  h2:       { fontSize: fontSize.h2,       fontFamily: fontFamily.sansXBold,  lineHeight: fontSize.h2 * lineHeight.snug },
  h3:       { fontSize: fontSize.h3,       fontFamily: fontFamily.sansBold,   lineHeight: fontSize.h3 * lineHeight.snug },
  h4:       { fontSize: fontSize.h4,       fontFamily: fontFamily.sansBold,   lineHeight: fontSize.h4 * lineHeight.normal },
  lg:       { fontSize: fontSize.lg,       fontFamily: fontFamily.sans,       lineHeight: fontSize.lg * lineHeight.normal },
  md:       { fontSize: fontSize.md,       fontFamily: fontFamily.sans,       lineHeight: fontSize.md * lineHeight.normal },
  sm:       { fontSize: fontSize.sm,       fontFamily: fontFamily.sans,       lineHeight: fontSize.sm * lineHeight.normal },
  xs:       { fontSize: fontSize.xs,       fontFamily: fontFamily.sans,       lineHeight: fontSize.xs * lineHeight.normal },
  caption:  { fontSize: fontSize.caption,  fontFamily: fontFamily.sansMedium, lineHeight: fontSize.caption * lineHeight.normal },
  mini:     { fontSize: fontSize.mini,     fontFamily: fontFamily.sansMedium, lineHeight: fontSize.mini * lineHeight.normal },
  micro:    { fontSize: fontSize.micro,    fontFamily: fontFamily.sansMedium, lineHeight: fontSize.micro * lineHeight.normal },
  mono:     { fontSize: fontSize.micro,    fontFamily: fontFamily.mono,       letterSpacing: 1.5 },
  label:    { fontSize: fontSize.micro,    fontFamily: fontFamily.sansSemibold, letterSpacing: 1.5, textTransform: 'uppercase' },
}

const WEIGHT_FONT: Record<Weight, string> = {
  regular:   fontFamily.sans,
  medium:    fontFamily.sansMedium,
  semibold:  fontFamily.sansSemibold,
  bold:      fontFamily.sansBold,
  extrabold: fontFamily.sansXBold,
  black:     fontFamily.sansBlack,
}

export default function UIText({
  variant = 'md',
  weight,
  color = palette.fg,
  align = 'left',
  numberOfLines,
  adjustsFontSizeToFit,
  minimumFontScale,
  style,
  children,
  onPress,
}: Props) {
  const variantStyle = VARIANT_STYLES[variant]
  const fontFam = weight ? WEIGHT_FONT[weight] : variantStyle.fontFamily

  return (
    <RNText
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      minimumFontScale={minimumFontScale}
      onPress={onPress}
      style={[
        variantStyle,
        { fontFamily: fontFam, color, textAlign: align },
        style,
      ]}
    >
      {children}
    </RNText>
  )
}
