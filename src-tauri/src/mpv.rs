//! mpv playback for files WebView2 cannot decode (MKV with AC3/DTS/TrueHD audio, HEVC without the
//! Store codec, AVI…). The website's own player controls stay in charge:
//!
//! - mpv.exe renders into a native child window placed *under* the WebView2, whose background is
//!   transparent; the page clears its backgrounds over the player so the video shows through.
//! - The page drives mpv over HTTP (`POST /desktop/mpv`, whitelisted operations only) and hears back
//!   through Server-Sent Events (`GET /desktop/mpv/events`), relayed from mpv's JSON IPC pipe.
//! - mpv starts on first use and stays idle between videos; it exits with the app.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{bail, Context};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::Manager;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{broadcast, mpsc};

/// Properties the page's video adapter mirrors (see src/lib/mpv-media.ts).
const OBSERVED: &[&str] = &[
    "time-pos", "duration", "pause", "paused-for-cache", "seeking", "eof-reached", "idle-active",
    "volume", "mute", "speed", "demuxer-cache-time", "height", "track-list", "sid", "aid", "core-idle",
];
/// Subtitle auto-sync needs to know when people are talking. A copy of the audio (the played audio
/// is untouched) is reduced to the voice band and its loudness printed every 100 ms with its
/// stream timestamp, on mpv's stdout: "frame:N pts:P pts_time:T" then "...RMS_level=DB".
const SPEECH_FILTER: &str = "--af=@admaxspeech:lavfi=[asplit=2[main][speech];[speech]aresample=16000,aformat=sample_fmts=flt:channel_layouts=mono,highpass=f=300,lowpass=f=3400,asetnsamples=n=1600:p=0,astats=metadata=1:reset=1:measure_overall=RMS_level:measure_perchannel=none,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=pipe\\\\:1,anullsink;[main]anull]";

/// Batches the loudness samples into `{"event":"admax-speech","samples":[[time,db],...]}` for the page.
async fn forward_speech(stdout: tokio::process::ChildStdout, events: broadcast::Sender<String>) {
    let mut lines = BufReader::new(stdout).lines();
    let mut time: Option<f64> = None;
    let mut batch: Vec<(f64, f64)> = Vec::new();
    let mut last_send = std::time::Instant::now();
    while let Ok(Some(line)) = lines.next_line().await {
        if let Some(rest) = line.split("pts_time:").nth(1) {
            time = rest.trim().parse().ok();
        } else if let (Some(t), Some(level)) = (time.take(), line.split("RMS_level=").nth(1)) {
            // Digital silence prints "-inf"; it carries no speech either way.
            if let Ok(db) = level.trim().parse::<f64>() {
                if db.is_finite() {
                    // pts marks the start of the 100 ms window; record its middle.
                    batch.push((((t + 0.05) * 1000.0).round() / 1000.0, (db * 10.0).round() / 10.0));
                }
            }
        }
        if !batch.is_empty() && (batch.len() >= 50 || last_send.elapsed() >= Duration::from_millis(500)) {
            let _ = events.send(json!({ "event": "admax-speech", "samples": batch }).to_string());
            batch.clear();
            last_send = std::time::Instant::now();
        }
    }
}

/// Properties the page may set.
const SETTABLE: &[&str] = &[
    "pause", "volume", "mute", "speed", "sid", "aid", "sub-delay", "sub-scale", "sub-color", "sub-visibility", "sub-pos", "sub-speed",
];

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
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
    app: tauri::AppHandle,
    exe: PathBuf,
    local_origin: String,
    events: broadcast::Sender<String>,
    inner: tokio::sync::Mutex<Option<Running>>,
    /// Video window handle, stored as an integer so it can cross threads.
    surface: Mutex<Option<isize>>,
    /// Last player rectangle from the page (CSS pixels), re-applied when the app window moves.
    rect: Mutex<Option<(f64, f64, f64, f64)>>,
}

struct Running {
    child: Child,
    commands: mpsc::UnboundedSender<String>,
}

