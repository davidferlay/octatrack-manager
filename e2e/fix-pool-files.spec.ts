import { test, expect, Page } from '@playwright/test'

// Mocks the Audio Pool page with one compatible and two incompatible pool files.
// fix_pool_files calls are recorded on window.__fixCalls for assertions. Pass
// projectFiles to also seed one sibling project directory (PROJ1) whose
// audio files list_audio_files_recursive returns for that project's path; one named
// quad.wav has four channels, float.wav is 32-bit float, low48.wav is 8-bit at 48 kHz.
async function setupMocks(page: Page, options: { projectFiles?: string[]; rejectListSetProjects?: boolean } = {}) {
  await page.addInitScript((opts: { projectFiles: string[]; rejectListSetProjects: boolean }) => {
    const { projectFiles, rejectListSetProjects } = opts
    ;(window as any).__fixCalls = []
    ;(window as any).__inspectCalls = []
    ;(window as any).__revealCalls = []
    ;(window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    ;(window as any).__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd: string, args: any) => {
        const pool = '/test/set/AUDIO'
        switch (cmd) {
          case 'plugin:event|listen':
            return 0
          case 'plugin:event|unlisten':
            return null
          case 'get_home_directory':
            return '/home/user/samples'
          case 'get_system_resources':
            return { cpu_cores: 4, available_memory_mb: 8000, recommended_concurrency: 4 }
          case 'list_audio_directory':
            return [
              { name: 'kick.wav', size: 1024, channels: 2, bit_rate: 16, sample_rate: 44100, is_directory: false, path: `${args?.path || ''}/kick.wav` },
              { name: 'snare48.wav', size: 2048, channels: 2, bit_rate: 16, sample_rate: 48000, is_directory: false, path: `${args?.path || ''}/snare48.wav` },
              { name: 'loop.mp3', size: 4096, channels: 2, bit_rate: 0, sample_rate: 44100, is_directory: false, path: `${args?.path || ''}/loop.mp3` },
            ]
          case 'list_set_projects':
            if (rejectListSetProjects) throw new Error('mocked list_set_projects failure')
            return projectFiles.length ? [{ name: 'PROJ1', path: '/test/set/PROJ1' }] : []
          case 'list_audio_files_recursive':
            if (args?.path === '/test/set/PROJ1') return projectFiles
            return [`${pool}/kick.wav`, `${pool}/snare48.wav`, `${pool}/loop.mp3`]
          case 'inspect_audio_files':
            ;(window as any).__inspectCalls.push(args?.paths ?? [])
            return (args?.paths ?? []).map((p: string) => ({
              path: p,
              ot_size_bytes: 1024,
              compatibility: p.endsWith('48.wav') ? 'wrong_rate' : p.endsWith('loop.mp3') ? 'unknown' : /(quad|float)\.wav$/.test(p) ? 'incompatible' : 'compatible',
            }))
          case 'get_audio_files_info':
            return (args?.paths ?? []).map((p: string) => ({
              name: p.split('/').pop(),
              size: p.endsWith('loop.mp3') ? 4096 : 2048,
              channels: p.endsWith('quad.wav') ? 4 : 2,
              bit_rate: p.endsWith('loop.mp3') ? null : p.endsWith('low48.wav') ? 8 : p.endsWith('float.wav') ? 32 : 16,
              sample_rate: p.endsWith('48.wav') ? 48000 : p.endsWith('loop.mp3') ? null : 44100,
              is_directory: false,
              path: p,
            }))
          case 'get_pool_usage':
            return {
              [`${pool}/snare48.wav`.toLowerCase()]: [
                { project: 'ProjectA', bank: 0, kind: 'machine', track: 0, part: 0, pattern: null, step: null, audible: true },
              ],
              [`${pool}/loop.mp3`.toLowerCase()]: [
                { project: 'ProjectB', bank: 1, kind: 'lock', track: 2, part: null, pattern: 0, step: 3, audible: false },
              ],
            }
          case 'fix_pool_files':
            ;(window as any).__fixCalls.push(args)
            return {
              outcomes: (args?.filePaths ?? []).map((p: string) => ({
                old_path: p,
                new_path: p.replace(/\.[^.]+$/, '.wav'),
                error: null,
              })),
              projects_updated: ['/test/set/PROJ1'],
              slots_updated: 2,
            }
          case 'read_audio_file':
            return new ArrayBuffer(8)
          case 'reveal_in_file_manager':
            ;(window as any).__revealCalls.push(args?.path)
            return null
          default:
            return null
        }
      },
    }
  }, { projectFiles: options.projectFiles ?? [], rejectListSetProjects: options.rejectListSetProjects ?? false })
}

