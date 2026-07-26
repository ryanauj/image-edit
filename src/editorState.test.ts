import { describe, expect, it } from 'vitest'
import {
  editorReducer,
  initialState,
} from './editorState'
import type { EditorAction, EditorState } from './editorState'
import type { ImageLayer, TextLayer } from './types'

function run(actions: EditorAction[], start: EditorState = initialState) {
  return actions.reduce(editorReducer, start)
}

function addImage(
  state: EditorState = initialState,
  naturalWidth = 400,
  naturalHeight = 300,
) {
  return editorReducer(state, {
    type: 'ADD_IMAGE',
    src: 'data:image/png;base64,x',
    naturalWidth,
    naturalHeight,
  })
}

describe('ADD_IMAGE', () => {
  it('adds a selected image layer fitted and centered on the canvas', () => {
    const state = addImage(initialState, 1600, 1200)
    expect(state.layers).toHaveLength(1)
    const layer = state.layers[0] as ImageLayer
    expect(layer.type).toBe('image')
    expect(state.selectedId).toBe(layer.id)
    // 1600x1200 fits into 90% of 800x600 -> 720x540, centered.
    expect(layer.width).toBe(720)
    expect(layer.height).toBe(540)
    expect(layer.x).toBe(40)
    expect(layer.y).toBe(30)
    expect(layer.crop).toEqual({ x: 0, y: 0, width: 1600, height: 1200 })
  })

  it('does not upscale small images', () => {
    const state = addImage(initialState, 100, 50)
    const layer = state.layers[0] as ImageLayer
    expect(layer.width).toBe(100)
    expect(layer.height).toBe(50)
  })
})

describe('ADD_TEXT', () => {
  it('adds a selected text layer with meme defaults', () => {
    const state = editorReducer(initialState, { type: 'ADD_TEXT' })
    expect(state.layers).toHaveLength(1)
    const layer = state.layers[0] as TextLayer
    expect(layer.type).toBe('text')
    expect(layer.text).toBe('YOUR TEXT')
    expect(layer.fontFamily).toBe('Impact')
    expect(layer.color).toBe('#ffffff')
    expect(layer.strokeColor).toBe('#000000')
    expect(state.selectedId).toBe(layer.id)
  })
})

describe('UPDATE_LAYER', () => {
  it('patches layer properties without recording history', () => {
    const added = addImage()
    const id = added.layers[0].id
    const updated = editorReducer(added, {
      type: 'UPDATE_LAYER',
      id,
      patch: { x: 5, y: 7 },
    })
    expect(updated.layers[0].x).toBe(5)
    expect(updated.layers[0].y).toBe(7)
    expect(updated.past).toHaveLength(added.past.length)
  })

  it('clamps image size and text font size to minimums', () => {
    const withImage = addImage()
    const imageId = withImage.layers[0].id
    const shrunk = editorReducer(withImage, {
      type: 'UPDATE_LAYER',
      id: imageId,
      patch: { width: -10, height: 0 },
    })
    const image = shrunk.layers[0] as ImageLayer
    expect(image.width).toBe(1)
    expect(image.height).toBe(1)

    const withText = editorReducer(initialState, { type: 'ADD_TEXT' })
    const textId = withText.layers[0].id
    const tiny = editorReducer(withText, {
      type: 'UPDATE_LAYER',
      id: textId,
      patch: { fontSize: 0 },
    })
    expect((tiny.layers[0] as TextLayer).fontSize).toBe(4)
  })
})

