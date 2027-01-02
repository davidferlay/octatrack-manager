import { describe, it, expect } from 'vitest'
import { CHORDS, chordName } from './chords'

describe('chordName', () => {
  it('names every chord offered, each once', () => {
    const all = CHORDS.flat()
    expect(all.map((c) => chordName(c.intervals))).toEqual(all.map((c) => c.name))
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length)
  })

  it('a chord of four notes is not taken for the one of three it starts with', () => {
    expect([[4, 7, 11], [3, 7, 10], [3, 6, 9], [4, 7, 10]].map(chordName)).toEqual(['maj7', 'min7', 'dim7', '7'])
  })

  it('the lowest note again an octave up changes no name', () => {
    expect([[4, 7, 12], [3, 7, 12], [7, 12]].map(chordName)).toEqual(['maj', 'min', '5'])
    expect(chordName([12])).toBe('oct')
  })

  it('names nothing else', () => {
    expect([[], [1], [4, 7, 9], [-8, -5]].map(chordName)).toEqual([null, null, null, null])
  })

  it('offers what three extra notes can hold, by number of notes', () => {
    expect(CHORDS.map((group) => [...new Set(group.map((c) => c.intervals.length))])).toEqual([[1], [2], [3]])
  })
})
