import { describe, it, expect } from 'vitest'
import { machineTypesForTrack, MACHINE_TYPES, fieldSpec, stepInSpec, clampToSpec, ctrlSwitch, formatSpecValue, parseSpecValue, isDeviceField, noteName, machineParamLabels, SCENE_XVOL_SPEC, SCENE_XLV_SPEC, TRACK_LEVEL_SPEC } from './partFieldSpecs'
import { FX_TYPES, getFxMainLabels, getFxSetupLabels } from './fxLabels'
import { FX_DEFAULTS } from './fxDefaults'

/**
 * The numbers asserted here are what the device itself wrote: each preset project was
 * made on the Octatrack with every field of Bank A / Part 1 / Track 4 driven to its
 * minimum, then to its maximum. They are the contract this module exists to hold.
 */
describe('ranges measured from the device', () => {
  it('stops PTCH 60 either side of centre, not at the byte edges', () => {
    const spec = fieldSpec('machine_params.ptch', 'Flex')!
    expect([spec.min, spec.max]).toEqual([4, 124])
    expect(spec.center).toBe(64)
  })

  it('gives Static and Flex the same SRC ranges', () => {
    for (const field of ['machine_params.strt', 'machine_params.rate', 'machine_setup.tstr']) {
      expect(fieldSpec(field, 'Static')).toEqual(fieldSpec(field, 'Flex'))
    }
  })

  it('holds the SRC SETUP ranges of a sample machine', () => {
    const range = (f: string) => {
      const s = fieldSpec(f, 'Static')!
      return [s.min, s.max]
    }
    expect(range('machine_setup.xloop')).toEqual([0, 3])
    expect(range('machine_setup.slic')).toEqual([0, 1])
    expect(range('machine_setup.len')).toEqual([0, 1])
    expect(range('machine_setup.rate')).toEqual([0, 1])
    expect(range('machine_setup.tstr')).toEqual([0, 3])
    expect(range('machine_setup.tsns')).toEqual([0, 127])
  })

  it('limits a Thru machine to its five inputs', () => {
    expect(fieldSpec('machine_params.in_ab', 'Thru')!.max).toBe(4)
    expect(fieldSpec('machine_params.in_cd', 'Thru')!.max).toBe(4)
    expect(fieldSpec('machine_params.vol_ab', 'Thru')!.max).toBe(127)
  })

  it('gives a Neighbor machine no SRC fields at all', () => {
    expect(fieldSpec('machine_params.ptch', 'Neighbor')).toBeNull()
    expect(fieldSpec('machine_params.vol_ab', 'Neighbor')).toBeNull()
  })

  it('will not let a Pickup machine turn timestretch off', () => {
    // The manual says timestretch cannot be disabled for a Pickup machine, the
    // device-made project stores a floor of 1, and the device offers no OFF here
    const pickup = fieldSpec('machine_setup.tstr', 'Pickup')!
    expect(pickup.min).toBe(1)
    expect(pickup.options?.map(o => o.label)).toEqual(['AUTO', 'NORM', 'BEAT'])
    expect(pickup.options?.map(o => o.value)).toEqual([1, 2, 3])
    const sampler = fieldSpec('machine_setup.tstr', 'Static')!
    expect(sampler.min).toBe(0)
    expect(sampler.options?.[0].label).toBe('OFF')
  })

  it('holds the Pickup ranges the device offers', () => {
    const range = (f: string) => {
      const s = fieldSpec(f, 'Pickup')!
      return [s.min, s.max]
    }
    expect(range('machine_params.dir')).toEqual([0, 2])   // REV PIPO FWD
    expect(range('machine_params.len')).toEqual([0, 4])   // OFF x1 x2 x4 x8
    expect(range('machine_params.op')).toEqual([0, 1])    // GAIN DUB
    expect(range('machine_params.gain')).toEqual([0, 127])
    // Nothing on a Pickup machine is left to a guessed ceiling any more
    for (const f of ['dir', 'len', 'op', 'gain', 'ptch']) {
      expect(fieldSpec(`machine_params.${f}`, 'Pickup')!.maxUnverified).toBeUndefined()
    }
  })

  it('keeps a field out of the pages a machine does not have it on', () => {
    expect(fieldSpec('machine_params.in_ab', 'Flex')).toBeNull()
    expect(fieldSpec('machine_params.strt', 'Thru')).toBeNull()
    expect(fieldSpec('machine_params.dir', 'Static')).toBeNull()
  })

  it('shares the AMP and LFO ranges across every machine', () => {
    expect(fieldSpec('atk')!.max).toBe(127)
    expect(fieldSpec('amp_setup_amp')!.max).toBe(3)
    expect(fieldSpec('amp_setup_sync')!.max).toBe(1)
    expect(fieldSpec('lfo1_pmtr')!.max).toBe(29)
    expect(fieldSpec('lfo1_wave')!.max).toBe(18)
    expect(fieldSpec('lfo1_mult')!.max).toBe(6)
    expect(fieldSpec('lfo1_trig')!.max).toBe(7)
  })

  it('treats the three LFOs identically', () => {
    for (const f of ['pmtr', 'wave', 'mult', 'trig']) {
      expect(fieldSpec(`lfo2_${f}`)).toEqual(fieldSpec(`lfo1_${f}`))
      expect(fieldSpec(`lfo3_${f}`)).toEqual(fieldSpec(`lfo1_${f}`))
    }
  })
})

