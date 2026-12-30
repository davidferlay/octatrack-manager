import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatternSettingsBlock, TrackSettings } from './PatternSettingsBlock'
import type { Pattern, TrackInfo, PatternSettingsRaw, TrackSettingsRaw } from '../context/ProjectsContext'

function makePattern(
  raw: Partial<PatternSettingsRaw> = {},
  track: Partial<TrackSettingsRaw> = {},
  trackCount = 1,
): Pattern {
  const trackRaw: TrackSettingsRaw = {
    start_silent: 255, plays_free: true, trig_mode: 0, trig_quant: 0, oneshot_trk: false,
    per_track_len: 16, per_track_scale: 2, swing: 0, ...track,
  }
  const tracks = Array.from({ length: trackCount }, (_, i) => ({
    track_id: i, raw_settings: trackRaw, steps: [],
  })) as unknown as TrackInfo[]
  return {
    id: 0, name: 'P1', length: 16,
    raw_settings: {
      part: 0, scale_mode: 0, master_len: 16, master_scale: 2, master_len_per_track: 16,
      master_scale_per_track: 2, chain: 0, tempo_tenths: 1200, ...raw,
    },
    tracks,
  } as unknown as Pattern
}

/** The block, then each track's own settings as its card header shows them */
function Settings({ trackIndices, ...props }: React.ComponentProps<typeof PatternSettingsBlock> & { trackIndices: number[] }) {
  return (
    <>
      <PatternSettingsBlock {...props} />
      {trackIndices.map((t) => (
        <TrackSettings key={t} pattern={props.pattern} track={t} isEditMode={props.isEditMode} onEdit={props.onEdit} />
      ))}
    </>
  )
}

function setup(pattern: Pattern, opts: { edit?: boolean; tempo?: boolean; tracks?: number[] } = {}) {
  const onEdit = vi.fn()
  const onTempoModeChange = vi.fn()
  const user = userEvent.setup()
  const view = render(
    <Settings
      pattern={pattern}
      patternIndex={3}
      trackIndices={opts.tracks ?? [0]}
      partNames={['Intro', '', '', '']}
      isEditMode={opts.edit ?? true}
      patternTempoEnabled={opts.tempo ?? true}
      onEdit={onEdit}
      onTempoModeChange={onTempoModeChange}
    />
  )
  return { onEdit, onTempoModeChange, user, view }
}

/** A list's box opens the picker window; a card there picks and closes it */
async function pick(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.click(screen.getByLabelText(label))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: option }))
}

