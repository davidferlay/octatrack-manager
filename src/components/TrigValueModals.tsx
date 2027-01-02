import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { TrigStep } from '../context/ProjectsContext'
import { useEscapeClose } from '../hooks/useEscapeClose'
import { CONDITIONS, conditionCode } from '../utils/stepEdits'
import { TrigMark } from './TrigMark'

// The trig count and the condition of the selected trigs, each drawn as what it does. As the
// micro-timing and notes windows: nothing is written before Apply, Clear goes back to none.

/** The value the steps share, null when they differ */
const shared = (values: number[]) => (values.every((v) => v === values[0]) ? values[0] : null)

function Frame({ title, mark, subtitle, className, none, stored, value, onValue, onApply, onClose, onDigit, children }: {
  title: string
  /** Its mark in the grid */
  mark: 'condition' | 'repeats'
  /** The steps it acts on, beside the title */
  subtitle: string
  className: string
  /** The value Clear goes back to, and its name */
  none: [value: number, name: string]
  /** What each step holds */
  stored: number[]
  /** What the window shows: null until one is picked for steps that differ */
  value: number | null
  onValue: (value: number) => void
  onApply: (value: number) => void
  onClose: () => void
  onDigit?: (digit: number) => void
  children: ReactNode
}) {
  useEscapeClose(onClose)
  const changed = value !== null && stored.some((v) => v !== value)
  const apply = () => {
    if (!changed) return
    onClose()
    onApply(value)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // A focused field keeps Escape from useEscapeClose; Enter on a button is its click
    if ((e.target as HTMLElement).tagName !== 'INPUT') return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    if (e.key === 'Enter') { e.preventDefault(); apply() }
    if (onDigit && /^\d$/.test(e.key)) onDigit(Number(e.key))
  }
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className={`modal-content ${className}`} role="dialog" aria-label={title}
        onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}
      >
        <div className="modal-header">
          <h3><TrigMark of={mark} />{title}</h3>
          <span className="modal-header-subtitle">{subtitle}</span>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">
          <div className="modal-buttons-row">
            <button type="button" className="modal-button" onClick={onClose}>Cancel</button>
            <button
              type="button" className="modal-button modal-clear" title={`Back to ${none[1]}`} disabled={value === none[0]}
              // The value keeps the keyboard
              onMouseDown={(e) => e.preventDefault()} onClick={() => onValue(none[0])}
            >Clear</button>
            <button type="button" className="modal-button notes-apply" disabled={!changed} onClick={apply}>Apply</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

interface ModalProps {
  steps: TrigStep[]
  subtitle: string
  onApply: (value: number) => void
  onClose: () => void
}

const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8]

/**
 * How many times a trig plays: the way from the step to the next one, with every hit where the
 * Octatrack plays it, a step over the count apart (manual 12.12, measured on the emulator).
 */
export function TrigCountModal({ steps, length, subtitle, onApply, onClose }: ModalProps & {
  /** The pattern's length */
  length: number
}) {
  const stored = steps.map((s) => s.trig_repeats + 1)
  const [count, setCount] = useState(shared(stored))
  const only = steps.length === 1 ? steps[0].step + 1 : null
  const held = count ?? 0
  return (
    <Frame
      title="Trig count" mark="repeats" subtitle={subtitle} className="count-modal" none={[1, '1x']}
      stored={stored} value={count} onValue={setCount} onApply={onApply} onClose={onClose}
      onDigit={(n) => { if (COUNTS.includes(n)) setCount(n) }}
    >
      <div className="count-lane">
        <span className="count-step" style={{ left: 0 }} />
        <span className="count-step" style={{ left: '100%' }} />
        {/* All 8 are there, so that a hit slides to its new place */}
        {COUNTS.map((n, i) => (
          <span
            key={n} className={`count-hit${i ? '' : ' first'}${i < held ? '' : ' gone'}`}
            style={{ left: `${i < held ? (i / held) * 100 : 100}%` }}
          />
        ))}
      </div>
      <div className="count-ends">
        <span>{only ? `Step ${only}` : 'Each step'}</span>
        <span>{only && only < length ? `Step ${only + 1}` : 'Next step'}</span>
      </div>
      <div className="count-pads">
        {COUNTS.map((n) => <span key={n} className={`count-pad${n <= held ? ' on' : ''}${n === held ? ' last' : ''}`}>{n}</span>)}
        {/* Over the pads, unseen: a click, a drag, the arrows and the wheel */}
        <input
          type="range" min={1} max={8} value={count ?? 1} aria-label="Trig count" aria-valuetext={count ? `${count}x` : 'mixed'} autoFocus
          onChange={(e) => setCount(Number(e.target.value))}
          // Steps that differ: a click on the value it waits on is no change of its own
          onClick={(e) => setCount(Number(e.currentTarget.value))}
        />
      </div>
    </Frame>
  )
}

/** The codes of the conditions, as CONDITIONS lists them */
const PAIRS = [[1, 2], [3, 4], [5, 6], [7, 8]]
const CHANCES = CONDITIONS.flatMap((c, code) => (c.endsWith('%') ? [{ code, percent: parseInt(c, 10) }] : []))
const RATIOS = CONDITIONS.flatMap((c, code) => {
  const [a, b] = c.split(':').map(Number)
  return b ? [{ code, a, b }] : []
})
const EVERY = [2, 3, 4, 5, 6, 7, 8]
const LOOPS = Array.from({ length: 16 }, (_, i) => i + 1)

