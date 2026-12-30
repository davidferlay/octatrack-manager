import { test, expect, Page } from '@playwright/test'

/**
 * Patterns Tab Grid E2E Tests
 *
 * Tests the pattern step grid rendering with mocked Tauri responses:
 * trig type indicators (trigger, one-shot, trigless, trigless lock),
 * recorder vs one-shot recorder trigs, sample-lock-only steps (S without P),
 * the legend, and the step details panel including slice-mode STRT display.
 */

async function setupTauriMocks(page: Page) {
  await page.addInitScript(() => {
    const emptyStep = (n: number) => ({
      step: n, trigger: false, trigless: false, plock: false, oneshot: false, swing: false,
      slide: false, recorder: false, recorder_oneshot: false, trig_condition: null, trig_repeats: 0,
      micro_timing: null, notes: [], velocity: null, plock_count: 0, sample_slot: null,
      audio_plocks: null, midi_plocks: null,
    })

    // Track 1 (slice mode, slice_count 64):
    // step 1 trigger, step 2 one-shot, step 3 trigless, step 4 trigless lock,
    // step 5 rec trig from all three sources, step 6 one-shot rec trig from SRC3 only,
    // step 13 sample lock only (S, no P), step 15 STRT p-lock (slice 4)
    const t1Steps = Array(64).fill(null).map((_, i) => emptyStep(i)) as any[]
    t1Steps[0].trigger = true
    t1Steps[1].oneshot = true
    t1Steps[2].trigless = true
    t1Steps[3].plock = true
    t1Steps[4].recorder = true
    t1Steps[4].recorder_sources = ['INAB', 'INCD', 'SRC3']
    t1Steps[5].recorder = true
    t1Steps[5].recorder_oneshot = true
    t1Steps[5].recorder_sources = ['SRC3']
    t1Steps[12].trigger = true
    t1Steps[12].sample_slot = 1
    t1Steps[12].audio_plocks = { machine: {}, flex_slot_id: 0 }
    t1Steps[14].trigger = true
    t1Steps[14].plock_count = 1
    t1Steps[14].audio_plocks = { machine: { param2: 6 } }

    // Track 2 (no slice mode): same STRT p-lock must show the raw start value
    const t2Steps = Array(64).fill(null).map((_, i) => emptyStep(i)) as any[]
    t2Steps[14].trigger = true
    t2Steps[14].plock_count = 1
    t2Steps[14].audio_plocks = { machine: { param2: 6 } }

    const emptyCounts = { trigger: 0, trigless: 0, plock: 0, oneshot: 0, swing: 0, slide: 0, total: 0 }
    // Raw stored settings the pattern settings block reads
    const rawPattern = {
      part: 0, scale_mode: 0, master_len: 16, master_scale: 2,
      master_len_per_track: 16, master_scale_per_track: 2, chain: 255, tempo_tenths: 1200,
    }
    const rawTrack = {
      start_silent: 255, plays_free: false, trig_mode: 0, trig_quant: 255, oneshot_trk: false,
      per_track_len: 16, per_track_scale: 2, swing: 0,
    }
    const makeTrack = (k: number) => ({
      track_id: k,
      track_type: k < 8 ? 'Audio' : 'MIDI',
      steps: k === 0 ? t1Steps : k === 1 ? t2Steps : [],
      swing_amount: k === 1 ? 12 : 0,
      per_track_len: null,
      per_track_scale: null,
      default_note: null,
      assigned_sample_slot: k === 0 ? 1 : null,
      slice_count: k === 0 ? 64 : null,
      // A MIDI track's NOT2-NOT4 at 64: no extra note of its own
      part_values: Array.from({ length: 30 }, (_, i) => (k >= 8 && i >= 3 && i <= 5 ? 64 : 40 + i)),
      // The linked part's machine and effects: Flex on FILTER (FX1) and DELAY (FX2)
      machine_type: k < 8 ? 'Flex' : null,
      fx1_type: k < 8 ? 4 : null,
      fx2_type: k < 8 ? 8 : null,
      pattern_settings: { trig_mode: 'ONE', trig_quant: 'DIRECT', start_silent: false, plays_free: false, oneshot_trk: false },
      raw_settings: k === 1 ? { ...rawTrack, swing: 12 } : rawTrack,
      trig_counts: emptyCounts,
    })

    ;(window as any).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        switch (cmd) {
          case 'load_project_metadata':
            return {
              name: 'TestProject',
              tempo: 120.0,
              // Project CHAIN AFTER: 0 is the device's PAT.LEN default
              pattern_chain_behavior: 0,
              pattern_tempo_enabled: false,
              time_signature: '4/4',
              pattern_length: 16,
              os_version: '1.40F',
              current_state: {
                bank: 0, bank_name: 'BANK A', pattern: 0, part: 0, track: 0,
                midi_mode: 0, track_othermode: 0,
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

          case 'get_existing_banks':
            return [0]

          case 'load_single_bank':
            return {
              id: 'A', name: 'BANK A', index: 0,
              parts: [
                {
                  id: 0, name: 'PART 1',
                  patterns: Array(16).fill(null).map((_, j) => ({
                    id: j, name: `Pattern ${j + 1}`, part_assignment: 0, length: 16,
                    scale_mode: 'Normal', master_scale: '1x',
                    // Pattern 1 sets its own chain-after value; the rest defer to the project
                    chain_mode: j === 0 ? 'Pattern' : 'Project', chain_after: j === 0 ? 4 : null,
                    tempo_info: null,
                    active_tracks: 1, trig_counts: emptyCounts, per_track_settings: null, has_swing: false,
                    raw_settings: rawPattern,
                    tracks: Array(16).fill(null).map((_, k) => makeTrack(k)),
                  })),
                },
                { id: 1, name: 'PART 2', patterns: [] },
                { id: 2, name: 'PART 3', patterns: [] },
                { id: 3, name: 'PART 4', patterns: [] },
              ],
            }

          case 'load_parts_data':
            return {
              parts: Array(4).fill(null).map((_, partId) => ({
                part_id: partId,
                machines: Array(8).fill(null).map((_, i) => ({
                  track_id: i,
                  machine_type: 'Flex',
                  machine_params: { ptch: null, strt: null, len: null, rate: null, rtrg: null, rtim: null, in_ab: null, vol_ab: null, in_cd: null, vol_cd: null, dir: null, gain: null, op: null },
                  machine_setup: { xloop: null, slic: null, len: null, rate: null, tstr: null, tsns: null },
                })),
                amps: [], lfos: [], fxs: [],
                midi_notes: [], midi_arps: [], midi_lfos: [], midi_ctrl1s: [], midi_ctrl2s: [],
              })),
              parts_edited_bitmask: 0,
              parts_saved_state: [0, 0, 0, 0],
            }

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
  })
}

test.describe('Patterns tab - step grid indicators', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await page.goto('/#/project?path=/test/project&name=TestProject')
    const patternsTab = page.locator('.header-tab', { hasText: 'Patterns' })
    await expect(patternsTab).toBeVisible({ timeout: 10000 })
    await patternsTab.click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
  })

  // Track trig cells, and recorder trig cells: the thin rows in All, the own grid in Rec
  const stepCell = (page: Page, step: number) => page.locator('.track-grid .pattern-step:not(.rec-step)').nth(step - 1)
  const recCell = (page: Page, step: number) => page.locator('.rec-step').nth(step - 1)
  const option = (page: Page, label: string) => page.locator('.tri-toggle-option', { hasText: label })
  // The Pattern settings toggle shows or hides the pattern-wide blocks
  const hideSettings = (page: Page) => page.locator('label.toggle-switch', { hasText: /^Pattern settings$/ }).click()

  test("a pattern header shows its track's own settings, the block the pattern-wide ones", async ({ page }) => {
    const header = page.locator('.pattern-header').first()
    const block = page.locator('.pattern-settings-block').first()
    await expect(header.locator('.pattern-name')).toBeVisible()
    await expect(header.locator('.pattern-part')).toHaveCount(0)
    await expect(block.locator('.pattern-part')).toHaveText('→ Part 1')
    await expect(header.locator('.setting-label')).toHaveText(['Swing', 'Start silent', 'Plays free', '1-shot trk', 'Trig mode', 'Trig quant'])
    await expect(block.locator('.setting-label')).toHaveText(['Scale mode', 'Length', 'Speed', 'Tempo', 'Use prj settings', 'Chain after'])
    await expect(block.locator('table')).toHaveCount(0)
    // Hiding the blocks leaves the headers as they are
    await hideSettings(page)
    await expect(page.locator('.pattern-settings-block')).toHaveCount(0)
    await expect(header.locator('.setting-label')).toHaveCount(6)
  })

  test('each pattern names the Part it actually uses', async ({ page }) => {
    // A user reported a slot shown as untriggered because every pattern was
    // read as Part 1 - this label is where that first shows up.
    await page.addInitScript(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      internals.invoke = async (cmd: string, args?: any) => {
        const bank = await orig(cmd, args)
        if (cmd !== 'load_single_bank') return bank
        // Patterns 1..4 sit on Parts 1..4 respectively.
        // Pattern 1 sits on Part 3, not the default Part 1.
        const p = bank.parts[0].patterns[0]
        bank.parts[0].patterns[0] = { ...p, part_assignment: 2, raw_settings: { ...p.raw_settings, part: 2 } }
        bank.parts = [0, 1, 2, 3].map((i: number) => ({
          ...bank.parts[0], id: i, name: `PART ${i + 1}`,
        }))
        return bank
      }
    })
    await page.reload()
    const patternsTab = page.locator('.header-tab', { hasText: 'Patterns' })
    await patternsTab.click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })

    const label = page.locator('.pattern-part').first()
    await expect(label).toHaveText('→ Part 3')
    // The tooltip names the part too, so a renamed part is identifiable.
    await expect(label).toHaveAttribute('title', 'This pattern uses Part 3: PART 3')
  })

  test('trigger, one-shot, trigless and trigless lock render as circles', async ({ page }) => {
    await expect(stepCell(page, 1).locator('.indicator-trigger i.fas.fa-circle')).toBeVisible()

    // one-shot: plain filled circle, no trigger circle, no "1" text
    await expect(stepCell(page, 2).locator('.indicator-oneshot i.fas.fa-circle')).toBeVisible()
    await expect(stepCell(page, 2).locator('.indicator-trigger')).toHaveCount(0)

    // trigless: plain filled circle
    await expect(stepCell(page, 3).locator('.indicator-trigless i.fas.fa-circle')).toBeVisible()

    // trigless lock: outlined circle, previously not displayed at all
    await expect(stepCell(page, 4).locator('.indicator-lock i.far.fa-circle')).toBeVisible()
    await expect(stepCell(page, 4).locator('.indicator-plock')).toHaveCount(0)
  })

  test('one-shot recorder trig is differentiated from recorder trig', async ({ page }) => {
    await expect(recCell(page, 5).locator('.indicator-recorder')).toHaveText('R')
    await expect(recCell(page, 5).locator('.indicator-recorder-oneshot')).toHaveCount(0)

    await expect(recCell(page, 6).locator('.indicator-recorder-oneshot')).toHaveText('R')
    await expect(recCell(page, 6).locator('.indicator-recorder')).toHaveCount(0)

    // in Rows the track trig cells themselves never show a recorder indicator
    await expect(page.locator('.track-grid .pattern-step:not(.rec-step) .indicator-recorder')).toHaveCount(0)
  })

  test('trig view toggle switches between track, all and rec grids', async ({ page }) => {
    // "All": one grid, a thin rec row above the 16 steps, and no other layout to pick
    await expect(page.locator('.track-grid')).toBeVisible()
    await expect(page.locator('.rec-layout-toggle')).toHaveCount(0)
    await expect(page.locator('.track-grid .rec-step')).toHaveCount(16)
    await expect(page.locator('.rec-grid')).toHaveCount(0)

    await option(page, 'Track').click()
    await expect(page.locator('.track-grid')).toBeVisible()
    await expect(page.locator('.rec-step')).toHaveCount(0)
    await expect(page.locator('.rec-layout-toggle')).toHaveCount(0)

    // Rec: recorder trigs on their own grid, as on the hardware
    await option(page, 'Rec').click()
    await expect(page.locator('.track-grid')).toHaveCount(0)
    await expect(page.locator('.rec-grid')).toBeVisible()
    await expect(page.locator('.rec-layout-toggle')).toHaveCount(0)

    await option(page, 'All').click()
    await expect(page.locator('.track-grid .rec-step')).toHaveCount(16)
    await expect(page.locator('.rec-grid')).toHaveCount(0)
  })

  test('in All, each rec row sits right above the steps it belongs to', async ({ page }) => {
    // a 20-step pattern: two rows, the second one short
    await page.addInitScript(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      internals.invoke = async (cmd: string, args?: any) => {
        const res = await orig(cmd, args)
        if (cmd === 'load_single_bank') res.parts[0].patterns.forEach((p: any) => { p.length = 20 })
        return res
      }
    })
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(stepCell(page, 20)).toBeVisible({ timeout: 10000 })
    await expect(page.locator('.track-grid .rec-step')).toHaveCount(20)

    for (const step of [1, 5, 16, 17, 20]) {
      const rec = (await recCell(page, step).boundingBox())!
      const trk = (await stepCell(page, step).boundingBox())!
      expect(Math.abs(rec.x - trk.x)).toBeLessThan(1)
      expect(rec.y + rec.height).toBeLessThanOrEqual(trk.y)
      // thin: well under a step's height
      expect(rec.height).toBeLessThan(trk.height / 2)
    }
    // the short second row still starts at the first column, under step 1
    const first = (await stepCell(page, 1).boundingBox())!
    const seventeenth = (await stepCell(page, 17).boundingBox())!
    expect(Math.abs(first.x - seventeenth.x)).toBeLessThan(1)
    expect(seventeenth.y).toBeGreaterThan(first.y)
  })

  test("in All, the pointer on either cell of a step lights up both", async ({ page }) => {
    const look = (cell: ReturnType<typeof stepCell>) =>
      cell.evaluate((e) => { const s = getComputedStyle(e); return [s.borderTopColor, s.backgroundColor] })
    const [orange, red, grey] = ['rgb(255, 102, 0)', 'rgb(244, 67, 54)', 'rgb(26, 26, 26)']
    const rest = [await look(recCell(page, 8)), await look(stepCell(page, 8))]
    for (const cell of [recCell(page, 8), stepCell(page, 8)]) {
      await cell.hover()
      await expect.poll(() => look(stepCell(page, 8))).toEqual([orange, grey])
      await expect.poll(() => look(recCell(page, 8))).toEqual([red, grey])
      expect(await look(stepCell(page, 9))).toEqual(rest[1])
      await page.mouse.move(0, 0)
      await expect.poll(async () => [await look(recCell(page, 8)), await look(stepCell(page, 8))]).toEqual(rest)
    }
    // The same on a cell holding a trig
    await stepCell(page, 5).hover()
    await expect.poll(() => look(recCell(page, 5))).toEqual([red, grey])
  })

  test('every cell has the same background, recorder or not, empty or holding a trig: indicators and borders tell', async ({ page }) => {
    const fill = (cell: ReturnType<typeof stepCell>) => cell.evaluate((e) => getComputedStyle(e).backgroundColor)
    const grid = page.locator('.track-grid').first()
    for (const kind of ['.pattern-step:not(.rec-step)', '.rec-step']) {
      const [held, empty] = [grid.locator(`${kind}.has-trig`), grid.locator(`${kind}:not(.has-trig)`)]
      expect(await held.count()).toBeGreaterThan(0)
      expect([await fill(held.first()), await fill(empty.first())], kind).toEqual(['rgb(10, 10, 10)', 'rgb(10, 10, 10)'])
      await expect(held.first()).not.toHaveCSS('border-top-color', await empty.first().evaluate((e) => getComputedStyle(e).borderTopColor))
    }
  })

  test("in All, a step's two cells grow as one under the pointer", async ({ page }) => {
    const box = async (cell: ReturnType<typeof stepCell>) => (await cell.boundingBox())!
    const [rec, trk, next] = [await box(recCell(page, 8)), await box(stepCell(page, 8)), await box(recCell(page, 9))]
    for (const cell of [recCell(page, 8), stepCell(page, 8)]) {
      await cell.hover()
      // Both 5% larger, and the 2px between them with them: one box scaled, not two
      await expect.poll(async () => (await box(recCell(page, 8))).width / rec.width).toBeCloseTo(1.05, 2)
      await expect.poll(async () => (await box(stepCell(page, 8))).width / trk.width).toBeCloseTo(1.05, 2)
      const [r, t] = [await box(recCell(page, 8)), await box(stepCell(page, 8))]
      expect(t.y - r.y - r.height).toBeCloseTo((trk.y - rec.y - rec.height) * 1.05, 1)
      expect(r.x).toBeCloseTo(t.x, 1)
      expect((await box(recCell(page, 9))).width).toBeCloseTo(next.width, 1)
    }
    await page.mouse.move(0, 0)
    await expect.poll(async () => (await box(recCell(page, 8))).width).toBeCloseTo(rec.width, 1)
    await expect.poll(async () => (await box(stepCell(page, 8))).width).toBeCloseTo(trk.width, 1)
  })

  test('a recorder trig that does not record from all three sources names them', async ({ page }) => {
    // Rows: the default trig shows a bare R, the SRC3-only one says so
    await expect(recCell(page, 5).locator('.indicator-rec-sources')).toHaveCount(0)
    await expect(recCell(page, 6).locator('.indicator-rec-sources')).toHaveText('SRC3')
    await expect(recCell(page, 6)).toHaveAttribute('title', /One-shot recorder trig, from SRC3 only/)
    await expect(recCell(page, 5)).not.toHaveAttribute('title', /only/)

    const panel = page.locator('.parameter-details-panel')
    await recCell(page, 6).click()
    await expect(panel).toContainText('Rec Sources: SRC3')
    await recCell(page, 5).click()
    await expect(panel).toContainText('Rec Sources: INAB, INCD, SRC3')
    // a step without a recorder trig lists no sources
    await stepCell(page, 1).click()
    await expect(panel).not.toContainText('Rec Sources:')

    // Rec: on the recorder grid and in its own panel
    await option(page, 'Rec').click()
    await expect(recCell(page, 6).locator('.indicator-rec-sources')).toHaveText('SRC3')
    await recCell(page, 6).click()
    await expect(page.locator('.parameter-details-panel.rec-details')).toContainText('Rec Sources: SRC3')

    // hiding One-Shot Rec trigs hides their sources too
    await page.locator('.indicator-filter-chip', { hasText: 'One-Shot Rec' }).click()
    await expect(recCell(page, 6).locator('.indicator-rec-sources')).toHaveCount(0)
  })

  test('empty grids follow the Hide empty toggle', async ({ page }) => {
    // track 2 has no recorder trigs; with Hide empty off its empty rec row still shows
    await page.locator('#patterns-track-select').selectOption('1')
    await expect(page.locator('.track-grid')).toBeVisible()
    await expect(page.locator('.track-grid .rec-step')).toHaveCount(16)

    // Hide empty drops the empty rec row, the track grid stays
    // the checkbox itself is visually hidden behind the slider, click the label
    const hideEmpty = page.locator('.toggle-switch', { hasText: 'Hide empty' })
    await hideEmpty.click()
    await expect(page.locator('.track-grid')).toBeVisible()
    await expect(page.locator('.rec-step')).toHaveCount(0)

    // Rec view with Hide empty on: nothing left to display, the card disappears,
    // and the pattern's settings block with it
    await option(page, 'Rec').click()
    await expect(page.locator('.pattern-card')).toHaveCount(0)
    await expect(page.locator('.pattern-settings-block')).toHaveCount(0)

    // Hide empty off again: the empty rec grid comes back
    await hideEmpty.click()
    await expect(page.locator('.rec-grid')).toBeVisible()
  })

  test('with Hide empty on, a track holding only recorder trigs still shows in All', async ({ page }) => {
    await page.addInitScript(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      internals.invoke = async (cmd: string, args?: any) => {
        const res = await orig(cmd, args)
        if (cmd === 'load_single_bank') {
          res.parts[0].patterns.forEach((p: any) => p.tracks[0].steps.forEach((s: any) => {
            s.trigger = s.trigless = s.plock = s.oneshot = false
          }))
        }
        return res
      }
    })
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
    await page.locator('.toggle-switch', { hasText: 'Hide empty' }).click()

    // the card stays: its rec row is above steps that have no track trig
    await expect(page.locator('.pattern-card').first()).toBeVisible()
    await expect(recCell(page, 5).locator('.indicator-recorder')).toHaveText('R')
    await expect(stepCell(page, 5)).not.toHaveClass(/has-trig/)

    // Track view: nothing left to display
    await option(page, 'Track').click()
    await expect(page.locator('.pattern-card')).toHaveCount(0)
  })

  test('the Pattern list tags patterns without any trig as Empty', async ({ page }) => {
    await page.addInitScript(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      internals.invoke = async (cmd: string, args?: any) => {
        const res = await orig(cmd, args)
        if (cmd === 'load_single_bank') {
          const patterns = res.parts[0].patterns
          // pattern 3 has nothing at all; pattern 4 keeps only its recorder trigs, so it is not empty
          patterns[2].tracks = patterns[2].tracks.map((t: any) => ({ ...t, steps: [] }))
          patterns[3].tracks = patterns[3].tracks.map((t: any) => ({
            ...t,
            steps: t.steps.map((s: any) => ({ ...s, trigger: false, trigless: false, plock: false, oneshot: false })),
          }))
        }
        return res
      }
    })
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    const select = page.locator('select[id^="pattern-select"]')
    await expect(select.locator('option[value="2"]')).toHaveText('Pattern 3 (Empty)')
    await expect(select.locator('option[value="3"]')).toHaveText('Pattern 4')
    await expect(select.locator('option[value="0"]')).toHaveText('Pattern 1 (Active)')
  })

  test("the pattern header shows the track's swing as the device does", async ({ page }) => {
    const swing = page.locator('.pattern-header').first().locator('.track-setting', { hasText: 'Swing' }).locator('.setting-value')
    // track 1 stores 0: the device's 50, off
    await expect(swing).toHaveText('50')
    // track 2 stores 12: 62
    await page.locator('#patterns-track-select').selectOption('1')
    await expect(swing).toHaveText('62')
  })

  test('selected step on a rec row is highlighted in red', async ({ page }) => {
    await recCell(page, 5).click()
    await expect(recCell(page, 5)).toHaveClass(/selected/)
    await expect(recCell(page, 5)).toHaveCSS('box-shadow', /rgb\(244, 67, 54\)/)
    // track grid keeps the orange highlight
    await expect(stepCell(page, 5)).toHaveClass(/selected/)
    await expect(stepCell(page, 5)).toHaveCSS('box-shadow', /rgb\(255, 102, 0\)/)
  })

  test('sample-lock-only step shows S without P', async ({ page }) => {
    await expect(stepCell(page, 13).locator('.indicator-sample')).toHaveText('S')
    await expect(stepCell(page, 13).locator('.indicator-plock')).toHaveCount(0)
    await expect(stepCell(page, 15).locator('.indicator-plock')).toHaveText('P')
  })

  test('legend lists the new indicators', async ({ page }) => {
    const legend = page.locator('.pattern-grid-legend')
    await expect(legend.locator('.legend-item', { hasText: 'One-Shot Rec' })).toBeVisible()
    await expect(legend.locator('.legend-item', { hasText: /^\s*Lock\s*$/ })).toBeVisible()
    await expect(legend.locator('.legend-item', { hasText: 'One-Shot' }).first()).toBeVisible()
  })

  test('step details name the trig types', async ({ page }) => {
    // All: one details panel for the step, recorder trig included
    const panel = page.locator('.parameter-details-panel')
    await stepCell(page, 4).click()
    await expect(panel).toHaveCount(1)
    await expect(panel).toContainText('Trigless Lock')
    await expect(panel).not.toContainText('Recorder Trig:')

    await recCell(page, 6).click()
    await expect(panel).toContainText('Recorder Trig: Yes (One-Shot)')
    await recCell(page, 5).click()
    await expect(panel).toContainText('Recorder Trig: Yes')
    await expect(panel).not.toContainText('One-Shot)')

    // Track: the recorder trig is not part of what is displayed
    await option(page, 'Track').click()
    await expect(panel).not.toContainText('Recorder Trig:')

    // Rec: the recorder grid has its own panel
    await option(page, 'Rec').click()
    await recCell(page, 4).click()
    const recPanel = page.locator('.parameter-details-panel.rec-details')
    await expect(recPanel).toContainText('Recorder Trig: No')
    await recCell(page, 6).click()
    await expect(recPanel).toContainText('recorder details')
    await expect(recPanel).toContainText('Recorder Trig: Yes (One-Shot)')
  })

  test('STRT p-lock shows the slice number in slice mode', async ({ page }) => {
    await stepCell(page, 15).click()
    const panel = page.locator('.parameter-details-panel:not(.rec-details)')
    // slice mode: stored value 6 = slice 6/2 + 1 = 4
    await expect(panel).toContainText('STRT (Slice):')
    await expect(panel).toContainText('4')
  })

  test('a p-lock is named for the machine the track runs', async ({ page }) => {
    // The same stored lock means a different parameter on a different machine, so a
    // Thru track must not borrow a sample machine's names
    await page.addInitScript(() => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      internals.invoke = async (cmd: string, args?: any) => {
        const res = await orig(cmd, args)
        // The pattern's linked part runs a Thru machine on every audio track
        if (cmd === 'load_single_bank') {
          res.parts[0].patterns.forEach((p: any) => p.tracks.forEach((t: any) => {
            if (t.track_type === 'Audio') t.machine_type = 'Thru'
          }))
        }
        return res
      }
    })
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })

    await stepCell(page, 15).click()
    const panel = page.locator('.parameter-details-panel:not(.rec-details)')
    // The second SRC parameter is the AB volume on a Thru machine, not STRT
    await expect(panel).toContainText('VOL (Volume AB):')
    await expect(panel).not.toContainText('STRT')
  })

  // Changes the mocked bank before the page loads it again
  const withBank = async (page: Page, change: string) => {
    await page.addInitScript((body) => {
      const internals = (window as any).__TAURI_INTERNALS__
      const orig = internals.invoke
      const edit = new Function('bank', body)
      internals.invoke = async (cmd: string, args?: any) => {
        const res = await orig(cmd, args)
        if (cmd === 'load_single_bank') edit(res)
        return res
      }
    }, change)
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
  }

  test('a page group that wraps keeps its items beside its name', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 })
    await withBank(page, `
      Object.assign(bank.parts[0].patterns[0].tracks[0].steps[0], {
        swing: true, slide: true, trig_condition: 'Fill', trig_repeats: 1, micro_timing: '+1/32',
      })`)
    await stepCell(page, 1).click()
    const trig = page.locator('.parameter-details-panel:not(.rec-details) .param-group').first()
    const heading = await trig.locator('.param-group-heading').boundingBox()
    const items = trig.locator('.param-item')
    await expect(items).toHaveCount(7)
    for (const box of await Promise.all((await items.all()).map((i) => i.boundingBox()))) {
      expect(box!.x).toBeGreaterThanOrEqual(heading!.x + heading!.width)
    }
  })

  test('effect locks show under their page, named for the effect', async ({ page }) => {
    await withBank(page, `
      Object.assign(bank.parts[0].patterns[0].tracks[0].steps[15], {
        trigger: true, plock_count: 2,
        audio_plocks: { machine: {}, fx1: [90, null, null, null, null, null], fx2: [null, 30, null, null, null, null] },
      })`)
    await stepCell(page, 16).click()
    const panel = page.locator('.parameter-details-panel:not(.rec-details)')
    // FX1 is a FILTER, FX2 a DELAY
    await expect(panel.locator('.param-group', { hasText: 'FX1' })).toContainText('BASE: 90')
    await expect(panel.locator('.param-group', { hasText: 'FX2' })).toContainText('FB: 30')
  })

  test('MIDI ARP locks show', async ({ page }) => {
    await withBank(page, `
      bank.parts[0].patterns[0].tracks[8].steps = Array.from({ length: 64 }, (_, i) => ({
        step: i, trigger: i === 0, trigless: false, plock: false, oneshot: false, swing: false,
        slide: false, recorder: false, recorder_oneshot: false, trig_condition: null, trig_repeats: 0,
        micro_timing: null, notes: [], velocity: null, plock_count: i === 0 ? 1 : 0, sample_slot: null,
        audio_plocks: null,
        midi_plocks: i === 0 ? { midi: {}, lfo: {}, arp: [70, null, null, null, null, null] } : null,
      }))`)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 1).click()
    const panel = page.locator('.parameter-details-panel:not(.rec-details)')
    // TRAN is an offset around 64
    await expect(panel.locator('.param-group', { hasText: 'ARP' })).toContainText('TRAN: +6')
  })

  test('STRT p-lock shows the raw start value without slice mode', async ({ page }) => {
    // switch to track 2, which has no slice mode
    await page.locator('#patterns-track-select').selectOption('1')
    await expect(page.locator('.pattern-step').first()).toBeVisible()
    await stepCell(page, 15).click()
    const panel = page.locator('.parameter-details-panel:not(.rec-details)')
    await expect(panel).toContainText('STRT (Start):')
    await expect(panel).toContainText('6')
  })
})

