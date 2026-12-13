// In-page rewrites that make a printed page look like the page on screen.
// Each runs inside the page via page.evaluate and edits the live DOM/CSSOM.

/**
 * Chrome evaluates `prefers-color-scheme` as light while printing, so a site that is dark
 * on screen comes out light in the PDF. Resolve those media queries now, as they match
 * on screen: keep the matching blocks as plain rules and drop the others.
 */
export async function bakeColorScheme(page) {
  await page.evaluate(() => {
    const isDark = matchMedia('(prefers-color-scheme: dark)').matches;
    const resolve = (list) => {
      for (let i = list.cssRules.length - 1; i >= 0; i--) {
        const r = list.cssRules[i];
        if (r instanceof CSSMediaRule && /prefers-color-scheme/.test(r.conditionText)) {
          const matches = matchMedia(r.conditionText).matches;
          const inner = [...r.cssRules].map((x) => x.cssText);
          list.deleteRule(i);
          if (matches) {
            for (let j = inner.length - 1; j >= 0; j--) {
              try { list.insertRule(inner[j], i); } catch { /* unsupported rule */ }
            }
          }
        } else if (r.cssRules) {
          try { resolve(r); } catch { /* skip */ }
        }
      }
    };
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      try { resolve(sheet); } catch { /* cross-origin, skip */ }
    }
    // <picture><source media="(prefers-color-scheme: …)"> picks images by theme too.
    document.querySelectorAll('source[media*="prefers-color-scheme"]').forEach((s) => {
      if (matchMedia(s.media).matches) s.removeAttribute('media');
      else s.remove();
    });
    // Built-in widgets (scrollbars, form controls) follow the `color-scheme` property.
    if (isDark) document.documentElement.style.setProperty('color-scheme', 'dark');
  });
}

/**
 * On a single tall PDF page, "100vh" would mean the whole page height and blow up
 * hero sections. Rewrite vh-style units in all CSS rules to fixed px values.
 */
export async function freezeViewportUnits(page, vpHeight) {
  await page.evaluate((vh) => {
    const re = /(-?\d*\.?\d+)(s|l|d)?vh\b/g;
    const fix = (val) => val.replace(re, (_, n) => `${(parseFloat(n) * vh) / 100}px`);
    const walk = (rules) => {
      for (const r of rules) {
        if (r.style) {
          for (let i = 0; i < r.style.length; i++) {
            const p = r.style[i];
            const v = r.style.getPropertyValue(p);
            if (/vh\b/.test(v)) r.style.setProperty(p, fix(v), r.style.getPropertyPriority(p));
          }
        }
        if (r.cssRules) walk(r.cssRules);
      }
    };
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      try { walk(sheet.cssRules); } catch { /* cross-origin, skip */ }
    }
    for (const el of document.querySelectorAll('[style*="vh"]')) {
      el.setAttribute('style', fix(el.getAttribute('style')));
    }
  }, vpHeight);
}

/**
 * Chrome's print engine places position:sticky elements unpredictably on very tall pages.
 * Put them back in normal flow, which is how they look in a full-page screenshot.
 */
export async function unstickElements(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      if (getComputedStyle(el).position !== 'sticky') continue;
      const h = el.getBoundingClientRect().height;
      const parent = el.parentElement && getComputedStyle(el.parentElement).display;
      el.style.setProperty('position', 'relative', 'important');
      el.style.setProperty('top', 'auto', 'important');
      el.style.setProperty('bottom', 'auto', 'important');
      // A screen-tall pinned sidebar: let it run the full length of its column, so its
      // background doesn't stop after one screen and none of its content is scrolled away.
      if (h >= innerHeight * 0.8 && /grid|flex/.test(parent || '')) {
        el.style.setProperty('height', 'auto', 'important');
        el.style.setProperty('max-height', 'none', 'important');
        el.style.setProperty('overflow', 'visible', 'important');
        el.style.setProperty('align-self', 'stretch', 'important');
      }
    }
  });
}

/** Apps whose body doesn't scroll (content lives in an inner scroll box) would print one screen only. */
export async function expandInnerScrollerIfNeeded(page) {
  await page.evaluate(() => {
    const root = document.scrollingElement || document.documentElement;
    if (root.scrollHeight > innerHeight + 10) return; // the page itself scrolls; nothing to do
    let best = null;
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        if (!best || el.clientWidth * el.clientHeight > best.clientWidth * best.clientHeight) best = el;
      }
    }
    if (!best) return;
    for (let el = best; el && el !== document.documentElement.parentNode; el = el.parentElement) {
      el.style.setProperty('overflow', 'visible', 'important');
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', 'none', 'important');
    }
  });
}

/**
 * A fixed element parked just outside the window (a nav bar that slides in on scroll, a closed
 * drawer) repeats on every printed page, and lands on the edge of the page next to it. Hide it.
 */
export async function hideOffscreenFixed(page) {
  await page.evaluate(() => {
    const hide = [...document.querySelectorAll('body *')].filter((el) => {
      if (getComputedStyle(el).position !== 'fixed') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth);
    });
    for (const el of hide) el.style.setProperty('display', 'none', 'important');
  });
}

/**
 * A code block with lines wider than the paper scrolls sideways on screen; on paper the rest of
 * the line is lost. Wrap those lines instead. Lines that already fit are not affected.
 */
export async function wrapCodeLines(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('pre, pre *')) {
      if (getComputedStyle(el).whiteSpace !== 'pre') continue;
      el.style.setProperty('white-space', 'pre-wrap', 'important');
      el.style.setProperty('overflow-wrap', 'anywhere', 'important');
    }
  });
}
