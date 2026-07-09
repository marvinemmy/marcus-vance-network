/**
 * Vignette de marque — le composant que `lib/thumbnail.ts` et `lib/categoryArt.ts` décrivent.
 *
 * Trois couches, dans cet ordre :
 *   1. tuile de fond or/noir de la catégorie, variante choisie par `seedKey` ;
 *   2. scrim sombre, pour que le sigil reste lisible sur n'importe quelle tuile ;
 *   3. sigil SVG dérivé de `seedKey` — c'est lui qui rend la vignette UNIQUE.
 *
 * Une image distante n'est affichée qu'à travers `brandArtwork()` : un hôte hors-marque
 * (l'artwork `realbizcourses.com` expiré, ses couvertures d'ebook bleues) ne franchit
 * jamais cette porte, même si l'appareil l'a en cache. Un `onError` retombe sur le sigil.
 *
 * Tout est déterministe et hors-ligne : même item → même vignette, sur tous les appareils.
 */
import React, { memo, useState } from 'react'
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Stop } from 'react-native-svg'

import { categoryArt } from '../lib/categoryArt'
import { palette } from '../lib/design'
import { initialsOf, liveArtwork, sigilFor, type Sigil } from '../lib/thumbnail'

// ── Géométrie des motifs ───────────────────────────────────────────────────────
// Toutes les formes vivent dans une viewBox 100×100 centrée en (50,50). `preserveAspectRatio`
// garde le sigil carré, que la vignette soit 16:9 (cours) ou 1:1 (podcasts).

const C = 50 // centre
const R = 44 // rayon utile

const polar = (angleDeg: number, radius: number): [number, number] => {
  const a = ((angleDeg - 90) * Math.PI) / 180
  return [C + radius * Math.cos(a), C + radius * Math.sin(a)]
}

/** Polygone régulier à `sides` côtés, rayon `radius`. */
const polygonPoints = (sides: number, radius: number): string =>
  Array.from({ length: sides }, (_, i) => polar((i * 360) / sides, radius).join(',')).join(' ')

/** Arc circulaire de `fromDeg` à `toDeg` (< 180°), en trait. */
const arcPath = (radius: number, fromDeg: number, toDeg: number): string => {
  const [x0, y0] = polar(fromDeg, radius)
  const [x1, y1] = polar(toDeg, radius)
  return `M${x0},${y0} A${radius},${radius} 0 0 1 ${x1},${y1}`
}

/** Rend le motif du sigil. `stroke`/`fill` reçoivent le dégradé or. */
function Motif({ sigil, stroke }: { sigil: Sigil; stroke: string }) {
  const { motif, count, strokeW } = sigil
  const common = { stroke, strokeWidth: strokeW, fill: 'none', strokeLinecap: 'round' as const }

  switch (motif) {
    case 'burst':
      return (
        <>
          <Circle cx={C} cy={C} r={7} {...common} />
          {Array.from({ length: count }, (_, i) => {
            const a = (i * 360) / count
            const [x0, y0] = polar(a, 14)
            const [x1, y1] = polar(a, R)
            return <Line key={i} x1={x0} y1={y0} x2={x1} y2={y1} {...common} />
          })}
        </>
      )

    case 'hex': {
      const rings = 2 + (count % 3) // 2..4 anneaux imbriqués
      return (
        <>
          {Array.from({ length: rings }, (_, i) => (
            <Polygon key={i} points={polygonPoints(6, R * (1 - i * 0.26))} {...common} />
          ))}
        </>
      )
    }

    case 'orbit':
      return (
        <>
          <Circle cx={C} cy={C} r={13} {...common} />
          <Circle cx={C} cy={C} r={R * 0.72} {...common} strokeOpacity={0.45} />
          {Array.from({ length: count }, (_, i) => {
            const [x, y] = polar((i * 360) / count, R * 0.72)
            return <Circle key={i} cx={x} cy={y} r={4.5} fill={stroke} />
          })}
        </>
      )

    case 'diamond': {
      const rings = 2 + (count % 3)
      return (
        <>
          {Array.from({ length: rings }, (_, i) => (
            <Polygon key={i} points={polygonPoints(4, R * (1 - i * 0.28))} {...common} />
          ))}
        </>
      )
    }

    case 'arcs':
      return (
        <>
          {Array.from({ length: count }, (_, i) => {
            const r = R * (0.32 + (i * 0.68) / count)
            return <Path key={i} d={arcPath(r, -70, 70)} {...common} />
          })}
          <Circle cx={C} cy={C} r={4} fill={stroke} />
        </>
      )

    case 'bars': {
      const gap = 3
      const w = (R * 2 - gap * (count - 1)) / count
      return (
        <>
          {Array.from({ length: count }, (_, i) => {
            // Hauteurs croissantes puis décroissantes : une silhouette, pas un histogramme plat.
            const t = (i + 1) / (count + 1)
            const h = R * (0.5 + Math.sin(t * Math.PI) * 0.85)
            const x = C - R + i * (w + gap) + w / 2
            return <Line key={i} x1={x} y1={C + R * 0.85} x2={x} y2={C + R * 0.85 - h} {...common} strokeWidth={w} />
          })}
        </>
      )
    }

    case 'chevron':
      return (
        <>
          {Array.from({ length: count }, (_, i) => {
            const y = C - R * 0.7 + (i * R * 1.5) / count
            const s = R * 0.62
            return <Path key={i} d={`M${C - s},${y + s * 0.55} L${C},${y} L${C + s},${y + s * 0.55}`} {...common} />
          })}
        </>
      )

    case 'lattice': {
      const n = Math.max(3, count - 1)
      const step = (R * 2) / n
      return (
        <G opacity={0.9}>
          {Array.from({ length: n + 1 }, (_, i) => {
            const p = C - R + i * step
            return (
              <React.Fragment key={i}>
                <Line x1={p} y1={C - R} x2={p} y2={C + R} {...common} strokeWidth={strokeW * 0.6} />
                <Line x1={C - R} y1={p} x2={C + R} y2={p} {...common} strokeWidth={strokeW * 0.6} />
              </React.Fragment>
            )
          })}
          <Polygon points={polygonPoints(4, R * 0.55)} {...common} strokeWidth={strokeW * 1.4} />
        </G>
      )
    }
  }
}

