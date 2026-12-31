// Allow certain clippy lints for clearer code
#![allow(clippy::needless_range_loop)] // indexed loop pattern is clearer for audio buffer operations
#![allow(clippy::collapsible_if)] // separate if statements are sometimes clearer

use once_cell::sync::Lazy;
use rubato::{
    Resampler, SincFixedIn, SincInterpolationParameters, SincInterpolationType, WindowFunction,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::sync::Mutex;
use symphonia::core::audio::{AudioBufferRef, Signal};
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

// Global cancellation token registry
static CANCELLATION_TOKENS: Lazy<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

/// Register a cancellation token for a transfer
pub fn register_cancellation_token(transfer_id: &str) -> Arc<AtomicBool> {
    let token = Arc::new(AtomicBool::new(false));
    let mut tokens = CANCELLATION_TOKENS.lock().unwrap();
    tokens.insert(transfer_id.to_string(), Arc::clone(&token));
    token
}

/// Cancel a transfer by its ID
pub fn cancel_transfer(transfer_id: &str) -> bool {
    let tokens = CANCELLATION_TOKENS.lock().unwrap();
    if let Some(token) = tokens.get(transfer_id) {
        token.store(true, Ordering::SeqCst);
        true
    } else {
        false
    }
}

/// Remove a cancellation token (cleanup after transfer completes)
pub fn remove_cancellation_token(transfer_id: &str) {
    let mut tokens = CANCELLATION_TOKENS.lock().unwrap();
    tokens.remove(transfer_id);
}

/// Check if a transfer has been cancelled
pub fn is_cancelled(token: &Arc<AtomicBool>) -> bool {
    token.load(Ordering::SeqCst)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AudioFileInfo {
    pub name: String,
    pub size: u64,
    pub channels: Option<u32>,
    pub bit_rate: Option<u32>,
    pub sample_rate: Option<u32>,
    pub is_directory: bool,
    pub path: String,
}

/// List files in a directory with audio metadata
pub fn list_directory(path: &str) -> Result<Vec<AudioFileInfo>, String> {
    let dir_path = Path::new(path);

    if !dir_path.exists() {
        return Err(format!("Path does not exist: {}", path));
    }

    if !dir_path.is_dir() {
        return Err(format!("Path is not a directory: {}", path));
    }

    let mut files = Vec::new();

    let entries = fs::read_dir(dir_path).map_err(|e| format!("Failed to read directory: {}", e))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let metadata = entry
            .metadata()
            .map_err(|e| format!("Failed to read metadata: {}", e))?;

        let file_path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();

        // Skip hidden files (starting with .)
        if file_name.starts_with('.') {
            continue;
        }

        let is_directory = metadata.is_dir();
        // Audio files report their Octatrack PCM data size (like flex RAM), not the on-disk
        // size; non-audio files and unparsable headers fall back to the filesystem size.
        let size = if is_directory {
            0
        } else if is_audio_file(&file_name) {
            crate::project_reader::ot_pcm_data_size(&file_path).unwrap_or(metadata.len())
        } else {
            metadata.len()
        };

        // Extract audio metadata if it's an audio file
        let (channels, bit_rate, sample_rate) = if !is_directory && is_audio_file(&file_name) {
            extract_audio_metadata(&file_path)
        } else {
            (None, None, None)
        };

        files.push(AudioFileInfo {
            name: file_name,
            size,
            channels,
            bit_rate,
            sample_rate,
            is_directory,
            path: file_path.to_string_lossy().to_string(),
        });
    }

    // Sort: directories first, then by name
    files.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(files)
}

/// Metadata for an explicit list of audio files - feeds the Format/Bit/kHz/Size
/// columns of the pool-fix modals, whose files are scattered across subfolders.
pub fn files_info(paths: &[String]) -> Vec<AudioFileInfo> {
    paths
        .iter()
        .map(|p| {
            let path = Path::new(p);
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| p.clone());
            let disk_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
            // A 0-frame PCM size means the header was odd - show the on-disk size instead
            let size = crate::project_reader::ot_pcm_data_size(path)
                .filter(|s| *s > 0)
                .unwrap_or(disk_size);
            let (channels, bit_rate, sample_rate) = extract_audio_metadata(&path.to_path_buf());
            AudioFileInfo {
                name,
                size,
                channels,
                bit_rate,
                sample_rate,
                is_directory: false,
                path: p.clone(),
            }
        })
        .collect()
}

/// List every file/directory under `path` (recursively) with audio metadata, flattened.
/// Used by the Audio Pool panes so the search bar can match across subfolders.
/// ponytail: extracts metadata for every audio file in the subtree — fine for typical
/// pools (only runs while a search is active); switch to a lazy/streamed walk if it lags.
pub fn list_directory_recursive(path: &str) -> Result<Vec<AudioFileInfo>, String> {
    let mut out = Vec::new();
    list_directory_recursive_inner(path, &mut out)?;
    Ok(out)
}

fn list_directory_recursive_inner(path: &str, out: &mut Vec<AudioFileInfo>) -> Result<(), String> {
    for entry in list_directory(path)? {
        let is_dir = entry.is_directory;
        let child = entry.path.clone();
        out.push(entry);
        if is_dir {
            list_directory_recursive_inner(&child, out)?;
        }
    }
    Ok(())
}

/// Recursively collect audio file paths under a directory (no metadata extraction — fast).
pub fn collect_audio_files_recursive(path: &str) -> Result<Vec<String>, String> {
    let dir = Path::new(path);
    if !dir.is_dir() {
        return Err(format!("Path is not a directory: {}", path));
    }
    let mut out = Vec::new();
    collect_audio_files_inner(dir, &mut out)?;
    out.sort();
    Ok(out)
}

/// Expand a mixed list of file/directory paths into a flat list of audio files.
/// Directories are walked recursively; plain files are kept only if they are audio files.
/// Used when files/folders are dropped from the OS or dragged from the Audio Pool pane.
pub fn expand_audio_paths(paths: &[String]) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for p in paths {
        let path = Path::new(p);
        if path.is_dir() {
            collect_audio_files_inner(path, &mut out)?;
        } else if path.is_file() {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            if is_audio_file(&name) {
                out.push(p.clone());
            }
        }
    }
    out.sort();
    out.dedup();
    Ok(out)
}

fn collect_audio_files_inner(dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("Failed to read directory: {}", e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if p.is_dir() {
            collect_audio_files_inner(&p, out)?;
        } else if is_audio_file(&name) {
            out.push(p.to_string_lossy().to_string());
        }
    }
    Ok(())
}

/// Check if a file is an audio file based on extension
pub(crate) fn is_audio_file(filename: &str) -> bool {
    let lower = filename.to_lowercase();
    lower.ends_with(".wav")
        || lower.ends_with(".aif")
        || lower.ends_with(".aiff")
        || lower.ends_with(".aifc")
        || lower.ends_with(".mp3")
        || lower.ends_with(".flac")
        || lower.ends_with(".ogg")
        || lower.ends_with(".m4a")
}

/// Extract audio metadata from a file
fn extract_audio_metadata(path: &PathBuf) -> (Option<u32>, Option<u32>, Option<u32>) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());

    match ext.as_deref() {
        Some("wav") => extract_wav_metadata(path),
        Some("aif") | Some("aiff") | Some("aifc") => extract_aiff_metadata(path),
        Some("mp3") | Some("flac") | Some("ogg") | Some("m4a") => extract_symphonia_metadata(path),
        _ => (None, None, None),
    }
}

/// Extract metadata from WAV files
fn extract_wav_metadata(path: &Path) -> (Option<u32>, Option<u32>, Option<u32>) {
    match crate::project_reader::wav_spec(path) {
        Some((spec, _)) => {
            let channels = Some(spec.channels as u32);
            let sample_rate = Some(spec.sample_rate);
            let bit_rate = Some(spec.bits_per_sample as u32);
            (channels, bit_rate, sample_rate)
        }
        None => (None, None, None),
    }
}

/// Extract metadata from AIFF files
fn extract_aiff_metadata(path: &PathBuf) -> (Option<u32>, Option<u32>, Option<u32>) {
    if let Ok(file) = fs::File::open(path) {
        let mut stream = std::io::BufReader::new(file);
        if let Ok(reader) = aifc::AifcReader::new(&mut stream) {
            let info = reader.info();
            let channels = Some(info.channels as u32);
            let sample_rate = Some(info.sample_rate as u32);
            // Use comm_sample_size which contains the actual bits per sample
            let bit_depth = if info.comm_sample_size > 0 {
                Some(info.comm_sample_size as u32)
            } else {
                None
            };
            return (channels, bit_depth, sample_rate);
        }
    }
    (None, None, None)
}

/// Extract metadata from MP3, FLAC, OGG, M4A files using symphonia
fn extract_symphonia_metadata(path: &PathBuf) -> (Option<u32>, Option<u32>, Option<u32>) {
    let file = match fs::File::open(path) {
        Ok(f) => f,
        Err(_) => return (None, None, None),
    };

    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let format_opts = FormatOptions::default();
    let metadata_opts = MetadataOptions::default();

    let probed =
        match symphonia::default::get_probe().format(&hint, mss, &format_opts, &metadata_opts) {
            Ok(p) => p,
            Err(_) => return (None, None, None),
        };

    let mut format = probed.format;

    // Find the first audio track
    let track = match format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
    {
        Some(t) => t.clone(),
        None => return (None, None, None),
    };

    let codec_params = &track.codec_params;

    let channels = codec_params.channels.map(|c| c.count() as u32);
    let sample_rate = codec_params.sample_rate;

    // For formats like FLAC, bits_per_sample is available directly
    // For lossy formats like MP3/OGG/M4A, we need to decode a frame to get the output bit depth
    let bit_depth = if let Some(bps) = codec_params.bits_per_sample {
        Some(bps)
    } else {
        // Try to decode a frame to determine the output sample format
        let decoder_opts = DecoderOptions::default();
        if let Ok(mut decoder) = symphonia::default::get_codecs().make(codec_params, &decoder_opts)
        {
            // Try to decode the first packet to get sample format
            let mut detected_bits: Option<u32> = None;
            while let Ok(packet) = format.next_packet() {
                if packet.track_id() == track.id {
                    if let Ok(decoded) = decoder.decode(&packet) {
                        detected_bits = match decoded {
                            AudioBufferRef::U8(_) => Some(8),
                            AudioBufferRef::S16(_) => Some(16),
                            AudioBufferRef::S24(_) => Some(24),
                            AudioBufferRef::S32(_) => Some(32),
                            AudioBufferRef::F32(_) => Some(32),
                            AudioBufferRef::F64(_) => Some(64),
                            _ => None,
                        };
                        break;
                    }
                }
            }
            detected_bits
        } else {
            None
        }
    };

    (channels, bit_depth, sample_rate)
}

/// Target sample rate for Octatrack compatibility
const OCTATRACK_SAMPLE_RATE: u32 = 44100;

/// Check if audio file needs conversion for Octatrack compatibility
fn needs_conversion(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());

    match ext.as_deref() {
        // WAV and AIFF are potentially compatible, but may need sample rate/bit depth conversion
        Some("wav") => {
            if let Some((spec, _)) = crate::project_reader::wav_spec(path) {
                spec.sample_rate != OCTATRACK_SAMPLE_RATE
                    || !crate::project_reader::wav_depth_is_playable(&spec)
                    || spec.channels > 2
            } else {
                true // Can't read, try to convert anyway
            }
        }
        Some("aif") | Some("aiff") | Some("aifc") => {
            if let Ok(file) = fs::File::open(path) {
                let mut stream = BufReader::new(file);
                if let Ok(reader) = aifc::AifcReader::new(&mut stream) {
                    let info = reader.info();
                    let bit_depth = match info.sample_format {
                        aifc::SampleFormat::I16 | aifc::SampleFormat::I16LE => 16,
                        aifc::SampleFormat::I24 => 24,
                        aifc::SampleFormat::I32 => 32,
                        _ => 0,
                    };
                    // Needs conversion if sample rate isn't 44.1kHz, bit depth is not 16/24, or
                    // there are more than two channels
                    (info.sample_rate as u32) != OCTATRACK_SAMPLE_RATE
                        || !(16..=24).contains(&bit_depth)
                        || info.channels > 2
                } else {
                    true
                }
            } else {
                true
            }
        }
        // All other formats definitely need conversion
        Some("mp3") | Some("flac") | Some("ogg") | Some("m4a") | Some("aac") => true,
        _ => false, // Not an audio file we handle
    }
}

