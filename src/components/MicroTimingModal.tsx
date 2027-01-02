import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { TrigStep } from '../context/ProjectsContext'
import { useEscapeClose } from '../hooks/useEscapeClose'
import { microLabel, microOffset } from '../utils/stepEdits'

/** The steps before and after are 24 away; an offset stops one short of them */
const STEP = 24
const LAST = STEP - 1
const clamp = (n: number) => Math.max(-LAST, Math.min(LAST, n))

/** Where an offset stands along the ruler, in % */
const along = (offset: number) => ((offset + STEP) / (2 * STEP)) * 100

/** The heights of the Octatrack's ruler, in %: the first that divides the offset */
const HEIGHTS = [[24, 100], [12, 85], [6, 72], [3, 60], [8, 42], [4, 30], [2, 19], [1, 7]]
const TICKS = Array.from({ length: 2 * STEP + 1 }, (_, i) => {
  const offset = i - STEP
  return { offset, height: HEIGHTS.find(([of]) => offset % of === 0)![1] }
})

/**
 * The micro-timing of the selected trigs on a ruler drawn as the Octatrack's MICRO TIMING
 * window: from the step before to the one after, the grid in the middle. Nothing is written
 * before Apply.
 */
export function MicroTimingModal({ steps, length, subtitle, onApply, onClose }: {
  steps: TrigStep[]
  /** The pattern's length */
  length: number
  /** The steps it acts on, beside the title */
  subtitle: string
  onApply: (offset: number) => void
  onClose: () => void
}) {
  const stored = steps.map((s) => microOffset(s.micro_timing))
  /** Null while the steps differ */
  const [offset, setOffset] = useState(stored.every((v) => v === stored[0]) ? stored[0] : null)
  useEscapeClose(onClose)

  const changed = offset !== null && stored.some((v) => v !== offset)
  const text = offset === null ? 'mixed' : microLabel(offset)
  const move = (by: number) => setOffset(clamp((offset ?? 0) + by))
  const apply = () => {
    if (!changed) return
    onClose()
    onApply(offset)
  }
  const lit = (tick: number) => !!offset && tick * offset >= 0 && Math.abs(tick) <= Math.abs(offset)
  const only = steps.length === 1 ? steps[0].step + 1 : null
  const nudge = (label: string, icon: string, by: number) => (
    <button
      type="button" className="micro-nudge" aria-label={label} title={`${label} by 1/384`} disabled={offset === by * LAST}
      // The ruler keeps the keyboard
      onMouseDown={(e) => e.preventDefault()} onClick={() => move(by)}
    ><i className={`fas ${icon}`} aria-hidden="true"></i></button>
  )

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content micro-modal" role="dialog" aria-label="Micro-timing" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // A focused field keeps Escape from useEscapeClose; Enter on a button is its click
          if ((e.target as HTMLElement).tagName !== 'INPUT') return
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
          if (e.key === 'Enter') { e.preventDefault(); apply() }
        }}
      >
        <div className="modal-header">
          <h3><span className="indicator-timing" aria-hidden="true">µ</span>Micro-timing</h3>
          <span className="modal-header-subtitle">{subtitle}</span>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div className="micro-row">
            {nudge('Earlier', 'fa-caret-left', -1)}
            <div className="micro-ruler">
              {TICKS.map((t) => (
                <span
                  key={t.offset} className={`micro-tick${t.offset % 12 ? '' : ' major'}${lit(t.offset) ? ' on' : ''}`}
                  style={{ left: `${along(t.offset)}%`, height: `${t.height}%` }}
                />
              ))}
              {offset !== null && <span className="micro-pin" style={{ left: `${along(offset)}%` }} />}
              {/* Over the ticks, unseen: a click or a drag anywhere takes the trig there */}
              <input
                type="range" min={-LAST} max={LAST} value={offset ?? 0} aria-label="Micro-timing" aria-valuetext={text} autoFocus
                title="Drag the trig or click a tick; double-click for ON GRID"
                onChange={(e) => setOffset(Number(e.target.value))}
                // Steps that differ: a click on the value it waits on is no change of its own
                onClick={(e) => setOffset(Number(e.currentTarget.value))}
                onDoubleClick={() => setOffset(0)}
                onKeyDown={(e) => {
                  const by = ({ PageUp: 6, PageDown: -6 } as Record<string, number>)[e.key]
                  if (!by) return
                  e.preventDefault()
                  move(by)
                }}
              />
            </div>
            {nudge('Later', 'fa-caret-right', 1)}
          </div>
          <div className="micro-read">
            <span style={{ left: `${along(offset ?? 0)}%`, transform: `translateX(-${along(offset ?? 0)}%)` }}>{text}</span>
          </div>
          <div className="micro-ends">
            <span>{only && only > 1 ? `Step ${only - 1}` : 'Previous step'}</span>
            <span>early</span>
            <span>{only ? `Step ${only}` : 'Each step'}</span>
            <span>late</span>
            <span>{only && only < length ? `Step ${only + 1}` : 'Next step'}</span>
          </div>
        </div>
        <div className="modal-footer">
          <div className="modal-buttons-row">
            <button type="button" className="modal-button" onClick={onClose}>Cancel</button>
            <button
              type="button" className="modal-button modal-clear" title="Back to ON GRID" disabled={offset === 0}
              // The ruler keeps the keyboard
              onMouseDown={(e) => e.preventDefault()} onClick={() => setOffset(0)}
            >Clear</button>
            <button type="button" className="modal-button notes-apply" disabled={!changed} onClick={apply}>Apply</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
