import { useEffect, useState, useCallback, useRef } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  ActivityIndicator, Alert, PanResponder, Dimensions, Image, Animated,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { fetchPodcastById } from '../../lib/podcasts-cdn'
import { api } from '../../lib/supabase'
import { useAudioPlayer, formatTime } from '../../lib/audio-player'
import { useFavorites } from '../../lib/useFavorites'
import { isDownloaded, downloadAudio, deleteDownload, getLocalUri } from '../../lib/downloads'
import { useContribution } from '../../lib/useContribution'
import { colors } from '../../lib/theme'

type Episode = {
  id: string
  episode_title: string
  series_title: string
  audio_url: string
  duration_sec: number | null
  episode_number: number
  description: string | null
  artwork_url?: string | null
  thumbnail_url?: string | null
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
const SCREEN_W = Dimensions.get('window').width

const PREVIEW_SEC = 120

// ── Waveform oscillator ────────────────────────────────────────────────────────
const BAR_MAX_H = 44
const BAR_MIN_H = 5
const BAR_SPEEDS = [700, 450, 580, 380, 660, 510, 720]
const BAR_PEAKS  = [0.75, 0.9, 0.55, 0.85, 0.65, 0.8, 0.5]

function WaveformBars({ isPlaying }: { isPlaying: boolean }) {
  const heights = useRef(BAR_SPEEDS.map(() => new Animated.Value(BAR_MIN_H))).current

  useEffect(() => {
    if (isPlaying) {
      const loops = heights.map((h, i) =>
        Animated.loop(
          Animated.sequence([
            Animated.timing(h, { toValue: BAR_MAX_H * BAR_PEAKS[i], duration: BAR_SPEEDS[i] / 2, useNativeDriver: false }),
            Animated.timing(h, { toValue: BAR_MIN_H, duration: BAR_SPEEDS[i] / 2, useNativeDriver: false }),
          ])
        )
      )
      loops.forEach((l, i) => setTimeout(() => l.start(), i * 60))
      return () => loops.forEach(l => l.stop())
    } else {
      heights.forEach(h => Animated.timing(h, { toValue: BAR_MIN_H, duration: 250, useNativeDriver: false }).start())
    }
  }, [isPlaying])

  return (
    <View style={wv.container}>
      {heights.map((h, i) => (
        <Animated.View
          key={i}
          style={[wv.bar, { height: h, opacity: isPlaying ? 1 : 0.35 }]}
        />
      ))}
    </View>
  )
}

const wv = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: BAR_MAX_H, justifyContent: 'center', marginTop: 16 },
  bar: { width: 5, borderRadius: 3, backgroundColor: colors.gold },
})
// ──────────────────────────────────────────────────────────────────────────────