/// Convert an audio file to Octatrack-compatible WAV format with progress reporting
/// Progress is dynamically computed based on required steps:
/// - If resampling needed: decoding (0-50%), resampling (50-80%), writing (80-100%)
/// - If no resampling: decoding (0-60%), writing (60-100%)
fn convert_to_octatrack_format_with_progress<F>(
    source_path: &Path,
    dest_path: &Path,
    progress_callback: &F,
    cancel_token: &Option<Arc<AtomicBool>>,
) -> Result<(), String>
where
    F: Fn(&str, f32),
{
    // Helper to check cancellation
    let check_cancelled = || -> Result<(), String> {
        if let Some(ref token) = cancel_token {
            if is_cancelled(token) {
                return Err("Transfer cancelled".to_string());
            }
        }
        Ok(())
    };

    check_cancelled()?;
    // Open the source file
    let file =
        fs::File::open(source_path).map_err(|e| format!("Failed to open source file: {}", e))?;

    // Get file size for progress estimation
    let file_size = file.metadata().map(|m| m.len()).unwrap_or(0);

    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    // Create a hint to help the format probe
    let mut hint = Hint::new();
    if let Some(ext) = source_path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    progress_callback("decoding", 0.01);

    // Probe the format
    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|_| "Unsupported or unrecognized audio format".to_string())?;

    let mut format = probed.format;

    // Find the first audio track
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| "No audio track found".to_string())?;

    let track_id = track.id;
    let codec_params = track.codec_params.clone();

    let source_sample_rate = codec_params
        .sample_rate
        .ok_or_else(|| "Could not determine sample rate".to_string())?;
    let channels = codec_params
        .channels
        .ok_or_else(|| "Could not determine channel count".to_string())?
        .count();

    // Determine source bit depth (default to 16 if unknown)
    let source_bits = codec_params.bits_per_sample.unwrap_or(16);

    // Determine target bit depth
    let target_bits: u16 = if source_bits < 16 {
        16
    } else if source_bits > 24 {
        24
    } else {
        source_bits as u16
    };

    // Determine if resampling is needed to compute progress ranges dynamically
    let needs_resampling = source_sample_rate != OCTATRACK_SAMPLE_RATE;

    // Dynamic progress ranges based on required steps
    // Weights approximate relative processing time for each step
    let (decode_weight, resample_weight, write_weight) = if needs_resampling {
        // Decoding: ~10%, Resampling: ~80%, Writing: ~10% (resampling is by far the slowest)
        (0.10, 0.80, 0.10)
    } else {
        // Decoding: ~60%, Writing: ~40% (no resampling)
        (0.60, 0.0, 0.40)
    };

    let decode_end = decode_weight;
    let resample_end = decode_end + resample_weight;
    // write_end is always 1.0

    // Create decoder
    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| format!("Failed to create decoder: {}", e))?;

    // Collect all samples
    let mut all_samples: Vec<Vec<f32>> = vec![Vec::new(); channels];
    let mut bytes_read: u64 = 0;

    loop {
        // Check for cancellation periodically during decoding
        check_cancelled()?;

        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(symphonia::core::errors::Error::IoError(ref e))
                if e.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break
            }
            Err(e) => return Err(format!("Error reading packet: {}", e)),
        };

        if packet.track_id() != track_id {
            continue;
        }

        // Update progress based on bytes read (decoding is 0 to decode_end)
        bytes_read += packet.data.len() as u64;
        if file_size > 0 {
            let decode_progress = (bytes_read as f32 / file_size as f32).min(1.0) * decode_end;
            progress_callback("decoding", decode_progress);
        }

        let decoded = decoder
            .decode(&packet)
            .map_err(|e| format!("Decode error: {}", e))?;

        // Convert to f32 samples per channel
        match decoded {
            AudioBufferRef::F32(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(buf.chan(ch).iter().cloned());
                }
            }
            AudioBufferRef::S32(buf) => {
                for ch in 0..channels {
                    all_samples[ch]
                        .extend(buf.chan(ch).iter().map(|&s| s as f32 / i32::MAX as f32));
                }
            }
            AudioBufferRef::S16(buf) => {
                for ch in 0..channels {
                    all_samples[ch]
                        .extend(buf.chan(ch).iter().map(|&s| s as f32 / i16::MAX as f32));
                }
            }
            AudioBufferRef::U8(buf) => {
                for ch in 0..channels {
                    all_samples[ch]
                        .extend(buf.chan(ch).iter().map(|&s| (s as f32 - 128.0) / 128.0));
                }
            }
            AudioBufferRef::S24(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(buf.chan(ch).iter().map(|s| s.0 as f32 / 8388607.0));
                }
            }
            AudioBufferRef::F64(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(buf.chan(ch).iter().map(|&s| s as f32));
                }
            }
            AudioBufferRef::U16(buf) => {
                for ch in 0..channels {
                    all_samples[ch]
                        .extend(buf.chan(ch).iter().map(|&s| (s as f32 - 32768.0) / 32768.0));
                }
            }
            AudioBufferRef::U24(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(
                        buf.chan(ch)
                            .iter()
                            .map(|s| (s.0 as f32 - 8388608.0) / 8388608.0),
                    );
                }
            }
            AudioBufferRef::U32(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(
                        buf.chan(ch)
                            .iter()
                            .map(|&s| (s as f32 - 2147483648.0) / 2147483648.0),
                    );
                }
            }
            AudioBufferRef::S8(buf) => {
                for ch in 0..channels {
                    all_samples[ch].extend(buf.chan(ch).iter().map(|&s| s as f32 / i8::MAX as f32));
                }
            }
        }
    }

    // Check if we got any samples
    if all_samples[0].is_empty() {
        return Err("No audio samples decoded".to_string());
    }

    progress_callback("decoding", decode_end);

    // Check cancellation before resampling
    check_cancelled()?;

    let all_samples = fold_to_stereo(all_samples);

    // Resample if necessary
    let resampled: Vec<Vec<f32>> = if needs_resampling {
        progress_callback("resampling", decode_end);
        resample_audio_with_progress(
            &all_samples,
            source_sample_rate,
            OCTATRACK_SAMPLE_RATE,
            cancel_token,
            |p| {
                // Map resampling progress (0-1) to overall progress (decode_end to resample_end)
                progress_callback("resampling", decode_end + p * resample_weight);
            },
        )?
    } else {
        all_samples
    };

    // Check cancellation before writing
    check_cancelled()?;

    // Write to WAV file (resample_end to 1.0)
    progress_callback("writing", resample_end);
    write_wav_file_with_progress(
        dest_path,
        &resampled,
        OCTATRACK_SAMPLE_RATE,
        target_bits,
        cancel_token,
        |p| {
            // Map writing progress (0-1) to overall progress (resample_end to 1.0)
            progress_callback("writing", resample_end + p * write_weight);
        },
    )?;
    progress_callback("complete", 1.0);

    Ok(())
}

/// Fold more than two channels to stereo, the most the Octatrack plays: channels 1, 3, 5... go
/// left, 2, 4, 6... right, and a last one without a partner goes to both.
// ponytail: plain average, fine for multitrack recorders; a surround file wants its speaker layout
fn fold_to_stereo(channels: Vec<Vec<f32>>) -> Vec<Vec<f32>> {
    let n = channels.len();
    if n <= 2 {
        return channels;
    }
    let side = |first: usize| -> Vec<f32> {
        let alone = (first == 1 && n % 2 == 1).then_some(n - 1);
        let from: Vec<usize> = (first..n).step_by(2).chain(alone).collect();
        (0..channels[0].len())
            .map(|i| from.iter().map(|&c| channels[c][i]).sum::<f32>() / from.len() as f32)
            .collect()
    };
    vec![side(0), side(1)]
}

/// Resample audio with progress reporting and cancellation support
fn resample_audio_with_progress<F>(
    samples: &[Vec<f32>],
    source_rate: u32,
    target_rate: u32,
    cancel_token: &Option<Arc<AtomicBool>>,
    progress_callback: F,
) -> Result<Vec<Vec<f32>>, String>
where
    F: Fn(f32),
{
    let channels = samples.len();
    let total_samples = samples[0].len();

    if total_samples == 0 {
        return Ok(vec![Vec::new(); channels]);
    }

    // Use a reasonable chunk size for processing
    let chunk_size = 1024;

    // Configure the resampler
    let params = SincInterpolationParameters {
        sinc_len: 256,
        f_cutoff: 0.95,
        interpolation: SincInterpolationType::Linear,
        oversampling_factor: 256,
        window: WindowFunction::BlackmanHarris2,
    };

    let mut resampler = SincFixedIn::<f32>::new(
        target_rate as f64 / source_rate as f64,
        2.0, // max relative ratio (for slight variations)
        params,
        chunk_size,
        channels,
    )
    .map_err(|e| format!("Failed to create resampler: {}", e))?;

    // Output buffers
    let mut output: Vec<Vec<f32>> = vec![Vec::new(); channels];

    // As long as the source, so that a loop keeps its tempo
    let frames = (total_samples as u64 * target_rate as u64).div_ceil(source_rate as u64) as usize;

    // Process in chunks. The resampler gives the end of the sound late: past the source it is
    // fed silence until that end is out
    let mut pos = 0;
    while output[0].len() < frames {
        // Check for cancellation periodically during resampling
        if let Some(ref token) = cancel_token {
            if is_cancelled(token) {
                return Err("Transfer cancelled".to_string());
            }
        }

        let end = (pos + chunk_size).min(total_samples);
        let actual_chunk_size = end - pos;

        // Report progress
        let progress = pos as f32 / total_samples as f32;
        progress_callback(progress);

        // Prepare chunk (pad with zeros if needed for the last chunk)
        let mut chunk: Vec<Vec<f32>> = vec![vec![0.0; chunk_size]; channels];
        for ch in 0..channels {
            for i in 0..actual_chunk_size {
                chunk[ch][i] = samples[ch][pos + i];
            }
        }

        // Process chunk - None means all samples are valid
        let resampled = resampler
            .process(&chunk, None)
            .map_err(|e| format!("Resampling failed at position {}: {}", pos, e))?;

        // Append to output
        for ch in 0..channels {
            output[ch].extend(&resampled[ch]);
        }

        pos = end;
    }

    for channel in output.iter_mut() {
        channel.truncate(frames);
    }

    progress_callback(1.0);
    Ok(output)
}

/// Write samples to a WAV file with progress reporting and cancellation support
fn write_wav_file_with_progress<F>(
    path: &Path,
    samples: &[Vec<f32>],
    sample_rate: u32,
    bits_per_sample: u16,
    cancel_token: &Option<Arc<AtomicBool>>,
    progress_callback: F,
) -> Result<(), String>
where
    F: Fn(f32),
{
    let channels = samples.len() as u16;

    let spec = hound::WavSpec {
        channels,
        sample_rate,
        bits_per_sample,
        sample_format: hound::SampleFormat::Int,
    };

    let mut writer = hound::WavWriter::create(path, spec)
        .map_err(|e| format!("Failed to create WAV file: {}", e))?;

    let num_samples = samples[0].len();

    // Report progress every N samples to avoid excessive callbacks
    let progress_interval = (num_samples / 100).max(1000);
    let mut last_progress_report = 0;

    // Interleave samples and write
    for i in 0..num_samples {
        // Check for cancellation periodically during writing
        if i - last_progress_report >= progress_interval {
            // Check cancellation
            if let Some(ref token) = cancel_token {
                if is_cancelled(token) {
                    // Drop writer to release file handle before returning error
                    drop(writer);
                    return Err("Transfer cancelled".to_string());
                }
            }

            let progress = i as f32 / num_samples as f32;
            progress_callback(progress);
            last_progress_report = i;
        }

        for ch in 0..channels as usize {
            let sample = samples[ch].get(i).copied().unwrap_or(0.0);
            // Clamp to prevent overflow
            let clamped = sample.clamp(-1.0, 1.0);

            match bits_per_sample {
                16 => {
                    let s = (clamped * i16::MAX as f32) as i16;
                    writer
                        .write_sample(s)
                        .map_err(|e| format!("Write error: {}", e))?;
                }
                24 => {
                    let s = (clamped * 8388607.0) as i32;
                    writer
                        .write_sample(s)
                        .map_err(|e| format!("Write error: {}", e))?;
                }
                _ => {
                    let s = (clamped * i16::MAX as f32) as i16;
                    writer
                        .write_sample(s)
                        .map_err(|e| format!("Write error: {}", e))?;
                }
            }
        }
    }

    writer
        .finalize()
        .map_err(|e| format!("Failed to finalize WAV: {}", e))?;
    progress_callback(1.0);

    Ok(())
}

