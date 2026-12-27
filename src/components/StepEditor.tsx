import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'
import { clampToSpec, formatSpecValue, noteName } from '../utils/partFieldSpecs'
import type { PatternEdit } from '../utils/patternSettings'
import { REC_SOURCES, SLICE, lockByte, recDetailItems, stepDetailGroups, type DetailItem } from '../utils/stepDetails'
import {
  CONDITIONS, MICRO_OFFSETS, WAITS_ON_DEVICE, addableLocks, conditionCode, editTargets, isReadOnly,
  microLabel, microOffset, sampleLockOptions, waitsOnDevice,
} from '../utils/stepEdits'
import { SOURCE_NAMES } from '../utils/trigBrushes'
import { PickerButton, PickerModal, type PickerOption } from './PickerModal'
import { SlotPickerModal } from './SlotPickerModal'

// The step details panel: the selected trigs' data grouped by page, the same in View and
// Edit mode. In Edit mode a value that can be written is edited where it stands: its text
// stays, it opens a picker or it is dragged, so nothing moves when the mode changes.

/** TRIG items the four lists below stand for */
const CONTROLLED = new Set(['Condition', 'Repeats', 'Micro-timing', 'Sample Slot'])
const MIXED = 'mixed'

type Option = PickerOption<string>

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

/** The selected steps, as a picker's subtitle */
const stepsText = (targets: TrigStep[]) =>
  `${targets.length === 1 ? 'Step' : 'Steps'} ${targets.map((s) => s.step + 1).join(', ')}`

/**
 * A list's value over the targets: its option's label (a stored value with no option as
 * itself), or "mixed" with the values it holds. In Edit mode it opens its picker.
 */
function ListValue({ label, title, icon, columns, subtitle, values, options, mixedText, editable, disabled, onPick, onOpen }: {
  label: string
  /** The picker's title, when not the label */
  title?: string
  /** The picker's title icon */
  icon: string
  /** The picker's cards a line */
  columns?: number
  subtitle: string
  values: string[]
  options: Option[]
  /** Overrides "mixed: a, b" where the caller knows better (a lock some steps lack) */
  mixedText?: string
  editable: boolean
  disabled: boolean
  onPick: (value: string) => void
  /** Opens a picker of the caller's own instead (the sample lock's slot picker) */
  onOpen?: () => void
}) {
  const name = (v: string) => options.find((o) => o.value === v)?.label ?? v
  const same = values.every((v) => v === values[0])
  const text = same ? name(values[0]) : mixedText ?? `${MIXED}: ${[...new Set(values.map(name))].join(', ')}`
  // A long value (a sample's name) is cut short: the hover shows all of it
  if (!editable) return <span className="step-edit-text step-edit-list" title={text}>{text}</span>
  if (onOpen) {
    return (
      <button
        type="button" className="step-edit-text step-edit-list setting-editable" title={text} aria-label={label} aria-haspopup="dialog"
        disabled={disabled} onClick={onOpen}
      >{text}</button>
    )
  }
  return (
    <PickerButton
      label={label} title={title} icon={icon} columns={columns} tooltip={text} subtitle={subtitle}
      className="step-edit-text step-edit-list setting-editable"
      options={options} value={same ? values[0] : null} disabled={disabled} onPick={onPick}
    >{text}</PickerButton>
  )
}

/**
 * A value dragged up or down, or moved with the arrow keys, and written once: on release,
 * or a moment after the last key. The new value shows until the write settles, then the
 * bank's value again: the new one after the reload, the old one when the write failed.
 * With a `picker`, a click or Enter opens it too.
 */
