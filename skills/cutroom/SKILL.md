---
name: cutroom
description: Open, stop or list the cutroom review page for a HyperFrames film, start a brand-new film project in the current folder, or set this machine up for cutroom. Use when asked to "/cutroom <film>", "/cutroom stop", "/cutroom list", "/cutroom new <name> <brief>", "/cutroom setup", to open or launch cutroom, to stop the cutroom servers, or to start a new video or film project.
---

# Cutroom

`cutroom` in the commands below is the plugin's command: `${CLAUDE_PLUGIN_ROOT}/bin/cutroom`. Use that
full path if a plain `cutroom` is not found. Run it from the folder the person is working in; films can
live in any folder.

The first word of the argument picks the action:

| Argument | Action |
|---|---|
| `<film>` | open that film (below) |
| *(nothing)* | open the film this conversation is about; if there is none, run `cutroom films` and `cutroom list`, and ask |
| `list` | `cutroom list`, and report the addresses |
| `stop` | `cutroom stop`: stops every cutroom and its preview |
| `stop <film>` | `cutroom stop <film>`: stops that one only |
| `new <name> [brief]` | start a new film project (below) |
| `setup` | get this machine ready (last section) |

A film is named by its project folder (`holiday-recap`), its film folder (`holiday-recap/film`) or a
full path. A series can be kept together up to two folders down (`tutorials/getting-started/first-project`);
such a film can still be opened by its own name when no other film shares it. The person may type a
name loosely ("holiday recap"): match it to a folder from `cutroom films`. If two could match, ask.

## Open

Start it as a background command; it keeps running until stopped:

```bash
cutroom <film>
```

It picks free ports, starts the film's HyperFrames preview and opens the page in the browser. If that
film is already open it prints the existing address and exits, which is not an error. Read the first
lines of output and tell the person the `cutroom:` address. Nothing else is needed.

Do not pass `--port` or `--hf-port` unless asked. Do not stop a cutroom that is running for another film.

If the command fails because Node, ffmpeg or the Python environment is missing, go to Setup.

## Stop

Report each line the command prints (`stopped: <film>`). "Stop all cutrooms", "kill the servers" and the
like mean `stop` with no film. It also stops ones the person started in a terminal.

## New film

`/cutroom new <name> [brief]` means: set the project up and take it to the first review point without
asking for setup details. The person should only have to say what the film is about.

1. **Name.** Turn the name into a folder name (lower-case, dashes: "Holiday Recap" → `holiday-recap`).
   If that folder exists, say so and stop. A film that belongs to a series kept in a group folder is
   named `<group>/<slug>` or `<group>/<series>/<slug>`.
2. **Scaffold.** `cutroom new <slug>` in the current folder (`--in <folder>` for another). This creates
   `<slug>/film/` from the template, with placeholder timing, at stage `board`. If the folder (or a group
   folder above the film) has a house kit, `_kit/film/`, its look and voice are laid over the template
   and the command prints `house kit: <path>`.
3. **Brief.** Write `<slug>/BRIEF.md`: the person's words as given, then the settings in use. Unless they
   said otherwise, the settings are:
   - Sizes: 4:5 (1080×1350) as the working size, with a 9:16 cut at render. A piece they call an
     explainer, training video, long-form or YouTube is 16:9 (1920×1080); set that size in `index.html` now.
   - Length: 20 to 30 seconds for a social piece; as long as the script needs for an explainer.
   - Voice: the house kit's, else the template default. Music: none until the polish stage.
   - Review: every stage in the cutroom page; notes come back through the `fix-notes` skill.
4. **Get ready.** Before writing anything, read: the `film-workflow` skill (the order of work),
   `<slug>/film/CLAUDE.md` (the files and scripts), the `hyperframes` skill, `${CLAUDE_PLUGIN_ROOT}/RULES.md`
   (standing rules on voice, music and copy), and whatever rules the project itself keeps (its
   `CLAUDE.md`, a `RULES.md` beside the films or in a group folder above this one, `_kit/STYLE.md` when
   there is a house kit, saved preferences). If other skills in this session
   cover the film's facts or brand voice, use them. If the brief names an earlier film as the model,
   read that film's script and one scene first.
5. **Ask only what blocks the script.** If there is no brief, ask what the film is about and who it is
   for, then go on. Do not ask about sizes, voice, music, tools or folders; the settings above stand
   until the person changes them. A missing fact the script depends on (a number, a product name, a
   claim) is worth one question; batch such questions into one message.
6. **Board stage.** Follow `film-workflow` → Board: write `copy/script.mjs`, then from the film folder
   `cutroom kit nominal.mjs`, `cutroom kit place.mjs`, add a host and a stub scene file per chapter, and
   `cutroom kit storyboard.mjs`.
7. **Open it.** Start cutroom for the new film (Open, above) and ask the person to read the Board tab
   and leave notes on the cards.

Stop there. Do not build style options, record voice, generate music or render until the board has been
read: those are the next stages in `film-workflow`, each with its own go-ahead. Nothing in this setup
costs money.

## Setup

For a machine that has not run cutroom before (macOS only for now).

1. `cutroom doctor` reports what is present: Node 24+, ffmpeg, the Python audio environment, and
   whether an OpenRouter key was found. If everything is ticked, say so and stop.
2. Tell the person what is missing, then run `cutroom setup`. It installs Node and ffmpeg with Homebrew
   if needed and creates the Python environment in `~/.cutroom/venv`. This can take a few minutes.
3. **The key.** Voice, music and word timings are paid calls through OpenRouter. Never ask the person to
   paste the key into the chat, and never read, print or write it yourself. Ask them to do one of:
   - run `cutroom setup` in their own terminal, which asks for the key without showing it, or
   - add a line `OPENROUTER_API_KEY=...` to `~/.cutroom/env` themselves.
   Reviewing and building films works without a key; only the paid audio steps need it.
4. The `hyperframes` plugin's skills are needed to write scenes. If no `hyperframes` skill is listed in
   this session, tell the person to install that plugin; do not install it for them.
