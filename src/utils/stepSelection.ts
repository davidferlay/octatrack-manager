// The Patterns tab's selected steps: a set of step numbers shared by every card, the
// step Shift-click selects from, and the step clicked last, which the arrows start from.

export interface StepSelection {
  /** Ascending, no repeats */
  steps: number[]
  /** The last step clicked without Shift */
  anchor: number | null
  /** The last step clicked, Shift-clicks included; where a drag was released */
  last: number | null
}

export const NO_STEPS: StepSelection = { steps: [], anchor: null, last: null }

export function singleSelection(step: number): StepSelection {
  return { steps: [step], anchor: step, last: step }
}

/** Every step from `from` to `to`, both included, `from` the anchor */
export function rangeSelection(from: number, to: number): StepSelection {
  const [lo, hi] = from <= to ? [from, to] : [to, from]
  return { steps: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), anchor: from, last: to }
}

/** Where the arrows move from: a single step as always, otherwise the step clicked last */
export function arrowOrigin(sel: StepSelection): number | null {
  return sel.steps.length === 1 ? sel.steps[0] : sel.last
}

/** A click: plain selects one step, Ctrl (Cmd) adds or removes one, Shift selects from the anchor */
export function clickSelection(sel: StepSelection, step: number, mods: { toggle: boolean; range: boolean }): StepSelection {
  if (mods.range) return sel.anchor === null ? singleSelection(step) : rangeSelection(sel.anchor, step)
  if (!mods.toggle) return singleSelection(step)
  const steps = sel.steps.includes(step)
    ? sel.steps.filter((n) => n !== step)
    : [...sel.steps, step].sort((a, b) => a - b)
  return steps.length ? { steps, anchor: step, last: step } : NO_STEPS
}
