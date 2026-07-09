/**
 * deviceLocale.ts — locale de l'appareil, SANS module natif supplémentaire.
 *
 * On lit d'abord les constantes exposées par le cœur de React Native, disponibles
 * de façon SYNCHRONE : la langue correcte est donc connue dès le premier rendu, sans
 * éclair de français avant l'anglais (ou l'inverse).
 *
 * Pourquoi pas `expo-localization` : c'est un module NATIF. L'ajouter oblige à
 * reconstruire l'APK, alors que les correctifs atteignent les utilisateurs par OTA
 * (bundle JS seul). Une dépendance déclarée mais non installée casserait en plus le
 * bundle Metro. Les constantes RN couvrent le besoin sans rien reconstruire.
 *
 * `Intl` ferme la marche : sous Hermes il renvoie régulièrement `en-US` quelle que
 * soit la langue du téléphone — c'est précisément ce qui affichait tout le pre-login
 * en anglais. On ne le consulte donc qu'en dernier recours.
 */
import { I18nManager, NativeModules, Platform } from 'react-native'

/** Locales de l'appareil, de la plus fiable à la moins fiable (ex. `['fr_FR', 'fr-FR']`). */
export function deviceLocaleCandidates(): string[] {
  const candidates: string[] = []
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) candidates.push(value)
  }

  // Android : `localeIdentifier` (ex. `fr_FR`) vient des constantes natives RN.
  try {
    add((I18nManager as any)?.getConstants?.()?.localeIdentifier)
  } catch {}

  // iOS : réglages système exposés par RCTSettingsManager.
  if (Platform.OS === 'ios') {
    try {
      const settings = (NativeModules as any)?.SettingsManager?.settings
      add(settings?.AppleLocale)
      if (Array.isArray(settings?.AppleLanguages)) add(settings.AppleLanguages[0])
    } catch {}
  }

  // Dernier recours, peu fiable sous Hermes.
  try {
    add(Intl.DateTimeFormat().resolvedOptions().locale)
  } catch {}

  return candidates
}