describe('factory defaults', () => {
  it('matches the values a blank Part is written with', () => {
    expect(fieldSpec('machine_params.rate', 'Flex')!.default).toBe(127)
    expect(fieldSpec('machine_params.rtim', 'Flex')!.default).toBe(79)
    expect(fieldSpec('machine_setup.xloop', 'Flex')!.default).toBe(1)
    expect(fieldSpec('hold')!.default).toBe(127)
    expect(fieldSpec('vol')!.default).toBe(64)
    expect(fieldSpec('spd1')!.default).toBe(32)
    expect(fieldSpec('amp_setup_amp')!.default).toBe(1)
  })

  it('never puts a default outside its own range', () => {
    const machines = ['Static', 'Flex', 'Thru', 'Neighbor', 'Pickup']
    const fields = [
      'machine_params.ptch', 'machine_params.strt', 'machine_params.len', 'machine_params.rate',
      'machine_params.rtrg', 'machine_params.rtim', 'machine_params.in_ab', 'machine_params.vol_ab',
      'machine_params.in_cd', 'machine_params.vol_cd', 'machine_params.dir', 'machine_params.gain',
      'machine_params.op', 'machine_setup.xloop', 'machine_setup.slic', 'machine_setup.len',
      'machine_setup.rate', 'machine_setup.tstr', 'machine_setup.tsns',
      'atk', 'hold', 'rel', 'vol', 'bal', 'amp_setup_amp', 'amp_setup_sync', 'amp_setup_atck',
      'amp_setup_fx1', 'amp_setup_fx2', 'spd1', 'dep1', 'lfo1_pmtr', 'lfo1_wave', 'lfo1_mult',
      'lfo1_trig',
    ]
    for (const machine of machines) {
      for (const field of fields) {
        const spec = fieldSpec(field, machine)
        if (!spec) continue
        expect(spec.default, `${machine}.${field}`).toBeGreaterThanOrEqual(spec.min)
        expect(spec.default, `${machine}.${field}`).toBeLessThanOrEqual(spec.max)
      }
    }
  })
})

describe('fields the AMP page does not carry', () => {
  it('keeps XVOL off the page, since the device only shows it under a SCENE key', () => {
    expect(isDeviceField('xvol')).toBe(false)
    expect(fieldSpec('xvol')).toBeNull()
  })

  it('still accepts the five AMP parameters that do exist', () => {
    for (const f of ['atk', 'hold', 'rel', 'vol', 'bal']) {
      expect(isDeviceField(f)).toBe(true)
      expect(fieldSpec(f)).not.toBeNull()
    }
  })
})

