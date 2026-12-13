// URL -> PDF or self-contained HTML.
// Pipeline: open page in the signed-in browser -> load fully -> inline stylesheets ->
// build the PDF (pdf.js) or HTML (html.js).
import { withContext, withBundledContext, redirectedToLogin, loginRequired } from '../browser/index.js';
import { safeFilename } from '../util.js';
import { loadFully } from './load.js';
import { inlineLinkedStylesheets } from './stylesheets.js';
import { buildPdf } from './pdf.js';
import { buildSelfContainedHtml } from './html.js';

/**
 * @param {object} opts
 * @param {string} opts.url
 * @param {'pdf'|'html'} opts.format
 * @param {'screen'|'single'|'a4'} [opts.layout]  PDF layout
 * @param {number} [opts.width]   viewport width in CSS px
 * @param {number} [opts.height]  viewport height in CSS px
 * @param {'light'|'dark'|'no-preference'} [opts.colorScheme]
 * @param {boolean} [opts.keepScripts]  HTML only
 * @returns {Promise<{buffer: Buffer, filename: string, contentType: string, title: string}>}
 */
export async function capture(opts) {
  const {
    url,
    format = 'pdf',
    layout = 'single',
    width = 1440,
    height = 900,
    colorScheme = 'no-preference',
    keepScripts = false,
  } = opts;

  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http(s) URLs are supported.');

  const render = async (context) => {
    const page = await context.newPage();
    try {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await loadFully(page, url);
      if (redirectedToLogin(url, page.url())) throw loginRequired(url, 'its login page instead of this page');

      await inlineLinkedStylesheets(page, context);
      const title = (await page.title()) || parsed.hostname;
      const base = safeFilename(title);

      if (format === 'html') {
        const html = await buildSelfContainedHtml(page, context, { keepScripts, sourceUrl: url });
        return { buffer: Buffer.from(html, 'utf8'), filename: base + '.html', contentType: 'text/html; charset=utf-8', title };
      }
      const buffer = await buildPdf(page, { layout, width, height });
      return { buffer, filename: base + '.pdf', contentType: 'application/pdf', title };
    } finally {
      await page.close().catch(() => {});
    }
  };

  return withContext(async (context) => {
    try {
      return await render(context);
    } catch (err) {
      // On macOS, full Chrome fails to print pages with many colour emoji. The bundled
      // headless Chromium prints them fine, so load the page again there.
      if (!/Printing failed/.test(err.message)) throw err;
      return withBundledContext(context, render);
    }
  });
}
