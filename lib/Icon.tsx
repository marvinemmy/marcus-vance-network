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

  // ── Étoiles / notation ──────────────────────────────────────────────────
  // Étoile en contour (note non remplie) — pendant du `star` plein.
  starOutline: [
    { t: 'path', d: 'M12 2l2.9 6 6.6.6-5 4.3 1.6 6.5L12 17l-6.1 2.4L7.5 12.9l-5-4.3L9.1 8z' },
  ],
  sparkle: [
    { t: 'path', f: true, d: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z' },
  ],

  // ── Lecture média ───────────────────────────────────────────────────────
  play: [{ t: 'path', f: true, d: 'M7 4.5v15l12-7.5z' }],
  pause: [
    { t: 'rect', f: true, x: 7, y: 5, w: 3, h: 14, rx: 1 },
    { t: 'rect', f: true, x: 14, y: 5, w: 3, h: 14, rx: 1 },
  ],
  // Sauts du lecteur : flèche circulaire (le libellé « 15s » / « 30s » est rendu dessous).
  // `skipBack` est le miroir de `skipForward` autour de x=12 (le sens de balayage bascule).
  skipForward: [
    { t: 'path', d: 'M20 12a8 8 0 1 1-2.3-5.6' },
    { t: 'path', d: 'M20 4v4h-4' },
  ],
  skipBack: [
    { t: 'path', d: 'M4 12a8 8 0 1 0 2.3-5.6' },
    { t: 'path', d: 'M4 4v4h4' },
  ],

  // ── Récompenses / rangs ─────────────────────────────────────────────────
  trophy: [
    { t: 'path', d: 'M6 4h12v5a6 6 0 0 1-12 0z' },
    { t: 'path', d: 'M6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 0-3 3' },
    { t: 'path', d: 'M12 15v3M8.5 21h7M10 21c0-1.5 4-1.5 4 0' },
  ],
  medal: [
    { t: 'path', d: 'M8.5 3.5 6 9M15.5 3.5 18 9' },
    { t: 'circle', cx: 12, cy: 15, r: 5 },
    { t: 'path', d: 'M12 12.7v4.6M9.9 15h4.2' },
  ],
  crown: [
    { t: 'path', d: 'M4 8l3 9h10l3-9-5 4-3-6-3 6-5-4z' },
    { t: 'path', d: 'M6 20h12' },
  ],
  graduate: [
    { t: 'path', d: 'M2 9l10-4 10 4-10 4z' },
    { t: 'path', d: 'M6 11v4c0 1.5 3 3 6 3s6-1.5 6-3v-4' },
    { t: 'path', d: 'M22 9v5' },
  ],
  // Rosette / médaille à ruban (🏅🎖) — cercle festonné + rubans.
  rosette: [
    { t: 'circle', cx: 12, cy: 9, r: 5 },
    { t: 'path', d: 'M9 13l-2 8 5-3 5 3-2-8' },
    { t: 'path', d: 'M12 6.5l1 2 2 .2-1.5 1.4.5 2L12 12l-1.5 1 .5-2L9.5 8.7l2-.2z' },
  ],
  diamond: [
    { t: 'path', d: 'M12 3 21 12 12 21 3 12z' },
    { t: 'path', d: 'M7.5 12 12 7.5 16.5 12 12 16.5z' },
  ],
  hexagon: [{ t: 'path', d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z' }],

  // ── Objets / actions ────────────────────────────────────────────────────
  key: [
    { t: 'circle', cx: 8, cy: 8, r: 4 },
    { t: 'path', d: 'M11 11l8 8M16 16l2-2M18.5 18.5l2-2' },
  ],
  sprout: [
    { t: 'path', d: 'M12 20v-7' },
    { t: 'path', d: 'M12 13C12 9 9 8 5 8c0 4 3 5 7 5z' },
    { t: 'path', d: 'M12 11c0-3 3-4 6-4 0 3-3 4-6 4z' },
  ],
  invoice: [
    { t: 'path', d: 'M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z' },
    { t: 'path', d: 'M9 8h6M9 12h6' },
  ],
  mail: [
    { t: 'rect', x: 3, y: 5, w: 18, h: 14, rx: 2 },
    { t: 'path', d: 'M3 7l9 6 9-6' },
  ],
  compass: [
    { t: 'circle', cx: 12, cy: 12, r: 9 },
    { t: 'path', f: true, d: 'M15.5 8.5 13 13l-4.5 2.5L11 11z' },
  ],
  book: [
    { t: 'path', d: 'M12 6C10 4.5 7 4 4 4.5v13C7 17 10 17.5 12 19' },
    { t: 'path', d: 'M12 6c2-1.5 5-2 8-1.5v13c-3-.5-6 0-8 1.5' },
    { t: 'path', d: 'M12 6v13' },
  ],
  target: [
    { t: 'circle', cx: 12, cy: 12, r: 9 },
    { t: 'circle', cx: 12, cy: 12, r: 5 },
    { t: 'circle', f: true, cx: 12, cy: 12, r: 1.6 },
  ],
  chart: [
    { t: 'path', d: 'M4 4v16h16' },
    { t: 'rect', f: true, x: 7, y: 12, w: 3, h: 6 },
    { t: 'rect', f: true, x: 12, y: 8, w: 3, h: 10 },
    { t: 'rect', f: true, x: 17, y: 14, w: 3, h: 4 },
  ],
  phone: [
    { t: 'rect', x: 7, y: 2, w: 10, h: 20, rx: 2.5 },
    { t: 'path', d: 'M10.5 18.5h3' },
  ],
  globe: [
    { t: 'circle', cx: 12, cy: 12, r: 9 },
    { t: 'path', d: 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18' },
  ],
  download: [
    { t: 'path', d: 'M12 3v11M8 10l4 4 4-4' },
    { t: 'path', d: 'M5 20h14' },
  ],
  rocket: [
    { t: 'path', d: 'M12 3c3 2 5 5 5 9l-2 3H9l-2-3c0-4 2-7 5-9z' },
    { t: 'path', d: 'M9 15l-3 3M15 15l3 3M10 20c0 1 2 2 2 2s2-1 2-2' },
    { t: 'circle', cx: 12, cy: 10, r: 1.6 },
  ],
  doc: [
    { t: 'path', d: 'M6 3h8l4 4v14H6z' },
    { t: 'path', d: 'M14 3v4h4M9 12h6M9 16h6' },
  ],
  list: [
    { t: 'path', d: 'M8 6h11M8 12h11M8 18h11' },
    { t: 'circle', f: true, cx: 4, cy: 6, r: 1.3 },
    { t: 'circle', f: true, cx: 4, cy: 12, r: 1.3 },
    { t: 'circle', f: true, cx: 4, cy: 18, r: 1.3 },
  ],
  warning: [
    { t: 'path', d: 'M12 4 2.5 20h19z' },
    { t: 'path', d: 'M12 10v5' },
    { t: 'circle', f: true, cx: 12, cy: 17.3, r: 1.1 },
  ],
  refresh: [
    { t: 'path', d: 'M20 12a8 8 0 1 1-2.3-5.6' },
    { t: 'path', d: 'M20 4v4h-4' },
  ],
  arrowUp: [{ t: 'path', d: 'M12 20V5M6 11l6-6 6 6' }],
  arrowDown: [{ t: 'path', d: 'M12 4v15M6 13l6 6 6-6' }],
  settings: [
    { t: 'circle', cx: 12, cy: 12, r: 3 },
    { t: 'path', d: 'M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1' },
  ],
  link: [
    { t: 'path', d: 'M9 15l6-6' },
    { t: 'path', d: 'M10 6l1-1a4 4 0 0 1 6 6l-2 2' },
    { t: 'path', d: 'M14 18l-1 1a4 4 0 0 1-6-6l2-2' },
  ],
  trash: [
    { t: 'path', d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13' },
    { t: 'path', d: 'M10 11v6M14 11v6' },
  ],
  chat: [{ t: 'path', d: 'M4 5h16v11H9l-4 4z' }],
  bulb: [
    { t: 'path', d: 'M9 18h6M10 21h4' },
    { t: 'path', d: 'M12 3a6 6 0 0 0-4 10.5c1 1 1.5 1.5 1.5 3.5h5c0-2 .5-2.5 1.5-3.5A6 6 0 0 0 12 3z' },
  ],
  flag: [{ t: 'path', d: 'M6 21V4M6 4h11l-2 3 2 3H6' }],

  // ── Tri : deux flèches opposées. Remplace le glyphe « ⇅ » (U+21C5), absent
  //    des fontes Android testées (tofu constaté sur Oukitel WP28).
  sort: [
    { t: 'path', d: 'M7 4v16M7 4 4 7.5M7 4l3 3.5' },
    { t: 'path', d: 'M17 20V4M17 20l3-3.5M17 20l-3-3.5' },
  ],

  // ── Œil (afficher/masquer mot de passe) ─────────────────────────────────
  eye: [
    { t: 'path', d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' },
    { t: 'circle', cx: 12, cy: 12, r: 3 },
  ],
  eyeOff: [
    { t: 'path', d: 'M4 4l16 16' },
    { t: 'path', d: 'M9.5 9.6A3 3 0 0 0 14.4 14.5M6.5 6.7C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.7 0 3.2-.5 4.5-1.2M17.5 15.2C20 13.6 21.5 12 21.5 12S18 5.5 12 5.5c-.7 0-1.4.1-2 .2' },
  ],
} satisfies Record<string, Shape[]>

// Alias : noms d'onglets / synonymes → nom canonique.
const ALIAS: Record<string, keyof typeof ICONS> = {
  index: 'home',
  favorite: 'heart',
  fire: 'streak',
  flame: 'streak',
  certif: 'certificate',
  credit: 'credits',
  coin: 'credits',
  gem: 'gems',
  bolt: 'xp',
  energy: 'xp',
  question: 'help',
  x: 'close',
  cap: 'graduate',
  pen: 'blog',
  edit: 'blog',
  books: 'book',
  mic: 'podcasts',
  gear: 'settings',
  news: 'blog',
  headphones: 'podcasts',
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
