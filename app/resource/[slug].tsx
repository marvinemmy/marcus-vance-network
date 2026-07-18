import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet, ActivityIndicator,
  RefreshControl, Linking,
} from 'react-native'
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { api, creditsApi, gemsApi, GEMS_COST } from '../../lib/api-client'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import BrandThumb from '../../components/BrandThumb'
import Icon, { type IconName } from '../../lib/Icon'
import { palette, radius, fontSize, fontFamily } from '../../lib/design'
import { useLang } from '../../lib/LanguageContext'
import { stripHtml } from '../../lib/html'
import { AppAlert as Alert } from '../../lib/alert'

const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative, info: palette.info,
}

// Miroir EXACT des familles servies par le backend (`content_rules.DISPLAY_KINDS`) — même
// table que `(tabs)/resources.tsx`. Choisit l'icône ; le backend tranche le `resource_type`.
type ResourceKind =
  | 'prompts' | 'checklist' | 'toolstack' | 'template'
  | 'workbook' | 'guide' | 'bundle' | 'ebook' | 'other'
const KIND_ICON: Record<ResourceKind, IconName> = {
  prompts: 'sparkle', checklist: 'check', toolstack: 'gear', template: 'doc',
  workbook: 'pen', guide: 'compass', bundle: 'books', ebook: 'book', other: 'doc',
}

type Resource = {
  id: string
  slug: string
  title: string
  excerpt: string | null
  category: string | null
  resource_type?: ResourceKind
  thumbnail_url?: string | null
  tags: string[]
  file_url?: string | null
  drive_url?: string | null
  credit_cost?: number
  // Nombre de leçons réelles : > 0 ⇒ la ressource a un vrai parcours (« Commencer le parcours »).
  lesson_count?: number
  is_accessible?: boolean
  price_cents?: number
}

// Retourne la première URL de fichier téléchargeable, sinon null. Le serveur ne renvoie
// file_url/drive_url QUE si la ressource est débloquée (paywall) — feature-detect ici.
function resourceFileUrl(item: Resource): string | null {
  const candidate = item.file_url ?? item.drive_url
  return typeof candidate === 'string' && /^https?:\/\//i.test(candidate) ? candidate : null
}

function resourceIcon(item: Resource): IconName {
  if (item.resource_type && KIND_ICON[item.resource_type]) return KIND_ICON[item.resource_type]
  return 'doc'
}

function prixLabel(item: Resource): string {
  const c = item.price_cents ?? 0
  return c % 100 === 0 ? `$${c / 100}` : `$${(c / 100).toFixed(2)}`
}

