use crate::error::{Error, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The only folders the interface can write to. Memory is Markdown so people can open it themselves.
#[derive(Clone, Copy)]
pub enum Area {
    Memory,
    Conversations,
    Settings,
    /// Jobs are Markdown too, beside their state as JSON in the same folder.
    Jobs,
    JobStates,
    /// Tasks a person made, as Markdown like the built-in ones.
    Tasks,
    /// Skills a person made or took in, each as the Markdown of its SKILL.md.
    Skills,
    /// Skills started and not finished, as JSON, so they can be picked up again.
    SkillRuns,
    /// Words in another language, as the .po files translators work in: the app reads them as they are.
    Languages,
}

impl Area {
    pub fn parse(name: &str) -> Result<Area> {
        match name {
            "memory" => Ok(Area::Memory),
            "conversations" => Ok(Area::Conversations),
            "settings" => Ok(Area::Settings),
            "jobs" => Ok(Area::Jobs),
            "job-states" => Ok(Area::JobStates),
            "tasks" => Ok(Area::Tasks),
            "skills" => Ok(Area::Skills),
            "skill-runs" => Ok(Area::SkillRuns),
            "languages" => Ok(Area::Languages),
            _ => Err(Error::msg(format!("Unknown storage area {name}"))),
        }
    }

    fn folder(self) -> &'static str {
        match self {
            Area::Memory => "memory",
            Area::Conversations => "conversations",
            Area::Settings => "settings",
            Area::Jobs | Area::JobStates => "jobs",
            Area::Tasks => "tasks",
            Area::Skills => "skills",
            Area::SkillRuns => "skill-runs",
            Area::Languages => "languages",
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Area::Memory | Area::Jobs | Area::Tasks | Area::Skills => "md",
            Area::Languages => "po",
            _ => "json",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub updated_at: Option<u64>,
    pub bytes: u64,
}

/// A name is one path segment. Beyond that it stays permissive, because people can drop their own
/// Markdown files into the memory folder and those have to stay readable.
/// `CON`, `NUL`, `COM1` and the like are not file names on Windows, with or without an extension.
fn is_windows_device(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).trim_end().to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0')
}

pub(crate) fn check_name(name: &str) -> Result<()> {
    let valid = !name.is_empty()
        && name.len() <= 200
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name.contains("..")
        && !name.chars().any(|c| c.is_control() || "/\\<>:\"|?*".contains(c))
        && !is_windows_device(name);
    if valid {
        Ok(())
    } else {
        Err(Error::msg(format!("Not a valid name: {name}")))
    }
}

fn file_path(root: &Path, area: Area, name: &str) -> Result<PathBuf> {
    check_name(name)?;
    let folder = root.join(area.folder());
    let own = folder.join(format!("{name}.{}", area.extension()));
    if !matches!(area, Area::Languages) || own.exists() {
        // A file that is there under its own spelling is the one meant, also on a system that tells
        // pt-br from pt-BR.
        return Ok(own);
    }
    Ok(folder.join(format!("{}.{}", canonical_language(name), area.extension())))
}

/// `pt-br` and `pt-BR` are one file on a Mac or a Windows computer, so a language is always kept under
/// one spelling: the language in lower case, a two-letter region in upper case. Any other name stays.
fn canonical_language(name: &str) -> String {
    let (language, region) = match name.split_once('-') {
        Some((language, region)) => (language, Some(region)),
        None => (name, None),
    };
    if !(2..=3).contains(&language.len()) || !language.chars().all(|c| c.is_ascii_alphabetic()) {
        return name.to_string();
    }
    match region {
        None => language.to_ascii_lowercase(),
        Some(region) if region.len() == 2 && region.chars().all(|c| c.is_ascii_alphabetic()) => {
            format!("{}-{}", language.to_ascii_lowercase(), region.to_ascii_uppercase())
        }
        Some(_) => name.to_string(),
    }
}

pub fn list(root: &Path, area: Area) -> Result<Vec<Entry>> {
    let folder = root.join(area.folder());
    if !folder.exists() {
        return Ok(vec![]);
    }
    let mut entries = vec![];
    for item in std::fs::read_dir(folder)? {
        let item = item?;
        let path = item.path();
        if path.extension().and_then(|e| e.to_str()) != Some(area.extension()) {
            continue;
        }
        let Some(name) = path.file_stem().and_then(|s| s.to_str()) else { continue };
        // A file this store would refuse to read, such as one a person or a sync app left there.
        if check_name(name).is_err() {
            continue;
        }
        // What a link points at, not the link: one to a huge file or a device is not a file to list.
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        if !meta.is_file() {
            continue;
        }
        let updated_at = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|elapsed| elapsed.as_millis() as u64);
        entries.push(Entry { name: name.to_string(), updated_at, bytes: meta.len() });
    }
    Ok(entries)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationSummary {
    pub id: String,
    pub title: String,
    pub updated_at: String,
}

/// Only the fields a list shows. A conversation's messages are skipped while reading, never held in
/// memory or sent to the page, because this runs after every message and one can hold whole documents.
pub fn conversation_summaries(root: &Path) -> Result<Vec<ConversationSummary>> {
    let mut summaries = vec![];
    for entry in list(root, Area::Conversations)? {
        let path = file_path(root, Area::Conversations, &entry.name)?;
        let Ok(file) = std::fs::File::open(path) else { continue };
        // One damaged file should not cost the person the whole list.
        if let Ok(summary) = serde_json::from_reader(std::io::BufReader::new(file)) {
            summaries.push(summary);
        }
    }
    Ok(summaries)
}

pub fn read(root: &Path, area: Area, name: &str) -> Result<Option<String>> {
    let path = file_path(root, area, name)?;
    if matches!(area, Area::Languages) {
        // The same limit as on writing, for a file put there by hand. It is enforced while reading, so
        // a file that grows after a look at its size is still stopped.
        use std::io::Read;
        let file = match std::fs::File::open(&path) {
            Ok(file) => file,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err.into()),
        };
        if !file.metadata()?.is_file() {
            return Err(Error::msg("That language file is not a file."));
        }
        let mut text = String::new();
        file.take(LANGUAGE_MAX_BYTES as u64 + 1).read_to_string(&mut text)?;
        if text.len() > LANGUAGE_MAX_BYTES {
            return Err(Error::msg("That language file is too big."));
        }
        return Ok(Some(text));
    }
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.into()),
    }
}

