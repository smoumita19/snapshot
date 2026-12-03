// Locate the user's installed Google Chrome, and build a user agent that matches it.
// Real Chrome (rather than Playwright's bundled Chromium) is what makes sign-ins and
// "verify you are human" checks work.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const CHROME_EXE = findChrome();

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const env = process.env;
  const candidates = process.platform === 'win32'
    ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
        .filter(Boolean).map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome'];
  return candidates.find((p) => existsSync(p)) || null;
}

/** A normal (non-"HeadlessChrome") user agent matching the installed Chrome version. */
export function userAgent() {
  let version = '131.0.0.0';
  if (CHROME_EXE) {
    try {
      const v = readdirSync(path.dirname(CHROME_EXE)).filter((d) => /^\d+\.\d+\.\d+\.\d+$/.test(d)).sort(
        (a, b) => b.split('.').map(Number).reduce((r, n, i) => r || n - a.split('.').map(Number)[i], 0)
      )[0];
      if (v) version = v.split('.')[0] + '.0.0.0';
    } catch { /* keep default */ }
  }
  const os = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
}
