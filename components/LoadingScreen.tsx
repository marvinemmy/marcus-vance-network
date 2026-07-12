import { View, Text, ActivityIndicator, StyleSheet } from 'react-native'
import { palette, sp, fontSize, fontFamily } from '../lib/design'

// Écran de chargement PLEIN, avec TEXTE — pas juste un spinner nu. Sans libellé, un
// utilisateur (surtout un nouveau, à sa première leçon) ne sait pas si l'app charge ou
// a gelé : l'indicateur muet lit « figé ». Le texte transforme l'attente en feedback.
//
// `message` est fourni par l'appelant (source i18n), jamais codé en dur ici : ce
// composant reste réutilisable dans les 13 langues et pour n'importe quel écran qui
// prépare du contenu (leçon, cours…). Il ne dépend PAS du contexte de langue lui-même
// pour rester pur et testable.
type Props = {
  /** Libellé affiché sous l'indicateur (ex. « Préparation de votre leçon… »). */
  message: string
  /** Marge haute avant l'indicateur (défaut : centré verticalement dans son parent). */
  marginTop?: number
}

export default function LoadingScreen({ message, marginTop }: Props) {
  return (
    <View
      style={[s.wrap, marginTop != null && { justifyContent: 'flex-start', paddingTop: marginTop }]}
      // Le lecteur d'écran annonce l'attente au lieu de laisser un blanc silencieux.
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={message}
      accessibilityState={{ busy: true }}
    >
      <ActivityIndicator size="large" color={palette.brandLight} />
      <Text style={s.message}>{message}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: sp[4],
    paddingHorizontal: sp[6],
    backgroundColor: palette.bg,
  },
  message: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.sansMedium,
    color: palette.muted,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
})
