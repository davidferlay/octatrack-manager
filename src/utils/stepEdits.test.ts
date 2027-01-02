import { describe, it, expect } from 'vitest'
import { audioLocks, midiLocks, midiTrack, step, track } from './stepFixtures'
import { lockByte } from './stepDetails'
import {
  CONDITIONS, MICRO_OFFSETS, addableLocks, conditionCode, ctrlOff, editTargets, isReadOnly, microLabel, microOffset,
  sampleLockOptions,
} from './stepEdits'
import type { FieldSpec } from './partFieldSpecs'
import conditionNames from './trigConditions.fixtures.json'

describe('step edit tables', () => {
  it('condition codes follow the device order', () => {
    expect(CONDITIONS).toHaveLength(65)
    expect([CONDITIONS[0], CONDITIONS[1], CONDITIONS[2], CONDITIONS[8]]).toEqual(['OFF', 'Fill', 'NotFill', 'Not1st'])
    expect([CONDITIONS[9], CONDITIONS[29], CONDITIONS[30], CONDITIONS[64]]).toEqual(['1%', '99%', '1:2', '8:8'])
    expect(conditionCode('NotFill')).toBe(2)
    expect(conditionCode(null)).toBe(0)
  })

  it('every condition has the name and the code the bank reader gives it', () => {
    // The Rust tests write each code of this same list and read its name back
    expect(CONDITIONS).toEqual(conditionNames)
    expect(conditionNames.map(conditionCode)).toEqual(conditionNames.map((_, code) => code))
  })

  it('every micro-timing reads back as the offset it came from, and an unknown one as none', () => {
    for (const offset of MICRO_OFFSETS) expect(microOffset(microLabel(offset)), String(offset)).toBe(offset)
    expect(microOffset('+1/7')).toBe(0)
  })

  it('micro-timing labels read as the reader writes them', () => {
    expect([-23, -22, -1, 0, 2, 3, 12, 23].map(microLabel))
      .toEqual(['-23/384', '-11/192', '-1/384', 'ON GRID', '+1/192', '+1/128', '+1/32', '+23/384'])
    expect(MICRO_OFFSETS).toHaveLength(47)
    expect(microOffset('+1/32')).toBe(12)
    expect(microOffset(null)).toBe(0)
  })
})

describe('editTargets', () => {
  it('only steps holding a trig inside the pattern are edited', () => {
    const steps = [step(0), step(1, { trigger: true }), step(2, { plock: true }), step(20, { trigger: true })]
    expect(editTargets(steps, 16).map((s) => s.step)).toEqual([1, 2])
  })
})

describe('lockByte', () => {
  it('lock bytes are read at their record position', () => {
    const a = step(0, {
      trigger: true,
      audio_plocks: audioLocks({ machine: { param1: 4 }, amp: { vol: 100 }, fx2: [7, null, null, null, null, null] }),
    })
    expect([0, 15, 24, 1].map((p) => lockByte(a, p, false))).toEqual([4, 100, 7, null])
    const m = step(0, {
      trigger: true,
      midi_plocks: midiLocks({ midi: { note: 72, vel: 90 }, ctrl2: [1, null, null, null, null, null] }),
    })
    expect([0, 1, 24, 2].map((p) => lockByte(m, p, true))).toEqual([72, 90, 1, null])
    expect(lockByte(step(0, { trigger: true }), 0, false)).toBeNull()
  })
})

describe('addableLocks', () => {
  it('Add P-Lock offers what is not locked on every target, at the part value', () => {
    const a = step(0, { trigger: true, audio_plocks: audioLocks({ machine: { param1: 4 }, amp: { vol: 100 } }) })
    const b = step(1, { trigger: true, audio_plocks: audioLocks({ amp: { vol: 50 } }) })
    const add = addableLocks([a, b], track())
    expect(add).toContainEqual({ page: 'SRC', label: 'PTCH (Pitch)', position: 0, value: 40 })
    expect(add).toContainEqual({ page: 'AMP', label: 'ATK (Attack)', position: 12, value: 52 })
    expect(add.map((l) => l.position)).not.toContain(15)
  })

  it('Add P-Lock leaves out read-only and missing parameters', () => {
    const s = step(0, { trigger: true })
    const audio = addableLocks([s], track({ fx1_type: 0 })).map((l) => l.position)
    expect(audio.filter((p) => p >= 18 && p < 24)).toEqual([])
    expect(audio).not.toContain(17)
    expect(audio).toContain(24)
    const midi = addableLocks([s], midiTrack()).map((l) => l.position)
    // The notes, LEN, then VEL; every page, a CTRL control the part has off included
    expect(midi.slice(0, 6)).toEqual([0, 3, 4, 5, 2, 1])
    expect([...midi].sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i))
    const neighbor = addableLocks([s], track({ machine_type: 'Neighbor' }))
    expect(neighbor.filter((l) => l.page === 'SRC')).toEqual([])
  })

  it('Pickup parameters stay read-only, no MIDI lock does', () => {
    const s = step(0, { trigger: true })
    const spec: FieldSpec = { min: 0, max: 127, default: 0, widget: 'unipolar' }
    // Manual A.5: Pickup machine parameters can not be locked
    const pickup = track({ machine_type: 'Pickup' })
    expect([0, 1, 2, 3, 4, 5].map((p) => isReadOnly(pickup, p, spec))).toEqual(Array(6).fill(true))
    expect(isReadOnly(pickup, 15, spec)).toBe(false)
    expect(addableLocks([s], pickup).filter((l) => l.page === 'SRC')).toEqual([])
    for (const p of [2, 17, 18, 29]) expect(isReadOnly(midiTrack(), p, spec)).toBe(false)
  })

  it('knows the CTRL controls the linked part has off', () => {
    const on = midiTrack({ ctrl_on: [false, true, ...Array<boolean>(9).fill(true), false] })
    expect([17, 18, 19, 28, 29].map((p) => ctrlOff(on, p))).toEqual([false, true, false, false, true])
    // An older mock without the switches, and an audio track's FX pages
    expect(ctrlOff(midiTrack(), 18)).toBe(false)
    expect(ctrlOff(track({ ctrl_on: [] }), 18)).toBe(false)
  })
})

describe('sampleLockOptions', () => {
  const slot = (slot_id: number, path: string | null) => ({ slot_id, path }) as never
  const slots = {
    static_slots: [slot(1, 'AUDIO/hat.wav')],
    flex_slots: [slot(1, '../AUDIO/kick.wav'), slot(2, null)],
  }

  it('sample lock lists the pool of the track machine', () => {
    expect(sampleLockOptions(track(), slots)).toEqual([
      { value: null, label: 'TRK DEFAULT' }, { value: 1, label: '1 kick.wav' }, { value: 2, label: '2' },
    ])
    expect(sampleLockOptions(track({ machine_type: 'Static' }), slots)).toEqual([
      { value: null, label: 'TRK DEFAULT' }, { value: 1, label: '1 hat.wav' },
    ])
    for (const machine_type of ['Thru', 'Neighbor', 'Pickup']) {
      expect(sampleLockOptions(track({ machine_type }), slots)).toBeNull()
    }
    expect(sampleLockOptions(midiTrack(), slots)).toBeNull()
  })
})
