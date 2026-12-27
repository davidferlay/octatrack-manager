import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Pattern } from '../context/ProjectsContext'
import {
  CHAIN_VALUES,
  SPEED_LABELS,
  START_SILENT_OPTIONS,
  TRIG_MODE_LABELS,
  TRIG_QUANT_OPTIONS,
  formatTempo,
  parseSteps,
  parseTempo,
  type PatternEdit,
} from '../utils/patternSettings'
import { formatChainAfter } from '../utils/chainAfter'
import { PickerButton } from './PickerModal'
import { direction, useWheelStep } from '../utils/wheelStep'

interface PatternSettingsBlockProps {
  pattern: Pattern
  patternIndex: number
  /** 4 entries, '' when a part has no name */
  partNames: string[]
  isEditMode: boolean
  patternTempoEnabled: boolean
  onEdit: (edit: PatternEdit) => void
  /** Switches the whole project between PATTERN (true) and PROJECT tempo mode */
  onTempoModeChange: (pattern: boolean) => void
}

/** Widest value of each field, in characters: its box keeps this width in View and Edit mode, so switching moves nothing */
const CHARS = {
  scaleMode: 9, // PER TRACK
  length: 4, // 1024
  speed: 4, // 3/4x
  tempo: 5, // 300.0
  yesNo: 3,
  chainAfter: 6, // 256/16
  steps: 2,
  startSilent: 4, // AUTO
  trigMode: 4, // ONE2
  trigQuant: 6, // DIRECT
}

/** The tempo source icon's box: the same size in View and Edit mode */
const TEMPO_SOURCE_BOX = { width: 'calc(1.25em + 1rem + 2px)' }

/** Which tempo plays, what that means, and in Edit mode what a click does (one setting for the whole project) */
export function tempoSourceTitle(patternTempo: boolean, isEditMode: boolean): string {
  const lines = patternTempo
    ? ['Pattern tempo in use', 'Each pattern plays at its own tempo']
    : ['Project tempo in use', 'Every pattern plays at the project tempo; this one stays stored']
  if (isEditMode) {
    lines.push(patternTempo
      ? 'Click to switch the whole project to the project tempo'
      : 'Click to switch the whole project to pattern tempos')
  }
  return lines.join('\n')
}

/** Room for the padding, a list's caret and the border; a card header's .no-list badges leave out the caret's */
const boxWidth = (chars: number) => ({ width: `calc(${chars}ch + var(--value-room, 2rem) + 2px)` })

/** A value as View mode shows it, in the box its control takes in Edit mode */
function Value({ chars, className = '', children }: { chars: number; className?: string; children: ReactNode }) {
  return <span className={`setting-value ${className}`} style={boxWidth(chars)}>{children}</span>
}

const na = (chars: number) => <Value chars={chars} className="setting-na">-</Value>

/** The pattern as last read: a new one each time the bank is read again, whether this control wrote to it or not */
const Fresh = createContext<unknown>(null)

/** How long the wheel or a drag rests before its last step is written: one write, and one Undo step, per burst, as in the Parts editor */
const STEP_SETTLE_MS = 500

/** Sends the last value it was given once STEP_SETTLE_MS pass without another */
function useSettle(send: (n: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<number | null>(null)
  const latest = useRef(send)
  latest.current = send
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const n = pending.current
    pending.current = null
    if (n !== null) latest.current(n)
  }, [])
  // Leaving Edit mode, or the pattern, writes the steps still waiting rather than dropping them
  useEffect(() => flush, [flush])
  return {
    hold: (n: number) => {
      pending.current = n
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, STEP_SETTLE_MS)
    },
    cancel: () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      pending.current = null
    },
    waiting: () => timer.current !== null,
  }
}

/**
 * The value a list or an on/off box shows: a pick or a click writes at once, a step of the
 * wheel or a drag shows at once and is written once the steps rest. Fresh data shows what the
 * file holds again, unless steps are still waiting.
 */
