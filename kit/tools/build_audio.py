"""Build the soundtrack and the real cue file for the film in the current folder (or FILM_ROOT).

- Places the picked VO takes in script order: lead_in, then `gap` between lines and `chapter_gap` before a
  chapter's first line (copy/script.mjs CHAPTERS)
- Lays ONE music take (build/music/pick.json) whole from its first audible sample at t=0: never spliced or
  bar-cut; only a tail fade over the last `fade` seconds under the end card. Refuses a take that is too short.
- Ducks the music under the voice, masters to -14 LUFS / -1.5 dBTP
- Writes audio/mix.wav, audio/mix.m4a, assets/cues.js, build/timeline.json, build/music/placement.json
Needs build/vo/picks.json, build/vo/words/<id>.json for each line, build/music/pick.json and audio_cfg.json.
usage (cwd = the film folder): cutroom kit build_audio.py
"""
import json, os, subprocess, sys
import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from align_words import align, speech
from film import ROOT, audio_cfg, load_script

B = lambda *p: os.path.join(ROOT, 'build', *p)
SR = 48000
cfg = audio_cfg()
r3 = lambda x: round(float(x), 3)

def run(*a): subprocess.run(a, check=True)
def load(path, ch=2):
    tmp = B('tmp_load.wav')
    run('ffmpeg', '-v', 'error', '-y', '-i', path, '-ar', str(SR), '-ac', str(ch), '-c:a', 'pcm_f32le', tmp)
    return sf.read(tmp, dtype='float32', always_2d=True)[0]
def db(x): return 10 ** (x / 20)

script = load_script()
LINES, CHAPTERS = script['lines'], script['chapters']
firsts = {c['firstLine'] for c in CHAPTERS}

# ------------------------------------------------------------------ VO
picks = json.load(open(B('vo', 'picks.json')))
VO_CHAIN = ('highpass=f=70,equalizer=f=200:t=q:w=1.2:g=1.5,equalizer=f=350:t=q:w=1.4:g=-2,'
            'equalizer=f=3000:t=q:w=1.2:g=2,equalizer=f=8000:t=h:w=0.7:g=2.5,'
            'acompressor=threshold=-22dB:ratio=3:attack=5:release=90:makeup=4,deesser=i=0.3')
cues, placed, t = {'lines': {}}, [], cfg['lead_in']
for k, line in enumerate(LINES):
    i = line['id']
    if k: t += cfg['chapter_gap'] if i in firsts else cfg['gap'].get(i, cfg['gap']['default'])
    src = B('vo', picks[i]['takes'][picks[i]['best']])
    out = B('vo', f'proc_{i}.wav')
    run('ffmpeg', '-v', 'error', '-y', '-i', src, '-af', VO_CHAIN, '-ar', str(SR), '-ac', '1', out)
    x = load(out, 1)[:, 0]; placed.append((t, x)); dur = len(x) / SR
    words = json.load(open(B('vo', 'words', f'{i}.json')))['words']
    # cue words are the script's own words (scenes cue on them by text), timed by the Whisper words they match
    # (align_words.py) and clamped inside the line. Pauses are read from the take before the processing above.
    raw, raw_sr = sf.read(src, dtype='float32', always_2d=True)
    try: times = align(line['text'], words, speech(raw[:, 0], raw_sr), dur)
    except ValueError as err: sys.exit(f'{i}: {err}. Run stt.mjs again on {os.path.relpath(src, ROOT)}.')
    cw, prev = [], t
    for sw, (a, b) in zip(line['text'].split(), times):
        ws_ = min(max(t + a, prev), t + dur)
        we_ = min(max(t + b, ws_), t + dur)
        cw.append({'w': sw, 's': r3(ws_), 'e': r3(we_)}); prev = ws_
    cues['lines'][i] = {'s': r3(t), 'e': r3(t + dur), 'words': cw}
    t += dur
vo_end = t
total = r3(vo_end + cfg['tail'])
N = int(total * SR)
vo = np.zeros(N, np.float32)
for s, x in placed:
    a = int(s * SR); vo[a:a + len(x)] += x[: N - a]

# ------------------------------------------------------------------ music: one take, whole, never spliced
pick = json.load(open(B('music', 'pick.json')))
m = load(os.path.join(ROOT, pick['file']), 2)
off = int(pick['offset'] * SR)
m = m[off:]
if len(m) < N:
    sys.exit(f"music take {pick['file']} is {len(m)/SR:.1f}s after its offset; the film needs {total:.1f}s. Pick or generate a longer take; never splice.")
m = m[:N].copy()
fade = int(cfg['fade'] * SR)
m[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None] ** 2
# duck under the voice: envelope of the VO, held and smoothed
env = maximum_filter1d(np.abs(vo), size=int(0.25 * SR))
env = uniform_filter1d(env, size=int(0.3 * SR))
duck = np.where(env > 0.01, db(cfg['duck_db']), 1.0).astype(np.float32)
duck = uniform_filter1d(duck, size=int(0.25 * SR))
mix = m * db(cfg['music_db']) * duck[:, None] + (vo * db(cfg['vo_db']))[:, None]
json.dump({'music_segments': [{'file': pick['file'], 'src': r3(pick['offset']), 'dst': 0.0, 'length': r3(N / SR)}],
           'vo_end': r3(vo_end), 'total': total}, open(B('music', 'placement.json'), 'w'), indent=1)

# ------------------------------------------------------------------ master
os.makedirs(os.path.join(ROOT, 'audio'), exist_ok=True)
sf.write(B('premaster.wav'), mix, SR, subtype='FLOAT')
run('ffmpeg', '-v', 'error', '-y', '-i', B('premaster.wav'), '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:linear=true',
    '-ar', str(SR), '-c:a', 'pcm_s16le', os.path.join(ROOT, 'audio', 'mix.wav'))
run('ffmpeg', '-v', 'error', '-y', '-i', os.path.join(ROOT, 'audio', 'mix.wav'), '-c:a', 'aac', '-b:a', '256k',
    os.path.join(ROOT, 'audio', 'mix.m4a'))

# ------------------------------------------------------------------ cues (same shape as nominal.mjs)
lead = 0.6
starts = [0.0 if k == 0 else r3(max(0, cues['lines'][c['firstLine']]['s'] - lead)) for k, c in enumerate(CHAPTERS)]
cues['scenes'] = [{'id': c['id'], 's': starts[k], 'e': starts[k + 1] if k + 1 < len(CHAPTERS) else total} for k, c in enumerate(CHAPTERS)]
cues['total'] = total
cues['music'] = {'bpm': pick.get('bpm'), 'beats': pick.get('beats', [])}
open(os.path.join(ROOT, 'assets', 'cues.js'), 'w').write('window.CUES=' + json.dumps(cues) + ';\n')
json.dump(cues, open(B('timeline.json'), 'w'), indent=1)
print(f'mix {total:.2f}s, vo ends {vo_end:.2f}s, music {pick["file"]} from {pick["offset"]:.2f}s')
