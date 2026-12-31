import { describe, it, expect } from 'vitest'
import { formatBytes, formatMixerLevel, formatMetronomePitch, formatSlotGain, formatTempo, formatPcChannel } from './format'

describe('formatBytes', () => {
  it('formats 0 bytes', () => {
    expect(formatBytes(0)).toBe('0 B')
  })

  it('formats bytes', () => {
    expect(formatBytes(500)).toBe('500 B')
  })

  it('formats kilobytes', () => {
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
  })

  it('formats megabytes', () => {
    expect(formatBytes(1048576)).toBe('1 MB')
    expect(formatBytes(52428800)).toBe('50 MB')
  })

  it('formats gigabytes', () => {
    expect(formatBytes(1073741824)).toBe('1 GB')
    expect(formatBytes(1395864371)).toBe('1.3 GB')
  })

  it('drops trailing .0', () => {
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(1048576)).toBe('1 MB')
  })
})

describe('formatMixerLevel', () => {
  it('shows the default raw value (64) as +0', () => {
    expect(formatMixerLevel(64)).toBe('+0')
  })

  it('shows a positive offset with a leading +', () => {
    expect(formatMixerLevel(127)).toBe('+63')
  })

  it('shows a negative offset with a leading -', () => {
    expect(formatMixerLevel(0)).toBe('-64')
  })
})

describe('formatMetronomePitch', () => {
  it('shows the factory default (raw 12) as C6', () => {
    expect(formatMetronomePitch(12)).toBe('C6')
  })

  it('shows raw 0 as C5', () => {
    expect(formatMetronomePitch(0)).toBe('C5')
  })

  it('shows a sharp note', () => {
    expect(formatMetronomePitch(1)).toBe('C#5')
  })
})

describe('formatSlotGain', () => {
  it('shows the resting value as unity, not as 48', () => {
    expect(formatSlotGain(48)).toBe('0.0')
  })

  it('spans the device range of -24 to +24 dB', () => {
    expect(formatSlotGain(0)).toBe('-24.0')
    expect(formatSlotGain(96)).toBe('+24.0')
  })

  it('steps in half a decibel, as the device does', () => {
    expect(formatSlotGain(49)).toBe('+0.5')
    expect(formatSlotGain(47)).toBe('-0.5')
  })

  it('signs a boost so it cannot be read as a cut', () => {
    expect(formatSlotGain(60)).toBe('+6.0')
    expect(formatSlotGain(36)).toBe('-6.0')
  })
})

// Read on the OS from the TEMPOx24 of a project
describe('formatTempo', () => {
  it.each([[2880, '120.0'], [2891, '120.4'], [2899, '120.7'], [3027, '126.1']])('%i / 24 reads %s', (x24, text) => {
    expect(formatTempo(x24 / 24)).toBe(text)
  })
})

describe('formatPcChannel', () => {
  it.each([[-1, 'Auto'], [0, 'Ch 1'], [1, 'Ch 2'], [15, 'Ch 16']])('%i reads %s', (raw, text) => {
    expect(formatPcChannel(raw)).toBe(text)
  })
})
