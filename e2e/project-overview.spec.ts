import { test, expect, Page } from '@playwright/test'

/**
 * Project Detail Overview Tab E2E Tests
 *
 * Tests the Overview tab with mocked Tauri responses: metadata display (project info,
 * current state, mixer, memory), the memory settings edit flow (debounced
 * save_memory_settings), reserve length clamping, and ?tab= routing.
 */

async function setupTauriMocks(page: Page, opts: { missingWork?: string[]; recoverError?: string; backupError?: string; missingWorkError?: string; unreadableBank?: number } = {}) {
  await page.addInitScript((opts) => {
    let missingWork = opts.missingWork ?? []
    const invokeCalls: { cmd: string; args: any }[] = []
    ;(window as any).__invokeCalls = invokeCalls

    ;(window as any).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: any) => {
        invokeCalls.push({ cmd, args })
        switch (cmd) {
          case 'load_project_metadata':
            return {
              name: 'TestProject',
              tempo: 2899 / 24,
              time_signature: '4/4',
              pattern_length: 16,
              os_version: '1.40C',
              current_state: {
                bank: 0, bank_name: 'BANK A', pattern: 3, part: 1, track: 0,
                midi_mode: 0, track_othermode: 0,
                audio_muted_tracks: [1, 2], audio_soloed_tracks: [4], audio_cued_tracks: [],
                midi_muted_tracks: [], midi_soloed_tracks: [6],
              },
              mixer_settings: { gain_ab: 76, gain_cd: 58, dir_ab: 0, dir_cd: 0, phones_mix: 32, main_level: 100, cue_level: 90 },
              memory_settings: { load_24bit_flex: false, dynamic_recorders: false, record_24bit: false, reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 85.5 },
              midi_settings: { trig_channels: [0, 1, 2, 3, 4, 5, -1, 7], auto_channel: 10, clock_send: true, clock_receive: true, transport_send: true, transport_receive: true, prog_change_send: true, prog_change_send_channel: 1, prog_change_receive: true, prog_change_receive_channel: -1 },
              metronome_settings: { enabled: false, main_volume: 0, cue_volume: 32, pitch: 12, tonal: false, preroll: 0, time_signature_numerator: 4, time_signature_denominator: 4 },
              sample_slots: {
                flex_slots: Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Flex', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
                static_slots: Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Static', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
              },
            }

          case 'get_existing_banks':
            return opts.unreadableBank === undefined ? [0] : [0, opts.unreadableBank]

          case 'load_single_bank':
            if (args?.bankIndex === opts.unreadableBank) throw 'Unsupported bank version'
            return {
              id: 'A', name: 'BANK A', index: 0,
              parts: [
                { id: 0, name: 'PART 1', patterns: [] },
                { id: 1, name: 'PART 2', patterns: [] },
                { id: 2, name: 'PART 3', patterns: [] },
                { id: 3, name: 'PART 4', patterns: [] },
              ],
            }

          case 'load_parts_data':
            return { parts: [], parts_edited_bitmask: 0, parts_saved_state: [0, 0, 0, 0] }

          case 'save_memory_settings':
            return 42.5

          case 'get_missing_work_files':
            if (opts.missingWorkError) throw opts.missingWorkError
            return missingWork

          case 'recover_work_files': {
            if (opts.recoverError) throw opts.recoverError
            const made = missingWork
            missingWork = []
            return made
          }

          case 'backup_project_files':
            if (opts.backupError) throw opts.backupError
            return null

          case 'get_system_resources':
            return { cpu_cores: 4, available_memory_mb: 8000, recommended_concurrency: 4 }
          case 'check_missing_source_files':
            return 0
          case 'get_audio_pool_status':
            return { exists: false, path: null, set_path: '/test/set' }
          case 'check_project_in_set':
            return true
          case 'get_slot_audio_paths':
            return []
          case 'plugin:app|version':
            return '1.0.0'

          default:
            console.warn('Unhandled mock invoke:', cmd)
            return null
        }
      },
      transformCallback: () => {},
    }
    ;(window as any).__TAURI__ = {
      invoke: (window as any).__TAURI_INTERNALS__.invoke,
    }
  }, opts)
}

