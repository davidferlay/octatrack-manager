import { describe, expect, it } from 'vitest'
import { NO_STEPS, arrowOrigin, clickSelection, rangeSelection, singleSelection } from './stepSelection'

const none = { toggle: false, range: false }
const ctrl = { toggle: true, range: false }
const shift = { toggle: false, range: true }

describe('clickSelection', () => {
  it('a plain click selects one step', () => {
    expect(clickSelection(rangeSelection(0, 3), 6, none)).toEqual({ steps: [6], anchor: 6, last: 6 })
  })

  it('Ctrl adds and removes a step', () => {
    const two = clickSelection(singleSelection(2), 5, ctrl)
    expect(two).toEqual({ steps: [2, 5], anchor: 5, last: 5 })
    expect(clickSelection(two, 2, ctrl)).toEqual({ steps: [5], anchor: 2, last: 2 })
  })

  it('Ctrl on the only selected step empties the selection', () => {
    expect(clickSelection(singleSelection(4), 4, ctrl)).toEqual(NO_STEPS)
  })

  it('Shift selects from the anchor', () => {
    expect(clickSelection(singleSelection(9), 6, shift)).toEqual({ steps: [6, 7, 8, 9], anchor: 9, last: 6 })
  })

  it('Shift with nothing selected is a plain click', () => {
    expect(clickSelection(NO_STEPS, 6, shift)).toEqual({ steps: [6], anchor: 6, last: 6 })
  })

  it('Shift wins over Ctrl', () => {
    expect(clickSelection(singleSelection(1), 3, { toggle: true, range: true })).toEqual({ steps: [1, 2, 3], anchor: 1, last: 3 })
  })
})

describe('arrowOrigin', () => {
  it('from several steps, the last one clicked, Shift-clicks included', () => {
    expect(arrowOrigin(clickSelection(singleSelection(0), 3, shift))).toBe(3)
  })

  it('from one step left, that step, whatever was clicked last', () => {
    // Click 1, Ctrl-click 3, Ctrl-click 1: step 3 alone, 1 clicked last
    const one = clickSelection(clickSelection(singleSelection(1), 3, ctrl), 1, ctrl)
    expect(one.steps).toEqual([3])
    expect(arrowOrigin(one)).toBe(3)
  })

  it('a drag ends where it was released', () => {
    expect(arrowOrigin(rangeSelection(2, 5))).toBe(5)
    expect(arrowOrigin(NO_STEPS)).toBeNull()
  })
})
