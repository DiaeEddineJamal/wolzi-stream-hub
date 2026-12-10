// Builds everything the desktop app ships besides the Rust binary:
//  1. the React UI (dist/, embedded into the executable by Tauri)
//  2. src-tauri/resources/sidecar/: server.mjs (our server/*.ts compiled), the Node runtime,
//     and the runtime packages it imports, pruned to this platform.
// Run through `npm run desktop:prepare` (Tauri calls it before every build).
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'src-tauri', 'resources', 'sidecar');

function readEnv() {
  const env = {};
  for (const file of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = /^\s*([\w.]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (match && !line.trimStart().startsWith('#')) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return { ...env, ...process.env };
}

console.log('› Building the UI');
// Media goes through the app's own relay (the sidecar), never the website's external one.
execSync('npm run build', { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_MEDIA_RELAY_URL: '' } });

console.log('› Compiling the playback service');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const env = readEnv();
await build({
  entryPoints: [join(root, 'desktop', 'sidecar.ts')],
  outfile: join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  minify: true,
  legalComments: 'none',
  tsconfig: join(root, 'tsconfig.app.json'),
  alias: { '@': join(root, 'src') },
  define: {
    __TMDB_API_KEY__: JSON.stringify(env.TMDB_API_KEY || env.VITE_TMDB_API_KEY || ''),
    __WYZIE_API_KEY__: JSON.stringify(env.WYZIE_API_KEY || ''),
  },
  logLevel: 'warning',
});

console.log('› Copying runtime packages');
// Every package server.mjs imports, plus their dependencies, copied from the hoisted node_modules.
const bundleText = readFileSync(join(out, 'server.mjs'), 'utf8');
const imported = new Set([...bundleText.matchAll(/(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g)]
  .map(m => m[1]).filter(name => !name.startsWith('node:'))
  .map(name => name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]));
const builtin = new Set(['fs', 'path', 'os', 'http', 'https', 'net', 'dns', 'zlib', 'url', 'crypto', 'stream', 'events', 'util', 'child_process', 'worker_threads', 'buffer', 'tls']);
const queue = [...imported].filter(name => !builtin.has(name));
const copied = new Set();
while (queue.length) {
  const name = queue.shift();
  if (copied.has(name)) continue;
  const source = join(root, 'node_modules', name);
  if (!existsSync(source)) throw new Error(`Missing runtime package ${name}; run npm ci`);
  copied.add(name);
  cpSync(source, join(out, 'node_modules', name), { recursive: true, dereference: true });
  const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  queue.push(...Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }).filter(dep => existsSync(join(root, 'node_modules', dep))));
}

// koffi ships native builds for every OS; keep only this one.
const koffiBuilds = join(out, 'node_modules', 'koffi', 'build', 'koffi');
if (existsSync(koffiBuilds)) {
  const keep = `${process.platform}_${process.arch}`;
  for (const dir of readdirSync(koffiBuilds)) if (dir !== keep) rmSync(join(koffiBuilds, dir), { recursive: true, force: true });
  for (const dir of ['src', 'vendor', 'doc']) rmSync(join(out, 'node_modules', 'koffi', dir), { recursive: true, force: true });
}
// Prebuilt native packages (e.g. @napi-rs/nice-linux-x64-musl) come in one package per OS, CPU and
// libc, and npm installs several. Keep only the one this build runs on: the others are dead weight,
// and Linux's AppImage packager aborts on binaries for a libc it can't resolve (musl).
const target = new RegExp(`-${process.platform}-${process.arch}(-gnu|-msvc)?$`);
const nativeVariant = /-(linux|darwin|win32|android|freebsd|openbsd|sunos)-(x64|arm64|arm|ia32|riscv64|ppc64|s390x)(-[a-z]+)*$/;
for (const name of copied) {
  const pkg = name.split('/').pop();
  if (nativeVariant.test(pkg) && !target.test(pkg)) rmSync(join(out, 'node_modules', name), { recursive: true, force: true });
}
writeFileSync(join(out, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));

// mpv plays what WebView2 cannot (MKV with AC3/DTS/TrueHD audio, HEVC without the Store codec,
// AVI…). Pinned build, verified by hash, downloaded once into src-tauri/resources/mpv/.
const MPV = {
  url: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261111/mpv-x86_64-20261111-git-bcde6b93cc.7z',
  sha256: 'f259b5fd4b5c395617c948a4fadcdf55bba1c5282fb7c13e88626b3f71072baf',
};
const mpvDir = join(root, 'src-tauri', 'resources', 'mpv');
if (process.platform === 'win32' && !existsSync(join(mpvDir, 'mpv.exe'))) {
  console.log('› Downloading mpv');
  const { createHash } = await import('node:crypto');
  const { tmpdir } = await import('node:os');
  const response = await fetch(MPV.url);
  if (!response.ok) throw new Error(`mpv download failed: HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(archive).digest('hex') !== MPV.sha256) throw new Error('mpv download does not match the pinned hash');
  const work = join(tmpdir(), `admax-mpv-${Date.now()}`);
  mkdirSync(join(work, 'x'), { recursive: true });
  writeFileSync(join(work, 'mpv.7z'), archive);
  // Windows 10+ tar (libarchive) reads 7z.
  execSync(`"${join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')}" -xf mpv.7z -C x`, { cwd: work, stdio: 'inherit' });
  mkdirSync(join(mpvDir, 'mpv'), { recursive: true });
  for (const file of ['mpv.exe', 'd3dcompiler_43.dll']) cpSync(join(work, 'x', file), join(mpvDir, file));
  cpSync(join(work, 'x', 'mpv', 'fonts.conf'), join(mpvDir, 'mpv', 'fonts.conf'));
  rmSync(work, { recursive: true, force: true });
}

// tauri.conf.json bundles resources/mpv/ on every platform; macOS and Linux play in the webview.
if (process.platform !== 'win32') {
  mkdirSync(mpvDir, { recursive: true });
  writeFileSync(join(mpvDir, 'README.txt'), 'mpv is bundled on Windows only. This build plays video in the system webview.\n');
}

console.log('› Copying the Node runtime');
cpSync(process.execPath, join(out, process.platform === 'win32' ? 'node.exe' : 'node'));

const size = dir => readdirSync(dir).reduce((total, name) => {
  const path = join(dir, name), info = statSync(path);
  return total + (info.isDirectory() ? size(path) : info.size);
}, 0);
console.log(`✓ Sidecar ready: ${[...copied].join(', ')} (${(size(out) / 1048576).toFixed(1)} MB before compression)`);
