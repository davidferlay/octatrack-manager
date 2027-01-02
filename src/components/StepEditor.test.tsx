import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { StepAddLock, StepEditor, type StepWindow } from './StepEditor'
import { audioLocks, midiLocks, midiTrack, step, track } from '../utils/stepFixtures'
import type { SampleSlots, TrackInfo, TrigStep } from '../context/ProjectsContext'

// The slot picker has its own tests: here, what it is given and what its choices write
vi.mock('./SlotPickerModal', () => ({
  SlotPickerModal: (p: { pool: string; slots: unknown[]; currentSlotId: number | null; trackLabel: string; partLabel: string
    onPick: (id: number) => void; onDefault: () => void; onClose: () => void }) => (
    <div role="dialog" aria-label="slots" data-pool={p.pool} data-count={p.slots.length} data-current={String(p.currentSlotId)}>
      {p.trackLabel} {p.partLabel}
      <button onClick={() => p.onPick(4)}>assign F005</button>
      <button onClick={p.onDefault}>TRK DEFAULT</button>
      <button onClick={p.onClose}>close</button>
    </div>
  ),
}))

const slot = (slot_id: number, path: string | null) => ({ slot_id, path })
const sampleSlots = {
  flex_slots: [slot(1, '../AUDIO/kick.wav'), slot(2, null)], static_slots: [slot(1, '../AUDIO/pad.wav')],
} as unknown as SampleSlots

interface Opts { on?: TrackInfo; edit?: boolean; busy?: boolean; showRec?: boolean; length?: number; opened?: StepWindow }

/** Holds which window is open, as the Patterns tab does for its menu */
function Panel({ opened, ...props }: Omit<Parameters<typeof StepEditor>[0], 'open' | 'onOpen'> & { opened?: StepWindow }) {
  const [open, setOpen] = useState<StepWindow | null>(opened ?? null)
  return <StepEditor {...props} open={open} onOpen={setOpen} />
}

function setup(steps: TrigStep[], { on = track(), edit = true, busy = false, showRec = false, length = 16, opened }: Opts = {}) {
  const onEdit = vi.fn()
  const ui = (busy: boolean, steps_ = steps) => (
    <Panel steps={steps_} track={on} length={length} showRec={showRec} sampleSlots={sampleSlots} projectPath="/set/project"
      editable={edit} busy={busy} onEdit={onEdit} opened={opened} />
  )
  const view = render(ui(busy))
  return { onEdit, view, user: userEvent.setup(), rerender: (busy: boolean, steps_?: TrigStep[]) => view.rerender(ui(busy, steps_)) }
}

/** What the panel reads, page by page */
const read = () => Object.fromEntries([...document.querySelectorAll('.param-group')].map((g) => [
  g.querySelector('.param-group-heading')!.textContent, [...g.querySelectorAll('.param-item')].map((i) => i.textContent),
]))
const button = (name: string | RegExp) => screen.getByRole('button', { name })
async function pick(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.click(button(label))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: option }))
}

const trig = (n: number, over: Partial<TrigStep> = {}) => step(n, { trigger: true, ...over })

