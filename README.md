# image-edit

A browser-based image editor for quick compositing and meme making. Built with
Vite + React + TypeScript on the plain Canvas API — no runtime dependencies
beyond React.

## Features

- **Layers** — stack images and text, reorder, show/hide, duplicate, delete
- **Images** — add via file picker, drag & drop, or paste; move by dragging,
  resize with handles (corners keep aspect ratio, hold Shift to stretch)
- **Crop** — per-image crop tool with draggable region, plus reset
- **Text** — meme-style text with outline, font, size, and color controls;
  drag corner handles to scale
- **Canvas** — resizable work area, export the composition to PNG
- **Save to Photos** — hands the PNG to the system share sheet
  (`navigator.share` with a file), which on iOS/iPadOS is the only route into
  the Photos library; falls back to a long-press preview when sharing is
  unavailable
- **Storage browser** — a Storage dialog lists what the app has persisted
  (localStorage keys, IndexedDB documents and their sizes), since iOS Safari
  has no devtools without a tethered Mac
- **Undo/redo** — Ctrl+Z / Ctrl+Shift+Z, arrow keys nudge, Delete removes the
  selected layer
- **Local-first persistence** — the project lives in an
  [Automerge](https://automerge.org/) document autosaved to IndexedDB (the
  active document URL is remembered in localStorage), so closing or reloading
  the tab never loses work; open tabs sync live via BroadcastChannel
- **Import/export** — Save/Open round-trip the full project as an
  `.automerge` file (CRDT binary including history), alongside PNG export

## Persistence model

Editor state is a plain reducer (`src/editorState.ts`); `src/persistence.ts`
mirrors it into an Automerge document (debounced), keyed as
`{ layers: { [id]: layer }, order: [id] }` so reordering layers doesn't
rewrite image data. Image sources are stored as Automerge `ImmutableString`
scalars. Remote/cross-tab changes are detected with a canonical snapshot key
and loaded back into the reducer.

Nothing but bookkeeping lives in `localStorage` — a single
`image-edit:doc-url` key holding the active document's Automerge URL. The
project bytes (including image data) live in IndexedDB: database `image-edit`,
object store `documents`, one row per Automerge chunk keyed
`[documentId, 'snapshot' | 'incremental' | 'sync-state', hash]`. Browse it from
the in-app **Storage** dialog (`src/storage.ts` reads the same store directly),
or from DevTools → Application → Storage on a desktop browser.

## Exporting on iOS

`<a download>` on iOS saves into Files, not Photos. **Save to Photos** shares
the rendered PNG as a `File` through the Web Share API, whose sheet offers
"Save Image" / "Add to Photos". It needs a secure context (HTTPS or
localhost) and transient user activation, and the payload must be files only —
adding `title`/`text` makes iOS treat it as a text share and drops the
image-saving actions. If the share call is rejected (e.g. the gesture expired
while the PNG encoded), the app shows the PNG in a dialog to long-press and
"Add to Photos".

The project also serves as a testbed for an **aggressive client-side gate**
instead of per-PR CI.

## Develop

```bash
pnpm install   # also wires the git hooks via husky's `prepare`
pnpm dev
```

## Build

```bash
pnpm build
```

## How checks work

The primary gate is a **husky `pre-push` hook** (`.husky/pre-push`) that runs
`pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` and aborts the
push if any step fails. It is installed automatically by `pnpm install` (the
`prepare` script).

> The hook is *technically* bypassable (`git push --no-verify`) because
> client-side hooks are advisory. That escape hatch is for emergencies only.

GitHub Actions does **not** run on pull requests. `.github/workflows/ci.yml`
only re-runs `typecheck` + `lint` + `test` + `build` on pushes to `main`, as a
thin backstop for anything that slipped past the hook.
`.github/workflows/deploy.yml` builds and deploys to GitHub Pages on push to
`main`.
