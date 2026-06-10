import { useEffect, useRef, useState } from 'react'
import { View, Text, Animated, StyleSheet } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import * as SecureStore from 'expo-secure-store'
import { AudioPlayerProvider } from '../lib/audio-player'
import { supabase } from '../lib/supabase'
import { colors } from '../lib/theme'
import { trackAppOpen, trackLocation, registerPushToken, updateLastSeen, updateStreak } from '../lib/analytics'
import ErrorBoundary from '../components/ErrorBoundary'
import { LanguageProvider } from '../lib/LanguageContext'

type AuthState = 'loading' | 'onboarding' | 'unauthed' | 'no_license' | 'incomplete_profile' | 'authed'

const ONBOARDING_KEY = 'mv_onboarding_done'

export default function RootLayout() {
  const [state, setState] = useState<AuthState>('loading')
  const fallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeAnim = useRef(new Animated.Value(1)).current

  useEffect(() => {
    checkForOtaUpdate()
    fallbackRef.current = setTimeout(() => setState(s => s === 'loading' ? 'unauthed' : s), 6000)

    // Must be registered before init() so that login from auth screens triggers state updates.
    // If registered inside init() after the early return, _listeners is empty on first login.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, s) => {
      if (!s) { setState('unauthed'); return }
      await resolveAuthState(s.user.id)
      if (event === 'SIGNED_IN') {
        trackAppOpen(s.user.id)
        trackLocation(s.user.id)
        SecureStore.setItemAsync(ONBOARDING_KEY, 'true')
      }
    })

    async function init() {
      try {
        const [{ data: { session } }, onboardingDone] = await Promise.all([
          supabase.auth.getSession(),
          SecureStore.getItemAsync(ONBOARDING_KEY),
        ])

        if (!session) {
          setState(onboardingDone ? 'unauthed' : 'onboarding')
          return
        }
        await resolveAuthState(session.user.id)
        trackAppOpen(session.user.id)
        trackLocation(session.user.id)
        registerPushToken(session.user.id)
        updateLastSeen(session.user.id)
        updateStreak()
      } catch {
        setState('unauthed')
      } finally {
        if (fallbackRef.current) clearTimeout(fallbackRef.current)
      }
    }
    init()
    return () => {
      if (fallbackRef.current) clearTimeout(fallbackRef.current)
      subscription.unsubscribe()
    }
  }, [])

  async function resolveAuthState(userId: string) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('license_key, first_name, last_name')
        .eq('id', userId)
        .single()
      if (error?.code === 'PGRST116') setState('no_license')
      else if (error) setState('authed')
      else if (!data?.license_key) setState('no_license')
      else if (!data?.first_name?.trim() || !data?.last_name?.trim()) setState('incomplete_profile')
      else setState('authed')
    } catch {
      setState('authed')
    }
  }

  async function checkForOtaUpdate() {
    // OTA via EAS retiré — mises à jour via APK GCP
  }

  if (state === 'loading') {
    return (
      <SplashScreen fadeAnim={fadeAnim} />
    )
  }

  return (
    <SafeAreaProvider>
      <LanguageProvider>
      <ErrorBoundary>
        <AudioPlayerProvider>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            {state === 'onboarding'        && <Stack.Screen name="(auth)/onboarding" />}
            {state === 'unauthed'          && <Stack.Screen name="(auth)" />}
            {state === 'no_license'        && <Stack.Screen name="(auth)/license-key" />}
            {state === 'incomplete_profile'&& <Stack.Screen name="(auth)/complete-profile" />}
            {state === 'authed'            && <Stack.Screen name="(tabs)" />}
            <Stack.Screen name="podcast/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="podcast-series/[series]" />
            <Stack.Screen name="lesson/[id]"  options={{ presentation: 'modal' }} />
            <Stack.Screen name="course/[slug]" />
            <Stack.Screen name="about" />
            <Stack.Screen name="reset-password" options={{ headerShown: false }} />
          </Stack>
        </AudioPlayerProvider>
      </ErrorBoundary>
      </LanguageProvider>
    </SafeAreaProvider>
  )
}

function SplashScreen({ fadeAnim }: { fadeAnim: Animated.Value }) {
  const scale = useRef(new Animated.Value(0.85)).current
  const dotsOpacity = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 60, friction: 10 }),
      Animated.timing(dotsOpacity, { toValue: 1, duration: 600, delay: 300, useNativeDriver: true }),
    ]).start()
  }, [])

  return (
    <Animated.View style={[ss.splash, { opacity: fadeAnim }]}>
      <StatusBar style="light" />
      {/* Decorative rings */}
      <View style={ss.ringOuter} />
      <View style={ss.ringMid} />

      {/* Logo */}
      <Animated.View style={[ss.logoWrap, { transform: [{ scale }] }]}>
        <Text style={ss.mv}>MV</Text>
      </Animated.View>

      <Text style={ss.name}>MARCUS VANCE</Text>

      {/* Animated dots */}
      <Animated.View style={[ss.dotsRow, { opacity: dotsOpacity }]}>
        {[0, 1, 2].map(i => <View key={i} style={ss.dot} />)}
      </Animated.View>
    </Animated.View>
  )
}

const ss = StyleSheet.create({
  splash: { flex: 1, backgroundColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center', gap: 16 },
  ringOuter: { position: 'absolute', width: 240, height: 240, borderRadius: 120, borderWidth: 1, borderColor: 'rgba(196,150,58,0.07)' },
  ringMid: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 1, borderColor: 'rgba(196,150,58,0.12)' },
  logoWrap: { width: 100, height: 100, borderRadius: 50, backgroundColor: 'rgba(196,150,58,0.08)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.25)', alignItems: 'center', justifyContent: 'center' },
  mv: { fontSize: 42, fontWeight: '900', color: '#E8B84B', letterSpacing: -2 },
  name: { fontSize: 10, letterSpacing: 6, color: 'rgba(245,245,240,0.35)', marginTop: 4 },
  dotsRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(196,150,58,0.4)' },
})

const s = StyleSheet.create({
  splash: { flex: 1, backgroundColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center', gap: 12 },
})