async function getInvokeCalls(page: Page, cmd: string): Promise<{ cmd: string; args: any }[]> {
  return page.evaluate((c) => (window as any).__invokeCalls.filter((call: any) => call.cmd === c), cmd)
}

function compactItem(page: Page, label: string) {
  return page
    .locator('.compact-item')
    .filter({ has: page.locator('.compact-label', { hasText: new RegExp(`^${label}$`) }) })
}

async function openOverview(page: Page) {
  await page.goto('/#/project?path=/test/project&name=TestProject')
  await expect(page.locator('.overview-tab')).toBeVisible({ timeout: 10000 })
}

test.describe('Overview - Metadata display', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await openOverview(page)
  })

  test('project info shows tempo, time signature and OS version', async ({ page }) => {
    await expect(compactItem(page, 'Tempo').locator('.compact-value')).toHaveText('120.7 BPM')
    await expect(compactItem(page, 'Time Sig').first().locator('.compact-value')).toHaveText('4/4')
    await expect(compactItem(page, 'OS').locator('.compact-value')).toHaveText('1.40C')
  })

  test('program change channels read as on the device, stored from 0', async ({ page }) => {
    await expect(compactItem(page, 'PC TX').locator('.compact-value')).toHaveText('Ch 2')
    await expect(compactItem(page, 'PC RX').locator('.compact-value')).toHaveText('Auto')
  })

  test('audio and MIDI modes list muted and soloed tracks independently', async ({ page }) => {
    // Audio: tracks 2, 3 muted (0-based 1, 2), track 5 soloed (0-based 4)
    const audioMuted = compactItem(page, 'Muted').first()
    await expect(audioMuted.locator('.track-badge')).toHaveText(['T2', 'T3'])
    const audioSoloed = compactItem(page, 'Soloed').first()
    await expect(audioSoloed.locator('.track-badge')).toHaveText(['T5'])
    // MIDI: nothing muted, track 7 soloed (0-based 6, shown as MIDI track)
    const midiMuted = compactItem(page, 'Muted').nth(1)
    await expect(midiMuted.locator('.compact-value')).toHaveText('—')
    const midiSoloed = compactItem(page, 'Soloed').nth(1)
    await expect(midiSoloed.locator('.track-badge')).toHaveText(['T7'])
  })

  test('current state shows bank, 1-based pattern and part, and mode', async ({ page }) => {
    await expect(compactItem(page, 'Bank').locator('.compact-value')).toHaveText('BANK A')
    await expect(compactItem(page, 'Pattern').locator('.compact-value')).toHaveText('4') // pattern 3 is 1-based 4
    await expect(compactItem(page, 'Part').locator('.compact-value')).toHaveText('2') // part 1 is 1-based 2
    await expect(compactItem(page, 'Mode').locator('.compact-value')).toHaveText('Audio')
  })

  test('mixer section shows signed levels (raw 0-127, centered on 64) in Octatrack screen order', async ({ page }) => {
    const mixer = page.locator('.overview-section', { has: page.locator('h2', { hasText: 'Mixer' }) })
    const labels = await mixer.locator('.compact-label').allTextContents()
    expect(labels).toEqual(['Main', 'Dir AB', 'Gain AB', 'Cue', 'Dir CD', 'Gain CD', 'Phones Mix'])
    await expect(compactItem(page, 'Phones Mix').locator('.compact-value')).toHaveText('-32')
    await expect(compactItem(page, 'Main').locator('.compact-value')).toHaveText('+36')
    await expect(compactItem(page, 'Cue').locator('.compact-value')).toHaveText('+26')
    await expect(compactItem(page, 'Dir AB').locator('.compact-value')).toHaveText('0')
    await expect(compactItem(page, 'Gain AB').locator('.compact-value')).toHaveText('+12')
    await expect(compactItem(page, 'Dir CD').locator('.compact-value')).toHaveText('0')
    await expect(compactItem(page, 'Gain CD').locator('.compact-value')).toHaveText('-6')
  })

  test('MIDI channels section shows 1-based channel numbers', async ({ page }) => {
    await expect(compactItem(page, 'T1').locator('.compact-value')).toHaveText('1')
    await expect(compactItem(page, 'T6').locator('.compact-value')).toHaveText('6')
    await expect(compactItem(page, 'T7').locator('.compact-value')).toHaveText('Off')
    await expect(compactItem(page, 'T8').locator('.compact-value')).toHaveText('8')
    await expect(compactItem(page, 'Auto').locator('.compact-value')).toHaveText('11')
  })

  test('metronome section matches the Octatrack CONTROL > METRONOME screen order and formatting', async ({ page }) => {
    const metronome = page.locator('.overview-section', { has: page.locator('h2', { hasText: 'Metronome' }) })
    const labels = await metronome.locator('.compact-label').allTextContents()
    expect(labels).toEqual(['Active', 'Time Sig Numer', 'Time Sig Denom', 'Preroll', 'Cue Vol', 'Main Vol', 'Tonal', 'Pitch'])
    await expect(compactItem(page, 'Active').locator('.compact-value')).toHaveText('No')
    await expect(compactItem(page, 'Time Sig Numer').locator('.compact-value')).toHaveText('4/4')
    await expect(compactItem(page, 'Time Sig Denom').locator('.compact-value')).toHaveText('4/4')
    await expect(compactItem(page, 'Preroll').locator('.compact-value')).toHaveText('Off') // raw 0
    await expect(compactItem(page, 'Cue Vol').locator('.compact-value')).toHaveText('32')
    await expect(compactItem(page, 'Main Vol').locator('.compact-value')).toHaveText('0')
    await expect(compactItem(page, 'Tonal').locator('.compact-value')).toHaveText('No')
    await expect(compactItem(page, 'Pitch').locator('.compact-value')).toHaveText('C6') // raw 12, factory default
  })

  test('memory section shows read-only values in View mode', async ({ page }) => {
    await expect(compactItem(page, 'Flex Format').locator('.compact-value')).toHaveText('16-bit')
    await expect(compactItem(page, 'Dynamic Recorders').locator('.compact-value')).toHaveText('No')
    await expect(compactItem(page, 'Recorder Format').locator('.compact-value')).toHaveText('16-bit')
    await expect(compactItem(page, 'Reserve Recordings').locator('.compact-value')).toHaveText('R1-R8')
    await expect(compactItem(page, 'Reserve Length').locator('.compact-value')).toHaveText('16 s')
    // No editable controls in View mode
    await expect(page.locator('.compact-select')).toHaveCount(0)
    await expect(page.locator('.compact-input')).toHaveCount(0)
  })
})

