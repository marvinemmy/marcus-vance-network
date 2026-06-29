import { View, Text, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { palette } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'

// Communauté : volontairement réduite à un état "Bientôt disponible" HONNÊTE.
// L'ancienne version affichait un paywall (~29$) et des salons mockés alors qu'AUCUN backend
// communauté n'existe → promesse non tenue / arnaque ressentie. On ne montre donc rien de
// payant ni de faux tant que le backend (salons, messages, modération, paiement réel) n'est
// pas en place. Le code précédent reste dans l'historique git pour être restauré le jour où
// le backend existera.
export default function CommunityScreen() {
  const { t } = useLang()
  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.center}>
        <Text style={s.icon}>◍</Text>
        <Text style={s.title}>{t.communityTitle}</Text>
        <View style={s.badge}><Text style={s.badgeText}>{t.communitySoonBadge}</Text></View>
        <Text style={s.body}>{t.communityBody}</Text>
      </View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  icon: { fontSize: 48, color: palette.brand, marginBottom: 12 },
  title: { fontSize: 24, color: palette.fg, fontWeight: '800', marginBottom: 10 },
  badge: {
    borderWidth: 1, borderColor: palette.border, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 4, marginBottom: 14,
  },
  badgeText: { fontSize: 13, color: palette.brandLight, fontWeight: '700' },
  body: { fontSize: 14, color: palette.muted, textAlign: 'center', lineHeight: 21 },
})