describe('layer management', () => {
  it('reorders layers within bounds', () => {
    const state = run([{ type: 'ADD_TEXT' }], addImage())
    const [imageId, textId] = state.layers.map((l) => l.id)
    const moved = editorReducer(state, {
      type: 'REORDER_LAYER',
      id: imageId,
      direction: 'up',
    })
    expect(moved.layers.map((l) => l.id)).toEqual([textId, imageId])
    // Already at the top: no-op.
    const again = editorReducer(moved, {
      type: 'REORDER_LAYER',
      id: imageId,
      direction: 'up',
    })
    expect(again).toBe(moved)
  })

  it('removes a layer and clears its selection', () => {
    const state = addImage()
    const id = state.layers[0].id
    const removed = editorReducer(state, { type: 'REMOVE_LAYER', id })
    expect(removed.layers).toHaveLength(0)
    expect(removed.selectedId).toBeNull()
  })

  it('duplicates a layer above the original with an offset', () => {
    const state = addImage()
    const original = state.layers[0]
    const duplicated = editorReducer(state, {
      type: 'DUPLICATE_LAYER',
      id: original.id,
    })
    expect(duplicated.layers).toHaveLength(2)
    const copy = duplicated.layers[1]
    expect(copy.id).not.toBe(original.id)
    expect(copy.x).toBe(original.x + 20)
    expect(copy.y).toBe(original.y + 20)
    expect(duplicated.selectedId).toBe(copy.id)
  })

  it('toggles visibility through UPDATE_LAYER', () => {
    const state = addImage()
    const id = state.layers[0].id
    const hidden = editorReducer(state, {
      type: 'UPDATE_LAYER',
      id,
      patch: { visible: false },
    })
    expect(hidden.layers[0].visible).toBe(false)
  })
})

describe('crop', () => {
  it('starts with a draft covering the full layer', () => {
    const state = addImage()
    const layer = state.layers[0] as ImageLayer
    const cropping = editorReducer(state, { type: 'START_CROP', id: layer.id })
    expect(cropping.cropDraft).toEqual({
      layerId: layer.id,
      x: 0,
      y: 0,
      width: layer.width,
      height: layer.height,
    })
  })

  it('clamps the draft inside the layer', () => {
    const added = addImage()
    const layer = added.layers[0] as ImageLayer
    const started = editorReducer(added, { type: 'START_CROP', id: layer.id })
    const updated = editorReducer(started, {
      type: 'UPDATE_CROP',
      rect: { x: -50, y: -50, width: 99999, height: 99999 },
    })
    expect(updated.cropDraft).toEqual({
      layerId: layer.id,
      x: 0,
      y: 0,
      width: layer.width,
      height: layer.height,
    })
  })

  it('applies the crop in source pixels and keeps the region in place', () => {
    // 200x200 source displayed at 100x100 (2 source px per display px).
    let state = addImage(
      { ...initialState, canvasWidth: 112, canvasHeight: 112 },
      200,
      200,
    )
    let layer = state.layers[0] as ImageLayer
    state = {
      ...state,
      layers: [{ ...layer, x: 10, y: 10, width: 100, height: 100 }],
    }
    state = editorReducer(state, { type: 'START_CROP', id: layer.id })
    state = editorReducer(state, {
      type: 'UPDATE_CROP',
      rect: { x: 25, y: 25, width: 50, height: 50 },
    })
    state = editorReducer(state, { type: 'APPLY_CROP' })
    layer = state.layers[0] as ImageLayer
    expect(state.cropDraft).toBeNull()
    expect(layer.x).toBe(35)
    expect(layer.y).toBe(35)
    expect(layer.width).toBe(50)
    expect(layer.height).toBe(50)
    expect(layer.crop).toEqual({ x: 50, y: 50, width: 100, height: 100 })
  })

  it('resets the crop back to the full source image', () => {
    let state = addImage(
      { ...initialState, canvasWidth: 112, canvasHeight: 112 },
      200,
      200,
    )
    const id = state.layers[0].id
    state = {
      ...state,
      layers: [
        { ...(state.layers[0] as ImageLayer), x: 10, y: 10, width: 100, height: 100 },
      ],
    }
    state = editorReducer(state, { type: 'START_CROP', id })
    state = editorReducer(state, {
      type: 'UPDATE_CROP',
      rect: { x: 25, y: 25, width: 50, height: 50 },
    })
    state = editorReducer(state, { type: 'APPLY_CROP' })
    state = editorReducer(state, { type: 'RESET_CROP', id })
    const layer = state.layers[0] as ImageLayer
    expect(layer.crop).toEqual({ x: 0, y: 0, width: 200, height: 200 })
    // Restored to the original display rect.
    expect(layer.x).toBe(10)
    expect(layer.y).toBe(10)
    expect(layer.width).toBe(100)
    expect(layer.height).toBe(100)
  })

  it('cancel discards the draft without touching the layer', () => {
    const state = addImage()
    const layer = state.layers[0] as ImageLayer
    const cropping = editorReducer(state, { type: 'START_CROP', id: layer.id })
    const cancelled = editorReducer(cropping, { type: 'CANCEL_CROP' })
    expect(cancelled.cropDraft).toBeNull()
    expect(cancelled.layers[0]).toEqual(layer)
  })
})