test.describe('Overview - Memory settings editing', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await openOverview(page)
    await page.locator('.mode-toggle').click()
    await expect(page.locator('.compact-select').first()).toBeVisible()
  })

  test('changing Flex Format saves the full settings via save_memory_settings', async ({ page }) => {
    await compactItem(page, 'Flex Format').locator('select').selectOption('true')

    // Save is debounced by 500ms
    await expect
      .poll(async () => (await getInvokeCalls(page, 'save_memory_settings')).length, { timeout: 5000 })
      .toBeGreaterThan(0)

    const calls = await getInvokeCalls(page, 'save_memory_settings')
    const lastCall = calls[calls.length - 1]
    expect(lastCall.args.path).toBe('/test/project')
    expect(lastCall.args.settings.load_24bit_flex).toBe(true)
    expect(lastCall.args.settings.record_24bit).toBe(false)
    expect(lastCall.args.settings.reserved_recorder_count).toBe(8)
    expect(lastCall.args.settings.reserved_recorder_length).toBe(16)
  })

  test('reserve length is clamped to the maximum for 8 recorders at 16-bit', async ({ page }) => {
    const input = compactItem(page, 'Reserve Length').locator('input.compact-input')
    await input.fill('99')
    // Max for 8 recorders, 16-bit: floor(89652480 / (8 * 44100 * 2 * 2)) = 63
    await expect(input).toHaveValue('63')
  })

  test('switching the recorders to 24-bit brings a reserve length past the maximum down to it', async ({ page }) => {
    const input = compactItem(page, 'Reserve Length').locator('input.compact-input')
    await input.fill('60')
    await compactItem(page, 'Recorder Format').locator('select').selectOption('true')
    // The device stops at 42 s for R1-R8 in 24-bit
    await expect(input).toHaveValue('42')
    await expect
      .poll(async () => (await getInvokeCalls(page, 'save_memory_settings')).slice(-1)[0]?.args.settings)
      .toMatchObject({ record_24bit: true, reserved_recorder_count: 8, reserved_recorder_length: 42 })
  })

  test('fewer recorders leave room for a longer reserve length', async ({ page }) => {
    const input = compactItem(page, 'Reserve Length').locator('input.compact-input')
    await compactItem(page, 'Reserve Recordings').locator('select').selectOption('1')
    await input.fill('999')
    await expect(input).toHaveValue('508')
  })

  test('reserve length is disabled when no recorders are reserved', async ({ page }) => {
    await compactItem(page, 'Reserve Recordings').locator('select').selectOption('0')
    await expect(compactItem(page, 'Reserve Length').locator('input.compact-input')).toBeDisabled()
  })
})

