// The cutroom page. Plain JavaScript, no build step. Everything that comes from the film (note
// text, flag text, script lines) goes into the page as text nodes, never as HTML.
'use strict';

const $ = (id) => document.getElementById(id);
// h('div', {class: 'x', onclick: fn}, child, 'text', ...)
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
async function api(path, body) {
  const r = await fetch(`/_c/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `request failed (${r.status})`);
  return data;
}
const clock = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function toast(text, bad) {
  const el = $('toast');
  el.textContent = text; el.className = bad ? 'toast bad' : 'toast'; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, bad ? 6000 : 2500);
}
const fail = (e) => toast(e.message, true);
function ask(text) {
  return new Promise((done) => {
    const d = $('ask');
    $('ask-text').textContent = text;
    const end = (v) => { d.close(); $('ask-yes').onclick = $('ask-no').onclick = d.oncancel = null; done(v); };
    $('ask-yes').onclick = () => end(true); $('ask-no').onclick = () => end(false); d.oncancel = () => end(false);
    d.showModal();
  });
}

const KIND_COLOR = { looks: 'var(--looks)', sound: 'var(--sound)', words: 'var(--words)', other: 'var(--other)' };
const SEV_COLOR = { error: 'var(--error)', warning: 'var(--warn)', info: 'var(--info)' };
const state = {
  film: null, notes: [], flags: { flags: [], dismissed: {}, at: null, failed: [] },
  view: 'review', list: 'notes', sel: null, selId: null, kind: 'looks', draft: '',
  showMinor: false, showDismissed: false, sent: null, pps: 0, t: 0, playing: false, player: null, win: null,
};

// ---------------------------------------------------------------- player
const frame = $('film');
function loadPlayer() {
  state.player = null;
  frame.src = `/api/projects/${encodeURIComponent(state.film.project)}/preview`;
  const started = Date.now();
  clearInterval(loadPlayer.poll);
  loadPlayer.poll = setInterval(() => {
    let w;
    try { w = frame.contentWindow; if (!(w.__playerReady && w.__player && w.__player.getDuration() > 0)) { if (Date.now() - started > 30000) clearInterval(loadPlayer.poll); return; } } catch { return; }
    clearInterval(loadPlayer.poll);
    state.player = w.__player; state.win = w;
    applyVolume();
    seek(state.t);
  }, 150);
}
// Volume goes through the preview's own control messages, so the film's mix levels are untouched.
const vol = { level: 1, muted: false };
try { Object.assign(vol, JSON.parse(localStorage.getItem('cutroom.vol') || '{}')); } catch { /* no storage */ }
function applyVolume() {
  $('vol').value = Math.round(vol.level * 100);
  $('btn-mute').textContent = vol.muted || vol.level === 0 ? '🔇' : '🔊';
  const send = (msg) => { try { state.win.postMessage({ source: 'hf-parent', type: 'control', ...msg }, location.origin); } catch { /* loading */ } };
  if (state.win) { send({ action: 'set-volume', volume: vol.level }); send({ action: 'set-muted', muted: vol.muted }); }
  try { localStorage.setItem('cutroom.vol', JSON.stringify(vol)); } catch { /* no storage */ }
}
// Captions: the script line being spoken at the playhead, so the story reads before any voice exists.
const cc = { on: true, key: '' };
try { cc.on = localStorage.getItem('cutroom.cc') !== 'off'; } catch { /* no storage */ }
function drawCaption() {
  const lines = state.film ? state.film.lines : [];
  let cur = null;
  for (const l of lines) { if (l.s <= state.t + 0.05) cur = l; else break; }
  const past = !!cur && state.t > cur.e + 0.4;
  const key = `${cc.on}|${cur ? cur.id + cur.text : ''}|${past}`;
  if (key === cc.key) return;
  cc.key = key;
  $('cc').hidden = !cc.on; $('btn-cc').classList.toggle('on', cc.on);
  $('cc').classList.toggle('past', past);
  $('cc-id').textContent = cur ? cur.id : '';
  $('cc-text').textContent = cur ? cur.text : (lines.length ? '' : 'No voice lines yet');
}
function toggleCaption() {
  cc.on = !cc.on;
  try { localStorage.setItem('cutroom.cc', cc.on ? 'on' : 'off'); } catch { /* no storage */ }
  drawCaption(); fitPlayer();
}
function fitPlayer() {
  const f = state.film; if (!f) return;
  const box = $('stage').getBoundingClientRect();
  const scale = Math.min((box.width - 28) / f.width, (box.height - 28) / f.height);
  frame.style.width = `${f.width}px`; frame.style.height = `${f.height}px`; frame.style.transform = `scale(${scale})`;
  $('frame-wrap').style.width = `${f.width * scale}px`; $('frame-wrap').style.height = `${f.height * scale}px`;
}
function seek(t) {
  state.t = clamp(t, 0, state.film.duration);
  if (state.player) { try { state.playing ? state.player.seek(state.t) : state.player.renderSeek(state.t); } catch { /* reloading */ } }
  drawPlayhead();
}
function play(on) {
  if (!state.player) return;
  state.playing = on;
  try {
    if (on) { if (state.t >= state.film.duration - 0.05) seek(state.sel ? state.sel.s : 0); state.player.seek(state.t); state.player.play(); } else state.player.pause();
  } catch (e) { fail(e); }
  $('btn-play').textContent = on ? '❚❚' : '▶';
}
function tick() {
  if (state.playing && state.player) {
    try {
      state.t = state.player.getTime();
      const end = $('loop').checked && state.sel ? state.sel.e : state.film.duration;
      if (state.t >= end - 0.02) {
        if ($('loop').checked && state.sel) { state.player.seek(state.sel.s); state.t = state.sel.s; }
        else if (!state.player.isPlaying()) play(false);
      }
    } catch { /* reloading */ }
    drawPlayhead(true);
  }
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- timeline
const inner = $('tl-inner'), scroll = $('tl-scroll');
const x = (t) => t * state.pps;
function fitPps() { return (scroll.clientWidth - 2) / Math.max(1, state.film.duration); }
function clip(lane, s, e, text, attrs) {
  const el = h('div', { class: 'clip', title: text, ...attrs }, text);
  el.style.left = `${x(s)}px`; el.style.width = `${Math.max(2, x(e) - x(s))}px`;
  lane.append(el);
  return el;
}
function drawTimeline() {
  const f = state.film; if (!f) return;
  const min = fitPps();
  state.pps = min * (1 + (Number($('zoom').value) / 100) * 11);
  inner.style.width = `${Math.max(scroll.clientWidth, x(f.duration))}px`;
  // ruler
  const ruler = $('ruler'); ruler.replaceChildren();
  const major = [1, 2, 5, 10, 15, 30, 60].find((s) => s * state.pps >= 64) || 60;
  const minor = major / (major >= 10 ? 5 : major === 5 ? 5 : major === 2 ? 2 : 4);
  for (let t = 0; t <= f.duration + 1e-6; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    const i = h('i', { class: isMajor ? '' : 'minor' }, isMajor ? clock(t).replace(/\.0$/, '') : '');
    i.style.left = `${x(t)}px`; ruler.append(i);
  }
  const scenes = $('lane-scenes'); scenes.replaceChildren();
  for (const s of f.scenes) clip(scenes, s.s, s.e, s.id);
  const voice = $('lane-voice'); voice.replaceChildren();
  for (const l of f.lines) clip(voice, l.s, l.e, l.text);
  drawWave();
  const flagsLane = $('lane-flags'); flagsLane.replaceChildren();
  for (const fl of visibleFlags()) {
    const el = clip(flagsLane, fl.s, fl.e, '', { title: `${fl.code}: ${fl.text}`, onclick: (e) => { e.stopPropagation(); pickFlag(fl); } });
    el.style.setProperty('--k', SEV_COLOR[fl.severity]); el.dataset.id = fl.key;
    if (state.selId === fl.key) el.classList.add('sel');
  }
  const notesLane = $('lane-notes'); notesLane.replaceChildren();
  for (const n of state.notes) {
    const el = clip(notesLane, n.s, n.e, n.text, { onclick: (e) => { e.stopPropagation(); pickNote(n); } });
    el.style.setProperty('--k', KIND_COLOR[n.kind]); el.dataset.id = n.id;
    if (n.status !== 'open') el.classList.add('done');
    if (state.selId === n.id) el.classList.add('sel');
  }
  drawSelection(); drawPlayhead();
}
function drawWave() {
  const f = state.film, lane = $('lane-sound'), c = $('wave');
  lane.querySelectorAll('.beat').forEach((b) => b.remove());
  const w = Math.max(1, Math.round(inner.getBoundingClientRect().width)), hgt = 46, dpr = window.devicePixelRatio || 1;
  // Very wide canvases are capped; the picture is stretched over the lane by CSS.
  const cw = Math.min(w, 8000);
  c.width = cw * dpr; c.height = hgt * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, cw, hgt);
  if (f.peaks) {
    g.fillStyle = '#6f7b8a';
    const total = x(f.duration) * (cw / w);
    for (let px = 0; px < total; px++) {
      const a = Math.floor((px / total) * f.peaks.peaks.length), b = Math.max(a + 1, Math.floor(((px + 1) / total) * f.peaks.peaks.length));
      let m = 0; for (let i = a; i < b && i < f.peaks.peaks.length; i++) if (f.peaks.peaks[i] > m) m = f.peaks.peaks[i];
      const bar = Math.max(1, m * (hgt - 8));
      g.fillRect(px, (hgt - bar) / 2, 1, bar);
    }
  }
  if (state.pps >= 14) for (const b of f.beats) { if (b > f.duration) break; const el = h('div', { class: 'beat' }); el.style.left = `${x(b)}px`; lane.append(el); }
}
function drawPlayhead(follow) {
  $('playhead').style.transform = `translateX(${x(state.t) - 1}px)`;
  $('clock').textContent = clock(state.t);
  drawCaption();
  if (follow) { const px = x(state.t); if (px < scroll.scrollLeft || px > scroll.scrollLeft + scroll.clientWidth - 30) scroll.scrollLeft = Math.max(0, px - 60); }
}
function drawSelection() {
  const el = $('selection');
  el.hidden = !state.sel;
  if (state.sel) { el.style.left = `${x(state.sel.s)}px`; el.style.width = `${Math.max(1, x(state.sel.e) - x(state.sel.s))}px`; }
  $('sel-info').textContent = state.sel ? `${clock(state.sel.s)} – ${clock(state.sel.e)}  (${(state.sel.e - state.sel.s).toFixed(1)} s)` : 'Drag on the timeline to mark a range';
}
function setSel(s, e, id) {
  state.sel = s == null ? null : { s: Math.round(Math.min(s, e) * 100) / 100, e: Math.round(Math.max(s, e) * 100) / 100 };
  state.selId = id || null;
  drawSelection(); drawComposer();
  document.querySelectorAll('.clip.sel, .card.sel').forEach((n) => n.classList.remove('sel'));
  if (state.selId) document.querySelectorAll(`[data-id="${CSS.escape(state.selId)}"]`).forEach((n) => n.classList.add('sel'));
}
// Click seeks; drag marks a range.
(function pointer() {
  let down = null;
  const at = (e) => clamp((e.clientX - inner.getBoundingClientRect().left) / state.pps, 0, state.film.duration);
  inner.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !state.film) return;
    // Dragging on the ruler scrubs; dragging on the lanes marks a range.
    down = { x: e.clientX, t: at(e), moved: false, scrub: !!e.target.closest('#ruler') };
    e.preventDefault();
    if (down.scrub) { if (state.playing) play(false); seek(down.t); }
  });
  window.addEventListener('mousemove', (e) => {
    if (!down) return;
    if (down.scrub) return seek(at(e));
    if (!down.moved && Math.abs(e.clientX - down.x) < 4) return;
    down.moved = true;
    const t = at(e);
    setSelLive(down.t, t); seek(t);
  });
  window.addEventListener('mouseup', (e) => {
    if (!down) return;
    const d = down; down = null;
    if (d.scrub) return;
    if (!d.moved) { if (!e.target.closest('#lane-notes .clip, #lane-flags .clip')) { seek(d.t); if (state.sel && (d.t < state.sel.s || d.t > state.sel.e)) setSel(null); } return; }
    const t = at(e);
    if (Math.abs(t - d.t) < 0.1) return setSel(null);
    setSel(d.t, t); seek(Math.min(d.t, t));
    const ta = document.querySelector('#composer textarea'); if (ta) ta.focus();
  });
  function setSelLive(a, b) { state.sel = { s: Math.min(a, b), e: Math.max(a, b) }; state.selId = null; drawSelection(); }
})();

// ---------------------------------------------------------------- composer and lists
function where(s, e) {
  const mid = (s + e) / 2, sc = state.film.scenes.find((q) => mid >= q.s && mid < q.e);
  return sc ? sc.id : '';
}
function drawComposer() {
  const box = $('composer'); box.replaceChildren();
  const editing = state.selId && state.notes.find((n) => n.id === state.selId && n.status === 'open');
  if (!state.sel || (state.selId && !editing)) {
    box.append(h('div', { class: 'hint' }, 'Drag across the lanes to mark a range, or press N for a note at the playhead. Drag the ruler to scrub. Space plays.'));
    return;
  }
  if (editing && state.draft === '') { state.draft = editing.text; state.kind = editing.kind; }
  const kinds = h('div', { class: 'kinds' }, ['looks', 'sound', 'words', 'other'].map((k) => h('button', { 'data-kind': k, class: state.kind === k ? 'on' : '', onclick: () => { state.kind = k; drawComposer(); document.querySelector('#composer textarea').focus(); } }, k[0].toUpperCase() + k.slice(1))));
  const ta = h('textarea', { placeholder: 'What is wrong here, or what should change?', value: state.draft, oninput: (e) => { state.draft = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); } });
  const save = async () => {
    if (!state.draft.trim()) return ta.focus();
    try {
      if (editing) await api(`notes/${editing.id}`, { text: state.draft, kind: state.kind, s: state.sel.s, e: state.sel.e });
      else await api('notes', { s: state.sel.s, e: state.sel.e, kind: state.kind, text: state.draft, flag: state.fromFlag || undefined });
      state.draft = ''; state.fromFlag = null; state.sent = null; setSel(null); state.list = 'notes';
      await refreshNotes();
    } catch (e) { fail(e); }
  };
  box.append(
    h('div', { class: 'when' }, h('b', {}, `${clock(state.sel.s)} – ${clock(state.sel.e)}`), h('span', { class: 'dim' }, where(state.sel.s, state.sel.e)), editing ? h('span', { class: 'dim' }, `editing ${editing.id}`) : null),
    kinds, ta,
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: save }, editing ? 'Save changes' : 'Save note'), h('button', { class: 'btn ghost', onclick: () => { state.draft = ''; state.fromFlag = null; setSel(null); } }, 'Cancel'), h('span', { class: 'grow' }), h('span', { class: 'hint' }, '⌘↵ saves')),
  );
}
const visibleFlags = () => state.flags.flags.filter((f) => (state.showMinor || f.severity !== 'info') && (state.showDismissed || !state.flags.dismissed[f.key]) && !state.notes.some((n) => n.flag && n.flag.key === f.key));
function pickNote(n) { state.draft = ''; setSel(n.s, n.e, n.id); seek(n.s); if (state.list !== 'notes') { state.list = 'notes'; drawList(); } reveal(n.id); }
function pickFlag(f) { state.draft = ''; setSel(f.s, f.e, f.key); seek(Math.min(f.e, f.s + 0.05)); if (state.list !== 'flags') { state.list = 'flags'; drawList(); } reveal(f.key); }
function reveal(id) { const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`); if (card) card.scrollIntoView({ block: 'nearest' }); }
const shot = (rel, label) => h('figure', {}, h('img', { src: `/_c/api/files/${rel}?v=${Date.now()}`, alt: label, loading: 'lazy' }), h('figcaption', {}, label));

