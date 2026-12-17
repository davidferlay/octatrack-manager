import type { TrackInfo, TrigStep } from '../context/ProjectsContext'
import {
  AMP_PARAM_FIELDS, LFO_PARAM_FIELDS, SCENE_XVOL_SPEC, fieldSpec, formatSpecValue,
  machineParamFields, machineParamLabels, noteName, type FieldSpec,
} from './partFieldSpecs'
import { getFxMainLabels } from './fxLabels'
import { mainKind } from './trigBrushes'

// What the step details panel shows for the selected steps of one track: the step's
// data grouped under the device's page names, several steps summed up item by item.

export type DetailPage = 'TRIG' | 'SRC' | 'AMP' | 'LFO' | 'FX1' | 'FX2' | 'NOTE' | 'ARP' | 'CTRL1' | 'CTRL2'
export interface DetailItem { label: string; text: string }
export interface DetailGroup { page: DetailPage; items: DetailItem[] }

/** One step's value for an item: absent, or its text (and its byte, where values have an order) */
type Value = { raw?: number; text: string } | null
interface Field { page: DetailPage; label: string; read: (step: TrigStep) => Value }

/**
 * All notes for a step, the MIDI default note included when it applies. `step.notes`
 * already holds NOTE and NOT2-NOT4 as the reader resolved them.
 */
export function getStepNotes(step: TrigStep, track: TrackInfo): number[] {
  const allNotes = [...step.notes]
  if (track.track_type === 'MIDI' && track.default_note !== null) {
    const noteIsLocked = step.midi_plocks?.midi?.note !== null && step.midi_plocks?.midi?.note !== undefined
    const hasAdditionalNotes = step.midi_plocks?.midi?.not2 !== null ||
      step.midi_plocks?.midi?.not3 !== null ||
      step.midi_plocks?.midi?.not4 !== null
    // The default note plays on a trig with no note, or under extra notes when NOTE itself is not locked
    if ((allNotes.length === 0 && step.trigger) || (hasAdditionalNotes && !noteIsLocked)) {
      allNotes.unshift(track.default_note)
    }
  }
  return allNotes
}

/** Whether a note of the step is the track's default rather than a lock */
function isDefaultNote(step: TrigStep, track: TrackInfo, note: number): boolean {
  const m = step.midi_plocks?.midi
  return track.default_note === note && m?.note !== note && m?.not2 !== note && m?.not3 !== note && m?.not4 !== note
}

const yes = (on: boolean): Value => (on ? { text: 'Yes' } : null)

/** A locked byte through its spec, or as the number where the field has none */
function locked(raw: number | null | undefined, spec: FieldSpec | null): Value {
  if (raw == null) return null
  return { raw, text: spec ? formatSpecValue(raw, spec) : String(raw) }
}

/** Six positions of one page, a position with no label left out */
function pageFields(
  page: DetailPage,
  labels: readonly (string | null)[],
  specs: readonly (FieldSpec | null)[],
  read: (step: TrigStep) => readonly (number | null | undefined)[] | undefined,
): Field[] {
  return labels.flatMap((label, i) =>
    label ? [{ page, label, read: (s: TrigStep) => locked(read(s)?.[i], specs[i]) }] : [])
}

function trigFields(track: TrackInfo, showRec: boolean): Field[] {
  const audio = track.track_type !== 'MIDI'
  return [
    {
      page: 'TRIG', label: 'Trig Type',
      read: (s) => {
        const types = [s.trigger && 'Trigger', s.trigless && 'Trigless', s.plock && 'Trigless Lock'].filter(Boolean)
        return types.length ? { text: types.join(', ') } : null
      },
    },
    { page: 'TRIG', label: 'One-Shot', read: (s) => yes(s.oneshot) },
    ...(showRec ? [
      { page: 'TRIG', label: 'Recorder Trig', read: (s) => recorderValue(s) },
      { page: 'TRIG', label: 'Rec Sources', read: (s) => (s.recorder_sources?.length ? { text: s.recorder_sources.join(', ') } : null) },
    ] satisfies Field[] : []),
    { page: 'TRIG', label: 'Swing', read: (s) => yes(s.swing) },
    { page: 'TRIG', label: 'Slide', read: (s) => yes(s.slide) },
    { page: 'TRIG', label: 'Condition', read: (s) => (s.trig_condition ? { text: s.trig_condition } : null) },
    { page: 'TRIG', label: 'Repeats', read: (s) => (s.trig_repeats > 0 ? { raw: s.trig_repeats, text: `${s.trig_repeats + 1}x` } : null) },
    { page: 'TRIG', label: 'Micro-timing', read: (s) => (s.micro_timing ? { text: s.micro_timing } : null) },
    ...(audio ? [{
      page: 'TRIG', label: 'Sample Slot',
      // A sample lock overrides the slot; otherwise a sample trig plays the part's slot
      read: (s: TrigStep) => {
        const slot = s.sample_slot ?? (s.trigger ? track.assigned_sample_slot : null)
        return slot == null ? null : { raw: slot, text: String(slot) }
      },
    }] satisfies Field[] : []),
  ]
}

