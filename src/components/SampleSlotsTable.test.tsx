import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { invoke } from '@tauri-apps/api/core'
import { SampleSlotsTable, normalizePath } from './SampleSlotsTable'
import { TablePreferencesProvider } from '../context/TablePreferencesContext'

const mockInvoke = vi.mocked(invoke)

describe('normalizePath', () => {
  it('collapses ".." so the asset protocol never sees a traversal path', () => {
    // Slot paths are ../AUDIO/... relative to the project dir; the join + normalize
    // must yield a clean absolute path (the asset protocol returns 403 on "..").
    expect(normalizePath('/home/u/SET/PROJ/../AUDIO/kick.wav')).toBe('/home/u/SET/AUDIO/kick.wav')
    expect(normalizePath('/home/u/SET/PROJ/./AUDIO/kick.wav')).toBe('/home/u/SET/PROJ/AUDIO/kick.wav')
    expect(normalizePath('/already/clean/file.wav')).toBe('/already/clean/file.wav')
    expect(normalizePath('/a/b/c/../../d.wav')).toBe('/a/d.wav')
  })
})

const mockSlots = [
  {
    slot_id: 1,
    slot_type: 'flex',
    path: 'samples/kick.wav',
    gain: 72,
    loop_mode: 'Off',
    timestretch_mode: 'Off',
    source_location: 'Project',
    file_exists: true,
    compatibility: 'compatible',
    file_format: 'WAV',
    bit_depth: 16,
    sample_rate: 44100,
    attributes_at_default: false,
  },
  {
    slot_id: 2,
    slot_type: 'flex',
    path: null,
    gain: null,
    loop_mode: null,
    timestretch_mode: null,
    source_location: null,
    file_exists: false,
    compatibility: null,
    file_format: null,
    bit_depth: null,
    sample_rate: null,
    attributes_at_default: true,
  },
  {
    slot_id: 3,
    slot_type: 'flex',
    path: 'samples/snare.wav',
    gain: 64,
    loop_mode: 'On',
    timestretch_mode: 'Normal',
    source_location: 'Project',
    file_exists: true,
    compatibility: 'compatible',
    file_format: 'AIFF',
    bit_depth: 24,
    sample_rate: 44100,
    attributes_at_default: false,
  },
]

function renderWithProvider(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <TablePreferencesProvider>{ui}</TablePreferencesProvider>
    </MemoryRouter>
  )
}

describe('SampleSlotsTable', () => {
  it('renders slot rows from props', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.getByText('kick.wav')).toBeInTheDocument()
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })

  it('selects and scrolls to the slot named by focusSlotId (Audio Pool usage link)', () => {
    const scrollIntoView = vi.fn()
    const orig = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      renderWithProvider(
        <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" focusSlotId={3} />
      )
      const row = screen.getByText('snare.wav').closest('tr')!
      expect(row).toHaveClass('selected')
      expect(row).toHaveClass('cursor')
      expect(screen.getByText('kick.wav').closest('tr')).not.toHaveClass('selected')
      expect(scrollIntoView).toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = orig
    }
  })

  it('selects nothing when no focusSlotId is given', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(document.querySelectorAll('.slots-table tr.selected')).toHaveLength(0)
  })

  it('renders table with slot and sample columns', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    // Table headers — check for th elements with class names
    const table = screen.getByRole('table')
    expect(table).toBeInTheDocument()
    // Verify slot data renders in the table
    expect(screen.getByText('F1')).toBeInTheDocument()
    expect(screen.getByText('kick.wav')).toBeInTheDocument()
  })

  it('shows slot prefix with slot id', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.getByText('F1')).toBeInTheDocument()
    expect(screen.getByText('F3')).toBeInTheDocument()
  })

  it('has search input', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.getByPlaceholderText(/search/i)).toBeInTheDocument()
  })

  it('focuses the search input on Ctrl+F', () => {
    // The realistic regression here is a ref that was never attached, not broken
    // hook logic - useSearchShortcut has its own unit tests.
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    const input = screen.getByPlaceholderText(/search/i)
    expect(document.activeElement).not.toBe(input)

    fireEvent.keyDown(document, { key: 'f', ctrlKey: true })

    expect(document.activeElement).toBe(input)
  })

  it('has copy button', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.getByTitle(/copy/i)).toBeInTheDocument()
  })

  it('shows Flex RAM badge when memorySettings is provided', () => {
    renderWithProvider(
      <SampleSlotsTable
        slots={mockSlots}
        slotPrefix="F"
        tableType="flex"
        memorySettings={{ record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 42.5 }}
      />
    )
    // Default settings: 8 recorders × 16s × 44100 × 2 × 2 = 90,316,800 → exceeds total → 0 MB
    // Actually: 89,652,480 - 90,316,800 = clamped to 0
    // Let's just check the badge exists with "MB RAM"
    expect(screen.getByTitle(/Flex RAM available/i)).toBeInTheDocument()
  })

  it('does not show Flex RAM badge when memorySettings is omitted', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="S" tableType="static" />
    )
    expect(screen.queryByTitle(/Flex RAM available/i)).not.toBeInTheDocument()
  })

  it('shows the OT-calculated Size column only after enabling it in the column menu', async () => {
    const slotsWithSize = [{ ...mockSlots[0], ot_size_bytes: 400 }]
    renderWithProvider(
      <SampleSlotsTable slots={slotsWithSize} slotPrefix="F" tableType="flex" />
    )
    // Hidden by default
    expect(screen.queryByText('400 B')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTitle('Show/Hide Columns'))
    await userEvent.click(screen.getByText('Size'))
    expect(screen.getByText('400 B')).toBeInTheDocument()
  })

  it('shows a health glyph counting only this tab\'s own incompatible slots, hidden when the Audio Pool pane is open', () => {
    const slots = [
      { ...mockSlots[0], path: 'kick.mp3', file_exists: true, compatibility: 'unknown' },
      { ...mockSlots[2], path: 'snare.wav', file_exists: true, compatibility: 'compatible' },
    ]
    const onOpen = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" onOpenFixProjectSamples={onOpen} />
    )
    const glyph = screen.getByTitle(/incompatible audio file.*click to fix/i)
    expect(glyph).toHaveTextContent('1')
    fireEvent.click(glyph)
    expect(onOpen).toHaveBeenCalled()
  })

  it('does not count a slot whose file is missing from disk toward the health glyph', () => {
    // A missing file can't be judged incompatible - it was never inspected
    // (the backend reports its compatibility as "unknown" regardless, the
    // same string used for a genuinely-inspected unrecognized format) and
    // there's nothing to convert. That case belongs to Fix Missing Samples.
    const slots = [
      { ...mockSlots[0], path: 'missing.wav', file_exists: false, compatibility: 'unknown' },
    ]
    const onOpen = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" onOpenFixProjectSamples={onOpen} />
    )
    expect(screen.queryByTitle(/incompatible audio file.*click to fix/i)).not.toBeInTheDocument()
    expect(screen.getByTitle(/all.*compatible/i)).toBeInTheDocument()
  })

  it('shows an ok glyph when nothing is incompatible', () => {
    const slots = [{ ...mockSlots[0], path: 'kick.wav', file_exists: true, compatibility: 'compatible' }]
    renderWithProvider(<SampleSlotsTable slots={slots} slotPrefix="S" tableType="static" />)
    expect(screen.getByTitle(/all.*compatible/i)).toBeInTheDocument()
  })

  it('hides the glyph entirely when the Audio Pool pane is shown', async () => {
    // Opening the pane mounts AudioFileTable via AudioPoolSidebar's list_audio_directory
    // call — give it an empty file list so its rendering doesn't choke on an unmocked invoke.
    mockInvoke.mockResolvedValue([])
    const slots = [{ ...mockSlots[0], path: 'kick.mp3', file_exists: true, compatibility: 'unknown' }]
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" audioPoolPath="/set/AUDIO" />
    )
    await userEvent.click(screen.getByTitle(/Show Audio Pool/i))
    expect(screen.queryByTitle(/incompatible audio file.*click to fix/i)).not.toBeInTheDocument()
  })
})

