import { useEffect, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api } from '../../lib/api-client'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import type { T } from '../../lib/i18n'
// Qui a droit au coach : `lib/coach-access` fait foi (miroir de `_PAID_COACH_PLANS` côté
// serveur). Cet écran gardait sa propre liste, et elle DIVERGEAIT : elle ouvrait le coach
// aux comptes `unlimited` — que le serveur refuse, le catalogue à vie n'achète pas une
// inférence perpétuelle — et le fermait aux comptes `premium`. La promesse de l'écran ne
// tenait donc pas à l'usage. Une seule liste.
import { planUnlocksCoach } from '../../lib/coach-access'

type CoachKey = 'strategy' | 'sales' | 'marketing' | 'finance' | 'leadership' | 'mindset' | 'branding' | 'hr'
type Profile = { plan?: string }

// Métadonnées statiques par coach (aligné COACHES de (tabs)/coaching.tsx).
// `accent` = accent visuel du coach (halo avatar) SUR le fond or/noir Marcus.
// `rating` = note statique, sobre et cohérente (pas de nombre de sessions fabriqué).
const META: Record<CoachKey, { icon: string; name: string; accent: string; rating: string; img: any }> = {
  strategy:   { icon: '🦁', name: 'Leo',   accent: palette.brand,     rating: '4.9', img: require('../../assets/coaches/coach_strategy_leo.jpg') },
  sales:      { icon: '🦊', name: 'Rex',   accent: palette.sales,     rating: '4.8', img: require('../../assets/coaches/coach_sales_rex.jpg') },
  marketing:  { icon: '🐺', name: 'Axel',  accent: palette.marketing, rating: '4.7', img: require('../../assets/coaches/coach_marketing_axel.jpg') },
  finance:    { icon: '🐊', name: 'Croc',  accent: palette.business,  rating: '4.8', img: require('../../assets/coaches/coach_finance_croc.jpg') },
  leadership: { icon: '🦅', name: 'Aiko',  accent: palette.purple,    rating: '4.9', img: require('../../assets/coaches/coach_leadership_aiko.jpg') },
  mindset:    { icon: '🦍', name: 'Kong',  accent: palette.mindset,   rating: '4.8', img: require('../../assets/coaches/coach_mindset_kong.jpg') },
  branding:   { icon: '🐻', name: 'Bruno', accent: palette.content,   rating: '4.7', img: require('../../assets/coaches/coach_branding_bruno.jpg') },
  hr:         { icon: '🦏', name: 'Max',   accent: palette.aitech,    rating: '4.8', img: require('../../assets/coaches/coach_hr_max.jpg') },
}

const COACH_KEYS: CoachKey[] = ['strategy', 'sales', 'marketing', 'finance', 'leadership', 'mindset', 'branding', 'hr']

function isCoachKey(v: unknown): v is CoachKey {
  return typeof v === 'string' && (COACH_KEYS as string[]).includes(v)
}

// Maps clé → chaîne traduite (indexation type-safe sur le type T).
function domainLabel(t: T, k: CoachKey): string {
  const m: Record<CoachKey, string> = {
    strategy: t.coachDomainStrategy, sales: t.coachDomainSales, marketing: t.coachDomainMarketing,
    finance: t.coachDomainFinance, leadership: t.coachDomainLeadership, mindset: t.coachDomainMindset,
    branding: t.coachDomainBranding, hr: t.coachDomainHr,
  }
  return m[k]
}
function bioText(t: T, k: CoachKey): string {
  const m: Record<CoachKey, string> = {
    strategy: t.coachBioStrategy, sales: t.coachBioSales, marketing: t.coachBioMarketing,
    finance: t.coachBioFinance, leadership: t.coachBioLeadership, mindset: t.coachBioMindset,
    branding: t.coachBioBranding, hr: t.coachBioHr,
  }
  return m[k]
}
function styleText(t: T, k: CoachKey): string {
  const m: Record<CoachKey, string> = {
    strategy: t.coachStyleStrategy, sales: t.coachStyleSales, marketing: t.coachStyleMarketing,
    finance: t.coachStyleFinance, leadership: t.coachStyleLeadership, mindset: t.coachStyleMindset,
    branding: t.coachStyleBranding, hr: t.coachStyleHr,
  }
  return m[k]
}

