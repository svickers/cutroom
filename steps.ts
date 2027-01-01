// The local steps the cutroom page (or you, in a terminal) can run on a film. None of them use an
// LLM. `takes`, `audition`, `record`, `draft` and `music` call paid audio models through OpenRouter;
// `rebuild` only pays for word timings when a take changed.
//
//   cutroom rebuild  <film> [--stt <lineId>]... [--music <bed file>]
//   cutroom takes    <film> <lineId> [count]
//   cutroom audition <film> <lineId>
//   cutroom record   <film> [--voice Name] [--takes 2]
//   cutroom draft    <film>
//   cutroom music    <film>
import fs from 'node:fs';
import path from 'node:path';
import { check } from './check.ts';
import { loadFilm } from './lib/film.ts';
import { writeJson } from './lib/notes.ts';
import { readState, writeState } from './lib/stages.ts';
import { voices } from './lib/audio.ts';
import { ROOT, hasTool, readJson, runTool } from './lib/tools.ts';

const [cmd, dirArg, ...rest] = process.argv.slice(2);
const opt = (name: string) => { const out: string[] = []; for (let i = 0; i < rest.length; i++) if (rest[i] === name) out.push(rest[++i]); return out; };

function run(dir: string, name: string, args: string[] = [], env: Record<string, string> = {}, must = true) {
  console.log(`› ${name} ${args.join(' ')}`.trim());
  const r = runTool(dir, name, args, env);
  const text = (r.stdout + r.stderr).trim();
  if (text) console.log(text.split('\n').slice(-12).join('\n'));
  if (r.code !== 0 && must) throw new Error(`${name} failed (exit ${r.code})`);
  return r;
}

const voDir = (dir: string) => path.join(dir, 'build', 'vo');
const picksFile = (dir: string) => path.join(voDir(dir), 'picks.json');
const lineIds = async (dir: string) => (await loadFilm(dir)).lines.map((l) => l.id);
const takesOf = (dir: string, id: string) => fs.readdirSync(voDir(dir)).filter((f) => new RegExp(`^trim_${id}_t\\d+\\.wav$`).test(f)).sort((a, b) => Number(a.match(/_t(\d+)/)![1]) - Number(b.match(/_t(\d+)/)![1]));

function presound(dir: string, files: string[]): Record<string, boolean> {
  if (!files.length) return {};
  const r = runTool(dir, 'presound.py', files.map((f) => path.join(voDir(dir), f)));
  const out: Record<string, boolean> = {};
  for (const l of r.stdout.split('\n')) if (l.startsWith('{')) { const row = JSON.parse(l); out[path.basename(row.file)] = !!row.presound; }
  return out;
}

// Word timings for the picked take of each given line.
function stt(dir: string, ids: string[]) {
  const picks = readJson(picksFile(dir)) ?? {};
  fs.mkdirSync(path.join(voDir(dir), 'words'), { recursive: true });
  for (const id of ids) {
    const take = picks[id]?.takes?.[picks[id].best];
    if (!take) throw new Error(`no picked take for ${id}`);
    console.log(`› word timings for ${id} (${take})`);
    const r = runTool(dir, 'stt.mjs', [path.join('build', 'vo', take)]);
    if (r.code !== 0 || !r.stdout.trim().startsWith('{')) throw new Error(`stt failed for ${id}: ${r.stderr.trim().split('\n').at(-1)}`);
    fs.writeFileSync(path.join(voDir(dir), 'words', `${id}.json`), r.stdout);
  }
}

// Mix, timing and checks from whatever is picked now.
async function rebuild(dir: string, o: { stt?: string[]; music?: string } = {}) {
  if (o.music) run(dir, 'pick_music.mjs', [String(Math.ceil((await loadFilm(dir)).duration || 30)), o.music]);
  if (o.stt?.length) stt(dir, o.stt);
  run(dir, 'build_audio.py');
  run(dir, 'place.mjs');
  // Films made before the kit keep extra steps of their own that depend on the new timing.
  for (const extra of ['chunks.mjs']) if (fs.existsSync(path.join(dir, 'tools', extra))) run(dir, extra, [], {}, false);
  await check(dir, { layout: false });
}

// More takes of one line, added after the ones already there.
async function takes(dir: string, id: string, n: number) {
  const from = fs.existsSync(voDir(dir)) ? fs.readdirSync(voDir(dir)).filter((f) => new RegExp(`^${id}_t\\d+\\.wav$`).test(f)).length : 0;
  run(dir, 'vo.mjs', [String(n), id], { NOLEAD: '1', VOICE: readState(dir).voice, VO_FROM: String(from) });
  run(dir, 'trim_plain.mjs');
  const all = takesOf(dir, id);
  const picks = readJson(picksFile(dir)) ?? {};
  const had = picks[id] ?? { best: 0, scores: [], issues: [], takes: [] };
  const fresh = all.filter((f) => !had.takes.includes(f));
  const pre = presound(dir, fresh);
  for (const f of fresh) { had.takes.push(f); had.scores.push(null); had.issues.push(pre[f] ? 'Sound before the first word' : 'Not judged'); }
  picks[id] = had;
  writeJson(picksFile(dir), picks);
  await check(dir, { layout: false });
  console.log(`${fresh.length} new take(s) of ${id}. Pick one in the Audio tab.`);
}

// One line in every voice on the roster, for choosing a narrator.
function audition(dir: string, id: string) {
  for (const voice of voices()) {
    const out = path.join('build', 'audition', voice);
    run(dir, 'vo.mjs', ['1', id], { NOLEAD: '1', VOICE: voice, VO_OUT: out }, false);
    run(dir, 'trim_plain.mjs', [], { VO_OUT: out }, false);
  }
  console.log('Audition clips are in the Audio tab.');
}