impl Mpv {
    pub fn new(app: tauri::AppHandle, resource_dir: &Path, port: u16) -> Arc<Self> {
        let (events, _) = broadcast::channel(512);
        Arc::new(Mpv {
            app,
            exe: crate::sidecar::plain_path(&resource_dir.join("mpv").join("mpv.exe")),
            local_origin: format!("http://127.0.0.1:{port}"),
            events,
            inner: tokio::sync::Mutex::new(None),
            surface: Mutex::new(None),
            rect: Mutex::new(None),
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.events.subscribe()
    }

    pub async fn handle(self: &Arc<Self>, op: Op) -> anyhow::Result<()> {
        match op {
            Op::Rect { x, y, width, height } => {
                let rect = (x, y, width, height);
                if self.inner.lock().await.is_some() {
                    for (name, value) in self.margins(rect)? {
                        self.send(json!(["set_property", name, value])).await?;
                    }
                }
                self.place(Some(rect))
            }
            Op::Background { color } => {
                if !(color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())) {
                    bail!("background must be #rrggbb");
                }
                self.send(json!(["set_property", "background-color", color])).await
            }
            Op::Hide => self.place(None),
            Op::Stop => {
                self.place(None)?;
                if self.inner.lock().await.is_some() {
                    self.send(json!(["stop"])).await?;
                }
                Ok(())
            }
            Op::Load { url, headers, start } => {
                let url = self.media_url(&url)?;
                let headers: Vec<String> = headers
                    .into_iter()
                    .filter(|h| h.contains(':') && !h.contains(['\r', '\n']) && h.len() < 2000)
                    .take(16)
                    .collect();
                self.send(json!(["set_property", "http-header-fields", headers])).await?;
                self.send(json!(["set_property", "start", if start > 0.0 { format!("{start:.3}") } else { "none".into() }])).await?;
                self.send(json!(["loadfile", url, "replace"])).await
            }
            Op::Set { name, value } => {
                if !SETTABLE.contains(&name.as_str()) {
                    bail!("property {name} cannot be set");
                }
                self.send(json!(["set_property", name, value])).await
            }
            Op::Seek { time } => self.send(json!(["seek", time.max(0.0), "absolute+exact"])).await,
            Op::SubAdd { url, title, lang } => {
                let url = self.media_url(&url)?;
                self.send(json!(["sub-add", url, "auto", title, lang])).await
            }
        }
    }

    /// Only web addresses: mpv also opens local files and other protocols, which the page must not reach.
    fn media_url(&self, url: &str) -> anyhow::Result<String> {
        if url.starts_with('/') && !url.starts_with("//") {
            return Ok(format!("{}{url}", self.local_origin));
        }
        let parsed = tauri::Url::parse(url).context("invalid media address")?;
        if !matches!(parsed.scheme(), "http" | "https") {
            bail!("only web addresses can be played");
        }
        Ok(parsed.into())
    }

    async fn send(self: &Arc<Self>, command: Value) -> anyhow::Result<()> {
        let mut inner = self.inner.lock().await;
        let alive = matches!(inner.as_mut().map(|r| r.child.try_wait()), Some(Ok(None)));
        if !alive {
            *inner = Some(self.start().await?);
        }
        let line = json!({ "command": command }).to_string() + "\n";
        inner.as_ref().unwrap().commands.send(line).context("mpv is not running")?;
        Ok(())
    }

    async fn start(self: &Arc<Self>) -> anyhow::Result<Running> {
        if !self.exe.exists() {
            bail!("mpv is missing from the app folder; reinstall the app");
        }
        let surface = self.ensure_surface().await?;
        let pipe = format!(r"\\.\pipe\admax-mpv-{}-{}", std::process::id(), rand_suffix());
        let mut command = Command::new(&self.exe);
        command
            .args([
                format!("--wid={surface}"),
                format!("--input-ipc-server={pipe}"),
                "--no-config".into(),
                "--idle=yes".into(),
                "--keep-open=yes".into(),
                "--force-window=yes".into(),
                "--hwdec=auto-safe".into(),
                "--vo=gpu-next".into(),
                "--osc=no".into(),
                "--osd-level=0".into(),
                "--input-default-bindings=no".into(),
                "--input-vo-keyboard=no".into(),
                "--input-cursor=no".into(),
                "--cursor-autohide=no".into(),
                "--no-input-terminal".into(),
                "--terminal=no".into(),
                "--ytdl=no".into(),
                "--sub-auto=no".into(),
                "--audio-display=no".into(),
                // A flat colour (the page background, set per load): the default is a light checkerboard.
                "--background=color".into(),
                "--border-background=color".into(),
                "--background-color=#000000".into(),
                "--cache=yes".into(),
                "--demuxer-max-bytes=150MiB".into(),
                "--demuxer-max-back-bytes=50MiB".into(),
                "--network-timeout=30".into(),
                "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36".into(),
                SPEECH_FILTER.into(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(windows)]
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        let mut child = command.spawn().context("could not start mpv")?;
        if let Some(stdout) = child.stdout.take() {
            tokio::spawn(forward_speech(stdout, self.events.clone()));
        }

        // mpv creates the pipe once it has initialised.
        let client = {
            let mut attempts = 0;
            loop {
                match tokio::net::windows::named_pipe::ClientOptions::new().open(&pipe) {
                    Ok(client) => break client,
                    Err(_) if attempts < 100 => {
                        attempts += 1;
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                    Err(error) => return Err(error).context("mpv did not open its control pipe"),
                }
            }
        };
        let (reader, mut writer) = tokio::io::split(client);
        let (commands, mut queue) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            while let Some(line) = queue.recv().await {
                if writer.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
            }
        });
        let events = self.events.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(reader).lines();
            // time-pos and the cache end change every frame; the page only needs a few updates a second.
            let throttle = std::time::Duration::from_millis(200);
            let mut last_time = std::time::Instant::now() - throttle;
            let mut last_cache = last_time;
            while let Ok(Some(line)) = lines.next_line().await {
                // Replies to our own commands are noise for the page; events and property changes are not.
                if !line.contains("\"event\"") {
                    continue;
                }
                let last = if line.contains("\"name\":\"time-pos\"") {
                    Some(&mut last_time)
                } else if line.contains("\"name\":\"demuxer-cache-time\"") {
                    Some(&mut last_cache)
                } else {
                    None
                };
                if let Some(last) = last {
                    if last.elapsed() < throttle {
                        continue;
                    }
                    *last = std::time::Instant::now();
                }
                let _ = events.send(line);
            }
            let _ = events.send(json!({ "event": "admax-exit" }).to_string());
        });
        for (id, name) in OBSERVED.iter().enumerate() {
            let _ = commands.send(json!({ "command": ["observe_property", id + 1, name] }).to_string() + "\n");
        }
        tracing::info!("mpv started");
        Ok(Running { child, commands })
    }

