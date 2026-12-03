// For video pages yt-dlp doesn't know (course platforms, dashboards, custom players):
// open the page in the signed-in browser, start the player, and watch the network for
// the actual media (HLS .m3u8, DASH .mpd, .mp4/.webm/audio) or a known embedded player.
import { withContext, redirectedToLogin, loginRequired } from '../browser/index.js';

const STREAM_RE = /\.(m3u8|mpd)(\?|#|$)/i;
const FILE_RE = /\.(mp4|webm|mov|m4v|m4a|mp3|aac|ogg|wav)(\?|#|$)/i;
const SEGMENT_RE = /\.(ts|m4s|m4f|aac)(\?|#|$)|\/(seg|segment|chunk|frag)[-_]?\d/i;
const EMBED_RE = /(youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com\/video|fast\.wistia\.(net|com)|vidyard\.com\/embed|loom\.com\/embed|players\.brightcove\.net|cdn\.jwplayer\.com|dailymotion\.com\/embed|zoom\.us\/rec\/(play|share))/i;
const PLAY_SELECTORS = [
  '.vjs-big-play-button', '.plyr__control--overlaid', '.jw-display-icon-container', '.ytp-large-play-button',
  'button[aria-label*="play" i]', '[role="button"][aria-label*="play" i]', 'button[title*="play" i]',
  '[class*="play-button" i]', '[class*="playButton" i]', '[class*="play_btn" i]', 'video',
];

/**
 * @returns {Promise<{title: string, pageUrl: string, target: string|null, kind: string|null}>}
 *   target: the media/embed URL to hand to yt-dlp, or null if nothing was found.
 */
export async function findMediaOnPage(url, onProgress = () => {}) {
  return withContext(async (context) => {
    const page = await context.newPage();
    const streams = [];
    const files = [];
    let sawSegments = false;
    let sawEncrypted = false;

    const note = (u, ct = '') => {
      if (!/^https?:/i.test(u)) return;
      if (STREAM_RE.test(u) || /mpegurl|dash\+xml/i.test(ct)) { if (!streams.includes(u)) streams.push(u); }
      else if (FILE_RE.test(u) || /^(video|audio)\//i.test(ct)) { if (!files.includes(u)) files.push(u); }
      else if (SEGMENT_RE.test(u)) sawSegments = true;
      if (/widevine|playready|fairplay|\/license|drm/i.test(u)) sawEncrypted = true;
    };
    page.on('request', (r) => note(r.url()));
    page.on('response', (r) => note(r.url(), r.headers()['content-type'] || ''));

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      onProgress({ stage: 'Opening the page to find the video…' });
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

      if (redirectedToLogin(url, page.url())) throw loginRequired(url);

      const found = () => streams.length || files.length;
      const embeds = () => page.frames().map((f) => f.url()).filter((u) => EMBED_RE.test(u));

      if (!found() && !embeds().length) {
        onProgress({ stage: 'Starting the video player…' });
        await startPlayback(page);
        for (let i = 0; i < 20 && !found(); i++) await page.waitForTimeout(1000);
      }

      // Plain <video src="https://…"> (not a blob: stream) also works.
      if (!found()) {
        for (const f of page.frames()) {
          const srcs = await f.evaluate(() =>
            [...document.querySelectorAll('video, audio, video source, audio source')]
              .map((v) => v.currentSrc || v.src).filter((s) => /^https?:/.test(s))
          ).catch(() => []);
          srcs.forEach((s) => note(s));
        }
      }

      const title = (await page.title().catch(() => '')) || new URL(url).hostname;
      const pageUrl = page.url();
      // Prefer an HLS master playlist (it lists every track, including separate audio), then
      // any stream, then a known embedded player, then a direct file. Players also load the
      // per-track playlists, and some of those are video-only, so check the contents.
      const master = (await pickMasterPlaylist(context, streams, pageUrl)) || streams[0];
      const embed = embeds()[0];
      let target = null;
      let kind = null;
      if (master) { target = master; kind = 'stream'; }
      else if (embed) { target = embed; kind = 'embed'; }
      else if (files.length) { target = files.find((f) => /\.(mp4|webm|m4a|mp3)/i.test(f)) || files[0]; kind = 'file'; }

      return { title, pageUrl, target, kind, sawSegments, sawEncrypted };
    } finally {
      await page.close().catch(() => {});
    }
  });
}

async function pickMasterPlaylist(context, streams, referer) {
  const dash = streams.find((s) => /\.mpd(\?|#|$)/i.test(s));
  for (const s of streams.filter((u) => /\.m3u8(\?|#|$)/i.test(u)).slice(0, 8)) {
    try {
      const res = await context.request.get(s, { headers: { Referer: referer }, timeout: 15000 });
      if (res.ok() && /#EXT-X-STREAM-INF/i.test(await res.text())) return s;
    } catch { /* try the next one */ }
  }
  return dash || null;
}

async function startPlayback(page) {
  for (const f of page.frames()) {
    await f.evaluate(() => {
      for (const v of document.querySelectorAll('video, audio')) {
        v.muted = true;
        v.play?.().catch(() => {});
      }
    }).catch(() => {});
  }
  for (const sel of PLAY_SELECTORS) {
    for (const f of page.frames()) {
      const el = await f.$(sel).catch(() => null);
      if (el && (await el.isVisible().catch(() => false))) {
        await el.click({ timeout: 2000 }).catch(() => {});
        return;
      }
    }
  }
}
