// Page logic for the web UI. Talks to the JSON API in src/server/routes.
const $ = (id) => document.getElementById(id);
const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const ICONS = { spin: icon('spin', 'spin'), ok: icon('check'), err: icon('alert') };
const MODES = {
  page: { label: 'Page URL', placeholder: 'Paste a link', go: 'Snap it', title: 'Save any web page, exactly as it looks.' },
  video: { label: 'Video URL', placeholder: 'Paste a video link', go: 'Transcribe', title: 'Turn any video into text.' },
};
let mode = 'page';
let busy = false;
let paragraphs = [];
let videoUrl = '';
let timer = null;

// fetch() rejects with a TypeError when the server can't be reached.
const explain = (err) => err instanceof TypeError
  ? 'Lost the connection to Snapshot. Check that it is still running in your terminal, then try again.'
  : err.message;

function remember(key, value) { try { localStorage.setItem(key, value); } catch {} }
function recall(key) { try { return localStorage.getItem(key); } catch { return null; } }

// ---------- mode tabs
function setMode(m, focus) {
  mode = m;
  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.mode === m;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  });
  $('form').setAttribute('aria-labelledby', 'tab-' + m);
  $('pageOpts').classList.toggle('hidden', m !== 'page');
  $('videoOpts').classList.toggle('hidden', m !== 'video');
  $('urlLabel').textContent = MODES[m].label;
  $('url').placeholder = MODES[m].placeholder;
  $('goText').textContent = MODES[m].go;
  $('heading').textContent = MODES[m].title;
  remember('ps-mode', m);
  drawStage();
}
document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => setMode(t.dataset.mode));
  t.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') setMode(mode === 'page' ? 'video' : 'page', true);
  });
});

// Switch to the video tab automatically when a video link is pasted.
$('url').addEventListener('input', () => {
  if (/(youtube\.com\/(watch|shorts|live)|youtu\.be\/|vimeo\.com\/\d|\.(mp4|webm|mp3|m4a)(\?|$))/i.test($('url').value)) setMode('video');
});

const picked = (name) => document.querySelector(`input[name=${name}]:checked`).value;
const fmt = () => picked('format');

// ---------- viewfinder: draws what the current choices will produce
const CAPTIONS = {
  single: 'The whole page in one continuous scroll.',
  screen: 'One PDF page per screen height.',
  a4: "Ready for paper, in the site's own print style.",
  html: 'One file with images and fonts inside. Works offline.',
  video: 'Text with timestamps, ready to search, copy or download.',
};
const theme = () => picked('scheme') === 'auto'
  ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  : picked('scheme');

function drawStage() {
  const show = mode === 'video' ? 'video' : fmt() === 'html' ? 'html' : picked('layout');
  $('stage').dataset.show = show;
  $('stage').dataset.paper = mode === 'page' ? theme() : 'light';
  $('caption').textContent = CAPTIONS[show];
  showResult(null);
  $('txCard').classList.add('hidden');
  $('stage').classList.remove('has-tx');
}

/** Put the saved file itself in the viewfinder, or (null) go back to the drawing. */
function showResult(src, isHtml) {
  const old = $('result');
  const frame = old.cloneNode();
  frame.classList.toggle('hidden', !src);
  frame.removeAttribute('src');
  // Saved HTML is someone else's page: no scripts and no access to this app.
  if (isHtml) frame.setAttribute('sandbox', ''); else frame.removeAttribute('sandbox');
  if (src) frame.src = src;
  old.replaceWith(frame);
  $('stage').classList.toggle('has-result', !!src);
}

/** The camera flash. */
function flash() {
  $('flash').classList.remove('on');
  void $('flash').offsetWidth; // restart the animation
  $('flash').classList.add('on');
}
const syncFormat = () => {
  $('layoutBox').classList.toggle('hidden', fmt() !== 'pdf');
  $('scriptsBox').classList.toggle('hidden', fmt() !== 'html');
};
document.querySelectorAll('.seg input').forEach((r) => r.addEventListener('change', () => { syncFormat(); drawStage(); }));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!$('stage').matches('.has-result, .has-tx')) drawStage(); });
syncFormat();
setMode(recall('ps-mode') === 'video' ? 'video' : 'page');

