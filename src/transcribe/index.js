// Video URL -> transcript.
//   1. Ask yt-dlp about the video. If it doesn't know the site, find the stream on the
//      page ourselves in the signed-in browser (media-finder.js) and ask again.
//   2. Use the video's own captions if it has them (fast, exact, no model needed).
//   3. Otherwise download the audio, convert it to WAV, and run Whisper locally.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PYTHON, WHISPER_SCRIPT, YTDLP } from '../config.js';
import { writeCookiesFile } from '../browser/index.js';
import { findMediaOnPage } from './media-finder.js';
import { pickCaptions, parseVtt } from './captions.js';
import { fmtClock } from './format.js';
import { run, FFMPEG } from './run.js';

export const MODELS = ['tiny', 'base', 'small', 'medium', 'large-v3'];
export { render, toParagraphs, sourceLabel, fmtClock } from './format.js';

// yt-dlp errors that mean "try finding the video on the page instead".
const FALLBACK_TO_PAGE = /unsupported url|sign[-_]?in|log[-_]?in|HTTP Error 40[13]|no video formats|unable to extract/i;

/**
 * @param {object} opts
 * @param {string} opts.url
 * @param {string} [opts.language]  e.g. "en"; empty = detect
 * @param {string} [opts.model]     Whisper model, used only when there are no captions
 * @param {boolean} [opts.forceWhisper]  ignore captions
 * @param {(p: {stage: string, progress?: number}) => void} [opts.onProgress]
 * @returns {Promise<{title: string, url: string, duration: number|null, language: string|null,
 *                    source: 'captions'|'auto-captions'|'whisper', segments: {start:number,end:number,text:string}[]}>}
 */
