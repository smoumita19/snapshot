// Transcripts can take minutes, so they run as jobs:
//   POST /api/transcribe            -> { id }
//   GET  /api/jobs/:id              -> status, stage, progress; paragraphs when done
//   GET  /api/jobs/:id/download     -> ?format=txt|md|srt
import { Router } from 'express';
import { transcribe, render, toParagraphs, sourceLabel, fmtClock, MODELS } from '../../transcribe/index.js';
import { normalizeUrl } from '../../util.js';
import { startJob, getJob } from '../jobs.js';
import { sendFile } from '../http.js';

export const transcriptRoutes = Router();

transcriptRoutes.post('/transcribe', (req, res) => {
  const { url, language, model, forceWhisper } = req.body || {};
  if (!url) return res.status(400).json({ error: 'Please provide a video URL.' });
  let href;
  try { href = normalizeUrl(url); } catch (err) { return res.status(400).json({ error: err.message }); }

  const job = startJob((onProgress) => transcribe({
    url: href,
    language: typeof language === 'string' ? language.trim().toLowerCase() : '',
    model: MODELS.includes(model) ? model : 'small',
    forceWhisper: !!forceWhisper,
    onProgress,
  }), {
    onDone: (j) => console.log(`✔ transcript ${url} (${j.result.source}, ${((Date.now() - j.createdAt) / 1000).toFixed(1)}s)`),
    onError: (j, err) => console.error(`✘ transcript ${url}:`, err.message),
  });
  res.json({ id: job.id });
});

transcriptRoutes.get('/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found (it may have expired).' });
  const { result, ...rest } = job;
  if (!result) return res.json(rest);
  res.json({
    ...rest,
    title: result.title,
    url: result.url,
    duration: result.duration,
    language: result.language,
    source: result.source,
    sourceLabel: sourceLabel(result.source),
    paragraphs: toParagraphs(result.segments).map((p) => ({ ...p, clock: fmtClock(p.start) })),
  });
});

transcriptRoutes.get('/jobs/:id/download', (req, res) => {
  const job = getJob(req.params.id);
  if (!job?.result) return res.status(404).json({ error: 'Transcript not found (it may have expired).' });
  const format = ['txt', 'srt', 'md'].includes(req.query.format) ? req.query.format : 'txt';
  const { body, filename, contentType } = render(job.result, format);
  sendFile(res, body, filename, contentType);
});
