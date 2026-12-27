import { Fragment, useRef, useState, type PointerEvent, type ReactNode } from 'react'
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

/**
 * Where the palette floats, as shares (0 to 1) of the room it leaves in the window: it
 * stays inside whatever the window's size
 */
type Place = { x: number; y: number }
const AT_RIGHT: Place = { x: 1, y: 0.5 }
const PLACE_KEY = 'otm.patterns.brushPlace'

function keptPlace(): Place {
  try {
    const { x, y } = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null')
    if ([x, y].every((v) => typeof v === 'number' && v >= 0 && v <= 1)) return { x, y }
  } catch { /* none kept, or not readable */ }
  return AT_RIGHT
}

const share = (px: number, room: number) => (room > 0 ? Math.min(1, Math.max(0, px / room)) : 0)

/** The trig brushes, shown in Edit mode on the Patterns tab */
export function TrigBrushPalette({ brush, onBrush, sources, onSources, hiddenIndicators, glyph, pinned = PINNED }: {
  brush: Brush
  onBrush: (b: Brush) => void
  sources: Sources
  onSources: (s: Sources) => void
  /** The global Show filter */
  hiddenIndicators: string[]
  /** The grid's glyph for a brush's trig */
  glyph: (b: Brush) => ReactNode
  pinned?: ReadonlySet<string>
}) {
  const [place, setPlace] = useState(keptPlace)
  /** During a drag: where the pointer holds the palette, and the last place it took */
  const held = useRef<{ dx: number; dy: number; place: Place } | null>(null)
  const grab = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    const box = e.currentTarget.parentElement!.getBoundingClientRect()
    held.current = { dx: e.clientX - box.left, dy: e.clientY - box.top, place }
    // The steps passed over see nothing of the drag
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (!held.current) return
    const palette = e.currentTarget.parentElement!
    const area = palette.parentElement!.getBoundingClientRect()
    const [roomX, roomY] = [area.width - palette.offsetWidth, area.height - palette.offsetHeight]
    held.current.place = {
      x: share(e.clientX - held.current.dx - area.left, roomX),
      y: share(e.clientY - held.current.dy - area.top, roomY),
    }
    setPlace(held.current.place)
  }
  const drop = () => {
    if (held.current) localStorage.setItem(PLACE_KEY, JSON.stringify(held.current.place))
    held.current = null
  }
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
        <span className="trig-brush-icon" aria-hidden="true">
          {b === 'select' ? <i className="fas fa-arrow-pointer" /> : b === 'erase' ? <i className="fas fa-eraser" /> : glyph(b)}
        </span>
        <span className="trig-brush-name">{label}</span>
      </button>
    )
  }
  return (
    <div className="trig-brush-area">
      <div
        className="trig-brush-palette"
        role="toolbar"
        aria-label="Trig brushes"
        aria-orientation="vertical"
        style={{
          left: `${place.x * 100}%`,
          top: `${place.y * 100}%`,
          transform: `translate(${place.x * -100}%, ${place.y * -100}%)`,
        }}
      >
        <div
          className="trig-brush-handle"
          title="Drag to move the brushes"
          onPointerDown={grab}
          onPointerMove={drag}
          onLostPointerCapture={drop}
        >
          <i className="fas fa-grip" aria-hidden="true" />
          BRUSH
        </div>
        <div className="trig-brush-list">
          {GROUPS.map((group, g) => (
            <Fragment key={g}>
              {g > 0 && <span className="trig-brush-separator" aria-hidden="true" />}
              {group.map(brushButton)}
              {g === 2 && (
                <div className="trig-brush-sources">
                  {SOURCES.map((name, i) => (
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
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  )
}
