/**
 * Icon — système d'icônes custom Marcus Vance Network.
 *
 * SVG grille 24px, trait 2px, dégradé or (#FBE9BE → #E8B84B → #B07E2A),
 * strokeLinecap/join round. Reprend les paths de scratchpad/iconset.html.
 *
 * - `active` (défaut true) : or vif. Inactif : or terni (opacité 0.5).
 * - `color` : force une couleur unie (stroke + fill) au lieu du dégradé or —
 *   pratique pour un état sémantique ponctuel (ex. validé = vert). Optionnel.
 *
 * NB : react-native-svg ne gère pas feDropShadow → pas de glow filter ;
 * l'effet « brillant » est approché par le dégradé or clair→profond.
 */
import React from 'react'
import Svg, { Path, Circle, Rect, Defs, LinearGradient, Stop, G } from 'react-native-svg'

type Shape =
  | { t: 'path'; f?: boolean; d: string }
  | { t: 'circle'; f?: boolean; cx: number; cy: number; r: number }
  | { t: 'rect'; f?: boolean; x: number; y: number; w: number; h: number; rx?: number }

// Chaque icône = liste de formes en coordonnées viewBox 24×24.
// `f:true` = forme pleine (fill), sinon trait (stroke 2px).
const ICONS = {
  // ── Navigation ──────────────────────────────────────────────────────────
  home: [
    { t: 'path', d: 'M3 10.5 12 3l9 7.5' },
    { t: 'path', d: 'M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5' },
    { t: 'path', d: 'M10 21v-6h4v6' },
  ],
  search: [
    { t: 'circle', cx: 11, cy: 11, r: 7 },
    { t: 'path', d: 'm20.5 20.5-4-4' },
  ],
  courses: [
    { t: 'path', d: 'M4 5h9v14H4z' },
    { t: 'path', d: 'M13 6h7v13h-7' },
    { t: 'path', d: 'M7 9h3M7 12h3' },
  ],
  podcasts: [
    { t: 'rect', x: 9, y: 3, w: 6, h: 11, rx: 3 },
    { t: 'path', d: 'M6 11a6 6 0 0 0 12 0M12 17v4M8 21h8' },
  ],
  blog: [
    { t: 'path', d: 'M4 20l1-4L16 5l3 3L8 19z' },
    { t: 'path', d: 'M14 7l3 3' },
  ],
  community: [
    { t: 'path', d: 'M5 5h14v9H9l-4 4z' },
    { t: 'path', d: 'M9 9h6M9 11.5h4' },
  ],
  events: [
    { t: 'rect', x: 4, y: 5, w: 16, h: 15, rx: 2 },
    { t: 'path', d: 'M4 9h16M8 3v4M16 3v4' },
  ],
  coaching: [
    { t: 'circle', cx: 12, cy: 12, r: 8 },
    { t: 'circle', cx: 12, cy: 12, r: 4 },
    { t: 'circle', f: true, cx: 12, cy: 12, r: 1.4 },
  ],
  resources: [
    { t: 'rect', x: 3, y: 8, w: 18, h: 12, rx: 2 },
    { t: 'path', d: 'M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18M11 13v2h2v-2' },
  ],
  profile: [
    { t: 'circle', cx: 12, cy: 8, r: 4 },
    { t: 'path', d: 'M4.5 20a7.5 7.5 0 0 1 15 0' },
  ],

  // ── Monnaie & économie ──────────────────────────────────────────────────
  credits: [
    { t: 'circle', cx: 12, cy: 12, r: 8 },
    { t: 'path', d: 'M12 8v8M9.5 9.5a2.5 2 0 0 1 5 0c0 2.5-5 1.5-5 4a2.5 2 0 0 0 5 0' },
  ],
  gems: [
    { t: 'path', d: 'M6 3h12l3 6-9 12L3 9z' },
    { t: 'path', d: 'M3 9h18M12 3 9 9l3 12 3-12z' },
  ],
  payment: [
    { t: 'rect', x: 3, y: 6, w: 18, h: 12, rx: 2 },
    { t: 'path', d: 'M3 10h18' },
    { t: 'path', f: true, d: 'M6 14h5v1.6H6z' },
  ],
  gift: [
    { t: 'path', d: 'M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-7' },
    { t: 'path', d: 'M2 7h20v5H2zM12 7v13M12 7S10 3 7.5 4.5 10 7 12 7 15.5 6 14.5 4.5 12 7 12 7' },
  ],

  // ── Features / Profil ───────────────────────────────────────────────────
  streak: [
    { t: 'path', d: 'M12 3c1 4 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 2 2 2 2 2s-1-3 1-7z' },
  ],
  xp: [
    { t: 'path', f: true, d: 'M13 2 4 14h6l-1 8 9-12h-6z' },
  ],
  lock: [
    { t: 'rect', x: 5, y: 10, w: 14, h: 10, rx: 2 },
    { t: 'path', d: 'M8 10V7a4 4 0 0 1 8 0v3' },
    { t: 'circle', f: true, cx: 12, cy: 15, r: 1.4 },
  ],
  certificate: [
    { t: 'circle', cx: 12, cy: 9, r: 5 },
    { t: 'path', d: 'M9 13.5 8 22l4-2 4 2-1-8.5' },
  ],
  star: [
    { t: 'path', f: true, d: 'M12 2l2.9 6 6.6.6-5 4.3 1.6 6.5L12 17l-6.1 2.4L7.5 12.9l-5-4.3L9.1 8z' },
  ],
  photo: [
    { t: 'rect', x: 3, y: 7, w: 18, h: 13, rx: 2 },
    { t: 'circle', cx: 12, cy: 13.5, r: 3.2 },
    { t: 'path', d: 'M9 7l1.5-2h3L15 7' },
  ],
  help: [
    { t: 'circle', cx: 12, cy: 12, r: 9 },
    { t: 'path', d: 'M9.5 9.5a2.5 2.5 0 0 1 5 .3c0 1.7-2.5 2.2-2.5 3.7' },
    { t: 'circle', f: true, cx: 12, cy: 17, r: 1.1 },
  ],
  inbox: [
    { t: 'path', d: 'M4 6l8 5 8-5' },
    { t: 'rect', x: 4, y: 6, w: 16, h: 12, rx: 2 },
  ],

  // ── Glyphes (flèches / actions) ─────────────────────────────────────────
  back: [{ t: 'path', d: 'M15 6l-6 6 6 6' }],
  next: [{ t: 'path', d: 'M9 6l6 6-6 6' }],
  check: [{ t: 'path', d: 'M5 13l4 4L19 7' }],
  close: [{ t: 'path', d: 'M6 6l12 12M18 6 6 18' }],
  heart: [
    { t: 'path', f: true, d: 'M12 20S4 14.5 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5.5-8 11-8 11z' },
  ],
  // Cœur en contour (favori non actif) — pendant du `heart` plein.
  heartOutline: [
    { t: 'path', d: 'M12 20S4 14.5 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5.5-8 11-8 11z' },
  ],
  // Partage — trois nœuds reliés (style share-2 Feather).
  share: [
    { t: 'circle', cx: 18, cy: 5, r: 2.4 },
    { t: 'circle', cx: 6, cy: 12, r: 2.4 },
    { t: 'circle', cx: 18, cy: 19, r: 2.4 },
    { t: 'path', d: 'M8.1 10.8 15.9 6.2M8.1 13.2 15.9 17.8' },
  ],
} satisfies Record<string, Shape[]>