export async function transcribe(opts) {
  const { url, language = '', model = 'small', forceWhisper = false, onProgress = () => {} } = opts;
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('Only http(s) URLs are supported.');
  if (!existsSync(PYTHON) || !existsSync(YTDLP)) throw new Error('Transcription tools are not installed. Run "npm run setup".');
  if (!MODELS.includes(model)) throw new Error(`Unknown model "${model}".`);

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'snapshot-'));
  try {
    // Pass the signed-in profile's cookies, so videos behind a login work too.
    const cookiesPath = path.join(tmp, 'cookies.txt');
    const login = (await writeCookiesFile(cookiesPath)) ? ['--cookies', cookiesPath] : [];
    const extra = []; // referer/origin headers when the media URL was found on a page
    const ytdlp = (args, onLine) => run(YTDLP, [
      '--js-runtimes', `node:${process.execPath}`, // YouTube needs a JavaScript engine
      '--no-warnings', '--no-playlist', ...login, ...extra,
      ...(FFMPEG ? ['--ffmpeg-location', FFMPEG] : []), ...args,
    ], onLine);

    // ---- 1. video details
    onProgress({ stage: 'Reading video details…' });
    let infoJson;
    let pageTitle = null;
    try {
      infoJson = await ytdlp(['-J', url]);
    } catch (err) {
      if (!FALLBACK_TO_PAGE.test(err.message)) throw err;
      const found = await findMediaOnPage(url, onProgress);
      if (!found.target) {
        throw new Error(found.sawEncrypted
          ? 'This video is copy-protected (DRM), so it can\'t be downloaded or transcribed.'
          : 'Couldn\'t find a video on this page. Open the page and check that the video plays. ' +
            'If the site needs a login, sign in under "Pages behind a login" first.');
      }
      onProgress({ stage: `Found the video (${found.kind === 'embed' ? 'embedded player' : found.kind}). Reading details…` });
      extra.push('--referer', found.pageUrl, '--add-headers', `Origin:${new URL(found.pageUrl).origin}`);
      pageTitle = found.title;
      infoJson = await ytdlp(['-J', found.target]);
    }
    const infoPath = path.join(tmp, 'info.json');
    await fs.writeFile(infoPath, infoJson);
    const info = JSON.parse(infoJson);
    const base = {
      title: pageTitle || info.title || info.id || 'video',
      url: pageTitle ? url : info.webpage_url || url,
      duration: info.duration || null,
    };

    // ---- 2. captions
    if (!forceWhisper) {
      const pick = pickCaptions(info, language);
      if (pick) {
        onProgress({ stage: `Downloading ${pick.auto ? 'auto-generated ' : ''}captions (${pick.key})…` });
        await ytdlp([
          '--load-info-json', infoPath, '--skip-download',
          pick.auto ? '--write-auto-subs' : '--write-subs',
          '--sub-langs', pick.key, '--sub-format', 'vtt/best', '-o', path.join(tmp, 'subs'),
        ]);
        const file = (await fs.readdir(tmp)).find((f) => f.startsWith('subs.') && f.endsWith('.vtt'));
        if (file) {
          const segments = parseVtt(await fs.readFile(path.join(tmp, file), 'utf8'));
          if (segments.length) {
            return { ...base, language: pick.key, source: pick.auto ? 'auto-captions' : 'captions', segments };
          }
        }
      }
    }

    // ---- 3. audio + Whisper
    const audioFile = await downloadAudio(ytdlp, infoPath, tmp, onProgress);
    return { ...base, ...(await runWhisper(audioFile, { model, language, duration: base.duration, onProgress })) };
  } finally {
    fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/** Download the best audio, then convert it to 16 kHz mono WAV (ffmpeg reads stream formats Whisper can't). */
async function downloadAudio(ytdlp, infoPath, tmp, onProgress) {
  onProgress({ stage: 'Downloading audio…', progress: 0 });
  await ytdlp([
    '--load-info-json', infoPath, '-f', 'bestaudio/best', '-o', path.join(tmp, 'audio.%(ext)s'),
    '--newline', '--progress-template', 'download:PCT %(progress._percent_str)s',
  ], (line) => {
    const m = line.match(/PCT\s+([\d.]+)%/);
    if (m) onProgress({ stage: 'Downloading audio…', progress: Number(m[1]) / 100 });
  });
  const audio = (await fs.readdir(tmp)).find((f) => f.startsWith('audio.') && !f.endsWith('.part'));
  if (!audio) throw new Error('Could not download the audio for this video.');
  if (!FFMPEG) return path.join(tmp, audio);

  onProgress({ stage: 'Preparing the audio…' });
  const wav = path.join(tmp, 'speech.wav');
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(tmp, audio), '-vn', '-ac', '1', '-ar', '16000', wav])
    .catch((err) => {
      throw /does not contain any stream|Invalid argument/i.test(err.message)
        ? new Error('The downloaded video has no audio track, so there is nothing to transcribe.')
        : err;
    });
  return wav;
}

/** Run whisper_transcribe.py and collect its JSON-lines output. */
async function runWhisper(audioFile, { model, language, duration, onProgress }) {
  onProgress({ stage: `Loading the Whisper "${model}" model (downloads once, first time only)…` });
  const segments = [];
  let detected = null;
  const args = [WHISPER_SCRIPT, audioFile, '--model', model];
  if (language) args.push('--language', language);
  await run(PYTHON, args, (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === 'info') {
      detected = msg.language;
      duration = msg.duration || duration;
      onProgress({ stage: `Transcribing with Whisper (${msg.device.toUpperCase()})…`, progress: 0 });
    } else if (msg.type === 'segment') {
      segments.push({ start: msg.start, end: msg.end, text: msg.text });
      onProgress({
        stage: `Transcribing… ${fmtClock(msg.end)}${duration ? ' / ' + fmtClock(duration) : ''}`,
        progress: duration ? Math.min(1, msg.end / duration) : undefined,
      });
    }
  }, { PYTHONIOENCODING: 'utf-8', HF_HUB_DISABLE_SYMLINKS_WARNING: '1' });

  if (!segments.length) throw new Error('No speech was found in this video.');
  return { duration, language: detected || language || null, source: 'whisper', segments };
}