/** Le sigil complet : dégradé or, anneau de cadrage optionnel, motif tourné/mis à l'échelle. */
const SigilSvg = memo(function SigilSvg({ seedKey }: { seedKey: string }) {
  const sigil = sigilFor(seedKey)
  const gradId = `g${(sigil.rot << 3) ^ sigil.count ^ (sigil.flip ? 1 : 0)}${sigil.motif}`
  const top = sigil.flip ? palette.brand : palette.brandLight
  const bottom = sigil.flip ? palette.brandLight : palette.brand

  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
      <Defs>
        {/* `gradientUnits="userSpaceOnUse"` n'est PAS cosmétique. Par défaut un dégradé est
            exprimé dans la bounding box de l'élément qui le référence ; une ligne parfaitement
            verticale ou horizontale a une bbox de largeur (ou hauteur) NULLE, donc dégénérée,
            donc NON PEINTE. Les motifs `bars` (barres verticales) et `lattice` (grille) — 2 des
            8 motifs — disparaissaient entièrement, ne laissant que l'anneau : le « même cercle
            doré générique » signalé. En coordonnées d'espace utilisateur (la viewBox 0..100),
            le dégradé est indépendant de chaque forme, et l'emblème reçoit une rampe cohérente. */}
        <LinearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">
          <Stop offset="0" stopColor={top} />
          <Stop offset="1" stopColor={bottom} />
        </LinearGradient>
      </Defs>

      {sigil.ring && (
        <Circle cx={C} cy={C} r={47} stroke={`url(#${gradId})`} strokeWidth={1.2} fill="none" strokeOpacity={0.4} />
      )}

      <G transform={`rotate(${sigil.rot} ${C} ${C}) translate(${C} ${C}) scale(${sigil.scale}) translate(${-C} ${-C})`}>
        <Motif sigil={sigil} stroke={`url(#${gradId})`} />
      </G>
    </Svg>
  )
})

// ── Composant public ───────────────────────────────────────────────────────────

export type BrandThumbProps = {
  /** Clé stable de l'item (slug de cours, titre de série). Détermine la vignette. */
  seedKey: string
  category?: string | null
  subcategory?: string | null
  /** Artwork distant candidat. Affiché seulement s'il passe `brandArtwork()`. */
  artworkUrl?: string | null
  /** Titre : sert aux initiales (vignettes carrées) et à l'accessibilité. */
  label?: string | null
  /** Initiales en surimpression, sous le sigil (usage podcasts). */
  showInitials?: boolean
  /** Contenu personnalisé au centre (ex. glyphe propre d'un cours) — remplace le sigil. */
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
}

function BrandThumbImpl({
  seedKey,
  category,
  subcategory,
  artworkUrl,
  label,
  showInitials = false,
  children,
  style,
}: BrandThumbProps) {
  // On retient l'URL qui a échoué, pas un booléen : ce composant est mémoïsé et recyclé
  // dans des FlatList, et un `remoteFailed = true` collerait à l'item suivant.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const safeUrl = liveArtwork(artworkUrl, failedUrl)

  if (safeUrl) {
    return (
      <View style={[styles.root, style]}>
        <Image
          source={{ uri: safeUrl }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setFailedUrl(safeUrl)}
        />
      </View>
    )
  }

  return (
    <View
      style={[styles.root, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? undefined}
    >
      <Image
        source={categoryArt(category, subcategory, seedKey)}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.scrim} />
      <View style={styles.sigil}>{children ?? <SigilSvg seedKey={seedKey} />}</View>
      {showInitials && <Text style={styles.initials}>{initialsOf(label)}</Text>}
    </View>
  )
}

/** Mémoïsé : une FlatList de 1456 cours ne doit pas re-dessiner les SVG à chaque scroll. */
export default memo(BrandThumbImpl)

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    backgroundColor: palette.surface1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5,6,9,0.62)' },
  // Le sigil n'occupe pas toute la vignette : une marge le fait respirer comme un emblème.
  sigil: { ...StyleSheet.absoluteFillObject, margin: '14%' },
  initials: {
    position: 'absolute',
    bottom: 6,
    right: 8,
    color: palette.brandLight,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    opacity: 0.85,
  },
})
