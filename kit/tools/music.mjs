// Generate one music take with Lyria 3 via OpenRouter (streamed audio chunks).
// Costs money. The take is kept whole: never edit or splice it.
// usage (cwd = the film folder): node <kit>/tools/music.mjs <chapter> <outBase> [model]
//   reads music_prompts/<chapter>.txt (or the older tools/music_prompts/), writes <outBase>.<mp3|wav>
//   and <outBase>.txt; outBase is relative to the film, e.g. build/music/bed_a
import fs from 'node:fs';
import path from 'node:path';
import { BASE, headers, keyInfo } from './or.mjs';
import { film, firstExisting } from './film.mjs';

const chapter = process.argv[2];
if (!chapter || !process.argv[3]) { console.error('usage: node music.mjs <chapter> <outBase> [model]'); process.exit(2); }
const outBase = film(process.argv[3]);
const model = process.argv[4] || 'google/lyria-3-pro-preview';
const PROMPT = fs.readFileSync(firstExisting(`music_prompts/${chapter}.txt`, `tools/music_prompts/${chapter}.txt`), 'utf8');

const r = await fetch(`${BASE}/chat/completions`, {
  method: 'POST', headers: headers(),
  body: JSON.stringify({
    model, stream: true, modalities: ['text', 'audio'],
    audio: { format: 'wav' },
    messages: [{ role: 'user', content: PROMPT }],
  }),
});
if (!r.ok) { console.error(r.status, await r.text()); process.exit(1); }

const chunks = []; let text = ''; let fmt = null; let buf = ''; let usage = null;
const dec = new TextDecoder();
for await (const part of r.body) {
  buf += dec.decode(part, { stream: true });
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') continue;
    let j; try { j = JSON.parse(payload); } catch { continue; }
    if (j.usage) usage = j.usage;
    const d = j.choices?.[0]?.delta;
    if (!d) continue;
    if (d.content) text += d.content;
    if (d.audio?.data) chunks.push(d.audio.data);
    if (d.audio?.format) fmt = d.audio.format;
    if (d.audio?.transcript) text += d.audio.transcript;
  }
}
const audio = Buffer.concat(chunks.map((c) => Buffer.from(c, 'base64')));
if (!audio.length) { console.error('no audio returned', { chapter, usage, text: text.slice(0, 500) }); process.exit(1); }
const magic = audio.slice(0, 4).toString('latin1');
const ext = magic === 'RIFF' ? 'wav' : magic.startsWith('ID3') || audio[0] === 0xff ? 'mp3' : (fmt || 'bin');
fs.mkdirSync(path.dirname(outBase), { recursive: true });
fs.writeFileSync(`${outBase}.${ext}`, audio);
fs.writeFileSync(`${outBase}.txt`, text);
console.log({ chapter, out: `${outBase}.${ext}`, bytes: audio.length, ext, fmt, chunks: chunks.length, usage });
console.log('text:', text.slice(0, 1500));
console.log('usage total', (await keyInfo()).usage);
