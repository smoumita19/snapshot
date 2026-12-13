// One-time setup: Chromium for page capture, and a local Python environment
// (.venv) with faster-whisper, plus yt-dlp (.tools), for video transcripts.
// Run it again to update yt-dlp, for example when YouTube stops working.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { YTDLP } from '../src/config.js';

// Run from the project root, whatever directory this was started in.
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const win = process.platform === 'win32';
const venvPython = win ? '.venv\\Scripts\\python.exe' : '.venv/bin/python';

function step(title, cmd, args) {
  console.log(`\n> ${title}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: win });
  if (r.status !== 0) {
    console.error(`\nFailed: ${title}`);
    process.exit(r.status || 1);
  }
}

step('Installing Chromium for page capture', 'npx', ['playwright', 'install', 'chromium']);

if (!existsSync(venvPython)) {
  const py = [win ? 'python' : 'python3', 'python'].find(
    (p) => spawnSync(p, ['--version'], { shell: win }).status === 0
  );
  if (!py) {
    console.error('\nPython 3.9+ is needed for video transcripts. Install it from https://www.python.org and run "npm run setup" again.');
    process.exit(1);
  }
  step('Creating Python environment (.venv)', py, ['-m', 'venv', '.venv']);
}
step('Installing faster-whisper', venvPython, ['-m', 'pip', 'install', '--upgrade', 'faster-whisper']);

try {
  await installYtDlp();
} catch (err) {
  console.error(`\nFailed: Downloading yt-dlp (${err.message})`);
  process.exit(1);
}

/** The official standalone build: it brings its own Python, so the system's version doesn't matter. */
async function installYtDlp() {
  console.log('\n> Downloading the latest yt-dlp');
  const asset = win ? 'yt-dlp.exe'
    : process.platform === 'darwin' ? 'yt-dlp_macos'
    : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
  const download = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return Buffer.from(await res.arrayBuffer());
  };
  // Pin both downloads to one release, in case a new one is published in between.
  const latest = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest', { redirect: 'manual' });
  const tag = latest.headers.get('location')?.split('/').pop();
  if (!tag) throw new Error('could not find the latest release');
  const base = `https://github.com/yt-dlp/yt-dlp/releases/download/${tag}`;
  const sums = (await download(`${base}/SHA2-256SUMS`)).toString();
  const expected = sums.split('\n').map((l) => l.trim().split(/\s+/)).find(([, name]) => name === asset)?.[0];
  const file = await download(`${base}/${asset}`);
  if (!expected || createHash('sha256').update(file).digest('hex') !== expected) throw new Error('checksum does not match');
  mkdirSync(path.dirname(YTDLP), { recursive: true });
  writeFileSync(`${YTDLP}.new`, file, { mode: 0o755 });
  renameSync(`${YTDLP}.new`, YTDLP);
  console.log(`yt-dlp ${tag} installed`);
}

console.log('\nSetup complete. Start the app with "npm start".');
