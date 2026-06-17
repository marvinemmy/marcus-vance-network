import { useState, useEffect, useCallback } from 'react'
import * as SecureStore from 'expo-secure-store'

const KEY = 'p2p_opted_in'

export type P2PConsentState = 'loading' | 'unknown' | 'accepted' | 'declined'

export function useP2PConsent() {
  const [state, setState] = useState<P2PConsentState>('loading')

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then(val => setState(val === 'true' ? 'accepted' : val === 'false' ? 'declined' : 'unknown'))
      .catch(() => setState('unknown'))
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
