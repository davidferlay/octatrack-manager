import { describe, it, expect } from 'vitest'
import { audioLocks, midiLocks, midiTrack, step, track } from './stepFixtures'
import { detailsHeader, getStepNotes, recDetailItems, stepDetailGroups, stepList } from './stepDetails'

const opts = { showRec: false, length: 16 }
type Groups = ReturnType<typeof stepDetailGroups>
/** What the panel reads: label and text, without the lock position and spec */
const strip = (groups: Groups) => groups.map((g) => ({ page: g.page, items: g.items.map(({ label, text }) => ({ label, text })) }))
const groupOf = (groups: Groups, p: string) => strip(groups).find((g) => g.page === p)?.items
const itemsOf = (groups: Groups, p: string) => groups.find((g) => g.page === p)?.items

describe('stepDetailGroups', () => {
  it('one step reads as today, grouped by page', () => {
    const s = step(4, {
      trigger: true, trig_condition: 'Fill', trig_repeats: 1, micro_timing: '+1/32', velocity: 100,
      audio_plocks: audioLocks({ machine: { param2: 6 }, amp: { vol: 100 }, lfo: { spd1: 40 }, fx1: [90, null, null, null, null, null] }),
    })
    expect(strip(stepDetailGroups([s], track({ assigned_sample_slot: 3 }), opts))).toEqual([
      { page: 'TRIG', items: [
        { label: 'Trig Type', text: 'Trigger' }, { label: 'Condition', text: 'Fill' }, { label: 'Repeats', text: '2x' },
        { label: 'Micro-timing', text: '+1/32' }, { label: 'Sample Slot', text: '3' }] },
      { page: 'SRC', items: [{ label: 'STRT (Start)', text: '6' }] },
      { page: 'AMP', items: [{ label: 'VOL (Volume)', text: '+36' }] },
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
    expect(groupOf(groups, 'AMP')).toEqual([{ label: 'VOL (Volume)', text: 'mixed -4 to +36 (3 of 4)' }])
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

  it('NOTE is one item: the locked note, or the default named as one', () => {
    const m = midiTrack({ default_note: 60 })
    const locked = step(0, { trigger: true, notes: [64], midi_plocks: midiLocks({ midi: { note: 64 } }) })
    const plain = step(1, { trigger: true })
    expect(groupOf(stepDetailGroups([plain], m, opts), 'NOTE')).toEqual([{ label: 'NOTE', text: 'C4 (default)' }])
    expect(groupOf(stepDetailGroups([locked, plain], m, opts), 'NOTE')).toEqual([{ label: 'NOTE', text: 'mixed C4 (default) to E4' }])
    expect(groupOf(stepDetailGroups([plain, step(2, { trigger: true })], m, opts), 'NOTE')).toEqual([{ label: 'NOTE', text: 'C4 (default)' }])
    // Editable in place: the default carries the NOTE position too
    expect(stepDetailGroups([plain], m, opts).find((g) => g.page === 'NOTE')?.items[0].position).toBe(0)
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
    expect(groupOf(groups, 'ARP')).toEqual([{ label: 'TRAN', text: '+6' }])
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

describe('stepDetailGroups: lock positions', () => {
  const edit = opts

  it('lock items carry their record position', () => {
    const s = step(0, { trigger: true, audio_plocks: audioLocks({ amp: { vol: 100 } }) })
    const groups = stepDetailGroups([s], track(), edit)
    const vol = itemsOf(groups, 'AMP')?.find((i) => i.label === 'VOL (Volume)')
    expect(vol?.position).toBe(15)
    expect(vol?.spec).toBeTruthy()
    expect(itemsOf(groups, 'TRIG')?.find((i) => i.label === 'Trig Type')?.position).toBeUndefined()
  })

  it('the MIDI NOTE page has its notes first and VEL last, each at its own position', () => {
    const s = step(0, { trigger: true, midi_plocks: midiLocks({ midi: { note: 72, vel: 90, len: 9, not2: 71, not3: 52, not4: 88 } }) })
    const notes = itemsOf(stepDetailGroups([s], midiTrack(), edit), 'NOTE')!
    expect(notes.map((i) => [i.label, i.position])).toEqual([
      ['NOTE', 0], ['NOT2', 3], ['NOT3', 4], ['NOT4', 5], ['LEN (Length)', 2], ['VEL (Velocity)', 1],
    ])
    expect(notes.find((i) => i.position === 1)?.text).toBe('90')
  })

  it('the MIDI NOTE page is listed by lock', () => {
    const locked = step(0, { trigger: true, midi_plocks: midiLocks({ midi: { note: 72, not2: 71 } }) })
    const notes = itemsOf(stepDetailGroups([locked], midiTrack({ default_note: 48 }), edit), 'NOTE')
    expect(notes).toContainEqual(expect.objectContaining({ label: 'NOTE', text: 'C5', position: 0 }))
    expect(notes).toContainEqual(expect.objectContaining({ label: 'NOT2', text: '+7', position: 3 }))
    const plain = step(0, { trigger: true })
    const defaults = itemsOf(stepDetailGroups([plain], midiTrack({ default_note: 48 }), edit), 'NOTE')
    expect(defaults).toContainEqual(expect.objectContaining({ label: 'NOTE', text: 'C3 (default)', position: 0 }))
  })
})

describe('getStepNotes', () => {
  // The track's own notes: C3 alone
  const on = midiTrack({ default_note: 48, part_values: [48, 100, 6, 64, 64, 64, ...Array<number>(24).fill(0)] })

  it("a trig with no note plays the track's default one", () => {
    expect(getStepNotes(step(0, { trigger: true, midi_plocks: midiLocks({}) }), on)).toEqual([48])
  })

  it('a locked NOTE replaces the default, extra notes alone add to it', () => {
    const noteLocked = step(0, { trigger: true, notes: [72, 79], midi_plocks: midiLocks({ midi: { note: 72, not2: 71 } }) })
    expect(getStepNotes(noteLocked, on)).toEqual([72, 79])
    const extra = step(0, { trigger: true, notes: [55], midi_plocks: midiLocks({ midi: { not2: 71 } }) })
    expect(getStepNotes(extra, on)).toEqual([48, 55])
  })

  it('a step with no note trig plays none: empty, a lock trig, a trigless one', () => {
    for (const over of [{}, { plock: true }, { trigless: true }, { trigless: true, midi_plocks: midiLocks({ arp: [70, null, null, null, null, null] }) }]) {
      expect(getStepNotes(step(0, over), on), JSON.stringify(over)).toEqual([])
    }
  })

  it("the track's own NOT2-NOT4 play with every note trig that does not lock them", () => {
    // The part: C3, NOT2 +4, NOT3 +7, no NOT4
    const own = Array<number>(30).fill(0)
    own.splice(0, 6, 48, 100, 6, 68, 71, 64)
    const chord = midiTrack({ default_note: 48, part_values: own })
    const notes = (over: Parameters<typeof step>[1]) => getStepNotes(step(0, over), chord)
    expect(notes({ trigger: true })).toEqual([48, 52, 55])
    // They follow a locked NOTE; a lock of their own replaces them, one at 0 silences them
    expect(notes({ trigger: true, notes: [60], midi_plocks: midiLocks({ midi: { note: 60 } }) })).toEqual([60, 64, 67])
    expect(notes({ trigger: true, notes: [51, 48], midi_plocks: midiLocks({ midi: { not2: 67, not3: 64 } }) })).toEqual([48, 51])
    // A trig that plays no note names only what it locks
    expect(notes({ plock: true })).toEqual([])
    expect(notes({ plock: true, notes: [60], midi_plocks: midiLocks({ midi: { note: 60 } }) })).toEqual([60])
  })

  it('a note past either end of the range stops there', () => {
    const own = Array<number>(30).fill(64)
    own[0] = 120
    const high = midiTrack({ default_note: 120, part_values: own })
    expect(getStepNotes(step(0, { trigger: true, notes: [127], midi_plocks: midiLocks({ midi: { not2: 84 } }) }), high)).toEqual([120, 127])
    const low = midiTrack({ default_note: 5, part_values: own })
    expect(getStepNotes(step(0, { trigger: true, notes: [0], midi_plocks: midiLocks({ midi: { not2: 52 } }) }), low)).toEqual([5, 0])
  })

  it('audio tracks and MIDI tracks with no known default have none of their own', () => {
    const trig = step(0, { trigger: true })
    expect(getStepNotes(trig, track())).toEqual([])
    expect(getStepNotes(trig, midiTrack())).toEqual([])
  })
})
