import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { TrackBadge } from './TrackBadge'

interface PatternSettingsBlockProps {
  pattern: Pattern
  patternIndex: number
  /** As the Track selector shows them: 0-7 audio, 8-15 MIDI */
  trackIndices: number[]
  /** 4 entries, '' when a part has no name */
  partNames: string[]
  isEditMode: boolean
  patternTempoEnabled: boolean
  onEdit: (edit: PatternEdit) => void
}

const NA = <span className="setting-na">-</span>

/** Text field that writes on Enter or blur only when the typed value parses and differs; otherwise shows the stored value again. */
function NumberField({ label, value, format, parse, onCommit, disabled, fresh }: {
  label: string
  /** Changes identity whenever fresh data arrives, so a draft left by a refused write is dropped; what is being typed in the field is kept */
  fresh: unknown
  value: number
  format: (n: number) => string
  parse: (text: string) => number | null
  onCommit: (n: number) => void
  disabled?: boolean
}) {
  const stored = format(value)
  const [text, setText] = useState(stored)
  const input = useRef<HTMLInputElement>(null)
  const shown = useRef(stored)
  /** Sent and not typed in since: the next fresh data shows what the file holds, even with the field entered again */
  const committed = useRef(false)
  // A new stored value always shows. Fresh data with the same value shows it again, but not over
  // what is being typed here: leaving one field for another writes the first while the second is typed in
  useEffect(() => {
    const changed = stored !== shown.current
    shown.current = stored
    if (changed || committed.current || document.activeElement !== input.current) setText(stored)
    committed.current = false
  }, [stored, fresh])

  const commit = () => {
    const parsed = parse(text)
    if (parsed !== null && parsed !== value) {
      committed.current = true
      onCommit(parsed)
    } else setText(stored)
  }

  return (
    <input
      ref={input}
      type="text"
      inputMode="decimal"
      className="setting-input"
      aria-label={label}
      value={text}
      disabled={disabled}
      onChange={(e) => { committed.current = false; setText(e.target.value) }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}

function Select({ label, value, options, onChange }: {
  label: string
  value: number | string
  options: { value: number | string; text: string }[]
  onChange: (n: number) => void
}) {
  return (
    <select
      className="setting-select"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(parseInt(e.target.value, 10))}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}
    </select>
  )
}

function Checkbox({ label, checked, onChange }: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
  )
}

const speedOptions = SPEED_LABELS.map((text, i) => ({ value: i, text }))
const lengthParse = (text: string) => parseSteps(text, 2, 64)
const masterParse = (text: string) => parseSteps(text, 2, 1024)
const swingParse = (text: string) => parseSteps(text, 50, 80)
const asText = (n: number) => String(n)

