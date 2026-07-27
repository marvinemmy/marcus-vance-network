import { Share } from 'react-native'

/**
 * shareCard.ts — PARTAGE D'UNE VUE EN IMAGE (boucle virale organique).
 *
 * Avant, l'app ne partageait que du TEXTE (`Share.share({ message })`) : un certificat
 * ou une carte de série superbes se réduisaient à quelques lignes dans WhatsApp. Ici on
 * CAPTURE la vue en PNG puis on ouvre la feuille de partage native avec l'IMAGE — chaque
 * récompense devient un visuel qu'on a envie de montrer (IG Story, WhatsApp, X), donc un
 * canal d'acquisition gratuit.
 *
 * ROBUSTESSE : `react-native-view-shot` et `expo-sharing` sont des modules NATIFS. Tant
 * que le build EAS ne les a pas liés, on les charge en `require` paresseux et on RETOMBE
 * proprement sur le partage TEXTE historique (aucun crash, comportement inchangé). Après
 * un rebuild incluant ces deux dépendances, le même bouton partage l'image.
 *   → AVANT LE PROCHAIN BUILD : `npx expo install react-native-view-shot expo-sharing`
 *     (épingle les versions exactes compatibles SDK 56), puis rebuild.
 */

let _viewShot: any = null
let _sharing: any = null
try { _viewShot = require('react-native-view-shot') } catch { /* pas encore dans le build */ }
try { _sharing = require('expo-sharing') } catch { /* pas encore dans le build */ }

/** Vrai si le build courant sait produire et partager une image (modules natifs liés). */
export function canShareImage(): boolean {
  return !!(_viewShot && _viewShot.captureRef)
}

/**
 * Capture la vue référencée (`ref` d'un composant monté) en PNG et ouvre la feuille de
 * partage native avec l'image. Repli sur le partage TEXTE (`fallbackMessage`) si les
 * modules natifs sont absents, si la capture échoue, ou si aucune cible de partage
 * d'image n'est disponible. Ne lève jamais.
 */
export async function shareViewAsImage(
  ref: any,
  fallbackMessage: string,
  dialogTitle?: string,
): Promise<void> {
  try {
    if (_viewShot && _viewShot.captureRef && ref && ref.current) {
      const uri: string = await _viewShot.captureRef(ref, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      })
      if (_sharing && _sharing.isAvailableAsync && (await _sharing.isAvailableAsync())) {
        await _sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: dialogTitle ?? 'Partager',
          UTI: 'public.png',
        })
        return
      }
    }
  } catch {
    /* capture/partage image indisponible → repli texte ci-dessous */
  }
  await Share.share({ message: fallbackMessage }).catch(() => {})
}
