import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConditionModal, TrigCountModal } from './TrigValueModals'
import { CONDITIONS, conditionCode } from '../utils/stepEdits'
import { step } from '../utils/stepFixtures'
import type { TrigStep } from '../context/ProjectsContext'

const trig = (n: number, over: Partial<TrigStep> = {}) => step(n, { trigger: true, ...over })
const button = (name: string) => screen.getByRole('button', { name })
const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name })
const all = (css: string) => [...document.querySelectorAll<HTMLElement>(css)]

describe('TrigCountModal', () => {
  const counted = (n: number, count: number) => trig(n, { trig_repeats: count - 1 })
  function setup(steps = [counted(5, 3)], length = 16) {
    const onApply = vi.fn()
    const onClose = vi.fn()
    const view = render(<TrigCountModal steps={steps} length={length} subtitle="Step 6" onApply={onApply} onClose={onClose} />)
    return { onApply, onClose, view, user: userEvent.setup() }
  }
  /** Where the hits stand on the way to the next step, in % */
  const hits = () => all('.count-hit:not(.gone)').map((h) => Math.round(parseFloat(h.style.left) * 10) / 10)
  const pads = () => [all('.count-pad').map((p) => p.textContent).join(''), all('.count-pad.on').length, all('.count-pad.last').map((p) => p.textContent).join('')]

  it('opens on the count held, its hits evenly spread up to the next step', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Trig count' })).toHaveTextContent('Step 6')
    expect(document.querySelector('h3 .indicator-repeats .fa-repeat')).not.toBeNull()
    expect(hits()).toEqual([0, 33.3, 66.7])
    expect(all('.count-hit.first')).toHaveLength(1)
    expect(pads()).toEqual(['12345678', 3, '3'])
    expect(slider('Trig count')).toHaveFocus()
    expect(slider('Trig count')).toHaveAttribute('aria-valuetext', '3x')
    expect(button('Apply')).toBeDisabled()
  })

  it.each([
    ['one step', [counted(5, 1)], ['Step 6', 'Step 7']],
    ["the pattern's last step", [counted(15, 1)], ['Step 16', 'Next step']],
    ['several steps', [counted(0, 1), counted(5, 1)], ['Each step', 'Next step']],
  ])('names both ends of the way for %s', (_, steps, names) => {
    setup(steps)
    expect(all('.count-ends span').map((e) => e.textContent)).toEqual(names)
  })

  it('every count spreads its hits by a step over the count', () => {
    setup()
    for (let n = 1; n <= 8; n++) {
      fireEvent.change(slider('Trig count'), { target: { value: String(n) } })
      expect(hits()).toEqual(Array.from({ length: n }, (_, i) => Math.round((i / n) * 1000) / 10))
      expect(pads().slice(1)).toEqual([n, String(n)])
    }
  })

  it('1 to 8 on the keyboard set it, Enter applies', async () => {
    const { onApply, onClose, user } = setup()
    await user.keyboard('90a8')
    expect(pads()[2]).toBe('8')
    await user.keyboard('5')
    expect(onApply).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onApply).toHaveBeenCalledExactlyOnceWith(5)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('writes nothing when it is back where it was', async () => {
    const { onApply, onClose, user } = setup()
    await user.keyboard('5')
    expect(button('Apply')).toBeEnabled()
    await user.keyboard('3{Enter}')
    expect(button('Apply')).toBeDisabled()
    expect([onApply.mock.calls, onClose.mock.calls]).toEqual([[], []])
  })

  it('Clear goes back to 1x and leaves the writing to Apply', async () => {
    const { onApply, user } = setup()
    await user.click(button('Clear'))
    expect(pads().slice(1)).toEqual([1, '1'])
    expect(button('Clear')).toBeDisabled()
    expect(slider('Trig count')).toHaveFocus()
    expect(onApply).not.toHaveBeenCalled()
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('steps that differ light nothing, until a pick or Clear evens them out', async () => {
    const differ = [counted(0, 1), counted(1, 4)]
    const { user, view } = setup(differ)
    expect(hits()).toEqual([])
    expect(pads().slice(1)).toEqual([0, ''])
    expect(slider('Trig count')).toHaveAttribute('aria-valuetext', 'mixed')
    expect([button('Apply'), button('Clear')].map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, false])
    // The slider waits on 1: a click there changes nothing of its own, yet it is a pick
    fireEvent.click(slider('Trig count'))
    expect(pads().slice(1)).toEqual([1, '1'])
    expect(button('Apply')).toBeEnabled()
    view.unmount()
    const { onApply } = setup(differ)
    await user.click(button('Clear'))
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(1)
  })

  it.each([
    ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['Cancel', (user: ReturnType<typeof userEvent.setup>) => user.click(button('Cancel'))],
    ['the close button', (user: ReturnType<typeof userEvent.setup>) => user.click(button('Close'))],
    ['a click outside', (user: ReturnType<typeof userEvent.setup>) => user.click(document.querySelector('.modal-overlay')!)],
  ])('%s closes it and writes nothing', async (_, close) => {
    const { onApply, onClose, user } = setup()
    await user.keyboard('5')
    await close(user)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
  })
})

describe('ConditionModal', () => {
  function setup(...held: (string | null)[]) {
    const onApply = vi.fn()
    const onClose = vi.fn()
    const steps = held.map((trig_condition, n) => trig(n, { trig_condition }))
    const view = render(<ConditionModal steps={steps} subtitle="Step 6" onApply={onApply} onClose={onClose} />)
    return { onApply, onClose, view, user: userEvent.setup() }
  }
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })
  const lit = () => screen.getAllByRole<HTMLInputElement>('radio').filter((r) => r.checked).map((r) => r.getAttribute('aria-label'))
  const value = () => document.querySelector('.cond-value')!.textContent
  const says = () => document.querySelector('.cond-says p')!.textContent
  /** The loops it plays on for sure, of the 16 drawn */
  const plays = () => all('.cond-loop').flatMap((l, i) => (l.querySelector<HTMLElement>('i')?.style.opacity === '1' ? [i + 1] : []))
  const chance = (percent: string) => fireEvent.change(slider('Chance'), { target: { value: String(CONDITIONS.indexOf(percent) - 9) } })

  it('offers each of the 64 conditions once, in the order of the Octatrack', () => {
    setup(null)
    const names = screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))
    expect(names).toEqual(CONDITIONS.filter((c) => c !== 'OFF' && !c.endsWith('%')))
    expect([slider('Chance').min, slider('Chance').max]).toEqual(['0', '20'])
    for (const percent of CONDITIONS.filter((c) => c.endsWith('%'))) {
      chance(percent)
      expect(value()).toBe(percent)
      expect(slider('Chance')).toHaveAttribute('aria-valuetext', percent)
    }
  })

  it('opens on the condition held, lit alone, with the keyboard on it', () => {
    setup('2:4')
    expect(screen.getByRole('dialog', { name: 'Condition' })).toHaveTextContent('Step 6')
    expect(document.querySelector('h3 .indicator-condition')).toHaveTextContent('%')
    expect([value(), lit()]).toEqual(['2:4', ['2:4']])
    expect(radio('2:4')).toHaveFocus()
    expect(all('.cond-bar.last')).toEqual([])
    expect(button('Apply')).toBeDisabled()
  })

  it('opens on a chance held, the keyboard on its bars', () => {
    setup('50%')
    expect([value(), lit()]).toEqual(['50%', []])
    expect(slider('Chance')).toHaveFocus()
    expect([all('.cond-bar.on').length, all('.cond-bar.last').map((b) => b.style.height)]).toEqual([11, ['50%']])
  })

  it.each([
    ['Fill', 'Plays while FILL mode is on', []],
    ['NotFill', 'Plays while FILL mode is off', []],
    ['1st', 'Plays the first time only', [1]],
    ['Not1st', 'Plays every time but the first', [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]],
    // The manual's own example (12.13): the second time, the sixth, the tenth
    ['2:4', 'Plays on the 2nd of every 4 loops: 2, 6, 10...', [2, 6, 10, 14]],
    ['1:2', 'Plays on the 1st of every 2 loops: 1, 3, 5...', [1, 3, 5, 7, 9, 11, 13, 15]],
    ['3:3', 'Plays on the 3rd of every 3 loops: 3, 6, 9...', [3, 6, 9, 12, 15]],
    ['8:8', 'Plays on the 8th of every 8 loops: 8, 16, 24...', [8, 16]],
  ])('says what %s does, and on which loops it plays', async (name, text, loops) => {
    const { user } = setup(null)
    await user.click(radio(name))
    expect([value(), says(), plays()]).toEqual([name, text, loops])
  })

  it('a chance is as faint on every loop, no condition plays on all of them', () => {
    setup(null)
    expect([value(), says(), plays().length]).toEqual(['OFF', 'No condition: the trig plays every time', 16])
    chance('25%')
    expect(says()).toBe('25% chance to play, drawn again each time')
    expect(all('.cond-loop i').map((i) => i.style.opacity)).toEqual(Array(16).fill('0.25'))
  })

  it('what depends on FILL or on another trig is drawn as unknown', async () => {
    const { user } = setup(null)
    for (const name of ['Fill', 'NotFill', 'Pre', 'NotPre', 'Nei', 'NotNei']) {
      await user.click(radio(name))
      expect(all('.cond-loop.maybe')).toHaveLength(16)
    }
    await user.click(radio('1st'))
    expect(all('.cond-loop.maybe')).toEqual([])
  })

  it('writes the condition picked last, once, on Apply', async () => {
    const { onApply, onClose, user } = setup(null)
    await user.click(radio('Fill'))
    await user.click(radio('3:8'))
    expect(lit()).toEqual(['3:8'])
    chance('75%')
    expect(lit()).toEqual([])
    await user.click(radio('NotPre'))
    expect(all('.cond-bar.on')).toEqual([])
    expect(onApply).not.toHaveBeenCalled()
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(conditionCode('NotPre'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('a click then Enter applies it', async () => {
    const { onApply, user } = setup(null)
    await user.click(radio('1:2'))
    await user.keyboard('{Enter}')
    expect(onApply).toHaveBeenCalledExactlyOnceWith(conditionCode('1:2'))
  })

  it('a click on the lit one goes back to OFF', async () => {
    const { onApply, user } = setup('Fill')
    await user.click(radio('Fill'))
    expect([value(), lit()]).toEqual(['OFF', []])
    expect(button('Clear')).toBeDisabled()
    await user.click(radio('Fill'))
    expect(value()).toBe('Fill')
    await user.click(radio('Fill'))
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('Clear goes back to OFF and leaves the writing to Apply', async () => {
    const { onApply, user } = setup('99%')
    await user.click(button('Clear'))
    expect([value(), all('.cond-bar.on')]).toEqual(['OFF', []])
    expect(onApply).not.toHaveBeenCalled()
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('steps that differ light nothing, and OFF is a change for them', async () => {
    const { onApply, user } = setup('Fill', null)
    expect([value(), lit(), all('.cond-bar.on'), plays()]).toEqual(['mixed', [], [], []])
    expect([button('Apply'), button('Clear')].map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, false])
    await user.click(button('Clear'))
    await user.click(button('Apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('a click on the bar the slider waits on is a pick', () => {
    setup(null)
    fireEvent.click(slider('Chance'))
    expect(value()).toBe('50%')
  })

  it('the bar under the pointer tells its chance', () => {
    setup(null)
    const bars = document.querySelector<HTMLElement>('.cond-prob')!
    bars.getBoundingClientRect = () => ({ left: 100, width: 210 }) as DOMRect
    fireEvent.mouseMove(bars, { clientX: 100 + 155 })
    expect(all('.cond-tip').map((t) => t.textContent)).toEqual(['87%'])
    fireEvent.mouseLeave(bars)
    expect(all('.cond-tip')).toEqual([])
  })

  it('Escape closes it and writes nothing', async () => {
    const { onApply, onClose, user } = setup('Fill')
    await user.click(radio('1:2'))
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
    expect(within(screen.getByRole('dialog')).queryByLabelText('Search')).toBeNull()
  })
})

describe('the keyboard on the buttons of both windows', () => {
  it.each([
    ['Trig count', TrigCountModal, { trig_repeats: 2 }, 0],
    ['Condition', ConditionModal, { trig_condition: '1:2' }, 0],
  ] as const)('%s: Enter is the button, not Apply, until it is on Apply', async (_, Window, over, cleared) => {
    const onApply = vi.fn()
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<Window steps={[trig(0, over)]} length={16} subtitle="Step 1" onApply={onApply} onClose={onClose} />)
    button('Clear').focus()
    await user.keyboard('{Enter}')
    expect([onApply.mock.calls, onClose.mock.calls]).toEqual([[], []])
    button('Apply').focus()
    await user.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalledOnce()
    expect(onApply).toHaveBeenCalledExactlyOnceWith(Window === TrigCountModal ? 1 : cleared)
  })
})
