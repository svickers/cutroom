// The notes file: adding, editing, batching and resolving, and which scene and lines a range touches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addNote, readNotes, removeNote, sendBatch, updateNote } from '../lib/notes.ts';
import { context } from '../lib/film.ts';

const film = {
  duration: 20,
  scenes: [{ id: 'hook', s: 0, e: 8 }, { id: 'close', s: 8, e: 20 }],
  lines: [{ id: 'l01', s: 1, e: 3, text: 'One.', words: [] }, { id: 'l02', s: 9, e: 12, text: 'Two.', words: [] }],
};
const tmp = (t: { after: (fn: () => void) => void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutroom-notes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('a range knows its scene and the voice lines it touches', () => {
  assert.deepEqual(context(film, 2, 4), { scene: 'hook', lines: ['l01'] });
  assert.deepEqual(context(film, 7, 10), { scene: 'close', lines: ['l02'] });
  assert.deepEqual(context(film, 4, 5), { scene: 'hook', lines: [] });
});

test('a new note is open, placed, and saved to review/notes.json', (t) => {
  const dir = tmp(t);
  const note = addNote(dir, film, { s: 9.5004, e: 2, kind: 'sound', text: '  blip before the line  ' });
  assert.equal(note.id, 'n1');
  assert.deepEqual([note.s, note.e], [2, 9.5]);
  assert.equal(note.text, 'blip before the line');
  assert.equal(note.status, 'open');
  assert.equal(note.scene, 'hook');
  assert.deepEqual(note.lines, ['l01', 'l02']);
  assert.equal(readNotes(dir).notes.length, 1);
  assert.ok(fs.existsSync(path.join(dir, 'review', 'notes.json')));
});

test('bad notes are refused', (t) => {
  const dir = tmp(t);
  assert.throws(() => addNote(dir, film, { s: 1, e: 2, text: '   ' }), /text/);
  assert.throws(() => addNote(dir, film, { s: 'x', e: 2, text: 'hi' }), /start and end/);
  assert.throws(() => addNote(dir, film, { s: 25, e: 30, text: 'past the end' }), /empty/);
  assert.equal(addNote(dir, film, { s: 1, e: 2, kind: 'nonsense', text: 'hi' }).kind, 'other');
});

test('ids stay unique after a delete', (t) => {
  const dir = tmp(t);
  addNote(dir, film, { s: 1, e: 2, text: 'a' });
  addNote(dir, film, { s: 1, e: 2, text: 'b' });
  removeNote(dir, 'n1');
  assert.equal(addNote(dir, film, { s: 1, e: 2, text: 'c' }).id, 'n3');
  assert.throws(() => removeNote(dir, 'n9'), /no note/);
});

test('a batch stamps open notes once; resolved notes are left alone', (t) => {
  const dir = tmp(t);
  addNote(dir, film, { s: 1, e: 2, text: 'a' });
  addNote(dir, film, { s: 3, e: 4, text: 'b' });
  updateNote(dir, film, 'n2', { status: 'resolved' });
  const first = sendBatch(dir, new Date('2026-11-09T10:00:00Z'));
  assert.equal(first.count, 1);
  addNote(dir, film, { s: 5, e: 6, text: 'c' });
  const second = sendBatch(dir, new Date('2026-11-09T11:00:00Z'));
  assert.equal(second.count, 2);
  const notes = readNotes(dir).notes;
  assert.equal(notes[0].batch, first.batch);
  assert.equal(notes[1].batch, undefined);
  assert.equal(notes[2].batch, second.batch);
});

test('reopening a note clears its resolution and batch; moving it updates the scene', (t) => {
  const dir = tmp(t);
  addNote(dir, film, { s: 1, e: 2, text: 'a' });
  sendBatch(dir);
  const file = path.join(dir, 'review', 'notes.json');
  const store = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(store.notes[0], { status: 'resolved', resolution: 'Moved the card up 40 px.' });
  fs.writeFileSync(file, JSON.stringify(store));
  const reopened = updateNote(dir, film, 'n1', { status: 'open' });
  assert.equal(reopened.resolution, undefined);
  assert.equal(reopened.batch, undefined);
  assert.equal(updateNote(dir, film, 'n1', { s: 10, e: 11 }).scene, 'close');
  assert.throws(() => updateNote(dir, film, 'n1', { status: 'done' }), /status/);
});
