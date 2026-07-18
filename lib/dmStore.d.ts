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
}

export interface Conversation {
  peerId: string
  name: string
  lastText: string
  lastTs: number
  unread: number
  outgoing: boolean
}

/** Backend de stockage local injectable (fichier appareil, mémoire pour les tests…). */
export interface DmStorage {
  read(): Promise<string | null>
  write(data: string): Promise<void>
}

export interface DmStoreOpts {
  now?: () => number
  id?: () => string
}

export function emptyState(): { peers: Record<string, unknown> }
export function parseState(raw: string | null | undefined): { peers: Record<string, unknown> }

export declare class DmStore {
  constructor(storage: DmStorage, opts?: DmStoreOpts)
  getThread(peerId: string): Promise<DmMessage[]>
  send(peerId: string, text: string, name?: string): Promise<DmMessage>
  receive(peerId: string, text: string, ts?: number, name?: string, id?: string): Promise<DmMessage | null>
  setStatus(peerId: string, id: string, patch: Partial<Pick<DmMessage, 'pending' | 'failed'>>): Promise<void>
  markRead(peerId: string): Promise<void>
  listConversations(): Promise<Conversation[]>
  totalUnread(): Promise<number>
  reset(): void
}
