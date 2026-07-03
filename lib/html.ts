/**
 * Strip HTML tags and decode common HTML entities.
 * Used to clean WooCommerce/CMS descriptions before displaying in <Text>.
 */
export function stripHtml(html: string | null | undefined): string {
  if (!html) return ''
  return html
    .replace(/<[^>]+>/g, ' ')           // remove all tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s{2,}/g, ' ')            // collapse multiple spaces
    .trim()
}

/**
 * Convert simple HTML to Markdown-compatible text for the lesson parser.
 * Handles <h2>, <h3>, <p>, <strong>, <ul><li> etc.
 */
export function htmlToMarkdown(html: string | null | undefined): string {
  if (!html) return ''
  // Use [\s\S]*? to handle multi-line tag content (JS regex has no /s dotAll in all environments)
  return html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_m, c) => '\n# ' + c.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_m, c) => '\n## ' + c.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_m, c) => '\n### ' + c.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, (_m, c) => '\n#### ' + c.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '_$1_')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '_$1_')
    // Liens : préserver l'URL en markdown (le parser de leçon rend [texte](url)).
    // Sans ceci le href était supprimé par le strip final → liens morts.
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_m, href, txt) => '[' + txt.replace(/<[^>]+>/g, '').trim() + '](' + href + ')')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, c) => '\n- ' + c.replace(/<[^>]+>/g, '').trim())
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_m, c) => '\n' + c.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, c) =>
      c.replace(/<[^>]+>/g, '').split('\n').map((l: string) => '> ' + l.trim()).filter(Boolean).join('\n')
    )
    .replace(/<[^>]+>/g, '')            // strip remaining tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
