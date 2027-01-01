"""Makes draft_bed.mp3, the placeholder music a draft borrows: a plain 116 bpm groove built from sine waves and
noise, so it holds no one's recording. Full groove from the first beat, about three minutes, a held last chord.
usage: ~/.cutroom/venv/bin/python kit/music/make_draft_bed.py
"""
import os, subprocess, tempfile
import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

SR, BPM, BARS = 44100, 116, 88
BEAT = 60 / BPM
rng = np.random.default_rng(7)
N = int((BARS * 4 * BEAT + 2) * SR)
hz = lambda midi: 440 * 2 ** ((midi - 69) / 12)
secs = lambda d: np.arange(int(d * SR)) / SR
band = lambda x, f, kind: sosfilt(butter(2, f, kind, fs=SR, output='sos'), x)


def put(track, x, beat, gain=1.0):
    a = int(beat * BEAT * SR); x = x[: len(track) - a]
    track[a:a + len(x)] += gain * x


def tone(midi, d, decay, partials):
    t = secs(d)
    x = sum(g * np.sin(2 * np.pi * hz(midi) * k * t) for k, g in partials)
    return x * np.exp(-decay * t) * np.minimum(1, t / 0.004) * np.minimum(1, (d - t) / 0.02)


t = secs(0.32)
KICK = np.sin(2 * np.pi * (48 * t + 90 / 30 * (1 - np.exp(-30 * t)))) * np.exp(-11 * t)
KICK[: int(0.02 * SR)] += 0.5 * band(rng.standard_normal(int(0.02 * SR)), 1500, 'high') * np.exp(-250 * secs(0.02))   # a click, so the beat is easy to track
CLAP = band(rng.standard_normal(int(0.16 * SR)), [900, 3800], 'band') * np.exp(-26 * secs(0.16))
HAT = band(rng.standard_normal(int(0.06 * SR)), 7500, 'high') * np.exp(-70 * secs(0.06))

CHORDS = [(38, [62, 66, 69, 73]), (43, [59, 62, 67, 69]), (47, [59, 62, 66, 69]), (45, [61, 64, 69, 71])]   # Dmaj7 G Bm7 A
PICK = [[0, 2, 1, 3, 2, 1, 3, 2], [3, 1, 2, 0, 1, 2, 0, 1]]
drums, bass, pad, pluck = (np.zeros(N) for _ in range(4))
for bar in range(BARS):
    b0, last = bar * 4, bar == BARS - 1
    root, notes = CHORDS[0] if last else CHORDS[bar % 4]
    part = bar // 8
    put(pad, sum(tone(n, 4 * BEAT + (2 if last else 0.1), 0.9 if last else 0.15, [(1, 1), (1.003, 0.7), (2, 0.25)]) for n in notes), b0, 0.10)
    if last:
        put(drums, KICK, b0, 0.9); put(bass, tone(root, 3, 1.2, [(1, 1), (2, 0.3)]), b0, 0.45); break
    for q in range(4):
        put(drums, KICK, b0 + q, 0.9)
        put(drums, HAT, b0 + q, 0.2)
        put(drums, HAT, b0 + q + 0.5, 0.07)
        if q % 2: put(drums, CLAP, b0 + q, 0.35)
        if part % 2: put(drums, HAT, b0 + q + 0.75, 0.03)
    for e in range(8):
        put(bass, tone(root + (12 if e == 7 else 0), 0.45 * BEAT, 5, [(1, 1), (2, 0.35), (3, 0.1)]), b0 + e / 2, 0.24 if e % 2 else 0.42)
        put(pluck, tone(notes[PICK[part % 2][e]] + 12, 0.5, 9, [(1, 1), (2, 0.3), (3, 0.12)]), b0 + e / 2, 0.07 if e % 2 else 0.12)

beat_pos = (np.arange(N) / SR / BEAT) % 1
pump = 1 - 0.45 * np.exp(-5 * beat_pos)   # the pad and bass give way to each kick
room = [band(rng.standard_normal(int(1.2 * SR)), [300, 6000], 'band') * np.exp(-5 * secs(1.2)) for _ in range(2)]
wet = [fftconvolve(pluck + 0.5 * pad, r / np.sqrt((r ** 2).sum()))[:N] for r in room]
mix = np.stack([drums + bass * pump + pad * pump + pluck + 0.35 * w for w in wet], axis=1)
mix = np.tanh(1.1 * mix / np.abs(mix).max() * 1.4)
mix = np.concatenate([np.zeros((int(0.12 * SR), 2)), mix])   # a beat tracker cannot see a hit at 0.00 s; pick_music.mjs skips this
fade = int(1.5 * SR); mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'draft_bed.mp3')
with tempfile.TemporaryDirectory() as tmp:
    wav = os.path.join(tmp, 'bed.wav'); sf.write(wav, mix * 0.8, SR)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', str(SR), '-map_metadata', '-1', '-b:a', '128k', out], check=True)
print(out, f'{len(mix) / SR:.1f} s')
