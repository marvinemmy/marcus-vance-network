import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { palette, fontFamily, fontSize, sp, radius } from '../lib/design'
import Icon from '../lib/Icon'
import { useLang } from '../lib/LanguageContext'

/**
 * LeagueBanner — POINT D'ENTRÉE VISIBLE vers le classement hebdomadaire.
 *
 * L'écran Ligue (`/(tabs)/league`) est entièrement construit mais RETIRÉ de la nav du
 * bas (`href: null`, règle ≤5 onglets) — il était donc invisible, alors que le
 * classement social est le levier de rétention n°1 du marché (Duolingo/Sololearn : on
 * revient DÉFENDRE son rang). On le révèle par cette bannière sur l'Accueil plutôt que
 * par un 6ᵉ onglet (qui casserait la nav mesurée) ou une 9ᵉ tuile d'accès rapide (qui
 * romprait l'invariant « 4 rangées pleines de 2 »). La route existe : `router.push`
 * l'atteint malgré `href: null`. Zéro nouvelle clé i18n : réutilise `leagueTitle` /
 * `leagueViewBtn`, déjà traduits dans les 13 langues.
 */
export default function LeagueBanner({ style }: { style?: any }) {
  const { t } = useLang()
  return (
    <TouchableOpacity
      style={[s.card, style]}
      activeOpacity={0.85}
      onPress={() => { Haptics.selectionAsync(); router.push('/(tabs)/league' as any) }}
      accessibilityRole="button"
      accessibilityLabel={t.leagueViewBtn}
    >
      <View style={s.iconWrap}><Icon name="trophy" size={24} active /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{t.leagueTitle}</Text>
        <Text style={s.sub}>{t.leagueWeeklyReset}</Text>
      </View>
      <View style={s.cta}>
        <Text style={s.ctaText}>{t.leagueViewBtn}</Text>
        <Icon name="next" size={14} active />
      </View>
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: sp[3],
    backgroundColor: palette.brandFaint, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.brand + '66',
    borderRadius: radius.lg, padding: sp[4],
  },
  iconWrap: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.brand + '22' },
  title: { color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg },
  sub: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, marginTop: 2 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ctaText: { color: palette.brandSubtle, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, letterSpacing: 0.3 },
})
