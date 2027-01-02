import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { installSelectWheelStepping, installRangeWheelStepping, installToggleWheelStepping, installWheelGuard, useWheelStep } from './wheelStep'

/**
 * The app-wide drop-down stepping. The direction is the one judgement call in here -
 * up is more, the way a wheel works over a volume or a zoom - so it is pinned.
 */
describe('stepping a drop-down with the wheel', () => {
  let uninstall: () => void
  let select: HTMLSelectElement

  const build = (values: string[], chosen = 0, attrs: Partial<HTMLSelectElement> = {}) => {
    select = document.createElement('select')
    for (const v of values) {
      const option = document.createElement('option')
      option.value = v
      option.textContent = v
      select.append(option)
    }
    Object.assign(select, attrs)
    select.selectedIndex = chosen
    document.body.append(select)
    return select
  }

  const wheel = (on: HTMLElement, deltaY: number) => {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    return event
  }

  beforeEach(() => { uninstall = installSelectWheelStepping() })
  afterEach(() => { uninstall(); document.body.innerHTML = '' })

  it('goes to the next value on the way up', () => {
    build(['a', 'b', 'c'], 0)
    wheel(select, -120)
    expect(select.value).toBe('b')
  })

  it('goes back on the way down', () => {
    build(['a', 'b', 'c'], 2)
    wheel(select, 120)
    expect(select.value).toBe('b')
  })

  it('stops at each end rather than wrapping round', () => {
    build(['a', 'b', 'c'], 0)
    wheel(select, 120)
    expect(select.value).toBe('a')
    select.selectedIndex = 2
    wheel(select, -120)
    expect(select.value).toBe('c')
  })

  it('tells the page the value changed, so the app hears it as an ordinary pick', () => {
    build(['a', 'b'], 0)
    let heard: string | null = null
    select.addEventListener('change', e => { heard = (e.target as HTMLSelectElement).value })
    wheel(select, -120)
    expect(heard).toBe('b')
  })

  it('says nothing when the value did not move', () => {
    build(['a', 'b'], 1)
    let fired = 0
    select.addEventListener('change', () => { fired++ })
    wheel(select, -120)
    expect(fired).toBe(0)
  })

  it('keeps the page still while it is stepping a value', () => {
    build(['a', 'b'], 0)
    expect(wheel(select, -120).defaultPrevented).toBe(true)
  })

  /**
   * Once there is nothing left to step to, the wheel goes back to being the page's.
   * Holding it would strand the page whenever a drop-down sat at either end of its
   * list - and on a page made largely of them, that is most of the page.
   */
  it('hands the wheel back at the ends of the list', () => {
    build(['a', 'b'], 1)
    expect(wheel(select, -120).defaultPrevented).toBe(false)
    select.selectedIndex = 0
    expect(wheel(select, 120).defaultPrevented).toBe(false)
  })

  it('leaves the page alone everywhere else', () => {
    const plain = document.createElement('div')
    document.body.append(plain)
    expect(wheel(plain, -120).defaultPrevented).toBe(false)
  })

  it('works from inside the drop-down, where the pointer actually is', () => {
    build(['a', 'b', 'c'], 0)
    wheel(select.options[0], -120)
    expect(select.value).toBe('b')
  })

  it('leaves a disabled drop-down alone', () => {
    build(['a', 'b'], 0, { disabled: true })
    const event = wheel(select, -120)
    expect(select.value).toBe('a')
    expect(event.defaultPrevented).toBe(false)
  })

  /** A list box shows its options already and scrolls through them on its own. */
  it('leaves a list box to scroll itself', () => {
    build(['a', 'b', 'c'], 0, { size: 4 })
    const event = wheel(select, -120)
    expect(select.value).toBe('a')
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a multiple-choice list alone', () => {
    build(['a', 'b'], 0, { multiple: true })
    wheel(select, -120)
    expect(select.value).toBe('a')
  })

  it('steps over an entry that cannot be chosen', () => {
    build(['a', 'b', 'c'], 0)
    select.options[1].disabled = true
    wheel(select, -120)
    expect(select.value).toBe('c')
  })

  it('does nothing for a list with only one entry', () => {
    build(['a'], 0)
    expect(wheel(select, -120).defaultPrevented).toBe(false)
  })

  it('ignores a wheel event that is not going anywhere', () => {
    build(['a', 'b'], 0)
    wheel(select, 0)
    expect(select.value).toBe('a')
  })

  it('stops stepping once it is taken off again', () => {
    build(['a', 'b'], 0)
    uninstall()
    wheel(select, -120)
    expect(select.value).toBe('a')
  })
})

