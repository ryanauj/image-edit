import * as A from '@automerge/automerge'
import { Repo, isValidAutomergeUrl } from '@automerge/automerge-repo'
import type { AutomergeUrl, DocHandle } from '@automerge/automerge-repo'
import { IndexedDBStorageAdapter } from '@automerge/automerge-repo-storage-indexeddb'
import { BroadcastChannelNetworkAdapter } from '@automerge/automerge-repo-network-broadcastchannel'
import type { Snapshot } from './editorState'
import type { ImageLayer, Layer, Rect, TextLayer } from './types'

/**
 * The Automerge document keeps layers in a map keyed by id plus a separate
 * order array, so reordering only rewrites the (small) order array instead of
 * re-inserting whole layers — image sources can be megabytes of data URL.
 */
export type ProjectDoc = {
  canvasWidth: number
  canvasHeight: number
  layers: Record<string, DocLayer>
  order: string[]
}

type DocImageLayer = Omit<ImageLayer, 'src'> & {
  src: A.ImmutableString | string
}
export type DocLayer = DocImageLayer | TextLayer

export const DOC_URL_KEY = 'image-edit:doc-url'

export const emptyProjectDoc = (): ProjectDoc => ({
  canvasWidth: 800,
  canvasHeight: 600,
  layers: {},
  order: [],
})

function srcToString(src: A.ImmutableString | string): string {
  return typeof src === 'string' ? src : src.toString()
}

function toDocLayer(layer: Layer): DocLayer {
  if (layer.type === 'image') {
    return { ...layer, crop: { ...layer.crop }, src: new A.ImmutableString(layer.src) }
  }
  return { ...layer }
}

function updateRect(target: Rect, next: Rect): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (target[key] !== next[key]) target[key] = next[key]
  }
}

function updateDocLayer(target: DocLayer, layer: Layer): void {
  if (target.type === 'image' && layer.type === 'image') {
    if (srcToString(target.src) !== layer.src) {
      target.src = new A.ImmutableString(layer.src)
    }
    if (target.naturalWidth !== layer.naturalWidth) {
      target.naturalWidth = layer.naturalWidth
    }
    if (target.naturalHeight !== layer.naturalHeight) {
      target.naturalHeight = layer.naturalHeight
    }
    updateRect(target.crop, layer.crop)
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      if (target[key] !== layer[key]) target[key] = layer[key]
    }
  } else if (target.type === 'text' && layer.type === 'text') {
    for (const key of [
      'text',
      'fontFamily',
      'color',
      'strokeColor',
    ] as const) {
      if (target[key] !== layer[key]) target[key] = layer[key]
    }
    for (const key of ['x', 'y', 'fontSize'] as const) {
      if (target[key] !== layer[key]) target[key] = layer[key]
    }
  }
  if (target.name !== layer.name) target.name = layer.name
  if (target.visible !== layer.visible) target.visible = layer.visible
}

/** Mutates an Automerge doc (inside `change`) to match the editor snapshot. */
export function reconcile(doc: ProjectDoc, snap: Snapshot): void {
  if (doc.canvasWidth !== snap.canvasWidth) doc.canvasWidth = snap.canvasWidth
  if (doc.canvasHeight !== snap.canvasHeight) {
    doc.canvasHeight = snap.canvasHeight
  }
  if (!doc.layers) doc.layers = {}
  if (!doc.order) doc.order = []
  const snapIds = new Set(snap.layers.map((l) => l.id))
  for (const id of Object.keys(doc.layers)) {
    if (!snapIds.has(id)) delete doc.layers[id]
  }
  for (const layer of snap.layers) {
    const existing = doc.layers[layer.id]
    if (!existing || existing.type !== layer.type) {
      doc.layers[layer.id] = toDocLayer(layer)
    } else {
      updateDocLayer(existing, layer)
    }
  }
  const order = snap.layers.map((l) => l.id)
  if (
    doc.order.length !== order.length ||
    order.some((id, i) => doc.order[i] !== id)
  ) {
    doc.order.splice(0, doc.order.length, ...order)
  }
}

function fromDocLayer(dl: DocLayer): Layer | null {
  if (dl.type === 'image') {
    return {
      id: dl.id,
      type: 'image',
      name: dl.name,
      visible: dl.visible,
      src: srcToString(dl.src),
      naturalWidth: dl.naturalWidth,
      naturalHeight: dl.naturalHeight,
      crop: {
        x: dl.crop.x,
        y: dl.crop.y,
        width: dl.crop.width,
        height: dl.crop.height,
      },
      x: dl.x,
      y: dl.y,
      width: dl.width,
      height: dl.height,
    }
  }
  if (dl.type === 'text') {
    return {
      id: dl.id,
      type: 'text',
      name: dl.name,
      visible: dl.visible,
      text: dl.text,
      x: dl.x,
      y: dl.y,
      fontSize: dl.fontSize,
      fontFamily: dl.fontFamily,
      color: dl.color,
      strokeColor: dl.strokeColor,
    }
  }
  return null
}

