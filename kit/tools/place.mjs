// Writes each scene host's data-start/data-duration (and the root's and the mix audio's duration)
// into index.html from assets/cues.js.  usage (cwd = the film folder): node <kit>/tools/place.mjs
import fs from 'node:fs';
import path from 'node:path';
import { FILM, loadCues, isMain } from './film.mjs';

const r3 = (x) => String(Math.round(x * 1000) / 1000);

function setAttr(tag, name, value) {
  return new RegExp(`\\s${name}="[^"]*"`).test(tag) ? tag.replace(new RegExp(`(\\s${name}=)"[^"]*"`), `$1"${value}"`) : tag.replace(/\s*\/?>$/, (m) => ` ${name}="${value}"${m}`);
}

export function placeHosts(html, cues) {
  const byId = Object.fromEntries(cues.scenes.map((s) => [s.id, s]));
  return html.replace(/<(div|audio)\b[^>]*>/g, (tag) => {
    const id = (tag.match(/\sid="([^"]+)"/) || [])[1];
    if (id === 'root') return setAttr(tag, 'data-duration', r3(cues.total));
    if (id === 'mix' || id === 'captions') return setAttr(setAttr(tag, 'data-start', '0'), 'data-duration', r3(cues.total));
    if (byId[id] && /data-composition-src=/.test(tag)) {
      return setAttr(setAttr(tag, 'data-start', r3(byId[id].s)), 'data-duration', r3(byId[id].e - byId[id].s));
    }
    return tag;
  });
}

// Each scene file keeps one full-length stage clip (data-stage); its duration follows the scene's slot.
export function placeStage(html, len) {
  return html.replace(/<div\b[^>]*\sdata-stage\b[^>]*>/g, (tag) => setAttr(tag, 'data-duration', r3(len)));
}

if (isMain(import.meta.url)) {
  const root = FILM;
  const cues = loadCues();
  const file = path.join(root, 'index.html');
  fs.writeFileSync(file, placeHosts(fs.readFileSync(file, 'utf8'), cues));
  const cf = path.join(root, 'compositions', 'captions.html');
  if (fs.existsSync(cf)) fs.writeFileSync(cf, placeStage(fs.readFileSync(cf, 'utf8'), cues.total));
  for (const s of cues.scenes) {
    const f = path.join(root, 'compositions', `${s.id}.html`);
    if (fs.existsSync(f)) fs.writeFileSync(f, placeStage(fs.readFileSync(f, 'utf8'), s.e - s.s));
  }
  console.log('placed', cues.scenes.length, 'scenes; total', cues.total);
}
