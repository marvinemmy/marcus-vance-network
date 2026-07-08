import { useState, useEffect, useRef } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native'
import { Tabs } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { palette, elevation, fontFamily } from '../../lib/design'
import { NewContentProvider, useNewContent } from '../../lib/NewContentContext'
import MiniPlayer from '../../components/MiniPlayer'
import WalkthroughModal from '../../components/WalkthroughModal'
import TabTour from '../../components/TabTour'
import { registerWalkthrough, WALKTHROUGH_SEEN_KEY } from '../../lib/walkthrough'
import { inboxApi } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'
import Icon, { IconName } from '../../lib/Icon'

// icon = nom d'icône custom (lib/Icon.tsx). 'index' est aliasé → home.
const TABS: { name: string; icon: IconName; labelKey: string; label: string }[] = [
  { name: 'index',     icon: 'index',     labelKey: 'navHome',      label: 'Accueil' },
  { name: 'search',    icon: 'search',    labelKey: 'navSearch',    label: 'Recherche' },
  { name: 'courses',   icon: 'courses',   labelKey: 'navCourses',   label: 'Cours' },
  { name: 'podcasts',  icon: 'podcasts',  labelKey: 'navPodcasts',  label: 'Podcasts' },
  { name: 'blog',      icon: 'blog',      labelKey: 'navBlog',      label: 'Blog' },
  { name: 'community', icon: 'community', labelKey: 'navCommunity', label: 'Communauté' },
  { name: 'events',    icon: 'events',    labelKey: 'navEvents',    label: 'Événements' },
  { name: 'coaching',  icon: 'coaching',  labelKey: 'navCoaching',  label: 'Coaching' },
  { name: 'resources', icon: 'resources', labelKey: 'navResources', label: 'Ressources' },
  { name: 'profile',   icon: 'profile',   labelKey: 'navProfile',   label: 'Profil' },
]

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const { t } = useLang()
  const tab = TABS.find(tb => tb.name === name)
  // Effet BRILLANCE au clic : quand l'onglet devient actif, le halo doré s'allume (opacité)
  // et l'icône fait un petit rebond (scale) → feedback visuel « qui brille ». Hooks avant
  // tout return conditionnel (règle des hooks).
  const glow = useRef(new Animated.Value(focused ? 1 : 0)).current
  const scale = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (focused) {
      Animated.parallel([
        Animated.timing(glow, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.sequence([
          Animated.spring(scale, { toValue: 1.22, useNativeDriver: true, speed: 40, bounciness: 14 }),
          Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 8 }),
        ]),
      ]).start()
    } else {
      Animated.timing(glow, { toValue: 0, duration: 160, useNativeDriver: true }).start()
    }
  }, [focused, glow, scale])
  if (!tab) return null
  const label = (t as any)[tab.labelKey] ?? tab.label
  return (
    <View style={ti.item}>
      {focused && <View style={ti.indicator} />}
      <View style={ti.iconWrap}>
        {/* Halo doré animé (brillance) derrière l'icône à l'activation */}
        <Animated.View style={[ti.iconGlow, { opacity: glow }]} pointerEvents="none" />
        <Animated.View style={{ transform: [{ scale }] }}>
          <Icon name={tab.icon} size={24} active={focused} />
        </Animated.View>
        {!!badge && badge > 0 && (
          <View style={ti.badge}>
            <Text style={ti.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </View>
      {/* Police UNIFORME sur tous les onglets : plus de adjustsFontSizeToFit (source des
          tailles incohérentes). 5 onglets core → chaque libellé tient sans rétrécir. */}
      <Text style={[ti.label, focused && ti.labelActive]} numberOfLines={1}>{label}</Text>
    </View>
  )
}

function TabBar({ state, descriptors, navigation }: any) {
  const { t } = useLang()
  const { coursesBadge, podcastsBadge, clearCoursesBadge, clearPodcastsBadge } = useNewContent()
  const [inboxUnread, setInboxUnread] = useState(0)
  useEffect(() => {
    let alive = true
    const load = () => inboxApi.unreadCount().then((n: number) => { if (alive) setInboxUnread(n) }).catch(() => {})
    load()
    const iv = setInterval(load, 30000)
    return () => { alive = false; clearInterval(iv) }
  }, [])
  return (
    <SafeAreaView edges={['bottom']} style={s.wrapper}>
      <MiniPlayer />
      <View style={s.bar}>
        {state.routes.map((route: any, index: number) => {
          const { options } = descriptors[route.key]
          if (!options.tabBarIcon) return null
          const focused = state.index === index
          const badge = route.name === 'courses' ? coursesBadge : route.name === 'podcasts' ? podcastsBadge : route.name === 'profile' ? inboxUnread : 0
          return (
            <TouchableOpacity
              key={route.key}
              style={s.tabBtn}
              accessibilityRole="button"
              accessibilityLabel={(() => { const tb = TABS.find(x => x.name === route.name); return (tb && (t as any)[tb.labelKey]) ?? tb?.label ?? route.name })()}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                Haptics.selectionAsync()
                if (route.name === 'courses') clearCoursesBadge()
                if (route.name === 'podcasts') clearPodcastsBadge()
                navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
                if (!focused) navigation.navigate(route.name)
              }}
              activeOpacity={0.7}
            >
              {options.tabBarIcon({ focused, badge })}
            </TouchableOpacity>
          )
        })}
      </View>
    </SafeAreaView>
  )
}

