import { useEffect, useRef, useState } from 'react'
import { View, Text, Image, Animated, StyleSheet } from 'react-native'
import { Stack, router } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import * as Updates from 'expo-updates'
import { StripeProvider } from '@stripe/stripe-react-native'
import { useFonts,
  Inter_400Regular, Inter_500Medium, Inter_600SemiBold,
  Inter_700Bold, Inter_800ExtraBold, Inter_900Black,
} from '@expo-google-fonts/inter'

import { AudioPlayerProvider } from '../lib/audio-player'
import { CreditsProvider } from '../lib/CreditsContext'
import { db, api } from '../lib/api-client'
import { colors } from '../lib/theme'
import { trackAppOpen, trackLocation, updateLastSeen, updateStreak, trackInstall } from '../lib/analytics'
import { setupNotificationHandlers, registerForPushNotifications, updatePushTokenLastSeen } from '../lib/notificationsApi'
import ErrorBoundary from '../components/ErrorBoundary'
import UpdateBanner from '../components/UpdateBanner'
import { LanguageProvider } from '../lib/LanguageContext'
import { startHeartbeat, stopHeartbeat } from '../lib/p2p-heartbeat'
import { syncOfflineContent } from '../lib/offlineSync'
import { STRIPE_PUBLISHABLE_KEY } from '../lib/stripe'
import { NodeServiceProvider } from '../lib/NodeServiceContext'
import { AlertHost } from '../lib/alert'
import { useP2PConsent } from '../lib/useP2PConsent'
import { P2PConsentModal } from '../lib/P2PConsentModal'

type AuthState = 'loading' | 'unauthed' | 'authed'