function DragValue({ label, text, value, min, max, format, busy, onCommit, picker }: {
  label: string
  /** What shows while nothing is dragged */
  text: string
  value: number
  min: number
  max: number
  format: (value: number) => string
  busy: boolean
  onCommit: (value: number) => void
  /** Its values as cards; `value` is null when the steps do not all hold the same */
  picker?: { subtitle: string; options: PickerOption<number>[]; value: number | null }
}) {
  const [open, setOpen] = useState(false)
  /** The press became a drag: the click that ends it opens nothing */
  const dragged = useRef(false)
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
    if (picker && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      setOpen(true)
      return
    }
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
  return (<>
    <span
      className="step-edit-text step-edit-drag setting-editable" role="slider" tabIndex={busy ? -1 : 0} aria-label={label}
      aria-haspopup={picker && 'dialog'} title={picker && 'Click to pick a value, or drag up and down'}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={drag ?? value} aria-valuetext={drag === null ? text : format(drag)}
      aria-disabled={busy}
      onPointerDown={(e) => {
        if (busy || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        startRef.current = { y: e.clientY, v: value }
        dragged.current = false
      }}
      onPointerMove={(e) => {
        const s = startRef.current
        if (!s) return
        // A hand is never quite still in a click: the drag counts from 3 px on
        if (picker && !dragged.current) {
          if (Math.abs(s.y - e.clientY) < 3) return
          s.y = e.clientY
        }
        dragged.current = true
        setDrag(clamp(s.v + ((s.y - e.clientY) * (max - min)) / 100))
      }}
      onPointerUp={() => {
        if (!startRef.current) return
        startRef.current = null
        if (dragged.current) commit()
      }}
      onClick={() => { if (picker && !busy && !dragged.current) setOpen(true) }}
      onKeyDown={onKeyDown}
    >
      {drag === null ? text : format(drag)}
    </span>
    {open && picker && (
      <PickerModal
        title={label} icon="fa-music" columns={12} {...picker}
        onPick={(v) => { setDrag(v); onCommit(v) }} onClose={() => setOpen(false)}
      />
    )}
  </>)
}

const Item = ({ label, title, group, children }: { label: string; title?: string; group?: boolean; children: React.ReactNode }) => (
  <div className="param-item" title={title} role={group ? 'group' : undefined} aria-label={group ? label : undefined}>
    <span>{label}:</span> {children}
  </div>
)

/** The selected steps holding a recorder trig: they need no other trig to be edited */
const recTargets = (steps: TrigStep[], length: number) => steps.filter((s) => s.step < length && s.recorder)

/**
 * What the steps' recorder trigs record from: a switch a source, written on its own as
 * with [TRIG] + [REC1-3] on the device, so steps that differ keep the others. A source
 * that is a step's only one cannot go off.
 */
export function RecSources({ steps, track, length, busy, onEdit }: Omit<StepProps, 'showRec'>) {
  const targets = recTargets(steps, length)
  return (
    <Item label={REC_SOURCES} group>
      <span className="step-edit-text step-edit-sources setting-editable">
        {SOURCE_NAMES.map((name, source) => {
          const having = targets.filter((s) => s.recorder_sources?.includes(name))
          const all = having.length === targets.length
          const only = all && targets.some((s) => s.recorder_sources?.length === 1)
          return (
            <button
              key={name} type="button" aria-pressed={all ? true : having.length ? 'mixed' : false} disabled={busy || only}
              title={only ? `${name}: a recorder trig keeps at least one source`
                : `${name}: ${all ? 'recorded, click to stop' : `${having.length ? 'recorded by some steps' : 'not recorded'}, click to record it`}`}
              onClick={() => onEdit({ kind: 'rec_source', track: track.track_id, steps: targets.map((s) => s.step), source, on: !all })}
            >{name}</button>
          )
        })}
      </span>
    </Item>
  )
}

const CONDITION_OPTIONS = CONDITIONS.map((label, code) => ({
  value: String(code), label, group: label.endsWith('%') ? 'Probability' : label.includes(':') ? 'A:B' : undefined,
}))
const COUNT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `${n}x` }))
const MICRO_OPTIONS = MICRO_OFFSETS.map((m) => ({ value: String(m), label: microLabel(m) }))
const DEFAULT_SLOT = 'default'

/** NOTE, NOT2, NOT3, NOT4 in a MIDI track's lock record */
const NOTES = [0, 3, 4, 5]
/** 12 a line: NOTE has an octave on each, C to B */
const NOTE_OPTIONS = Array.from({ length: 128 }, (_, value) => ({ value, label: noteName(value) }))
/** NOT2-NOT4: semitones from NOTE, stored from 64; at 0 the extra note is gone (manual, 15.4.1) */
const OFFSET_OPTIONS = [
  { value: 64, label: '0', group: 'No extra note' },
  ...Array.from({ length: 63 }, (_, i) => ({ value: 65 + i, label: String(i + 1), group: 'Above NOTE' })),
  ...Array.from({ length: 64 }, (_, i) => ({ value: 63 - i, label: String(-1 - i), group: 'Below NOTE' })),
]

/**
 * The header's "Add P-Lock" (Edit mode): every parameter the targets do not all lock yet,
 * under its page, added at the part's value on every target.
 */
export function StepAddLock({ steps, track, length, busy, onEdit }: StepProps) {
  const targets = editTargets(steps, length)
  const locks = addableLocks(targets, track)
  if (!targets.length || !locks.length) return null
  return (
    <PickerButton
      label="Add P-Lock" icon="fa-lock" subtitle={stepsText(targets)} className="step-add-plock" disabled={busy}
      options={locks.map((l) => ({ value: String(l.position), label: l.label, group: l.page }))} value={null}
      onPick={(v) => {
        const l = locks.find((l) => String(l.position) === v)!
        onEdit({ kind: 'lock', track: track.track_id, steps: targets.map((s) => s.step), position: l.position, value: l.value })
      }}
    ><i className="fas fa-plus" aria-hidden="true"></i> Add P-Lock</PickerButton>
  )
}

