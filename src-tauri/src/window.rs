//! Window controls for the page's own title bar (the native one is turned off for a seamless look).
//! The page is a plain web origin without Tauri IPC, so it calls these over the local server.

use anyhow::Context;
use serde::{Deserialize, Serialize};
use tauri::Manager;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
pub enum Op {
    Minimize,
    ToggleMaximize,
    Close,
    /// Sent on mouse-down in the title bar; Windows then moves the window while the button is held.
    Drag,
    Fullscreen { value: bool },
    AlwaysOnTop { value: bool },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    maximized: bool,
    fullscreen: bool,
    always_on_top: bool,
}

fn main_window(app: &tauri::AppHandle) -> anyhow::Result<tauri::WebviewWindow> {
    app.get_webview_window("main").context("no main window")
}

pub fn handle(app: &tauri::AppHandle, op: Op) -> anyhow::Result<()> {
    let window = main_window(app)?;
    match op {
        Op::Minimize => window.minimize()?,
        Op::ToggleMaximize => {
            if window.is_maximized()? {
                window.unmaximize()?
            } else {
                window.maximize()?
            }
        }
        Op::Close => window.close()?,
        Op::Drag => window.start_dragging()?,
        Op::Fullscreen { value } => window.set_fullscreen(value)?,
        Op::AlwaysOnTop { value } => window.set_always_on_top(value)?,
    }
    Ok(())
}

pub fn state(app: &tauri::AppHandle) -> anyhow::Result<State> {
    let window = main_window(app)?;
    Ok(State {
        maximized: window.is_maximized()?,
        fullscreen: window.is_fullscreen()?,
        always_on_top: window.is_always_on_top()?,
    })
}