export default function TabsLayout() {
  const [showWalkthrough, setShowWalkthrough] = useState(false)
  const [showTour, setShowTour] = useState(false)
  useEffect(() => {
    let mounted = true
    // 1re connexion : si le guide n'a jamais été vu, on l'affiche
    SecureStore.getItemAsync(WALKTHROUGH_SEEN_KEY)
      .then(v => { if (mounted && !v) setShowWalkthrough(true) })
      .catch(() => {})
    // permet de rejouer le guide depuis le Profil
    registerWalkthrough(() => setShowWalkthrough(true))
    return () => { mounted = false; registerWalkthrough(null) }
  }, [])
  const closeWalkthrough = () => {
    setShowWalkthrough(false)
    setShowTour(true)   // après la présentation : la vraie visite guidée des onglets (coachmarks)
    SecureStore.setItemAsync(WALKTHROUGH_SEEN_KEY, '1').catch(() => {})
  }
  return (
    <NewContentProvider>
      <WalkthroughModal visible={showWalkthrough} onClose={closeWalkthrough} />
      <TabTour visible={showTour} onClose={() => setShowTour(false)} />
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        {/* NAV = 5 onglets core seulement (règle mobile : ≤5, sinon entassement + libellés
            qui rétrécissent = « bordel »). Accueil · Cours · Podcasts · Communauté · Profil.
            Recherche/Blog/Coaching/Événements/Ressources restent accessibles depuis l'Accueil
            (bouton loupe du hero + grille Accès rapide) — aucun cul-de-sac. */}
        <Tabs.Screen name="index"     options={{ tabBarIcon: ({ focused }: any) => <TabItem name="index"     focused={focused} /> }} />
        <Tabs.Screen name="courses"   options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="courses"   focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="podcasts"  options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="podcasts"  focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="community" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="community" focused={focused} /> }} />
        <Tabs.Screen name="profile"   options={{ tabBarIcon: ({ focused }: any) => <TabItem name="profile"   focused={focused} /> }} />
        {/* Masqués de la nav (routes conservées, atteints depuis l'Accueil) */}
        <Tabs.Screen name="search"    options={{ href: null }} />
        <Tabs.Screen name="blog"      options={{ href: null }} />
        <Tabs.Screen name="coaching"  options={{ href: null }} />
        <Tabs.Screen name="events"    options={{ href: null }} />
        <Tabs.Screen name="resources" options={{ href: null }} />
        {/* IA (Marcus Intelligence) masquée — DÉCISION PRODUIT à confirmer par Marvin :
            offre/tarif de l'assistant IA non finalisés (coût d'inférence par message, quota
            gratuit vs payant). L'écran et le backend (/api/ai/chat, /api/ai/learning-path)
            existent et répondent ; route conservée, retirée de la nav en attendant l'arbitrage. */}
        <Tabs.Screen name="ai"        options={{ href: null }} />
        {/* Ligue masquée — DÉCISION PRODUIT à confirmer par Marvin : le classement hebdomadaire
            n'a d'intérêt qu'avec une base d'utilisateurs actifs (sinon ligue vide / peu motivante).
            L'écran et le backend (/api/league) existent ; à révéler quand l'audience le justifie.
            Route conservée, retirée de la nav en attendant. */}
        <Tabs.Screen name="league"    options={{ href: null }} />
      </Tabs>
    </NewContentProvider>
  )
}

const ti = StyleSheet.create({
  item: { alignItems: 'center', gap: 2, paddingVertical: 4, paddingHorizontal: 0, position: 'relative' },
  indicator: {
    position: 'absolute', top: 0,
    width: 28, height: 2, borderRadius: 1,
    backgroundColor: palette.brand,
  },
  iconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  // Effet BRILLANCE à l'actif : halo doux doré derrière l'emoji (l'emoji lui-même
  // n'est pas teinté — le rendu emoji ignore la couleur). Donne le « clic qui brille ».
  iconGlow: {
    position: 'absolute',
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: palette.brandGlow,
    ...elevation.brand,
  },
  // Icônes emoji : couleur ignorée par le rendu → actif/inactif via OPACITÉ + halo.
  icon: { fontSize: 19, opacity: 0.5 },
  iconActive: { opacity: 1 },
  // Police UNIFORME (11px) sur tous les onglets — 5 onglets core → tout tient sur 1 ligne
  // sans adjustsFontSizeToFit (qui créait les tailles incohérentes).
  label: { fontSize: 11, color: palette.dim, letterSpacing: 0.1, textAlign: 'center', paddingHorizontal: 1, fontFamily: fontFamily.sansMedium },
  labelActive: { color: palette.brandLight, fontFamily: fontFamily.sansBold },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.brandLight,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: palette.bg,
  },
  badgeText: { fontSize: 10, fontWeight: '900', color: palette.onBrand },
})

const s = StyleSheet.create({
  wrapper: { backgroundColor: palette.surface1, borderTopWidth: 1, borderTopColor: palette.border },
  bar: { flexDirection: 'row', height: 66, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})
