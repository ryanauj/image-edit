import { describe, expect, it } from 'vitest'
import { formatBytes, isDocumentChunk, summarizeDocs } from './storage'
import type { StoredChunk } from './storage'

const chunk = (over: Partial<StoredChunk> = {}): StoredChunk => ({
  documentId: 'doc-a',
  kind: 'incremental',
  hash: 'h1',
  bytes: 100,
  ...over,
})

describe('summarizeDocs', () => {
  it('groups chunks per document and counts kinds', () => {
    const docs = summarizeDocs(
      [
        chunk({ kind: 'snapshot', bytes: 500 }),
        chunk({ hash: 'h2', bytes: 40 }),
        chunk({ hash: 'h3', bytes: 60 }),
      ],
      null,
    )
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      documentId: 'doc-a',
      chunks: 3,
      snapshots: 1,
      incrementals: 2,
      bytes: 600,
      active: false,
    })
  })

  it('flags the active document and lists it first', () => {
    const docs = summarizeDocs(
      [
        chunk({ documentId: 'big', bytes: 9000 }),
        chunk({ documentId: 'current', bytes: 10 }),
      ],
      'current',
    )
    expect(docs.map((d) => d.documentId)).toEqual(['current', 'big'])
    expect(docs[0].active).toBe(true)
  })

  it('sorts the rest by size', () => {
    const docs = summarizeDocs(
      [
        chunk({ documentId: 'small', bytes: 1 }),
        chunk({ documentId: 'large', bytes: 2 }),
      ],
      null,
    )
    expect(docs.map((d) => d.documentId)).toEqual(['large', 'small'])
  })

  it('returns nothing for an empty store', () => {
    expect(summarizeDocs([], null)).toEqual([])
  })
})

describe('isDocumentChunk', () => {
  it('accepts rows keyed by a document id', () => {
    expect(
      isDocumentChunk(
        chunk({ documentId: '4Dm1GibEMQTTSSMUz28EcPrA4tM8', kind: 'snapshot' }),
      ),
    ).toBe(true)
  })

  it('rejects the repo bookkeeping rows', () => {
    expect(
      isDocumentChunk(
        chunk({ documentId: 'storage-adapter-id', kind: 'unknown', hash: '' }),
      ),
    ).toBe(false)
  })
})

describe('formatBytes', () => {
  it('scales units', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(1536 * 1024 * 1024)).toBe('1.5 GB')
  })

  it('drops decimals once the number is large', () => {
    expect(formatBytes(20 * 1024)).toBe('20 KB')
  })

  it('handles nonsense input', () => {
    expect(formatBytes(Number.NaN)).toBe('—')
    expect(formatBytes(-1)).toBe('—')
  })
})
