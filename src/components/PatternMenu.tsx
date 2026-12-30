import type { ReactNode } from 'react'
import type { Pattern } from '../context/ProjectsContext'
import type { PatternEdit } from '../utils/patternSettings'
import { stepList } from '../utils/stepDetails'
import { stepAction, trigsEdit } from '../utils/trigBrushes'
import { kindsIn, landing, pasteLabel, pasteRefusal, trackName, type Held, type Level, type Place } from '../utils/patternClipboard'
import { isMac } from '../utils/shortcuts'
import { ContextMenu, MenuItem } from './ContextMenu'

const MAC = isMac()
const MOD = MAC ? 'Cmd' : 'Ctrl'

/** The Clear brush on the selected steps holding something; null when none does */
export function clearStepsEdit(pattern: Pattern, track: number, selected: number[]): PatternEdit | null {
  const steps = selected.filter((n) => n < pattern.length && stepAction('erase', pattern.tracks[track].steps[n], track >= 8))
  return steps.length ? trigsEdit(track, steps, 'erase', 'remove') : null
}

const SHIFT_TITLE = 'Moves every trig of the track by one step, with its locks\nWraps at the pattern length, or at the track length in PER TRACK\nSwing and recorder trigs stay in place, as on the Octatrack'

const holdsTrigs = (pattern: Pattern, tracks: number[]) =>
  tracks.some((t) => { const k = kindsIn(pattern.tracks[t].steps); return k.main || k.rec })

/** Copy, paste and clear of the selected steps, of the card's track and of its pattern, and the track's shift */
export function PatternMenu({ x, y, place, pattern, selected, held, isEditMode, onCopy, onPaste, onClear, onShift, onClose }: {
  x: number
  y: number
  place: Place
  pattern: Pattern
  /** The selected steps, whether this pattern shows them or not */
  selected: number[]
  held: Held | null
  isEditMode: boolean
  onCopy: (level: Level) => void
  onPaste: () => void
  onClear: (edit: PatternEdit) => void
  onShift: (right: boolean) => void
  onClose: () => void
}) {
  const { track } = place
  const shown = selected.filter((n) => n < pattern.length)
  const clears: Record<Level, PatternEdit | null> = {
    steps: clearStepsEdit(pattern, track, shown),
    track: holdsTrigs(pattern, [track]) ? { kind: 'clear_track', track } : null,
    pattern: holdsTrigs(pattern, pattern.tracks.map((_, t) => t)) ? { kind: 'clear_pattern' } : null,
  }
  const group = (level: Level, name: string, ready: boolean, more?: ReactNode) => {
    const refusal = !isEditMode ? 'Edit mode only' : pasteRefusal(held, level, track)
      ?? (ready && (level !== 'steps' || landing(held!.steps, shown, pattern.length).length) ? null : 'Select a step to paste on')
    const clear = clears[level]
    const noun = level === 'steps' ? '' : ` ${level}`
    const keys = (k: string) => (level === 'steps' ? k : undefined)
    return (
      <div role="group" aria-label={name}>
        <div className="context-menu-hint">{name}</div>
        <MenuItem label={`Copy${noun}`} icon="fa-copy" keys={keys(`${MOD}+C`)} enabled={ready} onSelect={() => onCopy(level)} />
        <MenuItem
          label={pasteLabel(held, level, shown, pattern.length)} icon="fa-paste" keys={keys(`${MOD}+V`)}
          enabled={!refusal} title={refusal ?? undefined} onSelect={onPaste}
        />
        <MenuItem
          label={`Clear${noun}`} icon="fa-eraser" keys={keys('Delete')} enabled={isEditMode && !!clear}
          title={!isEditMode ? 'Edit mode only' : clear ? undefined : 'No trig to clear'} onSelect={() => clear && onClear(clear)}
        />
        {more}
      </div>
    )
  }
  const shifts = kindsIn(pattern.tracks[track].steps).main
  const shift = (label: string, icon: string, right: boolean) => (
    <MenuItem
      label={label} icon={icon} stays enabled={isEditMode && shifts} onSelect={() => onShift(right)}
      title={!isEditMode ? 'Edit mode only' : shifts ? SHIFT_TITLE : 'No trig to shift'}
    />
  )
  const steps = shown.length ? `Step${shown.length > 1 ? 's' : ''} ${stepList(shown)}` : 'No step selected'
  return (
    <ContextMenu x={x} y={y} onClose={onClose}>
      {group('steps', steps, shown.length > 0)}
      <div className="context-menu-separator" />
      {group('track', trackName(track), true, <>
        {shift('Shift left', 'fa-arrow-left', false)}
        {shift('Shift right', 'fa-arrow-right', true)}
      </>)}
      <div className="context-menu-separator" />
      {group('pattern', pattern.name, true)}
    </ContextMenu>
  )
}