    pub fn stop_process(&self) {
        if let Ok(mut inner) = self.inner.try_lock() {
            if let Some(mut running) = inner.take() {
                let _ = running.child.start_kill();
            }
        }
    }
}

fn rand_suffix() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0)
}

// ---- Native video surface (Windows) -------------------------------------------------------------
//
// Windows clips a child window wherever a sibling above it (the WebView2) covers it, transparent or
// not. So the video lives in its own borderless top-level window kept directly *behind* the app
// window; the app window is transparent, and the page clears its background over the player.

#[cfg(windows)]
mod surface {
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{GetStockObject, HBRUSH, BLACK_BRUSH};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::*;

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        // Never take focus from the app window, even if something clicks the surface directly.
        if msg == WM_MOUSEACTIVATE {
            return LRESULT(MA_NOACTIVATE as isize);
        }
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }

    /// A hidden black popup: no taskbar button, no Alt+Tab entry, never activated.
    pub fn create() -> windows::core::Result<isize> {
        unsafe {
            let instance = GetModuleHandleW(None)?;
            let class = WNDCLASSW {
                lpfnWndProc: Some(proc),
                hInstance: instance.into(),
                lpszClassName: w!("AdmaxVideoSurface"),
                hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0),
                ..Default::default()
            };
            RegisterClassW(&class); // Fails harmlessly if already registered.
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                w!("AdmaxVideoSurface"),
                w!("A&D MAX video"),
                WS_POPUP | WS_CLIPCHILDREN,
                0,
                0,
                1,
                1,
                None,
                None,
                Some(instance.into()),
                None,
            )?;
            Ok(hwnd.0 as isize)
        }
    }

    /// Screen rectangle in physical pixels, placed immediately below `app` in the z-order.
    pub fn place(hwnd: isize, app: isize, rect: Option<(i32, i32, i32, i32)>) {
        let hwnd = HWND(hwnd as *mut _);
        unsafe {
            match rect {
                Some((x, y, w, h)) => {
                    let _ = SetWindowPos(hwnd, Some(HWND(app as *mut _)), x, y, w.max(1), h.max(1), SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER);
                }
                None => {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
            }
        }
    }
}

