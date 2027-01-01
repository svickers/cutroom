import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newFilm } from '../new.ts';
import { keepLook } from '../keep.ts';

test('new.ts scaffolds a film that has state, placeholder timing and no scripts of its own', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cutroom-new-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const film = newFilm('my-film', root);
  assert.equal(film, join(root, 'my-film', 'film'));
  for (const f of ['index.html', 'compositions/_shared.css', 'compositions/intro.html', 'assets/lib.js', 'copy/script.mjs',
    'hyperframes.json', 'package.json', 'audio_cfg.json', 'music_prompts/bed.txt', '.gitignore', 'CLAUDE.md']) {
    assert.ok(existsSync(join(film, f)), f);
  }
  assert.ok(!existsSync(join(film, 'tools')));
  assert.deepEqual(JSON.parse(readFileSync(join(film, 'review/state.json'), 'utf8')),
    { stage: 'board', style: null, voice: 'Charon', music: null, script_hash: null });
  assert.equal(JSON.parse(readFileSync(join(film, 'meta.json'), 'utf8')).id, 'my-film');

  const timeline = JSON.parse(readFileSync(join(film, 'build/timeline.json'), 'utf8'));
  assert.deepEqual(Object.keys(timeline), ['lines', 'scenes', 'total', 'music']);
  assert.deepEqual(timeline.scenes, [{ id: 'intro', s: 0, e: timeline.total }]);
  assert.equal(readFileSync(join(film, 'assets/cues.js'), 'utf8'), `window.CUES=${JSON.stringify(timeline)};\n`);
  assert.match(readFileSync(join(film, 'index.html'), 'utf8'), new RegExp(`id="root"[^>]*data-duration="${timeline.total}"`));

  const pkg = JSON.parse(readFileSync(join(film, 'package.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
  for (const s of ['dev', 'check', 'render']) assert.match(pkg.scripts[s], /hyperframes@0\.9\.20/);

  // a second run refuses and changes nothing
  assert.throws(() => newFilm('my-film', root), /already exists/);
  assert.throws(() => newFilm('../escape', root), /not a usable name/);
  assert.throws(() => newFilm('Has Spaces', root), /not a usable name/);
});

test('new.ts puts a grouped film one or two folders down, and its guide needs no path to the kit', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cutroom-new-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const film = newFilm('how-to/my-film', root);
  assert.equal(film, join(root, 'how-to', 'my-film', 'film'));
  assert.equal(JSON.parse(readFileSync(join(film, 'meta.json'), 'utf8')).id, 'my-film');
  const guide = readFileSync(join(film, 'CLAUDE.md'), 'utf8');
  assert.match(guide, /cutroom kit nominal\.mjs/);
  assert.doesNotMatch(guide, /\.\.\/\.\.\//);
  assert.ok(existsSync(join(film, 'build/timeline.json')));

  assert.throws(() => newFilm('how-to/my-film', root), /already exists/);
  const deep = newFilm('how-to/a-series/my-film', root);
  assert.equal(deep, join(root, 'how-to', 'a-series', 'my-film', 'film'));
  assert.throws(() => newFilm('a/b/c/d', root), /not a usable name/);
  assert.throws(() => newFilm('how-to/../x', root), /not a usable name/);
});

test('a house kit beside the films gives a new film its look and voice, and keep writes one', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cutroom-kit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const first = newFilm('first', root);
  assert.ok(!existsSync(join(root, '_kit')));
  writeFileSync(join(first, 'compositions/_shared.css'), '#root { background-color: #102030; }\n.title { color: #abcdef; }\n');
  const state = JSON.parse(readFileSync(join(first, 'review/state.json'), 'utf8'));
  writeFileSync(join(first, 'review/state.json'), JSON.stringify({ ...state, voice: 'Kore' }));

  const { kit, kept } = keepLook(first);
  assert.equal(kit, join(root, '_kit'));
  assert.ok(kept.includes('compositions/_shared.css'));
  assert.equal(JSON.parse(readFileSync(join(kit, 'kit.json'), 'utf8')).voice, 'Kore');

  const second = newFilm('second', root);
  assert.match(readFileSync(join(second, 'compositions/_shared.css'), 'utf8'), /#102030/);
  assert.match(readFileSync(join(second, 'compositions/intro.html'), 'utf8'), /#abcdef/); // inlined into the scene
  assert.equal(JSON.parse(readFileSync(join(second, 'review/state.json'), 'utf8')).voice, 'Kore');
  assert.ok(existsSync(join(second, 'build/timeline.json')));

  // a group folder's own _kit wins for films inside it; one without film/ changes nothing
  mkdirSync(join(root, 'series', '_kit'), { recursive: true });
  const grouped = newFilm('series/third', root);
  assert.doesNotMatch(readFileSync(join(grouped, 'compositions/_shared.css'), 'utf8'), /#102030/);
  assert.equal(JSON.parse(readFileSync(join(grouped, 'review/state.json'), 'utf8')).voice, 'Charon');
});
