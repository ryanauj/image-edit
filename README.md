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
- **Undo/redo** — Ctrl+Z / Ctrl+Shift+Z, arrow keys nudge, Delete removes the
  selected layer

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
