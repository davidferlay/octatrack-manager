//! One pattern-settings edit applied to an in-memory bank.

use ot_tools_io::patterns::{Pattern, TrackPatternSettings};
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
    /// step, or remove it. `sources` (INAB, INCD, SRC3) only matter for placing with
    /// `Rec` or `RecOneshot`.
    Trigs {
        track: u8,
        steps: Vec<u8>,
        brush: TrigBrush,
        place: bool,
        sources: [bool; 3],
    },
}

/// A brush of the Patterns tab palette. Select never reaches the backend.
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
            sources,
        } => {
            use TrigBrush::*;
            check_track(track)?;
            let mut seen = [false; 64];
            for &step in steps {
                check(step < 64, "step")?;
                if seen[step as usize] {
                    return Err("duplicate step".into());
                }
                seen[step as usize] = true;
            }
            check(!steps.is_empty(), "steps")?;
            // MIDI tracks have no one-shot, slide or recorder trigs (manual 12.4.5, 12.10)
            check(
                track < 8 || !matches!(brush, Oneshot | Slide | Rec | RecOneshot),
                "brush",
            )?;
            if brush == Erase && place {
                return Err("Erase only removes".into());
            }
            if place && matches!(brush, Rec | RecOneshot) && !sources.contains(&true) {
                return Err("at least one recording source".into());
            }
            Ok(())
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
    let p = &mut bank.patterns.0[pattern as usize];
    let n = pattern + 1;
    let label = match *edit {
        PatternEdit::Trigs {
            track,
            ref steps,
            brush,
            place,
            sources,
        } => {
            // Every step first: an edit holding one step it cannot take writes nothing
            for &st in steps {
                if step_action(p, track, st as usize, brush) != Some(place) {
                    return Err(format!("Step {} cannot take this edit", st + 1));
                }
            }
            for &st in steps {
                apply_trig(p, track, st as usize, brush, place, sources);
            }
            trigs_label(n, track, steps, brush, place)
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
            format!("Set pattern {n} {} swing to {amount}", track_name(track))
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
        Rec | RecOneshot => from == "none",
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
fn apply_trig(
    p: &mut Pattern,
    track: u8,
    step: usize,
    brush: TrigBrush,
    place: bool,
    sources: [bool; 3],
) {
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
            for (k, &lit) in sources.iter().enumerate() {
                set(p, Mask::Rec(k), place && lit);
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
fn trigs_label(n: u8, track: u8, steps: &[u8], brush: TrigBrush, place: bool) -> String {
    use TrigBrush::*;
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
    let several = s.len() > 1;
    let place_name = format!(
        "{} {} {} of pattern {n}",
        track_name(track),
        if several { "steps" } else { "step" },
        runs.join(", ")
    );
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
        Erase => return format!("Erase trigs on {place_name}"),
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
    use crate::project_reader::tests::pattern_block_starts;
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
            (0, trigs(16, vec![0], TrigBrush::Trig, true, [true; 3])),
            (0, trigs(0, vec![], TrigBrush::Trig, true, [true; 3])),
            (0, trigs(0, vec![64], TrigBrush::Trig, true, [true; 3])),
            (0, trigs(0, vec![3, 3], TrigBrush::Trig, true, [true; 3])),
            (0, trigs(8, vec![0], TrigBrush::Oneshot, true, [true; 3])),
            (0, trigs(8, vec![0], TrigBrush::Slide, true, [true; 3])),
            (0, trigs(8, vec![0], TrigBrush::Rec, true, [true; 3])),
            (0, trigs(8, vec![0], TrigBrush::RecOneshot, true, [true; 3])),
            (0, trigs(0, vec![0], TrigBrush::Erase, true, [true; 3])),
            (0, trigs(0, vec![0], TrigBrush::Rec, true, [false; 3])),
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

    fn trigs(
        track: u8,
        steps: Vec<u8>,
        brush: TrigBrush,
        place: bool,
        sources: [bool; 3],
    ) -> PatternEdit {
        PatternEdit::Trigs {
            track,
            steps,
            brush,
            place,
            sources,
        }
    }

    #[test]
    fn trig_edits_arrive_as_tagged_json() {
        let e: PatternEdit = serde_json::from_str(
            r#"{"kind":"trigs","track":2,"steps":[0,1,2],"brush":"rec_oneshot","place":true,"sources":[true,false,true]}"#,
        )
        .unwrap();
        assert_eq!(
            e,
            trigs(
                2,
                vec![0, 1, 2],
                TrigBrush::RecOneshot,
                true,
                [true, false, true]
            )
        );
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

    /// Offset of the track's "TRAC" (T1-T8) or "MTRA" (M1-M8) header in the pattern's block
    fn track_block(raw: &[u8], pattern: u8, track: u8) -> usize {
        let start = pattern_block_starts(raw)[pattern as usize];
        let (tag, n): (&[u8], usize) = if track < 8 {
            (b"TRAC", track as usize)
        } else {
            (b"MTRA", track as usize - 8)
        };
        (start..start + 36588)
            .filter(|&i| &raw[i..i + 4] == tag)
            .nth(n)
            .unwrap()
    }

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
        trigs(track, steps.to_vec(), brush, place, [true; 3])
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

    #[test]
    fn rec_trigs_set_one_bit_per_source() {
        let edit = trigs(6, vec![0], TrigBrush::Rec, true, [true, false, true]);
        let (_, after, _) = edited(0, edit);
        let b = track_block(&after, 0, 6);
        let recs = |a: &[u8]| {
            [
                a[b + INAB + 7],
                a[b + INCD + 7],
                a[b + SRC3 + 7],
                a[b + REC_ONESHOT + 7],
            ]
        };
        assert_eq!(recs(&after), [1, 0, 1, 0]);
        let (_, after, _) = edited(0, tr(6, &[2], TrigBrush::RecOneshot, true));
        assert_eq!(recs(&after), [4, 4, 4, 4]);
        let (_, after, _) = edited_with(
            |bank| {
                let r = &mut audio(bank, 6).trig_masks.recorder;
                for k in 0..4 {
                    mask_set(&mut r[8 * k..8 * k + 8], 2, true);
                }
            },
            0,
            tr(6, &[2], TrigBrush::Rec, false),
        );
        assert_eq!(recs(&after), [0, 0, 0, 0]);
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
            "Erase trigs on T8 steps 1-2, 9 of pattern 16"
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
            "Erase only removes"
        );
        assert_eq!(
            err(trigs(0, vec![3], TrigBrush::Rec, true, [false; 3])),
            "at least one recording source"
        );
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
}
