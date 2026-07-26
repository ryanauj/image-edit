import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { ChangeEvent, Dispatch } from 'react'
import type { DocHandle } from '@automerge/automerge-repo'
import EditorCanvas from './EditorCanvas'
import { editorReducer, initialState } from './editorState'
import type { EditorAction, EditorState, Snapshot } from './editorState'
import { getImage, loadImage } from './imageCache'
import {
  bytesToSnapshot,
  createProjectDoc,
  getRepo,
  importProjectDoc,
  openProjectDoc,
  reconcile,
  snapshotKey,
  snapshotToBytes,
  toSnapshot,
} from './persistence'
import type { ProjectDoc } from './persistence'
import { drawScene, FONT_FAMILIES } from './render'
import type { ImageLayer, Layer, TextLayer } from './types'
import './App.css'

function stateSnapshot(state: EditorState): Snapshot {
  return {
    canvasWidth: state.canvasWidth,
    canvasHeight: state.canvasHeight,
    layers: state.layers,
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

interface PanelProps {
  state: EditorState
  dispatch: Dispatch<EditorAction>
}

function LayersPanel({ state, dispatch }: PanelProps) {
  const layers = [...state.layers].reverse()
  return (
    <section className="panel">
      <h2>Layers</h2>
      {layers.length === 0 && (
        <p className="hint">Add an image or text to get started.</p>
      )}
      <ul className="layer-list">
        {layers.map((layer) => (
          <li
            key={layer.id}
            className={layer.id === state.selectedId ? 'selected' : ''}
          >
            <button
              className="icon-btn"
              title={layer.visible ? 'Hide layer' : 'Show layer'}
              aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              onClick={() => {
                dispatch({ type: 'SNAPSHOT' })
                dispatch({
                  type: 'UPDATE_LAYER',
                  id: layer.id,
                  patch: { visible: !layer.visible },
                })
              }}
            >
              {layer.visible ? '👁' : '🚫'}
            </button>
            <button
              className="layer-name"
              onClick={() => dispatch({ type: 'SELECT', id: layer.id })}
            >
              {layer.name}
            </button>
            <button
              className="icon-btn"
              title="Move layer up"
              aria-label={`Move ${layer.name} up`}
              onClick={() =>
                dispatch({ type: 'REORDER_LAYER', id: layer.id, direction: 'up' })
              }
            >
              ▲
            </button>
            <button
              className="icon-btn"
              title="Move layer down"
              aria-label={`Move ${layer.name} down`}
              onClick={() =>
                dispatch({ type: 'REORDER_LAYER', id: layer.id, direction: 'down' })
              }
            >
              ▼
            </button>
            <button
              className="icon-btn"
              title="Duplicate layer"
              aria-label={`Duplicate ${layer.name}`}
              onClick={() => dispatch({ type: 'DUPLICATE_LAYER', id: layer.id })}
            >
              ⧉
            </button>
            <button
              className="icon-btn danger"
              title="Delete layer"
              aria-label={`Delete ${layer.name}`}
              onClick={() => dispatch({ type: 'REMOVE_LAYER', id: layer.id })}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface NumberFieldProps {
  label: string
  value: number
  onFocus: () => void
  onChange: (value: number) => void
  min?: number
}

function NumberField({ label, value, onFocus, onChange, min }: NumberFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={Math.round(value)}
        min={min}
        onFocus={onFocus}
        onChange={(e) => {
          const next = Number(e.target.value)
          if (!Number.isNaN(next)) onChange(next)
        }}
      />
    </label>
  )
}

interface ImagePropsPanelProps {
  layer: ImageLayer
  cropActive: boolean
  dispatch: Dispatch<EditorAction>
}

function ImagePropertiesPanel({ layer, cropActive, dispatch }: ImagePropsPanelProps) {
  const snapshot = () => dispatch({ type: 'SNAPSHOT' })
  const update = (patch: Partial<Omit<ImageLayer, 'id' | 'type'>>) =>
    dispatch({ type: 'UPDATE_LAYER', id: layer.id, patch })
  const isCropped =
    layer.crop.x !== 0 ||
    layer.crop.y !== 0 ||
    layer.crop.width !== layer.naturalWidth ||
    layer.crop.height !== layer.naturalHeight
  return (
    <section className="panel">
      <h2>Image</h2>
      <div className="field-grid">
        <NumberField
          label="X"
          value={layer.x}
          onFocus={snapshot}
          onChange={(x) => update({ x })}
        />
        <NumberField
          label="Y"
          value={layer.y}
          onFocus={snapshot}
          onChange={(y) => update({ y })}
        />
        <NumberField
          label="W"
          value={layer.width}
          min={1}
          onFocus={snapshot}
          onChange={(width) => update({ width })}
        />
        <NumberField
          label="H"
          value={layer.height}
          min={1}
          onFocus={snapshot}
          onChange={(height) => update({ height })}
        />
      </div>
      <div className="button-row">
        {!cropActive && (
          <button onClick={() => dispatch({ type: 'START_CROP', id: layer.id })}>
            Crop
          </button>
        )}
        {isCropped && (
          <button onClick={() => dispatch({ type: 'RESET_CROP', id: layer.id })}>
            Reset crop
          </button>
        )}
      </div>
    </section>
  )
}

interface TextPropsPanelProps {
  layer: TextLayer
  dispatch: Dispatch<EditorAction>
}

function TextPropertiesPanel({ layer, dispatch }: TextPropsPanelProps) {
  const snapshot = () => dispatch({ type: 'SNAPSHOT' })
  const update = (patch: Partial<Omit<TextLayer, 'id' | 'type'>>) =>
    dispatch({ type: 'UPDATE_LAYER', id: layer.id, patch })
  return (
    <section className="panel">
      <h2>Text</h2>
      <label className="field field-wide">
        <span>Content</span>
        <textarea
          rows={3}
          value={layer.text}
          onFocus={snapshot}
          onChange={(e) => update({ text: e.target.value })}
        />
      </label>
      <div className="field-grid">
        <NumberField
          label="Size"
          value={layer.fontSize}
          min={4}
          onFocus={snapshot}
          onChange={(fontSize) => update({ fontSize })}
        />
        <label className="field">
          <span>Font</span>
          <select
            value={layer.fontFamily}
            onFocus={snapshot}
            onChange={(e) => update({ fontFamily: e.target.value })}
          >
            {FONT_FAMILIES.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Fill</span>
          <input
            type="color"
            value={layer.color}
            onFocus={snapshot}
            onChange={(e) => update({ color: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Outline</span>
          <input
            type="color"
            value={layer.strokeColor}
            onFocus={snapshot}
            onChange={(e) => update({ strokeColor: e.target.value })}
          />
        </label>
      </div>
    </section>
  )
}

function App() {
  const [state, dispatch] = useReducer(editorReducer, initialState)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const projectInputRef = useRef<HTMLInputElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const [docHandle, setDocHandle] = useState<DocHandle<ProjectDoc> | null>(null)
  // Canonical form of the last state written to (or read from) the Automerge
  // doc, used to tell our own echoes apart from remote/cross-tab changes.
  const lastSyncedRef = useRef<string | null>(null)

  const adoptHandle = useCallback(
    (handle: DocHandle<ProjectDoc>) => {
      const snapshot = toSnapshot(handle.doc())
      lastSyncedRef.current = snapshotKey(snapshot)
      dispatch({ type: 'LOAD', snapshot })
      setDocHandle(handle)
    },
    [dispatch],
  )

  // Open (or create) the locally stored project document on startup.
  useEffect(() => {
    const repo = getRepo()
    if (!repo) return
    let cancelled = false
    openProjectDoc(repo)
      .then((handle) => {
        if (!cancelled) adoptHandle(handle)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [adoptHandle])

  // Apply document changes coming from elsewhere (e.g. another tab).
  useEffect(() => {
    if (!docHandle) return
    const onChange = () => {
      const snapshot = toSnapshot(docHandle.doc())
      const key = snapshotKey(snapshot)
      if (key !== lastSyncedRef.current) {
        lastSyncedRef.current = key
        dispatch({ type: 'LOAD', snapshot })
      }
    }
    docHandle.on('change', onChange)
    return () => {
      docHandle.off('change', onChange)
    }
  }, [docHandle])

  // Autosave local edits into the Automerge doc, debounced. The (potentially
  // large) snapshot key is only computed once the edits settle.
  useEffect(() => {
    if (!docHandle) return
    const timer = setTimeout(() => {
      const snapshot = stateSnapshot(stateRef.current)
      const key = snapshotKey(snapshot)
      if (key === lastSyncedRef.current) return
      lastSyncedRef.current = key
      docHandle.change((doc) => reconcile(doc, snapshot))
    }, 300)
    return () => clearTimeout(timer)
  }, [docHandle, state.canvasWidth, state.canvasHeight, state.layers])

  const selected: Layer | undefined = state.layers.find(
    (l) => l.id === state.selectedId,
  )

  const addImageFiles = useCallback(
    async (files: Iterable<File>) => {
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue
        try {
          const src = await readFileAsDataURL(file)
          const img = await loadImage(src)
          dispatch({
            type: 'ADD_IMAGE',
            src,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
          })
        } catch {
          // Skip unreadable files.
        }
      }
    },
    [dispatch],
  )

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) void addImageFiles(e.target.files)
    e.target.value = ''
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return
      const current = stateRef.current
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' })
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        dispatch({ type: 'REDO' })
        return
      }
      if (!current.selectedId) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        dispatch({ type: 'REMOVE_LAYER', id: current.selectedId })
        return
      }
      const nudge = e.shiftKey ? 10 : 1
      const moves: Record<string, { dx: number; dy: number }> = {
        ArrowLeft: { dx: -nudge, dy: 0 },
        ArrowRight: { dx: nudge, dy: 0 },
        ArrowUp: { dx: 0, dy: -nudge },
        ArrowDown: { dx: 0, dy: nudge },
      }
      const move = moves[e.key]
      if (move) {
        e.preventDefault()
        const layer = current.layers.find((l) => l.id === current.selectedId)
        if (!layer) return
        dispatch({ type: 'SNAPSHOT' })
        dispatch({
          type: 'UPDATE_LAYER',
          id: layer.id,
          patch: { x: layer.x + move.dx, y: layer.y + move.dy },
        })
      }
    }
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return
      const files = e.clipboardData?.files
      if (files && files.length > 0) {
        void addImageFiles(files)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [addImageFiles])

  const newProject = () => {
    if (
      state.layers.length > 0 &&
      !window.confirm('Start a new project? The current one stays saved locally.')
    ) {
      return
    }
    const repo = getRepo()
    if (repo) {
      adoptHandle(createProjectDoc(repo))
    } else {
      dispatch({
        type: 'LOAD',
        snapshot: { canvasWidth: 800, canvasHeight: 600, layers: [] },
      })
    }
  }

  const saveProject = () => {
    const snapshot = stateSnapshot(stateRef.current)
    if (docHandle) {
      // Flush any pending debounced edits before serializing.
      const key = snapshotKey(snapshot)
      if (key !== lastSyncedRef.current) {
        lastSyncedRef.current = key
        docHandle.change((doc) => reconcile(doc, snapshot))
      }
    }
    const bytes = snapshotToBytes(snapshot)
    downloadBlob(
      new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' }),
      'image-edit.automerge',
    )
  }

  const onProjectFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const repo = getRepo()
      if (repo) {
        adoptHandle(importProjectDoc(repo, bytes))
      } else {
        dispatch({ type: 'LOAD', snapshot: bytesToSnapshot(bytes) })
      }
    } catch {
      window.alert('Could not read that project file.')
    }
  }

  const exportPng = async () => {
    const canvas = document.createElement('canvas')
    canvas.width = state.canvasWidth
    canvas.height = state.canvasHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    await Promise.all(
      state.layers
        .filter((l): l is ImageLayer => l.type === 'image' && l.visible)
        .map((l) => loadImage(l.src).catch(() => undefined)),
    )
    drawScene(ctx, canvas.width, canvas.height, state.layers, getImage)
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'image-edit.png'
      a.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Image Editor</h1>
        <button onClick={newProject}>New</button>
        <button onClick={() => projectInputRef.current?.click()}>Open</button>
        <input
          ref={projectInputRef}
          type="file"
          accept=".automerge"
          hidden
          onChange={(e) => void onProjectFile(e)}
        />
        <button onClick={saveProject}>Save</button>
        <span className="toolbar-divider" />
        <button onClick={() => fileInputRef.current?.click()}>Add image</button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={onFileChange}
        />
        <button onClick={() => dispatch({ type: 'ADD_TEXT' })}>Add text</button>
        <button
          onClick={() => dispatch({ type: 'UNDO' })}
          disabled={state.past.length === 0}
        >
          Undo
        </button>
        <button
          onClick={() => dispatch({ type: 'REDO' })}
          disabled={state.future.length === 0}
        >
          Redo
        </button>
        <div className="spacer" />
        <label className="field field-inline">
          <span>Canvas</span>
          <input
            type="number"
            min={1}
            max={8000}
            value={state.canvasWidth}
            aria-label="Canvas width"
            onChange={(e) => {
              const width = Number(e.target.value)
              if (width >= 1) {
                dispatch({
                  type: 'SET_CANVAS_SIZE',
                  width,
                  height: state.canvasHeight,
                })
              }
            }}
          />
          <span>×</span>
          <input
            type="number"
            min={1}
            max={8000}
            value={state.canvasHeight}
            aria-label="Canvas height"
            onChange={(e) => {
              const height = Number(e.target.value)
              if (height >= 1) {
                dispatch({
                  type: 'SET_CANVAS_SIZE',
                  width: state.canvasWidth,
                  height,
                })
              }
            }}
          />
        </label>
        <button className="primary" onClick={() => void exportPng()}>
          Export PNG
        </button>
        {docHandle && (
          <span className="save-status" title="Changes are stored in your browser">
            Autosaved
          </span>
        )}
      </header>
      <main className="workspace">
        <section
          className="canvas-area"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void addImageFiles(e.dataTransfer.files)
          }}
        >
          {state.cropDraft && (
            <div className="crop-bar">
              <span>Drag the handles to crop</span>
              <button
                className="primary"
                onClick={() => dispatch({ type: 'APPLY_CROP' })}
              >
                Apply crop
              </button>
              <button onClick={() => dispatch({ type: 'CANCEL_CROP' })}>
                Cancel
              </button>
            </div>
          )}
          <div className="canvas-wrap">
            <EditorCanvas state={state} dispatch={dispatch} />
          </div>
          <p className="hint">
            Drop or paste images anywhere on the canvas. Drag to move, use the
            handles to resize (Shift on a corner stretches freely), arrow keys
            to nudge, Delete to remove.
          </p>
        </section>
        <aside className="sidebar">
          <LayersPanel state={state} dispatch={dispatch} />
          {selected && selected.type === 'image' && (
            <ImagePropertiesPanel
              layer={selected}
              cropActive={state.cropDraft !== null}
              dispatch={dispatch}
            />
          )}
          {selected && selected.type === 'text' && (
            <TextPropertiesPanel layer={selected} dispatch={dispatch} />
          )}
        </aside>
      </main>
    </div>
  )
}

export default App
