// Captions from the script's own words, timed by the voice (assets/cues.js). Lines <= 42 chars, 2 per cue.
// usage (cwd = the film folder): node <kit>/tools/srt.mjs > ../dist/captions.srt
import { loadCues, loadScript, isMain } from './film.mjs';

export { loadCues };
const MAX = 42;

const ts = (t) => {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

// Split one script line into cues of up to two 42-char lines; each cue is timed from the voice words
// it covers (script words map onto spoken words by proportion, since Whisper splits some differently).
const fold = (rows) => { const ws = rows.join(' ').split(' '), r = [[]]; for (const w of ws) { const c = r.at(-1); if ([...c, w].join(' ').length > MAX && c.length) r.push([w]); else c.push(w); } return r.map((x) => x.join(' ')); };

export function buildCues(lines, cues) {
  const out = [];
  for (const { id, text, caption } of lines) {
    const L = cues.lines[id], words = (caption ?? text).split(/\s+/);
    const chunks = []; let cur = [];
    const fits = (ws) => { const rows = [[]]; for (const w of ws) { const r = rows.at(-1); if ([...r, w].join(' ').length > MAX && r.length) rows.push([w]); else r.push(w); } return rows.length <= 2 ? rows : null; };
    for (const w of words) { if (fits([...cur, w])) cur.push(w); else { chunks.push(cur); cur = [w]; } }
    if (cur.length) chunks.push(cur);
    let k = 0;
    for (const c of chunks) {
      const a = Math.floor((k / words.length) * L.words.length), b = Math.max(a, Math.ceil(((k + c.length) / words.length) * L.words.length) - 1);
      out.push({ s: L.words[a].s, e: L.words[Math.min(b, L.words.length - 1)].e, rows: fits(c).map((r) => r.join(' ')) });
      k += c.length;
    }
  }
  for (let i = 0; i + 1 < out.length; i++) out[i].e = Math.min(out[i].e, out[i + 1].s - 0.01);
  // A cue under 1 s can't be read: hold it to 1 s when there is room, else fold it into the cue before.
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1]?.s ?? Infinity;
    if (out[i].e - out[i].s < 1) out[i].e = Math.min(out[i].s + 1, next - 0.01);
    if (out[i].e - out[i].s < 1 && i > 0) { out[i - 1].rows = fold([...out[i - 1].rows, ...out[i].rows]); out[i - 1].e = out[i].e; out.splice(i--, 1); }
  }
  return out;
}

if (isMain(import.meta.url)) {
  const { LINES } = await loadScript();
  const cues = buildCues(LINES, loadCues());
  process.stdout.write(cues.map((c, i) => `${i + 1}\n${ts(c.s)} --> ${ts(c.e)}\n${c.rows.join('\n')}\n`).join('\n'));
}