/// Outcome of fixing one pool file (serialized to the frontend).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PoolFixOutcome {
    pub old_path: String,
    pub new_path: Option<String>, // None when conversion failed
    pub error: Option<String>,
}

/// Convert a pool file to Octatrack-compatible WAV in place: same directory, same
/// stem, `.wav` extension. The original file is deleted once conversion succeeds.
/// A source that is already a .wav keeps its exact name (converted via a temp file);
/// otherwise a numbered suffix avoids clobbering an existing sibling .wav.
/// Returns the absolute path of the converted file.
pub fn convert_pool_file_in_place<F>(
    source: &Path,
    progress_callback: F,
    cancel_token: Option<Arc<AtomicBool>>,
) -> Result<PathBuf, String>
where
    F: Fn(&str, f32),
{
    let dir = source
        .parent()
        .ok_or_else(|| "Cannot determine parent directory".to_string())?;
    let stem = source
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .ok_or_else(|| "Cannot determine file name".to_string())?;
    let is_wav = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("wav"))
        .unwrap_or(false);
    // Read before the file is replaced: its .ot is rescaled from this rate afterwards
    let from_rate = crate::project_reader::audio_frames_and_rate(source).map(|(_, r)| r);
    let follow_ot = |converted: &Path| {
        if let Some(rate) = from_rate {
            if let Err(e) = crate::ot_sidecar::follow_conversion(source, converted, rate) {
                eprintln!("[WARN] .ot of {} not rescaled: {}", source.display(), e);
            }
        }
    };

    if is_wav {
        // Same name after conversion: write to a temp sibling, then swap it in
        let tmp = dir.join(format!("{}.otm-convert.tmp", stem));
        let result = convert_to_octatrack_format_with_progress(
            source,
            &tmp,
            &progress_callback,
            &cancel_token,
        );
        if let Err(e) = result {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
        fs::rename(&tmp, source).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to replace original file: {}", e)
        })?;
        follow_ot(source);
        Ok(source.to_path_buf())
    } else {
        let mut dest = dir.join(format!("{}.wav", stem));
        let mut n = 1;
        while dest.exists() {
            dest = dir.join(format!("{}-{}.wav", stem, n));
            n += 1;
        }
        convert_to_octatrack_format_with_progress(source, &dest, &progress_callback, &cancel_token)
            .inspect_err(|_| {
                let _ = fs::remove_file(&dest);
            })?;
        fs::remove_file(source)
            .map_err(|e| format!("Converted, but failed to delete original: {}", e))?;
        follow_ot(&dest);
        Ok(dest)
    }
}

/// Copy and convert audio file to Octatrack-compatible format if needed
fn copy_and_convert_audio(
    source_path: &Path,
    dest_dir: &Path,
    overwrite: bool,
) -> Result<PathBuf, String> {
    copy_and_convert_audio_with_progress(source_path, dest_dir, overwrite, |_, _| {}, None)
}

/// Copy and convert audio file with progress reporting and optional cancellation
fn copy_and_convert_audio_with_progress<F>(
    source_path: &Path,
    dest_dir: &Path,
    overwrite: bool,
    progress_callback: F,
    cancel_token: Option<Arc<AtomicBool>>,
) -> Result<PathBuf, String>
where
    F: Fn(&str, f32),
{
    // Helper to check cancellation
    let check_cancelled = || -> Result<(), String> {
        if let Some(ref token) = cancel_token {
            if is_cancelled(token) {
                return Err("Transfer cancelled".to_string());
            }
        }
        Ok(())
    };

    check_cancelled()?;

    let file_name = source_path
        .file_name()
        .ok_or_else(|| format!("Invalid file name: {}", source_path.display()))?;

    let file_name_str = file_name.to_string_lossy();

    // Determine if this is an audio file that needs processing
    let is_audio = is_audio_file(&file_name_str);

    if !is_audio {
        // Not an audio file, just copy it directly
        check_cancelled()?;
        progress_callback("copying", 0.0);
        let dest_file = dest_dir.join(file_name);
        if dest_file.exists() && !overwrite {
            return Err(format!(
                "File already exists: {}",
                dest_file.to_string_lossy()
            ));
        }
        if dest_file.exists() && overwrite {
            fs::remove_file(&dest_file)
                .map_err(|e| format!("Failed to remove existing file: {}", e))?;
        }
        check_cancelled()?;
        fs::copy(source_path, &dest_file).map_err(|e| format!("Failed to copy file: {}", e))?;
        progress_callback("complete", 1.0);
        return Ok(dest_file);
    }

    // Determine destination file name (always .wav for converted files)
    let needs_conv = needs_conversion(source_path);
    let dest_file_name = if needs_conv {
        // Change extension to .wav for converted files
        let stem = source_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("audio");
        format!("{}.wav", stem)
    } else {
        file_name_str.to_string()
    };

    let dest_file = dest_dir.join(&dest_file_name);

    // Check if destination exists
    if dest_file.exists() && !overwrite {
        return Err(format!(
            "File already exists: {}",
            dest_file.to_string_lossy()
        ));
    }

    // Remove existing file if overwriting
    if dest_file.exists() && overwrite {
        fs::remove_file(&dest_file)
            .map_err(|e| format!("Failed to remove existing file: {}", e))?;
    }

    check_cancelled()?;

    // Convert or copy based on needs_conversion
    if needs_conv {
        progress_callback("converting", 0.0);
        let result = convert_to_octatrack_format_with_progress(
            source_path,
            &dest_file,
            &progress_callback,
            &cancel_token,
        );

        // If cancelled or errored, clean up partial file
        if result.is_err() {
            if dest_file.exists() {
                let _ = fs::remove_file(&dest_file);
            }
        }
        result?;
    } else {
        // File is already compatible, just copy
        progress_callback("copying", 0.0);
        check_cancelled()?;
        fs::copy(source_path, &dest_file).map_err(|e| format!("Failed to copy file: {}", e))?;
        progress_callback("complete", 1.0);
    }

    Ok(dest_file)
}

/// Public function to copy a single file with progress callback and optional cancellation token
pub fn copy_single_file_with_progress<F>(
    source_path: &str,
    destination_dir: &str,
    overwrite: bool,
    progress_callback: F,
    cancel_token: Option<Arc<AtomicBool>>,
) -> Result<String, String>
where
    F: Fn(&str, f32) + Send + 'static,
{
    let source = Path::new(source_path);
    let dest_dir = Path::new(destination_dir);

    if !source.exists() {
        return Err(format!("Source file does not exist: {}", source_path));
    }

    if !dest_dir.exists() {
        return Err(format!(
            "Destination directory does not exist: {}",
            destination_dir
        ));
    }

    if source.is_dir() {
        // ponytail: recursively import a dropped folder, converting audio and copying
        // non-audio as-is. It merges into a same-named folder and overwrites colliding
        // files (no per-file conflict modal for directory drops); coarse copying/complete
        // progress only. Add per-file progress/conflicts here if users ask for it.
        let dir_name = source
            .file_name()
            .ok_or_else(|| format!("Invalid directory name: {}", source_path))?;
        let dst = dest_dir.join(dir_name);
        progress_callback("copying", 0.0);
        copy_dir_recursive_with_conversion(source, &dst)?;
        progress_callback("complete", 1.0);
        return Ok(dst.to_string_lossy().to_string());
    }

    let result = copy_and_convert_audio_with_progress(
        source,
        dest_dir,
        overwrite,
        progress_callback,
        cancel_token,
    )?;
    Ok(result.to_string_lossy().to_string())
}

/// Navigate to parent directory
pub fn get_parent_directory(path: &str) -> Result<String, String> {
    let current_path = Path::new(path);

    if let Some(parent) = current_path.parent() {
        Ok(parent.to_string_lossy().to_string())
    } else {
        Err("Already at root directory".to_string())
    }
}

/// Create a new directory
pub fn create_directory(path: &str, name: &str) -> Result<String, String> {
    let parent = Path::new(path);
    let new_dir = parent.join(name);

    if new_dir.exists() {
        return Err(format!("Directory already exists: {}", name));
    }

    fs::create_dir(&new_dir).map_err(|e| format!("Failed to create directory: {}", e))?;

    Ok(new_dir.to_string_lossy().to_string())
}

/// Recursively copy a directory with audio conversion for Octatrack compatibility
fn copy_dir_recursive_with_conversion(src: &Path, dst: &Path) -> Result<(), String> {
    if !dst.exists() {
        fs::create_dir(dst)
            .map_err(|e| format!("Failed to create directory {}: {}", dst.display(), e))?;
    }

    for entry in fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory {}: {}", src.display(), e))?
    {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let src_path = entry.path();

        if src_path.is_dir() {
            let dst_path = dst.join(entry.file_name());
            copy_dir_recursive_with_conversion(&src_path, &dst_path)?;
        } else if src_path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("ot"))
        {
            // A .ot goes with its audio below, rescaled if the audio is resampled; copied as it
            // is it would point at the wrong frames. One with no audio is left out.
            continue;
        } else {
            // Use audio conversion for files (overwrite = true since we already handled removal at top level)
            let copied = copy_and_convert_audio(&src_path, dst, true)?;
            if is_audio_file(&entry.file_name().to_string_lossy()) {
                if let Err(e) = crate::ot_sidecar::carry(&src_path, &copied) {
                    eprintln!(
                        "[WARN] .ot of {} not brought along: {}",
                        src_path.display(),
                        e
                    );
                }
            }
        }
    }

    Ok(())
}

/// Copy files from source to destination with optional overwrite
/// Audio files are automatically converted to Octatrack-compatible format
pub fn copy_files_with_overwrite(
    source_paths: Vec<String>,
    destination_dir: &str,
    overwrite: bool,
) -> Result<Vec<String>, String> {
    let dest_path = Path::new(destination_dir);

    if !dest_path.exists() {
        return Err(format!(
            "Destination directory does not exist: {}",
            destination_dir
        ));
    }

    if !dest_path.is_dir() {
        return Err(format!(
            "Destination is not a directory: {}",
            destination_dir
        ));
    }

    let mut copied_files = Vec::new();

    for source in source_paths.iter() {
        let source_path = Path::new(&source);

        if !source_path.exists() {
            return Err(format!("Source file does not exist: {}", source));
        }

        // Handle directory vs file copy
        if source_path.is_dir() {
            let file_name = source_path
                .file_name()
                .ok_or_else(|| format!("Invalid file name: {}", source))?;
            let dest_file = dest_path.join(file_name);

            // Check if destination directory already exists
            if dest_file.exists() && !overwrite {
                return Err(format!(
                    "Directory already exists: {}",
                    dest_file.to_string_lossy()
                ));
            }

            // If overwriting, remove existing directory first
            if dest_file.exists() && overwrite {
                fs::remove_dir_all(&dest_file)
                    .map_err(|e| format!("Failed to remove existing directory: {}", e))?;
            }

            copy_dir_recursive_with_conversion(source_path, &dest_file)?;
            copied_files.push(dest_file.to_string_lossy().to_string());
        } else {
            // Use audio conversion for files
            let result_path = copy_and_convert_audio(source_path, dest_path, overwrite)?;
            copied_files.push(result_path.to_string_lossy().to_string());
        }
    }

    Ok(copied_files)
}

/// Compute the destination filename for a source file (accounting for audio conversion).
/// Mirrors the logic in `copy_and_convert_audio_with_progress`.
fn dest_filename_for(source_path: &Path) -> String {
    let file_name = source_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();

    if !is_audio_file(&file_name) {
        return file_name;
    }

    if needs_conversion(source_path) {
        let stem = source_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("audio");
        format!("{}.wav", stem)
    } else {
        file_name
    }
}

