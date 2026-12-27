import { type MouseEvent, useState } from 'react'
import { noteName } from '../utils/partFieldSpecs'

/** The ways to draw the keyboard: every note on the sliders' own scale, or 3 octaves with keys wide enough to aim at */
const KEYBOARDS = [
  { id: 'outline', label: 'Outline', title: 'All 128 keys, each above its place on the sliders', zoomed: false },
  { id: 'leds', label: 'LEDs', title: 'All 128 notes as LEDs, each above its place on the sliders', zoomed: false },
  { id: 'piano', label: 'Piano', title: '3 octaves of a piano, under a strip of the whole range', zoomed: true },
  { id: 'pads', label: 'Pads', title: '3 octaves of pads laid out as the trig keys in CHROMATIC mode, under a strip of the whole range', zoomed: true },
] as const
export type KeyboardId = (typeof KEYBOARDS)[number]['id']
const KEPT_KEY = 'otm.patterns.notesKeyboard'

/** The keyboard chosen last, kept across restarts */
export function keptKeyboard(): KeyboardId {
  try {
    const kept = localStorage.getItem(KEPT_KEY)
    return KEYBOARDS.find((k) => k.id === kept)?.id ?? 'pads'
  } catch { return 'pads' }
}

export function KeyboardSwitch({ value, onChange }: { value: KeyboardId; onChange: (id: KeyboardId) => void }) {
  const choose = (id: KeyboardId) => {
    onChange(id)
    try { localStorage.setItem(KEPT_KEY, id) } catch { /* not remembered */ }
  }
  return (
    // The slider that has the focus keeps it
    <div className="tri-toggle notes-switch" role="group" aria-label="Keyboard display" onMouseDown={(e) => e.preventDefault()}>
      {KEYBOARDS.map(({ id, label, title }) => (
        <button
          key={id} type="button" className={`tri-toggle-option${id === value ? ' active' : ''}`}
          aria-pressed={id === value} title={title} onClick={() => choose(id)}
        >{label}</button>
      ))}
    </div>
  )
}

const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12)
/** A key's place on the full range, in semitones: a black one on its own, a white one down to the middle of the black ones beside it */
const outlineKey = (n: number) => (isBlack(n) ? { left: `${(n / 128) * 100}%` }
  : { flexGrow: 1 + (n > 0 && isBlack(n - 1) ? 0.5 : 0) + (n < 127 && isBlack(n + 1) ? 0.5 : 0) })
// Where note n sits along a slider, as in Move to slot: the thumb's centre travels from half a
// thumb in from each end. The keys are as wide as its steps, so every thumb is under its key.
export const along = (n: number) => `calc(11px + (100% - 22px) * ${n / 127})`

/** The zoomed keyboards: 3 octaves from a C. The last view stops at G9, 4 notes short */
const SPAN = 36
const VIEWS = Array.from({ length: 9 }, (_, i) => i * 12)
const inView = (from: number, n: number) => n >= from && n < from + SPAN
const offCentre = (from: number, n: number) => Math.abs(from + (SPAN - 1) / 2 - n)
/** The 3 octaves that hold a note and the most of the others, the note as near their middle as can be */
const viewFor = (note: number, lit: Set<number>) => {
  const held = (from: number) => [...lit].filter((n) => inView(from, n)).length
  return VIEWS.filter((from) => inView(from, note))
    .reduce((a, b) => (held(b) - held(a) || offCentre(a, note) - offCentre(b, note)) > 0 ? b : a)
}
/** White keys share the width of the view, 7 an octave; a black one stands on the line between two */
const WHITES = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]
const zoomedKey = (n: number, from: number) => ({ left: `${((Math.floor((n - from) / 12) * 7 + WHITES[n % 12]) / 21) * 100}%` })

/** The notes that sound, lit on a keyboard; a click on a key sets the note `label` */
export function NotesKeyboard({ keyboard, lit, note, label, onNote }: {
  keyboard: KeyboardId
  lit: Set<number>
  /** The pitch of the note a click sets: the zoomed keyboards follow it */
  note: number
  label: string
  onNote: (n: number) => void
}) {
  const [from, setFrom] = useState(() => viewFor(note, lit))
  const [followed, setFollowed] = useState(note)
  if (note !== followed) {
    setFollowed(note)
    if (!inView(from, note)) setFrom(viewFor(note, lit))
  }
  const zoomed = KEYBOARDS.find((k) => k.id === keyboard)!.zoomed

  const keyOf = (n: number) => {
    const name = noteName(n)
    const text = !zoomed ? null : lit.has(n) || n % 12 === 0 ? name : keyboard === 'pads' ? name.replace(/-?\d+$/, '') : null
    return (
      <span
        key={n} data-note={name} title={`${name}: click to set ${label}`}
        className={`notes-key${isBlack(n) ? ' black' : ''}${n % 12 ? '' : ' c'}${lit.has(n) ? ' lit' : ''}`}
        style={zoomed ? zoomedKey(n, from) : keyboard === 'outline' ? outlineKey(n) : undefined}
        onClick={() => onNote(n)}
      >{text}</span>
    )
  }
  /** Brings the 3 octaves around the pointer, pressed or dragged along the strip */
  const look = (e: MouseEvent) => {
    if (!(e.buttons & 1)) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const octave = Math.round((((e.clientX - left) / width) * 128 - SPAN / 2) / 12)
    setFrom(VIEWS[Math.max(0, Math.min(VIEWS.length - 1, octave))])
  }

  const keys = Array.from({ length: zoomed ? Math.min(SPAN, 128 - from) : 128 }, (_, i) => keyOf(zoomed ? from + i : i))
  return (
    // The slider that has the focus keeps it
    <div className={`notes-keyboard ${keyboard}`} aria-hidden="true" onMouseDown={(e) => e.preventDefault()}>
      {zoomed ? (
        <>
          <div className="notes-scale">
            <div className="notes-range" title="The whole range, C-1 to G9: click or drag to move the 3 octaves shown" onMouseDown={look} onMouseMove={look}>
              {[...lit].filter((n) => n >= 0 && n <= 127).sort((a, b) => a - b).map((n) => (
                <span key={n} className="notes-mark" data-note={noteName(n)} style={{ left: `${(n / 128) * 100}%` }} />
              ))}
              <span className="notes-view" style={{ left: `${(from / 128) * 100}%`, width: `${(keys.length / 128) * 100}%` }} />
            </div>
          </div>
          <div className="notes-keys">{keys}</div>
        </>
      ) : (
        <div className="notes-scale">
          <div className="notes-keys">{keys}</div>
          {Array.from({ length: 11 }, (_, o) => (
            <span key={o} className="notes-octave" style={{ left: along(o * 12) }}>{noteName(o * 12)}</span>
          ))}
        </div>
      )}
    </div>
  )
}
