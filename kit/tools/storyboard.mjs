// Writes ../storyboard.md (beside the film folder), the human review doc, from copy/script.mjs. Never edit
// it by hand. LINES and CHAPTERS are required; everything else the script may export is optional:
//   TITLE     the film's name for the heading
//   NOTES     a paragraph under the heading (formats, captions, data caveats)
//   PROMPTS   {[chapterId]: text typed on screen in that chapter}
//   BEATS     {[chapterId]: { visual: 'what is on screen', steps: [[label, on screen, behind it], ...] }}
// A chapter may also carry its own `visual`. A film whose beats need demo data builds BEATS in its script.
// usage (cwd = the film folder): node <kit>/tools/storyboard.mjs
import fs from 'node:fs';
import path from 'node:path';
import { FILM, film, loadScript, isMain } from './film.mjs';

const words = (t) => t.split(/\s+/).length;

export function storyboard({ LINES, CHAPTERS, TITLE, NOTES, PROMPTS = {}, BEATS = {} }) {
  const total = LINES.reduce((a, l) => a + words(l.text), 0);
  const at = (id) => LINES.findIndex((l) => l.id === id);
  let md = `# Storyboard: ${TITLE ?? path.basename(path.dirname(FILM))}\n\nGenerated from \`film/copy/script.mjs\` by the kit's \`storyboard.mjs\`. Edit the copy file, not this page.\n\n`;
  if (NOTES) md += `${NOTES}\n\n`;
  CHAPTERS.forEach((ch, i) => {
    const next = CHAPTERS[i + 1];
    const lines = LINES.slice(at(ch.firstLine), next ? at(next.firstLine) : LINES.length);
    md += `## ${i + 1}. ${ch.title}\n\n**Voice**\n\n${lines.map((l) => `> ${l.text}`).join('\n>\n')}\n\n`;
    if (PROMPTS[ch.id]) md += `**Typed prompt:** "${PROMPTS[ch.id]}"\n\n`;
    const b = BEATS[ch.id] ?? {};
    const visual = b.visual ?? ch.visual;
    if (visual) md += `**On screen:** ${visual}\n\n`;
    if (b.steps) md += `| Badge | On screen | Behind it |\n|---|---|---|\n${b.steps.map((s) => `| ${s.join(' | ')} |`).join('\n')}\n\n`;
  });
  const est = total * 0.4 + (LINES.length - CHAPTERS.length) * 0.35 + (CHAPTERS.length - 1) * 0.9 + 1 + 4;
  md += `---\n\nVoice: ${total} words. Estimated length about ${Math.round(est)} s (0.4 s a word, plus pauses and the end card); the real voice sets the final timing.\n`;
  return { md, total, est };
}

if (isMain(import.meta.url)) {
  const { md, total, est } = storyboard(await loadScript());
  fs.writeFileSync(film('..', 'storyboard.md'), md);
  console.log('storyboard.md written;', total, 'words; about', Math.round(est), 's');
}
