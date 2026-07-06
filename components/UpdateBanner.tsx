/**
 * UpdateBanner — bandeau de mise à jour hors-store.
 *
 * Au montage, interroge best-effort `/api/app-version`, compare le
 * `latest_version_code` distant au versionCode LOCAL (expo-constants). Si une
 * MAJ est dispo, affiche un bandeau non-bloquant ; si la MAJ est obligatoire et
 * que la version locale est sous `min_version_code`, le bandeau devient
 * insistant. Toute la logique est en try/catch — ne plante jamais l'app.
 *
 * Textes via i18n (useLang) — clés update* dans i18n.ts.
 */
import { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../lib/api-client'
import { colors } from '../lib/theme'
import { useLang } from '../lib/LanguageContext'

const FALLBACK_INSTALL_URL = 'https://www.marcusvance.com/join/android'

type VersionInfo = {
  min_version_code?: number
  latest_version_code?: number
  latest_version_name?: string
  apk_url?: string
  mandatory?: boolean
}

function localVersionCode(): number {
  try {
    const Constants = require('expo-constants').default
    const android = Constants?.expoConfig?.android ?? Constants?.manifest?.android
    const vc =
      android?.versionCode ??
      Constants?.expoConfig?.versionCode ??
      Constants?.manifest?.versionCode
    const n = Number(vc)
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

export default function UpdateBanner() {
  const { t } = useLang()
  const insets = useSafeAreaInsets()
  const [info, setInfo] = useState<VersionInfo | null>(null)
  const [insistent, setInsistent] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const data: VersionInfo = await api('/api/app-version')
        if (!alive || !data) return
        const local = localVersionCode()
        const latest = Number(data.latest_version_code ?? 0)
        const min = Number(data.min_version_code ?? 0)
        // Pas de versionCode local lisible (ex. Expo Go) → ne rien afficher.
        if (!local) return
        if (latest > local) {
          setInfo(data)
          setInsistent(Boolean(data.mandatory) && local < min)
        }
      } catch {
        // best-effort : on n'affiche rien en cas d'échec réseau.
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  if (!info || (dismissed && !insistent)) return null

  const openInstall = () => {
    try {
      const url = (info.apk_url && info.apk_url.trim()) || FALLBACK_INSTALL_URL
      Linking.openURL(url).catch(() => {})
    } catch {}
  }

  return (
    <View
      style={[
        styles.wrap,
        { paddingTop: insets.top + 8 },
        insistent && styles.wrapInsistent,
      ]}
    >
      <View style={styles.row}>
        <View style={styles.textCol}>
          <Text style={styles.title}>
            {insistent ? t.updateRequiredTitle : t.updateAvailableTitle}
          </Text>
          <Text style={styles.sub} numberOfLines={2}>
            {insistent
              ? t.updateRequiredBody
              : t.updateAvailableBody.replace(
                  '{{version}}',
                  info.latest_version_name ? ` (${info.latest_version_name})` : ''
                )}
          </Text>
        </View>
        <TouchableOpacity style={styles.cta} onPress={openInstall} activeOpacity={0.8}>
          <Text style={styles.ctaText}>{t.updateInstallBtn}</Text>
        </TouchableOpacity>
        {!insistent && (
          <TouchableOpacity
            style={styles.close}
            onPress={() => setDismissed(true)}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.closeText}>✕</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: colors.bg1 ?? '#0A0C10',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(196,150,58,0.35)',
  },
  wrapInsistent: {
    borderBottomColor: colors.gold ?? '#C4963A',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  textCol: { flex: 1 },
  title: {
    color: colors.gold ?? '#C4963A',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.3,
  },
  sub: {
    color: 'rgba(242,242,242,0.6)',
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  cta: {
    backgroundColor: colors.gold ?? '#C4963A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
  },
  ctaText: {
    color: '#050609',
    fontWeight: '800',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  close: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  closeText: {
    color: 'rgba(242,242,242,0.4)',
    fontSize: 14,
  },
})
