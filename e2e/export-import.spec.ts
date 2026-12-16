import { test, expect, Page } from '@playwright/test'

/**
 * Export / Import tool E2E tests, with mocked Tauri responses (minimum the
 * project detail page needs to load, plus the export commands). A test changes
 * them through window.__mockOpts__ (see setMockOpts), read at call time.
 */
async function setupTauriMocks(page: Page) {
  await page.addInitScript(() => {
    const bank = (i: number) => ({
      name: `BANK ${String.fromCharCode(65 + i)}`,
      index: i,
      parts: [
        { name: 'PART 1', patterns: Array(16).fill(null).map((_, j) => ({
          name: `Pattern ${j + 1}`, part_assignment: 0, length: 16, scale_mode: 'Normal', master_scale: '1x', chain_mode: 'OFF',
          tracks: Array(16).fill(null).map((_, k) => ({
            track_id: k < 8 ? `T${k + 1}` : `M${k - 7}`, track_type: k < 8 ? 'Audio' : 'MIDI', steps: [], swing_amount: 0,
            pattern_settings: { trig_mode: 'ONE', trig_quant: 'DIRECT', start_silent: false, plays_free: false, oneshot_trk: false },
          })),
        })) },
        { name: 'PART 2', patterns: [] },
        { name: 'PART 3', patterns: [] },
        { name: 'PART 4', patterns: [] },
      ],
    })
    ;(window as any).__copyCalls__ = []
    ;(window as any).__backupCalls__ = []
    ;(window as any).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: any) => {
        const o = (window as any).__mockOpts__ ?? {}
        switch (cmd) {
          case 'load_project_metadata':
            return {
              name: 'TestProject', tempo: 120.0, time_signature: '4/4', pattern_length: 16, os_version: '1.40F',
              current_state: {
                bank: 0, bank_name: 'BANK A', pattern: 0, part: 0, track: 0,
                muted_tracks: [], soloed_tracks: [], midi_mode: 0, track_othermode: 0,
                audio_muted_tracks: [], audio_soloed_tracks: [], audio_cued_tracks: [],
                midi_muted_tracks: [], midi_soloed_tracks: [],
              },
              mixer_settings: { gain_ab: 0, gain_cd: 0, dir_ab: 0, dir_cd: 0, phones_mix: 0, main_level: 100, cue_level: 100 },
              memory_settings: { load_24bit_flex: false, dynamic_recorders: false, record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 85.5 },
              midi_settings: { trig_channels: [1, 2, 3, 4, 5, 6, 7, 8], auto_channel: 10, clock_send: true, clock_receive: true, transport_send: true, transport_receive: true, prog_change_send: false, prog_change_send_channel: 1, prog_change_receive: false, prog_change_receive_channel: 1 },
              metronome_settings: { enabled: false, main_volume: 64, cue_volume: 64, pitch: 64, tonal: false, preroll: 0, time_signature_numerator: 4, time_signature_denominator: 4 },
              sample_slots: {
                flex_slots: Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Flex', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
                static_slots: Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Static', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
              },
            }
          case 'load_project_banks':
            return Array(16).fill(null).map((_, i) => bank(i))
          case 'load_single_bank':
            return bank(args?.bankIndex ?? 0)
          case 'get_existing_banks':
            return [0, 1, 2, 3]
          case 'scan_devices':
            return { locations: [], standalone_projects: [] }
          case 'plugin:dialog|open':
            return args?.options?.filters ? (o.zips ?? ['/packs/TestProject_A_16Dec2026-120000.zip']) : '/backups'
          case 'open_bank_package': {
            if (o.openFails) throw `Not an Octatrack bank package: ${args.path}`
            const name = args.path.split('/').pop().replace(/\.zip$/, '')
            return { project_path: `/tmp/${name}`, name, temp: true, content_banks: o.contentBanks ?? [0] }
          }
          case 'backup_project_files':
            ;(window as any).__backupCalls__.push(args)
            return null
          case 'discard_bank_package':
            return null
          case 'copy_bank':
            ;(window as any).__copyArgs__ = args
            ;(window as any).__copyCalls__.push(args)
            if (o.copyFails) throw 'No space left on device'
            return { slots_copied_static: 0, slots_copied_flex: 0, slots_deduplicated: 0 }
          case 'get_audio_pool_status':
            return { exists: false, path: null, set_path: '/test/set' }
          case 'check_project_in_set':
            return true
          case 'check_projects_in_same_set':
            return true
          case 'get_system_resources':
            return { cpu_cores: 4, available_memory_mb: 8000, recommended_concurrency: 4 }
          case 'plugin:app|version':
            return '1.0.0'
          case 'validate_bank_sample_slots':
            return {
              static_needed: 0, flex_needed: 0, static_available: 128, flex_available: 128, static_dedup: 0, flex_dedup: 0,
              missing_files: 0, flex_ram_free_mb: 44.0, flex_ram_new_mb: 0, flex_ram_free_after_copy_mb: 44.0,
              flex_memory_warning: null, is_valid: true, error_message: null,
            }
          case 'export_banks':
            ;(window as any).__exportArgs__ = args
            return o.exportResult ?? [{ bank_index: 1, path: '/backups/TestProject_B_16Dec2026-120000', slots_static: 2, slots_flex: 1 }]
          default:
            return null
        }
      },
      transformCallback: () => {},
    }
    ;(window as any).__TAURI__ = { invoke: (window as any).__TAURI_INTERNALS__.invoke }
  })
}

