import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TrigBrushPalette } from './TrigBrushPalette'
import type { Brush } from '../utils/trigBrushes'

function setup(props: { brush?: Brush; hiddenIndicators?: string[]; pinned?: ReadonlySet<string> } = {}) {
  const onBrush = vi.fn()
  const { unmount } = render(
    <TrigBrushPalette
      brush={props.brush ?? 'select'}
      onBrush={onBrush}
      hiddenIndicators={props.hiddenIndicators ?? []}
      pinned={props.pinned}
      glyph={(b) => (b === 'select' || b === 'erase' ? undefined : <span className={`glyph-${b}`}>R</span>)}
    />,
  )
  return { onBrush, unmount }
}

const OTHERS = ['Trig', 'Lock', 'Trigless', 'One-shot', 'Swing', 'Slide', 'Rec', 'Rec 1-shot', 'Clear']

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
  })

  it('every brush has an icon, which its name leaves out', () => {
    setup()
    for (const name of ['Select', ...OTHERS]) {
      // By its exact name: the R of the Rec glyphs is no part of it
      const icon = screen.getByRole('button', { name }).querySelector('.trig-brush-icon')
      expect(icon, name).toHaveAttribute('aria-hidden', 'true')
      expect(icon!.children, name).toHaveLength(1)
    }
    expect(screen.getByRole('button', { name: 'Rec 1-shot' }).querySelector('.glyph-rec_oneshot')).toBeInTheDocument()
  })

  it('a place kept wrong leaves the palette at its first place', () => {
    for (const kept of ['{', '{"x":1.5,"y":0}', '{"x":0,"y":-0.1}', 'null', '{"x":null,"y":0.5}']) {
      localStorage.setItem('otm.patterns.brushPlace', kept)
      const { unmount } = setup()
      expect(screen.getByRole('toolbar'), kept).toHaveClass('first-place')
      expect(screen.getByRole('toolbar').style.left, kept).toBe('')
      unmount()
    }
    localStorage.clear()
  })

  it('a place kept at the very edge is taken back', () => {
    localStorage.setItem('otm.patterns.brushPlace', '{"x":0,"y":1}')
    setup()
    expect(screen.getByRole('toolbar')).not.toHaveClass('first-place')
    const { left, top } = screen.getByRole('toolbar').style
    expect([left, top]).toEqual(['0%', '100%'])
    localStorage.clear()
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

  it('a brush hidden by the Show filter says so', () => {
    setup({ pinned: new Set(['audio:lock/none']), hiddenIndicators: ['lock'] })
    const lock = screen.getByRole('button', { name: 'Lock' })
    expect(lock).toHaveClass('filtered')
    expect(lock.getAttribute('title')).toMatch(/\nHidden by the Show filter$/)
  })

  describe('moving it by its handle', () => {
    const PLACE = 'otm.patterns.brushPlace'
    afterEach(() => {
      vi.restoreAllMocks()
      localStorage.clear()
    })

    /**
     * A 100 x 200 palette in a 1100 x 1200 area that starts 40 px in and 30 px down: 1000 px of
     * room each way, its first place at the right and halfway down
     */
    function floating() {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return this.className === 'trig-brush-area' ? new DOMRect(40, 30, 1100, 1200) : new DOMRect(1040, 530, 100, 200)
      })
      // jsdom has no pointer capture
      HTMLElement.prototype.setPointerCapture = vi.fn()
      const { unmount } = setup()
      const bar = screen.getByRole('toolbar')
      return { unmount, handle: screen.getByText('BRUSHES'), at: () => [bar.style.left, bar.style.top] }
    }

    it('follows the pointer from where it was grabbed, and is kept for the next visit', () => {
      const { unmount, handle, at } = floating()
      expect(at()).toEqual(['', ''])
      // Grabbed 10 px in and 5 px down
      fireEvent.pointerDown(handle, { button: 0, clientX: 1050, clientY: 535 })
      fireEvent.pointerMove(handle, { clientX: 300, clientY: 135 })
      expect(at()).toEqual(['25%', '10%'])
      expect(localStorage.getItem(PLACE)).toBeNull()
      fireEvent.lostPointerCapture(handle)
      expect(JSON.parse(localStorage.getItem(PLACE)!)).toEqual({ x: 0.25, y: 0.1 })
      // Let go: the pointer moves on without it
      fireEvent.pointerMove(handle, { clientX: 900, clientY: 900 })
      expect(at()).toEqual(['25%', '10%'])
      unmount()
      setup()
      expect(screen.getByRole('toolbar').style.left).toBe('25%')
    })

    it('stays in the window however far the pointer goes', () => {
      const { handle, at } = floating()
      fireEvent.pointerDown(handle, { button: 0, clientX: 1040, clientY: 530 })
      fireEvent.pointerMove(handle, { clientX: -500, clientY: 9000 })
      expect(at()).toEqual(['0%', '100%'])
    })

    it('a window with no room to spare holds it at the top left', () => {
      const { handle, at } = floating()
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1100)
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1300)
      fireEvent.pointerDown(handle, { button: 0, clientX: 1040, clientY: 530 })
      fireEvent.pointerMove(handle, { clientX: 900, clientY: 900 })
      expect(at()).toEqual(['0%', '0%'])
    })

    it('only the main button takes it, and a pointer passing over moves nothing', () => {
      const { handle, at } = floating()
      fireEvent.pointerMove(handle, { clientX: 100, clientY: 100 })
      fireEvent.pointerDown(handle, { button: 2, clientX: 1000, clientY: 500 })
      fireEvent.pointerMove(handle, { clientX: 100, clientY: 100 })
      fireEvent.lostPointerCapture(handle)
      expect(at()).toEqual(['', ''])
      expect(localStorage.getItem(PLACE)).toBeNull()
    })

    it('a click on the handle that moves nothing leaves it at its first place', () => {
      const { handle, at } = floating()
      fireEvent.pointerDown(handle, { button: 0, clientX: 1050, clientY: 535 })
      fireEvent.lostPointerCapture(handle)
      expect(at()).toEqual(['', ''])
      expect(localStorage.getItem(PLACE)).toBeNull()
    })
  })
})
