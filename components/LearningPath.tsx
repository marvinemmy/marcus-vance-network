import { Fragment, useMemo } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import { palette, fontFamily, fontSize, sp, radius } from '../lib/design'
import Icon, { type IconName } from '../lib/Icon'
import { useLang } from '../lib/LanguageContext'

/**
 * LearningPath.tsx — le CHEMIN d'apprentissage façon Duolingo, mais en identité MARCUS :
 * BLACK & GOLD (jamais l'arc-en-ciel Duolingo, jamais d'emoji). Un cours = ses sections
 * (unités) → ses leçons (nœuds) posés sur un chemin sinueux vertical.
 *
 * États d'un nœud, lus de la VRAIE progression (aucun chiffre fabriqué) :
 *  - terminé  : cercle plein doré + coche
 *  - actif    : 1re leçon non terminée → cercle doré surélevé + bulle « START +XP »
 *  - à venir  : cercle contour doré discret (PAS verrouillé — Marcus laisse l'accès libre)
 * Les unités alternent deux tons d'or (variation « color-codée » qui reste or/noir).
 * Présentational pur : la donnée et la navigation viennent du parent.
 */

export type PathLesson = { id: string; title: string; lesson_type?: string | null; quiz_count?: number }
export type PathSection = { id: string; title: string; lessons: PathLesson[] }

type Props = {
  sections: PathSection[]
  progress: Record<string, boolean>   // lessonId -> terminé
  unlocked?: boolean
  onNodePress: (lessonId: string, title: string) => void
  xpPerLesson?: number
}

// Zigzag : décalage horizontal par index (motif doux, répété).
const ZIG = [0, 1, 1.7, 1, 0, -1, -1.7, -1]

// TRACÉ reliant deux nœuds consécutifs d'une unité : c'est LA signature d'un chemin façon
// Duolingo (sans lui, des cercles flottants). Pointillé décoratif en or sombre (`brandDim`,
// « décor seul »), géométrie DÉTERMINISTE : on interpole entre l'offset x du nœud précédent
// (`from`) et celui du nœud courant (`to`) sur une hauteur FIXE — aucune mesure de layout, donc
// rien qui puisse casser à l'exécution. Purement visuel : `pointerEvents="none"`.
const TRAIL_H = 30
const TRAIL_DOTS = 4
const DOT = 8
function Trail({ from, to }: { from: number; to: number }) {
  return (
    <View style={s.trail} pointerEvents="none">
      {Array.from({ length: TRAIL_DOTS }).map((_, i) => {
        const t = (i + 1) / (TRAIL_DOTS + 1)
        const x = from + (to - from) * t
        const y = t * TRAIL_H
        return <View key={i} style={[s.trailDot, { top: y, transform: [{ translateX: x - DOT / 2 }] }]} />
      })}
    </View>
  )
}

function nodeIcon(l: PathLesson, state: 'done' | 'active' | 'todo'): IconName {
  if (state === 'done') return 'check'
  if ((l.quiz_count ?? 0) > 0 || l.lesson_type === 'quiz') return 'edit'
  const tp = (l.lesson_type ?? '').toLowerCase()
  if (tp.includes('audio') || tp.includes('podcast')) return 'headphones'
  if (tp.includes('video')) return 'play'
  return 'star'
}

