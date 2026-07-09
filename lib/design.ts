/**
 * Design System — Marcus Vance Network
 * Grille 4pt · Inter + Courier New · Dark-first
 *
 * Contraste : chaque couple texte/fond est mesuré et tenu à WCAG 2.1 AA.
 * Table de référence + règles d'usage : docs/BRAND-CONTRAST.md (repo elise).
 * Garde-fou : `python elise_core/tools/brand_contrast.py`.
 */

// ── Palette ────────────────────────────────────────────────────────────────────

export const palette = {
  // Backgrounds (layered dark) — alignés sur le site (ink #050609, bleuté)
  bg:       '#050609',
  surface0: '#0C0D10',
  surface1: '#121317',
  surface2: '#1A1B1F',
  surface3: '#232428',
  surface4: '#2C2D31',

  // Borders — hairlines façon site (rgba blanc + filet #292929)
  border:       'rgba(255,255,255,0.10)',
  borderMid:    'rgba(255,255,255,0.12)',
  borderStrong: 'rgba(255,255,255,0.20)',

  // Text — aligné site (paper #F2F2F2, muted #888d92, dim #85868A)
  // `muted` tient AA jusqu'à surface3 ; `dim` jusqu'à surface2. Au-delà, remonter d'un cran.
  fg:    '#F2F2F2',
  fg2:   '#D9D9D9',
  muted: '#888d92',
  dim:   '#85868A',

  // Brand — or du site (#C4963A / #E8B84B / #8B6A28)
  brand:       '#C4963A',
  brandLight:  '#E8B84B',
  brandSubtle: '#F2CE90',
  brandDeep:   '#A6842F', // le seul or foncé lisible en texte (5.75:1 sur bg)
  brandDim:    '#8B6A28', // décor seul — 4.04:1 sur bg, sous le seuil AA en texte
  brandFaint:  'rgba(196,150,58,0.13)',
  brandGlow:   'rgba(196,150,58,0.06)',
  onBrand:     '#0A0A0A',

  // Semantic
  positive:      '#3DD68C',
  positiveFaint: 'rgba(61,214,140,0.13)',
  negative:      '#F05252',
  negativeFaint: 'rgba(240,82,82,0.13)',
  info:          '#60A5FA',
  infoFaint:     'rgba(96,165,250,0.13)',
  warning:       '#FBBF24',
  warningFaint:  'rgba(251,191,36,0.13)',
  purple:        '#A78BFA',
  purpleFaint:   'rgba(167,139,250,0.13)',

  // Category accents
  marketing: '#3B82F6',
  business:  '#10B981',
  sales:     '#F97316',
  aitech:    '#22D3EE',
  mindset:   '#EC4899',
  content:   '#F59E0B',
} as const

// ── Backward-compat colors (existing screens import from theme.ts) ─────────────

export const colors = {
  bg:          palette.bg,
  bg1:         palette.surface1,
  bg2:         palette.surface2,
  bg3:         palette.surface3,
  border:      palette.border,
  borderLight: palette.borderMid,
  fg:          palette.fg,
  fg2:         palette.fg2,
  muted:       palette.muted,
  dim:         palette.dim,
  gold:        palette.brand,
  gold2:       palette.brandLight,
  gold3:       palette.brandSubtle,
  success:     palette.positive,
  error:       palette.negative,
  info:        palette.info,
  purple:      palette.purple,
} as const

// ── Spacing — grille 4pt ───────────────────────────────────────────────────────

export const sp = {
  0:  0,
  1:  4,
  2:  8,
  3:  12,
  4:  16,
  5:  20,
  6:  24,
  7:  28,
  8:  32,
  10: 40,
  12: 48,
  14: 56,
  16: 64,
} as const

// ── Typography ─────────────────────────────────────────────────────────────────

export const fontSize = {
  display2: 48,
  display1: 40,
  h1:       32,
  h2:       26,
  h3:       22,
  h4:       18,
  lg:       16,
  md:       15,
  sm:       14,
  xs:       13,
  caption:  12,
  mini:     11,
  micro:    10,
} as const

export const fontWeight = {
  regular:   '400' as const,
  medium:    '500' as const,
  semibold:  '600' as const,
  bold:      '700' as const,
  extrabold: '800' as const,
  black:     '900' as const,
}

export const lineHeight = {
  tight:   1.15,
  snug:    1.25,
  normal:  1.45,
  relaxed: 1.6,
} as const

// Font family names — useFonts loads these from @expo-google-fonts/inter
export const fontFamily = {
  sans:         'Inter_400Regular',
  sansMedium:   'Inter_500Medium',
  sansSemibold: 'Inter_600SemiBold',
  sansBold:     'Inter_700Bold',
  sansXBold:    'Inter_800ExtraBold',
  sansBlack:    'Inter_900Black',
  mono:         'Courier New',
} as const

// ── Border radius ──────────────────────────────────────────────────────────────

export const radius = {
  xs:   6,
  sm:   10,
  md:   14,
  lg:   18,
  xl:   24,
  xxl:  32,
  full: 100,
} as const

// ── Elevation (shadows pour fond sombre) ──────────────────────────────────────

export const elevation = {
  none: {},
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 3,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 8,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.55,
    shadowRadius: 28,
    elevation: 16,
  },
  brand: {
    shadowColor: palette.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
} as const

// ── Z-index ────────────────────────────────────────────────────────────────────

export const zIndex = {
  base:    0,
  raised:  10,
  overlay: 100,
  modal:   200,
  toast:   300,
} as const

// ── Animation durations ────────────────────────────────────────────────────────

export const duration = {
  instant: 80,
  fast:    160,
  normal:  240,
  slow:    400,
} as const

// ── Touch target minimum ───────────────────────────────────────────────────────

export const minTouch = 44
