import { Component, ReactNode } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useLang } from '../lib/LanguageContext'
import { palette, sp, radius, fontSize, fontFamily } from '../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Props = { children: ReactNode; fallback?: ReactNode }
type State = { hasError: boolean; error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  reset = () => this.setState({ hasError: false, error: null })

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <ErrorBoundaryFallback error={this.state.error} onReset={this.reset} />
      )
    }
    return this.props.children
  }
}

function ErrorBoundaryFallback({ error, onReset }: { error: Error | null; onReset: () => void }) {
  const { t } = useLang()
  return (
    <View style={s.root}>
      {/* Decorative rings */}
      <View style={s.ringOuter} />
      <View style={s.ringInner} />

      <View style={s.iconWrap}>
        <Text style={s.icon}>⚠</Text>
      </View>

      <View style={s.dashRow}>
        {[0, 1, 2].map(i => <View key={i} style={[s.dash, { opacity: 0.3 + i * 0.2 }]} />)}
      </View>

      <Text style={s.title}>{t.ebTitle}</Text>
      <Text style={s.message}>{error?.message ?? t.ebUnexpected}</Text>

      <TouchableOpacity style={s.btn} onPress={onReset} activeOpacity={0.8}>
        <Text style={s.btnText}>↻ {t.retry}</Text>
      </TouchableOpacity>

      <Text style={s.hint}>{t.ebHint}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 14 },

  ringOuter: { position: 'absolute', width: 260, height: 260, borderRadius: 130, borderWidth: 1, borderColor: 'rgba(255,80,80,0.07)' },
  ringInner: { position: 'absolute', width: 170, height: 170, borderRadius: 85, borderWidth: 1, borderColor: 'rgba(255,80,80,0.12)' },

  iconWrap: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: 'rgba(255,80,80,0.08)',
    borderWidth: 1, borderColor: 'rgba(255,80,80,0.2)',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 6,
  },
  icon: { fontSize: 32, color: colors.error },

  dashRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  dash: { width: 20, height: 2, borderRadius: 1, backgroundColor: colors.error },

  title: { fontSize: 20, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center' },
  message: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19, maxWidth: 280 },

  btn: {
    borderWidth: 1, borderColor: 'rgba(255,80,80,0.3)',
    backgroundColor: 'rgba(255,80,80,0.06)',
    borderRadius: 100, paddingHorizontal: 28, paddingVertical: 13, marginTop: 6,
  },
  btnText: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 1.5, color: colors.error },

  hint: { fontSize: 11, color: colors.dim, textAlign: 'center', marginTop: 4, fontFamily: 'Courier New', letterSpacing: 0.3 },
})
