use crate::project_manager::{create_project_sync, FS_FORBIDDEN, MAX_NAME_LEN, OT_CHARSET};
use crate::project_reader::{copy_bank, CopyBankResult};
use chrono::{Datelike, NaiveDateTime, Timelike};
use serde::Serialize;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// One bank written as a standalone package.
#[derive(Debug, Serialize)]
pub struct ExportedPackage {
    pub bank_index: u8,
    pub path: String,
    pub slots_static: u32,
    pub slots_flex: u32,
}

/// Every Audio Editor attribute Copy Banks can copy: the twin of `ALL_ATTRIBUTES` in ToolsPanel.tsx
const ALL_ATTRIBUTES: [&str; 8] = [
    "gain",
    "bpm",
    "timestretch",
    "loop",
    "trig_quant",
    "trim",
    "loop_point",
    "slices",
];

/// Writes each bank of `bank_indices` to `dest_dir` as a standalone project (a "package")
/// holding that bank in bank A plus every sample it uses: a folder, or with `zip` a
/// `<name>.zip` holding that folder. Stops at the first bank that fails, after removing what
/// it wrote; the packages written before it stay.
pub(crate) fn export_banks_impl(
    source_project: &Path,
    bank_indices: &[u8],
    dest_dir: &Path,
    zip: bool,
    now: NaiveDateTime,
) -> Result<Vec<ExportedPackage>, String> {
    if let Some(bad) = bank_indices.iter().find(|&&b| b > 15) {
        return Err(format!("Bank index {} must be between 0 and 15", bad));
    }
    if !dest_dir.is_dir() {
        return Err(format!(
            "Destination folder does not exist: {}",
            dest_dir.display()
        ));
    }
    let project_name = source_project
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();

    bank_indices
        .iter()
        .map(|&bank_index| {
            let name = package_name(&project_name, bank_index, now);
            let written = if zip {
                export_zip(source_project, bank_index, dest_dir, &name, now)
            } else {
                build_package(source_project, bank_index, dest_dir, &name)
            };
            let (path, copied) =
                written.map_err(|e| format!("Bank {}: {}", (b'A' + bank_index) as char, e))?;
            Ok(ExportedPackage {
                bank_index,
                path: path.to_string_lossy().into_owned(),
                slots_static: copied.slots_copied_static,
                slots_flex: copied.slots_copied_flex,
            })
        })
        .collect()
}

/// Creates the project `dir/name` and copies the bank into its bank A with every sample it
/// uses. A fresh project has every slot free, so the slots keep their source numbers.
/// Removes the project if the copy fails.
fn build_package(
    source_project: &Path,
    bank_index: u8,
    dir: &Path,
    name: &str,
) -> Result<(PathBuf, CopyBankResult), String> {
    // ponytail: free space is only create_project_sync's check for an empty project, on
    // dest_dir's disk in both modes; the sample bytes are not counted, nor a zip's second copy
    // of them while it is written. Add a size check if users hit full disks
    let package = create_project_sync(dir, name)?;
    let attributes: Vec<String> = ALL_ATTRIBUTES.iter().map(|a| a.to_string()).collect();
    match copy_bank(
        &source_project.to_string_lossy(),
        bank_index,
        &package,
        &[0],
        true,
        "referenced_only",
        "copy",
        "keep_position",
        true,
        &attributes,
    ) {
        Ok(copied) => Ok((PathBuf::from(package), copied)),
        Err(e) => {
            let _ = fs::remove_dir_all(&package);
            Err(e)
        }
    }
}

/// Builds the package in a hidden staging folder inside `dest_dir`, then zips it to
/// `dest_dir/<name>.zip`. Staged on the destination's disk, not in the system temp folder:
/// that one is often RAM-backed (tmpfs), and big banks would sit in memory. The staging
/// folder is removed whatever happens.
fn export_zip(
    source_project: &Path,
    bank_index: u8,
    dest_dir: &Path,
    name: &str,
    now: NaiveDateTime,
) -> Result<(PathBuf, CopyBankResult), String> {
    let zip_path = dest_dir.join(format!("{name}.zip"));
    refuse_existing(&zip_path)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let work = dest_dir.join(format!(".otm-export-{}-{}", std::process::id(), nanos));
    fs::create_dir(&work)
        .map_err(|e| format!("Failed to create staging folder {}: {}", work.display(), e))?;

    let built = build_package(source_project, bank_index, &work, name)
        .and_then(|(package, copied)| write_zip(&package, name, &zip_path, now).map(|()| copied));
    let _ = fs::remove_dir_all(&work);
    Ok((zip_path, built?))
}

