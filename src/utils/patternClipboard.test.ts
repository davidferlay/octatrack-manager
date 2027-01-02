import { describe, it, expect } from 'vitest'
import { step } from './stepFixtures'
import { keyPlace, kindsIn, landing, pasteEdit, pasteLabel, pasteRefusal, patternName, trackName, type Clip, type Held, type Level } from './patternClipboard'

const none = Promise.resolve({ level: 'pattern', data: null } as Clip)
const held = (level: Level, track = 1, steps: number[] = []): Held =>
  ({ level, from: { bank: 0, pattern: 0, track }, steps, kinds: { main: true, rec: false }, clip: none })
const to = (...args: Parameters<typeof landing>) => landing(...args).map((l) => l.to)

describe('landing', () => {
  it('one copied step goes on every selected one', () => {
    expect(landing([4], [0, 7, 9], 16)).toEqual([{ from: 4, to: 0 }, { from: 4, to: 7 }, { from: 4, to: 9 }])
  })

  it('several go from the first selected step on, at the distances they had', () => {
    expect(to([4, 5, 8], [0], 16)).toEqual([0, 1, 4])
    // Backwards too, and whatever else is selected
    expect(to([1, 3], [8, 12, 13], 16)).toEqual([8, 10])
    expect(to([4, 5, 8], [4], 16)).toEqual([4, 5, 8])
  })

  it('what falls past the last step shown is left out', () => {
    expect(landing([0, 1, 4], [14], 16)).toEqual([{ from: 0, to: 14 }, { from: 1, to: 15 }])
    expect(to([4], [3, 20], 16)).toEqual([3])
    expect(to([0, 63], [0], 64)).toEqual([0, 63])
  })

  it('nothing lands with no step selected, or none in the pattern', () => {
    expect(landing([4], [], 16)).toEqual([])
    expect(landing([4, 5], [20, 21], 16)).toEqual([])
    expect(landing([4], [15, 16], 16)).toEqual([{ from: 4, to: 15 }])
  })
})

describe('pasteRefusal', () => {
  it('says what is missing when that level is not what was copied', () => {
    expect(pasteRefusal(null, 'steps', 0)).toBe('No steps copied')
    expect(pasteRefusal(held('steps'), 'track', 0)).toBe('No track copied')
    expect(pasteRefusal(held('track'), 'pattern', 0)).toBe('No pattern copied')
  })

  it('keeps audio and MIDI apart, but for a whole pattern', () => {
    for (const level of ['steps', 'track'] as const) {
      expect(pasteRefusal(held(level, 1), level, 7)).toBeNull()
      expect(pasteRefusal(held(level, 8), level, 15)).toBeNull()
      expect(pasteRefusal(held(level, 1), level, 8)).toBe('An audio track cannot go on a MIDI track')
      expect(pasteRefusal(held(level, 8), level, 7)).toBe('A MIDI track cannot go on an audio track')
    }
    expect(pasteRefusal(held('pattern', 1), 'pattern', 12)).toBeNull()
  })
})

describe('pasteLabel', () => {
  it('names what is held, and what would not fit', () => {
    expect(pasteLabel(null, 'steps', [0], 16)).toBe('Paste')
    expect(pasteLabel(null, 'track', [0], 16)).toBe('Paste track')
    expect(pasteLabel(held('steps', 1, [0]), 'pattern', [0], 16)).toBe('Paste pattern')
    expect(pasteLabel(held('steps', 1, [4]), 'steps', [0, 1], 16)).toBe('Paste 1 step from T2 of A01')
    expect(pasteLabel(held('steps', 1, [4, 5]), 'steps', [0], 16)).toBe('Paste 2 steps from T2 of A01')
    expect(pasteLabel(held('steps', 9, [4, 5, 8]), 'steps', [0], 16)).toBe('Paste 3 steps from M2 of A01')
    expect(pasteLabel(held('steps', 1, [4, 5, 8]), 'steps', [14], 16)).toBe('Paste 3 steps from T2 of A01, 1 past the end')
    expect(pasteLabel(held('steps', 1, [4, 5]), 'steps', [15], 16)).toBe('Paste 2 steps from T2 of A01, 1 past the end')
    expect(pasteLabel(held('steps', 1, [4, 5, 8]), 'steps', [], 16)).toBe('Paste 3 steps from T2 of A01')
    expect(pasteLabel(held('track', 8), 'track', [], 16)).toBe('Paste track M1 of A01')
    expect(pasteLabel(held('pattern'), 'pattern', [], 16)).toBe('Paste pattern A01')
  })
})

