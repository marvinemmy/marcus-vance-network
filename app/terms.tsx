import { ScrollView, View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { router } from 'expo-router'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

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
          "Application"), you acknowledge that you have read, understood and unreservedly accepted
          these Terms of Use as well as our Privacy Policy.{'\n\n'}
          If you do not accept these terms in their entirety, you must immediately stop using the
          Application. Continued use of the Application constitutes acceptance of any subsequent
          changes to these terms.
        </Section>

        <Section title="2. Service Description">
          Marcus Vance is a premium educational platform offering:{'\n\n'}
          • Structured online courses on entrepreneurship, finance and personal development{'\n'}
          • Exclusive podcasts featuring high-level speakers{'\n'}
          • A P2P (peer-to-peer) community network for entrepreneurs{'\n'}
          • A contribution system that rewards active members{'\n'}
          • Content regularly updated by recognized experts{'\n\n'}
          Access to certain content is subject to a premium subscription or a sufficient
          contribution score. Lucky North Star LLC reserves the right to change the platform's
          features without notice.
        </Section>

        <Section title="3. Access Conditions and Account Creation">
          To create an account and use the Application, you must:{'\n\n'}
          • Be at least 18 years old{'\n'}
          • Provide complete, accurate and up-to-date information{'\n'}
          • Have a valid and active email address{'\n'}
          • Hold a valid license key to access premium content{'\n'}
          • Consent to the collection and processing of your personal data{'\n\n'}
          You are solely responsible for keeping your login credentials confidential and for all
          activities carried out from your account. You agree to notify Lucky North Star LLC
          immediately of any unauthorized use of your account.{'\n\n'}
          In the event of the user's death, the account is automatically closed and access revoked.
        </Section>

        <Section title="4. Intellectual Property">
          All content on the Application (courses, videos, podcasts, texts, images, graphics,
          trademarks, logos, visual identity and software) is the exclusive property of
          Lucky North Star LLC or is licensed to Lucky North Star LLC by its respective owners.{'\n\n'}
          This content is protected by U.S. and international laws relating to copyright, registered
          trademarks and intellectual property.{'\n\n'}
          You are granted a limited, personal, non-exclusive and non-transferable license to access
          the content, solely for personal and non-commercial purposes.{'\n\n'}
          Any reproduction, distribution, modification, adaptation, translation, rebroadcasting,
          publication, commercial exploitation or transfer of the content, in whole or in part,
          without the prior written authorization of Lucky North Star LLC is strictly prohibited and
          constitutes an infringement of intellectual property rights exposing the offender to civil
          and criminal proceedings.
        </Section>

        <Section title="5. Acceptable Use Rules">
          By using the Application, you agree not to:{'\n\n'}
          • Share your login credentials or license key with third parties{'\n'}
          • Download, reproduce or redistribute premium content without authorization{'\n'}
          • Use the Application for illegal, fraudulent or public-order-violating purposes{'\n'}
          • Harass, threaten, discriminate against or harm other members{'\n'}
          • Post defamatory, obscene, violent content or content harmful to third parties{'\n'}
          • Attempt to compromise the security, integrity or availability of the platform{'\n'}
          • Reverse engineer, decompile or attempt any extraction of the code{'\n'}
          • Impersonate another person or a representative of Lucky North Star LLC{'\n'}
          • Use bots, scripts or automated means to access the Application{'\n'}
          • Exploit content to train competing artificial intelligence models{'\n\n'}
          Any violation of these rules may result in the immediate suspension or permanent deletion
          of your account, without notice or refund.
        </Section>

        <Section title="6. Subscriptions, Licenses and Payments">
          Access to premium content requires the purchase of a valid license key.{'\n\n'}
          Payment terms:{'\n'}
          • Fees are charged according to the frequency chosen at the time of purchase{'\n'}
          • Subscriptions renew automatically unless explicitly cancelled{'\n'}
          • You authorize Lucky North Star LLC to charge your saved payment method{'\n'}
          • Prices may change with a minimum of 30 days' notice by notification{'\n\n'}
          Refund policy:{'\n'}
          • You have 30 days from purchase to request a refund{'\n'}
          • Refunds are granted only if the content has not been substantially consumed{'\n'}
          • Lucky North Star LLC reserves the right to refuse repeated abusive requests{'\n'}
          • Downloaded content or access used beyond 20% is not eligible for a refund{'\n'}
          • Discounted items or items provided via codes are non-refundable
        </Section>

        <Section title="7. Contribution Score and P2P Network">
          The P2P network and certain exclusive content are accessible via a contribution score
          accumulated by completing lessons and podcasts and by participating actively in the
          community.{'\n\n'}
          Network rules:{'\n'}
          • P2P nodes must be used exclusively for legal purposes compliant with these Terms{'\n'}
          • Using network resources for cryptocurrency mining is prohibited{'\n'}
          • Lucky North Star LLC reserves the right to change the score attribution rules{'\n'}
          • Contribution scores cannot be transferred or converted into cash{'\n'}
          • Lucky North Star LLC may suspend network access in the event of abusive use
        </Section>

        <Section title="8. Privacy and Personal Data">
          Lucky North Star LLC places the utmost importance on protecting your personal data and
          undertakes to process it in accordance with applicable regulations, in particular the CCPA
          (California Consumer Privacy Act) for California residents and the GDPR (General Data
          Protection Regulation) for European residents.{'\n\n'}
          Data collected:{'\n'}
          • Identification information (first name, last name, email, phone, address){'\n'}
          • Usage data (courses taken, progress, connection time){'\n'}
          • Technical data (device type, OS version, IP address){'\n'}
          • Approximate location data (IP-based){'\n\n'}
          Your rights:{'\n'}
          • Right to access your personal data{'\n'}
          • Right to rectify inaccurate information{'\n'}
          • Right to erasure ("right to be forgotten"){'\n'}
          • Right to data portability{'\n'}
          • Right to object to processing for marketing purposes{'\n'}
          • Right to withdraw your consent at any time{'\n\n'}
          To exercise your rights, contact us via the form available at marcusvance.com.{'\n'}
          We do not sell your personal data to third parties.
        </Section>

        <Section title="9. Cookies and Tracking Technologies">
          The Application uses tracking technologies to:{'\n\n'}
          • Remember your preferences and your session{'\n'}
          • Analyze platform usage and improve the experience{'\n'}
          • Measure the effectiveness of our communications{'\n'}
          • Prevent fraud and secure the platform{'\n\n'}
          You can manage your cookie preferences in your device settings. Disabling certain cookies
          may affect how the Application works.
        </Section>

        <Section title="10. Limitation of Liability">
          The Application is provided "as is" and "as available". Lucky North Star LLC does not
          guarantee the absence of interruptions, errors or data loss.{'\n\n'}
          Lucky North Star LLC expressly disclaims all liability for:{'\n'}
          • Indirect, incidental, punitive or consequential damages{'\n'}
          • Loss of data, revenue or business opportunities{'\n'}
          • Content published by third parties or external contributors{'\n'}
          • Harm related to technical failures, cyberattacks or force majeure{'\n'}
          • Decisions made based on information provided by the Application{'\n\n'}
          In any event, the total liability of Lucky North Star LLC shall not exceed the amount you
          paid during the 12 months preceding the incident.{'\n\n'}
          Users accessing content related to health, wellness or physical exercise do so at their own
          risk and under their own full responsibility.
        </Section>

        <Section title="11. Indemnification">
          You agree to defend, indemnify and hold harmless Lucky North Star LLC, its officers,
          employees, partners and providers against any claim, damage, obligation, loss, liability or
          expense (including attorney's fees) arising from:{'\n\n'}
          • Your use of the Application in violation of these terms{'\n'}
          • Any content you publish or submit on the platform{'\n'}
          • Your violation of a third party's rights (intellectual property, privacy, etc.){'\n\n'}
          This indemnification obligation survives the termination of this agreement.
        </Section>

        <Section title="12. Account Termination">
          Lucky North Star LLC reserves the right to suspend or permanently delete your account,
          without notice or refund, in the event of:{'\n\n'}
          • Violation of these Terms of Use{'\n'}
          • Fraudulent or abusive use of the platform{'\n'}
          • Non-payment of amounts due{'\n'}
          • A court decision or legal obligation{'\n\n'}
          You may request the deletion of your account at any time by contacting us via the form
          available at marcusvance.com. Deleting your account results in the permanent loss of your
          content, your contribution score and your access.
        </Section>

        <Section title="13. Dispute Resolution">
          In the event of a dispute, we invite you to contact us first via the contact form for an
          amicable resolution.{'\n\n'}
          Failing an amicable agreement within 60 days:{'\n'}
          • For users residing in the United States or Canada: disputes will be submitted to binding
            individual arbitration or to small claims court. You waive any class action.{'\n'}
          • For users residing in the European Union: disputes may be submitted to the European
            Commission's online dispute resolution platform.{'\n'}
          • For all other users: these terms are governed by the laws of the State of Delaware,
            United States.
        </Section>

        <Section title="14. Changes to the Terms">
          Lucky North Star LLC reserves the right to modify these terms at any time. Substantial
          changes will be notified to you by email or via an in-app notification at least 30 days
          before they take effect.{'\n\n'}
          Your continued use of the Application after the effective date of the changes constitutes
          acceptance of the new terms. If you refuse the changes, you must stop using the Application
          and request the deletion of your account.
        </Section>

        <Section title="15. Contact">
          Lucky North Star LLC{'\n'}
          Website: https://marcusvance.com{'\n\n'}
          For any question regarding these terms, your account, your personal data or a deletion
          request, contact us exclusively via the contact form available at
          marcusvance.com/contact.{'\n\n'}
          We process all requests within a maximum of 30 business days.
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
