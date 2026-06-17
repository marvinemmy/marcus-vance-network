import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'

export type Profile = {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  country: string | null
  address: string | null
  plan: string | null
  license_key: string | null
  node_id: string | null
  avatar_url: string | null
  contribution_score: number | null
}

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [email, setEmail] = useState('')
  const [userId, setUserId] = useState('')
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const { data: authData, error: authErr } = await supabase.auth.getUser()
    if (authErr || !authData?.user) { setLoading(false); return }
    const user = authData.user
    setEmail(user.email ?? '')
    setUserId(user.id)
    const { data } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, phone, country, address, plan, license_key, node_id, avatar_url, contribution_score')
      .eq('id', user.id)
      .single()
    if (data) setProfile(data)
    setLoading(false)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const displayName = profile?.first_name
    ? `${profile.first_name}${profile.last_name ? ' ' + profile.last_name : ''}`
    : email.split('@')[0] || ''

  const initials = [profile?.first_name?.[0], profile?.last_name?.[0]]
    .filter(Boolean).join('').toUpperCase() || email[0]?.toUpperCase() || 'M'

  const contribution = Math.min(100, Math.max(0, profile?.contribution_score ?? 0))

  return { profile, email, userId, loading, refresh, displayName, initials, contribution }
}
