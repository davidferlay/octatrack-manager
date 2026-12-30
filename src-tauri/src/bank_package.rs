use crate::project_manager::{
    check_free_space, create_project_sync, FS_FORBIDDEN, MAX_NAME_LEN, OT_CHARSET,
};
use crate::project_reader::{copy_bank, normalize_path_lexically, CopyBankResult};
use chrono::{Datelike, NaiveDateTime, Timelike};
use ot_tools_io::{OctatrackFileIO, ProjectFile};
use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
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
    let project_name = file_name(source_project);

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
    let work = dest_dir.join(format!(".otm-export-{}", unique_suffix()));
    fs::create_dir(&work)
        .map_err(|e| format!("Failed to create staging folder {}: {}", work.display(), e))?;

    let built = build_package(source_project, bank_index, &work, name)
        .and_then(|(package, copied)| write_zip(&package, name, &zip_path, now).map(|()| copied));
    let _ = fs::remove_dir_all(&work);
    Ok((zip_path, built?))
}

/// `<pid>-<nanos>`, to name a working folder no other run uses
fn unique_suffix() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("{}-{}", std::process::id(), nanos)
}

fn refuse_existing(zip_path: &Path) -> Result<(), String> {
    // symlink_metadata: a dangling symlink still takes the name
    if zip_path.symlink_metadata().is_ok() {
        return Err(format!("{} already exists", zip_path.display()));
    }
    Ok(())
}

/// Zips `package` to `zip_path` with its entries under `<name>/`, through `<zip_path>.part`
/// so a failed write never leaves a half zip under the final name. A `.part` already there
/// is another export of the same bank in the same second: left alone, and this one fails.
fn write_zip(
    package: &Path,
    name: &str,
    zip_path: &Path,
    now: NaiveDateTime,
) -> Result<(), String> {
    let mut part = zip_path.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let out = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part)
        .map_err(|e| format!("Failed to write {}: {}", part.display(), e))?;

    let written = zip_folder(package, name, out, now)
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
    out: fs::File,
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

    let mut zip = zip::ZipWriter::new(out);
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

/// A bank package opened for import: the project whose bank A is copied in.
#[derive(Debug, Serialize)]
pub struct BankPackage {
    pub project_path: String,
    /// The folder's name, or the zip's file name without `.zip`
    pub name: String,
    /// `project_path` was extracted from a zip to a temp folder, which
    /// `discard_bank_package` removes
    pub temp: bool,
    /// See [`content_banks`]: a package has only its bank A, a regular project maybe more
    pub content_banks: Vec<u8>,
}

/// Prefix of the temp folders zips are extracted to
const IMPORT_DIR_PREFIX: &str = "otm-import-";