// Two device pixels a CSS pixel, to look inside the 2px between a cell and its frame
test.describe('Patterns tab - selected step frames', () => {
  test.use({ deviceScaleFactor: 2 })
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await page.goto('/#/project?path=/test/project&name=TestProject')
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
  })

  const recOf = (page: Page) => (n: number) => page.locator('.rec-step').nth(n - 1)
  const stepOf = (page: Page) => (n: number) => page.locator('.track-grid .pattern-step:not(.rec-step)').nth(n - 1)

  /** Each pixel's brightest channel over the rects (x, y, width, height; 0: one device pixel): its lowest and highest */
  async function brightness(page: Page, rects: number[][]) {
    const png = await page.screenshot()
    return page.evaluate(async ({ src, rects }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${src}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0)
      let [min, max] = [255, 0]
      for (const [x, y, w, h] of rects) {
        const { data } = g.getImageData(Math.floor(x * 2), Math.floor(y * 2), Math.max(1, Math.floor(w * 2)), Math.max(1, Math.floor(h * 2)))
        for (let i = 0; i < data.length; i += 4) {
          const v = Math.max(data[i], data[i + 1], data[i + 2])
          min = Math.min(min, v)
          max = Math.max(max, v)
        }
      }
      return { min, max }
    }, { src: png.toString('base64'), rects })
  }

  test("the step beside a selected one stays under its frame when hovered", async ({ page }) => {
    const [rec, step] = [recOf(page), stepOf(page)]
    await step(8).click()
    await page.mouse.move(0, 0)
    const rest = await step(8).evaluate((e) => (e as HTMLElement).offsetWidth)
    await expect.poll(async () => (await step(8).boundingBox())!.width).toBeLessThan(rest + 1)
    const at = [(await rec(8).boundingBox())!, (await step(8).boundingBox())!]
    // The middle of the 3px frame, 2px out, down both sides
    const sides = at.flatMap((b) => [[b.x - 3.5, b.y, 0, b.height], [b.x + b.width + 3.5, b.y, 0, b.height]])
    for (const n of [7, 9]) for (const cell of [rec(n), step(n)]) {
      const width = await step(n).evaluate((e) => (e as HTMLElement).offsetWidth)
      await cell.hover()
      await expect.poll(async () => (await step(n).boundingBox())!.width / width).toBeGreaterThan(1.04)
      expect((await brightness(page, sides)).min, `pointer on step ${n}`).toBeGreaterThan(200)
    }
  })

  test('the grid has the same margin on its four sides, with or without recorder cells', async ({ page }) => {
    for (const view of ['All', 'Track', 'Rec']) {
      await page.locator('.tri-toggle-option', { hasText: view }).click()
      const sides = await page.locator('.pattern-grid').first().evaluate((grid) => {
        const box = grid.getBoundingClientRect()
        const cells = [...grid.querySelectorAll('.pattern-step')].map((c) => c.getBoundingClientRect())
        return [Math.min(...cells.map((c) => c.left)) - box.left, box.right - Math.max(...cells.map((c) => c.right)),
          Math.min(...cells.map((c) => c.top)) - box.top, box.bottom - Math.max(...cells.map((c) => c.bottom))].map(Math.round)
      })
      expect(sides, view).toEqual([14, 14, 14, 14])
    }
  })

  test("a selected step keeps a thin orange border, its recorder cell a red one, hovered or not", async ({ page }) => {
    const [rec, step] = [recOf(page), stepOf(page)]
    const [orange, red] = ['rgb(255, 102, 0)', 'rgb(244, 67, 54)']
    // Step 1 holds a trig, 8 none
    for (const n of [1, 8]) {
      // Not selected yet: the pointer lights both, the recorder cell in red
      await rec(n).hover()
      await expect(step(n)).toHaveCSS('border-color', orange)
      await expect(rec(n)).toHaveCSS('border-color', red)
      await step(n).click()
      await expect(step(n)).toHaveClass(/selected/)
      const pointers = { on: () => step(n).hover(), above: () => rec(n).hover(), away: () => page.mouse.move(0, 0) }
      for (const move of Object.values(pointers)) {
        await move()
        await page.waitForTimeout(150) // The border's transition takes 100 ms
        await expect(step(n)).toHaveCSS('border-color', orange)
        await expect(rec(n)).toHaveCSS('border-color', red)
      }
    }
  })

  // A clipped cell loses all it draws outside its box while it grows or shrinks under the
  // pointer: the frame flashed. In the app's WebKit only, so here the clip itself is refused
  test('a selected step draws its frame without a clip', async ({ page }) => {
    const [rec, step] = [recOf(page), stepOf(page)]
    await step(8).click()
    for (const [cell, color] of [[rec(8), /rgb\(244, 67, 54\)/], [step(8), /rgb\(255, 102, 0\)/]] as const) {
      await expect(cell).toHaveCSS('clip-path', 'none')
      await expect(cell).toHaveCSS('box-shadow', color)
    }
  })

  test('no frame shows through the gap or the cell of another', async ({ page }) => {
    const [rec, step] = [recOf(page), stepOf(page)]

    /** The brightest channel in the gap between each cell and its frame, and just inside the cell's sides */
    const brightest = async (steps: number[], selected: number[]) => {
      const rects: number[][] = []
      for (const [n, cell] of steps.flatMap((n) => [[n, rec(n)], [n, step(n)]] as const)) {
        const { x, y, width: w, height: h } = (await cell.boundingBox())!
        const k = w / (await cell.evaluate((e) => (e as HTMLElement).offsetWidth))
        const isRec = await cell.evaluate((e) => e.classList.contains('rec-step'))
        // Two selected neighbours share one line: the frame of the right one, over the left cell
        const shared = selected.includes(n + 1)
        const across = shared ? w - 6 * k : w
        // Lines one device pixel wide: the middle of the gap, and 2px inside the cell
        rects.push([x - k, y, 0, h], [x + 2 * k, y + 2, 0, h - 4], [x, y - k, across, 0])
        if (!shared) rects.push([x + w + k, y, 0, h], [x + w - 2 * k, y + 2, 0, h - 4])
        if (!isRec) rects.push([x, y + h + k, across, 0])
      }
      return (await brightness(page, rects)).max
    }

    // The gap is the grid's 26, a trig's tint 60; a frame is 244 or 255
    const clean = async (what: string, steps: number[]) => {
      await page.mouse.move(0, 0)
      await expect.poll(() => brightest(steps, steps), what).toBeLessThan(90)
      for (const n of steps) for (const cell of [rec(n), step(n)]) {
        await cell.hover()
        await expect.poll(() => brightest([n], steps), `${what}, pointer on step ${n}`).toBeLessThan(90)
      }
    }
    await step(8).click()
    await clean('one step', [8])
    await step(9).click({ modifiers: ['Shift'] })
    await clean('two steps', [8, 9])
    // Steps 1 to 4 hold trigs: tinted cells
    await step(1).click()
    await step(2).click({ modifiers: ['Shift'] })
    await clean('two trigs', [1, 2])
  })
})