describe('pasteEdit', () => {
  const place = { bank: 2, pattern: 5, track: 3 }

  it('steps keep their data and change place', () => {
    const clip: Clip = { level: 'steps', steps: [{ step: 4, trigs: 1 }, { step: 6, trigs: 0 }] }
    expect(pasteEdit(held('steps', 1, [4, 6]), clip, place, [0], 16))
      .toEqual({ kind: 'paste_steps', track: 3, steps: [{ step: 0, trigs: 1 }, { step: 2, trigs: 0 }] })
    const one: Clip = { level: 'steps', steps: [{ step: 4, trigs: 1 }] }
    expect(pasteEdit(held('steps', 1, [4]), one, place, [8, 9], 16))
      .toEqual({ kind: 'paste_steps', track: 3, steps: [{ step: 8, trigs: 1 }, { step: 9, trigs: 1 }] })
    expect(pasteEdit(held('steps', 1, [4]), one, place, [], 16)).toBeNull()
  })

  it('a step the copy does not hold is left out', () => {
    const clip: Clip = { level: 'steps', steps: [{ step: 4, trigs: 1 }] }
    expect(pasteEdit(held('steps', 1, [4, 6]), clip, place, [0], 16))
      .toEqual({ kind: 'paste_steps', track: 3, steps: [{ step: 0, trigs: 1 }] })
    expect(pasteEdit(held('steps', 1, [6]), clip, place, [0], 16)).toBeNull()
  })

  it('a track and a pattern say where they come from', () => {
    expect(pasteEdit(held('track', 9), { level: 'track', data: 'T' }, place, [], 16))
      .toEqual({ kind: 'paste_track', track: 3, data: 'T', from: 'M2 of A01' })
    expect(pasteEdit(held('pattern', 9), { level: 'pattern', data: 'P' }, place, [], 16))
      .toEqual({ kind: 'paste_pattern', data: 'P', from: 'A01' })
  })
})

describe('keyPlace', () => {
  const last = { bank: 0, pattern: 2, track: 3 }

  it('is the card of the selected steps, never another one, be it the only one shown', () => {
    expect(keyPlace(last, { bank: 0, pattern: 2, tracks: [3] })).toEqual(last)
    expect(keyPlace(last, { bank: 1, pattern: 4, tracks: [8] })).toBeNull()
    expect(keyPlace(null, { bank: 1, pattern: 4, tracks: [8] })).toBeNull()
  })

  it('goes with that card: nothing once it is not shown', () => {
    const audio = [0, 1, 2, 3, 4, 5, 6, 7]
    expect(keyPlace(last, { bank: 0, pattern: 2, tracks: audio })).toEqual(last)
    expect(keyPlace(last, { bank: null, pattern: null, tracks: [3] })).toEqual(last)
    expect(keyPlace(null, { bank: 0, pattern: 2, tracks: audio })).toBeNull()
    expect(keyPlace(last, { bank: 1, pattern: 2, tracks: audio })).toBeNull()
    expect(keyPlace(last, { bank: 0, pattern: 4, tracks: audio })).toBeNull()
    expect(keyPlace(last, { bank: 0, pattern: null, tracks: [8, 9] })).toBeNull()
  })
})

it('names are the Octatrack\'s', () => {
  expect([trackName(0), trackName(7), trackName(8), trackName(15)]).toEqual(['T1', 'T8', 'M1', 'M8'])
  expect(patternName({ bank: 0, pattern: 0 })).toBe('A01')
  expect(patternName({ bank: 15, pattern: 15 })).toBe('P16')
})

it('kindsIn tells the trigs of each Trigs view apart', () => {
  expect(kindsIn([step(0)])).toEqual({ main: false, rec: false })
  expect(kindsIn([step(0), step(1, { trigless: true })])).toEqual({ main: true, rec: false })
  expect(kindsIn([step(0, { slide: true })])).toEqual({ main: true, rec: false })
  expect(kindsIn([step(0, { recorder: true })])).toEqual({ main: false, rec: true })
})
