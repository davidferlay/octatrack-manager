import { useEffect, useRef, useState } from 'react'
import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'
import { clampToSpec, formatSpecValue } from '../utils/partFieldSpecs'
import type { PatternEdit } from '../utils/patternSettings'
import { SLICE, lockByte, stepDetailGroups, type DetailItem } from '../utils/stepDetails'
import {
  CONDITIONS, MICRO_OFFSETS, WAITS_ON_DEVICE, addableLocks, conditionCode, editTargets, isReadOnly,
  microLabel, microOffset, sampleLockOptions, waitsOnDevice, type AddableLock,
} from '../utils/stepEdits'

// The step details panel: the selected trigs' data grouped by page, the same in View and
// Edit mode. In Edit mode a value that can be written is edited where it stands: its text
// stays, a list opens from it or it is dragged, so nothing moves when the mode changes.

/** TRIG items the four lists below stand for */
const CONTROLLED = new Set(['Condition', 'Repeats', 'Micro-timing', 'Sample Slot'])
const MIXED = 'mixed'

type Option = { value: string; label: string }

interface StepProps {
  /** The track's selected steps */
  steps: TrigStep[]
  track: TrackInfo
  length: number
  showRec: boolean
  /** A write on one of these steps is still landing */
  busy: boolean
  onEdit: (edit: PatternEdit) => void
}

/**
 * A list's value over the targets: its option's label (a stored value with no option as
 * itself, not as the first option), or "mixed" with the values it holds.
 */
function ListValue({ label, values, options, mixedText, editable, disabled, onPick }: {
  label: string
  values: string[]
  options: Option[]
  /** Overrides "mixed: a, b" where the caller knows better (a lock some steps lack) */
  mixedText?: string
  editable: boolean
  disabled: boolean
  onPick: (value: string) => void
}) {
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v
  const same = values.every((v) => v === values[0])
  const value = same ? values[0] : MIXED
  const text = same ? name(value) : mixedText ?? `${MIXED}: ${[...new Set(values.map(name))].join(', ')}`
  const stray = same && !options.some((o) => o.value === value)
  return (
    <span className={`step-edit-text step-edit-list${editable ? ' setting-editable' : ''}`}>
      {text}
      {editable && (
        <select
          className="step-edit-overlay" aria-label={label} value={value} disabled={disabled}
          onChange={(e) => onPick(e.target.value)}
        >
          {(!same || stray) && <option value={value} disabled>{text}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </span>
  )
}

/**
 * A value dragged up or down, or moved with the arrow keys, and written once: on release,
 * or a moment after the last key. The new value shows until the write settles, then the
 * bank's value again: the new one after the reload, the old one when the write failed.
 */
function DragValue({ label, text, value, min, max, format, busy, onCommit }: {
  label: string
  /** What shows while nothing is dragged */
  text: string
  value: number
  min: number
  max: number
  format: (value: number) => string
  busy: boolean
  onCommit: (value: number) => void
}) {
  const [drag, setDragState] = useState<number | null>(null)
  const dragRef = useRef<number | null>(null)
  const startRef = useRef<{ y: number; v: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wasBusy = useRef(busy)
  const setDrag = (v: number | null) => {
    dragRef.current = v
    setDragState(v)
  }
  useEffect(() => {
    if (wasBusy.current && !busy) setDrag(null)
    wasBusy.current = busy
  }, [busy])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)))
  const commit = () => {
    const v = dragRef.current
    if (v === null) return
    if (v === value) setDrag(null)
    else onCommit(v)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (busy) return
    const now = dragRef.current ?? value
    const by = e.shiftKey ? 10 : 1
    const to = ({
      ArrowUp: now + by, ArrowRight: now + by, ArrowDown: now - by, ArrowLeft: now - by,
      PageUp: now + 10, PageDown: now - 10, Home: min, End: max,
    } as Record<string, number>)[e.key]
    if (to === undefined) return
    e.preventDefault()
    setDrag(clamp(to))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(commit, 400)
  }
  return (
    <span
      className="step-edit-text step-edit-drag setting-editable" role="slider" tabIndex={busy ? -1 : 0} aria-label={label}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={drag ?? value} aria-valuetext={drag === null ? text : format(drag)}
      aria-disabled={busy}
      onPointerDown={(e) => {
        if (busy || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        startRef.current = { y: e.clientY, v: value }
      }}
      onPointerMove={(e) => {
        const s = startRef.current
        if (s) setDrag(clamp(s.v + ((s.y - e.clientY) * (max - min)) / 100))
      }}
      onPointerUp={() => {
        if (!startRef.current) return
        startRef.current = null
        commit()
      }}
      onKeyDown={onKeyDown}
    >
      {drag === null ? text : format(drag)}
    </span>
  )
}

/** A "+ lock" list: the parameters it can still lock, under their pages when several */
function AddLock({ label, text, locks, byPage, disabled, onPick }: {
  label: string
  text: string
  locks: AddableLock[]
  byPage: boolean
  disabled: boolean
  onPick: (lock: AddableLock) => void
}) {
  if (!locks.length) return null
  const option = (l: AddableLock) => <option key={l.position} value={l.position}>{l.label}</option>
  const pages = [...new Set(locks.map((l) => l.page))]
  return (
    <span className="step-edit-add">
      {text}
      <select
        className="step-edit-overlay" aria-label={label} value="" disabled={disabled}
        onChange={(e) => onPick(locks.find((l) => l.position === Number(e.target.value))!)}
      >
        <option value="" disabled>{text}</option>
        {byPage
          ? pages.map((p) => <optgroup key={p} label={p}>{locks.filter((l) => l.page === p).map(option)}</optgroup>)
          : locks.map(option)}
      </select>
    </span>
  )
}

const Item = ({ label, title, group, children }: { label: string; title?: string; group?: boolean; children: React.ReactNode }) => (
  <div className="param-item" title={title} role={group ? 'group' : undefined} aria-label={group ? label : undefined}>
    <span>{label}:</span> {children}
  </div>
)

const CONDITION_OPTIONS = CONDITIONS.map((label, code) => ({ value: String(code), label }))
const COUNT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `${n}x` }))
const MICRO_OPTIONS = MICRO_OFFSETS.map((m) => ({ value: String(m), label: microLabel(m) }))
const DEFAULT_SLOT = 'default'

