import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesModal } from './NotesModal'
import { midiLocks, midiTrack, step } from '../utils/stepFixtures'

/** The part's NOTE page: C3, no extra note unless said */
const part = (over: Partial<Record<number, number>> = {}) =>
  midiTrack({ default_note: 48, part_values: Array.from({ length: 30 }, (_, i) => over[i] ?? (i === 0 ? 48 : 64)) })
const trig = (n: number, midi: Parameters<typeof midiLocks>[0]['midi'] = {}) => step(n, { trigger: true, midi_plocks: midiLocks({ midi }) })

function setup(steps = [trig(0, { note: 60, not2: 68, not3: 71 })], track = part(), focus = 0) {
  const onApply = vi.fn()
  const onClose = vi.fn()
  const { unmount } = render(<NotesModal steps={steps} track={track} focus={focus} onApply={onApply} onClose={onClose} />)
  return { onApply, onClose, unmount, user: userEvent.setup() }
}
const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name })
const toggle = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const slide = (name: string, n: number) => fireEvent.change(slider(name), { target: { value: String(n) } })
/** What each note reads: on or off, then its text */
const read = () => [...document.querySelectorAll('.notes-row')].map((r) =>
  `${r.querySelector('input')!.checked ? 'on' : 'off'} ${r.querySelector('.notes-value')!.textContent}`)
const lit = () => [...document.querySelectorAll('.notes-key.lit')].map((k) => k.getAttribute('data-note'))
const apply = () => screen.getByRole('button', { name: 'Apply' })
/** An extra note's link to NOTE, or NOTE's own: all of them */
const link = (name: string) => screen.getByRole('button', { name: name === 'NOTE' ? 'Extra notes follow NOTE' : `${name} follows NOTE` })
const links = () => ['NOTE', 'NOT2', 'NOT3', 'NOT4'].map((n) => link(n).getAttribute('aria-pressed'))

const KEPT = 'otm.patterns.notesKeyboard'

