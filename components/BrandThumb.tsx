/**
 * Vignette de marque — le rendu de la scène décrite par `lib/thumbnail.ts`.
 *
 * Une vignette = une scène vectorielle UNIQUE, dérivée du titre de l'item :
 * fond noir → nappe dorée → halo → monogramme du titre → motif géométrique → vignetage.
 * Aucune image partagée entre deux items, aucun anneau, aucune couleur hors or/noir.
 *
 * Le cadre est mesuré (`onLayout`) et la viewBox l'épouse exactement : la scène REMPLIT la
 * vignette à tout ratio — 44×44 dans une liste, 340×110 dans une carte, plein écran en fond —
 * sans rognage ni déformation. C'est ce qui manquait à la version « emblème centré dans une
 * viewBox carrée avec 14 % de marge », invisible dans un cadre large.
 *
 * Une image distante n'est affichée qu'à travers `liveArtwork()` : les vraies covers COULEUR
 * d'origine des cours/podcasts (`realbizcourses.com/wp-content/uploads/…`) franchissent la porte
 * — décision de Marvin : les cours portent leurs images d'origine, pas une vignette or/noir. Un
 * hôte inconnu reste écarté, et un `onError` retombe sur la scène quand une cover est morte (404).
 */
import React, { memo, useMemo, useState } from 'react'
import { Image, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import Svg, {
  Circle, Defs, G, Line, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop, Text as SvgText,
} from 'react-native-svg'

import {
  GOLD, GOLD_SUBTLE, INK, hash32, liveArtwork, thumbScene, type Prim, type ThumbScene,
} from '../lib/thumbnail'

// ── Rendu de la scène ──────────────────────────────────────────────────────────

function renderPrim(p: Prim, i: number, stroke: string) {
  const common = { stroke, strokeWidth: p.w, strokeOpacity: p.o, fill: 'none' as const, strokeLinecap: 'round' as const }
  switch (p.k) {
    case 'line':
      return <Line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} {...common} />
    case 'circle':
      return p.fill
        ? <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={stroke} fillOpacity={p.o} />
        : <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} {...common} />
    case 'poly':
      return <Polygon key={i} points={p.pts} {...common} />
    case 'path':
      return <Path key={i} d={p.d} {...common} />
  }
}

function SceneSvg({ scene, uid }: { scene: ThumbScene; uid: string }) {
  const { w, h, wash, glow, vignette, ink, prims, monogram } = scene
  // Les `id` de <Defs> ont fui entre SVG voisins sur Android : on les dérive de la graine.
  const washId = `w${uid}`, glowId = `g${uid}`, inkId = `i${uid}`, vigId = `v${uid}`

  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={washId} gradientUnits="userSpaceOnUse" x1={wash.x1} y1={wash.y1} x2={wash.x2} y2={wash.y2}>
          <Stop offset="0" stopColor={GOLD} stopOpacity={wash.opacity} />
          <Stop offset="1" stopColor={INK} stopOpacity={0} />
        </LinearGradient>
        <RadialGradient id={glowId} gradientUnits="userSpaceOnUse" cx={glow.cx} cy={glow.cy} r={glow.r}>
          <Stop offset="0" stopColor={GOLD} stopOpacity={glow.opacity} />
          <Stop offset="1" stopColor={GOLD} stopOpacity={0} />
        </RadialGradient>
        {/* Voir la note `userSpaceOnUse` dans lib/thumbnail.ts : sans elle, barres et grilles
            (bbox dégénérée) ne seraient tout simplement pas peintes. */}
        <LinearGradient id={inkId} gradientUnits="userSpaceOnUse" x1={ink.x1} y1={ink.y1} x2={ink.x2} y2={ink.y2}>
          <Stop offset="0" stopColor={ink.from} />
          <Stop offset="1" stopColor={ink.to} />
        </LinearGradient>
        {/* Vignetage doux — assez pour que badges et cadenas restent lisibles par-dessus,
            assez léger pour laisser voir le motif (l'ancien voile plat à 62 % l'effaçait). */}
        <RadialGradient id={vigId} gradientUnits="userSpaceOnUse" cx={w / 2} cy={h / 2} r={Math.hypot(w, h) / 2}>
          <Stop offset="0.45" stopColor={INK} stopOpacity={0} />
          <Stop offset="1" stopColor={INK} stopOpacity={vignette} />
        </RadialGradient>
      </Defs>

      <Rect x={0} y={0} width={w} height={h} fill={INK} />
      <Rect x={0} y={0} width={w} height={h} fill={`url(#${washId})`} />
      <Rect x={0} y={0} width={w} height={h} fill={`url(#${glowId})`} />

      {monogram && (
        <SvgText
          x={monogram.x}
          y={monogram.y}
          fill={GOLD_SUBTLE}
          fillOpacity={monogram.opacity}
          fontSize={monogram.size}
          fontWeight="700"
          textAnchor="middle"
        >
          {monogram.text}
        </SvgText>
      )}

      <G>{prims.map((p, i) => renderPrim(p, i, `url(#${inkId})`))}</G>

      <Rect x={0} y={0} width={w} height={h} fill={`url(#${vigId})`} />
    </Svg>
  )
}

// ── Composant public ───────────────────────────────────────────────────────────

export type BrandThumbProps = {
  /** Clé stable de l'item (slug de cours, titre de série). Détermine la vignette. */
  seedKey: string
  /** Oriente la famille de motifs — la vignette « matche le sujet ». */
  category?: string | null
  subcategory?: string | null
  /** Artwork distant candidat. Affiché seulement s'il passe `liveArtwork()`. */
  artworkUrl?: string | null
  /** Titre : source du monogramme doré et de l'accessibilité. */
  label?: string | null
  style?: StyleProp<ViewStyle>
}

function BrandThumbImpl({ seedKey, category, subcategory, artworkUrl, label, style }: BrandThumbProps) {
  // On retient l'URL qui a échoué, pas un booléen : ce composant est mémoïsé et recyclé
  // dans des FlatList, et un `remoteFailed = true` collerait à l'item suivant.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const safeUrl = liveArtwork(artworkUrl, failedUrl)

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    const w = Math.round(width), h = Math.round(height)
    if (w !== box.w || h !== box.h) setBox({ w, h })
  }

  const scene = useMemo(
    () => (box.w > 0 && box.h > 0 ? thumbScene(seedKey, box.w, box.h, { label, category, subcategory }) : null),
    [seedKey, box.w, box.h, label, category, subcategory],
  )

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
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? undefined}
    >
      {/* Tant que le cadre n'est pas mesuré, le fond noir tient la place : aucun flash. */}
      {scene && <SceneSvg scene={scene} uid={hash32(`${seedKey}:${box.w}x${box.h}`).toString(36)} />}
    </View>
  )
}

/** Mémoïsé : une FlatList de 1456 cours ne doit pas re-dessiner les scènes à chaque scroll. */
export default memo(BrandThumbImpl)

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: INK },
})
