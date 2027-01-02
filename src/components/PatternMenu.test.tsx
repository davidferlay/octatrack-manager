import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearStepsEdit, PatternMenu } from './PatternMenu'
import { step } from '../utils/stepFixtures'
import type { Pattern, TrigStep } from '../context/ProjectsContext'
import type { Clip, Held, Level } from '../utils/patternClipboard'

/** 16 tracks of 64 empty steps, `length` of them shown, with the given steps set on a track */
function pattern(length: number, set: Record<number, Record<number, Partial<TrigStep>>> = {}, machine_type = 'Flex'): Pattern {
  const tracks = Array.from({ length: 16 }, (_, track) => ({
    track_type: track < 8 ? 'Audio' : 'MIDI', machine_type: track < 8 ? machine_type : null,
    steps: Array.from({ length: 64 }, (_, n) => step(n, set[track]?.[n])),
  }))
  return { name: 'A01', length, tracks } as unknown as Pattern
}
const TRIG = { trigger: true }

const held = (level: Level, track = 0, steps: number[] = []): Held => ({
  level, from: { bank: 1, pattern: 2, track }, steps, kinds: { main: true, rec: false },
  clip: Promise.resolve({ level: 'pattern', data: null } as Clip),
})

/** On a card outside its steps, unless said */
function open(props: Partial<Parameters<typeof PatternMenu>[0]> = {}) {
  const spies = { onCopy: vi.fn(), onPaste: vi.fn(), onClear: vi.fn(), onOpen: vi.fn(), onClose: vi.fn() }
  render(
    <PatternMenu
      x={0} y={0} onStep={false} place={{ bank: 0, pattern: 0, track: 0 }} pattern={pattern(16, { 0: { 0: TRIG, 4: TRIG } })}
      selected={[0]} held={null} isEditMode {...spies} {...props}
    />,
  )
  return spies
}
const item = (name: string | RegExp) => screen.getByRole('menuitem', { name })
const group = (name: string) => within(screen.getByRole('group', { name }))

describe('clearStepsEdit', () => {
  it('takes the selected steps that hold something, and shown ones only', () => {
    const p = pattern(16, { 0: { 0: TRIG, 4: TRIG, 16: TRIG, 20: TRIG } })
    expect(clearStepsEdit(p, 0, [0, 1, 4, 16, 20])).toMatchObject({ kind: 'trigs', track: 0, steps: [0, 4], place: false })
    expect(clearStepsEdit(p, 0, [1, 20])).toBeNull()
    expect(clearStepsEdit(p, 1, [0])).toBeNull()
  })
})

