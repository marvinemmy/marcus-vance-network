// Vignettes illustrées par CATÉGORIE (or/noir, générées) — fond des cartes cours & podcasts
// quand aucune image dédiée (thumbnail_url/artwork_url) n'existe. Donne une miniature
// « personnalisée » par thème au lieu d'une simple icône. require() statique (Metro) → map
// littérale. Toute catégorie inconnue retombe sur `default`.
const ART = {
  marketing:  require('../assets/cats/cat_marketing.jpg'),
  business:   require('../assets/cats/cat_business.jpg'),
  finance:    require('../assets/cats/cat_finance.jpg'),
  mindset:    require('../assets/cats/cat_mindset.jpg'),
  sales:      require('../assets/cats/cat_sales.jpg'),
  content:    require('../assets/cats/cat_content.jpg'),
  leadership: require('../assets/cats/cat_leadership.jpg'),
  branding:   require('../assets/cats/cat_branding.jpg'),
  default:    require('../assets/cats/cat_default.jpg'),
} as const

// Mappe une catégorie/sous-catégorie libre (FR/EN, casse variable) vers une clé d'ART.
export function categoryArt(category?: string | null, subcategory?: string | null): any {
  const c = `${category ?? ''} ${subcategory ?? ''}`.toLowerCase()
  if (c.includes('market'))                                                    return ART.marketing
  if (c.includes('financ') || c.includes('argent') || c.includes('money'))     return ART.finance
  if (c.includes('sales') || c.includes('vente') || c.includes('négoc') || c.includes('funnel')) return ART.sales
  if (c.includes('business') || c.includes('commerce') || c.includes('ecom') || c.includes('e-com')) return ART.business
  if (c.includes('mind') || c.includes('développ') || c.includes('perso') || c.includes('exécut')) return ART.mindset
  if (c.includes('content') || c.includes('contenu') || c.includes('copy') || c.includes('writ') || c.includes('seo')) return ART.content
  if (c.includes('lead') || c.includes('manage') || c.includes('équipe') || c.includes('team') || c.includes('hr') || c.includes('rh')) return ART.leadership
  if (c.includes('brand') || c.includes('créat') || c.includes('design') || c.includes('logo')) return ART.branding
  return ART.default
}
