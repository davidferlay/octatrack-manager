import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TrackInfo, TrigStep } from '../context/ProjectsContext'
import { useEscapeClose } from '../hooks/useEscapeClose'
import { noteName } from '../utils/partFieldSpecs'
import { lockByte } from '../utils/stepDetails'

/** The notes of a MIDI trig, by position in its lock record */
const NOTES = [{ position: 0, label: 'NOTE' }, { position: 3, label: 'NOT2' }, { position: 4, label: 'NOT3' }, { position: 5, label: 'NOT4' }]
export const NOTE_POSITIONS = NOTES.map((n) => n.position)

/** NOT2-NOT4 hold semitones from NOTE, stored from 64: at 0 the extra note is gone (manual, 15.4.1) */
const NO_NOTE = 64
/** Where an extra note never set starts: a major chord above NOTE, or below it near the top */
const CHORD: Record<number, [number, number]> = { 3: [4, -5], 4: [7, -8], 5: [12, -12] }

const clamp = (n: number) => Math.max(0, Math.min(127, n))
const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12)
/** A key's place, in semitones: a black one on its own, a white one down to the middle of the black ones beside it */
const keyStyle = (n: number) => (isBlack(n) ? { left: `${(n / 128) * 100}%` }
  : { flexGrow: 1 + (n > 0 && isBlack(n - 1) ? 0.5 : 0) + (n < 127 && isBlack(n + 1) ? 0.5 : 0) })
// Where note n sits along a slider, as in Move to slot: the thumb's centre travels from half a
// thumb in from each end. The keys are as wide as its steps, so every thumb is under its key.
const along = (n: number) => `calc(11px + (100% - 22px) * ${n / 127})`

/** The locks to write, by position: null takes one away */
export type NoteLocks = [position: number, value: number | null][]

/**
 * The four notes of MIDI trigs in one window: a keyboard, and under it a switch and a slider a
 * note on the same scale. An extra note follows NOTE, as its distance is what the device
 * stores, or once unlinked keeps its pitch. Nothing is written before Apply, so a chord is one
 * edit; over several steps, the notes left alone keep what each step has.
 */
