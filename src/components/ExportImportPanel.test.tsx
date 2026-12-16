import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { ExportImportPanel } from './ExportImportPanel'

const mockInvoke = vi.mocked(invoke)
const mockOpen = vi.mocked(open)

const banks = Array.from({ length: 16 }, (_, i) => ({ name: `Bank ${String.fromCharCode(65 + i)}` }))

let missingFiles = 0
let exportFails = false
let failCopyOn: string | null = null
let flexWarning: string | null = null
let backupFails = false
// While set, copy_bank and export_banks wait for it: the command is still running
let gate: Promise<void> | null = null

/** Holds copy_bank and export_banks until the returned function is called */
function holdCommands() {
  let release!: () => void
  gate = new Promise<void>((resolve) => { release = resolve })
  return release
}

beforeEach(() => {
  localStorage.clear()
  missingFiles = 0
  mockInvoke.mockReset()
  mockOpen.mockReset()
  mockOpen.mockResolvedValue('/backups' as never)
  exportFails = false
  failCopyOn = null
  flexWarning = null
  backupFails = false
  gate = null
  mockInvoke.mockImplementation((async (cmd: string, args?: unknown) => {
    if (cmd === 'validate_bank_sample_slots') return {
      missing_files: missingFiles, is_valid: true, static_needed: 2, flex_needed: 1, static_dedup: 1, flex_dedup: 0, flex_memory_warning: flexWarning, error_message: null,
    }
    if (cmd === 'open_bank_package') {
      const path = (args as { path: string }).path
      if (path.includes('bad')) throw `Not an Octatrack bank package: ${path}`
      // A regular project ("song") has used banks A, B and D; a package only A
      return { project_path: `${path}_proj`, name: path.split('/').pop(), temp: path.endsWith('.zip'), content_banks: path.includes('song') ? [0, 1, 3] : [0] }
    }
    if (cmd === 'backup_project_files' && backupFails) throw 'backup refused'
    if ((cmd === 'copy_bank' || cmd === 'export_banks') && gate) await gate
    if (cmd === 'copy_bank' && failCopyOn && (args as { sourceProject: string }).sourceProject === failCopyOn) throw 'no space'
    if (cmd === 'export_banks' && exportFails) throw 'disk full'
    if (cmd === 'export_banks') return [{ bank_index: 0, path: '/backups/MyProject_A_x', slots_static: 1, slots_flex: 0 }]
    return undefined
  }) as never)
})

function renderPanel() {
  const onBankUpdated = vi.fn()
  const onProjectRefresh = vi.fn()
  const pathMenuHandler = vi.fn()
  const onPathContextMenu = vi.fn((_path: string, _isDirectory?: boolean) => pathMenuHandler)
  const view = render(
    <ExportImportPanel
      projectPath="/set/MyProject"
      banks={banks}
      loadedBankIndices={new Set([0, 1, 2, 3])}
      onBankUpdated={onBankUpdated}
      onProjectRefresh={onProjectRefresh}
      onPathContextMenu={onPathContextMenu}
    />
  )
  return { onBankUpdated, onProjectRefresh, onPathContextMenu, pathMenuHandler, ...view }
}

const callsOf = (cmd: string) => mockInvoke.mock.calls.filter((c) => c[0] === cmd)

async function openZips(user: ReturnType<typeof userEvent.setup>, paths: string[]) {
  mockOpen.mockResolvedValueOnce(paths as never)
  await user.click(screen.getByRole('button', { name: 'Import' }))
  await user.click(screen.getByRole('button', { name: /Open \.zip/ }))
  await waitFor(() => expect(callsOf('open_bank_package')).toHaveLength(paths.length))
}

const bankBtn = (letter: string) => screen.getByRole('button', { name: letter })

