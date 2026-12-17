import { useEffect, useRef, useState } from 'react'
import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'
import { clampToSpec, formatSpecValue, type FieldSpec } from '../utils/partFieldSpecs'
import type { PatternEdit } from '../utils/patternSettings'
import { lockByte, stepDetailGroups, type DetailItem, type DetailPage } from '../utils/stepDetails'
import {
  CONDITIONS, MICRO_OFFSETS, WAITS_ON_DEVICE, addableLocks, conditionCode, editTargets, isReadOnly,
  microLabel, microOffset, sampleLockOptions, type AddableLock,
} from '../utils/stepEdits'
import { RotaryKnob } from './RotaryKnob'

// The step details panel in Edit mode: the selected trigs' data, grouped by page as in
// View mode, with controls where a value can be written (piece (c) phase 2).

/** TRIG items that become the four controls below */
const CONTROLLED = new Set(['Condition', 'Repeats', 'Micro-timing', 'Sample Slot'])
const MIXED = 'mixed'

/**
 * A list's value over the targets and its options: the shared value, or "mixed" until a
 * pick. A stored value with no option of its own (a sample lock past slot 128, say) is
 * shown as itself, not as the first option, so picking that option still writes.
 */
function listOptions(values: string[], options: { value: string; label: string }[]) {
  const same = values.every((v) => v === values[0])
  const stray = same && !options.some((o) => o.value === values[0])
  return {
    value: same ? values[0] : MIXED,
    children: (
      <>
        {!same && <option value={MIXED} disabled>{MIXED}</option>}
        {stray && <option value={values[0]} disabled>{values[0]}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </>
    ),
  }
}

/** One list over the targets */
function Choice({ label, values, options, disabled, onPick }: {
  label: string
  values: string[]
  options: { value: string; label: string }[]
  disabled: boolean
  onPick: (value: string) => void
}) {
  return (
    <div className="param-item step-edit-choice">
      <span>{label}:</span>{' '}
      <select aria-label={label} disabled={disabled} onChange={(e) => onPick(e.target.value)} {...listOptions(values, options)} />
    </div>
  )
}

const TextItem = ({ item, title }: { item: DetailItem; title?: string }) => (
  <div className="param-item" title={title}><span>{item.label}:</span> {item.text}</div>
)

/**
 * A knob that writes once, on release (a drag is one edit). The dragged value stays on show
 * until the write settles, then the bank's value shows again: the new one after the
 * reload, the old one when the write failed.
 */
function LockKnob({ spec, value, busy, onCommit }: {
  spec: FieldSpec
  value: number
  busy: boolean
  onCommit: (value: number) => void
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const wasBusy = useRef(busy)
  useEffect(() => {
    if (wasBusy.current && !busy) setDrag(null)
    wasBusy.current = busy
  }, [busy])
  const shown = drag ?? value
  return (
    <>
      <RotaryKnob
        value={shown} min={spec.min} max={spec.max} center={spec.center} size={30} disabled={busy}
        onChange={(v) => setDrag(clampToSpec(v, spec))}
        onChangeEnd={(v) => onCommit(clampToSpec(v, spec))}
      />
      <span className="step-edit-value">{formatSpecValue(shown, spec)}</span>
    </>
  )
}

/** A "+ lock" list: the parameters it can still lock, under their pages when several */
function AddLock({ label, locks, byPage, disabled, onPick }: {
  label: string
  locks: AddableLock[]
  byPage: boolean
  disabled: boolean
  onPick: (lock: AddableLock) => void
}) {
  if (!locks.length) return null
  const option = (l: AddableLock) => <option key={l.position} value={l.position}>{l.label}</option>
  const pages = [...new Set(locks.map((l) => l.page))]
  return (
    <select
      className="step-edit-add" aria-label={label} value="" disabled={disabled}
      onChange={(e) => onPick(locks.find((l) => l.position === Number(e.target.value))!)}
    >
      <option value="" disabled>+ lock</option>
      {byPage
        ? pages.map((p) => <optgroup key={p} label={p}>{locks.filter((l) => l.page === p).map(option)}</optgroup>)
        : locks.map(option)}
    </select>
  )
}

const CONDITION_OPTIONS = CONDITIONS.map((label, code) => ({ value: String(code), label }))
const COUNT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `${n}x` }))
const MICRO_OPTIONS = MICRO_OFFSETS.map((m) => ({ value: String(m), label: microLabel(m) }))
const DEFAULT_SLOT = 'default'

