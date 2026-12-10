# Changelog

Desktop app releases. Each version's section becomes its GitHub release notes, so write it for
the people installing the app.

## [0.3.0] - 2026-12-10

### Downloads

- **Windows 10 and 11:** `A.D.MAX_0.3.0_x64-setup.exe`.
- **macOS 12 or later, Apple Silicon:** `A.D.MAX_0.3.0_aarch64.dmg`. The app isn't signed yet: the first time, right-click the app and choose Open.
- **Linux:** the `.AppImage` (make it executable and run it) or the `.deb` for Debian and Ubuntu.

If you have 0.2.0, the app updates itself to this version.

### What's new

- **Smoother and lighter.** Moving between pages no longer rebuilds the navigation bar and
  background, and the current page stays on screen until the next one is ready. The home page
  does far less work while the featured title rotates, and the network carousel rests when idle.
  Fewer live blur effects run while you scroll, so the app uses less GPU.
- **One glass everywhere.** Menus, the quality picker, search, dialogs, notifications and the
  navigation bar all use the same dark glass as the Sources panel. The grainy frosted look is gone.
- **The navigation bar no longer shakes.** Nothing in it moves on hover now: the item under the
  pointer comes up to full white while the others step back.
- **New icons** throughout the app, drawn with a finer, more even line.
- Artwork stays still on hover: no zoom or lift, just a brighter image with a fine outline.
- On the home page, "One more episode. A whole new world." sits in its own card.

## [0.2.0] - 2026-12-10

### Downloads

- **Windows 10 and 11:** `A.D.MAX_0.2.0_x64-setup.exe`.
- **macOS 12 or later, Apple Silicon:** `A.D.MAX_0.2.0_aarch64.dmg`. The app isn't signed yet: the first time, right-click the app and choose Open.
- **Linux:** the `.AppImage` (make it executable and run it) or the `.deb` for Debian and Ubuntu.

If you have 0.1.0, install this version once by hand. From now on the app updates itself.

### What's new

- **Automatic updates.** The app checks for a new version when it starts and every few hours,
  downloads it in the background, and shows what changed. Restart to update right away, or it
  installs when you close the app. On Linux this works with the AppImage; the `.deb` doesn't update itself.
- The colour from the artwork now fills the whole page as you scroll, on every page, instead of
  fading to black below the top. It's a little more vivid too.
- Sharper hero artwork on large and high-resolution screens, at about the same download size.
- Player settings use the same dark glass as the Sources panel.
- A quieter navigation bar: items brighten with a thin underline on hover, and the logo no longer moves.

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