test.describe('Backup on Edit mode', () => {
  const toggle = (page: Page) => page.locator('.mode-toggle')
  const editable = (page: Page) => page.locator('.compact-select').first()

  // The backend skips the backup when nothing changed, on this very label and these files
  test('each switch to Edit asks for a backup of the bank on show and the project file', async ({ page }) => {
    await setupTauriMocks(page)
    await openOverview(page)
    const asked = {
      cmd: 'backup_project_files',
      args: { projectPath: '/test/project', files: ['bank01.work', 'project.work'], label: 'edit_mode' },
    }
    expect(await getInvokeCalls(page, 'backup_project_files')).toEqual([])

    await toggle(page).click()
    await expect(editable(page)).toBeVisible()
    expect(await getInvokeCalls(page, 'backup_project_files')).toEqual([asked])

    // Going back to View asks for none
    await toggle(page).click()
    await expect(editable(page)).toHaveCount(0)
    expect(await getInvokeCalls(page, 'backup_project_files')).toEqual([asked])

    await page.keyboard.press('e')
    await expect(editable(page)).toBeVisible()
    expect(await getInvokeCalls(page, 'backup_project_files')).toEqual([asked, asked])
  })

  test('Edit mode opens even when the backup fails', async ({ page }) => {
    await setupTauriMocks(page, { backupError: 'Failed to create backup directory: read-only' })
    await openOverview(page)
    await toggle(page).click()
    await expect(editable(page)).toBeVisible()
    expect(await getInvokeCalls(page, 'backup_project_files')).toHaveLength(1)
  })
})