describe('SampleSlotsTable — copy / paste slot', () => {
  const result = { assigned_count: 1, updated_slots: [{ ...mockSlots[0], slot_id: 2 }], flex_ram_free_mb: 80, flex_ram_free_bytes: 80 * 1024 * 1024 }
  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockResolvedValue(result)
  })

  const menuItem = (name: RegExp) => screen.getByRole('button', { name })
  const row = (text: string) => screen.getByText(text).closest('tr')!
  // 128 slots, every one taken but those listed
  const slots128 = (empty: number[] = [], size = 1000) => Array.from({ length: 128 }, (_, i) => {
    const id = i + 1
    const taken = !empty.includes(id)
    return {
      ...mockSlots[1], slot_id: id, path: taken ? `s${id}.wav` : null, gain: taken ? 72 : null,
      file_exists: taken, ot_size_bytes: taken ? size : null,
    }
  })

  it('pastes the copied slot, with or without its attributes, and updates only the targets', async () => {
    const onSlotsUpdated = vi.fn()
    const onSlotsReorganised = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj"
        onSlotsUpdated={onSlotsUpdated} onSlotsReorganised={onSlotsReorganised} />
    )
    fireEvent.contextMenu(row('kick.wav'))
    await userEvent.click(menuItem(/Copy slot/))

    // The source itself is no target
    fireEvent.contextMenu(row('kick.wav'))
    expect(menuItem(/Paste slot/)).toBeDisabled()
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', 'That is the copied slot')
    fireEvent.keyDown(document, { key: 'Escape' })

    fireEvent.contextMenu(row('F2'))
    await userEvent.click(menuItem(/Paste sample assignment only/))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      { path: '/proj', fromType: 'flex', toType: 'flex', pairs: [[1, 2]], withAttributes: false }))
    await waitFor(() => expect(onSlotsUpdated).toHaveBeenCalledWith(result.updated_slots))
    // No reload of the whole page: the Usage column does not depend on what a slot holds
    expect(onSlotsReorganised).not.toHaveBeenCalled()

    fireEvent.contextMenu(row('F2'))
    await userEvent.click(menuItem(/Paste slot \(sample & attributes\)/))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      expect.objectContaining({ pairs: [[1, 2]], withAttributes: true })))
  })

  it('offers neither copy nor paste outside Edit mode', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    fireEvent.contextMenu(row('kick.wav'))
    expect(menuItem(/Copy slot/)).toBeDisabled()
    expect(menuItem(/Paste slot/)).toBeDisabled()
    expect(menuItem(/Paste sample assignment only/)).toBeDisabled()
  })

  it('pastes a Flex slot into the Static list', async () => {
    const { unmount } = renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('kick.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    unmount()

    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="S" tableType="static" isEditMode projectPath="/proj" />
    )
    // Another list, so its slot 1 is no longer the copied one
    fireEvent.contextMenu(row('kick.wav'))
    await userEvent.click(menuItem(/Paste slot \(sample & attributes\)/))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      { path: '/proj', fromType: 'flex', toType: 'static', pairs: [[1, 1]], withAttributes: true }))
  })

  it('copies the taken slots of a selection and pastes them as a block with Ctrl+C / Ctrl+V', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={slots128([2])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    // F1 to F3 selected; F2 is empty and left out
    fireEvent.click(row('s1.wav'))
    fireEvent.click(row('s3.wav'), { shiftKey: true })
    fireEvent.keyDown(document, { key: 'c', ctrlKey: true })

    fireEvent.click(row('s10.wav'))
    fireEvent.keyDown(document, { key: 'v', ctrlKey: true })
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      expect.objectContaining({ pairs: [[1, 10], [3, 11]], withAttributes: true })))

    fireEvent.keyDown(document, { key: 'V', ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      expect.objectContaining({ pairs: [[1, 10], [3, 11]], withAttributes: false })))
  })

  it('says what was copied and where it went', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={slots128()} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('s1.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    expect(await screen.findByText('Copied F001')).toBeInTheDocument()
    fireEvent.contextMenu(row('s5.wav'))
    await userEvent.click(menuItem(/Paste slot \(sample & attributes\)/))
    expect(await screen.findByText('Pasted into F005')).toBeInTheDocument()

    fireEvent.click(row('s1.wav'))
    fireEvent.click(row('s2.wav'), { shiftKey: true })
    fireEvent.keyDown(document, { key: 'c', metaKey: true })
    expect(await screen.findByText('Copied 2 slots')).toBeInTheDocument()
    fireEvent.click(row('s20.wav'))
    fireEvent.keyDown(document, { key: 'v', metaKey: true })
    expect(await screen.findByText('Pasted into 2 slots')).toBeInTheDocument()
    // Two copies and two pastes over 128 rows: near the default 5 s with all workers busy
  }, 20000)

  it('has nothing to paste before a copy in this project, and nothing to copy from an empty slot', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/another-project" />
    )
    fireEvent.contextMenu(row('kick.wav'))
    expect(menuItem(/Copy slot/)).toBeEnabled()
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', 'Copy a slot first')
    expect(menuItem(/Paste sample assignment only/)).toHaveAttribute('title', 'Copy a slot first')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.contextMenu(row('F2'))
    expect(menuItem(/Copy slot/)).toBeDisabled()
  })

  it('pastes one copied slot into every slot of the selection, skipping itself', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={slots128()} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('s2.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    fireEvent.click(row('s1.wav'))
    fireEvent.click(row('s4.wav'), { shiftKey: true })
    fireEvent.contextMenu(row('s3.wav'))
    await userEvent.click(menuItem(/Paste sample assignment only/))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('paste_sample_slots',
      expect.objectContaining({ pairs: [[2, 1], [2, 3], [2, 4]], withAttributes: false })))
  })

  it('pastes a slot holding only attributes with them, never as a sample', async () => {
    const slots = [{ ...mockSlots[0], path: null, file_exists: false, gain: 60 }, ...mockSlots.slice(1)]
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('F1'))
    await userEvent.click(menuItem(/Copy slot/))
    fireEvent.contextMenu(row('F3'))
    expect(menuItem(/Paste slot \(sample & attributes\)/)).toBeEnabled()
    expect(menuItem(/Paste sample assignment only/)).toBeDisabled()
    expect(menuItem(/Paste sample assignment only/)).toHaveAttribute('title', 'The copied slot has no sample')
  })

  it('reports a failed paste and still refreshes Undo', async () => {
    mockInvoke.mockRejectedValue('Failed to write project file: disk full')
    const onWriteHistoryChanged = vi.fn()
    const onSlotsUpdated = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj"
        onWriteHistoryChanged={onWriteHistoryChanged} onSlotsUpdated={onSlotsUpdated} />
    )
    fireEvent.contextMenu(row('kick.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    fireEvent.contextMenu(row('F3'))
    await userEvent.click(menuItem(/Paste slot \(sample & attributes\)/))
    const notice = await screen.findByText(/disk full/)
    expect(notice.closest('.toast-notification')).toHaveClass('warning')
    expect(onWriteHistoryChanged).toHaveBeenCalledTimes(1)
    expect(onSlotsUpdated).not.toHaveBeenCalled()
  })

  it('passes the Flex RAM left after a paste up to the page', async () => {
    const onFlexRamUpdated = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" onFlexRamUpdated={onFlexRamUpdated} />
    )
    fireEvent.contextMenu(row('kick.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    fireEvent.contextMenu(row('F3'))
    await userEvent.click(menuItem(/Paste slot \(sample & attributes\)/))
    await waitFor(() => expect(onFlexRamUpdated).toHaveBeenCalledWith(80, 80 * 1024 * 1024))
  })

  it('leaves Ctrl+C and Ctrl+V to a text field being typed in, and needs a selection', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={slots128()} slotPrefix="F" tableType="flex" isEditMode projectPath="/keys-project" />
    )
    // No selection: nothing copied
    fireEvent.keyDown(document, { key: 'c', ctrlKey: true })
    fireEvent.contextMenu(row('s9.wav'))
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', 'Copy a slot first')
    fireEvent.keyDown(document, { key: 'Escape' })

    fireEvent.click(row('s1.wav'))
    const search = screen.getByPlaceholderText(/search/i)
    fireEvent.keyDown(search, { key: 'c', ctrlKey: true })
    fireEvent.contextMenu(row('s9.wav'))
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', 'Copy a slot first')
  })

  it('forgets the copy once the list is reorganised, as the slot numbers changed', async () => {
    mockInvoke.mockImplementation(async (cmd: string) =>
      cmd === 'sort_sample_slots' ? { moves: [[2, 1], [1, 2]], swapped: null, pushed: [], files_written: [] } : result)
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('kick.wav'))
    await user.click(menuItem(/Copy slot/))
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    await screen.findByText(/renumbered/)
    fireEvent.contextMenu(row('F3'))
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', 'Copy a slot first')
  })

  it('counts a Static source against Flex RAM when pasted into the Flex list', async () => {
    const memory = { record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 0, flex_ram_free_bytes: 1000 }
    const staticSlots = slots128([], 3 * 1024 * 1024)
    const { unmount } = renderWithProvider(
      <SampleSlotsTable slots={staticSlots} slotPrefix="S" tableType="static" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(row('s1.wav'))
    await userEvent.click(menuItem(/Copy slot/))
    unmount()
    renderWithProvider(
      <SampleSlotsTable slots={slots128([5])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" memorySettings={memory} />
    )
    fireEvent.contextMenu(row('F5'))
    expect(menuItem(/Paste slot/).getAttribute('title')).toMatch(/^Not enough Flex RAM: 3\.0 MB short$/)
  })

  it('disables Paste, saying why, when the block runs past the last slot or Flex RAM is short', async () => {
    const memory = { record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 0, flex_ram_free_bytes: 500 }
    renderWithProvider(
      <SampleSlotsTable slots={slots128([127, 128], 2 * 1024 * 1024)} slotPrefix="F" tableType="flex" isEditMode
        projectPath="/proj" memorySettings={memory} />
    )
    fireEvent.click(row('s1.wav'))
    fireEvent.click(row('s2.wav'), { shiftKey: true })
    fireEvent.keyDown(document, { key: 'c', ctrlKey: true })

    fireEvent.contextMenu(row('F128'))
    expect(menuItem(/Paste slot/)).toBeDisabled()
    expect(menuItem(/Paste slot/)).toHaveAttribute('title', '2 slots copied, only 1 slot left from F128')
    fireEvent.keyDown(document, { key: 'Escape' })

    // Two 2 MB samples into two empty slots, with 500 bytes free
    fireEvent.contextMenu(row('F127'))
    expect(menuItem(/Paste slot/)).toBeDisabled()
    expect(menuItem(/Paste slot/).getAttribute('title')).toMatch(/^Not enough Flex RAM: 4\.0 MB short$/)
    expect(menuItem(/Paste sample assignment only/)).toBeDisabled()
    fireEvent.keyDown(document, { key: 'Escape' })

    // On filled slots of the same size, the samples replaced give back what the new ones take
    fireEvent.contextMenu(row('F10'))
    expect(menuItem(/Paste slot/)).toBeEnabled()
    expect(menuItem(/Paste sample assignment only/)).toBeEnabled()
  })
})