describe('MIDI tracks', () => {
  it('keeps NOTE LEN and ARP LEN apart, since they are different parameters', () => {
    const note = fieldSpec('midi_notes.len')!
    const arp = fieldSpec('midi_arps.len')!
    expect(note.widget).toBe('unipolar')
    expect(arp.widget).toBe('selector')
    expect(arp.options).toHaveLength(16)
  })

  /** What a project made by the device holds on every MIDI track, and where each knob stops */
  it.each([
    ['midi_notes', { note: [0, 127, 48], vel: [0, 127, 100], len: [0, 127, 6], not2: [0, 127, 64], not3: [0, 127, 64], not4: [0, 127, 64],
      chan: [0, 16, 0], bank: [0, 128, 128], prog: [0, 128, 128], sbnk: [0, 128, 128] }],
    ['midi_arps', { tran: [0, 127, 64], leg: [0, 1, 0], mode: [0, 6, 0], spd: [0, 95, 5], rnge: [0, 7, 0], nlen: [0, 127, 6], len: [0, 15, 7], key: [0, 24, 0] }],
    ['midi_ctrl1s', { pb: [0, 127, 64], at: [0, 127, 0], cc1: [0, 127, 127], cc2: [0, 127, 0], cc3: [0, 127, 0], cc4: [0, 127, 64],
      cc1_num: [0, 127, 7], cc2_num: [0, 127, 1], cc3_num: [0, 127, 2], cc4_num: [0, 127, 10],
      pb_on: [0, 1, 0], at_on: [0, 1, 0], cc1_on: [0, 1, 0], cc2_on: [0, 1, 0], cc3_on: [0, 1, 0], cc4_on: [0, 1, 0] }],
    ['midi_ctrl2s', Object.fromEntries([5, 6, 7, 8, 9, 10].flatMap(n => [
      [`cc${n}`, [0, 127, 0]], [`cc${n}_num`, [0, 127, 66 + n]], [`cc${n}_on`, [0, 1, 0]],
    ]))],
  ])('holds the ends and the new-project value of every %s field', (section, fields) => {
    const specs = Object.keys(fields).map(f => [f, fieldSpec(`${section}.${f}`)!] as const)
    expect(Object.fromEntries(specs.map(([f, s]) => [f, [s.min, s.max, s.default]]))).toEqual(fields)
  })

  it('names the arpeggiator settings the device names', () => {
    expect(fieldSpec('midi_arps.mode')!.options?.map(o => o.label))
      .toEqual(['OFF', 'TRUE', 'UP', 'DOWN', 'CYCL', 'SHFL', 'RND'])
    expect(fieldSpec('midi_arps.rnge')!.options?.map(o => o.label))
      .toEqual(['1 OCT', '2 OCT', '3 OCT', '4 OCT', '5 OCT', '6 OCT', '7 OCT', '8 OCT'])
    const keys = fieldSpec('midi_arps.key')!
    expect(keys.options).toHaveLength(25)
    expect(keys.options![0].label).toBe('OFF')
    expect(keys.options![1].label).toBe('C MAJ')
    expect(keys.options![24].label).toBe('B MIN')
  })

  it('shows the arp speed as the multiple it is, and reads one back', () => {
    const spd = fieldSpec('midi_arps.spd')!
    expect([spd.min, spd.max]).toEqual([0, 95])
    expect(formatSpecValue(0, spd)).toBe('x1')
    expect(formatSpecValue(95, spd)).toBe('x96')
    expect(parseSpecValue('x4', spd)).toBe(3)
  })

  it('offers OFF and the sixteen MIDI channels, each stored as its own number', () => {
    const chan = fieldSpec('midi_notes.chan')!
    expect([chan.min, chan.max, chan.default]).toEqual([0, 16, 0])
    expect([0, 1, 16].map(v => formatSpecValue(v, chan))).toEqual(['OFF', '1', '16'])
  })

  it('names the note lengths the device names, on NOTE and on ARP, and numbers the rest', () => {
    for (const f of ['midi_notes.len', 'midi_arps.nlen']) {
      const spec = fieldSpec(f)!
      const shown = (raw: number) => formatSpecValue(raw, spec)
      expect([0, 3, 6, 9, 24, 60, 96, 120, 126, 127].map(shown), f)
        .toEqual(['0', '1/32', '1/16', '3/32', '1/4', '5/8', '1/1', '11/8', '6/3', 'INF'])
      expect([1, 7, 33, 125].map(shown)).toEqual(['1', '7', '33', '125'])
      // Every value can be reached, and typed back the way it reads
      for (let raw = 0; raw < 128; raw++) {
        expect(clampToSpec(raw, spec)).toBe(raw)
        expect(parseSpecValue(shown(raw), spec)).toBe(raw)
      }
    }
  })

  it('gives each CTRL control a switch, and nothing else one', () => {
    expect(ctrlSwitch('midi_ctrl1s', 'pb')).toBe('pb_on')
    expect(ctrlSwitch('midi_ctrl2s', 'cc10')).toBe('cc10_on')
    for (const [section, field] of [['midi_ctrl1s', 'cc1_num'], ['midi_notes', 'note'], ['amps', 'atk']]) {
      expect(ctrlSwitch(section, field)).toBeNull()
    }
    expect(formatSpecValue(0, fieldSpec('midi_ctrl1s.at_on')!)).toBe('OFF')
  })

  it('lets Bank, Program and Sub Bank be switched off, one past the byte', () => {
    for (const f of ['bank', 'prog', 'sbnk']) {
      const spec = fieldSpec(`midi_notes.${f}`)!
      expect(spec.max, f).toBe(128)
      expect(spec.default, f).toBe(128)
      expect(formatSpecValue(128, spec)).toBe('OFF')
      // Anything below it is the number itself
      expect(formatSpecValue(0, spec)).toBe('0')
    }
  })

  it('names a note the way a keyboard does', () => {
    expect(noteName(0)).toBe('C-1')
    expect(noteName(60)).toBe('C4')
    expect(noteName(69)).toBe('A4')
    expect(formatSpecValue(48, fieldSpec('midi_notes.note')!)).toBe('C3')
  })

  it('gives a MIDI track its own LFO targets, not the audio ones', () => {
    const midi = fieldSpec('midi_lfos.lfo1_pmtr')!
    const audio = fieldSpec('lfo1_pmtr')!
    expect(midi.options).toHaveLength(30)
    expect(midi.options![0].label).toBe('NOTE NOTE')
    expect(midi.options![6]).toEqual({ value: 12, label: 'ARP TRAN' })
    expect(audio.options![0].label).toBe('SRC P01')
    expect(midi.options).not.toEqual(audio.options)
    // Same reordering as the audio list: the second group stores above the third
    expect(midi.options![12]).toEqual({ value: 6, label: 'LFO1 SPD' })
  })

  /**
   * A target names the page it points at and the parameter on it, in the device's own
   * abbreviations - the same shape as the audio list, so neither reads as the odd one.
   * Each name has to match the label the MIDI pages actually draw, or the list points
   * at parameters by names that appear nowhere else in the editor.
   */
  it('names a MIDI LFO target the way the MIDI pages name that parameter', () => {
    const labels = fieldSpec('midi_lfos.lfo1_pmtr')!.options!.map(o => o.label)
    expect(labels.slice(0, 6)).toEqual([
      'NOTE NOTE', 'NOTE VEL', 'NOTE LEN', 'NOTE NOT2', 'NOTE NOT3', 'NOTE NOT4',
    ])
    expect(labels.slice(6, 12)).toEqual([
      'ARP TRAN', 'ARP LEG', 'ARP MODE', 'ARP SPD', 'ARP RNGE', 'ARP NLEN',
    ])
    expect(labels.slice(18, 24)).toEqual([
      'CTRL1 PB', 'CTRL1 AT', 'CTRL1 CC1', 'CTRL1 CC2', 'CTRL1 CC3', 'CTRL1 CC4',
    ])
    expect(labels.slice(24)).toEqual([
      'CTRL2 CC5', 'CTRL2 CC6', 'CTRL2 CC7', 'CTRL2 CC8', 'CTRL2 CC9', 'CTRL2 CC10',
    ])
    // Nothing is left in the long prose form the audio list never used
    expect(labels.some(l => /[a-z]/.test(l))).toBe(false)
  })

  it('keeps the MIDI targets on the values the device stores', () => {
    const byLabel = Object.fromEntries(
      fieldSpec('midi_lfos.lfo1_pmtr')!.options!.map(o => [o.label, o.value]),
    )
    // Renaming must not disturb the values: the ARP group is listed before the LFO
    // group but stored after it
    expect(byLabel['ARP TRAN']).toBe(12)
    expect(byLabel['LFO1 SPD']).toBe(6)
    expect(byLabel['CTRL1 PB']).toBe(18)
    expect(byLabel['CTRL2 CC10']).toBe(29)
  })

  it('names an LFO target after the machine the track actually runs', () => {
    // The device shows the parameter page and the parameter: SRC STRT on a Flex track
    const flex = fieldSpec('lfo1_pmtr', 'Flex')!
    expect(flex.options![1].label).toBe('SRC STRT')
    const thru = fieldSpec('lfo1_pmtr', 'Thru')!
    expect(thru.options![1].label).toBe('SRC VOL')
    expect(thru.options![0].label).toBe('SRC INAB')
    // Both still store the same value for that position
    expect(flex.options![1].value).toBe(thru.options![1].value)
  })

  it('names an effect target the way the device does, effect then parameter', () => {
    // 20 is the plate reverb, 8 the delay - both photographed on the hardware
    const spec = fieldSpec('lfo1_pmtr', 'Flex', { fx1Type: 20, fx2Type: 8 })!
    const byValue = (v: number) => spec.options!.find(o => o.value === v)!.label
    expect(byValue(18)).toBe('PLTE TIME')
    expect(byValue(20)).toBe('PLTE GATE')
    expect(byValue(24)).toBe('DEL TIME')
    expect(byValue(27)).toBe('DEL BASE')
  })

  it('marks a slot the effect does not use the way the device marks it', () => {
    // The DJ EQ leaves its second slot empty, and the device shows it as <B>
    const spec = fieldSpec('lfo1_pmtr', 'Flex', { fx1Type: 13 })!
    expect(spec.options!.find(o => o.value === 19)!.label).toBe('DJEQ <B>')
    // The spring reverb leaves its second and third empty
    const spring = fieldSpec('lfo1_pmtr', 'Flex', { fx1Type: 21 })!
    expect(spring.options!.find(o => o.value === 19)!.label).toBe('SPRG <B>')
  })

  it('marks a position the machine does not use the same way', () => {
    const names = (machine: string) => fieldSpec('lfo1_pmtr', machine)!.options!
      .filter(o => o.value < 6).map(o => o.label.slice(4))
    expect(names('Thru')).toEqual(['INAB', 'VOL', '<C>', 'INCD', 'VOL', '<F>'])
    expect(names('Pickup')).toEqual(['PTCH', 'DIR', 'LEN', '<D>', 'GAIN', 'OP'])
  })

  it('falls back to the slot when the effect is not known', () => {
    const spec = fieldSpec('lfo1_pmtr', 'Flex')!
    expect(spec.options!.find(o => o.value === 18)!.label).toBe('FX1 <A>')
  })

  it('treats the extra notes and the transpose as offsets', () => {
    for (const f of ['midi_notes.not2', 'midi_notes.not3', 'midi_notes.not4', 'midi_arps.tran']) {
      const spec = fieldSpec(f)!
      expect(spec.widget, f).toBe('bipolar')
      expect(formatSpecValue(70, spec)).toBe('+6')
      expect(formatSpecValue(58, spec)).toBe('-6')
      // An extra note at 0 is gone, and the device gives that 0 no sign
      expect(formatSpecValue(64, spec), f).toBe(f.includes('not') ? '0' : '+0')
    }
  })

  it('reads VEL 0 as OFF, and pitch bend from 0 to 127', () => {
    const vel = fieldSpec('midi_notes.vel')!
    expect([0, 1, 127].map(v => formatSpecValue(v, vel))).toEqual(['OFF', '1', '127'])
    expect(parseSpecValue('off', vel)).toBe(0)
    const pb = fieldSpec('midi_ctrl1s.pb')!
    expect([pb.widget, formatSpecValue(0, pb), formatSpecValue(127, pb)]).toEqual(['unipolar', '0', '127'])
  })

  it('gives a MIDI LFO the same named settings as an audio one', () => {
    for (const f of ['lfo1_wave', 'lfo2_mult', 'lfo3_trig', 'spd1', 'dep3']) {
      expect(fieldSpec(`midi_lfos.${f}`), f).toEqual(fieldSpec(f))
    }
    expect(formatSpecValue(3, fieldSpec('midi_lfos.lfo1_mult')!)).toBe('8X')
  })
})

