// Load a page completely: wait for the network, scroll to trigger lazy content,
// then wait for fonts and images.
export async function loadFully(page, url) {
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  } catch {
    // Some sites never go network-idle (analytics, websockets). "load" is good enough.
    await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  }

  // Scroll through the page (and any big inner scroller) to trigger lazy-loaded content.
  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const scrollers = [document.scrollingElement || document.documentElement];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 50 && el.clientHeight > innerHeight * 0.5) {
        scrollers.push(el);
      }
    }
    for (const s of scrollers) {
      for (let y = 0; y < s.scrollHeight; y += Math.max(200, innerHeight * 0.8)) {
        s.scrollTop = y;
        await sleep(120);
      }
      s.scrollTop = 0;
    }
    window.scrollTo(0, 0);
    document.querySelectorAll('img[loading="lazy"]').forEach((img) => (img.loading = 'eager'));
  });

  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].filter((i) => !i.complete).map(
        (i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 5000); })
      )
    );
  });
  await page.waitForTimeout(300);
}
