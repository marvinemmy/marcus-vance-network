import { View, ScrollView, StyleSheet, StyleProp, ViewStyle } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { Edge } from 'react-native-safe-area-context'
import type { RefreshControlProps } from 'react-native'
import { palette, sp } from '../../lib/design'

/**
 * Screen — conteneur standard de tous les écrans Marcus.
 *
 * Uniformise ce que chaque écran refaisait à la main : SafeAreaView (edges top),
 * fond `palette.bg`, en-tête optionnel (slot `header`, typiquement <ScreenHeader>),
 * et corps `ScrollView` (scroll=true) ou `View` (scroll=false, pour les écrans
 * portés par une FlatList/SectionList qu'on passe en `children`).
 *
 * `padded` ajoute le padding horizontal standard au corps.
 * Les props de scroll (`refreshControl`, `contentContainerStyle`) sont passées
 * au ScrollView quand `scroll` est vrai.
 */
type Props = {
  children: React.ReactNode
  header?: React.ReactNode
  scroll?: boolean
  padded?: boolean
  edges?: readonly Edge[]
  style?: StyleProp<ViewStyle>
  contentContainerStyle?: StyleProp<ViewStyle>
  refreshControl?: React.ReactElement<RefreshControlProps>
  showsVerticalScrollIndicator?: boolean
}

export default function Screen({
  children,
  header,
  scroll = false,
  padded = false,
  edges = ['top'],
  style,
  contentContainerStyle,
  refreshControl,
  showsVerticalScrollIndicator = false,
}: Props) {
  const bodyPad = padded ? s.padded : undefined

  return (
    <SafeAreaView style={[s.root, style]} edges={edges}>
      {header}
      {scroll ? (
        <ScrollView
          contentContainerStyle={[s.scrollContent, bodyPad, contentContainerStyle]}
          refreshControl={refreshControl}
          showsVerticalScrollIndicator={showsVerticalScrollIndicator}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.flex, bodyPad]}>{children}</View>
      )}
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: sp[10] },
  padded: { paddingHorizontal: sp[5] },
})