describe('what a machine calls its six SRC parameters', () => {
  it('names a sample machine the way the SRC page does', () => {
    expect(machineParamLabels('Flex')).toEqual(machineParamLabels('Static'))
    expect(machineParamLabels('Flex')!.map(l => l?.split(' ')[0]))
      .toEqual(['PTCH', 'STRT', 'LEN', 'RATE', 'RTRG', 'RTIM'])
  })

  it('names a Thru machine its inputs, not a pitch', () => {
    const thru = machineParamLabels('Thru')
    expect(thru[0]).toMatch(/^INAB/)
    expect(thru[3]).toMatch(/^INCD/)
    // The two slots the device leaves empty stay empty
    expect(thru[2]).toBeNull()
    expect(thru[5]).toBeNull()
  })

  it('gives a Neighbor machine no parameters at all', () => {
    expect(machineParamLabels('Neighbor')).toEqual([null, null, null, null, null, null])
  })

  it('names a Pickup machine, skipping the slot it does not use', () => {
    const pickup = machineParamLabels('Pickup')
    expect(pickup.map(l => l?.split(' ')[0]))
      .toEqual(['PTCH', 'DIR', 'LEN', undefined, 'GAIN', 'OP'])
    expect(pickup[3]).toBeNull()
  })

  it('always answers with six positions, so a value cannot shift onto another name', () => {
    for (const m of ['Static', 'Flex', 'Thru', 'Neighbor', 'Pickup', undefined, 'Nonsense']) {
      expect(machineParamLabels(m), String(m)).toHaveLength(6)
    }
  })

  it('still shows the locks of a machine it does not recognise', () => {
    expect(machineParamLabels(undefined).every(l => l !== null)).toBe(true)
  })
})

describe('what the device showed in round 4', () => {
  it('reads LFO DEP 0 to 127, not around a centre', () => {
    const spec = fieldSpec('dep1')!
    expect(spec.widget).toBe('unipolar')
    expect([formatSpecValue(0, spec), formatSpecValue(127, spec)]).toEqual(['0', '127'])
  })

  it('reads DELAY TIME one more than it stores, in either effect slot', () => {
    expect(formatSpecValue(127, fieldSpec('fx2_param1', undefined, { fx2Type: 8 })!)).toBe('128')
    expect(formatSpecValue(0, fieldSpec('fx1_param1', undefined, { fx1Type: 8 })!)).toBe('1')
  })

  it('takes a typed DELAY TIME back the way it is shown', () => {
    const spec = fieldSpec('fx2_param1', undefined, { fx2Type: 8 })!
    expect([parseSpecValue('128', spec), parseSpecValue('1', spec)]).toEqual([127, 0])
  })

  it('leaves the first parameter of other effects as it was', () => {
    expect(formatSpecValue(127, fieldSpec('fx1_param1', undefined, { fx1Type: 4 })!)).toBe('127')
    expect(formatSpecValue(127, fieldSpec('fx1_param1', undefined, { fx2Type: 8 })!)).toBe('127')
  })
})

it('counts the recording length in steps, then MAX', () => {
  const rlen = fieldSpec('recorders.rlen')!
  expect([0, 15, 63, 64].map(v => formatSpecValue(v, rlen))).toEqual(['1', '16', '64', 'MAX'])
  expect(['1', '64', 'max'].map(t => parseSpecValue(t, rlen))).toEqual([0, 63, 64])
})

