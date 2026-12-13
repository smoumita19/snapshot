// Small helpers shared by the capture, transcript and server code.

/** Accept "example.com" as well as "https://example.com"; reject non-http(s) URLs. */
export function normalizeUrl(raw) {
  const href = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
  if (!URL.canParse(href)) throw new Error('That is not a valid web address. Check it and try again.');
  const url = new URL(href);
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
