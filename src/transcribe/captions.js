// Choosing and parsing a video's own captions (from yt-dlp's info JSON).

/** Pick the best caption track: manual over automatic, spoken language over translations. */
export function pickCaptions(info, language) {
  const manual = info.subtitles || {};
  const auto = info.automatic_captions || {};
  const hasVtt = (list) => Array.isArray(list) && list.some((f) => f.ext === 'vtt');
  const want = (language || info.language || '').toLowerCase();
  const match = (dict) => Object.keys(dict).filter((k) => k !== 'live_chat' && hasVtt(dict[k]));
  const find = (keys, ...cands) => cands.map((c) => keys.find((k) => k.toLowerCase() === c)).find(Boolean)
    || (want && keys.find((k) => k.toLowerCase().startsWith(want + '-')));

  const m = match(manual);
  const a = match(auto);
  if (want) {
    const mk = find(m, want);
    if (mk) return { key: mk, auto: false };
    // "-orig" = the spoken language as recognised; others are machine translations of it.
    const ak = find(a, want + '-orig', want);
    if (ak) return { key: ak, auto: true };
    return null;
  }
  if (m.length === 1) return { key: m[0], auto: false };
  const orig = a.find((k) => k.endsWith('-orig'));
  return orig ? { key: orig, auto: true } : null;
}

/** Parse WebVTT into clean segments, removing the rolling duplicates of YouTube auto-captions. */
export function parseVtt(vtt) {
  const out = [];
  const blocks = vtt.replace(/\r/g, '').split(/\n{2,}/);
  let prevLines = []; // auto-captions repeat the previous cue's line at the top of each new cue
  for (const block of blocks) {
    const lines = block.split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [s, e] = lines[ti].split('-->').map((x) => parseTime(x.trim().split(/\s+/)[0]));
    const textLines = lines.slice(ti + 1)
      .map((l) => decodeEntities(l.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const fresh = textLines.filter((t) => !prevLines.includes(t));
    prevLines = textLines;
    if (!fresh.length) { if (out.length) out[out.length - 1].end = Math.max(out[out.length - 1].end, e); continue; }
    out.push({ start: s, end: e, text: fresh.join(' ') });
  }
  return out;
}

function parseTime(t) {
  return t.split(':').map(Number).reduce((acc, v) => acc * 60 + v, 0);
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}
