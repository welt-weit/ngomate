use crate::catalog::{self, Model};
use crate::error::{Error, Result};
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Download and verification steps the interface shows.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub id: String,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub phase: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelEntry {
    pub id: Cow<'static, str>,
    pub name: Cow<'static, str>,
    pub vendor: Cow<'static, str>,
    pub license: Cow<'static, str>,
    pub size_bytes: u64,
    pub min_ram_gb: u64,
    pub installed: bool,
    pub partial_bytes: u64,
    /// Where a download running right now has got to. The window that started it may have been closed.
    pub download: Option<Progress>,
}

struct Active {
    cancelled: Arc<AtomicBool>,
    latest: Option<Progress>,
}

#[derive(Default)]
pub struct Downloads(Mutex<HashMap<String, Active>>);

/// Held while the model folder changes. Nothing may read or write models until it is done, or a file
/// ends up stranded in the folder that was just left.
#[derive(Default)]
pub struct FolderChange(AtomicBool);

pub struct FolderChangeGuard<'a>(&'a FolderChange);

impl Drop for FolderChangeGuard<'_> {
    fn drop(&mut self) {
        (self.0).0.store(false, Ordering::SeqCst);
    }
}

impl FolderChange {
    pub fn begin(&self) -> Result<FolderChangeGuard<'_>> {
        if self.0.swap(true, Ordering::SeqCst) {
            return Err(Error::msg("The model folder is already being changed."));
        }
        Ok(FolderChangeGuard(self))
    }

    pub fn check(&self) -> Result<()> {
        if self.0.load(Ordering::SeqCst) {
            return Err(Error::msg("The models are being moved. Try again when that is done."));
        }
        Ok(())
    }
}