export default function LearningPath({ sections, progress, unlocked = true, onNodePress, xpPerLesson = 10 }: Props) {
  const { t } = useLang()
  const { width } = useWindowDimensions()
  const amp = Math.min(width * 0.2, 82)

  // Ordre à plat pour trouver LA leçon active (1re non terminée sur tout le cours).
  const activeId = useMemo(() => {
    for (const s of sections) for (const l of s.lessons) if (!progress[l.id]) return l.id
    return null   // tout terminé
  }, [sections, progress])

  let flatIndex = -1

  return (
    <View style={s.wrap}>
      {sections.map((sec, si) => {
        const gold = si % 2 === 0 ? palette.brand : palette.brandLight
        const done = sec.lessons.filter(l => progress[l.id]).length
        return (
          <View key={sec.id} style={s.section}>
            {/* Bandeau d'unité — or plein sur noir */}
            <View style={[s.banner, { backgroundColor: gold }]}>
              <Text style={s.bannerEyebrow}>{t.lpUnit.replace('{{n}}', String(si + 1))}</Text>
              <Text style={s.bannerTitle} numberOfLines={2}>{sec.title}</Text>
              <Text style={s.bannerMeta}>{t.lpLessonsProgress.replace('{{done}}', String(done)).replace('{{total}}', String(sec.lessons.length))}</Text>
            </View>

            {sec.lessons.map((l, li) => {
              flatIndex++
              const isDone = !!progress[l.id]
              const isActive = l.id === activeId
              const state: 'done' | 'active' | 'todo' = isDone ? 'done' : isActive ? 'active' : 'todo'
              const dx = ZIG[flatIndex % ZIG.length] * amp
              // Tracé vers le nœud précédent — dans l'UNITÉ seulement (le bandeau sépare les unités).
              const prevDx = li === 0 ? null : ZIG[(flatIndex - 1) % ZIG.length] * amp
              return (
                <Fragment key={l.id}>
                {prevDx !== null && <Trail from={prevDx} to={dx} />}
                <View style={[s.nodeRow, { transform: [{ translateX: dx }] }]}>
                  {isActive && (
                    <View style={[s.startBubble, { borderColor: gold }]}>
                      <Text style={[s.startText, { color: gold }]}>{t.lpStart}</Text>
                      <Text style={s.startXp}>{t.lpXp.replace('{{xp}}', String(xpPerLesson))}</Text>
                      <View style={[s.startTail, { borderTopColor: palette.surface1 }]} />
                    </View>
                  )}
                  <TouchableOpacity
                    activeOpacity={unlocked ? 0.85 : 1}
                    disabled={!unlocked}
                    onPress={() => { if (!unlocked) return; Haptics.selectionAsync(); onNodePress(l.id, l.title) }}
                    accessibilityRole="button"
                    accessibilityLabel={l.title}
                    accessibilityState={{ disabled: !unlocked }}
                  >
                    <View style={[
                      s.node,
                      isDone && { backgroundColor: gold, borderColor: gold },
                      isActive && { backgroundColor: palette.surface2, borderColor: gold, borderWidth: 3 },
                      state === 'todo' && s.nodeTodo,
                    ]}>
                      <Icon name={nodeIcon(l, state)} size={26} active={isDone} />
                    </View>
                  </TouchableOpacity>
                  <Text style={[s.nodeLabel, isActive && { color: gold }]} numberOfLines={1}>{l.title}</Text>
                </View>
                </Fragment>
              )
            })}

            {/* Jalon de fin d'unité : trophée doré quand tout est terminé */}
            {sec.lessons.length > 0 && done === sec.lessons.length && (
              <View style={s.nodeRow}>
                <View style={[s.node, s.trophy, { borderColor: gold }]}>
                  <Icon name="trophy" size={26} active />
                </View>
              </View>
            )}
          </View>
        )
      })}
    </View>
  )
}

const NODE = 66
const s = StyleSheet.create({
  wrap: { paddingBottom: sp[8] },
  section: { marginBottom: sp[4] },

  banner: { borderRadius: radius.lg, paddingVertical: sp[3], paddingHorizontal: sp[4], marginBottom: sp[5], marginHorizontal: sp[2] },
  bannerEyebrow: { color: palette.onBrand, fontFamily: fontFamily.sansBlack, fontSize: fontSize.mini, letterSpacing: 1.2, opacity: 0.8 },
  bannerTitle: { color: palette.onBrand, fontFamily: fontFamily.sansXBold, fontSize: fontSize.h4, marginTop: 2 },
  bannerMeta: { color: palette.onBrand, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs, opacity: 0.8, marginTop: 4 },

  // Tracé pointillé entre nœuds : pleine largeur, hauteur fixe, dots absolus centrés (left 50% + dx).
  trail: { alignSelf: 'stretch', height: TRAIL_H, marginBottom: sp[1] },
  trailDot: { position: 'absolute', left: '50%', width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: palette.brandDim },

  nodeRow: { alignItems: 'center', marginBottom: sp[5] },
  node: {
    width: NODE, height: NODE, borderRadius: NODE / 2,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.surface3, borderWidth: 2, borderColor: palette.surface4,
    // léger relief façon « bouton 3D » sobre
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 0, elevation: 4,
  },
  nodeTodo: { backgroundColor: palette.surface2, borderColor: palette.border },
  trophy: { backgroundColor: palette.brandFaint, borderWidth: 2 },
  nodeLabel: { color: palette.muted, fontFamily: fontFamily.sansSemibold, fontSize: fontSize.xs, marginTop: sp[2], maxWidth: 140, textAlign: 'center' },

  startBubble: {
    backgroundColor: palette.surface1, borderWidth: 1.5, borderRadius: radius.md,
    paddingVertical: sp[2], paddingHorizontal: sp[4], marginBottom: sp[2], alignItems: 'center',
  },
  startText: { fontFamily: fontFamily.sansBlack, fontSize: fontSize.sm, letterSpacing: 1 },
  startXp: { color: palette.muted, fontFamily: fontFamily.sansBold, fontSize: fontSize.micro, marginTop: 1 },
  startTail: {
    position: 'absolute', bottom: -7, alignSelf: 'center',
    width: 0, height: 0, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 7,
    borderLeftColor: 'transparent', borderRightColor: 'transparent',
  },
})
