//! Built-in torrent streaming, replacing the separately installed Stremio Service.
//! One librqbit session, started on first use; only the file being watched is downloaded,
//! and the cache is cleared on every launch so it never grows without bound.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context};
use librqbit::{AddTorrent, AddTorrentOptions, ManagedTorrent, Session, SessionOptions};
use tokio::sync::OnceCell;

pub struct Torrents {
    cache_dir: PathBuf,
    session: OnceCell<Arc<Session>>,
}

pub struct Selected {
    pub handle: Arc<ManagedTorrent>,
    pub file_id: usize,
    pub file_name: String,
}

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "m4v", "mkv", "webm", "mov", "avi", "ts", "m2ts", "wmv", "flv"];

impl Torrents {
    pub fn new(cache_dir: PathBuf) -> Self {
        let _ = std::fs::remove_dir_all(&cache_dir);
        Torrents { cache_dir, session: OnceCell::new() }
    }

    async fn session(&self) -> anyhow::Result<Arc<Session>> {
        self.session
            .get_or_try_init(|| async {
                std::fs::create_dir_all(&self.cache_dir)?;
                let opts = SessionOptions {
                    // Nothing is resumed across launches, so skip persistence and fast-resume bookkeeping.
                    persistence: None,
                    fastresume: false,
                    peer_limit: Some(80),
                    client_name_and_version: Some("A&D MAX".into()),
                    ..Default::default()
                };
                Session::new_with_opts(self.cache_dir.clone(), opts).await
            })
            .await
            .cloned()
    }

    /// `file_idx` follows Stremio: -1 (or out of range) picks the largest video file.
    pub async fn select(&self, info_hash: &str, file_idx: i64, trackers: &[String]) -> anyhow::Result<Selected> {
        if info_hash.len() != 40 || !info_hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            bail!("invalid torrent hash");
        }
        let session = self.session().await?;
        let mut magnet = format!("magnet:?xt=urn:btih:{}", info_hash.to_ascii_lowercase());
        for tracker in trackers.iter().filter(|t| t.starts_with("udp://") || t.starts_with("http")).take(30) {
            magnet.push_str("&tr=");
            magnet.push_str(&percent_encode(tracker));
        }
        let opts = AddTorrentOptions { overwrite: true, ..Default::default() };
        // Resolving a magnet needs peers; give up rather than hang the player forever.
        let added = tokio::time::timeout(Duration::from_secs(60), session.add_torrent(AddTorrent::from_url(magnet), Some(opts)))
            .await
            .context("no peers answered for this torrent")??;
        let handle = added.into_handle().context("torrent was not added")?;

        let (file_id, file_name) = handle.with_metadata(|meta| {
            let files: Vec<(usize, String, u64)> = meta
                .file_infos
                .iter()
                .enumerate()
                .map(|(i, f)| (i, f.relative_filename.to_string_lossy().into_owned(), f.len))
                .collect();
            let is_video = |name: &str| {
                name.rsplit('.').next().is_some_and(|ext| VIDEO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
            };
            let chosen = usize::try_from(file_idx)
                .ok()
                .and_then(|i| files.get(i))
                .or_else(|| files.iter().filter(|f| is_video(&f.1)).max_by_key(|f| f.2))
                .or_else(|| files.iter().max_by_key(|f| f.2));
            chosen.map(|f| (f.0, f.1.clone()))
        })?
        .context("torrent has no files")?;

        // Download only what is being watched (the torrent must finish starting before files can be narrowed).
        handle.wait_until_initialized().await?;
        if let Err(error) = session.update_only_files(&handle, &HashSet::from([file_id])).await {
            tracing::debug!(%error, "kept downloading all files");
        }
        Ok(Selected { handle, file_id, file_name })
    }
}

fn percent_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn content_type(file_name: &str) -> &'static str {
    match file_name.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        // WebView2 (Chromium) plays Matroska with common codecs when it is labelled as WebM.
        Some("mkv" | "webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("ts" | "m2ts") => "video/mp2t",
        Some("avi") => "video/x-msvideo",
        _ => "application/octet-stream",
    }
}
