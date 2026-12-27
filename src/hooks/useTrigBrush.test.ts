import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { TrigStep } from '../context/ProjectsContext'
import { hoverStep, useTrigBrush, type BrushGrid } from './useTrigBrush'

const step = (n: number, overrides: Partial<TrigStep> = {}): TrigStep => ({
  step: n, trigger: false, trigless: false, plock: false, oneshot: false, swing: false, slide: false,
  recorder: false, recorder_oneshot: false, recorder_sources: [], trig_condition: null, trig_repeats: 0,
  micro_timing: null, notes: [], velocity: null, plock_count: 0, sample_slot: null, audio_plocks: null,
  midi_plocks: null, ...overrides,
})

const MAIN = ['none', 'trig', 'lock', 'trigless', 'oneshot']
const FROM: Record<string, string[]> = {
  trig: MAIN, lock: MAIN, trigless: MAIN, oneshot: MAIN,
  swing: ['off', 'on'], slide: ['off', 'on'], rec: ['none', 'rec'], rec_oneshot: ['none', 'rec'],
  erase: [...MAIN, 'unclassified'],
}
const ALL = new Set(['audio', 'midi'].flatMap((t) => Object.entries(FROM).flatMap(([b, fs]) => fs.map((f) => `${t}:${b}/${f}`))))

const A: BrushGrid = { bank: 0, pattern: 0, track: 2, midi: false, row: 'track' }
const B: BrushGrid = { ...A, pattern: 1 }
const MIDI: BrushGrid = { ...A, track: 9, midi: true }

const down = (button = 0) => ({ button, preventDefault() {} }) as unknown as React.PointerEvent

type Busy = (grid: BrushGrid, step: number) => boolean
const idle: Busy = () => false

function setup(isEditMode = true, busy: Busy = idle) {
  const onEdit = vi.fn()
  const hook = renderHook((props: { isEditMode: boolean; busy: Busy }) => useTrigBrush({ isEditMode: props.isEditMode, busy: props.busy, onEdit, pinned: ALL }),
    { initialProps: { isEditMode, busy } })
  return { onEdit, hook }
}

const release = (type = 'pointerup') => act(() => { window.dispatchEvent(new Event(type)) })

/** A cell in the page, as the panel renders it from `cellProps` */
function mount(props: { 'data-grid'?: string; 'data-step'?: number }) {
  const el = document.createElement('div')
  el.setAttribute('data-grid', String(props['data-grid']))
  el.setAttribute('data-step', String(props['data-step']))
  document.body.appendChild(el)
  return el
}

describe('useTrigBrush: Select drags a selection', () => {
  const OTHER: BrushGrid = { ...A, track: 3 }
  const withSelect = (isEditMode = true) => {
    const onSelectRange = vi.fn()
    const hook = renderHook((props: { isEditMode: boolean }) =>
      useTrigBrush({ isEditMode: props.isEditMode, onEdit: vi.fn(), onSelectRange, pinned: ALL }), { initialProps: { isEditMode } })
    return { hook, onSelectRange }
  }

  it('in Edit mode, inside its grid', () => {
    const { hook, onSelectRange } = withSelect()
    act(() => hook.result.current.cellProps(A, step(1)).onPointerDown!(down()))
    act(() => hook.result.current.cellProps(A, step(4)).onPointerEnter!())
    expect(onSelectRange).toHaveBeenCalledWith(A, 1, 4)
    act(() => hook.result.current.cellProps(OTHER, step(5)).onPointerEnter!())
    expect(onSelectRange).toHaveBeenCalledTimes(1)
    release()
    act(() => hook.result.current.cellProps(A, step(6)).onPointerEnter!())
    expect(onSelectRange).toHaveBeenCalledTimes(1)
  })

  it('not in View mode', () => {
    const { hook } = withSelect(false)
    expect(hook.result.current.cellProps(A, step(1))).toEqual({})
  })

  it('not from a press with a modifier key', () => {
    const { hook, onSelectRange } = withSelect()
    const ctrlDown = { button: 0, ctrlKey: true, preventDefault() {} } as unknown as React.PointerEvent
    act(() => hook.result.current.cellProps(A, step(1)).onPointerDown!(ctrlDown))
    act(() => hook.result.current.cellProps(A, step(4)).onPointerEnter!())
    expect(onSelectRange).not.toHaveBeenCalled()
  })
})

