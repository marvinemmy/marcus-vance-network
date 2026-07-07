/**
 * useNodeService.ts
 * Connecte le téléphone au GCP via WebSocket (/node/connect) et traite
 * les tâches distribuées en arrière-plan.
 *
 * Intégrations :
 *   - detectDevice()  → p2p-heartbeat.ts  (info matériel + multiplicateur)
 *   - api()           → api-client.ts (enregistrement HTTP + crédits)
 *   - SecureStore     → UUID nœud + UUID licence (persistés entre sessions)
 *
 * Tâches supportées (sans modèle IA) :
 *   echo, hash, tokenize, embedding_preprocess, text_analysis, summarize
 *
 * Oukitel  12 GB → multiplicateur 2.0×  (flagship)
 * Samsung   4 GB → multiplicateur 1.0×  (mid-range)
 */

import { useEffect, useRef, useState } from 'react'
import * as SecureStore from 'expo-secure-store'
import * as FileSystem from 'expo-file-system/legacy'
import NetInfo from '@react-native-community/netinfo'
import { api } from './api-client'
import { detectDevice, getConnectivityState, reportTaskLoad } from './p2p-heartbeat'
import {
  getPublicKeyBase64, initSession, hasSession,
  encryptPayload, decryptPayload, clearSession,
} from './p2p-crypto'

// ── CDN config ────────────────────────────────────────────────────────────────
const CDN_DIR = (FileSystem.cacheDirectory ?? '') + 'p2p_chunks/'
const CDN_MAX_CHUNKS = 200   // ~100 MB max (512 KB × 200)

