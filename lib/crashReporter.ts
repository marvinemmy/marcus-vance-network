/**
 * crashReporter.ts — Crash-reporting LÉGER, zéro dépendance externe.
 *
 * Capture les erreurs JS non gérées (ErrorUtils) + les rejets de promesses non
 * gérés, SCRUBBE les PII (emails, tokens, JWT, Authorization, longues chaînes),
 * puis POST best-effort vers /api/client-error. Ne plante JAMAIS, n'entre jamais
 * en boucle, et rappelle toujours le handler précédent.
 */

import { Platform } from 'react-native'
import { api } from './api-client'

// ── Scrubber PII ────────────────────────────────────────────────────────────

const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g
const BEARER_RE = /bearer\s+[A-Za-z0-9._\-]+/gi
const JWT_RE = /eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g
// Longues chaînes type token/clé/hex (>= 24 caractères, sans espace)
const LONGTOKEN_RE = /\b[A-Za-z0-9_\-]{24,}\b/g

const MAX = 8000

function scrub(input: unknown): string {
  let s = typeof input === 'string' ? input : String(input ?? '')
  if (s.length > MAX) s = s.slice(0, MAX) + '…[tronqué]'
  s = s.replace(EMAIL_RE, '[email]')
  s = s.replace(BEARER_RE, 'Bearer [redacted]')
  s = s.replace(JWT_RE, '[jwt]')
  s = s.replace(LONGTOKEN_RE, '[token]')
  return s
}

// ── Version app (best-effort via expo-constants) ────────────────────────────

function appVersion(): string {
  try {
    // Import paresseux : ne pas planter si le module est absent
    const Constants = require('expo-constants').default
    return (
      Constants?.expoConfig?.version ??
      Constants?.manifest?.version ??
      'unknown'
    )
  } catch {
    return 'unknown'
  }
}

// ── État interne ────────────────────────────────────────────────────────────

let _initialized = false
let _sending = false // garde-fou anti-réentrance (n'aggrave jamais un crash)
let _reportCount = 0 // plafond dur : jamais de cascade de rapports au boot
const _MAX_REPORTS = 12

async function report(error: unknown, fatal: boolean) {
  if (_sending) return // évite toute boucle d'erreur pendant un envoi
  // Plafond dur : sur un device au réseau instable, une rafale de promesses
  // rejetées au boot pourrait déclencher une avalanche de rapports (chacun = un
  // POST) et pomper le thread JS. On borne, définitivement.
  if (_reportCount >= _MAX_REPORTS) return
  const err0 = error as any
  // Ne JAMAIS rapporter une erreur issue de notre propre endpoint de rapport
  // (sinon boucle report → échec réseau → report…).
  const s0 = String(err0?.message ?? err0 ?? '')
  if (s0.includes('client-error')) return
  _reportCount++
  _sending = true
  try {
    const err = error as any
    const payload = {
      message: scrub(err?.message ?? err ?? 'Unknown error').slice(0, 1000),
      stack: scrub(err?.stack ?? '').slice(0, 8000),
      fatal,
      app_version: appVersion(),
      platform: `${Platform.OS} ${String(Platform.Version ?? '')}`.trim(),
      ts: new Date().toISOString(),
    }
    // POST best-effort : on n'attend rien, on n'échoue jamais bruyamment
    await api('/api/client-error', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).catch(() => {})
  } catch {
    // Silence absolu — un crash-reporter ne doit jamais relancer une erreur
  } finally {
    _sending = false
  }
}

/**
 * Installe les handlers globaux. Idempotent. À appeler une fois au démarrage.
 */
export function initCrashReporter(): void {
  if (_initialized) return
  _initialized = true

  try {
    const EU: any = (global as any).ErrorUtils
    if (EU && typeof EU.getGlobalHandler === 'function') {
      const prev = EU.getGlobalHandler()
      EU.setGlobalHandler((error: any, isFatal?: boolean) => {
        // fire-and-forget — ne pas bloquer la chaîne de gestion d'erreur
        report(error, !!isFatal)
        // TOUJOURS rappeler le handler précédent (préserve le comportement natif)
        try {
          if (typeof prev === 'function') prev(error, isFatal)
        } catch {}
      })
    }
  } catch {
    // ignore — l'init ne doit jamais planter le démarrage de l'app
  }

  // Rejets de promesses non gérés (best-effort, selon support de l'environnement)
  try {
    const g: any = global as any
    const tracker =
      g.HermesInternal?.hasPromise?.() && g.HermesInternal?.enablePromiseRejectionTracker
        ? g.HermesInternal.enablePromiseRejectionTracker
        : require('promise/setimmediate/rejection-tracking').enable

    if (typeof tracker === 'function') {
      tracker({
        // false : ne remonter QUE les rejets réellement non gérés (les erreurs
        // réseau .catch'ées au boot n'entrent plus dans la boucle de rapport).
        allRejections: false,
        onUnhandled: (_id: number, rejection: any) => {
          report(rejection, false)
        },
        onHandled: () => {},
      })
    }
  } catch {
    // Pas de tracker dispo → on se contente du handler global JS ci-dessus
  }
}

export default initCrashReporter