// Map de polices HISSÉE en constante module : passer un objet littéral inline à
// useFonts le recrée à chaque render → certaines versions d'expo-font le mettent
// en dépendance d'effet → re-render infini (thread JS à 100%, splash figé). Une
// référence stable évite ce piège.
const FONT_MAP = {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_900Black,
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts(FONT_MAP)
  const [state, setState] = useState<AuthState>('loading')
  const fallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const otaRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeAnim = useRef(new Animated.Value(1)).current
  const { state: consentState, optedIn, accept: acceptP2P, decline: declineP2P } = useP2PConsent()
  const [showConsentModal, setShowConsentModal] = useState(false)
  const [minElapsed, setMinElapsed] = useState(false)  // splash incompressible (~2 s)

  useEffect(() => {
    // Crash-reporting global (import paresseux + try-catch : ne jamais bloquer le boot)
    try {
      const { initCrashReporter } = require('../lib/crashReporter')
      initCrashReporter()
    } catch {}

    // Configure foreground notification display before anything else
    setupNotificationHandlers()

    // Splash incompressible : l'écran de chargement reste affiché au moins ~2 s,
    // même si l'auth se résout instantanément (l'animation a le temps de jouer).
    const minTimer = setTimeout(() => setMinElapsed(true), 2400)

    checkForOtaUpdate()
    fallbackRef.current = setTimeout(() => setState(s => s === 'loading' ? 'unauthed' : s), 6000)

    // Must be registered before init() so that login from auth screens triggers state updates.
    // If registered inside init() after the early return, _listeners is empty on first login.
    const { data: { subscription } } = db.auth.onAuthStateChange(async (event, s) => {
      if (!s) { setState('unauthed'); return }
      await resolveAuthState(s.user.id)
      if (event === 'SIGNED_IN') {
        trackAppOpen(s.user.id)
        trackLocation(s.user.id)
      }
    })

    async function init() {
      try {
        const { data: { session } } = await db.auth.getSession()

        if (!session) {
          setState('unauthed')
          return
        }
        await resolveAuthState(session.user.id)
        trackAppOpen(session.user.id)
        trackLocation(session.user.id)
        trackInstall(session.user.id)   // idempotent — ne s'exécute qu'une fois
        registerForPushNotifications()
        updatePushTokenLastSeen()
        updateLastSeen(session.user.id)
        updateStreak()
        startHeartbeat()
        // Sync contenu débloqué pour accès hors ligne (fire-and-forget)
        syncOfflineContent()
        // Rejoue d'éventuelles confirmations Stripe restées en attente (paiement
        // réussi mais confirm non abouti lors d'une session précédente).
        try { const { flushPendingConfirms } = require('../lib/pendingPurchases'); flushPendingConfirms() } catch {}
      } catch {
        setState('unauthed')
      } finally {
        if (fallbackRef.current) clearTimeout(fallbackRef.current)
      }
    }
    init()
    return () => {
      clearTimeout(minTimer)
      if (fallbackRef.current) clearTimeout(fallbackRef.current)
      if (otaRetryRef.current) clearTimeout(otaRetryRef.current)
      subscription.unsubscribe()
      stopHeartbeat()
    }
  }, [])

  // Show P2P consent modal once after auth, if user hasn't answered yet
  useEffect(() => {
    if (state === 'authed' && consentState === 'unknown') {
      setShowConsentModal(true)
    }
  }, [state, consentState])

  // NAVIGATION IMPÉRATIVE sur changement d'état d'auth.
  // Les <Stack.Screen> conditionnels (plus bas) rendent l'écran cible DISPONIBLE mais
  // expo-router ne navigue PAS tout seul vers lui : après un login RÉUSSI, on restait
  // bloqué sur (auth)/login (bug reproduit on-device 2026-07-04 : login accepté, aucune
  // erreur, mais l'écran ne changeait pas). On force donc router.replace vers la route
  // correspondant au nouvel état, une seule fois par transition.
  const navigatedForRef = useRef<AuthState | null>(null)
  useEffect(() => {
    // GARDE ALIGNÉE SUR LE RENDU (state==='loading' || !minElapsed → SplashScreen).
    // Bug corrigé : sans `!minElapsed`, quand state passait à 'unauthed' pendant que
    // le splash était encore affiché (minElapsed=false), on appelait router.replace
    // ALORS QUE le <Stack> n'était pas monté → expo-router remontait RootLayout →
    // state repassait à 'loading' → re-navigation → REMONTAGE EN BOUCLE (~60/s, JS
    // à 100%, splash figé). On ne navigue donc que quand le Stack est réellement rendu.
    if (state === 'loading' || !minElapsed) return
    if (navigatedForRef.current === state) return
    navigatedForRef.current = state
    const target =
      state === 'authed'  ? '/(tabs)' :
      /* unauthed */        '/(auth)'
    try { router.replace(target as any) } catch {}
  }, [state, minElapsed])

  async function resolveAuthState(_userId: string) {
    let resolved: AuthState
    try {
      // Valide juste la session (401 → catch → unauthed). Le profil vit sur le GCP.
      await api('/api/profile')
      // ZÉRO gate entre le login et la plateforme : ni licence, ni profil.
      // - Le compte se crée sur le SITE (email+mdp) ; l'app ne fait QUE se connecter.
      // - Le profil (nom, tél, pays, langue…) se complète PLUS TARD sur l'onglet Profil,
      //   jamais de façon bloquante.
      // - Le nœud P2P s'auto-enregistre PAR APPAREIL (useNodeService → /node/register,
      //   rattaché au compte via le JWT) ; multi-appareils = multi-nœuds, sans action user.
      resolved = 'authed'
      // Mémorise le dernier état de gating RÉELLEMENT résolu (source serveur).
      SecureStore.setItemAsync('last_auth_state', resolved).catch(() => {})
    } catch {
      // Erreur réseau : NE PAS promouvoir vers 'authed' (ce serait un bypass du
      // gating côté client). On restaure le dernier état résolu connu : accès
      // hors-ligne seulement si l'utilisateur était déjà 'authed'. Sans état
      // connu, on reste sur l'écran licence (jamais d'accès complet à l'aveugle).
      let last: AuthState | null = null
      try { last = (await SecureStore.getItemAsync('last_auth_state')) as AuthState | null } catch {}
      resolved = last === 'authed' ? last : 'unauthed'
    }
    setState(resolved)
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
      if (retries > 0) {
        otaRetryRef.current = setTimeout(() => checkForOtaUpdate(retries - 1), 15_000)
      }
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

  if (state === 'loading' || !minElapsed) {
    return (
      <SplashScreen fadeAnim={fadeAnim} />
    )
  }

  return (
    <NodeServiceProvider enabled={state === 'authed' && optedIn}>
    <StripeProvider publishableKey={STRIPE_PUBLISHABLE_KEY} merchantIdentifier="merchant.com.marcusvance.app">
    <SafeAreaProvider>
      <LanguageProvider>
      <ErrorBoundary>
        <P2PConsentModal
          visible={showConsentModal}
          onAccept={() => { acceptP2P(); setShowConsentModal(false) }}
          onDecline={() => { declineP2P(); setShowConsentModal(false) }}
        />
        <AudioPlayerProvider>
        <CreditsProvider>
          {/* Le style de status bar est posé en config statique (app.json
              androidStatusBar) : le composant runtime <StatusBar> bouclait sur
              Android edge-to-edge (RN 0.85 / SDK 56) → StatusBarModule "ignored"
              spammé ~100x/s → thread JS à 100% → splash figé. */}
          {/* Bandeau MAJ hors-store (best-effort, ne bloque jamais le rendu) */}
          <UpdateBanner />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            {state === 'unauthed'          && <Stack.Screen name="(auth)" />}
            {state === 'authed'            && <Stack.Screen name="(tabs)" />}
            <Stack.Screen name="podcast/[id]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="podcast-series/[series]" />
            <Stack.Screen name="lesson/[id]"  options={{ presentation: 'modal' }} />
            <Stack.Screen name="course/[slug]" />
            <Stack.Screen name="certificate/[slug]" />
            <Stack.Screen name="league" />
            <Stack.Screen name="about" />
            <Stack.Screen name="privacy" />
            <Stack.Screen name="terms" />
            <Stack.Screen name="reset-password" options={{ headerShown: false }} />
            <Stack.Screen name="credits-history" />
            <Stack.Screen name="inbox" />
            <Stack.Screen name="p2p-stats" />
            <Stack.Screen name="blog" />
            <Stack.Screen name="blog/[slug]" />
            <Stack.Screen name="faq" />
          </Stack>
          <AlertHost />
        </CreditsProvider>
        </AudioPlayerProvider>
      </ErrorBoundary>
      </LanguageProvider>
    </SafeAreaProvider>
    </StripeProvider>
    </NodeServiceProvider>
  )
}

function SplashScreen({ fadeAnim }: { fadeAnim: Animated.Value }) {
  const logoScale    = useRef(new Animated.Value(0.6)).current
  const logoOpacity  = useRef(new Animated.Value(0)).current
  const logoPulse    = useRef(new Animated.Value(1)).current
  const ring1Scale   = useRef(new Animated.Value(0.4)).current
  const ring1Opacity = useRef(new Animated.Value(0)).current
  const ring2Scale   = useRef(new Animated.Value(0.4)).current
  const ring2Opacity = useRef(new Animated.Value(0)).current
  const ring3Scale   = useRef(new Animated.Value(0.4)).current
  const ring3Opacity = useRef(new Animated.Value(0)).current
  const ring4Scale   = useRef(new Animated.Value(0.4)).current
  const ring4Opacity = useRef(new Animated.Value(0)).current
  const textOpacity  = useRef(new Animated.Value(0)).current
  const tagOpacity   = useRef(new Animated.Value(0)).current
  const progressW    = useRef(new Animated.Value(0)).current
  const shimmer      = useRef(new Animated.Value(-1)).current
  const glowPulse    = useRef(new Animated.Value(0)).current   // halo qui respire (fond animé)
  const tilt         = useRef(new Animated.Value(0)).current    // bascule 3D du loup origami

  useEffect(() => {
    Animated.loop(
      Animated.timing(shimmer, { toValue: 1, duration: 2000, useNativeDriver: true })
    ).start()

    // Fond animé : halo doré qui respire
    Animated.loop(
      Animated.sequence([
        Animated.timing(glowPulse, { toValue: 1, duration: 2200, useNativeDriver: true }),
        Animated.timing(glowPulse, { toValue: 0, duration: 2200, useNativeDriver: true }),
      ])
    ).start()

    // Loup origami : léger basculement gauche/droite => illusion 3D
    Animated.loop(
      Animated.sequence([
        Animated.timing(tilt, { toValue: 1,  duration: 2600, useNativeDriver: true }),
        Animated.timing(tilt, { toValue: -1, duration: 2600, useNativeDriver: true }),
      ])
    ).start()

    Animated.sequence([
      // Anneaux : révélation RAPIDE et staggerée (~0.6 s) au lieu de 4 springs successifs
      // lents — sinon le logo + le texte n'apparaissaient qu'à ~3-4 s, APRÈS la fin du splash.
      Animated.stagger(70, [
        Animated.parallel([
          Animated.spring(ring1Scale,   { toValue: 1, useNativeDriver: true, tension: 80, friction: 9 }),
          Animated.timing(ring1Opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.spring(ring2Scale,   { toValue: 1, useNativeDriver: true, tension: 80, friction: 9 }),
          Animated.timing(ring2Opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.spring(ring3Scale,   { toValue: 1, useNativeDriver: true, tension: 80, friction: 9 }),
          Animated.timing(ring3Opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.spring(ring4Scale,   { toValue: 1, useNativeDriver: true, tension: 80, friction: 9 }),
          Animated.timing(ring4Opacity, { toValue: 1, duration: 260, useNativeDriver: true }),
        ]),
      ]),
      // Logo pop (rapide) — apparaît tôt pour être bien VISIBLE pendant le splash.
      Animated.parallel([
        Animated.spring(logoScale,   { toValue: 1, useNativeDriver: true, tension: 90, friction: 7 }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      ]),
      // Texte « MARCUS VANCE » + « NETWORK » + barre de progression.
      Animated.parallel([
        Animated.timing(textOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
        Animated.timing(tagOpacity,  { toValue: 1, duration: 400, delay: 100, useNativeDriver: true }),
        Animated.timing(progressW,   { toValue: 1, duration: 1500, useNativeDriver: false }),
      ]),
    ]).start(() => {
      // Pulse continu du logo après l'entrée
      Animated.loop(
        Animated.sequence([
          Animated.timing(logoPulse, { toValue: 1.07, duration: 1100, useNativeDriver: true }),
          Animated.timing(logoPulse, { toValue: 1,    duration: 1100, useNativeDriver: true }),
        ])
      ).start()
    })
  }, [])

  return (
    <Animated.View style={[ss.splash, { opacity: fadeAnim }]}>

      <Animated.View style={[ss.bgGlow, {
        opacity: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
        transform: [
          { translateX: -200 }, { translateY: -200 },
          { scale: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.18] }) },
        ],
      }]} />

      <Animated.View style={[ss.ring4, { transform: [{ scale: ring4Scale }, { scale: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) }], opacity: ring4Opacity }]} />
      <Animated.View style={[ss.ring3, { transform: [{ scale: ring3Scale }, { scale: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }], opacity: ring3Opacity }]} />
      <Animated.View style={[ss.ring2, { transform: [{ scale: ring2Scale }, { scale: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }], opacity: ring2Opacity }]} />
      <Animated.View style={[ss.ring1, { transform: [{ scale: ring1Scale }, { scale: glowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }], opacity: ring1Opacity }]} />

      {/* Logo image avec pulse */}
      <Animated.View style={[ss.logoWrap, { transform: [{ scale: logoScale }], opacity: logoOpacity }]}>
        <Animated.View style={{ transform: [
          { perspective: 900 },
          { rotateY: tilt.interpolate({ inputRange: [-1, 1], outputRange: ['-13deg', '13deg'] }) },
          { scale: logoPulse },
        ] }}>
          <Image source={require('../assets/icon.png')} style={ss.logoImage} resizeMode="cover" />
        </Animated.View>
        <Animated.View style={[ss.logoShimmer, {
          transform: [{ translateX: shimmer.interpolate({ inputRange: [-1, 1], outputRange: [-160, 160] }) }]
        }]} />
      </Animated.View>

      <Animated.View style={[ss.textBlock, { opacity: textOpacity }]}>
        <Text style={ss.brandMain}>MARCUS VANCE</Text>
        <Animated.Text style={[ss.brandTag, { opacity: tagOpacity }]}>N E T W O R K</Animated.Text>
      </Animated.View>

      <View style={ss.progressTrack}>
        <Animated.View style={[ss.progressFill, {
          width: progressW.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] })
        }]} />
      </View>
    </Animated.View>
  )
}

