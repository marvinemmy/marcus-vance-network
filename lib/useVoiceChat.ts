/**
 * useVoiceChat.ts — Conversation vocale temps réel avec Élise.
 *
 * Pipeline :
 *   1. Enregistrement audio (expo-audio → WAV)
 *   2. Envoi binaire sur WebSocket /ws/voice
 *   3. Réception transcript (JSON) + tokens LLM (JSON) + MP3 chunks (binary)
 *   4. Lecture MP3 via expo-audio
 *
 * Utilisation :
 *   const { state, transcript, response, startRecording, stopAndSend, cancel } = useVoiceChat()
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAudioRecorder, useAudioPlayer, RecordingPresets, AudioModule } from 'expo-audio'
import * as FileSystem from 'expo-file-system/legacy'

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? 'https://api.marcusvance.com').trim()
const WS_VOICE = API_BASE
  .replace(/^https:\/\//, 'wss://')
  .replace(/^http:\/\//, 'ws://')
  + '/ws/voice'

export type VoiceState = 'idle' | 'recording' | 'sending' | 'processing' | 'playing' | 'error'

export type VoiceChatResult = {
  state:          VoiceState
  transcript:     string
  response:       string
  streamTokens:   string     // tokens LLM en cours d'arrivée
  error:          string | null
  startRecording: () => Promise<void>
  stopAndSend:    (lang?: string) => Promise<void>
  cancel:         () => void
}

export function useVoiceChat(jwtToken?: string | null): VoiceChatResult {
  const [state,        setState]        = useState<VoiceState>('idle')
  const [transcript,   setTranscript]   = useState('')
  const [response,     setResponse]     = useState('')
  const [streamTokens, setStreamTokens] = useState('')
  const [error,        setError]        = useState<string | null>(null)

  const wsRef        = useRef<WebSocket | null>(null)
  const mp3BufRef    = useRef<number[][]>([])  // tableaux de bytes MP3
  const mp3UriRef    = useRef<string | null>(null)

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const player   = useAudioPlayer(mp3UriRef.current ?? '')

  // ── Nettoyage ────────────────────────────────────────────────────────────────

  const _closeWs = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
      wsRef.current = null
    }
  }, [])

  useEffect(() => () => { _closeWs() }, [_closeWs])

  // ── Enregistrement ───────────────────────────────────────────────────────────

  const startRecording = useCallback(async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync()
      if (!perm.granted) {
        setError('Microphone requis')
        setState('error')
        return
      }
      setTranscript('')
      setResponse('')
      setStreamTokens('')
      setError(null)
      await recorder.prepareToRecordAsync()
      recorder.record()
      setState('recording')
    } catch (e: any) {
      setError(e?.message ?? 'Erreur microphone')
      setState('error')
    }
  }, [recorder])

  // ── Envoi + traitement ───────────────────────────────────────────────────────

  const stopAndSend = useCallback(async (lang = 'fr') => {
    if (state !== 'recording') return
    setState('sending')

    try {
      // Arrêter l'enregistrement
      await recorder.stop()
      const uri = recorder.uri
      if (!uri) { setState('error'); setError('Aucun audio'); return }

      // Lire le fichier audio en base64
      const b64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      })

      // Convertir base64 → Uint8Array
      const binary = Uint8Array.from(atob(b64), c => c.charCodeAt(0))

      // Nettoyer le fichier temporaire
      FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {})

      // Connecter WebSocket. Le token part dans le message `start`, PAS dans
      // l'URL (une query-string fuit le JWT dans les logs du reverse-proxy).
      _closeWs()
      const ws = new WebSocket(WS_VOICE)
      wsRef.current = ws
      mp3BufRef.current = []

      setState('processing')

      ws.onopen = () => {
        // Protocole : start → audio bytes → end
        ws.send(JSON.stringify({ type: 'start', lang, ...(jwtToken ? { token: jwtToken } : {}) }))
        ws.send(binary.buffer as ArrayBuffer)
        ws.send(JSON.stringify({ type: 'end' }))
      }

      ws.onmessage = async (evt) => {
        if (typeof evt.data === 'string') {
          // Événement JSON
          try {
            const msg = JSON.parse(evt.data)
            if (msg.type === 'transcript') {
              setTranscript(msg.text ?? '')
            } else if (msg.type === 'token') {
              setStreamTokens(t => t + (msg.text ?? ''))
            } else if (msg.type === 'response_text') {
              setResponse(msg.text ?? '')
            } else if (msg.type === 'audio_end') {
              setResponse(r => r || msg.full_text || '')
              setStreamTokens('')
              // Assembler les chunks MP3 et jouer
              await _playCollectedMp3()
            } else if (msg.type === 'error') {
              setError(msg.message ?? 'Erreur serveur')
              setState('error')
            }
          } catch { /* ignore */ }
        } else if (evt.data instanceof ArrayBuffer) {
          // Chunk MP3 binaire
          mp3BufRef.current.push(Array.from(new Uint8Array(evt.data)))
        } else if (evt.data instanceof Blob) {
          const ab = await (evt.data as Blob).arrayBuffer()
          mp3BufRef.current.push(Array.from(new Uint8Array(ab)))
        }
      }

      ws.onerror = () => {
        setError('Connexion perdue')
        setState('error')
      }

      ws.onclose = () => {
        wsRef.current = null
        if (state !== 'playing') setState('idle')
      }

    } catch (e: any) {
      setError(e?.message ?? 'Erreur envoi')
      setState('error')
    }
  }, [state, recorder, jwtToken, _closeWs])

  // ── Lecture MP3 assemblé ─────────────────────────────────────────────────────

  const _playCollectedMp3 = useCallback(async () => {
    const chunks = mp3BufRef.current
    if (!chunks.length) { setState('idle'); return }

    setState('playing')
    try {
      // Assembler tous les chunks en un fichier MP3 unique
      const allBytes = new Uint8Array(chunks.reduce((acc, c) => acc + c.length, 0))
      let offset = 0
      for (const chunk of chunks) {
        allBytes.set(chunk, offset)
        offset += chunk.length
      }

      let binary = ''
      for (let i = 0; i < allBytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, allBytes.subarray(i, i + 0x8000) as unknown as number[])
      }
      const b64 = btoa(binary)
      const tmpUri = FileSystem.cacheDirectory + `elise_voice_${Date.now()}.mp3`
      await FileSystem.writeAsStringAsync(tmpUri, b64, {
        encoding: FileSystem.EncodingType.Base64,
      })

      mp3UriRef.current = tmpUri
      player.replace({ uri: tmpUri })
      player.play()

      // Attendre fin de lecture (simple estimation : durée ≈ taille / 16000 octets/s)
      const durationMs = Math.max(1000, (allBytes.length / 16000) * 1000)
      await new Promise(r => setTimeout(r, durationMs + 500))

      FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => {})
      mp3UriRef.current = null
    } catch { /* ignore */ }
    setState('idle')
    _closeWs()
  }, [player, _closeWs])

  // ── Annulation ───────────────────────────────────────────────────────────────

  const cancel = useCallback(() => {
    try {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'cancel' }))
      }
    } catch { /* ignore */ }
    _closeWs()
    player.pause()
    setState('idle')
    setStreamTokens('')
  }, [_closeWs, player])

  return { state, transcript, response, streamTokens, error, startRecording, stopAndSend, cancel }
}
