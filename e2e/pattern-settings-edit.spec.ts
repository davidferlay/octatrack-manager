import { test, expect, Page, Locator } from '@playwright/test'

/**
 * Pattern settings in the Patterns tab: the settings block above each pattern's cards,
 * the writes its controls make, the backup before a bank's first edit, the order of
 * quick edits, refused writes, and the project tempo mode switch.
 *
 * Every test mocks for itself (no mocking beforeEach): a second mock inside a test is
 * ignored once one is installed.
 */

interface MockOptions {
  /** edit_pattern throws, as the backend does when the card is gone */
  editFails?: boolean
  /** copy_pattern_data throws the same way: always, or only the first time and after half a second */
  copyFails?: boolean | 'first'
  /** The first edit_pattern takes this long to land */
  firstEditDelayMs?: number
  /** The history offers an Undo; undo_write lands in the written list as 'undo' */
  canUndo?: boolean
  /** Every pattern in PER TRACK with master length INF and its own chain value, every track playing free */
  perTrackFree?: boolean
  /** Odd steps hold a stored swing trig, silent: swing amount 0 */
  swingTrigs?: boolean
  /**
   * Trigs carrying locks, on Flex tracks (FX1 FILTER, FX2 DELAY) with flex slots 1 kick.wav,
   * 2 snare.wav, 3 empty. T1: step 1 sample trig with PTCH 4, VOL 100 and FILL; step 2 sample
   * trig with VOL 50 and sample lock 1; step 3 empty; step 4 lock trig. M1: step 1 note trig
   * with NOTE 72; step 2 note trig with LEN 9 and CTRL1 PB 63; the MIDI tracks' own note is C3
   */
  lockedSteps?: boolean
  /** The MIDI tracks play NOT2 at -21, NOT3 at -20 and NOT4 at -19 of their own; without it, NOTE alone */
  ownNotes?: boolean
  /** NOT2, NOT3 and NOT4 of M1 step 1, as distances from its NOTE */
  chord?: number[]
  /** T1 step 6 holds one of everything a brush acts on: a sample trig with a condition, two locks and a trig count, slide, swing and a recorder trig */
  fullStep?: boolean
  /** Recorder trigs of T1, by step index: what each records from */
  recTrigs?: Record<number, string[]>
  /** This track holds no trig; without it, every track has one on step 1 */
  emptyTrack?: number
  /** This pattern of every bank holds no trig */
  emptyPattern?: number
  /** Flex slot 1's file, instead of kick.wav */
  slot1Name?: string
}

async function setupTauriMocks(page: Page, opts: MockOptions = {}) {
  await page.addInitScript((o: MockOptions) => {
    const w = window as any
    // Every call as made; edit_pattern parts (and undos) in the order the writes land; the Part
    // each pattern holds, as the mocked card stores it; the project tempo mode
    w.__invokes = []
    w.__written = []
    const parts: Record<string, number> = {}
    let tempoEnabled = false
    let edits = 0
    let copies = 0

    const emptyStep = (n: number) => ({
      step: n, trigger: n === 0, trigless: false, plock: false, oneshot: false, swing: false,
      slide: false, recorder: false, recorder_oneshot: false, trig_condition: null, trig_repeats: 0,
      micro_timing: null, notes: [], velocity: null, plock_count: 0, sample_slot: null,
      audio_plocks: null, midi_plocks: null, ...(o.swingTrigs && { swing_trig: n % 2 === 1 }),
    })
    const emptyCounts = { trigger: 0, trigless: 0, plock: 0, oneshot: 0, swing: 0, slide: 0, total: 0 }
    const named = (keys: string[], v: Record<string, number> = {}) => Object.fromEntries(keys.map((k) => [k, v[k] ?? null]))
    const six = (v: Record<number, number> = {}) => [0, 1, 2, 3, 4, 5].map((i) => v[i] ?? null)
    const LFO = ['spd1', 'spd2', 'spd3', 'dep1', 'dep2', 'dep3']
    const audioLocks = (machine: Record<string, number>, amp: Record<string, number>) => ({
      machine: named(['param1', 'param2', 'param3', 'param4', 'param5', 'param6'], machine), lfo: named(LFO),
      amp: named(['atk', 'hold', 'rel', 'vol', 'bal', 'xvol'], amp), fx1: six(), fx2: six(),
      static_slot_id: null, flex_slot_id: null,
    })
    const midiLocks = (midi: Record<string, number>, ctrl1: Record<number, number> = {}) => ({
      midi: named(['note', 'vel', 'len', 'not2', 'not3', 'not4'], midi), lfo: named(LFO),
      arp: six(), ctrl1: six(ctrl1), ctrl2: six(),
    })
    const seeded = (k: number, steps: any[]) => {
      if (k === o.emptyTrack) return steps.map((s) => ({ ...s, trigger: false }))
      if (o.fullStep && k === 0) {
        steps[5] = {
          ...steps[5], trigger: true, trig_condition: 'Fill', plock_count: 2, trig_repeats: 1, slide: true, swing: true,
          swing_trig: true, recorder: true, recorder_sources: ['INAB', 'INCD', 'SRC3'],
        }
      }
      if (k === 0) {
        for (const [n, recorder_sources] of Object.entries(o.recTrigs ?? {})) steps[Number(n)] = { ...steps[Number(n)], recorder: true, recorder_sources }
      }
      if (!o.lockedSteps) return steps
      if (k === 0) {
        steps[0] = { ...steps[0], trigger: true, trig_condition: 'Fill', audio_plocks: audioLocks({ param1: 4, param2: 16 }, { vol: 100 }) }
        steps[1] = { ...steps[1], trigger: true, sample_slot: 1, audio_plocks: audioLocks({}, { vol: 50 }) }
        steps[3] = { ...steps[3], plock: true, sample_slot: 130 }
      }
      if (k === 8) {
        const [not2, not3, not4] = (o.chord ?? []).map((n) => 64 + n)
        steps[0] = { ...steps[0], trigger: true, notes: [72], midi_plocks: midiLocks({ note: 72, not2, not3, not4 }) }
        steps[1] = { ...steps[1], trigger: true, midi_plocks: midiLocks({ len: 9 }, { 0: 63 }) }
      }
      return steps
    }
    const makeTrack = (k: number) => ({
      track_id: k,
      track_type: k < 8 ? 'Audio' : 'MIDI',
      steps: seeded(k, Array(64).fill(null).map((_, i) => emptyStep(i))),
      swing_amount: 0, per_track_len: null, per_track_scale: null, default_note: o.lockedSteps && k >= 8 ? 48 : null,
      ...(o.lockedSteps && { machine_type: k < 8 ? 'Flex' : null, fx1_type: k < 8 ? 4 : null, fx2_type: k < 8 ? 8 : null }),
      assigned_sample_slot: null, slice_count: o.lockedSteps && k === 0 ? 64 : null,
      // NOT2-NOT4 at 64 play no note
      part_values: Array.from({ length: 30 }, (_, i) => (k >= 8 && i >= 3 && i <= 5 && !o.ownNotes ? 64 : 40 + i)),
      // Every CTRL control off, as on a new Part
      ctrl_on: k < 8 ? [] : Array(12).fill(false),
      pattern_settings: { trig_mode: 'ONE', trig_quant: 'DIRECT', start_silent: 'AUTO', plays_free: false, oneshot_trk: false },
      raw_settings: {
        start_silent: 255, plays_free: !!o.perTrackFree, trig_mode: 0, trig_quant: 255, oneshot_trk: false,
        per_track_len: 16, per_track_scale: 2, swing: 0,
      },
      trig_counts: emptyCounts,
    })
    const makeBank = (bankIndex: number) => {
      const letter = String.fromCharCode(65 + bankIndex)
      return {
        id: letter, name: `BANK ${letter}`, index: bankIndex,
        parts: [0, 1, 2, 3].map((p) => ({
          id: p, name: `PART ${p + 1}`,
          patterns: p !== 0 ? [] : Array(16).fill(null).map((_, j) => {
            const part = parts[`${letter}-${j}`] ?? 0
            return {
              id: j, name: `Pattern ${j + 1}`, part_assignment: part, length: 16,
              scale_mode: 'Normal', master_scale: '1x', chain_mode: 'Project', chain_after: null,
              tempo_info: '120.0 BPM',
              active_tracks: 1, trig_counts: emptyCounts, per_track_settings: null, has_swing: false,
              raw_settings: {
                part, scale_mode: o.perTrackFree ? 1 : 0, master_len: 16, master_scale: 2,
                master_len_per_track: o.perTrackFree ? null : 16, master_scale_per_track: 2,
                chain: o.perTrackFree ? 8 : 255, tempo_tenths: 1200,
              },
              tracks: Array(16).fill(null).map((_, k) => makeTrack(k))
                .map((t) => (j === o.emptyPattern ? { ...t, steps: t.steps.map((_, n) => ({ ...emptyStep(n), trigger: false })) } : t)),
            }
          }),
        })),
      }
    }
    const metadata = () => ({
      name: 'TestProject', tempo: 120.0, pattern_chain_behavior: 0, pattern_tempo_enabled: tempoEnabled,
      time_signature: '4/4', pattern_length: 16, os_version: '1.40F',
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
        flex_slots: o.lockedSteps
          ? [[1, `../AUDIO/${o.slot1Name ?? 'kick.wav'}`], [2, '../AUDIO/snare.wav'], [3, null]].map(([slot_id, path]) => ({ slot_id, slot_type: 'Flex', path, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: !!path, compatibility: null, file_format: null, bit_depth: null, sample_rate: null }))
          : Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Flex', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
        static_slots: Array(128).fill(null).map((_, i) => ({ slot_id: i, slot_type: 'Static', path: null, gain: null, loop_mode: null, timestretch_mode: null, source_location: null, file_exists: false, compatibility: null, file_format: null, bit_depth: null, sample_rate: null })),
      },
    })

    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: any) => {
        w.__invokes.push({ cmd, args })
        switch (cmd) {
          case 'load_project_metadata':
            return metadata()
          case 'get_existing_banks':
            return [0, 1]
          case 'load_single_bank':
            return makeBank(args?.bankIndex ?? 0)
          case 'edit_pattern': {
            if (o.editFails) throw 'Bank A is no longer on the card'
            if (edits++ === 0 && o.firstEditDelayMs) {
              await new Promise((r) => setTimeout(r, o.firstEditDelayMs))
            }
            if (args.edit.kind === 'part') {
              parts[`${args.bankId}-${args.pattern}`] = args.edit.part
              w.__written.push(args.edit.part)
            }
            return null
          }
          case 'copy_pattern_data': {
            const late = o.copyFails === 'first' && copies++ === 0
            if (late) await new Promise((r) => setTimeout(r, 500))
            if (late || o.copyFails === true) throw 'Bank A is no longer on the card'
            const { level, track, steps } = args.what
            const source = `${args.bankId}${args.pattern + 1}`
            return level === 'steps'
              ? { level, steps: steps.map((step: number) => ({ step, stored: `${source} ${track}/${step}` })) }
              : { level, data: level === 'track' ? `${source} ${track}` : source }
          }
          case 'set_pattern_tempo_mode':
            tempoEnabled = args.enabled
            return null
          case 'write_history_state':
            return o.canUndo
              ? { can_undo: true, can_redo: false, undo_label: 'Set pattern 1 to Part 2', redo_label: null }
              : null
          case 'undo_write':
            w.__written.push('undo')
            return null
          case 'backup_project_files':
            return '1 file(s) backed up'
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
            return null
        }
      },
      transformCallback: () => {},
    }
    w.__TAURI__ = { invoke: w.__TAURI_INTERNALS__.invoke }
  }, opts)
}

async function openPatterns(page: Page, opts: MockOptions = {}) {
  await setupTauriMocks(page, opts)
  await page.goto('/#/project?path=/test/project&name=TestProject')
  const patternsTab = page.locator('.header-tab', { hasText: 'Patterns' })
  await expect(patternsTab).toBeVisible({ timeout: 10000 })
  await patternsTab.click()
  await expect(page.locator('.pattern-step').first()).toBeVisible({ timeout: 10000 })
}

