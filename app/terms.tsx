import { ScrollView, View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { router } from 'expo-router'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

// NOTE (legal): the body of these Terms is intentionally kept in English and hard-coded.
// A binding agreement must read identically for every user regardless of app language, so
// it is NOT routed through lib/i18n.ts. Only the screen chrome (title, back label,
// "last updated" line, footer button) uses the i18n layer.

export default function TermsScreen() {
  const { t } = useLang()
  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel={t.back}>
          <Text style={s.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t.termsTitle}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.date}>{t.termsLastUpdated}</Text>

        <Section title="1. Acceptance of Terms">
          By creating an account, accessing or using the Marcus Vance application (the
          "Application"), you acknowledge that you have read, understood and accepted these Terms of
          Use and our Privacy Policy.{'\n\n'}
          The Application is operated and published by Lucky North Star LLC ("LNS"), a company
          incorporated in the State of Wyoming, USA. "Marcus Vance" is a brand and virtual persona
          operated by LNS. If you do not accept these terms, you must stop using the Application.
        </Section>

        <Section title="2. Service Description">
          Marcus Vance is a mobile learning application offering:{'\n\n'}
          • Structured courses on entrepreneurship, finance and personal development{'\n'}
          • Podcasts and audio content{'\n'}
          • An in-app credit system (💎 Gems) and content-access options{'\n'}
          • A one-time Unlimited Access option and an optional monthly Coaching plan{'\n'}
          • A peer-to-peer (P2P) network through which your device can contribute resources to earn
          in-app credits{'\n\n'}
          LNS may add, change or remove features. There is no "license key" — access to content is
          governed by your credit balance, your Unlimited Access, or an active Coaching subscription.
        </Section>

        <Section title="3. Eligibility and Account">
          To create an account and use the Application, you must:{'\n\n'}
          • Be at least 18 years old{'\n'}
          • Provide accurate and up-to-date information{'\n'}
          • Have a valid, active email address{'\n'}
          • Consent to the collection and processing of your personal data as described in the Privacy
          Policy{'\n\n'}
          You are responsible for keeping your login credentials confidential and for all activity on
          your account. Notify LNS at support@marcusvance.com of any unauthorized use. Accounts are
          personal and non-transferable.
        </Section>

        <Section title="4. Purchases, Payments and Refunds">
          Paid options are purchased inside the Application and processed securely by Stripe (PCI-DSS
          Level 1). LNS does not store your bank card details.{'\n\n'}
          What we offer:{'\n'}
          • 💎 Gems — a one-time purchase of a credit pack. Gems are spent to unlock individual
          courses and podcasts{'\n'}
          • ⚡ Unlimited Access — a SINGLE one-time payment granting lasting access to content. It is
          NOT a recurring subscription and does not auto-renew{'\n'}
          • Coaching Plan — the only auto-renewing product: a monthly subscription that renews each
          billing period until you cancel. You may cancel at any time; access continues until the end
          of the paid period{'\n\n'}
          Refunds: you may request a refund within 30 days of a purchase where you have not
          substantially consumed the content, by contacting support@marcusvance.com. LNS may refuse
          requests it reasonably determines to be abusive (e.g. repeated purchase-and-refund) or where
          access has been substantially used. Prices are shown at the time of purchase.
        </Section>

        <Section title="5. Credits and the P2P Network">
          The Application includes a peer-to-peer network. When your device is on Wi-Fi and charging,
          it may contribute a share of its resources; in return you earn in-app credits that unlock
          content.{'\n\n'}
          • The P2P network is enabled by default. You consent to it by accepting these Terms at
          sign-up, and you can disable it at any time from Profile → P2P Node{'\n'}
          • Credits are a closed-loop reward with NO monetary value. They cannot be transferred, sold
          or converted into cash{'\n'}
          • The network must be used only for lawful purposes; using it for cryptocurrency mining or
          any unlawful activity is prohibited{'\n'}
          • LNS may change the credit rules or suspend network access in case of abuse
        </Section>

        <Section title="6. Intellectual Property">
          All content in the Application (courses, audio, podcasts, texts, images, graphics,
          trademarks, logos, visual identity and software) is the exclusive property of Lucky North
          Star LLC or is licensed to it, and is protected by U.S. and international intellectual
          property laws.{'\n\n'}
          You are granted a limited, personal, non-exclusive, non-transferable license to access the
          content for personal, non-commercial use only. Any reproduction, distribution, resale,
          modification, public rebroadcast or commercial exploitation without LNS's prior written
          authorization is strictly prohibited.
        </Section>

        <Section title="7. Acceptable Use">
          By using the Application, you agree not to:{'\n\n'}
          • Share your login credentials with third parties{'\n'}
          • Download, reproduce or redistribute content without authorization{'\n'}
          • Use the Application for illegal or fraudulent purposes{'\n'}
          • Harass, threaten or harm other users{'\n'}
          • Attempt to compromise the security, integrity or availability of the platform or the P2P
          network{'\n'}
          • Reverse engineer, decompile or extract the code{'\n'}
          • Use bots or automated means to access the Application{'\n'}
          • Exploit content to train competing artificial intelligence models{'\n\n'}
          Any violation may result in suspension or deletion of your account.
        </Section>

        <Section title="8. Disclaimers and Limitation of Liability">
          The Application is provided "as is" and "as available". LNS does not guarantee uninterrupted,
          error-free or secure access.{'\n\n'}
          To the maximum extent permitted by law, LNS is not liable for indirect, incidental, special,
          punitive or consequential damages, loss of data, revenue or opportunity. LNS's total
          aggregate liability shall not exceed the greater of USD $100 or the total fees you paid to
          LNS in the 12 months preceding the claim.{'\n\n'}
          Educational content is provided for information only and does not constitute financial,
          legal or professional advice.
        </Section>

        <Section title="9. Indemnification">
          You agree to defend, indemnify and hold harmless Lucky North Star LLC, its officers,
          employees and partners against any claim, damage, loss, liability or expense (including
          reasonable attorneys' fees) arising from your use of the Application, your violation of these
          Terms, or your violation of a third party's rights. This obligation survives termination.
        </Section>

        <Section title="10. Termination">
          LNS may suspend or delete your account, without refund, in the event of a violation of these
          Terms, fraudulent or abusive use, non-payment of amounts due, or a legal obligation.{'\n\n'}
          You may delete your account at any time from the Application or by contacting
          support@marcusvance.com. Deleting your account results in the loss of your credits and your
          access to content, subject to the data retention rules in the Privacy Policy.
        </Section>

        <Section title="11. Dispute Resolution and Governing Law">
          In case of a dispute, please contact support@marcusvance.com first for an amicable
          resolution within 60 days.{'\n\n'}
          These Terms are governed by the laws of the State of Wyoming, USA, without regard to conflict
          of laws principles. Where permitted by law, U.S. and Canadian residents agree that
          unresolved disputes are settled by binding individual arbitration and waive participation in
          any class action. Nothing here removes mandatory consumer rights you may have under the law
          of your country of residence (including EU/UK consumers).
        </Section>

        <Section title="12. Changes to the Terms">
          LNS may modify these Terms. Substantial changes will be notified by email or via an in-app
          notification. Your continued use of the Application after the effective date constitutes
          acceptance of the new terms.
        </Section>

        <Section title="13. Contact">
          Lucky North Star LLC (Marcus Vance){'\n'}
          Email: support@marcusvance.com{'\n'}
          Website: https://marcusvance.com{'\n\n'}
          We process requests within a reasonable time and in accordance with applicable law.
        </Section>

        <TouchableOpacity style={s.closeBtn} onPress={() => router.back()}>
          <Text style={s.closeBtnTxt}>{t.termsBackToRegister}</Text>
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
