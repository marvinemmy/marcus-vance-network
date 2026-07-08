import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Share, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../lib/api-client'
import { useProfile } from '../lib/useProfile'
import { useLang } from '../lib/LanguageContext'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'
import Icon from '../lib/Icon'

/**
 * Parrainage (idée SkillQuest — boucle de croissance). 100 % HONNÊTE :
 *
 * - Le CODE est DÉTERMINISTE, dérivé de l'userId (même compte → toujours le même
 *   code, aucun nombre aléatoire qui changerait à chaque ouverture). Pas de backend
 *   requis pour le générer : c'est une simple projection de l'identité.
 * - Aucun chiffre fabriqué : le compteur de filleuls affiche 0 s'il n'y a pas de
 *   backend de parrainage. On tente /api/referrals ; s'il n'existe pas encore, on
 *   reste à 0 (jamais un faux nombre pour « faire joli »).
 * - Le partage réutilise le MÊME pattern natif que le certificat (Share.share) :
 *   message + lien https://marcusvance.com/join?ref=CODE. L'attribution du parrain
 *   se fait à l'INSCRIPTION du filleul (paramètre ref/utm du lien) — c'est écrit
 *   noir sur blanc dans l'écran.
 */

// Dérive un code lisible et stable depuis l'userId. Hash déterministe → base36
// majuscule, format MV-XXXXX. Même compte = même code, sur tous les appareils.
function referralCode(userId: string): string {
  if (!userId) return 'MV-•••••'
  let h = 0
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) & 0x7fffffff
  return `MV-${h.toString(36).toUpperCase().padStart(5, '0').slice(-5)}`
}

