import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearStepsEdit, PatternMenu } from './PatternMenu'
import { step } from '../utils/stepFixtures'
import type { Pattern, TrigStep } from '../context/ProjectsContext'
import type { Clip, Held, Level } from '../utils/patternClipboard'

/** 16 tracks of 64 empty steps, `length` of them shown, with the given steps set on a track */
function pattern(length: number, set: Record<number, Record<number, Partial<TrigStep>>> = {}): Pattern {
  const tracks = Array.from({ length: 16 }, (_, track) => ({
    steps: Array.from({ length: 64 }, (_, n) => step(n, set[track]?.[n])),
  }))
  return { name: 'A01', length, tracks } as unknown as Pattern
}
const TRIG = { trigger: true }

const held = (level: Level, track = 0, steps: number[] = []): Held => ({
  level, from: { bank: 1, pattern: 2, track }, steps, kinds: { main: true, rec: false },
  clip: Promise.resolve({ level: 'pattern', data: null } as Clip),
})

function open(props: Partial<Parameters<typeof PatternMenu>[0]> = {}) {
  const spies = { onCopy: vi.fn(), onPaste: vi.fn(), onClear: vi.fn(), onShift: vi.fn(), onClose: vi.fn() }
  render(
    <PatternMenu
      x={0} y={0} place={{ bank: 0, pattern: 0, track: 0 }} pattern={pattern(16, { 0: { 0: TRIG, 4: TRIG } })}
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
  it('names the steps, the track and the pattern it acts on', () => {
    open({ selected: [0, 4], place: { bank: 0, pattern: 0, track: 9 } })
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Steps 1, 5', 'M2', 'A01'])
  })

  it('copies at each level, in View mode too', async () => {
    const { onCopy } = open({ isEditMode: false })
    for (const name of [/^Copy(?! track| pattern)/, 'Copy track', 'Copy pattern']) await userEvent.click(item(name))
    expect(onCopy.mock.calls).toEqual([['steps'], ['track'], ['pattern']])
  })

  it('names the keys on the step lines, the only ones they act on', () => {
    open()
    const keys = (name: string) => [...screen.getByRole('group', { name }).querySelectorAll('[role=menuitem]')].map((i) => i.textContent)
    expect(keys('Step 1').map((t) => t!.match(/(Ctrl\+[CV]|Delete)$/)?.[0])).toEqual(['Ctrl+C', 'Ctrl+V', 'Delete'])
    for (const name of ['T1', 'A01']) expect(keys(name).join(), name).not.toMatch(/Ctrl|Delete/)
  })

  it('changes nothing in View mode, and says why', () => {
    open({ isEditMode: false, held: held('track') })
    for (const name of [/^Paste$|^Paste /, /^Clear/, /^Shift/]) {
      for (const i of screen.getAllByRole('menuitem', { name })) {
        expect(i).toBeDisabled()
        expect(i).toHaveAttribute('title', 'Edit mode only')
      }
    }
  })

  it('has no step to copy, paste on or clear when none is selected', () => {
    open({ selected: [], held: held('steps', 0, [3]) })
    const steps = group('No step selected')
    expect(steps.getByRole('menuitem', { name: /^Copy/ })).toBeDisabled()
    expect(steps.getByRole('menuitem', { name: /^Paste/ })).toHaveAttribute('title', 'Select a step to paste on')
    expect(steps.getByRole('menuitem', { name: /^Clear/ })).toHaveAttribute('title', 'No trig to clear')
  })

  it('leaves out selected steps past the pattern length', () => {
    open({ selected: [4, 40] })
    expect(screen.getByRole('group', { name: 'Step 5' })).toBeInTheDocument()
  })

  it('pastes at the level that was copied, and only there', async () => {
    const { onPaste } = open({ held: held('track') })
    expect(item('Paste track T1 of B03')).toBeEnabled()
    expect(item('Paste pattern')).toHaveAttribute('title', 'No pattern copied')
    expect(group('Step 1').getByRole('menuitem', { name: /^Paste/ })).toHaveAttribute('title', 'No steps copied')
    await userEvent.click(item('Paste track T1 of B03'))
    expect(onPaste).toHaveBeenCalledTimes(1)
  })

  it('refuses a MIDI track on an audio one', () => {
    open({ held: held('track', 8) })
    expect(item('Paste track M1 of B03')).toBeDisabled()
    expect(item('Paste track M1 of B03')).toHaveAttribute('title', 'A MIDI track cannot go on an audio track')
  })

  it('clears the selected steps, the track or the pattern', async () => {
    const { onClear } = open({ selected: [0, 1, 4] })
    await userEvent.click(group('Steps 1, 2, 5').getByRole('menuitem', { name: /^Clear/ }))
    await userEvent.click(item('Clear track'))
    await userEvent.click(item('Clear pattern'))
    expect(onClear.mock.calls.map(([edit]) => edit)).toEqual([
      expect.objectContaining({ kind: 'trigs', track: 0, steps: [0, 4], place: false }),
      { kind: 'clear_track', track: 0 },
      { kind: 'clear_pattern' },
    ])
  })

  it('clears a pattern whose only trigs are on another track, not the empty track', () => {
    open({ pattern: pattern(16, { 3: { 0: TRIG } }) })
    expect(item('Clear track')).toBeDisabled()
    expect(item('Clear pattern')).toBeEnabled()
  })

  it('shifts the track both ways and stays open for the next one', async () => {
    const { onShift, onClose } = open()
    await userEvent.click(item('Shift right'))
    await userEvent.click(item('Shift left'))
    expect(onShift.mock.calls).toEqual([[true], [false]])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('has nothing to shift on a track with recorder trigs only, but can clear it', () => {
    open({ pattern: pattern(16, { 0: { 0: { recorder: true } } }) })
    expect(item('Shift left')).toBeDisabled()
    expect(item('Shift left')).toHaveAttribute('title', 'No trig to shift')
    expect(item('Clear track')).toBeEnabled()
  })
})