function recorderValue(s: TrigStep): Value {
  return s.recorder ? { text: s.recorder_oneshot ? 'Yes (One-Shot)' : 'Yes' } : null
}

const AMP_LABELS = ['ATK (Attack)', 'HOLD (Hold)', 'REL (Release)', 'VOL (Volume)', 'BAL (Balance)', 'XVOL (Crossfader volume)']
const LFO_LABELS = ['LFO1 Speed', 'LFO2 Speed', 'LFO3 Speed', 'LFO1 Depth', 'LFO2 Depth', 'LFO3 Depth']
const ARP_NAMES = ['tran', 'leg', 'mode', 'spd', 'rnge', 'nlen']
const CTRL1_NAMES = ['pb', 'at', 'cc1', 'cc2', 'cc3', 'cc4']
const CTRL2_NAMES = ['cc5', 'cc6', 'cc7', 'cc8', 'cc9', 'cc10']
const LFO_SPECS = LFO_PARAM_FIELDS.map((f) => fieldSpec(f))
// The Parts editor reads MIDI LFOs under their own keys
const MIDI_LFO_SPECS = LFO_PARAM_FIELDS.map((f) => fieldSpec(`midi_lfos.${f}`))

function audioFields(track: TrackInfo, held: TrigStep[]): Field[] {
  const machine = track.machine_type ?? undefined
  const labels = machineParamLabels(machine)
  const fields = machineParamFields(machine)
  // STRT selects a slice when the machine slices its sample and no step locks another
  // sample, whose slices are not known here: slice = value / 2 + 1
  const sliced = track.slice_count != null && held.every((s) => s.sample_slot === null)
  const src: Field[] = labels.flatMap((label, i) => {
    if (!label) return []
    const spec = fields[i] ? fieldSpec(fields[i]!, machine) : null
    const slice = sliced && label.startsWith('STRT')
    return [{
      page: 'SRC' as const,
      label: slice ? 'STRT (Slice)' : label,
      read: (s: TrigStep) => {
        const m = s.audio_plocks?.machine
        const raw = m ? [m.param1, m.param2, m.param3, m.param4, m.param5, m.param6][i] : null
        if (raw == null) return null
        return slice ? { raw, text: String(Math.floor(raw / 2) + 1) } : locked(raw, spec)
      },
    }]
  })
  const fxTypes = { fx1Type: track.fx1_type ?? undefined, fx2Type: track.fx2_type ?? undefined }
  const fx = (slot: 'fx1' | 'fx2', type: number | null | undefined): Field[] =>
    pageFields(slot === 'fx1' ? 'FX1' : 'FX2', getFxMainLabels(type ?? -1).map((l) => l || null),
      [1, 2, 3, 4, 5, 6].map((n) => fieldSpec(`${slot}_param${n}`, undefined, fxTypes)), (s) => s.audio_plocks?.[slot])
  return [
    ...src,
    ...pageFields('AMP', AMP_LABELS, AMP_PARAM_FIELDS.map((f) => (f === 'xvol' ? SCENE_XVOL_SPEC : fieldSpec(f))), (s) => {
      const a = s.audio_plocks?.amp
      return a ? [a.atk, a.hold, a.rel, a.vol, a.bal, a.xvol] : undefined
    }),
    ...pageFields('LFO', LFO_LABELS, LFO_SPECS, (s) => lfoBytes(s.audio_plocks?.lfo)),
    ...fx('fx1', track.fx1_type),
    ...fx('fx2', track.fx2_type),
  ]
}

function lfoBytes(l: { spd1: number | null; spd2: number | null; spd3: number | null; dep1: number | null; dep2: number | null; dep3: number | null } | undefined) {
  return l ? [l.spd1, l.spd2, l.spd3, l.dep1, l.dep2, l.dep3] : undefined
}