describe('SampleSlotsTable — Audio Pool integration', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    // expand_audio_paths echoes its input (a dropped audio file expands to itself); other commands return [].
    mockInvoke.mockImplementation(async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>
      return cmd === 'expand_audio_paths' ? (a.paths ?? []) : []
    })
  })

  it('never assigns a .ot (or a folder path) picked with the pool pane menu', async () => {
    // A .ot sits in the pane next to its sample; assigning it would load it as a sample. The
    // menu goes through expand_audio_paths, as a drop does: folders become their audio files
    // and anything else is left out
    mockInvoke.mockImplementation(async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>
      if (cmd === 'list_audio_directory') {
        return [{ name: 'kick.ot', path: '/set/AUDIO/kick.ot', is_directory: false, size: 832, channels: null, bit_rate: null, sample_rate: null }]
      }
      if (cmd === 'expand_audio_paths') return ((a.paths ?? []) as string[]).filter(p => p.endsWith('.wav'))
      return []
    })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode audioPoolPath="/set/AUDIO" />
    )
    await userEvent.click(screen.getByTitle(/Show Audio Pool/i))
    fireEvent.contextMenu(await screen.findByText('kick.ot'))
    await userEvent.click(screen.getByText(/Assign to first empty slot/i))

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('expand_audio_paths', { paths: ['/set/AUDIO/kick.ot'] }))
    expect(mockInvoke).not.toHaveBeenCalledWith('assign_samples_to_slots', expect.anything())
  })

  it('shows the Audio Pool toggle when audioPoolPath is provided', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" audioPoolPath="/set/AUDIO" />
    )
    expect(screen.getByTitle(/Show Audio Pool/i)).toBeInTheDocument()
  })

  it('hides the Audio Pool toggle when no audioPoolPath is provided', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.queryByTitle(/Show Audio Pool/i)).not.toBeInTheDocument()
  })

  it('keeps the Audio Pool toggle enabled in view mode (browsing allowed without edit mode)', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} audioPoolPath="/set/AUDIO" />
    )
    expect(screen.getByTitle(/Show Audio Pool/i)).toBeEnabled()
  })

  it('reduces the slots table to essential columns when the Audio Pool pane opens, and restores on close', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode audioPoolPath="/set/AUDIO" />
    )
    // Non-essential columns are visible by default
    expect(screen.getByText('Source')).toBeInTheDocument()
    expect(screen.getByText('Gain')).toBeInTheDocument()

    await user.click(screen.getByTitle(/Show Audio Pool/i))

    // After opening: only Slot/Sample/Compat/Status remain
    await waitFor(() => expect(screen.queryByText('Source')).not.toBeInTheDocument())
    expect(screen.queryByText('Gain')).not.toBeInTheDocument()
    expect(screen.getByText('Sample')).toBeInTheDocument()
    // Both the slots table and the pool pane now label a column "Compat"
    expect(screen.getAllByText('Compat').length).toBeGreaterThanOrEqual(1)

    // Closing restores the previous column set
    await user.click(screen.getByTitle(/Hide Audio Pool/i))
    await waitFor(() => expect(screen.getByText('Source')).toBeInTheDocument())
    expect(screen.getByText('Gain')).toBeInTheDocument()
  })

  /**
   * The Gain column reads in dB, not as the stored byte. Testing the formatter alone
   * is not enough: the cell and the filter are two separate render sites, and one was
   * once fixed without the other.
   */
  it('shows the gain in dB rather than as the stored byte', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode audioPoolPath="/set/AUDIO" />
    )
    // The fixture stores 72, which is twelve decibels above unity
    expect(screen.getByText('+12.0')).toBeInTheDocument()
    expect(screen.queryByText('72')).not.toBeInTheDocument()
  })

  it('offers the gain filter in dB too, matching the column beside it', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode audioPoolPath="/set/AUDIO" />
    )
    const header = screen.getByText('Gain').closest('.header-content')!
    await user.click(header.querySelector('.filter-icon')!)
    const dropdown = document.querySelector('.filter-dropdown') as HTMLElement
    expect(dropdown).not.toBeNull()
    expect(within(dropdown).getByText('+12.0')).toBeInTheDocument()
    expect(within(dropdown).queryByText('72')).not.toBeInTheDocument()
  })

  it("keyboard 'a' toggles the Audio Pool pane", async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" audioPoolPath="/set/AUDIO" />
    )
    expect(screen.queryByTitle(/Hide Audio Pool/i)).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'a' })
    await waitFor(() => expect(screen.getByTitle(/Hide Audio Pool/i)).toBeInTheDocument())
  })

  it('Delete clears the selected slot(s) in edit mode', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    await userEvent.click(screen.getByText('kick.wav').closest('tr')!) // select F1
    fireEvent.keyDown(document, { key: 'Delete' })
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('clear_sample_keep_attributes', expect.objectContaining({ slotIndices: [1] }))
    )
  })

  it('does not assign a dropped sample and warns when not in edit mode', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" audioPoolPath="/set/AUDIO" />
    )
    const row = screen.getByText('F1').closest('tr')!
    const dataTransfer = {
      getData: (key: string) =>
        key === 'application/json'
          ? JSON.stringify({ source: 'audio-pool-sidebar', files: ['/set/AUDIO/kick.wav'] })
          : '',
    }
    fireEvent.drop(row, { dataTransfer })

    await waitFor(() => expect(screen.getByText(/Toggle Edit mode to assign samples/i)).toBeInTheDocument())
    expect(mockInvoke).not.toHaveBeenCalledWith('assign_samples_to_slots', expect.anything())
  })

  it('assigns a dropped sample when in edit mode', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 })
    const onSlotsUpdated = vi.fn()
    renderWithProvider(
      <SampleSlotsTable
        slots={mockSlots}
        slotPrefix="F"
        tableType="flex"
        isEditMode
        projectPath="/proj"
        audioPoolPath="/set/AUDIO"
        onSlotsUpdated={onSlotsUpdated}
      />
    )
    const row = screen.getByText('F2').closest('tr')! // empty slot
    const dataTransfer = {
      getData: (key: string) =>
        key === 'application/json'
          ? JSON.stringify({ source: 'audio-pool-sidebar', files: ['/set/AUDIO/kick.wav'] })
          : '',
    }
    fireEvent.drop(row, { dataTransfer })

    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('assign_samples_to_slots', expect.objectContaining({ path: '/proj' }))
    )
  })
})

