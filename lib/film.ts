// Reads what the page needs to know about one HyperFrames film folder: its size, length, scenes,
// voice lines with word times, and beats. Timing comes from build/timeline.json (written by the
// audio build, or by nominal.mjs before audio exists); scenes fall back to index.html.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type Word = { w: string; s: number; e: number };
export type Line = { id: string; s: number; e: number; text: string; words: Word[] };
export type Scene = { id: string; s: number; e: number };
export type Film = {
  dir: string; project: string; name: string; width: number; height: number; duration: number;
  scenes: Scene[]; lines: Line[]; bpm: number | null; beats: number[]; state: Record<string, unknown>;
};

const readJson = (file: string) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}=["']([^"']*)["']`))?.[1];

// Scene hosts in index.html: every element that loads a composition file on the graphics track.
export function scenesFromHtml(html: string): Scene[] {
  const out: Scene[] = [];
  for (const tag of html.match(/<div[^>]*data-composition-src=[^>]*>/g) ?? []) {
    if (attr(tag, 'data-track-kind') === 'captions') continue;
    const s = Number(attr(tag, 'data-start')), d = Number(attr(tag, 'data-duration'));
    if (Number.isFinite(s) && Number.isFinite(d)) out.push({ id: attr(tag, 'data-composition-id') ?? attr(tag, 'id') ?? `scene${out.length + 1}`, s, e: s + d });
  }
  return out.sort((a, b) => a.s - b.s);
}

// The written script, when the film has one: id -> text as it should read on the page.
async function scriptText(dir: string): Promise<Map<string, string>> {
  const file = path.join(dir, 'copy', 'script.mjs');
  const out = new Map<string, string>();
  if (!fs.existsSync(file)) return out;
  try {
    const mod = await import(`${pathToFileURL(file).href}?v=${fs.statSync(file).mtimeMs}`);
    for (const l of mod.LINES ?? []) if (l?.id && typeof l.text === 'string') out.set(l.id, l.text);
  } catch { /* a script that does not load just means no nicer text */ }
  return out;
}

export async function loadFilm(dirArg: string): Promise<Film> {
  const dir = path.resolve(dirArg);
  const index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) throw new Error(`${dir} is not a HyperFrames film folder (no index.html)`);
  const html = fs.readFileSync(index, 'utf8');
  const root = html.match(/<[^>]*data-composition-id=["']main["'][^>]*>/)?.[0] ?? html.match(/<[^>]*data-width=[^>]*>/)?.[0] ?? '';
  const tl = readJson(path.join(dir, 'build', 'timeline.json')) ?? {};
  const text = await scriptText(dir);
  const scenes: Scene[] = Array.isArray(tl.scenes) && tl.scenes.length ? tl.scenes.map((x: Scene) => ({ id: x.id, s: x.s, e: x.e })) : scenesFromHtml(html);
  const lines: Line[] = Object.entries(tl.lines ?? {}).map(([id, l]: [string, any]) => ({
    id, s: l.s, e: l.e, words: l.words ?? [], text: text.get(id) ?? (l.words ?? []).map((w: Word) => w.w).join(' '),
  })).sort((a, b) => a.s - b.s);
  const duration = Number(tl.total) || Number(attr(root, 'data-duration')) || (scenes.at(-1)?.e ?? 0);
  // The folder is usually called "film", so name the film after its parent.
  const project = path.basename(dir);
  const name = project === 'film' ? path.basename(path.dirname(dir)) : project;
  return {
    dir, project, name, duration,
    width: Number(attr(root, 'data-width')) || 1080, height: Number(attr(root, 'data-height')) || 1350,
    scenes, lines, bpm: tl.music?.bpm ?? null, beats: tl.music?.beats ?? [],
    state: readJson(path.join(dir, 'review', 'state.json')) ?? {},
  };
}

// Which scene and voice lines a time range touches.
export function context(film: Pick<Film, 'scenes' | 'lines'>, s: number, e: number) {
  const mid = (s + e) / 2;
  const scene = film.scenes.find((x) => mid >= x.s && mid < x.e) ?? film.scenes.find((x) => x.e > s && x.s < e) ?? null;
  return { scene: scene?.id ?? null, lines: film.lines.filter((l) => l.e > s && l.s < e).map((l) => l.id) };
}

// Loudness outline of the mix for the timeline: one peak (0..1) per `step` seconds. Cached in
// review/peaks.json until the mix file changes.
export async function peaks(dir: string, step = 0.02): Promise<{ step: number; peaks: number[] } | null> {
  const mix = ['audio/mix.m4a', 'audio/mix.wav'].map((p) => path.join(dir, p)).find((p) => fs.existsSync(p));
  if (!mix) return null;
  const cache = path.join(dir, 'review', 'peaks.json');
  const stamp = `${path.basename(mix)}:${fs.statSync(mix).mtimeMs}:${step}`;
  const had = readJson(cache);
  if (had?.stamp === stamp) return { step: had.step, peaks: had.peaks };
  const { spawn } = await import('node:child_process');
  const sr = 8000, per = Math.round(sr * step);
  const out: number[] = [];
  let rest = Buffer.alloc(0);
  const ok = await new Promise<boolean>((done) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', mix, '-ac', '1', '-ar', String(sr), '-f', 's16le', '-']);
    ff.stdout.on('data', (chunk: Buffer) => {
      const buf = Buffer.concat([rest, chunk]);
      const whole = Math.floor(buf.length / (per * 2)) * per * 2;
      for (let o = 0; o < whole; o += per * 2) {
        let max = 0;
        for (let i = 0; i < per; i++) { const v = Math.abs(buf.readInt16LE(o + i * 2)); if (v > max) max = v; }
        out.push(Math.round((max / 32768) * 1000) / 1000);
      }
      rest = buf.subarray(whole);
    });
    ff.on('error', () => done(false));
    ff.on('close', (code) => done(code === 0));
  });
  if (!ok) return null;
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify({ stamp, step, peaks: out }));
  return { step, peaks: out };
}
