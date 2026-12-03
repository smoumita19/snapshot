// POST /api/convert: capture a page and send the PDF/HTML file back in the response.
import { Router } from 'express';
import { capture } from '../../capture/index.js';
import { normalizeUrl, clamp } from '../../util.js';
import { sendFile } from '../http.js';

export const captureRoutes = Router();

captureRoutes.post('/convert', async (req, res) => {
  const { url, format, layout, width, height, colorScheme, keepScripts } = req.body || {};
  if (!url) return res.status(400).json({ error: 'Please provide a URL.' });

  const started = Date.now();
  try {
    const result = await capture({
      url: normalizeUrl(url),
      format: format === 'html' ? 'html' : 'pdf',
      layout: ['screen', 'single', 'a4'].includes(layout) ? layout : 'single',
      width: clamp(Number(width) || 1440, 320, 3840),
      height: clamp(Number(height) || 900, 400, 2400),
      colorScheme: ['light', 'dark'].includes(colorScheme) ? colorScheme : 'no-preference',
      keepScripts: !!keepScripts,
    });
    console.log(`✔ ${format} ${url} (${((Date.now() - started) / 1000).toFixed(1)}s, ${(result.buffer.length / 1024).toFixed(0)} KB)`);
    sendFile(res, result.buffer, result.filename, result.contentType);
  } catch (err) {
    console.error(`✘ ${url}:`, err.message);
    res.status(500).json({ error: err.message });
  }
});
