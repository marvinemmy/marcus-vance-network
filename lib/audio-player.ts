// Metro resolves .ts before .tsx for bare imports — this file re-routes to the
// context-based implementation so AudioPlayerProvider provides shared state
// and MiniPlayer can read the currently playing track.
export { AudioPlayerProvider, useAudioPlayer, formatTime } from './audio-player.tsx'
export type { Track } from './audio-player.tsx'
