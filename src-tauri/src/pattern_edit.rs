//! One pattern-settings edit applied to an in-memory bank.

use ot_tools_io::patterns::{Pattern, TrackPatternSettings};
use ot_tools_io::BankFile;
use serde::{Deserialize, Serialize};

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
                check(step < 64 && !seen[step as usize], "step")?;
                seen[step as usize] = true;
            }
            check(!steps.is_empty(), "steps")?;
            // MIDI tracks have no one-shot, slide or recorder trigs (manual 12.4.5, 12.10)
            check(
                track < 8 || !matches!(brush, Oneshot | Slide | Rec | RecOneshot),
                "brush",
            )?;
            check(brush != Erase || !place, "erase")?;
            check(
                !(place && matches!(brush, Rec | RecOneshot)) || sources.contains(&true),
                "sources",
            )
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
        // ponytail: phase 2 writes the device's bytes here, once round 3 has pinned them
        PatternEdit::Trigs { .. } => {
            return Err("Trig editing is not confirmed on the device yet".into())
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
    fn trig_edits_wait_for_the_device_check() {
        let before = crate::test_fixtures::default_bank_bytes();
        let mut bank = BankFile::from_bytes(before).unwrap();
        let edit = trigs(0, vec![0], TrigBrush::Trig, true, [true; 3]);
        assert!(apply_pattern_edit(&mut bank, 0, &edit).is_err());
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
}
