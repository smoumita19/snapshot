// Turn every <link rel=stylesheet> into an inline <style>.
// Cross-origin sheets are locked by CORS, so their rules can't be read or rewritten in the
// page. Fetching them from Node (with the page's cookies) and inlining them makes every
// rule editable, which the PDF fixes and the HTML export both rely on.

/** Fetch a URL from Node (no CORS limits), using the browser context's cookies. */
export async function fetchResource(context, url) {
  const res = await context.request.get(url, { timeout: 20000, failOnStatusCode: false });
  if (!res.ok()) throw new Error(`HTTP ${res.status()} for ${url}`);
  return { body: await res.body(), contentType: (res.headers()['content-type'] || '').split(';')[0].trim() };
}

export async function inlineLinkedStylesheets(page, context) {
  const links = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel~="stylesheet"][href]')].map((l, i) => {
      l.setAttribute('data-snap-id', String(i));
      return { id: String(i), href: l.href, disabled: l.disabled };
    })
  );
  for (const link of links) {
    if (link.disabled) continue;
    try {
      const css = await fetchCssRecursive(context, link.href);
      await page.evaluate(({ id, css, href }) => {
        const l = document.querySelector(`link[data-snap-id="${id}"]`);
        if (!l) return;
        const s = document.createElement('style');
        if (l.media && l.media !== 'all') s.media = l.media;
        s.setAttribute('data-snap-href', href);
        s.textContent = css;
        l.replaceWith(s);
      }, { id: link.id, css, href: link.href });
    } catch { /* keep the original <link> */ }
  }
  await page.evaluate(() => document.fonts.ready);
}

function absolutizeCssUrls(css, baseUrl) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
    if (/^(data:|#|about:|blob:)/i.test(u.trim())) return m;
    try { return `url("${new URL(u.trim(), baseUrl).href}")`; } catch { return m; }
  });
}

async function fetchCssRecursive(context, url, depth = 0) {
  const { body } = await fetchResource(context, url);
  let css = absolutizeCssUrls(body.toString('utf8'), url);
  if (depth > 4) return css;
  // Resolve @import url(...) / @import "..." recursively.
  const importRe = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?\s*([^;]*);/g;
  for (const m of [...css.matchAll(importRe)]) {
    try {
      const inner = await fetchCssRecursive(context, new URL(m[2], url).href, depth + 1);
      const media = m[3].trim();
      css = css.replace(m[0], media ? `@media ${media} {\n${inner}\n}` : inner);
    } catch { /* leave the @import as-is */ }
  }
  return css;
}
