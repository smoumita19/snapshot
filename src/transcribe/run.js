// Child-process helper for yt-dlp, ffmpeg and the Whisper script.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

/** Path to the bundled ffmpeg binary (ffmpeg-static), or null if it isn't installed. */
export let FFMPEG = null;
try { FFMPEG = createRequire(import.meta.url)('ffmpeg-static'); } catch { /* optional */ }

/**
 * Run a command and resolve with its stdout. `onLine` gets each stdout line as it arrives.
 * On failure, rejects with the last "ERROR: …" line from stderr (yt-dlp style) or the last line.
 */
export function run(cmd, args, onLine, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...extraEnv }, windowsHide: true });
    let out = '';
    let err = '';
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      out += d;
      if (!onLine) return;
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (onLine && buf) onLine(buf);
      if (code === 0) return resolve(out);
      const msg = (err.match(/ERROR: .*/g) || []).pop() || err.trim().split('\n').pop() || `exit code ${code}`;
      reject(new Error(msg.replace(/^ERROR:\s*/, '')));
    });
  });
}
