---
name: style-options
description: Build the key scene of a HyperFrames film in three different looks so the reviewer can pick one in the cutroom page's Styles tab before the rest of the film is built. Use when asked to "/style-options <film dir>", for style or look options on a film, or at the style stage of the film workflow.
---

# Three looks for one scene

Choosing a look is cheap on one scene and expensive on a finished film. Build the scene that carries the
story three ways; the reviewer picks in the cutroom page's Styles tab. `cutroom` in the commands below is the plugin's command: `${CLAUDE_PLUGIN_ROOT}/bin/cutroom`. Use that full path if a plain `cutroom` is not found.

## 1. Pick the scene

Read `<film>/copy/script.mjs` and any storyboard. Choose the scene that shows the film's main point: the
headline chart, the product moment, the reveal. Not the title card and not the end card. If the
reviewer named a scene, use that.

## 2. Make three looks that differ

Each option is a real, playable scene file: `<film>/compositions/_styles/a.html`, `b.html`, `c.html`.
Same content, same script lines, same length; different art direction. Vary at least three of:
type (family, weight, scale), colour and contrast (light, dark, a strong brand colour field), layout
(centred, left rail, full-bleed figure), how data is drawn, and how things move.

Three small variations of one idea is a failed set. A useful set is three looks a person could tell
apart from across the room.

Follow the film's `CLAUDE.md` and the `hyperframes` skill for the scene contract (markup in
`<template>`, one paused timeline on `window.__timelines`, `class="clip"` with `data-start` and
`data-duration`). Each file must stand alone: its own `<style>` block, its own composition id
(`style-a`, `style-b`, `style-c`), and a root element with `data-width`, `data-height` and
`data-duration`. Time the tweens with fixed seconds, not voice cues, so the options play before any
audio exists. Keep each between 5 and 8 seconds.

Standing rules still apply: `${CLAUDE_PLUGIN_ROOT}/RULES.md` and any the project keeps. If the project has an
established look (a house kit in `_kit/` with `STYLE.md`, earlier films beside this one, a brand guide), keep it as one of the three options, as the baseline.

## 3. Describe them

Write `<film>/compositions/_styles/styles.json`:

```json
{
  "scene": "reveal",
  "options": [
    { "id": "a", "name": "Paper and ink", "notes": "Off-white field, heavy black type, one red accent." },
    { "id": "b", "name": "Night shift", "notes": "Dark field, large numerals, bars glow in." },
    { "id": "c", "name": "Big type", "notes": "Type fills the frame; the chart is a thin strip." }
  ]
}
```

Names are two or three words. Notes say what is different, in one line.

## 4. Check each one

With the page open for the film (`cutroom <film>`), look at a frame from the middle and the end of each option:

```bash
cutroom frame <film> 3 /tmp/style-a.jpg --comp compositions/_styles/a.html
```

Fix overlaps, clipped text and anything outside the frame before handing over. Then set the stage so
the page shows where things stand: in `<film>/review/state.json` set `"stage": "style"`.

## 5. After the pick

The page writes the choice to `review/state.json` (`style`: `a`, `b` or `c`, and an optional
`style_note` such as "A, but with the type from C"). When asked to carry on:

1. Fold the picked look, adjusted by the note, into `compositions/_shared.css` and run
   `cutroom kit inline_css.mjs` from the film folder.
2. Build every scene in that look.
3. Leave `compositions/_styles/` in place; it is the record of what was offered.
4. Once the first scenes are built and the reviewer is happy with the look, offer to keep it for later
   films in this folder: `cutroom keep <film>` copies the shared css, fonts, music prompt and voice to
   `_kit/` beside the films, and you write `_kit/STYLE.md` describing the look with its real values.