export default function ResourceDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const { t } = useLang()
  const [resource, setResource] = useState<Resource | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [credits, setCredits] = useState(0)
  const [gems, setGems] = useState(0)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockingGems, setUnlockingGems] = useState(false)
  const gemCost = GEMS_COST.course

  const load = useCallback(async () => {
    try {
      const res = await api(`/api/resources/${encodeURIComponent(slug)}`)
      setResource({ ...res, tags: Array.isArray(res.tags) ? res.tags : [] })
      setError(false)
    } catch {
      setError(true)
    }
  }, [slug])

  useEffect(() => { setLoading(true); load().finally(() => setLoading(false)) }, [load])

  // Le solde (gemmes/crédits) doit être FRAIS à chaque prise de focus : au retour de la
  // boutique (`/shop` fait `router.back()`, cet écran reste MONTÉ) le solde acheté doit
  // apparaître, sinon l'utilisateur vient de payer et la ressource reste verrouillée.
  const refreshSoldes = useCallback(() => {
    creditsApi.getBalance().then(r => setCredits(r.balance ?? 0)).catch(() => {})
    gemsApi.getBalance().then(r => setGems(r.balance ?? 0)).catch(() => {})
  }, [])
  useFocusEffect(refreshSoldes)

  const onRefresh = useCallback(async () => {
    setRefreshing(true); await load(); setRefreshing(false)
  }, [load])

  const unlockCost = Number(resource?.credit_cost ?? 0) || 0

  // ── PANIER : ajoute cette ressource au panier de l'onglet Ressources ──────────
  // Le panier facture 1 $/ressource, MINIMUM 5 (le serveur refuse en dessous). On ne
  // peut donc pas encaisser un item seul ici : on l'AJOUTE au panier partagé et on
  // ouvre la liste, où l'utilisateur complète sa sélection (funnel « bundle à vie »).
  function ajouterAuPanier() {
    if (!resource) return
    Haptics.selectionAsync()
    router.push({ pathname: '/(tabs)/resources', params: { cartAdd: resource.id } } as any)
  }

  // ── DÉBLOCAGE IMMÉDIAT (crédits/gemmes) — mêmes primitives que la page cours ────
  // Les ressources sont des lignes de la table `courses` : le déverrouillage passe par
  // item_type 'course' (content_unlocks), exactement comme un cours.
  async function performUnlock() {
    if (!resource || unlocking) return
    setUnlocking(true)
    try {
      const res = await creditsApi.unlock(resource.id, 'course', unlockCost)
      if (res.ok) {
        setCredits(res.balance ?? credits - unlockCost)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert('✓', t.creditsUnlockSuccess)
        await load()   // le serveur renvoie maintenant is_accessible + l'URL signée
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        Alert.alert('🔒', res.message ?? t.creditsNotEnough)
      }
    } catch {
      Alert.alert('🔒', t.errUnknown)
    } finally {
      setUnlocking(false)
    }
  }

  // CONFIRMATION avant de dépenser (garde-fou de la charte : pas de débit accidentel).
  function doUnlock() {
    if (!resource || unlocking || unlockingGems) return
    if (credits < unlockCost) { Alert.alert('🔒', t.creditsNotEnough); return }
    Alert.alert(t.unlock, `🪙 ${unlockCost} — ${resource.title}`, [
      { text: t.cancel, style: 'cancel' },
      { text: t.unlock, onPress: performUnlock },
    ])
  }

  async function performUnlockWithGems() {
    if (!resource || unlockingGems) return
    setUnlockingGems(true)
    try {
      const res = await gemsApi.unlock(resource.id, 'course')
      if (res.ok) {
        setGems(res.balance ?? gems - gemCost)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        Alert.alert('✓', t.creditsUnlockSuccess)
        await load()
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        Alert.alert('💎', t.gemsInsufficient)
      }
    } catch (e: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      Alert.alert('💎', e?.message || t.errUnknown)
    } finally {
      setUnlockingGems(false)
    }
  }

  function doUnlockWithGems() {
    if (!resource || unlocking || unlockingGems) return
    if (gems < gemCost) { Alert.alert('💎', t.gemsInsufficient); return }
    Alert.alert(t.unlock, `💎 ${gemCost} — ${resource.title}`, [
      { text: t.cancel, style: 'cancel' },
      { text: t.unlock, onPress: performUnlockWithGems },
    ])
  }

  // ── CTA accessibles ────────────────────────────────────────────────────────────
  function ouvrirFichier() {
    if (!resource) return
    const url = resourceFileUrl(resource)
    if (!url) return
    Haptics.selectionAsync()
    Linking.openURL(url).catch(() => {})
  }

  function commencerLeParcours() {
    if (!resource) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    // La ressource porte de vraies leçons → on ouvre son détail COURS (curriculum + progression).
    router.push({ pathname: '/course/[slug]', params: { slug: resource.slug } } as any)
  }

  if (loading) {
    return (
      <Screen header={<ScreenHeader onBack={() => router.back()} />}>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </Screen>
    )
  }

  if (error || !resource) {
    return (
      <Screen header={<ScreenHeader onBack={() => router.back()} />}>
        <View style={{ alignItems: 'center', paddingTop: 60, gap: 16 }}>
          <Text style={s.notFound}>{t.courseNotFound}</Text>
          <TouchableOpacity onPress={() => { setLoading(true); load().finally(() => setLoading(false)) }}>
            <Text style={{ color: colors.gold2, fontSize: 14 }}>↺ {t.retry}</Text>
          </TouchableOpacity>
        </View>
      </Screen>
    )
  }

  const accessible = resource.is_accessible !== false
  const fileUrl = resourceFileUrl(resource)
  const hasParcours = (resource.lesson_count ?? 0) > 0
  const description = stripHtml(resource.excerpt ?? '').trim()

  return (
    <Screen
      scroll
      contentContainerStyle={s.scroll}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      header={<ScreenHeader onBack={() => router.back()} />}
    >
      {/* Bandeau or/noir dérivé du slug (même vignette de marque que la carte de la liste). */}
      <BrandThumb
        seedKey={resource.slug || resource.id}
        category={resource.category}
        artworkUrl={resource.thumbnail_url}
        label={resource.title}
        style={s.heroBanner}
      />

      <View style={s.hero}>
        <View style={s.metaRow}>
          {resource.category ? <Text style={s.eyebrow}>{resource.category.toUpperCase()}</Text> : null}
          <View style={s.kindBadge}>
            <Icon name={resourceIcon(resource)} size={13} />
            <Text style={s.kindBadgeText}>{(resource.resource_type ?? 'other').toUpperCase()}</Text>
          </View>
        </View>
        <Text style={s.title}>{resource.title}</Text>

        {/* Tags */}
        {resource.tags.length > 0 && (
          <View style={s.tagsRow}>
            {resource.tags.slice(0, 6).map(tag => (
              <View key={tag} style={s.tagChip}><Text style={s.tagChipText}>{tag}</Text></View>
            ))}
          </View>
        )}

        {/* DESCRIPTION */}
        {description ? (
          <View style={s.descBlock}>
            <Text style={s.descBlockTitle}>{t.descriptionLabel}</Text>
            <Text style={s.descBlockText}>{description}</Text>
          </View>
        ) : null}

        {/* ── CTA ─────────────────────────────────────────────────────────────── */}
        {accessible ? (
          <View style={s.ctaBox}>
            {fileUrl ? (
              <TouchableOpacity style={s.primaryBtn} onPress={ouvrirFichier} activeOpacity={0.85}>
                <Text style={s.primaryBtnText}>📄  {t.resDownload}</Text>
              </TouchableOpacity>
            ) : null}
            {hasParcours ? (
              <TouchableOpacity
                style={[s.parcoursBtn, !fileUrl && s.primaryBtn]}
                onPress={commencerLeParcours}
                activeOpacity={0.85}
              >
                <Text style={[s.parcoursBtnText, !fileUrl && s.primaryBtnText]}>
                  🚀  {t.coursesStart}
                </Text>
              </TouchableOpacity>
            ) : null}
            {!fileUrl && !hasParcours ? (
              <Text style={s.softHint}>{t.lessonContentSoon}</Text>
            ) : null}
          </View>
        ) : (
          <View style={s.unlockBox}>
            <Text style={s.unlockBoxTitle}>🔒 {prixLabel(resource)}</Text>

            {/* PANIER — ajoute au panier partagé (bundle à 1 $/ressource, min 5). */}
            <TouchableOpacity style={s.primaryBtn} onPress={ajouterAuPanier} activeOpacity={0.85}>
              <Text style={s.primaryBtnText}>🛒  {t.resAdd} · {prixLabel(resource)}</Text>
            </TouchableOpacity>

            {/* OU — déblocage IMMÉDIAT via crédits, sinon gemmes (la seule monnaie achetable). */}
            <Text style={s.unlockOr}>— {t.or} —</Text>
            <TouchableOpacity
              onPress={doUnlock}
              disabled={unlocking || unlockingGems}
              activeOpacity={0.85}
              style={[s.unlockBtn, { backgroundColor: credits >= unlockCost ? colors.gold : colors.bg2 }]}
            >
              {unlocking
                ? <ActivityIndicator color="#0A0A0A" size="small" />
                : <Text style={[s.unlockBtnText, { color: credits >= unlockCost ? '#0A0A0A' : colors.muted }]}>
                    {credits >= unlockCost ? `🪙 ${unlockCost} → ${t.coursesUnlockFor}` : `🪙 ${unlockCost} ${t.coursesCreditsNeeded}`}
                  </Text>}
            </TouchableOpacity>

            {credits < unlockCost && (
              gems >= gemCost ? (
                <TouchableOpacity
                  onPress={doUnlockWithGems}
                  disabled={unlocking || unlockingGems}
                  activeOpacity={0.85}
                  style={[s.unlockBtn, s.unlockBtnGems]}
                >
                  {unlockingGems
                    ? <ActivityIndicator color={palette.onBrand} size="small" />
                    : <Text style={[s.unlockBtnText, { color: palette.onBrand }]}>
                        {t.pdUnlockGems.replace('{{cost}}', String(gemCost)).replace('{{balance}}', String(gems))}
                      </Text>}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => { Haptics.selectionAsync(); router.push('/shop' as any) }}
                  disabled={unlocking || unlockingGems}
                  activeOpacity={0.85}
                  style={[s.unlockBtn, { backgroundColor: colors.gold }]}
                >
                  <Text style={[s.unlockBtnText, { color: '#0A0A0A' }]}>{t.pdBuyGems}</Text>
                </TouchableOpacity>
              )
            )}
          </View>
        )}
      </View>

      <View style={{ height: 60 }} />
    </Screen>
  )
}

