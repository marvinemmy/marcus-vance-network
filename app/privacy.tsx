import { ScrollView, Text, TouchableOpacity, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

// NOTE (legal): the body of this policy is intentionally kept in English and hard-coded.
// It is a legal instrument that must read identically for every user regardless of app
// language, so it is NOT routed through lib/i18n.ts. Only the screen chrome (title, back
// label, "last updated" line) uses the i18n layer.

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

        <Text style={s.p}>
          This Privacy Policy explains how the Marcus Vance mobile application (the "App") handles
          your personal data. The App is operated and published by Lucky North Star LLC ("LNS", "we",
          "us"). "Marcus Vance" is a brand and virtual persona operated by LNS; it is not an
          individual you contract with. By creating an account you accept this policy together with
          our Terms of Use.
        </Text>

        <Text style={s.h2}>1. Data We Collect</Text>
        <Text style={s.p}>
          We collect only what the App needs to work:{'\n'}
          • Account data — email address, first name, last name, and (optionally) a profile picture{'\n'}
          • Learning data — your progress across courses and podcasts, quiz results, and credit balance{'\n'}
          • Device & technical data — device model and operating system version, app version, and a
          non-personal node identifier. This is required to run the peer-to-peer contribution feature
          (see section 3) and to diagnose bugs{'\n'}
          • Payment metadata — the amount, date and result of a transaction. We never receive or store
          your full card number (see section 4){'\n\n'}
          We do not collect sensitive data (health, biometrics, precise GPS background location) and we
          do not require any "license key".
        </Text>

        <Text style={s.h2}>2. How We Use Your Data</Text>
        <Text style={s.p}>
          Your data is used exclusively to:{'\n'}
          • Create and manage your account and your access to content{'\n'}
          • Save and display your learning progress{'\n'}
          • Operate the credit system and the peer-to-peer network{'\n'}
          • Send push notifications you have opted into{'\n'}
          • Detect fraud, fix bugs and keep the service secure{'\n\n'}
          We do not sell, rent or trade your personal data, and we do not use it to train AI models.
        </Text>

        <Text style={s.h2}>3. Peer-to-Peer Network (Device Contribution)</Text>
        <Text style={s.p}>
          The App includes a peer-to-peer (P2P) network. When your device is on Wi-Fi and charging, it
          may contribute a share of its resources to the network, and in return you earn in-app credits
          that unlock content. Credits are a closed-loop reward with no monetary value and cannot be
          cashed out.{'\n\n'}
          This feature is enabled by default (opt-out). You consent to it when you accept the Terms of
          Use at sign-up, and you can turn it off at any time from Profile → P2P Node. To operate the
          network we share your device model, operating system and a technical node identifier with
          other nodes; we do not expose your name, email or precise location to other nodes.
        </Text>

        <Text style={s.h2}>4. Payments</Text>
        <Text style={s.p}>
          In-app purchases (Gems, one-time Unlimited Access, and the Coaching subscription) are
          processed by Stripe directly inside the App. Stripe is a PCI-DSS Level 1 certified processor.
          Marcus Vance / LNS never stores your bank card details — we retain only the amount, date and
          result of each transaction for accounting and support. Stripe processes your payment data
          under its own privacy policy.
        </Text>

        <Text style={s.h2}>5. Data Sharing</Text>
        <Text style={s.p}>
          We share the minimum data necessary with a small number of processors bound by
          confidentiality: Stripe (payment processing) and our hosting provider (see section 6). We may
          disclose data where legally required (court order, valid legal process) or to prevent fraud
          and protect users. We never sell your personal data, including under the CCPA definition of
          "sale".
        </Text>

        <Text style={s.h2}>6. Hosting & Security</Text>
        <Text style={s.p}>
          Your data is stored on a dedicated private server (VPS) hosted in Europe — not on Google Cloud
          Platform or any advertising platform. Data is transmitted over encrypted connections (TLS).
          Your authentication token is stored encrypted on your device through the operating system's
          secure storage. No system is completely impenetrable, but we apply reasonable technical and
          organisational safeguards and will notify affected users of a data breach where required by
          law.
        </Text>

        <Text style={s.h2}>7. Data Retention</Text>
        <Text style={s.p}>
          We keep account and learning data for as long as your account is active. When you delete your
          account, personal identifiers are removed within 30 days, except records we must keep for
          legal reasons (e.g. transaction records retained for tax/accounting obligations). Anonymised,
          aggregated analytics may be retained indefinitely.
        </Text>

        <Text style={s.h2}>8. Your Rights</Text>
        <Text style={s.p}>
          Depending on your jurisdiction (GDPR/UK GDPR, CCPA), you have the right to:{'\n'}
          • Access the personal data we hold about you{'\n'}
          • Correct inaccurate information{'\n'}
          • Delete your account and your data{'\n'}
          • Receive your data in a portable format{'\n'}
          • Object to or withdraw consent for certain processing{'\n\n'}
          To exercise these rights, contact support@marcusvance.com. We respond within the timeframe
          required by applicable law (typically 30 days).
        </Text>

        <Text style={s.h2}>9. Children</Text>
        <Text style={s.p}>
          The App is intended for adults aged 18 and over. We do not knowingly collect data from anyone
          under 18. If you believe a minor has created an account, contact support@marcusvance.com and
          we will delete it.
        </Text>

        <Text style={s.h2}>10. Trackers</Text>
        <Text style={s.p}>
          The mobile App does not use browser cookies. It uses technical identifiers (session token,
          node identifier) strictly to run the service, improve performance and fix bugs — not for
          third-party advertising.
        </Text>

        <Text style={s.h2}>11. Changes</Text>
        <Text style={s.p}>
          We may update this policy. Any significant change will be notified in the App. Continued use
          after a change constitutes your acceptance of the updated policy.
        </Text>

        <Text style={s.h2}>12. Contact</Text>
        <Text style={s.p}>
          Lucky North Star LLC (Marcus Vance){'\n'}
          Email: support@marcusvance.com{'\n'}
          Website: marcusvance.com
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
