//! Automatic updates from GitHub Releases.
//!
//! The app checks the release feed (latest.json, see .github/workflows/desktop-release.yml) at launch
//! and every few hours, downloads a newer signed build in the background, then the page shows its
//! changelog with "Restart now". If the user picks "Later", the update installs when the app closes.
//! The page reads the state over HTTP (`GET /desktop/update`) like the other desktop routes.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::Manager;
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Clone, Serialize)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum Status {
    Idle,
    Downloading { version: String, notes: String, progress: f64 },
    Ready { version: String, notes: String },
    Installing,
}

pub struct Updater {
    app: tauri::AppHandle,
    status: Mutex<Status>,
    downloaded: Mutex<Option<(Update, Vec<u8>)>>,
}

impl Updater {
    pub fn new(app: tauri::AppHandle) -> Arc<Self> {
        Arc::new(Updater { app, status: Mutex::new(Status::Idle), downloaded: Mutex::new(None) })
    }

    pub fn status(&self) -> Status {
        self.status.lock().unwrap().clone()
    }

    /// Checks now and then on a timer for as long as the app runs.
    pub fn watch(self: &Arc<Self>) {
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                if let Err(error) = this.check().await {
                    tracing::warn!(%error, "update check failed");
                    let mut status = this.status.lock().unwrap();
                    if matches!(*status, Status::Downloading { .. }) {
                        *status = Status::Idle;
                    }
                }
                tokio::time::sleep(CHECK_EVERY).await;
            }
        });
    }

    async fn check(&self) -> anyhow::Result<()> {
        // One download per run: a ready update waits for a restart or for the app to close.
        if !matches!(self.status(), Status::Idle) {
            return Ok(());
        }
        let Some(update) = self.app.updater()?.check().await? else {
            return Ok(());
        };
        // Installed from the .deb: only a .deb can replace it. If the release has none, skip it rather
        // than download an AppImage that would fail to install.
        #[cfg(target_os = "linux")]
        if matches!(tauri::utils::platform::bundle_type(), Some(tauri::utils::config::BundleType::Deb))
            && !update.download_url.path().ends_with(".deb")
        {
            return Ok(());
        }
        let version = update.version.clone();
        let notes = update.body.clone().unwrap_or_default();
        tracing::info!(%version, "downloading update");
        *self.status.lock().unwrap() = Status::Downloading { version: version.clone(), notes: notes.clone(), progress: 0.0 };
        let mut received = 0usize;
        let bytes = update
            .download(
                |chunk, total| {
                    received += chunk;
                    if let Some(total) = total.filter(|t| *t > 0) {
                        let progress = (received as f64 / total as f64).min(1.0);
                        if let Status::Downloading { progress: p, .. } = &mut *self.status.lock().unwrap() {
                            *p = progress;
                        }
                    }
                },
                || {},
            )
            .await?;
        *self.downloaded.lock().unwrap() = Some((update, bytes));
        *self.status.lock().unwrap() = Status::Ready { version, notes };
        Ok(())
    }

    /// "Restart now": install the downloaded build and start it.
    pub fn install_now(&self) -> anyhow::Result<()> {
        match self.install(true) {
            // Windows: the installer has already taken over, closed the app, and starts it again when done.
            Ok(true) => self.app.restart(),
            Ok(false) => anyhow::bail!("no update is ready"),
            Err(error) => {
                // The sidecar and mpv are already stopped and can't be started again in place: relaunch to
                // bring them back. The update stays on the server and is offered again.
                tracing::warn!(%error, "update install failed; relaunching");
                self.app.restart()
            }
        }
    }

    /// The app is closing: install a downloaded update so the next launch runs it. Nothing reopens.
    pub fn install_on_exit(&self) {
        if let Err(error) = self.install(false) {
            tracing::warn!(%error, "update install on exit failed");
        }
    }

    fn install(&self, restart: bool) -> anyhow::Result<bool> {
        let Some((update, bytes)) = self.downloaded.lock().unwrap().take() else {
            return Ok(false);
        };
        let previous = self.status();
        *self.status.lock().unwrap() = Status::Installing;
        // The bundled Node and mpv run from the install folder; the installer can't replace them while they run.
        if let Some(sidecar) = self.app.try_state::<crate::sidecar::Sidecar>() {
            sidecar.stop();
        }
        if let Some(player) = self.app.try_state::<Arc<crate::mpv::Mpv>>() {
            player.stop_process();
        }
        // Windows only: whether the installer starts the app again when it finishes.
        let update = update.restart_after_install(restart);
        if let Err(error) = update.install(&bytes) {
            *self.downloaded.lock().unwrap() = Some((update, bytes));
            *self.status.lock().unwrap() = previous;
            return Err(error.into());
        }
        Ok(true)
    }
}