export function toSnapshot(doc: Partial<ProjectDoc> | undefined): Snapshot {
  const layers: Layer[] = []
  if (doc?.order && doc.layers) {
    for (const id of doc.order) {
      const dl = doc.layers[id]
      if (!dl) continue
      const layer = fromDocLayer(dl)
      if (layer) layers.push(layer)
    }
  }
  return {
    canvasWidth: typeof doc?.canvasWidth === 'number' ? doc.canvasWidth : 800,
    canvasHeight:
      typeof doc?.canvasHeight === 'number' ? doc.canvasHeight : 600,
    layers,
  }
}

/**
 * Canonical string for change detection: layers rebuilt with a fixed key
 * order so reducer-made and doc-made snapshots compare equal.
 */
export function snapshotKey(snap: Snapshot): string {
  return JSON.stringify({
    canvasWidth: snap.canvasWidth,
    canvasHeight: snap.canvasHeight,
    layers: snap.layers.map((layer) =>
      layer.type === 'image'
        ? {
            id: layer.id,
            type: layer.type,
            name: layer.name,
            visible: layer.visible,
            src: layer.src,
            naturalWidth: layer.naturalWidth,
            naturalHeight: layer.naturalHeight,
            crop: {
              x: layer.crop.x,
              y: layer.crop.y,
              width: layer.crop.width,
              height: layer.crop.height,
            },
            x: layer.x,
            y: layer.y,
            width: layer.width,
            height: layer.height,
          }
        : {
            id: layer.id,
            type: layer.type,
            name: layer.name,
            visible: layer.visible,
            text: layer.text,
            x: layer.x,
            y: layer.y,
            fontSize: layer.fontSize,
            fontFamily: layer.fontFamily,
            color: layer.color,
            strokeColor: layer.strokeColor,
          },
    ),
  })
}

export function isPersistenceAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

let repo: Repo | null = null

export function getRepo(): Repo | null {
  if (!isPersistenceAvailable()) return null
  if (!repo) {
    let network: BroadcastChannelNetworkAdapter[] = []
    try {
      network = [new BroadcastChannelNetworkAdapter()]
    } catch {
      // Cross-tab sync is optional; storage still works without it.
    }
    repo = new Repo({
      storage: new IndexedDBStorageAdapter('image-edit'),
      network,
    })
  }
  return repo
}

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), ms),
  )
}

/** Opens the document remembered in localStorage, or creates a fresh one. */
export async function openProjectDoc(
  repo: Repo,
): Promise<DocHandle<ProjectDoc>> {
  const url = localStorage.getItem(DOC_URL_KEY)
  if (url && isValidAutomergeUrl(url)) {
    try {
      return await Promise.race([
        repo.find<ProjectDoc>(url as AutomergeUrl),
        timeout(3000),
      ])
    } catch {
      // Stored URL is stale (e.g. IndexedDB was cleared) — start fresh.
    }
  }
  return createProjectDoc(repo)
}

export function createProjectDoc(repo: Repo): DocHandle<ProjectDoc> {
  const handle = repo.create<ProjectDoc>(emptyProjectDoc())
  localStorage.setItem(DOC_URL_KEY, handle.url)
  return handle
}

export function importProjectDoc(
  repo: Repo,
  bytes: Uint8Array,
): DocHandle<ProjectDoc> {
  const handle = repo.import<ProjectDoc>(bytes)
  const doc = handle.doc()
  if (!doc || typeof doc !== 'object') {
    throw new Error('Not a valid project file')
  }
  localStorage.setItem(DOC_URL_KEY, handle.url)
  return handle
}

/** Serializes a snapshot to Automerge binary without needing a repo. */
export function snapshotToBytes(snap: Snapshot): Uint8Array {
  let doc = A.from(emptyProjectDoc())
  doc = A.change(doc, (d) => reconcile(d, snap))
  return A.save(doc)
}

/** Reads a project file directly, for when no repo/storage is available. */
export function bytesToSnapshot(bytes: Uint8Array): Snapshot {
  return toSnapshot(A.load<ProjectDoc>(bytes))
}
