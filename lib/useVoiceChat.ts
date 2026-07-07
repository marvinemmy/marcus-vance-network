/**
 * useVoiceChat.ts — Stub désactivé (voix retirée de l'app Marcus).
 *
 * Le micro de « Marcus Intelligence » a été retiré : le chat vocal
 * n'appelle plus aucun backend vocal externe. Ce module ne conserve
 * qu'une surface d'API neutre (aucun réseau, aucun WebSocket, aucun
 * token) pour que les composants qui l'importent encore continuent de
 * compiler. Toute action est un no-op renvoyant l'état « idle ».
 *
 * NB : la conversation avec Marcus passe désormais uniquement par le
 * chat texte (POST /api/ai/chat).
 */

export type VoiceState = 'idle' | 'recording' | 'sending' | 'processing' | 'playing' | 'error'

export type VoiceChatResult = {
  state:          VoiceState
  transcript:     string
  response:       string
  streamTokens:   string
  error:          string | null
  startRecording: () => Promise<void>
  stopAndSend:    (lang?: string) => Promise<void>
  cancel:         () => void
}

const NOOP_ASYNC = async () => {}
const NOOP = () => {}

/**
 * Hook neutralisé : renvoie toujours l'état « idle » et des actions no-op.
 * Le paramètre est ignoré (aucun token n'est utilisé ni transmis).
 */
export function useVoiceChat(_jwtToken?: string | null): VoiceChatResult {
  return {
    state:          'idle',
    transcript:     '',
    response:       '',
    streamTokens:   '',
    error:          null,
    startRecording: NOOP_ASYNC,
    stopAndSend:    NOOP_ASYNC,
    cancel:         NOOP,
  }
}
