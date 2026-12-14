# Architecture

Snapshot is a local Node.js app with three features:

1. **Capture**: turn a URL into a PDF or a single self-contained HTML file that looks like the page on screen.
2. **Transcribe**: turn a video URL into a transcript (.txt / .md / .srt).
3. **Sign in**: let the user log in to sites once, so captures and transcripts work on pages behind a login.

Everything runs on the user's machine. There are no AI or cloud services: pages are rendered by the user's own Chrome (driven by Playwright), videos are fetched by yt-dlp, and speech is recognised by Whisper running locally.

## Overview

```mermaid
flowchart LR
  UI["Web UI<br/>public/index.html"] -->|JSON API| Server["Express server<br/>src/server"]
  CLI["CLI<br/>src/cli.js"] --> Capture

  Server --> Capture["Capture<br/>src/capture"]
  Server --> Transcribe["Transcribe<br/>src/transcribe"]
  Server --> Browser["Browser layer<br/>src/browser"]

  Capture --> Browser
  Transcribe --> Browser
  Transcribe --> Tools["yt-dlp · ffmpeg · Whisper<br/>(.tools, ffmpeg-static, .venv)"]

  Browser --> Headless["Headless Chrome<br/>(Playwright)"]
  Browser --> Window["Visible Chrome window<br/>(sign-in only)"]
  Headless --- Profile[("browser-profile/")]
  Window --- Profile
```

The **browser layer** is the centre of the design. It owns one Chrome profile (`browser-profile/`) that holds the user's logins, and it makes sure only one Chrome uses that profile at a time: either the hidden headless browser (for captures and video lookups) or the visible sign-in window, never both.

## Directory layout

```
snapshot/
├── public/
│   ├── index.html            Single-page web UI (no build step), with the icon set and the viewfinder drawings
│   ├── styles.css            Colours (light and dark) and layout
│   ├── app.js                Page logic, calls the JSON API
│   ├── favicon.svg           App logo, also the favicon
│   ├── icons/                PNG versions of the logo
│   ├── fonts/                Schibsted Grotesk and its licence (served locally, no font service)
│   └── site.webmanifest      Name and icons for "Install app"
├── src/
│   ├── config.js             All paths and settings (port, profile dir, Python path…)
│   ├── util.js               normalizeUrl, safeFilename, clamp, hostLabel
│   ├── cli.js                `npm run cli`: capture from the command line
│   │
│   ├── server/               HTTP layer: validation and responses only
│   │   ├── index.js          `npm start`: Express app, static files, shutdown
│   │   ├── http.js           sendFile() download helper
│   │   ├── jobs.js           In-memory job store for long transcripts
│   │   └── routes/
│   │       ├── capture.js    POST /api/convert
│   │       ├── transcripts.js POST /api/transcribe, GET /api/jobs/:id[/download]
│   │       └── session.js    /api/session/*
│   │
│   ├── browser/              Chrome, the profile, and logins
│   │   ├── index.js          Public surface of the layer (import from here)
│   │   ├── chrome.js         Find installed Chrome; matching user agent
│   │   ├── context.js        Shared headless browser: getContext / withContext / closeContext
│   │   ├── login.js          Visible sign-in window; sessionStatus; signOutAll
│   │   ├── cdp.js            Tiny DevTools-protocol client (browser-level only)
│   │   ├── cookies.js        Save/restore session cookies; export cookies.txt
│   │   └── login-redirect.js "Did the site send us to its login page?"
│   │
│   ├── capture/              URL -> PDF / HTML
│   │   ├── index.js          capture(): the pipeline
│   │   ├── load.js           Load fully: network idle, lazy content, fonts, images
│   │   ├── stylesheets.js    Inline <link> stylesheets; fetchResource()
│   │   ├── pdf.js            PDF layouts (single / screen / a4)
│   │   ├── page-fixes.js     In-page rewrites so print looks like screen
│   │   └── html.js           Self-contained HTML export
│   │
│   └── transcribe/           Video URL -> transcript
│       ├── index.js          transcribe(): the pipeline
│       ├── media-finder.js   Find the video stream on pages yt-dlp doesn't know
│       ├── captions.js       Pick a caption track; parse WebVTT
│       ├── format.js         Paragraphs and .txt / .md / .srt output
│       ├── run.js            Child-process helper; ffmpeg path
│       └── whisper_transcribe.py  faster-whisper, emits JSON lines
│
├── scripts/
│   └── setup.js              `npm run setup`: Chromium, yt-dlp, and .venv with faster-whisper
├── docs/
│   └── ARCHITECTURE.md       This file
│
│   (created at run time, git-ignored)
├── browser-profile/          Chrome profile with the user's logins
├── signed-in-sites.json      Sites listed under "Page needs a login?"
├── .tools/                   yt-dlp, the official standalone build
└── .venv/                    Python environment for Whisper
```

