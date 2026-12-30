//! One pattern-settings edit applied to an in-memory bank.

use ot_tools_io::patterns::{
    AudioTrackParameterLocks, AudioTrackTrigs, MidiTrackParameterLocks, MidiTrackTrigs, Pattern,
    TrackPatternSettings,
};
use ot_tools_io::BankFile;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::OnceLock;

/// `track` is 0-15: 0-7 audio T1-T8, 8-15 MIDI M1-M8.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PatternEdit {
    Part {
        part: u8,
    },
    ScaleMode {
        per_track: bool,
    },
    Length {
        steps: u8,
    },
    Speed {
        scale: u8,
    },
    /// `None` is INF
    MasterLength {
        steps: Option<u16>,
    },
    MasterSpeed {
        scale: u8,
    },
    Chain {
        value: u8,
    },
    Tempo {
        tenths: u16,
    },
    TrackLength {
        track: u8,
        steps: u8,
    },
    TrackSpeed {
        track: u8,
        scale: u8,
    },
    Swing {
        track: u8,
        amount: u8,
    },
    StartSilent {
        track: u8,
        value: u8,
    },
    PlaysFree {
        track: u8,
        on: bool,
    },
    OneshotTrack {
        track: u8,
        on: bool,
    },
    TrigMode {
        track: u8,
        mode: u8,
    },
    TrigQuant {
        track: u8,
        quant: u8,
    },
    /// One brush action on one track: place (or convert to) the brush's trig on every
    /// step, or remove it. A new recorder trig records from all three sources.
    Trigs {
        track: u8,
        steps: Vec<u8>,
        brush: TrigBrush,
        place: bool,
    },
    /// One recording source (0 INAB, 1 INCD, 2 SRC3) of the steps' recorder trigs, as
    /// [TRIG] + [REC1-3] on the device; one of them always stays on
    RecSource {
        track: u8,
        steps: Vec<u8>,
        source: u8,
        on: bool,
    },
    /// One lock of the track's own record (audio or MIDI, positions 0-29) on every
    /// step: a value 0-127, or `None` to remove it (255)
    Lock {
        track: u8,
        steps: Vec<u8>,
        position: u8,
        value: Option<u8>,
    },
    /// NOTE of a MIDI trig moved alone, to 0-127 or back to the track's own (`None` removes
    /// its lock): NOT2, NOT3 and NOT4, held as distances from it, are locked anew on each step
    /// so they keep their pitch, as near as 64 semitones allow
    Note {
        track: u8,
        steps: Vec<u8>,
        value: Option<u8>,
    },
    /// The notes of a MIDI trig, set together: locks of NOTE, NOT2, NOT3 and NOT4
    /// (positions 0, 3, 4, 5), each a value 0-127 or `None` to remove it
    Notes {
        track: u8,
        steps: Vec<u8>,
        locks: Vec<(u8, Option<u8>)>,
    },
    /// The sample lock, slot 1-128 or `None` (TRK DEFAULT), on Static and Flex tracks
    SampleLock {
        track: u8,
        steps: Vec<u8>,
        slot: Option<u8>,
    },
    /// The trig condition, 0 (none) to 64, in the device's order
    Condition {
        track: u8,
        steps: Vec<u8>,
        condition: u8,
    },
    /// The trig count, 1-8
    TrigCount {
        track: u8,
        steps: Vec<u8>,
        count: u8,
    },
    /// The micro-timing offset, -23 to +23 in 1/384 of a whole note (24 per step)
    MicroTiming {
        track: u8,
        steps: Vec<u8>,
        offset: i8,
    },
    /// Copied steps, each onto its own `step`: trigs, locks, condition, count, micro-timing.
    /// The swing trigs stay with their place
    PasteSteps {
        track: u8,
        steps: Vec<StepData>,
    },
    /// A copied track's trigs and settings; `from` names it in the Undo list
    PasteTrack {
        track: u8,
        data: TrackData,
        from: String,
    },
    /// A copied pattern, the link to its part included: the device copies the whole block
    /// (OS 1.40C on octemu, 2026-12-29)
    PastePattern {
        data: Box<Pattern>,
        from: String,
    },
    /// Every trig of the track, those past its end included, and the swing trigs back on the
    /// even steps; its settings stay
    ClearTrack {
        track: u8,
    },
    /// As `ClearTrack` on the 16 tracks, which also go back to 16 steps at 1x, and the PER
    /// TRACK master length and speed to 64 at 1x. The other settings and the part link stay
    ClearPattern,
    /// The device's trig shift: every step of the track one place on, around its length
    Shift {
        track: u8,
        right: bool,
    },
}

/// A brush of the Patterns tab palette. Select never reaches the backend.
/// What to copy of a pattern
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "level", rename_all = "snake_case")]
pub enum CopyWhat {
    Steps { track: u8, steps: Vec<u8> },
    Track { track: u8 },
    Pattern,
}

