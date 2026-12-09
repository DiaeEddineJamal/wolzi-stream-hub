# A&D MAX desktop app (Windows first)

A Tauri 2 app that shows the same React UI as the website and runs everything playback needs on the
user's own computer. Users install nothing else: no Stremio Service, no Node, no codecs.

## How it fits together

```
ADMAX.exe (Rust, src-tauri/)
├─ window: WebView2 showing http://127.0.0.1:47630  (the built UI, embedded in the exe)
├─ local server on 127.0.0.1:47630 (src-tauri/src/server.rs)
│   ├─ /api/playback/*         → Node sidecar (same handlers as the website's Vercel functions)
│   ├─ /streaming-service/*    → Stremio-Service-compatible API the UI already auto-detects
│   │    ├─ /{infoHash}/{file} → built-in torrent engine (librqbit, src-tauri/src/torrent.rs)
│   │    └─ /proxy/...         → the sidecar's header relay
│   └─ everything else         → the UI (client-side routes get index.html)
└─ Node sidecar (src-tauri/src/sidecar.rs → desktop/sidecar.ts)
    source discovery, subtitles and the media relay, reusing server/*.ts unchanged
```

- The port is fixed so localStorage (sign-in, settings, resume points) survives restarts.
- Requests from other websites or hostnames are refused (`local_only` in server.rs).
- The sidecar exits when the app does, even after a crash, and restarts itself if it dies.
- The torrent cache lives in `%LOCALAPPDATA%\ma.admax.desktop\torrent-cache` and is cleared on each launch.
- `window.__ADMAX_DESKTOP__` is set before the page loads; the UI uses it to try direct playback
  before format conversion.

## Build

Needs Node, Rust (rustup, MSVC toolchain) and the Visual Studio C++ Build Tools.

```powershell
npm ci
npm run desktop:build
```

The installer lands in `src-tauri/target/release/bundle/nsis/`. `npm run desktop:prepare` (run
automatically by the build) builds the UI and assembles `src-tauri/resources/sidecar/`.

For a quick local run without the installer: `npm run desktop:prepare`, then `cargo run` in `src-tauri/`.

## Not done yet

- Format conversion (`/hlsv2`) returns 501; mpv plays what WebView2 cannot instead.
- Subtitle auto-sync does not re-time subtitles embedded in the file (mpv or WebView2).
- Subtitles the viewer uploads (blob: URLs) are not passed to mpv.
- Code signing, auto-update, macOS and Linux builds.

## mpv playback

MKV/AVI/TS files, torrents, and anything the WebView2 `<video>` fails on are played by mpv
(`src-tauri/resources/mpv/mpv.exe`, downloaded and checksum-checked by `desktop:prepare`).

Subtitle auto-sync with mpv: an `@admaxspeech` audio filter reads a copy of the audio and measures
voice-band loudness; the app streams it to the page, which aligns the downloaded subtitle and
applies the result as `sub-delay`/`sub-speed`. It waits for about 10 spoken lines and leaves timing
alone rather than guess.

- mpv draws into a borderless window kept directly behind the app window
  (`src-tauri/src/mpv.rs`). The app window and the page are transparent over the player, and the
  page cuts a player-shaped hole in any backdrop behind it, so the website's own controls stay on top.
- `src/lib/mpv-media.ts` makes mpv look like an `HTMLVideoElement` to the player controls:
  commands go to `POST /desktop/mpv`, state comes back over `GET /desktop/mpv/events` (SSE).
- Audio and subtitle menus map to mpv's tracks; caption size, colour, position and delay map to
  mpv's `sub-*` properties.

## Title bar

The native title bar is off. `src/components/desktop/DesktopTitleBar.tsx` draws a transparent one:
a menu on the left (keep on top, full screen, interface size, add-ons, history, help, reload) and
window controls on the right, calling `POST /desktop/window` (`src-tauri/src/window.rs`).
Player full screen also makes the window full screen. F11 toggles it.