export default function CoachDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useLang()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api('/api/profile').then(setProfile).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const key: CoachKey | null = isCoachKey(id) ? id : null
  const hasAccess = planUnlocksCoach(profile?.plan)

  function goToChat() {
    if (!key) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    // On renvoie TOUJOURS vers l'onglet coaching avec le coach présélectionné.
    // - Abonné → le chat s'ouvre directement sur ce coach.
    // - Non-abonné → l'onglet affiche l'offre (LockedScreen) : pas de cul-de-sac,
    //   le gating existant est réutilisé tel quel.
    router.push({ pathname: '/coaching', params: { coach: key } })
  }

  if (!key) {
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.topBar}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={s.backText}>← {t.back}</Text>
          </TouchableOpacity>
        </View>
        <Text style={s.notFound}>{t.coachNotFound}</Text>
      </SafeAreaView>
    )
  }

  const meta = META[key]

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={t.back}>
          <Text style={s.backText}>← {t.back}</Text>
        </TouchableOpacity>
        <Text style={s.eyebrow}>{t.coachDetailEyebrow.toUpperCase()}</Text>
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Avatar sur halo accent du coach */}
        <View style={s.hero}>
          <View style={[s.avatarHalo, { borderColor: meta.accent + '55', backgroundColor: meta.accent + '1A' }]}>
            <Image source={meta.img} style={s.avatarImg} />
          </View>
          <Text style={s.name}>{meta.name}</Text>
          <View style={[s.domainBadge, { borderColor: meta.accent + '66', backgroundColor: meta.accent + '14' }]}>
            <Text style={[s.domainBadgeText, { color: meta.accent }]}>{domainLabel(t, key)}</Text>
          </View>
          <Text style={s.rating}>★ {meta.rating}</Text>
        </View>

        {/* Bio */}
        <View style={s.block}>
          <Text style={s.blockLabel}>{t.coachDetailSpecialty}</Text>
          <Text style={s.bio}>{bioText(t, key)}</Text>
        </View>

        {/* Style de coaching */}
        <View style={s.block}>
          <Text style={s.blockLabel}>{t.coachDetailStyleLabel}</Text>
          <Text style={s.style}>{styleText(t, key)}</Text>
        </View>

        {/* Note */}
        <View style={s.statsRow}>
          <View style={s.stat}>
            <Text style={s.statLabel}>{t.coachDetailRatingLabel}</Text>
            <Text style={s.statValue}>★ {meta.rating}</Text>
          </View>
        </View>

        {/* CTA — respecte le gating abonnement */}
        {!loading && !hasAccess && (
          <Text style={s.lockedHint}>{t.coachDetailLockedHint}</Text>
        )}
        <TouchableOpacity
          style={[s.cta, { backgroundColor: palette.brand }]}
          onPress={goToChat}
          activeOpacity={0.85}
          disabled={loading}
        >
          {loading
            ? <ActivityIndicator color={palette.onBrand} size="small" />
            : <Text style={s.ctaText}>{hasAccess ? t.coachPlanStart : t.coachDetailUnlockCta}</Text>
          }
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: sp[5], paddingTop: sp[3], paddingBottom: sp[2], borderBottomWidth: 1, borderBottomColor: palette.border },
  backText: { color: palette.brandLight, fontSize: fontSize.sm },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 3, color: palette.muted },
  notFound: { color: palette.muted, textAlign: 'center', marginTop: sp[16], fontSize: fontSize.sm, fontFamily: fontFamily.sans },
  scroll: { padding: sp[6], gap: sp[5] },

  hero: { alignItems: 'center', gap: sp[3] },
  avatarHalo: { width: 112, height: 112, borderRadius: 56, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  avatarIcon: { fontSize: 56 },
  avatarImg: { width: 100, height: 100, borderRadius: 50 },
  name: { fontSize: fontSize.h1, fontFamily: fontFamily.sansBlack, color: palette.fg, letterSpacing: -0.6 },
  domainBadge: { paddingHorizontal: sp[3], paddingVertical: sp[1] + 2, borderRadius: radius.full, borderWidth: 1 },
  domainBadgeText: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 1.5 },
  rating: { fontFamily: fontFamily.mono, fontSize: fontSize.sm, color: palette.brandLight, letterSpacing: 0.5 },

  block: { backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border, borderRadius: radius.lg, padding: sp[4], gap: sp[2] },
  blockLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted },
  bio: { fontSize: fontSize.sm, color: palette.fg2, lineHeight: 22, fontFamily: fontFamily.sans },
  style: { fontSize: fontSize.sm, color: palette.fg2, lineHeight: 22, fontFamily: fontFamily.sans },

  statsRow: { flexDirection: 'row', gap: sp[4] },
  stat: { alignItems: 'flex-start', gap: 3 },
  statLabel: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 2, color: palette.muted },
  statValue: { fontSize: fontSize.h4, fontFamily: fontFamily.sansXBold, color: palette.fg },

  lockedHint: { fontFamily: fontFamily.mono, fontSize: fontSize.micro, letterSpacing: 0.5, color: palette.muted, textAlign: 'center', marginBottom: -sp[2] },
  cta: { borderRadius: radius.full, paddingVertical: sp[4], alignItems: 'center', marginTop: sp[2] },
  ctaText: { fontSize: fontSize.md, fontFamily: fontFamily.sansXBold, color: palette.onBrand, letterSpacing: 0.2 },
})