describe('StepEditor: the four trig values', () => {
  it('View mode shows them as text, with no control', () => {
    setup([trig(0, { trig_condition: '1:2', trig_repeats: 2, micro_timing: '+1/32', sample_slot: 1 })], { edit: false })
    expect(read().TRIG).toEqual(['Trig Type: Trigger', 'Condition: 1:2', 'Trig count: 3x', 'Micro-timing: +1/32', 'Sample lock: 1 kick.wav'])
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.queryAllByRole('slider')).toEqual([])
  })

  it('a trig with none of them reads their defaults, the same in Edit mode', () => {
    const { view } = setup([trig(0)], { edit: false })
    const viewed = read()
    expect(viewed.TRIG).toEqual(['Trig Type: Trigger', 'Condition: OFF', 'Trig count: 1x', 'Micro-timing: ON GRID', 'Sample lock: TRK DEFAULT'])
    view.unmount()
    setup([trig(0)])
    expect(read()).toEqual(viewed)
  })

  it('each pick is one edit, on the steps holding a trig alone', async () => {
    // Step 3 holds nothing, step 18 lies past the pattern's end
    const steps = [trig(0), trig(1), step(2), trig(17)]
    const { onEdit, user } = setup(steps)
    const on = { track: 0, steps: [0, 1] }
    await pick(user, 'Condition', 'Fill')
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'condition', ...on, condition: 1 })
    await pick(user, 'Trig count', '3x')
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'trig_count', ...on, count: 3 })
    await user.click(button('Micro-timing'))
    expect(screen.getByRole('dialog', { name: 'Micro-timing' })).toHaveTextContent('Steps 1, 2')
    fireEvent.change(screen.getByRole('slider', { name: 'Micro-timing' }), { target: { value: '-23' } })
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'micro_timing', ...on, offset: -23 })
    expect(onEdit).toHaveBeenCalledTimes(3)
  })

  it.each([['condition', 'Condition'], ['count', 'Trig count'], ['micro', 'Micro-timing'], ['slot', 'slots']] as const)(
    'asked from outside for %s, it opens that window, and no other', async (opened, name) => {
      const { user } = setup([trig(0), step(1)], { opened })
      expect(screen.getAllByRole('dialog').map((d) => d.getAttribute('aria-label'))).toEqual([name])
      expect(screen.getByRole('dialog')).toHaveTextContent('Step 1')
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^close$/i }))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

  it('asked from outside for the notes, it opens them on NOTE, whichever was open last', async () => {
    const { user } = setup([trig(0, { midi_plocks: midiLocks({ midi: { note: 60, not2: 68 } }) })], { on: midiTrack(), opened: 'notes' })
    expect(within(screen.getByRole('dialog', { name: 'Notes' })).getByRole('slider', { name: 'NOTE' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    ['Condition', { trig_condition: 'Fill' }, { kind: 'condition', condition: 0 }],
    ['Trig count', { trig_repeats: 2 }, { kind: 'trig_count', count: 1 }],
  ])('Clear in the %s window takes it off every step, in one edit', async (label, over, edit) => {
    const { onEdit, user } = setup([trig(0, over), trig(1)])
    await user.click(button(label))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ track: 0, steps: [0, 1], ...edit })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each(['Condition', 'Trig count'])('Clear in the %s window waits when there is none', async (label) => {
    const { user } = setup([trig(0)])
    await user.click(button(label))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' })).toBeDisabled()
  })

  it('the condition picker names the steps and sets probabilities and A:B apart', async () => {
    const { user } = setup([trig(0), trig(4)])
    await user.click(button('Condition'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Steps 1, 5')
    expect([...dialog.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Probability', 'A:B'])
    expect(within(dialog).getByRole('button', { name: 'OFF' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('steps that differ read mixed, and any pick evens them out', async () => {
    const { onEdit, user } = setup([trig(0, { trig_condition: 'Fill' }), trig(1)])
    expect(button('Condition')).toHaveTextContent('mixed: Fill, OFF')
    await user.click(button('Condition'))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { pressed: true })).toBeNull()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'OFF' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'condition', track: 0, steps: [0, 1], condition: 0 })
  })

  it.each([
    ['one step', [step(0)], 'No trig on this step'],
    ['several steps', [step(0), step(1)], 'No trigs on these steps'],
    // Step 18 lies past the pattern's end
    ['one step in the pattern', [step(0), trig(17)], 'No trig on this step'],
    ['a recorder trig out of view', [step(0, { recorder: true, recorder_sources: ['INAB'] })], 'Only a recorder trig on this step'],
    ['recorder trigs out of view', [step(0, { recorder: true, recorder_sources: ['INAB'] }), step(1)], 'Only recorder trigs on these steps'],
  ])('with nothing to show it says so, the same in both modes: %s', (_, steps, message) => {
    for (const edit of [false, true]) {
      const { view } = setup(steps, { edit })
      expect(view.container).toHaveTextContent(new RegExp(`^${message}$`))
      expect(document.querySelectorAll('.param-item, button')).toHaveLength(0)
      view.unmount()
    }
  })

  it('a step with anything on it has no such message', () => {
    for (const s of [trig(0), step(0, { slide: true }), step(0, { recorder: true, recorder_sources: ['INAB'] })]) {
      const { view } = setup([s], { showRec: true })
      expect(view.container).not.toHaveTextContent(/No trig|Only/)
      view.unmount()
    }
  })

  it('all of it waits while the step is written', () => {
    setup([trig(0, { audio_plocks: audioLocks({ amp: { atk: 40 } }) })], { busy: true })
    for (const b of screen.getAllByRole('button')) expect(b, b.getAttribute('aria-label')!).toBeDisabled()
    expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('slider')).toHaveAttribute('tabindex', '-1')
  })
})

describe('StepEditor: sample lock', () => {
  it("opens the slot picker on the machine's own pool, the locked slot marked", async () => {
    for (const [machine_type, pool, count] of [['Flex', 'Flex', '2'], ['Static', 'Static', '1']]) {
      const { user, view } = setup([trig(0, { sample_slot: 1 })], { on: track({ machine_type, track_id: 2 }) })
      await user.click(button('Sample lock'))
      const dialog = screen.getByRole('dialog', { name: 'slots' })
      expect(dialog.dataset).toMatchObject({ pool, count, current: '0' })
      expect(dialog).toHaveTextContent('T3 Step 1')
      view.unmount()
    }
  })

  it('writes the slot picked, 1-based, and closes when asked', async () => {
    const { onEdit, user } = setup([trig(0), trig(3)])
    await user.click(button('Sample lock'))
    await user.click(button('assign F005'))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'sample_lock', track: 0, steps: [0, 3], slot: 5 })
    await user.click(button('close'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('TRK DEFAULT removes the lock, and writes nothing where there is none', async () => {
    const locked = setup([trig(0, { sample_slot: 1 })])
    await locked.user.click(button('Sample lock'))
    await locked.user.click(button('TRK DEFAULT'))
    expect(locked.onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'sample_lock', track: 0, steps: [0], slot: null })
    locked.view.unmount()
    const none = setup([trig(0)])
    await none.user.click(button('Sample lock'))
    await none.user.click(button('TRK DEFAULT'))
    expect(none.onEdit).not.toHaveBeenCalled()
  })

  it('steps locking different slots: none is marked, and TRK DEFAULT clears them', async () => {
    const { onEdit, user } = setup([trig(0, { sample_slot: 1 }), trig(1)])
    await user.click(button('Sample lock'))
    expect(screen.getByRole('dialog').dataset.current).toBe('null')
    await user.click(button('TRK DEFAULT'))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'sample_lock', track: 0, steps: [0, 1], slot: null })
  })

  it('a track playing no sample has none', () => {
    for (const on of [track({ machine_type: 'Thru' }), midiTrack()]) {
      const { view } = setup([trig(0)], { on })
      expect(screen.queryByLabelText('Sample lock')).toBeNull()
      view.unmount()
    }
  })
})

describe('StepEditor: parameter locks', () => {
  const ATK = 12
  const atk = (n: number, v: number) => trig(n, { audio_plocks: audioLocks({ amp: { atk: v } }) })
  const slider = () => screen.getByRole('slider')

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('the arrow keys step a lock, written once when they rest', () => {
    const { onEdit } = setup([atk(0, 40), atk(1, 40)])
    for (const key of ['ArrowUp', 'ArrowRight', 'ArrowUp', 'ArrowDown']) fireEvent.keyDown(slider(), { key })
    expect(slider()).toHaveAttribute('aria-valuenow', '42')
    vi.advanceTimersByTime(399)
    expect(onEdit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0, 1], position: ATK, value: 42 })
  })

  it.each([
    ['Shift + arrow', { key: 'ArrowUp', shiftKey: true }, 50], ['PageUp', { key: 'PageUp' }, 50], ['PageDown', { key: 'PageDown' }, 30],
    ['ArrowLeft', { key: 'ArrowLeft' }, 39], ['Home', { key: 'Home' }, 0], ['End', { key: 'End' }, 127],
  ])('%s', (_, key, value) => {
    const { onEdit } = setup([atk(0, 40)])
    fireEvent.keyDown(slider(), key)
    vi.advanceTimersByTime(400)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0], position: ATK, value })
  })

  it("an audio track's first lock is a plain one, where a MIDI track has NOTE", () => {
    const { onEdit } = setup([trig(0, { audio_plocks: audioLocks({ machine: { param1: 64 } }) })])
    fireEvent.keyDown(screen.getByRole('slider', { name: 'PTCH (Pitch)' }), { key: 'ArrowUp' })
    vi.advanceTimersByTime(400)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0], position: 0, value: 65 })
  })

  it('stops at the ends of its range, and coming back to the value held writes nothing', () => {
    const { onEdit } = setup([atk(0, 125)])
    fireEvent.keyDown(slider(), { key: 'PageUp' })
    expect(slider()).toHaveAttribute('aria-valuenow', '127')
    for (const key of ['ArrowDown', 'ArrowDown']) fireEvent.keyDown(slider(), { key })
    vi.advanceTimersByTime(400)
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('leaves other keys alone, and every key while a write lands', () => {
    const { onEdit, rerender } = setup([atk(0, 40)])
    expect(fireEvent.keyDown(slider(), { key: 'a' })).toBe(true)
    rerender(true)
    expect(fireEvent.keyDown(slider(), { key: 'ArrowUp' })).toBe(true)
    vi.advanceTimersByTime(400)
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('a drag up is one edit, on release', () => {
    // jsdom has no pointer capture
    HTMLElement.prototype.setPointerCapture = vi.fn()
    const { onEdit } = setup([atk(0, 40)])
    fireEvent.pointerDown(slider(), { button: 0, clientY: 200 })
    fireEvent.pointerMove(slider(), { clientY: 180 })
    fireEvent.pointerMove(slider(), { clientY: 150 })
    // The whole range (127) is 100 px: 50 px up adds 64
    expect(slider()).toHaveAttribute('aria-valuenow', '104')
    expect(onEdit).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider())
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0], position: ATK, value: 104 })
    // Released: the pointer moving on changes nothing more
    fireEvent.pointerMove(slider(), { clientY: 0 })
    expect(slider()).toHaveAttribute('aria-valuenow', '104')
  })

  it('a press of another button, or with no move, writes nothing', () => {
    HTMLElement.prototype.setPointerCapture = vi.fn()
    const { onEdit } = setup([atk(0, 40)])
    fireEvent.pointerDown(slider(), { button: 2, clientY: 200 })
    fireEvent.pointerMove(slider(), { clientY: 100 })
    fireEvent.pointerUp(slider())
    fireEvent.pointerDown(slider(), { button: 0, clientY: 200 })
    fireEvent.pointerUp(slider())
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('the new value shows until the write settles, then what the bank holds: the old one if it failed', () => {
    const { rerender } = setup([atk(0, 40)])
    fireEvent.keyDown(slider(), { key: 'ArrowUp' })
    vi.advanceTimersByTime(400)
    rerender(true)
    expect(slider()).toHaveTextContent('41')
    rerender(false)
    expect(slider()).toHaveTextContent('40')
  })

  it('× removes the lock from every step, held by all or not', () => {
    const { onEdit } = setup([atk(0, 40), trig(1)])
    expect(slider()).toHaveTextContent('40 (1 of 2)')
    fireEvent.click(button('Remove ATK (Attack) lock'))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0, 1], position: ATK, value: null })
  })

  it('a sliced STRT moves a slice at a time: stored as the slice times two', () => {
    const { onEdit } = setup([trig(0, { audio_plocks: audioLocks({ machine: { param2: 4 } }) })], { on: track({ slice_count: 8 }) })
    expect(slider()).toHaveAccessibleName('STRT (Slice)')
    expect(slider()).toHaveTextContent('3')
    expect(slider()).toHaveAttribute('aria-valuemax', '7')
    fireEvent.keyDown(slider(), { key: 'ArrowUp' })
    expect(slider()).toHaveTextContent('4')
    vi.advanceTimersByTime(400)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0], position: 1, value: 6 })
  })

  it('a lock of named values is picked from a list', () => {
    const { onEdit } = setup([trig(0, { midi_plocks: midiLocks({ arp: [null, null, 0, null, null, null] }) })], { on: midiTrack() })
    fireEvent.click(button('MODE value'))
    const other = within(screen.getByRole('dialog', { name: 'MODE' })).getAllByRole('button', { pressed: false })
      .find((b) => b.classList.contains('picker-option'))!
    fireEvent.click(other)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0], position: 14, value: 1 })
  })

  it('LEN reads as a note length and steps to the next one', () => {
    const { onEdit } = setup([trig(0, { midi_plocks: midiLocks({ midi: { len: 8 } }) })], { on: midiTrack() })
    expect(slider()).toHaveTextContent('8')
    fireEvent.keyDown(slider(), { key: 'ArrowUp' })
    expect(slider()).toHaveTextContent('3/32')
    vi.advanceTimersByTime(400)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0], position: 2, value: 9 })
  })

  it('a CTRL lock is written also where the Part has its control off, and says so', () => {
    const ctrl_on = [false, ...Array<boolean>(11).fill(true)]
    const { onEdit } = setup([trig(0, { midi_plocks: midiLocks({ ctrl1: [63, 5, null, null, null, null] }) })], { on: midiTrack({ ctrl_on }) })
    expect(screen.getByRole('group', { name: 'PB' }).title).toMatch(/^PB is OFF in the Part/)
    expect(screen.getByRole('group', { name: 'AT' })).not.toHaveAttribute('title')
    fireEvent.click(button('Remove PB lock'))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0], position: 18, value: null })
  })
})