/** Manual 12.13 */
const SAYS: Record<string, string> = {
  OFF: 'No condition: the trig plays every time',
  Fill: 'Plays while FILL mode is on',
  NotFill: 'Plays while FILL mode is off',
  Pre: 'Plays if the last condition checked on this track was true',
  NotPre: 'Plays if the last condition checked on this track was false',
  Nei: 'Plays if the last condition checked on the track before was true',
  NotNei: 'Plays if the last condition checked on the track before was false, or if it has none',
  '1st': 'Plays the first time only',
  Not1st: 'Plays every time but the first',
}
const nth = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`
const ratioOf = (code: number | null) => RATIOS.find((r) => r.code === code)
const chanceOf = (code: number | null) => CHANCES.find((c) => c.code === code)

function says(code: number): string {
  const ratio = ratioOf(code)
  if (ratio) return `Plays on the ${nth(ratio.a)} of every ${ratio.b} loops: ${[0, 1, 2].map((k) => ratio.a + k * ratio.b).join(', ')}...`
  return chanceOf(code) ? `${CONDITIONS[code]} chance to play, drawn again each time` : SAYS[CONDITIONS[code]]
}

/** The chance a trig plays on a loop of the pattern, from 0 to 1; null when something else decides */
function playsOn(code: number, loop: number): number | null {
  const ratio = ratioOf(code)
  if (ratio) return Number((loop - ratio.a) % ratio.b === 0)
  const chance = chanceOf(code)
  if (chance) return chance.percent / 100
  return ({ OFF: 1, '1st': Number(loop === 1), Not1st: Number(loop > 1) } as Record<string, number>)[CONDITIONS[code]] ?? null
}

/** When a trig plays: the 64 conditions in sight, with what the one picked does over 16 loops */
export function ConditionModal({ steps, subtitle, onApply, onClose }: ModalProps) {
  const stored = steps.map((s) => conditionCode(s.trig_condition))
  const [held] = useState(shared(stored))
  const [code, setCode] = useState(held)
  /** The bar under the pointer */
  const [over, setOver] = useState<number | null>(null)
  const chance = CHANCES.findIndex((c) => c.code === code)
  const every = ratioOf(code)?.b
  const focus = held ?? 0
  const pick = (of: number, text: string) => (
    <label key={of} className={`cond-pick${of === code ? ' lit' : ''}`} title={says(of)}>
      <input
        type="radio" name="condition" aria-label={CONDITIONS[of]} checked={of === code}
        // With none held, the keyboard starts from the first
        autoFocus={of === (focus || PAIRS[0][0])}
        onChange={() => setCode(of)}
        // A click on the lit one takes it off
        onClick={() => { if (of === code) setCode(0) }}
      />
      <span>{text}</span>
    </label>
  )
  return (
    <Frame
      title="Condition" mark="condition" subtitle={subtitle} className="cond-modal" none={[0, 'OFF']}
      stored={stored} value={code} onValue={setCode} onApply={onApply} onClose={onClose}
    >
      <div className="cond-read">
        <div className={`cond-value${code ? '' : ' off'}`}>{code === null ? 'mixed' : CONDITIONS[code]}</div>
        <div className="cond-says">
          <p>{code === null ? 'The steps differ: a pick goes on all of them' : says(code)}</p>
          <div className="cond-loops" title="Full where the trig plays, faint for a chance, dashed where something else decides">
            {LOOPS.map((loop) => {
              const plays = code === null ? null : playsOn(code, loop)
              return (
                <span key={loop} className={`cond-loop${plays === null ? ' maybe' : ''}${every && loop % every === 0 ? ' bar' : ''}`}>
                  {!!plays && <i style={{ opacity: plays }} />}
                </span>
              )
            })}
            <span className="cond-loops-name">next 16 loops</span>
          </div>
        </div>
      </div>
      <div className="cond-body">
        <div className="cond-left">
          <h4>Play when</h4>
          <div className="cond-pairs">
            {PAIRS.map((pair) => <div key={pair[0]} className="cond-pair">{pair.map((of) => pick(of, CONDITIONS[of]))}</div>)}
          </div>
          <h4>Chance</h4>
          <div
            className="cond-prob" onMouseLeave={() => setOver(null)}
            onMouseMove={(e) => {
              const { left, width } = e.currentTarget.getBoundingClientRect()
              setOver(Math.max(0, Math.min(CHANCES.length - 1, Math.floor(((e.clientX - left) / width) * CHANCES.length))))
            }}
          >
            {CHANCES.map(({ percent }, i) => (
              <span key={percent} className={`cond-bar${i <= chance ? ' on' : ''}${i === chance ? ' last' : ''}`} style={{ height: `${percent}%` }} />
            ))}
            {/* Over the bars, unseen; with no chance held it waits on the middle one, 50% */}
            <input
              type="range" min={0} max={CHANCES.length - 1} value={chance < 0 ? 10 : chance} aria-label="Chance"
              aria-valuetext={chance < 0 ? 'none' : CONDITIONS[code!]} autoFocus={!!chanceOf(focus)}
              onChange={(e) => setCode(CHANCES[Number(e.target.value)].code)}
              onClick={(e) => setCode(CHANCES[Number(e.currentTarget.value)].code)}
            />
            {over !== null && (
              <span className="cond-tip" style={{ left: `${((over + 0.5) / CHANCES.length) * 100}%`, bottom: `calc(${CHANCES[over].percent}% + 4px)` }}>
                {CHANCES[over].percent}%
              </span>
            )}
          </div>
          <div className="cond-scale"><span>1%</span><span>50%</span><span>99%</span></div>
        </div>
        <div>
          <h4>Loop A of every B</h4>
          {EVERY.map((b) => (
            <div key={b} className={`cond-row${b === every ? ' has' : ''}`}>
              <span className="cond-of">of {b}</span>
              {RATIOS.filter((r) => r.b === b).map((r) => pick(r.code, String(r.a)))}
            </div>
          ))}
        </div>
      </div>
    </Frame>
  )
}
