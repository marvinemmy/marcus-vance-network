import { useState } from 'react'
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView, Pressable } from 'react-native'
import { useLang } from '../lib/LanguageContext'
import { SUPPORTED_LANGS, LANG_FLAGS, LANG_LABELS, type Lang } from '../lib/i18n'
import { palette, fontSize } from '../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, fg2: palette.fg2, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Props = {
  compact?: boolean
}

export default function LanguageSwitcher({ compact = false }: Props) {
  const { lang, setLang, t } = useLang()
  const [open, setOpen] = useState(false)

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={[s.trigger, compact && s.triggerCompact]}
        activeOpacity={0.75}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Text style={s.flag}>{LANG_FLAGS[lang]}</Text>
        {!compact && (
          <>
            <Text style={s.label}>{LANG_LABELS[lang]}</Text>
            <Text style={s.chevron}>›</Text>
          </>
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)}>
          <View style={s.sheet}>
            <Text style={s.title}>{LANG_FLAGS[lang]} {t.langTitle}</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {SUPPORTED_LANGS.map((l: Lang) => (
                <TouchableOpacity
                  key={l}
                  style={[s.option, lang === l && s.optionActive]}
                  onPress={() => { setLang(l); setOpen(false) }}
                  activeOpacity={0.75}
                >
                  <Text style={s.optionFlag}>{LANG_FLAGS[l]}</Text>
                  <Text style={[s.optionLabel, lang === l && s.optionLabelActive]}>{LANG_LABELS[l]}</Text>
                  {lang === l && <Text style={s.check}>✓</Text>}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  )
}

const s = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  triggerCompact: { paddingHorizontal: 8, paddingVertical: 5 },
  flag: { fontSize: 16 },
  label: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  chevron: { color: colors.dim, fontSize: 14, marginLeft: -2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 20,
    paddingBottom: 40,
    paddingHorizontal: 20,
    maxHeight: '60%',
  },
  title: { color: colors.muted, fontSize: 11, fontWeight: '600', letterSpacing: 2, marginBottom: 16, textAlign: 'center' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 2,
  },
  optionActive: { backgroundColor: 'rgba(196,150,58,0.12)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)' },
  optionFlag: { fontSize: 22 },
  optionLabel: { flex: 1, color: colors.fg2, fontSize: 15, fontWeight: '500' },
  optionLabelActive: { color: colors.gold, fontWeight: '700' },
  check: { color: colors.gold, fontSize: 16, fontWeight: '700' },
})
