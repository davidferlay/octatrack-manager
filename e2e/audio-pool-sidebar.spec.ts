import { test, expect, Page } from '@playwright/test'

// Mocks just enough backend for the Flex slots tab + Audio Pool sidebar.
async function setupMocks(page: Page, opts?: { withAudioPool?: boolean; withUsage?: boolean; extraFile?: string }) {
  const withAudioPool = opts?.withAudioPool ?? true
  // Off by default: a usage map makes the Usage column appear, which the other
  // tests here do not expect.
  const withUsage = opts?.withUsage ?? false
  const extraFile = opts?.extraFile
  await page.addInitScript(({ withAudioPool, withUsage, extraFile }: { withAudioPool: boolean; withUsage: boolean; extraFile?: string }) => {
    ;(window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    ;(window as any).__invokeCalls = []
    ;(window as any).__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd: string, args?: unknown) => {
        ;(window as any).__invokeCalls.push([cmd, args])
        switch (cmd) {
          case 'plugin:event|listen':
            return 0
          case 'plugin:event|unlisten':
            return null
          case 'get_audio_pool_status':
            return withAudioPool
              ? { exists: true, path: '/test/set/AUDIO', set_path: '/test/set' }
              : { exists: false, path: null, set_path: '/test/set' }
          case 'get_system_resources':
            return { cpu_cores: 4, available_memory_mb: 8000, recommended_concurrency: 4 }
          case 'get_pool_usage':
            // kick.wav sits in flex slot 90 of TestProject - far enough down the
            // 128-row table to prove the row is scrolled to, not just selected.
            return withUsage
              ? {
                  '/test/set/audio/kick.wav': [
                    { project: 'TestProject', project_path: '/test/set/TestProject', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true, slot: 'F90' },
                  ],
                }
              : null
          case 'list_audio_directory':
            return [
              { name: 'Drums', size: 0, channels: 0, bit_rate: 0, sample_rate: 0, is_directory: true, path: '/test/set/AUDIO/Drums' },
              { name: 'kick.wav', size: 1024, channels: 2, bit_rate: 16, sample_rate: 44100, is_directory: false, path: '/test/set/AUDIO/kick.wav' },
              { name: 'snare.wav', size: 2048, channels: 1, bit_rate: 24, sample_rate: 48000, is_directory: false, path: '/test/set/AUDIO/snare.wav' },
              ...(extraFile ? [{ name: extraFile, size: 1024, channels: 1, bit_rate: 16, sample_rate: 44100, is_directory: false, path: `/test/set/AUDIO/${extraFile}` }] : []),
            ]
          case 'expand_audio_paths':
            // Dropped/dragged folders expand to their files: only extraFile gets that far here
            return extraFile ? (args as { paths: string[] }).paths : []
          case 'reveal_in_file_manager':
            return null
          case 'get_existing_banks':
            return [] // no banks to load — keeps the loader fast and lets tabs render
          case 'load_single_bank':
            return null
          case 'load_project_banks':
            return []
          case 'load_project_metadata':
            return {
              name: 'TestProject',
              tempo: 120.0,
              time_signature: '4/4',
              pattern_length: 16,
              os_version: '1.40F',
              current_state: {
                bank: 0, bank_name: 'BANK A', pattern: 0, part: 0, track: 0,
                muted_tracks: [], soloed_tracks: [], midi_mode: 0, track_othermode: 0,
                audio_muted_tracks: [], audio_soloed_tracks: [], audio_cued_tracks: [], midi_muted_tracks: [], midi_soloed_tracks: [],
              },
              mixer_settings: { gain_ab: 0, gain_cd: 0, dir_ab: 0, dir_cd: 0, phones_mix: 0, main_level: 100, cue_level: 100 },
              memory_settings: {
                load_24bit_flex: false, dynamic_recorders: false, record_24bit: false,
                reserved_recorder_count: 8, reserved_recorder_length: 16, flex_ram_free_mb: 85.5,
              },
              midi_settings: {
                trig_channels: [1, 2, 3, 4, 5, 6, 7, 8], auto_channel: 10,
                clock_send: true, clock_receive: true, transport_send: true, transport_receive: true,
                prog_change_send: false, prog_change_send_channel: 1, prog_change_receive: false, prog_change_receive_channel: 1,
              },
              metronome_settings: {
                enabled: false, main_volume: 64, cue_volume: 64, pitch: 64, tonal: false,
                preroll: 0, time_signature_numerator: 4, time_signature_denominator: 4,
              },
              sample_slots: {
                flex_slots: Array(128).fill(null).map((_, i) => ({
                  slot_id: i + 1, slot_type: 'Flex',
                  path: i < 3 ? `/samples/flex_${i}.wav` : null,
                  gain: i < 3 ? 72 : null, loop_mode: null, timestretch_mode: null,
                  source_location: i < 3 ? 'Project' : null, file_exists: i < 3,
                  compatibility: i < 3 ? 'compatible' : null,
                  file_format: i < 3 ? 'WAV' : null, bit_depth: i < 3 ? 16 : null, sample_rate: i < 3 ? 44100 : null,
                })),
                static_slots: Array(128).fill(null).map((_, i) => ({
                  slot_id: i + 1, slot_type: 'Static', path: null, gain: null,
                  loop_mode: null, timestretch_mode: null, source_location: null,
                  file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null,
                })),
              },
            }
          case 'reset_slot_attributes':
          case 'clear_sample_slots':
          case 'clear_sample_keep_attributes':
          case 'assign_samples_to_slots':
            return { assigned_count: 1, updated_slots: [], flex_ram_free_mb: 85.5, flex_ram_free_bytes: null }
          case 'rename_file':
            return { new_path: '/test/set/AUDIO/boom.wav', projects_updated: ['/test/set/TestProject'], slots_updated: 1 }
          case 'read_audio_file':
            // Bytes for the Web Audio preview. A tiny invalid buffer is enough for the
            // UI assertions (the bar populates from the file name before decoding).
            return new ArrayBuffer(8)
          default:
            return null
        }
      },
    }
  }, { withAudioPool, withUsage, extraFile })
}

