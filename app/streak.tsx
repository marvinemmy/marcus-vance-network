import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, Image } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { palette, fontFamily, fontSize, sp, radius } from '../lib/design'
import Icon from '../lib/Icon'
import { getServerStreak } from '../lib/analytics'
import { useCredits } from '../lib/CreditsContext'
import { api } from '../lib/api-client'
import { useLang } from '../lib/LanguageContext'
import { shareViewAsImage } from '../lib/shareCard'

/**
 * streak.tsx — PAGE STREAK dédiée (adaptée du parcours Duolingo, identité Marcus or/noir).
 * Réutilise l'existant, ne réécrit rien : streak réel SERVEUR (`analytics.getServerStreak`,
 * la même série que le gel et le rappel push), gems
 * (`CreditsContext`), et le VRAI gel via `POST /api/streak/freeze` (même endpoint que le
 * modal du Profil, 10 gems). Jamais d'emoji, jamais de chiffre fabriqué.
 *
 * Contenu : grande flamme + « {n} day streak! », carte Gel de streak (protéger 24h),
 * calendrier mensuel (jours de la série marqués), onglets Perso / Amis (Amis = invitation,
 * les friend-streaks ne sont pas encore un vrai système → pas de fausse donnée).
 * Ouvert depuis le badge streak de l'accueil.
 */

const FREEZE_COST = 10
// Le loup incarne l'état de la série : fier avec la flamme quand elle tient, déçu à zéro.
const WOLF_FLAME = require('../assets/mascot/wolf_flame.jpg')
const WOLF_SAD = require('../assets/mascot/wolf_sad.jpg')

