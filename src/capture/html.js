// Self-contained HTML output: one .html file that opens offline and looks like the page.
// Runs inside the page: serializes the live CSSOM (including CSS-in-JS), embeds images,
// fonts and icons as data: URIs (fetched from Node via fetchResource), freezes canvases
// and form state, makes links absolute and, by default, strips scripts.
import { fetchResource } from './stylesheets.js';

export async function buildSelfContainedHtml(page, context, { keepScripts, sourceUrl }) {
  const cache = new Map();
  await page.exposeFunction('__snapToDataUri', async (url) => {
    if (cache.has(url)) return cache.get(url);
    const p = (async () => {
      try {
        const { body, contentType } = await fetchResource(context, url);
        const type = contentType || guessType(url);
        return `data:${type};base64,${body.toString('base64')}`;
      } catch {
        return url; // leave the original URL if it can't be fetched
      }
    })();
    cache.set(url, p);
    return p;
  });

  return page.evaluate(async ({ keepScripts, sourceUrl }) => {
    const toData = (u) => window.__snapToDataUri(u);
    const abs = (u, base = document.baseURI) => { try { return new URL(u, base).href; } catch { return u; } };

    async function inlineCssUrls(css, base) {
      const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
      const urls = new Set();
      for (const m of css.matchAll(re)) {
        const u = m[2].trim();
        if (!/^(data:|#|about:|blob:)/i.test(u)) urls.add(u);
      }
      const map = new Map();
      await Promise.all([...urls].map(async (u) => map.set(u, await toData(abs(u, base)))));
      return css.replace(re, (m, q, u) => (map.has(u.trim()) ? `url("${map.get(u.trim())}")` : m));
    }

    const serializeRules = (rules) => [...rules].map((r) => {
      if (r instanceof CSSImportRule) {
        try {
          const inner = serializeRules(r.styleSheet.cssRules);
          const media = r.media && r.media.mediaText;
          return media ? `@media ${media}{${inner}}` : inner;
        } catch { return r.cssText; }
      }
      return r.cssText;
    }).join('\n');

    // 1. Style elements: write the live CSSOM back as text (captures CSS-in-JS injected via insertRule).
    for (const s of document.querySelectorAll('style')) {
      let css = s.textContent;
      try {
        if (s.sheet && s.sheet.cssRules) {
          const live = serializeRules(s.sheet.cssRules);
          if (live.trim()) css = live;
        }
      } catch { /* keep text */ }
      s.textContent = await inlineCssUrls(css, s.getAttribute('data-snap-href') || document.baseURI);
    }
    // Constructable stylesheets (used by some frameworks) aren't in the DOM at all.
    for (const sheet of document.adoptedStyleSheets || []) {
      const s = document.createElement('style');
      s.textContent = await inlineCssUrls(serializeRules(sheet.cssRules), document.baseURI);
      document.head.appendChild(s);
    }
    // Remaining <link rel=stylesheet> (couldn't be fetched earlier): keep, but absolute.
    document.querySelectorAll('link[href]').forEach((l) => l.setAttribute('href', l.href));

    // 2. Inline style attributes with url(...)
    for (const el of document.querySelectorAll('[style*="url("]')) {
      el.setAttribute('style', await inlineCssUrls(el.getAttribute('style'), document.baseURI));
    }

    // 3. Images: freeze the source the browser actually chose, embed it.
    document.querySelectorAll('picture source').forEach((s) => s.remove());
    await Promise.all([...document.querySelectorAll('img')].map(async (img) => {
      const src = img.currentSrc || img.src;
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.removeAttribute('loading');
      if (src && !src.startsWith('data:')) img.setAttribute('src', await toData(src));
    }));
    await Promise.all([...document.querySelectorAll('image, use')].map(async (el) => {
      for (const attr of ['href', 'xlink:href']) {
        const v = el.getAttribute(attr);
        if (v && !v.startsWith('#') && !v.startsWith('data:') && el.tagName.toLowerCase() === 'image') {
          el.setAttribute(attr, await toData(abs(v)));
        }
      }
    }));
    await Promise.all([...document.querySelectorAll('video[poster]')].map(async (v) => {
      v.setAttribute('poster', await toData(v.poster));
    }));
    document.querySelectorAll('video source[src], audio source[src], video[src], audio[src], iframe[src]')
      .forEach((el) => el.setAttribute('src', el.src));
    await Promise.all([...document.querySelectorAll('link[rel~="icon"][href]')].map(async (l) => {
      l.setAttribute('href', await toData(l.href));
    }));

    // 4. Canvas -> static image.
    for (const c of document.querySelectorAll('canvas')) {
      try {
        const img = document.createElement('img');
        img.src = c.toDataURL();
        img.className = c.className;
        img.setAttribute('style', c.getAttribute('style') || '');
        img.style.width = c.clientWidth + 'px';
        img.style.height = c.clientHeight + 'px';
        c.replaceWith(img);
      } catch { /* tainted canvas */ }
    }

    // 5. Freeze form state.
    document.querySelectorAll('input').forEach((i) => {
      if (i.type === 'checkbox' || i.type === 'radio') i.toggleAttribute('checked', i.checked);
      else if (i.type !== 'password' && i.type !== 'file') i.setAttribute('value', i.value);
    });
    document.querySelectorAll('textarea').forEach((t) => (t.textContent = t.value));
    document.querySelectorAll('select option').forEach((o) => o.toggleAttribute('selected', o.selected));

    // 6. Links: make absolute so they still work from a local file (keep in-page #anchors).
    document.querySelectorAll('a[href]').forEach((a) => {
      const raw = a.getAttribute('href');
      if (!raw.startsWith('#')) a.setAttribute('href', a.href);
    });

    // 7. Scripts: by default strip them, so frameworks don't re-render/break the snapshot.
    if (!keepScripts) {
      document.querySelectorAll('script, link[rel="modulepreload"], link[rel="preload"], link[rel="prefetch"]').forEach((s) => s.remove());
      for (const el of document.querySelectorAll('*')) {
        for (const attr of [...el.attributes]) if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      }
    } else {
      document.querySelectorAll('script[src]').forEach((s) => s.setAttribute('src', s.src));
    }
    document.querySelectorAll('meta[http-equiv="Content-Security-Policy" i], base').forEach((m) => m.remove());
    document.querySelectorAll('[data-snap-id], [data-snap-href]').forEach((el) => {
      el.removeAttribute('data-snap-id');
      el.removeAttribute('data-snap-href');
    });
    if (!document.querySelector('meta[charset]')) {
      const m = document.createElement('meta');
      m.setAttribute('charset', 'utf-8');
      document.head.prepend(m);
    }

    const doctype = document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : '<!DOCTYPE html>';
    const note = `<!-- Saved from ${sourceUrl} on ${new Date().toISOString()} by page-snapshot -->`;
    return `${doctype}\n${note}\n${document.documentElement.outerHTML}`;
  }, { keepScripts, sourceUrl });
}

function guessType(url) {
  const ext = (new URL(url).pathname.split('.').pop() || '').toLowerCase();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2',
    ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject', css: 'text/css',
  }[ext] || 'application/octet-stream';
}