/**
 * Stepping one parameter cell. What answers the wheel is the whole point: a page made
 * of parameters has to stay scrollable, so by default only the cell's own controls
 * take the wheel and everything else stays ordinary scrolling surface.
 */
describe('stepping a parameter with the wheel', () => {
  const cell = () => {
    const node = document.createElement('div')
    node.innerHTML = '<span class="param-label">ATK</span>'
      + '<div class="param-control"><span class="knob"></span></div>'
      + '<input class="param-value" />'
    document.body.append(node)
    return node
  }

  const wheel = (on: HTMLElement, deltaY: number, deltaX = 0) => {
    const event = new WheelEvent('wheel', { deltaY, deltaX, bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    return event
  }

  const attach = (
    step: ((by: 1 | -1) => void) | null,
    within?: string | null,
  ) => {
    const node = cell()
    const { result } = renderHook(
      () => (within === undefined ? useWheelStep(step) : useWheelStep(step, within)),
    )
    const detach = result.current(node) as (() => void) | undefined
    return { node, detach }
  }

  afterEach(() => { document.body.innerHTML = '' })

  it('asks for the next value on the way up', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.param-control')!, -120)
    expect(step).toHaveBeenCalledWith(1)
  })

  it('asks for the previous value on the way down', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.param-control')!, 120)
    expect(step).toHaveBeenCalledWith(-1)
  })

  it('answers over the readout as well as the knob', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.param-value')!, -120)
    expect(step).toHaveBeenCalledWith(1)
  })

  it('answers from inside a control, where the pointer actually is', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.knob')!, -120)
    expect(step).toHaveBeenCalledWith(1)
  })

  it('leaves the name and the gaps as ordinary scrolling surface', () => {
    const step = vi.fn()
    const { node } = attach(step)
    const event = wheel(node.querySelector('.param-label')!, -120)
    expect(step).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('keeps the page still while it is stepping a value', () => {
    const { node } = attach(vi.fn())
    expect(wheel(node.querySelector('.param-control')!, -120).defaultPrevented).toBe(true)
  })

  it('leaves a read-only field alone', () => {
    const { node } = attach(null)
    const event = wheel(node.querySelector('.param-control')!, -120)
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a drop-down to the app-wide stepping, which knows its options', () => {
    const step = vi.fn()
    const { node } = attach(step)
    const control = node.querySelector('.param-control')!
    control.innerHTML = '<select><option>a</option><option>b</option></select>'
    wheel(control.querySelector('select')!, -120)
    expect(step).not.toHaveBeenCalled()
  })

  it('ignores a wheel event that is not going anywhere', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.param-control')!, 0)
    expect(step).not.toHaveBeenCalled()
  })

  it('reads a sideways wheel too, for a trackpad', () => {
    const step = vi.fn()
    const { node } = attach(step)
    wheel(node.querySelector('.param-control')!, 0, -120)
    expect(step).toHaveBeenCalledWith(1)
  })

  it('stops stepping once the element goes away', () => {
    const step = vi.fn()
    const { node, detach } = attach(step)
    detach?.()
    wheel(node.querySelector('.param-control')!, -120)
    expect(step).not.toHaveBeenCalled()
  })

  it('does nothing at all without an element', () => {
    const { result } = renderHook(() => useWheelStep(vi.fn()))
    expect(result.current(null)).toBeUndefined()
  })

  describe('a region that is one control', () => {
    it('answers anywhere inside, since there is nothing else there', () => {
      const step = vi.fn()
      const { node } = attach(step, null)
      wheel(node.querySelector('.param-label')!, -120)
      expect(step).toHaveBeenCalledWith(1)
    })

    it('answers over its own padding, not only over a child', () => {
      const step = vi.fn()
      const { node } = attach(step, null)
      wheel(node, -120)
      expect(step).toHaveBeenCalledWith(1)
    })

    it('still leaves a drop-down inside it alone', () => {
      const step = vi.fn()
      const { node } = attach(step, null)
      node.innerHTML = '<select><option>a</option></select>'
      wheel(node.querySelector('select')!, -120)
      expect(step).not.toHaveBeenCalled()
    })

    it('still keeps the page still', () => {
      const { node } = attach(vi.fn(), null)
      expect(wheel(node, -120).defaultPrevented).toBe(true)
    })
  })

  /**
   * Dragging up and down, which is how a knob is turned everywhere else. Up is more,
   * as the wheel is.
   */
  describe('dragging a value', () => {
    const press = (on: HTMLElement, y: number) => {
      const event = new MouseEvent('pointerdown', {
        clientY: y, button: 0, bubbles: true, cancelable: true,
      }) as PointerEvent
      Object.defineProperty(event, 'pointerId', { value: 1 })
      on.dispatchEvent(event)
      return event
    }
    const moveTo = (on: HTMLElement, y: number) => {
      const event = new MouseEvent('pointermove', {
        clientY: y, bubbles: true, cancelable: true,
      }) as PointerEvent
      Object.defineProperty(event, 'pointerId', { value: 1 })
      on.dispatchEvent(event)
      return event
    }
    const release = (on: HTMLElement, y: number) => {
      const event = new MouseEvent('pointerup', {
        clientY: y, bubbles: true, cancelable: true,
      }) as PointerEvent
      Object.defineProperty(event, 'pointerId', { value: 1 })
      on.dispatchEvent(event)
    }

    it('asks for the next value on the way up', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 96)
      expect(step).toHaveBeenCalledWith(1)
    })

    it('asks for the previous value on the way down', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 104)
      expect(step).toHaveBeenCalledWith(-1)
    })

    it('takes a step for every few pixels, not one per drag', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 88)
      expect(step).toHaveBeenCalledTimes(3)
    })

    it('keeps stepping once the pointer has left a small control, and stops at release', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      // Off the control before the first step, as on a value only a few pixels tall
      moveTo(document.body, 92)
      expect(step).toHaveBeenCalledTimes(2)
      release(document.body, 92)
      moveTo(document.body, 80)
      expect(step).toHaveBeenCalledTimes(2)
    })

    it('a move elsewhere with no press on the control steps nothing', () => {
      const step = vi.fn()
      attach(step)
      moveTo(document.body, 100)
      moveTo(document.body, 60)
      expect(step).not.toHaveBeenCalled()
    })

    it('carries on as the drag goes, without drifting', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 96)
      moveTo(control, 92)
      moveTo(control, 88)
      expect(step).toHaveBeenCalledTimes(3)
      expect(step).toHaveBeenNthCalledWith(3, 1)
    })

    it('answers a change of direction at once', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 92)
      step.mockClear()
      moveTo(control, 96)
      expect(step).toHaveBeenCalledWith(-1)
    })

    it('ignores a movement too small to be a step', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 98)
      expect(step).not.toHaveBeenCalled()
    })

    it('does nothing until the pointer goes down', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      moveTo(control, 50)
      expect(step).not.toHaveBeenCalled()
    })

    it('stops when the pointer comes up', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 96)
      release(control, 96)
      step.mockClear()
      moveTo(control, 50)
      expect(step).not.toHaveBeenCalled()
    })

    it('keeps the readout from being selected while it drags', () => {
      const { node } = attach(vi.fn())
      const value = node.querySelector('.param-value') as HTMLElement
      press(value, 100)
      expect(moveTo(value, 92).defaultPrevented).toBe(true)
    })

    it('leaves the name and the gaps alone', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const label = node.querySelector('.param-label') as HTMLElement
      press(label, 100)
      moveTo(label, 80)
      expect(step).not.toHaveBeenCalled()
    })

    it('leaves a read-only field alone', () => {
      const step = vi.fn()
      const { node } = attach(null)
      const control = node.querySelector('.param-control') as HTMLElement
      press(control, 100)
      moveTo(control, 80)
      expect(step).not.toHaveBeenCalled()
    })

    it('leaves a drop-down to its own stepping', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      control.innerHTML = '<select><option>a</option></select>'
      const select = control.querySelector('select') as HTMLElement
      press(select, 100)
      moveTo(select, 80)
      expect(step).not.toHaveBeenCalled()
    })

    it('ignores a button that is not the main one', () => {
      const step = vi.fn()
      const { node } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      const event = new MouseEvent('pointerdown', {
        clientY: 100, button: 2, bubbles: true, cancelable: true,
      }) as PointerEvent
      Object.defineProperty(event, 'pointerId', { value: 1 })
      control.dispatchEvent(event)
      moveTo(control, 80)
      expect(step).not.toHaveBeenCalled()
    })

    /**
     * A region that is one control - a row of cards - is a surface the pointer may be
     * dragged across, so a swipe there must not quietly move the selection.
     */
    it('is not offered where the whole element is the control', () => {
      const step = vi.fn()
      const { node } = attach(step, null)
      press(node, 100)
      moveTo(node, 80)
      expect(step).not.toHaveBeenCalled()
      // The wheel still works there
      wheel(node, -120)
      expect(step).toHaveBeenCalledWith(1)
    })

    it('a drag is not also a click on what it ends on; a press without a move is', () => {
      vi.useFakeTimers()
      try {
        const { node } = attach(vi.fn())
        const control = node.querySelector('.param-control') as HTMLElement
        const clicked = vi.fn()
        control.addEventListener('click', clicked)
        press(control, 100)
        moveTo(control, 80)
        release(control, 80)
        control.click()
        expect(clicked).not.toHaveBeenCalled()
        // Only the click of that release: the next one counts
        vi.runAllTimers()
        control.click()
        expect(clicked).toHaveBeenCalledTimes(1)
        press(control, 100)
        release(control, 100)
        control.click()
        expect(clicked).toHaveBeenCalledTimes(2)
        // Released elsewhere, no click follows: the next one is a click of its own
        press(control, 100)
        moveTo(control, 80)
        release(control, 80)
        vi.runAllTimers()
        control.click()
        expect(clicked).toHaveBeenCalledTimes(3)
      } finally {
        vi.useRealTimers()
      }
    })

    it('stops dragging once the element goes away', () => {
      const step = vi.fn()
      const { node, detach } = attach(step)
      const control = node.querySelector('.param-control') as HTMLElement
      detach?.()
      press(control, 100)
      moveTo(control, 80)
      expect(step).not.toHaveBeenCalled()
    })
  })

  it('uses the newest step function without being rebound', () => {
    const first = vi.fn()
    const second = vi.fn()
    const node = cell()
    const { result, rerender } = renderHook(
      ({ step }: { step: (by: 1 | -1) => void }) => useWheelStep(step),
      { initialProps: { step: first } },
    )
    const bound = result.current
    bound(node)
    rerender({ step: second })
    expect(result.current).toBe(bound)
    wheel(node.querySelector('.param-control')!, -120)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith(1)
  })
})


