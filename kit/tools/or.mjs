// OpenRouter helper: finds the key without printing it and tracks spend. The key is read on first
// use, so importing costs nothing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILM, KIT, findUp } from './film.mjs';

// Where the key may be kept, nearest first: a .env at or above the film (a project's own key), this
// machine's ~/.cutroom/env (written by `cutroom setup`), then a .env at or above the kit.
const HOME_ENV = path.join(process.env.CUTROOM_HOME || path.join(os.homedir(), '.cutroom'), 'env');
export const envFiles = () => [findUp('.env', FILM), fs.existsSync(HOME_ENV) ? HOME_ENV : null, findUp('.env', KIT)].filter(Boolean);
export const findEnv = () => envFiles()[0] ?? null;

function keyIn(file) {
  let k = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*["']?([^"'\s]+)/);
    if (m && (/OPENROUTER/i.test(m[1]) || m[2].startsWith('sk-or'))) k = m[2];
  }
  return k;
}
// True when a key can be found; never returns or prints it.
export const hasKey = () => !!process.env.OPENROUTER_API_KEY || envFiles().some((f) => keyIn(f));
// Where the key in use comes from (a file path, or 'environment'), or null. Never the key itself.
export const keySource = () => (process.env.OPENROUTER_API_KEY ? 'environment' : envFiles().find((f) => keyIn(f)) ?? null);

let KEY = null;
function key() {
  if (KEY) return KEY;
  KEY = process.env.OPENROUTER_API_KEY || envFiles().map(keyIn).find(Boolean) || null;
  if (!KEY) throw new Error(`No OpenRouter key found. Add a line OPENROUTER_API_KEY=... to ${HOME_ENV} (or run "cutroom setup" in a terminal).`);
  return KEY;
}

export const BASE = 'https://openrouter.ai/api/v1';
export const headers = () => ({
  Authorization: `Bearer ${key()}`,
  'Content-Type': 'application/json',
  'X-Title': 'cutroom',
});

export async function credits() {
  const r = await fetch(`${BASE}/credits`, { headers: headers() });
  const j = await r.json();
  return j.data;
}

export async function keyInfo() {
  const r = await fetch(`${BASE}/key`, { headers: headers() });
  return (await r.json()).data;
}

export async function speech(body, outFile) {
  const r = await fetch(`${BASE}/audio/speech`, {
    method: 'POST', headers: headers(), body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`speech ${r.status}: ${await r.text()}`);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(outFile, buf);
  return { bytes: buf.length, type: r.headers.get('content-type'), gen: r.headers.get('x-generation-id') };
}

export async function chat(body) {
  const r = await fetch(`${BASE}/chat/completions`, {
    method: 'POST', headers: headers(), body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`chat ${r.status}: ${t.slice(0, 2000)}`);
  return JSON.parse(t);
}