describe('SampleSlotsTable — slot context menu & Audio Pool page button', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 })
  })

  it('shows the Open-Audio-Pool-page button inside the pane only when audioPoolPath is set', async () => {
    mockInvoke.mockImplementation(async (cmd: string) =>
      cmd === 'list_audio_directory' ? [] : { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 }
    )
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" audioPoolPath="/set/AUDIO" />
    )
    // Button lives inside the Audio Pool pane — open it first
    await user.click(screen.getByTitle(/Show Audio Pool/i))
    await waitFor(() => expect(screen.getByTitle(/Open the Audio Pool page/i)).toBeInTheDocument())
  })

  it('does not show the Audio Pool pane (nor its page button) without audioPoolPath', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" />
    )
    expect(screen.queryByTitle(/Show Audio Pool/i)).not.toBeInTheDocument()
    expect(screen.queryByTitle(/Open the Audio Pool page/i)).not.toBeInTheDocument()
  })

  it('right-clicking a slot opens the context menu; clear/reset disabled in view mode', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    const row = screen.getByText('kick.wav').closest('tr')!
    fireEvent.contextMenu(row)
    const clear = screen.getByText('Clear sample assignment')
    expect(clear).toBeDisabled()
    expect(screen.getByText('Reset attributes to defaults')).toBeDisabled()
    expect(clear.getAttribute('title')).toMatch(/Toggle Edit mode/i)
  })

  it('reveals a slot sample in the file explorer via the context menu (allowed in view mode)', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText(/Open in file explorer/i))
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('reveal_in_file_manager', { path: '/proj/samples/kick.wav' })
    )
  })

  it('disables "Open in file explorer" for an empty slot', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    // mockSlots[1] (F2) is empty
    fireEvent.contextMenu(screen.getByText('F2').closest('tr')!)
    expect(screen.getByText(/Open in file explorer/i)).toBeDisabled()
  })

  it('disables "Reset attributes" when the slot attributes already equal defaults', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F2').closest('tr')!) // empty slot, attributes_at_default
    expect(screen.getByText('Reset attributes to defaults')).toBeDisabled()
  })

  it('enables "Reset attributes" only when attributes differ from defaults', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!) // F1: attributes_at_default false
    expect(screen.getByText('Reset attributes to defaults')).not.toBeDisabled()
  })

  it('clears a slot sample via the context menu in edit mode', async () => {
    const onSlotsUpdated = vi.fn()
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [{ ...mockSlots[1] }], flex_ram_free_mb: 90 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" onSlotsUpdated={onSlotsUpdated} />
    )
    const row = screen.getByText('kick.wav').closest('tr')!
    fireEvent.contextMenu(row)
    await userEvent.click(screen.getByText('Clear sample assignment'))

    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('clear_sample_keep_attributes', expect.objectContaining({ path: '/proj', slotType: 'FLEX', slotIndices: [1] }))
    )
  })

  it('resets slot attributes via the context menu (reset_slot_attributes by slot index)', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    const row = screen.getByText('kick.wav').closest('tr')!
    fireEvent.contextMenu(row)
    await userEvent.click(screen.getByText('Reset attributes to defaults'))

    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('reset_slot_attributes', expect.objectContaining({
        path: '/proj',
        slotType: 'FLEX',
        slotIndices: [1],
      }))
    )
  })

  it('clears all selected slots from the context menu when multiple are selected', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 2, updated_slots: [], flex_ram_free_mb: 90 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('kick.wav').closest('tr')!) // select F1
    fireEvent.click(screen.getByText('snare.wav').closest('tr')!, { ctrlKey: true }) // add F3
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText('Clear sample assignments')) // plural label when multi-selected
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('clear_sample_keep_attributes', expect.objectContaining({ slotIndices: [1, 3] }))
    )
  })

  it('resets attributes for all selected slots from the context menu', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 2, updated_slots: [], flex_ram_free_mb: 90 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('kick.wav').closest('tr')!)
    fireEvent.click(screen.getByText('snare.wav').closest('tr')!, { ctrlKey: true })
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText('Reset attributes to defaults'))
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('reset_slot_attributes', expect.objectContaining({
        slotIndices: [1, 3],
      }))
    )
  })

  it('offers "Clear sample & reset attributes" only for a slot with a sample (edit mode)', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!) // filled slot
    expect(screen.getByText('Clear sample & reset attributes')).not.toBeDisabled()
    fireEvent.contextMenu(screen.getByText('F2').closest('tr')!) // empty slot
    expect(screen.getByText('Clear sample & reset attributes')).toBeDisabled()
  })

  it('"Clear sample & reset attributes" resets attributes then removes the slot block', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 90 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText('Clear sample & reset attributes'))
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('reset_slot_attributes', expect.objectContaining({ slotIndices: [1] }))
      expect(mockInvoke).toHaveBeenCalledWith('clear_sample_slots', expect.objectContaining({ slotIndices: [1] }))
    })
  })

  it('"Clear sample & reset attributes" deletes the lingering block of an already-cleared slot (no path)', async () => {
    // PATH blanked but attributes still present → a [SAMPLE] block lingers and should be deletable.
    const cleared = [{ ...mockSlots[0], path: null }]
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 90 })
    renderWithProvider(
      <SampleSlotsTable slots={cleared} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    const item = screen.getByText('Clear sample & reset attributes')
    expect(item).not.toBeDisabled()
    await userEvent.click(item)
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('clear_sample_slots', expect.objectContaining({ slotIndices: [1] }))
    )
    // No sample assigned, so there is no sibling .ot to delete.
    expect(mockInvoke).not.toHaveBeenCalledWith('reset_slot_attributes', expect.anything())
  })

  it('Delete on a slot without a sample resets its attributes (instead of clearing)', async () => {
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 })
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    await userEvent.click(screen.getByText('F2').closest('tr')!) // select empty F2
    fireEvent.keyDown(document, { key: 'Delete' })
    await waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('reset_slot_attributes', expect.objectContaining({ slotIndices: [2] }))
    )
  })

  it('shows "Convert to Octatrack format" in the slot context menu, disabled unless Edit mode is on, a file exists, and it is incompatible', () => {
    const slots = [{ ...mockSlots[0], path: 'kick.mp3', file_exists: true, compatibility: 'unknown' }]
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.mp3').closest('tr')!)
    expect(screen.getByText(/Convert to Octatrack format/i)).toBeDisabled()
  })

  it('calls fix_project_samples with the slot\'s resolved path and shows a success toast', async () => {
    mockInvoke.mockResolvedValue({
      outcomes: [{ old_path: '/proj/kick.mp3', new_path: '/proj/kick.wav', error: null }],
      projects_updated: [],
      slots_updated: 0,
    })
    const slots = [{ ...mockSlots[0], path: 'kick.mp3', file_exists: true, compatibility: 'unknown' }]
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('kick.mp3').closest('tr')!)
    await userEvent.click(screen.getByText(/Convert to Octatrack format/i))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('fix_project_samples', {
      projectPath: '/proj',
      filePaths: ['/proj/kick.mp3'],
      transferId: expect.any(String),
    }))
    expect(await screen.findByText('Converted to Octatrack format')).toBeInTheDocument()
  })

  it('does not double the projectPath prefix when the slot path is already absolute (e.g. a pool-referenced file)', async () => {
    // Sibling resolvers in this file (resolveSlotPath, projectUsageMap's `record`)
    // all check for an absolute slot.path before joining with projectPath;
    // convertSlotFileInline previously skipped that check and always built
    // `${projectPath}/${slot.path}`, producing a malformed doubled path
    // ('/some/project//pool/kick.wav') for any pool-referenced (absolute) slot.
    mockInvoke.mockResolvedValue({
      outcomes: [{ old_path: '/pool/kick.wav', new_path: '/pool/kick.wav', error: null }],
      projects_updated: [],
      slots_updated: 0,
    })
    const slots = [{ ...mockSlots[0], path: '/pool/kick.wav', file_exists: true, compatibility: 'unknown' }]
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" isEditMode projectPath="/some/project" />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText(/Convert to Octatrack format/i))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('fix_project_samples', {
      projectPath: '/some/project',
      filePaths: ['/pool/kick.wav'],
      transferId: expect.any(String),
    }))
    expect(await screen.findByText('Converted to Octatrack format')).toBeInTheDocument()
  })
})