/** The edit a "+ lock" pick sends: the parameter at its part value, on every target */
const addEdit = (track: TrackInfo, targets: TrigStep[], l: AddableLock): PatternEdit =>
  ({ kind: 'lock', track: track.track_id, steps: targets.map((s) => s.step), position: l.position, value: l.value })

/** The header's "+ lock": the pages the panel shows no lock of yet (Edit mode) */
export function StepAddLock({ steps, track, length, showRec, busy, onEdit }: StepProps) {
  const targets = editTargets(steps, length)
  if (!targets.length) return null
  const shown = new Set(stepDetailGroups(steps, track, { showRec, length }).map((g) => g.page))
  return (
    <AddLock
      label="Add a lock" text="+ lock" byPage disabled={busy} onPick={(l) => onEdit(addEdit(track, targets, l))}
      locks={addableLocks(targets, track).filter((l) => !shown.has(l.page))}
    />
  )
}

export function StepEditor({ steps, track, length, showRec, sampleSlots, editable, busy, onEdit }: StepProps & {
  sampleSlots: SampleSlots
  editable: boolean
}) {
  const targets = editTargets(steps, length)
  const groups = stepDetailGroups(steps, track, { showRec, length })
  const on = { track: track.track_id, steps: targets.map((s) => s.step) }
  // A new selection starts every value afresh
  const keyOf = (k: string | number) => `${on.steps.join(',')}:${k}`
  const slots = sampleLockOptions(track, sampleSlots)
  const midi = track.track_type === 'MIDI'
  const addable = editable && targets.length ? addableLocks(targets, track) : []

  const textItem = (item: DetailItem, title?: string) => (
    <Item key={keyOf(item.position ?? item.label)} label={item.label} title={title}>
      <span className="step-edit-text">{item.text}</span>
    </Item>
  )

  /** A lock: dragged or picked from a list as the Parts editor's spec says, and removed */
  const lockItem = (item: DetailItem) => {
    const position = item.position!
    const spec = item.spec ?? null
    if (!editable || !targets.length || !spec || isReadOnly(track, position, spec)) {
      return textItem(item, editable && targets.length && waitsOnDevice(track, position) ? WAITS_ON_DEVICE : undefined)
    }
    const bytes = targets.map((s) => lockByte(s, position, midi))
    const held = bytes.some((b) => b !== null)
    const start = bytes.find((b) => b !== null) ?? track.part_values[position]
    const write = (value: number) => onEdit({ kind: 'lock', ...on, position, value })
    let control: React.ReactNode
    if (spec.widget === 'toggle' || spec.widget === 'selector') {
      const options = (spec.options
        ?? Array.from({ length: spec.max - spec.min + 1 }, (_, i) => ({ value: spec.min + i, label: formatSpecValue(spec.min + i, spec) })))
        .map((o) => ({ value: String(o.value), label: o.label }))
      control = (
        <ListValue
          label={`${item.label} value`} options={options} mixedText={item.text} editable disabled={busy}
          values={bytes.map((b) => (b === null ? '' : String(b)))} onPick={(v) => write(Number(v))}
        />
      )
    } else if (item.label === SLICE) {
      // A slice is stored as its index times two, whatever the slice count (device-verified)
      control = (
        <DragValue
          label={item.label} text={item.text} value={Math.floor(start / 2)} min={0} max={(track.slice_count ?? 64) - 1}
          format={(n) => String(n + 1)} busy={busy} onCommit={(n) => write(n * 2)}
        />
      )
    } else {
      control = (
        <DragValue
          label={item.label} text={item.text} value={start} min={spec.min} max={spec.max}
          format={(v) => formatSpecValue(v, spec)} busy={busy} onCommit={(v) => write(clampToSpec(v, spec))}
        />
      )
    }
    return (
      <Item key={keyOf(position)} label={item.label} group>
        {control}
        {held && (
          <button
            type="button" className="step-edit-remove" aria-label={`Remove ${item.label} lock`} title="Remove this lock"
            disabled={busy} onClick={() => onEdit({ kind: 'lock', ...on, position, value: null })}
          >×</button>
        )}
      </Item>
    )
  }

  const choice = (label: string, values: string[], options: Option[], onPick: (v: string) => void) => (
    <Item key={keyOf(label)} label={label}>
      <ListValue label={label} values={values} options={options} editable={editable} disabled={busy} onPick={onPick} />
    </Item>
  )

  const trigControls = targets.length > 0 && [
    choice('Condition', targets.map((s) => String(conditionCode(s.trig_condition))), CONDITION_OPTIONS,
      (v) => onEdit({ kind: 'condition', ...on, condition: Number(v) })),
    choice('Trig count', targets.map((s) => String(s.trig_repeats + 1)), COUNT_OPTIONS,
      (v) => onEdit({ kind: 'trig_count', ...on, count: Number(v) })),
    choice('Micro-timing', targets.map((s) => String(microOffset(s.micro_timing))), MICRO_OPTIONS,
      (v) => onEdit({ kind: 'micro_timing', ...on, offset: Number(v) })),
    slots && choice('Sample lock',
      targets.map((s) => (s.sample_slot === null ? DEFAULT_SLOT : String(s.sample_slot))),
      slots.map((o) => ({ value: o.value === null ? DEFAULT_SLOT : String(o.value), label: o.label })),
      (v) => onEdit({ kind: 'sample_lock', ...on, slot: v === DEFAULT_SLOT ? null : Number(v) })),
  ]

  return (
    <div className="param-grid">
      {groups.map((group) => (
        <div className="param-group" key={group.page}>
          <span className="param-group-heading">
            {group.page}
            <AddLock
              label={`Add ${group.page} lock`} text="+" byPage={false} disabled={busy}
              onPick={(l) => onEdit(addEdit(track, targets, l))} locks={addable.filter((l) => l.page === group.page)}
            />
          </span>
          <div className="param-grid">
            {group.items
              .filter((item) => !(trigControls && group.page === 'TRIG' && CONTROLLED.has(item.label)))
              .map((item) => (item.position === undefined ? textItem(item) : lockItem(item)))}
            {group.page === 'TRIG' && trigControls}
          </div>
        </div>
      ))}
      {editable && targets.length === 0 && <p className="step-edit-hint">Place a trig with a trig brush to edit this step</p>}
    </div>
  )
}
