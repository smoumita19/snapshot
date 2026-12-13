// Every path and setting the app uses, in one place.
// Data that belongs to the user (logins, Python tools) lives in the project root, outside src/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PORT = Number(process.env.PORT) || 3000;
export const HOST = '127.0.0.1'; // localhost only: the server fetches arbitrary URLs on request
export const PUBLIC_DIR = path.join(ROOT, 'public');

// Signed-in browser profile (treat like a password store; never commit it).
export const PROFILE_DIR = process.env.SNAPSHOT_PROFILE || path.join(ROOT, 'browser-profile');
export const SITES_FILE = path.join(ROOT, 'signed-in-sites.json');
export const SESSION_COOKIES_FILE = path.join(PROFILE_DIR, 'snapshot-session-cookies.json');

// Transcription tools, installed by `npm run setup`.
export const VENV_DIR = path.join(ROOT, '.venv');
export const PYTHON = path.join(VENV_DIR, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
export const YTDLP = path.join(ROOT, '.tools', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
export const WHISPER_SCRIPT = path.join(ROOT, 'src', 'transcribe', 'whisper_transcribe.py');

export const VIEWPORT = { width: 1440, height: 900 };