const s = StyleSheet.create({
  scroll: { paddingBottom: 60 },
  notFound: { color: colors.muted, textAlign: 'center', fontSize: 14 },

  heroBanner: { width: '100%', aspectRatio: 2.6, borderBottomWidth: 1, borderBottomColor: colors.border },
  hero: { padding: 24, gap: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  eyebrow: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 3, color: colors.muted },
  kindBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100, borderWidth: 1, borderColor: palette.brand + '55', backgroundColor: palette.brandFaint },
  kindBadgeText: { fontFamily: fontFamily.mono, fontSize: 9, letterSpacing: 1, color: colors.gold2 },
  title: { fontSize: 26, fontWeight: '900', color: colors.fg, letterSpacing: -0.6, lineHeight: 30 },

  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tagChip: { paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: colors.border, borderRadius: radius.full },
  tagChipText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 0.3, color: colors.dim },

  descBlock: { backgroundColor: 'rgba(255,255,255,0.02)', borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, gap: 8 },
  descBlockTitle: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted },
  descBlockText: { fontSize: 14, color: colors.fg2, lineHeight: 22 },

  ctaBox: { gap: 10, marginTop: 4 },
  primaryBtn: { borderRadius: radius.full, paddingVertical: 14, alignItems: 'center', backgroundColor: colors.gold },
  primaryBtnText: { fontWeight: '800', fontSize: 15, color: '#0A0A0A' },
  parcoursBtn: { borderRadius: radius.full, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: palette.brand + '66', backgroundColor: palette.brandFaint },
  parcoursBtnText: { fontWeight: '800', fontSize: 15, color: colors.gold2 },
  softHint: { fontSize: 13, color: colors.dim, textAlign: 'center', paddingVertical: 8 },

  unlockBox: { backgroundColor: 'rgba(196,150,58,0.08)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: radius.lg, padding: 16, marginTop: 4, gap: 4 },
  unlockBoxTitle: { color: colors.fg, fontWeight: '800', fontSize: 16, marginBottom: 8 },
  unlockBtn: { borderRadius: radius.full, paddingVertical: 13, alignItems: 'center', marginTop: 6 },
  unlockBtnGems: { backgroundColor: colors.gold3 },
  unlockBtnText: { fontWeight: '800', fontSize: 14 },
  unlockOr: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted, textAlign: 'center', paddingVertical: 8 },
})
