// Coaching IA RETIRÉ (décision Marvin 2026-07-15). L'écran est neutralisé : toute
// navigation vers /coaching rebondit vers l'accueil. Le fichier est conservé (plutôt que
// supprimé) pour ne casser aucune route ni import résiduel ; il peut être supprimé plus tard.
import { Redirect } from 'expo-router'
export default function Coaching() {
  return <Redirect href="/(tabs)" />
}