const block = (page: Page) => page.locator('.pattern-settings-block[data-pattern="0"]')
/** The first card's header: its track's own settings */
const header = (page: Page) => page.locator('.pattern-header').first()
const partSelect = (page: Page) => block(page).getByLabel('Part', { exact: true })
const partText = (n: number) => new RegExp(`^Part ${n + 1}\\b`)
/** Picks a list's value: its box opens the picker window, a card there picks */
async function pick(page: Page, control: Locator, option: string | RegExp) {
  await control.click()
  await page.getByRole('dialog').getByRole('button', { name: option, exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
/** The window of a step's condition: picks one, and writes it */
async function applyCondition(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name: 'Condition' })
  await dialog.getByRole('radio', { name, exact: true }).click()
  await dialog.getByRole('button', { name: 'Apply' }).click()
  await expect(dialog).toHaveCount(0)
}
const pickPart = (page: Page, n: number) => pick(page, partSelect(page), partText(n))
const invokes = (page: Page) => page.evaluate(() => (window as any).__invokes as { cmd: string; args: any }[])
const clearInvokes = (page: Page) => page.evaluate(() => { (window as any).__invokes = [] })

async function enterEditMode(page: Page) {
  await page.locator('.mode-toggle').click()
  await expect(partSelect(page)).toBeVisible()
}

test.describe('Patterns tab - pattern settings', () => {
  test('View mode shows the settings as text, Edit mode as controls', async ({ page }) => {
    await openPatterns(page)

    // View: plain text, no control
    await expect(block(page)).toBeVisible()
    const part = block(page).locator('.pattern-part')
    await expect(part).toHaveText('→ Part 1')
    await expect(part).toHaveAttribute('title', 'This pattern uses Part 1: PART 1')
    await expect(block(page)).toContainText('NORMAL')
    await expect(block(page)).toContainText('120.0')
    await expect(block(page).locator('select, input')).toHaveCount(0)
    // T1 does not play free: its Trig quant does not apply
    const quant = header(page).locator('.track-setting').last()
    await expect(quant.locator('.setting-label')).toHaveText('Trig quant')
    await expect(quant.locator('.setting-na')).toHaveText('-')

    await enterEditMode(page)
    await expect(partSelect(page)).toHaveText('→ Part 1')
    await expect(block(page).getByLabel('Scale mode', { exact: true })).toHaveText('NORMAL')
    await expect(block(page).getByLabel('Length', { exact: true })).toHaveValue('16')
    await expect(block(page).getByLabel('Tempo', { exact: true })).toHaveValue('120.0')
    await expect(header(page).getByLabel('Plays free T1')).not.toBeChecked()
    await expect(header(page).getByLabel('Trig quant T1')).toHaveCount(0)
    await expect(quant.locator('.setting-na')).toHaveText('-')
  })

  // 1280: the track table below the pattern fields; 2200: beside them
  for (const width of [1280, 2200]) for (const perTrackFree of [false, true]) test(`switching between View and Edit mode moves nothing, ${width} px${perTrackFree ? ', PER TRACK, playing free' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openPatterns(page, { perTrackFree })
    // Every label and value box of the block, the tempo icon's box included, and of the first
    // card's header, as the page lays them out
    const layout = () => page.evaluate(() => {
      const block = document.querySelector('.pattern-settings-block[data-pattern="0"]') as HTMLElement
      const header = document.querySelector('.pattern-header') as HTMLElement
      const parts = [block, ...block.querySelectorAll('.pattern-part, .setting-label, .setting-value, .tempo-source'),
        header, ...header.querySelectorAll('.setting-label, .setting-value')]
      return parts.map((e) => {
        const r = e.getBoundingClientRect()
        return [r.left, r.top + window.scrollY, r.width, r.height].map((n) => Math.round(n * 10) / 10)
      })
    })
    const view = await layout()
    await enterEditMode(page)
    expect(view.length).toBeGreaterThan(20)
    expect(await layout()).toEqual(view)
  })

  test("a card header's values get a black box in Edit mode only", async ({ page }) => {
    await openPatterns(page, { perTrackFree: true })
    const backgrounds = () => header(page).locator('.setting-value').evaluateAll((es) => [...new Set(es.map((e) => getComputedStyle(e).backgroundColor))])
    expect(await backgrounds()).toEqual(['rgba(0, 0, 0, 0)'])
    await enterEditMode(page)
    expect(await backgrounds()).toEqual(['rgb(10, 10, 10)'])
  })

  test('YES, NO and a held INF read in the colour of the other values, an INF not held in grey', async ({ page }) => {
    const color = (text: string) => block(page).getByText(text, { exact: true }).evaluate((e) => getComputedStyle(e).color)
    const GREY = 'rgb(102, 102, 102)'
    // Chain on the project's setting, NORMAL: INF is disabled
    await openPatterns(page, { firstEditDelayMs: 1500 })
    const value = await color('NORMAL')
    expect(value).not.toBe(GREY)
    for (const edit of [false, true]) {
      if (edit) await enterEditMode(page)
      expect(await color('YES')).toBe(value)
      expect(await color('INF')).toBe(GREY)
    }
    // Its own chain value: NO, shown as soon as it is clicked
    await block(page).getByLabel('Use project chain').click({ force: true })
    expect(await color('NO')).toBe(value)
  })

  test('Plays free and 1-shot trk read in the colour of the other header values, YES or NO', async ({ page }) => {
    await openPatterns(page, { perTrackFree: true, firstEditDelayMs: 1500 })
    const colors = () => header(page).locator('.setting-toggle').evaluateAll((es) => es.map((e) => [e.textContent, getComputedStyle(e).color]))
    const value = await header(page).locator('.setting-value').first().evaluate((e) => getComputedStyle(e).color)
    const viewed = await colors()
    expect(viewed).toHaveLength(2)
    expect(viewed.map(([, color]) => color)).toEqual([value, value])
    await enterEditMode(page)
    expect(await colors()).toEqual(viewed)
    // The other word, shown as soon as it is clicked
    await header(page).getByLabel('1-shot trk').click({ force: true })
    const other = viewed.map(([text]) => text)
    other[1] = other[1] === 'YES' ? 'NO' : 'YES'
    expect(await colors()).toEqual(other.map((text) => [text, value]))
  })

  test('scrolling the page steps none of the fields that pass under the pointer', async ({ page }) => {
    await openPatterns(page)
    await page.locator('#patterns-track-select').selectOption({ index: 0 })
    await enterEditMode(page)
    await clearInvokes(page)
    const scroller = () => page.evaluate(() => window.scrollY || Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollTop)))
    const swing = page.locator('.pattern-card').nth(1).locator('.track-setting .setting-editable').first()
    await swing.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const box = (await swing.boundingBox())!
    // Over the steps of T2, in line with the field each next card brings up
    const at = [box.x + box.width / 2, box.y + box.height + 60] as const
    await page.mouse.move(...at)
    let crossed = 0
    const from = await scroller()
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, 20)
      await page.waitForTimeout(15)
      crossed += Number(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.setting-editable'), at))
    }
    expect(crossed).toBeGreaterThan(0)
    await expect.poll(async () => (await scroller()) - from).toBeGreaterThan(600)
    await page.waitForTimeout(700)
    expect((await invokes(page)).filter((c) => c.cmd === 'edit_pattern')).toEqual([])

    // The pointer goes to a field: the wheel is the field's again
    const last = page.locator('.pattern-card').nth(6).locator('.track-setting .setting-editable').first()
    await last.scrollIntoViewIfNeeded()
    await last.hover()
    await page.mouse.wheel(0, -100)
    await expect.poll(async () => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern').length).toBe(1)
  })

  test('INF held in PER TRACK reads in the colour of the other values, and in grey once switched off', async ({ page }) => {
    const inf = () => block(page).getByText('INF', { exact: true })
    await openPatterns(page, { perTrackFree: true, firstEditDelayMs: 1500 })
    const value = await block(page).getByText('PER TRACK', { exact: true }).evaluate((e) => getComputedStyle(e).color)
    await expect(inf()).toHaveCSS('color', value)
    await enterEditMode(page)
    await expect(inf()).toHaveCSS('color', value)
    await block(page).getByLabel('Master length INF').click({ force: true })
    await expect(inf()).toHaveCSS('color', 'rgb(102, 102, 102)', { timeout: 1000 })
  })

  test('the scale mode moves no field of the block, nor any badge the header had', async ({ page }) => {
    const other = await page.context().newPage()
    const places = async (p: Page, perTrackFree: boolean) => {
      await p.setViewportSize({ width: 1300, height: 830 })
      await openPatterns(p, { perTrackFree })
      const read = () => p.evaluate(() => {
        const at = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n)) }
        const all = (s: string) => [...document.querySelectorAll(s)]
        return {
          fields: all('.pattern-settings-block[data-pattern="0"] .setting-field').map(at),
          badges: all('.pattern-header')[0].querySelectorAll('.track-setting').length,
          first: [...all('.pattern-header')[0].querySelectorAll('.track-setting')].slice(0, 6).map(at),
        }
      })
      const view = await read()
      await enterEditMode(p)
      return { view, edit: await read() }
    }
    const [normal, perTrack] = [await places(page, false), await places(other, true)]
    for (const mode of ['view', 'edit'] as const) {
      expect([normal[mode].badges, perTrack[mode].badges]).toEqual([6, 8])
      expect(normal[mode].fields).toHaveLength(7)
      expect(perTrack[mode].fields, mode).toEqual(normal[mode].fields)
      expect(perTrack[mode].first, mode).toEqual(normal[mode].first)
    }
    await other.close()
  })

  test('the longest card header holds on one line in the default window', async ({ page }) => {
    // 1300 px, less a scrollbar. PER TRACK and playing free show every setting
    await page.setViewportSize({ width: 1280, height: 830 })
    await openPatterns(page, { perTrackFree: true })
    // The app takes the system's font: Arial's widths, wider than most, on every machine that runs this
    await page.addStyleTag({ content: ':root { font-family: "Liberation Sans", Arial !important }' })
    await page.locator('[id^=pattern-select]').first().selectOption('15')
    await expect(header(page).locator('.pattern-name')).toHaveText('Pattern 16')
    const middles = () => header(page).evaluate((h) => [...h.children].map((c) => {
      const r = c.getBoundingClientRect()
      return Math.round((r.top + r.bottom) / 2)
    }))
    for (const mode of ['View', 'Edit']) {
      if (mode === 'Edit') {
        await page.locator('.mode-toggle').click()
        await expect(header(page).getByLabel('Swing T1')).toBeVisible()
      }
      const y = await middles()
      expect(y, mode).toHaveLength(11)
      expect(Math.max(...y) - Math.min(...y), mode).toBeLessThan(5)
    }
  })

  test('the wheel and a drag step a value, written once when they rest', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await clearInvokes(page)

    const swing = header(page).getByLabel('Swing T1')
    await swing.hover()
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100)
    await expect(swing).toHaveValue('53')

    // A list: the app-wide stepping must not write each notch on its own
    await partSelect(page).hover()
    for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -100)
    await expect(partSelect(page)).toHaveText('→ Part 3')

    // Up 8 px is two steps
    const length = block(page).getByLabel('Length', { exact: true })
    const box = (await length.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 8, { steps: 4 })
    await page.mouse.up()
    await expect(length).toHaveValue('18')

    await expect.poll(async () => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern').map((c) => c.args.edit))
      .toEqual([{ kind: 'swing', track: 0, amount: 3 }, { kind: 'part', part: 2 }, { kind: 'length', steps: 18 }])
  })

  test('the Part picker draws the cross the device draws', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await partSelect(page).click()
    // Measured in one go: the window is still opening
    const [p1, p2, p3, p4] = await page.getByRole('dialog').locator('.picker-option').evaluateAll((es) => es
      .map((e) => ({ part: e.textContent!.slice(5, 6), r: e.getBoundingClientRect() }))
      .sort((a, b) => a.part.localeCompare(b.part))
      .map(({ r }) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })))
    // 1 on top, 4 left and 2 right on the middle line, 3 below, 1 and 3 in the middle column
    expect(p4.y).toBe(p2.y)
    expect(p1.y).toBeLessThan(p4.y)
    expect(p3.y).toBeGreaterThan(p4.y)
    expect(p4.x).toBeLessThan(p1.x)
    expect(p2.x).toBeGreaterThan(p1.x)
    expect(Math.abs(p1.x - p3.x)).toBeLessThan(1)
  })

  test("a track's settings are badges in its header, their values centred, the same in both modes", async ({ page }) => {
    await openPatterns(page, { perTrackFree: true })
    const badges = header(page).locator('.track-setting')
    await expect(badges.first()).toHaveCSS('background-color', 'rgba(255, 153, 102, 0.15)')
    await expect(badges.first()).toHaveCSS('border-radius', '4px')
    // Each value's box sits on its label's middle line, in View and Edit mode
    const offsets = () => badges.evaluateAll((es) => es.map((e) => {
      const mid = (r: DOMRect) => r.top + r.height / 2
      return Math.round(mid(e.querySelector('.setting-value')!.getBoundingClientRect()) - mid(e.querySelector('.setting-label')!.getBoundingClientRect()))
    }))
    expect(await offsets()).toEqual(Array(8).fill(0))
    await enterEditMode(page)
    expect(await offsets()).toEqual(Array(8).fill(0))
  })

  test('a short list opens a window as wide as its cards, Speed on one line', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    const dialog = page.getByRole('dialog')
    const tops = () => dialog.locator('.picker-option').evaluateAll((es) => [...new Set(es.map((e) => Math.round(e.getBoundingClientRect().top)))].length)
    await header(page).getByLabel('Start silent T1').click()
    expect((await dialog.boundingBox())!.width).toBeLessThan(450)
    expect(await tops()).toBe(1)
    await page.keyboard.press('Escape')
    await block(page).getByLabel('Speed', { exact: true }).click()
    await expect(dialog.locator('.picker-option')).toHaveCount(7)
    expect(await tops()).toBe(1)
  })

  test('Chain after: PLEN on its own, the steps 5 a line, no search box', async ({ page }) => {
    await openPatterns(page, { perTrackFree: true })
    await enterEditMode(page)
    await block(page).getByLabel('Chain after', { exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('Search')).toHaveCount(0)
    const rows = await dialog.locator('.picker-option').evaluateAll((es) => {
      const lines = new Map<number, string[]>()
      for (const e of es) {
        const top = Math.round(e.getBoundingClientRect().top)
        lines.set(top, [...(lines.get(top) ?? []), e.textContent!])
      }
      return [...lines.values()]
    })
    expect(rows).toEqual([['PLEN'], ['2/16', '3/16', '4/16', '6/16', '8/16'], ['12/16', '16/16', '24/16', '32/16', '48/16'], ['64/16', '96/16', '128/16', '192/16', '256/16']])
  })

  test('Scale mode, a list of two, switches at a click: no window, no caret', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await clearInvokes(page)
    const scale = block(page).getByLabel('Scale mode', { exact: true })
    await expect(scale).toHaveCSS('background-image', 'none')
    await expect(scale).toHaveAttribute('title', 'Click to switch to PER TRACK')
    await scale.click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(async () => (await invokes(page)).find((c) => c.cmd === 'edit_pattern')?.args)
      .toEqual({ path: '/test/project', bankId: 'A', pattern: 0, edit: { kind: 'scale_mode', per_track: true } })
  })

  test('changing Part writes edit_pattern, then reads the bank again', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await clearInvokes(page)

    await pickPart(page, 1)
    // The select follows what the bank holds once it is read again
    await expect(partSelect(page)).toHaveText('→ Part 2')

    const calls = await invokes(page)
    const edit = calls.findIndex((c) => c.cmd === 'edit_pattern')
    expect(calls[edit]).toEqual({
      cmd: 'edit_pattern',
      args: { path: '/test/project', bankId: 'A', pattern: 0, edit: { kind: 'part', part: 1 } },
    })
    const reload = calls.findIndex((c, i) => i > edit && c.cmd === 'load_single_bank')
    expect(reload).toBeGreaterThan(edit)
    expect(calls[reload].args).toMatchObject({ path: '/test/project', bankIndex: 0 })
  })

  test("with all patterns and tracks shown, an edit names its own card's pattern and track", async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await page.locator('#pattern-select-0').selectOption('-1')
    await page.locator('#patterns-track-select').selectOption({ label: 'All Audio Tracks' })
    const swing = page.locator('.pattern-header', { hasText: 'Pattern 2' }).getByLabel('Swing T3')
    await expect(swing).toHaveCount(1)
    await clearInvokes(page)

    const type = async (field: Locator, text: string) => {
      await field.fill(text)
      await field.press('Enter')
    }
    await type(swing, '62')
    await type(page.locator('.pattern-settings-block[data-pattern="2"]').getByLabel('Length', { exact: true }), '24')
    await page.locator('#patterns-track-select').selectOption({ label: 'All MIDI Tracks' })
    await type(page.locator('.pattern-header', { hasText: 'Pattern 1' }).first().getByLabel('Swing M1'), '55')

    await expect.poll(async () => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern').map((c) => c.args)).toEqual([
      { path: '/test/project', bankId: 'A', pattern: 1, edit: { kind: 'swing', track: 2, amount: 12 } },
      { path: '/test/project', bankId: 'A', pattern: 2, edit: { kind: 'length', steps: 24 } },
      { path: '/test/project', bankId: 'A', pattern: 0, edit: { kind: 'swing', track: 8, amount: 5 } },
    ])
  })

  test("the Pattern settings toggle hides the block and leaves the track's own settings", async ({ page }) => {
    await openPatterns(page)
    const toggle = page.locator('label.toggle-switch', { hasText: 'Pattern settings' })
    await expect(block(page)).toBeVisible()
    await toggle.click()
    await expect(page.locator('.pattern-settings-block')).toHaveCount(0)
    await expect(header(page).locator('.track-setting').first()).toContainText('Swing')
    await toggle.click()
    await expect(block(page)).toBeVisible()
  })

  test('the first edit to another bank backs it up once', async ({ page }) => {
    await openPatterns(page)
    // Entering Edit mode on bank A backs bank A up
    await enterEditMode(page)
    await page.locator('#patterns-bank-select').selectOption('1')
    await expect(page.locator('.bank-card-header h3')).toContainText('BANK B')
    await clearInvokes(page)

    await pickPart(page, 1)
    await expect(partSelect(page)).toHaveText('→ Part 2')
    await pickPart(page, 2)
    await expect(partSelect(page)).toHaveText('→ Part 3')

    const calls = await invokes(page)
    const backups = calls.filter((c) => c.cmd === 'backup_project_files')
    expect(backups).toEqual([{
      cmd: 'backup_project_files',
      args: { projectPath: '/test/project', files: ['bank02.work'], label: 'edit_mode' },
    }])
    const edits = calls.flatMap((c, i) => c.cmd === 'edit_pattern' ? [i] : [])
    expect(edits).toHaveLength(2)
    expect(edits.every((i) => i > calls.indexOf(backups[0]) && calls[i].args.bankId === 'B')).toBe(true)

    // Bank A was backed up on entering Edit mode: its edits back nothing up
    await page.locator('#patterns-bank-select').selectOption('0')
    await expect(page.locator('.bank-card-header h3')).toContainText('BANK A')
    await clearInvokes(page)
    await pickPart(page, 3)
    await expect(partSelect(page)).toHaveText('→ Part 4')
    const after = await invokes(page)
    expect(after.some((c) => c.cmd === 'edit_pattern' && c.args.bankId === 'A')).toBe(true)
    expect(after.filter((c) => c.cmd === 'backup_project_files')).toEqual([])
  })

  test('a refused write shows an error and the stored value', async ({ page }) => {
    await openPatterns(page, { editFails: true })
    await enterEditMode(page)

    await pickPart(page, 1)
    await expect(page.locator('.save-status-indicator.error')).toBeVisible()
    await expect(page.locator('.save-status-indicator.error')).toContainText('no longer on the card')
    await expect(partSelect(page)).toHaveText('→ Part 1')

    // A typed value the backend refuses gives way to what the file holds
    const length = block(page).getByLabel('Length', { exact: true })
    await length.fill('24')
    await length.press('Enter')
    await expect.poll(async () =>
      (await invokes(page)).filter((c) => c.cmd === 'edit_pattern' && c.args.edit.kind === 'length').length,
    ).toBe(1)
    await expect(length).toHaveValue('16')
  })

  test('two quick edits reach the backend in order', async ({ page }) => {
    await openPatterns(page, { firstEditDelayMs: 300 })
    await enterEditMode(page)

    await pickPart(page, 1)
    await pickPart(page, 2)

    await expect.poll(() => page.evaluate(() => (window as any).__written)).toEqual([1, 2])
    // The file ends on Part 3
    await expect(partSelect(page)).toHaveText('→ Part 3')
  })

  test('Undo pressed while a write is queued waits for it', async ({ page }) => {
    await openPatterns(page, { firstEditDelayMs: 300, canUndo: true })
    await enterEditMode(page)
    const undo = page.locator('.write-history-controls').getByRole('button', { name: 'Undo' })
    await expect(undo).toBeEnabled()

    await pickPart(page, 1)
    await undo.click()

    // The edit lands first, then the undo takes it back
    await expect.poll(() => page.evaluate(() => (window as any).__written)).toEqual([1, 'undo'])
  })

  test('the tempo icon switches the project tempo mode in Edit mode', async ({ page }) => {
    await openPatterns(page)
    const tempoMode = block(page).getByRole('button', { name: 'Tempo mode' })

    // PROJECT tempo mode: in View mode the icon is no button
    await expect(tempoMode).toHaveCount(0)
    await expect(block(page).locator('.tempo-source-box')).toHaveAttribute('title', /^Project tempo in use\n/)
    await expect(block(page).locator('.tempo-source')).toHaveClass(/fa-globe/)
    await expect(block(page).locator('.setting-field', { has: page.locator('.tempo-source') }))
      .toHaveAttribute('title', 'Project tempo in use')

    await enterEditMode(page)
    await clearInvokes(page)
    await expect(tempoMode).toHaveAttribute('title', /\nClick to switch the whole project to pattern tempos$/)
    await tempoMode.click()

    await expect(block(page).locator('.tempo-source')).toHaveClass(/fa-circle-nodes/)
    await expect(block(page).locator('.setting-field', { has: page.locator('.tempo-source') }))
      .toHaveAttribute('title', 'Pattern tempo in use')
    expect(await invokes(page)).toContainEqual({
      cmd: 'set_pattern_tempo_mode',
      args: { path: '/test/project', enabled: true },
    })

    await expect(tempoMode).toHaveAttribute('title', /^Pattern tempo in use\n.*\nClick to switch the whole project to the project tempo$/)

    await page.locator('.mode-toggle').click()
    await expect(tempoMode).toHaveCount(0)
    await expect(block(page).locator('.tempo-source')).toHaveClass(/fa-circle-nodes/)
  })
})

test.describe('Patterns tab - pattern settings, value text', () => {
  // Two device pixels a CSS pixel, so a text half a pixel off shows
  test.use({ deviceScaleFactor: 2 })

  /** How far each value's text sits from its box's middle, in device pixels: its ink, read off a screenshot */
  async function textOffsets(page: Page) {
    const boxes = page.locator('.pattern-settings-block .setting-value, .pattern-header .setting-value')
      // A dash sits low by design and the tempo icon is no text
      .and(page.locator(':not(.setting-na):not(.tempo-source-box):not(:disabled)'))
    const out: number[] = []
    for (const box of await boxes.all()) {
      const b = (await box.boundingBox())!
      const top = Math.floor(b.y)
      const png = await page.screenshot({ clip: { x: b.x, y: top, width: b.width, height: Math.ceil(b.y + b.height) - top } })
      // Clear of the border, and of a list's caret on the right
      const right = await box.evaluate((e) => (e.classList.contains('setting-select') ? 44 : 6))
      const [first, last] = await page.evaluate(async ([src, right]) => {
        const img = new Image()
        img.src = `data:image/png;base64,${src}`
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width
        c.height = img.height
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        const { data } = g.getImageData(0, 0, c.width, c.height)
        const rows: number[] = []
        for (let y = 4; y < c.height - 4; y++) for (let x = 6; x < c.width - right; x++) {
          const i = (y * c.width + x) * 4
          if (Math.max(data[i], data[i + 1], data[i + 2]) > 90) { rows.push(y); break }
        }
        return [rows[0], rows[rows.length - 1]]
      }, [png.toString('base64'), right] as const)
      out.push(Math.abs((first + last + 1) / 2 - ((b.y - top) * 2 + b.height)))
    }
    return out
  }

  test('every value sits in the middle of its box, in View and Edit mode', async ({ page }) => {
    await openPatterns(page, { perTrackFree: true })
    const view = await textOffsets(page)
    expect(view.length).toBeGreaterThan(12)
    expect(view.every((o) => o <= 1.5), `View: ${view.join(' ')}`).toBe(true)
    await enterEditMode(page)
    // The palette floats over the last badge, and this reads the screen
    await page.addStyleTag({ content: '.trig-brush-palette { visibility: hidden }' })
    const edit = await textOffsets(page)
    expect(edit.every((o) => o <= 1.5), `Edit: ${edit.join(' ')}`).toBe(true)
  })
})

test.describe('Patterns tab - trig brushes', () => {
  const palette = (page: Page) => page.getByRole('toolbar', { name: 'Trig brushes' })

  test('the brush palette shows in Edit mode only, with Select first', async ({ page }) => {
    await openPatterns(page)
    await expect(palette(page)).toHaveCount(0)
    await enterEditMode(page)
    await expect(palette(page)).toBeVisible()
    await expect(palette(page).getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true')
    await expect(palette(page).getByRole('button', { name: 'Lock' })).toBeEnabled()
    await page.locator('.mode-toggle').click()
    await expect(palette(page)).toHaveCount(0)
  })

  const boxOf = async (l: Locator) => (await l.boundingBox())!
  /** Drags the palette by its handle, `x` and `y` px away */
  const movePalette = async (page: Page, x: number, y: number) => {
    const h = await boxOf(page.locator('.trig-brush-handle'))
    const [fromX, fromY] = [h.x + h.width / 2, h.y + h.height / 2]
    await page.mouse.move(fromX, fromY)
    await page.mouse.down()
    await page.mouse.move(fromX + x / 2, fromY + y / 2)
    await page.mouse.move(fromX + x, fromY + y)
    await page.mouse.up()
  }

  test('the brushes float in a column at the right, over cards that keep their width', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 830 })
    await openPatterns(page)
    const viewed = await boxOf(page.locator('.pattern-card').first())
    await enterEditMode(page)
    expect((await boxOf(page.locator('.pattern-card').first())).width).toBe(viewed.width)
    // The handle's icon and name sit in its middle
    const handle = page.locator('.trig-brush-handle')
    await expect(handle).toHaveText('BRUSHES')
    const [left, right] = await handle.evaluate((e) => {
      const r = document.createRange()
      r.selectNodeContents(e)
      const [inner, outer] = [r.getBoundingClientRect(), e.getBoundingClientRect()]
      return [inner.left - outer.left, outer.right - inner.right]
    })
    expect(Math.abs(left - right)).toBeLessThan(2)
    const names = ['Select', 'Trig', 'Lock', 'Trigless', 'One-shot', 'Swing', 'Slide', 'Rec', 'Rec 1-shot', 'Clear']
    const brushes = await Promise.all(names.map((name) => boxOf(palette(page).getByRole('button', { name, exact: true }))))
    brushes.forEach((b, i) => {
      expect(b.x, names[i]).toBe(brushes[0].x)
      if (i > 0) expect(b.y, names[i]).toBeGreaterThanOrEqual(brushes[i - 1].y + brushes[i - 1].height)
    })
    // The colours of the Show filter
    const color = (l: Locator) => l.evaluate((e) => getComputedStyle(e).color)
    expect(await color(palette(page).getByRole('button', { name: 'Rec 1-shot' }).locator('.trig-brush-icon span')))
      .toBe(await color(page.locator('.indicator-filters .indicator-recorder-oneshot')))
  })

  test('its first place is over the last steps, just above the grid, in any window', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    for (const [width, height] of [[1300, 830], [1440, 900], [1920, 1040]]) {
      await page.setViewportSize({ width, height })
      const [over, pane, head, grid] = [
        await boxOf(palette(page)), await boxOf(card(page)), await boxOf(header(page)), await boxOf(card(page).locator('.pattern-grid-section')),
      ]
      // 10 px inside the pane, below the track's settings
      expect(Math.abs(pane.x + pane.width - 10 - (over.x + over.width)), `${width} px`).toBeLessThanOrEqual(1)
      expect(over.y, `${width} px`).toBeGreaterThan(head.y + head.height)
      expect(over.y, `${width} px`).toBeLessThan(grid.y)
      expect(over.y + over.height, `${width} px`).toBeLessThanOrEqual(height - 60)
    }
  })

  test('at its first place Add P-Lock can be clicked at any height, and the menu button from 768 px on', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true })
    await page.addStyleTag({ content: 'body, button { font-family: "Liberation Sans", Arial, sans-serif !important }' })
    await enterEditMode(page)
    await card(page).locator('.pattern-step:not(.rec-step)').nth(0).click()
    // Playwright clicks the middle, and waits for it to be in the clear
    const click = (name: string | RegExp) => card(page).getByRole('button', { name }).click({ timeout: 2000 })
    for (const height of [600, 660, 720, 768, 800, 830, 900]) {
      await page.setViewportSize({ width: 1280, height })
      await click('Add P-Lock')
      await expect(page.getByRole('dialog'), `${height} px`).toBeVisible()
      await page.keyboard.press('Escape')
      // Lower, the palette goes up over it: a right-click on the card opens the same menu
      if (height < 768) continue
      await click(/^Copy, paste and clear/)
      await expect(page.getByRole('menu'), `${height} px`).toBeVisible()
      await page.keyboard.press('Escape')
    }
  })

  test('the palette leaves Chain after in full view from 1280 px on', async ({ page }) => {
    await openPatterns(page, { perTrackFree: true })
    // The system font changes the widths, and is not the same on every machine
    await page.addStyleTag({ content: 'body, button { font-family: "Liberation Sans", Arial, sans-serif !important }' })
    await enterEditMode(page)
    for (const width of [1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 })
      const [chain, over] = [await boxOf(page.getByRole('button', { name: 'Chain after' })), await boxOf(palette(page))]
      expect(chain.y + chain.height, `${width} px`).toBeLessThan(over.y)
    }
  })

  test('its handle moves the palette, which keeps its place', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 900 })
    await openPatterns(page)
    await enterEditMode(page)
    const cards = page.locator('.pattern-card').first()
    const [first, card] = [await boxOf(palette(page)), await boxOf(cards)]
    await clearInvokes(page)

    await movePalette(page, -500, 60)
    const moved = await boxOf(palette(page))
    expect(Math.abs(moved.x - (first.x - 500))).toBeLessThanOrEqual(1)
    expect(Math.abs(moved.y - (first.y + 60))).toBeLessThanOrEqual(1)
    expect(await boxOf(cards)).toEqual(card)
    // The steps under the drag took nothing of it
    await expect(page.locator('.pattern-step.selected')).toHaveCount(0)
    expect((await invokes(page)).filter((c) => c.cmd === 'edit_pattern')).toEqual([])

    // Kept through View mode, and for the next launch
    await page.keyboard.press('e')
    await expect(palette(page)).toHaveCount(0)
    await page.keyboard.press('e')
    expect(await boxOf(palette(page))).toEqual(moved)
    await page.reload()
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    expect(await boxOf(palette(page))).toEqual(moved)

    // Never out of the window, whatever the drag
    await movePalette(page, -2000, -2000)
    const corner = await boxOf(palette(page))
    expect([corner.x, corner.y]).toEqual([8, 8])
    await movePalette(page, 3000, 100)
    expect((await boxOf(palette(page))).x).toBeCloseTo(1300 - 8 - first.width, 0)
  })

  // 640 x 400: about what 200% UI zoom leaves of the default window
  test('the palette fits a small window, clear of the scroll-to-top button', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 })
    await openPatterns(page)
    await enterEditMode(page)
    const box = await boxOf(palette(page))
    expect(box.y).toBeGreaterThanOrEqual(8)
    // The button: 36 px, 16 px above the bottom
    expect(box.y + box.height).toBeLessThanOrEqual(400 - 52)
    await palette(page).getByRole('button', { name: 'Clear' }).click()
    await expect(palette(page).getByRole('button', { name: 'Clear' })).toHaveAttribute('aria-pressed', 'true')
    expect(await boxOf(page.locator('.trig-brush-handle'))).toMatchObject({ y: expect.closeTo(box.y + 1, 0) })
  })

  test('with Select, a click in Edit mode selects the step and writes nothing', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await clearInvokes(page)
    await page.locator('.track-grid .pattern-step:not(.rec-step)').nth(2).click()
    await expect(page.locator('.parameter-details-panel:not(.rec-details) .parameter-panel-header h4').first()).toHaveText('Step 3 details')
    expect((await invokes(page)).filter((c) => c.cmd === 'edit_pattern')).toEqual([])
  })

  const card = (page: Page, n = 0) => page.locator('.pattern-card').nth(n)
  const stepCell = (page: Page, step: number, n = 0) => card(page, n).locator('.pattern-step:not(.rec-step)').nth(step)
  const recCell = (page: Page, step: number) => card(page).locator('.rec-step').nth(step)
  const brushButton = (page: Page, name: string) => palette(page).getByRole('button', { name, exact: true })
  const edits = async (page: Page) => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern')
  const trigEdit = (e: Record<string, unknown>) => ({ kind: 'trigs', track: 0, steps: [0], brush: 'trig', place: true, ...e })

  /** Click with a brush and expect one edit_pattern; then wait for the bank reload that ends the write */
  async function paint(page: Page, cell: ReturnType<Page['locator']>, edit: Record<string, unknown>, pattern = 0, clear = true) {
    if (clear) await clearInvokes(page)
    await cell.click()
    await expect.poll(async () => (await edits(page)).map((c) => c.args))
      .toEqual([{ path: '/test/project', bankId: 'A', pattern, edit }])
    await expect.poll(async () => (await invokes(page)).some((c) => c.cmd === 'load_single_bank')).toBe(true)
  }

  test('each brush sends the edit for the clicked step', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    const cases: [string, ReturnType<Page['locator']>, Record<string, unknown>][] = [
      ['Trig', stepCell(page, 0), { place: false }],
      ['Trig', stepCell(page, 2), { steps: [2] }],
      ['Lock', stepCell(page, 0), { brush: 'lock' }],
      ['Trigless', stepCell(page, 2), { brush: 'trigless', steps: [2] }],
      ['One-shot', stepCell(page, 2), { brush: 'oneshot', steps: [2] }],
      ['Swing', stepCell(page, 2), { brush: 'swing', steps: [2] }],
      ['Slide', stepCell(page, 2), { brush: 'slide', steps: [2] }],
      ['Clear', stepCell(page, 0), { brush: 'erase', place: false }],
      ['Rec', recCell(page, 2), { brush: 'rec', steps: [2] }],
    ]
    for (const [name, cell, e] of cases) {
      await brushButton(page, name).click()
      await paint(page, cell, trigEdit(e))
    }
    await brushButton(page, 'Rec 1-shot').click()
    await paint(page, recCell(page, 4), trigEdit({ brush: 'rec_oneshot', steps: [4] }))
  })

  test('the Select brush drags a selection', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await clearInvokes(page)
    await stepCell(page, 0).hover()
    await page.mouse.down()
    for (const s of [1, 2, 3]) await stepCell(page, s).hover()
    await page.mouse.up()
    await expect(card(page).locator('.parameter-details-panel:not(.rec-details) h4')).toHaveText(/^Steps 1-4 \(\d with a trig\)$/)
    await expect(card(page).locator('.pattern-step:not(.rec-step).selected')).toHaveCount(4)
    expect(await edits(page)).toEqual([])
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
  })

  test('a Select drag right after a Shift-click still selects', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await stepCell(page, 0).click()
    await stepCell(page, 2).click({ modifiers: ['Shift'] })
    // Starts on a step the Shift-click selected
    await stepCell(page, 1).hover()
    await page.mouse.down()
    for (const s of [2, 3, 4]) await stepCell(page, s).hover()
    await page.mouse.up()
    await expect(card(page).locator('.parameter-details-panel:not(.rec-details) h4')).toHaveText(/^Steps 2-5 /)
  })

  test('a drag sends one edit', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    await clearInvokes(page)
    await stepCell(page, 2).hover()
    await page.mouse.down()
    for (const s of [3, 4, 5]) await stepCell(page, s).hover()
    await expect(stepCell(page, 5)).toHaveAttribute('data-painted', 'place')
    await page.mouse.up()
    await expect.poll(async () => (await edits(page)).map((c) => c.args.edit))
      .toEqual([trigEdit({ steps: [2, 3, 4, 5] })])
  })

  test('brushes a MIDI track has not do nothing there', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await brushButton(page, 'One-shot').click()
    await expect(stepCell(page, 2)).toHaveAttribute('data-brush', 'none')
    await clearInvokes(page)
    await stepCell(page, 2).click()
    // Writes land in order: a One-shot edit would come first
    await brushButton(page, 'Trig').click()
    await paint(page, stepCell(page, 2), trigEdit({ track: 8, steps: [2] }), 0, false)
  })

  test('with all patterns shown, a click edits its own card', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await page.locator('#pattern-select-0').selectOption('-1')
    await expect(card(page, 1)).toBeVisible()
    await brushButton(page, 'Trig').click()
    await paint(page, stepCell(page, 2, 1), trigEdit({ steps: [2] }), 1)
  })

  test('Esc puts the brush down and stays on the project', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Lock').click()
    await page.keyboard.press('Escape')
    await expect(brushButton(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.track-grid').first()).toBeVisible()
  })

  test("either cell of a step takes the press; the brush's own cell shows it", async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Rec').click()
    await stepCell(page, 2).hover()
    await expect(stepCell(page, 2)).not.toHaveAttribute('data-brush', /./)
    await expect(recCell(page, 2)).toHaveAttribute('data-hover', '')
    await paint(page, stepCell(page, 2), trigEdit({ brush: 'rec', steps: [2] }))
    await page.mouse.move(0, 0)
    await expect(recCell(page, 2)).not.toHaveAttribute('data-hover', /.*/)
    await brushButton(page, 'Trig').click()
    await recCell(page, 3).hover()
    await expect(stepCell(page, 3).locator('.brush-preview')).toBeVisible()
    await paint(page, recCell(page, 3), trigEdit({ brush: 'trig', steps: [3] }))
  })

  test('a preview takes the place of the trig it replaces, beside a trig it joins', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Lock').click()
    await stepCell(page, 0).hover()
    await expect(stepCell(page, 0)).toHaveAttribute('data-brush', 'place')
    await expect(stepCell(page, 0).locator('.brush-preview')).toBeVisible()
    await expect(stepCell(page, 0).locator('.indicator-trigger')).toBeHidden()
    await brushButton(page, 'Slide').click()
    await stepCell(page, 0).hover()
    await expect(stepCell(page, 0)).toHaveAttribute('data-brush', 'place')
    const preview = (await stepCell(page, 0).locator('.brush-preview').boundingBox())!
    const trig = (await stepCell(page, 0).locator('.indicator-trigger').boundingBox())!
    expect(preview.x >= trig.x + trig.width || trig.x >= preview.x + preview.width).toBe(true)
  })

  /** What a cell looks like: its border, its tint, its own opacity and its frame */
  const look = async (cell: Locator) => {
    const { shadow, ...rest } = await cell.evaluate((e) => {
      const s = getComputedStyle(e)
      return { border: s.borderTopColor, tint: s.backgroundColor, opacity: s.opacity, shadow: s.boxShadow }
    })
    return { ...rest, frame: [RED, ORANGE].find((color) => shadow.includes(color)) ?? 'none' }
  }
  const opacity = (mark: Locator) => mark.evaluate((e) => getComputedStyle(e).opacity)
  const ORANGE = 'rgb(255, 102, 0)'
  const RED = 'rgb(244, 67, 54)'

  test('a brush under the pointer shows the step as the click would leave it, on a cell lit with its other one', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    for (const cell of [stepCell(page, 2), recCell(page, 2)]) {
      await cell.hover()
      await expect.poll(() => look(stepCell(page, 2))).toEqual({ border: ORANGE, tint: 'rgb(26, 26, 26)', opacity: '1', frame: 'none' })
      await expect.poll(() => look(recCell(page, 2))).toEqual({ border: RED, tint: 'rgb(26, 26, 26)', opacity: '1', frame: 'none' })
      expect(await opacity(stepCell(page, 2).locator('.brush-preview'))).toBe('0.5')
      await page.mouse.move(0, 0)
    }
    // A Rec brush: the R it places
    await palette(page).getByRole('button', { name: 'Rec 1-shot' }).click()
    await stepCell(page, 2).hover()
    await expect(recCell(page, 2).locator('.brush-preview .indicator-recorder-oneshot')).toBeVisible()
    await expect(recCell(page, 2).locator('.brush-preview')).toHaveText('R')
    await expect.poll(() => look(recCell(page, 2))).toEqual({ border: RED, tint: 'rgb(26, 26, 26)', opacity: '1', frame: 'none' })
    await expect.poll(() => look(stepCell(page, 2))).toEqual({ border: ORANGE, tint: 'rgb(26, 26, 26)', opacity: '1', frame: 'none' })
    // Slide places no trig: the step takes no trig's tint
    await brushButton(page, 'Slide').click()
    await stepCell(page, 2).hover()
    await expect(stepCell(page, 2).locator('.brush-preview')).toBeVisible()
    await expect.poll(async () => (await look(stepCell(page, 2))).tint).toBe('rgb(26, 26, 26)')
  })

  test('Rec 1-shot makes a recorder trig one-shot in place, with the sources it had', async ({ page }) => {
    // Narrow: the sources take a second line, which makes the row of recorder trigs taller
    await page.setViewportSize({ width: 900, height: 800 })
    await openPatterns(page, { recTrigs: { 2: ['INCD', 'SRC3'] } })
    await enterEditMode(page)
    await clearInvokes(page)
    const rec = recCell(page, 2)
    const top = async () => (await stepCell(page, 8).boundingBox())!.y
    const before = await top()

    await brushButton(page, 'Rec').click()
    await rec.hover()
    await expect(rec).toHaveAttribute('data-brush', 'remove')
    await brushButton(page, 'Rec 1-shot').click()
    await rec.hover()
    await expect(rec.locator('.rec-mark:visible')).toHaveText(['RINCD SRC3'])
    await expect(rec.locator('.indicator-recorder-oneshot')).toBeVisible()
    expect(await top()).toBe(before)
    await paint(page, rec, trigEdit({ brush: 'rec_oneshot', steps: [2] }))
  })

  test('only what a click would take away fades', async ({ page }) => {
    await openPatterns(page, { fullStep: true })
    await enterEditMode(page)
    const marks = async () => {
      const at = (cell: Locator, name: string) => opacity(cell.locator(`.step-indicators .indicator-${name}`).first())
      const out: Record<string, string> = { rec: await opacity(recCell(page, 5).locator('.rec-mark')) }
      for (const name of ['trigger', 'plock-count', 'condition', 'slide', 'repeats', 'swing']) out[name] = await at(stepCell(page, 5), name)
      return out
    }
    const all = { rec: '1', trigger: '1', 'plock-count': '1', condition: '1', slide: '1', repeats: '1', swing: '1' }
    const gone = '0.25'
    const cases: [string, Record<string, string>][] = [
      ['Trig', { trigger: gone, 'plock-count': gone, condition: gone }],
      ['Slide', { slide: gone }],
      ['Swing', { swing: gone }],
      ['Rec', { rec: gone }],
      ['Clear', { rec: gone, trigger: gone, 'plock-count': gone, condition: gone, slide: gone }],
    ]
    for (const [name, faded] of cases) {
      await brushButton(page, name).click()
      await stepCell(page, 5).hover()
      await expect.poll(marks, name).toEqual({ ...all, ...faded })
    }
  })

  test('a step clicked with a brush keeps its frame, and shows what it holds until the pointer leaves', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    await paint(page, stepCell(page, 0), trigEdit({ place: false }))
    // The write has landed under the pointer (the mocked card still holds the trig): no word of the next click yet
    await expect(stepCell(page, 0)).toHaveAttribute('data-brush', 'remove')
    const frames = { step: ORANGE, rec: RED }
    await expect.poll(() => look(stepCell(page, 0))).toEqual({ border: ORANGE, tint: 'rgb(26, 26, 26)', opacity: '1', frame: frames.step })
    await expect.poll(() => look(recCell(page, 0))).toEqual({ border: RED, tint: 'rgb(26, 26, 26)', opacity: '1', frame: frames.rec })
    expect(await opacity(stepCell(page, 0).locator('.trig-mark'))).toBe('1')
    // The step's other cell is the same step
    await recCell(page, 0).hover()
    expect(await opacity(stepCell(page, 0).locator('.trig-mark'))).toBe('1')
    // Back on it, the next click shows, and the frame stays
    await stepCell(page, 3).hover()
    await stepCell(page, 0).hover()
    await expect.poll(() => opacity(stepCell(page, 0).locator('.trig-mark'))).toBe('0.25')
    expect((await look(stepCell(page, 0))).frame).toBe(frames.step)
  })

  test('a trig just removed leaves the selected step its orange border', async ({ page }) => {
    await openPatterns(page, { firstEditDelayMs: 3000 })
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    await stepCell(page, 0).click()
    await page.mouse.move(0, 0)
    await expect(stepCell(page, 0)).toHaveAttribute('data-pending', 'remove')
    await expect.poll(() => look(stepCell(page, 0))).toEqual({ border: ORANGE, tint: 'rgb(10, 10, 10)', opacity: '1', frame: ORANGE })
    await expect(stepCell(page, 0)).toHaveAttribute('data-pending', 'remove')
  })

  test('the step under the pointer previews what the brush does', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Lock').click()
    await stepCell(page, 2).hover()
    await expect(stepCell(page, 2).locator('.brush-preview')).toBeVisible()
    await brushButton(page, 'Trig').click()
    await stepCell(page, 0).hover()
    await expect(stepCell(page, 0)).toHaveAttribute('data-brush', 'remove')
    await expect(stepCell(page, 0).locator('.brush-preview')).toHaveCount(0)
  })

  test('with the Swing brush, silent swing trigs show dimmed and the Swing chip reaches them', async ({ page }) => {
    await openPatterns(page, { swingTrigs: true })
    // The cells' own glyphs; a place cell also holds the brush's glyph as its hover preview
    const swings = page.locator('.track-grid .step-indicators > .indicator-swing')
    await expect(stepCell(page, 1)).toBeVisible()
    await expect(swings).toHaveCount(0)
    await enterEditMode(page)
    await brushButton(page, 'Swing').click()
    await expect(page.locator('.track-grid .step-indicators > .indicator-swing.dim').first()).toBeVisible()
    const chip = page.locator('.indicator-filter-chip', { hasText: 'Swing' })
    await expect(chip).toBeEnabled()
    await chip.click()
    await expect(swings).toHaveCount(0)
    await expect(brushButton(page, 'Swing')).toHaveClass(/filtered/)
  })

  test('a Rec brush shows the rec row that Hide empty hid', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await page.locator('label.toggle-switch', { hasText: 'Hide empty' }).click()
    await expect(card(page).locator('.rec-step')).toHaveCount(0)
    await brushButton(page, 'Rec').click()
    await expect(card(page).locator('.rec-step').first()).toBeVisible()
  })

  test('leaving Edit mode at the bottom of the page moves nothing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 })
    await openPatterns(page)
    await enterEditMode(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const top = () => card(page).evaluate((e) => e.getBoundingClientRect().top)
    const before = await top()
    // E, as the toggle is at the top of the page
    await page.keyboard.press('e')
    await expect(palette(page)).toHaveCount(0)
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1)
  })

  test('a click on another step while a write lands is not lost', async ({ page }) => {
    await openPatterns(page, { firstEditDelayMs: 600 })
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    await clearInvokes(page)
    await stepCell(page, 2).click()
    await stepCell(page, 4).click()
    await expect.poll(async () => (await edits(page)).map((c) => c.args.edit.steps)).toEqual([[2], [4]])
  })

  test('a fast drag paints the steps it jumps over', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Trig').click()
    await clearInvokes(page)
    await stepCell(page, 2).hover()
    await page.mouse.down()
    const box = (await stepCell(page, 9).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 1 })
    await expect(stepCell(page, 9)).toHaveAttribute('data-painted', 'place')
    await page.mouse.up()
    await expect.poll(async () => (await edits(page)).map((c) => c.args.edit.steps)).toEqual([[2, 3, 4, 5, 6, 7, 8, 9]])
  })

  test('Esc puts the brush down first, then deselects the step', async ({ page }) => {
    await openPatterns(page)
    await enterEditMode(page)
    await brushButton(page, 'Lock').click()
    await stepCell(page, 2).click()
    const details = page.locator('.parameter-details-panel:not(.rec-details) .parameter-panel-header h4').first()
    await expect(details).toHaveText('Step 3 details')
    await page.keyboard.press('Escape')
    await expect(brushButton(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toHaveText('Step 3 details')
    await page.keyboard.press('Escape')
    await expect(details).toHaveCount(0)
    await expect(page.locator('.track-grid').first()).toBeVisible()
  })
})

test.describe('Patterns tab - step editing', () => {
  const card = (page: Page) => page.locator('.pattern-card').first()
  const stepCell = (page: Page, step: number) => card(page).locator('.pattern-step:not(.rec-step)').nth(step)
  const panel = (page: Page) => card(page).locator('.parameter-details-panel:not(.rec-details)')
  const edits = async (page: Page) => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern').map((c) => c.args.edit)

  async function openEditor(page: Page, opts: MockOptions = {}) {
    await openPatterns(page, { lockedSteps: true, ...opts })
    await enterEditMode(page)
    await clearInvokes(page)
  }

  test('a step with no trig says so and shows no control, in both modes', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true, recTrigs: { 9: ['INAB'] } })
    const content = panel(page).locator('.parameter-panel-content')
    for (const edit of [false, true]) {
      if (edit) await enterEditMode(page)
      await stepCell(page, 2).click()
      await expect(content).toHaveText('No trig on this step')
      await expect(content.locator('select, input, button, svg')).toHaveCount(0)
      await stepCell(page, 4).click({ modifiers: ['ControlOrMeta'] })
      await expect(content).toHaveText('No trigs on these steps')
      await stepCell(page, 0).click()
      await expect(content).not.toContainText('No trig')
    }
    // A recorder trig the Trigs view leaves out
    await page.locator('.tri-toggle-option', { hasText: 'Track' }).click()
    await stepCell(page, 9).click()
    await expect(content).toHaveText('Only a recorder trig on this step')
  })

  test('a click on a MIDI note opens the notes window, a drag still changes it', async ({ page }) => {
    await openEditor(page, { ownNotes: true })
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    const note = panel(page).getByRole('slider', { name: 'NOTE', exact: true })
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const slider = (name: string) => dialog.getByRole('slider', { name })
    await expect(note).toHaveText('C5')

    // A chord: NOTE from the keyboard, NOT2 with the mouse, NOT3 switched to 0; NOT4 is left alone
    await note.click()
    await dialog.getByRole('button', { name: 'Outline' }).click()
    await expect(slider('NOTE')).toBeFocused()
    await dialog.locator('.notes-key[data-note="C4"]').click()
    await expect(slider('NOTE')).toHaveValue('60')
    // Where G4 is: the thumb, 22 px wide, travels from one end to the other
    const row = (await slider('NOT2').boundingBox())!
    await page.mouse.click(row.x + 11 + (row.width - 22) * (67 / 127), row.y + row.height / 2)
    await expect(slider('NOT2')).toHaveValue('67')
    await expect(slider('NOT2')).toHaveAttribute('aria-valuetext', 'G4 +7')
    // The switch itself is drawn over its checkbox
    await dialog.locator('.notes-row', { hasText: 'NOT3' }).locator('.toggle-slider').click()
    await expect(dialog.getByRole('checkbox', { name: 'NOT3' })).not.toBeChecked()
    expect(await edits(page)).toEqual([])
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect(dialog).toHaveCount(0)
    // The mocked part plays a NOT3 of its own: a lock at 0 silences it
    await expect.poll(() => edits(page)).toEqual([{ kind: 'notes', track: 8, steps: [0], locks: [[0, 60], [3, 71], [4, 64]] }])

    // Escape leaves the window and the project page as they were
    await expect(note).toHaveText('C5')
    await clearInvokes(page)
    await note.click()
    await page.keyboard.press('ArrowUp')
    await expect(slider('NOTE')).toHaveValue('73')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(note).toHaveText('C5')
    expect(await edits(page)).toEqual([])

    const box = (await note.boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y - 10, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await edits(page)).length).toBe(1)
    // Alone: the backend leaves the other notes at their pitch
    expect((await edits(page))[0]).toMatchObject({ kind: 'note', track: 8, steps: [0] })
    expect((await edits(page))[0].value).toBeGreaterThan(72)
    await expect(dialog).toHaveCount(0)
  })

  test('× on NOTE gives the track its note back, the extra notes left to their pitch', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    const note = panel(page).getByRole('group', { name: 'NOTE' })
    await note.hover()
    await note.getByRole('button', { name: 'Remove NOTE lock' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'note', track: 8, steps: [0], value: null }])
  })

  test("a note trig shows the track's own extra notes with its NOTE", async ({ page }) => {
    await openPatterns(page, { lockedSteps: true, ownNotes: true })
    await page.locator('#patterns-track-select').selectOption('8')
    await expect(stepCell(page, 0)).toHaveAttribute('title', /\nNotes: C5, D#3, E3, F3$/)
    await expect(stepCell(page, 0).locator('.indicator-note')).toHaveText(['C5', 'D#3', 'E3', 'F3'])
    await expect(stepCell(page, 1)).toHaveAttribute('title', /\nNotes: C3, D#1, E1, F1$/)
    await expect(stepCell(page, 2)).toHaveAttribute('title', 'Step 3')
  })

  // The chord of three notes it starts with has a name too
  for (const [chord, name] of [[[4, 7, 11], 'maj7'], [[3, 7, 10], 'min7'], [[3, 6, 9], 'dim7'], [[4, 7], 'maj'], [[4, 7, 12], 'maj']] as const) {
    test(`hovering a chord of +${chord.join(' +')} names it ${name}`, async ({ page }) => {
      await openPatterns(page, { lockedSteps: true, chord: [...chord] })
      await page.locator('#patterns-track-select').selectOption('8')
      await expect(stepCell(page, 0)).toHaveAttribute('title', new RegExp(`\\nChord: C5${name} \\(C5, `))
    })
  }

  test('two notes read as notes, a power chord apart', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true, chord: [4] })
    await page.locator('#patterns-track-select').selectOption('8')
    await expect(stepCell(page, 0)).toHaveAttribute('title', /\nNotes: C5, E5$/)
  })

  test('hovering a MIDI step names a note only where one plays', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true })
    await page.locator('#patterns-track-select').selectOption('8')
    await expect(stepCell(page, 0)).toHaveAttribute('title', /\nNotes: C5$/)
    await expect(stepCell(page, 1)).toHaveAttribute('title', /\nNotes: C3$/)
    await expect(stepCell(page, 2)).toHaveAttribute('title', 'Step 3')
  })

  test('a key of the notes window fills its whole shape: a white one down to its neighbours, below the black ones', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    await page.getByRole('button', { name: 'Outline' }).click()
    const { edges, at } = await page.locator('.notes-keys').evaluate((keys) => {
      const box = keys.getBoundingClientRect()
      const semitone = box.width / 128
      const all = [...keys.children] as HTMLElement[]
      return {
        // How far each white key ends from the middle of the black key after it, or from the next white one, in semitones
        edges: all.slice(0, -1).flatMap((key, n) => (key.classList.contains('black') ? []
          : [Math.abs((key.getBoundingClientRect().right - box.left) / semitone - n - (all[n + 1].classList.contains('black') ? 1.5 : 1))])),
        // The key under a point: semitones along the keyboard, then how far down it
        at: [[62, 0.2], [61, 0.2], [63, 0.2], [61.4, 0.9], [62.6, 0.9], [60.6, 0.9], [63.4, 0.9], [64.1, 0.9], [64.9, 0.9], [127, 0.9]].map(([n, down]) =>
          (document.elementFromPoint(box.left + (n + 0.5) * semitone, box.top + box.height * down) as HTMLElement).dataset.note),
      }
    })
    expect(edges).toHaveLength(74)
    expect(Math.max(...edges)).toBeLessThan(0.1)
    // D4 between its black keys, then below them as far as their middles; E4 and F4 side by side; the last key
    expect(at).toEqual(['D4', 'C#4', 'D#4', 'D4', 'D4', 'C4', 'E4', 'E4', 'F4', 'G9'])
  })

  test('the keys of the zoomed keyboards take the click where they are drawn, their strip lined up with the sliders', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const centre = async (selector: string) => {
      const box = (await dialog.locator(selector).boundingBox())!
      return box.x + box.width / 2
    }
    // The middle of NOTE's thumb, at C5
    const slider = (await dialog.getByRole('slider', { name: 'NOTE' }).boundingBox())!
    const thumb = slider.x + 11 + (slider.width - 22) * (72 / 127)
    for (const name of ['Piano', 'Pads']) {
      await dialog.getByRole('button', { name }).click()
      const keys = await dialog.locator('.notes-key').evaluateAll((es) => es.map((e) => {
        const box = e.getBoundingClientRect()
        // Low on a white key, clear of the black ones
        const y = e.classList.contains('black') ? box.top + box.height / 2 : box.bottom - 8
        return { note: (e as HTMLElement).dataset.note, width: box.width, hit: (document.elementFromPoint(box.left + box.width / 2, y) as HTMLElement).dataset.note }
      }))
      expect(keys).toHaveLength(36)
      expect(keys.map((k) => k.hit), name).toEqual(keys.map((k) => k.note))
      // About 6 px on the LEDs
      expect(Math.min(...keys.map((k) => k.width)), name).toBeGreaterThan(16)
      // Clear of the strip, and in the middle under it
      const [strip, keyboard] = (await Promise.all(['.notes-view', '.notes-keys'].map((c) => dialog.locator(c).boundingBox()))).map((b) => b!)
      expect(keyboard.y - strip.y - strip.height, name).toBeGreaterThan(16)
      expect(Math.abs((await centre('.notes-keys')) - (await centre('.notes-range'))), name).toBeLessThan(1)
      expect(Math.abs((await centre('.notes-mark[data-note="C5"]')) - thumb), name).toBeLessThan(0.5)
    }
    // Pressed near its right end, the strip shows the top octaves
    const strip = (await dialog.locator('.notes-range').boundingBox())!
    await page.mouse.click(strip.x + strip.width - 5, strip.y + 8)
    await dialog.locator('.notes-key[data-note="G9"]').click()
    await expect(dialog.getByRole('slider', { name: 'NOTE' })).toHaveValue('127')
  })

  test('the key under the pointer is light gray, the notes that sound stay orange', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const key = (note: string) => dialog.locator(`.notes-key[data-note="${note}"]`)
    // The middle of a key, clear of the black ones beside it
    const over = async (note: string) => {
      const box = (await key(note).boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * (note.includes('#') ? 0.5 : 0.8))
    }
    for (const name of ['Outline', 'Piano', 'Pads']) {
      await dialog.getByRole('button', { name }).click()
      for (const note of ['A4', 'C#4']) {
        await over(note)
        await expect(key(note), name).toHaveCSS('background-color', 'rgb(200, 200, 200)')
      }
      await over('C5')
      await expect(key('C5'), name).toHaveCSS('background-color', 'rgb(255, 102, 0)')
      await expect(key('C#4'), name).not.toHaveCSS('background-color', 'rgb(200, 200, 200)')
    }
  })

  test('the two lines of LEDs and the names under them are evenly spaced', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    await dialog.getByRole('button', { name: 'LEDs' }).click()
    const [black, white, names] = await dialog.evaluate((d) => {
      const middle = (e: Element) => { const box = e.getBoundingClientRect(); return box.top + box.height / 2 }
      const led = (note: string) => {
        const column = d.querySelector(`.notes-key[data-note="${note}"]`)!
        return column.getBoundingClientRect().top + parseFloat(getComputedStyle(column, '::before').top)
      }
      return [led('C#4'), led('C4'), middle(d.querySelector('.notes-octave')!)]
    })
    expect(white - black).toBeGreaterThan(20)
    // A name's capitals sit a little above the middle of its line
    expect(Math.abs((names - white) - (white - black))).toBeLessThan(2.5)
  })

  test('the Outline takes the width of the window, larger than the LEDs, then Pads and Piano', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 830 })
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const width = async (selector: string) => (await dialog.locator(selector).first().boundingBox())!.width
    const rows = await width('.notes-row')
    const widths: Record<string, number> = {}
    for (const name of ['Outline', 'LEDs', 'Piano', 'Pads']) {
      await dialog.getByRole('button', { name }).click()
      widths[name] = await width('.notes-keys')
    }
    expect(widths.Outline).toBeGreaterThan(rows - 20)
    expect(widths.LEDs).toBeLessThan(widths.Outline)
    expect(widths.Pads).toBeLessThan(widths.LEDs - 20)
    expect(widths.Piano).toBeLessThan(widths.Pads)
  })

  test('in a small window the zoomed keyboards still fit', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 640 })
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    for (const name of ['Piano', 'Pads']) {
      await dialog.getByRole('button', { name }).click()
      const [keys, rows] = (await Promise.all([dialog.locator('.notes-keys'), dialog.locator('.notes-row').first()].map((l) => l.boundingBox()))).map((b) => b!)
      expect(keys.x, name).toBeGreaterThanOrEqual(rows.x - 0.5)
      expect(keys.x + keys.width, name).toBeLessThanOrEqual(rows.x + rows.width + 0.5)
    }
  })

  test('switching the keyboard of the notes window moves nothing else, and the last one is there after a restart', async ({ page }) => {
    const open = async () => {
      await page.locator('#patterns-track-select').selectOption('8')
      await stepCell(page, 0).click()
      await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    }
    await openEditor(page)
    await open()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const button = (name: string) => dialog.getByRole('button', { name })
    await expect(button('Piano')).toHaveAttribute('aria-pressed', 'true')
    // It slides in
    await dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)))
    const places = () => Promise.all([dialog, button('LEDs'), dialog.getByRole('slider', { name: 'NOT4' })].map((l) => l.boundingBox()))
    const before = await places()
    for (const name of ['Outline', 'Pads', 'Piano', 'LEDs']) {
      await button(name).click()
      expect(await places(), name).toEqual(before)
      const over = await dialog.locator('.notes-keyboard').evaluate((k) => k.scrollHeight - k.clientHeight)
      expect(over, name).toBeLessThanOrEqual(0)
      // The keys and their names keep clear of the rows
      const gap = await dialog.evaluate((d) => d.querySelector('.notes-row')!.getBoundingClientRect().top
        - Math.max(...[...d.querySelectorAll('.notes-keys, .notes-octave')].map((e) => e.getBoundingClientRect().bottom)))
      expect(gap, name).toBeGreaterThan(36)
    }
    await page.reload()
    // Still in Edit mode
    await page.locator('.header-tab', { hasText: 'Patterns' }).click()
    await open()
    await expect(button('LEDs')).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('.notes-key')).toHaveCount(128)
  })

  test('the strip of the zoomed keyboards is dragged, and the keyboard still moves the note', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const note = dialog.getByRole('slider', { name: 'NOTE' })
    const first = () => dialog.locator('.notes-key').first().getAttribute('data-note')
    await dialog.getByRole('button', { name: 'Piano' }).click()
    const before = await first()
    const strip = (await dialog.locator('.notes-range').boundingBox())!
    const y = strip.y + strip.height / 2
    await page.mouse.move(strip.x + strip.width / 2, y)
    await page.mouse.down()
    await page.mouse.move(strip.x + 4, y, { steps: 8 })
    expect(await first()).toBe('C-1')
    await page.mouse.move(strip.x + strip.width - 4, y, { steps: 8 })
    expect(await first()).toBe('C7')
    await page.mouse.up()
    // Released: the pointer moves nothing
    await page.mouse.move(strip.x + 4, y, { steps: 4 })
    expect(await first()).toBe('C7')
    // No note moved, and neither the buttons nor the strip took the focus from NOTE
    await expect(note).toHaveValue('72')
    await expect(note).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(note).toHaveValue('73')
    expect(await first()).toBe(before)
  })

  test('an LED takes the click on its whole column, and every display sets the same note', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const note = dialog.getByRole('slider', { name: 'NOTE' })
    await dialog.getByRole('button', { name: 'LEDs' }).click()
    const column = (await dialog.locator('.notes-key[data-note="D5"]').boundingBox())!
    for (const [y, away] of [[column.y + 3, 'E5'], [column.y + column.height - 3, 'F5']] as const) {
      await page.mouse.click(column.x + column.width / 2, y)
      await expect(note).toHaveValue('74')
      await dialog.locator(`.notes-key[data-note="${away}"]`).click()
      await expect(note).not.toHaveValue('74')
    }
    for (const [name, key, value] of [['Outline', 'D#5', '75'], ['Piano', 'C5', '72'], ['Pads', 'F#5', '78']]) {
      await dialog.getByRole('button', { name }).click()
      // Low on a white key, clear of the black ones
      const box = (await dialog.locator(`.notes-key[data-note="${key}"]`).boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height - 5)
      await expect(note, name).toHaveValue(value)
      await expect(dialog.locator(`.notes-key.lit[data-note="${key}"]`), name).toHaveCount(1)
    }
  })

  test('over two steps the notes window writes one chord on both, in View mode the notes open nothing', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true })
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    await expect(panel(page)).toContainText('NOTE: C5')
    await expect(panel(page).getByRole('slider')).toHaveCount(0)
    await panel(page).getByText('NOTE:').click()
    await expect(dialog).toHaveCount(0)

    await enterEditMode(page)
    await clearInvokes(page)
    await stepCell(page, 0).click()
    await stepCell(page, 1).click({ modifiers: ['Shift'] })
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    await expect(dialog).toContainText('2 steps selected')
    await dialog.getByRole('slider', { name: 'NOTE' }).fill('60')
    await dialog.getByRole('slider', { name: 'NOT2' }).fill('64')
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'notes', track: 8, steps: [0, 1], locks: [[0, 60], [3, 68]] }])
  })

  test('an extra note unlinked from NOTE keeps its pitch, a linked one its distance', async ({ page }) => {
    await openEditor(page, { ownNotes: true })
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const slider = (name: string) => dialog.getByRole('slider', { name })
    // NOTE C5; the mocked part plays NOT2 at -21 and NOT3 at -20
    await dialog.getByRole('button', { name: 'NOT2 follows NOTE' }).click()
    await slider('NOTE').focus()
    await page.keyboard.press('ArrowUp')
    await expect(slider('NOT2')).toHaveAttribute('aria-valuetext', 'D#3 -22')
    await expect(slider('NOT3')).toHaveAttribute('aria-valuetext', 'F3 -20 default')
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'notes', track: 8, steps: [0], locks: [[0, 73], [3, 42]] }])
  })

  test('the condition window writes one edit with every selected trig step', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 3).click({ modifiers: ['Shift'] })
    await panel(page).getByLabel('Condition', { exact: true }).click()
    await applyCondition(page, 'NotFill')
    await expect.poll(() => edits(page)).toEqual([{ kind: 'condition', track: 0, steps: [0, 1, 3], condition: 2 }])
  })

  test('the count and micro-timing windows write their edits', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Trig count', { exact: true }).click()
    await page.keyboard.press('3')
    expect(await edits(page)).toEqual([])
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'trig_count', track: 0, steps: [1], count: 3 }])
    await expect(panel(page).getByLabel('Micro-timing', { exact: true })).toBeEnabled()
    await panel(page).getByLabel('Micro-timing', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Micro-timing' })
    const ruler = (await dialog.locator('.micro-ruler').boundingBox())!
    // Three quarters along: a 1/32 late
    await page.mouse.click(ruler.x + ruler.width * 0.75, ruler.y + 50)
    await expect(dialog.locator('.micro-read')).toHaveText('+1/32')
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect.poll(async () => (await edits(page))[1]).toEqual({ kind: 'micro_timing', track: 0, steps: [1], offset: 12 })
  })

  test('the micro-timing ruler: the trig lands on the tick under the pointer, all along', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    const value = panel(page).getByLabel('Micro-timing', { exact: true })
    await expect(value).toHaveText('ON GRID')
    await value.click()
    const dialog = page.getByRole('dialog', { name: 'Micro-timing' })
    const read = dialog.locator('.micro-read')
    await expect(dialog).toContainText('Step 2')
    await expect(dialog.locator('.micro-pin')).toBeVisible()
    const ruler = (await dialog.locator('.micro-ruler').boundingBox())!
    const x = (offset: number) => ruler.x + (ruler.width * (offset + 24)) / 48
    const middle = async (selector: string) => {
      const b = (await dialog.locator(selector).boundingBox())!
      return b.x + b.width / 2
    }
    // Pressed on the trig, dragged to each place, one drag
    await page.mouse.move(x(0), ruler.y + 60)
    await page.mouse.down()
    for (const [offset, text] of [[-23, '-23/384'], [-12, '-1/32'], [-1, '-1/384'], [5, '+5/384'], [23, '+23/384']] as const) {
      await page.mouse.move(x(offset), ruler.y + 60)
      await expect(read).toHaveText(text)
      expect(Math.abs(await middle('.micro-pin') - x(offset)), text).toBeLessThanOrEqual(1)
    }
    // Past the end it stays on the last one
    await page.mouse.move(ruler.x + ruler.width + 30, ruler.y + 60)
    await page.mouse.up()
    await expect(read).toHaveText('+23/384')
    // The value never leaves the window's width
    const text = (await read.locator('span').boundingBox())!
    expect(text.x + text.width).toBeLessThanOrEqual(ruler.x + ruler.width + 1)

    await page.keyboard.press('ArrowLeft')
    await expect(read).toHaveText('+11/192')
    await page.mouse.dblclick(x(6), ruler.y + 60)
    await expect(read).toHaveText('ON GRID')
    await expect(dialog.getByRole('button', { name: 'Apply' })).toBeDisabled()
    await page.keyboard.press('ArrowRight')
    expect(await edits(page)).toEqual([])
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'micro_timing', track: 0, steps: [1], offset: 1 }])

    // Escape leaves the window, and the project open
    await value.click()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(card(page)).toBeVisible()
    expect(await edits(page)).toHaveLength(1)
  })

  test('the trig on the ruler covers the tick it stands on, its dot centred on it', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Micro-timing', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Micro-timing' })
    // Window widths that put the ticks on whole and on broken pixels
    for (const width of [1300, 800, 777, 701]) {
      await page.setViewportSize({ width, height: 830 })
      for (const offset of [0, 1, -7, 23]) {
        await dialog.getByRole('slider', { name: 'Micro-timing' }).fill(String(offset))
        const at = await dialog.locator('.micro-ruler').evaluate((ruler, n) => {
          const [pin, tick] = [ruler.querySelector('.micro-pin')!, ruler.querySelectorAll('.micro-tick')[n + 24]]
          const [p, t] = [pin.getBoundingClientRect(), tick.getBoundingClientRect()]
          const dot = getComputedStyle(pin, '::before')
          return { left: p.left - t.left, right: p.right - t.right, dot: p.left + parseFloat(dot.left) + parseFloat(dot.width) / 2 - (t.left + t.width / 2) }
        }, offset)
        for (const [what, off] of Object.entries(at)) expect(Math.abs(off), `${what} at ${offset}, ${width} px`).toBeLessThan(0.02)
      }
    }
  })

  test('Clear in the micro-timing window goes back on the grid, written by Apply', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Micro-timing', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Micro-timing' })
    await expect(dialog.getByRole('button', { name: 'Clear' })).toBeDisabled()
    await page.keyboard.press('PageUp')
    await dialog.getByRole('button', { name: 'Clear' }).click()
    await expect(dialog.locator('.micro-read')).toHaveText('ON GRID')
    // The arrow keys still move the trig
    await page.keyboard.press('ArrowRight')
    await expect(dialog.locator('.micro-read')).toHaveText('+1/384')
    expect(await edits(page)).toEqual([])
  })

  test('a chord picked in the notes window goes on NOTE as one edit', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await panel(page).getByRole('slider', { name: 'NOTE' }).click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    const chords = dialog.getByRole('group', { name: 'Chord' })
    // Under the sliders, on one line, inside the window
    const last = (await dialog.locator('.notes-row').last().boundingBox())!
    const boxes = await chords.getByRole('button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top))
    expect(boxes).toHaveLength(16)
    expect(Math.min(...boxes)).toBeGreaterThan(last.y + last.height)
    expect(Math.max(...boxes) - Math.min(...boxes)).toBeLessThanOrEqual(1)
    await chords.getByRole('button', { name: 'maj7' }).click()
    await expect(dialog.locator('.notes-value')).toHaveText(['C5', 'E5+4', 'G5+7', 'B5+11'])
    await expect(chords.getByRole('button', { name: 'maj7' })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Enter')
    await expect.poll(() => edits(page)).toEqual([{ kind: 'notes', track: 8, steps: [0], locks: [[3, 68], [4, 71], [5, 75]] }])
  })

  test('the windows of a trig share their footer: Clear after Cancel, before Apply', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const dialog = page.getByRole('dialog')
    for (const label of ['Condition', 'Trig count', 'Micro-timing']) {
      await panel(page).getByLabel(label, { exact: true }).click()
      const buttons = dialog.locator('.modal-footer button')
      await expect(buttons, label).toHaveText(['Cancel', 'Clear', 'Apply'])
      const boxes = await buttons.evaluateAll((all) => all.map((b) => b.getBoundingClientRect()).map(({ left, width, top }) => ({ left, width, top })))
      // One line, left to right, all as wide
      for (const [i, b] of boxes.entries()) {
        expect(Math.abs(b.top - boxes[0].top), label).toBeLessThanOrEqual(0.5)
        expect(Math.abs(b.width - boxes[0].width), label).toBeLessThanOrEqual(1)
        if (i) expect(b.left, label).toBeGreaterThan(boxes[i - 1].left)
      }
      await page.keyboard.press('Escape')
    }
    await panel(page).getByLabel('Condition', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Clear' }).click()
    expect(await edits(page)).toEqual([])
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'condition', track: 0, steps: [0], condition: 0 }])
  })

  test('Trig count: a click on a pad, a drag along them and the wheel set the count drawn above', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Trig count', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Trig count' })
    await dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)))
    const pads = dialog.locator('.count-pad')
    const lit = dialog.locator('.count-pad.last')
    const middle = async (n: number) => {
      const { x, y, width, height } = (await pads.nth(n - 1).boundingBox())!
      return [x + width / 2, y + height / 2] as const
    }
    // Every pad answers where it is drawn
    for (const n of [8, 1, 2, 3, 4, 5, 6, 7]) {
      await page.mouse.click(...await middle(n))
      await expect(lit).toHaveText(String(n))
      await expect(dialog.locator('.count-hit:not(.gone)')).toHaveCount(n)
    }
    await page.mouse.move(...await middle(7))
    await page.mouse.down()
    await page.mouse.move(...await middle(4), { steps: 5 })
    await expect(lit).toHaveText('4')
    await page.mouse.up()
    await page.mouse.wheel(0, -100)
    await expect(lit).toHaveText('5')
    await page.mouse.wheel(0, 100)
    await expect(lit).toHaveText('4')
    await page.keyboard.press('ArrowRight')
    await expect(lit).toHaveText('5')
    // The hits it adds stand as tall as the trig, in another colour, a fifth of the way apart
    await expect.poll(() => dialog.locator('.count-hit:not(.gone)').evaluateAll((hits) => hits.map((h) => h.getAnimations().length))).toEqual(Array(5).fill(0))
    const hits = await dialog.locator('.count-hit:not(.gone)').evaluateAll((all) => all.map((h) => {
      const { left, top, height } = h.getBoundingClientRect()
      return { left, top, height, colour: getComputedStyle(h).backgroundColor }
    }))
    const lane = (await dialog.locator('.count-lane').boundingBox())!
    for (const [i, hit] of hits.entries()) {
      expect([hit.top, hit.height]).toEqual([hits[0].top, hits[0].height])
      expect(Math.abs(hit.left - hits[0].left - (lane.width * i) / 5)).toBeLessThan(1)
      if (i) expect(hit.colour).not.toBe(hits[0].colour)
    }
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'trig_count', track: 0, steps: [1], count: 5 }])
  })

  test('Condition: all 64 stand in the window without scrolling, and each bar answers where it is drawn', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 620 })
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Condition', { exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Condition' })
    await dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)))
    await expect(dialog.getByRole('radio')).toHaveCount(43)
    expect(await dialog.evaluate((d) => [d, d.querySelector('.modal-body')!].map((e) => e.scrollHeight - e.clientHeight))).toEqual([0, 0])
    const bars = dialog.locator('.cond-bar')
    await expect(bars).toHaveCount(21)
    const value = dialog.locator('.cond-value')
    const at = async (i: number) => {
      const bar = (await bars.nth(i).boundingBox())!
      const box = (await dialog.locator('.cond-prob').boundingBox())!
      return [bar.x + bar.width / 2, box.y + box.height / 2] as const
    }
    const chances = ['1%', '2%', '4%', '6%', '9%', '13%', '19%', '25%', '33%', '41%', '50%', '59%', '67%', '75%', '81%', '87%', '91%', '94%', '96%', '98%', '99%']
    for (const [i, chance] of chances.entries()) {
      await page.mouse.click(...await at(i))
      await expect(value).toHaveText(chance)
      await expect(dialog.locator('.cond-tip')).toHaveText(chance)
    }
    await page.mouse.wheel(0, 100)
    await expect(value).toHaveText('98%')
    await page.keyboard.press('ArrowLeft')
    await expect(value).toHaveText('96%')
    // Another kind takes over, and the arrows go on from it
    await dialog.getByRole('radio', { name: '2:4', exact: true }).click()
    await expect(value).toHaveText('2:4')
    await expect(dialog.locator('.cond-bar.on')).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(value).toHaveText('3:4')
    // A second click takes it off
    await dialog.getByRole('radio', { name: '3:4', exact: true }).click()
    await expect(value).toHaveText('OFF')
    await dialog.getByRole('radio', { name: '3:4', exact: true }).click()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'condition', track: 0, steps: [1], condition: 37 }])
    // The step behind it stayed the one selected
    await expect(panel(page).locator('h4')).toHaveText('Step 2 details')
  })

  test('a long sample name stays on one line, cut short, the whole of it in the tooltip', async ({ page }) => {
    const name = 'AmenBreak137Dx4_A_from_the_long_take_folder.wav'
    await openEditor(page, { slot1Name: name })
    await stepCell(page, 1).click()
    const lock = panel(page).getByLabel('Sample lock', { exact: true })
    await expect(lock).toHaveAttribute('title', `1 ${name}`)
    const item = panel(page).locator('.param-item', { has: page.getByLabel('Sample lock', { exact: true }) })
    const [l, i] = [(await lock.boundingBox())!, (await item.boundingBox())!]
    expect(l.x + l.width).toBeLessThanOrEqual(i.x + i.width)
    // One line, the label too: as tall as the Condition item
    const cond = (await panel(page).locator('.param-item', { has: page.getByLabel('Condition', { exact: true }) }).boundingBox())!
    expect(i.height).toBe(cond.height)
  })

  test('the sample lock lists the pool of the track machine', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    const lock = panel(page).getByLabel('Sample lock', { exact: true })
    // The Parts editor's slot picker: the Flex pool's samples, the locked slot assigned
    await lock.click()
    const picker = page.locator('.slot-picker-modal')
    await expect(picker.locator('.slot-picker-row')).toHaveText([/^F001\s*kick\.wav\s*Assigned$/, /^F002\s*snare\.wav$/])
    await expect(picker).toContainText('T1 - Step 2')
    await expect(picker.getByRole('button', { name: 'Assign' })).toHaveCSS('color', 'rgb(76, 175, 80)')
    // Its arrows walk the slots, not the steps behind it, once a row is clicked too
    // The table's rows: once loaded, the player names the sample under the cursor too
    await picker.getByRole('table').getByText('kick.wav').click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await expect(picker.locator('.slot-picker-row.cursor')).toContainText('snare.wav')
    await expect(panel(page).locator('h4')).toHaveText('Step 2 details')
    await picker.getByRole('table').getByText('snare.wav').dblclick()
    await expect(picker).toHaveCount(0)
    await expect.poll(() => edits(page)).toEqual([{ kind: 'sample_lock', track: 0, steps: [1], slot: 2 }])
    await expect(lock).toBeEnabled()
    await lock.click()
    await picker.getByRole('button', { name: 'TRK DEFAULT' }).click()
    await expect.poll(async () => (await edits(page))[1]).toEqual({ kind: 'sample_lock', track: 0, steps: [1], slot: null })
    // A MIDI track plays no sample
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 0).click()
    await expect(panel(page).getByLabel('Condition', { exact: true })).toBeVisible()
    await expect(panel(page).getByLabel('Sample lock', { exact: true })).toHaveCount(0)
  })

  test('a stored value the list has no option for shows as itself', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 3).click()
    const lock = panel(page).getByLabel('Sample lock', { exact: true })
    await expect(lock).toHaveText('130')
    await lock.click()
    await page.locator('.slot-picker-modal').getByRole('button', { name: 'TRK DEFAULT' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'sample_lock', track: 0, steps: [3], slot: null }])
  })

  test('steps that differ show mixed', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 1).click({ modifiers: ['Shift'] })
    await expect(panel(page).getByLabel('Condition', { exact: true })).toHaveText('mixed: Fill, OFF')
    await expect(panel(page).getByLabel('Trig count', { exact: true })).toHaveText('1x')
  })

  test('controls wait while the step is written', async ({ page }) => {
    await openEditor(page, { firstEditDelayMs: 1500 })
    await stepCell(page, 1).click()
    const condition = panel(page).getByLabel('Condition', { exact: true })
    await condition.click()
    await applyCondition(page, 'Fill')
    await expect(condition).toBeDisabled()
    await expect(condition).toBeEnabled({ timeout: 5000 })
    expect(await edits(page)).toHaveLength(1)
  })

  const lock = (page: Page, label: string) => panel(page).getByRole('group', { name: label, exact: true })

  async function dragUp(page: Page, label: string) {
    const knob = lock(page, label).getByRole('slider')
    await knob.scrollIntoViewIfNeeded()
    const box = (await knob.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20, { steps: 5 })
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 5 })
    await page.mouse.up()
  }

  test('a drag on a lock writes one edit on release', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await dragUp(page, 'PTCH (Pitch)')
    await expect.poll(async () => (await edits(page)).length).toBe(1)
    const [edit] = await edits(page)
    expect(edit).toMatchObject({ kind: 'lock', track: 0, steps: [0], position: 0 })
    expect(edit.value).toBeGreaterThan(4)
  })

  test('removing a lock clears it on every selected trig step', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 3).click({ modifiers: ['Shift'] })
    await panel(page).getByRole('button', { name: 'Remove VOL (Volume) lock' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'lock', track: 0, steps: [0, 1, 3], position: 15, value: null }])
  })

  test('Add P-Lock offers every page, and adds the parameter at the part value', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    // One button for every page, none beside a page's name; blue, the grid's p-lock colour
    await expect(panel(page).locator('.param-group-heading button')).toHaveCount(0)
    const add = panel(page).getByRole('button', { name: 'Add P-Lock', exact: true })
    await expect(add).toHaveText('Add P-Lock')
    await expect(add).toHaveCSS('color', 'rgb(74, 158, 255)')
    await add.click()
    const picker = page.getByRole('dialog', { name: 'Add P-Lock', exact: true })
    await expect(picker.locator('h4')).toHaveText(['SRC', 'AMP', 'LFO', 'FX1', 'FX2'])
    await picker.getByRole('button', { name: 'ATK (Attack)' }).click()
    await expect.poll(() => edits(page)).toEqual([{ kind: 'lock', track: 0, steps: [0], position: 12, value: 52 }])
  })

  test("Add P-Lock stands right after the step's title", async ({ page }) => {
    await openEditor(page)
    for (const steps of [[1], [1, 3, 5]]) {
      await stepCell(page, steps[0]).click()
      for (const n of steps.slice(1)) await stepCell(page, n).click({ modifiers: ['ControlOrMeta'] })
      const [title, add, close, head] = await Promise.all([
        panel(page).locator('h4'), panel(page).getByRole('button', { name: 'Add P-Lock' }),
        panel(page).locator('.close-button'), panel(page).locator('.parameter-panel-header'),
      ].map(async (l) => (await l.boundingBox())!))
      expect(add.x - (title.x + title.width)).toBeGreaterThanOrEqual(8)
      expect(add.x - (title.x + title.width)).toBeLessThanOrEqual(24)
      // The × keeps the right end
      expect(head.x + head.width - (close.x + close.width)).toBeLessThanOrEqual(20)
    }
  })

  test('Add P-Lock adds the first lock of a page', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await pick(page, panel(page).getByRole('button', { name: 'Add P-Lock' }), 'LFO1 Depth')
    await expect.poll(() => edits(page)).toEqual([{ kind: 'lock', track: 0, steps: [1], position: 9, value: 49 }])
  })

  test("a long list's search box sits on the right, by the close button", async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await panel(page).getByRole('button', { name: 'Add P-Lock' }).click()
    const dialog = page.getByRole('dialog')
    const search = (await dialog.getByLabel('Search').boundingBox())!
    const close = (await dialog.getByRole('button', { name: 'Close' }).boundingBox())!
    expect(close.x - (search.x + search.width)).toBeLessThan(32)
  })

  test('the window of a trig value closes on Escape and writes nothing', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByLabel('Condition', { exact: true }).click()
    await page.getByRole('dialog', { name: 'Condition' }).getByRole('radio', { name: 'Fill', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // The step stays selected: Escape closed the window only
    await expect(panel(page).locator('h4')).toHaveText('Step 2 details')
    expect(await edits(page)).toEqual([])
  })

  test('Escape in a picker clears its search, then closes it, and only then reaches the step', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click()
    await panel(page).getByRole('button', { name: 'Add P-Lock' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add P-Lock' })
    const all = await dialog.locator('.picker-option').count()
    await dialog.getByLabel('Search').fill('lfo1 d')
    await expect(dialog.locator('.picker-option')).toHaveText(['LFO1 Depth'])
    await page.keyboard.press('Escape')
    await expect(dialog.getByLabel('Search')).toHaveValue('')
    await expect(dialog.locator('.picker-option')).toHaveCount(all)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(panel(page).locator('h4')).toHaveText('Step 2 details')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('.pattern-step').first()).toBeVisible()
    expect(await edits(page)).toEqual([])
  })

  test('CTRL and LEN locks are edited as any other', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption('8')
    await stepCell(page, 1).click()
    const len = panel(page).getByRole('slider', { name: 'LEN (Length)' })
    await expect(len).toHaveText('3/32')
    await len.focus()
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => edits(page)).toEqual([{ kind: 'lock', track: 8, steps: [1], position: 2, value: 10 }])
    // The Part has PB off: the lock says so, and can still be removed
    await expect(panel(page).getByRole('group', { name: 'PB', exact: true })).toHaveAttribute('title', /^PB is OFF in the Part/)
    await panel(page).getByRole('button', { name: 'Remove PB lock' }).click()
    await expect.poll(async () => (await edits(page)).slice(1)).toEqual([{ kind: 'lock', track: 8, steps: [1], position: 18, value: null }])
  })

  test('arrow keys on a focused lock leave the selection alone', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await lock(page, 'PTCH (Pitch)').getByRole('slider').focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Tab')
    await expect(panel(page).locator('h4')).toHaveText('Step 1 details')
  })

  test('View and Edit mode show the same fields at the same size', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true })
    await stepCell(page, 0).click()
    const look = async () => ({
      labels: await panel(page).locator('.param-item > span:first-child').allTextContents(),
      // A value's text, whatever lies over it in Edit mode
      values: await panel(page).locator('.param-item').evaluateAll((els) => els.map((el) => {
        const v = el.querySelector('.step-edit-text')!
        return [...v.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('')
      })),
      height: Math.round((await panel(page).boundingBox())!.height),
    })
    const view = await look()
    expect(view.labels).toEqual(expect.arrayContaining(['Condition:', 'Trig count:', 'Micro-timing:', 'Sample lock:', 'STRT (Slice):']))
    expect(view.values).toEqual(expect.arrayContaining(['Fill', '1x', 'ON GRID', 'TRK DEFAULT', '9']))
    await enterEditMode(page)
    await expect(panel(page).getByLabel('Condition', { exact: true })).toBeVisible()
    expect(await look()).toEqual(view)
  })

  const recSources = (page: Page, of = panel(page)) => of.getByRole('group', { name: 'Rec Sources' })
  const source = (page: Page, name: string, of?: Locator) => recSources(page, of).getByRole('button', { name })
  const recSource = (steps: number[], n: number, on: boolean) => ({ kind: 'rec_source', track: 0, steps, source: n, on })

  test("a recorder trig's sources are switched one by one, but never the last", async ({ page }) => {
    await openPatterns(page, { recTrigs: { 2: ['INAB', 'INCD', 'SRC3'], 3: ['SRC3'] } })
    await stepCell(page, 2).click()
    const item = panel(page).locator('.param-item', { hasText: 'Rec Sources:' })
    await expect(item).toHaveText('Rec Sources: INAB, INCD, SRC3')
    await expect(item.getByRole('button')).toHaveCount(0)
    const size = async () => { const { width, height } = (await item.boundingBox())!; return { width, height } }
    const viewed = await size()

    await enterEditMode(page)
    await clearInvokes(page)
    for (const name of ['INAB', 'INCD', 'SRC3']) await expect(source(page, name)).toHaveAttribute('aria-pressed', 'true')
    expect(await size()).toEqual(viewed)
    const box = async (l: Locator) => (await l.boundingBox())!.height
    const other = panel(page).locator('.param-item', { hasText: 'Recorder Trig:' }).locator('.step-edit-text')
    expect(await box(item.locator('.step-edit-text'))).toBeCloseTo(await box(other), 0)
    await source(page, 'INCD').click()
    await expect.poll(() => edits(page)).toEqual([recSource([2], 1, false)])

    // SRC3 alone: it stays, the others can join it
    await clearInvokes(page)
    await stepCell(page, 3).click()
    await expect(source(page, 'SRC3')).toBeDisabled()
    await expect(source(page, 'INAB')).toHaveAttribute('aria-pressed', 'false')
    await source(page, 'INAB').click()
    await expect.poll(() => edits(page)).toEqual([recSource([3], 0, true)])
  })

  test('over several steps a source some record from goes on for all, on recorder trigs only', async ({ page }) => {
    await openPatterns(page, { recTrigs: { 2: ['INAB', 'INCD'], 4: ['INAB'] } })
    await enterEditMode(page)
    await clearInvokes(page)
    // Steps 3 to 5, no other trig on them; step 4 has none at all
    await stepCell(page, 2).click()
    await stepCell(page, 4).click({ modifiers: ['Shift'] })
    // Switching INAB off would leave step 5 without a source
    await expect(source(page, 'INAB')).toBeDisabled()
    await expect(source(page, 'INCD')).toHaveAttribute('aria-pressed', 'mixed')
    await source(page, 'INCD').click()
    await expect.poll(() => edits(page)).toEqual([recSource([2, 4], 1, true)])

    // The same in the Rec view's own panel
    await clearInvokes(page)
    await page.locator('.tri-toggle-option', { hasText: 'Rec' }).click()
    const rec = page.locator('.parameter-details-panel.rec-details')
    await source(page, 'SRC3', rec).click()
    await expect.poll(() => edits(page)).toEqual([recSource([2, 4], 2, true)])
  })

  test('a sliced STRT lock moves a slice at a time', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const strt = lock(page, 'STRT (Slice)').getByRole('slider')
    await expect(strt).toHaveText('9')
    await strt.focus()
    await page.keyboard.press('ArrowUp')
    await expect(strt).toHaveText('10')
    // Slice n is stored as (n - 1) * 2, whatever the slice count
    await expect.poll(() => edits(page)).toEqual([{ kind: 'lock', track: 0, steps: [0], position: 1, value: 18 }])
  })

  test('a lock over steps that differ reads as mixed', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 1).click({ modifiers: ['Shift'] })
    await expect(lock(page, 'VOL (Volume)').getByRole('slider')).toHaveText('mixed -14 to +36')
  })

  test('a placed trig stays drawn until its write lands', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true, firstEditDelayMs: 1500 })
    await enterEditMode(page)
    await page.getByRole('toolbar', { name: 'Trig brushes' }).getByRole('button', { name: 'Trig', exact: true }).click()
    await stepCell(page, 2).click()
    await expect(stepCell(page, 2)).toHaveAttribute('data-pending', 'place')
    await expect(stepCell(page, 2).locator('.brush-preview')).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(stepCell(page, 2).locator('.brush-preview')).toBeVisible()
    await expect(stepCell(page, 2)).not.toHaveAttribute('data-pending', /./, { timeout: 5000 })
  })

  test('a failed write puts the value back', async ({ page }) => {
    await openEditor(page, { editFails: true })
    await stepCell(page, 0).click()
    const value = lock(page, 'PTCH (Pitch)').getByRole('slider')
    await expect(value).toHaveText('-12.0')
    await dragUp(page, 'PTCH (Pitch)')
    await expect.poll(async () => (await edits(page)).length).toBe(1)
    await expect(value).toHaveText('-12.0')
  })
})

test.describe('Patterns tab - copy, paste and clear', () => {
  // The height the app opens at: in a lower one the palette can be over the menu button
  test.use({ viewport: { width: 1280, height: 830 } })

  const card = (page: Page, n = 0) => page.locator('.pattern-card').nth(n)
  const stepCell = (page: Page, step: number, n = 0) => card(page, n).locator('.pattern-step:not(.rec-step)').nth(step)
  const menuButton = (page: Page, n = 0) => card(page, n).getByRole('button', { name: /^Copy, paste and clear/ })
  const menu = (page: Page) => page.getByRole('menu')
  const groups = (page: Page) => menu(page).getByRole('group').evaluateAll((all) => all.map((g) => g.getAttribute('aria-label')))
  const line = (page: Page, group: string | RegExp, name: string | RegExp) =>
    menu(page).getByRole('group', { name: group, exact: true }).getByRole('menuitem', { name })
  const edits = async (page: Page) => (await invokes(page)).filter((c) => c.cmd === 'edit_pattern').map((c) => c.args)
  const copies = async (page: Page) => (await invokes(page)).filter((c) => c.cmd === 'copy_pattern_data').map((c) => c.args)
  const showTrack = (page: Page, track: number) => page.locator('#patterns-track-select').selectOption(String(track))
  const showPattern = (page: Page, pattern: number) => page.locator('#pattern-select-0').selectOption(String(pattern))

  async function openEditor(page: Page, opts: MockOptions = {}) {
    await openPatterns(page, { lockedSteps: true, ...opts })
    await enterEditMode(page)
    await clearInvokes(page)
  }

  test('a copied step goes on every selected step of another track', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 1).click({ button: 'right' })
    expect(await groups(page)).toEqual(['Step 2'])
    await expect(line(page, 'Step 2', 'Paste')).toBeDisabled()
    await line(page, 'Step 2', 'Copy').click()
    await expect(menu(page)).toHaveCount(0)
    expect(await copies(page)).toEqual([{ path: '/test/project', bankId: 'A', pattern: 0, what: { level: 'steps', track: 0, steps: [1] } }])
    expect(await edits(page)).toEqual([])

    await showTrack(page, 2)
    await stepCell(page, 4).click()
    await stepCell(page, 8).click({ modifiers: ['ControlOrMeta'] })
    await stepCell(page, 8).click({ button: 'right' })
    await line(page, 'Steps 5, 9', 'Paste 1 step from T1 of A01').click()
    await expect.poll(() => edits(page)).toEqual([{
      path: '/test/project', bankId: 'A', pattern: 0,
      edit: { kind: 'paste_steps', track: 2, steps: [{ step: 4, stored: 'A1 0/1' }, { step: 8, stored: 'A1 0/1' }] },
    }])
  })

  test('several steps go from the first selected one on, those past the end left out', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 3).click({ modifiers: ['Shift'] })
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toHaveLength(1)
    await stepCell(page, 14).click({ button: 'right' })
    await line(page, 'Step 15', 'Paste 4 steps from T1 of A01, 2 past the end').click()
    await expect.poll(() => edits(page)).toMatchObject([
      { edit: { kind: 'paste_steps', track: 0, steps: [{ step: 14, stored: 'A1 0/0' }, { step: 15, stored: 'A1 0/1' }] } },
    ])
  })

  test('the keys copy, paste and clear the selected steps', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await page.keyboard.press('ControlOrMeta+c')
    await stepCell(page, 5).click()
    await page.keyboard.press('ControlOrMeta+v')
    await expect.poll(() => edits(page)).toMatchObject([{ edit: { kind: 'paste_steps', steps: [{ step: 5, stored: 'A1 0/0' }] } }])
    // Only the steps holding something are cleared; an empty one asks for nothing
    await page.keyboard.press('Delete')
    await stepCell(page, 0).click()
    await stepCell(page, 3).click({ modifiers: ['Shift'] })
    await page.keyboard.press('Delete')
    await expect.poll(async () => (await edits(page)).slice(1).map((e) => e.edit))
      .toEqual([{ kind: 'trigs', track: 0, steps: [0, 1, 3], brush: 'erase', place: false }])
    await page.keyboard.press('Backspace')
    await expect.poll(() => edits(page)).toHaveLength(3)
  })

  test('with several cards shown, the keys act on the one clicked last', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption({ index: 0 })
    await expect(page.locator('.pattern-card')).toHaveCount(8)
    await stepCell(page, 2, 3).click()
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toMatchObject([{ what: { level: 'steps', track: 3, steps: [2] } }])
    await stepCell(page, 6, 5).click()
    await page.keyboard.press('ControlOrMeta+v')
    await expect.poll(() => edits(page)).toMatchObject([{ edit: { kind: 'paste_steps', track: 5, steps: [{ step: 6 }] } }])
  })

  test('with all banks, patterns and MIDI tracks shown, the keys act on the card clicked last while it is there', async ({ page }) => {
    await openEditor(page)
    await showPattern(page, -1)
    await page.locator('#patterns-track-select').selectOption({ label: 'All MIDI Tracks' })
    // Pattern 2, M3
    const m3 = page.locator('.pattern-card').nth(8 + 2)
    await m3.locator('.pattern-step').nth(0).click()
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toMatchObject([{ bankId: 'A', pattern: 1, what: { level: 'steps', track: 10, steps: [0] } }])
    await page.keyboard.press('Delete')
    await expect.poll(() => edits(page)).toMatchObject([{ bankId: 'A', pattern: 1, edit: { kind: 'trigs', track: 10, steps: [0], brush: 'erase' } }])

    // Every bank: the card clicked last is still there
    await page.locator('#patterns-bank-select').selectOption('-1')
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toHaveLength(2)
    expect((await copies(page))[1]).toMatchObject({ bankId: 'A', pattern: 1, what: { track: 10 } })

    // Gone from the page: the keys have no card to act on
    await page.locator('#patterns-track-select').selectOption({ label: 'All Audio Tracks' })
    for (const key of ['ControlOrMeta+c', 'ControlOrMeta+v', 'Delete']) await page.keyboard.press(key)
    expect(await copies(page)).toHaveLength(2)
    expect(await edits(page)).toHaveLength(1)
  })

  test('selected text keeps its copy, a value of the step details its Delete, a held track its place', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const selectText = (on: boolean) => page.evaluate((o) => {
      const selection = window.getSelection()!
      selection.removeAllRanges()
      if (o) selection.selectAllChildren(document.querySelector('.parameter-details-panel h4')!)
    }, on)
    await selectText(true)
    await page.keyboard.press('ControlOrMeta+c')
    await card(page).locator('.parameter-details-panel').getByRole('slider').first().focus()
    await page.keyboard.press('Delete')
    await page.keyboard.press('Backspace')
    // Shift and Alt make other shortcuts of them
    await selectText(false)
    for (const key of ['ControlOrMeta+Shift+c', 'Alt+Delete', 'Shift+Delete']) await page.keyboard.press(key)

    // Ctrl+V pastes steps: a track goes through the menu
    await menuButton(page).click()
    await line(page, 'T1', 'Copy track').click()
    await expect.poll(() => copies(page)).toEqual([expect.objectContaining({ what: { level: 'track', track: 0 } })])
    await stepCell(page, 1).click()
    await page.keyboard.press('ControlOrMeta+v')
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toHaveLength(2)
    expect(await edits(page)).toEqual([])
  })

  test('the keys are left alone in a field, a dialog and an open menu', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const press = async () => {
      for (const key of ['ControlOrMeta+c', 'ControlOrMeta+v', 'Delete', 'Backspace']) await page.keyboard.press(key)
    }
    await block(page).getByLabel('Tempo', { exact: true }).focus()
    await press()
    await page.keyboard.press('Escape')
    await partSelect(page).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await press()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await menuButton(page).click()
    await press()
    expect(await copies(page)).toEqual([])
    expect((await edits(page)).filter((e) => e.edit.kind !== 'tempo')).toEqual([])
  })

  test('a track goes on another track of its kind, in another pattern', async ({ page }) => {
    await openEditor(page)
    await showTrack(page, 8)
    await menuButton(page).click()
    await line(page, 'M1', 'Copy track').click()
    expect(await copies(page)).toMatchObject([{ what: { level: 'track', track: 8 } }])

    await showTrack(page, 0)
    await menuButton(page).click()
    const refused = line(page, 'T1', 'Paste track M1 of A01')
    await expect(refused).toBeDisabled()
    await expect(refused).toHaveAttribute('title', 'A MIDI track cannot go on an audio track')
    await page.keyboard.press('Escape')

    await showTrack(page, 10)
    await showPattern(page, 4)
    await menuButton(page).click()
    await line(page, 'M3', 'Paste track M1 of A01').click()
    await expect.poll(() => edits(page)).toEqual([{
      path: '/test/project', bankId: 'A', pattern: 4,
      edit: { kind: 'paste_track', track: 10, data: 'A1 8', from: 'M1 of A01' },
    }])
  })

  test('a pattern goes on another one, from any of its tracks', async ({ page }) => {
    await openEditor(page)
    await menuButton(page).click()
    await line(page, 'Pattern 1', 'Copy pattern').click()
    expect(await copies(page)).toMatchObject([{ what: { level: 'pattern' } }])
    await showTrack(page, 9)
    await showPattern(page, 6)
    await menuButton(page).click()
    await line(page, 'Pattern 7', 'Paste pattern A01').click()
    await page.getByRole('dialog', { name: 'Paste pattern' }).getByRole('button', { name: 'Paste pattern' }).click()
    await expect.poll(() => edits(page)).toEqual([{
      path: '/test/project', bankId: 'A', pattern: 6, edit: { kind: 'paste_pattern', data: 'A1', from: 'A01' },
    }])
  })

  test('Clear takes the trigs of the track or of the whole pattern, when there are any', async ({ page }) => {
    await openEditor(page, { emptyTrack: 2 })
    await menuButton(page).click()
    await line(page, 'T1', 'Clear track').click()
    await menuButton(page).click()
    await line(page, 'Pattern 1', 'Clear pattern').click()
    await page.getByRole('dialog', { name: 'Clear pattern' }).getByRole('button', { name: 'Clear pattern' }).click()
    await expect.poll(async () => (await edits(page)).map((e) => e.edit)).toEqual([{ kind: 'clear_track', track: 0 }, { kind: 'clear_pattern' }])
    // T3 holds nothing, its pattern does
    await showTrack(page, 2)
    await menuButton(page).click()
    await expect(line(page, 'T3', 'Clear track')).toBeDisabled()
    await expect(line(page, 'T3', 'Clear track')).toHaveAttribute('title', 'No trig to clear')
    await expect(line(page, 'Pattern 1', 'Clear pattern')).toBeEnabled()
  })

  test('Clear pattern asks first: it takes all 16 tracks, shown or not', async ({ page }) => {
    await openEditor(page, { emptyTrack: 2 })
    const dialog = page.getByRole('dialog', { name: 'Clear pattern' })
    const open = async () => {
      await menuButton(page).click()
      await line(page, 'Pattern 1', 'Clear pattern').click()
      await expect(dialog).toBeVisible()
    }
    await open()
    await expect(dialog).toContainText('A01')
    await expect(dialog).toContainText('all 16 tracks')
    await expect(dialog).toContainText('audio (T1-T8) and MIDI (M1-M8)')
    // The tracks that lose something: all but the empty T3
    await expect(dialog).toContainText('T1, T2, T4, T5, T6, T7, T8, M1, M2, M3, M4, M5, M6, M7, M8')
    // Enter on an opened window must not clear: Cancel has the keyboard
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await open()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.pattern-card').first()).toBeVisible()
    await open()
    await page.mouse.click(5, 5)
    await expect(dialog).toHaveCount(0)
    expect(await edits(page)).toEqual([])
    await open()
    await dialog.getByRole('button', { name: 'Clear pattern' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await edits(page)).map(({ pattern, edit }) => ({ pattern, edit }))).toEqual([{ pattern: 0, edit: { kind: 'clear_pattern' } }])
  })

  test('Paste pattern asks first when the pattern it lands on holds trigs', async ({ page }) => {
    await openEditor(page, { emptyTrack: 2 })
    await menuButton(page).click()
    await line(page, 'Pattern 1', 'Copy pattern').click()
    await showPattern(page, 6)
    const dialog = page.getByRole('dialog', { name: 'Paste pattern' })
    const open = async () => {
      await menuButton(page).click()
      await line(page, 'Pattern 7', 'Paste pattern A01').click()
      await expect(dialog).toBeVisible()
    }
    await open()
    await expect(dialog.locator('.modal-header-subtitle')).toHaveText('A01 on A07')
    await expect(dialog).toContainText('all 16 tracks')
    await expect(dialog).toContainText('audio (T1-T8) and MIDI (M1-M8)')
    await expect(dialog).toContainText('T1, T2, T4, T5, T6, T7, T8, M1, M2, M3, M4, M5, M6, M7, M8')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await open()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await edits(page)).toEqual([])
    await open()
    await dialog.getByRole('button', { name: 'Paste pattern' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await edits(page)).map(({ pattern, edit }) => ({ pattern, edit }))).toEqual([
      { pattern: 6, edit: { kind: 'paste_pattern', data: 'A1', from: 'A01' } },
    ])
    // A track asks nothing: it is the one on the card
    await menuButton(page).click()
    await line(page, 'T1', 'Copy track').click()
    await menuButton(page).click()
    await line(page, 'T1', 'Paste track T1 of A07').click()
    await expect.poll(async () => (await edits(page)).length).toBe(2)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('Paste pattern on a pattern without trigs asks nothing, and Clear pattern has nothing to clear there', async ({ page }) => {
    await openEditor(page, { emptyPattern: 6 })
    await menuButton(page).click()
    await line(page, 'Pattern 1', 'Copy pattern').click()
    await showPattern(page, 6)
    await menuButton(page).click()
    await expect(line(page, 'Pattern 7', 'Clear pattern')).toBeDisabled()
    await line(page, 'Pattern 7', 'Paste pattern A01').click()
    await expect.poll(async () => (await edits(page)).map(({ pattern, edit }) => ({ pattern, edit }))).toEqual([
      { pattern: 6, edit: { kind: 'paste_pattern', data: 'A1', from: 'A01' } },
    ])
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('the question before Clear or Paste pattern: its × and a click outside write nothing, the keyboard can say yes', async ({ page }) => {
    await openEditor(page)
    await menuButton(page).click()
    await line(page, 'Pattern 1', 'Copy pattern').click()
    for (const [what, text] of [['Clear', 'Clear pattern'], ['Paste', 'Paste pattern A01']]) {
      const dialog = page.getByRole('dialog', { name: `${what} pattern` })
      const open = async () => {
        await menuButton(page).click()
        await line(page, 'Pattern 1', text).click()
        await expect(dialog).toBeVisible()
      }
      await clearInvokes(page)
      await open()
      await dialog.getByRole('button', { name: 'Close' }).click()
      await expect(dialog).toHaveCount(0)
      await open()
      await page.mouse.click(5, 5)
      await expect(dialog).toHaveCount(0)
      expect(await edits(page)).toEqual([])
      await open()
      await page.keyboard.press('Tab')
      await expect(dialog.getByRole('button', { name: `${what} pattern` })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(dialog).toHaveCount(0)
      await expect.poll(async () => (await edits(page)).map(({ edit }) => edit.kind)).toEqual([`${what.toLowerCase()}_pattern`])
    }
  })

  test('with several cards shown, a click selects the step of its own card alone', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption({ index: 0 })
    const chosen = async () => page.locator('.pattern-card').evaluateAll((cards) => cards.flatMap((c, n) =>
      [...c.querySelectorAll('.pattern-step:not(.rec-step)')].flatMap((s, i) => (s.classList.contains('selected') ? [`T${n + 1}:${i + 1}`] : []))))
    await stepCell(page, 2, 3).click()
    await expect.poll(chosen).toEqual(['T4:3'])
    await expect(page.locator('.parameter-details-panel')).toHaveCount(1)
    await expect(card(page, 3).locator('.parameter-details-panel')).toBeVisible()
    // Several steps of one card, as before
    await stepCell(page, 5, 3).click({ modifiers: ['Shift'] })
    await stepCell(page, 7, 3).click({ modifiers: ['ControlOrMeta'] })
    await expect.poll(chosen).toEqual(['T4:3', 'T4:4', 'T4:5', 'T4:6', 'T4:8'])
    // Another card starts anew, whatever the key held
    await stepCell(page, 1, 5).click({ modifiers: ['ControlOrMeta'] })
    await expect.poll(chosen).toEqual(['T6:2'])
    await stepCell(page, 4, 1).click({ modifiers: ['Shift'] })
    await expect.poll(chosen).toEqual(['T2:5'])
    await page.keyboard.press('ArrowRight')
    await expect.poll(chosen).toEqual(['T2:6'])
    // A right-click too; on a card outside its steps it leaves the selection alone
    await stepCell(page, 5, 0).click({ button: 'right' })
    await page.keyboard.press('Escape')
    await expect.poll(chosen).toEqual(['T1:6'])
    await card(page, 2).locator('.pattern-name').click({ button: 'right' })
    await page.keyboard.press('Escape')
    await expect.poll(chosen).toEqual(['T1:6'])
    // The Select brush drags over one card
    await stepCell(page, 0, 2).hover()
    await page.mouse.down()
    await stepCell(page, 2, 2).hover()
    await page.mouse.up()
    await expect.poll(chosen).toEqual(['T3:1', 'T3:2', 'T3:3'])
  })

  test('a step stays selected on its own track: another one shows none, and its keys do nothing', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 4).click()
    await showTrack(page, 1)
    await expect(card(page).locator('.track-badge')).toHaveText('T2')
    await expect(page.locator('.pattern-step.selected')).toHaveCount(0)
    await expect(page.locator('.parameter-details-panel')).toHaveCount(0)
    for (const key of ['ArrowRight', 'ControlOrMeta+c', 'Delete']) await page.keyboard.press(key)
    expect([await copies(page), await edits(page)]).toEqual([[], []])
    await showTrack(page, 0)
    await expect(stepCell(page, 4)).toHaveClass(/selected/)
    // Out of sight it takes no Escape either: that one leaves the project
    await showTrack(page, 1)
    await page.locator('.pattern-name').click()
    await page.keyboard.press('Escape')
    await expect.poll(() => page.url()).not.toContain('#/project')
  })

  test('View mode copies and changes nothing', async ({ page }) => {
    await openPatterns(page, { lockedSteps: true })
    await clearInvokes(page)
    await stepCell(page, 0).click()
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => copies(page)).toHaveLength(1)
    await page.keyboard.press('ControlOrMeta+v')
    await page.keyboard.press('Delete')
    for (const [group, noun] of [['Step 1', ''], ['T1', ' track'], ['Pattern 1', ' pattern']]) {
      if (noun) await menuButton(page).click()
      else await stepCell(page, 0).click({ button: 'right' })
      await expect(line(page, group, `Copy${noun}`)).toBeEnabled()
      for (const name of [/^Paste/, `Clear${noun}`]) {
        await expect(line(page, group, name)).toBeDisabled()
        await expect(line(page, group, name)).toHaveAttribute('title', 'Edit mode only')
      }
      await page.keyboard.press('Escape')
    }
    expect(await edits(page)).toEqual([])
  })

  test('a right-click on a card outside its steps opens the menu of its button: the track and the pattern', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const c = card(page)
    for (const spot of [c.locator('.pattern-name'), c.locator('.pattern-grid-legend'), c.locator('.parameter-details-panel h4')]) {
      await spot.click({ button: 'right' })
      expect(await groups(page)).toEqual(['T1', 'Pattern 1'])
      // Escape closes the menu, and leaves the project open
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
    }
    // The selection is none of its business
    await expect(c.locator('.pattern-step.selected:not(.rec-step)')).toHaveCount(1)
    await menuButton(page).click()
    expect(await groups(page)).toEqual(['T1', 'Pattern 1'])
    await page.keyboard.press('Escape')
    await expect(c).toBeVisible()
  })

  test("a right-click in a field, on selected text or in a window opened from the card is not the card's", async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    const c = card(page)
    const title = c.locator('.parameter-details-panel h4')
    await header(page).getByLabel('Swing T1').click({ button: 'right' })
    await page.evaluate(() => window.getSelection()!.selectAllChildren(document.querySelector('.parameter-details-panel h4')!))
    await title.click({ button: 'right' })
    await expect(menu(page)).toHaveCount(0)
    await page.evaluate(() => window.getSelection()!.removeAllRanges())
    await c.getByLabel('Micro-timing', { exact: true }).click()
    await page.getByRole('dialog').getByRole('heading').click({ button: 'right' })
    await expect(menu(page)).toHaveCount(0)
  })

  test('the word macOS selects under a right-click does not keep the card menu shut', async ({ page }) => {
    await openEditor(page)
    // WebKit there selects the word between the press and the contextmenu event (EventHandler::sendContextMenuEvent)
    await page.evaluate(() => window.addEventListener('contextmenu', (e) => window.getSelection()!.selectAllChildren(e.target as Node), true))
    for (let i = 0; i < 2; i++) {
      await card(page).locator('.pattern-name').click({ button: 'right' })
      expect(await groups(page)).toEqual(['T1', 'Pattern 1'])
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
    }
    // Nor does that word take Ctrl+C from the steps
    expect(await page.evaluate(() => window.getSelection()!.toString())).toBe('')
  })

  test('with several cards shown, the menu acts on the one it was opened on', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption({ index: 0 })
    await card(page, 3).locator('.pattern-name').click({ button: 'right' })
    await line(page, 'T4', 'Copy track').click()
    await expect.poll(() => copies(page)).toMatchObject([{ what: { level: 'track', track: 3 } }])
  })

  test('the menu button stands at the right end of the header, as tall as the settings beside it', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 830 })
    await openEditor(page)
    const [button, pane, swing] = await Promise.all([menuButton(page), header(page), header(page).getByLabel('Swing T1')].map((l) => l.boundingBox()))
    expect(pane!.x + pane!.width - (button!.x + button!.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(button!.y + button!.height / 2 - (swing!.y + swing!.height / 2))).toBeLessThanOrEqual(1.5)
    expect(button!.width).toBeGreaterThanOrEqual(24)
  })

  test('a right-click selects the step under it, unless it is already selected', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 2).click({ modifiers: ['Shift'] })
    await stepCell(page, 1).click({ button: 'right' })
    await expect(line(page, 'Steps 1-3', 'Copy')).toBeEnabled()
    await page.keyboard.press('Escape')
    await stepCell(page, 6).click({ button: 'right' })
    await expect(line(page, 'Step 7', 'Copy')).toBeEnabled()
    await expect(card(page).locator('.pattern-step.selected:not(.rec-step)')).toHaveCount(1)
  })

  test('the menu of a step opens the windows of its trig, for every selected step', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click()
    await stepCell(page, 1).click({ modifiers: ['Shift'] })
    const open = async (name: string) => {
      await stepCell(page, 1).click({ button: 'right' })
      await line(page, 'Steps 1, 2', name).click()
      await expect(menu(page)).toHaveCount(0)
      return page.getByRole('dialog')
    }
    await open('Condition')
    await applyCondition(page, '1:2')
    await (await open('Trig count')).getByRole('slider', { name: 'Trig count' }).fill('3')
    await page.keyboard.press('Enter')
    await (await open('Micro-timing')).getByRole('slider', { name: 'Micro-timing' }).fill('12')
    await page.keyboard.press('Enter')
    await open('Sample lock')
    await page.locator('.slot-picker-modal').getByRole('table').getByText('snare.wav').dblclick()
    await expect(page.locator('.slot-picker-modal')).toHaveCount(0)
    const on = { track: 0, steps: [0, 1] }
    await expect.poll(async () => (await edits(page)).map((e) => e.edit)).toEqual([
      { kind: 'condition', ...on, condition: expect.any(Number) }, { kind: 'trig_count', ...on, count: 3 },
      { kind: 'micro_timing', ...on, offset: 12 }, { kind: 'sample_lock', ...on, slot: 2 },
    ])
  })

  test('the menu of a MIDI step opens its notes, on NOTE', async ({ page }) => {
    await openEditor(page)
    await showTrack(page, 8)
    await stepCell(page, 0).click({ button: 'right' })
    await expect(line(page, 'Step 1', 'Sample lock')).toHaveCount(0)
    await line(page, 'Step 1', 'Notes').click()
    const dialog = page.getByRole('dialog', { name: 'Notes' })
    await expect(dialog.getByRole('slider', { name: 'NOTE' })).toBeFocused()
    await dialog.getByRole('button', { name: 'Clear' }).click()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await edits(page)).map((e) => e.edit)).toEqual([{ kind: 'notes', track: 8, steps: [0], locks: [[0, null]] }])
  })

  test('with several cards shown, a window opens on the card of the menu alone', async ({ page }) => {
    await openEditor(page)
    await page.locator('#patterns-track-select').selectOption({ index: 0 })
    await stepCell(page, 0, 3).click({ button: 'right' })
    await line(page, 'Step 1', 'Trig count').click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.keyboard.press('2')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await edits(page)).map((e) => e.edit)).toEqual([{ kind: 'trig_count', track: 3, steps: [0], count: 2 }])
  })

  test('the lines of the step menu are of one height, the µ on the line of its name', async ({ page }) => {
    await openEditor(page)
    await stepCell(page, 0).click({ button: 'right' })
    const heights = await menu(page).getByRole('menuitem').evaluateAll((all) => all.map((i) => i.getBoundingClientRect().height))
    expect(heights).toHaveLength(7)
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(0.5)
    // Every name starts at the same place
    const starts = await menu(page).getByRole('menuitem').evaluateAll((all) => all.map((i) => {
      const range = document.createRange()
      range.selectNodeContents([...i.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())[0])
      return range.getBoundingClientRect().left
    }))
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(0.5)
  })

  test('the grid, the step menu and the windows mark a value the same way', async ({ page }) => {
    await openEditor(page)
    const look = (mark: Locator) => mark.evaluate((m) => {
      const icon = m.querySelector('i')
      const { color, opacity } = getComputedStyle(icon ?? m)
      return { mark: m.textContent || icon!.className, color, opacity, of: m.className.match(/indicator-\w+/)![0] }
    })
    // The menu's lines are buttons, which take another font than a title unless told
    const drawn = (mark: Locator) => mark.evaluate((m) => {
      const { fontFamily, fontSize, fontWeight } = getComputedStyle(m.querySelector('i') ?? m)
      return { fontFamily, fontSize, fontWeight }
    })
    const headers: number[] = []
    for (const [name, chip, mark] of [['Condition', 'Condition', '%'], ['Trig count', 'Repeats', 'fas fa-repeat'], ['Micro-timing', 'Micro-timing', 'µ'], ['Sample lock', 'Sample', 'S']]) {
      const inGrid = await look(page.locator('.indicator-filter-chip', { hasText: chip }).locator('[class*="indicator-"]').first())
      expect(inGrid.mark).toBe(mark)
      await stepCell(page, 0).click({ button: 'right' })
      expect(await look(line(page, 'Step 1', name).locator('[class*="indicator-"]')), name).toEqual(inGrid)
      const inMenu = await drawn(line(page, 'Step 1', name).locator('.trig-mark'))
      await line(page, 'Step 1', name).click()
      const title = page.getByRole('dialog').or(page.locator('.slot-picker-modal')).first().locator('h3')
      expect(await look(title.locator('[class*="indicator-"]')), name).toEqual(inGrid)
      expect(await drawn(title.locator('.trig-mark')), name).toEqual(inMenu)
      if (name !== 'Sample lock') headers.push((await page.getByRole('dialog').locator('.modal-header').boundingBox())!.height)
      await page.keyboard.press('Escape')
      await expect(title).toHaveCount(0)
    }
    // Whatever the mark, the title stands as tall
    expect(Math.max(...headers) - Math.min(...headers)).toBeLessThanOrEqual(0.5)
  })

  test('from the Rec view, a window of the trig brings that trig in sight', async ({ page }) => {
    await openEditor(page, { recTrigs: { 0: ['INAB'], 9: ['SRC3'] } })
    await page.locator('.tri-toggle-option', { hasText: /^Rec$/i }).click()
    await expect(stepCell(page, 0)).toHaveCount(0)
    // Step 10 holds a recorder trig alone
    await card(page).locator('.rec-step').nth(9).click({ button: 'right' })
    await expect(line(page, 'Step 10', 'Condition')).toBeDisabled()
    await page.keyboard.press('Escape')
    await card(page).locator('.rec-step').nth(0).click({ button: 'right' })
    await line(page, 'Step 1', 'Condition').click()
    await expect(page.getByRole('dialog', { name: 'Condition' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(stepCell(page, 0)).toBeVisible()
  })

  test('a paste brings the recorder trigs it holds in sight', async ({ page }) => {
    await openEditor(page, { recTrigs: { 9: ['INAB'] } })
    await stepCell(page, 9).click()
    await page.keyboard.press('ControlOrMeta+c')
    await page.locator('.tri-toggle-option', { hasText: /^Track$/i }).click()
    await expect(card(page).locator('.rec-step')).toHaveCount(0)
    await stepCell(page, 5).click()
    await page.keyboard.press('ControlOrMeta+v')
    await expect(card(page).locator('.rec-step').first()).toBeVisible()
  })

  test('from the Rec view: a right-click takes its step, and a clear brings the other trigs it takes in sight', async ({ page }) => {
    await openEditor(page, { recTrigs: { 0: ['INAB'], 9: ['SRC3'] } })
    await page.locator('.tri-toggle-option', { hasText: /^Rec$/i }).click()
    await expect(stepCell(page, 0)).toHaveCount(0)
    await card(page).locator('.rec-step').nth(9).click({ button: 'right' })
    // Step 10 holds a recorder trig alone, step 1 a trig too
    await line(page, 'Step 10', 'Clear').click()
    await expect.poll(async () => (await edits(page)).map((e) => e.edit)).toMatchObject([{ kind: 'trigs', track: 0, steps: [9], brush: 'erase' }])
    await expect(stepCell(page, 0)).toHaveCount(0)
    await card(page).locator('.rec-step').nth(0).click({ button: 'right' })
    await line(page, 'Step 1', 'Clear').click()
    await expect(stepCell(page, 0)).toBeVisible()
    await expect(card(page).locator('.rec-step').first()).toBeVisible()
  })

  test('a copy that fails late does not take the next one with it', async ({ page }) => {
    await openEditor(page, { copyFails: 'first' })
    await stepCell(page, 0).click()
    await page.keyboard.press('ControlOrMeta+c')
    await stepCell(page, 1).click()
    await page.keyboard.press('ControlOrMeta+c')
    await expect(page.getByText('Bank A is no longer on the card')).toBeVisible()
    await stepCell(page, 5).click()
    await page.keyboard.press('ControlOrMeta+v')
    await expect.poll(() => edits(page)).toMatchObject([{ edit: { kind: 'paste_steps', steps: [{ step: 5, stored: 'A1 0/1' }] } }])
  })

  test('a copy that cannot be read says so and holds nothing', async ({ page }) => {
    await openEditor(page, { copyFails: true })
    await stepCell(page, 0).click()
    await page.keyboard.press('ControlOrMeta+c')
    await expect(page.locator('.save-status-indicator.error')).toHaveText('Bank A is no longer on the card')
    await stepCell(page, 0).click({ button: 'right' })
    await expect(line(page, 'Step 1', 'Paste')).toBeDisabled()
    await expect(line(page, 'Step 1', 'Paste')).toHaveAttribute('title', 'No steps copied')
    // The message goes by itself
    await expect(page.locator('.save-status-indicator.error')).toHaveCount(0, { timeout: 6000 })
  })
})
