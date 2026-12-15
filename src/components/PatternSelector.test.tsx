import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatternSelector, ALL_PATTERNS } from './PatternSelector'

describe('PatternSelector', () => {
  it('renders 16 pattern options plus All Patterns', () => {
    render(
      <PatternSelector id="test" value={0} onChange={() => {}} />
    )
    const select = screen.getByRole('combobox')
    const options = select.querySelectorAll('option')
    // 1 "All Patterns" + 16 individual patterns
    expect(options.length).toBe(17)
    expect(options[0].textContent).toBe('All Patterns')
    expect(options[1].textContent).toBe('Pattern 1')
    expect(options[16].textContent).toBe('Pattern 16')
  })

  it('fires onChange with correct pattern index', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(
      <PatternSelector id="test" value={ALL_PATTERNS} onChange={handleChange} />
    )
    const select = screen.getByRole('combobox')
    await user.selectOptions(select, '5')
    expect(handleChange).toHaveBeenCalledWith(5)
  })

  it('marks current pattern as Active', () => {
    render(
      <PatternSelector id="test" value={0} onChange={() => {}} currentPattern={3} />
    )
    const select = screen.getByRole('combobox')
    const options = select.querySelectorAll('option')
    // Pattern 4 (index 3) should be marked Active
    expect(options[4].textContent).toBe('Pattern 4 (Active)')
    // Other patterns should not
    expect(options[1].textContent).toBe('Pattern 1')
    expect(options[5].textContent).toBe('Pattern 5')
  })

  it('marks empty patterns as Empty in the list but not in the closed select', () => {
    const empty = Array.from({ length: 16 }, (_, i) => i !== 0 && i !== 3)
    const { container } = render(
      <PatternSelector id="test" value={4} onChange={() => {}} currentPattern={1} emptyPatterns={empty} />
    )
    const options = screen.getByRole('combobox').querySelectorAll('option')
    expect(options[1].textContent).toBe('Pattern 1')
    expect(options[2].textContent).toBe('Pattern 2 (Active) (Empty)')
    expect(options[4].textContent).toBe('Pattern 4')
    expect(options[5].textContent).toBe('Pattern 5 (Empty)')
    expect(container.querySelector('.select-closed-label')?.textContent).toBe('Pattern 5')
  })

  it('closed select keeps Active and names All Patterns', () => {
    const { container, rerender } = render(
      <PatternSelector id="test" value={1} onChange={() => {}} currentPattern={1} emptyPatterns={Array(16).fill(true)} />
    )
    const closed = () => container.querySelector('.select-closed-label')?.textContent
    expect(closed()).toBe('Pattern 2 (Active)')
    rerender(<PatternSelector id="test" value={ALL_PATTERNS} onChange={() => {}} />)
    expect(closed()).toBe('All Patterns')
  })

  it('ALL_PATTERNS constant equals -1', () => {
    expect(ALL_PATTERNS).toBe(-1)
  })
})
