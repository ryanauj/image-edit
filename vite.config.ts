/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm'

export default defineConfig({
  plugins: [react(), wasm()],
  base: '/image-edit/',
  build: {
    // Automerge's wasm module loads via top-level await.
    target: 'esnext',
  },
  optimizeDeps: {
    // The Automerge packages must not be pre-bundled (their wasm import needs
    // vite-plugin-wasm), but their CommonJS dependencies still need to be.
    exclude: [
      '@automerge/automerge',
      '@automerge/automerge-repo',
      '@automerge/automerge-repo-storage-indexeddb',
      '@automerge/automerge-repo-network-broadcastchannel',
    ],
    include: [
      '@automerge/automerge-repo > eventemitter3',
      '@automerge/automerge-repo > debug',
      '@automerge/automerge-repo > uuid',
      '@automerge/automerge-repo > bs58check',
      '@automerge/automerge-repo > cbor-x',
      '@automerge/automerge-repo > fast-sha256',
    ],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.ts',
  },
})
