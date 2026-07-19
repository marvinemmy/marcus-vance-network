import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * Hauteur RÉELLE du clavier, en points — 0 quand il est fermé.
 *
 * Pourquoi ce hook existe (mesuré sur appareil le 18/07, Galaxy A12 / Android 13) :
 * `KeyboardAvoidingView` ne fonctionne sur Android QUE si la fenêtre se redimensionne à
 * l'ouverture du clavier. Ici elle ne se redimensionne PAS (malgré
 * `windowSoftInputMode="adjustResize"` dans le manifeste), donc le composant ne reçoit
 * aucun signal : le composer restait mesuré à y=1282 pendant que le clavier occupait
 * l'écran à partir de y≈1040 — le champ de saisie était littéralement dessous. C'est le
 * défaut que Marvin a signalé (« le clavier cache le message en cours de rédaction »), et
 * ni `behavior=undefined` ni `behavior='height'` ne pouvaient le corriger : les deux
 * dépendent du même signal absent.
 *
 * Ce hook écoute l'ÉVÉNEMENT clavier directement (`keyboardDidShow/Hide`, qui arrive
 * toujours) et rend sa hauteur. On l'applique en `paddingBottom` : plus aucune dépendance
 * au redimensionnement de la fenêtre.
 *
 * NB Android : on écoute `keyboardDidShow` (et non `WillShow`, iOS uniquement).
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'

    const onShow = Keyboard.addListener(showEvt as any, (e: any) => {
      setHeight(e?.endCoordinates?.height ?? 0)
    })
    const onHide = Keyboard.addListener(hideEvt as any, () => setHeight(0))

    return () => { onShow.remove(); onHide.remove() }
  }, [])

  return height
}
