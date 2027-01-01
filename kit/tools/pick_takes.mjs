// For each VO line, ask an audio model to pick the best trimmed take (JSON). Costs money (one LLM call per line).
// Writes build/vo/picks.json as {[id]: {best, scores, issues, takes}}; an issue of "OK" means the
// take has every word, pronounced right, with no glitch.
// usage (cwd = the film folder): node <kit>/tools/pick_takes.mjs [onlyId...]
// The film's copy/script.mjs may export CASTING = { context, pronunciation } to describe the video and
// name the words the judge should listen for.
import fs from 'node:fs';
import path from 'node:path';
import { chat } from './or.mjs';
import { film, loadScript } from './film.mjs';
import { STYLE } from './vo.mjs';

const script = await loadScript();
const casting = script.CASTING ?? {};
const dir = film('build', 'vo') + path.sep;
const only = process.argv.slice(2);
const results = only.length && fs.existsSync(dir + 'picks.json') ? JSON.parse(fs.readFileSync(dir + 'picks.json', 'utf8')) : {};
const lines = script.LINES.filter((l) => !only.length || only.includes(l.id));

async function pick({ id, text }) {
  const takes = fs.readdirSync(dir).filter((f) => f.startsWith(`trim_${id}_t`)).sort();
  if (!takes.length) { console.error(id, 'no trimmed takes'); return; }
  const content = [{ type: 'text', text:
    `Voice-over casting for ${casting.context ?? 'a short, friendly social video'}. Script line: "${text}". ` +
    `Desired read: ${script.STYLE ?? STYLE} ` +
    `Listen to each take. Check: every word of the script present, none dropped, added or repeated; ` +
    (casting.pronunciation ? `pronunciation: ${casting.pronunciation}; ` : 'every product and brand name said clearly and correctly; ') +
    `no glitches, artifacts, garble, clipped starts or ends; natural prosody and pacing that fit the desired read. ` +
    `Reply ONLY with JSON: {"best": <index of the best take>, "scores": [<1-10 per take>], "issues": ["<per take: exactly \\"OK\\" when every word is present and correctly pronounced with no glitch, otherwise a short note naming the problem word or glitch; a read-style remark alone does not make a take not OK>"]}` }];
  takes.forEach((f, i) => {
    content.push({ type: 'text', text: `Take ${i}:` });
    content.push({ type: 'input_audio', input_audio: { data: fs.readFileSync(dir + f).toString('base64'), format: 'wav' } });
  });
  const r = await chat({ model: 'google/gemini-3.1-pro-preview', messages: [{ role: 'user', content }], response_format: { type: 'json_object' } });
  const raw = r.choices[0].message.content;
  try { results[id] = { ...JSON.parse(raw.replace(/^```json|```$/g, '').trim()), takes }; }
  catch { results[id] = { raw, takes }; }
  console.log(id, JSON.stringify(results[id]));
}

const pool = 6; let i = 0;
await Promise.all(Array.from({ length: pool }, async () => {
  while (i < lines.length) { const l = lines[i++]; try { await pick(l); } catch (e) { console.error(l.id, e.message.slice(0, 300)); } }
}));
fs.writeFileSync(dir + 'picks.json', JSON.stringify(results, null, 2));