function useStepped(stored: number, commit: (n: number) => void) {
  const fresh = useContext(Fresh)
  const [draft, setDraftState] = useState<number | null>(null)
  // Read by steps that come faster than renders: a drag takes several in one move
  const draftRef = useRef<number | null>(null)
  const storedRef = useRef(stored)
  storedRef.current = stored
  const setDraft = (n: number | null) => {
    draftRef.current = n
    setDraftState(n)
  }
  const send = (n: number) => {
    if (n !== storedRef.current) commit(n)
    else setDraft(null)
  }
  const settle = useSettle(send)
  useEffect(() => {
    if (!settle.waiting()) setDraft(null)
  }, [stored, fresh]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    shown: draft ?? stored,
    current: () => draftRef.current ?? storedRef.current,
    step: (n: number) => {
      setDraft(n)
      settle.hold(n)
    },
    pick: (n: number) => {
      settle.cancel()
      setDraft(n)
      send(n)
    },
  }
}

/**
 * Text field that writes on Enter or blur only when the typed value parses and differs; otherwise
 * shows the stored value again. The wheel, or a drag up and down, steps it inside the range parse accepts.
 */
function NumberField({ label, chars, value, format, parse, step = 1, onCommit, disabled }: {
  label: string
  chars: number
  value: number
  format: (n: number) => string
  parse: (text: string) => number | null
  /** What one notch of the wheel adds, in stored units */
  step?: number
  onCommit: (n: number) => void
  disabled?: boolean
}) {
  /** Changes whenever fresh data arrives, so a draft left by a refused write is dropped; what is being typed in the field is kept */
  const fresh = useContext(Fresh)
  const stored = format(value)
  const [text, setTextState] = useState(stored)
  const textRef = useRef(stored)
  const setText = (t: string) => {
    textRef.current = t
    setTextState(t)
  }
  const valueRef = useRef(value)
  valueRef.current = value
  const input = useRef<HTMLInputElement | null>(null)
  const shown = useRef(stored)
  /** Sent and not typed in since: the next fresh data shows what the file holds, even with the field entered again */
  const committed = useRef(false)

  const send = (n: number) => {
    if (n !== valueRef.current) {
      committed.current = true
      onCommit(n)
    } else setText(format(valueRef.current))
  }
  const settle = useSettle(send)

  // A new stored value always shows. Fresh data with the same value shows it again, but not over
  // what is being typed here: leaving one field for another writes the first while the second is
  // typed in. Steps of the wheel still waiting to be written keep showing too.
  useEffect(() => {
    const changed = stored !== shown.current
    shown.current = stored
    if (settle.waiting()) return
    if (changed || committed.current || document.activeElement !== input.current) setText(stored)
    committed.current = false
  }, [stored, fresh]) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    settle.cancel()
    const parsed = parse(textRef.current)
    if (parsed !== null) send(parsed)
    else setText(stored)
  }

  const wheelRef = useWheelStep(disabled ? null : (by) => {
    const next = parse(format((parse(textRef.current) ?? valueRef.current) + by * step))
    // Past either end of the range
    if (next === null) return
    committed.current = false
    setText(format(next))
    settle.hold(next)
  }, '.setting-value')
  const ref = useCallback((node: HTMLInputElement | null) => {
    input.current = node
    return wheelRef(node)
  }, [wheelRef])

  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      className="setting-value setting-editable"
      style={boxWidth(chars)}
      aria-label={label}
      value={text}
      disabled={disabled}
      onChange={(e) => { committed.current = false; setText(e.target.value) }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}

