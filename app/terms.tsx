import { ScrollView, View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { router } from 'expo-router'
import { colors } from '../lib/theme'

export default function TermsScreen() {
  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Retour">
          <Text style={s.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>Conditions d'utilisation</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.date}>Dernière mise à jour : 10 juin 2026</Text>

        <Section title="1. Acceptation des conditions">
          En créant un compte, en accédant ou en utilisant l'application Marcus Vance (ci-après
          "l'Application"), vous reconnaissez avoir lu, compris et accepté sans réserve les présentes
          Conditions d'Utilisation ainsi que notre Politique de Confidentialité.{'\n\n'}
          Si vous n'acceptez pas ces conditions dans leur intégralité, vous devez cesser immédiatement
          toute utilisation de l'Application. L'utilisation continue de l'Application vaut acceptation
          de toute modification ultérieure des présentes conditions.
        </Section>

        <Section title="2. Description du service">
          Marcus Vance est une plateforme éducative premium proposant :{'\n\n'}
          • Des cours en ligne structurés sur l'entrepreneuriat, la finance et le développement personnel{'\n'}
          • Des podcasts exclusifs avec des intervenants de haut niveau{'\n'}
          • Un réseau communautaire P2P (pair-à-pair) pour entrepreneurs{'\n'}
          • Un système de contribution récompensant les membres actifs{'\n'}
          • Des contenus régulièrement mis à jour par des experts reconnus{'\n\n'}
          L'accès à certains contenus est conditionné à un abonnement premium ou à un score de
          contribution suffisant. Lucky North Star LLC se réserve le droit de faire évoluer
          les fonctionnalités de la plateforme sans préavis.
        </Section>

        <Section title="3. Conditions d'accès et création de compte">
          Pour créer un compte et utiliser l'Application, vous devez :{'\n\n'}
          • Être âgé(e) d'au moins 18 ans{'\n'}
          • Fournir des informations complètes, exactes et à jour{'\n'}
          • Disposer d'une adresse email valide et active{'\n'}
          • Posséder une clé de licence valide pour accéder aux contenus premium{'\n'}
          • Accepter la collecte et le traitement de vos données personnelles{'\n\n'}
          Vous êtes seul(e) responsable de la confidentialité de vos identifiants de connexion et
          de toutes les activités effectuées depuis votre compte. Vous vous engagez à notifier
          immédiatement Lucky North Star LLC de toute utilisation non autorisée de votre compte.{'\n\n'}
          En cas de décès de l'utilisateur, le compte est automatiquement fermé et les accès révoqués.
        </Section>

        <Section title="4. Propriété intellectuelle">
          Tous les contenus présents sur l'Application (cours, vidéos, podcasts, textes, images,
          graphiques, marques, logos, charte graphique et logiciels) sont la propriété exclusive de
          Lucky North Star LLC ou font l'objet d'une licence accordée à Lucky North Star LLC par
          leurs propriétaires respectifs.{'\n\n'}
          Ces contenus sont protégés par les lois américaines et internationales relatives au droit
          d'auteur, aux marques déposées et à la propriété intellectuelle.{'\n\n'}
          Il vous est accordé une licence limitée, personnelle, non exclusive et non transférable
          d'accès aux contenus, uniquement à des fins personnelles et non commerciales.{'\n\n'}
          Toute reproduction, distribution, modification, adaptation, traduction, rediffusion,
          publication, exploitation commerciale ou transfert des contenus, en tout ou en partie,
          sans l'autorisation écrite préalable de Lucky North Star LLC est strictement interdite
          et constitue une violation des droits de propriété intellectuelle exposant son auteur
          à des poursuites civiles et pénales.
        </Section>

        <Section title="5. Règles d'utilisation acceptable">
          En utilisant l'Application, vous vous engagez à ne pas :{'\n\n'}
          • Partager vos identifiants de connexion ou votre clé de licence avec des tiers{'\n'}
          • Télécharger, reproduire ou redistribuer les contenus premium sans autorisation{'\n'}
          • Utiliser l'Application à des fins illicites, frauduleuses ou contraires à l'ordre public{'\n'}
          • Harceler, menacer, discriminer ou porter atteinte à d'autres membres{'\n'}
          • Publier des contenus diffamatoires, obscènes, violents ou portant atteinte à des tiers{'\n'}
          • Tenter de compromettre la sécurité, l'intégrité ou la disponibilité de la plateforme{'\n'}
          • Procéder à de l'ingénierie inverse, du décompilage ou toute tentative d'extraction du code{'\n'}
          • Usurper l'identité d'une autre personne ou d'un représentant de Lucky North Star LLC{'\n'}
          • Utiliser des robots, scripts ou moyens automatisés pour accéder à l'Application{'\n'}
          • Exploiter des contenus pour entraîner des modèles d'intelligence artificielle concurrents{'\n\n'}
          Toute violation de ces règles peut entraîner la suspension immédiate ou la suppression
          définitive de votre compte, sans préavis ni remboursement.
        </Section>

        <Section title="6. Abonnements, licences et paiements">
          L'accès aux contenus premium nécessite l'acquisition d'une clé de licence valide.{'\n\n'}
          Conditions de paiement :{'\n'}
          • Les frais sont facturés selon la fréquence choisie au moment de l'achat{'\n'}
          • Les abonnements sont automatiquement renouvelés sauf résiliation explicite{'\n'}
          • Vous autorisez Lucky North Star LLC à débiter votre moyen de paiement enregistré{'\n'}
          • Les prix peuvent évoluer avec un préavis minimum de 30 jours par notification{'\n\n'}
          Politique de remboursement :{'\n'}
          • Vous disposez d'un délai de 30 jours à compter de l'achat pour demander un remboursement{'\n'}
          • Les remboursements ne sont accordés que si le contenu n'a pas été substantiellement consommé{'\n'}
          • Lucky North Star LLC se réserve le droit de refuser les demandes abusives répétées{'\n'}
          • Les contenus téléchargés ou les accès utilisés au-delà de 20% ne donnent pas droit au remboursement{'\n'}
          • Les articles en promotion ou offerts via des codes ne sont pas remboursables
        </Section>

        <Section title="7. Score de contribution et réseau P2P">
          Le réseau P2P et certains contenus exclusifs sont accessibles via un score de contribution
          accumulé en complétant des leçons, des podcasts et en participant activement à la communauté.{'\n\n'}
          Règles du réseau :{'\n'}
          • Les nœuds P2P doivent être utilisés exclusivement à des fins légales et conformes aux CGU{'\n'}
          • Il est interdit d'utiliser les ressources réseau pour du minage de cryptomonnaies{'\n'}
          • Lucky North Star LLC se réserve le droit de modifier les règles d'attribution du score{'\n'}
          • Les scores de contribution ne peuvent être transférés ni convertis en espèces{'\n'}
          • Lucky North Star LLC peut suspendre l'accès réseau en cas d'usage abusif
        </Section>

        <Section title="8. Confidentialité et données personnelles">
          Lucky North Star LLC accorde une importance primordiale à la protection de vos données
          personnelles et s'engage à les traiter conformément aux réglementations applicables,
          notamment le CCPA (California Consumer Privacy Act) pour les résidents californiens
          et le RGPD (Règlement Général sur la Protection des Données) pour les résidents européens.{'\n\n'}
          Données collectées :{'\n'}
          • Informations d'identification (nom, prénom, email, téléphone, adresse){'\n'}
          • Données d'utilisation (cours suivis, progression, temps de connexion){'\n'}
          • Données techniques (type d'appareil, version OS, adresse IP){'\n'}
          • Données de localisation approximative (IP-based){'\n\n'}
          Vos droits :{'\n'}
          • Droit d'accès à vos données personnelles{'\n'}
          • Droit de rectification des informations inexactes{'\n'}
          • Droit à l'effacement ("droit à l'oubli"){'\n'}
          • Droit à la portabilité de vos données{'\n'}
          • Droit d'opposition au traitement à des fins de prospection{'\n'}
          • Droit de retrait de votre consentement à tout moment{'\n\n'}
          Pour exercer vos droits, contactez-nous via le formulaire disponible sur marcusvance.com.{'\n'}
          Nous ne vendons pas vos données personnelles à des tiers.
        </Section>

        <Section title="9. Cookies et technologies de suivi">
          L'Application utilise des technologies de suivi pour :{'\n\n'}
          • Mémoriser vos préférences et votre session{'\n'}
          • Analyser l'utilisation de la plateforme et améliorer l'expérience{'\n'}
          • Mesurer l'efficacité de nos communications{'\n'}
          • Prévenir la fraude et sécuriser la plateforme{'\n\n'}
          Vous pouvez gérer vos préférences de cookies dans les paramètres de votre appareil.
          La désactivation de certains cookies peut affecter le fonctionnement de l'Application.
        </Section>

        <Section title="10. Limitation de responsabilité">
          L'Application est fournie "en l'état" et "selon disponibilité". Lucky North Star LLC
          ne garantit pas l'absence d'interruptions, d'erreurs ou de pertes de données.{'\n\n'}
          Lucky North Star LLC décline expressément toute responsabilité pour :{'\n'}
          • Les dommages indirects, accessoires, punitifs ou consécutifs{'\n'}
          • La perte de données, de revenus ou d'opportunités commerciales{'\n'}
          • Le contenu publié par des tiers ou des intervenants externes{'\n'}
          • Les préjudices liés à des pannes techniques, cyberattaques ou cas de force majeure{'\n'}
          • Les décisions prises sur la base des informations fournies par l'Application{'\n\n'}
          En tout état de cause, la responsabilité totale de Lucky North Star LLC ne pourra excéder
          le montant que vous avez versé au cours des 12 derniers mois précédant l'incident.{'\n\n'}
          Les utilisateurs accédant à des contenus relatifs à la santé, au bien-être ou à l'exercice
          physique le font à leurs propres risques et sous leur entière responsabilité.
        </Section>

        <Section title="11. Indemnisation">
          Vous acceptez de défendre, indemniser et tenir indemne Lucky North Star LLC, ses dirigeants,
          employés, partenaires et prestataires contre toute réclamation, dommage, obligation, perte,
          responsabilité ou dépense (y compris les honoraires d'avocat) découlant de :{'\n\n'}
          • Votre utilisation de l'Application en violation des présentes conditions{'\n'}
          • Tout contenu que vous publiez ou soumettez sur la plateforme{'\n'}
          • Votre violation des droits d'un tiers (propriété intellectuelle, vie privée, etc.){'\n\n'}
          Cette obligation d'indemnisation survive à la résiliation du présent accord.
        </Section>

        <Section title="12. Résiliation du compte">
          Lucky North Star LLC se réserve le droit de suspendre ou de supprimer définitivement
          votre compte, sans préavis ni remboursement, en cas de :{'\n\n'}
          • Violation des présentes Conditions d'Utilisation{'\n'}
          • Utilisation frauduleuse ou abusive de la plateforme{'\n'}
          • Non-paiement des sommes dues{'\n'}
          • Décision judiciaire ou obligation légale{'\n\n'}
          Vous pouvez demander la suppression de votre compte à tout moment en nous contactant
          via le formulaire disponible sur marcusvance.com. La suppression de votre compte entraîne
          la perte définitive de votre contenu, de votre score de contribution et de vos accès.
        </Section>

        <Section title="13. Règlement des litiges">
          En cas de litige, nous vous invitons à nous contacter en premier lieu via le formulaire
          de contact pour une résolution amiable.{'\n\n'}
          À défaut d'accord amiable dans un délai de 60 jours :{'\n'}
          • Pour les utilisateurs résidant aux États-Unis ou au Canada : les litiges seront
            soumis à une arbitrage individuel contraignant ou à la juridiction des petites créances.
            Vous renoncez à tout recours collectif (class action).{'\n'}
          • Pour les utilisateurs résidant dans l'Union Européenne : les litiges peuvent être soumis
            à la plateforme de résolution en ligne des litiges de la Commission Européenne.{'\n'}
          • Pour tous les autres utilisateurs : les présentes conditions sont régies par le droit
            de l'État du Delaware, États-Unis.
        </Section>

        <Section title="14. Modifications des conditions">
          Lucky North Star LLC se réserve le droit de modifier les présentes conditions à tout moment.
          Les modifications substantielles vous seront notifiées par email ou via une notification
          dans l'Application au moins 30 jours avant leur entrée en vigueur.{'\n\n'}
          Votre utilisation continue de l'Application après la date d'effet des modifications
          vaut acceptation des nouvelles conditions. Si vous refusez les modifications, vous devez
          cesser d'utiliser l'Application et demander la suppression de votre compte.
        </Section>

        <Section title="15. Contact">
          Lucky North Star LLC{'\n'}
          Site web : https://marcusvance.com{'\n\n'}
          Pour toute question relative aux présentes conditions, à votre compte, à vos données
          personnelles ou à une demande de suppression, contactez-nous exclusivement via le
          formulaire de contact disponible sur marcusvance.com/contact.{'\n\n'}
          Nous traitons toutes les demandes dans un délai maximum de 30 jours ouvrables.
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
