"""Make one long bed from one music take by looping its steady middle, for long narrated films.

Only for long pieces where the music sits under continuous narration (RULES.md, Music). Short, music-forward films keep their take untouched.

How: beat-track the take, find the bar phase, then choose two bar lines A < B whose surroundings sound
alike. The bed is the take from its start to B, then A..B again as many times as needed, each join an
equal-power crossfade about one beat long, with B nudged by a few milliseconds so the waveforms line up.
The take's own intro is heard once and its ending is left out (the mix fades the tail under the end card).
When the film's cues exist, joins that fall inside a spoken line (where the bed is ducked) are preferred.

usage (cwd = the film folder):  python <kit>/tools/loop_music.py build/music/bed_a.mp3 <filmSeconds>
writes build/music/bed_a_loop.wav and build/music/bed_a_loop.json (the loop points and join times)
"""
import json
import os
import re
import sys

import librosa
import numpy as np
import soundfile as sf

src, need = sys.argv[1], float(sys.argv[2])
SR = 48000
y, _ = librosa.load(src, sr=SR, mono=False)
if y.ndim == 1:
    y = np.stack([y, y])
mono = y.mean(axis=0)
dur = len(mono) / SR

# beats, then which of the four phases is the downbeat (the one with the most onset energy)
hop = 512
env = librosa.onset.onset_strength(y=mono, sr=SR, hop_length=hop)
tempo, bf = librosa.beat.beat_track(onset_envelope=env, sr=SR, hop_length=hop, units='frames')
tempo = float(np.atleast_1d(tempo)[0])
beats = librosa.frames_to_time(bf, sr=SR, hop_length=hop)
phase = int(np.argmax([env[bf[p::4]].mean() for p in range(4)]))
bars = beats[phase::4]
bar_len = float(np.median(np.diff(bars)))

# what the music sounds like around each bar line: harmony and timbre over the two bars after it and the bar before
chroma = librosa.feature.chroma_cqt(y=mono, sr=SR, hop_length=hop)
mfcc = librosa.feature.mfcc(y=mono, sr=SR, hop_length=hop, n_mfcc=13)
rms = librosa.feature.rms(y=mono, hop_length=hop)


def feat(t0, t1):
    a, b = librosa.time_to_frames([max(0, t0), max(0.05, t1)], sr=SR, hop_length=hop)
    b = max(b, a + 1)
    v = np.concatenate([chroma[:, a:b].mean(axis=1), mfcc[1:, a:b].mean(axis=1) / 50.0, rms[:, a:b].mean(axis=1) * 10])
    return v / (np.linalg.norm(v) + 1e-9)


def alike(a, b):  # how well the music just before and after bar line a matches that around bar line b
    return float(0.65 * feat(a, a + 2 * bar_len) @ feat(b, b + 2 * bar_len) + 0.35 * feat(a - bar_len, a) @ feat(b - bar_len, b))


# spoken lines, if the film has been timed: a join inside one is under ducked music
voice = []
if os.path.exists('assets/cues.js'):
    m = re.search(r'window\.CUES\s*=\s*(\{.*\})', open('assets/cues.js').read(), re.S)
    if m:
        voice = [(l['s'] + 0.3, l['e'] - 0.3) for l in json.loads(m.group(1))['lines'].values()]


def joins_for(a, b):
    out, t = [], b
    while t < need + 2:
        out.append(t)
        t += b - a
    return out


def under_voice(ts):
    return sum(any(s <= t <= e for s, e in voice) for t in ts) / max(1, len(ts)) if voice else 1.0


OUTRO, MIN_LOOP = 12.0, 32.0  # keep clear of the take's ending; loop at least this many seconds
cands = []
for i, a in enumerate(bars):
    if a < 4 * bar_len:
        continue
    for b in bars[i + 1:]:
        n = round((b - a) / bar_len)
        if b > dur - OUTRO or b - a < MIN_LOOP or n % 4:
            continue
        cands.append((alike(a, b), a, b, n))
if not cands:
    sys.exit(f'{src}: no loop of {MIN_LOOP:.0f}s or more found in a {dur:.0f}s take')
best = max(c[0] for c in cands)
# among the near-best matches: joins under narration first, then the longest loop (fewest joins)
pool = [c for c in cands if c[0] >= best - 0.004]
score, A, B, nbars = max(pool, key=lambda c: (round(under_voice(joins_for(c[1], c[2])), 2), c[2] - c[1], c[0]))

# line B up with A to the sample: slide B within ±40 ms for the best match of the two bars that follow each
a0, win, lag = int(A * SR), int(2 * bar_len * SR), int(0.04 * SR)
lo = librosa.resample(mono, orig_sr=SR, target_sr=4000)
k = SR // 4000
ra = lo[a0 // k:(a0 + win) // k]
b0 = int(B * SR)
shifts = range(-lag // k, lag // k + 1)
corr = [float(ra @ lo[b0 // k + s:b0 // k + s + len(ra)]) if b0 // k + s + len(ra) <= len(lo) else -1e9 for s in shifts]
b0 += list(shifts)[int(np.argmax(corr))] * k
B = b0 / SR

# build: start..B, then A..B again and again, crossfading over about one beat centred on each join
xf = int(min(60.0 / tempo, 0.6) * SR) // 2 * 2
h = xf // 2
t = np.linspace(0, np.pi / 2, xf)
fo, fi = np.cos(t), np.sin(t)
out = y[:, :b0 + h].copy()
joins = []
while out.shape[1] / SR < need + 3:
    joins.append(round((out.shape[1] - h) / SR, 3))
    seg = y[:, a0 - h:b0 + h].copy()
    out[:, -xf:] = out[:, -xf:] * fo + seg[:, :xf] * fi
    out = np.concatenate([out, seg[:, xf:]], axis=1)

dst = re.sub(r'\.(mp3|wav)$', '_loop.wav', src)
sf.write(dst, out.T, SR, subtype='PCM_16')
info = {'file': dst, 'source': src, 'tempo': round(tempo, 2), 'bar_s': round(bar_len, 3), 'loop': [round(A, 3), round(B, 3)], 'loop_bars': int(nbars),
        'match': round(score, 4), 'crossfade_s': round(xf / SR, 3), 'joins': joins, 'joins_under_voice': round(under_voice(joins), 2), 'length': round(out.shape[1] / SR, 2)}
json.dump(info, open(dst.replace('.wav', '.json'), 'w'), indent=1)
print(json.dumps(info))
