import { describe, it, expect } from 'vitest'
import type { TrackInfo, TrigStep } from '../context/ProjectsContext'
import { detailsHeader, recDetailItems, stepDetailGroups, stepList } from './stepDetails'

const step = (n: number, over: Partial<TrigStep> = {}): TrigStep => ({
  step: n, trigger: false, trigless: false, plock: false, oneshot: false, swing: false, slide: false,
  recorder: false, recorder_oneshot: false, trig_condition: null, trig_repeats: 0, micro_timing: null,
  notes: [], velocity: null, plock_count: 0, sample_slot: null, audio_plocks: null, midi_plocks: null,
  ...over,
})

const page = <K extends string>(keys: readonly K[], over: Partial<Record<K, number>> = {}) =>
  Object.fromEntries(keys.map((k) => [k, over[k] ?? null])) as Record<K, number | null>

const MACHINE = ['param1', 'param2', 'param3', 'param4', 'param5', 'param6'] as const
const LFO = ['spd1', 'spd2', 'spd3', 'dep1', 'dep2', 'dep3'] as const
const AMP = ['atk', 'hold', 'rel', 'vol', 'bal', 'xvol'] as const
const NOTE = ['note', 'vel', 'len', 'not2', 'not3', 'not4'] as const

type Six = (number | null)[]
const audioLocks = (o: {
  machine?: Partial<Record<typeof MACHINE[number], number>>
  lfo?: Partial<Record<typeof LFO[number], number>>
  amp?: Partial<Record<typeof AMP[number], number>>
  fx1?: Six
  fx2?: Six
}): TrigStep['audio_plocks'] => ({
  machine: page(MACHINE, o.machine), lfo: page(LFO, o.lfo), amp: page(AMP, o.amp),
  fx1: o.fx1, fx2: o.fx2, static_slot_id: null, flex_slot_id: null,
})
const midiLocks = (o: {
  midi?: Partial<Record<typeof NOTE[number], number>>
  lfo?: Partial<Record<typeof LFO[number], number>>
  arp?: Six; ctrl1?: Six; ctrl2?: Six
}): TrigStep['midi_plocks'] => ({
  midi: page(NOTE, o.midi), lfo: page(LFO, o.lfo), arp: o.arp, ctrl1: o.ctrl1, ctrl2: o.ctrl2,
})

// A Flex track on FILTER (FX1) and DELAY (FX2), as the linked part has it
const track = (over: Partial<TrackInfo> = {}): TrackInfo => ({
  track_id: 0, track_type: 'Audio', swing_amount: 0, per_track_len: null, per_track_scale: null,
  pattern_settings: {} as TrackInfo['pattern_settings'], raw_settings: {} as TrackInfo['raw_settings'],
  trig_counts: {} as TrackInfo['trig_counts'], steps: [], default_note: null, assigned_sample_slot: null,
  slice_count: null, machine_type: 'Flex', fx1_type: 4, fx2_type: 8, ...over,
})
const midiTrack = (over: Partial<TrackInfo> = {}) =>
  track({ track_id: 8, track_type: 'MIDI', machine_type: null, fx1_type: null, fx2_type: null, ...over })

const opts = { showRec: false, length: 16 }
const groupOf = (groups: ReturnType<typeof stepDetailGroups>, p: string) => groups.find((g) => g.page === p)?.items

