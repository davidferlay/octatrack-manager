// Step and track builders shared by the step details and step edit tests
import type { TrackInfo, TrigStep } from '../context/ProjectsContext'

export const step = (n: number, over: Partial<TrigStep> = {}): TrigStep => ({
  step: n, trigger: false, trigless: false, plock: false, oneshot: false, swing: false, slide: false,
  recorder: false, recorder_oneshot: false, trig_condition: null, trig_repeats: 0, micro_timing: null,
  notes: [], velocity: null, plock_count: 0, sample_slot: null, audio_plocks: null, midi_plocks: null,
  ...over,
})

export const page = <K extends string>(keys: readonly K[], over: Partial<Record<K, number>> = {}) =>
  Object.fromEntries(keys.map((k) => [k, over[k] ?? null])) as Record<K, number | null>

const MACHINE = ['param1', 'param2', 'param3', 'param4', 'param5', 'param6'] as const
const LFO = ['spd1', 'spd2', 'spd3', 'dep1', 'dep2', 'dep3'] as const
const AMP = ['atk', 'hold', 'rel', 'vol', 'bal', 'xvol'] as const
const NOTE = ['note', 'vel', 'len', 'not2', 'not3', 'not4'] as const

export type Six = (number | null)[]
export const audioLocks = (o: {
  machine?: Partial<Record<typeof MACHINE[number], number>>
  lfo?: Partial<Record<typeof LFO[number], number>>
  amp?: Partial<Record<typeof AMP[number], number>>
  fx1?: Six
  fx2?: Six
}): TrigStep['audio_plocks'] => ({
  machine: page(MACHINE, o.machine), lfo: page(LFO, o.lfo), amp: page(AMP, o.amp),
  fx1: o.fx1, fx2: o.fx2, static_slot_id: null, flex_slot_id: null,
})
export const midiLocks = (o: {
  midi?: Partial<Record<typeof NOTE[number], number>>
  lfo?: Partial<Record<typeof LFO[number], number>>
  arp?: Six; ctrl1?: Six; ctrl2?: Six
}): TrigStep['midi_plocks'] => ({
  midi: page(NOTE, o.midi), lfo: page(LFO, o.lfo), arp: o.arp, ctrl1: o.ctrl1, ctrl2: o.ctrl2,
})

// A Flex track on FILTER (FX1) and DELAY (FX2), as the linked part has it
export const track = (over: Partial<TrackInfo> = {}): TrackInfo => ({
  track_id: 0, track_type: 'Audio', swing_amount: 0, per_track_len: null, per_track_scale: null,
  pattern_settings: {} as TrackInfo['pattern_settings'], raw_settings: {} as TrackInfo['raw_settings'],
  trig_counts: {} as TrackInfo['trig_counts'], steps: [], default_note: null, assigned_sample_slot: null,
  slice_count: null, machine_type: 'Flex', fx1_type: 4, fx2_type: 8,
  part_values: Array.from({ length: 30 }, (_, i) => 40 + i), ...over,
})
export const midiTrack = (over: Partial<TrackInfo> = {}) =>
  track({ track_id: 8, track_type: 'MIDI', machine_type: null, fx1_type: null, fx2_type: null, ...over })