function Select({ label, icon, chars, value, options, cross, columns, className = 'setting-value', tooltip, text, onChange }: {
  label: string
  /** The picker's title icon */
  icon: string
  /** Without it the box is as wide as its text */
  chars?: number
  value: number
  options: { value: number; text: string; icon?: string; group?: string }[]
  /** The four Parts, in the device's cross */
  cross?: boolean
  /** The picker's cards a line */
  columns?: number
  className?: string
  tooltip?: string
  /** What the box reads, when not its option's text */
  text?: (n: number) => string
  onChange: (n: number) => void
}) {
  const v = useStepped(value, onChange)
  const latest = useRef({ v, options })
  latest.current = { v, options }
  // The wheel walks the list as it does everywhere in the app, but a burst is written once
  // rather than once per notch: here every write is a bank write and an Undo step
  const wheelRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return
    const onWheel = (e: WheelEvent) => {
      const { v, options } = latest.current
      const by = direction(e)
      const next = options[options.findIndex((o) => o.value === v.current()) + by]
      // Nothing left to step to, so the wheel goes back to being the page's
      if (!by || !next) return
      // Also keeps the app-wide stepping from writing this notch on its own
      e.preventDefault()
      v.step(next.value)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <PickerButton
      ref={wheelRef} label={label} icon={icon} cross={cross} columns={columns} tooltip={tooltip}
      className={`${className} setting-editable setting-select`} style={chars ? boxWidth(chars) : undefined}
      options={options.map((o) => ({ value: o.value, label: o.text, icon: o.icon, group: o.group }))} value={v.shown} onPick={v.pick}
    >
      {text?.(v.shown) ?? options.find((o) => o.value === v.shown)?.text ?? String(v.shown)}
    </PickerButton>
  )
}

/**
 * An on/off setting: YES or NO, lit when on. In Edit mode a check box covers the whole box,
 * invisible, so a click anywhere on it switches the setting and the keyboard reaches it; the
 * wheel or a drag switches it too, up for on.
 */
function Toggle({ label, on, text, isEditMode, onChange }: {
  label: string
  on: boolean
  /** Shown instead of YES and NO */
  text?: string
  isEditMode: boolean
  onChange: (on: boolean) => void
}) {
  const v = useStepped(on ? 1 : 0, (n) => onChange(n === 1))
  const wheelRef = useWheelStep(isEditMode ? (by) => {
    const n = by > 0 ? 1 : 0
    if (n !== v.current()) v.step(n)
  } : null, '.setting-value')
  const lit = v.shown === 1
  const className = `setting-value setting-toggle${lit ? ' on' : ''}${text ? ' one-word' : ''}`
  const shownText = text ?? (lit ? 'YES' : 'NO')
  if (!isEditMode) return <Value chars={CHARS.yesNo} className={className}>{shownText}</Value>
  return (
    <label ref={wheelRef} className={`${className} setting-editable`} style={boxWidth(CHARS.yesNo)}>
      <input type="checkbox" aria-label={label} checked={lit} onChange={(e) => v.pick(e.target.checked ? 1 : 0)} />
      {shownText}
    </label>
  )
}

/** What each field does, on hover: worded after the manual (OS 1.40C), 12.10.3, 12.11 and 12.15 */
const HELP = {
  scaleMode: 'NORMAL: all tracks share one length and speed\nPER TRACK: each track has its own',
  length: 'Number of steps in the pattern, for all its tracks',
  masterLength: 'How many steps play before all tracks restart\nINF: the tracks loop without restarting, and another pattern can only be chained with a Chain after length',
  speed: 'Playback speed of the pattern, as a multiple of the tempo',
  masterSpeed: "Overall time signature of the pattern, which affects the MIDI clock sent out\nIndependent of each track's Speed",
  useProjectChain: "YES: follows the project's CHAIN AFTER setting\nNO: the pattern has its own Chain after",
  chainAfter: "How long the pattern plays before a cued pattern starts\nPLEN: the pattern's length, or its Master length in PER TRACK",
  swing: "How much swing the track's swing trigs get\n50: no swing",
  startSilent: "What the same track of the previous pattern does when this pattern starts with another Part\nAUTO: follows the project's SILENCE TRACKS setting\nNO: sounds on until this track's first trig\nYES: goes into its release at once",
  playsFree: 'YES: [PLAY] does not start the track, it is triggered by hand',
  oneshotTrack: 'YES: once started, the track stops at the end of its length\nNO: it loops',
  trigMode: "What the track's [TRIG] key does\nONE: starts the track, then restarts it\nONE2: starts the track, then stops it\nHOLD: plays the track while held",
  trigQuant: "When the track starts and stops once triggered, while the sequencer plays\nDIRECT: starts at once\nTR.LEN: in step with the track's length\n1/16 to 256/16: in step with that many steps",
  trackLength: 'Number of steps in this track',
  trackSpeed: 'Playback speed of this track, as a multiple of the tempo',
}