describe('stepDetailGroups', () => {
  it('one step reads as today, grouped by page', () => {
    const s = step(4, {
      trigger: true, trig_condition: 'Fill', trig_repeats: 1, micro_timing: '+1/32', velocity: 100,
      audio_plocks: audioLocks({ machine: { param2: 6 }, amp: { vol: 100 }, lfo: { spd1: 40 }, fx1: [90, null, null, null, null, null] }),
    })
    expect(stepDetailGroups([s], track({ assigned_sample_slot: 3 }), opts)).toEqual([
      { page: 'TRIG', items: [
        { label: 'Trig Type', text: 'Trigger' }, { label: 'Condition', text: 'Fill' }, { label: 'Repeats', text: '2x' },
        { label: 'Micro-timing', text: '+1/32' }, { label: 'Sample Slot', text: '3' }] },
      { page: 'SRC', items: [{ label: 'STRT (Start)', text: '6' }] },
      { page: 'AMP', items: [{ label: 'VOL (Volume)', text: '36' }] },
      { page: 'LFO', items: [{ label: 'LFO1 Speed', text: '40' }] },
      { page: 'FX1', items: [{ label: 'BASE', text: '90' }] },
    ])
  })

  it('several steps: shared, mixed with a range, and how many hold it', () => {
    const steps = [0, 4, 8, 12].map((n, i) => step(n, {
      trigger: true, trig_condition: '1:2',
      audio_plocks: audioLocks({ amp: i < 3 ? { vol: [60, 100, 80][i] } : {} }),
    }))
    const groups = stepDetailGroups(steps, track(), opts)
    expect(groupOf(groups, 'TRIG')).toContainEqual({ label: 'Condition', text: '1:2' })
    expect(groupOf(groups, 'AMP')).toEqual([{ label: 'VOL (Volume)', text: 'mixed -4 to 36 (3 of 4)' }])
  })

  it('several steps: only those with a trig are summed up', () => {
    const steps = [
      step(0, { trigger: true, audio_plocks: audioLocks({ machine: { param2: 6 } }) }),
      step(1, { audio_plocks: audioLocks({ machine: { param2: 9 } }) }),
    ]
    expect(groupOf(stepDetailGroups(steps, track(), opts), 'SRC')).toEqual([{ label: 'STRT (Start)', text: '6' }])
  })

  it('steps past the pattern length are left out', () => {
    const inside = step(3, { trigger: true, trig_condition: 'Fill' })
    const past = step(20, { trigger: true, trig_condition: '1:2' })
    expect(stepDetailGroups([inside, past], track(), opts)).toEqual(stepDetailGroups([inside], track(), opts))
    expect(stepDetailGroups([past], track(), opts)).toEqual([])
  })

  it('lists differing conditions by name', () => {
    const steps = [step(0, { trigger: true, trig_condition: 'Fill' }), step(1, { trigger: true, trig_condition: '1:2' })]
    expect(groupOf(stepDetailGroups(steps, track(), opts), 'TRIG')).toContainEqual({ label: 'Condition', text: 'mixed: Fill, 1:2' })
  })

  it('mixed trig types read as one item', () => {
    const steps = [step(0, { trigger: true }), step(1, { trigless: true })]
    const trig = groupOf(stepDetailGroups(steps, track(), opts), 'TRIG')!
    expect(trig.filter((i) => i.label === 'Trig Type')).toEqual([{ label: 'Trig Type', text: 'mixed: Trigger, Trigless' }])
  })

  it('a MIDI default note is named as one, apart from locked notes', () => {
    const m = midiTrack({ default_note: 60 })
    const locked = step(0, { trigger: true, notes: [64], midi_plocks: midiLocks({ midi: { note: 64 } }) })
    const plain = step(1, { trigger: true })
    expect(groupOf(stepDetailGroups([plain], m, opts), 'NOTE')).toEqual([{ label: 'NOTE 1', text: 'C4 (default)' }])
    expect(groupOf(stepDetailGroups([locked, plain], m, opts), 'NOTE')).toEqual([{ label: 'NOTE 1', text: 'mixed: E4, C4 (default)' }])
    expect(groupOf(stepDetailGroups([plain, step(2, { trigger: true })], m, opts), 'NOTE')).toEqual([{ label: 'NOTE 1', text: 'C4 (default)' }])
  })

  it('an unknown machine still shows its SRC locks', () => {
    const s = step(0, { trigger: true, audio_plocks: audioLocks({ machine: { param1: 10 } }) })
    expect(groupOf(stepDetailGroups([s], track({ machine_type: undefined }), opts), 'SRC')).toEqual([{ label: 'P1', text: '10' }])
  })

  it('MIDI pages in device order: NOTE, ARP, LFO, CTRL1, CTRL2', () => {
    const s = step(0, {
      trigger: true,
      midi_plocks: midiLocks({
        arp: [70, null, null, null, null, null], ctrl1: [null, null, 5, null, null, null],
        ctrl2: [null, null, null, null, null, 127], lfo: { spd1: 40 },
      }),
    })
    const groups = stepDetailGroups([s], midiTrack(), opts)
    expect(groups.map((g) => g.page)).toEqual(['TRIG', 'ARP', 'LFO', 'CTRL1', 'CTRL2'])
    expect(groupOf(groups, 'ARP')).toEqual([{ label: 'TRAN', text: '6' }])
    expect(groupOf(groups, 'CTRL1')).toEqual([{ label: 'CC1', text: '5' }])
    expect(groupOf(groups, 'CTRL2')).toEqual([{ label: 'CC10', text: '127' }])
  })

  it('MIDI LFO locks read as the Parts editor reads MIDI LFOs', () => {
    const s = step(0, { trigger: true, midi_plocks: midiLocks({ lfo: { dep1: 50 } }) })
    expect(groupOf(stepDetailGroups([s], midiTrack(), opts), 'LFO')).toEqual([{ label: 'LFO1 Depth', text: '50' }])
  })

  it('LFO depth and DELAY TIME read as the device shows them', () => {
    const s = step(0, {
      trigger: true,
      audio_plocks: audioLocks({ lfo: { dep1: 127 }, fx2: [127, null, null, null, null, null] }),
    })
    const groups = stepDetailGroups([s], track(), opts)
    expect(groupOf(groups, 'LFO')).toEqual([{ label: 'LFO1 Depth', text: '127' }])
    // FX2 is a DELAY on this track
    expect(groupOf(groups, 'FX2')).toEqual([{ label: 'TIME', text: '128' }])
  })

  it('STRT reads as a slice in slice mode, as today', () => {
    const s = step(0, { trigger: true, audio_plocks: audioLocks({ machine: { param2: 6 } }) })
    expect(groupOf(stepDetailGroups([s], track({ slice_count: 64 }), opts), 'SRC')).toEqual([{ label: 'STRT (Slice)', text: '4' }])
  })
})