test.describe('Patterns tab - indicator filters', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await page.goto('/#/project?path=/test/project&name=TestProject')
    const patternsTab = page.locator('.header-tab', { hasText: 'Patterns' })
    await expect(patternsTab).toBeVisible({ timeout: 10000 })
    await patternsTab.click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
  })

  const chip = (page: Page, label: string) =>
    page.locator('.indicator-filter-chip', { hasText: label }).first()

  test('global filter chip hides an indicator in all patterns and persists', async ({ page }) => {
    await expect(page.locator('.indicator-recorder').first()).toBeVisible()

    await chip(page, 'Recorder').click()
    await expect(chip(page, 'Recorder')).toHaveClass(/off/)
    await expect(page.locator('.pattern-step .indicator-recorder')).toHaveCount(0)
    // globally hidden indicators leave the per-pattern legend too
    await expect(page.locator('.pattern-grid-legend .legend-item', { hasText: /^\s*R\s*Recorder\s*$/ })).toHaveCount(0)

    // persisted across reloads
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
    await expect(chip(page, 'Recorder')).toHaveClass(/off/)
    await expect(page.locator('.pattern-step .indicator-recorder')).toHaveCount(0)

    // toggle back on
    await chip(page, 'Recorder').click()
    await expect(page.locator('.pattern-step .indicator-recorder').first()).toBeVisible()
  })

  test('None hides every indicator and All restores them', async ({ page }) => {
    await expect(page.locator('.pattern-step .indicator-trigger').first()).toBeVisible()

    await chip(page, 'None').click()
    await expect(page.locator('.pattern-step .step-indicators span')).toHaveCount(0)
    await expect(chip(page, 'Trigger')).toHaveClass(/off/)

    await chip(page, 'All').click()
    await expect(page.locator('.pattern-step .indicator-trigger').first()).toBeVisible()
    await expect(chip(page, 'Trigger')).not.toHaveClass(/off/)
  })

  test('chips for indicators absent from the displayed patterns are disabled', async ({ page }) => {
    // track 1 has recorder trigs but no swing/slide steps
    await expect(chip(page, 'Recorder')).toBeEnabled()
    await expect(chip(page, 'Swing')).toBeDisabled()
    await expect(chip(page, 'Slide')).toBeDisabled()
  })

  test('chips are gated by the Trigs view selection', async ({ page }) => {
    // default Both: track 1 has both trigger and recorder trigs
    await expect(chip(page, 'Trigger')).toBeEnabled()
    await expect(chip(page, 'Recorder')).toBeEnabled()

    await page.locator('.tri-toggle-option', { hasText: 'Track' }).click()
    await expect(chip(page, 'Recorder')).toBeDisabled()
    await expect(chip(page, 'One-Shot Rec')).toBeDisabled()
    await expect(chip(page, 'Trigger')).toBeEnabled()

    await page.locator('.tri-toggle-option', { hasText: 'Rec' }).click()
    await expect(chip(page, 'Recorder')).toBeEnabled()
    await expect(chip(page, 'Trigger')).toBeDisabled()
    await expect(chip(page, 'P-Lock')).toBeDisabled()

    await page.locator('.tri-toggle-option', { hasText: 'All' }).click()
    await expect(chip(page, 'Trigger')).toBeEnabled()
    await expect(chip(page, 'Recorder')).toBeEnabled()
  })

  test('MIDI Note/Chord chip only appears while MIDI tracks are displayed', async ({ page }) => {
    // default view shows an audio track
    await expect(page.locator('.indicator-filter-chip', { hasText: 'MIDI Note/Chord' })).toHaveCount(0)

    await page.locator('#patterns-track-select').selectOption('-2') // All MIDI Tracks
    await expect(chip(page, 'MIDI Note/Chord')).toBeVisible()
    // the mocked MIDI tracks have no trigs at all, so the chip is also disabled
    await expect(chip(page, 'MIDI Note/Chord')).toBeDisabled()

    await page.locator('#patterns-track-select').selectOption('0')
    await expect(page.locator('.indicator-filter-chip', { hasText: 'MIDI Note/Chord' })).toHaveCount(0)
  })

  test('the slide indicator uses the rising-arrow glyph', async ({ page }) => {
    // chip glyphs come from the same INDICATOR_DEFS as the grid
    await expect(chip(page, 'Slide').locator('.indicator-slide')).toHaveText('↗')
  })

  test('legend badge hides an indicator for its own pattern only', async ({ page }) => {
    // show all 16 patterns so there are several cards with legends
    await page.locator('select[id^="pattern-select"]').selectOption('-1')
    const cards = page.locator('.pattern-card')
    await expect(cards.nth(1)).toBeVisible()

    const firstCard = cards.nth(0)
    const secondCard = cards.nth(1)
    await expect(firstCard.locator('.indicator-recorder').first()).toBeVisible()
    await expect(secondCard.locator('.indicator-recorder').first()).toBeVisible()

    const badge = firstCard.locator('.pattern-grid-legend .legend-item', { hasText: /^\s*R\s*Recorder\s*$/ })
    await badge.click()
    await expect(badge).toHaveClass(/off/)
    await expect(firstCard.locator('.pattern-step .indicator-recorder')).toHaveCount(0)
    // the other pattern card is unaffected
    await expect(secondCard.locator('.pattern-step .indicator-recorder').first()).toBeVisible()

    // clicking again restores it
    await badge.click()
    await expect(firstCard.locator('.pattern-step .indicator-recorder').first()).toBeVisible()
  })
})

