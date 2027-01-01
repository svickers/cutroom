// The early stages of a film: where it stands (review/state.json), the storyboard cards, and the
// style options Claude builds for the key scene (compositions/_styles/).
import fs from 'node:fs';
import path from 'node:path';
import { writeJson } from './notes.ts';
import type { Film } from './film.ts';

export const STAGES = ['board', 'style', 'draft', 'polish', 'final'] as const;
export type State = { stage: (typeof STAGES)[number]; style: string | null; voice: string; music: string | null; script_hash: string | null; style_note?: string };

const DEFAULT: State = { stage: 'polish', style: null, voice: 'Charon', music: null, script_hash: null };
const file = (dir: string) => path.join(dir, 'review', 'state.json');
const readJson = (f: string) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// A film with no state file was made before cutroom, so it is treated as being polished.
export function readState(dir: string): State & { next: string } {
  const state = { ...DEFAULT, ...(readJson(file(dir)) ?? {}) } as State;
  return { ...state, next: nextStep(dir, state) };
}

export function writeState(dir: string, patch: Record<string, unknown>): State {
  const state = { ...DEFAULT, ...(readJson(file(dir)) ?? {}) } as State;
  if (STAGES.includes(patch.stage as State['stage'])) state.stage = patch.stage as State['stage'];
  if (typeof patch.style === 'string' || patch.style === null) state.style = patch.style as string | null;
  if (typeof patch.style_note === 'string') state.style_note = patch.style_note.slice(0, 2000);
  if (typeof patch.voice === 'string' && /^[A-Za-z]+$/.test(patch.voice)) state.voice = patch.voice;
  writeJson(file(dir), state);
  return state;
}

// What to do next, in plain words, for the strip at the top of the page.
function nextStep(dir: string, state: State): string {
  const rel = path.relative(process.cwd(), dir), at = !rel ? '.' : rel.startsWith('..') ? dir : rel;
  switch (state.stage) {
    case 'board': return `Read the board, leave notes on cards, then ask Claude for looks: /cutroom:style-options ${at}`;
    case 'style': return state.style ? `Style ${state.style.toUpperCase()} picked. Ask Claude to build every scene in it, then to make a draft.` : 'Pick one of the looks on the Styles tab.';
    case 'draft': return `Watch the draft, mark what is off, then send the notes: /cutroom:fix-notes ${at}`;
    case 'polish': return `Run Check, review the flags, send notes: /cutroom:fix-notes ${at}`;
    case 'final': return 'Ask Claude to render the masters.';
  }
}

// One card per scene: its voice lines, its length, and whether its scene file exists yet.
export function boardCards(dir: string, film: Film) {
  return film.scenes.map((scene, i) => {
    const last = i === film.scenes.length - 1;
    const lines = film.lines.filter((l) => l.s >= scene.s - 0.7 && (last || l.s < scene.e - 0.7)).map((l) => ({ id: l.id, text: l.text }));
    const comp = `compositions/${scene.id}.html`;
    return { id: scene.id, s: scene.s, e: scene.e, lines, built: fs.existsSync(path.join(dir, comp)), mid: Math.round(((scene.s + scene.e) / 2) * 100) / 100 };
  });
}

// Looks for the key scene. Claude writes compositions/_styles/<id>.html and may describe them in
// compositions/_styles/styles.json: {scene, options:[{id, name, notes}]}.
export function styleOptions(dir: string, film: Film) {
  const folder = path.join(dir, 'compositions', '_styles');
  const meta = readJson(path.join(folder, 'styles.json')) ?? {};
  let files: string[] = [];
  try { files = fs.readdirSync(folder).filter((f) => f.endsWith('.html')).sort(); } catch { /* none yet */ }
  const options = files.map((f) => {
    const id = f.replace(/\.html$/, '');
    const m = (meta.options ?? []).find((o: any) => o.id === id) ?? {};
    const html = fs.readFileSync(path.join(folder, f), 'utf8');
    const duration = Number(html.match(/data-duration=["']([\d.]+)["']/)?.[1]) || 6;
    return { id, file: `compositions/_styles/${f}`, name: m.name ?? `Style ${id.toUpperCase()}`, notes: m.notes ?? '', duration };
  });
  const state = readState(dir);
  return { project: film.project, width: film.width, height: film.height, scene: meta.scene ?? null, options, picked: state.style, note: state.style_note ?? '' };
}
