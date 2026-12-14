<div align="center">

<img src="public/favicon.svg" width="88" alt="Snapshot logo">

# Snapshot

**Say cheese, internet.** 📸

Paste a link. Get the page as a PDF or a single HTML file.<br>
Paste a video. Get the transcript.

[Get started](#get-started) · [What it does](#what-it-does) · [When things go wrong](#when-things-go-wrong) · [Join in](#join-in)

<img src="docs/screenshot.png" width="760" alt="The Snapshot app: a box for the link and the options on the left, and a yellow viewfinder on the right showing what you'll get">

</div>

## Why?

Because "Print → Save as PDF" takes a beautiful web page and gives you back a ransom note. Half the images are missing, the dark theme is gone, and the menu is stamped on all 24 pages.

Snapshot opens the page in a real Chrome, scrolls to the bottom so the lazy images wake up, waits for everyone to be ready, and *then* takes the picture.

It all happens on your computer. No account, no upload, no AI service reading over your shoulder.

## Get started

You need [Node](https://nodejs.org) 20 or newer. For video transcripts, you also need [Python](https://www.python.org) 3.9 or newer.

```bash
npm install
npm run setup     # fetches Chromium, yt-dlp and Whisper. Good time for a coffee ☕
npm start
```

Open **http://localhost:3000**, paste a link, press **Snap it**. That's the whole manual.

## What it does

### 🖼️ Web pages

| Save as | Good for |
|---|---|
| **PDF, one long page** | The full page in one continuous scroll. Text stays selectable and links still work. Really long pages are split into a few very tall ones. |
| **PDF, screens** | One page per screen height, like flipping through slides. |
| **PDF, A4** | Actual paper. Remember paper? Uses the site's own print styles. |
| **HTML file** | One file with the images, fonts and styles packed inside. Works on a plane. |

### 🎬 Video transcripts

Works with YouTube, Vimeo, direct video links and [a very long list of other sites](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md). Download as `.txt`, `.md` or `.srt` subtitles.

1. **Video has captions?** Snapshot grabs those. Takes seconds.
2. **No captions?** It listens to the audio itself with [Whisper](https://github.com/SYSTRAN/faster-whisper), right on your machine.

Whisper downloads its model the first time you use it:

| Accuracy | Download | Speed |
|---|---|---|
| Fast | about 150 MB | About 3 times quicker than Balanced |
| Balanced | about 500 MB | Roughly 10–25 minutes per hour of audio |
| Most accurate | about 1.5 GB | Slow. Go for a walk. |

Whisper is good, not perfect. In our test it heard an elephant's "trunks" as "punks". Proofread before you quote anyone.

### 🔐 Pages behind a login

Click **Sign in to a site**. A normal Chrome window opens, you sign in as usual, and Snapshot remembers it for next time.

> [!WARNING]
> Your logins are stored in `browser-profile/` and `signed-in-sites.json`. Treat them like passwords: never share or commit them. Git already ignores both. **Sign out of all** deletes them.

## For terminal people

```bash
npm run cli -- https://example.com                              # PDF, one long page
npm run cli -- https://example.com --layout a4                  # PDF for paper
npm run cli -- https://example.com --format html                # one HTML file
npm run cli -- https://example.com --scheme dark --out page.pdf
```

All options: `--format pdf|html`, `--layout single|screen|a4`, `--width 1440`, `--height 900`, `--scheme light|dark`, `--keep-scripts`, `--out <file>`.

## When things go wrong

| What you see | What to do |
|---|---|
| YouTube suddenly stops working | YouTube changes often. Run `npm run setup` again to get the latest yt-dlp. |
| You saved a lovely PDF of a login page | Sign in to the site first (see above). |
| "The browser profile is in use" | Two Snapshots can't share one Chrome profile. Close the other one, or the sign-in window. |
| Buttons in a saved HTML file do nothing | Scripts are removed so the page stays put. Try **More options → Keep the site's JavaScript**. |
| "This video is copy-protected" | That's DRM. Snapshot can't transcribe those. |
| Port 3000 is taken | Run `PORT=3001 npm start`. |

Have an NVIDIA graphics card? [The architecture guide](docs/ARCHITECTURE.md#configuration) shows how to make Whisper use it.

**Keep it on your own computer.** Snapshot opens any link it's given, using your logins, so it only listens on `localhost`. Please don't put it on the public internet as it is.

## Join in

Found a page that comes out weird? That's the most useful bug report there is. Open an issue with the link, the layout you picked, and what looked wrong.

Want to fix it yourself? Even better:

1. Run `npm start`. The server restarts by itself whenever you save a source file. (That also cancels any conversion in progress.)
2. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for a map of the code and a list of good pages to test with.
3. Send a pull request with a before and after.

## Be nice

Only save or transcribe things you have the right to use. Some sites' terms don't allow downloading.

## Thanks

Snapshot stands on the shoulders of [Playwright](https://playwright.dev), [yt-dlp](https://github.com/yt-dlp/yt-dlp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), [FFmpeg](https://ffmpeg.org), [Express](https://expressjs.com) and the [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) typeface.

## License

[MIT](LICENSE). Use it, change it, share it. Those tools keep their own licenses.
