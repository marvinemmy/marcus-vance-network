/**
 * badgeImages — mappe une clé de badge (code backend, id, ou slug) vers son
 * illustration `assets/badges/badge_NN_slug.jpg`.
 *
 * Metro exige des `require()` STATIQUES (littéraux) → table figée ci-dessous.
 * `badgeImage(key)` renvoie la source d'image, ou `null` si aucune illustration
 * ne correspond (l'appelant retombe alors sur l'emoji).
 *
 * Deux niveaux de clés :
 *  - SLUG : le nom de fichier friendly (first_lesson, course_starter, …).
 *  - ALIAS : le `code` réel côté DB (db/schema.py _seed_leagues_and_badges) qui
 *    diffère du slug pour 7 badges (ex. five_courses → binge_learner) + quelques
 *    ids du repli local hors-ligne (lesson-1, streak-7).
 */
import type { ImageSourcePropType } from 'react-native'

// Table SLUG → image (require statique, un par badge).
const BY_SLUG: Record<string, ImageSourcePropType> = {
  first_lesson: require('../assets/badges/badge_01_first_lesson.jpg'),
  course_starter: require('../assets/badges/badge_02_course_starter.jpg'),
  graduate: require('../assets/badges/badge_03_graduate.jpg'),
  binge_learner: require('../assets/badges/badge_04_binge_learner.jpg'),
  scholar: require('../assets/badges/badge_05_scholar.jpg'),
  knowledge_master: require('../assets/badges/badge_06_knowledge_master.jpg'),
  marketing_master: require('../assets/badges/badge_07_marketing_master.jpg'),
  business_master: require('../assets/badges/badge_08_business_master.jpg'),
  sales_master: require('../assets/badges/badge_09_sales_master.jpg'),
  ai_master: require('../assets/badges/badge_10_ai_master.jpg'),
  mindset_master: require('../assets/badges/badge_11_mindset_master.jpg'),
  content_master: require('../assets/badges/badge_12_content_master.jpg'),
  first_podcast: require('../assets/badges/badge_13_first_podcast.jpg'),
  audiophile: require('../assets/badges/badge_14_audiophile.jpg'),
  podcast_series: require('../assets/badges/badge_15_podcast_series.jpg'),
  first_p2p: require('../assets/badges/badge_16_first_p2p.jpg'),
  quality_critic: require('../assets/badges/badge_17_quality_critic.jpg'),
  streak_7: require('../assets/badges/badge_18_streak_7.jpg'),
  streak_30: require('../assets/badges/badge_19_streak_30.jpg'),
  league_advance: require('../assets/badges/badge_20_league_advance.jpg'),
  league_gold: require('../assets/badges/badge_21_league_gold.jpg'),
  league_diamond: require('../assets/badges/badge_22_league_diamond.jpg'),
  league_obsidian: require('../assets/badges/badge_23_league_obsidian.jpg'),
}

// Table ALIAS (code DB réel ou id repli local) → SLUG image.
const ALIAS: Record<string, keyof typeof BY_SLUG> = {
  // Codes backend (db/schema.py) qui diffèrent du slug de fichier.
  first_course_unlock: 'course_starter',
  first_course_done: 'graduate',
  five_courses: 'binge_learner',
  ten_courses: 'scholar',
  twenty_courses: 'knowledge_master',
  five_podcasts: 'audiophile',
  rated_course: 'quality_critic',
  // Ids du repli local hors-ligne (displayBadges de profile.tsx).
  'lesson-1': 'first_lesson',
  'streak-7': 'streak_7',
}

/** Source d'image pour une clé de badge, ou null si aucune illustration. */
export function badgeImage(key?: string | null): ImageSourcePropType | null {
  if (!key) return null
  if (BY_SLUG[key]) return BY_SLUG[key]
  const slug = ALIAS[key]
  return slug ? BY_SLUG[slug] : null
}
