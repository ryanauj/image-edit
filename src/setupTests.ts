import '@testing-library/jest-dom/vitest'

// jsdom has no canvas implementation; returning null matches the guarded
// code paths in the app and keeps test output free of "not implemented" noise.
HTMLCanvasElement.prototype.getContext = (() =>
  null) as typeof HTMLCanvasElement.prototype.getContext
