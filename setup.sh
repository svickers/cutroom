#!/bin/bash
# One-time setup for a Mac: the tools cutroom needs, a Python environment for the audio scripts, and
# where the API key goes. Safe to run again; it only adds what is missing.
#
#   cutroom setup            (or: bash setup.sh)
#   cutroom setup --check    say what is missing, change nothing
set -u
HOME_DIR="${CUTROOM_HOME:-$HOME/.cutroom}"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
say() { printf '%s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

if [ "$(uname -s)" != "Darwin" ]; then say "This setup script is for macOS. On another system install Node 24+, ffmpeg and Python 3.10+ yourself, then run it again with those in place."; fi

need_brew=()
node_ok=0; have node && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 24 ] && node_ok=1
[ $node_ok = 1 ] && say "✓ Node $(node -v)" || { say "✖ Node 24 or newer"; need_brew+=(node); }
have ffmpeg && say "✓ ffmpeg" || { say "✖ ffmpeg"; need_brew+=(ffmpeg); }
py=""; for c in python3.13 python3.12 python3.11 python3.10 python3; do
  if have "$c" && "$c" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)' 2>/dev/null; then py="$c"; break; fi
done
[ -n "$py" ] && say "✓ Python ($("$py" --version 2>&1))" || { say "✖ Python 3.10 or newer"; need_brew+=(python@3.12); }

if [ ${#need_brew[@]} -gt 0 ]; then
  if [ $CHECK = 1 ]; then say "Would install with Homebrew: ${need_brew[*]}"
  elif have brew; then say "Installing with Homebrew: ${need_brew[*]}"; brew install "${need_brew[@]}" || { say "Homebrew could not install everything; fix that and run setup again."; exit 1; }
  else say "Homebrew is not installed, so these could not be added: ${need_brew[*]}"; say "Install Homebrew from https://brew.sh, then run setup again."; exit 1; fi
  [ -z "$py" ] && for c in python3.12 python3; do have "$c" && py="$c" && break; done
fi

venv="$HOME_DIR/venv"
if "$venv/bin/python" -c 'import numpy, scipy, librosa, soundfile' 2>/dev/null; then say "✓ Python audio environment ($venv)"
elif [ $CHECK = 1 ]; then say "✖ Python audio environment (would be created at $venv)"
else
  say "Creating the Python audio environment at $venv (a minute or two)…"
  mkdir -p "$HOME_DIR"
  [ -x "$venv/bin/python" ] || "$py" -m venv "$venv" || { say "Could not create $venv"; exit 1; }
  "$venv/bin/python" -m pip install --quiet --upgrade pip && "$venv/bin/python" -m pip install --quiet numpy scipy librosa soundfile || { say "Could not install the Python packages."; exit 1; }
  say "✓ Python audio environment ($venv)"
fi

envfile="$HOME_DIR/env"
if [ -n "${OPENROUTER_API_KEY:-}" ] || { [ -f "$envfile" ] && grep -q '^OPENROUTER_API_KEY=..*' "$envfile"; }; then say "✓ OpenRouter key"
elif [ $CHECK = 1 ]; then say "✖ OpenRouter key (goes in $envfile)"
elif [ -t 0 ]; then
  say "Voice, music and word timings are paid calls through OpenRouter and need a key."
  printf 'Paste your OpenRouter key (it will not be shown), or press Return to skip: '
  read -rs k; printf '\n'
  if [ -n "$k" ]; then mkdir -p "$HOME_DIR"; ( umask 077; printf 'OPENROUTER_API_KEY=%s\n' "$k" > "$envfile" ); say "✓ Key saved to $envfile (readable only by you)"
  else say "Skipped. Reviewing and building films works without it; add OPENROUTER_API_KEY=... to $envfile before recording voice or music."; fi
else
  say "✖ OpenRouter key: add a line OPENROUTER_API_KEY=... to $envfile, or run \"cutroom setup\" in a terminal to be asked for it."
fi
