# Cutroom

A Claude Code plugin for making and reviewing HyperFrames films. The film plays live from its source
files on a timeline you can scrub. You mark time ranges and write what is wrong; automatic checks
pre-mark likely problems; Claude Code picks the notes up as one batch and writes back what it did. The
page has no chat of its own. Films can live in any folder.

macOS only for now.

## Install

Each person does this once, on a Mac with Claude Code:

1. Add both plugins, for every project (user scope). In a terminal:

   ```bash
   claude plugin marketplace add https://github.com/svickers/cutroom.git
   claude plugin install cutroom@cutroom --scope user
   claude plugin marketplace add https://github.com/heygen-com/hyperframes.git
   claude plugin install hyperframes@hyperframes --scope user
   ```

   Cutroom reviews and builds; the `hyperframes` plugin is what teaches Claude to write scenes.
2. In a new Claude Code session, type `/cutroom setup`. It checks for Node 24+, ffmpeg and Python,
   installs what is missing with Homebrew, and creates a Python environment for the audio scripts in
   `~/.cutroom/venv`.
3. For voice and music, an OpenRouter key. These are paid calls (cents per take). The key lives on your
   machine, never in a film folder or a chat: run `cutroom setup` in a terminal to be asked for it, or
   add a line `OPENROUTER_API_KEY=...` to `~/.cutroom/env`. Reviewing and building films works without one.

`cutroom doctor` reports what a machine has. To update later: `claude plugin update cutroom@cutroom`.

## Use

| You type in Claude Code | What happens |
|---|---|
| `/cutroom new holiday recap <what it is about>` | creates `holiday-recap/film/` in the current folder, writes the brief, drafts the script and scene list, opens the Board tab |
| `/cutroom holiday recap` | opens that film's review page |
| `/cutroom list` | what is running, and where |
| `/cutroom stop` / `/cutroom stop holiday recap` | stops every page, or one |
| `/cutroom:fix-notes holiday-recap/film` | fixes the notes you sent from the page |
| `/cutroom setup` | gets a machine ready |

If your Claude Code lists the skills with the plugin name in front, the first five are
`/cutroom:cutroom ...`.

The stages are `board → style → draft → polish → final`; the strip at the top of the page shows where
the film is and what to do next. The `film-workflow` skill has the full order; `style-options` builds
three looks of the key scene to pick from. Nothing before the draft costs money.

## The page

| Tab | What it is for |
|---|---|
| **Review** | The film, the timeline (scenes, voice lines, mix and beats, flags, notes) and the notes list. Drag the ruler to scrub. Drag across the lanes to mark a range, then type the note. `Space` plays, `N` notes at the playhead, arrows step a frame (`Shift` a second). |
| **Board** | One card per scene with its voice lines and a still. "Note on this scene" marks the whole scene. |
| **Styles** | The key scene in three looks, playing side by side. Pick one; add a mix-and-match comment. |
| **Audio** | Every take of every line (⚠ = a sound before the first word), the music takes, and voice auditions. |

**Check** runs the HyperFrames layout and craft check, the pre-sound screen on voice takes, the mix
check (loudness, peak, one unspliced music take) and looks for voice lines that run past their scene.
Findings appear on the Flags lane. Turn one into a note, or dismiss it; a dismissed flag stays gone on
the next check.

**Send notes** stamps the open notes as a batch and shows the command to run in Claude Code:

```
/cutroom:fix-notes holiday-recap/film
```

Each note comes back `resolved` (with what changed and before/after stills) or `skipped` (with the
question that blocked it). The page updates by itself.

## The command

The skills run one command, `cutroom` (`bin/cutroom`), which also works in a terminal:

```bash
cutroom <film>                       # open the review page (project name, film folder or path)
cutroom list | stop [film] | films   # running pages; stop; films under this folder
cutroom new <name> [--in <folder>]   # scaffold a film (from the folder's _kit when it has one)
cutroom keep <film> [--to <folder>]  # keep a film's look as the folder's _kit
cutroom check <film>                 # all checks → review/flags.json
cutroom draft <film>                 # one scratch take per line, borrowed music      (paid, cents)
cutroom record <film> --voice Kore   # re-record every line, two takes each           (paid)
cutroom takes <film> l04 3           # three more takes of one line                   (paid)
cutroom audition <film> l01          # one line in every voice on the roster          (paid)
cutroom music <film>                 # one more music take                            (paid)
cutroom rebuild <film> [--stt l04] [--music bed_b.mp3]   # mix, timing, quick check
cutroom frame <film> <sec> <out.jpg> # a still from the running page
cutroom kit <script> [args]          # one pipeline script, run from the film folder
cutroom setup | doctor               # install what is missing; report what is there
```

Several films can be open at once: ports are picked free, from 4400 for the page and 3141 for the
preview. Opening a film that is already open just shows its page again.

## Keeping a look and rules across films

Nothing about a brand ships with cutroom. Each folder of films keeps its own:

- `RULES.md` beside the films: standing rules on copy, names, numbers, voice. The skills read it before
  writing or fixing anything.
- `_kit/film/`: files laid over the template when a film is started there (shared css, fonts, music
  prompt). `_kit/kit.json`: the voice. `_kit/STYLE.md`: the look in words.

`cutroom keep <film>` writes `_kit/` from a film you like; Claude offers it after a style pick and at the
final stage, and offers to add a rule when a review note states one. A group folder can have its own
`_kit` and `RULES.md`; the nearest wins. To keep them out of a git repo, add the folder to
`.git/info/exclude`.

## Where things live

- `bin/cutroom`, `cli.ts`: the command.
- `server.ts`, `lib/`, `public/`: the page. Plain Node `http` and plain JavaScript; no build step, no
  packages to install.
- `check.ts`, `steps.ts`, `new.ts`: the checks, the audio steps, the scaffold.
- `kit/tools/`: the pipeline scripts (voice, music, mix, timing, captions). They act on the film in the
  current directory, or `FILM_ROOT`. `kit/template/`: what a new film starts as. `kit/voices.json`: the
  audition roster. `kit/music/draft_bed.mp3`: the plain synthesized
  bed a draft borrows when no film nearby has one (`kit/music/make_draft_bed.py` makes it).
- `kit/template/assets/fonts/`: Open Sauce, under the SIL Open Font License (`OFL.txt` there).
- `skills/`: `cutroom`, `fix-notes`, `film-workflow`, `style-options`.
- `RULES.md`: the standing voice, music and cost rules the skills read. Rules for one brand or series live beside the films (above).
- `setup.sh`: the Mac setup.
- `~/.cutroom/`: this machine's Python environment (`venv/`) and key (`env`).
- `<film>/review/`: `notes.json`, `flags.json`, `state.json`, stills in `frames/`.

Tests: `node --test "test/**/*.test.ts" "test/**/*.test.mjs"` (the audio ones need `cutroom setup` first).

## Limits

- macOS only. Windows needs changes to how the browser is opened, how servers are stopped and how
  tools are started.
- HyperFrames films only.
- Odd sounds in music and mispronounced words are not detected. Listen, and leave a note. The check does flag
  a word in a take's transcript that is not in the script ("85 percent" for "85"), but the transcript also
  mishears names, so listen before re-recording.
- The server only answers this machine, and only its own page may change anything.
- A fresh film is flagged for a missing `audio/mix.m4a` until its first draft is made.

## License

MIT; see `LICENSE`. The Open Sauce fonts in `kit/template/assets/fonts/` are under the SIL Open Font License.
