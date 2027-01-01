// Checker output turned into timeline flags, and the dismissals that survive a re-check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flagKey, fromAudioCheck, fromHfCheck, fromPresound, fromTranscript, overruns, readFlags, saveFlags, setDismissed } from '../lib/flags.ts';

const film = {
  duration: 62.164,
  scenes: [{ id: 'hook', s: 0, e: 9.282 }, { id: 'reveal', s: 9.282, e: 24.922 }, { id: 'close', s: 24.922, e: 62.164 }],
  lines: [{ id: 'l01', s: 1, e: 3.1, text: '', words: [] }, { id: 'l04', s: 8.4, e: 10.2, text: '', words: [] }, { id: 'l14', s: 55, e: 57.1, text: '', words: [] }],
};
const report = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'hfcheck.json'), 'utf8'));

test('a real hyperframes report becomes flags with times, severity and where to look', () => {
  const flags = fromHfCheck(report, film);
  const total = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'].reduce((n, k) => n + report[k].findings.length, 0);
  assert.equal(flags.length, total);
  const overflow = flags.find((f) => f.code === 'container_overflow')!;
  assert.equal(overflow.severity, 'info');
  assert.equal(overflow.kind, 'looks');
  assert.equal(overflow.s, 10.361);
  assert.ok(overflow.e >= overflow.s + 0.5);
  assert.equal(overflow.file, 'compositions/reveal.html');
  assert.equal(overflow.selector, '#rv-input > span:nth-of-type(2)');
  for (const f of flags) { assert.ok(f.e > f.s, f.code); assert.ok(f.e <= film.duration + 1e-9, f.code); assert.ok(f.text, f.code); }
});

test('a finding with no time sits at the start and still gets a range', () => {
  const [flag] = fromHfCheck({ lint: { findings: [{ code: 'audio_src_not_found', severity: 'error', message: 'missing', sourceFile: 'index.html' }] } }, film);
  assert.deepEqual([flag.s, flag.e, flag.severity], [0, 1, 'error']);
});

test('a pre-sound is flagged only on the take that is in the cut, at its line', () => {
  const rows = [{ file: 'trim_l04_t1.wav', presound: true, burst_ms: 30, gap_ms: 90 }, { file: 'trim_l01_t0.wav', presound: false }, { file: 'trim_l14_t2.wav', presound: true, burst_ms: 20, gap_ms: 60 }];
  const picked: Record<string, string> = { 'trim_l04_t1.wav': 'l04', 'trim_l01_t0.wav': 'l01' };
  const flags = fromPresound(rows, film, (f) => picked[f] ?? null);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].code, 'vo_presound');
  assert.equal(flags[0].kind, 'sound');
  assert.ok(flags[0].s < 8.4 && flags[0].e > 8.4);
});

test('a transcript word that is not in the script is flagged at its word, and stays dismissed when the timing moves', () => {
  const words = [{ w: 'Still', s: 8.4, e: 8.8 }, { w: '85.', s: 8.8, e: 9.6 }];
  const cut = (by: number) => ({ ...film, lines: [{ id: 'l04', s: 8.4 + by, e: 10.2 + by, text: 'Still 85.', words: words.map((w) => ({ ...w, s: w.s + by, e: w.e + by })) }] });
  const rows = [{ id: 'l04', k: 1, heard: '85%', script: '85.' }, { id: 'l99', k: 0, heard: 'gone', script: '' }];
  const [flag, ...rest] = fromTranscript(rows, cut(0));
  assert.deepEqual(rest, [], 'a line that is not in the cut is left out');
  assert.deepEqual([flag.code, flag.severity, flag.kind, flag.s], ['vo_unscripted', 'warning', 'sound', 8.8]);
  assert.match(flag.text, /l04.*"85%".*"85\."/);
  assert.equal(fromTranscript(rows, cut(7))[0].key, flag.key);
  assert.match(fromTranscript([{ id: 'l04', k: 1, heard: 'percent', script: '' }], cut(0))[0].text, /"percent", which is not in the script/);
});

test('mix problems are read from check_audio output', () => {
  const out = '{"lufs": -17.2, "true_peak": -0.4, "segments": 2, "quiet_head_s": 0.9}\n✖ loudness -17.2 LUFS outside -15..-13\n✖ true peak -0.4 dBTP above -1\n✖ music spliced: 2 source segments\n✖ 0.90s of near-silence in the first 1.5s (pickup intro?)\n4 problem(s)\n';
  const flags = fromAudioCheck(out, film);
  assert.deepEqual(flags.map((f) => f.code), ['mix_loudness', 'mix_peak', 'music_spliced', 'quiet_start']);
  assert.equal(flags[3].e, 1.5);
  assert.deepEqual(fromAudioCheck('{"lufs": -14}\naudio ok\n', film), []);
});

test('a voice line that runs past its scene is flagged at the cut', () => {
  const flags = overruns(film);
  assert.deepEqual(flags.map((f) => f.key), [flagKey('vo_overrun', 'l04', 0)]);
  assert.ok(flags[0].s < 9.282 && flags[0].e > 9.282);
});

test('dismissals survive a re-check, and duplicates collapse', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutroom-flags-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const flags = overruns(film);
  saveFlags(dir, [...flags, ...flags], ['layout']);
  assert.equal(readFlags(dir).flags.length, 1);
  assert.deepEqual(readFlags(dir).failed, ['layout']);
  setDismissed(dir, flags[0].key, true);
  saveFlags(dir, flags);
  assert.ok(readFlags(dir).dismissed[flags[0].key]);
  assert.deepEqual(readFlags(dir).failed, []);
  setDismissed(dir, flags[0].key, false);
  assert.deepEqual(readFlags(dir).dismissed, {});
});
