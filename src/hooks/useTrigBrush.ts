import { useCallback, useEffect, useRef, useState } from 'react'
import { isModalOpen } from './useEscapeClose'
import type { TrigStep } from '../context/ProjectsContext'
import type { PatternEdit } from '../utils/patternSettings'
import { PINNED, stepAction, trigsEdit, type Brush, type BrushAction, type Sources } from '../utils/trigBrushes'

/** One grid a drag stays in. `row`: track cells, rec cells, or track cells that also show rec trigs (Merged). */
export interface BrushGrid {
  bank: number
  pattern: number
  track: number
  midi: boolean
  row: 'track' | 'rec' | 'merged'
}

interface CellProps {
  onPointerDown?: (e: React.PointerEvent) => void
  onPointerEnter?: () => void
  /** What a click here would do */
  'data-brush'?: BrushAction | 'none'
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

function actsOn(brush: Brush, row: BrushGrid['row']): boolean {
  if (brush === 'select') return false
  if (brush === 'erase' || row === 'merged') return true
  return REC_BRUSHES.includes(brush) === (row === 'rec')
}

const sameGrid = (a: BrushGrid, b: BrushGrid) =>
  a.bank === b.bank && a.pattern === b.pattern && a.track === b.track && a.midi === b.midi && a.row === b.row

const gridKey = (g: BrushGrid) => `${g.bank}:${g.pattern}:${g.track}:${g.row}`

// The drag marks its cells in the page itself: as React state, every painted step
// re-rendered every grid shown (194 ms a step with 128 grids)
function paint(grid: BrushGrid, steps: number[], action: BrushAction) {
  for (const n of steps) {
    document.querySelector(`[data-grid="${gridKey(grid)}"][data-step="${n}"]`)?.setAttribute('data-painted', action)
  }
}

const unpaint = () => document.querySelectorAll('[data-painted]').forEach((el) => el.removeAttribute('data-painted'))

/**
 * The palette's brush and sources, and painting with them: a press on a step starts a
 * drag, the steps it crosses join it when the brush would do the same there as on the
 * first, and the release sends the whole drag as one edit.
 */
export function useTrigBrush({ isEditMode, onEdit, onSelectRange, busy = () => false, pinned = PINNED }: {
  isEditMode: boolean
  onEdit: (grid: BrushGrid, edit: PatternEdit) => void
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
    if (!d) unpaint()
  }, [])
  const onEditRef = useRef(onEdit)
  onEditRef.current = onEdit
  // A Select drag: where it started
  const selectRef = useRef<{ grid: BrushGrid; from: number } | null>(null)

  // Another brush, or none, ends the drag unwritten
  const setBrush = useCallback((b: Brush) => {
    setDrag(null)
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
      onEditRef.current(d.grid, trigsEdit(d.grid.track, d.steps, d.brush, d.action, d.sources))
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
    if (!actsOn(brush, grid.row)) return {}
    const action = busy(grid, step.step) ? null : stepAction(brush, step, grid.midi, pinned)
    if (!action) return { 'data-brush': 'none' }
    return {
      'data-brush': action,
      'data-grid': gridKey(grid),
      'data-step': step.step,
      onPointerDown: (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        setDrag({ grid, brush, sources, action, steps: [step.step] })
        paint(grid, [step.step], action)
      },
      onPointerEnter: () => {
        const d = dragRef.current
        if (!d || !sameGrid(d.grid, grid) || d.action !== action) return
        // A fast pointer skips cells: the ones between in the same row of 16 join too,
        // when the brush would do the same there
        const last = d.steps[d.steps.length - 1]
        const between: number[] = []
        if (all && Math.floor(last / 16) === Math.floor(step.step / 16)) {
          const dir = Math.sign(step.step - last)
          for (let n = last + dir; n !== step.step; n += dir) {
            const s = all[n]
            if (s && !busy(grid, n) && stepAction(d.brush, s, grid.midi, pinned) === d.action) between.push(n)
          }
        }
        const added = [...between, step.step].filter((n) => !d.steps.includes(n))
        if (!added.length) return
        setDrag({ ...d, steps: [...d.steps, ...added] })
        paint(grid, added, d.action)
      },
    }
  }

  return { brush, setBrush, sources, setSources, cellProps }
}
