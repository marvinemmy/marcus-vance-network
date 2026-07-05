import { useState, useEffect } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Tabs } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { palette } from '../../lib/design'
import { NewContentProvider, useNewContent } from '../../lib/NewContentContext'
import MiniPlayer from '../../components/MiniPlayer'
import WalkthroughModal from '../../components/WalkthroughModal'
import TabTour from '../../components/TabTour'
import { registerWalkthrough, WALKTHROUGH_SEEN_KEY } from '../../lib/walkthrough'
import { inboxApi } from '../../lib/api-client'
import { useLang } from '../../lib/LanguageContext'

const TABS = [
  { name: 'index',     icon: '🏠', labelKey: 'navHome',      label: 'Accueil' },
  { name: 'search',    icon: '🔍', labelKey: 'navSearch',    label: 'Recherche' },
  { name: 'courses',   icon: '📚', labelKey: 'navCourses',   label: 'Cours' },
  { name: 'podcasts',  icon: '🎙️', labelKey: 'navPodcasts',  label: 'Podcasts' },
  { name: 'blog',      icon: '✍️', labelKey: 'navBlog',      label: 'Blog' },
  { name: 'community', icon: '💬', labelKey: 'navCommunity', label: 'Communauté' },
  { name: 'events',    icon: '📅', labelKey: 'navEvents',    label: 'Événements' },
  { name: 'coaching',  icon: '🎯', labelKey: 'navCoaching',  label: 'Coaching' },
  { name: 'resources', icon: '🧰', labelKey: 'navResources', label: 'Ressources' },
  { name: 'profile',   icon: '👤', labelKey: 'navProfile',   label: 'Profil' },
]

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const { t } = useLang()
  const tab = TABS.find(tb => tb.name === name)
  if (!tab) return null
  const label = (t as any)[tab.labelKey] ?? tab.label
  return (
    <View style={ti.item}>
      {focused && <View style={ti.indicator} />}
      <View style={ti.iconWrap}>
        <Text style={[ti.icon, focused && ti.iconActive]}>{tab.icon}</Text>
        {!!badge && badge > 0 && (
          <View style={ti.badge}>
            <Text style={ti.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </View>
      <Text style={[ti.label, focused && ti.labelActive]} numberOfLines={1}>{label}</Text>
    </View>
  )
}

function TabBar({ state, descriptors, navigation }: any) {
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
              accessibilityLabel={TABS.find(tb => tb.name === route.name)?.label ?? route.name}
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
        <Tabs.Screen name="index"     options={{ tabBarIcon: ({ focused }: any) => <TabItem name="index"     focused={focused} /> }} />
        <Tabs.Screen name="search"    options={{ tabBarIcon: ({ focused }: any) => <TabItem name="search"    focused={focused} /> }} />
        <Tabs.Screen name="courses"   options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="courses"   focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="podcasts"  options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="podcasts"  focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="blog"      options={{ tabBarIcon: ({ focused }: any) => <TabItem name="blog"      focused={focused} /> }} />
        {/* Coaching masqué tant que l'offre/les prix ne sont pas décidés (route conservée) */}
        <Tabs.Screen name="coaching"  options={{ href: null }} />
        {/* Ressources masqué : aucun backend/contenu pour l'instant (route conservée) */}
        <Tabs.Screen name="resources" options={{ href: null }} />
        <Tabs.Screen name="profile"   options={{ tabBarIcon: ({ focused }: any) => <TabItem name="profile"   focused={focused} /> }} />
        {/* Communauté MASQUÉE : un paywall $29 était affiché alors qu'AUCUN backend n'existe
            = promesse non tenue (arnaque ressentie). Route conservée mais retirée de la nav ;
            l'écran montre désormais un état "Bientôt disponible" honnête (cf. community.tsx). */}
        <Tabs.Screen name="community" options={{ href: null }} />
        <Tabs.Screen name="events"    options={{ tabBarIcon: ({ focused }: any) => <TabItem name="events"    focused={focused} /> }} />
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
  iconWrap: { position: 'relative' },
  // Icônes emoji : la couleur est ignorée par le rendu emoji → on distingue actif/inactif
  // par l'OPACITÉ (l'indicateur doré + le libellé doré portent l'état sélectionné).
  icon: { fontSize: 19, opacity: 0.5 },
  iconActive: { opacity: 1 },
  label: { fontSize: 8.5, color: palette.dim, letterSpacing: 0.2, maxWidth: 70, textAlign: 'center' },
  labelActive: { color: palette.brandLight },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.brandLight,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: palette.bg,
  },
  badgeText: { fontSize: 8, fontWeight: '900', color: palette.onBrand },
})

const s = StyleSheet.create({
  wrapper: { backgroundColor: palette.surface1, borderTopWidth: 1, borderTopColor: palette.border },
  bar: { flexDirection: 'row', height: 66, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})
