/** A value's mark in the pattern grid: its class there, and what it draws */
const MARKS = { condition: '%', repeats: <i className="fas fa-repeat"></i>, timing: 'µ', sample: 'S', plock: 'P' }

/** The mark the grid gives a value, as the icon of its window and of its line in the step menu */
export const TrigMark = ({ of }: { of: keyof typeof MARKS }) =>
  <span className={`trig-mark indicator-${of}`} aria-hidden="true">{MARKS[of]}</span>