/// Copy source files to destination directory, skipping files that already exist there.
/// Returns destination paths (existing or newly copied) for all sources.
pub fn copy_audio_files_or_use_existing(
    source_paths: Vec<String>,
    destination_dir: &str,
) -> Result<Vec<String>, String> {
    let dest_path = Path::new(destination_dir);

    if !dest_path.exists() {
        return Err(format!(
            "Destination directory does not exist: {}",
            destination_dir
        ));
    }

    if !dest_path.is_dir() {
        return Err(format!(
            "Destination is not a directory: {}",
            destination_dir
        ));
    }

    let mut result_paths = Vec::new();

    for source_str in source_paths.iter() {
        let source = Path::new(source_str);
        if !source.exists() {
            return Err(format!("Source file does not exist: {}", source_str));
        }

        let dest_name = dest_filename_for(source);
        let dest_file = dest_path.join(&dest_name);

        if dest_file.exists() {
            // File already present — use it without copying
            result_paths.push(dest_file.to_string_lossy().to_string());
        } else {
            // Copy (or convert) the file to the destination
            let copied = copy_and_convert_audio(source, dest_path, false)?;
            result_paths.push(copied.to_string_lossy().to_string());
        }
    }

    Ok(result_paths)
}

/// Move files from source to destination
pub fn move_files(source_paths: Vec<String>, destination_dir: &str) -> Result<Vec<String>, String> {
    let dest_path = Path::new(destination_dir);

    if !dest_path.exists() {
        return Err(format!(
            "Destination directory does not exist: {}",
            destination_dir
        ));
    }

    if !dest_path.is_dir() {
        return Err(format!(
            "Destination is not a directory: {}",
            destination_dir
        ));
    }

    let mut moved_files = Vec::new();

    for source in source_paths {
        let source_path = Path::new(&source);

        if !source_path.exists() {
            return Err(format!("Source file does not exist: {}", source));
        }

        let file_name = source_path
            .file_name()
            .ok_or_else(|| format!("Invalid file name: {}", source))?;

        let dest_file = dest_path.join(file_name);

        // Check if destination file already exists
        if dest_file.exists() {
            return Err(format!(
                "File already exists: {}",
                dest_file.to_string_lossy()
            ));
        }

        fs::rename(source_path, &dest_file).map_err(|e| format!("Failed to move file: {}", e))?;

        moved_files.push(dest_file.to_string_lossy().to_string());
    }

    Ok(moved_files)
}

/// Delete files
pub fn delete_files(file_paths: Vec<String>) -> Result<usize, String> {
    let mut deleted_count = 0;

    for path in file_paths {
        let file_path = Path::new(&path);

        if !file_path.exists() {
            return Err(format!("File does not exist: {}", path));
        }

        if file_path.is_dir() {
            fs::remove_dir_all(file_path)
                .map_err(|e| format!("Failed to delete directory: {}", e))?;
        } else {
            // Its .ot goes with it - on its own it describes audio that no longer exists -
            // unless another file of the same name still reads it
            let ot = crate::ot_sidecar::companion(file_path);
            fs::remove_file(file_path).map_err(|e| format!("Failed to delete file: {}", e))?;
            if let Some(ot) = ot.filter(|_| !crate::ot_sidecar::shared(file_path)) {
                let _ = fs::remove_file(ot);
            }
        }

        deleted_count += 1;
    }

    Ok(deleted_count)
}

