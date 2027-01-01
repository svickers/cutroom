// The one command in front of everything: cutroom <action> ...
//
//   cutroom <film>                      open the review page for a film (also: cutroom open <film>)
//   cutroom list | stop [film]          what is running; stop one or all
//   cutroom films                       film projects under the current folder
//   cutroom new <name> [--in <folder>]  scaffold a film (from the folder's _kit when it has one)
//   cutroom keep <film> [--to <folder>] keep a film's look as the folder's _kit
//   cutroom check <film>                run the checks, write review/flags.json
//   cutroom frame <film> <sec> <out>    save a still of the film from the running page
//   cutroom draft|record|takes|audition|music|rebuild <film> ...   voice, music and mix steps
//   cutroom kit <script> [args]         run one pipeline script on the film in the current folder
//   cutroom setup | doctor              install what this machine needs; report what is missing
//   cutroom where                       where cutroom is installed
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HOME, KIT, ROOT, python } from './lib/tools.ts';

const STEPS = ['rebuild', 'takes', 'audition', 'record', 'draft', 'music'];
const [action, ...rest] = process.argv.slice(2);

// Hands the rest of the command line to one of the scripts here, in this process.
async function run(file: string, args: string[]) {
  const full = path.join(ROOT, file);
  process.argv = [process.argv[0], full, ...args];
  await import(full);
}

// What this machine has. Never prints the key, only whether one was found.
async function doctor(): Promise<boolean> {
  const ver = (cmd: string, args: string[]) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 ? (r.stdout || r.stderr).split('\n')[0].trim() : null; };
  const py = python();
  const mods = spawnSync(py, ['-c', 'import numpy, scipy, librosa, soundfile'], { encoding: 'utf8' });
  const { hasKey, keySource } = await import(path.join(KIT, 'or.mjs'));
  const src = keySource(), homeEnv = path.join(HOME, 'env');
  const keyNote = !src ? `none; add OPENROUTER_API_KEY=... to ${homeEnv}` : src === homeEnv ? `found in ${homeEnv}` : src === 'environment' ? 'found in the environment' : `found in ${src}, which only covers films under that folder; none in ${homeEnv}`;
  const rows: [string, boolean, string][] = [
    ['Node 24 or newer', Number(process.versions.node.split('.')[0]) >= 24, `v${process.versions.node}`],
    ['ffmpeg', !!ver('ffmpeg', ['-version']), ver('ffmpeg', ['-version'])?.slice(0, 40) ?? 'not found'],
    ['Python audio environment', mods.status === 0, mods.status === 0 ? py : `${py}: numpy, scipy, librosa or soundfile missing`],
    ['OpenRouter key (voice, music, word timings)', hasKey(), keyNote],
  ];
  for (const [what, ok, detail] of rows) console.log(`${ok ? '✓' : '✖'} ${what}: ${detail}`);
  const ok = rows.every((r) => r[1]);
  console.log(ok ? 'Ready.' : 'Run "cutroom setup" to fix what is missing. The key is only needed for paid audio steps.');
  return ok;
}

if (!action || action === 'help' || action === '--help' || action === '-h') {
  console.log(fs.readFileSync(import.meta.filename, 'utf8').split('\n').slice(2, 14).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  if (!action) await run('server.ts', []); // prints the films here
} else if (action === 'where') console.log(ROOT);
else if (action === 'films') {
  const { films } = await import('./server.ts');
  console.log(films(process.cwd()).join('\n') || '(no films under this folder)');
} else if (action === 'new') await run('new.ts', rest);
else if (action === 'keep') await run('keep.ts', rest);
else if (action === 'check') await run('check.ts', rest);
else if (STEPS.includes(action)) await run('steps.ts', [action, ...rest]);
else if (action === 'steps') await run('steps.ts', rest);
else if (action === 'doctor') process.exit((await doctor()) ? 0 : 1);
else if (action === 'setup') {
  const r = spawnSync('bash', [path.join(ROOT, 'setup.sh'), ...rest], { stdio: 'inherit', env: { ...process.env, CUTROOM_HOME: HOME } });
  if (r.status) process.exit(r.status);
  process.exit((await doctor()) ? 0 : 1);
} else if (action === 'kit') {
  const [name, ...args] = rest;
  const file = name && path.join(KIT, path.basename(name));
  if (!file || !fs.existsSync(file)) {
    console.error(`usage: cutroom kit <script> [args]   (run from the film folder)\n\nscripts:\n${fs.readdirSync(KIT).filter((f) => /\.(mjs|py)$/.test(f) && !/^(film|or)\./.test(f)).map((f) => `  ${f}`).join('\n')}`);
    process.exit(2);
  }
  const film = path.resolve(process.env.FILM_ROOT || process.cwd());
  if (!fs.existsSync(path.join(film, 'copy', 'script.mjs'))) { console.error(`${film} is not a film folder (no copy/script.mjs). cd into the film first, or set FILM_ROOT.`); process.exit(2); }
  const r = spawnSync(file.endsWith('.py') ? python(film) : process.execPath, [file, ...args], { cwd: film, stdio: 'inherit', env: { ...process.env, FILM_ROOT: film, PYTHON: python(film) } });
  process.exit(r.status ?? 1);
} else await run('server.ts', [action, ...rest]); // a film, or open / list / stop
