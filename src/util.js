// Small helpers shared by the capture, transcript and server code.

/** Accept "example.com" as well as "https://example.com"; reject non-http(s) URLs. */
export function normalizeUrl(raw) {
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http(s) URLs are supported.');
  return url.href;
}

export function safeFilename(title, fallback = 'page') {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function hostLabel(url) {
  return new URL(url).hostname.replace(/^www\./, '');
}
