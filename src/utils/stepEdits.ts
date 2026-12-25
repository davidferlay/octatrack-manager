import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'
import type { FieldSpec } from './partFieldSpecs'
import { lockByte, lockSlots, type DetailPage } from './stepDetails'
import { mainKind } from './trigBrushes'

// What Edit mode can change on the selected trigs, and the values it offers (piece (c)
// phase 2; encodings from device round 4, Testing/trig-editing-test/README.md).

const PERCENTS = [1, 2, 4, 6, 9, 13, 19, 25, 33, 41, 50, 59, 67, 75, 81, 87, 91, 94, 96, 98, 99]

/** Index = the stored condition code, named as the reader names it (decode_trig_condition) */
export const CONDITIONS: readonly string[] = [
  'NONE', 'Fill', 'NotFill', 'Pre', 'NotPre', 'Nei', 'NotNei', '1st', 'Not1st',
  ...PERCENTS.map((p) => `${p}%`),
  ...[2, 3, 4, 5, 6, 7, 8].flatMap((b) => Array.from({ length: b }, (_, a) => `${a + 1}:${b}`)),
]

/** Micro-timing offsets in 1/384 of a step, as the device steps through them */
export const MICRO_OFFSETS: readonly number[] = Array.from({ length: 47 }, (_, i) => i - 23)

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** '+1/32', '-23/384', as the reader writes them (parse_micro_timing); '0' for none */
export function microLabel(offset: number): string {
  if (offset === 0) return '0'
  const n = Math.abs(offset)
  const g = gcd(n, 384)
  return `${offset > 0 ? '+' : '-'}${n / g}/${384 / g}`
}

export const conditionCode = (text: string | null): number => (text ? CONDITIONS.indexOf(text) : 0)
export const microOffset = (text: string | null): number =>
  (text ? MICRO_OFFSETS.find((m) => microLabel(m) === text) ?? 0 : 0)

/** The steps an edit goes to: inside the pattern and holding a trig (the device needs one) */
export function editTargets(steps: TrigStep[], length: number): TrigStep[] {
  return steps.filter((s) => s.step < length && mainKind(s) !== 'none')
}

export const WAITS_ON_DEVICE = 'Not editable yet: waits on a device check'

/**
 * Locks shown but not written: no spec; AMP XVOL (scenes only, manual 10.3.2); a Pickup
 * machine's parameters (never locked, manual A.5); MIDI LEN and ARP NLEN (note-length table
 * unknown); CTRL1/CTRL2 (OFF until enabled in the part, where the part keeps that is
 * unknown). The last three wait on a round 4b.
 */
export function isReadOnly(track: TrackInfo, position: number, spec: FieldSpec | null): boolean {
  if (!spec) return true
  if (track.track_type === 'MIDI') return position === 2 || position === 17 || position >= 18
  return position === 17 || (track.machine_type === 'Pickup' && position < 6)
}

/** A read-only lock that waits on a device check (round 4b), as opposed to one the device never sets */
export function waitsOnDevice(track: TrackInfo, position: number): boolean {
  return track.track_type === 'MIDI' && (position === 2 || position >= 17)
}

export interface AddableLock { page: DetailPage; label: string; position: number; value: number }

/** What "Add P-Lock" offers: parameters not locked on every target, each at the linked part's value */
export function addableLocks(targets: TrigStep[], track: TrackInfo): AddableLock[] {
  const midi = track.track_type === 'MIDI'
  return lockSlots(track, targets)
    .filter((l) => !isReadOnly(track, l.position, l.spec))
    .filter((l) => !targets.every((s) => lockByte(s, l.position, midi) !== null))
    .map(({ page, label, position }) => ({ page, label, position, value: track.part_values[position] }))
}

/** The sample lock list: TRK DEFAULT, then the pool of the track's machine; null where it plays no sample */
export function sampleLockOptions(track: TrackInfo, slots: SampleSlots): { value: number | null; label: string }[] | null {
  if (track.track_type === 'MIDI') return null
  const pool = track.machine_type === 'Static' ? slots.static_slots
    : track.machine_type === 'Flex' ? slots.flex_slots : null
  if (!pool) return null
  return [
    { value: null, label: 'TRK DEFAULT' },
    ...pool.filter((s) => s.slot_id >= 1 && s.slot_id <= 128).map((s) => ({
      value: s.slot_id,
      label: s.path ? `${s.slot_id} ${s.path.split(/[\\/]/).pop()}` : String(s.slot_id),
    })),
  ]
}
