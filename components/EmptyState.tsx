import { useEffect, useRef } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Image, type ImageSourcePropType } from 'react-native'
import { palette, fontSize, fontFamily } from '../lib/design'
import Icon, { type IconName } from '../lib/Icon'
const colors = {
  bg: palette.bg, bg1: palette.surface1, bg2: palette.surface2,
  border: palette.border, fg: palette.fg, muted: palette.muted, dim: palette.dim,
  gold: palette.brand, gold2: palette.brandLight, gold3: palette.brandSubtle,
  // `info` (bleu) retiré : plus aucun variant ne s'en sert depuis que `search` est
  // repassé à l'or. Le laisser là invitait à repeindre un état vide en bleu.
  success: palette.positive, error: palette.negative,
}

type Props = {
  /** Glyphe de repli. Ignoré si `iconName` est fourni. */
  icon: string
  /** Icône SVG de marque (or). À préférer au glyphe : un emoji n'a pas de rendu garanti
   *  sur le parc Android et ne fait pas partie de l'identité or/noir. */
  iconName?: IconName
  title: string
  subtitle: string
  actionLabel?: string
  onAction?: () => void
  variant?: 'default' | 'search' | 'favorites' | 'locked' | 'empty' | 'mascot'
  // Optionnels (rétro-compatibles) : donnent une PERSONNALITÉ à l'état vide.
  // Un avatar de mascotte remplace le glyphe, et une phrase encourageante s'affiche
  // sous le sous-titre. Les appelants existants ne passent rien → aucun changement.
  mascotImage?: ImageSourcePropType
  encouragement?: string
}

const VARIANT_CONFIG = {
  default: { accent: colors.gold, ring: 'rgba(196,150,58,0.15)', dots: colors.gold2 },
  // `search` était BLEU (#60A5FA) : une seconde couleur de marque, contraire à l'or/noir.
  // Un état vide de recherche se distingue par son icône et son texte, pas par sa teinte.
  search:  { accent: colors.gold2, ring: 'rgba(232,184,75,0.14)', dots: colors.gold },
  favorites: { accent: '#FF6B8A', ring: 'rgba(255,107,138,0.15)', dots: '#FF6B8A' },
  locked: { accent: colors.gold2, ring: 'rgba(224,184,106,0.12)', dots: colors.muted },
  empty:  { accent: colors.muted, ring: 'rgba(245,245,240,0.06)', dots: colors.dim },
  // Variante discrète « mascot » : anneau doré chaud, pensée pour mascotImage/encouragement.
  mascot: { accent: colors.gold2, ring: 'rgba(232,184,75,0.14)', dots: colors.gold },
}

export default function EmptyState({ icon, iconName, title, subtitle, actionLabel, onAction, variant = 'default', mascotImage, encouragement }: Props) {
  const pulse = useRef(new Animated.Value(1)).current
  const fadeIn = useRef(new Animated.Value(0)).current
  const cfg = VARIANT_CONFIG[variant]

  useEffect(() => {
    Animated.timing(fadeIn, { toValue: 1, duration: 380, useNativeDriver: true }).start()
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 1800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: true }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [])

  return (
    <Animated.View style={[s.root, { opacity: fadeIn }]}>
      {/* Decorative outer ring */}
      <View style={[s.outerRing, { borderColor: cfg.ring }]}>
        {/* Decorative corner dots */}
        <View style={[s.dot, s.dotTL, { backgroundColor: cfg.dots }]} />
        <View style={[s.dot, s.dotTR, { backgroundColor: cfg.dots }]} />
        <View style={[s.dot, s.dotBL, { backgroundColor: cfg.dots }]} />
        <View style={[s.dot, s.dotBR, { backgroundColor: cfg.dots }]} />

        {/* Pulsing icon container — avatar mascotte si fourni, sinon icône de marque, sinon glyphe */}
        <Animated.View style={[s.iconOuter, { borderColor: cfg.ring, transform: [{ scale: pulse }] }]}>
          {mascotImage ? (
            <Image source={mascotImage} style={s.mascotImg} resizeMode="cover" />
          ) : (
            <View style={[s.iconInner, { backgroundColor: cfg.ring, borderColor: 'rgba(255,255,255,0.06)' }]}>
              {iconName ? <Icon name={iconName} size={30} /> : <Text style={s.icon}>{icon}</Text>}
            </View>
          )}
        </Animated.View>
      </View>

      {/* Decorative dashes below icon */}
      <View style={s.dashRow}>
        {[0, 1, 2].map(i => (
          <View key={i} style={[s.dash, { backgroundColor: cfg.dots, opacity: 0.3 + i * 0.15 }]} />
        ))}
      </View>

      <Text style={s.title}>{title}</Text>
      <Text style={s.subtitle}>{subtitle}</Text>

      {encouragement ? (
        <View style={[s.encourageChip, { borderColor: cfg.accent + '40' }]}>
          <Text style={[s.encourageText, { color: cfg.accent }]}>{encouragement}</Text>
        </View>
      ) : null}

      {actionLabel && onAction ? (
        <TouchableOpacity style={[s.btn, { borderColor: cfg.accent + '60' }]} onPress={onAction} activeOpacity={0.7}>
          <Text style={[s.btnText, { color: cfg.accent }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 40 },

  outerRing: {
    width: 140, height: 140, borderRadius: 70,
    borderWidth: 1, alignItems: 'center', justifyContent: 'center',
    marginBottom: 20, position: 'relative',
  },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 3 },
  dotTL: { top: 12, left: 12 },
  dotTR: { top: 12, right: 12 },
  dotBL: { bottom: 12, left: 12 },
  dotBR: { bottom: 12, right: 12 },

  iconOuter: {
    width: 100, height: 100, borderRadius: 50,
    borderWidth: 1, alignItems: 'center', justifyContent: 'center',
  },
  iconInner: {
    width: 78, height: 78, borderRadius: 39,
    borderWidth: 1, alignItems: 'center', justifyContent: 'center',
  },
  mascotImg: {
    width: 84, height: 84, borderRadius: 42,
    borderWidth: 1, borderColor: 'rgba(232,184,75,0.4)',
  },
  icon: { fontSize: 30 },

  dashRow: { flexDirection: 'row', gap: 6, marginBottom: 20 },
  dash: { width: 20, height: 2, borderRadius: 1 },

  title: { fontSize: 20, fontWeight: '900', color: colors.fg, letterSpacing: -0.5, marginBottom: 10, textAlign: 'center' },
  subtitle: { fontSize: 13, color: colors.muted, lineHeight: 20, textAlign: 'center', marginBottom: 28 },

  encourageChip: {
    borderWidth: 1, borderRadius: 100,
    paddingHorizontal: 16, paddingVertical: 8,
    marginTop: -12, marginBottom: 24, maxWidth: '90%',
  },
  encourageText: { fontSize: 12, fontFamily: fontFamily.sansMedium, textAlign: 'center', letterSpacing: 0.1 },

  btn: {
    borderWidth: 1, borderRadius: 100,
    paddingHorizontal: 28, paddingVertical: 13,
  },
  btnText: { fontFamily: 'Courier New', fontSize: 11, letterSpacing: 1.5, fontWeight: '600' },
})