/// A whole language is some 170 KB; far more is not one.
const LANGUAGE_MAX_BYTES: usize = 1_000_000;

/// Written to a side file and renamed, so a crash mid-save cannot leave half a note.
pub fn write(root: &Path, area: Area, name: &str, text: &str) -> Result<()> {
    if matches!(area, Area::Languages) && text.len() > LANGUAGE_MAX_BYTES {
        return Err(Error::msg("That language file is too big."));
    }
    let path = file_path(root, area, name)?;
    let folder = root.join(area.folder());
    std::fs::create_dir_all(&folder)?;
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
    let temp = folder.join(format!(".{name}.{nanos}.tmp"));
    std::fs::write(&temp, text)?;
    std::fs::rename(&temp, path)?;
    Ok(())
}

pub fn remove(root: &Path, area: Area, name: &str) -> Result<()> {
    let path = file_path(root, area, name)?;
    match std::fs::remove_file(path) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_notes_as_markdown_files() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Memory, "funders", "Fund A.").unwrap();
        assert_eq!(std::fs::read_to_string(dir.path().join("memory/funders.md")).unwrap(), "Fund A.");
        assert_eq!(read(dir.path(), Area::Memory, "funders").unwrap().unwrap(), "Fund A.");
        let listed = list(dir.path(), Area::Memory).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "funders");
        remove(dir.path(), Area::Memory, "funders").unwrap();
        assert!(read(dir.path(), Area::Memory, "funders").unwrap().is_none());
        remove(dir.path(), Area::Memory, "funders").unwrap();
    }

    #[test]
    fn refuses_names_a_windows_computer_cannot_keep() {
        for name in ["con", "NUL", "aux.md", "Com1", "lpt9", "notes.", "notes ", "CON .x"] {
            assert!(check_name(name).is_err(), "{name}");
        }
        for name in ["console", "com0", "com10", "my-notes", "a.b", "funders"] {
            assert!(check_name(name).is_ok(), "{name}");
        }
    }

    #[test]
    fn refuses_anything_that_leaves_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["../secret", "a/b", "a\\b", "..", ".hidden", "", "a..b"] {
            assert!(write(dir.path(), Area::Memory, name, "x").is_err(), "{name}");
            assert!(read(dir.path(), Area::Memory, name).is_err(), "{name}");
            assert!(remove(dir.path(), Area::Memory, name).is_err(), "{name}");
        }
    }

    #[test]
    fn accepts_a_name_someone_would_give_their_own_file() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["förderer-2027", "Our funders (2027)"] {
            write(dir.path(), Area::Memory, name, "x").unwrap();
            assert_eq!(read(dir.path(), Area::Memory, name).unwrap().unwrap(), "x");
        }
    }

    #[test]
    fn summarizes_conversations_and_skips_a_damaged_one() {
        let dir = tempfile::tempdir().unwrap();
        let long = "x".repeat(100_000);
        let conversation = format!(
            r#"{{"id":"a","title":"Water","updatedAt":"2027-01-01","messages":[{{"role":"user","content":"{long}"}}],"notices":{{}}}}"#
        );
        write(dir.path(), Area::Conversations, "a", &conversation).unwrap();
        write(dir.path(), Area::Conversations, "broken", "{not json").unwrap();
        let summaries = conversation_summaries(dir.path()).unwrap();
        assert_eq!(summaries.len(), 1);
        assert_eq!((summaries[0].id.as_str(), summaries[0].title.as_str()), ("a", "Water"));
        assert_eq!(summaries[0].updated_at, "2027-01-01");
    }

    #[test]
    fn keeps_a_job_and_its_state_side_by_side_but_lists_them_apart() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Jobs, "funding", "---\nid: funding\n---\n").unwrap();
        write(dir.path(), Area::JobStates, "funding", "{}").unwrap();
        assert!(dir.path().join("jobs/funding.md").exists());
        assert!(dir.path().join("jobs/funding.json").exists());
        assert_eq!(list(dir.path(), Area::Jobs).unwrap().len(), 1);
        assert_eq!(list(dir.path(), Area::JobStates).unwrap().len(), 1);
        remove(dir.path(), Area::Jobs, "funding").unwrap();
        assert!(dir.path().join("jobs/funding.json").exists());
    }

    #[test]
    fn keeps_tasks_a_person_made_as_markdown_in_their_own_folder() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Tasks, "funder-check", "---\nid: funder-check\n---\n").unwrap();
        assert!(dir.path().join("tasks/funder-check.md").exists());
        assert_eq!(list(dir.path(), Area::Tasks).unwrap().len(), 1);
        assert_eq!(list(dir.path(), Area::Jobs).unwrap().len(), 0);
        assert!(write(dir.path(), Area::Tasks, "../escape", "x").is_err());
    }

    #[test]
    fn keeps_skills_as_markdown_and_unfinished_runs_as_json_apart() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Skills, "small-budget", "---\nname: small-budget\n---\n").unwrap();
        write(dir.path(), Area::SkillRuns, "small-budget-1", "{}").unwrap();
        assert!(dir.path().join("skills/small-budget.md").exists());
        assert!(dir.path().join("skill-runs/small-budget-1.json").exists());
        assert_eq!(list(dir.path(), Area::Skills).unwrap().len(), 1);
        assert_eq!(list(dir.path(), Area::SkillRuns).unwrap().len(), 1);
        assert_eq!(list(dir.path(), Area::Tasks).unwrap().len(), 0);
        assert!(write(dir.path(), Area::Skills, "../escape", "x").is_err());
    }

    #[test]
    fn keeps_a_language_as_the_po_file_a_translator_works_in() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Languages, "pt-BR", "msgid \"\"\nmsgstr \"\"\n").unwrap();
        assert!(dir.path().join("languages/pt-BR.po").exists());
        assert_eq!(list(dir.path(), Area::Languages).unwrap().len(), 1);
        assert!(write(dir.path(), Area::Languages, "../escape", "x").is_err());
        assert!(write(dir.path(), Area::Languages, "sw", &"x".repeat(1_000_001)).is_err());
    }

    #[test]
    fn keeps_one_spelling_of_a_language_code() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Languages, "pt-br", "a").unwrap();
        write(dir.path(), Area::Languages, "PT-BR", "b").unwrap();
        assert_eq!(list(dir.path(), Area::Languages).unwrap().len(), 1);
        assert!(dir.path().join("languages/pt-BR.po").exists());
        assert_eq!(read(dir.path(), Area::Languages, "pt-br").unwrap().as_deref(), Some("b"));
        // A name that is no code stays as it is.
        write(dir.path(), Area::Languages, "My Words", "c").unwrap();
        assert!(dir.path().join("languages/My Words.po").exists());
    }

    #[test]
    fn refuses_a_language_file_over_the_limit_that_was_put_there_by_hand() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("languages")).unwrap();
        std::fs::write(dir.path().join("languages/sw.po"), "x".repeat(1_000_001)).unwrap();
        assert!(read(dir.path(), Area::Languages, "sw").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn leaves_a_link_to_something_that_is_not_a_file_out_of_the_list() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("languages")).unwrap();
        std::os::unix::fs::symlink("/dev/null", dir.path().join("languages/sw.po")).unwrap();
        assert_eq!(list(dir.path(), Area::Languages).unwrap().len(), 0);
    }

    #[test]
    fn leaves_other_files_out_of_the_list() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), Area::Conversations, "a", "{}").unwrap();
        std::fs::write(dir.path().join("conversations/notes.txt"), "x").unwrap();
        assert_eq!(list(dir.path(), Area::Conversations).unwrap().len(), 1);
    }
}
