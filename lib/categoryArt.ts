// Tuiles de FOND or/noir par catégorie, générées par Pollinations à la construction
// (cf. scripts/gen-category-art.sh — seeds figées, donc reproductibles).
//
// Ce n'est que le fond. L'unicité par item vient du sigil SVG dessiné par-dessus
// (cf. BrandThumb / lib/thumbnail.ts) : la tuile donne la texture, le sigil l'identité.
//
// Plusieurs variantes par catégorie pour qu'une page de 20 cours d'une même catégorie ne
// montre pas 20 fois le même fond. require() statique (contrainte Metro) → map littérale.
import { artVariant } from './thumbnail'

const ART: Record<string, any[]> = {
  marketing: [
    require('../assets/cats/cat_marketing.jpg'),
    require('../assets/cats/cat_marketing_b.jpg'),
    require('../assets/cats/cat_marketing_c.jpg'),
  ],
  business: [
    require('../assets/cats/cat_business.jpg'),
    require('../assets/cats/cat_business_b.jpg'),
    require('../assets/cats/cat_business_c.jpg'),
  ],
  finance: [
    require('../assets/cats/cat_finance.jpg'),
    require('../assets/cats/cat_finance_b.jpg'),
    require('../assets/cats/cat_finance_c.jpg'),
  ],
  mindset: [
    require('../assets/cats/cat_mindset.jpg'),
    require('../assets/cats/cat_mindset_b.jpg'),
    require('../assets/cats/cat_mindset_c.jpg'),
  ],
  sales: [
    require('../assets/cats/cat_sales.jpg'),
    require('../assets/cats/cat_sales_b.jpg'),
    require('../assets/cats/cat_sales_c.jpg'),
  ],
  content: [
    require('../assets/cats/cat_content.jpg'),
    require('../assets/cats/cat_content_b.jpg'),
    require('../assets/cats/cat_content_c.jpg'),
  ],
  leadership: [
    require('../assets/cats/cat_leadership.jpg'),
    require('../assets/cats/cat_leadership_b.jpg'),
    require('../assets/cats/cat_leadership_c.jpg'),
  ],
  branding: [
    require('../assets/cats/cat_branding.jpg'),
    require('../assets/cats/cat_branding_b.jpg'),
    require('../assets/cats/cat_branding_c.jpg'),
  ],
  default: [
    require('../assets/cats/cat_default.jpg'),
    require('../assets/cats/cat_default_b.jpg'),
    require('../assets/cats/cat_default_c.jpg'),
  ],
}

/** Mappe une catégorie/sous-catégorie libre (FR/EN, casse variable) vers une clé d'ART. */
export function artKey(category?: string | null, subcategory?: string | null): keyof typeof ART {
  const c = `${category ?? ''} ${subcategory ?? ''}`.toLowerCase()
  if (c.includes('market')) return 'marketing'
  if (c.includes('financ') || c.includes('argent') || c.includes('money')) return 'finance'
  if (c.includes('sales') || c.includes('vente') || c.includes('négoc') || c.includes('funnel')) return 'sales'
  if (c.includes('business') || c.includes('commerce') || c.includes('ecom') || c.includes('e-com')) return 'business'
  if (c.includes('mind') || c.includes('développ') || c.includes('perso') || c.includes('exécut')) return 'mindset'
  if (c.includes('content') || c.includes('contenu') || c.includes('copy') || c.includes('writ') || c.includes('seo')) return 'content'
  if (c.includes('lead') || c.includes('manage') || c.includes('équipe') || c.includes('team') || c.includes('hr') || c.includes('rh')) return 'leadership'
  if (c.includes('brand') || c.includes('créat') || c.includes('design') || c.includes('logo')) return 'branding'
  return 'default'
}

/**
 * Tuile de fond pour un item.
 * `seedKey` (id/slug) choisit la variante ; sans clé on retombe sur la variante canonique.
 */
export function categoryArt(category?: string | null, subcategory?: string | null, seedKey?: string): any {
  const tiles = ART[artKey(category, subcategory)]
  if (!seedKey) return tiles[0]
  return tiles[artVariant(seedKey, tiles.length)]
}