impl Downloads {
    fn begin(&self, id: &str) -> Result<Arc<AtomicBool>> {
        let mut active = self.0.lock().unwrap();
        if active.contains_key(id) {
            return Err(Error::msg("This model is already downloading."));
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(id.to_string(), Active { cancelled: cancelled.clone(), latest: None });
        Ok(cancelled)
    }

    fn record(&self, progress: &Progress) {
        if let Some(active) = self.0.lock().unwrap().get_mut(&progress.id) {
            active.latest = Some(progress.clone());
        }
    }

    /// A download that has begun but not reported yet shows as just started.
    fn progress(&self, model: &Model) -> Option<Progress> {
        self.0.lock().unwrap().get(model.id).map(|active| {
            active.latest.clone().unwrap_or_else(|| Progress {
                id: model.id.to_string(),
                received_bytes: 0,
                total_bytes: model.size_bytes,
                phase: "downloading",
            })
        })
    }

    fn end(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }

    pub fn any_active(&self) -> bool {
        !self.0.lock().unwrap().is_empty()
    }

    pub fn cancel(&self, id: &str) {
        if let Some(active) = self.0.lock().unwrap().get(id) {
            active.cancelled.store(true, Ordering::SeqCst);
        }
    }
}

pub fn installed_path(dir: &Path, model: &Model) -> PathBuf {
    dir.join(model.file)
}

fn partial_path(dir: &Path, model: &Model) -> PathBuf {
    dir.join(format!("{}.part", model.file))
}

pub fn entries(dir: &Path, downloads: &Downloads) -> Vec<ModelEntry> {
    entries_of(catalog::MODELS, dir, downloads)
}

pub fn entries_of(list: &'static [Model], dir: &Path, downloads: &Downloads) -> Vec<ModelEntry> {
    list.iter()
        .map(|model| ModelEntry {
            id: model.id.into(),
            name: model.name.into(),
            vendor: model.vendor.into(),
            license: model.license.into(),
            size_bytes: model.size_bytes,
            min_ram_gb: model.min_ram_gb,
            installed: installed_path(dir, model).exists(),
            partial_bytes: std::fs::metadata(partial_path(dir, model)).map(|m| m.len()).unwrap_or(0),
            download: downloads.progress(model),
        })
        .collect()
}

/// Starts the name of a speech model the person added themselves, which no catalog lists. The file
/// name is its id.
const OWN_VOICE: &str = "own-voice-";
/// The largest voice file taken in: the biggest Whisper models are about three gigabytes.
const MAX_OWN_VOICE_BYTES: u64 = 4 * 1024 * 1024 * 1024;

/// The file of a speech model the person added, if this id names one that is there. An id from the
/// window is never used as a path unless it is a plain file name of ours.
pub fn own_voice_path(dir: &Path, id: &str) -> Option<PathBuf> {
    let path = dir.join(id);
    (id.chars().all(in_a_file_name) && id.starts_with(OWN_VOICE) && id.ends_with(".bin") && path.is_file()).then_some(path)
}

/// Any letter of any script, but nothing that separates folders or that a disk refuses.
fn in_a_file_name(c: char) -> bool {
    !(c.is_control() || c.is_whitespace() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
}

/// The speech models the person added, by name.
pub fn own_voices(dir: &Path) -> Vec<ModelEntry> {
    let Ok(files) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut own: Vec<ModelEntry> = files
        .filter_map(|file| file.ok())
        .filter_map(|file| {
            let id = file.file_name().into_string().ok()?;
            own_voice_path(dir, &id)?;
            let name = id[OWN_VOICE.len()..id.len() - ".bin".len()].to_string();
            Some(ModelEntry {
                id: id.into(),
                name: name.into(),
                vendor: "Added by you".into(),
                license: "".into(),
                size_bytes: file.metadata().ok()?.len(),
                min_ram_gb: 0,
                installed: true,
                partial_bytes: 0,
                download: None,
            })
        })
        .collect();
    own.sort_by(|a, b| a.name.cmp(&b.name));
    own
}

/// The name a person's file is kept under: theirs, so it can be told apart in the list, with a number
/// when it is taken. Converted models are often all called ggml-model.bin, and none replaces another.
fn own_voice_id(dir: &Path, source: &Path) -> String {
    let stem = source.file_stem().map(|stem| stem.to_string_lossy().into_owned()).unwrap_or_default();
    // Forty characters of any script stay within what a disk takes for one name.
    let safe: String = stem.chars().map(|c| if in_a_file_name(c) { c } else { '-' }).take(40).collect();
    let safe = safe.trim_matches(['-', '.']);
    let safe = if safe.is_empty() { "model" } else { safe };
    let mut id = format!("{OWN_VOICE}{safe}.bin");
    let mut number = 2;
    while dir.join(&id).exists() {
        id = format!("{OWN_VOICE}{safe}-{number}.bin");
        number += 1;
    }
    id
}

/// Copies a person's own speech model into the model folder, once `check` accepts it. Gives its id.
/// One at a time: the caller holds the lock.
pub async fn add_own_voice(
    dir: &Path,
    source: &Path,
    check: impl FnOnce(&Path) -> Result<()> + Send + 'static,
) -> Result<String> {
    tokio::fs::create_dir_all(dir).await?;
    // A copy cut off by quitting is listed nowhere and cannot be resumed: it only takes room.
    let mut files = tokio::fs::read_dir(dir).await?;
    while let Some(file) = files.next_entry().await? {
        let name = file.file_name().to_string_lossy().into_owned();
        if name.starts_with(OWN_VOICE) && name.ends_with(".part") {
            let _ = tokio::fs::remove_file(file.path()).await;
        }
    }
    let size = tokio::fs::metadata(source).await?.len();
    if size > MAX_OWN_VOICE_BYTES {
        return Err(Error::msg("That file is too large to be a voice model."));
    }
    if let Some(problem) = disk_problem(size, free_disk_bytes(dir)) {
        return Err(Error::msg(problem));
    }
    let checked = source.to_path_buf();
    tokio::task::spawn_blocking(move || check(&checked))
        .await
        .map_err(|err| Error::msg(format!("Checking the file stopped unexpectedly: {err}")))??;
    let id = own_voice_id(dir, source);
    let partial = dir.join(format!("{id}.part"));
    if let Err(err) = tokio::fs::copy(source, &partial).await {
        let _ = tokio::fs::remove_file(&partial).await;
        // Not `writing`: there is nothing here to resume.
        return Err(match err.raw_os_error() {
            Some(28) | Some(112) => Error::msg("The disk is full. Free some space and add the file again."),
            _ => err.into(),
        });
    }
    tokio::fs::rename(&partial, dir.join(&id)).await?;
    Ok(id)
}

/// Memory free right now, in GB. Some systems report no available memory at all, and then what is not
/// in use is the best reading there is.
pub fn free_ram_gb(total: u64, used: u64, available: u64) -> f64 {
    let free = if available > 0 { available } else { total.saturating_sub(used) };
    (free as f64 / 1_073_741_824.0 * 10.0).round() / 10.0
}

/// Left free after a download, so a model never fills the disk the rest of the computer needs.
const DISK_MARGIN_BYTES: u64 = 1_000_000_000;

/// Zero free means the size could not be read, and the write itself will say if there is no room.
fn disk_problem(needed: u64, free: u64) -> Option<String> {
    if free == 0 || free >= needed + DISK_MARGIN_BYTES {
        return None;
    }
    let gb = |bytes: u64| (bytes as f64 / 1_000_000_000.0 * 10.0).ceil() / 10.0;
    Some(format!(
        "Not enough disk space: this needs {} GB, plus 1 GB left free, and {} GB is free.",
        gb(needed),
        (free as f64 / 1_000_000_000.0 * 10.0).floor() / 10.0
    ))
}

fn writing(err: std::io::Error) -> Error {
    // ENOSPC, and ERROR_DISK_FULL on Windows.
    if matches!(err.raw_os_error(), Some(28) | Some(112)) {
        return Error::msg("The disk is full. Free some space and press Resume: what was downloaded is kept.");
    }
    err.into()
}

/// Windows gives back `\\\\?\\D:\\models`, which never starts with the disk's own `D:\\`.
fn without_verbatim_prefix(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
        Some(plain) => PathBuf::from(plain),
        None => path,
    }
}

pub fn free_disk_bytes(dir: &Path) -> u64 {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let target = without_verbatim_prefix(dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf()));
    disks
        .iter()
        .filter(|disk| target.starts_with(disk.mount_point()))
        .max_by_key(|disk| disk.mount_point().as_os_str().len())
        .map(|disk| disk.available_space())
        .unwrap_or(0)
}

