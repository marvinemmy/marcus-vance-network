import { useEffect, useState } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { getDailyProgress, type DailyProgress } from '../lib/analytics'
import { useLang } from '../lib/LanguageContext'
import { palette, fontSize, fontFamily, sp, radius } from '../lib/design'

/**
 * Carte « Défis du jour » (rétention, idée SkillQuest). Lit l'activité RÉELLE du
 * jour (SecureStore via getDailyProgress) — aucun chiffre fabriqué. 3 défis :
 * terminer une leçon, réussir un quiz, atteindre l'objectif quotidien de leçons.
 * `refreshKey` : passer une valeur qui change au focus de l'écran pour recharger.
 */
export default function DailyChallenges({ refreshKey, style }: { refreshKey?: number; style?: any }) {
  const { t } = useLang()
  const [p, setP] = useState<DailyProgress | null>(null)

  useEffect(() => {
    let alive = true
    getDailyProgress().then(d => { if (alive) setP(d) }).catch(() => {})
    return () => { alive = false }
  }, [refreshKey])

  if (!p) return null

  const challenges = [
    { icon: '📖', label: t.dcLesson, done: p.lessons >= 1 },
    { icon: '📝', label: t.dcQuiz, done: p.quizzesPassed >= 1 },
    { icon: '🎯', label: t.dcGoal.replace('{{n}}', String(p.goal)), done: p.lessons >= p.goal },
  ]
  const doneCount = challenges.filter(c => c.done).length

  return (
    <View style={[s.card, style]}>
      <View style={s.header}>
        <Text style={s.title}>⚡ {t.dailyChallengesTitle}</Text>
        <Text style={s.count}>{doneCount}/3</Text>
      </View>
      <View style={s.list}>
        {challenges.map((c, i) => (
          <View key={i} style={s.row}>
            <Text style={[s.icon, c.done && s.iconDone]}>{c.icon}</Text>
            <Text style={[s.label, c.done && s.labelDone]}>{c.label}</Text>
            <View style={[s.check, c.done && s.checkDone]}>
              <Text style={[s.checkMark, c.done && s.checkMarkDone]}>{c.done ? '✓' : ''}</Text>
            </View>
          </View>
        ))}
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
  count: { fontFamily: fontFamily.mono, fontSize: fontSize.caption, color: palette.brandLight, letterSpacing: 1 },
  list: { gap: sp[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: sp[3] },
  icon: { fontSize: fontSize.md, width: 26, textAlign: 'center', opacity: 0.5 },
  iconDone: { opacity: 1 },
  label: { flex: 1, fontSize: fontSize.xs, color: palette.muted, fontFamily: fontFamily.sans },
  labelDone: { color: palette.fg },
  check: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: palette.border,
    alignItems: 'center', justifyContent: 'center',
  },
  checkDone: { backgroundColor: GREEN + '22', borderColor: GREEN },
  checkMark: { fontSize: fontSize.caption, fontFamily: fontFamily.sansBold },
  checkMarkDone: { color: GREEN },
})
