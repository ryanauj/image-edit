import {
  isValidAutomergeUrl,
  isValidDocumentId,
  parseAutomergeUrl,
} from '@automerge/automerge-repo'
import type { AutomergeUrl } from '@automerge/automerge-repo'
import { DOC_URL_KEY } from './persistence'

/** Matches the adapter constructed in `persistence.ts`. */
export const STORAGE_DB = 'image-edit'
export const STORAGE_STORE = 'documents'

export interface LocalEntry {
  key: string
  value: string
  bytes: number
}

/** One row of the IndexedDB store: `[documentId, kind, hash] -> { binary }`. */
export interface StoredChunk {
  documentId: string
  kind: string
  hash: string
  bytes: number
}

export interface StoredDoc {
  documentId: string
  chunks: number
  snapshots: number
  incrementals: number
  bytes: number
  active: boolean
}

export interface StorageReport {
  local: LocalEntry[]
  docs: StoredDoc[]
  /** Repo bookkeeping rows that aren't document chunks, e.g. the adapter id. */
  otherKeys: { key: string; bytes: number }[]
  activeDocumentId: string | null
  chunkCount: number
  usage: number | null
  quota: number | null
  error: string | null
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** True for rows the repo keys by documentId (as opposed to its own metadata). */
export function isDocumentChunk(chunk: StoredChunk): boolean {
  try {
    return isValidDocumentId(chunk.documentId) && chunk.kind !== 'unknown'
  } catch {
    return false
  }
}

/** Groups raw chunk rows into one entry per document, largest first. */
export function summarizeDocs(
  chunks: StoredChunk[],
  activeDocumentId: string | null,
): StoredDoc[] {
  const byDoc = new Map<string, StoredDoc>()
  for (const chunk of chunks) {
    let doc = byDoc.get(chunk.documentId)
    if (!doc) {
      doc = {
        documentId: chunk.documentId,
        chunks: 0,
        snapshots: 0,
        incrementals: 0,
        bytes: 0,
        active: chunk.documentId === activeDocumentId,
      }
      byDoc.set(chunk.documentId, doc)
    }
    doc.chunks++
    doc.bytes += chunk.bytes
    if (chunk.kind === 'snapshot') doc.snapshots++
    else if (chunk.kind === 'incremental') doc.incrementals++
  }
  return [...byDoc.values()].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1
    return b.bytes - a.bytes
  })
}

export function readLocalEntries(): LocalEntry[] {
  const entries: LocalEntry[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key === null) continue
      const value = localStorage.getItem(key) ?? ''
      entries.push({ key, value, bytes: key.length * 2 + value.length * 2 })
    }
  } catch {
    // Storage can be blocked entirely (private mode, cookie settings).
  }
  return entries.sort((a, b) => a.key.localeCompare(b.key))
}

export function activeDocumentId(): string | null {
  try {
    const url = localStorage.getItem(DOC_URL_KEY)
    if (!url || !isValidAutomergeUrl(url)) return null
    return parseAutomergeUrl(url as AutomergeUrl).documentId
  } catch {
    return null
  }
}

function openStorageDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    let created = false
    const request = indexedDB.open(STORAGE_DB)
    request.onupgradeneeded = () => {
      // The database did not exist; don't leave an empty one behind.
      created = true
    }
    request.onerror = () => reject(request.error ?? new Error('open failed'))
    request.onsuccess = () => {
      const db = request.result
      if (created || !db.objectStoreNames.contains(STORAGE_STORE)) {
        db.close()
        if (created) indexedDB.deleteDatabase(STORAGE_DB)
        resolve(null)
        return
      }
      resolve(db)
    }
  })
}

export function readChunks(): Promise<StoredChunk[]> {
  if (typeof indexedDB === 'undefined') return Promise.resolve([])
  return openStorageDb().then((db) => {
    if (!db) return []
    return new Promise<StoredChunk[]>((resolve, reject) => {
      const chunks: StoredChunk[] = []
      const tx = db.transaction(STORAGE_STORE, 'readonly')
      const cursorRequest = tx.objectStore(STORAGE_STORE).openCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return
        const key = Array.isArray(cursor.key) ? (cursor.key as unknown[]) : []
        const record = cursor.value as { binary?: ArrayBufferView } | undefined
        chunks.push({
          documentId: String(key[0] ?? 'unknown'),
          kind: String(key[1] ?? 'unknown'),
          hash: String(key[2] ?? ''),
          bytes: record?.binary?.byteLength ?? 0,
        })
        cursor.continue()
      }
      tx.oncomplete = () => {
        db.close()
        resolve(chunks)
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error ?? new Error('read failed'))
      }
    })
  })
}

/** Everything this origin has persisted, for the in-app storage browser. */
export async function readStorageReport(): Promise<StorageReport> {
  const local = readLocalEntries()
  const active = activeDocumentId()
  let chunks: StoredChunk[] = []
  let error: string | null = null
  try {
    chunks = await readChunks()
  } catch (err) {
    error = err instanceof Error ? err.message : 'Could not read IndexedDB'
  }
  let usage: number | null = null
  let quota: number | null = null
  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate()
      usage = estimate.usage ?? null
      quota = estimate.quota ?? null
    }
  } catch {
    // Estimates are advisory and unavailable in some browsers.
  }
  const docChunks = chunks.filter(isDocumentChunk)
  return {
    local,
    docs: summarizeDocs(docChunks, active),
    otherKeys: chunks
      .filter((chunk) => !isDocumentChunk(chunk))
      .map((chunk) => ({
        key: [chunk.documentId, chunk.kind, chunk.hash]
          .filter((part) => part && part !== 'unknown')
          .join(' / '),
        bytes: chunk.bytes,
      })),
    activeDocumentId: active,
    chunkCount: docChunks.length,
    usage,
    quota,
    error,
  }
}
