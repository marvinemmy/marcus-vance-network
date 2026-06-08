import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react'
import { useAudioPlayer as useExpoPlayer, useAudioPlayerStatus } from 'expo-audio'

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

const PlayerContext = createContext<PlayerCtx>({
  track: null, playing: false, positionSec: 0, durationSec: 0,
  loading: false, error: null, playbackRate: 1,
  play: async () => {}, pause: async () => {}, resume: async () => {},
  seekTo: async () => {}, skipBack: async () => {}, skipForward: async () => {},
  setRate: async () => {},
})

export function AudioPlayerProvider({ children }: { children: ReactNode }) {
  const [track, setTrack] = useState<Track | null>(null)
  const [playbackRate, setPlaybackRateState] = useState(1)
  const [error, setError] = useState<string | null>(null)

  const player = useExpoPlayer(null)
  const status = useAudioPlayerStatus(player)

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
    if (status.didJustFinish) setTrack(t => t)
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

export function useAudioPlayer() {
  return useContext(PlayerContext)
}

export function formatTime(sec: number): string {
  if (!sec || isNaN(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}
