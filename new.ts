// Start a new film: copy the kit's template to <name>/film, write the review state the cutroom
// reads, and give it placeholder timing so it plays before any audio exists.
//
//   cutroom new <name>                 (in the current folder)
//   cutroom new <group>/<name>         (inside a series folder, up to two folders deep)
//   cutroom new <name> --in <folder>   (somewhere else)
//
// A house kit: if the folder the films live in (or a group folder above the new film) has `_kit/film/`,
// its files are laid over the template, so every film there starts with the same look. `_kit/kit.json`
// may name the voice. `cutroom keep <film>` writes both from a finished film.
//
// The name is the film's folder name (lower-case letters, digits and dashes). Nothing is
// overwritten: if <name>/film already exists this stops.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const KIT = join(HERE, 'kit');

export const FIRST_STATE = { stage: 'board', style: null, voice: 'Charon', music: null, script_hash: null };

// The nearest `_kit` folder for a film project: beside it, or in a group folder above it, up to `root`.
export function houseKit(project: string, root: string): string | null {
  for (let dir = dirname(resolve(project)), top = resolve(root); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '_kit'))) return join(dir, '_kit');
    if (dir === top || dir === dirname(dir) || !dir.startsWith(top)) return null;
  }
}

// Creates <root>/<slug>/film (or <root>/<group>/[<series>/]<slug>/film) and returns its path. `root` is the
// folder the command was run in unless another is given.
export function newFilm(slug: string, root: string = process.cwd()): string {
  const parts = (slug ?? '').split('/');
  if (parts.length > 3 || !parts.every((p) => /^[a-z0-9][a-z0-9-]*$/.test(p))) {
    throw new Error(`"${slug}" is not a usable name: use lower-case letters, digits and dashes, with at most two group folders in front (group/series/name)`);
  }
  const name = parts[parts.length - 1];
  const film = join(root, ...parts, 'film');
  if (existsSync(film)) throw new Error(`${film} already exists; nothing was changed`);
  mkdirSync(join(root, ...parts), { recursive: true });
  cpSync(join(KIT, 'template'), film, { recursive: true });
  // the house kit, when there is one: its film files over the template, its voice as the starting voice
  const kit = houseKit(join(root, ...parts), root);
  const house = kit && existsSync(join(kit, 'film'));
  if (house) cpSync(join(kit, 'film'), film, { recursive: true });
  let voice = FIRST_STATE.voice;
  try { voice = JSON.parse(readFileSync(join(kit ?? '', 'kit.json'), 'utf8')).voice || voice; } catch { /* no kit.json */ }
  writeFileSync(join(film, 'meta.json'), JSON.stringify({ id: name, name }, null, 2) + '\n');
  mkdirSync(join(film, 'review'), { recursive: true });
  writeFileSync(join(film, 'review', 'state.json'), JSON.stringify({ ...FIRST_STATE, voice }, null, 2) + '\n');
  // placeholder timing from the stub script (assets/cues.js, build/timeline.json), then fit index.html to it;
  // with a house kit, its shared css goes into the scenes too
  for (const tool of ['nominal.mjs', 'place.mjs', ...(house ? ['inline_css.mjs'] : [])]) {
    execFileSync(process.execPath, [join(KIT, 'tools', tool)], { cwd: film, env: { ...process.env, FILM_ROOT: film }, stdio: 'pipe' });
  }
  return film;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--in');
  const root = i >= 0 ? resolve(args.splice(i, 2)[1] ?? '.') : process.cwd();
  const slug = args[0];
  if (!slug) {
    console.error('usage: cutroom new <name> | <group>/[<series>/]<name>  [--in <folder>]');
    process.exit(2);
  }
  try {
    const film = newFilm(slug, root);
    console.log(`created ${film}`);
    const kit = houseKit(dirname(film), root);
    if (kit) console.log(`house kit: ${kit} (its look${existsSync(join(kit, 'STYLE.md')) ? '; read STYLE.md there before designing scenes' : ''})`);
    console.log(`next: cutroom ${film}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
