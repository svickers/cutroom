// Copies compositions/_shared.css into every scene between /* shared:start */ and /* shared:end */
// (HyperFrames drops linked sheets that style #root, so each scene carries its own copy).
// usage (cwd = the film folder): node <kit>/tools/inline_css.mjs
import fs from 'node:fs';
import path from 'node:path';
import { film } from './film.mjs';

const dir = film('compositions');
const css = fs.readFileSync(path.join(dir, '_shared.css'), 'utf8').trim();
let n = 0;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const p = path.join(dir, f), src = fs.readFileSync(p, 'utf8');
  const out = src.replace(/\/\* shared:start \*\/[\s\S]*?\/\* shared:end \*\//, `/* shared:start */\n${css}\n    /* shared:end */`);
  if (out !== src) { fs.writeFileSync(p, out); n++; }
}
console.log(`shared css inlined into ${n} scene(s)`);
