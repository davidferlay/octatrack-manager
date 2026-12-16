import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { ExportImportPanel } from './ExportImportPanel'

const mockInvoke = vi.mocked(invoke)
const mockOpen = vi.mocked(open)

const banks = Array.from({ length: 16 }, (_, i) => ({ name: `Bank ${String.fromCharCode(65 + i)}` }))

let missingFiles = 0

beforeEach(() => {
  localStorage.clear()
  missingFiles = 0
  mockInvoke.mockReset()
  mockOpen.mockReset()
  mockOpen.mockResolvedValue('/backups' as never)
  mockInvoke.mockImplementation((async (cmd: string) => {
    if (cmd === 'validate_bank_sample_slots') return { missing_files: missingFiles }
    if (cmd === 'export_banks') return [{ bank_index: 0, path: '/backups/MyProject_A_x', slots_static: 1, slots_flex: 0 }]
    return undefined
  }) as never)
})

function renderPanel() {
  render(
    <ExportImportPanel
      projectPath="/set/MyProject"
      banks={banks}
      loadedBankIndices={new Set([0, 1, 2, 3])}
    />
  )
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
    expect(await screen.findByText(/\/backups\/MyProject_A_x/)).toBeInTheDocument()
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
})