/// Opens a bank package: a folder is used where it is, a zip is extracted to a fresh temp
/// folder (see [`open_zip`]).
pub(crate) fn open_bank_package_impl(path: &Path) -> Result<BankPackage, String> {
    if !path.is_dir() {
        // ponytail: extracted to the system temp folder, as the zip may sit somewhere
        // read-only; on a tmpfs /tmp the whole package is held in RAM until discarded. Its
        // declared unpacked size must fit the temp folder's free space and no entry may
        // exceed its own, but a package that fits may still take most of the RAM. Upgrade
        // path: extract next to the destination project
        return open_zip(path, &std::env::temp_dir());
    }
    let name = file_name(path);
    if !is_package(path) {
        return Err(format!("Not an Octatrack bank package: {}", name));
    }
    Ok(BankPackage {
        project_path: path.to_string_lossy().into_owned(),
        name,
        temp: false,
        content_banks: content_banks(path),
    })
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Indices of the banks with something in them, sorted. The OT, its OS versions and this app
/// each write a different empty bank, so there is no one empty bank to compare with: the
/// largest group of byte-identical bank files (two or more) is taken as the project's empty
/// banks, every other bank has content. Working copy first, else the saved one.
/// ponytail: used banks that are byte-identical copies and outnumber the empty ones are
/// taken as empty. Upgrade path: parse the banks and look for trigs and part changes
fn content_banks(project: &Path) -> Vec<u8> {
    let mut groups: std::collections::HashMap<Vec<u8>, Vec<u8>> = Default::default();
    for i in 0u8..16 {
        let read = |ext: &str| fs::read(project.join(format!("bank{:02}.{ext}", i + 1))).ok();
        if let Some(bytes) = read("work").or_else(|| read("strd")) {
            groups.entry(bytes).or_default().push(i);
        }
    }
    // Ties go to the group holding the highest bank: empty banks sit at the end
    let empty = groups
        .values()
        .filter(|g| g.len() > 1)
        .max_by_key(|g| (g.len(), g.last().copied()))
        .cloned()
        .unwrap_or_default();
    let mut banks: Vec<u8> = groups
        .into_values()
        .flatten()
        .filter(|i| !empty.contains(i))
        .collect();
    banks.sort_unstable();
    banks
}

/// A project file and a bank A file, working or saved copy
fn is_package(dir: &Path) -> bool {
    let has = |stem: &str| {
        ["work", "strd"]
            .iter()
            .any(|ext| dir.join(format!("{stem}.{ext}")).is_file())
    };
    has("project") && has("bank01")
}

/// Extracts `zip_path` to a fresh `otm-import-<pid>-<nanos>` folder in `temp_root` and
/// returns the one project in it. That folder is removed again on any error.
fn open_zip(zip_path: &Path, temp_root: &Path) -> Result<BankPackage, String> {
    let file = file_name(zip_path);
    let dir = temp_root.join(format!("{IMPORT_DIR_PREFIX}{}", unique_suffix()));
    fs::create_dir(&dir)
        .map_err(|e| format!("Failed to create temp folder {}: {}", dir.display(), e))?;

    let opened = extract_zip(zip_path, &file, &dir)
        .and_then(|()| find_project(&dir, &file))
        .and_then(|project| {
            if is_package(&project) {
                Ok(project)
            } else {
                Err(format!("Not an Octatrack bank package: {}", file))
            }
        })
        .and_then(|project| check_sample_paths(&project, &dir).map(|()| project));
    match opened {
        Ok(project) => Ok(BankPackage {
            project_path: project.to_string_lossy().into_owned(),
            name: zip_path
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default(),
            temp: true,
            content_banks: content_banks(&project),
        }),
        Err(e) => {
            let _ = fs::remove_dir_all(&dir);
            Err(e)
        }
    }
}

/// Extracts every entry of the zip into `dir`, but those under `__MACOSX/` (macOS resource
/// forks). A zip may come from anyone: the first entry that would land outside `dir` (zip
/// slip) or is a symlink fails the whole zip, since a symlink can point outside and a later
/// entry write through it. Nothing is written unless `dir`'s disk can hold the sizes the
/// entries declare, and an entry that inflates past its declared size (a zip bomb) fails the
/// zip one byte later: the zip reader does not hold entries to their sizes. Only Stored and
/// Deflated entries can be read.
fn extract_zip(zip_path: &Path, file: &str, dir: &Path) -> Result<(), String> {
    let failed = |e: &dyn std::fmt::Display| format!("Failed to extract {}: {}", file, e);
    let mut archive = fs::File::open(zip_path)
        .map_err(|e| failed(&e))
        .and_then(|f| zip::ZipArchive::new(f).map_err(|e| failed(&e)))?;
    let mut declared_total: u64 = 0;
    for i in 0..archive.len() {
        let size = archive.by_index_raw(i).map_err(|e| failed(&e))?.size();
        declared_total = declared_total.saturating_add(size);
    }
    check_free_space(dir, declared_total)?;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| failed(&e))?;
        let rel = match entry.enclosed_name() {
            Some(rel) if !entry.is_symlink() => rel,
            _ => return Err(format!("Unsafe path in zip: {}", entry.name())),
        };
        if rel.components().next() == Some(Component::Normal(OsStr::new("__MACOSX"))) {
            continue;
        }
        let out = dir.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| failed(&e))?;
            continue;
        }
        let declared = entry.size();
        let copied = out
            .parent()
            .map_or(Ok(()), fs::create_dir_all)
            .and_then(|()| {
                fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&out)
            })
            .and_then(|mut f| {
                io::copy(&mut entry.by_ref().take(declared.saturating_add(1)), &mut f)
            })
            .map_err(|e| failed(&e))?;
        if copied > declared {
            return Err(format!(
                "{} is damaged: {} is larger than declared",
                file,
                entry.name()
            ));
        }
    }
    Ok(())
}

/// A zip may come from anyone, and so may its slot PATHs: an absolute PATH, or one going
/// `..` out of the extraction folder `root`, makes the import copy that file of the user's
/// into the destination project, and a later export would ship it. Fails on the first static
/// or flex slot PATH that resolves (lexically, from `project`) outside `root` to a file that
/// exists. One naming nothing is allowed: an export keeps a missing file's original PATH, and
/// the copy finds nothing to take. Both project files are read; one that cannot be parsed
/// is skipped, since the copy reads it with the same parser and fails on it.
fn check_sample_paths(project: &Path, root: &Path) -> Result<(), String> {
    let root = normalize_path_lexically(root);
    for name in ["project.work", "project.strd"] {
        let Ok(parsed) = ProjectFile::from_data_file(&project.join(name)) else {
            continue;
        };
        let slots = parsed
            .slots
            .static_slots
            .iter()
            .chain(parsed.slots.flex_slots.iter());
        for path in slots.flatten().filter_map(|slot| slot.path.as_ref()) {
            let target = project.join(path);
            if !normalize_path_lexically(&target).starts_with(&root) && target.exists() {
                return Err(format!("Unsafe sample path in zip: {}", path.display()));
            }
        }
    }
    Ok(())
}

/// The one folder of `dir` holding a project file, `__MACOSX` folders aside
fn find_project(dir: &Path, file: &str) -> Result<PathBuf, String> {
    let mut found: Vec<PathBuf> = walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_entry(|e| e.file_name() != "__MACOSX")
        .flatten()
        .filter(|e| {
            e.file_type().is_file()
                && (e.file_name() == "project.work" || e.file_name() == "project.strd")
        })
        .filter_map(|e| e.path().parent().map(Path::to_path_buf))
        .collect();
    found.sort();
    found.dedup();
    match found.len() {
        0 => Err(format!("No Octatrack project in {}", file)),
        1 => Ok(found.remove(0)),
        _ => Err(format!("{} contains several projects", file)),
    }
}

