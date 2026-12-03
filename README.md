# Page Snapshot

Paste a URL and get the page exactly as it renders in Chrome, as a **PDF** or a **single self-contained HTML file** (styles, fonts and images embedded, so it works offline).

Or paste a **video URL** (YouTube, Vimeo, a direct .mp4 link and [many other sites](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)) and get a **transcript** as .txt, .md or .srt.

Everything runs on your computer. Nothing is sent to an AI service.

## Setup

Needs Node 18+ and, for video transcripts, Python 3.9+.

```bash
npm install
npm run setup   # downloads Chromium, creates .venv with yt-dlp + faster-whisper
```

## Web app

```bash
npm start
```

Open http://localhost:3000. Choose **Web page** or **Video transcript**, paste a URL and click **Convert** or **Transcribe**. Pasting a YouTube or Vimeo link switches to the transcript tab automatically.

## Command line

```bash
npm run cli -- https://example.com                         # PDF, single long page
npm run cli -- https://example.com --format html           # self-contained HTML
npm run cli -- https://example.com --scheme dark --out page.pdf
```

Options: `--format pdf|html`, `--layout single|screen|a4`, `--width 1440`, `--height 900`, `--scheme light|dark`, `--keep-scripts`, `--out <file>`.

## PDF layouts

| Layout | What you get |
|---|---|
| `single` (default) | Looks like a full-page screenshot, but text stays selectable and links stay clickable. Pages taller than PDF's limit (about 19,000px) are split into a few very tall pages. |
| `screen` | One PDF page per screen height. Fixed headers repeat on each page. Sticky ones only appear on the first page. |
| `a4` | Normal print output, using the site's own print styles. |

## How it works

1. Opens the URL in headless Chrome (Playwright), waits for the network to go idle, scrolls through the page to load lazy content, and waits for fonts.
2. Downloads every linked stylesheet from Node (to get past CORS) and inlines it.
3. **PDF:** prints with *screen* CSS at the window width. Converts `vh` units to pixels and sticky elements to normal flow, so tall pages print correctly.
4. **HTML:** writes the live CSS back into the page (this also catches CSS-in-JS), turns images, fonts and backgrounds into `data:` URIs, turns canvases into images, saves form values, makes links absolute, and removes scripts so frameworks can't re-render the page.

## Pages behind a login

1. In the web app, under **Pages behind a login**, click **Sign in to a site** and enter the site's address.
2. Your installed Chrome opens as a normal window with the tool's own profile (`browser-profile/`). Sign in there the usual way.
3. Come back and click **I'm signed in**, or just close the window. While the window is open the tool saves its cookies every few seconds, including ones Chrome would drop on close.

From then on, every capture and video transcript uses that login, until the site ends the session. Then sign in again. **Sign out of all** deletes the profile.

- `browser-profile/` and `signed-in-sites.json` hold your logins. Treat them like passwords: don't share or commit them (they're in `.gitignore`).
- Captures pause while a sign-in window is open, because a Chrome profile can only be used by one browser at a time.
- Sites with strict bot protection may still block the hidden capture browser, and copy-protected videos can't be transcribed.

## Video transcripts

1. **Captions first.** If the video has captions in the chosen language (uploaded or auto-generated), they're downloaded with yt-dlp. This takes a few seconds.

   **Sites yt-dlp doesn't know** (course platforms, dashboards, custom players): the tool opens the page in the signed-in browser, starts the player, and picks up the video stream it loads (HLS `.m3u8`, DASH `.mpd`, `.mp4`) or an embedded YouTube/Vimeo/Wistia/Loom player. Copy-protected (DRM) videos can't be transcribed.

2. **Otherwise, Whisper.** The audio is downloaded and transcribed locally with [faster-whisper](https://github.com/SYSTRAN/faster-whisper). The model is downloaded once on first use (Fast is about 150 MB, Balanced about 500 MB, Most accurate about 1.5 GB) and cached in `~/.cache/huggingface`.

On CPU, Balanced takes roughly 10–25 minutes per hour of audio; Fast is about 3 times quicker. To use an NVIDIA GPU, install the CUDA 12 libraries into the venv (`.venv\Scripts\pip install nvidia-cublas-cu12 nvidia-cudnn-cu12`) and start the server with `WHISPER_DEVICE=cuda`. If CUDA can't load, it falls back to CPU.

Output: `.txt` (paragraphs), `.md` (title, source and timestamped paragraphs) or `.srt` (subtitles). In the web app, each timestamp links to that moment in the video.

Only transcribe videos you have the right to use. Some sites' terms forbid downloading.

## Limits

- With scripts removed, interactive parts of the HTML (for example a theme toggle) stop working. Use "Keep the site's JavaScript" if you need them.
- Videos and iframes still point to their original URLs.
