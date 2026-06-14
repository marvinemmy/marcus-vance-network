import { useEffect, useRef, useState } from 'react'
import { View, Text, Animated, StyleSheet } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import * as Updates from 'expo-updates'
import { StripeProvider } from '@stripe/stripe-react-native'

import { AudioPlayerProvider } from '../lib/audio-player'
import { supabase, api } from '../lib/supabase'
import { colors } from '../lib/theme'
import { trackAppOpen, trackLocation, updateLastSeen, updateStreak } from '../lib/analytics'
import { setupNotificationHandlers, registerForPushNotifications, updatePushTokenLastSeen } from '../lib/notificationsApi'
import ErrorBoundary from '../components/ErrorBoundary'
import { LanguageProvider } from '../lib/LanguageContext'
import { startHeartbeat, stopHeartbeat } from '../lib/p2p-heartbeat'
import { syncOfflineContent } from '../lib/offlineSync'
import { STRIPE_PUBLISHABLE_KEY } from '../lib/stripe'

type AuthState = 'loading' | 'unauthed' | 'no_license' | 'incomplete_profile' | 'authed'

export default function RootLayout() {
  const [state, setState] = useState<AuthState>('loading')
  const fallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeAnim = useRef(new Animated.Value(1)).current

  useEffect(() => {
    // Configure foreground notification display before anything else
    setupNotificationHandlers()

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
      }
    })

    async function init() {
      try {
        const { data: { session } } = await supabase.auth.getSession()

        if (!session) {
          setState('unauthed')
          return
        }
        await resolveAuthState(session.user.id)
        trackAppOpen(session.user.id)
        trackLocation(session.user.id)
        registerForPushNotifications()
        updatePushTokenLastSeen()
        updateLastSeen(session.user.id)
        updateStreak()
        startHeartbeat()
        // Sync contenu débloqué pour accès hors ligne (fire-and-forget)
        syncOfflineContent()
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
      stopHeartbeat()
    }
  }, [])

  async function resolveAuthState(_userId: string) {
    try {
      // Profile data lives on GCP server, not Supabase
      const profile = await api('/api/profile')
      if (!profile?.license_key) setState('no_license')
      else if (!profile?.first_name?.trim() || !profile?.last_name?.trim()) setState('incomplete_profile')
      else setState('authed')
    } catch {
      // Network error — grant access if token exists (avoid locking out user)
      setState('authed')
    }
  }

  async function checkForOtaUpdate(retries = 2) {
    if (__DEV__) return
    try {
      const check = await Updates.checkForUpdateAsync()
      if (check.isAvailable) {
        await Updates.fetchUpdateAsync()
        await Updates.reloadAsync()
      }
    } catch {
      if (retries > 0) setTimeout(() => checkForOtaUpdate(retries - 1), 15_000)
    }
  }

  // Native OTA listener — fires when the native module has already downloaded an update
  useEffect(() => {
    if (__DEV__) return
    const addListener = (Updates as any).addListener
    if (typeof addListener !== 'function') return
    const sub = addListener(async (event: any) => {
      if (event.type === (Updates as any).UpdateEventType?.UPDATE_AVAILABLE) {
        try { await Updates.reloadAsync() } catch {}
      }
    })
    return () => sub?.remove()
  }, [])

  if (state === 'loading') {
    return (
      <SplashScreen fadeAnim={fadeAnim} />
    )
  }

  return (
    <StripeProvider publishableKey={STRIPE_PUBLISHABLE_KEY} merchantIdentifier="merchant.com.marcusvance.app">
    <SafeAreaProvider>
      <LanguageProvider>
      <ErrorBoundary>
        <AudioPlayerProvider>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            {state === 'unauthed'          && <Stack.Screen name="(auth)" />}
            {state === 'no_license'        && <Stack.Screen name="(auth)/license-key" />}
            {state === 'incomplete_profile'&& <Stack.Screen name="(auth)/complete-profile" />}
            {state === 'authed'            && <Stack.Screen name="(tabs)" />}
            <Stack.Screen name="podcast/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="podcast-series/[series]" />
            <Stack.Screen name="lesson/[id]"  options={{ presentation: 'modal' }} />
            <Stack.Screen name="course/[slug]" />
            <Stack.Screen name="league" />
            <Stack.Screen name="about" />
            <Stack.Screen name="privacy" />
            <Stack.Screen name="terms" />
            <Stack.Screen name="reset-password" options={{ headerShown: false }} />
            <Stack.Screen name="credits-history" />
            <Stack.Screen name="p2p-stats" />
            <Stack.Screen name="blog" />
            <Stack.Screen name="blog/[slug]" />
            <Stack.Screen name="faq" />
          </Stack>
        </AudioPlayerProvider>
      </ErrorBoundary>
      </LanguageProvider>
    </SafeAreaProvider>
    </StripeProvider>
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
        <Text style={ss.mv}>◈</Text>
      </Animated.View>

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
