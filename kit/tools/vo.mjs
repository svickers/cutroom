// Generate VO takes with Gemini TTS via OpenRouter into build/vo/<id>_t<k>.wav. Each take is the line
// alone (no lead word: the standing rule). LEAD=1 brings back the old `${lead} ${text}` read for lines
// that carry a `lead`, which then need the lead word cut by hand.
// usage (cwd = the film folder): node <kit>/tools/vo.mjs [takes] [onlyId...] [--voice <name>] [--out <dir>] [--dry-run]
//   --voice    the TTS voice (or env VOICE); default Charon
//   --out      where the takes go, relative to the film (or env VO_OUT); default build/vo. Use a folder
//              per voice when auditioning one line across voices, e.g. build/audition/Kore.
//   env VO_FROM  first take index (default 0): VO_FROM=3 with 2 takes writes _t3 and _t4, so "more takes"
//              never overwrites the ones already there
//   --dry-run  print what would be recorded as JSON and stop; nothing is sent and nothing is spent
// The film's copy/script.mjs may export STYLE (the read, in place of the one below) and PRONOUNCE
// ([{match, hint}]: `hint` is sent with every line that the pattern `match` is found in).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { film, loadScript, isMain } from './film.mjs';
import { speech, keyInfo } from './or.mjs';

export const STYLE = 'Warm, confident product host. Upbeat and friendly, clear and unhurried, smiling. Professional, never hype.';
export const DEFAULT_VOICE = 'Charon';
const MODEL = process.env.TTS_MODEL || 'google/gemini-3.8-flash-tts';

// The style note sent with one line: the read, plus every pronunciation hint whose pattern is in the line.
export function styleFor(spoken, script = {}) {
  const hints = (script.PRONOUNCE ?? []).filter((p) => new RegExp(p.match).test(spoken));
  return (script.STYLE ?? STYLE) + hints.map((p) => ` ${p.hint.trim()}`).join('');
}

// Splits the arguments into flags and the positional [takes] [onlyId...].
export function parseArgs(argv) {
  const o = { voice: process.env.VOICE || DEFAULT_VOICE, out: process.env.VO_OUT || path.join('build', 'vo'), dry: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    if (flag === '--voice') o.voice = inline ?? argv[++i];
    else if (flag === '--out') o.out = inline ?? argv[++i];
    else if (flag === '--dry-run') o.dry = true;
    else o.rest.push(argv[i]);
  }
  if (!o.voice || !o.out) throw new Error('--voice and --out each need a value');
  const from = +(process.env.VO_FROM || 0);
  if (!Number.isInteger(from) || from < 0) throw new Error('VO_FROM must be a whole number, 0 or more');
  return { ...o, from, takes: +(o.rest[0] || 3), only: o.rest.slice(1) };
}

if (isMain(import.meta.url)) {
  const { voice, out: outRel, dry, from, takes, only } = parseArgs(process.argv.slice(2));
  const script = await loadScript();
  const out = film(outRel);
  const plan = [];
  for (const { id, lead, text, say } of script.LINES) {
    if (only.length && !only.includes(id)) continue;
    const spoken = say ?? text;
    const input = process.env.LEAD && lead ? `${lead} ${spoken}` : spoken;
    for (let k = from; k < from + takes; k++) plan.push({ id, take: k, voice, model: MODEL, input, style: styleFor(spoken, script), base: path.join(out, `${id}_t${k}`) });
  }
  if (dry) { console.log(JSON.stringify(plan, null, 1)); process.exit(0); }
  fs.mkdirSync(out, { recursive: true });
  const before = (await keyInfo()).usage;
  const jobs = plan.map(({ id, take, input, style, base }) => async () => {
    await speech({
      model: MODEL, input, voice, response_format: 'pcm',
      provider: { options: { 'google-ai-studio': { speech_metadata: { style } } } },
    }, `${base}.pcm`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', `${base}.pcm`, `${base}.wav`]);
    fs.unlinkSync(`${base}.pcm`);
    console.log(id, take, execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${base}.wav`]).toString().trim());
  });
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < jobs.length) { const j = jobs[i++]; try { await j(); } catch (e) { console.error(e.message.slice(0, 300)); } }
  }));
  console.log('spent this run $', ((await keyInfo()).usage - before).toFixed(4));
}