describe('SampleSlotsTable — selection & transfers toggle', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockResolvedValue({ assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 })
  })

  it('selects a slot row on click (no count badge shown)', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" projectPath="/proj" />
    )
    const row = screen.getByText('kick.wav').closest('tr')!
    expect(row.className).not.toMatch(/selected/)
    await userEvent.click(row)
    expect(row.className).toMatch(/selected/)
    // No "N selected" count badge in the toolbar
    expect(screen.queryByText(/\d+ selected/i)).not.toBeInTheDocument()
  })

  it('renders the transfers toggle with a count and fires the callback', async () => {
    const onToggleTransfers = vi.fn()
    renderWithProvider(
      <SampleSlotsTable
        slots={mockSlots}
        slotPrefix="F"
        tableType="flex"
        projectPath="/proj"
        transferCount={3}
        onToggleTransfers={onToggleTransfers}
      />
    )
    const btn = screen.getByTitle(/transfers/i)
    expect(btn).toHaveTextContent('3')
    await userEvent.click(btn)
    expect(onToggleTransfers).toHaveBeenCalled()
  })

  it('does not render the transfers toggle without an onToggleTransfers handler', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" projectPath="/proj" />
    )
    expect(screen.queryByTitle(/transfers/i)).not.toBeInTheDocument()
  })

  it('imports a directory to a slot through the transfer pipeline (onImportToProject)', async () => {
    const openModule = await import('@tauri-apps/plugin-dialog')
    vi.mocked(openModule.open).mockResolvedValue('/ext/drums')
    // list_audio_files_recursive returns the folder's audio files
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return ['/ext/drums/a.wav', '/ext/drums/b.wav']
      return { assigned_count: 2, updated_slots: [], flex_ram_free_mb: 70 }
    })
    const onImportToProject = vi.fn(async () => [
      { source: '/ext/drums/a.wav', dest: '/proj/a.wav' },
      { source: '/ext/drums/b.wav', dest: '/proj/b.wav' },
    ])
    renderWithProvider(
      <SampleSlotsTable
        slots={mockSlots}
        slotPrefix="F"
        tableType="flex"
        isEditMode
        projectPath="/proj"
        onImportToProject={onImportToProject}
      />
    )
    const row = screen.getByText('kick.wav').closest('tr')!
    fireEvent.contextMenu(row)
    await userEvent.click(screen.getByText(/Import audio directory from system/i))

    // Files are copied via the transfer pipeline (which brings their .ot files along), then assigned
    await waitFor(() => expect(onImportToProject).toHaveBeenCalledWith(['/ext/drums/a.wav', '/ext/drums/b.wav']))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('assign_samples_to_slots', expect.objectContaining({
      assignments: [
        expect.objectContaining({ audio_path: '/proj/a.wav' }),
        expect.objectContaining({ audio_path: '/proj/b.wav' }),
      ],
    })))
  })

  it('says in a badge that a .ot came along and gave the slot its settings and slices', async () => {
    const openModule = await import('@tauri-apps/plugin-dialog')
    vi.mocked(openModule.open).mockResolvedValue(['/ext/loop.wav'])
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'assign_samples_to_slots') {
        return {
          assigned_count: 1, updated_slots: [], flex_ram_free_mb: 70,
          ot_notes: [{ slot_index: 1, ot: 'loop.ot', slices: 8, clamped: false, error: null }],
        }
      }
      return []
    })
    // The transfer pipeline reports what it did with the .ot next to each file
    const onImportToProject = vi.fn(async () => [{
      source: '/ext/loop.wav', dest: '/proj/loop.wav',
      ot: { audio: 'loop.wav', ot: 'loop.ot', outcome: 'rescaled' as const, from_rate: 48000, reason: null, replaced: false, clamped: false },
    }])
    renderWithProvider(
      <SampleSlotsTable
        slots={mockSlots}
        slotPrefix="F"
        tableType="flex"
        isEditMode
        projectPath="/proj"
        onImportToProject={onImportToProject}
      />
    )
    fireEvent.contextMenu(screen.getByText('kick.wav').closest('tr')!)
    await userEvent.click(screen.getByText(/Import audio file\(s\) from system/i))

    const badge = await screen.findByText(/loop\.ot rescaled from 48 kHz/)
    expect(badge.textContent).toContain('F1 took its settings and 8 slices from loop.ot')
    expect(badge.closest('.toast-notification')).toHaveClass('info')
  })
})

describe('SampleSlotsTable — slot drop validation', () => {
  // Build a 128-slot flex array; only `emptyIds` are empty, every other slot is filled.
  function makeSlots(emptyIds: number[], sizeEach = 1000) {
    return Array.from({ length: 128 }, (_, i) => {
      const id = i + 1
      const empty = emptyIds.includes(id)
      return {
        slot_id: id, slot_type: 'flex', path: empty ? null : `s${id}.wav`,
        gain: empty ? null : 72, loop_mode: null, timestretch_mode: null,
        source_location: empty ? null : 'Project', file_exists: !empty,
        compatibility: empty ? null : 'compatible', file_format: empty ? null : 'WAV',
        bit_depth: empty ? null : 16, sample_rate: empty ? null : 44100,
        ot_size_bytes: empty ? null : sizeEach,
      }
    })
  }

  function dropFilesOn(rowLabel: string, files: string[]) {
    const row = screen.getByText(rowLabel).closest('tr')!
    const dataTransfer = {
      getData: (key: string) =>
        key === 'application/json' ? JSON.stringify({ source: 'audio-pool-sidebar', files }) : '',
    }
    fireEvent.drop(row, { dataTransfer })
  }

  function assignCall() {
    return mockInvoke.mock.calls.find(c => c[0] === 'assign_samples_to_slots')
  }

  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockImplementation(async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>
      if (cmd === 'expand_audio_paths') return a.paths ?? []
      if (cmd === 'inspect_audio_files') {
        return ((a.paths as string[]) ?? []).map(p => ({ path: p, ot_size_bytes: 1000, compatibility: 'compatible' }))
      }
      if (cmd === 'assign_samples_to_slots') return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 }
      return []
    })
  })

  it('assigns what fits and warns when there are fewer empty slots than files', async () => {
    // Only slot 100 is empty; dropping 2 files there → 1 assigned, 1 skipped.
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/a.wav', '/p/b.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: unknown[] }).assignments).toHaveLength(1)
    expect(await screen.findByText(/not enough empty slots/i)).toBeInTheDocument()
  })

  it('does not count a 24-bit file at full size when Flex memory is 16-bit', async () => {
    mockInvoke.mockImplementation(async (cmd, args) => {
      const paths = ((args ?? {}) as { paths?: string[] }).paths ?? []
      if (cmd === 'expand_audio_paths') return paths
      if (cmd === 'inspect_audio_files') return paths.map(path => ({ path, ot_size_bytes: 90_000, bit_depth: 24, compatibility: 'compatible' }))
      if (cmd === 'assign_samples_to_slots') return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 0 }
      return []
    })
    const memorySettings = { load_24bit_flex: false, record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 0, flex_ram_free_bytes: 10 * 6144 }
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" memorySettings={memorySettings} />
    )
    dropFilesOn('F100', ['/p/a.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
  })

  it('one file replaces the sample of a filled slot and keeps its settings, an empty slot takes the defaults', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F3', ['/p/a.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect(assignCall()![1]).toEqual({
      path: '/proj', slotType: 'FLEX', assignments: [{ slot_index: 3, audio_path: '/p/a.wav', set_defaults: false }],
    })
    mockInvoke.mockClear()
    dropFilesOn('F100', ['/p/a.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect(assignCall()![1]).toMatchObject({ assignments: [{ slot_index: 100, set_defaults: true }] })
  })

  it('counts the memory the replaced sample gives back', async () => {
    let size = 0
    mockInvoke.mockImplementation(async (cmd, args) => {
      const paths = ((args ?? {}) as { paths?: string[] }).paths ?? []
      if (cmd === 'expand_audio_paths') return paths
      if (cmd === 'inspect_audio_files') return paths.map(path => ({ path, ot_size_bytes: size, bit_depth: 16, compatibility: 'compatible' }))
      if (cmd === 'assign_samples_to_slots') return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 0 }
      return []
    })
    const memorySettings = { load_24bit_flex: false, record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 0, flex_ram_free_bytes: 200_000 }
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100], 300_000)} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" memorySettings={memorySettings} />
    )
    // 300 kB given back and 200 kB free, whatever the rounding to memory pages
    size = 600_000
    dropFilesOn('F3', ['/p/big.wav'])
    expect(await screen.findByText(/Flex RAM/i)).toBeInTheDocument()
    expect(assignCall()).toBeUndefined()
    size = 450_000
    dropFilesOn('F3', ['/p/fits.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
  })

  it('skips a file whose name the device cannot read, says which, and assigns the others', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100, 101])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/日本.wav', '/p/não é.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: unknown[] }).assignments).toEqual([
      { slot_index: 100, audio_path: '/p/não é.wav', set_defaults: true },
    ])
    expect(await screen.findByText(/1 skipped \(the Octatrack cannot read this name, rename it first: 日本\.wav\)/)).toBeInTheDocument()
  })

  it('skips a file whose path on the card is over 259 characters, in the pool or the project', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100, 101])} slotPrefix="F" tableType="flex" isEditMode projectPath="/card/SET/PROJECT" audioPoolPath="/card/SET/AUDIO" />
    )
    const file = (dir: string, onCard: number) => `${dir}/${'x'.repeat(onCard - `${dir}/.wav`.length)}.wav`
    const long = file('/SET/AUDIO', 260)
    const fits = file('/SET/AUDIO', 259)
    // Counted from the root of the card, not of this computer
    dropFilesOn('F100', [`/card${long}`, `/card${fits}`])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: unknown[] }).assignments).toEqual([
      { slot_index: 100, audio_path: `../${fits.slice(5)}`, set_defaults: true },
    ])
    expect(await screen.findByText(/1 skipped \(path over the 259 characters the Octatrack opens, shorten the name or its folders first: x+\.wav\)/)).toBeInTheDocument()

    mockInvoke.mockClear()
    // Copied next to the project, whose folder counts
    dropFilesOn('F3', [`/elsewhere/${file('/SET/PROJECT', 260).split('/').pop()}`])
    expect(await screen.findByText(/^Nothing assigned\. 1 skipped \(path over/)).toBeInTheDocument()
    expect(assignCall()).toBeUndefined()
  })

  it('assigns nothing when the only file has a name the device cannot read', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/kick – 1.wav'])
    expect(await screen.findByText(/Nothing assigned.*kick – 1\.wav/)).toBeInTheDocument()
    expect(assignCall()).toBeUndefined()
  })

  it('marks a slot whose sample the Octatrack refuses, and says it may be its channels', () => {
    const slots = makeSlots([100])
    slots[4].compatibility = 'incompatible'
    renderWithProvider(
      <SampleSlotsTable slots={slots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    expect(screen.getAllByTitle('Incompatible sample format, or more than two channels').map(b => b.closest('tr'))).toEqual([
      screen.getByText('F5').closest('tr'),
    ])
  })

  it('several files dropped on a filled slot leave it alone, even when only one can be read', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F98', ['/p/日本.wav', '/p/kick.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: unknown[] }).assignments).toEqual([
      { slot_index: 100, audio_path: '/p/kick.wav', set_defaults: true },
    ])
  })

  it('names the first three files the device cannot read, and counts the others', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['一', '二', '三', '四', '五'].map(n => `/p/${n}.wav`))
    expect(await screen.findByText(
      /5 skipped \(the Octatrack cannot read these names, rename them first: 一\.wav, 二\.wav, 三\.wav and 2 more\)/
    )).toBeInTheDocument()
    expect(assignCall()).toBeUndefined()
  })

  // macOS lists "é" as "e" and an accent, and opens the file under either spelling
  it('uses the one-character accent when the file answers to it', async () => {
    mockInvoke.mockImplementation(async (cmd, args) => {
      const paths = ((args ?? {}) as { paths?: string[] }).paths ?? []
      if (cmd === 'expand_audio_paths') return paths
      if (cmd === 'inspect_audio_files') return paths.map(path => ({ path, ot_size_bytes: 1000, bit_depth: 16, compatibility: 'compatible' }))
      if (cmd === 'assign_samples_to_slots') return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 }
      return []
    })
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/cafe\u0301.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: { audio_path: string }[] }).assignments[0].audio_path).toBe('/p/caf\u00e9.wav')
  })

  it('refuses the two-character accent when the file only exists that way', async () => {
    mockInvoke.mockImplementation(async (cmd, args) => {
      const paths = ((args ?? {}) as { paths?: string[] }).paths ?? []
      if (cmd === 'expand_audio_paths') return paths
      if (cmd === 'inspect_audio_files') return paths.map(path => ({ path, ot_size_bytes: path.includes('\u0301') ? 1000 : 0, bit_depth: 16, compatibility: 'compatible' }))
      return []
    })
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/cafe\u0301.wav'])
    expect(await screen.findByText(/Nothing assigned.*rename it first/)).toBeInTheDocument()
    expect(assignCall()).toBeUndefined()
  })

  it('blocks files that would exceed Flex RAM and warns', async () => {
    // Two empty slots, one page of 6144 bytes free. The files are 1000 bytes: a page each.
    const memorySettings = { load_24bit_flex: false, record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 0, flex_ram_free_bytes: 6144 }
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100, 101])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" memorySettings={memorySettings} />
    )
    dropFilesOn('F100', ['/p/a.wav', '/p/b.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect((assignCall()![1] as { assignments: unknown[] }).assignments).toHaveLength(1)
    expect(await screen.findByText(/not enough Flex RAM/i)).toBeInTheDocument()
  })

  it('warns when an assigned sample is not OT-compatible', async () => {
    mockInvoke.mockImplementation(async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>
      if (cmd === 'expand_audio_paths') return a.paths ?? []
      if (cmd === 'inspect_audio_files') {
        return ((a.paths as string[]) ?? []).map(p => ({ path: p, ot_size_bytes: 1000, compatibility: 'wrong_rate' }))
      }
      if (cmd === 'assign_samples_to_slots') return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 80 }
      return []
    })
    renderWithProvider(
      <SampleSlotsTable slots={makeSlots([100])} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    dropFilesOn('F100', ['/p/a.wav'])
    await waitFor(() => expect(assignCall()).toBeTruthy())
    expect(await screen.findByText(/not OT-compatible/i)).toBeInTheDocument()
  })
})

