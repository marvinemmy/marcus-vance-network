// Types du cœur de messagerie privée (implémentation runtime : dmStore.js).

export type DmDir = 'in' | 'out'

export interface DmMessage {
  id: string
  peerId: string
  dir: DmDir
  text: string
  ts: number
  pending?: boolean
  failed?: boolean
  /** Déposé sur le relais. N'implique PAS que le destinataire l'ait déchiffré. */
  relayed?: boolean
}

export interface Conversation {
  peerId: string
  name: string
  lastText: string
  lastTs: number
  unread: number
  outgoing: boolean
}

/**
 * Backend de stockage local injectable (fichier appareil, mémoire pour les tests…).
 * `write` DOIT être atomique (temp + renommage) : sans ça une app tuée en cours d'écriture
 * laisse un JSON tronqué. `readBackup`/`writeBackup` portent la génération N-1.
 */
export interface DmStorage {
  read(): Promise<string | null>
  write(data: string): Promise<void>
  readBackup?(): Promise<string | null>
  writeBackup?(data: string): Promise<void>
}

export interface QuarantineEntry {
  id: string
  senderId: string
  ciphertext: string
  reason: string
  at: number
}

export interface RecoveryInfo {
  kind: 'recovered_from_backup' | 'unrecoverable'
  at: number
  peers: number
}

/** Colis chiffrés conservés faute d'avoir pu les déchiffrer. Rien n'est détruit. */
export declare class Quarantine {
  constructor(storage: DmStorage, opts?: { now?: () => number; max?: number })
  /** true SEULEMENT si la relecture confirme la conservation (autorise alors l'ack). */
  put(entry: { id: string; senderId?: string; ciphertext: string; reason?: string }): Promise<boolean>
  count(): Promise<number>
  list(): Promise<QuarantineEntry[]>
  remove(id: string): Promise<boolean>
  reset(): void
}

export interface DmStoreOpts {
  now?: () => number
  id?: () => string
}

export function emptyState(): { peers: Record<string, unknown> }
export function parseState(raw: string | null | undefined): { peers: Record<string, unknown> }
/** null si `raw` est présent mais ILLISIBLE ; état vide si `raw` est absent. */
export function strictParse(raw: string | null | undefined): { peers: Record<string, unknown> } | null

export declare class DmStore {
  constructor(storage: DmStorage, opts?: DmStoreOpts)
  lastRecovery(): RecoveryInfo | null
  flush(): Promise<void>
  getThread(peerId: string): Promise<DmMessage[]>
  send(peerId: string, text: string, name?: string): Promise<DmMessage>
  receive(peerId: string, text: string, ts?: number, name?: string, id?: string): Promise<DmMessage | null>
  setStatus(peerId: string, id: string, patch: Partial<Pick<DmMessage, 'pending' | 'failed'>>): Promise<void>
  markRead(peerId: string): Promise<void>
  listConversations(): Promise<Conversation[]>
  totalUnread(): Promise<number>
  reset(): void
}
