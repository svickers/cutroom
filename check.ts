// Runs every checker on a film and writes what they found to <film>/review/flags.json for the page:
// the HyperFrames layout and craft check, the pre-sound screen on voice takes, transcript words that
// are not in the script, the mix check, and voice lines that run past their scene. A checker that cannot run is listed, not fatal.
// usage: cutroom check <film dir> [--skip-layout]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadFilm } from './lib/film.ts';
import { fromAudioCheck, fromHfCheck, fromPresound, fromTranscript, overruns, readFlags, saveFlags, type Flag } from './lib/flags.ts';
import { writeJson } from './lib/notes.ts';
import { hasTool, readJson, runTool } from './lib/tools.ts';

export async function check(dirArg: string, opts: { layout?: boolean } = {}) {
  const dir = path.resolve(dirArg);
  const film = await loadFilm(dir);
  const flags: Flag[] = [];
  const failed: string[] = [];
  const say = (s: string) => console.log(s);

  if (opts.layout !== false) {
    say('Layout and craft (hyperframes check)…');
    const r = spawnSync('npx', ['--yes', 'hyperframes@0.9.20', 'check', '--json'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    let report: any = null;
    try { report = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))); } catch { /* reported below */ }
    if (report) { const got = fromHfCheck(report, film); flags.push(...got); say(`  ${got.length} finding(s)`); }
    else { failed.push('layout'); say(`  could not run: ${(r.stderr || r.stdout || String(r.error ?? '')).trim().split('\n').at(-1)}`); }
  } else {
    // A quick check after an audio change keeps the layout findings from the last full check.
    flags.push(...readFlags(dir).flags.filter((f) => f.source.startsWith('hyperframes')));
  }

  // Every trimmed take is screened, so the audio panel can show the result beside each take.
  const vo = path.join(dir, 'build', 'vo');
  const picks = readJson(path.join(vo, 'picks.json')) ?? {};
  const takes = fs.existsSync(vo) ? fs.readdirSync(vo).filter((f) => /^trim_.+\.wav$/.test(f)).sort() : [];
  if (takes.length && hasTool(dir, 'presound.py')) {
    say(`Pre-sounds on ${takes.length} voice take(s)…`);
    const r = runTool(dir, 'presound.py', takes.map((f) => path.join(vo, f)));
    const rows = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).map((row) => ({ ...row, file: path.basename(row.file) }));
    if (!rows.length) { failed.push('presound'); say(`  could not run: ${r.stderr.trim().split('\n').at(-1)}`); }
    else {
      writeJson(path.join(dir, 'review', 'presound.json'), Object.fromEntries(rows.map((row) => [row.file, { presound: row.presound, burst_ms: row.burst_ms ?? null, gap_ms: row.gap_ms ?? null }])));
      const picked = new Map<string, string>();
      for (const [id, p] of Object.entries<any>(picks)) if (p?.takes?.[p.best]) picked.set(p.takes[p.best], id);
      const got = fromPresound(rows, film, (f) => picked.get(f) ?? null);
      flags.push(...got);
      say(`  ${rows.filter((x) => x.presound).length} take(s) with a pre-sound, ${got.length} of them in the cut`);
    }
  }

  // The word timings each picked take already has, against the script.
  if (fs.existsSync(path.join(vo, 'words')) && hasTool(dir, 'align_words.py')) {
    const r = runTool(dir, 'align_words.py');
    if (r.code !== 0) { failed.push('transcript'); say(`Words not in the script: could not run: ${r.stderr.trim().split('\n').at(-1)}`); }
    else {
      const got = fromTranscript(r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)), film);
      flags.push(...got);
      say(`Words not in the script: ${got.length}`);
      for (const f of got) say(`  ⚠ ${f.text}`);
    }
  }

  const mix = path.join(dir, 'audio', 'mix.wav'), placement = path.join(dir, 'build', 'music', 'placement.json');
  if (fs.existsSync(mix) && fs.existsSync(placement) && hasTool(dir, 'check_audio.py')) {
    say('Mix (loudness, peak, music placement)…');
    const r = runTool(dir, 'check_audio.py', [mix, placement]);
    if (!r.stdout.trim()) { failed.push('mix'); say(`  could not run: ${r.stderr.trim().split('\n').at(-1)}`); }
    else { const got = fromAudioCheck(r.stdout, film); flags.push(...got); say(`  ${r.stdout.trim().split('\n')[0]}  ${got.length} problem(s)`); }
  }

  const late = overruns(film);
  flags.push(...late);
  say(`Voice past its scene: ${late.length}`);

  saveFlags(dir, flags, failed);
  const by = (sev: string) => flags.filter((f) => f.severity === sev).length;
  say(`Done: ${by('error')} error(s), ${by('warning')} warning(s), ${by('info')} minor${failed.length ? `. Could not run: ${failed.join(', ')}` : ''}`);
  return { flags, failed };
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--hf-port') && !/^\d+$/.test(a));
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) { console.error('usage: cutroom check <film dir> [--skip-layout]'); process.exit(2); }
  const { resolveFilm } = await import('./server.ts');
  try { await check(resolveFilm(dir), { layout: !args.includes('--skip-layout') }); } catch (e) { console.error(`✖ ${(e as Error).message}`); process.exit(1); }
}