/// None when `cancelled` was set partway.
async fn hash_file(path: &Path, cancelled: &AtomicBool, on_read: impl Fn(u64)) -> Result<Option<String>> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    let mut total = 0u64;
    loop {
        if cancelled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let read = file.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        total += read as u64;
        on_read(total);
    }
    Ok(Some(hex::encode(hasher.finalize())))
}

/// A checksum failure deletes the file: resuming a corrupt download only keeps it corrupt.
/// Paused partway, the file stays as it is and is checked again on Resume.
async fn verify_and_install(
    partial: &Path,
    target: &Path,
    expected: &str,
    cancelled: &AtomicBool,
    on_read: impl Fn(u64),
) -> Result<()> {
    let Some(actual) = hash_file(partial, cancelled, on_read).await? else { return Ok(()) };
    if actual != expected {
        tokio::fs::remove_file(partial).await?;
        return Err(Error::msg(
            "The downloaded file did not match its checksum, so it was deleted. Please try again.",
        ));
    }
    tokio::fs::rename(partial, target).await?;
    Ok(())
}

/// What a download has to do once the server has answered a request that asked to resume at `offset`.
fn resume_offset(status: u16, offset: u64) -> Result<u64> {
    match status {
        206 => Ok(offset),
        200 => Ok(0),
        // Asked to resume past the end: the partial file is complete, or wrong, and the checksum decides.
        416 => Ok(offset),
        other => Err(Error::msg(format!("The download server answered with status {other}."))),
    }
}

