import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The kit scripts work on the film in the current directory (or FILM_ROOT), wherever the kit lives.
// Everything here is offline and free: no TTS, music, Whisper or judge call is made.
const HERE = dirname(fileURLToPath(import.meta.url));
const KIT = join(HERE, '..', 'kit');
const TOOLS = join(KIT, 'tools');
// the Python environment `cutroom setup` makes (or PYTHON); these tests need numpy, scipy, librosa and soundfile
const PY = process.env.PYTHON || join(process.env.CUTROOM_HOME || join(homedir(), '.cutroom'), 'venv', 'bin', 'python');

const env = (extra = {}) => { const e = { ...process.env, ...extra }; if (!('FILM_ROOT' in extra)) delete e.FILM_ROOT; return e; };
const node = (tool, args, cwd, extra) => spawnSync(process.execPath, [join(TOOLS, tool), ...args], { cwd, env: env(extra), encoding: 'utf8' });
const py = (tool, args, cwd, extra) => spawnSync(PY, [join(TOOLS, tool), ...args], { cwd, env: env(extra), encoding: 'utf8' });
const ok = (r) => { assert.equal(r.status, 0, r.stderr || r.stdout); return r; };
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));

// A throwaway film: the template, under <tmp>/<slug>/film, with no pipeline scripts of its own.
function tempFilm(t) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'cutroom-kit-')));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const film = join(top, 'slug', 'film');
  mkdirSync(dirname(film), { recursive: true });
  cpSync(join(KIT, 'template'), film, { recursive: true });
  return { top, film };
}

test('nominal.mjs and place.mjs work on the film in the current directory', (t) => {
  const { film } = tempFilm(t);
  assert.ok(!existsSync(join(film, 'tools')), 'the film has no scripts of its own');
  ok(node('nominal.mjs', [], film));
  const cues = json(join(film, 'build', 'timeline.json'));
  assert.deepEqual(cues.scenes.map((s) => s.id), ['intro']);
  assert.equal(cues.lines.l01.s, 1);
  assert.deepEqual(cues.music, { bpm: null, beats: [] });
  assert.equal(readFileSync(join(film, 'assets', 'cues.js'), 'utf8'), `window.CUES=${JSON.stringify(cues)};\n`);

  ok(node('place.mjs', [], film));
  const html = readFileSync(join(film, 'index.html'), 'utf8');
  assert.match(html, new RegExp(`id="root"[^>]*data-duration="${cues.total}"`));
  assert.match(html, new RegExp(`id="intro"[^>]*\\n?[^>]*data-duration="${cues.total}"`));
  assert.match(html, new RegExp(`id="mix"[^>]*data-duration="${cues.total}"`));
  assert.match(readFileSync(join(film, 'compositions', 'intro.html'), 'utf8'), new RegExp(`data-stage data-start="0" data-duration="${cues.total}"`));
});

test('FILM_ROOT wins over the current directory', (t) => {
  const { top, film } = tempFilm(t);
  ok(node('nominal.mjs', [], top, { FILM_ROOT: film }));
  assert.ok(existsSync(join(film, 'assets', 'cues.js')));
  assert.ok(!existsSync(join(top, 'assets')), 'nothing was written in the current directory');
});