describe('StepEditor: the notes of a MIDI trig', () => {
  const note = (n: number, midi: Parameters<typeof midiLocks>[0]['midi']) => trig(n, { midi_plocks: midiLocks({ midi }) })
  const on = midiTrack({ default_note: 48, part_values: Array.from({ length: 30 }, (_, i) => (i ? 64 : 48)) })
  const value = (name: string) => within(document.querySelector<HTMLElement>('.param-grid')!).getByRole('slider', { name })
  const dialog = () => screen.getByRole('dialog', { name: 'Notes' })

  it.each(['NOTE', 'NOT2', 'NOT3', 'NOT4'])('a click on %s opens the one notes window, on that note', async (label) => {
    const { onEdit, user } = setup([note(0, { note: 72, not2: 68, not3: 71, not4: 76 }), step(1), note(2, { note: 72, not2: 68, not3: 71, not4: 76 })], { on })
    await user.click(value(label))
    expect(dialog()).toHaveTextContent('2 steps selected')
    expect(within(dialog()).getByRole('slider', { name: label })).toHaveFocus()
    // Two notes changed, one edit
    fireEvent.change(within(dialog()).getByRole('slider', { name: 'NOTE' }), { target: { value: '60' } })
    await user.click(within(dialog()).getByRole('checkbox', { name: 'NOT4' }))
    await user.click(within(dialog()).getByRole('button', { name: 'Apply' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'notes', track: 8, steps: [0, 2], locks: [[0, 60], [5, null]] })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens from the default note, so a chord needs no lock added first', async () => {
    const { onEdit, user } = setup([trig(0)], { on })
    await user.click(value('NOTE'))
    await user.click(within(dialog()).getByRole('checkbox', { name: 'NOT2' }))
    await user.click(within(dialog()).getByRole('button', { name: 'Apply' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'notes', track: 8, steps: [0], locks: [[3, 68]] })
  })

  it('Enter and Space open it from the keyboard, Escape closes it with nothing written', async () => {
    const { onEdit, user } = setup([note(0, { note: 72 })], { on })
    for (const key of ['{Enter}', ' ']) {
      value('NOTE').focus()
      await user.keyboard(key)
      expect(dialog()).toBeInTheDocument()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).toBeNull()
    }
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('a drag still changes the note and opens nothing; a hand shaking in a click changes nothing', () => {
    HTMLElement.prototype.setPointerCapture = vi.fn()
    const { onEdit } = setup([note(0, { note: 72 })], { on })
    const press = (...ys: number[]) => {
      fireEvent.pointerDown(value('NOTE'), { button: 0, clientY: 200 })
      for (const clientY of ys) fireEvent.pointerMove(value('NOTE'), { clientY })
      fireEvent.pointerUp(value('NOTE'))
      fireEvent.click(value('NOTE'))
    }
    press(190, 180)
    expect(screen.queryByRole('dialog')).toBeNull()
    // Counted from where the drag took: 10 px of 100 for 127 notes. NOTE alone: the others keep their pitch
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'note', track: 8, steps: [0], value: 85 })
    onEdit.mockClear()
    // 3 px are a drag already, back where it was here
    press(197)
    expect(screen.queryByRole('dialog')).toBeNull()
    press(201, 198)
    expect(onEdit).not.toHaveBeenCalled()
    expect(dialog()).toBeInTheDocument()
  })

  it('the arrow keys move NOTE alone too; so does its ×; an extra note and VEL stay plain locks', async () => {
    vi.useFakeTimers()
    try {
      const { onEdit } = setup([note(0, { note: 72, not2: 68, vel: 90 }), note(1, { note: 60, not3: 71 })], { on })
      const press = (name: string, key: string) => { fireEvent.keyDown(value(name), { key }); vi.advanceTimersByTime(400) }
      press('NOTE', 'ArrowUp')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'note', track: 8, steps: [0, 1], value: 73 })
      press('NOT2', 'ArrowUp')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'lock', track: 8, steps: [0, 1], position: 3, value: 69 })
      press('VEL (Velocity)', 'ArrowDown')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'lock', track: 8, steps: [0, 1], position: 1, value: 89 })
      fireEvent.click(button('Remove NOTE lock'))
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'note', track: 8, steps: [0, 1], value: null })
      fireEvent.click(button('Remove NOT2 lock'))
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'lock', track: 8, steps: [0, 1], position: 3, value: null })
      expect(onEdit).toHaveBeenCalledTimes(5)
    } finally { vi.useRealTimers() }
  })

  it('the panel lists the notes first, then LEN, and VEL last, the same in both modes', () => {
    for (const edit of [false, true]) {
      const { view } = setup([note(0, { note: 72, vel: 90, len: 9, not2: 68, not3: 71, not4: 76 })], { on, edit })
      const labels = read().NOTE.map((text: string) => text.split(/[ :]/)[0])
      expect(labels).toEqual(['NOTE', 'NOT2', 'NOT3', 'NOT4', 'LEN', 'VEL'])
      view.unmount()
    }
  })

  it('View mode reads the notes as text, with no window to open', async () => {
    const { user } = setup([note(0, { note: 72, not2: 68 })], { on, edit: false })
    expect(screen.queryAllByRole('slider')).toEqual([])
    await user.click(screen.getByText('NOTE:').parentElement!)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a value with a window says so on hover, one without does not', () => {
    setup([note(0, { note: 72, not4: 76, vel: 90 })], { on })
    for (const name of ['NOTE', 'NOT4']) expect(value(name)).toHaveAttribute('title', 'Drag to move this note alone, click for the notes and chords')
    expect(value('VEL (Velocity)')).not.toHaveAttribute('title')
  })

  it('a drag that comes back to where it started writes nothing and opens nothing', () => {
    HTMLElement.prototype.setPointerCapture = vi.fn()
    const { onEdit } = setup([note(0, { note: 72 })], { on })
    fireEvent.pointerDown(value('NOTE'), { button: 0, clientY: 200 })
    for (const clientY of [190, 170, 190]) fireEvent.pointerMove(value('NOTE'), { clientY })
    fireEvent.pointerUp(value('NOTE'))
    fireEvent.click(value('NOTE'))
    expect(onEdit).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens nothing while the step is written, and other values have no window to open', async () => {
    const busy = setup([note(0, { note: 72 })], { on, busy: true })
    await busy.user.click(value('NOTE'))
    fireEvent.keyDown(value('NOTE'), { key: 'Enter' })
    expect(screen.queryByRole('dialog')).toBeNull()
    busy.view.unmount()
    const { user } = setup([note(0, { note: 72, vel: 90 })], { on })
    expect(value('NOTE')).toHaveAttribute('aria-haspopup', 'dialog')
    expect(value('VEL (Velocity)')).not.toHaveAttribute('aria-haspopup')
    await user.click(value('VEL (Velocity)'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('StepEditor: recorder sources', () => {
  const rec = (n: number, ...recorder_sources: string[]) => step(n, { recorder: true, recorder_sources })
  const sources = () => ['INAB', 'INCD', 'SRC3'].map((name) => button(name).getAttribute('aria-pressed'))

  it('one switch a source; a click writes that source alone', async () => {
    const { onEdit, user } = setup([rec(2, 'INAB', 'SRC3')], { showRec: true })
    expect(screen.getByRole('group', { name: 'Rec Sources' })).toBeInTheDocument()
    expect(sources()).toEqual(['true', 'false', 'true'])
    await user.click(button('INCD'))
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'rec_source', track: 0, steps: [2], source: 1, on: true })
    await user.click(button('SRC3'))
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'rec_source', track: 0, steps: [2], source: 2, on: false })
    expect(onEdit).toHaveBeenCalledTimes(2)
  })

  it("a step's only source stays, and says why", async () => {
    const { onEdit, user } = setup([rec(2, 'INCD')], { showRec: true })
    expect(button('INCD')).toBeDisabled()
    expect(button('INCD')).toHaveAttribute('title', 'INCD: a recorder trig keeps at least one source')
    expect(button('INAB')).toHaveAttribute('title', 'INAB: not recorded, click to record it')
    await user.click(button('INCD'))
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('over steps that differ, a source some record from goes on for all of them', async () => {
    const { onEdit, user } = setup([rec(0, 'INAB', 'INCD'), rec(1, 'INAB'), trig(2), rec(17, 'SRC3')], { showRec: true })
    expect(sources()).toEqual(['true', 'mixed', 'false'])
    expect(button('INCD')).toHaveAttribute('title', 'INCD: recorded by some steps, click to record it')
    // INAB is step 2's only one, so it cannot go off for both
    expect(button('INAB')).toBeDisabled()
    await user.click(button('INCD'))
    // Neither the step without a recorder trig nor the one past the end
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'rec_source', track: 0, steps: [0, 1], source: 1, on: true })
  })

  it('steps holding recorder trigs only have the switches and no trig control, and read the same in View mode', () => {
    const steps = [rec(0, 'INAB'), rec(1, 'INAB', 'INCD')]
    const viewed = setup(steps, { showRec: true, edit: false })
    expect(read()).toEqual({ TRIG: ['Recorder Trig: Yes', 'Rec Sources: mixed: INAB, INAB, INCD'] })
    viewed.view.unmount()
    setup(steps, { showRec: true })
    expect(screen.getByText('Recorder Trig:')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Rec Sources' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Condition')).toBeNull()
  })

  it('a step without a recorder trig has no sources to pick', () => {
    setup([step(0, { trigger: true })], { showRec: true })
    expect(screen.queryByRole('group', { name: 'Rec Sources' })).toBeNull()
  })

  it('View mode reads them as text, and neither mode shows them with the recorder trigs out of view', () => {
    const viewed = setup([rec(0, 'INAB', 'SRC3')], { showRec: true, edit: false })
    expect(read().TRIG).toContain('Rec Sources: INAB, SRC3')
    expect(screen.queryAllByRole('button')).toEqual([])
    viewed.view.unmount()
    for (const edit of [false, true]) {
      const { view } = setup([rec(0, 'INAB')], { edit })
      expect(screen.queryByText('Rec Sources:')).toBeNull()
      view.unmount()
    }
  })

  it('they wait while the step is written', () => {
    setup([rec(0, 'INAB', 'INCD')], { showRec: true, busy: true })
    for (const name of ['INAB', 'INCD', 'SRC3']) expect(button(name)).toBeDisabled()
  })
})