/** Options the mocked commands read at call time */
async function setMockOpts(page: Page, opts: Record<string, unknown>) {
  await page.evaluate((o) => { (window as any).__mockOpts__ = o }, opts)
}

test.describe('Tools Tab - Export / Import', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await page.goto('/#/project?path=/test/project&name=TestProject')
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-section .tools-select').selectOption({ label: 'Export / Import' })
  })

  test('exports bank B to the picked folder', async ({ page }) => {
    await page.locator('.bank-btn', { hasText: /^B$/ }).click()
    await page.getByRole('button', { name: /Destination folder/ }).click()
    await expect(page.getByText('/backups', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Execute/ }).click()
    await expect(page.getByText('Exported 1 bank to')).toBeVisible()
    await expect(page.locator('.export-status-file')).toHaveText('TestProject_B_16Dec2026-120000')
    const args = await page.evaluate(() => (window as any).__exportArgs__)
    expect(args).toEqual({ sourceProject: '/test/project', bankIndices: [1], destDir: '/backups', zip: false })
  })

  test('right-click on an opened package shows the path menu', async ({ page }) => {
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await page.locator('.tools-package-row').click({ button: 'right' })
    await expect(page.locator('.context-menu')).toContainText('Open in file explorer')
    await expect(page.locator('.context-menu')).toContainText('Copy file path')
  })

  test('imports a package into bank C', async ({ page }) => {
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await expect(page.getByText('TestProject_A_16Dec2026-120000')).toBeVisible()
    await page.locator('.bank-btn', { hasText: /^C$/ }).click()
    await page.getByRole('button', { name: /Execute/ }).click()
    await expect(page.getByText('Replace Bank C with the imported bank?')).toBeVisible()
    await expect(page.getByText(/^This cannot be undone\.\s*A backup will be available in project directory\.$/)).toBeVisible()
    await page.locator('.modal-button.primary').click()
    await expect(page.getByText('Imported 1 bank: C')).toBeVisible()
    const args = await page.evaluate(() => (window as any).__copyArgs__)
    expect(args.sourceProject).toBe('/tmp/TestProject_A_16Dec2026-120000')
    expect(args.destBankIndices).toEqual([2])
    expect(args.audioMode).toBe('copy')
  })

  test('exports two banks as zips and lists them with their path menus', async ({ page }) => {
    await setMockOpts(page, {
      exportResult: [
        { bank_index: 0, path: '/backups/TestProject_A_16Dec2026-120000.zip', slots_static: 0, slots_flex: 0 },
        { bank_index: 2, path: '/backups/TestProject_C_16Dec2026-120000.zip', slots_static: 0, slots_flex: 0 },
      ],
    })
    await page.locator('.bank-btn', { hasText: /^A$/ }).click()
    await page.locator('.bank-btn', { hasText: /^C$/ }).click({ modifiers: ['Control'] })
    await page.getByRole('button', { name: /Destination folder/ }).click()
    await page.getByRole('button', { name: 'Yes', exact: true }).click()
    await page.getByRole('button', { name: /Execute/ }).click()
    await expect(page.getByText('Exported 2 banks to')).toBeVisible()
    await expect(page.locator('.export-status-file')).toHaveText([
      'TestProject_A_16Dec2026-120000.zip',
      'TestProject_C_16Dec2026-120000.zip',
    ])
    const args = await page.evaluate(() => (window as any).__exportArgs__)
    expect(args).toEqual({ sourceProject: '/test/project', bankIndices: [0, 2], destDir: '/backups', zip: true })
    // A zip is a file, the folder is a folder: each gets its own copy wording
    await page.locator('.export-status-file').first().click({ button: 'right' })
    await expect(page.locator('.context-menu')).toContainText('Copy file path')
    await page.locator('.export-status-dir').click({ button: 'right' })
    await expect(page.locator('.context-menu')).toContainText('Copy path to clipboard')
  })

  test('imports two banks picked in a regular project into consecutive banks', async ({ page }) => {
    await setMockOpts(page, { zips: ['/packs/Song.zip'], contentBanks: [0, 1, 3] })
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    const pick = (letter: string) => page.getByRole('button', { name: `Import Bank ${letter} of Song` })
    await expect(pick('A')).toHaveClass(/selected/)
    await expect(pick('C')).toBeDisabled()
    await expect(pick('C')).toHaveAttribute('title', 'Empty bank')
    await pick('D').click({ modifiers: ['Control'] })
    await expect(page.getByText('2 banks to import - destination locked to 2 consecutive banks')).toBeVisible()
    await expect(page.locator('.bank-btn.selected')).toHaveText(['A', 'B'])
    await expect(page.getByText(/^Bank A, D \+ 0 slots to copy$/)).toBeVisible()
    await page.getByRole('button', { name: /Execute/ }).click()
    await expect(page.getByText('Replace Bank A, B with the imported banks?')).toBeVisible()
    await page.locator('.modal-button.primary').click()
    await expect(page.getByText('Imported 2 banks: A, B')).toBeVisible()
    const calls = await page.evaluate(() => (window as any).__copyCalls__)
    expect(calls.map((c: any) => [c.sourceProject, c.sourceBankIndex, c.destBankIndices])).toEqual([
      ['/tmp/Song', 0, [0]],
      ['/tmp/Song', 3, [1]],
    ])
    const backups = await page.evaluate(() => (window as any).__backupCalls__)
    expect(backups.map((b: any) => b.files)).toEqual([['bank01.work', 'bank02.work', 'project.work', 'markers.work']])
  })

  test('opened packages each sit in their own card with a Remove', async ({ page }) => {
    await setMockOpts(page, { zips: ['/packs/One_A.zip', '/packs/Two_B.zip'] })
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await expect(page.locator('.tools-package-entry')).toHaveCount(2)
    await expect(page.locator('.tools-package-entry').first()).toContainText('One_A')
    await expect(page.locator('.tools-package-entry').first()).toContainText('Bank A + 0 slots to copy')
    await expect(page.locator('.bank-btn.selected')).toHaveText(['A', 'B'])
    await page.getByRole('button', { name: 'Remove One_A' }).click()
    await expect(page.locator('.tools-package-entry')).toHaveCount(1)
    await expect(page.locator('.tools-package-entry')).toContainText('Two_B')
    await expect(page.locator('.bank-btn.selected')).toHaveText(['A'])
  })

  test('shows a failed import in an Error modal', async ({ page }) => {
    await setMockOpts(page, { copyFails: true })
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await page.getByRole('button', { name: /Execute/ }).click()
    await page.locator('.modal-button.primary').click()
    await expect(page.getByRole('heading', { name: 'Error' })).toBeVisible()
    await expect(page.getByText('TestProject_A_16Dec2026-120000 failed: No space left on device')).toBeVisible()
    // The package stays, ready for another try
    await page.getByRole('button', { name: '×' }).click()
    await expect(page.locator('.tools-package-entry')).toContainText('TestProject_A_16Dec2026-120000')
  })

  test('Escape closes the import confirmation without writing anything', async ({ page }) => {
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await page.getByRole('button', { name: /Execute/ }).click()
    await expect(page.getByText('Replace Bank A with the imported bank?')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('Replace Bank A with the imported bank?')).toBeHidden()
    // Escape went to the dialog, not to the page: still on the project's Tools tab
    await expect(page.locator('.tools-package-entry')).toBeVisible()
    expect(await page.evaluate(() => (window as any).__backupCalls__)).toEqual([])
    expect(await page.evaluate(() => (window as any).__copyCalls__)).toEqual([])
  })

  test('shows a package that cannot be opened under the buttons', async ({ page }) => {
    await setMockOpts(page, { openFails: true, zips: ['/packs/notes.zip'] })
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: /Open \.zip/ }).click()
    await expect(page.locator('.tools-hint-error')).toHaveText('/packs/notes.zip: Not an Octatrack bank package: /packs/notes.zip')
    await expect(page.locator('.tools-package-entry')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Execute/ })).toBeDisabled()
  })
})
