import { useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Animated, Easing } from 'react-native'
import * as Haptics from 'expo-haptics'
import { palette, fontFamily, fontSize, sp, radius } from '../lib/design'
import Icon from '../lib/Icon'
import { dailyRewardApi, type DailyRewardStatus } from '../lib/api-client'
import { useCredits } from '../lib/CreditsContext'
import { useLang } from '../lib/LanguageContext'
import { dailyRewardStrings } from '../lib/dailyRewardStrings'
import RewardOverlay from './RewardOverlay'

/**
 * DailyChest — LE maillon d'INVESTISSEMENT VARIABLE de la boucle d'habitude.
 *
 * Un coffre réclamable 1×/jour dont la récompense (gems) est TIRÉE au sort côté
 * serveur (`/api/daily-reward/*`) — la récompense à ratio variable est le ressort le
 * plus addictif connu. On réutilise l'existant sans rien réécrire : la cinématique
 * `RewardOverlay kind="chest"` (coffre qui tremble puis éclate en pièces dorées) et le
 * solde de gems (`CreditsContext`). Aucune donnée fabriquée : montant, série et
 * jackpot viennent tous du serveur ; la carte ne s'affiche pas si l'état est indispo.
 *
 * Deux états : réclamable (bouton doré qui « respire ») / déjà pris (carte sobre,
 * « reviens demain » — l'anticipation fait partie de la boucle). `refreshKey` force un
 * re-fetch (ex. retour sur l'accueil).
 */
export default function DailyChest({ style, refreshKey = 0 }: { style?: any; refreshKey?: number }) {
  const { lang } = useLang()
  const str = dailyRewardStrings(lang)
  const { refresh: refreshGems } = useCredits()
  const [status, setStatus] = useState<DailyRewardStatus | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [reward, setReward] = useState<{ amount: number; jackpot: boolean } | null>(null)
  const pulse = useRef(new Animated.Value(0)).current

  useEffect(() => {
    let alive = true
    dailyRewardApi.status().then(s => { if (alive) setStatus(s) })
    return () => { alive = false }
  }, [refreshKey])

  // Le bouton d'ouverture « respire » tant qu'un coffre est à réclamer (appel à l'action).
  useEffect(() => {
    if (status?.can_claim) {
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]))
      loop.start()
      return () => loop.stop()
    }
  }, [status?.can_claim])

  async function claim() {
    if (claiming || !status?.can_claim) return
    setClaiming(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    try {
      const res = await dailyRewardApi.claim()
      setReward({ amount: res.amount, jackpot: res.is_jackpot })
      setStatus({ can_claim: false, claimed_today: true, amount: res.amount, claim_streak: res.claim_streak, next_jackpot_in: status.next_jackpot_in })
      refreshGems()
    } catch {
      // 409 (déjà réclamé, ex. autre appareil) ou réseau : on réaligne l'état réel.
      const fresh = await dailyRewardApi.status()
      setStatus(fresh)
    } finally {
      setClaiming(false)
    }
  }

  // État indisponible (réseau/vieux backend) : on n'affiche rien plutôt qu'une carte morte.
  if (!status) return null

  const ready = status.can_claim
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] })

  return (
    <>
      <View style={[s.card, ready && s.cardReady, style]}>
        <View style={[s.chestIcon, ready && s.chestIconOn]}>
          <Icon name="gift" size={26} active={ready} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{str.title}</Text>
          <Text style={s.subtitle}>{ready ? str.ready : str.claimed}</Text>
        </View>
        {ready ? (
          <Animated.View style={{ transform: [{ scale }] }}>
            <TouchableOpacity style={[s.btn, claiming && s.btnOff]} disabled={claiming} onPress={claim} activeOpacity={0.85}>
              <Text style={s.btnText}>{str.cta}</Text>
            </TouchableOpacity>
          </Animated.View>
        ) : (
          <View style={s.doneMark}><Icon name="check" size={16} active /></View>
        )}
      </View>

      <RewardOverlay
        visible={!!reward}
        variant="course"
        kind="chest"
        type="certificate"
        title={reward?.jackpot ? str.jackpotTitle : str.openedTitle}
        buttonLabel={str.great}
        count={reward?.amount ?? 0}
        countLabel={str.gemsUnit}
        onDismiss={() => setReward(null)}
      />
    </>
  )
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: sp[3],
    backgroundColor: palette.surface1, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border,
    borderRadius: radius.lg, padding: sp[4],
  },
  cardReady: { borderColor: palette.brand + '66', backgroundColor: palette.brandFaint },
  chestIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface2 },
  chestIconOn: { backgroundColor: palette.brand + '22' },
  title: { color: palette.fg, fontFamily: fontFamily.sansBold, fontSize: fontSize.lg },
  subtitle: { color: palette.muted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs, lineHeight: fontSize.xs * 1.4, marginTop: 2 },
  btn: { backgroundColor: palette.brand, borderRadius: radius.full, paddingHorizontal: sp[5], paddingVertical: sp[2] + 2 },
  btnOff: { opacity: 0.5 },
  btnText: { color: palette.onBrand, fontFamily: fontFamily.sansXBold, fontSize: fontSize.sm, letterSpacing: 0.4 },
  doneMark: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface2 },
})