/// Rename a file or directory
pub fn rename_file(old_path: &str, new_name: &str) -> Result<String, String> {
    let old_path = Path::new(old_path);

    if !old_path.exists() {
        return Err(format!("File does not exist: {}", old_path.display()));
    }

    let parent = old_path
        .parent()
        .ok_or_else(|| "Cannot determine parent directory".to_string())?;

    let new_path = parent.join(new_name);

    if new_path.exists() {
        return Err(format!(
            "A file or folder with the name '{}' already exists",
            new_name
        ));
    }

    fs::rename(old_path, &new_path).map_err(|e| format!("Failed to rename: {}", e))?;
    // The device finds a .ot by its sample's name: renamed alongside, or it would be lost.
    // Copied instead when another file of the old name still reads it. Never fatal: the
    // audio is renamed already, and the caller still has project references to update.
    if new_path.is_file() {
        let moved = !crate::ot_sidecar::shared(old_path);
        if let Err(e) = crate::ot_sidecar::follow(old_path, &new_path, moved) {
            eprintln!("[WARN] .ot of {} not renamed: {}", old_path.display(), e);
        }
    }

    Ok(new_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_collect_audio_files_recursive_walks_subdirs_and_skips_non_audio() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        std::fs::write(root.join("a.wav"), b"x").unwrap();
        std::fs::write(root.join("notes.txt"), b"x").unwrap(); // skipped (not audio)
        let sub = root.join("sub");
        std::fs::create_dir(&sub).unwrap();
        std::fs::write(sub.join("b.aiff"), b"x").unwrap();
        let deep = sub.join("deep");
        std::fs::create_dir(&deep).unwrap();
        std::fs::write(deep.join("c.flac"), b"x").unwrap();

        let found = collect_audio_files_recursive(root.to_str().unwrap()).unwrap();
        assert_eq!(found.len(), 3, "should find audio files at every depth");
        assert!(found.iter().any(|p| p.ends_with("a.wav")));
        assert!(found.iter().any(|p| p.ends_with("b.aiff")));
        assert!(found.iter().any(|p| p.ends_with("c.flac")));
        assert!(!found.iter().any(|p| p.ends_with("notes.txt")));
    }

    #[test]
    fn test_list_directory_recursive_flattens_subdirs_with_entries() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        std::fs::write(root.join("top.wav"), b"x").unwrap();
        let sub = root.join("kit");
        std::fs::create_dir(&sub).unwrap();
        std::fs::write(sub.join("kick.wav"), b"x").unwrap();

        let found = list_directory_recursive(root.to_str().unwrap()).unwrap();
        // top.wav + kit (dir) + kick.wav
        assert_eq!(found.len(), 3);
        assert!(found.iter().any(|f| f.name == "top.wav" && !f.is_directory));
        assert!(found.iter().any(|f| f.name == "kit" && f.is_directory));
        assert!(found
            .iter()
            .any(|f| f.name == "kick.wav" && f.path.ends_with("kit/kick.wav")));
    }

    #[test]
    fn test_collect_audio_files_recursive_skips_hidden_and_errors_on_non_dir() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        std::fs::write(root.join("keep.wav"), b"x").unwrap();
        std::fs::write(root.join(".hidden.wav"), b"x").unwrap(); // hidden file skipped
        let hidden_dir = root.join(".cache");
        std::fs::create_dir(&hidden_dir).unwrap();
        std::fs::write(hidden_dir.join("inside.wav"), b"x").unwrap(); // hidden dir skipped

        let found = collect_audio_files_recursive(root.to_str().unwrap()).unwrap();
        assert_eq!(found.len(), 1, "only the non-hidden audio file is returned");
        assert!(found[0].ends_with("keep.wav"));

        // A path that is a file (not a directory) is an error.
        let file = root.join("keep.wav");
        assert!(collect_audio_files_recursive(file.to_str().unwrap()).is_err());
    }

    #[test]
    fn test_expand_audio_paths_mixes_files_and_dirs() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        std::fs::write(root.join("top.wav"), b"x").unwrap();
        std::fs::write(root.join("ignore.txt"), b"x").unwrap(); // non-audio file dropped → skipped
        let dir = root.join("kit");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("kick.wav"), b"x").unwrap();
        std::fs::write(dir.join("snare.aiff"), b"x").unwrap();

        let inputs = vec![
            root.join("top.wav").to_string_lossy().to_string(),
            root.join("ignore.txt").to_string_lossy().to_string(),
            dir.to_string_lossy().to_string(), // a directory → expanded recursively
        ];
        let out = expand_audio_paths(&inputs).unwrap();
        assert_eq!(
            out.len(),
            3,
            "dir expands to its audio files; non-audio file skipped"
        );
        assert!(out.iter().any(|p| p.ends_with("top.wav")));
        assert!(out.iter().any(|p| p.ends_with("kick.wav")));
        assert!(out.iter().any(|p| p.ends_with("snare.aiff")));
        assert!(!out.iter().any(|p| p.ends_with("ignore.txt")));
    }

    #[test]
    fn test_is_audio_file() {
        assert!(is_audio_file("test.wav"));
        assert!(is_audio_file("test.WAV"));
        assert!(is_audio_file("test.aif"));
        assert!(is_audio_file("test.AIFF"));
        assert!(!is_audio_file("test.txt"));
        assert!(!is_audio_file("test.pdf"));
    }

    #[test]
    fn test_is_audio_file_all_formats() {
        // All supported audio formats
        assert!(is_audio_file("test.wav"));
        assert!(is_audio_file("test.aif"));
        assert!(is_audio_file("test.aiff"));
        // The device lists and plays it (OS 1.40C on octemu)
        assert!(is_audio_file("test.aifc"));
        assert!(is_audio_file("test.mp3"));
        assert!(is_audio_file("test.flac"));
        assert!(is_audio_file("test.ogg"));
        assert!(is_audio_file("test.m4a"));
    }

    #[test]
    fn test_is_audio_file_case_insensitive() {
        assert!(is_audio_file("test.WAV"));
        assert!(is_audio_file("test.Wav"));
        assert!(is_audio_file("test.MP3"));
        assert!(is_audio_file("test.Mp3"));
        assert!(is_audio_file("test.FLAC"));
    }

    // ==================== LIST DIRECTORY TESTS ====================

    #[test]
    fn test_list_directory_success() {
        let temp_dir = TempDir::new().unwrap();

        // Create some test files
        fs::write(temp_dir.path().join("test1.txt"), "content").unwrap();
        fs::write(temp_dir.path().join("test2.txt"), "content").unwrap();
        fs::create_dir(temp_dir.path().join("subdir")).unwrap();

        let result = list_directory(&temp_dir.path().to_string_lossy());
        assert!(result.is_ok(), "Should list directory: {:?}", result);

        let files = result.unwrap();
        assert_eq!(files.len(), 3, "Should find 3 items");
    }

    #[test]
    fn test_list_directory_empty() {
        let temp_dir = TempDir::new().unwrap();

        let result = list_directory(&temp_dir.path().to_string_lossy());
        assert!(result.is_ok());

        let files = result.unwrap();
        assert!(files.is_empty(), "Empty directory should have no files");
    }

    #[test]
    fn test_list_directory_nonexistent() {
        let result = list_directory("/nonexistent/path/12345");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn test_list_directory_not_a_directory() {
        let temp_dir = TempDir::new().unwrap();
        let file_path = temp_dir.path().join("file.txt");
        fs::write(&file_path, "content").unwrap();

        let result = list_directory(&file_path.to_string_lossy());
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("not a directory"));
    }

    #[test]
    fn test_list_directory_skips_hidden_files() {
        let temp_dir = TempDir::new().unwrap();

        fs::write(temp_dir.path().join(".hidden"), "content").unwrap();
        fs::write(temp_dir.path().join("visible.txt"), "content").unwrap();

        let files = list_directory(&temp_dir.path().to_string_lossy()).unwrap();
        assert_eq!(files.len(), 1, "Should skip hidden files");
        assert_eq!(files[0].name, "visible.txt");
    }

    #[test]
    fn test_list_directory_identifies_directories() {
        let temp_dir = TempDir::new().unwrap();

        fs::write(temp_dir.path().join("file.txt"), "content").unwrap();
        fs::create_dir(temp_dir.path().join("subdir")).unwrap();

        let files = list_directory(&temp_dir.path().to_string_lossy()).unwrap();

        let dir_entry = files.iter().find(|f| f.name == "subdir").unwrap();
        assert!(dir_entry.is_directory, "Should identify directory");

        let file_entry = files.iter().find(|f| f.name == "file.txt").unwrap();
        assert!(!file_entry.is_directory, "Should identify file");
    }

    #[test]
    fn test_list_directory_reports_file_size() {
        let temp_dir = TempDir::new().unwrap();

        let content = "Hello, World!";
        fs::write(temp_dir.path().join("file.txt"), content).unwrap();

        let files = list_directory(&temp_dir.path().to_string_lossy()).unwrap();
        let file_entry = files.iter().find(|f| f.name == "file.txt").unwrap();

        assert_eq!(file_entry.size, content.len() as u64);
    }

    // ==================== FILES_INFO TESTS ====================
    // files_info takes an explicit, possibly-scattered path list (unlike
    // list_directory's single-folder scan) - feeds the Format/Bit/kHz/Size
    // columns of the Fix Audio Pool/Project Samples modals.

    #[test]
    fn test_files_info_reports_audio_metadata_for_a_wav_file() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("kick.wav");
        create_test_wav(&wav_path, 44100, 16, 100);

        let infos = super::files_info(&[wav_path.to_string_lossy().to_string()]);
        assert_eq!(infos.len(), 1);
        assert_eq!(infos[0].name, "kick.wav");
        assert_eq!(infos[0].path, wav_path.to_string_lossy());
        assert!(!infos[0].is_directory);
        assert_eq!(infos[0].sample_rate, Some(44100));
        assert_eq!(infos[0].bit_rate, Some(16));
        assert_eq!(infos[0].channels, Some(2));
    }

    #[test]
    fn test_files_info_missing_file_falls_back_gracefully_instead_of_panicking() {
        let temp_dir = TempDir::new().unwrap();
        let missing = temp_dir.path().join("does-not-exist.wav");

        let infos = super::files_info(&[missing.to_string_lossy().to_string()]);
        assert_eq!(infos.len(), 1);
        assert_eq!(infos[0].name, "does-not-exist.wav");
        assert_eq!(infos[0].size, 0, "unreadable metadata falls back to 0");
        assert_eq!(infos[0].sample_rate, None);
        assert_eq!(infos[0].bit_rate, None);
        assert_eq!(infos[0].channels, None);
    }

    #[test]
    fn test_files_info_preserves_input_order_across_mixed_valid_and_missing_paths() {
        // Unlike list_directory (which sorts), files_info must return results
        // in the same order the caller's scattered path list was given.
        let temp_dir = TempDir::new().unwrap();
        let a = temp_dir.path().join("z_first.wav");
        let b = temp_dir.path().join("a_second.wav");
        create_test_wav(&a, 44100, 16, 10);
        create_test_wav(&b, 44100, 16, 10);
        let missing = temp_dir.path().join("missing.wav");

        let infos = super::files_info(&[
            a.to_string_lossy().to_string(),
            missing.to_string_lossy().to_string(),
            b.to_string_lossy().to_string(),
        ]);
        assert_eq!(
            infos.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(),
            vec!["z_first.wav", "missing.wav", "a_second.wav"]
        );
    }

    // ==================== GET PARENT DIRECTORY TESTS ====================

    #[test]
    fn test_get_parent_directory_success() {
        let result = get_parent_directory("/home/user/documents");
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "/home/user");
    }

    #[test]
    fn test_get_parent_directory_nested() {
        let temp_dir = TempDir::new().unwrap();
        let nested = temp_dir.path().join("level1").join("level2");
        fs::create_dir_all(&nested).unwrap();

        let result = get_parent_directory(&nested.to_string_lossy());
        assert!(result.is_ok());

        let parent = result.unwrap();
        assert!(
            parent.ends_with("level1"),
            "Should return parent: {}",
            parent
        );
    }

    #[test]
    fn test_get_parent_directory_at_root() {
        let result = get_parent_directory("/");
        // Root has no parent
        assert!(result.is_err() || result.unwrap().is_empty());
    }

    // ==================== CREATE DIRECTORY TESTS ====================

    #[test]
    fn test_create_directory_success() {
        let temp_dir = TempDir::new().unwrap();

        let result = create_directory(&temp_dir.path().to_string_lossy(), "newdir");
        assert!(result.is_ok(), "Should create directory: {:?}", result);

        let new_path = temp_dir.path().join("newdir");
        assert!(new_path.exists(), "Directory should exist");
        assert!(new_path.is_dir(), "Should be a directory");
    }

    #[test]
    fn test_create_directory_already_exists() {
        let temp_dir = TempDir::new().unwrap();

        // Pre-create the directory
        fs::create_dir(temp_dir.path().join("existing")).unwrap();

        let result = create_directory(&temp_dir.path().to_string_lossy(), "existing");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("already exists"));
    }

    #[test]
    fn test_create_directory_returns_path() {
        let temp_dir = TempDir::new().unwrap();

        let result = create_directory(&temp_dir.path().to_string_lossy(), "mydir").unwrap();
        assert!(
            result.ends_with("mydir"),
            "Should return full path: {}",
            result
        );
    }

    // ==================== COPY FILES TESTS ====================

    #[test]
    fn test_copy_files_success() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Create source file
        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "content").unwrap();

        let result = copy_files_with_overwrite(
            vec![source_file.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
            false,
        );
        assert!(result.is_ok(), "Should copy file: {:?}", result);

        // Verify copied
        assert!(dest_dir.path().join("test.txt").exists());
    }

    #[test]
    fn test_copy_files_multiple() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Create multiple source files
        fs::write(source_dir.path().join("file1.txt"), "content1").unwrap();
        fs::write(source_dir.path().join("file2.txt"), "content2").unwrap();

        let result = copy_files_with_overwrite(
            vec![
                source_dir
                    .path()
                    .join("file1.txt")
                    .to_string_lossy()
                    .to_string(),
                source_dir
                    .path()
                    .join("file2.txt")
                    .to_string_lossy()
                    .to_string(),
            ],
            &dest_dir.path().to_string_lossy(),
            false,
        );
        assert!(result.is_ok());

        let copied = result.unwrap();
        assert_eq!(copied.len(), 2);
    }

    #[test]
    fn test_copy_single_file_with_progress_imports_directory_recursively() {
        let source_root = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Source folder with a nested subfolder and a non-audio file to copy as-is.
        let src_folder = source_root.path().join("kit");
        fs::create_dir(&src_folder).unwrap();
        fs::write(src_folder.join("readme.txt"), "notes").unwrap();
        let nested = src_folder.join("subs");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("note.txt"), "nested").unwrap();

        let result = copy_single_file_with_progress(
            &src_folder.to_string_lossy(),
            &dest_dir.path().to_string_lossy(),
            false,
            |_, _| {},
            None,
        );
        assert!(result.is_ok(), "Should import directory: {:?}", result);

        // Directory tree is recreated under a same-named folder.
        assert!(dest_dir.path().join("kit").join("readme.txt").exists());
        assert!(dest_dir
            .path()
            .join("kit")
            .join("subs")
            .join("note.txt")
            .exists());
    }

    #[test]
    fn test_copy_files_no_overwrite_fails() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Create source and destination with same name
        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "source content").unwrap();
        fs::write(dest_dir.path().join("test.txt"), "dest content").unwrap();

        let result = copy_files_with_overwrite(
            vec![source_file.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
            false,
        );
        assert!(result.is_err(), "Should fail without overwrite");
    }

    #[test]
    fn test_copy_files_with_overwrite() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Create source and destination with same name
        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "new content").unwrap();
        fs::write(dest_dir.path().join("test.txt"), "old content").unwrap();

        let result = copy_files_with_overwrite(
            vec![source_file.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
            true,
        );
        assert!(result.is_ok(), "Should succeed with overwrite");

        // Verify content was overwritten
        let content = fs::read_to_string(dest_dir.path().join("test.txt")).unwrap();
        assert_eq!(content, "new content");
    }

    #[test]
    fn test_copy_files_source_not_exists() {
        let dest_dir = TempDir::new().unwrap();

        let result = copy_files_with_overwrite(
            vec!["/nonexistent/file.txt".to_string()],
            &dest_dir.path().to_string_lossy(),
            false,
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn test_copy_files_dest_not_exists() {
        let source_dir = TempDir::new().unwrap();
        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "content").unwrap();

        let result = copy_files_with_overwrite(
            vec![source_file.to_string_lossy().to_string()],
            "/nonexistent/path",
            false,
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn test_copy_directory() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        // Create a directory with files
        let subdir = source_dir.path().join("subdir");
        fs::create_dir(&subdir).unwrap();
        fs::write(subdir.join("file.txt"), "content").unwrap();

        let result = copy_files_with_overwrite(
            vec![subdir.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
            false,
        );
        assert!(result.is_ok(), "Should copy directory: {:?}", result);

        // Verify structure
        assert!(dest_dir.path().join("subdir").exists());
        assert!(dest_dir.path().join("subdir/file.txt").exists());
    }

    // ==================== MOVE FILES TESTS ====================

    #[test]
    fn test_move_files_success() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "content").unwrap();

        let result = move_files(
            vec![source_file.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
        );
        assert!(result.is_ok(), "Should move file: {:?}", result);

        // Source should not exist, dest should exist
        assert!(!source_file.exists(), "Source should be gone");
        assert!(
            dest_dir.path().join("test.txt").exists(),
            "Dest should exist"
        );
    }

    #[test]
    fn test_move_files_multiple() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        fs::write(source_dir.path().join("file1.txt"), "1").unwrap();
        fs::write(source_dir.path().join("file2.txt"), "2").unwrap();

        let result = move_files(
            vec![
                source_dir
                    .path()
                    .join("file1.txt")
                    .to_string_lossy()
                    .to_string(),
                source_dir
                    .path()
                    .join("file2.txt")
                    .to_string_lossy()
                    .to_string(),
            ],
            &dest_dir.path().to_string_lossy(),
        );
        assert!(result.is_ok());

        let moved = result.unwrap();
        assert_eq!(moved.len(), 2);
    }

    #[test]
    fn test_move_files_dest_exists_fails() {
        let source_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();

        let source_file = source_dir.path().join("test.txt");
        fs::write(&source_file, "source").unwrap();
        fs::write(dest_dir.path().join("test.txt"), "dest").unwrap();

        let result = move_files(
            vec![source_file.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("already exists"));
    }

    #[test]
    fn test_move_files_source_not_exists() {
        let dest_dir = TempDir::new().unwrap();

        let result = move_files(
            vec!["/nonexistent/file.txt".to_string()],
            &dest_dir.path().to_string_lossy(),
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    // ==================== DELETE FILES TESTS ====================

    #[test]
    fn test_delete_files_success() {
        let temp_dir = TempDir::new().unwrap();
        let file_path = temp_dir.path().join("test.txt");
        fs::write(&file_path, "content").unwrap();

        let result = delete_files(vec![file_path.to_string_lossy().to_string()]);
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), 1, "Should delete 1 file");
        assert!(!file_path.exists(), "File should be deleted");
    }

    #[test]
    fn test_delete_files_multiple() {
        let temp_dir = TempDir::new().unwrap();

        let files: Vec<_> = (0..3)
            .map(|i| {
                let path = temp_dir.path().join(format!("file{}.txt", i));
                fs::write(&path, "content").unwrap();
                path.to_string_lossy().to_string()
            })
            .collect();

        let result = delete_files(files);
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), 3, "Should delete 3 files");
    }

    #[test]
    fn test_delete_directory() {
        let temp_dir = TempDir::new().unwrap();
        let subdir = temp_dir.path().join("subdir");
        fs::create_dir(&subdir).unwrap();
        fs::write(subdir.join("file.txt"), "content").unwrap();

        let result = delete_files(vec![subdir.to_string_lossy().to_string()]);
        assert!(result.is_ok());
        assert!(!subdir.exists(), "Directory should be deleted");
    }

    #[test]
    fn test_delete_files_not_exists() {
        let result = delete_files(vec!["/nonexistent/file.txt".to_string()]);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    // ==================== RENAME FILE TESTS ====================

    #[test]
    fn test_rename_file_success() {
        let temp_dir = TempDir::new().unwrap();
        let old_path = temp_dir.path().join("old.txt");
        fs::write(&old_path, "content").unwrap();

        let result = rename_file(&old_path.to_string_lossy(), "new.txt");
        assert!(result.is_ok(), "Should rename file: {:?}", result);

        assert!(!old_path.exists(), "Old path should not exist");
        assert!(
            temp_dir.path().join("new.txt").exists(),
            "New path should exist"
        );
    }

    #[test]
    fn test_rename_file_returns_new_path() {
        let temp_dir = TempDir::new().unwrap();
        let old_path = temp_dir.path().join("old.txt");
        fs::write(&old_path, "content").unwrap();

        let result = rename_file(&old_path.to_string_lossy(), "new.txt").unwrap();
        assert!(
            result.ends_with("new.txt"),
            "Should return new path: {}",
            result
        );
    }

    #[test]
    fn test_rename_directory() {
        let temp_dir = TempDir::new().unwrap();
        let old_dir = temp_dir.path().join("olddir");
        fs::create_dir(&old_dir).unwrap();

        let result = rename_file(&old_dir.to_string_lossy(), "newdir");
        assert!(result.is_ok());

        assert!(!old_dir.exists());
        assert!(temp_dir.path().join("newdir").exists());
    }

    #[test]
    fn test_rename_file_not_exists() {
        let result = rename_file("/nonexistent/file.txt", "new.txt");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn test_rename_file_dest_exists() {
        let temp_dir = TempDir::new().unwrap();

        let old_path = temp_dir.path().join("old.txt");
        fs::write(&old_path, "old").unwrap();
        fs::write(temp_dir.path().join("existing.txt"), "existing").unwrap();

        let result = rename_file(&old_path.to_string_lossy(), "existing.txt");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("already exists"));
    }

    // ==================== CANCELLATION TOKEN TESTS ====================

    #[test]
    fn test_register_cancellation_token() {
        let token = register_cancellation_token("test_transfer_1");
        assert!(
            !is_cancelled(&token),
            "Token should not be cancelled initially"
        );
    }

    #[test]
    fn test_cancel_transfer() {
        let token = register_cancellation_token("test_transfer_2");

        let cancelled = cancel_transfer("test_transfer_2");
        assert!(cancelled, "Should return true for existing token");
        assert!(is_cancelled(&token), "Token should be cancelled");

        // Cleanup
        remove_cancellation_token("test_transfer_2");
    }

    #[test]
    fn test_cancel_nonexistent_transfer() {
        let cancelled = cancel_transfer("nonexistent_transfer");
        assert!(!cancelled, "Should return false for non-existent token");
    }

    #[test]
    fn test_remove_cancellation_token() {
        register_cancellation_token("test_transfer_3");
        remove_cancellation_token("test_transfer_3");

        // After removal, cancel should return false
        let cancelled = cancel_transfer("test_transfer_3");
        assert!(!cancelled, "Token should be removed");
    }

    // =========================================================================
    // needs_conversion tests
    // =========================================================================

    /// Helper to create a test WAV file with specific parameters
    fn create_test_wav(path: &Path, sample_rate: u32, bits_per_sample: u16, num_samples: usize) {
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate,
            bits_per_sample,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(path, spec).unwrap();
        for _ in 0..num_samples {
            match bits_per_sample {
                16 => {
                    writer.write_sample(0i16).unwrap();
                    writer.write_sample(0i16).unwrap();
                }
                24 => {
                    writer.write_sample(0i32).unwrap();
                    writer.write_sample(0i32).unwrap();
                }
                _ => {
                    writer.write_sample(0i16).unwrap();
                    writer.write_sample(0i16).unwrap();
                }
            }
        }
        writer.finalize().unwrap();
    }

    #[test]
    fn renaming_a_sample_renames_its_ot() {
        // The device finds a .ot by the sample's name: left behind, it would be lost
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("kick.wav"), b"audio").unwrap();
        fs::write(dir.path().join("kick.ot"), b"settings").unwrap();
        rename_file(dir.path().join("kick.wav").to_str().unwrap(), "boom.wav").unwrap();
        assert!(!dir.path().join("kick.ot").exists());
        assert_eq!(fs::read(dir.path().join("boom.ot")).unwrap(), b"settings");
    }

    #[test]
    fn deleting_or_renaming_one_of_two_same_named_samples_keeps_their_shared_ot() {
        // kick.wav and kick.aif both read kick.ot; Purge already treats it as shared
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("kick.wav"), b"audio").unwrap();
        fs::write(dir.path().join("kick.aif"), b"audio").unwrap();
        fs::write(dir.path().join("kick.ot"), b"settings").unwrap();
        rename_file(dir.path().join("kick.wav").to_str().unwrap(), "boom.wav").unwrap();
        assert!(
            dir.path().join("kick.ot").exists(),
            "kick.aif still needs it"
        );
        assert!(dir.path().join("boom.ot").exists());
        delete_files(vec![dir
            .path()
            .join("boom.wav")
            .to_string_lossy()
            .to_string()])
        .unwrap();
        fs::write(dir.path().join("kick.wav"), b"audio").unwrap();
        delete_files(vec![dir
            .path()
            .join("kick.wav")
            .to_string_lossy()
            .to_string()])
        .unwrap();
        assert!(
            dir.path().join("kick.ot").exists(),
            "kick.aif still needs it"
        );
    }

    #[test]
    fn deleting_a_sample_deletes_its_ot() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("kick.wav"), b"audio").unwrap();
        fs::write(dir.path().join("kick.ot"), b"settings").unwrap();
        delete_files(vec![dir
            .path()
            .join("kick.wav")
            .to_string_lossy()
            .to_string()])
        .unwrap();
        assert!(!dir.path().join("kick.ot").exists());
    }

    #[test]
    fn a_dropped_folder_brings_each_ot_along_rescaled_with_its_audio() {
        // A .ot copied byte for byte next to audio converted from 48 kHz would point every
        // slice at the wrong place
        use crate::ot_sidecar::test_support::{ot, wav};
        let src_root = TempDir::new().unwrap();
        let folder = src_root.path().join("Loops");
        fs::create_dir_all(&folder).unwrap();
        wav(&folder.join("loop.wav"), 48000, 4800);
        crate::ot_sidecar::write(
            &ot(4800, &[(2400, 4800, u32::MAX)]),
            &folder.join("loop.ot"),
        )
        .unwrap();
        let dest = TempDir::new().unwrap();

        copy_single_file_with_progress(
            folder.to_str().unwrap(),
            dest.path().to_str().unwrap(),
            false,
            |_, _| {},
            None,
        )
        .unwrap();

        let audio = dest.path().join("Loops/loop.wav");
        let (frames, rate) = crate::project_reader::audio_frames_and_rate(&audio).unwrap();
        assert_eq!(rate, 44100);
        let carried = crate::ot_sidecar::read_valid(&dest.path().join("Loops/loop.ot")).unwrap();
        assert_eq!(carried.trim_end, 4410.min(frames as u32));
        assert_eq!(carried.slices[0].trim_start, 2205);
    }

    #[test]
    fn a_resampled_file_lasts_as_long_as_its_source() {
        // Resampled 1024 frames at a time: lengths on, just before and just past a whole block
        for rate in [22050usize, 32000, 48000, 88200, 96000] {
            for frames in [1usize, 100, 1024, 96 * 1024, 96 * 1024 - 50, 96 * 1024 + 1] {
                // One click at the start, one in the middle, one on the last frame
                let mut source = vec![0f32; frames];
                for i in [0, frames / 2, frames - 1] {
                    source[i] = 1.0;
                }
                let out = super::resample_audio_with_progress(
                    &[source.clone(), source],
                    rate as u32,
                    44100,
                    &None,
                    |_| {},
                )
                .unwrap();
                let case = format!("{frames} frames at {rate} Hz");
                assert_eq!(out[0].len(), (frames * 44100).div_ceil(rate), "{case}");
                assert_eq!(out[0], out[1], "{case}");
                if frames <= 100 {
                    continue; // the clicks run into one another
                }
                for i in [0, frames / 2, frames - 1] {
                    let at = i * 44100 / rate;
                    let near = &out[0][at.saturating_sub(3)..(at + 4).min(out[0].len())];
                    let peak = near.iter().fold(0f32, |m, v| m.max(v.abs()));
                    assert!(peak > 0.2, "{case}: click {i} is gone, {peak}");
                }
            }
        }
    }

    #[test]
    fn a_loop_converted_to_44100_keeps_its_tempo() {
        // 2 s is one bar at 120 BPM. With silence left at its end it was assigned at 117.79
        for rate in [22050u32, 48000] {
            let dir = TempDir::new().unwrap();
            let path = dir.path().join("loop.wav");
            create_test_wav(&path, rate, 16, 2 * rate as usize);
            super::convert_pool_file_in_place(&path, |_, _| {}, None).unwrap();
            assert_eq!(
                crate::project_reader::audio_frames_and_rate(&path),
                Some((88200, 44100)),
                "from {rate} Hz"
            );
        }
    }

    #[test]
    fn convert_pool_file_in_place_wav_keeps_name_and_replaces_content() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("loop.wav");
        create_test_wav(&wav_path, 48000, 16, 100);

        let new_path = super::convert_pool_file_in_place(&wav_path, |_, _| {}, None).unwrap();

        assert_eq!(new_path, wav_path, "wav keeps its exact name");
        let spec = hound::WavReader::open(&wav_path).unwrap().spec();
        assert_eq!(spec.sample_rate, 44100, "content resampled to 44.1 kHz");
        assert!(
            !temp_dir.path().join("loop.otm-convert.tmp").exists(),
            "temp file cleaned up"
        );
    }

    #[test]
    fn convert_pool_file_in_place_reports_a_short_clear_message_for_unreadable_audio() {
        // Regression test: the probe failure used to surface the raw Symphonia
        // error verbatim (e.g. "Failed to probe audio format: unsupported
        // feature: core (probe): no suitable format reader found") - shown to
        // users unchanged in the Fix Audio Pool/Project Samples done screen.
        // Now a short, non-technical message with no internal error jargon.
        let temp_dir = TempDir::new().unwrap();
        let bogus_path = temp_dir.path().join("not-audio.wav");
        fs::write(&bogus_path, b"this is not audio data at all").unwrap();

        let err = super::convert_pool_file_in_place(&bogus_path, |_, _| {}, None).unwrap_err();

        assert_eq!(err, "Unsupported or unrecognized audio format");
    }

    #[test]
    fn convert_pool_file_in_place_renames_and_deletes_original() {
        let temp_dir = TempDir::new().unwrap();
        // WAV content under a non-wav name: symphonia probes the real format,
        // which stands in for an mp3/flac original here
        let src_path = temp_dir.path().join("kick.mp3");
        create_test_wav(&src_path, 48000, 16, 100);
        // An unrelated sibling already claims kick.wav
        create_test_wav(&temp_dir.path().join("kick.wav"), 44100, 16, 10);

        let new_path = super::convert_pool_file_in_place(&src_path, |_, _| {}, None).unwrap();

        assert_eq!(
            new_path,
            temp_dir.path().join("kick-1.wav"),
            "existing kick.wav is not clobbered"
        );
        assert!(!src_path.exists(), "original deleted after conversion");
        let spec = hound::WavReader::open(&new_path).unwrap().spec();
        assert_eq!(spec.sample_rate, 44100);
    }

    #[test]
    fn convert_pool_file_in_place_pre_cancelled_token_fails_without_touching_the_original() {
        // Mirrors test_copy_single_file_cancelled_before_start for the Fix Audio
        // Pool/Project Samples cancel button's underlying conversion call.
        let temp_dir = TempDir::new().unwrap();
        let src_path = temp_dir.path().join("kick.mp3");
        create_test_wav(&src_path, 48000, 16, 100);

        let cancel_token = Arc::new(AtomicBool::new(true));
        let result = super::convert_pool_file_in_place(&src_path, |_, _| {}, Some(cancel_token));

        assert!(result.is_err(), "pre-cancelled conversion must fail");
        assert!(src_path.exists(), "original file left untouched");
        assert!(
            !temp_dir.path().join("kick.wav").exists(),
            "no partial output left behind"
        );
    }

    #[test]
    fn test_needs_conversion_compatible_wav_44100_16bit() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("test.wav");
        create_test_wav(&wav_path, 44100, 16, 100);

        assert!(
            !super::needs_conversion(&wav_path),
            "44.1kHz 16-bit WAV should not need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_compatible_wav_44100_24bit() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("test.wav");
        create_test_wav(&wav_path, 44100, 24, 100);

        assert!(
            !super::needs_conversion(&wav_path),
            "44.1kHz 24-bit WAV should not need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_wrong_sample_rate() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("test.wav");
        create_test_wav(&wav_path, 48000, 16, 100);

        assert!(
            super::needs_conversion(&wav_path),
            "48kHz WAV should need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_wrong_sample_rate_96khz() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("test.wav");
        create_test_wav(&wav_path, 96000, 16, 100);

        assert!(
            super::needs_conversion(&wav_path),
            "96kHz WAV should need conversion"
        );
    }

    /// The Octatrack plays these as they are, so they are copied, not rewritten.
    #[test]
    fn integer_wavs_of_8_to_32_bits_are_copied_as_they_are() {
        let dir = TempDir::new().unwrap();
        let dest = dir.path().join("dest");
        fs::create_dir(&dest).unwrap();
        for bits in [8, 16, 24, 32] {
            let source = dir.path().join(format!("s{bits}.wav"));
            create_test_wav(&source, 44100, bits, 100);
            assert!(!super::needs_conversion(&source), "{bits}-bit");
            let copy = copy_single_file_with_progress(
                source.to_str().unwrap(),
                dest.to_str().unwrap(),
                false,
                |_, _| {},
                None,
            )
            .unwrap();
            assert_eq!(fs::read(copy).unwrap(), fs::read(&source).unwrap());
        }
    }

    /// At another rate they are converted, to the nearest of 16 and 24 bits. So is a float file,
    /// which the Octatrack refuses at any rate.
    #[test]
    fn wavs_of_8_and_32_bits_still_convert_when_the_octatrack_needs_it() {
        use hound::SampleFormat::{Float, Int};
        let dir = TempDir::new().unwrap();
        let dest = dir.path().join("dest");
        fs::create_dir(&dest).unwrap();
        for (name, sample_rate, bits_per_sample, sample_format, wanted) in [
            ("low.wav", 48000, 8, Int, 16),
            ("high.wav", 48000, 32, Int, 24),
            ("float.wav", 44100, 32, Float, 24),
            ("float48.wav", 48000, 32, Float, 24),
        ] {
            let source = dir.path().join(name);
            let spec = hound::WavSpec {
                channels: 1,
                sample_rate,
                bits_per_sample,
                sample_format,
            };
            let mut writer = hound::WavWriter::create(&source, spec).unwrap();
            for _ in 0..4800 {
                match (sample_format, bits_per_sample) {
                    (Float, _) => writer.write_sample(0.5f32).unwrap(),
                    (Int, bits) => writer.write_sample(1i32 << (bits - 2)).unwrap(),
                }
            }
            writer.finalize().unwrap();
            assert!(super::needs_conversion(&source), "{name}");
            let copy = copy_single_file_with_progress(
                source.to_str().unwrap(),
                dest.to_str().unwrap(),
                false,
                |_, _| {},
                None,
            )
            .unwrap();
            let mut reader = hound::WavReader::open(&copy).unwrap();
            let got = reader.spec();
            assert_eq!(
                (got.sample_rate, got.bits_per_sample, got.sample_format),
                (44100, wanted, Int),
                "{name}"
            );
            // Half scale going in, half scale coming out
            let samples: Vec<i32> = reader.samples().map(|s| s.unwrap()).collect();
            let middle = samples[samples.len() / 2] as f64 / (1i64 << (wanted - 1)) as f64;
            assert!((middle - 0.5).abs() < 0.01, "{name}: {middle}");
        }
    }

    #[test]
    fn test_needs_conversion_unreadable_wav() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("nonexistent.wav");
        // Non-existent file should return true (needs conversion/can't read)
        assert!(
            super::needs_conversion(&wav_path),
            "Unreadable WAV should need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_mp3() {
        let temp_dir = TempDir::new().unwrap();
        let mp3_path = temp_dir.path().join("test.mp3");
        fs::write(&mp3_path, b"fake mp3 data").unwrap();

        assert!(
            super::needs_conversion(&mp3_path),
            "MP3 should always need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_flac() {
        let temp_dir = TempDir::new().unwrap();
        let flac_path = temp_dir.path().join("test.flac");
        fs::write(&flac_path, b"fake flac data").unwrap();

        assert!(
            super::needs_conversion(&flac_path),
            "FLAC should always need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_ogg() {
        let temp_dir = TempDir::new().unwrap();
        let ogg_path = temp_dir.path().join("test.ogg");
        fs::write(&ogg_path, b"fake ogg data").unwrap();

        assert!(
            super::needs_conversion(&ogg_path),
            "OGG should always need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_non_audio_file() {
        let temp_dir = TempDir::new().unwrap();
        let txt_path = temp_dir.path().join("test.txt");
        fs::write(&txt_path, b"not an audio file").unwrap();

        assert!(
            !super::needs_conversion(&txt_path),
            "Non-audio file should not need conversion (we don't handle it)"
        );
    }

    #[test]
    fn test_needs_conversion_no_extension() {
        let temp_dir = TempDir::new().unwrap();
        let path = temp_dir.path().join("noextension");
        fs::write(&path, b"data").unwrap();

        assert!(
            !super::needs_conversion(&path),
            "File without extension should not need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_case_insensitive() {
        let temp_dir = TempDir::new().unwrap();
        let mp3_path = temp_dir.path().join("test.MP3");
        fs::write(&mp3_path, b"fake mp3 data").unwrap();

        assert!(
            super::needs_conversion(&mp3_path),
            "MP3 extension should be case-insensitive"
        );
    }

    // =========================================================================
    // is_cancelled tests
    // =========================================================================

    #[test]
    fn test_is_cancelled_false_by_default() {
        let token = Arc::new(AtomicBool::new(false));
        assert!(
            !super::is_cancelled(&token),
            "Token should not be cancelled by default"
        );
    }

    #[test]
    fn test_is_cancelled_true_when_set() {
        let token = Arc::new(AtomicBool::new(false));
        token.store(true, Ordering::SeqCst);
        assert!(
            super::is_cancelled(&token),
            "Token should be cancelled when set to true"
        );
    }

    // =========================================================================
    // copy_single_file_with_progress tests
    // =========================================================================

    #[test]
    fn test_copy_single_file_compatible_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create a compatible WAV file (44.1kHz, 16-bit)
        create_test_wav(&source_path, 44100, 16, 1000);

        let cancel_token = Arc::new(AtomicBool::new(false));
        let progress_calls = Arc::new(Mutex::new(Vec::new()));
        let progress_calls_clone = Arc::clone(&progress_calls);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false, // overwrite
            move |stage, progress| {
                progress_calls_clone
                    .lock()
                    .unwrap()
                    .push((stage.to_string(), progress));
            },
            Some(cancel_token),
        );

        assert!(result.is_ok(), "Copy should succeed: {:?}", result);
        let dest_path = result.unwrap();
        assert!(
            Path::new(&dest_path).exists(),
            "Destination file should exist"
        );

        // Check that progress was reported
        let calls = progress_calls.lock().unwrap();
        assert!(!calls.is_empty(), "Progress should have been reported");
    }

    #[test]
    fn test_copy_single_file_source_not_exists() {
        let temp_dir = TempDir::new().unwrap();
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        let result = copy_single_file_with_progress(
            "/nonexistent/path/file.wav",
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_err(), "Should fail for non-existent source");
    }

    #[test]
    fn test_copy_single_file_dest_exists_no_overwrite() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        // Create destination file
        let dest_file = dest_dir.join("source.wav");
        fs::write(&dest_file, b"existing").unwrap();

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false, // no overwrite
            |_, _| {},
            None,
        );

        assert!(
            result.is_err(),
            "Should fail when destination exists and overwrite is false"
        );
        assert!(
            result.unwrap_err().contains("already exists"),
            "Error should mention file exists"
        );
    }

    #[test]
    fn test_copy_single_file_dest_exists_with_overwrite() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        // Create destination file
        let dest_file = dest_dir.join("source.wav");
        fs::write(&dest_file, b"existing").unwrap();
        let original_size = dest_file.metadata().unwrap().len();

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            true, // overwrite
            |_, _| {},
            None,
        );

        assert!(
            result.is_ok(),
            "Should succeed with overwrite: {:?}",
            result
        );

        // Check that file was actually overwritten (size changed)
        let new_size = dest_file.metadata().unwrap().len();
        assert_ne!(original_size, new_size, "File should have been overwritten");
    }

    #[test]
    fn test_copy_single_file_cancelled_before_start() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        // Pre-cancel the token
        let cancel_token = Arc::new(AtomicBool::new(true));

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            Some(cancel_token),
        );

        assert!(result.is_err(), "Should fail when cancelled");
        assert!(
            result.unwrap_err().contains("cancelled"),
            "Error should mention cancellation"
        );
    }

    #[test]
    fn test_copy_single_file_progress_range() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create a compatible WAV file
        create_test_wav(&source_path, 44100, 16, 1000);

        let progress_values = Arc::new(Mutex::new(Vec::new()));
        let progress_values_clone = Arc::clone(&progress_values);

        let _ = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            move |_, progress| {
                progress_values_clone.lock().unwrap().push(progress);
            },
            None,
        );

        let values = progress_values.lock().unwrap();
        for &p in values.iter() {
            assert!(
                (0.0..=1.0).contains(&p),
                "Progress {} should be between 0.0 and 1.0",
                p
            );
        }
    }

    #[test]
    fn test_copy_single_file_preserves_filename() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("my_sample.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_ok());
        let dest_path = result.unwrap();
        assert!(
            dest_path.ends_with("my_sample.wav"),
            "Should preserve original filename"
        );
    }

    // =========================================================================
    // Audio conversion edge cases
    // =========================================================================

    #[test]
    fn test_copy_converts_48khz_to_44100() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("source48k.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create 48kHz WAV that needs conversion
        create_test_wav(&source_path, 48000, 16, 1000);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_ok(), "Conversion should succeed: {:?}", result);

        // Verify the output is 44.1kHz
        let dest_path = result.unwrap();
        let reader = hound::WavReader::open(&dest_path).unwrap();
        assert_eq!(reader.spec().sample_rate, 44100, "Output should be 44.1kHz");
    }

    #[test]
    fn test_copy_single_file_empty_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("empty.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create an empty WAV (0 samples)
        create_test_wav(&source_path, 44100, 16, 0);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        // Empty file should still copy successfully
        assert!(result.is_ok(), "Empty WAV should copy: {:?}", result);
    }

    // =========================================================================
    // Additional edge case tests
    // =========================================================================

    /// Helper to create a mono WAV file
    fn create_mono_wav(path: &Path, sample_rate: u32, bits_per_sample: u16, num_samples: usize) {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate,
            bits_per_sample,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(path, spec).unwrap();
        for i in 0..num_samples {
            // Create a simple sine wave pattern
            let sample = ((i as f32 * 0.1).sin() * 16000.0) as i16;
            writer.write_sample(sample).unwrap();
        }
        writer.finalize().unwrap();
    }

    #[test]
    fn test_copy_mono_wav_file() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("mono.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create a mono WAV file
        create_mono_wav(&source_path, 44100, 16, 1000);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_ok(), "Mono WAV should copy: {:?}", result);

        // Verify the output exists
        let dest_path = result.unwrap();
        assert!(Path::new(&dest_path).exists());
    }

    #[test]
    fn test_copy_mono_wav_needs_conversion() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("mono_48k.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create a mono 48kHz WAV file that needs conversion
        create_mono_wav(&source_path, 48000, 16, 1000);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(
            result.is_ok(),
            "Mono 48kHz WAV conversion should succeed: {:?}",
            result
        );

        // Verify output is 44.1kHz
        let dest_path = result.unwrap();
        let reader = hound::WavReader::open(&dest_path).unwrap();
        assert_eq!(reader.spec().sample_rate, 44100);
    }

    /// The Octatrack refuses more than two channels, so such a file is folded to stereo:
    /// channels 1 and 3 go left, 2 and 4 right.
    #[test]
    fn test_copy_four_channel_wav_makes_it_stereo() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("quad.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();
        let spec = hound::WavSpec {
            channels: 4,
            sample_rate: 44100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(&source_path, spec).unwrap();
        for _ in 0..1000 {
            for s in [8000i16, -4000, 4000, 0] {
                writer.write_sample(s).unwrap();
            }
        }
        writer.finalize().unwrap();
        assert!(super::needs_conversion(&source_path));

        let dest = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        )
        .unwrap();
        let mut reader = hound::WavReader::open(&dest).unwrap();
        let got = reader.spec();
        assert_eq!(
            (got.channels, got.sample_rate, got.bits_per_sample),
            (2, 44100, 16)
        );
        assert_eq!(reader.duration(), 1000);
        let frame: Vec<i16> = reader.samples().take(2).map(|s| s.unwrap()).collect();
        assert!((frame[0] - 6000).abs() <= 1, "left: {}", frame[0]);
        assert!((frame[1] + 2000).abs() <= 1, "right: {}", frame[1]);
        assert!(!super::needs_conversion(Path::new(&dest)));
    }

    /// An AIFF is judged on its channels as a WAV is.
    #[test]
    fn test_needs_conversion_aiff_channels_and_rate() {
        let temp_dir = TempDir::new().unwrap();
        // The rate as an 80-bit float: 44100, 48000
        let (cd, dat) = ([0x40, 0x0E, 0xAC, 0x44], [0x40, 0x0E, 0xBB, 0x80]);
        for (channels, rate, wanted) in [
            (1u16, cd, false),
            (2, cd, false),
            (3, cd, true),
            (4, cd, true),
            (2, dat, true),
        ] {
            let data = vec![0u8; 100 * channels as usize * 2];
            let mut aiff = b"FORM".to_vec();
            aiff.extend((46 + data.len() as u32).to_be_bytes());
            aiff.extend(b"AIFFCOMM\0\0\0\x12");
            aiff.extend(channels.to_be_bytes());
            aiff.extend(100u32.to_be_bytes());
            aiff.extend(16u16.to_be_bytes());
            aiff.extend(rate);
            aiff.extend([0; 6]);
            aiff.extend(b"SSND");
            aiff.extend((8 + data.len() as u32).to_be_bytes());
            aiff.extend([0; 8]);
            aiff.extend(data);
            let path = temp_dir.path().join(format!("{channels}.aiff"));
            fs::write(&path, aiff).unwrap();
            assert_eq!(
                super::needs_conversion(&path),
                wanted,
                "{channels} channels, rate {rate:?}"
            );
        }
    }

    /// An AIFF-C as the Octatrack plays it: listed with its format, and copied as it is.
    #[test]
    fn an_aifc_file_is_read_and_copied_like_an_aiff() {
        let dir = TempDir::new().unwrap();
        let dest = dir.path().join("dest");
        fs::create_dir(&dest).unwrap();
        for (bits, code) in [(16u16, b"NONE"), (24, b"NONE"), (16, b"sowt")] {
            let data = vec![0u8; 100 * 2 * bits as usize / 8];
            let mut chunks = b"AIFCFVER\0\0\0\x04\xA2\x80\x51\x40COMM\0\0\0\x18".to_vec();
            chunks.extend(2u16.to_be_bytes());
            chunks.extend(100u32.to_be_bytes());
            chunks.extend(bits.to_be_bytes());
            chunks.extend([0x40, 0x0E, 0xAC, 0x44, 0, 0, 0, 0, 0, 0]);
            chunks.extend(code);
            chunks.extend([0, 0]); // the name of the compression, empty
            chunks.extend(b"SSND");
            chunks.extend((8 + data.len() as u32).to_be_bytes());
            chunks.extend([0; 8]);
            chunks.extend(data);
            let mut aifc = b"FORM".to_vec();
            aifc.extend((chunks.len() as u32).to_be_bytes());
            aifc.extend(chunks);
            let path = dir.path().join("loop.AIFC");
            fs::write(&path, &aifc).unwrap();

            assert_eq!(
                extract_audio_metadata(&path),
                (Some(2), Some(bits as u32), Some(44100)),
                "{bits}-bit"
            );
            assert!(!super::needs_conversion(&path), "{bits}-bit");
            let copy = copy_single_file_with_progress(
                path.to_str().unwrap(),
                dest.to_str().unwrap(),
                true,
                |_, _| {},
                None,
            )
            .unwrap();
            assert_eq!(fs::read(copy).unwrap(), aifc);
        }
    }

    #[test]
    fn test_fold_to_stereo_shares_a_channel_without_a_partner() {
        let folded = super::fold_to_stereo(vec![vec![0.4], vec![0.2], vec![0.8]]);
        assert_eq!(folded.len(), 2);
        assert!((folded[0][0] - 0.6).abs() < 1e-6 && (folded[1][0] - 0.5).abs() < 1e-6);
        for n in 1..=2 {
            let same = vec![vec![0.5f32, -0.5]; n];
            assert_eq!(super::fold_to_stereo(same.clone()), same);
        }
    }

    #[test]
    fn test_copy_22050hz_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("22k.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 22050, 16, 1000);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(
            result.is_ok(),
            "22.05kHz WAV conversion should succeed: {:?}",
            result
        );

        let dest_path = result.unwrap();
        let reader = hound::WavReader::open(&dest_path).unwrap();
        assert_eq!(
            reader.spec().sample_rate,
            44100,
            "Should be upsampled to 44.1kHz"
        );
    }

    #[test]
    fn test_copy_96khz_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("96k.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 96000, 16, 1000);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(
            result.is_ok(),
            "96kHz WAV conversion should succeed: {:?}",
            result
        );

        let dest_path = result.unwrap();
        let reader = hound::WavReader::open(&dest_path).unwrap();
        assert_eq!(
            reader.spec().sample_rate,
            44100,
            "Should be downsampled to 44.1kHz"
        );
    }

    #[test]
    fn test_copy_very_short_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("short.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create a WAV with just 10 samples
        create_test_wav(&source_path, 44100, 16, 10);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_ok(), "Very short WAV should copy: {:?}", result);
    }

    #[test]
    fn test_copy_wav_with_spaces_in_name() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("my sample file.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(result.is_ok(), "WAV with spaces should copy: {:?}", result);
        let dest_path = result.unwrap();
        assert!(dest_path.contains("my sample file.wav"));
    }

    #[test]
    fn test_copy_wav_with_unicode_name() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("サンプル_音声.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        create_test_wav(&source_path, 44100, 16, 100);

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        assert!(
            result.is_ok(),
            "WAV with unicode name should copy: {:?}",
            result
        );
    }

    #[test]
    fn test_needs_conversion_22khz() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("22k.wav");
        create_test_wav(&wav_path, 22050, 16, 100);

        assert!(
            super::needs_conversion(&wav_path),
            "22.05kHz should need conversion"
        );
    }

    #[test]
    fn test_needs_conversion_96khz() {
        let temp_dir = TempDir::new().unwrap();
        let wav_path = temp_dir.path().join("96k.wav");
        create_test_wav(&wav_path, 96000, 16, 100);

        assert!(
            super::needs_conversion(&wav_path),
            "96kHz should need conversion"
        );
    }

    #[test]
    fn test_copy_corrupted_wav_header() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("corrupted.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Write invalid WAV data (just some random bytes with .wav extension)
        fs::write(
            &source_path,
            b"RIFF\x00\x00\x00\x00WAVEfmt corrupted data here",
        )
        .unwrap();

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        // Should fail gracefully with an error, not panic
        assert!(result.is_err(), "Corrupted WAV should fail");
    }

    #[test]
    fn test_copy_non_audio_as_wav() {
        let temp_dir = TempDir::new().unwrap();
        let source_path = temp_dir.path().join("fake.wav");
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Write a text file with .wav extension
        fs::write(&source_path, b"This is not a WAV file at all!").unwrap();

        let result = copy_single_file_with_progress(
            source_path.to_str().unwrap(),
            dest_dir.to_str().unwrap(),
            false,
            |_, _| {},
            None,
        );

        // Should fail gracefully
        assert!(result.is_err(), "Fake WAV should fail");
    }

    #[test]
    fn test_list_directory_with_many_files() {
        let temp_dir = TempDir::new().unwrap();

        // Create 100 files
        for i in 0..100 {
            let file_path = temp_dir.path().join(format!("file_{:03}.wav", i));
            create_test_wav(&file_path, 44100, 16, 10);
        }

        let result = list_directory(temp_dir.path().to_str().unwrap());
        assert!(result.is_ok());
        let files = result.unwrap();
        assert_eq!(files.len(), 100, "Should list all 100 files");
    }

    #[test]
    fn test_copy_multiple_files_sequentially() {
        let temp_dir = TempDir::new().unwrap();
        let dest_dir = temp_dir.path().join("dest");
        fs::create_dir(&dest_dir).unwrap();

        // Create and copy 5 files sequentially
        for i in 0..5 {
            let source_path = temp_dir.path().join(format!("sample_{}.wav", i));
            create_test_wav(&source_path, 44100, 16, 100);

            let result = copy_single_file_with_progress(
                source_path.to_str().unwrap(),
                dest_dir.to_str().unwrap(),
                false,
                |_, _| {},
                None,
            );

            assert!(result.is_ok(), "Copy {} should succeed: {:?}", i, result);
        }

        // Verify all files exist
        let files = list_directory(dest_dir.to_str().unwrap()).unwrap();
        assert_eq!(files.len(), 5, "All 5 files should be copied");
    }

    #[test]
    fn test_needs_conversion_m4a() {
        let temp_dir = TempDir::new().unwrap();
        let path = temp_dir.path().join("audio.m4a");
        fs::write(&path, b"fake m4a data").unwrap();

        assert!(super::needs_conversion(&path), "M4A should need conversion");
    }

    #[test]
    fn test_needs_conversion_aac() {
        let temp_dir = TempDir::new().unwrap();
        let path = temp_dir.path().join("audio.aac");
        fs::write(&path, b"fake aac data").unwrap();

        assert!(super::needs_conversion(&path), "AAC should need conversion");
    }

    #[test]
    fn test_is_audio_file_m4a() {
        assert!(
            is_audio_file("song.m4a"),
            "M4A should be recognized as audio"
        );
    }

    #[test]
    fn test_is_audio_file_uppercase_extensions() {
        assert!(is_audio_file("song.WAV"), "WAV uppercase should be audio");
        assert!(is_audio_file("song.MP3"), "MP3 uppercase should be audio");
        assert!(is_audio_file("song.FLAC"), "FLAC uppercase should be audio");
    }

    #[test]
    fn test_is_audio_file_mixed_case() {
        assert!(is_audio_file("song.WaV"), "Mixed case should be audio");
        assert!(is_audio_file("song.Mp3"), "Mixed case should be audio");
    }

    // ==================== dest_filename_for / copy_audio_files_or_use_existing ====================

    #[test]
    fn test_dest_filename_for_non_audio_keeps_name() {
        assert_eq!(dest_filename_for(Path::new("/x/notes.txt")), "notes.txt");
    }

    #[test]
    fn test_copy_audio_files_or_use_existing_copies_new_file() {
        let src_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();
        let src = src_dir.path().join("notes.txt");
        fs::write(&src, b"hello").unwrap();

        let result = copy_audio_files_or_use_existing(
            vec![src.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
        )
        .unwrap();

        assert_eq!(result.len(), 1);
        let copied = dest_dir.path().join("notes.txt");
        assert!(copied.exists(), "file should have been copied");
        assert_eq!(result[0], copied.to_string_lossy());
    }

    #[test]
    fn test_copy_audio_files_or_use_existing_reuses_existing() {
        let src_dir = TempDir::new().unwrap();
        let dest_dir = TempDir::new().unwrap();
        let src = src_dir.path().join("notes.txt");
        fs::write(&src, b"source-content").unwrap();
        // Pre-existing destination file with DIFFERENT content
        let existing = dest_dir.path().join("notes.txt");
        fs::write(&existing, b"original-content").unwrap();

        let result = copy_audio_files_or_use_existing(
            vec![src.to_string_lossy().to_string()],
            &dest_dir.path().to_string_lossy(),
        )
        .unwrap();

        assert_eq!(result[0], existing.to_string_lossy());
        // Existing file must NOT be overwritten
        assert_eq!(fs::read(&existing).unwrap(), b"original-content");
    }

    #[test]
    fn test_copy_audio_files_or_use_existing_missing_source_errors() {
        let dest_dir = TempDir::new().unwrap();
        let result = copy_audio_files_or_use_existing(
            vec!["/no/such/file.wav".to_string()],
            &dest_dir.path().to_string_lossy(),
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn test_copy_audio_files_or_use_existing_missing_dest_errors() {
        let result = copy_audio_files_or_use_existing(vec![], "/no/such/dir");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not exist"));
    }
}