export function StepEditor({ steps, track, length, showRec, sampleSlots, busy, onEdit }: {
  /** The track's selected steps */
  steps: TrigStep[]
  track: TrackInfo
  length: number
  showRec: boolean
  sampleSlots: SampleSlots
  /** A write on one of these steps is still landing */
  busy: boolean
  onEdit: (edit: PatternEdit) => void
}) {
  const targets = editTargets(steps, length)
  const groups = stepDetailGroups(steps, track, { showRec, length, edit: true })
  const on = { track: track.track_id, steps: targets.map((s) => s.step) }
  const slots = sampleLockOptions(track, sampleSlots)
  const midi = track.track_type === 'MIDI'
  const addable = targets.length ? addableLocks(targets, track) : []
  const shownPages = new Set<DetailPage>(groups.map((g) => g.page))
  const addLock = (l: AddableLock) => onEdit({ kind: 'lock', ...on, position: l.position, value: l.value })

  /** A lock's control: a knob or a list, from the Parts editor's spec, and a remove button */
  const lockItem = (item: DetailItem, key: number) => {
    const position = item.position!
    const spec = item.spec ?? null
    if (!targets.length || !spec || isReadOnly(track, position, spec)) {
      return <TextItem key={key} item={item} title={targets.length ? WAITS_ON_DEVICE : undefined} />
    }
    const bytes = targets.map((s) => lockByte(s, position, midi))
    const start = bytes[0] ?? track.part_values[position]
    const write = (value: number) => onEdit({ kind: 'lock', ...on, position, value })
    const list = spec.widget === 'toggle' || spec.widget === 'selector'
    const choices = (spec.options
      ?? Array.from({ length: spec.max - spec.min + 1 }, (_, i) => ({ value: spec.min + i, label: formatSpecValue(spec.min + i, spec) })))
      .map((o) => ({ value: String(o.value), label: o.label }))
    return (
      <div className="param-item step-edit-lock" role="group" aria-label={item.label} key={key}>
        <span>{item.label}:</span>
        {list ? (
          <select
            aria-label={`${item.label} value`} disabled={busy} onChange={(e) => write(Number(e.target.value))}
            {...listOptions(bytes.every((b) => b === bytes[0]) ? [String(start)] : bytes.map(String), choices)}
          />
        ) : (
          <LockKnob spec={spec} value={start} busy={busy} onCommit={write} />
        )}
        <button
          type="button" className="step-edit-remove" aria-label={`Remove ${item.label} lock`} title="Remove this lock"
          disabled={busy} onClick={() => onEdit({ kind: 'lock', ...on, position, value: null })}
        >×</button>
      </div>
    )
  }

  const trigControls = targets.length > 0 && (
    <>
      <Choice
        label="Condition" options={CONDITION_OPTIONS} disabled={busy}
        values={targets.map((s) => String(conditionCode(s.trig_condition)))}
        onPick={(v) => onEdit({ kind: 'condition', ...on, condition: Number(v) })}
      />
      <Choice
        label="Trig count" options={COUNT_OPTIONS} disabled={busy}
        values={targets.map((s) => String(s.trig_repeats + 1))}
        onPick={(v) => onEdit({ kind: 'trig_count', ...on, count: Number(v) })}
      />
      <Choice
        label="Micro-timing" options={MICRO_OPTIONS} disabled={busy}
        values={targets.map((s) => String(microOffset(s.micro_timing)))}
        onPick={(v) => onEdit({ kind: 'micro_timing', ...on, offset: Number(v) })}
      />
      {slots && (
        <Choice
          label="Sample lock" disabled={busy}
          options={slots.map((o) => ({ value: o.value === null ? DEFAULT_SLOT : String(o.value), label: o.label }))}
          values={targets.map((s) => (s.sample_slot === null ? DEFAULT_SLOT : String(s.sample_slot)))}
          onPick={(v) => onEdit({ kind: 'sample_lock', ...on, slot: v === DEFAULT_SLOT ? null : Number(v) })}
        />
      )}
    </>
  )

  return (
    <div className="param-grid">
      {groups.map((group) => (
        <div className="param-group" key={group.page}>
          <span className="param-group-heading">
            {group.page}
            <AddLock
              label={`Add ${group.page} lock`} byPage={false} disabled={busy} onPick={addLock}
              locks={addable.filter((l) => l.page === group.page)}
            />
          </span>
          <div className="param-grid">
            {group.items
              .filter((item) => !(trigControls && group.page === 'TRIG' && CONTROLLED.has(item.label)))
              .map((item, i) => (item.position === undefined ? <TextItem key={i} item={item} /> : lockItem(item, i)))}
            {group.page === 'TRIG' && trigControls}
          </div>
        </div>
      ))}
      {targets.length === 0 && <p className="step-edit-hint">Place a trig with a trig brush to edit this step</p>}
      <div className="step-edit-add-row">
        <AddLock
          label="Add a lock" byPage disabled={busy} onPick={addLock}
          locks={addable.filter((l) => !shownPages.has(l.page))}
        />
      </div>
    </div>
  )
}
