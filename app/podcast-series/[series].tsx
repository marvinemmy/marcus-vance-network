import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  Modal, ActivityIndicator, Pressable,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { fetchPodcastCatalog } from '../../lib/podcasts-cdn'
import { podcastsApi, creditsApi, gemsApi, GEMS_COST } from '../../lib/api-client'
import { fetchAllServerProgress } from '../../lib/podcast-progress'
import { useCredits } from '../../lib/CreditsContext'
import Icon from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'
import { palette, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative, onBrand: palette.onBrand,
}
import { useLang } from '../../lib/LanguageContext'

// Identité OR/NOIR : nuances d'or + neutres (fini l'arc-en-ciel). L'icône glyphe
// distingue chaque série ; la teinte reste dans la palette de marque.
// `color` sert de couleur de TEXTE (catégorie, n° d'épisode, coût) : chaque teinte
// doit tenir 4.5:1 sur `bg` — d'où brandDeep et non brandDim (4.04:1).
const SERIES_PALETTES = [
  { color: palette.brand,       bg: 'rgba(196,150,58,0.14)',  icon: '◈' },
  { color: palette.brandLight,  bg: 'rgba(232,184,75,0.14)',  icon: '✦' },
  { color: palette.brandSubtle, bg: 'rgba(242,206,144,0.14)', icon: '◎' },
  { color: palette.brandDeep,   bg: 'rgba(166,132,47,0.18)',  icon: '⬡' },
  { color: palette.fg2,         bg: 'rgba(217,217,217,0.10)', icon: '⬟' },
  { color: palette.muted,       bg: 'rgba(136,141,146,0.14)', icon: '◉' },
  { color: palette.brand,       bg: 'rgba(196,150,58,0.10)',  icon: '▦' },
  { color: palette.brandLight,  bg: 'rgba(232,184,75,0.10)',  icon: '◆' },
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

// Progression d'écoute = position en secondes. Source de vérité = serveur
// (`/api/podcasts/progress`, cross-device) ; repli sur la position locale
// (SecureStore `podcast_pos_<id>`) si réseau/auth indisponible.
type Progress = { posSec: number }
const COMPLETED_RATIO = 0.9
const STARTED_MIN_SEC = 10

function isCompleted(ep: Episode, p?: Progress): boolean {
  if (!p || !ep.duration_sec) return false
  return p.posSec / ep.duration_sec >= COMPLETED_RATIO
}
function isInProgress(ep: Episode, p?: Progress): boolean {
  if (!p || p.posSec < STARTED_MIN_SEC) return false
  return !isCompleted(ep, p)
}

type SortKey = 'episode' | 'recent' | 'duration' | 'unheard'
const SORTS: { key: SortKey }[] = [
  { key: 'episode'  },
  { key: 'recent'   },
  { key: 'duration' },
  { key: 'unheard'  },
]

export default function PodcastSeriesScreen() {
  const { series: seriesTitle } = useLocalSearchParams<{ series: string }>()
  const { t } = useLang()

  const sortLabels: Record<SortKey, string> = {
    episode:  t.podcastsEpisode,
    recent:   t.podcastsSortRecent,
    duration: t.podcastsSortDuration,
    unheard:  t.podcastsSortUnheard,
  }

  // Crédits = source unique partagée (plus de solde divergent entre écrans).
  const { credits, refresh: refreshCredits } = useCredits()
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [loading, setLoading] = useState(true)
  const [gems, setGems] = useState<number>(0)
  const [unlockModal, setUnlockModal] = useState<UnlockModal | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockingGems, setUnlockingGems] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const [sortKey, setSortKey] = useState<SortKey>('episode')

  // `accent` — la teinte de CETTE serie. Elle s'appelait `palette`, ce qui MASQUAIT
  // le `palette` du design system importe en tete : dans tout ce composant,
  // `palette.brandSubtle` et `palette.onBrand` valaient donc `undefined` (le bouton
  // « debloquer en gemmes » se rendait SANS FOND). Les tokens de marque passent par
  // `colors`, l'accent de serie par `accent` : deux noms, deux choses.
  const accent = SERIES_PALETTES[hashIndex(seriesTitle ?? '', SERIES_PALETTES.length)]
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

      // Progression : serveur (source de vérité, cross-device) fusionné avec le
      // local (repli hors-ligne). On part du local puis le serveur l'emporte quand
      // il a une donnée. Tout est best-effort, échec silencieux.
      const localEntries = await Promise.all(inSeries.map(async ep => {
        try {
          const raw = await SecureStore.getItemAsync(`podcast_pos_${ep.id}`)
          const sec = raw ? parseInt(raw, 10) : 0
          return sec > 0 ? [ep.id, { posSec: sec }] as const : null
        } catch { return null }
      }))
      const map: Record<string, Progress> = {}
      for (const e of localEntries) if (e) map[e[0]] = e[1]

      // GET /api/podcasts/progress une fois → écrase le local quand présent.
      const serverProg = await fetchAllServerProgress()  // {} si réseau/auth KO
      for (const ep of inSeries) {
        const sp = serverProg[ep.id]
        if (!sp) continue
        // Un épisode marqué terminé côté serveur reste terminé même si la position
        // brute retombe sous le seuil (durée connue → on épingle à la durée).
        const dur = sp.duration_sec || ep.duration_sec || 0
        const posSec = sp.completed_at && dur > 0 ? dur : sp.position_sec
        map[ep.id] = { posSec }
      }
      setProgress(map)

      const gemsRes = await gemsApi.getBalance().catch(() => ({ balance: 0 }))
      setGems(gemsRes.balance ?? 0)
    } catch {}
  }, [seriesTitle])

  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [load])

  const fmt = (sec: number | null) => sec ? `${Math.floor(sec / 60)} ${t.podcastsMin}` : ''

  const creditCostOf = (ep: Episode) => ep.credit_cost ?? ep.min_contribution ?? 0

  // Épisode « en cours » à épingler (le plus avancé non terminé), si l'info existe.
  const inProgressEp = useMemo(() => {
    const candidates = episodes.filter(ep => isInProgress(ep, progress[ep.id]))
    if (candidates.length === 0) return null
    return candidates.reduce((a, b) => (progress[b.id].posSec > progress[a.id].posSec ? b : a))
  }, [episodes, progress])

  // Stats d'écoute de la série (affichées seulement si calculables).
  const listenStats = useMemo(() => {
    if (Object.keys(progress).length === 0) return null
    const done = episodes.filter(ep => isCompleted(ep, progress[ep.id])).length
    const remainingSec = episodes.reduce((sum, ep) => {
      if (!ep.duration_sec) return sum
      if (isCompleted(ep, progress[ep.id])) return sum
      const pos = progress[ep.id]?.posSec ?? 0
      return sum + Math.max(0, ep.duration_sec - pos)
    }, 0)
    return { done, total: episodes.length, remainingSec }
  }, [episodes, progress])

  // Tri (persistant en state local). « Récents » = numéro décroissant (pas de date dispo).
  const sortedEpisodes = useMemo(() => {
    const list = [...episodes]
    switch (sortKey) {
      case 'recent':
        return list.sort((a, b) => b.episode_number - a.episode_number)
      case 'duration':
        return list.sort((a, b) => (b.duration_sec ?? 0) - (a.duration_sec ?? 0))
      case 'unheard':
        return list.sort((a, b) => {
          const ca = isCompleted(a, progress[a.id]) ? 1 : 0
          const cb = isCompleted(b, progress[b.id]) ? 1 : 0
          return ca - cb || a.episode_number - b.episode_number
        })
      default:
        return list.sort((a, b) => a.episode_number - b.episode_number)
    }
  }, [episodes, sortKey, progress])

  const fmtRemaining = (sec: number) => {
    const m = Math.round(sec / 60)
    return m >= 60 ? `~${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `~${m} ${t.podcastsMin}`
  }

  // « 1er épisode » = aperçu gratuit. Indépendant du tri (on garde le n° le plus bas).
  const firstEpId = useMemo(() => {
    if (episodes.length === 0) return null
    return episodes.reduce((a, b) => (b.episode_number < a.episode_number ? b : a)).id
  }, [episodes])

  const handleEpisodePress = (ep: Episode, isFirst: boolean) => {
    Haptics.selectionAsync()
    const accessible = ep.is_accessible === true || creditCostOf(ep) === 0
    const cost = creditCostOf(ep)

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
        setUnlockError(t.podcastsGemsNeed1)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      }
    } catch (e: any) {
      setUnlockError(e.message || t.errUnknown)
    } finally {
      setUnlockingGems(false)
    }
  }

  const renderEpisode = ({ item }: { item: Episode; index: number }) => {
    const cost = creditCostOf(item)
    const accessible = item.is_accessible === true || cost === 0
    const enoughCredits = credits >= cost
    const isFirst = item.id === firstEpId
    const p = progress[item.id]
    const completed = isCompleted(item, p)
    const inProgress = isInProgress(item, p)

    return (
      <TouchableOpacity
        style={[s.epItem, !accessible && !isFirst && s.epLocked]}
        accessibilityRole="button"
        accessibilityLabel={`${item.episode_title}${(accessible || isFirst) ? '' : ` — ${t.locked}`}${completed ? ` — ${t.podcastsHeard}` : ''}`}
        onPress={() => handleEpisodePress(item, isFirst)}
        activeOpacity={0.8}
      >
        {/* Pas d'artwork distant ici : le numéro d'épisode est plus utile qu'une vignette
            (et l'artwork hérité est hors-marque). La série, elle, porte l'emblème. */}
        <View style={[s.epNum, { backgroundColor: (accessible || isFirst) ? accent.bg : 'rgba(255,255,255,0.04)' }]}>
          {(accessible || isFirst)
            ? <Text style={[s.epNumText, { color: accent.color }]}>{item.episode_number}</Text>
            : <Icon name="lock" size={14} color={colors.dim} />
          }
          {!accessible && !isFirst && (
            <View style={s.epLockOverlay}>
              <Icon name="lock" size={13} color={colors.muted} />
            </View>
          )}
          {completed && (
            <View style={s.epDoneBadge}>
              <Text style={s.epDoneBadgeText}>✓</Text>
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
            {completed && (
              <View style={s.heardChip}>
                <Text style={s.heardChipText}>✓ {t.podcastsHeard}</Text>
              </View>
            )}
            {inProgress && (
              <View style={s.progressChip}>
                <Text style={s.progressChipText}>▸ {t.podcastsPlaying}</Text>
              </View>
            )}
            {isFirst && !accessible && (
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

        {(accessible || isFirst)
          ? <Icon name="play" size={16} color={accent.color} />
          : cost > 0 && !enoughCredits
            ? <Text style={s.missingCredits}>+{cost - credits}</Text>
            : <Icon name="credits" size={18} color={accent.color} />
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
          {/* Vignette de marque de la série. L'artwork hérité pointe vers realbizcourses.com
              (domaine expiré → couvertures d'ebook bleues) : `brandArtwork()` l'écarte, y compris
              en cache. La scène dérivée du titre donne à chaque série une identité distincte. */}
          <BrandThumb
            seedKey={seriesTitle ?? 'MV'}
            category={episodes[0]?.category}
            artworkUrl={artworkUrl}
            label={seriesTitle}
            style={[s.headerIcon, { borderColor: accent.color + '40' }]}
          />
          <View style={s.headerInfo}>
            {episodes[0]?.category && (
              <Text style={[s.headerCat, { color: accent.color }]}>{episodes[0].category.toUpperCase()}</Text>
            )}
            <Text style={s.headerTitle} numberOfLines={2}>{seriesTitle}</Text>
            <Text style={s.headerEpCount}>
              {episodes.length} {episodes.length === 1 ? t.podcastsEpisode.toLowerCase() : t.podcastsEpisodes}
            </Text>
            {listenStats && (listenStats.done > 0 || listenStats.remainingSec > 0) && (
              <Text style={s.headerListenStats}>
                {t.podcastsListenedOf.replace('{{done}}', String(listenStats.done)).replace('{{total}}', String(listenStats.total))}
                {listenStats.remainingSec > 0 ? ` · ${fmtRemaining(listenStats.remainingSec)} ${t.podcastsRemaining}` : ''}
              </Text>
            )}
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
          <View style={[s.creditsBadge, s.creditsBadgeRow, { backgroundColor: accent.color }]}>
            <Icon name="credits" size={13} color="#0A0A0A" />
            <Text style={s.creditsBadgeText}>{credits}</Text>
          </View>
        </View>
      </View>

      {/* Episodes */}
      {loading ? (
        <View style={s.loadingBox}>
          <ActivityIndicator color={accent.color} />
        </View>
      ) : (
        <FlatList
          data={sortedEpisodes}
          keyExtractor={ep => ep.id}
          contentContainerStyle={s.list}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          renderItem={renderEpisode}
          ListHeaderComponent={
            <View>
              {/* Reprendre l'écoute — épingle l'épisode en cours en haut */}
              {inProgressEp && (
                <TouchableOpacity
                  style={s.resumeCard}
                  onPress={() => handleEpisodePress(inProgressEp, inProgressEp.id === firstEpId)}
                  activeOpacity={0.85}
                >
                  <View style={[s.resumeIcon, { borderColor: accent.color + '40' }]}>
                    <Icon name="play" size={14} color={accent.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.resumeLabel}>{t.podcastsResume}</Text>
                    <Text style={s.resumeTitle} numberOfLines={1}>{inProgressEp.episode_title}</Text>
                  </View>
                  <Icon name="play" size={16} color={accent.color} />
                </TouchableOpacity>
              )}

              {/* Tri (persistant en state local) */}
              {episodes.length > 1 && (
                <View style={s.sortRow}>
                  {SORTS.map(srt => {
                    const active = sortKey === srt.key
                    return (
                      <TouchableOpacity
                        key={srt.key}
                        style={[s.sortBtn, active && { borderColor: accent.color + '80', backgroundColor: accent.color + '14' }]}
                        onPress={() => { Haptics.selectionAsync(); setSortKey(srt.key) }}
                        activeOpacity={0.8}
                      >
                        <Text style={[s.sortText, active && { color: accent.color }]}>{sortLabels[srt.key]}</Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
              )}

              <Text style={s.listHeader}>{t.podcastsSeriesEpisodes}</Text>
            </View>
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
            <View style={[s.modalThumb, { backgroundColor: accent.bg, borderColor: accent.color + '30' }]}>
              <Text style={[s.modalThumbIcon, { color: accent.color }]}>{accent.icon}</Text>
            </View>
            <Text style={s.modalSeries} numberOfLines={1}>{seriesTitle}</Text>
            <Text style={s.modalTitle} numberOfLines={2}>{unlockModal?.episode.episode_title}</Text>

            <View style={s.modalCostRow}>
              <View style={[s.modalCostBox, { borderColor: accent.color + '40' }]}>
                <View style={s.modalCostNumRow}>
                  <Icon name="credits" size={16} color={accent.color} />
                  <Text style={[s.modalCostNum, { color: accent.color }]}>{unlockModal?.cost}</Text>
                </View>
                <Text style={s.modalCostLabel}>{t.podcastsCreditsNeeded}</Text>
              </View>
              <View style={s.modalArrow}><Text style={s.modalArrowText}>→</Text></View>
              <View style={[s.modalCostBox, { borderColor: credits >= (unlockModal?.cost ?? 0) ? '#4ADE80' : colors.border }]}>
                <View style={s.modalCostNumRow}>
                  <Icon name="credits" size={16} color={credits >= (unlockModal?.cost ?? 0) ? '#4ADE80' : colors.dim} />
                  <Text style={[s.modalCostNum, { color: credits >= (unlockModal?.cost ?? 0) ? '#4ADE80' : colors.dim }]}>{credits}</Text>
                </View>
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
                style={[s.modalBtn, { backgroundColor: accent.color }]}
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
                {/* Déblocage gems — 1 💎 = CET épisode (comme les crédits ci-dessus).
                    L'API gemsApi.unlock(episode.id) ne débloque qu'un épisode : pas de
                    fausse promesse « toute la série ». */}
                {/* Gemmes = or clair, crédits = or vif (cf. credits-history.tsx) : identité or/noir,
                    pas de violet. Solde gems suffisant → on débloque ici ; sinon on NE renvoie
                    PAS l'utilisateur au néant au moment de l'intention d'achat : CTA vers la
                    boutique (cf. course/[slug].tsx). Fermer le modal AVANT le push pour qu'un
                    retour boutique → série ré-affiche l'épisode à débloquer. */}
                {gems >= GEMS_COST.podcast ? (
                  <TouchableOpacity
                    style={[s.modalBtn, { backgroundColor: colors.gold3, marginBottom: 10 }]}
                    onPress={doUnlockWithGems}
                    disabled={unlockingGems}
                    activeOpacity={0.85}
                  >
                    {unlockingGems
                      ? <ActivityIndicator color={colors.onBrand} />
                      : <Text style={[s.modalBtnText, { color: colors.onBrand }]}>
                          {t.pdUnlockGems.replace('{{cost}}', String(GEMS_COST.podcast)).replace('{{balance}}', String(gems))}
                        </Text>
                    }
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[s.modalBtn, { backgroundColor: colors.gold, marginBottom: 10 }]}
                    onPress={() => { Haptics.selectionAsync(); setUnlockModal(null); router.push('/shop' as any) }}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                  >
                    <Text style={[s.modalBtnText, { color: colors.onBrand }]}>{t.pdBuyGems}</Text>
                  </TouchableOpacity>
                )}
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
  headerInfo: { flex: 1, gap: 3 },
  headerCat: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: colors.fg, letterSpacing: -0.5 },
  headerEpCount: { fontSize: 12, color: colors.muted },
  headerListenStats: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 0.5, marginTop: 3 },
  creditsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  creditsLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted },
  creditsBadge: { borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  creditsBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  creditsBadgeText: { fontFamily: 'Courier New', fontSize: 11, fontWeight: '700', color: '#0A0A0A' },

  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  list: { paddingHorizontal: 20, paddingBottom: 40 },
  listHeader: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted, marginTop: 20, marginBottom: 12 },
  sep: { height: 1, backgroundColor: colors.border },

  resumeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg1 },
  resumeIcon: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  resumeLabel: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted, marginBottom: 2 },
  resumeTitle: { fontSize: 14, fontWeight: '700', color: colors.fg, letterSpacing: -0.2 },

  sortRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  sortBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  sortText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted, textTransform: 'uppercase' },

  epItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 14 },
  epLocked: { opacity: 0.85 },
  epNum: { width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden', position: 'relative' },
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
  costChipText: { fontFamily: 'Courier New', fontSize: 10, color: colors.gold2, letterSpacing: 0.5 },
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
  modalSeries: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 2, color: colors.muted },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.fg, textAlign: 'center', letterSpacing: -0.3 },
  modalCostRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  modalCostBox: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', gap: 3 },
  modalCostNumRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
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
