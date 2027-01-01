// Nominal cue timing from the script alone (0.4 s per word), so scenes can be built before audio.
// The real assets/cues.js, written by build_audio.py, has the same shape.
// usage (cwd = the film folder): node <kit>/tools/nominal.mjs   (writes assets/cues.js and build/timeline.json)
import fs from 'node:fs';
import { film, loadScript, isMain } from './film.mjs';

const r3 = (x) => Math.round(x * 1000) / 1000;

export function nominalCues(lines, chapters, { perWord = 0.4, gap = 0.35, chapterGap = 0.9, leadIn = 1.0, tail = 4.0 } = {}) {
  const firsts = new Set(chapters.map((c) => c.firstLine));
  const out = { lines: {}, scenes: [], total: 0 };
  let t = leadIn;
  lines.forEach((l, i) => {
    if (i) t += firsts.has(l.id) ? chapterGap : gap;
    const ws = l.text.split(/\s+/);
    const words = ws.map((w, k) => ({ w, s: r3(t + k * perWord), e: r3(t + (k + 1) * perWord) }));
    out.lines[l.id] = { s: r3(t), e: r3(t + ws.length * perWord), words };
    t += ws.length * perWord;
  });
  out.total = r3(t + tail);
  out.scenes = scenesFrom(out.lines, chapters, out.total);
  return out;
}

// A scene starts a little before its first line and ends where the next begins.
export function scenesFrom(lines, chapters, total, lead = 0.6) {
  const starts = chapters.map((c, i) => (i === 0 ? 0 : r3(Math.max(0, lines[c.firstLine].s - lead))));
  return chapters.map((c, i) => ({ id: c.id, s: starts[i], e: i + 1 < chapters.length ? starts[i + 1] : total }));
}

if (isMain(import.meta.url)) {
  const { LINES, CHAPTERS } = await loadScript();
  // no music yet: the same keys build_audio.py writes, empty
  const cues = { ...nominalCues(LINES, CHAPTERS), music: { bpm: null, beats: [] } };
  fs.mkdirSync(film('assets'), { recursive: true });
  fs.mkdirSync(film('build'), { recursive: true });
  fs.writeFileSync(film('assets', 'cues.js'), `window.CUES=${JSON.stringify(cues)};\n`);
  fs.writeFileSync(film('build', 'timeline.json'), JSON.stringify(cues, null, 1));
  console.log('nominal cues: total', cues.total, 's,', cues.scenes.length, 'scenes');
}
