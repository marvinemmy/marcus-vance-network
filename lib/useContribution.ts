import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'
import { useLang } from './LanguageContext'
import type { T } from './i18n'

type Tier = 'none' | 'starter' | 'contributor' | 'active' | 'champion'

type RawContribution = {
  score: number
  nodeId: string | null
  licenseKey: string | null
  tier: Tier
  nextTierAt: number
}

type ContributionData = RawContribution & {
  tierLabel: string
  unlockHint: string
}

function getTier(score: number): Pick<RawContribution, 'tier' | 'nextTierAt'> {
  if (score === 0) return { tier: 'none', nextTierAt: 10 }
  if (score < 25) return { tier: 'starter', nextTierAt: 25 }
  if (score < 50) return { tier: 'contributor', nextTierAt: 50 }
  if (score < 75) return { tier: 'active', nextTierAt: 75 }
  return { tier: 'champion', nextTierAt: 100 }
}

function tierLabelFor(tier: Tier, t: T): string {
  switch (tier) {
    case 'none':        return t.tierInactive
    case 'starter':     return t.tierStarter
    case 'contributor': return t.tierContributor
    case 'active':      return t.tierActive
    case 'champion':    return t.tierChampion
  }
}

function unlockHintFor(score: number, tier: Tier, nextTierAt: number, t: T): string {
  if (tier === 'none')     return t.tierHintActivate
  if (tier === 'champion') return t.tierHintFullAccess
  const remaining = String(nextTierAt - score)
  if (tier === 'starter')     return t.tierHintAdvanced.replace('{{n}}', remaining)
  if (tier === 'contributor') return t.tierHintPremium.replace('{{n}}', remaining)
  return t.tierHintFullCatalog.replace('{{n}}', remaining)
}

export function useContribution() {
  const { t } = useLang()
  const [raw, setRaw] = useState<RawContribution>({
    score: 0, nodeId: null, licenseKey: null,
    tier: 'none', nextTierAt: 10,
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
      setRaw({ score, nodeId: profile.node_id, licenseKey: profile.license_key, ...getTier(score) })
    }
  }, [])

  useEffect(() => {
    refresh()
    // Mise à jour toutes les 60s pour refléter l'accumulation de crédits P2P en cours de session
    const id = setInterval(refresh, 60_000)
    return () => clearInterval(id)
  }, [refresh])

  const data: ContributionData = {
    ...raw,
    tierLabel: tierLabelFor(raw.tier, t),
    unlockHint: unlockHintFor(raw.score, raw.tier, raw.nextTierAt, t),
  }

  return { ...data, refresh }
}
