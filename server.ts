// Cutroom: a local page for reviewing one HyperFrames film. It starts the film's live preview,
// shows it on a timeline you can scrub, keeps your notes and the checkers' flags in <film>/review/,
// and runs local steps (checks, audio rebuilds). Claude Code reads the notes; this page has no chat.
// usage: cutroom <film or project dir> [--port N] [--hf-port N] [--no-open] [--no-preview]
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { loadFilm, peaks, type Film } from './lib/film.ts';
import { addNote, readNotes, removeNote, sendBatch, updateNote } from './lib/notes.ts';
import { readFlags, setDismissed } from './lib/flags.ts';
import { cancelJob, getJob, running, startJob, stopAll, streamJob, summary } from './lib/jobs.ts';
import { audioState, audioStep } from './lib/audio.ts';
import { boardCards, readState, styleOptions, writeState } from './lib/stages.ts';

const HERE = import.meta.dirname;
const PUBLIC = path.join(HERE, 'public');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.woff2': 'font/woff2',
};
const TOKEN = randomBytes(24).toString('hex');
const COOKIE = 'cutroom';

export type Options = { dir: string; port: number; hfPort: number };

// Identifies a film folder to another cutroom process without exposing the path to the page.
const filmKey = (dir: string) => createHash('sha1').update(fs.realpathSync(dir)).digest('hex').slice(0, 16);

// A film's path as the person would type it: relative when it is inside the folder cutroom was
// started in, absolute otherwise.
export function shown(dir: string) {
  const rel = path.relative(process.cwd(), dir);
  return !rel ? '.' : rel.startsWith('..') ? dir : rel;
}
// The command that hands a batch of notes to Claude. Installed as a plugin the skill is namespaced.
export const FIX_NOTES = process.env.CUTROOM_FIX_NOTES || '/cutroom:fix-notes';

const listening = (port: number) => new Promise<boolean>((ok) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); ok(true); });
  s.once('error', () => ok(false));
});

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Only this machine's own page may talk to the server: the Host must be ours (stops DNS rebinding),
// and anything that changes state must come from our page (Origin) with the cookie we set.
function hostOk(req: IncomingMessage, port: number) {
  return req.headers.host === `127.0.0.1:${port}` || req.headers.host === `localhost:${port}`;
}
function writeOk(req: IncomingMessage, port: number) {
  const origin = req.headers.origin;
  if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return false;
  const got = (req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1] ?? '';
  const a = Buffer.from(got), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0; const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { reject(new Error('request too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { reject(new Error('the request body is not JSON')); } });
    req.on('error', reject);
  });
}

// A path inside `root`, or null. Rejects dot segments and anything that resolves outside (symlinks).
export function inside(root: string, rel: string): string | null {
  let clean: string;
  try { clean = decodeURIComponent(rel); } catch { return null; }
  const parts = clean.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '..' || p === '.' || p.includes('\0'))) return null;
  const full = path.join(root, ...parts);
  try {
    const real = fs.realpathSync(full), base = fs.realpathSync(root);
    return real === base || real.startsWith(base + path.sep) ? real : null;
  } catch { return null; }
}

// Serve a file, with byte ranges so audio and video can seek.
function sendFile(req: IncomingMessage, res: ServerResponse, file: string) {
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch { return json(res, 404, { error: 'not found' }); }
  if (!stat.isFile()) return json(res, 404, { error: 'not found' });
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return json(res, 404, { error: 'not found' });
  const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) { res.writeHead(416, { 'content-range': `bytes */${stat.size}` }); return res.end(); }
    res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': stat.size });
  fs.createReadStream(file).pipe(res);
}

