import * as FileSystem from 'expo-file-system/legacy'

type FileSystemWithDownload = {
  documentDirectory?: string
  createDownloadResumable: (
    url: string,
    dest: string,
    opts: Record<string, unknown>,
    callback?: (data: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void,
  ) => { downloadAsync: () => Promise<{ uri: string } | null> }
}

const fs = FileSystem as unknown as FileSystemWithDownload
const DOWNLOAD_DIR = fs.documentDirectory ? fs.documentDirectory + 'downloads/' : undefined

async function ensureDir() {
  if (!DOWNLOAD_DIR) return
  const info = await FileSystem.getInfoAsync(DOWNLOAD_DIR)
  if (!info.exists) await FileSystem.makeDirectoryAsync(DOWNLOAD_DIR, { intermediates: true })
}

function localPath(id: string): string | null {
  if (!DOWNLOAD_DIR) return null
  return DOWNLOAD_DIR + id.replace(/[^a-z0-9]/gi, '_') + '.mp3'
}

export async function isDownloaded(id: string): Promise<boolean> {
  const path = localPath(id)
  if (!path) return false
  try {
    const info = await FileSystem.getInfoAsync(path)
    return info.exists
  } catch { return false }
}

export async function getLocalUri(id: string): Promise<string | null> {
  const path = localPath(id)
  if (!path) return null
  try {
    const info = await FileSystem.getInfoAsync(path)
    return info.exists ? path : null
  } catch { return null }
}

// Check multiple IDs in parallel
export async function getBulkDownloadedIds(ids: string[]): Promise<Set<string>> {
  const results = await Promise.all(ids.map(id => isDownloaded(id).then(v => ({ id, v }))))
  return new Set(results.filter(r => r.v).map(r => r.id))
}

export async function downloadAudio(
  id: string,
  remoteUri: string,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  await ensureDir()
  const dest = localPath(id)
  if (!dest) throw new Error('File system unavailable')

  const tempDest = dest + '.tmp'

  try {
    const callback = onProgress
      ? (data: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => {
          if (data.totalBytesExpectedToWrite > 0)
            onProgress(data.totalBytesWritten / data.totalBytesExpectedToWrite)
        }
      : undefined

    const dl = fs.createDownloadResumable(remoteUri, tempDest, {}, callback)
    const result = await dl.downloadAsync()
    if (!result) throw new Error('Download failed')

    await FileSystem.moveAsync({ from: tempDest, to: dest })
    return dest
  } catch (e) {
    try { await FileSystem.deleteAsync(tempDest, { idempotent: true }) } catch {}
    throw e
  }
}

export async function deleteDownload(id: string): Promise<void> {
  const path = localPath(id)
  if (!path) return
  try {
    await FileSystem.deleteAsync(path, { idempotent: true })
  } catch {}
}

export async function getDownloadedSize(): Promise<string> {
  try {
    if (!DOWNLOAD_DIR) return '0 MB'
    const info = await FileSystem.getInfoAsync(DOWNLOAD_DIR)
    if (!info.exists) return '0 MB'
    const files = await FileSystem.readDirectoryAsync(DOWNLOAD_DIR)
    const sizes = await Promise.all(
      files.map(f => FileSystem.getInfoAsync(DOWNLOAD_DIR + f))
    )
    const total = sizes.reduce((acc, fi) => acc + ('size' in fi ? (fi as any).size ?? 0 : 0), 0)
    return total > 1e6 ? `${(total / 1e6).toFixed(1)} MB` : `${(total / 1e3).toFixed(0)} KB`
  } catch { return '0 MB' }
}
