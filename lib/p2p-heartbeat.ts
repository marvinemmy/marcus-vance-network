/**
 * p2p-heartbeat.ts
 * Tracks real active/idle minutes on device, scales by hardware power,
 * and reports to the GCP server every REPORT_INTERVAL_MS.
 *
 * Power multiplier is based on device RAM:
 *   < 3 GB  → 0.5×   (low-end)
 *   3–5 GB  → 1.0×   (mid-range)
 *   6–9 GB  → 1.5×   (high-end)
 *  10+ GB   → 2.0×   (flagship — Samsung S series, Pixel 8 Pro, etc.)
 *
 * Contribution score (0–100) is updated server-side from the last 7 days
 * of weighted minutes. Users can monitor their idle/sleep periods in the
 * Elise P2P dashboard.
 */

import { AppState, AppStateStatus } from 'react-native'
import * as Device from 'expo-device'
import * as Battery from 'expo-battery'
import NetInfo from '@react-native-community/netinfo'
import { api } from './api-client'

const TICK_MS            = 60_000    // 1-minute tick
const REPORT_INTERVAL_MS = 5 * 60_000 // report every 5 min

type Session = {
  activeSec:   number
  idleSec:     number
  lastTickAt:  number
  appState:    AppStateStatus
}

let _session: Session | null = null
let _tickTimer: ReturnType<typeof setInterval> | null = null
let _jsLoadTimer: ReturnType<typeof setInterval> | null = null
let _appStateSub: { remove(): void } | null = null
let _powerMultiplier: number | null = null
let _deviceInfo: DeviceInfo | null = null

// Connectivity state — updated before each report
let _wifiConnected: boolean = true
let _isCharging: boolean = false
let _freeRamMb: number = 0
let _cpuLoadPercent: number = 0   // estimation JS thread load (0-100)

// Mesure de charge CPU via temps de délai JS (heuristique légère)
let _lastJsTickAt: number = Date.now()
let _jsDelaySum: number = 0
let _jsDelayCount: number = 0

/** Appelé par useNodeService quand une tâche démarre/finit pour calibrer la charge. */
export function reportTaskLoad(isRunning: boolean) {
  _cpuLoadPercent = isRunning ? 70 : 15
}

function _measureJsLoad() {
  const now = Date.now()
  const expected = 500  // tick toutes les ~500ms
  const actual = now - _lastJsTickAt
  _lastJsTickAt = now
  if (_jsDelayCount < 10) {
    _jsDelaySum += Math.max(0, actual - expected)
    _jsDelayCount++
  } else {
    const avgDelay = _jsDelaySum / _jsDelayCount
    // 0ms delay → 5% load, 500ms delay → 100% load
    _cpuLoadPercent = Math.min(100, Math.round(5 + (avgDelay / 500) * 95))
    _jsDelaySum = 0
    _jsDelayCount = 0
  }
}

async function _updateConnectivity(): Promise<void> {
  try {
    const net = await NetInfo.fetch()
    _wifiConnected = net.type === 'wifi' && net.isConnected === true
  } catch { _wifiConnected = true }
  try {
    const bs = await Battery.getBatteryStateAsync()
    _isCharging = bs === Battery.BatteryState.CHARGING || bs === Battery.BatteryState.FULL
  } catch { _isCharging = false }
}

export function getConnectivityState() {
  return { wifiConnected: _wifiConnected, isCharging: _isCharging, cpuLoadPercent: _cpuLoadPercent }
}

export type DeviceInfo = {
  model:      string
  brand:      string
  memoryMb:   number
  multiplier: number
}

// ── Device detection ────────────────────────────────────────────────────────

export function detectDevice(): DeviceInfo {
  if (_deviceInfo) return _deviceInfo

  const model    = Device.modelName  ?? 'Unknown'
  const brand    = Device.brand      ?? 'Unknown'
  const memoryMb = typeof Device.totalMemory === 'number'
    ? Math.round(Device.totalMemory / (1024 * 1024))
    : 4096

  let multiplier: number
  if      (memoryMb >= 10_000) multiplier = 2.0
  else if (memoryMb >= 6_000)  multiplier = 1.5
  else if (memoryMb >= 3_000)  multiplier = 1.0
  else                          multiplier = 0.5

  _deviceInfo       = { model, brand, memoryMb, multiplier }
  _powerMultiplier  = multiplier
  return _deviceInfo
}

// ── Session management ──────────────────────────────────────────────────────

function _newSession(): Session {
  return { activeSec: 0, idleSec: 0, lastTickAt: Date.now(), appState: AppState.currentState }
}

function _onAppStateChange(next: AppStateStatus) {
  if (!_session) return
  _session.appState = next
}

function _tick() {
  if (!_session) return
  const now = Date.now()
  const elapsed = Math.round((now - _session.lastTickAt) / 1000)
  _session.lastTickAt = now

  if (_session.appState === 'active') {
    _session.activeSec += elapsed
  } else {
    // background or inactive = idle / sleep
    _session.idleSec += elapsed
  }
}

// ── Reporting ───────────────────────────────────────────────────────────────

async function _report() {
  if (!_session) return
  const { activeSec, idleSec } = _session
  if (activeSec === 0 && idleSec === 0) return

  await _updateConnectivity()

  // Do not report if not on WiFi — no cellular contribution
  if (!_wifiConnected) return

  const device = detectDevice()

  try {
    await api('/api/p2p/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        active_minutes:   Math.round(activeSec / 60),
        idle_minutes:     Math.round(idleSec / 60),
        device_model:     device.model,
        device_brand:     device.brand,
        total_memory_mb:  device.memoryMb,
        power_multiplier: device.multiplier,
        wifi_connected:    _wifiConnected,
        is_charging:       _isCharging,
        cpu_load_percent:  _cpuLoadPercent,
      }),
    })
  } catch {
    return
  }

  _session.activeSec = 0
  _session.idleSec   = 0
}

// ── Public API ───────────────────────────────────────────────────────────────

export function startHeartbeat() {
  if (_tickTimer) return // already running

  detectDevice()
  _session = _newSession()

  // Watch app foreground/background transitions
  _appStateSub = AppState.addEventListener('change', _onAppStateChange)

  // Mesure de charge JS toutes les 500ms
  _jsLoadTimer = setInterval(_measureJsLoad, 500)

  // Tick every minute, report every 5 ticks
  let ticks = 0
  _tickTimer = setInterval(() => {
    _tick()
    ticks++
    if (ticks >= REPORT_INTERVAL_MS / TICK_MS) {
      ticks = 0
      _report()
    }
  }, TICK_MS)
}

export function stopHeartbeat() {
  if (_tickTimer) {
    clearInterval(_tickTimer)
    _tickTimer = null
  }
  if (_jsLoadTimer) {
    clearInterval(_jsLoadTimer)
    _jsLoadTimer = null
  }
  _appStateSub?.remove()
  _appStateSub = null
  // Final flush
  _report()
  _session = null
}

export function getSessionSnapshot() {
  if (!_session) return null
  return {
    activeSec:  _session.activeSec,
    idleSec:    _session.idleSec,
    appState:   _session.appState,
    device:     detectDevice(),
  }
}
