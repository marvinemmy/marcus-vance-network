// Types de la politique de persistance de la clé privée (runtime : dmKeyStore.js).

/** Support RÉELLEMENT utilisé. `encrypted_file` est un mode DÉGRADÉ, à signaler à l'UI. */
export type KeyStorageMode = 'unknown' | 'secure_store' | 'encrypted_file' | 'none'

export declare const MODE: {
  UNKNOWN: 'unknown'
  SECURE: 'secure_store'
  FILE: 'encrypted_file'
  NONE: 'none'
}

export interface SecureBackend {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

export interface FileBackend {
  read(path: string): Promise<string | null>
  write(path: string, data: string): Promise<void>
  exists(path: string): Promise<boolean>
}

export interface KeyCryptoBackend {
  seal(plaintext: string, key: Uint8Array): string | null
  open(wireB64: string, key: Uint8Array): string | null
  /** Clé de chiffrement du repli, ou null si elle ne peut pas être dérivée (⇒ fail-closed). */
  fallbackKey(): Promise<Uint8Array | null>
}

export interface KeyPersistence {
  /** `{ b64, corrupt }` — `corrupt` distingue « illisible » de « absent ». */
  read(): Promise<{ b64: string | null; corrupt: boolean }>
  /** true seulement si la persistance est PROUVÉE par relecture. */
  write(b64: string): Promise<boolean>
  mode(): KeyStorageMode
}

export function createKeyPersistence(deps: {
  secure: SecureBackend
  file: FileBackend
  crypto: KeyCryptoBackend
  paths?: { secretKey?: string; file?: string }
  log?: { warn?: (...args: unknown[]) => void }
}): KeyPersistence
