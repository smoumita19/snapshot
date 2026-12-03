// Minimal Chrome DevTools Protocol client over a raw WebSocket.
// Used only for browser-level commands (Storage.getCookies, Browser.close) on the sign-in
// window. It never attaches to a page, so websites can't detect it.
import fs from 'node:fs/promises';
import path from 'node:path';

/** The browser's DevTools WebSocket URL, from the DevToolsActivePort file Chrome writes. */
export async function browserWsUrl(profileDir) {
  const [port] = (await fs.readFile(path.join(profileDir, 'DevToolsActivePort'), 'utf8')).split('\n');
  const res = await fetch(`http://127.0.0.1:${port.trim()}/json/version`);
  return (await res.json()).webSocketDebuggerUrl;
}

/** Open a session, call fn(send), then close. send(method, params) resolves with the result. */
export function cdpSession(wsUrl, fn) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    const send = (method, params = {}) => new Promise((res, rej) => {
      pending.set(++id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result);
    };
    ws.onerror = () => reject(new Error('Could not connect to the sign-in window.'));
    ws.onclose = () => { for (const p of pending.values()) p.rej(new Error('closed')); pending.clear(); };
    ws.onopen = () => fn(send).then(resolve, reject).finally(() => { try { ws.close(); } catch {} });
  });
}
