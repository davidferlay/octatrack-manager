import { useCallback, useEffect, useRef, useState } from 'react'
import { isModalOpen } from './useEscapeClose'
import type { TrigStep } from '../context/ProjectsContext'
import type { PatternEdit } from '../utils/patternSettings'
import { PINNED, stepAction, trigsEdit, type Brush, type BrushAction, type Sources } from '../utils/trigBrushes'

/** One grid a drag stays in. `row`: track cells or rec cells. */
export interface BrushGrid {
  bank: number
  pattern: number
  track: number
  midi: boolean
  row: 'track' | 'rec'
}

interface CellProps {
  onPointerDown?: (e: React.PointerEvent) => void
  onPointerEnter?: () => void
  /** What a click here would do */
  'data-brush'?: BrushAction | 'none'
  /** A released drag's write still landing here: the cell draws what it will hold */
  'data-pending'?: BrushAction
  /** Where the cell is, for the drag to mark it `data-painted` */
  'data-grid'?: string
  'data-step'?: number
}

interface Drag {
  grid: BrushGrid
  brush: Exclude<Brush, 'select'>
  sources: Sources
  action: BrushAction
  steps: number[]
}


const REC_BRUSHES: Brush[] = ['rec', 'rec_oneshot']

/**
 * The row whose cells show a brush's trigs: rec cells for the Rec brushes, track cells for
 * the others. Erase acts on both.
 */
function ownRow(brush: Brush, row: BrushGrid['row']): BrushGrid['row'] {
  if (brush === 'erase') return row
  return REC_BRUSHES.includes(brush) ? 'rec' : 'track'
}

const sameGrid = (a: BrushGrid, b: BrushGrid) =>
  a.bank === b.bank && a.pattern === b.pattern && a.track === b.track && a.midi === b.midi && a.row === b.row

const gridKey = (g: BrushGrid) => `${g.bank}:${g.pattern}:${g.track}:${g.row}`

/** The grids a brush's action shows on: its own, and for Erase both rows, as it clears both */
const shownOn = (g: BrushGrid, brush: Brush) =>
  brush === 'erase' ? [gridKey({ ...g, row: 'track' }), gridKey({ ...g, row: 'rec' })] : [gridKey(g)]

// The drag marks its cells in the page itself: as React state, every painted step
// re-rendered every grid shown (194 ms a step with 128 grids)
function paint(grid: BrushGrid, brush: Brush, steps: number[], action: BrushAction) {
  for (const key of shownOn(grid, brush)) for (const n of steps) {
    const cell = document.querySelector(`[data-grid="${key}"][data-step="${n}"]`)
    cell?.setAttribute('data-painted', action)
    // Clicked: no preview of the next click until the pointer has left the step (hoverStep)
    cell?.setAttribute('data-done', '')
  }
}

const unmark = (name: 'data-painted' | 'data-done') =>
  document.querySelectorAll(`[${name}]`).forEach((el) => el.removeAttribute(name))

/**
 * The pointer is on a cell of `grid`, or has left it (null): both cells of that step, the
 * recorder trig's and the track trig's, take the hover together. Marked in the page, as
 * the drag is.
 */
export function hoverStep(grid: Element, under: Element | null) {
  const step = under?.closest('[data-step]')?.getAttribute('data-step')
  grid.querySelectorAll('[data-step]').forEach((cell) => {
    if (cell.getAttribute('data-step') === step) cell.setAttribute('data-hover', '')
    else {
      cell.removeAttribute('data-hover')
      cell.removeAttribute('data-done')
    }
  })
}

/**
 * The palette's brush and sources, and painting with them: a press on a step starts a
 * drag, the steps it crosses join it when the brush would do the same there as on the
 * first, and the release sends the whole drag as one edit.
 */
