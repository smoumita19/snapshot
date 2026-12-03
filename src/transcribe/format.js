// Turning transcript segments into paragraphs and downloadable .txt / .md / .srt files.
import { safeFilename } from '../util.js';

/** Group segments into readable paragraphs (~45 s, breaking at sentence ends or pauses). */
export function toParagraphs(segments) {
  const paras = [];
  let cur = null;
  for (const s of segments) {
    if (!cur) cur = { start: s.start, parts: [] };
    const gap = cur.lastEnd != null ? s.start - cur.lastEnd : 0;
    const long = s.start - cur.start > 45;
    if (cur.parts.length && (gap > 2.5 || (long && /[.!?]["')\]]?$/.test(cur.parts.at(-1))) || s.start - cur.start > 90)) {
      paras.push(cur);
      cur = { start: s.start, parts: [] };
    }
    cur.parts.push(s.text);
    cur.lastEnd = s.end;
  }
  if (cur) paras.push(cur);
  return paras.map((p) => ({ start: p.start, text: p.parts.join(' ').replace(/\s+/g, ' ').trim() }));
}

export function render(result, format) {
  const name = safeFilename(result.title, 'transcript');
  if (format === 'srt') {
    const body = result.segments.map((s, i) =>
      `${i + 1}\n${fmtSrt(s.start)} --> ${fmtSrt(Math.max(s.end, s.start + 0.5))}\n${s.text}\n`).join('\n');
    return { body, filename: name + '.srt', contentType: 'application/x-subrip; charset=utf-8' };
  }
  const paras = toParagraphs(result.segments);
  if (format === 'md') {
    const meta = [
      `Source: <${result.url}>`,
      result.duration ? `Length: ${fmtClock(result.duration)}` : null,
      `Transcript: ${sourceLabel(result.source)}${result.language ? ` (${result.language})` : ''}`,
    ].filter(Boolean).join('  \n');
    const body = `# ${result.title}\n\n${meta}\n\n---\n\n` +
      paras.map((p) => `**[${fmtClock(p.start)}]** ${p.text}`).join('\n\n') + '\n';
    return { body, filename: name + '.md', contentType: 'text/markdown; charset=utf-8' };
  }
  const body = `${result.title}\n${result.url}\n\n` + paras.map((p) => p.text).join('\n\n') + '\n';
  return { body, filename: name + '.txt', contentType: 'text/plain; charset=utf-8' };
}

export function sourceLabel(source) {
  return { captions: 'the video\'s captions', 'auto-captions': 'auto-generated captions', whisper: 'Whisper (local)' }[source] || source;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(s).padStart(2, '0')}`;
}

function fmtSrt(sec) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}
