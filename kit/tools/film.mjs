// Where the film is. Every kit script works on one film folder: FILM_ROOT if set, else the current
// directory. Nothing here depends on where the kit itself lives.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FILM = path.resolve(process.env.FILM_ROOT || process.cwd());
export const KIT = path.dirname(fileURLToPath(import.meta.url));

// A path inside the film folder. Absolute paths pass through, so command-line arguments work either way.
export const film = (...p) => path.resolve(FILM, ...p);

// The first of these film-relative paths that exists (config moved from tools/ to the film root).
export function firstExisting(...rels) {
  const hit = rels.map((r) => film(r)).find((p) => fs.existsSync(p));
  if (!hit) throw new Error(`none of ${rels.join(', ')} found in ${FILM}`);
  return hit;
}

// The film's copy/script.mjs (LINES, CHAPTERS and any optional exports).
export const loadScript = () => import(pathToFileURL(film('copy', 'script.mjs')).href);

export const audioCfg = () => JSON.parse(fs.readFileSync(firstExisting('audio_cfg.json', 'tools/audio_cfg.json'), 'utf8'));

export function loadCues() {
  const src = fs.readFileSync(film('assets', 'cues.js'), 'utf8');
  return JSON.parse(src.slice(src.indexOf('=') + 1).trim().replace(/;$/, ''));
}

// The nearest file of this name in `from` or any folder above it, or null.
export function findUp(name, from = FILM) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
    if (dir === path.dirname(dir)) return null;
  }
}

// True when the module was started as the command (not imported). Pass import.meta.url.
export function isMain(url) {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(fileURLToPath(url)) === fs.realpathSync(process.argv[1]); } catch { return false; }
}