fn refuse_existing(zip_path: &Path) -> Result<(), String> {
    // symlink_metadata: a dangling symlink still takes the name
    if zip_path.symlink_metadata().is_ok() {
        return Err(format!("{} already exists", zip_path.display()));
    }
    Ok(())
}

/// Zips `package` to `zip_path` with its entries under `<name>/`, through `<zip_path>.part`
/// so a failed write never leaves a half zip under the final name.
fn write_zip(
    package: &Path,
    name: &str,
    zip_path: &Path,
    now: NaiveDateTime,
) -> Result<(), String> {
    let mut part = zip_path.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);

    let written = zip_folder(package, name, &part, now)
        .map_err(|e| format!("Failed to write {}: {}", zip_path.display(), e))
        .and_then(|()| refuse_existing(zip_path))
        .and_then(|()| {
            fs::rename(&part, zip_path)
                .map_err(|e| format!("Failed to write {}: {}", zip_path.display(), e))
        });
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written
}

fn zip_folder(
    folder: &Path,
    name: &str,
    out: &Path,
    now: NaiveDateTime,
) -> zip::result::ZipResult<()> {
    // Dated at export time: without the zip crate's `time` feature an entry is dated 1980
    let modified = zip::DateTime::from_date_and_time(
        now.year() as u16,
        now.month() as u8,
        now.day() as u8,
        now.hour() as u8,
        now.minute() as u8,
        now.second().min(58) as u8,
    )
    .unwrap_or_default();
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .last_modified_time(modified);

    let mut zip = zip::ZipWriter::new(fs::File::create(out)?);
    for entry in walkdir::WalkDir::new(folder).sort_by_file_name() {
        let entry = entry.map_err(io::Error::from)?;
        // Zip entry names always use '/', whatever the platform's separator
        let mut entry_name = name.to_string();
        for part in entry.path().strip_prefix(folder).unwrap_or(entry.path()) {
            entry_name.push('/');
            entry_name.push_str(&part.to_string_lossy());
        }
        if entry.file_type().is_dir() {
            zip.add_directory(entry_name, options)?;
        } else {
            zip.start_file(entry_name, options)?;
            io::copy(&mut fs::File::open(entry.path())?, &mut zip)?;
        }
    }
    zip.finish()?;
    Ok(())
}

/// Runs [`export_banks_impl`] on the blocking thread pool, dated now in local time.
#[tauri::command]
pub async fn export_banks(
    source_project: String,
    bank_indices: Vec<u8>,
    dest_dir: String,
    zip: bool,
) -> Result<Vec<ExportedPackage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        export_banks_impl(
            Path::new(&source_project),
            &bank_indices,
            Path::new(&dest_dir),
            zip,
            chrono::Local::now().naive_local(),
        )
    })
    .await
    .map_err(|e| format!("Background task failed: {}", e))?
}