function drawList() {
  document.querySelectorAll('.side-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.list === state.list));
  const open = state.notes.filter((n) => n.status === 'open');
  $('n-notes').textContent = open.length ? `${open.length} open` : String(state.notes.length);
  $('n-flags').textContent = String(visibleFlags().length);
  $('btn-send').textContent = open.length ? `Send ${open.length} note${open.length === 1 ? '' : 's'}` : 'Send notes';
  $('btn-send').disabled = !open.length;
  const list = $('list'); list.replaceChildren();
  if (state.list === 'notes') {
    if (state.sent) list.append(h('div', { class: 'sent' }, h('b', {}, `${state.sent.count} note${state.sent.count === 1 ? '' : 's'} ready.`), ' Run this in Claude Code:', h('div', { class: 'cmd' }, h('code', {}, state.sent.command), h('button', { class: 'btn small', onclick: () => navigator.clipboard.writeText(state.sent.command).then(() => toast('Copied'), fail) }, 'Copy'))));
    if (!state.notes.length) list.append(h('div', { class: 'empty' }, 'No notes yet.'));
    for (const n of [...state.notes].sort((a, b) => (a.status === 'open') === (b.status === 'open') ? a.s - b.s : a.status === 'open' ? -1 : 1)) {
      const label = n.status === 'open' && n.batch ? 'sent' : n.status;
      const card = h('div', { class: `card ${n.status !== 'open' ? 'done' : ''} ${n.status} ${state.selId === n.id ? 'sel' : ''}`, 'data-kind': n.kind, 'data-id': n.id, onclick: () => pickNote(n) },
        h('div', { class: 'meta' }, h('span', {}, `${clock(n.s)}–${clock(n.e)}`), h('span', { class: 'tag' }, n.kind), n.scene ? h('span', {}, n.scene) : null, h('span', { class: 'grow' }), h('span', { class: `status ${label}` }, label)),
        h('div', { class: 'body' }, n.text),
        n.resolution ? h('div', { class: 'resolution' }, n.resolution) : null,
        n.after ? h('div', { class: 'shots' }, n.before || n.frame ? shot(n.before || n.frame, 'Before') : null, shot(n.after, 'After')) : n.frame && state.selId === n.id ? h('div', { class: 'shots' }, shot(n.frame, 'Frame')) : null,
        state.selId === n.id ? h('div', { class: 'row' },
          n.status !== 'open' ? h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); api(`notes/${n.id}`, { status: 'open' }).then(refreshNotes, fail); } }, 'Reopen') : null,
          h('button', { class: 'btn small ghost', onclick: (e) => { e.stopPropagation(); api(`notes/${n.id}/delete`, {}).then(() => { setSel(null); return refreshNotes(); }, fail); } }, 'Delete')) : null);
      list.append(card);
    }
  } else {
    const all = state.flags.flags, minor = all.filter((f) => f.severity === 'info').length, gone = all.filter((f) => state.flags.dismissed[f.key]).length;
    list.append(h('div', { class: 'list-tools' },
      h('span', {}, state.flags.at ? `Checked ${new Date(state.flags.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Not checked yet'),
      h('span', { class: 'grow' }),
      minor ? h('label', {}, h('input', { type: 'checkbox', checked: state.showMinor, onchange: (e) => { state.showMinor = e.target.checked; drawList(); drawTimeline(); } }), ` minor (${minor})`) : null,
      gone ? h('label', {}, h('input', { type: 'checkbox', checked: state.showDismissed, onchange: (e) => { state.showDismissed = e.target.checked; drawList(); drawTimeline(); } }), ` dismissed (${gone})`) : null));
    if (state.flags.failed.length) list.append(h('div', { class: 'hint' }, `Could not run: ${state.flags.failed.join(', ')}. This list is partial.`));
    const flags = visibleFlags();
    if (!flags.length) list.append(h('div', { class: 'empty' }, state.flags.at ? 'Nothing flagged.' : 'Press Check to look for overlaps, clipped text and audio problems.'));
    for (const f of flags) {
      const dismissed = !!state.flags.dismissed[f.key];
      list.append(h('div', { class: `card ${dismissed ? 'done' : ''} ${state.selId === f.key ? 'sel' : ''}`, 'data-sev': f.severity, 'data-id': f.key, onclick: () => pickFlag(f) },
        h('div', { class: 'meta' }, h('span', {}, `${clock(f.s)}–${clock(f.e)}`), h('span', { class: 'tag' }, f.code.replace(/_/g, ' ')), h('span', { class: 'grow' }), h('span', {}, f.kind)),
        h('div', { class: 'body' }, f.text),
        f.selector ? h('div', { class: 'meta', style: 'margin-top:4px' }, `${f.file || ''} ${f.selector}`) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); state.fromFlag = { key: f.key, code: f.code }; state.kind = f.kind; state.draft = f.text; setSel(f.s, f.e); seek(f.s); document.querySelector('#composer textarea').focus(); } }, 'Make a note'),
          h('button', { class: 'btn small ghost', onclick: (e) => { e.stopPropagation(); api('flags/dismiss', { key: f.key, dismissed: !dismissed }).then(refreshFlags, fail); } }, dismissed ? 'Restore' : 'Dismiss'))));
    }
  }
}

// ---------------------------------------------------------------- data
async function refreshNotes() { state.notes = (await api('notes')).notes; drawList(); drawTimeline(); drawComposer(); }
async function refreshFlags() { state.flags = await api('flags'); drawList(); drawTimeline(); }
async function refreshFilm(reloadPlayer) {
  const first = !state.film;
  state.film = await api('film');
  $('film-name').textContent = state.film.name;
  document.title = `${state.film.name} · Cutroom`;
  $('dur').textContent = clock(state.film.duration);
  const st = state.film.state, order = ['board', 'style', 'draft', 'polish', 'final'];
  $('stage-strip').replaceChildren(...order.map((s, i) => h('span', { class: s === st.stage ? 'on' : i < order.indexOf(st.stage) ? 'past' : '' }, s)));
  $('next').replaceChildren(h('b', {}, 'Next: '), st.next || '');
  fitPlayer();
  if (first || reloadPlayer) loadPlayer();
  drawTimeline();
  if (state.film.job) watchJob(state.film.job);
  if (state.view !== 'review') drawView();
}

// ---------------------------------------------------------------- jobs
function watchJob(job) {
  if (watchJob.id === job.id) return;
  watchJob.id = job.id;
  $('job').hidden = false; $('job-name').textContent = job.name; $('job-status').textContent = 'running'; $('job-log').textContent = ''; $('job-cancel').hidden = false;
  $('job-cancel').onclick = () => api(`jobs/${job.id}/cancel`, {}).catch(fail);
  const es = new EventSource(`/_c/api/jobs/${job.id}/events`);
  es.addEventListener('line', (e) => { const log = $('job-log'); log.textContent += JSON.parse(e.data) + '\n'; log.scrollTop = log.scrollHeight; });
  es.addEventListener('end', (e) => {
    es.close(); watchJob.id = null;
    const done = JSON.parse(e.data);
    $('job-status').textContent = done.status; $('job-cancel').hidden = true;
    toast(`${done.name}: ${done.status}`, done.status === 'failed');
    if (done.status === 'done') setTimeout(() => { if (!watchJob.id) $('job').hidden = true; }, 4000);
    refreshFlags().catch(() => {}); refreshFilm(true).catch(() => {});
  });
  es.onerror = () => { es.close(); watchJob.id = null; };
}
async function runJob(path, body, paid) {
  if (paid && !(await ask(paid))) return;
  try { watchJob(await api(path, body)); } catch (e) { fail(e); }
}

// ---------------------------------------------------------------- other views
const VIEWS = [['review', 'Review'], ['board', 'Board'], ['styles', 'Styles'], ['audio', 'Audio']];
function setView(v) {
  state.view = v;
  if (v !== 'review' && state.playing) play(false);
  for (const [id] of VIEWS) $(`view-${id}`).hidden = id !== v;
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (clip.one) { clip.one.pause(); }
  drawView();
  if (v === 'review') { fitPlayer(); drawTimeline(); }
  try { history.replaceState(null, '', `#${v}`); } catch { /* fine */ }
}
function drawView() { if (state.view === 'board') drawBoard().catch(fail); else if (state.view === 'styles') drawStyles().catch(fail); else if (state.view === 'audio') drawAudio().catch(fail); }

async function drawBoard() {
  const { cards } = await api('board');
  const f = state.film, root = $('view-board');
  root.replaceChildren(
    h('h2', {}, 'Storyboard'),
    h('p', { class: 'lede' }, 'One card per scene, with the voice lines it carries. Leave a note on a card and it goes to Claude with the rest of the batch.'),
    h('div', { class: 'board', style: `--ar:${f.width}/${f.height}` }, cards.map((c, i) => h('div', { class: 'scene' },
      h('div', { class: 'thumb' }, c.built ? h('img', { src: `/_c/api/frame?t=${c.mid}&v=${Date.now()}`, alt: `Scene ${c.id}`, loading: 'lazy' }) : 'Not built yet'),
      h('div', { class: 'pad' },
        h('div', { class: 'head' }, h('b', {}, `${i + 1}. ${c.id}`), h('span', { class: 'dim' }, `${(c.e - c.s).toFixed(1)} s`)),
        c.lines.length ? c.lines.map((l) => h('p', {}, h('span', { class: 'lid' }, l.id), l.text)) : h('p', { class: 'dim' }, 'No voice line'),
        h('span', { class: 'grow' }),
        h('div', {}, h('button', { class: 'btn small', onclick: () => { setView('review'); state.draft = ''; state.kind = 'looks'; setSel(c.s, c.e); seek(c.s); document.querySelector('#composer textarea').focus(); } }, 'Note on this scene')))))),
  );
}

async function drawStyles() {
  const s = await api('styles');
  const root = $('view-styles');
  clearInterval(drawStyles.loop);
  if (!s.options.length) {
    root.replaceChildren(h('h2', {}, 'Style options'), h('p', { class: 'lede' }, 'No looks yet. Ask Claude to build the key scene in three looks:'), h('p', {}, h('code', {}, `/cutroom:style-options ${state.film.path}`)));
    return;
  }
  const W = 276, scale = W / s.width;
  const frames = [];
  const cards = s.options.map((o) => {
    const fr = h('iframe', { src: `/api/projects/${encodeURIComponent(s.project)}/preview/comp/${o.file}`, title: o.name, allow: 'autoplay' });
    fr.style.width = `${s.width}px`; fr.style.height = `${s.height}px`; fr.style.transform = `scale(${scale})`;
    frames.push({ fr, o });
    return h('div', { class: `style ${s.picked === o.id ? 'on' : ''}` },
      h('div', { class: 'box', style: `width:${W}px;height:${s.height * scale}px` }, fr),
      h('h3', {}, o.name), h('div', { class: 'dim' }, o.notes),
      h('div', { class: 'row' }, h('button', { class: `btn ${s.picked === o.id ? '' : 'primary'}`, onclick: () => api('state', { style: o.id, stage: 'style' }).then(() => refreshFilm(), fail) }, s.picked === o.id ? 'Picked' : 'Pick this look')));
  });
  const note = h('textarea', { class: 'field', placeholder: 'Mix and match: e.g. "A, but with the type from C"', value: s.note });
  root.replaceChildren(
    h('h2', {}, `Style options${s.scene ? ` for “${s.scene}”` : ''}`),
    h('p', { class: 'lede' }, 'The same scene in each look, playing on a loop. Pick one and the rest of the film is built in it.'),
    h('div', { class: 'styles' }, cards),
    h('h2', {}, 'Anything to change about the pick?'), note,
    h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => api('state', { style_note: note.value }).then(() => toast('Saved'), fail) }, 'Save comment')),
  );
  // Loop every option in step with the others.
  let t0 = performance.now();
  drawStyles.loop = setInterval(() => {
    const len = Math.max(...s.options.map((o) => o.duration));
    let t = (performance.now() - t0) / 1000;
    if (t > len + 0.6) { t0 = performance.now(); t = 0; }
    for (const { fr, o } of frames) { try { const p = fr.contentWindow.__player; if (p && fr.contentWindow.__playerReady) p.renderSeek(Math.min(t, o.duration - 0.02)); } catch { /* loading */ } }
  }, 1000 / 24);
}

