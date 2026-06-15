import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Tabs, router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { colors } from '../../lib/theme'
import { NewContentProvider, useNewContent } from '../../lib/NewContentContext'
import { useLang } from '../../lib/LanguageContext'
import MiniPlayer from '../../components/MiniPlayer'

const TABS = [
  { name: 'index',     icon: '⌂',  iconActive: '⌂',  labelKey: 'navHome',      label: 'Accueil' },
  { name: 'courses',   icon: '▤',  iconActive: '▤',  labelKey: 'navCourses',   label: 'Cours' },
  { name: 'coaching',  icon: '◆',  iconActive: '◆',  labelKey: 'navCoaching',  label: 'Coaching' },
  { name: 'resources', icon: '▦',  iconActive: '▦',  labelKey: 'navResources', label: 'Ressources' },
  { name: 'affiliate', icon: '◈',  iconActive: '◈',  labelKey: 'navAffiliate', label: 'Affiliation' },
  { name: 'community', icon: '◎',  iconActive: '◎',  labelKey: 'navCommunity', label: 'Communauté' },
  { name: 'podcasts',  icon: '◉',  iconActive: '◉',  labelKey: 'navPodcasts',  label: 'Podcasts' },
  { name: 'profile',   icon: '◯',  iconActive: '◉',  labelKey: 'navProfile',   label: 'Profil' },
]

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const { t } = useLang()
  const tab = TABS.find(tb => tb.name === name)
  if (!tab) return null
  const label = (t as any)[tab.labelKey] ?? tab.label ?? name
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
      {focused && <Text style={[ti.label, ti.labelActive]} numberOfLines={1}>{label}</Text>}
    </View>
  )
}

function TabBar({ state, descriptors, navigation }: any) {
  const { coursesBadge, podcastsBadge, clearCoursesBadge, clearPodcastsBadge } = useNewContent()
  return (
    <SafeAreaView edges={['bottom']} style={s.wrapper}>
      <MiniPlayer />
      <View style={s.bar}>
        {state.routes.map((route: any, index: number) => {
          const { options } = descriptors[route.key]
          if (!options.tabBarIcon) return null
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
              {options.tabBarIcon({ focused, badge })}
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
        <Tabs.Screen name="index"     options={{ tabBarIcon: ({ focused }: any) => <TabItem name="index"     focused={focused} /> }} />
        <Tabs.Screen name="courses"   options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="courses"   focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="coaching"  options={{ tabBarIcon: ({ focused }: any) => <TabItem name="coaching"  focused={focused} /> }} />
        <Tabs.Screen name="resources" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="resources" focused={focused} /> }} />
        <Tabs.Screen name="affiliate" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="affiliate" focused={focused} /> }} />
        <Tabs.Screen name="community" options={{ tabBarIcon: ({ focused }: any) => <TabItem name="community" focused={focused} /> }} />
        <Tabs.Screen name="podcasts"  options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="podcasts"  focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="profile"   options={{ tabBarIcon: ({ focused }: any) => <TabItem name="profile"   focused={focused} /> }} />
        <Tabs.Screen name="ai"        options={{ href: null }} />
        <Tabs.Screen name="search"    options={{ href: null }} />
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
    backgroundColor: colors.gold,
  },
  iconWrap: { position: 'relative' },
  icon: { fontSize: 20, color: colors.dim },
  iconActive: { color: colors.gold2 },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: colors.gold2,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: '#0A0A0A',
  },
  badgeText: { fontSize: 8, fontWeight: '900', color: '#0A0A0A' },
  label: { fontFamily: 'Courier New', fontSize: 9, color: colors.dim, letterSpacing: 0.3, textAlign: 'center' },
  labelActive: { color: colors.gold2, fontWeight: '700' },
})

const s = StyleSheet.create({
  wrapper: { backgroundColor: colors.bg1, borderTopWidth: 1, borderTopColor: colors.border },
  bar: { flexDirection: 'row', height: 62, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})
