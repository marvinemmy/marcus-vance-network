import { ScrollView, Text, TouchableOpacity, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

export default function PrivacyScreen() {
  const { t } = useLang()
  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.title}>{t.privacyTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text style={s.updated}>{t.privacyLastUpdated}</Text>

        <Text style={s.h2}>1. Data Collection</Text>
        <Text style={s.p}>
          Marcus Vance Network collects only the information necessary for the application to work: email address, first name, last name, and progress data across courses and podcasts. No sensitive data is collected without your explicit consent.
        </Text>

        <Text style={s.h2}>2. Use of Data</Text>
        <Text style={s.p}>
          Your data is used exclusively to:{'\n'}
          • Manage your account and your access to content{'\n'}
          • Personalize your learning experience{'\n'}
          • Send push notifications (with your consent){'\n'}
          • Calculate your P2P contribution score
        </Text>

        <Text style={s.h2}>3. Data Sharing</Text>
        <Text style={s.p}>
          We do not sell or share your personal data with third parties, except where legally required. Payments are processed by Stripe, subject to its own privacy policy.
        </Text>

        <Text style={s.h2}>4. Security</Text>
        <Text style={s.p}>
          Your data is stored on secure servers (Google Cloud Platform). Authentication tokens are encrypted on your device via the system secure storage.
        </Text>

        <Text style={s.h2}>5. Payment Data</Text>
        <Text style={s.p}>
          Marcus Vance Network does not store any bank card information. All payments are handled by Stripe (PCI-DSS Level 1). Only the amount, date and result of the transaction are retained.
        </Text>

        <Text style={s.h2}>6. P2P Network</Text>
        <Text style={s.p}>
          If you enable the P2P node, your IP address may be partially visible to other nodes on the network. You can disable this feature at any time from the settings.
        </Text>

        <Text style={s.h2}>7. Your Rights</Text>
        <Text style={s.p}>
          In accordance with the GDPR, you have the following rights:{'\n'}
          • Access to your personal data{'\n'}
          • Rectification of inaccurate information{'\n'}
          • Deletion of your account and your data{'\n'}
          • Portability of your data{'\n\n'}
          To exercise these rights, contact: support@marcusvance.com
        </Text>

        <Text style={s.h2}>8. Cookies and Trackers</Text>
        <Text style={s.p}>
          The mobile application does not use cookies. Anonymous identifiers are used only to improve performance and fix bugs.
        </Text>

        <Text style={s.h2}>9. Changes</Text>
        <Text style={s.p}>
          We may update this policy. Any significant change will be notified via the application. Continued use of the app after a change constitutes your acceptance.
        </Text>

        <Text style={s.h2}>10. Contact</Text>
        <Text style={s.p}>
          Marcus Vance Network{'\n'}
          Email: support@marcusvance.com{'\n'}
          Site: marcusvance.com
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