// ---------- status card
function showStatus(kind, title, sub = '', progress) {
  $('status').className = 'status ' + (kind === 'busy' ? '' : kind);
  $('statusIcon').innerHTML = ICONS[kind === 'busy' ? 'spin' : kind];
  $('statusTitle').textContent = title;
  $('statusSub').textContent = sub;
  const bar = $('bar');
  bar.classList.toggle('hidden', kind !== 'busy');
  bar.classList.toggle('indet', progress == null);
  bar.querySelector('i').style.width = progress == null ? '' : Math.round(progress * 100) + '%';
  $('statusActions').classList.add('hidden');
  $('statusActions').innerHTML = '';
}
function setBusy(b) {
  busy = b;
  $('go').disabled = b;
  $('stage').classList.toggle('busy', b);
  clearInterval(timer);
}
const elapsed = (t0) => {
  const s = Math.round((Date.now() - t0) / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (busy) return;
  const url = $('url').value.trim();
  if (!url) return $('url').focus();
  (mode === 'page' ? convertPage : transcribeVideo)(url);
});

// ---------- web page → PDF / HTML
async function convertPage(url) {
  drawStage();
  const isHtml = fmt() === 'html';
  const scripted = isHtml && $('keepScripts').checked;
  setBusy(true);
  const t0 = Date.now();
  const tick = () => showStatus('busy', 'Hold still…', `Loading every image and font. ${elapsed(t0)}`);
  tick();
  timer = setInterval(tick, 1000);
  try {
    const res = await fetch('/api/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        format: fmt(),
        layout: picked('layout'),
        colorScheme: theme(),
        width: $('width').value,
        height: $('height').value,
        keepScripts: $('keepScripts').checked,
      }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = decodeURIComponent((cd.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || `page.${fmt()}`);
    const href = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setBusy(false);
    showStatus('ok', 'Got it. Saved to your downloads.', `${name} · ${formatSize(blob.size)} · ${elapsed(t0)}`);
    const open = Object.assign(document.createElement('a'), { href, target: '_blank', rel: 'noopener', className: 'btn', textContent: 'Open file' });
    const again = Object.assign(document.createElement('a'), { href, download: name, className: 'btn', textContent: 'Download again' });
    // A page that kept its scripts would run them with access to this app, so it isn't opened from here.
    $('statusActions').append(...(scripted ? [again] : [open, again]));
    flash();
    showResult(isHtml ? href : href + '#toolbar=0&navpanes=0&view=FitH', isHtml);
    $('caption').textContent = name;
    $('statusActions').classList.remove('hidden');
  } catch (err) {
    setBusy(false);
    showStatus('err', 'Could not save this page', explain(err));
  }
}

// ---------- video → transcript
async function transcribeVideo(url) {
  drawStage();
  setBusy(true);
  const t0 = Date.now();
  let last = { stage: 'Starting…', progress: null };
  const draw = () => showStatus('busy', last.stage, `Elapsed ${elapsed(t0)}`, last.progress);
  draw();
  timer = setInterval(draw, 1000);
  try {
    const res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, language: $('lang').value, model: $('model').value, forceWhisper: $('forceWhisper').checked }),
    });
    const { id, error } = await res.json();
    if (!res.ok) throw new Error(error || res.statusText);

    let job;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      const r = await fetch('/api/jobs/' + id);
      job = await r.json();
      if (!r.ok) throw new Error(job.error || r.statusText);
      if (job.status === 'error') throw new Error(job.error);
      if (job.status === 'done') break;
      last = { stage: job.stage, progress: job.progress };
      draw();
    }
    setBusy(false);
    showStatus('ok', 'Transcript ready', `From ${job.sourceLabel} · ${elapsed(t0)}`);
    showTranscript(job);
  } catch (err) {
    setBusy(false);
    showStatus('err', 'Could not transcribe this video', explain(err));
  }
}

function showTranscript(job) {
  paragraphs = job.paragraphs;
  videoUrl = job.url;
  $('txTitle').textContent = job.title;
  const pills = [job.sourceLabel, job.duration ? clock(job.duration) : null, job.language ? job.language.toUpperCase() : null,
    `${paragraphs.reduce((n, p) => n + p.text.split(/\s+/).length, 0).toLocaleString()} words`].filter(Boolean);
  $('txMeta').textContent = pills.join(' · ');
  for (const f of ['txt', 'md', 'srt']) $('dl-' + f).href = `/api/jobs/${job.id}/download?format=${f}`;
  $('search').value = '';
  renderParas('');
  $('txCard').classList.remove('hidden');
  $('stage').classList.add('has-tx');
}

function timeLink(sec) {
  try {
    const u = new URL(videoUrl);
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) { u.searchParams.set('t', Math.floor(sec) + 's'); return u.href; }
    if (/(^|\.)vimeo\.com$/.test(u.hostname)) { u.hash = 't=' + Math.floor(sec) + 's'; return u.href; }
  } catch {}
  return videoUrl;
}

