import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useLang } from './LanguageContext'
import { palette, sp, radius, fontSize, fontFamily } from './design'
import type { P2PConsentState } from './useP2PConsent'

const c = {
  bg:   palette.bg,
  bg1:  palette.surface1,
  fg:   palette.fg,
  muted: palette.muted,
  dim:  palette.dim,
  gold: palette.brand,
  gold2: palette.brandLight,
  border: palette.border,
}

type Props = {
  visible: boolean
  onAccept: () => void
  onDecline: () => void
}

export function P2PConsentModal({ visible, onAccept, onDecline }: Props) {
  const { t } = useLang()
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={s.overlay}>
        <View style={s.card}>
          <Text style={s.emoji}>◈</Text>
          <Text style={s.title}>{t.p2pConsentTitle}</Text>
          <Text style={s.body}>{t.p2pConsentBody}</Text>

          <View style={s.bullets}>
            {[t.p2pConsentBullet1, t.p2pConsentBullet2, t.p2pConsentBullet3].map((b, i) => (
              <View key={i} style={s.bullet}>
                <Text style={s.bulletDot}>·</Text>
                <Text style={s.bulletText}>{b}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={s.btnPrimary} onPress={onAccept} activeOpacity={0.85}>
            <Text style={s.btnPrimaryText}>{t.p2pConsentAccept}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btnSecondary} onPress={onDecline} activeOpacity={0.7}>
            <Text style={s.btnSecondaryText}>{t.p2pConsentDecline}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  overlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end', padding: sp[4],
  },
  card: {
    backgroundColor: c.bg1, borderRadius: radius.xl,
    padding: sp[6], gap: sp[3],
    borderWidth: 1, borderColor: c.border,
  },
  emoji: { fontSize: 32, color: c.gold2, textAlign: 'center', marginBottom: sp[1] },
  title: {
    fontSize: fontSize.xl, fontWeight: '800', color: c.fg,
    textAlign: 'center', letterSpacing: -0.5,
  },
  body: { fontSize: fontSize.sm, color: c.muted, lineHeight: 20, textAlign: 'center' },
  bullets: { gap: sp[1], marginVertical: sp[1] },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: sp[2] },
  bulletDot: { color: c.gold2, fontSize: fontSize.base, lineHeight: 20, width: 12 },
  bulletText: { flex: 1, fontSize: fontSize.sm, color: c.muted, lineHeight: 20 },
  btnPrimary: {
    backgroundColor: c.gold, borderRadius: radius.full,
    paddingVertical: sp[4], alignItems: 'center', marginTop: sp[2],
  },
  btnPrimaryText: { color: '#0A0A0A', fontSize: fontSize.base, fontWeight: '900' },
  btnSecondary: {
    alignItems: 'center', paddingVertical: sp[2],
  },
  btnSecondaryText: { color: c.dim, fontSize: fontSize.sm },
})
