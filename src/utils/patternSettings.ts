import type { Pattern } from '../context/ProjectsContext'
import type { StepData } from './patternClipboard'
import type { Brush } from './trigBrushes'

/** Mirrors the Rust PatternEdit enum (serde tag "kind", snake_case). Tracks 0-7 audio, 8-15 MIDI. */
export type PatternEdit =
  | { kind: 'part'; part: number }
  | { kind: 'scale_mode'; per_track: boolean }
  | { kind: 'length'; steps: number }
  | { kind: 'speed'; scale: number }
  | { kind: 'master_length'; steps: number | null }
  | { kind: 'master_speed'; scale: number }
  | { kind: 'chain'; value: number }
  | { kind: 'tempo'; tenths: number }
  | { kind: 'track_length'; track: number; steps: number }
  | { kind: 'track_speed'; track: number; scale: number }
  | { kind: 'swing'; track: number; amount: number }
  | { kind: 'start_silent'; track: number; value: number }
  | { kind: 'plays_free'; track: number; on: boolean }
  | { kind: 'oneshot_track'; track: number; on: boolean }
  | { kind: 'trig_mode'; track: number; mode: number }
  | { kind: 'trig_quant'; track: number; quant: number }
  /** One trig brush action on one track's steps (0-63) */
  | { kind: 'trigs'; track: number; steps: number[]; brush: Exclude<Brush, 'select'>; place: boolean }
  /** One recording source of the steps' recorder trigs, by `SOURCE_NAMES`; one always stays on */
  | { kind: 'rec_source'; track: number; steps: number[]; source: number; on: boolean }
  /** Per-trig edits (piece (c)) on steps holding a trig: one lock of the track's record (position 0-29, null removes) */
  | { kind: 'lock'; track: number; steps: number[]; position: number; value: number | null }
  /** NOTE of MIDI trigs moved alone, null for the track's own: each step's NOT2-NOT4 keep their pitch */
  | { kind: 'note'; track: number; steps: number[]; value: number | null }
  /** The notes of MIDI trigs, one write: [position (0 NOTE, 3-5 NOT2-NOT4), value], null removes */
  | { kind: 'notes'; track: number; steps: number[]; locks: [position: number, value: number | null][] }
  /** Slot 1-128 of the machine's pool, null for TRK DEFAULT */
  | { kind: 'sample_lock'; track: number; steps: number[]; slot: number | null }
  | { kind: 'condition'; track: number; steps: number[]; condition: number }
  | { kind: 'trig_count'; track: number; steps: number[]; count: number }
  /** In 1/384 of a step, -23 to +23 */
  | { kind: 'micro_timing'; track: number; steps: number[]; offset: number }
  /** Copied steps, each onto its own `step`; the bank's data, unread here (patternClipboard.ts) */
  | { kind: 'paste_steps'; track: number; steps: StepData[] }
  /** `from` names the copy in the Undo list */
  | { kind: 'paste_track'; track: number; data: unknown; from: string }
  | { kind: 'paste_pattern'; data: unknown; from: string }
  | { kind: 'clear_track'; track: number }
  | { kind: 'clear_pattern' }
  /** Every step of the track one place on, around its length */
  | { kind: 'shift'; track: number; right: boolean }

/** Index = stored code. */
export const SPEED_LABELS = ['2x', '3/2x', '1x', '3/4x', '1/2x', '1/4x', '1/8x']

export const TRIG_MODE_LABELS = ['ONE', 'ONE2', 'HOLD']

export const START_SILENT_OPTIONS = [
  { code: 255, label: 'AUTO' },
  { code: 0, label: 'NO' },
  { code: 1, label: 'YES' },
]

const QUANT_STEPS = ['1/16', '2/16', '3/16', '4/16', '6/16', '8/16', '12/16', '16/16',
  '24/16', '32/16', '48/16', '64/16', '96/16', '128/16', '192/16', '256/16']

export const TRIG_QUANT_OPTIONS = [
  { code: 255, label: 'DIRECT' },
  { code: 0, label: 'TR.LEN' },
  ...QUANT_STEPS.map((label, i) => ({ code: i + 1, label })),
]

/** CHAIN AFTER values a pattern can store, besides 255 (USE PRJ SET). */
export const CHAIN_VALUES = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]

export function formatTempo(tenths: number): string {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`
}

/** "121.5" -> 1215. Null outside 30.0-300.0 or when not a plain number. */
export function parseTempo(text: string): number | null {
  const t = text.trim()
  if (!/^\d+(\.\d?)?$/.test(t)) return null
  const tenths = Math.round(parseFloat(t) * 10)
  return tenths >= 300 && tenths <= 3000 ? tenths : null
}

export function parseSteps(text: string, min: number, max: number): number | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null
  const n = parseInt(t, 10)
  return n >= min && n <= max ? n : null
}

export function isPatternEmpty(pattern: Pattern): boolean {
  return !pattern.tracks.some((track) =>
    track.steps.slice(0, pattern.length).some(
      (step) => step.trigger || step.trigless || step.oneshot || step.plock || step.recorder
    )
  )
}