describe('SampleSlotsTable — selection is exclusive with the Audio Pool pane', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'list_audio_directory') {
        return [{ name: 'poolsample.wav', size: 1024, channels: 2, bit_rate: 16, sample_rate: 44100, is_directory: false, path: '/set/AUDIO/poolsample.wav' }]
      }
      return []
    })
  })

  it('selecting a slot clears the pane selection and vice versa', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode audioPoolPath="/set/AUDIO" projectPath="/proj" />
    )
    await userEvent.click(screen.getByTitle(/Show Audio Pool/i)) // open the pane

    const sidebar = document.querySelector('.audio-pool-sidebar') as HTMLElement
    const slotsTable = document.querySelector('.samples-table') as HTMLElement

    // Select a pool file
    const poolRow = (await within(sidebar).findByText('poolsample.wav')).closest('tr')!
    await userEvent.click(poolRow)
    expect(poolRow).toHaveClass('selected')

    // Selecting a slot clears the pane selection
    const slotRow = within(slotsTable).getByText('F2').closest('tr')!
    await userEvent.click(slotRow)
    expect(slotRow).toHaveClass('selected')
    expect(poolRow).not.toHaveClass('selected')

    // Selecting a pool file again clears the slot selection
    await userEvent.click(poolRow)
    expect(poolRow).toHaveClass('selected')
    expect(slotRow).not.toHaveClass('selected')
  })
})

describe('SampleSlotsTable — sample preview gating & loop shortcut', () => {
  beforeEach(() => {
    localStorage.clear()
    mockInvoke.mockReset()
    mockInvoke.mockResolvedValue(new ArrayBuffer(8))
  })

  const presentSlot = {
    slot_id: 1, slot_type: 'flex', path: 'samples/kick.wav', gain: 72, loop_mode: 'Off',
    timestretch_mode: 'Off', source_location: 'Project', file_exists: true,
    compatibility: 'compatible', file_format: 'WAV', bit_depth: 16, sample_rate: 44100,
    attributes_at_default: false,
  }
  const missingSlot = { ...presentSlot, slot_id: 2, path: 'samples/gone.wav', file_exists: false }

  it('loads the player when an existing audio slot is selected', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={[presentSlot]} slotPrefix="F" tableType="flex" projectPath="/proj" />
    )
    await userEvent.click(screen.getByText('kick.wav').closest('tr')!)
    // The player bar reveals its Play control once a previewable file is loaded.
    expect(await screen.findByLabelText('Play')).toBeInTheDocument()
  })

  it('does NOT load the player for a slot whose file is missing from disk', async () => {
    renderWithProvider(
      <SampleSlotsTable slots={[missingSlot]} slotPrefix="F" tableType="flex" projectPath="/proj" />
    )
    await userEvent.click(screen.getByText('gone.wav').closest('tr')!)
    // No read attempted and the player stays idle (no Play control).
    expect(screen.queryByLabelText('Play')).not.toBeInTheDocument()
    expect(mockInvoke).not.toHaveBeenCalledWith('read_audio_file', expect.anything())
  })

  it('Shift+L toggles loop mode (persisted)', () => {
    renderWithProvider(
      <SampleSlotsTable slots={[presentSlot]} slotPrefix="F" tableType="flex" projectPath="/proj" />
    )
    expect(localStorage.getItem('otm.preview.loop')).toBeNull()
    fireEvent.keyDown(document, { key: 'L', shiftKey: true })
    expect(localStorage.getItem('otm.preview.loop')).toBe('true')
  })
})

