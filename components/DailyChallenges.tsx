import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import * as Haptics from 'expo-haptics'
import { getDailyProgressServer, setDailyGoalServer, type DailyProgress } from '../lib/analytics'
import { useLang } from '../lib/LanguageContext'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'
import Icon, { type IconName } from '../lib/Icon'

/**
 * Carte « Défis du jour » (rétention, idée SkillQuest). Lit l'activité RÉELLE du jour
 * DÉRIVÉE côté SERVEUR (getDailyProgressServer → /api/daily-challenges : leçons +
 * quiz réussis aujourd'hui), cohérente multi-appareils. Aucun chiffre fabriqué. 3 défis :
 * terminer une leçon, réussir un quiz, atteindre l'objectif quotidien de leçons.
 * `refreshKey` : passer une valeur qui change au focus de l'écran pour recharger.
 */
export default function DailyChallenges({ refreshKey, style }: { refreshKey?: number; style?: any }) {
  const { t } = useLang()
  const [p, setP] = useState<DailyProgress | null>(null)

  useEffect(() => {
    let alive = true
    getDailyProgressServer().then(d => { if (alive) setP(d) }).catch(() => {})
    return () => { alive = false }
  }, [refreshKey])

  async function cycleGoal() {
    if (!p) return
    const next = p.goal >= 5 ? 1 : p.goal + 1
    Haptics.selectionAsync()
    await setDailyGoalServer(next)
    setP(await getDailyProgressServer())
  }

  if (!p) return null

  const challenges: { ic: IconName; label: string; done: boolean; onPress: undefined | (() => void) }[] = [
    { ic: 'book', label: t.dcLesson, done: p.lessons >= 1, onPress: undefined },
    { ic: 'edit', label: t.dcQuiz, done: p.quizzesPassed >= 1, onPress: undefined },
    { ic: 'target', label: t.dcGoal.replace('{{n}}', String(p.goal)), done: p.lessons >= p.goal, onPress: cycleGoal },
  ]
  const doneCount = challenges.filter(c => c.done).length

  return (
    <View style={[s.card, style]}>
      <View style={s.header}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: sp[2] }}>
          <Icon name="bolt" size={16} />
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{t.dailyChallengesTitle}</Text>
            {/* Utilité EXPLICITE : pourquoi revenir chaque jour (rétention / série). */}
            <Text style={s.subtitle} numberOfLines={1}>
              {doneCount >= 3
                ? ((t as any).dcAllDone ?? 'Tout est fait — reviens demain !')
                : ((t as any).dcSubtitle ?? 'Reviens chaque jour · garde ta série vivante')}
            </Text>
          </View>
        </View>
        <Text style={[s.count, doneCount >= 3 && s.countDone]}>{doneCount}/3</Text>
      </View>
      <View style={s.list}>
        {challenges.map((c, i) => {
          const Row: any = c.onPress ? TouchableOpacity : View
          return (
            <Row key={i} style={s.row} onPress={c.onPress} activeOpacity={0.6}>
              <View style={s.icon}><Icon name={c.ic} size={17} active={c.done} /></View>
              <Text style={[s.label, c.done && s.labelDone]}>{c.label}</Text>
              {c.onPress && !c.done && <Icon name="edit" size={12} color={palette.dim} style={{ marginRight: sp[1] }} />}
              <View style={[s.check, c.done && s.checkDone]}>
                {c.done && <Icon name="check" size={12} color={GREEN} />}
              </View>
            </Row>
          )
        })}
      </View>
    </View>
  )
}

const GREEN = palette.positive
const s = StyleSheet.create({
  card: {
    backgroundColor: palette.surface1, borderWidth: 1, borderColor: palette.border,
    borderRadius: radius.lg, padding: sp[4], gap: sp[3],
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: fontSize.sm, fontFamily: fontFamily.sansBold, color: palette.fg },
  subtitle: { fontSize: fontSize.micro, fontFamily: fontFamily.sans, color: palette.muted, marginTop: 1 },
  count: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, letterSpacing: 1 },
  countDone: { color: palette.positive },
  list: { gap: sp[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: sp[3] },
  icon: { width: 26, alignItems: 'center' },
  label: { flex: 1, fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },
  labelDone: { color: palette.fg },
  adjust: { fontSize: fontSize.caption, color: palette.dim, marginRight: sp[1] },
  check: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: palette.border,
    alignItems: 'center', justifyContent: 'center',
  },
  checkDone: { backgroundColor: GREEN + '22', borderColor: GREEN },
  checkMark: { fontSize: fontSize.caption, fontFamily: fontFamily.sansBold },
  checkMarkDone: { color: GREEN },
})
