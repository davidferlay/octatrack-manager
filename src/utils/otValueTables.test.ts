import { describe, it, expect } from 'vitest'
import { AMP_HOLD, NOTE_LENGTH, RETRIG_COUNT, RETRIG_TIME, PICKUP_GAIN, RECORD_FADE } from './otValueTables'

/**
 * These tables are generated from the device's own value list, so the tests here
 * guard the shape rather than restate every entry: a regeneration that truncated a
 * table, shifted it, or lost its end markers would show up as one of these failing.
 *
 * The spot values are ones read off photographs of the hardware.
 */
describe('AMP_HOLD', () => {
  it('covers every value the byte can hold', () => {
    expect(AMP_HOLD).toHaveLength(128)
    expect(AMP_HOLD.every(v => typeof v === 'string' && v.length > 0)).toBe(true)
  })

  it('runs from the shortest hold to an infinite one', () => {
    expect(AMP_HOLD[0]).toBe('0.007')
    expect(AMP_HOLD[126]).toBe('128.0')
    expect(AMP_HOLD[127]).toBe('INF')
  })

  it('never goes backwards before its infinite end', () => {
    const numbers = AMP_HOLD.slice(0, 127).map(Number)
    expect(numbers.every(n => Number.isFinite(n))).toBe(true)
    for (let i = 1; i < numbers.length; i++) {
      expect(numbers[i], `step ${i}`).toBeGreaterThanOrEqual(numbers[i - 1])
    }
  })
})

describe('NOTE_LENGTH', () => {
  it('names a length by its share of a bar, 96 being a whole one', () => {
    expect(NOTE_LENGTH).toHaveLength(128)
    const named = NOTE_LENGTH.flatMap((name, raw) => (name.includes('/') ? [[raw, name] as const] : []))
    expect(named.map(([raw]) => raw)).toEqual([3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 36, 42, 48, 54, 60, 72, 84, 96, 108, 120, 126])
    for (const [raw, name] of named) {
      // The two names the device itself gets wrong
      if (raw === 120 || raw === 126) continue
      const [above, below] = name.split('/').map(Number)
      expect((above / below) * 96, name).toBe(raw)
    }
    expect([NOTE_LENGTH[120], NOTE_LENGTH[126], NOTE_LENGTH[127]]).toEqual(['11/8', '6/3', 'INF'])
  })
})

describe('RETRIG_COUNT', () => {
  it('covers every value the byte can hold', () => {
    expect(RETRIG_COUNT).toHaveLength(128)
  })

  it('counts from one, a step ahead of the stored value, and ends at INF', () => {
    expect(RETRIG_COUNT[0]).toBe('1')
    expect(RETRIG_COUNT[1]).toBe('2')
    expect(RETRIG_COUNT[126]).toBe('127')
    expect(RETRIG_COUNT[127]).toBe('INF')
  })
})

describe('RETRIG_TIME', () => {
  it('covers every value the byte can hold', () => {
    expect(RETRIG_TIME).toHaveLength(128)
    // The knob stops on each of these, though the three decimals make neighbours read alike
    expect([0, 1, 2, 3, 4, 5, 6].map(raw => RETRIG_TIME[raw]))
      .toEqual(['0.005', '0.005', '0.005', '0.006', '0.006', '0.006', '0.007'])
  })

  /**
   * The settings are a geometric series - each about 1.059 times the one before - so
   * they have to climb with the raw value throughout. This is what catches a mistyped
   * entry: the source table gave raw 93 twice and nothing for 95, which showed up here
   * as 1.259 sitting before 1.189.
   */
  it('climbs all the way up, with no value out of order', () => {
    const asNumber = (label: string) => {
      const [top, bottom] = label.split('/')
      return bottom ? Number(top) / Number(bottom) : Number(top)
    }
    for (let raw = 1; raw < RETRIG_TIME.length; raw++) {
      const [before, after] = [RETRIG_TIME[raw - 1], RETRIG_TIME[raw]]
      expect(asNumber(after), `raw ${raw} (${after}) after ${before}`)
        .toBeGreaterThanOrEqual(asNumber(before))
    }
  })

  it('keeps the two entries the source table got wrong', () => {
    expect(RETRIG_TIME[93]).toBe('1.122')
    expect(RETRIG_TIME[95]).toBe('1.259')
  })

  it('mixes decimals with note divisions, as the device does', () => {
    expect(RETRIG_TIME[0]).toBe('0.005')
    expect(RETRIG_TIME[7]).toBe('1/128')
    expect(RETRIG_TIME[127]).toBe('8.0')
    const labels = [...RETRIG_TIME]
    expect(labels.some(l => l.includes('/'))).toBe(true)
    expect(labels.some(l => /^\d+\.\d+$/.test(l))).toBe(true)
  })
})

describe('PICKUP_GAIN', () => {
  it('covers every value the byte can hold', () => {
    expect(PICKUP_GAIN).toHaveLength(128)
  })

  it('runs from silence up to about twelve decibels', () => {
    expect(PICKUP_GAIN[0]).toBe('-INF')
    expect(PICKUP_GAIN[127]).toBe('11.90')
  })

  it('rises once past silence', () => {
    const numbers = PICKUP_GAIN.slice(1).map(Number)
    for (let i = 1; i < numbers.length; i++) {
      expect(numbers[i], `step ${i}`).toBeGreaterThan(numbers[i - 1])
    }
  })
})

describe('RECORD_FADE', () => {
  it('covers the recorder fade range', () => {
    expect(RECORD_FADE).toHaveLength(113)
  })

  it('counts sequencer steps, in sixteenths below the first whole one', () => {
    expect(RECORD_FADE[0]).toBe('0')
    expect(RECORD_FADE[1]).toBe('0.063')
    expect(RECORD_FADE[32]).toBe('2')
    expect(RECORD_FADE[112]).toBe('64')
  })

  it('never goes backwards', () => {
    const numbers = RECORD_FADE.map(Number)
    expect(numbers.every(n => Number.isFinite(n))).toBe(true)
    for (let i = 1; i < numbers.length; i++) {
      expect(numbers[i], `step ${i}`).toBeGreaterThanOrEqual(numbers[i - 1])
    }
  })
})
