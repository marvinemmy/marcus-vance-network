/**
 * useMdnsDiscovery.ts — Découverte LAN du serveur Élise via mDNS/Zeroconf.
 *
 * Cherche le service _elise._tcp.local. sur le réseau WiFi local.
 * Si trouvé, retourne l'URL de l'API LAN (ex: http://192.168.1.42:8001).
 * Permet un mode hors-ligne partiel quand le serveur Render.com est inaccessible.
 *
 * Nécessite : react-native-zeroconf (installé avec --ignore-scripts)
 *
 * Usage :
 *   const { lanUrl, isSearching, found } = useMdnsDiscovery()
 *   const apiBase = lanUrl ?? 'https://marcus-vance-api.onrender.com'
 */

import { useEffect, useRef, useState } from 'react'

const SERVICE_TYPE   = '_elise'
const SERVICE_PROTO  = '_tcp'
const SEARCH_TIMEOUT = 8000    // abandon après 8s si rien trouvé
const RETRY_INTERVAL = 30000   // réessai toutes les 30s

export type MdnsState = {
  lanUrl:     string | null   // ex: 'http://192.168.1.42:8001'
  isSearching: boolean
  found:       boolean
}

export function useMdnsDiscovery(): MdnsState {
  const [lanUrl,      setLanUrl]      = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [found,       setFound]       = useState(false)

  const zeroconfRef   = useRef<any>(null)
  const timeoutRef    = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryRef      = useRef<ReturnType<typeof setInterval> | null>(null)
  const mountedRef    = useRef(true)

  const _stopSearch = () => {
    try { zeroconfRef.current?.stop() } catch { /* ignore */ }
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null }
  }

  const _startSearch = () => {
    if (!mountedRef.current) return
    let ZeroconfClass: any
    try {
      ZeroconfClass = require('react-native-zeroconf').default
    } catch {
      return  // non disponible (simulator ou module non lié)
    }

    _stopSearch()
    setIsSearching(true)

    try {
      const zc = new ZeroconfClass()
      zeroconfRef.current = zc

      zc.on('resolved', (service: any) => {
        if (!mountedRef.current) return
        const host = service.host ?? service.addresses?.[0]
        const port = service.port ?? 8001
        if (!host) return

        const url = `http://${host}:${port}`
        setLanUrl(url)
        setFound(true)
        setIsSearching(false)
        _stopSearch()
        // Stopper le retry — on a trouvé
        if (retryRef.current) { clearInterval(retryRef.current); retryRef.current = null }
      })

      zc.on('error', () => {
        if (!mountedRef.current) return
        setIsSearching(false)
      })

      zc.scan(SERVICE_TYPE, SERVICE_PROTO, 'local.')

      // Timeout : si rien trouvé après 8s, on arrête proprement
      timeoutRef.current = setTimeout(() => {
        if (!mountedRef.current) return
        _stopSearch()
        setIsSearching(false)
      }, SEARCH_TIMEOUT)

    } catch {
      setIsSearching(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    _startSearch()

    // Relancer la découverte si toujours pas trouvé
    retryRef.current = setInterval(() => {
      if (!found) _startSearch()
    }, RETRY_INTERVAL)

    return () => {
      mountedRef.current = false
      _stopSearch()
      if (retryRef.current) clearInterval(retryRef.current)
    }
  }, [])

  return { lanUrl, isSearching, found }
}
