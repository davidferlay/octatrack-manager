import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MicroTimingModal } from './MicroTimingModal'
import { step } from '../utils/stepFixtures'

const trig = (n: number, micro_timing: string | null = null) => step(n, { trigger: true, micro_timing })

function setup(steps = [trig(4, '+1/32')], length = 16) {
  const onApply = vi.fn()
  const onClose = vi.fn()
  render(<MicroTimingModal steps={steps} length={length} subtitle="Step 5" onApply={onApply} onClose={onClose} />)
  return { onApply, onClose, user: userEvent.setup() }
}
const ruler = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Micro-timing' })
const read = () => document.querySelector('.micro-read')!.textContent
const pin = () => document.querySelector<HTMLElement>('.micro-pin')
const ticks = () => [...document.querySelectorAll<HTMLElement>('.micro-tick')]
const slide = (n: number) => fireEvent.change(ruler(), { target: { value: String(n) } })
const apply = () => screen.getByRole('button', { name: 'Apply' })
const ends = () => [...document.querySelectorAll('.micro-ends span')].map((e) => e.textContent)

describe('MicroTimingModal', () => {
  it('opens on the value held, with the µ of the grid', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Micro-timing' })).toHaveTextContent('Step 5')
    expect(document.querySelector('h3 .indicator-timing')).toHaveTextContent('µ')
    expect(read()).toBe('+1/32')
    expect(ruler().value).toBe('12')
    expect(ruler()).toHaveFocus()
    expect(ruler()).toHaveAttribute('aria-valuetext', '+1/32')
    expect(pin()!.style.left).toBe('75%')
    expect(apply()).toBeDisabled()
  })

  it("draws the Octatrack's ruler: 49 ticks from a step to the next, the same on both sides", () => {
    setup()
    const heights = ticks().map((t) => parseFloat(t.style.height))
    expect(heights).toHaveLength(49)
    expect(heights).toEqual([...heights].reverse())
    // From the grid on: 0, 1/384, 1/192, 1/128, 1/96, 5/384, 1/64, 7/384, 1/48 ... 1/32
    expect(heights.slice(24, 33)).toEqual([100, 7, 19, 60, 30, 7, 72, 7, 42])
    expect([heights[36], heights[48]]).toEqual([85, 100])
  })

  it('reads as the device does wherever it goes, and lights the way from the grid', () => {
    setup()
    for (const [n, text] of [[0, 'ON GRID'], [1, '+1/384'], [-7, '-7/384'], [-15, '-5/128'], [23, '+23/384'], [-23, '-23/384']] as const) {
      slide(n)
      expect(read()).toBe(text)
      expect(ticks().filter((t) => t.classList.contains('on'))).toHaveLength(n ? Math.abs(n) + 1 : 0)
    }
  })

  it('writes nothing before Apply, and nothing when it is back where it was', async () => {
    const { onApply, onClose, user } = setup()
    slide(-5)
    expect(onApply).not.toHaveBeenCalled()
    slide(12)
    expect(apply()).toBeDisabled()
    slide(-5)
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith(-5)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('the arrows at both ends move it a tick, and stop at the last one', async () => {
    const { user } = setup([trig(4, '+11/192')])
    await user.click(screen.getByRole('button', { name: 'Later' }))
    expect(read()).toBe('+23/384')
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Earlier' }))
    expect(read()).toBe('+11/192')
    // The ruler keeps the keyboard
    expect(ruler()).toHaveFocus()
  })

  it('Page Up and Page Down move a 1/64, no further than the ends', () => {
    setup()
    fireEvent.keyDown(ruler(), { key: 'PageUp' })
    expect(read()).toBe('+3/64')
    fireEvent.keyDown(ruler(), { key: 'PageUp' })
    expect(read()).toBe('+23/384')
    fireEvent.keyDown(ruler(), { key: 'PageDown' })
    expect(read()).toBe('+17/384')
  })

  it('a double-click goes back on the grid', async () => {
    const { user } = setup()
    await user.dblClick(ruler())
    expect(read()).toBe('ON GRID')
  })

  it('Clear puts it back on the grid, for Apply to write', async () => {
    const { onApply, onClose, user } = setup()
    const clear = screen.getByRole('button', { name: 'Clear' })
    await user.click(clear)
    expect(read()).toBe('ON GRID')
    expect(clear).toBeDisabled()
    expect(onApply).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    // The ruler keeps the keyboard
    expect(ruler()).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('Clear stands between Cancel and Apply', () => {
    setup()
    expect([...document.querySelectorAll('.modal-footer button')].map((b) => b.innerHTML)).toEqual(['Cancel', 'Clear', 'Apply'])
  })

  it('Clear evens out steps that differ', async () => {
    const { onApply, user } = setup([trig(0, '+1/32'), trig(4)])
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('steps that differ read mixed with no trig on the ruler, until one value is set for all', async () => {
    const { onApply, user } = setup([trig(0, '+1/32'), trig(4)])
    expect(read()).toBe('mixed')
    expect(pin()).toBeNull()
    expect(apply()).toBeDisabled()
    // The grid is where the ruler already waits: a click there counts all the same
    fireEvent.click(ruler())
    expect(read()).toBe('ON GRID')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
  })

  it.each([
    ['one step', [trig(4)], ['Step 4', 'early', 'Step 5', 'late', 'Step 6']],
    ['the first step', [trig(0)], ['Previous step', 'early', 'Step 1', 'late', 'Step 2']],
    ['the last step', [trig(15)], ['Step 15', 'early', 'Step 16', 'late', 'Next step']],
    ['several steps', [trig(1), trig(4)], ['Previous step', 'early', 'Each step', 'late', 'Next step']],
  ])('names the steps around %s', (_, steps, names) => {
    setup(steps)
    expect(ends()).toEqual(names)
  })

  it('an arrow on steps that differ starts from the grid', async () => {
    const { onApply, user } = setup([trig(0, '+1/32'), trig(1)])
    await user.click(screen.getByRole('button', { name: 'Later' }))
    expect(read()).toBe('+1/384')
    await user.click(apply())
    expect(onApply).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('Enter on a button is that button alone', async () => {
    const { onApply, onClose, user } = setup()
    slide(5)
    screen.getByRole('button', { name: 'Clear' }).focus()
    await user.keyboard('{Enter}')
    expect(read()).toBe('ON GRID')
    expect(onClose).not.toHaveBeenCalled()
    screen.getByRole('button', { name: 'Cancel' }).focus()
    await user.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('Enter applies and Escape closes from the ruler, which has the focus', () => {
    const { onApply, onClose } = setup()
    fireEvent.keyDown(ruler(), { key: 'Enter' })
    expect(onApply).not.toHaveBeenCalled()
    slide(0)
    fireEvent.keyDown(ruler(), { key: 'Enter' })
    expect(onApply).toHaveBeenCalledExactlyOnceWith(0)
    fireEvent.keyDown(ruler(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onApply).toHaveBeenCalledOnce()
  })

  it('Cancel, the × and a click outside write nothing; a click inside leaves it open', async () => {
    const { onApply, onClose, user } = setup()
    slide(3)
    await user.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(document.querySelector('.modal-overlay')!)
    expect(onClose).toHaveBeenCalledTimes(3)
    expect(onApply).not.toHaveBeenCalled()
  })
})
