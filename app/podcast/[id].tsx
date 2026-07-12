import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  PanResponder,
  Dimensions,
  Image,
  Animated,
} from 'react-native'
import { AppAlert as Alert } from '../../lib/alert'
import * as SecureStore from 'expo-secure-store'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastById } from '../../lib/podcasts-cdn'
import Screen from '../../components/ui/Screen'
import ScreenHeader from '../../components/ui/ScreenHeader'
import { api, gemsApi, creditsApi, GEMS_COST } from '../../lib/api-client'
import { getLocalPos, saveServerPos, fetchServerPos, COMPLETED_RATIO } from '../../lib/podcast-progress'
import { useAudioPlayer, formatTime } from '../../lib/audio-player'
import { seekTargetSec } from '../../lib/podcast-seek'
import { useFavorites } from '../../lib/useFavorites'
import { isDownloaded, downloadAudio, deleteDownload, getLocalUri } from '../../lib/downloads'
import { useContribution } from '../../lib/useContribution'
import { useLang } from '../../lib/LanguageContext'
import { useFederated } from '../../lib/useFederated'
import type { EngagementEvent } from '../../lib/useFederated'
import { palette, fontSize, fontFamily } from '../../lib/design'
import Icon from '../../lib/Icon'
import BrandThumb from '../../components/BrandThumb'
import { liveArtwork } from '../../lib/thumbnail'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Episode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  description: string | null
  category?: string | null
  artwork_url?: string | null
  thumbnail_url?: string | null
  // Champs d'accès (paywall) — présents selon la source :
  //  - CDN (podcasts.json) : min_contribution seulement
  //  - API GCP (/api/podcasts/{id}) : is_accessible + credit_cost calculés par user
  min_contribution?: number | null
  credit_cost?: number | null
  is_accessible?: boolean
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
const SCREEN_W = Dimensions.get('window').width

const PREVIEW_SEC = 120

// ── Waveform oscillator overlay ───────────────────────────────────────────────
const N_BARS    = 28
const BAR_MAX_H = 52
const BAR_MIN_H = 4
const SPEEDS    = [680,420,560,350,640,490,700,430,520,610,370,590,450,670,400,540,380,630,480,720,410,570,440,660,390,610,470,580]
const PEAKS     = [0.7,0.95,0.5,0.85,0.6,0.9,0.55,0.8,0.65,0.75,0.45,0.88,0.7,0.5,0.92,0.6,0.82,0.48,0.76,0.55,0.89,0.65,0.78,0.52,0.83,0.62,0.71,0.94]

function WaveformOverlay({ isPlaying }: { isPlaying: boolean }) {
  const heights = useRef(SPEEDS.map(() => new Animated.Value(BAR_MIN_H))).current

  useEffect(() => {
    if (isPlaying) {
      const loops = heights.map((h, i) =>
        Animated.loop(
          Animated.sequence([
            Animated.timing(h, { toValue: BAR_MAX_H * PEAKS[i], duration: SPEEDS[i] / 2, useNativeDriver: false }),
            Animated.timing(h, { toValue: BAR_MIN_H, duration: SPEEDS[i] / 2, useNativeDriver: false }),
          ])
        )
      )
      loops.forEach((l, i) => setTimeout(() => l.start(), i * 40))
      return () => loops.forEach(l => l.stop())
    } else {
      heights.forEach(h => Animated.timing(h, { toValue: BAR_MIN_H, duration: 300, useNativeDriver: false }).start())
    }
  }, [isPlaying])

  return (
    <View style={wv.overlay} pointerEvents="none">
      {/* gradient fade en bas */}
      <View style={wv.fade} />
      <View style={wv.bars}>
        {heights.map((h, i) => (
          <Animated.View
            key={i}
            style={[wv.bar, { height: h, opacity: isPlaying ? 0.85 : 0.45 }]}
          />
        ))}
      </View>
    </View>
  )
}

const wv = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  fade: {
    position: 'absolute', bottom: 0, left: 0, right: 0, height: 100,
    backgroundColor: 'rgba(8,8,8,0.6)',
    zIndex: 1,
  },
  bars: {
    position: 'absolute', bottom: 16, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center',
    gap: 4, height: BAR_MAX_H,
    zIndex: 3,
  },
  bar: { width: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
})
// ──────────────────────────────────────────────────────────────────────────────