/// Folder name of an exported bank package:
/// `<project>_<bank letter>_<DDMonYYYY>-<HHMMSS>`, at most `MAX_NAME_LEN` chars.
pub(crate) fn package_name(project_name: &str, bank_index: u8, now: NaiveDateTime) -> String {
    debug_assert!(bank_index < 16);
    let letter = (b'A' + bank_index) as char;
    let suffix = format!("_{}_{}", letter, now.format("%d%b%Y-%H%M%S"));
    let room = MAX_NAME_LEN.saturating_sub(suffix.chars().count());
    let mut project: String = project_name
        .chars()
        .map(|c| {
            if OT_CHARSET.contains(c) && !FS_FORBIDDEN.contains(&c) {
                c
            } else {
                '_'
            }
        })
        .take(room)
        .collect();
    if project.is_empty() {
        project.push('_');
    }
    format!("{}{}", project, suffix)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_manager::validate_project_name;
    use chrono::NaiveDate;

    fn at(y: i32, m: u32, d: u32, h: u32, mi: u32, s: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(y, m, d)
            .unwrap()
            .and_hms_opt(h, mi, s)
            .unwrap()
    }

    #[test]
    fn package_name_basic() {
        assert_eq!(
            package_name("TECHNO5r", 2, at(2026, 11, 24, 23, 30, 12)),
            "TECHNO5r_C_24Nov2026-233012"
        );
        assert_eq!(
            package_name("Live", 0, at(2026, 11, 5, 9, 0, 0)),
            "Live_A_05Nov2026-090000"
        );
    }

    #[test]
    fn package_name_truncates_long_project() {
        let long = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
        assert_eq!(long.chars().count(), 40);
        let n = package_name(long, 0, at(2026, 11, 5, 9, 0, 0));
        assert_eq!(n.len(), 32);
        assert!(n.starts_with(&long[..13]));
    }

    #[test]
    fn package_name_replaces_forbidden_and_unsupported() {
        let n = package_name("a/b:c", 0, at(2026, 11, 5, 9, 0, 0));
        assert!(n.starts_with("a_b_c_A_"));
        let n = package_name("a\u{1F600}b", 0, at(2026, 11, 5, 9, 0, 0));
        assert!(n.starts_with("a_b_A_"));
    }

    #[test]
    fn package_name_last_bank_letter() {
        let n = package_name("X", 15, at(2026, 11, 5, 9, 0, 0));
        assert!(n.starts_with("X_P_"));
    }

    #[test]
    fn package_name_truncates_multi_byte_project_by_chars() {
        let n = package_name(&"é".repeat(40), 0, at(2026, 11, 5, 9, 0, 0));
        assert_eq!(n.chars().count(), 32);
        assert!(validate_project_name(&n).is_ok(), "{n}");
    }

    #[test]
    fn package_name_always_valid() {
        for p in ["", "a/b:c", "\u{1F600}", &"z".repeat(100), "TECHNO5r"] {
            for b in 0..16u8 {
                let n = package_name(p, b, at(2026, 12, 31, 23, 59, 59));
                assert!(validate_project_name(&n).is_ok(), "{n}");
            }
        }
    }

    mod export_tests {
        use super::*;
        use crate::project_manager::create_project_sync;
        use crate::project_reader::copy_bank;
        use crate::project_reader::tests::copy_bank_sample_tests::assigned;
        use crate::project_reader::tests::surgical_write_tests::{
            create_raw_project_work_with_custom_fields, read_raw_project_work,
            write_raw_project_work,
        };
        use crate::project_reader::tests::SampleFixture;
        use crate::test_fixtures::default_bank_bytes;
        use ot_tools_io::{BankFile, HasChecksumField, MarkersFile, OctatrackFileIO};
        use std::fs;
        use std::io::Read;
        use std::path::PathBuf;
        use tempfile::TempDir;

        fn now() -> NaiveDateTime {
            at(2026, 11, 24, 23, 30, 12)
        }

        /// `<set>/<name>/`, built as `copy_bank_sample_tests::build` builds its source: bank
        /// `bank_index` set up by `bank_setup`, the others default, default markers, and a raw
        /// project.work holding `samples`. The audio files are the test's to create
        fn source_project(
            set: &Path,
            name: &str,
            bank_index: u8,
            samples: &[SampleFixture],
            bank_setup: impl FnOnce(&mut BankFile),
        ) -> PathBuf {
            let dir = set.join(name);
            fs::create_dir_all(&dir).unwrap();
            let mut bank = BankFile::default();
            bank_setup(&mut bank);
            bank.checksum = bank.calculate_checksum().unwrap();
            for i in 0..16u8 {
                let path = dir.join(format!("bank{:02}.work", i + 1));
                if i == bank_index {
                    bank.to_data_file(&path).unwrap();
                } else {
                    fs::write(&path, default_bank_bytes()).unwrap();
                }
            }
            MarkersFile::default()
                .to_data_file(&dir.join("markers.work"))
                .unwrap();
            write_raw_project_work(&dir, &create_raw_project_work_with_custom_fields(samples));
            dir
        }

        /// Part 1 track 1 plays static slot 5 and track 2 flex slot 9, so "referenced_only"
        /// picks both up whatever the default machines point at
        fn plays_static_5_and_flex_9(bank: &mut BankFile) {
            let part = &mut bank.parts.unsaved.0[0];
            part.audio_track_machine_types[0] = 0;
            part.audio_track_machine_slots[0].static_slot_id = 4;
            part.audio_track_machine_types[1] = 1;
            part.audio_track_machine_slots[1].flex_slot_id = 8;
        }

        /// Part 1 track 1 plays static slot 1
        fn plays_static_1(bank: &mut BankFile) {
            let part = &mut bank.parts.unsaved.0[0];
            part.audio_track_machine_types[0] = 0;
            part.audio_track_machine_slots[0].static_slot_id = 0;
        }

        /// Zip staging folders left in `dest`
        fn staging_leftovers(dest: &Path) -> Vec<String> {
            fs::read_dir(dest)
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n.starts_with(".otm-export-"))
                .collect()
        }

        fn dir_names(dir: &Path) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(dir)
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }

        fn attributes() -> Vec<String> {
            ALL_ATTRIBUTES.iter().map(|s| s.to_string()).collect()
        }

        #[test]
        fn export_folder_holds_bank_in_bank_a_with_its_samples() {
            let tmp = TempDir::new().unwrap();
            let set = tmp.path().join("SET");
            fs::create_dir_all(set.join("AUDIO")).unwrap();
            fs::write(set.join("AUDIO/p.wav"), b"pool audio").unwrap();
            let src = source_project(
                &set,
                "SRC",
                2,
                &[
                    ("STATIC", 5, "a.wav", None, None, None),
                    ("FLEX", 9, "../AUDIO/p.wav", None, None, None),
                ],
                plays_static_5_and_flex_9,
            );
            fs::write(src.join("a.wav"), b"local audio").unwrap();
            fs::write(src.join("a.ot"), b"a sidecar").unwrap();
            let src_bank = fs::read(src.join("bank03.work")).unwrap();
            assert_ne!(
                src_bank,
                default_bank_bytes(),
                "bank C must differ from a blank bank"
            );
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[2], &dest, false, now()).unwrap();

            let name = package_name("SRC", 2, now());
            let pkg = dest.join(&name);
            assert_eq!(dir_names(&dest), vec![name.clone()]);
            assert_eq!(out.len(), 1);
            assert_eq!(out[0].bank_index, 2);
            assert_eq!(PathBuf::from(&out[0].path), pkg);
            assert_eq!((out[0].slots_static, out[0].slots_flex), (1, 1));

            assert_eq!(fs::read(pkg.join("bank01.work")).unwrap(), src_bank);
            assert_eq!(fs::read(pkg.join("a.wav")).unwrap(), b"local audio");
            assert_eq!(fs::read(pkg.join("a.ot")).unwrap(), b"a sidecar");
            assert_eq!(fs::read(pkg.join("p.wav")).unwrap(), b"pool audio");

            let raw = read_raw_project_work(&pkg);
            assert_eq!(assigned(&raw, "STATIC"), vec![(5, "a.wav".to_string())]);
            assert_eq!(assigned(&raw, "FLEX"), vec![(9, "p.wav".to_string())]);

            for i in 2..=16 {
                assert_eq!(
                    fs::read(pkg.join(format!("bank{:02}.work", i))).unwrap(),
                    default_bank_bytes(),
                    "bank{:02}.work must be blank",
                    i
                );
            }
        }

        #[test]
        fn export_zip_contains_one_top_folder() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(
                tmp.path(),
                "SRC",
                0,
                &[("STATIC", 1, "a.wav", None, None, None)],
                plays_static_1,
            );
            fs::write(src.join("a.wav"), b"local audio").unwrap();
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[0], &dest, true, now()).unwrap();

            let name = package_name("SRC", 0, now());
            let zip_path = dest.join(format!("{name}.zip"));
            assert_eq!(dir_names(&dest), vec![format!("{name}.zip")]);
            assert_eq!(PathBuf::from(&out[0].path), zip_path);
            assert!(!dest.join(&name).exists());

            let mut archive = zip::ZipArchive::new(fs::File::open(&zip_path).unwrap()).unwrap();
            let names: Vec<String> = archive.file_names().map(String::from).collect();
            let top = format!("{name}/");
            assert!(names.iter().all(|n| n.starts_with(&top)), "{names:?}");
            assert!(names.contains(&format!("{name}/project.work")), "{names:?}");
            assert!(names.contains(&format!("{name}/bank01.work")), "{names:?}");

            let mut entry = archive.by_name(&format!("{name}/a.wav")).unwrap();
            assert_eq!(entry.compression(), zip::CompressionMethod::Deflated);
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            assert_eq!(bytes, b"local audio");

            assert!(
                staging_leftovers(&dest).is_empty(),
                "{:?}",
                staging_leftovers(&dest)
            );
        }

        #[test]
        fn export_two_banks_gives_two_packages() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[0, 5], &dest, false, now()).unwrap();

            assert_eq!(out.len(), 2);
            let names: Vec<String> = out
                .iter()
                .map(|p| {
                    Path::new(&p.path)
                        .file_name()
                        .unwrap()
                        .to_string_lossy()
                        .into_owned()
                })
                .collect();
            assert!(names[0].starts_with("SRC_A_"), "{names:?}");
            assert!(names[1].starts_with("SRC_F_"), "{names:?}");
            assert_eq!(names[0], package_name("SRC", 0, now()));
            assert_eq!(names[1], package_name("SRC", 5, now()));
            assert_eq!((out[0].bank_index, out[1].bank_index), (0, 5));
            assert_eq!(dir_names(&dest), names);
        }

        #[test]
        fn existing_package_name_is_not_overwritten() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 2, &[], |_| {});
            let dest = tmp.path().join("OUT");
            let name = package_name("SRC", 2, now());
            fs::create_dir_all(dest.join(&name)).unwrap();
            fs::write(dest.join(&name).join("marker.txt"), b"keep me").unwrap();

            let err = export_banks_impl(&src, &[2], &dest, false, now()).unwrap_err();

            assert!(err.contains("Bank C"), "{err}");
            assert!(err.contains("already exists"), "{err}");
            assert_eq!(dir_names(&dest.join(&name)), vec!["marker.txt".to_string()]);
            assert_eq!(
                fs::read(dest.join(&name).join("marker.txt")).unwrap(),
                b"keep me"
            );
        }

        #[test]
        fn existing_package_zip_is_not_overwritten() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 2, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();
            let zip_name = format!("{}.zip", package_name("SRC", 2, now()));
            fs::write(dest.join(&zip_name), b"keep me").unwrap();

            let err = export_banks_impl(&src, &[2], &dest, true, now()).unwrap_err();

            assert!(err.contains("Bank C"), "{err}");
            assert!(err.contains("already exists"), "{err}");
            assert_eq!(dir_names(&dest), vec![zip_name.clone()]);
            assert_eq!(fs::read(dest.join(&zip_name)).unwrap(), b"keep me");
            assert!(
                staging_leftovers(&dest).is_empty(),
                "{:?}",
                staging_leftovers(&dest)
            );
        }

        /// Bank D's file is missing, so its copy fails after its package folder was created:
        /// that folder (or zip) goes, bank A's package stays
        #[test]
        fn failed_bank_leaves_no_partial_package() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            fs::remove_file(src.join("bank04.work")).unwrap();

            for zip in [false, true] {
                let dest = tmp.path().join(format!("OUT-{zip}"));
                fs::create_dir(&dest).unwrap();

                let err = export_banks_impl(&src, &[0, 3], &dest, zip, now()).unwrap_err();

                assert!(err.starts_with("Bank D: "), "{err}");
                let kept = package_name("SRC", 0, now());
                let kept = if zip { format!("{kept}.zip") } else { kept };
                assert_eq!(dir_names(&dest), vec![kept], "zip: {zip}");
                assert!(
                    staging_leftovers(&dest).is_empty(),
                    "{:?}",
                    staging_leftovers(&dest)
                );
            }
        }

        #[test]
        fn export_with_missing_audio_still_produces_importable_package() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(
                tmp.path(),
                "SRC",
                0,
                &[("STATIC", 1, "gone.wav", None, None, None)],
                plays_static_1,
            );
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[0], &dest, false, now()).unwrap();

            let pkg = PathBuf::from(&out[0].path);
            assert_eq!(
                assigned(&read_raw_project_work(&pkg), "STATIC"),
                vec![(1, "gone.wav".to_string())]
            );
            let other_set = tmp.path().join("OTHER");
            fs::create_dir(&other_set).unwrap();
            let other = create_project_sync(&other_set, "DST").unwrap();
            copy_bank(
                &pkg.to_string_lossy(),
                0,
                &other,
                &[0],
                true,
                "referenced_only",
                "copy",
                "keep_position",
                true,
                &attributes(),
            )
            .unwrap();
        }
    }
}
