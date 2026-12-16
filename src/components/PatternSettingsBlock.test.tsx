import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatternSettingsBlock } from './PatternSettingsBlock'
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

function setup(pattern: Pattern, opts: { edit?: boolean; tempo?: boolean; tracks?: number[] } = {}) {
  const onEdit = vi.fn()
  const user = userEvent.setup()
  const view = render(
    <PatternSettingsBlock
      pattern={pattern}
      patternIndex={3}
      trackIndices={opts.tracks ?? [0]}
      partNames={['Intro', '', '', '']}
      isEditMode={opts.edit ?? true}
      patternTempoEnabled={opts.tempo ?? true}
      onEdit={onEdit}
    />
  )
  return { onEdit, user, view }
}

describe('PatternSettingsBlock', () => {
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

  it('sends a part edit', async () => {
    const { onEdit, user } = setup(makePattern())
    const select = screen.getByLabelText('Part')
    expect(screen.getByRole('option', { name: 'Part 1: Intro' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Part 3' })).toBeInTheDocument()
    await user.selectOptions(select, '2')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'part', part: 2 })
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

  it('shows the project tempo note while PROJECT tempo is in use', () => {
    const { view } = setup(makePattern(), { tempo: false })
    expect(view.container.querySelector('.tempo-note')).toHaveTextContent('project tempo in use')
    expect(screen.getByLabelText('Tempo')).toBeInTheDocument()
    view.unmount()
    const again = setup(makePattern(), { tempo: true })
    expect(again.view.container.querySelector('.tempo-note')).toBeNull()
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
    await user.selectOptions(screen.getByLabelText('Speed T1'), '4')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'track_speed', track: 0, scale: 4 })
  })

  it('shows the stored value again when fresh identical data arrives after a write', async () => {
    const onEdit = vi.fn()
    const user = userEvent.setup()
    const props = { patternIndex: 0, trackIndices: [0], partNames: ['', '', '', ''], isEditMode: true, patternTempoEnabled: true, onEdit }
    const { rerender } = render(<PatternSettingsBlock pattern={makePattern()} {...props} />)
    const input = screen.getByLabelText('Length')
    await user.clear(input)
    await user.type(input, '24{Enter}')
    expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 24 })
    expect(input).toHaveValue('24')
    rerender(<PatternSettingsBlock pattern={makePattern()} {...props} />)
    expect(screen.getByLabelText('Length')).toHaveValue('16')
  })

  describe('fresh data while another field is being typed in', () => {
    const props = { patternIndex: 0, partNames: ['', '', '', ''], isEditMode: true, patternTempoEnabled: true }

    it('leaving Swing T1 for Swing T2 writes T1 and keeps what is typed in T2', async () => {
      const onEdit = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <PatternSettingsBlock pattern={makePattern({}, {}, 2)} trackIndices={[0, 1]} onEdit={onEdit} {...props} />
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
      rerender(<PatternSettingsBlock pattern={fresh} trackIndices={[0, 1]} onEdit={onEdit} {...props} />)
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
        <PatternSettingsBlock pattern={makePattern({ master_len: 4 })} trackIndices={[0]} onEdit={onEdit} {...props} />
      )
      const tempo = screen.getByLabelText('Tempo')
      const length = screen.getByLabelText('Length')
      await user.clear(tempo)
      await user.type(tempo, '125')
      await user.clear(length)
      expect(onEdit).toHaveBeenCalledWith({ kind: 'tempo', tenths: 1250 })
      await user.type(length, '1')
      rerender(<PatternSettingsBlock pattern={makePattern({ master_len: 4, tempo_tenths: 1250 })} trackIndices={[0]} onEdit={onEdit} {...props} />)
      await user.type(length, '6{Enter}')
      expect(onEdit).toHaveBeenLastCalledWith({ kind: 'length', steps: 16 })
      expect(onEdit).not.toHaveBeenCalledWith({ kind: 'length', steps: 46 })
    })

    it('a refused write still shows the stored value when its field is entered again', async () => {
      const onEdit = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <PatternSettingsBlock pattern={makePattern()} trackIndices={[0]} onEdit={onEdit} {...props} />
      )
      const input = screen.getByLabelText('Length')
      await user.clear(input)
      await user.type(input, '24{Enter}')
      expect(onEdit).toHaveBeenCalledWith({ kind: 'length', steps: 24 })
      await user.click(input)
      rerender(<PatternSettingsBlock pattern={makePattern()} trackIndices={[0]} onEdit={onEdit} {...props} />)
      expect(input).toHaveValue('16')
    })
  })

  it('NORMAL has no Len and Speed columns', () => {
    setup(makePattern())
    expect(screen.queryByLabelText('Len T1')).toBeNull()
    expect(screen.queryByLabelText('Speed T1')).toBeNull()
  })

  it('dims the free-play settings while Plays free is off', async () => {
    const off = setup(makePattern({}, { plays_free: false }))
    expect(screen.queryByLabelText('Trig quant T1')).toBeNull()
    expect(off.view.container.querySelectorAll('.setting-na')).toHaveLength(3)
    expect(off.view.container.querySelector('.setting-na')).toHaveTextContent('-')
    off.view.unmount()
    const on = setup(makePattern({}, { plays_free: true }))
    await on.user.selectOptions(screen.getByLabelText('Trig quant T1'), '255')
    expect(on.onEdit).toHaveBeenCalledWith({ kind: 'trig_quant', track: 0, quant: 255 })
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
    expect(used.view.container.querySelector('.setting-na')).toHaveTextContent('-')
    await used.user.click(box)
    expect(used.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 0 })
    used.view.unmount()
    const own = setup(makePattern({ chain: 0 }))
    expect(screen.getByLabelText('Use project chain')).not.toBeChecked()
    await own.user.selectOptions(screen.getByLabelText('Chain after'), '8')
    expect(own.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 8 })
    await own.user.click(screen.getByLabelText('Use project chain'))
    expect(own.onEdit).toHaveBeenCalledWith({ kind: 'chain', value: 255 })
  })
})