/**
 * The app's sliders. They already drag - that is what a slider is - but they ignored
 * the wheel, so the two ways of changing a value disagreed depending on the control.
 */
describe('stepping a slider with the wheel', () => {
  let uninstall: () => void
  let slider: HTMLInputElement

  const build = (attrs: Partial<HTMLInputElement> = {}) => {
    slider = document.createElement('input')
    slider.type = 'range'
    slider.min = '1'
    slider.max = '128'
    slider.value = '10'
    Object.assign(slider, attrs)
    document.body.append(slider)
    return slider
  }

  const wheel = (on: HTMLElement, deltaY: number) => {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    return event
  }

  beforeEach(() => { uninstall = installRangeWheelStepping() })
  afterEach(() => { uninstall(); document.body.innerHTML = '' })

  it('goes up on the way up', () => {
    build()
    wheel(slider, -120)
    expect(slider.value).toBe('11')
  })

  it('goes down on the way down', () => {
    build()
    wheel(slider, 120)
    expect(slider.value).toBe('9')
  })

  it('moves by the slider own step', () => {
    build({ step: '5' })
    wheel(slider, -120)
    expect(slider.value).toBe('15')
  })

  it('stops at the top rather than running off', () => {
    build({ value: '128' })
    wheel(slider, -120)
    expect(slider.value).toBe('128')
  })

  it('stops at the bottom', () => {
    build({ value: '1' })
    wheel(slider, 120)
    expect(slider.value).toBe('1')
  })

  it('hands the wheel back at the ends, so the page is not stranded', () => {
    build({ value: '128' })
    expect(wheel(slider, -120).defaultPrevented).toBe(false)
  })

  it('keeps the page still while it is stepping', () => {
    build()
    expect(wheel(slider, -120).defaultPrevented).toBe(true)
  })

  /** React skips a change whose value matches what it last wrote, so the tracker has
   *  to be bypassed or the component never hears about it. */
  it('tells the page the value changed', () => {
    build()
    const heard: string[] = []
    slider.addEventListener('input', () => heard.push(slider.value))
    slider.addEventListener('change', () => heard.push(slider.value))
    wheel(slider, -120)
    expect(heard).toEqual(['11', '11'])
  })

  it('says nothing when the value did not move', () => {
    build({ value: '128' })
    const heard: string[] = []
    slider.addEventListener('input', () => heard.push(slider.value))
    wheel(slider, -120)
    expect(heard).toEqual([])
  })

  it('leaves a disabled slider alone', () => {
    build({ disabled: true })
    wheel(slider, -120)
    expect(slider.value).toBe('10')
  })

  it('leaves everything that is not a slider alone', () => {
    const text = document.createElement('input')
    text.type = 'text'
    text.value = '10'
    document.body.append(text)
    wheel(text, -120)
    expect(text.value).toBe('10')
  })

  it('ignores a wheel event that is not going anywhere', () => {
    build()
    wheel(slider, 0)
    expect(slider.value).toBe('10')
  })

  it('works from inside the slider, where the pointer actually is', () => {
    build()
    const wrap = document.createElement('div')
    document.body.append(wrap)
    wrap.append(slider)
    wheel(slider, -120)
    expect(slider.value).toBe('11')
  })

  it('stops stepping once it is taken off again', () => {
    build()
    uninstall()
    wheel(slider, -120)
    expect(slider.value).toBe('10')
  })

  /**
   * Two sliders sharing one track are stacked and let the pointer through to their
   * handles, so the wheel arrives at the container. What is under the pointer is what
   * it has to find - and of a stacked pair, the handle the hand is reaching for.
   */
  describe('a pair sharing one track', () => {
    let low: HTMLInputElement
    let high: HTMLInputElement
    let shell: HTMLDivElement

    const at = (el: HTMLElement, left: number, width: number) => {
      el.getBoundingClientRect = () => ({
        left, width, right: left + width, top: 0, bottom: 20, height: 20,
        x: left, y: 0, toJSON: () => ({}),
      }) as DOMRect
    }

    beforeEach(() => {
      shell = document.createElement('div')
      low = build({ value: '10' })
      high = build({ value: '120' })
      shell.append(low, high)
      document.body.append(shell)
      // The track runs 0 to 400, so the handles sit near 28 and 374
      for (const el of [shell, low, high]) at(el, 0, 400)
      // jsdom has no hit testing, so what the pointer is over is stated
      ;(document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] })
        .elementsFromPoint = () => [shell]
    })

    afterEach(() => {
      delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint
    })

    const wheelAt = (x: number, deltaY: number) => {
      const event = new WheelEvent('wheel', {
        deltaY, clientX: x, clientY: 10, bubbles: true, cancelable: true,
      })
      shell.dispatchEvent(event)
    }

    it('moves the near handle when the pointer is by it', () => {
      wheelAt(20, -120)
      expect(low.value).toBe('11')
      expect(high.value).toBe('120')
    })

    it('moves the far handle when the pointer is by that one', () => {
      wheelAt(380, -120)
      expect(high.value).toBe('121')
      expect(low.value).toBe('10')
    })

    it('still steps although the event landed on the container', () => {
      // Neither input is the target: the pointer goes through to the handles
      wheelAt(20, 120)
      expect(low.value).toBe('9')
    })
  })
})