describe('PatternMenu', () => {
  const names = () => screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))

  it('on a step, acts on the selected steps alone', () => {
    open({ onStep: true, selected: [0, 4] })
    expect(names()).toEqual(['Steps 1, 5'])
  })

  it('elsewhere on the card, acts on its track and its pattern', () => {
    open({ onStep: false, selected: [0, 4], place: { bank: 0, pattern: 0, track: 9 } })
    expect(names()).toEqual(['M2', 'A01'])
  })

  /** A group's entries, without their icon and keys */
  const lines = (name: string) => group(name).getAllByRole('menuitem')
    .map((i) => [...i.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim())

  it('offers copy, paste and clear of the track and the pattern, and nothing else', () => {
    open()
    expect(lines('T1')).toEqual(['Copy track', 'Paste track', 'Clear track'])
    expect(lines('A01')).toEqual(['Copy pattern', 'Paste pattern', 'Clear pattern'])
  })

  it.each([
    ['a Flex track', 'Flex', 0, ['Condition', 'Trig count', 'Micro-timing', 'Sample lock']],
    ['a Static track', 'Static', 0, ['Condition', 'Trig count', 'Micro-timing', 'Sample lock']],
    // No sample to lock there, as in the step details
    ['a Thru track', 'Thru', 0, ['Condition', 'Trig count', 'Micro-timing']],
    ['a MIDI track', 'Flex', 9, ['Condition', 'Trig count', 'Micro-timing', 'Notes']],
  ])('on a step, offers the windows of its trig after copy, paste and clear: %s', (_, machine, track, windows) => {
    open({ onStep: true, place: { bank: 0, pattern: 0, track }, pattern: pattern(16, { [track]: { 0: TRIG } }, machine) })
    expect(lines('Step 1')).toEqual(['Copy', 'Paste', 'Clear', ...windows])
  })

  it('each opens its window, and carries its mark of the grid', async () => {
    const asked = [
      ['Condition', 'condition', 'condition', '%'], ['Trig count', 'count', 'repeats', ''],
      ['Micro-timing', 'micro', 'timing', 'µ'], ['Sample lock', 'slot', 'sample', 'S'],
    ]
    for (const [name, opened, mark, text] of asked) {
      const { onOpen, onClose } = open({ onStep: true })
      expect(item(name).querySelector(`.indicator-${mark}`)).toHaveTextContent(text)
      expect(!!item(name).querySelector('.indicator-repeats .fa-repeat')).toBe(mark === 'repeats')
      // The mark is not part of the line's name
      expect(item(name)).toHaveAccessibleName(name)
      await userEvent.click(item(name))
      expect(onOpen).toHaveBeenCalledExactlyOnceWith(opened)
      expect(onClose).toHaveBeenCalledOnce()
      cleanup()
    }
  })

  it('Notes opens the notes of a MIDI trig, and needs one', async () => {
    const midi = { onStep: true, place: { bank: 0, pattern: 0, track: 9 }, pattern: pattern(16, { 9: { 0: TRIG } }) }
    const { onOpen } = open(midi)
    expect(item('Notes').querySelector('i')).toHaveClass('fa-music')
    await userEvent.click(item('Notes'))
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('notes')
    cleanup()
    open({ ...midi, selected: [3] })
    expect(item('Notes')).toBeDisabled()
  })

  it('they need a trig among the selected steps', () => {
    const windows = ['Condition', 'Trig count', 'Micro-timing', 'Sample lock']
    open({ onStep: true, selected: [0, 1] })
    for (const name of windows) expect(item(name), name).toBeEnabled()
    cleanup()
    // A recorder trig or a slide alone takes none of them; step 41 is past the pattern's end
    open({ onStep: true, selected: [1, 2, 40], pattern: pattern(16, { 0: { 1: { recorder: true }, 2: { slide: true }, 40: TRIG } }) })
    for (const name of windows) {
      expect(item(name), name).toBeDisabled()
      expect(item(name), name).toHaveAttribute('title', 'No trig to edit')
    }
  })

  it('copies at each level, in View mode too', async () => {
    const { onCopy } = open({ isEditMode: false })
    for (const name of ['Copy track', 'Copy pattern']) await userEvent.click(item(name))
    expect(onCopy.mock.calls).toEqual([['track'], ['pattern']])
    cleanup()
    const step = open({ onStep: true, isEditMode: false })
    await userEvent.click(item(/^Copy/))
    expect(step.onCopy.mock.calls).toEqual([['steps']])
  })

  it('names the keys on the step lines, the only ones they act on', () => {
    const lines = () => screen.getAllByRole('menuitem').map((i) => i.textContent!)
    open({ onStep: true })
    expect(lines().slice(0, 3).map((t) => t.match(/(Ctrl\+[CV]|Delete)$/)?.[0])).toEqual(['Ctrl+C', 'Ctrl+V', 'Delete'])
    cleanup()
    open()
    expect(lines().join()).not.toMatch(/Ctrl|Delete/)
  })

  it.each([true, false])('changes nothing in View mode, and says why (on a step: %s)', (onStep) => {
    open({ onStep, isEditMode: false, held: held('track') })
    for (const name of [/^Paste/, /^Clear/, ...(onStep ? ['Condition', 'Trig count', 'Micro-timing', 'Sample lock'] : [])]) {
      for (const i of screen.getAllByRole('menuitem', { name })) {
        expect(i).toBeDisabled()
        expect(i).toHaveAttribute('title', 'Edit mode only')
      }
    }
  })

  it('leaves out selected steps past the pattern length', () => {
    open({ onStep: true, selected: [4, 40] })
    expect(screen.getByRole('group', { name: 'Step 5' })).toBeInTheDocument()
  })

  it('pastes at the level that was copied, and only there', async () => {
    const { onPaste } = open({ held: held('track') })
    expect(item('Paste track T1 of B03')).toBeEnabled()
    expect(item('Paste pattern')).toHaveAttribute('title', 'No pattern copied')
    await userEvent.click(item('Paste track T1 of B03'))
    expect(onPaste).toHaveBeenCalledTimes(1)
    cleanup()
    open({ onStep: true, held: held('track') })
    expect(item(/^Paste/)).toBeDisabled()
    expect(item(/^Paste/)).toHaveAttribute('title', 'No steps copied')
  })

  it('refuses a MIDI track on an audio one', () => {
    open({ held: held('track', 8) })
    expect(item('Paste track M1 of B03')).toBeDisabled()
    expect(item('Paste track M1 of B03')).toHaveAttribute('title', 'A MIDI track cannot go on an audio track')
  })

  it('clears the selected steps, the track or the pattern', async () => {
    const { onClear } = open()
    await userEvent.click(item('Clear track'))
    await userEvent.click(item('Clear pattern'))
    expect(onClear.mock.calls.map(([edit]) => edit)).toEqual([{ kind: 'clear_track', track: 0 }, { kind: 'clear_pattern' }])
    cleanup()
    const steps = open({ onStep: true, selected: [0, 1, 4] })
    await userEvent.click(item(/^Clear/))
    expect(steps.onClear).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'trigs', track: 0, steps: [0, 4], place: false }))
  })

  it('clears a pattern whose only trigs are on another track, not the empty track', () => {
    open({ pattern: pattern(16, { 3: { 0: TRIG } }) })
    expect(item('Clear track')).toBeDisabled()
    expect(item('Clear pattern')).toBeEnabled()
  })

  it('can clear a track holding recorder trigs only', () => {
    open({ pattern: pattern(16, { 0: { 0: { recorder: true } } }) })
    expect(item('Clear track')).toBeEnabled()
  })
})

describe('PatternMenu with nothing to clear', () => {
  it('a track or a pattern without trigs has no Clear', () => {
    open({ pattern: pattern(16, { 3: { 0: TRIG } }) })
    expect(item('Clear track')).toBeDisabled()
    expect(item('Clear pattern')).toBeEnabled()
    cleanup()
    open({ pattern: pattern(16) })
    expect(item('Clear track')).toBeDisabled()
    expect(item('Clear pattern')).toBeDisabled()
  })
})

describe('PatternMenu on a Mac', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.resetModules() })

  it('names the Cmd keys', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    vi.resetModules()
    const { PatternMenu: OnMac } = await import('./PatternMenu')
    render(
      <OnMac
        x={0} y={0} onStep place={{ bank: 0, pattern: 0, track: 0 }} pattern={pattern(16, { 0: { 0: TRIG } })} selected={[0]} held={null} isEditMode
        onCopy={vi.fn()} onPaste={vi.fn()} onClear={vi.fn()} onOpen={vi.fn()} onClose={vi.fn()}
      />,
    )
    const text = screen.getByRole('menu').textContent
    expect(text).toContain('Cmd+C')
    expect(text).toContain('Cmd+V')
    expect(text).not.toContain('Ctrl')
  })
})
