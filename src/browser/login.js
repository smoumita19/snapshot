// "Pages behind a login": open the user's real Chrome as a normal window on the app's
// profile, let them sign in by hand, and keep the login for the headless browser.
//
// The window is not remote-controlled. It is started with --remote-debugging-port only so
// we can read its cookies (cdp.js), which we do every few seconds and once more when the
// user clicks "I'm signed in". That way closing the window with X also keeps the login.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PROFILE_DIR, SITES_FILE } from '../config.js';
import { normalizeUrl, hostLabel } from '../util.js';
import { CHROME_EXE } from './chrome.js';
import { blockContext, closeContext, activeJobs } from './context.js';
import { browserWsUrl, cdpSession } from './cdp.js';
import { mergeSessionCookies } from './cookies.js';

const SAVE_EVERY_MS = 3000;
const BUSY = 'A capture or transcript is still running. Try again when it has finished.';

let loginProcess = null;
let loginUrl = null;
let loginCancelled = false;
let pendingSiteWrite = Promise.resolve();
let saving = Promise.resolve();

export async function startLogin(rawUrl) {
  const url = normalizeUrl(rawUrl);
  if (loginProcess) throw new Error('A sign-in window is already open.');
  if (activeJobs()) throw new Error(BUSY);

  await closeContext();
  blockContext('A sign-in window is open. Finish signing in and click "I\'m signed in", then try again.');
  try {
    await fs.mkdir(PROFILE_DIR, { recursive: true });
    await fs.rm(path.join(PROFILE_DIR, 'DevToolsActivePort'), { force: true });
  } catch (err) {
    blockContext(null);
    throw err;
  }

  const proc = spawn(CHROME_EXE || chromium.executablePath(), [
    `--user-data-dir=${PROFILE_DIR}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-crash-restore-bubble',
    url,
  ], { stdio: 'ignore', windowsHide: false });
  loginProcess = proc;
  loginUrl = url;
  loginCancelled = false;

  const poll = setInterval(() => { saveSessionCookies().catch(() => {}); }, SAVE_EVERY_MS);
  const ended = () => {
    clearInterval(poll);
    if (loginProcess !== proc) return;
    loginProcess = null;
    loginUrl = null;
    blockContext(null);
    // List the site once the window is closed, unless the user pressed Cancel.
    if (!loginCancelled) pendingSiteWrite = rememberSite(hostLabel(url)).catch(() => {});
  };
  proc.on('exit', ended);
  proc.on('error', ended);
  return { url };
}

/** "I'm signed in": save the session cookies, then close the window cleanly. */
export async function finishLogin() {
  const proc = loginProcess;
  if (!proc) return;
  try {
    await saveSessionCookies({ close: true });
  } catch (err) {
    console.error('Could not read cookies from the sign-in window:', err.message);
    stopLogin();
  }
  await waitForExit(proc, 10000);
}

/** Close the sign-in window (like clicking X, so Chrome saves its cookies); force it if needed. */
export function stopLogin({ cancel = false } = {}) {
  const proc = loginProcess;
  if (!proc) return Promise.resolve();
  if (cancel) loginCancelled = true;
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(proc.pid)], { stdio: 'ignore' });
  else proc.kill('SIGTERM');
  return waitForExit(proc, 8000);
}

export async function sessionStatus() {
  await pendingSiteWrite;
  return {
    loginOpen: !!loginProcess,
    loginUrl,
    sites: await readSites(),
    browser: CHROME_EXE ? 'Google Chrome' : 'Chromium',
  };
}

/** Forget every login: delete the whole profile. */
export async function signOutAll() {
  if (loginProcess) throw new Error('Close the sign-in window first.');
  if (activeJobs()) throw new Error(BUSY);
  await closeContext();
  await fs.rm(PROFILE_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  await fs.rm(SITES_FILE, { force: true });
}

// ------------------------------------------------------------ internals

/** Copy the window's session cookies to disk; optionally close the window. One at a time. */
function saveSessionCookies({ close = false } = {}) {
  saving = saving.catch(() => {}).then(async () => {
    if (!loginProcess) return;
    await cdpSession(await browserWsUrl(PROFILE_DIR), async (send) => {
      const { cookies } = await send('Storage.getCookies');
      await mergeSessionCookies(cookies);
      if (close) await send('Browser.close').catch(() => {});
    });
  });
  return saving;
}

function waitForExit(proc, ms) {
  if (proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => { proc.kill('SIGKILL'); resolve(); }, ms);
    proc.once('exit', () => { clearTimeout(t); resolve(); });
  });
}

async function readSites() {
  try { return JSON.parse(await fs.readFile(SITES_FILE, 'utf8')); } catch { return []; }
}

async function rememberSite(host) {
  const sites = (await readSites()).filter((s) => s !== host);
  sites.unshift(host);
  await fs.writeFile(SITES_FILE, JSON.stringify(sites.slice(0, 50), null, 2));
}
