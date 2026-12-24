//! Voice input: speech turned into text on this computer with Whisper (whisper.cpp, built into the app).
//! The recording arrives as 16 kHz mono samples, is turned into text, and is not kept.

use crate::error::{Error, Result};
use std::path::Path;
use std::sync::{Arc, Mutex};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// The sample rate Whisper reads.
pub const SAMPLE_RATE: usize = 16_000;

/// Longest recording turned into text at once: two minutes, which a message needs at most.
pub const MAX_SECONDS: usize = 120;

/// The voice model loaded now, kept between recordings so the next one starts at once.
#[derive(Default)]
pub struct Voice {
    loaded: Mutex<Option<(String, Arc<WhisperContext>)>>,
    /// Held while a model of the person's own is copied in, and while the model folder moves, so
    /// neither happens during the other and two copies never write one file.
    pub adding: tokio::sync::Mutex<()>,
}

impl Voice {
    /// Lets go of a model, so its file can be removed or replaced.
    pub fn forget(&self, id: &str) {
        let mut loaded = self.loaded.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if loaded.as_ref().is_some_and(|(held, _)| held == id) {
            *loaded = None;
        }
    }

    fn context(&self, id: &str, path: &Path) -> Result<Arc<WhisperContext>> {
        let mut loaded = self.loaded.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some((held, context)) = loaded.as_ref() {
            if held == id {
                return Ok(Arc::clone(context));
            }
        }
        let path = path.to_str().ok_or_else(|| Error::msg("The voice model's folder has a name this computer cannot pass on."))?;
        let context = WhisperContext::new_with_params(path, WhisperContextParameters::default())
            .map_err(|err| Error::msg(format!("The voice model could not be loaded: {err}")))?;
        let context = Arc::new(context);
        *loaded = Some((id.to_string(), Arc::clone(&context)));
        Ok(context)
    }
}

/// The size of voice model that suits a computer with this much memory: the small one below 6 GB.
pub fn recommended(ram_gb: u64) -> &'static str {
    if ram_gb < 6 {
        "whisper-tiny-q5"
    } else {
        "whisper-base-q5"
    }
}

/// Samples sent as little-endian 32-bit floats, four bytes each.
pub fn samples_from_bytes(bytes: &[u8]) -> Result<Vec<f32>> {
    if bytes.len() % 4 != 0 {
        return Err(Error::msg("The recording arrived cut off. Try again."));
    }
    Ok(bytes.chunks_exact(4).map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]])).collect())
}

/// Whether a recording can be turned into text: not empty, and not longer than the limit.
pub fn check_length(samples: usize) -> Result<()> {
    if samples == 0 {
        return Err(Error::msg("Nothing was recorded. Check that the right microphone is chosen."));
    }
    if samples > SAMPLE_RATE * MAX_SECONDS {
        return Err(Error::msg(format!("A recording can be at most {} minutes. Say it in parts.", MAX_SECONDS / 60)));
    }
    Ok(())
}

/// Loads a voice model ahead of use, while the person is still speaking, so writing it down afterwards
/// does not wait for loading (and, the first time on a computer, for preparing the graphics chip).
pub async fn prepare(voice: Arc<Voice>, id: String, path: std::path::PathBuf) -> Result<()> {
    tokio::task::spawn_blocking(move || voice.context(&id, &path).map(|_| ()))
        .await
        .map_err(|err| Error::msg(format!("Voice stopped unexpectedly: {err}")))?
}

/// The language to listen for: the one asked for when Whisper knows its code, else whichever it hears.
/// A person's own choice matters most for languages Whisper guesses wrong from a few words.
pub fn language_code(asked: Option<&str>) -> &str {
    // A regional choice (pt-BR) is heard as its language: Whisper has no regions.
    let asked = asked.map(|code| code.split(['-', '_']).next().unwrap_or(code));
    asked.filter(|code| whisper_rs::get_lang_id(code).is_some()).unwrap_or("auto")
}

/// Whether a file is a voice model this app can run: whisper.cpp's own format, and it loads. The first
/// bytes are read before loading, because the loader can stop the whole app on some other kind of file.
pub fn check_model(path: &Path) -> Result<()> {
    use std::io::Read;
    const WRONG: &str = "That file is not a speech model this app can run. It needs a Whisper model in whisper.cpp's format, usually named ggml-….bin.";
    let mut start = [0u8; 4];
    std::fs::File::open(path)?.read_exact(&mut start).map_err(|_| Error::msg(WRONG))?;
    if u32::from_le_bytes(start) != 0x6767_6d6c {
        return Err(Error::msg(WRONG));
    }
    let path = path.to_str().ok_or_else(|| Error::msg("That file's folder has a name this computer cannot pass on."))?;
    WhisperContext::new_with_params(path, WhisperContextParameters::default()).map_err(|_| Error::msg(WRONG))?;
    Ok(())
}

