# Changelog

Desktop app releases. Each version's section becomes its GitHub release notes, so write it for
the people installing the app.

## [0.1.0] - 2026-12-09

First desktop release of A&D MAX, for Windows, macOS (Apple Silicon) and Linux.

### Downloads

- **Windows 10 and 11:** `A.D.MAX_0.1.0_x64-setup.exe`. Installs for your user only, no admin rights needed.
- **macOS 12 or later, Apple Silicon:** `A.D.MAX_0.1.0_aarch64.dmg`. The app isn't signed yet: the first time, right-click the app and choose Open.
- **Linux:** the `.AppImage` (make it executable and run it) or the `.deb` for Debian and Ubuntu.

### What's in it

- Movies, series and anime from your add-ons and the built-in sources, in a desktop window with
  your sign-in, list, history and resume points kept between launches.
- Torrent sources play directly in the app, without installing Stremio Service.
- **Windows:** a built-in mpv player handles files the browser engine can't, such as MKV with
  AC3, DTS or TrueHD audio, HEVC and AVI, with the app's own controls on top.
- **Windows:** subtitles are re-timed to the dialogue automatically when they drift.
- A redesigned interface: page backgrounds take their colour from the artwork, panels and menus
  use Windows 11-style glass, and title details read as one compact line.

### Known limits

- On macOS and Linux, video plays in the system webview, so some MKV and HEVC files won't play
  there yet; pick another source if one fails.
- Subtitles embedded in a video file are not re-timed.
- macOS builds are for Apple Silicon only.
