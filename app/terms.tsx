import { ScrollView, View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { router } from 'expo-router'
import { colors } from '../lib/theme'

export default function TermsScreen() {
  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Text style={s.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>Conditions d'utilisation</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={s.scroll}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.date}>Dernière mise à jour : 1er juin 2025</Text>

        <Section title="1. Acceptation des conditions">
          En créant un compte sur l'application Marcus Vance (ci-après "l'Application"), vous acceptez
          pleinement et sans réserve les présentes Conditions d'Utilisation. Si vous n'acceptez pas ces
          conditions, veuillez ne pas utiliser l'Application.
        </Section>

        <Section title="2. Description du service">
          Marcus Vance est une plateforme éducative proposant des cours en ligne, podcasts et un réseau
          communautaire pour entrepreneurs. L'accès à certains contenus est conditionné à un abonnement
          ou à un score de contribution.
        </Section>

        <Section title="3. Conditions d'accès et inscription">
          Pour créer un compte, vous devez :{'\n\n'}
          • Être âgé(e) d'au moins 18 ans{'\n'}
          • Fournir des informations exactes et à jour{'\n'}
          • Disposer d'une adresse email valide{'\n'}
          • Accepter la collecte de données décrite dans notre Politique de Confidentialité{'\n\n'}
          Vous êtes responsable de la confidentialité de vos identifiants de connexion.
        </Section>

        <Section title="4. Propriété intellectuelle">
          Tous les contenus présents sur l'Application (cours, vidéos, podcasts, textes, images,
          graphiques) sont la propriété exclusive de Marcus Vance LLC ou de ses partenaires et sont
          protégés par les lois américaines et internationales sur la propriété intellectuelle.{'\n\n'}
          Toute reproduction, distribution, modification ou utilisation commerciale sans autorisation
          écrite préalable est strictement interdite.
        </Section>

        <Section title="5. Politique d'utilisation acceptable">
          Il est strictement interdit de :{'\n\n'}
          • Partager vos identifiants de connexion{'\n'}
          • Télécharger ou redistribuer les contenus premium{'\n'}
          • Utiliser l'Application à des fins illicites{'\n'}
          • Harceler d'autres membres de la communauté{'\n'}
          • Tenter de compromettre la sécurité de la plateforme{'\n'}
          • Usurper l'identité d'une autre personne
        </Section>

        <Section title="6. Abonnements et paiements">
          Certains contenus nécessitent un abonnement payant. En souscrivant :{'\n\n'}
          • Les frais sont facturés selon la fréquence choisie (mensuelle ou annuelle){'\n'}
          • Les paiements sont non remboursables sauf obligation légale{'\n'}
          • Vous pouvez annuler à tout moment — l'accès reste actif jusqu'à la fin de la période{'\n'}
          • Les prix peuvent évoluer avec un préavis de 30 jours
        </Section>

        <Section title="7. Score de contribution et réseau P2P">
          Le réseau P2P et certains cours sont accessibles via un score de contribution accumulé en
          complétant des leçons. Marcus Vance se réserve le droit de modifier les règles d'attribution
          du score à tout moment.
        </Section>

        <Section title="8. Confidentialité et données personnelles (CCPA)">
          Marcus Vance LLC est une société américaine soumise au California Consumer Privacy Act (CCPA).
          {'\n\n'}
          Vous disposez des droits suivants sur vos données :{'\n\n'}
          • Droit de savoir quelles données sont collectées{'\n'}
          • Droit de demander la suppression de vos données{'\n'}
          • Droit de vous opposer à la vente de vos données{'\n'}
          • Droit à l'égalité de traitement si vous exercez ces droits{'\n\n'}
          Pour exercer vos droits : contact@marcusvance.com
        </Section>

        <Section title="9. Limitation de responsabilité">
          L'Application est fournie "telle quelle". Marcus Vance LLC ne garantit pas l'absence
          d'interruptions ou d'erreurs. Notre responsabilité totale ne pourra excéder le montant payé
          par vous au cours des 12 derniers mois.
        </Section>

        <Section title="10. Résiliation">
          Marcus Vance LLC se réserve le droit de suspendre ou supprimer votre compte en cas de
          violation des présentes conditions. Vous pouvez supprimer votre compte à tout moment en
          contactant notre support.
        </Section>

        <Section title="11. Droit applicable">
          Les présentes conditions sont régies par le droit de l'État de Delaware, États-Unis.
          Tout litige sera soumis à la juridiction exclusive des tribunaux de l'État de Delaware.
        </Section>

        <Section title="12. Contact">
          Marcus Vance LLC{'\n'}
          Email : contact@marcusvance.com{'\n'}
          Site web : https://marcusvance.com
        </Section>

        <TouchableOpacity style={s.closeBtn} onPress={() => router.back()}>
          <Text style={s.closeBtnTxt}>Retour à l'inscription →</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      <Text style={s.sectionBody}>{children}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  root:        { flex: 1, backgroundColor: colors.bg },
  header:      { flexDirection: 'row', alignItems: 'center', paddingTop: 56, paddingBottom: 16, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  backBtn:     { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backIcon:    { color: colors.gold, fontSize: 22 },
  headerTitle: { flex: 1, textAlign: 'center', color: colors.fg, fontSize: 15, fontWeight: '700' },
  scroll:      { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 60 },
  logo:        { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 4, color: colors.gold2, marginBottom: 4 },
  date:        { color: colors.muted, fontSize: 11, fontFamily: 'Courier New', marginBottom: 28 },
  section:     { marginBottom: 24 },
  sectionTitle:{ color: colors.gold2, fontSize: 13, fontWeight: '700', fontFamily: 'Courier New', letterSpacing: 0.5, marginBottom: 8 },
  sectionBody: { color: colors.fg2, fontSize: 13, lineHeight: 21 },
  closeBtn:    { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 100, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  closeBtnTxt: { color: colors.gold, fontWeight: '700', fontSize: 14 },
})