test.describe('Missing .work files', () => {
  const badge = (page: Page) => page.locator('.bank-warning-indicator')
  const modal = (page: Page) => page.locator('.warning-modal')

  test('nothing is said of a complete project', async ({ page }) => {
    await setupTauriMocks(page)
    await openOverview(page)
    await expect.poll(async () => (await getInvokeCalls(page, 'get_missing_work_files')).length).toBeGreaterThan(0)
    await expect(badge(page)).toHaveCount(0)
  })

  test('a badge lists what is missing, and Recover makes the files', async ({ page }) => {
    await setupTauriMocks(page, { missingWork: ['markers.work', 'bank03.work', 'arr08.work'] })
    await openOverview(page)
    await expect(badge(page)).toHaveText('Missing files')
    await badge(page).click()
    await expect(modal(page).locator('li')).toHaveText([
      'Sample slot markers (markers.work)', 'Bank C (bank03.work)', 'Arrangement 8 (arr08.work)',
    ])

    // Closing changes nothing
    await modal(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(modal(page)).toHaveCount(0)
    await badge(page).click()
    await page.keyboard.press('Escape')
    await expect(modal(page)).toHaveCount(0)
    await expect(page.locator('.overview-tab')).toBeVisible()
    expect(await getInvokeCalls(page, 'recover_work_files')).toHaveLength(0)

    await badge(page).click()
    const reads = (await getInvokeCalls(page, 'load_project_metadata')).length
    await modal(page).getByRole('button', { name: 'Recover' }).click()
    await expect(modal(page)).toHaveCount(0)
    await expect(page.locator('.save-status-indicator')).toHaveText('Recovered 3 files')
    expect((await getInvokeCalls(page, 'recover_work_files'))[0].args).toEqual({ path: '/test/project' })
    // The project is read again, and the badge goes for good
    await expect.poll(async () => (await getInvokeCalls(page, 'load_project_metadata')).length).toBeGreaterThan(reads)
    await expect(page.locator('.save-status-indicator')).toHaveClass(/idle/)
    await expect(badge(page)).toHaveCount(0)
  })

  test('one file is named in the singular, and the cross or the backdrop closes the window', async ({ page }) => {
    await setupTauriMocks(page, { missingWork: ['project.work'] })
    await openOverview(page)
    for (const close of [
      () => modal(page).locator('.modal-close').click(),
      () => page.locator('.modal-overlay').click({ position: { x: 5, y: 5 } }),
    ]) {
      await badge(page).click()
      await expect(modal(page).locator('li')).toHaveText(['Project settings and sample slots (project.work)'])
      await close()
      await expect(modal(page)).toHaveCount(0)
    }
    expect(await getInvokeCalls(page, 'recover_work_files')).toHaveLength(0)

    await badge(page).click()
    await modal(page).getByRole('button', { name: 'Recover' }).click()
    await expect(page.locator('.save-status-indicator')).toHaveText('Recovered 1 file')
  })

  test('a check that fails leaves the project open, with no badge', async ({ page }) => {
    await setupTauriMocks(page, { missingWorkError: 'Permission denied' })
    await openOverview(page)
    await expect.poll(async () => (await getInvokeCalls(page, 'get_missing_work_files')).length).toBeGreaterThan(0)
    await expect(page.locator('.overview-tab')).toBeVisible()
    await expect(badge(page)).toHaveCount(0)
  })

  test('comes before the warning on unsupported banks', async ({ page }) => {
    await setupTauriMocks(page, { missingWork: ['bank02.work'], unreadableBank: 2 })
    await openOverview(page)
    await expect(badge(page)).toHaveText('Missing files')
  })

  test('with none missing, a bank that cannot be read is named', async ({ page }) => {
    await setupTauriMocks(page, { unreadableBank: 2 })
    await openOverview(page)
    await expect(badge(page)).toHaveText('Unsupported banks')
    await badge(page).click()
    await expect(modal(page)).toContainText('Failed banks: C')
  })

  test('says so when a file cannot be made, and keeps the badge', async ({ page }) => {
    await setupTauriMocks(page, { missingWork: ['bank03.work'], recoverError: 'Could not make bank03.work: disk full' })
    await openOverview(page)
    await badge(page).click()
    await modal(page).getByRole('button', { name: 'Recover' }).click()
    await expect(page.locator('.save-status-indicator')).toHaveText('Could not make bank03.work: disk full')
    await expect(badge(page)).toBeVisible()
  })
})

test.describe('Overview - Tab routing', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
  })

  test('?tab=tools opens the Tools tab', async ({ page }) => {
    await page.goto('/#/project?path=/test/project&name=TestProject&tab=tools')
    await expect(page.locator('.header-tab.active')).toHaveText('Tools', { timeout: 10000 })
  })

  test('an invalid ?tab= falls back to Overview', async ({ page }) => {
    await page.goto('/#/project?path=/test/project&name=TestProject&tab=bogus')
    await expect(page.locator('.header-tab.active')).toHaveText('Overview', { timeout: 10000 })
    await expect(page.locator('.overview-tab')).toBeVisible()
  })
})
