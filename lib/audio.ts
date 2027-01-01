// What the audio panel shows (voice takes per line, music takes, voices to audition) and the local
// step each button starts. The steps themselves live in steps.ts.
import fs from 'node:fs';
import path from 'node:path';
import { writeJson } from './notes.ts';
import { readState } from './stages.ts';
import { ROOT, readJson } from './tools.ts';
import type { Film } from './film.ts';
import type { Job } from './jobs.ts';

const STEPS = path.join(ROOT, 'steps.ts');
export const voices = (): string[] => readJson(path.join(ROOT, 'kit', 'voices.json')) ?? ['Charon'];
const list = (folder: string, re: RegExp) => { try { return fs.readdirSync(folder).filter((f) => re.test(f)).sort(); } catch { return []; } };

export function audioState(dir: string, film: Film) {
  const vo = path.join(dir, 'build', 'vo');
  const picks = readJson(path.join(vo, 'picks.json')) ?? {};
  const pre = readJson(path.join(dir, 'review', 'presound.json')) ?? {};
  const lines = film.lines.map((l) => {
    const p = picks[l.id];
    const files: string[] = p?.takes ?? list(vo, new RegExp(`^trim_${l.id}_t\\d+\\.wav$`));
    return {
      id: l.id, text: l.text, s: l.s, best: p?.best ?? null,
      takes: files.map((f, k) => ({ k, file: `build/vo/${f}`, exists: fs.existsSync(path.join(vo, f)), score: p?.scores?.[k] ?? null, issue: p?.issues?.[k] ?? null, presound: pre[f]?.presound ?? null })),
    };
  });
  const mdir = path.join(dir, 'build', 'music');
  const pick = readJson(path.join(mdir, 'pick.json'));
  const music = list(mdir, /^bed_[\w-]+\.(mp3|wav)$/).map((f) => {
    const b = readJson(path.join(mdir, f.replace(/\.(mp3|wav)$/, '_beats.json')));
    return { file: `build/music/${f}`, name: f.replace(/\.(mp3|wav)$/, ''), bpm: b?.tempo ?? null, length: b?.dur ?? null, picked: pick?.file === `build/music/${f}` };
  });
  const adir = path.join(dir, 'build', 'audition');
  const audition = list(adir, /^[A-Za-z]+$/).map((v) => ({ voice: v, clips: list(path.join(adir, v), /^trim_.+\.wav$/).map((f) => `build/audition/${v}/${f}`) })).filter((a) => a.clips.length);
  return { lines, music, audition, voices: voices(), voice: readState(dir).voice, need: film.duration };
}

type Step = { name: string; run?: { cmd: string; args: string[]; env?: Record<string, string> }; onEnd?: (job: Job) => void };
const step = (name: string, args: string[]): Step => ({ name, run: { cmd: process.execPath, args: [STEPS, ...args] } });

// Turn a button press into a step. Everything is checked against what the film really has, so the
// page can never pass a path or a flag of its own.
export function audioStep(dir: string, film: Film, body: any): Step {
  const state = audioState(dir, film);
  const line = state.lines.find((l) => l.id === body.line);
  switch (body.action) {
    case 'pick-take': {
      if (!line) throw new Error('no such line');
      const take = line.takes.find((t) => t.k === Number(body.take));
      if (!take?.exists) throw new Error('no such take');
      const file = path.join(dir, 'build', 'vo', 'picks.json');
      const picks = readJson(file) ?? {};
      picks[line.id] = { ...(picks[line.id] ?? { takes: line.takes.map((t) => path.basename(t.file)) }), best: take.k };
      writeJson(file, picks);
      return step(`Use take ${take.k + 1} for ${line.id}`, ['rebuild', dir, '--stt', line.id]);
    }
    case 'more-takes': {
      if (!line) throw new Error('no such line');
      const n = Math.min(4, Math.max(1, Number(body.count) || 2));
      return step(`Record ${n} more take(s) of ${line.id}`, ['takes', dir, line.id, String(n)]);
    }
    case 'audition':
      if (!line) throw new Error('no such line');
      return step(`Audition ${line.id} in ${state.voices.length} voices`, ['audition', dir, line.id]);
    case 'set-voice':
      if (!state.voices.includes(body.voice)) throw new Error('that voice is not on the roster');
      return step(`Re-record every line as ${body.voice}`, ['record', dir, '--voice', body.voice, '--takes', '2']);
    case 'pick-music': {
      const take = state.music.find((m) => m.file === body.file);
      if (!take) throw new Error('no such music take');
      return step(`Use ${take.name} as the music`, ['rebuild', dir, '--music', path.basename(take.file)]);
    }
    case 'new-music':
      return step('Generate one more music take', ['music', dir]);
    case 'rebuild':
      return step('Rebuild the mix', ['rebuild', dir]);
    default:
      throw new Error('unknown audio action');
  }
}