/** A row like Audio / Both / MIDI: a drop-down drawn as buttons */
describe('stepping a row of pick-one buttons with the wheel', () => {
  let uninstall: () => void
  const clicked = vi.fn()

  /** One button a name: `*` marks the chosen ones, `!` the disabled */
  const build = (...names: string[]) => {
    document.body.innerHTML = `<div class="tools-toggle-group">${names.map((n) =>
      `<button class="tools-toggle-btn${n.includes('*') ? ' selected' : ''}"${n.includes('!') ? ' disabled' : ''}>${n.replace(/[*!]/g, '')}</button>`).join('')}</div><p></p>`
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => clicked(b.textContent)))
  }
  const wheel = (deltaY: number, on: Element = document.querySelector('.tools-toggle-group')!) => {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    return event
  }

  beforeEach(() => { clicked.mockClear(); uninstall = installToggleWheelStepping() })
  afterEach(() => { uninstall(); document.body.innerHTML = '' })

  it('picks the next one on the way up, the one before on the way down, and keeps the page still', () => {
    build('Audio', 'Both*', 'MIDI')
    expect(wheel(-100).defaultPrevented).toBe(true)
    expect(clicked).toHaveBeenLastCalledWith('MIDI')
    wheel(100)
    expect(clicked).toHaveBeenLastCalledWith('Audio')
  })

  it('steps over a disabled one', () => {
    build('Audio*', 'Both!', 'MIDI')
    wheel(-100)
    expect(clicked).toHaveBeenCalledExactlyOnceWith('MIDI')
  })

  it('hands the wheel back at the ends, and when it is not going anywhere', () => {
    build('Audio', 'MIDI*')
    expect(wheel(-100).defaultPrevented).toBe(false)
    expect(wheel(0).defaultPrevented).toBe(false)
    expect(clicked).not.toHaveBeenCalled()
  })

  it('leaves a grid of several choices, a row with none and the rest of the page alone', () => {
    build('1*', '2*', '3')
    wheel(-100)
    build('1', '2')
    wheel(-100)
    build('1*', '2')
    wheel(-100, document.querySelector('p')!)
    expect(clicked).not.toHaveBeenCalled()
  })

  it('stops stepping once it is taken off again', () => {
    build('Audio*', 'MIDI')
    uninstall()
    wheel(-100)
    expect(clicked).not.toHaveBeenCalled()
  })
})

