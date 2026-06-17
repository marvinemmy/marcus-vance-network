// Backward-compat — tous les imports existants de theme.ts continuent de fonctionner
export { colors, palette, sp, fontSize, fontFamily, fontWeight, radius, elevation } from './design'

export const fonts = {
  heading: 'Inter_800ExtraBold',
  mono: 'Courier New',
} as const
