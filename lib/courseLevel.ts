/**
 * Niveau de difficulté d'un cours — SOURCE UNIQUE.
 *
 * Pourquoi ce fichier existe : `(tabs)/courses.tsx` et `course/[slug].tsx` portaient chacun
 * leur copie de `normalizeLevel` + de la table des styles. Les copies ont divergé, et le
 * même cours s'affichait différemment selon l'écran :
 *   - la liste ignorait « Avancé » → vignette SANS badge de difficulté ;
 *   - le détail le reconnaissait mais retombait sur la branche par défaut → libellé
 *     « Avancé » en français dur (dans les 13 langues) peint en VERT « Débutant ».
 * Un cours avancé se présentait donc comme un cours pour débutants. Table unique désormais.
 *
 * Les valeurs canoniques sont en FRANÇAIS parce que c'est ce que la colonne `courses.level`
 * contient en base (relevé prod sur 380 cours : Intermédiaire×280, Débutant×69, Expert×22,
 * Avancé×9). La traduction se fait à l'affichage via `label_key`.
 */

export type LevelKey = 'Débutant' | 'Intermédiaire' | 'Avancé' | 'Expert'

export type LevelLabelKey = 'coursesBeginner' | 'coursesIntermediate' | 'coursesAdvanced' | 'coursesExpert'

export type LevelStyle = { label_key: LevelLabelKey; color: string; bg: string }

/**
 * Rampe de couleur = difficulté croissante (vert → ambre → orange → rouge). C'est la seule
 * dérogation assumée à l'identité or/noir : la sémantique du feu tricolore est universelle et
 * porte une information que l'or seul ne porterait pas.
 */
export const LEVEL_STYLES: Record<LevelKey, LevelStyle> = {
  'Débutant':      { label_key: 'coursesBeginner',     color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
  'Intermédiaire': { label_key: 'coursesIntermediate', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  'Avancé':        { label_key: 'coursesAdvanced',     color: '#FB923C', bg: 'rgba(251,146,60,0.12)' },
  'Expert':        { label_key: 'coursesExpert',       color: '#EF4444', bg: 'rgba(239,68,68,0.12)'  },
}

/**
 * `courses.level` est corrompu sur ~814/851 lignes, en deux saveurs mélangées : Latin-1 brut
 * (`Débutant`) et double-encodage UTF-8 (`DÃ©butant`). Les deux préservent le PRÉFIXE ASCII —
 * c'est sur lui qu'on s'appuie, ce qui rend l'app immunisée quel que soit l'état de la donnée.
 * Le nettoyage DB reste souhaitable (cf. APP-POLISH.md) mais n'est plus un prérequis d'affichage.
 *
 * Absorbe aussi les alias anglais (`Beginner`, `Advanced`, …) au cas où un import les injecte.
 * Renvoie `null` si le niveau est absent, et la valeur brute si elle est inconnue (l'appelant
 * décide alors de ne pas afficher de badge plutôt que d'en inventer un).
 */
export function normalizeLevel(raw?: string | null): string | null {
  if (!raw) return null
  const c = raw.toLowerCase()
  if (c.startsWith('interm'))                       return 'Intermédiaire'
  if (c.startsWith('avanc') || c.startsWith('adv')) return 'Avancé'
  if (c.startsWith('exp'))                          return 'Expert'
  if (c.startsWith('d') || c.startsWith('beg'))     return 'Débutant'
  return raw
}

/** Style du badge, ou `null` si le niveau est absent/inconnu — jamais de badge inventé. */
export function levelStyle(raw?: string | null): LevelStyle | null {
  const key = normalizeLevel(raw)
  return key ? (LEVEL_STYLES[key as LevelKey] ?? null) : null
}