/// A copy, as the bank stores it: the frontend holds it, and hands it back in a paste
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "level", rename_all = "snake_case")]
pub enum Clip {
    Steps { steps: Vec<StepData> },
    Track { data: TrackData },
    Pattern { data: Box<Pattern> },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StepData {
    pub step: u8,
    /// One bit per mask of `step_masks`
    pub trigs: u16,
    pub bytes: [u8; 2],
    pub locks: StepLocks,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepLocks {
    Audio(Box<AudioTrackParameterLocks>),
    Midi(Box<MidiTrackParameterLocks>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrackData {
    Audio(Box<AudioTrackTrigs>),
    Midi(Box<MidiTrackTrigs>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrigBrush {
    Trig,
    Lock,
    Trigless,
    Oneshot,
    Swing,
    Slide,
    Rec,
    RecOneshot,
    Erase,
}

/// Stored value = N x 24 + floor(2.5 x d + 0.5) for N.d BPM, big-endian.
pub fn tempo_bytes(tenths: u16) -> [u8; 2] {
    let v = (tenths / 10) * 24 + (5 * (tenths % 10)).div_ceil(2);
    v.to_be_bytes()
}

/// Cut (not rounded) to one decimal.
pub fn tempo_tenths(bytes: [u8; 2]) -> u16 {
    (u16::from_be_bytes(bytes) as u32 * 10 / 24) as u16
}

fn check(ok: bool, what: &str) -> Result<(), String> {
    if ok {
        Ok(())
    } else {
        Err(format!("{what} out of range"))
    }
}

fn check_track(track: u8) -> Result<(), String> {
    check(track < 16, "track")
}

/// A step list of one track: steps 0-63, none twice, at least one
fn check_steps(track: u8, steps: &[u8]) -> Result<(), String> {
    check_track(track)?;
    let mut seen = [false; 64];
    for &step in steps {
        check(step < 64, "step")?;
        if seen[step as usize] {
            return Err("duplicate step".into());
        }
        seen[step as usize] = true;
    }
    check(!steps.is_empty(), "steps")
}

/// Audio and MIDI tracks hold different data: neither takes the other's
fn same_kind(track: u8, audio: bool) -> Result<(), String> {
    match (track < 8, audio) {
        (false, true) => Err("An audio track cannot go on a MIDI track".into()),
        (true, false) => Err("A MIDI track cannot go on an audio track".into()),
        _ => Ok(()),
    }
}

fn settings(pattern: &mut Pattern, track: u8) -> &mut TrackPatternSettings {
    if track < 8 {
        &mut pattern.audio_track_trigs.0[track as usize].pattern_settings
    } else {
        &mut pattern.midi_track_trigs.0[track as usize - 8].pattern_settings
    }
}

macro_rules! per_track {
    ($pattern:expr, $track:expr, $($field:tt)+) => {
        if $track < 8 {
            $pattern.audio_track_trigs.0[$track as usize].$($field)+
        } else {
            $pattern.midi_track_trigs.0[$track as usize - 8].$($field)+
        }
    };
}

fn validate(edit: &PatternEdit) -> Result<(), String> {
    use PatternEdit::*;
    match *edit {
        Trigs {
            track,
            ref steps,
            brush,
            place,
        } => {
            use TrigBrush::*;
            check_steps(track, steps)?;
            // MIDI tracks have no one-shot, slide or recorder trigs (manual 12.4.5, 12.10)
            check(
                track < 8 || !matches!(brush, Oneshot | Slide | Rec | RecOneshot),
                "brush",
            )?;
            if brush == Erase && place {
                return Err("Clear only removes".into());
            }
            Ok(())
        }
        RecSource {
            track,
            ref steps,
            source,
            ..
        } => {
            check_steps(track, steps)?;
            check(track < 8, "track")?;
            check(source < 3, "recording source")
        }
        Lock {
            track,
            ref steps,
            position,
            value,
        } => {
            check_steps(track, steps)?;
            check(position < 30, "lock position")?;
            check(value.is_none_or(|v| v <= 127), "lock value")
        }
        Note {
            track,
            ref steps,
            value,
        } => {
            check_steps(track, steps)?;
            check(track >= 8, "track")?;
            check(value.is_none_or(|v| v <= 127), "lock value")
        }
        Notes {
            track,
            ref steps,
            ref locks,
        } => {
            check_steps(track, steps)?;
            check(track >= 8, "track")?;
            check(!locks.is_empty(), "notes")?;
            for (i, &(position, value)) in locks.iter().enumerate() {
                check(matches!(position, 0 | 3..=5), "note")?;
                check(value.is_none_or(|v| v <= 127), "lock value")?;
                if locks[..i].iter().any(|l| l.0 == position) {
                    return Err("duplicate note".into());
                }
            }
            Ok(())
        }
        SampleLock {
            track,
            ref steps,
            slot,
        } => {
            check_steps(track, steps)?;
            check(slot.is_none_or(|s| (1..=128).contains(&s)), "sample slot")
        }
        Condition {
            track,
            ref steps,
            condition,
        } => {
            check_steps(track, steps)?;
            check(condition <= 64, "trig condition")
        }
        TrigCount {
            track,
            ref steps,
            count,
        } => {
            check_steps(track, steps)?;
            check((1..=8).contains(&count), "trig count")
        }
        MicroTiming {
            track,
            ref steps,
            offset,
        } => {
            check_steps(track, steps)?;
            check((-23..=23).contains(&offset), "micro-timing")
        }
        Part { part } => check(part <= 3, "part"),
        ScaleMode { .. } => Ok(()),
        PlaysFree { track, .. } | OneshotTrack { track, .. } => check_track(track),
        Length { steps } => check((2..=64).contains(&steps), "length"),
        Speed { scale } | MasterSpeed { scale } => check(scale <= 6, "speed"),
        MasterLength { steps: None } => Ok(()),
        MasterLength { steps: Some(n) } => check((2..=1024).contains(&n), "master length"),
        Chain { value } => check(
            value == 255 || value == 0 || (2..=16).contains(&value),
            "chain",
        ),
        Tempo { tenths } => check((300..=3000).contains(&tenths), "tempo"),
        TrackLength { track, steps } => {
            check_track(track)?;
            check((2..=64).contains(&steps), "track length")
        }
        TrackSpeed { track, scale } => {
            check_track(track)?;
            check(scale <= 6, "track speed")
        }
        Swing { track, amount } => {
            check_track(track)?;
            check(amount <= 30, "swing")
        }
        StartSilent { track, value } => {
            check_track(track)?;
            check(matches!(value, 0 | 1 | 255), "start silent")
        }
        TrigMode { track, mode } => {
            check_track(track)?;
            check(mode <= 2, "trig mode")
        }
        TrigQuant { track, quant } => {
            check_track(track)?;
            check(quant <= 16 || quant == 255, "trig quant")
        }
        PasteSteps { track, ref steps } => {
            let to: Vec<u8> = steps.iter().map(|s| s.step).collect();
            check_steps(track, &to)?;
            for s in steps {
                check(s.trigs >> step_masks(track).len() == 0, "trigs")?;
                same_kind(track, matches!(s.locks, StepLocks::Audio(_)))?;
            }
            Ok(())
        }
        PasteTrack {
            track, ref data, ..
        } => {
            check_track(track)?;
            same_kind(track, matches!(data, TrackData::Audio(_)))
        }
        ClearTrack { track } | Shift { track, .. } => check_track(track),
        PastePattern { .. } | ClearPattern => Ok(()),
    }
}

/// Validates, sets the field, returns the Undo label. A rejected edit changes nothing.
pub fn apply_pattern_edit(
    bank: &mut BankFile,
    pattern: u8,
    edit: &PatternEdit,
) -> Result<String, String> {
    check(pattern < 16, "pattern")?;
    validate(edit)?;
    // The machine a track runs in the part the pattern plays; None on MIDI tracks
    let linked = |track: u8| {
        let part = (bank.patterns.0[pattern as usize].part_assignment as usize).min(3);
        (track < 8).then(|| bank.parts.unsaved.0[part].audio_track_machine_types[track as usize])
    };
    if let PatternEdit::Lock {
        track, position, ..
    } = *edit
    {
        // Manual A.5: Pickup machine parameters can not be locked
        if position < 6 && linked(track) == Some(4) {
            return Err(format!(
                "{} runs a Pickup machine, whose parameters cannot be locked",
                track_name(track)
            ));
        }
    }
    if let PatternEdit::SampleLock { track, .. } = *edit {
        // The pool is the machine's in the part the pattern plays (round 4: Flex and
        // Static alike in byte 31); Thru, Neighbor and Pickup play no sample
        if !matches!(linked(track), Some(0 | 1)) {
            return Err(format!("{} plays no sample", track_name(track)));
        }
    }
    let p = &mut bank.patterns.0[pattern as usize];
    let n = pattern + 1;
    if let Some((track, steps)) = step_edit(edit) {
        // As on the device, a step takes these only once it holds a trig
        if let Some(st) = steps
            .iter()
            .find(|&&st| main_kind(p, track, st as usize) == "none")
        {
            return Err(format!("Step {} has no trig", st + 1));
        }
    }
    let label = match *edit {
        PatternEdit::Lock {
            track,
            ref steps,
            position,
            value,
        } => {
            for &st in steps {
                *lock_byte(p, track, st as usize, position) = value.unwrap_or(255);
            }
            let pages = if track < 8 {
                ["SRC", "LFO", "AMP", "FX1", "FX2"]
            } else {
                ["NOTE", "LFO", "ARP", "CTRL1", "CTRL2"]
            };
            let param = format!("{} {}", pages[position as usize / 6], position % 6 + 1);
            let on = steps_of(n, track, steps);
            match value {
                Some(_) => format!("Lock {param} on {on}"),
                None => format!("Remove {param} lock on {on}"),
            }
        }
        PatternEdit::Note {
            track,
            ref steps,
            value,
        } => {
            let part = (p.part_assignment as usize).min(3);
            let own = &bank.parts.unsaved.0[part].midi_track_params_values[track as usize - 8].midi;
            for &st in steps {
                let m = &mut p.midi_track_trigs.0[track as usize - 8].plocks[st as usize].midi;
                // What plays: the step's lock, or else the track's own value
                let plays = |lock: u8, own: u8| if lock == 255 { own } else { lock };
                let to = value.unwrap_or(own.note);
                let moved = to as i16 - plays(m.note, own.note) as i16;
                m.note = value.unwrap_or(255);
                if moved == 0 {
                    continue;
                }
                for (lock, own) in [
                    (&mut m.not2, own.not2),
                    (&mut m.not3, own.not3),
                    (&mut m.not4, own.not4),
                ] {
                    let held = plays(*lock, own);
                    // 64 is no extra note
                    if held != 64 {
                        *lock = (held as i16 - moved).clamp(0, 127) as u8;
                    }
                }
            }
            let on = steps_of(n, track, steps);
            match value {
                Some(_) => format!("Set NOTE on {on}"),
                None => format!("Remove NOTE lock on {on}"),
            }
        }
        PatternEdit::Notes {
            track,
            ref steps,
            ref locks,
        } => {
            for &st in steps {
                for &(position, value) in locks {
                    *lock_byte(p, track, st as usize, position) = value.unwrap_or(255);
                }
            }
            format!("Set notes on {}", steps_of(n, track, steps))
        }
        PatternEdit::SampleLock {
            track,
            ref steps,
            slot,
        } => {
            let t = &mut p.audio_track_trigs.0[track as usize];
            for &st in steps {
                t.plocks.0[st as usize].flex_slot_id = slot.map_or(255, |s| s - 1);
            }
            let on = steps_of(n, track, steps);
            match slot {
                Some(s) => format!("Lock sample slot {s} on {on}"),
                None => format!("Remove sample lock on {on}"),
            }
        }
        PatternEdit::Condition {
            track,
            ref steps,
            condition,
        } => {
            for &st in steps {
                let b = step_bytes(p, track, st as usize);
                b[1] = (b[1] & 0x80) | condition;
            }
            format!("Set trig condition on {}", steps_of(n, track, steps))
        }
        PatternEdit::TrigCount {
            track,
            ref steps,
            count,
        } => {
            for &st in steps {
                let b = step_bytes(p, track, st as usize);
                b[0] = (b[0] & 0x1F) | ((count - 1) << 5);
            }
            format!("Set trig count {count} on {}", steps_of(n, track, steps))
        }
        PatternEdit::MicroTiming {
            track,
            ref steps,
            offset,
        } => {
            // Round 4: the 1/192 part signed in byte 0's low 5 bits, the 1/384 in byte 1's bit 7
            for &st in steps {
                let b = step_bytes(p, track, st as usize);
                b[0] = (b[0] & 0xE0) | (offset.div_euclid(2) as u8 & 0x1F);
                b[1] = (b[1] & 0x7F) | ((offset.rem_euclid(2) as u8) << 7);
            }
            format!("Set micro-timing on {}", steps_of(n, track, steps))
        }
        PatternEdit::Trigs {
            track,
            ref steps,
            brush,
            place,
        } => {
            // Every step first: an edit holding one step it cannot take writes nothing
            for &st in steps {
                if step_action(p, track, st as usize, brush) != Some(place) {
                    return Err(format!("Step {} cannot take this edit", st + 1));
                }
            }
            for &st in steps {
                apply_trig(p, track, st as usize, brush, place);
            }
            trigs_label(n, track, steps, brush, place)
        }
        PatternEdit::RecSource {
            track,
            ref steps,
            source,
            on,
        } => {
            // Every step first, as above. A recorder trig is its sources: without any it is gone
            for &st in steps {
                let has = |k: u8| get(p, track, Mask::Rec(k as usize), st as usize);
                if !(0..3).any(has) {
                    return Err(format!("Step {} has no recorder trig", st + 1));
                }
                if !on && !(0..3).any(|k| k != source && has(k)) {
                    return Err(format!("Step {} records from nothing else", st + 1));
                }
            }
            for &st in steps {
                mask_set(
                    mask_of(p, track, Mask::Rec(source as usize)),
                    st as usize,
                    on,
                );
            }
            let name = ["INAB", "INCD", "SRC3"][source as usize];
            let verb = if on { "Record" } else { "Stop recording" };
            format!("{verb} {name} on {}", steps_of(n, track, steps))
        }
        PatternEdit::Part { part } => {
            p.part_assignment = part;
            format!("Set pattern {n} to Part {}", part + 1)
        }
        PatternEdit::ScaleMode { per_track } => {
            p.scale.scale_mode = per_track as u8;
            let mode = if per_track { "PER TRACK" } else { "NORMAL" };
            format!("Set pattern {n} scale mode to {mode}")
        }
        PatternEdit::Length { steps } => {
            p.scale.master_len = steps;
            format!("Set pattern {n} length to {steps}")
        }
        PatternEdit::Speed { scale } => {
            p.scale.master_scale = scale;
            format!("Set pattern {n} speed")
        }
        PatternEdit::MasterLength { steps } => {
            let (mult, len) = match steps {
                None => (255, 255),
                Some(1024) => (4, 0),
                Some(v) => ((v / 256) as u8, (v % 256) as u8),
            };
            p.scale.master_len_per_track_multiplier = mult;
            p.scale.master_len_per_track = len;
            match steps {
                Some(v) => format!("Set pattern {n} master length to {v}"),
                None => format!("Set pattern {n} master length to INF"),
            }
        }
        PatternEdit::MasterSpeed { scale } => {
            p.scale.master_scale_per_track = scale;
            format!("Set pattern {n} master speed")
        }
        PatternEdit::Chain { value } => {
            p.chain_behaviour.use_pattern_setting = value;
            format!("Set pattern {n} chain")
        }
        PatternEdit::Tempo { tenths } => {
            let [a, b] = tempo_bytes(tenths);
            p.tempo_1 = a;
            p.tempo_2 = b;
            format!("Set pattern {n} tempo to {}.{}", tenths / 10, tenths % 10)
        }
        PatternEdit::TrackLength { track, steps } => {
            per_track!(p, track, scale_per_track_mode.per_track_len = steps);
            format!("Set pattern {n} {} length to {steps}", track_name(track))
        }
        PatternEdit::TrackSpeed { track, scale } => {
            per_track!(p, track, scale_per_track_mode.per_track_scale = scale);
            format!("Set pattern {n} {} speed", track_name(track))
        }
        PatternEdit::Swing { track, amount } => {
            per_track!(p, track, swing_amount = amount);
            // Stored as 0-30, read as 50-80 on the device and in the app
            format!(
                "Set pattern {n} {} swing to {}",
                track_name(track),
                amount + 50
            )
        }
        PatternEdit::StartSilent { track, value } => {
            settings(p, track).start_silent = value;
            format!("Set pattern {n} {} start silent", track_name(track))
        }
        PatternEdit::PlaysFree { track, on } => {
            settings(p, track).plays_free = on as u8;
            format!("Set pattern {n} {} plays free", track_name(track))
        }
        PatternEdit::OneshotTrack { track, on } => {
            settings(p, track).oneshot_trk = on as u8;
            format!("Set pattern {n} {} one-shot track", track_name(track))
        }
        PatternEdit::TrigMode { track, mode } => {
            settings(p, track).trig_mode = mode;
            format!("Set pattern {n} {} trig mode", track_name(track))
        }
        PatternEdit::TrigQuant { track, quant } => {
            settings(p, track).trig_quant = quant;
            format!("Set pattern {n} {} trig quant", track_name(track))
        }
        PatternEdit::PasteSteps { track, ref steps } => {
            for data in steps {
                paste_step(p, track, data);
            }
            let to: Vec<u8> = steps.iter().map(|s| s.step).collect();
            format!("Paste on {}", steps_of(n, track, &to))
        }
        PatternEdit::PasteTrack {
            track,
            ref data,
            ref from,
        } => {
            // The block holds its track's number: the destination keeps its own
            match data {
                TrackData::Audio(data) => {
                    let to = &mut p.audio_track_trigs.0[track as usize];
                    to.clone_from(data);
                    to.track_id = track;
                }
                TrackData::Midi(data) => {
                    let to = &mut p.midi_track_trigs.0[track as usize - 8];
                    to.clone_from(data);
                    to.track_id = track - 8;
                }
            }
            format!("Paste {from} on {} of pattern {n}", track_name(track))
        }
        PatternEdit::PastePattern { ref data, ref from } => {
            p.clone_from(data);
            format!("Paste {from} on pattern {n}")
        }
        PatternEdit::ClearTrack { track } => {
            clear_trigs(p, track);
            format!("Clear {} of pattern {n}", track_name(track))
        }
        PatternEdit::ClearPattern => {
            (0..16).for_each(|track| clear_trigs(p, track));
            for t in 0..8 {
                p.audio_track_trigs.0[t].scale_per_track_mode = Default::default();
                p.midi_track_trigs.0[t].scale_per_track_mode = Default::default();
            }
            let s = &mut p.scale;
            (s.master_len_per_track_multiplier, s.master_len_per_track) = (0, 64);
            s.master_scale_per_track = 2;
            format!("Clear pattern {n}")
        }
        PatternEdit::Shift { track, right } => {
            shift_trigs(p, track, right);
            let side = if right { "right" } else { "left" };
            format!("Shift {} of pattern {n} {side}", track_name(track))
        }
    };
    Ok(label)
}

impl TrigBrush {
    /// The name serde gives it, as in `trigTransitions.json`
    fn name(self) -> &'static str {
        use TrigBrush::*;
        match self {
            Trig => "trig",
            Lock => "lock",
            Trigless => "trigless",
            Oneshot => "oneshot",
            Swing => "swing",
            Slide => "slide",
            Rec => "rec",
            RecOneshot => "rec_oneshot",
            Erase => "erase",
        }
    }
}

/// The transitions the device rounds pinned, `<audio|midi>:<brush>/<from>`; the frontend
/// reads the same list to enable its brushes (design, "Rules")
fn pinned() -> &'static HashSet<&'static str> {
    static PINNED: OnceLock<HashSet<&'static str>> = OnceLock::new();
    PINNED.get_or_init(|| {
        serde_json::from_str::<Vec<&'static str>>(include_str!(
            "../../src/utils/trigTransitions.json"
        ))
        .expect("trigTransitions.json is a list of strings")
        .into_iter()
        .collect()
    })
}

/// One of a track's masks. MIDI tracks have no one-shot, slide or recorder masks.
#[derive(Clone, Copy)]
enum Mask {
    Trigger,
    Trigless,
    Plock,
    Oneshot,
    Swing,
    Slide,
    /// INAB, INCD, SRC3, then the one-shot flags
    Rec(usize),
}

fn mask_of(p: &mut Pattern, track: u8, mask: Mask) -> &mut [u8] {
    if track < 8 {
        let m = &mut p.audio_track_trigs.0[track as usize].trig_masks;
        match mask {
            Mask::Trigger => &mut m.trigger,
            Mask::Trigless => &mut m.trigless,
            Mask::Plock => &mut m.plock,
            Mask::Oneshot => &mut m.oneshot,
            Mask::Swing => &mut m.swing,
            Mask::Slide => &mut m.slide,
            Mask::Rec(k) => &mut m.recorder[8 * k..8 * k + 8],
        }
    } else {
        let m = &mut p.midi_track_trigs.0[track as usize - 8].trig_masks;
        match mask {
            Mask::Trigger => &mut m.trigger,
            Mask::Trigless => &mut m.trigless,
            Mask::Plock => &mut m.plock,
            Mask::Swing => &mut m.swing,
            _ => unreachable!("validated: no such mask on MIDI tracks"),
        }
    }
}

fn get(p: &Pattern, track: u8, mask: Mask, step: usize) -> bool {
    let m: &[u8] = if track < 8 {
        let m = &p.audio_track_trigs.0[track as usize].trig_masks;
        match mask {
            Mask::Trigger => &m.trigger,
            Mask::Trigless => &m.trigless,
            Mask::Plock => &m.plock,
            Mask::Oneshot => &m.oneshot,
            Mask::Swing => &m.swing,
            Mask::Slide => &m.slide,
            Mask::Rec(k) => &m.recorder[8 * k..8 * k + 8],
        }
    } else {
        let m = &p.midi_track_trigs.0[track as usize - 8].trig_masks;
        match mask {
            Mask::Trigger => &m.trigger,
            Mask::Trigless => &m.trigless,
            Mask::Plock => &m.plock,
            Mask::Swing => &m.swing,
            _ => unreachable!("validated: no such mask on MIDI tracks"),
        }
    };
    mask_get(m, step)
}

/// The trigs a step carries when copied, by the bits of `StepData::trigs`. Swing is not one:
/// it stays with the place
fn step_masks(track: u8) -> &'static [Mask] {
    const ALL: [Mask; 9] = [
        Mask::Trigger,
        Mask::Plock,
        Mask::Trigless,
        Mask::Oneshot,
        Mask::Slide,
        Mask::Rec(0),
        Mask::Rec(1),
        Mask::Rec(2),
        Mask::Rec(3),
    ];
    if track < 8 {
        &ALL
    } else {
        &ALL[..3]
    }
}

/// What a paste takes back, read from the bank as it stands
pub fn copy_pattern_data(bank: &BankFile, pattern: u8, what: &CopyWhat) -> Result<Clip, String> {
    check(pattern < 16, "pattern")?;
    let p = &bank.patterns.0[pattern as usize];
    Ok(match *what {
        CopyWhat::Steps { track, ref steps } => {
            check_steps(track, steps)?;
            Clip::Steps {
                steps: steps.iter().map(|&st| copy_step(p, track, st)).collect(),
            }
        }
        CopyWhat::Track { track } => {
            check_track(track)?;
            let t = track as usize;
            Clip::Track {
                data: if track < 8 {
                    TrackData::Audio(Box::new(p.audio_track_trigs.0[t].clone()))
                } else {
                    TrackData::Midi(Box::new(p.midi_track_trigs.0[t - 8].clone()))
                },
            }
        }
        CopyWhat::Pattern => Clip::Pattern {
            data: Box::new(p.clone()),
        },
    })
}

fn copy_step(p: &Pattern, track: u8, step: u8) -> StepData {
    let (t, st) = (track as usize, step as usize);
    let (bytes, locks) = if track < 8 {
        let t = &p.audio_track_trigs.0[t];
        let locks = StepLocks::Audio(Box::new(t.plocks.0[st]));
        (t.trig_offsets_repeats_conditions[st], locks)
    } else {
        let t = &p.midi_track_trigs.0[t - 8];
        let locks = StepLocks::Midi(Box::new(t.plocks[st]));
        (t.trig_offsets_repeats_conditions[st], locks)
    };
    let trigs = step_masks(track)
        .iter()
        .enumerate()
        .fold(0, |bits, (i, &m)| bits | (get(p, track, m, st) as u16) << i);
    StepData {
        step,
        trigs,
        bytes,
        locks,
    }
}

fn paste_step(p: &mut Pattern, track: u8, data: &StepData) {
    let st = data.step as usize;
    for (i, &m) in step_masks(track).iter().enumerate() {
        mask_set(mask_of(p, track, m), st, data.trigs >> i & 1 == 1);
    }
    *step_bytes(p, track, st) = data.bytes;
    match &data.locks {
        StepLocks::Audio(l) => p.audio_track_trigs.0[track as usize].plocks.0[st] = **l,
        StepLocks::Midi(l) => p.midi_track_trigs.0[track as usize - 8].plocks[st] = **l,
    }
}

/// The steps up to the pattern's length, or the track's own in PER TRACK, move one place and
/// wrap. Swing and recorder trigs stay, as do the steps past that length (OS 1.40C on
/// octemu, 2026-12-29)
fn shift_trigs(p: &mut Pattern, track: u8, right: bool) {
    let n = if p.scale.scale_mode == 0 {
        p.scale.master_len
    } else {
        per_track!(p, track, scale_per_track_mode.per_track_len)
    }
    .min(64);
    let steps: Vec<StepData> = (0..n).map(|st| copy_step(p, track, st)).collect();
    let is_rec = |i: usize| matches!(step_masks(track).get(i), Some(Mask::Rec(_)));
    let rec = (0..16).fold(0u16, |bits, i| bits | (is_rec(i) as u16) << i);
    for from in 0..n as usize {
        let to = (from + if right { 1 } else { n as usize - 1 }) % n as usize;
        let mut data = steps[from].clone();
        data.step = to as u8;
        data.trigs = data.trigs & !rec | steps[to].trigs & rec;
        paste_step(p, track, &data);
    }
}

/// The device's track clear: a new track's trigs (swing trigs on every even step), locks and
/// step bytes. OS 1.40C on octemu, 2026-12-29: count and micro-timing go too, unlike the
/// Clear brush, which works on steps
fn clear_trigs(p: &mut Pattern, track: u8) {
    if track < 8 {
        let t = &mut p.audio_track_trigs.0[track as usize];
        t.trig_masks = Default::default();
        t.plocks = Default::default();
        t.trig_offsets_repeats_conditions = [[0, 0]; 64];
    } else {
        let t = &mut p.midi_track_trigs.0[track as usize - 8];
        let unknown = t.trig_masks.unknown;
        t.trig_masks = Default::default();
        t.trig_masks.unknown = unknown;
        *t.plocks = Default::default();
        t.trig_offsets_repeats_conditions = [[0, 0]; 64];
    }
}

/// The main trig kinds and their masks, as the device writes them: one bit each
const MAIN: [(&str, Mask); 4] = [
    ("trig", Mask::Trigger),
    ("lock", Mask::Plock),
    ("trigless", Mask::Trigless),
    ("oneshot", Mask::Oneshot),
];

/// `none`, one kind of `MAIN`, or `unclassified` when two or more bits are set
fn main_kind(p: &Pattern, track: u8, step: usize) -> &'static str {
    let set: Vec<&str> = MAIN
        .iter()
        .filter(|(name, mask)| (track < 8 || *name != "oneshot") && get(p, track, *mask, step))
        .map(|(name, _)| *name)
        .collect();
    match set[..] {
        [] => "none",
        [one] => one,
        _ => "unclassified",
    }
}

/// The step's state as the pinned list names it, for one brush (phase 1's `stepAction`)
fn step_from(p: &Pattern, track: u8, step: usize, brush: TrigBrush) -> Option<&'static str> {
    use TrigBrush::*;
    let main = main_kind(p, track, step);
    let audio = track < 8;
    let slide = audio && get(p, track, Mask::Slide, step);
    let rec = audio && (0..3).any(|k| get(p, track, Mask::Rec(k), step));
    let on = |b: bool| if b { "on" } else { "off" };
    match brush {
        Trig | Lock | Trigless | Oneshot => (main != "unclassified").then_some(main),
        Swing => Some(on(get(p, track, Mask::Swing, step))),
        Slide => Some(on(slide)),
        Rec | RecOneshot => Some(if rec { "rec" } else { "none" }),
        Erase => (main != "none" || slide || rec).then_some(main),
    }
}

