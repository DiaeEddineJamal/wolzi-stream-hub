//! macOS and Linux: no built-in mpv yet. The video surface trick in mpv.rs is Windows-only (a
//! native window kept behind a transparent WebView2), so these builds play everything in the
//! webview's own player. The page only routes to mpv when `window.__ADMAX_MPV__` is set, which
//! main.rs does on Windows alone; this type keeps the same API so the server compiles unchanged.

use std::path::Path;
use std::sync::Arc;

use anyhow::bail;
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::broadcast;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
#[allow(dead_code)]
pub enum Op {
    Load { url: String, #[serde(default)] headers: Vec<String>, #[serde(default)] start: f64 },
    Set { name: String, value: Value },
    Seek { time: f64 },
    SubAdd { url: String, #[serde(default)] title: String, #[serde(default)] lang: String },
    Rect { x: f64, y: f64, width: f64, height: f64 },
    Background { color: String },
    Hide,
    Stop,
}

pub struct Mpv {
    events: broadcast::Sender<String>,
}

impl Mpv {
    pub fn new(_app: tauri::AppHandle, _resource_dir: &Path, _port: u16) -> Arc<Self> {
        let (events, _) = broadcast::channel(1);
        Arc::new(Mpv { events })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.events.subscribe()
    }

    pub async fn handle(self: &Arc<Self>, op: Op) -> anyhow::Result<()> {
        match op {
            // Layout and teardown calls are harmless no-ops; playback is not available.
            Op::Rect { .. } | Op::Background { .. } | Op::Hide | Op::Stop => Ok(()),
            _ => bail!("the built-in mpv player is only available on Windows"),
        }
    }

    pub fn reposition(&self) -> anyhow::Result<()> {
        Ok(())
    }

    pub fn hide_surface(&self) {}

    pub fn stop_process(&self) {}
}
