import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'

type ContributionData = {
  score: number
  nodeId: string | null
  licenseKey: string | null
  tier: 'none' | 'starter' | 'contributor' | 'active' | 'champion'
  nextTierAt: number
  tierLabel: string
  unlockHint: string
}

function getTier(score: number): Omit<ContributionData, 'score' | 'nodeId' | 'licenseKey'> {
  if (score === 0) return { tier: 'none', nextTierAt: 10, tierLabel: 'Inactif', unlockHint: 'Activez votre nœud pour commencer' }
  if (score < 25) return { tier: 'starter', nextTierAt: 25, tierLabel: 'Débutant', unlockHint: `${25 - score}% pour débloquer les cours avancés` }
  if (score < 50) return { tier: 'contributor', nextTierAt: 50, tierLabel: 'Contributeur', unlockHint: `${50 - score}% pour débloquer les séries premium` }
  if (score < 75) return { tier: 'active', nextTierAt: 75, tierLabel: 'Actif', unlockHint: `${75 - score}% pour le catalogue complet` }
  return { tier: 'champion', nextTierAt: 100, tierLabel: 'Champion', unlockHint: 'Accès complet débloqué' }
}

export function useContribution() {
  const [data, setData] = useState<ContributionData>({
    score: 0, nodeId: null, licenseKey: null,
    tier: 'none', nextTierAt: 10, tierLabel: 'Inactif',
    unlockHint: 'Activez votre nœud pour commencer',
  })

  const refresh = useCallback(async () => {
    const { data: authData, error: authErr } = await supabase.auth.getUser()
    if (authErr || !authData?.user) return
    const user = authData.user
    const { data: profile } = await supabase
      .from('profiles')
      .select('contribution_score, node_id, license_key')
      .eq('id', user.id)
      .single()
    if (profile) {
      const score = Math.min(100, Math.max(0, profile.contribution_score ?? 0))
      setData({ score, nodeId: profile.node_id, licenseKey: profile.license_key, ...getTier(score) })
    }
  }, [])

  useEffect(() => {
    refresh()
    // Mise à jour toutes les 60s pour refléter l'accumulation de crédits P2P en cours de session
    const id = setInterval(refresh, 60_000)
    return () => clearInterval(id)
  }, [refresh])

  return { ...data, refresh }
}
