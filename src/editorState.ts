import type { ImageLayer, Layer, Rect, TextLayer } from './types'
import { measureTextLayer } from './render'

export interface Snapshot {
  canvasWidth: number
  canvasHeight: number
  layers: Layer[]
}

export interface CropDraft extends Rect {
  layerId: string
}

export interface EditorState extends Snapshot {
  selectedId: string | null
  cropDraft: CropDraft | null
  past: Snapshot[]
  future: Snapshot[]
}

export type LayerPatch = Partial<Omit<ImageLayer, 'id' | 'type'>> &
  Partial<Omit<TextLayer, 'id' | 'type'>>

export type EditorAction =
  | { type: 'ADD_IMAGE'; src: string; naturalWidth: number; naturalHeight: number }
  | { type: 'ADD_TEXT' }
  | { type: 'SELECT'; id: string | null }
  | { type: 'UPDATE_LAYER'; id: string; patch: LayerPatch }
  | { type: 'DUPLICATE_LAYER'; id: string }
  | { type: 'REMOVE_LAYER'; id: string }
  | { type: 'REORDER_LAYER'; id: string; direction: 'up' | 'down' }
  | { type: 'SET_CANVAS_SIZE'; width: number; height: number }
  | { type: 'START_CROP'; id: string }
  | { type: 'UPDATE_CROP'; rect: Rect }
  | { type: 'APPLY_CROP' }
  | { type: 'CANCEL_CROP' }
  | { type: 'RESET_CROP'; id: string }
  | { type: 'SNAPSHOT' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'LOAD'; snapshot: Snapshot }

export const initialState: EditorState = {
  canvasWidth: 800,
  canvasHeight: 600,
  layers: [],
  selectedId: null,
  cropDraft: null,
  past: [],
  future: [],
}

const MAX_HISTORY = 100
let idCounter = 0

function nextId(prefix: string): string {
  idCounter += 1
  return `${prefix}-${idCounter}`
}

/** Keeps generated ids ahead of any ids arriving from a loaded document. */
function bumpIdCounter(layers: Layer[]): void {
  for (const layer of layers) {
    const match = /-(\d+)$/.exec(layer.id)
    if (match) idCounter = Math.max(idCounter, Number(match[1]))
  }
}

function snap(state: EditorState): Snapshot {
  return {
    canvasWidth: state.canvasWidth,
    canvasHeight: state.canvasHeight,
    layers: state.layers,
  }
}