pub async fn download(
    dir: &Path,
    downloads: &Downloads,
    model: &Model,
    url: &str,
    on_progress: impl Fn(Progress),
) -> Result<()> {
    let cancelled = downloads.begin(model.id)?;
    let report = |progress: Progress| {
        downloads.record(&progress);
        on_progress(progress);
    };
    let result = run_download(dir, &cancelled, model, url, &report).await;
    downloads.end(model.id);
    result
}

async fn run_download(
    dir: &Path,
    cancelled: &AtomicBool,
    model: &Model,
    url: &str,
    on_progress: &impl Fn(Progress),
) -> Result<()> {
    tokio::fs::create_dir_all(dir).await?;
    let partial = partial_path(dir, model);
    let target = installed_path(dir, model);
    let mut offset = tokio::fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);

    if let Some(problem) = disk_problem(model.size_bytes.saturating_sub(offset), free_disk_bytes(dir)) {
        return Err(Error::msg(problem));
    }

    let report = |received: u64, phase: &'static str| {
        on_progress(Progress {
            id: model.id.to_string(),
            received_bytes: received,
            total_bytes: model.size_bytes,
            phase,
        })
    };

    // read_timeout is per read, so a slow connection is fine and only a dead one fails.
    let client = reqwest::Client::builder()
        .user_agent("ngomate")
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(60))
        .build()?;
    let mut request = client.get(url);
    if offset > 0 {
        request = request.header("range", format!("bytes={offset}-"));
    }
    let response = request.send().await?;
    let status = response.status().as_u16();
    offset = resume_offset(status, offset)?;

    if status != 416 {
        let mut file = tokio::fs::OpenOptions::new()
            .create(true)
            .append(offset > 0)
            .write(true)
            .truncate(offset == 0)
            .open(&partial)
            .await?;
        let mut received = offset;
        let mut stream = response.bytes_stream();
        let mut last_report = 0u64;
        while let Some(chunk) = stream.next().await {
            if cancelled.load(Ordering::SeqCst) {
                // What was asked for, so not an error. The list shows it can be resumed.
                file.flush().await?;
                return Ok(());
            }
            let chunk = chunk?;
            file.write_all(&chunk).await.map_err(writing)?;
            received += chunk.len() as u64;
            if received - last_report >= 4 * 1024 * 1024 {
                last_report = received;
                report(received, "downloading");
            }
        }
        file.flush().await?;
    }

    report(0, "verifying");
    verify_and_install(&partial, &target, model.sha256, cancelled, |read| {
        if read % (256 * 1024 * 1024) < 1024 * 1024 {
            report(read, "verifying");
        }
    })
    .await
}

/// A file from a USB stick or a colleague: accepted only if it is the exact file the catalog names.
pub async fn import(dir: &Path, model: &Model, source: &Path) -> Result<()> {
    tokio::fs::create_dir_all(dir).await?;
    let size = tokio::fs::metadata(source).await?.len();
    if size != model.size_bytes {
        return Err(Error::msg(format!("That file is not {}: its size is different.", model.name)));
    }
    if hash_file(source, &AtomicBool::new(false), |_| {}).await?.as_deref() != Some(model.sha256) {
        return Err(Error::msg(format!("That file is not {}: its checksum is different.", model.name)));
    }
    if let Some(problem) = disk_problem(size, free_disk_bytes(dir)) {
        return Err(Error::msg(problem));
    }
    let partial = partial_path(dir, model);
    if let Err(err) = tokio::fs::copy(source, &partial).await {
        // Half a copy is no use to resume, and on a full disk it is what is in the way.
        let _ = tokio::fs::remove_file(&partial).await;
        return Err(writing(err));
    }
    tokio::fs::rename(&partial, installed_path(dir, model)).await?;
    Ok(())
}

pub async fn remove(dir: &Path, model: &Model) -> Result<()> {
    for path in [installed_path(dir, model), partial_path(dir, model)] {
        match tokio::fs::remove_file(path).await {
            Err(err) if err.kind() != std::io::ErrorKind::NotFound => return Err(err.into()),
            _ => {}
        }
    }
    Ok(())
}