### Dependency rules

- `server/` only parses requests and formats responses. All real work is in `capture/`, `transcribe/` and `browser/`.
- `capture/` and `transcribe/` never import each other. Both use the browser **only through `browser/index.js`**.
- Inside `browser/`, `context.js` doesn't know about `login.js`. The sign-in code blocks the headless browser by calling `blockContext(reason)`, which avoids a circular import.
- Paths come from `config.js`. No other module works out paths from its own location.

## Flow 1: Capture a page

`POST /api/convert` (or `npm run cli`) → `capture()` in [src/capture/index.js](../src/capture/index.js)

```mermaid
sequenceDiagram
  participant R as routes/capture.js
  participant C as capture/index.js
  participant B as browser (headless)
  R->>C: capture({url, format, layout, width, height, colorScheme})
  C->>B: withContext → newPage, set viewport + color scheme
  C->>B: loadFully (load.js)
  C->>C: redirected to a login page? → error "sign in first"
  C->>B: inlineLinkedStylesheets (stylesheets.js)
  alt format = pdf
    C->>B: buildPdf (pdf.js + page-fixes.js)
  else format = html
    C->>B: buildSelfContainedHtml (html.js)
  end
  C-->>R: { buffer, filename, contentType }
```

1. **Load fully** ([load.js](../src/capture/load.js)). Wait for network idle (falling back to `load` for sites that never go quiet). Scroll the page and any large inner scroller to trigger lazy content and scroll-in effects (always with `behavior: 'instant'`, because `scroll-behavior: smooth` would keep the scroll from reaching the bottom). Then wait for fonts and images, and jump running animations to their end state.
2. **Inline stylesheets** ([stylesheets.js](../src/capture/stylesheets.js)). Cross-origin CSS can't be read from inside the page because of CORS. We fetch each sheet from Node with the browser's cookies, resolve `@import`s, make `url()`s absolute, and swap the `<link>` for a `<style>`. After this every CSS rule can be read and edited, which both outputs rely on.
3. **PDF** ([pdf.js](../src/capture/pdf.js)):
   - All layouts first hide fixed elements parked off-screen (`hideOffscreenFixed`), which would otherwise show up on every printed page.
   - `a4` uses the site's own print CSS. Code lines wider than the paper are wrapped (`wrapCodeLines`), since a code box can't scroll sideways on paper.
   - If Chrome answers "Printing failed" (seen on macOS with many colour emoji), [index.js](../src/capture/index.js) loads the page again in Playwright's bundled headless Chromium, with the logins copied in memory (`withBundledContext`).
   - `single` and `screen` print with **screen** CSS. First they apply the fixes in [page-fixes.js](../src/capture/page-fixes.js):
     - `bakeColorScheme`: Chrome evaluates `prefers-color-scheme` as *light* while printing, so dark sites came out light. This resolves those media queries the way they match on screen.
     - `freezeViewportUnits` (single only): on one tall page, `100vh` would mean the whole document, so `vh` units are turned into pixels.
     - `unstickElements` (single only): sticky elements go back into normal flow, and screen-tall sticky sidebars are stretched to the full column so their background doesn't stop after one screen.
     - `expandInnerScrollerIfNeeded`: apps whose content scrolls inside a box would otherwise print one screen only.
   - `single` keeps 100% scale. A PDF page can be at most about 200 inches tall, so longer pages are split into as few equal pages as possible. Chrome won't split a line of text or an image across pages, so content near a break moves down a little. The code adds slack, counts the pages in the output, and retries with more slack if a nearly blank extra page appears.
4. **HTML** ([html.js](../src/capture/html.js)). Runs inside the page:
   - writes the live CSSOM back as text (this catches CSS-in-JS)
   - embeds images, fonts, backgrounds and icons as `data:` URIs, fetched from Node through an exposed function
   - turns canvases into images, saves form values, makes links absolute
   - removes scripts unless `keepScripts` is set