it('has the CTRL and recorder values of a new project', () => {
  const defaults = (names: string[]) => names.map(n => fieldSpec(n)!.default)
  expect(defaults(['pb', 'at', 'cc1', 'cc2', 'cc3', 'cc4'].map(n => `midi_ctrl1s.${n}`))).toEqual([64, 0, 127, 0, 0, 64])
  expect(defaults([1, 2, 3, 4].map(n => `midi_ctrl1s.cc${n}_num`))).toEqual([7, 1, 2, 10])
  expect(defaults([5, 6, 7, 8, 9, 10].map(n => `midi_ctrl2s.cc${n}_num`))).toEqual([71, 72, 73, 74, 75, 76])
  expect(formatSpecValue(fieldSpec('recorders.src3')!.default, fieldSpec('recorders.src3')!)).toBe('MAIN')
})

describe('the effect parameters', () => {
  /** A parameter by the name on its knob, in the first effect slot */
  const fx = (type: number, name: string) => {
    const [main, setup] = [getFxMainLabels(type), getFxSetupLabels(type)]
    const at = main.indexOf(name)
    return fieldSpec(at >= 0 ? `fx1_param${at + 1}` : `fx1_setup${setup.indexOf(name) + 1}`, 'Flex', { fx1Type: type })!
  }

  it.each([
    [4, 'HP', ['12dB', '24dB']], [4, 'LP', ['12dB', '24dB']], [4, 'ENV', ['BASE', 'WDTH']],
    [4, 'HOLD', ['OFF', 'ON']],
    [5, 'PHSE', ['NONE', 'L', 'R', 'L,R']], [5, 'M/S', ['OFF', 'ON']],
    [8, 'X', ['OFF', 'ON']], [8, 'TAPE', ['OFF', 'ON']], [8, 'SYNC', ['OFF', 'ON']],
    [8, 'LOCK', ['OFF', 'ON']], [8, 'PASS', ['OFF', 'ON']],
    [12, 'TYP1', ['LOW', 'PEQ', 'HIGH']], [12, 'TYP2', ['LOW', 'PEQ', 'HIGH']],
    [16, 'NUM', ['2', '4', '6', '8', '10']], [18, 'TAPS', ['1', '2', '3', '4', '5']],
    [20, 'MIXF', ['MIX', 'SEND']], [21, 'TYPE', ['1', '2', '3']], [22, 'MIXF', ['MIX', 'SEND']],
  ] as const)('effect %i offers the settings of %s the device has, and no other', (type, name, names) => {
    const spec = fx(type, name)
    expect(spec.options!.map(o => o.label)).toEqual(names)
    expect([spec.min, spec.max]).toEqual([0, names.length - 1])
  })

  it('reads the lo-fi AMPH as an angle, OFF at the bottom', () => {
    const spec = fx(28, 'AMPH')
    expect([0, 1, 2, 3, 33, 65, 127].map(v => formatSpecValue(v, spec))).toEqual(['OFF', '0°', '2°', '5°', '90°', '180°', '354°'])
    expect(['off', '0', '90', '180°', '354'].map(t => parseSpecValue(t, spec))).toEqual([0, 1, 33, 65, 127])
    expect(spec.default).toBe(0)
  })

  it("tells the filter's two Qs apart", () => {
    // MAIN has the resonance, SETUP which of the two cutoffs it applies to
    const which = fieldSpec('fx1_setup5', 'Flex', { fx1Type: 4 })!
    expect(which.options!.map(o => o.label)).toEqual(['NONE', 'HP', 'LP', 'BOTH'])
  })

  it('reads the gains and balances around a centre', () => {
    for (const [type, name] of [
      [4, 'DPTH'], [5, 'MG'], [5, 'SG'], [12, 'GN1'], [12, 'GN2'], [13, 'LOWG'], [13, 'MIDG'], [13, 'HI G'],
      [16, 'CNTR'], [16, 'FB'], [17, 'FB'], [19, 'TUNE'], [19, 'FB'], [20, 'BAL'], [21, 'BAL'], [22, 'BAL'],
    ] as const) {
      expect([0, 64, 127].map(v => formatSpecValue(v, fx(type, name))), `${type} ${name}`).toEqual(['-64', '+0', '+63'])
    }
    // The chorus' feedback is not one of them
    expect(formatSpecValue(64, fx(18, 'FB'))).toBe('64')
  })

  it('runs every other knob the whole way, 0 to 127, but the comb filter PTCH', () => {
    for (const { value: type } of FX_TYPES.filter(t => t.value !== 0)) {
      for (const name of [...getFxMainLabels(type), ...getFxSetupLabels(type)]) {
        // The filter has a Q on each page, one of them a list
        if (!name || (type === 4 && name === 'Q')) continue
        const spec = fx(type, name)
        if (spec.widget === 'selector' || spec.widget === 'toggle') continue
        expect([spec.min, spec.max], `${type} ${name}`).toEqual(type === 19 && name === 'PTCH' ? [0, 107] : [0, 127])
      }
    }
  })

  it('reads the comb filter PTCH as a note', () => {
    const ptch = fx(19, 'PTCH')
    expect([0, 26, 107].map(v => formatSpecValue(v, ptch))).toEqual(['A#0', 'C3', 'A9'])
    expect(parseSpecValue('c3', ptch)).toBe(26)
    expect(clampToSpec(127, ptch)).toBe(107)
  })

  it('has a value the effect loads with, inside its range, for every knob of every effect', () => {
    for (const { value: type } of FX_TYPES.filter(t => t.value !== 0)) {
      for (const [page, labels] of [['param', getFxMainLabels(type)], ['setup', getFxSetupLabels(type)]] as const) {
        labels.forEach((label, i) => {
          if (!label) return
          const spec = fieldSpec(`fx2_${page}${i + 1}`, 'Flex', { fx2Type: type })!
          expect(spec.maxUnverified, `${type} ${label}`).toBeUndefined()
          expect(spec.default, `${type} ${label}`).toBe(FX_DEFAULTS[type][page === 'param' ? 'main' : 'setup'][i])
          expect(clampToSpec(spec.default, spec), `${type} ${label}`).toBe(spec.default)
        })
      }
    }
  })
})