describe('useTrigBrush', () => {
  it('Select gives cells nothing', () => {
    const { hook } = setup()
    expect(hook.result.current.cellProps(A, step(0))).toEqual({})
  })

  it('a click places on one step with one edit', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('lock'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    release()
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledWith(A, { kind: 'trigs', track: 2, steps: [0], brush: 'lock', place: true })
  })

  it('a drag paints what its first step decides and skips the rest', () => {
    const { hook, onEdit } = setup()
    const steps = [step(0), step(1), step(2, { plock: true }), step(3, { trigger: true, trigless: true })]
    act(() => hook.result.current.setBrush('lock'))
    const cells = steps.map((s) => mount(hook.result.current.cellProps(A, s)))
    const other = mount(hook.result.current.cellProps(B, step(1)))
    act(() => hook.result.current.cellProps(A, steps[0]).onPointerDown!(down()))
    for (const s of steps.slice(1)) act(() => hook.result.current.cellProps(A, s).onPointerEnter?.())
    act(() => hook.result.current.cellProps(B, step(1)).onPointerEnter?.())
    expect(cells.map((c) => c.getAttribute('data-painted'))).toEqual(['place', 'place', null, null])
    expect(other.getAttribute('data-painted')).toBeNull()
    release()
    expect(cells[0].getAttribute('data-painted')).toBeNull()
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [0, 1], place: true })
    for (const c of [...cells, other]) c.remove()
  })

  it('a released drag stays marked as written until its write lands', async () => {
    let land!: () => void
    const onEdit = vi.fn(() => new Promise<void>((r) => { land = r }))
    const hook = renderHook(() => useTrigBrush({ isEditMode: true, onEdit, pinned: ALL }))
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    release()
    expect(hook.result.current.cellProps(A, step(0))['data-pending']).toBe('place')
    expect(hook.result.current.cellProps(B, step(0))['data-pending']).toBeUndefined()
    // Under the Select brush too: the mark is the write's, not the brush's
    act(() => hook.result.current.setBrush('select'))
    expect(hook.result.current.cellProps(A, step(0))['data-pending']).toBe('place')
    await act(async () => { land() })
    expect(hook.result.current.cellProps(A, step(0))['data-pending']).toBeUndefined()
  })

  it('painting a drag renders nothing', () => {
    // The panel re-rendered every grid on every painted step: 194 ms a step with 128 grids
    let renders = 0
    const onEdit = vi.fn()
    const hook = renderHook(() => { renders++; return useTrigBrush({ isEditMode: true, onEdit, pinned: ALL }) })
    act(() => hook.result.current.setBrush('trig'))
    const before = renders
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    for (let n = 1; n < 6; n++) act(() => hook.result.current.cellProps(A, step(n)).onPointerEnter!())
    expect(renders).toBe(before)
    release()
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [0, 1, 2, 3, 4, 5] })
  })

  it('a drag that starts on a trig removes', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('lock'))
    act(() => hook.result.current.cellProps(A, step(2, { plock: true })).onPointerDown!(down()))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerEnter?.())
    act(() => hook.result.current.cellProps(A, step(5, { plock: true })).onPointerEnter?.())
    release()
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [2, 5], place: false })
  })

  it('a step the brush cannot act on starts nothing', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('oneshot'))
    const props = hook.result.current.cellProps(MIDI, step(0))
    expect(props.onPointerDown).toBeUndefined()
    expect(props['data-brush']).toBe('none')
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('Erase, which clears both cells of a step, marks both until its write lands', async () => {
    const { hook } = setup()
    const REC: BrushGrid = { ...A, row: 'rec' }
    const cells = [mount({ 'data-grid': '0:0:2:track', 'data-step': 0 }), mount({ 'data-grid': '0:0:2:rec', 'data-step': 0 })]
    act(() => hook.result.current.setBrush('erase'))
    act(() => hook.result.current.cellProps(A, step(0, { trigger: true })).onPointerDown!(down()))
    expect(cells.map((c) => c.getAttribute('data-painted'))).toEqual(['remove', 'remove'])
    release()
    expect([A, REC].map((g) => hook.result.current.cellProps(g, step(0))['data-pending'])).toEqual(['remove', 'remove'])
    cells.forEach((c) => c.remove())
  })

  it("the other cell of a step acts on the brush's own cell, which alone shows it", () => {
    const { hook, onEdit } = setup()
    const REC: BrushGrid = { ...A, row: 'rec' }
    const target = mount({ 'data-grid': '0:0:2:rec', 'data-step': 0 })
    act(() => hook.result.current.setBrush('rec'))
    // The track cell takes the press but shows nothing; the rec cell shows the trig
    const other = hook.result.current.cellProps(A, step(0))
    expect(other['data-brush']).toBeUndefined()
    expect(hook.result.current.cellProps(REC, step(0))['data-brush']).toBe('place')
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    expect(target.getAttribute('data-painted')).toBe('place')
    release()
    expect(onEdit).toHaveBeenLastCalledWith(REC, expect.objectContaining({ brush: 'rec', steps: [0], place: true }))
    // And the other way round
    act(() => hook.result.current.setBrush('trig'))
    expect(hook.result.current.cellProps(REC, step(1))['data-brush']).toBeUndefined()
    act(() => hook.result.current.cellProps(REC, step(1)).onPointerDown!(down()))
    release()
    expect(onEdit).toHaveBeenLastCalledWith(A, expect.objectContaining({ brush: 'trig', steps: [1], place: true }))
    target.remove()
    act(() => hook.result.current.setBrush('erase'))
    for (const row of ['track', 'rec'] as const) {
      expect(hook.result.current.cellProps({ ...A, row }, step(0, { trigger: true })).onPointerDown, row).toBeDefined()
    }
  })

  it('Esc and leaving Edit mode return to Select', () => {
    const { hook } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(hook.result.current.brush).toBe('select')
    act(() => hook.result.current.setBrush('trig'))
    hook.rerender({ isEditMode: false, busy: idle })
    expect(hook.result.current.brush).toBe('select')
  })

  it('a drag lost to another window writes nothing', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    release('blur')
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('pointer cancel drops the drag', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    release('pointercancel')
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('only the primary button paints', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down(2)))
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('Esc in a text field keeps the brush', () => {
    const { hook } = setup()
    act(() => hook.result.current.setBrush('trig'))
    const input = document.createElement('input')
    document.body.appendChild(input)
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(hook.result.current.brush).toBe('trig')
    input.remove()
  })

  it('Esc with a brush stays on the page', () => {
    const { hook } = setup()
    const page = vi.fn()
    document.addEventListener('keydown', page)
    act(() => hook.result.current.setBrush('trig'))
    act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(hook.result.current.brush).toBe('select')
    expect(page).not.toHaveBeenCalled()
    document.removeEventListener('keydown', page)
  })

  it('Esc belongs to an open dialog, not to the brush', () => {
    const { hook } = setup()
    const overlay = document.createElement('div')
    overlay.className = 'modal-overlay'
    document.body.appendChild(overlay)
    act(() => hook.result.current.setBrush('trig'))
    act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(hook.result.current.brush).toBe('trig')
    overlay.remove()
  })

  it('a brush change ends the drag without writing', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    act(() => hook.result.current.setBrush('trig'))
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('the step entered just before the release is in the edit', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    const enter = hook.result.current.cellProps(A, step(1)).onPointerEnter!
    act(() => {
      enter()
      window.dispatchEvent(new Event('pointerup'))
    })
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [0, 1] })
  })

  it('a drag whose button is no longer held, or under a context menu, writes nothing', () => {
    const { hook, onEdit } = setup()
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 })) })
    release()
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown!(down()))
    release('contextmenu')
    release()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('a step being written takes no click; the others do', () => {
    // Step 1 of grid A is being written: its cell still shows the old trigs
    const { hook, onEdit } = setup(true, (g, s) => g === A && s === 0)
    act(() => hook.result.current.setBrush('trig'))
    expect(hook.result.current.cellProps(A, step(0))['data-brush']).toBe('none')
    act(() => hook.result.current.cellProps(A, step(0)).onPointerDown?.(down()))
    release()
    expect(onEdit).not.toHaveBeenCalled()
    act(() => hook.result.current.cellProps(A, step(4)).onPointerDown!(down()))
    release()
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [4] })
  })

  it('a fast drag fills the steps it jumped over in the same row', () => {
    const { hook, onEdit } = setup()
    const all = Array.from({ length: 32 }, (_, n) => step(n, n === 5 ? { trigger: true } : {}))
    act(() => hook.result.current.setBrush('trig'))
    act(() => hook.result.current.cellProps(A, all[2], all).onPointerDown!(down()))
    // Straight from step 3 to step 10: 4-9 never see the pointer; 6 holds a trig, so it is not a place
    act(() => hook.result.current.cellProps(A, all[9], all).onPointerEnter!())
    // Into the next row: only the step entered joins
    act(() => hook.result.current.cellProps(A, all[25], all).onPointerEnter!())
    release()
    expect(onEdit.mock.calls[0][1]).toMatchObject({ steps: [2, 3, 4, 6, 7, 8, 9, 25] })
  })
})