// Record every line in one voice and cut the film to it. Takes with a sound before the first word
// are passed over; nothing is judged by a model. The old takes are kept beside the new ones.
async function record(dir: string, o: { voice?: string; takes: number; stage?: 'draft' }) {
  const voice = o.voice ?? readState(dir).voice;
  if (fs.existsSync(voDir(dir)) && fs.readdirSync(voDir(dir)).some((f) => /_t\d+\.wav$/.test(f))) {
    const keep = path.join(dir, 'build', `vo_before_${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`);
    fs.renameSync(voDir(dir), keep);
    console.log(`kept the previous takes in ${path.relative(dir, keep)}`);
  }
  run(dir, 'vo.mjs', [String(o.takes)], { NOLEAD: '1', VOICE: voice });
  run(dir, 'trim_plain.mjs');
  const ids = await lineIds(dir);
  const picks: Record<string, unknown> = {};
  for (const id of ids) {
    const files = takesOf(dir, id);
    if (!files.length) throw new Error(`no take was recorded for ${id}`);
    const pre = presound(dir, files);
    const best = Math.max(0, files.findIndex((f) => !pre[f]));
    picks[id] = { best, scores: files.map(() => null), issues: files.map((f) => (pre[f] ? 'Sound before the first word' : 'Not judged')), takes: files };
  }
  writeJson(picksFile(dir), picks);
  writeState(dir, { voice, ...(o.stage ? { stage: o.stage } : {}) });
  // A draft borrows a bed that was already generated for another film, so no music is paid for.
  const mdir = path.join(dir, 'build', 'music');
  if (!fs.existsSync(path.join(mdir, 'pick.json'))) {
    const mine = fs.existsSync(mdir) ? fs.readdirSync(mdir).filter((f) => /^bed_[\w-]+\.(mp3|wav)$/.test(f)) : [];
    if (!mine.length) {
      // nearest first: a film next to this one (same project folder, up to three levels up), then the bed that ships with cutroom
      const near: string[] = [];
      for (let up = path.dirname(dir), i = 0; i < 3 && !near.length; up = path.dirname(up), i++) {
        for (const p of fs.globSync('{*,*/*,*/*/*}/film/build/music/pick.json', { cwd: up })) {
          const film = path.join(up, path.dirname(p), '..', '..'), file = readJson(path.join(up, p))?.file;
          if (file && path.resolve(film) !== dir && fs.existsSync(path.join(film, file))) near.push(path.join(film, file));
        }
      }
      const shipped = path.join(ROOT, 'kit', 'music', 'draft_bed.mp3');
      const bed = near[0] ?? (fs.existsSync(shipped) ? shipped : null);
      if (bed) { fs.mkdirSync(mdir, { recursive: true }); fs.copyFileSync(bed, path.join(mdir, `bed_borrowed${path.extname(bed)}`)); console.log(`borrowed ${near[0] ? bed : 'the bed that ships with cutroom'} as the temp music`); }
    }
    const beds = fs.existsSync(mdir) ? fs.readdirSync(mdir).filter((f) => /^bed_[\w-]+\.(mp3|wav)$/.test(f)) : [];
    if (beds.length) run(dir, 'pick_music.mjs', ['30', beds[0]], {}, false);
  }
  await rebuild(dir, { stt: ids });
}

function music(dir: string) {
  const mdir = path.join(dir, 'build', 'music');
  fs.mkdirSync(mdir, { recursive: true });
  const used = new Set(fs.readdirSync(mdir).map((f) => f.match(/^bed_([a-z])\./)?.[1]).filter(Boolean));
  const next = 'abcdefghijklmnopqrstuvwxyz'.split('').find((c) => !used.has(c));
  if (!next) throw new Error('26 takes already: delete some first');
  run(dir, 'music.mjs', ['bed', path.join('build', 'music', `bed_${next}`)]);
  const file = fs.readdirSync(mdir).find((f) => new RegExp(`^bed_${next}\\.(mp3|wav)$`).test(f));
  if (!file) throw new Error('the music model returned no audio; try again');
  if (hasTool(dir, 'beats.py')) run(dir, 'beats.py', [path.join(mdir, file)], {}, false);
  console.log(`bed_${next} is in the Audio tab. Listen, then pick it to cut the film to it.`);
}

if (process.argv[1] === import.meta.filename) {
  if (!cmd || !dirArg) { console.error('usage: cutroom <rebuild|takes|audition|record|draft|music> <film dir> …'); process.exit(2); }
  const { resolveFilm } = await import('./server.ts');
  const dir = resolveFilm(dirArg);
  try {
    if (cmd === 'rebuild') await rebuild(dir, { stt: opt('--stt'), music: opt('--music')[0] });
    else if (cmd === 'takes') await takes(dir, rest[0], Number(rest[1]) || 2);
    else if (cmd === 'audition') audition(dir, rest[0]);
    else if (cmd === 'record') await record(dir, { voice: opt('--voice')[0], takes: Number(opt('--takes')[0]) || 2 });
    else if (cmd === 'draft') await record(dir, { takes: 1, stage: 'draft' });
    else if (cmd === 'music') music(dir);
    else throw new Error(`unknown step "${cmd}"`);
    console.log('✓ done');
  } catch (e) {
    console.error(`✖ ${(e as Error).message}`);
    process.exit(1);
  }
}
