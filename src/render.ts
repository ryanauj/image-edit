import type { Layer, Rect, TextLayer } from './types'

export const FONT_FAMILIES = [
  'Impact',
  'Arial',
  'Georgia',
  'Courier New',
  'Comic Sans MS',
]

export function fontString(layer: TextLayer): string {
  return `bold ${layer.fontSize}px "${layer.fontFamily}", "Arial Black", sans-serif`
}

export function strokeWidthFor(layer: TextLayer): number {
  return Math.max(2, layer.fontSize / 12)
}

let measureCtx: CanvasRenderingContext2D | null | undefined
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    try {
      measureCtx = document.createElement('canvas').getContext('2d')
    } catch {
      measureCtx = null
    }
  }
  return measureCtx
}

export interface TextBox {
  width: number
  height: number
  lineHeight: number
  lines: string[]
}

export function measureTextLayer(layer: TextLayer): TextBox {
  const lines = layer.text.split('\n')
  const lineHeight = layer.fontSize * 1.2
  const ctx = getMeasureCtx()
  let width = 0
  if (ctx) {
    ctx.font = fontString(layer)
    for (const line of lines) {
      width = Math.max(width, ctx.measureText(line).width)
    }
  } else {
    // Rough estimate for environments without a 2d context (e.g. jsdom).
    for (const line of lines) {
      width = Math.max(width, line.length * layer.fontSize * 0.6)
    }
  }
  return {
    width: Math.max(width, 10),
    height: Math.max(lines.length * lineHeight, 10),
    lineHeight,
    lines,
  }
}

export function layerBounds(layer: Layer): Rect {
  if (layer.type === 'image') {
    return { x: layer.x, y: layer.y, width: layer.width, height: layer.height }
  }
  const box = measureTextLayer(layer)
  return { x: layer.x, y: layer.y, width: box.width, height: box.height }
}

function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer): void {
  const box = measureTextLayer(layer)
  ctx.save()
  ctx.font = fontString(layer)
  ctx.textBaseline = 'top'
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  const centerX = layer.x + box.width / 2
  for (let i = 0; i < box.lines.length; i++) {
    const y = layer.y + i * box.lineHeight
    ctx.lineWidth = strokeWidthFor(layer)
    ctx.strokeStyle = layer.strokeColor
    ctx.strokeText(box.lines[i], centerX, y)
    ctx.fillStyle = layer.color
    ctx.fillText(box.lines[i], centerX, y)
  }
  ctx.restore()
}

function drawCheckerboard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const size = 10
  ctx.save()
  ctx.fillStyle = '#3a3b42'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#44454d'
  for (let y = 0; y < height; y += size) {
    for (let x = (y / size) % 2 === 0 ? 0 : size; x < width; x += size * 2) {
      ctx.fillRect(x, y, size, size)
    }
  }
  ctx.restore()
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  layers: Layer[],
  getImage: (src: string) => HTMLImageElement | undefined,
  opts: { checkerboard?: boolean } = {},
): void {
  ctx.clearRect(0, 0, width, height)
  if (opts.checkerboard) {
    drawCheckerboard(ctx, width, height)
  }
  for (const layer of layers) {
    if (!layer.visible) continue
    if (layer.type === 'image') {
      const img = getImage(layer.src)
      if (!img || !img.complete) continue
      ctx.drawImage(
        img,
        layer.crop.x,
        layer.crop.y,
        layer.crop.width,
        layer.crop.height,
        layer.x,
        layer.y,
        layer.width,
        layer.height,
      )
    } else {
      drawTextLayer(ctx, layer)
    }
  }
}