const speedOptions = SPEED_LABELS.map((text, i) => ({ value: i, text }))
/** AUTO, NO (plays from the start), YES (silent until triggered) */
const START_SILENT_ICONS: Record<number, string> = { 255: 'fa-wand-magic-sparkles', 0: 'fa-volume-high', 1: 'fa-volume-xmark' }
const lengthParse = (text: string) => parseSteps(text, 2, 64)
const masterParse = (text: string) => parseSteps(text, 2, 1024)
const swingParse = (text: string) => parseSteps(text, 50, 80)
const asText = (n: number) => String(n)

/**
 * One track's own settings, in its card's header: the boxes the block draws, each beside its
 * name. The block above the cards holds the pattern-wide ones.
 */
export function TrackSettings({ pattern, track: t, isEditMode, onEdit }: {
  pattern: Pattern
  /** 0-7 audio, 8-15 MIDI */
  track: number
  isEditMode: boolean
  onEdit: (edit: PatternEdit) => void
}) {
  // Plays free as clicked: its three settings follow at once, not once the bank is read again
  const [free, setFree] = useState<boolean | null>(null)
  useEffect(() => setFree(null), [pattern])
  const track = pattern.tracks[t]
  if (!track) return null
  const s = track.raw_settings
  const name = t < 8 ? `T${t + 1}` : `M${t - 7}`
  const on = free ?? s.plays_free
  const freeOnly = on ? '' : '\nOnly applies while Plays free is YES'
  const field = (label: string, title: string, control: ReactNode, list = false) => (
    <div className={`track-setting${list ? '' : ' no-list'}`} title={title}>
      <span className="setting-label">{label}</span>
      {control}
    </div>
  )
  return (
    <Fresh.Provider value={pattern}>
      {field('Swing', HELP.swing, isEditMode
        ? <NumberField label={`Swing ${name}`} chars={CHARS.steps} value={s.swing + 50}
            format={asText} parse={swingParse} onCommit={(n) => onEdit({ kind: 'swing', track: t, amount: n - 50 })} />
        : <Value chars={CHARS.steps}>{s.swing + 50}</Value>)}
      {field('Start silent', HELP.startSilent, isEditMode
        ? <Select label={`Start silent ${name}`} icon="fa-volume-xmark" chars={CHARS.startSilent} value={s.start_silent}
            options={START_SILENT_OPTIONS.map((o) => ({ value: o.code, text: o.label, icon: START_SILENT_ICONS[o.code] }))}
            onChange={(value) => onEdit({ kind: 'start_silent', track: t, value })} />
        : <Value chars={CHARS.startSilent}>
            {START_SILENT_OPTIONS.find((o) => o.code === s.start_silent)?.label ?? s.start_silent}
          </Value>, true)}
      {field('Plays free', HELP.playsFree, <Toggle label={`Plays free ${name}`} on={on} isEditMode={isEditMode}
        onChange={(v) => { setFree(v); onEdit({ kind: 'plays_free', track: t, on: v }) }} />)}
      {field('1-shot trk', HELP.oneshotTrack + freeOnly, !on ? na(CHARS.yesNo) : (
        <Toggle label={`1-shot trk ${name}`} on={s.oneshot_trk} isEditMode={isEditMode}
          onChange={(v) => onEdit({ kind: 'oneshot_track', track: t, on: v })} />
      ))}
      {field('Trig mode', HELP.trigMode + freeOnly, !on ? na(CHARS.trigMode) : isEditMode
        ? <Select label={`Trig mode ${name}`} icon="fa-bolt" chars={CHARS.trigMode} value={s.trig_mode}
            options={TRIG_MODE_LABELS.map((text, i) => ({ value: i, text }))}
            onChange={(mode) => onEdit({ kind: 'trig_mode', track: t, mode })} />
        : <Value chars={CHARS.trigMode}>{TRIG_MODE_LABELS[s.trig_mode] ?? s.trig_mode}</Value>, true)}
      {field('Trig quant', HELP.trigQuant + freeOnly, !on ? na(CHARS.trigQuant) : isEditMode
        ? <Select label={`Trig quant ${name}`} icon="fa-magnet" chars={CHARS.trigQuant} value={s.trig_quant}
            options={TRIG_QUANT_OPTIONS.map((o) => ({ value: o.code, text: o.label, group: o.code <= 16 && o.code > 0 ? 'Steps' : undefined }))}
            columns={4}
            onChange={(quant) => onEdit({ kind: 'trig_quant', track: t, quant })} />
        : <Value chars={CHARS.trigQuant}>
            {TRIG_QUANT_OPTIONS.find((o) => o.code === s.trig_quant)?.label ?? s.trig_quant}
          </Value>, true)}
      {/* Last, so switching the scale mode moves none of the others */}
      {pattern.raw_settings.scale_mode === 1 && (
        <>
          {field('Len', HELP.trackLength, isEditMode
            ? <NumberField label={`Len ${name}`} chars={CHARS.steps} value={s.per_track_len}
                format={asText} parse={lengthParse} onCommit={(steps) => onEdit({ kind: 'track_length', track: t, steps })} />
            : <Value chars={CHARS.steps}>{s.per_track_len}</Value>)}
          {field('Speed', HELP.trackSpeed, isEditMode
            ? <Select label={`Speed ${name}`} icon="fa-gauge-high" chars={CHARS.speed} value={s.per_track_scale} options={speedOptions}
                onChange={(scale) => onEdit({ kind: 'track_speed', track: t, scale })} />
            : <Value chars={CHARS.speed}>{SPEED_LABELS[s.per_track_scale] ?? s.per_track_scale}</Value>, true)}
        </>
      )}
    </Fresh.Provider>
  )
}