export function PatternSettingsBlock({
  pattern, patternIndex, trackIndices, partNames, isEditMode, patternTempoEnabled, onEdit,
}: PatternSettingsBlockProps) {
  const raw = pattern.raw_settings
  const perTrack = raw.scale_mode === 1
  const masterInf = raw.master_len_per_track === null
  const useProjectChain = raw.chain === 255

  const partOptions = [0, 1, 2, 3].map((n) => ({
    value: n,
    text: partNames[n] ? `Part ${n + 1}: ${partNames[n]}` : `Part ${n + 1}`,
  }))
  const partText = partOptions[raw.part]?.text ?? `Part ${raw.part + 1}`

  const field = (label: string, control: ReactNode) => (
    <div className="setting-field">
      <span className="setting-label">{label}</span>
      {control}
    </div>
  )

  const lengthLabel = perTrack ? 'Master length' : 'Length'
  const speedLabel = perTrack ? 'Master speed' : 'Speed'
  const speedCode = perTrack ? raw.master_scale_per_track : raw.master_scale

  const lengthControl = !isEditMode
    ? (perTrack ? (masterInf ? 'INF' : String(raw.master_len_per_track)) : String(raw.master_len))
    : perTrack
      ? (
        <>
          <NumberField
            fresh={pattern}
            label="Master length"
            value={raw.master_len_per_track ?? raw.master_len}
            format={masterInf ? () => 'INF' : asText}
            parse={masterParse}
            disabled={masterInf}
            onCommit={(steps) => onEdit({ kind: 'master_length', steps })}
          />
          <label className="setting-inline">
            <Checkbox
              label="Master length INF"
              checked={masterInf}
              onChange={(inf) => onEdit({ kind: 'master_length', steps: inf ? null : raw.master_len })}
            />
            INF
          </label>
        </>
      )
      : (
        <NumberField
          fresh={pattern}
          label="Length"
          value={raw.master_len}
          format={asText}
          parse={lengthParse}
          onCommit={(steps) => onEdit({ kind: 'length', steps })}
        />
      )

  const speedEdit = (scale: number) =>
    onEdit(perTrack ? { kind: 'master_speed', scale } : { kind: 'speed', scale })

  return (
    <div className="pattern-settings-block" data-pattern={patternIndex}>
      <div className="pattern-settings-global">
        {field('Part', isEditMode
          ? <Select label="Part" value={raw.part} options={partOptions} onChange={(part) => onEdit({ kind: 'part', part })} />
          : partText)}
        {field('Scale mode', isEditMode
          ? <Select label="Scale mode" value={raw.scale_mode}
              options={[{ value: 0, text: 'NORMAL' }, { value: 1, text: 'PER TRACK' }]}
              onChange={(m) => onEdit({ kind: 'scale_mode', per_track: m === 1 })} />
          : (perTrack ? 'PER TRACK' : 'NORMAL'))}
        {field(lengthLabel, lengthControl)}
        {field(speedLabel, isEditMode
          ? <Select label={speedLabel} value={speedCode} options={speedOptions} onChange={speedEdit} />
          : (SPEED_LABELS[speedCode] ?? String(speedCode)))}
        {field('Tempo', isEditMode
          ? (
            <NumberField
              fresh={pattern}
              label="Tempo"
              value={raw.tempo_tenths}
              format={formatTempo}
              parse={parseTempo}
              onCommit={(tenths) => onEdit({ kind: 'tempo', tenths })}
            />
          )
          : formatTempo(raw.tempo_tenths))}
        {!patternTempoEnabled && <span className="tempo-note">project tempo in use</span>}
        {field('Chain', isEditMode
          ? (
            <>
              <label className="setting-inline">
                <Checkbox
                  label="Use project chain"
                  checked={useProjectChain}
                  onChange={(on) => onEdit({ kind: 'chain', value: on ? 255 : 0 })}
                />
                USE PRJ SET
              </label>
              {useProjectChain ? NA : (
                <select
                  className="setting-select"
                  aria-label="Chain after"
                  value={raw.chain}
                  onChange={(e) => onEdit({ kind: 'chain', value: parseInt(e.target.value, 10) })}
                >
                  {CHAIN_VALUES.map((v) => <option key={v} value={v}>{formatChainAfter(v)}</option>)}
                </select>
              )}
            </>
          )
          : (useProjectChain ? 'USE PRJ SET' : formatChainAfter(raw.chain)))}
      </div>

      <table className="pattern-settings-table">
        <thead>
          <tr>
            <th>Track</th>
            {perTrack && <th>Len</th>}
            {perTrack && <th>Speed</th>}
            <th>Swing</th>
            <th>Start silent</th>
            <th>Plays free</th>
            <th>1-shot trk</th>
            <th>Trig mode</th>
            <th>Trig quant</th>
          </tr>
        </thead>
        <tbody>
          {trackIndices.map((t) => {
            const track = pattern.tracks[t]
            if (!track) return null
            const s = track.raw_settings
            const name = t < 8 ? `T${t + 1}` : `M${t - 7}`
            const on = s.plays_free
            return (
              <tr key={t}>
                <td><TrackBadge trackId={t} /></td>
                {perTrack && <td>{isEditMode
                  ? <NumberField fresh={pattern} label={`Len ${name}`} value={s.per_track_len} format={asText} parse={lengthParse}
                      onCommit={(steps) => onEdit({ kind: 'track_length', track: t, steps })} />
                  : s.per_track_len}</td>}
                {perTrack && <td>{isEditMode
                  ? <Select label={`Speed ${name}`} value={s.per_track_scale} options={speedOptions}
                      onChange={(scale) => onEdit({ kind: 'track_speed', track: t, scale })} />
                  : (SPEED_LABELS[s.per_track_scale] ?? s.per_track_scale)}</td>}
                <td>{isEditMode
                  ? <NumberField fresh={pattern} label={`Swing ${name}`} value={s.swing + 50} format={asText} parse={swingParse}
                      onCommit={(n) => onEdit({ kind: 'swing', track: t, amount: n - 50 })} />
                  : s.swing + 50}</td>
                <td>{isEditMode
                  ? <Select label={`Start silent ${name}`} value={s.start_silent}
                      options={START_SILENT_OPTIONS.map((o) => ({ value: o.code, text: o.label }))}
                      onChange={(value) => onEdit({ kind: 'start_silent', track: t, value })} />
                  : (START_SILENT_OPTIONS.find((o) => o.code === s.start_silent)?.label ?? s.start_silent)}</td>
                <td>{isEditMode
                  ? <Checkbox label={`Plays free ${name}`} checked={on}
                      onChange={(v) => onEdit({ kind: 'plays_free', track: t, on: v })} />
                  : (on ? 'YES' : 'NO')}</td>
                <td>{!on ? NA : isEditMode
                  ? <Checkbox label={`1-shot trk ${name}`} checked={s.oneshot_trk}
                      onChange={(v) => onEdit({ kind: 'oneshot_track', track: t, on: v })} />
                  : (s.oneshot_trk ? 'YES' : 'NO')}</td>
                <td>{!on ? NA : isEditMode
                  ? <Select label={`Trig mode ${name}`} value={s.trig_mode}
                      options={TRIG_MODE_LABELS.map((text, i) => ({ value: i, text }))}
                      onChange={(mode) => onEdit({ kind: 'trig_mode', track: t, mode })} />
                  : (TRIG_MODE_LABELS[s.trig_mode] ?? s.trig_mode)}</td>
                <td>{!on ? NA : isEditMode
                  ? <Select label={`Trig quant ${name}`} value={s.trig_quant}
                      options={TRIG_QUANT_OPTIONS.map((o) => ({ value: o.code, text: o.label }))}
                      onChange={(quant) => onEdit({ kind: 'trig_quant', track: t, quant })} />
                  : (TRIG_QUANT_OPTIONS.find((o) => o.code === s.trig_quant)?.label ?? s.trig_quant)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