export function useTrigBrush({ isEditMode, onEdit, onSelectRange, busy = () => false, pinned = PINNED }: {
  isEditMode: boolean
  /** Settles once the write has landed (bank reloaded), for the cells to stop drawing it */
  onEdit: (grid: BrushGrid, edit: PatternEdit) => void | Promise<unknown>
  /** Select in Edit mode: a drag selects the run of steps from where it started to where it is */
  onSelectRange?: (grid: BrushGrid, from: number, to: number) => void
  /** The step's write is still landing: its cell shows the old trigs, so a press would decide from them */
  busy?: (grid: BrushGrid, step: number) => boolean
  pinned?: ReadonlySet<string>
}) {
  const [brush, setBrushState] = useState<Brush>('select')
  const [sources, setSourcesState] = useState<Sources>([true, true, true])
  // The drag lives in a ref the window listeners read, so a release right after the
  // last step entered still sees it; its cells are marked in the page, not rendered
  const dragRef = useRef<Drag | null>(null)
  const setDrag = useCallback((d: Drag | null) => {
    dragRef.current = d
    if (!d) unmark('data-painted')
  }, [])
  const onEditRef = useRef(onEdit)
  onEditRef.current = onEdit
  // Released drags whose write is landing, by cell: the painted mark stays on them, as
  // React state now, so it goes in the same render that shows the reloaded trigs
  const [pending, setPending] = useState<ReadonlyMap<string, BrushAction>>(new Map())
  // A Select drag: where it started
  const selectRef = useRef<{ grid: BrushGrid; from: number } | null>(null)

  // Another brush, or none, ends the drag unwritten
  const setBrush = useCallback((b: Brush) => {
    setDrag(null)
    unmark('data-done')
    setBrushState(b)
  }, [setDrag])

  useEffect(() => {
    if (!isEditMode) setBrush('select')
  }, [isEditMode, setBrush])

  useEffect(() => {
    if (brush === 'select') return
    // Capture phase and stopped, as useEscapeClose does: the page's own Escape
    // (back to the projects list) must not see it
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (e.key !== 'Escape' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      // Menus and dialogs close first
      if (isModalOpen() || document.querySelector('.context-menu')) return
      e.stopPropagation()
      setBrush('select')
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [brush, setBrush])

  useEffect(() => {
    const end = () => {
      selectRef.current = null
      const d = dragRef.current
      if (!d) return
      setDrag(null)
      const keys = shownOn(d.grid, d.brush).flatMap((key) => d.steps.map((n) => `${key}:${n}`))
      const mark = (on: boolean) => setPending((prev) => {
        const next = new Map(prev)
        keys.forEach((k) => (on ? next.set(k, d.action) : next.delete(k)))
        return next
      })
      mark(true)
      void Promise.resolve(onEditRef.current(d.grid, trigsEdit(d.grid.track, d.steps, d.brush, d.action, d.sources)))
        .finally(() => mark(false))
    }
    // A release that never arrives (outside the window, under a context menu): drop
    // the drag rather than write it on some later release
    const drop = () => {
      selectRef.current = null
      setDrag(null)
    }
    const move = (e: MouseEvent) => {
      if (dragRef.current && (e.buttons & 1) === 0) drop()
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', drop)
    window.addEventListener('blur', drop)
    window.addEventListener('contextmenu', drop)
    window.addEventListener('pointermove', move)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', drop)
      window.removeEventListener('blur', drop)
      window.removeEventListener('contextmenu', drop)
      window.removeEventListener('pointermove', move)
    }
  }, [setDrag])

  const setSources = useCallback((s: Sources) => {
    if (s.includes(true)) setSourcesState(s)
  }, [])

  /** `all`: the grid's steps, by step number, to fill the steps a fast drag jumps over */
  const cellProps = (grid: BrushGrid, step: TrigStep, all?: readonly TrigStep[]): CellProps => {
    const props = brushProps(grid, step, all)
    const landing = pending.get(`${gridKey(grid)}:${step.step}`)
    return landing ? { ...props, 'data-pending': landing } : props
  }

  const brushProps = (grid: BrushGrid, step: TrigStep, all?: readonly TrigStep[]): CellProps => {
    if (brush === 'select') {
      if (!isEditMode || !onSelectRange) return {}
      return {
        onPointerDown: (e) => {
          // A modified press is a Ctrl or Shift click, which selects on its own
          if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
          selectRef.current = { grid, from: step.step }
        },
        onPointerEnter: () => {
          const sel = selectRef.current
          if (sel && sameGrid(sel.grid, grid)) onSelectRange(grid, sel.from, step.step)
        },
      }
    }
    // Either cell of a step takes the press; the brush's own cell shows what it does
    const row = ownRow(brush, grid.row)
    const own = row === grid.row ? grid : { ...grid, row }
    const action = busy(own, step.step) ? null : stepAction(brush, step, own.midi, pinned)
    const press = (e: React.PointerEvent) => {
      if (e.button !== 0 || !action) return
      e.preventDefault()
      setDrag({ grid: own, brush, sources, action, steps: [step.step] })
      paint(own, brush, [step.step], action)
    }
    const enter = () => {
      const d = dragRef.current
      if (!d || !sameGrid(d.grid, own) || d.action !== action) return
      // A fast pointer skips cells: the ones between in the same row of 16 join too,
      // when the brush would do the same there
      const last = d.steps[d.steps.length - 1]
      const between: number[] = []
      if (all && Math.floor(last / 16) === Math.floor(step.step / 16)) {
        const dir = Math.sign(step.step - last)
        for (let n = last + dir; n !== step.step; n += dir) {
          const s = all[n]
          if (s && !busy(own, n) && stepAction(d.brush, s, own.midi, pinned) === d.action) between.push(n)
        }
      }
      const added = [...between, step.step].filter((n) => !d.steps.includes(n))
      if (!added.length) return
      setDrag({ ...d, steps: [...d.steps, ...added] })
      paint(own, brush, added, d.action)
    }
    if (own !== grid) {
      if (!action) return {}
      return { onPointerDown: press, onPointerEnter: enter }
    }
    if (!action) return { 'data-brush': 'none' }
    return {
      'data-brush': action,
      'data-grid': gridKey(own),
      'data-step': step.step,
      onPointerDown: press,
      onPointerEnter: enter,
    }
  }

  return { brush, setBrush, sources, setSources, cellProps }
}