describe('hoverStep', () => {
  it("both cells of the step under the pointer take the hover, one step at a time", () => {
    const grid = document.createElement('div')
    // A recorder row over a track row, as in the page
    grid.innerHTML = [0, 1, 0, 1].map((n) => `<div data-step="${n}"><span></span></div>`).join('')
    const cells = [...grid.children]
    const hovered = () => cells.map((c) => c.hasAttribute('data-hover'))
    // Over a trig drawn in the cell, not the cell itself
    hoverStep(grid, cells[0].firstElementChild)
    expect(hovered()).toEqual([true, false, true, false])
    hoverStep(grid, cells[3])
    expect(hovered()).toEqual([false, true, false, true])
    hoverStep(grid, grid)
    expect(hovered()).toEqual([false, false, false, false])
  })

  it('a step just painted keeps its mark until the pointer leaves it', () => {
    const grid = document.createElement('div')
    grid.innerHTML = '<div data-step="0" data-done=""></div><div data-step="1"></div>'
    const [first, second] = grid.children
    hoverStep(grid, first)
    expect(first).toHaveAttribute('data-done')
    hoverStep(grid, second)
    expect(first).not.toHaveAttribute('data-done')
    first.setAttribute('data-done', '')
    hoverStep(grid, null)
    expect(first).not.toHaveAttribute('data-done')
  })
})
