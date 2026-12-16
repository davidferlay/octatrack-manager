import { Fragment } from 'react'
import { BRUSH_INDICATOR, PINNED, brushEnabled, type Brush, type Sources } from '../utils/trigBrushes'

const GROUPS: [Brush, string, string][][] = [
  [
    ['select', 'Select', "Select: a click shows the step's details"],
    ['trig', 'Trig', 'Trig: places or removes a sample trig (a note trig on MIDI tracks)'],
    ['lock', 'Lock', 'Lock: places or removes a lock trig'],
    ['trigless', 'Trigless', 'Trigless: places a trigless trig, makes a trig trigless, or removes it'],
    ['oneshot', 'One-shot', 'One-shot: places a one-shot trig, makes a trig one-shot, or removes it (audio tracks)'],
  ],
  [
    ['swing', 'Swing', "Swing: switches the step's swing trig"],
    ['slide', 'Slide', "Slide: switches the step's slide trig (audio tracks)"],
  ],
  [
    ['rec', 'Rec', 'Rec: places or removes a recorder trig recording from the lit sources (audio tracks)'],
    ['rec_oneshot', 'Rec 1-shot', 'Rec 1-shot: places or removes a one-shot recorder trig (audio tracks)'],
  ],
  [['erase', 'Erase', "Erase: removes the step's trigs, swing trigs excepted"]],
]

const SOURCES = ['INAB', 'INCD', 'SRC3']

/** The trig brushes, shown in Edit mode on the Patterns tab */
export function TrigBrushPalette({ brush, onBrush, sources, onSources, hiddenIndicators, pinned = PINNED }: {
  brush: Brush
  onBrush: (b: Brush) => void
  sources: Sources
  onSources: (s: Sources) => void
  /** The global Show filter */
  hiddenIndicators: string[]
  pinned?: ReadonlySet<string>
}) {
  const recEnabled = brushEnabled('rec', pinned) || brushEnabled('rec_oneshot', pinned)
  const brushButton = ([b, label, help]: [Brush, string, string]) => {
    const enabled = brushEnabled(b, pinned)
    const filtered = enabled && hiddenIndicators.includes(BRUSH_INDICATOR[b] ?? '')
    return (
      <button
        key={b}
        type="button"
        className={`trig-brush${filtered ? ' filtered' : ''}`}
        aria-pressed={brush === b}
        disabled={!enabled}
        title={enabled ? help + (filtered ? '\nHidden by the Show filter' : '') : 'Not confirmed on the device yet'}
        onClick={() => onBrush(b)}
      >
        {label}
      </button>
    )
  }
  return (
    <div className="trig-brush-palette" role="toolbar" aria-label="Trig brushes">
      <span className="trig-brush-label">BRUSH</span>
      {GROUPS.map((group, g) => (
        <Fragment key={g}>
          {g > 0 && <span className="trig-brush-separator" aria-hidden="true" />}
          {group.map(brushButton)}
          {g === 2 && SOURCES.map((name, i) => (
            <button
              key={name}
              type="button"
              className="trig-brush-source"
              aria-pressed={sources[i]}
              disabled={!recEnabled}
              title={`The Rec brushes record from ${name}`}
              onClick={() => {
                const next = sources.map((on, j) => (j === i ? !on : on)) as Sources
                if (next.includes(true)) onSources(next)
              }}
            >
              {name}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