// One shared player for take clips, so two never play over each other.
function clipPlay(rel, btn) {
  if (!clip.one) clip.one = new Audio();
  const a = clip.one;
  if (clip.btn) clip.btn.textContent = clip.btn.dataset.label;
  if (clip.rel === rel && !a.paused) { a.pause(); clip.rel = null; return; }
  clip.rel = rel; clip.btn = btn; btn.dataset.label = btn.dataset.label || btn.textContent;
  a.src = `/_c/api/files/${rel}?v=${Date.now()}`; a.play().catch(fail);
  btn.textContent = '■ ' + btn.dataset.label.replace(/^▶ /, '');
  a.onended = () => { btn.textContent = btn.dataset.label; clip.rel = null; };
}
async function drawAudio() {
  const a = await api('audio');
  const root = $('view-audio');
  const paid = () => h('span', { class: 'paid' }, 'paid');
  const lineSel = h('select', {}, a.lines.map((l) => h('option', { value: l.id }, `${l.id}  ${l.text.slice(0, 60)}`)));
  const voice = h('div', {},
    h('div', { class: 'voices' }, h('span', {}, 'Narrator: ', h('b', {}, a.voice)), h('span', { class: 'dim' }, 'Hear one line in every voice:'), lineSel,
      h('button', { class: 'btn', onclick: () => runJob('audio', { action: 'audition', line: lineSel.value }, `Record this line once in each of ${a.voices.length} voices? This calls the paid voice model (a few cents).`) }, 'Audition', paid())),
    a.audition.length ? h('div', { class: 'rows' }, a.audition.map((v) => h('div', { class: 'rowx' }, h('span', { class: 'id' }, ''), h('span', {}, h('b', {}, v.voice), v.voice === a.voice ? h('span', { class: 'dim' }, '  current') : null),
      h('div', { class: 'takes' }, v.clips.map((c) => h('div', { class: 'take' }, h('button', { onclick: (e) => clipPlay(c, e.currentTarget) }, `▶ ${c.split('/').pop().replace(/^trim_|_t\d+\.wav$/g, '')}`))),
        v.voice !== a.voice ? h('button', { class: 'btn small', onclick: () => runJob('audio', { action: 'set-voice', voice: v.voice }, `Re-record every line as ${v.voice} and re-cut the film to the new takes? This calls the paid voice and word-timing models, and scene timing will change.`) }, 'Use this voice', paid()) : null)))) : null);
  const lines = h('div', { class: 'rows' }, a.lines.map((l) => h('div', { class: 'rowx' },
    h('span', { class: 'id' }, l.id), h('span', {}, l.text),
    h('div', { class: 'takes' },
      l.takes.filter((t) => t.exists).map((t) => h('div', { class: `take ${t.k === l.best ? 'on' : ''} ${t.presound ? 'bad' : ''}`, title: [t.issue, t.score != null ? `judge score ${t.score}` : null, t.presound ? 'sound before the first word' : null].filter(Boolean).join(' · ') },
        t.presound ? h('span', { class: 'warn' }, '⚠') : null,
        h('button', { onclick: (e) => clipPlay(t.file, e.currentTarget) }, `▶ ${t.k + 1}`),
        h('button', { class: 'use', disabled: t.k === l.best, onclick: () => runJob('audio', { action: 'pick-take', line: l.id, take: t.k }, `Use take ${t.k + 1} for ${l.id} and rebuild the mix? Word timings for the new take cost under a cent, and scene timing may shift.`) }, t.k === l.best ? 'in cut' : 'use'))),
      h('button', { class: 'btn small ghost', onclick: () => runJob('audio', { action: 'more-takes', line: l.id, count: 2 }, `Record 2 more takes of ${l.id}? This calls the paid voice model (about a cent).`) }, '+2 takes')))));
  const music = h('div', { class: 'rows' }, a.music.map((m) => h('div', { class: 'rowx music' },
    h('b', {}, m.name), h('span', { class: 'dim' }, m.bpm ? `${m.bpm.toFixed(0)} bpm · ${m.length.toFixed(0)} s${m.length < a.need ? ' · too short' : ''}` : 'no beat grid yet'),
    h('audio', { controls: true, preload: 'none', src: `/_c/api/files/${m.file}` }),
    m.picked ? h('span', { class: 'status open' }, 'in cut') : h('button', { class: 'btn small', onclick: () => runJob('audio', { action: 'pick-music', file: m.file }, `Cut the film to ${m.name}? The take is used whole, from its first beat, and the mix is rebuilt.`) }, 'Use'))));
  root.replaceChildren(
    h('h2', {}, 'Voice'), h('p', { class: 'lede' }, 'Audition before you commit: one line, every voice. Changing the narrator re-records the whole script.'), voice,
    h('h2', {}, 'Takes, line by line'), h('p', { class: 'lede' }, '⚠ marks a take with a sound before its first word. Picking a take rebuilds the mix and moves the scenes to fit.'), lines,
    h('h2', {}, 'Music'), h('p', { class: 'lede' }, 'Takes are used whole and never spliced. If one has an odd sound in it, pick another or generate a new one.'), music,
    h('div', { style: 'margin-top:10px;display:flex;gap:8px' },
      h('button', { class: 'btn', onclick: () => runJob('audio', { action: 'new-music' }, 'Generate one more music take? This calls the paid music model (roughly 10 to 20 cents) and takes a minute or two.') }, 'Generate another', paid()),
      h('button', { class: 'btn ghost', onclick: () => runJob('audio', { action: 'rebuild' }) }, 'Rebuild the mix')),
  );
}

