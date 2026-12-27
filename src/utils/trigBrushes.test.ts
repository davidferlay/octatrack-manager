import { describe, expect, it } from 'vitest'
import type { TrigStep } from '../context/ProjectsContext'
import { brushEnabled, brushNote, mainKind, stepAction, trigsEdit, type Brush } from './trigBrushes'

const step = (overrides: Partial<TrigStep> = {}): TrigStep => ({
  step: 0, trigger: false, trigless: false, plock: false, oneshot: false, swing: false, slide: false,
  recorder: false, recorder_oneshot: false, recorder_sources: [], trig_condition: null, trig_repeats: 0,
  micro_timing: null, notes: [], velocity: null, plock_count: 0, sample_slot: null, audio_plocks: null,
  midi_plocks: null, ...overrides,
})

const MAIN = ['none', 'trig', 'lock', 'trigless', 'oneshot']
const FROM: Record<string, string[]> = {
  trig: MAIN, lock: MAIN, trigless: MAIN, oneshot: MAIN,
  swing: ['off', 'on'], slide: ['off', 'on'], rec: ['none', 'rec'], rec_oneshot: ['none', 'rec'],
  erase: [...MAIN, 'unclassified'],
}
const ALL = new Set(['audio', 'midi'].flatMap((t) => Object.entries(FROM).flatMap(([b, fs]) => fs.map((f) => `${t}:${b}/${f}`))))

const BRUSHES: Brush[] = ['select', 'trig', 'lock', 'trigless', 'oneshot', 'swing', 'slide', 'rec', 'rec_oneshot', 'erase']

describe('trig brushes', () => {
  it('mainKind names one trig kind and leaves mixes unclassified', () => {
    expect(mainKind(step())).toBe('none')
    expect(mainKind(step({ trigger: true }))).toBe('trig')
    expect(mainKind(step({ plock: true }))).toBe('lock')
    expect(mainKind(step({ trigless: true }))).toBe('trigless')
    expect(mainKind(step({ oneshot: true }))).toBe('oneshot')
    expect(mainKind(step({ trigger: true, trigless: true }))).toBe('unclassified')
    expect(mainKind(step({ trigger: true, oneshot: true }))).toBe('unclassified')
  })

  it('a main brush places, converts and removes', () => {
    expect(stepAction('trig', step(), false, ALL)).toBe('place')
    expect(stepAction('trig', step({ trigger: true }), false, ALL)).toBe('remove')
    expect(stepAction('trig', step({ plock: true }), false, ALL)).toBe('place')
    expect(stepAction('lock', step({ trigger: true, trigless: true }), false, ALL)).toBeNull()
  })

  it('the swing brush reads the stored flag', () => {
    expect(stepAction('swing', step({ swing_trig: true, swing: false }), false, ALL)).toBe('remove')
    expect(stepAction('swing', step({ swing: true }), false, ALL)).toBe('remove')
    expect(stepAction('swing', step(), false, ALL)).toBe('place')
  })

  it('MIDI tracks have no one-shot, slide or rec brushes', () => {
    for (const b of ['oneshot', 'slide', 'rec', 'rec_oneshot'] as Brush[]) {
      expect(stepAction(b, step(), true, ALL), b).toBeNull()
    }
    expect(stepAction('trig', step(), true, ALL)).toBe('place')
  })

  it('a rec brush removes its own kind, whatever its sources, and converts the other', () => {
    const rec = step({ recorder: true, recorder_sources: ['INAB'] })
    const oneshot = step({ recorder: true, recorder_oneshot: true, recorder_sources: ['INAB'] })
    expect(stepAction('rec', step(), false, ALL)).toBe('place')
    expect(stepAction('rec', rec, false, ALL)).toBe('remove')
    expect(stepAction('rec', oneshot, false, ALL)).toBe('place')
    expect(stepAction('rec_oneshot', oneshot, false, ALL)).toBe('remove')
    expect(stepAction('rec_oneshot', rec, false, ALL)).toBe('place')
  })

  it('erase acts on anything the step holds', () => {
    expect(stepAction('erase', step(), false, ALL)).toBeNull()
    expect(stepAction('erase', step({ slide: true }), false, ALL)).toBe('remove')
    expect(stepAction('erase', step({ recorder: true }), false, ALL)).toBe('remove')
    expect(stepAction('erase', step({ trigger: true, plock: true }), false, ALL)).toBe('remove')
  })

  it('nothing acts on a transition the device did not pin', () => {
    const none = new Set<string>()
    const steps = [step(), step({ trigger: true }), step({ plock: true }), step({ slide: true, recorder: true }), step({ swing: true })]
    for (const b of BRUSHES) {
      for (const s of steps) {
        expect(stepAction(b, s, false, none), b).toBeNull()
        expect(stepAction(b, s, true, none), b).toBeNull()
      }
      expect(brushEnabled(b, none), b).toBe(b === 'select')
    }
  })

  it('every brush has a pinned transition', () => {
    for (const b of BRUSHES) expect(brushEnabled(b), b).toBe(true)
  })

  it('a brush is enabled by any of its transitions', () => {
    const midiLock = new Set(['midi:lock/none'])
    expect(brushEnabled('lock', midiLock)).toBe(true)
    expect(brushEnabled('trig', midiLock)).toBe(false)
    const recOneshot = new Set(['audio:rec_oneshot/none'])
    expect(brushEnabled('rec_oneshot', recOneshot)).toBe(true)
    expect(brushEnabled('rec', recOneshot)).toBe(false)
  })

  it('trigsEdit sorts the steps and says place or remove', () => {
    expect(trigsEdit(3, [5, 1, 2], 'lock', 'remove')).toEqual({
      kind: 'trigs', track: 3, steps: [1, 2, 5], brush: 'lock', place: false,
    })
  })

  it('mixed steps say why the trig brushes leave them', () => {
    const mixed = step({ trigger: true, oneshot: true })
    const note = 'Mixed trig: the trig brushes leave it alone, Clear removes it'
    for (const b of ['trig', 'lock', 'trigless', 'oneshot'] as Brush[]) expect(brushNote(b, mixed), b).toBe(note)
    for (const b of ['erase', 'swing', 'rec'] as Brush[]) expect(brushNote(b, mixed), b).toBeNull()
    expect(brushNote('trig', step({ trigger: true }))).toBeNull()
  })
})
