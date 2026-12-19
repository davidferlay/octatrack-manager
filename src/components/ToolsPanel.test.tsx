import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ToolsPanel } from './ToolsPanel'
import { ProjectsProvider } from '../context/ProjectsContext'

const invokeMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))

function baseProps() {
  return {
    projectPath: '/set/MyProject',
    projectName: 'MyProject',
    banks: [],
    loadedBankIndices: new Set<number>(),
    sampleSlots: {
      flex_slots: [
        { path: 'kick.mp3', compatibility: 'unknown', file_exists: true },
        { path: null, compatibility: null, file_exists: false },
      ],
      static_slots: [
        { path: '../AUDIO/snare48.wav', compatibility: 'wrong_rate', file_exists: true },
      ],
    },
  }
}

function renderPanel(props: Partial<React.ComponentProps<typeof ToolsPanel>> = {}) {
  return render(
    <MemoryRouter>
      <ProjectsProvider>
        <ToolsPanel {...baseProps()} {...props} />
      </ProjectsProvider>
    </MemoryRouter>
  )
}

describe('ToolsPanel - Fix Project Samples', () => {
  it('lists "Fix Incompatible Samples" as an operation option', async () => {
    invokeMock.mockResolvedValue(null)
    renderPanel()
    expect(screen.getByRole('option', { name: 'Fix Incompatible Samples' })).toBeInTheDocument()
    // Flush the unrelated mount-time audio-pool-status effect so its state
    // update settles inside an act() boundary before the test ends.
    await waitFor(() => {})
  })

  it('pre-selects the operation when initialOperation is set', async () => {
    invokeMock.mockResolvedValue(null)
    renderPanel({ initialOperation: 'fix_project_samples' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: /operation/i })).toHaveValue('fix_project_samples'))
  })

  it('scans referenced-incompatible slots only by default, and shows unreferenced project files too once the option is checked', async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve(['/set/MyProject/loop.aif'])
      if (cmd === 'inspect_audio_files') return Promise.resolve([{ path: '/set/MyProject/loop.aif', compatibility: 'unknown' }])
      return Promise.resolve(null)
    })
    renderPanel({ initialOperation: 'fix_project_samples' })
    // 2 referenced-incompatible slots (kick.mp3, snare48.wav); the unreferenced
    // file (loop.aif) is scanned in the background but excluded from the count
    // until "Include un-referenced samples of project" is checked (off by default).
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /incompatible audio file/ })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: /Include un-referenced samples of project/ }))
    await waitFor(() => expect(screen.getByText('3')).toBeInTheDocument())
  })

  it('shows scan progress advancing from 0% (listing) through 20% (inspecting) to done', async () => {
    let resolveList: (v: string[]) => void = () => {}
    let resolveInspect: (v: unknown[]) => void = () => {}
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return new Promise(resolve => { resolveList = resolve })
      if (cmd === 'inspect_audio_files') return new Promise(resolve => { resolveInspect = resolve })
      return Promise.resolve(null)
    })
    renderPanel({ initialOperation: 'fix_project_samples' })

    await waitFor(() => expect(screen.getByText(/Scanning project samples\.\.\. 0%/)).toBeInTheDocument())
    resolveList(['/set/MyProject/loop.aif'])
    await waitFor(() => expect(screen.getByText(/Scanning project samples\.\.\. 20%/)).toBeInTheDocument())
    resolveInspect([{ path: '/set/MyProject/loop.aif', compatibility: 'unknown' }])
    // Scan finished - the loading row (with its percentage) is replaced by the count.
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument())
    expect(screen.queryByText(/Scanning project samples/)).not.toBeInTheDocument()
  })

  it('normalizes a "../" slot path so a pool-referenced file is attributed to the Audio Pool, not the project', async () => {
    // baseProps() already has a static slot at '../AUDIO/snare48.wav' (wrong_rate).
    // Use a project path distinct from the other tests' so this test's mount-time
    // "copy_bank" default (before initialOperation flips it to fix_project_samples)
    // is the one that populates audioPoolStatus via get_audio_pool_status, with no
    // sessionStorage leakage from earlier tests sharing the same projectPath key.
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'get_audio_pool_status') return Promise.resolve({ exists: true, path: '/set/AUDIO', set_path: '/set' })
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({ projectPath: '/set/OtherProject', initialOperation: 'fix_project_samples' })
    await waitFor(() => expect(screen.getByRole('button', { name: /incompatible audio file/ })).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: /incompatible audio file/ }))

    // `source` itself isn't rendered anywhere yet (coverage limitation - see report),
    // but the underlying normalized path IS what the list modal's Location column
    // renders, so the fix is observable there: a correctly-normalized pool path
    // ('/set/OtherProject/../AUDIO/snare48.wav' -> '/set/AUDIO/snare48.wav') should
    // show as "AUDIO/", not the un-normalized "OtherProject/../AUDIO".
    expect(await screen.findByTitle('AUDIO/')).toBeInTheDocument()
    expect(screen.queryByTitle('OtherProject/../AUDIO')).not.toBeInTheDocument()
  })

  it('does not count a slot whose file is missing from disk as incompatible', async () => {
    // A missing file (file_exists: false) is never inspected by the backend,
    // which reports its compatibility as "unknown" anyway (project_reader.rs)
    // - the same string used for a genuinely-inspected unrecognized format.
    // Without checking file_exists, a missing file would be double-booked
    // into this tool (which can't fix a file that isn't there) as well as
    // Fix Missing Samples (the actual tool for this case).
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({
      initialOperation: 'fix_project_samples',
      sampleSlots: {
        flex_slots: [{ path: 'missing.wav', compatibility: 'unknown', file_exists: false }],
        static_slots: [],
      },
    })
    await waitFor(() => expect(screen.getByText('0')).toBeInTheDocument())
    expect(screen.getByText(/samples can all be played by the Octatrack/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /incompatible audio file/ })).not.toBeInTheDocument()
  })

  it('opens FixProjectFilesModal on Execute', async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({ initialOperation: 'fix_project_samples' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Execute' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Execute' }))
    expect(screen.getByText(/Review planned changes/)).toBeInTheDocument()
  })

  it('dedupes multiple slots referencing the same resolved file into a single incompatible entry', async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({
      initialOperation: 'fix_project_samples',
      sampleSlots: {
        // Two Flex slots and one Static slot all resolve to the SAME physical
        // file ('kick.mp3' in the project root). Without dedup by resolved
        // path, this would inflate the count to 3 and list the file 3 times.
        flex_slots: [
          { path: 'kick.mp3', compatibility: 'unknown', file_exists: true },
          { path: 'kick.mp3', compatibility: 'unsupported_format', file_exists: true },
        ],
        static_slots: [
          { path: 'kick.mp3', compatibility: 'unknown', file_exists: true },
        ],
      },
    })
    // Only one incompatible file should be counted, not three, despite three
    // slots referencing the same resolved path.
    await waitFor(() => expect(screen.getByText('1')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /incompatible audio file/ })).toHaveTextContent('1')
    expect(screen.queryByText(/^3$/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /incompatible audio file/ }))
    // The list modal must also show a single row for this file, not three.
    expect(await screen.findByText('Showing 1 of 1 files')).toBeInTheDocument()
  })

  it('dedupes a referenced Windows-path slot against the same file returned with native backslashes by the recursive scan', async () => {
    // Windows-only bug: referencedSlotEntries resolves 'kick.mp3' by joining
    // `${projectPath}/${slot.path}` (a forward slash), then normalizePath() only
    // rewrites '/'-separated segments and never touches '\', so with a backslash
    // projectPath the resolved referenced path keeps mixed separators
    // ('C:\Project/kick.mp3'). Meanwhile list_audio_files_recursive (Rust, native)
    // returns the SAME file with all-backslash separators ('C:\Project\kick.mp3').
    // Pre-fix, the plain Set.has() comparison treated these as two different files,
    // so the file showed up in BOTH the referenced bucket and the unreferenced
    // bucket (duplicate row, count of 2). Post-fix, comparing via usageKey()
    // (lowercase + backslash-to-forward-slash) recognizes them as the same file.
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve(['C:\\Project\\kick.mp3'])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({
      projectPath: 'C:\\Project',
      initialOperation: 'fix_project_samples',
      sampleSlots: {
        flex_slots: [{ path: 'kick.mp3', compatibility: 'unknown', file_exists: true }],
        static_slots: [],
      },
    })
    await waitFor(() => expect(screen.getByText('1')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /incompatible audio file/ })).toHaveTextContent('1')
    expect(screen.queryByText(/^2$/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /incompatible audio file/ }))
    // The list modal must also show a single row for this file, not two.
    expect(await screen.findByText('Showing 1 of 1 files')).toBeInTheDocument()
  })

  it('does not double-count usage for a pool-resident file this project itself references (dedup by project name)', async () => {
    // '../AUDIO/kick48.wav' resolves (from '/set/DedupUsageProject') to
    // '/set/AUDIO/kick48.wav', which lives under the mocked Audio Pool path
    // '/set/AUDIO'. This project's own static slot references it, producing
    // one entry in projectUsageMap tagged with this project's own name
    // ('MyProject', from baseProps). get_pool_usage is mocked to return the
    // IDENTICAL usage entry for the SAME resolved path, tagged with the SAME
    // project name - exactly what compute_pool_usage would report for a
    // pool file the current project references itself. Pre-fix, the naive
    // merge concatenates both and shows "✓ 2"; post-fix, the pool-side
    // duplicate (same project) is dropped and it shows "✓ 1".
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'get_audio_pool_status') return Promise.resolve({ exists: true, path: '/set/AUDIO', set_path: '/set' })
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      if (cmd === 'get_pool_usage') return Promise.resolve({
        '/set/audio/kick48.wav': [
          { project: 'MyProject', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true },
        ],
      })
      return Promise.resolve(null)
    })
    renderPanel({
      projectPath: '/set/DedupUsageProject',
      initialOperation: 'fix_project_samples',
      sampleSlots: {
        flex_slots: [],
        static_slots: [{ path: '../AUDIO/kick48.wav', compatibility: 'wrong_rate', file_exists: true }],
      },
      slotUsage: {
        static_usage: [
          [{ bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true }],
        ],
        flex_usage: [],
      },
    })
    await waitFor(() => expect(screen.getByRole('button', { name: /incompatible audio file/ })).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: /incompatible audio file/ }))

    expect(await screen.findByTitle('Played in 1 place - click for details')).toBeInTheDocument()
    expect(screen.queryByTitle(/Played in 2 places/)).not.toBeInTheDocument()
  })

  it('collects which slot(s) reference each incompatible file, deduped by resolved path', async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      if (cmd === 'get_pool_usage') return Promise.resolve({})
      return Promise.resolve(null)
    })
    renderPanel({
      initialOperation: 'fix_project_samples',
      sampleSlots: {
        flex_slots: [{ path: 'kick.mp3', compatibility: 'unknown', file_exists: true }],
        static_slots: [{ path: 'kick.mp3', compatibility: 'unknown', file_exists: true }],
      },
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Execute' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Execute' }))
    // one row for the one physical file, tagged with both slots that reference it
    expect(await screen.findByText('F1, S1')).toBeInTheDocument()
  })

  it('shows "Computing usage…" (not "Not referenced") while this project\'s own slotUsage prop has not resolved yet, even though poolUsageLoading is already false', async () => {
    // baseProps() passes no slotUsage prop, so it defaults to null ("not yet
    // arrived"), while poolUsageLoading resolves to false almost immediately here
    // since get_audio_pool_status/get_pool_usage aren't mocked to report a pool.
    // Pre-fix, usageLoading was poolUsageLoading alone, so the incompatible
    // kick.mp3 row (no usage entries yet) would flash "Not referenced" even
    // though slotUsage genuinely hasn't loaded. Post-fix, usageLoading also
    // factors in `!slotUsage`, so it shows the loading state instead.
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_audio_files_recursive') return Promise.resolve([])
      if (cmd === 'inspect_audio_files') return Promise.resolve([])
      return Promise.resolve(null)
    })
    renderPanel({ initialOperation: 'fix_project_samples' })
    await waitFor(() => expect(screen.getByRole('button', { name: /incompatible audio file/ })).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: /incompatible audio file/ }))
    // Both incompatible slots from baseProps() (kick.mp3, snare48.wav) have no
    // usage entries yet, so both should show the loading state.
    expect((await screen.findAllByTitle('Computing usage…')).length).toBe(2)
    expect(screen.queryByTitle('Not referenced in any project of this set')).not.toBeInTheDocument()
  })
})