/// What the brush does on the step: Some(true) place, Some(false) remove, None when the
/// device rounds did not pin that transition
fn step_action(p: &Pattern, track: u8, step: usize, brush: TrigBrush) -> Option<bool> {
    use TrigBrush::*;
    let from = step_from(p, track, step, brush)?;
    let kind = if track < 8 { "audio" } else { "midi" };
    if !pinned().contains(format!("{kind}:{}/{from}", brush.name()).as_str()) {
        return None;
    }
    Some(match brush {
        Trig | Lock | Trigless | Oneshot => from != brush.name(),
        Swing | Slide => from == "off",
        // One of the other kind is converted, as the main trigs are
        Rec | RecOneshot => {
            from == "none" || get(p, track, Mask::Rec(3), step) != (brush == RecOneshot)
        }
        Erase => false,
    })
}

/// The step's data when a trig is placed (`remove: false`: p-lock record all 255, step
/// bytes `[0, 0]`) or removed (record all 255, condition cleared, trig count and
/// micro-timing kept). Device rounds 3 and 3c: D02 T5 and T7, D08 T2-T4, M3.
fn step_data(p: &mut Pattern, track: u8, step: usize, remove: bool) {
    let bytes = if track < 8 {
        let t = &mut p.audio_track_trigs.0[track as usize];
        t.plocks.0[step] = Default::default();
        &mut t.trig_offsets_repeats_conditions[step]
    } else {
        let t = &mut p.midi_track_trigs.0[track as usize - 8];
        t.plocks[step] = Default::default();
        &mut t.trig_offsets_repeats_conditions[step]
    };
    if remove {
        bytes[1] &= 0x80;
    } else {
        *bytes = [0, 0];
    }
}

/// Applies one step of a checked `Trigs` edit: the design's "Rules" table
fn apply_trig(p: &mut Pattern, track: u8, step: usize, brush: TrigBrush, place: bool) {
    use TrigBrush::*;
    let set = |p: &mut Pattern, mask: Mask, on: bool| mask_set(mask_of(p, track, mask), step, on);
    let main_mask = |name: &str| MAIN.iter().find(|(n, _)| *n == name).unwrap().1;
    let had = main_kind(p, track, step);
    match brush {
        Trig | Lock | Trigless | Oneshot => {
            if !place {
                set(p, main_mask(brush.name()), false);
                step_data(p, track, step, true);
                return;
            }
            if had == "none" {
                step_data(p, track, step, false);
            } else {
                // A conversion: the bit moves, the step's data stays
                set(p, main_mask(had), false);
            }
            set(p, main_mask(brush.name()), true);
        }
        Swing => set(p, Mask::Swing, place),
        Slide => set(p, Mask::Slide, place),
        Rec | RecOneshot => {
            // A conversion keeps the trig's sources
            let had = (0..3).any(|k| get(p, track, Mask::Rec(k), step));
            if !place || !had {
                for k in 0..3 {
                    set(p, Mask::Rec(k), place);
                }
            }
            set(p, Mask::Rec(3), place && brush == RecOneshot);
        }
        Erase => {
            if had != "none" {
                for (name, mask) in MAIN {
                    if track < 8 || name != "oneshot" {
                        set(p, mask, false);
                    }
                }
                step_data(p, track, step, true);
            }
            // Swing stays: a timing setting, on every even step by default
            if track < 8 {
                set(p, Mask::Slide, false);
                for k in 0..4 {
                    set(p, Mask::Rec(k), false);
                }
            }
        }
    }
}

/// "Place lock trigs on T2 steps 1-4 of pattern 3"
/// The track and steps of a per-step edit (piece (c))
fn step_edit(edit: &PatternEdit) -> Option<(u8, &[u8])> {
    use PatternEdit::*;
    match edit {
        Lock { track, steps, .. }
        | Note { track, steps, .. }
        | Notes { track, steps, .. }
        | SampleLock { track, steps, .. }
        | Condition { track, steps, .. }
        | TrigCount { track, steps, .. }
        | MicroTiming { track, steps, .. } => Some((*track, steps)),
        _ => None,
    }
}

/// The step's two bytes: count and micro-timing, condition and the 1/384 flag
fn step_bytes(p: &mut Pattern, track: u8, step: usize) -> &mut [u8; 2] {
    if track < 8 {
        &mut p.audio_track_trigs.0[track as usize].trig_offsets_repeats_conditions[step]
    } else {
        &mut p.midi_track_trigs.0[track as usize - 8].trig_offsets_repeats_conditions[step]
    }
}

/// One byte of the step's lock record, at `position` (0-29) of the track's own layout
fn lock_byte(p: &mut Pattern, track: u8, step: usize, position: u8) -> &mut u8 {
    if track < 8 {
        let r = &mut p.audio_track_trigs.0[track as usize].plocks.0[step];
        let (m, l, a) = (&mut r.machine, &mut r.lfo, &mut r.amp);
        let (f1, f2) = (&mut r.fx1, &mut r.fx2);
        match position {
            0 => &mut m.param1,
            1 => &mut m.param2,
            2 => &mut m.param3,
            3 => &mut m.param4,
            4 => &mut m.param5,
            5 => &mut m.param6,
            6 => &mut l.spd1,
            7 => &mut l.spd2,
            8 => &mut l.spd3,
            9 => &mut l.dep1,
            10 => &mut l.dep2,
            11 => &mut l.dep3,
            12 => &mut a.atk,
            13 => &mut a.hold,
            14 => &mut a.rel,
            15 => &mut a.vol,
            16 => &mut a.bal,
            17 => &mut a.f,
            18 => &mut f1.param_1,
            19 => &mut f1.param_2,
            20 => &mut f1.param_3,
            21 => &mut f1.param_4,
            22 => &mut f1.param_5,
            23 => &mut f1.param_6,
            24 => &mut f2.param_1,
            25 => &mut f2.param_2,
            26 => &mut f2.param_3,
            27 => &mut f2.param_4,
            28 => &mut f2.param_5,
            29 => &mut f2.param_6,
            _ => unreachable!("validated: positions 0-29"),
        }
    } else {
        let r = &mut p.midi_track_trigs.0[track as usize - 8].plocks[step];
        let (m, l, a) = (&mut r.midi, &mut r.lfo, &mut r.arp);
        let (c1, c2) = (&mut r.ctrl1, &mut r.ctrl2);
        match position {
            0 => &mut m.note,
            1 => &mut m.vel,
            2 => &mut m.len,
            3 => &mut m.not2,
            4 => &mut m.not3,
            5 => &mut m.not4,
            6 => &mut l.spd1,
            7 => &mut l.spd2,
            8 => &mut l.spd3,
            9 => &mut l.dep1,
            10 => &mut l.dep2,
            11 => &mut l.dep3,
            12 => &mut a.tran,
            13 => &mut a.leg,
            14 => &mut a.mode,
            15 => &mut a.spd,
            16 => &mut a.rnge,
            17 => &mut a.nlen,
            18 => &mut c1.pb,
            19 => &mut c1.at,
            20 => &mut c1.cc1,
            21 => &mut c1.cc2,
            22 => &mut c1.cc3,
            23 => &mut c1.cc4,
            24 => &mut c2.cc5,
            25 => &mut c2.cc6,
            26 => &mut c2.cc7,
            27 => &mut c2.cc8,
            28 => &mut c2.cc9,
            29 => &mut c2.cc10,
            _ => unreachable!("validated: positions 0-29"),
        }
    }
}

/// "T2 steps 1-4, 9 of pattern 3": the steps as the Undo labels name them
fn steps_of(n: u8, track: u8, steps: &[u8]) -> String {
    let mut s = steps.to_vec();
    s.sort_unstable();
    let mut runs = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let first = s[i];
        while i + 1 < s.len() && s[i + 1] == s[i] + 1 {
            i += 1;
        }
        runs.push(if s[i] > first {
            format!("{}-{}", first + 1, s[i] + 1)
        } else {
            format!("{}", first + 1)
        });
        i += 1;
    }
    format!(
        "{} {} {} of pattern {n}",
        track_name(track),
        if s.len() > 1 { "steps" } else { "step" },
        runs.join(", ")
    )
}

fn trigs_label(n: u8, track: u8, steps: &[u8], brush: TrigBrush, place: bool) -> String {
    use TrigBrush::*;
    let several = steps.len() > 1;
    let place_name = steps_of(n, track, steps);
    let trig = match brush {
        Trig if track < 8 => "sample trig",
        Trig => "note trig",
        Lock => "lock trig",
        Trigless => "trigless trig",
        Oneshot => "one-shot trig",
        Swing => "swing trig",
        Slide => "slide trig",
        Rec => "recorder trig",
        RecOneshot => "one-shot recorder trig",
        Erase => return format!("Clear trigs on {place_name}"),
    };
    let verb = if place { "Place" } else { "Remove" };
    let plural = if several { "s" } else { "" };
    format!("{verb} {trig}{plural} on {place_name}")
}

/// One 8-byte trig mask, the inverse of `decode_trig_masks`: step s (0-63) is bit
/// s % 8 of byte 7 - s / 8, on every page (device-verified; the ot-tools-io doc is wrong).
/// A recorder mask is one 8-byte slice of `recorder`: INAB, INCD, SRC3, one-shot flags.
fn mask_get(mask: &[u8], step: usize) -> bool {
    mask[7 - step / 8] & (1 << (step % 8)) != 0
}

fn mask_set(mask: &mut [u8], step: usize, on: bool) {
    let bit = 1 << (step % 8);
    if on {
        mask[7 - step / 8] |= bit;
    } else {
        mask[7 - step / 8] &= !bit;
    }
}