// Alias : noms d'onglets → nom canonique.
const ALIAS: Record<string, keyof typeof ICONS> = {
  index: 'home',
  favorite: 'heart',
  fire: 'streak',
  certif: 'certificate',
  credit: 'credits',
  gem: 'gems',
}

export type IconName = keyof typeof ICONS | keyof typeof ALIAS

// Dégradé or (clair en haut → profond en bas), défini une fois par instance.
const GOLD_STOPS = (
  <>
    <Stop offset="0" stopColor="#FBE9BE" />
    <Stop offset="0.5" stopColor="#E8B84B" />
    <Stop offset="1" stopColor="#B07E2A" />
  </>
)

type Props = {
  name: IconName
  size?: number
  active?: boolean
  /** Force une couleur unie (stroke + fill) au lieu du dégradé or. */
  color?: string
  style?: any
}

export default function Icon({ name, size = 24, active = true, color, style }: Props) {
  // Identifiant de dégradé unique par instance (évite toute collision d'id).
  const gid = React.useId().replace(/[:]/g, '')
  const shapes: Shape[] = (ICONS as any)[name] ?? (ICONS as any)[ALIAS[name as string]] ?? null
  if (!shapes) return null

  const paint = color ?? `url(#gold-${gid})`
  const opacity = active ? 1 : 0.5

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      {!color && (
        <Defs>
          <LinearGradient id={`gold-${gid}`} x1="0" y1="0" x2="0" y2="1">
            {GOLD_STOPS}
          </LinearGradient>
        </Defs>
      )}
      <G opacity={opacity}>
        {shapes.map((sh, i) => {
          const stroke = {
            stroke: paint,
            strokeWidth: 2,
            strokeLinecap: 'round' as const,
            strokeLinejoin: 'round' as const,
            fill: 'none' as const,
          }
          const fill = { fill: paint }
          if (sh.t === 'path') {
            return <Path key={i} d={sh.d} {...(sh.f ? fill : stroke)} />
          }
          if (sh.t === 'circle') {
            return <Circle key={i} cx={sh.cx} cy={sh.cy} r={sh.r} {...(sh.f ? fill : stroke)} />
          }
          // rect
          return (
            <Rect
              key={i}
              x={sh.x}
              y={sh.y}
              width={sh.w}
              height={sh.h}
              rx={sh.rx}
              {...(sh.f ? fill : stroke)}
            />
          )
        })}
      </G>
    </Svg>
  )
}
