import type { ReactNode } from 'react'
import type { Pattern, TrackInfo } from '../context/ProjectsContext'
import type { PatternEdit } from '../utils/patternSettings'
import { stepList } from '../utils/stepDetails'
import { editTargets, playsSlots } from '../utils/stepEdits'
import { stepAction, trigsEdit } from '../utils/trigBrushes'
import { kindsIn, pasteLabel, pasteRefusal, trackName, type Held, type Level, type Place } from '../utils/patternClipboard'
import { isMac } from '../utils/shortcuts'
import { ContextMenu, MenuItem } from './ContextMenu'
import type { StepWindow } from './StepEditor'
import { TrigMark } from './TrigMark'

const MAC = isMac()
const MOD = MAC ? 'Cmd' : 'Ctrl'

/** The Clear brush on the selected steps holding something; null when none does */
export function clearStepsEdit(pattern: Pattern, track: number, selected: number[]): PatternEdit | null {
  const steps = selected.filter((n) => n < pattern.length && stepAction('erase', pattern.tracks[track].steps[n], track >= 8))
  return steps.length ? trigsEdit(track, steps, 'erase', 'remove') : null
}

/** Whether any of the tracks has a trig, a recorder trig included, past the pattern's length too */
export const holdsTrigs = (tracks: TrackInfo[]) =>
  tracks.some((t) => { const k = kindsIn(t.steps); return k.main || k.rec })

/** The windows of a trig's values, each with the mark of its title */
const WINDOWS: [open: StepWindow, label: string, icon: ReactNode][] = [
  ['condition', 'Condition', <TrigMark key="%" of="condition" />],
  ['count', 'Trig count', <TrigMark key="x" of="repeats" />],
  ['micro', 'Micro-timing', <TrigMark key="µ" of="timing" />],
  ['slot', 'Sample lock', <TrigMark key="S" of="sample" />],
  ['notes', 'Notes', 'fa-music'],
]

/**
 * Copy, paste and clear: of the selected steps on a step, with the windows of their trigs' values;
 * of the card's track and its pattern elsewhere
 */
export function PatternMenu({ x, y, onStep, place, pattern, selected, held, isEditMode, onCopy, onPaste, onClear, onOpen, onClose }: {
  x: number
  y: number
  /** Opened on a step, always a selected one */
  onStep: boolean
  place: Place
  pattern: Pattern
  /** The selected steps, whether this pattern shows them or not */
  selected: number[]
  held: Held | null
  isEditMode: boolean
  onCopy: (level: Level) => void
  onPaste: () => void
  onClear: (edit: PatternEdit) => void
  onOpen: (window: StepWindow) => void
  onClose: () => void
}) {
  const { track } = place
  const shown = selected.filter((n) => n < pattern.length)
  const clears: Record<Level, PatternEdit | null> = {
    steps: clearStepsEdit(pattern, track, shown),
    track: holdsTrigs([pattern.tracks[track]]) ? { kind: 'clear_track', track } : null,
    pattern: holdsTrigs(pattern.tracks) ? { kind: 'clear_pattern' } : null,
  }
  const group = (level: Level, name: string) => {
    const refusal = !isEditMode ? 'Edit mode only' : pasteRefusal(held, level, track)
    const clear = clears[level]
    const noun = level === 'steps' ? '' : ` ${level}`
    const keys = (k: string) => (level === 'steps' ? k : undefined)
    return (
      <div role="group" aria-label={name}>
        <div className="context-menu-hint">{name}</div>
        <MenuItem label={`Copy${noun}`} icon="fa-copy" keys={keys(`${MOD}+C`)} enabled onSelect={() => onCopy(level)} />
        <MenuItem
          label={pasteLabel(held, level, shown, pattern.length)} icon="fa-paste" keys={keys(`${MOD}+V`)}
          enabled={!refusal} title={refusal ?? undefined} onSelect={onPaste}
        />
        <MenuItem
          label={`Clear${noun}`} icon="fa-eraser" keys={keys('Delete')} enabled={isEditMode && !!clear}
          title={!isEditMode ? 'Edit mode only' : clear ? undefined : 'No trig to clear'} onSelect={() => clear && onClear(clear)}
        />
        {level === 'steps' && windows()}
      </div>
    )
  }
  const own = pattern.tracks[track]
  const noWindow = !isEditMode ? 'Edit mode only'
    : editTargets(shown.map((n) => own.steps[n]), pattern.length).length ? undefined : 'No trig to edit'
  const windows = () => (
    <>
      <div className="context-menu-separator" />
      {WINDOWS.filter(([open]) => (open === 'slot' ? playsSlots(own) : open !== 'notes' || track >= 8)).map(([open, label, icon]) => (
        <MenuItem key={open} label={label} icon={icon} enabled={!noWindow} title={noWindow} onSelect={() => onOpen(open)} />
      ))}
    </>
  )
  return (
    <ContextMenu x={x} y={y} onClose={onClose}>
      {onStep ? group('steps', `Step${shown.length > 1 ? 's' : ''} ${stepList(shown)}`) : (
        <>
          {group('track', trackName(track))}
          <div className="context-menu-separator" />
          {group('pattern', pattern.name)}
        </>
      )}
    </ContextMenu>
  )
}
