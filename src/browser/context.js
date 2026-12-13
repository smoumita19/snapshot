// The shared headless browser. Captures and video lookups each open a page in it.
// It runs on the signed-in profile, so it sees pages exactly as the signed-in user does.
// A Chrome profile can only be open in one Chrome at a time, so while the sign-in window
// (login.js) is open, this context is closed and blocked.
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import { PROFILE_DIR, VIEWPORT } from '../config.js';
import { CHROME_EXE, userAgent } from './chrome.js';
import { restoreSessionCookies } from './cookies.js';

let contextPromise = null;
let blockedReason = null;
let inFlight = 0;

/** While set, getContext() refuses to start the browser and throws this message. */
export function blockContext(reason) {
  blockedReason = reason;
}

/** Number of captures/transcripts currently using the browser. */
export function activeJobs() {
  return inFlight;
}

export function getContext() {
  if (blockedReason) return Promise.reject(new Error(blockedReason));
  if (!contextPromise) {
    contextPromise = (async () => {
      await fs.mkdir(PROFILE_DIR, { recursive: true });
      const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless: true,
        ...(CHROME_EXE ? { executablePath: CHROME_EXE } : {}),
        viewport: VIEWPORT,
        deviceScaleFactor: 1,
        userAgent: userAgent(),
        args: ['--no-first-run', '--no-default-browser-check'],
      });
      await restoreSessionCookies(ctx);
      return ctx;
    })().catch((err) => {
      contextPromise = null;
      const locked = /ProcessSingleton|profile.*in use|lock/i.test(err.message);
      throw new Error(locked
        ? 'The browser profile is in use. Close any Chrome window opened by "Sign in", then try again.'
        : 'Could not start Chrome/Chromium. Run "npm run setup".\n' + err.message);
    });
    contextPromise.then((ctx) => ctx.on('close', () => { contextPromise = null; }), () => {});
  }
  return contextPromise;
}

/** Run fn(context), counting it as in flight so sign-in doesn't pull the profile out from under it. */
export async function withContext(fn) {
  const ctx = await getContext();
  inFlight++;
  try {
    return await fn(ctx);
  } finally {
    inFlight--;
  }
}

/**
 * Run fn(context) in Playwright's bundled headless Chromium, with the logins of `ctx` copied in
 * (in memory only). For pages the installed Chrome can't print: see capture/index.js.
 */
export async function withBundledContext(ctx, fn) {
  const storageState = await ctx.storageState();
  const browser = await chromium.launch({ headless: true });
  try {
    return await fn(await browser.newContext({ storageState, viewport: VIEWPORT, deviceScaleFactor: 1, userAgent: userAgent() }));
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function closeContext() {
  const p = contextPromise;
  contextPromise = null;
  const ctx = p && (await p.catch(() => null));
  if (ctx) await ctx.close().catch(() => {});
}
