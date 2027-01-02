import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'
import { clampToSpec, formatSpecValue } from '../utils/partFieldSpecs'
import type { PatternEdit } from '../utils/patternSettings'
import { REC_SOURCES, SLICE, lockByte, recDetailItems, stepDetailGroups, type DetailItem } from '../utils/stepDetails'
import {
  CONDITIONS, MICRO_OFFSETS, addableLocks, conditionCode, ctrlOff, editTargets, isReadOnly,
  microLabel, microOffset, sampleLockOptions,
} from '../utils/stepEdits'
import { SOURCE_NAMES } from '../utils/trigBrushes'
import { MicroTimingModal } from './MicroTimingModal'
import { NOTE_POSITIONS, NotesModal } from './NotesModal'
import { PickerButton, PickerModal, type PickerOption } from './PickerModal'
import { SlotPickerModal } from './SlotPickerModal'

// The step details panel: the selected trigs' data grouped by page, the same in View and
// Edit mode. In Edit mode a value that can be written is edited where it stands: its text
// stays, it opens a picker or it is dragged, so nothing moves when the mode changes.

/** TRIG items the four lists below stand for */
const CONTROLLED = new Set(['Condition', 'Repeats', 'Micro-timing', 'Sample Slot'])
const MIXED = 'mixed'

type Option = PickerOption<string>

/** The windows of a trig's own values, which the step menu opens too */
export type StepWindow = 'condition' | 'count' | 'micro' | 'slot' | 'notes'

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
function ListValue({ label, title, icon, subtitle, values, options, mixedText, editable, disabled, onPick, onOpen }: {
  label: string
  /** The picker's title, when not the label */
  title?: string
  /** The picker's title icon */
  icon?: string
  subtitle: string
  values: string[]
  options: Option[]
  /** Overrides "mixed: a, b" where the caller knows better (a lock some steps lack) */
  mixedText?: string
  editable: boolean
  disabled: boolean
  onPick: (value: string) => void
  /** Opens a window of the caller's own instead */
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
      label={label} title={title} icon={icon} tooltip={text} subtitle={subtitle}
      className="step-edit-text step-edit-list setting-editable"
      options={options} value={same ? values[0] : null} disabled={disabled} onPick={onPick}
    >{text}</PickerButton>
  )
}

/**
 * A value dragged up or down, or moved with the arrow keys, and written once: on release,
 * or a moment after the last key. The new value shows until the write settles, then the
 * bank's value again: the new one after the reload, the old one when the write failed.
 * With `onOpen`, a click or Enter opens a window of the caller's too.
 */