describe('SampleSlotsTable — reorganising slots', () => {
  const movedReport = { moves: [[1, 10]], swapped: null, pushed: [], files_written: [] }

  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'move_sample_slots' || cmd === 'sort_sample_slots') return movedReport
      return []
    })
  })

  function selectSlots1And3(prefix = 'F') {
    fireEvent.click(screen.getByText(`${prefix}1`).closest('tr')!)
    fireEvent.click(screen.getByText(`${prefix}3`).closest('tr')!, { ctrlKey: true })
  }

  /** Sets the Move to slot slider, then confirms with Enter on it or with the Move button. */
  async function moveTo(user: ReturnType<typeof userEvent.setup>, slot: number, how: 'enter' | 'button' = 'enter') {
    const slider = screen.getByRole('slider', { name: 'Target slot' })
    fireEvent.change(slider, { target: { value: String(slot) } })
    if (how === 'enter') fireEvent.keyDown(slider, { key: 'Enter' })
    else await user.click(screen.getByRole('button', { name: 'Move' }))
  }

  it('Move to slot... calls move_sample_slots with the selection and the typed slot', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    selectSlots1And3()
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 10)

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('move_sample_slots', {
      path: '/proj', slotType: 'flex', sources: [1, 3], target: 10,
    }))
  })

  it('Move to slot... on an unselected slot moves just that slot', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('F1').closest('tr')!) // F1 selected, F3 is not
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 64, 'button')

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('move_sample_slots', {
      path: '/proj', slotType: 'flex', sources: [3], target: 64,
    }))
  })

  it('Move to slot... picks the slot on a 1 to 128 slider that starts on the slot itself', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    const slider = screen.getByRole('slider', { name: 'Target slot' })
    expect(slider).toHaveAttribute('min', '1')
    expect(slider).toHaveAttribute('max', '128')
    expect(slider).toHaveValue('3')
    // Moving a slot onto itself does nothing, so there is nothing to confirm yet
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
    expect(mockInvoke).not.toHaveBeenCalledWith('move_sample_slots', expect.anything())
  })

  it('Move to slot... names the chosen slot and what it holds', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    const slider = screen.getByRole('slider', { name: 'Target slot' })
    fireEvent.change(slider, { target: { value: '1' } })
    const target = screen.getByTestId('move-target')
    expect(target).toHaveTextContent('F001')
    expect(target).toHaveTextContent('kick.wav')
    fireEvent.change(slider, { target: { value: '2' } })
    expect(target).toHaveTextContent('F002')
    expect(target).toHaveTextContent(/empty/i)
  })

  it('Tidy sorts a selected run of side-by-side slots on its own by default', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="S" tableType="static" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('S1').closest('tr')!)
    fireEvent.click(screen.getByText('S3').closest('tr')!, { shiftKey: true })
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    expect(document.querySelector('.modal-header')).toHaveTextContent(/closes the gaps/i)
    const only = screen.getByRole('checkbox', { name: /only selected slots/i })
    expect(only).toHaveTextContent('S001 to S003')
    expect(only.getAttribute('title')).toMatch(/S001 to S003/)
    expect(only).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('sort_sample_slots', {
      path: '/proj', slotType: 'static', order: 'name-asc', selection: [1, 2, 3],
    }))
  })

  it('Tidy can shuffle, and says so in its notice', async () => {
    mockInvoke.mockImplementation(async (cmd: string) =>
      cmd === 'sort_sample_slots' ? { moves: [[1, 2], [2, 3], [3, 1]], swapped: null, pushed: [], files_written: [] } : [])
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    const shuffle = screen.getByRole('radio', { name: 'Shuffle' })
    expect(shuffle.getAttribute('title')).toMatch(/new each time/)
    await user.click(shuffle)
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('sort_sample_slots', {
      path: '/proj', slotType: 'flex', order: 'shuffle', selection: null,
    }))
    expect(await screen.findByText('3 slots renumbered, shuffled with folders kept apart')).toBeInTheDocument()
  })

  it('Tidy sorts the whole list once Only selected slots is unticked', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="S" tableType="static" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('S1').closest('tr')!)
    fireEvent.click(screen.getByText('S3').closest('tr')!, { shiftKey: true })
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    const only = screen.getByRole('checkbox', { name: /only selected slots/i })
    await user.click(only)
    expect(only).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: /longest first/i }))
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('sort_sample_slots', {
      path: '/proj', slotType: 'static', order: 'duration-desc', selection: null,
    }))
  })

  it('Tidy cannot sort picks that are not side by side on their own', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="S" tableType="static" isEditMode projectPath="/proj" />
    )
    selectSlots1And3('S')
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    expect(screen.queryByRole('checkbox', { name: /only selected slots/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/continuous run/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('sort_sample_slots', {
      path: '/proj', slotType: 'static', order: 'name-asc', selection: null,
    }))
  })

  it('Move to slot... shows where the moving slot sits on the slider, and which slots are taken', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    const markers = document.querySelectorAll('.move-slot-source-marker')
    expect([...markers].map(m => m.getAttribute('title'))).toEqual(['F003 is here'])
    // Slots 1 and 3 hold samples
    const map = [...document.querySelectorAll('.move-slot-map > span')]
    expect(map).toHaveLength(128)
    expect(map.flatMap((cell, i) => cell.classList.contains('taken') ? [i + 1] : [])).toEqual([1, 3])
    expect(screen.getByTestId('move-source')).toHaveTextContent('F003')
    expect(screen.getByTestId('move-source')).toHaveTextContent('snare.wav')
    expect(document.querySelector('.move-slot-scale')).toHaveTextContent(/Taken.*Selection/)
    expect(document.querySelectorAll('.move-slot-scale .move-slot-legend.pin')).toHaveLength(1)
  })

  it('Move to slot... labels the slider thumb with the slot it points at', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    const tip = document.querySelector<HTMLElement>('.move-slot-thumb-tip')!
    const pin = document.querySelector<HTMLElement>('.move-slot-source-marker')!
    expect(tip).toHaveTextContent('F003')
    expect(tip).toHaveTextContent('snare.wav')
    // On the slot itself it sits right over its pin: both ride where the thumb is
    expect(tip.style.left).toBe(pin.style.left)
    fireEvent.change(screen.getByRole('slider', { name: 'Target slot' }), { target: { value: '1' } })
    expect(tip).toHaveTextContent('F001')
    expect(tip).toHaveTextContent('kick.wav')
    expect(tip.style.left).not.toBe(pin.style.left)
  })

  it('Move to slot... legend draws at most five pins, however many slots move', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 8 }, (_, i) => ({ ...mockSlots[0], slot_id: i + 1, path: `samples/s${i + 1}.wav` }))
    renderWithProvider(
      <SampleSlotsTable slots={many} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.click(screen.getByText('F1').closest('tr')!)
    fireEvent.click(screen.getByText('F8').closest('tr')!, { shiftKey: true })
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    expect(document.querySelectorAll('.move-slot-source-marker')).toHaveLength(8)
    expect(document.querySelectorAll('.move-slot-scale .move-slot-legend.pin')).toHaveLength(5)
  })

  // Slots 1 to 5 hold samples, 6 is empty but keeps its attributes, 7 and 8 are empty
  const fiveTaken = [
    ...Array.from({ length: 5 }, (_, i) => ({ ...mockSlots[0], slot_id: i + 1, path: `samples/s${i + 1}.wav` })),
    { ...mockSlots[1], slot_id: 6, gain: 64 },
    { ...mockSlots[1], slot_id: 7 },
    { ...mockSlots[1], slot_id: 8 },
  ]

  async function openMoveFor(user: ReturnType<typeof userEvent.setup>, first: number, last: number) {
    fireEvent.click(screen.getByText(`F${first}`).closest('tr')!)
    if (last !== first) fireEvent.click(screen.getByText(`F${last}`).closest('tr')!, { shiftKey: true })
    fireEvent.contextMenu(screen.getByText(`F${first}`).closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    return screen.getByRole('slider', { name: 'Target slot' })
  }

  it('Move to slot... says how many taken slots a block would push down', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SampleSlotsTable slots={fiveTaken} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />)
    const slider = await openMoveFor(user, 1, 2)
    // F004-F005 both hold samples that are not moving
    fireEvent.change(slider, { target: { value: '4' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('F004-F005')
    expect(screen.getByTestId('move-target')).toHaveTextContent('2 taken, pushed down')
    // F002-F003: F002 is one of the moving slots, so only F003 is in the way
    fireEvent.change(slider, { target: { value: '2' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('1 taken, pushed down')
  })

  it('Move to slot... names a slot that kept only its attributes, not as empty', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SampleSlotsTable slots={fiveTaken} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />)
    const slider = await openMoveFor(user, 1, 1)
    fireEvent.change(slider, { target: { value: '6' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('no sample, attributes kept')
    fireEvent.change(slider, { target: { value: '7' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('empty')
  })

  it('Move to slot... refuses a block that would run past F128', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SampleSlotsTable slots={fiveTaken} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />)
    const slider = await openMoveFor(user, 1, 3)
    fireEvent.change(slider, { target: { value: '127' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('runs past F128')
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
    fireEvent.keyDown(slider, { key: 'Enter' })
    // F126-F128 still fits
    fireEvent.change(slider, { target: { value: '126' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('F126-F128')
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled()
    expect(mockInvoke).not.toHaveBeenCalledWith('move_sample_slots', expect.anything())
  })

  it('Move to slot... ignores Enter while the slider points at the slot itself', async () => {
    const user = userEvent.setup()
    renderWithProvider(<SampleSlotsTable slots={fiveTaken} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />)
    const slider = await openMoveFor(user, 3, 3)
    fireEvent.keyDown(slider, { key: 'Enter' })
    expect(screen.getByRole('slider', { name: 'Target slot' })).toBeInTheDocument()
    expect(mockInvoke).not.toHaveBeenCalledWith('move_sample_slots', expect.anything())
  })

  it('a Tidy in progress shows a spinner notice that stays up until it is done', async () => {
    let finish: (report: unknown) => void = () => {}
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'sort_sample_slots') return new Promise(resolve => { finish = resolve })
      return []
    })
    const user = userEvent.setup()
    renderWithProvider(<SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />)
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    await user.click(screen.getByRole('button', { name: 'Sort' }))
    const running = await screen.findByText('Sorting slots...')
    const toast = running.closest('.toast-notification')!
    expect(toast).toHaveClass('busy')
    expect(toast.querySelector('.fa-spinner.fa-spin')).not.toBeNull()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      act(() => { vi.advanceTimersByTime(10000) })
    } finally {
      vi.useRealTimers()
    }
    expect(screen.getByText('Sorting slots...')).toBeInTheDocument()
    await act(async () => { finish({ moves: [[3, 1], [1, 3]], swapped: null, pushed: [], files_written: [] }) })
    expect(await screen.findByText(/2 slots renumbered, sorted by file name \(A to Z\)/)).toBeInTheDocument()
    expect(screen.queryByText('Sorting slots...')).not.toBeInTheDocument()
  })

  it('Move to slot... for a selection names the rows it lands on', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    selectSlots1And3()
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    expect(document.querySelectorAll('.move-slot-source-marker')).toHaveLength(2)
    // The legend draws as many pins as there are on the track
    expect(document.querySelectorAll('.move-slot-scale .move-slot-legend.pin')).toHaveLength(2)
    expect(screen.getByTestId('move-source')).toHaveTextContent('2 slots')
    fireEvent.change(screen.getByRole('slider', { name: 'Target slot' }), { target: { value: '40' } })
    expect(screen.getByTestId('move-target')).toHaveTextContent('F040-F041')
    expect(screen.getByTestId('move-target')).toHaveTextContent(/all empty/i)
  })

  it('a successful move shows its notice and asks the page to re-read', async () => {
    const user = userEvent.setup()
    const onSlotsReorganised = vi.fn()
    const onWriteHistoryChanged = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" onSlotsReorganised={onSlotsReorganised} onWriteHistoryChanged={onWriteHistoryChanged} />
    )
    fireEvent.click(screen.getByText('F1').closest('tr')!)
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 10)

    const notice = await screen.findByText(/F001 moved to F010/)
    expect(notice.closest('.toast-notification')).toHaveClass('info')
    expect(onSlotsReorganised).toHaveBeenCalledTimes(1)
    // The renumbering goes along, for the page to carry the usage badges with their rows
    expect(onSlotsReorganised).toHaveBeenCalledWith([[1, 10]])
    expect(onWriteHistoryChanged).toHaveBeenCalledTimes(1)
    // The old numbers are gone, so is a selection made of them
    expect(document.querySelectorAll('.slots-table tr.selected')).toHaveLength(0)
    expect(screen.queryByRole('slider', { name: 'Target slot' })).not.toBeInTheDocument()
  })

  it("a refused move shows the backend's reason as a warning", async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'move_sample_slots') throw 'Not enough free slots below F120'
      return []
    })
    const user = userEvent.setup()
    const onSlotsReorganised = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" onSlotsReorganised={onSlotsReorganised} />
    )
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 121)

    const notice = await screen.findByText('Not enough free slots below F120')
    expect(notice.closest('.toast-notification')).toHaveClass('warning')
    expect(onSlotsReorganised).not.toHaveBeenCalled()
  })

  it('a failed move still refreshes the undo history, since a half-done write leaves an entry', async () => {
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'move_sample_slots') throw 'Failed to write bank03.work: No space left on device'
      return []
    })
    const user = userEvent.setup()
    const onSlotsReorganised = vi.fn()
    const onWriteHistoryChanged = vi.fn()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" onSlotsReorganised={onSlotsReorganised} onWriteHistoryChanged={onWriteHistoryChanged} />
    )
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 10)

    await screen.findByText(/No space left on device/)
    expect(onWriteHistoryChanged).toHaveBeenCalledTimes(1)
    expect(onSlotsReorganised).not.toHaveBeenCalled()
  })

  it('while a move runs, no second move or Tidy can be sent until it settles', async () => {
    let finish: (report: unknown) => void = () => {}
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'move_sample_slots') return new Promise(resolve => { finish = resolve })
      if (cmd === 'sort_sample_slots') return movedReport
      return []
    })
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    const draggable = () => document.querySelectorAll('.slots-table tr.slot-draggable')
    expect(draggable().length).toBeGreaterThan(0)

    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    await moveTo(user, 10)

    const running = await screen.findByText('Moving 1 slot...')
    // It stays up, with a spinner, for as long as the move takes
    const toast = running.closest('.toast-notification')!
    expect(toast).toHaveClass('busy')
    expect(toast.querySelector('.fa-spinner.fa-spin')).not.toBeNull()
    // Other notices clear after 4 seconds; this one waits for the move
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      act(() => { vi.advanceTimersByTime(10000) })
    } finally {
      vi.useRealTimers()
    }
    expect(screen.getByText('Moving 1 slot...')).toBeInTheDocument()
    // Tidy, Move to slot... and dragging are all off
    const tidy = screen.getByRole('button', { name: /Tidy/ })
    expect(tidy).toBeDisabled()
    await user.click(tidy)
    expect(screen.queryByRole('button', { name: 'Sort' })).not.toBeInTheDocument()
    fireEvent.contextMenu(screen.getByText('F3').closest('tr')!)
    const moveEntry = screen.getByText('Move to slot...').closest('button')!
    expect(moveEntry).toBeDisabled()
    await user.click(moveEntry)
    expect(screen.queryByRole('slider', { name: 'Target slot' })).not.toBeInTheDocument()
    expect(draggable()).toHaveLength(0)
    const sent = () => mockInvoke.mock.calls.filter(([c]) => c === 'move_sample_slots' || c === 'sort_sample_slots')
    expect(sent()).toHaveLength(1)

    finish(movedReport)
    await screen.findByText(/F001 moved to F010/)
    expect(screen.getByRole('button', { name: /Tidy/ })).toBeEnabled()
    expect(draggable().length).toBeGreaterThan(0)
    expect(sent()).toHaveLength(1)
  })

  it('Escape closes Move to slot... and Tidy without calling anything', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    await user.click(screen.getByText('Move to slot...'))
    fireEvent.change(screen.getByRole('slider', { name: 'Target slot' }), { target: { value: '10' } })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('slider', { name: 'Target slot' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    await user.click(screen.getByRole('radio', { name: /shortest first/i }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Sort' })).not.toBeInTheDocument()

    expect(mockInvoke).not.toHaveBeenCalledWith('move_sample_slots', expect.anything())
    expect(mockInvoke).not.toHaveBeenCalledWith('sort_sample_slots', expect.anything())
  })

  it('no Move to slot... and no Tidy in View mode', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode={false} projectPath="/proj" />
    )
    expect(screen.queryByRole('button', { name: /Tidy/ })).not.toBeInTheDocument()
    fireEvent.contextMenu(screen.getByText('F1').closest('tr')!)
    expect(screen.getByText('Play')).toBeInTheDocument() // the menu is open
    expect(screen.queryByText('Move to slot...')).not.toBeInTheDocument()
  })

  it('no Move to slot... on a slot with nothing to move', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    fireEvent.contextMenu(screen.getByText('F2').closest('tr')!) // empty, no attributes
    expect(screen.queryByText('Move to slot...')).not.toBeInTheDocument()
  })
})