export function createApp(opts: Options) {
  const { dir, port, hfPort } = opts;
  const clients = new Set<ServerResponse>();
  let film: Film | null = null;
  const getFilm = async () => (film ??= await loadFilm(dir));
  const tell = (what: string) => { for (const res of clients) res.write(`data: ${JSON.stringify({ what })}\n\n`); };

  // Tell the page when the film or the review files change. `film` means the picture or sound
  // changed (reload the player); `review` means notes, flags or state changed.
  const timers = new Map<string, NodeJS.Timeout>();
  const changed = (what: string) => {
    clearTimeout(timers.get(what));
    timers.set(what, setTimeout(() => { if (what === 'film') film = null; tell(what); }, 300));
  };
  let watcher: fs.FSWatcher | null = null;
  const watch = () => {
    try {
      watcher = fs.watch(dir, { recursive: true }, (_e, name) => {
        const rel = String(name ?? '').split(path.sep).join('/');
        if (!rel || rel.startsWith('.') || rel.includes('/.') || rel.startsWith('node_modules/') || rel.startsWith('renders/')) return;
        if (rel === 'review' || rel.startsWith('review/')) return /^review\/(notes|flags|state|presound)\.json$/.test(rel) ? changed('review') : undefined;
        if (rel.startsWith('build/')) return rel === 'build/timeline.json' || rel.startsWith('build/vo/picks') || rel.startsWith('build/music/pick') ? changed('film') : undefined;
        changed('film');
      });
    } catch { /* no live updates; the page still works with a manual reload */ }
  };

  // A still of the film at time t, from the preview server.
  const grabFrame = async (t: number, target: string, comp = 'index.html') => {
    const f = await getFilm();
    const url = `http://127.0.0.1:${hfPort}/api/projects/${encodeURIComponent(f.project)}/thumbnail/${comp}?t=${t.toFixed(3)}&format=jpeg&output=source&w=${f.width}&h=${f.height}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`frame at ${t}s: preview answered ${r.status}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(await r.arrayBuffer()));
  };

  const proxy = (req: IncomingMessage, res: ServerResponse) => {
    const up = http.request({ host: '127.0.0.1', port: hfPort, method: req.method, path: req.url, headers: { ...req.headers, host: `localhost:${hfPort}` } }, (r) => {
      const headers = { ...r.headers };
      delete headers['x-frame-options'];
      delete headers['content-security-policy'];
      res.writeHead(r.statusCode ?? 502, headers);
      r.pipe(res);
    });
    up.on('error', () => json(res, 502, { error: 'the film preview is not running' }));
    req.pipe(up);
  };

  const api = async (req: IncomingMessage, res: ServerResponse, route: string, query: URLSearchParams) => {
    const f = await getFilm();
    const get = req.method === 'GET';
    const seg = route.split('/').filter(Boolean);

    if (get && route === 'film') return json(res, 200, { ...f, dir: undefined, key: filmKey(dir), pid: process.pid, path: shown(dir), peaks: await peaks(dir), job: running() ? summary(running()!) : null, state: readState(dir) });
    if (get && route === 'notes') return json(res, 200, readNotes(dir));
    if (get && route === 'flags') return json(res, 200, readFlags(dir));
    if (get && route === 'audio') return json(res, 200, audioState(dir, f));
    if (get && route === 'board') return json(res, 200, { cards: boardCards(dir, f) });
    if (get && route === 'styles') return json(res, 200, styleOptions(dir, f));
    if (get && seg[0] === 'jobs' && seg[2] === 'events') { const job = getJob(seg[1]); return job ? streamJob(job, res) : json(res, 404, { error: 'no such job' }); }
    if (get && route === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': hello\n\n');
      clients.add(res);
      const beat = setInterval(() => res.write(': keep-alive\n\n'), 25000);
      return res.on('close', () => { clearInterval(beat); clients.delete(res); });
    }
    if (get && seg[0] === 'files') {
      const file = inside(dir, seg.slice(1).join('/'));
      return file ? sendFile(req, res, file) : json(res, 404, { error: 'not found' });
    }
    if (get && route === 'frame') {
      // A fresh still for the board and style cards, cached by the preview server itself.
      const t = Number(query.get('t')) || 0, comp = query.get('comp') || 'index.html';
      if (!/^[\w./-]+\.html$/.test(comp) || comp.includes('..')) return json(res, 400, { error: 'bad composition path' });
      const target = path.join(dir, 'review', 'frames', `_live_${comp.replace(/[^\w]/g, '_')}_${t.toFixed(2)}.jpg`);
      try { await grabFrame(t, target, comp); } catch (e) { return json(res, 502, { error: (e as Error).message }); }
      return sendFile(req, res, target);
    }
    if (get) return json(res, 404, { error: 'not found' });

    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    if (!writeOk(req, port)) return json(res, 403, { error: 'this request did not come from the cutroom page' });
    const body = await readBody(req);

    if (route === 'notes') {
      const note = addNote(dir, f, body);
      // The still is taken after answering so saving a note stays instant.
      const rel = `review/frames/${note.id}.jpg`;
      grabFrame((note.s + note.e) / 2, path.join(dir, rel)).then(() => updateNote(dir, f, note.id, { frame: rel })).catch(() => {});
      return json(res, 200, note);
    }
    if (seg[0] === 'notes' && seg[2] === 'delete') { removeNote(dir, seg[1]); return json(res, 200, { ok: true }); }
    if (seg[0] === 'notes' && seg[1]) return json(res, 200, updateNote(dir, f, seg[1], body));
    if (route === 'batch') {
      const sent = sendBatch(dir);
      return json(res, 200, { ...sent, command: `${FIX_NOTES} ${shown(dir)}` });
    }
    if (route === 'flags/dismiss') { setDismissed(dir, String(body.key), body.dismissed !== false); return json(res, 200, { ok: true }); }
    if (route === 'state') return json(res, 200, writeState(dir, body));
    if (route === 'check') {
      const job = startJob('Check', process.execPath, [path.join(HERE, 'check.ts'), dir, '--hf-port', String(hfPort)], { cwd: dir });
      return json(res, 200, summary(job));
    }
    if (route === 'audio') {
      // Take picks, new takes, voice and music changes. See lib/audio.ts for the steps.
      const step = audioStep(dir, f, body);
      if (!step.run) return json(res, 200, { ok: true });
      const job = startJob(step.name, step.run.cmd, step.run.args, { cwd: dir, env: step.run.env, onEnd: step.onEnd });
      return json(res, 200, summary(job));
    }
    if (seg[0] === 'jobs' && seg[2] === 'cancel') return json(res, 200, { ok: cancelJob(seg[1]) });
    return json(res, 404, { error: 'not found' });
  };

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    if (!hostOk(req, port)) { res.writeHead(403); return res.end('wrong host'); }
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const p = url.pathname;
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${TOKEN}; HttpOnly; SameSite=Strict; Path=/` });
      return res.end(fs.readFileSync(path.join(PUBLIC, 'index.html')));
    }
    if (p.startsWith('/_c/api/')) {
      return api(req, res, p.slice('/_c/api/'.length).replace(/\/$/, ''), url.searchParams).catch((e) => { if (!res.headersSent) json(res, 400, { error: (e as Error).message }); else res.end(); });
    }
    if (p.startsWith('/_c/')) {
      const file = inside(PUBLIC, p.slice('/_c/'.length));
      return file ? sendFile(req, res, file) : json(res, 404, { error: 'not found' });
    }
    // Everything else belongs to the film preview. Writes to it must come from our page too.
    if (req.method !== 'GET' && req.method !== 'HEAD' && !writeOk(req, port)) { res.writeHead(403); return res.end('forbidden'); }
    proxy(req, res);
  };

  // Websockets the preview opens (hot reload).
  const upgrade = (req: IncomingMessage, sock: net.Socket, head: Buffer) => {
    if (!hostOk(req, port)) return sock.destroy();
    const up = net.connect(hfPort, '127.0.0.1', () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i].toLowerCase() === 'host' ? `localhost:${hfPort}` : req.rawHeaders[i + 1]}`);
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length) up.write(head);
      sock.pipe(up).pipe(sock);
    });
    up.on('error', () => sock.destroy());
    sock.on('error', () => up.destroy());
  };

  return { handler, upgrade, watch, close: () => { watcher?.close(); for (const res of clients) res.end(); stopAll(); }, token: TOKEN };
}

