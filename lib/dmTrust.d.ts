// Types du registre de confiance TOFU (implémentation runtime : dmTrust.js).

export type TrustStatus = 'first_seen' | 'pinned' | 'changed' | 'unknown'

export interface TrustResolution {
  /** Clé À UTILISER — reste l'ÉPINGLÉE quand `status === 'changed'`. */
  key: string | null
  status: TrustStatus
  pinnedKey: string | null
  /** Ce que le serveur a répondu (peut différer de `key` → MITM possible). */
  proposedKey: string | null
}

export interface TrustStorage {
  read(): Promise<string | null>
  write(data: string): Promise<void>
}

export declare const STATUS: {
  FIRST_SEEN: 'first_seen'
  PINNED: 'pinned'
  CHANGED: 'changed'
  UNKNOWN: 'unknown'
}

/** SHA-256 pur (identique dans Hermes et Node). */
export function sha256(bytes: Uint8Array): Uint8Array
export function hex(bytes: Uint8Array): string
export function b64decode(s: string): Uint8Array

/** Empreinte lisible des DEUX clés publiques, triées (identique des deux côtés). */
export function fingerprint(aPubB64: string, bPubB64: string): string | null

export function parseTrust(raw: string | null | undefined): { peers: Record<string, unknown> }
export function emptyTrust(): { peers: Record<string, unknown> }

export declare class TrustStore {
  constructor(storage: TrustStorage, opts?: { now?: () => number })
  pinned(peerId: string): Promise<string | null>
  resolve(peerId: string, serverKeyB64: string | null): Promise<TrustResolution>
  confirmChange(peerId: string, newKeyB64: string): Promise<boolean>
  forget(peerId: string): Promise<void>
  reset(): void
}
