import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { AudioFileTable } from './AudioFileTable'
import type { AudioFile, PoolUsageEntry } from '../types/audioFile'

const invokeMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }))

// invokeMock is module-scoped: without a reset, a mockResolvedValue set by one test
// (e.g. the recursive-search test below) leaks into every later test that renders
// with poolRoot set, resolving the unrelated compat-inspection effect with stale
// data and triggering an unawaited setState outside act().
beforeEach(() => { invokeMock.mockReset(); })

const files: AudioFile[] = [
  { name: 'kick.wav', size: 1024, channels: 2, bit_rate: 16, sample_rate: 44100, is_directory: false, path: '/AUDIO/kick.wav' },
  { name: 'snare.wav', size: 2048, channels: 1, bit_rate: 24, sample_rate: 48000, is_directory: false, path: '/AUDIO/snare.wav' },
]

function renderTable(props: Partial<React.ComponentProps<typeof AudioFileTable>> = {}) {
  return render(
    <AudioFileTable
      files={files}
      selectedFiles={new Set()}
      onFileClick={vi.fn()}
      isLoading={false}
      emptyMessage="No audio files"
      tableId="test-table"
      {...props}
    />
  )
}

describe('AudioFileTable', () => {
  it('renders all columns by default (Name, Format, Bit, kHz, Size)', () => {
    renderTable()
    expect(screen.getByText('Name')).toBeInTheDocument()
    expect(screen.getByText('Format')).toBeInTheDocument()
    expect(screen.getByText('Bit')).toBeInTheDocument()
    expect(screen.getByText('kHz')).toBeInTheDocument()
    expect(screen.getByText('Size')).toBeInTheDocument()
  })

  it('honors initialColumnVisibility — only Name and Size when others are hidden', () => {
    renderTable({ initialColumnVisibility: { format: false, bitrate: false, samplerate: false } })
    expect(screen.getByText('Name')).toBeInTheDocument()
    expect(screen.getByText('Size')).toBeInTheDocument()
    expect(screen.queryByText('Format')).not.toBeInTheDocument()
    expect(screen.queryByText('Bit')).not.toBeInTheDocument()
    expect(screen.queryByText('kHz')).not.toBeInTheDocument()
  })

  it('renders the file rows', () => {
    renderTable()
    expect(screen.getByText('kick.wav')).toBeInTheDocument()
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })

  it('shows the Show/Hide Columns control', () => {
    renderTable()
    expect(screen.getByTitle(/Show\/Hide Columns/i)).toBeInTheDocument()
  })

  it('focuses the search input on Ctrl+F', () => {
    // The realistic regression here is a ref that was never attached, not broken
    // hook logic - useSearchShortcut has its own unit tests.
    renderTable()
    const input = screen.getByPlaceholderText('Search...')
    expect(document.activeElement).not.toBe(input)

    fireEvent.keyDown(document, { key: 'f', ctrlKey: true })

    expect(document.activeElement).toBe(input)
  })

  it('shows the pool-relative path on hover when poolRoot is set', () => {
    renderTable({ poolRoot: '/AUDIO' })
    expect(screen.getByText('kick.wav').closest('td')?.getAttribute('title')).toBe('AUDIO/kick.wav')
  })

  it('falls back to the plain name as hover title when poolRoot is absent', () => {
    renderTable()
    expect(screen.getByText('kick.wav').closest('td')?.getAttribute('title')).toBe('kick.wav')
  })

  it('searches recursively from the current directory when searchRoot is set', async () => {
    // A match that lives in a subfolder — not in the current-directory `files`.
    invokeMock.mockResolvedValue([
      { name: 'deep-hat.wav', size: 10, channels: 2, bit_rate: 16, sample_rate: 44100, is_directory: false, path: '/AUDIO/Drums/hats/deep-hat.wav' },
    ] satisfies AudioFile[])
    renderTable({ poolRoot: '/AUDIO', searchRoot: '/AUDIO/Drums' })

    await userEvent.type(screen.getByPlaceholderText('Search...'), 'deep')

    // Recursion roots at the current directory, not the pool root.
    expect(invokeMock).toHaveBeenCalledWith('list_audio_directory_recursive', { path: '/AUDIO/Drums' })
    expect(await screen.findByText('deep-hat.wav')).toBeInTheDocument()
    expect(screen.queryByText('kick.wav')).not.toBeInTheDocument()
  })

  it('makes a selected directory row draggable so it can be dropped on the pool', () => {
    const dirFiles: AudioFile[] = [
      { name: 'Drums', size: 0, channels: 0, bit_rate: null, sample_rate: null, is_directory: true, path: '/src/Drums' },
    ]
    renderTable({ files: dirFiles, draggable: true, selectedFiles: new Set(['/src/Drums']) })
    const row = screen.getByText('Drums').closest('tr')!
    expect(row.getAttribute('draggable')).toBe('true')
  })

  it('does not make an unselected directory row draggable', () => {
    const dirFiles: AudioFile[] = [
      { name: 'Drums', size: 0, channels: 0, bit_rate: null, sample_rate: null, is_directory: true, path: '/src/Drums' },
    ]
    renderTable({ files: dirFiles, draggable: true, selectedFiles: new Set() })
    const row = screen.getByText('Drums').closest('tr')!
    expect(row.getAttribute('draggable')).toBe('false')
  })

  it('fires onFileDoubleClick when a row is double-clicked', async () => {
    const onDouble = vi.fn()
    const dirFiles: AudioFile[] = [
      { name: 'Drums', size: 0, channels: 0, bit_rate: null, sample_rate: null, is_directory: true, path: '/src/Drums' },
    ]
    renderTable({ files: dirFiles, onFileDoubleClick: onDouble })
    await userEvent.dblClick(screen.getByText('Drums'))
    expect(onDouble).toHaveBeenCalledWith(dirFiles[0], 0, expect.anything())
  })

  it('fires onFileDoubleClick from a dnd-kit (pointer-drag) row too', async () => {
    const onDouble = vi.fn()
    const dirFiles: AudioFile[] = [
      { name: 'Drums', size: 0, channels: 0, bit_rate: null, sample_rate: null, is_directory: true, path: '/src/Drums' },
    ]
    // dndMode rows (used by the Source pane so macOS drag works) live inside a DndContext.
    render(
      <DndContext>
        <AudioFileTable
          files={dirFiles}
          selectedFiles={new Set()}
          onFileClick={vi.fn()}
          onFileDoubleClick={onDouble}
          isLoading={false}
          emptyMessage="No audio files"
          tableId="dnd-table"
          draggable
          dndMode
        />
      </DndContext>
    )
    await userEvent.dblClick(screen.getByText('Drums'))
    expect(onDouble).toHaveBeenCalledWith(dirFiles[0], 0, expect.anything())
  })

  // usageMap keys are normalized-lowercase (as produced by the Rust get_pool_usage
  // command), while file.path ('/AUDIO/kick.wav') keeps its original case - these
  // tests use lowercase keys throughout to prove the case-insensitive lookup works.
  it('shows Usage badges (audible and referenced) and a dash for unreferenced files, only when usageMap is set', () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
        { project: 'PROJ2', project_path: '/set/PROJ2', bank: 1, kind: 'lock', track: 2, part: null, pattern: 3, step: 5, audible: false, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    expect(screen.getByText('Usage')).toBeInTheDocument()
    expect(screen.getByText('✓ 1')).toBeInTheDocument()
    expect(screen.getByText('○ 1')).toBeInTheDocument()
    // snare.wav has no usageMap entry
    const snareRow = screen.getByText('snare.wav').closest('tr')!
    expect(snareRow.querySelector('.usage-none')?.textContent).toBe('—')
  })

  it('shows a dim "assigned" badge for a file loaded into a slot but not referenced by any track or pattern', () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'assigned', track: 0, part: null, pattern: null, step: null, audible: false, slot: 'F5' },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    const badge = screen.getByText('· 1')
    expect(badge).toHaveClass('usage-badge', 'assigned')
    expect(screen.queryByText('✓ 1')).not.toBeInTheDocument()
    expect(screen.queryByText('○ 1')).not.toBeInTheDocument()
  })

  it('opens an "assigned" popover listing the project and slot label, not bank/track/pattern', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'assigned', track: 0, part: null, pattern: null, step: null, audible: false, slot: 'F5' },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('· 1'))
    expect(document.querySelector('.usage-popover-entry')!.textContent).toBe('PROJ1 · Slot F5')
  })

  it('does not show a Usage column when usageMap is absent', () => {
    renderTable({ poolRoot: '/AUDIO' })
    expect(screen.queryByText('Usage')).not.toBeInTheDocument()
  })

  it('Usage header tooltip defaults to Set-wide scope, and switches to project scope when usageScope="project"', () => {
    const { rerender } = renderTable({ poolRoot: '/AUDIO', usageMap: {} })
    const headerContent = () => screen.getByText('Usage').closest('.header-content')!
    expect(headerContent().getAttribute('title')).toMatch(/across every project of this Set/)

    rerender(
      <AudioFileTable
        files={files}
        selectedFiles={new Set()}
        onFileClick={vi.fn()}
        isLoading={false}
        emptyMessage="No audio files"
        tableId="test-table"
        poolRoot="/AUDIO"
        usageMap={{}}
        usageScope="project"
      />
    )
    expect(headerContent().getAttribute('title')).toMatch(/currently loaded project only/)
  })

  it('shows a spinner next to the Usage header while cross-project usage is loading, and hides (not unmounts) it once resolved', () => {
    const { rerender } = renderTable({ poolRoot: '/AUDIO', usageMap: {}, usageLoading: true })
    const usageHeader = screen.getByText('Usage').closest('.header-content')!
    const spinner = usageHeader.querySelector('.usage-header-spinner')
    expect(spinner).toBeTruthy()
    expect(spinner).not.toHaveClass('usage-header-spinner-hidden')

    rerender(
      <AudioFileTable
        files={files}
        selectedFiles={new Set()}
        onFileClick={vi.fn()}
        isLoading={false}
        emptyMessage="No audio files"
        tableId="test-table"
        poolRoot="/AUDIO"
        usageMap={{}}
        usageLoading={false}
      />
    )
    expect(screen.getByText('Usage').closest('.header-content')!.querySelector('.usage-header-spinner')).toHaveClass('usage-header-spinner-hidden')
  })

  it('opens a project-prefixed usage popover when a badge is clicked', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('✓ 1'))
    expect(document.querySelector('.usage-popover-entry')!.textContent).toBe('PROJ1 · Bank A (1) · Part 1 · T1 · Machine')
  })

  it('links each usage entry\'s project name to that project page', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ 1', project_path: '/set/PROJ 1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('✓ 1'))
    const link = screen.getByRole('link', { name: 'PROJ 1' })
    // HashRouter: '#/project?path=…&name=…' is exactly what ProjectDetail reads.
    expect(link).toHaveAttribute('href', '#/project?path=%2Fset%2FPROJ%201&name=PROJ%201')
  })

  it('adds fromPool/fromSet so the project page offers "Back to Audio Pool"', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap, usageBackToPool: { path: '/set/AUDIO', name: 'MySet' } })
    await userEvent.click(screen.getByText('✓ 1'))
    expect(screen.getByRole('link', { name: 'PROJ1' })).toHaveAttribute(
      'href',
      '#/project?path=%2Fset%2FPROJ1&name=PROJ1&fromPool=%2Fset%2FAUDIO&fromSet=MySet'
    )
  })

  it('opens the project on the slot the usage entry came from', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: 'F6' },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('\u2713 1'))
    const link = screen.getByRole('link', { name: 'PROJ1' })
    expect(link).toHaveAttribute('href', '#/project?path=%2Fset%2FPROJ1&name=PROJ1&tab=flex-slots&slot=6')
    expect(link).toHaveAttribute('title', 'Open PROJ1 on slot F6')
  })

  it('sends a static slot to the Static tab', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'assigned', track: 0, part: null, pattern: null, step: null, audible: false, slot: 'S128' },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('\u00b7 1'))
    expect(screen.getByRole('link', { name: 'PROJ1' })).toHaveAttribute(
      'href', '#/project?path=%2Fset%2FPROJ1&name=PROJ1&tab=static-slots&slot=128'
    )
  })

  it('keeps the slot target alongside fromPool/fromSet', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: 'F2' },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap, usageBackToPool: { path: '/set/AUDIO', name: 'MySet' } })
    await userEvent.click(screen.getByText('\u2713 1'))
    expect(screen.getByRole('link', { name: 'PROJ1' })).toHaveAttribute(
      'href',
      '#/project?path=%2Fset%2FPROJ1&name=PROJ1&tab=flex-slots&slot=2&fromPool=%2Fset%2FAUDIO&fromSet=MySet'
    )
  })

  it('falls back to the plain project link when the entry names no slot', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('\u2713 1'))
    const link = screen.getByRole('link', { name: 'PROJ1' })
    expect(link).toHaveAttribute('href', '#/project?path=%2Fset%2FPROJ1&name=PROJ1')
    expect(link).toHaveAttribute('title', 'Open PROJ1')
  })

  it('sorts by Usage (audible-weighted total) when the Usage header is clicked', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
      '/audio/snare.wav': [],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    await userEvent.click(screen.getByText('Usage'))
    const names = screen.getAllByText(/\.wav$/).map(el => el.textContent)
    expect(names[0]).toBe('snare.wav') // ascending: 0 usage first
  })

  it('filters rows via the Usage dropdown (Used / Referenced / Unused)', async () => {
    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    renderTable({ poolRoot: '/AUDIO', usageMap })
    const usageHeader = screen.getByText('Usage').closest('.header-content')!
    await userEvent.click(usageHeader.querySelector('.filter-icon')!)
    await userEvent.click(screen.getByText('Unused'))
    expect(screen.queryByText('kick.wav')).not.toBeInTheDocument()
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })

  it('re-filters rows when usageMap arrives after mount with a Used filter already active', async () => {
    const { rerender } = renderTable({ poolRoot: '/AUDIO', usageMap: {} })

    const usageHeader = screen.getByText('Usage').closest('.header-content')!
    await userEvent.click(usageHeader.querySelector('.filter-icon')!)
    await userEvent.click(screen.getByText('Used (plays)'))

    // usageMap is empty — nothing is used yet, so both files are filtered out.
    expect(screen.queryByText('kick.wav')).not.toBeInTheDocument()
    expect(screen.queryByText('snare.wav')).not.toBeInTheDocument()

    const usageMap: Record<string, PoolUsageEntry[]> = {
      '/audio/kick.wav': [
        { project: 'PROJ1', project_path: '/set/PROJ1', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: null },
      ],
    }
    rerender(
      <AudioFileTable
        files={files}
        selectedFiles={new Set()}
        onFileClick={vi.fn()}
        isLoading={false}
        emptyMessage="No audio files"
        tableId="test-table"
        poolRoot="/AUDIO"
        usageMap={usageMap}
      />
    )

    expect(await screen.findByText('kick.wav')).toBeInTheDocument()
    expect(screen.queryByText('snare.wav')).not.toBeInTheDocument()
  })

  it('marks a file the Octatrack refuses, and says it may be its channels', async () => {
    invokeMock.mockResolvedValue([
      { path: '/AUDIO/kick.wav', compatibility: 'incompatible' },
      { path: '/AUDIO/snare.wav', compatibility: 'compatible' },
    ])
    renderTable({ poolRoot: '/AUDIO' })
    const badge = await screen.findByTitle('Incompatible bit depth, or more than two channels')
    expect(badge.closest('tr')).toHaveTextContent('kick.wav')
  })

  it('filters rows via the Compat dropdown, matching the Sample Slots table categories', async () => {
    invokeMock.mockResolvedValue([
      { path: '/AUDIO/kick.wav', compatibility: 'compatible' },
      { path: '/AUDIO/snare.wav', compatibility: 'wrong_rate' },
    ])
    renderTable({ poolRoot: '/AUDIO' })
    await screen.findByTitle('Compatible (WAV/AIFF, 16/24-bit, 44.1kHz)')

    const compatHeader = screen.getByText('Compat').closest('.header-content')!
    await userEvent.click(compatHeader.querySelector('.filter-icon')!)
    await userEvent.click(screen.getByText('Wrong Rate :|'))

    expect(screen.queryByText('kick.wav')).not.toBeInTheDocument()
    expect(screen.getByText('snare.wav')).toBeInTheDocument()
  })
})
