// Keep a film's look as the house kit, so the next film started beside it begins with the same look.
//
//   cutroom keep <film> [--to <folder>]
//
// Copies the film's shared css, fonts and music prompt to <folder>/_kit/film/ and its voice to
// <folder>/_kit/kit.json. The folder is the nearest one above the film that already has a _kit, else
// the folder the film project sits in. Nothing else in _kit is touched (STYLE.md, a series' own files).
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { houseKit } from './new.ts';
import { resolveFilm } from './server.ts';

const KEPT = ['compositions/_shared.css', 'assets/fonts', 'music_prompts'];

export function keepLook(film: string, to?: string): { kit: string; kept: string[] } {
  if (!existsSync(join(film, 'copy', 'script.mjs'))) throw new Error(`${film} is not a film folder (no copy/script.mjs)`);
  const project = dirname(resolve(film));
  const kit = to ? join(resolve(to), '_kit') : houseKit(project, '/') ?? join(dirname(project), '_kit');
  const kept: string[] = [];
  for (const rel of KEPT) {
    if (!existsSync(join(film, rel))) continue;
    mkdirSync(dirname(join(kit, 'film', rel)), { recursive: true });
    cpSync(join(film, rel), join(kit, 'film', rel), { recursive: true });
    kept.push(rel);
  }
  let state: { voice?: string; style?: string } = {};
  try { state = JSON.parse(readFileSync(join(film, 'review', 'state.json'), 'utf8')); } catch { /* no state */ }
  let cfg: Record<string, unknown> = {};
  try { cfg = JSON.parse(readFileSync(join(kit, 'kit.json'), 'utf8')); } catch { /* new */ }
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, 'kit.json'), JSON.stringify({ ...cfg, voice: state.voice ?? cfg.voice ?? 'Charon', from: project }, null, 2) + '\n');
  return { kit, kept };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--to');
  const to = i >= 0 ? args.splice(i, 2)[1] : undefined;
  if (!args[0]) { console.error('usage: cutroom keep <film> [--to <folder>]'); process.exit(2); }
  try {
    const { kit, kept } = keepLook(resolveFilm(args[0]), to);
    console.log(`kept in ${kit}: ${kept.join(', ') || 'nothing'}; voice in kit.json`);
    console.log(`next: describe the look in ${join(kit, 'STYLE.md')} (type, colour, layout, motion, end card), and standing rules in ${join(dirname(kit), 'RULES.md')}`);
  } catch (e) { console.error((e as Error).message); process.exit(1); }
}