test('storyboard, srt, format and inline_css read and write the film folder', (t) => {
  const { top, film } = tempFilm(t);
  ok(node('nominal.mjs', [], film));
  ok(node('storyboard.mjs', [], film));
  const md = readFileSync(join(top, 'slug', 'storyboard.md'), 'utf8');
  assert.match(md, /# Storyboard: Untitled film/);
  assert.match(md, /> This is the first line of the film\./);

  assert.match(ok(node('srt.mjs', [], film)).stdout, /^1\n00:00:01,000 --> /);

  ok(node('format.mjs', ['9x16'], film));
  assert.match(readFileSync(join(film, 'index.html'), 'utf8'), /id="root"[^>]*data-height="1920"/);
  assert.equal(readFileSync(join(film, 'assets', 'format.js'), 'utf8'), 'window.FMT={"id":"9x16","w":1080,"h":1920};\n');

  writeFileSync(join(film, 'compositions', '_shared.css'), '.only-rule { color: red; }\n');
  ok(node('inline_css.mjs', [], film));
  const scene = readFileSync(join(film, 'compositions', 'intro.html'), 'utf8');
  assert.match(scene, /shared:start \*\/\n\.only-rule \{ color: red; \}\n\s*\/\* shared:end/);
});

test('vo.mjs plans takes with no lead word, a voice override, a first take index and an output folder', (t) => {
  const { film } = tempFilm(t);
  const plan = (args, extra) => JSON.parse(ok(node('vo.mjs', [...args, '--dry-run'], film, extra)).stdout);

  const all = plan(['2']);
  assert.deepEqual(all.map((j) => `${j.id}_t${j.take}`), ['l01_t0', 'l01_t1', 'l02_t0', 'l02_t1']);
  assert.equal(all[0].voice, 'Charon');
  assert.equal(all[0].input, 'This is the first line of the film.', 'the line alone: no lead word');
  assert.equal(all[0].base, join(film, 'build', 'vo', 'l01_t0'));

  const more = plan(['2', 'l02'], { VOICE: 'Kore', VO_FROM: '3', VO_OUT: 'build/audition/Kore' });
  assert.deepEqual(more.map((j) => j.base), [3, 4].map((k) => join(film, 'build', 'audition', 'Kore', `l02_t${k}`)));
  assert.ok(more.every((j) => j.voice === 'Kore'));

  assert.equal(plan(['1', 'l01', '--voice', 'Puck'], { VOICE: 'Kore' })[0].voice, 'Puck', 'the flag beats the env');
  assert.ok(!existsSync(join(film, 'build', 'vo')), 'a dry run writes nothing');
});

test('or.mjs finds the nearest .env above the film folder, and only reads it when a key is needed', (t) => {
  const { top, film } = tempFilm(t);
  writeFileSync(join(top, '.env'), 'OPENROUTER_API_KEY=sk-or-not-a-real-key\n');
  const run = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: film, env: env(), encoding: 'utf8' });
  const url = JSON.stringify(new URL('../kit/tools/or.mjs', import.meta.url).href);
  const r = ok(run(`const m = await import(${url}); console.log(JSON.stringify([m.findEnv(), m.headers().Authorization]));`));
  const [found, auth] = JSON.parse(r.stdout);
  assert.equal(statSync(found).ino, statSync(join(top, '.env')).ino);
  assert.equal(auth, 'Bearer sk-or-not-a-real-key');
});

