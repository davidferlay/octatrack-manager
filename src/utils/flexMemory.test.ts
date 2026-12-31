import { describe, it, expect } from 'vitest'
import { flexMemoryBytes, maxReserveSeconds } from './flexMemory'

// Page counts read on the OS: 128 slots of a 30,000 frame mono file
describe('flexMemoryBytes', () => {
  it.each([
    ['8-bit', 30_000, 8, false, 10],
    ['16-bit', 60_000, 16, false, 10],
    ['24-bit in a 16-bit memory', 90_000, 24, false, 10],
    ['16-bit in a 24-bit memory', 60_000, 16, true, 10],
    ['24-bit in a 24-bit memory', 90_000, 24, true, 15],
    ['32-bit in a 16-bit memory', 120_000, 32, false, 10],
    ['32-bit in a 24-bit memory', 120_000, 32, true, 15],
    ['8-bit in a 24-bit memory', 30_000, 8, true, 10],
    ['one frame', 2, 16, false, 1],
    ['exactly one page', 6144, 16, false, 1],
    ['a byte pair more', 6146, 16, false, 2],
    ['no audio', 0, 16, false, 0],
    ['unknown depth', 60_000, null, false, 10],
  ] as const)('%s', (_name, size, depth, flex24, pages) => {
    expect(flexMemoryBytes(size, depth, flex24)).toBe(pages * 6144)
  })
})

// Read on the OS, for 1 to 8 recorders
describe('maxReserveSeconds', () => {
  const upTo8 = (record24bit: boolean) =>
    [1, 2, 3, 4, 5, 6, 7, 8].map(n => maxReserveSeconds(n, record24bit))

  it('16-bit', () => {
    expect(upTo8(false)).toEqual([508, 254, 169, 127, 101, 84, 72, 63])
  })

  it('24-bit', () => {
    expect(upTo8(true)).toEqual([339, 169, 113, 84, 67, 56, 48, 42])
  })

  it('no recorder', () => {
    expect(maxReserveSeconds(0, false)).toBe(0)
  })
})
