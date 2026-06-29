import { useEffect, useState } from 'react'
import NetInfo from '@react-native-community/netinfo'

/**
 * État de connectivité réseau, basé sur NetInfo (événementiel).
 *
 * On s'abonne à `NetInfo.addEventListener` : la valeur se rafraîchit
 * INSTANTANÉMENT à chaque changement (perte ET reconnexion WiFi/data),
 * ce qui corrige la bannière « hors ligne » affichée à tort en WiFi
 * (l'ancien ping HTTP toutes les 15 s ratait les reconnexions et
 * produisait des faux positifs sur erreur réseau transitoire).
 *
 * On démarre optimiste (`true`) pour éviter un flash de bannière au
 * premier rendu avant le premier événement NetInfo.
 */
export function useNetwork() {
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    let mounted = true

    const apply = (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => {
      if (!mounted) return
      // `isInternetReachable` peut être null tant que la sonde n'a pas tranché :
      // dans ce cas on se fie à `isConnected` pour ne pas masquer une vraie connexion.
      const reachable =
        state.isInternetReachable === null ? state.isConnected : state.isInternetReachable
      setIsOnline(reachable !== false)
    }

    // état courant immédiat + abonnement aux changements
    NetInfo.fetch().then(apply).catch(() => {})
    const unsubscribe = NetInfo.addEventListener(apply)

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  return isOnline
}
