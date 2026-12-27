import type { TrigStep } from '../context/ProjectsContext'
import type { PatternEdit } from './patternSettings'
import transitions from './trigTransitions.json'

/**
 * The trig brushes of the Patterns tab: what a click with each brush would do on a step.
 *
 * The backend applies the device's bytes; this side only decides place, remove or
 * nothing, for the grid's preview and for what a drag sends.
 */
export type Brush = 'select' | 'trig' | 'lock' | 'trigless' | 'oneshot' | 'swing' | 'slide' | 'rec' | 'rec_oneshot' | 'erase'
export type BrushAction = 'place' | 'remove'
export type MainKind = 'none' | 'trig' | 'lock' | 'trigless' | 'oneshot' | 'unclassified'
/** What a recorder trig can record from, in the backend's order */
export const SOURCE_NAMES = ['INAB', 'INCD', 'SRC3']

/** Transitions the device rounds pinned, as `${'audio'|'midi'}:${brush}/${from}`; the backend refuses any other */
export const PINNED: ReadonlySet<string> = new Set(transitions)

/** The indicator filter key showing each brush's trig */
export const BRUSH_INDICATOR: Partial<Record<Brush, string>> = {
  trig: 'trigger', lock: 'lock', trigless: 'trigless', oneshot: 'oneshot',
  swing: 'swing', slide: 'slide', rec: 'recorder', rec_oneshot: 'recorder-oneshot',
}

export const MAIN_BRUSHES: Brush[] = ['trig', 'lock', 'trigless', 'oneshot']
const AUDIO_ONLY: Brush[] = ['oneshot', 'slide', 'rec', 'rec_oneshot']

/** A step's main trig: one of the four kinds, none, or a mix the device does not write */
export function mainKind(step: TrigStep): MainKind {
  const kinds = ([['trig', step.trigger], ['lock', step.plock], ['trigless', step.trigless], ['oneshot', step.oneshot]] as const)
    .filter(([, on]) => on)
  if (kinds.length === 0) return 'none'
  return kinds.length === 1 ? kinds[0][0] : 'unclassified'
}

/** The step's state as the brush sees it, the last part of a PINNED key; null when the brush cannot act */
function brushFrom(brush: Brush, step: TrigStep): string | null {
  if (MAIN_BRUSHES.includes(brush)) {
    const kind = mainKind(step)
    return kind === 'unclassified' ? null : kind
  }
  switch (brush) {
    case 'swing': return (step.swing_trig ?? step.swing) ? 'on' : 'off'
    case 'slide': return step.slide ? 'on' : 'off'
    case 'rec':
    case 'rec_oneshot': return step.recorder ? 'rec' : 'none'
    case 'erase': {
      const kind = mainKind(step)
      return kind === 'none' && !step.slide && !step.recorder ? null : kind
    }
    default: return null
  }
}

/** What a click with `brush` would do on `step`; null when nothing */
export function stepAction(brush: Brush, step: TrigStep, midi: boolean, pinned: ReadonlySet<string> = PINNED): BrushAction | null {
  if (midi && AUDIO_ONLY.includes(brush)) return null
  const from = brushFrom(brush, step)
  if (from === null || !pinned.has(`${midi ? 'midi' : 'audio'}:${brush}/${from}`)) return null
  if (brush === 'erase') return 'remove'
  const removes = MAIN_BRUSHES.includes(brush) ? from === brush
    : from === 'rec' ? step.recorder_oneshot === (brush === 'rec_oneshot')
    : from === 'on'
  return removes ? 'remove' : 'place'
}

/** Why a brush leaves the step alone, when that is not plain from the cell */
export function brushNote(brush: Brush, step: TrigStep): string | null {
  return MAIN_BRUSHES.includes(brush) && mainKind(step) === 'unclassified'
    ? 'Mixed trig: the trig brushes leave it alone, Clear removes it'
    : null
}

export function brushEnabled(brush: Brush, pinned: ReadonlySet<string> = PINNED): boolean {
  return brush === 'select' || [...pinned].some((key) => key.split(':')[1].split('/')[0] === brush)
}

export function trigsEdit(track: number, steps: number[], brush: Exclude<Brush, 'select'>, action: BrushAction): PatternEdit {
  return { kind: 'trigs', track, steps: [...steps].sort((a, b) => a - b), brush, place: action === 'place' }
}
