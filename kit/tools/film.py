"""Where the film is. Every kit script works on one film folder: FILM_ROOT if set, else the current
directory. Nothing here depends on where the kit itself lives."""
import json, os, subprocess

ROOT = os.path.abspath(os.environ.get('FILM_ROOT') or os.getcwd())


def film(*p):
    """A path inside the film folder (absolute paths pass through)."""
    return os.path.join(ROOT, *p)


def audio_cfg():
    """audio_cfg.json at the film root, else the older tools/audio_cfg.json."""
    for rel in ('audio_cfg.json', os.path.join('tools', 'audio_cfg.json')):
        if os.path.exists(film(rel)):
            return json.load(open(film(rel)))
    raise FileNotFoundError(f'no audio_cfg.json in {ROOT} (or its tools/)')


def load_script():
    """The film's copy/script.mjs: {'lines': LINES, 'chapters': CHAPTERS}."""
    return json.loads(subprocess.check_output(['node', '-e',
        "import('./copy/script.mjs').then(m=>console.log(JSON.stringify({lines:m.LINES,chapters:m.CHAPTERS})))"], cwd=ROOT))