describe('canvas size', () => {
  it('updates and clamps the canvas size', () => {
    const state = editorReducer(initialState, {
      type: 'SET_CANVAS_SIZE',
      width: 1024,
      height: 99999,
    })
    expect(state.canvasWidth).toBe(1024)
    expect(state.canvasHeight).toBe(8000)
  })
})

describe('undo/redo', () => {
  it('undoes and redoes structural changes', () => {
    const added = addImage()
    expect(added.past).toHaveLength(1)
    const undone = editorReducer(added, { type: 'UNDO' })
    expect(undone.layers).toHaveLength(0)
    expect(undone.selectedId).toBeNull()
    const redone = editorReducer(undone, { type: 'REDO' })
    expect(redone.layers).toHaveLength(1)
  })

  it('groups gesture updates behind an explicit snapshot', () => {
    const added = addImage()
    const id = added.layers[0].id
    let state = editorReducer(added, { type: 'SNAPSHOT' })
    state = editorReducer(state, {
      type: 'UPDATE_LAYER',
      id,
      patch: { x: 100 },
    })
    state = editorReducer(state, {
      type: 'UPDATE_LAYER',
      id,
      patch: { x: 200 },
    })
    const undone = editorReducer(state, { type: 'UNDO' })
    expect(undone.layers[0].x).toBe(added.layers[0].x)
  })

  it('is a no-op with empty history', () => {
    expect(editorReducer(initialState, { type: 'UNDO' })).toBe(initialState)
    expect(editorReducer(initialState, { type: 'REDO' })).toBe(initialState)
  })
})

describe('LOAD', () => {
  it('replaces the document and clears history', () => {
    const dirty = addImage()
    const incoming = addImage(initialState, 50, 50)
    const loaded = editorReducer(dirty, {
      type: 'LOAD',
      snapshot: {
        canvasWidth: 1024,
        canvasHeight: 768,
        layers: incoming.layers,
      },
    })
    expect(loaded.canvasWidth).toBe(1024)
    expect(loaded.layers).toEqual(incoming.layers)
    expect(loaded.past).toHaveLength(0)
    expect(loaded.future).toHaveLength(0)
    // The previously selected layer is gone from the loaded doc.
    expect(loaded.selectedId).toBeNull()
  })

  it('avoids id collisions with loaded layers', () => {
    const loaded = editorReducer(initialState, {
      type: 'LOAD',
      snapshot: {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [
          {
            id: 'image-9000',
            type: 'image',
            name: 'Image 1',
            visible: true,
            src: 'data:,x',
            naturalWidth: 10,
            naturalHeight: 10,
            crop: { x: 0, y: 0, width: 10, height: 10 },
            x: 0,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
      },
    })
    const added = editorReducer(loaded, { type: 'ADD_TEXT' })
    const newLayer = added.layers[added.layers.length - 1]
    expect(newLayer.id).toBe('text-9001')
  })
})
