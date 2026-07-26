import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, PointerEvent as ReactPointerEvent } from 'react'
import type { EditorAction, EditorState } from './editorState'
import { drawScene, layerBounds } from './render'
import { getImage, loadImage } from './imageCache'
import type { Layer, Rect } from './types'

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

const HANDLES: { id: HandleId; fx: number; fy: number }[] = [
  { id: 'nw', fx: 0, fy: 0 },
  { id: 'n', fx: 0.5, fy: 0 },
  { id: 'ne', fx: 1, fy: 0 },
  { id: 'w', fx: 0, fy: 0.5 },
  { id: 'e', fx: 1, fy: 0.5 },
  { id: 'sw', fx: 0, fy: 1 },
  { id: 's', fx: 0.5, fy: 1 },
  { id: 'se', fx: 1, fy: 1 },
]

const CORNERS: HandleId[] = ['nw', 'ne', 'sw', 'se']

const CURSORS: Record<HandleId, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
}

interface Gesture {
  mode: 'move' | 'resize' | 'crop-move' | 'crop-resize'
  handle: HandleId | null
  layerId: string
  startX: number
  startY: number
  orig: Rect
  origFontSize: number
  moved: boolean
}

function handlesFor(layer: Layer) {
  // Text scales uniformly, so only corner handles apply.
  return layer.type === 'text'
    ? HANDLES.filter((h) => CORNERS.includes(h.id))
    : HANDLES
}

function hitHandle(
  rect: Rect,
  handles: { id: HandleId; fx: number; fy: number }[],
  px: number,
  py: number,
  radius: number,
): HandleId | null {
  for (const h of handles) {
    const hx = rect.x + rect.width * h.fx
    const hy = rect.y + rect.height * h.fy
    if (Math.abs(px - hx) <= radius && Math.abs(py - hy) <= radius) {
      return h.id
    }
  }
  return null
}

function pointInRect(rect: Rect, px: number, py: number): boolean {
  return (
    px >= rect.x &&
    px <= rect.x + rect.width &&
    py >= rect.y &&
    py <= rect.y + rect.height
  )
}

function resizeRectFree(
  orig: Rect,
  handle: HandleId,
  dx: number,
  dy: number,
  min = 8,
): Rect {
  let { x, y, width, height } = orig
  if (handle.includes('w')) {
    x += dx
    width -= dx
  }
  if (handle.includes('e')) {
    width += dx
  }
  if (handle.includes('n')) {
    y += dy
    height -= dy
  }
  if (handle.includes('s')) {
    height += dy
  }
  if (width < min) {
    if (handle.includes('w')) x -= min - width
    width = min
  }
  if (height < min) {
    if (handle.includes('n')) y -= min - height
    height = min
  }
  return { x, y, width, height }
}

function resizeRectAspect(
  orig: Rect,
  handle: HandleId,
  px: number,
  py: number,
  min = 8,
): Rect {
  const aspect = orig.width / orig.height
  // Anchor at the corner opposite the dragged one.
  const ax = handle.includes('w') ? orig.x + orig.width : orig.x
  const ay = handle.includes('n') ? orig.y + orig.height : orig.y
  let width = Math.abs(px - ax)
  let height = Math.abs(py - ay)
  if (width / Math.max(height, 1) > aspect) {
    height = width / aspect
  } else {
    width = height * aspect
  }
  if (width < min || height < min) {
    width = Math.max(width, min)
    height = width / aspect
    if (height < min) {
      height = min
      width = height * aspect
    }
  }
  return {
    x: handle.includes('w') ? ax - width : ax,
    y: handle.includes('n') ? ay - height : ay,
    width,
    height,
  }
}

interface Props {
  state: EditorState
  dispatch: Dispatch<EditorAction>
}