describe('stepList', () => {
  it('folds runs of three or more', () => {
    expect(stepList([0, 1, 2, 3, 8, 12])).toBe('1-4, 9, 13')
    expect(stepList([0, 1])).toBe('1, 2')
  })
})

describe('detailsHeader', () => {
  it('names one step as today, several with how many hold a trig', () => {
    expect(detailsHeader([step(4)], 16, false)).toBe('Step 5 details')
    expect(detailsHeader([step(4)], 16, true)).toBe('Step 5 recorder details')
    const steps = [0, 4, 8, 12].map((n) => step(n, { trigger: n !== 8 }))
    expect(detailsHeader(steps, 16, false)).toBe('Steps 1, 5, 9, 13 (3 with a trig)')
    expect(detailsHeader(steps, 16, true)).toBe('Steps 1, 5, 9, 13 recorder details')
  })
})

describe('recDetailItems', () => {
  it('sums up recorder trigs', () => {
    expect(recDetailItems([step(0)], 16)).toEqual([{ label: 'Recorder Trig', text: 'No' }])
    const steps = [
      step(0, { recorder: true }),
      step(1, { recorder: true, recorder_oneshot: true }),
      step(2),
    ]
    expect(recDetailItems(steps, 16)).toEqual([{ label: 'Recorder Trig', text: 'mixed: Yes, Yes (One-Shot) (2 of 3)' }])
  })
})