describe('ToolsPanel - initialOperation one-shot consumption', () => {
  it('calls onInitialOperationConsumed exactly once when initialOperation is applied', async () => {
    invokeMock.mockResolvedValue(null)
    const onInitialOperationConsumed = vi.fn()
    renderPanel({ initialOperation: 'fix_project_samples', onInitialOperationConsumed })

    await waitFor(() => expect(screen.getByRole('combobox', { name: /operation/i })).toHaveValue('fix_project_samples'))
    expect(onInitialOperationConsumed).toHaveBeenCalledTimes(1)

    // Flush any remaining mount-time effects so state updates settle inside
    // an act() boundary before the test ends.
    await waitFor(() => {})
    expect(onInitialOperationConsumed).toHaveBeenCalledTimes(1)
  })

  it('does not call onInitialOperationConsumed when initialOperation is not set', async () => {
    invokeMock.mockResolvedValue(null)
    const onInitialOperationConsumed = vi.fn()
    renderPanel({ onInitialOperationConsumed })

    await waitFor(() => {})
    expect(onInitialOperationConsumed).not.toHaveBeenCalled()
  })
})

describe('ToolsPanel - Copy Banks source None / All', () => {
  const banks = Array.from({ length: 16 }, (_, i) => ({
    name: `Bank ${String.fromCharCode(65 + i)}`,
  })) as unknown as React.ComponentProps<typeof ToolsPanel>['banks']

  /** The source panel's bank grid, excluding its None / All row. */
  const sourceBankButtons = () =>
    Array.from(document.querySelectorAll(
      '.tools-source-panel .tools-multi-btn.bank-btn:not(.tools-select-all)'
    )) as HTMLButtonElement[]
  const selectedSourceBanks = () =>
    sourceBankButtons().filter(b => b.className.includes('selected')).map(b => b.textContent)
  const sourceAction = (label: string) =>
    Array.from(document.querySelectorAll(
      '.tools-source-panel .tools-multi-btn.bank-btn.tools-select-all'
    )).find(b => b.textContent?.trim() === label) as HTMLButtonElement

  async function renderCopyBanks(loaded: number[]) {
    // Settings are remembered per project in sessionStorage; start clean so the
    // operation is Copy Banks whatever an earlier test left behind.
    sessionStorage.clear()
    const r = renderPanel({ banks, loadedBankIndices: new Set(loaded) })
    await userEvent.setup().selectOptions(
      await screen.findByLabelText('Operation'), 'copy_bank'
    )
    return r
  }

  it('offers None and All under the source bank grid', async () => {
    await renderCopyBanks([0, 1, 2, 3])
    expect(sourceAction('None')).toBeTruthy()
    expect(sourceAction('All')).toBeTruthy()
  })

  it('All selects every bank the source project has, and marks itself selected', async () => {
    const user = userEvent.setup()
    await renderCopyBanks([0, 1, 2])
    await user.click(sourceAction('All'))

    // Only the banks that exist - never a blind A-P.
    expect(selectedSourceBanks()).toEqual(['A', 'B', 'C'])
    expect(sourceAction('All').className).toContain('selected')
  })

  it('All is a toggle', async () => {
    const user = userEvent.setup()
    await renderCopyBanks([0, 1, 2])
    await user.click(sourceAction('All'))
    await user.click(sourceAction('All'))
    expect(selectedSourceBanks()).toEqual([])
  })

  it('None clears whatever was selected', async () => {
    const user = userEvent.setup()
    await renderCopyBanks([0, 1, 2, 3])
    await user.click(sourceAction('All'))
    expect(selectedSourceBanks().length).toBeGreaterThan(0)

    await user.click(sourceAction('None'))
    expect(selectedSourceBanks()).toEqual([])
    expect(sourceAction('All').className).not.toContain('selected')
  })

  it('All is not marked selected while only some banks are chosen', async () => {
    await renderCopyBanks([0, 1, 2, 3])
    // Bank A is selected by default, which is not "all".
    expect(selectedSourceBanks()).toEqual(['A'])
    expect(sourceAction('All').className).not.toContain('selected')
  })

  it('selecting All drives the pairing hint', async () => {
    const user = userEvent.setup()
    await renderCopyBanks([0, 1, 2])
    await user.click(sourceAction('All'))
    expect(await screen.findByText('3 banks - destination locked to 3 consecutive banks'))
      .toBeInTheDocument()
  })

  it('leaves the destination grid alone', async () => {
    const user = userEvent.setup()
    await renderCopyBanks([0, 1, 2, 3])
    await user.click(sourceAction('None'))
    // The destination has its own None / All row, untouched by the source's.
    const destActions = document.querySelectorAll(
      '.tools-dest-panel .tools-multi-btn.bank-btn.tools-select-all'
    )
    expect(destActions).toHaveLength(2)
  })
})