// First port from `from` upward that nothing is listening on.
async function freePort(from: number, skip: number[] = []) {
  for (let p = from; p < from + 50; p++) if (!skip.includes(p) && !(await listening(p))) return p;
  throw new Error(`no free port in ${from}-${from + 49}`);
}
// Film projects under `root`: <name>/film, or the same up to two group folders down (a series kept
// together, e.g. tutorials/getting-started/first-project). Returned as paths relative to root.
export function films(root: string): string[] {
  const dirs = (d: string) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => e.name);
  const out: string[] = [];
  const walk = (rel: string[]) => {
    for (const n of dirs(path.join(root, ...rel))) {
      const at = [...rel, n];
      if (fs.existsSync(path.join(root, ...at, 'film', 'hyperframes.json'))) out.push(at.join('/'));
      else if (at.length < 3) walk(at);
    }
  };
  walk([]);
  return out.sort();
}
// A film argument may be the film folder, the project folder that holds film/, or just a project's
// name when exactly one film under `root` (grouped or not) has it.
export function resolveFilm(arg: string, root: string = process.cwd()) {
  const dir = path.resolve(root, arg);
  if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  if (fs.existsSync(path.join(dir, 'film', 'index.html'))) return path.join(dir, 'film');
  const named = films(root).filter((f) => path.basename(f) === arg);
  return named.length === 1 ? path.join(root, named[0], 'film') : dir;
}
// Every cutroom running on the usual ports.
type Open = { port: number; url: string; name?: string; key?: string; pid?: number };
async function openCutrooms() {
  const out: Open[] = [];
  for (let p = 4400; p < 4420; p++) {
    if (!(await listening(p))) continue;
    const f = await fetch(`http://127.0.0.1:${p}/_c/api/film`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null) as Open | null;
    if (f?.name) out.push({ port: p, url: `http://127.0.0.1:${p}`, name: f.name, key: f.key, pid: f.pid });
  }
  return out;
}
const alreadyOpen = async (dir: string) => (await openCutrooms()).find((o) => o.key === filmKey(dir))?.url ?? null;
// The process listening on a port, for a cutroom started before it reported its own pid.
function pidOn(port: number) {
  const r = spawnSync('lsof', ['-ti', `TCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  return Number(r.stdout.trim().split('\n')[0]) || null;
}
// Stops one film's cutroom, or all of them. Each one stops its own preview as it exits.
async function stopCutrooms(arg?: string) {
  let open = await openCutrooms();
  if (arg) {
    const dir = resolveFilm(arg), name = path.basename(dir) === 'film' ? path.basename(path.dirname(dir)) : path.basename(dir);
    open = open.filter((o) => (fs.existsSync(dir) && o.key === filmKey(dir)) || o.name === name);
  }
  if (!open.length) { console.log(arg ? `no cutroom is running for ${arg}` : 'no cutroom is running'); return; }
  for (const o of open) {
    const pid = o.pid ?? pidOn(o.port);
    if (!pid) { console.log(`could not find the process for ${o.name} on ${o.port}`); continue; }
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 20 && (await listening(o.port)); i++) await new Promise((r) => setTimeout(r, 250));
    console.log(`${(await listening(o.port)) ? 'still running' : 'stopped'}: ${o.name} (${o.url})`);
  }
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? null : Number(args.splice(i, 2)[1]); };
  const has = (name: string) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
  if (args[0] === 'open') args.shift();
  if (args[0] === 'stop') { await stopCutrooms(args[1]); process.exit(0); }
  if (args[0] === 'list') {
    const open = await openCutrooms();
    console.log(open.length ? open.map((o) => `${o.url}  ${o.name}`).join('\n') : 'no cutroom is running');
    process.exit(0);
  }
  if (args[0] === 'frame') {
    // cutroom frame <film> <seconds> <out.jpg> [--comp compositions/x.html]: a still from the running page's preview
    const ci = args.indexOf('--comp'), comp = ci >= 0 ? args.splice(ci, 2)[1] : 'index.html';
    const [, filmArg, t, out] = args;
    if (!filmArg || t == null || !out) { console.error('usage: cutroom frame <film> <seconds> <out.jpg> [--comp <composition path>]'); process.exit(2); }
    const url = await alreadyOpen(resolveFilm(filmArg));
    if (!url) { console.error(`no cutroom is running for ${filmArg}; open it first (cutroom ${filmArg})`); process.exit(1); }
    const r = await fetch(`${url}/_c/api/frame?t=${encodeURIComponent(t)}&comp=${encodeURIComponent(comp)}`);
    if (!r.ok) { console.error(`frame at ${t}s: ${r.status} ${await r.text()}`); process.exit(1); }
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    console.log(`wrote ${out}`);
    process.exit(0);
  }
  const askPort = flag('--port'), askHf = flag('--hf-port');
  const noOpen = has('--no-open'), noPreview = has('--no-preview');
  if (!args[0]) {
    console.error(`usage: cutroom <film> [--port N] [--hf-port N] [--no-open]\n       cutroom list | stop [film] | new <name> | check <film> | setup | doctor\n\nfilms here:\n${films(process.cwd()).map((n) => `  ${n}`).join('\n') || '  (none)'}`);
    process.exit(2);
  }
  const dir = resolveFilm(args[0]);
  const film = await loadFilm(dir).catch((e) => { console.error(e.message); process.exit(2); });

  const already = askPort == null ? await alreadyOpen(dir) : null;
  if (already) {
    console.log(`cutroom: ${already} (already running for ${film.name})`);
    if (!noOpen) spawn('open', [already], { stdio: 'ignore', detached: true }).unref();
    process.exit(0);
  }
  // Ports are picked free unless given, so several films can be open at once. A preview is only
  // shared when --hf-port names one that is already up.
  const port = askPort ?? await freePort(4400);
  const hfPort = askHf ?? await freePort(3141, [port]);

  let preview: ChildProcess | null = null;
  if (!noPreview && !(await listening(hfPort))) {
    preview = spawn('npx', ['--yes', 'hyperframes@0.9.20', 'preview', '--foreground', '--no-open', '--port', String(hfPort)], { cwd: dir, stdio: 'inherit' });
    for (let i = 0; i < 120 && !(await listening(hfPort)); i++) await new Promise((r) => setTimeout(r, 500));
  }
  const app = createApp({ dir, port, hfPort });
  const server = http.createServer(app.handler);
  server.on('upgrade', app.upgrade);
  const stop = () => { app.close(); try { preview?.kill('SIGTERM'); } catch { /* gone */ } };
  process.on('exit', stop);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => process.exit(0));
  server.on('error', (e) => { console.error(`cutroom: cannot listen on ${port}: ${(e as Error).message}`); process.exit(1); });
  server.listen(port, '127.0.0.1', () => {
    app.watch();
    const url = `http://127.0.0.1:${port}`;
    console.log(`cutroom: ${url}\n  film     ${film.name} (${film.duration.toFixed(1)} s, ${film.width}x${film.height})\n  preview  http://localhost:${hfPort}`);
    if (!noOpen) spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
  });
}
