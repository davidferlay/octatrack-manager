import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PickerButton, PickerModal, type PickerOption } from './PickerModal'

const options = (n: number, over: (i: number) => Partial<PickerOption<number>> = () => ({})): PickerOption<number>[] =>
  Array.from({ length: n }, (_, i) => ({ value: i, label: `Value ${i + 1}`, ...over(i) }))

function open(props: Partial<React.ComponentProps<typeof PickerModal<number>>> = {}) {
  const onPick = vi.fn()
  const onClose = vi.fn()
  const view = render(<PickerModal title="Pick" options={options(3)} value={0} onPick={onPick} onClose={onClose} {...props} />)
  return { onPick, onClose, view, user: userEvent.setup(), dialog: screen.getByRole('dialog') }
}
const cards = (within_: HTMLElement) => [...within_.querySelectorAll('.picker-option')].map((c) => c.textContent)
const columns = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>('.picker-options')!.style.gridTemplateColumns

describe('PickerModal', () => {
  it('names what it picks and what it acts on, and lights the held value alone', () => {
    const { dialog } = open({ title: 'Condition', icon: 'fa-code-branch', subtitle: 'Steps 1, 2' })
    expect(dialog).toHaveAccessibleName('Condition')
    expect(within(dialog).getByRole('heading', { name: 'Condition' }).querySelector('i')).toHaveClass('fa-code-branch')
    expect(dialog).toHaveTextContent('Steps 1, 2')
    expect(within(dialog).getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['Value 1'])
    // The held card takes the focus, so the keyboard starts from it
    expect(within(dialog).getByRole('button', { name: 'Value 1' })).toHaveFocus()
  })

  it('no card is lit when the steps differ', () => {
    const { dialog } = open({ value: null })
    expect(within(dialog).queryByRole('button', { pressed: true })).toBeNull()
  })

  it('a click picks and closes', async () => {
    const { user, onPick, onClose } = open()
    await user.click(screen.getByRole('button', { name: 'Value 3' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(2)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('the held value is no change: it closes and writes nothing', async () => {
    const { user, onPick, onClose } = open()
    await user.click(screen.getByRole('button', { name: 'Value 1' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onPick).not.toHaveBeenCalled()
  })

  it.each([
    ['the close button', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['a click outside', async (user: ReturnType<typeof userEvent.setup>) => user.click(document.querySelector('.modal-overlay')!)],
  ])('%s closes and picks nothing', async (_, close) => {
    const { user, onPick, onClose } = open()
    await close(user)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('Clear picks the value it goes back to, in one click', async () => {
    const { user, onPick, onClose, dialog } = open({ value: 2, clear: 0 })
    expect([...dialog.querySelectorAll('.modal-footer button')].map((b) => b.textContent)).toEqual(['Cancel', 'Clear'])
    expect(screen.getByRole('button', { name: 'Clear' })).toHaveAttribute('title', 'Back to Value 1')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(0)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('Clear waits on the value it goes back to, and evens out steps that differ', async () => {
    const { view } = open({ value: 0, clear: 0 })
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled()
    view.unmount()
    const { user, onPick } = open({ value: null, clear: 0 })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('Cancel closes and picks nothing', async () => {
    const { user, onPick, onClose } = open({ value: 2, clear: 0 })
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('a list with nothing to go back to has no Clear', () => {
    const { dialog } = open()
    expect(dialog.querySelector('.modal-footer')).toBeNull()
  })

  it('a click in the window, off its cards, leaves it open', async () => {
    const { user, dialog, onClose } = open()
    await user.click(dialog.querySelector('.modal-body')!)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('options show under their groups, in order', () => {
    const { dialog } = open({ options: options(5, (i) => ({ group: i === 0 ? undefined : i < 3 ? 'SRC' : 'AMP' })) })
    const groups = [...dialog.querySelectorAll<HTMLElement>('.picker-group')]
    expect(groups.map((g) => g.querySelector('h4')?.textContent)).toEqual([undefined, 'SRC', 'AMP'])
    expect(groups.map(cards)).toEqual([['Value 1'], ['Value 2', 'Value 3'], ['Value 4', 'Value 5']])
  })

  it('lines are even: 7 cards at most, 15 on three lines of 5, or as many as asked', () => {
    for (const [n, asked, cols] of [[3, undefined, 3], [7, undefined, 7], [8, undefined, 4], [15, undefined, 5], [8, 4, 4], [3, 2, 2]] as const) {
      const { dialog, view } = open({ options: options(n), columns: asked })
      expect(columns(dialog), `${n} options`).toMatch(new RegExp(`^repeat\\(${cols},`))
      view.unmount()
    }
  })

  it("the four Parts stand in the device's cross: 1 on top, 4 and 2, then 3", () => {
    const { dialog } = open({ options: options(4), cross: true })
    expect(cards(dialog.querySelector('.picker-cross')!)).toEqual(['Value 1', 'Value 4', 'Value 2', 'Value 3'])
  })

  describe('search, from 24 options on', () => {
    it('a shorter list has none', () => {
      open({ options: options(23) })
      expect(screen.queryByLabelText('Search')).toBeNull()
    })

    it('narrows the cards, whatever the case, and drops the groups left empty', async () => {
      const { user, dialog } = open({ options: options(24, (i) => ({ group: i < 12 ? 'First' : 'Second' })) })
      await user.type(screen.getByLabelText('Search'), ' vaLUE 1')
      expect(cards(dialog)).toEqual(['Value 1', 'Value 10', 'Value 11', 'Value 12', ...[13, 14, 15, 16, 17, 18, 19].map((n) => `Value ${n}`)])
      await user.type(screen.getByLabelText('Search'), '9')
      expect(cards(dialog)).toEqual(['Value 19'])
      expect([...dialog.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Second'])
    })

    it('says when nothing matches', async () => {
      const { user, dialog } = open({ options: options(24) })
      await user.type(screen.getByLabelText('Search'), 'zz')
      expect(cards(dialog)).toEqual([])
      expect(dialog).toHaveTextContent('Nothing matches that search')
    })

    it('Escape clears the search first, then closes', async () => {
      const { user, dialog, onClose } = open({ options: options(24) })
      await user.type(screen.getByLabelText('Search'), 'zz')
      await user.keyboard('{Escape}')
      expect(screen.getByLabelText('Search')).toHaveValue('')
      expect(cards(dialog)).toHaveLength(24)
      expect(onClose).not.toHaveBeenCalled()
      await user.keyboard('{Escape}')
      expect(onClose).toHaveBeenCalledOnce()
    })

    it('takes the focus when no value is held', () => {
      open({ options: options(24), value: null })
      expect(screen.getByLabelText('Search')).toHaveFocus()
    })
  })
})

describe('PickerButton', () => {
  function button(props: Partial<React.ComponentProps<typeof PickerButton<number>>> = {}) {
    const onPick = vi.fn()
    render(<PickerButton label="Speed" className="box" options={options(3)} value={0} onPick={onPick} {...props}>shown</PickerButton>)
    return { onPick, user: userEvent.setup(), box: screen.getByRole('button', { name: 'Speed' }) }
  }

  it('shows its text, opens its picker, and closes it on a pick', async () => {
    const { user, box, onPick } = button({ tooltip: 'the whole value' })
    expect(box).toHaveTextContent('shown')
    expect(box).toHaveAttribute('title', 'the whole value')
    expect(box).toHaveAttribute('aria-haspopup', 'dialog')
    await user.click(box)
    await user.click(within(screen.getByRole('dialog', { name: 'Speed' })).getByRole('button', { name: 'Value 2' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("the picker takes a title of its own over the button's name", async () => {
    const { user, box } = button({ title: 'MODE' })
    await user.click(box)
    expect(screen.getByRole('dialog', { name: 'MODE' })).toBeInTheDocument()
  })

  it('two choices, one held: a click switches to the other, with no window', async () => {
    for (const [value, other] of [[0, 1], [1, 0]]) {
      const { user, box, onPick } = button({ options: options(2), value })
      expect(box).toHaveAttribute('title', `Click to switch to Value ${other + 1}`)
      expect(box).not.toHaveAttribute('aria-haspopup')
      await user.click(box)
      expect(onPick).toHaveBeenCalledExactlyOnceWith(other)
      expect(screen.queryByRole('dialog')).toBeNull()
      document.body.innerHTML = ''
    }
  })

  it('two choices over steps that differ: the window opens, as neither is the other', async () => {
    const { user, box, onPick } = button({ options: options(2), value: null })
    await user.click(box)
    expect(onPick).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Value 1' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('disabled, it opens nothing', async () => {
    const { user, box } = button({ disabled: true })
    await user.click(box)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