export default function PodcastDetailScreen() {
  const { id, preview, minContrib } = useLocalSearchParams<{ id: string; preview?: string; minContrib?: string }>()
  const isPreview = preview === '1'
  const requiredContrib = parseInt(minContrib ?? '0', 10)

  const [episode, setEpisode] = useState<Episode | null>(null)
  const [loading, setLoading] = useState(true)
  const [downloaded, setDownloaded] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [dlProgress, setDlProgress] = useState(0)
  const [showUnlockOverlay, setShowUnlockOverlay] = useState(false)
  const player = useAudioPlayer()
  const { isFavorite, toggle: toggleFav } = useFavorites('podcast')
  const { score: myScore, unlockHint } = useContribution()

  const isCurrentTrack = player.track?.id === id
  const isPlaying = isCurrentTrack && player.playing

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
      setShowUnlockOverlay(true)
    }
  }, [isPreview, isCurrentTrack, player.positionSec, showUnlockOverlay])

  const handlePlayPause = useCallback(async () => {
    if (!episode) return
    if (isPreview && showUnlockOverlay) return
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    if (isCurrentTrack) {
      isPlaying ? await player.pause() : await player.resume()
    } else {
      const localUri = downloaded ? await getLocalUri(episode.id) : null
      await player.play({
        id: episode.id,
        title: episode.episode_title,
        series: episode.series_title,
        uri: localUri ?? episode.audio_url,
        durationSec: episode.duration_sec ?? undefined,
      })
      // Auto-cache en background : télécharge silencieusement après lancement du stream
      if (!downloaded && !isPreview && episode.audio_url) {
        downloadAudio(episode.id, episode.audio_url).then(() => setDownloaded(true)).catch(() => {})
      }
    }
  }, [episode, isCurrentTrack, isPlaying, downloaded, player, isPreview, showUnlockOverlay])

  const progressBarWidth = SCREEN_W - 56
  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (_, gs) => {
      const dur = isCurrentTrack ? player.durationSec : (episode?.duration_sec ?? 0)
      const maxSec = isPreview ? Math.min(dur, PREVIEW_SEC) : dur
      if (dur > 0) player.seekTo(Math.max(0, Math.min(maxSec, (gs.x0 / progressBarWidth) * dur)))
    },
    onPanResponderMove: (_, gs) => {
      const dur = isCurrentTrack ? player.durationSec : (episode?.duration_sec ?? 0)
      const maxSec = isPreview ? Math.min(dur, PREVIEW_SEC) : dur
      if (dur > 0) player.seekTo(Math.max(0, Math.min(maxSec, (gs.moveX / progressBarWidth) * dur)))
    },
  })

  async function handleDownload() {
    if (!episode) return
    if (downloaded) {
      Alert.alert('Supprimer', 'Retirer cet épisode de votre appareil ?', [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: async () => { await deleteDownload(episode.id); setDownloaded(false) } },
      ])
      return
    }
    setDownloading(true)
    try {
      await downloadAudio(episode.id, episode.audio_url, setDlProgress)
      setDownloaded(true)
    } catch {
      Alert.alert('Échec', 'Vérifiez votre connexion et réessayez.')
    } finally { setDownloading(false); setDlProgress(0) }
  }

  if (loading) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}><TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← Retour</Text></TouchableOpacity></View>
        <ActivityIndicator color={colors.gold2} style={{ marginTop: 60 }} />
      </SafeAreaView>
    )
  }

  if (!episode) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.header}><TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← Retour</Text></TouchableOpacity></View>
        <Text style={s.notFound}>Épisode introuvable.</Text>
      </SafeAreaView>
    )
  }

  const positionSec = isCurrentTrack ? player.positionSec : 0
  const durationSec = isCurrentTrack ? player.durationSec : (episode.duration_sec ?? 0)
  const progress = durationSec > 0 ? positionSec / durationSec : 0

  const effectiveArtworkUrl = episode.artwork_url ?? episode.thumbnail_url ?? null

  return (
    <View style={s.root}>
      {/* Blurred artwork background */}
      {effectiveArtworkUrl ? (
        <>
          <Image source={{ uri: effectiveArtworkUrl }} style={s.bgImage} blurRadius={22} />
          <View style={s.bgOverlay} />
        </>
      ) : null}

      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>← Retour</Text></TouchableOpacity>
          <View style={s.headerRight}>
            {isPreview && <View style={s.previewBadge}><Text style={s.previewBadgeText}>▶ EXTRAIT 2 MIN</Text></View>}
            {downloaded && !isPreview && <Text style={s.offlineBadge}>↓ Offline</Text>}
            {!isPreview && (
              <TouchableOpacity onPress={() => toggleFav(episode.id)} style={s.favBtn}>
                <Text style={[s.favIcon, isFavorite(episode.id) && s.favIconActive]}>
                  {isFavorite(episode.id) ? '♥' : '♡'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
          {/* Artwork circle — real image if available */}
          <View style={s.artworkWrap}>
            <View style={[s.artwork, isPlaying && s.artworkPlaying]}>
              <View style={s.artworkRing1} />
              <View style={s.artworkRing2} />
              <View style={s.artworkCore}>
                {effectiveArtworkUrl ? (
                  <Image source={{ uri: effectiveArtworkUrl }} style={s.artworkImage} />
                ) : (
                  <Text style={s.artworkIcon}>◉</Text>
                )}
              </View>
            </View>
          </View>

          {/* Waveform oscillator */}
          <WaveformBars isPlaying={isPlaying} />

          <Text style={s.series}>{episode.series_title?.toUpperCase()}</Text>
          <Text style={s.title}>{episode.episode_title}</Text>
          <Text style={s.meta}>
            Épisode {episode.episode_number}
            {durationSec > 0 ? ` · ${Math.floor(durationSec / 60)} min` : ''}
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
                ? <Text style={[s.timeText, { color: colors.gold2 }]}>limite 2:00</Text>
                : <Text style={s.timeText}>{durationSec > 0 ? formatTime(durationSec) : '--:--'}</Text>
              }
            </View>
          </View>

          {/* Contrôles */}
          <View style={s.controls}>
            <TouchableOpacity style={s.skipBtn} onPress={() => { Haptics.selectionAsync(); player.skipBack() }} activeOpacity={0.7}>
              <Text style={s.skipIcon}>⟵</Text>
              <Text style={s.skipLabel}>15s</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.playBtn} onPress={handlePlayPause} activeOpacity={0.8}>
              {player.loading && isCurrentTrack
                ? <ActivityIndicator color="#0A0A0A" size="small" />
                : <Text style={s.playIcon}>{isPlaying ? '❙❙' : '▶'}</Text>
              }
            </TouchableOpacity>

            <TouchableOpacity style={s.skipBtn} onPress={() => { Haptics.selectionAsync(); player.skipForward() }} activeOpacity={0.7}>
              <Text style={s.skipIcon}>⟶</Text>
              <Text style={s.skipLabel}>30s</Text>
            </TouchableOpacity>
          </View>

          {/* Sélecteur vitesse */}
          <View style={s.rateRow}>
            {RATES.map(r => (
              <TouchableOpacity
                key={r}
                style={[s.rateBtn, player.playbackRate === r && s.rateBtnActive]}
                onPress={() => { Haptics.selectionAsync(); player.setRate(r) }}
              >
                <Text style={[s.rateText, player.playbackRate === r && s.rateTextActive]}>{r}×</Text>
              </TouchableOpacity>
            ))}
          </View>

          {player.error && isCurrentTrack && (
            <View style={s.errorBanner}>
              <Text style={s.errorText}>⚠ {player.error}</Text>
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
                {downloaded ? '✓ Disponible hors ligne — appuyer pour libérer' : '↓ Sauvegarder hors ligne'}
              </Text>
            )}
          </TouchableOpacity>}

          {episode.description ? (
            <View style={s.desc}>
              <Text style={s.descLabel}>À PROPOS</Text>
              <Text style={s.descText}>{episode.description}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Overlay de déblocage P2P */}
        {showUnlockOverlay && (
          <View style={s.overlay}>
            <View style={s.overlayCard}>
              <Text style={s.overlayIcon}>🔒</Text>
              <Text style={s.overlayTitle}>Extrait terminé</Text>
              <Text style={s.overlayBody}>
                Cet épisode complet est accessible aux membres avec un score de contribution P2P de{' '}
                <Text style={{ color: colors.gold2, fontWeight: '700' }}>{requiredContrib}%</Text>.
              </Text>

              <View style={s.overlayProgressWrap}>
                <View style={s.overlayProgressRow}>
                  <Text style={s.overlayProgressLabel}>TON SCORE</Text>
                  <Text style={s.overlayProgressValue}>{myScore}% / {requiredContrib}%</Text>
                </View>
                <View style={s.overlayBar}>
                  <View style={[s.overlayBarFill, { width: `${Math.min(100, (myScore / Math.max(1, requiredContrib)) * 100)}%` as any }]} />
                  <View style={[s.overlayBarTarget, { left: '100%' }]} />
                </View>
              </View>

              {unlockHint ? <Text style={s.overlayHint}>{unlockHint}</Text> : null}

              <TouchableOpacity
                style={s.overlayCtaBtn}
                onPress={() => { setShowUnlockOverlay(false); router.back(); router.push('/(tabs)/ai' as any) }}
                activeOpacity={0.85}
              >
                <Text style={s.overlayCtaText}>⚡ Contribuer au réseau</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={s.overlaySecondaryBtn}
                onPress={() => { setShowUnlockOverlay(false); router.back() }}
              >
                <Text style={s.overlaySecondaryText}>← Retour aux podcasts</Text>
              </TouchableOpacity>
            </View>
          </View>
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
  offlineBadge: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: '#4ADE80' },
  favBtn: { padding: 4 },
  favIcon: { fontSize: 22, color: colors.dim },
  favIconActive: { color: '#FF6B8A' },
  scroll: { paddingHorizontal: 28, paddingBottom: 60, alignItems: 'center' },
  artworkWrap: { marginTop: 28, marginBottom: 0, width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  artwork: { width: 200, height: 200, borderRadius: 100, backgroundColor: colors.bg2, borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)', alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' },
  artworkPlaying: { borderColor: 'rgba(196,150,58,0.6)', shadowColor: colors.gold, shadowOpacity: 0.3, shadowRadius: 16, elevation: 10 },
  artworkRing1: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 1, borderColor: 'rgba(196,150,58,0.15)' },
  artworkRing2: { position: 'absolute', width: 110, height: 110, borderRadius: 55, borderWidth: 1, borderColor: 'rgba(196,150,58,0.22)' },
  artworkCore: { width: 80, height: 80, borderRadius: 40, overflow: 'hidden', backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', alignItems: 'center', justifyContent: 'center' },
  artworkImage: { width: 200, height: 200, position: 'absolute', top: -60, left: -60 },
  artworkIcon: { fontSize: 28, color: colors.gold },
  series: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.gold2, marginBottom: 10, marginTop: 8, textAlign: 'center' },
  title: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center', marginBottom: 6, lineHeight: 28 },
  meta: { fontSize: 12, color: colors.dim, marginBottom: 28, textAlign: 'center' },
  notFound: { color: colors.muted, textAlign: 'center', marginTop: 60, fontSize: 14 },
  progressContainer: { width: '100%', marginBottom: 28, paddingVertical: 14 },
  progressTrack: { height: 4, backgroundColor: colors.border, borderRadius: 2, position: 'relative' },
  progressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  progressThumb: { position: 'absolute', top: -6, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.gold, marginLeft: -8 },
  progressTimes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  timeText: { fontSize: 11, color: colors.dim, fontFamily: 'Courier New' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 36, marginBottom: 20 },
  skipBtn: { alignItems: 'center', gap: 3, paddingHorizontal: 8 },
  skipIcon: { fontSize: 22, color: colors.muted },
  skipLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 1, color: colors.muted },
  playBtn: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  playIcon: { color: '#0A0A0A', fontSize: 22, fontWeight: '900' },
  rateRow: { flexDirection: 'row', gap: 8, marginBottom: 28 },
  rateBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 100, borderWidth: 1, borderColor: colors.border },
  rateBtnActive: { borderColor: colors.gold, backgroundColor: 'rgba(196,150,58,0.1)' },
  rateText: { fontFamily: 'Courier New', fontSize: 11, color: colors.muted },
  rateTextActive: { color: colors.gold2 },
  errorBanner: { borderWidth: 1, borderColor: 'rgba(255,80,80,0.3)', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 16, backgroundColor: 'rgba(255,80,80,0.05)', width: '100%' },
  errorText: { fontSize: 12, color: colors.error, textAlign: 'center' as const },
  downloadBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 14, marginBottom: 28, width: '100%', alignItems: 'center' },
  downloadBtnDone: { borderColor: 'rgba(74,222,128,0.3)', backgroundColor: 'rgba(74,222,128,0.06)' },
  downloadBtnActive: { borderColor: 'rgba(196,150,58,0.3)', backgroundColor: 'rgba(196,150,58,0.06)' },
  downloadProgress: { width: '100%', gap: 8 },
  downloadProgressTrack: { height: 3, backgroundColor: colors.border, borderRadius: 2, overflow: 'hidden', width: '100%' },
  downloadProgressFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 2 },
  downloadText: { fontFamily: 'Courier New', fontSize: 10, letterSpacing: 1, color: colors.muted, textAlign: 'center' as const },
  downloadTextDone: { color: '#4ADE80' },
  desc: { width: '100%' },
  descLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.muted, marginBottom: 12 },
  descText: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  previewBadge: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.3)', borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4 },
  previewBadgeText: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 1, color: colors.gold2 },
  previewMarker: { position: 'absolute', top: -5, width: 2, height: 14, backgroundColor: colors.gold, borderRadius: 1 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,10,10,0.92)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  overlayCard: { backgroundColor: colors.bg1, borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', borderRadius: 24, padding: 28, width: '100%', alignItems: 'center', gap: 14 },
  overlayIcon: { fontSize: 40 },
  overlayTitle: { fontSize: 22, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center' },
  overlayBody: { fontSize: 14, color: colors.dim, textAlign: 'center', lineHeight: 21 },
  overlayProgressWrap: { width: '100%', gap: 8 },
  overlayProgressRow: { flexDirection: 'row', justifyContent: 'space-between' },
  overlayProgressLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.muted },
  overlayProgressValue: { fontFamily: 'Courier New', fontSize: 9, color: colors.gold2 },
  overlayBar: { height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden', position: 'relative' },
  overlayBarFill: { height: '100%', backgroundColor: colors.gold, borderRadius: 3 },
  overlayBarTarget: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.fg },
  overlayHint: { fontSize: 12, color: colors.muted, textAlign: 'center', fontStyle: 'italic', lineHeight: 18 },
  overlayCtaBtn: { backgroundColor: colors.gold, borderRadius: 14, paddingVertical: 16, paddingHorizontal: 28, width: '100%', alignItems: 'center' },
  overlayCtaText: { fontSize: 15, fontWeight: '800', color: '#0A0A0A', letterSpacing: -0.3 },
  overlaySecondaryBtn: { paddingVertical: 8 },
  overlaySecondaryText: { fontSize: 13, color: colors.dim },
})
