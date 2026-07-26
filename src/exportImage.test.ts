import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareImageFile, shareImageFile } from './exportImage'

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })

function stubNavigator(over: Record<string, unknown>): void {
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), over))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('canShareImageFile', () => {
  it('is false when the browser has no file share support', () => {
    stubNavigator({ share: undefined, canShare: undefined })
    expect(canShareImageFile()).toBe(false)
  })

  it('is true when canShare accepts a PNG file', () => {
    stubNavigator({ share: vi.fn(), canShare: () => true })
    expect(canShareImageFile()).toBe(true)
  })

  it('is false when canShare rejects files', () => {
    stubNavigator({ share: vi.fn(), canShare: () => false })
    expect(canShareImageFile()).toBe(false)
  })
})

describe('shareImageFile', () => {
  it('shares a lone image file — no title or text, which hides Save Image on iOS', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    stubNavigator({ share, canShare: () => true })
    expect(await shareImageFile(png(), 'shot.png')).toBe('shared')
    const data = share.mock.calls[0][0] as ShareData
    expect(Object.keys(data)).toEqual(['files'])
    expect(data.files?.[0].name).toBe('shot.png')
    expect(data.files?.[0].type).toBe('image/png')
  })

  it('reports unsupported when the API is missing', async () => {
    stubNavigator({ share: undefined, canShare: undefined })
    expect(await shareImageFile(png())).toBe('unsupported')
  })

  it('reports cancelled when the user dismisses the sheet', async () => {
    const err = new Error('cancelled')
    err.name = 'AbortError'
    stubNavigator({ share: vi.fn().mockRejectedValue(err), canShare: () => true })
    expect(await shareImageFile(png())).toBe('cancelled')
  })

  it('reports failed when the gesture expired, so the caller can fall back', async () => {
    const err = new Error('not allowed')
    err.name = 'NotAllowedError'
    stubNavigator({ share: vi.fn().mockRejectedValue(err), canShare: () => true })
    expect(await shareImageFile(png())).toBe('failed')
  })
})
