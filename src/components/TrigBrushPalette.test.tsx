import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TrigBrushPalette } from './TrigBrushPalette'
import type { Brush, Sources } from '../utils/trigBrushes'

function setup(props: { brush?: Brush; sources?: Sources; hiddenIndicators?: string[]; pinned?: ReadonlySet<string> } = {}) {
  const onBrush = vi.fn()
  const onSources = vi.fn()
  render(
    <TrigBrushPalette
      brush={props.brush ?? 'select'}
      onBrush={onBrush}
      sources={props.sources ?? [true, true, true]}
      onSources={onSources}
      hiddenIndicators={props.hiddenIndicators ?? []}
      pinned={props.pinned}
    />,
  )
  return { onBrush, onSources }
}

const OTHERS = ['Trig', 'Lock', 'Trigless', 'One-shot', 'Swing', 'Slide', 'Rec', 'Rec 1-shot', 'Erase']

describe('TrigBrushPalette', () => {
  it('Trigless and One-shot say they place on an empty step too', () => {
    setup()
    expect(screen.getByRole('button', { name: 'Trigless' }).title).toMatch(/^Trigless: places/)
    expect(screen.getByRole('button', { name: 'One-shot' }).title).toMatch(/^One-shot: places/)
  })

  it('Select is pressed and every other brush waits for the device check', () => {
    setup({ pinned: new Set() })
    expect(screen.getByRole('toolbar', { name: 'Trig brushes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true')
    for (const name of OTHERS) {
      const b = screen.getByRole('button', { name })
      expect(b, name).toBeDisabled()
      expect(b, name).toHaveAttribute('title', 'Not confirmed on the device yet')
    }
    for (const name of ['INAB', 'INCD', 'SRC3']) expect(screen.getByRole('button', { name })).toBeDisabled()
  })

  it('an enabled brush is chosen with a click', async () => {
    const { onBrush } = setup({ pinned: new Set(['audio:lock/none']) })
    const lock = screen.getByRole('button', { name: 'Lock' })
    expect(lock).toBeEnabled()
    expect(lock).toHaveAttribute('title', 'Lock: places or removes a lock trig')
    await userEvent.click(lock)
    expect(onBrush).toHaveBeenCalledWith('lock')
    expect(screen.getByRole('button', { name: 'Trig' })).toBeDisabled()
  })

  it('sources keep one lit', async () => {
    const pinned = new Set(['audio:rec/none'])
    const { onSources } = setup({ pinned })
    await userEvent.click(screen.getByRole('button', { name: 'INAB' }))
    expect(onSources).toHaveBeenCalledWith([false, true, true])
  })

  it('the last lit source stays on', async () => {
    const { onSources } = setup({ pinned: new Set(['audio:rec/none']), sources: [true, false, false] })
    await userEvent.click(screen.getByRole('button', { name: 'INAB' }))
    expect(onSources).not.toHaveBeenCalled()
  })

  it('a brush hidden by the Show filter says so', () => {
    setup({ pinned: new Set(['audio:lock/none']), hiddenIndicators: ['lock'] })
    const lock = screen.getByRole('button', { name: 'Lock' })
    expect(lock).toHaveClass('filtered')
    expect(lock.getAttribute('title')).toMatch(/\nHidden by the Show filter$/)
  })
})
