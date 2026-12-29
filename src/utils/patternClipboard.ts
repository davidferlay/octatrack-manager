import type { TrigStep } from '../context/ProjectsContext'
import type { PatternEdit } from './patternSettings'
import { mainKind } from './trigBrushes'

// Copy and paste in the Patterns tab: steps, a track or a pattern. The backend reads and
// writes the bank's own bytes; this side holds the copy without looking into it, and decides
// where it goes.

/** A pattern's track, bank and all: where a copy comes from, where a paste goes */
export interface Place { bank: number; pattern: number; track: number }

export type Level = 'steps' | 'track' | 'pattern'

/** What to copy, as the Rust CopyWhat reads it */
export type CopyWhat =
  | { level: 'steps'; track: number; steps: number[] }
  | { level: 'track'; track: number }
  | { level: 'pattern' }

/** A step's data; only where it goes is of interest here */
export interface StepData { step: number; [stored: string]: unknown }

/** What `copy_pattern_data` returns */
export type Clip =
  | { level: 'steps'; steps: StepData[] }
  | { level: 'track'; data: unknown }
  | { level: 'pattern'; data: unknown }

/** Kinds of trigs, as the Trigs view splits them */
export interface Kinds { main: boolean; rec: boolean }

export interface Held {
  level: Level
  from: Place
  /** The steps copied, ascending; none for a track or a pattern */
  steps: number[]
  /** The trigs in it, for a paste to bring the Trigs view to them */
  kinds: Kinds
  /** Still being read when a paste follows the copy at once */
  clip: Promise<Clip>
}

export const trackName = (track: number) => (track < 8 ? `T${track + 1}` : `M${track - 7}`)
/** "A01", as the Octatrack names it */
export const patternName = ({ bank, pattern }: Pick<Place, 'bank' | 'pattern'>) =>
  `${String.fromCharCode(65 + bank)}${String(pattern + 1).padStart(2, '0')}`

export function kindsIn(steps: readonly TrigStep[]): Kinds {
  return {
    main: steps.some((s) => mainKind(s) !== 'none' || s.slide),
    rec: steps.some((s) => s.recorder),
  }
}

/**
 * Where copied steps go. One goes on every selected step; several go from the first selected
 * step on, at the distances they had. Past the last step shown they are left out.
 */
export function landing(copied: number[], selected: number[], length: number): { from: number; to: number }[] {
  const targets = selected.filter((n) => n < length)
  if (!targets.length) return []
  if (copied.length === 1) return targets.map((to) => ({ from: copied[0], to }))
  const shift = targets[0] - copied[0]
  return copied.map((from) => ({ from, to: from + shift })).filter(({ to }) => to < length)
}

/** Why what is held cannot be pasted at `level` on `track`; null when it can */
export function pasteRefusal(held: Held | null, level: Level, track: number): string | null {
  if (held?.level !== level) return `No ${level} copied`
  if (level === 'pattern' || (held.from.track < 8) === (track < 8)) return null
  return track < 8 ? 'A MIDI track cannot go on an audio track' : 'An audio track cannot go on a MIDI track'
}

const count = (n: number) => `${n} step${n > 1 ? 's' : ''}`

/** The menu's Paste line, naming what is held at that level */
export function pasteLabel(held: Held | null, level: Level, selected: number[], length: number): string {
  if (held?.level !== level) return level === 'steps' ? 'Paste' : `Paste ${level}`
  const pattern = patternName(held.from)
  if (level === 'pattern') return `Paste pattern ${pattern}`
  const track = `${trackName(held.from.track)} of ${pattern}`
  if (level === 'track') return `Paste track ${track}`
  const past = selected.length && held.steps.length > 1 ? held.steps.length - landing(held.steps, selected, length).length : 0
  return `Paste ${count(held.steps.length)} from ${track}${past ? `, ${past} past the end` : ''}`
}

/** The paste as an edit of `place`; null when nothing would land */
export function pasteEdit(held: Held, clip: Clip, place: Place, selected: number[], length: number): PatternEdit | null {
  const from = held.level === 'track' ? `${trackName(held.from.track)} of ${patternName(held.from)}` : patternName(held.from)
  if (clip.level === 'track') return { kind: 'paste_track', track: place.track, data: clip.data, from }
  if (clip.level === 'pattern') return { kind: 'paste_pattern', data: clip.data, from }
  const steps = landing(held.steps, selected, length).flatMap(({ from: n, to }) => {
    const data = clip.steps.find((s) => s.step === n)
    return data ? [{ ...data, step: to }] : []
  })
  return steps.length ? { kind: 'paste_steps', track: place.track, steps } : null
}

/**
 * The card the keys act on: the only one shown, or the one whose step was clicked last while
 * it still is. `null` in `shown` is "all" of them.
 */
export function keyPlace(last: Place | null, shown: { bank: number | null; pattern: number | null; tracks: number[] }): Place | null {
  const { bank, pattern, tracks } = shown
  if (bank !== null && pattern !== null && tracks.length === 1) return { bank, pattern, track: tracks[0] }
  if (!last || (bank !== null && bank !== last.bank) || (pattern !== null && pattern !== last.pattern)) return null
  return tracks.includes(last.track) ? last : null
}