/// Turns a recording into text, in the language asked for or else the one heard. Runs off the async
/// threads: it takes seconds.
pub async fn transcribe(
    voice: Arc<Voice>,
    id: String,
    path: std::path::PathBuf,
    samples: Vec<f32>,
    language: Option<String>,
) -> Result<String> {
    check_length(samples.len())?;
    tokio::task::spawn_blocking(move || {
        // Waits here, off the async threads, if the model is still being loaded for this recording.
        let context = voice.context(&id, &path)?;
        let mut state = context.create_state().map_err(|err| Error::msg(format!("Voice could not start: {err}")))?;
        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some(language_code(language.as_deref())));
        params.set_n_threads(std::thread::available_parallelism().map(|n| n.get().min(8) as i32).unwrap_or(4));
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_special(false);
        params.set_print_timestamps(false);
        params.set_suppress_blank(true);
        state.full(params, &samples).map_err(|err| Error::msg(format!("The recording could not be turned into text: {err}")))?;
        let mut text = String::new();
        for segment in state.as_iter() {
            text.push_str(&segment.to_string());
        }
        Ok(text.trim().to_string())
    })
    .await
    .map_err(|err| Error::msg(format!("Voice stopped unexpectedly: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_the_small_model_for_a_small_computer() {
        assert_eq!(recommended(4), "whisper-tiny-q5");
        assert_eq!(recommended(8), "whisper-base-q5");
    }

    #[test]
    fn listens_for_the_language_asked_for_when_it_knows_it() {
        assert_eq!(language_code(Some("sw")), "sw");
        assert_eq!(language_code(Some("am")), "am");
        assert_eq!(language_code(Some("pt-BR")), "pt");
        assert_eq!(language_code(Some("pt_BR")), "pt");
        assert_eq!(language_code(Some("")), "auto");
        assert_eq!(language_code(Some("-")), "auto");
        assert_eq!(language_code(Some("xx-not-a-language")), "auto");
        assert_eq!(language_code(None), "auto");
    }

    #[test]
    fn refuses_a_file_that_is_not_a_speech_model() {
        let dir = tempfile::tempdir().unwrap();
        for bytes in [&b"GGUF and more"[..], b"", b"lm"] {
            let path = dir.path().join("not-one.bin");
            std::fs::write(&path, bytes).unwrap();
            assert!(check_model(&path).unwrap_err().to_string().contains("not a speech model"));
        }
    }

    #[test]
    fn reads_samples_sent_as_bytes() {
        let bytes: Vec<u8> = [0.5f32, -1.0].iter().flat_map(|value| value.to_le_bytes()).collect();
        assert_eq!(samples_from_bytes(&bytes).unwrap(), vec![0.5, -1.0]);
        assert!(samples_from_bytes(&bytes[..5]).is_err());
    }

    #[test]
    fn refuses_an_empty_or_too_long_recording() {
        assert!(check_length(0).is_err());
        assert!(check_length(SAMPLE_RATE).is_ok());
        assert!(check_length(SAMPLE_RATE * MAX_SECONDS + 1).is_err());
    }

    /// Samples of a 32-bit float mono WAV file, as `afconvert -f WAVE -d LEF32@16000 -c 1` writes it.
    fn wav_samples(bytes: &[u8]) -> Vec<f32> {
        let at = bytes.windows(4).position(|chunk| chunk == b"data").expect("a data chunk") + 8;
        bytes[at..].chunks_exact(4).map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]])).collect()
    }

    /// Against a real model and a real recording, given as `NGOMATE_VOICE_TEST="<model> <wav>"`.
    #[tokio::test]
    #[ignore = "needs a voice model and a recording"]
    async fn turns_a_real_recording_into_text() {
        let given = std::env::var("NGOMATE_VOICE_TEST").expect("NGOMATE_VOICE_TEST");
        let (model, wav) = given.split_once(' ').expect("<model> <wav>");
        let samples = wav_samples(&std::fs::read(wav).unwrap());
        let voice = Arc::new(Voice::default());
        // Twice: the first pays for loading the model, the second is what each recording after it costs.
        for round in ["first", "again"] {
            let started = std::time::Instant::now();
            let text = transcribe(Arc::clone(&voice), "whisper-base-q5".into(), model.into(), samples.clone(), None).await.unwrap();
            eprintln!("{round}: {:.1} s: {text}", started.elapsed().as_secs_f32());
            assert!(text.to_lowercase().contains("funding"), "{text}");
        }
    }

    #[test]
    fn every_recommended_model_is_in_the_catalog() {
        for ram in [2, 4, 8, 32] {
            assert!(crate::catalog::find_voice(recommended(ram)).is_some());
        }
    }
}
