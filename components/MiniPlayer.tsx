import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useAudioPlayer, formatTime } from '../lib/audio-player'
import { palette, fontSize, fontFamily } from '../lib/design'
import Icon from '../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

export default function MiniPlayer() {
  const { track, playing, positionSec, durationSec, pause, resume } = useAudioPlayer()

  if (!track) return null

  const progress = durationSec > 0 ? positionSec / durationSec : 0

  async function handlePlayPause() {
    try {
      await Haptics.selectionAsync()
      playing ? await pause() : await resume()
    } catch {}
  }

  return (
    <TouchableOpacity
      style={s.root}
      onPress={() => router.push({ pathname: '/podcast/[id]', params: { id: track.id } })}
      activeOpacity={0.9}
    >
      <View style={[s.progressBar, { width: `${progress * 100}%` as any }]} />
      <View style={s.inner}>
        <View style={s.info}>
          <Text style={s.series} numberOfLines={1}>{track.series?.toUpperCase() ?? ''}</Text>
          <Text style={s.title} numberOfLines={1}>{track.title ?? ''}</Text>
        </View>
        <Text style={s.time}>{formatTime(positionSec)}</Text>
        <TouchableOpacity
          style={s.btn}
          onPress={handlePlayPause}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Lecture'}
        >
          <Icon name={playing ? 'pause' : 'play'} size={15} color="#0A0A0A" />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  )
}

const s = StyleSheet.create({
  root: { backgroundColor: colors.bg1, borderTopWidth: 1, borderTopColor: colors.border, position: 'relative', overflow: 'hidden' },
  progressBar: { position: 'absolute', top: 0, left: 0, height: 2, backgroundColor: colors.gold },
  inner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  info: { flex: 1 },
  series: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 2, color: colors.gold2, marginBottom: 2 },
  title: { fontSize: 13, fontWeight: '700', color: colors.fg },
  time: { fontSize: 11, color: colors.muted, fontFamily: 'Courier New' },
  btn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  btnIcon: { color: '#0A0A0A', fontSize: 12, fontWeight: '900' },
})