function DragValue({ label, text, value, min, max, format, busy, onCommit, onOpen }: {
  label: string
  /** What shows while nothing is dragged */
  text: string
  value: number
  min: number
  max: number
  format: (value: number) => string
  busy: boolean
  onCommit: (value: number) => void
  onOpen?: () => void
}) {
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
    if (onOpen && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      onOpen()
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
  return (
    <span
      className="step-edit-text step-edit-drag setting-editable" role="slider" tabIndex={busy ? -1 : 0} aria-label={label}
      aria-haspopup={onOpen && 'dialog'} title={onOpen && 'Drag to move this note alone, click for the notes and chords'}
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
        if (onOpen && !dragged.current) {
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
      onClick={() => { if (!busy && !dragged.current) onOpen?.() }}
      onKeyDown={onKeyDown}
    >
      {drag === null ? text : format(drag)}
    </span>
  )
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

export function StepEditor({ steps, track, length, showRec, sampleSlots, projectPath, editable, busy, open, onOpen, onEdit }: StepProps & {
  sampleSlots: SampleSlots
  /** Where the slots' samples are played from in the slot picker */
  projectPath: string
  editable: boolean
  /** Which of the trig's windows is open: the step menu opens them too */
  open: StepWindow | null
  onOpen: (window: StepWindow | null) => void
}) {
  /** The note the notes window opens on, by position */
  const [notesFrom, setNotesFrom] = useState(0)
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
    const title = ctrlOff(track, position)
      ? `${item.label} is OFF in the Part: the Octatrack reads this lock as OFF until it is switched on there` : undefined
    if (!editable || !targets.length || !spec || isReadOnly(track, position, spec)) return textItem(item, title)
    const bytes = targets.map((s) => lockByte(s, position, midi))
    const held = bytes.some((b) => b !== null)
    const start = bytes.find((b) => b !== null) ?? track.part_values[position]
    // NOTE moves alone here, as each value does; the notes window moves a chord
    const write = (value: number | null) => onEdit(midi && position === 0 ? { kind: 'note', ...on, value } : { kind: 'lock', ...on, position, value })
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
          onOpen={midi && NOTE_POSITIONS.includes(position) ? () => { setNotesFrom(position); onOpen('notes') } : undefined}
        />
      )
    }
    return (
      <Item key={keyOf(position)} label={item.label} title={title} group>
        {control}
        {held && (
          <button
            type="button" className="step-edit-remove" aria-label={`Remove ${item.label} lock`} title="Remove this lock"
            disabled={busy} onClick={() => write(null)}
          >×</button>
        )}
      </Item>
    )
  }

  const choice = (label: string, opens: StepWindow, values: string[], options: Option[]) => (
    <Item key={keyOf(label)} label={label}>
      <ListValue
        label={label} subtitle={subtitle} values={values} options={options} editable={editable} disabled={busy}
        onPick={() => {}} onOpen={() => onOpen(opens)}
      />
    </Item>
  )
  const conditions = targets.map((s) => String(conditionCode(s.trig_condition)))
  const counts = targets.map((s) => String(s.trig_repeats + 1))
  const locked = targets.map((s) => s.sample_slot)
  const sameLock = locked.every((v) => v === locked[0]) ? locked[0] : undefined

  const trigControls = targets.length > 0 && [
    choice('Condition', 'condition', conditions, CONDITION_OPTIONS),
    choice('Trig count', 'count', counts, COUNT_OPTIONS),
    choice('Micro-timing', 'micro', targets.map((s) => String(microOffset(s.micro_timing))), MICRO_OPTIONS),
    slots && choice('Sample lock', 'slot',
      targets.map((s) => (s.sample_slot === null ? DEFAULT_SLOT : String(s.sample_slot))),
      slots.map((o) => ({ value: o.value === null ? DEFAULT_SLOT : String(o.value), label: o.label }))),
  ]
  const shown = editable && targets.length > 0 ? open : null
  const close = () => {
    onOpen(null)
    setNotesFrom(0)
  }
  /** The value a picker lights: none when the steps differ */
  const heldBy = (values: string[]) => (values.every((v) => v === values[0]) ? values[0] : null)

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
      {shown === 'condition' && (
        <PickerModal
          title="Condition" icon="fa-code-branch" subtitle={subtitle} options={CONDITION_OPTIONS} value={heldBy(conditions)} clear="0"
          onPick={(v) => onEdit({ kind: 'condition', ...on, condition: Number(v) })} onClose={close}
        />
      )}
      {shown === 'count' && (
        // 8 counts: two even lines
        <PickerModal
          title="Trig count" icon="fa-repeat" subtitle={subtitle} options={COUNT_OPTIONS} value={heldBy(counts)} clear="1" columns={4}
          onPick={(v) => onEdit({ kind: 'trig_count', ...on, count: Number(v) })} onClose={close}
        />
      )}
      {shown === 'micro' && (
        <MicroTimingModal
          steps={targets} length={length} subtitle={subtitle}
          onApply={(offset) => onEdit({ kind: 'micro_timing', ...on, offset })} onClose={close}
        />
      )}
      {shown === 'notes' && midi && (
        <NotesModal
          steps={targets} track={track} focus={notesFrom}
          onApply={(locks) => onEdit({ kind: 'notes', ...on, locks })} onClose={close}
        />
      )}
      {/* The Parts editor's slot picker, so a sample is heard before it is locked; in the
          page's body, clear of the panel's clipping */}
      {shown === 'slot' && slots && createPortal(
        <SlotPickerModal
          pool={track.machine_type === 'Static' ? 'Static' : 'Flex'}
          slots={track.machine_type === 'Static' ? sampleSlots.static_slots : sampleSlots.flex_slots}
          currentSlotId={sameLock ? sameLock - 1 : null} projectPath={projectPath}
          trackLabel={`T${track.track_id + 1}`} partLabel={subtitle}
          onPick={(id) => onEdit({ kind: 'sample_lock', ...on, slot: id + 1 })}
          // Already TRK DEFAULT on every step: no change, nothing written
          onDefault={() => { if (sameLock !== null) onEdit({ kind: 'sample_lock', ...on, slot: null }) }}
          onClose={close}
        />,
        document.body,
      )}
    </div>
  )
}
