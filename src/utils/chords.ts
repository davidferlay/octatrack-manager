/** A chord, as the distances in semitones of its other notes from the lowest */
interface Chord { name: string; intervals: number[] }

/** The chords the notes window offers and the grid names, by number of notes */
export const CHORDS: Chord[][] = [
  [
    { name: 'm3', intervals: [3] },
    { name: 'M3', intervals: [4] },
    { name: '5', intervals: [7] },
    { name: 'oct', intervals: [12] },
  ],
  [
    { name: 'maj', intervals: [4, 7] },
    { name: 'min', intervals: [3, 7] },
    { name: 'dim', intervals: [3, 6] },
    { name: 'aug', intervals: [4, 8] },
    { name: 'sus2', intervals: [2, 7] },
    { name: 'sus4', intervals: [5, 7] },
  ],
  [
    { name: 'maj7', intervals: [4, 7, 11] },
    { name: 'min7', intervals: [3, 7, 10] },
    { name: '7', intervals: [4, 7, 10] },
    { name: 'dim7', intervals: [3, 6, 9] },
    { name: 'm7b5', intervals: [3, 6, 10] },
    { name: 'add9', intervals: [4, 7, 14] },
  ],
]

/** The chord of these distances, in rising order; null for none of the list */
export function chordName(intervals: number[]): string | null {
  // The lowest note again an octave up makes no other chord
  const own = intervals.length > 1 && intervals[intervals.length - 1] === 12 ? intervals.slice(0, -1) : intervals
  return CHORDS.flat().find((c) => c.intervals.length === own.length && c.intervals.every((n, i) => n === own[i]))?.name ?? null
}
