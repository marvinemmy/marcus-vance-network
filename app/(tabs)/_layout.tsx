import { useState, useEffect, useRef, useCallback, useContext, createContext, type ReactNode } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, useWindowDimensions } from 'react-native'
import { Tabs } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
import { palette, fontFamily } from '../../lib/design'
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

// ── Taille des libellés : MESURÉE, pas devinée ─────────────────────────────
// Un libellé tronqué (« Communau… ») vient toujours du même piège : le libellé tient
// en Medium mais l'onglet ACTIF passe en Bold (plus large) et déborde. Et aucune
// heuristique « largeur ≈ nb_caractères × ratio » ne survit aux 13 langues (cyrillique
// « Сообщество », CJK « コミュニティ », devanagari, arabe).
// Donc : chaque onglet mesure son libellé une fois (Text invisible, TOUJOURS en Bold =
// le pire cas), publie sa largeur naturelle, et la barre en déduit UNE taille commune
// aux 5 onglets = la plus grande qui fait tenir le plus large. Uniforme par construction
// (le défaut d'`adjustsFontSizeToFit` était justement de donner 5 tailles différentes).
const LABEL_BASE = 11    // taille cible quand tout tient
const LABEL_MIN = 8.5    // plancher de lisibilité — en dessous, on laisse l'ellipse
const LABEL_GUTTER = 6   // marge de respiration entre 2 libellés voisins (dp)
const CORE_TABS = 5

type LabelSize = { size: number; report: (name: string, width: number) => void }
const LabelSizeCtx = createContext<LabelSize>({ size: LABEL_BASE, report: () => {} })

function LabelSizeProvider({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions()
  const [widths, setWidths] = useState<Record<string, number>>({})
  // Mesure faite à LABEL_BASE : elle ne dépend jamais de `size` → pas de boucle de rétroaction.
  const report = useCallback((name: string, w: number) => {
    setWidths(prev => (Math.abs((prev[name] ?? 0) - w) < 0.5 ? prev : { ...prev, [name]: w }))
  }, [])
  const avail = width / CORE_TABS - LABEL_GUTTER
  const widest = Math.max(0, ...Object.values(widths))
  // Tant qu'aucune mesure n'est remontée (1er rendu), on garde LABEL_BASE : `numberOfLines={1}`
  // reste le filet de sécurité. Les libellés ne « sautent » que sur la 1re frame.
  const size = widest > avail ? Math.max(LABEL_MIN, LABEL_BASE * (avail / widest)) : LABEL_BASE
  return <LabelSizeCtx.Provider value={{ size, report }}>{children}</LabelSizeCtx.Provider>
}

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const { t } = useLang()
  const { size, report } = useContext(LabelSizeCtx)
  const tab = TABS.find(tb => tb.name === name)
  // Indicateur d'onglet actif DISCRET : un simple trait doré qui s'étire sous l'onglet.
  // (Auparavant : halo doré 40px + `elevation.brand` derrière l'icône + rebond scale 1.22 —
  // sur Android l'elevation débordait du cercle et donnait une tache criarde. Supprimé :
  // l'état actif se lit déjà à l'icône pleine + au libellé doré.) Hooks avant tout return
  // conditionnel (règle des hooks).
  const on = useRef(new Animated.Value(focused ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(on, {
      toValue: focused ? 1 : 0,
      duration: focused ? 200 : 140,
      useNativeDriver: true,
    }).start()
  }, [focused, on])
  if (!tab) return null
  const label = (t as any)[tab.labelKey] ?? tab.label
  return (
    <View style={ti.item}>
      {/* Indicateur d'onglet actif = PASTILLE dorée derrière l'icône (motif Material 3).
          Fond translucide `brandFaint` + hairline dorée, jamais d'ombre/elevation (leçon :
          l'elevation débordait sur Android). Animée en opacité + léger scale. Rendue AVANT
          l'icône dans le flux → l'icône passe au-dessus. */}
      <Animated.View
        style={[ti.indicator, {
          opacity: on,
          transform: [{ scale: on.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }) }],
        }]}
        pointerEvents="none"
      />
      <View style={ti.iconWrap}>
        <Icon name={tab.icon} size={24} active={focused} />
        {!!badge && badge > 0 && (
          <View style={ti.badge}>
            <Text style={ti.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </View>
      {/* Sonde de mesure : invisible, hors flux, toujours en Bold (= le libellé actif, le
          plus large). `width: 999` garantit une seule ligne non tronquée → `lines[0].width`
          est la largeur NATURELLE du texte. */}
      <Text
        style={ti.probe}
        numberOfLines={1}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        onTextLayout={e => report(name, e.nativeEvent.lines[0]?.width ?? 0)}
      >
        {label}
      </Text>
      {/* Police UNIFORME sur tous les onglets (même `size` pour les 5, cf. LabelSizeProvider) :
          plus de adjustsFontSizeToFit, qui donnait 5 tailles différentes. */}
      <Text style={[ti.label, { fontSize: size }, focused && ti.labelActive]} numberOfLines={1}>
        {label}
      </Text>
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
      <LabelSizeProvider>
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
      </LabelSizeProvider>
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
  item: { alignItems: 'center', gap: 3, paddingVertical: 6, paddingHorizontal: 0, position: 'relative' },
  // Pastille dorée centrée sur l'icône (larg. 48 × haut. 30). SEUL ornement de l'actif :
  // fond translucide + filet doré, aucune ombre (or/noir sobre, Android-safe).
  indicator: {
    position: 'absolute', top: 4,
    width: 48, height: 28, borderRadius: 14,
    backgroundColor: palette.brandFaint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.brandDim + '88',
  },
  iconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  // Sonde de mesure — invisible, ne prend aucune place, jamais lue par le lecteur d'écran.
  // PAS de `letterSpacing` ici ni sur `label` : l'espacement est en points fixes, il ne suit
  // pas la taille de police. La largeur cesserait d'être proportionnelle à `fontSize`, et la
  // règle de trois du provider déborderait de quelques dixièmes de point — soit exactement
  // l'ellipse qu'on cherche à supprimer. À 11dp, 0.1dp de tracking ne se voyait pas.
  probe: {
    position: 'absolute', top: 0, left: 0, width: 999,
    opacity: 0,
    fontSize: LABEL_BASE, fontFamily: fontFamily.sansBold,
  },
  // `fontSize` est injecté à l'exécution (taille commune aux 5 onglets, cf. LabelSizeProvider).
  label: { color: palette.muted, textAlign: 'center', paddingHorizontal: 1, fontFamily: fontFamily.sansMedium },
  labelActive: { color: palette.brand, fontFamily: fontFamily.sansBold },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.brandLight,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: palette.surface0,   // = fond de la barre (s.wrapper)
  },
  badgeText: { fontSize: 10, fontWeight: '900', color: palette.onBrand },
})

const s = StyleSheet.create({
  // Barre presque noire (surface0) + filet doré très dilué : la nav s'efface au profit du
  // contenu au lieu de former un bandeau gris clair au bas de l'écran.
  wrapper: { backgroundColor: palette.surface0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.brandDim + '55' },
  bar: { flexDirection: 'row', height: 66, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})