export function NotesModal({ steps, track, focus, onApply, onClose }: {
  steps: TrigStep[]
  track: TrackInfo
  /** The position of the note it opens on */
  focus: number
  onApply: (locks: NoteLocks) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Record<number, number | null>>({})
  /** The note a click on a key sets: the last one touched */
  const [active, setActive] = useState(focus)
  /** The extra notes unlinked from NOTE, by position: the pitch each keeps, null while off */
  const [pitches, setPitches] = useState<Record<number, number | null>>({})
  /** What a note had when switched off, for when it is switched on again */
  const kept = useRef<Record<number, number>>({})
  useEscapeClose(onClose)

  const [root, ...extras] = NOTES.map(({ position, label }) => {
    const part = track.part_values[position]
    const locks = steps.map((s) => lockByte(s, position, true))
    const drafted = position in draft
    const lock = drafted ? draft[position] : locks.find((b) => b !== null) ?? null
    const byte = lock ?? part
    return {
      position, label, part, byte,
      mixed: !drafted && locks.some((b) => b !== locks[0]),
      changed: drafted && locks.some((b) => b !== lock),
      // Without its lock, NOTE still plays the track's; an extra note plays unless at 0
      on: position ? byte !== NO_NOTE : lock !== null,
      byDefault: lock === null,
    }
  })
  type Row = typeof root
  const rows = [root, ...extras]
  const noteOf = (r: Row) => (r === root ? r.byte : root.byte + r.byte - NO_NOTE)
  const changes: NoteLocks = rows.filter((r) => r.changed).map((r) => [r.position, draft[r.position]])
  const lit = new Set(rows.filter((r) => r === root || r.on).map(noteOf))
  const current = rows.find((r) => r.position === active) ?? root

  /** The pitch an extra note at `byte` has, none at 0 */
  const pitchOf = (byte: number) => (byte === NO_NOTE ? null : root.byte + byte - NO_NOTE)
  // An extra note at 0 needs a lock only to silence one of the track's own
  const lockOf = (r: Row, byte: number | null) => (r !== root && byte === NO_NOTE && r.part === NO_NOTE ? null : byte)
  const setByte = (r: Row, byte: number | null) => {
    setActive(r.position)
    const next = { ...draft, [r.position]: lockOf(r, byte) }
    if (r === root) {
      for (const x of extras) {
        const pitch = pitches[x.position] ?? null
        if (pitch !== null) next[x.position] = lockOf(x, clamp(pitch - (byte ?? r.part) + NO_NOTE))
      }
    } else if (r.position in pitches) setPitches({ ...pitches, [r.position]: pitchOf(byte ?? r.part) })
    setDraft(next)
  }
  // Steps that differ share no pitch to keep
  const linkable = extras.filter((x) => !root.mixed && !x.mixed)
  const linked = extras.filter((x) => !(x.position in pitches))
  /** Links an extra note to NOTE, or all of them from NOTE's own row: any still linked, they come off */
  const toggleLink = (r: Row) => {
    const of = r === root ? linkable : [r]
    const off = of.some((x) => linked.includes(x))
    const next = { ...pitches }
    for (const x of of) {
      if (!off) delete next[x.position]
      else if (!(x.position in next)) next[x.position] = pitchOf(x.byte)
    }
    setPitches(next)
  }
  const setNote = (r: Row, n: number) => setByte(r, clamp(r === root ? n : n - root.byte + NO_NOTE))
  const toggle = (r: Row) => {
    if (r.mixed) return setByte(r, r.byte)
    if (r.on) {
      kept.current[r.position] = r.byte
      return setByte(r, r === root ? null : NO_NOTE)
    }
    const [above, below] = CHORD[r.position] ?? [0, 0]
    const fresh = r === root || r.part !== NO_NOTE ? r.part : NO_NOTE + (root.byte + 12 > 127 ? below : above)
    setByte(r, kept.current[r.position] ?? fresh)
  }
  const apply = () => {
    if (!changes.length) return
    onClose()
    onApply(changes)
  }

  const nameOf = (r: Row) => {
    const n = noteOf(r)
    return n > 127 ? '> G9' : n < 0 ? '< C-1' : noteName(n)
  }
  /** What a row reads: its note, how far from NOTE, and whether it is the track's own */
  const textOf = (r: Row): { note: string; offset?: string; own?: boolean } => {
    if (r.mixed) return { note: 'mixed' }
    if (r === root) return { note: nameOf(r), own: r.byDefault }
    if (!r.on) return { note: 'off' }
    const offset = `${r.byte > NO_NOTE ? '+' : ''}${r.byte - NO_NOTE}`
    // From a NOTE the steps do not share, only the distance is true of them all
    return root.mixed ? { note: offset } : { note: nameOf(r), offset, own: r.byDefault }
  }
  const linkOf = (r: Row) => {
    const [all, some] = r === root ? [linked.length === extras.length, linked.length > 0] : [linked.includes(r), linked.includes(r)]
    const disabled = r === root ? !linkable.length : !linkable.includes(r)
    const [who, its] = r === root ? ['The extra notes', 'their'] : [r.label, 'its']
    const follow = r === root ? 'follow' : 'follows'
    return {
      disabled, linked: some, pressed: all ? true : some ? 'mixed' as const : false,
      name: `${r === root ? 'Extra notes' : r.label} ${follow} NOTE`,
      title: disabled ? 'The selected steps hold different notes: each keeps its distance from NOTE'
        : some ? `${who} ${follow} NOTE when it moves: click to keep ${its} pitch instead`
        : `${who} ${r === root ? 'keep their' : 'keeps its'} pitch when NOTE moves: click to follow it instead`,
    }
  }

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content notes-modal" role="dialog" aria-label="Notes" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // A focused field keeps Escape from useEscapeClose; Enter on a button is its click
          if ((e.target as HTMLElement).tagName !== 'INPUT') return
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
          if (e.key === 'Enter') { e.preventDefault(); apply() }
        }}
      >
        <div className="modal-header">
          <h3><i className="fas fa-music" aria-hidden="true"></i>Notes</h3>
          {/* No step number: "Step 3" would read as the third note */}
          {steps.length > 1 && <span className="modal-header-subtitle">{steps.length} steps selected</span>}
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div className="notes-keyboard" aria-hidden="true">
            {/* The slider that has the focus keeps it */}
            <div className="notes-keys" onMouseDown={(e) => e.preventDefault()}>
              {Array.from({ length: 128 }, (_, n) => (
                <span
                  key={n} data-note={noteName(n)} title={`${noteName(n)}: click to set ${current.label}`}
                  className={`notes-key${isBlack(n) ? ' black' : ''}${lit.has(n) ? ' lit' : ''}`} style={keyStyle(n)}
                  onClick={() => setNote(current, n)}
                />
              ))}
            </div>
            {Array.from({ length: 11 }, (_, o) => (
              <span key={o} className="notes-octave" style={{ left: along(o * 12) }}>{noteName(o * 12)}</span>
            ))}
          </div>
          {rows.map((r) => {
            const { note, offset, own } = textOf(r)
            const link = linkOf(r)
            const n = clamp(noteOf(r))
            const from = clamp(root.byte)
            return (
              <div
                key={r.position} onFocus={() => setActive(r.position)}
                className={`notes-row${r.on ? '' : ' off'}${r === current ? ' active' : ''}`}
              >
                <label
                  className="toggle-switch"
                  title={r === root ? "Off: the track's own note plays" : `${r.on ? 'Takes the' : 'Adds an'} extra note${r.on ? ' out' : ''}`}
                >
                  <span className="toggle-slider-container">
                    <input
                      type="checkbox" aria-label={r.label} checked={r.on}
                      ref={(el) => { if (el) el.indeterminate = r.mixed }} onChange={() => toggle(r)}
                    />
                    <span className="toggle-slider"></span>
                  </span>
                  <span className="toggle-label">{r.label}</span>
                </label>
                <div className="tools-dual-range-slider tools-single-range">
                  {/* From NOTE to the extra note */}
                  {r !== root && <span className="notes-reach" style={{ left: along(Math.min(n, from)), width: `calc((100% - 22px) * ${Math.abs(n - from) / 127})` }} />}
                  <input
                    type="range" className="tools-dual-range-input" min="0" max="127" value={n} aria-label={r.label}
                    aria-valuetext={[note, offset, own && 'default'].filter(Boolean).join(' ')} autoFocus={r.position === focus}
                    onChange={(e) => setNote(r, Number(e.target.value))}
                    onKeyDown={(e) => {
                      const by = ({ PageUp: 12, PageDown: -12 } as Record<string, number>)[e.key]
                      if (!by) return
                      e.preventDefault()
                      setNote(r, clamp(n + by))
                    }}
                  />
                </div>
                <span className="notes-value">{note}{offset && <span>{offset}</span>}{own && <small>default</small>}</span>
                <button
                  type="button" className={`notes-link${link.linked ? ' linked' : ''}`} aria-label={link.name} aria-pressed={link.pressed}
                  title={link.title} disabled={link.disabled} onClick={() => toggleLink(r)}
                ><i className={`fas ${link.linked ? 'fa-link' : 'fa-link-slash'}`} aria-hidden="true"></i></button>
              </div>
            )
          })}
        </div>
        <div className="modal-footer">
          <div className="modal-buttons-row">
            <button type="button" className="modal-button" onClick={onClose}>Cancel</button>
            <button type="button" className="modal-button notes-apply" disabled={!changes.length} onClick={apply}>Apply</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
