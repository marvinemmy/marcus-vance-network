import { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Modal, Pressable } from 'react-native'
import { Tabs, router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { colors } from '../../lib/theme'
import { NewContentProvider, useNewContent } from '../../lib/NewContentContext'
import { useLang } from '../../lib/LanguageContext'
import MiniPlayer from '../../components/MiniPlayer'

const ICONS: Record<string, string> = {
  index: '⌂', courses: '▶', podcasts: '◉', coaching: '◆', profile: '◯',
}

const MORE_ITEMS = [
  { key: 'community', icon: '👥', label: 'Communauté' },
  { key: 'ai',        icon: '🧠', label: 'Assistant IA' },
  { key: 'league',    icon: '⚜', label: 'Ligue' },
  { key: 'resources', icon: '📚', label: 'Ressources' },
  { key: 'affiliate', icon: '🔗', label: 'Affiliation' },
  { key: 'search',    icon: '🔍', label: 'Recherche' },
]

function TabItem({ name, focused, badge }: { name: string; focused: boolean; badge?: number }) {
  const { t } = useLang()
  const LABELS: Record<string, string> = {
    index: t.navHome, courses: t.navCourses, podcasts: t.navPodcasts, coaching: t.navCoaching, profile: t.navProfile,
  }
  const icon = ICONS[name] ?? '·'
  const label = LABELS[name] ?? name
  return (
    <View style={ti.item}>
      {focused && <View style={ti.indicator} />}
      <View style={ti.iconWrap}>
        <Text style={[ti.icon, focused && ti.iconActive]}>{icon}</Text>
        {!!badge && badge > 0 && (
          <View style={ti.badge}>
            <Text style={ti.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </View>
      {focused && <Text style={ti.label}>{label}</Text>}
    </View>
  )
}

function MoreModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  function go(key: string) {
    Haptics.selectionAsync()
    onClose()
    router.push(`/(tabs)/${key}` as any)
  }
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={mm.backdrop} onPress={onClose}>
        <Pressable style={mm.sheet} onPress={e => e.stopPropagation()}>
          <View style={mm.handle} />
          <Text style={mm.title}>EXPLORER</Text>
          <View style={mm.grid}>
            {MORE_ITEMS.map(item => (
              <TouchableOpacity key={item.key} style={mm.cell} onPress={() => go(item.key)} activeOpacity={0.7}>
                <View style={mm.cellIcon}><Text style={mm.cellIconText}>{item.icon}</Text></View>
                <Text style={mm.cellLabel}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function TabBar({ state, descriptors, navigation }: any) {
  const { coursesBadge, podcastsBadge, clearCoursesBadge, clearPodcastsBadge } = useNewContent()
  const [showMore, setShowMore] = useState(false)
  return (
    <SafeAreaView edges={['bottom']} style={s.wrapper}>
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
        {/* More button */}
        <TouchableOpacity style={s.tabBtn} onPress={() => { Haptics.selectionAsync(); setShowMore(true) }} activeOpacity={0.7}>
          <View style={ti.item}>
            <View style={ti.iconWrap}>
              <Text style={[ti.icon, showMore && ti.iconActive]}>···</Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>
      <MoreModal visible={showMore} onClose={() => setShowMore(false)} />
    </SafeAreaView>
  )
}

export default function TabsLayout() {
  return (
    <NewContentProvider>
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="index"     options={{ tabBarIcon: ({ focused }: any) => <TabItem name="index" focused={focused} /> }} />
        <Tabs.Screen name="courses"   options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="courses" focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="podcasts"  options={{ tabBarIcon: ({ focused, badge }: any) => <TabItem name="podcasts" focused={focused} badge={badge} /> }} />
        <Tabs.Screen name="coaching"  options={{ tabBarIcon: ({ focused }: any) => <TabItem name="coaching" focused={focused} /> }} />
        <Tabs.Screen name="profile"   options={{ tabBarIcon: ({ focused }: any) => <TabItem name="profile" focused={focused} /> }} />
        <Tabs.Screen name="community" options={{ href: null }} />
        <Tabs.Screen name="resources" options={{ href: null }} />
        <Tabs.Screen name="affiliate" options={{ href: null }} />
        <Tabs.Screen name="ai"        options={{ href: null }} />
        <Tabs.Screen name="search"    options={{ href: null }} />
        <Tabs.Screen name="league"    options={{ href: null }} />
      </Tabs>
    </NewContentProvider>
  )
}

const ti = StyleSheet.create({
  item: { alignItems: 'center', gap: 2, paddingVertical: 4, paddingHorizontal: 1, position: 'relative' },
  indicator: {
    position: 'absolute', top: 0,
    width: 20, height: 2, borderRadius: 1,
    backgroundColor: colors.gold,
  },
  iconWrap: { position: 'relative' },
  icon: { fontSize: 18, color: colors.dim },
  iconActive: { color: colors.gold2 },
  badge: {
    position: 'absolute', top: -4, right: -8,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: colors.gold2,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5, borderColor: '#0A0A0A',
  },
  badgeText: { fontSize: 8, fontWeight: '900', color: '#0A0A0A', letterSpacing: 0 },
  label: { fontFamily: 'Courier New', fontSize: 7, letterSpacing: 0, color: colors.gold2 },
})

const s = StyleSheet.create({
  wrapper: { backgroundColor: colors.bg1, borderTopWidth: 1, borderTopColor: colors.border },
  bar: { flexDirection: 'row', height: 58, width: '100%', justifyContent: 'space-evenly', alignItems: 'stretch' },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0 },
})

const mm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg1, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingBottom: 40, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center', marginBottom: 20 },
  title: { fontFamily: 'Courier New', fontSize: 9, letterSpacing: 3, color: colors.gold2, marginBottom: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: {
    width: '30%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
    borderRadius: 16, gap: 8,
  },
  cellIcon: {
    width: 44, height: 44, borderRadius: 12,
    backgroundColor: 'rgba(196,150,58,0.1)', borderWidth: 1, borderColor: 'rgba(196,150,58,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  cellIconText: { fontSize: 20 },
  cellLabel: { fontFamily: 'Courier New', fontSize: 9, color: colors.muted, letterSpacing: 0.3, textAlign: 'center' },
})
