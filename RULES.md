# Standing rules

These hold for every film made with cutroom. A project's own instructions (its `CLAUDE.md`, a
`RULES.md` beside its films, or the person's saved preferences) add to them and win where they differ.

## Voice

- Record lines with no lead word. Trim only silence, then screen each take's start with `presound.py`
  (the cutroom steps do this) and do not use a take it flags.
- A model cannot verify pronunciation, and neither can a transcript. When a word is respelled for the
  voice (`say` in `copy/script.mjs`), tell the reviewer to listen to it.
- The first line starts about a second in, not on the first frame.

## Music

- Never cut, splice, filter or re-order a generated take to fix it. If a take has an odd sound or
  does not fit, use another take or generate a new one.
- Short pieces (under about a minute): one take, used whole from its first sample. A fade of the tail
  under the end card is fine. Fit the visuals to the music, on beat-tracked times.
- Long narrated pieces (several minutes): one take may be looped at beat-matched joins placed under
  narration (`loop_music.py`). If a join is audible, try another take.
- Music prompts ask for the full groove from 0 s on a clear downbeat: no intro, pickup or count-in.

## Money

- Voice, music and word timings are paid calls. Say so before running one, except for the takes a
  review note plainly asks for. Nothing at the board or style stage costs money.

## Rules for one brand, client or series

They do not live here. Keep them in a `RULES.md` in the folder the films are in (or a group folder
above a film); every cutroom skill reads the nearest ones. The look is kept the same way, in `_kit/`
beside the films: `_kit/film/` holds the files a new film starts with, `_kit/STYLE.md` describes the
look in words. When the reviewer states a preference that should hold for later films, offer to add
it to that `RULES.md`; do not add it without their yes.