describe('fields nobody has measured yet', () => {
  it('leaves an effect parameter usable while its effect is not known', () => {
    for (const f of ['fx1_param1', 'fx2_setup3']) {
      const spec = fieldSpec(f)!
      expect(spec).not.toBeNull()
      expect([spec.min, spec.max]).toEqual([0, 127])
      expect(spec.maxUnverified).toBe(true)
    }
  })

  it('still hides a machine field the machine does not have', () => {
    // Absent is not the same as unmeasured - SRC fields are enumerated per machine
    expect(fieldSpec('machine_params.gain', 'Flex')).toBeNull()
  })
})

describe('selectors only exist where the choices are known', () => {
  it('never builds a selector on a ceiling that was never measured', () => {
    // A selector lists every value between min and max, so an unverified ceiling
    // would offer 128 entries where the device has a handful
    const machines = ['Static', 'Flex', 'Thru', 'Neighbor', 'Pickup']
    const fields = [
      'machine_params.ptch', 'machine_params.dir', 'machine_params.len', 'machine_params.gain',
      'machine_params.op', 'machine_params.in_ab', 'machine_params.in_cd', 'machine_setup.xloop',
      'machine_setup.slic', 'machine_setup.tstr', 'amp_setup_amp', 'lfo1_pmtr', 'lfo1_wave',
      'fx1_param1',
    ]
    for (const machine of machines) {
      for (const field of fields) {
        const spec = fieldSpec(field, machine)
        if (!spec) continue
        if (spec.widget === 'selector' || spec.widget === 'toggle') {
          expect(spec.maxUnverified, `${machine}.${field}`).toBeUndefined()
        }
      }
    }
  })

  it('keeps every selector short enough to be a list', () => {
    for (const field of ['machine_setup.xloop', 'machine_setup.tstr', 'amp_setup_amp',
      'lfo1_pmtr', 'lfo1_wave', 'lfo1_mult', 'lfo1_trig']) {
      const spec = fieldSpec(field, 'Flex')!
      expect(spec.max - spec.min + 1, field).toBeLessThanOrEqual(30)
    }
  })
})

describe('clamping', () => {
  const ptch = fieldSpec('machine_params.ptch', 'Flex')!

  it('pulls a value above the range down to the ceiling', () => {
    expect(clampToSpec(999, ptch)).toBe(124)
  })

  it('pulls a value below the range up to the floor', () => {
    expect(clampToSpec(0, ptch)).toBe(4)
  })

  it('leaves a value inside the range alone', () => {
    expect(clampToSpec(64, ptch)).toBe(64)
  })

  it('rounds rather than truncating toward zero', () => {
    expect(clampToSpec(64.6, ptch)).toBe(65)
  })

  it('falls back to the default rather than writing a non-number', () => {
    expect(clampToSpec(NaN, ptch)).toBe(64)
    expect(clampToSpec(Infinity, ptch)).toBe(64)
  })

  it('clamps a Thru input to its five choices', () => {
    expect(clampToSpec(9, fieldSpec('machine_params.in_ab', 'Thru')!)).toBe(4)
  })
})

describe('values the device does not show as plain numbers', () => {
  const flex = (f: string) => fieldSpec(`machine_params.${f}`, 'Flex')!

  it('counts LEN from one, as the device does', () => {
    expect(formatSpecValue(0, flex('len'))).toBe('1')
    expect(formatSpecValue(127, flex('len'))).toBe('128')
  })

  it('reads RATE either side of its centre, where it stops', () => {
    expect(formatSpecValue(0, flex('rate'))).toBe('-64')
    expect(formatSpecValue(64, flex('rate'))).toBe('+0')
    expect(formatSpecValue(127, flex('rate'))).toBe('+63')
  })

  it('counts retrigs and ends at INF', () => {
    expect(formatSpecValue(0, flex('rtrg'))).toBe('1')
    expect(formatSpecValue(126, flex('rtrg'))).toBe('127')
    expect(formatSpecValue(127, flex('rtrg'))).toBe('INF')
  })

  it('shows the retrig time as the device writes it, decimal or division', () => {
    expect(formatSpecValue(0, flex('rtim'))).toBe('0.005')
    expect(formatSpecValue(7, flex('rtim'))).toBe('1/128')
    expect(formatSpecValue(127, flex('rtim'))).toBe('8.0')
  })

  it('shows the recorder fades as the step counts the device shows', () => {
    const fin = fieldSpec('recorders.fin')!
    expect(formatSpecValue(0, fin)).toBe('0')
    // A sixteenth of a step at the bottom, whole steps higher up
    expect(formatSpecValue(1, fin)).toBe('0.063')
    expect(formatSpecValue(32, fin)).toBe('2')
    expect(formatSpecValue(112, fin)).toBe('64')
  })

  it('reads a Thru machine input volume either side of its centre', () => {
    for (const f of ['vol_ab', 'vol_cd']) {
      const spec = fieldSpec(`machine_params.${f}`, 'Thru')!
      expect(formatSpecValue(0, spec), f).toBe('-64')
      expect(formatSpecValue(64, spec), f).toBe('+0')
      expect(formatSpecValue(127, spec), f).toBe('+63')
    }
  })

  it('shows a Pickup machine GAIN in dB, from silence upward', () => {
    const gain = fieldSpec('machine_params.gain', 'Pickup')!
    expect(formatSpecValue(0, gain)).toBe('-INF')
    expect(formatSpecValue(127, gain)).toBe('11.90')
  })

  it('shows AMP HOLD as a time, ending at INF', () => {
    const hold = fieldSpec('hold')!
    expect(formatSpecValue(0, hold)).toBe('0.007')
    expect(formatSpecValue(126, hold)).toBe('128.0')
    expect(formatSpecValue(127, hold)).toBe('INF')
  })

  it('reads AMP VOL either side of its centre', () => {
    const vol = fieldSpec('vol')!
    expect(formatSpecValue(0, vol)).toBe('-64')
    expect(formatSpecValue(64, vol)).toBe('+0')
    expect(formatSpecValue(127, vol)).toBe('+63')
  })

  it('still shows the parameters that really are plain numbers', () => {
    expect(formatSpecValue(127, fieldSpec('atk')!)).toBe('127')
    // REL ends at INF
    expect(formatSpecValue(126, fieldSpec('rel')!)).toBe('126')
    expect(formatSpecValue(127, fieldSpec('rel')!)).toBe('INF')
    expect(formatSpecValue(127, flex('strt'))).toBe('127')
  })
})

