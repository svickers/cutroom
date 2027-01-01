// Transcribe audio via OpenRouter; prints JSON (with word timestamps when supported). Costs money.
// usage (cwd = the film folder): node <kit>/tools/stt.mjs file [model]   (file is relative to the film)
import fs from 'node:fs';
import path from 'node:path';
import { BASE, headers } from './or.mjs';
import { film } from './film.mjs';

const [arg, model = 'openai/whisper-large-v3'] = process.argv.slice(2);
if (!arg) { console.error('usage: node stt.mjs file [model]'); process.exit(2); }
const file = film(arg);
const h = headers(); delete h['Content-Type'];
const fd = new FormData();
fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file));
fd.append('model', model);
fd.append('response_format', 'verbose_json');
fd.append('timestamp_granularities[]', 'word');
fd.append('timestamp_granularities[]', 'segment');
let r = await fetch(`${BASE}/audio/transcriptions`, { method: 'POST', headers: h, body: fd });
let t = await r.text();
if (!r.ok) {
  // fallback: JSON body with base64 audio
  const body = { model, input_audio: { data: fs.readFileSync(file).toString('base64'), format: path.extname(file).slice(1) },
    response_format: 'verbose_json', timestamp_granularities: ['word', 'segment'] };
  r = await fetch(`${BASE}/audio/transcriptions`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  t = await r.text();
  if (!r.ok) { console.error(r.status, t.slice(0, 1000)); process.exit(1); }
}
console.log(t);
