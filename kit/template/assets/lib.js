// Shared helpers for every scene. Deterministic: reads only window.CUES / window.FMT.
window.FILM = (() => {
  const C = window.CUES, F = window.FMT || { id: '4x5', w: 1080, h: 1350 };
  const norm = (w) => String(w).toLowerCase().replace(/[^a-z0-9]/g, '');
  const scene = (id) => C.scenes.find((s) => s.id === id);
  const len = (id) => { const s = scene(id); return s.e - s.s; };
  // Scene-local time of a line (start, or end with which='e') or of a word in it (index, or the first
  // word whose text matches, searching from `from`).
  function at(sceneId, lineId, word = null, which = 's', from = 0) {
    const L = C.lines[lineId];
    let t;
    if (word == null) t = which === 'e' ? L.e : L.s;
    else if (typeof word === 'number') t = L.words[Math.min(word, L.words.length - 1)][which];
    else {
      const w = L.words.slice(from).find((x) => norm(x.w).startsWith(norm(word)));
      if (!w) throw new Error(`cue: "${word}" not in ${lineId}`);
      t = w[which];
    }
    return Math.max(0, t - scene(sceneId).s);
  }
  const fmt = () => F.id;
  // Put this scene's content frame inside the format's safe band.
  function layout(rootEl) {
    for (const f of rootEl.querySelectorAll('.frame')) f.style.top = F.id === '9x16' ? '170px' : '95px';
  }
  // Split text into per-character spans inside `el` (for typing).
  function chars(el, text) {
    el.textContent = '';
    for (const ch of text) { const s = document.createElement('span'); s.textContent = ch; el.appendChild(s); }
  }
  const n = (x) => Number(x).toLocaleString('en-US');
  return { at, len, scene, fmt, layout, chars, n, C, F };
})();
