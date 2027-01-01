# Film project (HyperFrames + the cutroom kit)

This folder is one HyperFrames film: HTML, CSS and seekable GSAP timelines that the `hyperframes` CLI
previews and renders. Read the `/hyperframes` skill before writing or changing a composition.

The pipeline scripts are **not** in this folder. They ship with the cutroom plugin and are run through
its `cutroom` command, with this folder as the current directory:

```bash
cutroom kit nominal.mjs
cutroom kit build_audio.py
```

`cutroom kit <script> [args]` picks the right interpreter (Node, or the Python environment that
`cutroom setup` made) and works on the film in the current directory. If `cutroom` is not found, the
cutroom skill gives its full path. Below, `K` stands for `cutroom kit`.

## Where things are

- `copy/script.mjs`: every spoken line (`LINES`) and one entry per scene (`CHAPTERS`). Edit words here only.
- `index.html`: the root composition; one host `<div>` per chapter, plus the `<audio id="mix">` line.
- `compositions/<chapter id>.html`: one scene each. Markup in `<template>`, one paused GSAP timeline
  registered on `window.__timelines`, tweens placed with `FILM.at(scene, line, word)` from `assets/lib.js`.
- `compositions/_shared.css`: the shared look. After editing it run `K inline_css.mjs`.
- `assets/cues.js` and `build/timeline.json`: timing, written by `nominal.mjs` (placeholder) or
  `build_audio.py` (real). Never edit by hand.
- `audio_cfg.json`: gaps, levels and the music tempo. `music_prompts/<name>.txt`: music prompts.
- `review/`: the cutroom's state, notes and flags.

## Order of steps

1. **Copy.** Edit `copy/script.mjs`, then `K nominal.mjs` and `K place.mjs` (placeholder timing,
   so scenes can be built before any audio). `K storyboard.mjs` writes `../storyboard.md`.
2. **Scenes.** Add a host in `index.html` and a file in `compositions/` for each chapter; `K place.mjs`.
3. **Voice** (costs money). `K vo.mjs 3` (no lead word; `VOICE=<name>` for another voice, `VO_FROM=<n>` to add takes without overwriting),
   `K trim_plain.mjs`, `K presound.py build/vo/trim_*.wav` (drop takes it flags),
   `K pick_takes.mjs`, then for each picked take `K stt.mjs build/vo/<take> > build/vo/words/<id>.json`.
4. **Music** (costs money). `K music.mjs bed build/music/bed_<letter>` for a few takes, then
   `K pick_music.mjs <seconds>` (add a take's file name to choose one by ear). A take is used whole: never edit or splice it. If none fits, generate more.
5. **Mix.** `K build_audio.py`, then `K check_audio.py`. The mix step times each script word from the transcript word
   it matches, so a number or compound the transcript split needs no fixing. `K align_words.py` lists words a take's
   transcript has that the script does not (`cutroom check` flags them).
6. **Timing.** `K place.mjs`.
7. **Check.** `npm run check`, then look at frames (`npx hyperframes snapshot --at <seconds>`).
8. **Render.** For each format: `K format.mjs <4x5|9x16>` then `npm run render`. Leave the project on `4x5`.
9. **Captions file.** `K srt.mjs > ../dist/captions.srt`.

Review happens in the cutroom: `cutroom .` from this folder (or `/cutroom <film>` in Claude Code).
The usual way through these steps is the `film-workflow` skill, which wraps voice, music and mix in single commands
(`cutroom draft`, `cutroom record`, `cutroom music`, `cutroom rebuild`).

## Rules

- Every timed element needs `data-start` and a duration, and `class="clip"`.
- Each composition registers one paused timeline on `window.__timelines["<composition id>"]`.
- Deterministic only: no `Date.now()`, no `Math.random()`, no network fetches.
- Voice-over is recorded with no lead word. Music takes are never spliced; the full groove starts at 0 s.
- After any change to a composition run `npm run check` and look at the frames you changed.
