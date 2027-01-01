// Pick one music take for the whole film: it must start on the beat (first beat within 0.35 s of its first
// audible sample), sit within 6% of the target BPM (audio_cfg.json "target_bpm", default 116), and run at least the film length after that offset. Longest wins.
// usage (cwd = the film folder): node <kit>/tools/pick_music.mjs <filmSeconds> [takeFile]   (writes build/music/pick.json)
//   takeFile (e.g. bed_b.mp3) picks exactly that take: its checks are still printed, and a failed one is a
//   warning, not a refusal (the choice was made by ear).
// Python is env PYTHON (cutroom sets it), else ~/.cutroom/venv, else the nearest .venv at or above the film, else python3.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { FILM, KIT, film, findUp, audioCfg } from './film.mjs';

const root = FILM;
const dir = film('build', 'music');
const HOME_PY = path.join(process.env.CUTROOM_HOME || path.join(os.homedir(), '.cutroom'), 'venv', 'bin', 'python');
const PY = process.env.PYTHON || (fs.existsSync(HOME_PY) ? HOME_PY : null) || findUp(path.join('.venv', 'bin', 'python')) || findUp(path.join('.venv', 'bin', 'python'), KIT) || 'python3';
const need = +process.argv[2];
const chosen = process.argv[3] ? path.basename(process.argv[3]) : null;
if (!need) { console.error('usage: node pick_music.mjs <filmSeconds> [takeFile]'); process.exit(2); }
const TARGET = audioCfg().target_bpm ?? 116, TOL = 0.06;

function firstAudible(file) { // end of any leading silence below -40 dB
  const log = spawnSync('ffmpeg', ['-i', file, '-af', 'silencedetect=n=-40dB:d=0.05', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = log.match(/silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/);
  return m && +m[1] <= 0.01 ? Math.max(0, +m[2] - 0.02) : 0;
}

const rows = [];
for (const f of fs.readdirSync(dir).filter((f) => (chosen ? f === chosen : /^bed_[a-z]+\.(mp3|wav)$/.test(f))).sort()) {
  const file = path.join(dir, f);
  const bj = file.replace(/\.(mp3|wav)$/, '_beats.json');
  if (!fs.existsSync(bj)) execFileSync(PY, [path.join(KIT, 'beats.py'), file], { stdio: 'ignore' });
  const b = JSON.parse(fs.readFileSync(bj, 'utf8'));
  const offset = firstAudible(file);
  const length = b.dur - offset;
  const firstBeat = b.beats.find((x) => x >= offset - 0.05) ?? Infinity;
  const ok = { bpm: Math.abs(b.tempo - TARGET) / TARGET <= TOL, onBeat: firstBeat - offset <= 0.35, long: length >= need };
  rows.push({ f, offset, length, bpm: b.tempo, firstBeat, ok, beats: b.beats.map((x) => Math.round((x - offset) * 1000) / 1000).filter((x) => x >= 0) });
  console.log(f, `offset ${offset.toFixed(2)} length ${length.toFixed(1)} bpm ${b.tempo.toFixed(1)} first beat +${(firstBeat - offset).toFixed(2)}`, JSON.stringify(ok));
}
if (chosen && !rows.length) { console.error(`no take named ${chosen} in build/music`); process.exit(1); }
const failed = chosen ? Object.keys(rows[0].ok).filter((k) => !rows[0].ok[k]) : [];
if (failed.length) console.error(`warning: ${chosen} fails ${failed.join(', ')}; picked anyway because it was asked for by name`);
const good = chosen ? rows : rows.filter((r) => r.ok.bpm && r.ok.onBeat && r.ok.long).sort((a, b) => b.length - a.length);
if (!good.length) { console.error(`no take qualifies for ${need}s; generate more takes (never splice)`); process.exit(1); }
const p = good[0];
fs.writeFileSync(path.join(dir, 'pick.json'), JSON.stringify({ file: path.relative(root, path.join(dir, p.f)), offset: p.offset, bpm: p.bpm, length: p.length, beats: p.beats }, null, 1));
console.log('picked', p.f);