function withHistory(state: EditorState): EditorState {
  return {
    ...state,
    past: [...state.past, snap(state)].slice(-MAX_HISTORY),
    future: [],
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function sanitizeLayer(layer: Layer): Layer {
  if (layer.type === 'image') {
    return {
      ...layer,
      width: Math.max(1, layer.width),
      height: Math.max(1, layer.height),
    }
  }
  return { ...layer, fontSize: Math.max(4, layer.fontSize) }
}

function clampCropRect(rect: Rect, layer: ImageLayer): Rect {
  const width = clamp(rect.width, 8, layer.width)
  const height = clamp(rect.height, 8, layer.height)
  return {
    x: clamp(rect.x, 0, layer.width - width),
    y: clamp(rect.y, 0, layer.height - height),
    width,
    height,
  }
}

export function editorReducer(
  state: EditorState,
  action: EditorAction,
): EditorState {
  switch (action.type) {
    case 'ADD_IMAGE': {
      const { canvasWidth, canvasHeight } = state
      const scale = Math.min(
        1,
        (canvasWidth * 0.9) / action.naturalWidth,
        (canvasHeight * 0.9) / action.naturalHeight,
      )
      const width = Math.max(1, Math.round(action.naturalWidth * scale))
      const height = Math.max(1, Math.round(action.naturalHeight * scale))
      const layer: ImageLayer = {
        id: nextId('image'),
        type: 'image',
        name: `Image ${state.layers.filter((l) => l.type === 'image').length + 1}`,
        visible: true,
        src: action.src,
        naturalWidth: action.naturalWidth,
        naturalHeight: action.naturalHeight,
        crop: { x: 0, y: 0, width: action.naturalWidth, height: action.naturalHeight },
        x: Math.round((canvasWidth - width) / 2),
        y: Math.round((canvasHeight - height) / 2),
        width,
        height,
      }
      return {
        ...withHistory(state),
        layers: [...state.layers, layer],
        selectedId: layer.id,
        cropDraft: null,
      }
    }
    case 'ADD_TEXT': {
      const layer: TextLayer = {
        id: nextId('text'),
        type: 'text',
        name: `Text ${state.layers.filter((l) => l.type === 'text').length + 1}`,
        visible: true,
        text: 'YOUR TEXT',
        x: 0,
        y: 40,
        fontSize: 48,
        fontFamily: 'Impact',
        color: '#ffffff',
        strokeColor: '#000000',
      }
      const box = measureTextLayer(layer)
      layer.x = Math.round((state.canvasWidth - box.width) / 2)
      return {
        ...withHistory(state),
        layers: [...state.layers, layer],
        selectedId: layer.id,
        cropDraft: null,
      }
    }
    case 'SELECT': {
      const cropDraft =
        state.cropDraft && state.cropDraft.layerId === action.id
          ? state.cropDraft
          : null
      return { ...state, selectedId: action.id, cropDraft }
    }
    case 'UPDATE_LAYER': {
      return {
        ...state,
        layers: state.layers.map((layer) =>
          layer.id === action.id
            ? sanitizeLayer({ ...layer, ...action.patch } as Layer)
            : layer,
        ),
      }
    }
    case 'DUPLICATE_LAYER': {
      const index = state.layers.findIndex((l) => l.id === action.id)
      if (index === -1) return state
      const source = state.layers[index]
      const copy: Layer = {
        ...source,
        id: nextId(source.type),
        name: `${source.name} copy`,
        x: source.x + 20,
        y: source.y + 20,
      }
      const layers = [...state.layers]
      layers.splice(index + 1, 0, copy)
      return { ...withHistory(state), layers, selectedId: copy.id, cropDraft: null }
    }
    case 'REMOVE_LAYER': {
      const layers = state.layers.filter((l) => l.id !== action.id)
      if (layers.length === state.layers.length) return state
      return {
        ...withHistory(state),
        layers,
        selectedId: state.selectedId === action.id ? null : state.selectedId,
        cropDraft:
          state.cropDraft?.layerId === action.id ? null : state.cropDraft,
      }
    }
    case 'REORDER_LAYER': {
      const index = state.layers.findIndex((l) => l.id === action.id)
      if (index === -1) return state
      const target = action.direction === 'up' ? index + 1 : index - 1
      if (target < 0 || target >= state.layers.length) return state
      const layers = [...state.layers]
      const [layer] = layers.splice(index, 1)
      layers.splice(target, 0, layer)
      return { ...withHistory(state), layers }
    }
    case 'SET_CANVAS_SIZE': {
      const width = clamp(Math.round(action.width), 1, 8000)
      const height = clamp(Math.round(action.height), 1, 8000)
      if (width === state.canvasWidth && height === state.canvasHeight) {
        return state
      }
      return { ...withHistory(state), canvasWidth: width, canvasHeight: height }
    }
    case 'START_CROP': {
      const layer = state.layers.find((l) => l.id === action.id)
      if (!layer || layer.type !== 'image') return state
      return {
        ...state,
        selectedId: layer.id,
        cropDraft: {
          layerId: layer.id,
          x: 0,
          y: 0,
          width: layer.width,
          height: layer.height,
        },
      }
    }
    case 'UPDATE_CROP': {
      if (!state.cropDraft) return state
      const layer = state.layers.find((l) => l.id === state.cropDraft!.layerId)
      if (!layer || layer.type !== 'image') return state
      return {
        ...state,
        cropDraft: {
          ...state.cropDraft,
          ...clampCropRect(action.rect, layer),
        },
      }
    }
    case 'APPLY_CROP': {
      const draft = state.cropDraft
      if (!draft) return state
      const layer = state.layers.find((l) => l.id === draft.layerId)
      if (!layer || layer.type !== 'image') {
        return { ...state, cropDraft: null }
      }
      const rect = clampCropRect(draft, layer)
      // Source pixels per displayed pixel.
      const scaleX = layer.crop.width / layer.width
      const scaleY = layer.crop.height / layer.height
      const cropped: ImageLayer = {
        ...layer,
        crop: {
          x: layer.crop.x + rect.x * scaleX,
          y: layer.crop.y + rect.y * scaleY,
          width: rect.width * scaleX,
          height: rect.height * scaleY,
        },
        x: layer.x + rect.x,
        y: layer.y + rect.y,
        width: rect.width,
        height: rect.height,
      }
      return {
        ...withHistory(state),
        layers: state.layers.map((l) => (l.id === layer.id ? cropped : l)),
        cropDraft: null,
      }
    }
    case 'CANCEL_CROP': {
      return { ...state, cropDraft: null }
    }
    case 'RESET_CROP': {
      const layer = state.layers.find((l) => l.id === action.id)
      if (!layer || layer.type !== 'image') return state
      const scaleX = layer.width / layer.crop.width
      const scaleY = layer.height / layer.crop.height
      const reset: ImageLayer = {
        ...layer,
        crop: { x: 0, y: 0, width: layer.naturalWidth, height: layer.naturalHeight },
        x: layer.x - layer.crop.x * scaleX,
        y: layer.y - layer.crop.y * scaleY,
        width: layer.naturalWidth * scaleX,
        height: layer.naturalHeight * scaleY,
      }
      return {
        ...withHistory(state),
        layers: state.layers.map((l) => (l.id === layer.id ? reset : l)),
        cropDraft: null,
      }
    }
    case 'SNAPSHOT': {
      return withHistory(state)
    }
    case 'UNDO': {
      const prev = state.past[state.past.length - 1]
      if (!prev) return state
      return {
        ...state,
        ...prev,
        past: state.past.slice(0, -1),
        future: [snap(state), ...state.future],
        cropDraft: null,
        selectedId: prev.layers.some((l) => l.id === state.selectedId)
          ? state.selectedId
          : null,
      }
    }
    case 'LOAD': {
      bumpIdCounter(action.snapshot.layers)
      return {
        ...state,
        canvasWidth: action.snapshot.canvasWidth,
        canvasHeight: action.snapshot.canvasHeight,
        layers: action.snapshot.layers,
        cropDraft: null,
        selectedId: action.snapshot.layers.some(
          (l) => l.id === state.selectedId,
        )
          ? state.selectedId
          : null,
        past: [],
        future: [],
      }
    }
    case 'REDO': {
      const next = state.future[0]
      if (!next) return state
      return {
        ...state,
        ...next,
        past: [...state.past, snap(state)],
        future: state.future.slice(1),
        cropDraft: null,
        selectedId: next.layers.some((l) => l.id === state.selectedId)
          ? state.selectedId
          : null,
      }
    }
  }
}
