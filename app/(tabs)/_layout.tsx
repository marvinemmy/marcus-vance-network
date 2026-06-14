import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Tabs } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { colors } from '../../lib/theme'
import { NewContentProvider, useNewContent } from '../../lib/NewContentContext'
import MiniPlayer from '../../components/MiniPlayer'

type TabConfig = { icon: string; label: string }
const TAB_CONFIG: Record<string, TabConfig> = {
  index:     { icon: '⌂', label: 'Accueil' },
  courses:   { icon: '▶', label: 'Cours' },
  community: { icon: '👥', label: 'Communauté' },
  coaching:  { icon: '🧠', label: 'Coaching' },
  resources: { icon: '📄', label: 'Blog' },
  affiliate: { icon: '🔗', label: 'Affiliation' },
  profile:   { icon: '◯', label: 'Profil' },
}

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const cfg = TAB_CONFIG[name] ?? { icon: '·', label: name }
  return (
    <View style={t.item}>
      {focused && <View style={[t.indicator, name === 'ai' && t.indicatorAI]} />}
      <View style={t.iconWrap}>
        <Text style={[t.icon, focused && t.iconActive, name === 'ai' && focused && t.iconAI]}>{cfg.icon}</Text>
        {!!badge && badge > 0 && (
          <View style={t.badge}>
            <Text style={t.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </View>
      {focused && <Text style={[t.label, t.labelActive, name === 'ai' && t.labelAI]}>{cfg.label}</Text>}
    </View>
  )
}

function TabBar({ state, descriptors, navigation }: any) {
  const { coursesBadge, podcastsBadge, clearCoursesBadge, clearPodcastsBadge } = useNewContent()
  return (
    <SafeAreaView edges={['bottom']} style={s.safeArea}>
      <MiniPlayer />
      <View style={s.bar}>
        {state.routes.map((route: any, index: number) => {
          const { options } = descriptors[route.key]
          const focused = state.index === index
          const badge = route.name === 'courses' ? coursesBadge : route.name === 'podcasts' ? podcastsBadge : 0
          return (
            <TouchableOpacity
              key={route.key}
              style={s.tabBtn}
              onPress={() => {
                Haptics.selectionAsync()
                if (route.name === 'courses') clearCoursesBadge()
                if (route.name === 'podcasts') clearPodcastsBadge()
                navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
                if (!focused) navigation.navigate(route.name)
              }}
              activeOpacity={0.7}
            >
              {options.tabBarIcon?.({ focused, color: focused ? colors.gold2 : colors.dim, size: 20, badge })}
            </TouchableOpacity>
          )
        })}
      </View>
    </SafeAreaView>
  )
}

export default function TabsLayout() {
  return (
    <NewContentProvider>
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="index"     options={{ tabBarIcon: ({ focused }: any) => <TabItem name="index" focused={focused} /> }} />
        <Tabs.Screen name="courses"   options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="courses" focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="community" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="community" focused={focused} /> }} />
        <Tabs.Screen name="coaching"  options={{ tabBarIcon: ({ focused }: any) => <TabItem name="coaching" focused={focused} /> }} />
        <Tabs.Screen name="resources" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="resources" focused={focused} /> }} />
        <Tabs.Screen name="affiliate" options={{ href: null }} />
        <Tabs.Screen name="profile"   options={{ tabBarIcon: ({ focused }: any) => <TabItem name="profile" focused={focused} /> }} />
        {/* Hidden from tab bar — accessible via navigation */}
        <Tabs.Screen name="ai"        options={{ href: null }} />
        <Tabs.Screen name="search"    options={{ href: null }} />
        <Tabs.Screen name="podcasts"  options={{ href: null }} />
        <Tabs.Screen name="league"    options={{ href: null }} />
      </Tabs>
    </NewContentProvider>
  )
}

const t = StyleSheet.create({
  item: { alignItems: 'center', gap: 2, paddingVertical: 4, paddingHorizontal: 1, position: 'relative' },
  indicator: {
    position: 'absolute', top: 0,
    width: 20, height: 2, borderRadius: 1,
    backgroundColor: colors.gold,
  },
  indicatorAI: { backgroundColor: colors.purple },
  iconWrap: { position: 'relative' },
  icon: { fontSize: 18, color: colors.dim },
  iconActive: { color: colors.gold2 },
  iconAI: { color: colors.purple },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: '#EF4444',
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: '#0A0A0A',
  },
  badgeText: { fontSize: 8, fontWeight: '900', color: '#fff', letterSpacing: 0 },
  label: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 0, color: colors.gold2 },
  labelActive: { color: colors.gold2 },
  labelAI: { color: colors.purple },
})

const s = StyleSheet.create({
  safeArea: { backgroundColor: colors.bg1, borderTopWidth: 1, borderTopColor: colors.border },
  bar: { flexDirection: 'row', height: 58, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})