/** The pattern-wide settings, in a block above the pattern's cards */
export function PatternSettingsBlock({
  pattern, patternIndex, partNames, isEditMode, patternTempoEnabled, onEdit,
  onTempoModeChange,
}: PatternSettingsBlockProps) {
  const raw = pattern.raw_settings
  const perTrack = raw.scale_mode === 1
  const masterInf = raw.master_len_per_track === null
  const useProjectChain = raw.chain === 255

  const partOptions = [0, 1, 2, 3].map((n) => ({
    value: n,
    text: partNames[n] ? `Part ${n + 1}: ${partNames[n]}` : `Part ${n + 1}`,
  }))
  const partText = (n: number) => `→ Part ${n + 1}`
  const partTitle = `This pattern uses ${partOptions[raw.part]?.text ?? `Part ${raw.part + 1}`}`

  /** `room`: the label it takes in PER TRACK, whose width it keeps in NORMAL */
  const field = (label: string, title: string, control: ReactNode, room?: string) => (
    <div className="setting-field" title={title}>
      <span className="setting-label" data-room={room}>{label}</span>
      <div className="setting-controls">{control}</div>
    </div>
  )

  const lengthLabel = perTrack ? 'Master length' : 'Length'
  const speedLabel = perTrack ? 'Master speed' : 'Speed'
  const speedCode = perTrack ? raw.master_scale_per_track : raw.master_scale

  const lengthControl = !perTrack
    ? (
      <>
        {isEditMode
          ? <NumberField label="Length" chars={CHARS.length} value={raw.master_len} format={asText}
              parse={lengthParse} onCommit={(steps) => onEdit({ kind: 'length', steps })} />
          : <Value chars={CHARS.length}>{raw.master_len}</Value>}
        {/* PER TRACK's INF box, disabled rather than gone, so the scale mode moves no field */}
        <span className="setting-value setting-na" style={boxWidth(CHARS.yesNo)} aria-disabled="true"
          title="Only for the Master length of PER TRACK scale mode">INF</span>
      </>
    )
    : (
      <>
        {isEditMode
          ? <NumberField label="Master length" chars={CHARS.length}
              value={raw.master_len_per_track ?? raw.master_len} format={masterInf ? () => '-' : asText}
              parse={masterParse} disabled={masterInf} onCommit={(steps) => onEdit({ kind: 'master_length', steps })} />
          : masterInf ? na(CHARS.length) : <Value chars={CHARS.length}>{raw.master_len_per_track}</Value>}
        <Toggle label="Master length INF" text="INF" on={masterInf} isEditMode={isEditMode}
          onChange={(inf) => onEdit({ kind: 'master_length', steps: inf ? null : raw.master_len })} />
      </>
    )

  const speedEdit = (scale: number) =>
    onEdit(perTrack ? { kind: 'master_speed', scale } : { kind: 'speed', scale })

  const tempoSourceIcon = (
    <i className={`fa-solid ${patternTempoEnabled ? 'fa-circle-nodes' : 'fa-globe'} tempo-source`} aria-hidden="true" />
  )

  return (
    <Fresh.Provider value={pattern}>
      <div className="pattern-settings-block" data-pattern={patternIndex}>
        <div className="pattern-settings-global">
          {/* Its own name: no label above it */}
          <div className="setting-field">
            {isEditMode
              ? <Select label="Part" icon="fa-layer-group" cross className="pattern-part" tooltip={partTitle} text={partText}
                  value={raw.part} options={partOptions} onChange={(part) => onEdit({ kind: 'part', part })} />
              : <span className="pattern-part" title={partTitle}>{partText(raw.part)}</span>}
          </div>
          {field('Scale mode', HELP.scaleMode, isEditMode
            ? <Select label="Scale mode" icon="fa-ruler-horizontal" chars={CHARS.scaleMode} value={raw.scale_mode}
                options={[{ value: 0, text: 'NORMAL' }, { value: 1, text: 'PER TRACK' }]}
                onChange={(m) => onEdit({ kind: 'scale_mode', per_track: m === 1 })} />
            : <Value chars={CHARS.scaleMode}>{perTrack ? 'PER TRACK' : 'NORMAL'}</Value>)}
          {field(lengthLabel, perTrack ? HELP.masterLength : HELP.length, lengthControl, 'Master length')}
          {field(speedLabel, perTrack ? HELP.masterSpeed : HELP.speed, isEditMode
            ? <Select label={speedLabel} icon="fa-gauge-high" chars={CHARS.speed} value={speedCode} options={speedOptions} onChange={speedEdit} />
            : <Value chars={CHARS.speed}>{SPEED_LABELS[speedCode] ?? String(speedCode)}</Value>, 'Master speed')}
          {field('Tempo', patternTempoEnabled ? 'Pattern tempo in use' : 'Project tempo in use', (
            <>
              {isEditMode
                ? <NumberField label="Tempo" chars={CHARS.tempo} value={raw.tempo_tenths}
                    format={formatTempo} parse={parseTempo} step={10} onCommit={(tenths) => onEdit({ kind: 'tempo', tenths })} />
                : <Value chars={CHARS.tempo}>{formatTempo(raw.tempo_tenths)}</Value>}
              {isEditMode ? (
                <button type="button" className="setting-value setting-editable tempo-source-box" style={TEMPO_SOURCE_BOX}
                  aria-label="Tempo mode" title={tempoSourceTitle(patternTempoEnabled, true)}
                  onClick={() => onTempoModeChange(!patternTempoEnabled)}>
                  {tempoSourceIcon}
                </button>
              ) : (
                <span className="setting-value tempo-source-box" style={TEMPO_SOURCE_BOX}
                  title={tempoSourceTitle(patternTempoEnabled, false)}>
                  {tempoSourceIcon}
                </span>
              )}
            </>
          ))}
          {field('Use prj settings', HELP.useProjectChain, (
            <Toggle label="Use project chain" on={useProjectChain} isEditMode={isEditMode}
              onChange={(on) => onEdit({ kind: 'chain', value: on ? 255 : 0 })} />
          ))}
          {field('Chain after', HELP.chainAfter + (useProjectChain ? '\nOnly applies while Use prj settings is NO' : ''), useProjectChain ? na(CHARS.chainAfter) : isEditMode
            ? (
              <Select label="Chain after" icon="fa-link" chars={CHARS.chainAfter} value={raw.chain}
                options={CHAIN_VALUES.map((v) => ({ value: v, text: formatChainAfter(v), group: v ? 'Steps' : undefined }))}
                onChange={(value) => onEdit({ kind: 'chain', value })} />
            )
            : <Value chars={CHARS.chainAfter}>{formatChainAfter(raw.chain)}</Value>)}
        </div>
      </div>
    </Fresh.Provider>
  )
}