test.describe('Patterns tab - keyboard navigation', () => {
  test.beforeEach(async ({ page }) => {
    await setupTauriMocks(page)
    await page.goto('/#/project?path=/test/project&name=TestProject')
    const patternsTab = page.locator('.header-tab', { hasText: 'Patterns' })
    await expect(patternsTab).toBeVisible({ timeout: 10000 })
    await patternsTab.click()
    await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
  })

  const detailsHeader = (page: Page) => page.locator('.parameter-details-panel:not(.rec-details) .parameter-panel-header h4')

  const trackCell = (page: Page, step: number) => page.locator('.track-grid .pattern-step:not(.rec-step)').nth(step - 1)
  const selectedCells = (page: Page) => page.locator('.track-grid .pattern-step:not(.rec-step).selected')

  test('Ctrl-click and Shift-click select several steps', async ({ page }) => {
    await trackCell(page, 1).click()
    await trackCell(page, 3).click({ modifiers: ['ControlOrMeta'] })
    await expect(detailsHeader(page)).toHaveText('Steps 1, 3 (2 with a trig)')
    await expect(selectedCells(page)).toHaveCount(2)
    // Shift selects from the last clicked step
    await trackCell(page, 4).click({ modifiers: ['Shift'] })
    await expect(detailsHeader(page)).toHaveText('Steps 3, 4 (2 with a trig)')
    // A Shift-click selects steps, not the text of the grid
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
    await trackCell(page, 3).click({ modifiers: ['ControlOrMeta'] })
    await expect(detailsHeader(page)).toHaveText('Step 4 details')
    // One step left: the arrows move from it, as from any single step
    await page.keyboard.press('ArrowRight')
    await expect(detailsHeader(page)).toHaveText('Step 5 details')
  })

  test('from several steps, arrows select one and Esc clears all', async ({ page }) => {
    await trackCell(page, 1).click()
    await trackCell(page, 4).click({ modifiers: ['Shift'] })
    await expect(detailsHeader(page)).toHaveText('Steps 1-4 (4 with a trig)')
    // From several steps, an arrow selects the step next to the last one clicked
    await page.keyboard.press('ArrowRight')
    await expect(detailsHeader(page)).toHaveText('Step 5 details')
    await expect(selectedCells(page)).toHaveCount(1)
    await trackCell(page, 2).click({ modifiers: ['Shift'] })
    await expect(detailsHeader(page)).toHaveText('Steps 2-5 (3 with a trig)')
    await page.keyboard.press('Escape')
    await expect(page.locator('.parameter-details-panel')).toHaveCount(0)
    await expect(selectedCells(page)).toHaveCount(0)
    await expect(page.locator('.track-grid').first()).toBeVisible()
    expect(page.url()).toContain('#/project')
  })

  test('arrow keys and Tab move the step selection', async ({ page }) => {
    await page.locator('.pattern-step').nth(0).click()
    await expect(detailsHeader(page)).toHaveText('Step 1 details')

    await page.keyboard.press('ArrowRight')
    await expect(detailsHeader(page)).toHaveText('Step 2 details')

    await page.keyboard.press('Tab')
    await expect(detailsHeader(page)).toHaveText('Step 3 details')

    await page.keyboard.press('Shift+Tab')
    await expect(detailsHeader(page)).toHaveText('Step 2 details')

    await page.keyboard.press('ArrowLeft')
    await expect(detailsHeader(page)).toHaveText('Step 1 details')

    await page.keyboard.press('Escape')
    await expect(page.locator('.parameter-details-panel')).toHaveCount(0)
    // That Esc was the step's: the project stays open
    await expect(page.locator('.track-grid').first()).toBeVisible()
    expect(page.url()).toContain('#/project')
  })

  test('arrows past the pattern edge switch to the neighbor pattern', async ({ page }) => {
    // last step of Pattern 1 (length 16)
    await page.locator('.pattern-step').nth(15).click()
    await expect(detailsHeader(page)).toHaveText('Step 16 details')

    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.pattern-name')).toHaveText('Pattern 2')
    await expect(detailsHeader(page)).toHaveText('Step 1 details')

    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.pattern-name')).toHaveText('Pattern 1')
    await expect(detailsHeader(page)).toHaveText('Step 16 details')
  })

  test('Up and Down move by a full page row when the pattern is long enough', async ({ page }) => {
    // Pattern 1 is 16 steps long: Down past the end must do nothing
    await page.locator('.pattern-step').nth(0).click()
    await page.keyboard.press('ArrowDown')
    await expect(detailsHeader(page)).toHaveText('Step 1 details')
  })

  test('leaving the Patterns tab and coming back keeps the step and the Trigs view', async ({ page }) => {
    const option = (label: string) => page.locator('.tri-toggle-option', { hasText: new RegExp(`^${label}$`) })
    await page.locator('.track-grid .pattern-step:not(.rec-step)').nth(2).click()
    await expect(detailsHeader(page)).toHaveText('Step 3 details')
    await option('Track').click()
    await page.locator('.header-tab', { hasText: 'Overview' }).click()
    await expect(page.locator('.track-grid')).toHaveCount(0)
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await expect(page.locator('.track-grid').first()).toBeVisible()
    // Still Track: no rec rows
    await expect(page.locator('.rec-step')).toHaveCount(0)
    await expect(detailsHeader(page)).toHaveText('Step 3 details')
  })
})
