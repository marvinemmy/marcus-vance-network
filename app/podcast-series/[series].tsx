import { useEffect, useState, useCallback } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  Modal, ActivityIndicator, Pressable, Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, creditsApi, gemsApi, GEMS_COST } from '../../lib/api-client'
import { useCredits } from '../../lib/CreditsContext'
import { palette, sp, radius, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}
import { useLang } from '../../lib/LanguageContext'

const SERIES_PALETTES = [
  { color: '#3B82F6', bg: 'rgba(59,130,246,0.14)',  icon: '◈' },
  { color: '#EC4899', bg: 'rgba(236,72,153,0.14)',   icon: '✦' },
  { color: '#F59E0B', bg: 'rgba(245,158,11,0.14)',   icon: '◎' },
  { color: '#10B981', bg: 'rgba(16,185,129,0.14)',   icon: '⬡' },
  { color: '#A78BFA', bg: 'rgba(167,139,250,0.14)',  icon: '⬟' },
  { color: '#38BDF8', bg: 'rgba(56,189,248,0.14)',   icon: '◉' },
  { color: '#FB923C', bg: 'rgba(251,146,60,0.14)',   icon: '▦' },
  { color: '#4ADE80', bg: 'rgba(74,222,128,0.14)',   icon: '◆' },
]

function hashIndex(str: string, len: number): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return Math.abs(h) % len
}

type Episode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  category: string | null
  min_contribution: number | null
  credit_cost?: number
  is_accessible?: boolean
  artwork_url?: string | null
  thumbnail_url?: string | null
  description?: string | null
}

type UnlockModal = {
  episode: Episode
  cost: number
  visible: boolean
}