describe('ToolsPanel - Export / Import', () => {
  const banks = Array.from({ length: 16 }, (_, i) => ({
    name: `Bank ${String.fromCharCode(65 + i)}`,
  })) as unknown as React.ComponentProps<typeof ToolsPanel>['banks']

  async function renderExportImport() {
    sessionStorage.clear()
    invokeMock.mockResolvedValue(null)
    renderPanel({ banks, loadedBankIndices: new Set([0, 1, 2, 3]) })
    await userEvent.setup().selectOptions(await screen.findByLabelText('Operation'), 'export_import')
  }

  it('shows its own panel with a single Execute button', async () => {
    await renderExportImport()
    expect(screen.getByRole('button', { name: 'Export' })).toHaveClass('selected')
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Execute/ })).toHaveLength(1)
    expect(document.querySelector('.tools-dest-panel')).toBeNull()
  })

  it('right-click on the destination folder opens the shared path menu', async () => {
    localStorage.setItem('otm-export-dir', '/backups')
    try {
      await renderExportImport()
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Destination folder' }))
      const menu = document.querySelector('.context-menu')
      expect(menu).toHaveTextContent('Open in file explorer')
      expect(menu).toHaveTextContent('Copy path to clipboard')
    } finally {
      localStorage.removeItem('otm-export-dir')
    }
  })
})
