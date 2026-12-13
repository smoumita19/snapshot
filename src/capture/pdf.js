// PDF output in three layouts:
//   single: the whole page on one very tall page (split only past Chrome's ~200 inch limit)
//   screen: one screen-sized slice per page
//   a4:     the site's own print stylesheet on A4
// "single" and "screen" print with screen CSS, after the fixes in page-fixes.js.
import { bakeColorScheme, freezeViewportUnits, unstickElements, expandInnerScrollerIfNeeded, hideOffscreenFixed, wrapCodeLines } from './page-fixes.js';

const MAX_PDF_PAGE_PX = 17500; // Chrome/PDF limit is ~200 inches (19200 px) per page; leave room for slack
const NO_MARGIN = { top: 0, right: 0, bottom: 0, left: 0 };

export async function buildPdf(page, { layout, width, height }) {
  await hideOffscreenFixed(page); // before anything changes the layout
  if (layout === 'a4') {
    await page.emulateMedia({ media: 'print' });
    await wrapCodeLines(page);
    await page.addStyleTag({ content: '*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}' });
    return page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  }

  await page.emulateMedia({ media: 'screen' });
  await bakeColorScheme(page);
  if (layout === 'single') {
    await freezeViewportUnits(page, height);
    await unstickElements(page);
  }
  await expandInnerScrollerIfNeeded(page);
  await page.addStyleTag({
    content: '@page{margin:0!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}',
  });
  await page.waitForTimeout(200);

  if (layout === 'single') return singlePagePdf(page, width);

  // 'screen': fixed sidebars/headers repeat on every page, like on screen.
  return page.pdf({ width: `${width}px`, height: `${height}px`, printBackground: true, margin: NO_MARGIN });
}

/**
 * Keep 100% scale. If the page is longer than a PDF page can be, split it into as few
 * equal, very tall pages as needed. Chrome can't split a text line or an image across
 * pages, so content near each break gets pushed down a little: give every page some
 * slack, and if it still spills onto an extra, nearly empty page, retry with more.
 */
async function singlePagePdf(page, width) {
  const fullHeight = await page.evaluate(() =>
    Math.ceil(Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0))
  );
  await page.addStyleTag({
    content: '*{break-inside:auto!important;break-before:auto!important;break-after:auto!important}',
  });
  const pages = Math.ceil((fullHeight + 2) / MAX_PDF_PAGE_PX);
  let pdf;
  for (const slack of [0.01, 0.03, 0.08]) {
    pdf = await page.pdf({
      width: `${width}px`,
      height: `${Math.ceil(((fullHeight + 2) / pages) * (1 + slack)) + 40}px`,
      printBackground: true,
      margin: NO_MARGIN,
    });
    if (countPdfPages(pdf) <= pages) break;
  }
  return pdf;
}

function countPdfPages(buf) {
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
}