/**
 * A page scrolled with the wheel brings fields under a pointer that never went to them.
 * Those stay asleep until the pointer moves onto one and the scrolling has rested.
 */
describe('the wheel while the page scrolls', () => {
  let off: (() => void)[]
  let select: HTMLSelectElement
  let now = 1000

  const turn = (on: HTMLElement, x: number, y: number, deltaY = -120) => {
    const event = new WheelEvent('wheel', { deltaY, clientX: x, clientY: y, bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    return event
  }
  /** A notch over the page, which scrolls */
  const scrollPage = (x: number, y: number) => {
    turn(document.body, x, y)
    document.dispatchEvent(new Event('scroll'))
  }
  const moveTo = (x: number, y: number) =>
    document.body.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }))
  const rest = () => { now += 1000 }

  beforeEach(() => {
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    off = [installWheelGuard(), installSelectWheelStepping()]
    select = document.createElement('select')
    for (const v of ['a', 'b', 'c', 'd']) select.append(new Option(v, v))
    document.body.append(select)
  })
  afterEach(() => {
    off.forEach((f) => f())
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    rest()
  })

  it('a field the page brought under the pointer does not step, and the page scrolls on', () => {
    scrollPage(50, 50)
    expect(turn(select, 50, 50).defaultPrevented).toBe(false)
    expect(select.value).toBe('a')
    // Nor after a rest: the pointer never went to it
    rest()
    turn(select, 50, 50)
    // A hand on the wheel moves the mouse a little
    moveTo(54, 53)
    turn(select, 54, 53)
    expect(select.value).toBe('a')
  })

  it('steps again once the pointer has moved onto it', () => {
    scrollPage(50, 50)
    rest()
    moveTo(50, 70)
    expect(turn(select, 50, 70).defaultPrevented).toBe(true)
    expect(select.value).toBe('b')
    turn(select, 50, 70)
    expect(select.value).toBe('c')
  })

  it('a pointer crossing a field while the page still rolls does not step it', () => {
    scrollPage(50, 50)
    moveTo(50, 90)
    now += 100
    turn(select, 50, 90)
    document.dispatchEvent(new Event('scroll'))
    now += 200
    turn(select, 50, 90)
    expect(select.value).toBe('a')
  })

  it('a wheel that scrolled nothing leaves the fields awake: a list at its end steps back', () => {
    select.value = 'd'
    turn(select, 50, 50)
    turn(document.body, 50, 50)
    turn(select, 50, 50, 120)
    expect(select.value).toBe('c')
  })

  it('a page scrolled by anything else leaves them awake', () => {
    turn(document.body, 50, 50)
    rest()
    document.dispatchEvent(new Event('scroll'))
    turn(select, 50, 50)
    expect(select.value).toBe('b')
  })

  it('covers a parameter of the Parts editor too', () => {
    const step = vi.fn()
    const { result } = renderHook(() => useWheelStep(step, null))
    result.current(select.parentElement!.appendChild(document.createElement('div')))
    const field = document.body.lastElementChild as HTMLElement
    scrollPage(50, 50)
    turn(field, 50, 50)
    expect(step).not.toHaveBeenCalled()
    rest()
    moveTo(80, 50)
    turn(field, 80, 50)
    expect(step).toHaveBeenCalledWith(1)
  })
})

