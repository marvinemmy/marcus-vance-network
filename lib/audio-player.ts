import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAudioPlayer as _useExpoPlayer } from 'expo-audio'

// Thin wrapper — no shared state needed since player is per-screen
export function AudioPlayerProvider({ children }: { children: ReactNode }): ReactNode {
  return children
}

export type Track = {
  id: string
  title: string
  series: string
  uri: string
  durationSec?: number
}

export function useAudioPlayer() {
  const expoPlayer = _useExpoPlayer(undefined, 250)
  const [track, setTrack] = useState<Track | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (track && expoPlayer.isLoaded) setLoading(false)
  }, [expoPlayer.isLoaded, track])

  const play = useCallback(async (newTrack: Track) => {
    setLoading(true)
    setError(null)
    setTrack(newTrack)
    try {
      expoPlayer.replace({ uri: newTrack.uri })
      expoPlayer.play()
    } catch {
      setError('Impossible de lire cet épisode.')
      setLoading(false)
    }
  }, [expoPlayer])

  const pause = useCallback(async () => {
    try { expoPlayer.pause() } catch {}
  }, [expoPlayer])

  const resume = useCallback(async () => {
    try { expoPlayer.play() } catch {}
  }, [expoPlayer])

  const seekTo = useCallback((sec: number) => {
    try { expoPlayer.seekTo(sec) } catch {}
  }, [expoPlayer])

  const skipBack = useCallback(() => {
    try { expoPlayer.seekTo(Math.max(0, expoPlayer.currentTime - 15)) } catch {}
  }, [expoPlayer])

  const skipForward = useCallback(() => {
    try { expoPlayer.seekTo(Math.min(expoPlayer.duration || 9999, expoPlayer.currentTime + 30)) } catch {}
  }, [expoPlayer])

  const setRate = useCallback((rate: number) => {
    try { expoPlayer.setPlaybackRate(rate) } catch {}
  }, [expoPlayer])

  return {
    track,
    playing: expoPlayer.playing,
    loading: loading && !expoPlayer.isLoaded,
    positionSec: expoPlayer.currentTime ?? 0,
    durationSec: expoPlayer.duration || (track?.durationSec ?? 0),
    playbackRate: expoPlayer.playbackRate ?? 1,
    error,
    play,
    pause,
    resume,
    seekTo,
    skipBack,
    skipForward,
    setRate,
  }
}

export function formatTime(sec: number): string {
  if (!sec || isNaN(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}