describe('ExportImportPanel', () => {
  it('disables Patterns and Parts', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: 'Patterns' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Parts' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Parts' })).toHaveAttribute('title', 'Coming later')
  })

  it('exports ctrl-clicked banks A and C to the picked folder', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    await user.keyboard('{Control>}')
    await user.click(bankBtn('C'))
    await user.keyboard('{/Control}')
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('export_banks', {
      sourceProject: '/set/MyProject', bankIndices: [0, 2], destDir: '/backups', zip: false,
    }))
    expect(await screen.findByText('MyProject_A_x')).toHaveAttribute('title', '/backups/MyProject_A_x')
    expect(localStorage.getItem('otm-export-dir')).toBe('/backups')
  })

  it('persists and sends the Zip choice', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('B'))
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Yes' }))
    expect(localStorage.getItem('otm-export-zip')).toBe('1')
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('export_banks', {
      sourceProject: '/set/MyProject', bankIndices: [1], destDir: '/backups', zip: true,
    }))
  })

  it('keeps Execute disabled without a folder', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    expect(screen.getByRole('button', { name: /Execute/ })).toBeDisabled()
  })

  it('warns about missing audio files', async () => {
    missingFiles = 2
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    expect(await screen.findByText(/2 audio file\(s\) missing in source - consider Fix Missing Samples first/)).toBeInTheDocument()
    expect(mockInvoke).toHaveBeenCalledWith('validate_bank_sample_slots', {
      sourceProject: '/set/MyProject', sourceBankIndices: [0], destProject: '/set/MyProject',
      sampleScope: 'referenced_only', slotPlacement: 'keep_position',
    })
  })

  it('shows an error when export_banks rejects', async () => {
    exportFails = true
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    expect(await screen.findByText(/disk full/)).toBeInTheDocument()
  })

  it('clears the export status when the selection changes', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    expect(await screen.findByText(/Exported 1 bank/)).toBeInTheDocument()
    await user.click(bankBtn('B'))
    expect(screen.queryByText(/Exported 1 bank/)).not.toBeInTheDocument()
  })

  it('reports the export in a Success modal that closes', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    expect(await screen.findByRole('heading', { name: 'Success' })).toBeInTheDocument()
    expect(screen.getByText('Exported 1 bank to')).toBeInTheDocument()
    expect(document.querySelector('.export-status-dir')).toHaveTextContent('/backups')
    expect(document.querySelector('.export-status-file')).toHaveTextContent(/^MyProject_A_x$/)
    await user.click(screen.getByRole('button', { name: '×' }))
    expect(screen.queryByText(/Exported 1 bank/)).not.toBeInTheDocument()
  })

  it('shows a rejected folder picker as an error', async () => {
    mockOpen.mockRejectedValueOnce('picker exploded' as never)
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    expect(await screen.findByText(/picker exploded/)).toBeInTheDocument()
  })

  describe('Import', () => {
    const selectedBanks = () => [...document.querySelectorAll('.bank-btn.selected')].map((b) => b.textContent)

    it('preselects one bank per package and keeps the start as packages change', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await waitFor(() => expect(selectedBanks()).toEqual(['A']))
      await user.click(bankBtn('B'))
      mockOpen.mockResolvedValueOnce(['/p/b.zip'] as never)
      await user.click(screen.getByRole('button', { name: /Open \.zip/ }))
      await waitFor(() => expect(selectedBanks()).toEqual(['B', 'C']))
      await user.click(screen.getByRole('button', { name: /Remove a\.zip/ }))
      expect(selectedBanks()).toEqual(['B'])
    })

    it('moves the preselection to where the run fits', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(bankBtn('D'))
      mockOpen.mockResolvedValueOnce(['/p/b.zip'] as never)
      await user.click(screen.getByRole('button', { name: /Open \.zip/ }))
      // D is the last loaded bank: two banks from it do not fit
      await waitFor(() => expect(selectedBanks()).toEqual(['A', 'B']))
    })

    it('locks the destination to 2 consecutive banks for two packages', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip', '/p/b.zip'])
      expect(mockOpen).toHaveBeenCalledWith({ multiple: true, filters: [{ name: 'Zip', extensions: ['zip'] }] })
      expect(screen.getByText('2 banks to import - destination locked to 2 consecutive banks')).toBeInTheDocument()
      // D is the last loaded bank: a run from it would pass the end
      expect(bankBtn('D')).toBeDisabled()
      await user.click(bankBtn('B'))
      expect(bankBtn('B')).toHaveClass('selected')
      expect(bankBtn('C')).toHaveClass('selected')
      expect(bankBtn('A')).not.toHaveClass('selected')
    })

    it('backs up, then copies, with the brief arguments', async () => {
      const user = userEvent.setup()
      const { onBankUpdated, onProjectRefresh } = renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(bankBtn('C'))
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      expect(screen.getByText('Replace Bank C with the imported bank?')).toBeInTheDocument()
      expect(screen.getByText(/^This cannot be undone\.\s*A backup will be available in project directory\.$/)).toBeInTheDocument()
      expect(callsOf('copy_bank')).toHaveLength(0)
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(1))
      const order = mockInvoke.mock.calls.map((c) => c[0])
      expect(order.indexOf('backup_project_files')).toBeLessThan(order.indexOf('copy_bank'))
      expect(callsOf('backup_project_files')[0][1]).toEqual({
        projectPath: '/set/MyProject', files: ['bank03.work', 'project.work', 'markers.work'], label: 'import_bank', strict: true,
      })
      expect(callsOf('copy_bank')[0][1]).toEqual({
        sourceProject: '/p/a.zip_proj', sourceBankIndex: 0, destProject: '/set/MyProject', destBankIndices: [2],
        copySamples: true, sampleScope: 'referenced_only', audioMode: 'copy', slotPlacement: 'keep_position',
        copyAttributes: true, attributeSelection: ['gain', 'bpm', 'timestretch', 'loop', 'trig_quant', 'trim', 'loop_point', 'slices'],
      })
      await waitFor(() => expect(callsOf('discard_bank_package')).toHaveLength(1))
      expect(callsOf('discard_bank_package')[0][1]).toEqual({ projectPath: '/p/a.zip_proj' })
      expect(onBankUpdated).toHaveBeenCalledWith(2)
      expect(onProjectRefresh).toHaveBeenCalled()
      expect(await screen.findByText('Imported 1 bank: C')).toBeInTheDocument()
    })

    it('gives an opened package the path menu of what the user picked', async () => {
      const user = userEvent.setup()
      const { onPathContextMenu, pathMenuHandler } = renderPanel()
      await openZips(user, ['/p/a.zip'])
      fireEvent.contextMenu(await screen.findByText('a.zip'))
      expect(pathMenuHandler).toHaveBeenCalledTimes(1)
      // A zip is a file, not the temp folder it was extracted to.
      expect(onPathContextMenu).toHaveBeenLastCalledWith('/p/a.zip', false)
    })

    it('shows no bank picker for a package', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await screen.findByText('a.zip')
      expect(screen.queryByRole('button', { name: /^Import Bank . of/ })).not.toBeInTheDocument()
    })

    it('imports the bank picked in a project with several used banks', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/song.zip'])
      const pick = (letter: string) => screen.getByRole('button', { name: `Import Bank ${letter} of song.zip` })
      expect(pick('A')).toHaveClass('selected')
      expect(pick('C')).toBeDisabled()
      await user.click(pick('B'))
      expect(pick('B')).toHaveClass('selected')
      await waitFor(() => expect(callsOf('validate_bank_sample_slots').map((c) => (c[1] as { sourceBankIndices: number[] }).sourceBankIndices)).toContainEqual([1]))
      expect(await screen.findByText(/^Bank B \+ 3 slots to copy/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(1))
      expect(callsOf('copy_bank')[0][1]).toMatchObject({ sourceProject: '/p/song.zip_proj', sourceBankIndex: 1, destBankIndices: [0] })
    })

    it('imports several banks picked in one project into consecutive banks', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/song.zip'])
      const pick = (letter: string) => screen.getByRole('button', { name: `Import Bank ${letter} of song.zip` })
      await user.keyboard('{Control>}')
      await user.click(pick('D'))
      await user.keyboard('{/Control}')
      expect(screen.getByText('2 banks to import - destination locked to 2 consecutive banks')).toBeInTheDocument()
      await waitFor(() => expect(selectedBanks()).toEqual(['A', 'B']))
      expect(await screen.findByText(/^Bank A, D \+ 3 slots to copy/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      expect(screen.getByText('Replace Bank A, B with the imported banks?')).toBeInTheDocument()
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(2))
      expect(callsOf('copy_bank').map((c) => {
        const a = c[1] as { sourceBankIndex: number; destBankIndices: number[] }
        return [a.sourceBankIndex, a.destBankIndices]
      })).toEqual([[0, [0]], [3, [1]]])
    })

    it('never leaves a project with no bank picked', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/song.zip'])
      const pick = (letter: string) => screen.getByRole('button', { name: `Import Bank ${letter} of song.zip` })
      await user.click(pick('A'))
      expect(pick('A')).toHaveClass('selected')
    })

    it('imports two packages into consecutive banks, one call each', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip', '/p/b.zip'])
      await user.click(bankBtn('B'))
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      expect(screen.getByText('Replace Bank B, C with the imported banks?')).toBeInTheDocument()
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(2))
      expect(callsOf('copy_bank').map((c) => (c[1] as { destBankIndices: number[] }).destBankIndices)).toEqual([[1], [2]])
      expect(callsOf('copy_bank').map((c) => (c[1] as { sourceProject: string }).sourceProject)).toEqual(['/p/a.zip_proj', '/p/b.zip_proj'])
      expect(await screen.findByText('Imported 2 banks: B, C')).toBeInTheDocument()
    })

    it('imports one package into several banks with one copy_bank call', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(bankBtn('C'))
      await user.keyboard('{Control>}')
      await user.click(bankBtn('D'))
      await user.keyboard('{/Control}')
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(1))
      expect((callsOf('copy_bank')[0][1] as { destBankIndices: number[] }).destBankIndices).toEqual([2, 3])
      expect((callsOf('backup_project_files')[0][1] as { files: string[] }).files).toEqual(
        ['bank03.work', 'bank04.work', 'project.work', 'markers.work'])
    })

    it('refreshes replaced banks and names the failure when a later copy fails', async () => {
      failCopyOn = '/p/b.zip_proj'
      const user = userEvent.setup()
      const { onBankUpdated, onProjectRefresh } = renderPanel()
      await openZips(user, ['/p/a.zip', '/p/b.zip'])
      await user.click(bankBtn('B'))
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      expect(await screen.findByText('Imported Bank B; b.zip -> Bank C failed: no space')).toBeInTheDocument()
      expect(onBankUpdated).toHaveBeenCalledWith(1)
      expect(onBankUpdated).not.toHaveBeenCalledWith(2)
      expect(onProjectRefresh).toHaveBeenCalled()
      expect(callsOf('discard_bank_package')).toHaveLength(0)
    })

    it('Cancel calls nothing', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(callsOf('backup_project_files')).toHaveLength(0)
      expect(callsOf('copy_bank')).toHaveLength(0)
      expect(screen.queryByText(/Replace Bank/)).not.toBeInTheDocument()
    })

    it('remove discards the package', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(screen.getByRole('button', { name: /Remove a\.zip/ }))
      expect(callsOf('discard_bank_package')[0][1]).toEqual({ projectPath: '/p/a.zip_proj' })
      expect(screen.queryByText('a.zip')).not.toBeInTheDocument()
    })

    it('never discards a package that is not temporary', async () => {
      const user = userEvent.setup()
      mockOpen.mockResolvedValueOnce(['/p/folder'] as never)
      renderPanel()
      await user.click(screen.getByRole('button', { name: 'Import' }))
      await user.click(screen.getByRole('button', { name: /Open folder/ }))
      await user.click(await screen.findByRole('button', { name: /Remove folder/ }))
      expect(callsOf('discard_bank_package')).toHaveLength(0)
    })

    it('shows the open error inline', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/bad.zip'])
      expect(await screen.findByText(/Not an Octatrack bank package: \/p\/bad\.zip/)).toBeInTheDocument()
    })

    it('shows the validation line per package', async () => {
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      expect(await screen.findByText(/^Bank A \+ 3 slots to copy \(2 Static, 1 Flex\) - 1 already in destination and reused/)).toBeInTheDocument()
      expect(callsOf('validate_bank_sample_slots').some((c) => (c[1] as { sourceProject: string }).sourceProject === '/p/a.zip_proj')).toBe(true)
    })

    it('discards temp packages on unmount', async () => {
      const user = userEvent.setup()
      const { unmount } = renderPanel()
      await openZips(user, ['/p/a.zip'])
      unmount()
      expect(callsOf('discard_bank_package')[0][1]).toEqual({ projectPath: '/p/a.zip_proj' })
    })

    async function startImport(user: ReturnType<typeof userEvent.setup>, paths: string[], firstBank: string) {
      await openZips(user, paths)
      await user.click(bankBtn(firstBank))
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      await waitFor(() => expect(callsOf('copy_bank')).toHaveLength(1))
    }

    const discarded = () => callsOf('discard_bank_package').map((c) => (c[1] as { projectPath: string }).projectPath)

    it('leaves the packages to a running import when unmounted, which discards them once done', async () => {
      const release = holdCommands()
      const user = userEvent.setup()
      const { unmount } = renderPanel()
      await startImport(user, ['/p/a.zip', '/p/b.zip'], 'B')
      unmount()
      expect(callsOf('discard_bank_package')).toHaveLength(0)
      release()
      await waitFor(() => expect(callsOf('discard_bank_package')).toHaveLength(2))
      expect(callsOf('copy_bank')).toHaveLength(2)
      expect(discarded()).toEqual(['/p/a.zip_proj', '/p/b.zip_proj'])
    })

    it('discards every temp package after an import that fails once unmounted', async () => {
      failCopyOn = '/p/b.zip_proj'
      const release = holdCommands()
      const user = userEvent.setup()
      const { unmount } = renderPanel()
      await startImport(user, ['/p/a.zip', '/p/b.zip'], 'B')
      unmount()
      expect(callsOf('discard_bank_package')).toHaveLength(0)
      release()
      await waitFor(() => expect(callsOf('discard_bank_package')).toHaveLength(2))
      expect(discarded()).toEqual(['/p/a.zip_proj', '/p/b.zip_proj'])
    })

    it('locks the panel behind a Processing overlay while an import runs', async () => {
      const release = holdCommands()
      const user = userEvent.setup()
      renderPanel()
      await startImport(user, ['/p/a.zip'], 'C')
      expect(screen.getByRole('heading', { name: 'Processing' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Processing/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: /Remove a\.zip/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: /Open \.zip/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: /Open folder/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Keep position' })).toBeDisabled()
      expect(bankBtn('A')).toBeDisabled()
      release()
      expect(await screen.findByText('Imported 1 bank: C')).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Processing' })).not.toBeInTheDocument())
      expect(screen.getByRole('button', { name: /Open \.zip/ })).toBeEnabled()
    })

    it('warns about audio files missing in a package without blocking', async () => {
      missingFiles = 2
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      expect(await screen.findByText('2 audio file(s) missing in package')).toBeInTheDocument()
      await user.click(bankBtn('C'))
      expect(screen.getByRole('button', { name: /Execute/ })).toBeEnabled()
    })

    it('blocks the import on a Flex RAM warning, as Copy Banks does', async () => {
      flexWarning = 'Not enough Flex RAM: 9.00 MB to load, 1.00 MB free'
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      expect(await screen.findByText(flexWarning)).toBeInTheDocument()
      await user.click(bankBtn('C'))
      expect(screen.getByRole('button', { name: /Execute/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: /Execute/ })).toHaveAttribute('title', 'A package cannot be imported (see above)')
    })

    it('stops the import when the strict backup fails', async () => {
      backupFails = true
      const user = userEvent.setup()
      renderPanel()
      await openZips(user, ['/p/a.zip'])
      await user.click(bankBtn('C'))
      await user.click(screen.getByRole('button', { name: /Execute/ }))
      await user.click(document.querySelector('.modal-button.primary') as HTMLElement)
      expect(await screen.findByText(/backup refused/)).toBeInTheDocument()
      expect(callsOf('backup_project_files')).toHaveLength(1)
      expect(callsOf('copy_bank')).toHaveLength(0)
      expect(callsOf('discard_bank_package')).toHaveLength(0)
    })
  })

  it('locks the panel behind a Processing overlay while an export runs', async () => {
    const release = holdCommands()
    const user = userEvent.setup()
    renderPanel()
    await user.click(bankBtn('A'))
    await user.click(screen.getByRole('button', { name: /Destination folder/ }))
    await waitFor(() => expect(screen.getByText('/backups')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Execute/ }))
    await waitFor(() => expect(callsOf('export_banks')).toHaveLength(1))
    expect(screen.getByRole('heading', { name: 'Processing' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Processing/ })).toBeDisabled()
    expect(bankBtn('B')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'All' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'None' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Destination folder/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled()
    release()
    expect(await screen.findByText(/Exported 1 bank/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Processing' })).not.toBeInTheDocument())
  })
})