/// Every model file of ours in this folder: the catalog's, finished or partial, and the speech models
/// the person added.
fn files_in(dir: &Path) -> Vec<PathBuf> {
    catalog::all()
        .flat_map(|model| [installed_path(dir, model), partial_path(dir, model)])
        .filter(|path| path.exists())
        .chain(own_voices(dir).iter().map(|own| dir.join(own.id.as_ref())))
        .collect()
}

pub fn has_models(dir: &Path) -> bool {
    !files_in(dir).is_empty()
}

async fn same_contents(one: &Path, other: &Path) -> Result<bool> {
    if tokio::fs::metadata(one).await?.len() != tokio::fs::metadata(other).await?.len() {
        return Ok(false);
    }
    let go_on = AtomicBool::new(false);
    Ok(hash_file(one, &go_on, |_| {}).await? == hash_file(other, &go_on, |_| {}).await?)
}

/// Moves what is in one folder to another. A file leaves the old folder only once it is complete in the
/// new one, so stopping partway, or a drive pulled out, loses nothing.
pub async fn move_folder(from: &Path, to: &Path) -> Result<()> {
    tokio::fs::create_dir_all(to).await?;
    let files = files_in(from);
    // A catalog file of the same name holds the same model; a person's own need not, and a move must
    // not put one over another.
    for file in &files {
        let Some(name) = file.file_name().and_then(|name| name.to_str()) else { continue };
        let there = to.join(name);
        if name.starts_with(OWN_VOICE) && there.exists() && !same_contents(file, &there).await? {
            return Err(Error::msg(format!(
                "{} already has another speech model named {name}. Remove one of the two, then move again.",
                to.display()
            )));
        }
    }
    let mut needed = 0;
    let mut moved = 0;
    for file in &files {
        needed += tokio::fs::metadata(file).await?.len();
    }
    // Moving within one disk needs no room, and is what a rename does at once.
    for file in files {
        let Some(name) = file.file_name() else { continue };
        let target = to.join(name);
        if tokio::fs::rename(&file, &target).await.is_ok() {
            needed -= tokio::fs::metadata(&target).await?.len();
            moved += 1;
            continue;
        }
        let so_far = |text: String| {
            if moved == 0 {
                Error::msg(text)
            } else {
                Error::msg(format!(
                    "{text} {moved} of the files are already in {}. Moving again finishes the rest.",
                    to.display()
                ))
            }
        };
        if let Some(problem) = disk_problem(needed, free_disk_bytes(to)) {
            return Err(so_far(problem));
        }
        let size = tokio::fs::metadata(&file).await?.len();
        let copying = to.join(format!("{}.moving", name.to_string_lossy()));
        if let Err(err) = tokio::fs::copy(&file, &copying).await {
            let _ = tokio::fs::remove_file(&copying).await;
            return Err(so_far(writing(err).to_string()));
        }
        // Only a complete copy, safely on the disk, may replace the original: a drive can be pulled out.
        let complete = async {
            let copy = tokio::fs::File::open(&copying).await?;
            copy.sync_all().await?;
            Ok::<bool, std::io::Error>(copy.metadata().await?.len() == size)
        };
        if !complete.await.unwrap_or(false) {
            let _ = tokio::fs::remove_file(&copying).await;
            return Err(so_far(format!("Copying {} did not finish.", name.to_string_lossy())));
        }
        if let Err(err) = tokio::fs::rename(&copying, &target).await {
            let _ = tokio::fs::remove_file(&copying).await;
            return Err(err.into());
        }
        tokio::fs::remove_file(&file).await?;
        needed -= size;
        moved += 1;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use tokio::net::TcpListener;

    const BODY: &[u8] = b"pretend this is a model file of some size";

    fn sha(bytes: &[u8]) -> &'static str {
        Box::leak(hex::encode(Sha256::digest(bytes)).into_boxed_str())
    }

    fn model(body: &[u8]) -> Model {
        Model {
            id: "test",
            name: "Test",
            vendor: "",
            license: "",
            url: "",
            file: "test.gguf",
            sha256: sha(body),
            size_bytes: body.len() as u64,
            min_ram_gb: 1,
            search_knowledge_first: false,
        }
    }

    /// Serves BODY over HTTP, honouring a Range header when `ranges` is set, and counts requests.
    async fn serve(ranges: bool) -> (String, Arc<AtomicUsize>, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let count = Arc::new(AtomicUsize::new(0));
        let seen = Arc::new(Mutex::new(vec![]));
        let (count_in, seen_in) = (count.clone(), seen.clone());
        tokio::spawn(async move {
            loop {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = [0u8; 2048];
                let read = socket.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..read]).to_lowercase();
                count_in.fetch_add(1, Ordering::SeqCst);
                let range = request
                    .lines()
                    .find_map(|line| line.strip_prefix("range: bytes="))
                    .and_then(|value| value.trim_end_matches('-').parse::<usize>().ok());
                seen_in.lock().unwrap().push(format!("{range:?}"));
                let (head, body) = match range.filter(|_| ranges) {
                    Some(from) => ("206 Partial Content", &BODY[from..]),
                    None => ("200 OK", BODY),
                };
                let response = format!(
                    "HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    body.len()
                );
                socket.write_all(response.as_bytes()).await.unwrap();
                socket.write_all(body).await.unwrap();
            }
        });
        (format!("http://{address}/file"), count, seen)
    }

    #[tokio::test]
    async fn downloads_verifies_and_installs() {
        let dir = tempfile::tempdir().unwrap();
        let (url, _, _) = serve(true).await;
        let target = model(BODY);
        download(dir.path(), &Downloads::default(), &target, &url, |_| {}).await.unwrap();
        assert_eq!(std::fs::read(installed_path(dir.path(), &target)).unwrap(), BODY);
        assert!(!partial_path(dir.path(), &target).exists());
    }

    #[tokio::test]
    async fn resumes_from_a_partial_file() {
        let dir = tempfile::tempdir().unwrap();
        let (url, _, seen) = serve(true).await;
        let target = model(BODY);
        std::fs::write(partial_path(dir.path(), &target), &BODY[..10]).unwrap();
        download(dir.path(), &Downloads::default(), &target, &url, |_| {}).await.unwrap();
        assert_eq!(seen.lock().unwrap().as_slice(), ["Some(10)"]);
        assert_eq!(std::fs::read(installed_path(dir.path(), &target)).unwrap(), BODY);
    }

    #[tokio::test]
    async fn starts_over_when_the_server_cannot_resume() {
        let dir = tempfile::tempdir().unwrap();
        let (url, _, _) = serve(false).await;
        let target = model(BODY);
        std::fs::write(partial_path(dir.path(), &target), &BODY[..10]).unwrap();
        download(dir.path(), &Downloads::default(), &target, &url, |_| {}).await.unwrap();
        assert_eq!(std::fs::read(installed_path(dir.path(), &target)).unwrap(), BODY);
    }

    #[tokio::test]
    async fn deletes_a_file_that_fails_its_checksum() {
        let dir = tempfile::tempdir().unwrap();
        let (url, _, _) = serve(true).await;
        let target = model(b"something else entirely");
        let result = download(dir.path(), &Downloads::default(), &target, &url, |_| {}).await;
        assert!(result.unwrap_err().to_string().contains("checksum"));
        assert!(!partial_path(dir.path(), &target).exists());
        assert!(!installed_path(dir.path(), &target).exists());
    }

    #[tokio::test]
    async fn refuses_a_second_download_of_the_same_model() {
        let downloads = Downloads::default();
        let _first = downloads.begin("a").unwrap();
        assert!(downloads.begin("a").is_err());
        downloads.end("a");
        assert!(downloads.begin("a").is_ok());
    }

    #[tokio::test]
    async fn a_running_download_can_be_read_back_by_a_window_that_did_not_start_it() {
        let downloads = Downloads::default();
        let target = model(BODY);
        assert!(downloads.progress(&target).is_none());
        let _cancelled = downloads.begin("test").unwrap();
        let started = downloads.progress(&target).unwrap();
        assert_eq!((started.received_bytes, started.phase), (0, "downloading"));
        downloads.record(&Progress { id: "test".into(), received_bytes: 7, total_bytes: 9, phase: "verifying" });
        let latest = downloads.progress(&target).unwrap();
        assert_eq!((latest.received_bytes, latest.phase), (7, "verifying"));
        downloads.end("test");
        assert!(downloads.progress(&target).is_none());
    }

    #[tokio::test]
    async fn pausing_while_checking_keeps_the_file_for_resume() {
        let dir = tempfile::tempdir().unwrap();
        let target = model(BODY);
        let (partial, installed) = (partial_path(dir.path(), &target), installed_path(dir.path(), &target));
        std::fs::write(&partial, BODY).unwrap();
        verify_and_install(&partial, &installed, target.sha256, &AtomicBool::new(true), |_| {}).await.unwrap();
        assert!(partial.exists());
        assert!(!installed.exists());
    }

    #[tokio::test]
    async fn imports_only_the_exact_file() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("from-usb.gguf");
        std::fs::write(&source, BODY).unwrap();
        let models = dir.path().join("models");
        let target = model(BODY);
        import(&models, &target, &source).await.unwrap();
        assert!(installed_path(&models, &target).exists());
        assert!(source.exists());

        let same_size = model(&vec![b'x'; BODY.len()]);
        let wrong = Model { file: "other.gguf", ..same_size };
        assert!(import(&models, &wrong, &source).await.unwrap_err().to_string().contains("checksum"));
        let other_size = Model { file: "other.gguf", ..model(b"short") };
        assert!(import(&models, &other_size, &source).await.unwrap_err().to_string().contains("size"));
    }

    #[tokio::test]
    async fn keeps_a_persons_own_speech_model_under_a_plain_name() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("ggml wolof (small).bin");
        std::fs::write(&source, BODY).unwrap();
        let models = dir.path().join("models");
        let refused = add_own_voice(&models, &source, |_| Err(Error::msg("no"))).await;
        assert!(refused.is_err());
        assert!(own_voices(&models).is_empty());

        let id = add_own_voice(&models, &source, |_| Ok(())).await.unwrap();
        assert_eq!(id, "own-voice-ggml-wolof-(small).bin");
        assert_eq!(own_voices(&models)[0].name, "ggml-wolof-(small)");
        assert!(own_voice_path(&models, &id).is_some());
        // Moving the model folder takes it along.
        assert!(has_models(&models));
        for other in ["ggml-base-q5_1.bin", "own-voice-../x.bin", "own-voice-gone.bin", "../own-voice-x.bin"] {
            assert!(own_voice_path(&models, other).is_none(), "{other}");
        }

        // A second file of the same name sits beside the first; a cut-off copy is cleared away.
        std::fs::write(models.join("own-voice-cut-off.bin.part"), BODY).unwrap();
        assert_eq!(add_own_voice(&models, &source, |_| Ok(())).await.unwrap(), "own-voice-ggml-wolof-(small)-2.bin");
        assert!(!models.join("own-voice-cut-off.bin.part").exists());

        // A name in any script is kept.
        let amharic = dir.path().join("አማርኛ.bin");
        std::fs::write(&amharic, BODY).unwrap();
        let id = add_own_voice(&models, &amharic, |_| Ok(())).await.unwrap();
        assert_eq!(id, "own-voice-አማርኛ.bin");
        assert!(own_voice_path(&models, &id).is_some());
    }

    #[tokio::test]
    async fn never_moves_one_of_a_persons_models_over_another() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        for (folder, body) in [(&from, &b"mine"[..]), (&to, b"theirs")] {
            std::fs::create_dir_all(folder).unwrap();
            std::fs::write(folder.join("own-voice-model.bin"), body).unwrap();
        }
        assert!(move_folder(&from, &to).await.unwrap_err().to_string().contains("another speech model"));
        assert_eq!(std::fs::read(to.join("own-voice-model.bin")).unwrap(), b"theirs");
        assert!(from.join("own-voice-model.bin").exists());
        // The same file in both is just moved.
        std::fs::write(to.join("own-voice-model.bin"), b"mine").unwrap();
        move_folder(&from, &to).await.unwrap();
        assert!(!from.join("own-voice-model.bin").exists());
    }

    #[tokio::test]
    async fn moves_models_and_partial_downloads_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to/deeper"));
        std::fs::create_dir_all(&from).unwrap();
        let first = &catalog::MODELS[0];
        let second = &catalog::MODELS[1];
        std::fs::write(installed_path(&from, first), b"model").unwrap();
        std::fs::write(partial_path(&from, second), b"part").unwrap();
        std::fs::write(from.join("my-notes.txt"), b"mine").unwrap();
        assert!(has_models(&from));
        move_folder(&from, &to).await.unwrap();
        assert_eq!(std::fs::read(installed_path(&to, first)).unwrap(), b"model");
        assert_eq!(std::fs::read(partial_path(&to, second)).unwrap(), b"part");
        assert!(!has_models(&from));
        assert!(from.join("my-notes.txt").exists());
        assert!(!to.join("my-notes.txt").exists());
    }

    #[tokio::test]
    async fn moving_an_empty_folder_is_fine() {
        let dir = tempfile::tempdir().unwrap();
        move_folder(&dir.path().join("none"), &dir.path().join("new")).await.unwrap();
        assert!(dir.path().join("new").exists());
    }

    #[test]
    fn reads_free_memory_even_where_the_system_reports_none_available() {
        let gb = 1_073_741_824;
        assert_eq!(free_ram_gb(16 * gb, 10 * gb, 4 * gb), 4.0);
        assert_eq!(free_ram_gb(16 * gb, 10 * gb, 0), 6.0);
    }

    #[test]
    fn reads_a_windows_path_without_its_verbatim_prefix() {
        assert_eq!(without_verbatim_prefix(PathBuf::from(r"\\?\D:\models")), PathBuf::from(r"D:\models"));
        assert_eq!(without_verbatim_prefix(PathBuf::from("/home/a")), PathBuf::from("/home/a"));
    }

    #[test]
    fn locks_out_everything_else_during_a_folder_change_and_lets_go_after() {
        let change = FolderChange::default();
        assert!(change.check().is_ok());
        {
            let _held = change.begin().unwrap();
            assert!(change.check().is_err());
            assert!(change.begin().is_err());
        }
        assert!(change.check().is_ok());
    }

    #[test]
    fn keeps_a_margin_of_free_disk() {
        let gb = 1_000_000_000;
        assert!(disk_problem(5 * gb, 7 * gb).is_none());
        assert!(disk_problem(5 * gb, 6 * gb).is_none());
        assert!(disk_problem(5 * gb, 6 * gb - 1).unwrap().contains("plus 1 GB"));
        assert!(disk_problem(5 * gb, 0).is_none());
    }

    #[test]
    fn says_what_to_do_when_the_disk_fills_up() {
        let full = writing(std::io::Error::from_raw_os_error(28)).to_string();
        assert!(full.contains("disk is full") && full.contains("Resume"));
        assert!(!writing(std::io::Error::from_raw_os_error(13)).to_string().contains("disk is full"));
    }

    #[test]
    fn pins_every_catalog_entry_to_a_revision_and_checksum() {
        for entry in catalog::MODELS {
            assert_eq!(entry.sha256.len(), 64, "{}", entry.id);
            assert!(entry.url.contains("/resolve/") && entry.url.ends_with(entry.file), "{}", entry.id);
            let revision = entry.url.split("/resolve/").nth(1).unwrap().split('/').next().unwrap();
            assert_eq!(revision.len(), 40, "{} is not pinned", entry.id);
        }
    }
}
