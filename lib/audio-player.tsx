import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react'

// Safe import — if expo-audio native module isn't linked, fall back to no-op
let useExpoPlayer: any = null
let useAudioPlayerStatus: any = null
let setAudioModeAsync: any = null
try {
  const expoAudio = require('expo-audio')
  useExpoPlayer = expoAudio.useAudioPlayer
  useAudioPlayerStatus = expoAudio.useAudioPlayerStatus
  setAudioModeAsync = expoAudio.setAudioModeAsync
} catch {}

export type Track = {
  id: string
  title: string
  series: string
  uri: string
  durationSec?: number
}

type PlayerCtx = {
  track: Track | null
  playing: boolean
  positionSec: number
  durationSec: number
  loading: boolean
  error: string | null
  playbackRate: number
  play: (track: Track) => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  seekTo: (sec: number) => Promise<void>
  skipBack: () => Promise<void>
  skipForward: () => Promise<void>
  setRate: (rate: number) => Promise<void>
}

const NOOP = async () => {}

const PlayerContext = createContext<PlayerCtx>({
  track: null, playing: false, positionSec: 0, durationSec: 0,
  loading: false, error: null, playbackRate: 1,
  play: NOOP, pause: NOOP, resume: NOOP,
  seekTo: NOOP, skipBack: NOOP, skipForward: NOOP, setRate: NOOP,
})

// ── Native implementation (expo-audio available) ──────────────────────────────

function NativeAudioProvider({ children }: { children: ReactNode }) {
  const [track, setTrack] = useState<Track | null>(null)
  const [playbackRate, setPlaybackRateState] = useState(1)
  const [error, setError] = useState<string | null>(null)

  const player = useExpoPlayer(null)
  const status = useAudioPlayerStatus(player)

  // Lecture en ARRIÈRE-PLAN : sans ceci l'audio se coupe dès que l'app passe en
  // fond ou est fermée. Configure le mode audio une fois au montage (Android a
  // déjà FOREGROUND_SERVICE_MEDIA_PLAYBACK ; iOS a UIBackgroundModes=audio).
  useEffect(() => {
    if (!setAudioModeAsync) return
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {})
  }, [])

  const play = useCallback(async (newTrack: Track) => {
    setError(null)
    setTrack(newTrack)
    try {
      player.replace({ uri: newTrack.uri })
      player.play()
    } catch {
      setError('Impossible de lire cet épisode.')
    }
  }, [player])

  const pause = useCallback(async () => { try { player.pause() } catch {} }, [player])
  const resume = useCallback(async () => { try { player.play() } catch {} }, [player])

  const seekTo = useCallback(async (sec: number) => {
    try { player.seekTo(sec) } catch {}
  }, [player])

  const skipBack = useCallback(async () => {
    try { player.seekTo(Math.max(0, (status.currentTime ?? 0) - 15)) } catch {}
  }, [player, status.currentTime])

  const skipForward = useCallback(async () => {
    try { player.seekTo((status.currentTime ?? 0) + 30) } catch {}
  }, [player, status.currentTime])

  const setRate = useCallback(async (rate: number) => {
    try {
      player.playbackRate = rate
      setPlaybackRateState(rate)
    } catch {}
  }, [player])

  useEffect(() => {
    // Fin de lecture. Avant : setTrack(t => t) = no-op → le MiniPlayer restait FIGÉ
    // sur la position finale (barre pleine, bouton ▶ qui ne relançait rien de propre).
    // On ramène la tête de lecture à 0 et on met en pause : la barre se réinitialise
    // et l'épisode redevient rejouable d'un tap, sans rester bloqué à la fin.
    if (status.didJustFinish) {
      try { player.seekTo(0) } catch {}
      try { player.pause() } catch {}
    }
  }, [status.didJustFinish])

  return (
    <PlayerContext.Provider value={{
      track,
      playing: status.playing ?? false,
      positionSec: status.currentTime ?? 0,
      durationSec: status.duration ?? track?.durationSec ?? 0,
      loading: track !== null && !(status.isLoaded ?? false),
      error,
      playbackRate,
      play, pause, resume, seekTo, skipBack, skipForward, setRate,
    }}>
      {children}
    </PlayerContext.Provider>
  )
}

// ── Stub implementation (expo-audio not available) ────────────────────────────

function StubAudioProvider({ children }: { children: ReactNode }) {
  const [track, setTrack] = useState<Track | null>(null)
  const play = useCallback(async (t: Track) => setTrack(t), [])
  return (
    <PlayerContext.Provider value={{
      track, playing: false, positionSec: 0, durationSec: 0,
      loading: false, error: null, playbackRate: 1,
      play, pause: NOOP, resume: NOOP,
      seekTo: NOOP, skipBack: NOOP, skipForward: NOOP, setRate: NOOP,
    }}>
      {children}
    </PlayerContext.Provider>
  )
}

// ── Public export — picks the right implementation at runtime ─────────────────

export function AudioPlayerProvider({ children }: { children: ReactNode }) {
  if (!useExpoPlayer || !useAudioPlayerStatus) {
    return <StubAudioProvider>{children}</StubAudioProvider>
  }
  return <NativeAudioProvider>{children}</NativeAudioProvider>
}

export function useAudioPlayer() {
  return useContext(PlayerContext)
}

export function formatTime(sec: number): string {
  if (!sec || isNaN(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}
