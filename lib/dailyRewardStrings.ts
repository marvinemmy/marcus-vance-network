/**
 * dailyRewardStrings.ts — libellés du COFFRE QUOTIDIEN, isolés du gros i18n.ts.
 *
 * Pourquoi un module dédié plutôt que d'étendre `T` : `i18n.ts` fait ~10 000 lignes
 * et son type `T` impose CHAQUE clé dans les 13 langues. Garder ici les quelques
 * libellés du coffre reste TYPÉ (le `Record<Lang, …>` échoue à compiler si une langue
 * manque) sans alourdir le fichier central. Même contrat multilingue, portée locale.
 */
import type { Lang } from './langResolve'

export type DailyRewardStrings = {
  title: string        // titre de la carte
  ready: string        // sous-titre quand le coffre est réclamable
  claimed: string      // sous-titre après réclamation (« reviens demain »)
  cta: string          // bouton d'ouverture
  openedTitle: string  // titre de la cinématique de récompense
  jackpotTitle: string // titre quand c'est le jackpot de série (jour multiple de 7)
  gemsUnit: string     // libellé de l'unité affichée sous le nombre (ex. « GEMS »)
  great: string        // bouton de fermeture de la cinématique
}

export const DAILY_REWARD_STRINGS: Record<Lang, DailyRewardStrings> = {
  fr: { title: 'Coffre du jour', ready: 'Ta récompense du jour t’attend', claimed: 'Reviens demain pour un nouveau coffre', cta: 'Ouvrir', openedTitle: 'Coffre ouvert !', jackpotTitle: 'Jackpot !', gemsUnit: 'gems', great: 'Super' },
  en: { title: 'Daily chest', ready: 'Your daily reward is waiting', claimed: 'Come back tomorrow for a new chest', cta: 'Open', openedTitle: 'Chest opened!', jackpotTitle: 'Jackpot!', gemsUnit: 'gems', great: 'Great' },
  es: { title: 'Cofre diario', ready: 'Tu recompensa diaria te espera', claimed: 'Vuelve mañana por un nuevo cofre', cta: 'Abrir', openedTitle: '¡Cofre abierto!', jackpotTitle: '¡Premio gordo!', gemsUnit: 'gemas', great: 'Genial' },
  it: { title: 'Scrigno del giorno', ready: 'La tua ricompensa ti aspetta', claimed: 'Torna domani per un nuovo scrigno', cta: 'Apri', openedTitle: 'Scrigno aperto!', jackpotTitle: 'Jackpot!', gemsUnit: 'gemme', great: 'Ottimo' },
  pt: { title: 'Baú diário', ready: 'Sua recompensa diária espera por você', claimed: 'Volte amanhã para um novo baú', cta: 'Abrir', openedTitle: 'Baú aberto!', jackpotTitle: 'Jackpot!', gemsUnit: 'gemas', great: 'Ótimo' },
  ru: { title: 'Ежедневный сундук', ready: 'Ваша ежедневная награда ждёт', claimed: 'Возвращайтесь завтра за новым сундуком', cta: 'Открыть', openedTitle: 'Сундук открыт!', jackpotTitle: 'Джекпот!', gemsUnit: 'кристаллы', great: 'Отлично' },
  de: { title: 'Tägliche Truhe', ready: 'Deine tägliche Belohnung wartet', claimed: 'Komm morgen für eine neue Truhe wieder', cta: 'Öffnen', openedTitle: 'Truhe geöffnet!', jackpotTitle: 'Jackpot!', gemsUnit: 'Gems', great: 'Super' },
  zh: { title: '每日宝箱', ready: '你的每日奖励在等你', claimed: '明天再来领取新宝箱', cta: '打开', openedTitle: '宝箱已打开！', jackpotTitle: '大奖！', gemsUnit: '宝石', great: '太棒了' },
  hi: { title: 'दैनिक संदूक', ready: 'आपका दैनिक इनाम इंतज़ार कर रहा है', claimed: 'नए संदूक के लिए कल वापस आएं', cta: 'खोलें', openedTitle: 'संदूक खुल गया!', jackpotTitle: 'जैकपॉट!', gemsUnit: 'रत्न', great: 'बढ़िया' },
  ar: { title: 'صندوق اليوم', ready: 'مكافأتك اليومية بانتظارك', claimed: 'عد غدًا للحصول على صندوق جديد', cta: 'افتح', openedTitle: 'تم فتح الصندوق!', jackpotTitle: 'جائزة كبرى!', gemsUnit: 'جواهر', great: 'رائع' },
  id: { title: 'Peti harian', ready: 'Hadiah harianmu menanti', claimed: 'Kembali besok untuk peti baru', cta: 'Buka', openedTitle: 'Peti dibuka!', jackpotTitle: 'Jackpot!', gemsUnit: 'permata', great: 'Keren' },
  ja: { title: 'デイリーチェスト', ready: '今日の報酬が待っています', claimed: '明日また新しいチェストを', cta: '開ける', openedTitle: 'チェストを開けた！', jackpotTitle: 'ジャックポット！', gemsUnit: 'ジェム', great: 'いいね' },
  tr: { title: 'Günlük sandık', ready: 'Günlük ödülün seni bekliyor', claimed: 'Yeni sandık için yarın gel', cta: 'Aç', openedTitle: 'Sandık açıldı!', jackpotTitle: 'Büyük ikramiye!', gemsUnit: 'cevher', great: 'Harika' },
}

export function dailyRewardStrings(lang: Lang): DailyRewardStrings {
  return DAILY_REWARD_STRINGS[lang] ?? DAILY_REWARD_STRINGS.en
}
