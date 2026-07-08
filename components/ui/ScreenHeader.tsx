import { View, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native'
import Icon from '../../lib/Icon'
import UIText from './Text'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'

/**
 * ScreenHeader — en-tête unifié pour tous les écrans Marcus.
 *
 * Remplace les en-têtes maison (SafeAreaView + View header local + styles ad hoc)
 * répétés sur chaque écran. Deux usages couverts par la même API :
 *  - Onglets : `eyebrow` (mono) + `title` (h1 black), filet inférieur.
 *  - Détails : `onBack` → bouton retour circulaire (or brandLight) + `title`.
 *
 * `right` = slot d'actions à droite (bouton filtre, solde, etc.).
 * `border` (défaut true) = filet inférieur cohérent.
 */
type Props = {
  title?: string
  eyebrow?: string
  subtitle?: string
  onBack?: () => void
  right?: React.ReactNode
  border?: boolean
  compact?: boolean
  style?: StyleProp<ViewStyle>
}

export default function ScreenHeader({
  title,
  eyebrow,
  subtitle,
  onBack,
  right,
  border = true,
  compact = false,
  style,
}: Props) {
  return (
    <View style={[s.header, border && s.headerBorder, style]}>
      {onBack ? (
        <TouchableOpacity
          onPress={onBack}
          style={s.backBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
        >
          <Icon name="back" size={18} color={palette.brandLight} />
        </TouchableOpacity>
      ) : null}

      <View style={s.mid}>
        {eyebrow ? (
          <UIText variant="mono" color={palette.muted} style={s.eyebrow}>
            {eyebrow}
          </UIText>
        ) : null}
        {title ? (
          <UIText
            variant={compact ? 'h3' : 'h1'}
            weight="black"
            color={palette.fg}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={s.title}
          >
            {title}
          </UIText>
        ) : null}
        {subtitle ? (
          <UIText variant="sm" color={palette.muted} style={s.subtitle}>
            {subtitle}
          </UIText>
        ) : null}
      </View>

      {right ? <View style={s.right}>{right}</View> : null}
    </View>
  )
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp[3],
    paddingHorizontal: sp[6],
    paddingTop: sp[6],
    paddingBottom: sp[3],
  },
  headerBorder: {
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mid: { flex: 1, gap: 2 },
  eyebrow: { letterSpacing: 3, fontSize: fontSize.mini },
  title: { letterSpacing: -0.5 },
  subtitle: { marginTop: 2 },
  right: { flexShrink: 0 },
})
