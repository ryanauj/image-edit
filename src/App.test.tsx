import { render, screen } from '@testing-library/react'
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

  it('starts with undo and redo disabled', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled()
  })
})