## Flow 2: Transcribe a video

Transcripts can take minutes, so they run as **jobs** ([server/jobs.js](../src/server/jobs.js)). `POST /api/transcribe` returns `{ id }` straight away. The UI polls `GET /api/jobs/:id` for `stage` and `progress`, then downloads with `GET /api/jobs/:id/download?format=txt|md|srt`. Jobs are kept in memory for an hour.

```mermaid
flowchart TD
  A[transcribe url] --> B["write profile cookies to cookies.txt"]
  B --> C{"yt-dlp -J url"}
  C -->|ok| E
  C -->|"unsupported / login / 401-403"| D["media-finder: open page in signed-in browser,<br/>press play, sniff network"]
  D -->|"stream / embed / file found"| D2["yt-dlp -J target<br/>(+ Referer, Origin)"] --> E
  D -->|nothing| X1["error: no video found / DRM"]
  E{"captions in the wanted language?"} -->|yes| F["download VTT → parseVtt"] --> OUT
  E -->|no, or forceWhisper| G["yt-dlp: best audio"] --> H["ffmpeg → 16 kHz mono WAV"] --> I["whisper_transcribe.py<br/>JSON lines"] --> OUT
  OUT["{ title, url, duration, language, source, segments }"]
```

- **yt-dlp** is the standalone build in `.tools/`, not the pip package: it brings its own Python, so an old system Python can't hold it back. Sites change often, so `npm run setup` always fetches the latest release (and checks its SHA-256). It runs YouTube's JavaScript with the Node that runs the app.
- **Cookies.** The signed-in profile's cookies are exported in Netscape format for yt-dlp, so videos behind a login work on sites yt-dlp supports.
- **Media finder** ([media-finder.js](../src/transcribe/media-finder.js)). Used when yt-dlp doesn't know the site, which is common on course platforms. It listens to network requests for `.m3u8` / `.mpd` / media files and checks frames for known embeds (YouTube, Vimeo, Wistia, Loom…). If nothing turns up it presses play and waits. Players load the HLS master playlist *and* per-track playlists, and some of those have video only, so `pickMasterPlaylist` fetches them and picks the one with `#EXT-X-STREAM-INF`. If it sees DRM licence requests, the error says the video is copy-protected.
- **Captions** ([captions.js](../src/transcribe/captions.js)). Manual captions come before automatic ones, and the spoken language (`-orig`) before machine translations. `parseVtt` removes the rolling repeated lines in YouTube auto-captions.
- **Whisper.** Audio is always converted to WAV with ffmpeg first, because Whisper's own decoder can't read some stream formats. [whisper_transcribe.py](../src/transcribe/whisper_transcribe.py) runs faster-whisper (CPU int8 by default, CUDA with `WHISPER_DEVICE=cuda`) and prints `info`, `segment` and `done` JSON lines, which drive the progress bar.
- **Output** ([format.js](../src/transcribe/format.js)). Segments are grouped into paragraphs of about 45 seconds, then written as .txt, .md (with timestamps) or .srt.

## Flow 3: Sign in to a site

```mermaid
sequenceDiagram
  participant UI
  participant L as browser/login.js
  participant H as Headless context
  participant W as Chrome window
  UI->>L: POST /api/session/login {url}
  L->>H: closeContext(), blockContext("sign-in open")
  L->>W: spawn chrome --user-data-dir=browser-profile --remote-debugging-port=0 url
  loop every 3 s while open
    L->>W: CDP Storage.getCookies → merge session cookies to file
  end
  UI->>L: POST /api/session/done ("I'm signed in")
  L->>W: Storage.getCookies, Browser.close
  W-->>L: exit → unblock, remember site
  Note over H: next capture: launch headless on the same profile,<br/>restoreSessionCookies()
```

Design decisions:

- **Real Chrome, as a normal window.** The sign-in window is the user's installed Chrome. It is not started by Playwright and nothing controls its pages. Sites with "verify you are human" checks and Google sign-in block automated browsers far more often than a normal one.
- **Read cookies without touching pages.** The window is started with `--remote-debugging-port=0`. [cdp.js](../src/browser/cdp.js) sends only browser-level commands (`Storage.getCookies`, `Browser.close`) and never attaches to a tab, so the site can't detect anything.
- **Session cookies are saved separately.** Chrome deletes cookies without an expiry date when it closes, and many sites keep the login in one. We save them every 3 seconds to `browser-profile/snapshot-session-cookies.json` and add them back whenever the headless browser starts ([cookies.js](../src/browser/cookies.js)). Closing the window with X therefore keeps the login too.
- **One Chrome per profile.** `startLogin` refuses while a capture is running (`activeJobs()`), and while the window is open `getContext()` refuses with a readable message. On shutdown (Ctrl+C) the server closes both.
- **Login-page detection** ([login-redirect.js](../src/browser/login-redirect.js)). If a page we load ends up on a `/sign_in`, `/login`, `/auth`… path that the requested URL didn't have, we stop and say "sign in first" instead of saving the login page.

## State

| What | Where | Lifetime |
|---|---|---|
| Logins (cookies, local storage) | `browser-profile/` | Until "Sign out of all" |
| Session cookies copied from the sign-in window | `browser-profile/snapshot-session-cookies.json` | Same |
| Sites shown in the UI | `signed-in-sites.json` | Same |
| Transcript jobs | Memory (`server/jobs.js`) | 1 hour after finishing, or server restart |
| Temporary downloads (audio, captions, cookies.txt) | OS temp dir `snapshot-*` | Deleted when the job ends |
| Whisper models | `~/.cache/huggingface` | Downloaded once |

`browser-profile/` and `signed-in-sites.json` contain the user's logins. Treat them like passwords: they're git-ignored and must never be shared.

## HTTP API

| Method & path | Body / query | Response |
|---|---|---|
| `POST /api/convert` | `{ url, format: pdf\|html, layout: single\|screen\|a4, width, height, colorScheme: light\|dark, keepScripts }` | The file (attachment) or `{ error }` |
| `POST /api/transcribe` | `{ url, language, model: tiny\|base\|small\|medium\|large-v3, forceWhisper }` | `{ id }` |
| `GET /api/jobs/:id` | | `{ status: running\|done\|error, stage, progress, error? }`, plus title, source and `paragraphs` when done |
| `GET /api/jobs/:id/download` | `?format=txt\|md\|srt` | The file |
| `GET /api/session` | | `{ loginOpen, loginUrl, sites, browser }` |
| `POST /api/session/login` | `{ url }` | Session status |
| `POST /api/session/done` | | Session status ("I'm signed in") |
| `POST /api/session/close` | | Session status (Cancel) |
| `POST /api/session/signout` | | Session status |

The server listens on `127.0.0.1` only. It fetches any URL it's given, so it must not be reachable from the network.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web server port |
| `SNAPSHOT_PROFILE` | `./browser-profile` | Chrome profile directory (handy for testing with a throwaway profile) |
| `CHROME_PATH` | auto-detected | Chrome executable; Playwright's Chromium is used if none is found |
| `WHISPER_DEVICE` | `cpu` | Set to `cuda` to use an NVIDIA GPU. Needs the CUDA 12 libraries: `.venv\Scripts\pip install nvidia-cublas-cu12 nvidia-cudnn-cu12`. Falls back to CPU if they can't load. |

## Extending

- **New PDF layout**: add a branch in `buildPdf` ([pdf.js](../src/capture/pdf.js)), allow it in [routes/capture.js](../src/server/routes/capture.js), and add an option plus a `show-…` drawing in `public/index.html` and a caption in `public/app.js`.
- **Another page-to-print fix**: add a function to [page-fixes.js](../src/capture/page-fixes.js) and call it from `buildPdf`.
- **Recognise another embedded video player**: add its URL pattern to `EMBED_RE`, or its play button to `PLAY_SELECTORS`, in [media-finder.js](../src/transcribe/media-finder.js).
- **New transcript format**: add a branch in `render()` ([format.js](../src/transcribe/format.js)) and allow it in [routes/transcripts.js](../src/server/routes/transcripts.js).

## Testing

There is no automated test suite yet. To check a change by hand, use a throwaway profile so your real logins aren't touched:

```bash
SNAPSHOT_PROFILE=/tmp/snap-test PORT=3123 npm start
curl -o t.pdf -H 'Content-Type: application/json' -d '{"url":"example.com"}' localhost:3123/api/convert
```

Pages worth testing:

- a dark-theme site (theme carry-over)
- a page longer than 17,500 px (page splitting)
- a page with a sticky sidebar
- a YouTube video (captions path)
- a page with an HLS player that yt-dlp doesn't support (media finder)
