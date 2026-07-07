import { useState, useEffect, useCallback } from 'react'
import * as SecureStore from 'expo-secure-store'

const KEY = 'p2p_opted_in'

export type P2PConsentState = 'loading' | 'unknown' | 'accepted' | 'declined'

export function useP2PConsent() {
  const [state, setState] = useState<P2PConsentState>('loading')

  // OPT-OUT : la participation au réseau est déjà acceptée dans les CGU à l'inscription
  // (et sans contribution, l'utilisateur n'a aucun crédit → aucun accès au contenu).
  // Donc P2P est ACTIVÉ par défaut ; seul un OFF explicite depuis le Profil ('false')
  // le désactive. Plus de porte de consentement bloquante au lancement.
  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then(val => setState(val === 'false' ? 'declined' : 'accepted'))
      .catch(() => setState('accepted'))
  }, [])

  const accept = useCallback(async () => {
    await SecureStore.setItemAsync(KEY, 'true').catch(() => {})
    setState('accepted')
  }, [])

  const decline = useCallback(async () => {
    await SecureStore.setItemAsync(KEY, 'false').catch(() => {})
    setState('declined')
  }, [])

  const toggle = useCallback(async (value: boolean) => {
    if (value) { await accept() } else { await decline() }
  }, [accept, decline])

  return { state, accept, decline, toggle, optedIn: state === 'accepted' }
}