export function StepEditor({ steps, track, length, showRec, sampleSlots, projectPath, editable, busy, onEdit }: StepProps & {
  sampleSlots: SampleSlots
  /** Where the slots' samples are played from in the slot picker */
  projectPath: string
  editable: boolean
}) {
  const [slotPicker, setSlotPicker] = useState(false)
  const targets = editTargets(steps, length)
  const groups = stepDetailGroups(steps, track, { showRec, length })
  const recs = recTargets(steps, length)
  const recSources = editable && showRec && recs.length > 0
    && <RecSources key={REC_SOURCES} steps={steps} track={track} length={length} busy={busy} onEdit={onEdit} />
  // Several steps holding nothing but recorder trigs have no group of their own
  if (showRec && recs.length && !groups.length) groups.push({ page: 'TRIG', items: recDetailItems(recs, length) })
  const on = { track: track.track_id, steps: targets.map((s) => s.step) }
  // A new selection starts every value afresh
  const keyOf = (k: string | number) => `${on.steps.join(',')}:${k}`
  const slots = sampleLockOptions(track, sampleSlots)
  const midi = track.track_type === 'MIDI'
  const subtitle = stepsText(targets)

  const textItem = (item: DetailItem, title?: string) => (
    <Item key={keyOf(item.position ?? item.label)} label={item.label} title={title}>
      {item.label === REC_SOURCES
        // One line, as its switches are in Edit mode
        ? <span className="step-edit-text step-edit-list step-edit-sources-text" title={item.text}>{item.text}</span>
        : <span className="step-edit-text">{item.text}</span>}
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
          label={`${item.label} value`} title={item.label} icon="fa-sliders" subtitle={subtitle} options={options} mixedText={item.text} editable disabled={busy}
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
          picker={midi && NOTES.includes(position)
            ? { subtitle, options: position ? OFFSET_OPTIONS : NOTE_OPTIONS, value: bytes.every((b) => b === bytes[0]) ? bytes[0] : null }
            : undefined}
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

  const choice = (label: string, icon: string, values: string[], options: Option[], onPick: (v: string) => void,
    more?: { onOpen?: () => void; columns?: number }) => (
    <Item key={keyOf(label)} label={label}>
      <ListValue
        label={label} icon={icon} subtitle={subtitle} values={values} options={options} editable={editable} disabled={busy}
        onPick={onPick} {...more}
      />
    </Item>
  )
  const locked = targets.map((s) => s.sample_slot)
  const sameLock = locked.every((v) => v === locked[0]) ? locked[0] : undefined

  const trigControls = targets.length > 0 && [
    choice('Condition', 'fa-code-branch', targets.map((s) => String(conditionCode(s.trig_condition))), CONDITION_OPTIONS,
      (v) => onEdit({ kind: 'condition', ...on, condition: Number(v) })),
    // 8 counts: two even lines
    choice('Trig count', 'fa-repeat', targets.map((s) => String(s.trig_repeats + 1)), COUNT_OPTIONS,
      (v) => onEdit({ kind: 'trig_count', ...on, count: Number(v) }), { columns: 4 }),
    choice('Micro-timing', 'fa-stopwatch', targets.map((s) => String(microOffset(s.micro_timing))), MICRO_OPTIONS,
      (v) => onEdit({ kind: 'micro_timing', ...on, offset: Number(v) })),
    slots && choice('Sample lock', 'fa-list',
      targets.map((s) => (s.sample_slot === null ? DEFAULT_SLOT : String(s.sample_slot))),
      slots.map((o) => ({ value: o.value === null ? DEFAULT_SLOT : String(o.value), label: o.label })),
      () => {}, { onOpen: () => setSlotPicker(true) }),
  ]

  if (!groups.length) {
    const one = steps.filter((s) => s.step < length).length === 1
    // The Trigs view can leave a recorder trig out
    return <p>{recs.length ? `Only ${one ? 'a recorder trig' : 'recorder trigs'}` : `No trig${one ? '' : 's'}`} on {one ? 'this step' : 'these steps'}</p>
  }

  return (
    <div className="param-grid">
      {groups.map((group) => (
        <div className="param-group" key={group.page}>
          <span className="param-group-heading">{group.page}</span>
          <div className="param-grid">
            {group.items
              .filter((item) => !(trigControls && group.page === 'TRIG' && CONTROLLED.has(item.label)))
              .map((item) => (item.position !== undefined ? lockItem(item)
                : item.label === REC_SOURCES && recSources ? recSources : textItem(item)))}
            {group.page === 'TRIG' && !group.items.some((item) => item.label === REC_SOURCES) && recSources}
            {group.page === 'TRIG' && trigControls}
          </div>
        </div>
      ))}
      {/* The Parts editor's slot picker, so a sample is heard before it is locked; in the
          page's body, clear of the panel's clipping */}
      {slotPicker && slots && targets.length > 0 && createPortal(
        <SlotPickerModal
          pool={track.machine_type === 'Static' ? 'Static' : 'Flex'}
          slots={track.machine_type === 'Static' ? sampleSlots.static_slots : sampleSlots.flex_slots}
          currentSlotId={sameLock ? sameLock - 1 : null} projectPath={projectPath}
          trackLabel={`T${track.track_id + 1}`} partLabel={subtitle}
          onPick={(id) => onEdit({ kind: 'sample_lock', ...on, slot: id + 1 })}
          // Already TRK DEFAULT on every step: no change, nothing written
          onDefault={() => { if (sameLock !== null) onEdit({ kind: 'sample_lock', ...on, slot: null }) }}
          onClose={() => setSlotPicker(false)}
        />,
        document.body,
      )}
    </div>
  )
}
