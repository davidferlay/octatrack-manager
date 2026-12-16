use crate::project_manager::{FS_FORBIDDEN, MAX_NAME_LEN, OT_CHARSET};
use chrono::NaiveDateTime;

/// Folder name of an exported bank package:
/// `<project>_<bank letter>_<DDMonYYYY>-<HHMMSS>`, at most `MAX_NAME_LEN` chars.
// used by export_banks (next task)
#[allow(dead_code)]
pub(crate) fn package_name(project_name: &str, bank_index: u8, now: NaiveDateTime) -> String {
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
    fn package_name_always_valid() {
        for p in ["", "a/b:c", "\u{1F600}", &"z".repeat(100), "TECHNO5r"] {
            for b in 0..16u8 {
                let n = package_name(p, b, at(2026, 12, 31, 23, 59, 59));
                assert!(validate_project_name(&n).is_ok(), "{n}");
            }
        }
    }
}