export default function PodcastSeriesScreen() {
  const { series: seriesTitle } = useLocalSearchParams<{ series: string }>()
  const { t } = useLang()

  // Crédits = source unique partagée (plus de solde divergent entre écrans).
  const { credits, refresh: refreshCredits } = useCredits()
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [loading, setLoading] = useState(true)
  const [gems, setGems] = useState<number>(0)
  const [unlockModal, setUnlockModal] = useState<UnlockModal | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockingGems, setUnlockingGems] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)

  const palette = SERIES_PALETTES[hashIndex(seriesTitle ?? '', SERIES_PALETTES.length)]
  const artworkUrl = episodes.find(e => e.artwork_url ?? e.thumbnail_url)?.artwork_url
    ?? episodes.find(e => e.thumbnail_url)?.thumbnail_url
    ?? null

  const load = useCallback(async () => {
    try {
      const [cdnResult, gcpResult] = await Promise.allSettled([
        fetchPodcastCatalog(),
        podcastsApi.getAll(),
      ])

      const cdnEps: Episode[] = cdnResult.status === 'fulfilled' ? (cdnResult.value as unknown as Episode[]) : []
      const gcpEps: Episode[] = gcpResult.status === 'fulfilled' ? gcpResult.value : []

      // GCP primary — CDN patches missing audio_url
      let all: Episode[]
      if (gcpEps.length > 0) {
        const cdnMap = new Map<string, Episode>()
        for (const ep of cdnEps) cdnMap.set(`${ep.series_title}|||${ep.episode_number}`, ep)
        all = gcpEps.map(gcpEp => {
          const cdnEp = cdnMap.get(`${gcpEp.series_title}|||${gcpEp.episode_number}`)
          return {
            ...gcpEp,
            audio_url: gcpEp.audio_url ?? cdnEp?.audio_url ?? '',
            artwork_url: gcpEp.thumbnail_url ?? cdnEp?.artwork_url ?? null,
          }
        })
      } else {
        all = cdnEps
      }

      const inSeries = all
        .filter(e => e.series_title === seriesTitle)
        .sort((a, b) => a.episode_number - b.episode_number)
      setEpisodes(inSeries)

      const gemsRes = await gemsApi.getBalance().catch(() => ({ balance: 0 }))
      setGems(gemsRes.balance ?? 0)
    } catch {}
  }, [seriesTitle])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const fmt = (sec: number | null) => sec ? `${Math.floor(sec / 60)} ${t.podcastsMin}` : ''

  const creditCostOf = (ep: Episode) => ep.credit_cost ?? ep.min_contribution ?? 0

  const handleEpisodePress = (ep: Episode, index: number) => {
    Haptics.selectionAsync()
    const accessible = ep.is_accessible === true || creditCostOf(ep) === 0
    const cost = creditCostOf(ep)
    const isFirst = index === 0

    // Episode 1 always gets a free 2-min preview
    if (isFirst && !accessible) {
      router.push({ pathname: '/podcast/[id]', params: { id: ep.id, preview: '1', minContrib: String(cost) } })
      return
    }
    if (accessible || cost === 0) {
      router.push({ pathname: '/podcast/[id]', params: { id: ep.id, preview: '0' } })
      return
    }
    setUnlockError(null)
    setUnlockModal({ episode: ep, cost, visible: true })
  }

  const doUnlock = async () => {
    if (!unlockModal) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      const res = await creditsApi.unlock(unlockModal.episode.id, 'podcast', unlockModal.cost)
      if (res.ok) {
        refreshCredits()
        setEpisodes(prev => prev.map(ep =>
          ep.id === unlockModal.episode.id ? { ...ep, is_accessible: true } : ep
        ))
        setUnlockModal(null)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        router.push({ pathname: '/podcast/[id]', params: { id: unlockModal.episode.id, preview: '0' } })
      } else {
        setUnlockError(res.message ?? t.creditsNotEnough)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch {
      setUnlockError(t.errUnknown)
    } finally {
      setUnlocking(false)
    }
  }

  const doUnlockWithGems = async () => {
    if (!unlockModal) return
    setUnlockingGems(true)
    setUnlockError(null)
    try {
      const res = await gemsApi.unlock(unlockModal.episode.id, 'podcast')
      if (res.ok) {
        setGems(res.balance)
        setEpisodes(prev => prev.map(ep =>
          ep.id === unlockModal.episode.id ? { ...ep, is_accessible: true } : ep
        ))
        setUnlockModal(null)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        router.push({ pathname: '/podcast/[id]', params: { id: unlockModal.episode.id, preview: '0' } })
      } else {
        setUnlockError('Gems insuffisantes (besoin 1 💎)')
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch (e: any) {
      setUnlockError(e.message || t.errUnknown)
    } finally {
      setUnlockingGems(false)
    }
  }

  const renderEpisode = ({ item, index }: { item: Episode; index: number }) => {
    const cost = creditCostOf(item)
    const accessible = item.is_accessible === true || cost === 0
    const enoughCredits = credits >= cost

    return (
      <TouchableOpacity
        style={[s.epItem, !accessible && index > 0 && s.epLocked]}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}${(accessible || index === 0) ? '' : ' — verrouillé'}`}
        onPress={() => handleEpisodePress(item, index)}
        activeOpacity={0.8}
      >
        <View style={[s.epNum, { backgroundColor: (accessible || index === 0) ? palette.bg : 'rgba(255,255,255,0.04)' }]}>
          {item.artwork_url ?? item.thumbnail_url ? (
            <Image
              source={{ uri: (item.artwork_url ?? item.thumbnail_url)! }}
              style={s.epArt}
              resizeMode="cover"
            />
          ) : (accessible || index === 0)
            ? <Text style={[s.epNumText, { color: palette.color }]}>{item.episode_number}</Text>
            : <Text style={s.lockIcon}>🔒</Text>
          }
          {!accessible && index > 0 && (
            <View style={s.epLockOverlay}>
              <Text style={{ fontSize: 14 }}>🔒</Text>
            </View>
          )}
        </View>

        <View style={s.epBody}>
          <Text style={[s.epTitle, !accessible && { color: colors.dim }]} numberOfLines={2}>
            {item.episode_title}
          </Text>
          <View style={s.epMeta}>
            {item.duration_sec ? (
              <Text style={s.epMetaText}>{fmt(item.duration_sec)}</Text>
            ) : null}
            {index === 0 && !accessible && (
              <View style={s.previewChip}>
                <Text style={s.previewChipText}>▶ {t.podcastsPreview}</Text>
              </View>
            )}
            {!accessible && cost > 0 && (
              <View style={[s.costChip, enoughCredits && s.costChipReady]}>
                <Text style={[s.costChipText, enoughCredits && s.costChipTextReady]}>
                  {enoughCredits ? `🪙 ${cost} → ${t.unlock}` : `🪙 ${cost} ${t.podcastsCreditsNeeded}`}
                </Text>
              </View>
            )}
          </View>
        </View>

        {(accessible || index === 0)
          ? <Text style={[s.playIcon, { color: palette.color }]}>▶</Text>
          : cost > 0 && !enoughCredits
            ? <Text style={s.missingCredits}>+{cost - credits}</Text>
            : <Text style={[s.playIcon, { color: palette.color }]}>🪙</Text>
        }
      </TouchableOpacity>
    )
  }

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={s.backBtnText}>{t.podcastsBackToSeries}</Text>
        </TouchableOpacity>
        <View style={s.headerMain}>
          <View style={[s.headerIcon, { borderColor: palette.color + '40', backgroundColor: artworkUrl ? 'transparent' : palette.bg }]}>
            {artworkUrl
              ? <Image source={{ uri: artworkUrl }} style={s.headerArtwork} />
              : <Text style={[s.headerIconText, { color: palette.color }]}>{palette.icon}</Text>
            }
          </View>
          <View style={s.headerInfo}>
            {episodes[0]?.category && (
              <Text style={[s.headerCat, { color: palette.color }]}>{episodes[0].category.toUpperCase()}</Text>
            )}
            <Text style={s.headerTitle} numberOfLines={2}>{seriesTitle}</Text>
            <Text style={s.headerEpCount}>
              {episodes.length} {episodes.length === 1 ? t.podcastsEpisode.toLowerCase() : t.podcastsEpisodes}
            </Text>
          </View>
        </View>
        {episodes[0]?.description ? (
          <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 10 }}>
            {episodes[0].description}
          </Text>
        ) : null}
        {/* Credits */}
        <View style={s.creditsRow}>
          <Text style={s.creditsLabel}>{t.creditsBalance}</Text>
          <View style={[s.creditsBadge, { backgroundColor: palette.color }]}>
            <Text style={s.creditsBadgeText}>🪙 {credits}</Text>
          </View>
        </View>
      </View>

      {/* Episodes */}
      {loading ? (
        <View style={s.loadingBox}>
          <ActivityIndicator color={palette.color} />
        </View>
      ) : (
        <FlatList
          data={episodes}
          keyExtractor={ep => ep.id}
          contentContainerStyle={s.list}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          renderItem={renderEpisode}
          ListHeaderComponent={
            <Text style={s.listHeader}>{t.podcastsSeriesEpisodes}</Text>
          }
        />
      )}

      {/* Unlock modal */}
      <Modal
        visible={!!unlockModal?.visible}
        transparent
        animationType="slide"
        onRequestClose={() => setUnlockModal(null)}
      >
        <Pressable style={s.modalBackdrop} onPress={() => setUnlockModal(null)}>
          <View style={s.modalSheet}>
            <View style={[s.modalThumb, { backgroundColor: palette.bg, borderColor: palette.color + '30' }]}>
              <Text style={[s.modalThumbIcon, { color: palette.color }]}>{palette.icon}</Text>
            </View>
            <Text style={s.modalSeries} numberOfLines={1}>{seriesTitle}</Text>
            <Text style={s.modalTitle} numberOfLines={2}>{unlockModal?.episode.episode_title}</Text>

            <View style={s.modalCostRow}>
              <View style={[s.modalCostBox, { borderColor: palette.color + '40' }]}>
                <Text style={[s.modalCostNum, { color: palette.color }]}>🪙 {unlockModal?.cost}</Text>
                <Text style={s.modalCostLabel}>{t.podcastsCreditsNeeded}</Text>
              </View>
              <View style={s.modalArrow}><Text style={s.modalArrowText}>→</Text></View>
              <View style={[s.modalCostBox, { borderColor: credits >= (unlockModal?.cost ?? 0) ? '#4ADE80' : colors.border }]}>
                <Text style={[s.modalCostNum, { color: credits >= (unlockModal?.cost ?? 0) ? '#4ADE80' : colors.dim }]}>🪙 {credits}</Text>
                <Text style={s.modalCostLabel}>{t.creditsBalance}</Text>
              </View>
            </View>

            {unlockError && (
              <View style={s.modalError}>
                <Text style={s.modalErrorText}>{unlockError}</Text>
              </View>
            )}

            {credits >= (unlockModal?.cost ?? 0) ? (
              <TouchableOpacity
                style={[s.modalBtn, { backgroundColor: palette.color }]}
                onPress={doUnlock}
                disabled={unlocking}
                activeOpacity={0.85}
              >
                {unlocking
                  ? <ActivityIndicator color="#0A0A0A" />
                  : <Text style={s.modalBtnText}>{t.podcastsUnlockBtn} — {t.podcastsUnlockFor} 🪙{unlockModal?.cost}</Text>
                }
              </TouchableOpacity>
            ) : (
              <>
                <View style={s.modalInsufficient}>
                  <Text style={s.modalInsufficientText}>
                    {t.podcastsInsufficientCredits}
                  </Text>
                  <Text style={s.modalMissing}>
                    {(unlockModal?.cost ?? 0) - credits} {t.creditsMissing}
                  </Text>
                </View>
                {/* Gems alternative unlock — 1 💎 = toute la série */}
                <TouchableOpacity
                  style={[s.modalBtn, { backgroundColor: gems >= GEMS_COST.podcast ? '#7C3AED' : 'rgba(124,58,237,0.3)', marginBottom: 10 }]}
                  onPress={doUnlockWithGems}
                  disabled={unlockingGems || gems < GEMS_COST.podcast}
                  activeOpacity={0.85}
                >
                  {unlockingGems
                    ? <ActivityIndicator color="#fff" />
                    : <Text style={[s.modalBtnText, { color: '#fff' }]}>
                        {gems >= GEMS_COST.podcast
                          ? `💎 Débloquer la série (1 💎) — solde : ${gems} 💎`
                          : `💎 Gems insuffisantes (besoin 1 💎, solde ${gems} 💎)`}
                      </Text>
                  }
                </TouchableOpacity>
                <TouchableOpacity style={s.modalBtnSecondary} onPress={() => setUnlockModal(null)}>
                  <Text style={s.modalBtnSecondaryText}>{t.close}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.bg },
  backBtn: { marginBottom: 14 },
  backBtnText: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted, letterSpacing: 1 },
  headerMain: { flexDirection: 'row', gap: 16, alignItems: 'center', marginBottom: 14 },
  headerIcon: { width: 72, height: 72, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)', overflow: 'hidden' },
  headerArtwork: { width: 72, height: 72, borderRadius: 16 },
  headerIconText: { fontSize: 32 },
  headerInfo: { flex: 1, gap: 3 },
  headerCat: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  headerEpCount: { fontSize: 12, color: colors.muted },
  creditsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  creditsLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  creditsBadge: { borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  creditsBadgeText: { fontFamily: 'Courier New', fontSize: 11, fontWeight: '700', color: '#0A0A0A' },

  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  list: { paddingHorizontal: 20, paddingBottom: 40 },
  listHeader: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted, marginTop: 20, marginBottom: 12 },
  sep: { height: 1, backgroundColor: colors.border },

  epItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 14 },
  epLocked: { opacity: 0.85 },
  epNum: { width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden', position: 'relative' },
  epArt: { width: 52, height: 52, borderRadius: 12 },
  epLockOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  epNumText: { fontFamily: 'Courier New', fontSize: 14, fontWeight: '700' },
  lockIcon: { fontSize: 14 },
  epBody: { flex: 1, gap: 5 },
  epTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, letterSpacing: -0.2, lineHeight: 19 },
  epMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  epMetaText: { fontSize: 11, color: colors.dim },
  previewChip: { borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(74,222,128,0.1)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)' },
  previewChipText: { fontFamily: 'Courier New', fontSize: 7, color: '#4ADE80', letterSpacing: 0.5 },
  costChip: { borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)' },
  costChipReady: { backgroundColor: 'rgba(74,222,128,0.1)', borderColor: 'rgba(74,222,128,0.3)' },
  costChipText: { fontFamily: 'Courier New', fontSize: 8, color: colors.gold2, letterSpacing: 0.5 },
  costChipTextReady: { color: '#4ADE80' },
  playIcon: { fontSize: 18 },
  missingCredits: { fontFamily: 'Courier New', fontSize: 10, color: 'rgba(239,68,68,0.7)' },

  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.bg1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    padding: 28,
    paddingBottom: 44,
    alignItems: 'center',
    gap: 14,
  },
  modalThumb: { width: 72, height: 72, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  modalThumbIcon: { fontSize: 32 },
  modalSeries: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 2, color: colors.muted },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.fg, textAlign: 'center', letterSpacing: -0.3 },
  modalCostRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  modalCostBox: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', gap: 3 },
  modalCostNum: { fontFamily: 'Courier New', fontSize: 18, fontWeight: '900' },
  modalCostLabel: { fontSize: 10, color: colors.muted },
  modalArrow: { paddingHorizontal: 4 },
  modalArrowText: { fontSize: 20, color: colors.dim },
  modalError: { backgroundColor: 'rgba(239,68,68,0.1)', borderRadius: 10, padding: 10, width: '100%' },
  modalErrorText: { color: '#F87171', fontSize: 13, textAlign: 'center' },
  modalBtn: { width: '100%', borderRadius: 100, paddingVertical: 16, alignItems: 'center', marginTop: 4 },
  modalBtnText: { fontWeight: '800', fontSize: 15, color: '#0A0A0A' },
  modalInsufficient: { width: '100%', backgroundColor: 'rgba(196,150,58,0.08)', borderRadius: 12, padding: 14, alignItems: 'center', gap: 4 },
  modalInsufficientText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19 },
  modalMissing: { fontFamily: 'Courier New', fontSize: 11, color: '#F59E0B' },
  modalBtnSecondary: { paddingVertical: 14, alignItems: 'center', width: '100%' },
  modalBtnSecondaryText: { color: colors.muted, fontSize: 14 },
})
