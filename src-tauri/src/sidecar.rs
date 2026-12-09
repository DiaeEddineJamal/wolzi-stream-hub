//! Runs the existing TypeScript playback server (`server/*.ts`, bundled to one file) on a bundled
//! Node runtime. Source discovery depends on a JavaScript-only SDK, so it stays in Node; the sidecar
//! only listens on loopback and is reached through the app's own server.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{bail, Context};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

#[derive(Clone)]
pub struct Sidecar {
    inner: Arc<Inner>,
}

struct Inner {
    port: Mutex<u16>,
    child: Mutex<Option<Child>>,
    restart: tokio::sync::Mutex<()>,
    node: PathBuf,
    script: PathBuf,
    temp: PathBuf,
}

#[cfg(windows)]
const NODE: &str = "node.exe";
#[cfg(not(windows))]
const NODE: &str = "node";

/// Tauri hands back `\\?\C:\...` paths on Windows, which Node cannot resolve a script from.
pub fn plain_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

impl Sidecar {
    pub async fn start(resource_dir: &Path, data_dir: &Path) -> anyhow::Result<Self> {
        let dir = plain_path(&resource_dir.join("sidecar"));
        let data_dir = plain_path(data_dir);
        let node = dir.join(NODE);
        let script = dir.join("server.mjs");
        if !node.exists() || !script.exists() {
            bail!("playback service files are missing from {}; reinstall the app", dir.display());
        }
        // node-tls-client keeps its native library in the temp folder. Point it at app data, seeded
        // with the copy shipped in the installer, so it never has to download it.
        let temp = data_dir.join("runtime");
        std::fs::create_dir_all(&temp)?;
        for entry in std::fs::read_dir(&dir)?.flatten() {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with("tls-client") && !temp.join(&name).exists() {
                let _ = std::fs::copy(entry.path(), temp.join(&name));
            }
        }
        let sidecar = Sidecar { inner: Arc::new(Inner { port: Mutex::new(0), child: Mutex::new(None), restart: tokio::sync::Mutex::new(()), node, script, temp }) };
        sidecar.spawn().await?;
        Ok(sidecar)
    }

    async fn spawn(&self) -> anyhow::Result<()> {
        let mut command = Command::new(&self.inner.node);
        command
            .arg("--max-old-space-size=256")
            .arg(&self.inner.script)
            .current_dir(self.inner.script.parent().unwrap_or(&self.inner.temp))
            .env("TMP", &self.inner.temp)
            .env("TEMP", &self.inner.temp)
            .env("TMPDIR", &self.inner.temp)
            .env("NODE_ENV", "production")
            // The sidecar exits when this pipe closes, so it never outlives the app, even after a crash.
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn().context("could not start the playback service")?;
        let stdout = child.stdout.take().context("no sidecar output")?;
        let mut lines = BufReader::new(stdout).lines();
        let port = tokio::time::timeout(Duration::from_secs(20), async {
            while let Some(line) = lines.next_line().await? {
                if let Some(port) = line.strip_prefix("ADMAX_SIDECAR_PORT=") {
                    return Ok::<u16, anyhow::Error>(port.trim().parse()?);
                }
            }
            bail!("playback service exited during startup")
        })
        .await
        .context("playback service did not start in time")??;
        // Keep draining stdout so a chatty library can never block the sidecar on a full pipe.
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
        *self.inner.port.lock().unwrap() = port;
        *self.inner.child.lock().unwrap() = Some(child);
        tracing::info!(port, "playback service ready");
        Ok(())
    }

    /// Port of a live sidecar, restarting it first if it has exited (a dependency can call `process.exit`).
    pub async fn port(&self) -> anyhow::Result<u16> {
        let _restart = self.inner.restart.lock().await;
        let alive = {
            let mut child = self.inner.child.lock().unwrap();
            matches!(child.as_mut().map(|c| c.try_wait()), Some(Ok(None)))
        };
        if !alive {
            tracing::warn!("playback service stopped; restarting");
            self.spawn().await?;
        }
        Ok(*self.inner.port.lock().unwrap())
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.inner.child.lock().unwrap().take() {
            let _ = child.start_kill();
        }
    }
}
