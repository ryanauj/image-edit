import { getImage, loadImage } from './imageCache'
import { drawScene } from './render'
import type { ImageLayer, Layer } from './types'

export interface Scene {
  canvasWidth: number
  canvasHeight: number
  layers: Layer[]
}

export const EXPORT_FILENAME = 'image-edit.png'

/** Composites the scene at full canvas resolution and encodes it as a PNG. */
export async function renderSceneToBlob(scene: Scene): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = scene.canvasWidth
  canvas.height = scene.canvasHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  await Promise.all(
    scene.layers
      .filter((l): l is ImageLayer => l.type === 'image' && l.visible)
      .map((l) => loadImage(l.src).catch(() => undefined)),
  )
  drawScene(ctx, canvas.width, canvas.height, scene.layers, getImage)
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png')
  })
}

function pngFile(blob: Blob, filename: string): File {
  return new File([blob], filename, { type: blob.type || 'image/png' })
}

/**
 * Whether this browser can put an image file into the system share sheet.
 * On iOS that sheet is the only route into the Photos library — an
 * `<a download>` lands in Files instead. Requires a secure context.
 */
export function canShareImageFile(): boolean {
  try {
    if (typeof navigator === 'undefined') return false
    if (typeof navigator.share !== 'function') return false
    if (typeof navigator.canShare !== 'function') return false
    const probe = pngFile(
      new Blob([new Uint8Array([0])], { type: 'image/png' }),
      EXPORT_FILENAME,
    )
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}

export type ShareOutcome = 'shared' | 'cancelled' | 'unsupported' | 'failed'

/**
 * Hands the PNG to the OS share sheet ("Save Image" / "Add to Photos" on iOS).
 *
 * Deliberately shares files only: adding `title`/`text` makes iOS treat the
 * payload as a text share and drops the image-saving actions from the sheet.
 */
export async function shareImageFile(
  blob: Blob,
  filename: string = EXPORT_FILENAME,
): Promise<ShareOutcome> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported'
  }
  const file = pngFile(blob, filename)
  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
    return 'unsupported'
  }
  try {
    await navigator.share({ files: [file] })
    return 'shared'
  } catch (err) {
    // The sheet opened and the user dismissed it — nothing to fall back to.
    if (err instanceof Error && err.name === 'AbortError') return 'cancelled'
    // Safari throws NotAllowedError when the user gesture has expired while
    // the PNG was being encoded; the caller falls back to a long-press preview.
    return 'failed'
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