// ---------------------------------------------------------------- wiring
$('views').append(...VIEWS.map(([id, label]) => h('button', { 'data-view': id, role: 'tab', onclick: () => setView(id) }, label)));
document.querySelectorAll('.side-tabs button').forEach((b) => b.addEventListener('click', () => { state.list = b.dataset.list; drawList(); }));
$('btn-play').addEventListener('click', () => play(!state.playing));
$('btn-note').addEventListener('click', noteHere);
$('btn-check').addEventListener('click', () => runJob('check', {}));
$('btn-send').addEventListener('click', async () => { try { state.sent = await api('batch', {}); state.list = 'notes'; await refreshNotes(); } catch (e) { fail(e); } });
$('job-close').addEventListener('click', () => { $('job').hidden = true; });
$('vol').addEventListener('input', (e) => { vol.level = Number(e.target.value) / 100; vol.muted = false; applyVolume(); });
$('vol').addEventListener('change', (e) => e.target.blur());
$('btn-mute').addEventListener('click', () => { vol.muted = !vol.muted; applyVolume(); });
$('btn-cc').addEventListener('click', toggleCaption);
$('zoom').addEventListener('input', () => { const mid = (scroll.scrollLeft + scroll.clientWidth / 2) / state.pps; drawTimeline(); scroll.scrollLeft = mid * state.pps - scroll.clientWidth / 2; });
function noteHere() { if (state.view !== 'review') setView('review'); state.draft = ''; setSel(Math.max(0, state.t - 0.5), Math.min(state.film.duration, state.t + 0.5)); document.querySelector('#composer textarea').focus(); }
window.addEventListener('keydown', (e) => {
  if (e.target.matches('textarea, input, select') || e.metaKey || e.ctrlKey || $('ask').open) { if (e.key === 'Escape' && e.target.matches('textarea')) e.target.blur(); return; }
  if (state.view !== 'review' || !state.film) return;
  if (e.key === ' ') { e.preventDefault(); play(!state.playing); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (state.playing) play(false); seek(state.t + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30)); drawPlayhead(true); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); noteHere(); }
  else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); vol.muted = !vol.muted; applyVolume(); }
  else if (e.key === 'c' || e.key === 'C') { e.preventDefault(); toggleCaption(); }
  else if (e.key === 'Escape') { state.draft = ''; setSel(null); }
});
window.addEventListener('resize', () => { fitPlayer(); drawTimeline(); });

(async function start() {
  try {
    await refreshFilm();
    await Promise.all([refreshNotes(), refreshFlags()]);
    drawComposer();
    const want = location.hash.slice(1);
    setView(VIEWS.some(([id]) => id === want) ? want : 'review');
    requestAnimationFrame(tick);
    const es = new EventSource('/_c/api/events');
    es.onmessage = (e) => {
      const { what } = JSON.parse(e.data);
      if (what === 'review') { refreshNotes().catch(() => {}); refreshFlags().catch(() => {}); refreshFilm().catch(() => {}); }
      else if (what === 'film' && !watchJob.id) refreshFilm(true).catch(() => {});
    };
  } catch (e) { fail(e); }
})();