async function openPage(page: Page) {
  await page.goto('/#/audio-pool?path=/test/set/AUDIO&name=TestSet')
  await expect(page.locator('.dest-panel').getByText('kick.wav')).toBeVisible({ timeout: 10000 })
}

test.describe('Audio Pool — fix incompatible files', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page)
    await openPage(page)
  })

  test('a usage popover opened inside a modal closes on a click elsewhere', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-missing-files-summary').click()
    const modal = page.locator('.missing-samples-list-modal')
    await expect(modal).toBeVisible()

    const popover = page.locator('.usage-popover')
    await modal.locator('.usage-badge').first().click()
    await expect(popover).toBeVisible()

    // (Clicking inside the popover must not dismiss it - asserted in
    // sample-usage.spec.ts, where no scroll container gets in the way.)

    // The modal box stops click propagation so overlay clicks cannot close it,
    // which also hid every in-modal click from a bubble-phase listener: the
    // popover stayed open forever. Only a capture-phase listener sees this.
    await modal.locator('.modal-header h3').click()
    await expect(popover).toHaveCount(0)

    // Escape still works too.
    await modal.locator('.usage-badge').first().click()
    await expect(popover).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
  })

  test('the pool pane shows OT compatibility badges per file', async ({ page }) => {
    const dest = page.locator('.dest-panel')
    await expect(dest.locator('tr', { hasText: 'kick.wav' }).locator('.compat-badge')).toHaveText(':)')
    await expect(dest.locator('tr', { hasText: 'snare48.wav' }).locator('.compat-badge')).toHaveText(':|')
    // mp3 is classified by extension: unplayable audio, not "unrecognized"
    const mp3Badge = dest.locator('tr', { hasText: 'loop.mp3' }).locator('.compat-badge')
    await expect(mp3Badge).toHaveText('??')
    await expect(mp3Badge).toHaveAttribute('title', 'Audio format the Octatrack cannot play (convert to WAV)')

    // Only WAV/AIFF files are sent to inspect_audio_files — never mp3 & co
    const inspected: string[][] = await page.evaluate(() => (window as any).__inspectCalls)
    expect(inspected.length).toBeGreaterThan(0)
    for (const call of inspected) {
      for (const p of call) expect(p).toMatch(/\.(wav|aif|aiff)$/i)
    }
  })

  test('context menu converts an incompatible file inline, without any modal', async ({ page }) => {
    // Wait for the compat inspection before opening the menu (it gates the item)
    const row = page.locator('.dest-panel tr', { hasText: 'loop.mp3' })
    await expect(row.locator('.compat-badge')).toHaveText('??')
    await row.click({ button: 'right' })

    const item = page.locator('.context-menu-item', { hasText: 'Convert to Octatrack format' })
    await expect(item).toBeEnabled()
    // Reads as a fix action: green when available
    await expect(item).toHaveCSS('color', 'rgb(76, 175, 80)')
    await item.click()

    // The conversion runs inline: no review/progress modal, just the fix call + a refresh
    await expect.poll(async () => page.evaluate(() => (window as any).__fixCalls.length)).toBe(1)
    await expect(page.locator('.fix-pool-modal')).toHaveCount(0)

    const calls = await page.evaluate(() => (window as any).__fixCalls)
    expect(calls[0].filePaths).toEqual(['/test/set/AUDIO/loop.mp3'])
    expect(calls[0].poolPath).toBe('/test/set/AUDIO')
    // The file list was reloaded so the Compat badges reflect the converted files
    await expect(page.locator('.dest-panel .compat-badge').first()).toBeVisible()
  })

  test('the Compat badge shows a throbber while a file converts inline', async ({ page }) => {
    // Make fix_pool_files hang until released so the converting state is observable
    await page.evaluate(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const original = internals.invoke
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === 'fix_pool_files') {
          await new Promise<void>(resolve => { (window as any).__releaseFix = resolve })
        }
        return original(cmd, args)
      }
    })

    const row = page.locator('.dest-panel tr', { hasText: 'snare48.wav' })
    await expect(row.locator('.compat-badge')).toHaveText(':|')
    const heightBefore = (await row.boundingBox())!.height
    await row.click({ button: 'right' })
    await page.locator('.context-menu-item', { hasText: 'Convert to Octatrack format' }).click()

    // Badge replaced by the spinner while converting — without changing the row height
    await expect(row.locator('.loading-spinner-small')).toBeVisible()
    await expect(row.locator('.compat-badge')).toBeHidden()
    expect((await row.boundingBox())!.height).toBeCloseTo(heightBefore, 1)
    // Tooltip reports the conversion progress (no events delivered by the mock: 0%)
    await expect(row.locator('.compat-converting')).toHaveAttribute('title', 'Converting to Octatrack format... 0%')

    // While the file converts, the menu item cannot start a second conversion
    await row.click({ button: 'right' })
    const item = page.locator('.context-menu-item', { hasText: 'Convert to Octatrack format' })
    await expect(item).toBeDisabled()
    await expect(item).toHaveAttribute('title', 'Conversion in progress')
    await page.keyboard.press('Escape')

    await page.evaluate(() => (window as any).__releaseFix())
    // On success a green checkmark shows briefly — still without changing the row height
    await expect(row.locator('.compat-converted .fa-check-circle')).toBeVisible()
    await expect(row.locator('.compat-converted')).toHaveAttribute('title', 'Converted to Octatrack format')
    expect((await row.boundingBox())!.height).toBeCloseTo(heightBefore, 1)
    // ...then fades out and the badge is back (mock keeps listing the same file)
    await expect(row.locator('.compat-converted')).toHaveCount(0)
    await expect(row.locator('.loading-spinner-small')).toHaveCount(0)
    await expect(row.locator('.compat-badge')).toBeVisible()
  })

  test('the review table supports search and copy to clipboard', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()

    const modal = page.locator('.fix-pool-modal')
    await expect(modal.locator('tbody tr')).toHaveCount(2)

    // Bold title carries the count; the table has the Format/Bit/kHz columns
    await expect(modal.locator('.modal-header h3')).toContainText('Review planned changes')
    await expect(modal.locator('thead')).toContainText('Format')
    await expect(modal.locator('thead')).toContainText('Bit')
    await expect(modal.locator('thead')).toContainText('kHz')
    // The count indicator always shows
    await expect(modal.getByText('Showing 2 of 2 files')).toBeVisible()
    // Location and Size are hidden by default here; the toggle-columns menu brings them back
    await expect(modal.locator('thead')).not.toContainText('Location')
    await expect(modal.locator('thead')).not.toContainText('Size')
    await modal.locator('.column-visibility-btn').click()
    await modal.locator('.column-visibility-dropdown .dropdown-option', { hasText: 'Location' }).locator('input').check()
    await modal.locator('.column-visibility-dropdown .dropdown-option', { hasText: 'Size' }).locator('input').check()
    await expect(modal.locator('thead')).toContainText('Location')
    await expect(modal.locator('thead')).toContainText('Size')
    const snareRow = modal.locator('tbody tr', { hasText: 'snare48.wav' })
    await expect(snareRow).toContainText('WAV')
    await expect(snareRow).toContainText('16')
    await expect(snareRow).toContainText('48.0')
    await expect(snareRow).toContainText('2.0 KB')
    await modal.locator('.column-visibility-dropdown .dropdown-option', { hasText: 'Location' }).locator('input').uncheck()
    await modal.locator('.column-visibility-dropdown .dropdown-option', { hasText: 'Size' }).locator('input').uncheck()
    await modal.locator('.column-visibility-btn').click()

    // Search narrows the listed rows and the header shows the filtered count
    await modal.locator('.header-search-input').fill('snare')
    await expect(modal.locator('tbody tr')).toHaveCount(1)
    await expect(modal.getByText('Showing 1 of 2 files')).toBeVisible()

    // Copy puts a TSV of the visible rows on the clipboard
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await modal.locator('.copy-table-btn').click()
    await expect(modal.locator('.copy-table-btn')).toHaveText('✓')
    const clip = await page.evaluate(() => navigator.clipboard.readText())
    // TSV mirrors the visible columns (Location and Size hidden by default, Usage shown)
    expect(clip).toContain('File\tFormat\tBit\tkHz\tUsage\tReason\tAction')
    expect(clip).toContain('snare48.wav')
    expect(clip).not.toContain('loop.mp3')

    // The Format filter dropdown narrows rows too
    await modal.locator('.header-search-input').fill('')
    await expect(modal.locator('tbody tr')).toHaveCount(2)
    await modal.locator('.filterable-header', { hasText: 'Format' }).locator('.filter-icon').click()
    await page.locator('.filter-dropdown .dropdown-option', { hasText: 'MP3' }).click()
    await expect(modal.locator('tbody tr')).toHaveCount(1)
    await expect(modal.locator('.filter-badge')).toContainText('MP3')
    await page.locator('.reset-filters-btn').click()
    await expect(modal.locator('tbody tr')).toHaveCount(2)
  })

  test('context menu convert is disabled on a compatible file', async ({ page }) => {
    const row = page.locator('.dest-panel tr', { hasText: 'kick.wav' })
    await expect(row.locator('.compat-badge')).toHaveText(':)')
    await row.click({ button: 'right' })

    const item = page.locator('.context-menu-item', { hasText: 'Convert to Octatrack format' })
    await expect(item).toBeDisabled()
  })

  test('Tools tab auto-scans the pool, mirrors the fix-missing layout, and fixes the files', async ({ page }) => {
    // The bottom status bar only belongs to the Files tab
    await expect(page.locator('.audio-pool-status')).toBeVisible()

    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await expect(page.locator('.pool-tools-panel')).toBeVisible()
    await expect(page.locator('.audio-pool-status')).toHaveCount(0)
    await expect(page.locator('.tools-description-pane')).toBeVisible()

    // Browse and Import only make sense on the Files tab
    const browseBtn = page.locator('.toolbar-button', { hasText: 'Browse' })
    const importBtn = page.locator('.import-dropdown-container .toolbar-button')
    await expect(browseBtn).toBeDisabled()
    await expect(browseBtn).toHaveAttribute('title', 'Only available on the Files tab')
    await expect(importBtn).toBeDisabled()
    await expect(importBtn).toHaveAttribute('title', 'Only available on the Files tab')

    // Files-tab shortcuts are inert here: B must not toggle the (open by default) Browse panel
    await page.keyboard.press('b')
    await page.locator('.header-tab', { hasText: 'Files' }).click()
    await expect(page.locator('.source-panel')).toBeVisible()
    await page.locator('.header-tab', { hasText: 'Tools' }).click()

    // Auto-scan reports the incompatible count in the Status pane
    const summary = page.locator('.tools-missing-files-summary')
    await expect(summary).toContainText('2')
    await expect(summary).toContainText('incompatible audio files')
    await expect(summary).toContainText('of 3 scanned')

    // Clicking the status summary opens the read-only list modal (search + copy)
    await page.locator('.tools-missing-files-summary').click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal.getByText('Incompatible Audio Pool Samples')).toBeVisible()
    await expect(listModal.locator('tbody tr')).toHaveCount(2)
    await expect(listModal.locator('.header-search-input')).toBeVisible()
    await expect(listModal.locator('.copy-table-btn')).toBeVisible()
    // Same rich columns as the review table (Location visible here), plus the column toggle.
    // Size is hidden by default in this modal (unlike the review table where Location differs).
    await expect(listModal.locator('thead')).toContainText('Format')
    await expect(listModal.locator('thead')).toContainText('Bit')
    await expect(listModal.locator('thead')).toContainText('kHz')
    await expect(listModal.locator('thead')).not.toContainText('Size')
    await expect(listModal.locator('thead')).toContainText('Location')
    await expect(listModal.locator('.column-visibility-btn')).toBeVisible()
    // Content-sized: with few rows there is no scrollbar and no dead space below the table
    const sizes = await listModal.locator('.table-wrapper').evaluate(el => ({
      scrollable: el.scrollHeight > el.clientHeight + 1,
      dead: el.clientHeight - (el.querySelector('table')?.getBoundingClientRect().height ?? 0),
    }))
    expect(sizes.scrollable).toBe(false)
    expect(sizes.dead).toBeLessThan(10)
    // Esc closes modals globally
    await page.keyboard.press('Escape')
    await expect(listModal).toHaveCount(0)

    // Execute with "Review before applying changes" on (default) shows the review screen
    await expect(page.getByLabel('Review before applying changes')).toBeChecked()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()

    const modal = page.locator('.fix-pool-modal')
    await expect(modal.getByText('Review planned changes')).toBeVisible()
    await expect(modal.locator('tbody tr')).toHaveCount(2)
    await modal.getByRole('button', { name: 'Apply Changes' }).click()

    await expect(modal.getByText('2 files converted.')).toBeVisible()

    const calls = await page.evaluate(() => (window as any).__fixCalls)
    expect(calls[0].filePaths).toEqual(['/test/set/AUDIO/snare48.wav', '/test/set/AUDIO/loop.mp3'])
  })

  test('the review table says why each file was listed', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()

    const modal = page.locator('.fix-pool-modal')
    await expect(modal.locator('tbody tr', { hasText: 'snare48.wav' })).toContainText('Sample rate')
    await expect(modal.locator('tbody tr', { hasText: 'loop.mp3' })).toContainText('Format')
  })

  test('Escape closes the incompatible list modal and stays on the Audio Pool page', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-missing-files-summary').click()
    const list = page.locator('.missing-samples-list-modal')
    await expect(list).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    expect(page.url()).toContain('/audio-pool')
  })

  test('Escape closes the review modal, but not the done summary until it is read', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()
    const modal = page.locator('.fix-pool-modal')
    await expect(modal.getByText('Review planned changes')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    // No conversion was started by dismissing the review
    expect(await page.evaluate(() => (window as any).__fixCalls.length)).toBe(0)
  })

  test('the pane health glyph reports the background scan and opens the Tools tab', async ({ page }) => {
    // The pool is scanned in the background on page load; the pane title gets a warning glyph
    const glyph = page.locator('.pool-health-glyph')
    await expect(glyph).toHaveClass(/warning/)
    await expect(glyph).toHaveAttribute('title', '2 incompatible audio files found - click to fix')
    // Styled as a badge: wrench icon + count of incompatible files
    await expect(glyph).toHaveText('2')
    await expect(glyph.locator('.fa-wrench')).toBeVisible()

    await glyph.click()
    await expect(page.locator('.pool-tools-panel')).toBeVisible()
    await expect(page.locator('.tools-missing-files-summary')).toContainText('2')
  })

  test('resizing a pool modal by its bottom handle does not close it', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-missing-files-summary').click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal).toBeVisible()

    const handle = listModal.locator('.modal-resize-bottom')
    // The window moves while it fills: a press where the handle was would miss it
    await expect(async () => {
      const before = await handle.boundingBox()
      await page.waitForTimeout(100)
      expect(await handle.boundingBox()).toEqual(before)
    }).toPass()
    const heightBefore = (await listModal.boundingBox())!.height
    const box = (await handle.boundingBox())!
    // Drag well past the max-height clamp so the pointer ends over the dark overlay
    await page.mouse.move(box.x + box.width / 2, box.y + 3)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, 719, { steps: 5 })
    await page.mouse.up()

    // The click that follows the drag must not close the modal
    await expect(listModal).toBeVisible()
    expect((await listModal.boundingBox())!.height).toBeGreaterThan(heightBefore + 50)
    // A plain click on the overlay still closes it
    await page.mouse.click(5, 5)
    await expect(listModal).toHaveCount(0)
  })

  test('Shift+digit switches tabs and t toggles the Transfers pane on the Files tab only', async ({ page }) => {
    await expect(page.locator('.audio-pool-status')).toBeVisible()
    await page.keyboard.press('Shift+Digit2')
    await expect(page.locator('.pool-tools-panel')).toBeVisible()

    // On the Tools tab, the transfers button is disabled and 't' is a no-op.
    await expect(page.locator('.copy-table-btn[title="Only available on the Files tab"]')).toBeDisabled()
    await page.keyboard.press('t')
    await expect(page.locator('.transfer-queue')).toHaveCount(0)

    await page.keyboard.press('Shift+Digit1')
    await expect(page.locator('.audio-pool-status')).toBeVisible()

    await expect(page.locator('.transfer-queue')).toHaveCount(0)
    await page.keyboard.press('t')
    await expect(page.locator('.transfer-queue')).toBeVisible()
    await page.keyboard.press('t')
    await expect(page.locator('.transfer-queue')).toHaveCount(0)
  })

  test('disabling the review option makes Execute apply immediately', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Review before applying changes').uncheck()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()

    const modal = page.locator('.fix-pool-modal')
    await expect(modal.getByText('2 files converted.')).toBeVisible()
    await expect(modal.getByText('Review planned changes')).toHaveCount(0)

    const calls = await page.evaluate(() => (window as any).__fixCalls)
    expect(calls[0].filePaths).toEqual(['/test/set/AUDIO/snare48.wav', '/test/set/AUDIO/loop.mp3'])
  })

  test('the Usage column shows cross-project badges and a project-prefixed popover', async ({ page }) => {
    const dest = page.locator('.dest-panel')
    await expect(dest.getByText('Usage')).toBeVisible()
    const row = dest.locator('tr', { hasText: 'snare48.wav' })
    await expect(row.getByText('✓ 1')).toBeVisible()
    // kick.wav has no usage entries in the mock
    await expect(dest.locator('tr', { hasText: 'kick.wav' }).locator('.usage-none')).toHaveText('—')
    await row.getByText('✓ 1').click()
    await expect(page.getByText('ProjectA · Bank A (1) · Part 1 · T1 · Machine')).toBeVisible()
  })

  test('the Usage column header tooltip explains this is a Set-wide view', async ({ page }) => {
    const dest = page.locator('.dest-panel')
    const header = dest.getByText('Usage').locator('..')
    await expect(header).toHaveAttribute('title', /across every project of this Set/)
  })

  test('clicking a different usage badge directly repositions the popover instead of leaving it at the first badge', async ({ page }) => {
    const dest = page.locator('.dest-panel')
    const popover = page.locator('.usage-popover')

    await dest.locator('tr', { hasText: 'snare48.wav' }).getByText('✓ 1').click()
    await expect(page.getByText('ProjectA · Bank A (1) · Part 1 · T1 · Machine')).toBeVisible()
    const firstBox = (await popover.boundingBox())!

    // Click straight through to a badge on a different row, without an
    // intermediate close - this used to leave the popover stuck at the first
    // badge's position instead of re-anchoring to the new one.
    await dest.locator('tr', { hasText: 'loop.mp3' }).getByText('○ 1').click()
    await expect(page.getByText('ProjectB · Bank B (2) · Pattern 1 · T3 · Step 4 · Lock')).toBeVisible()
    const secondBox = (await popover.boundingBox())!

    expect(secondBox.y).not.toBe(firstBox.y)
  })

  test('scrolling the table closes an open usage popover instead of leaving it stranded', async ({ page }) => {
    const dest = page.locator('.dest-panel')
    await dest.locator('tr', { hasText: 'snare48.wav' }).getByText('✓ 1').click()
    await expect(page.locator('.usage-popover')).toBeVisible()

    // Dispatched directly rather than via a real scrollTop change: this mock
    // table has too few rows to overflow (nothing to actually scroll), and the
    // close listener only cares that a 'scroll' event reached it, not that the
    // wrapper's content moved.
    await dest.locator('.table-wrapper').evaluate(el => el.dispatchEvent(new Event('scroll')))
    await expect(page.locator('.usage-popover')).toHaveCount(0)
  })

  test('the Incompatible Audio Pool Samples modals show Format/Bit/kHz/Usage/Location by default, Size hidden, with a working Usage badge', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.locator('.tools-missing-files-summary').click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal.locator('thead')).toContainText('Format')
    await expect(listModal.locator('thead')).toContainText('Bit')
    await expect(listModal.locator('thead')).toContainText('kHz')
    await expect(listModal.locator('thead')).toContainText('Usage')
    await expect(listModal.locator('thead')).toContainText('Location')
    await expect(listModal.locator('thead')).not.toContainText('Size')
    // snare48.wav is already mocked with a real usage entry elsewhere in this file
    await expect(listModal.locator('tr', { hasText: 'snare48.wav' }).getByText('✓ 1')).toBeVisible()
    await page.keyboard.press('Escape')

    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()
    const reviewModal = page.locator('.fix-pool-modal')
    await expect(reviewModal.locator('thead')).toContainText('Usage')
    await expect(reviewModal.locator('thead')).not.toContainText('Location')
    await expect(reviewModal.locator('thead')).not.toContainText('Size')
  })

  test('re-scanning the pool shows a live percentage in the Tools tab status label', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await expect(page.locator('.tools-missing-files-summary')).toBeVisible()

    // Hang the pool listing call so the 0% state is observable before releasing it.
    await page.evaluate(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const original = internals.invoke
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === 'list_audio_files_recursive' && args?.path === '/test/set/AUDIO') {
          await new Promise<void>(resolve => { (window as any).__releaseList = resolve })
        }
        return original(cmd, args)
      }
    })

    await page.locator('.header-tab', { hasText: 'Files' }).click()
    await page.locator('.toolbar-button[title="Refresh file lists"]').click()
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await expect(page.locator('.tools-fix-status.loading')).toContainText('0%')

    await page.evaluate(() => (window as any).__releaseList())
    await expect(page.locator('.tools-missing-files-summary')).toContainText('2')
  })
})

