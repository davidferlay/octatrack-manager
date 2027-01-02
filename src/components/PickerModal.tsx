import { useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeClose } from '../hooks/useEscapeClose'

export interface PickerOption<T> {
  value: T
  label: string
  /** Options sharing a group show under its name */
  group?: string
  /** A Font Awesome icon before the label, as Tidy slots draws its orders */
  icon?: string
}

interface PickerProps<T> {
  /** The window's title */
  title: string
  /** A Font Awesome icon before the title, as Tidy slots has */
  icon?: string
  /** What it acts on, beside the title */
  subtitle?: string
  options: PickerOption<T>[]
  /** The value held, lit in the list: none when the steps differ */
  value: T | null
  onPick: (value: T) => void
  /** The value Clear goes back to: with one, the window has that button */
  clear?: T
  /** Cards a line, where the list reads better so; otherwise as many as its largest group holds, up to 6 */
  columns?: number
  /** The four Parts, in the cross the device draws: 1 on top, 4 and 2 in the middle, 3 below */
  cross?: boolean
}

/** The cross's reading order: top, left, right, bottom */
const CROSS = [0, 3, 1, 2]

/** A list this long gets a search box, and the full width */
const SEARCH_FROM = 24

/**
 * Picks one value in a window styled as Tidy slots: every option a card, under its group's
 * name, the held one lit. A click picks and closes; the held value is no change, so it writes
 * nothing. Drawn in the page's body, clear of the clipping and the titles around its button.
 */
export function PickerModal<T>({ title, icon, subtitle, options, value, onPick, clear, columns, cross, onClose }: PickerProps<T> & { onClose: () => void }) {
  const [search, setSearch] = useState('')
  useEscapeClose(onClose)
  const needle = search.trim().toLowerCase()
  const shown = options.filter((o) => o.label.toLowerCase().includes(needle))
  const groups = [...new Set(shown.map((o) => o.group ?? ''))]
  const searchable = options.length >= SEARCH_FROM
  // A short list is as wide as its cards, its lines even and of at most 7 (15 steps: 3 lines
  // of 5); a long one fills the window. From every option, so the width holds while one types.
  const sizes = new Map<string, number>()
  for (const o of options) sizes.set(o.group ?? '', (sizes.get(o.group ?? '') ?? 0) + 1)
  const most = Math.max(1, ...sizes.values())
  const cols = columns ?? (searchable ? 0 : Math.ceil(most / Math.ceil(most / 7)))
  const pick = (v: T) => {
    onClose()
    if (v !== value) onPick(v)
  }
  const card = (o: PickerOption<T>) => (
    <button
      key={String(o.value)} type="button" title={o.label} aria-pressed={o.value === value}
      className={`picker-option${o.value === value ? ' selected' : ''}`}
      autoFocus={o.value === value} onClick={() => pick(o.value)}
    >{o.icon && <i className={`fas ${o.icon}`} aria-hidden="true"></i>}{o.label}</button>
  )
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className={`modal-content picker-modal${searchable ? ' searchable' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{icon && <i className={`fas ${icon}`} aria-hidden="true"></i>}{title}</h3>
          {subtitle && <span className="modal-header-subtitle">{subtitle}</span>}
          {searchable && (
            <input
              className="header-search-input" placeholder="Search..." aria-label="Search" value={search}
              autoFocus={value === null} onChange={(e) => setSearch(e.target.value)}
              // A focused field keeps Escape from useEscapeClose: here it clears, then closes
              onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (search) setSearch(''); else onClose() } }}
            />
          )}
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          {cross ? <div className="picker-cross">{CROSS.map((n) => options[n] && card(options[n]))}</div> : groups.map((g) => (
            <div key={g} className="picker-group">
              {g && <h4>{g}</h4>}
              <div className="picker-options" style={cols ? { gridTemplateColumns: `repeat(${cols}, minmax(6rem, 1fr))` } : undefined}>
                {shown.filter((o) => (o.group ?? '') === g).map(card)}
              </div>
            </div>
          ))}
          {!shown.length && <p className="picker-empty">Nothing matches that search</p>}
        </div>
        {clear !== undefined && (
          <div className="modal-footer">
            <div className="modal-buttons-row">
              <button type="button" className="modal-button" onClick={onClose}>Cancel</button>
              <button
                type="button" className="modal-button modal-clear" title={`Back to ${options.find((o) => o.value === clear)?.label}`}
                disabled={value === clear} onClick={() => pick(clear)}
              >Clear</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** A value's box that opens its picker: the box shows the value, as in View mode */
export function PickerButton<T>({ ref, label, tooltip, className, style, disabled, children, ...picker }: Omit<PickerProps<T>, 'title'> & {
  ref?: Ref<HTMLButtonElement>
  /** The button's name, and the window's title unless given one */
  label: string
  title?: string
  /** The box's own hover text: its whole value, when cut short */
  tooltip?: string
  className: string
  style?: CSSProperties
  disabled?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  // Two choices and one held: a click switches to the other, as a YES/NO box does
  const other = picker.options.length === 2 && picker.value !== null ? picker.options.find((o) => o.value !== picker.value) : undefined
  return (
    <>
      <button
        ref={ref} type="button" className={`${className}${other ? ' picker-switch' : ''}`} style={style}
        title={other ? `Click to switch to ${other.label}` : tooltip} aria-label={label} aria-haspopup={other ? undefined : 'dialog'}
        disabled={disabled} onClick={() => (other ? picker.onPick(other.value) : setOpen(true))}
      >{children}</button>
      {open && <PickerModal {...picker} title={picker.title ?? label} onClose={() => setOpen(false)} />}
    </>
  )
}
