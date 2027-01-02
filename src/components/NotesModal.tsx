import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TrackInfo, TrigStep } from '../context/ProjectsContext'
import { useEscapeClose } from '../hooks/useEscapeClose'
import { CHORDS, chordName } from '../utils/chords'
import { noteName } from '../utils/partFieldSpecs'
import { NO_NOTE, lockByte } from '../utils/stepDetails'
import { KeyboardSwitch, NotesKeyboard, along, keptKeyboard } from './NotesKeyboard'

/** The notes of a MIDI trig, by position in its lock record */
const NOTES = [{ position: 0, label: 'NOTE' }, { position: 3, label: 'NOT2' }, { position: 4, label: 'NOT3' }, { position: 5, label: 'NOT4' }]
export const NOTE_POSITIONS = NOTES.map((n) => n.position)

/** Where an extra note never set starts: a major chord above NOTE, or below it near the top */
const CHORD: Record<number, [number, number]> = { 3: [4, -5], 4: [7, -8], 5: [12, -12] }

const clamp = (n: number) => Math.max(0, Math.min(127, n))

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
  const [keyboard, setKeyboard] = useState(keptKeyboard)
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
  /** NOTE as it plays on each step, a chord's root */
  const roots = root.mixed ? steps.map((s) => lockByte(s, 0, true) ?? root.part) : [root.byte]
  const highest = Math.max(...roots)
  /** The chord the notes make on NOTE, if it is one of the list */
  const playing = extras.some((x) => x.mixed) ? null
    : chordName(extras.filter((x) => x.on).map((x) => x.byte - NO_NOTE).sort((a, b) => a - b))
  /** Sets the extra notes, those the chord does not use off, and switches NOTE on, unless the steps play different ones */
  const setChord = (intervals: number[]) => {
    const next = { ...draft }
    if (intervals.length && roots.every((n) => n === roots[0])) next[root.position] = roots[0]
    const keep = { ...pitches }
    extras.forEach((x, i) => {
      const byte = NO_NOTE + (intervals[i] ?? 0)
      next[x.position] = lockOf(x, byte)
      if (x.position in keep) keep[x.position] = pitchOf(byte)
    })
    setPitches(keep)
    setDraft(next)
  }
  /** Takes the four locks away: the track's own notes play */
  const clear = () => {
    setDraft(Object.fromEntries(rows.map((r) => [r.position, null])))
    setPitches(Object.fromEntries(extras.filter((x) => x.position in pitches)
      .map((x) => [x.position, x.part === NO_NOTE ? null : root.part + x.part - NO_NOTE])))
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
          <KeyboardSwitch value={keyboard} onChange={setKeyboard} />
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <NotesKeyboard
            keyboard={keyboard} lit={lit} note={clamp(noteOf(current))} label={current.label}
            onNote={(n) => setNote(current, n)}
          />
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
          {/* The slider that has the focus keeps it */}
          <div className="notes-chords" role="group" aria-label="Chord" onMouseDown={(e) => e.preventDefault()}>
            <span className="notes-chords-label" aria-hidden="true">CHORD</span>
            {CHORDS.map((group) => (
              <span key={group[0].name} className="notes-chord-group">
                {group.map(({ name, intervals }) => {
                  const fits = highest + Math.max(...intervals) <= 127
                  const held = name === playing
                  return (
                    <button
                      key={name} type="button" className="notes-chord" aria-pressed={held} disabled={!fits && !held}
                      title={held ? 'Click to leave NOTE alone' : !fits ? 'NOTE is too high for this chord'
                        : root.mixed ? `NOTE ${intervals.map((n) => `+${n}`).join(' ')}` : [0, ...intervals].map((n) => noteName(root.byte + n)).join(' ')}
                      onClick={() => setChord(held ? [] : intervals)}
                    >{name}</button>
                  )
                })}
              </span>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <div className="modal-buttons-row">
            <button type="button" className="modal-button" onClick={onClose}>Cancel</button>
            <button
              type="button" className="modal-button modal-clear" title="Back to the track's own notes"
              disabled={rows.every((r) => !r.mixed && r.byDefault)}
              // The slider that has the focus keeps it
              onMouseDown={(e) => e.preventDefault()} onClick={clear}
            >Clear</button>
            <button type="button" className="modal-button notes-apply" disabled={!changes.length} onClick={apply}>Apply</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