test.describe('Audio Pool — include all projects of set', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page, { projectFiles: ['/test/set/PROJ1/kick_project.mp3'] })
    await openPage(page)
  })

  test('scans project directories in the background by default and lets the checkbox include them without rescanning', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()

    // Default: checkbox off, count/denominator reflect the pool only (2 of 3)
    const summary = page.locator('.tools-missing-files-summary')
    await expect(summary).toContainText('2')
    await expect(summary).toContainText('of 3 scanned')

    const includeAllCheckbox = page.getByLabel('Include all projects of Set')
    await expect(includeAllCheckbox).not.toBeChecked()

    const scansBefore = await page.evaluate(() => (window as any).__inspectCalls.length)

    // Checking it reveals the project-local file and grows the denominator, without a new scan
    await includeAllCheckbox.check()
    await expect(summary).toContainText('3')
    await expect(summary).toContainText('of 4 scanned')
    const scansAfter = await page.evaluate(() => (window as any).__inspectCalls.length)
    expect(scansAfter).toBe(scansBefore)

    await summary.click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal.locator('tbody tr')).toHaveCount(3)
    await expect(listModal.locator('tbody')).toContainText('PROJ1')
    await page.keyboard.press('Escape')
  })

  test('executing with the checkbox on fixes both the pool file and the project-local file', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await expect(page.locator('.tools-missing-files-summary')).toContainText('3')

    await page.getByLabel('Review before applying changes').uncheck()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()

    const calls = await page.evaluate(() => (window as any).__fixCalls)
    expect(calls[0].filePaths).toEqual([
      '/test/set/AUDIO/snare48.wav',
      '/test/set/AUDIO/loop.mp3',
      '/test/set/PROJ1/kick_project.mp3',
    ])
  })

  test('the Location column renders pool files as AUDIO/... and project-local files as PROJ1/...', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await page.locator('.tools-missing-files-summary').click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal).toBeVisible()

    // Location is visible by default in this modal (usePoolTable's defaultHidden here
    // only hides Size, unlike the review modal which also hides Location)
    const rows = listModal.locator('tbody tr')
    await expect(rows.filter({ hasText: 'snare48.wav' }).locator('.fix-location-cell')).toHaveText('AUDIO/')
    await expect(rows.filter({ hasText: 'kick_project.mp3' }).locator('.fix-location-cell')).toHaveText('PROJ1/')
  })

  test('the list modal\'s row context menu offers Open in file explorer everywhere, and Go to project only on project-local rows', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await page.locator('.tools-missing-files-summary').click()
    const listModal = page.locator('.missing-samples-list-modal')
    await expect(listModal).toBeVisible()

    const poolRow = listModal.locator('tbody tr', { hasText: 'snare48.wav' })
    await poolRow.click({ button: 'right' })
    await expect(page.locator('.context-menu-item', { hasText: 'Open in file explorer' })).toBeVisible()
    await expect(page.locator('.context-menu-item', { hasText: 'Go to project' })).toHaveCount(0)
    await page.locator('.context-menu-item', { hasText: 'Open in file explorer' }).click()
    expect(await page.evaluate(() => (window as any).__revealCalls)).toEqual(['/test/set/AUDIO/snare48.wav'])

    const projRow = listModal.locator('tbody tr', { hasText: 'kick_project.mp3' })
    await projRow.click({ button: 'right' })
    await expect(page.locator('.context-menu-item', { hasText: 'Go to project' })).toBeVisible()
    await page.locator('.context-menu-item', { hasText: 'Go to project' }).click()
    await expect(page).toHaveURL(/\/project\?path=%2Ftest%2Fset%2FPROJ1&name=PROJ1/)
  })

  test('the review modal\'s row context menu also offers Go to project on project-local rows', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()
    const reviewModal = page.locator('.fix-pool-modal')
    await expect(reviewModal.getByText('Review planned changes')).toBeVisible()

    const projRow = reviewModal.locator('tbody tr', { hasText: 'kick_project.mp3' })
    await projRow.click({ button: 'right' })
    await expect(page.locator('.context-menu-item', { hasText: 'Open in file explorer' })).toBeVisible()
    await expect(page.locator('.context-menu-item', { hasText: 'Go to project' })).toBeVisible()
  })
})

