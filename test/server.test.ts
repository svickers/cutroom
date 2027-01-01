// The server's guards and its notes and files routes, on a made-up film folder with no preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp, films, inside, resolveFilm } from '../server.ts';

async function boot(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutroom-film-'));
  fs.mkdirSync(path.join(dir, 'build'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<div id="root" data-composition-id="main" data-start="0" data-duration="12" data-width="1080" data-height="1350"><div id="a" data-composition-id="a" data-composition-src="compositions/a.html" data-start="0" data-duration="12" data-track-kind="graphics"></div></div>');
  fs.writeFileSync(path.join(dir, 'build', 'timeline.json'), JSON.stringify({ total: 12, scenes: [{ id: 'a', s: 0, e: 12 }], lines: { l01: { s: 1, e: 3, words: [{ w: 'Hello', s: 1, e: 2 }, { w: 'there.', s: 2, e: 3 }] } }, music: { bpm: 116, beats: [0, 0.5] } }));
  fs.writeFileSync(path.join(dir, 'audio', 'clip.wav'), Buffer.alloc(1000, 7));
  fs.writeFileSync(path.join(dir, 'secret.env'), 'KEY=1');
  const server = http.createServer();
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as { port: number }).port;
  const app = createApp({ dir, port, hfPort: 1 });
  server.on('request', app.handler);
  t.after(() => { app.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(base + '/');
  const cookie = page.headers.get('set-cookie')!.split(';')[0];
  const post = (p: string, body: unknown, headers: Record<string, string> = { origin: base, cookie }) => fetch(`${base}/_c/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { dir, base, port, cookie, post };
}

test('the film route describes the folder', async (t) => {
  const { base } = await boot(t);
  const film = await (await fetch(`${base}/_c/api/film`)).json();
  assert.equal(film.duration, 12);
  assert.deepEqual([film.width, film.height], [1080, 1350]);
  assert.equal(film.lines[0].text, 'Hello there.');
  assert.equal(film.dir, undefined);
  assert.equal(film.state.stage, 'polish');
});

test('notes can be added, edited, batched and deleted from the page only', async (t) => {
  const { base, cookie, post, dir } = await boot(t);
  assert.equal((await post('notes', { s: 1, e: 2, text: 'x' }, { origin: 'http://evil.example', cookie })).status, 403);
  assert.equal((await post('notes', { s: 1, e: 2, text: 'x' }, { origin: base })).status, 403);
  assert.equal((await post('notes', { s: 1, e: 2, text: 'x' }, { origin: base, cookie: 'cutroom=wrong' })).status, 403);
  const made = await post('notes', { s: 1, e: 2.5, kind: 'looks', text: 'card overlaps' });
  assert.equal(made.status, 200);
  const note = await made.json();
  assert.equal(note.scene, 'a');
  assert.equal((await post('notes', { s: 1, e: 2, text: '' })).status, 400);
  assert.equal((await (await post(`notes/${note.id}`, { text: 'card overlaps the bar' })).json()).text, 'card overlaps the bar');
  const sent = await (await post('batch', {})).json();
  assert.equal(sent.count, 1);
  assert.match(sent.command, /^\/cutroom:fix-notes /);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'review', 'notes.json'), 'utf8')).notes[0].batch, sent.batch);
  assert.equal((await post(`notes/${note.id}/delete`, {})).status, 200);
  assert.equal((await (await fetch(`${base}/_c/api/notes`)).json()).notes.length, 0);
});

test('a request with another Host is refused', async (t) => {
  const { port } = await boot(t);
  const status = await new Promise<number>((ok) => http.get({ host: '127.0.0.1', port, path: '/_c/api/film', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode!); }));
  assert.equal(status, 403);
});

test('files are served with ranges, and only from inside the film folder', async (t) => {
  const { base, dir } = await boot(t);
  const part = await fetch(`${base}/_c/api/files/audio/clip.wav`, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
  assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(`${base}/_c/api/files/secret.env`)).status, 404);
  assert.equal((await fetch(`${base}/_c/api/files/..%2F..%2Fetc%2Fpasswd`)).status, 404);
  assert.equal((await fetch(`${base}/_c/..%2Fserver.ts`)).status, 404);
  assert.equal(inside(dir, '../x'), null);
  assert.equal(inside(dir, 'audio/../../x'), null);
  fs.symlinkSync(os.tmpdir(), path.join(dir, 'audio', 'out'));
  assert.equal(inside(dir, 'audio/out'), null);
});

test('flags can be dismissed and state changed; unknown audio actions are refused', async (t) => {
  const { base, post } = await boot(t);
  assert.equal((await post('flags/dismiss', { key: 'vo_overrun|l04|0' })).status, 200);
  assert.ok((await (await fetch(`${base}/_c/api/flags`)).json()).dismissed['vo_overrun|l04|0']);
  assert.equal((await (await post('state', { stage: 'draft', voice: 'Kore; rm -rf' })).json()).voice, 'Charon');
  assert.equal((await (await fetch(`${base}/_c/api/film`)).json()).state.stage, 'draft');
  assert.equal((await post('audio', { action: 'format-disk' })).status, 400);
  assert.equal((await post('audio', { action: 'pick-take', line: 'l01', take: 3 })).status, 400);
});

test('writes to the film preview must come from the page too', async (t) => {
  const { base } = await boot(t);
  assert.equal((await fetch(`${base}/api/projects/film/anything`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/projects/film/preview`)).status, 502);
});

test('films lists grouped projects and a bare name resolves to the one film that has it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cutroom-films-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const make = (...p: string[]) => {
    const dir = path.join(root, ...p, 'film');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'hyperframes.json'), '{}');
    fs.writeFileSync(path.join(dir, 'index.html'), '<div id="root"></div>');
    return dir;
  };
  const top = make('alpha'), grouped = make('how-to', 'beta');
  make('how-to', 'twin'); make('other', 'twin');
  const deep = make('how-to', 'series', 'gamma');
  fs.mkdirSync(path.join(root, 'node_modules', 'pkg', 'film'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'film', 'hyperframes.json'), '{}');

  assert.deepEqual(films(root), ['alpha', 'how-to/beta', 'how-to/series/gamma', 'how-to/twin', 'other/twin']);
  assert.equal(resolveFilm('gamma', root), deep);
  assert.equal(resolveFilm('alpha', root), top);
  assert.equal(resolveFilm('alpha/film', root), top);
  assert.equal(resolveFilm('how-to/beta', root), grouped);
  assert.equal(resolveFilm('beta', root), grouped);
  // two films share the name: no guess, the path is taken as given
  assert.equal(resolveFilm('twin', root), path.join(root, 'twin'));
});
