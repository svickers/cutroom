// Trim leading/trailing silence from every <id>_t<k>.wav in build/vo (takes recorded without a lead word)
// into trim_<id>_t<k>.wav, with a 10 ms fade-in so the cut never clicks. A take whose trim_ file is
// already newer than it is left alone.
// usage (cwd = the film folder): node <kit>/tools/trim_plain.mjs [dir]
//   dir (or env VO_OUT) is relative to the film; default build/vo
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { film } from './film.mjs';

const DIR = film(process.argv[2] || process.env.VO_OUT || path.join('build', 'vo'));
const HEAD = 'silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.02';
const TAIL = 'areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.15,areverse';
let done = 0, skipped = 0;
for (const f of fs.readdirSync(DIR).filter((f) => /^l\d+[a-z]?_t\d+\.wav$/.test(f)).sort()) {
  const src = path.join(DIR, f), out = path.join(DIR, `trim_${f}`);
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(src).mtimeMs) { skipped++; continue; }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', `${HEAD},afade=t=in:d=0.01,${TAIL}`, out]);
  done++;
}
console.log('trimmed', done, 'skipped', skipped);