describe('PatternSettingsBlock', () => {
  it('PER TRACK adds Len and Speed after the other settings of a track, so none of them moves', () => {
    const labels = (scale_mode: number) => {
      const { container, unmount } = render(
        <TrackSettings pattern={makePattern({ scale_mode })} track={0} isEditMode={false} onEdit={vi.fn()} />
      )
      const names = [...container.querySelectorAll('.setting-label')].map((e) => e.textContent)
      unmount()
      return names
    }
    expect(labels(1)).toEqual([...labels(0), 'Len', 'Speed'])
  })

  it('the block holds the pattern-wide settings, a track header its own', () => {
    const onEdit = vi.fn()
    const { container } = render(
      <PatternSettingsBlock pattern={makePattern()} patternIndex={0} partNames={['', '', '', '']} isEditMode
        patternTempoEnabled onEdit={onEdit} onTempoModeChange={vi.fn()} />
    )
    expect(screen.getByLabelText('Part')).toBeInTheDocument()
    expect(screen.queryByLabelText('Swing T1')).toBeNull()
    expect(container.querySelector('table')).toBeNull()
    render(<TrackSettings pattern={makePattern()} track={0} isEditMode onEdit={onEdit} />)
    expect(screen.getAllByLabelText('Part')).toHaveLength(1)
    for (const label of ['Swing T1', 'Start silent T1', 'Plays free T1', '1-shot trk T1', 'Trig mode T1', 'Trig quant T1']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument()
    }
  })

  it('View mode shows text and no controls', () => {
    const { view } = setup(makePattern(), { edit: false })
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0)
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.getByText('AUTO')).toBeInTheDocument()
    expect(screen.getByText('1x')).toBeInTheDocument()
    expect(screen.getByText('120.0')).toBeInTheDocument()
    expect(view.container.querySelector('.pattern-settings-block')).toHaveAttribute('data-pattern', '3')
  })

  it('View and Edit mode draw the same value boxes, so switching moves nothing', () => {
    const boxes = (edit: boolean, pattern: Pattern) => {
      const { view } = setup(pattern, { edit, tempo: false })
      const widths = [...view.container.querySelectorAll<HTMLElement>('.setting-value')].map((e) => e.style.width)
      view.unmount()
      return widths
    }
    for (const pattern of [
      makePattern(),
      makePattern({ scale_mode: 1, chain: 255, master_len_per_track: null }, { plays_free: false }),
    ]) {
      const view = boxes(false, pattern)
      expect(view.length).toBeGreaterThan(10)
      expect(view.every((w) => w.startsWith('calc('))).toBe(true)
      expect(boxes(true, pattern)).toEqual(view)
    }
  })

  it('on/off settings read YES or NO in Edit mode too, and the box switches them', async () => {
    const { onEdit, user } = setup(makePattern({}, { plays_free: true, oneshot_trk: false }))
    const box = screen.getByLabelText('1-shot trk T1')
    expect(box.closest('.setting-toggle')).toHaveTextContent('NO')
    expect(screen.getByLabelText('Plays free T1').closest('.setting-toggle')).toHaveTextContent('YES')
    await user.click(box.closest('.setting-toggle') as HTMLElement)
    expect(onEdit).toHaveBeenCalledWith({ kind: 'oneshot_track', track: 0, on: true })
  })

  describe('the wheel, as in the Parts editor', () => {
    const props = { patternIndex: 0, trackIndices: [0], partNames: ['', '', '', ''], patternTempoEnabled: true, onTempoModeChange: vi.fn() }
    const up = (el: HTMLElement, times = 1) => { for (let i = 0; i < times; i++) fireEvent.wheel(el, { deltaY: -100 }) }
    const down = (el: HTMLElement) => fireEvent.wheel(el, { deltaY: 100 })
    const rest = () => act(() => { vi.advanceTimersByTime(500) })
    const draw = (pattern = makePattern()) => {
      const onEdit = vi.fn()
      const view = render(<Settings pattern={pattern} isEditMode onEdit={onEdit} {...props} />)
      return { onEdit, view }
    }
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('steps a number field at once and writes only the last value, once the steps rest', () => {
      const { onEdit } = draw()
      const swing = screen.getByLabelText('Swing T1')
      up(swing, 3)
      expect(swing).toHaveValue('53')
      expect(onEdit).not.toHaveBeenCalled()
      rest()
      expect(onEdit).toHaveBeenCalledTimes(1)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'swing', track: 0, amount: 3 })
    })

    it('steps the tempo a whole BPM and keeps the tenth', () => {
      const { onEdit } = draw(makePattern({ tempo_tenths: 1215 }))
      down(screen.getByLabelText('Tempo'))
      expect(screen.getByLabelText('Tempo')).toHaveValue('120.5')
      rest()
      expect(onEdit).toHaveBeenCalledWith({ kind: 'tempo', tenths: 1205 })
    })

    it('stops at the end of the range', () => {
      const { onEdit } = draw(makePattern({}, { swing: 30 }))
      up(screen.getByLabelText('Swing T1'))
      expect(screen.getByLabelText('Swing T1')).toHaveValue('80')
      rest()
      expect(onEdit).not.toHaveBeenCalled()
    })

    it('walks a list and writes the last entry once', () => {
      const { onEdit } = draw()
      const part = screen.getByLabelText('Part')
      up(part, 2)
      expect(part).toHaveTextContent(/^→ Part 3$/)
      rest()
      expect(onEdit).toHaveBeenCalledTimes(1)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'part', part: 2 })
    })

    it('a pick from the list writes at once and drops the steps still waiting', () => {
      const { onEdit } = draw()
      const speed = screen.getByLabelText('Speed')
      up(speed)
      fireEvent.click(speed)
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '1/4x' }))
      expect(onEdit).toHaveBeenCalledWith({ kind: 'speed', scale: 5 })
      rest()
      expect(onEdit).toHaveBeenCalledTimes(1)
    })

    it('switches YES and NO: up is YES', () => {
      const { onEdit } = draw(makePattern({}, { plays_free: true }))
      const box = screen.getByLabelText('Plays free T1')
      up(box)
      rest()
      expect(onEdit).not.toHaveBeenCalled()
      down(box)
      expect(box.closest('.setting-toggle')).toHaveTextContent('NO')
      rest()
      expect(onEdit).toHaveBeenCalledWith({ kind: 'plays_free', track: 0, on: false })
    })

    it('leaving Edit mode writes the steps still waiting', () => {
      const { onEdit, view } = draw()
      up(screen.getByLabelText('Length'))
      view.rerender(<Settings pattern={makePattern()} isEditMode={false} onEdit={onEdit} {...props} />)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 17 })
    })
  })

  it('sends a part edit', async () => {
    const { onEdit, user } = setup(makePattern())
    await user.click(screen.getByLabelText('Part'))
    const picker = within(screen.getByRole('dialog', { name: 'Part' }))
    // The cross the device draws: 1 on top, 4 and 2 on the middle line, 3 below
    expect(picker.getAllByRole('button', { name: /^Part/ }).map((b) => b.textContent)).toEqual(['Part 1: Intro', 'Part 4', 'Part 2', 'Part 3'])
    expect(picker.getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['Part 4', 'Part 2', 'Part 3'])
    expect(picker.getByRole('button', { pressed: true })).toHaveTextContent('Part 1: Intro')
    // The value held is no change: nothing is written, the window closes
    await user.click(picker.getByRole('button', { pressed: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onEdit).not.toHaveBeenCalled()
    await pick(user, 'Part', 'Part 3')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'part', part: 2 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a picker shows its icon by its title, and the icons of options that have one', async () => {
    const { user } = setup(makePattern())
    await user.click(screen.getByLabelText('Start silent T1'))
    const dialog = screen.getByRole('dialog', { name: 'Start silent T1' })
    expect(dialog.querySelector('h3 i.fa-volume-xmark')).not.toBeNull()
    expect([...dialog.querySelectorAll('.picker-option i')].map((i) => i.className))
      .toEqual(['fas fa-wand-magic-sparkles', 'fas fa-volume-high', 'fas fa-volume-xmark'])
  })

  it('a list of two switches at a click, with no window', async () => {
    const { onEdit, user } = setup(makePattern())
    const box = screen.getByLabelText('Scale mode')
    expect(box).not.toHaveAttribute('aria-haspopup')
    expect(box).toHaveAttribute('title', 'Click to switch to PER TRACK')
    await user.click(box)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onEdit).toHaveBeenCalledWith({ kind: 'scale_mode', per_track: true })
  })

  it('Chain after and Trig quant set their steps apart, with no search box', async () => {
    const { user } = setup(makePattern({ chain: 0 }))
    await user.click(screen.getByLabelText('Chain after'))
    let dialog = within(screen.getByRole('dialog'))
    expect(dialog.queryByLabelText('Search')).toBeNull()
    expect(dialog.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Steps'])
    expect(dialog.getAllByRole('button', { name: /./ }).slice(1, 3).map((b) => b.textContent)).toEqual(['PLEN', '2/16'])
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByLabelText('Trig quant T1'))
    dialog = within(screen.getByRole('dialog'))
    expect(dialog.queryByLabelText('Search')).toBeNull()
    expect(dialog.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Steps'])
  })

  it('commits a length on Enter and refuses one out of range', async () => {
    const { onEdit, user } = setup(makePattern())
    const input = screen.getByLabelText('Length')
    await user.clear(input)
    await user.type(input, '24{Enter}')
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 24 })
    onEdit.mockClear()
    for (const bad of ['65', 'abc', '1', '']) {
      await user.clear(input)
      if (bad) await user.type(input, bad)
      await user.type(input, '{Enter}')
      expect(input).toHaveValue('16')
    }
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('writes tempo in tenths and refuses out-of-range tempos', async () => {
    const { onEdit, user } = setup(makePattern())
    const input = screen.getByLabelText('Tempo')
    await user.clear(input)
    await user.type(input, '121.5{Enter}')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'tempo', tenths: 1215 })
    onEdit.mockClear()
    await user.clear(input)
    await user.type(input, '29.9{Enter}')
    expect(onEdit).not.toHaveBeenCalled()
    expect(input).toHaveValue('120.0')
  })

  it('the tempo icon shows which tempo plays, and the hover says it', () => {
    const { view } = setup(makePattern(), { tempo: false, edit: false })
    const field = () => screen.getByText('Tempo').closest('.setting-field') as HTMLElement
    const box = () => field().querySelector('.tempo-source-box') as HTMLElement
    expect(field()).toHaveAttribute('title', 'Project tempo in use')
    expect(box().querySelector('.tempo-source')).toHaveClass('fa-globe')
    expect(box()).toHaveAttribute('title', 'Project tempo in use\nEvery pattern plays at the project tempo; this one stays stored')
    expect(box().tagName).toBe('SPAN')
    view.unmount()
    setup(makePattern(), { tempo: true, edit: false })
    expect(field()).toHaveAttribute('title', 'Pattern tempo in use')
    expect(box().querySelector('.tempo-source')).toHaveClass('fa-circle-nodes')
    expect(box()).toHaveAttribute('title', 'Pattern tempo in use\nEach pattern plays at its own tempo')
  })

  it('in Edit mode the tempo icon is a button switching the whole project, and its hover says so', async () => {
    const { onTempoModeChange, user, view } = setup(makePattern(), { tempo: false })
    const button = screen.getByRole('button', { name: 'Tempo mode' })
    expect(button).toHaveAttribute('title', 'Project tempo in use\nEvery pattern plays at the project tempo; this one stays stored\nClick to switch the whole project to pattern tempos')
    await user.click(button)
    expect(onTempoModeChange).toHaveBeenCalledWith(true)
    view.unmount()
    const second = setup(makePattern(), { tempo: true })
    const again = screen.getByRole('button', { name: 'Tempo mode' })
    expect(again.getAttribute('title')).toMatch(/\nClick to switch the whole project to the project tempo$/)
    await second.user.click(again)
    expect(second.onTempoModeChange).toHaveBeenCalledWith(false)
    expect(second.onEdit).not.toHaveBeenCalled()
  })

  it('PER TRACK swaps in master length and the Len and Speed columns', async () => {
    const { onEdit, user } = setup(makePattern({ scale_mode: 1 }))
    expect(screen.queryByLabelText('Length')).toBeNull()
    expect(screen.getByLabelText('Master length')).toBeInTheDocument()
    expect(screen.getByLabelText('Master speed')).toBeInTheDocument()
    expect(screen.getByLabelText('Len T1')).toBeInTheDocument()
    expect(screen.getByLabelText('Speed T1')).toBeInTheDocument()
    await user.click(screen.getByLabelText('Master length INF'))
    expect(onEdit).toHaveBeenCalledWith({ kind: 'master_length', steps: null })
    await pick(user, 'Speed T1', '1/2x')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'track_speed', track: 0, scale: 4 })
  })

  it('shows the stored value again when fresh identical data arrives after a write', async () => {
    const onEdit = vi.fn()
    const user = userEvent.setup()
    const props = { patternIndex: 0, trackIndices: [0], partNames: ['', '', '', ''], isEditMode: true, patternTempoEnabled: true, onEdit, onTempoModeChange: vi.fn() }
    const { rerender } = render(<Settings pattern={makePattern()} {...props} />)
    const input = screen.getByLabelText('Length')
    await user.clear(input)
    await user.type(input, '24{Enter}')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 24 })
    expect(input).toHaveValue('24')
    rerender(<Settings pattern={makePattern()} {...props} />)
    expect(screen.getByLabelText('Length')).toHaveValue('16')
  })

  describe('fresh data while another field is being typed in', () => {
    const props = { patternIndex: 0, partNames: ['', '', '', ''], isEditMode: true, patternTempoEnabled: true, onTempoModeChange: vi.fn() }

    it('leaving Swing T1 for Swing T2 writes T1 and keeps what is typed in T2', async () => {
      const onEdit = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <Settings pattern={makePattern({}, {}, 2)} trackIndices={[0, 1]} onEdit={onEdit} {...props} />
      )
      const t1 = screen.getByLabelText('Swing T1')
      const t2 = screen.getByLabelText('Swing T2')
      await user.clear(t1)
      await user.type(t1, '60')
      await user.clear(t2)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'swing', track: 0, amount: 10 })
      await user.type(t2, '7')
      // T1's write is read again while T2 is being typed in
      const fresh = makePattern({}, {}, 2)
      fresh.tracks[0] = { ...fresh.tracks[0], raw_settings: { ...fresh.tracks[0].raw_settings, swing: 10 } }
      rerender(<Settings pattern={fresh} trackIndices={[0, 1]} onEdit={onEdit} {...props} />)
      await user.type(t2, '0')
      expect(t2).toHaveValue('70')
      expect(t1).toHaveValue('60')
      await user.type(t2, '{Enter}')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'swing', track: 1, amount: 20 })
    })

    it('leaving Tempo for Length never writes a length nobody typed', async () => {
      const onEdit = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <Settings pattern={makePattern({ master_len: 4 })} trackIndices={[0]} onEdit={onEdit} {...props} />
      )
      const tempo = screen.getByLabelText('Tempo')
      const length = screen.getByLabelText('Length')
      await user.clear(tempo)
      await user.type(tempo, '125')
      await user.clear(length)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'tempo', tenths: 1250 })
      await user.type(length, '1')
      rerender(<Settings pattern={makePattern({ master_len: 4, tempo_tenths: 1250 })} trackIndices={[0]} onEdit={onEdit} {...props} />)
      await user.type(length, '6{Enter}')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'length', steps: 16 })
      expect(onEdit).not.toHaveBeenCalledWith({ kind: 'length', steps: 46 })
    })

    it('a refused write still shows the stored value when its field is entered again', async () => {
      const onEdit = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <Settings pattern={makePattern()} trackIndices={[0]} onEdit={onEdit} {...props} />
      )
      const input = screen.getByLabelText('Length')
      await user.clear(input)
      await user.type(input, '24{Enter}')
      expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 24 })
      await user.click(input)
      rerender(<Settings pattern={makePattern()} trackIndices={[0]} onEdit={onEdit} {...props} />)
      expect(input).toHaveValue('16')
    })
  })

  it('NORMAL keeps INF in view, disabled, and says why on hover', () => {
    for (const edit of [false, true]) {
      const { view } = setup(makePattern(), { edit })
      const inf = screen.getByText('INF')
      expect(inf).toHaveClass('setting-na')
      expect(inf).toHaveAttribute('aria-disabled', 'true')
      expect(inf).toHaveAttribute('title', 'Only for the Master length of PER TRACK scale mode')
      expect(screen.queryByLabelText('Master length INF')).toBeNull()
      view.unmount()
    }
  })

  it('every field says what it does on hover, in both modes and both scale modes', () => {
    for (const edit of [false, true]) for (const scale_mode of [0, 1]) {
      const { view } = setup(makePattern({ scale_mode }), { edit })
      // The Part's own label carries its hover
      const fields = [...view.container.querySelectorAll('.setting-field, .track-setting')].filter((f) => !f.querySelector('.pattern-part'))
      expect(fields).toHaveLength(scale_mode ? 14 : 12)
      for (const f of fields) expect(f.getAttribute('title'), f.textContent!).toBeTruthy()
      view.unmount()
    }
  })

  it('a field that does not apply says why on hover', () => {
    const title = (label: string) => screen.getByText(label).closest('[title]')!.getAttribute('title')
    const off = setup(makePattern({ chain: 255 }, { plays_free: false }))
    for (const label of ['1-shot trk', 'Trig mode', 'Trig quant']) expect(title(label)).toMatch(/\nOnly applies while Plays free is YES$/)
    expect(title('Chain after')).toMatch(/\nOnly applies while Use prj settings is NO$/)
    off.view.unmount()
    setup(makePattern({ chain: 0 }, { plays_free: true }))
    for (const label of ['1-shot trk', 'Trig mode', 'Trig quant', 'Chain after']) expect(title(label)).not.toMatch(/Only applies/)
  })

  it('NORMAL has no Len and Speed columns', () => {
    setup(makePattern())
    expect(screen.queryByLabelText('Len T1')).toBeNull()
    expect(screen.queryByLabelText('Speed T1')).toBeNull()
  })

  it('dims the free-play settings while Plays free is off', async () => {
    const off = setup(makePattern({}, { plays_free: false }))
    expect(screen.queryByLabelText('Trig quant T1')).toBeNull()
    expect([...off.view.container.querySelectorAll('.track-setting .setting-na')].map((e) => e.textContent)).toEqual(['-', '-', '-'])
    off.view.unmount()
    const on = setup(makePattern({}, { plays_free: true }))
    await pick(on.user, 'Trig quant T1', 'DIRECT')
    expect(on.onEdit).toHaveBeenCalledWith({ kind: 'trig_quant', track: 0, quant: 255 })
  })

  it('switching Plays free on brings its three settings at once, not once the bank is read again', async () => {
    const { onEdit, user } = setup(makePattern({}, { plays_free: false }))
    await user.click(screen.getByLabelText('Plays free T1'))
    expect(onEdit).toHaveBeenCalledWith({ kind: 'plays_free', track: 0, on: true })
    // The bank is not read again here: the box reads YES, and so the three are controls already
    expect(screen.getByLabelText('1-shot trk T1')).toBeInTheDocument()
    expect(screen.getByLabelText('Trig quant T1')).toBeInTheDocument()
  })

  it('MIDI rows send their own track index', async () => {
    const { onEdit, user } = setup(makePattern({}, {}, 16), { tracks: [8] })
    const input = screen.getByLabelText('Swing M1')
    await user.clear(input)
    await user.type(input, '65{Enter}')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'swing', track: 8, amount: 15 })
  })

  it('the chain checkbox follows USE PRJ SET', async () => {
    const used = setup(makePattern({ chain: 255 }))
    const box = screen.getByLabelText('Use project chain')
    expect(box).toBeChecked()
    expect(screen.queryByLabelText('Chain after')).toBeNull()
    expect(screen.getByText('Chain after').closest('.setting-field')!.querySelector('.setting-na')).toHaveTextContent('-')
    await used.user.click(box)
    expect(used.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 0 })
    used.view.unmount()
    const own = setup(makePattern({ chain: 0 }))
    expect(screen.getByLabelText('Use project chain')).not.toBeChecked()
    await pick(own.user, 'Chain after', '16/16')
    expect(own.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 8 })
    await own.user.click(screen.getByLabelText('Use project chain'))
    expect(own.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 255 })
  })

  it.each([
    ['Start silent T1', 'YES', {}, { kind: 'start_silent', track: 0, value: 1 }],
    ['Trig mode T1', 'HOLD', {}, { kind: 'trig_mode', track: 0, mode: 2 }],
    ['Speed', '3/2x', {}, { kind: 'speed', scale: 1 }],
    ['Master speed', '1/8x', { scale_mode: 1 }, { kind: 'master_speed', scale: 6 }],
  ])('a pick in %s is one edit', async (label, option, raw, edit) => {
    const { onEdit, user } = setup(makePattern(raw))
    await pick(user, label, option)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(edit)
  })

  it.each([
    ['Len T1', '64', { kind: 'track_length', track: 0, steps: 64 }, ['65', '1']],
    ['Master length', '1024', { kind: 'master_length', steps: 1024 }, ['1025', '1']],
    ['Swing T1', '80', { kind: 'swing', track: 0, amount: 30 }, ['81', '49']],
  ])('%s takes its last value and refuses what lies past either end', async (label, last, edit, refused) => {
    const { onEdit, user } = setup(makePattern({ scale_mode: 1 }))
    const input = screen.getByLabelText<HTMLInputElement>(label)
    const held = input.value
    for (const text of refused) {
      await user.clear(input)
      await user.type(input, `${text}{Enter}`)
      expect(input).toHaveValue(held)
    }
    expect(onEdit).not.toHaveBeenCalled()
    await user.clear(input)
    await user.type(input, `${last}{Enter}`)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(edit)
  })

  it("INF turns the master length's number off, and switched off gives it the NORMAL length", async () => {
    const inf = makePattern({ scale_mode: 1, master_len: 24, master_len_per_track: null })
    const viewed = setup(inf, { edit: false })
    expect(screen.getByText('Master length').closest('.setting-field')).toHaveTextContent('Master length-INF')
    viewed.view.unmount()
    const { onEdit, user } = setup(inf)
    expect(screen.getByLabelText('Master length')).toBeDisabled()
    expect(screen.getByLabelText('Master length')).toHaveValue('-')
    expect(screen.getByLabelText('Master length INF')).toBeChecked()
    await user.click(screen.getByLabelText('Master length INF'))
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'master_length', steps: 24 })
  })

  it('the INF of NORMAL writes nothing when clicked', async () => {
    const { onEdit, user } = setup(makePattern())
    await user.click(screen.getByText('INF'))
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('a stored value the app has no name for shows as its number', () => {
    const raw = { scale_mode: 1, master_scale_per_track: 9 }
    const track = { start_silent: 7, trig_mode: 5, trig_quant: 99, per_track_scale: 8 }
    for (const edit of [false, true]) {
      const { view } = setup(makePattern(raw, track), { edit })
      const read = (label: string) => screen.getByText(label).parentElement!.querySelector('.setting-value')!.textContent
      expect(['Master speed', 'Start silent', 'Trig mode', 'Trig quant', 'Speed'].map(read)).toEqual(['9', '7', '5', '99', '8'])
      view.unmount()
    }
  })

  it('a Part number past 4, from a damaged bank, is shown as stored', () => {
    const { view } = setup(makePattern({ part: 6 }), { edit: false })
    expect(screen.getByText('→ Part 7').closest('[title]')).toHaveAttribute('title', expect.stringContaining('Part 7'))
    view.unmount()
  })

  it('a track the pattern does not hold has no settings', () => {
    const { container } = render(<TrackSettings pattern={makePattern()} track={3} isEditMode onEdit={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})