async function openFlexTab(page: Page) {
  await page.goto('/#/project?path=/test/set/TestProject&name=TestProject')
  await page.waitForTimeout(1500)
  const flexTab = page.locator('.header-tab', { hasText: 'Flex' })
  await flexTab.click()
  await page.waitForTimeout(500)
}

test.describe('Audio Pool sidebar in Flex slots', () => {
  test('shows the Audio Pool toggle when the project is in a Set with an AUDIO pool', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await expect(page.locator('.audio-pool-toggle-btn').first()).toBeVisible({ timeout: 10000 })
  })

  test('hides the Audio Pool toggle when there is no AUDIO pool', async ({ page }) => {
    await setupMocks(page, { withAudioPool: false })
    await openFlexTab(page)
    await expect(page.locator('.audio-pool-toggle-btn')).toHaveCount(0)
  })

  test('opening the pane shows the sidebar and reduces slot columns', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)

    // Non-essential columns visible before opening
    await expect(page.locator('th', { hasText: 'SOURCE' })).toBeVisible()

    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.waitForTimeout(500)

    // Sidebar appears with audio files
    await expect(page.locator('.audio-pool-sidebar')).toBeVisible()
    await expect(page.locator('.audio-pool-sidebar').getByText('kick.wav')).toBeVisible()

    // Slot table reduced to essentials — Source/Gain hidden
    await expect(page.locator('.samples-table th', { hasText: 'SOURCE' })).toHaveCount(0)
    await expect(page.locator('.samples-table th', { hasText: 'GAIN' })).toHaveCount(0)
  })

  test('works in view mode (default) — toggle is enabled without entering edit mode', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    const toggle = page.locator('.audio-pool-toggle-btn').first()
    await expect(toggle).toBeEnabled()
    await toggle.click()
    await expect(page.locator('.audio-pool-sidebar')).toBeVisible()
  })

  test('shows the open-Audio-Pool-page button inside the pane when a pool exists', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    // The button now lives inside the Audio Pool pane — open it first
    await page.locator('.audio-pool-toggle-btn').first().click()
    await expect(page.locator('.audio-pool-page-btn')).toBeVisible()
  })

  test('hides the open-Audio-Pool-page button without a pool', async ({ page }) => {
    await setupMocks(page, { withAudioPool: false })
    await openFlexTab(page)
    await expect(page.locator('.audio-pool-page-btn')).toHaveCount(0)
  })

  test('pane shows an Import icon button', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await expect(page.locator('.audio-pool-sidebar button[title*="Import audio"]')).toBeVisible()
  })

  test('right-clicking a slot row opens the slot context menu', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    // First slot F1 has a sample in the mock
    const row = page.locator('.samples-table tbody tr').first()
    await row.click({ button: 'right' })
    await expect(page.getByText('Clear sample assignment', { exact: true })).toBeVisible()
    await expect(page.getByText('Reset attributes to defaults', { exact: true })).toBeVisible()
    // Combined action is offered for a slot that has a sample.
    await expect(page.getByText('Clear sample & reset attributes', { exact: true })).toBeVisible()
    await expect(page.getByText(/Import audio file\(s\) from system/i)).toBeVisible()
    await expect(page.getByText(/Import audio directory from system/i)).toBeVisible()
  })

  test('the slot context menu offers "Reset attributes" on an empty slot too', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    // Slots beyond the first three are empty in the mock; F4 is row index 3.
    const emptyRow = page.locator('.samples-table tbody tr').nth(3)
    await emptyRow.click({ button: 'right' })
    // Attributes are tied to the slot, so reset is available even with no sample assigned.
    await expect(page.getByText('Reset attributes to defaults', { exact: true })).toBeVisible()
    await expect(page.getByText('Clear sample assignment', { exact: true })).toBeVisible()
  })

  test('right-clicking a pool file shows "Assign to first empty slot"', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    const file = page.locator('.audio-pool-sidebar tbody tr', { hasText: 'kick.wav' })
    await file.click({ button: 'right' })
    await expect(page.getByText(/Assign to first empty slot/i)).toBeVisible()
    // No slot selected yet → "Assign to selected slot" is absent
    await expect(page.getByText(/Assign to selected slot/i)).toHaveCount(0)
  })

  test('a file whose name the device cannot read is skipped with a notice', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true, extraFile: '日本.wav' })
    await openFlexTab(page)
    await page.locator('.mode-toggle').click()
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: '日本.wav' }).click({ button: 'right' })
    await page.getByText(/Assign to first empty slot/i).click()
    await expect(page.getByText(/1 skipped \(the Octatrack cannot read this name, rename it first: 日本\.wav\)/)).toBeVisible()
    const calls = await page.evaluate(() => (window as any).__invokeCalls.map((c: any) => c[0]))
    expect(calls).not.toContain('assign_samples_to_slots')
  })

  test('"Assign to selected slot" appears once a slot is selected', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    // Select a slot row, then right-click a pool file
    await page.locator('.samples-table tbody tr').first().click()
    const file = page.locator('.audio-pool-sidebar tbody tr', { hasText: 'kick.wav' })
    await file.click({ button: 'right' })
    await expect(page.getByText(/Assign to selected slot/i)).toBeVisible()
  })

  test('the up button and pool-page button live in the pane header/path row', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    // "Go up" button sits in the bottom path row, disabled at the AUDIO root
    const up = page.locator('.sidebar-path-row button[title^="Go up"]')
    await expect(up).toBeVisible()
    await expect(up).toBeDisabled()
    // Open-page button sits in the pane toolbar
    await expect(page.locator('.audio-pool-page-btn')).toBeVisible()
  })

  test('path row: Reset-to-AUDIO button sits between the path and the Go up button, disabled at the root', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    const pathRow = page.locator('.sidebar-path-row')
    const reset = pathRow.locator('button[title="Reset to AUDIO directory"]')
    const up = pathRow.locator('button[title^="Go up"]')
    await expect(reset).toBeVisible()
    await expect(reset).toBeDisabled()

    // Left-to-right order: path text, then Reset, then Go up.
    const pathBox = (await pathRow.locator('.sidebar-path').boundingBox())!
    const resetBox = (await reset.boundingBox())!
    const upBox = (await up.boundingBox())!
    expect(pathBox.x).toBeLessThan(resetBox.x)
    expect(resetBox.x).toBeLessThan(upBox.x)
  })

  test('slot context menu offers "Open in file explorer"', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.samples-table tbody tr').first().click({ button: 'right' })
    await expect(page.getByText(/Open in file explorer/i)).toBeVisible()
  })

  test('pool file context menu offers "Open in file explorer"', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'kick.wav' }).click({ button: 'right' })
    await expect(page.getByText(/Open in file explorer/i)).toBeVisible()
  })

  test('pool file context menu renames the file and repoints the Set\'s slots', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'kick.wav' }).click({ button: 'right' })
    await page.getByText(/Rename/).first().click()

    const input = page.getByLabel('New name')
    await expect(input).toHaveValue('kick.wav')
    await input.fill('boom.wav')
    await page.getByRole('button', { name: 'Rename' }).click()

    await expect.poll(async () => page.evaluate(() =>
      (window as any).__invokeCalls.filter((c: any[]) => c[0] === 'rename_file').map((c: any[]) => c[1])
    )).toEqual([{ oldPath: '/test/set/AUDIO/kick.wav', newName: 'boom.wav', poolPath: '/test/set/AUDIO' }])
    await expect(page.locator('.toast-notification')).toContainText('1 slot updated in 1 project')
  })

  test('pool directory context menu shows "Rename" but no assign items', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'Drums' }).click({ button: 'right' })
    await expect(page.getByText(/Open in file explorer/i)).toBeVisible()
    await expect(page.getByText(/Rename/)).toBeVisible()
    await expect(page.getByText(/Assign to first empty slot/i)).toHaveCount(0)
  })

  test('opened from an Audio Pool usage link, Back returns to the Audio Pool page', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject&fromPool=/test/set/AUDIO&fromSet=TestSet')
    const back = page.locator('.back-button')
    await expect(back).toHaveText('← Back to Audio Pool')

    await back.click()
    await expect.poll(async () => page.evaluate(() => location.hash))
      .toContain('/audio-pool?path=%2Ftest%2Fset%2FAUDIO&name=TestSet')
  })

  test('a usage link with ?tab=&slot= opens that slot tab with the row selected', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject&tab=flex-slots&slot=3')
    await expect(page.locator('.header-tab.active')).toHaveText(/Flex/)
    const selected = page.locator('.slots-table tbody tr.selected')
    await expect(selected).toHaveCount(1)
    await expect(selected).toHaveClass(/cursor/)
    await expect(selected.locator('td').first()).toHaveText('F3')
  })

  test('a static usage link lands on the Static tab', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject&tab=static-slots&slot=7')
    await expect(page.locator('.header-tab.active')).toHaveText(/Static/)
    const selected = page.locator('.slots-table tbody tr.selected')
    await expect(selected).toHaveCount(1)
    await expect(selected.locator('td').first()).toHaveText('S7')
  })

  test('the focused slot belongs to its own tab, so the other pool selects nothing', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject&tab=flex-slots&slot=3')
    await expect(page.locator('.slots-table tbody tr.selected')).toHaveCount(1)
    await page.locator('.header-tab', { hasText: 'Static' }).click()
    await expect(page.locator('.slots-table tbody tr.selected')).toHaveCount(0)
  })

  test('clicking a usage link on the Audio Pool page lands on the slot, scrolled into view', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true, withUsage: true })
    await page.goto('/#/audio-pool?path=/test/set/AUDIO&name=TestSet')
    await page.locator('.dest-panel .usage-badge').first().click()
    const link = page.locator('.usage-popover-project')
    await expect(link).toHaveText('TestProject')
    await link.click()

    await expect(page.locator('.header-tab.active')).toHaveText(/Flex/)
    const selected = page.locator('.slots-table tbody tr.selected')
    await expect(selected).toHaveCount(1)
    await expect(selected.locator('td').first()).toHaveText('F90')
    // The point of the feature: no manual scrolling needed to see it.
    await expect(selected).toBeInViewport()
  })

  test('a slot tab opened without ?slot= selects nothing', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject&tab=flex-slots')
    await expect(page.locator('.slots-table tbody tr').first()).toBeVisible()
    await expect(page.locator('.slots-table tbody tr.selected')).toHaveCount(0)
    // Baseline for the scroll assertion above: without ?slot= that row is off-screen,
    // so "in viewport" there really is the feature and not a short table.
    await expect(page.locator('.slots-table tbody tr', { hasText: 'F90' })).not.toBeInViewport()
  })

  test('without fromPool the Back button still goes to the project list', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await page.goto('/#/project?path=/test/set/TestProject&name=TestProject')
    await expect(page.locator('.back-button')).toHaveText('← Back')
  })

  test('the browsed pool directory survives the project <-> Audio Pool page round trip', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'Drums' }).dblclick()
    await expect(page.locator('.sidebar-path')).toHaveText('AUDIO/Drums/')

    // Out to the full page: it opens on the same directory, not the pool root.
    await page.locator('.audio-pool-page-btn').first().click()
    await expect(page.locator('.pool-title')).toHaveAttribute('title', '/test/set/AUDIO/Drums')

    // And back again.
    await page.locator('.back-button').click()
    await expect(page.locator('.sidebar-path')).toHaveText('AUDIO/Drums/')
  })

  test('the round trip serves pool usage from cache instead of rescanning', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await expect(page.locator('.audio-pool-sidebar')).toBeVisible()
    const scans = () => page.evaluate(() =>
      (window as any).__invokeCalls.filter((c: any[]) => c[0] === 'get_pool_usage').length)
    await expect.poll(scans).toBe(1)

    await page.locator('.audio-pool-page-btn').first().click()
    await expect(page.locator('.pool-title')).toBeVisible()
    await page.locator('.back-button').click()
    await expect(page.locator('.audio-pool-sidebar')).toBeVisible()

    // Nothing changed, so the set-wide scan must not run again (usePoolUsage's
    // module-level cache outlives the route change).
    expect(await scans()).toBe(1)
  })

  test("pressing 'a' opens the Audio Pool pane", async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await expect(page.locator('.audio-pool-sidebar')).toHaveCount(0)
    await page.keyboard.press('a')
    await expect(page.locator('.audio-pool-sidebar')).toBeVisible()
  })

  test('project title right-click menu has open-in-explorer and copy-path', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.project-header h1').click({ button: 'right' })
    await expect(page.getByText(/Open in file explorer/i)).toBeVisible()
    await expect(page.getByText(/Copy path to clipboard/i)).toBeVisible()
  })

  test('selecting a filled slot loads the playback bar with VOL/LOOP/AUTO controls', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    // First three flex slots are filled in the mock (flex_0/1/2.wav).
    await page.getByText('flex_0.wav').first().click()
    const bar = page.locator('.sample-player-bar')
    await expect(bar.getByText('VOL')).toBeVisible()
    await expect(bar.getByText('LOOP')).toBeVisible()
    await expect(bar.getByText('AUTO')).toBeVisible()
    await expect(bar.getByLabel('Play')).toBeVisible()
  })

  test('an empty slot leaves the playback bar idle (no controls)', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    // F5 is an empty slot (only F1-F3 are filled).
    await page.getByText('F5', { exact: true }).click()
    const bar = page.locator('.sample-player-bar')
    await expect(bar.getByText('LOOP')).toHaveCount(0)
    await expect(bar.getByLabel('Play')).toHaveCount(0)
  })

  test('Shift+L toggles the LOOP indicator on the playback bar', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.getByText('flex_0.wav').first().click()
    const loop = page.locator('.sample-player-bar .player-auto', { hasText: 'LOOP' })
    await expect(loop).not.toHaveClass(/\bon\b/)
    await page.keyboard.press('Shift+L')
    await expect(loop).toHaveClass(/\bon\b/)
  })

  test('slot context menu shows Play as its first item, enabled on a filled slot', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.samples-table tbody tr').first().click({ button: 'right' })
    const first = page.locator('.context-menu .context-menu-item').first()
    await expect(first).toHaveText(/Play/)
    await expect(first).toBeEnabled()
  })

  test('slot context menu Play is disabled on an empty slot', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.samples-table tbody tr').nth(3).click({ button: 'right' })
    const first = page.locator('.context-menu .context-menu-item').first()
    await expect(first).toHaveText(/Play/)
    await expect(first).toBeDisabled()
  })

  test('slot context menu Play reads the sample file for playback', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.samples-table tbody tr').first().click({ button: 'right' })
    await page.locator('.context-menu .context-menu-item', { hasText: 'Play' }).click()
    await expect
      .poll(async () => page.evaluate(() =>
        (window as any).__invokeCalls.filter(([c]: [string]) => c === 'read_audio_file').map(([, a]: [string, any]) => a.path)
      ))
      .toContain('/samples/flex_0.wav')
  })

  test('double-clicking a filled slot row plays its sample', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.samples-table tbody tr').first().dblclick()
    await expect
      .poll(async () => page.evaluate(() =>
        (window as any).__invokeCalls.filter(([c]: [string]) => c === 'read_audio_file').map(([, a]: [string, any]) => a.path)
      ))
      .toContain('/samples/flex_0.wav')
  })

  test('pool file context menu shows Play as its first item and plays the file', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'kick.wav' }).click({ button: 'right' })
    const first = page.locator('.context-menu .context-menu-item').first()
    await expect(first).toHaveText(/Play/)
    await first.click()
    await expect
      .poll(async () => page.evaluate(() =>
        (window as any).__invokeCalls.filter(([c]: [string]) => c === 'read_audio_file').map(([, a]: [string, any]) => a.path)
      ))
      .toContain('/test/set/AUDIO/kick.wav')
  })

  test('pool directory context menu has no Play item', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'Drums' }).click({ button: 'right' })
    await expect(page.locator('.context-menu')).toBeVisible()
    await expect(page.locator('.context-menu .context-menu-item', { hasText: 'Play' })).toHaveCount(0)
  })

  test('double-clicking a pool file plays it', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.locator('.audio-pool-sidebar tbody tr', { hasText: 'snare.wav' }).dblclick()
    await expect
      .poll(async () => page.evaluate(() =>
        (window as any).__invokeCalls.filter(([c]: [string]) => c === 'read_audio_file').map(([, a]: [string, any]) => a.path)
      ))
      .toContain('/test/set/AUDIO/snare.wav')
  })

  test('Escape cancels an in-progress drag without leaving the project', async ({ page }) => {
    await setupMocks(page, { withAudioPool: true })
    await openFlexTab(page)
    await page.locator('.audio-pool-toggle-btn').first().click()
    await page.waitForTimeout(300)

    // Start a real dnd-kit pointer drag on a pool file (past the 5px activation distance).
    const row = page.locator('.audio-pool-sidebar tr', { hasText: 'kick.wav' }).first()
    const box = await row.boundingBox()
    if (!box) throw new Error('pool row not found')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 40, { steps: 6 })

    // Escape mid-drag: cancels the drag but stays on the project (does not go to the list).
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(page.locator('.header-tab', { hasText: 'Flex' })).toBeVisible()
    expect(page.url()).toContain('/project')

    // With no drag active, Escape leaves back to the project list.
    await page.keyboard.press('Escape')
    await expect(page.locator('.header-tab', { hasText: 'Flex' })).toHaveCount(0)
  })
})
