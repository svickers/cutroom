// Runs local commands for the page (checks, audio rebuilds) and streams their output. One job at a
// time: these steps write the same build files. Cancel stops the job and everything it started.
import { spawn, type ChildProcess } from 'node:child_process';
import type { ServerResponse } from 'node:http';

export type Job = {
  id: string; name: string; status: 'running' | 'done' | 'failed' | 'cancelled'; code: number | null;
  started: string; lines: string[]; child: ChildProcess | null; listeners: Set<ServerResponse>;
};

const KEEP = 1500;
const jobs = new Map<string, Job>();
let count = 0;

export const running = () => [...jobs.values()].find((j) => j.status === 'running') ?? null;
export const getJob = (id: string) => jobs.get(id) ?? null;
export const summary = (j: Job) => ({ id: j.id, name: j.name, status: j.status, code: j.code, started: j.started });

function send(job: Job, event: string, data: unknown) {
  for (const res of job.listeners) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function push(job: Job, text: string) {
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    job.lines.push(line);
    if (job.lines.length > KEEP) job.lines.shift();
    send(job, 'line', line);
  }
}

// Start `cmd args` with no shell, in its own process group. `onEnd` runs after the process exits.
export function startJob(name: string, cmd: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; onEnd?: (job: Job) => void }): Job {
  const busy = running();
  if (busy) throw new Error(`"${busy.name}" is still running`);
  const job: Job = { id: `j${++count}`, name, status: 'running', code: null, started: new Date().toISOString(), lines: [], child: null, listeners: new Set() };
  jobs.set(job.id, job);
  const child = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  job.child = child;
  child.stdout!.on('data', (d) => push(job, String(d)));
  child.stderr!.on('data', (d) => push(job, String(d)));
  const end = (code: number | null, failed: boolean) => {
    if (job.status !== 'running' && job.status !== 'cancelled') return;
    job.code = code;
    if (job.status === 'running') job.status = failed ? 'failed' : 'done';
    job.child = null;
    try { opts.onEnd?.(job); } catch (e) { push(job, `after-step failed: ${(e as Error).message}`); }
    send(job, 'end', summary(job));
    for (const res of job.listeners) res.end();
    job.listeners.clear();
  };
  child.on('error', (e) => { push(job, `could not start: ${e.message}`); end(null, true); });
  child.on('close', (code) => end(code, code !== 0));
  return job;
}

export function cancelJob(id: string) {
  const job = jobs.get(id);
  if (!job || job.status !== 'running' || !job.child?.pid) return false;
  job.status = 'cancelled';
  try { process.kill(-job.child.pid, 'SIGTERM'); } catch { /* already gone */ }
  return true;
}

// Server-sent events for one job. A page that connects late gets the lines so far first.
export function streamJob(job: Job, res: ServerResponse) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  res.write(`event: start\ndata: ${JSON.stringify(summary(job))}\n\n`);
  for (const line of job.lines) res.write(`event: line\ndata: ${JSON.stringify(line)}\n\n`);
  if (job.status !== 'running') { res.write(`event: end\ndata: ${JSON.stringify(summary(job))}\n\n`); return res.end(); }
  job.listeners.add(res);
  res.on('close', () => job.listeners.delete(res));
}

export function stopAll() {
  for (const job of jobs.values()) if (job.status === 'running') cancelJob(job.id);
}