describe('one turn of the wheel steps one field', () => {
  let uninstall: (() => void)[]
  beforeEach(() => { uninstall = [installSelectWheelStepping(), installRangeWheelStepping(), installToggleWheelStepping()] })
  afterEach(() => { uninstall.forEach((u) => u()); document.body.innerHTML = '' })

  const turn = (on: Element) => on.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))

  it('a turn a control took on its own is not taken again', () => {
    document.body.innerHTML = `<div id="own">
      <select><option>a</option><option selected>b</option><option>c</option></select>
      <input type="range" min="0" max="10" value="5">
      <div class="tools-toggle-group"><button class="tools-toggle-btn selected">a</button><button class="tools-toggle-btn">b</button></div>
    </div>`
    const [select, slider, toggle] = [document.querySelector('select')!, document.querySelector('input')!, document.querySelector('button')!]
    const clicked = vi.fn()
    document.querySelectorAll('button')[1].addEventListener('click', clicked)
    const own = (e: Event) => e.preventDefault()
    const box = document.querySelector('#own')!
    box.addEventListener('wheel', own)
    for (const on of [select, slider, toggle]) turn(on)
    expect([select.value, slider.value, clicked.mock.calls.length]).toEqual(['b', '5', 0])
    box.removeEventListener('wheel', own)
    for (const on of [select, slider, toggle]) turn(on)
    expect([select.value, slider.value, clicked.mock.calls.length]).toEqual(['c', '6', 1])
  })

  it('a slider that names no bounds goes from 0 to 100', () => {
    document.body.innerHTML = '<input type="range" value="99">'
    const slider = document.querySelector('input')!
    turn(slider)
    expect(slider.value).toBe('100')
    expect(turn(slider)).toBe(true)
    expect(slider.value).toBe('100')
  })
})
