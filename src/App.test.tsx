import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import App from './App'

describe('App', () => {
  it('renders the editor chrome', () => {
    render(<App />)
    expect(
      screen.getByRole('heading', { name: 'Image Editor' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add image' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add text' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Export PNG' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Layers' })).toBeInTheDocument()
  })

  it('offers both a PNG download and a share-to-Photos export', () => {
    render(<App />)
    expect(
      screen.getByRole('button', { name: 'Save to Photos' }),
    ).toBeInTheDocument()
  })

  it('opens the storage browser', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Storage' }))
    const dialog = await screen.findByRole('dialog', { name: 'Local storage' })
    expect(
      await within(dialog).findByRole('heading', { name: /localStorage/ }),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('heading', { name: /IndexedDB/ }),
    ).toBeInTheDocument()
  })

  it('starts with undo and redo disabled', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled()
  })
})