export default function EditorCanvas({ state, dispatch }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const [imageVersion, setImageVersion] = useState(0)
  const [cursor, setCursor] = useState('default')

  const cropLayer = state.cropDraft
    ? state.layers.find(
        (l) => l.id === state.cropDraft!.layerId && l.type === 'image',
      )
    : undefined
  const selected = state.layers.find((l) => l.id === state.selectedId)

  const toCanvasPoint = useCallback((e: ReactPointerEvent) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    }
  }, [])

  // How many canvas pixels one screen pixel covers, so overlay chrome stays
  // the same size on screen regardless of how the canvas is scaled by CSS.
  const overlayScale = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return 1
    const rect = canvas.getBoundingClientRect()
    return rect.width > 0 ? canvas.width / rect.width : 1
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx) return

    for (const layer of state.layers) {
      if (layer.type === 'image' && !getImage(layer.src)) {
        loadImage(layer.src)
          .then(() => setImageVersion((v) => v + 1))
          .catch(() => {})
      }
    }

    drawScene(ctx, canvas.width, canvas.height, state.layers, getImage, {
      checkerboard: true,
    })

    const scale = overlayScale()
    const handleSize = 8 * scale

    const drawHandles = (rect: Rect, handles: { fx: number; fy: number }[]) => {
      for (const h of handles) {
        const hx = rect.x + rect.width * h.fx
        const hy = rect.y + rect.height * h.fy
        ctx.fillStyle = '#ffffff'
        ctx.strokeStyle = '#4f8cff'
        ctx.lineWidth = 1.5 * scale
        ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize)
        ctx.strokeRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize)
      }
    }

    if (state.cropDraft && cropLayer) {
      const d = state.cropDraft
      const rect: Rect = {
        x: cropLayer.x + d.x,
        y: cropLayer.y + d.y,
        width: d.width,
        height: d.height,
      }
      ctx.save()
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
      ctx.beginPath()
      ctx.rect(0, 0, canvas.width, canvas.height)
      ctx.rect(rect.x, rect.y, rect.width, rect.height)
      ctx.fill('evenodd')
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.5 * scale
      ctx.strokeRect(rect.x, rect.y, rect.width, rect.height)
      ctx.restore()
      drawHandles(rect, HANDLES)
    } else if (selected && selected.visible) {
      const rect = layerBounds(selected)
      ctx.save()
      ctx.strokeStyle = '#4f8cff'
      ctx.lineWidth = 1.5 * scale
      ctx.strokeRect(rect.x, rect.y, rect.width, rect.height)
      ctx.restore()
      drawHandles(rect, handlesFor(selected))
    }
  }, [state, imageVersion, cropLayer, selected, overlayScale])

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const canvas = canvasRef.current
    if (!canvas) return
    const p = toCanvasPoint(e)
    const hitRadius = 10 * overlayScale()

    if (state.cropDraft && cropLayer) {
      const d = state.cropDraft
      const rect: Rect = {
        x: cropLayer.x + d.x,
        y: cropLayer.y + d.y,
        width: d.width,
        height: d.height,
      }
      const handle = hitHandle(rect, HANDLES, p.x, p.y, hitRadius)
      if (handle) {
        gestureRef.current = {
          mode: 'crop-resize',
          handle,
          layerId: cropLayer.id,
          startX: p.x,
          startY: p.y,
          orig: { x: d.x, y: d.y, width: d.width, height: d.height },
          origFontSize: 0,
          moved: true,
        }
      } else if (pointInRect(rect, p.x, p.y)) {
        gestureRef.current = {
          mode: 'crop-move',
          handle: null,
          layerId: cropLayer.id,
          startX: p.x,
          startY: p.y,
          orig: { x: d.x, y: d.y, width: d.width, height: d.height },
          origFontSize: 0,
          moved: true,
        }
      }
      canvas.setPointerCapture(e.pointerId)
      return
    }

    if (selected && selected.visible) {
      const rect = layerBounds(selected)
      const handle = hitHandle(rect, handlesFor(selected), p.x, p.y, hitRadius)
      if (handle) {
        gestureRef.current = {
          mode: 'resize',
          handle,
          layerId: selected.id,
          startX: p.x,
          startY: p.y,
          orig: rect,
          origFontSize: selected.type === 'text' ? selected.fontSize : 0,
          moved: false,
        }
        canvas.setPointerCapture(e.pointerId)
        return
      }
    }

    for (let i = state.layers.length - 1; i >= 0; i--) {
      const layer = state.layers[i]
      if (!layer.visible) continue
      const rect = layerBounds(layer)
      if (pointInRect(rect, p.x, p.y)) {
        if (layer.id !== state.selectedId) {
          dispatch({ type: 'SELECT', id: layer.id })
        }
        gestureRef.current = {
          mode: 'move',
          handle: null,
          layerId: layer.id,
          startX: p.x,
          startY: p.y,
          orig: rect,
          origFontSize: 0,
          moved: false,
        }
        canvas.setPointerCapture(e.pointerId)
        return
      }
    }

    if (state.selectedId !== null) {
      dispatch({ type: 'SELECT', id: null })
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toCanvasPoint(e)
    const g = gestureRef.current

    if (!g) {
      // Hover feedback only.
      const hitRadius = 10 * overlayScale()
      let next = 'default'
      if (state.cropDraft && cropLayer) {
        const d = state.cropDraft
        const rect: Rect = {
          x: cropLayer.x + d.x,
          y: cropLayer.y + d.y,
          width: d.width,
          height: d.height,
        }
        const handle = hitHandle(rect, HANDLES, p.x, p.y, hitRadius)
        if (handle) next = CURSORS[handle]
        else if (pointInRect(rect, p.x, p.y)) next = 'move'
      } else {
        if (selected && selected.visible) {
          const handle = hitHandle(
            layerBounds(selected),
            handlesFor(selected),
            p.x,
            p.y,
            hitRadius,
          )
          if (handle) next = CURSORS[handle]
        }
        if (next === 'default') {
          for (let i = state.layers.length - 1; i >= 0; i--) {
            const layer = state.layers[i]
            if (layer.visible && pointInRect(layerBounds(layer), p.x, p.y)) {
              next = 'move'
              break
            }
          }
        }
      }
      if (next !== cursor) setCursor(next)
      return
    }

    const dx = p.x - g.startX
    const dy = p.y - g.startY
    if (!g.moved) {
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
      // Record one undo step per gesture, before the first change lands.
      dispatch({ type: 'SNAPSHOT' })
      g.moved = true
    }

    const layer = state.layers.find((l) => l.id === g.layerId)
    if (!layer) return

    switch (g.mode) {
      case 'move': {
        dispatch({
          type: 'UPDATE_LAYER',
          id: g.layerId,
          patch: { x: g.orig.x + dx, y: g.orig.y + dy },
        })
        break
      }
      case 'resize': {
        if (!g.handle) break
        if (layer.type === 'text') {
          const rect = resizeRectAspect(g.orig, g.handle, p.x, p.y)
          dispatch({
            type: 'UPDATE_LAYER',
            id: g.layerId,
            patch: {
              x: rect.x,
              y: rect.y,
              fontSize: g.origFontSize * (rect.width / g.orig.width),
            },
          })
        } else {
          const keepAspect = CORNERS.includes(g.handle) && !e.shiftKey
          const rect = keepAspect
            ? resizeRectAspect(g.orig, g.handle, p.x, p.y)
            : resizeRectFree(g.orig, g.handle, dx, dy)
          dispatch({
            type: 'UPDATE_LAYER',
            id: g.layerId,
            patch: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
            },
          })
        }
        break
      }
      case 'crop-move': {
        dispatch({
          type: 'UPDATE_CROP',
          rect: { ...g.orig, x: g.orig.x + dx, y: g.orig.y + dy },
        })
        break
      }
      case 'crop-resize': {
        if (!g.handle) break
        dispatch({
          type: 'UPDATE_CROP',
          rect: resizeRectFree(g.orig, g.handle, dx, dy),
        })
        break
      }
    }
  }

  const endGesture = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (gestureRef.current && canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId)
    }
    gestureRef.current = null
  }

  return (
    <canvas
      ref={canvasRef}
      className="editor-canvas"
      width={state.canvasWidth}
      height={state.canvasHeight}
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
    />
  )
}