function guessPodcastCategory(seriesTitle?: string | null): EngagementEvent['category'] {
  const t = (seriesTitle ?? '').toLowerCase()
  if (t.includes('market'))                            return 'marketing'
  if (t.includes('funnel') || t.includes('tunnel'))   return 'funnels'
  if (t.includes('mindset') || t.includes('mental'))  return 'mindset'
  if (t.includes('business') || t.includes('intel'))  return 'business'
  if (t.includes('content') || t.includes('contenu')) return 'content'
  return 'podcasts'
}

export default function PodcastDetailScreen() {
  const { id, preview, minContrib } = useLocalSearchParams<{ id: string; preview?: string; minContrib?: string }>()

  const [episode, setEpisode] = useState<Episode | null>(null)
  const [loading, setLoading] = useState(true)
  const [downloaded, setDownloaded] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [dlProgress, setDlProgress] = useState(0)
  const [showUnlockOverlay, setShowUnlockOverlay] = useState(false)
  // URL d'artwork dont le chargement a échoué (404) → le fond retombe sur la tuile locale.
  const [bgFailedUrl, setBgFailedUrl] = useState<string | null>(null)
  const [gems, setGems] = useState(0)
  const [unlockingGems, setUnlockingGems] = useState(false)
  // Déblocage RÉEL de CET épisode (source serveur /api/unlocks) + déblocage
  // effectué pendant la session courante (gems). null = pas encore chargé.
  const [serverUnlocked, setServerUnlocked] = useState<boolean | null>(null)
  const [localUnlocked, setLocalUnlocked] = useState(false)
  const { t } = useLang()
  const player = useAudioPlayer()
  const { isFavorite, toggle: toggleFav } = useFavorites('podcast')
  const { score: myScore, unlockHint } = useContribution()

  // ── ACCÈS / PAYWALL ─────────────────────────────────────────────────────────
  // BUG REVENU corrigé : avant, le mode « aperçu » (limite 2 min + overlay) ne
  // dépendait QUE du param `preview` passé par l'écran série. Or la Recherche ouvre
  // /podcast/[id] SANS ce param, et le catalogue CDN sert l'audio_url de TOUS les
  // épisodes (le backend n'applique son paywall qu'à l'API GCP). Résultat : un
  // épisode PAYANT était écoutable gratuitement en entier depuis la Recherche.
  // On dérive désormais l'accès de l'état RÉEL de l'épisode, comme podcast-series :
  //   accès si gratuit (coût 0) OU débloqué serveur (is_accessible / /api/unlocks)
  //   OU débloqué en session (gems) OU score de contribution ≥ min_contribution.
  // `preview === '0'` reste digne de confiance : l'écran série ne le passe qu'après
  // avoir confirmé l'accès (évite une régression le temps que /api/unlocks charge).
  const episodeCost = (episode?.credit_cost ?? episode?.min_contribution
    ?? (minContrib ? parseInt(minContrib, 10) : 0)) || 0
  const requiredContrib = episode?.min_contribution
    ?? (minContrib ? parseInt(minContrib, 10) : 0) ?? 0
  const accessGranted =
    episodeCost === 0
    || episode?.is_accessible === true
    || localUnlocked
    || serverUnlocked === true
    || (requiredContrib > 0 && myScore >= requiredContrib)
    || preview === '0'
  // Verrouillé et non débloqué → on se comporte comme un aperçu (limite + overlay).
  const isPreview = !!episode && !accessGranted

  const overlayAnim = useRef(new Animated.Value(0)).current
  const lastSavedRef = useRef(0)
  const completedSentRef = useRef(false)
  useEffect(() => { completedSentRef.current = false }, [id])  // reset entre épisodes

  // FedAvg : signaler l'écoute quand ≥80% de l'épisode est écouté
  const [nodeUuid, setNodeUuid] = useState<string | null>(null)
  const trackedRef = useRef(false)
  useEffect(() => {
    SecureStore.getItemAsync('mvn_node_uuid').then(u => setNodeUuid(u)).catch(() => {})
  }, [])
  useEffect(() => { trackedRef.current = false }, [id])  // reset entre épisodes
  const { trackEngagement } = useFederated(nodeUuid)

  useEffect(() => {
    gemsApi.getBalance().then(r => setGems(r.balance)).catch(() => {})
  }, [])

  // Statut de déblocage RÉEL de cet épisode (serveur = source de vérité). Sert à
  // décider du paywall même quand on arrive ici sans param (ex. depuis la Recherche).
  useEffect(() => {
    if (!id) return
    setServerUnlocked(null)
    setLocalUnlocked(false)
    creditsApi.getUnlocks()
      .then(list => setServerUnlocked(list.some(u => u.item_id === id && u.item_type === 'podcast')))
      .catch(() => setServerUnlocked(false))
  }, [id])

  async function doUnlockWithGems() {
    if (!episode) return
    setUnlockingGems(true)
    try {
      const res = await gemsApi.unlock(episode.id, 'podcast')
      if (res.ok) {
        setGems(res.balance)
        setLocalUnlocked(true)  // débloqué en session → l'accès complet prend effet immédiatement
        dismissOverlay()
      } else {
        Alert.alert(t.error, (res as any).message || t.pdUnlockFailed)
      }
    } catch (e: any) {
      Alert.alert(t.error, e.message || t.pdUnlockFailed)
    } finally {
      setUnlockingGems(false)
    }
  }

  function showOverlayAnimated() {
    setShowUnlockOverlay(true)
    Animated.timing(overlayAnim, { toValue: 1, duration: 350, useNativeDriver: true }).start()
  }

  function dismissOverlay(andNavigate?: () => void) {
    Animated.timing(overlayAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => {
      setShowUnlockOverlay(false)
      andNavigate?.()
    })
  }

  const isCurrentTrack = player.track?.id === id
  const isPlaying = isCurrentTrack && player.playing

  // Le message brut reste diagnosticable sans être jeté à la figure de l'utilisateur.
  useEffect(() => {
    if (player.error && isCurrentTrack) console.warn('[podcast] playback error:', player.error)
  }, [player.error, isCurrentTrack])

  // Deux paywalls coexistent : un SEUIL DE CONTRIBUTION P2P (`min_contribution`, en %) et un
  // COÛT EN CRÉDITS (`credit_cost`). Quand l'épisode arrive de l'API sans `min_contribution`
  // — le cas de la Recherche, qui ouvre cet écran sans paramètre — `requiredContrib` vaut 0 :
  // l'overlay affichait « atteins 0 % », « 0 % / 0 % », et une barre pleine à 100 %.
  const hasContributionGate = requiredContrib > 0

  // Tracking FedAvg quand ≥80% de l'épisode est écouté
  useEffect(() => {
    if (isPreview || !isCurrentTrack || trackedRef.current) return
    const dur = episode?.duration_sec ?? 0
    if (dur < 30) return
    if (player.positionSec / dur >= 0.8) {
      trackedRef.current = true
      trackEngagement({
        category: guessPodcastCategory(episode?.series_title),
        score:    Math.min(1, player.positionSec / dur),
        input:    episode?.episode_title ?? '',
        output:   episode?.description?.slice(0, 300) ?? episode?.series_title ?? '',
      })
    }
  }, [player.positionSec, isCurrentTrack, isPreview, episode, trackEngagement])

  useEffect(() => {
    async function loadEpisode() {
      try {
        // Try CDN first
        let data = await fetchPodcastById(id ?? '').catch(() => null)
        // Fallback to GCP API if CDN fails or episode not found
        if (!data) {
          try {
            data = await api(`/api/podcasts/${id}`)
          } catch {}
        }
        setEpisode(data)
        if (data) setDownloaded(await isDownloaded(data.id))
      } catch {}
      setLoading(false)
    }
    loadEpisode()
  }, [id])

  useEffect(() => {
    if (isPreview && isCurrentTrack && player.positionSec >= PREVIEW_SEC && !showUnlockOverlay) {
      player.pause()
      showOverlayAnimated()
    }
  }, [isPreview, isCurrentTrack, player.positionSec, showUnlockOverlay])

  // Sauvegarde position toutes les ~5s (épisodes complets uniquement).
  // Write-through serveur (source de vérité, cross-device) + repli local hors-ligne :
  // saveServerPos écrit le local d'abord puis tente le POST, sans jamais lever.
  useEffect(() => {
    if (!isCurrentTrack || isPreview || !id || player.positionSec < 10) return
    const dur = player.durationSec || episode?.duration_sec || 0
    // POST final à l'achèvement (>= 90 %), une seule fois par épisode.
    if (dur > 0 && player.positionSec / dur >= COMPLETED_RATIO) {
      if (completedSentRef.current) return
      completedSentRef.current = true
      lastSavedRef.current = Date.now()
      saveServerPos(id, player.positionSec, dur)
      // Hook activité (live en prod) : +5 XP, streak, badges podcast. Garde once via
      // completedSentRef. Échec silencieux. L'écoute crédite enfin de l'XP.
      api('/api/activity/podcast-listened', { method: 'POST' }).catch(() => {})
      return
    }
    const now = Date.now()
    if (now - lastSavedRef.current < 5000) return
    lastSavedRef.current = now
    saveServerPos(id, player.positionSec, dur)
  }, [player.positionSec, player.durationSec, isCurrentTrack, isPreview, id, episode])

  const handlePlayPause = useCallback(async () => {
    if (!episode) return
    if (isPreview && showUnlockOverlay) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    if (isCurrentTrack) {
      isPlaying ? await player.pause() : await player.resume()
    } else {
      const localUri = downloaded ? await getLocalUri(episode.id) : null
      const playUri = localUri ?? episode.audio_url
      // Garde-fou : pas de fichier audio → message clair au lieu d'un player muet
      // (le « j'appuie sur lecture et rien ne se passe » qui déçoit l'utilisateur).
      if (!playUri || !playUri.trim()) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
        Alert.alert(
          t.podcastUnavailableTitle,
          t.podcastUnavailableBody,
        )
        return
      }
      await player.play({
        id: episode.id,
        title: episode.episode_title,
        series: episode.series_title,
        uri: playUri,
        durationSec: episode.duration_sec ?? undefined,
      })
      // Restauration du timestamp (épisodes complets uniquement).
      // Source de vérité = serveur (cross-device) ; on prend le max(serveur, local)
      // pour ne jamais reculer, et on retombe sur le local si le réseau échoue.
      if (!isPreview && id) {
        const local = await getLocalPos(id)
        const server = await fetchServerPos(id)  // null si réseau/auth KO
        const sec = Math.max(local, server ?? 0)
        if (sec > 10) setTimeout(() => player.seekTo(sec), 900)
      }
      // Auto-cache en background : télécharge silencieusement après lancement du stream
      if (!downloaded && !isPreview && episode.audio_url) {
        downloadAudio(episode.id, episode.audio_url).then(() => setDownloaded(true)).catch(() => {})
      }
    }
  }, [episode, isCurrentTrack, isPlaying, downloaded, player, isPreview, showUnlockOverlay, id])

  // Largeur peinte de la barre : le ScrollView a `paddingHorizontal: 28`.
  const progressBarWidth = SCREEN_W - 56
  // Abscisse du doigt à la prise du responder, RELATIVE à la barre — `gs.x0`/`gs.moveX` sont
  // absolus à l'écran et décalaient tout seek de 28 px (cf. lib/podcast-seek.ts).
  const grabXRef = useRef(0)
  const seekFromBarX = useCallback((x: number) => {
    const dur = player.durationSec
    const sec = seekTargetSec({
      x,
      barWidth: progressBarWidth,
      durationSec: dur,
      maxSec: isPreview ? Math.min(dur, PREVIEW_SEC) : dur,
      // Le lecteur est GLOBAL : sans ce garde, glisser sur la barre de l'épisode affiché
      // déplaçait l'audio d'un AUTRE épisode resté en lecture.
      isCurrentTrack,
    })
    if (sec !== null) player.seekTo(sec)
  }, [player, progressBarWidth, isPreview, isCurrentTrack])

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (evt) => {
      grabXRef.current = evt.nativeEvent.locationX
      seekFromBarX(grabXRef.current)
    },
    onPanResponderMove: (_, gs) => {
      // `locationX` n'est fiable qu'à la prise ; ensuite on suit le déplacement relatif.
      seekFromBarX(grabXRef.current + (gs.moveX - gs.x0))
    },
  })

  async function handleDownload() {
    if (!episode) return
    if (downloaded) {
      Alert.alert(t.pdRemoveTitle, t.pdRemoveConfirm, [
        { text: t.cancel, style: 'cancel' },
        { text: t.pdRemoveTitle, style: 'destructive', onPress: async () => { await deleteDownload(episode.id); setDownloaded(false) } },
      ])
      return
    }
    setDownloading(true)
    try {
      await downloadAudio(episode.id, episode.audio_url, setDlProgress)
      setDownloaded(true)
      // Retour d'achèvement explicite (le DL silencieux/auto reste muet ailleurs).
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch {
      Alert.alert(t.pdFailTitle, t.pdCheckConnection)
    } finally { setDownloading(false); setDlProgress(0) }
  }

  if (loading) {
    return (
      <Screen edges={['top', 'bottom']} header={<ScreenHeader onBack={() => router.back()} border={false} />}>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </Screen>
    )
  }

  if (!episode) {
    return (
      <Screen edges={['top', 'bottom']} header={<ScreenHeader onBack={() => router.back()} border={false} />}>
        <Text style={s.notFound}>{t.pdNotFound}</Text>
      </Screen>
    )
  }

  const hasAudio = !!(episode.audio_url && episode.audio_url.trim()) || downloaded
  const positionSec = isCurrentTrack ? player.positionSec : 0
  const durationSec = isCurrentTrack ? player.durationSec : (episode.duration_sec ?? 0)
  const progress = durationSec > 0 ? positionSec / durationSec : 0

  // Artwork distant filtré : celui de la base pointe vers realbizcourses.com (expiré) et rend
  // des couvertures d'ebook bleues, hors marque. `liveArtwork()` ne laisse passer que nos hôtes ;
  // sinon le fond ET la pochette rendent la MÊME scène or/noir, celle de la série.
  const seedKey = episode.series_title || episode.id
  // Un hôte de marque peut quand même servir un 404 (les artworks jsDelivr le font) : sans le
  // `onError` ci-dessous, le fond flouté resterait vide derrière l'overlay.
  const bgArtwork = liveArtwork(episode.artwork_url ?? episode.thumbnail_url, bgFailedUrl)

  return (
    <View style={s.root}>
      {/* Fond : artwork de marque flouté si disponible, sinon la scène de la série en grand.
          La scène est déjà une composition douce — la flouter n'ajouterait rien. */}
      {bgArtwork ? (
        <Image
          source={{ uri: bgArtwork }}
          style={s.bgImage}
          blurRadius={22}
          onError={() => setBgFailedUrl(bgArtwork)}
        />
      ) : (
        <BrandThumb
          seedKey={seedKey}
          category={episode.category}
          label={episode.series_title}
          style={s.bgImage}
        />
      )}
      <View style={s.bgOverlay} />

      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <ScreenHeader
          onBack={() => router.back()}
          border={false}
          right={
            <View style={s.headerRight}>
              {isPreview && <View style={s.previewBadge}><Text style={s.previewBadgeText}>{t.pdPreviewBadge}</Text></View>}
              {downloaded && !isPreview && <Text style={s.offlineBadge}>{t.pdOfflineBadge}</Text>}
              {!isPreview && (
                <TouchableOpacity
                  onPress={() => toggleFav(episode.id)}
                  style={s.favBtn}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isFavorite(episode.id) }}
                  accessibilityLabel={t.favoritesTitle}
                >
                  {/* ♥/♡ (U+2665/U+2661) tombent en tofu sur les Android sans ce point de
                      code — la liste des podcasts utilise déjà l'icône SVG maison. */}
                  <Icon
                    name={isFavorite(episode.id) ? 'heart' : 'heartOutline'}
                    size={20}
                    color={isFavorite(episode.id) ? palette.negative : colors.dim}
                  />
                </TouchableOpacity>
              )}
            </View>
          }
        />

        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
          {/* Artwork thumbnail + oscillateur overlay */}
          <View style={[s.artworkWrap, isPlaying && s.artworkWrapPlaying]}>
            <BrandThumb
              seedKey={seedKey}
              category={episode.category}
              artworkUrl={episode.artwork_url ?? episode.thumbnail_url}
              label={episode.series_title}
              style={s.artworkThumb}
            />
            <WaveformOverlay isPlaying={hasAudio && isPlaying} />
          </View>

          <Text style={s.series}>{episode.series_title?.toUpperCase()}</Text>

          {episode.description ? (
            <View style={[s.desc, { marginTop: 8, marginBottom: 0 }]}>
              <Text style={s.descText} numberOfLines={3}>{episode.description}</Text>
            </View>
          ) : null}

          <Text style={s.title}>{episode.episode_title}</Text>
          <Text style={s.meta}>
            {t.podcastsEpisode} {episode.episode_number}
            {durationSec > 0 ? ` · ${Math.floor(durationSec / 60)} ${t.podcastsMin}` : ''}
          </Text>

          {/* Barre de progression */}
          <View style={s.progressContainer} {...panResponder.panHandlers}>
            <View style={s.progressTrack}>
              <View style={[s.progressFill, { width: `${progress * 100}%` as any }]} />
              {durationSec > 0 && (
                <View style={[s.progressThumb, { left: `${Math.min(98, progress * 100)}%` as any }]} />
              )}
              {isPreview && durationSec > PREVIEW_SEC && (
                <View style={[s.previewMarker, { left: `${Math.min(98, (PREVIEW_SEC / durationSec) * 100)}%` as any }]} />
              )}
            </View>
            <View style={s.progressTimes}>
              <Text style={s.timeText}>{formatTime(positionSec)}</Text>
              {isPreview
                ? <Text style={[s.timeText, { color: colors.gold2 }]}>{t.pdPreviewLimit}</Text>
                : <Text style={s.timeText}>{durationSec > 0 ? formatTime(durationSec) : '--:--'}</Text>
              }
            </View>
          </View>

          {/* Contrôles */}
          {hasAudio ? (
            <View style={s.controls}>
              {/* ⟵ ⟶ ❙❙ ▶ étaient des glyphes texte : hors police, ils rendent un tofu à la
                  place des contrôles de lecture. Le registre SVG maison est la source. */}
              <TouchableOpacity
                style={s.skipBtn}
                onPress={() => { Haptics.selectionAsync(); player.skipBack() }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="-15s"
              >
                <Icon name="skipBack" size={22} color={colors.muted} />
                <Text style={s.skipLabel}>15s</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={s.playBtn}
                onPress={handlePlayPause}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={isPlaying ? t.pdPause : t.pdPlay}
              >
                {player.loading && isCurrentTrack
                  ? <ActivityIndicator color={palette.onBrand} size="small" />
                  : <Icon name={isPlaying ? 'pause' : 'play'} size={26} color={palette.onBrand} />
                }
              </TouchableOpacity>

              <TouchableOpacity
                style={s.skipBtn}
                onPress={() => { Haptics.selectionAsync(); player.skipForward() }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="+30s"
              >
                <Icon name="skipForward" size={22} color={colors.muted} />
                <Text style={s.skipLabel}>30s</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={s.controls}>
              <View style={[s.playBtn, s.playBtnDisabled]}>
                <Icon name="play" size={26} color={colors.dim} />
              </View>
            </View>
          )}

          {!hasAudio && (
            <View style={s.noAudioBanner}>
              <Text style={s.noAudioText}>{t.pdAudioSoon}</Text>
            </View>
          )}

          {/* Sélecteur vitesse */}
          {hasAudio && <View style={s.rateRow}>
            {RATES.map(r => (
              <TouchableOpacity
                key={r}
                style={[s.rateBtn, player.playbackRate === r && s.rateBtnActive]}
                onPress={() => { Haptics.selectionAsync(); player.setRate(r) }}
                accessibilityRole="button"
                accessibilityState={{ selected: player.playbackRate === r }}
                accessibilityLabel={`${r}×`}
              >
                <Text style={[s.rateText, player.playbackRate === r && s.rateTextActive]}>{r}×</Text>
              </TouchableOpacity>
            ))}
          </View>}

          {/* Le message brut du lecteur (anglais, technique : « AVPlayerItem failed… ») était
              affiché tel quel. On montre un message traduit et on garde le brut au log. */}
          {player.error && isCurrentTrack && (
            <View style={s.errorBanner}>
              <Icon name="warning" size={13} color={colors.error} />
              <Text style={s.errorText}>{t.pdPlaybackError}</Text>
            </View>
          )}

          {!isPreview && <TouchableOpacity
            style={[s.downloadBtn, downloaded && s.downloadBtnDone, downloading && s.downloadBtnActive]}
            onPress={handleDownload}
            disabled={downloading}
            activeOpacity={0.8}
          >
            {downloading ? (
              <View style={s.downloadProgress}>
                <View style={s.downloadProgressTrack}>
                  <View style={[s.downloadProgressFill, { width: `${Math.round(dlProgress * 100)}%` as any }]} />
                </View>
                <Text style={s.downloadText}>{Math.round(dlProgress * 100)}%</Text>
              </View>
            ) : (
              <Text style={[s.downloadText, downloaded && s.downloadTextDone]}>
                {downloaded ? t.pdAvailableOffline : t.pdSaveOffline}
              </Text>
            )}
          </TouchableOpacity>}

        </ScrollView>

        {/* Overlay de déblocage P2P — fade in/out animé */}
        {showUnlockOverlay && (
          <Animated.View style={[s.overlay, { opacity: overlayAnim }]}>
            <View style={s.overlayCard}>
              {/* Bouton fermer */}
              <TouchableOpacity style={s.overlayClose} onPress={() => dismissOverlay()} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={t.close}>
                <Icon name="close" size={16} color={colors.muted} />
              </TouchableOpacity>

              <Icon name="lock" size={40} style={s.overlayIcon} />
              <Text style={s.overlayTitle}>{t.pdPreviewOver}</Text>
              <Text style={s.overlayBody}>
                {hasContributionGate
                  ? t.pdPreviewBody.replace('{{n}}', String(requiredContrib))
                  : t.pdPreviewBodyLocked}
              </Text>

              {hasContributionGate && (
                <>
                  <View style={s.overlayProgressWrap}>
                    <View style={s.overlayProgressRow}>
                      <Text style={s.overlayProgressLabel}>{t.pdYourScore}</Text>
                      <Text style={s.overlayProgressValue}>{myScore}% / {requiredContrib}%</Text>
                    </View>
                    <View style={s.overlayBar}>
                      <View style={[s.overlayBarFill, { width: `${Math.min(100, (myScore / requiredContrib) * 100)}%` as any }]} />
                      {/* `left: '100%'` plaçait ce repère HORS du parent `overflow: hidden` :
                          la cible n'a jamais été visible. */}
                      <View style={s.overlayBarTarget} />
                    </View>
                  </View>

                  {unlockHint ? <Text style={s.overlayHint}>{unlockHint}</Text> : null}

                  <TouchableOpacity
                    style={s.overlayCtaBtn}
                    onPress={() => dismissOverlay(() => { router.back(); router.push('/p2p-stats' as any) })}
                    activeOpacity={0.85}
                  >
                    <Text style={s.overlayCtaText}>{t.pdContribute}</Text>
                  </TouchableOpacity>
                </>
              )}

              {/* Gems alternative */}
              {gems >= GEMS_COST.podcast ? (
                <TouchableOpacity
                  style={[s.overlayGemsBtn, unlockingGems && { opacity: 0.5 }]}
                  onPress={doUnlockWithGems}
                  disabled={unlockingGems}
                  activeOpacity={0.85}
                >
                  {unlockingGems
                    ? <ActivityIndicator color={colors.bg} size="small" />
                    : <Text style={s.overlayGemsBtnText}>{t.pdUnlockGems.replace('{{cost}}', String(GEMS_COST.podcast)).replace('{{balance}}', String(gems))}</Text>
                  }
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={s.overlayGemsBtn}
                  onPress={() => dismissOverlay(() => router.push('/shop' as any))}
                  activeOpacity={0.85}
                >
                  <Text style={s.overlayGemsBtnText}>{t.pdBuyGems}</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={s.overlaySecondaryBtn}
                onPress={() => dismissOverlay(() => router.back())}
              >
                <Text style={s.overlaySecondaryText}>{t.pdBackToPodcasts}</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}
      </SafeAreaView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bgImage: { ...StyleSheet.absoluteFill, opacity: 0.35 },
  bgOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,10,10,0.80)' },
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  back: { color: colors.gold2, fontSize: 14 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  offlineBadge: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: '#4ADE80' },
  favBtn: { padding: 4 },
  scroll: { paddingHorizontal: 28, paddingBottom: 60, alignItems: 'center' },
  artworkWrap: {
    marginTop: 20, marginBottom: 8,
    alignSelf: 'stretch', marginHorizontal: -28,
    height: SCREEN_W,
    overflow: 'hidden',
    backgroundColor: colors.bg2,
  },
  artworkWrapPlaying: {
    shadowColor: colors.gold, shadowOpacity: 0.3, shadowRadius: 24, elevation: 14,
  },
  artworkThumb: { width: '100%', height: '100%' },
  series: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 3, color: colors.gold2, marginBottom: 10, marginTop: 8, textAlign: 'center' },
  title: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center', marginBottom: 6, lineHeight: 28 },
  meta: { fontSize: 12, color: colors.dim, marginBottom: 28, textAlign: 'center' },
  notFound: { color: colors.muted, textAlign: 'center', marginTop: 60, fontSize: 14 },
  progressContainer: { width: '100%', marginBottom: 28, paddingVertical: 14 },
  progressTrack: { height: 4, backgroundColor: colors.border, borderRadius: 2, position: 'relative' },
  progressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  progressThumb: { position: 'absolute', top: -6, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.gold, marginLeft: -8 },
  progressTimes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  timeText: { fontSize: 11, color: colors.dim, fontFamily: fontFamily.mono },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 36, marginBottom: 20 },
  skipBtn: { alignItems: 'center', gap: 3, paddingHorizontal: 8 },
  skipLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted },
  playBtn: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  playBtnDisabled: { backgroundColor: colors.bg2, borderWidth: 1, borderColor: colors.border },
  noAudioBanner: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 28, backgroundColor: colors.bg2, width: '100%' },
  noAudioText: { fontSize: 13, color: colors.muted, textAlign: 'center' as const, letterSpacing: 0.3 },
  rateRow: { flexDirection: 'row', gap: 8, marginBottom: 28 },
  rateBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  rateBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  rateText: { fontFamily: fontFamily.mono, fontSize: 11, color: colors.muted },
  rateTextActive: { color: colors.gold2 },
  errorBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(255,80,80,0.3)', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 16, backgroundColor: 'rgba(255,80,80,0.05)', width: '100%' },
  errorText: { fontSize: 12, color: colors.error, textAlign: 'center' as const },
  downloadBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 14, marginBottom: 28, width: '100%', alignItems: 'center' },
  downloadBtnDone: { borderColor: 'rgba(74,222,128,0.3)', backgroundColor: 'rgba(74,222,128,0.06)' },
  downloadBtnActive: { borderColor: 'rgba(196,150,58,0.3)', backgroundColor: 'rgba(196,150,58,0.06)' },
  downloadProgress: { width: '100%', gap: 8 },
  downloadProgressTrack: { height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden', width: '100%' },
  downloadProgressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  downloadText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.muted, textAlign: 'center' as const },
  downloadTextDone: { color: '#4ADE80' },
  desc: { width: '100%' },
  descLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 3, color: colors.muted, marginBottom: 12 },
  descText: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  previewBadge: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  previewBadgeText: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 1, color: colors.gold2 },
  previewMarker: { position: 'absolute', top: -5, width: 2, height: 14, backgroundColor: colors.gold, borderRadius: 1 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,10,10,0.92)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  overlayCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 24, padding: 28, width: '100%', alignItems: 'center', gap: 14, position: 'relative' },
  overlayClose: { position: 'absolute', top: 14, right: 16, padding: 6, zIndex: 1 },
  overlayIcon: { fontSize: 40 },
  overlayTitle: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center' },
  overlayBody: { fontSize: 14, color: colors.dim, textAlign: 'center', lineHeight: 21 },
  overlayProgressWrap: { width: '100%', gap: 8 },
  overlayProgressRow: { flexDirection: 'row', justifyContent: 'space-between' },
  overlayProgressLabel: { fontFamily: fontFamily.mono, fontSize: 10, letterSpacing: 2, color: colors.muted },
  overlayProgressValue: { fontFamily: fontFamily.mono, fontSize: 10, color: colors.gold2 },
  overlayBar: { height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden', position: 'relative' },
  overlayBarFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 3 },
  overlayBarTarget: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 2, backgroundColor: colors.fg },
  overlayHint: { fontSize: 12, color: colors.muted, textAlign: 'center', fontStyle: 'italic', lineHeight: 18 },
  overlayCtaBtn: { backgroundColor: colors.gold, borderRadius: 14, paddingVertical: 16, paddingHorizontal: 28, width: '100%', alignItems: 'center' },
  overlayCtaText: { fontSize: 15, fontWeight: '800', color: colors.bg, letterSpacing: -0.3 },
  // Gemmes = or clair, crédits = or vif (cf. credits-history.tsx) : identité or/noir, pas de violet.
  overlayGemsBtn: { backgroundColor: palette.brandSubtle, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 28, width: '100%', alignItems: 'center' },
  overlayGemsBtnText: { fontSize: 14, fontWeight: '700', color: palette.onBrand },
  overlaySecondaryBtn: { paddingVertical: 8 },
  overlaySecondaryText: { fontSize: 13, color: colors.dim },
})
