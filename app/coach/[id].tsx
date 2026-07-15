// Coaching IA RETIRÉ (décision Marvin 2026-07-15). Détail coach neutralisé → accueil.
import { Redirect } from 'expo-router'
export default function CoachDetail() {
  return <Redirect href="/(tabs)" />
}
