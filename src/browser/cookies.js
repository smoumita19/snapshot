// Cookie plumbing.
// - Session cookies (no expiry) die when Chrome closes, and many sites keep the login in
//   one. We copy them out of the sign-in window into SESSION_COOKIES_FILE and add them
//   back every time the headless browser starts.
// - yt-dlp reads cookies from a Netscape cookies.txt file, so we can export one.
import fs from 'node:fs/promises';
import { SESSION_COOKIES_FILE } from '../config.js';

const key = (c) => `${c.name}|${c.domain}|${c.path}`;

async function readSaved() {
  try { return JSON.parse(await fs.readFile(SESSION_COOKIES_FILE, 'utf8')); } catch { return []; }
}

/** Merge newly read session cookies into the file (newest wins), so signing in to B keeps A. */
export async function mergeSessionCookies(cookies) {
  const merged = new Map((await readSaved()).map((c) => [key(c), c]));
  for (const c of cookies.filter((c) => c.session)) merged.set(key(c), c);
  await fs.writeFile(SESSION_COOKIES_FILE, JSON.stringify([...merged.values()]));
}

/** Put saved session cookies back into a freshly started headless context. */
export async function restoreSessionCookies(ctx) {
  for (const c of await readSaved()) {
    await ctx.addCookies([{
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || '/',
      expires: -1,
      httpOnly: !!c.httpOnly,
      secure: !!c.secure,
      sameSite: ['Strict', 'Lax', 'None'].includes(c.sameSite) ? c.sameSite : 'Lax',
    }]).catch(() => {}); // skip any cookie Chrome rejects
  }
}

/** Write a context's cookies in Netscape cookies.txt format. Returns false if there are none. */
export async function writeCookiesTxt(ctx, file) {
  const cookies = await ctx.cookies();
  if (!cookies.length) return false;
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of cookies) {
    lines.push([
      (c.httpOnly ? '#HttpOnly_' : '') + c.domain,
      c.domain.startsWith('.') ? 'TRUE' : 'FALSE',
      c.path || '/',
      c.secure ? 'TRUE' : 'FALSE',
      c.expires > 0 ? Math.floor(c.expires) : 0,
      c.name,
      c.value,
    ].join('\t'));
  }
  await fs.writeFile(file, lines.join('\n') + '\n');
  return true;
}