describe('StepAddLock', () => {
  function add(steps: TrigStep[], on = track(), busy = false) {
    const onEdit = vi.fn()
    const view = render(<StepAddLock steps={steps} track={on} length={16} showRec={false} busy={busy} onEdit={onEdit} />)
    return { onEdit, view, user: userEvent.setup() }
  }

  it("offers every parameter under its page, and locks the one picked at the part's value", async () => {
    const { onEdit, user } = add([trig(0), trig(1), step(2)])
    await user.click(button('Add P-Lock'))
    const dialog = screen.getByRole('dialog', { name: 'Add P-Lock' })
    expect([...dialog.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['SRC', 'AMP', 'LFO', 'FX1', 'FX2'])
    await user.click(within(dialog).getByRole('button', { name: 'ATK (Attack)' }))
    // The fixture's part holds 40 + the position
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 0, steps: [0, 1], position: 12, value: 52 })
  })

  it('leaves out what every step locks, not what some do', async () => {
    const locked = { audio_plocks: audioLocks({ amp: { atk: 40 } }) }
    const all = add([trig(0, locked)])
    await all.user.click(button('Add P-Lock'))
    expect(screen.queryByRole('button', { name: 'ATK (Attack)' })).toBeNull()
    all.view.unmount()
    const some = add([trig(0, locked), trig(1)])
    await some.user.click(button('Add P-Lock'))
    expect(button('ATK (Attack)')).toBeInTheDocument()
  })

  it('is not there without a trig to lock, and waits while one is written', () => {
    const none = add([step(0), step(1, { recorder: true })])
    expect(screen.queryByRole('button')).toBeNull()
    none.view.unmount()
    add([trig(0)], track(), true)
    expect(button('Add P-Lock')).toBeDisabled()
  })
})
