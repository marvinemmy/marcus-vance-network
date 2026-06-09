import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

const PING_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://1.1.1.1'

export function useNetwork() {
  const [isOnline, setIsOnline] = useState(true)

  useEffect(() => {
    let mounted = true

    async function check() {
      try {
        const res = await fetch(PING_URL, {
          method: 'HEAD',
          signal: AbortSignal.timeout(4000),
        })
        if (mounted) setIsOnline(res.ok || res.status < 500)
      } catch {
        if (mounted) setIsOnline(false)
      }
    }

    check()
    const interval = setInterval(check, 15000)
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') check()
    })

    return () => {
      mounted = false
      clearInterval(interval)
      sub.remove()
    }
  }, [])

  return isOnline
}
