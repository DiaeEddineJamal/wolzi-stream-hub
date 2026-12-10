// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod mpv;
#[cfg(not(windows))]
#[path = "mpv_unsupported.rs"]
mod mpv;
mod server;
mod sidecar;
mod torrent;
mod updater;
mod window;

use std::sync::Arc;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Fixed so the page origin (and with it localStorage: sign-in, settings, resume points) is the same
/// on every launch. Falls back to a random port only if something else already holds it.
const PREFERRED_PORT: u16 = 47630;

fn open_in_browser(url: &tauri::Url) {
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    // rundll32 takes the URL as one argument: no shell parsing of `&` or quotes.
    #[cfg(windows)]
    let _ = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url.as_str()]).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(url.as_str()).spawn();
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "warn,admax_desktop=info".into()))
        .init();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let data_dir = app.path().app_local_data_dir()?;
            let resource_dir = app.path().resource_dir()?;
            std::fs::create_dir_all(&data_dir)?;

            let listener = std::net::TcpListener::bind(("127.0.0.1", PREFERRED_PORT))
                .or_else(|_| std::net::TcpListener::bind(("127.0.0.1", 0)))?;
            listener.set_nonblocking(true)?;
            let port = listener.local_addr()?.port();
            if port != PREFERRED_PORT {
                tracing::warn!(port, "preferred port busy; saved sign-in and settings will not carry over this session");
            }

            let sidecar = tauri::async_runtime::block_on(sidecar::Sidecar::start(&resource_dir, &data_dir))?;
            let torrents = Arc::new(torrent::Torrents::new(data_dir.join("torrent-cache")));
            let player = mpv::Mpv::new(handle.clone(), &resource_dir, port);
            app.manage(sidecar.clone());
            app.manage(player.clone());
            let updates = updater::Updater::new(handle.clone());
            app.manage(updates.clone());
            updates.watch();

            let state = server::AppState::new(handle.clone(), port, sidecar, torrents, player, updates);
            tauri::async_runtime::spawn(async move {
                let listener = tokio::net::TcpListener::from_std(listener).expect("listener");
                if let Err(error) = server::serve(listener, state).await {
                    tracing::error!(%error, "local server stopped");
                }
            });

            let url: tauri::Url = format!("http://127.0.0.1:{port}/").parse()?;
            let own_origin = url.origin();
            // The page sends formats the webview cannot decode to mpv only where mpv is built in.
            let init = if cfg!(windows) { "window.__ADMAX_DESKTOP__=true;window.__ADMAX_MPV__=true;" } else { "window.__ADMAX_DESKTOP__=true;" };
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("A&D MAX")
                .inner_size(1280.0, 800.0)
                .min_inner_size(900.0, 560.0)
                .center()
                // The page draws its own transparent title bar (src/components/desktop/DesktopTitleBar.tsx).
                .decorations(false)
                .shadow(true)
                .initialization_script(init)
                .on_navigation(move |target| {
                    // Keep the app window on the app; everything else opens in the user's browser.
                    if target.origin() == own_origin || target.scheme() == "about" || target.scheme() == "data" || target.scheme() == "blob" {
                        return true;
                    }
                    open_in_browser(target);
                    false
                })
                .on_new_window(|target, _| {
                    open_in_browser(&target);
                    tauri::webview::NewWindowResponse::Deny
                });
            // Transparent webview (the window itself stays opaque black): mpv's video surface sits
            // underneath and shows through wherever the page clears its background.
            #[cfg(windows)]
            let builder = builder.background_color(tauri::window::Color(0, 0, 0, 0)).transparent(true);
            builder.build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build A&D MAX");

    app.run(|handle, event| {
        // The video window sits behind the app window and has to follow it.
        if let RunEvent::WindowEvent { label, event, .. } = &event {
            if label == "main" {
                if let Some(player) = handle.try_state::<Arc<mpv::Mpv>>() {
                    match event {
                        tauri::WindowEvent::Moved(_)
                        | tauri::WindowEvent::Resized(_)
                        | tauri::WindowEvent::Focused(_)
                        | tauri::WindowEvent::ScaleFactorChanged { .. } => {
                            let _ = player.reposition();
                        }
                        tauri::WindowEvent::Destroyed => player.hide_surface(),
                        _ => {}
                    }
                }
            }
        }
        if let RunEvent::Exit = event {
            // Installs a downloaded update; it stops the sidecar and mpv first.
            if let Some(updates) = handle.try_state::<Arc<updater::Updater>>() {
                updates.install_on_exit();
            }
            if let Some(sidecar) = handle.try_state::<sidecar::Sidecar>() {
                sidecar.stop();
            }
            if let Some(player) = handle.try_state::<Arc<mpv::Mpv>>() {
                player.stop_process();
            }
        }
    });
}