/// Removes the temp folder a zip package was extracted to: the `otm-import-*` folder right
/// under the system temp folder that `project_path` lies in. Any other path, a package
/// folder the user picked included, is left alone. Removing it twice is fine.
pub(crate) fn discard_bank_package_impl(project_path: &Path) -> Result<(), String> {
    let temp = std::env::temp_dir();
    let Ok(rel) = project_path.strip_prefix(&temp) else {
        return Ok(());
    };
    let Some(Component::Normal(top)) = rel.components().next() else {
        return Ok(());
    };
    if !top.to_string_lossy().starts_with(IMPORT_DIR_PREFIX) {
        return Ok(());
    }
    let dir = temp.join(top);
    match fs::remove_dir_all(&dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => {
            Err(format!("Failed to remove {}: {}", dir.display(), e))
        }
        _ => Ok(()),
    }
}

/// Runs [`open_bank_package_impl`] on the blocking thread pool: a zip may take a while to
/// extract.
#[tauri::command]
pub async fn open_bank_package(path: String) -> Result<BankPackage, String> {
    tauri::async_runtime::spawn_blocking(move || open_bank_package_impl(Path::new(&path)))
        .await
        .map_err(|e| format!("Background task failed: {}", e))?
}

/// Runs [`discard_bank_package_impl`] on the blocking thread pool.
#[tauri::command]
pub async fn discard_bank_package(project_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        discard_bank_package_impl(Path::new(&project_path))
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

        pub(super) fn now() -> NaiveDateTime {
            at(2026, 11, 24, 23, 30, 12)
        }

        /// `<set>/<name>/`, built as `copy_bank_sample_tests::build` builds its source: bank
        /// `bank_index` set up by `bank_setup`, the others default, default markers, and a raw
        /// project.work holding `samples`. The audio files are the test's to create
        pub(super) fn source_project(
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
        pub(super) fn plays_static_5_and_flex_9(bank: &mut BankFile) {
            let part = &mut bank.parts.unsaved.0[0];
            part.audio_track_machine_types[0] = 0;
            part.audio_track_machine_slots[0].static_slot_id = 4;
            part.audio_track_machine_types[1] = 1;
            part.audio_track_machine_slots[1].flex_slot_id = 8;
        }

        /// Part 1 track 1 plays static slot 1
        pub(super) fn plays_static_1(bank: &mut BankFile) {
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

        pub(super) fn dir_names(dir: &Path) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(dir)
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }

        pub(super) fn attributes() -> Vec<String> {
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
            let mut markers = MarkersFile::default();
            markers.static_slots[4].trim_end = 12_345;
            markers.flex_slots[8].trim_end = 54_321;
            markers.to_data_file(&src.join("markers.work")).unwrap();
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

            // The Audio Editor settings travel with the samples
            let pkg_markers = MarkersFile::from_data_file(&pkg.join("markers.work")).unwrap();
            assert_eq!(pkg_markers.static_slots[4].trim_end, 12_345);
            assert_eq!(pkg_markers.flex_slots[8].trim_end, 54_321);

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

        /// `<name>.zip.part` belongs to another export of the same bank in the same second:
        /// this export fails and leaves it alone
        #[test]
        fn export_zip_leaves_existing_part_file_alone() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 2, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();
            let part = format!("{}.zip.part", package_name("SRC", 2, now()));
            fs::write(dest.join(&part), b"keep me").unwrap();

            let err = export_banks_impl(&src, &[2], &dest, true, now()).unwrap_err();

            assert!(err.starts_with("Bank C: "), "{err}");
            assert_eq!(dir_names(&dest), vec![part.clone()]);
            assert_eq!(fs::read(dest.join(&part)).unwrap(), b"keep me");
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
        fn export_rejects_a_bank_index_past_p() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let err = export_banks_impl(&src, &[0, 16], &dest, false, now()).unwrap_err();

            assert_eq!(err, "Bank index 16 must be between 0 and 15");
            assert!(dir_names(&dest).is_empty(), "{:?}", dir_names(&dest));
        }

        #[test]
        fn export_rejects_a_missing_destination_folder() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("GONE");

            let err = export_banks_impl(&src, &[0], &dest, false, now()).unwrap_err();

            assert_eq!(
                err,
                format!("Destination folder does not exist: {}", dest.display())
            );
            assert!(!dest.exists());
        }

        #[test]
        fn export_of_no_bank_writes_nothing() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[], &dest, true, now()).unwrap();

            assert!(out.is_empty());
            assert!(dir_names(&dest).is_empty(), "{:?}", dir_names(&dest));
        }

        /// Without a date a zip entry reads 1980 in file managers
        #[test]
        fn export_zip_entries_are_dated_at_export_time() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[0], &dest, true, now()).unwrap();

            let mut archive = zip::ZipArchive::new(fs::File::open(&out[0].path).unwrap()).unwrap();
            assert!(!archive.is_empty());
            for i in 0..archive.len() {
                let entry = archive.by_index(i).unwrap();
                let d = entry.last_modified().unwrap();
                assert_eq!(
                    (
                        d.year(),
                        d.month(),
                        d.day(),
                        d.hour(),
                        d.minute(),
                        d.second()
                    ),
                    (2026, 11, 24, 23, 30, 12),
                    "{}",
                    entry.name()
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

    mod import_tests {
        use super::export_tests::{
            attributes, dir_names, now, plays_static_1, plays_static_5_and_flex_9, source_project,
        };
        use super::*;
        use crate::project_manager::create_project_sync;
        use crate::project_reader::copy_bank;
        use crate::project_reader::tests::copy_bank_sample_tests::assigned;
        use crate::project_reader::tests::surgical_write_tests::{
            create_raw_project_work_with_custom_fields, read_raw_project_work,
        };
        use crate::test_fixtures::default_bank_bytes;
        use ot_tools_io::{MarkersFile, OctatrackFileIO};
        use std::fs;
        use std::io::Write;
        use std::path::PathBuf;
        use tempfile::TempDir;

        /// A zip at `path` holding `entries` (name, bytes), stored uncompressed
        fn zip_with(path: &Path, entries: &[(&str, &[u8])]) {
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
            for (name, bytes) in entries {
                zip.start_file(*name, options).unwrap();
                zip.write_all(bytes).unwrap();
            }
            zip.finish().unwrap();
        }

        /// `<tmp>/TEMP`, standing in for the system temp folder
        fn temp_root(tmp: &TempDir) -> PathBuf {
            let root = tmp.path().join("TEMP");
            fs::create_dir(&root).unwrap();
            root
        }

        /// A folder `dir/name` holding `files`
        fn folder_with(dir: &Path, name: &str, files: &[&str]) -> PathBuf {
            let folder = dir.join(name);
            fs::create_dir_all(&folder).unwrap();
            for f in files {
                fs::write(folder.join(f), b"x").unwrap();
            }
            folder
        }

        /// The folder `project_path` sits in directly under the system temp folder
        fn import_dir(project_path: &str) -> PathBuf {
            let temp = std::env::temp_dir();
            let rel = Path::new(project_path).strip_prefix(&temp).unwrap();
            temp.join(rel.components().next().unwrap())
        }

        #[test]
        fn open_folder_package() {
            let tmp = TempDir::new().unwrap();
            for (name, files) in [
                ("Song", ["project.work", "bank01.work"]),
                ("Saved", ["project.strd", "bank01.strd"]),
            ] {
                let folder = folder_with(tmp.path(), name, &files);

                let pkg = open_bank_package_impl(&folder).unwrap();

                assert_eq!(PathBuf::from(&pkg.project_path), folder);
                assert_eq!(pkg.name, name);
                assert!(!pkg.temp);
                assert_eq!(pkg.content_banks, vec![0]);
            }
        }

        /// A project folder whose bank files hold the given bytes, A first
        fn project_with_banks(dir: &Path, banks: &[&[u8]], ext: &str) -> PathBuf {
            let folder = folder_with(dir, "P", &[&format!("project.{ext}")]);
            for (i, bytes) in banks.iter().enumerate() {
                fs::write(folder.join(format!("bank{:02}.{ext}", i + 1)), bytes).unwrap();
            }
            folder
        }

        #[test]
        fn content_banks_are_those_outside_the_identical_majority() {
            let tmp = TempDir::new().unwrap();
            let mut banks = vec![b"blank".as_slice(); 16];
            banks[0] = b"a".as_slice();
            banks[2] = b"c".as_slice();
            let folder = project_with_banks(tmp.path(), &banks, "work");

            assert_eq!(content_banks(&folder), vec![0, 2]);
        }

        #[test]
        fn content_banks_of_all_identical_banks_is_empty() {
            let tmp = TempDir::new().unwrap();
            let folder = project_with_banks(tmp.path(), &[b"blank".as_slice(); 16], "work");

            assert!(content_banks(&folder).is_empty());
        }

        #[test]
        fn content_banks_of_all_different_banks_is_all_of_them() {
            let tmp = TempDir::new().unwrap();
            let bytes: Vec<Vec<u8>> = (0u8..16).map(|i| vec![i]).collect();
            let banks: Vec<&[u8]> = bytes.iter().map(|b| b.as_slice()).collect();
            let folder = project_with_banks(tmp.path(), &banks, "work");

            assert_eq!(content_banks(&folder), (0u8..16).collect::<Vec<_>>());
        }

        #[test]
        fn content_banks_reads_saved_banks_too() {
            let tmp = TempDir::new().unwrap();
            let mut banks = vec![b"blank".as_slice(); 16];
            banks[1] = b"b".as_slice();
            let folder = project_with_banks(tmp.path(), &banks, "strd");

            assert_eq!(content_banks(&folder), vec![1]);
        }

        /// Two groups of two: the one holding the highest bank is the empty one
        #[test]
        fn content_banks_tie_goes_to_the_group_holding_the_highest_bank() {
            let tmp = TempDir::new().unwrap();
            let banks: [&[u8]; 4] = [b"x", b"x", b"y", b"y"];
            let folder = project_with_banks(tmp.path(), &banks, "work");

            assert_eq!(content_banks(&folder), vec![0, 1]);
        }

        /// The working copy is what the OT loads: a saved copy only stands in for a missing one
        #[test]
        fn content_banks_prefers_the_working_copy() {
            let tmp = TempDir::new().unwrap();
            let mut banks = vec![b"blank".as_slice(); 16];
            banks[0] = b"a".as_slice();
            let folder = project_with_banks(tmp.path(), &banks, "work");
            fs::write(folder.join("bank01.strd"), b"blank").unwrap();
            fs::write(folder.join("bank02.strd"), b"b").unwrap();

            assert_eq!(content_banks(&folder), vec![0]);
        }

        /// The OT's own empty bank, copied unmodified from a device project
        fn device_empty_bank() -> Vec<u8> {
            fs::read(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("tests/fixtures/device_empty_bank/bank.work"),
            )
            .unwrap()
        }

        #[test]
        fn content_banks_of_a_device_project_skips_its_empty_banks() {
            let empty = device_empty_bank();
            // Why there is no one empty bank to compare with
            assert_ne!(empty, default_bank_bytes());
            let used = fs::read(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("tests/fixtures/real_device/bank01.work"),
            )
            .unwrap();
            let tmp = TempDir::new().unwrap();
            let mut banks = vec![empty.as_slice(); 16];
            banks[2] = used.as_slice();
            let folder = project_with_banks(tmp.path(), &banks, "work");

            assert_eq!(content_banks(&folder), vec![2]);
        }

        /// A package holds its bank in A and blank banks after it. An exported empty bank
        /// leaves nothing to list: the panel then imports bank A
        #[test]
        fn exported_package_has_only_bank_a_as_content() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(tmp.path(), "SRC", 2, &[], plays_static_5_and_flex_9);
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();

            let out = export_banks_impl(&src, &[2, 3], &dest, false, now()).unwrap();

            let used = open_bank_package_impl(Path::new(&out[0].path)).unwrap();
            assert_eq!(used.content_banks, vec![0]);
            let blank = open_bank_package_impl(Path::new(&out[1].path)).unwrap();
            assert!(blank.content_banks.is_empty(), "{:?}", blank.content_banks);
        }

        #[test]
        fn zip_of_a_regular_project_lists_its_used_banks() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[
                    ("Song/project.work", b"p"),
                    ("Song/bank01.work", b"a"),
                    ("Song/bank02.work", b"blank"),
                    ("Song/bank03.work", b"c"),
                    ("Song/bank04.work", b"blank"),
                ],
            );

            let pkg = open_zip(&zip, &root).unwrap();

            assert_eq!(pkg.content_banks, vec![0, 2]);
        }

        /// Zipped from inside the project folder, or with more folders above it
        #[test]
        fn zip_project_folder_may_sit_at_any_depth() {
            for (prefix, project) in [("", ""), ("Outer/Song/", "Outer/Song")] {
                let tmp = TempDir::new().unwrap();
                let root = temp_root(&tmp);
                let zip = tmp.path().join("Song.zip");
                let (p, b) = (
                    format!("{prefix}project.work"),
                    format!("{prefix}bank01.work"),
                );
                zip_with(&zip, &[(p.as_str(), b"p"), (b.as_str(), b"b")]);

                let pkg = open_zip(&zip, &root).unwrap();

                assert_eq!(pkg.name, "Song");
                let import = root.join(&dir_names(&root)[0]);
                assert_eq!(PathBuf::from(&pkg.project_path), import.join(project));
            }
        }

        #[test]
        fn zip_that_cannot_be_read_errors_and_leaves_nothing() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let garbage = tmp.path().join("Garbage.zip");
            fs::write(&garbage, b"not a zip at all").unwrap();
            for (zip, file) in [
                (tmp.path().join("Gone.zip"), "Gone.zip"),
                (garbage, "Garbage.zip"),
            ] {
                let err = open_zip(&zip, &root).unwrap_err();

                assert!(
                    err.starts_with(&format!("Failed to extract {file}: ")),
                    "{err}"
                );
                assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
            }
        }

        #[test]
        fn open_folder_without_project_errors() {
            let tmp = TempDir::new().unwrap();
            for (name, files) in [
                ("Empty", &[][..]),
                ("NoBank", &["project.work"][..]),
                ("NoProject", &["bank01.work", "bank02.work"][..]),
            ] {
                let folder = folder_with(tmp.path(), name, files);

                let err = open_bank_package_impl(&folder).unwrap_err();

                assert_eq!(err, format!("Not an Octatrack bank package: {name}"));
            }
        }

        #[test]
        fn open_zip_round_trip() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let src = source_project(tmp.path(), "SRC", 0, &[], |_| {});
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();
            let out = export_banks_impl(&src, &[0], &dest, true, now()).unwrap();

            let pkg = open_zip(Path::new(&out[0].path), &root).unwrap();

            let name = package_name("SRC", 0, now());
            assert!(pkg.temp);
            assert_eq!(pkg.name, name);
            let imports = dir_names(&root);
            assert_eq!(imports.len(), 1, "{imports:?}");
            assert!(imports[0].starts_with("otm-import-"), "{imports:?}");
            let project = PathBuf::from(&pkg.project_path);
            assert_eq!(project, root.join(&imports[0]).join(&name));
            assert!(project.join("project.work").is_file());
            assert_eq!(
                fs::read(project.join("bank01.work")).unwrap(),
                fs::read(src.join("bank01.work")).unwrap()
            );
        }

        #[test]
        fn macos_zip_with_macosx_folder_is_found() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[
                    ("Song/project.work", b"p"),
                    ("Song/bank01.work", b"b"),
                    ("__MACOSX/Song/._project.work", b"resource fork"),
                ],
            );

            let pkg = open_zip(&zip, &root).unwrap();

            assert_eq!(pkg.name, "Song");
            let import = root.join(&dir_names(&root)[0]);
            assert_eq!(PathBuf::from(&pkg.project_path), import.join("Song"));
            assert_eq!(dir_names(&import), vec!["Song".to_string()]);
        }

        /// A device-saved project holds both project.work and project.strd: one project
        #[test]
        fn zip_with_saved_and_working_files_is_one_project() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[
                    ("Song/project.work", b"p"),
                    ("Song/project.strd", b"p"),
                    ("Song/bank01.work", b"b"),
                ],
            );

            let pkg = open_zip(&zip, &root).unwrap();

            assert!(pkg.project_path.ends_with("Song"), "{}", pkg.project_path);
        }

        #[test]
        fn zip_slip_entry_is_rejected() {
            for evil in ["../evil.txt", "Song/../../evil.txt", "/evil.txt"] {
                let tmp = TempDir::new().unwrap();
                let root = temp_root(&tmp);
                let zip = tmp.path().join("Song.zip");
                zip_with(
                    &zip,
                    &[
                        ("Song/project.work", b"p"),
                        ("Song/bank01.work", b"b"),
                        (evil, b"evil"),
                    ],
                );

                let err = open_zip(&zip, &root).unwrap_err();

                assert_eq!(err, format!("Unsafe path in zip: {evil}"));
                // The temp dir is gone, and nothing landed in its parent
                assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
                assert!(!tmp.path().join("evil.txt").exists());
            }
        }

        /// A symlink entry could point outside, and a later entry write through it
        #[test]
        fn zip_symlink_entry_is_rejected() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip_path = tmp.path().join("Song.zip");
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            let mut zip = zip::ZipWriter::new(fs::File::create(&zip_path).unwrap());
            zip.start_file("Song/project.work", options).unwrap();
            zip.start_file("Song/bank01.work", options).unwrap();
            zip.add_symlink("Song/out", "../..", options).unwrap();
            zip.start_file("Song/out/evil.txt", options).unwrap();
            zip.write_all(b"evil").unwrap();
            zip.finish().unwrap();

            let err = open_zip(&zip_path, &root).unwrap_err();

            assert_eq!(err, "Unsafe path in zip: Song/out");
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
            assert!(!tmp.path().join("evil.txt").exists());
        }

        /// A zip holding `Song/` with a project.work whose static slot 1 plays `sample_path`
        fn zip_playing(zip: &Path, sample_path: &str) {
            let raw = create_raw_project_work_with_custom_fields(&[(
                "STATIC",
                1,
                sample_path,
                None,
                None,
                None,
            )]);
            let project = crate::project_reader::encode_project_text(&raw).unwrap();
            zip_with(
                zip,
                &[
                    ("Song/project.work", &*project),
                    ("Song/bank01.work", default_bank_bytes()),
                ],
            );
        }

        /// A slot PATH out of the extraction folder to a file that exists would copy the
        /// user's own file into the destination project: absolute, or `..` past the root
        #[test]
        fn zip_slot_path_to_an_existing_outside_file_is_rejected() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let outside = tmp.path().join("SCRATCH/secret.wav");
            fs::create_dir_all(outside.parent().unwrap()).unwrap();
            fs::write(&outside, b"not yours").unwrap();
            // From <root>/otm-import-*/Song: up to <tmp>, then into SCRATCH
            for evil in [
                outside.to_string_lossy().into_owned(),
                "../../../SCRATCH/secret.wav".to_string(),
            ] {
                let zip = tmp.path().join("Song.zip");
                zip_playing(&zip, &evil);

                let err = open_zip(&zip, &root).unwrap_err();

                assert_eq!(err, format!("Unsafe sample path in zip: {evil}"));
                assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
                assert_eq!(fs::read(&outside).unwrap(), b"not yours");
            }
        }

        /// The same PATHs naming no file copy nothing, and an export keeps a missing file's
        /// original PATH: such a zip still opens
        #[test]
        fn zip_slot_path_to_a_missing_outside_file_still_opens() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let gone = tmp.path().join("SCRATCH/gone.wav");
            for dangling in [
                gone.to_string_lossy().into_owned(),
                "../../../SCRATCH/gone.wav".to_string(),
            ] {
                let zip = tmp.path().join("Song.zip");
                zip_playing(&zip, &dangling);

                let pkg = open_zip(&zip, &root).unwrap();

                assert!(pkg.temp, "{dangling}");
            }
        }

        #[test]
        fn exported_zip_with_a_missing_pool_file_still_opens() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let set = tmp.path().join("SET");
            fs::create_dir_all(set.join("AUDIO")).unwrap();
            let src = source_project(
                &set,
                "SRC",
                0,
                &[("STATIC", 1, "../AUDIO/gone.wav", None, None, None)],
                plays_static_1,
            );
            let dest = tmp.path().join("OUT");
            fs::create_dir(&dest).unwrap();
            let out = export_banks_impl(&src, &[0], &dest, true, now()).unwrap();

            let pkg = open_zip(Path::new(&out[0].path), &root).unwrap();

            assert_eq!(
                assigned(
                    &read_raw_project_work(Path::new(&pkg.project_path)),
                    "STATIC"
                ),
                vec![(1, "../AUDIO/gone.wav".to_string())],
                "the package keeps the missing file's PATH"
            );
        }

        #[test]
        fn zip_without_project_errors() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[("Song/readme.txt", b"r"), ("Song/bank01.work", b"b")],
            );

            let err = open_zip(&zip, &root).unwrap_err();

            assert_eq!(err, "No Octatrack project in Song.zip");
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
        }

        #[test]
        fn zip_with_two_projects_errors() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Two.zip");
            zip_with(
                &zip,
                &[
                    ("A/project.work", b"p"),
                    ("A/bank01.work", b"b"),
                    ("B/project.strd", b"p"),
                    ("B/bank01.strd", b"b"),
                ],
            );

            let err = open_zip(&zip, &root).unwrap_err();

            assert_eq!(err, "Two.zip contains several projects");
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
        }

        /// The one project of the zip must be a package too: bank A is what import reads
        #[test]
        fn zip_project_without_bank_errors() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(&zip, &[("Song/project.work", b"p")]);

            let err = open_zip(&zip, &root).unwrap_err();

            assert_eq!(err, "Not an Octatrack bank package: Song.zip");
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
        }

        /// Only Stored and Deflated entries can be read
        #[test]
        fn zip_with_unsupported_compression_errors() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[("Song/project.work", b"p"), ("Song/bank01.work", b"b")],
            );
            // Mark the first entry bzip2 (method 12), in its local header (offset 8) and its
            // central directory header (offset 10)
            let mut bytes = fs::read(&zip).unwrap();
            assert_eq!(&bytes[..4], b"PK\x03\x04");
            bytes[8..10].copy_from_slice(&12u16.to_le_bytes());
            let central = bytes.windows(4).position(|w| w == b"PK\x01\x02").unwrap();
            bytes[central + 10..central + 12].copy_from_slice(&12u16.to_le_bytes());
            fs::write(&zip, &bytes).unwrap();

            let err = open_zip(&zip, &root).unwrap_err();

            assert!(err.contains("Song.zip"), "{err}");
            assert!(err.contains("not supported"), "{err}");
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
        }

        /// A deflate bomb declares a small size and inflates far past it: extraction stops
        /// one byte past the declared size instead of filling the temp folder
        #[test]
        fn zip_entry_larger_than_declared_is_rejected() {
            let tmp = TempDir::new().unwrap();
            let root = temp_root(&tmp);
            let zip_path = tmp.path().join("Song.zip");
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            let mut zip = zip::ZipWriter::new(fs::File::create(&zip_path).unwrap());
            zip.start_file("Song/project.work", options).unwrap();
            zip.write_all(&vec![0u8; 1024 * 1024]).unwrap();
            zip.start_file("Song/bank01.work", options).unwrap();
            zip.finish().unwrap();
            // Declare the first entry 10 bytes long, in its local header (offset 22) and its
            // central directory header (offset 24), found through the end of central
            // directory record (the last 22 bytes, no comment)
            let mut bytes = fs::read(&zip_path).unwrap();
            assert_eq!(&bytes[..4], b"PK\x03\x04");
            bytes[22..26].copy_from_slice(&10u32.to_le_bytes());
            let eocd = bytes.len() - 22;
            assert_eq!(&bytes[eocd..eocd + 4], b"PK\x05\x06");
            let central =
                u32::from_le_bytes(bytes[eocd + 16..eocd + 20].try_into().unwrap()) as usize;
            assert_eq!(&bytes[central..central + 4], b"PK\x01\x02");
            bytes[central + 24..central + 28].copy_from_slice(&10u32.to_le_bytes());
            fs::write(&zip_path, &bytes).unwrap();

            let err = open_zip(&zip_path, &root).unwrap_err();

            assert_eq!(
                err,
                "Song.zip is damaged: Song/project.work is larger than declared"
            );
            assert!(dir_names(&root).is_empty(), "{:?}", dir_names(&root));
        }

        #[test]
        fn discard_removes_only_import_temp_dirs() {
            let tmp = TempDir::new().unwrap();
            let zip = tmp.path().join("Song.zip");
            zip_with(
                &zip,
                &[("Song/project.work", b"p"), ("Song/bank01.work", b"b")],
            );
            let folder = folder_with(tmp.path(), "Folder", &["project.work", "bank01.work"]);
            // Under the temp folder and inside an otm-import- folder, but not one of ours
            let decoy = folder_with(
                &tmp.path().join("otm-import-decoy"),
                "Song",
                &["project.work", "bank01.work"],
            );
            let pkg = open_bank_package_impl(&zip).unwrap();
            let import = import_dir(&pkg.project_path);
            assert!(pkg.temp);
            assert!(
                import
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("otm-import-"),
                "{}",
                import.display()
            );
            assert!(import.is_dir());

            discard_bank_package_impl(&folder).unwrap();
            discard_bank_package_impl(&decoy).unwrap();
            discard_bank_package_impl(Path::new(&pkg.project_path)).unwrap();

            let removed = !import.exists();
            let _ = fs::remove_dir_all(&import);
            assert!(removed, "{} is still there", import.display());
            assert!(folder.join("project.work").is_file());
            assert!(decoy.join("project.work").is_file());
            // Discarding it again is a no-op
            discard_bank_package_impl(Path::new(&pkg.project_path)).unwrap();
        }

        #[test]
        fn importing_same_package_twice_reuses_slots() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(
                tmp.path(),
                "SRC",
                2,
                &[
                    ("STATIC", 5, "a.wav", None, None, None),
                    ("FLEX", 9, "b.wav", None, None, None),
                ],
                plays_static_5_and_flex_9,
            );
            fs::write(src.join("a.wav"), b"audio a").unwrap();
            fs::write(src.join("b.wav"), b"audio b").unwrap();
            let mut markers = MarkersFile::default();
            markers.static_slots[4].trim_end = 12_345;
            markers.flex_slots[8].trim_end = 54_321;
            markers.to_data_file(&src.join("markers.work")).unwrap();
            let out_dir = tmp.path().join("OUT");
            fs::create_dir(&out_dir).unwrap();
            let out = export_banks_impl(&src, &[2], &out_dir, false, now()).unwrap();
            let pkg = open_bank_package_impl(Path::new(&out[0].path)).unwrap();
            let set = tmp.path().join("SET");
            fs::create_dir(&set).unwrap();
            let dest = create_project_sync(&set, "DST").unwrap();
            let import = |bank: u8| {
                copy_bank(
                    &pkg.project_path,
                    0,
                    &dest,
                    &[bank],
                    true,
                    "referenced_only",
                    "copy",
                    "keep_position",
                    true,
                    &attributes(),
                )
                .unwrap()
            };

            let first = import(0);
            let second = import(1);

            assert_eq!(first.slots_deduplicated, 0);
            assert_eq!(second.slots_deduplicated, 2);
            let dest = Path::new(&dest);
            let raw = read_raw_project_work(dest);
            assert_eq!(assigned(&raw, "STATIC"), vec![(5, "a.wav".to_string())]);
            assert_eq!(assigned(&raw, "FLEX"), vec![(9, "b.wav".to_string())]);
            assert!(!dest.join("a-2.wav").exists());
            assert!(!dest.join("b-2.wav").exists());
            // Both banks play the same slots
            assert_eq!(
                fs::read(dest.join("bank02.work")).unwrap(),
                fs::read(dest.join("bank01.work")).unwrap()
            );
        }

        /// A regular project opened for import: bank B plays static slot 12, bank D static
        /// slot 5 and flex slot 9. Importing bank D brings only bank D's samples. Not a slot
        /// from 1 to 8: track N of a blank Part plays slot N, so every bank uses those
        #[test]
        fn importing_one_bank_of_a_regular_project_copies_only_its_samples() {
            let tmp = TempDir::new().unwrap();
            let src = source_project(
                tmp.path(),
                "SONG",
                3,
                &[
                    ("STATIC", 12, "b.wav", None, None, None),
                    ("STATIC", 5, "d.wav", None, None, None),
                    ("FLEX", 9, "f.wav", None, None, None),
                ],
                plays_static_5_and_flex_9,
            );
            let mut bank_b = ot_tools_io::BankFile::default();
            let part = &mut bank_b.parts.unsaved.0[0];
            part.audio_track_machine_types[0] = 0;
            part.audio_track_machine_slots[0].static_slot_id = 11;
            bank_b.checksum = ot_tools_io::HasChecksumField::calculate_checksum(&bank_b).unwrap();
            bank_b.to_data_file(&src.join("bank02.work")).unwrap();
            for f in ["b.wav", "d.wav", "f.wav"] {
                fs::write(src.join(f), f.as_bytes()).unwrap();
            }
            let pkg = open_bank_package_impl(&src).unwrap();
            assert_eq!(pkg.content_banks, vec![1, 3]);
            let set = tmp.path().join("SET");
            fs::create_dir(&set).unwrap();
            let dest = create_project_sync(&set, "DST").unwrap();

            copy_bank(
                &pkg.project_path,
                3,
                &dest,
                &[0],
                true,
                "referenced_only",
                "copy",
                "keep_position",
                true,
                &attributes(),
            )
            .unwrap();

            let dest = Path::new(&dest);
            assert_eq!(
                fs::read(dest.join("bank01.work")).unwrap(),
                fs::read(src.join("bank04.work")).unwrap()
            );
            let raw = read_raw_project_work(dest);
            assert_eq!(assigned(&raw, "STATIC"), vec![(5, "d.wav".to_string())]);
            assert_eq!(assigned(&raw, "FLEX"), vec![(9, "f.wav".to_string())]);
            assert!(dest.join("d.wav").is_file());
            assert!(dest.join("f.wav").is_file());
            assert!(!dest.join("b.wav").exists(), "bank B's sample came along");
        }
    }
}
