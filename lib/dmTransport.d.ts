// Types du transport de messagerie (implémentation runtime : dmTransport.js).

import type { DmStore, Quarantine } from './dmStore'
import type { TrustResolution } from './dmTrust'

export interface TransportError {
  url: string
  status: number | string
  message: string
  at: number
}

export interface SendResult {
  ok: boolean
  /** Déposé sur le relais — PAS « lu par le destinataire ». */
  relayed?: boolean
  error?: 'no_peer_key' | 'peer_key_changed' | 'crypto_unavailable' | 'relay_unavailable'
  message?: string
}

export interface SyncResult {
  ok: boolean
  received: number
  quarantined?: number
  keyChanged?: number
  error?: string
  message?: string
}

export interface TransportCrypto {
  publishPublicKey(): Promise<boolean>
  resolvePeerKey(peerId: string): Promise<TrustResolution>
  primePeerKeys(peerIds: string[]): Promise<void>
  seal(plaintext: string, peerPubKeyB64: string): Promise<string | null>
  open(wireB64: string, senderPubKeyB64: string): Promise<string | null>
  myDisplayName?(): Promise<string | undefined>
}

export interface TransportDeps {
  api: (path: string, options?: any) => Promise<any>
  crypto: TransportCrypto
  store: DmStore
  quarantine: Quarantine
  now?: () => number
  log?: { error: (...a: any[]) => void }
}

export declare const SEND_URL: string
export declare const POLL_URL: string
export declare const ACK_URL: string

export function createTransport(deps: TransportDeps): {
  sendMessage(peerId: string, text: string, name?: string): Promise<SendResult>
  sync(): Promise<SyncResult>
  lastTransportError(): TransportError | null
  SEND_URL: string
  POLL_URL: string
  ACK_URL: string
}
