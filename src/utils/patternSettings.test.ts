import { describe, it, expect } from 'vitest'
import {
  formatTempo, parseTempo, parseSteps, TRIG_QUANT_OPTIONS, isPatternEmpty,
  SPEED_LABELS, TRIG_MODE_LABELS, START_SILENT_OPTIONS, CHAIN_VALUES,
} from './patternSettings'
import type { Pattern } from '../context/ProjectsContext'

const step = (over: Record<string, boolean> = {}) => ({
  trigger: false, trigless: false, oneshot: false, plock: false, recorder: false, ...over,
})

function pattern(steps: ReturnType<typeof step>[], length = 16): Pattern {
  return { length, tracks: [{ steps }] } as unknown as Pattern
}

describe('patternSettings', () => {
  it('formats tempo tenths', () => {
    expect(formatTempo(1215)).toBe('121.5')
    expect(formatTempo(300)).toBe('30.0')
  })

  it('parses tempo into tenths within the device range', () => {
    expect(parseTempo('121.5')).toBe(1215)
    expect(parseTempo('30')).toBe(300)
    expect(parseTempo('300.0')).toBe(3000)
    for (const bad of ['29.9', '300.1', 'abc', '']) expect(parseTempo(bad)).toBeNull()
  })

  it('parses whole step counts in range', () => {
    expect(parseSteps('24', 2, 64)).toBe(24)
    for (const bad of ['1', '65', '2.5', 'x', '']) expect(parseSteps(bad, 2, 64)).toBeNull()
  })

  it('lists TRIG QUANT as the device stores it', () => {
    expect(TRIG_QUANT_OPTIONS[0]).toEqual({ code: 255, label: 'DIRECT' })
    expect(TRIG_QUANT_OPTIONS.find(o => o.code === 0)?.label).toBe('TR.LEN')
    expect(TRIG_QUANT_OPTIONS.find(o => o.code === 5)?.label).toBe('6/16')
    expect(TRIG_QUANT_OPTIONS.find(o => o.code === 16)?.label).toBe('256/16')
    expect(TRIG_QUANT_OPTIONS).toHaveLength(18)
  })

  it('exposes the other code lists', () => {
    expect(SPEED_LABELS).toEqual(['2x', '3/2x', '1x', '3/4x', '1/2x', '1/4x', '1/8x'])
    expect(TRIG_MODE_LABELS).toEqual(['ONE', 'ONE2', 'HOLD'])
    expect(START_SILENT_OPTIONS).toEqual([
      { code: 255, label: 'AUTO' }, { code: 0, label: 'NO' }, { code: 1, label: 'YES' },
    ])
    expect(CHAIN_VALUES).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  })

  it('a pattern with only recorder trigs is not empty', () => {
    const blank = Array.from({ length: 16 }, () => step())
    const rec = blank.map((s, i) => (i === 3 ? step({ recorder: true }) : s))
    expect(isPatternEmpty(pattern(rec))).toBe(false)
    expect(isPatternEmpty(pattern(blank))).toBe(true)
    const past = blank.concat(Array.from({ length: 16 }, () => step({ trigger: true })))
    expect(isPatternEmpty(pattern(past, 16))).toBe(true)
  })
})
