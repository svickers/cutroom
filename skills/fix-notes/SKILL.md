---
name: fix-notes
description: Work through the open review notes a person left in the cutroom page for a HyperFrames film (review/notes.json), fix each one, and mark it resolved or skipped so the page shows the result. Use when asked to fix notes for a film ("/fix-notes <film dir>"), to fix the cutroom notes, or to act on a batch of review notes.
---

# Fixing a batch of cutroom notes

The cutroom page lets the reviewer mark time ranges on the film and
write what is wrong. The notes are in `<film>/review/notes.json`. Your job is to fix every open one and
write back what you did, so the page can show before and after.

The argument is the film folder (for example `holiday-recap/film`). `cutroom` in the commands below is the plugin's command: `${CLAUDE_PLUGIN_ROOT}/bin/cutroom`. Use that full path if a plain `cutroom` is not found. If none is given and only
one film has open notes, use that one; otherwise ask which.

## 1. Read the batch

Read `<film>/review/notes.json`. Work on notes with `"status": "open"`. Each has:

| Field | Meaning |
|---|---|
| `s`, `e` | the time range in seconds on the film's timeline |
| `kind` | `looks`, `sound`, `words` or `other` |
| `text` | what the reviewer wrote; this is the instruction |
| `scene` | the scene id, so the file is `compositions/<scene>.html` |
| `lines` | voice line ids (`l04`) the range touches, defined in `copy/script.mjs` |
| `frame` | a still of the film at the middle of the range, taken when the note was written |
| `flag` | set when the note came from an automatic check: `code` names the check |

Look at every note's `frame` before changing anything (Read the image). Read
`<film>/CLAUDE.md` for how the film is built, and the `hyperframes` skill before editing a composition.

Group the notes by scene file and by kind, and plan the batch as a whole: two notes on one scene are one
edit, and a `words` change can move the timing that a `looks` note depends on. Do words first, then
sound, then looks.

If a note is unclear, or two notes contradict each other, do not guess: mark it `skipped` with the
question in `resolution`, and carry on with the rest.

## 2. Fix by kind

**Looks** (overlap, clipped text, spacing, timing of an element): edit `compositions/<scene>.html`
(and `compositions/_shared.css`, then `cutroom kit inline_css.mjs` from the film folder, when the shared look changes). Take a frame at the
note's midpoint to confirm the fix before moving on (step 3 shows how).

**Words** (script or on-screen copy): on-screen copy is edited in the scene (or the film's copy file if
it has one). A spoken line is edited in `copy/script.mjs`, then that line is re-recorded as below.

**Sound**, by what the note says:

- *A blip, "eh", breath or click before a line*, or *a bad read*: record more takes of that line and pick
  a clean one. `cutroom takes <film> <lineId> 3` adds takes without touching the old ones
  and screens them for pre-sounds. Set `best` for the line in `build/vo/picks.json` to a take that is
  not flagged, then `cutroom rebuild <film> --stt <lineId>`.
- *Mispronounced word*: add or change the line's `say` respelling in `copy/script.mjs`, then record takes
  as above. A model cannot verify pronunciation; say in the resolution that the reviewer must listen.
- *Wrong voice*: do not re-record everything on your own. Mark the note `skipped` and point to the Audio
  tab, where the reviewer can audition voices and switch.
- *Odd sound in the music, or the music does not fit*: never cut, splice, loop or filter a music take.
  Switch to another existing take (`cutroom rebuild <film> --music <bed file>`) or generate
  one (`cutroom music <film>`, paid) and switch to it. The reviewer has to pick by ear, so
  if no existing take is an obvious choice, mark the note `skipped` and say which takes exist.
- *Levels, ducking, gaps between lines*: `audio_cfg.json`, then `cutroom rebuild <film>`.

Recording takes and music costs money (cents per take). Fixing a note the reviewer wrote is the
go-ahead for the takes that note needs; do not record beyond that.

The standing rules apply to every fix: read `${CLAUDE_PLUGIN_ROOT}/RULES.md`, and any rules the project
itself keeps (a `RULES.md` beside the films or in a group folder above this one), before a sound or
words change. When a note states a preference that reads as standing ("never", "always", "from now on",
or the same correction a second time), fix it here and, in your report, offer to add it to that
`RULES.md`. Add it only on a yes.

## 3. Check, then write back

After the edits:

1. `cutroom check <film>`. New errors
   or warnings in a scene you touched are yours to fix before you report.
2. For each note you fixed, save an "after" still at the same moment:

   ```bash
   cutroom frame <film> <midpoint> <film>/review/frames/<id>_after.jpg
   ```

   The page must be open for that film (`cutroom <film>` starts it). If timing changed, use the moment that now shows the same thing. Look at the
   still: if the problem is still there, the note is not resolved.
3. Update each note in `review/notes.json`, changing only these fields:
   - `status`: `resolved` or `skipped`
   - `resolution`: one or two plain sentences on what changed, or why it was skipped and what you need
   - `before`: the note's original `frame` path; `after`: `review/frames/<id>_after.jpg`
   - if scene timing moved, update `s` and `e` so the note still sits on the same moment

Write the whole file back as valid JSON. The page updates on its own.

## 4. Report

Tell the reviewer, briefly: how many notes were resolved and how many skipped (with the open question
for each skipped one), anything they must judge by ear, and what the check now shows. Do not render
masters unless asked.
