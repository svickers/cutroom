// Finds and runs the pipeline scripts for a film. The shared kit in kit/tools comes first;
// a script the kit does not have is looked for in the film's own tools/ folder (films made before
// the kit carry a few extras). Scripts run with the film folder as cwd and FILM_ROOT set to it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// ROOT is wherever cutroom itself is installed (a plugin folder or a checkout). HOME holds what
// belongs to this machine rather than to any film: the Python environment and the API key.
export const ROOT = path.resolve(import.meta.dirname, '..');
export const KIT = path.join(ROOT, 'kit', 'tools');
export const HOME = process.env.CUTROOM_HOME || path.join(os.homedir(), '.cutroom');

// Python for the audio scripts: PYTHON if set, else the environment `cutroom setup` made, else a
// .venv at or above the film (films kept in a repo that has its own), else whatever python3 is.
export function python(dir?: string): string {
  if (process.env.PYTHON) return process.env.PYTHON;
  const home = path.join(HOME, 'venv', 'bin', 'python');
  if (fs.existsSync(home)) return home;
  for (let d = dir ? path.resolve(dir) : null; d; d = path.dirname(d) === d ? null : path.dirname(d)) {
    const p = path.join(d, '.venv', 'bin', 'python');
    if (fs.existsSync(p)) return p;
  }
  return 'python3';
}

export function tool(dir: string, name: string): string {
  const kit = path.join(KIT, name);
  return fs.existsSync(kit) ? kit : path.join(dir, 'tools', name);
}

export const hasTool = (dir: string, name: string) => fs.existsSync(tool(dir, name));

export function runTool(dir: string, name: string, args: string[] = [], env: Record<string, string> = {}) {
  const file = tool(dir, name);
  const cmd = name.endsWith('.py') ? python(dir) : process.execPath;
  const r = spawnSync(cmd, [file, ...args], { cwd: dir, env: { ...process.env, FILM_ROOT: dir, PYTHON: python(dir), ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? String(r.error.message) : '') };
}

export const readJson = (file: string) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
