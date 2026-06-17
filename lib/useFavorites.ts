import { useState, useCallback, useEffect } from 'react'
import { supabase } from './supabase'

type ItemType = 'podcast' | 'course'

export function useFavorites(itemType: ItemType) {
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set())
  const [userId, setUserId] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      const { data: authData, error: authErr } = await supabase.auth.getUser()
      if (authErr || !authData?.user) return
      const user = authData.user
      setUserId(user.id)
      const { data } = await supabase
        .from('favorites')
        .select('item_id')
        .eq('user_id', user.id)
        .eq('item_type', itemType)
      setFavoriteIds(new Set((data ?? []).map((r: any) => r.item_id)))
    }
    load()
  }, [itemType])

  const toggle = useCallback(async (itemId: string) => {
    if (!userId) return
    const isFav = favoriteIds.has(itemId)
    setFavoriteIds(prev => {
      const next = new Set(prev)
      isFav ? next.delete(itemId) : next.add(itemId)
      return next
    })
    if (isFav) {
      await supabase.from('favorites').delete()
        .eq('user_id', userId).eq('item_id', itemId).eq('item_type', itemType)
    } else {
      await supabase.from('favorites').insert({
        user_id: userId, item_id: itemId, item_type: itemType,
        created_at: new Date().toISOString(),
      })
    }
  }, [userId, favoriteIds, itemType])

  const isFavorite = useCallback((itemId: string) => favoriteIds.has(itemId), [favoriteIds])

  return { favoriteIds, toggle, isFavorite }
}