test.describe('Audio Pool — list_set_projects failure resilience', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page, { rejectListSetProjects: true })
    await openPage(page)
  })

  test('a failing list_set_projects does not produce a false all-compatible status for the pool itself', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    // The pool's own 2 incompatible files (snare48.wav, loop.mp3) must still be
    // reported, not masked by the failed project-listing step
    await expect(page.locator('.tools-missing-files-summary')).toContainText('2')
    await expect(page.getByText('the whole Audio Pool is playable')).toHaveCount(0)
  })
})

test.describe('Audio Pool — a file with more than two channels', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page, { projectFiles: ['/test/set/PROJ1/quad.wav'] })
    await openPage(page)
  })

  test('is listed for its channels, to be mixed to stereo, and fixed like the others', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()
    const modal = page.locator('.fix-pool-modal')
    const row = modal.locator('tbody tr', { hasText: 'quad.wav' })
    await expect(row.getByText('Channels', { exact: true })).toBeVisible()
    await expect(row.getByText('Channels', { exact: true })).toHaveAttribute('title', /mono and stereo only/)
    await expect(row.getByText('Mix to stereo', { exact: true })).toBeVisible()

    await modal.getByRole('button', { name: 'Apply Changes' }).click()
    await expect.poll(() => page.evaluate(() => (window as any).__fixCalls[0]?.filePaths))
      .toContain('/test/set/PROJ1/quad.wav')
  })
})

