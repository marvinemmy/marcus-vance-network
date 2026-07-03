import { useState, useRef, useEffect } from 'react'
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ActivityIndicator, Animated, Linking,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import { db } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import { palette, fontSize, fontFamily } from '../../lib/design'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  success: palette.positive, error: palette.negative,
}

type Status = 'idle' | 'checking' | 'success' | 'error'

export default function LicenseKeyScreen() {
  const { t } = useLang()
  const [key, setKey] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [nodeId, setNodeId] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const pulseAnim = useRef(new Animated.Value(1)).current
  const glowAnim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 1200, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1200, useNativeDriver: true }),
      ])
    ).start()
  }, [pulseAnim])

  useEffect(() => {
    if (status === 'success') {
      Animated.timing(glowAnim, { toValue: 1, duration: 600, useNativeDriver: false }).start()
    }
  }, [status, glowAnim])

  function formatKey(raw: string) {
    const clean = raw.replace(/[^A-Z0-9]/gi, '').toUpperCase()
    const parts = []
    for (let i = 0; i < clean.length && i < 16; i += 4) {
      parts.push(clean.slice(i, i + 4))
    }
    return parts.join('-')
  }

  async function handleActivate() {
    const trimmed = key.trim().toUpperCase()
    if (!trimmed) { setErrorMsg(t.licErrEmpty); return }
    setStatus('checking')
    setErrorMsg('')

    try {
      const { data: { user } } = await db.auth.getUser()
      if (!user) throw new Error(t.licErrNotConnected)

      const { data: lic, error } = await db
        .from('license_keys')
        .select('id, max_activations, activations_count')
        .eq('key', trimmed)
        .single()

      if (error || !lic) throw new Error(t.licErrInvalid)
      if ((lic.activations_count ?? 0) >= (lic.max_activations ?? 1)) {
        throw new Error(t.licErrLimit)
      }

      const nid = `MV-${user.id.slice(0, 4).toUpperCase()}-${user.id.slice(4, 8).toUpperCase()}-NODE`

      // Le serveur (/api/license/activate) attend la VRAIE clé de licence dans
      // `key`, pas l'id interne. Le shim mappe `license_key_id` → `key`, donc on
      // y met la clé saisie (trimmed), pas `lic.id`.
      const { error: actErr } = await db.from('license_activations').insert({
        license_key_id: trimmed,
        user_id: user.id,
        node_id: nid,
        created_at: new Date().toISOString(),
      })
      if (actErr) throw new Error(actErr.message ?? t.licErrActivationFailed)

      const { error: profErr } = await db.from('profiles').upsert({
        id: user.id,
        license_key: trimmed,
        node_id: nid,
      })
      if (profErr) throw new Error(profErr.message ?? t.licErrActivationFailed)

      // N'afficher le succès qu'après confirmation serveur des deux appels.
      setNodeId(nid)
      setStatus('success')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      // Refresh session so _layout.tsx re-evaluates auth state and navigates forward
      setTimeout(() => db.auth.refreshSession(), 1500)
    } catch (e: any) {
      setStatus('error')
      setErrorMsg(e.message ?? t.licErrGeneric)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    }
  }

  const nodeBorderColor = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(255,255,255,0.08)', 'rgba(74,222,128,0.4)'],
  })

  const nodeBg = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.bg2, 'rgba(74,222,128,0.06)'],
  })

  if (status === 'success') {
    return (
      <View style={s.root}>
        <View style={s.inner}>
          <Text style={s.logo}>MARCUS VANCE</Text>
          <Animated.View style={[s.nodeCard, { borderColor: nodeBorderColor, backgroundColor: nodeBg }]}>
            <Animated.View style={[s.nodeOrb, { transform: [{ scale: pulseAnim }] }]}>
              <View style={s.nodeOrbInner} />
            </Animated.View>
            <Text style={s.nodeLabel}>{t.licNodeActive}</Text>
            <Text style={s.nodeIdText}>{nodeId}</Text>
          </Animated.View>
          <Text style={s.successTitle}>{t.licSuccessTitle}</Text>
          <Text style={s.successBody}>{t.licSuccessBody}</Text>
        </View>
      </View>
    )
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.root}>
      <View style={s.inner}>
        <Text style={s.logo}>MARCUS VANCE</Text>
        <Text style={s.title}>{t.licTitle}</Text>
        <Text style={s.body}>{t.licBody}</Text>

        <View style={s.nodePreview}>
          <Text style={s.nodePreviewLabel}>{t.licNodeP2P}</Text>
          <View style={s.nodePreviewRow}>
            <View style={[s.dot, status === 'checking' && s.dotChecking]} />
            <Text style={s.nodePreviewStatus}>
              {status === 'checking' ? t.licStatusChecking : status === 'error' ? t.licStatusError : t.licStatusWaiting}
            </Text>
          </View>
        </View>

        <View style={s.inputWrap}>
          <TextInput
            style={[s.input, status === 'error' && s.inputError]}
            placeholder={t.licPlaceholder}
            placeholderTextColor={colors.dim}
            value={key}
            onChangeText={v => {
              setKey(formatKey(v))
              setStatus('idle')
              setErrorMsg('')
            }}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={19}
            autoFocus
          />
          {errorMsg ? <Text style={s.errorText}>{errorMsg}</Text> : null}
        </View>

        <TouchableOpacity
          style={[s.btn, (status === 'checking' || !key) && s.btnOff]}
          onPress={handleActivate}
          disabled={status === 'checking' || !key}
        >
          {status === 'checking'
            ? <ActivityIndicator color="#0A0A0A" />
            : <Text style={s.btnText}>{t.licActivateBtn}</Text>
          }
        </TouchableOpacity>

        {/* Sortie du cul-de-sac : un utilisateur SANS clé avait pour seule option
            « Se déconnecter ». On lui donne un vrai chemin pour en obtenir une.
            i18n: TODO clés licNoKeyQuestion / licGetKey (app par défaut EN). */}
        <TouchableOpacity
          onPress={() => Linking.openURL('https://www.marcusvance.com/join').catch(() => {})}
          style={s.link}
        >
          <Text style={s.getKeyText}>Don&apos;t have a key yet? Get access →</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => db.auth.signOut()} style={s.link}>
          <Text style={s.linkText}>{t.licSignOut}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, paddingHorizontal: 28, justifyContent: 'center', gap: 18 },
  logo: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 4, color: colors.gold2, marginBottom: 4 },
  title: { fontSize: 32, fontWeight: '900', color: colors.fg, letterSpacing: -1 },
  body: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  nodePreview: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 18, backgroundColor: colors.bg1 },
  nodePreviewLabel: { fontFamily: 'Courier New', fontSize: 8, letterSpacing: 3, color: colors.muted, marginBottom: 10 },
  nodePreviewRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.dim },
  dotChecking: { backgroundColor: colors.gold },
  nodePreviewStatus: { color: colors.dim, fontSize: 13 },
  inputWrap: { gap: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 16, color: colors.fg, fontSize: 18, backgroundColor: colors.bg1, letterSpacing: 4, fontFamily: 'Courier New', textAlign: 'center' },
  inputError: { borderColor: 'rgba(255,80,80,0.5)' },
  errorText: { fontSize: 11, color: '#FF8080', fontFamily: 'Courier New', textAlign: 'center' },
  btn: { backgroundColor: colors.gold, borderRadius: 100, paddingVertical: 16, alignItems: 'center' },
  btnOff: { opacity: 0.45 },
  btnText: { color: '#0A0A0A', fontWeight: '800', fontSize: 15 },
  link: { alignItems: 'center' },
  linkText: { color: colors.muted, fontSize: 13 },
  getKeyText: { color: colors.gold2, fontSize: 13, fontWeight: '600' },
  nodeCard: { borderWidth: 1, borderRadius: 16, padding: 28, alignItems: 'center', gap: 12 },
  nodeOrb: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(74,222,128,0.15)', borderWidth: 2, borderColor: 'rgba(74,222,128,0.4)', alignItems: 'center', justifyContent: 'center' },
  nodeOrbInner: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#4ADE80' },
  nodeLabel: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: '#4ADE80' },
  nodeIdText: { fontFamily: 'Courier New', fontSize: 12, color: colors.fg, letterSpacing: 2 },
  successTitle: { fontSize: 24, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, textAlign: 'center' },
  successBody: { fontSize: 14, color: colors.muted, lineHeight: 22, textAlign: 'center' },
})