// ── Config ────────────────────────────────────────────────────────────────────

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? 'https://api.marcusvance.com').trim()
const WS_URL   = API_BASE
  .replace(/^https:\/\//, 'wss://')
  .replace(/^http:\/\//, 'ws://')
  + '/node/connect'

const NODE_UUID_KEY    = 'mvn_node_uuid'
const LICENSE_UUID_KEY = 'mvn_license_uuid'
const HEARTBEAT_MS     = 30_000        // 30 secondes
const CREDIT_REPORT_MS = 5 * 60_000   // 5 minutes
const RECONNECT_MS     = 15_000        // 15 secondes avant reconnexion

// ── Types ─────────────────────────────────────────────────────────────────────

export type NodeStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export type NodeState = {
  status:          NodeStatus
  nodeUuid:        string | null
  tasksProcessed:  number
  cpuSecondsTotal: number
  error:           string | null
}

// ── Traitement des tâches ─────────────────────────────────────────────────────

function processTask(type: string, payload: Record<string, any>): Record<string, any> {
  switch (type) {

    case 'echo':
      return { echo: payload }

    case 'hash': {
      // Implémentation djb2 — pas de dépendance crypto externe
      const text = String(payload.text ?? '')
      let h = 5381
      for (let i = 0; i < text.length; i++) {
        h = Math.imul(h, 31) + text.charCodeAt(i)
      }
      return { hash: (h >>> 0).toString(16).padStart(8, '0') }
    }

    case 'tokenize': {
      const text   = String(payload.text ?? '')
      const tokens = text.trim().split(/\s+/).filter(Boolean)
      return { tokens, count: tokens.length }
    }

    case 'embedding_preprocess': {
      const cleaned = String(payload.text ?? '')
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      return { text: cleaned }
    }

    case 'text_analysis': {
      const text  = String(payload.text ?? '')
      const words = text.trim().split(/\s+/).filter(Boolean)
      const sents = text.split(/[.!?]+/).filter(s => s.trim().length > 0)
      return { word_count: words.length, sentence_count: sents.length, char_count: text.length }
    }

    case 'summarize': {
      const text  = String(payload.text ?? '')
      const sents = text.split(/[.!?]+/).filter(s => s.trim().length > 0)
      const summary = sents.length <= 2
        ? text
        : `${sents[0].trim()}. ${sents[sents.length - 1].trim()}.`
      return { summary }
    }

    case 'compute_embedding':
      return { error: 'modele_absent' }

    case 'chunk_text': {
      const text       = String(payload.text ?? '')
      const maxChars   = Number(payload.max_chars ?? 500)
      const overlap    = Number(payload.overlap_chars ?? 50)
      const sentences  = text.split(/(?<=[.!?])\s+/)
      const chunks: string[] = []
      let current = ''
      for (const sent of sentences) {
        if ((current + ' ' + sent).length > maxChars && current) {
          chunks.push(current.trim())
          // Keep last <overlap> chars of current for context continuity
          current = current.slice(-overlap) + ' ' + sent
        } else {
          current = current ? current + ' ' + sent : sent
        }
      }
      if (current.trim()) chunks.push(current.trim())
      return { chunks, count: chunks.length }
    }

    case 'ngram_index': {
      const text  = String(payload.text ?? '').toLowerCase()
      const n     = Number(payload.n ?? 3)
      const words = text.replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean)
      const ngrams: Record<string, number> = {}
      for (let i = 0; i <= words.length - n; i++) {
        const gram = words.slice(i, i + n).join(' ')
        ngrams[gram] = (ngrams[gram] ?? 0) + 1
      }
      return { ngrams, unique: Object.keys(ngrams).length }
    }

    default:
      return { error: `type_inconnu: ${type}` }
  }
}

// ── UUID RFC 4122 v4 sans crypto native ───────────────────────────────────────

function uuidv4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useNodeService(enabled: boolean) {
  const [state, setState] = useState<NodeState>({
    status: 'disconnected', nodeUuid: null,
    tasksProcessed: 0, cpuSecondsTotal: 0, error: null,
  })

  // Refs mutables — pas de re-render sur chaque tick
  const wsRef          = useRef<WebSocket | null>(null)
  const heartbeatRef   = useRef<ReturnType<typeof setInterval> | null>(null)
  const creditRef      = useRef<ReturnType<typeof setInterval> | null>(null)
  const reconnectRef   = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Désabonnement NetInfo courant. FUITE corrigée : le listener créé dans ws.onopen
  // n'était retiré qu'à la chute du WiFi ; chaque reconnexion (onclose→reconnect→
  // onopen) en empilait un nouveau. On garde une seule référence, nettoyée à chaque
  // (ré)ouverture et dans _clearTimers.
  const netUnsubRef    = useRef<(() => void) | null>(null)
  const cpuSecsRef     = useRef(0)
  const licenseRef     = useRef<string | null>(null)
  // Pays réel du nœud (code ISO2) dérivé de la géo IP cachée par analytics.ts
  // (clé 'mv_geo_country'). Avant : 'FR' codé en dur → un nœud à Londres était
  // compté FR. null si la géo n'a pas encore été résolue → on n'affirme rien.
  const countryRef     = useRef<string | null>(null)
  const mountedRef     = useRef(false)
  const enabledRef     = useRef(enabled)

  useEffect(() => { enabledRef.current = enabled }, [enabled])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!enabled) {
      _cleanup()
      return
    }
    _start()
    return () => _cleanup()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])

  // ── Démarrage ──────────────────────────────────────────────────────────────

  async function _start() {
    if (wsRef.current) return

    if (mountedRef.current) {
      setState(s => ({ ...s, status: 'connecting', error: null }))
    }

    // 1. UUID nœud stable (généré une fois, persisté)
    let nodeUuid = await SecureStore.getItemAsync(NODE_UUID_KEY).catch(() => null)
    if (!nodeUuid) {
      nodeUuid = uuidv4()
      await SecureStore.setItemAsync(NODE_UUID_KEY, nodeUuid).catch(() => {})
    }
    if (mountedRef.current) setState(s => ({ ...s, nodeUuid }))

    // Pays réel du nœud (géo IP cachée par analytics.ts, clé 'mv_geo_country').
    // Best-effort : reste null si non résolu (on n'envoie pas de pays inventé).
    try { countryRef.current = await SecureStore.getItemAsync('mv_geo_country') } catch {}

    // 2. Enregistrement HTTP → licence UUID (une fois, mis en cache)
    let licenseUuid = await SecureStore.getItemAsync(LICENSE_UUID_KEY).catch(() => null)
    if (!licenseUuid) {
      try {
        const device = detectDevice()
        const res = await api('/node/register', {
          method: 'POST',
          body: JSON.stringify({
            uuid:      nodeUuid,
            cpu_model: `${device.brand} ${device.model}`,
            ram_gb:    Math.round(device.memoryMb / 1024 * 10) / 10,
            // Pays réel (géo IP) ; plus jamais 'FR' en dur. Si inconnu, on OMET la clé
            // pour laisser le défaut backend 'XX' (le champ est typé str non-nullable →
            // envoyer null provoquerait un 422 et raterait l'enregistrement).
            ...(countryRef.current ? { country: countryRef.current } : {}),
          }),
        })
        if (res?.license_uuid) {
          licenseUuid = res.license_uuid as string
          await SecureStore.setItemAsync(LICENSE_UUID_KEY, licenseUuid).catch(() => {})
        }
      } catch {
        // Pas critique — crédits non trackés jusqu'à reconnexion
      }
    }
    licenseRef.current = licenseUuid

    if (!enabledRef.current || !mountedRef.current) return

    // 3. Connexion WebSocket
    _openWebSocket(nodeUuid)
  }

  async function _openWebSocket(nodeUuid: string) {
    // WiFi guard — do not connect on cellular
    try {
      const net = await NetInfo.fetch()
      if (net.type !== 'wifi' || net.isConnected !== true) {
        if (mountedRef.current) setState(s => ({ ...s, status: 'disconnected', error: 'WiFi requis' }))
        // Retry when connectivity changes — un seul listener à la fois (stocké en ref
        // pour être nettoyé si on se désactive/démonte avant le retour du WiFi).
        if (netUnsubRef.current) { netUnsubRef.current(); netUnsubRef.current = null }
        netUnsubRef.current = NetInfo.addEventListener(state => {
          if (state.type === 'wifi' && state.isConnected) {
            if (netUnsubRef.current) { netUnsubRef.current(); netUnsubRef.current = null }
            if (enabledRef.current && mountedRef.current) _openWebSocket(nodeUuid)
          }
        })
        return
      }
    } catch { /* assume WiFi if NetInfo fails */ }

    // [C1] JWT pour l'auth serveur — récupéré ici mais transmis dans le MESSAGE
    // de handshake (voir ws.onopen), PAS dans l'URL. Les query strings sont
    // journalisées par les reverse-proxies/CDN (≠ headers) → un token en URL
    // fuit dans les logs et permet l'usurpation de session.
    let jwt: string | null = null
    try { jwt = await SecureStore.getItemAsync('elise_access_token') } catch {}

    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      if (!enabledRef.current) { ws.close(); return }

      const device = detectDevice()
      const { wifiConnected, isCharging, cpuLoadPercent } = getConnectivityState()
      ws.send(JSON.stringify({
        type:      'handshake',
        node_uuid: nodeUuid,
        ...(jwt ? { token: jwt } : {}),         // auth dans le message, jamais dans l'URL
        pub_key:   getPublicKeyBase64(),       // Cycle 5: clé publique X25519 éphémère
        metadata: {
          cpu_model:         `${device.brand} ${device.model}`,
          ram_gb:            Math.round(device.memoryMb / 1024 * 10) / 10,
          country:           countryRef.current,  // pays réel (géo IP) ou null, plus jamais 'FR' en dur
          wifi_connected:    wifiConnected,
          is_charging:       isCharging,
          cpu_load_percent:  cpuLoadPercent,
          capabilities:      ['echo', 'hash', 'tokenize', 'text_analysis', 'chunk_text',
                              'ngram_index', 'embedding_preprocess', 'summarize',
                              'cdn_store', 'cdn_retrieve'],
        },
      }))

      if (mountedRef.current) setState(s => ({ ...s, status: 'connected', error: null }))

      // Disconnect immediately if WiFi drops — no cellular contribution.
      // Stocké en ref + tout listener précédent retiré : sinon chaque reconnexion
      // (onclose→reconnect→onopen) empilait un listener NetInfo jamais libéré.
      if (netUnsubRef.current) { netUnsubRef.current(); netUnsubRef.current = null }
      netUnsubRef.current = NetInfo.addEventListener(netState => {
        if (netState.type !== 'wifi' || !netState.isConnected) {
          if (netUnsubRef.current) { netUnsubRef.current(); netUnsubRef.current = null }
          ws.close()
          if (mountedRef.current) setState(s => ({ ...s, status: 'disconnected', error: 'WiFi requis' }))
        }
      })

      // Heartbeat toutes les 30s — inclut CPU load
      heartbeatRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          const conn = getConnectivityState()
          ws.send(JSON.stringify({
            type:              'heartbeat',
            wifi_connected:    conn.wifiConnected,
            is_charging:       conn.isCharging,
            cpu_load_percent:  conn.cpuLoadPercent,
          }))
        }
      }, HEARTBEAT_MS)

      // Rapport de crédits toutes les 5 min
      creditRef.current = setInterval(() => {
        if (
          ws.readyState === WebSocket.OPEN
          && licenseRef.current
          && cpuSecsRef.current > 0
        ) {
          ws.send(JSON.stringify({
            type:              'credit_report',
            license_uuid:      licenseRef.current,
            cpu_seconds:       Math.round(cpuSecsRef.current),
            gpu_seconds:       0,
            consecutive_hours: 0,
          }))
          cpuSecsRef.current = 0
        }
      }, CREDIT_REPORT_MS)
    }

    ws.onmessage = (evt) => {
      let msg: any
      try { msg = JSON.parse(evt.data as string) } catch { return }

      switch (msg.type) {

        // ── Cycle 5 : établissement session ECDH ────────────────────────────
        case 'handshake_ack': {
          if (msg.pub_key && msg.e2e) {
            initSession(msg.pub_key)  // dérive la clé partagée X25519
          }
          break
        }

        // ── Cycle 5 : tâche chiffrée ────────────────────────────────────────
        case 'task_enc': {
          if (!hasSession()) break
          const plain = decryptPayload(msg.enc ?? '')
          if (!plain) break
          try {
            const inner = JSON.parse(plain)
            // Traiter comme une tâche normale
            const t0 = Date.now()
            reportTaskLoad(true)
            let result: Record<string, any>
            try {
              result = processTask(inner.task_type ?? '', inner.payload ?? {})
            } catch (e: any) {
              result = { error: e?.message ?? 'erreur_interne' }
            }
            reportTaskLoad(false)
            const elapsedMs = Date.now() - t0
            cpuSecsRef.current += elapsedMs / 1000

            const resultStr = JSON.stringify({ task_uuid: inner.task_uuid, result, elapsed_ms: elapsedMs })
            const enc = encryptPayload(resultStr)
            if (enc && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'task_result_enc', enc }))
            }
            if (mountedRef.current) {
              setState(s => ({ ...s, tasksProcessed: s.tasksProcessed + 1, cpuSecondsTotal: s.cpuSecondsTotal + elapsedMs / 1000 }))
            }
          } catch { /* ignore decode errors */ }
          break
        }

        case 'task': {
          const t0 = Date.now()
          reportTaskLoad(true)
          let result: Record<string, any>
          try {
            result = processTask(msg.task_type ?? '', msg.payload ?? {})
          } catch (e: any) {
            result = { error: e?.message ?? 'erreur_interne' }
          }
          reportTaskLoad(false)
          const elapsedMs = Date.now() - t0
          cpuSecsRef.current += elapsedMs / 1000

          ws.send(JSON.stringify({
            type:       'task_result',
            task_uuid:  msg.task_uuid,
            result,
            elapsed_ms: elapsedMs,
          }))

          if (mountedRef.current) {
            setState(s => ({
              ...s,
              tasksProcessed:  s.tasksProcessed + 1,
              cpuSecondsTotal: s.cpuSecondsTotal + elapsedMs / 1000,
            }))
          }
          break
        }

        case 'heartbeat_ack':
          break

        case 'credit_ack':
          break

        // ── Cycle 5 : gossip — un pair rejoint ou quitte ─────────────────────
        case 'peer_event':
          // Rien à faire côté mobile pour l'instant — loggable si utile
          break

        // ── CDN Cycle 4 : stockage distribué de chunks ──────────────────────

        case 'chunk_store': {
          const { cid, data: hexData, size } = msg
          if (typeof cid !== 'string' || cid.length !== 64 || typeof hexData !== 'string') break
          ;(async () => {
            try {
              await FileSystem.makeDirectoryAsync(CDN_DIR, { intermediates: true })
              // Évite de dépasser CDN_MAX_CHUNKS — purge les plus anciens si nécessaire
              try {
                const entries = await FileSystem.readDirectoryAsync(CDN_DIR)
                if (entries.length >= CDN_MAX_CHUNKS) {
                  const oldest = entries.slice(0, entries.length - CDN_MAX_CHUNKS + 1)
                  await Promise.all(oldest.map(f =>
                    FileSystem.deleteAsync(CDN_DIR + f, { idempotent: true }).catch(() => {})
                  ))
                }
              } catch { /* ignore */ }
              await FileSystem.writeAsStringAsync(CDN_DIR + cid, hexData, {
                encoding: FileSystem.EncodingType.UTF8,
              })
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'chunk_stored', cid, size: hexData.length / 2 }))
              }
              cpuSecsRef.current += 0.1
            } catch { /* silently ignore storage failures */ }
          })()
          break
        }

        case 'chunk_retrieve': {
          const { cid } = msg
          if (typeof cid !== 'string' || cid.length !== 64) break
          ;(async () => {
            try {
              const hexData = await FileSystem.readAsStringAsync(CDN_DIR + cid, {
                encoding: FileSystem.EncodingType.UTF8,
              })
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'chunk_data', cid, data: hexData }))
              }
              cpuSecsRef.current += 0.05
            } catch {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'chunk_data', cid, data: null, error: 'not_found' }))
              }
            }
          })()
          break
        }

        case 'chunk_delete': {
          const { cid } = msg
          if (typeof cid !== 'string' || cid.length !== 64) break
          FileSystem.deleteAsync(CDN_DIR + cid, { idempotent: true }).catch(() => {})
          break
        }
      }
    }

    ws.onerror = () => {
      if (mountedRef.current) setState(s => ({ ...s, status: 'error', error: 'Connexion réseau perdue' }))
    }

    ws.onclose = () => {
      _clearTimers()
      wsRef.current = null

      if (!enabledRef.current || !mountedRef.current) {
        if (mountedRef.current) setState(s => ({ ...s, status: 'disconnected' }))
        return
      }

      // Reconnexion automatique après 15s
      if (mountedRef.current) setState(s => ({ ...s, status: 'connecting' }))
      reconnectRef.current = setTimeout(() => {
        if (enabledRef.current && mountedRef.current) _openWebSocket(nodeUuid)
      }, RECONNECT_MS)
    }
  }

  // ── Nettoyage ──────────────────────────────────────────────────────────────

  function _clearTimers() {
    if (heartbeatRef.current) { clearInterval(heartbeatRef.current); heartbeatRef.current = null }
    if (creditRef.current)    { clearInterval(creditRef.current);    creditRef.current    = null }
    if (reconnectRef.current) { clearTimeout(reconnectRef.current);  reconnectRef.current = null }
    // Retire le listener NetInfo courant (évite l'empilement à chaque reconnexion).
    if (netUnsubRef.current)  { netUnsubRef.current();               netUnsubRef.current  = null }
  }

  function _cleanup() {
    _clearTimers()
    clearSession()  // Cycle 5 : efface la clé de session ECDH
    if (wsRef.current) {
      wsRef.current.onclose = null  // évite la reconnexion auto
      wsRef.current.close()
      wsRef.current = null
    }
    if (mountedRef.current) setState(s => ({ ...s, status: 'disconnected' }))
  }

  return state
}