export default function StreakScreen() {
  const { t } = useLang()
  const { gems, refresh: refreshGems } = useCredits()
  const [streak, setStreak] = useState(0)
  const [tab, setTab] = useState<'personal' | 'friends'>('personal')
  const [monthOffset, setMonthOffset] = useState(0)   // 0 = mois courant, -1 = précédent…
  const [freezing, setFreezing] = useState(false)
  const weekdays = useMemo(() => t.streakWeekdays.split(','), [t])
  // Réf de capture : le bloc « flamme + compteur » rendu en IMAGE pour le partage.
  const heroRef = useRef<any>(null)

  useEffect(() => { getServerStreak().then(setStreak).catch(() => {}) }, [])

  // Fenêtre de jours « en série » : les `streak` derniers jours jusqu'à aujourd'hui.
  const cal = useMemo(() => {
    const now = new Date()
    const view = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
    const year = view.getFullYear()
    const month = view.getMonth()
    const firstWeekday = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const isThisMonth = monthOffset === 0
    const today = now.getDate()
    const label = view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    // jour actif = dans le mois courant, ≤ aujourd'hui, et dans la fenêtre de série
    const activeFrom = today - streak + 1
    const cells: ({ d: number; active: boolean; today: boolean } | null)[] = []
    for (let i = 0; i < firstWeekday; i++) cells.push(null)
    for (let d = 1; d <= daysInMonth; d++) {
      const active = isThisMonth && streak > 0 && d <= today && d >= activeFrom
      cells.push({ d, active, today: isThisMonth && d === today })
    }
    return { label, cells }
  }, [monthOffset, streak])

  async function useFreeze() {
    if (freezing) return
    if (gems < FREEZE_COST) {
      Alert.alert(t.streakFreezeTitle, t.streakFreezeInsufficient.replace('{{n}}', String(gems)))
      return
    }
    setFreezing(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      await api('/api/streak/freeze', { method: 'POST' })
      refreshGems()
      Alert.alert(t.streakFreezeActivatedTitle, t.streakFreezeActivatedMsg)
    } catch (e: any) {
      Alert.alert(t.error, e?.message ?? t.streakFreezeError)
    } finally {
      setFreezing(false)
    }
  }

  function shareStreak() {
    // Partage l'IMAGE de la série (repli texte si le build n'a pas encore view-shot).
    const fallback = t.streakShareMsg.replace('{{n}}', String(streak))
    shareViewAsImage(heroRef, fallback, t.streakScreenTitle)
  }

  const hot = streak > 0

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      {/* En-tête : fermer · titre · partager */}
      <View style={s.header}>
        <TouchableOpacity style={s.hBtn} onPress={() => router.back()} accessibilityLabel={t.close}>
          <Icon name="close" size={22} />
        </TouchableOpacity>
        <Text style={s.hTitle}>{t.streakScreenTitle}</Text>
        <TouchableOpacity style={s.hBtn} onPress={shareStreak} accessibilityLabel={t.streakShareA11y}>
          <Icon name="share" size={20} />
        </TouchableOpacity>
      </View>

      {/* Onglets Perso / Amis */}
      <View style={s.tabs}>
        {(['personal', 'friends'] as const).map(k => (
          <TouchableOpacity key={k} style={s.tab} onPress={() => { Haptics.selectionAsync(); setTab(k) }}>
            <Text style={[s.tabText, tab === k && s.tabTextOn]}>{k === 'personal' ? t.streakTabPersonal : t.streakTabFriends}</Text>
            <View style={[s.tabBar, tab === k && s.tabBarOn]} />
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {tab === 'personal' ? (
          <>
            {/* Compteur + grande flamme (bloc capturé pour le partage image) */}
            <View ref={heroRef} collapsable={false} style={s.hero}>
              <View style={{ flex: 1 }}>
                <Text style={[s.bigNum, !hot && s.bigNumOff]}>{streak}</Text>
                <Text style={[s.bigLabel, !hot && s.bigLabelOff]}>{t.streakDayLabel}</Text>
              </View>
              <View style={[s.flameWrap, hot && s.flameWrapOn]}>
                <Image source={hot ? WOLF_FLAME : WOLF_SAD} style={s.heroWolf} />
              </View>
            </View>

            {/* Carte Gel de streak */}
            <View style={s.freezeCard}>
              <View style={s.freezeIcon}><Icon name="hexagon" size={26} active /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.freezeTitle}>{t.streakFreezeTitle}</Text>
                <Text style={s.freezeDesc}>
                  {t.streakFreezeDesc.replace('{{n}}', String(streak))}
                </Text>
              </View>
              <TouchableOpacity style={[s.freezeBtn, freezing && s.freezeBtnOff]} disabled={freezing} onPress={useFreeze}>
                <Icon name="gem" size={13} active />
                <Text style={s.freezeBtnText}>{FREEZE_COST}</Text>
              </TouchableOpacity>
            </View>

            {/* Calendrier */}
            <Text style={s.section}>{t.streakCalendarTitle}</Text>
            <View style={s.calCard}>
              <View style={s.calHead}>
                <TouchableOpacity style={s.calNav} onPress={() => setMonthOffset(o => o - 1)}><Icon name="back" size={18} /></TouchableOpacity>
                <Text style={s.calMonth}>{cal.label}</Text>
                <TouchableOpacity style={s.calNav} disabled={monthOffset >= 0} onPress={() => setMonthOffset(o => Math.min(0, o + 1))}>
                  <Icon name="next" size={18} active={monthOffset < 0} />
                </TouchableOpacity>
              </View>
              <View style={s.calGrid}>
                {weekdays.map((w, i) => <Text key={i} style={s.calWd}>{w}</Text>)}
                {cal.cells.map((c, i) => (
                  <View key={i} style={s.calCell}>
                    {c && (
                      <View style={[s.dayDot, c.active && s.dayDotOn, c.today && !c.active && s.dayToday]}>
                        {c.active
                          ? <Icon name="flame" size={18} active />
                          : <Text style={[s.dayNum, c.today && s.dayNumToday]}>{c.d}</Text>}
                      </View>
                    )}
                  </View>
                ))}
              </View>
            </View>
          </>
        ) : (
          // Onglet Amis — INVITATION réelle : mène à l'écran de parrainage (lien
          // marcusvance.com/join?ref=CODE désormais attribué de bout en bout). Inviter
          // un ami = croissance organique + les deux gagnent des crédits à l'activation.
          <View style={s.friends}>
            <View style={s.flameWrap}><Icon name="gift" size={48} active /></View>
            <Text style={s.friendsTitle}>{t.streakFriendsTitle}</Text>
            <Text style={s.friendsDesc}>{t.streakFriendsDesc}</Text>
            <TouchableOpacity style={s.inviteBtn} onPress={() => { Haptics.selectionAsync(); router.push('/referral' as any) }}>
              <Text style={s.inviteText}>{t.streakFindFriends}</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: sp[4], height: 52 },
  hBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  hTitle: { flex: 1, textAlign: 'center', color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.h4 },

  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  tab: { flex: 1, alignItems: 'center', paddingTop: sp[2] },
  tabText: { color: palette.muted, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm, letterSpacing: 0.6, paddingBottom: sp[2] },
  tabTextOn: { color: palette.brand },
  tabBar: { height: 2, width: '100%', backgroundColor: 'transparent' },
  tabBarOn: { backgroundColor: palette.brand },

  scroll: { padding: sp[4], paddingBottom: sp[10] },

  hero: { flexDirection: 'row', alignItems: 'center', padding: sp[4], backgroundColor: palette.surface1, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
  bigNum: { color: palette.brand, fontFamily: fontFamily.sansBlack, fontSize: 72, lineHeight: 78 },
  bigNumOff: { color: palette.surface4 },
  bigLabel: { color: palette.brand, fontFamily: fontFamily.sansXBold, fontSize: fontSize.h3 },
  bigLabelOff: { color: palette.muted },
  flameWrap: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface2, overflow: 'hidden' },
  heroWolf: { width: 100, height: 100, borderRadius: 50 },
  flameWrapOn: { backgroundColor: palette.brandFaint, borderWidth: 1.5, borderColor: palette.brand + '55' },

  freezeCard: { flexDirection: 'row', alignItems: 'center', gap: sp[3], backgroundColor: palette.surface1, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border, borderRadius: radius.lg, padding: sp[4], marginTop: sp[3] },
  freezeIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.info + '18' },
  freezeTitle: { color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg },
  freezeDesc: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, lineHeight: fontSize.xs * 1.4, marginTop: 2 },
  freezeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.brandFaint, borderWidth: 1, borderColor: palette.brand + '66', borderRadius: radius.full, paddingHorizontal: sp[3], paddingVertical: sp[2] },
  freezeBtnOff: { opacity: 0.5 },
  freezeBtnText: { color: palette.brandSubtle, fontFamily: fontFamily.sansBold, fontSize: fontSize.sm },

  section: { color: palette.fg, fontFamily: fontFamily.sansXBold, fontSize: fontSize.h4, marginTop: sp[6], marginBottom: sp[3] },
  calCard: { backgroundColor: palette.surface1, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border, borderRadius: radius.lg, padding: sp[4] },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: sp[3] },
  calNav: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  calMonth: { color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg, textTransform: 'capitalize' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWd: { width: `${100 / 7}%`, textAlign: 'center', color: palette.dim, fontFamily: fontFamily.sansSemibold, fontSize: fontSize.xs, paddingBottom: sp[2] },
  calCell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayDotOn: { backgroundColor: palette.brandFaint },
  dayToday: { borderWidth: 1.5, borderColor: palette.brand + '77' },
  dayNum: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.sm },
  dayNumToday: { color: palette.brand, fontFamily: fontFamily.sansBold },

  friends: { alignItems: 'center', paddingTop: sp[10], gap: sp[4] },
  friendsTitle: { color: palette.fg, fontFamily: fontFamily.sansXBold, fontSize: fontSize.h3, textAlign: 'center' },
  friendsDesc: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.md, textAlign: 'center', lineHeight: fontSize.md * 1.5, paddingHorizontal: sp[4] },
  inviteBtn: { backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[8], paddingVertical: sp[3], marginTop: sp[2] },
  inviteText: { color: palette.onBrand, fontFamily: fontFamily.sansXBold, fontSize: fontSize.md, letterSpacing: 0.5 },
})
