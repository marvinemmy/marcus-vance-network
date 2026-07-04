// Source UNIQUE du solde de crédits (et gems) pour toute l'app.
// Avant : chaque écran (Home, Cours, Podcasts, Profil, détail série) avait son propre
// état local `credits` → 3 valeurs différentes possibles à l'écran (0 / 10 / 20).
// Maintenant tous lisent le même contexte, rafraîchi au retour au premier plan.
import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react'
import { AppState } from 'react-native'
import { api } from './api-client'

type CreditsState = {
  credits: number
  gems: number
  loading: boolean
  refresh: () => Promise<void>
}

const CreditsContext = createContext<CreditsState>({
  credits: 0,
  gems: 0,
  loading: false,
  refresh: async () => {},
})

export function CreditsProvider({ children }: { children: ReactNode }) {
  const [credits, setCredits] = useState(0)
  const [gems, setGems] = useState(0)
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    // On appelle l'API directement (et pas creditsApi/gemsApi.getBalance qui avalent
    // l'erreur réseau en `balance: 0`) : ainsi un échec réseau REJETTE la promesse →
    // allSettled la marque 'rejected' → on NE touche PAS au solde et on garde le
    // dernier connu, au lieu de le faire « tomber à 0 » hors-ligne.
    try {
      const [c, g] = await Promise.allSettled([api('/api/credits'), api('/api/gems')])
      if (c.status === 'fulfilled' && typeof c.value?.balance === 'number') setCredits(c.value.balance)
      if (g.status === 'fulfilled' && typeof g.value?.balance === 'number') setGems(g.value.balance)
    } catch {}
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
    // Rafraîchit quand l'app revient au premier plan (solde toujours à jour, partout).
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') refresh()
    })
    return () => sub.remove()
  }, [refresh])

  return (
    <CreditsContext.Provider value={{ credits, gems, loading, refresh }}>
      {children}
    </CreditsContext.Provider>
  )
}

export const useCredits = () => useContext(CreditsContext)
