// Writes latest.json, the feed the desktop app's updater reads (src-tauri/tauri.conf.json →
// plugins.updater.endpoints). Run by the release workflow after all platforms have uploaded.
//   node scripts/updater-manifest.mjs <tag> <dir with the release's .sig files> <notes.md> <out>
// Built here once, rather than by each build job, so parallel jobs can't overwrite each other's entry.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [tag, sigDir, notesFile, out] = process.argv.slice(2);
const repo = process.env.GITHUB_REPOSITORY;
if (!tag || !sigDir || !notesFile || !out || !repo) {
  console.error('usage: GITHUB_REPOSITORY=owner/name node scripts/updater-manifest.mjs <tag> <sig dir> <notes.md> <out>');
  process.exit(1);
}

// Which installer each platform updates with: the NSIS installer, the zipped macOS app, the AppImage.
// A copy installed from the .deb asks for linux-x86_64-deb first and can only install a .deb.
const PLATFORMS = [
  { key: 'windows-x86_64', match: (name) => /_x64-setup\.exe$/.test(name) },
  { key: 'darwin-aarch64', match: (name) => /aarch64\.app\.tar\.gz$/.test(name) },
  { key: 'linux-x86_64', match: (name) => /_amd64\.AppImage$/.test(name) },
  // Optional: without it, .deb installs fall back to the AppImage entry, which they can't install.
  { key: 'linux-x86_64-deb', match: (name) => /_amd64\.deb$/.test(name), optional: true },
];

const platforms = {};
for (const file of readdirSync(sigDir).filter((name) => name.endsWith('.sig'))) {
  const asset = file.slice(0, -'.sig'.length);
  const platform = PLATFORMS.find((p) => p.match(asset));
  if (!platform) continue;
  platforms[platform.key] = {
    signature: readFileSync(join(sigDir, file), 'utf8').trim(),
    url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(asset)}`,
  };
}

const missing = PLATFORMS.filter((p) => !p.optional && !platforms[p.key]).map((p) => p.key);
if (missing.length) {
  console.error(`No signed build for: ${missing.join(', ')}`);
  process.exit(1);
}

const manifest = {
  version: tag.replace(/^desktop-v/, ''),
  notes: readFileSync(notesFile, 'utf8').trim(),
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(`latest.json for ${manifest.version}: ${Object.keys(platforms).join(', ')}`);