describe('how a value reads', () => {
  it('shows PTCH in semitones, five steps to the semitone', () => {
    const ptch = fieldSpec('machine_params.ptch', 'Flex')!
    expect(formatSpecValue(64, ptch)).toBe('+0.0')
    expect(formatSpecValue(4, ptch)).toBe('-12.0')
    expect(formatSpecValue(124, ptch)).toBe('+12.0')
    expect(formatSpecValue(5, ptch)).toBe('-11.8')
    expect(formatSpecValue(69, ptch)).toBe('+1.0')
  })

  it('reads a typed semitone value back as the byte the device stores', () => {
    const ptch = fieldSpec('machine_params.ptch', 'Flex')!
    expect(parseSpecValue('-12', ptch)).toBe(4)
    expect(parseSpecValue('0', ptch)).toBe(64)
    expect(parseSpecValue('12.0', ptch)).toBe(124)
    expect(parseSpecValue('+12.0', ptch)).toBe(124)
    expect(parseSpecValue('-11.8', ptch)).toBe(5)
    expect(parseSpecValue('nonsense', ptch)).toBeNull()
  })

  it('shows a centred level as its distance from centre', () => {
    const bal = fieldSpec('bal')!
    expect(formatSpecValue(64, bal)).toBe('+0')
    expect(formatSpecValue(0, bal)).toBe('-64')
    expect(formatSpecValue(127, bal)).toBe('+63')
    expect(parseSpecValue('-64', bal)).toBe(0)
  })

  it('shows a plain field as its number', () => {
    expect(formatSpecValue(100, fieldSpec('atk')!)).toBe('100')
  })

  it('names every value the device names', () => {
    const name = (field: string, v: number, machine = 'Flex') =>
      formatSpecValue(v, fieldSpec(field, machine)!)
    expect(name('machine_setup.slic', 1)).toBe('ON')
    expect(name('machine_setup.xloop', 3)).toBe('PIPO')
    expect(name('machine_setup.tstr', 2)).toBe('NORM')
    expect(name('machine_setup.rate', 1)).toBe('TSTR')
    expect(name('machine_params.in_ab', 4, 'Thru')).toBe('A+B')
    expect(name('machine_params.in_cd', 2, 'Thru')).toBe('C')
    expect(name('machine_params.dir', 0, 'Pickup')).toBe('REV')
    expect(name('machine_params.op', 1, 'Pickup')).toBe('DUB')
    expect(name('machine_params.len', 4, 'Pickup')).toBe('x8')
    expect(formatSpecValue(10, fieldSpec('lfo1_wave')!)).toBe('RND')
    expect(formatSpecValue(18, fieldSpec('lfo1_wave')!)).toBe('T8')
    expect(formatSpecValue(6, fieldSpec('lfo1_mult')!)).toBe('64X')
    expect(formatSpecValue(5, fieldSpec('lfo1_trig')!)).toBe('SYNC TRIG')
    expect(formatSpecValue(2, fieldSpec('amp_setup_amp')!)).toBe('R+T')
  })

  it('names SETUP LEN after whether slices are switched on', () => {
    const off = fieldSpec('machine_setup.len', 'Flex', { slic: 0 })!
    const on = fieldSpec('machine_setup.len', 'Flex', { slic: 1 })!
    expect(off.options?.map(o => o.label)).toEqual(['OFF', 'TIME'])
    expect(on.options?.map(o => o.label)).toEqual(['SLIC', 'TIME'])
  })

  it('lists the LFO targets in the device order while storing their own values', () => {
    const spec = fieldSpec('lfo1_pmtr')!
    expect(spec.options).toHaveLength(30)
    // The AMP targets come before the LFO ones in the list, but store higher values
    expect(spec.options![6]).toEqual({ value: 12, label: 'AMP ATK' })
    expect(spec.options![12]).toEqual({ value: 6, label: 'LFO1 SPD' })
    expect(formatSpecValue(17, spec)).toBe('AMP XVOL')
    expect(formatSpecValue(9, spec)).toBe('LFO1 DEP')
    // Every raw value 0-29 is reachable exactly once
    expect([...new Set(spec.options!.map(o => o.value))].sort((a, b) => a - b))
      .toEqual(Array.from({ length: 30 }, (_, i) => i))
  })
})

describe('which machines a track can run', () => {
  it('lists the five in the order the device lists them', () => {
    expect(MACHINE_TYPES).toEqual(['Static', 'Flex', 'Thru', 'Neighbor', 'Pickup'])
  })

  /**
   * A Neighbor machine takes its audio from the track before it. T1 and T5 are the
   * first of their group and have none, so the device refuses it there (manual A.4).
   */
  it('withholds Neighbor from the tracks that have no neighbour', () => {
    for (const track of [0, 4]) {
      expect(machineTypesForTrack(track), `T${track + 1}`).not.toContain('Neighbor')
      expect(machineTypesForTrack(track)).toHaveLength(4)
    }
  })

  it('offers Neighbor on every other track', () => {
    for (const track of [1, 2, 3, 5, 6, 7]) {
      expect(machineTypesForTrack(track), `T${track + 1}`).toContain('Neighbor')
      expect(machineTypesForTrack(track)).toHaveLength(5)
    }
  })

  it('keeps the device order whichever track it is', () => {
    expect(machineTypesForTrack(0)).toEqual(['Static', 'Flex', 'Thru', 'Pickup'])
    expect(machineTypesForTrack(1)).toEqual(MACHINE_TYPES)
  })

  it('gives every machine it offers a set of SRC fields, or none on purpose', () => {
    // Neighbor is the one with none - it has no parameters of its own
    for (const machine of MACHINE_TYPES) {
      const ptch = fieldSpec('machine_params.ptch', machine)
      if (machine === 'Thru' || machine === 'Neighbor') expect(ptch, machine).toBeNull()
      else expect(ptch, machine).not.toBeNull()
    }
  })
})