function midiFields(track: TrackInfo, held: TrigStep[]): Field[] {
  const noteCount = Math.max(0, ...held.map((s) => getStepNotes(s, track).length))
  const notes: Field[] = Array.from({ length: noteCount }, (_, i) => ({
    page: 'NOTE' as const,
    label: `NOTE ${i + 1}`,
    read: (s: TrigStep) => {
      const note = getStepNotes(s, track)[i]
      if (note === undefined) return null
      return { text: `${noteName(note)}${isDefaultNote(s, track, note) ? ' (default)' : ''}` }
    },
  }))
  return [
    ...notes,
    { page: 'NOTE', label: 'VEL (Velocity)', read: (s) => locked(s.velocity, fieldSpec('midi_notes.vel')) },
    { page: 'NOTE', label: 'LEN (Length)', read: (s) => locked(s.midi_plocks?.midi?.len, fieldSpec('midi_notes.len')) },
    ...pageFields('ARP', ARP_NAMES.map((n) => n.toUpperCase()), ARP_NAMES.map((n) => fieldSpec(`midi_arps.${n}`)), (s) => s.midi_plocks?.arp),
    ...pageFields('LFO', LFO_LABELS, MIDI_LFO_SPECS, (s) => lfoBytes(s.midi_plocks?.lfo)),
    ...pageFields('CTRL1', CTRL1_NAMES.map((n) => n.toUpperCase()), CTRL1_NAMES.map((n) => fieldSpec(`midi_ctrl1s.${n}`)), (s) => s.midi_plocks?.ctrl1),
    ...pageFields('CTRL2', CTRL2_NAMES.map((n) => n.toUpperCase()), CTRL2_NAMES.map((n) => fieldSpec(`midi_ctrl2s.${n}`)), (s) => s.midi_plocks?.ctrl2),
  ]
}

/**
 * One item over several steps: the shared value, or "mixed" with the range (values with
 * an order) or the distinct values, and how many of the steps hold it when not all do.
 */
function summed(label: string, values: Value[]): DetailItem | null {
  const present = values.filter((v): v is NonNullable<Value> => v !== null)
  if (!present.length) return null
  const texts = [...new Set(present.map((v) => v.text))]
  let text: string
  if (texts.length === 1) {
    text = texts[0]
  } else if (present.every((v) => v.raw !== undefined)) {
    const byRaw = [...present].sort((a, b) => a.raw! - b.raw!)
    text = `mixed ${byRaw[0].text} to ${byRaw[byRaw.length - 1].text}`
  } else {
    text = `mixed: ${texts.join(', ')}`
  }
  if (present.length < values.length) text += ` (${present.length} of ${values.length})`
  return { label, text }
}

const inPattern = (steps: TrigStep[], length: number) => steps.filter((s) => s.step < length)
const holdsTrig = (s: TrigStep) => mainKind(s) !== 'none'

/** The steps a summary covers: one step whatever it holds, several only those with a trig */
function summedSteps(steps: TrigStep[], length: number): TrigStep[] {
  const shown = inPattern(steps, length)
  return shown.length === 1 ? shown : shown.filter(holdsTrig)
}

export function stepDetailGroups(steps: TrigStep[], track: TrackInfo, opts: { showRec: boolean; length: number }): DetailGroup[] {
  const held = summedSteps(steps, opts.length)
  if (!held.length) return []
  const fields = [
    ...trigFields(track, opts.showRec),
    ...(track.track_type === 'MIDI' ? midiFields(track, held) : audioFields(track, held)),
  ]
  const groups: DetailGroup[] = []
  for (const f of fields) {
    const item = summed(f.label, held.map(f.read))
    if (!item) continue
    const group = groups.find((g) => g.page === f.page)
    if (group) group.items.push(item)
    else groups.push({ page: f.page, items: [item] })
  }
  return groups
}

export function recDetailItems(steps: TrigStep[], length: number): DetailItem[] {
  const shown = inPattern(steps, length)
  if (!shown.length) return []
  const items = [
    summed('Recorder Trig', shown.map(recorderValue)) ?? { label: 'Recorder Trig', text: 'No' },
    summed('Rec Sources', shown.map((s) => (s.recorder_sources?.length ? { text: s.recorder_sources.join(', ') } : null))),
  ]
  return items.filter((i): i is DetailItem => i !== null)
}

/** 0-based step numbers as the device counts them, runs of three or more folded: "1-4, 9, 13" */
export function stepList(steps: number[]): string {
  const parts: string[] = []
  for (let i = 0; i < steps.length;) {
    let j = i
    while (j + 1 < steps.length && steps[j + 1] === steps[j] + 1) j++
    if (j - i >= 2) parts.push(`${steps[i] + 1}-${steps[j] + 1}`)
    else for (let k = i; k <= j; k++) parts.push(String(steps[k] + 1))
    i = j + 1
  }
  return parts.join(', ')
}

export function detailsHeader(steps: TrigStep[], length: number, rec: boolean): string {
  const shown = inPattern(steps, length)
  if (shown.length === 1) return `Step ${shown[0].step + 1} ${rec ? 'recorder details' : 'details'}`
  const list = stepList(shown.map((s) => s.step))
  return rec ? `Steps ${list} recorder details` : `Steps ${list} (${shown.filter(holdsTrig).length} with a trig)`
}