export default function ReferralScreen() {
  const { t } = useLang()
  const { userId, loading } = useProfile()
  const [count, setCount] = useState(0)
  const [remoteCode, setRemoteCode] = useState<string | null>(null)

  // userId prêt = compte réellement chargé (pas l'état de repli réseau 'pending'/vide).
  // Tant qu'il n'est pas prêt, on n'affiche/partage AUCUN code (sinon on partagerait
  // un code dérivé d'une identité factice).
  const ready = !!userId && userId !== 'pending'

  // Code : SEUL le VRAI code serveur (table `referrals`) est partageable. On NE retombe
  // JAMAIS sur un code dérivé côté client : le backend (`_derive_code`) produit `MV`+8
  // alnum SANS tiret et matche à l'exact → un `MV-XXXXX` fabriqué serait rejeté à
  // l'inscription du filleul = attribution/récompense silencieusement perdues. Tant que
  // `remoteCode` est null (fetch en vol / hors-ligne), on affiche un placeholder + partage désactivé.
  const code = remoteCode
  const link = code ? `https://marcusvance.com/join?ref=${code}` : ''

  // Récupère le VRAI code de parrainage côté serveur.
  useEffect(() => {
    if (!ready) return
    let alive = true
    api('/api/referral/code')
      .then((res: any) => { if (alive && res?.code) setRemoteCode(String(res.code)) })
      .catch(() => {}) // repli sur le code local dérivé (honnête, ne casse pas hors-ligne)
    return () => { alive = false }
  }, [ready, userId])

  // Compteur RÉEL de filleuls (GET /api/referrals) ; sinon on reste à 0.
  // On ne montre JAMAIS un faux chiffre.
  useEffect(() => {
    if (!ready) return
    let alive = true
    api('/api/referrals')
      .then((res: any) => {
        if (!alive) return
        const n = typeof res?.count === 'number' ? res.count
          : Array.isArray(res?.referrals) ? res.referrals.length
          : Array.isArray(res) ? res.length : 0
        setCount(n)
      })
      .catch(() => {}) // pas d'endpoint → on garde 0 (honnête)
    return () => { alive = false }
  }, [ready, userId])

  async function share() {
    if (!code) return  // pas de vrai code serveur → ne rien partager (jamais un code factice)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    const template = t.referralShareMessage
      ?? '🚀 Rejoins-moi sur Marcus Vance Network — cours business, IA & marketing. Utilise mon code {{code}} :\n{{link}}'
    const message = template.replace('{{code}}', code).replace('{{link}}', link)
    await Share.share({ message }).catch(() => {})
  }

  const steps: Array<{ n: string; title: string; desc: string }> = [
    {
      n: '1',
      title: t.referralStep1 ?? 'Partage ton code',
      desc: t.referralStep1Desc ?? 'Envoie ton lien de parrainage à un ami par message, réseaux ou email.',
    },
    {
      n: '2',
      title: t.referralStep2 ?? 'Ton ami s’inscrit',
      desc: t.referralStep2Desc ?? 'Il crée son compte via ton lien : le code est rattaché à son inscription.',
    },
    {
      n: '3',
      title: t.referralStep3 ?? 'Vous gagnez tous les deux',
      // HONNÊTE : la récompense (crédits) est attribuée quand le filleul S'ACTIVE
      // (débloque un cours ou achète), pas « termine son 1er cours ». Aligné backend.
      desc: (t as any).referralStep3DescActive ?? 'Les crédits sont attribués quand ton filleul s’active (débloque un cours ou effectue un achat).',
    },
  ]

  // Chargement OU userId pas encore prêt (repli réseau 'pending') → on n'affiche pas
  // de code : un spinner, jamais un code dérivé d'une identité factice.
  if (loading || !ready) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <ActivityIndicator color={palette.brandLight} style={{ marginTop: 80 }} />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={s.back}>← {t.back}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={s.hero}>
          <View style={s.heroEmoji}><Icon name="gift" size={52} /></View>
          <Text style={s.eyebrow}>{(t.referralEyebrow ?? 'Invite & gagne').toUpperCase()}</Text>
          <Text style={s.headline}>{t.referralHeadline ?? 'Parraine un ami, gagnez tous les deux'}</Text>
          <Text style={s.intro}>
            {/* HONNÊTE : condition = s'inscrire + S'ACTIVER (débloque un cours ou achète). */}
            {(t as any).referralIntroCredits ?? 'Partage Marcus Vance Network. Quand ton filleul s’inscrit avec ton code et s’active (débloque un cours ou effectue un achat), vous recevez chacun vos crédits.'}
          </Text>
        </View>

        {/* Récompense — VRAIE valeur backend : 50 crédits parrain / 25 filleul.
            Plus de « 500 XP + 1 semaine Premium » (jamais crédité). */}
        <View style={s.rewardCard}>
          <Text style={s.rewardLabel}>{(t.referralRewardLabel ?? 'Votre récompense').toUpperCase()}</Text>
          <Text style={s.rewardValue}>{(t as any).referralRewardCredits ?? '🪙 50 crédits pour toi + 25 pour ton ami'}</Text>
          <Text style={s.rewardNote}>
            {(t as any).referralRewardCreditsNote ?? 'Créditée au parrain (50) ET au filleul (25) une fois que ton filleul s’active (débloque un cours ou achète).'}
          </Text>
        </View>

        {/* Code de parrainage */}
        <View style={s.codeSection}>
          <Text style={s.groupLabel}>{(t.referralYourCode ?? 'Ton code de parrainage').toUpperCase()}</Text>
          <TouchableOpacity style={s.codeCard} onPress={share} activeOpacity={0.85} disabled={!code}>
            {code ? (
              <>
                <Text style={s.codeValue}>{code}</Text>
                <Text style={s.codeLink} numberOfLines={1}>{link}</Text>
              </>
            ) : (
              <>
                <Text style={s.codeValue}>········</Text>
                <Text style={s.codeLink} numberOfLines={1}>{(t as any).referralCodeLoading ?? 'Récupération de ton code…'}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Partager */}
        <TouchableOpacity style={[s.shareBtn, !code && { opacity: 0.5 }]} onPress={share} activeOpacity={0.85} disabled={!code}>
          <Icon name="share" size={17} color={palette.onBrand} />
          <Text style={s.shareBtnText}>{t.referralShareBtn ?? 'Partager mon lien'}</Text>
        </TouchableOpacity>

        {/* Compteur de filleuls — 0 tant qu'aucun backend ne le confirme (honnête) */}
        <View style={s.countCard}>
          <Text style={s.countValue}>{count}</Text>
          <Text style={s.countLabel}>{t.referralCountLabel ?? 'Filleuls inscrits'}</Text>
          <Text style={s.countNote}>
            {t.referralCountNote ?? 'L’attribution se fait à l’inscription de ton filleul (via le lien). Le compteur se met à jour dès que le suivi de parrainage est actif.'}
          </Text>
        </View>

        {/* Comment ça marche */}
        <View style={s.howSection}>
          <Text style={s.groupLabel}>{(t.referralHowTitle ?? 'Comment ça marche').toUpperCase()}</Text>
          <View style={s.stepsCard}>
            {steps.map((step, idx) => (
              <View
                key={step.n}
                style={[s.stepRow, idx > 0 && { borderTopWidth: 1, borderTopColor: palette.border }]}
              >
                <View style={s.stepNum}>
                  <Text style={s.stepNumText}>{step.n}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.stepTitle}>{step.title}</Text>
                  <Text style={s.stepDesc}>{step.desc}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const GOLD = palette.brandLight
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[5], paddingVertical: sp[3] },
  back: { fontSize: fontSize.sm, color: palette.muted, fontFamily: fontFamily.sans },
  scroll: { padding: sp[5], gap: sp[6], paddingBottom: sp[12] },

  // Hero
  hero: { alignItems: 'center', gap: sp[2] },
  heroEmoji: { fontSize: 52 },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.brand },
  headline: { fontSize: fontSize.h2, fontFamily: fontFamily.sansBlack, color: palette.fg, textAlign: 'center', letterSpacing: -0.5, lineHeight: 30 },
  intro: { fontSize: fontSize.sm, fontFamily: fontFamily.sans, color: palette.muted, textAlign: 'center', lineHeight: 21, marginTop: sp[1] },

  // Reward
  rewardCard: {
    backgroundColor: palette.brandFaint,
    borderWidth: 1, borderColor: GOLD + '55', borderRadius: radius.lg,
    padding: sp[5], alignItems: 'center', gap: sp[2],
  },
  rewardLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.brand },
  rewardValue: { fontSize: fontSize.h4, fontFamily: fontFamily.sansBold, color: GOLD, textAlign: 'center' },
  rewardNote: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: palette.muted, textAlign: 'center', lineHeight: 17 },

  // Code
  codeSection: { gap: sp[3] },
  groupLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.dim },
  codeCard: {
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border, borderRadius: radius.md,
    paddingVertical: sp[5], paddingHorizontal: sp[4], alignItems: 'center', gap: sp[2],
  },
  codeValue: { fontSize: fontSize.h1, fontFamily: fontFamily.mono, color: palette.fg, letterSpacing: 3 },
  codeLink: { fontSize: fontSize.caption, fontFamily: fontFamily.mono, color: palette.muted, maxWidth: '100%' },

  // Share
  shareBtn: { flexDirection: 'row', gap: sp[2], backgroundColor: GOLD, borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center', justifyContent: 'center' },
  shareBtnText: { color: palette.onBrand, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, letterSpacing: 0.2 },

  // Count
  countCard: {
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border, borderRadius: radius.md,
    padding: sp[5], alignItems: 'center', gap: sp[1],
  },
  countValue: { fontSize: fontSize.display1, fontFamily: fontFamily.sansBlack, color: GOLD },
  countLabel: { fontSize: fontSize.sm, fontFamily: fontFamily.sansSemibold, color: palette.fg },
  countNote: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: palette.dim, textAlign: 'center', lineHeight: 17, marginTop: sp[1] },

  // How it works
  howSection: { gap: sp[3] },
  stepsCard: {
    backgroundColor: palette.surface1,
    borderWidth: 1, borderColor: palette.border, borderRadius: radius.md,
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[3], padding: sp[4] },
  stepNum: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: GOLD + '55',
    alignItems: 'center', justifyContent: 'center',
  },
  stepNumText: { fontFamily: fontFamily.sansBold, fontSize: fontSize.caption, color: GOLD },
  stepTitle: { fontSize: fontSize.md, fontFamily: fontFamily.sansSemibold, color: palette.fg },
  stepDesc: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: palette.muted, lineHeight: 18, marginTop: 2 },
})
