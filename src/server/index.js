// Entry point for `npm start`: serves the web UI (public/) and the JSON API.
import express from 'express';
import { PORT, HOST, PUBLIC_DIR } from '../config.js';
import { closeContext, stopLogin } from '../browser/index.js';
import { captureRoutes } from './routes/capture.js';
import { transcriptRoutes } from './routes/transcripts.js';
import { sessionRoutes } from './routes/session.js';

const app = express();
app.use(express.json());
app.use(express.static(PUBLIC_DIR));
app.use('/api', captureRoutes, transcriptRoutes, sessionRoutes);

// Bound to localhost only: this server fetches arbitrary URLs on request.
const server = app.listen(PORT, HOST, () => {
  console.log(`Page Snapshot running at http://localhost:${PORT}`);
});

// Close the sign-in window and the headless browser on Ctrl+C, so no Chrome is left running.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    server.close();
    await Promise.all([stopLogin(), closeContext()]);
    process.exit(0);
  });
}
