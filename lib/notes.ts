// The review notes for one film, kept in <film>/review/notes.json. The page writes them; Claude Code
// (the fix-notes skill) reads the open ones and marks each resolved or skipped.
import fs from 'node:fs';
import path from 'node:path';
import { context, type Film } from './film.ts';

export const KINDS = ['looks', 'sound', 'words', 'other'] as const;
export const STATUSES = ['open', 'resolved', 'skipped'] as const;
export type Note = {
  id: string; s: number; e: number; kind: (typeof KINDS)[number]; text: string;
  scene: string | null; lines: string[]; frame: string | null;
  source: 'user' | 'flag'; flag?: { key: string; code: string };
  status: (typeof STATUSES)[number]; resolution?: string; before?: string; after?: string;
  created: string; batch?: string;
};
type Store = { version: 1; notes: Note[] };
type Timing = Pick<Film, 'scenes' | 'lines' | 'duration'>;

const file = (dir: string) => path.join(dir, 'review', 'notes.json');
const round = (t: number) => Math.round(t * 1000) / 1000;

export function readNotes(dir: string): Store {
  try {
    const got = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
    return { version: 1, notes: Array.isArray(got.notes) ? got.notes : [] };
  } catch { return { version: 1, notes: [] }; }
}

// Write through a temp file so a reader never sees half a file.
export function writeJson(target: string, data: unknown) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + '\n');
  fs.renameSync(tmp, target);
}

function range(film: Timing, s: unknown, e: unknown) {
  const a = Number(s), b = Number(e);
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error('a note needs a start and end time');
  const lo = Math.max(0, Math.min(a, b)), hi = Math.min(film.duration || Infinity, Math.max(a, b));
  if (hi <= lo) throw new Error('the note range is empty');
  return { s: round(lo), e: round(hi) };
}

function clean(text: unknown) {
  const t = String(text ?? '').trim();
  if (!t) throw new Error('a note needs some text');
  if (t.length > 2000) throw new Error('a note can be at most 2000 characters');
  return t;
}

export function addNote(dir: string, film: Timing, input: { s: unknown; e: unknown; kind?: unknown; text: unknown; flag?: { key: string; code: string } }): Note {
  const store = readNotes(dir);
  const { s, e } = range(film, input.s, input.e);
  const kind = KINDS.includes(input.kind as Note['kind']) ? (input.kind as Note['kind']) : 'other';
  const taken = new Set(store.notes.map((n) => n.id));
  let k = store.notes.length + 1;
  while (taken.has(`n${k}`)) k++;
  const note: Note = {
    id: `n${k}`, s, e, kind, text: clean(input.text), ...context(film, s, e), frame: null,
    source: input.flag ? 'flag' : 'user', ...(input.flag ? { flag: input.flag } : {}),
    status: 'open', created: new Date().toISOString(),
  };
  store.notes.push(note);
  writeJson(file(dir), store);
  return note;
}

// The page may change the words, the kind, the range and the status. Everything else is set here
// or by the fix-notes skill.
export function updateNote(dir: string, film: Timing, id: string, patch: Record<string, unknown>): Note {
  const store = readNotes(dir);
  const note = store.notes.find((n) => n.id === id);
  if (!note) throw new Error(`no note ${id}`);
  if ('text' in patch) note.text = clean(patch.text);
  if ('kind' in patch && KINDS.includes(patch.kind as Note['kind'])) note.kind = patch.kind as Note['kind'];
  if ('s' in patch || 'e' in patch) Object.assign(note, range(film, patch.s ?? note.s, patch.e ?? note.e), context(film, Number(patch.s ?? note.s), Number(patch.e ?? note.e)));
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status as Note['status'])) throw new Error(`status must be one of ${STATUSES.join(', ')}`);
    note.status = patch.status as Note['status'];
    if (note.status === 'open') { delete note.resolution; delete note.batch; }
  }
  if (typeof patch.frame === 'string') note.frame = patch.frame;
  writeJson(file(dir), store);
  return note;
}

export function removeNote(dir: string, id: string) {
  const store = readNotes(dir);
  const left = store.notes.filter((n) => n.id !== id);
  if (left.length === store.notes.length) throw new Error(`no note ${id}`);
  writeJson(file(dir), { ...store, notes: left });
}

// Stamp every open note that is not in a batch yet. Returns the batch id and how many it holds.
export function sendBatch(dir: string, now = new Date()) {
  const store = readNotes(dir);
  const batch = `b${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}`;
  const open = store.notes.filter((n) => n.status === 'open');
  for (const n of open) n.batch ??= batch;
  writeJson(file(dir), store);
  return { batch, count: open.length };
}
