import { ScrollView, Text, TouchableOpacity, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { colors } from '../lib/theme'

export default function PrivacyScreen() {
  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>← Retour</Text>
        </TouchableOpacity>
        <Text style={s.title}>Politique de confidentialité</Text>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text style={s.updated}>Dernière mise à jour : juin 2026</Text>

        <Text style={s.h2}>1. Collecte des données</Text>
        <Text style={s.p}>
          Marcus Vance Network collecte uniquement les informations nécessaires au fonctionnement de l'application : adresse e-mail, nom, prénom, et données de progression dans les cours et podcasts. Aucune donnée sensible n'est collectée sans votre consentement explicite.
        </Text>

        <Text style={s.h2}>2. Utilisation des données</Text>
        <Text style={s.p}>
          Vos données sont utilisées exclusivement pour :{'\n'}
          • Gérer votre compte et votre accès au contenu{'\n'}
          • Personnaliser votre expérience d'apprentissage{'\n'}
          • Envoyer des notifications push (avec votre consentement){'\n'}
          • Calculer votre score de contribution P2P
        </Text>

        <Text style={s.h2}>3. Partage des données</Text>
        <Text style={s.p}>
          Nous ne vendons ni ne partageons vos données personnelles avec des tiers, sauf obligation légale. Les paiements sont traités par Stripe, soumis à leur propre politique de confidentialité.
        </Text>

        <Text style={s.h2}>4. Sécurité</Text>
        <Text style={s.p}>
          Vos données sont stockées sur des serveurs sécurisés (Google Cloud Platform). Les tokens d'authentification sont chiffrés sur votre appareil via le stockage sécurisé système.
        </Text>

        <Text style={s.h2}>5. Données de paiement</Text>
        <Text style={s.p}>
          Marcus Vance Network ne stocke aucune information de carte bancaire. Tous les paiements sont gérés par Stripe (PCI-DSS Level 1). Seuls le montant, la date et le résultat de la transaction sont conservés.
        </Text>

        <Text style={s.h2}>6. Réseau P2P</Text>
        <Text style={s.p}>
          Si vous activez le nœud P2P, votre adresse IP peut être partiellement visible par d'autres nœuds du réseau. Vous pouvez désactiver cette fonctionnalité à tout moment depuis les paramètres.
        </Text>

        <Text style={s.h2}>7. Vos droits</Text>
        <Text style={s.p}>
          Conformément au RGPD, vous disposez des droits suivants :{'\n'}
          • Accès à vos données personnelles{'\n'}
          • Rectification des informations inexactes{'\n'}
          • Suppression de votre compte et de vos données{'\n'}
          • Portabilité de vos données{'\n\n'}
          Pour exercer ces droits, contactez : support@marcusvance.com
        </Text>

        <Text style={s.h2}>8. Cookies et traceurs</Text>
        <Text style={s.p}>
          L'application mobile n'utilise pas de cookies. Des identifiants anonymes sont utilisés uniquement pour améliorer les performances et corriger les bugs.
        </Text>

        <Text style={s.h2}>9. Modifications</Text>
        <Text style={s.p}>
          Nous pouvons mettre à jour cette politique. Toute modification significative sera notifiée via l'application. L'utilisation continue de l'app après modification constitue votre acceptation.
        </Text>

        <Text style={s.h2}>10. Contact</Text>
        <Text style={s.p}>
          Marcus Vance Network{'\n'}
          Email : support@marcusvance.com{'\n'}
          Site : marcusvance.com
        </Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { color: colors.gold2, fontSize: 14, marginBottom: 10 },
  title: { fontSize: 20, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  content: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 60 },
  updated: { fontFamily: 'Courier New', fontSize: 10, color: colors.muted, letterSpacing: 1, marginBottom: 24 },
  h2: { fontSize: 15, fontWeight: '800', color: colors.gold2, marginTop: 20, marginBottom: 8 },
  p: { fontSize: 14, color: colors.dim, lineHeight: 22 },
})