impl Mpv {
    async fn ensure_surface(&self) -> anyhow::Result<isize> {
        if let Some(hwnd) = *self.surface.lock().unwrap() {
            return Ok(hwnd);
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        // Created on the UI thread, which pumps its messages.
        self.app.run_on_main_thread(move || {
            let _ = tx.send(surface::create().map_err(|e| e.to_string()));
        })?;
        let hwnd = rx.await?.map_err(anyhow::Error::msg)?;
        *self.surface.lock().unwrap() = Some(hwnd);
        Ok(hwnd)
    }

    /// `rect` is in CSS pixels of the page; the webview fills the window's client area.
    fn place(self: &Arc<Self>, rect: Option<(f64, f64, f64, f64)>) -> anyhow::Result<()> {
        *self.rect.lock().unwrap() = rect;
        let Some(hwnd) = *self.surface.lock().unwrap() else {
            // The surface is created on first load; place it as soon as it exists.
            if rect.is_some() {
                let this = self.clone();
                tauri::async_runtime::spawn(async move {
                    if this.ensure_surface().await.is_ok() {
                        let _ = this.reposition();
                    }
                });
            }
            return Ok(());
        };
        if rect.is_none() {
            self.app.run_on_main_thread(move || surface::place(hwnd, 0, None))?;
            return Ok(());
        }
        self.reposition()
    }

    /// Follow the app window: called after page rect changes and on window move/resize/focus.
    /// The surface covers the whole client area (painted in the page's background colour), so no
    /// part of the transparent app window ever shows the desktop; the picture is placed inside the
    /// player's rectangle with mpv's video margins.
    pub fn reposition(&self) -> anyhow::Result<()> {
        let (Some(hwnd), Some(_)) = (*self.surface.lock().unwrap(), *self.rect.lock().unwrap()) else {
            return Ok(());
        };
        let window = self.app.get_webview_window("main").context("no main window")?;
        if window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(true) {
            self.app.run_on_main_thread(move || surface::place(hwnd, 0, None))?;
            return Ok(());
        }
        let app = window.hwnd()?.0 as isize;
        let origin = window.inner_position()?;
        let size = window.inner_size()?;
        let pixels = (origin.x, origin.y, size.width as i32, size.height as i32);
        self.app.run_on_main_thread(move || surface::place(hwnd, app, Some(pixels)))?;
        Ok(())
    }

    /// Margins as fractions of the client area, from the player's CSS-pixel rectangle.
    fn margins(&self, (x, y, w, h): (f64, f64, f64, f64)) -> anyhow::Result<[(&'static str, f64); 4]> {
        let window = self.app.get_webview_window("main").context("no main window")?;
        let scale = window.scale_factor()?;
        let size = window.inner_size()?;
        let (vw, vh) = (size.width as f64 / scale, size.height as f64 / scale);
        let clamp = |v: f64| v.clamp(0.0, 1.0);
        Ok([
            ("video-margin-ratio-left", clamp(x / vw)),
            ("video-margin-ratio-top", clamp(y / vh)),
            ("video-margin-ratio-right", clamp(1.0 - (x + w) / vw)),
            ("video-margin-ratio-bottom", clamp(1.0 - (y + h) / vh)),
        ])
    }

    pub fn hide_surface(&self) {
        if let Some(hwnd) = *self.surface.lock().unwrap() {
            let _ = self.app.run_on_main_thread(move || surface::place(hwnd, 0, None));
        }
    }
}
