// PremiumCTA — bannière « Passez Premium » réutilisable, rendant le moment PAYANT
// (accès illimité $299 via la Boutique) ATTEIGNABLE depuis Home / Profil / Cours.
// Décision Marvin (06/07) : le bouton « S'abonner » doit exister dans ces 3 écrans.
// Se masque automatiquement si l'utilisateur a déjà un plan payant.
import { useEffect, useState } from 'react'
import { TouchableOpacity, Text, View, StyleSheet, StyleProp, ViewStyle } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../lib/api-client'
import { palette } from '../lib/design'
import { useLang } from '../lib/LanguageContext'
import Icon from '../lib/Icon'

// Seuls ces plans n'ont PAS encore payé → eux seuls voient le CTA. Liste inversée à
// dessein : tout plan hérité (y compris les abonnements historiques déjà résiliés côté
// produit) compte comme « a déjà l'accès », donc aucun rachat proposé à un payeur.
const SANS_ACCES = ['', 'free', 'none']

export default function PremiumCTA({ style, compact = false }: { style?: StyleProp<ViewStyle>; compact?: boolean }) {
  const { t } = useLang()
  const [show, setShow] = useState(false)

  useEffect(() => {
    let alive = true
    api('/api/profile')
      .then((p: any) => { if (alive) setShow(SANS_ACCES.includes((p?.plan ?? '').toLowerCase())) })
      .catch(() => { if (alive) setShow(true) }) // au doute, on montre le CTA (mieux vaut proposer)
    return () => { alive = false }
  }, [])

  if (!show) return null

  const title = (t as any).premiumCtaTitle ?? 'Passez Premium'
  const sub = (t as any).premiumCtaSub ?? 'Débloquez tous les cours et bien plus'
  const cta = (t as any).premiumCtaButton ?? "S'abonner"

  return (
    <TouchableOpacity
      style={[s.card, compact && s.cardCompact, style]}
      activeOpacity={0.9}
      onPress={() => { Haptics.selectionAsync(); router.push('/shop' as any) }}
      accessibilityRole="button"
      accessibilityLabel={cta}
    >
      <Icon name="crown" size={26} />
      <View style={s.body}>
        <Text style={s.title}>{title}</Text>
        {!compact && <Text style={s.sub} numberOfLines={2}>{sub}</Text>}
      </View>
      <View style={s.pill}><Text style={s.pillText}>{cta} →</Text></View>
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(196,150,58,0.10)', borderWidth: 1, borderColor: 'rgba(232,184,75,0.4)',
    borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16,
  },
  cardCompact: { paddingVertical: 11, borderRadius: 14 },
  crown: { fontSize: 26 },
  body: { flex: 1 },
  title: { color: palette.brandLight, fontSize: 15, fontWeight: '800', letterSpacing: 0.2 },
  sub: { color: palette.fg2, fontSize: 12, lineHeight: 16, marginTop: 2 },
  pill: { backgroundColor: palette.brand, borderRadius: 100, paddingVertical: 8, paddingHorizontal: 14 },
  pillText: { color: '#0A0A0A', fontSize: 12.5, fontWeight: '800' },
})
