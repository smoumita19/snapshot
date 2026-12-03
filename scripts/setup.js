// One-time setup: Chromium for page capture, and a local Python environment
// (.venv) with yt-dlp + faster-whisper for video transcripts.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
step('Installing yt-dlp and faster-whisper', venvPython, ['-m', 'pip', 'install', '--upgrade', 'yt-dlp', 'faster-whisper']);

console.log('\nSetup complete. Start the app with "npm start".');
