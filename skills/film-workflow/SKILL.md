---
name: film-workflow
description: The standard order of work for a new HyperFrames film, from scaffold to final render, using the cutroom page for review at every stage. Use when starting a new video project, when asked what the next step on a film is, or when a film's stage in review/state.json needs moving on.
---

# Making a film with the cutroom

Every new film follows the same five stages. The reviewer looks at something real at each one, so
nothing expensive is built on a guess. The stage is kept in `<film>/review/state.json` and shown at the
top of the cutroom page; move it on when a stage is done.

`cutroom` in the commands below is the plugin's command: `${CLAUDE_PLUGIN_ROOT}/bin/cutroom`. Use that
full path if a plain `cutroom` is not found.

| Stage | What gets made | What the reviewer does in the page |
|---|---|---|
| `board` | script and scene list | reads the Board tab, leaves notes on cards |
| `style` | the key scene in three looks | picks one on the Styles tab |
| `draft` | every scene, scratch voice, borrowed music | watches, marks ranges, sends notes |
| `polish` | final voice and music, fixes | reviews flags, picks takes, sends notes |
| `final` | rendered masters | watches the files |

## Start

```bash
cutroom new <slug>
cutroom <slug>
```

The `cutroom` skill's `new <name> <brief>` does both and carries on through the Board stage below.

`cutroom new` copies the film template to `<slug>/film/` in the current folder, with placeholder timing.
The pipeline scripts ship with the plugin and run as `cutroom kit <script>` from the film folder;
`<slug>/film/CLAUDE.md` lists them. Read the `hyperframes` skill before
writing compositions.

## Board

1. Write `copy/script.mjs`: every spoken line and one chapter per scene.
2. `cutroom kit nominal.mjs` and `cutroom kit place.mjs` (from the film folder) for placeholder timing.
3. Add a scene host per chapter to `index.html`. Scene files can be empty stubs for now.
4. Ask the reviewer to read the Board tab. Notes they leave come through the `fix-notes` skill.

Do not record voice or generate music at this stage.

## Style

If the film started from a house kit (`_kit/` beside the films, with `STYLE.md`) and the reviewer has not
asked for a new look, there is nothing to choose: read `STYLE.md`, set `"stage": "style"`, build all
scenes in that look and go on to Draft.

Otherwise run the `style-options` skill. Stop and wait for the pick. Then build all scenes in the picked look.

## Draft

```bash
cutroom draft <slug>/film
```

One scratch take per line in the default voice, a borrowed music bed (from a film beside this one, else the one that ships with cutroom), real timing. It
costs a few cents and no music is generated. The reviewer watches the draft in the Review tab and sends
notes; fix them with the `fix-notes` skill. The draft is where script, pacing and scene order get settled. Get
the reviewer's word that they are before moving on, because final voice is recorded against this script.

## Polish

1. Final voice: `cutroom record <slug>/film --takes 3` (or the reviewer switches voice in
   the Audio tab first).
2. Music: write `music_prompts/bed.txt` for this film (full groove from 0 s, no pickup intro), then
   `cutroom music <slug>/film` two or three times. The reviewer picks a take by ear in the
   Audio tab. Takes are used whole.
3. Set `"stage": "polish"`. The reviewer presses Check, confirms or dismisses flags, picks takes, and
   sends notes. Repeat `fix-notes` until the batch comes back clean.

## Final

Only when the reviewer says so. From the film folder, for each format:

```bash
cutroom kit format.mjs 4x5
npx --yes hyperframes@0.9.20 render -q delivery -o ../dist/<slug>-4x5.mp4
```

Then `cutroom kit srt.mjs > ../dist/captions.srt` for captions. Leave the project on `4x5` and set `"stage": "final"`.

Then, if the folder has no house kit yet, or this film's look moved on from it, ask once whether to keep
this look for the next films. On a yes: `cutroom keep <slug>/film`, then write or update `_kit/STYLE.md`
(type, colour, layout, how data is drawn, motion, end card, voice and music character; short, concrete,
with the actual values) next to what it copied.

## Rules that hold at every stage

- The cutroom page is the reviewer's view; Claude Code is the only chat. Never ask them to describe a
  moment in words when they can mark it.
- Paid steps (voice, music, word timings) are named as paid before they run, except the takes a review
  note plainly asks for.
- `${CLAUDE_PLUGIN_ROOT}/RULES.md` holds the standing voice, music and copy rules, and the project may keep
  its own. Read them before writing copy or touching sound.
