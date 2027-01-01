// Turns what the checkers print into one list of flags on the timeline, kept in
// <film>/review/flags.json. A flag is a likely problem found by a machine; the reviewer confirms it
// (it becomes a note) or dismisses it. Dismissed keys are remembered so the flag stays gone.
import fs from 'node:fs';
import path from 'node:path';
import { writeJson } from './notes.ts';
import type { Film } from './film.ts';

export type Flag = {
  key: string; s: number; e: number; code: string; severity: 'error' | 'warning' | 'info';
  kind: 'looks' | 'sound' | 'words'; text: string; source: string;
  selector?: string; file?: string; box?: { x: number; y: number; width: number; height: number };
};
type Store = { at: string | null; flags: Flag[]; dismissed: Record<string, string>; failed: string[] };
type Timing = Pick<Film, 'scenes' | 'lines' | 'duration'>;

const round = (t: number) => Math.round(t * 1000) / 1000;
const file = (dir: string) => path.join(dir, 'review', 'flags.json');

// Same problem on the same thing at about the same time keeps its key from one check to the next.
export const flagKey = (code: string, what: string, t: number) => `${code}|${what}|${Math.round(t)}`;

const SECTIONS = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'];
const SOUND = new Set(['audio']);

// `npx hyperframes check --json`: every section has a findings list.
export function fromHfCheck(report: any, film: Timing): Flag[] {
  const out: Flag[] = [];
  for (const section of SECTIONS) {
    for (const f of report?.[section]?.findings ?? []) {
      const at = Number(f.firstSeen ?? f.time ?? f.times?.[0]);
      const timed = Number.isFinite(at);
      const s = timed ? at : 0;
      const last = Number(f.lastSeen ?? f.times?.at?.(-1) ?? s);
      const e = Math.min(film.duration || Infinity, Math.max(last, s + (Number(f.seconds) || 0), s + 0.5));
      const what = f.selector ?? f.sourceFile ?? section;
      out.push({
        key: flagKey(f.code ?? section, what, s), s: round(s), e: round(timed ? e : Math.min(film.duration || 1, 1)),
        code: f.code ?? section, severity: ['error', 'warning', 'info'].includes(f.severity) ? f.severity : 'warning',
        kind: SOUND.has(section) ? 'sound' : 'looks', text: String(f.message ?? f.code ?? ''), source: `hyperframes ${section}`,
        ...(f.selector ? { selector: f.selector } : {}), ...(f.sourceFile ? { file: f.sourceFile } : {}), ...(f.bbox ? { box: f.bbox } : {}),
      });
    }
  }
  return out;
}

// presound.py prints one JSON row per take: {file, presound, burst_ms, gap_ms}. `lineOf` maps a
// file name to the voice line it is the take for.
export function fromPresound(rows: any[], film: Timing, lineOf: (file: string) => string | null): Flag[] {
  const out: Flag[] = [];
  for (const r of rows) {
    if (!r?.presound) continue;
    const id = lineOf(String(r.file));
    const line = film.lines.find((l) => l.id === id);
    if (!line) continue;
    out.push({
      key: flagKey('vo_presound', line.id, 0), s: round(Math.max(0, line.s - 0.15)), e: round(line.s + 0.6),
      code: 'vo_presound', severity: 'warning', kind: 'sound', source: 'presound',
      text: `A short sound (${r.burst_ms} ms) comes before the first word of ${line.id}, then a ${r.gap_ms} ms gap. Usually an "eh", breath or click: pick another take or re-record.`,
    });
  }
  return out;
}

// align_words.py prints one JSON row per transcript word that is not in the script: {id, k, heard, script}, where `k`
// is the script word it is at. The key leaves the time out, so a dismissed misheard name stays dismissed after a re-cut.
export function fromTranscript(rows: any[], film: Timing): Flag[] {
  const out: Flag[] = [];
  for (const r of rows) {
    const line = film.lines.find((l) => l.id === r?.id);
    if (!line) continue;
    const at = line.words[r.k] ?? line;
    out.push({
      key: flagKey('vo_unscripted', `${line.id}:${r.heard}`, r.k), s: round(at.s), e: round(Math.max(at.e, at.s + 0.5)),
      code: 'vo_unscripted', severity: 'warning', kind: 'sound', source: 'transcript',
      text: `The transcript of ${line.id} has "${r.heard}"${r.script ? ` where the script has "${r.script}"` : ', which is not in the script'}. Listen: the take may say something else, or the transcript misheard it.`,
    });
  }
  return out;
}

// check_audio.py prints a JSON info row, then one "✖ problem" line per failure.
export function fromAudioCheck(stdout: string, film: Timing): Flag[] {
  const out: Flag[] = [];
  for (const raw of stdout.split('\n')) {
    const m = raw.match(/^✖\s*(.+)$/);
    if (!m) continue;
    const msg = m[1];
    const head = /first 1\.5s/.test(msg);
    const code = /loudness/.test(msg) ? 'mix_loudness' : /true peak/.test(msg) ? 'mix_peak' : /spliced/.test(msg) ? 'music_spliced' : /shorter/.test(msg) ? 'music_short' : head ? 'quiet_start' : 'mix';
    const s = code === 'music_short' ? Math.max(0, (film.duration || 3) - 3) : 0;
    out.push({ key: flagKey(code, 'mix', 0), s: round(s), e: round(head ? 1.5 : film.duration || 1.5), code, severity: 'error', kind: 'sound', text: msg, source: 'check_audio' });
  }
  return out;
}

// A voice line should finish before its scene does, with a little air.
export function overruns(film: Timing, pad = 0.1): Flag[] {
  const out: Flag[] = [];
  for (const line of film.lines) {
    const scene = film.scenes.find((x) => line.s >= x.s && line.s < x.e);
    if (!scene || scene === film.scenes.at(-1) || line.e <= scene.e - pad) continue;
    out.push({
      key: flagKey('vo_overrun', line.id, 0), s: round(Math.max(line.s, scene.e - 0.5)), e: round(Math.max(line.e, scene.e) + 0.1),
      code: 'vo_overrun', severity: 'warning', kind: 'sound', source: 'timing',
      text: `${line.id} ends at ${line.e.toFixed(2)} s but scene "${scene.id}" ends at ${scene.e.toFixed(2)} s, so the voice runs into the next scene.`,
    });
  }
  return out;
}

export function readFlags(dir: string): Store {
  try {
    const got = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
    return { at: got.at ?? null, flags: got.flags ?? [], dismissed: got.dismissed ?? {}, failed: got.failed ?? [] };
  } catch { return { at: null, flags: [], dismissed: {}, failed: [] }; }
}

// Replace the flag list with a fresh check, keeping what was dismissed before. Checkers that could
// not run are listed in `failed` so the page can say the result is partial.
export function saveFlags(dir: string, flags: Flag[], failed: string[] = [], now = new Date()) {
  const had = readFlags(dir);
  const seen = new Set<string>();
  const unique = flags.filter((f) => !seen.has(f.key) && seen.add(f.key)).sort((a, b) => a.s - b.s);
  writeJson(file(dir), { at: now.toISOString(), flags: unique, dismissed: had.dismissed, failed });
}

export function setDismissed(dir: string, key: string, dismissed: boolean, now = new Date()) {
  const store = readFlags(dir);
  if (dismissed) store.dismissed[key] = now.toISOString(); else delete store.dismissed[key];
  writeJson(file(dir), store);
}