describe('NotesModal', () => {
  // The keyboard that shows all 128 keys
  beforeEach(() => localStorage.setItem(KEPT, 'outline'))

  it('shows the four notes, each at its place on one keyboard of 128 keys', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Notes' })).toBeInTheDocument()
    expect(read()).toEqual(['on C4', 'on E4+4', 'on G4+7', 'off off'])
    expect(document.querySelectorAll('.notes-key')).toHaveLength(128)
    expect(lit()).toEqual(['C4', 'E4', 'G4'])
    // An extra note that is off waits on NOTE
    expect(['NOTE', 'NOT2', 'NOT3', 'NOT4'].map((n) => slider(n).value)).toEqual(['60', '64', '67', '60'])
    expect(slider('NOT2')).toHaveAttribute('aria-valuetext', 'E4 +4')
    expect(apply()).toBeDisabled()
  })

  it('names no step, which would read as one of the notes; over several steps it says how many', () => {
    const { unmount } = setup()
    expect(document.querySelector('.modal-header')).not.toHaveTextContent(/step/i)
    unmount()
    setup([trig(0), trig(2)])
    expect(document.querySelector('.modal-header')).toHaveTextContent('2 steps selected')
  })

  it.each([[0, 'NOTE'], [3, 'NOT2'], [4, 'NOT3'], [5, 'NOT4']])('opened from position %i, it starts on %s', (focus, label) => {
    setup(undefined, undefined, focus)
    expect(slider(label)).toHaveFocus()
    expect(document.querySelector('.notes-row.active')).toHaveTextContent(label)
  })

  it('a chord set with the sliders is one edit, of the notes that changed alone', async () => {
    const { onApply, onClose, user } = setup()
    slide('NOT2', 63)
    slide('NOT4', 48)
    expect(read()).toEqual(['on C4', 'on D#4+3', 'on G4+7', 'on C3-12'])
    expect(onApply).not.toHaveBeenCalled()
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 67], [5, 52]])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('the extra notes follow NOTE, and are not written for it', async () => {
    const { onApply, user } = setup()
    slide('NOTE', 62)
    expect(read()).toEqual(['on D4', 'on F#4+4', 'on A4+7', 'off off'])
    expect(slider('NOT2').value).toBe('66')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 62]])
  })

  it('unlinked, an extra note keeps its pitch while NOTE moves; the others follow', async () => {
    const { onApply, user } = setup()
    expect(links()).toEqual(['true', 'true', 'true', 'true'])
    await user.click(link('NOT3'))
    expect(links()).toEqual(['mixed', 'true', 'false', 'true'])
    // The link alone changes no note
    expect(apply()).toBeDisabled()
    slide('NOTE', 62)
    expect(read()).toEqual(['on D4', 'on F#4+4', 'on G4+5', 'off off'])
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 62], [4, 69]])
  })

  it("NOTE's link sets them all at once", async () => {
    const { user } = setup()
    expect(link('NOTE').title).toMatch(/^The extra notes follow NOTE when it moves: click to keep their pitch/)
    expect(link('NOT2').title).toMatch(/^NOT2 follows NOTE when it moves: click to keep its pitch/)
    await user.click(link('NOTE'))
    expect(links()).toEqual(['false', 'false', 'false', 'false'])
    slide('NOTE', 58)
    expect(read()).toEqual(['on A#3', 'on E4+6', 'on G4+9', 'off off'])
    // One of them linked: a click links or unlinks the rest with it
    await user.click(link('NOT2'))
    await user.click(link('NOTE'))
    expect(links()).toEqual(['false', 'false', 'false', 'false'])
    await user.click(link('NOTE'))
    expect(links()).toEqual(['true', 'true', 'true', 'true'])
    slide('NOTE', 60)
    expect(read()).toEqual(['on C4', 'on F#4+6', 'on A4+9', 'off off'])
  })

  it('a kept pitch comes back after NOTE crosses it or goes too far', async () => {
    const { user } = setup([trig(0, { note: 60, not2: 68 })])
    await user.click(link('NOT2'))
    // A distance of 0 is no extra note
    slide('NOTE', 64)
    expect(read()[1]).toBe('off off')
    slide('NOTE', 65)
    expect(read()[1]).toBe('on E4-1')
    // 64 semitones up at most: as near as it gets
    slide('NOTE', 0)
    expect(read()[1]).toBe('on D#4+63')
    slide('NOTE', 60)
    expect(read()[1]).toBe('on E4+4')
    expect(apply()).toBeDisabled()
  })

  it('an unlinked note keeps the pitch last given to it, or stays off', async () => {
    const { user } = setup()
    await user.click(link('NOTE'))
    slide('NOT2', 63)
    await user.click(toggle('NOT3'))
    await user.click(toggle('NOT4'))
    slide('NOTE', 55)
    expect(read()).toEqual(['on G3', 'on D#4+8', 'off off', 'on C5+17'])
    // NOTE given back to the track moves as well
    await user.click(toggle('NOTE'))
    expect(read()).toEqual(['off C3default', 'on D#4+15', 'off off', 'on C5+24'])
  })

  it('steps with different notes keep no pitch: the links wait for one NOTE', async () => {
    const { user } = setup([trig(0, { note: 60, not2: 68, not3: 71 }), trig(1, { note: 64, not2: 68, not3: 72 })])
    for (const n of ['NOTE', 'NOT2', 'NOT3', 'NOT4']) expect(link(n)).toBeDisabled()
    slide('NOTE', 62)
    expect(link('NOT2')).toBeEnabled()
    // Not a distance they share
    expect(link('NOT3')).toBeDisabled()
    await user.click(link('NOTE'))
    expect(links()).toEqual(['mixed', 'false', 'true', 'false'])
    slide('NOTE', 60)
    expect(read()).toEqual(['on C4', 'on F#4+6', 'on mixed', 'off off'])
  })

  it('a toggle takes an extra note out and brings it back where it was', async () => {
    const { onApply, user } = setup()
    await user.click(toggle('NOT3'))
    expect(read()[2]).toBe('off off')
    expect(lit()).toEqual(['C4', 'E4'])
    await user.click(toggle('NOT3'))
    expect(read()[2]).toBe('on G4+7')
    // Back to what is held: nothing to write
    expect(apply()).toBeDisabled()
    await user.click(toggle('NOT3'))
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[4, null]])
  })

  it('a note never set starts a chord above NOTE, or below it near the top', async () => {
    const { user, unmount } = setup([trig(0, { note: 60 })])
    for (const n of ['NOT2', 'NOT3', 'NOT4']) await user.click(toggle(n))
    expect(read()).toEqual(['on C4', 'on E4+4', 'on G4+7', 'on C5+12'])
    unmount()
    const high = setup([trig(0, { note: 120 })])
    for (const n of ['NOT2', 'NOT3', 'NOT4']) await high.user.click(toggle(n))
    expect(read()).toEqual(['on C9', 'on G8-5', 'on E8-8', 'on C8-12'])
    high.unmount()
    // As long as the octave above is there: up to G8
    const last = setup([trig(0, { note: 115 })])
    await last.user.click(toggle('NOT4'))
    expect(read()[3]).toBe('on G9+12')
    last.unmount()
    const past = setup([trig(0, { note: 116 })])
    await past.user.click(toggle('NOT4'))
    expect(read()[3]).toBe('on G#7-12')
  })

  it("NOTE off plays the track's note, and the slider locks it", async () => {
    const { onApply, user } = setup()
    await user.click(toggle('NOTE'))
    expect(read()).toEqual(['off C3default', 'on E3+4', 'on G3+7', 'off off'])
    expect(lit()).toEqual(['C3', 'E3', 'G3'])
    await user.click(apply())
    expect(onApply).toHaveBeenLastCalledWith([[0, null]])
    slide('NOTE', 50)
    expect(read()[0]).toBe('on D3')
  })

  it("the track's own NOTE is lit under a chord that locks the extra notes alone", () => {
    setup([trig(0, { not2: 68, not3: 71, not4: 76 })])
    expect(read()).toEqual(['off C3default', 'on E3+4', 'on G3+7', 'on C4+12'])
    expect(lit()).toEqual(['C3', 'E3', 'G3', 'C4'])
  })

  it("an extra note of the track's own shows, and is silenced by a lock at 0", async () => {
    const { onApply, user } = setup([trig(0, { note: 60 })], part({ 3: 67 }))
    expect(read()[1]).toBe('on D#4+3default')
    await user.click(toggle('NOT2'))
    expect(read()[1]).toBe('off off')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 64]])
  })

  it("an extra note of the track's own, silenced on the step, comes back as the track has it", async () => {
    const { onApply, user } = setup([trig(0, { note: 60, not2: 64 })], part({ 3: 67 }))
    expect(read()[1]).toBe('off off')
    await user.click(toggle('NOT2'))
    expect(read()[1]).toBe('on D#4+3')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 67]])
  })

  it("NOTE switched on locks the track's own note", async () => {
    const { onApply, user } = setup([trig(0)])
    expect(read()[0]).toBe('off C3default')
    await user.click(toggle('NOTE'))
    expect(read()[0]).toBe('on C3')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 48]])
  })

  it('an extra note slid onto NOTE is off', async () => {
    const { onApply, user } = setup()
    slide('NOT2', 60)
    expect(read()[1]).toBe('off off')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, null]])
  })

  it('an extra note stays within its reach of NOTE, -64 to +63', () => {
    setup([trig(0, { note: 0, not2: 68 })])
    slide('NOT2', 127)
    expect(read()[1]).toBe('on D#4+63')
    slide('NOTE', 127)
    slide('NOT2', 0)
    expect(read()[1]).toBe('on D#4-64')
  })

  it('says so when NOTE takes an extra note past the keyboard', () => {
    setup([trig(0, { note: 60, not2: 76, not3: 52 })])
    slide('NOTE', 120)
    expect(read()[1]).toBe('on > G9+12')
    // One past the end
    slide('NOTE', 116)
    expect(read()[1]).toBe('on > G9+12')
    slide('NOTE', 115)
    expect(read()[1]).toBe('on G9+12')
    slide('NOTE', 5)
    expect(read()[2]).toBe('on < C-1-12')
    expect(lit()).toEqual(['F-1', 'F0'])
  })

  it('a click on a key sets the note last touched', () => {
    setup()
    const key = (name: string) => document.querySelector(`.notes-key[data-note="${name}"]`)!
    fireEvent.click(key('D4'))
    expect(read()[0]).toBe('on D4')
    fireEvent.focus(slider('NOT4'))
    fireEvent.click(key('A4'))
    expect(read()).toEqual(['on D4', 'on F#4+4', 'on A4+7', 'on A4+7'])
  })

  it('Page Up and Page Down move an octave', () => {
    setup()
    fireEvent.keyDown(slider('NOTE'), { key: 'PageUp' })
    expect(read()[0]).toBe('on C5')
    fireEvent.keyDown(slider('NOT2'), { key: 'PageDown' })
    expect(read()[1]).toBe('on E4-8')
    // No further than the ends of the range
    slide('NOTE', 120)
    fireEvent.keyDown(slider('NOTE'), { key: 'PageUp' })
    expect(read()[0]).toBe('on G9')
    slide('NOTE', 5)
    fireEvent.keyDown(slider('NOTE'), { key: 'PageDown' })
    expect(read()[0]).toBe('on C-1')
  })

  it("a click on a key gives steps that differ one NOTE, and leaves the notes it doesn't set", async () => {
    const { onApply, user } = setup([trig(0, { note: 60, not2: 68 }), trig(1, { note: 64, not2: 71 })])
    expect(read().slice(0, 2)).toEqual(['on mixed', 'on mixed'])
    fireEvent.click(document.querySelector('.notes-key[data-note="D4"]')!)
    expect(read().slice(0, 2)).toEqual(['on D4', 'on mixed'])
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 62]])
  })

  describe('Clear', () => {
    const clear = () => screen.getByRole('button', { name: 'Clear' })

    it('takes every note off the trig, for Apply to write', async () => {
      const { onApply, onClose, user } = setup()
      expect([...document.querySelectorAll('.modal-footer button')].map((b) => b.innerHTML)).toEqual(['Cancel', 'Clear', 'Apply'])
      await user.click(clear())
      expect(read()).toEqual(['off C3default', 'off off', 'off off', 'off off'])
      expect(clear()).toBeDisabled()
      expect(onApply).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      // The slider keeps the keyboard
      expect(slider('NOTE')).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, null], [3, null], [4, null]])
    })

    it("gives the track's own extra notes back", async () => {
      const { user } = setup([trig(0, { note: 60, not2: 64, not3: 71 })], part({ 3: 67 }))
      await user.click(clear())
      expect(read()).toEqual(['off C3default', 'on D#3+3default', 'off off', 'off off'])
    })

    it('waits when the trig holds no note of its own', () => {
      setup([trig(0)], part({ 3: 67 }))
      expect(clear()).toBeDisabled()
    })

    it('over several steps, takes the notes of each', async () => {
      const { onApply, user } = setup([trig(0, { note: 60 }), trig(2, { not2: 68 })])
      await user.click(clear())
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, null], [3, null]])
    })

    it('an unlinked note it took off does not come back when NOTE moves', async () => {
      const { user } = setup()
      await user.click(link('NOT2'))
      await user.click(clear())
      slide('NOTE', 62)
      expect(read()).toEqual(['on D4', 'off off', 'off off', 'off off'])
    })

    it("an unlinked note of the track's own keeps the pitch it has there", async () => {
      const { user } = setup([trig(0, { note: 60, not2: 68 })], part({ 3: 67 }))
      await user.click(link('NOT2'))
      await user.click(clear())
      // D#3, 3 above the track's C3
      slide('NOTE', 50)
      expect(read()[1]).toBe('on D#3+1')
    })
  })

  describe('chords', () => {
    const chord = (name: string) => within(screen.getByRole('group', { name: 'Chord' })).getByRole('button', { name })
    const playing = () => within(screen.getByRole('group', { name: 'Chord' })).queryAllByRole('button', { pressed: true }).map((b) => b.textContent)

    it('a click builds one on NOTE: a single edit, the notes it does not use off', async () => {
      const { onApply, user } = setup([trig(0, { note: 60, not2: 68, not3: 71, not4: 76 })])
      await user.click(chord('min7'))
      expect(read()).toEqual(['on C4', 'on D#4+3', 'on G4+7', 'on A#4+10'])
      expect(lit()).toEqual(['C4', 'D#4', 'G4', 'A#4'])
      await user.click(chord('5'))
      expect(read()).toEqual(['on C4', 'on G4+7', 'off off', 'off off'])
      expect(onApply).not.toHaveBeenCalled()
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 71], [4, null], [5, null]])
    })

    it('the chord that plays is lit, set with the sliders too; a click on it leaves NOTE alone', async () => {
      const { user } = setup()
      expect(playing()).toEqual(['maj'])
      slide('NOT4', 71)
      expect(playing()).toEqual(['maj7'])
      slide('NOT4', 69)
      expect(playing()).toEqual([])
      await user.click(chord('sus4'))
      expect(playing()).toEqual(['sus4'])
      // It follows NOTE, and stays the same chord
      slide('NOTE', 62)
      expect(playing()).toEqual(['sus4'])
      await user.click(chord('sus4'))
      expect(read()).toEqual(['on D4', 'off off', 'off off', 'off off'])
      expect(playing()).toEqual([])
    })

    it("a chord switches NOTE on, at the track's own note", async () => {
      const { onApply, user } = setup([trig(0)])
      await user.click(chord('min7'))
      expect(read()).toEqual(['on C3', 'on D#3+3', 'on G3+7', 'on A#3+10'])
      // Taken off again, the chord leaves NOTE as it is
      await user.click(chord('min7'))
      expect(read()).toEqual(['on C3', 'off off', 'off off', 'off off'])
      await user.click(chord('5'))
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 48], [3, 71]])
    })

    it('over several steps a chord switches NOTE on when they all play the same one', async () => {
      // One holds the track's own note as a lock, the other plays it by default
      const { onApply, user } = setup([trig(0, { note: 48 }), trig(2)])
      await user.click(chord('5'))
      expect(read()[0]).toBe('on C3')
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 48], [3, 71]])
    })

    it('a chord under NOTE is none of the list: NOTE is not its root', () => {
      setup([trig(0, { note: 67, not2: 61, not3: 57 })])
      expect(playing()).toEqual([])
    })

    it('steps with different notes each get the chord on their own', async () => {
      const { onApply, user } = setup([trig(0, { note: 60 }), trig(2, { note: 65, not2: 68 })])
      await user.click(chord('min'))
      expect(read()).toEqual(['on mixed', 'on +3', 'on +7', 'off off'])
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 67], [4, 71]])
    })

    it('a chord that goes past G9 from one of the steps waits for a lower NOTE', () => {
      setup([trig(0, { note: 60 }), trig(2, { note: 117 })])
      expect(chord('min7')).toBeEnabled()
      expect(chord('maj7')).toBeDisabled()
      expect(chord('maj7').title).toBe('NOTE is too high for this chord')
      slide('NOTE', 116)
      expect(chord('maj7')).toBeEnabled()
      expect(chord('maj7').title).toBe('G#8 C9 D#9 G9')
    })

    it("silences the track's own extra notes it does not use", async () => {
      const { onApply, user } = setup([trig(0, { note: 60 })], part({ 5: 76 }))
      await user.click(chord('maj'))
      expect(read()).toEqual(['on C4', 'on E4+4', 'on G4+7', 'off off'])
      await user.click(apply())
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 68], [4, 71], [5, 64]])
    })

    it('an unlinked note keeps the pitch the chord gave it', async () => {
      const { user } = setup()
      await user.click(link('NOT3'))
      await user.click(chord('dim'))
      slide('NOTE', 62)
      expect(read()).toEqual(['on D4', 'on F4+3', 'on F#4+4', 'off off'])
    })

    it('a click on a chord leaves the keyboard to the slider', async () => {
      const { onApply, user } = setup()
      await user.click(chord('min'))
      expect(slider('NOTE')).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(onApply).toHaveBeenCalledExactlyOnceWith([[3, 67]])
    })
  })

  it('steps that differ read mixed, and only the notes touched are written on all', async () => {
    const steps = [trig(0, { note: 60, not2: 68 }), trig(1, { note: 64, not2: 68 }), trig(2, { not2: 68, not3: 71 })]
    const { onApply, user } = setup(steps)
    expect(read()).toEqual(['on mixed', 'on +4', 'on mixed', 'off off'])
    expect(toggle('NOTE').indeterminate).toBe(true)
    expect(toggle('NOT2').indeterminate).toBe(false)
    // Off on some, on for others: a click puts it on all
    await user.click(toggle('NOT3'))
    expect(read()[2]).toBe('on +7')
    expect(toggle('NOT3').indeterminate).toBe(false)
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[4, 71]])
  })

  it('Enter applies from a slider, once something changed', () => {
    const { onApply, onClose } = setup()
    fireEvent.keyDown(slider('NOTE'), { key: 'Enter' })
    expect(onApply).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    slide('NOTE', 61)
    fireEvent.keyDown(slider('NOTE'), { key: 'Enter' })
    expect(onApply).toHaveBeenCalledExactlyOnceWith([[0, 61]])
  })

  it('Enter on a button presses that button, and applies nothing', async () => {
    const { onApply, onClose, user } = setup()
    slide('NOTE', 61)
    link('NOT2').focus()
    await user.keyboard('{Enter}')
    expect(link('NOT2')).toHaveAttribute('aria-pressed', 'false')
    expect(onApply).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a click inside the window leaves it open', () => {
    const { onClose } = setup()
    fireEvent.click(screen.getByRole('dialog', { name: 'Notes' }))
    fireEvent.click(document.querySelector('.modal-header h3')!)
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([
    ['Escape', () => fireEvent.keyDown(slider('NOTE'), { key: 'Escape' })],
    ['Escape from a button', () => { link('NOT2').focus(); fireEvent.keyDown(link('NOT2'), { key: 'Escape' }) }],
    ['the ×', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['a click outside', () => fireEvent.click(document.querySelector('.modal-overlay')!)],
  ])('%s closes it with nothing written', (_, leave) => {
    const { onApply, onClose } = setup()
    slide('NOTE', 61)
    leave()
    expect(onClose).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
  })
})

describe('NotesModal keyboards', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  const display = (name: string) => screen.getByRole('button', { name })
  const shown = () => ['Piano', 'Pads', 'LEDs', 'Outline'].filter((n) => display(n).getAttribute('aria-pressed') === 'true')
  /** The first and last key drawn, and how many */
  const view = () => {
    const keys = [...document.querySelectorAll('.notes-key')].map((k) => k.getAttribute('data-note'))
    return [keys[0], keys[keys.length - 1], keys.length]
  }

  it('starts on the piano, the first of the displays: 3 octaves around the notes', () => {
    setup()
    const names = within(screen.getByRole('group', { name: 'Keyboard display' })).getAllByRole('button').map((b) => b.textContent)
    expect(names).toEqual(['Piano', 'Pads', 'LEDs', 'Outline'])
    expect(shown()).toEqual(['Piano'])
    expect(view()).toEqual(['C3', 'B5', 36])
    expect(lit()).toEqual(['C4', 'E4', 'G4'])
  })

  it('every pad is named, black keys too: with its octave on a C and on the notes that sound', async () => {
    const { user } = setup([trig(0, { note: 61, not2: 68 })])
    await user.click(display('Pads'))
    const names = [...document.querySelectorAll('.notes-key')].map((k) => k.textContent)
    expect(names.slice(0, 12)).toEqual(['C3', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])
    expect(names.slice(12, 18)).toEqual(['C4', 'C#4', 'D', 'D#', 'E', 'F4'])
  })

  it.each([
    ['Piano', ['C3', 'B5', 36]], ['Pads', ['C3', 'B5', 36]], ['LEDs', ['C-1', 'G9', 128]], ['Outline', ['C-1', 'G9', 128]],
  ])('%s shows its keys with the same notes lit, and is what the window opens on next', async (name, keys) => {
    const { user, unmount, onApply } = setup()
    await user.click(display(name))
    expect(shown()).toEqual([name])
    expect(view()).toEqual(keys)
    expect(lit()).toEqual(['C4', 'E4', 'G4'])
    // A display is no edit
    expect(apply()).toBeDisabled()
    expect(onApply).not.toHaveBeenCalled()
    unmount()
    setup()
    expect(shown()).toEqual([name])
    expect(view()).toEqual(keys)
  })

  it('switching keeps the notes set so far and the note being set', async () => {
    const { user } = setup(undefined, undefined, 3)
    slide('NOT2', 63)
    await user.click(display('Pads'))
    expect(read()).toEqual(['on C4', 'on D#4+3', 'on G4+7', 'off off'])
    fireEvent.click(document.querySelector('.notes-key[data-note="F4"]')!)
    expect(read()[1]).toBe('on F4+5')
  })

  it('a kept choice it does not know falls back to the piano', () => {
    localStorage.setItem(KEPT, 'harp')
    setup()
    expect(shown()).toEqual(['Piano'])
  })

  it('with no storage to keep the choice in, it still switches', async () => {
    const refuse = () => { throw new Error('storage is off') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
    const { user } = setup()
    expect(shown()).toEqual(['Piano'])
    await user.click(display('LEDs'))
    expect(shown()).toEqual(['LEDs'])
    expect(view()).toEqual(['C-1', 'G9', 128])
  })

  it('a press on the keys or on the display buttons leaves the focus on the slider', () => {
    setup()
    // Not prevented, a press moves the focus
    for (const pressed of [display('Piano'), document.querySelector('.notes-key')!, document.querySelector('.notes-range')!]) {
      expect(fireEvent.mouseDown(pressed), pressed.className).toBe(false)
    }
    expect(slider('NOTE')).toHaveFocus()
  })

  it.each(['Piano', 'Pads'])('%s: white keys share the width, a black one stands between its two', async (name) => {
    const { user } = setup()
    await user.click(display(name))
    // In white keys from the left end
    const at = [...document.querySelectorAll<HTMLElement>('.notes-key')].map((k) => Math.round(parseFloat(k.style.left) * 21) / 100)
    const octave = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]
    expect(at).toEqual([0, 7, 14].flatMap((c) => octave.map((x) => c + x)))
  })

  it('a key says its name and the note a click sets', () => {
    setup()
    const title = () => document.querySelector('.notes-key[data-note="C#4"]')!.getAttribute('title')
    expect(title()).toBe('C#4: click to set NOTE')
    fireEvent.focus(slider('NOT3'))
    expect(title()).toBe('C#4: click to set NOT3')
  })

  it('Piano names its Cs and the notes that sound; the keyboards of 128 keys have no room for names', async () => {
    const { user } = setup([trig(0, { note: 61, not2: 68 })])
    const names = () => [...document.querySelectorAll('.notes-key')].map((k) => k.textContent).filter(Boolean)
    await user.click(display('Piano'))
    expect(names()).toEqual(['C3', 'C4', 'C#4', 'F4', 'C5'])
    for (const name of ['Outline', 'LEDs']) {
      await user.click(display(name))
      expect(names()).toEqual([])
    }
  })

  it('the 3 octaves hold the note being set, and as many of the others as they can', () => {
    // NOT2 two octaves under NOTE
    const { unmount } = setup([trig(0, { note: 60, not2: 40 })])
    expect(view()).toEqual(['C2', 'B4', 36])
    expect(lit()).toEqual(['C2', 'C4'])
    unmount()
    // Too far apart for one view: the note clicked wins
    const wide = setup([trig(0, { note: 60, not2: 104 })])
    expect(lit()).toEqual(['C4'])
    wide.unmount()
    setup([trig(0, { note: 60, not2: 104 })], part(), 3)
    expect(lit()).toEqual(['E7'])
  })

  it('they stay put while the note moves inside them, and follow it out', () => {
    setup([trig(0, { note: 60 })])
    slide('NOTE', 83)
    expect(view()).toEqual(['C3', 'B5', 36])
    slide('NOTE', 84)
    expect(view()).toEqual(['C5', 'B7', 36])
    // The ends of the range: MIDI stops at G9
    slide('NOTE', 127)
    expect(view()).toEqual(['C7', 'G9', 32])
    slide('NOTE', 0)
    expect(view()).toEqual(['C-1', 'B1', 36])
  })

  it('they go to another note once it is the one being set', () => {
    setup([trig(0, { note: 60, not2: 104 })])
    expect(view()).toEqual(['C3', 'B5', 36])
    fireEvent.focus(slider('NOT2'))
    expect(lit()).toEqual(['E7'])
    fireEvent.focus(slider('NOTE'))
    expect(lit()).toEqual(['C4'])
  })

  it('a note past G9 is on neither the keys nor the strip', () => {
    setup([trig(0, { note: 120, not2: 76 })])
    expect(read()[1]).toBe('on > G9+12')
    expect(lit()).toEqual(['C9'])
    expect([...document.querySelectorAll('.notes-mark')].map((m) => m.getAttribute('data-note'))).toEqual(['C9'])
  })

  it('the strip above shows every note of the range, and moves the 3 octaves', () => {
    setup([trig(0, { note: 60, not2: 104 })])
    const strip = document.querySelector('.notes-range')!
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 1280 } as DOMRect)
    expect([...strip.querySelectorAll('.notes-mark')].map((m) => m.getAttribute('data-note'))).toEqual(['C4', 'E7'])
    // Note 100 is 1000 px along: the octaves around it
    fireEvent.mouseDown(strip, { clientX: 1100, buttons: 1 })
    expect(view()).toEqual(['C6', 'B8', 36])
    expect(lit()).toEqual(['E7'])
    // Dragged past the left end, then a plain move
    fireEvent.mouseMove(strip, { clientX: 90, buttons: 1 })
    expect(view()).toEqual(['C-1', 'B1', 36])
    fireEvent.mouseMove(strip, { clientX: 1100, buttons: 0 })
    expect(view()).toEqual(['C-1', 'B1', 36])
    // The other mouse button is not a drag either
    fireEvent.mouseMove(strip, { clientX: 1100, buttons: 2 })
    expect(view()).toEqual(['C-1', 'B1', 36])
    // Past the right end
    fireEvent.mouseMove(strip, { clientX: 1500, buttons: 1 })
    expect(view()).toEqual(['C7', 'G9', 32])
    // No note moved, and the next one that does brings the view back to it
    expect(read()[0]).toBe('on C4')
    slide('NOTE', 61)
    expect(lit()).toContain('C#4')
  })
})