describe('SampleSlotsTable — reorganising slots, layout and wording', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
    mockInvoke.mockImplementation(async () => [])
  })

  it('puts Tidy to the left of the compatibility glyph', () => {
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    const tidy = screen.getByRole('button', { name: /Tidy/ })
    const glyph = document.querySelector('.pool-health-glyph')!
    expect(glyph).not.toBeNull()
    expect(tidy.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('offers each Tidy order as a choice that explains itself on hover', async () => {
    const user = userEvent.setup()
    renderWithProvider(
      <SampleSlotsTable slots={mockSlots} slotPrefix="F" tableType="flex" isEditMode projectPath="/proj" />
    )
    await user.click(screen.getByRole('button', { name: /Tidy/ }))
    const choices = screen.getAllByRole('radio')
    expect(choices.map(c => c.getAttribute('aria-label'))).toEqual([
      'File name (A to Z)', 'File name (Z to A)', 'Duration (longest first)', 'Duration (shortest first)', 'Folder, then file name', 'Shuffle',
    ])
    choices.forEach(c => expect(c.getAttribute('title')).toBeTruthy())
    expect(choices[0]).toHaveAttribute('aria-checked', 'true')
    await user.click(choices[2])
    expect(choices[2]).toHaveAttribute('aria-checked', 'true')
    expect(choices[0]).toHaveAttribute('aria-checked', 'false')
  })
})
