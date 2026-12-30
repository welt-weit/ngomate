//! A job's result written as a new file in a folder the person chose. Never over a file that is there:
//! a name already taken gets a number, as a file manager does.

use crate::error::{Error, Result};
use crate::store::check_name;
use std::io::Write;
use std::path::{Path, PathBuf};

/// "Funding.md", "Funding (2).md", "Funding (3).md": the first that is free.
fn candidates(name: &str) -> impl Iterator<Item = String> + '_ {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };
    std::iter::once(name.to_string()).chain((2..=999).map(move |n| format!("{stem} ({n}){extension}")))
}

/// Creates the file, never replacing one. Returns the name it got.
pub fn write_new(folder: &Path, name: &str, text: &str) -> Result<String> {
    check_name(name)?;
    if !folder.is_absolute() {
        return Err(Error::msg("The folder must be a whole path."));
    }
    if !folder.is_dir() {
        return Err(Error::msg(format!(
            "The folder {} is not there. It may be on a drive that is not connected.",
            folder.display()
        )));
    }
    for candidate in candidates(name) {
        let path: PathBuf = folder.join(&candidate);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                file.write_all(text.as_bytes())?;
                return Ok(candidate);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(Error::msg(format!("There are too many files named like {name} in that folder.")))
}

/// The most a written folder may hold: a pack is a manifest and some skills, all text.
const TREE_MAX_FILES: usize = 40;
const TREE_MAX_BYTES: usize = 1_000_000;
const TREE_MAX_DEPTH: usize = 3;

/// Writes a new folder named `name` inside `folder`, holding the given files at their relative paths, and
/// never into a folder that is there: a taken name gets a number. Returns the name it got. A path may only
/// go down (no `..`, no absolute path, a few levels at most), so nothing lands outside the new folder.
pub fn write_tree(folder: &Path, name: &str, files: &[(String, String)]) -> Result<String> {
    check_name(name)?;
    if files.is_empty() || files.len() > TREE_MAX_FILES {
        return Err(Error::msg("There is nothing to write, or too much."));
    }
    if files.iter().map(|(_, text)| text.len()).sum::<usize>() > TREE_MAX_BYTES {
        return Err(Error::msg("That is too big to write as a folder."));
    }
    let mut checked = vec![];
    let mut seen = std::collections::HashSet::new();
    for (path, text) in files {
        let parts: Vec<&str> = path.split('/').collect();
        if parts.len() > TREE_MAX_DEPTH {
            return Err(Error::msg(format!("Not a valid path: {path}")));
        }
        if parts.iter().any(|part| part.is_empty()) {
            return Err(Error::msg(format!("Not a valid path: {path}")));
        }
        for part in &parts {
            check_name(part)?;
        }
        // Two paths that differ only in case are one file on a Mac or a Windows computer.
        if !seen.insert(path.to_lowercase()) {
            return Err(Error::msg(format!("Two files have the same path: {path}")));
        }
        checked.push((parts, text));
    }
    if !folder.is_absolute() || !folder.is_dir() {
        return Err(Error::msg(format!(
            "The folder {} is not there. It may be on a drive that is not connected.",
            folder.display()
        )));
    }
    for candidate in candidates(name) {
        let root: PathBuf = folder.join(&candidate);
        match std::fs::create_dir(&root) {
            Ok(()) => {
                let written = (|| -> Result<()> {
                    for (parts, text) in &checked {
                        let mut path = root.clone();
                        for part in &parts[..parts.len() - 1] {
                            path.push(part);
                            std::fs::create_dir_all(&path)?;
                        }
                        path.push(parts[parts.len() - 1]);
                        let mut file =
                            std::fs::OpenOptions::new().write(true).create_new(true).open(&path)?;
                        file.write_all(text.as_bytes())?;
                    }
                    Ok(())
                })();
                // A folder that was only half written is taken away: it is ours, made a moment ago.
                if let Err(err) = written {
                    let _ = std::fs::remove_dir_all(&root);
                    return Err(err);
                }
                return Ok(candidate);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(Error::msg(format!("There are too many folders named like {name} in that folder.")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_writes_over_a_file_and_numbers_the_next() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(write_new(dir.path(), "Funding.md", "one").unwrap(), "Funding.md");
        assert_eq!(write_new(dir.path(), "Funding.md", "two").unwrap(), "Funding (2).md");
        assert_eq!(std::fs::read_to_string(dir.path().join("Funding.md")).unwrap(), "one");
        assert_eq!(std::fs::read_to_string(dir.path().join("Funding (2).md")).unwrap(), "two");
    }

    #[test]
    fn refuses_a_name_that_leaves_the_folder_or_a_missing_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_new(dir.path(), "../escape.md", "x").is_err());
        assert!(write_new(&dir.path().join("gone"), "a.md", "x").is_err());
        assert!(write_new(Path::new("relative"), "a.md", "x").is_err());
    }

    #[test]
    fn writes_a_folder_of_files_and_numbers_a_taken_name() {
        let dir = tempfile::tempdir().unwrap();
        let files = vec![
            ("PACK.md".to_string(), "pack".to_string()),
            ("skills/a/SKILL.md".to_string(), "skill".to_string()),
        ];
        assert_eq!(write_tree(dir.path(), "field-basics", &files).unwrap(), "field-basics");
        assert_eq!(std::fs::read_to_string(dir.path().join("field-basics/skills/a/SKILL.md")).unwrap(), "skill");
        assert_eq!(write_tree(dir.path(), "field-basics", &files).unwrap(), "field-basics (2)");
    }

    #[test]
    fn refuses_a_tree_that_would_leave_its_folder_or_is_too_big() {
        let dir = tempfile::tempdir().unwrap();
        let one = |path: &str| vec![(path.to_string(), "x".to_string())];
        assert!(write_tree(dir.path(), "p", &one("../escape.md")).is_err());
        assert!(write_tree(dir.path(), "p", &one("/etc/passwd")).is_err());
        assert!(write_tree(dir.path(), "p", &one("a/b/c/d.md")).is_err());
        assert!(write_tree(dir.path(), "../p", &one("a.md")).is_err());
        assert!(write_tree(dir.path(), "p", &[]).is_err());
        assert!(write_tree(dir.path(), "p", &one("a//b.md")).is_err());
        let twice = vec![("A.md".to_string(), "1".to_string()), ("a.md".to_string(), "2".to_string())];
        assert!(write_tree(dir.path(), "p", &twice).is_err());
        assert!(write_tree(dir.path(), "p", &[("a.md".to_string(), "x".repeat(1_000_001))]).is_err());
        assert!(write_tree(Path::new("relative"), "p", &one("a.md")).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