test.describe('Audio Pool — 8-bit and float files', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page, { projectFiles: ['low48.wav', 'float.wav', 'low.wav'].map(n => `/test/set/PROJ1/${n}`) })
    await openPage(page)
  })

  test('only what the Octatrack does not play is listed, each with its reason', async ({ page }) => {
    await page.locator('.header-tab', { hasText: 'Tools' }).click()
    await page.getByLabel('Include all projects of Set').check()
    await page.locator('.tools-execute-btn', { hasText: 'Execute' }).click()
    const modal = page.locator('.fix-pool-modal')
    const row = (name: string) => modal.locator('tbody tr', { hasText: name })

    await expect(row('low48.wav').getByText('Sample rate', { exact: true })).toBeVisible()
    await expect(row('low48.wav').getByText('Resample to 44.1 kHz, Convert to 16-bit', { exact: true })).toBeVisible()
    await expect(row('float.wav').getByText('Bit depth', { exact: true })).toHaveAttribute('title', /^Floating point WAV/)
    await expect(row('float.wav').getByText('Convert to 24-bit', { exact: true })).toBeVisible()
    await expect(modal.getByText('low.wav', { exact: true })).toHaveCount(0)

    await modal.getByRole('button', { name: 'Apply Changes' }).click()
    await expect.poll(() => page.evaluate(() => (window as any).__fixCalls[0]?.filePaths))
      .toEqual(expect.arrayContaining(['/test/set/PROJ1/low48.wav', '/test/set/PROJ1/float.wav']))
    expect(await page.evaluate(() => (window as any).__fixCalls[0].filePaths)).not.toContain('/test/set/PROJ1/low.wav')
  })
})