// align_words.py: the script's words, timed by a transcript that may have split, joined or misheard them.
const pyCall = (code, input) => {
  const r = spawnSync(PY, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(TOOLS)})\nimport align_words as A\nd = json.load(sys.stdin)\nprint(json.dumps(${code}))`], { env: env(), input: JSON.stringify(input), encoding: 'utf8' });
  return JSON.parse(ok(r).stdout);
};
// heard: [word, start, end] as Whisper gives them; voice: the stretches where the voice is on
const align = (text, heard, voice) => {
  const got = pyCall("A.align(d['text'], d['words'], d['voice'], d['dur'])", { text, words: heard.map(([word, start, end]) => ({ word, start, end })), voice, dur: voice.at(-1)[1] });
  const ws = text.split(' ');
  assert.equal(got.length, ws.length, 'one time for each script word');
  return Object.fromEntries(ws.map((w, k) => [w, got[k][0]]));
};
const near = (got, want, by = 0.03) => { for (const [w, s] of Object.entries(want)) assert.ok(Math.abs(got[w] - s) <= by, `${w} at ${got[w]}, expected ${s}`); };

test('a number the transcript split does not move the words after it', () => {
  const got = align("You're at 2,000 orders. The monthly dashboard",
    [[" You're", 0, 0.14], [' at', 0.14, 0.28], [' 2', 0.28, 0.62], [',000', 0.62, 1.06], [' orders.', 1.06, 1.32], [' The', 1.95, 2.11], [' monthly', 2.11, 2.55], [' dashboard', 2.55, 2.91]],
    [[0, 1.32], [1.95, 2.91]]);
  near(got, { "You're": 0, at: 0.14, '2,000': 0.28, 'orders.': 1.06, The: 1.95, monthly: 2.11, dashboard: 2.55 });
});

test('a compound word the transcript split does not move the words after it', () => {
  const got = align('Online and storefront give you your total.',
    [[' Online', 0, 0.4], [' and', 0.4, 0.55], [' store', 0.55, 0.8], [' front', 0.8, 1.1], [' give', 1.1, 1.3], [' you', 1.3, 1.4], [' your', 1.4, 1.6], [' total.', 1.6, 2]], [[0, 2]]);
  near(got, { Online: 0, and: 0.4, storefront: 0.55, give: 1.1, you: 1.3, your: 1.4, 'total.': 1.6 });
});

test('words the transcript joined, or wrote as digits, do not move the words after them', () => {
  near(align('on your check list today', [[' on', 0, 0.2], [' your', 0.2, 0.4], [' CheckList', 0.4, 1], [' today', 1, 1.4]], [[0, 1.4]]), { check: 0.4, today: 1 });
  near(align('shipping all forty-five hundred boxes', [[' shipping', 0, 0.5], [' all', 0.5, 0.6], [' 4', 0.6, 0.8], [',500', 0.8, 1.4], [' boxes', 1.4, 1.7]], [[0, 1.7]]), { 'forty-five': 0.6, boxes: 1.4 });
  near(align('allow 35 percent more', [[' allow', 0, 0.4], [' 35%', 0.4, 1.4], [' more', 1.4, 1.7]], [[0, 1.7]]), { 35: 0.4, percent: 0.4, more: 1.4 });
});

test('a word that starts in a pause moves to where the voice starts again', () => {
  // "Then" is put in the silence between the sentences
  near(align('Ten boxes. Then go.', [[' Ten', 0, 0.3], [' boxes.', 0.3, 0.8], [' Then', 0.8, 1.5], [' go.', 1.5, 1.9]], [[0, 0.75], [1.4, 1.9]]), { Ten: 0, 'boxes.': 0.3, Then: 1.4, 'go.': 1.5 });
  // "not" is put on the tail of the clause before the pause
  near(align('says 105, not 115.', [[' says', 0, 0.4], [' 105,', 0.4, 1], [' not', 1, 1.8], [' 115.', 1.8, 2.6]], [[0, 1.45], [1.7, 2.6]]), { '105,': 0.4, not: 1.7, '115.': 1.8 });
  // the same for a word that is a clause of its own: the voice after the pause can only be that word
  near(align('the total: storefront, 95.', [[' the', 0, 0.2], [' total,', 0.2, 0.6], [' store', 0.6, 1.1], [' front', 1.1, 1.3], [' 95.', 1.3, 1.8]], [[0, 1.5], [1.9, 2.4]]), { 'storefront,': 0.6, '95.': 1.9 });
  near(align('storefront, 95. Take', [[' store', 0, 0.5], [' front', 0.5, 0.7], [' 95.', 0.7, 1.2], [' Take', 2.1, 2.4]], [[0, 0.9], [1.3, 1.8], [2.1, 2.4]]), { 'storefront,': 0, '95.': 1.3, Take: 2.1 });
});

test('a word spoken before a pause is not moved past it', () => {
  // a one-word sentence that already starts with the voice
  near(align('Which plan? Subscription. New buyers', [[' Which', 0, 0.3], [' plan?', 0.3, 0.7], [' Subscription.', 1.1, 2.1], [' New', 2.1, 2.4], [' buyers', 2.4, 2.7]], [[0, 0.7], [1.1, 1.75], [2.1, 2.7]]), { 'Subscription.': 1.1, New: 2.1 });
  // a short clause run on from the one before it, then a pause
  near(align('delivered, paid. Now go', [[' delivered,', 0, 0.8], [' paid.', 0.8, 1.5], [' Now', 1.5, 1.8], [' go', 1.8, 2]], [[0, 1.2], [1.5, 2]]), { 'paid.': 0.8, Now: 1.5 });
});

test('with one transcript word for each script word, only a pause moves a cue', () => {
  const heard = [[' Then', 0, 0.3], [' Studio', 0.3, 0.7], [' Covella', 0.75, 1.2], [' has', 1.2, 1.4], [' the', 1.4, 1.5], [' same', 1.5, 1.8], [' too.', 1.9, 2.2], [' Go', 2.2, 2.9]];
  const text = 'Then Studio Kovella, has the same two. Go';
  const got = align(text, heard, [[0, 2.15], [2.7, 2.9]]);
  const want = Object.fromEntries(text.split(' ').map((w, k) => [w, heard[k][1]]));
  near(got, { ...want, Go: 2.7 }, 0.001);
});

test('a transcript with no word times stops with a reason', () => {
  assert.throws(() => align('Go now', [], [[0, 1]]), /no word times/);
});

test('a transcript word that is not in the script is found, and other spellings of the script are not', () => {
  const odd = (text, heard, say) => pyCall("[[r['heard'], r['script'], r['k']] for r in A.unscripted(d['text'], d['heard'], d['say'])]", { text, heard, say: say ?? null });
  assert.deepEqual(odd('Still 85 on the list.', 'Still 85% on the list.'), [['85%', '85', 1]], 'the % sign is a word');
  assert.deepEqual(odd('Still 85 on the list.', 'Still 85 percent on the list.'), [['percent', '', 1]]);
  assert.deepEqual(odd('and 2,600 SKU.', 'and 2 ,600 SKUs.'), [['SKUs', 'SKU', 2]]);
  assert.deepEqual(odd('So the total is close.', 'So the the total is close.').map((r) => r[0]), ['the'], 'a word said twice');
  assert.deepEqual(odd('It costs 85 to ship.', 'It costs $85 to ship.').map((r) => r[0]), ['$85']);

  assert.deepEqual(odd("At 2,000 orders, storefront? It's 35 percent: ten.", "At 2 ,000 orders store front. It's 35%, 10"), []);
  assert.deepEqual(odd('A check list for a follow-up at 85%.', 'a CheckList, for a follow up at 85 percent'), []);
  assert.deepEqual(odd('Ship forty-five hundred boxes, a hundred and ninety crates, twenty-one pallets.', 'Ship 4,500 boxes, 190 crates, 21 pallets.'), []);
  assert.deepEqual(odd('A thousand dollars.', '$1,000.'), []);
  assert.deepEqual(odd('Still 105.', 'Still one oh five.', 'Still one oh five.'), []);
  assert.deepEqual(odd('On a B1000 printer', 'On a B one thousand printer', 'On a B one thousand printer'), [], 'the respelling given to the voice counts as script');
});

// 0.8 s of tone that starts at once, and one with a 30 ms blip, a 120 ms gap, then the tone.
function takes(dir) {
  mkdirSync(dir, { recursive: true });
  const clean = join(dir, 'clean.wav'), blip = join(dir, 'blip.wav');
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=220:duration=0.8', '-af', 'volume=4', '-ar', '24000', '-ac', '1', clean);
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*220*t)*(lt(t,0.03)+gte(t,0.15))':d=0.95:s=24000", '-ac', '1', blip);
  return { clean, blip };
}

test('presound.py passes a clean take and flags a blip before the first word', (t) => {
  const { film } = tempFilm(t);
  const { clean, blip } = takes(join(film, 'build', 'vo'));
  const good = py('presound.py', [clean], film);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).presound, false);

  const bad = py('presound.py', ['build/vo/clean.wav', 'build/vo/blip.wav'], film);
  assert.equal(bad.status, 1, bad.stderr);
  const rows = bad.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => [r.file, r.presound]), [['clean.wav', false], ['blip.wav', true]]);
  assert.ok(rows[1].burst_ms <= 80 && rows[1].gap_ms >= 40, JSON.stringify(rows[1]));
});

test('trim, music pick, mix and audio check run offline from generated sound', (t) => {
  const { film } = tempFilm(t);
  const vo = join(film, 'build', 'vo'), music = join(film, 'build', 'music');
  mkdirSync(join(vo, 'words'), { recursive: true });
  mkdirSync(music, { recursive: true });
  // the older place for the config still works
  mkdirSync(join(film, 'tools'));
  renameSync(join(film, 'audio_cfg.json'), join(film, 'tools', 'audio_cfg.json'));

  // two "takes": 0.3 s of silence, 1 s of tone, 0.3 s of silence
  for (const id of ['l01', 'l02']) {
    ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*180*t)*between(t,0.3,1.3)':d=1.6:s=24000", '-ac', '1', join(vo, `${id}_t0.wav`));
  }
  assert.match(ok(node('trim_plain.mjs', [], film)).stdout, /trimmed 2 skipped 0/);
  const dur = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(vo, 'trim_l01_t0.wav')]);
  assert.ok(dur > 0.9 && dur < 1.2, `trimmed to ${dur} s`);
  assert.match(ok(node('trim_plain.mjs', [], film)).stdout, /trimmed 0 skipped 2/, 'a trim newer than its take is left alone');
  // VO_OUT points trim at another folder
  mkdirSync(join(film, 'build', 'audition', 'Kore'), { recursive: true });
  cpSync(join(vo, 'l01_t0.wav'), join(film, 'build', 'audition', 'Kore', 'l01_t0.wav'));
  ok(node('trim_plain.mjs', [], film, { VO_OUT: 'build/audition/Kore' }));
  assert.ok(existsSync(join(film, 'build', 'audition', 'Kore', 'trim_l01_t0.wav')));

  const script = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./copy/script.mjs'); console.log(JSON.stringify(m.LINES))"], { cwd: film }));
  const picks = {};
  for (const l of script) {
    picks[l.id] = { best: 0, takes: [`trim_${l.id}_t0.wav`] };
    const n = l.text.split(/\s+/).length;
    writeFileSync(join(vo, 'words', `${l.id}.json`), JSON.stringify({ words: l.text.split(/\s+/).map((w, i) => ({ word: w, start: (i * dur) / n, end: ((i + 1) * dur) / n })) }));
  }
  writeFileSync(join(vo, 'picks.json'), JSON.stringify(picks));

  // a 14 s click track at 116 bpm, starting on the beat
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.6*sin(2*PI*220*t)*exp(-25*mod(t,60/116))':d=14:s=44100", '-ac', '2', join(music, 'bed_a.wav'));
  const pm = node('pick_music.mjs', ['9', 'bed_a.wav'], film);
  assert.equal(pm.status, 0, pm.stderr);
  const pick = json(join(music, 'pick.json'));
  assert.equal(pick.file, join('build', 'music', 'bed_a.wav'));
  assert.ok(pick.beats.length > 10, 'beats.py ran from the kit');
  // a named take that fails a check (too short for 60 s) is still picked, with a warning
  const forced = node('pick_music.mjs', ['60', 'bed_a.wav'], film);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(forced.stderr, /warning: bed_a\.wav fails .*long/);
  assert.notEqual(node('pick_music.mjs', ['60'], film).status, 0, 'without a name, no take qualifies');
  ok(node('pick_music.mjs', ['9', 'bed_a.wav'], film));

  ok(py('build_audio.py', [], film));
  const tl = json(join(film, 'build', 'timeline.json'));
  const total = 1 + dur + 0.4 + dur + 5; // lead_in, line, gap, line, tail
  assert.ok(Math.abs(tl.total - total) < 0.01, `total ${tl.total}, expected ${total}`);
  assert.equal(tl.lines.l01.s, 1);
  assert.equal(tl.lines.l01.words.length, 8);
  assert.deepEqual(tl.scenes, [{ id: 'intro', s: 0, e: tl.total }]);
  assert.ok(tl.music.beats.length > 10);
  for (const f of ['audio/mix.wav', 'audio/mix.m4a', 'assets/cues.js', 'build/music/placement.json']) assert.ok(existsSync(join(film, f)), f);

  const ca = py('check_audio.py', [], film);
  const info = JSON.parse(ca.stdout.split('\n')[0]);
  assert.equal(info.segments, 1);
  assert.ok(info.lufs < -5 && info.lufs > -30, `loudness ${info.lufs}`);
  assert.ok([0, 1].includes(ca.status), ca.stderr); // synthetic sound need not pass the gate; it has to be measured

  ok(node('place.mjs', [], film));
  assert.match(readFileSync(join(film, 'index.html'), 'utf8'), new RegExp(`id="mix"[^>]*data-duration="${tl.total}"`));

  // The mix step matches words to the transcript itself: l02's take has a pause from 0.4 to 0.7 s, its transcript
  // splits a word and starts "which" in the pause.
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*180*t)*(lt(t,0.4)+gte(t,0.7))':d=1.2:s=24000", '-ac', '1', join(vo, 'trim_l02_t0.wav'));
  const heard = [['And', 0, 0.05], ['this', 0.05, 0.1], ['is', 0.1, 0.15], ['the', 0.15, 0.2], ['sec', 0.2, 0.3], ['ond,', 0.3, 0.4], ['which', 0.5, 0.8], ['really', 0.8, 0.9], ['ends', 0.9, 1], ['it.', 1, 1.2]];
  writeFileSync(join(vo, 'words', 'l02.json'), JSON.stringify({ words: heard.map(([word, start, end]) => ({ word, start, end })) }));
  ok(py('build_audio.py', [], film));
  const l02 = json(join(film, 'build', 'timeline.json')).lines.l02;
  assert.deepEqual(l02.words.map((w) => w.w), ['And', 'this', 'is', 'the', 'second,', 'which', 'ends', 'it.'], "the script's own words");
  const at = Object.fromEntries(l02.words.map((w) => [w.w, w.s - l02.s]));
  near(at, { And: 0, 'second,': 0.2, which: 0.7, ends: 0.9, 'it.': 1 });

  // and the check flags the word the script does not have, at its place in the film
  const url = JSON.stringify(new URL('../check.ts', import.meta.url).href);
  const chk = ok(spawnSync(process.execPath, ['--input-type=module', '-e', `const { check } = await import(${url}); await check(process.cwd(), { layout: false });`], { cwd: film, env: env({ PYTHON: PY }), encoding: 'utf8' }));
  assert.match(chk.stdout, /not in the script/);
  const flags = json(join(film, 'review', 'flags.json')).flags.filter((f) => f.code === 'vo_unscripted');
  assert.equal(flags.length, 1);
  assert.match(flags[0].text, /l02.*"really"/);
  assert.equal(flags[0].severity, 'warning');
  assert.ok(flags[0].s >= l02.s + 0.65 && flags[0].s <= l02.s + 0.95, `flag at ${flags[0].s}, line at ${l02.s}`);
});
