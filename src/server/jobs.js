// In-memory store for long-running transcript jobs. The page polls a job by id for progress.
// Finished jobs are dropped after an hour; nothing is written to disk.
import { randomUUID } from 'node:crypto';

const JOB_TTL_MS = 60 * 60 * 1000;
const jobs = new Map();

/** Start `work(onProgress)` as a job and return the job object immediately. */
export function startJob(work, { onDone, onError } = {}) {
  const job = { id: randomUUID(), status: 'running', stage: 'Starting…', progress: null, createdAt: Date.now() };
  jobs.set(job.id, job);
  const onProgress = ({ stage, progress }) => { job.stage = stage; job.progress = progress ?? null; };
  work(onProgress).then((result) => {
    Object.assign(job, { status: 'done', stage: 'Done', progress: 1, result });
    onDone?.(job);
  }).catch((err) => {
    Object.assign(job, { status: 'error', error: err.message });
    onError?.(job, err);
  });
  return job;
}

export function getJob(id) {
  return jobs.get(id);
}

setInterval(() => {
  for (const [id, job] of jobs) if (job.status !== 'running' && Date.now() - job.createdAt > JOB_TTL_MS) jobs.delete(id);
}, 10 * 60 * 1000).unref();