fn track_name(track: u8) -> String {
    if track < 8 {
        format!("T{}", track + 1)
    } else {
        format!("M{}", track - 7)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_reader::tests::{pattern_block_starts, track_block};
    use ot_tools_io::OctatrackFileIO;

    /// (before, after, offsets that differ outside the checksum)
    fn edited(pattern: u8, edit: PatternEdit) -> (Vec<u8>, Vec<u8>, Vec<usize>) {
        let before = crate::test_fixtures::default_bank_bytes().to_vec();
        let mut bank = BankFile::from_bytes(&before).unwrap();
        apply_pattern_edit(&mut bank, pattern, &edit).unwrap();
        let after = bank.to_bytes().unwrap();
        assert_eq!(before.len(), after.len());
        let n = before.len() - 2;
        let diff = (0..n).filter(|&i| before[i] != after[i]).collect();
        (before, after, diff)
    }

    fn block_end(raw: &[u8], pattern: u8) -> usize {
        pattern_block_starts(raw)[pattern as usize] + 36588
    }

    /// Edit, then check the byte at `end - back` and that nothing else moved.
    fn assert_only(pattern: u8, edit: PatternEdit, back: usize, want: u8) {
        let (before, after, diff) = edited(pattern, edit.clone());
        let at = block_end(&before, pattern) - back;
        assert_eq!(after[at], want, "{edit:?}");
        assert!(diff.iter().all(|&i| i == at), "{edit:?}: {diff:?}");
    }

    #[test]
    fn part_is_five_bytes_before_the_block_end() {
        assert_only(4, PatternEdit::Part { part: 3 }, 5, 3);
    }

    #[test]
    fn scale_mode_length_and_speed_sit_at_the_block_end() {
        assert_only(0, PatternEdit::ScaleMode { per_track: true }, 7, 1);
        assert_only(0, PatternEdit::Length { steps: 24 }, 9, 24);
        assert_only(0, PatternEdit::Speed { scale: 3 }, 8, 3);
        assert_only(0, PatternEdit::MasterSpeed { scale: 1 }, 10, 1);
    }

    #[test]
    fn master_length_matches_the_device() {
        let cases: [(Option<u16>, [u8; 2]); 7] = [
            (Some(16), [0, 16]),
            (Some(255), [0, 255]),
            (Some(256), [1, 0]),
            (Some(300), [1, 44]),
            (Some(1024), [4, 0]),
            (None, [255, 255]),
            (Some(2), [0, 2]),
        ];
        for (steps, want) in cases {
            let (before, after, diff) = edited(2, PatternEdit::MasterLength { steps });
            let end = block_end(&before, 2);
            assert_eq!(after[end - 12..end - 10], want, "{steps:?}");
            assert!(diff.iter().all(|i| (end - 12..end - 10).contains(i)));
        }
    }

    #[test]
    fn chain_is_six_bytes_before_the_block_end() {
        for v in [255, 0, 16] {
            assert_only(1, PatternEdit::Chain { value: v }, 6, v);
        }
    }

    #[test]
    fn tempo_matches_the_device() {
        let cases: [(u16, [u8; 2]); 14] = [
            (300, [2, 208]),
            (3000, [28, 32]),
            (1200, [11, 64]),
            (1201, [11, 67]),
            (1202, [11, 69]),
            (1203, [11, 72]),
            (1204, [11, 74]),
            (1205, [11, 77]),
            (1206, [11, 79]),
            (1207, [11, 82]),
            (1208, [11, 84]),
            (1209, [11, 87]),
            (1215, [11, 101]),
            (2003, [18, 200]),
        ];
        for (tenths, want) in cases {
            let (before, after, diff) = edited(3, PatternEdit::Tempo { tenths });
            let end = block_end(&before, 3);
            assert_eq!(after[end - 2..end], want, "{tenths}");
            assert!(diff.iter().all(|i| (end - 2..end).contains(i)));
        }
    }

    #[test]
    fn tempo_round_trips_every_tenth() {
        for t in 300..=3000 {
            assert_eq!(tempo_tenths(tempo_bytes(t)), t);
        }
    }

    #[test]
    fn tempo_is_cut_not_rounded() {
        assert_eq!(tempo_tenths([11, 82]), 1207);
        assert_eq!(tempo_tenths([11, 87]), 1209);
    }

    /// Edit track `track` of pattern 0, expect `want` at `header + off`.
    fn assert_track(
        magic: &[u8; 4],
        nth: usize,
        track: u8,
        edit: PatternEdit,
        off: usize,
        want: u8,
    ) {
        let (before, after, diff) = edited(0, edit.clone());
        let start = pattern_block_starts(&before)[0];
        let end = block_end(&before, 0);
        let header = (start..end - 3)
            .filter(|&i| before[i..i + 4] == magic[..])
            .nth(nth)
            .unwrap();
        let at = header + off;
        assert_eq!(after[at], want, "track {track} {edit:?}");
        assert!(diff.iter().all(|&i| i == at), "{edit:?}: {diff:?}");
    }

    fn track_edits(track: u8) -> Vec<(PatternEdit, u8)> {
        vec![
            (PatternEdit::TrackLength { track, steps: 64 }, 64),
            (PatternEdit::TrackSpeed { track, scale: 6 }, 6),
            (PatternEdit::Swing { track, amount: 30 }, 30),
            (PatternEdit::StartSilent { track, value: 0 }, 0),
            (PatternEdit::StartSilent { track, value: 1 }, 1),
            (PatternEdit::StartSilent { track, value: 255 }, 255),
            (PatternEdit::PlaysFree { track, on: true }, 1),
            (PatternEdit::TrigMode { track, mode: 2 }, 2),
            (PatternEdit::TrigQuant { track, quant: 255 }, 255),
            (PatternEdit::OneshotTrack { track, on: true }, 1),
        ]
    }

    const OFFSETS: [usize; 10] = [0, 1, 2, 3, 3, 3, 4, 5, 6, 7];

    #[test]
    fn audio_track_fields_follow_the_trac_header() {
        for ((edit, want), o) in track_edits(1).into_iter().zip(OFFSETS) {
            assert_track(b"TRAC", 1, 1, edit, 89 + o, want);
        }
    }

    #[test]
    fn midi_track_fields_follow_the_mtra_header() {
        for ((edit, want), o) in track_edits(9).into_iter().zip(OFFSETS) {
            assert_track(b"MTRA", 1, 9, edit, 49 + o, want);
        }
    }

    #[test]
    fn out_of_range_edits_change_nothing() {
        use PatternEdit::*;
        let bad: Vec<(u8, PatternEdit)> = vec![
            (16, Part { part: 0 }),
            (0, Part { part: 4 }),
            (0, Length { steps: 1 }),
            (0, Length { steps: 65 }),
            (0, Speed { scale: 7 }),
            (0, MasterLength { steps: Some(1) }),
            (0, MasterLength { steps: Some(1025) }),
            (0, Chain { value: 1 }),
            (0, Chain { value: 17 }),
            (0, Chain { value: 254 }),
            (0, Tempo { tenths: 299 }),
            (0, Tempo { tenths: 3001 }),
            (
                0,
                TrackLength {
                    track: 16,
                    steps: 16,
                },
            ),
            (0, TrackLength { track: 0, steps: 1 }),
            (
                0,
                TrackLength {
                    track: 0,
                    steps: 65,
                },
            ),
            (
                0,
                Swing {
                    track: 0,
                    amount: 31,
                },
            ),
            (0, MasterSpeed { scale: 7 }),
            (0, TrackSpeed { track: 0, scale: 7 }),
            (
                0,
                TrackSpeed {
                    track: 16,
                    scale: 0,
                },
            ),
            (
                0,
                Swing {
                    track: 16,
                    amount: 0,
                },
            ),
            (
                0,
                StartSilent {
                    track: 16,
                    value: 0,
                },
            ),
            (
                0,
                PlaysFree {
                    track: 16,
                    on: true,
                },
            ),
            (
                0,
                OneshotTrack {
                    track: 16,
                    on: true,
                },
            ),
            (0, TrigMode { track: 16, mode: 0 }),
            (
                0,
                TrigQuant {
                    track: 16,
                    quant: 0,
                },
            ),
            (0, rec_source(&[], 0, true)),
            (0, rec_source(&[2, 2], 0, true)),
            (0, rec_source(&[64], 0, true)),
            (0, StartSilent { track: 0, value: 2 }),
            (0, TrigMode { track: 0, mode: 3 }),
            (
                0,
                TrigQuant {
                    track: 0,
                    quant: 17,
                },
            ),
            (
                0,
                TrigQuant {
                    track: 0,
                    quant: 254,
                },
            ),
            (0, trigs(16, vec![0], TrigBrush::Trig, true)),
            (0, trigs(0, vec![], TrigBrush::Trig, true)),
            (0, trigs(0, vec![64], TrigBrush::Trig, true)),
            (0, trigs(0, vec![3, 3], TrigBrush::Trig, true)),
            (0, trigs(8, vec![0], TrigBrush::Oneshot, true)),
            (0, trigs(8, vec![0], TrigBrush::Slide, true)),
            (0, trigs(8, vec![0], TrigBrush::Rec, true)),
            (0, trigs(8, vec![0], TrigBrush::RecOneshot, true)),
            (0, trigs(0, vec![0], TrigBrush::Erase, true)),
            (0, rec_source(&[2], 3, true)),
            // No recorder trig there
            (0, rec_source(&[2], 0, true)),
        ];
        let before = crate::test_fixtures::default_bank_bytes();
        for (pattern, edit) in bad {
            let mut bank = BankFile::from_bytes(before).unwrap();
            assert!(
                apply_pattern_edit(&mut bank, pattern, &edit).is_err(),
                "{edit:?}"
            );
            assert_eq!(bank.to_bytes().unwrap(), before, "{edit:?}");
        }
    }

    fn trigs(track: u8, steps: Vec<u8>, brush: TrigBrush, place: bool) -> PatternEdit {
        PatternEdit::Trigs {
            track,
            steps,
            brush,
            place,
        }
    }

    #[test]
    fn trig_edits_arrive_as_tagged_json() {
        let e: PatternEdit = serde_json::from_str(
            r#"{"kind":"trigs","track":2,"steps":[0,1,2],"brush":"rec_oneshot","place":true}"#,
        )
        .unwrap();
        assert_eq!(e, trigs(2, vec![0, 1, 2], TrigBrush::RecOneshot, true));
    }

    /// Every pattern setting as the frontend's `PatternEdit` type spells it, with the label its
    /// Undo step gets: values as the app shows them (swing 50-80, not the stored 0-30)
    #[test]
    fn every_setting_arrives_as_json_and_names_its_undo_step() {
        for (json, label) in [
            (r#"{"kind":"part","part":3}"#, "Set pattern 2 to Part 4"),
            (
                r#"{"kind":"scale_mode","per_track":true}"#,
                "Set pattern 2 scale mode to PER TRACK",
            ),
            (
                r#"{"kind":"scale_mode","per_track":false}"#,
                "Set pattern 2 scale mode to NORMAL",
            ),
            (
                r#"{"kind":"length","steps":24}"#,
                "Set pattern 2 length to 24",
            ),
            (r#"{"kind":"speed","scale":3}"#, "Set pattern 2 speed"),
            (
                r#"{"kind":"master_length","steps":300}"#,
                "Set pattern 2 master length to 300",
            ),
            (
                r#"{"kind":"master_length","steps":null}"#,
                "Set pattern 2 master length to INF",
            ),
            (
                r#"{"kind":"master_speed","scale":1}"#,
                "Set pattern 2 master speed",
            ),
            (r#"{"kind":"chain","value":255}"#, "Set pattern 2 chain"),
            (
                r#"{"kind":"tempo","tenths":1215}"#,
                "Set pattern 2 tempo to 121.5",
            ),
            (
                r#"{"kind":"track_length","track":0,"steps":12}"#,
                "Set pattern 2 T1 length to 12",
            ),
            (
                r#"{"kind":"track_speed","track":7,"scale":6}"#,
                "Set pattern 2 T8 speed",
            ),
            (
                r#"{"kind":"swing","track":8,"amount":15}"#,
                "Set pattern 2 M1 swing to 65",
            ),
            (
                r#"{"kind":"start_silent","track":0,"value":1}"#,
                "Set pattern 2 T1 start silent",
            ),
            (
                r#"{"kind":"plays_free","track":15,"on":true}"#,
                "Set pattern 2 M8 plays free",
            ),
            (
                r#"{"kind":"oneshot_track","track":0,"on":true}"#,
                "Set pattern 2 T1 one-shot track",
            ),
            (
                r#"{"kind":"trig_mode","track":0,"mode":2}"#,
                "Set pattern 2 T1 trig mode",
            ),
            (
                r#"{"kind":"trig_quant","track":0,"quant":255}"#,
                "Set pattern 2 T1 trig quant",
            ),
        ] {
            let edit: PatternEdit = serde_json::from_str(json).expect(json);
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            assert_eq!(
                apply_pattern_edit(&mut bank, 1, &edit),
                Ok(label.to_string()),
                "{json}"
            );
        }
    }

    /// Lengths and speeds of both modes, and the tracks' own, outlive a switch to the other mode
    #[test]
    fn switching_the_scale_mode_back_leaves_the_bank_as_it_was() {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        for edit in [
            PatternEdit::Length { steps: 24 },
            PatternEdit::MasterLength { steps: Some(300) },
            PatternEdit::TrackLength {
                track: 3,
                steps: 12,
            },
        ] {
            apply_pattern_edit(&mut bank, 0, &edit).unwrap();
        }
        let before = bank.to_bytes().unwrap();
        for per_track in [true, false] {
            apply_pattern_edit(&mut bank, 0, &PatternEdit::ScaleMode { per_track }).unwrap();
        }
        assert_eq!(bank.to_bytes().unwrap(), before);
    }

    #[test]
    fn edits_arrive_as_tagged_json() {
        let e: PatternEdit =
            serde_json::from_str(r#"{"kind":"track_length","track":3,"steps":32}"#).unwrap();
        assert_eq!(
            e,
            PatternEdit::TrackLength {
                track: 3,
                steps: 32
            }
        );
        let e: PatternEdit =
            serde_json::from_str(r#"{"kind":"master_length","steps":null}"#).unwrap();
        assert_eq!(e, PatternEdit::MasterLength { steps: None });
        let e: PatternEdit =
            serde_json::from_str(r#"{"kind":"start_silent","track":8,"value":255}"#).unwrap();
        assert_eq!(
            e,
            PatternEdit::StartSilent {
                track: 8,
                value: 255
            }
        );
    }

    #[test]
    fn mask_bytes_follow_the_device_order() {
        // The ot-tools-io doc's order (byte i = steps 8i..8i+7) fails all three
        let mut m = [0u8; 8];
        mask_set(&mut m, 0, true);
        assert_eq!(m, [0, 0, 0, 0, 0, 0, 0, 1]);
        let mut m = [0u8; 8];
        mask_set(&mut m, 9, true);
        assert_eq!(m, [0, 0, 0, 0, 0, 0, 0x02, 0]);
        let mut m = [0u8; 8];
        mask_set(&mut m, 63, true);
        assert_eq!(m, [0x80, 0, 0, 0, 0, 0, 0, 0]);
    }

    #[test]
    fn masks_round_trip_every_step() {
        for step in 0..64 {
            let mut m = [0u8; 8];
            mask_set(&mut m, step, true);
            let decoded = crate::project_reader::decode_trig_masks(&m);
            for (other, &on) in decoded.iter().enumerate() {
                assert_eq!(on, other == step, "step {step}, decoded {other}");
                assert_eq!(
                    mask_get(&m, other),
                    other == step,
                    "step {step}, get {other}"
                );
            }
            mask_set(&mut m, step, false);
            assert_eq!(m, [0u8; 8], "step {step} cleared");
        }
    }

    // Offsets inside one track's block, from its header (measured on the device-made
    // PTNTEST bank D, phase 2 plan). Byte 7 of a mask holds steps 1-8.
    const TRIGGER: usize = 9;
    const TRIGLESS: usize = 17;
    const PLOCK: usize = 25;
    const ONESHOT: usize = 33;
    const INAB: usize = 41;
    const INCD: usize = 49;
    const SRC3: usize = 57;
    const REC_ONESHOT: usize = 65;
    const SWING: usize = 73;
    const SLIDE: usize = 81;
    const PLOCKS: usize = 98;
    const STEP_BYTES: usize = 2210;
    const MIDI_SWING: usize = 33;
    const MIDI_PLOCKS: usize = 57;
    const MIDI_STEP_BYTES: usize = 2105;

    /// As `edited`, on the default bank after `seed`
    fn edited_with(
        seed: impl FnOnce(&mut BankFile),
        pattern: u8,
        edit: PatternEdit,
    ) -> (Vec<u8>, Vec<u8>, Vec<usize>) {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        seed(&mut bank);
        let before = bank.to_bytes().unwrap();
        apply_pattern_edit(&mut bank, pattern, &edit).unwrap();
        let after = bank.to_bytes().unwrap();
        let n = before.len() - 2;
        let diff = (0..n).filter(|&i| before[i] != after[i]).collect();
        (before, after, diff)
    }

    fn audio(bank: &mut BankFile, track: usize) -> &mut ot_tools_io::patterns::AudioTrackTrigs {
        &mut bank.patterns.0[0].audio_track_trigs.0[track]
    }

    /// The D02 base: sample trig, PTCH lock 4, count 4, FILL, +1/384
    fn base(bank: &mut BankFile, track: usize, step: usize) {
        let t = audio(bank, track);
        mask_set(&mut t.trig_masks.trigger, step, true);
        t.plocks.0[step].machine.param1 = 4;
        t.trig_offsets_repeats_conditions[step] = [96, 129];
    }

    fn tr(track: u8, steps: &[u8], brush: TrigBrush, place: bool) -> PatternEdit {
        trigs(track, steps.to_vec(), brush, place)
    }

    fn all_255(bytes: &[u8]) -> bool {
        bytes.iter().all(|&v| v == 255)
    }

    #[test]
    fn placing_resets_the_step() {
        let (_, after, diff) = edited_with(
            |bank| {
                let t = audio(bank, 0);
                t.plocks.0[0].machine.param1 = 4;
                t.trig_offsets_repeats_conditions[0] = [96, 128];
            },
            0,
            tr(0, &[0], TrigBrush::Trig, true),
        );
        let b = track_block(&after, 0, 0);
        assert_eq!(after[b + TRIGGER + 7], 1);
        assert!(all_255(&after[b + PLOCKS..b + PLOCKS + 32]));
        assert_eq!(after[b + STEP_BYTES..b + STEP_BYTES + 2], [0, 0]);
        assert_eq!(
            diff,
            [
                b + TRIGGER + 7,
                b + PLOCKS,
                b + STEP_BYTES,
                b + STEP_BYTES + 1
            ]
        );
    }

    #[test]
    fn converting_moves_one_bit_and_keeps_the_step() {
        let (_, after, diff) = edited_with(
            |bank| base(bank, 1, 0),
            0,
            tr(1, &[0], TrigBrush::Lock, true),
        );
        let b = track_block(&after, 0, 1);
        assert_eq!(diff, [b + TRIGGER + 7, b + PLOCK + 7]);
        assert_eq!(after[b + TRIGGER + 7], 0);
        assert_eq!(after[b + PLOCK + 7], 1);
    }

    #[test]
    fn trigless_and_one_shot_place_on_an_empty_step() {
        let (_, after, diff) = edited(0, tr(2, &[0], TrigBrush::Trigless, true));
        let b = track_block(&after, 0, 2);
        assert_eq!(diff, [b + TRIGLESS + 7]);
        assert_eq!(after[b + TRIGLESS + 7], 1);
        let (_, after, diff) = edited(0, tr(3, &[0], TrigBrush::Oneshot, true));
        let b = track_block(&after, 0, 3);
        assert_eq!(diff, [b + ONESHOT + 7]);
        assert_eq!(after[b + ONESHOT + 7], 1);
        assert_eq!(after[b + TRIGGER + 7], 0);
    }

    #[test]
    fn removing_keeps_count_and_micro_timing() {
        let (_, after, diff) = edited_with(
            |bank| base(bank, 0, 0),
            0,
            tr(0, &[0], TrigBrush::Trig, false),
        );
        let b = track_block(&after, 0, 0);
        assert_eq!(after[b + TRIGGER + 7], 0);
        assert!(all_255(&after[b + PLOCKS..b + PLOCKS + 32]));
        assert_eq!(after[b + STEP_BYTES..b + STEP_BYTES + 2], [96, 128]);
        assert_eq!(diff, [b + TRIGGER + 7, b + PLOCKS, b + STEP_BYTES + 1]);
    }

    #[test]
    fn a_lock_trig_removes_like_a_sample_trig() {
        let (_, after, _) = edited_with(
            |bank| {
                let t = audio(bank, 1);
                mask_set(&mut t.trig_masks.plock, 0, true);
                t.plocks.0[0].machine.param1 = 4;
                t.trig_offsets_repeats_conditions[0] = [96, 129];
            },
            0,
            tr(1, &[0], TrigBrush::Lock, false),
        );
        let b = track_block(&after, 0, 1);
        assert_eq!(after[b + PLOCK + 7], 0);
        assert!(all_255(&after[b + PLOCKS..b + PLOCKS + 32]));
        assert_eq!(after[b + STEP_BYTES..b + STEP_BYTES + 2], [96, 128]);
    }

    #[test]
    fn sample_lock_bytes_follow_round_3c() {
        // D08 T2: a removal clears the sample lock with the rest of the record
        let (before, after, _) = edited_with(
            |bank| {
                let t = audio(bank, 0);
                mask_set(&mut t.trig_masks.trigger, 0, true);
                t.plocks.0[0].flex_slot_id = 5;
            },
            0,
            tr(0, &[0], TrigBrush::Trig, false),
        );
        let b = track_block(&after, 0, 0);
        assert_eq!(
            before[b + PLOCKS + 31],
            5,
            "flex slot byte is record byte 31"
        );
        assert_eq!(after[b + PLOCKS + 31], 255);
        // D08 T3: placing leaves no sample lock
        let (_, after, _) = edited_with(
            |bank| audio(bank, 0).plocks.0[0].flex_slot_id = 5,
            0,
            tr(0, &[0], TrigBrush::Trig, true),
        );
        assert_eq!(after[b + PLOCKS + 31], 255);
    }

    #[test]
    fn swing_and_slide_switch_one_bit() {
        let (_, after, diff) = edited(0, tr(4, &[0], TrigBrush::Swing, true));
        let b = track_block(&after, 0, 4);
        assert_eq!(diff, [b + SWING + 7]);
        assert_eq!(after[b + SWING + 7], 171);
        let (_, after, _) = edited(0, tr(4, &[1], TrigBrush::Swing, false));
        assert_eq!(after[b + SWING + 7], 168);
        let (_, after, diff) = edited(0, tr(5, &[2], TrigBrush::Slide, true));
        let b = track_block(&after, 0, 5);
        assert_eq!(diff, [b + SLIDE + 7]);
        assert_eq!(after[b + SLIDE + 7], 4);
    }

    /// The recorder masks' row holding steps 1-8 on T7: INAB, INCD, SRC3, one-shot
    fn recs(raw: &[u8]) -> [u8; 4] {
        let b = track_block(raw, 0, 6);
        [INAB, INCD, SRC3, REC_ONESHOT].map(|m| raw[b + m + 7])
    }

    /// Step 3 of T7 with these recorder bits (INAB, INCD, SRC3, one-shot)
    fn seed_rec(bank: &mut BankFile, bits: [bool; 4]) {
        let r = &mut audio(bank, 6).trig_masks.recorder;
        for (k, on) in bits.into_iter().enumerate() {
            mask_set(&mut r[8 * k..8 * k + 8], 2, on);
        }
    }

    #[test]
    fn rec_brushes_place_from_all_three_sources_and_remove_their_kind() {
        use TrigBrush::{Rec, RecOneshot};
        let (_, after, diff) = edited(0, tr(6, &[2], Rec, true));
        assert_eq!((recs(&after), diff.len()), ([4, 4, 4, 0], 3));
        let (_, after, diff) = edited(0, tr(6, &[2], RecOneshot, true));
        assert_eq!((recs(&after), diff.len()), ([4, 4, 4, 4], 4));
        for (brush, oneshot) in [(Rec, false), (RecOneshot, true)] {
            let seed = |b: &mut BankFile| seed_rec(b, [false, true, true, oneshot]);
            let (_, after, _) = edited_with(seed, 0, tr(6, &[2], brush, false));
            assert_eq!(recs(&after), [0, 0, 0, 0], "{brush:?}");
        }
    }

    /// As the other brushes do with another kind's trig: only the one-shot flag moves
    #[test]
    fn a_rec_brush_converts_the_other_kind_and_keeps_its_sources() {
        use TrigBrush::{Rec, RecOneshot};
        for (brush, oneshot) in [(Rec, true), (RecOneshot, false)] {
            let seed = |b: &mut BankFile| {
                base(b, 6, 2);
                seed_rec(b, [false, true, false, oneshot]);
            };
            let (_, after, diff) = edited_with(seed, 0, tr(6, &[2], brush, true));
            assert_eq!(recs(&after), [0, 4, 0, if oneshot { 0 } else { 4 }]);
            assert_eq!(diff.len(), 1, "{brush:?}");
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            seed(&mut bank);
            let wrong = apply_pattern_edit(&mut bank, 0, &tr(6, &[2], brush, false));
            assert!(wrong.is_err(), "{brush:?} does not remove the other kind");
        }
    }

    fn rec_source(steps: &[u8], source: u8, on: bool) -> PatternEdit {
        PatternEdit::RecSource {
            track: 6,
            steps: steps.to_vec(),
            source,
            on,
        }
    }

    #[test]
    fn a_rec_source_is_one_bit_on_each_step() {
        for source in 0..3u8 {
            for on in [true, false] {
                let seed = |b: &mut BankFile| {
                    base(b, 6, 2);
                    // One-shot, from the other two sources (all three to switch one off)
                    let mut bits = [true; 4];
                    bits[source as usize] = !on;
                    seed_rec(b, bits);
                };
                let (_, after, diff) = edited_with(seed, 0, rec_source(&[2], source, on));
                let b = track_block(&after, 0, 6);
                assert_eq!(diff, [b + [INAB, INCD, SRC3][source as usize] + 7]);
                assert_eq!(after[diff[0]], if on { 4 } else { 0 });
            }
        }
        // Steps 1 and 2, INAB on the first only: switching it on evens them out
        let seed = |b: &mut BankFile| {
            let r = &mut audio(b, 6).trig_masks.recorder;
            r[7] = 0b01;
            r[8 + 7] = 0b11;
        };
        let (_, after, _) = edited_with(seed, 0, rec_source(&[0, 1], 0, true));
        assert_eq!(recs(&after), [3, 3, 0, 0]);
    }

    #[test]
    fn a_rec_source_edit_needs_a_rec_trig_and_leaves_it_one() {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        // Step 3 records from INCD only, step 1 from INAB and INCD, step 2 holds none
        seed_rec(&mut bank, [false, true, false, false]);
        let r = &mut audio(&mut bank, 6).trig_masks.recorder;
        r[7] |= 1;
        r[8 + 7] |= 1;
        let before = bank.to_bytes().unwrap();
        for (edit, why) in [
            (rec_source(&[0, 1], 0, true), "Step 2 has no recorder trig"),
            (
                rec_source(&[0, 2], 1, false),
                "Step 3 records from nothing else",
            ),
        ] {
            assert_eq!(
                apply_pattern_edit(&mut bank, 0, &edit),
                Err(why.to_string())
            );
            assert_eq!(bank.to_bytes().unwrap(), before, "{why}");
        }
        assert_eq!(
            apply_pattern_edit(&mut bank, 2, &tr(6, &[0], TrigBrush::Rec, true)),
            Ok("Place recorder trig on T7 step 1 of pattern 3".to_string())
        );
        for (source, on, label) in [
            (0, false, "Stop recording INAB on T7 step 1 of pattern 3"),
            (0, true, "Record INAB on T7 step 1 of pattern 3"),
            (2, false, "Stop recording SRC3 on T7 step 1 of pattern 3"),
        ] {
            assert_eq!(
                apply_pattern_edit(&mut bank, 2, &rec_source(&[0], source, on)),
                Ok(label.to_string())
            );
        }
    }

    #[test]
    fn erase_keeps_swing() {
        // Step 1 is a default swing step
        let (_, after, _) = edited_with(
            |bank| {
                base(bank, 7, 1);
                let m = &mut audio(bank, 7).trig_masks;
                mask_set(&mut m.slide, 1, true);
                mask_set(&mut m.recorder[0..8], 1, true);
                mask_set(&mut m.recorder[24..32], 1, true);
            },
            0,
            tr(7, &[1], TrigBrush::Erase, false),
        );
        let b = track_block(&after, 0, 7);
        for off in [TRIGGER, SLIDE, INAB, REC_ONESHOT] {
            assert_eq!(after[b + off + 7], 0, "mask at +{off}");
        }
        assert_eq!(after[b + SWING + 7], 170);
        assert!(all_255(&after[b + PLOCKS + 32..b + PLOCKS + 64]));
        assert_eq!(after[b + STEP_BYTES + 2..b + STEP_BYTES + 4], [96, 128]);
    }

    #[test]
    fn mixed_steps_wait_for_erase() {
        let seed = |bank: &mut BankFile| {
            let m = &mut audio(bank, 0).trig_masks;
            mask_set(&mut m.trigger, 0, true);
            mask_set(&mut m.oneshot, 0, true);
        };
        for brush in [TrigBrush::Trig, TrigBrush::Lock] {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            seed(&mut bank);
            let before = bank.to_bytes().unwrap();
            assert!(apply_pattern_edit(&mut bank, 0, &tr(0, &[0], brush, true)).is_err());
            assert_eq!(bank.to_bytes().unwrap(), before, "{brush:?}");
        }
        // Erase clears it with the Remove rule, and nothing else moves
        let (_, after, diff) = edited_with(
            |bank| {
                seed(bank);
                let t = audio(bank, 0);
                t.plocks.0[0].machine.param1 = 4;
                t.trig_offsets_repeats_conditions[0] = [96, 129];
            },
            0,
            tr(0, &[0], TrigBrush::Erase, false),
        );
        let b = track_block(&after, 0, 0);
        assert_eq!(after[b + TRIGGER + 7], 0);
        assert_eq!(after[b + ONESHOT + 7], 0);
        assert!(all_255(&after[b + PLOCKS..b + PLOCKS + 32]));
        assert_eq!(after[b + STEP_BYTES..b + STEP_BYTES + 2], [96, 128]);
        assert_eq!(
            diff,
            [
                b + TRIGGER + 7,
                b + ONESHOT + 7,
                b + PLOCKS,
                b + STEP_BYTES + 1
            ]
        );
    }

    #[test]
    fn midi_removal_keeps_count_and_micro_timing() {
        // D08 M3: the audio Remove rule, at the MIDI block's offsets
        let (_, after, diff) = edited_with(
            |bank| {
                let t = &mut bank.patterns.0[0].midi_track_trigs.0[0];
                mask_set(&mut t.trig_masks.trigger, 0, true);
                t.plocks[0].midi.note = 60;
                t.trig_offsets_repeats_conditions[0] = [96, 129];
            },
            0,
            tr(8, &[0], TrigBrush::Trig, false),
        );
        let m = track_block(&after, 0, 8);
        assert_eq!(after[m + TRIGGER + 7], 0);
        assert!(all_255(&after[m + MIDI_PLOCKS..m + MIDI_PLOCKS + 32]));
        assert_eq!(
            after[m + MIDI_STEP_BYTES..m + MIDI_STEP_BYTES + 2],
            [96, 128]
        );
        assert_eq!(diff.len(), 3, "{diff:?}");
        assert!(diff.iter().all(|&i| (m..m + 2233).contains(&i)), "{diff:?}");
    }

    #[test]
    fn midi_tracks_use_their_block() {
        let (_, after, diff) = edited(0, tr(8, &[0], TrigBrush::Lock, true));
        let m = track_block(&after, 0, 8);
        assert_eq!(after[m + PLOCK + 7], 1);
        assert!(all_255(&after[m + MIDI_PLOCKS..m + MIDI_PLOCKS + 32]));
        assert_eq!(after[m + MIDI_STEP_BYTES..m + MIDI_STEP_BYTES + 2], [0, 0]);
        assert!(diff.iter().all(|&i| (m..m + 2233).contains(&i)), "{diff:?}");
        let (_, after, _) = edited(0, tr(8, &[1], TrigBrush::Swing, false));
        assert_eq!(after[m + MIDI_SWING + 7], 168);
    }

    #[test]
    fn a_drag_is_one_edit() {
        let (_, after, diff) = edited(0, tr(0, &[0, 1, 2, 3], TrigBrush::Trig, true));
        let b = track_block(&after, 0, 0);
        assert_eq!(diff, [b + TRIGGER + 7]);
        assert_eq!(after[b + TRIGGER + 7], 0x0F);
    }

    #[test]
    fn an_edit_with_a_step_it_cannot_take_changes_nothing() {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        mask_set(&mut audio(&mut bank, 0).trig_masks.trigger, 1, true);
        let before = bank.to_bytes().unwrap();
        assert_eq!(
            apply_pattern_edit(&mut bank, 0, &tr(0, &[0, 1], TrigBrush::Trig, true)),
            Err("Step 2 cannot take this edit".to_string())
        );
        assert_eq!(bank.to_bytes().unwrap(), before);
    }

    #[test]
    fn undo_labels_name_the_action() {
        use TrigBrush::*;
        assert_eq!(
            trigs_label(3, 1, &[0, 1, 2, 3], Lock, true),
            "Place lock trigs on T2 steps 1-4 of pattern 3"
        );
        assert_eq!(
            trigs_label(1, 0, &[4], Trig, false),
            "Remove sample trig on T1 step 5 of pattern 1"
        );
        assert_eq!(
            trigs_label(1, 8, &[0], Trig, true),
            "Place note trig on M1 step 1 of pattern 1"
        );
        assert_eq!(
            trigs_label(16, 7, &[0, 1, 8], Erase, false),
            "Clear trigs on T8 steps 1-2, 9 of pattern 16"
        );
        assert_eq!(
            trigs_label(1, 0, &[0, 2], RecOneshot, true),
            "Place one-shot recorder trigs on T1 steps 1, 3 of pattern 1"
        );
    }

    #[test]
    fn trig_edit_errors_say_what_is_wrong() {
        let err = |edit: PatternEdit| {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            apply_pattern_edit(&mut bank, 0, &edit).unwrap_err()
        };
        assert_eq!(err(tr(0, &[3, 3], TrigBrush::Trig, true)), "duplicate step");
        assert_eq!(
            err(tr(0, &[3], TrigBrush::Erase, true)),
            "Clear only removes"
        );
        let source = |track, source| {
            err(PatternEdit::RecSource {
                track,
                steps: vec![3],
                source,
                on: true,
            })
        };
        assert_eq!(source(8, 0), "track out of range");
        assert_eq!(source(0, 3), "recording source out of range");
    }

    #[test]
    fn every_pinned_transition_names_a_real_state() {
        let main = ["none", "trig", "lock", "trigless", "oneshot"];
        for key in pinned() {
            let (kind, rest) = key.split_once(':').unwrap();
            let (brush, from) = rest.split_once('/').unwrap();
            let froms: Vec<&str> = match brush {
                "trig" | "lock" | "trigless" | "oneshot" => main.to_vec(),
                "swing" | "slide" => vec!["off", "on"],
                "rec" | "rec_oneshot" => vec!["none", "rec"],
                "erase" => [&main[..], &["unclassified"]].concat(),
                _ => panic!("{key}: unknown brush"),
            };
            assert!(froms.contains(&from), "{key}: unknown state");
            match kind {
                "audio" => {}
                "midi" => assert!(
                    !matches!(brush, "oneshot" | "slide" | "rec" | "rec_oneshot")
                        && from != "oneshot",
                    "{key}: not on MIDI tracks"
                ),
                _ => panic!("{key}: unknown track kind"),
            }
        }
        assert_eq!(pinned().len(), 52);
    }

    // Piece (c) phase 2: step edits (device round 4, Testing/trig-editing-test)

    /// A sample (audio) or note (MIDI) trig on each step of pattern 0
    fn trig_on(bank: &mut BankFile, track: u8, steps: &[usize]) {
        let p = &mut bank.patterns.0[0];
        for &s in steps {
            mask_set(mask_of(p, track, Mask::Trigger), s, true);
        }
    }

    fn lk(track: u8, steps: &[u8], position: u8, value: Option<u8>) -> PatternEdit {
        PatternEdit::Lock {
            track,
            steps: steps.to_vec(),
            position,
            value,
        }
    }

    fn record(raw: &[u8], track: u8, step: usize) -> usize {
        let base = if track < 8 { PLOCKS } else { MIDI_PLOCKS };
        track_block(raw, 0, track) + base + 32 * step
    }

    fn step_bytes_at(raw: &[u8], track: u8, step: usize) -> usize {
        let base = if track < 8 {
            STEP_BYTES
        } else {
            MIDI_STEP_BYTES
        };
        track_block(raw, 0, track) + base + 2 * step
    }

    #[test]
    fn lock_bytes_follow_round_4() {
        // E01 T1 s1: PTCH -12, LFO DEP1, AMP VOL, FX1 param 1, FX2 param 1
        for (pos, v) in [(0u8, 4u8), (9, 127), (15, 0), (18, 127), (24, 127)] {
            let (_, after, diff) =
                edited_with(|b| trig_on(b, 0, &[0]), 0, lk(0, &[0], pos, Some(v)));
            let at = record(&after, 0, 0) + pos as usize;
            assert_eq!(after[at], v, "position {pos}");
            assert_eq!(diff, vec![at], "position {pos}");
        }
    }

    #[test]
    fn midi_lock_bytes_follow_round_4() {
        // E01 M1 s1: NOTE C5, VEL 90, LEN 9, NOT2 +7, NOT3 -12, NOT4 +24; s2: CTRL2 CC5 = 1
        for (pos, v) in [
            (0u8, 72u8),
            (1, 90),
            (2, 9),
            (3, 71),
            (4, 52),
            (5, 88),
            (24, 1),
        ] {
            let (_, after, diff) =
                edited_with(|b| trig_on(b, 8, &[0]), 0, lk(8, &[0], pos, Some(v)));
            let at = record(&after, 8, 0) + pos as usize;
            assert_eq!(after[at], v, "position {pos}");
            assert_eq!(diff, vec![at], "position {pos}");
        }
    }

    fn notes(track: u8, steps: &[u8], locks: &[(u8, Option<u8>)]) -> PatternEdit {
        PatternEdit::Notes {
            track,
            steps: steps.to_vec(),
            locks: locks.to_vec(),
        }
    }

    #[test]
    fn a_chord_is_one_edit_and_touches_its_notes_alone() {
        // M1 s1-2: NOTE C5 and NOT2 +7 set, NOT4 taken out; NOT3 and VEL stay
        let (_, after, diff) = edited_with(
            |b| {
                trig_on(b, 8, &[0, 1]);
                for s in [0, 1] {
                    let m = &mut b.patterns.0[0].midi_track_trigs.0[0].plocks[s].midi;
                    (m.vel, m.not3, m.not4) = (90, 52, 88);
                }
            },
            0,
            notes(8, &[0, 1], &[(0, Some(72)), (3, Some(71)), (5, None)]),
        );
        let mut want = vec![];
        for s in [0, 1] {
            let at = record(&after, 8, s);
            assert_eq!(after[at..at + 6], [72, 90, 255, 71, 52, 255], "step {s}");
            want.extend([at, at + 3, at + 5]);
        }
        assert_eq!(diff, want);
    }

    #[test]
    fn note_moved_alone_leaves_the_other_notes_at_their_pitch() {
        // The part: C4, a NOT4 of its own at +12. s1: NOTE C5, NOT2 +7, NOT3 off; s2: the
        // part's NOTE, NOT2 -2; s3: NOTE G9, NOT3 -60; s4: its NOT2 on the new NOTE already
        let (_, after, diff) = edited_with(
            |b| {
                trig_on(b, 8, &[0, 1, 2, 3]);
                let own = &mut b.parts.unsaved.0[0].midi_track_params_values[0].midi;
                (own.note, own.not2, own.not3, own.not4) = (60, 64, 64, 76);
                let steps = &mut b.patterns.0[0].midi_track_trigs.0[0].plocks;
                (steps[0].midi.note, steps[0].midi.vel) = (72, 90);
                (steps[0].midi.not2, steps[0].midi.not3) = (71, 64);
                steps[1].midi.not2 = 62;
                (steps[2].midi.note, steps[2].midi.not3) = (127, 4);
                steps[3].midi.not2 = 66;
            },
            0,
            PatternEdit::Note {
                track: 8,
                steps: vec![0, 1, 2, 3],
                value: Some(62),
            },
        );
        let of = |s: usize| after[record(&after, 8, s)..][..6].to_vec();
        // NOTE, VEL, LEN, NOT2, NOT3, NOT4: G5, C6
        assert_eq!(of(0), [62, 90, 255, 81, 64, 86]);
        // A#3 and C5, from C4
        assert_eq!(of(1), [62, 255, 255, 60, 255, 74]);
        // G4; G10 is out of reach, 63 above is as near as it gets
        assert_eq!(of(2), [62, 255, 255, 255, 69, 127]);
        // D4 is NOTE's own now
        assert_eq!(of(3), [62, 255, 255, 64, 255, 74]);
        let notes = [0, 3, 4, 5];
        assert!(diff
            .iter()
            .all(|at| (0..4).any(|s| notes.contains(&at.wrapping_sub(record(&after, 8, s))))));
    }

    #[test]
    fn note_alone_counts_from_the_part_its_pattern_is_linked_to() {
        // The last step of the last track. Part 3 plays D3 and +3, Part 1 other notes
        let (_, after, diff) = edited_with(
            |b| {
                b.patterns.0[0].part_assignment = 2;
                trig_on(b, 15, &[63]);
                for (part, note, not2) in [(0, 60, 76), (2, 50, 67)] {
                    let own = &mut b.parts.unsaved.0[part].midi_track_params_values[7].midi;
                    (own.note, own.not2, own.not3, own.not4) = (note, not2, 64, 64);
                }
            },
            0,
            PatternEdit::Note {
                track: 15,
                steps: vec![63],
                value: Some(52),
            },
        );
        let at = record(&after, 15, 63);
        assert_eq!(after[at..at + 6], [52, 255, 255, 65, 255, 255]);
        assert_eq!(diff, [at, at + 3]);
    }

    #[test]
    fn note_alone_keeps_the_other_notes_within_reach_at_both_ends() {
        for (from, to, held, want) in [
            // Up 127: 54 below becomes 64 below, as far as it goes
            (0, 127, 10, 0),
            // Down 127: 56 above becomes 63 above
            (127, 0, 120, 127),
            // The last distances that fit
            (60, 124, 64 + 1, 1),
            (60, 0, 64 + 3, 127),
        ] {
            let (_, after, _) = edited_with(
                |b| {
                    trig_on(b, 8, &[0]);
                    let m = &mut b.patterns.0[0].midi_track_trigs.0[0].plocks[0].midi;
                    (m.note, m.not2) = (from, held);
                },
                0,
                PatternEdit::Note {
                    track: 8,
                    steps: vec![0],
                    value: Some(to),
                },
            );
            let at = record(&after, 8, 0);
            assert_eq!(
                (after[at], after[at + 3]),
                (to, want),
                "{from} to {to}, held {held}"
            );
        }
    }

    #[test]
    fn note_alone_set_where_it_is_changes_nothing() {
        let (_, _, diff) = edited_with(
            |b| {
                trig_on(b, 8, &[0]);
                let m = &mut b.patterns.0[0].midi_track_trigs.0[0].plocks[0].midi;
                (m.note, m.not2, m.not3, m.not4) = (72, 71, 64, 52);
            },
            0,
            PatternEdit::Note {
                track: 8,
                steps: vec![0],
                value: Some(72),
            },
        );
        assert_eq!(diff, [0usize; 0]);
    }

    #[test]
    fn note_taken_away_alone_leaves_the_other_notes_at_their_pitch() {
        // The part: C4, a NOT4 of its own at +12. s1: NOTE C5, NOT2 +7; s2: no NOTE lock, NOT2
        // +7; s3: NOTE locked at the part's own C4; s4: NOTE G9, NOT2 +60, out of reach from C4
        let (_, after, diff) = edited_with(
            |b| {
                trig_on(b, 8, &[0, 1, 2, 3]);
                let own = &mut b.parts.unsaved.0[0].midi_track_params_values[0].midi;
                (own.note, own.not2, own.not3, own.not4) = (60, 64, 64, 76);
                let steps = &mut b.patterns.0[0].midi_track_trigs.0[0].plocks;
                (steps[0].midi.note, steps[0].midi.not2) = (72, 71);
                steps[0].midi.vel = 90;
                steps[1].midi.not2 = 71;
                (steps[2].midi.note, steps[2].midi.not2) = (60, 71);
                (steps[3].midi.note, steps[3].midi.not2) = (127, 124);
            },
            0,
            PatternEdit::Note {
                track: 8,
                steps: vec![0, 1, 2, 3],
                value: None,
            },
        );
        let of = |s: usize| after[record(&after, 8, s)..][..6].to_vec();
        // NOTE, VEL, LEN, NOT2, NOT3, NOT4: G5 and C6 as before, counted from C4
        assert_eq!(of(0), [255, 90, 255, 83, 255, 88]);
        // NOTE did not move: nothing is written, the part's NOT4 is no lock
        assert_eq!(of(1), [255, 255, 255, 71, 255, 255]);
        assert_eq!(of(2), [255, 255, 255, 71, 255, 255]);
        assert_eq!(of(3), [255, 255, 255, 127, 255, 127]);
        assert!(!diff.contains(&record(&after, 8, 1)));
    }

    #[test]
    fn a_chord_taken_away_leaves_the_steps_other_locks() {
        let (_, after, diff) = edited_with(
            |b| {
                trig_on(b, 15, &[63]);
                let m = &mut b.patterns.0[0].midi_track_trigs.0[7].plocks[63].midi;
                (m.note, m.vel, m.len) = (72, 90, 9);
                (m.not2, m.not3, m.not4) = (71, 52, 88);
            },
            0,
            notes(15, &[63], &[(0, None), (3, None), (4, None), (5, None)]),
        );
        let at = record(&after, 15, 63);
        assert_eq!(after[at..at + 6], [255, 90, 9, 255, 255, 255]);
        assert_eq!(diff, [at, at + 3, at + 4, at + 5]);
    }

    #[test]
    fn note_alone_is_refused_off_midi_tracks_and_off_trigs() {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        trig_on(&mut bank, 0, &[0]);
        trig_on(&mut bank, 8, &[0]);
        let before = bank.clone();
        for (track, steps, value, why) in [
            (0, vec![0], 60, "track out of range"),
            (16, vec![0], 60, "track out of range"),
            (8, vec![64], 60, "step out of range"),
            (8, vec![0], 128, "lock value out of range"),
            (8, vec![0, 1], 60, "Step 2 has no trig"),
        ] {
            let edit = PatternEdit::Note {
                track,
                steps,
                value: Some(value),
            };
            assert_eq!(
                apply_pattern_edit(&mut bank, 0, &edit),
                Err(why.to_string()),
                "{edit:?}"
            );
        }
        assert_eq!(bank.patterns, before.patterns);
    }

    #[test]
    fn notes_are_refused_off_midi_tracks_off_the_notes_and_off_trigs() {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        trig_on(&mut bank, 0, &[0]);
        trig_on(&mut bank, 8, &[0]);
        let before = bank.clone();
        let c5 = (0, Some(72));
        for (edit, why) in [
            (notes(0, &[0], &[c5]), "track out of range"),
            (notes(16, &[0], &[c5]), "track out of range"),
            (notes(8, &[64], &[c5]), "step out of range"),
            (notes(8, &[0], &[]), "notes out of range"),
            // VEL and LEN are no notes, a page further neither
            (notes(8, &[0], &[c5, (1, Some(90))]), "note out of range"),
            (notes(8, &[0], &[(2, None)]), "note out of range"),
            (notes(8, &[0], &[(6, Some(1))]), "note out of range"),
            (notes(8, &[0], &[c5, (0, None)]), "duplicate note"),
            (notes(8, &[0], &[(3, Some(128))]), "lock value out of range"),
            (notes(8, &[0, 1], &[c5]), "Step 2 has no trig"),
        ] {
            assert_eq!(
                apply_pattern_edit(&mut bank, 0, &edit),
                Err(why.to_string()),
                "{edit:?}"
            );
        }
        assert_eq!(bank.patterns, before.patterns);
    }

    #[test]
    fn every_record_position_is_its_own_byte() {
        for track in [3u8, 12] {
            for pos in 0..30u8 {
                let (_, after, diff) = edited_with(
                    |b| trig_on(b, track, &[7]),
                    0,
                    lk(track, &[7], pos, Some(100)),
                );
                let at = record(&after, track, 7) + pos as usize;
                assert_eq!(diff, vec![at], "track {track} position {pos}");
                assert_eq!(after[at], 100);
            }
        }
    }

    #[test]
    fn removing_a_lock_keeps_the_others() {
        // E01 T1 s2: PTCH 124 and STRT locked, STRT removed
        let (before, after, diff) = edited_with(
            |b| {
                trig_on(b, 0, &[0]);
                let m = &mut audio(b, 0).plocks.0[0].machine;
                m.param1 = 124;
                m.param2 = 10;
            },
            0,
            lk(0, &[0], 1, None),
        );
        let r = record(&after, 0, 0);
        assert_eq!(before[r + 1], 10);
        assert_eq!(after[r], 124);
        assert_eq!(after[r + 1], 255);
        assert_eq!(diff, vec![r + 1]);
    }

    #[test]
    fn several_steps_are_one_edit() {
        let (_, after, diff) = edited_with(
            |b| trig_on(b, 0, &[0, 5, 63]),
            0,
            lk(0, &[0, 5, 63], 15, Some(100)),
        );
        let want: Vec<usize> = [0, 5, 63]
            .iter()
            .map(|&s| record(&after, 0, s) + 15)
            .collect();
        assert_eq!(diff, want);
        assert!(want.iter().all(|&i| after[i] == 100));
    }

    fn machine(bank: &mut BankFile, part: usize, track: usize, kind: u8) {
        bank.parts.unsaved.0[part].audio_track_machine_types[track] = kind;
    }

    fn sl(track: u8, steps: &[u8], slot: Option<u8>) -> PatternEdit {
        PatternEdit::SampleLock {
            track,
            steps: steps.to_vec(),
            slot,
        }
    }

    #[test]
    fn sample_lock_follows_round_4() {
        // E01 T1 s5: Flex slot 3 -> byte 31 = 2, byte 30 left alone
        let (before, after, diff) = edited_with(
            |b| {
                trig_on(b, 0, &[4]);
                machine(b, 0, 0, 1);
            },
            0,
            sl(0, &[4], Some(3)),
        );
        let r = record(&after, 0, 4);
        assert_eq!(after[r + 31], 2);
        assert_eq!(after[r + 30], before[r + 30]);
        assert_eq!(diff, vec![r + 31]);
        // E01 T2 s5: Static slot 4 -> byte 31 = 3
        let (_, after, _) = edited_with(
            |b| {
                trig_on(b, 1, &[4]);
                machine(b, 0, 1, 0);
            },
            0,
            sl(1, &[4], Some(4)),
        );
        assert_eq!(after[record(&after, 1, 4) + 31], 3);
        // TRK DEFAULT
        let (_, after, _) = edited_with(
            |b| {
                trig_on(b, 0, &[4]);
                machine(b, 0, 0, 1);
                audio(b, 0).plocks.0[4].flex_slot_id = 5;
            },
            0,
            sl(0, &[4], None),
        );
        assert_eq!(after[record(&after, 0, 4) + 31], 255);
    }

    #[test]
    fn sample_lock_reads_the_linked_part() {
        let seed = |b: &mut BankFile, linked: u8| {
            trig_on(b, 0, &[0]);
            trig_on(b, 8, &[0]);
            b.patterns.0[0].part_assignment = linked;
            machine(b, 0, 0, 2); // Part 1 T1 Thru
            machine(b, 1, 0, 1); // Part 2 T1 Flex
        };
        let (_, after, _) = edited_with(|b| seed(b, 1), 0, sl(0, &[0], Some(1)));
        assert_eq!(after[record(&after, 0, 0) + 31], 0);
        for (linked, edit, want) in [
            (0, sl(0, &[0], Some(1)), "T1 plays no sample"),
            (1, sl(8, &[0], Some(1)), "M1 plays no sample"),
        ] {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            seed(&mut bank, linked);
            let before = bank.to_bytes().unwrap();
            assert_eq!(apply_pattern_edit(&mut bank, 0, &edit).unwrap_err(), want);
            assert_eq!(bank.to_bytes().unwrap(), before);
        }
    }

    #[test]
    fn pickup_parameters_refuse_a_lock() {
        // Manual A.5: Pickup machine parameters can not be locked
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        trig_on(&mut bank, 0, &[0]);
        machine(&mut bank, 0, 0, 4);
        let before = bank.to_bytes().unwrap();
        for position in 0..6 {
            assert_eq!(
                apply_pattern_edit(&mut bank, 0, &lk(0, &[0], position, Some(64))).unwrap_err(),
                "T1 runs a Pickup machine, whose parameters cannot be locked"
            );
        }
        assert_eq!(bank.to_bytes().unwrap(), before);
        // Its other pages lock as on any machine
        apply_pattern_edit(&mut bank, 0, &lk(0, &[0], 15, Some(64))).unwrap();
    }

    fn mt(track: u8, steps: &[u8], offset: i8) -> PatternEdit {
        PatternEdit::MicroTiming {
            track,
            steps: steps.to_vec(),
            offset,
        }
    }

    fn cond(track: u8, steps: &[u8], condition: u8) -> PatternEdit {
        PatternEdit::Condition {
            track,
            steps: steps.to_vec(),
            condition,
        }
    }

    fn count(track: u8, steps: &[u8], count: u8) -> PatternEdit {
        PatternEdit::TrigCount {
            track,
            steps: steps.to_vec(),
            count,
        }
    }

    fn step_bytes_after(seed: [u8; 2], track: u8, edit: PatternEdit) -> [u8; 2] {
        let (_, after, diff) = edited_with(
            |b| {
                trig_on(b, track, &[0]);
                let p = &mut b.patterns.0[0];
                if track < 8 {
                    p.audio_track_trigs.0[track as usize].trig_offsets_repeats_conditions[0] = seed;
                } else {
                    p.midi_track_trigs.0[track as usize - 8].trig_offsets_repeats_conditions[0] =
                        seed;
                }
            },
            0,
            edit,
        );
        let at = step_bytes_at(&after, track, 0);
        assert!(diff.iter().all(|&i| i == at || i == at + 1), "{diff:?}");
        [after[at], after[at + 1]]
    }

    #[test]
    fn micro_timing_bytes_follow_round_4() {
        // E02 T1 s1-6: +1/192, +11/192, +23/384, -1/384, -23/384, -11/192
        for (m, want) in [
            (2i8, [1u8, 0u8]),
            (22, [11, 0]),
            (23, [11, 128]),
            (-1, [31, 128]),
            (-23, [20, 128]),
            (-22, [21, 0]),
        ] {
            assert_eq!(step_bytes_after([0, 0], 0, mt(0, &[0], m)), want, "{m}");
        }
        // E01 M1 s3: FILL, +1/192
        assert_eq!(step_bytes_after([0, 1], 8, mt(8, &[0], 2)), [1, 1]);
    }

    #[test]
    fn condition_and_count_bytes_follow_round_4() {
        // E02 T2 s1-8: NOT FILL, PRE, NOT NEI, 1ST, 1%, 99%, 1:2, 8:8
        for c in [2u8, 3, 6, 7, 9, 29, 30, 64] {
            assert_eq!(step_bytes_after([0, 0], 1, cond(1, &[0], c)), [0, c]);
        }
        // E03 T2 s1: count 3; the ends of the range
        assert_eq!(step_bytes_after([0, 0], 1, count(1, &[0], 3)), [64, 0]);
        assert_eq!(step_bytes_after([96, 0], 1, count(1, &[0], 1)), [0, 0]);
        assert_eq!(step_bytes_after([0, 0], 1, count(1, &[0], 8)), [224, 0]);
    }

    #[test]
    fn step_byte_edits_keep_the_other_bits() {
        // The D02 base: count 4, FILL, +1/384
        let base = [96, 129];
        assert_eq!(step_bytes_after(base, 0, mt(0, &[0], -1)), [127, 129]);
        assert_eq!(step_bytes_after(base, 0, cond(0, &[0], 64)), [96, 192]);
        assert_eq!(step_bytes_after(base, 0, count(0, &[0], 3)), [64, 129]);
        assert_eq!(step_bytes_after(base, 8, cond(8, &[0], 0)), [96, 128]);
    }

    #[test]
    fn micro_timing_round_trips_through_the_reader() {
        fn gcd(a: i32, b: i32) -> i32 {
            if b == 0 {
                a
            } else {
                gcd(b, a % b)
            }
        }
        for m in -23i8..=23 {
            let bytes = step_bytes_after([0, 0], 0, mt(0, &[0], m));
            let want = (m != 0).then(|| {
                let n = (m as i32).abs();
                let g = gcd(n, 384);
                format!("{}{}/{}", if m > 0 { '+' } else { '-' }, n / g, 384 / g)
            });
            assert_eq!(
                crate::project_reader::parse_micro_timing(bytes),
                want,
                "{m}"
            );
        }
    }

    #[test]
    fn step_edits_refuse_a_step_with_no_trig() {
        for edit in [
            lk(0, &[0, 1], 0, Some(4)),
            sl(0, &[0, 1], Some(1)),
            cond(0, &[0, 1], 1),
            count(0, &[0, 1], 2),
            mt(0, &[0, 1], 1),
        ] {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            trig_on(&mut bank, 0, &[0]);
            machine(&mut bank, 0, 0, 1);
            let before = bank.to_bytes().unwrap();
            assert_eq!(
                apply_pattern_edit(&mut bank, 0, &edit).unwrap_err(),
                "Step 2 has no trig",
                "{edit:?}"
            );
            assert_eq!(bank.to_bytes().unwrap(), before, "{edit:?}");
        }
    }

    #[test]
    fn step_edits_refuse_out_of_range() {
        let bad = [
            lk(16, &[0], 0, Some(0)),
            lk(0, &[], 0, Some(0)),
            lk(0, &[64], 0, Some(0)),
            lk(0, &[3, 3], 0, Some(0)),
            lk(0, &[0], 30, Some(0)),
            lk(0, &[0], 0, Some(128)),
            sl(0, &[0], Some(0)),
            sl(0, &[0], Some(129)),
            cond(0, &[0], 65),
            count(0, &[0], 0),
            count(0, &[0], 9),
            mt(0, &[0], 24),
            mt(0, &[0], -24),
        ];
        for edit in bad {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            trig_on(&mut bank, 0, &[0, 3]);
            machine(&mut bank, 0, 0, 1);
            let before = bank.to_bytes().unwrap();
            assert!(apply_pattern_edit(&mut bank, 0, &edit).is_err(), "{edit:?}");
            assert_eq!(bank.to_bytes().unwrap(), before, "{edit:?}");
        }
    }

    #[test]
    fn step_edits_arrive_as_tagged_json() {
        let parse = |s: &str| serde_json::from_str::<PatternEdit>(s).unwrap();
        assert_eq!(
            parse(r#"{"kind":"lock","track":0,"steps":[0],"position":15,"value":null}"#),
            lk(0, &[0], 15, None)
        );
        assert_eq!(
            parse(r#"{"kind":"lock","track":8,"steps":[1,2],"position":0,"value":72}"#),
            lk(8, &[1, 2], 0, Some(72))
        );
        assert_eq!(
            parse(r#"{"kind":"sample_lock","track":1,"steps":[4],"slot":3}"#),
            sl(1, &[4], Some(3))
        );
        assert_eq!(
            parse(r#"{"kind":"sample_lock","track":1,"steps":[4],"slot":null}"#),
            sl(1, &[4], None)
        );
        assert_eq!(
            parse(r#"{"kind":"condition","track":0,"steps":[0],"condition":2}"#),
            cond(0, &[0], 2)
        );
        assert_eq!(
            parse(r#"{"kind":"trig_count","track":0,"steps":[0],"count":3}"#),
            count(0, &[0], 3)
        );
        assert_eq!(
            parse(r#"{"kind":"micro_timing","track":0,"steps":[0],"offset":-23}"#),
            mt(0, &[0], -23)
        );
        assert_eq!(
            parse(r#"{"kind":"rec_source","track":6,"steps":[2],"source":1,"on":false}"#),
            rec_source(&[2], 1, false)
        );
        assert_eq!(
            parse(r#"{"kind":"note","track":8,"steps":[2],"value":60}"#),
            PatternEdit::Note {
                track: 8,
                steps: vec![2],
                value: Some(60)
            }
        );
        // The x on NOTE
        assert_eq!(
            parse(r#"{"kind":"note","track":8,"steps":[2],"value":null}"#),
            PatternEdit::Note {
                track: 8,
                steps: vec![2],
                value: None
            }
        );
        assert_eq!(
            parse(r#"{"kind":"notes","track":8,"steps":[2],"locks":[[0,72],[3,null]]}"#),
            notes(8, &[2], &[(0, Some(72)), (3, None)])
        );
    }

    #[test]
    fn step_edit_labels_name_the_page() {
        let label = |pattern: u8, edit: PatternEdit| {
            let mut bank =
                BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
            for t in [0u8, 8] {
                let p = &mut bank.patterns.0[pattern as usize];
                for s in 0..8 {
                    mask_set(mask_of(p, t, Mask::Trigger), s, true);
                }
            }
            machine(&mut bank, 0, 0, 1);
            apply_pattern_edit(&mut bank, pattern, &edit).unwrap()
        };
        assert_eq!(
            label(2, lk(0, &[0, 1, 2, 3], 15, Some(100))),
            "Lock AMP 4 on T1 steps 1-4 of pattern 3"
        );
        assert_eq!(
            label(0, lk(8, &[1], 0, None)),
            "Remove NOTE 1 lock on M1 step 2 of pattern 1"
        );
        assert_eq!(
            label(0, lk(0, &[0], 24, Some(1))),
            "Lock FX2 1 on T1 step 1 of pattern 1"
        );
        assert_eq!(
            label(0, notes(8, &[1, 2], &[(0, Some(60)), (3, None)])),
            "Set notes on M1 steps 2-3 of pattern 1"
        );
        let note = PatternEdit::Note {
            track: 8,
            steps: vec![1],
            value: Some(60),
        };
        assert_eq!(label(0, note), "Set NOTE on M1 step 2 of pattern 1");
        let note = PatternEdit::Note {
            track: 8,
            steps: vec![1],
            value: None,
        };
        assert_eq!(label(0, note), "Remove NOTE lock on M1 step 2 of pattern 1");
        assert_eq!(
            label(0, sl(0, &[4], Some(3))),
            "Lock sample slot 3 on T1 step 5 of pattern 1"
        );
        assert_eq!(
            label(0, sl(0, &[4], None)),
            "Remove sample lock on T1 step 5 of pattern 1"
        );
        assert_eq!(
            label(0, cond(0, &[4], 1)),
            "Set trig condition on T1 step 5 of pattern 1"
        );
        assert_eq!(
            label(0, count(0, &[4], 3)),
            "Set trig count 3 on T1 step 5 of pattern 1"
        );
        assert_eq!(
            label(0, mt(0, &[4], 1)),
            "Set micro-timing on T1 step 5 of pattern 1"
        );
    }

    // -- copy, paste, clear (piece (d)) -----------------------------------------------

    /// T1 and M1 of pattern 0 with one of everything on step 1, a lock trig on step 3 and a
    /// trig past the pattern's end on step 40; T2 and M2 with other values on step 9
    fn filled(bank: &mut BankFile) {
        for (track, other) in [(0u8, 1u8), (8, 9)] {
            let p = &mut bank.patterns.0[0];
            for (st, mask) in [(0, Mask::Trigger), (2, Mask::Plock), (39, Mask::Trigger)] {
                mask_set(mask_of(p, track, mask), st, true);
            }
            for pos in 0..30 {
                *lock_byte(p, track, 0, pos) = 10 + pos;
                *lock_byte(p, other, 8, pos) = 90 + pos;
            }
            *lock_byte(p, track, 2, 7) = 77;
            *step_bytes(p, track, 0) = [3 << 5 | 6, 0x80 | 31];
            *step_bytes(p, other, 8) = [1 << 5, 2];
            mask_set(mask_of(p, other, Mask::Trigless), 8, true);
            // Swing trigs off the default, to tell the tracks apart
            mask_of(p, track, Mask::Swing).copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8]);
            settings(p, track).trig_mode = 2;
        }
        let a = audio(bank, 0);
        a.plocks.0[0].flex_slot_id = 5;
        a.swing_amount = 12;
        a.scale_per_track_mode.per_track_len = 12;
        mask_set(&mut a.trig_masks.slide, 0, true);
        for k in [1, 3] {
            mask_set(&mut a.trig_masks.recorder[8 * k..8 * k + 8], 0, true);
        }
        let m = &mut bank.patterns.0[0].midi_track_trigs.0[0];
        m.swing_amount = 13;
    }

    fn filled_bank() -> BankFile {
        let mut bank = BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
        filled(&mut bank);
        bank
    }

    fn copied_steps(track: u8, steps: &[u8]) -> Vec<StepData> {
        let what = CopyWhat::Steps {
            track,
            steps: steps.to_vec(),
        };
        match copy_pattern_data(&filled_bank(), 0, &what).unwrap() {
            Clip::Steps { steps } => steps,
            other => panic!("{other:?}"),
        }
    }

    fn copied_track(track: u8) -> TrackData {
        match copy_pattern_data(&filled_bank(), 0, &CopyWhat::Track { track }).unwrap() {
            Clip::Track { data } => data,
            other => panic!("{other:?}"),
        }
    }

    /// Whether `step` is in the 8-byte mask at `at`, by the device's byte order
    fn raw_bit(raw: &[u8], at: usize, step: usize) -> bool {
        raw[at + 7 - step / 8] >> (step % 8) & 1 == 1
    }

    /// Where a track's masks start in its block, the swing mask left out
    fn masks_at(track: u8) -> Vec<usize> {
        if track < 8 {
            // Trig, trigless, lock, one-shot, INAB, INCD, SRC3, rec one-shot, then slide
            vec![9, 17, 25, 33, 41, 49, 57, 65, 81]
        } else {
            vec![9, 17, 25]
        }
    }

    #[test]
    fn a_pasted_step_is_the_copied_one_byte_for_byte() {
        // Onto the other track's step 9, which holds other values
        for (from, to) in [(0u8, 1u8), (8, 9)] {
            let mut steps = copied_steps(from, &[0]);
            steps[0].step = 8;
            let (before, after, diff) =
                edited_with(filled, 0, PatternEdit::PasteSteps { track: to, steps });
            let (src, dst) = (record(&before, from, 0), record(&after, to, 8));
            assert_eq!(after[dst..dst + 32], before[src..src + 32]);
            let (src2, dst2) = (
                step_bytes_at(&before, from, 0),
                step_bytes_at(&after, to, 8),
            );
            assert_eq!(after[dst2..dst2 + 2], [3 << 5 | 6, 0x80 | 31]);
            assert_eq!(after[dst2..dst2 + 2], before[src2..src2 + 2]);
            let (a, b) = (track_block(&before, 0, from), track_block(&after, 0, to));
            for m in masks_at(from) {
                assert_eq!(raw_bit(&after, b + m, 8), raw_bit(&before, a + m, 0), "{m}");
            }
            // Nothing else moves: not the swing trigs, not another step, not another track
            let own = |i: usize| {
                (dst..dst + 32).contains(&i)
                    || (dst2..dst2 + 2).contains(&i)
                    || masks_at(to).iter().any(|m| i == b + m + 6)
            };
            assert!(diff.iter().all(|&i| own(i)), "{diff:?}");
        }
    }

    #[test]
    fn a_copied_step_without_a_trig_empties_the_one_it_lands_on() {
        let mut steps = copied_steps(0, &[1, 2]);
        (steps[0].step, steps[1].step) = (0, 39);
        let (_, after, _) = edited_with(filled, 0, PatternEdit::PasteSteps { track: 0, steps });
        let block = track_block(&after, 0, 0);
        assert!(masks_at(0).iter().all(|m| !raw_bit(&after, block + m, 0)));
        assert_eq!(after[record(&after, 0, 0)..][..32], [255; 32]);
        assert_eq!(after[step_bytes_at(&after, 0, 0)..][..2], [0, 0]);
        // The lock trig took the sample trig's place on step 40
        assert!(!raw_bit(&after, block + 9, 39) && raw_bit(&after, block + 25, 39));
        assert_eq!(after[record(&after, 0, 39) + 7], 77);
    }

    #[test]
    fn a_pasted_track_is_the_copied_one_but_for_its_number() {
        // Swing trigs, settings and the trigs past the end included
        for (from, to, size) in [(0u8, 5u8, 2338), (8, 13, 2233)] {
            let edit = PatternEdit::PasteTrack {
                track: to,
                data: copied_track(from),
                from: "T1 of A01".into(),
            };
            let (before, after, diff) = edited_with(filled, 3, edit);
            let src = track_block(&before, 0, from);
            let dst = track_block(&after, 3, to);
            assert_eq!(after[dst + 8], to % 8);
            assert_eq!(after[dst + 9..dst + size], before[src + 9..src + size]);
            assert!(diff.iter().all(|i| (dst + 9..dst + size).contains(i)));
            assert!(!diff.is_empty());
        }
    }

    #[test]
    fn a_pasted_pattern_is_the_copied_one_part_link_included() {
        let mut bank = filled_bank();
        bank.patterns.0[0].part_assignment = 2;
        bank.patterns.0[0].scale.master_len = 32;
        bank.patterns.0[0].tempo_1 = 9;
        bank.patterns.0[0].chain_behaviour.use_pattern_setting = 4;
        bank.patterns.0[6].part_assignment = 1;
        let Clip::Pattern { data } = copy_pattern_data(&bank, 0, &CopyWhat::Pattern).unwrap()
        else {
            panic!("a pattern")
        };
        let before = bank.to_bytes().unwrap();
        let edit = PatternEdit::PastePattern {
            data,
            from: "A01".into(),
        };
        assert_eq!(
            apply_pattern_edit(&mut bank, 6, &edit).unwrap(),
            "Paste A01 on pattern 7"
        );
        let after = bank.to_bytes().unwrap();
        let starts = pattern_block_starts(&before);
        let (src, dst) = (starts[0], starts[6]);
        // Part 3 comes along: pattern 7 was on Part 2 (OS 1.40C, octemu, 2026-12-29)
        assert_eq!((before[dst + 36588 - 5], after[dst + 36588 - 5]), (1, 2));
        assert_eq!(after[dst..dst + 36588], before[src..src + 36588]);
        assert_eq!(after[..dst], before[..dst]);
        let n = before.len() - 2;
        assert_eq!(after[dst + 36588..n], before[dst + 36588..n]);
    }

    #[test]
    fn a_cleared_track_loses_its_trigs_and_keeps_its_settings() {
        for track in [0u8, 8] {
            let seed = |bank: &mut BankFile| {
                filled(bank);
                // Bytes nobody has named yet
                bank.patterns.0[0].midi_track_trigs.0[0].trig_masks.unknown = [7; 8];
            };
            let (before, after, diff) = edited_with(seed, 0, PatternEdit::ClearTrack { track });
            let block = track_block(&after, 0, track);
            for m in masks_at(track) {
                assert_eq!(after[block + m..block + m + 8], [0; 8], "{m}");
            }
            for st in [0, 2, 39] {
                assert_eq!(after[record(&after, track, st)..][..32], [255; 32], "{st}");
            }
            // Condition, count and micro-timing go on every step, as on the device
            assert_eq!(after[step_bytes_at(&after, track, 0)..][..128], [0; 128]);
            // The swing trigs go back to every even step
            let swing = block + if track < 8 { 73 } else { 33 };
            assert_eq!(after[swing..swing + 8], [0xAA; 8]);
            let kept = |i: usize| {
                let at = i - block;
                // What lies between the masks and the lock records
                (if track < 8 { 89..98 } else { 41..57 }).contains(&at)
            };
            assert!(diff.iter().all(|&i| i > block && !kept(i)), "{diff:?}");
            // The neighbour is left alone
            let next = track_block(&after, 0, track + 1);
            assert!(diff.iter().all(|&i| i < next));
            assert_eq!(after[next..next + 2000], before[next..next + 2000]);
        }
    }

    #[test]
    fn a_cleared_pattern_resets_what_the_device_resets() {
        let mut bank = filled_bank();
        for t in [7u8, 15] {
            trig_on(&mut bank, t, &[63]);
        }
        let p = &mut bank.patterns.0[0];
        p.part_assignment = 2;
        p.tempo_1 = 9;
        p.chain_behaviour.use_pattern_setting = 5;
        (p.scale.master_len, p.scale.master_scale) = (48, 3);
        p.scale.scale_mode = 1;
        p.scale.master_len_per_track_multiplier = 255;
        p.scale.master_len_per_track = 255;
        p.scale.master_scale_per_track = 4;
        for t in [0usize, 7] {
            for s in [
                &mut p.audio_track_trigs.0[t].scale_per_track_mode,
                &mut p.midi_track_trigs.0[t].scale_per_track_mode,
            ] {
                (s.per_track_len, s.per_track_scale) = (12, 4);
            }
            p.audio_track_trigs.0[t].pattern_settings.plays_free = 1;
        }
        bank.patterns.0[1] = bank.patterns.0[0].clone();
        apply_pattern_edit(&mut bank, 0, &PatternEdit::ClearPattern).unwrap();
        let p = &bank.patterns.0[0];
        for t in 0..16 {
            for st in 0..64 {
                assert_eq!(main_kind(p, t, st), "none", "track {t} step {st}");
            }
        }
        for t in [0usize, 7] {
            for s in [
                &p.audio_track_trigs.0[t].scale_per_track_mode,
                &p.midi_track_trigs.0[t].scale_per_track_mode,
            ] {
                assert_eq!((s.per_track_len, s.per_track_scale), (16, 2));
            }
            assert_eq!(p.audio_track_trigs.0[t].pattern_settings.plays_free, 1);
        }
        let s = &p.scale;
        assert_eq!(
            (s.master_len_per_track_multiplier, s.master_len_per_track),
            (0, 64)
        );
        assert_eq!(s.master_scale_per_track, 2);
        // The rest stays: length, speed, mode, chain, tempo, part, swing amount
        assert_eq!((s.master_len, s.master_scale, s.scale_mode), (48, 3, 1));
        assert_eq!((p.part_assignment, p.tempo_1), (2, 9));
        assert_eq!(p.chain_behaviour.use_pattern_setting, 5);
        assert_eq!(p.audio_track_trigs.0[0].swing_amount, 12);
        assert_eq!(main_kind(&bank.patterns.0[1], 0, 0), "trig");
    }

    /// Octemu, OS 1.40C, 2026-12-29: round 5, patterns 1 to 4 and three more lengths
    #[test]
    fn a_shift_moves_each_step_but_its_swing_and_recorder_trigs() {
        for (right, to) in [(true, 1usize), (false, 15)] {
            for track in [0u8, 8] {
                let seed = |bank: &mut BankFile| {
                    filled(bank);
                    let p = &mut bank.patterns.0[0];
                    mask_set(mask_of(p, track, Mask::Trigger), 15, true);
                };
                let (before, after, diff) =
                    edited_with(seed, 0, PatternEdit::Shift { track, right });
                let block = track_block(&after, 0, track);
                // Steps 1 and 16 hold a trig, step 3 a lock trig, step 40 is past the end
                let (last, third) = if right { (0, 3) } else { (14, 1) };
                for st in 0..64 {
                    let trig = [to, last, 39].contains(&st);
                    assert_eq!(raw_bit(&after, block + 9, st), trig, "trig {st}");
                    assert_eq!(raw_bit(&after, block + 25, st), st == third, "lock {st}");
                    if track < 8 {
                        assert_eq!(raw_bit(&after, block + 81, st), st == to, "slide {st}");
                    }
                }
                let at = |raw: &[u8], st| {
                    let (r, b) = (record(raw, track, st), step_bytes_at(raw, track, st));
                    [&raw[r..r + 32], &raw[b..b + 2]].concat()
                };
                assert_eq!(at(&after, to), at(&before, 0));
                assert_eq!(at(&after, third), at(&before, 2));
                assert_eq!(at(&after, 39), at(&before, 39));
                // Recorder and swing trigs, the settings and the other tracks do not move
                let still = if track < 8 { 41..81 } else { 33..57 };
                let end = track_block(&after, 0, track + 1);
                assert!(diff
                    .iter()
                    .all(|&i| (block..end).contains(&i) && !still.contains(&(i - block))));
            }
        }
    }

    #[test]
    fn a_shift_wraps_at_the_length_of_the_pattern_or_of_its_track() {
        // Pattern length, track length in PER TRACK, trigs, the same after one step right
        for (len, own, on, moved) in [
            (16, None, vec![0, 15, 16, 31], vec![0, 1, 16, 31]),
            (32, None, vec![0, 15, 16, 31], vec![0, 1, 16, 17]),
            (64, None, vec![0, 63], vec![0, 1]),
            (16, Some(12), vec![0, 11, 12], vec![0, 1, 12]),
            (16, Some(32), vec![0, 31, 32], vec![0, 1, 32]),
        ] {
            for track in [0u8, 15] {
                let mut bank =
                    BankFile::from_bytes(crate::test_fixtures::default_bank_bytes()).unwrap();
                let p = &mut bank.patterns.0[2];
                p.scale.master_len = len;
                per_track!(
                    p,
                    track,
                    scale_per_track_mode.per_track_len = own.unwrap_or(12)
                );
                p.scale.scale_mode = own.is_some() as u8;
                for &st in &on {
                    mask_set(mask_of(p, track, Mask::Trigger), st, true);
                }
                let first = p.clone();
                let mut shift = |right| {
                    let edit = PatternEdit::Shift { track, right };
                    apply_pattern_edit(&mut bank, 2, &edit).unwrap();
                    let p = bank.patterns.0[2].clone();
                    let got: Vec<usize> = (0..64)
                        .filter(|&st| get(&p, track, Mask::Trigger, st))
                        .collect();
                    (p, got)
                };
                assert_eq!(shift(true).1, moved, "{len} {own:?}");
                assert_eq!(shift(false).0, first, "back where it was");
            }
        }
    }

    #[test]
    fn a_paste_that_does_not_fit_writes_nothing() {
        let audio_steps = copied_steps(0, &[0, 2]);
        let at = |steps: &[StepData], to: [u8; 2]| {
            let mut steps = steps.to_vec();
            (steps[0].step, steps[1].step) = (to[0], to[1]);
            steps
        };
        let mut unknown_trig = copied_steps(8, &[0]);
        unknown_trig[0].trigs = 1 << 3; // one-shot: no such mask on MIDI tracks
        let track = |track, from| PatternEdit::PasteTrack {
            track,
            data: copied_track(from),
            from: String::new(),
        };
        let steps = |track, steps| PatternEdit::PasteSteps { track, steps };
        for edit in [
            steps(8, audio_steps.clone()),
            steps(0, copied_steps(8, &[0])),
            steps(0, at(&audio_steps, [3, 64])),
            steps(0, at(&audio_steps, [3, 3])),
            steps(0, vec![]),
            steps(16, audio_steps),
            steps(8, unknown_trig),
            track(8, 0),
            track(0, 8),
            track(16, 8),
            PatternEdit::ClearTrack { track: 16 },
            PatternEdit::Shift {
                track: 16,
                right: true,
            },
        ] {
            let mut bank = filled_bank();
            let before = bank.to_bytes().unwrap();
            assert!(apply_pattern_edit(&mut bank, 0, &edit).is_err(), "{edit:?}");
            assert_eq!(bank.to_bytes().unwrap(), before, "{edit:?}");
        }
        let bank = filled_bank();
        for (pattern, what) in [
            (16, CopyWhat::Pattern),
            (0, CopyWhat::Track { track: 16 }),
            (
                0,
                CopyWhat::Steps {
                    track: 0,
                    steps: vec![64],
                },
            ),
        ] {
            assert!(copy_pattern_data(&bank, pattern, &what).is_err());
        }
    }

    #[test]
    fn copies_go_through_the_frontend_unchanged() {
        // The frontend holds the copy as JSON and hands it back in the edit
        let bank = filled_bank();
        for json in [
            r#"{"level":"steps","track":0,"steps":[0,2]}"#,
            r#"{"level":"steps","track":8,"steps":[0]}"#,
            r#"{"level":"track","track":0}"#,
            r#"{"level":"track","track":8}"#,
            r#"{"level":"pattern"}"#,
        ] {
            let what: CopyWhat = serde_json::from_str(json).unwrap();
            let clip = copy_pattern_data(&bank, 0, &what).unwrap();
            let sent = serde_json::to_string(&clip).unwrap();
            assert_eq!(serde_json::from_str::<Clip>(&sent).unwrap(), clip, "{json}");
            let edit = match clip {
                Clip::Steps { steps } => PatternEdit::PasteSteps { track: 0, steps },
                Clip::Track { data } => PatternEdit::PasteTrack {
                    track: 0,
                    data,
                    from: "T1 of A01".into(),
                },
                Clip::Pattern { data } => PatternEdit::PastePattern {
                    data,
                    from: "A01".into(),
                },
            };
            let sent = serde_json::to_string(&edit).unwrap();
            assert_eq!(serde_json::from_str::<PatternEdit>(&sent).unwrap(), edit);
        }
        assert_eq!(
            serde_json::from_str::<PatternEdit>(r#"{"kind":"clear_track","track":3}"#).unwrap(),
            PatternEdit::ClearTrack { track: 3 }
        );
        assert_eq!(
            serde_json::from_str::<PatternEdit>(r#"{"kind":"clear_pattern"}"#).unwrap(),
            PatternEdit::ClearPattern
        );
        let shift = r#"{"kind":"shift","track":3,"right":true}"#;
        assert_eq!(
            serde_json::from_str::<PatternEdit>(shift).unwrap(),
            PatternEdit::Shift {
                track: 3,
                right: true
            }
        );
    }

    #[test]
    fn copy_paste_and_clear_labels_name_what_they_did() {
        let label = |edit| apply_pattern_edit(&mut filled_bank(), 2, &edit).unwrap();
        let mut steps = copied_steps(0, &[0, 2]);
        (steps[0].step, steps[1].step) = (4, 6);
        assert_eq!(
            label(PatternEdit::PasteSteps { track: 1, steps }),
            "Paste on T2 steps 5, 7 of pattern 3"
        );
        assert_eq!(
            label(PatternEdit::PasteTrack {
                track: 9,
                data: copied_track(8),
                from: "M1 of A01".into(),
            }),
            "Paste M1 of A01 on M2 of pattern 3"
        );
        assert_eq!(
            label(PatternEdit::ClearTrack { track: 8 }),
            "Clear M1 of pattern 3"
        );
        assert_eq!(label(PatternEdit::ClearPattern), "Clear pattern 3");
        for (right, side) in [(true, "right"), (false, "left")] {
            assert_eq!(
                label(PatternEdit::Shift { track: 0, right }),
                format!("Shift T1 of pattern 3 {side}")
            );
        }
    }
}
