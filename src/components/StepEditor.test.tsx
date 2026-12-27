import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StepAddLock, StepEditor } from './StepEditor'
import { audioLocks, midiLocks, midiTrack, step, track } from '../utils/stepFixtures'
import { WAITS_ON_DEVICE } from '../utils/stepEdits'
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

interface Opts { on?: TrackInfo; edit?: boolean; busy?: boolean; showRec?: boolean; length?: number }

function setup(steps: TrigStep[], { on = track(), edit = true, busy = false, showRec = false, length = 16 }: Opts = {}) {
  const onEdit = vi.fn()
  const ui = (busy: boolean, steps_ = steps) => (
    <StepEditor steps={steps_} track={on} length={length} showRec={showRec} sampleSlots={sampleSlots} projectPath="/set/project"
      editable={edit} busy={busy} onEdit={onEdit} />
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
    expect(viewed.TRIG).toEqual(['Trig Type: Trigger', 'Condition: NONE', 'Trig count: 1x', 'Micro-timing: 0', 'Sample lock: TRK DEFAULT'])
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
    await pick(user, 'Micro-timing', '-23/384')
    expect(onEdit).toHaveBeenLastCalledWith({ kind: 'micro_timing', ...on, offset: -23 })
    expect(onEdit).toHaveBeenCalledTimes(3)
  })

  it('the condition picker names the steps and sets probabilities and A:B apart', async () => {
    const { user } = setup([trig(0), trig(4)])
    await user.click(button('Condition'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Steps 1, 5')
    expect([...dialog.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Probability', 'A:B'])
    expect(within(dialog).getByRole('button', { name: 'NONE' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('steps that differ read mixed, and any pick evens them out', async () => {
    const { onEdit, user } = setup([trig(0, { trig_condition: 'Fill' }), trig(1)])
    expect(button('Condition')).toHaveTextContent('mixed: Fill, NONE')
    await user.click(button('Condition'))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { pressed: true })).toBeNull()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'NONE' }))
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

  it('locks waiting on a device check read as text and say so', () => {
    setup([trig(0, { midi_plocks: midiLocks({ midi: { len: 9 }, ctrl1: [63, null, null, null, null, null] }) })], { on: midiTrack() })
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
    for (const label of ['LEN (Length):', 'PB:']) expect(screen.getByText(label).parentElement).toHaveAttribute('title', WAITS_ON_DEVICE)
  })
})

describe('StepEditor: the notes of a MIDI trig', () => {
  const note = (n: number, midi: Parameters<typeof midiLocks>[0]['midi']) => trig(n, { midi_plocks: midiLocks({ midi }) })
  const on = midiTrack({ default_note: 48 })
  const slider = (name: string) => screen.getByRole('slider', { name })
  const picker = (name: string) => screen.getByRole('dialog', { name })
  const labels = (el: Element) => [...el.querySelectorAll('.picker-option')].map((c) => c.textContent)

  it('a click on NOTE opens every note, an octave a line, and a pick writes it', async () => {
    const { onEdit, user } = setup([note(0, { note: 72 }), note(2, { note: 72 })], { on })
    await user.click(slider('NOTE'))
    expect(picker('NOTE')).toHaveTextContent('Steps 1, 3')
    expect(labels(picker('NOTE'))).toHaveLength(128)
    expect(labels(picker('NOTE')).slice(12, 24)).toEqual(['C0', 'C#0', 'D0', 'D#0', 'E0', 'F0', 'F#0', 'G0', 'G#0', 'A0', 'A#0', 'B0'])
    expect(picker('NOTE').querySelector<HTMLElement>('.picker-options')!.style.gridTemplateColumns).toMatch(/^repeat\(12,/)
    expect(within(picker('NOTE')).getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['C5'])
    await user.click(within(picker('NOTE')).getByRole('button', { name: 'F#3' }))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0, 2], position: 0, value: 54 })
    expect(screen.queryByRole('dialog')).toBeNull()
    // The pick shows while its write lands
    expect(slider('NOTE')).toHaveTextContent('F#3')
  })

  it.each([['NOT2', 'not2', 3], ['NOT3', 'not3', 4], ['NOT4', 'not4', 5]] as const)(
    '%s opens its offsets from NOTE, 0 apart as no extra note', async (label, key, position) => {
      const { onEdit, user } = setup([note(0, { [key]: 71 })], { on })
      await user.click(slider(label))
      const groups = [...picker(label).querySelectorAll('.picker-group')].map((g) => [g.querySelector('h4')!.textContent, labels(g)] as const)
      expect(groups.map(([name, of]) => [name, of.length, of[0], of[of.length - 1]])).toEqual([
        ['No extra note', 1, '0', '0'], ['Above NOTE', 63, '1', '63'], ['Below NOTE', 64, '-1', '-64'],
      ])
      expect(within(picker(label)).getByRole('button', { pressed: true })).toHaveTextContent(/^7$/)
      await user.click(within(picker(label)).getByRole('button', { name: '-12' }))
      expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0], position, value: 52 })
    })

  it('no card is lit for steps that differ or a default note, so every pick writes', async () => {
    for (const steps of [[note(0, { note: 72 }), note(1, { note: 60 })], [note(0, { note: 72 }), trig(1)], [trig(0)]]) {
      const { onEdit, user, view } = setup(steps, { on })
      await user.click(slider('NOTE'))
      expect(within(picker('NOTE')).queryByRole('button', { pressed: true })).toBeNull()
      await user.click(within(picker('NOTE')).getByRole('button', { name: 'C3' }))
      expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: steps.map((s) => s.step), position: 0, value: 48 })
      view.unmount()
    }
  })

  it('Enter and Space open it from the keyboard, Escape closes it with nothing written', async () => {
    const { onEdit, user } = setup([note(0, { note: 72 })], { on })
    for (const key of ['{Enter}', ' ']) {
      slider('NOTE').focus()
      await user.keyboard(key)
      expect(picker('NOTE')).toBeInTheDocument()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).toBeNull()
    }
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('a drag still changes the note and opens nothing; a hand shaking in a click changes nothing', () => {
    HTMLElement.prototype.setPointerCapture = vi.fn()
    const { onEdit } = setup([note(0, { note: 72 })], { on })
    const press = (...ys: number[]) => {
      fireEvent.pointerDown(slider('NOTE'), { button: 0, clientY: 200 })
      for (const clientY of ys) fireEvent.pointerMove(slider('NOTE'), { clientY })
      fireEvent.pointerUp(slider('NOTE'))
      fireEvent.click(slider('NOTE'))
    }
    press(190, 180)
    expect(screen.queryByRole('dialog')).toBeNull()
    // Counted from where the drag took: 10 px of 100 for 127 notes
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'lock', track: 8, steps: [0], position: 0, value: 85 })
    onEdit.mockClear()
    press(201, 198)
    expect(onEdit).not.toHaveBeenCalled()
    expect(picker('NOTE')).toBeInTheDocument()
  })

  it('opens nothing while the step is written, and other values have no list to open', async () => {
    const busy = setup([note(0, { note: 72 })], { on, busy: true })
    await busy.user.click(slider('NOTE'))
    fireEvent.keyDown(slider('NOTE'), { key: 'Enter' })
    expect(screen.queryByRole('dialog')).toBeNull()
    busy.view.unmount()
    const { user } = setup([note(0, { note: 72, vel: 90 })], { on })
    expect(slider('NOTE')).toHaveAttribute('aria-haspopup', 'dialog')
    expect(slider('VEL (Velocity)')).not.toHaveAttribute('aria-haspopup')
    await user.click(slider('VEL (Velocity)'))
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
