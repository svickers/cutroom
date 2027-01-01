// Switch the project between the LinkedIn 4:5 and Instagram 9:16 cuts. Same beats and timing;
// scenes read window.FMT (assets/format.js) for their layout.
// usage (cwd = the film folder): node <kit>/tools/format.mjs <4x5|9x16>
import fs from 'node:fs';
import path from 'node:path';
import { FILM, isMain } from './film.mjs';

export const FORMATS = {
  '4x5': { id: '4x5', w: 1080, h: 1350 },
  '9x16': { id: '9x16', w: 1080, h: 1920 },
};

export function setFormat(html, fmt) {
  return html
    .replace(/(\sdata-width=)"[^"]*"/g, `$1"${fmt.w}"`)
    .replace(/(\sdata-height=)"[^"]*"/g, `$1"${fmt.h}"`)
    .replace(/(<meta name="viewport" content=)"[^"]*"/, `$1"width=${fmt.w}, height=${fmt.h}"`)
    .replace(/(html, body \{[^}]*?)width: \d+px; height: \d+px;/, `$1width: ${fmt.w}px; height: ${fmt.h}px;`);
}

if (isMain(import.meta.url)) {
  const fmt = FORMATS[process.argv[2]];
  if (!fmt) { console.error('usage: node format.mjs <4x5|9x16>'); process.exit(2); }
  const root = FILM;
  const comp = path.join(root, 'compositions');
  const files = [path.join(root, 'index.html'), ...fs.readdirSync(comp).filter((f) => f.endsWith('.html')).map((f) => path.join(comp, f))];
  // atomic: write a temp file and rename it, so a concurrent reader (a test, the preview) never sees a half-written file
  const put = (f, text) => { const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, text); fs.renameSync(tmp, f); };
  for (const f of files) put(f, setFormat(fs.readFileSync(f, 'utf8'), fmt));
  put(path.join(root, 'assets', 'format.js'), `window.FMT=${JSON.stringify(fmt)};\n`);
  console.log('format', fmt.id, `${fmt.w}x${fmt.h}`, files.length, 'files');
}
