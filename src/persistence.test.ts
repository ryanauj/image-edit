import * as A from '@automerge/automerge'
import { describe, expect, it } from 'vitest'
import type { Snapshot } from './editorState'
import {
  bytesToSnapshot,
  emptyProjectDoc,
  reconcile,
  snapshotKey,
  snapshotToBytes,
  toSnapshot,
} from './persistence'
import type { ProjectDoc } from './persistence'
import type { ImageLayer, TextLayer } from './types'

const imageLayer = (over: Partial<ImageLayer> = {}): ImageLayer => ({
  id: 'image-1',
  type: 'image',
  name: 'Image 1',
  visible: true,
  src: 'data:image/png;base64,AAAA',
  naturalWidth: 400,
  naturalHeight: 300,
  crop: { x: 0, y: 0, width: 400, height: 300 },
  x: 10,
  y: 20,
  width: 200,
  height: 150,
  ...over,
})

const textLayer = (over: Partial<TextLayer> = {}): TextLayer => ({
  id: 'text-2',
  type: 'text',
  name: 'Text 1',
  visible: true,
  text: 'TOP TEXT',
  x: 100,
  y: 40,
  fontSize: 48,
  fontFamily: 'Impact',
  color: '#ffffff',
  strokeColor: '#000000',
  ...over,
})

const snapshot = (over: Partial<Snapshot> = {}): Snapshot => ({
  canvasWidth: 800,
  canvasHeight: 600,
  layers: [imageLayer(), textLayer()],
  ...over,
})

function docFrom(snap: Snapshot): A.Doc<ProjectDoc> {
  return A.change(A.from(emptyProjectDoc()), (d) => reconcile(d, snap))
}

describe('reconcile / toSnapshot', () => {
  it('round-trips a snapshot through an Automerge doc', () => {
    const snap = snapshot()
    const doc = docFrom(snap)
    expect(snapshotKey(toSnapshot(doc))).toBe(snapshotKey(snap))
  })

  it('stores image src as a scalar ImmutableString, not a text CRDT', () => {
    const doc = docFrom(snapshot())
    const stored = doc.layers['image-1'] as { src: unknown }
    expect(stored.src).toBeInstanceOf(A.ImmutableString)
  })

  it('applies field updates without rewriting layers', () => {
    const doc = docFrom(snapshot())
    const moved = snapshot({
      layers: [imageLayer({ x: 99 }), textLayer({ text: 'EDITED' })],
    })
    const updated = A.change(doc, (d) => reconcile(d, moved))
    expect(snapshotKey(toSnapshot(updated))).toBe(snapshotKey(moved))
  })

  it('handles reorder, removal, and addition', () => {
    const doc = docFrom(snapshot())
    const reordered = snapshot({ layers: [textLayer(), imageLayer()] })
    const updated = A.change(doc, (d) => reconcile(d, reordered))
    expect(toSnapshot(updated).layers.map((l) => l.id)).toEqual([
      'text-2',
      'image-1',
    ])

    const withNew = snapshot({
      layers: [textLayer(), textLayer({ id: 'text-3', text: 'MORE' })],
    })
    const updated2 = A.change(updated, (d) => reconcile(d, withNew))
    expect(snapshotKey(toSnapshot(updated2))).toBe(snapshotKey(withNew))
  })

  it('a no-op reconcile produces no new change', () => {
    const doc = docFrom(snapshot())
    const before = A.getHeads(doc)
    const updated = A.change(doc, (d) => reconcile(d, snapshot()))
    expect(A.getHeads(updated)).toEqual(before)
  })

  it('is defensive about missing fields in foreign docs', () => {
    const snap = toSnapshot({} as ProjectDoc)
    expect(snap).toEqual({ canvasWidth: 800, canvasHeight: 600, layers: [] })
  })
})

describe('project file export/import', () => {
  it('round-trips through binary', () => {
    const snap = snapshot({ canvasWidth: 1024, canvasHeight: 768 })
    const bytes = snapshotToBytes(snap)
    expect(bytes.length).toBeGreaterThan(0)
    expect(snapshotKey(bytesToSnapshot(bytes))).toBe(snapshotKey(snap))
  })

  it('rejects garbage bytes', () => {
    expect(() => bytesToSnapshot(new Uint8Array([1, 2, 3, 4]))).toThrow()
  })
})

describe('snapshotKey', () => {
  it('is insensitive to object key order', () => {
    const a = snapshot()
    const shuffled: Snapshot = {
      ...a,
      layers: a.layers.map(
        (l) => Object.fromEntries(Object.entries(l).reverse()) as never,
      ),
    }
    expect(snapshotKey(shuffled)).toBe(snapshotKey(a))
  })

  it('differs when content differs', () => {
    expect(snapshotKey(snapshot())).not.toBe(
      snapshotKey(snapshot({ canvasWidth: 801 })),
    )
  })
})