/** XVOL and XLV hold MIN or MAX and nothing between, so neither stepping nor clamping stops there. */
describe('values a field cannot hold', () => {
  it('steps from one end to the other', () => {
    expect(stepInSpec(0, 1, SCENE_XVOL_SPEC)).toBe(127)
    expect(stepInSpec(127, -1, SCENE_XVOL_SPEC)).toBe(0)
  })

  it('stops at each end rather than running off', () => {
    expect(stepInSpec(0, -1, SCENE_XVOL_SPEC)).toBe(0)
    expect(stepInSpec(127, 1, SCENE_XVOL_SPEC)).toBe(127)
  })

  it('pulls a value in between onto the nearer end', () => {
    expect([1, 60, 70, 999].map(v => clampToSpec(v, SCENE_XVOL_SPEC))).toEqual([0, 0, 127, 127])
  })

  it('moves one at a time where there are no gaps', () => {
    const atk = fieldSpec('atk')!
    expect(stepInSpec(20, 1, atk)).toBe(21)
    expect(stepInSpec(20, -1, atk)).toBe(19)
  })

  it('stops on every RTIM value, as the device knob does', () => {
    const rtim = fieldSpec('machine_params.rtim', 'Flex')!
    for (let v = 0; v < 127; v++) {
      expect(stepInSpec(v, 1, rtim)).toBe(v + 1)
      expect(clampToSpec(v, rtim)).toBe(v)
    }
  })
})

/**
 * XLV and XVOL are the two parameters only a scene can set, and neither is a level
 * despite looking like one. The manual gives each exactly two settings, and the bytes
 * in real projects agree: across every bank of the projects to hand, these two hold
 * only 0, 127, or the 255 that means the scene does not touch them.
 */
describe('the two volume parameters only a scene can set', () => {
  const both = [
    ['XVOL', SCENE_XVOL_SPEC],
    ['XLV', SCENE_XLV_SPEC],
  ] as const

  it('offers MIN and MAX, and nothing else', () => {
    for (const [name, spec] of both) {
      expect(formatSpecValue(0, spec), name).toBe('MIN')
      expect(formatSpecValue(127, spec), name).toBe('MAX')
    }
  })

  it('treats anything between as a value the device would not produce', () => {
    for (const [name, spec] of both) {
      // Everything in between lands on one end or the other
      for (const raw of [1, 32, 63, 64, 65, 96, 126]) {
        expect([0, 127], `${name} ${raw}`).toContain(clampToSpec(raw, spec))
      }
    }
  })

  it('steps between the two settings rather than through the numbers', () => {
    for (const [name, spec] of both) {
      expect(stepInSpec(0, 1, spec), name).toBe(127)
      expect(stepInSpec(127, -1, spec), name).toBe(0)
      // Each end holds, rather than wrapping round
      expect(stepInSpec(127, 1, spec), name).toBe(127)
      expect(stepInSpec(0, -1, spec), name).toBe(0)
    }
  })

  it('reads back the name it shows', () => {
    for (const [name, spec] of both) {
      expect(parseSpecValue('MIN', spec), name).toBe(0)
      expect(parseSpecValue('max', spec), name).toBe(127)
      expect(parseSpecValue(' Min ', spec), name).toBe(0)
    }
  })

  it('still takes a plain number, which lands on the nearer setting', () => {
    expect(clampToSpec(parseSpecValue('127', SCENE_XLV_SPEC)!, SCENE_XLV_SPEC)).toBe(127)
    expect(clampToSpec(parseSpecValue('0', SCENE_XLV_SPEC)!, SCENE_XLV_SPEC)).toBe(0)
  })

  it('leaves a parameter that really is a level alone', () => {
    // AMP VOL next door runs the whole way, so the two must not be confused
    const vol = fieldSpec('vol', 'Flex')!
    expect(clampToSpec(64, vol)).toBe(64)
    expect(parseSpecValue('MIN', vol)).toBeNull()
  })
})

/**
 * The two levels in the track header, which the device keeps per Part. Unlike the
 * scene-only pair above, these really are levels - the byte stored is the number shown.
 */
describe('the Track and Cue levels', () => {
  it('runs the whole byte, as the device min and max projects do', () => {
    expect([TRACK_LEVEL_SPEC.min, TRACK_LEVEL_SPEC.max]).toEqual([0, 127])
  })

  it('comes up where a factory bank comes up', () => {
    expect(TRACK_LEVEL_SPEC.default).toBe(108)
  })

  it('shows the number the device stores, with nothing in between to step over', () => {
    expect(formatSpecValue(108, TRACK_LEVEL_SPEC)).toBe('108')
    expect(formatSpecValue(0, TRACK_LEVEL_SPEC)).toBe('0')
    expect(formatSpecValue(127, TRACK_LEVEL_SPEC)).toBe('127')
  })

  it('reads a typed number back as itself', () => {
    expect(parseSpecValue('64', TRACK_LEVEL_SPEC)).toBe(64)
  })

  it('refuses something that is not a number', () => {
    expect(parseSpecValue('loud', TRACK_LEVEL_SPEC)).toBeNull()
    expect(parseSpecValue('', TRACK_LEVEL_SPEC)).toBeNull()
  })

  it('names neither end, because the device shows neither as a name', () => {
    expect(parseSpecValue('MIN', TRACK_LEVEL_SPEC)).toBeNull()
    expect(parseSpecValue('MAX', TRACK_LEVEL_SPEC)).toBeNull()
  })

  it('holds a typed value inside the range', () => {
    expect(clampToSpec(200, TRACK_LEVEL_SPEC)).toBe(127)
    expect(clampToSpec(-5, TRACK_LEVEL_SPEC)).toBe(0)
    expect(clampToSpec(64, TRACK_LEVEL_SPEC)).toBe(64)
  })

  it('steps one at a time, and stops at each end', () => {
    expect(stepInSpec(100, 1, TRACK_LEVEL_SPEC)).toBe(101)
    expect(stepInSpec(100, -1, TRACK_LEVEL_SPEC)).toBe(99)
    expect(stepInSpec(127, 1, TRACK_LEVEL_SPEC)).toBe(127)
    expect(stepInSpec(0, -1, TRACK_LEVEL_SPEC)).toBe(0)
  })
})