const ss = StyleSheet.create({
  splash: { flex: 1, backgroundColor: '#080808', alignItems: 'center', justifyContent: 'center', gap: 20 },

  bgGlow: {
    position: 'absolute', width: 400, height: 400, borderRadius: 200,
    backgroundColor: 'rgba(196,150,58,0.04)',
    top: '50%', left: '50%',
    transform: [{ translateX: -200 }, { translateY: -200 }],
  },

  ring4: { position: 'absolute', width: 360, height: 360, borderRadius: 180, borderWidth: 1, borderColor: 'rgba(196,150,58,0.04)' },
  ring3: { position: 'absolute', width: 280, height: 280, borderRadius: 140, borderWidth: 1, borderColor: 'rgba(196,150,58,0.07)' },
  ring2: { position: 'absolute', width: 200, height: 200, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(196,150,58,0.12)' },
  ring1: { position: 'absolute', width: 140, height: 140, borderRadius: 70,  borderWidth: 1, borderColor: 'rgba(196,150,58,0.20)' },

  logoWrap: {
    width: 150, height: 150, borderRadius: 34,
    borderWidth: 1, borderColor: 'rgba(224,184,106,0.25)',
    alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#C4963A', shadowOpacity: 0.55, shadowRadius: 26,
    shadowOffset: { width: 0, height: 0 }, elevation: 18,
  },
  logoImage: { width: 150, height: 150, borderRadius: 34 },
  logoShimmer: {
    position: 'absolute', top: 0, bottom: 0, width: 60,
    backgroundColor: 'rgba(255,255,255,0.07)',
    transform: [{ skewX: '-20deg' }],
  },

  textBlock: { alignItems: 'center', gap: 5 },
  brandMain: { fontSize: 11, fontWeight: '900', letterSpacing: 5, color: 'rgba(245,245,240,0.75)', fontFamily: 'Courier New' },
  brandTag:  { fontSize: 9, letterSpacing: 6, color: '#C4963A', fontFamily: 'Courier New' },

  progressTrack: {
    position: 'absolute', bottom: 60, left: 60, right: 60,
    height: 1, backgroundColor: 'rgba(196,150,58,0.12)', borderRadius: 1, overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: '#C4963A', borderRadius: 1 },
})