function renderParas(q) {
  const body = $('txBody');
  const needle = q.trim().toLowerCase();
  const list = needle ? paragraphs.filter((p) => p.text.toLowerCase().includes(needle)) : paragraphs;
  if (!list.length) {
    body.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No matches.' }));
    return;
  }
  body.replaceChildren(...list.map((p) => {
    const row = document.createElement('div');
    row.className = 'para';
    const a = Object.assign(document.createElement('a'), { href: timeLink(p.start), target: '_blank', rel: 'noopener', textContent: p.clock, title: 'Open the video at this point' });
    const text = document.createElement('p');
    if (needle) {
      const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      let i = 0;
      for (const m of p.text.matchAll(re)) {
        text.append(p.text.slice(i, m.index), Object.assign(document.createElement('mark'), { textContent: m[0] }));
        i = m.index + m[0].length;
      }
      text.append(p.text.slice(i));
    } else {
      text.textContent = p.text;
    }
    row.append(a, text);
    return row;
  }));
}
$('search').addEventListener('input', (e) => renderParas(e.target.value));

$('copyBtn').addEventListener('click', async () => {
  const label = $('copyBtn').querySelector('span');
  try {
    await navigator.clipboard.writeText(paragraphs.map((p) => p.text).join('\n\n'));
    label.textContent = 'Copied';
  } catch {
    label.textContent = 'Copy failed';
  }
  setTimeout(() => (label.textContent = 'Copy'), 1500);
});

// ---------- logins
let loginPoll = null;
let finishing = false;

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function loginMessage(text, isErr) {
  const m = $('loginMsg');
  m.textContent = text || '';
  m.className = 'login-msg' + (isErr ? ' err' : '') + (text ? '' : ' hidden');
}

function renderSession(s, wasOpen) {
  $('loginLive').classList.toggle('hidden', !s.loginOpen);
  $('loginToggle').classList.toggle('hidden', s.loginOpen);
  if (s.loginOpen) {
    $('loginForm').classList.add('hidden');
    try { $('loginHost').textContent = new URL(s.loginUrl).hostname.replace(/^www\./, ''); } catch {}
  }
  const sites = $('sites');
  sites.replaceChildren();
  if (s.sites.length && !s.loginOpen) {
    const label = Object.assign(document.createElement('span'), { className: 'sites-label', textContent: 'Signed in to' });
      sites.append(label, ...s.sites.map((h) => Object.assign(document.createElement('span'), { className: 'site', textContent: h })));
    const out = Object.assign(document.createElement('button'), { type: 'button', className: 'linkbtn', textContent: 'Sign out of all' });
    out.addEventListener('click', signOut);
    sites.append(out);
  }
  clearInterval(loginPoll);
  if (s.loginOpen) loginPoll = setInterval(refreshSession, 2000);
  else if (wasOpen && !finishing) {
    loginMessage('The Chrome window was closed and your login was saved. If pages still show a login screen, sign in again.');
  }
}

let lastOpen = false;
async function refreshSession() {
  try {
    const s = await api('/api/session');
    renderSession(s, lastOpen);
    lastOpen = s.loginOpen;
  } catch { /* server restarting */ }
}

$('loginToggle').addEventListener('click', () => {
  const f = $('loginForm');
  f.classList.toggle('hidden');
  loginMessage('');
  if (!f.classList.contains('hidden')) {
    if (!$('loginUrl').value) {
      try { $('loginUrl').value = new URL($('url').value.trim()).origin; } catch {}
    }
    $('loginUrl').focus();
  }
});
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  loginMessage('');
  try {
    const s = await api('/api/session/login', { url: $('loginUrl').value.trim() });
    renderSession(s, false);
    lastOpen = s.loginOpen;
  } catch (err) {
    loginMessage(explain(err), true);
  }
});

$('loginDone').addEventListener('click', async () => {
  finishing = true;
  $('loginDone').disabled = true;
  $('loginDone').textContent = 'Saving login…';
  try {
    const s = await api('/api/session/done', {});
    renderSession(s, false);
    lastOpen = false;
    loginMessage('Saved. Captures and transcripts will now use this login.');
  } catch (err) {
    loginMessage(explain(err), true);
  } finally {
    finishing = false;
    $('loginDone').disabled = false;
    $('loginDone').textContent = "I'm signed in";
  }
});

$('loginCancel').addEventListener('click', async () => {
  finishing = true;
  try { renderSession(await api('/api/session/close', {}), false); } catch {}
  lastOpen = false;
  finishing = false;
  loginMessage('');
  setTimeout(refreshSession, 1500);
});

async function signOut() {
  if (!confirm('Sign out of every site? This deletes the saved browser profile.')) return;
  try {
    renderSession(await api('/api/session/signout', {}), false);
    loginMessage('Signed out of all sites.');
  } catch (err) {
    loginMessage(explain(err), true);
  }
}

refreshSession();

function clock(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(s).padStart(2, '0');
}
function formatSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }
